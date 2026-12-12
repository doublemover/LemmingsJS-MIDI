import { expect } from 'chai';
import { createInstalledPerformanceSceneCatalog } from '../js/app/procgen/workstation/PerformanceSceneInstalledCatalog.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { checkPerformanceSceneRequirements } from '../js/app/procgen/workstation/PerformanceSceneRequirements.js';
import { renderPerformanceSceneRehearsal } from '../js/app/procgen/workstation/PerformanceSceneRehearsalRender.js';
import { performanceSceneHash } from '../js/app/procgen/workstation/PerformanceScene.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { ProcgenScoredTerrain } from '../js/app/procgen/ProcgenScoredTerrain.js';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { createResourceBudget } from '../js/app/resources/ResourceBudget.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';
import { createTestBackgroundJobs } from './helpers/background-worker.js';
import { baseScoredTerrainFixture } from './helpers/scored-terrain.js';
import { createCrowdKilnScores } from '../js/app/procgen/workstation/CrowdKilnScore.js';

describe('Crowd Kiln two-crew contact study', function() {
  this.timeout(90000);
  it('keeps the two real attacks and isolates sum products through the exact installed racks', async () => {
    const buildId = 'b'.repeat(64);
    const descriptors = await describeNativeInstrumentEngines([{engineId:'worklet-sine',engineVersion:1,artifactHash:'a'.repeat(64)}]);
    const items = await createCrowdKilnScores({ sourceHash:buildId,descriptor:descriptors[0] });
    const library = await createInstalledPerformanceSceneCatalog({getCatalog:async () => ({state:'bound-application-engines',executionIdentity:{buildId},descriptors})});
    const budget = createResourceBudget({limitBytes:128*1048576}), jobs = createTestBackgroundJobs({ identity: () => ({ activeExecution:'bound',buildId }) });
    const {scene,recipe} = items[0], terrain = new ProcgenScoredTerrain(baseScoredTerrainFixture([],2),recipe.initialTerrainLayout,{resourceBudget:budget,jobs});
    let world;
    const engine = createCausalMusicEngine({getGraph:()=>scene.causalMappings}), intents = [], contacts = new Set();
    try {
      expect(library.registry.page({query:'Crowd Kiln'}).rows).to.have.length(2);
      await terrain.prepare();
      world = new ProcgenLaneWorld({ masks:await loadProcgenMasks(), terrain,laneCount:2,laneHeight:96,seed:scene.seed,maxActors:8,
        cohorts:true,workstation:true,assists:false,hazardSpacing:1024,initialReleaseGesture:recipe.initialReleaseGesture });
      world.configurePhysicalAuthoring(scene.causalMappings,[]);
      let last;
      world.soundEvents.onBatch.on(batch => {
        for (const fact of batch.facts) if (fact.kind === 'ContactSpanBegan') contacts.add(fact.eventId);
        intents.push(...engine.processBatch(batch)); last=batch;
      });
      for (let step=0;step<48;step++) world.step();
      const render = async (item,entries) => {
        const sceneHash = await performanceSceneHash(item.scene);
        const source = { schema:'lemmings-scene-rehearsal-source/v1',sceneHash,initialTick:0,ticks:last.tick,sourceTimeMs:0,
          durationSeconds:(last.sourceTimeMs+last.tickDurationMs)/1000,worldId:world.worldId,generation:world.generation,seed:world.seed,intents:entries };
        const {manifest} = await renderPerformanceSceneRehearsal({scene:item.scene,sceneHash,source,recipe:item.recipe,sampleRate:48000},
          {descriptors,buildId,yieldControl:async()=>{}});
        expect(manifest.effects.semanticOnsetsAdded).to.equal(0);
        expect(manifest.effects.sourceBindings.laneIds).to.deep.equal(['kiln-high','kiln-low']);
        expect(manifest.statistics.peak).to.be.within(.001,1);
        return manifest.effects.spectrum;
      };
      for (const item of items) {
        expect(item.scene.causalMappings).to.deep.equal(scene.causalMappings);
        expect((await checkPerformanceSceneRequirements(item.scene,{resolveDependency:library.resolveDependency})).status).to.equal('ready');
      }
      const both = await render(items[0],intents), apart = await render(items[1],intents);
      expect(both.sources).to.deep.equal(apart.sources);
      expect(both.onsetCount).to.equal(2);
      expect(both.sources.every(row=>contacts.has(row.eventId))).to.equal(true);
      const one = await render(items[0],intents.filter(intent=>intent.laneId===0));
      expect(one.onsetCount).to.equal(1);
      for (const i of [0,3]) {
        expect(both.bins[i].amplitude).to.be.greaterThan(10*apart.bins[i].amplitude + 1e-6);
        expect(one.bins[i].amplitude).to.be.lessThan(both.bins[i].amplitude/10);
      }
      expect(one.bins[2].amplitude).to.be.lessThan(both.bins[2].amplitude/100);
    } finally {
      world?.dispose(); engine.dispose(); await terrain.dispose().completion; jobs.dispose(); await library.dispose().completion;
      expect(budget.diagnostics().accountedBytes).to.equal(0);
    }
  });
});
