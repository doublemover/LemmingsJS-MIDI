import { expect } from 'chai';
import { decodeUmpPacket } from '../../js/midi/protocol/UmpPacketCodec.js';
import { createUmpPayloadCollector } from '../../js/midi/protocol/UmpPayloadCollector.js';
import { createNativeMidiIngress } from '../../js/midi/native/NativeMidiIngress.js';
import { createNativeDataTransfer, data128Packets } from '../../js/midi/native/NativeDataTransfer.js';

const ramp = (length, start = 0) => Uint8Array.from({ length }, (_, index) => (start + index) & 255);
const parts = (data, group = 0, id = 3, kind = 'mixed-data-set') => Array.from(data128Packets({
  kind, data, group, id, manufacturerId: 125, deviceId: 1, subId1: 1, subId2: 1
}), value => decodeUmpPacket(value.words));
const header = (index, chunks = 2, bytes = 19, device = 1) => decodeUmpPacket([0x50830000 | bytes, chunks << 16 | index, 0x007d0000 | device, 0x00010001]);
const payload = decodeUmpPacket([0x5093ff00, 0, 0, 0]);
const registered = (permissions = 1) => {
  let now = 0, sequence = 0, session = 1;
  const ingress = createNativeMidiIngress({ now: () => now }), events = [];
  const open = () => ingress.register({ direction: 'input', session, grant: 7, groupMask: 3, permissions,
    endpointMetadata: { functionBlocks: [{ active: true, direction: 2, firstGroup: 0, groupCount: 2, maximumSysex8Streams: 2 }] } });
  open(); ingress.subscribe(event => events.push(event));
  const send = (packet, epoch = session) => ingress.acceptColumns({ grant: 7, session: epoch, firstSequence: sequence++, words: packet.words,
    offsets: [0, 4], dispatchable: [1], sourceTimestampNs: ['1'], arrivalMonoUs: [now] });
  return { ingress, events, send, received: () => events.filter(event => event.event === 'native-payload'),
    advance(ms) { now += ms; }, expire() { now += 5001; ingress.poll(); }, reconnect() { ingress.revoke(7); session++; open(); } };
};

