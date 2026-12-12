import { expect } from 'chai';
import { createNativeMidiIngress } from '../../js/midi/native/NativeMidiIngress.js';
import { createDeviceParameterCatalog } from '../../js/midi/native/DeviceParameterCatalog.js';
import { createMidiMessageReportSession } from '../../js/midi/native/MidiMessageReportSession.js';

const rpn = value => [0x42200102, value];
const relative = delta => [0x42400102, delta >>> 0];
const note = [0x42903c00, 0x40000000];
const target = { grant: 12, protocol: 'midi2', group: 2, channel: 0 };
const subscribe = set => callback => { set.add(callback); return () => set.delete(callback); };
function device() {
  const state = { epoch: 4, inputGrant: 11, outputGrant: 12, connectionEpoch: 1, group: 2 };
  const peers = [42, 43].map(muid => ({ muid, version: 2, categories: 16, processFeatures: 1, identity: { model: 'same' } }));
  const protocol = new Set(), requests = [], submissions = [], ordinary = [], input = createNativeMidiIngress();
  input.register({ direction: 'input', grant: 11, session: 1, permissions: 1, groupMask: 12 });
  input.subscribe(event => { if (event.event === 'native-packet') ordinary.push(event); });
  let sequence = 0, holds = 0, execution = 0;
  const packet = (words, gap = 0) => {
    sequence += gap;
    expect(input.acceptColumns({ grant: 11, session: 1, firstSequence: sequence++, words, offsets: [0, words.length],
      sourceTimestampNs: ['100'], arrivalMonoUs: [1], dispatchable: [1] })).to.equal(true);
  };
  const deliver = event => { for (const handle of protocol) handle({ ...state, ...event }); };
  const ci = {
    state: () => ({ ...state }), getPeer: muid => peers.find(peer => peer.muid === muid), subscribe: subscribe(new Set()),
    subscribeProtocol: subscribe(protocol), enqueueObservation: observation => deliver({ kind: 'observation', observation }),
    sendReadControl(muid, request) {
      const [mode, systemTypes, controllerTypes, noteTypes] = request.parameters;
      requests.push(request.parameters);
      const bracket = (subtype, changes, scope) => deliver({ kind: 'ci', message: { sourceMuid: muid, scope: request.deviceScope, subtype,
        systemTypes, controllerTypes, noteTypes, ...changes }, ...scope });
      if (!mode) { bracket(67, fixture.mask); bracket(68); return; }
      return fixture.respond(bracket);
    }
  };
  const routes = {
    input, client: { capabilities: { ciMessageReportCodecVersion: 1 }, now: () => 100, session: 1,
      async sendBatch(row) { submissions.push(row); return { kind: 'driver-submitted', acceptedWords: row.words.length }; },
      async cancelExecution() { return { kind: 'cancelled-execution' }; } },
    holdForObservation() { if (holds) throw new Error('busy'); holds++; return {}; }, releaseObservation() { holds--; },
    subscribe: subscribe(new Set()), isGrantActive: () => true, grantState: () => ({ deviceRevision: 1 }),
    allowsOrdinaryInput: () => !holds, createMessageReportSession: () => report, resolvePropertyChannel: () => target,
    allocateExecutionEpoch: () => ++execution, recordSubmission() {}
  };
  const report = createMidiMessageReportSession({ routes, ci, timeoutMs: 100 });
  const fixture = { ci, state, routes, report, packet, ordinary, requests, submissions,
    read: options => report.read({ peerMuid: 42, quiescent: true, ...options }),
    respond(bracket) { bracket(67); packet(rpn(123)); bracket(68); },
    async catalog(recognize = 'both') {
      const data = [{ title: 'Depth', channel: 1, ctrlType: 'rpn', ctrlIndex: [1, 2], recognize, transmit: 'both', numSigBits: 7 }];
      const properties = { state: () => ({ ciEpoch: 4 }), subscribeObservations: subscribe(new Set()),
        discoverResources: async () => ({ status: 'ok' }), get: async () => ({ status: 'ok', record: { mediaType: 'application/json', revision: 1, data } }) };
      const api = createDeviceParameterCatalog({ routes, ci, properties, peerMuid: 42 });
      const response = await api.load(); expect(response.status, response.reason).to.equal('ok');
      const id = api.state().parameters[0].stableId, baseline = () => api.baseline(id);
      const write = change => api.write(id, { target, expectedRevision: baseline().revision, confirmed: true, ...change });
      return { api, id, baseline, write, read: () => api.readBaseline({ propertyChannel: 1, quiescent: true }) };
    }
  };
  return fixture;
}

