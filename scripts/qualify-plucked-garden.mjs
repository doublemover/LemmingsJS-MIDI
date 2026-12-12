import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { compileSoundContent } from '../js/midi/content/SoundContentCompiler.js';
import { compileInstrumentPerformance } from '../js/midi/content/InstrumentPerformance.js';
import { getOwnedSourceProfile } from '../js/app/midi-ui/OwnedSourceProfiles.js';
import { OwnedPluckKernel, PLUCK_WIDTH } from '../js/app/midi-ui/worklet/OwnedPluckProcessor.js';
import { BEGIN, END, UPDATE, RECEIPT_WIDTH, APPLIED, REJECTED } from '../js/app/midi-ui/worklet/OwnedSineProcessor.js';
import { createSoundSpectrumPlan } from '../js/midi/qualification/SoundSpectralTransform.js';
import { collectInstrumentArtifactProfiles } from './InstrumentArtifactClosure.js';
import { computeInstrumentArtifacts } from '../js/runtime/InstrumentArtifactManifest.js';
import { fileURLToPath } from 'node:url';

const options = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Use --name=NAME --out=FILE');
  options[match[1]] = match[2];
}
const rootDir = fileURLToPath(new URL('../',import.meta.url));
const inventory = await collectInstrumentArtifactProfiles({ rootDir });
const artifacts = await computeInstrumentArtifacts(inventory.files,inventory.profiles);
const descriptor = (await describeNativeInstrumentEngines(artifacts)).find(row => row.engineId === 'worklet-pluck');
const source = JSON.parse(await readFile(new URL('../content/sounds/plucked-garden.json',import.meta.url)));
const compiled = await compileSoundContent(source,{ targets: [{ descriptor }] });
const profile = getOwnedSourceProfile('worklet-pluck'), size = 32768, fft = createSoundSpectrumPlan(size), bins = new Float64Array(size/2+1);

function measure(patch, parameters, sampleRate, note) {
  const kernel = new OwnedPluckKernel(sampleRate,1), frequency = 440 * 2 ** ((note - 69)/12);
  const release = Math.round(parameters.releaseSeconds * sampleRate), at = sampleRate * 5;
  const packet = new Float64Array(PLUCK_WIDTH*3);
  packet.set([1,0,1,BEGIN,0,1,frequency,.4,1,0,Math.round(sampleRate*parameters.attackSeconds),0,1,release,0,0,sampleRate*7,1]);
  Object.assign(packet,profile.beginFields(parameters,191));
  const bend = new Float64Array(PLUCK_WIDTH); bend.set([1,sampleRate*4,2,UPDATE,0,1,frequency*2**(1/12)]);
  bend[14] = Math.round(sampleRate*.05); bend[15] = 1; packet.set(bend,PLUCK_WIDTH);
  const end = new Float64Array(PLUCK_WIDTH); end.set([1,at,3,END,0,1]); end[13] = release; packet.set(end,2*PLUCK_WIDTH);
  kernel.accept(packet,3,1);
  const output = new Float32Array(128), first = new Float32Array(size), power = [];
  let peak = 0, lastSignal = -1, postReleasePeak = 0, square = 0, applied = 0;
  const window = Math.round(sampleRate/100);
  for (let frame=0; frame<sampleRate*20; frame+=128) {
    kernel.render(output,null,frame);
    if (frame<size) first.set(output,frame);
    for (let i=0; i<128; i++) {
      const value = output[i], index = frame+i;
      if (!Number.isFinite(value)) throw new Error('Nonfinite pluck output');
      peak = Math.max(peak,Math.abs(value)); if (value !== 0) lastSignal = index;
      if (index>at+release+128) postReleasePeak = Math.max(postReleasePeak,Math.abs(value));
      square += value*value;
      if ((index+1)%window===0) { power.push(square/window); square = 0; }
    }
    if (kernel.source.initializationDenials || kernel.nonfinite) throw new Error('Unqualified source admission');
    for (let receipt=0; receipt<kernel.receiptCount; receipt++) {
      const start=receipt*RECEIPT_WIDTH;
      if (kernel.receipts[start]===REJECTED) throw new Error('Refused string command ' + kernel.receipts[start+1] + ' reason ' + kernel.receipts[start+5]);
      if (kernel.receipts[start]===APPLIED && kernel.receipts[start+1]>0) applied++;
    }
    kernel.receiptCount = 0;
  }
  fft.writePower(first,0,bins);
  const center = frequency * size/sampleRate, low = Math.ceil(center*.9), high = Math.floor(center*1.1);
  let bin = low;
  for (let i=low+1; i<=high; i++) if (bins[i]>bins[bin]) bin=i;
  const db = i => Math.log(Math.max(1e-30,bins[i]));
  const a = db(bin-1), b = db(bin), c = db(bin+1), hz = (bin+.5*(a-c)/(a-2*b+c||1))*sampleRate/size;
  const cents = 1200*Math.log2(hz/frequency), max = Math.max(...power);
  const decay60 = power.findLastIndex(p => p>max*1e-6) - power.indexOf(max);
  return { patch: patch.identity, definitionHash: patch.definitionHash, sampleRate, note, frequency, hz, cents, peak, decay60Seconds: decay60/100,
    lastSignal, postReleasePeak, excitationWrites: kernel.source.initializationWrites, commandsObserved: applied,
    passed: applied === 3 && Math.abs(cents)<10 && peak>0 && peak<1 && decay60>0 && postReleasePeak===0 && !kernel.active[0] };
}
const cases=[];
for (const patch of compiled.prepared.patches) {
  const plan = compileInstrumentPerformance(patch.definition,descriptor.parameters);
  const { values } = plan.resolve({ variationAmount01:0 },0);
  for (const rate of [44100,48000,96000]) for (const note of [36,48,60,72]) cases.push(measure(patch,values,rate,note));
}
const result = { schema: 'plucked-garden-spectrum/v1', agent: options.name ?? null, node: process.version, artifactHash: descriptor.artifactHash,
  scriptHash: createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex'),
  packHash: compiled.prepared.contentHash, scope: 'One kernel voice per case. A 50 ms semitone bend at 4 s, release at 5 s and digital silence to 20 s. No listening or hardware claim.',
  method: 'Hann-windowed 32768-frame spectrum with log-power quadratic peak interpolation within 10% of target. Decay uses 10 ms RMS windows above -60 dB relative to peak.',
  cases, passed: cases.every(row=>row.passed) };
if (options.out) await writeFile(options.out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({ cases:cases.length, maximumCents:Math.max(...cases.map(row=>Math.abs(row.cents))), failed:cases.filter(row=>!row.passed).slice(0,3) }));
if (!result.passed) process.exitCode=1;
