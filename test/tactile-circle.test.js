import assert from 'node:assert/strict';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { planNativeModalSource } from '../js/app/midi-ui/NativeModalSource.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { createTactileCircleScores } from '../js/app/procgen/workstation/TactileCircleScore.js';
import { createActualScoredWorldFactory } from './helpers/actualScoredWorld.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';

describe('Contact Circle physical ensemble', function() {
  this.timeout(60000);
  let scores;
  before(async () => {
    const [descriptor] = await describeNativeInstrumentEngines([{ engineId: 'native-modal', engineVersion: 1, artifactHash: 'a'.repeat(64) }]);
    scores = await createTactileCircleScores({ descriptor, sourceHash: 'b'.repeat(64) });
  });
  it('changes observation weights and damping without moving the four physical positions', () => {
    for (const { scene, recipe } of scores) {
      assert.deepEqual(scene.causalMappings, scores[0].scene.causalMappings);
      assert.deepEqual(recipe, scores[0].recipe);
      assert.deepEqual(scene.mix, scores[0].scene.mix);
    }
    for (let i = 0; i < 4; i++) {
      const patches = scores.map(({ scene }) => scene.patchRefs[i].reference.definition);
      for (const patch of patches) assert.deepEqual(patch.macros.map(m => m.id).sort(), ['air', 'body', 'edge', 'hardness']);
      for (const sampleRate of [44100, 48000, 96000]) {
        const frequency = 440 * 2 ** ((scores[0].scene.causalMappings.instruments[i].pitchCents - 6900) / 1200);
        const [center, edge, muted] = patches.map(({ parameters }) => planNativeModalSource({ fundamentalHz: frequency, sampleRate, parameters }));
        assert.equal(center.sourceCost, 4); assert.equal(edge.sourceCost, 4); assert.equal(muted.sourceCost, 4);
        assert.notDeepEqual(center.modes.map(m => m.gain01), edge.modes.map(m => m.gain01));
        assert.deepEqual(center.modes.map(m => m.frequencyHz), edge.modes.map(m => m.frequencyHz));
        assert.ok(muted.longestT60Seconds < edge.longestT60Seconds && edge.longestT60Seconds < center.longestT60Seconds);
      }
    }
  });
  it('owns sixteen distinct entrants and never generates a pulse for a missing wall impact', async () => {
    const createWorld = await createActualScoredWorldFactory({ masks: await loadProcgenMasks(), maxActors: 16 });
    const { recipe, scene } = scores[0], owner = await createWorld(recipe.initialTerrainLayout, { recipe, scene });
    const engines = scores.map(item => createCausalMusicEngine({ getGraph: () => item.scene.causalMappings }));
    const entrants = new Set(), actors = new Set(), ticks = new Set(), roles = new Set();
    let failure;
    const observe = batch => {
      try {
        for (const fact of batch.facts) if (fact.kind === 'ActorBorn') entrants.add(fact.actorId);
        const impacts = batch.facts.filter(f => f.kind === 'ContactResolved' && f.causeKind === 'wall');
        const [a, b, c] = engines.map(engine => engine.processBatch(batch));
        assert.deepEqual(a, b); assert.deepEqual(a, c);
        const starts = a.filter(intent => intent.kind === 'begin');
        assert.equal(starts.length, impacts.length);
        for (const intent of starts) {
          assert.ok(impacts.some(f => f.actorId === intent.actorId && intent.sourceEventIds.includes(f.eventId)));
          actors.add(intent.actorId); ticks.add(intent.scoreTime.simTick); roles.add(intent.role);
        }
      } catch (error) { failure = error; }
    };
    try {
      owner.world.configurePhysicalAuthoring(scene.causalMappings);
      owner.world.soundEvents.onBatch.on(observe);
      for (let i = 0; i < 460; i++) { owner.world.step(); if (failure) throw failure; }
      assert.equal(entrants.size, 16); assert.deepEqual(actors, entrants);
      assert.ok(ticks.size >= 12); assert.equal(roles.size, 4);
      for (const engine of engines) assert.equal(engine.activeVoiceView().length, 0);
    } finally {
      owner.world.soundEvents.onBatch.off(observe);
      for (const engine of engines) engine.dispose();
      await owner.dispose();
    }
  });
});