describe('native MIDI-CI report isolation', () => {
  it('keeps the advertised subset, re-probes changed masks and isolates compliance notes from ordinary input', async () => {
    const d = device(); d.mask = { controllerTypes: 19 };
    d.respond = bracket => { bracket(67); d.packet([0x42c00000, 0x09000000]); d.packet([0x42e00000, 0x80000000]); d.packet([0x42b00700, 300]); bracket(68); };
    const first = await d.read();
    expect(first.status, first.reason).to.equal('complete');
    expect(first.observation.values.map(row => [row.kind, row.value])).to.deep.equal([['programChange', 9], ['pitchBend', 0x80000000], ['controlChange', 300]]);
    expect(first.observation.missingCategories.controllers).to.equal(44);
    expect((await d.read({ controllers: 0, notes: 1 })).status).to.equal('rejected');
    d.mask = {}; d.respond = bracket => { bracket(67); d.packet(note); bracket(68); };
    const second = await d.read({ controllers: 0, notes: 1, compliance: true });
    expect(second.status, second.reason).to.equal('complete');
    expect(second.observation.values[0]).to.include({ playable: false, baselineUsable: false, kind: 'note-state' });
    expect(d.requests).to.deep.equal([[0, 0, 63, 0], [127, 0, 19, 0], [0, 0, 0, 1], [127, 0, 0, 1]]);
    expect(d.ordinary).to.be.empty; expect(d.submissions).to.be.empty;
    d.packet(note); expect(d.ordinary).to.have.length(1);
  });
  for (const [name, fail] of [
    ['missing end', (d, bracket) => { bracket(67); d.packet(rpn(1)); }],
    ['old epoch', (d, bracket) => bracket(67, {}, { epoch: 3 })],
    ['second identical peer', (d, bracket) => { bracket(67); bracket(68, { sourceMuid: 43 }); }],
    ['interleaved conflicting input', (d, bracket) => { bracket(67); d.packet(rpn(1)); d.packet(rpn(2)); bracket(68); }],
    ['packet sequence gap', (d, bracket) => { bracket(67); d.packet(rpn(5)); d.packet(rpn(6), 1); bracket(68); }],
    ['categories outside request', (d, bracket) => bracket(67, { noteTypes: 1 })],
    ['synchronous send failure', () => { throw new Error('driver unavailable'); }]
  ]) it('rejects ' + name + ' without leaking delayed report data to ordinary input', async () => {
    const d = device(); d.respond = bracket => fail(d, bracket);
    const response = await d.read();
    expect(response.status).to.equal('incomplete'); expect(d.routes.allowsOrdinaryInput()).to.equal(true);
    expect(d.report.store.state().scopes).to.equal(0); d.packet(note); expect(d.ordinary).to.be.empty;
    d.packet([0x43903c00, 0x40000000]); expect(d.ordinary).to.have.length(1);
  });
  it('serializes reads and accepts a matching NAK without blocking ordinary input', async () => {
    const d = device(); d.respond = bracket => bracket(127, { transaction: 66 });
    const first = d.read(); expect((await d.read({ peerMuid: 43 })).status).to.equal('rejected');
    expect((await first).status).to.equal('unsupported'); d.packet(note); expect(d.ordinary).to.have.length(1);
  });
  it('does not cross a connection change between capability probe and actual request', async () => {
    const d = device();
    d.report.subscribe(() => { if (d.report.state().latest?.probe) d.state.connectionEpoch = 2; });
    expect((await d.read()).status).to.equal('stale'); expect(d.requests).to.have.length(1);
  });
});

