import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { NativeMidiBridgeClient } from '../../js/midi/native/NativeMidiBridgeClient.js';
import { createNativeMidiBridgeServer } from './NativeMidiBridgeServer.js';

const origin = 'http://127.0.0.1:8080';
class DesktopSocket extends WebSocket {
  constructor(url) { super(url, { origin }); }
}
async function until(condition, label) {
  const end = performance.now() + 10000;
  while (!condition()) {
    if (performance.now() > end) throw new Error('Timed out waiting for ' + label);
    await delay(5);
  }
}
const summary = values => {
  const sorted = values.slice().sort((a, b) => a - b);
  const at = rank => sorted[Math.ceil(rank * sorted.length) - 1];
  return { count: sorted.length, p50: at(.5), p95: at(.95), p99: at(.99), maximum: at(1) };
};

// The codec CMake project builds this probe without platform transports.
// Use the shipping WebSocket, command pipe, batch scheduler and ownership code.
export async function qualifyBridge(executable) {
  const server = await createNativeMidiBridgeServer({ executable, port: 0, origins: [origin] });
  const clients = [], observations = [];
  const pair = async () => {
    const client = new NativeMidiBridgeClient({ url: server.url, WebSocketImpl: DesktopSocket });
    clients.push(client);
    client.subscribe(row => observations.push(row));
    await client.connect({ pairingCode: server.issuePairingCode() });
    assert.equal(client.capabilities.qualification, 'controlled-bridge-probe');
    return client;
  };
  try {
    await until(() => server.state !== 'starting', 'native startup');
    assert.equal(server.state, 'ready');
    const a = await pair(), b = await pair();
    assert.notEqual(a.session, b.session);
    await a.selectBackend(a.capabilities.selectedApi);
    await until(() => observations.filter(row => row.event === 'backend-state').length === 2, 'both backend updates');
    const { inventoryEpoch, endpoints } = await a.enumerate();
    assert.equal(endpoints.length, 2);
    assert.equal(endpoints[0].reconnectKey, 'a'.repeat(2047) + '1');
    assert.equal(endpoints[1].reconnectKey, 'a'.repeat(2047) + '2');
    const options = { inventoryEpoch, endpointToken: endpoints[0].endpointToken, groupMask: 0x8001, permissions: 9 };
    const { grant } = await a.open(options);
    await assert.rejects(b.open(options), /already-owned/);
    await assert.rejects(b.selectBackend(b.capabilities.selectedApi), /close-device-grants/);
    assert.equal((await a.revalidateGroups(grant, options)).groupMask, 0x8001);
    const input = await b.publish({ direction: 'input', name: 'CI decode', groupMask: 0x8001, permissions: 9 });
    const discovery = await a.encodeCi(grant, { group: 15, operation: 'discovery', sourceMuid: 0x1234567, parameters: [1024] });
    assert.equal((await b.decodeCi(input.grant, discovery.bytes)).sourceMuid, 0x1234567);
    const stream = await a.encodeStream(grant, { operation: 'endpoint-discovery', parameters: [31] });
    assert.deepEqual(stream.words, [0xf0000101, 31, 0, 0]);
    const submit = (owner, words, extra = {}) => a.sendBatch({ grant: owner, execution: 1, words, targetTimeMs: a.now() + 12, ...extra });
    const sent = async (owner, words, extra) => {
      const row = await submit(owner, words, extra);
      assert.equal(row.kind, 'driver-submitted');
      assert.equal(row.acceptedWords, words.length);
      assert.deepEqual(observations.filter(item => item.event === 'native-driver-observation' &&
        item.nativeBatchId === row.nativeBatchId && item.kind === 'batch-packet').flatMap(item => item.words), words);
      return row;
    };
    const legacy = await a.open({ inventoryEpoch, endpointToken: endpoints[1].endpointToken, groupMask: 1, permissions: 0 });
    await assert.rejects(submit(legacy.grant, [0x40903c00, 0x81230000]), /midi2-channel-voice-requires-midi2-endpoint/);
    await sent(legacy.grant, [0x20903c63, 0x20803c00]);
    assert.equal((await a.closeGrant(legacy.grant)).nativeCloseConfirmed, true);
    await sent(grant, discovery.words, { priority: 2 });
    await sent(grant, [0x5f0401ff, 0x80fe0000, 0, 0], { priority: 2 });
    await assert.rejects(submit(grant, [0x41903c00, 0x80000000]), /outside-device-grant/);
    const reset = [0x4fb04a00, 0x80000000];
    const { policy } = await a.registerControllerPolicy(grant, reset);
    const phrase = [0x40903c00, 0x12340000, 0x4f903c00, 0x56780000, 0x4f603c00, 0x82123456, 0x4fb04a00, 0x87654321];
    const received = [];
    const phraseRow = await sent(grant, phrase, { leasePolicyIds: [policy], provenance: { cause: 71 }, onReceipt: row => received.push(row.kind) });
    assert.deepEqual(received, ['queued', 'driver-submitted']);
    assert.equal(phraseRow.provenance.cause, 71);
    assert.equal((await a.retireControllerPolicy(grant, policy)).cleanupUnconfirmedControls, 0);
    const cleanup = kind => observations.filter(row => row.event === 'native-driver-observation' && row.grant === grant && row.kind === kind).flatMap(row => row.words);
    assert.deepEqual(cleanup('owned-controller-cleanup'), reset);
    let admitted = false;
    const cancelled = submit(grant, [0x40903d00, 0x70000000], { targetTimeMs: a.now() + 1200, onReceipt: row => { admitted ||= row.kind === 'queued'; } });
    await until(() => admitted, 'queued attack');
    const cancellation = await a.cancelExecution(grant, 1);
    assert.equal(cancellation.cleanupUnconfirmedNotes, 0);
    assert.equal((await cancelled).kind, 'cancelled');
    assert.deepEqual(cleanup('owned-note-cleanup'), [0x40803c00, 0x80000000, 0x4f803c00, 0x80000000]);
    await assert.rejects(submit(grant, phrase), /execution-cancelled/);
    const lag = [];
    for (let execution = 2; execution <= 33; ++execution) {
      const row = await sent(grant, [0x40903c00, 0x71230000], { execution });
      lag.push(row.nativeMonoUs - row.deadlineUs);
      const result = await a.cancelExecution(grant, execution);
      assert.equal(result.cleanupUnconfirmedNotes, 0);
    }
    assert.equal(cleanup('owned-note-cleanup').length, 68);
    assert.equal(a.transportPressure(grant).pendingBatches, 0);
    assert.equal((await a.closeGrant(grant)).nativeCloseConfirmed, true);
    const publish = async name => (await a.publish({ name, direction: 'output', groupMask: 1 })).grant;
    const faulty = await publish('Fail second packet');
    const partial = await submit(faulty, [0x40903c00, 0x71230000, 0x40903d00, 0x70000000]);
    assert.equal(partial.kind, 'partial');
    assert.equal(partial.acceptedWords, 2);
    assert.equal(partial.failedPacketUnconfirmed, true);
    await until(() => !a.transportPressure(faulty), 'partial output retirement');
    const uncertain = await publish('Fail note cleanup');
    await sent(uncertain, [0x40903c00, 0x71230000]);
    const closed = await a.closeGrant(uncertain);
    assert.equal(closed.cleanupUnconfirmedNotes, 1);
    assert.equal(closed.nativeCloseConfirmed, true);
    assert.ok(observations.some(row => row.event === 'grant-retired' && row.grant === uncertain &&
      row.reason === 'explicit-revoke' && row.cleanupUnconfirmedNotes === 1));
    const prior = a.session;
    a.disconnect();
    const replacement = await pair();
    assert.ok(replacement.session > prior);
    await assert.rejects(replacement.sendBatch({ grant, execution: 2, words: phrase }), /output grant required/);
    assert.equal((await b.closeGrant(input.grant)).nativeCloseConfirmed, true);
    server.revokeAll();
    await until(() => clients.every(client => !client.session), 'client retirement');
    return { scope: 'Application WebSocket and C++ owner with an in-memory writer', deviceIO: false,
      clients: clients.length, groups: [0, 15], exactPhraseWords: phrase, distinctLongEndpointKeys: 2, midi1OnlyChannelRefusals: 1, cancelledAttacks: 1,
      ownedNoteReleases: 34, controllerReset: reset, partialAcceptedWords: partial.acceptedWords,
      unconfirmedCleanupNotes: closed.cleanupUnconfirmedNotes, callStartMinusDeadlineUs: summary(lag) };
  } finally {
    for (const client of clients) client.disconnect();
    await server.close();
  }
}
