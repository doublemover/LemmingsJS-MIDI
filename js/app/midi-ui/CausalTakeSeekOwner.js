import { createCausalTakeAudioRenderer } from './CausalTakeAudioRender.js';
import { createPreparedWavePrelisten } from './PreparedWavePrelisten.js';
import { createOwnedResourceReservation } from '../resources/OwnedResourceReservation.js';
import { createProcgenRetirementScope } from '../procgen/ProcgenRetirement.js';
import { cloneData, freezeData } from '../../core/CanonicalData.js';

const fail = message => Object.assign(new Error(message), { code: 'causal-take-seek-unavailable' });
let nextOwner = 0;
export function createCausalTakeSeekOwner({ audio, journal, resourceBudget, jobs, getCatalog, sourceMaxBytes, getMaterialProvider = null, onState = () => {}, onReveal } = {}) {
  if (!audio?.createSession || !journal?.queryOwned || !resourceBudget) throw new TypeError('Take seek needs the existing causal journal, isolated audio and shared resource owners.');
  const id = 'causal-seek-' + (++nextOwner), scope = createProcgenRetirementScope(), retained = new Set(); let current = null, active = null, queued = null, pumping = null, stopping = null, disposed = false, retirementFault = false, serial = 0, phase = 'idle', failure = null, last = null;
  const state = () => Object.freeze({ phase, active: !!active || !!queued, playing: !!current?.prelisten.state().playing, request: active?.request.serial ?? queued?.serial ?? null, queuedRequest: queued?.serial ?? null,
    last, error: failure, retainedCandidates: retained.size, source: current?.receipt || null, disposed });
  const report = () => { try { onState(state()); } catch {} };
  const cancel = record => {
    if (!record || record.controller.signal.aborted) return;
    record.controller.abort();
    record.prelisten?.stop();
    record.renderer?.cancel();
  };
  const close = record => {
    if (record.retirement.getReceipt()) return record.retirement.getReceipt();
    let cue;
    const receipt = record.retirement.retire([
      { name: 'seek-cue-producer', run: () => {
        cancel(record);
        cue = record.prelisten?.dispose();
        return cue;
      } },
      { name: 'seek-prepared-history', run: async () => {
        await record.preparation?.catch(() => {});
        await cue?.completion;
        if (cue && cue.outcome !== 'complete') throw fail('The seek source remains pinned behind its cue.');
        const renderer = record.renderer?.dispose();
        await renderer?.completion;
        if (renderer && renderer.outcome !== 'complete') throw fail('The seek renderer retains unresolved source ownership.');
        record.workspace.release();
        retained.delete(record);
      } }
    ]);
    receipt.completion.then(value => {
      if (value.outcome !== 'complete') {
        retirementFault = true;
        failure = 'Seek retirement remains unresolved.';
        phase = 'retirement-unknown';
        if (active !== record) cancel(active);
      } else if (current === record) {
        current = null;
        if (!active && !stopping && !retirementFault) phase = 'idle';
      }
      report();
    });
    return receipt;
  };
  const cueChanged = record => {
    // A short cue can finish before the handoff returns. The active request
    // checks again in finally, after committing (or rejecting) its receipt.
    if (current === record && active !== record && !record.prelisten.state().active) close(record);
    report();
  };
  const run = async request => {
    if (retirementFault) throw fail('Seek retirement remains unresolved.');
    if (retained.size >= 2) throw fail('The playing and preparing seek slots are still owned.');
    const record = { request, controller: new AbortController(), retirement: createProcgenRetirementScope(), renderer: null, prelisten: null, preparation: null, receipt: null,
      workspace: createOwnedResourceReservation({ budget: resourceBudget, owner: id, generation: request.serial, kind: 'take-seek-definition-receipt-and-cue-overlap', category: 'candidate', bytes: 2 * 1048576 }) };
    const currentRequest = () => !disposed && !stopping && active === record && serial === request.serial && request.isCurrent() && !record.controller.signal.aborted;
    const check = () => { record.controller.signal.throwIfAborted(); if (!currentRequest()) throw fail('The seek target or source revision was superseded.'); };
    retained.add(record); active = record; phase = 'reconstructing-history'; report();
    try {
      check();
      record.renderer = createCausalTakeAudioRenderer({ journal, resourceBudget, jobs, getCatalog, sourceMaxBytes, getMaterialProvider, onState: () => report() });
      record.prelisten = createPreparedWavePrelisten({ audio, resourceBudget, onState: () => cueChanged(record) });
      record.preparation = (request.options.restorationMode === 'initial-owned-image' ? record.renderer.prepareCaptured : record.renderer.prepare)({ ...request.options, signal: record.controller.signal, isCurrent: currentRequest }); await record.preparation; check();
      const bundle = record.renderer.getPrepared(), file = bundle?.files.find(entry => entry.id === 'master') || bundle?.files[0], manifest = file?.manifest;
      if (!file?.artifact.metadata().retained || manifest?.takeId !== request.options.takeId || manifest.takeRevision !== request.options.takeRevision || manifest.sampleRate !== request.options.sampleRate || manifest.frames > request.options.sampleRate * 3 || !manifest.restoration || manifest.timelineZeroSourceFrame !== Math.round(request.options.startSeconds * request.options.sampleRate)) throw fail('The seek source omitted its exact reconstructed history, crop boundary or restoration receipt.');
      phase = 'staging-private-cue'; report();
      const playback = await record.prelisten.play({ file, source: { name: 'Take seek · ' + request.options.startSeconds.toFixed(3) + ' s', kind: 'causal-take-seek', revision: manifest.pcmHash, sourceRef: manifest.sourceCanonicalHash },
        isCurrent: () => !disposed && !record.controller.signal.aborted && (active === record && serial === request.serial || current === record) && request.isCurrent(), onReveal }); check();
      record.receipt = freezeData({ schema: 'lemmings-causal-take-seek/v1', takeId: manifest.takeId, takeRevision: manifest.takeRevision, sourceCanonicalHash: manifest.sourceCanonicalHash, pcmHash: manifest.pcmHash,
        targetSourceFrame: manifest.timelineZeroSourceFrame, startSeconds: request.options.startSeconds, endSeconds: request.options.endSeconds, sampleRate: manifest.sampleRate, engineRequirement: manifest.engineRequirement || null, imageSha256: manifest.imageSha256 || null,
        restoration: manifest.restoration, effectGraphHash: manifest.effectGraph?.hash || manifest.realization?.creativeRack?.graphHash || null, playback, scope: request.options.restorationMode === 'initial-owned-image' ? manifest.realization.scope : 'new-isolated-revoice-from-captured-history;original-logical-intents-and-physical-times-unchanged',
        returnPolicy: 'stop-or-complete-returns-to-existing-live-performance;no-world-restore-or-external-MIDI', acousticReceipt: false });
      const prior = current; current = record; last = record.receipt; phase = 'playing-private-seek'; if (prior) { const retired = close(prior); await retired.completion; if (retired.outcome !== 'complete') throw fail('The previous seek remains owned.'); } check(); return record.receipt;
    } catch (error) { const retired = close(record); await retired.completion; if (retired.outcome !== 'complete') error.retirement = retired; throw error; }
    finally { if (active === record) active = null; cueChanged(record); }
  };
  const drain = async () => {
    while (queued && !disposed && !stopping) {
      const request = queued;
      queued = null;
      if (!retirementFault) failure = null;
      try { request.resolve(await run(request)); }
      catch (error) {
        if (request.serial !== serial || disposed || stopping) request.resolve(Object.freeze({ status: 'superseded', request: request.serial }));
        else {
          if (!retirementFault) {
            failure = error.message;
            phase = current ? 'previous-seek-retained' : 'failed';
          }
          request.reject(error);
        }
      }
    }
  };
  const pump = () => {
    if (pumping || stopping || disposed) return;
    // Reserve the pump before synchronous state listeners can seek or stop.
    let finish;
    pumping = new Promise(resolve => { finish = resolve; });
    drain().finally(() => {
      pumping = null;
      finish();
      report();
      if (queued) pump();
    });
  };
  const stop = () => {
    if (stopping) return stopping.getReceipt();
    ++serial;
    if (queued) {
      queued.resolve(Object.freeze({ status: 'canceled', request: queued.serial }));
      queued = null;
    }
    const pending = pumping;
    phase = 'stopping';
    stopping = createProcgenRetirementScope();
    const receipt = stopping.retire([
      { name: 'seek-request-producer', run: () => { cancel(active); return pending; } },
      { name: 'seek-candidates', run: async () => {
        // Silence the published cue even when a replacement is still loading.
        const previous = current && close(current);
        await pending;
        const receipts = [...retained].map(close);
        if (previous) receipts.push(previous);
        await Promise.all(receipts.map(value => value.completion));
        if (receipts.some(value => value.outcome !== 'complete') || retained.size || retirementFault) throw fail('Take seek sources or cue producers remain owned.');
      } }
    ]);
    receipt.completion.then(value => {
      if (value.outcome === 'complete') {
        stopping = null;
        current = null;
        failure = null;
        phase = 'idle';
      } else {
        retirementFault = true;
        failure = 'Take seek retirement remains unresolved.';
        phase = 'retirement-unknown';
      }
      report();
    });
    report();
    return receipt;
  };
  return Object.freeze({ state, stop,
    seek({ isCurrent = () => true, ...options } = {}) {
      if (disposed || stopping || retirementFault || typeof isCurrent !== 'function' || !isCurrent()) return Promise.reject(fail('The seek owner or selected source is unavailable.'));
      let data; try { data = cloneData(options, { maxBytes: 262144, maxNodes: 32768 }); } catch (error) { return Promise.reject(error); }
      if (typeof data.takeId !== 'string' || !Number.isSafeInteger(data.takeRevision) || ![44100, 48000, 96000].includes(data.sampleRate) || !Number.isFinite(data.startSeconds) || !Number.isFinite(data.endSeconds) || data.startSeconds < 0 || data.endSeconds <= data.startSeconds || data.endSeconds - data.startSeconds > 3 + 0.5 / data.sampleRate || data.endSeconds > 120 || !['initial-owned-image', 'forward-preroll', 'owned-state-cut'].includes(data.restorationMode)) return Promise.reject(fail('Seek needs an exact take revision, bounded three-second crop and declared reconstruction policy.'));
      if (queued) queued.resolve(Object.freeze({ status: 'superseded', request: queued.serial }));
      const request = { serial: ++serial, options: { ...data, tail: { mode: 'exact-crop' }, includeAllLaneStems: false, stemLaneIds: [], includeCapturedReturn: false, effectReturnNodeIds: [] }, isCurrent, resolve: null, reject: null };
      const promise = new Promise((resolve, reject) => { request.resolve = resolve; request.reject = reject; }); queued = request; cancel(active); pump(); report(); return promise;
    },
    dispose() { if (scope.getReceipt()) return scope.getReceipt(); disposed = true; const retired = stop(); return scope.retire([{ name: 'take-seek-owner', run: () => retired }]); }
  });
}
