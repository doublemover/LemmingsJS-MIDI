import { expect } from 'chai';
import { encodeCausalRenderWave } from '../../js/app/midi-ui/CausalRenderWave.js';
import { decodeQualificationFloatWav } from '../../js/midi/qualification/SoundQualificationWav.js';

const format = {frames:4,sampleRate:48000,channels:2,sampleFormat:'ieee-float32-le'};
describe('causal WAV frame and sample validation',()=>{
  it('keeps stereo ordering, signed zero, headroom and metadata padding for offset-only PCM',()=>{
    const bytes=new Uint8Array(38).fill(0xff),pcm=bytes.subarray(3,35),data=new DataView(bytes.buffer,3,32);
    [0,-0,1.25,-1.5,-1,1,0.125,-0.75].forEach((v,i)=>data.setFloat32(4*i,v,true));
    const parity=new Set();
    for(const label of ['A','AA']){
      const wave=encodeCausalRenderWave(pcm,4,48000,{...format,label}),view=new DataView(wave.buffer);
      expect(view.getUint32(4,true)).to.equal(wave.length-8);
      expect(view.getUint32(44,true)).to.equal(4);expect(view.getUint32(52,true)).to.equal(32);
      const metadata=view.getUint32(92,true);parity.add(metadata%2);
      expect(wave.length).to.equal(96+metadata+metadata%2);if(metadata%2) expect(wave.at(-1)).to.equal(0);
      const decoded=decodeQualificationFloatWav(wave);
      expect([...decoded.planes[0]]).to.deep.equal([0,1.25,-1,0.125]);
      expect([...decoded.planes[1]]).to.deep.equal([-0,-1.5,1,-0.75]);
    }
    expect(parity.size).to.equal(2);
  });
  it('rejects nonfinite PCM, mismatched channels and impossible RIFF declarations',()=>{
    const pcm=new Uint8Array(32);
    for(const change of [{frames:3},{sampleRate:44100},{sampleFormat:'pcm16'},{channels:1}])
      expect(()=>encodeCausalRenderWave(pcm,4,48000,{...format,...change})).to.throw();
    for(const frames of [0,-1,1.25,2**32,Number.MAX_SAFE_INTEGER])
      expect(()=>encodeCausalRenderWave(pcm,frames,48000,{...format,frames})).to.throw();
    for(const value of [NaN,Infinity,-Infinity,Number.MAX_VALUE]){
      new DataView(pcm.buffer).setFloat32(28,value,true);
      expect(()=>encodeCausalRenderWave(pcm,4,48000,format)).to.throw('nonfinite');
    }
  });
});