describe('discovered device controller automation', () => {
  it('records unknown relative gestures as receiver-dependent, preserving cause IDs and signed words', async () => {
    const d = device(), { api, id, write, baseline } = await d.catalog();
    expect(api.canIncrement(id, target)).to.equal(true); api.startAutomationCapture();
    const response = await write({ delta: -1, causeIds: ['actor:1', 'excavate:2'] });
    expect(response.status, response.reason).to.equal('submitted');
    expect([...d.submissions[0].words]).to.deep.equal(relative(-1)); expect(baseline()).to.include({ known: false, pending: false });
    api.stopAutomationCapture(); expect(() => api.automation()).to.throw();
    const [record] = api.automation({ includeBaselineDependent: true }).records;
    expect(record.gesture.causeIds).to.deep.equal(['actor:1', 'excavate:2']);
    expect((await api.replayMutation(record, { target, confirmed: true })).status).to.equal('rejected');
    expect(d.submissions).to.have.length(1);
  });
  it('uses an isolated report to authorize absolute lowering and invalidates on input loss', async () => {
    const d = device(), { api, id, write, baseline, read } = await d.catalog('absolute');
    expect(api.canIncrement(id, target)).to.equal(false); expect((await write({ delta: 1 })).status).to.equal('rejected');
    const response = await read(); expect(response.status, response.reason).to.equal('complete');
    expect(baseline()).to.include({ known: true, value: 123 }); expect(api.canIncrement(id, target)).to.equal(true);
    const result = await write({ delta: 1 }); expect(result.status, result.reason).to.equal('submitted');
    expect(d.submissions[0].words[0]).to.equal(rpn(0)[0]); expect(baseline().rawAccumulator).to.equal(124);
    d.routes.input.markLoss({ grant: 11, session: 1 }); expect(api.canIncrement(id, target)).to.equal(false);
    expect((await write({ delta: 1 })).status).to.equal('rejected');
  });
  it('captures incoming encoder reversals and replays the resolved automation twice without drift', async () => {
    const d = device(), { api, baseline } = await d.catalog();
    api.startAutomationCapture(); d.packet(rpn(0xfffffffd)); d.packet(relative(10)); d.packet(relative(-10)); api.stopAutomationCapture();
    const records = api.automation().records;
    expect(records.map(row => row.replay.rawValue)).to.deep.equal([0xfffffffd, 0xffffffff, 0xfffffff5]);
    expect(baseline().value).to.equal(0xfffffff5);
    for (let pass = 0; pass < 2; pass++) {
      for (const record of records) {
        const response = await api.replayMutation(record, { target, confirmed: true });
        expect(response.status, response.reason).to.equal('submitted');
      }
    }
    expect(d.submissions.map(row => row.words).slice(0, 3)).to.deep.equal(d.submissions.map(row => row.words).slice(3));
    expect(d.submissions.every(row => row.words[0] === rpn(0)[0])).to.equal(true);
  });
  it('never overwrites an edit or a newer incoming value while committing a delayed baseline', async () => {
    const d = device(), { read, baseline, api } = await d.catalog('absolute');
    d.respond = bracket => { bracket(67); d.packet(rpn(123)); bracket(68); d.packet(rpn(234)); };
    await read(); expect(baseline().value).to.equal(234);
    d.respond = bracket => { bracket(67); d.packet(rpn(345)); d.report.store.markLocalEdit('1:11:4:1:42:2:0:registeredController:130', 456); bracket(68); };
    expect((await read()).observation.baselineUsable).to.equal(false);
    expect(baseline().value).to.equal(234);
    d.respond = bracket => { bracket(67); d.packet(rpn(567)); bracket(68); void api.load(); };
    expect((await read()).status).to.equal('stale');
  });
  it('never commits a partial or uncertain controller prefix to replay and releases failed observations', async () => {
    const d = device(), { api, write, baseline } = await d.catalog();
    try {
      api.startAutomationCapture();
      for (const receipt of [{ kind: 'driver-submitted', acceptedWords: 1 }, { kind: 'partial', acceptedWords: 1, failedPacketUnconfirmed: true }]) {
        d.routes.client.sendBatch = async () => {
          if (receipt.kind === 'partial') throw Object.assign(new Error('Lost driver acknowledgement'), { receipt });
          return receipt;
        };
        const result = await write({ delta: 2 });
        expect(result).to.include({ status: 'incomplete', receipt });
        expect(result.controllerMutation).to.include({ accepted: false, replay: null });
        expect(baseline().pending).to.equal(false);
      }
      const release = d.routes.releaseObservation;
      d.routes.releaseObservation = hold => { release(hold); throw new Error('Lost registration'); };
      expect((await write({ delta: 1 })).status).to.equal('incomplete');
      expect(api.state().writing).to.equal(false);
    } finally { await api.dispose(); }
  });
  it('clears pending state when allocation or submission accounting fails', async () => {
    const d = device(), { write, baseline } = await d.catalog();
    const allocate = d.routes.allocateExecutionEpoch, denied = () => { throw new Error('no capacity'); };
    d.routes.allocateExecutionEpoch = denied;
    expect((await write({ delta: 1 })).status).to.equal('rejected'); expect(baseline().pending).to.equal(false);
    d.routes.allocateExecutionEpoch = allocate; d.routes.recordSubmission = denied;
    expect((await write({ delta: 2 })).status).to.equal('incomplete'); expect(baseline().pending).to.equal(false);
    expect(d.routes.allowsOrdinaryInput()).to.equal(true);
  });
});
