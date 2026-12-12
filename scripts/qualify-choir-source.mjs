import { writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { OwnedChoirKernel, CHOIR_WIDTH } from '../js/app/midi-ui/worklet/OwnedChoirProcessor.js';
import { BEGIN, PANIC } from '../js/app/midi-ui/worklet/OwnedSineProcessor.js';
import { createOwnedSourceBankPlanes } from '../js/app/resources/OwnedSourceBankData.js';
import { getOwnedSourceBankIdentity, OWNED_SOURCE_BANK_SCHEMA } from '../js/app/midi-ui/OwnedSourceBank.js';
import { createSoundSpectrumPlan } from '../js/midi/qualification/SoundSpectralTransform.js';

const options = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Use --name=NAME and optionally --out=REPORT.json');
  options[match[1]] = match[2];
}
const hash = data => createHash('sha256').update(data).digest('hex');
const sources = await Promise.all(['scripts/qualify-choir-source.mjs','js/app/midi-ui/worklet/OwnedChoirProcessor.js',
  'js/app/midi-ui/worklet/OwnedSineProcessor.js','js/midi/qualification/SoundSpectralTransform.js'].map(async path =>
  ({ path, sha256: hash(await readFile(new URL('../' + path, import.meta.url))) })));
const bank = { schema: OWNED_SOURCE_BANK_SCHEMA, id: 'choir-v1', ...getOwnedSourceBankIdentity('choir-v1'), planes: createOwnedSourceBankPlanes('choir-v1') };
const size = 16384, fft = createSoundSpectrumPlan(size), power = new Float64Array(size / 2 + 1);
const vowels = [[350,900,2200],[700,1200,2600],[300,2200,3000]];
const cases = [];
function measure(rate, frequency, vowel, breath, seconds, sizeRatio = 1) {
  const kernel = new OwnedChoirKernel(rate,1,bank), command = new Float64Array(CHOIR_WIDTH);
  command.set([1,0,1,BEGIN,0,1,frequency,.4,1,0,0,0,1,rate*.005,0,0,rate*(seconds+2),1,191,vowel/2,breath,sizeRatio,0,0,0,1]);
  kernel.accept(command,1,1);
  const samples = new Float32Array(size), sums = new Float64Array(power.length);
  let peak = 0, windows = 0, frame = 0;
  for (; frame < rate * seconds; frame += size) {
    for (let offset = 0; offset < size; offset += 128) {
      kernel.render(samples.subarray(offset,offset+128),null,frame+offset);
      kernel.receiptCount = 0;
    }
    for (const value of samples) {
      if (!Number.isFinite(value)) throw new Error('Nonfinite choir output');
      peak = Math.max(peak,Math.abs(value));
    }
    if (!frame) continue;
    fft.writePower(samples,0,power); windows++;
    for (let i = 0; i < sums.length; i++) sums[i] += power[i];
  }
  const panic = new Float64Array(CHOIR_WIDTH); panic[2] = 2; panic[3] = PANIC; kernel.accept(panic,1,2);
  for (let offset = 0; offset < 2048; offset += 128) kernel.render(samples.subarray(offset,offset+128),null,frame+offset);
  const silent = samples.subarray(1920,2048).every(value => value === 0);
  const peakNear = (center,span,halfWidth) => {
    const low = Math.ceil((center-span)*size/rate), high = Math.floor((center+span)*size/rate);
    let best = 0, max = 0;
    for (let i = low; i <= high; i++) {
      let sum = 0;
      for (let j = i - halfWidth; j <= i + halfWidth; j++) sum += sums[j];
      if (sum > max) { max = sum; best = i; }
    }
    if (!best) throw new Error('Missing pitch or resonance');
    // Interpolate only narrow voiced lines. Noise-band peaks are estimates
    // over averaged spectra, not observations of filter coefficients.
    const [a,b,c] = [best-1,best,best+1].map(i => Math.log(Math.max(1e-30,sums[i])));
    const delta = halfWidth ? 0 : Math.max(-.5,Math.min(.5,.5*(a-c)/(a-2*b+c || 1)));
    return (best + delta) * rate / size;
  };
  const measured = breath ? vowels[vowel].map((center,i) => peakNear(center/sizeRatio,[150,220,300][i]/sizeRatio,Math.round(20*size/rate))) : [peakNear(frequency,frequency*.15,0)];
  const expected = breath ? vowels[vowel].map(center => center / sizeRatio) : [frequency], errorsHz = measured.map((value,i) => Math.abs(value-expected[i]));
  const passed = peak > 0 && peak < 1 && silent && !kernel.nonfinite && errorsHz.every((error,i) => error <= (breath ? [80,120,180][i]/sizeRatio : rate/size*.06));
  cases.push({ rate, vowel, frequency, breath, sizeRatio, frames: frame, windows, peak, silent, expected, measured, errorsHz, passed });
}
for (const rate of [44100,48000,96000]) for (let vowel = 0; vowel < 3; vowel++) {
  // Full breath isolates the artificial resonances from pitched harmonics.
  for (const scale of [0.8, 1, 1.4]) {
    measure(rate,220,vowel,1,12,scale);
    if (scale !== 1) measure(rate,220,vowel,0,3,scale);
  }
  for (const pitch of [110,220,440]) measure(rate,pitch,vowel,0,60);
}
const report = { schema: 'choir-source-spectrum/v1', sources, bankHash: bank.hash, agent: options.name ?? null, runtime: process.version,
  scope: 'Owned kernel, fixed artificial landmarks, chorus and vibrato off. Digital observations only.',
  measurement: { window: 'Hann', frames: size, voicedPeakToleranceBins: .06, noisePeakToleranceHzAtUnity: [80,120,180], toleranceScaling: 'divide-by-sizeRatio', silenceAfterPanic: true },
  cases, passed: cases.every(row => row.passed) };
if (options.out) await writeFile(options.out,JSON.stringify(report,null,2)+'\n',{ flag: 'wx' });
console.log(JSON.stringify({ passed: report.passed, cases: cases.length, failures: cases.filter(row => !row.passed) }));
if (!report.passed) process.exitCode = 1;
