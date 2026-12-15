import assert from 'node:assert/strict';
import JZZ from 'jzz';
import { createMpeProfileBinding, decodeMpeFeatures } from '../../js/midi/native/MpeProfileAdapter.js';
import { createCausalNativeMidiSink } from '../../js/app/procgen/workstation/CausalNativeMidiSink.js';
import { createNativeMidiRoutes } from '../../js/midi/native/NativeMidiRoutes.js';

const turn = () => new Promise(done => setImmediate(done));
const record = { id: '7e31000101', enabled: true, freshness: 'current', group: 3, scope: 14, channels: 3,
  revision: 2, allocationRevision: 1, connectionEpoch: 1, ciEpoch: 2, peerMuid: 42,
  mpeFeatures: decodeMpeFeatures([1, 1, 2, 2]) };
const bind = (protocol, form, changes = {}) => createMpeProfileBinding({ ...record, ...changes },
  { groupMask: 24, protocol, pressureForm: form, thirdAxisForm: form });
const bytes = words => words.flatMap(word => [word >>> 24, word >>> 16 & 255, word >>> 8 & 255, word & 255]);
function fixture(protocol, form) {
  const batches = [], cancellations = [];
  const route = { protocol, grant: 7, group: 3, channel: 14, routeRevision: 3, outputId: 'mpe', sharing: 'dedicated', mpe: bind(protocol, form) };
  const lane = { id: 'lane', gain: 0.25, outputId: 'mpe' };
  let owner, current = route, release;
  const held = new Promise(resolve => { release = resolve; });
  const routes = { enabled: () => true, input: { subscribe: () => () => {} }, allowsPerformance: () => true,
    registerPerformanceOwner(value) { owner = value; return () => {}; },
    resolve: () => current, allocateExecutionEpoch: () => 9, recordSubmission() {},
    client: { session: 1, now: () => 0, clockStatus: () => ({ status: 'synchronized' }),
      async cancelExecution(grant, execution) { cancellations.push([grant, execution]); return { kind: 'cancelled-execution' }; },
      async sendBatch(request) { batches.push(request); if (batches.length === 1) await held;
        return { kind: 'driver-submitted', acceptedWords: request.words.length }; } } };
  const sink = createCausalNativeMidiSink({ routes, getLanes: () => [lane], now: () => 0 });
  const { backend } = sink.sinks[0], { execution } = backend.registerExecution({ executionEpoch: 'performance', generation: 1 });
  const begin = id => backend.begin({ kind: 'begin', worldId: 'physical', generation: 1, batchId: 1, intentId: id, voiceId: id,
    onsetId: id, scoreTime: { epoch: 'score', beat: 0, simTick: 1 }, velocity01: 1, pitch: { cents: 6000, referenceHz: 440 },
    expression: { pressure01: 0, timbre01: 1 }, laneId: 'lane' }, 10000, execution);
  return { batches, begin, release, sink, lane, cancellations, glide: (id, delta) => backend.update(id, { pitchOffsetCents: delta }, 20000, execution),
    change() { current = { ...route, routeRevision: 4, mpe: bind(protocol, form, { channels: 2, allocationRevision: 2 }) }; },
    loss: () => owner.invalidateGrant(7), async close() { release(); await sink.dispose().completion; } };
}

