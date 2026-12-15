import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { buildCircuitWorkshop } from '../js/app/resources/CircuitWorkshopBuilder.js';
import { prepareSoundContentPack } from '../js/midi/content/SoundContentPack.js';
import { hashData } from '../js/core/CanonicalData.js';
import { loadProcgenMasks } from './bench-procgen-lanes.js';
import { collectInstrumentArtifactProfiles } from './InstrumentArtifactClosure.js';
import { computeInstrumentArtifacts } from '../js/runtime/InstrumentArtifactManifest.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { createActualScoredWorldFactory } from '../test/helpers/actualScoredWorld.js';
import { createInstalledPerformanceSceneCatalog } from '../js/app/procgen/workstation/PerformanceSceneInstalledCatalog.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { createPhysicalFeedbackController } from '../js/app/procgen/workstation/physical/PhysicalFeedback.js';
import { configurePhysicalJunctions } from '../js/app/procgen/PhysicalJunctions.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const match = /^--(name|out|family|campaign)=(.+)$/.exec(arg);
  if (!match || options[match[1]]) throw new Error('Expected --name, --out or --family.');
  options[match[1]] = match[2];
}
if (options.campaign && (options.campaign !== 'boundaries' || options.family)) throw new Error('Choose one scene family or the boundaries campaign.');
const boundaries = options.campaign === 'boundaries';
const rootDir = fileURLToPath(new URL('../', import.meta.url)), digest = bytes => createHash('sha256').update(bytes).digest('hex');
const profiles = await collectInstrumentArtifactProfiles({ rootDir });
const artifacts = await computeInstrumentArtifacts(profiles.files, profiles.profiles);
const descriptors = await describeNativeInstrumentEngines(artifacts);
const buildId = digest(JSON.stringify(descriptors.map(row => [row.engineId, row.artifactHash])));
const library = await createInstalledPerformanceSceneCatalog({ getCatalog: async () => ({
  state: 'bound-application-engines', executionIdentity: { buildId }, descriptors
}) });
const createWorld = await createActualScoredWorldFactory({ maxActors: 16, masks: await loadProcgenMasks() });
const ticks = { 'builder-miner': 700, 'switchyard-breakbeat': 1400, 'glass-orbit': 2000, 'glacier-choir': 1200, 'dub-quarry': 1200, 'rescue-orchestra': 1800 };
const report = { schema: 'installed-scene-causality/v1', agent: options.name, node: process.version, descriptorHash: buildId,
  script: digest(await readFile(fileURLToPath(import.meta.url))), scope: 'Installed recipe geometry with production masks, simulated worker transport, actual world and causal engine. Empty runs pause birth admission. No device, listening or mixer inference.', rows: [] };
