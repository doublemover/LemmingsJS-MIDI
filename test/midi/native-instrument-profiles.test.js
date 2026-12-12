import { expect } from 'chai';
import { createCausalNativeMidiSink } from '../../js/app/procgen/workstation/CausalNativeMidiSink.js';
import { createDrumMapBinding, decodeDrumFeatures, resolvePercussionHit, DRUM_PROFILE_ID } from '../../js/midi/native/DrumProfileAdapter.js';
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
