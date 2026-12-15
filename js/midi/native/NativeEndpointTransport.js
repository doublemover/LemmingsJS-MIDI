export const NETWORK_MIDI2_TRANSPORT_SOURCE = 'https://github.com/microsoft/MIDI/blob/d3947a3c3732108b0475b14054f93a078dc3c7d5/src/in-box/Transport/UdpNetworkMidi2Transport/net2udp_transport_defs.h';
export const OS_NETWORK_MIDI2_CONSENT = 'reviewed-os-managed-network-session-with-unverified-authentication';
const NETWORK_ID = 'c95dcd1f-cde3-4c2d-913c-528cb8a4cbe6';
const UMP_BACKENDS = new Map([[4096, 'alsa-raw-ump'], [4097, 'alsa-seq-ump'], [4098, 'coremidi-ump'], [4103, 'pipewire-ump']]);
export function inspectNativeEndpointTransport(endpoint) {
  const value = endpoint?.transport;
  if (value?.source === 'libremidi-ump') {
    const code = UMP_BACKENDS.get(value.api);
    if (!code || code !== value.code || value.sessionOwner !== 'os') return Object.freeze({ kind: 'unidentified-native-transport', evidence: 'unknown-backend', sessionOwner: 'unknown' });
    const observed = Object.hasOwn(value, 'osProtocol') || Object.hasOwn(value, 'protocolSource') || Object.hasOwn(value, 'mappedGroup');
    if (observed) {
      const core = code === 'coremidi-ump' && value.protocolSource === 'coremidi-endpoint' &&
        ['midi1', 'midi2'].includes(value.osProtocol) && value.mappedGroup === 0;
      const seq = code === 'alsa-seq-ump' && value.protocolSource === 'alsa-sequencer-client' &&
        ['legacy-midi1', 'midi1-in-ump', 'midi2'].includes(value.osProtocol) &&
        Number.isInteger(value.mappedGroup) && value.mappedGroup >= 0 && value.mappedGroup <= 16;
      if (!core && !seq) return Object.freeze({ kind: 'unidentified-native-transport', evidence: 'invalid-protocol-observation', sessionOwner: 'unknown' });
    }
    return Object.freeze({ kind: 'os-managed-native-transport', id: String(value.api), code, sessionOwner: 'os',
      ...(observed ? { protocolSource: value.protocolSource, osProtocol: value.osProtocol, mappedGroup: value.mappedGroup } : {}),
      scheduling: 'companion-deadline', translation: 'unknown', receiverProtocol: 'unknown', evidence: 'matched-ump-port-api' });
  }
  if (value?.source !== 'windows-midi-services' || value.sessionOwner !== 'os' || typeof value.id !== 'string' || value.id.length > 128 || typeof value.code !== 'string' || value.code.length > 64 || /[\x00-\x1f\x7f]/.test(value.id + value.code)) return Object.freeze({ kind: 'unidentified-native-transport', evidence: 'no-verified-os-transport-identity', sessionOwner: 'unknown' });
  const id = value.id.replace(/^\{(.+)\}$/, '$1').toLowerCase(), network = id === NETWORK_ID && value.code === 'NET2UDP';
  return Object.freeze({ kind: network ? 'os-managed-network-midi2' : 'os-managed-native-transport', id, code: value.code, sessionOwner: 'os', evidence: 'windows-midi-services-transport-supplied-identity',
    ...(network ? { standard: 'M2-124', applicationUdp: false, authentication: 'unverified-by-pinned-endpoint-api', encryption: 'unverified', sessionApproval: 'external-os-setup-required', peerAddress: null, roundTripMs: null, lossRate: null, reconnect: 'OS-session-policy;new-app-grant-and-current-endpoint-negotiation-required', qualification: 'independent-peer-and-wired-wifi-timing-pending' } : {}) });
}
export function assertNativeTransportGrant(endpoint, options = {}) {
  const transport = inspectNativeEndpointTransport(endpoint);
  const raw = endpoint?.transport;
  if (raw?.source === 'windows-midi-services' && (transport.kind === 'unidentified-native-transport' ||
      transport.kind !== 'os-managed-network-midi2' && (transport.id === NETWORK_ID || transport.code?.toUpperCase() === 'NET2UDP')))
    throw new Error('Refresh devices. The Windows transport identity is incomplete or contradictory.');
  if (endpoint?.transport?.source === 'libremidi-ump' && transport.kind !== 'os-managed-native-transport')
    throw new Error('Choose an endpoint from the selected native UMP backend.');
  if (transport.mappedGroup && (endpoint.groupMask !== 1 << (transport.mappedGroup - 1) ||
      options.groupMask != null && (options.groupMask & ~endpoint.groupMask)))
    throw new Error('Choose only the ALSA port’s mapped UMP group ' + transport.mappedGroup + '.');
  if (transport.kind === 'os-managed-network-midi2' && (options.networkConsent !== OS_NETWORK_MIDI2_CONSENT || options.requiresAuthentication === true)) throw new Error('Review and approve this OS-managed Network MIDI 2 session explicitly. This pinned endpoint adapter cannot verify password authentication or encryption; an authentication-required route is unavailable.');
  return transport;
}

export const nativeMidi1Only = transport => ['legacy-midi1', 'midi1-in-ump', 'midi1'].includes(transport?.osProtocol);

export function nativePortDescription(transport) {
  if (transport?.evidence !== 'matched-ump-port-api') return '';
  const group = transport.mappedGroup ? ' Mapped UMP group ' + transport.mappedGroup + '.' : '';
  const endpoint = transport.protocolSource === 'alsa-sequencer-client' ? 'ALSA client' : 'CoreMIDI endpoint';
  const observed = nativeMidi1Only(transport)
    ? endpoint + ' reports ' + ({ 'legacy-midi1': 'legacy MIDI 1', 'midi1-in-ump': 'MIDI 1 in UMP', midi1: 'MIDI 1' })[transport.osProtocol] +
      '. Conversion may reduce precision. Choose MIDI1 in UMP for lane output.'
    : transport.osProtocol === 'midi2' ? endpoint + ' reports MIDI 2. End-to-end precision is unverified.'
      : 'OS protocol and conversion are unknown.';
  return transport.code + ' · ' + observed + group + ' Companion deadlines. Receiver support is unverified.' +
    (transport.code === 'alsa-raw-ump' ? ' Raw access may exclude other clients.' : '');
}
