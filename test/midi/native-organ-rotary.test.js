import { expect } from 'chai';
import { createOrganRotaryPart } from '../../js/midi/native/OrganRotaryPart.js';
import { createOrganRotaryBinding, decodeDrawbarFeatures, measureOrganFormation, organRotaryValues, DRAWBAR_VALUES } from '../../js/midi/native/OrganRotaryProfileAdapter.js';

const current = { enabled: true, freshness: 'current', channels: 1, group: 3, scope: 6, peerMuid: 11 };
const organ = { ...current, id: '7e20010101', organFeatures: decodeDrawbarFeatures([31]) }, rotary = { ...current, id: '7e22000101' };
const target = { group: 3, channel: 6, groupMask: 8, protocol: 'midi2' };
const policy = profiles => ({ schema: 'lemmings-organ-rotary-policy/v1', profiles, routeMode: profiles === 'rotary' ? 'parallel-control' : 'primary',
  minimumDrawbars: Array(9).fill(0), maximumDrawbars: Array(9).fill(8), drawbarSource: 'represented-actor-density',
  rotarySource: 'cohort-circulation', fullRotationRadiansPerSecond: 4, smoothingMs: 0, deadband01: 0, pickup: false });

describe('native drawbar and rotary part ownership', () => {
  for (const profiles of ['organ','rotary','both']) it('only emits controls for the individually accepted ' + profiles + ' profile selection', () => {
    const binding = createOrganRotaryBinding(organ, rotary, policy(profiles), target);
    const controls = organRotaryValues(binding, {}, { density01: .5, circulationRadiansPerSecond: -3 });
    expect(Object.keys(controls).length).to.equal(profiles === 'both' ? 10 : profiles === 'organ' ? 9 : 1);
    expect(controls['64:48']).to.equal(profiles === 'rotary' ? undefined : DRAWBAR_VALUES[4]);
    expect(controls['96:32']).to.equal(profiles === 'organ' ? undefined : 0xffffffff);
    expect(binding.controlOnly).to.equal(profiles === 'rotary');
    if (binding.rotary) expect(() => organRotaryValues(binding, { rotaryBrake: true })).to.throw('brake');
  });
  it('checks every supported registration address and rejects unknown control properties',()=>{
    const binding=createOrganRotaryBinding(organ,rotary,policy('both'),{...target,optionalRotary:[34,39,41]});
    expect(()=>organRotaryValues(binding,{rotaryFats:true})).to.throw('controls');
    for(const optionalRotary of [[34,34],[128],[-1],[39.5]]) expect(()=>createOrganRotaryBinding(organ,rotary,policy('both'),{...target,optionalRotary})).to.throw();
    const values=organRotaryValues(binding,{drawbars:[0,1,2,3,4,5,6,7,8],percussion:true,keyClick01:0.5,leakage01:0,rotaryFast:false,rotaryBrake:true,acceleration01:1});
    expect(values).to.deep.equal({...Object.fromEntries(DRAWBAR_VALUES.map((v,i)=>['64:'+(48+i),v])),
      '64:59':0xffffffff,'64:64':0x80000000,'64:65':0,'96:32':0,'96:34':0xffffffff,'96:39':0xffffffff,'96:41':0xffffffff});
  });
  it('refuses stale or missing allocations and keeps optional controls independent', () => {
    for (const [left,right] of [[null,rotary],[organ,null],[organ,{ ...rotary, scope: 5 }],[{ ...organ, freshness: 'stale' },rotary]])
      expect(() => createOrganRotaryBinding(left,right,policy('both'),target)).to.throw();
    const combined = createOrganRotaryBinding(organ, rotary, policy('both'), { ...target, optionalRotary: [34,39,41] });
    expect(organRotaryValues(combined,{ rotaryBrake: true, acceleration01: .5 })).to.deep.equal({ '96:34': 0xffffffff, '96:39': 0x80000000, '96:41': 0x80000000 });
    expect(() => organRotaryValues(combined,{}, { density01: NaN })).to.throw();
  });
  it('requires fresh position and velocity for each actor and ignores a stale duplicate representation', () => {
    const rows = [{ actorId: 1, tick: 1, position: { x: -1,y: 0 }, velocity: { x: 0,y: -3 } },
      { actorId: 2, tick: 2, position: { x: 1,y: 0 }, velocity: { x: 0,y: 3 } }];
    expect(measureOrganFormation(rows,2).circulationRadiansPerSecond).to.equal(null);
    rows.push({ ...rows[0], tick: 2 });
    expect(measureOrganFormation(rows,2)).to.include({ actorCount: 2, circulationRadiansPerSecond: 3 });
    rows[1].velocity = null;
    expect(measureOrganFormation(rows,2).circulationRadiansPerSecond).to.equal(null);
  });
  it('isolates lost groups, accepts equal values on reacquisition and ignores a late acknowledgment after disposal', async () => {
    let listener, acknowledge, notifications = 0;
    const routes = { profileControllerBaseline: () => ({ '64:48': { value: 0x80000000,bits: 32, completedHostMs: 0 } }),
      allowsPerformance: () => true, allowsOrdinaryInput: () => true, notifyPerformanceChange: () => notifications++,
      input: { subscribe(fn) { listener = fn; return () => { listener = null; }; } } };
    const route = { ...target, organ: createOrganRotaryBinding(organ,rotary,policy('both'),target), grant: 4, organInputGrant: 2 };
    const part = createOrganRotaryPart({ routes, route, laneId: 'organ', now: () => 1, getLane: () => ({}), submit: () => { throw new Error('unexpected output'); } });
    try {
      listener({ grant: 2,event: 'ingress-groups-retired',groupMask: 1 });
      expect(part.state().observed['64:48'].known).to.equal(true);
      listener({ grant: 2,event: 'ingress-groups-retired',groupMask: 8 });
      expect(part.state().observed['64:48'].known).to.equal(false);
      expect(part.state().observedOriginals).to.equal(0);
      listener({ grant: 2,event: 'native-packet',dispatchable: true,packet: { ...target, kind: 'midi2-channel-voice',status: 'registeredController',bank: 64,index: 48,controllerValue: { value: 0x80000000 } } });
      expect(part.state().observed['64:48'].known).to.equal(true);
      expect(Object.isFrozen(part.state().observed['64:48'])).to.equal(true);
      part.track({ values: { '64:48': 100 } },new Promise(resolve => { acknowledge = resolve; }));
      const count = notifications; part.dispose(); acknowledge({ kind: 'driver-submitted' }); await Promise.resolve();
      expect(part.canPerform()).to.equal(false); expect(part.state().submitted).to.deep.equal({});
      expect(notifications).to.equal(count); expect(listener).to.equal(null);
    } finally { part.dispose(); }
  });
});
