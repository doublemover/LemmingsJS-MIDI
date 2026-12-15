import assert from 'node:assert/strict';
import { createMidiEndpointRegistry } from '../../js/midi/native/MidiEndpointRegistry.js';
import { createNativeMidiRoutes } from '../../js/midi/native/NativeMidiRoutes.js';

const block = (number, firstGroup, direction, name) => ({ number, firstGroup, groupCount: 1, direction, name, midi1: 0, active: true, ciVersion: 2, maximumSysex8Streams: 2 });
const metadata = () => ({ source: 'windows-midi-services-declared', umpMajor: 1, umpMinor: 1, functionBlockCount: 2,
  staticFunctionBlocks: false, supportedProtocols: 3, activeProtocol: 2, activeExtensions: 0, jrCapabilities: 0,
  functionBlocks: [block(0, 2, 2, 'Input'), { ...block(1, 12, 1, 'Strings'), groupCount: 2 }] });
function endpoint() {
  const grant = { permissions: 8, groupMask: 0x3004, endpointAssociationToken: 'device' };
  const events = [], profile = metadata(), state = { connectionEpoch: 2, grants: [
    { ...grant, direction: 'input', grant: 1 }, { ...grant, direction: 'output', grant: 2, endpointMetadata: profile }] };
  let notify;
  const routes = { client: { session: 2, capabilities: { endpointDiscoveryOwner: 'os' } }, state: () => state,
    isGrantActive: () => true, input: { subscribe(fn) { notify = fn; return () => {}; }, scope: () => ({ ingressEpoch: 1 }), configureJr() {} },
    async invalidateDeviceGroups(grant, mask, reason) { events.push({ grant, mask, reason }); }, async invalidateDeviceState() { events.push('all'); } };
  const registry = createMidiEndpointRegistry({ routes, inputGrant: 1, outputGrant: 2 });
  return { registry, events, notify, routes };
}

