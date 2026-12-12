import assert from 'node:assert/strict';
import { createMidiCiSession } from '../../js/midi/native/MidiCiSession.js';

const turn = () => new Promise(resolve => setImmediate(resolve));
const broadcast = 0x0fffffff;
const peer = (id, extra = {}) => ({ subtype: 112, known: true, version: 2, scope: 127,
  destinationMuid: broadcast, sourceMuid: id, categories: 28, maximumMessageBytes: 256,
  identity: { manufacturer: 1, model: id, family: 2, revision: 3 }, ...extra });

function fixture({ permissions = 1 } = {}) {
  const incoming = new Map(), observers = new Set(), sent = [], canceled = [];
  let sequence = 0, execution = 0, now = 0;
  const owner = { inputGrant: 1, outputGrant: 2, group: 4, timeoutMs: 100, maximumMessageBytes: 512, now: () => now };
  const routes = { state: () => ({ connectionEpoch: 8, grants: ['input','output'].map((direction, i) => ({
    direction, grant: i + 1, permissions, groupMask: 48 })) }),
  allocateExecutionEpoch: () => ++execution, isGrantActive: () => true, recordSubmission() {},
  input: { scope: () => ({ ingressEpoch: 3 }), subscribe(fn) { observers.add(fn); return () => observers.delete(fn); } },
  client: {
    session: 8, now: () => now,
    async encodeCi(grant, request) {
      if (f.encodeGate) await f.encodeGate;
      return { bytes: Array(f.size || 16).fill(0), words: [0x34010000, request.destinationMuid] };
    },
    async decodeCi(grant, payload) {
      if (f.decodeGate) await f.decodeGate;
      const message = incoming.get(payload[3]);
      if (!message) throw new Error('Truncated CI');
      return message;
    },
    async sendBatch(batch) { sent.push(batch); return { kind: 'driver-submitted', acceptedWords: batch.words.length }; },
    async cancelExecution(grant, id) { canceled.push(id); return { kind: 'cancelled-execution' }; }
  } };
  const f = { sent, canceled, observers, advance(ms) { now += ms; },
    dispatch(message, group = 4) {
      const payload = [126,127,13,++sequence]; incoming.set(sequence, message);
      for (const fn of observers) fn({ grant: 1, event: 'native-payload', message: { kind: 'sysex7', group, payload } });
      return payload;
    }
  };
  f.session = createMidiCiSession({ ...owner, routes });
  return f;
}
describe('MIDI-CI peer correlation and retirement', () => {
  it('keeps peer requests independent and refuses a different status under the same subtype', async () => {
    const f = fixture(), s = f.session;
    try {
      f.dispatch(peer(41)); f.dispatch(peer(42)); await turn();
      const a = s.endpointInformation(41, 0), b = s.endpointInformation(42, 0);
      assert.equal(s.endpointInformation(42, 0), b);
      await assert.rejects(s.endpointInformation(42, 1), /parameters/);
      const lost = assert.rejects(a, /invalidated/);
      f.dispatch(peer(41, { subtype: 126, targetMuid: 41 })); await lost;
      assert.equal(s.state().pendingRequests, 1);
      f.dispatch(peer(42, { subtype: 127, transaction: 114 }));
      f.dispatch(peer(42, { subtype: 115, status: 0, informationData: [9], destinationMuid: 700 }));
      await turn(); assert.equal(s.state().pendingRequests, 1);
      f.dispatch(peer(42, { subtype: 115, status: 0, informationData: [4], destinationMuid: s.state().localMuid }));
      assert.deepEqual((await b).informationData, [4]);
      assert.equal(s.getPeer(41), null); assert.equal(s.state().pendingRequests, 0);
    } finally { await s.dispose(); }
  });
  it('retains its own input bytes, ignores other-group collisions and stops publication on reentrant teardown', async () => {
    const f = fixture(), s = f.session;
    try {
      let release;
      f.decodeGate = new Promise(done => { release = done; });
      const payload = f.dispatch(peer(42)); payload[3] = 99; release();
      await turn(); assert.equal(s.getPeer(42).muid, 42);
      const before = s.state().localMuid;
      f.dispatch(peer(before), 5); await turn(); assert.equal(s.state().localMuid, before);
      let successor = 0;
      s.subscribeProtocol(() => s.invalidate('unplug'));
      s.subscribeProtocol(() => successor++);
      f.dispatch(peer(43)); await turn();
      assert.equal(successor, 0); assert.equal(s.state().status, 'stale');
      f.dispatch(peer(44)); assert.equal(s.state().pendingReceiveBytes, 0);
      assert.equal(s.state().peers.some(p => p.muid === 43), false);
    } finally { await s.dispose(); }
    assert.equal(f.observers.size, 0); assert.equal(f.canceled.length, 1);
  });
  it('stops queued property bytes after peer invalidation during encoding and enforces peer limits', async () => {
    const f = fixture(), s = f.session;
    try {
      f.dispatch(peer(42)); await turn();
      f.size = 255;
      await assert.rejects(s.sendPropertyControl(42,{ operation: 'pe-chunk' }), /capacity/);
      f.size = 32; let release;
      f.encodeGate = new Promise(done => { release = done; });
      const pending = s.sendPropertyControl(42,{ operation: 'pe-chunk' });
      await turn(); f.dispatch(peer(42, { subtype: 126, targetMuid: 42 })); await turn(); release();
      await assert.rejects(pending, /retired/);
      assert.equal(f.sent.filter(row => row.provenance.operation === 'pe-chunk').length, 0);
    } finally { await s.dispose(); }
  });
  it('handles simultaneous discovery, no reply, collisions, malformed input and denied permission', async () => {
    assert.throws(() => fixture({ permissions: 0 }), /grants/);
    const f = fixture(), s = f.session;
    try {
      const first = s.discover(); assert.equal(first, s.discover());
      assert.deepEqual(await first, []); assert.equal(s.state().status, 'idle');
      f.advance(2100);
      const next = s.discover(), before = s.state().localMuid;
      f.dispatch(peer(47, { subtype: 113, destinationMuid: before }));
      f.dispatch(peer(48));
      assert.deepEqual((await next).map(record => record.muid), [47,48]);
      const events = []; s.subscribeProtocol(event => events.push(event.kind));
      f.dispatch(null); await turn(); assert.deepEqual(events, ['malformed-ci']);
      f.dispatch(peer(before)); await turn();
      assert.notEqual(s.state().localMuid, before);
      assert.equal(f.sent.filter(row => row.provenance.operation === 'invalidate').length, 1);
      assert.equal(s.getPeer(47), null);
    } finally { await s.dispose(); }
    assert.equal(f.observers.size, 0);
  });
});
