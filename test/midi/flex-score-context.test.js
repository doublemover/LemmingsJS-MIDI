import { createCausalNativeMidiSink } from '../../js/app/procgen/workstation/CausalNativeMidiSink.js';
import { expect } from 'chai';
import { createScoreContextEvents, lowerScoreContextEvent, validateScoreContextPolicy } from '../../js/midi/content/ScoreContext.js';
import { encodeFlexScoreValue, encodeFlexText, flexScoreToMidi1 } from '../../js/midi/protocol/UmpFlexData.js';
import { decodeUmpPacket } from '../../js/midi/protocol/UmpPacketCodec.js';
import { createUmpPayloadCollector } from '../../js/midi/protocol/UmpPayloadCollector.js';
import { createNativeMidiRoutes } from '../../js/midi/native/NativeMidiRoutes.js';
import { createMidiEndpointRegistry } from '../../js/midi/native/MidiEndpointRegistry.js';

const group = { address: 'group', group: 1 }, channel = { address: 'channel', channel: 5, group: 1 };
const name = '12345678901🎵成長 and release';
const key = { accidentals: -3, tonic: 4 }, chord = { tonic: 3, accidental: -1, type: 13,
  alterations: [{ type: 1, degree: 9 }, { type: 2, degree: 11 }, { type: 3, degree: 13 }], bass: { tonic: 5, accidental: 1 } };
const context = { worldId: 'scene', generation: 5, laneId: 'lane', scoreTime: { beat: 1.125, epoch: 'take' }, bpm: 120, meter: { beats: 7, unit: 8 }, sourceId: 'phrase' };
const setup = () => {
  const client = { session: 3, state: 'connected', capabilities: {}, now: () => 100, subscribe: () => () => {}, disconnect() {} };
  const routes = createNativeMidiRoutes({ client }), events = [];
  const grant = { direction: 'input', session: 3, grant: 7, groupMask: 3, permissions: 8 };
  const input = routes.input;
  input.register(grant); input.subscribe(event => events.push(event));
  let sequence = 0;
  const push = (words, dispatchable = 1) => input.acceptColumns({ session: 3, grant: 7, firstSequence: sequence++, words, offsets: [0, words.length],
    dispatchable: [dispatchable], sourceTimestampNs: ['0'], arrivalMonoUs: [sequence] });
  const received = (group = 1) => routes.receivedScoreContext({ grant: 7, group });
  return { routes, events, input, grant, push, received };
};