async function run(scene, recipe, count, paused, stopAt = null) {
  const owner = await createWorld(recipe.initialTerrainLayout, { recipe, scene, paused });
  const { world, budget } = owner, graph = scene.causalMappings;
  const engine = createCausalMusicEngine({ getGraph: () => graph, traceLimit: 0 });
  const facts = new Map(), roles = new Map(), held = new Set(), actors = new Set(), roots = new Set();
  const semantic = createHash('sha256'), motion = createHash('sha256');
  let lastIntentTick = 0;
  const articulations = new Map(), firstRoleTicks = new Map();
  let feedback, failure, begins = 0, ends = 0, maximum = 0, firstTick = null, commands = 0;
  const record = batch => {
    if (failure) return;
    try {
      assert.equal(batch.completeness.status, 'complete');
      for (const fact of batch.facts) {
        facts.set(fact.kind, (facts.get(fact.kind) || 0) + 1);
        roots.add(fact.eventId);
        if (fact.kind === 'MotionCommitted') motion.update(JSON.stringify([batch.tick, fact.actorId, fact.positionBefore, fact.positionAfter]));
      }
      const intents = engine.processBatch(batch);
      for (const intent of intents) {
        lastIntentTick = batch.tick;
        semantic.update(JSON.stringify([intent.kind, intent.voiceId, intent.sourceEventIds, intent.pitch, intent.scoreTime]));
        if (intent.kind === 'begin') {
          assert.ok(intent.sourceEventIds.some(id => roots.has(id)), scene.id + ' missing physical ancestry ' + intent.intentId);
          assert.ok(!held.has(intent.voiceId), 'duplicate begin');
          if (!firstRoleTicks.has(intent.role)) firstRoleTicks.set(intent.role, batch.tick);
          if (intent.sampleGesture) {
            const key = intent.role + '/' + intent.sampleGesture;
            assert.ok(intent.sampleKitId);
            articulations.set(key, (articulations.get(key) || 0) + 1);
          }
          actors.add(intent.actorId); held.add(intent.voiceId); begins++; firstTick ??= batch.tick;
          roles.set(intent.role, (roles.get(intent.role) || 0) + 1); maximum = Math.max(maximum, held.size);
        } else if (intent.kind === 'end') { assert.ok(held.delete(intent.voiceId), 'unmatched release'); ends++; }
        else assert.ok(held.has(intent.voiceId), 'update outside owned lifetime');
      }
      const active = engine.activeVoiceView({ limit: 4096 });
      assert.equal(active.length, begins - ends);
      for (const voice of active) assert.ok(held.has(voice.voiceId));
      feedback?.observe(batch, engine.physicalAnalysis());
    } catch (error) { failure = error; }
  };
  try {
    world.configurePhysicalAuthoring(graph, []);
    if (recipe.initialJunctions) configurePhysicalJunctions(world, recipe.initialJunctions, 1);
    if (graph.feedback?.conductors?.length) {
      feedback = createPhysicalFeedbackController({ world, getGraph: () => graph, resourceBudget: budget,
        recordInput: input => { commands += input.commands.length; return { status: 'accepted' }; } });
      feedback.arm({ epoch: 'qualification' });
    }
    world.soundEvents.onBatch.on(record);
    for (let i = 0; i < count; i++) {
      if (i === stopAt) for (let laneId = 0; laneId < scene.cost.lanes; laneId++) {
        world.enqueueIntervention({ id: 'retire-' + laneId, kind: 'nuke-lane', origin: 'manual',
          target: { generation: world.generation, laneId }, parameters: {} });
      }
      world.step(); if (failure) throw failure;
    }
    if (paused) { assert.equal(begins, 0); assert.equal(facts.get('ActorBorn') || 0, 0); }
    return { ticks: count, simulatedMs: world.simulationTimeMs, actorsAtCut: world.activeCount, lastIntentTick,
      firstRoleTicks: Object.fromEntries(firstRoleTicks), articulations: Object.fromEntries(articulations), firstTick, begins, ends, heldAtCut: held.size, maximum, contributingActors: actors.size, commands,
      motion: motion.digest('hex'), semantic: semantic.digest('hex'), facts: Object.fromEntries(facts), roles: Object.fromEntries(roles) };
  } finally {
    world.soundEvents.onBatch.off(record);
    try { await feedback?.dispose().completion; }
    finally { engine.dispose(); await owner.dispose(); }
  }
}
async function addCircuit() {
  const built = await buildCircuitWorkshop({ variant: 'clean' }, { descriptors, applicationBuildId: await hashData(artifacts),
    yieldControl: async () => {}, estimatedPeakBytes: 128 * 1048576 });
  const prepared = await prepareSoundContentPack(built.pack, { engineDescriptors: descriptors }), patch = prepared.patches[0];
  const reference = { schema: 'lemmings-sound-reference/v1', packHash: prepared.contentHash, patchId: patch.definition.id,
    revision: patch.definition.revision, definitionHash: patch.definitionHash, engineRequirement: patch.engineRequirement,
    assetHashes: [...patch.dependencies].sort(), definition: patch.archivedDefinition, drumKit: { hash: built.kitHash, definition: built.kit } };
  const added = await library.addCircuitWorkshop(reference);
  assert.equal(added.length, 6);
  assert.deepEqual(await library.addCircuitWorkshop(reference), added);
  return built.kit;
}

