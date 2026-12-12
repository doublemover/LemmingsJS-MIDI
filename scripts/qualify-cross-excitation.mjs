import { writeFile } from 'node:fs/promises';
import { VocoderBankKernel } from '../js/app/midi-ui/worklet/VocoderBankKernel.js';

const options={};
for(const arg of process.argv.slice(2)){
  const m=/^--(out|name)=(.+)$/.exec(arg);
  if (!m || options[m[1]]) throw new Error('Use --name and --out.');options[m[1]]=m[2];
}
const cases=[];
for(const rate of [44100,48000,96000])for(const bands of [8,12,16,32]){
  const parameters={bands,baseline01:0,depth01:0.7,referenceAmplitude:0.5};
  const kernel=new VocoderBankKernel({sampleRate:rate,parameters}),centers=[],boundaries=[];
  const omega=2*Math.PI/rate;
  // The analysis stimulus derives from the specified frequency limits,
  // independent of the bank's prepared coefficients.
  for(let cell=0;cell<2*bands-1;cell++){
    const index=cell/2,frequency=120*(6000/120)**((index+0.5)/bands);
    const k=new VocoderBankKernel({sampleRate:rate,parameters:{...parameters,attackSeconds:0,releaseSeconds:0}});
    const energy=new Float64Array(bands);
    let output=0,leak=0;
    for(let i=0;i<rate*0.15;i++){
      const signal=0.2*Math.sin(omega*frequency*i);
      k.sample(signal,-signal,signal,0);
      if(i<rate*0.075)continue;
      for(let n=0;n<bands;n++)energy[n]+=k.state[n*9+8]**2;
      output+=k.leftSample**2;leak=Math.max(leak,Math.abs(k.rightSample));
    }
    const strongest=energy.indexOf(Math.max(...energy)),rms=Math.sqrt(output/(rate*0.075));
    if (!(strongest>=Math.floor(index)&&strongest<=Math.ceil(index))||!(rms>0&&rms<1)||leak||k.faults)
      throw new Error('Unexpected band or carrier leakage '+JSON.stringify({rate,bands,index,strongest,leak,rms}));
    const row={frequency,strongest,rms};if(cell%2)boundaries.push(row);else centers.push(row);
  }
  const alternate=new VocoderBankKernel({sampleRate:rate,parameters});
  let onset=null,release=null,peak=0,leak=0,mismatch=0,held=0,firstOutput=null,noise=12591;
  for(let i=0;i<rate;i++){
    noise=(Math.imul(noise,1664525)+1013904223)>>>0;
    const donor=i<rate/4?(noise/4294967296-0.5)*0.2:0;
    const carrier=0.25*Math.cos(omega*i*440);
    kernel.sample(donor,-donor,carrier,0);
    alternate.sample(donor,-donor,0.25*Math.cos(omega*i*660),0);
    if (firstOutput===null && kernel.leftSample!==0) firstOutput=i;
    mismatch=Math.max(mismatch,Math.abs(kernel.envelopePeak-alternate.envelopePeak));
    peak=Math.max(peak,Math.abs(kernel.leftSample));leak=Math.max(leak,Math.abs(kernel.rightSample));
    if(onset===null && kernel.envelopePeak>=0.02)onset=i;
    if(i===rate/4-1)held=kernel.envelopePeak;
    if(i>=rate/4&&release===null&&kernel.envelopePeak<=held/Math.E)release=i-rate/4;
  }
  if (mismatch||leak||!(peak>0&&peak<1)||onset===null||release===null||kernel.faults||alternate.faults) throw new Error('Vocoder response or stereo failure');
  const impulse=new VocoderBankKernel({sampleRate:rate,parameters});let impulseDelay=null;
  for(let i=0;i<4096;i++){impulse.sample(i?0:1,i?0:-1,i?0:1,0);if(impulseDelay===null&&impulse.leftSample!==0)impulseDelay=i;}
  if(impulseDelay!==kernel.profile.processingLatencyFrames)throw new Error('Incorrect impulse delay');
  const costs=[];kernel.panic();
  for(let block=0;block<1024;block++){
    const start=performance.now();
    for(let i=0;i<128;i++){
      const n=block*128+i;
      alternate.sample(Math.sin(n*0.3),Math.cos(n*0.2),Math.sin(n*0.1),Math.sin(n*0.11));
    }
    costs.push(performance.now()-start);
    kernel.sample(1,1,1,1);if(kernel.leftSample||kernel.rightSample)throw new Error('Panic retained content');
  }
  costs.sort((a,b)=>a-b);
  if(alternate.faults)throw new Error('Fault during bank load');
  cases.push({rate,bands,centers,boundaries,impulseDelay,firstOutput,peak,leak,carrierEnvelopeMismatch:mismatch,
    thresholdOnsetMs:onset*1000/rate,releaseToOneOverEMs:release*1000/rate,stateBytes:kernel.profile.stateBytes,
    coefficientFingerprint:kernel.profile.coefficientFingerprint,p99BlockMs:costs[1013],maximumBlockMs:costs.at(-1)});
}
await writeFile(options.out,JSON.stringify({schema:'vocoder-response/v1',agent:options.name,
  scope:'Offline production bank. Sine centers and geometric crossovers, broadband donor with two carrier pitches, linked antiphase donor, left-only carrier. Onset at normalized envelope 0.02. Offline wall times include host scheduling. No hardware or listening claim.',cases},null,2)+'\n',{flag:'wx'});
console.log({cases:cases.length,tones:cases.reduce((s,r)=>s+r.centers.length+r.boundaries.length,0)});
