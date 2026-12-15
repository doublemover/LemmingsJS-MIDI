import { sealMidiProjectSnapshot } from '../js/midi/project/MidiProjectSnapshot.js';
import { sanitizeProcgenStep } from '../js/app/procgen/workstation/ProcgenWorkstationProject.js';
import { expect } from 'chai';
import { encodeBackgroundSnapshotPages, inspectBackgroundSnapshot, createBackgroundSnapshotReceiver, backgroundSnapshotTransfers, BACKGROUND_SNAPSHOT_PACKET_BYTES, BACKGROUND_SNAPSHOT_PACKET_OPERATIONS } from '../js/app/resources/BackgroundSnapshotPages.js';
import { canonicalDataText } from '../js/core/CanonicalData.js';
const limits = { maxBytes: 1048576, maxNodes: 100000, estimatedPeakBytes: 16 * 1048576 };
const roundTrip = async (value, extra = {}) => {
  const receiver = createBackgroundSnapshotReceiver({ ...limits, ...extra.receiverOptions }), packets = []; let sequence = 0;
  for await (const packet of encodeBackgroundSnapshotPages(value, { ...limits, yieldTask: async () => {}, ...extra })) {
    packets.push({ bytes: packet.bytes, operations: packet.operations.length }); sequence = packet.sequence;
    const transferred = structuredClone(packet, { transfer: backgroundSnapshotTransfers(packet) }); receiver.push(transferred);
  }
  return { value: receiver.finish(sequence), packets };
};
describe('bounded owned background snapshot pages', () => {
  it('measures a JSON projection cooperatively with a conservative canonical and retained representation bound', async () => {
    const input = { strings: ['\ud800', '世界', '\n"', '💾'], values: Array.from({ length: 3000 }, (_, index) => ({ index, value: -0 })) };
    let yields = 0; const measured = await inspectBackgroundSnapshot(input, { ...limits, yieldTask: async () => { yields++; } });
    const canonical = canonicalDataText(input, limits), receiver = createBackgroundSnapshotReceiver(limits); let receipt;
    for await (const packet of encodeBackgroundSnapshotPages(input, { ...limits, yieldTask: async () => {} })) receipt = receiver.push(packet);
    expect(measured.canonicalMaxBytes).to.be.at.least(canonical.bytes.length); expect(measured.nodes).to.equal(canonical.nodes);
    expect(measured.retainedEstimateBytes).to.equal(receipt.retainedEstimateBytes); expect(yields).to.be.greaterThan(1); receiver.dispose();
  });
  it('packs 1,024 immutable pattern cursors without losing signed zero, order, Unicode or admission costs', async () => {
    const cursors = Object.fromEntries(Array.from({ length: 1024 }, (_, i) => ['lane-' + i, Object.freeze({
      slot: i % 4, launchSerial: -1, origin: -0, lastStep: i, events: i, attempts: i,
      observed: Object.freeze({ action: 'walk', terrain: '石' }), cc: Object.freeze({})
    })]));
    const options = { ...limits, recoverySteps: true, now: () => 0, yieldTask: async () => {} };
    const input = { cursors, edited: Object.freeze({ ...cursors['lane-1'], cc: Object.freeze({ volume: 5 }) }) };
    const normal = await inspectBackgroundSnapshot(input, { ...options, recoverySteps: false });
    expect(await inspectBackgroundSnapshot(input, options)).to.deep.equal(normal);
    const pages = [], receiver = createBackgroundSnapshotReceiver(options);
    for await (const page of encodeBackgroundSnapshotPages(input, options)) { pages.push(page); receiver.push(structuredClone(page)); }
    const result = receiver.finish(pages.length);
    expect(result).to.deep.equal(input);
    expect(Object.is(result.cursors['lane-5'].origin, -0)).to.equal(true);
    expect(receiver.diagnostics().retainedEstimateBytes).to.equal(normal.retainedEstimateBytes);
    const rows = pages.flatMap(page => page.operations).filter(([kind]) => kind === 'recovery-cursor');
    expect(rows).to.have.length(1024); expect(pages.length).to.be.lessThan(16);
    for (const change of [{ recoverySteps: false }, { maxNodes: normal.nodes - 1 }, { estimatedPeakBytes: normal.retainedEstimateBytes - 1 }]) {
      const refused = createBackgroundSnapshotReceiver({ ...options, ...change });
      expect(() => pages.forEach(page => refused.push(page))).to.throw();
    }
    rows[0][1][3] = Infinity;
    expect(() => createBackgroundSnapshotReceiver(options).push(pages[0])).to.throw('cursor');
  });
  it('bounds recovery field runs while preserving scalar identity, order and expanded admission', async () => {
    const fields = Object.fromEntries(Array.from({ length: 65 }, (_, i) => ['k' + i, i]));
    const input = { ...fields, rest: null, gain: -0, muted: false, note: undefined, nested: { x: 'Δ' },
      empty: {}, tail: 'x'.repeat(4096), ['y'.repeat(4096)]: 'z'.repeat(4096), last: true };
    const standard = await inspectBackgroundSnapshot(input, limits);
    const opts = { ...limits, recoverySteps: true };
    const packed = await inspectBackgroundSnapshot(input, opts);
    expect(packed).to.deep.equal(standard);
    const packets = [];
    for await (const packet of encodeBackgroundSnapshotPages(input, { ...opts, now: () => 0 })) packets.push(packet);
    const runs = packets.flatMap(p => p.operations).filter(([type]) => type === 'recovery-fields');
    expect(runs.length).to.be.within(4, 7);
    expect(runs.every(([, pairs]) => pairs.length <= 64)).to.equal(true);
    const receiver = createBackgroundSnapshotReceiver(opts);
    for (const packet of packets) receiver.push(structuredClone(packet));
    const restored = receiver.finish(packets.length);
    expect(restored).to.deep.equal(input); expect(Object.keys(restored)).to.deep.equal(Object.keys(input));
    expect(Object.is(restored.gain, -0)).to.equal(true);
    for (const options of [limits, { ...opts, maxNodes: packed.nodes - 1 }, { ...opts, estimatedPeakBytes: packed.retainedEstimateBytes - 1 }]) {
      const refused = createBackgroundSnapshotReceiver(options);
      expect(() => packets.forEach(packet => refused.push(packet))).to.throw();
    }
    for (const corrupt of [pairs => { pairs[2] = pairs[0]; }, pairs => { pairs[0] = '__proto__'; },
      pairs => { pairs[1] = {}; }, pairs => pairs.pop(), pairs => pairs.push('extra', 1)]) {
      const bad = structuredClone(packets[0]);
      corrupt(bad.operations.find(([kind]) => kind === 'recovery-fields')[1]);
      expect(() => createBackgroundSnapshotReceiver(opts).push(bad)).to.throw();
    }
  });
  it('charges expanded step blocks and reconstructs independent values without changing the persisted format',async()=>{
    const input=sealMidiProjectSnapshot(Array.from({length:64},(_,i)=>sanitizeProcgenStep({
      degree:i%3,chord:i%2?null:{degrees:[0,2,4]},probability:.45
    })));
    const standard=await inspectBackgroundSnapshot(input,limits), compact=await inspectBackgroundSnapshot(input,{...limits,recoverySteps:true});
    expect(compact.retainedEstimateBytes).to.equal(standard.retainedEstimateBytes);
    expect(compact.nodes).to.equal(standard.nodes);
    expect(compact.canonicalMaxBytes).to.equal(JSON.stringify(input).length);
    const packets=[];
    for await (const packet of encodeBackgroundSnapshotPages(input,{...limits,recoverySteps:true})) packets.push(packet);
    expect(packets).to.have.length(1); expect(packets[0].operations[0][0]).to.equal('recovery-steps');
    expect(()=>createBackgroundSnapshotReceiver(limits).push(packets[0])).to.throw();
    expect(()=>createBackgroundSnapshotReceiver({...limits,recoverySteps:true,maxNodes:compact.nodes-1}).push(packets[0])).to.throw();
    const receiver=createBackgroundSnapshotReceiver({...limits,recoverySteps:true});
    expect(receiver.push(packets[0]).retainedEstimateBytes).to.equal(standard.retainedEstimateBytes);
    const output=receiver.finish(1);
    expect(output).to.deep.equal(input); output[0].chord.degrees[0]=9;
    expect(output[6].chord.degrees[0]).to.equal(0);
    const custom=structuredClone(input); custom[3].condition={kind:'bar',value:'special'};
    sealMidiProjectSnapshot(custom);
    const fallback=await roundTrip(custom,{recoverySteps:true,receiverOptions:{recoverySteps:true}});
    expect(fallback.value).to.deep.equal(custom);
  });
  it('packs scalar fields within the same byte, depth, key and node limits', async () => {
    const input = { index:0, signed:-0, value:1.25, enabled:false, nullable:null, absent:undefined, text:'short', units:['px',''] };
    const result = await roundTrip(input,{now:()=>0});
    expect(result.value).to.deep.equal(input);
    expect(Object.hasOwn(result.value,'absent')).to.equal(true);
    expect(Object.is(result.value.signed,-0)).to.equal(true);
    expect(result.packets).to.have.length(1);
    expect(result.packets[0].operations).to.equal(14);
    const receive=(operations,maxNodes=1000)=>{
      const receiver=createBackgroundSnapshotReceiver({...limits,maxNodes});
      const bytes=operations.reduce((sum,op)=>sum+64+op.reduce((n,v)=>n+(typeof v==='string'?v.length*2:8),0),0);
      return receiver.push({ schema:'owned-background-snapshot-pages/v1',sequence:1,operations,bytes });
    };
    for (const bad of [['field','a',Infinity],['field','a',{}],['field','prototype',1],['field','a','x'.repeat(4097)]])
      expect(()=>receive([['object'],bad])).to.throw();
    expect(()=>receive([['literal',null]])).to.throw();
    expect(()=>receive([['object'],['field','a',1],['field','a',2]])).to.throw('repeated');
    expect(()=>receive([['object'],['field','a',1]],1)).to.throw('node');
    expect(()=>receive([...Array(48).fill(['array',1]),['object'],['field','a',1]])).to.throw('depth');
  });
  it('stops projection inspection on cancellation and refuses non-JSON values without invoking getters', async () => {
    const controller = new AbortController(); let yields = 0, failure;
    try { await inspectBackgroundSnapshot(Array(20000).fill(1), { ...limits, signal: controller.signal, yieldTask: async () => { yields++; controller.abort(new Error('projection retired')); } }); } catch (error) { failure = error; }
    expect(yields).to.equal(1); expect(failure.message).to.equal('projection retired');
    for (const input of [{ get value() { throw new Error('getter executed'); } }, { bytes: new Uint8Array(10) }, new Array(3)]) {
      let failure; try { await inspectBackgroundSnapshot(input, limits); } catch (error) { failure = error; }
      expect(failure?.name).to.equal('BackgroundSnapshotError');
    }
  });
  it('copies actual binary views in bounded transferable pages without detaching live sources', async () => {
    const source = new Float32Array(60000); source[34] = -.25; const sharedView = source.subarray(10, 50);
    const input = { source, sharedView, bytes: new DataView(new Uint8Array([1, 2, 3, 4]).buffer), text: 'x\ud800'.repeat(20000), nested: [null, undefined, -0, { yes: true }] };
    const result = await roundTrip(input); expect(result.value).to.deep.equal(input); expect(Object.is(result.value.nested[2], -0)).to.equal(true);
    expect(source.byteLength).to.equal(240000); expect(source[34]).to.equal(-.25); expect(result.value.source.buffer).not.to.equal(source.buffer);
    expect(result.packets.length).to.be.greaterThan(2); expect(result.packets.every(packet => packet.bytes <= BACKGROUND_SNAPSHOT_PACKET_BYTES && packet.operations <= BACKGROUND_SNAPSHOT_PACKET_OPERATIONS)).to.equal(true);
  });
  it('moves only explicitly owned complete result buffers and refuses aliases before publishing', async () => {
    const source = new Uint8Array(100000); source[10] = 7;
    const result = await roundTrip({ bytes: source }, { ownedTransferBuffers: new Set([source.buffer]), receiverOptions: { allowOwnedBinary: true } });
    expect(result.value.bytes[10]).to.equal(7); expect(source.buffer.byteLength).to.equal(0); expect(result.packets).to.have.length(1);
    const alias = new Uint8Array(4); let failure;
    try { await roundTrip({ a: alias, b: alias }, { ownedTransferBuffers: new Set([alias.buffer]), receiverOptions: { allowOwnedBinary: true } }); } catch (error) { failure = error; }
    expect(failure.message).to.include('more than once');
  });
  it('cooperatively receives object results and keeps incomplete results unpublished on cancellation', async () => {
    const receiver = createBackgroundSnapshotReceiver(limits), canceled = new AbortController(); let clock = 0, yielded = 0, failure;
    try { for await (const packet of encodeBackgroundSnapshotPages(Array(3000).fill(1), { ...limits, yieldTask: async () => {} })) await receiver.pushCooperative(packet, {
      signal: canceled.signal, now: () => clock++, yieldTask: async () => { yielded++; canceled.abort(new Error('owner gone')); }
    }); } catch (error) { failure = error; }
    expect(yielded).to.equal(1); expect(failure.message).to.equal('owner gone'); expect(() => receiver.finish(0)).to.throw('Incomplete'); receiver.dispose();
  });
  it('yields during large array enumeration and checks cancellation before further pages', async () => {
    let yields = 0, clock = 0; const canceled = new AbortController(); let failure;
    try { await roundTrip(Array(20000).fill(1), { now: () => clock++, signal: canceled.signal, yieldTask: async () => { if (++yields === 2) canceled.abort(new Error('source replaced')); } }); } catch (error) { failure = error; }
    expect(yields).to.equal(2); expect(failure.message).to.equal('source replaced');
  });
  it('rejects getters, cycles, sparse arrays, custom hooks and shared live buffers', async () => {
    const cycle = {}; cycle.self = cycle;
    const inputs = [cycle, new Array(2), { get value() { throw new Error('getter must not execute'); } }, { toJSON() {} }];
    if (typeof globalThis.SharedArrayBuffer === 'function') inputs.push(new Uint8Array(new globalThis.SharedArrayBuffer(8)));
    for (const input of inputs) { let error; try { await roundTrip(input); } catch (failure) { error = failure; } expect(error?.name).to.equal('BackgroundSnapshotError'); }
  });
  it('refuses duplicate/reordered/incomplete packets and cumulative expansion before completion', async () => {
    const packets = []; for await (const packet of encodeBackgroundSnapshotPages({ text: 'a'.repeat(20000) }, { ...limits, yieldTask: async () => {} })) packets.push(packet);
    const receiver = createBackgroundSnapshotReceiver(limits); receiver.push(packets[0]); expect(() => receiver.push(packets[0])).to.throw('Stale'); expect(() => receiver.finish(999)).to.throw('Incomplete'); receiver.dispose();
    const tight = createBackgroundSnapshotReceiver({ maxBytes: 10, maxNodes: 100, estimatedPeakBytes: 4096 }); expect(() => tight.push(packets[0])).to.throw();
  });
  it('cannot create unbounded zero-length nested scalar staging without consuming nodes', () => {
    const receiver = createBackgroundSnapshotReceiver(limits), operations = [['string', 0], ['string', 0]], bytes = operations.reduce((sum, op) => sum + 64 + op.reduce((n, value) => n + (typeof value === 'string' ? value.length * 2 : 8), 0), 0);
    expect(() => receiver.push({ schema: 'owned-background-snapshot-pages/v1', sequence: 1, operations, bytes })).to.throw('writable');
  });
});
