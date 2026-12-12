import { expect } from 'chai';
import FakeTimers from '@sinonjs/fake-timers';
import { NativeMidiBridgeClient } from '../../js/midi/native/NativeMidiBridgeClient.js';
import { NATIVE_MIDI_BRIDGE_PROTOCOL as protocol, decodeNativeMidiBatch } from '../../js/midi/native/NativeMidiBridgeProtocol.js';
import { createNativeMidiBatchQueue } from '../../js/midi/native/NativeMidiBatchQueue.js';

class Socket {
  static all = [];
  constructor() { this.readyState = 1; this.bufferedAmount = 0; this.listeners = {}; this.sent = []; Socket.all.push(this); }
  addEventListener(name, listener) { (this.listeners[name] ??= []).push(listener); }
  send(payload) { this.sent.push(payload instanceof ArrayBuffer ? decodeNativeMidiBatch(payload) : JSON.parse(payload)); }
  close() { this.readyState = 3; for (const listener of this.listeners.close ?? []) listener({}); }
  reply(row) { for (const listener of this.listeners.message ?? []) listener({ data: JSON.stringify({ protocol, ...row }) }); }
  authorize(session = 1, capabilities = {}) { this.reply({ event: 'hello', version: 1 }); const request = this.sent.at(-1); this.reply({ event: 'authorized', requestId: request.requestId, session, capabilities: { protocol, backendReady: true, ...capabilities } }); }
  clock(session = 1) { const request = this.sent.at(-1); expect(request.action).to.equal('clock'); this.reply({ event: 'receipt', requestId: request.requestId, session, kind: 'clock', domain: 'companion-steady-microseconds', nativeMonoUs: 1000000 }); }
}
const turn = () => new Promise(resolve => setImmediate(resolve));
describe('native connection and queued-work epochs (#1273)', () => {
  let client;
  beforeEach(() => { Socket.all = []; client = new NativeMidiBridgeClient({ WebSocketImpl: Socket, now: () => 1000 }); });
  afterEach(() => client.disconnect());
  async function paired() {
    const ready = client.connect({ pairingCode: 'local' }), socket = Socket.all[0];
    socket.authorize(1, { selectedApi: 4097, compiledApis: [{ id: 4097 }, { id: 4103 }] });
    await turn(); socket.clock(); await ready;
    return socket;
  }
  const page = (socket, tokens, nextCursor = null, api = 4097) => socket.reply({
    event: 'receipt', session: 1, requestId: socket.sent.at(-1).requestId, kind: 'endpoints',
    inventoryEpoch: 2, nextCursor, endpoints: tokens.map(endpointToken => ({
      endpointToken, direction: 'input', transport: { source: 'libremidi-ump', api }
    }))
  });
  it('distinguishes repeated session numbers after a process restart on JSON and binary sends', async () => {
    await paired();
    client.disconnect();
    const ready = client.connect({ pairingCode: 'new' }), socket = Socket.all[1];
    socket.authorize(1); await turn(); socket.clock(1); await ready;
    expect(client.session).to.equal(2);
    const opening = client.publish({ groupMask: 1 });
    expect(socket.sent.at(-1).session).to.equal(1);
    socket.reply({ event: 'receipt', requestId: socket.sent.at(-1).requestId, session: 1, kind: 'opened', direction: 'output', grant: 1 });
    expect(await opening).to.include({ session: 2, wireSession: 1 });
    const send = client.sendBatch({ grant: 1, execution: 1, targetTimeMs: 1010, words: [0x20903c7f] });
    expect(socket.sent.at(-1).session).to.equal(1);
    socket.reply({ event: 'receipt', requestId: socket.sent.at(-1).requestId, session: 1, kind: 'driver-submitted', acceptedWords: 1 });
    expect(await send).to.include({ session: 2, wireSession: 1 });
  });
  it('keeps the paired session available to retry a failed backend selected by another client', async () => {
    const socket = await paired();
    socket.reply({ event: 'backend-state', api: 4103, ready: false, inventoryEpoch: 1 });
    expect(client.state).to.equal('native-backend-unavailable');
    expect(client.capabilities).to.include({ selectedApi: 4103, backendReady: false });
    const sent = socket.sent.length;
    expect((await client.enumerate().catch(error => error)).message).to.include('available native');
    expect(socket.sent.length).to.equal(sent);
    const selection = client.selectBackend(4097);
    socket.reply({ event: 'backend-state', api: 4097, ready: true, inventoryEpoch: 2 });
    socket.reply({ event: 'receipt', session: 1, requestId: socket.sent.at(-1).requestId, kind: 'backend', api: 4097, ready: true });
    await selection;
    expect(client.state).to.equal('connected');
    const listing = client.enumerate();
    page(socket, [4], 1); await turn(); page(socket, [5]);
    expect((await listing).endpoints.map(row => row.endpointToken)).to.deep.equal([4, 5]);
  });
  it('rejects non-advancing pages, repeated tokens, wrong API aliases and a return to the same API mid-list', async () => {
    const socket = await paired();
    const list = () => client.enumerate().catch(error => error);
    let result = list(); page(socket, [1], 0);
    expect((await result).message).to.include('continuation');
    result = list(); page(socket, [1], 1); await turn(); page(socket, [1]);
    expect((await result).message).to.include('identity');
    result = list(); page(socket, [1], null, 4103);
    expect((await result).message).to.include('identity');
    result = list(); page(socket, [1], 1); await turn();
    for (const api of [4103, 4097]) socket.reply({ event: 'backend-state', api, ready: true });
    page(socket, [2]);
    expect((await result).message).to.include('changed');
  });
  it('isolates endpoint pressure, reserves releases and drains even when receipt observers throw', async () => {
    const ready=client.connect({pairingCode:'local'}), socket=Socket.all[0];
    socket.authorize(1,{maximumWordsPerBatch:2,maximumPendingBatches:128}); await turn(); socket.clock(); await ready;
    for (const grant of [1,2]) {
      const opened=client.open({inventoryEpoch:1,endpointToken:grant,groupMask:1});
      socket.reply({event:'receipt',requestId:socket.sent.at(-1).requestId,session:1,kind:'opened',direction:'output',grant});
      await opened;
    }
    const send=(grant,priority,words)=>client.sendBatch({grant,execution:1,targetTimeMs:1010,priority,words,
      onReceipt(){ throw new Error('disabled observer'); }}).catch(error=>error);
    const on=[0x40903c00,0x7fff0000],off=[0x40803c00,0],control=[0x40b00100,0x7fffffff];
    expect(await send(1,1,[...on,...on])).to.include({notSubmitted:true});
    const pending=Array.from({length:8},()=>send(1,2,control));
    expect((await send(1,2,control)).message).to.equal('native-endpoint-queue-capacity');
    pending.push(send(2,2,control));
    for (let i=0;i<20;i++) pending.push(send(1,1,on));
    expect((await send(1,1,on)).message).to.equal('native-endpoint-queue-capacity');
    pending.push(send(1,0,off));
    expect(client.transportPressure(1)).to.include({pendingWords:58,pendingBatches:29,acceptedWords:58,refusedBatches:3,oldestTargetMs:1010});
    expect(client.transportPressure(2)).to.include({pendingWords:2,pendingBatches:1,refusedBatches:0});
    for (const {requestId} of socket.sent.filter(row=>row.words).reverse()) {
      socket.reply({event:'receipt',kind:'queued',session:1,requestId});
      socket.reply({event:'receipt',kind:'driver-submitted',session:1,requestId,acceptedWords:2});
    }
    expect((await Promise.all(pending)).every(row=>row.kind==='driver-submitted')).to.equal(true);
    expect(client.transportPressure(1)).to.include({pendingWords:0,pendingBatches:0,oldestTargetMs:null});
    socket.reply({event:'grant-retired',grant:1,session:1}); expect(client.transportPressure(1)).to.equal(null);
    expect(client.transportPressure(2).acceptedWords).to.equal(2);
  });
  it('splits at the advertised batch limit and reserves job slots for attacks and releases', async () => {
    const calls=[], transport={session:1,now:()=>0,capabilities:{maximumWordsPerBatch:4},sendBatch:async row=>{
      calls.push(row); return {kind:'driver-submitted',acceptedWords:row.words.length};
    }};
    const queue = createNativeMidiBatchQueue({ client:transport, maximumJobs:8 });
    const put=(priority,expression,words)=>queue.enqueue({grant:1,execution:1,priority,expression,words,targetTimeMs:10,provenance:{}});
    const pending=Array.from({length:4},()=>put(1,true,[0x40a03c00,0x12345678]));
    expect(put(1,true,[0x40a03c00,1]).reason).to.equal('native-expression-thinned');
    for (let i=0;i<2;i++) pending.push(put(1,false,[0x40903c00,0x12340000]));
    expect(put(1,false,[0x40903c00,0x10000]).reason).to.equal('native-batch-capacity');
    for (let i=0;i<2;i++) pending.push(put(0,false,[0x40803c00,0]));
    expect(queue.state()).to.include({pendingJobs:8,pendingWords:16,acceptedJobs:8,refusedJobs:2,thinnedExpression:1,oldestTargetMs:10});
    expect((await Promise.all(pending.map(row=>row.completion))).every(row=>row.kind==='driver-submitted')).to.equal(true);
    expect(calls.map(row=>row.words.length)).to.deep.equal([4,4,4,4]);
    expect(queue.state()).to.include({pendingJobs:0,pendingWords:0,oldestTargetMs:null,retainedEstimateBytes:0});
    queue.dispose();
  });
  it('keeps an immediate pairing retry alive when the old authorization rejects', async () => {
    const first = client.connect({ pairingCode: 'first' }).catch(error => error.message), old = Socket.all[0]; old.reply({ event: 'hello', version: 1 });
    client.disconnect(); const second = client.connect({ pairingCode: 'second' }), fresh = Socket.all[1];
    await turn(); expect(client.state).to.equal('pairing'); expect(fresh.readyState).to.equal(1);
    old.reply({ event: 'authorized', requestId: 1, session: 50, capabilities: { protocol, backendReady: true } });
    fresh.authorize(2); await turn(); fresh.clock(2); expect(await second).to.equal(client); expect(await first).to.equal('explicit-disconnect'); expect(client.session).to.equal(2);
  });
  it('does not let an old heartbeat rejection retire a replacement socket', async () => {
    const timers = FakeTimers.install({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const initial = client.connect({ pairingCode: 'first' }), old = Socket.all[0]; old.authorize(); await turn(); old.clock(); await initial;
      timers.tick(1000); expect(old.sent.at(-1).action).to.equal('heartbeat'); client.disconnect();
      const retry = client.connect({ pairingCode: 'second' }).catch(error => error.message), fresh = Socket.all[1]; await turn();
      expect(client.state).to.equal('pairing'); expect(fresh.readyState).to.equal(1); client.disconnect(); await retry;
    } finally { timers.uninstall(); }
  });
  it('rejects authorization without an owned authorization request and permits a later valid retry', async () => {
    const bad = client.connect({ pairingCode: 'first' }).catch(error => error.message); Socket.all[0].reply({ event: 'authorized', requestId: 1, session: 1, capabilities: { protocol, backendReady: true } });
    expect(await bad).to.equal('Invalid native session'); expect(client.state).to.equal('disconnected');
    const good = client.connect({ pairingCode: 'second' }), fresh = Socket.all[1]; fresh.authorize(2); await turn(); fresh.clock(2); await good; expect(client.state).to.equal('connected');
  });
  it('returns to disconnected when the platform refuses socket construction, then retries cleanly', async () => {
    client.WebSocketImpl = class { constructor() { throw new Error('blocked loopback port'); } };
    let error; try { await client.connect({ pairingCode: 'first' }); } catch (failure) { error = failure; }
    expect(error.message).to.equal('blocked loopback port'); expect(client.state).to.equal('disconnected');
    client.WebSocketImpl = Socket; const connected = client.connect({ pairingCode: 'retry' }), socket = Socket.all[0]; socket.authorize(); await turn(); socket.clock(); await connected; expect(client.state).to.equal('connected');
  });
  it('keeps a slow initial timing request alive through heartbeat checks', async () => {
    const timers = FakeTimers.install({ toFake: ['setInterval', 'clearInterval'] });
    try {
      client.now = () => 3000;
      const connected = client.connect({ pairingCode: 'first' }), socket = Socket.all[0];
      socket.authorize(); await turn();
      const request = socket.sent.at(-1); timers.tick(2000);
      expect(socket.sent.filter(message => message.action === 'clock')).to.have.length(1);
      socket.reply({ event: 'receipt', requestId: request.requestId, session: 1, kind: 'clock', domain: 'companion-steady-microseconds', nativeMonoUs: 3000000 });
      expect(await connected).to.equal(client);
    } finally { client.disconnect(); timers.uninstall(); }
  });
  it('ignores a late earlier clock observation after a newer request has established the mapping', async () => {
    let now = 1000; client = new NativeMidiBridgeClient({ WebSocketImpl: Socket, now: () => now });
    const connected = client.connect({ pairingCode: 'first' }), socket = Socket.all[0];
    socket.authorize(); await turn(); socket.clock(); await connected;
    now += 100; const older = client.synchronizeClock().catch(error => error), request = socket.sent.at(-1);
    now += 100; const latest = client.synchronizeClock(), current = socket.sent.at(-1);
    const reply = (id, nativeMonoUs) => socket.reply({ event: 'receipt', requestId: id, session: 1, kind: 'clock', domain: 'companion-steady-microseconds', nativeMonoUs });
    reply(current.requestId, 1200000); const mapping = await latest;
    reply(request.requestId, 1100000);
    expect((await older).message).to.include('superseded');
    expect(client.clockStatus()).to.include({ status: 'synchronized', revision: mapping.revision, epoch: mapping.epoch });
  });
  it('rechecks the connection after a native lookahead wait', async () => {
    const timers = FakeTimers.install({ toFake: ['setTimeout', 'clearTimeout'] }); let queue;
    try {
      const calls = [], transport = { session: 11, now: () => 0, sendBatch: async row => { calls.push(row); return { kind: 'driver-submitted', acceptedWords: 1 }; } };
      queue = createNativeMidiBatchQueue({ client: transport }); const job = queue.enqueue({ grant: 1, execution: 1, targetTimeMs: 3000, words: [0x20903c7f], provenance: {} });
      await turn(); transport.session = 22; timers.tick(1051); expect((await job.completion).kind).to.equal('cancelled'); expect(calls).to.have.length(0); expect(queue.state().pendingJobs).to.equal(0);
    } finally { queue?.dispose(); timers.uninstall(); }
  });
  for (const delayed of [false, true]) it('refuses old-session batches ' + (delayed ? 'after a dependency settles' : 'before flush') + ' and admits fresh work', async () => {
    let release, calls = []; const dependency = new Promise(resolve => { release = resolve; });
    const transport = { session: 11, now: () => 0, sendBatch: async row => { calls.push(row); return { kind: 'driver-submitted', acceptedWords: row.words.length }; } }, queue = createNativeMidiBatchQueue({ client: transport });
    const input = { grant: 1, execution: 1, targetTimeMs: 10, words: [0x20903c7f], provenance: { worldId: 'old', generation: 1, batchId: 1 } };
    const old = queue.enqueue({ ...input, dependencies: delayed ? [{ completion: dependency, requireSubmitted: true }] : [] });
    if (delayed) await turn(); transport.session = 22; release({ kind: 'driver-submitted' });
    const refused = await old.completion; expect(refused.kind).to.equal('cancelled'); expect(refused.session).to.equal(11); expect(refused.acceptedWords).to.equal(0); expect(calls).to.have.length(0);
    const fresh = queue.enqueue({ ...input, execution: 2 }); expect((await fresh.completion).kind).to.equal('driver-submitted'); expect(calls).to.have.length(1); expect(queue.state().retainedEstimateBytes).to.equal(0); queue.dispose();
  });
});
