import { prepareEffectGraphRevision, effectGraphHash } from '../../js/midi/content/EffectGraphRevision.js';
import { expect } from 'chai';
import { prepareRenderManifest, reviewRenderManifest } from '../../js/app/midi-ui/CausalRenderManifest.js';
import { createCausalTakeSeekOwner } from '../../js/app/midi-ui/CausalTakeSeekOwner.js';
import { createForegroundAuditionOwner } from '../../js/app/midi-ui/ForegroundAuditionOwner.js';
import { createProcgenRetirementScope } from '../../js/app/procgen/ProcgenRetirement.js';
import { createCausalTakeAudioRenderer } from '../../js/app/midi-ui/CausalTakeAudioRender.js';
import { renderCausalSineTake } from '../../js/app/midi-ui/CausalSineRender.js';
import { describeNativeInstrumentEngines } from '../../js/app/midi-ui/NativeInstrumentSchema.js';
import { createResourceBudget, ResourceBudgetError } from '../../js/app/resources/ResourceBudget.js';
import { createOwnedResourceReservation } from '../../js/app/resources/OwnedResourceReservation.js';
import { createBackgroundJobService } from '../../js/app/resources/BackgroundJobService.js';
import { createBackgroundWorkerAdmission } from '../../js/app/resources/BackgroundWorkerAdmission.js';
import { createProcgenCausalJournal } from '../../js/app/procgen/workstation/ProcgenCausalJournal.js';
import { createCausalTakeRecorder } from '../../js/app/procgen/workstation/CausalTake.js';
import { createMemoryCausalStore } from '../helpers/causalJournalStore.js';
import { createQuarryEcho, createQuarryTape, createQuarryBody } from '../../js/midi/content/DubQuarryRack.js';
import { prepareCausalEffectSelection } from '../../js/app/midi-ui/CausalEffectSelection.js';
import { capturedEffectHistoryFixture } from '../helpers/capturedEffectHistory.js';
import { createCapturedBodyComparisonOwner } from '../../js/app/midi-ui/CapturedBodyComparisonOwner.js';

