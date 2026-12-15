import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { loadProcgenMasks } from './bench-procgen-lanes.js';
import { collectInstrumentArtifactProfiles } from './InstrumentArtifactClosure.js';
import { computeInstrumentArtifacts } from '../js/runtime/InstrumentArtifactManifest.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { createBentLadderScores } from '../js/app/procgen/workstation/BentLadderScore.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { createActualScoredWorldFactory } from '../test/helpers/actualScoredWorld.js';
import { renderCausalOwnedTake } from '../js/app/midi-ui/CausalOwnedRender.js';
import { decodeQualificationFloatWav } from '../js/midi/qualification/SoundQualificationWav.js';

const args = {};
for (const arg of process.argv.slice(2)) {
  const m = /^--(name|out)=(.+)$/.exec(arg);
  if (!m || args[m[1]]) throw new Error('Expected --name=agent or --out=path.');
  args[m[1]] = m[2];
}
const rootDir = fileURLToPath(new URL('../', import.meta.url)), digest = bytes => createHash('sha256').update(bytes).digest('hex');
const profiles = await collectInstrumentArtifactProfiles({ rootDir });
const descriptor = (await describeNativeInstrumentEngines(await computeInstrumentArtifacts(profiles.files, profiles.profiles)))
  .find(d => d.engineId === 'worklet-spectrum');
const sourceHash = digest(await readFile(new URL('../js/app/procgen/workstation/BentLadderScore.js', import.meta.url)));
const scores = await createBentLadderScores({ sourceHash, descriptor });
const { recipe, scene } = scores[0], createWorld = await createActualScoredWorldFactory({ masks: await loadProcgenMasks() });
const owner = await createWorld(recipe.initialTerrainLayout, { recipe, scene }), world = owner.world;
const engine = createCausalMusicEngine({ getGraph: () => scene.causalMappings });
const batches = [], capture = batch => batches.push(batch);
let intents;
try {
  world.configurePhysicalAuthoring(scene.causalMappings); world.soundEvents.onBatch.on(capture);
  for (let i = 0; i < 180; i++) world.step();
  intents = batches.flatMap(batch => engine.processBatch(batch));
} finally { world.soundEvents.onBatch.off(capture); engine.dispose(); await owner.dispose(); }
const identities = intents.filter(i => i.kind === 'begin').map(i => [i.actorId, i.mappingId, i.sourceEventIds, i.scoreTime.simTick]);
assert.equal(new Set(identities.map(row => row[1])).size, 4);
const hashTake = () => digest(JSON.stringify({ batches, intents })), sourceCanonicalHash = hashTake();
const endMs = Math.ceil(batches.at(-1).sourceTimeMs + batches.at(-1).tickDurationMs);
const revoice = { operation: 'sound-only-revoice', version: 1, takeId: 'take:bent-ladder', takeRevision: 1, sourceCanonicalHash,
  sourceState: 'finalized', nextSequence: null, sourceVersions: { physicalMusic: 9 }, coverage: { status: 'known-covered' },
  boundary: { status: 'captured-initial-state', state: { voices: [], sourceTimeMs: 0 } }, finalBoundaryState: { sourceTimeMs: endMs }, intents };
const result = { schema: 'bent-ladder-readback/v1', agent: args.name, node: process.version, sourceHash, artifact: descriptor.artifactHash,
  sourceCanonicalHash, identities, scope: 'Fixed physical crossings through the paired renderer. Linked stereo RMS comparison only, with no signal gain change or hearing judgment.', cases: [] };
for (const sampleRate of [44100, 48000, 96000]) {
  const renders = [];
  for (const score of scores) {
    const target = score.scene.patchRefs[0];
    const output = await renderCausalOwnedTake({ descriptor, definition: target.reference.definition, revoice, sampleRate,
      timbreTuningReadout: { sourceSet: scene.patchRefs[0].timbreTuningSet, targetSet: target.timbreTuningSet },
      startSeconds: 0, endSeconds: endMs / 1000, tail: { mode: 'boundary-release', maxSeconds: 1 } }, { yieldControl: async () => {} });
    const file = output.files[0], wav = decodeQualificationFloatWav(file.bytes), { pcmHash, timbreTuningReadout: readout, frames } = file.manifest;
    assert.equal(readout.onsets, identities.length); assert.equal(hashTake(), sourceCanonicalHash);
    let sum = 0, peak = 0;
    for (const plane of wav.planes) for (const sample of plane) { sum += sample * sample; peak = Math.max(peak, Math.abs(sample)); }
    assert.ok(peak >= 1e-8 && peak < 1);
    renders.push({ planes: wav.planes, metrics: { readout, frames, pcmHash, peak, rms: Math.sqrt(sum / (2 * frames)) } });
  }
  const [a, b] = renders, { metrics: left } = a, { metrics: right } = b;
  assert.equal(left.frames, right.frames); assert.equal(left.readout.onsetIdentityHash, right.readout.onsetIdentityHash);
  assert.notEqual(left.readout.readoutIntentHash, right.readout.readoutIntentHash);
  let squared = 0;
  for (const side of [0, 1]) for (let i = 0; i < left.frames; i++)
    squared += (a.planes[side][i] / left.rms - b.planes[side][i] / right.rms) ** 2;
  const matchedResidual = Math.sqrt(squared / (left.frames * 2));
  assert.ok(matchedResidual > 0.001);
  result.cases.push({ sampleRate, harmonic: left, stretched: right, matchedResidual });
}
const json = JSON.stringify(result, null, 2) + '\n';
if (args.out) await writeFile(args.out, json, { flag: 'wx' });
else process.stdout.write(json);
