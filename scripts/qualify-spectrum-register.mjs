import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { compileSoundContent } from '../js/midi/content/SoundContentCompiler.js';
import { compileInstrumentPerformance } from '../js/midi/content/InstrumentPerformance.js';
import { getOwnedSourceProfile } from '../js/app/midi-ui/OwnedSourceProfiles.js';
import { OwnedSpectrumKernel } from '../js/app/midi-ui/worklet/OwnedSpectrumProcessor.js';
import { BEGIN, END, APPLIED, RECEIPT_WIDTH } from '../js/app/midi-ui/worklet/OwnedSineProcessor.js';
import { createSoundSpectrumPlan } from '../js/midi/qualification/SoundSpectralTransform.js';
import { computeOwnedSourceBank } from '../js/app/resources/OwnedSourceBankComputation.js';
import { collectInstrumentArtifactProfiles } from './InstrumentArtifactClosure.js';
import { computeInstrumentArtifacts } from '../js/runtime/InstrumentArtifactManifest.js';

const options = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Use --name=NAME and optionally --out=FILE.');
  options[match[1]] = match[2];
}
const rootDir = fileURLToPath(new URL('../', import.meta.url));
const inventory = await collectInstrumentArtifactProfiles({ rootDir });
const artifacts = await computeInstrumentArtifacts(inventory.files, inventory.profiles);
const descriptor = (await describeNativeInstrumentEngines(artifacts)).find(row => row.engineId === 'worklet-spectrum');
const source = JSON.parse(await readFile(new URL('../content/sounds/liquid-drawbars.json', import.meta.url)));
const compiled = await compileSoundContent(source, { targets: [{ descriptor }] });
const profile = getOwnedSourceProfile(descriptor.engineId), size = 8192, fft = createSoundSpectrumPlan(size);
const bank = await computeOwnedSourceBank('spectrum-v1', { yieldControl: async () => {} });
const power = new Float64Array(fft.bins), samples = new Float32Array(size), block = new Float32Array(128);
const report = { schema: 'liquid-register/v1', agent: options.name, node: process.version, artifact: descriptor.artifactHash,
  script: createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex'),
  content: compiled.prepared.contentHash, bank: bank.hash, velocities: [0.4],
  method: 'Every MIDI note from 24 to 96 at saved defaults. All sixteen binary macro corners at low, middle and high registers. The first 8192 frames measure the source itself at unity sustain. A 5 ms release isolates voice retirement. Upper-band energy above 0.4 times sample rate includes legitimate harmonics. No estimate of acoustic loudness.',
  summaries: [], cases: 0, failures: [] };
function measure(kernel, rate, note, p) {
  const frequency = 440 * 2 ** ((note - 69) / 12), release = Math.round(rate * 0.005);
  if (frequency < profile.minHz || frequency > profile.maxHz || !profile.acceptsParameters(p) || !profile.acceptsOnset(p, frequency, null, rate))
    throw new Error('Host refused register or authored controls');
  const start = kernel.lastFrame, commands = new Float64Array(profile.width * 2);
  commands.set([1,start,1,BEGIN,0,1,frequency,0.4,1,0,0,0,1,release,0,0,start+rate,1]);
  Object.assign(commands, profile.beginFields(p, 191));
  commands.set([1,start + size,2,END,0,1], profile.width);
  commands[profile.width + 13] = release; commands[profile.width + 17] = 1;
  kernel.accept(commands, 2, 1);
  for (let offset = 0; offset < size; offset += 128) kernel.render(samples.subarray(offset, offset + 128), null, start + offset);
  for (let offset = 0; offset < release + 256; offset += 128) kernel.render(block, null, start + size + offset);
  if (kernel.nonfinite || kernel.active[0] || block.some(value => value !== 0)) throw new Error('Unreleased or nonfinite source');
  for (const serial of [1, 2]) {
    let found = false;
    for (let i = 0; i < kernel.receiptCount * RECEIPT_WIDTH; i += RECEIPT_WIDTH)
      if (kernel.receipts[i] === APPLIED && kernel.receipts[i + 1] === serial) found = true;
    if (!found) throw new Error('Missing applied source command ' + serial);
  }
  fft.writePower(samples, 0, power);
  let peak = 0, square = 0, total = 0, upper = 0;
  for (const sample of samples) { peak = Math.max(peak, Math.abs(sample)); square += sample * sample; }
  for (let bin = 1; bin < power.length; bin++) {
    total += power[bin];
    if (bin >= size * 0.4) upper += power[bin];
  }
  if (!(total > 0 && peak > 0 && peak < 1 && Number.isFinite(total))) throw new Error('Missing signal or insufficient headroom');
  return { peak, rms: Math.sqrt(square / size), upperFraction: upper / total };
}
for (const patch of compiled.prepared.patches) {
  const plan = compileInstrumentPerformance(patch.definition, descriptor.parameters);
  const controls = patch.definition.macros.map(m => m.id);
  if (controls.length !== 4) throw new Error('Expected four macro dimensions.');
  for (const rate of [44100, 48000, 96000]) {
    const summary = { id: patch.definition.id, rate, count: 0, controls, peak: 0, minimumRms: Infinity, maximumRms: 0, upperFraction: 0 };
    for (let corner = -1; corner < 16; corner++) {
      const macros = corner < 0 ? {} : Object.fromEntries(controls.map((id, bit) => [id, (corner >> bit) & 1]));
      const p = plan.resolve({ variationAmount01: 0, macros }, 0).values;
      for (const note of corner < 0 ? Array.from({ length: 73 }, (_, index) => index + 24) : [24, 60, 96]) {
        report.cases++;
        try {
          const sample = measure(new OwnedSpectrumKernel(rate, 1, bank), rate, note, p);
          summary.count++;
          summary.minimumRms = Math.min(sample.rms, summary.minimumRms);
          summary.maximumRms = Math.max(sample.rms, summary.maximumRms);
          if (sample.peak > summary.peak) { summary.peak = sample.peak; summary.peakCase = { note, corner }; }
          if (sample.upperFraction > summary.upperFraction) { summary.upperFraction = sample.upperFraction; summary.upperCase = { note, corner }; }
        } catch (error) {
          report.failures.push({ id: patch.definition.id, rate, note, corner, reason: error.message });
          if (report.failures.length > 32) throw new Error(JSON.stringify(report.failures.slice(0, 3)));
        }
      }
    }
    report.summaries.push(summary);
  }
}
if (options.out) await writeFile(options.out, JSON.stringify(report, null, 2) + '\n');
else process.stdout.write(JSON.stringify(report) + '\n');
if (report.failures.length) process.exitCode = 1;
