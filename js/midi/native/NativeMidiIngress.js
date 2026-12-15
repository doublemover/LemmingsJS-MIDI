import { inspectNativeEndpointTransport } from './NativeEndpointTransport.js';
import { createIncomingJrContext } from './IncomingJrContext.js';
import { decodeUmpPacket, UMP_WORD_COUNTS } from '../protocol/UmpPacketCodec.js';
import { createUmpPayloadCollector } from '../protocol/UmpPayloadCollector.js';

const safe = value => Number.isSafeInteger(value) && value >= 0;
const signedTimestamp = value => {
  if (typeof value !== 'string' || !/^-?(0|[1-9][0-9]{0,18})$/.test(value)) throw new Error('Invalid native signed timestamp');
  const integer = BigInt(value); if (integer < -9223372036854775808n || integer > 9223372036854775807n) throw new Error('Native timestamp exceeds int64'); return value;
};
const classification = packet => {
  if (packet.kind === 'sysex7' || packet.messageType === 5) return 'control-plane';
  if (packet.kind === 'stream' || packet.kind === 'utility') return 'endpoint-control';
  if (packet.kind === 'flex-data') return 'metadata';
  if (packet.kind === 'system') return packet.status === 'activeSense' ? 'sensing' : ['clock', 'start', 'continue', 'stop', 'songPosition'].includes(packet.status) ? 'timing' : 'system';
  if (packet.kind === 'midi1-channel-voice' || packet.kind === 'midi2-channel-voice') return 'channel-observation';
  return 'framing-only';
};
const permitted = (packet, owner) => {
  const type = packet.words[0] >>> 28;
  if (type === 0 || type === 15) return !!(owner.permissions & 8);
  if (!(owner.groupMask & 1 << (packet.words[0] >>> 24 & 15))) return false;
  if (packet.kind === 'sysex7' || type === 5) return !!(owner.permissions & 1);
  if (packet.kind === 'system') { if (packet.status === 'activeSense') return !!(owner.permissions & 4); if (['clock', 'start', 'continue', 'stop'].includes(packet.status)) return !!(owner.permissions & 2); }
  return true;
};
export function createNativeMidiIngress({ now = () => performance.now(), maximumGrants = 64, maximumTraceWords = 8192, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const grants = new Map(), listeners = new Set(), history = [];
  let subscribers = [];
  let nextTransfer = 0, traceWords = 0, received = 0, losses = 0, omitted = 0, retired = false, lastObservation = null, lastTransfer = null;
  const emit = (value, current = null) => {
    const message = Object.freeze(value);
    for (const listener of subscribers) {
      if (current && !current()) break;
      if (listeners.has(listener)) try { listener(message); } catch {}
    }
  };
  const transferKey = message => message.group + (message.streamId == null ? '/mds/' + message.dataSetId : '/sysex8/' + message.streamId);
  const transfer = (owner, message, status, reason = null) => {
    const key = transferKey(message), prior = owner.transfers.get(key);
    const transferId = prior?.transferId ?? message.transferId ?? ++nextTransfer;
    lastTransfer = Object.freeze({ transferId, grant: owner.grant, connectionEpoch: owner.session, ingressEpoch: owner.epoch,
      group: message.group, kind: message.kind, streamId: message.streamId ?? null, dataSetId: message.dataSetId ?? null,
      bytes: message.payload?.length ?? message.bytes ?? 0, status, reason, direction: 'input', playable: false });
    if (status === 'receiving') owner.transfers.set(key, lastTransfer);
    else owner.transfers.delete(key);
    emit({ event: 'native-transfer', grant: owner.grant, session: owner.session, transfer: lastTransfer });
  };
  const loss = (owner, reason) => {
    if (owner.sensingTimer != null) clearTimer(owner.sensingTimer);
    owner.sensingTimer = null; owner.sensingDeadline = null;
    // After a broken bracket, delayed state packets cannot be distinguished from live input.
    owner.isolatedLossMask |= owner.claim?.groupMask ?? 0;
    const abandoned = [...owner.transfers.values()];
    owner.transfers.clear(); owner.expired.length = 0;
    owner.collector.reset(); owner.jr.reset(reason); owner.epoch++; owner.claim = null; losses++;
    for (const message of abandoned) transfer(owner, message, 'failed', reason);
    emit({ event: 'ingress-loss', session: owner.session, grant: owner.grant, ingressEpoch: owner.epoch, reason });
  };
  // Observe host time independently of opaque driver timestamps. Only an
  // actually delivered Active Sensing byte arms this grant's watchdog.
  const observeSensing = (owner, time) => {
    if (owner.sensingDeadline != null && time > owner.sensingDeadline) {
      const gap = time - owner.lastObservedMs > 600;
      owner.sensingReason = gap ? 'native-host-observation-gap' : 'native-active-sensing-expired';
      loss(owner, owner.sensingReason);
    }
    owner.lastObservedMs = time;
  };
  const scheduleSensing = owner => {
    if (owner.sensingTimer != null || owner.sensingDeadline == null || retired || grants.get(owner.grant) !== owner) return;
    const epoch = owner.epoch;
    owner.sensingTimer = setTimer(() => {
      if (retired || owner.epoch !== epoch || grants.get(owner.grant) !== owner) return;
      owner.sensingTimer = null;
      observeSensing(owner,now());
      scheduleSensing(owner);
    },Math.max(1,Math.ceil(owner.sensingDeadline-now()+1)));
    owner.sensingTimer?.unref?.();
  };
  const flushExpired = owner => {
    if (!owner.expired.length) return;
    const expired = owner.expired.splice(0);
    // Data128 transfer IDs are independent. Only protocols without a separate
    // transfer identity need a grant-wide loss boundary on expiry.
    if (expired.some(message => message.streamId == null && message.dataSetId == null)) {
      loss(owner, 'multipart-input-timeout'); return;
    }
    for (const message of expired) transfer(owner, message, 'failed', 'multipart-input-timeout');
  };
  const retain = event => {
    history.push(event); traceWords += event.packet.wordCount;
    while (history.length > 1024 || traceWords > maximumTraceWords) { const old = history.shift(); traceWords -= old.packet.wordCount; omitted++; }
  };
  return Object.freeze({
    scope(grant) { const owner = grants.get(grant); return owner ? Object.freeze({ session: owner.session, grant: owner.grant, ingressEpoch: owner.epoch, groupMask: owner.groupMask, permissions: owner.permissions, jr: owner.jr.state(), sensingDeadline: owner.sensingDeadline, sensingReason: owner.sensingReason }) : null; },
    register(receipt) {
      if (retired || receipt.direction !== 'input' || !safe(receipt.grant) || !receipt.grant || !safe(receipt.session) || !receipt.session || !Number.isInteger(receipt.groupMask) || receipt.groupMask < 0 || receipt.groupMask > 65535 || !Number.isInteger(receipt.permissions) || receipt.permissions < 0 || receipt.permissions > 15 || grants.size >= maximumGrants || grants.has(receipt.grant)) throw new Error('Invalid native ingress grant');
      const owner = { transport: inspectNativeEndpointTransport(receipt), sensingTimer: null, sensingDeadline: null, sensingReason: null, lastObservedMs: now(), blocks: receipt.endpointMetadata?.functionBlocks || [], transfers: new Map(), expired: [], session: receipt.session, grant: receipt.grant, groupMask: receipt.groupMask, permissions: receipt.permissions, timestampMode: receipt.timestampMode, originalGroupMask: receipt.originalGroupMask ?? receipt.groupMask,
        epoch: 1, nextSequence: null, claim: null, isolatedLossMask: 0, jr: createIncomingJrContext({ configured: receipt.endpointMetadata?.activeExtensions == null ? null : !!(receipt.endpointMetadata.activeExtensions & 1), evidence: receipt.endpointMetadata?.source || 'unknown' }), collector: createUmpPayloadCollector({ maximumStreams: 32, maximumMessageBytes: 65536, maximumTotalBytes: 131072, maximumPackets: 8192, timeoutMs: 5000, now, onExpire: message => owner.expired.push(message),
          sysex8Capacity(group) {
            const matches = owner.blocks.filter(block => block.active && block.direction & 2 && group >= block.firstGroup && group < block.firstGroup + block.groupCount);
            if (!matches.length) return owner.blocks.length ? 0 : 1;
            if (matches.length !== 1 || matches[0].midi1) return 0;
            return Math.min(16, matches[0].maximumSysex8Streams);
          } }) };
      grants.set(receipt.grant, owner);
    },
    updateGroups(grant, groupMask, { revalidated = false, endpointMetadata = null } = {}) {
      const owner = grants.get(grant); if (!owner || !Number.isInteger(groupMask) || groupMask < 0 || groupMask > 65535 || groupMask & ~owner.originalGroupMask || !revalidated && groupMask & ~owner.groupMask) throw new Error('Invalid native input group revision');
      if (endpointMetadata?.functionBlocks) owner.blocks = endpointMetadata.functionBlocks;
      const removed = owner.groupMask & ~groupMask; owner.groupMask = groupMask; owner.collector.discardGroups(removed);
      if (removed) { for (const message of [...owner.transfers.values()]) if (removed & 1 << message.group) transfer(owner, message, 'cancelled', 'group retired'); if (owner.claim && owner.claim.groupMask & removed) { owner.isolatedLossMask |= owner.claim.groupMask; owner.claim = null; } emit({ event: 'ingress-groups-retired', session: owner.session, grant, groupMask: removed, reason: 'endpoint-group-layout-changed' }); }
    },
    cancelTransfer(grant, identity) {
      const owner = grants.get(grant);
      if (!owner || owner.epoch !== identity?.ingressEpoch || owner.session !== identity.connectionEpoch || identity.grant !== grant) return false;
      const current = owner.transfers.get(transferKey(identity));
      if (!current || current.transferId !== identity.transferId || !owner.collector.cancel(current)) return false;
      transfer(owner, current, 'cancelled'); return true;
    },
    configureJr(grant, enabled, evidence) { const owner = grants.get(grant); if (!owner) throw new Error('Choose a current incoming JR scope'); owner.jr.configure(enabled, evidence); },
    revoke(grant, reason = 'input-grant-retired') { const owner = grants.get(grant); if (!owner) return; grants.delete(grant); loss(owner, reason); },
    clearGrants(reason = 'native-connection-retired') { const previous = [...grants.values()]; grants.clear(); for (const owner of previous) loss(owner, reason); },
    markLoss({ grant, session, reason = 'native-input-loss' }) { const owner = grants.get(grant); if (owner && owner.session === session) { loss(owner, reason); } },
    acceptColumns(row) {
      const owner = grants.get(row.grant); if (retired || !owner || row.session !== owner.session) return false;
      if (owner.delivering) { owner.interrupted = true; return false; }
      let prepared;
      try {
        const count = row.sourceTimestampNs?.length;
        if (!Array.isArray(row.sourceTimestampNs) || !safe(row.firstSequence) || !safe(row.firstSequence + count) || !Number.isInteger(count) || count < 1 || count > 64 || !Array.isArray(row.words) || row.words.length > 256 ||
            !Array.isArray(row.offsets) || row.offsets.length !== count + 1 || row.offsets[0] !== 0 || row.offsets[count] !== row.words.length ||
            !Array.isArray(row.arrivalMonoUs) || row.arrivalMonoUs.length !== count || !Array.isArray(row.dispatchable) || row.dispatchable.length !== count) throw new Error('Native ingress column capacity or shape');
        prepared = [];
        for (let index = 0; index < count; index++) {
          const start = row.offsets[index], end = row.offsets[index + 1];
          if (!safe(start) || !safe(end) || end <= start || end - start !== UMP_WORD_COUNTS[row.words[start] >>> 28] || !safe(row.arrivalMonoUs[index]) || ![0, 1].includes(row.dispatchable[index])) throw new Error('Native ingress packet boundary');
          const packet = decodeUmpPacket(row.words.slice(start, end)); if (!permitted(packet, owner)) throw new Error('Native packet exceeds input grant');
          prepared.push({ packet, sourceTimestampNs: signedTimestamp(row.sourceTimestampNs[index]), arrivalMonoUs: row.arrivalMonoUs[index], dispatchable: !!row.dispatchable[index] && packet.dispatchable });
        }
      } catch (error) { loss(owner, error.message); return false; }
      // A repeated or overlapping transport batch must never replay attacks.
      if (owner.nextSequence != null && row.firstSequence < owner.nextSequence) {
        if (row.firstSequence + prepared.length > owner.nextSequence) {
          owner.nextSequence = row.firstSequence + prepared.length;
          loss(owner, 'native-packet-sequence-overlap');
        }
        return false;
      }
      owner.delivering = true;
      try {
        if (owner.nextSequence != null && row.firstSequence !== owner.nextSequence) loss(owner, 'native-packet-sequence-gap');
        owner.nextSequence = row.firstSequence + prepared.length;
        observeSensing(owner, now());
        if (grants.get(row.grant) !== owner || owner.interrupted || retired) return false;
        const epoch = owner.epoch, current = () => !retired && !owner.interrupted && grants.get(row.grant) === owner && owner.epoch === epoch;
        for (let index = 0; index < prepared.length; index++) {
          if (!current()) return false;
          const entry = prepared[index];
          if (!permitted(entry.packet, owner)) { loss(owner, 'native-grant-changed-during-delivery'); return false; }
          const category = entry.dispatchable ? classification(entry.packet) : 'framing-only';
          const jrTiming = owner.jr.observe(entry.packet, entry.arrivalMonoUs);
          const event = Object.freeze({ event: 'native-packet', session: owner.session, grant: owner.grant, ingressEpoch: owner.epoch, sequence: row.firstSequence + index, packet: entry.packet,
            category, dispatchable: entry.dispatchable, playable: false, sourcePrecision: 'unknown', backendConversion: 'not-proven-unmodified',
            ...(owner.transport.osProtocol ? { osProtocol: owner.transport.osProtocol, protocolSource: owner.transport.protocolSource } : {}),
            sourceTimestampNs: entry.sourceTimestampNs, sourceClockDomain: owner.timestampMode || 'backend-unqualified', arrivalMonoUs: entry.arrivalMonoUs,
            arrivalClockDomain: 'companion-steady-microseconds', jrTiming, observedHostMs: now() });
          if (entry.dispatchable && (category === 'sensing' || owner.sensingDeadline !== null)) {
            owner.sensingDeadline = event.observedHostMs + 300;
            owner.sensingReason = null; scheduleSensing(owner);
          }
          received++; lastObservation = Object.freeze({ grant: owner.grant, sequence: event.sequence, category, sourceTimestampNs: event.sourceTimestampNs, sourceClockDomain: event.sourceClockDomain, jrTiming: jrTiming ? Object.freeze({ status: jrTiming.status, reason: jrTiming.reason, epoch: jrTiming.epoch }) : null }); retain(event);
          if (entry.dispatchable && (category === 'control-plane' || entry.packet.kind === 'flex-data' && [1, 2].includes(entry.packet.bank) || entry.packet.kind === 'stream' && [3, 4, 18].includes(entry.packet.status))) {
            try {
              let complete;
              try { complete = owner.collector.accept(entry.packet); }
              finally { flushExpired(owner); }
              if (!current()) return false;
              if (entry.packet.messageType === 5) {
                transfer(owner, complete, complete.status === 'complete' ? 'received' : complete.status === 'partial' ? 'receiving' : 'cancelled');
                if (!current()) return false;
              }
              if (complete.status === 'complete') emit({ event: 'native-payload', session: owner.session, grant: owner.grant, ingressEpoch: owner.epoch, category,
                sourceTimestampNs: event.sourceTimestampNs, arrivalMonoUs: event.arrivalMonoUs, jrTiming: event.jrTiming, message: Object.freeze({ ...complete, payload: Object.freeze(Array.from(complete.payload)) }), playable: false }, current);
            } catch (error) {
              if (entry.packet.messageType === 5) {
                transfer(owner, entry.packet, 'failed', error.message);
              } else loss(owner, error.message);
              continue;
            }
          }
          if (!current()) return false;
          if (owner.isolatedLossMask & 1 << entry.packet.group && (category === 'channel-observation' || entry.packet.kind === 'system')) continue;
          if (owner.claim && owner.claim.groupMask & 1 << entry.packet.group && (category === 'channel-observation' || entry.packet.kind === 'system' && ['quarterFrame', 'songPosition', 'songSelect'].includes(entry.packet.status))) {
            const claim = owner.claim; if (now() > claim.deadline || ++claim.packets > claim.maximumPackets) loss(owner, 'isolated-observation-capacity-or-timeout');
            else { try { claim.consume(Object.freeze({ ...event, category: 'isolated-state-observation', observationToken: claim.token })); } catch { loss(owner, 'isolated-observation-consumer-failed'); } }
          } else emit(event, current);
        }
        return !owner.interrupted;
      } finally {
        owner.delivering = false;
        if (owner.interrupted) {
          owner.interrupted = false;
          if (grants.get(row.grant) === owner) loss(owner, 'native-input-delivery-interrupted');
        }
      }
    },
    claimObservations(grant, { token, consume, quiescent, timeoutMs = 2000, maximumPackets = 1024, groupMask = 65535 }) {
      const owner = grants.get(grant);
      if (!owner || owner.claim || quiescent !== true || typeof token !== 'string' || !token || token.length > 128 || typeof consume !== 'function' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 5000 || !Number.isSafeInteger(maximumPackets) || maximumPackets < 1 || maximumPackets > 4096) throw new Error('An explicit quiescent observation scope is required');
      if (!Number.isInteger(groupMask) || groupMask < 1 || groupMask > 65535) throw new Error('Invalid isolated observation groups');
      if (owner.isolatedLossMask & groupMask) throw new Error('Reopen the affected input after an interrupted device report');
      if ((owner.groupMask & groupMask) !== groupMask) throw new Error('The selected input groups are unavailable');
      owner.claim = { token, consume, groupMask, deadline: now() + timeoutMs, maximumPackets, packets: 0 }; return Object.freeze({ grant, session: owner.session, ingressEpoch: owner.epoch, token });
    },
    releaseObservations(scope) { const owner = grants.get(scope?.grant); if (!owner || owner.session !== scope.session || owner.epoch !== scope.ingressEpoch || owner.claim?.token !== scope.token) return false; owner.claim = null; return true; },
    poll() {
      for (const owner of [...grants.values()]) {
        if (grants.get(owner.grant) !== owner) continue;
        observeSensing(owner,now());
        if (grants.get(owner.grant) !== owner) continue;
        if (owner.claim && now() > owner.claim.deadline) loss(owner, 'isolated-observation-timeout');
        owner.collector.sweep(); flushExpired(owner);
      }
    },
    subscribe(listener) { if (retired || typeof listener !== 'function' || listeners.size >= 32) throw new Error('Native input listener capacity'); listeners.add(listener); subscribers = [...listeners]; return () => { if (listeners.delete(listener)) subscribers = [...listeners]; }; },
    activeTransfers: () => Object.freeze([...grants.values()].flatMap(owner => [...owner.transfers.values()])),
    state: () => Object.freeze({ grants: grants.size, receivedPackets: received, losses, traceWords, omittedRecords: omitted, lastObservation, lastTransfer }),
    trace: () => Object.freeze({ schema: 'lemmings-native-input-trace/v1', sourcePrecision: 'unknown', timeMapping: 'original-native-domains-unmapped-to-score', jrInterpretation: 'bounded-read-only-sender-context-native-estimate-unqualified', omittedRecords: omitted, records: Object.freeze([...history]) }),
    dispose() { if (retired) return; retired = true; for (const owner of grants.values()) loss(owner, 'native-input-owner-retired'); grants.clear(); listeners.clear(); subscribers = []; history.length = traceWords = 0; }
  });
}
