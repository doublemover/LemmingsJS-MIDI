import { createHash } from 'node:crypto';
import { analyzeSoundSeedWindow } from '../js/app/resources/SoundSeedWindowAnalysis.js';
import { bakeFiniteFmExcitation } from '../js/app/resources/FiniteFmExcitation.js';
import { createFiniteFmBodyGraftRecipe } from '../js/midi/content/FiniteFmBodyGraftRecipe.js';
import { createSoundSeedGraftRecipe } from '../js/midi/content/SoundSeedGraftRecipe.js';
import { inspectOwnedSoundSeedHeader } from '../js/app/midi-ui/OwnedSoundSeedSource.js';
import { createOwnedPcmSetDescriptor } from '../js/app/resources/OwnedPcmSetVerification.js';
import { sampleTraversalBinding } from '../test/helpers/sampleTraversal.js';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const controls = { estimatedPeakBytes: 64 * 1048576, yieldControl: async () => {} };

async function decodeSeed({ bytes, assetHash }) {
  const { frames, dataOffset, sampleRate } = inspectOwnedSoundSeedHeader(bytes.subarray(0, 56), bytes.length);
  const view = new DataView(bytes.buffer, bytes.byteOffset + dataOffset, frames * 8);
  const planes = [0, 1].map(side => Float32Array.from({ length: frames }, (_, i) => view.getFloat32(i * 8 + side * 4, true)));
  const raw = Buffer.concat(planes.map(plane => Buffer.from(plane.buffer)));
  let peak = 0;
  for (const plane of planes) for (const sample of plane) peak = Math.max(peak, Math.abs(sample));
  const fields = { schema: 'lemmings-owned-pcm-bank/v1', assetHash, pcmHash: hash(raw), format: 'float32-planar-le',
    sourceFrames: frames, sourceSampleRate: sampleRate, frames, sampleRate, channels: 2, bytes: frames * 8,
    decoderVersion: 'fixture-float32-wav-v1', peak, sampleMagnitudeLimit: 16, evidence: 'copied-decoded-pcm-not-acoustic-qualification' };
  const descriptor = { ...fields, bankHash: hash(JSON.stringify(fields)) };
  return { descriptor: await createOwnedPcmSetDescriptor([descriptor]), banks: [{ descriptor, planes }] };
}

// Derive every sample from the same actual performance used to drive the
// procedural bodies. The FM generator retains ancestry but ignores parent PCM.
export async function createGraftSeedReadouts({ bytes, manifest }, pitch) {
  const { dataOffset, sampleRate, frames } = inspectOwnedSoundSeedHeader(bytes.subarray(0, 56), bytes.length);
  const count = Math.round(sampleRate * 0.25);
  // Place the strongest stereo transient within the first pixel of travel.
  // Beginning at the semantic onset can select a silent physical pre-roll.
  const view = new DataView(bytes.buffer, bytes.byteOffset + dataOffset, frames * 8);
  let maximum = 0, strongest = 0;
  for (let i = 0; i < frames; i++) {
    const peak = Math.max(Math.abs(view.getFloat32(i * 8, true)), Math.abs(view.getFloat32(i * 8 + 4, true)));
    if (peak > maximum) { maximum = peak; strongest = i; }
  }
  if (maximum < 1e-8 || frames < count) throw new Error('No suitable physical source for the excitation window.');
  const firstFrame = Math.max(0, Math.min(strongest - 32, frames - count)), endFrame = firstFrame + count;
  const { value: seed } = await analyzeSoundSeedWindow({ sampleRate, firstFrame, endFrame, generation: 1,
    pcm: bytes.slice(dataOffset + firstFrame * 8, dataOffset + endFrame * 8), originBytes: new TextEncoder().encode(JSON.stringify(manifest)),
    source: { originKind: 'OFFLINE REVOICE', immutableSourceRef: manifest.sourceCanonicalHash, sourceDigest: hash(bytes),
      formatVersion: manifest.schema, sourceFrames: frames, sampleRate, originalFrameDomain: 'artifact-local-output-frames',
      parentTimelineOriginFrame: manifest.timelineZeroSourceFrame ?? 0, sourceTap: manifest.tap ?? manifest.renderTap ?? 'offline-render' }
  }, controls);
  const fm = await bakeFiniteFmExcitation({ parentManifest: seed.manifest, parentAssetHash: seed.assetHash, sampleRate }, controls);
  const options = asset => ({ assetHash: asset.assetHash, manifest: asset.manifest, byteLength: asset.bytes.length, pitch, graftBody: 'glass' });
  const frozen = await decodeSeed(seed);
  const sourceWindow = { parent: hash(bytes), firstFrame, endFrame, strongest, peak: maximum };
  return [
    { recipe: await createSoundSeedGraftRecipe(options(seed)), pcm: frozen },
    { recipe: await createSoundSeedGraftRecipe({ ...options(seed), transform: 'motion-body-graft', traversalBinding: sampleTraversalBinding({ framesPerWorldPixel: 768 }) }), pcm: frozen },
    { recipe: await createFiniteFmBodyGraftRecipe(options(fm)), pcm: await decodeSeed(fm) }
  ].map(run => ({ ...run, sourceWindow }));
}
