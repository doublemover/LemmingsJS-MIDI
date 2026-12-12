import assert from 'node:assert/strict';
import { createDevicePatchCatalog } from '../../js/midi/native/DevicePatchCatalog.js';
import { createDeviceMutationOwner } from '../../js/midi/native/DeviceMutation.js';

const deferred = () => { let release; const promise = new Promise(resolve => { release = resolve; }); return { promise, release }; };
const address = () => ({ grant: 8, group: 5, channel: 2, protocol: 'midi1-in-ump', propertyChannel: 83, addressMapping: 'endpoint-function-block' });
const programs = [{ title: 'Bells', bankPC: [1,2,3] }, { title: 'Bells', bankPC: [4,5,6] }];
function fixture() {
  let observe, epoch = 0, revision = 1;
  const peer = { identity: { manufacturer: 1, family: 2, model: 3, revision: 4 } };
  const f = { sent: [], recorded: [], holds: new Set(), programs, selected: [4,5,6], mapping: address(), grants: [8] };
  const ci = { state: () => ({ epoch: 3, outputGrant: 8, connectionEpoch: 9 }), getPeer: () => f.missing ? null : peer, subscribe: () => () => {} };
  const routes = {
    client: { session: 9, now: () => 100, cancelExecution: async () => ({ kind: 'cancelled-execution' }),
      async sendBatch(request) {
        f.sent.push(request);
        if (f.throwReceipt) throw Object.assign(new Error('Disconnected'), { receipt: f.throwReceipt });
        return f.receipt || { kind: 'driver-submitted', acceptedWords: request.words.length };
      } },
    state: () => ({ revision, grants: f.grants.map(grant => ({ grant, direction: 'output', groupMask: 32, deviceRevision: revision })) }),
    resolvePropertyChannel: () => f.mapping,
    allocateExecutionEpoch: () => ++epoch, recordSubmission: value => f.recorded.push(value),
    holdForObservation(grant) { f.holds.add(grant); return grant; },
    releaseObservation(grant) { f.holds.delete(grant); if (f.failRelease === grant) throw new Error('Lost observation'); return true; },
    async invalidateDeviceState() { revision++; await f.gate?.promise; }
  };
  const properties = {
    state: () => ({ peerMuid: 42, ciEpoch: 3, resources: f.noPrograms ? [] : [{ resource: 'ProgramList' }] }),
    subscribeObservations(fn) { observe = fn; return () => {}; }, cancelResource() {},
    async discoverResources() { return { status: 'ok' }; },
    async get(resource) {
      const data = resource === 'ChannelList' ? [{ channel: 83, title: 'Keys', bankPC: f.selected, links: [{ resource: 'ProgramList', resId: 'A' }] }] : f.programs;
      const record = { resource, deviceRevision: revision, data, revision: 17, header: {} };
      if (resource === 'ProgramList') await f.programGate?.promise;
      return { status: 'ok', record };
    }
  };
  const catalog = createDevicePatchCatalog({ routes, ci, properties, peerMuid: 42 });
  return Object.assign(f, { catalog, routes, ci, change: data => observe({ record: { resource: 'ChannelList', revision: 18, deviceRevision: revision, data } }),
    read: async () => { assert.equal((await catalog.loadChannels()).status, 'ok'); return catalog.loadPrograms({ propertyChannel: 83, collection: 'A' }); },
    recall: (page, target = address(), confirmed = true) => catalog.recall({ page, target, entryKey: '4:5:6', confirmed }) });
}

