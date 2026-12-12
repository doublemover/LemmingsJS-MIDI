import { createOrganRotaryBinding, decodeDrawbarFeatures, DRAWBAR_VALUES } from '../../js/midi/native/OrganRotaryProfileAdapter.js';
import { expect } from 'chai';
import { createHash } from 'node:crypto';
import { createCausalNativeMidiSink } from '../../js/app/procgen/workstation/CausalNativeMidiSink.js';
import { createDrumMapBinding, decodeDrumFeatures, resolvePercussionHit, DEFAULT_DRUM_ROLES, DRUM_PROFILE_ID } from '../../js/midi/native/DrumProfileAdapter.js';
import { createPercussionHitIntent, validatePercussionIntentPolicy } from '../../js/midi/content/PercussionRoleIntent.js';
import { createPianoProfileBinding, decodePianoFeatures, pianoPedalValues, pianoControllerWords, pianoNoteWords, pianoTuningWords } from '../../js/midi/native/PianoProfileAdapter.js';
import { createPianoPerformanceIntent, validatePianoPerformancePolicy } from '../../js/midi/content/PianoPerformanceIntent.js';

const target = { group: 2, channel: 4, groupMask: 4, protocol: 'midi2', cleanupVersion: 1 };
const receiver = { channels: 1, group: 2, scope: 4, freshness: 'current', enabled: true };
const drums = validatePercussionIntentPolicy({ schema: 'lemmings-percussion-role-policy/v1', instrumentRole: 'open-hi-hat',
  actions: [{ action: 'building', instrumentRole: 'closed-hi-hat', articulation: 'default' }],
  overlapPolicy: 'refuse-same-note', map: { kind: 'profile-default', name: 'Default', notes: [] }, releaseVelocity01: .5 });
const drumRecord = { ...receiver, id: '7e20030101', profile: DRUM_PROFILE_ID,
  drumFeatures: decodeDrumFeatures([1,127,127,127,127,127,127,127,127,63]) };
const hit = action => createPercussionHitIntent(drums, { action, velocity01: .5 });
const piano = validatePianoPerformancePolicy({ schema: 'lemmings-piano-performance-policy/v1', dynamicMode: 'impact-in-authored-range',
  minimumDynamic: 'pp', maximumDynamic: 'ff', impactExponent: 1, sustainSource: 'pressure01', smoothingMs: 0, deadband01: 0,
  pickup: false, releaseVelocity01: .5, tuning: { temperament: 2, tonic: 0 } });
const pianoRecord = flags => {
  const data = Array(31).fill(0); data[0] = 2; data[13] = flags; data[15] = 12; data[25] = 21; data[26] = 108;
  return { ...receiver, id: '7e20000101', pianoFeatures: decodePianoFeatures(data) };
};

