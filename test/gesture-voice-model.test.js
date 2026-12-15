import { expect } from 'chai';
import { generate, replay } from './support/gesture-voice-model.js';

describe('controller and native execution ownership', () => {
  it('keeps a new same-ID tone through stale disconnect and duplicate old callbacks', async () => {
    const result=await replay([{kind:'controller',value:80},{kind:'start',id:1},{kind:'manual',value:31},
      {kind:'disconnect'},{kind:'stop'},{kind:'start',id:2},{kind:'commit'},{kind:'callback',id:1},
      {kind:'duplicate',id:1},{kind:'replace'},{kind:'start',id:3},{kind:'close'},{kind:'callback',id:3},{kind:'callback',id:2}]);
    expect(result).to.include({valid:true,settled:true,voices:3,commits:1});
  });
  it('replays the same model choices and rejects impossible callbacks',async ()=>{
    expect(generate(1120)).to.deep.equal(generate(1120));
    expect(await replay(generate(1120))).to.include({valid:true,settled:true});
    expect(await replay([{kind:'callback',id:1}])).to.include({valid:false,step:0});
  });
});
