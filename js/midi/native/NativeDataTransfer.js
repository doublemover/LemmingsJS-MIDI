// The only output schema is a fixed, non-commercial loopback ramp.
// There is no path from a received payload, file or user byte string to send.
const word = (bytes, offset) => ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
const packet = bytes => [word(bytes, 0), word(bytes, 4), word(bytes, 8), word(bytes, 12)];
export function* data128Packets({ kind, group, id, data, manufacturerId, deviceId, subId1, subId2 }) {
  const valid = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
  if (!valid(group, 15) || !(data instanceof Uint8Array) || data.length > 65536 || !valid(id, kind === 'sysex8' ? 255 : 15))
    throw new RangeError('Invalid Data128 transfer identity or size.');
  if (kind === 'sysex8') {
    if (data.length < 2) throw new RangeError('SysEx8 needs a manufacturer identifier.');
    for (let at = 0; at < data.length; at += 13) {
      const size = Math.min(13, data.length - at), last = at + size === data.length;
      const format = at ? last ? 3 : 2 : last ? 0 : 1;
      const bytes = new Uint8Array(16);
      bytes.set([0x50 | group, (format << 4) | (size + 1), id]); bytes.set(data.subarray(at, at + size), 3);
      yield { words: packet(bytes), bytes: size };
    }
    return;
  }
  if (kind !== 'mixed-data-set' || ![manufacturerId, deviceId, subId1, subId2].every(value => valid(value, 65535)))
    throw new RangeError('Missing mixed data set schema fields.');
  const maximum = 4094 * 14, chunks = Math.max(1, Math.ceil(data.length / maximum));
  for (let i = 0; i < chunks; i++) {
    const from = i * maximum, size = Math.min(maximum, data.length - from), header = new Uint8Array(16);
    header.set([0x50 | group, 0x80 | id]);
    const view = new DataView(header.buffer);
    const fields = [16 + 2 * Math.ceil(size / 14) + size, chunks, i + 1, manufacturerId, deviceId, subId1, subId2];
    fields.forEach((value, index) => view.setUint16(2 + index * 2, value));
    yield { words: packet(header), bytes: 0 };
    for (let offset = 0; offset < size; offset += 14) {
      const body = data.subarray(from + offset, from + Math.min(size, offset + 14)), bytes = new Uint8Array(16);
      bytes.set([0x50 | group, 0x90 | id]); bytes.set(body, 2);
      yield { words: packet(bytes), bytes: body.length };
    }
  }
}

export function createNativeDataTransfer({ routes, yieldControl = () => new Promise(resolve => setTimeout(resolve, 0)), onChange = () => {} }) {
  let pending = null, latest = null, disposed = false;
  const publish = (job, status, reason = null) => {
    const receipt = latest = Object.freeze({ schema: 'lemmings-data128-ramp/v1', kind: job.kind, grant: job.grant, group: job.group,
      direction: 'output', connectionEpoch: job.session, manufacturerId: 125, id: 0, execution: job.execution,
      requestedBytes: job.requested, submittedBytes: job.sent, confirmedBytes: null, status, reason });
    try { onChange(latest); } catch { /* Consumers cannot control the transfer. */ }
    return receipt;
  };
  const run = async (job, owner, data) => {
    const current = () => !disposed && !job.cancelled && routes.client.session === job.session && routes.grantState(job.grant) === owner;
    const check = () => { if (!current()) throw new Error('Transfer cancelled or connection changed.'); };
    let status = 'submitted', reason = null, submitted = false;
    try {
      check(); await routes.prepareOutput(job.grant); check();
      for (const part of data128Packets({ kind: job.kind, id: 0, group: job.group, data, manufacturerId: 125, deviceId: 1, subId1: 1, subId2: 1 })) {
        check();
        const provenance = publish(job, 'sending'); check();
        submitted = true;
        let receipt;
        try {
          receipt = await routes.client.sendBatch({ grant: job.grant, execution: job.execution, words: part.words,
            priority: 2, targetTimeMs: routes.client.now() + 10, provenance });
        } catch (error) {
          const failure = error.receipt || { session: job.session, grant: job.grant, execution: job.execution,
            kind: 'error', acceptedWords: 0, acceptedPackets: 0, failedPacketUnconfirmed: error.notSubmitted !== true,
            submissionExtent: error.notSubmitted === true ? 'observed-prefix' : 'unobserved-batch', reason: error.message };
          routes.recordSubmission({ receipt: failure, words: part.words, provenance });
          throw error;
        }
        routes.recordSubmission({ receipt, words: part.words, provenance });
        if (receipt.session !== job.session || receipt.execution !== job.execution || receipt.grant !== job.grant ||
            receipt.kind !== 'driver-submitted' || receipt.acceptedWords !== 4 || receipt.failedPacketUnconfirmed) throw new Error('Native data packet was not fully submitted. Transfer stopped without retry.');
        job.sent += part.bytes;
        await yieldControl(); check();
      }
    } catch (error) { status = current() ? 'failed' : 'cancelled'; reason = error.message; }
    if (submitted && routes.client.session === job.session && routes.isGrantActive(job.grant)) {
      try {
        const receipt = await routes.client.cancelExecution(job.grant, job.execution);
        if (receipt.kind !== 'cancelled-execution' || receipt.cleanupUnconfirmedNotes || receipt.cleanupUnconfirmedControls)
          throw new Error('Transfer retirement is unconfirmed.');
      } catch (error) { status = 'failed'; reason = error.message; routes.quarantineDeviceState?.(job.grant, reason, job.session); }
    }
    if (status === 'submitted' && !current()) { status = 'cancelled'; reason = 'Transfer retired before completion.'; }
    pending = null; return publish(job, status, reason);
  };
  return Object.freeze({
    start({ grant, group, kind, confirmed = false } = {}) {
      const owner = routes.grantState(grant);
      if (disposed || pending || !confirmed || !Number.isInteger(group) || group < 0 || group > 15 ||
          !['sysex8', 'mixed-data-set'].includes(kind) || !owner?.virtual || owner.direction !== 'output' ||
          owner.connectionEpoch !== routes.client.session || owner.wireFormat !== 'ump' ||
          !(owner.permissions & 1) || !(owner.groupMask & 1 << group))
        throw new Error('Review a published virtual UMP output with explicit data permission. Physical sends require a supported resource schema.');
      const data = new Uint8Array(kind === 'sysex8' ? 258 : 256);
      if (kind === 'sysex8') data.set([0, 125]);
      for (let i = 0; i < 256; i++) data[data.length - 256 + i] = i;
      const job = { grant, group, kind, session: owner.connectionEpoch, requested: data.length, sent: 0,
        execution: routes.allocateExecutionEpoch(), cancelled: false };
      pending = job; job.task = Promise.resolve().then(() => run(job, owner, data)); publish(job, 'queued'); return job.task;
    },
    state: () => latest,
    cancel() { if (!pending) return false; pending.cancelled = true; return true; },
    dispose() { disposed = true; if (pending) pending.cancelled = true; return pending?.task || Promise.resolve(); }
  });
}
