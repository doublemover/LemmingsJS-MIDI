import assert from 'node:assert/strict';
import { loadProcgenMasks } from '../../scripts/bench-procgen-lanes.js';
import { ProcgenLaneWorld } from '../../js/app/procgen/ProcgenLaneWorld.js';
import { LemmingStateType as State } from '../../js/lemmings/LemmingStateType.js';
import { createCausalMusicEngine } from '../../js/app/procgen/workstation/CausalMusicEngine.js';
import { createCausalIntentDispatcher } from '../../js/app/procgen/workstation/CausalIntentDispatcher.js';

// No synthetic event or replacement validator. The two installed action
// tables operate on separate lanes, then disposal closes both lifetimes.
export async function exercisePhysicalBackend(backend, firstFrame) {
  const world = new ProcgenLaneWorld({ masks: await loadProcgenMasks(), assists: false, laneCount: 2, maxActors: 2, seed: 42 });
  const base = { pitchCents: 6000.125, velocity01: 0.731, role: 'physical', route: 'local' };
  const graph = { version: 1, revision: 1, instruments: [
    { ...base, id: 'rest', sourceKind: 'ContactSpanBegan', causeKind: 'support', sourceLanes: [0] },
    { ...base, id: 'travel', sourceKind: 'MotionCommitted', sourceLanes: [1], articulation: {
      spacingPixels: 32, metric: 'endpoint-chord', orientation: 'signedX', lifetimeScope: 'actorJourney', sustain: true } }
  ] };
  const dispatch = createCausalIntentDispatcher({ sinks: [{ id: 'local', route: 'local', backend }],
    toTargetFrame: time => firstFrame + (time.simTick - 1) * 960, executionEpoch: () => 'real-actions' });
  const engine = createCausalMusicEngine({ getGraph: () => graph });
  const intents = [], receipts = [], roots = new Map(); let failure;
  const observe = batch => {
    try {
      for (const fact of batch.facts) roots.set(fact.eventId, fact);
      const output = engine.processBatch(batch);
      intents.push(...output); receipts.push(...dispatch.dispatch(output, batch));
    } catch (error) { failure ??= error; }
  };
  try {
    for (const actor of world.actors) {
      actor.x = 40; actor.y = world.surfaceAt(actor.laneIndex, actor.x);
      actor.setAction(world.actions[actor.laneIndex ? State.WALKING : State.BLOCKING]);
    }
    dispatch.renewExecutionLease(1, 'real-actions', firstFrame + 48000);
    world.soundEvents.onBatch.on(observe);
    for (let step = 0; step < 4; step++) { world.step(); if (failure) throw failure; }
    world.dispose(); if (failure) throw failure;
    const starts = intents.filter(item => item.kind === 'begin');
    assert.deepEqual(starts.map(intent => intent.mappingId).sort(), ['rest', 'travel']);
    assert.equal(new Set(starts.map(intent => intent.voiceId)).size, 2);
    for (const begin of starts) {
      assert.equal(begin.pitch.cents, 6000.125);
      const expected = begin.mappingId === 'rest' ? 'ContactSpanBegan' : 'MotionCommitted';
      assert.ok(begin.sourceEventIds.some(id => roots.get(id)?.kind === expected && roots.get(id)?.actorId === begin.actorId));
      const voice = intents.filter(intent => intent.voiceId === begin.voiceId);
      assert.ok(voice.some(intent => intent.kind === 'update'));
      assert.equal(voice.filter(intent => intent.kind === 'end').length, 1);
      for (const intent of voice) {
        const receipt = receipts.find(item => item.intentId === intent.intentId);
        assert.equal(receipt?.status, 'accepted', JSON.stringify([intent.kind, expected, receipt?.reason]));
        assert.equal(receipt.targetFrame, firstFrame + (intent.scoreTime.simTick - 1) * 960);
      }
    }
    return { intents, receipts, dispose: () => dispatch.dispose() };
  } catch (error) { dispatch.dispose(); throw error; }
  finally { world.soundEvents.onBatch.off(observe); world.dispose(); engine.dispose(); }
}
