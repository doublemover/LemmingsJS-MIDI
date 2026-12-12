import { createGraftSeedReadouts } from './GraftSeedReadouts.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadProcgenMasks } from './bench-procgen-lanes.js';
import { collectInstrumentArtifactProfiles } from './InstrumentArtifactClosure.js';
import { computeInstrumentArtifacts } from '../js/runtime/InstrumentArtifactManifest.js';
import { hashData } from '../js/core/CanonicalData.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { renderCausalOwnedTake } from '../js/app/midi-ui/CausalOwnedRender.js';
import { decodeQualificationFloatWav } from '../js/midi/qualification/SoundQualificationWav.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { LemmingStateType } from '../js/lemmings/LemmingStateType.js';
import { createSealedBodyGraftRecipe, createSealedFrictionBodyTravelBinding } from '../js/midi/content/SealedBodyGraftRecipe.js';
import { createTextureBodyGraftRecipe, createTextureBodyTravelBinding } from '../js/midi/content/TextureBodyGraftRecipe.js';
import { prepareGraftComparison } from '../js/midi/content/GraftComparison.js';
import { compileSoundContent } from '../js/midi/content/SoundContentCompiler.js';
import { sampleTravelGraph } from '../test/helpers/sampleTraversal.js';

const args = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(argument);
  if (!match || args[match[1]]) throw new Error('Expected --name=agent or --out=path.');
  args[match[1]] = match[2];
}
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const rootDir = fileURLToPath(new URL('../', import.meta.url)), profiles = await collectInstrumentArtifactProfiles({ rootDir });
const descriptors = await describeNativeInstrumentEngines(await computeInstrumentArtifacts(profiles.files, profiles.profiles));
const graph = sampleTravelGraph(), mapping = graph.instruments[0], pitch = { mode: 'pitched', rootCents: 6000 };
const masks = await loadProcgenMasks(), world = new ProcgenLaneWorld({ masks, seed: 42, laneCount: 2, maxActors: 2, assists: false });
const engine = createCausalMusicEngine({ getGraph: () => graph });
const batches = [], intents = [];
let failure;
const observe = batch => {
  try { batches.push(batch); intents.push(...engine.processBatch(batch)); }
  catch (error) { failure = error; }
};
try {
  for (const actor of world.actors) {
    actor.y = world.surfaceAt(actor.laneIndex, actor.x);
    actor.setAction(world.actions[LemmingStateType.WALKING]);
  }
  world.soundEvents.onBatch.on(observe);
  for (let i = 0; i < 12; i++) { world.step(); if (failure) throw failure; }
} finally { world.soundEvents.onBatch.off(observe); engine.dispose(); world.dispose(); }
const starts = intents.filter(i => i.kind === 'begin');
assert.equal(starts.length, 2); assert.equal(new Set(starts.map(i => i.actorId)).size, 2);
assert.equal(new Set(starts.map(i => i.pitch.cents)).size, 1);
const facts = new Map(batches.flatMap(batch => batch.facts.map(fact => [fact.eventId, fact])));
for (const start of starts) assert.ok(start.sourceEventIds.some(id => facts.get(id)?.actorId === start.actorId && facts.get(id).kind === 'MotionCommitted'));
const sourceCanonicalHash = await hashData({ graph, batches, intents }, { maxBytes: 4 * 1048576, maxNodes: 200000 });
const endMs = Math.ceil(batches.at(-1).sourceTimeMs + batches.at(-1).tickDurationMs + 100);
const revoice = { operation: 'sound-only-revoice', version: 1, takeId: 'take:graft-walk', takeRevision: 1, sourceCanonicalHash,
  sourceState: 'finalized', nextSequence: null, sourceVersions: { physicalMusic: 9 }, coverage: { status: 'known-covered' },
  boundary: { status: 'captured-initial-state', state: { voices: [], sourceTimeMs: 0 } }, finalBoundaryState: { sourceTimeMs: endMs }, intents };