describe('explicit device program recall', () => {
  it('preserves equal titles, canonical order and the reviewed wire address across asynchronous preparation', async () => {
    const f = fixture();
    try {
      const first = (await f.read()).page;
      f.programs = [...programs].reverse();
      const { page } = await f.read();
      assert.equal(page.catalogDigest, first.catalogDigest);
      assert.equal((await f.recall(first)).status, 'stale');
      assert.equal((await f.recall(page, address(), false)).status, 'rejected');
      assert.equal(f.sent.length, 0);
      const target = address(), pending = f.recall(page, target);
      target.group = 6; target.channel = 9; target.protocol = 'midi2';
      const outcome = await pending;
      assert.equal(outcome.status, 'ok'); assert.equal(outcome.acousticState, 'unverified');
      assert.deepEqual(f.sent[0].words, [0x25b20004, 0x25b22005, 0x25c20600]);
      assert.equal(f.catalog.isReceiptCurrent(outcome), true);
      f.missing = true; assert.equal(f.catalog.applied(), null);
    } finally { await f.catalog.dispose(); }
  });
  for (const variant of ['short', 'throw', 'mismatch']) it('retains exact failed program evidence for ' + variant, async () => {
    const f = fixture();
    try {
      const { page } = await f.read();
      if (variant === 'short') f.receipt = { kind: 'driver-submitted', acceptedWords: 1 };
      if (variant === 'throw') f.throwReceipt = { kind: 'partial', acceptedWords: 2, acceptedPackets: 2, failedPacketUnconfirmed: true };
      if (variant === 'mismatch') f.selected = [1,2,3];
      const outcome = await f.recall(page);
      assert.equal(outcome.status, variant === 'mismatch' ? 'mismatch' : 'incomplete');
      assert.equal(outcome.submission.acceptedWords, variant === 'short' ? 1 : variant === 'throw' ? 2 : 3);
      assert.equal(f.recorded[0].receipt, outcome.submission); assert.equal(f.holds.size, 0); assert.equal(f.catalog.applied(), null);
    } finally { await f.catalog.dispose(); }
  });
  for (const phase of ['cancel', 'settle']) it('keeps a submitted prefix on ' + phase + ' failure', async () => {
    const f = fixture();
    try {
      const { page } = await f.read();
      const quarantined = [];
      f.routes.quarantineDeviceState = grant => quarantined.push(grant);
      f.receipt = { kind: 'partial', acceptedWords: 2, acceptedPackets: 2, failedPacketUnconfirmed: true };
      if (phase === 'cancel') f.routes.client.cancelExecution = async () => { throw new Error('Lost cancellation'); };
      else f.routes.invalidateDeviceState = async () => { if (f.sent.length) throw new Error('Lost settlement'); };
      const outcome = await f.recall(page);
      assert.equal(outcome.status, 'incomplete'); assert.equal(outcome.receiverState, 'unknown');
      assert.equal(outcome.submission, f.receipt); assert.equal(f.recorded.length, 1);
      assert.deepEqual(quarantined, phase === 'cancel' ? [8] : []);
      assert.equal(f.catalog.applied(), null); assert.equal(f.holds.size, 0);
    } finally { await f.catalog.dispose(); }
  });
  it('rejects an old program selection after channel removal or a newer resource notification', async () => {
    const f = fixture();
    try {
      f.noPrograms = true; assert.equal((await f.read()).status, 'unsupported');
      f.noPrograms = false; const { page } = await f.read();
      f.change([]); assert.equal((await f.recall(page)).status, 'stale');
      await f.catalog.loadChannels();
      f.programGate = deferred();
      const pending = f.catalog.loadPrograms({ propertyChannel: 83, collection: 'A' });
      f.change([]); f.programGate.release();
      assert.notEqual((await pending).status, 'ok'); assert.equal(f.catalog.state().pages.length, 0);
      assert.equal(f.sent.length, 0);
    } finally { await f.catalog.dispose(); }
  });
  it('declines a replacement function block before the first bank byte and rejects overlapping recalls', async () => {
    const f = fixture();
    try {
      const { page } = await f.read(); f.gate = deferred();
      const pending = f.recall(page); assert.equal((await f.recall(page)).status, 'rejected');
      f.mapping = { group: 5, channel: 1 }; f.gate.release();
      assert.equal((await pending).status, 'cancelled'); assert.equal(f.sent.length, 0); assert.equal(f.holds.size, 0);
    } finally { await f.catalog.dispose(); }
  });
  it('settles and releases every observation if one output vanishes during a state write', async () => {
    const f = fixture(), mutation = createDeviceMutationOwner(f);
    try {
      f.grants = [8,9]; f.gate = deferred(); f.failRelease = 8;
      const pending = mutation.run({ requested: { kind: 'State' }, confirmed: true, allOutputs: true,
        send: () => { throw new Error('Unexpected send'); } });
      f.grants = [8]; f.gate.release();
      const result = await pending;
      assert.equal(result.status, 'incomplete'); assert.match(result.reason, /Lost observation/);
      assert.equal(f.holds.size, 0); assert.equal(mutation.state().busy, false);
    } finally { await mutation.dispose(); await f.catalog.dispose(); }
  });
});
