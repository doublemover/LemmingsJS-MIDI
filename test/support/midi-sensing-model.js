import assert from 'node:assert/strict';
import { createProcgenMidiPorts } from '../../js/app/procgen/workstation/ProcgenMidiPorts.js';

const actions = ['arm','clock','poll','replace','old-epoch','old-time','replace-on-state','disconnect','invalid','arm','clock','poll','poll'];
const delays = [0,1,299,300,301,599,600,601,2000];
export function generateSensingTrace(seed,{steps=96}={}) {
  let n=seed||1;
  const draw=list=>{n^=n<<13;n^=n>>>17;n^=n<<5;return list[(n>>>0)%list.length];};
  return Array.from({length:steps},()=>({kind:draw(actions),ms:draw(delays)}));
}

export async function replaySensingTrace(trace,{checkBudget=()=>{}}={}) {
  if (!Array.isArray(trace)||!trace.length||trace.length>256) return {valid:false};
  const state={mode:'unobserved',deadline:null,epoch:1,observed:0,expired:null,received:0,expiredCount:0,gaps:0};
  let now=0,current,replaceOnArm=false,ports,step=0,received=0;
  const safety=[],observations=[];
  const replace=()=>{current={id:'same-route',state:'connected'};ports.setInput(current);};
  const reset=()=>{state.epoch++;state.mode='unobserved';state.deadline=null;state.expired=null;state.observed=now;};
  const inspect=()=>{
    if (state.mode==='armed' && now>state.deadline) {
      const gap=now-state.observed>600;
      state.mode=gap?'unavailable':'expired';state.deadline=null;state.expired=now;
      if (gap) state.gaps++; else state.expiredCount++;
    }
    state.observed=now;
  };
  ports=createProcgenMidiPorts({now:()=>now,transport:{getState:()=>({beat:0,bpm:120}),receiveMidi(){},panic(){}},
    onMonitor(){received++;},
    onState(s){if (replaceOnArm && s.inputLiveness.mode==='armed') {replaceOnArm=false;replace();}},
    onInputSafety(s){if (['sensing-expired','host-suspended'].includes(s.reason)) safety.push(s);}
  });
  try {
    replace();
    for (const command of trace) {
      checkBudget();
      if (!actions.includes(command.kind)||!Number.isSafeInteger(command.ms)||command.ms<0||command.ms>5000) return {valid:false};
      now+=command.ms;
      const kind=command.kind;
      if (kind==='replace') { reset();replace(); }
      else if (kind==='disconnect') {
        inspect();current.state='disconnected';ports.checkConnections();reset();reset();replace();
      } else if (kind==='poll') { inspect();ports.checkConnections(); }
      else {
        const arm=kind==='arm'||kind==='replace-on-state',timestamp=kind==='old-time'?now-700:now;
        const epoch=state.epoch-(kind==='old-epoch'?1:0);
        let accept=kind!=='invalid'&&kind!=='old-epoch';
        if (accept) {
          inspect();
          if (state.expired!==null && timestamp<state.expired) accept=false;
          else if (kind==='replace-on-state' && state.mode!=='armed') {reset();accept=false;}
          else if (arm||state.mode==='armed') {state.mode='armed';state.deadline=now+300;}
          else if (state.expired!==null) state.mode='unobserved';
        }
        replaceOnArm=kind==='replace-on-state';
        const actual=ports.receiveMidi(kind==='invalid'?[0x90]:arm?[0xfe]:[0xf8],timestamp,{sourceRoute:'same-route',connectionEpoch:epoch});
        replaceOnArm=false;
        if (accept) state.received++;
        assert.equal(actual,accept,'sensing-model:packet-admission');
      }
      const liveness=ports.getState().inputLiveness;
      assert.equal(received,state.received,'sensing-model:stale-monitor');
      assert.equal(liveness.connectionEpoch,state.epoch,'sensing-model:replacement');
      assert.equal(liveness.mode,state.mode,'sensing-model:mode');
      assert.equal(liveness.deadline,state.deadline,'sensing-model:deadline');
      assert.equal(safety.length,state.expiredCount+state.gaps,'sensing-model:termination');
      observations.push({step,now,...state});step++;
    }
    return {valid:true,transitions:step,...state};
  } catch(error) {error.modelTrace=trace.slice(0,step+1);error.modelObservations=observations;throw error;}
  finally {const receipt=ports.dispose();await receipt.completion;assert.equal(receipt.outcome,'complete','sensing-model:retirement');}
}
