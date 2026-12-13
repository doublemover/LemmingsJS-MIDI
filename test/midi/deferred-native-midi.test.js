import assert from 'node:assert/strict';
import { createDeferredNativeMidi } from '../../js/app/procgen/workstation/DeferredNativeMidi.js';
import { createCausalNativeMidiSink } from '../../js/app/procgen/workstation/CausalNativeMidiSink.js';
import { createNativeMidiRoutes } from '../../js/midi/native/NativeMidiRoutes.js';
import { createProcgenRetirementScope } from '../../js/app/procgen/ProcgenRetirement.js';

describe('deferred native performance routing', () => {
  it('binds both existing sinks once and keeps new world replacements on the same route owner', async () => {
    const client = { state: 'connected', session: 17, now: () => 0, capabilities: {},
      subscribe: () => () => {}, clockStatus: () => ({ status: 'synchronized' }),
      publish: async () => ({ session: 17, direction: 'output', grant: 15, permissions: 0, groupMask: 1 }),
      closeGrant: async () => ({ nativeCloseConfirmed: true }), disconnect() {} };
    const owner = createDeferredNativeMidi({ client }), lanes = [{ id: 'lane' }];
    const options = { getLanes: () => lanes, now: () => 0 };
    const old = owner.output(options); await old.dispose().completion;
    const primary = owner.output(options), other = owner.output({ ...options, mode: 'auxiliary' });
    const [sink] = primary.sinks;
    assert.equal(old.diagnostics().disposed, true);
    assert.deepEqual(primary.diagnostics().queue, { pendingBatches: 0, pendingJobs: 0, pendingWords: 0 });
    assert.equal(Object.isFrozen(other.diagnostics().queue), true);
    assert.equal(sink.enabled(), false); assert.equal(primary.diagnostics().deferred, true);
    assert.equal(owner.allowsOrdinaryInput(), true); assert.deepEqual(owner.state().routes, []);
    const routes = owner.activate({ createNativeMidiRoutes, createCausalNativeMidiSink });
    assert.equal(owner.activate({}), routes);
    assert.equal(sink.enabled(), false);
    await routes.publish({});
    lanes[0].outputId = routes.bind({ grant: 15, laneId: 'lane', group: 0, channel: 0 }).outputId;
    assert.equal(primary.sinks[0], sink); assert.equal(sink.enabled(), true);
    const begin = { kind: 'begin', laneId: 'lane' };
    assert.equal(sink.acceptsIntent(begin), true); assert.equal(other.sinks[0].acceptsIntent(begin), false);
    assert.equal(sink.backend.executionIncarnation(), 17);
    assert.equal(sink.getAdmissionIdentity(begin).connectionEpoch, 17);
    const next = owner.output(options);
    assert.equal(next.enabled(), true);
    await primary.dispose().completion; assert.equal(sink.enabled(), false); assert.equal(next.enabled(), true);
    const receipt = owner.dispose(); assert.equal(owner.dispose(), receipt);
    await receipt.completion; assert.equal(receipt.outcome, 'complete');
    assert.equal(next.enabled(), false); assert.throws(() => owner.activate({}));
  });
  it('joins staged outputs on a failed second sink without publishing a partial route', async () => {
    const owner = createDeferredNativeMidi({}), events = [];
    let finish;
    const gate = new Promise(resolve => { finish = resolve; });
    const a = owner.output({}), b = owner.output({ mode: 'auxiliary' });
    assert.throws(() => owner.activate({
      createNativeMidiRoutes: () => ({ dispose() { events.push('routes'); } }),
      createCausalNativeMidiSink({ mode }) {
        if (mode) throw new Error('No admission');
        return { dispose: () => createProcgenRetirementScope().retire([{ name: 'release', run: async () => { await gate; events.push('sink'); } }]) };
      }
    }), /No admission/);
    assert.equal(a.enabled(), false); assert.equal(b.enabled(), false);
    assert.throws(() => owner.activate({}), /retiring/);
    const result = owner.dispose(); assert.equal(result.outcome, 'pending');
    finish(); await result.completion;
    assert.equal(result.outcome, 'complete'); assert.deepEqual(events, ['sink', 'routes']);
  });
});