describe('native Data128 payload ownership', () => {
  it('matches independent header/payload words, separating identical IDs across groups and all sixteen slots', () => {
    const control = parts(Uint8Array.of(255));
    expect(control[0].words).to.deep.equal([0x50830013, 0x00010001, 0x007d0001, 0x00010001]);
    expect(control[1].words).to.deep.equal([0x5093ff00, 0, 0, 0]);
    const collector = createUmpPayloadCollector(), tasks = [];
    for (let group = 0; group < 2; group++) for (let id = 0; id < 16; id++) {
      const data = ramp(23, group * 128 + id), [start, ...body] = parts(data, group, id);
      collector.accept(start); tasks.push({ body, group, id, data });
    }
    expect(collector.diagnostics()).to.include({ streams: 32, retainedBytes: 736 });
    for (const { body, group, id, data } of tasks.reverse()) {
      const result = body.map(collector.accept).at(-1);
      expect(result).to.include({ status: 'complete', kind: 'mixed-data-set', group, dataSetId: id });
      expect(result.payload).to.deep.equal(data);
    }
    expect(collector.diagnostics().retainedBytes).to.equal(0);
  });
  it('preserves a full chunk boundary, exact high bytes and a header-only empty data set', () => {
    const collector = createUmpPayloadCollector(), data = ramp(65536, 128);
    const wire = parts(data);
    expect(wire[0]).to.include({ validBytes: 65520, chunks: 2, chunkIndex: 1 });
    expect(wire[4095].chunkIndex).to.equal(2);
    let result; for (const packet of wire) result = collector.accept(packet);
    expect(Buffer.compare(result.payload, data)).to.equal(0);
    expect(collector.accept(parts(new Uint8Array())[0]).payload.length).to.equal(0);
  });
  it('rejects malformed lengths, padding, identity changes, omitted chunks and starts with no retained bytes', () => {
    for (const invalid of [[header(1, 1, 15)], [header(1, 1, 17)], [header(1, 1, 34)], [header(3)],
      [header(1), header(2)], [header(1), payload, header(2, 2, 19, 9)], [header(1), payload, header(2, 3)],
      [header(1), decodeUmpPacket([0x5093ffff, 0, 0, 0])], [header(1), header(1)]]) {
      const collector = createUmpPayloadCollector();
      expect(() => invalid.forEach(collector.accept)).to.throw();
      expect(collector.diagnostics()).to.include({ streams: 0, retainedBytes: 0 });
    }
    const owner = createUmpPayloadCollector({ maximumTotalBytes: 20 });
    owner.accept(parts(ramp(16))[0]);
    expect(() => owner.accept(parts(ramp(6), 1)[0])).to.throw('capacity');
    expect(owner.diagnostics().retainedBytes).to.equal(16);
    expect(owner.accept(header(0)).status).to.equal('aborted'); expect(() => owner.accept(payload)).to.throw();
    expect(owner.diagnostics().retainedBytes).to.equal(0);
  });
  it('collects only permitted group-scoped input, rejecting continuations after timeout, cancellation or reconnect', () => {
    const denied = registered(0); expect(denied.send(header(1))).to.equal(false);
    const d = registered(), stream = parts(ramp(30));
    d.send(stream[0]); d.send(stream[1]); d.expire();
    expect(d.ingress.state().lastTransfer.status).to.equal('failed');
    d.send(stream[0]); expect(d.ingress.cancelTransfer(7, d.ingress.state().lastTransfer)).to.equal(true);
    d.send(stream[1]); expect(d.received()).to.be.empty;
    d.send(stream[0]); d.reconnect(); expect(d.send(stream[1], 1)).to.equal(false);
    d.send(stream[2]); expect(d.received()).to.be.empty;
    for (const part of stream) d.send(part);
    expect(d.received()).to.have.length(1);
    expect(d.received()[0]).to.include({ session: 2, playable: false });
    expect(d.received()[0].message.payload).to.deep.equal([...ramp(30)]);
  });
  for (const kind of ['sysex8', 'mixed-data-set']) {
    it('expires one ' + kind + ' ID without resetting a newer neighbor, including on receive', () => {
      for (const sweep of [true, false]) {
        const d = registered(), old = parts(ramp(30), 0, 2, kind), live = parts(ramp(30, 73), 1, 2, kind);
        d.send(old[0]); d.advance(3000); d.send(live[0]);
        expect(d.ingress.activeTransfers()).to.have.length(2);
        d.advance(2001); if (sweep) d.ingress.poll();
        for (const packet of live.slice(1)) d.send(packet);
        expect(d.ingress.activeTransfers()).to.be.empty;
        expect(d.ingress.state().losses).to.equal(0);
        expect(d.received()).to.have.length(1); expect(d.received()[0].message.payload).to.deep.equal([...ramp(30, 73)]);
        expect(d.events.filter(event => event.transfer?.reason === 'multipart-input-timeout').map(event => event.transfer.group)).to.deep.equal([0]);
      }
    });
    it('binds ' + kind + ' cancellation to the observed transfer even after immediate ID reuse', () => {
      const d = registered(), wire = parts(ramp(30), 0, 2, kind);
      d.send(wire[0]); const old = d.ingress.state().lastTransfer;
      d.send(wire[1]);
      expect(d.ingress.cancelTransfer(7, structuredClone(old))).to.equal(true);
      d.send(wire[0]); expect(d.ingress.cancelTransfer(7, old)).to.equal(false);
      for (const packet of wire.slice(1)) d.send(packet);
      expect(d.received()).to.have.length(1); expect(d.ingress.activeTransfers()).to.be.empty;
    });
  }

  it('enforces negotiated simultaneous SysEx8 capacity without aborting neighbors', () => {
    const d = registered(), wires = [0, 1].flatMap(group => [5, 9].map(id => parts(ramp(256, group * 16 + id), group, id, 'sysex8')));
    for (const wire of wires) d.send(wire[0]);
    d.send(parts(ramp(20), 0, 10, 'sysex8')[0]);
    expect(d.ingress.state().lastTransfer).to.include({ status: 'failed', streamId: 10 });
    for (let i = 1; i < wires[0].length; i++) for (const wire of wires) d.send(wire[i]);
    expect(d.received()).to.have.length(4);
    for (const { message, playable } of d.received()) {
      expect(playable).to.equal(false); expect(message.payload).to.deep.equal([...ramp(256, message.group * 16 + message.streamId)]);
    }
    d.send(wires[0][0]); d.send(wires[0][0]); d.send(wires[0].at(-1));
    expect(d.received()).to.have.length(4);
  });
});

