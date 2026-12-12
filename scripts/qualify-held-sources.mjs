import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createSoundSpectrumPlan } from '../js/midi/qualification/SoundSpectralTransform.js';
import { FrictionModalKernel } from '../js/app/midi-ui/worklet/FrictionModalKernel.js';
import { WindModalKernel } from '../js/app/midi-ui/worklet/WindModalKernel.js';
import { SpatialTextureKernel } from '../js/app/midi-ui/worklet/SpatialTextureKernel.js';
import { FRICTION_MODEL_REVISION, FRICTION_MODEL_KINDS, FRICTION_PRESSURE_DOMAINS } from '../js/midi/content/FrictionModel.js';
import { WIND_MODEL_KINDS, WIND_PRESSURE_DOMAINS, WIND_PITCH_DOMAINS } from '../js/midi/content/WindModel.js';
import { TEXTURE_EXCITER_KINDS } from '../js/midi/content/TextureExciter.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(arg);
  if (!match || options[match[1]]) throw new TypeError('Use --name=NAME and optionally --out=FILE.');
  options[match[1]] = match[2];
}
const bandsHz = [0, 125, 250, 500, 1000, 2000, 4000, 8000, 16000, 20000];
const round = value => Number(value.toPrecision(6));
const seed = 0x12345678, rows = [], plan = createSoundSpectrumPlan(32768), power = new Float64Array(plan.bins);
const db = ratio => 10 * Math.log10(Math.max(1e-18, ratio));
function spectrum(data, rate, expected, offset) {
  plan.writePower(data, offset, power);
  let peak = 0, sum = 0, weighted = 0, nearNyquist = 0, band = 0;
  const levels = new Float64Array(bandsHz.length - 1);
  for (let i = 1; i < power.length; i++) {
    const hz = i * rate / plan.size;
    if (hz > rate * 0.4) nearNyquist += power[i];
    if (hz >= 20000) continue;
    while (hz >= bandsHz[band + 1]) band++;
    levels[band] += power[i];
    sum += power[i]; weighted += hz * power[i];
    if (power[i] > power[peak] || !peak) peak = i;
  }
  if (!Number.isFinite(sum) || sum <= 0) throw new Error('Empty or invalid spectral window.');
  const peakHz = index => {
    const [a,b,c] = [index - 1, index, index + 1].map(bin => db(power[bin]));
    const delta = a + c < 2 * b ? 0.5 * (a - c) / (a + c - 2 * b) : 0;
    return (index + Math.max(-0.5, Math.min(0.5, delta))) * rate / plan.size;
  };
  const result = { dominantHz: round(peakHz(peak)), centroidHz: round(weighted / sum),
    bandDbRelative: Array.from(levels, value => round(db(value / sum))), upperFifthDbRelative: round(db(nearNyquist / sum)) };
  if (expected) {
    const center = expected * plan.size / rate;
    let best = 0;
    for (let i = Math.floor(center * 0.85); i <= Math.ceil(center * 1.15); i++)
      if (power[i] > power[i - 1] && power[i] >= power[i + 1] && power[i] > sum * 1e-4 && (!best || power[i] > power[best])) best = i;
    result.nearRootHz = best ? round(peakHz(best)) : null;
    result.nearRootCents = best ? round(1200 * Math.log2(peakHz(best) / expected)) : null;
  }
  return result;
}
function scan(family, kind, rate, root, pressure, control, speed) {
  const wind = family === 'wind', bow = family === 'friction';
  const source = wind ? new WindModalKernel(rate) : bow ? new FrictionModalKernel(rate) : new SpatialTextureKernel(rate);
  const started = wind ? source.begin(kind, root, seed, pressure, control, 1, 0.25, 0.35, 0) :
    bow ? source.begin(kind, root, seed, 0.5, pressure, 0.18, 0.12, 0, speed, 0, rate) :
      source.begin(kind, seed, control, 0.5, 0.5, kind === 3 ? 0.16 : 0.05, 0, speed, 0, rate);
  if (!started) throw new Error('Rejected ' + [family, kind, rate, root, pressure, control, speed]);
  const data = new Float64Array(rate);
  let sum = 0, squared = 0, peak = 0, quietWindows = 0, energy = 0;
  for (let i = 0; i < rate; i++) {
    source.sample(i);
    const value = data[i] = (source.leftSample + source.rightSample) * 0.5;
    sum += value; squared += value * value; energy += value * value;
    peak = Math.max(peak, Math.abs(source.leftSample), Math.abs(source.rightSample));
    if ((i + 1) % (rate / 20) === 0) {
      if (i >= rate / 4 && energy < rate / 20 * 1e-14) quietWindows++;
      energy = 0;
    }
  }
  const state = source.diagnostics?.(), intended = root && root * (state.register ? 2 : 1);
  if (state?.faults || !Number.isFinite(peak) || !(squared > 0)) throw new Error('Fault or silent gesture.');
  const first = spectrum(data, rate, intended, 0), last = spectrum(data, rate, intended, rate - plan.size);
  const row = { family, model: (wind ? WIND_MODEL_KINDS : bow ? FRICTION_MODEL_KINDS : TEXTURE_EXCITER_KINDS)[kind],
    rate, root, pressure, control, speed, peak: round(peak), mean: round(sum / rate), rms: round(Math.sqrt(squared / rate)),
    quietWindows, sha256: createHash('sha256').update(new Uint8Array(data.buffer)).digest('hex'),
    firstHz: first.nearRootHz ?? null, ...last };
  // Numerical regression bounds for the fixed gesture grid. Rosin has
  // deliberately strong upper partials, so check its local root separately.
  if (bow && (row.quietWindows || row.firstHz === null || row.nearRootHz === null || Math.abs(row.nearRootCents) > 25 ||
      kind !== 2 && Math.abs(row.dominantHz / root - 1) > 0.02)) throw new Error('Sustained friction regression ' + JSON.stringify(row));
  if (wind) {
    row.registerChanges = state.registerTransitions;
    if (state.registerTransitions > Number(kind === 2)) throw new Error('Unexpected register transition.');
  } else if (!bow) {
    row.pulses = source.state[24]; row.dropped = source.state[25];
    if (row.dropped || kind === 1 && row.pulses) throw new Error('Texture pulse budget exceeded.');
  }
  source.end(rate);
  for (let i = rate; i < 1.5 * rate; i++) source.sample(i);
  if (source.diagnostics?.().faults || bow && source.diagnostics().inputWork !== state.inputWork ||
      !wind && !bow && source.state[24] !== row.pulses) throw new Error('Release advanced the exciter.');
  rows.push(row);
}
const three = ([low, high]) => [low, (low + high) / 2, high];
for (const rate of [44100, 48000, 96000]) {
  for (let kind = 0; kind < 3; kind++) {
    for (const pressure of three(WIND_PRESSURE_DOMAINS[kind])) for (const bite of [0.35, 0.5, 0.65])
      scan('wind', kind, rate, kind === 1 ? 440 : 220, pressure, bite, null);
    for (const root of WIND_PITCH_DOMAINS[kind]) scan('wind', kind, rate, root, three(WIND_PRESSURE_DOMAINS[kind])[1], 0.5, null);
    for (const pressure of three(FRICTION_PRESSURE_DOMAINS[kind])) for (const speed of [16, 64, 120, 256, 512])
      scan('friction', kind, rate, 220, pressure, null, speed);
    for (const root of [110, 660]) scan('friction', kind, rate, root, three(FRICTION_PRESSURE_DOMAINS[kind])[1], null, 120);
  }
  for (let kind = 0; kind < 4; kind++) for (const density of [0.2, 0.5, 0.8]) for (const speed of [32, 128, 512])
    scan('texture', kind, rate, null, null, density, speed);
}
const summary = {};
for (const model of new Set(rows.map(row => row.model))) {
  const group = rows.filter(row => row.model === model);
  const range = field => {
    const values = group.map(row => row[field]).filter(Number.isFinite);
    return values.length ? [Math.min(...values), Math.max(...values)] : null;
  };
  const paired = group.filter(row => row.firstHz && row.nearRootHz);
  summary[model] = { cases: group.length, peak: range('peak'), rms: range('rms'), mean: range('mean'),
    spectralCentroidHz: range('centroidHz'), upperFifthDbRelative: range('upperFifthDbRelative'),
    pairedRoots: paired.length, maxNearRootMovementCents: paired.length ? round(Math.max(...paired.map(row => Math.abs(1200 * Math.log2(row.nearRootHz / row.firstHz))))) : null,
    quietWindows: group.reduce((total, row) => total + row.quietWindows, 0),
    registerChanges: range('registerChanges'), requestedPulses: range('pulses'), droppedPulses: range('dropped') };
}
const report = { schema: 'held-source-spectrum/v1', frictionRevision: FRICTION_MODEL_REVISION, runtime: process.version, agent: options.name, seed, bandsHz, summary,
  method: 'One second per constant input, plus 500 ms after release. Mono mid channel. First and last 32768-frame Hann windows can overlap. Relative band power uses the final window under 20 kHz. Upper fifth is energy above 0.4 times sample rate relative to energy under 20 kHz. This screen cannot distinguish aliasing from authored partials. Near-root local peaks require at least 0.01% power within 15% of the model register. Null indicates no qualifying local maximum. A quiet window is a 50 ms block below -140 dBFS RMS after 250 ms. Texture control is roughness per pixel. Wind control is bite. Speed is world pixels per second. No acoustic judgment.',
  rows };
const output = JSON.stringify(report) + '\n';
if (options.out) await writeFile(options.out, output);
else process.stdout.write(output);
