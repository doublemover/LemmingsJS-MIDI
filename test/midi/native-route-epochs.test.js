import assert from 'node:assert/strict';
import { createNativeMidiRoutes } from '../../js/midi/native/NativeMidiRoutes.js';
import { createCausalNativeMidiSink } from '../../js/app/procgen/workstation/CausalNativeMidiSink.js';
import { generateNativeRouteTrace, replayNativeRouteTrace } from '../support/native-route-model.js';

const turn = () => new Promise(resolve => setImmediate(resolve));
describe('native route lifetimes across restarted companions', () => {
  it('replays grant reuse, retired locks and out-of-order device and group invalidations', async () => {
    for (const kind of ['invalidate-device', 'invalidate-group']) {
      const trace = ['publish', 'bind', 'hold', kind, 'disconnect', 'connect', 'publish', kind, 'oldest', 'latest', 'bind', 'close'];
      assert.equal((await replayNativeRouteTrace(trace.map(kind => ({ kind })))).valid, true);
    }
    for (let seed = 1; seed <= 12; seed++) {
      const result = await replayNativeRouteTrace(generateNativeRouteTrace(seed));
      assert.equal(result.transitions, 96);
    }
  });
  it('does not route an old held note, failure or delayed close into a new owner', async () => {
    let emit, completeClose;
    const sends = [], cancellations = [];
    const client = { session: 1, state: 'connected', now: () => 0, capabilities: {}, clockStatus: () => ({ status: 'synchronized' }),
      subscribe(fn) { emit = fn; return () => {}; },
      async publish() { return { grant: 1, session: this.session, direction: 'output', groupMask: 1, permissions: 0 }; },
      async sendBatch(row) { sends.push([this.session, row.execution]); return { kind: 'driver-submitted', acceptedWords: row.words.length }; },
      async cancelExecution(grant, execution) { cancellations.push([this.session, grant, execution]); return { kind: 'cancelled-execution' }; },
      closeGrant() { return this.session === 1 ? new Promise(done => { completeClose = done; }) : Promise.resolve({ nativeCloseConfirmed: true }); },
      disconnect() { this.session = 0; this.state = 'disconnected'; emit({ event: 'state', state: this.state }); } };
    const routes = createNativeMidiRoutes({ client });
    let lanes;
    const sink = createCausalNativeMidiSink({ routes, getLanes: () => lanes, now: () => 0 });
    const { backend } = sink.sinks[0];
    const open = async () => {
      await routes.publish({});
      const route = routes.bind({ grant: 1, group: 0, channel: 0, laneId: 'lead' });
      lanes = [{ id: 'lead', outputId: route.outputId }];
      return backend.registerExecution({ executionEpoch: 'live', generation: 1 }).execution;
    };
    const begin = execution => backend.begin({ version: 1, kind: 'begin', route: 'local', worldId: 'world', generation: 1,
      batchId: 1, intentId: 'a', voiceId: 'a', onsetId: 'a', scoreTime: { epoch: 'score', beat: 0, simTick: 1 },
      velocity01: .75, pitch: { cents: 6000, referenceHz: 440 }, laneId: 'lead' }, 10000, execution);
    try {
      const first = await open(); begin(first); await turn();
      const closing = routes.closeGrant(1);
      client.disconnect(); await turn();
      client.session = 2; client.state = 'connected';
      const second = await open();
      completeClose({ nativeCloseConfirmed: true });
      await assert.rejects(closing, /connection changed/);
      routes.quarantineDeviceState(1, 'old error', 1);
      assert.equal(routes.allowsPerformance(1), true);
      assert.equal(begin(first).status, 'rejected');
      begin(second); await turn();
      assert.deepEqual(sends, [[1,1], [2,2]]);
      assert.equal(routes.state().nativeRetirements[0].hostOwnership, 'unconfirmed');
      assert.deepEqual(cancellations, []);
    } finally { await sink.dispose().completion; await routes.dispose(); }
    assert.deepEqual(cancellations, [[2,1,2]]);
  });
});
