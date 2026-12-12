const continuous = ['spawnBeatTicks','spawnSpreadTicks'];
const tools = ['builders','miners','diggers','bashers','addSolid','removeSolid'];
const integer = (value,max) => Number.isSafeInteger(value) && value>=0 && value<=max;
const clamp = (value,min,max) => Math.max(min,Math.min(max,value));

export function physicalGestureInput(event) {
  if (event?.event!=='native-packet' || event.category!=='channel-observation' || !event.dispatchable || event.echo) return null;
  const p=event.packet;
  if (!p || !['midi1-channel-voice','midi2-channel-voice'].includes(p.kind)) return null;
  let {status,note,controller}=p;
  let {value,bits,signed}=p.velocity||p.controllerValue||{};
  if (p.protocol==='midi1') {
    const [a,b]=p.data;
    if (['noteOn','noteOff','polyPressure'].includes(status)) note=a;
    if (status==='controlChange') controller=a;
    if (p.zeroVelocityNoteOff) status='noteOff';
    bits=status==='pitchBend'?14:7;
    value=bits===14?a+b*128:b??a;
  }
  if (!Number.isInteger(value) || status==='programChange' || ![7,14,16,32].includes(bits)) return null;
  const address=[p.protocol,p.group,p.channel,status,note??null,controller??null,p.bank??null,p.index??null];
  const key=JSON.stringify(address), noteKey=note==null?null:[p.protocol,p.group,p.channel,note].join('/');
  return Object.freeze({key,noteKey,status,group:p.group,channel:p.channel,note,controller,bank:p.bank,index:p.index,
    value,bits,relative:signed===true,sourcePrecision:event.sourcePrecision,sequence:event.sequence,grant:event.grant,
    session:event.session,ingressEpoch:event.ingressEpoch,sourceTimestampNs:event.sourceTimestampNs,arrivalMonoUs:event.arrivalMonoUs,
    sourceClockDomain:event.sourceClockDomain,observedHostMs:event.observedHostMs,words:p.words});
}