describe('physical score Flex context', () => {
  it('encodes explicit group timing and channel harmony in source order, distinct from inferred labels', () => {
    const policy = validateScoreContextPolicy({ enabled: true, address: 'channel', title: name, annotation: 'lift', key, chord });
    const events = createScoreContextEvents(policy, context);
    expect(events.map(event => event.kind)).to.deep.equal(['tempo','meter','key','chord','text','text']);
    expect(events.map(event => event.sourceOrder)).to.deep.equal([0,1,2,3,4,5]);
    expect(events.every(event => event.effectiveScoreTime.beat === 1.125 && !event.inferred)).to.equal(true);
    const words = events.flatMap(event => lowerScoreContextEvent(event, channel));
    expect(words.slice(0, 4)).to.deep.equal([[0xd1100000, 50000000, 0, 0], [0xd1100001, 0x07030800, 0, 0],
      [0xd1050005, 0xd4000000, 0, 0], [0xd1050006, 0xf30d192b, 0x3d000000, 0x15000000]]);
    expect(encodeFlexScoreValue('key', key, group)).to.deep.equal([0xd1100005, 0xd4000000, 0, 0]);
    expect(decodeUmpPacket(words[3]).scoreContext.value).to.deep.equal(policy.chord);
    expect(() => lowerScoreContextEvent({ ...events[2], inferred: true }, channel)).to.throw('authored');
    expect(() => createScoreContextEvents(policy, { ...context, scoreTime: { beat: 1, epoch: '' } })).to.throw('coordinates');
    expect(createScoreContextEvents({ ...policy, enabled: false }, context)).to.deep.equal([]);
  });
  it('rejects inconsistent meter, tempo, absent bass and unsafe or unbounded text before encoding', () => {
    for (const [kind, value] of [['tempo',{ bpm: 120, tenNanosecondsPerQuarter: 1 }], ['tempo',{ bpm: 0 }], ['meter',{ numerator: 7, denominator: 7 }],
      ['meter',{ numerator: 7, denominator: 8, denominatorExponent: 2 }], ['chord',{ ...chord, bass: { tonic: 0, accidental: -8, type: 4 } }]])
      expect(() => encodeFlexScoreValue(kind, value, group)).to.throw(RangeError);
    for (const value of ['a\0b', '\ud800', '🎵'.repeat(97)]) expect(() => encodeFlexText(value, group)).to.throw(RangeError);
    expect(encodeFlexText('🎵'.repeat(96), group)).to.have.length(32);
    expect(flexScoreToMidi1('tempo', { bpm: 120 }).bytes).to.deep.equal([255,81,3,7,161,32]);
    expect(flexScoreToMidi1('meter', { numerator: 7, denominator: 8 }).bytes).to.deep.equal([255,88,4,7,3,24,8]);
    expect(flexScoreToMidi1('tempo', { bpm: 3 }).loss).to.equal('SMF-tempo-range');
    for (const [kind, value] of [['key', key], ['chord', chord]]) expect(flexScoreToMidi1(kind, value).supported).to.equal(false);
    expect(flexScoreToMidi1('text', { text: name }).loss).to.include('Flex-address');
  });
  it('reassembles Unicode across a split code point and clears interrupted text without leaking the old prefix', () => {
    const packets = encodeFlexText(name, channel, { bank: 1, status: 2 }), collector = createUmpPayloadCollector();
    expect(packets.map(words => words[0])).to.deep.equal([0xd1450102, 0xd1850102, 0xd1c50102]);
    expect(packets[0][3] & 255).to.equal(0xf0);
    const accept = words => collector.accept(decodeUmpPacket(words));
    expect(accept(packets[0])).to.include({ status: 'partial', messageStatus: 2 });
    expect(() => accept(packets[0])).to.throw('sequence');
    expect(() => accept(packets[2])).to.throw('sequence');
    expect(packets.map(accept).at(-1)).to.include({ status: 'complete', messageStatus: 2, text: name });
    expect(collector.diagnostics().retainedBytes).to.equal(0);
  });
  it('admits complete metadata only, scopes invalidation to the retired groups and forgets it on loss', async () => {
    const { input, received, push, routes } = setup();
    try {
      const packets = encodeFlexText(name, channel, { bank: 1, status: 2 });
      push(packets[0]); push(packets[1]); expect(received()).to.be.empty;
      push(packets[2]);
      const record = received()[0];
      expect(record).to.include({ channel: 5, origin: 'received-device-metadata-read-only', session: 3, ingressEpoch: 1 });
      expect(record.value).to.deep.equal({ bank: 1, status: 2, text: name });
      expect(Object.isFrozen(record.value)).to.equal(true);
      push([0xd0100000,50000000,0,0], 0); expect(received(0)).to.be.empty;
      push([0xd0100000,50000000,0,0]); expect(received(0)).to.have.length(1);
      input.updateGroups(7, 1); expect(received()).to.be.empty; expect(received(0)).to.have.length(1);
      input.updateGroups(7, 3, { revalidated: true }); expect(received()).to.be.empty;
      input.markLoss({ grant: 7, session: 3 }); expect(received(0)).to.be.empty;
      push(packets[2]); expect(received()).to.be.empty;
      packets.forEach(words => push(words)); expect(received()[0].ingressEpoch).to.be.greaterThan(1);
      input.revoke(7); expect(received()).to.be.empty;
    } finally { await routes.dispose(); }
  });
  it('delivers endpoint names through the Stream collector without publishing private identifiers', async () => {
    const { input, grant, push, routes } = setup();
    const registry = createMidiEndpointRegistry({ routes: { input, client: routes.client, isGrantActive: () => true,
      state: () => ({ connectionEpoch: 3, grants: [grant, { ...grant, direction: 'output', grant: 8 }] }) }, inputGrant: 7, outputGrant: 8 });
    try {
      push([0xf0035069, 0x616e6f00, 0, 0]); push([0xf0044142, 0, 0, 0]);
      expect(registry.state()).to.include({ endpointName: 'Piano', productInstanceId: 'observed-private-identifier-not-exported' });
    } finally { await registry.dispose(); await routes.dispose(); }
  });
});

