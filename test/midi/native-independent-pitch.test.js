import { expect } from 'chai';
import JZZ from 'jzz';
import { createCausalNativeMidiSink } from '../../js/app/procgen/workstation/CausalNativeMidiSink.js';
import { createNativeMidiRoutes } from '../../js/midi/native/NativeMidiRoutes.js';

const turn = () => new Promise(resolve => setImmediate(resolve));
const setup = (range = 12, beforeSubmit = null, perNoteManagement = false) => {
  const batches = [], route = { protocol: 'midi2', grant: 9, group: 2, channel: 4, outputId: 'native', sharing: 'dedicated', perNoteRange: range, perNoteManagement };
  const lanes = [{ id: 'lane', outputId: route.outputId }];
  const routes = { enabled: () => true, input: { subscribe: () => () => {} }, registerPerformanceOwner: () => () => {},
    resolve: () => route, allocateExecutionEpoch: () => 1, allowsPerformance: () => true, recordSubmission() {},
    client: { session: 1, now: () => 0, clockStatus: () => ({ status: 'synchronized' }), cancelExecution: async () => ({ kind: 'cancelled-execution' }),
      sendBatch: async request => { batches.push(request); if (beforeSubmit) await beforeSubmit(request); return { kind: 'driver-submitted', acceptedWords: request.words.length }; } } };
  const sink = createCausalNativeMidiSink({ routes, getLanes: () => lanes, now: () => 0 });
  const { backend } = sink.sinks[0], { execution } = backend.registerExecution({ executionEpoch: 'live', generation: 1 });
  const begin = (id, cents, referenceHz = 440) => backend.begin({ version: 1, kind: 'begin', route: 'local', worldId: 'world', generation: 1,
    batchId: 1, intentId: id, voiceId: id, onsetId: id, scoreTime: { epoch: 'score', beat: 0, simTick: 1 }, velocity01: .75, pitch: { cents, referenceHz }, laneId: 'lane' }, 10000, execution);
  return { batches, begin, backend, execution, update: (id, pitchOffsetCents, time = 20) => backend.update(id, { pitchOffsetCents }, time * 1000, execution),
    end: (id, time = 30) => backend.end(id, {}, time * 1000, execution), dispose: () => sink.dispose().completion };
};