describe('native endpoint inventory and reconnect transactions', () => {
  it('distinguishes function-block IDs from noncontiguous groups, honors direction, and retires a reduced span', async () => {
    const { registry, events, notify } = endpoint();
    try {
      assert.equal((await registry.discover()).status, 'ok');
      const allowed = group => registry.allowsAddress({ group, protocol: 'midi2' });
      assert.equal(allowed(2), false); assert.equal(allowed(12), true); assert.equal(allowed(13), true);
      assert.equal(allowed(44), false); assert.equal(registry.allowsAddress({ group: 12, protocol: 'other' }), false);
      assert.equal(registry.resolvePropertyChannel(0, 1), null);
      const target = registry.resolvePropertyChannel(1, 18);
      assert.equal(target.group, 13); assert.equal(target.channel, 1);
      const rename = metadata(); rename.functionBlocks[1].name = 'Reeds'; registry.refreshMetadata(rename);
      assert.equal(registry.state().functionBlocks[1].name, 'Reeds'); assert.deepEqual(events, []);
      const malformed = metadata(); malformed.activeProtocol = 4; malformed.functionBlocks[1].firstGroup = 10;
      registry.refreshMetadata(malformed); assert.equal(registry.state().functionBlocks[1].firstGroup, 12);
      const reduced = metadata(); reduced.functionBlocks[1].groupCount = 1; registry.refreshMetadata(reduced);
      assert.equal(allowed(13), false); assert.equal(registry.resolvePropertyChannel(1, 18), null);
      assert.equal(events.length, 1); assert.equal(events[0].mask, 0x3000);
      notify({ grant: 1, event: 'ingress-loss', reason: 'unplug' });
      assert.equal((await registry.discover()).status, 'stale'); assert.equal(registry.state().complete, false);
      assert.equal(allowed(12), false);
    } finally { await registry.dispose(); }
  });
  it('does not promote a late inventory after hotplug or a newer read', async () => {
    let emit;
    const responders = [];
    const client = { state: 'connected', session: 1, capabilities: {}, clockStatus: () => ({ status: 'synchronized' }), now: () => 0, disconnect() {},
      subscribe(fn) { emit = fn; return () => {}; }, enumerate: () => new Promise(resolve => responders.push(resolve)) };
    const routes = createNativeMidiRoutes({ client });
    try {
      const first = routes.enumerate(), second = routes.enumerate();
      responders[1]({ inventoryEpoch: 2, endpoints: [] }); await second;
      responders[0]({ inventoryEpoch: 1, endpoints: [] }); await assert.rejects(first, /inventory changed/);
      assert.equal(routes.state().inventory.inventoryEpoch, 2);
      const pending = routes.enumerate(); emit({ event: 'ports-changed' });
      responders[2]({ inventoryEpoch: 3, endpoints: [] }); await assert.rejects(pending, /inventory changed/);
      assert.equal(routes.state().inventory, null);
    } finally { await routes.dispose(); }
  });
  for (const race of ['hotplug', 'reconnect', 'dispose', 'unconfirmed']) it('retires a late grant after ' + race, async () => {
    let emit, respond;
    const closed = [], events = [], deferred = () => new Promise(resolve => { respond = resolve; });
    const client = { state: 'connected', session: 7, capabilities: {}, clockStatus: () => ({}), now: () => 1,
      subscribe(fn) { emit = fn; return () => {}; }, open: deferred, publish: deferred,
      enumerate: async () => ({ inventoryEpoch: 4, endpoints: [{ endpointToken: 1, name: 'Piano' }] }),
      async closeGrant(grant) { events.push('close'); closed.push([this.session, grant]); return { nativeCloseConfirmed: race !== 'unconfirmed' }; },
      disconnect() { events.push('disconnect'); } };
    const routes = createNativeMidiRoutes({ client });
    await routes.enumerate();
    const publishing = race === 'dispose' || race === 'unconfirmed';
    const pending = publishing ? routes.publish({ direction: 'output' }) : routes.open({ inventoryEpoch: 4, endpointToken: 1, groupMask: 1 });
    if (race === 'hotplug') emit({ event: 'ports-changed' });
    if (race === 'reconnect') client.session++;
    const closing = publishing && routes.dispose();
    if (closing) await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, []);
    respond({ session: 7, direction: 'output', grant: 15, permissions: 0, groupMask: 1 });
    await assert.rejects(pending, race === 'unconfirmed' ? /cleanup/ : /inventory changed|retired/);
    assert.deepEqual(routes.state().grants, []);
    if (race === 'unconfirmed') await assert.rejects(closing, AggregateError);
    else await (closing || routes.dispose());
    assert.deepEqual(closed, race === 'reconnect' ? [] : [[7, 15]]);
    assert.equal(events.at(-1), 'disconnect');
  });
  it('reuses only open CI scopes and joins repeated closes across twelve connection lifetimes', async () => {
    const cancellations = [], closed = [];
    const client = { session: 5, state: 'connected', capabilities: { ciCodec: true }, clockStatus: () => ({ status: 'synchronized' }), now: () => 0, subscribe: () => () => {},
      publish: async ({ direction }) => ({ direction, session: 5, grant: direction === 'input' ? 1 : 2, permissions: 1, groupMask: 16 }),
      async cancelExecution(grant, execution) { cancellations.push([grant, execution]); return { kind: 'cancelled-execution' }; },
      async closeGrant(grant) { closed.push(grant); return { nativeCloseConfirmed: true }; }, disconnect() {} };
    const routes = createNativeMidiRoutes({ client }), open = () => routes.createCiSession({ inputGrant: 1, outputGrant: 2, group: 4 });
    try {
      await routes.publish({ direction: 'input' }); await routes.publish({ direction: 'output' });
      for (let i = 0; i < 12; i++) {
        const session = open(); assert.equal(open(), session);
        const close = routes.closeCiSession(session);
        assert.equal(routes.closeCiSession(session), close); assert.throws(open);
        assert.throws(() => routes.createPropertyClient(session, 42));
        await close;
        assert.equal(session.state().status, 'disposed');
      }
      assert.equal(cancellations.length, 12); assert.equal(new Set(cancellations.map(row => row[1])).size, 12);
    } finally { await routes.dispose(); }
    assert.deepEqual(closed, [1, 2]);
  });
  it('closes every remaining grant and disconnects even when another close rejects', async () => {
    const closed = []; let disconnected = false;
    const client = { session: 2, state: 'connected', capabilities: {}, now: () => 0, subscribe: () => () => {},
      publish: async ({ grant }) => ({ grant, direction: 'output', session: 2, permissions: 0, groupMask: 1 }),
      async closeGrant(grant) { closed.push(grant); if (grant === 1) throw new Error('Device gone'); return { nativeCloseConfirmed: true }; },
      disconnect() { disconnected = true; } };
    const routes = createNativeMidiRoutes({ client });
    await routes.publish({ grant: 1 }); await routes.publish({ grant: 2 });
    const closing = routes.dispose(); assert.equal(routes.dispose(), closing);
    await assert.rejects(closing, AggregateError);
    assert.deepEqual(closed, [1,2]); assert.equal(disconnected, true);
  });
  it('previews all 1024 lanes without opening more ports and publishes one review through simultaneous Apply', async () => {
    let opens = 0;
    const endpoints = [1,2].map(endpointToken => ({ endpointToken, reconnectKey: 'stable-' + endpointToken, name: 'Twin' }));
    const client = { session: 1, state: 'connected', capabilities: {}, clockStatus: () => ({ status: 'synchronized' }), now: () => 100, subscribe: () => () => {},
      enumerate: async () => ({ inventoryEpoch: 1, endpoints }),
      open: async ({ endpointToken }) => ({ grant: ++opens, endpointToken, direction: 'output', permissions: 0, connectionEpoch: 1, groupMask: 0x2004 }),
      closeGrant: async grant => ({ grant, kind: 'closed', nativeCloseConfirmed: true }), disconnect() {} };
    const routes = createNativeMidiRoutes({ client });
    try {
      await routes.enumerate();
      for (const endpoint of endpoints) await routes.open({ endpointToken: endpoint.endpointToken, inventoryEpoch: 1, groupMask: 0x2004 });
      const reference = routes.bind({ laneId: 'first', grant: 1, group: 2, channel: 0, sharing: 'shared-ensemble' });
      const saved = await routes.saveRouteIntent(reference);
      const lanes = Array.from({ length: 1024 }, (_, index) => ({ id: 'lane-' + index, outputId: null, nativeRouteIntent:
        { ...saved, group: index % 2 ? 2 : 13, channel: (index >> 1) % 16, sharing: index % 2 ? 'shared-ensemble' : 'dedicated' } }));
      const wrong = await routes.previewReconnect(2, lanes);
      assert.equal(wrong.rows.filter(row => row.status === 'different-device').length, 1024);
      const plan = await routes.previewReconnect(1, lanes);
      assert.equal(plan.rows.length, 1024); assert.equal(plan.rows.filter(row => row.status === 'ready').length, 528);
      assert.equal(plan.rows.filter(row => row.status === 'conflict').length, 496);
      assert.equal(opens, 2); assert.equal(routes.state().routes.length, 1);
      const publications = [], apply = () => routes.applyReconnect(plan, () => lanes, rows => publications.push(rows));
      const outcomes = await Promise.allSettled([apply(), apply()]);
      assert.equal(outcomes.filter(row => row.status === 'fulfilled').length, 1);
      assert.equal(publications.length, 1); assert.equal(publications[0].length, 528);
      for (const { laneId, route } of publications[0]) {
        const actual = routes.resolve(route.outputId, laneId);
        assert.equal(actual.routeRevision, route.routeRevision); assert.deepEqual(actual.laneIds, route.laneIds);
      }
    } finally { await routes.dispose(); }
  });
});
