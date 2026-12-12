import assert from 'node:assert/strict';
import { propertyPeer, ascii, turn } from '../helpers/property-peer.js';
import { createPropertyChunkTransfer } from '../../js/midi/native/PropertyChunkTransfer.js';
import { decodePropertyData, encodePropertyData, PROPERTY_LIMITS } from '../../js/midi/native/PropertyDataCodec.js';

describe('ordered MIDI-CI Property Exchange lifecycle', () => {
  it('keeps failed chunks out of memory counters and rejects a shortened response', async () => {
    const transfer = createPropertyChunkTransfer(), first = { totalChunks: 3, chunkNumber: 1, headerData: ascii({ status: 200 }), propertyData: [91] };
    transfer.accept(first);
    for (const extra of [{ totalChunks: 2 }, { propertyData: [128] }, { chunkNumber: 1 }, { propertyData: Array(PROPERTY_LIMITS.wireBytes).fill(1) }]) {
      assert.throws(() => transfer.accept({ ...first, headerData: [], chunkNumber: 2, ...extra }));
      assert.equal(transfer.state().size, 1);
    }
    const peer = propertyPeer(); await peer.init();
    try {
      const result = peer.client.get('ResourceList');
      peer.reply(0, null, { status: 200 }, first);
      peer.reply(0, null, {}, { headerData: [], propertyData: [255], totalChunks: 3, chunkNumber: 2 });
      assert.equal((await result).status, 'malformed');
      assert.equal(peer.client.state().retainedWireBytes, 0);
      assert.equal(peer.client.state().queuedReceiveBytes, 0);
    } finally { await peer.client.dispose(); }
  });
  it('correlates reversed and split responses and holds negotiated capacity through native cleanup', async () => {
    const peer = propertyPeer(); await peer.init([{ resource: 'Pad', requireResId: true }]);
    const client = peer.client;
    let acknowledge;
    peer.cancel = execution => execution === 2 ? new Promise(resolve => { acknowledge = resolve; }) : { kind: 'cancelled-execution' };
    try {
      const [a, b, c] = ['a', 'b', 'c'].map(resId => client.get('Pad', { resId }));
      assert.equal(client.state().queuedRequests, 1);
      peer.event({ subtype: 53, sourceMuid: 43, requestId: 1 });
      peer.reply(1, null, { status: 200 }, { totalChunks: 2, propertyData: [91] });
      peer.reply(1, null, {}, { totalChunks: 2, chunkNumber: 2, headerData: [], propertyData: [49,93] });
      await turn(); assert.equal(client.state().settlingRequests, 1);
      assert.equal(client.state().queuedRequests, 1);
      peer.reply(2, { voice: 'b' }); assert.equal((await b).record.data.voice, 'b');
      await turn(); peer.reply(3, null, { status: 343 });
      assert.equal((await c).status, 'busy');
      acknowledge({ kind: 'cancelled-execution' });
      assert.deepEqual((await a).record.data, [1]);
      assert.equal(client.state().settlingRequests, 0);
      assert.equal(client.state().pendingRequests, 0);
    } finally { acknowledge?.({ kind: 'cancelled-execution' }); await client.dispose(); }
  });
  for (const scenario of ['retry', 'exhausted', 'premature', 'deadline']) it('guards multi-chunk writes through ' + scenario, async () => {
    const peer = propertyPeer();
    await peer.init([{ resource: 'Pad', canSet: 'full', fcOnSet: true }]);
    const sent = [];
    peer.onSend = request => {
      if (request.operation !== 'pe-chunk') return;
      const [transaction, requestId, total, chunk] = request.parameters;
      sent.push(request.parameters);
      if (chunk === total || scenario === 'premature') {
        peer.reply(requestId, null, { status: 200 }, { subtype: 55 }); return;
      }
      if (scenario === 'deadline') peer.advance(30001);
      const retry = scenario === 'exhausted' || sent.length === 1;
      peer.event({ transaction, subtype: retry ? 127 : 125, statusCode: retry ? 18 : 17, statusData: 0,
        details: [requestId, retry ? chunk - 1 : chunk, 0, 0, 0] });
    };
    try {
      const outcome = await peer.client.set('Pad', { text: 'A'.repeat(500) }, { confirmed: true });
      assert.equal(outcome.status, { retry: 'ok', exhausted: 'rejected', premature: 'malformed', deadline: 'timeout' }[scenario]);
      assert.ok(sent[0][2] > 1);
      if (scenario === 'retry') {
        assert.deepEqual(sent[0], sent[1]);
        assert.deepEqual(sent.slice(1).map(row => row[3]), Array.from({ length: sent[0][2] }, (_, i) => i + 1));
      } else {
        assert.equal(outcome.receiverState, 'unknown');
        assert.equal(sent.length, scenario === 'exhausted' ? 4 : 1);
        assert.ok(sent.every(row => row[3] === 1));
      }
      assert.equal(peer.client.state().outgoingBytes, 0); assert.equal(peer.holds.size, 0);
      assert.equal(peer.client.state().pendingRequests, 0);
    } finally { await peer.client.dispose(); }
  });
  it('cannot publish a former selection across an awaited final flow-control ACK', async () => {
    const peer = propertyPeer(); await peer.init([{ resource: 'Pad', fcOnGet: true }]);
    let current = true, release;
    peer.onSend = request => request.operation === 'pe-status' ? new Promise(done => { release = done; }) : null;
    try {
      const pending = peer.client.get('Pad', { isCurrent: () => current });
      peer.reply(1, { selected: true }); await turn();
      current = false; release();
      assert.equal((await pending).status, 'cancelled'); assert.equal(peer.client.cached('Pad'), null);
      const broken = peer.client.get('Pad', { isCurrent: () => { throw new Error('View retired'); } });
      assert.equal((await broken).status, 'cancelled');
      assert.equal(peer.client.state().queuedRequests, 0);
    } finally { release?.(); await peer.client.dispose(); }
  });
  it('drops partial data on unplug and leaves stale replies inert', async () => {
    const peer = propertyPeer(); await peer.init();
    const pending = peer.client.get('ResourceList');
    peer.reply(0, null, { status: 200 }, { totalChunks: 2, propertyData: [91] });
    assert.equal(peer.client.state().retainedWireBytes, 1);
    peer.unplug(); peer.reply(0, [{ resource: 'Delayed' }]);
    assert.equal((await pending).status, 'cancelled');
    assert.equal(peer.client.state().retainedWireBytes, 0); assert.equal(peer.client.state().resources.length, 0);
    await peer.client.dispose();
  });
  it('coalesces notification bursts, releases unsubscribe state and never republishes after teardown', async () => {
    const peer = propertyPeer(); await peer.init([{ resource: 'Pad', canSubscribe: true }]);
    const client = peer.client, events = [];
    client.subscribeObservations(event => { if (event) events.push(event); });
    const begin = client.subscribe('Pad'); peer.reply(1, null, { status: 200, subscribeId: 'pad' }, { subtype: 57 });
    assert.equal((await begin).status, 'ok');
    for (let i = 0; i < 32; i++) peer.reply(i, null, { subscribeId: 'pad', command: 'notify' }, { subtype: 56 });
    await turn(); assert.equal(client.state().refreshes, 1);
    const end = client.unsubscribe('pad'); peer.reply(2, null, { status: 200 }, { subtype: 57 });
    assert.equal((await end).status, 'ok');
    assert.equal(client.state().refreshes, 0); assert.equal(events.length, 32);
    const disposal = client.dispose(); assert.equal(disposal, client.dispose()); await disposal;
    const final = client.state();
    for (const field of ['retainedWireBytes','queuedReceiveBytes','subscriptionQueueBytes','subscriptionJobs','outgoingBytes','retainedCacheEstimate','settlingRequests'])
      assert.equal(final[field], 0, field);
  });
  it('releases failed native fences once and keeps an unknown device outcome visible', async () => {
    const peer = propertyPeer(); await peer.init();
    peer.cancel = () => ({ kind: 'cancelled-execution', cleanupUnconfirmedControls: 1 });
    const pending = peer.client.get('ResourceList');
    peer.reply(0, []); const result = await pending;
    assert.equal(result.status, 'incomplete'); assert.equal(peer.client.state().latest, result);
    assert.equal(peer.faults.length, 1); assert.equal(peer.client.state().quarantinedRequestIds, 1);
    await peer.client.dispose();
  });
  it('round trips negotiated encodings and rejects broken compressed data and excessive nesting', async () => {
    const value = { label: 'Piano', options: [1,2,3] };
    for (const encoding of ['ASCII','Mcoded7','zlib+Mcoded7']) {
      const encoded = await encodePropertyData(value, { encoding });
      assert.deepEqual((await decodePropertyData(encoded, { encoding })).value, value);
    }
    await assert.rejects(decodePropertyData(new Uint8Array([0,1,2]), { encoding: 'zlib+Mcoded7' }));
    await assert.rejects(encodePropertyData(Array.from({ length: 33 }).reduce(tree => [tree], 1)));
  });
});