describe('explicit virtual Data128 transmission', () => {
  const fixture = ({ fault = -1, onChange, throwAt = -1 } = {}) => {
    const owner = { virtual: true, direction: 'output', permissions: 1, wireFormat: 'ump', groupMask: 1, connectionEpoch: 4 };
    let submitting = 0, callbacks = 0, retired = 0;
    const packets = [], receipts = [], states = [];
    const routes = { grantState: id => id === 1 ? owner : null, isGrantActive: id => id === 1,
      prepareOutput: async () => {}, recordSubmission: row => receipts.push(row), allocateExecutionEpoch: () => 2,
      client: { session: 4, now: () => 0, async sendBatch(row) {
        if (submitting++) throw new Error('Concurrent packet admission');
        packets.push(row);
        await Promise.resolve(); submitting--;
        if (packets.length === throwAt) throw new Error('Driver failed after submission');
        const accepted = packets.length !== fault;
        return { kind: accepted ? 'driver-submitted' : 'partial', acceptedWords: accepted ? 4 : 0,
          session: 4, grant: row.grant, execution: row.execution };
      }, async cancelExecution() { retired++; return { kind: 'cancelled-execution' }; } }
    };
    const sender = createNativeDataTransfer({ routes, yieldControl: async () => { callbacks++; }, onChange: state => { states.push(state); onChange?.(state); } });
    return { owner, sender, packets, receipts, states, counts: () => ({ callbacks, retired }) };
  };
  for (const kind of ['sysex8', 'mixed-data-set']) it('sends only the confirmed virtual ' + kind + ' ramp, one control packet per turn', async () => {
    const d = fixture(), request = { grant: 1, group: 0, kind, confirmed: true };
    for (const patch of [{ confirmed: false }, { group: 1 }, { kind: 'unknown' }, { grant: 9 }]) expect(() => d.sender.start({ ...request, ...patch })).to.throw();
    d.owner.virtual = false; expect(() => d.sender.start(request)).to.throw(); d.owner.virtual = true;
    const pending = d.sender.start(request); expect(() => d.sender.start(request)).to.throw();
    const result = await pending; expect(result).to.include({ status: 'submitted', confirmedBytes: null, submittedBytes: kind === 'sysex8' ? 258 : 256 });
    expect(d.counts()).to.deep.equal({ callbacks: d.packets.length, retired: 1 });
    expect(d.receipts).to.have.length(d.packets.length);
    const loop = registered();
    for (const row of d.packets) {
      expect(row.priority).to.equal(2); expect(row.words).to.have.length(4); loop.send(decodeUmpPacket(row.words));
    }
    expect(loop.received()[0].message.payload.slice(-256)).to.deep.equal([...ramp(256)]);
  });
  it('retains the failed prefix and reports the correct source if a listener immediately starts another transfer', async () => {
    const request = { grant: 1, group: 0, confirmed: true };
    let retry;
    const d = fixture({ throwAt: 3, onChange(state) {
      if (state.status === 'failed' && !retry) retry = d.sender.start({ ...request, kind: 'sysex8' });
    } });
    const result = await d.sender.start({ ...request, kind: 'mixed-data-set' });
    expect(result).to.include({ kind: 'mixed-data-set', status: 'failed', submittedBytes: 14, confirmedBytes: null });
    expect(d.receipts[2].receipt).to.include({ failedPacketUnconfirmed: true, submissionExtent: 'unobserved-batch' });
    expect(await retry).to.include({ kind: 'sysex8', status: 'submitted', submittedBytes: 258 });
    expect(d.counts().retired).to.equal(2);
    await d.sender.dispose();
  });
  it('stops before submitting queued work after cancel and never replays a failed prefix', async () => {
    const d = fixture({ fault: 3 }), request = { grant: 1, group: 0, kind: 'mixed-data-set', confirmed: true };
    const pending = d.sender.start(request); d.sender.cancel();
    expect((await pending).status).to.equal('cancelled'); expect(d.packets).to.be.empty;
    expect(await d.sender.start(request)).to.include({ status: 'failed', submittedBytes: 14, confirmedBytes: null });
    expect(d.packets).to.have.length(3); expect(d.counts().retired).to.equal(1);
    await d.sender.dispose(); expect(() => d.sender.start(request)).to.throw();
  });
});
