import { createActualScoredWorldFactory } from './helpers/actualScoredWorld.js';
import { configurePhysicalJunctions } from '../js/app/procgen/PhysicalJunctions.js';
import { FrictionModalKernel } from '../js/app/midi-ui/worklet/FrictionModalKernel.js';
import { expect } from 'chai';
import { createFrictionPerformanceScore } from '../js/app/procgen/workstation/FrictionPerformanceScore.js';
import { createInstalledPerformanceSceneCatalog } from '../js/app/procgen/workstation/PerformanceSceneInstalledCatalog.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { checkPerformanceSceneRequirements } from '../js/app/procgen/workstation/PerformanceSceneRequirements.js';
import { verifyPerformanceSceneOrigin } from '../js/app/procgen/workstation/PerformanceSceneRecipe.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { planFrictionTravel } from '../js/midi/content/FrictionTravel.js';
import { sampleMotionBatch } from './helpers/sampleTraversal.js';
import { ProcgenScoredTerrain } from '../js/app/procgen/ProcgenScoredTerrain.js';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { createResourceBudget } from '../js/app/resources/ResourceBudget.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';
import { createTestBackgroundJobs } from './helpers/background-worker.js';
import { baseScoredTerrainFixture } from './helpers/scored-terrain.js';

const h = value => value.repeat(64), descriptors = () => describeNativeInstrumentEngines(['worklet-sine', 'worklet-friction'].map(engineId => ({ engineId, engineVersion: 1, artifactHash: h('a') })));
describe('Bow Orchard authored score (runtime/browser/listening qualification deferred)', function() {
  this.timeout(60000);
  it('pins the two original bodies, long route, finite cohort, manual policy and complete source closure', async () => {
    const entries = await descriptors(), catalog = await createInstalledPerformanceSceneCatalog({ getCatalog: async () => ({ state: 'bound-application-engines', executionIdentity: { buildId: h('b') }, descriptors: entries }) }), scene = catalog.registry.resolve(catalog.registry.page({ limit: 64 }).rows.find(row => row.id === 'bow-orchard'));
    expect((await checkPerformanceSceneRequirements(scene, { resolveDependency: catalog.resolveDependency })).status).to.equal('ready'); await verifyPerformanceSceneOrigin(await catalog.origin(scene), { sourceHash: h('b') });
    const recipe = catalog.getRecipe(scene); expect(recipe.initialTerrainLayout.width).to.equal(1024); expect(recipe.assistPolicy).to.equal('manual-only'); expect(recipe.initialReleaseGesture.finiteBurstCount).to.equal(2); expect(scene.initialTransport.playing).to.equal(false);
    expect(scene.patchRefs.map(patch => patch.reference.definition.parameters.frictionKind)).to.deep.equal([0, 1]); expect(scene.patchRefs.every(patch => patch.reference.definition.sampleRefs.length === 0 && patch.reference.definition.macros.length === 4)).to.equal(true); expect(scene.causalMappings.instruments.every(value => value.articulation.sustain && value.articulation.lifetimeScope === 'actorJourney')).to.equal(true);
  });
  it('keeps both brushes on a single signed path with no extra work at rest or after release', async () => {
    const catalog = await createInstalledPerformanceSceneCatalog({ getCatalog: async () => ({
      state: 'bound-application-engines', executionIdentity: { buildId: h('b') }, descriptors: await descriptors()
    }) });
    const item = catalog.registry.page({ limit: 64 }).rows.find(row => row.id === 'contact-circle.brush');
    const scene = catalog.registry.resolve(item);
    expect((await checkPerformanceSceneRequirements(scene, { resolveDependency: catalog.resolveDependency })).status).to.equal('ready');
    await verifyPerformanceSceneOrigin(await catalog.origin(scene), { sourceHash: h('b') });
    expect(scene.patchRefs.map(row => row.reference.definition.parameters.frictionKind)).to.deep.equal([2, 1]);
    for (const [laneId, patch] of scene.patchRefs.entries()) {
      const parameters = patch.reference.definition.parameters;
      const engine = createCausalMusicEngine({ getGraph: () => scene.causalMappings });
      const intents = [];
      try {
        for (const [index, [from, to]] of [[0, 8], [8, 16], [16, 16], [16, 8]].entries())
          intents.push(...engine.processBatch(sampleMotionBatch(index + 1, from, to, {
            laneId, action: 'walk', physicalPayload: { pathEvidence: 'committed-coordinate-write', contactObserved: false }
          })));
      } finally { engine.dispose(); }
      expect(intents.filter(row => row.kind === 'begin')).to.have.length(1);
      for (const rate of [44100, 48000, 96000]) {
        const kernel = new FrictionModalKernel(rate);
        const travel = intents.filter(row => row.articulationState?.travel);
        expect(travel).to.have.length(4);
        let frame = 0;
        for (const intent of travel) {
          const span = planFrictionTravel(parameters, intent, frame, rate);
          const values = [span.from * 128, span.to * 128, frame, span.endFrame];
          if (frame === 0) expect(kernel.begin(parameters.frictionKind, 440 * 2 ** ((intent.pitch.cents - 6900) / 1200), 91,
            parameters.frictionDragSlope, parameters.frictionPressure01, parameters.frictionContact01, parameters.frictionBodyMix01, ...values)).to.equal(true);
          else expect(kernel.setSpan(...values)).to.equal(true);
          const initial = kernel.diagnostics().inputWork;
          while (frame < span.endFrame) kernel.sample(frame++);
          if (span.from === span.to) expect(kernel.diagnostics().inputWork).to.equal(initial);
        }
        expect(kernel.diagnostics().peak).to.be.above(0);
        const work = kernel.diagnostics().inputWork;
        kernel.end(frame);
        const end = frame + Math.ceil(rate * parameters.releaseSeconds);
        while (frame < end) kernel.sample(frame++);
        expect(kernel.diagnostics()).to.include({ inputWork: work, faults: 0 });
      }
    }
  });
  it('does not install an approximate replacement when the required source is absent', async () => {
    const entries = (await descriptors()).filter(value => value.engineId !== 'worklet-friction'), catalog = await createInstalledPerformanceSceneCatalog({ getCatalog: async () => ({ state: 'bound-application-engines', executionIdentity: { buildId: h('b') }, descriptors: entries }) }); expect(catalog.registry.page({ limit: 64 }).rows.some(row => row.id === 'bow-orchard')).to.equal(false);
    let error; try { await createFrictionPerformanceScore({ sourceHash: h('b'), descriptor: entries[0] }); } catch (value) { error = value; } expect(error?.message).to.include('Bow Orchard');
  });
  it('keeps one body through committed motion, stationary coverage and reversal', async () => {
    const item = await createFrictionPerformanceScore({ sourceHash: h('b'), descriptor: (await descriptors()).find(value => value.engineId === 'worklet-friction') }), engine = createCausalMusicEngine({ getGraph: () => item.scene.causalMappings }), intents = [];
    for (const [index, [from, to]] of [[0, 8], [8, 16], [16, 16], [16, 8]].entries()) intents.push(...engine.processBatch(sampleMotionBatch(index + 1, from, to, { action: 'walk', physicalPayload: { pathEvidence: 'committed-coordinate-write', contactObserved: false } })));
    expect(intents.filter(intent => intent.kind === 'begin')).to.have.length(1); const travel = intents.filter(intent => intent.articulationState?.travel).map((intent, index) => planFrictionTravel(item.scene.patchRefs[0].reference.definition.parameters, intent, index * 2880, 48000)); expect(travel.some(value => value.from === value.to)).to.equal(true); expect(travel.some(value => value.to < value.from)).to.equal(true); expect(new Set(travel.map(value => value.ownerIdentity)).size).to.equal(1); engine.dispose();
  });
  it('turns Palimpsest Walk at each admitted wall with one held source and an unchanged comparison lane', async () => {
    const engines = await descriptors();
    const catalog = await createInstalledPerformanceSceneCatalog({ getCatalog: async () => ({
      state: 'bound-application-engines', executionIdentity: { buildId: h('b') }, descriptors: engines
    }) });
    const scene = catalog.registry.resolve(catalog.registry.findSupported({ id: 'palimpsest-walk' })), recipe = catalog.getRecipe(scene);
    await verifyPerformanceSceneOrigin(await catalog.origin(scene), { sourceHash: h('b') });
    const voices = scene.patchRefs.reduce((sum, row) => sum + row.reference.definition.voicePolicy.maxVoices, 0);
    expect(voices).to.equal(scene.cost.maximumVoices);
    expect(voices).to.be.at.most(engines.find(row => row.engineId === 'worklet-friction').maximumVoices);
    const make = await createActualScoredWorldFactory({ masks: await loadProcgenMasks() }), turns = [], comparisons = [];
    for (const configurationId of ['short','middle','long']) {
      const owner = await make(recipe.initialTerrainLayout, { recipe, scene });
      const { world } = owner, engine = createCausalMusicEngine({ getGraph: () => scene.causalMappings });
      const observations = [], starts = [], second = [];
      try {
        world.configurePhysicalAuthoring(scene.causalMappings, []); configurePhysicalJunctions(world, recipe.initialJunctions, 1);
        world.soundEvents.onBatch.on(batch => {
          for (const intent of engine.processBatch(batch)) {
            if (intent.laneId === 1) second.push([intent.kind, intent.scoreTime.sourceTimeMs, intent.articulationState?.travel?.to?.signedDistancePixels]);
            else {
              if (intent.kind === 'begin') starts.push(intent);
              if (intent.articulationState?.travel) observations.push(intent);
            }
          }
        });
        const request = { id: 'turn', transactionId: 'turn', kind: 'junction-request', origin: 'manual', target: { generation: world.generation },
          parameters: { request: { junctionId: 'palimpsest-turn', authoringRevision: 1, configurationId, policy: 'waitForSafeBoundary', expiryTick: 120 } } };
        expect(world.enqueueIntervention(request).status).to.equal('queued');
        for (let tick = 0; tick < 300; tick++) world.step();
        expect(world.queryJunction('palimpsest-turn').actual?.configurationId).to.equal(configurationId);
        expect(starts).to.have.length(1);
        const reversal = observations.find(row => row.articulationState.travel.to.signedDistancePixels < row.articulationState.travel.from.signedDistancePixels);
        expect(reversal?.voiceId).to.equal(starts[0].voiceId);
        turns.push(reversal.scoreTime.simTick);
        expect(second.length).to.be.greaterThan(10); comparisons.push(second);
      } finally { engine.dispose(); await owner.dispose(); }
    }
    expect(turns[0]).to.be.below(turns[1]); expect(turns[1]).to.be.below(turns[2]);
    expect(comparisons[0]).to.deep.equal(comparisons[1]); expect(comparisons[1]).to.deep.equal(comparisons[2]);
  });
  it('authors the actual compiled-source physics and reverse observation acceptance fixture', async () => {
    const item = await createFrictionPerformanceScore({ sourceHash: h('b'), descriptor: (await descriptors()).find(value => value.engineId === 'worklet-friction') }), budget = createResourceBudget({ limitBytes: 64 * 1048576 }), jobs = createTestBackgroundJobs({ identity: () => ({ activeExecution: 'bound', buildId: 'explicit-test-build' }) }), terrain = new ProcgenScoredTerrain(baseScoredTerrainFixture([], 2), item.recipe.initialTerrainLayout, { resourceBudget: budget, jobs });
    await terrain.prepare(); const world = new ProcgenLaneWorld({ masks: await loadProcgenMasks(), terrain, laneCount: 2, laneHeight: 96, seed: item.scene.seed, maxActors: 8, cohorts: true, workstation: true, assists: false, hazardSpacing: 1024, initialReleaseGesture: item.recipe.initialReleaseGesture, stallPolicy: { secondsWithoutProgress: 1000 } }), engine = createCausalMusicEngine({ getGraph: () => item.scene.causalMappings }); const facts = [], intents = [];
    world.configurePhysicalAuthoring(item.scene.causalMappings, []); world.soundEvents.onBatch.on(batch => { facts.push(...batch.facts); intents.push(...engine.processBatch(batch)); });
    try { for (let tick = 0; tick < 1000; tick++) world.step(); expect(facts.filter(fact => fact.kind === 'ActorBorn')).to.have.length(2); expect(facts.some(fact => fact.kind === 'MotionCommitted' && fact.positionBefore.x > 800 && fact.positionAfter.x < fact.positionBefore.x)).to.equal(true); const begins = intents.filter(intent => intent.kind === 'begin'); expect(begins).to.have.length(2); expect(new Set(begins.map(intent => intent.actorId)).size).to.equal(2); }
    finally { world.dispose(); engine.dispose(); await terrain.dispose().completion; jobs.dispose(); expect(budget.diagnostics().accountedBytes).to.equal(0); }
  });
});
