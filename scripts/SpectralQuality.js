import { createColorationRack, COLORATION_RECIPES } from '../js/midi/content/DubQuarryRack.js';
import { NonlinearChainKernel, nonlinearADAA1 } from '../js/app/midi-ui/worklet/NonlinearChainKernel.js';
import { BoundedDelayKernel } from '../js/app/midi-ui/worklet/BoundedDelayProcessor.js';
import { AllpassNotchKernel } from '../js/app/midi-ui/worklet/AllpassNotchProcessor.js';
import { OwnedSpectrumSource, SPECTRUM_WIDTH } from '../js/app/midi-ui/worklet/OwnedSpectrumProcessor.js';
import { SPECTRUM_FRAME_GAINS, SPECTRUM_NORMALIZATION } from '../js/app/midi-ui/worklet/SpectrumSourceTables.js';
import { OwnedSampleReader } from '../js/app/midi-ui/worklet/OwnedSampleReader.js';
import { computeOwnedSourceBank } from '../js/app/resources/OwnedSourceBankComputation.js';
import { createOwnedEffectGraphKernel } from '../js/app/midi-ui/OwnedEffectGraphKernel.js';
import { createTravelColorationRecipe, travelColorationValue } from '../js/midi/content/TravelColorationRecipes.js';
import { createSoundSpectrumPlan } from '../js/midi/qualification/SoundSpectralTransform.js';

const tau = 2 * Math.PI, frames = 8192, factor = 8, radius = 32 * factor;
const filter = Float64Array.from({ length: 2 * radius + 1 }, (_, index) => {
  const t = index - radius, phase = Math.PI * t / radius;
  const sinc = t ? Math.sin(tau * 0.47 * t / factor) / (Math.PI * t) : 0.94 / factor;
  return sinc * (0.42 + 0.5 * Math.cos(phase) + 0.08 * Math.cos(2 * phase));
});
const dc = filter.reduce((a, b) => a + b, 0);
for (let i = 0; i < filter.length; i++) filter[i] /= dc;