describe('native receiving instrument policies', () => {
  const openPart = (lane,route, overrides = {}) => {
    let owner,epoch=0;
    const sent=[],canceled=[];
    const routes={profileControllerBaseline:()=>({}),enabled:()=>true,allowsPerformance:()=>true,allocateExecutionEpoch:()=>++epoch,recordSubmission(){},
      resolve:()=>route,registerPerformanceOwner(value){owner=value;return ()=>{};},input:{subscribe:()=>()=>{}},
      client:{session:1,now:()=>0,clockStatus:()=>({status:'synchronized'}),
        cancelExecution:async(grant,execution)=>{canceled.push({grant,execution});return {kind:'cancelled-execution'};},
        sendBatch:async({words,targetTimeMs})=>{sent.push({words,targetTimeMs});return {kind:'driver-submitted',acceptedWords:words.length};}, ...overrides}};
    const sink=createCausalNativeMidiSink({routes,getLanes:()=>[lane],now:()=>0}),backend=sink.sinks[0].backend;
    const {execution}=backend.registerExecution({executionEpoch:'held-part',generation:1});
    const start=(voiceId,note,extra={},time=10000)=>backend.begin({kind:'begin',voiceId,batchId:'a',generation:1,laneId:lane.id,scoreTime:{simTick:1},
      route:'local',velocity01:0.5,pitch:{cents:note*100},...extra},time,execution);
    return {owner,sink,backend,execution,sent,canceled,start};
  };
  const drain=()=>new Promise(resolve=>setImmediate(resolve));

  it('applies sostenuto only to the held cohort at the rising edge and clears it independently of later strikes',async()=>{
    const route={...target,grant:4,outputId:'piano',routeRevision:1};
    route.piano=createPianoProfileBinding(pianoRecord(63),piano,route);
    const lane={id:'keys',outputId:route.outputId,piano,pianoControls:{}}, f=openPart(lane,route);
    const start=(id,note)=>f.start(id,note,{pianoPerformance:createPianoPerformanceIntent(piano,{},{velocity01:0.5})});
    const active=new Set(),latched=new Set();
    let sustained=false;
    const receive=async()=>{
      await drain();
      for(const {words} of f.sent.splice(0)) for(let i=0;i<words.length;i+=2){
        const type=words[i]>>>20&15,number=words[i]>>>8&127;
        if(type===9)active.add(number);
        if(type===8)active.delete(number);
        if(type===11&&number===66){
          const on=words[i+1]>=0x80000000;
          if(on&&!sustained)for(const note of active)latched.add(note);
          if(!on)latched.clear();
          sustained=on;
        }
      }
    };
    try {
      start('first',60);await receive();
      lane.pianoControls={sostenuto01:1};f.sink.synchronizeLaneMix();await receive();
      start('second',64);await receive();
      f.backend.end('second',{},20000,f.execution);await receive();
      f.backend.end('first',{},21000,f.execution);await receive();
      expect([...active]).to.deep.equal([]);expect([...latched]).to.deep.equal([60]);
      lane.pianoControls={sostenuto01:0};f.sink.synchronizeLaneMix();await receive();
      expect(latched.size).to.equal(0);
      await f.owner.invalidateGrant(route.grant);expect(f.owner.pianoPerformanceState('keys')).to.deep.equal([]);
    } finally {await f.sink.dispose().completion;}
  });
  it('refuses velocity-blind dynamics and checks the full normalized sustain sweep in both wire protocols',()=>{
    expect(()=>createPianoProfileBinding(pianoRecord(62),piano,target)).to.throw('key velocity');
    for (const protocol of ['midi2','midi1-in-ump']) {
      const route={...target,protocol},binding=createPianoProfileBinding(pianoRecord(63),piano,route);
      let previous=-1;
      for(let step=0;step<=128;step++){
        const a=step/128;
        const pedal=pianoPedalValues(binding,{},a);
        const words=pianoControllerWords(route,64,Math.round(pedal.sustain01*0xffffffff));
        const represented=protocol==='midi2'?words[1]/0xffffffff:(words[0]&127)/127;
        expect(represented).to.be.closeTo(a,protocol==='midi2'?1/0xffffffff:1/127);
        const intent={pianoPerformance:createPianoPerformanceIntent(piano,{},{velocity01:a})};
        const note=pianoNoteWords(route,binding,intent,60,60),velocity=protocol==='midi2'?note[1]>>>16:note[0]&127;
        expect(velocity).to.be.at.least(previous);previous=velocity;
      }
    }
  });
  it('changes all nine drawbars without changing the held-note attack trace or allowing unsupported controls',async()=>{
    const attacks=[];
    for (const level of [0,4,8]) {
      const route={...target,grant:5,outputId:'organ',routeRevision:1};
      const policy={schema:'lemmings-organ-rotary-policy/v1',profiles:'organ',routeMode:'primary',minimumDrawbars:Array(9).fill(0),maximumDrawbars:Array(9).fill(8),
        drawbarSource:'represented-actor-density',rotarySource:'cohort-circulation',fullRotationRadiansPerSecond:4,smoothingMs:0,deadband01:0,pickup:false};
      route.organ=createOrganRotaryBinding({...receiver,id:'7e20010101',organFeatures:decodeDrawbarFeatures([31])},null,policy,route);
      const f=openPart({id:'organ',outputId:'organ',organ:route.organ.policy,organControls:{drawbars:Array(9).fill(level)}},route);
      try {
        for (const [note,time] of [[60,10000],[67,30000],[72,75000]]) {
          expect(f.start('held-'+note,note,{},time).stage).to.equal('accepted');await drain();
        }
        const trace=[],bars=new Map();
        for (const {words,targetTimeMs} of f.sent) for(let i=0;i<words.length;i+=2) {
          const header=words[i],op=header>>>20&15;
          if (op===9) trace.push([header>>>8&127,targetTimeMs]);
          else {
            expect([op,header>>>8&127]).to.deep.equal([2,64]);
            const register=header&127;expect(register).to.be.within(48,56);
            bars.set(register,words[i+1]);
          }
        }
        expect([...bars.values()]).to.deep.equal(Array(9).fill(DRAWBAR_VALUES[level]));
        expect(f.owner.organPerformanceState('organ')[0].contributors).to.equal(3);
        expect(f.backend.end('held-60',{mode:'one-shot',tailSeconds:3},80000,f.execution).status).to.equal('rejected');
        expect(f.owner.organPerformanceState('organ')[0].contributors).to.equal(3);
        await f.owner.invalidateGrant(route.grant);
        expect(f.owner.organPerformanceState('organ')).to.deep.equal([]);
        expect(f.backend.update('held-67',{},85000,f.execution).status).to.equal('rejected');
        attacks.push(trace);
      } finally {await f.sink.dispose().completion;}
    }
    expect(attacks).to.deep.equal(Array(3).fill([[60,10],[67,30],[72,75]]));
  });

  for (const protocol of ['midi2','midi1-in-ump']) it('retains the strongest active pressure during unrelated edits and releases the pedal on final death under '+protocol,async()=>{
    const route={...target,protocol,grant:4,outputId:'piano',routeRevision:1};
    route.piano=createPianoProfileBinding(pianoRecord(63),piano,route);
    const f=openPart({id:'keys',outputId:route.outputId,piano},route);
    const pressure=()=>f.owner.pianoPerformanceState('keys')[0].submitted.sustain01;
    const add=(id,note,pressure01)=>f.start(id,note,{expression:{pressure01},pianoPerformance:createPianoPerformanceIntent(piano,{},{velocity01:0.5,expression:{pressure01}})});
    try {
      expect(add('soft',60,0.2).stage).to.equal('accepted');await drain();
      expect(add('loud',62,0.7).stage).to.equal('accepted');await drain();expect(pressure()).to.equal(0.7);
      f.backend.update('soft',{pressure01:0.85},20000,f.execution);await drain();expect(pressure()).to.equal(0.85);
      f.backend.update('soft',{pan01:0.1},21000,f.execution);await drain();expect(pressure()).to.equal(0.85);
      expect(f.backend.update('soft',{pressure01:NaN},22000,f.execution).status).to.equal('rejected');
      f.backend.end('soft',{},30000,f.execution);await drain();expect(pressure()).to.equal(0.7);
      f.backend.end('loud',{},40000,f.execution);await drain();expect(pressure()).to.equal(0);
      const sent=f.sent.flatMap(x=>x.words),sustain=[];
      for(let i=0;i<sent.length;i+=protocol==='midi2'?2:1) if ((sent[i]>>>8&0xffffff)===(protocol==='midi2'?0x42b440:0x22b440)) sustain.push(protocol==='midi2'?sent[i+1]:sent[i]&127);
      expect(sustain).to.have.length(5);expect(sustain.at(-1)).to.equal(0);
      expect(f.owner.pianoPerformanceState('keys')[0]).to.include({contributors:0,pending:0});
    } finally {await f.sink.dispose().completion;}
  });

  for (const group of [0,13]) it('retires an open cymbal only on the matching group and blocks stale policy hits in group '+group,async()=>{
    const policy=validatePercussionIntentPolicy({...drums,instrumentRole:'crash-cymbal',actions:[]});
    const route={...target,group,groupMask:1<<group,grant:9,outputId:'crash',routeRevision:1};
    route.percussion=createDrumMapBinding({...drumRecord,group},policy,route);
    const f=openPart({id:'percussion',outputId:route.outputId,percussion:policy},route);
    try {
      expect(f.start('stale',49,{percussionHit:hit('walking')}).status).to.equal('rejected');
      expect(f.start('live',49,{percussionHit:createPercussionHitIntent(policy,{velocity01:0.5})}).stage).to.equal('accepted');
      await drain();expect(f.sent[0].words[0]).to.equal(0x40943100+(group<<24));
      await f.owner.invalidateGroups(9,2);expect(f.canceled).to.have.length(0);
      await f.owner.invalidateGroups(9,1<<group);expect(f.canceled).to.have.length(1);
      expect(f.backend.update('live',{},50000,f.execution).status).to.equal('rejected');
      expect(f.backend.end('live',{},51000,f.execution).stage).to.equal('already-retired');
      expect(f.owner.isQuiescent(9)).to.equal(true);
    } finally {await f.sink.dispose().completion;}
  });
  it('keeps a replacement hat alive when the old execution acknowledges after confirmed group cleanup', async () => {
    const route = { ...target, grant: 4, outputId: 'kit', routeRevision: 1, percussion: createDrumMapBinding(drumRecord, drums, target) };
    let complete, cancel, cancellations = 0, submitted = 0;
    const f = openPart({ id: 'drums', outputId: 'kit', percussion: drums }, route, {
      sendBatch({ words }) {
        const receipt = { kind: 'driver-submitted', acceptedWords: words.length };
        if (++submitted === 1) return new Promise(resolve => { complete = () => resolve(receipt); });
        return Promise.resolve(receipt);
      },
      cancelExecution() {
        if (++cancellations > 1) return Promise.resolve({ kind: 'cancelled-execution' });
        return new Promise(resolve => { cancel = () => resolve({ kind: 'cancelled-execution' }); });
      }
    });
    try {
      expect(f.start('same-id', 46, { percussionHit: hit('walking') }).stage).to.equal('accepted');
      await drain();
      const pending = f.owner.invalidateGroups(4, 4);
      expect(f.owner.invalidateGroups(4, 4)).to.equal(pending);
      const wider = f.owner.invalidateGrant(4);
      expect(f.start('early',42,{ percussionHit: hit('building') }).reason).to.equal('native-scope-retiring');
      expect(f.backend.update('same-id', {}, 11000, f.execution).status).to.equal('rejected');
      expect(f.backend.end('same-id', {}, 12000, f.execution).stage).to.equal('release-pending');
      await drain(); expect(cancellations).to.equal(1); cancel(); await Promise.all([pending, wider]);
      expect(f.start('same-id', 42, { percussionHit: hit('building') }, 13000).stage).to.equal('accepted');
      await drain(); complete(); await drain();
      expect(f.backend.update('same-id', {}, 14000, f.execution).reason).not.to.equal('receiver-profile-mutually-exclusive-sound');
      expect(f.backend.end('same-id', {}, 15000, f.execution).stage).to.equal('accepted');
      await drain(); expect(submitted).to.equal(3);
    } finally { cancel?.(); complete?.(); await f.sink.dispose().completion; }
  });

  it('keeps the later same-batch hi-hat alive, never rotates a duplicate and uses the configured group and channel', async () => {
    const route = { ...target, grant: 4, outputId: 'kit', routeRevision: 1, percussion: createDrumMapBinding(drumRecord, drums, target) };
    const lanes = [{ id: 'drums', outputId: 'kit', percussion: drums }], sent = [];
    const routes = { enabled: () => true, allowsPerformance: () => true, allocateExecutionEpoch: () => 1, recordSubmission() {},
      resolve: () => route, registerPerformanceOwner: () => () => {}, input: { subscribe: () => () => {} },
      client: { session: 1, now: () => 0, clockStatus: () => ({ status: 'synchronized' }), cancelExecution: async () => ({ kind: 'cancelled-execution' }),
        sendBatch: async ({ words }) => { sent.push(words); return { kind: 'driver-submitted', acceptedWords: words.length }; } } };
    const sink = createCausalNativeMidiSink({ routes, getLanes: () => lanes, now: () => 0 });
    const { backend } = sink.sinks[0], { execution } = backend.registerExecution({ executionEpoch: 'drums', generation: 1 });
    const start = (id, action) => backend.begin({ kind: 'begin', voiceId: id, batchId: 'a', generation: 1, laneId: 'drums', scoreTime: { simTick: 1 },
      route: 'local', velocity01: .5, pitch: { cents: 6000 }, percussionHit: hit(action) }, 10000, execution);
    try {
      expect(start('earlier','walking').status).to.equal('degraded'); expect(start('later','building').status).to.equal('degraded');
      expect(start('duplicate','building').reason).to.equal('native-same-pitch-voice-overlap');
      await new Promise(resolve => setImmediate(resolve));
      expect(sent).to.deep.equal([[0x42942e00,0x80000000,0x42942a00,0x80000000]]);
      expect(backend.update('earlier',{},20000,execution).reason).to.equal('receiver-profile-mutually-exclusive-sound');
      expect(backend.update('later',{},20000,execution).reason).not.to.equal('receiver-profile-mutually-exclusive-sound');
      backend.end('earlier',{},30000,execution); backend.end('later',{},30000,execution);
      await new Promise(resolve => setImmediate(resolve));
      expect(sent.flat().filter((_,i) => i % 2 === 0)).to.deep.equal([0x42942e00,0x42942a00,0x42842e00,0x42842a00]);
    } finally { await sink.dispose().completion; }
  });
  for (const protocol of ['midi1-in-ump','midi2']) it('preserves drum identity under divergent expression on ' + protocol, async () => {
    const route = { ...target, protocol, grant: 4, outputId: 'kit', routeRevision: 1 };
    route.percussion = createDrumMapBinding(drumRecord, drums, route);
    const f = openPart({ id: 'drums', outputId: 'kit', percussion: drums }, route);
    const attack = (id, pressure01) => f.start(id, 60, { percussionHit: hit('walking'), expression: { pressure01 } });
    try {
      expect(attack('one', 0.2).stage).to.equal('accepted');
      expect(attack('two', 0.9).reason).to.equal('native-same-pitch-voice-overlap');
      await drain();
      expect(f.backend.update('one', { pressure01: 0.7 }, 17000, f.execution).status).to.equal('degraded');
      expect(f.backend.end('one', {}, 22000, f.execution).stage).to.equal('accepted');
      await drain();
      expect(f.sent).to.have.length(2);
      const data = f.sent.map(row => row.words);
      expect(data.map(words => words[0] >>> 8 & 127)).to.deep.equal([46, 46]);
      expect(data.map(words => words[0] >>> 16 & 255)).to.deep.equal([0x94, 0x84]);
      expect(data.map(words => words[0] >>> 24 & 15)).to.deep.equal([2, 2]);
      expect(data.map(words => words.length)).to.deep.equal(protocol === 'midi2' ? [2, 2] : [1, 1]);
    } finally { await f.sink.dispose().completion; }
  });

  it('matches all published drum addresses, choke sets and one-hot discovery bits', () => {
    // MIDI Association M2-125-UM v1.0 (2025-01-15), Table 5 pp. 14–16.
    // https://midi.org/midi-ci-profile-for-default-drum-note-map
    // Source PDF SHA256 527337d06472cf692f79c6022d15bebfe7144a9e8125496884c128aa790b19ff
    // Independent extraction in table order, UTF-8 JSON, decimal note,
    // lowercase hyphenated name without " 1", MES or zero, byte and bit.
    const rows = [];
    for (let byte = 2; byte <= 10; byte++) for (let bit = 0; bit < 7; bit++) {
      const data = Array(10).fill(0); data[byte - 1] = 1 << bit;
      if (byte === 10 && bit === 6) { expect(() => decodeDrumFeatures(data)).to.throw(); continue; }
      const features = decodeDrumFeatures(data);
      expect(features.availableNotes).to.have.length(1);
      const [note] = features.availableNotes, { instrumentRole } = DEFAULT_DRUM_ROLES.find(role => role.note === note);
      const policy = { ...drums, instrumentRole, actions: [] };
      const binding = createDrumMapBinding({ ...drumRecord, drumFeatures: features }, policy, target);
      const resolved = resolvePercussionHit(binding, createPercussionHitIntent(policy, { velocity01: 0.7 }));
      rows.push([resolved.note, resolved.instrumentRole, resolved.mutuallyExclusiveSet ?? 0, byte, bit]);
      expect(() => createDrumMapBinding({ ...drumRecord, drumFeatures: decodeDrumFeatures(Array(10).fill(0)) }, policy, target)).to.throw();
    }
    expect(rows).to.have.length(62);
    expect(createHash('sha256').update(JSON.stringify(rows)).digest('hex')).to.equal('12e753ed6c7f8117513ae0955a6da2ed53e5e697cee2b4ff016d9d4844deba5a');
  });

  it('refuses unknown, stale, ambiguous and out-of-group drum addresses', () => {
    for (const patch of [{ group: 34 }, { channel: 9 }, { groupMask: 1 }])
      expect(() => createDrumMapBinding(drumRecord, drums, { ...target, ...patch })).to.throw();
    expect(() => createDrumMapBinding({ ...drumRecord, freshness: 'stale' }, drums, target)).to.throw();
    const custom = { kind: 'custom', name: 'User', notes: [{ instrumentRole: 'open-hi-hat', note: 60 }, { instrumentRole: 'closed-hi-hat', note: 61 }] };
    const binding = createDrumMapBinding(null, { ...drums, map: custom }, target);
    expect(resolvePercussionHit(binding,hit('walking'))).to.include({ note: 60, mutuallyExclusiveSet: null });
    expect(() => resolvePercussionHit(binding,{ ...hit('walking'), instrumentRole: 'unknown' })).to.throw();
    custom.notes[1].note = 60; expect(() => createDrumMapBinding(null, { ...drums, map: custom }, target)).to.throw();
  });
  for (const protocol of ['midi2','midi1-in-ump']) it('preserves piano onset, pedal scope, tuning and declared release under ' + protocol, () => {
    const route = { ...target, protocol }, binding = createPianoProfileBinding(pianoRecord(63), piano, route);
    const performance = velocity01 => ({ pianoPerformance: createPianoPerformanceIntent(piano, {}, { velocity01, expression: { pressure01: .25 } }) });
    const soft = performance(0), loud = performance(1);
    expect(soft.pianoPerformance.hammerVelocity).to.equal(0x5000); expect(loud.pianoPerformance.hammerVelocity).to.equal(0xd145);
    expect(pianoNoteWords(route,binding,soft,60,60)).to.deep.equal(protocol === 'midi2' ? [0x42943c00,0x50000000] : [0x22943c28]);
    expect(pianoNoteWords(route,binding,loud,60,60,true)).to.deep.equal(protocol === 'midi2' ? [0x42843c00,0x80000000] : [0x22843c40]);
    expect(pianoPedalValues(binding,{ sostenuto01: .7, unaCorda01: .2 },.5)).to.deep.equal({ sustain01: .5, sostenuto01: 1, unaCorda01: .2 });
    expect(pianoControllerWords(route,64,0x80000000)).to.deep.equal(protocol === 'midi2' ? [0x42b44000,0x80000000] : [0x22b44040]);
    expect(pianoTuningWords(route,binding)).to.have.length(protocol === 'midi2' ? 4 : 12);
    expect(() => pianoNoteWords(route,binding,soft,20,20)).to.throw();
    expect(() => pianoNoteWords(route,binding,soft,60,60.01)).to.throw();
    expect(() => pianoPedalValues(binding,{},NaN)).to.throw();
    const discrete = createPianoProfileBinding(pianoRecord(3), piano, route);
    expect(pianoPedalValues(discrete,{},.49).sustain01).to.equal(0); expect(pianoPedalValues(discrete,{},.5).sustain01).to.equal(1);
    expect(() => pianoPedalValues(discrete,{ sostenuto01: 1 },0)).to.throw();
    expect(() => createPianoProfileBinding(pianoRecord(63),piano,{ ...route, cleanupVersion: 0 })).to.throw();
  });
});