const report = { schema: 'physical-graft-readouts/v1', agent: args.name, node: process.version, script: digest(await readFile(fileURLToPath(import.meta.url))),
  scope: 'Two same-pitch walking actors on installed masks, controlled initial placement. In-memory physical take, fixed gain and rendered WAV readback. No listening or device inference.',
  sourceCanonicalHash, batches: batches.length, begins: starts.map(({ actorId, voiceId, scoreTime }) => ({ actorId, voiceId, scoreTime })), cases: [] };
const targets = descriptors.map(descriptor => ({ descriptor }));
const recipes = [
  ...await Promise.all(['sand-drag', 'cloth-rub', 'crackle-skin', 'foam-air'].map(textureKind =>
    createTextureBodyGraftRecipe({ originalBody: 'tin', graftBody: 'tin', textureKind, pitch, traversalBinding: createTextureBodyTravelBinding(mapping) }))),
  await createSealedBodyGraftRecipe({ originalBody: 'glass', graftBody: 'glass', pitch }),
  await createSealedBodyGraftRecipe({ originalBody: 'wood', graftBody: 'wood', pitch, transform: 'sealed-friction-body-graft',
    traversalBinding: createSealedFrictionBodyTravelBinding(mapping) })
];
const runs = recipes.map(recipe => ({ recipe, pcm: null }));
report.seedAdapter = digest(await readFile(new URL('./GraftSeedReadouts.js', import.meta.url)));
for (const { recipe, pcm, sourceWindow } of runs) {
  const compiled = await compileSoundContent(recipe.source, { targets });
  const patch = compiled.prepared.patches[0].definition, descriptor = descriptors.find(d => d.engineId === patch.engineId);
  const original = await hashData(patch);
  const variants = [patch, ...await Promise.all(['exciter-only', 'body-only'].map(async mode => {
    const prepared = await prepareGraftComparison(patch, mode);
    assert.equal(prepared.comparison.originalDefinitionHash, original);
    return prepared.definition;
  }))];
  for (const sampleRate of [44100, 48000, 96000]) {
    const results = [];
    for (const definition of variants) {
      const output = await renderCausalOwnedTake({ revoice, definition, descriptor, pcm, startSeconds: 0, endSeconds: endMs / 1000,
        sampleRate, tail: { mode: 'boundary-release', maxSeconds: 1 } }, { yieldControl: async () => {} });
      const { manifest, bytes } = output.files[0], wav = decodeQualificationFloatWav(bytes);
      if (recipe === recipes[1] && sampleRate === 48000 && definition === patch)
        runs.push(...await createGraftSeedReadouts({ bytes, manifest }, pitch));
      assert.equal(manifest.commands.capturedBegins, starts.length);
      assert.equal(manifest.sourceCanonicalHash, sourceCanonicalHash);
      let power = 0, peak = 0;
      for (const plane of wav.planes) for (const value of plane) { power += value * value; peak = Math.max(peak, Math.abs(value)); }
      assert.ok(Number.isFinite(power) && peak >= 1e-8 && peak < 1, patch.id + ' failed the signal gate at ' + sampleRate + ' Hz, peak ' + peak);
      results.push({ definition: await hashData(definition), events: await hashData(manifest.causalOnsets), frames: manifest.frames,
        pcm: manifest.pcmHash, peak, rms: Math.sqrt(power / (manifest.frames * 2)) });
    }
    assert.equal(new Set(results.map(row => row.events)).size, 1);
    assert.equal(new Set(results.map(row => row.frames)).size, 1);
    assert.equal(new Set(results.map(row => row.pcm)).size, 3);
    report.cases.push({ id: patch.id, transform: recipe.contract.transform, sourceWindow, sourceAsset: pcm?.descriptor.assetHashes[0] ?? null, engine: descriptor.engineId, artifact: descriptor.artifactHash, sampleRate, full: results[0], exciter: results[1], body: results[2] });
  }
  assert.equal(await hashData(patch), original);
}
assert.equal(await hashData({ graph, batches, intents }, { maxBytes: 4 * 1048576, maxNodes: 200000 }), sourceCanonicalHash);
const json = JSON.stringify(report, null, 2) + '\n';
if (args.out) await writeFile(args.out, json, { flag: 'wx' });
else process.stdout.write(json);
