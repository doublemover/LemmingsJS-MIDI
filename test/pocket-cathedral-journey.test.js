import { strict as assert } from 'node:assert';
import { createActualScoredWorldFactory } from './helpers/actualScoredWorld.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { createPocketCathedralScore } from '../js/app/procgen/workstation/PocketCathedralScore.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { createSceneSpatialObservation } from '../js/app/procgen/workstation/SceneSpatialObservation.js';
import { createCausalSpatialPlayback } from '../js/app/procgen/workstation/CausalSpatialPlayback.js';
import { preparePrivateSpatialReadout } from '../js/app/midi-ui/PrivateSpatialReadout.js';
import { prepareCapturedSpatialReadout } from '../js/app/midi-ui/CapturedSpatialReadout.js';
import { hashData } from '../js/core/CanonicalData.js';

describe('Pocket Cathedral original score and captured field readout', function() {
  this.timeout(60000);
  it('reuses the same three actual routes and four contact boundaries across camera and material changes', async () => {
    const [descriptor] = await describeNativeInstrumentEngines([{ engineId: 'native-modal', engineVersion: 1, artifactHash: 'a'.repeat(64) }]);
    const { scene, recipe } = await createPocketCathedralScore({ sourceHash:'b'.repeat(64), descriptor });
    const createWorld = await createActualScoredWorldFactory({ masks:await loadProcgenMasks() });
    const owner = await createWorld(recipe.initialTerrainLayout, { scene,recipe }), { world } = owner;
    const batches = [], collect = batch => batches.push(batch), engine = createCausalMusicEngine({ getGraph: () => scene.causalMappings });
    try {
      world.configurePhysicalAuthoring(scene.causalMappings); world.soundEvents.onBatch.on(collect);
      const frames = [], original = await createSceneSpatialObservation({ scene,world });
      const alternate = structuredClone(scene);
      alternate.causalMappings.acousticMap.controls.materialResponseId = 'glass'; alternate.causalMappings.acousticMap.revision++;
      const comparison = await createSceneSpatialObservation({ scene:alternate,world });
      for (let tick=0;tick<480;tick++) {
        world.step(); const batch = batches.at(-1), intents = engine.processBatch(batch);
        original.observe(batch,intents); comparison.observe(batch,intents); frames.push({batch,intents});
      }
      const first = original.snapshot(), second = comparison.snapshot();
      assert.equal(first.onsets.length,12); assert.equal(first.updates.length,0);
      assert.deepEqual(second.onsets.map(row => row.intentId),first.onsets.map(row => row.intentId));
      assert.deepEqual(new Set(first.onsets.map(row => row.acousticMaterialState.responseId)),new Set(['felt','glass','pipe','clearing']));
      assert.ok(second.onsets.every(row => row.acousticMaterialState.patchId === 'material.glass'));
      const intents = frames.flatMap(row => row.intents), mapHash = await hashData(scene.causalMappings.acousticMap);
      for (const [source,spatial] of [[scene,first],[alternate,second]]) {
        const plan = await preparePrivateSpatialReadout({ scene: source, spatial, sampleRate: 48000,
          revoice: { intents, boundary: { state: { sourceTimeMs:0 } }, finalBoundaryState: { sourceTimeMs:batches.at(-1).sourceTimeMs } } });
        assert.equal(plan.receipt.spatialOnsets,12); assert.equal(plan.receipt.semanticOnsetsAdded,0);
        assert.equal(plan.source.materialSources.onsets.length,12);
      }
      const record = async cameraX => {
        const spatialEvents = [], player = createCausalSpatialPlayback({ world, getGraph:() => scene.causalMappings,
          session:{ acousticMapMatches: () => true, acousticMapState: () => ({ mapHash }) }, getSources:() => [], updateSources:() => [],
          getExecutionEpoch:() => 'fixture', getContext:() => ({ sampleRate:48000,currentTime:0 }), toFrame:() => 4096,
          getCameraPosition:() => ({ x:cameraX, y:0 }), isCaptureEnabled:() => true, onReceipt:row => spatialEvents.push(row) });
        try {
          for (const { batch, intents } of frames) { player.before(intents,batch); player.after(); }
          assert.equal(spatialEvents.filter(event => event.kind === 'onset').length,12);
          const saved = JSON.parse(JSON.stringify({ intents, spatialEvents, spatialCoverage: { captured:true,status:'known-covered' },
            boundary: { state: { sourceTimeMs:0 } }, finalBoundaryState: { sourceTimeMs:batches.at(-1).sourceTimeMs } }));
          const readout = await prepareCapturedSpatialReadout(saved,48000);
          assert.equal(readout.receipt.spatialOnsets,12); assert.equal(readout.receipt.nativeAdmissionHistoryRecreated,false);
          assert.ok(readout.source.intents.filter(row => row.kind === 'begin').every(row => row.spatialState.listenerMode === 'fixed-world'));
          saved.spatialEvents[0].definition.listener.position.x++;
          await assert.rejects(prepareCapturedSpatialReadout(saved,48000),/changed its definition/);
          return readout.receipt;
        } finally { const stop = player.dispose(); await stop.completion; assert.equal(stop.outcome,'complete'); }
      };
      assert.deepEqual(await record(0),await record(10000));
    } finally { world.soundEvents.onBatch.off(collect); engine.dispose(); await owner.dispose(); }
  });
});
