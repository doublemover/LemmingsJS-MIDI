import { requireSynchronousResourceAcknowledgement } from '../../resources/ResourceRetirement.js';
import { captureProcgenCheckpointCooperative } from './ProcgenCheckpoint.js';
import { createProcgenRecoveryJournal, getProcgenRecoveryJournal } from './ProcgenRecoveryJournal.js';

export async function prepareProcgenRecoveryJournal(world, { resourceBudget, signal, isCurrent, onSlice } = {}) {
  const token = {}, bytes = Math.min(128 * 1048576, 8 * 1048576 + world.laneCount * 65536);
  // Charge one base allowance for bindings, terrain and envelope plus the
  // admitted graph pages. Keep the existing graph limit even on huge worlds.
  const page = 1048576, envelope = 8 * page;
  let reservedBytes = envelope;
  const resize = next => resourceBudget?.reserve({ token, owner: 'recovery-base', category: 'candidate', bytes: next, pinned: true, reloadable: false });
  resize(reservedBytes);
  const admitGraph = required => {
    const next = envelope + Math.ceil(required / page) * page;
    if (next > reservedBytes) { resize(next); reservedBytes = next; }
    return reservedBytes - envelope;
  };
  let published = null;
  const started = performance.now(), captureStats = { slices: 0, maximumSliceMs: 0, elapsedMs: 0 };
  try {
    const checkpoint = await captureProcgenCheckpointCooperative(world, { signal, isCurrent, sliceMs: 2, maxGraphBytes: bytes, admitGraph, onSlice: slice => { captureStats.slices++; captureStats.maximumSliceMs = Math.max(captureStats.maximumSliceMs, slice.durationMs); onSlice?.(slice); } });
    captureStats.elapsedMs = performance.now() - started; captureStats.reservedBytes = reservedBytes; captureStats.graphBytes = checkpoint.graph.estimatedBytes;
    signal?.throwIfAborted(); if (!isCurrent()) throw new Error('Recovery base source was replaced.');
    const previous = getProcgenRecoveryJournal(world);
    const current = createProcgenRecoveryJournal(world, checkpoint, { resourceBudget, baseToken: token, replace: previous, captureStats: Object.freeze(captureStats) });
    published = current; previous?.dispose(); return current;
  } catch (error) { if (published) error.publishedRecovery = published; else try { requireSynchronousResourceAcknowledgement(resourceBudget?.release({ token, owner: 'recovery-base' }), 'Unpublished recovery base'); } catch (retirementError) { error.retirementError = retirementError; } throw error; }
}