export function createNativePhysicalGestures({input,getWorld,canMap,submit,onChange=()=>{}}) {
  const mappings=new Map(), held=new Map(), trace=[], liveCohorts=new Map();
  let owner=null, learning=false, learned=null, lastSequence=-1, disposed=false, serial=0, count=0, tick=null, pendingRelease=null, notice='Disarmed';
  const publish=text=>{notice=text; try { onChange(); } catch { /* Presentation has no command authority. */ }};
  const record=(source,status,fields={})=>{
    const row=Object.freeze({source,status,...fields});
    if (trace.length===128) trace.shift();
    trace.push(row); publish(status); return row;
  };
  const disarm=(reason='Disarmed')=>{
    owner=null; mappings.clear(); held.clear(); liveCohorts.clear(); learning=false; learned=null; lastSequence=-1; count=0; tick=null; pendingRelease=null;
    publish(reason);
  };
  const current=()=>{
    if (!owner || disposed) return false;
    const world=getWorld(), scope=input.scope(owner.grant);
    return world===owner.world && world.generation===owner.generation && !world._disposed && canMap() &&
      scope?.session===owner.session && scope.ingressEpoch===owner.ingressEpoch;
  };
  const learn=grant=>{
    if (disposed) throw new Error('Input owner retired.');
    const world=getWorld(), scope=input.scope(grant);
    if (!world || !scope || !canMap()) throw new Error('Choose one current input, close output routes and turn off Thru before learning.');
    if (owner && (owner.grant!==grant || !current())) disarm();
    owner={world,generation:world.generation,grant,session:scope.session,ingressEpoch:scope.ingressEpoch};
    learning=true; learned=null; publish('Move one controller or play a note. The learning event does not apply a command.');
  };
  const bind=({target,actorId,cohort=false,x,y,min=1,max=48,pickup=false,deadband=0,smoothing=0,relativeStep=1,grant})=>{
    if (!current() || !learned || grant!==owner.grant || learning) throw new Error('Learn a current input first.');
    if (!mappings.has(learned.key) && mappings.size>=16) throw new Error('At most 16 native mappings can be active.');
    const world=owner.world;
    let members = null, cohortId = null;
    if (typeof cohort !== 'boolean' || cohort && (!tools.includes(target) || target.endsWith('Solid')))
      throw new Error('A birth cohort can only own a worker skill.');
    if (continuous.includes(target)) {
      if (!Number.isFinite(min) || !Number.isFinite(max) || min<0 || min>=max || max>(target==='spawnBeatTicks'?4096:53) ||
          !Number.isFinite(deadband) || deadband<0 || deadband>1 || !Number.isFinite(smoothing) || smoothing<0 || smoothing>=1 ||
          learned.relative && (!(relativeStep>0) || relativeStep>4096 || pickup || smoothing || deadband))
        throw new Error('Check the release range. Relative increments need an explicit positive step and no pickup, smoothing or deadband.');
      if (world.population.releaseGesture || world.population.pendingReleaseGesture) throw new Error('Release gesture owns this clock.');
      for (const [key,binding] of mappings) if (binding.target===target && key!==learned.key) throw new Error('This release parameter already has an owner.');
    } else {
      if (learned.status!=='noteOn' || !tools.includes(target)) throw new Error('A discrete skill or terrain tool needs a Note On edge.');
      if (target.endsWith('Solid')) {
        if (!integer(x,world.width-1) || !integer(y,world.laneHeight*world.laneCount-1)) throw new Error('Choose a valid terrain cell.');
      } else if (!integer(actorId,Number.MAX_SAFE_INTEGER) || !world.actors.some(a=>a.id===actorId && !a.removed))
        throw new Error('Select an existing actor ID.');
      if (cohort) {
        const selected = world.actors.find(a => a.id === actorId && !a.removed);
        cohortId = selected.birthCohortId;
        const record = world.birthCohortRecords?.find(row => row.id === cohortId && row.generation === world.generation);
        if (!record || record.status !== 'complete' || record.slots.length > 1024)
          throw new Error('Choose a complete retained birth cohort.');
        const active = new Set(world.actors.filter(a => a.birthCohortId === cohortId && !a.removed).map(a => a.id));
        const ids = record.slots.filter(slot => slot.status === 'admitted' && active.has(slot.actorId)).map(slot => slot.actorId);
        const first = ids.indexOf(actorId);
        if (first < 0) throw new Error('The actor has no recorded slot in this birth cohort.');
        members = Object.freeze([...ids.slice(first), ...ids.slice(0, first)]);
      }
    }
    liveCohorts.clear();
    mappings.set(learned.key,{source:learned,target,actorId,cohortId,members,cursor:0,x,y,min,max,deadband,smoothing,relativeStep,pickup,picked:!pickup,previous:null,last:null,baseline:null});
    learned=null; publish(members ? 'Armed for ' + members.length + ' recorded cohort members, one per note' : 'Armed at the next physical tick');
  };
  const receive=event=>{
    if (!owner || event.grant!==owner.grant || event.session!==owner.session) return;
    if (event.event==='ingress-loss' || event.event==='ingress-groups-retired' || !current()) {
      disarm(event.reason==='native-host-observation-gap' ? 'Host observation gap. Learn again.' :
        event.reason==='native-active-sensing-expired' ? 'Active Sensing expired. Learn again.' : 'Input or world changed. Learn again.');
      return;
    }
    if (event.ingressEpoch!==owner.ingressEpoch || !integer(event.sequence,Number.MAX_SAFE_INTEGER) || event.sequence<=lastSequence) return;
    lastSequence=event.sequence;
    const source=physicalGestureInput(event);
    if (!source) return;
    const world=owner.world;
    const resetNote = () => {
      for (const entry of mappings.values()) if (entry.source.noteKey === source.noteKey) {
        entry.previous = entry.last = entry.baseline = null; entry.picked = !entry.pickup;
      }
    };
    if (source.status==='noteOff') {
      held.delete(source.noteKey);
      resetNote();
      record(source,'Note released'); return;
    }
    if (source.status==='noteOn') {
      if (held.has(source.noteKey)) resetNote();
      if (held.size>=128 && !held.has(source.noteKey)) { disarm('Held input capacity exceeded.'); return; }
      held.set(source.noteKey,source.sequence);
    }
    if (learning) { learned=source; learning=false; record(source,'Learned'); return; }
    const entry=mappings.get(source.key); if (!entry) return;
    if (source.noteKey && !held.has(source.noteKey)) { record(source,'No current note'); return; }
    if (tick!==world.tickIndex) { tick=world.tickIndex; count=0; pendingRelease=null; liveCohorts.clear(); }
    if (++count>64) { disarm('Physical input capacity exceeded. Learn again.'); return; }
    const target=entry.target, boundary=tick+1, generation=world.generation;
    const id=['ump',event.session,event.grant,event.ingressEpoch,event.sequence,++serial,world.interventionState.sequence+1].join(':');
    const command={id,origin:'live-controller',target:{generation},applyAtTick:boundary,requestedAt:world.simulationTimeMs,transactionId:id};
    let effective=null, memberIndex=null;
    if (continuous.includes(target)) {
      if (pendingRelease && world.interventionState.pending.at(-1)?.id!==pendingRelease.id) {
        record(source,'Release changes cannot cross a discrete command in the same tick.'); return;
      }
      if (world.population.releaseGesture || world.population.pendingReleaseGesture) { disarm('Release clock ownership changed.'); return; }
      const currentValue=world.population.settings[target], span=entry.max-entry.min;
      if (source.relative) {
        if (entry.baseline!==null && currentValue!==entry.baseline) { disarm('Relative baseline changed. Learn again.'); return; }
        if (!source.value) { record(source,'Zero increment'); return; }
        entry.baseline=currentValue;
        effective=clamp((entry.last??currentValue)+source.value*entry.relativeStep,entry.min,entry.max);
      } else {
        const raw=source.value/(2**source.bits-1), requested=entry.min+raw*span;
        if (!entry.picked) {
          entry.picked=Math.abs(requested-currentValue)<=span/(2**source.bits-1) ||
            entry.previous!==null && (entry.previous-currentValue)*(requested-currentValue)<=0;
          entry.previous=requested;
          if (!entry.picked) { record(source,'Waiting for pickup'); return; }
        }
        if (entry.last!=null && Math.abs(requested-entry.last)<=entry.deadband*span) { record(source,'Inside deadband'); return; }
        effective=requested+entry.smoothing*((entry.last??requested)-requested);
      }
      if (target==='spawnSpreadTicks') effective=Math.round(effective);
      const previous=pendingRelease && world.interventionState.pending.at(-1)?.id===pendingRelease.id ? pendingRelease : null;
      command.kind='set-release-policy'; command.parameters={ ...previous?.parameters, [target]:effective };
      command.transactionId=command.coalesceKey='ump-release:'+generation+':'+boundary;
    } else if (target.endsWith('Solid')) {
      command.kind='terrain-edit'; command.parameters={terrain:{generation,transactionId:id,operation:target,
        expectedScoreRevision:world.terrainScoreState.serial,spans:[{x1:entry.x,x2:entry.x+1,y:entry.y}]}};
    } else {
      command.kind='assign-worker'; command.target.actorId=entry.actorId; command.parameters={workerKind:target};
      if (entry.members) {
        if (!liveCohorts.has(entry.cohortId)) {
          const ids = new Set();
          for (const actor of world.actors) if (actor.birthCohortId === entry.cohortId && !actor.removed) ids.add(actor.id);
          liveCohorts.set(entry.cohortId, ids);
        }
        const live = liveCohorts.get(entry.cohortId);
        for (let offset = 0; offset < entry.members.length; offset++) {
          const index = (entry.cursor + offset) % entry.members.length;
          if (live.has(entry.members[index])) { memberIndex = index; break; }
        }
        if (memberIndex === null) { record(source, 'No remaining cohort members'); return; }
        command.target.actorId = entry.members[memberIndex];
      }
    }
    if (!current()) { disarm('Input or world changed. Learn again.'); return; }
    const result=submit(world,command,source);
    if (result?.status!=='queued') { record(source,result?.reason||'Refused'); return; }
    if (continuous.includes(target)) {
      pendingRelease=command;
      for (const binding of mappings.values()) if (Object.hasOwn(command.parameters,binding.target)) binding.command=id;
    }
    if (memberIndex !== null) entry.cursor = (memberIndex + 1) % entry.members.length;
    entry.last=effective; entry.command=id;
    record(source,'Queued',{id,boundary,effective,...(entry.members ? {cohortId:entry.cohortId,memberIndex} : {}),gesture:held.get(source.noteKey)??null,command});
  };
  const unsubscribe=input.subscribe(event=>{ try { receive(event); } catch(error) { disarm(String(error.message||error).slice(0,180)); } });
  return Object.freeze({learn,bind,disarm,
    observe(batch) {
      if (!owner) return;
      if (!current()) { disarm('Input or world changed. Learn again.'); return; }
      for (const fact of batch.facts) if (fact.commandId && ['CommandApplied','CommandRejected'].includes(fact.kind)) {
        for (const entry of mappings.values()) if (entry.command===fact.commandId) {
          if (entry.source.relative) entry.baseline=fact.kind==='CommandApplied'?entry.last:null;
          if (fact.kind!=='CommandApplied') entry.last=null;
          entry.command=null; publish(fact.kind+' at tick '+batch.tick);
        }
      }
    },
    revalidate(){ if (owner && !current()) disarm('Input or world changed. Learn again.'); },
    state:()=>Object.freeze({notice,learning,learned,grant:owner?.grant??null,active:mappings.size,held:held.size,last:trace.at(-1)??null}),
    trace:()=>Object.freeze([...trace]),
    dispose(){ if (!disposed) { disposed=true; unsubscribe(); disarm('Retired'); trace.length=0; } }
  });
}
