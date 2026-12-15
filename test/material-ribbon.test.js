import { expect } from 'chai';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { createInstalledPerformanceSceneCatalog } from '../js/app/procgen/workstation/PerformanceSceneInstalledCatalog.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { ProcgenScoredTerrain } from '../js/app/procgen/ProcgenScoredTerrain.js';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { createResourceBudget } from '../js/app/resources/ResourceBudget.js';
import { SpatialTextureKernel } from '../js/app/midi-ui/worklet/SpatialTextureKernel.js';
import { planTextureTravel } from '../js/midi/content/TextureTravel.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';
import { createTestBackgroundJobs } from './helpers/background-worker.js';
import { baseScoredTerrainFixture } from './helpers/scored-terrain.js';

describe('Material Ribbon travel', function() {
  this.timeout(30000);
  it('uses a single held voice through three materials in both directions', async () => {
    const descriptors = await describeNativeInstrumentEngines(['worklet-sine', 'worklet-texture'].map(engineId => ({ engineId, engineVersion: 1, artifactHash: 'a'.repeat(64) })));
    const catalog = await createInstalledPerformanceSceneCatalog({ getCatalog: async () => ({ state: 'bound-application-engines', executionIdentity: { buildId: 'b'.repeat(64) }, descriptors }) });
    const scene = catalog.registry.resolve(catalog.registry.findSupported({ id: 'material-ribbon' }));
    const recipe = catalog.getRecipe(scene), patch = scene.patchRefs[0].reference.definition;
    expect(patch.macros).to.have.length(4);
    const budget = createResourceBudget({ limitBytes: 64 * 1048576 });
    const jobs = createTestBackgroundJobs({ identity: () => ({ activeExecution: 'bound', buildId: 'material-ribbon' }) });
    const terrain = new ProcgenScoredTerrain(baseScoredTerrainFixture([], 1), recipe.initialTerrainLayout, { resourceBudget: budget, jobs });
    await terrain.prepare();
    const world = new ProcgenLaneWorld({ masks: await loadProcgenMasks(), terrain, laneCount: 1, laneHeight: 96,
      seed: scene.seed, maxActors: 8, cohorts: true, workstation: true, assists: false, hazardSpacing: 1024,
      initialReleaseGesture: recipe.initialReleaseGesture, stallPolicy: { secondsWithoutProgress: 1000 } });
    const engine = createCausalMusicEngine({ getGraph: () => scene.causalMappings }), intents = [];
    try {
      world.configurePhysicalAuthoring(scene.causalMappings, []);
      world.soundEvents.onBatch.on(batch => intents.push(...engine.processBatch(batch)));
      for (let i = 0; i < 640; i++) world.step();
      const spans = intents.filter(intent => intent.articulationState?.travel);
      expect(intents.filter(intent => intent.kind === 'begin')).to.have.length(1);
      expect(new Set(spans.map(intent => intent.voiceId)).size).to.equal(1);
      const zones = [];
      for (const intent of spans) {
        const span = planTextureTravel(patch.parameters, intent, 0, 48000);
        const x = span.receipt.endSignedPositionPixels;
        const zone = x < 96 ? 'sand' : x < 192 ? 'cloth' : 'foam';
        if (zones.at(-1) !== zone) zones.push(zone);
      }
      expect(zones).to.deep.equal(['sand', 'cloth', 'foam', 'cloth', 'sand']);
    } finally {
      world.dispose(); engine.dispose(); await terrain.dispose().completion; jobs.dispose(); await catalog.dispose().completion;
      expect(budget.diagnostics().accountedBytes).to.equal(0);
    }
  });
  for (const rate of [44100, 48000, 96000]) it('retains pulse and filter history through rest and reverse at ' + rate, () => {
    const source = new SpatialTextureKernel(rate);
    expect(source.begin(4, 2345, 0.5, 0.8, 0.55, 0.05, 0, 300, 0, rate)).to.equal(true);
    const render = first => {
      const samples = [0, 0, 0], pulses = [0, 0, 0];
      for (let i = 0; i < rate; i++) {
        const before = source.state[24]; source.sample(first + i);
        const x = source.state[8], zone = x < 88 ? 0 : x > 104 && x < 184 ? 1 : x > 200 ? 2 : -1;
        if (zone < 0) continue;
        samples[zone] += source.leftSample ** 2;
        pulses[zone] += source.state[24] - before;
      }
      expect(samples.every(v => Number.isFinite(v) && v > 0)).to.equal(true);
      expect(pulses[1]).to.equal(0); expect(Math.min(pulses[0], pulses[2])).to.be.greaterThan(0);
      expect(source.state[25]).to.equal(0);
    };
    render(0);
    const births = source.state[24];
    expect(source.setSpan(300, 300, rate, 2 * rate)).to.equal(true);
    for (let i = rate; i < 2 * rate; i++) source.sample(i);
    expect(source.state[24]).to.equal(births);
    expect(source.setSpan(300, 0, 2 * rate, 3 * rate)).to.equal(true);
    render(2 * rate);
    expect(source.state[8]).to.equal(0);
  });
});
