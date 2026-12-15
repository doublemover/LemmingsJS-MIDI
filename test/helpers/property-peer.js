import { createPropertyClient } from '../../js/midi/native/PropertyClient.js';

// Independent in-memory PE responder. Encode ASCII fields directly and
// inspect the actual protocol requests emitted by the initiator.
export const turn = () => new Promise(done => setImmediate(done));
export const ascii = value => Array.from(new TextEncoder().encode(JSON.stringify(value)));
export function propertyPeer({ maximum = 2 } = {}) {
  const messages = [], identity = { epoch: 4, connectionEpoch: 3, inputGrant: 7, outputGrant: 8, group: 5, localMuid: 17 };
  let wire = 0, now = 100, receive, changed, routeChange, revision = 1;
  const peer = { messages, identity, faults: [], cancelled: [], holds: new Set(),
    advance(ms) { now += ms; }, unplug() { identity.epoch++; changed(); },
    event(message, group = 5) { receive({ kind: 'ci', epoch: 4, group, message: { sourceMuid: 42, destinationMuid: 17, scope: 127, ...message } }); },
    reply(requestId, payload, header = { status: 200 }, extra = {}) {
      peer.event({ subtype: 53, requestId, totalChunks: 1, chunkNumber: 1, headerData: ascii(header),
        propertyData: payload == null ? [] : ascii(payload), ...extra });
    },
    async init(resources = null) {
      const pending = peer.client.negotiate();
      peer.event({ subtype: 49, maximumRequests: maximum, peVersionMajor: 0, peVersionMinor: 0 });
      await pending;
      if (resources) { const read = peer.client.get('ResourceList'); peer.reply(0, resources); await read; }
      await turn();
    }
  };
  const ci = {
    state: () => ({ ...identity }), getPeer: id => id === 42 ? { version: 2, categories: 8, maximumMessageBytes: 256 } : null,
    subscribeProtocol(fn) { receive = fn; return () => { receive = null; }; },
    subscribe(fn) { changed = fn; return () => { changed = null; }; },
    async sendPropertyControl(id, request) {
      messages.push({ id, ...request });
      if (peer.onSend) return peer.onSend(request);
    }
  };
  const routes = {
    client: { capabilities: { ciPropertyCodecVersion: 1 }, session: 3, async cancelExecution(grant, execution) {
      peer.cancelled.push({ grant, execution });
      return peer.cancel ? peer.cancel(execution) : { kind: 'cancelled-execution' };
    } },
    isGrantActive: () => true, quarantineDeviceState: (_, reason) => peer.faults.push(reason),
    state: () => ({ revision, grants: [{ grant: 8, deviceRevision: revision, direction: 'output' }] }),
    holdForObservation(grant) { peer.holds.add(grant); return grant; }, releaseObservation(grant) { peer.holds.delete(grant); },
    async invalidateDeviceState() { revision++; routeChange(); },
    allocateExecutionEpoch: () => ++wire,
    subscribe(fn) { routeChange = fn; return () => { routeChange = null; }; }
  };
  peer.client = createPropertyClient({ ci, routes, peerMuid: 42, now: () => now });
  return peer;
}
