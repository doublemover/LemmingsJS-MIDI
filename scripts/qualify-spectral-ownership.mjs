import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { canonicalDataText } from '../js/core/CanonicalData.js';
import { decomposeSoundSeed } from '../js/app/resources/SeedDecomposition.js';
import { createResonatorMorphMap, prepareResonatorMorphMap, evaluateResonatorMorph } from '../js/midi/content/ResonatorMorph.js';
import { prepareResonatorMorphKernelProfile, ResonatorMorphKernel } from '../js/app/midi-ui/worklet/ResonatorMorphKernel.js';
import { resolveCircularSpectrum } from '../js/midi/content/CircularSpectrum.js';
import { OwnedCircularPartials } from '../js/app/midi-ui/worklet/OwnedCircularPartials.js';
import { collectRuntimeSourceClosure } from './RuntimeSourceClosure.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(arg);
  if (!match || options[match[1]]) throw new Error('Use --name and --out.');
  options[match[1]] = match[2];
}
const root = new URL('../', import.meta.url), proof = 'content/morphs/dry-bright-proof.json';
const { input } = JSON.parse(await readFile(new URL(proof, root), 'utf8'));
const digest = data => createHash('sha256').update(data).digest('hex');
const closure = await collectRuntimeSourceClosure({ rootDir: fileURLToPath(root), resources: [proof],
  entries: ['js/app/resources/SeedDecomposition.js', 'js/app/midi-ui/worklet/ResonatorMorphKernel.js', 'js/app/midi-ui/worklet/OwnedCircularPartials.js'] });
const report = { schema: 'spectral-ownership/v1', agent: options.name, node: process.version, platform: process.platform,
  sourceHash: digest(JSON.stringify(closure.files)), scriptHash: digest(await readFile(fileURLToPath(import.meta.url))),
  scope: 'Synthetic source signals and original reviewed modal data in the production kernels. Offline wall time includes scheduling and assertions. No device or listening evidence.',
  circular: [], layers: [], morph: [] };
const map = await createResonatorMorphMap({ a: input.a, b: input.b, pairs: input.anchors, siteCorrespondence: input.siteCorrespondence,
  reviewed: true, transitionPolicy: 'paired-synthetic-held' });
