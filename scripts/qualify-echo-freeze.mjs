import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { createQuarryEcho, createQuarryTape } from '../js/midi/content/DubQuarryRack.js';
import { createOwnedEffectGraphKernel } from '../js/app/midi-ui/OwnedEffectGraphKernel.js';
import { SpectralFreezeKernel } from '../js/app/midi-ui/worklet/SpectralFreezeKernel.js';
import { decodeQualificationFloatWav } from '../js/midi/qualification/SoundQualificationWav.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const found = /^--(name|input|out)=(.+)$/.exec(arg);
  if (!found || options[found[1]]) throw new Error('Use --name, --input and --out.');
  options[found[1]] = found[2];
}
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = path => readFile(join(options.input,path));
const {report}=JSON.parse(await read('report.json'));
const row=report.results.find(r=>r.case.role==='baseline' && r.sourceFixture.density==='medium' && r.semanticReceipt?.physicalTakeEvidence);
if (!row?.artifact || !row.semanticReceipt.begins || row.semanticReceipt.begins!==row.semanticReceipt.ends || row.digitalReceipt?.findings.length) throw new Error('Need a complete physical medium trace.');
const bytes=await read(row.artifact.path);
if (sha(bytes)!==row.artifact.sha256) throw new Error('Changed physical recording');
const {planes,sampleRate,frames}=decodeQualificationFloatWav(new Uint8Array(bytes));
const evidence={schema:'owned-echo-freeze/v1',agent:options.name,scope:'Offline effect DSP only, no hardware or listening claim.',
  source:{...row.semanticReceipt,patch:report.source.patchIdentity,build:report.applicationBuildId,wavSha256:row.artifact.sha256,sampleRate,frames},
  impulses:[],crowd:[],freezes:[]};
for (const rate of [44100,48000,96000]) for (const feedback of [0.3,0.7]) {
  const delay=rate/5, graph=await createOwnedEffectGraphKernel({definition:createQuarryEcho({delaySeconds:0.2,feedback,feedbackLowpassHz:2000,send01:0.5}),sampleRate:rate});
  const windows=[];
  for (let i=0;i<delay*5;i++) {
    const input=i===0?0.5:0; graph.sample(input,input);
    const n=Math.floor(i/delay), sample=graph.leftSample;
    if (!n && i>0 && sample!==0) throw new Error('Unexpected pre-echo');
    const w=windows[n]??={peak:0,peakFrame:null,power:0,differencePower:0,last:0};
    if (Math.abs(sample)>w.peak) { w.peak=Math.abs(sample);w.peakFrame=i; }
    w.power+=sample*sample;w.differencePower+=(sample-w.last)**2;w.last=sample;
  }
  const repeats=windows.slice(1).map(w=>({peak:w.peak,peakFrame:w.peakFrame,power:w.power,brightness:w.differencePower/w.power}));
  if (repeats[0].peakFrame!==delay || Math.abs(repeats[0].peak-0.05)>1e-6 ||
      repeats.some((r,i)=>!Number.isFinite(r.brightness)||i && r.power>=repeats[i-1].power) ||
      repeats[3].brightness>=repeats[0].brightness) throw new Error('Echo timing, attenuation or darkening failed.');
  evidence.impulses.push({rate,feedback,delay,repeats});graph.panic();
}
for (const age01 of [0,1]) {
  const graph=await createOwnedEffectGraphKernel({definition:createQuarryTape({age01,feedback:0.7,send01:0.5}),sampleRate});
  let peak=0,energy=0,throws=0,sweeps=0,tailPeak=0;
  for (let i=0;i<frames+sampleRate;i++) {
    if (i<frames && i%4096===0) { graph.update('echo',{delaySeconds:0.16+0.58*((i/4096)%17)/16}); sweeps++; }
    if (i<frames && i%8192===0) { graph.update('send',{gain01:throws%2?0:0.5}); throws++; }
    const l=planes[0][i]||0,r=planes[1][i]||0;graph.sample(l,r);
    peak=Math.max(peak,Math.abs(graph.leftSample),Math.abs(graph.rightSample));
    energy+=(graph.leftSample-l)**2+(graph.rightSample-r)**2;
    if (i>=frames) tailPeak=Math.max(tailPeak,Math.abs(graph.leftSample));
  }
  graph.panic();
  for (let i=0;i<4096;i++) { graph.sample(0.1,-0.1); if (graph.leftSample!==0 || graph.rightSample!==0) throw new Error('Echo Panic failed'); }
  if (!(peak>0 && peak<1 && energy>1e-6)) throw new Error('Unusable tape response');
  evidence.crowd.push({age01,peak,wetEnergy:energy,throws,sweeps,tailPeak,panicSilentFrames:4096});
}
let anchor=0;
for (let i=0;i<frames;i++) if (Math.abs(planes[0][i])>Math.abs(planes[0][anchor])) anchor=i;
for (const fftSize of [512,1024,2048]) for (const blur01 of [0,1]) {
  const parameters={fftSize,blur01,maximumHoldSeconds:30,pitchRatio:blur01?2:1};
  const k=new SpectralFreezeKernel({sampleRate,parameters}), restored=new SpectralFreezeKernel({sampleRate,parameters});
  const start=Math.max(0,anchor-fftSize), trigger=anchor-start+Math.floor(fftSize/4);
  for (let i=0;i<2*fftSize;i++) k.sample(planes[0][start+i],planes[1][start+i],i>=trigger?1:0);
  const first=start+k.captureStartFrame,last=start+k.captureEndFrame;
  if (k.captureSerial!==1 || first>anchor || last<=anchor || k.capturedSilence || last-first!==fftSize) throw new Error('Missed contact ancestry.');
  const image=new Uint8Array(k.snapshotBytes);k.snapshotInto(image);restored.restoreFrom(image);
  let peak=0,maxError=0,latePeak=0;
  const holdFrames=sampleRate*30;
  for (let i=0;i<holdFrames+sampleRate;i++) {
    k.sample(0,0,1,false);
    if (i<fftSize*8) { restored.sample(0,0,1,false); maxError=Math.max(maxError,Math.abs(restored.leftSample-k.leftSample),Math.abs(restored.rightSample-k.rightSample)); }
    peak=Math.max(peak,Math.abs(k.leftSample),Math.abs(k.rightSample));
    if (i>holdFrames+sampleRate/2) latePeak=Math.max(latePeak,Math.abs(k.leftSample),Math.abs(k.rightSample));
  }
  if (!(peak>0 && peak<1) || latePeak!==0 || k.holding || k.faults || maxError!==0) throw new Error('Freeze hold or expiry failed.');
  for (let i=0;i<64*fftSize;i++) k.sample(planes[0][start+i],planes[1][start+i],Math.floor(i/fftSize)%2,true);
  const captures=k.captureSerial;
  if (captures!==33 || k.faults) throw new Error('Latch churn lost an edge.');
  k.panic();
  for (let i=0;i<4096;i++) { k.sample(0.1,0.1,1); if (k.leftSample!==0||k.rightSample!==0) throw new Error('Freeze Panic failed.'); }
  evidence.freezes.push({fftSize,blur01,anchor,first,last,peak,maxError,holdFrames,latePeak,captures,panicSilentFrames:4096});
}
await writeFile(options.out,JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
console.log({impulses:evidence.impulses.length,crowd:evidence.crowd.length,freezes:evidence.freezes.length});
