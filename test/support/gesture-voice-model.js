import assert from 'node:assert/strict';
import { FakeContext } from '../helpers/controlled-audio-context.js';
import { createBrowserNotePreview } from '../../js/app/midi-ui/browserNotePreview.js';
import { createInstrumentMacroGestures } from '../../js/app/midi-ui/InstrumentMacroGestures.js';

function reference() {
  const state = { baseline:.5, manual:null, controller:null, epoch:1, commits:0, active:null, serial:0,frame:0,deadlines:new Map(), pending:[], acked:[], closed:false };
  function apply(command) {
    const { kind, id, value } = command;
    if (kind==='callback') {
      const at=state.pending.indexOf(id);
      if (at<0) return false;
      state.frame=Math.max(state.frame,state.deadlines.get(id));
      state.pending.splice(at,1); state.acked.push(id); return true;
    }
    if (kind==='duplicate') return state.acked.includes(id);
    if (state.closed) return false;
    if (kind==='start') {
      if (state.active!==null || state.pending.length>=4 || id!==state.serial+1) return false;
      for (const number of state.pending.slice()) if (state.deadlines.get(number)<=state.frame) {
        state.pending.splice(state.pending.indexOf(number),1); state.acked.push(number);
      }
      state.active=++state.serial;
    } else if (kind==='stop' || kind==='replace' || kind==='close') {
      if (state.active===null && kind==='stop') return false;
      if (state.active!==null) {
        // Retire during the attack. Cancellation at the onset itself has zero
        // gain and immediately settles without a pending native callback.
        state.frame+=48;
        state.pending.push(state.active);
        state.deadlines.set(state.active,state.frame+1921);
      }
      state.active=null;
      if (kind!=='stop') {
        state.epoch++; state.controller=state.manual=null; state.baseline=.5; state.closed=kind==='close';
      }
    } else if (kind==='manual' || kind==='controller') {
      if (!Number.isInteger(value) || value<0 || value>127) return false;
      state.manual=state.controller=null; state[kind]=value/127;
    } else if (kind==='commit' || kind==='cancel' || kind==='disconnect') {
      const source=kind==='disconnect'?'controller':'manual';
      if (state[source]===null && source==='manual') return false;
      if (kind!=='cancel' && state[source]!==null && state[source]!==state.baseline) {
        state.baseline=state[source]; state.commits++;
      }
      state[source]=null;
    } else return false;
    return true;
  }
  return {state,apply};
}

export function generate(seed,{steps=48}={}) {
  const {state,apply}=reference(),trace=[];
  let word=seed||1;
  const draw=n=>{ word^=word<<13; word^=word>>>17; word^=word<<5; return (word>>>0)%n; };
  const emit=command=>{ if (!apply(command)) throw new Error('mixed-model:precondition'); trace.push(command); };
  for (let i=0;i<steps;i++) {
    const choices=[{kind:'manual',value:draw(128)},{kind:'controller',value:draw(128)},{kind:'disconnect'},{kind:'replace'}];
    if (state.active===null && state.pending.length<4) choices.push({kind:'start',id:state.serial+1},{kind:'start',id:state.serial+1});
    if (state.active!==null) choices.push({kind:'stop'});
    if (state.manual!==null) choices.push({kind:'commit'},{kind:'cancel'});
    if (state.pending.length) choices.push({kind:'callback',id:state.pending[draw(state.pending.length)]});
    if (state.acked.length) choices.push({kind:'duplicate',id:state.acked[draw(state.acked.length)]});
    emit(choices[draw(choices.length)]);
  }
  emit({kind:'close'});
  while (state.pending.length) emit({kind:'callback',id:state.pending[draw(state.pending.length)]});
  return trace;
}

