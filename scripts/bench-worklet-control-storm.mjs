import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { OwnedSineKernel, DISPLAY_VOICES, WIDTH, RECEIPT_WIDTH, BEGIN, UPDATE, LEASE, APPLIED, ENDED, REJECTED, FAULTED } from '../js/app/midi-ui/worklet/OwnedSineProcessor.js';

const options={};
for (const argument of process.argv.slice(2)) {
  const match=/^--(out|name|seconds)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Use --name, --out and optional --seconds.');
  options[match[1]]=match[2];
}
const seconds=Number(options.seconds||300);
if (!Number.isSafeInteger(seconds) || seconds<1 || seconds>600 || !options.out) throw new Error('Provide --out and 1–600 seconds.');
const sourceHashes={};
for (const path of ['scripts/bench-worklet-control-storm.mjs','js/app/midi-ui/worklet/OwnedSineProcessor.js','js/app/midi-ui/OwnedSourceLayout.js']) {
  sourceHashes[path]=createHash('sha256').update(await readFile(new URL('../'+path,import.meta.url))).digest('hex');
}
const report={schema:'owned-sine-storm/v2',agent:options.name,sourceHashes,platform:process.platform,node:process.version,cpu:os.cpus()[0].model,
  scope:'Offline wall-clock microbenchmark of the production sine kernel including packet admission and stereo processing. Fixed array identities checked. Host scheduling and GC included. No active browser or hardware deadline guarantee.',
  seconds,voices:64,blockFrames:128,cases:[]};
const reference = new Map();
for (const rate of [44100,48000,96000]) for (const telemetry of [false,true]) {
  const kernel=new OwnedSineKernel(rate), left=new Float32Array(128),right=new Float32Array(128);
  const size=64, packet=new Float64Array(size*WIDTH), blocks=Math.ceil(seconds*rate/128), times=new Float64Array(blocks);
  const digest = createHash('sha256');
  if (telemetry) {
    const tokens = new Uint32Array(size); tokens.fill(1,0,DISPLAY_VOICES);
    if (!kernel.configureDisplay(tokens,Math.ceil(rate/20),1)) throw new Error('The display detector was refused.');
  }
  const arrays=Object.entries(kernel).filter(([,value])=>ArrayBuffer.isView(value));
  const budgetMs=128000/rate;
  let sequence=0,applied=0,ended=0,peak=0,overruns=0,halfBudgetMisses=0,controlPackets=0,renewals=0;
  const drain=()=>{
    for (let index=0;index<kernel.receiptCount;index++) {
      const at=index*RECEIPT_WIDTH,code=kernel.receipts[at];
      if (code===REJECTED || code===FAULTED) throw new Error('Unexpected rejection or fault '+kernel.receipts[at+5]);
      if (code===APPLIED && kernel.receipts[at+1]!==0) applied++;
      if (code===ENDED) ended++;
    }
    kernel.receiptCount=0;
  };
  const submit=(kind,frame,phase)=>{
    for (let slot=0;slot<size;slot++) {
      const at=slot*WIDTH;
      packet[at]=1; packet[at+1]=frame; packet[at+2]=++sequence; packet[at+3]=kind; packet[at+4]=slot; packet[at+5]=1;
      packet[at+6]=110+slot*7+(phase%17); packet[at+7]=.005; packet[at+8]=.25+((phase+slot)%64)/100;
      packet[at+9]=(slot-32)/32; packet[at+10]=48; packet[at+11]=240; packet[at+12]=.7; packet[at+13]=240;
      packet[at+14]=kind===UPDATE?64:0; packet[at+15]=kind===UPDATE?7:0; packet[at+16]=frame+rate*8; packet[at+17]=1;
    }
    kernel.accept(packet,size);
  };
  let nextLease=rate*4;
  for (let i=0;i<blocks;i++) {
    const frame=i*128, start=performance.now();
    if (i===0) submit(BEGIN,frame,0);
    if (frame>=nextLease) { submit(LEASE,frame,0); nextLease+=rate*4; renewals++; }
    if (i%4===0) { submit(UPDATE,frame+16,i/4); controlPackets++; }
    kernel.render(left,right,frame);
    const elapsed=performance.now()-start; times[i]=elapsed;
    if (elapsed>budgetMs) overruns++;
    if (elapsed>budgetMs/2) halfBudgetMisses++;
    drain();
    digest.update(left); digest.update(right);
    if (kernel.displayReady) kernel.displayReady=false;
    for (let f=0;f<128;f++) peak=Math.max(peak,Math.abs(left[f]),Math.abs(right[f]));
  }
  kernel.panicPending=true;
  kernel.render(left,right,blocks*128); drain();
  kernel.render(left,right,(blocks+1)*128); drain();
  const backingBytes=arrays.reduce((sum,[,value])=>sum+value.byteLength,0);
  if (arrays.some(([key,value])=>kernel[key]!==value) || !Number.isFinite(peak) || peak<=0 || applied!==sequence || ended!==size ||
      kernel.active.some(Boolean) || kernel.queueLength || kernel.nonfinite || left.some(Boolean) || right.some(Boolean) || kernel.counters[7])
    throw new Error('Storm lost a voice, command, receipt, storage buffer or Panic frontier.');
  times.sort(); const at=q=>times[Math.ceil(q*blocks)-1];
  const pcmSha256=digest.digest('hex');
  if (!telemetry) reference.set(rate,pcmSha256);
  if (pcmSha256!==reference.get(rate) || telemetry!==!!kernel.displaySequence || kernel.displayDropped) throw new Error('Detector state or exact PCM parity failed.');
  report.cases.push({rate,telemetry,pcmSha256,displayWindows:kernel.displaySequence,blocks,budgetMs,controlPackets,renewals,commands:sequence,applied,ended,peak,backingBytes,
    p50Ms:at(.5),p95Ms:at(.95),p99Ms:at(.99),maxMs:times.at(-1),overruns,halfBudgetMisses,belowHalfAtP99:at(.99)<budgetMs/2});
}
await writeFile(options.out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(report.cases.map(row=>[row.rate,row.commands,row.p99Ms,row.overruns])));