describe('declared MIDI2 independent pitch', () => {
  it('retains the A440 wire reference and reports measured 7.9 error through independent word inspection', async () => {
    const f = setup();
    const pitches = [[6900,440],[6900 + 1200/19,440],[6900 + 1200/31,440],[6900 + 1200*Math.log2(1.5),440],[6897.5,432],[0,440],[65535/512*100,440]];
    try {
      const outcomes = pitches.map(([cents, reference], i) => f.begin('actor-' + i, cents, reference));
      await turn();
      const words = f.batches.flatMap(batch => batch.words);
      expect(words).to.have.length(4 * pitches.length);
      for (const [index, [cents, reference]] of pitches.entries()) {
        const [bend, center, note, velocityPitch] = words.slice(index * 4, index * 4 + 4);
        expect(bend >>> 16).to.equal(0x4264); expect(center).to.equal(0x80000000);
        expect(note >>> 16).to.equal(0x4294); expect(note & 255).to.equal(3);
        expect(note >>> 8 & 127).to.equal(bend >>> 8 & 127);
        const expected = cents / 100 + 12 * Math.log2(reference / 440), actual = (velocityPitch & 65535) / 512;
        const loss = outcomes[index].losses.find(row => row.kind === 'receiver-per-note-pitch-declared');
        expect(loss.represented).to.equal(actual); expect(loss.receiverPrecision).to.equal('unverified');
        expect(Math.abs(actual - expected)).to.be.at.most(1 / 1024);
        expect(440 * 2 ** ((actual - 69) / 12)).to.be.closeTo(reference * 2 ** ((cents - 6900) / 1200), 1);
      }
      expect(f.begin('high',12799.999).status).to.equal('rejected');
      expect(f.begin('low',-1).status).to.equal('rejected');
    } finally { await f.dispose(); }
  });
  it('isolates two same-pitch glides across a third voice release and waits for release before reuse', async () => {
    const f = setup(2);
    try {
      for (const name of ['a','b','c']) expect(f.begin(name,6000).status).to.equal('degraded');
      await turn();
      const initial = f.batches[0].words;
      expect([initial[2],initial[6],initial[10]]).to.deep.equal([0x42943c03,0x42943d03,0x42943e03]);
      expect([initial[3],initial[7],initial[11]].map(word => word & 65535)).to.deep.equal([30720,30720,30720]);
      for (let i = 1; i <= 20; i++) {
        f.update('a',i*10,20+i); f.update('b',-i*5,20+i);
        if (i === 10) f.end('c',30);
      }
      expect(f.update('a',201).reason).to.equal('native-per-note-bend-out-of-range');
      expect(f.update('a',NaN).reason).to.equal('invalid-native-pitch-offset');
      await turn();
      const bends = f.batches.slice(1).filter(batch => batch.priority === 1);
      expect(bends).to.have.length(20);
      for (const [index, { words }] of bends.entries()) {
        expect(words[0]).to.equal(0x42643c00); expect(words[2]).to.equal(0x42643d00);
        expect((words[1] - 0x80000000) / 0x7fffffff * 200).to.be.closeTo((index + 1) * 10, 1e-6);
        expect((words[3] - 0x80000000) / 0x80000000 * 200).to.be.closeTo(-(index + 1) * 5, 1e-6);
      }
      expect(f.batches.find(batch => batch.priority === 0).words[0]).to.equal(0x42843e00);
      f.end('a',41); f.end('b',41); await turn();
      f.begin('again',6000); await turn();
      expect(f.batches.at(-1).words.slice(0,2)).to.deep.equal([0x42643c00,0x80000000]);
    } finally { await f.dispose(); }
  });
  it('matches the independent UMP peer for managed unisons, pedal-held reuse and 16-bit release', async () => {
    const f = setup(2, null, true);
    const wire = words => words.flatMap(word => [word >>> 24, word >>> 16 & 255, word >>> 8 & 255, word & 255]);
    const attack = index => [
      ...JZZ.UMP.umpPnManagement(2, 4, index, 'DS'),
      ...JZZ.UMP.umpPnPitchBend(2, 4, index, 0x80000000),
      ...JZZ.UMP.umpNoteOn(2, 4, index, 49151, 3, 30720)
    ];
    try {
      f.begin('held', 6000); f.begin('other', 6000); await turn();
      expect(wire(f.batches[0].words)).to.deep.equal([...attack(60), ...attack(61)]);
      f.update('held', 200); f.update('other', -200); await turn();
      expect(wire(f.batches.at(-1).words)).to.deep.equal([
        ...JZZ.UMP.umpPnPitchBend(2, 4, 60, 0xffffffff), ...JZZ.UMP.umpPnPitchBend(2, 4, 61, 0)]);
      f.backend.end('held', { releaseVelocity01: 0xabcd / 65535 }, 30000, f.execution);
      await turn();
      expect(wire(f.batches.at(-1).words)).to.deep.equal([...JZZ.UMP.umpNoteOff(2, 4, 60, 0xabcd)]);
      // The receiver may still have a sounding tail at 60. The next job
      // must detach exactly 60 before resetting pitch, leaving 61 alone.
      f.begin('reused', 6000); await turn();
      expect(wire(f.batches.at(-1).words)).to.deep.equal(attack(60));
      f.end('other', 40); f.end('reused', 40); await turn();
      expect(wire(f.batches.at(-1).words)).to.deep.equal([
        ...JZZ.UMP.umpNoteOff(2, 4, 61), ...JZZ.UMP.umpNoteOff(2, 4, 60)]);
    } finally { await f.dispose(); }
  });
  it('orders pressure before release without admitting stale control time or a duplicate end',async()=>{
    let resume;
    const delayed=new Promise(resolve=>{resume=resolve;});
    const f=setup(null,request=>request.words[0]===0x42a43c00?delayed:undefined);
    try {
      f.begin('held',6000);await turn();
      expect(f.backend.update('held',{pressure01:0.75},45000,f.execution).status).to.equal('accepted');
      await turn();
      expect(f.backend.update('held',{pressure01:0.1},44000,f.execution).reason).to.equal('stale-native-voice-update');
      expect(f.end('held',30).status).to.equal('accepted');
      expect(f.end('held',30).stage).to.equal('release-pending');await turn();
      expect(f.batches).to.have.length(2);expect(f.begin('reuse',6000).reason).to.equal('native-same-pitch-voice-overlap');
      resume();await turn();
      expect(f.batches.map(b=>[b.targetTimeMs,b.words[0]])).to.deep.equal([[10,0x42943c00],[45,0x42a43c00],[45,0x42843c00]]);
      expect(f.end('held',30).stage).to.equal('already-retired');
      expect(f.begin('reuse',6000).status).to.equal('degraded');
    } finally {resume();await f.dispose();}
  });
  it('preserves independent long glide precision through a repeated pitch, same-tick updates and stale generation callbacks',async()=>{
    const f=setup(12);
    try{
      expect(f.begin('a',6000).status).to.equal('degraded');
      expect(f.begin('b',6100).status).to.equal('degraded');await turn();
      for(let i=0;i<=128;i++){
        const offset=-1200+2400*i/128;
        expect(f.update('a',offset,11+i).status).not.to.equal('rejected');
        if(i%16===0) await turn();
      }
      await turn();
      expect(f.batches.slice(1)).to.have.length(129);
      for (const [i,b] of f.batches.slice(1).entries()) {
        expect(b.words[0]).to.equal(0x42643c00);
        const signed=b.words[1]-0x80000000;
        const represented=60+12*signed/(signed<0?0x80000000:0x7fffffff);
        expect(represented).to.be.closeTo(48+24*i/128,12/0x7fffffff);
      }
      expect(f.update('a',100,120).reason).to.equal('stale-native-voice-update');
      const done=f.backend.retireExecution(f.execution);await done.completion;expect(done.outcome).to.equal('complete');
      const fresh=f.backend.registerExecution({executionEpoch:'next',generation:2}).execution;
      expect(f.backend.begin({kind:'begin',generation:2,worldId:'next',laneId:'lane',voiceId:'a',intentId:'new',batchId:2,onsetId:'new',
        velocity01:0.5,route:'local',pitch:{cents:6000},scoreTime:{simTick:1}},200000,fresh).status).to.equal('degraded');
      expect(f.update('a',5,210).reason).to.equal('native-voice-unavailable');
      expect(f.end('a',220).stage).to.equal('already-retired');await turn();
      expect(f.batches.at(-1).words.slice(0,2)).to.deep.equal([0x42643c00,0x80000000]);
    }finally{await f.dispose();}
  });
  it('rejects the 129th unison without changing existing addresses', async () => {
    const f = setup();
    try {
      for (let i = 0; i < 128; i++) expect(f.begin(String(i),6000).status).to.equal('degraded');
      expect(f.begin('overflow',6000).status).to.equal('rejected'); await turn();
      expect(f.batches[0].words).to.have.length(512);
    } finally { await f.dispose(); }
  });
  it('requires a dedicated explicit receiver range and refuses changes while the grant is busy', async () => {
    let quiet = true;
    const client = { session: 7, state: 'connected', capabilities: {}, now: () => 0, subscribe: () => () => {},
      publish: async () => ({ grant: 3, session: 7, direction: 'output', groupMask: 1, permissions: 0 }),
      closeGrant: async () => ({ kind: 'closed', nativeCloseConfirmed: true }), disconnect() {} };
    const routes = createNativeMidiRoutes({ client }), target = { grant: 3, laneId: 'instrument', channel: 0, group: 0 };
    try {
      await routes.publish({}); routes.registerPerformanceOwner({ isQuiescent: () => quiet });
      for (const patch of [{ sharing: 'shared-ensemble' },{ protocol: 'midi1-in-ump' },{ perNoteRange: 127 }])
        expect(() => routes.bind({ ...target, perNoteRange: 2, ...patch })).to.throw('dedicated');
      expect(() => routes.bind({ ...target, perNoteManagement: true })).to.throw('independent');
      const route = routes.bind({ ...target, perNoteRange: 2 }); quiet = false;
      expect(() => routes.bind({ ...target, perNoteRange: 2, perNoteManagement: true })).to.throw('Stop');
      expect(() => routes.bind({ ...target, perNoteRange: 12 })).to.throw('Stop');
      expect(() => routes.bind(target)).to.throw('Stop');
      expect(routes.resolve(route.outputId, target.laneId).perNoteRange).to.equal(2);
      quiet = true;
      expect(routes.bind({ ...target, perNoteRange: 12, perNoteManagement: true }).perNoteManagement).to.equal(true);
      expect(routes.bind({ ...target, perNoteRange: 12 }).perNoteManagement).to.equal(false);
    } finally { await routes.dispose(); }
  });
});