// The render adapter below exercises host ownership, not real-worker/build qualification.
const setup = async ({ capturedEffects = false } = {}) => {
  const budget = createResourceBudget(), admission = createBackgroundWorkerAdmission(), fallback = createBackgroundJobService({ admission, Worker: null });
  const descriptors = await describeNativeInstrumentEngines([{ engineId: 'worklet-sine', engineVersion: 1, artifactHash: 'a'.repeat(64) }]), descriptor = descriptors[0];
  const buildId = 'b'.repeat(64), switches = { wrongSource: false, wrongEffect: false, wrongReturn: false, wrongHistory: false, deny: false }, jobs = { async compute(request) {
    if (request.kind === 'snapshot-canonical-data') return fallback.compute({ ...request, inputBytes: 32768, maxBytes: 32768 });
    if (request.kind !== 'render-causal-sine-take') return fallback.compute(request);
    if (switches.deny) throw new ResourceBudgetError('offline-render', request.estimatedPeakBytes, 0);
    const held = createOwnedResourceReservation({ budget, owner: 'component-render', kind: 'component-render', bytes: request.estimatedPeakBytes });
    let value, phase = 'retained-result';
    try { const input = request.prepareInput(); value = await renderCausalSineTake({ ...input, descriptor, applicationBuildId: buildId }, { yieldControl: async () => {}, maxWorkingBytes: request.estimatedPeakBytes });
      if (switches.wrongSource) value.manifest = { ...value.manifest, sourceCanonicalHash: 'c'.repeat(64) };
      if (switches.wrongEffect) value.manifest = { ...value.manifest, effectGraph: { ...value.manifest.effectGraph, hash: 'c'.repeat(64) } };
      if (switches.wrongReturn) value.files.at(-1).manifest = { ...value.files.at(-1).manifest, returnNodeId: 'wrong-return' };
      if (switches.wrongHistory) value.manifest = { ...value.manifest, effectGraph: { ...value.manifest.effectGraph, commandReplay: { ...value.manifest.effectGraph.commandReplay, history: null } } };
    } catch (error) { held.release(); throw error; } finally { request.releasePreparedInput(); }
    return Object.freeze({ get value() { if (!value) throw new Error('retired'); return value; },
      receipt: Object.freeze({ kind: request.kind, method: 'dedicated-worker', executionIdentity: { activeExecution: 'bound', buildId } }),
      release() { if (phase === 'released') return false; value = null; held.release(); phase = 'released'; return true; }, retirementState: () => ({ phase }) });
  } };
  const { storage } = createMemoryCausalStore(), journal = createProcgenCausalJournal({ storage, resourceBudget: budget, jobs });
  const recorder = await createCausalTakeRecorder({ journal, takeId: 'take:render-host', documentId: 'doc:render-host', sourceVersions: { source: 1 },
    mapping: { version: 1, revision: 1, instruments: [] }, initialCheckpoint: { tick: 0 }, boundaryState: { sourceTimeMs: 0, voices: [] } });
  for (const [tick, milliseconds, kind] of [[1, 100, 'begin'], [2, 300, 'end']]) {
    const batchId = 'batch:' + tick;
    recorder.recordCommittedBatch({ batch: { version: 1, worldId: 'world', generation: 1, tick, batchId, facts: [], completeness: { status: 'complete', dropped: 0 } },
      intents: [{ version: 1, kind, worldId: 'world', batchId, generation: 1, voiceId: 'voice', onsetId: 'voice', intentId: 'intent:' + tick,
        sourceEventIds: [], laneId: 0, pitch: { cents: 6000, referenceHz: 440 }, velocity01: 0.5, expression: {}, scoreTime: { sourceTimeMs: milliseconds, simTick: tick, subTick: 0 } }] });
  }
  if (['history', 'body-history', 'body-one'].includes(capturedEffects)) {
    const source = await capturedEffectHistoryFixture({ bodies: capturedEffects !== 'history' }); if (capturedEffects === 'body-one') source.effectEvents.length = 1;
    for (const packet of source.effectEvents) recorder.recordSinkOutcome({ ...packet, clockAnchor: { ...packet.clockAnchor, intentId: 'intent:1' } }, { tick: 2, generation: 1 });
  } else if (capturedEffects) {
    const definition = createQuarryEcho({ send01: 0 }), graphDefinitionHash = await effectGraphHash(prepareEffectGraphRevision(definition)), base = {
      schema: 'lemmings-effect-performance/v1', status: 'accepted', stage: 'effect-performance-captured', streamId: 'captured-effect-fixture', ownerRouteRevision: 1,
      graphDefinitionHash, sampleRate: 48000, executionEpoch: 'live-capture', clockAnchor: { intentId: 'intent:1', sourceTargetFrame: 4800, executionEpoch: 'live-capture' }, sourceEventIds: [], acousticReceipt: false };
    recorder.recordSinkOutcome({ ...base, operation: 'graph', sequence: 1, targetFrame: 5000, definition }, { tick: 2, generation: 1 });
    recorder.recordSinkOutcome({ ...base, operation: 'control', sequence: 2, targetFrame: 7000, nodeId: 'send', values: { gain01: 0.5 } }, { tick: 2, generation: 1 });
  }
  await recorder.stop({ boundaryState: { sourceTimeMs: 1000, voices: [] } });
  const manifest = await journal.openTake('take:render-host'), states = [];
  const renderer = createCausalTakeAudioRenderer({ journal, resourceBudget: budget, jobs, sourceMaxBytes: 32768,
    getCatalog: async () => ({ state: 'bound-application-engines', descriptors }), onState: state => states.push(state.phase) });
  return { renderer, journal, manifest, budget, switches, states, admission, jobs, getCatalog: async () => ({ state: 'bound-application-engines', descriptors }),
    async dispose() { const bundle = renderer.getPrepared(); if (bundle) for (const file of bundle.files) await file.artifact.digest();
      await renderer.dispose().completion; await journal.releaseQualifications().completion; fallback.dispose(); admission.dispose(); } };
};
const denied = async (work, code) => { let error; try { await work; } catch (caught) { error = caught; } expect(error).to.be.instanceOf(Error); if (code) expect(error.code).to.equal(code); return error; };