export async function replay(trace,{checkBudget=()=>{}}={}) {
  if (!Array.isArray(trace) || trace.length>256) return {valid:false};
  const context=new FakeContext(), preview=createBrowserNotePreview({createAudioContext:()=>context,nowMs:()=>1000,maxVoices:16});
  context.currentTime=0;
  const session=preview.createSession('gesture-voice'),backend=session.createInstrumentBackend({gateMode:'owned'});
  const {state,apply}=reference(), voices=new Map(), scope={endpointId:'keys',endpointEpoch:1};
  let document=1, commits=0, manual=null, lane, index=0;
  const reset=()=>{ lane={id:'lane',instrumentRef:{packHash:'pack',definitionHash:'definition',definition:{schemaVersion:2,
    macros:[{id:'pressure',mode:'continuous',default01:.5}]}},instrumentControls:{macros:{}}}; };
  reset();
  const gestures=createInstrumentMacroGestures({getLane:()=>lane,getDocumentEpoch:()=>document,
    commit(id,controls){ lane={...lane,instrumentControls:controls}; commits++; }});
  const effective=()=>gestures.lanes([lane])[0].instrumentControls.macros.pressure??.5;
  try {
    const result=await backend.prepare({status:'ready',patch:{id:'gesture-tone',revision:1,engineId:'native-oscillator',engineVersion:1,
      parameters:{gain01:.8,sustain01:.6,pan01:0,attackSeconds:.008,releaseSeconds:.04},sampleRefs:[],voicePolicy:{maxVoices:8},mix:{gain01:.7,pan01:0}},
    receipt:{patchId:'gesture-tone',revision:1}});
    assert.equal(result.status,'ready','mixed-model:prepare'); await session.enable();
    for (const command of trace) {
      checkBudget();
      const {kind,id,value}=command, prior=state.active;
      if (!apply(command)) return {valid:false,step:index};
      context.currentTime=state.frame/context.sampleRate;
      if (kind==='start') {
        const execution=backend.registerExecution({executionEpoch:'same-public-id',generation:document}).execution;
        assert.equal(backend.renewExecutionLease(document,execution,480000).status,'accepted','mixed-model:lease');
        const intent={version:1,kind:'begin',voiceId:'same',generation:document,pitch:{cents:6000},velocity01:.7,
          expression:{pressure01:effective()},sourceEventIds:['contact:'+id],onsetId:'start:'+id};
        assert.equal(backend.begin(intent,state.frame,execution).status,'accepted','mixed-model:voice-admission');
        const oscillator=context.oscillators.at(-1);
        voices.set(id,{execution,callback:oscillator.onended.bind(oscillator)});
      } else if (kind==='stop' || kind==='replace' || kind==='close') {
        if (prior!==null) {
          const {execution}=voices.get(prior);
          backend.retireExecution(execution);
          assert.equal(backend.renewExecutionLease(document,execution,480000).status,'rejected','mixed-model:stale-renew');
        }
        if (kind!=='stop') {
          document++; reset(); gestures.reconcile();
          if (manual) assert.throws(()=>gestures.set(manual,.1),/lease/,'mixed-model:stale-gesture');
          manual=null;
          if (kind==='close') gestures.dispose();
        }
      } else if (kind==='callback' || kind==='duplicate') voices.get(id).callback();
      else if (kind==='manual') {
        manual=gestures.begin('lane','pressure'); gestures.set(manual,value/127);
      } else if (kind==='controller') {
        gestures.bindController('lane','pressure',{...scope,channel:1,controller:74});
        for (const raw of [0,127,value]) gestures.observeController({channel:1,controller:74,type:'cc',value:raw},scope);
        manual=null;
      } else if (kind==='disconnect') gestures.disconnect(scope.endpointId,scope.endpointEpoch);
      else { gestures.finish(manual,{cancel:kind==='cancel'}); manual=null; }
      assert.equal(commits,state.commits,'mixed-model:commit-count');
      assert.equal(lane.instrumentControls.macros.pressure??.5,state.baseline,'mixed-model:baseline');
      assert.equal(effective(),state.manual??state.controller??state.baseline,'mixed-model:preview');
      const d=backend.renderDiagnostics();
      assert.equal(d.activeVoices,Number(state.active!==null),'mixed-model:active-gates');
      assert.equal(d.executions.retiring,state.pending.length,'mixed-model:pending-terminal');
      assert.equal(d.executions.active,Number(state.active!==null),'mixed-model:execution-count');
      assert.equal(context.oscillators.length,state.serial,'mixed-model:extra-attack');
      for (const [number,{execution}] of voices) {
        const observed=backend.inspectExecution(execution,'same');
        assert.equal(observed.voiceSettled,state.acked.includes(number),'mixed-model:callback-scope');
      }
      index++;
    }
    return {valid:true,transitions:index,trace,voices:state.serial,commits,settled:state.closed&&!state.pending.length};
  } catch (error) { error.modelTrace=trace.slice(0,index+1); throw error; }
  finally { gestures.dispose(); await backend.dispose().completion; await session.dispose().completion; await preview.dispose(); }
}
