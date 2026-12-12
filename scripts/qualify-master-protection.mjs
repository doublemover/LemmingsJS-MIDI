import { spawnSync } from 'node:child_process';
import { writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { chromium, firefox, webkit } from '@playwright/test';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';
import { readR128Summary } from './measure-export-levels.mjs';

const options={};
for(const arg of process.argv.slice(2)){
  const match=/^--(name|ffmpeg|out|engine)=(.+)$/.exec(arg);
  if(!match||options[match[1]]) throw new Error('Use --name, --ffmpeg and --out.');
  options[match[1]]=match[2];
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const src=new URL('../js/app/midi-ui/browserNotePreview.js',import.meta.url);
const report={schema:'master-protection/v1',agent:options.name,source:sha(await readFile(src)),
  scope:'Chromium stereo OfflineAudioContext. Production master compressor, compensation, mute gate and output curve. Synthetic sums and a production echo return. Offline block reduction is a sampled API observation. No device or listening qualification.',
  viewport:MIN_DESKTOP_VIEWPORT,cases:[]};
await withBoundaryServer(async base=>{
  const engine = options.engine || 'chromium';
  if (!['chromium','firefox','webkit'].includes(engine)) throw new Error('Unknown engine');
  const browser=await ({chromium,firefox,webkit})[engine].launch({...(engine==='chromium'?{channel:'chromium'}:{}),headless:true});
  report.engine=engine;report.scope=report.scope.replace('Chromium',engine);
  try{
    report.browser=browser.version();
    const page=await browser.newPage({viewport:MIN_DESKTOP_VIEWPORT,permissions:[]});
    await page.goto(base+'/fileformat.txt');
    report.capabilities=await page.evaluate(()=>({offline:typeof window.OfflineAudioContext==='function',legacyOffline:typeof window.webkitOfflineAudioContext==='function',live:typeof window.AudioContext==='function'}));
    if (!report.capabilities.offline) { report.status='unavailable-standard-offline-context';return; }
    let body;
    await page.exposeFunction('retainMasterSamples',text=>{body=Buffer.from(text,'base64');});
    for(const rate of [44100,48000,96000]) for(const scene of ['coherent','unrelated','bass-hats','hot-return','swap','panic']){
      body=null;
      const row=await page.evaluate(async({rate,scene})=>{
        const {connectMasterProtection,setMasterProtectionEnabled}=await import('/js/app/midi-ui/browserNotePreview.js');
        const {createQuarryEcho}=await import('/js/midi/content/DubQuarryRack.js');
        const {createOwnedEffectGraphKernel}=await import('/js/app/midi-ui/OwnedEffectGraphKernel.js');
        const graph=scene==='hot-return'?await createOwnedEffectGraphKernel({definition:createQuarryEcho({send01:0.65,return01:0.35,feedback:0.7,delaySeconds:0.16}),sampleRate:rate}):null;
        const frames=rate*2,ctx=new OfflineAudioContext(2,frames,rate),master=ctx.createGain(),source=ctx.createBufferSource();
        const protection=connectMasterProtection(ctx,master,'audible');
        const buffer=ctx.createBuffer(2,frames,rate),left=buffer.getChannelData(0),right=buffer.getChannelData(1);
        let seed=42,prePeak=0,preEnergy=0;
        for(let i=0;i<frames;i++){
          const t=i/rate,omega=t*2*Math.PI;
          let value=0;
          if(scene==='coherent') value=64*0.125*Math.sin(omega*220);
          if(scene==='unrelated') for(let v=0;v<64;v++) value+=0.125*Math.sin(omega*(90+v*13.17)+v*v);
          if(scene==='bass-hats'){
            seed=(Math.imul(seed,1664525)+1013904223)>>>0;
            value=1.5*Math.sin(omega*38)+2.5*(seed/2147483648-1)*Math.exp(-80*(t%0.125));
          }
          if(graph) { const x=4*Math.sin(omega*317)*Math.exp(-22*(t%0.2));graph.sample(x,x);value=graph.leftSample; }
          if(scene==='swap') {const x=Math.max(0,Math.min(1,(t-0.99)/0.02));value=1.5*(Math.cos(x*Math.PI/2)*Math.sin(220*omega)+Math.sin(x*Math.PI/2)*Math.sin(330*omega));}
          if(scene==='panic')value=t<1?2*Math.sin(omega*220):0;
          prePeak=Math.max(prePeak,Math.abs(value));preEnergy+=value*value;left[i]=right[i]=value;
        }
        source.buffer=buffer;source.connect(master);source.start(0);
        if(scene==='panic'){setMasterProtectionEnabled(protection.compressorOutput.gain,1,false);setMasterProtectionEnabled(protection.compressorOutput.gain,1.01,true);}
        const reduction=[];
        const waits=(typeof ctx.suspend==='function' && typeof ctx.resume==='function'?[0.25,0.5,0.75,1,1.25,1.5,1.75]:[]).map(time=>ctx.suspend(time).then(async()=>{reduction.push(protection.compressor.reduction);await ctx.resume();}));
        const out=await ctx.startRendering();await Promise.all(waits);
        const l=out.getChannelData(0),r=out.getChannelData(1),pcm=new Float32Array(frames*2);
        let peak=0,sum=0,afterPanic=0,delta=0,quadrature=0,inPhase=0;
        for(let i=0;i<frames;i++){
          pcm[i*2]=l[i];pcm[i*2+1]=r[i];
          if(!Number.isFinite(l[i])||!Number.isFinite(r[i]))throw new Error('Invalid output sample');
          peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));sum+=(l[i]**2+r[i]**2)/2;
          if(i>0)delta=Math.max(delta,Math.abs(l[i]-l[i-1]));
          if(scene==='panic' && i>=rate)afterPanic=Math.max(afterPanic,Math.abs(l[i]),Math.abs(r[i]));
          if(scene==='coherent' && i>=rate){inPhase+=l[i]*Math.cos(i*2*Math.PI*220/rate);quadrature+=l[i]*Math.sin(i*2*Math.PI*220/rate);}
        }
        const residual=scene==='coherent'?Math.max(0,l.subarray(rate).reduce((s,v)=>s+v*v,0)/rate-2*(inPhase**2+quadrature**2)/rate**2):null;
        let text='';const bytes=new Uint8Array(pcm.buffer);
        for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
        await window.retainMasterSamples(btoa(text));
        return {scene,rate,frames,prePeak,preRms:Math.sqrt(preEnergy/frames),peak,rms:Math.sqrt(sum/frames),maximumDelta:delta,afterPanic,
          sampledReductionDb:reduction,curveCeiling:Math.max(...protection.limiter.curve),coherentResidualRms:residual==null?null:Math.sqrt(residual)};
      },{rate,scene});
      if(body?.length!==rate*16)throw new Error('Missing stereo samples');
      row.crestFactorDb=20*Math.log10(row.peak/row.rms);row.pcmSha256=sha(body);
      if(options.ffmpeg){
        const result=spawnSync(options.ffmpeg,['-hide_banner','-nostats','-loglevel','info','-f','f32le','-ar',String(rate),'-ac','2','-i','pipe:0',
          '-af','ebur128=peak=true:framelog=verbose','-f','null','-'],{input:body,timeout:30000,maxBuffer:1048576,windowsHide:true});
        if(result.status!==0)throw new Error('FFmpeg analysis failed');
        row.r128=readR128Summary(result.stderr.toString());
      }
      row.reductionCoverage=row.sampledReductionDb.length===7?'observed':'unavailable';
      row.passed=row.peak>0 && row.peak<=row.curveCeiling+1e-6 && row.afterPanic===0 && row.sampledReductionDb.every(v=>Number.isFinite(v)&&v<=0);
      report.cases.push(row);
    }
  }finally{await browser.close();}
});
if(report.source!==sha(await readFile(src))) throw new Error('Source changed during measurement.');
await writeFile(options.out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
const failed=report.cases.filter(c=>!c.passed);
console.log({cases:report.cases.length,failed:failed.map(c=>[c.rate,c.scene,c.afterPanic]),maxPeak:report.cases.length?Math.max(...report.cases.map(c=>c.peak)):null});
if(failed.length||report.cases.length!==18)process.exitCode=1;