describe('owned causal render host and prepared file bundles', () => {
  it('keeps a valid revoice through a refused image replacement and cancels a pending image import', async () => {
    const f = await setup(), options = { takeId: f.manifest.takeId, takeRevision: f.manifest.revision, endSeconds: 0.5 };
    try {
      const { bundle } = await f.renderer.prepare(options);
      const canceled = f.renderer.prepareCaptured(options);
      expect(f.renderer.cancel()).to.equal(true);
      await denied(canceled);
      expect(f.renderer.getPrepared()).to.equal(bundle);
      await denied(f.renderer.prepareCaptured(options), 'captured-image-render-owner');
      expect(f.renderer.state().prepared.sourceCanonicalHash).to.equal(bundle.manifest.sourceCanonicalHash);
      expect(f.renderer.getPrepared()).to.equal(bundle);
      expect(bundle.files[0].artifact.metadata().retained).to.equal(true);
    } finally { await f.dispose(); }
    expect(f.budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('verifies the exact WAV and dependency list without changing the selected dry stem or playing sound', async () => {
    const f = await setup();
    const source = { takeId: f.manifest.takeId, revision: f.manifest.revision, hash: f.manifest.canonicalHash };
    let report, meta, wav;
    try {
      const { bundle } = await f.renderer.prepare({ takeId: source.takeId, endSeconds: 0.5, includeAllLaneStems: true });
      const selected = bundle.files[1];
      report = prepareRenderManifest(selected, f.budget);
      meta = report.borrow();
      wav = selected.artifact.borrow();
      const catalog = { ...await f.getCatalog(), executionIdentity: { buildId: selected.manifest.applicationBuildId } };
      const review = (options = {}, file = meta.blob) => reviewRenderManifest(file, {
        source, selected, wave: wav.blob, budget: f.budget, getCatalog: async () => catalog, ...options
      });
      expect(await review()).to.include({ matchesSource: true, matchesSelectedFile: true, verifiedWave: true });
      expect((await review()).unresolved).to.be.empty;
      const missing = await review({ selected: bundle.files[0], source: { ...source, revision: 99 },
        getCatalog: async () => ({ ...catalog, descriptors: [] }) });
      expect(missing).to.include({ matchesSource: false, matchesSelectedFile: false, verifiedWave: true });
      expect(missing.unresolved.join(' ')).to.include('Missing engine worklet-sine').and.include('Open take');
      const changed = await review({ getCatalog: async () => ({ ...catalog, descriptors: catalog.descriptors.map(d =>
        ({ ...d, parameterSchemaHash: '1'.repeat(64), artifactHash: '2'.repeat(64) })) }) });
      expect(changed.unresolved.join(' ')).to.include('requires artifact').and.include('requires parameter schema');
      const bytes = new Uint8Array(await wav.blob.arrayBuffer());
      for (const [offset, reason] of [[24, 'header'], [56, 'PCM SHA-256'], [64 + selected.manifest.frames * 8, 'embeds']]) {
        bytes[offset] ^= 1;
        const error = await denied(review({ wave: new Blob([bytes]) }));
        expect(error.message).to.include(reason);
        bytes[offset] ^= 1;
      }
      const controller = new AbortController();
      const pending = review({ signal: controller.signal });
      controller.abort();
      expect((await denied(pending)).name).to.equal('AbortError');
      for (const invalid of [new Blob(['{}']), new Blob(['{"a":0,"a":1}']), new Blob([new Uint8Array(262145)])])
        await denied(review({}, invalid));
      expect(f.renderer.getPrepared()).to.equal(bundle);
    } finally {
      wav?.release();
      meta?.release();
      report?.discard();
      await report?.digest();
      await f.dispose();
    }
    expect(f.budget.diagnostics().accountedBytes).to.equal(0);
  });

  it('retires 100 canceled seek requests without publishing over the last complete WAV or accumulating reservations', async function() {
    this.timeout(60000);
    const owner=await setup(),request={takeId:owner.manifest.takeId,endSeconds:0.5};
    try {
      const first=await owner.renderer.prepare(request);
      await first.bundle.files[0].artifact.digest();
      const baseline=owner.budget.diagnostics().accountedBytes;
      for (let serial=0;serial<100;serial++) {
        const next=owner.renderer.prepare({...request,startSeconds:serial/1000,restorationMode:'owned-state-cut'});
        const settled=next.catch(error=>error);
        if (serial%2) await Promise.resolve();
        expect(owner.renderer.cancel()).to.equal(true);
        expect(await settled).to.be.instanceOf(Error);
        expect(owner.renderer.getPrepared()).to.equal(first.bundle);
        expect(owner.admission.diagnostics().retainedResults).to.equal(0);
        expect(owner.budget.diagnostics().accountedBytes).to.equal(baseline);
      }
      const last=await owner.renderer.prepare({...request,startSeconds:0.15,restorationMode:'owned-state-cut'});
      expect(owner.renderer.getPrepared()).to.equal(last.bundle);
      expect(last.bundle).not.to.equal(first.bundle);
    } finally { await owner.dispose(); }
    expect(owner.budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('publishes a common threshold tail only after checking the complete delayed return', async function(){
    this.timeout(30000);
    const owner=await setup();
    try {
      const request={takeId:owner.manifest.takeId,endSeconds:0.8,includeAllLaneStems:true,
        effectGraph:createQuarryEcho({delaySeconds:0.7,send01:0.5,feedback:0.3}),effectReturnNodeIds:['return'],
        tail:{mode:'threshold-tail',maxSeconds:3}};
      const {bundle}=await owner.renderer.prepare(request);
      expect(bundle.files).to.have.length(3);
      expect(bundle.manifest.tail.threshold.lastAboveFrame).to.be.greaterThan(48000*0.8);
      expect(bundle.manifest.frames).to.be.at.most(Math.round(48000*3.8));
      for(const file of bundle.files) expect(file.manifest.frames).to.equal(bundle.manifest.frames);
    } finally {await owner.dispose();}
  });
  it('binds simultaneous effect files and preserves the previous complete bundle on graph/tap mismatch', async () => {
    const owner = await setup(), request = { takeId: owner.manifest.takeId, endSeconds: 0.5, includeAllLaneStems: true,
      effectGraph: createQuarryEcho({ send01: 0.4 }), effectReturnNodeIds: ['return'] };
    const first = await owner.renderer.prepare(request); expect(first.bundle.files).to.have.length(3); expect(first.bundle.files[2].label).to.include('Shared effect return');
    expect(first.bundle.manifest.stems.sharedReturns).to.deep.equal(['return']); expect(first.bundle.manifest.effectGraph.controls).to.include('not-replayed-live-gestures');
    owner.switches.wrongEffect = true; await denied(owner.renderer.prepare(request), 'render-effect-mismatch'); expect(owner.renderer.getPrepared()).to.equal(first.bundle);
    owner.switches.wrongEffect = false; owner.switches.wrongReturn = true; await denied(owner.renderer.prepare(request), 'render-result-mismatch'); expect(owner.renderer.getPrepared()).to.equal(first.bundle);
    expect(first.bundle.files.every(file => file.artifact.metadata().retained)).to.equal(true);
    await denied(owner.renderer.prepare({ ...request, effectReturnNodeIds: Array.from({ length: 9 }, (_, index) => 'tap-' + index) }), 'render-unavailable');
    await owner.dispose(); expect(owner.budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('selects explicit new authored effects and native bodies without mutating saved defaults or activating bypassed racks', () => {
    const rack = { schema: 'lemmings-owner-effect-rack/v1', graph: createQuarryTape({ revision: 12 }), bypass: 'active' };
    const selected = prepareCausalEffectSelection({ preset: 'saved-owner', rack, send01: 0.2 });
    expect(selected.effectGraph.nodes.find(node => node.id === 'send').parameters.gain01).to.equal(0.2); expect(rack.graph.nodes.find(node => node.id === 'send').parameters.gain01).to.equal(0);
    expect(selected.effectReturnNodeIds).to.deep.equal(['return']); expect(Object.isFrozen(selected.effectGraph)).to.equal(true);
    expect(prepareCausalEffectSelection({ preset: 'none' })).to.deep.equal({ effectGraph: null, effectReturnNodeIds: [] });
    expect(() => prepareCausalEffectSelection({ preset: 'saved-owner', rack: { ...rack, bypass: 'neutral' } })).to.throw('not activated implicitly');
    expect(prepareCausalEffectSelection({ preset: 'saved-owner', rack: { ...rack, graph: createQuarryBody() } }).effectGraph.nodes.some(node => node.kind === 'convolution-native')).to.equal(true);
  });
  it('retains prepared WAVs after request cancellation and retires source/computation separately', async () => {
    const owner = await setup(), controller = new AbortController();
    const result = await owner.renderer.prepare({ takeId: owner.manifest.takeId, takeRevision: owner.manifest.revision, endSeconds: 0.5, signal: controller.signal });
    expect(owner.states).to.include.members(['preparing-source', 'rendering', 'retiring', 'prepared']);
    expect(owner.admission.diagnostics().retainedResults).to.equal(0); expect(result.bundle.files).to.have.length(1);
    controller.abort(); expect(result.bundle.files[0].artifact.metadata().retained).to.equal(true); expect(owner.renderer.state().phase).to.equal('prepared');
    expect(await owner.journal.openTake(owner.manifest.takeId)).to.deep.equal(owner.manifest); await owner.dispose(); expect(owner.budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('preserves the previous prepared file across denied admission and mismatched replacement output', async () => {
    const owner = await setup(), request = { takeId: owner.manifest.takeId, endSeconds: 0.5 };
    const first = await owner.renderer.prepare(request); owner.switches.deny = true;
    expect(await denied(owner.renderer.prepare(request))).to.be.instanceOf(ResourceBudgetError); expect(first.bundle.files[0].artifact.metadata().retained).to.equal(true);
    owner.switches.deny = false; owner.switches.wrongSource = true;
    await denied(owner.renderer.prepare(request), 'render-result-mismatch'); expect(owner.renderer.getPrepared()).to.equal(first.bundle);
    expect(first.bundle.files[0].artifact.metadata().retained).to.equal(true); expect(owner.admission.diagnostics().retainedResults).to.equal(0);
    await owner.dispose(); expect(owner.budget.diagnostics().accountedBytes).to.equal(0);
  });
});


describe('captured FX command render host', () => {
  it('compares three recorded modal bodies on one actual rendered source with preview-only RMS attenuation', async () => {
    const owner = await setup({ capturedEffects: 'body-history' }), comparison = createCapturedBodyComparisonOwner({ journal: owner.journal, resourceBudget: owner.budget, jobs: owner.jobs, getCatalog: owner.getCatalog });
    try {
      const before = owner.manifest.canonicalHash, bundle = await comparison.prepare({ takeId: owner.manifest.takeId, takeRevision: owner.manifest.revision, sampleRate: 48000, startSeconds: 0, endSeconds: 1 });
      expect(bundle.manifest.schema).to.equal('lemmings-captured-body-comparison/v1'); expect(bundle.files).to.have.length(3); expect(bundle.manifest.sourceCanonicalHash).to.equal(before);
      expect(bundle.files[0].manifest.pcmHash).to.equal(bundle.files[2].manifest.pcmHash); expect(bundle.files[1].manifest.pcmHash).not.to.equal(bundle.files[0].manifest.pcmHash);
      const calibration = bundle.manifest.calibration;
      for (let index = 0; index < bundle.files.length; index++) { const file = bundle.files[index]; expect(file.previewGain01).to.equal(calibration.levels[index]); expect(file.manifest.statistics.rms * file.previewGain01).to.be.closeTo(calibration.targetRms, 1e-12); expect(file.manifest.statistics.peak * file.previewGain01).to.be.at.most(0.80000001); expect(file.manifest.commands.capturedBegins).to.equal(1); expect(file.manifest.commands.capturedEnds).to.equal(1); }
      expect(bundle.metadata().calibration).to.equal(calibration); expect(bundle.manifest.perceptualQuality).to.equal(null); expect((await owner.journal.openTake(owner.manifest.takeId)).canonicalHash).to.equal(before);
      owner.switches.wrongEffect = true; await denied(comparison.prepare({ takeId: owner.manifest.takeId, takeRevision: owner.manifest.revision, sampleRate: 48000, startSeconds: 0, endSeconds: 1 }), 'render-effect-mismatch'); expect(comparison.getPrepared()).to.equal(bundle);
    } finally { const stopped = comparison.dispose(); await stopped.completion; expect(stopped.outcome).to.equal('complete'); await owner.dispose(); }
    expect(owner.budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('refuses a single publication without retaining the source or comparison workspace', async () => {
    const owner = await setup({ capturedEffects: 'body-one' }), comparison = createCapturedBodyComparisonOwner({ journal: owner.journal, resourceBudget: owner.budget, jobs: owner.jobs, getCatalog: owner.getCatalog });
    try { await denied(comparison.prepare({ takeId: owner.manifest.takeId, takeRevision: owner.manifest.revision, sampleRate: 48000, startSeconds: 0, endSeconds: 1 }), 'body-comparison-unavailable'); expect(comparison.getPrepared()).to.equal(null); }
    finally { const stopped = comparison.dispose(); await stopped.completion; await owner.dispose(); }
    expect(owner.budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('refuses non-modal histories and non-exact tail policies without publishing files', async () => {
    const owner = await setup({ capturedEffects: 'history' }), comparison = createCapturedBodyComparisonOwner({ journal: owner.journal, resourceBudget: owner.budget, jobs: owner.jobs, getCatalog: owner.getCatalog }), request = { takeId: owner.manifest.takeId, takeRevision: owner.manifest.revision, sampleRate: 48000, startSeconds: 0, endSeconds: 1 };
    try {
      for (const tail of [{ mode: 'bounded-natural', maxSeconds: 1 }, { mode: 'exact-crop', maxSeconds: 1 }]) await denied(comparison.prepare({ ...request, tail }), 'body-comparison-unavailable');
      const error = await denied(comparison.prepare(request), 'body-comparison-unavailable'); expect(error.message).to.include('one recorded audio-input modal network'); expect(comparison.getPrepared()).to.equal(null);
    } finally { await comparison.dispose().completion; await owner.dispose(); }
    expect(owner.budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('publishes a bound changing-graph bundle and preserves it when the worker omits its history', async () => {
    const owner = await setup({ capturedEffects: 'history' });
    try {
      const result = await owner.renderer.prepare({ takeId: owner.manifest.takeId, endSeconds: 1, capturedEffects: true, includeCapturedReturn: true });
      expect(result.bundle.manifest.effectGraph.commandReplay.history.graphs).to.have.length(3); expect(result.bundle.files).to.have.length(2);
      const prepared = owner.renderer.getPrepared(); owner.switches.wrongHistory = true;
      await denied(owner.renderer.prepare({ takeId: owner.manifest.takeId, endSeconds: 1, capturedEffects: true, includeCapturedReturn: true }), 'render-effect-mismatch');
      expect(owner.renderer.getPrepared()).to.equal(prepared); expect((await owner.journal.openTake(owner.manifest.takeId)).canonicalHash).to.equal(owner.manifest.canonicalHash);
    } finally { await owner.dispose(); } expect(owner.budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('reads existing journal outcomes and binds the requested replay without changing the original take', async () => {
    const owner = await setup({ capturedEffects: true });
    try {
      const originalHash = owner.manifest.canonicalHash, result = await owner.renderer.prepare({ takeId: owner.manifest.takeId, endSeconds: 0.5, capturedEffects: true });
      expect(result.bundle.manifest.effectGraph.controls).to.equal('captured-native-API-commands-new-owned-realization');
      expect(result.bundle.manifest.effectGraph.commandReplay.events).to.equal(1); expect(result.bundle.manifest.effectGraph.commandReplay.hash).to.match(/^[a-f0-9]{64}$/);
      expect(result.bundle.manifest.effectGraph.commandReplay.initialMemory).to.include('cleared'); expect(result.bundle.manifest.sourceCanonicalHash).to.equal(originalHash);
      expect(result.bundle.files).to.have.length(2);
    } finally { await owner.dispose(); }
    expect(owner.budget.diagnostics().accountedBytes).to.equal(0);
  });
});

const latch = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

async function seekFixture() {
  const f = await setup(), foreground = createForegroundAuditionOwner();
  const context = { state: 'running', sampleRate: 48000 }, cues = [], controls = {};
  const audio = {
    getAudioContext: () => context,
    getState: () => ({ enabled: true }),
    getMonitorRouteState: () => ({ mode: 'rehearsal', state: 'ready', revision: 1 }),
    acquireAudition: options => foreground.acquire(options),
    createSession() {
      const done = latch(), scope = createProcgenRetirementScope();
      return {
        enable: async () => true,
        async preparePcmCue() {
          const cue = { finish: done.resolve, completion: done.promise, play: () => ({ status: 'accepted' }),
            dispose() {
              const result = scope.retire([{ name: 'pcm-disconnect', run: () => {
                cue.stopped = true;
                if (controls.fail) throw new Error('Disconnect failed');
              } }]);
              result.completion.then(done.resolve);
              return result;
            } };
          cues.push(cue);
          return cue;
        },
        dispose: () => createProcgenRetirementScope().retire()
      };
    }
  };
  const owner = createCausalTakeSeekOwner({
    audio, journal: f.journal, resourceBudget: f.budget, jobs: f.jobs, sourceMaxBytes: 32768,
    async getCatalog() {
      if (controls.hold) {
        controls.hold.entered.resolve();
        await controls.hold.release.promise;
      }
      return f.getCatalog();
    },
    onState: state => controls.observe?.(state)
  });
  const request = { takeId: f.manifest.takeId, takeRevision: f.manifest.revision, sampleRate: 48000, startSeconds: 0.15, endSeconds: 0.25, restorationMode: 'forward-preroll' };
  return { owner, cues, request, controls, budget: f.budget, foreground,
    async dispose() {
      controls.hold?.release.resolve();
      await owner.dispose().completion;
      await foreground.dispose().completion;
      await f.dispose();
    } };
}

describe('private take cursor playback', () => {
  it('keeps only the final reentrant cursor request and releases the entire source on natural completion', async () => {
    const f = await seekFixture(), idle = latch();
    let second;
    try {
      f.controls.observe = state => {
        if (!second && state.phase === 'reconstructing-history') {
          second = true;
          second = f.owner.seek({ ...f.request, startSeconds: 0.18 });
        }
        if (state.last && state.phase === 'idle') idle.resolve();
      };
      expect((await f.owner.seek(f.request)).status).to.equal('superseded');
      const accepted = await second;
      expect(accepted.targetSourceFrame).to.equal(8640);
      expect(f.cues).to.have.length(1);
      expect(f.owner.state()).to.include({ playing: true, retainedCandidates: 1 });
      f.cues[0].finish();
      await idle.promise;
      expect(f.owner.state()).to.include({ active: false, playing: false, retainedCandidates: 0, source: null, last: accepted });
      expect(f.foreground.state().active).to.equal(false);
    } finally { await f.dispose(); }
    expect(f.budget.diagnostics().accountedBytes).to.equal(0);
  });

  it('stops the published cue without waiting for a blocked replacement and shares its stop receipt', async () => {
    const f = await seekFixture();
    try {
      await f.owner.seek(f.request);
      const hold = f.controls.hold = { entered: latch(), release: latch() };
      const next = f.owner.seek(f.request);
      await hold.entered.promise;
      const stop = f.owner.stop();
      expect(f.owner.stop()).to.equal(stop);
      expect(f.owner.state().playing).to.equal(false);
      await f.cues[0].completion;
      expect(f.cues[0].stopped).to.equal(true);
      expect(stop.outcome).to.equal('pending');
      hold.release.resolve();
      expect((await next).status).to.equal('superseded');
      await stop.completion;
      expect(stop.outcome).to.equal('complete');
      expect(f.owner.state()).to.include({ phase: 'idle', retainedCandidates: 0, playing: false });
      expect(f.cues).to.have.length(1);
    } finally { await f.dispose(); }
    expect(f.budget.diagnostics().accountedBytes).to.equal(0);
  });

  it('pins the source and refuses subsequent seeks if the native cue cannot disconnect', async () => {
    const f = await seekFixture(), fault = latch();
    try {
      f.controls.observe = state => { if (state.phase === 'retirement-unknown') fault.resolve(); };
      await f.owner.seek(f.request);
      f.controls.fail = true;
      f.cues[0].finish();
      await fault.promise;
      await denied(f.owner.seek(f.request), 'causal-take-seek-unavailable');
      expect(f.owner.state()).to.include({ phase: 'retirement-unknown', retainedCandidates: 1, playing: false });
      expect((await f.owner.stop().completion).outcome).not.to.equal('complete');
      expect(f.cues).to.have.length(1);
    } finally { await f.dispose(); }
  });
});
