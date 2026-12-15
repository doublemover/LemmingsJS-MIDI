import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { strict as assert } from 'node:assert';
import { OwnedSampleKernel } from '../js/app/midi-ui/worklet/OwnedSampleProcessor.js';
import { OwnedSampleReader } from '../js/app/midi-ui/worklet/OwnedSampleReader.js';
import { OWNED_SAMPLE_STATE_FIELDS as F } from '../js/app/midi-ui/worklet/OwnedSampleSource.js';
import { SAMPLE_LAYOUT } from '../js/app/midi-ui/OwnedSourceLayout.js';
import { BEGIN, UPDATE, END, APPLIED, REJECTED, ENDED, FAULTED } from '../js/app/midi-ui/worklet/OwnedSineProcessor.js';
import { createAudioResourceLeases } from '../js/app/midi-ui/AudioResourceLeases.js';
import { prepareOwnedPcmSet } from '../js/app/midi-ui/OwnedPcmSet.js';
import { computeOwnedSourceBank } from '../js/app/resources/OwnedSourceBankComputation.js';
import { singleSampleMap } from '../test/helpers/sampleMap.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const pair = /^--(name|out)=(.+)$/.exec(arg);
  if (!pair || options[pair[1]]) throw new Error('Specify --name and --out once each.');
  options[pair[1]] = pair[2];
}
if (!options.name || !options.out) throw new Error('Supply a name and a new report path.');
const sha = data => createHash('sha256').update(data).digest('hex');
const inputs = {};
for (const file of ['scripts/qualify-sample-loops.mjs', 'test/helpers/sampleMap.js', 'js/app/midi-ui/OwnedSamplePlan.js',
  'js/app/midi-ui/worklet/OwnedSampleSource.js', 'js/app/midi-ui/worklet/OwnedSampleReader.js',
  'js/app/midi-ui/worklet/OwnedSampleProcessor.js', 'js/app/midi-ui/worklet/OwnedSineProcessor.js'])
  inputs[file] = sha(await readFile(new URL('../' + file, import.meta.url)));
const rates = [44100, 48000, 96000], sourceBank = await computeOwnedSourceBank('sample-read-v1', { yieldControl: async () => {} });
const packet = (kind, frame, sequence, data) => Object.assign(new Array(SAMPLE_LAYOUT.width).fill(0),
  { 0: 1, 1: frame, 2: sequence, 3: kind, 4: 0, 5: 1, 17: 1 }, data);
const round = value => Number(value.toPrecision(8));
const cases = [], stopband = [];
const report = { schema: 'owned-sample-loop-matrix/v1', name: options.name, node: process.version, inputs,
  scope: 'Offline owned sampler and reader with synthetic source-rate PCM. No acoustic, device or live scheduling observation.',
  method: 'A 400 Hz left sine and a centered right impulse repeat every 100 ms of source time. Start at 1.25x. Measure the first four traversals, then glide to 0.75x over 20 ms. Release twice inside the next 5 ms sustain-loop seam. Source phase is integrated independently.',
  thresholds: { pitchErrorHz: 0.1, impulseTimeErrorFrames: 1, playheadErrorSourceFrames: 0.00001, peakStepRelativeToSinePeak: 0.12, foldedToneDb: -60 },
  cases, stopband };

function inspect(kernel, sourceRate, rate, reverse, gainLaw, frames) {
  const sign = reverse ? -1 : 1, step = sign * sourceRate / rate;
  const glideAt = Math.round(rate * 0.32), ramp = Math.round(rate * 0.02);
  const expectedHz = 500, period = rate * 0.08;
  const release = glideAt + ramp + Math.round(rate * (0.1 - 0.02 - 0.001) / 0.75);
  const releaseFrames = Math.ceil(rate * 0.01);
  const commands = [
    packet(BEGIN, 0, 1, { 6: 550, 7: 0.75, 8: 1, 12: 1, 13: releaseFrames, 16: rate * 2, 19: 42 }),
    packet(UPDATE, glideAt, 2, { 6: 330, 14: ramp, 15: 1 }),
    packet(END, release, 3, { 13: releaseFrames }),
    packet(END, release + 1, 4, { 13: releaseFrames })
  ];
  kernel.accept(Float64Array.from(commands.flat()), commands.length);
  const left = new Float32Array(release), right = new Float32Array(release);
  kernel.render(left, right, 0);
  const integrated = glideAt * 1.25 + ramp - 0.25 + (release - glideAt - ramp) * 0.75;
  const expected = ((reverse ? frames - 1 : 0) + integrated * step) % frames;
  const position = kernel.source.state[F.position];
  const error = Math.abs(position - (expected + frames) % frames);
  assert.ok(error < report.thresholds.playheadErrorSourceFrames, 'Pitch ramp lost the source phase');
  assert.ok(Math.min(position, frames - position) < sourceRate * 0.0025, 'Release did not land inside seam');
  assert.equal(kernel.source.state[F.turns], 4);
  const peaks = [], zero = [];
  let high = 0, jump = 0;
  for (let i = 1; i < left.length; i++) {
    assert.ok(Number.isFinite(left[i]) && Number.isFinite(right[i]));
    high = Math.max(high, Math.abs(left[i]));
    jump = Math.max(jump, Math.abs(left[i] - left[i - 1]));
    if (i > period * 0.1 && i < period * 0.9 && left[i - 1] < 0 && left[i] >= 0)
      zero.push(i - left[i] / (left[i] - left[i - 1]));
  }
  for (let i = 0; i < 4; i++) {
    const center = (i + 0.5) * period;
    let peak = Math.round(center);
    for (let j = peak - 8; j <= Math.round(center) + 8; j++) if (Math.abs(right[j]) > Math.abs(right[peak])) peak = j;
    assert.ok(Math.abs(right[peak]) > 0.001, 'A source impulse disappeared');
    peaks.push(peak);
  }
  const pitchHz = rate * (zero.length - 1) / (zero.at(-1) - zero[0]);
  const maxPeriodError = Math.max(...peaks.slice(1).map((peak, i) => Math.abs(peak - peaks[i] - period)));
  assert.ok(Math.abs(pitchHz - expectedHz) < report.thresholds.pitchErrorHz, 'Wrong pitch ratio');
  assert.ok(maxPeriodError <= report.thresholds.impulseTimeErrorFrames, 'Impulse interval drifted');
  const tail = new Float32Array(releaseFrames + 128);
  kernel.render(tail, new Float32Array(tail.length), release);
  assert.ok(tail.every(Number.isFinite));
  assert.ok(tail.subarray(releaseFrames).every(value => value === 0));
  assert.equal(kernel.active[0], 0);
  assert.equal(kernel.queueLength, 0);
  const events = Array.from({ length: kernel.receiptCount }, (_, i) => kernel.receipts[i * 6]);
  assert.equal(events.filter(type => type === APPLIED).length, 4);
  assert.equal(events.filter(type => type === ENDED).length, 1);
  assert.ok(!events.some(type => type === REJECTED || type === FAULTED));
  let prior = left.at(-1);
  for (const sample of tail) {
    jump = Math.max(jump, Math.abs(sample - prior));
    prior = sample;
  }
  assert.ok(jump / high < report.thresholds.peakStepRelativeToSinePeak, 'Excessive sine discontinuity');
  return { sourceRate, outputRate: rate, reverse, gainLaw, pitchHz: round(pitchHz), impulsePeaks: peaks,
    maxPeriodErrorFrames: round(maxPeriodError), playheadErrorSourceFrames: round(error), peakStepRelativeToSinePeak: round(jump / high),
    releaseFrame: release, releasedPosition: round(position), ended: 1, active: 0 };
}

