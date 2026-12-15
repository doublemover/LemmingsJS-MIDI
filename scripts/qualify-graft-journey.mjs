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
import { createResonatorMorphGraph } from '../js/midi/content/ResonatorMorphGraph.js';
import { createResonatorMorphMap } from '../js/midi/content/ResonatorMorph.js';
import { prepareSoundContentPack } from '../js/midi/content/SoundContentPack.js';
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
const { input: bodies } = JSON.parse(await readFile(new URL('../content/morphs/dry-bright-proof.json', import.meta.url), 'utf8'));
const map = await createResonatorMorphMap({ a: bodies.a, b: bodies.b, pairs: bodies.anchors, siteCorrespondence: bodies.siteCorrespondence,
  reviewed: true, transitionPolicy: 'paired-synthetic-held' });
const laneIds = [...new Set(starts.map(intent => String(intent.laneId)))];
assert.equal(laneIds.length, 2);
const shared = new Map();
report.sharedBodies = [];
function reopenFile(file) {
  const bytes = Buffer.from(file.bytes), wav = decodeQualificationFloatWav(new Uint8Array(bytes));
  assert.equal(bytes.readUInt32LE(4) + 8, bytes.length);
  let manifest, pcm;
  for (let at = 12; at < bytes.length;) {
    const size = bytes.readUInt32LE(at + 4), id = bytes.toString('ascii', at, at + 4), end = at + 8 + size;
    assert.ok(end <= bytes.length);
    if (id === 'lmjs') { assert.equal(manifest, undefined); manifest = JSON.parse(bytes.toString('utf8', at + 8, end)); }
    if (id === 'data') pcm = bytes.subarray(at + 8, end);
    at = end + (size & 1);
  }
  assert.equal(manifest.pcmHash, digest(pcm));
  assert.equal(manifest.frames, wav.frames);
  assert.equal(manifest.sampleRate, wav.sampleRate);
  assert.equal(manifest.sourceCanonicalHash, sourceCanonicalHash);
  assert.equal(manifest.commands.capturedBegins, 2);
  assert.equal(manifest.stems.allCapturedLanesIncluded, true);
  assert.ok(manifest.statistics.peak > 0 && manifest.statistics.peak < 1);
  return { manifest, wav, fileHash: digest(bytes) };
}
async function verifySharedBody({ compiled, descriptor, pcm, sampleRate, sourceWindow, recipe }) {
  const reopened = await prepareSoundContentPack(JSON.parse(JSON.stringify(compiled.prepared.pack)), { engineDescriptors: descriptors });
  assert.equal(reopened.contentHash, compiled.prepared.contentHash);
  const patch = reopened.patches[0];
  assert.equal(digest(recipe.contractText), recipe.contractHash);
  assert.ok(reopened.pack.files.some(file => file.sha256 === recipe.contractHash));
  const contract = JSON.parse(recipe.contractText);
  assert.deepEqual(contract.graft.excitationCalibration, recipe.contract.graft.excitationCalibration);
  for (const asset of pcm.descriptor.assetHashes) assert.ok(reopened.pack.files.some(file => file.sha256 === asset));
  assert.equal(patch.definitionHash, compiled.prepared.patches[0].definitionHash);
  if (!shared.has(sampleRate)) shared.set(sampleRate, await createResonatorMorphGraph({
    a: bodies.a, b: bodies.b, map, morph01: 0.5, wet01: 0.2 }, sampleRate));
  const model = shared.get(sampleRate);
  const request = { revoice, definition: patch.definition, descriptor, pcm, sampleRate, startSeconds: 0, endSeconds: endMs / 1000,
    stemLaneIds: laneIds, effectGraph: model.graph, effectReturnNodeIds: ['return'], tail: { mode: 'boundary-release', maxSeconds: 1 } };
  const render = input => renderCausalOwnedTake(input, { yieldControl: async () => {} });
  const result = await render(request);
  assert.equal(result.files.length, 4);
  const files = result.files.map(reopenFile);
  const [master, first, second, body] = files;
  assert.deepEqual([first.manifest.laneId, second.manifest.laneId], laneIds);
  assert.equal(body.manifest.returnNodeId, 'return');
  const replay = await render({ ...request, effectGraph: master.manifest.effectGraph.definition, revoice: structuredClone(revoice) });
  assert.deepEqual(replay.files.map(file => digest(file.bytes)), files.map(file => file.fileHash));
  let difference = 0;
  for (const file of files) {
    assert.equal(file.wav.frames, master.wav.frames); assert.equal(file.wav.sampleRate, sampleRate);
    assert.equal(file.manifest.definitionHash, patch.definitionHash);
    assert.equal(file.manifest.engineRequirement.artifactHash, descriptor.artifactHash);
    assert.equal(file.manifest.effectGraph.hash, master.manifest.effectGraph.hash);
  }
  for (let channel = 0; channel < 2; channel++) for (let i = 0; i < master.wav.frames; i++) {
    const dry = first.wav.planes[channel][i] + second.wav.planes[channel][i];
    const residual = master.wav.planes[channel][i] - (0.8 * dry + body.wav.planes[channel][i]);
    difference = Math.max(difference, Math.abs(residual));
  }
  assert.ok(difference < 1e-6, 'Shared return differs from the aligned pre-master sum by ' + difference);
  report.sharedBodies.push({ patch: patch.definition.id, sampleRate, frames: master.wav.frames, packHash: reopened.contentHash,
    definitionHash: patch.definitionHash, sourceWindow, assetHashes: pcm.descriptor.assetHashes, rightsHash: patch.rightsHash,
    sourceBank: pcm.descriptor.bankHash, engine: master.manifest.engineRequirement, contractHash: recipe.contractHash,
    calibration: contract.graft.excitationCalibration, compilerRevision: compiled.compilerRevision, templateRevision: recipe.templateRevision,
    units: 'source-window-in-frames-at-48000-Hz', pitch: contract.pitchDeclaration,
    mapHash: model.mapHash, graphHash: master.manifest.effectGraph.hash, bodyProfile: model.profileIdentity,
    replayBytesIdentical: true, dryGain: 0.8, maximumResidual: difference,
    files: files.map(({ manifest, fileHash }) => ({ tap: manifest.tap, laneId: manifest.laneId, returnNodeId: manifest.returnNodeId,
      fileHash, pcmHash: manifest.pcmHash, peak: manifest.statistics.peak, root: manifest.sourceCanonicalHash })) });
}
const runs = recipes.map(recipe => ({ recipe, pcm: null }));
report.seedAdapter = digest(await readFile(new URL('./GraftSeedReadouts.js', import.meta.url)));
for (const { recipe, pcm, sourceWindow } of runs) {
  const compiled = await compileSoundContent(recipe.source, { targets });
  const patch = compiled.prepared.patches[0].definition, descriptor = descriptors.find(d => d.engineId === patch.engineId);
  const shuffled = await compileSoundContent({ ...recipe.source, files: [...recipe.source.files].reverse(), recipes: [...recipe.source.recipes].reverse() },
    { targets: [...targets].reverse() });
  assert.equal(shuffled.sourceHash, compiled.sourceHash);
  assert.equal(shuffled.prepared.contentHash, compiled.prepared.contentHash);
  const original = await hashData(patch);
  const variants = [patch, ...await Promise.all(['exciter-only', 'body-only'].map(async mode => {
    const prepared = await prepareGraftComparison(patch, mode);
    assert.equal(prepared.comparison.originalDefinitionHash, original);
    return prepared.definition;
  }))];
  for (const sampleRate of [44100, 48000, 96000]) {
    if (pcm) await verifySharedBody({ compiled, descriptor, pcm, sampleRate, sourceWindow, recipe });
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
assert.equal(report.sharedBodies.length, 9);
const json = JSON.stringify(report, null, 2) + '\n';
if (args.out) await writeFile(args.out, json, { flag: 'wx' });
else process.stdout.write(json);