export function referencePcm(sample, length, latency = 0) {
  if (!Number.isSafeInteger(length) || length < 1 || length > 65536 || !Number.isFinite(latency)) throw new RangeError('Invalid reference interval.');
  const high = Float64Array.from({ length: length * factor + 2 * radius }, (_, index) => sample((index - radius) / factor - latency));
  const output = new Float64Array(length);
  for (let frame = 0; frame < length; frame++) {
    let sum = 0;
    for (let index = 0; index < filter.length; index++) sum += high[frame * factor + index] * filter[index];
    output[frame] = sum;
  }
  return output;
}
export function residual(actual, reference, maxDb) {
  if (actual.length !== reference.length || actual.length < 1024 || actual.length > 65536 || !Number.isFinite(maxDb)) throw new Error('Invalid residual domain.');
  const delta = new Float64Array(actual.length); let square = 0, energy = 0, peak = 0, maximumStep = 0;
  for (let frame = 0; frame < actual.length; frame++) {
    if (!Number.isFinite(actual[frame]) || !Number.isFinite(reference[frame])) throw new Error('Nonfinite comparison sample.');
    delta[frame] = actual[frame] - reference[frame]; peak = Math.max(peak, Math.abs(actual[frame]));
    if (frame) maximumStep = Math.max(maximumStep, Math.abs(actual[frame] - actual[frame - 1]));
    square += delta[frame] ** 2; energy += reference[frame] ** 2;
  }
  if (!(energy > 1e-14) || !Number.isFinite(energy + square)) throw new Error('Invalid comparison energy.');
  const db = 10 * Math.log10(Math.max(1e-24, square / energy));
  const fft = createSoundSpectrumPlan(1024), power = new Float64Array(513);
  let bass = 0, middle = 0, high = 0;
  for (let first = 0; first + 1024 <= actual.length; first += 512) {
    fft.writePower(delta, first, power);
    for (let bin = 0; bin <= 512; bin++) {
      if (bin < 64) bass += power[bin]; else if (bin < 320) middle += power[bin]; else high += power[bin];
    }
  }
  const total = bass + middle + high;
  return { frames: actual.length, peak, maximumStep, residualDb: db, maximumResidualDb: maxDb,
    residualFractions: total > 0 ? [bass / total, middle / total, high / total] : [0, 0, 0], passed: db <= maxDb && peak > 0 };
}
function timed(render, count = frames) {
  const output = new Float32Array(count), blocks = [];
  for (let frame = 0; frame < count; frame += 128) {
    const start = performance.now();
    for (let index = frame; index < Math.min(frame + 128, count); index++) output[index] = render(index);
    blocks.push(performance.now() - start);
  }
  blocks.sort((a, b) => a - b);
  return { output, cost: { blockFrames: 128, blocks: blocks.length, medianMs: blocks[Math.floor(blocks.length / 2)], worstMs: blocks.at(-1) } };
}
// Limits are the worst observed dB residual across all three rates, rounded up
// with 3 dB of headroom. Columns are direct, 2x ADAA and 4x ADAA.
const limits = {
  cubic: { low: [-114, -106, -108], middle: [-69, -66, -75], high: [-26, -28, -33], sweep: [-32, -32, -34],
    fm: [-58, -49, -62], percussion: [-15, -14, -22], clipping: [-36, -34, -34] },
  fold: { low: [-67, -77, -79], middle: [-40, -50, -52], high: [-18, -23, -28], sweep: [-25, -28, -30],
    fm: [-36, -42, -45], percussion: [-13, -13, -21], clipping: [-25, -26, -26] }
};
function colorationCases(rate, add) {
  const tone = (frequency, frame) => .1 * Math.sin(tau * frequency * frame / rate);
  const magnitude = (data,hz) => {
    let real = 0, imaginary = 0;
    for (let i = rate / 10; i < data.length; i++) {
      real += data[i] * Math.cos(tau * hz * i / rate);
      imaginary += data[i] * Math.sin(tau * hz * i / rate);
    }
    return Math.hypot(real, imaginary) * 2 / (data.length-rate/10);
  };
  for (const recipe of COLORATION_RECIPES) for (const grain of [1,2,3]) {
    const definition = createColorationRack({ recipe, grain, press01: .5 });
    const parameters = definition.nodes.find(node => node.id === 'color').parameters;
    const create = () => new NonlinearChainKernel({ sampleRate:rate, parameters });
    const shared = create(), a = create(), b = create();
    const duration = rate * .3, count = Math.round(duration);
    const sum = timed(i => { const x = tone(440,i)+tone(660,i); shared.sample(x,-x); return shared.leftSample; }, count);
    const separate = timed(i => { const x = tone(440,i), y = tone(660,i); a.sample(x,-x); b.sample(y,-y); return a.leftSample + b.leftSample; }, count);
    const levels = plane => {
      let peak = 0, mean = 0, power = 0;
      for (const sample of plane) { mean += sample; power += sample*sample; peak = Math.max(peak,Math.abs(sample)); }
      return { peak, dc:mean / count, rms:Math.sqrt(power/count), hz220:magnitude(plane,220), hz440:magnitude(plane,440),
        hz660:magnitude(plane,660), hz880:magnitude(plane,880) };
    };
    const common = levels(sum.output), isolated = levels(separate.output);
    const cubic = recipe === 'soft-basalt' || recipe === 'crowd-kiln';
    const passes = !shared.faults && !a.faults && !b.faults && common.peak > .01 && common.peak < 1 && Math.abs(common.dc) < .005 &&
      isolated.peak < 1 && (!cubic || common.hz220 > isolated.hz220 + .0001 && common.hz880 > isolated.hz880 + .0001);
    add({ kind:'coloration', recipe, grain, fixture:'two-tone-440-660', parameters, delay:shared.profile.processingLatencyFrames,
      domain:'normalized-wet-kernel-before-return-trim;separate-output-is-sum-of-two-independent-kernels', common, isolated,
      cost:sum.cost, independentCost:separate.cost, passed:passes });
  }
}
function nonlinearCases(rate, add) {
  const burst = t => t < 64 || t >= 6144 ? 0 : 0.75 * Math.exp(-(t - 64) / 1300) * Math.sin(tau * 0.36 * (t - 64));
  const fixtures = {
    low: t => 0.7 * Math.sin(tau * 110 * t / rate),
    middle: t => 0.7 * Math.sin(tau * 880 * t / rate),
    high: t => 0.7 * Math.sin(tau * 0.126 * t),
    sweep: t => 0.7 * Math.sin(tau * 0.002 * frames / Math.log(80) * Math.expm1(Math.log(80) * t / frames)),
    fm: t => 0.55 * Math.sin(tau * 0.031 * t + (1 + t / frames * 4) * Math.sin(tau * 0.012 * t)),
    percussion: burst,
    clipping: t => 1.4 * Math.sin(tau * t * 0.027) * (Math.cos(t * 0.005) > 0 ? 1 : 0.15)
  };
  for (const shape of ['cubic', 'fold']) for (const [name, signal] of Object.entries(fixtures)) {
    const transfer = t => {
      const x = signal(t) * 2;
      if (shape === 'fold') return 2 / Math.PI * Math.asin(Math.sin(Math.PI * x / 2));
      const v = Math.max(-1, Math.min(1, x)); return v - v ** 3 / 3;
    };
    for (const [oversample, antialiasMode] of [[1, 'direct'], [2, 'adaa1'], [4, 'adaa1']]) {
      const kernel = new NonlinearChainKernel({ sampleRate: rate, parameters: { inputHighpassHz: 0, outputDcBlockHz: 0, oversample,
        antialiasMode, stages: [{ shape, driveDb: 20 * Math.log10(2), bias: 0 }] } });
      const delay = kernel.profile.processingLatencyFrames, reference = referencePcm(transfer, frames, delay);
      const { output, cost } = timed(i => { const x = Math.fround(signal(i)); kernel.sample(x, -x); return kernel.leftSample; });
      const limit = limits[shape][name][Math.log2(oversample)];
      const metrics = residual(output.subarray(48), reference.subarray(48), limit);
      add({ kind: 'nonlinear', revision: kernel.profile.revision, shape, fixture: name, oversample, antialiasMode, internalRate: rate * oversample,
        delay, cost, ...metrics, passed: metrics.passed && !kernel.faults });
    }
    const small = [0, 1e-12, -1e-12, 0.25, 1, -1].map(x => Math.abs(nonlinearADAA1(shape, x, x + 1e-12) -
      (shape === 'cubic' ? x - x ** 3 / 3 : x)));
    if (Math.max(...small) > 1e-8) throw new Error('ADAA small-signal conditioning failed.');
  }
}
function sampleCases(rate, bank, add) {
  const reader = new OwnedSampleReader(bank), length = 32768;
  for (const speed of [-4, -1.25, 0.5, 1, 1.5, 2, 4]) {
    const base = 233 / length, upper = 10319 / length;
    const tone = x => 0.5 * Math.sin(tau * base * x) + 0.25 * Math.sin(tau * upper * x);
    const source = Float32Array.from({ length }, (_, i) => tone(i));
    const position = t => (speed < 0 ? length - 0.375 : 0.375) + speed * t;
    const { output, cost } = timed(i => {
      const cursor = ((position(i) % length) + length) % length;
      if (!reader.read(source, null, cursor, speed, 0, length, 'wrap')) throw new Error('Invalid prepared sample read.');
      return reader.leftSample;
    });
    const reference = referencePcm(t => tone(position(t)), frames);
    const limit = Math.abs(speed) === 1.5 ? -10 : Math.abs(speed) === 1.25 ? -5 : -85;
    add({ kind: 'sample', revision: reader.profile.revision, fixture: 'two-tone-periodic-wrap', speed, cost, ...residual(output, reference, limit) });
  }
}
function delayCases(rate, add) {
  const tone = t => 0.5 * Math.sin(tau * t / 32);
  for (const direction of [-1, 1]) {
    const initial = direction > 0 ? 4 : 1028;
    const kernel = new BoundedDelayKernel({ sampleRate: rate, maxDelayFrames: 2048, delayFrames: initial, feedback: 0, feedbackMaximum: 0.35,
      maximumSlew: 0.125, interpolation: 'lagrange3', wet: 1 });
    for (let t = -2048; t < 0; t++) kernel.sample(tone(t), -tone(t));
    kernel.setDelay(initial + direction * 1024);
    const { output, cost } = timed(i => { kernel.sample(tone(i), -tone(i)); return kernel.leftSample; });
    const ref = referencePcm(t => tone(t - initial - (t + 1) * direction * 0.125), frames);
    let crossings = 0;
    for (let i = 1; i < output.length; i++) if (output[i - 1] <= 0 && output[i] > 0) crossings++;
    const ratio = crossings * 32 / frames, expected = 1 - direction * 0.125, metrics = residual(output, ref, -65);
    add({ kind: 'glide', direction, ratio, expected, delay: kernel.delay, cost, ...metrics, passed: metrics.passed && Math.abs(ratio - expected) < 0.005 });
  }
  for (const interpolation of ['linear', 'lagrange3']) {
    const kernel = new BoundedDelayKernel({ sampleRate: rate, maxDelayFrames: 128, delayFrames: 32.5, interpolation, feedback: 0, feedbackMaximum: 0.35, wet: 1 });
    let sum = 0, moment = 0, notch = 0, peak = 0;
    for (let i = 0; i < 256; i++) {
      const x = i === 0 ? 1 : 0; kernel.sample(x, x); const tap = kernel.leftSample;
      sum += tap; moment += tap * i;
      notch += (x + tap) * Math.cos(tau * i / 65) / 2; peak += (x + tap) * Math.cos(tau * i / 32.5) / 2;
    }
    add({ kind: 'comb', interpolation, delay: moment / sum, notchHz: rate / 65, notch, peak, passed: Math.abs(moment / sum - 32.5) < 1e-8 && Math.abs(notch) < 0.002 && peak > 0.99 });
  }
  for (const [interpolation, minimum, feedbackMaximum] of [['linear', 1, 0.7], ['lagrange3', 2, 0.35]]) {
    const maximum = 3 * rate;
    for (const delayFrames of [minimum, maximum]) {
      const kernel = new BoundedDelayKernel({ sampleRate: rate, maxDelayFrames: maximum, delayFrames, feedback: feedbackMaximum, feedbackMaximum, wet: 1, interpolation });
      let first = null, maximumAmplitude = 0;
      for (let i = 0; i < delayFrames + 2048; i++) {
        const input = i === 0 ? 1 : 0;
        kernel.sample(input, -input);
        if (kernel.leftSample !== 0 && first === null) first = i;
        maximumAmplitude = Math.max(maximumAmplitude, Math.abs(kernel.leftSample));
      }
      kernel.panic(); kernel.sample(1, 1);
      add({ kind: 'delay-boundary', delayFrames, first, maximumAmplitude, interpolation, feedbackMaximum,
        passed: first === delayFrames && maximumAmplitude === 1 && !kernel.faults && kernel.leftSample === 0 && kernel.rightSample === 0 });
    }
  }
  const jump = new BoundedDelayKernel({ sampleRate: rate, maxDelayFrames: 130, delayFrames: 2, feedback: 0, feedbackMaximum: 0.35,
    interpolation: 'lagrange3', wet: 1, mode: 'jump', transitionFrames: 128, jumpPolicy: 'coalesce-latest' });
  for (let t = -256; t < 0; t++) jump.sample(tone(t), -tone(t));
  jump.setDelay(130); jump.setDelay(98); jump.setDelay(66);
  const output = timed(i => { jump.sample(tone(i), -tone(i)); return jump.leftSample; }, 1024);
  const metrics = residual(output.output, Float64Array.from({ length: 1024 }, (_, i) => tone(i - 2)), -120);
  add({ kind: 'jump', ...metrics, coalesced: jump.coalescedTransitions, delay: jump.delay, passed: metrics.passed && jump.delay === 66 && jump.coalescedTransitions === 2 && metrics.maximumStep < 0.1 });
}
function spectrumCases(rate, bank, add) {
  for (const frequency of [55, 440, 0.4 * rate / (rate === 96000 ? 32 : 16), 1800]) {
    const source = new OwnedSpectrumSource(rate, 1, bank), command = new Float64Array(SPECTRUM_WIDTH);
    command[18] = 193; command[20] = 16; command[21] = 0; command[23] = 1; command[76] = 0.2; command[77] = 2;
    for (let i = 0; i < 16; i++) { command[25 + i] = i + 1; command[41 + i] = 1 / (i + 1); command[57 + i] = 1; }
    if (!source.begin(0, frequency, command, 0)) throw new Error('Spectrum fixture declined.');
    command[14] = frames / 2; command[21] = 1; command[23] = 0.3;
    source.applyUpdate(0, 8 | 32, command);
    const pitch = i => frequency * 2 ** (Math.sin(tau * i / frames) / 6);
    const { output, cost } = timed(i => {
      if (i === frames / 2) { command[21] = 0; command[23] = 1; source.applyUpdate(0, 8 | 32, command); }
      return source.sample(0, pitch(i), i);
    });
    const exact = new Float64Array(frames);
    let phase = 193 / 4294967296, previous = 0, crossings = 0, lastBand;
    for (let i = 0; i < frames; i++) {
      const hz = pitch(i), scan = 1 - Math.abs(1 - 2 * (i + 1) / frames), position = 15 * scan;
      const first = Math.min(14, Math.floor(position)), fraction = position - first, limit = 0.4 * rate / hz;
      const band = Math.min(16, 2 ** Math.floor(Math.log2(limit))), blend = Math.max(0, Math.min(1, 4 * (limit / band - 1)));
      if (i && band !== lastBand) crossings++;
      lastBand = band;
      let sum = 0;
      for (let h = 1; h <= band; h++) {
        const index = 16 * first + h - 1;
        const gain = SPECTRUM_FRAME_GAINS[index] * (1 - fraction) + SPECTRUM_FRAME_GAINS[index + 16] * fraction;
        sum += gain * Math.sin(tau * phase * h) * (h > band / 2 && band > 1 ? blend : 1);
      }
      const cutoff = Math.min(rate * 0.4, hz * (32 - 21 * scan));
      previous += (sum * SPECTRUM_NORMALIZATION - previous) * (1 - Math.exp(-tau * cutoff / rate));
      exact[i] = previous; phase = (phase + hz / rate) % 1;
    }
    add({ kind: 'spectral-scan', fixture: 'pitch-bend-and-cutoff-reversal', frequency, crossings, cost, bank: bank.hash,
      reference: 'analytic phase-aligned Fourier sum with the authored partial mask', ...residual(output, exact, -75) });
  }
}
async function graphCases(rate, add) {
  for (const recipe of ['rail-comb', 'through-zero', 'return-flange', 'hollow-steps']) {
    const notch = recipe === 'hollow-steps';
    for (const transition of notch ? ['glide'] : ['glide', 'jump']) {
      const model = createTravelColorationRecipe({ recipe, transition, feedback: notch ? 0.25 : 0.35, depth01: 1 });
      const graph = await createOwnedEffectGraphKernel({ definition: model.graph, sampleRate: rate });
      let peak = 0, tail = 0, maxDelta = 0, last = 0;
      const { cost } = timed(i => {
        if (i % 128 === 0) {
          const distance = i < 2048 ? i / 8 : i < 4096 ? (4096 - i) / 8 : 0;
          graph.update(model.control.nodeId, { [model.control.parameter]: travelColorationValue(model.control, distance) });
        }
        const x = i < 4096 ? Math.sin(tau * i * 0.43) * 0.2 : 0;
        graph.sample(x, -x);
        if (!Number.isFinite(graph.leftSample) || !Number.isFinite(graph.rightSample) || Math.abs(graph.leftSample + graph.rightSample) > 1e-6) throw new Error('Invalid stereo travel response.');
        peak = Math.max(peak, Math.abs(graph.leftSample)); if (i >= 4096) tail = Math.max(tail, Math.abs(graph.leftSample));
        maxDelta = Math.max(maxDelta, Math.abs(graph.leftSample - last)); last = graph.leftSample; return last;
      });
      graph.assertHealthy(); graph.panic(); graph.sample(1, -1);
      add({ kind: 'travel-graph', recipe, transition, peak, tail, maxDelta, cost, stateBytes: graph.stateBytes,
        hash: graph.hash, passed: peak > 0 && peak < 1 && tail > 0 && graph.leftSample === 0 && graph.rightSample === 0 });
    }
  }
  const allpass = new AllpassNotchKernel({ sampleRate: rate, parameters: { wet01: 0.5, feedback: 0 } });
  const impulse = Float64Array.from({ length: frames }, (_, i) => { allpass.sample(i === 0 ? 1 : 0, 0); return allpass.leftSample; });
  // Solve the phase of four cascaded pairs independently of the render code.
  const phase = hz => [0, 1, 2, 3].reduce((sum, order) => sum + 4 * Math.atan(Math.tan(Math.PI * hz / rate) /
    Math.tan(Math.PI * 640 * 1.6 ** order / rate)), 0);
  const notches = [];
  for (let n = 0; n < 4; n++) {
    let low = 0, high = rate / 2;
    for (let step = 0; step < 48; step++) { const mid = (low + high) / 2; if (phase(mid) < Math.PI * (2 * n + 1)) low = mid; else high = mid; }
    let real = 0, imaginary = 0;
    for (let i = 0; i < impulse.length; i++) { real += impulse[i] * Math.cos(tau * low * i / rate); imaginary += impulse[i] * Math.sin(tau * low * i / rate); }
    notches.push({ hz: low, magnitude: Math.hypot(real, imaginary) });
  }
  add({ kind: 'phase-notches', notches, passed: !allpass.faults && notches.every(row => row.magnitude < 1e-7) });
}
export async function runSpectralQuality() {
  const bank = await computeOwnedSourceBank('sample-read-v1', { yieldControl: async () => {} });
  const spectrum = await computeOwnedSourceBank('spectrum-v1', { yieldControl: async () => {} });
  const cases = [];
  for (const rate of [44100, 48000, 96000]) {
    const add = value => cases.push({ rate, ...value });
    colorationCases(rate,add); nonlinearCases(rate, add); sampleCases(rate, bank, add); delayCases(rate, add);
    spectrumCases(rate, spectrum, add); await graphCases(rate, add);
  }
  return { schema: 'lemmings-spectral-quality/v1', status: cases.every(row => row.passed) ? 'passed' : 'failed',
    sampleBank: bank.hash, spectrumBank: spectrum.hash, reference: { oversample: factor, taps: filter.length, cutoffCyclesPerOutputFrame: 0.47,
      comparison: 'energy of time-aligned difference relative to reference, including passband and phase differences',
      bands: 'Hann 1024 power fractions below 1/8, between 1/8 and 5/8, and above 5/8 Nyquist', zeroFloorDb: -240 },
    costScope: 'Node wall time for 128-frame offline blocks, including host interruptions', hardware: 'not-run', listening: 'not-run', cases };
}