for (const sourceRate of rates) {
  const frames = sourceRate / 10;
  const planes = [Float32Array.from({ length: frames }, (_, frame) => 0.5 * Math.sin(2 * Math.PI * 400 * frame / sourceRate)),
    Float32Array.from({ length: frames }, (_, frame) => frame === frames / 2 ? 0.5 : 0)];
  const contentHash = createHash('sha256').update(planes[0]).update(planes[1]).digest('hex');
  const buffer = { numberOfChannels: 2, length: frames, sampleRate: sourceRate, getChannelData: index => planes[index] };
  const ref = { contentHash, kind: 'sample', bytes: frames * 8, frames, channels: 2, sourceSampleRate: sourceRate };
  const pin = () => ({ ref, buffer, variant: { contentHash, frames, channels: 2, targetSampleRate: sourceRate, decoderVersion: 'source-rate-fixture' },
    isActive: () => true, retain: pin, release: () => true });
  const resources = createAudioResourceLeases();
  const set = await prepareOwnedPcmSet([pin()], { resources, owner: 'sample-loop-qualification' });
  const copy = await set.copyForProcessor();
  try {
    for (const rate of rates) for (const reverse of [false, true]) for (const gainLaw of ['linear', 'equal-power']) {
      const map = singleSampleMap(contentHash, { frames });
      map.rendererProfile = 'owned-sample-v1';
      Object.assign(map.zones[0], { rootCents: 6900, pitchRange: { minCents: 6000, maxCents: 7800, maxTransposeCents: 900 },
        playbackMode: reverse ? 'reverse' : 'forward',
        loop: { mode: 'sustain', startFrame: 0, endFrame: frames, crossfadeFrames: Math.round(0.005 * sourceRate), gainLaw } });
      const patch = { id: 'sample-loop-matrix', revision: 1, parameters: { releaseSeconds: 0.01 }, sampleMap: map,
        sampleRefs: [{ sha256: contentHash, bytes: ref.bytes, required: true }], voicePolicy: { maxVoices: 1 } };
      const kernel = new OwnedSampleKernel(rate, copy.payload, patch, 1, sourceBank);
      cases.push(inspect(kernel, sourceRate, rate, reverse, gainLaw, frames));
    }
    const reader = new OwnedSampleReader(sourceBank);
    const upper = Float32Array.from({ length: sourceRate }, (_, i) => Math.sin(2 * Math.PI * 0.375 * i));
    for (const derivative of [-4, -2, 2, 4]) {
      let squares = 0;
      for (let i = 0; i < 4096; i++) {
        const at = sourceRate / 2 + 0.37 + derivative * i;
        assert.ok(reader.read(upper, null, at, derivative, 0, upper.length));
        squares += reader.leftSample ** 2;
      }
      const relativeDb = 10 * Math.log10(Math.max(1e-30, squares / 2048));
      assert.ok(relativeDb < report.thresholds.foldedToneDb, 'Stopband rejection failed');
      stopband.push({ sourceRate, derivative, sourceHz: sourceRate * 0.375, relativeDb: round(relativeDb) });
    }
  } finally {
    await copy.release().completion;
    await set.discard().completion;
    assert.equal(resources.diagnostics().reservations, 0);
    await resources.dispose().completion;
  }
}
report.passed = true;
await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(cases.length + ' source/output loop cases and ' + stopband.length + ' stopband checks passed.');
