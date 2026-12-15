import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { materializePinnedStretchCore } from './materialize-stretch-core.mjs';
import { qualifyStretchCore } from './qualify-stretch-core.mjs';
import { qualifySeedWarp } from './qualify-seed-warp.mjs';
import { bakeSeedWarp } from '../js/app/resources/SeedWarpBake.js';
import { seedDigest } from '../js/app/resources/SoundSeedDerivedAudio.js';
import { encodeOwnedAudioWav } from '../js/app/midi-ui/OwnedAudioWav.js';
import { canonicalDataText } from '../js/core/CanonicalData.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const found = /^--(name|out)=(.+)$/.exec(arg);
  if (!found || options[found[1]]) throw new Error('Use --name and --out.');
  options[found[1]] = found[2];
}
if (!options.out) throw new Error('A new output path is required.');
const rootDir = fileURLToPath(new URL('../',import.meta.url));
const core = await materializePinnedStretchCore({ rootDir }), wasmBytes = new Uint8Array(await fs.readFile(core.path));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const rows = [], failures = [];
for (const sampleRate of [44100,48000,96000]) {
  const frames = Math.round(0.75 * sampleRate), locations = [0.125,0.375,0.625].map(t => Math.round(t * sampleRate));
  for (const kind of ['impulses','noise','mixed']) {
    const pcm = new Uint8Array(frames * 8), input = new DataView(pcm.buffer);
    let seed = 721;
    for (let frame=0; frame<frames; frame++) {
      seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
      const impulse = locations.includes(frame) ? 0.7 : 0, noise = (seed / 4294967296 - 0.5) * 0.06;
      const value = kind === 'impulses' ? impulse : kind === 'noise' ? noise : impulse + noise + 0.08 * Math.sin(2 * Math.PI * 440 * frame / sampleRate);
      input.setFloat32(frame*8,value,true); input.setFloat32(frame*8+4,value,true);
    }
    const origin = { schema:'lemmings-sound-seed/v1',frames,sampleRate,channels:2,tap:'synthetic-warp-'+kind,bakedEffects:'none-declared',
      bakedCausePolicy:'synthetic-fixture;no-physical-events',coverage:{status:'known-material',gaps:[]},ancestry:[{originKind:'SYNTHETIC FIXTURE',completeParentArtifactHash:'0'.repeat(64)}] };
    const immutableSourceRef = await seedDigest(encodeOwnedAudioWav(pcm,frames,sampleRate,origin));
    const source = { sampleRate, sourceFrames:frames, formatVersion:origin.schema, immutableSourceRef };
    for (const rateRatio of [0.75,1,1.5]) for (const pitchRatio of [0.5,1,2]) {
      const result = await bakeSeedWarp({ pcm,originBytes:canonicalDataText(origin).bytes,source,firstFrame:0,endFrame:frames,sampleRate,generation:1,
        options:{rateRatio,pitchRatio,outputRate:sampleRate},wasmBytes },{ estimatedPeakBytes:128*1048576,yieldControl:async()=>{} });
      const { bodyFrames,tailFrames,coreConfiguration:config }=result.recipe;
      const view = new DataView(result.bytes.buffer,result.bytes.byteOffset+56,result.manifest.frames*8);
      const peaks = locations.map(position => ({expected:Math.round(position/rateRatio),frame:null,amplitude:0}));
      let peak=0, imageError=0, tailPeak=0, sum=0;
      for (let frame=0;frame<result.manifest.frames;frame++) {
        const left=view.getFloat32(frame*8,true),right=view.getFloat32(frame*8+4,true),amp=Math.abs(left);
        if (!Number.isFinite(left) || !Number.isFinite(right)) throw new Error('Nonfinite output');
        if (frame>=bodyFrames) tailPeak=Math.max(tailPeak,amp);
        peak=Math.max(peak,amp); sum+=left*left; imageError=Math.max(imageError,Math.abs(left-right));
        if (kind==='impulses') for (const p of peaks) if (Math.abs(frame-p.expected)<sampleRate*0.075 && amp>p.amplitude) { p.frame=frame; p.amplitude=amp; }
      }
      const row={kind,sampleRate,rateRatio,pitchRatio,bodyFrames,tailFrames,peak,rms:Math.sqrt(sum/result.manifest.frames),tailPeak,imageError,
        inputLatencyFrames:config.inputLatencyFrames,outputLatencyFrames:config.outputLatencyFrames,configuration:result.recipe.coreConfigurationHash,pcmHash:result.manifest.pcmHash,
        ...(kind==='impulses'?{peaks:peaks.map(p=>({...p,errorFrames:p.frame==null?null:p.frame-p.expected}))}:{})};
      if (bodyFrames!==Math.ceil(frames/rateRatio) || tailFrames!==Math.ceil(config.inputLatencyFrames/rateRatio+config.outputLatencyFrames) ||
          result.manifest.frames!==bodyFrames+tailFrames || peak<1e-6 || peak>=1 || imageError>1e-5 ||
          row.peaks?.some(p=>p.amplitude<1e-5 || Math.abs(p.errorFrames)>config.blockFrames)) failures.push(rows.length);
      rows.push(row);
    }
  }
}
const coreSmoke = await qualifyStretchCore({wasmBytes,collectFailures:true}), sine = await qualifySeedWarp({wasmBytes,collectFailures:true});
for (const [key,group] of [['core',coreSmoke],['sine',sine]]) group.rows.forEach((r,i)=>{if (r.failed) failures.push(key+'-'+i);});
const report = {schema:'warp-transient-evidence/v1', agent:options.name, wasm:sha256(wasmBytes),
  scope:'Offline linked stereo. Exact finite body and flush counts. Impulse peak motion measured against the declared mapping, limited to one transform block. No real-time or listening claim.',
  failures,rows,core:coreSmoke.rows.map(({failed,sampleRate,rateRatio,pitchRatio,peak,rms,antiPhaseMaximumError,blockCostMs})=>({failed,sampleRate,rateRatio,pitchRatio,peak,rms,antiPhaseMaximumError,blockCostMs})),
  heldSine:sine.rows};
await fs.writeFile(options.out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log({ cases:rows.length+coreSmoke.rows.length+sine.rows.length, failures });
if (failures.length) process.exitCode=1;
