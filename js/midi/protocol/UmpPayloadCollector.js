import { decodeUmpPacket } from './UmpPacketCodec.js';
const failure = (code, message) => Object.assign(new Error(message), { name: 'UmpPayloadError', code });

export function createUmpPayloadCollector({ maximumStreams = 32, onExpire = null, sysex8Capacity = () => maximumStreams, maximumChunks = 256, maximumMessageBytes = 65536, maximumTotalBytes = 1048576, maximumPackets = 8192, timeoutMs = 5000, now = () => performance.now() } = {}) {
  if (![maximumStreams, maximumChunks, maximumMessageBytes, maximumTotalBytes, maximumPackets, timeoutMs].every(value => Number.isSafeInteger(value) && value > 0) || typeof sysex8Capacity !== 'function' || maximumStreams > 256 || maximumChunks > 4096 || maximumMessageBytes > 1048576 || maximumTotalBytes > 8 * 1048576 || maximumPackets > 65536 || timeoutMs > 60000) throw new RangeError('Invalid UMP payload bounds.');
  const streams = new Map(); let totalBytes = 0, expired = 0, lastTime = -Infinity;
  const remove = key => { const prior = streams.get(key); if (prior) { totalBytes -= prior.bytes; streams.delete(key); } };
  const expire = at => { for (const [key, stream] of streams) if (at - stream.startedAt > timeoutMs) {
    remove(key); expired++;
    onExpire?.(Object.freeze({ ...stream.identity, bytes: stream.received ?? stream.bytes, packets: stream.packets }));
  } };
  // Each collector belongs to a single physical stream and connection epoch.
  // Chunk lengths include the 16-byte header and two bytes of packet framing.
  const acceptDataSet = (packet, at) => {
    const { group, dataSetId } = packet, key = 'mds:' + group + ':' + dataSetId;
    let stream = streams.get(key);
    const reject = (code, reason) => { remove(key); throw failure(code, reason); };
    if (packet.kind === 'mixed-data-set-header') {
      const { chunkIndex, chunks, validBytes, manufacturerId, deviceId, subId1, subId2 } = packet;
      if (!chunkIndex) {
        const bytes = stream?.received || 0, packets = (stream?.packets || 0) + 1;
        remove(key); return Object.freeze({ status: 'aborted', kind: 'mixed-data-set', group, dataSetId, bytes, packets });
      }
      const encoded = validBytes - 16, count = Math.ceil(encoded / 16), bytes = encoded - 2 * count;
      if (encoded < 0 || count > 4094 || count && bytes <= (count - 1) * 14 ||
          !chunks || chunks > maximumChunks || chunkIndex > chunks || !bytes && chunks > 1)
        reject('dataset-header', 'Invalid mixed data set chunk length or count.');
      const identity = { kind: 'mixed-data-set', group, dataSetId, manufacturerId, deviceId, subId1, subId2 };
      if (stream && (stream.remaining || stream.chunkIndex + 1 !== chunkIndex || stream.chunkCount !== chunks ||
          Object.keys(identity).some(field => stream.identity[field] !== identity[field])) || !stream && chunkIndex !== 1)
        reject('dataset-order', 'Mixed data set identity or chunk order changed.');
      if (!stream) {
        if (streams.size >= maximumStreams) reject('payload-capacity', 'Concurrent transfer capacity reached.');
        stream = { identity, chunkCount: chunks, chunks: [], startedAt: at, packets: 0, bytes: 0, received: 0 };
      }
      if (stream.packets + 1 + count > maximumPackets || stream.bytes + bytes > maximumMessageBytes || totalBytes + bytes > maximumTotalBytes)
        reject('payload-capacity', 'Mixed data set exceeds the collector capacity.');
      stream.chunkIndex = chunkIndex; stream.remaining = bytes; stream.packets++;
      stream.chunks.push(new Uint8Array(bytes)); stream.bytes += bytes; totalBytes += bytes;
      streams.set(key, stream);
    } else {
      if (!stream?.remaining) reject('dataset-order', 'Mixed data set payload without an active chunk.');
      const take = Math.min(14, stream.remaining);
      if (packet.payload.slice(take).some(Boolean)) reject('dataset-padding', 'Nonzero mixed data set padding.');
      const chunk = stream.chunks.at(-1);
      chunk.set(packet.payload.slice(0, take), chunk.length - stream.remaining);
      stream.received += take; stream.remaining -= take; stream.packets++;
    }
    if (stream.remaining || stream.chunkIndex !== stream.chunkCount)
      return Object.freeze({ status: 'partial', ...stream.identity, bytes: stream.received, packets: stream.packets });
    remove(key);
    const payload = stream.chunks.length === 1 ? stream.chunks[0] : new Uint8Array(stream.bytes);
    if (stream.chunks.length > 1) {
      let offset = 0;
      for (const chunk of stream.chunks) { payload.set(chunk, offset); offset += chunk.length; }
    }
    return Object.freeze({ status: 'complete', ...stream.identity, payload, packets: stream.packets, chunks: stream.chunkCount });
  };
  const layout = packet => {
    if (!packet?.known || !packet.dispatchable || !Array.isArray(packet.payload)) throw failure('unsupported-payload', 'Payload collection requires a validated known packet.');
    if (packet.kind === 'sysex7') return { key: `sysex7:${packet.group}`, payload: packet.payload, identity: { kind: packet.kind, group: packet.group } };
    if (packet.kind === 'sysex8') return { key: `sysex8:${packet.group}:${packet.streamId}`, payload: packet.payload, identity: { kind: packet.kind, group: packet.group, streamId: packet.streamId } };
    if (packet.kind === 'flex-data' && [1, 2].includes(packet.bank)) return { key: `flex:${packet.group}:${packet.address}:${packet.channel ?? '-'}:${packet.bank}:${packet.status}`, payload: packet.payload, text: true,
      identity: { kind: 'flex-text', group: packet.group, address: packet.address, ...(packet.channel == null ? {} : { channel: packet.channel }), bank: packet.bank, messageStatus: packet.status } };
    if (packet.kind === 'stream' && [3, 4, 18].includes(packet.status)) return { key: `stream:${packet.status}:${packet.status === 18 ? packet.payload[0] : '-'}`, payload: packet.status === 18 ? packet.payload.slice(1) : packet.payload, text: true,
      identity: { kind: 'stream-text', messageStatus: packet.status, ...(packet.status === 18 ? { functionBlock: packet.payload[0] } : {}) } };
    throw failure('unsupported-payload', 'This UMP packet has no supported multi-packet payload.');
  };
  return Object.freeze({
    accept(packet) {
      packet = decodeUmpPacket(packet?.words);
      const at = now(); if (!Number.isFinite(at) || at < lastTime) throw failure('collector-clock', 'Payload expiry requires monotonic receive time.'); lastTime = at; expire(at);
      if (packet.kind === 'mixed-data-set-header' || packet.kind === 'mixed-data-set-payload') return acceptDataSet(packet, at);
      const frame = layout(packet), format = packet.format; if (![0, 1, 2, 3].includes(format)) throw failure('payload-format', 'Invalid multipart format.');
      const previous = streams.get(frame.key);
      if ([0, 1].includes(format) ? !!previous : !previous) { remove(frame.key); throw failure('payload-order', 'Unexpected complete/start/continuation/end sequence.'); }
      if (packet.kind === 'sysex8' && !previous) {
        const limit = sysex8Capacity(packet.group);
        let active = 0;
        for (const row of streams.values()) if (row.identity.kind === 'sysex8' && row.identity.group === packet.group) active++;
        if (!Number.isInteger(limit) || limit <= active) throw failure('payload-capacity', 'No available SysEx8 stream for this group.');
      }
      const stream = previous || { identity: frame.identity, text: !!frame.text, chunks: [], bytes: 0, packets: 0, startedAt: at };
      if (packet.kind === 'flex-data' && stream.packets >= 32 || stream.bytes + frame.payload.length > maximumMessageBytes || totalBytes + frame.payload.length > maximumTotalBytes || stream.packets + 1 > maximumPackets || !previous && streams.size >= maximumStreams) { remove(frame.key); throw failure('payload-capacity', 'Multipart UMP data exceeds its admitted collector capacity.'); }
      if (frame.payload.some(byte => !Number.isInteger(byte) || byte < 0 || byte > (packet.kind === 'sysex7' ? 127 : 255))) { remove(frame.key); throw failure('payload-byte', 'Invalid multipart payload byte.'); }
      if (!previous) streams.set(frame.key, stream);
      if (frame.payload.length) stream.chunks.push(Uint8Array.from(frame.payload)); stream.bytes += frame.payload.length; stream.packets++; totalBytes += frame.payload.length;
      if (format !== 0 && format !== 3) return Object.freeze({ status: 'partial', ...stream.identity, bytes: stream.bytes, packets: stream.packets });
      try {
        const payload = new Uint8Array(stream.bytes); let offset = 0; for (const chunk of stream.chunks) { payload.set(chunk, offset); offset += chunk.length; }
        let text;
        if (stream.text) { let end = payload.length; while (end && !payload[end - 1]) end--; if (payload.subarray(0, end).includes(0)) throw failure('text-padding', 'Unexpected embedded UMP text terminator.'); text = new TextDecoder('utf-8', { fatal: true }).decode(payload.subarray(0, end)); }
        return Object.freeze({ status: 'complete', ...stream.identity, payload, ...(stream.text ? { text } : {}), packets: stream.packets });
      } finally { remove(frame.key); }
    },
    sweep() { const at = now(); if (!Number.isFinite(at) || at < lastTime) throw failure('collector-clock', 'Payload expiry requires monotonic receive time.'); lastTime = at; const before = expired; expire(at); return expired - before; },
    cancel({ group, streamId, dataSetId } = {}) {
      if (!Number.isInteger(group) || group < 0 || group > 15 || (streamId == null) === (dataSetId == null)) return false;
      const key = streamId == null ? 'mds:' + group + ':' + dataSetId : 'sysex8:' + group + ':' + streamId;
      if (!streams.has(key)) return false;
      remove(key); return true;
    },
    discardGroups(groupMask) { let removed = 0; for (const [key, stream] of streams) if (stream.identity.group != null && groupMask & 1 << stream.identity.group) { remove(key); removed++; } return removed; },
    reset() { streams.clear(); totalBytes = 0; expired = 0; lastTime = -Infinity; },
    diagnostics() { return Object.freeze({ streams: streams.size, retainedBytes: totalBytes, expired, maximumStreams, maximumMessageBytes, maximumTotalBytes }); }
  });
}