describe('negotiated MPE independent receiver', () => {
  for (const protocol of ['midi2', 'midi1-in-ump']) for (const form of ['classic', 'bipolar'])
    it('keeps setup and shared gain off the two moving members across group boundaries in ' + protocol + '/' + form, async () => {
      const f = fixture(protocol, form);
      const two = protocol === 'midi2', bipolar = form === 'bipolar';
      const midi1 = (g, c, status, a, b = 0) => [0x20 | g, status | c, a, b];
      const cc = (g, c, number, value) => two ? [...JZZ.UMP.umpControl(g, c, number, Math.round(0xffffffff * value))] :
        midi1(g, c, 0xb0, number, Math.round(127 * value));
      const rpn = (g, c, bank, index, value, full) => two ? [...JZZ.UMP.umpRPN(g, c, bank, index, full)] :
        [[101, bank], [100, index], [6, value >>> 7], [38, value & 127], [101, 127], [100, 127]].flatMap(([n, v]) => midi1(g, c, 0xb0, n, v));
      const bend = (g, c) => two ? [...JZZ.UMP.umpPitchBend(g, c, 0x80000000)] : midi1(g, c, 0xe0, 0, 64);
      const manager = [...rpn(3, 14, 0, 0, 6144, 0x60000000), ...bend(3, 14),
        ...(bipolar ? [...rpn(3, 14, 32, 32, 8192, 0x80000000), ...rpn(3, 14, 32, 33, 8192, 0x80000000)] : []), ...cc(3, 14, 11, 0.25)];
      const member = (g, c) => [...bend(g, c),
        ...(bipolar ? rpn(g, c, 32, 32, 8192, 0x80000000) : two ? JZZ.UMP.umpPressure(g, c, 0) : midi1(g, c, 0xd0, 0)),
        ...(bipolar ? rpn(g, c, 32, 33, 16383, 0xffffffff) : cc(g, c, 74, 1)),
        ...(two ? JZZ.UMP.umpNoteOn(g, c, 60, 65535) : midi1(g, c, 0x90, 60, 127))];
      try {
        for (const actor of ['a','b']) assert.notEqual(f.begin(actor).status, 'rejected');
        assert.equal(f.begin('c').reason, 'ci-mpe-member-capacity');
        await turn(); f.lane.gain = 0.625; f.sink.synchronizeLaneMix(); f.lane.gain = 0.875; f.sink.synchronizeLaneMix();
        f.release(); await turn(); await turn();
        assert.deepEqual(f.batches.flatMap(batch => bytes(batch.words)), [...manager, ...member(3,15), ...member(4,0), ...cc(3,14,11,0.875)]);
        assert.notEqual(f.glide('a', 4800).status, 'rejected'); assert.notEqual(f.glide('b', -4800).status, 'rejected'); await turn();
        assert.deepEqual(bytes(f.batches.at(-1).words), two ?
          [...JZZ.UMP.umpPitchBend(3, 15, 0xffffffff), ...JZZ.UMP.umpPitchBend(4, 0, 0)] :
          [...midi1(3, 15, 0xe0, 127, 127), ...midi1(4, 0, 0xe0, 0, 0)]);
        f.change(); assert.equal(f.glide('a', 1).reason, 'native-mpe-profile-changed');
        await f.loss(); assert.deepEqual(f.cancellations, [[7, 9]]);
        assert.equal(f.glide('b', 10).status, 'rejected');
        assert.notEqual(f.begin('d').status, 'rejected'); assert.equal(f.begin('e').reason, 'ci-mpe-member-capacity');
      } finally { await f.close(); }
    });
  it('rejects malformed profiles, undeclared bipolar features and incomplete group grants', () => {
    for (const byte of [null, -1, 2, 0.25, '1', 2 ** 32]) assert.throws(() => decodeMpeFeatures([byte, 1, 1, 1]));
    for (const changes of [{ group: 3.5 }, { scope: null }, { scope: 14.1 }, { channels: 1 }, { channels: 255 },
      { mpeFeatures: decodeMpeFeatures([0, 1, 1, 1]) }]) assert.throws(() => bind('midi2', 'bipolar', changes));
    assert.throws(() => createMpeProfileBinding(record, { protocol: 'midi2', groupMask: 8 }));
    const one = bind('midi2', 'classic', { channels: 2 });
    assert.equal(one.nativePerNoteControllers, false); assert.deepEqual(one.members, [{ group: 3, channel: 15 }]);
  });
  it('honors disjoint profile allocations and excludes every claimed address from bulk assignment', async () => {
    let message, next = 0;
    const client = { state: 'connected', session: 1, clockStatus: () => ({}), now: () => 0, subscribe: () => () => {},
      capabilities: { ciCodec: true, ciProfileCodecVersion: 1 },
      publish: async ({ direction }) => ({ grant: direction === 'input' ? 1 : 2, session: 1, direction, permissions: 1, groupMask: 24 }),
      encodeCi: async () => ({ bytes: Array(16).fill(0), words: [0x33010000, 0] }), decodeCi: async () => message,
      sendBatch: async batch => ({ kind: 'driver-submitted', acceptedWords: batch.words.length }),
      cancelExecution: async () => ({ kind: 'cancelled-execution' }),
      closeGrant: async () => ({ nativeCloseConfirmed: true }), disconnect() {} };
    const routes = createNativeMidiRoutes({ client });
    try {
      await routes.publish({ direction: 'input' }); await routes.publish({ direction: 'output' });
      const ci = routes.createCiSession({ inputGrant: 1, outputGrant: 2, group: 3 });
      const send = async extra => {
        message = { sourceMuid: 42, destinationMuid: ci.state().localMuid, scope: 127, known: true, version: 2, ...extra };
        const firstSequence = ++next;
        assert.ok(routes.input.acceptColumns({ grant: 1, session: 1, firstSequence, offsets: [0, 2], words: [0x33047e7f, 0x0d000000 + firstSequence * 65536],
          sourceTimestampNs: ['1234'], arrivalMonoUs: [firstSequence], dispatchable: [1] }));
        await turn();
      };
      await send({ subtype: 112, destinationMuid: 0x0fffffff, categories: 4, maximumMessageBytes: 256,
        identity: { manufacturer: 1, family: 2, model: 3, revision: 1 } });
      const session = routes.createProfileSession(ci, 42), profile = [126, 49, 0, 1, 1];
      for (const scope of [1, 2, 14]) {
        await send({ subtype: 36, scope, profile, channels: 3 });
        const pending = session.details(profile, scope, 1);
        await send({ subtype: 41, scope, profile, target: 1, profileData: [1, 1, 2, 2] });
        assert.equal((await pending).status, 'ok');
      }
      const bindZone = scope => routes.bindMpe({ laneId: 'mpe-' + scope, session, profile, scope });
      const a = bindZone(1), b = bindZone(14);
      assert.throws(() => bindZone(2), /overlaps/);
      const rows = routes.allocateDedicated(Array.from({ length: 32 }, (_, i) => 'normal-' + i), { grant: 2 });
      const used = new Set([...a.mpe.addresses, ...b.mpe.addresses].map(address => 16 * address.group + address.channel));
      assert.equal(rows.filter(row => row.route).length, 26);
      for (const { route } of rows) if (route) assert.equal(used.has(16 * route.group + route.channel), false);
      assert.equal(routes.resolve(a.outputId), a); assert.equal(routes.resolve(b.outputId), b);
    } finally { await routes.dispose(); }
  });
  it('publishes no partial assignments when a later lane is invalid or the project refuses the batch', async () => {
    const client = { state: 'connected', session: 1, clockStatus: () => ({}), now: () => 0, subscribe: () => () => {},
      publish: async () => ({ grant: 7, session: 1, direction: 'output', permissions: 0, groupMask: 8 }),
      closeGrant: async () => ({ nativeCloseConfirmed: true }), disconnect() {} };
    const routes = createNativeMidiRoutes({ client });
    try {
      await routes.publish({}); const select = (lanes, apply) => routes.allocateDedicated(lanes, { grant: 7 }, apply);
      assert.throws(() => select(['first', ''])); assert.equal(routes.state().routes.length, 0);
      assert.throws(() => select(['one', 'two'], () => false)); assert.equal(routes.state().routes.length, 0);
      const rows = select(Array.from({ length: 20 }, (_, i) => 'lane-' + i));
      assert.equal(rows.filter(row => row.status === 'assigned').length, 16);
      assert.equal(rows.filter(row => row.status === 'local-only').length, 4);
      assert.equal(new Set(rows.slice(0,16).map(row => row.route.channel)).size, 16);
    } finally { await routes.dispose(); }
  });
});
