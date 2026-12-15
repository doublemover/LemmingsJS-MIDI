import { expect } from 'chai';
import { assignNativeWorkerLanes } from '../../js/app/procgen/ProcgenNativeOutputWorkerEndpoint.js';
import { createNativeMidiRoutes } from '../../js/midi/native/NativeMidiRoutes.js';
import { assertNativeTransportGrant, inspectNativeEndpointTransport, OS_NETWORK_MIDI2_CONSENT } from '../../js/midi/native/NativeEndpointTransport.js';

const endpoint = { endpointToken: 11, name: 'Configured LAN synth', direction: 'output', groupMask: 1, transport: { source: 'windows-midi-services', id: '{C95DCD1F-CDE3-4C2D-913C-528CB8A4CBE6}', code: 'NET2UDP', sessionOwner: 'os' } };
describe('OS-managed Network MIDI 2 route admission', () => {
  it('matches only pinned UMP backends and never assumes a receiver protocol from the application port', () => {
    for (const [api, code] of [[4096, 'alsa-raw-ump'], [4097, 'alsa-seq-ump'], [4098, 'coremidi-ump'], [4103, 'pipewire-ump']]) {
      const transport = { source: 'libremidi-ump', sessionOwner: 'os', api, code };
      expect(assertNativeTransportGrant({ transport })).to.include({ code, scheduling: 'companion-deadline', receiverProtocol: 'unknown', translation: 'unknown' });
      for (const alias of [1, 2, 3, 8, 4101, 4102]) {
        expect(() => assertNativeTransportGrant({ transport: { ...transport, api: alias } })).to.throw('UMP backend');
      }
    }
  });
  it('requires the exact OS transport identity and retains unknown peer/link evidence', () => {
    const actual = inspectNativeEndpointTransport(endpoint);
    expect(actual).to.include({ kind: 'os-managed-network-midi2', standard: 'M2-124', applicationUdp: false, sessionOwner: 'os', peerAddress: null, roundTripMs: null, lossRate: null });
    expect(inspectNativeEndpointTransport({ name: 'Network MIDI 2', transport: { code: 'NETWORK_UMP' } }).kind).to.equal('unidentified-native-transport');
    expect(inspectNativeEndpointTransport({ ...endpoint, transport: { ...endpoint.transport, id: 'different-transport', code: 'OSC' } }).kind).to.equal('os-managed-native-transport');
  });
  it('rejects a partial network transport identity before opening the device', () => {
    for (const change of [{ id: 'not-the-reviewed-id' }, { code: 'OTHER' }, { sessionOwner: 'unknown' }]) {
      expect(() => assertNativeTransportGrant({ transport: { ...endpoint.transport, ...change } })).to.throw('Windows transport identity');
    }
  });
  it('retires a native grant when the opened transport or scope differs from the reviewed endpoint', async () => {
    let change, sequence = 0;
    const closed = [];
    const client = { session: 4, state: 'connected', capabilities: {}, clockStatus: () => ({}), now: () => 0, subscribe: () => () => {},
      enumerate: async () => ({ inventoryEpoch: 2, endpoints: [endpoint] }),
      open: async () => ({ grant: ++sequence, session: 4, endpointToken: 11, direction: 'output', groupMask: 1,
        transport: endpoint.transport, permissions: 0, ...change }),
      closeGrant: async grant => { closed.push(grant); return { grant, nativeCloseConfirmed: true }; }, disconnect() {} };
    const routes = createNativeMidiRoutes({ client });
    try {
      await routes.enumerate();
      for (change of [{ transport: null }, { transport: { ...endpoint.transport, code: 'OTHER' } }, { permissions: 8 },
        { direction: 'input' }, { endpointToken: 12 }, { groupMask: 2 }, { originalGroupMask: 3 }, { virtual: true }]) {
        let refused;
        try { await routes.open({ inventoryEpoch: 2, endpointToken: 11, groupMask: 1, networkConsent: OS_NETWORK_MIDI2_CONSENT }); }
        catch (error) { refused = error; }
        expect(refused?.message).to.include('differs from the reviewed device');
        expect(routes.state().grants).to.have.length(0);
      }
      expect(closed).to.deep.equal([1, 2, 3, 4, 5, 6, 7, 8]);
    } finally { await routes.dispose(); }
  });
  it('refuses an unreviewed or authentication-required grant before opening the bridge device, then binds the reviewed OS evidence', async () => {
    let opens = 0;
    const client = { session: 7, state: 'connected', capabilities: {}, now: () => 0, subscribe: () => () => {},
      enumerate: async () => ({ inventoryEpoch: 9, endpoints: [endpoint] }),
      open: async () => { opens++; return { grant: 3, session: 7, connectionEpoch: 7, endpointToken: 11, direction: 'output', groupMask: 1, permissions: 0, transport: endpoint.transport }; },
      closeGrant: async () => ({ kind: 'closed', grant: 3, session: 7, cleanupUnconfirmedNotes: 0, cleanupUnconfirmedControls: 0, nativeCloseConfirmed: true }),
      disconnect: async () => { client.state = 'disconnected'; } };
    const routes = createNativeMidiRoutes({ client });
    try {
      await routes.enumerate(); const request = { inventoryEpoch: 9, endpointToken: 11, groupMask: 1 };
      for (const options of [request, { ...request, networkConsent: OS_NETWORK_MIDI2_CONSENT, requiresAuthentication: true }]) {
        let failure; try { await routes.open(options); } catch (error) { failure = error; }
        expect(failure.message).to.include('explicitly'); expect(opens).to.equal(0);
      }
      const grant = await routes.open({ ...request, networkConsent: OS_NETWORK_MIDI2_CONSENT }); expect(opens).to.equal(1);
      expect(grant.transport).to.deep.equal(inspectNativeEndpointTransport(endpoint)); expect(grant.endpoint).to.equal(endpoint); expect(grant.connectionEpoch).to.equal(7);
    } finally { await routes.dispose(); }
  });
});

