import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { OwnedGranularSource, granularSourceBytes, GRANULAR_VOICES, GRANULAR_WIDTH, GRANULAR_BIRTHS_PER_BUCKET } from '../js/app/midi-ui/worklet/OwnedGranularProcessor.js';
import { createOwnedSourceBankPlanes } from '../js/app/resources/OwnedSourceBankData.js';
import { OWNED_SOURCE_BANK_SCHEMA, getOwnedSourceBankIdentity } from '../js/app/midi-ui/OwnedSourceBank.js';

const options={};
for(const arg of process.argv.slice(2)){
  const m=/^--(name|out)=(.+)$/.exec(arg);if(!m||options[m[1]])throw new Error('Use --name and --out.');options[m[1]]=m[2];
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const id='grain-window-v1',bank={schema:OWNED_SOURCE_BANK_SCHEMA,id,...getOwnedSourceBankIdentity(id),planes:createOwnedSourceBankPlanes(id)};
const frames=48000*30,planes=[220,330].map(hz=>Float32Array.from({length:frames},(_,i)=>0.25*Math.sin(i*2*Math.PI*hz/48000)));
const pcmHash=createHash('sha256').update(planes[0]).update(planes[1]).digest('hex');
const descriptor={schema:'lemmings-owned-pcm-bank/v1',assetHash:pcmHash,pcmHash,bankHash:sha(JSON.stringify({pcmHash,frames,channels:2})),
  format:'float32-planar-le',sampleRate:48000,sourceSampleRate:48000,sourceFrames:frames,frames,channels:2,bytes:frames*8,peak:0.25};
const attempts=[];
function render(rate,requested) {
  const src=new OwnedGranularSource(rate,{descriptor,planes},GRANULAR_VOICES,bank);
  for(let slot=0;slot<GRANULAR_VOICES;slot++){
    const command=new Float64Array(GRANULAR_WIDTH);
    command.set([1,0,slot+1,1,slot,slot+1,220,0.5,1,0,0,0,1,240,0,0,rate,1,193+slot,0.5,0,140,1,0.1,0,frames,0,0,1,0,slot%2,220,1]);
    if(src.begin(slot,220,command,0)!==1)throw new Error('Rejected test source');
  }
  const blocks=Math.ceil(rate*0.18/128),times=[],out=new Float32Array(blocks*256);
  let maxActive=0,peak=0;
  for(let b=0;b<blocks;b++){
    const first=b*128;
    for(let n=b*GRANULAR_BIRTHS_PER_BUCKET;n<Math.min(requested,(b+1)*GRANULAR_BIRTHS_PER_BUCKET);n++)src.spawn(n%GRANULAR_VOICES,220,first);
    const active=src.inspect().activeGrains;maxActive=Math.max(maxActive,active);
    const start=performance.now();
    for(let frame=first;frame<first+128;frame++){
      let left=0,right=0;
      for(let slot=0;slot<GRANULAR_VOICES;slot++){
        const mono=src.sample(slot,220,frame);
        if(!Number.isFinite(mono))throw new Error('Invalid granular sample');
        left+=src.leftSample;right+=src.rightSample;
      }
      out[frame*2]=left;out[frame*2+1]=right;peak=Math.max(peak,Math.abs(left),Math.abs(right));
    }
    if(active===Math.min(requested,128)) times.push(performance.now()-start);
  }
  const state=src.inspect(),admitted=state.clouds.reduce((sum,c)=>sum+c.admittedGrains,0),rejected=state.clouds.reduce((sum,c)=>sum+c.rejectedGrains,0);
  if (maxActive!==Math.min(requested,128)||admitted!==maxActive||rejected!==requested-admitted||state.activeGrains||!(peak>0&&Number.isFinite(peak))||!times.length)
    throw new Error('Unbalanced children '+JSON.stringify({rate,requested,admitted,rejected,maxActive,peak,remaining:state.activeGrains}));
  const bytes=src.grains.byteLength+src.state.byteLength+src.window.byteLength+src.displayData.byteLength;
  if(bytes!==granularSourceBytes(rate))throw new Error('Uncharged buffer');
  for(let slot=0;slot<GRANULAR_VOICES;slot++)src.retire(slot);
  times.sort((a,b)=>a-b);
  return {rate,requested,admitted,rejected,maxActive,peakBeforeVoiceGains:peak,blocksAtMaximum:times.length,p99BlockMs:times[Math.ceil(0.99*times.length)-1],
    totalSourceBytesExcludingPCM:bytes,windowBytes:src.window.byteLength,slotBytes:src.grains.byteLength,
    birthOrderAndCursorHash:sha(src.grains),outputHash:sha(out),remaining:state.activeGrains};
}
for (const rate of [44100,48000,96000]) for (const requested of [32,128,256,512]){
  const a=render(rate,requested),b=render(rate,requested);
  if (a.birthOrderAndCursorHash!==b.birthOrderAndCursorHash||a.outputHash!==b.outputHash)throw new Error('Grain schedule changed.');
  attempts.push(a);
}
await writeFile(options.out,JSON.stringify({schema:'granular-slot-qualification/v1',agent:options.name,
  scope:'Direct fixed-pool admission bursts of 32 per 128-frame bucket across eight clouds. Synthetic 30 s stereo 48 kHz input. Two renders per row. Raw source sums before voice and master gains. No external playback, scheduler capacity or listening claim.',
  descriptor,attempts},null,2)+'\n',{flag:'wx'});
console.log(attempts.map(a=>[a.rate,a.requested,a.admitted,a.rejected]));