const prepared = await prepareResonatorMorphMap(map, input.a, input.b);
const sin = cycles => Math.sin(cycles * 2 * Math.PI);
function circular(rate) {
  const players = [1, -1].map(sign => {
    const source = new OwnedCircularPartials(resolveCircularSpectrum({}, rate)); source.reset(0, sign > 0 ? 19 : 39);
    return { source, sign, peak: 0, energy: 0, maxPartials: 0, maxStep: 0, last: 0, samples: 0 };
  });
  let elapsed = 0, worstBlock = 0;
  for (const [seconds, distance] of [[1, 1024], [10, 0], [1, -256], [1, -768]]) {
    const frames = rate * seconds;
    for (const { source, sign } of players) {
      const from = source.state[0];
      if (distance) assert.ok(source.setSegment(from, from + sign * distance / 512, frames, elapsed));
    }
    for (let block = 0; block < frames; block += 128) {
      const start = performance.now();
      for (const row of players) {
        const { source } = row;
        for (let frame = block; frame < Math.min(block + 128, frames); frame++) {
          const value = source.sample(sin, elapsed + frame);
          if (!Number.isFinite(value) || Math.abs(value) > 0.800001 || !distance && source.state[0] !== row.sign * 2)
            throw new Error('Invalid circular phase, headroom or rest.');
          row.samples++; row.energy += value * value; row.peak = Math.max(row.peak, Math.abs(value));
          row.maxStep = Math.max(row.maxStep, Math.abs(value - row.last)); row.last = value;
          row.maxPartials = Math.max(row.maxPartials, source.state[8]);
        }
      }
      worstBlock = Math.max(worstBlock, performance.now() - start);
    }
    elapsed += frames;
    const end = distance === -768 ? 0 : distance === -256 ? 1.5 : 2;
    for (const row of players) assert.ok(row.source.state[0] === row.sign * end);
  }
  return { rate, frames: elapsed, worstBlock, blockFrames: 128, restSeconds: 10,
    actors: players.map(({ source, sign, peak, energy, maxPartials, maxStep, samples }) => {
      assert.ok(maxPartials <= source.recipe.partialCountCap && peak > 0 && energy > 0);
      return { sign, cycles: 2 * sign, returned: source.state[0], peak, rms: Math.sqrt(energy / samples), maxPartials, maxStep };
    }) };
}
async function layers(rate, size, kind) {
  const frames = 8193, pcm = new Uint8Array(frames * 8), view = new DataView(pcm.buffer);
  let random = 4103;
  for (let frame = 0; frame < frames; frame++) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    const t = frame / rate, tone = 0.2 * (sin(700 * t) + sin(711 * t)) * Math.exp(-18 * t);
    const value = kind === 'noise' ? (random / 4294967296 - 0.5) * 0.5 : kind === 'impulses' ?
      [0, size / 4 - 1, size, frames - 1].includes(frame) ? 0.7 : 0 : tone;
    view.setFloat32(frame * 8, value, true);
    view.setFloat32(frame * 8 + 4, kind === 'anti-phase' ? -value : value / 2, true);
  }
  const manifest = { schema: 'lemmings-sound-seed/v1', frames, sampleRate: rate, tap: 'fixture-frozen-source', bakedEffects: 'none-declared',
    bakedCausePolicy: 'old-events-are-baked-ancestry-only', coverage: { status: 'known-material', gaps: [], frameDomain: 'seed-local-output-frames' },
    ancestry: [{ completeParentArtifactHash: digest(pcm) }] };
  const originBytes = canonicalDataText(manifest).bytes, immutableSourceRef = digest(originBytes);
  const { value, retainedBytes } = await decomposeSoundSeed({ pcm, originBytes, source: { formatVersion: manifest.schema,
    sourceFrames: frames, sampleRate: rate, immutableSourceRef }, firstFrame: 0, endFrame: frames, sampleRate: rate,
  generation: 1, options: { fftSize: size } }, { estimatedPeakBytes: 256 * 1048576, yieldControl: async () => {} });
  assert.equal(value.recipe.outputDelayFrames, 0);
  const parts = value.components.map(component => {
    assert.equal(component.manifest.frames, frames);
    assert.equal(component.manifest.ancestry.at(-1).completeParentArtifactHash, immutableSourceRef);
    return new DataView(component.bytes.buffer, component.bytes.byteOffset + 56, frames * 8);
  });
  const energy = [0, 0, 0]; let maximum = 0, squared = 0, polarityError = 0;
  for (let i = 0; i < frames * 8; i += 4) {
    let sample = 0;
    for (const [index, part] of parts.entries()) {
      const level = part.getFloat32(i, true); energy[index] += level * level; sample += level;
      if (kind === 'anti-phase' && i % 8 === 0) polarityError = Math.max(polarityError, Math.abs(level + part.getFloat32(i + 4, true)));
    }
    const difference = sample - view.getFloat32(i, true);
    maximum = Math.max(maximum, Math.abs(difference)); squared += difference ** 2;
  }
  assert.ok(maximum < 1e-6 && polarityError < 1e-6);
  return { rate, size, kind, frames, hop: value.recipe.hopFrames, recipeHash: value.recipeHash, retainedBytes, maximum,
    rmsError: Math.sqrt(squared / (2 * frames)), polarityError, rms: energy.map(x => Math.sqrt(x / (2 * frames))) };
}
async function morph(rate) {
  const profile = await prepareResonatorMorphKernelProfile(map, input.a, input.b, rate);
  const result = { rate, profile: profile.identity, positions: 101, maxPitchErrorHz: 0, maxDecayErrorSeconds: 0,
    peak: 0, maxStep: 0, maxAdjacentRmsDb: 0, maximumBalanceDefect: 0, inputVoices: 2, rms: [] };
  for (let step = 0; step <= 100; step++) {
    const u = step / 100, kernel = new ResonatorMorphKernel(profile);
    const resolved = evaluateResonatorMorph(prepared, u, rate);
    let energy = 0, last = 0;
    const count = Math.ceil(rate * 0.1);
    for (let frame = 0; frame < count; frame++) {
      // Two signed contacts excite one shared body. Probe the first modal
      // rotation from the impulse response before the second contact.
      kernel.sample(frame === 0 ? 0.65 : frame === 67 ? -0.31 : 0, frame, u);
      if (frame === 0) {
        const stride = kernel.modes.length / resolved.modes.length;
        assert.ok(Number.isInteger(stride));
        for (const [index, mode] of resolved.modes.entries()) {
          const a = kernel.modes[stride * index + 2], b = kernel.modes[stride * index + 3];
          const frequency = Math.atan2(b, a) * rate / (2 * Math.PI);
          const decay = -Math.log(1000) / (rate * Math.log(Math.hypot(a, b)));
          assert.ok(frequency > 0 && frequency < 0.4 * rate && decay > 0);
          result.maxPitchErrorHz = Math.max(result.maxPitchErrorHz, Math.abs(mode.frequencyHz - frequency));
          result.maxDecayErrorSeconds = Math.max(result.maxDecayErrorSeconds, Math.abs(mode.t60Seconds - decay));
        }
      }
      energy += kernel.leftSample ** 2 + kernel.rightSample ** 2;
      result.maxStep = Math.max(result.maxStep, Math.abs(kernel.leftSample - last)); last = kernel.leftSample;
    }
    const rms = Math.sqrt(energy / (2 * count)), evidence = kernel.diagnostics();
    assert.ok(Number.isFinite(rms) && rms > 0 && !evidence.faults && !evidence.semanticOnsetsAdded);
    if (step) result.maxAdjacentRmsDb = Math.max(result.maxAdjacentRmsDb, Math.abs(20 * Math.log10(rms / result.rms.at(-1))));
    result.rms.push(rms);
    result.peak = Math.max(result.peak, evidence.peak);
    result.maximumBalanceDefect = Math.max(result.maximumBalanceDefect, evidence.maximumBalanceDefect);
    kernel.panic(); kernel.sample(0, count, u); assert.equal(kernel.diagnostics().energy, 0);
    assert.equal(kernel.leftSample, 0); assert.equal(kernel.rightSample, 0);
  }
  assert.ok(result.maxPitchErrorHz < 1e-6 && result.maxDecayErrorSeconds < 1e-6 && result.peak < 1);
  return result;
}
for (const rate of [44100, 48000, 96000]) {
  report.morph.push(await morph(rate));
  report.circular.push(circular(rate));
  for (const size of [512, 1024, 2048]) for (const kind of ['impulses', 'noise', 'close-decay', 'anti-phase'])
    report.layers.push(await layers(rate, size, kind));
}
await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log('Verified', report.morph.length * 101, 'modal positions,', report.circular.length, 'paired circular runs and', report.layers.length, 'neutral stereo decompositions.');
