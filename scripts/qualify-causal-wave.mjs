import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFile,readFile } from 'node:fs/promises';
import { encodeCausalRenderWave } from '../js/app/midi-ui/CausalRenderWave.js';
const options={};
for(const arg of process.argv.slice(2)){
  const m=/^--(name|out|ffmpeg)=(.+)$/.exec(arg);
  if(!m||options[m[1]]) throw new Error('Use --name, --ffmpeg and --out.');
  options[m[1]]=m[2];
}
const run=(args,input)=>{
  const result=spawnSync(options.ffmpeg,args,{input,timeout:15000,maxBuffer:1048576,windowsHide:true});
  if(result.status!==0) throw new Error(result.stderr?.toString()||result.error?.message||'FFmpeg failed.');
  return result.stdout;
};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const cases=[],version=run(['-version']).toString().split(/\r?\n/)[0];
for(const sampleRate of [44100,48000,96000])for(const label of ['a','ab']){
  const frames=4097,pcm=new Uint8Array(frames*8),view=new DataView(pcm.buffer);
  for(let i=0;i<frames;i++){
    view.setFloat32(i*8,i<256?0:1.25*Math.sin(i*0.314),true);
    view.setFloat32(i*8+4,i<256?-0:-1.5*Math.cos(i*0.71),true);
  }
  const manifest={sampleRate,frames,channels:2,sampleFormat:'ieee-float32-le',label};
  const wav=encodeCausalRenderWave(pcm,frames,sampleRate,manifest);
  const decoded=run(['-v','error','-i','pipe:0','-map','0:a:0','-c:a','pcm_f32le','-f','f32le','pipe:1'],wav);
  if (!decoded.equals(pcm)) throw new Error('Independent WAV PCM mismatch');
  cases.push({sampleRate,frames,wavBytes:wav.length,metadataBytes:new DataView(wav.buffer).getUint32(60+pcm.length,true),
    pcmHash:hash(pcm),decodedHash:hash(decoded),wavHash:hash(wav)});
}
const encoder=hash(await readFile(new URL('../js/app/midi-ui/CausalRenderWave.js',import.meta.url)));
await writeFile(options.out,JSON.stringify({schema:'causal-wave-independent-read/v1',agent:options.name,version,encoder,
  scope:'Independent Float32 decoding including signed silence, left/right frequency differences, above-unity headroom and metadata padding.',cases},null,2)+'\n',{flag:'wx'});
console.log({version,cases:cases.length});
