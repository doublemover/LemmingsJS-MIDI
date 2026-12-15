import { BinaryReader } from '../../data/BinaryReader.js';
import { getApplicationBuild } from '../../runtime/ActiveExecutionIdentity.js';
import { GROUND_DECODE_VERSION, hydrateGroundAssets, estimateGroundAssetDecodePeakBytes } from './GroundAssetDecode.js';
import { sharedContentJobs } from './SharedContentJobs.js';

// Count the producer at input preparation, once per actual decode, regardless
// of the number of waiting worlds. No asset handles or source identities escape.
const activity = new WeakMap();
const counters = owner => {
  if (!activity.has(owner)) activity.set(owner, { requests: 0, prepared: 0, inputBytes: 0, delivered: 0, released: 0 });
  return activity.get(owner);
};
export const groundAssetActivity = owner => Object.freeze({ ...counters(owner) });

export async function acquireSharedGroundAssets({ ground, vgagr, steelIds, signal, budgetAdapter, contentJobs = sharedContentJobs, onProgress } = {}) {
  signal?.throwIfAborted();
  const counts = counters(budgetAdapter || contentJobs); counts.requests++;
  const identity = JSON.stringify({ version: GROUND_DECODE_VERSION, build: getApplicationBuild()?.closureDigest || 'source-realm',
    ground: ground.source, vgagr: vgagr.source, steelIds });
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
  const contentHash = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
  signal?.throwIfAborted();
  const groundPin = new BinaryReader(ground.reader), vgaPin = new BinaryReader(vgagr.reader);
  let pinsReleased = false;
  const releasePins = () => {
    if (pinsReleased) return; pinsReleased = true;
    const failures = [];
    for (const reader of [groundPin, vgaPin]) try { reader.release(); } catch (error) { failures.push(error); }
    if (failures.length) throw new AggregateError(failures, 'Ground source pin retirement failed.');
  };
  let pending;
  try {
    pending = contentJobs.acquire({ kind: 'asset-decode', contentHash, decoderVersion: GROUND_DECODE_VERSION,
      inputBytes: groundPin.length + vgaPin.length, estimatedPeakBytes: estimateGroundAssetDecodePeakBytes(groundPin.copyBytes(), vgaPin.length), maxBytes: 16 * 1048576, priority: 'interactive',
      signal, budgetAdapter, onProgress, releasePreparedInput: releasePins,
      prepareInput() {
        counts.prepared++; counts.inputBytes += groundPin.length + vgaPin.length;
        try { return { version: GROUND_DECODE_VERSION, ground: { ...ground.source, bytes: groundPin.copyBytes() },
          vgagr: { ...vgagr.source, bytes: vgaPin.copyBytes() }, steelIds: steelIds.slice() }; }
        finally { releasePins(); }
      } });
  } catch (error) { releasePins(); throw error; }
  const job = await pending;
  try {
    let assets = hydrateGroundAssets(job.value); counts.delivered++;
    return Object.freeze({ get value() { job.value; return assets; }, receipt: job.receipt, signal: job.signal, release() { const released = job.release(); if (assets) counts.released++; assets = null; return released; }, retirementState: job.retirementState });
  } catch (error) { job.release(); throw error; }
}