async function exerciseBoundary(scene, recipe, family, kit) {
  const circuit = scene.id.includes('.circuit.');
  if (family === 'glass-orbit' && scene.id.split('.').length !== 3 ||
      family === 'builder-miner' && !circuit && !scene.id.endsWith('.dry-modal') ||
      family === 'dub-quarry' && !scene.id.endsWith('.pluck-echo') ||
      family === 'rescue-orchestra' && !scene.id.endsWith('.wooden-crew')) return;
  const stopAt = family === 'glacier-choir' ? 1200 : null;
  const count = family === 'glass-orbit' ? 5100 : stopAt ? 1400 : ticks[family];
  const active = await run(scene, recipe, count, false, stopAt);
  if (family === 'glass-orbit' || stopAt) {
    assert.ok(active.begins > 0); assert.equal(active.actorsAtCut, 0, scene.id);
    assert.equal(active.heldAtCut, 0); assert.ok(active.lastIntentTick < count - 30);
    assert.equal(active.facts.ActorBorn, active.facts.ActorTerminated);
    if (family === 'glass-orbit') assert.ok(active.simulatedMs >= 300000);
  }
  if (circuit) {
    const expected = { 'landing-kick': 'deep-kick', 'builder-hat': 'closed-hat', 'blocker-reply': 'snare' };
    for (const [role, amount] of Object.entries(active.roles)) {
      const voice = kit.voices.find(row => row.id === (expected[role] || role.replace('actual-work-', '')));
      assert.ok(voice, role);
      assert.equal(active.articulations[role + '/' + voice.articulationId], amount, scene.id + ' ' + role);
    }
    assert.ok(active.begins > 0);
    const empty = await run(scene, recipe, count, true); assert.equal(empty.begins, 0);
    active.emptyStarts = empty.begins;
  }
  const key = scene.id.split('.').slice(0, 2).join('.');
  const previous = report.rows.find(row => row.scene.startsWith(key + '.'));
  if (previous) {
    assert.equal(active.motion, previous.active.motion, scene.id);
    assert.deepEqual(active.facts, previous.active.facts);
    assert.equal(active.begins, previous.active.begins);
    assert.equal(active.ends, previous.active.ends);
  }
  report.rows.push({ scene: scene.id, recipe: digest(JSON.stringify(recipe)), stopAt, active });
  console.log(scene.id, active.begins, active.ends, active.actorsAtCut);
}
try {
  const kit = boundaries ? await addCircuit() : null;
  if (boundaries) report.schema = 'installed-scene-boundaries/v1';
  let offset = 0;
  do {
    const page = library.registry.page({ limit: 64, offset });
    for (const row of page.rows) {
      const family = row.id.split('.')[0];
      if (options.family === 'list') { console.log(row.id); continue; }
      if (!Object.hasOwn(ticks, family) || options.family && family !== options.family) continue;
      const scene = library.registry.resolve(row), recipe = library.getRecipe(scene);
      if (boundaries) { await exerciseBoundary(scene, recipe, family, kit); continue; }
      const active = await run(scene, recipe, ticks[family], false), silent = await run(scene, recipe, ticks[family], true);
      report.rows.push({ scene: scene.id, recipe: digest(JSON.stringify(recipe)), active, silent });
      console.log(scene.id, active.begins, active.ends, active.heldAtCut);
    }
    offset = page.nextOffset;
  } while (offset != null);
} finally { await library.dispose()?.completion; }
if (options.family !== 'list') {
  assert.ok(report.rows.length);
  if (boundaries) {
    const familyRows = name => report.rows.filter(row => row.scene.startsWith(name + '.'));
    assert.equal(familyRows('glass-orbit').length, 9);
    assert.equal(familyRows('glacier-choir').length, 4);
    assert.equal(familyRows('switchyard-breakbeat').length, 6);
    assert.equal(familyRows('builder-miner').length, 6);
    assert.equal(familyRows('rescue-orchestra').length, 3);
    const quarry = familyRows('dub-quarry'); assert.equal(quarry.length, 3);
    const arrivals = quarry.map(row => row.active.firstRoleTicks['reply-arrival']).filter(Number.isSafeInteger);
    assert.ok(arrivals.length > 1 && Math.max(...arrivals) > Math.min(...arrivals));
  }
  if (options.out) await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
}
