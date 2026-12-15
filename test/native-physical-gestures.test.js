import { readTerrainCell } from '../js/app/procgen/TerrainAuthoringAdapter.js';
import { expect } from 'chai';
import { createNativeMidiIngress } from '../js/midi/native/NativeMidiIngress.js';
import { createNativePhysicalGestures } from '../js/app/procgen/workstation/NativePhysicalGestures.js';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { LemmingStateType as State } from '../js/lemmings/LemmingStateType.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';

describe('native physical gesture admission',()=>{
  let masks,world,input,owner,sequence,thru,commands,time;
  const make=()=>{
    const source=new ProcgenLaneWorld({masks,assists:false,laneCount:2,seed:17,worldId:'gestures'});
    for (const actor of source.actors) {
      actor.y=source.surfaceAt(actor.laneIndex,actor.x); actor.setAction(source.actions[State.WALKING]);
    }
    return source;
  };
  const send=(words,firstSequence=sequence++)=>input.acceptColumns({session:5,grant:3,firstSequence,words,offsets:[0,words.length],
    sourceTimestampNs:['-9223372036854775807'],arrivalMonoUs:[700000+firstSequence],dispatchable:[1]});
  const bind=(words,target,options={})=>{
    owner.learn(3); expect(send(words)).to.equal(true); owner.bind({grant:3,target,...options});
  };
  before(async()=>{ masks=await loadProcgenMasks(); });
  beforeEach(()=>{
    time=1000;sequence=1; thru=false; commands=[]; world=make();
    input=createNativeMidiIngress({now:()=>time});
    input.register({session:5,grant:3,direction:'input',groupMask:3,permissions:15});
    owner=createNativePhysicalGestures({input,getWorld:()=>world,canMap:()=>!thru,submit(source,command){
      const outcome=source.prepareIntervention(command).commit(); commands.push(command); return outcome;
    }});
    world.soundEvents.onBatch.on(batch=>owner.observe(batch));
  });
  afterEach(()=>{ owner.dispose(); input.dispose(); world.dispose(); });
  it('preserves tiny 32-bit changes and exact group addresses, applies once and replays the physical commands',()=>{
    bind([0x40b04a00,100],'spawnBeatTicks');
    bind([0x41b04a00,200],'spawnSpreadTicks');
    expect(commands).to.have.length(0);
    send([0x40b04a00,0x80000000]); send([0x40b04a00,0x80000001]);
    expect(commands[0].parameters.spawnBeatTicks).to.be.lessThan(commands[1].parameters.spawnBeatTicks);
    send([0x41b04a00,0xffffffff]); send([0x41b04b00,0]);
    expect(commands).to.have.length(3); expect(world.interventionState.pending).to.have.length(1);
    expect(world.population.settings.spawnBeatTicks).to.equal(0);
    expect(owner.state().last.source).to.include({sourcePrecision:'unknown',bits:32,sourceTimestampNs:'-9223372036854775807'});
    const replay=make();
    try {
      for (const command of commands) replay.prepareIntervention(command).commit();
      world.step(); replay.step();
      expect(world.population.settings).to.deep.equal(replay.population.settings);
      expect(world.population.settings).to.include({spawnBeatTicks:commands[1].parameters.spawnBeatTicks,spawnSpreadTicks:48});
      expect(world.interventionState.receipts).to.deep.equal(replay.interventionState.receipts);
      expect(world.interventionState.receipts.at(-1)).to.include({appliedTick:1,status:'accepted',origin:'live-controller'});
    } finally { replay.dispose(); }
  });
  it('accumulates signed increments after saturation and refuses a changed external baseline',()=>{
    bind([0x40400203,1],'spawnBeatTicks',{min:0,max:30});
    send([0x40400203,40]); send([0x40400203,0xfffffff9]);
    world.step(); expect(world.population.settings.spawnBeatTicks).to.equal(23);
    send([0x40400203,1]); world.step(); expect(world.population.settings.spawnBeatTicks).to.equal(24);
    world.population.setSettings({spawnBeatTicks:12}); send([0x40400203,1]);
    expect(owner.state().active).to.equal(0); expect(world.interventionState.pending).to.have.length(0);
  });
  it('ties per-note pressure to separate note lifetimes and ignores an unplugged or reused source',()=>{
    owner.learn(3); send([0x40903c00,0x40000000]);
    owner.learn(3); send([0x40a03c00,100]); owner.bind({grant:3,target:'spawnBeatTicks'});
    send([0x40903d00,0x60000000]);
    bind([0x40a03d00,100],'spawnSpreadTicks');
    send([0x40a03c00,0x10000000]); send([0x40a03d00,0xf0000000]);
    expect(owner.state().held).to.equal(2); expect(commands).to.have.length(2);
    const first=owner.trace().filter(row=>row.id);
    expect(first[0].gesture).not.to.equal(first[1].gesture);
    send([0x40803c00,0]); send([0x40a03c00,123]); expect(commands).to.have.length(2);
    send([0x40903c00,0x80000000]); send([0x40a03c00,123]);
    expect(owner.state().last.gesture).not.to.equal(first[0].gesture);
    input.markLoss({session:5,grant:3,reason:'unplugged'});
    send([0x40a03d00,500]); expect(commands).to.have.length(3);
    expect(owner.state()).to.include({active:0,held:0,grant:null});
  });
  it('ignores report data, stale duplicates, non-picked-up values and Thru',()=>{
    owner.learn(3);
    const claim=input.claimObservations(3,{token:'report',consume:()=>{},quiescent:true,groupMask:1});
    send([0x40b04a00,0]); expect(owner.state().learning).to.equal(true); input.releaseObservations(claim);
    send([0x40b04a00,0]); owner.bind({grant:3,target:'spawnSpreadTicks',pickup:true,min:0,max:53});
    send([0x40b04a00,10]); expect(commands).to.have.length(0);
    send([0x40b04a00,0xffffffff]); expect(commands).to.have.length(1);
    send([0x40b04a00,0],sequence-1); expect(commands).to.have.length(1);
    thru=true; send([0x40b04a00,0]); expect(owner.state().active).to.equal(0);
    expect(()=>owner.learn(3)).to.throw('Thru'); expect(commands).to.have.length(1);
  });
  for (const gap of [301,601]) it('expires a held per-note binding once after '+gap+' ms and requires a new learn',()=>{
    const loss=[];input.subscribe(e=>{if(e.event==='ingress-loss')loss.push(e);});
    bind([0x40903c00,0x80000000],'spawnBeatTicks');
    send([0x10fe0000]);time+=300;input.poll();
    expect(owner.state().active).to.equal(1);
    send([0x40903c00,0x80000000]);world.step();const n=commands.length;
    time+=gap;input.poll();input.poll();
    expect(loss).to.have.length(1);
    expect(loss[0].reason).to.equal(gap===301?'native-active-sensing-expired':'native-host-observation-gap');
    expect(owner.state()).to.include({active:0,held:0});
    send([0x40903c00,0x90000000]);expect(commands).to.have.length(n);
    bind([0x40b04a00,10],'spawnSpreadTicks');send([0x40b04a00,0x80000000]);
    expect(commands).to.have.length(n+1);
  });
  it('replays actual cell edits from ordered note edges after a frame gap without a duplicate strike',()=>{
    const replay=make(),note=[0x40903c00,0x80000000],off=[0x40803c00,0],x=62,y=10;
    try {
      expect(readTerrainCell(world,x,y).color).to.equal(0);
      bind(note,'addSolid',{x,y});send(off);time+=800;send(note);
      expect(commands).to.have.length(1);
      expect(readTerrainCell(world,x,y).color).to.equal(0);
      expect(owner.state().last.source.words).to.deep.equal(note);
      expect(owner.state().last.source.sourceTimestampNs).to.equal('-9223372036854775807');
      for(const command of commands)replay.prepareIntervention(command).commit();
      world.step();replay.step();
      expect(world.interventionState.receipts.at(-1)).to.include({status:'accepted',appliedTick:1});
      expect(readTerrainCell(world,x,y).color).to.be.greaterThan(0);
      expect(readTerrainCell(replay,x,y)).to.deep.equal(readTerrainCell(world,x,y));
      expect(replay.interventionState.receipts).to.deep.equal(world.interventionState.receipts);
      expect(send(note,sequence-1)).to.equal(false);
      expect(commands).to.have.length(1);
    } finally {replay.dispose();}
  });
  it('records one current birth-cohort member per note edge and replays its exact actor identity', () => {
    const [a, b] = world.actors, note = [0x40903c00, 0x80000000], off = [0x40803c00, 0];
    bind(note, 'builders', { actorId: b.id, cohort: true });
    expect(commands).to.have.length(0);
    send(off); send(note); send(off); send(note);
    expect(commands.map(command => command.target.actorId)).to.deep.equal([b.id, a.id]);
    expect(owner.trace().filter(row => row.command).map(row => row.memberIndex)).to.deep.equal([0, 1]);
    const replay = make();
    try {
      for (const command of commands) replay.prepareIntervention(command).commit();
      replay.step(); world.step();
      expect(world.interventionState.receipts).to.deep.equal(replay.interventionState.receipts);
      expect(world.interventionState.receipts.filter(receipt => receipt.status === 'accepted')).to.have.length(2);
      send(off); input.markLoss({ session: 5, grant: 3, reason: 'unplugged' }); send(note);
      expect(commands).to.have.length(2);
    } finally { replay.dispose(); }
  });
  it('refuses incomplete cohorts and never retargets an unrelated or retired actor', () => {
    const [a, b] = world.actors, note = [0x40903c00, 0x80000000], off = [0x40803c00, 0];
    const cohort = world.birthCohortRecords.find(row => row.id === a.birthCohortId);
    cohort.status = 'partial';
    expect(() => bind(note, 'miners', { actorId: a.id, cohort: true })).to.throw('complete retained');
    cohort.status = 'complete';
    bind(note, 'miners', { actorId: a.id, cohort: true });
    a.removed = true; b.birthCohortId = 'different';
    send(off); send(note); expect(commands).to.have.length(0);
    expect(owner.state().notice).to.equal('No remaining cohort members');
  });
  it('requires fresh pickup on a repeated per-note pressure address', () => {
    const note = [0x40903c00, 0x40000000], pressure = value => [0x40a03c00, value];
    owner.learn(3); send(note); bind(pressure(0), 'spawnSpreadTicks', { min: 0, max: 53, pickup: true });
    send(pressure(10)); send(pressure(0xffffffff)); expect(commands).to.have.length(1);
    world.step(); send([0x40803c00, 0]); send(note); send(pressure(0));
    expect(commands).to.have.length(1); expect(owner.state().notice).to.equal('Waiting for pickup');
    send(pressure(0xffffffff)); expect(commands).to.have.length(2);
  });
  it('does not assign the learned skill until a real note edge and its next tick',()=>{
    const actor=world.actors[0],note=[0x40903c00,0x40000000];
    bind(note,'builders',{actorId:actor.id});
    send([0x40803c00,0]); send(note);
    expect(actor.action).to.equal(world.actions[State.WALKING]);
    world.step();
    expect(world.interventionState.receipts.at(-1)).to.include({status:'accepted',commandId:commands[0].id});
    expect(actor.action).to.equal(world.actions[State.BUILDING]);
  });
});
