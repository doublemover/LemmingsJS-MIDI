import { expect } from 'chai';
import { createHash } from 'node:crypto';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { CAUSAL_RENDER_SOURCES } from '../js/app/midi-ui/CausalTakeAudioRender.js';
import { renderCausalOwnedTake } from '../js/app/midi-ui/CausalOwnedRender.js';
import { decodeQualificationFloatWav } from '../js/midi/qualification/SoundQualificationWav.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { createProcgenCausalJournal } from '../js/app/procgen/workstation/ProcgenCausalJournal.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { compareCausalRecords, querySoundOnlyRevoice } from '../js/app/procgen/workstation/CausalTake.js';
import { inspectCausalTakeArchive, prepareCausalTakeArchive } from '../js/app/procgen/workstation/CausalTakeArchive.js';
import { createMemoryCausalStore } from './helpers/causalJournalStore.js';
import { createTestBackgroundJobs } from './helpers/background-worker.js';
import { authoredCausalTape } from './helpers/authoredCausalTape.js';

describe('recorded physical performance journey', function() {
  this.timeout(120000);
  it('preserves a thousand builder and crossing ticks through revoice, restart, export, inspection and replay', async () => {
    const masks = await loadProcgenMasks(), { storage } = createMemoryCausalStore(), jobs = createTestBackgroundJobs();
    const journal = createProcgenCausalJournal({ storage, jobs });
    try {
      const result = await authoredCausalTape({ journal, ticks: 1000, auditPerformance: true,
        createWorld: () => new ProcgenLaneWorld({ masks, laneCount: 2, seed: 42, assists: false }) });
      const { takeId, performance: audit } = result;
      expect(result.full.comparedBatches).to.equal(1000); expect(result.sourceUnchanged).to.equal(true);
      expect(result.full.actualContinuationHash).to.equal(result.expectedHash);
      expect(audit.movedGate).to.equal(true); expect(result.counts.TerrainWorkCommitted).to.be.greaterThan(0);
      expect(audit.actors.length).to.be.greaterThan(1); expect(audit.begins).to.equal(audit.ends); expect(audit.remaining).to.equal(0);
      const outputs = await journal.query({ takeId, kinds: ['sink-outcome'] });
      expect(outputs.records[0].payload.outcomes[0]).to.include({ intentId: audit.dropped, status: 'rejected' });
      const read = async patch => querySoundOnlyRevoice({ journal, takeId, soundPatch: { id: patch }, executionEpoch: 'review:' + patch, jobs });
      const first = await read('worklet-sine'), second = await read('worklet-pluck');
      expect(first.nextSequence).to.equal(null); expect(first.sourceComplete).to.equal(true);
      expect(first.intents).to.deep.equal(second.intents); expect(first.soundPatch).not.to.deep.equal(second.soundPatch);
      expect(first.intents.filter(intent => intent.kind === 'begin')).to.have.length(audit.begins);
      const render = async (revoice, engineId) => {
        const definition = CAUSAL_RENDER_SOURCES.find(source => source.id === engineId).definition;
        const [descriptor] = await describeNativeInstrumentEngines([{ engineId, engineVersion: 1, artifactHash: 'a'.repeat(64) }]);
        const output = await renderCausalOwnedTake({ revoice, definition, descriptor, startSeconds: 0, endSeconds: 2, sampleRate: 48000 },
          { yieldControl: async () => {} });
        const { bytes, manifest } = output.files[0], wave = decodeQualificationFloatWav(bytes);
        expect(manifest).to.include({ frames: 96000, takeId, sourceCanonicalHash: result.parentCanonicalHash });
        expect(wave.planes[0]).to.have.length(96000); expect(manifest.statistics.peak).to.be.greaterThan(0);
        return manifest;
      };
      const sine = await render(first, 'worklet-sine'), pluck = await render(second, 'worklet-pluck');
      expect(sine.causalOnsets.total).to.be.greaterThan(0); expect(sine.causalOnsets).to.eql(pluck.causalOnsets);
      expect(sine.pcmHash).not.to.equal(pluck.pcmHash);
      // The builder emits a one-shot with a same-tick semantic end. Its
      // physical release is already captured, while the DSP is still ringing.
      const end = first.intents.find(intent => intent.kind === 'end' && intent.terminationReason === 'one-shot');
      expect(end).to.exist;
      const endSeconds = (end.scoreTime.sourceTimeMs - first.boundary.state.sourceTimeMs + 1) / 1000;
      const [descriptor] = await describeNativeInstrumentEngines([{ engineId: 'worklet-sine', engineVersion: 1, artifactHash: 'a'.repeat(64) }]);
      const released = (await renderCausalOwnedTake({ revoice: first, definition: CAUSAL_RENDER_SOURCES.find(source => source.id === 'worklet-sine').definition,
        descriptor, startSeconds: 0, endSeconds, sampleRate: 48000, tail: { mode: 'bounded-natural', maxSeconds: 1 } }, { yieldControl: async () => {} })).files[0];
      const tail = decodeQualificationFloatWav(released.bytes).planes[0].subarray(Math.round(endSeconds * 48000));
      expect(released.manifest.tail.derivedBoundaryReleases).to.equal(0);
      expect(released.manifest).to.include({ takeId, sourceCanonicalHash: result.parentCanonicalHash });
      expect(tail.some(sample => Math.abs(sample) > 1e-6)).to.equal(true);
      expect(first.intents).to.deep.equal(second.intents);
      const emptyOnsets = first.intents.filter(i => i.kind === 'begin' && !i.sourceEventIds.length);
      expect(emptyOnsets).to.be.empty;
      const original = first.intents.map((intent, i) => ({ kind: 'musical-intents', sequence: i + 1, tick: intent.scoreTime.simTick, payload: intent }));
      const leaderOnly = original.filter(record => record.payload.actorId === audit.actors[0]);
      const callbackNow = original.map(record => ({ ...record, payload: { ...record.payload, scoreTime: { ...record.payload.scoreTime, sourceTimeMs: 99999999 } } }));
      expect(compareCausalRecords(original, leaderOnly).equal).to.equal(false);
      expect(compareCausalRecords(original, callbackNow).equal).to.equal(false);
      const { artifact } = await prepareCausalTakeArchive({ journal, storage, takeId, jobs });
      const lease = artifact.borrow(), digest = createHash('sha256'); let streamed = 0;
      async function* stream() { for await (const bytes of lease.openChunks()) { digest.update(bytes); streamed += bytes.byteLength; yield bytes; } }
      try {
        const inspection = await inspectCausalTakeArchive(stream(), { jobs });
        expect(inspection).to.include({ complete: true, takeId, canonicalHash: result.parentCanonicalHash, bytes: streamed });
        expect(inspection.inspection).to.deep.include({ paused: true, hardware: false, recording: false, thru: false });
        const replayDigest = createHash('sha256'), retry = artifact.borrow();
        try { for await (const piece of retry.openChunks()) replayDigest.update(piece); }
        finally { retry.release(); }
        expect(digest.digest('hex')).to.equal(replayDigest.digest('hex'));
      } finally { lease.release(); artifact.discard(); }
      const reopened = createProcgenCausalJournal({ storage, jobs });
      try { expect(await reopened.verify(takeId)).to.include({ status: 'complete', canonicalHash: result.parentCanonicalHash }); }
      finally { reopened.dispose?.(); }
    } finally { journal.dispose?.(); jobs.dispose(); }
  });
  it('never produces an onset from an empty completed batch', () => {
    const engine = createCausalMusicEngine({ getGraph: () => ({ version: 1, revision: 1, instruments: [
      { id: 'brick', sourceKind: 'TerrainWorkCommitted', pitchCents: 6000, velocity01: 1, role: 'builder', route: 'local' }
    ] }) });
    try {
      for (let tick = 1; tick <= 1000; tick++) expect(engine.processBatch({ version: 1, worldId: 'empty', generation: 1,
        tick, batchId: 'empty:' + tick, sourceTimeMs: tick * 20, tickDurationMs: 20, completeness: { status: 'complete', dropped: 0 }, facts: [] })).to.be.empty;
      expect(engine.snapshot().active).to.be.empty;
    } finally { engine.dispose(); }
  });
});