const port = (source, osProtocol, mappedGroup = 0) => ({
  source: 'libremidi-ump', sessionOwner: 'os', api: source === 'coremidi-endpoint' ? 4098 : 4097,
  code: source === 'coremidi-endpoint' ? 'coremidi-ump' : 'alsa-seq-ump', protocolSource: source, osProtocol, mappedGroup
});

describe('native port protocol observations', () => {
  it('requires matching OS protocol sources, encodings and group declarations', () => {
    const alsa = port('alsa-sequencer-client', 'midi2', 16), core = port('coremidi-endpoint', 'midi2');
    expect(assertNativeTransportGrant({ transport: alsa, groupMask: 32768 })).to.include({ osProtocol: 'midi2', mappedGroup: 16, receiverProtocol: 'unknown' });
    expect(assertNativeTransportGrant({ transport: core })).to.include({ osProtocol: 'midi2', protocolSource: 'coremidi-endpoint' });
    for (const transport of [{ ...alsa, mappedGroup: 17 }, { ...alsa, mappedGroup: -1 }, { ...alsa, protocolSource: core.protocolSource },
      { ...alsa, api: 4103, code: 'pipewire-ump' }, { ...core, osProtocol: 'legacy-midi1' }, { ...core, mappedGroup: 2 }])
      expect(() => assertNativeTransportGrant({ transport })).to.throw('UMP backend');
    expect(() => assertNativeTransportGrant({ transport: alsa, groupMask: 1 })).to.throw('mapped UMP group');
    expect(() => assertNativeTransportGrant({ transport: alsa, groupMask: 32768 }, { groupMask: 32769 })).to.throw('mapped UMP group');
  });
  for (const transport of [port('coremidi-endpoint', 'midi1'), port('alsa-sequencer-client', 'legacy-midi1', 1), port('alsa-sequencer-client', 'midi1-in-ump', 1)]) {
    it('keeps ' + transport.osProtocol + ' explicit across direct, worker and reconnect paths', async () => {
      const closed = [], devices = [1, 2].map(endpointToken => ({ endpointToken, direction: 'output', name: 'Twin',
        transport, groupMask: 1, reconnectKey: 'k'.repeat(2047) + endpointToken }));
      let opened = { ...transport, osProtocol: 'midi2' }, serial = 0;
      const client = { session: 1, state: 'connected', capabilities: { selectedApi: transport.api }, clockStatus: () => ({}), now: () => 0, subscribe: () => () => {},
        enumerate: async () => ({ inventoryEpoch: 2, endpoints: devices }),
        open: async ({ endpointToken }) => ({ grant: ++serial, endpointToken, session: 1, direction: 'output', groupMask: 1, permissions: 0, transport: opened }),
        closeGrant: async grant => { closed.push(grant); return { grant, nativeCloseConfirmed: true }; }, disconnect() {} };
      const routes = createNativeMidiRoutes({ client });
      try {
        await routes.enumerate();
        const open = endpointToken => routes.open({ inventoryEpoch: 2, endpointToken, groupMask: 1 });
        const stale = await open(1).catch(error => error);
        expect(stale.message).to.include('differs from the reviewed device');
        expect(closed).to.deep.equal([1]);
        opened = transport;
        const { grant } = await open(1), twin = await open(2);
        expect(() => routes.bind({ grant, laneId: 'one', group: 0, channel: 0 })).to.throw('MIDI 1 endpoint');
        const request = { grant, protocol: 'midi2', laneIds: ['one', 'two'] };
        const refusal = await assignNativeWorkerLanes(routes, request).catch(error => error);
        expect(refusal.message).to.include('MIDI 1 endpoint');
        const result = await assignNativeWorkerLanes(routes, { ...request, protocol: 'midi1' });
        expect(result.map(row => row.route.protocol)).to.deep.equal(['midi1-in-ump', 'midi1-in-ump']);
        const saved = await routes.saveRouteIntent(result[0].route);
        const lanes = [{ id: 'one', nativeRouteIntent: { ...saved, protocol: 'midi2' } }];
        expect((await routes.previewReconnect(grant, lanes)).rows[0].status).to.equal('conflict');
        expect((await routes.previewReconnect(twin.grant, lanes)).rows[0].status).to.equal('different-device');
      } finally { await routes.dispose(); }
    });
  }
});