describe('causal output with authored score context', () => {
  for (const protocol of ['midi2', 'midi1-in-ump']) it('preserves exact onset targets on ' + protocol + ' and records context delivery or loss', async () => {
    const sent = [], captured = [], route = { outputId: 'device', grant: 9, group: 1, channel: 5, protocol, connectionEpoch: 3, routeRevision: 1 };
    const policy = validateScoreContextPolicy({ enabled: true, address: 'channel', title: name, annotation: '', key, chord });
    const lanes = [{ id: 'lane', outputId: route.outputId, scoreContext: policy }];
    const routes = { enabled: () => true, input: { subscribe: () => () => {} }, registerPerformanceOwner: () => () => {},
      resolve: () => route, allocateExecutionEpoch: () => 1, allowsPerformance: () => true, recordSubmission: row => captured.push(row),
      client: { session: 3, now: () => 0, clockStatus: () => ({ status: 'synchronized' }), cancelExecution: async () => ({ kind: 'cancelled-execution' }),
        sendBatch: async request => { sent.push(request); return { kind: 'driver-submitted', acceptedWords: request.words.length }; } } };
    const sink = createCausalNativeMidiSink({ routes, getLanes: () => lanes, now: () => 0 });
    const { backend, toTargetFrame } = sink.sinks[0], { execution } = backend.registerExecution({ executionEpoch: 'live', generation: 5 });
    const observe = (score, batchId, meter = context.meter) => sink.observe(score, { ...context, batchId, scoreContext: { meter }, executionEpoch: 'live' });
    try {
      const outcomes = [];
      for (const [index, beat] of [0, 0.019, 0.337].entries()) {
        const scoreTime = { epoch: 'take', beat, simTick: index };
        observe(scoreTime, index);
        outcomes.push(backend.begin({ ...context, scoreTime, intentId: 'event-' + index, voiceId: 'voice-' + index, onsetId: 'start-' + index,
          batchId: index, kind: 'begin', route: 'local', velocity01: 1, pitch: { cents: 6000 + 100 * index } }, toTargetFrame(scoreTime), execution));
      }
      await new Promise(resolve => setImmediate(resolve));
      expect(sent.map(row => row.targetTimeMs)).to.deep.equal([24, 33.5, 192.5]);
      expect(outcomes.every(outcome => outcome.status === 'degraded')).to.equal(true);
      if (protocol === 'midi2') {
        expect(Array.from(sent[0].words.slice(0, 8))).to.deep.equal([0xd1100000,50000000,0,0,0xd1100001,0x07030800,0,0]);
        expect(sent[0].words.at(-2)).to.equal(0x41953c00);
        expect(sent.slice(1).map(row => row.words.length)).to.deep.equal([2, 2]);
        expect(captured[0].provenance.scoreContextEvents.map(row => row.kind)).to.deep.equal(['tempo','meter','key','chord','text']);
        observe({ epoch: 'take', beat: .45 }, 4, { beats: 9, unit: 8 });
        await new Promise(resolve => setImmediate(resolve));
        expect(Array.from(sent[3].words)).to.deep.equal([0xd1100000,50000000,0,0,0xd1100001,0x09030800,0,0]);
        expect(() => observe({ epoch: 'take', beat: .5 }, 5, { beats: 9, unit: 7 })).not.to.throw();
        expect(sink.diagnostics().latestContext.status).to.equal('unsupported');
      } else {
        expect(sent.map(row => Array.from(row.words))).to.deep.equal([[0x21953c7f],[0x21953d7f],[0x21953e7f]]);
        expect(outcomes[0].losses.map(row => row.kind)).to.include('score-context-unrepresentable');
      }
    } finally { await sink.dispose().completion; }
  });
});
