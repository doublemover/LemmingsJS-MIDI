import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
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
  const match = /^--(name|out|family)=(.+)$/.exec(arg);
  if (!match || options[match[1]]) throw new Error('Expected --name, --out or --family.');
  options[match[1]] = match[2];
}
const rootDir = fileURLToPath(new URL('../', import.meta.url)), digest = bytes => createHash('sha256').update(bytes).digest('hex');
const profiles = await collectInstrumentArtifactProfiles({ rootDir });
const descriptors = await describeNativeInstrumentEngines(await computeInstrumentArtifacts(profiles.files, profiles.profiles));
const buildId = digest(JSON.stringify(descriptors.map(row => [row.engineId, row.artifactHash])));
const library = await createInstalledPerformanceSceneCatalog({ getCatalog: async () => ({
  state: 'bound-application-engines', executionIdentity: { buildId }, descriptors
}) });
const createWorld = await createActualScoredWorldFactory({ masks: await loadProcgenMasks() });
const ticks = { 'builder-miner': 700, 'switchyard-breakbeat': 1400, 'glass-orbit': 2000, 'glacier-choir': 1200, 'dub-quarry': 1200, 'rescue-orchestra': 1800 };
const report = { schema: 'installed-scene-causality/v1', agent: options.name, node: process.version, descriptorHash: buildId,
  script: digest(await readFile(fileURLToPath(import.meta.url))), scope: 'Installed recipe geometry with production masks, simulated worker transport, actual world and causal engine. Empty runs pause birth admission. No device, listening or mixer inference.', rows: [] };
async function run(scene, recipe, count, paused) {
  const owner = await createWorld(recipe.initialTerrainLayout, { recipe, scene, paused });
  const { world, budget } = owner, graph = scene.causalMappings;
  const engine = createCausalMusicEngine({ getGraph: () => graph, traceLimit: 0 });
  const facts = new Map(), roles = new Map(), held = new Set(), actors = new Set(), roots = new Set();
  const semantic = createHash('sha256'), motion = createHash('sha256');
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
        semantic.update(JSON.stringify([intent.kind, intent.voiceId, intent.sourceEventIds, intent.pitch, intent.scoreTime]));
        if (intent.kind === 'begin') {
          assert.ok(intent.sourceEventIds.some(id => roots.has(id)), scene.id + ' missing physical ancestry ' + intent.intentId);
          assert.ok(!held.has(intent.voiceId), 'duplicate begin');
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
    for (let i = 0; i < count; i++) { world.step(); if (failure) throw failure; }
    if (paused) { assert.equal(begins, 0); assert.equal(facts.get('ActorBorn') || 0, 0); }
    return { ticks: count, firstTick, begins, ends, heldAtCut: held.size, maximum, contributingActors: actors.size, commands,
      motion: motion.digest('hex'), semantic: semantic.digest('hex'), facts: Object.fromEntries(facts), roles: Object.fromEntries(roles) };
  } finally {
    world.soundEvents.onBatch.off(record);
    try { await feedback?.dispose().completion; }
    finally { engine.dispose(); await owner.dispose(); }
  }
}
try {
  let offset = 0;
  do {
    const page = library.registry.page({ limit: 64, offset });
    for (const row of page.rows) {
      const family = row.id.split('.')[0];
      if (options.family === 'list') { console.log(row.id); continue; }
      if (!Object.hasOwn(ticks, family) || options.family && family !== options.family) continue;
      const scene = library.registry.resolve(row), recipe = library.getRecipe(scene);
      const active = await run(scene, recipe, ticks[family], false), silent = await run(scene, recipe, ticks[family], true);
      report.rows.push({ scene: scene.id, recipe: digest(JSON.stringify(recipe)), active, silent });
      console.log(scene.id, active.begins, active.ends, active.heldAtCut);
    }
    offset = page.nextOffset;
  } while (offset != null);
} finally { await library.dispose()?.completion; }
if (options.family !== 'list') {
  assert.ok(report.rows.length);
  if (options.out) await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
}
