import assert from 'node:assert/strict';
import { createBuilderMinerScores } from '../js/app/procgen/workstation/BuilderMinerScore.js';
import { createWorkshopFoleyScores } from '../js/app/procgen/workstation/WorkshopFoleyScore.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { planNativeModalSource } from '../js/app/midi-ui/NativeModalSource.js';
import { createPhysicalFeedbackController } from '../js/app/procgen/workstation/physical/PhysicalFeedback.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { compileInstrumentPerformance } from '../js/midi/content/InstrumentPerformance.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';
import { createActualScoredWorldFactory } from './helpers/actualScoredWorld.js';

describe('Mechanical Workshop', function() {
  this.timeout(60000);
  it('keeps work attempts, score phases and physical roots independent of all three tool banks', async () => {
    const sourceHash = 'b'.repeat(64);
    const [descriptor] = await describeNativeInstrumentEngines([{ engineId: 'native-modal', engineVersion: 1, artifactHash: 'a'.repeat(64) }]);
    const scores = await createBuilderMinerScores({ sourceHash, descriptor });
    const all = await createWorkshopFoleyScores({ sourceHash, descriptor, scores });
    assert.equal(all.length, 9);
    const variants = all.filter(item => item.scene.id.endsWith('.converging'));
    assert.equal(variants.length, 3);
    const ids = new Set();
    for (const { scene, recipe } of variants) {
      assert.deepEqual(recipe, variants[0].recipe);
      for (const [i, { reference }] of scene.patchRefs.entries()) {
        const patch = reference.definition;
        ids.add(patch.id);
        assert.deepEqual(patch.macros.map(value => value.id).sort(), ['chamber','force','rust','scale']);
        const fundamentalHz = 440 * 2 ** ((scene.causalMappings.instruments[i].pitchCents - 6900) / 1200);
        for (const sampleRate of [44100,48000,96000]) {
          const plan = planNativeModalSource({ parameters: patch.parameters, sampleRate, fundamentalHz });
          assert.equal(plan.sourceCost, 4);
          if (patch.id.endsWith('.rivet')) {
            assert.ok(Math.abs(plan.modes[1].frequencyHz - 2310) < 1e-6);
            assert.equal(plan.modes[1].modeT60Seconds, 0.09);
          }
        }
      }
    }
    assert.equal(ids.size, 6);
    const { scene, recipe } = variants[0];
    const create = await createActualScoredWorldFactory({ masks: await loadProcgenMasks(), maxActors: 16 });
    const owner = await create(recipe.initialTerrainLayout, { recipe, scene }), { world, budget } = owner;
    const engines = variants.map(item => createCausalMusicEngine({ getGraph: () => item.scene.causalMappings }));
    const plans = variants.map(item => item.scene.patchRefs.map(patch => compileInstrumentPerformance(patch.reference.definition, descriptor.parameters)));
    const feedback = createPhysicalFeedbackController({ world, resourceBudget: budget, getGraph: () => scene.causalMappings,
      recordInput: () => ({ status: 'accepted' }) });
    let failure, impacts = 0;
    const operations = new Set();
    const observe = batch => {
      try {
        const work = batch.facts.filter(f => f.kind === 'TerrainWorkCommitted' && f.physicalPayload.changedSolidCells > 0);
        let previous;
        for (const [i, engine] of engines.entries()) {
          const starts = engine.processBatch(batch).filter(intent => intent.kind === 'begin');
          const roots = starts.map(intent => [intent.actorId, intent.sourceEventIds, intent.scoreTime]);
          if (previous) assert.deepEqual(roots, previous);
          previous = roots;
          assert.equal(starts.length, work.length);
          for (const intent of starts) {
            const source = work.find(fact => fact.actorId === intent.actorId && intent.sourceEventIds.includes(fact.eventId));
            assert.ok(source); operations.add(source.operationKind);
            const resolution = plans[i][intent.laneId].resolve({}, 0, intent);
            const applied = resolution.bindingOutcomes.find(row => row.id === 'solid-effort');
            assert.equal(applied.state, 'applied'); assert.equal(applied.sourceEventId, source.eventId);
            assert.equal(applied.sourceUnit, 'cells');
            assert.ok(resolution.values.gain01 >= 0.18 && resolution.values.gain01 <= 0.451);
          }
        }
        impacts += work.length;
        feedback.observe(batch, engines[0].physicalAnalysis());
      } catch (error) { failure = error; }
    };
    try {
      world.configurePhysicalAuthoring(scene.causalMappings, []);
      world.soundEvents.onBatch.on(observe); feedback.arm({ epoch: 'workshop-foley' });
      for (let tick = 0; tick < 400; tick++) { world.step(); if (failure) throw failure; }
      assert.deepEqual([...operations].sort(), ['bash','build','mine']); assert.ok(impacts > 10);
    } finally {
      world.soundEvents.onBatch.off(observe); await feedback.dispose().completion;
      for (const engine of engines) engine.dispose();
      await owner.dispose();
    }
  });
});
