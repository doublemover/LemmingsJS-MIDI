import { preparedSurfaceMapCoversRevision } from '../../../midi/content/PreparedSurface.js';
import { createCausalSpatialPlayback } from './CausalSpatialPlayback.js';
import { createSceneAcousticMap } from './SceneAcousticMap.js';
import { createMaterialPalettePreparation } from '../../midi-ui/MaterialPalettePreparation.js';
import { createSceneSympatheticBody } from './SceneSympatheticBody.js';
import { createScenePreparedSurface } from './ScenePreparedSurface.js';
import { actorTimbreControls, EMPTY_ACTOR_TIMBRE_LOCKS } from '../../../midi/content/InstrumentActorLocks.js';
import { meterQuarterLength } from '../../../midi/project/MidiMusicalPosition.js';
import { INSTRUMENT_SWITCH_MODES } from '../../../midi/content/InstrumentSwitchPolicy.js';
import { createHarmonySnapshotOwner } from './HarmonySnapshot.js';
import { createSceneMorphMechanism } from './SceneMorphMechanism.js';
import { createSceneCavityBody } from './SceneCavityBody.js';
import { createCavitySourceAdmission } from './CavitySourceAdmission.js';
import { getSupportedInstrumentDefinition } from '../../../midi/content/SoundContentReference.js';
import { createResonatorMorphGraph } from '../../../midi/content/ResonatorMorphGraph.js';
import { SPECTRAL_CAPTURE_POLICY } from '../../../midi/content/SpectralCaptureReceipt.js';
import { createPreparedSurfaceBodyOwner } from './PreparedSurfaceBodyOwner.js';
import { createPreparedBodyStrikeBackend } from './PreparedBodyStrikeBackend.js';
import { createEffectPerformanceCapture } from './EffectPerformanceCapture.js';
import { createTravelColorationRecipe } from '../../../midi/content/TravelColorationRecipes.js';
import { createTravelEffectMotion } from './TravelEffectMotion.js';
import { getNativeInstrumentCatalog } from '../../midi-ui/NativeInstrumentSchema.js';
import { createLaneMixState } from './LaneMixState.js';
import { procgenLaneCollectionChange } from './ProcgenProjectIndex.js';
import { createAudioClockBridge } from './AudioClockBridge.js';
import { createCausalMusicEngine } from './CausalMusicEngine.js';
import { causalLanePhysicalControlKinds, captureCausalPerformanceState } from './CausalPerformanceState.js';
import { createCausalIntentDispatcher, createStrictLiveFramePolicy } from './CausalIntentDispatcher.js';
import { createProcgenRetirementScope } from '../ProcgenRetirement.js';
import { createRoutedInstrumentBackend } from '../../midi-ui/RoutedInstrumentBackend.js';
import { createLaneInstrumentPreparation } from '../../midi-ui/LaneInstrumentPreparation.js';
import { connectProcgenActorEffectSource } from '../ProcgenActorEffectSource.js';

let nextEffectStream = 0;
const nativeResolution = Object.freeze({
  status: 'ready',
  patch: Object.freeze({ id: 'procgen-physical-default', revision: 1, engineId: 'native-oscillator', engineVersion: 1,
    parameters: Object.freeze({ waveform: 1, gain01: 0.8, attackSeconds: 0.004, decaySeconds: 0.06,
      sustain01: 0.55, releaseSeconds: 0.08 }), sampleRefs: Object.freeze([]),
    voicePolicy: Object.freeze({ maxVoices: 64, steal: 'reject' }), mix: Object.freeze({ gain01: 0.6, pan01: 0 }) }),
  receipt: Object.freeze({ patchId: 'procgen-physical-default', revision: 1 })
});

// Owns only the physical voice session. The ordinary game preview and MIDI
// router keep their independent leases on the shared output graph.
/** @param {Partial<import('./PhysicalPlaybackContracts.js').PhysicalPlaybackOptions>} options */
function createPhysicalPlayback({ audio, getGraph, scoreTimeline, now, getScoreContext = () => null, renderer = null, resourceBudget = null, world = null, getLanes = () => [], getActorTimbreLocks = () => EMPTY_ACTOR_TIMBRE_LOCKS, isPlaybackEnabled = () => !!audio?.getState?.().enabled,
  initialMorphMechanism = null, initialCavityBody = null, initialPreparedSurface = null, initialSympatheticBody = null, continuationStaging = false, presentationDelayMs = 24, documentEpoch = 'physical-document-' + (nextEffectStream + 1), onInstrumentState = () => {}, onReceipt = () => {}, onIntentProvenance = null, isEffectCaptureEnabled = () => true, getInstrumentCatalog = getNativeInstrumentCatalog, additionalOutputs = [] } = {}) {
  if (!Number.isFinite(presentationDelayMs) || presentationDelayMs < 0 || presentationDelayMs > 1000) throw new RangeError('Invalid physical audio presentation delay.');
  /** @param {readonly import('./PhysicalPlaybackContracts.js').PhysicalOutputOwner[]} outputs @returns {boolean} */
  const validOutputs = outputs => Array.isArray(outputs) && outputs.length <= 8 && outputs.every(output => Array.isArray(output?.sinks) && typeof output.enabled === 'function' && typeof output.observe === 'function' && typeof output.dispose === 'function');
  if (!validOutputs(additionalOutputs)) throw new Error('Invalid physical output owners.');
  const externalEnabled = () => additionalOutputs.some(output => { try { return output.enabled() === true; } catch { return false; } });
  const laneMix = createLaneMixState(); laneMix.synchronize(getLanes());
  const permitted = () => { try { return isPlaybackEnabled() === true; } catch { return false; } };
  const session = audio?.createSession?.('procgen-physical') || null;
  const harmony = createHarmonySnapshotOwner({ resourceBudget, getGraph,
    resolveLane: laneId => typeof laneId === 'number' ? getLanes()[laneId]?.id : laneId,
    inspectRenderVoices: () => session?.inspectSourceVoiceStates?.() || [] });
  session?.configureLaneSources?.(getLanes().map(lane => lane.id));
  const nativeBackend = session?.createInstrumentBackend?.({ gateMode: 'owned' }) || null;
  let cavityBody = null, materialPalettes = null;
  const materialLaneSources = lanes => materialPalettes ? [...lanes, ...materialPalettes.aliases()] : lanes;
  let routed = null, routingUnavailable = null;
  try { if (nativeBackend?.inspectExecution) routed = createRoutedInstrumentBackend({ defaultBackend: nativeBackend, resourceBudget, getContext: () => audio.getAudioContext(),
    getGeneration: () => nativeBackend.executionIncarnation?.() ?? 0, defaultReleaseSeconds: nativeResolution.patch.parameters.releaseSeconds, defaultOneShotTailSeconds: 0.08,
    getLaneMix: laneId => laneMix.mix(laneId),
    getPerformanceControls: (laneId, sourceId, identity) => actorTimbreControls((typeof sourceId === 'number' ? getLanes()[sourceId] : getLanes().find(lane => lane.id === laneId))?.instrumentControls, getActorTimbreLocks(), identity), resolveMaterialVariant: (intent, laneId) => materialPalettes?.resolve(intent, getLanes().find(lane => lane.id === laneId)?.materialPalette) || null, resolveSharedTopologyBody: intent => cavityBody?.resolveSharedTopologyBody(intent) || null, onTopologyBody: onReceipt,
    resolveLane: laneId => typeof laneId === 'number' ? getLanes()[laneId]?.id || String(laneId) : String(laneId),
    requiredInstrumentKey: (laneId, sourceId) => { const lane = typeof sourceId === 'number' ? getLanes()[sourceId] : getLanes().find(entry => entry.id === laneId), reference = lane?.instrumentRef;
      return reference ? reference.packHash + ':' + reference.definitionHash : null; } }); }
  catch { routingUnavailable = 'audio-routing-resource-unavailable'; try { onInstrumentState({ laneId: 'all', state: 'unavailable', code: routingUnavailable }); } catch { /* Audio admission cannot stop the world. */ } }
  const backend = routingUnavailable ? null : routed?.backend || nativeBackend;
  let laneInstruments = null;
  try { if (routed) laneInstruments = createLaneInstrumentPreparation({ session, routed, getCatalog: getInstrumentCatalog, onState: onInstrumentState, onRealizationReceipt: onReceipt,
    qualifyAutomaticRealization: request => audio.getQualifiedSoundRealization?.(request) || null, resourceBudget, getMaterialProvider: () => audio.getSoundMaterialProvider(),
    getLane: laneId => getLanes().find(lane => lane.id === laneId), getSwitchFrame: policy => {
      const context = audio.getAudioContext(), anchor = clock.getAnchor();
      if (!context || context.state !== 'running') throw new Error('Enable live audio before switching held notes.');
      const minimum = Math.ceil((context.currentTime + 0.08) * context.sampleRate);
      if (policy.boundary === 'immediate') return minimum;
      if (!anchor || anchor.executionEpoch !== executionEpoch || anchor.sampleRate !== context.sampleRate) throw new Error('A running score/audio clock is required for beat or bar switching.');
      const span = policy.boundary === 'next-bar' ? meterQuarterLength(getScoreContext()?.meter) : 1;
      const nowBeat = anchor.beat + ((minimum / context.sampleRate - anchor.contextSeconds) * 1000 + anchor.correlationHostMs - anchor.hostMs - anchor.presentationDelayMs) * anchor.bpm / 60000;
      const beat = (Math.floor(nowBeat / span + 1e-12) + 1) * span;
      const frame = clock.toTargetFrame({ epoch: anchor.scoreEpoch, beat: /** @type {import('./AudioClockContracts.js').ScoreBeats} */ (beat) }, executionEpoch);
      if (!Number.isSafeInteger(frame) || frame < minimum) throw new Error('The selected score boundary is outside the live scheduling horizon. Choose Immediate.');
      return frame;
    } }); }
  catch { routingUnavailable = 'audio-preparation-resource-unavailable'; try { onInstrumentState({ laneId: 'all', state: 'unavailable', code: routingUnavailable }); } catch { /* Preparation cannot stop physics. */ } }
  try { if (laneInstruments && routed) materialPalettes = createMaterialPalettePreparation({ getCatalog: getInstrumentCatalog, getContext: () => audio?.getAudioContext?.(), prepareLane: laneInstruments.prepare, unassignLane: routed.unassign, assignment: routed.assignment, resourceBudget, onState: onInstrumentState }); } catch (error) { routingUnavailable = 'material-palette-owner-unavailable'; try { onInstrumentState({ laneId: 'material-palette', state: 'unavailable', code: error.message }); } catch {} }
  const clock = createAudioClockBridge({ getContext: () => audio?.getAudioContext?.(), nowMs: now,
    presentationDelayMs: /** @type {import('./AudioClockContracts.js').DurationMilliseconds} */ (presentationDelayMs), maxHorizonMs: /** @type {import('./AudioClockContracts.js').DurationMilliseconds} */ (5000) });
  /** @type {import('./AudioClockContracts.js').ExecutionEpoch | null} */
  let executionEpoch = null;
  let commandCapture = false, disposed = false, prepared = false, armEnabled = true, enableLease = null, previousGeneration = null, previousWorldId = null, previousTerrainRevision = null, executionSerial = 0;
  /** @type {import('./PhysicalPlaybackContracts.js').PhysicalScorePosition | null} */
  let pendingStartPosition = null;
  let sourceTempoBpm = null, qualitySampledAt = null, qualityContextEpoch = null, qualitySeries = null;
  let anchoredEpoch = null, anchoredBpm = null, rejected = 0, accepted = 0, degraded = 0, pendingAdmissions = 0, leaseFailures = 0;
  let surfaceBodies = null, sceneMorph = null, sceneSurface = null, sceneNetwork = null, sceneAcoustics = null, spatialPlayback = null;
  const effectStreamId = 'physical-effects-' + (++nextEffectStream); let effectClockAnchor = null;
  const effectCapture = createEffectPerformanceCapture({ owner: documentEpoch + ':effect-capture', streamId: effectStreamId, resourceBudget, getContext: () => audio?.getAudioContext?.(), getExecutionEpoch: () => executionEpoch, getAnchor: () => effectClockAnchor, isEnabled: isEffectCaptureEnabled, onReceipt });
  let latestSinkOutcome = null, lastMixPublication = null, declaredSourceLanes = null;
  let leaseUntil = null, leaseEpoch = null, leaseContext = null;
  let lastAudioEnabled = false, lastAudioContext = null;
  let displayKey = null, releaseDisplay = null, displayErrors = 0, displayBlocked = false;
  const retirement = createProcgenRetirementScope();
  const stopDisplay = () => {
    const release = releaseDisplay; releaseDisplay = null; displayKey = null;
    const receipt = createProcgenRetirementScope().retire([
      { name: 'display-source', run: () => release?.() },
      { name: 'display-view', run: () => { const manager = renderer?.actorEffects; if (manager) { manager.subscription?.(); manager.subscription = null; manager.clear({ profiles: false }); } } }
    ]);
    if (receipt.outcome !== 'complete') { displayErrors++; displayBlocked = true; } return receipt;
  };
  const prepareSceneBody = () => { if (continuationStaging) return; sceneAcoustics?.ensure().catch(() => {}); const lanes = getLanes(); if (lanes.some(lane => lane.materialPalette)) materialPalettes?.ensure(lanes, { isCurrent: () => !disposed && getLanes() === lanes }).catch(() => {}); if (sceneNetwork) sceneNetwork.ensure().catch(error => { try { onInstrumentState({ laneId: 'score-body', state: 'unavailable', code: error.code || error.message }); } catch {} }); if (sceneSurface) sceneSurface.ensure().catch(error => { try { onInstrumentState({ laneId: 'score-body', state: 'unavailable', code: error.code || error.message }); } catch {} }); if (sceneMorph && !sceneMorph.state().error && !sceneMorph.isPrepared()) sceneMorph.ensure().catch(error => { try { onInstrumentState({ laneId: 'score-body', state: 'unavailable', code: error.code || error.message }); } catch {} }); if (cavityBody) cavityBody.ensure().catch(error => { try { onInstrumentState({ laneId: 'score-body', state: 'unavailable', code: error.code || error.message }); } catch {} }); };
  const arm = () => {
    if (disposed || !armEnabled || !prepared || !session || !permitted() || !audio?.getState?.().enabled || enableLease) return;
    if (session.getState().enabled) { prepareSceneBody(); return; }
    const lease = {}; enableLease = lease;
    try {
      const serial = executionSerial;
      const current = () => !disposed && armEnabled && executionSerial === serial && permitted() && session.getState().enabled;
      Promise.resolve(session.enable()).then(enabled => {
        if (!enabled || enableLease !== lease || !current()) return;
        prepareSceneBody();
        if (!continuationStaging) void laneInstruments?.resumeInterrupted(() => materialLaneSources(getLanes()), current)
          .catch(error => { if (current()) onInstrumentState({ laneId: 'all', state: 'unavailable', code: error.code || 'preparation-failed' }); });
      }).catch(() => false).finally(() => { if (enableLease === lease) enableLease = null; });
    } catch { if (enableLease === lease) enableLease = null; }
  };
  const preparedPromise = nativeBackend ? Promise.resolve(nativeBackend.prepare(nativeResolution)).then(async receipt => {
    // Binding a stopped document can retire the initial session generation
    // before preparation settles. Recompile only the immutable default patch.
    if (!disposed && receipt?.reason === 'preparation-cancelled') receipt = await nativeBackend.prepare(nativeResolution);
    if (disposed) return false;
    prepared = receipt?.status === 'ready' && !routingUnavailable;
    arm();
    return prepared;
  }).catch(() => false) : Promise.resolve(false);
  const unsubscribe = audio?.subscribe?.(state => {
    const context = audio?.getAudioContext?.();
    if (!state.enabled || !session?.getState().enabled || context !== lastAudioContext) {
      clock.invalidate(); anchoredEpoch = null; anchoredBpm = null;
      leaseUntil = null; leaseEpoch = null; leaseContext = null;
    }
    if (state.enabled) { arm(); if (!continuationStaging && (!lastAudioEnabled || context !== lastAudioContext)) laneInstruments?.retry(materialLaneSources(getLanes())).catch(() => {}); }
    lastAudioEnabled = !!state.enabled; lastAudioContext = context;
  }) || null;
  let bodyBackend = null;
  try { bodyBackend = session?.observeBodyReceipts ? createPreparedBodyStrikeBackend({ owner: documentEpoch + ':finite-strikes', resourceBudget,
    resolveBody: id => surfaceBodies?.resolveActiveBody(id) || null, inventory: () => session.preparedBodyInventory(), enqueue: (id, command, expected) => session.enqueueBodyStrike(id, command, expected), panicBody: (id, expected) => session.panicPreparedBody(id, expected), observe: listener => session.observeBodyReceipts(listener),
    onReceipt: receipt => {
      try { onReceipt(receipt); } catch {}
      if (receipt.stage === 'body-strike-applied' && receipt.executionEpoch === executionEpoch) captureEffect('body-strike', { ownerRouteRevision: receipt.ownerRouteRevision, graphDefinitionHash: receipt.graphDefinitionHash, sampleRate: receipt.sampleRate, targetFrame: receipt.appliedFrame }, {
        nodeId: receipt.nodeId, sourceEventIds: receipt.source.sourceEventIds, executionEpoch: receipt.executionEpoch,
        clockAnchor: { intentId: receipt.source.intentId, sourceTargetFrame: receipt.targetFrame, executionEpoch: receipt.executionEpoch },
        strike: { ...receipt.source, x01: receipt.command.x01, y01: receipt.command.y01, amplitude01: receipt.command.amplitude01, pulseMilliseconds: [4, 8, 12][receipt.command.pulseIndex], applicationEvidence: receipt.applicationEvidence } });
      else if (receipt.status === 'rejected' || receipt.stage === 'body-strike-applied' || receipt.stage === 'body-strike-ended' && receipt.reasonCode !== 0 || receipt.stage === 'body-source-owner-retired') onReceipt({ status: 'rejected', stage: 'effect-performance-capture', reason: 'finite-body-source-not-completely-observed', acousticReceipt: false });
    } }) : null; } catch (error) { try { onInstrumentState({ laneId: 'prepared-body', state: 'unavailable', code: error.code || error.message }); } catch {} }
  const audioLatePolicy = createStrictLiveFramePolicy({ nowFrame: () => clock.currentFrame() });
  let cavityBackend = null;
  try { if (initialCavityBody && backend) cavityBackend = createCavitySourceAdmission({ backend, getBody: () => cavityBody, getContext: () => audio?.getAudioContext?.(), resourceBudget }); }
  catch (error) { disposed = true; error.retirement = retirement.retire([{ name: 'material-palette-owner', run: () => materialPalettes?.dispose() }, { name: 'lane-instruments', run: () => laneInstruments?.dispose() }, { name: 'audio-state-subscription', run: () => unsubscribe?.() }, { name: 'body-source-backend', run: () => bodyBackend?.dispose() }, { name: 'backend', run: () => (backend || nativeBackend)?.dispose?.() }, { name: 'session', run: () => session?.dispose?.() }, ...additionalOutputs.map((output, index) => ({ name: 'external-output-' + index, run: () => output.dispose() }))]); throw error; }
  const dispatcher = createCausalIntentDispatcher({ resourceBudget, getTempoBpm: () => sourceTempoBpm ?? scoreTimeline.currentSegment?.().tempoBpm ?? null,
    sinks: [...(backend ? [{ id: 'physical-browser-audio', route: 'local', backend: cavityBackend || backend, timeDomain: 'audio-sample-frames', getAdmissionIdentity: () => ({ connectionEpoch: backend.executionIncarnation?.() ?? null, routeRevision: routed?.routeRevision() ?? 0 }) }] : []), ...(bodyBackend ? [{ id: 'physical-shared-body', route: 'prepared-body', backend: bodyBackend, timeDomain: 'audio-sample-frames', getAdmissionIdentity: () => ({ connectionEpoch: bodyBackend.executionIncarnation?.() ?? null, routeRevision: routed?.routeRevision() ?? 0 }) }] : []), ...additionalOutputs.flatMap(output => output.sinks)],
    executionEpoch: () => executionEpoch,
    toTargetFrame: (scoreTime, batch, intent, sink) => sink.toTargetFrame ? sink.toTargetFrame(scoreTime, batch, intent) : permitted() && (!initialMorphMechanism || sceneMorph?.isPrepared()) && (!initialPreparedSurface || intent.kind === 'end' || sceneSurface?.state().prepared) && (!initialSympatheticBody || intent.kind === 'end' || sceneNetwork?.isPrepared()) && (!initialCavityBody || cavityBody?.canEmit(intent) || intent.kind === 'begin' && cavityBody?.qualification(intent)) ? clock.toTargetFrame(scoreTime, executionEpoch) : null,
    latePolicy: context => context.sink.latePolicy ? context.sink.latePolicy(context) : audioLatePolicy(context),
    onReceipt: receipt => { if (receipt.status !== 'rejected' && (!receipt.targetTimeDomain || receipt.targetTimeDomain === 'audio-sample-frames') && Number.isSafeInteger(receipt.sourceTargetFrame) && receipt.sourceTargetFrame >= 0 && receipt.executionEpoch === executionEpoch) { effectClockAnchor = Object.freeze({ intentId: receipt.intentId, sourceTargetFrame: receipt.targetFrame ?? receipt.sourceTargetFrame, executionEpoch }); effectCapture.flush(); } latestSinkOutcome = { status: receipt.status, reason: receipt.reason || null }; if (receipt.receiptVersion == null || receipt.receiptVersion === 1 || receipt.previousAdmissionStatus === 'deferred') { if (receipt.previousAdmissionStatus === 'deferred') pendingAdmissions--; if (receipt.status === 'accepted') accepted++; else if (receipt.status === 'degraded') degraded++; else if (receipt.status === 'deferred') pendingAdmissions++; else rejected++; } onReceipt(receipt); }
  });
  const captureEffect = effectCapture.capture;
  let unsubscribeEffectReceipts = null;
  const observeEffectReceipt = receipt => {
    if (disposed || receipt.status !== 'accepted' || receipt.stage !== 'spectral-capture-applied') return;
    const sources = receipt.windowSources;
    const current = sources?.sources.length && sources.sources.every(row => row.executionEpoch === executionEpoch);
    captureEffect('spectral-capture', receipt, { nodeId: receipt.nodeId, spectralCapture: receipt.spectralCapture,
      spectralFrameOffset: receipt.spectralFrameOffset ?? 0, sourceEventIds: current ? sources.sourceEventIds : [] });
  };
  let retiringTransport = null;
  const clearTransportRelease = () => {
    if (!retiringTransport) return;
    clearTimeout(retiringTransport.timer);
    retiringTransport = null;
  };
  const releaseTransport = (mode, context, ownerGeneration) => {
    const pending = { mode, timer: null, start: context.currentTime, serial: executionSerial, receipt: null };
    retiringTransport = pending;
    const poll = () => {
      if (retiringTransport !== pending || disposed) return;
      if (pending.serial !== executionSerial) { clearTransportRelease(); return; }
      const active = session.getState(), rack = session.inspectEffectGraph?.();
      if (active.ownerGeneration !== ownerGeneration || audio.getAudioContext() !== context || rack?.activeGraph || rack?.preparing || active.audioContinuation !== 'idle') { clearTransportRelease(); return; }
      if (active.enabled && context.state === 'running' &&
          (active.activeVoices && context.currentTime < pending.start + 4.1 || rack?.retiringGraphs && !rack.unresolvedRetirement)) {
        pending.timer = setTimeout(poll, 40); return;
      }
      retiringTransport = null;
      session.stop();
    };
    pending.timer = setTimeout(poll, 40);
  };
  const prepareEffectGraph = async (definition, options) => {
    clearTransportRelease();
    if (!session?.prepareEffectGraph) throw new Error('Physical owner effects are unavailable.');
    // Listen arms the document while a paused transport may have stopped
    // its private playback session. An explicit rack preparation may acquire
    // that session without playing a tick or starting a note.
    if (!session.getState().enabled) {
      const serial = executionSerial, context = audio?.getAudioContext?.();
      const current = () => !disposed && serial === executionSerial && permitted() && context?.state === 'running' &&
        audio.getAudioContext() === context && audio.getState().enabled && !options?.signal?.aborted && options?.isCurrent?.() !== false;
      if (!current() || !await preparedPromise || !current() || !await session.enable() || !current())
        throw new Error('Enable the current local audio owner before preparing a physical effect.');
    }
    const requestSerial = executionSerial;
    const result = await session.prepareEffectGraph(definition, { ...options,
      isCurrent: () => !disposed && executionSerial === requestSerial && options?.isCurrent?.() !== false });
    const state = session.getEffectPerformanceState?.();
    captureEffect('graph', state?.routeTransition ? { ...state, targetFrame: state.routeTransition.startFrame } : state, { definition: state?.definition, ...(state?.routeTransition ? { routeTransition: state.routeTransition } : {}), ...(unsubscribeEffectReceipts && state?.definition?.nodes.some(node => node.kind === 'spectral-freeze') ? { spectralCapturePolicy: SPECTRAL_CAPTURE_POLICY } : {}) }); return result;
  };
  const updateEffectGraph = (nodeId, values, frame, expected, cause = null) => {
    if (!session?.updateEffectGraph) throw new Error('Physical effect controls are unavailable.');
    const receipt = session.updateEffectGraph(nodeId, values, frame, expected), state = session.getEffectPerformanceState?.();
    if (state && receipt.status === 'accepted') captureEffect('control', { ...state, targetFrame: receipt.targetFrame }, { nodeId, values, sourceEventIds: cause?.sourceEventIds || [] }); return receipt;
  };
  const preparedBodies = () => surfaceBodies ||= createPreparedSurfaceBodyOwner({ documentEpoch, inventory: () => session?.preparedBodyInventory?.() || [], resourceBudget, onReceipt,
    apply: (nodeId, values, frame, expected, cause) => {
      if (!session?.updatePreparedBody) throw new Error('Prepared body routing is unavailable.');
      const receipt = session.updatePreparedBody(nodeId, values, frame, expected), current = session.getEffectPerformanceState?.();
      captureEffect('control', { ...current, ownerRouteRevision: receipt.ownerRouteRevision, graphDefinitionHash: receipt.graphDefinitionHash, sampleRate: audio.getAudioContext().sampleRate, targetFrame: receipt.targetFrame }, { nodeId, values, sourceEventIds: cause?.sourceEventIds || [] }); return receipt;
    },
    panicBody: (nodeId, expected) => { const receipt = session?.panicPreparedBody?.(nodeId, expected);
      if (receipt?.status === 'accepted') captureEffect('body-panic', { ...expected, sampleRate: audio.getAudioContext().sampleRate, targetFrame: Math.ceil(audio.getAudioContext().currentTime * audio.getAudioContext().sampleRate) }, { nodeId }); return receipt; },
    toFrame: (scoreTime, epoch, release) => { const frame = permitted() ? clock.toTargetFrame(scoreTime, epoch) : null; return release && Number.isSafeInteger(frame) ? Math.max(frame, clock.currentFrame()) : frame; } });
  const bindPreparedSurface = options => {
    if (!executionEpoch || !Number.isSafeInteger(previousGeneration)) throw new Error('Observe the current physical execution before binding its prepared surface.');
    const surface = getGraph().preparedSurfaces?.find(surface => surface.id === options.surfaceId);
    if (!surface || !preparedSurfaceMapCoversRevision(surface.surfaceMap, previousTerrainRevision)) throw new Error('The named surface map is missing or differs from the observed terrain revision.');
    return preparedBodies().bind({ ...options, preparationKinds: [...new Set(surface.preparations.map(preparation => preparation.kind))], lossMaskIds: surface.preparations.filter(preparation => preparation.kind === 'mode-loss').map(preparation => preparation.lossMaskId), surfaceRevision: surface.revision, surfaceMap: surface.surfaceMap, executionEpoch, worldId: previousWorldId, generation: previousGeneration });
  };
  const capturePreparedBodyContinuation = ({ audioFrame, sampleRate, graphHash = null, sourceOwnerRouteRevision = null, hostState = null, includeRouting = false }) => {
    const timeTransform = dispatcher.captureTimeTransform(), preparedBodies = surfaceBodies?.snapshot({ audioFrame, sampleRate }) || null, finiteSources = bodyBackend?.snapshot({ audioFrame, sampleRate }) || null;
    if (finiteSources?.pending.length) {
      const actual = new Map((hostState?.bodies || []).map(row => [row.nodeId, new Set(row.state.pending.map(record => record.command.token))]));
      for (const record of finiteSources.pending) if (!actual.get(record.body.nodeId)?.delete(record.token)) throw new Error('The finite source has no matching exciter in the common body image.');
      if ([...actual.values()].some(tokens => tokens.size)) throw new Error('The body image contains finite exciters without captured semantic ownership.');
    }
    const sceneOwners = { morph: sceneMorph?.snapshot({ audioFrame }) || null, network: sceneNetwork?.snapshot() || null, surface: sceneSurface?.snapshot() || null, cavity: cavityBody?.snapshot() || null };
    const travel = travelEffects.snapshot({ audioFrame, sampleRate, graphDefinitionHash: graphHash, ownerRouteRevision: sourceOwnerRouteRevision });
    const routing = includeRouting ? routed?.captureContinuation({ audioFrame }) : null;
    if (includeRouting && !routing) throw new Error('A complete owned routed source inventory is unavailable.');
    return routing || timeTransform || preparedBodies || finiteSources?.pending.length || finiteSources?.gates.length || travel || Object.values(sceneOwners).some(Boolean) ? { schema: 'lemmings-physical-body-continuation/v1', preparedBodies, finiteSources, timeTransform, sceneOwners, travel, ...(routing ? { routing, sourceExecutionEpoch: executionEpoch } : {}) } : null;
  };
  const prepareRestorationExecution = ({ worldId = null, generation = null, fromExecutionEpoch = null } = {}) => {
    if (disposed || executionEpoch !== null || previousGeneration !== null || typeof worldId !== 'string' || !worldId || !Number.isSafeInteger(generation) || generation < 0 || !Number.isSafeInteger(executionSerial + 2)) throw new Error('Prepare a continuation execution only in a fresh physical playback owner.');
    executionSerial++; let epoch = documentEpoch + ':' + worldId + ':' + generation + ':' + executionSerial;
    if (epoch === fromExecutionEpoch) epoch = documentEpoch + ':' + worldId + ':' + generation + ':' + (++executionSerial);
    executionEpoch = /** @type {import('./AudioClockContracts.js').ExecutionEpoch} */ (epoch); previousWorldId = worldId; previousGeneration = generation; effectClockAnchor = null;
    clock.invalidate(); anchoredEpoch = null; anchoredBpm = null;
    return Object.freeze({ executionEpoch: epoch, worldId, generation });
  };
  const stageAudioRoutingContinuation = ({ state = null, sources = [] } = {}) => {
    if (!state?.routing || !routed || !executionEpoch || previousGeneration === null || typeof state.sourceExecutionEpoch !== 'string') throw new Error('Prepare the fresh physical execution and complete routed image before rebinding sources.');
    const bindings = []; let primary = false;
    try {
      for (const [index, old] of state.routing.executions.entries()) {
        const current = old.executionEpoch === state.sourceExecutionEpoch;
        if (current && (primary || old.generation !== previousGeneration)) throw new Error('The captured physical source has an ambiguous current execution.');
        let execution;
        if (current) { execution = dispatcher.prepareRestoredExecution('physical-browser-audio', { executionEpoch, generation: previousGeneration }).execution; primary = true; }
        else { const registered = routed.backend.registerExecution({ executionEpoch: executionEpoch + ':restored-tail:' + index, generation: old.generation }); if (registered.status !== 'accepted') throw new Error('The historical tail execution could not be admitted.'); execution = registered.execution; }
        bindings.push({ fromExecutionEpoch: old.epoch, execution });
      }
      return routed.stageContinuation({ state: state.routing, sources, bindings });
    } catch (error) { if (!error.retirement) error.retirement = createProcgenRetirementScope().retire(bindings.map((binding, index) => ({ name: 'fresh-routing-root-' + index, run: () => { const result = routed.backend.retireExecution(binding.execution); if (result.status !== 'accepted') throw new Error('Routing root retirement was not accepted.'); return result.retirement; } }))); throw error; }
  };
  const restorePreparedBodyContinuation = async (state, { audioFrame = null, sourceAudioFrame = null, sampleRate = null, graphDefinitionHash = null, ownerRouteRevision = null, sourceOwnerRouteRevision = null, isCurrent = () => true, routingPlan = null } = {}) => {
    if (state === null) return null;
    if (state?.schema !== 'lemmings-physical-body-continuation/v1' || !executionEpoch || state.preparedBodies &&
        (state.preparedBodies.worldId !== previousWorldId || state.preparedBodies.generation !== previousGeneration) || (state.finiteSources?.executions.length || 0) > 1) throw new Error('The body continuation requires its matching fresh physical execution.');
    if (state.routing && (!routingPlan || routingPlan.schema !== 'lemmings-routed-restoration-plan/v1')) throw new Error('The captured source routing must be staged before aggregate activation.');
    const routing = state.routing ? routingPlan.commit({ audioFrame }) : null;
    const restored = await preparedBodies().restore(state.preparedBodies, { executionEpoch, audioFrame, sampleRate, isCurrent });
    const executionBindings = [];
    for (const source of state.finiteSources?.executions || []) {
      if (source.generation !== previousGeneration) throw new Error('A finite source belongs to another semantic generation.');
      const binding = dispatcher.prepareRestoredExecution('physical-shared-body', { executionEpoch, generation: previousGeneration });
      executionBindings.push({ fromExecutionEpoch: source.executionEpoch, execution: binding.execution });
    }
    const finite = state.finiteSources ? bodyBackend.restore(state.finiteSources, { bodyInstances: restored.bodyInstances, executionBindings, audioFrame, sampleRate, isCurrent }) : null;
    const frontier = { audioFrame, sourceAudioFrame, sampleRate, graphDefinitionHash, ownerRouteRevision, sourceOwnerRouteRevision, executionEpoch, worldId: previousWorldId, generation: previousGeneration, bodyInstances: restored.bodyInstances };
    const scenes = {};
    for (const [key, owner] of Object.entries({ morph: sceneMorph, network: sceneNetwork, surface: sceneSurface, cavity: cavityBody })) {
      if (!!owner !== !!state.sceneOwners?.[key]) throw new Error('The audio image requires its complete matching scene body ownership inventory.');
      if (owner) scenes[key] = owner.restore(state.sceneOwners[key], frontier);
    }
    const travel = travelEffects.restore(state.travel ?? null, { ...frontier, voices: travelEffectSources() });
    if (!isCurrent()) throw new Error('Scene body restoration was superseded.');
    previousTerrainRevision = state.preparedBodies?.bodies?.find(row => row.active)?.identity?.surfaceMap?.boundTopologyRevision ?? previousTerrainRevision;
    const timing = state.timeTransform ? dispatcher.restoreTimeTransform(state.timeTransform, { executionEpoch }) : null;
    return Object.freeze({ preparedBodies: restored, finiteSources: finite, timeTransform: timing, routing, sceneOwners: Object.freeze(scenes), travel, outputRequested: false });
  };
  const anchorAudioContinuation = ({ audioFrame = null, bpm = 120 } = {}) => {
    if (!executionEpoch || !world || typeof world !== 'object' || !('worldId' in world) || !('generation' in world) || !('tickIndex' in world) || typeof world.worldId !== 'string' || typeof world.generation !== 'number' || typeof world.tickIndex !== 'number' || !Number.isSafeInteger(world.tickIndex) || previousWorldId !== world.worldId || previousGeneration !== world.generation) throw new Error('Prepare the matching physical execution before anchoring its restored audio frame.');
    const score = scoreTimeline.map({ simTick: world.tickIndex });
    const anchor = clock.rebaseAtFrame({ executionEpoch, scoreEpoch: score.epoch, beat: score.beat, bpm: /** @type {import('./AudioClockContracts.js').TempoBpm} */ (bpm), audioFrame });
    anchoredEpoch = score.epoch; anchoredBpm = sourceTempoBpm = bpm; effectClockAnchor = null; return anchor;
  };
  const captureAudioState = (options = {}) => {
    if (!session?.detachAudioState || disposed) throw new Error('The current physical owner cannot capture its audio cone.');
    if (cavityBackend && (cavityBackend.cavityDiagnostics().pending || cavityBackend.cavityDiagnostics().producers)) throw new Error('Finish deferred cavity source admission before capturing its owned audio boundary.');
    const graph = getGraph(), epoch = executionEpoch;
    return session.detachAudioState({ ...options, graphRevision: graph.revision, isCurrent: () => !disposed && getGraph() === graph && executionEpoch === epoch && options.isCurrent?.() !== false,
      captureBindings: frontier => ({ schema: 'lemmings-physical-audio-bindings/v1', physical: capturePreparedBodyContinuation({ ...frontier, includeRouting: true }), extra: options.captureBindings?.(frontier) ?? null }) });
  };
  const captureAudioImage = async (options = {}) => {
    if (!session?.encodeAudioImage) throw new Error('Portable audio image preparation is unavailable.');
    const sources = session.instrumentSources().filter(row => typeof row.backend.detachSourceState === 'function').map(row => ({ sourceId: row.sourceId, reference: row.backend.sourceContentReference?.() }));
    if (sources.some(row => !row.reference)) throw new Error('Every captured source needs its immutable patch reference before detachment.');
    const cut = await captureAudioState(options); let image = null, failure = null, released = false; const retirement = createProcgenRetirementScope();
    try { image = await session.encodeAudioImage({ ...options, cut, sources, includeCheckpointEnvelope: options.includeCheckpointEnvelope ?? true }); }
    catch (error) { failure = error; }
    return Object.freeze({ schema: 'lemmings-captured-physical-audio/v1', metadata: () => ({ state: released ? 'released' : image ? 'portable-image-prepared' : 'raw-cut-retained', image: image?.metadata() || null, failure: failure ? { code: failure.code || failure.name, message: failure.message } : null }),
      cut: () => { if (released) throw new Error('The captured physical audio owner retired.'); return cut; }, image: () => { if (released) throw new Error('The captured physical audio owner retired.'); return image; },
      release() { if (released) return retirement.getReceipt(); released = true; return retirement.retire([{ name: 'portable-audio-image', run: () => image?.release() }, { name: 'captured-source-and-rack-cut', run: () => cut.metadata() ? cut.release() : true }]); } });
  };
  const setEffectBypass = (mode, expected) => { const state = session?.getEffectPerformanceState?.(), result = session?.setEffectBypass?.(mode, expected); if (result) captureEffect('bypass', state, { mode }); return result; };
  const travelEffects = createTravelEffectMotion({ resourceBudget, update: updateEffectGraph,
    bypass: setEffectBypass, toFrame: clock.toTargetFrame, onReceipt });
  try { if (initialMorphMechanism) sceneMorph = createSceneMorphMechanism({ mechanism: initialMorphMechanism, resourceBudget, prepareGraph: prepareEffectGraph, travelEffects, updateGraph: updateEffectGraph, toFrame: (time, epoch) => clock.toTargetFrame(time, epoch),
    scoreTimeFor: (batch, fact) => ({ ...scoreTimeline.map({ simTick: batch.tick, subTick: fact.subTick ?? 0, precision: fact.precision ?? 'tick' }), sourceTimeMs: batch.sourceTimeMs, sourceTickDurationMs: batch.tickDurationMs }), getContext: () => audio?.getAudioContext?.(), getOwnerState: () => session?.inspectEffectGraph?.(), onState: state => { if (state.prepared) try { onInstrumentState({ laneId: 'score-body', state: 'ready', mapHash: state.mapHash }); } catch {} } }); } catch (caught) { routingUnavailable = 'scene-body-resource-unavailable'; try { onInstrumentState({ laneId: 'score-body', state: 'unavailable', code: caught.code || caught.message }); } catch {} }
  try { if (initialCavityBody) { if (initialMorphMechanism) throw new Error('One physical owner cannot publish two competing scene body routes.'); cavityBody = createSceneCavityBody({ mechanism: initialCavityBody, getGraph, resourceBudget, prepareGraph: prepareEffectGraph, getContext: () => audio?.getAudioContext?.(), getOwnerState: () => session?.inspectEffectGraph?.(), onReceipt }); } } catch (caught) { routingUnavailable = 'scene-cavity-resource-unavailable'; try { onInstrumentState({ laneId: 'score-body', state: 'unavailable', code: caught.code || caught.message }); } catch {} }
  try { if (initialPreparedSurface) { if (initialMorphMechanism || initialCavityBody) throw new Error('One physical owner cannot publish competing scene body routes.'); sceneSurface = createScenePreparedSurface({ mechanism: initialPreparedSurface, getGraph, resourceBudget, prepareGraph: prepareEffectGraph, bindSurface: bindPreparedSurface, getContext: () => audio?.getAudioContext?.(), getOwnerState: () => session?.inspectEffectGraph?.(), onReceipt }); } } catch (caught) { routingUnavailable = 'scene-surface-resource-unavailable'; try { onInstrumentState({ laneId: 'score-body', state: 'unavailable', code: caught.code || caught.message }); } catch {} }
  try { if (initialSympatheticBody) { if (initialMorphMechanism || initialCavityBody || initialPreparedSurface) throw new Error('One physical owner cannot publish competing scene body routes.'); sceneNetwork = createSceneSympatheticBody({ mechanism: initialSympatheticBody, resourceBudget, prepareGraph: prepareEffectGraph, getContext: () => audio?.getAudioContext?.(), getOwnerState: () => session?.inspectEffectGraph?.(), onReceipt }); } } catch (caught) { routingUnavailable = 'scene-network-resource-unavailable'; try { onInstrumentState({ laneId: 'score-body', state: 'unavailable', code: caught.code || caught.message }); } catch {} }
  let cavityWakeQueued = false;
  const unsubscribeCavityState = cavityBody && session?.subscribe?.(() => {
    if (disposed || cavityWakeQueued || cavityBody.state().error !== 'waiting-for-previous-body-tail' || session.inspectEffectGraph?.()?.retiringGraphs) return;
    cavityWakeQueued = true; queueMicrotask(() => { cavityWakeQueued = false; if (!disposed && armEnabled && permitted()) prepareSceneBody(); });
  }) || null;
  const travelEffectSources = () => {
    const instruments = new Map(getGraph().instruments.filter(instrument => instrument.articulation?.sustain && ['signedX', 'signedY'].includes(instrument.articulation.orientation)).map(instrument => [instrument.id, instrument]));
    return engine ? engine.activeVoiceView({ limit: 64, instrumentIds: [...instruments.keys()] }) : [];
  };
  const prepareTravelEffect = async ({ voiceId, generation, ...parameters }, options = {}) => {
    if (disposed || !session?.prepareEffectGraph || !travelEffectSources().some(voice => voice.voiceId === voiceId && voice.generation === generation)) throw new Error('Choose an active sustained signed-distance voice before preparing travel color.');
    const model = createTravelColorationRecipe(parameters), state = await prepareEffectGraph(model.graph, { ...options, isCurrent: () => !disposed && (!options.isCurrent || options.isCurrent()) });
    const expected = { graphDefinitionHash: state.activeGraph.hash, ownerRouteRevision: state.revision };
    try {
      const source = travelEffectSources().find(voice => voice.voiceId === voiceId && voice.generation === generation);
      if (!source || disposed) throw new Error('The selected physical travel voice ended during preparation.');
      travelEffects.bind({ voiceId, generation, instrumentId: source.instrumentId, control: model.control, expected }); return Object.freeze({ model, state });
    } catch (error) { try { setEffectBypass('tail', expected); } catch {} throw error; }
  };
  const prepareMorphEffect = async ({ voiceId = null, generation = null, ...parameters }, options = {}) => {
    const context = audio.getAudioContext?.();
    if (disposed || !session?.prepareEffectGraph || context?.state !== 'running') throw new Error('Enable the canonical physical audio owner before preparing a live morph body.');
    const check = () => { options.signal?.throwIfAborted(); if (disposed || audio.getAudioContext() !== context || context.state !== 'running' || options.isCurrent && !options.isCurrent()) throw new Error('The physical owner, clock or reviewed morph source changed.'); if (voiceId !== null && !travelEffectSources().some(voice => voice.voiceId === voiceId && voice.generation === generation)) throw new Error('The selected observed travel voice ended before morph publication.'); };
    check(); const model = await createResonatorMorphGraph(parameters, context.sampleRate); check();
    const state = await prepareEffectGraph(model.graph, { ...options, isCurrent: () => { try { check(); return true; } catch { return false; } } }), expected = { graphDefinitionHash: state.activeGraph.hash, ownerRouteRevision: state.revision };
    try { check(); if (voiceId !== null) { const source = travelEffectSources().find(voice => voice.voiceId === voiceId && voice.generation === generation); travelEffects.bind({ voiceId, generation, instrumentId: source.instrumentId, control: model.control, expected }); } else travelEffects.clear('manual-morph-prepared'); return Object.freeze({ model, state }); }
    catch (error) { try { setEffectBypass('tail', expected); } catch {} throw error; }
  };
  let engine;
  const activityOutput = () => {
    const external = externalEnabled(); let lastSinkOutcome = latestSinkOutcome;
    if (external) for (const output of additionalOutputs) { try { if (output.enabled()) { const receipt = output.lastOutcome?.(); if (receipt) lastSinkOutcome = { status: receipt.status, stage: receipt.stage, reason: receipt.reason || null }; } } catch { /* One output observer cannot affect the physical score. */ } }
    return { status: external ? 'available' : !prepared || routingUnavailable || initialMorphMechanism && !sceneMorph?.isPrepared() || initialCavityBody && !cavityBody?.state().prepared || initialPreparedSurface && !sceneSurface?.state().prepared || initialSympatheticBody && !sceneNetwork?.isPrepared() ? 'unavailable' : !session?.getState().enabled ? 'disabled' : 'available', lastSinkOutcome };
  };
  try {
    if (session) sceneAcoustics = createSceneAcousticMap({ getGraph, getContext: () => audio?.getAudioContext?.(), session, onState: onInstrumentState });
    spatialPlayback = createCausalSpatialPlayback({ getGraph, world, session, resourceBudget, onReceipt, getContext: () => audio?.getAudioContext?.(), getExecutionEpoch: () => executionEpoch, isCaptureEnabled: isEffectCaptureEnabled,
      getSources: () => routed?.spatialSources() || [], updateSources: (states, frame) => routed?.updateSpatialStates(states, frame) || [],
      toFrame: time => clock.toTargetFrame(time?.epoch ? time : scoreTimeline?.map(time), executionEpoch),
      getCameraPosition: batch => { const snapshot = renderer?.presentation?.getSnapshot?.(); return snapshot && snapshot.worldId === batch.worldId && snapshot.generation === batch.generation && snapshot.rows.length && renderer?.presentation?.valid?.(snapshot) ? { x: snapshot.originX + snapshot.viewWidth / 2, y: (Math.min(...snapshot.rows.map(row => row.sourceY)) + Math.max(...snapshot.rows.map(row => row.sourceY + row.sourceHeight))) / 2 } : null; } });
    unsubscribeEffectReceipts = session?.observeEffectReceipts?.(observeEffectReceipt); engine = createCausalMusicEngine({ getGraph, scoreTimeline, resourceBudget, world, onIntentProvenance, getActivityOutputState: activityOutput,
      getLaneState: laneId => { const id = typeof laneId === 'number' ? getLanes()[laneId]?.id : laneId, mix = laneMix.mix(id); return { available: !!mix && !mix.muted && !mix.soloSuppressed }; },
      getPerformanceState: () => captureCausalPerformanceState(getLanes(), getActorTimbreLocks()),
      getOnsetControls: (laneId, identity) => actorTimbreControls((typeof laneId === 'number' ? getLanes()[laneId] : getLanes().find(lane => lane.id === laneId))?.instrumentControls, getActorTimbreLocks(), identity),
      getTimeTransformPolicy: laneId => (typeof laneId === 'number' ? getLanes()[laneId] : getLanes().find(lane => lane.id === laneId))?.timeTransform || null,
      getScoreContextPolicy: laneId => (typeof laneId === 'number' ? getLanes()[laneId] : getLanes().find(lane => lane.id === laneId))?.scoreContext || null,
      getPianoPolicy: laneId => (typeof laneId === 'number' ? getLanes()[laneId] : getLanes().find(lane => lane.id === laneId))?.piano || null,
      getPianoControls: laneId => (typeof laneId === 'number' ? getLanes()[laneId] : getLanes().find(lane => lane.id === laneId))?.pianoControls || null,
      getOrchestralPolicy: laneId => (typeof laneId === 'number' ? getLanes()[laneId] : getLanes().find(lane => lane.id === laneId))?.orchestral || null,
      getPercussionPolicy: laneId => (typeof laneId === 'number' ? getLanes()[laneId] : getLanes().find(lane => lane.id === laneId))?.percussion || null,
      getPhysicalControlKinds: laneId => causalLanePhysicalControlKinds(typeof laneId === 'number' ? getLanes()[laneId] : getLanes().find(lane => lane.id === laneId)),
      deliver: (intents, batch, bodyCommands = []) => {
        // A silent startup has no committed local audio timeline. Correlate
        // the first sounding batch after observation, before mapping any
        // targets. Once published, never move that epoch to rescue late notes.
        if (pendingStartPosition && executionEpoch && (intents.length || bodyCommands.length) && prepared && permitted() && session?.getState().enabled) {
          const position = pendingStartPosition;
          pendingStartPosition = null;
          try {
            clock.rebase({ executionEpoch, scoreEpoch: position.epoch, beat: position.beat, hostMs: now(),
              bpm: /** @type {import('./AudioClockContracts.js').TempoBpm} */ (sourceTempoBpm), reason: 'first-physical-batch' });
            anchoredEpoch = position.epoch; anchoredBpm = sourceTempoBpm;
            session.setCaptureContext?.({ worldId: batch.worldId, graphRevision: getGraph()?.revision ?? null, routeRevision: routed?.routeRevision() ?? 0, scoreMapping: clock.getAnchor() });
          } catch { clock.invalidate(); anchoredEpoch = null; }
        }
        let spatialIntents = intents, spatialObserved = false;
        try { spatialIntents = spatialPlayback.before(intents, batch); spatialObserved = true; } catch { spatialIntents = intents.map(intent => intent.kind === 'begin' && getGraph().instruments.some(instrument => instrument.id === intent.mappingId && instrument.spatialAttachment) ? { ...intent, spatialUnavailable: 'spatial-observer-unavailable' } : intent); onReceipt({ status: 'rejected', stage: 'world-spatial-observation', reason: 'spatial-observer-unavailable', batchId: batch.batchId, acousticReceipt: false }); }
        const receipts = dispatcher.dispatch(spatialIntents, batch); if (spatialObserved) try { spatialPlayback.after(); } catch { onReceipt({ status: 'rejected', stage: 'world-spatial-observation', reason: 'spatial-source-update-unavailable', batchId: batch.batchId, acousticReceipt: false }); } for (const output of additionalOutputs) output.flushSourceControls?.(batch); const admissions = new Map(), audioAdmissions = new Map();
        for (const receipt of receipts) {
          if (receipt.sinkId === 'physical-browser-audio') audioAdmissions.set(receipt.intentId, receipt.status);
          if (!admissions.has(receipt.intentId) || ['accepted', 'degraded'].includes(receipt.status)) admissions.set(receipt.intentId, receipt.status);
        }
        if (harmony.enabled()) { try { harmony.observe(intents, receipts); } catch { try { harmony.selectLane(null); } catch {} } }
        sceneMorph?.consume(intents, audioAdmissions, batch, executionEpoch); travelEffects.consume(intents, executionEpoch);
        for (const command of bodyCommands) { if (surfaceBodies) surfaceBodies.consume(command, executionEpoch); else onReceipt({ status: 'rejected', stage: 'prepared-body-control', commandId: command.commandId, sourceEventIds: command.sourceEventIds, reason: 'prepared-surface-not-bound', acousticReceipt: false }); }
        for (const intent of intents) if (intent.kind === 'begin') { const lane = typeof intent.laneId === 'number' ? getLanes()[intent.laneId] : getLanes().find(lane => lane.id === intent.laneId); if (lane) laneMix.record(lane.id, now(), admissions.get(intent.intentId) || 'unavailable'); } return receipts; } });
    engine.prepareGraph(getGraph()).commit();
  } catch (error) { disposed = true; error.retirement = retirement.retire([
    ...additionalOutputs.map((output, index) => ({ name: 'external-output-' + index, run: () => output.dispose() })),
    { name: 'scene-acoustic-preparation', run: () => sceneAcoustics?.dispose() }, { name: 'world-spatial-controls', run: () => spatialPlayback?.dispose() },
    { name: 'scene-network-mechanism', run: () => sceneNetwork?.dispose() }, { name: 'scene-surface-mechanism', run: () => sceneSurface?.dispose() }, { name: 'scene-morph-mechanism', run: () => sceneMorph?.dispose() }, { name: 'scene-cavity-body', run: () => cavityBody?.dispose() }, { name: 'cavity-state-subscription', run: () => unsubscribeCavityState?.() }, { name: 'cavity-source-buffer', run: () => cavityBackend?.disposeCavityBuffer() }, { name: 'causal-observer-storage', run: () => engine?.dispose() }, { name: 'audio-state-subscription', run: () => unsubscribe?.() }, { name: 'dispatcher', run: () => dispatcher.dispose() },
    { name: 'material-palette-owner', run: () => materialPalettes?.dispose() }, { name: 'lane-instruments', run: () => laneInstruments?.dispose() }, { name: 'effect-receipt-subscription', run: () => unsubscribeEffectReceipts?.() }, { name: 'effect-capture', run: () => effectCapture.dispose() }, { name: 'body-source-backend', run: () => bodyBackend?.dispose() }, { name: 'backend', run: () => (backend || nativeBackend)?.dispose?.() }, { name: 'session', run: () => session?.dispose?.() }
  ]); throw error; }
  const refreshDisplay = batch => {
    const manager = renderer?.actorEffects, state = audio?.getState?.(), owner = session?.getState?.().ownerId;
    if (!backend || !manager || manager.retired || !manager.visible || !permitted() || !state?.enabled || !session?.getState().enabled) { if (displayKey) stopDisplay(); return; }
    if (displayBlocked) return;
    const graphRevision = getGraph()?.revision, routeRevision = routed?.routeRevision() ?? 0, contextEpoch = state.contextEpoch;
    if (!Number.isSafeInteger(contextEpoch) || !Number.isSafeInteger(graphRevision) || typeof owner !== 'string') return;
    backend.setDisplayContext?.({ worldId: batch.worldId, graphRevision, routeRevision });
    const actorIds = [];
    if (Number.isSafeInteger(manager.inspectedActorId)) actorIds.push(manager.inspectedActorId);
    for (const actorId of renderer.effectTelemetryActors || []) { if (actorIds.length >= 16) break; if (!actorIds.includes(actorId)) actorIds.push(actorId); }
    if (!actorIds.length) { if (displayKey) stopDisplay(); return; }
    const identity = { worldId: batch.worldId, generation: batch.generation, executionEpoch, contextEpoch, graphRevision, routeRevision };
    const key = JSON.stringify([batch.worldId, batch.generation, executionEpoch, contextEpoch, graphRevision, routeRevision, actorIds]);
    if (key === displayKey && manager.subscription) return;
    if (releaseDisplay) { const receipt = stopDisplay(); if (receipt.outcome !== 'complete') return; }
    const release = connectProcgenActorEffectSource({ renderer, owner, identity, actorIds,
      backend: { observeDisplaySamples: (listener, options) => dispatcher.observeDisplaySamples('physical-browser-audio', listener, options) },
      getCorrelation: sample => clock.correlateDisplay({ executionEpoch: sample.executionEpoch, contextEpoch: sample.contextEpoch }), maxVoices: 16, rateHz: 20 });
    if (release) { releaseDisplay = release; displayKey = key; }
  };
  let lastPerformancePublication = null;
  const synchronizePerformance = () => {
    const context = audio?.getAudioContext?.(); if (!prepared || !permitted() || !session?.getState().enabled || !context) return { status: 'rejected', reason: 'performance-audio-unavailable' };
    return lastPerformancePublication = routed?.synchronizePerformance(Math.ceil((context.currentTime + 0.005) * context.sampleRate)) || { status: 'rejected', reason: 'performance-renderer-unavailable' };
  };
  const synchronizeLaneMix = () => {
    const lanes = getLanes();
    if (lanes !== declaredSourceLanes) {
      const change = declaredSourceLanes && procgenLaneCollectionChange(declaredSourceLanes, lanes);
      if (!change || change.structural) session?.configureLaneSources?.(lanes.map(lane => lane.id)); declaredSourceLanes = lanes;
    }
    laneMix.synchronize(lanes);
    for (const output of additionalOutputs) { try { output.synchronizeLaneMix?.(); } catch { /* Output safety reconciliation cannot stop the physical world. */ } }
    const revision = laneMix.revision(), context = audio?.getAudioContext?.();
    if (lastMixPublication?.revision === revision && lastMixPublication.context === context && lastMixPublication.executionEpoch === executionEpoch) return { status: 'accepted', stage: 'unchanged' };
    const receipt = routed?.synchronizeLaneMix(clock.currentFrame()) || { status: 'rejected', reason: 'lane-mix-renderer-unavailable' };
    if (receipt.status === 'accepted') lastMixPublication = { revision, context, executionEpoch }; return receipt;
  };
  /** @param {import('./PhysicalPlaybackContracts.js').PhysicalBatchSource} batch @param {{bpm?: number, playing?: boolean, position?: import('./PhysicalPlaybackContracts.js').PhysicalScorePosition | null}} options */
  const processBatch = (batch, { bpm, playing = true, position = null } = {}) => {
    if (disposed || !playing) return Object.freeze([]);
    clearTransportRelease();
    sourceTempoBpm = bpm;
    if (!permitted() && session?.getState().enabled) stop();
    armEnabled = true;
    const nextEpoch = /** @type {import('./AudioClockContracts.js').ExecutionEpoch} */ (`${documentEpoch}:${batch.worldId}:${batch.generation}:${executionSerial}`);
    if (previousGeneration !== null && previousGeneration !== batch.generation) {
      dispatcher.cancelGeneration(previousGeneration, executionEpoch);
      clock.invalidate(); anchoredEpoch = null;
    }
    previousGeneration = batch.generation; previousWorldId = batch.worldId; previousTerrainRevision = batch.terrainRevisionAfter ?? batch.snapshot?.terrainRevision ?? null;
    if (executionEpoch !== nextEpoch) { effectClockAnchor = null; if (executionEpoch !== null) { effectCapture.invalidate('physical-execution-changed-before-effect-clock-anchor'); surfaceBodies?.clear('physical-execution-changed'); } }
    executionEpoch = nextEpoch;
    cavityBody?.observe(batch, executionEpoch); sceneSurface?.observe(batch, executionEpoch);
    arm();
    const score = position || scoreTimeline.map({ simTick: batch.tick });
    const tempo = /** @type {import('./AudioClockContracts.js').TempoBpm} */ (bpm);
    for (const output of additionalOutputs) {
      try { output.observe(score, { bpm, executionEpoch, generation: batch.generation, worldId: batch.worldId, batchId: batch.batchId, scoreContext: getScoreContext() }); } catch { try { onInstrumentState({ laneId: 'external', state: 'unavailable', code: 'external-clock-unavailable' }); } catch {} }
    }
    const waitForFirstSource = anchoredEpoch === null && !continuationStaging && !commandCapture && !isEffectCaptureEnabled() &&
      !externalEnabled() && !sceneMorph && !sceneSurface && !sceneNetwork && !cavityBody;
    pendingStartPosition = waitForFirstSource ? score : null;
    if (!waitForFirstSource && prepared && permitted() && session?.getState().enabled &&
        (!clock.isAnchored(executionEpoch, score.epoch, tempo) || anchoredEpoch !== score.epoch || anchoredBpm !== bpm)) {
      try {
        effectClockAnchor = null; clock.rebase({ executionEpoch, scoreEpoch: score.epoch, beat: score.beat, hostMs: now(), bpm: tempo,
          reason: anchoredEpoch === null ? 'start' : 'source-change' });
        anchoredEpoch = score.epoch; anchoredBpm = bpm;
      } catch { clock.invalidate(); anchoredEpoch = null; }
    }
    session?.setCaptureContext?.({ worldId: batch.worldId, graphRevision: getGraph()?.revision ?? null,
      routeRevision: routed?.routeRevision() ?? 0, scoreMapping: clock.getAnchor() });
    if (routed && prepared && permitted() && session?.getState().enabled) {
      const frame = clock.currentFrame(), context = audio.getAudioContext(), rate = context?.sampleRate;
      if (Number.isSafeInteger(frame) && Number.isFinite(rate) && (leaseEpoch !== executionEpoch || leaseContext !== context || leaseUntil == null || frame + rate * 4 >= leaseUntil)) {
        const until = frame + Math.ceil(rate * 10);
        if (dispatcher.renewExecutionLease(batch.generation, executionEpoch, until).status === 'accepted') { leaseUntil = until; leaseEpoch = executionEpoch; leaseContext = context; }
        else leaseFailures++;
      }
    }
    synchronizeLaneMix(); synchronizePerformance();
    const runtimeObservation = !commandCapture && laneInstruments?.needsRealizationObservation() ? audio?.getAudioRuntimeObservation?.() : null;
    const statistics = runtimeObservation?.playbackStats;
    if (!statistics?.metrics || !['observed-no-browser-timestamp', 'unchanged-no-browser-timestamp'].includes(statistics.freshness)) {
      if (qualitySeries !== null) {
        laneInstruments?.observeRealizationPressure(null);
        qualitySampledAt = qualityContextEpoch = qualitySeries = null;
      }
    } else if (statistics.sampledAtHostMs !== qualitySampledAt || runtimeObservation.contextEpoch !== qualityContextEpoch || runtimeObservation.series !== qualitySeries) {
      qualitySampledAt = statistics.sampledAtHostMs;
      qualityContextEpoch = runtimeObservation.contextEpoch;
      qualitySeries = runtimeObservation.series;
      laneInstruments.observeRealizationPressure({
        contextEpoch: qualityContextEpoch, series: qualitySeries, audioFrame: clock.currentFrame(), sampleRate: runtimeObservation.actualSampleRate,
        underrunEvents: statistics.metrics.underrunEvents, deadlineUtilization01: null
      });
    }
    try { refreshDisplay(batch); } catch { displayErrors++; }
    try { return engine.processBatch(batch); } catch (error) { error.playbackRetirement = stop(); throw error; }
    finally { pendingStartPosition = null; }
  };
  const stop = (reason = 'owner-stop') => {
    // A paused snapshot has no new output boundary to revoke. In particular,
    // do not abort a saved sample patch being prepared after Undo or Redo.
    if (reason === 'paused-snapshot' && !disposed && !armEnabled && !enableLease && previousGeneration == null &&
        !retiringTransport && !externalEnabled() && session) {
      const state = session.getState(), rack = session.inspectEffectGraph?.();
      if (!state.enabled && !state.activeVoices && !state.pendingNotes && state.status !== 'unlocking' && state.status !== 'error' &&
          (!state.audioContinuation || state.audioContinuation === 'idle') && !rack?.activeGraph && !rack?.preparing &&
          !rack?.retiringGraphs && !rack?.unresolvedRetirement) return createProcgenRetirementScope().retire();
    }
    const transport = reason === 'paused' || reason === 'stopped';
    const context = transport ? audio?.getAudioContext?.() : null;
    if (retiringTransport && transport && (reason === 'paused' || reason === retiringTransport.mode)) return retiringTransport.receipt;
    const draining = retiringTransport !== null;
    clearTransportRelease();
    const state = transport ? session?.getState() : null;
    const release = !disposed && transport && !draining && previousGeneration !== null &&
      state?.enabled && state.audioContinuation === 'idle' && context?.state === 'running' &&
      !session.inspectEffectGraph?.()?.preparing && (state.activeVoices > 0 || !!session.inspectEffectGraph?.()?.activeGraph);
    if (release) {
      try {
        if (session.inspectEffectGraph?.()?.activeGraph) setEffectBypass(reason === 'paused' ? 'tail' : 'neutral');
      } catch { return stop(); }
    } else captureEffect('bypass', session?.getEffectPerformanceState?.(), { mode: 'owner-stop' });
    effectCapture.invalidate(); effectClockAnchor = null;
    armEnabled = false; enableLease = null;
    const generation = previousGeneration, epoch = executionEpoch;
    executionSerial++; previousGeneration = null; previousWorldId = null; previousTerrainRevision = null; executionEpoch = null;
    leaseUntil = null; leaseEpoch = null; leaseContext = null;
    const receipt = createProcgenRetirementScope().retire([
      { name: 'scene-acoustic-stop', run: () => sceneAcoustics?.reset() }, { name: 'spatial-observation-stop', run: () => spatialPlayback?.reset() },
      { name: 'surface-contact-bindings', run: () => surfaceBodies?.clear('playback-stopped') },
      { name: 'scene-network-stop', run: () => sceneNetwork?.reset() }, { name: 'scene-surface-stop', run: () => sceneSurface?.reset() }, { name: 'scene-morph-stop', run: () => sceneMorph?.reset() }, { name: 'scene-cavity-stop', run: () => cavityBody?.reset() }, { name: 'travel-effect-control', run: () => travelEffects.clear('playback-stopped', true) },
      { name: 'display-observation', run: stopDisplay },
      { name: 'dispatch-generation', run: () => { if (generation !== null) return dispatcher.cancelGeneration(generation, epoch, release ? reason : null); } },
      { name: 'audio-session', run: () => release ? releaseTransport(reason, context, state.ownerGeneration) : session?.stop?.() },
      { name: 'clock', run: () => { clock.invalidate(); anchoredEpoch = null; anchoredBpm = null; } }
    ]);
    if (release && retiringTransport) {
      retiringTransport.receipt = receipt;
      const pending = retiringTransport;
      receipt.completion.then(outcome => {
        if (outcome.outcome !== 'complete' && retiringTransport === pending) stop();
      });
    }
    return receipt;
  };
  /** @param {{correlate?: boolean, contextEpoch?: number | null}} [options] @returns {import('../../midi-ui/AudioRuntimeContracts.js').AudioPhysicalLatencySnapshot} */
  const latencyState = ({ correlate = true, contextEpoch = null } = {}) => {
    const context = audio?.getAudioContext?.();
    const correlation = !disposed && correlate && executionEpoch !== null && contextEpoch !== null && permitted()
      ? clock.correlateDisplay({ executionEpoch, contextEpoch }) : null;
    return Object.freeze({ contextEpoch, sampleRate: context?.sampleRate ?? null, presentationDelayMs,
      effects: disposed ? null : session?.getEffectLatencyState?.() || null, correlation });
  };
  const dispose = () => {
    if (retirement.getReceipt()) return retirement.getReceipt();
    disposed = true;
    return retirement.retire([
      { name: 'audio-state-subscription', run: () => unsubscribe?.() },
      { name: 'playback-stop', run: stop }, { name: 'scene-acoustic-source', run: () => sceneAcoustics?.dispose() }, { name: 'world-spatial-source', run: () => spatialPlayback?.dispose() }, { name: 'scene-network-owner', run: () => sceneNetwork?.dispose() }, { name: 'scene-surface-owner', run: () => sceneSurface?.dispose() }, { name: 'scene-morph-owner', run: () => sceneMorph?.dispose() }, { name: 'scene-cavity-owner', run: () => cavityBody?.dispose() }, { name: 'cavity-state-subscription', run: () => unsubscribeCavityState?.() }, { name: 'cavity-source-buffer', run: () => cavityBackend?.disposeCavityBuffer() }, { name: 'surface-body-binding-storage', run: () => surfaceBodies?.dispose() }, { name: 'motion-effect-owner', run: () => travelEffects.dispose() }, { name: 'dispatcher', run: () => dispatcher.dispose() },
      { name: 'causal-observer-storage', run: () => engine.dispose() }, { name: 'effect-receipt-subscription', run: () => unsubscribeEffectReceipts?.() }, { name: 'effect-capture', run: () => effectCapture.dispose() }, { name: 'body-source-backend', run: () => bodyBackend?.dispose() },
      { name: 'harmony-observation', run: () => harmony.dispose() },
      { name: 'material-palette-preparation', run: () => materialPalettes?.dispose() }, { name: 'lane-instrument-preparation', run: () => laneInstruments?.dispose() },
      { name: 'instrument-backend', run: () => (backend || nativeBackend)?.dispose?.() }, { name: 'audio-session', run: () => session?.dispose?.() },
      ...additionalOutputs.map((output, index) => ({ name: 'external-output-' + index, run: () => output.dispose() }))
    ]);
  };
  const api = { engine, processBatch, stop, dispose, spatialState: options => spatialPlayback?.diagnostics(options) || null, acousticMapState: () => sceneAcoustics?.state() || null, prepareAcousticMap: (map, options) => session?.prepareAcousticMap?.(map, options), retryAcousticMap: () => { sceneAcoustics?.retry(); return sceneAcoustics?.ensure(); }, capturePreparedBodyContinuation, prepareRestorationExecution, restorePreparedBodyContinuation, stageAudioRoutingContinuation, anchorAudioContinuation,
    audioContinuation: Object.freeze({ prepareSources: async options => { const { preparePhysicalContinuationSources } = await import('./PhysicalContinuationSources.js'); return preparePhysicalContinuationSources({ owner: api, lanes: getLanes(), ...options }); }, enable: () => session?.enable?.(), context: () => audio?.getAudioContext?.(), assignment: lane => routed?.assignmentBackend(lane) || null,
      provider: () => audio?.getSoundMaterialProvider?.(), createSource: options => session?.createWorkletInstrumentBackend?.(options),
      capabilities: () => { const sources = session?.instrumentSources?.() || [], owned = sources.filter(row => typeof row.backend.detachSourceState === 'function'), uncovered = sources.some(row => !owned.includes(row) && row.backend.sourceCaptureStatus?.().quiescent !== true), ready = !!session?.getState().enabled && !!executionEpoch && !initialMorphMechanism && !initialCavityBody && !initialPreparedSurface && !initialSympatheticBody && !getGraph()?.acousticMap && !getLanes().some(lane => lane.materialPalette) && !externalEnabled() && owned.length > 0 && owned.length <= 16 && !uncovered && owned.every(row => row.backend.sourceContentReference?.() && row.backend.renderDiagnostics().readiness === 'ready');
        return Object.freeze({ ready, externalOutput: externalEnabled(), sceneBody: !!initialMorphMechanism || !!initialCavityBody || !!initialPreparedSurface || !!initialSympatheticBody, ownedSources: owned.length, uncoveredSources: uncovered, sourceEpoch: executionEpoch }); },
      setCommandCapture: value => { commandCapture = value === true; }, activate: () => { continuationStaging = false; return true; }, sources: () => session?.instrumentSources?.() || [], capture: captureAudioState, captureImage: captureAudioImage, encode: options => session?.encodeAudioImage?.(options), prepare: options => session?.prepareAudioCutContinuation?.(options), prepareImage: options => session?.prepareAudioImageContinuation?.(options), restore: options => session?.restoreAudioState?.({ ...options, route: 'owner-live' }) }),
    closeLaneMeter: () => session?.closeLaneMeter?.(),
    readLaneMeter: laneId => {
      if (!permitted()) { session?.closeLaneMeter?.(); return null; }
      return session?.readLaneMeter?.(laneId) ?? null;
    },
    effectSourceVoices: () => engine.activeVoiceView({ limit: 4096 }).filter(voice => session?.isSourceVoiceAvailable?.({ voiceId: voice.voiceId, generation: voice.generation })).slice(0, 64),
    isEffectSourceVoiceAvailable: member => session?.isSourceVoiceAvailable?.(member) || false, synchronizeLaneMix, synchronizePerformance,
    performanceView: laneId => Object.freeze({ status: lastPerformancePublication?.status || 'unavailable', acousticReceipt: false, outcomes: Object.freeze((lastPerformancePublication?.outcomes || []).filter(outcome => outcome.laneId === laneId)) }), travelEffectSources, prepareTravelEffect, prepareMorphEffect, clearTravelEffect: () => travelEffects.clear('performer-disarmed'), laneMixView: laneId => laneMix.view(laneId, { nowMs: now(), connected: externalEnabled() || permitted() && !!session?.getState().enabled }),
    preparedBodyAnatomy: () => { surfaceBodies?.prune(); return Object.freeze({ surfaces: surfaceBodies?.state() || null, finiteSources: bodyBackend?.diagnostics({ includeSources: true }) || null, sceneSurface: sceneSurface?.state() || null, sceneNetwork: sceneNetwork?.state() || null }); }, sceneSympatheticBody: () => sceneNetwork?.source() || null, bindPreparedSurface, preparedSurfaceDefinitions: () => getGraph().preparedSurfaces || [], preparedSurfaceBodies: () => { surfaceBodies?.prune(); return surfaceBodies?.state() || null; }, prepareEffectGraph, updateEffectGraph, setEffectBypass, inspectEffectGraph: options => session?.inspectEffectGraph?.(options) || null, ready: () => preparedPromise,
    instrumentTransitionCapabilities: () => Object.freeze({ defaultPolicy: 'new-notes-only', policies: INSTRUMENT_SWITCH_MODES,
      boundaries: Object.freeze(['immediate', 'next-beat', 'next-bar']), heldFidelity: 'new-realizations;no-phase-or-sample-cursor-transfer', overlap: 'admitted-before-outgoing-release', fallback: 'new-notes-only' }),
    prepareRestorationLane: (laneId, reference, options) => continuationStaging && laneInstruments ? laneInstruments.prepare(laneId, reference, options) : Promise.reject(new Error('Historical source preparation requires a fresh staged physical owner.')),
    prepareLaneInstrument: (laneId, reference, options) => laneInstruments ? laneInstruments.prepare(laneId, reference, options) : Promise.reject(new Error('Lane instrument routing is unavailable.')),
    synchronizeLaneRealization: laneId => laneInstruments?.synchronizeRealization(laneId) || Promise.resolve(null),
    laneRealizationState: laneId => laneInstruments?.realizationState(laneId) || null,
    harmonySnapshot(laneId) {
      if (harmony.selectedLane() !== laneId) { harmony.selectLane(laneId, engine.activeVoiceView({ limit: 4096, includePitch: true })); harmony.observe(engine.recentIntentView()); }
      return harmony.snapshot();
    },
    closeHarmony: () => harmony.selectLane(null),
    mappingParameterValues: (laneId, parameterId) => session?.inspectSourceParameter?.({ laneId, parameterId }) || Object.freeze([]),
    prepareMaterialPalette: (palette, options) => materialPalettes ? materialPalettes.prepare(palette, options) : Promise.reject(new Error('Prepared material source ownership is unavailable.')),
    materialPaletteState: () => materialPalettes?.state() || null,
    synchronizeLaneInstruments: async lanes => { materialPalettes?.synchronizeUsage(lanes); await materialPalettes?.ensure(lanes, { isCurrent: () => !disposed && getLanes() === lanes }); return laneInstruments?.synchronize(materialLaneSources(lanes)) || []; },
    retryLaneInstruments: async () => { const lanes = getLanes(); await materialPalettes?.retry(lanes, { isCurrent: () => !disposed && getLanes() === lanes }); return laneInstruments?.retry(materialLaneSources(lanes)) || []; },
    preparedAssignment: laneId => !disposed && prepared && !routingUnavailable && permitted() && session?.getState().enabled
      ? routed?.preparedAssignment(laneId) ?? null : null,
    pendingInstrumentCount: () => laneInstruments?.pendingCount() || 0,
    soundReportSources: () => routed?.soundReportSources() || [],
    operationalState: () => Object.freeze({ prepared, routingUnavailable, accepted, degraded, rejected, pendingAdmissions, leaseFailures, audioEnabled: !!session?.getState().enabled, clock: clock.diagnostics() }),
    latencyState,
    diagnostics: ({ requestHealth = false, requestSourceDiagnostics = false, includeSourceTraces = false } = {}) => Object.freeze({ prepared, routingUnavailable, enabled: externalEnabled() || !!session?.getState().enabled, audioEnabled: !!session?.getState().enabled, externalOutputs: Object.freeze(additionalOutputs.map(output => output.diagnostics?.() || null)), accepted, degraded, rejected, pendingAdmissions,
      transportRelease: retiringTransport ? { mode: retiringTransport.mode, startAudioTime: retiringTransport.start, acousticReceipt: false } : null,
      sourceRender: requestSourceDiagnostics ? (backend || nativeBackend)?.renderDiagnostics?.({ includeTraces: includeSourceTraces }) || null : null,
      effects: session?.inspectEffectGraph?.({ requestHealth }) || null, preparedSurfaces: surfaceBodies?.state() || null, bodySources: bodyBackend?.diagnostics() || null, scoreMorph: sceneMorph?.state() || null, scoreSurface: sceneSurface?.state() || null, scoreNetwork: sceneNetwork?.state() || null, cavityBody: cavityBody?.state() || null, cavitySourceAdmission: cavityBackend?.cavityDiagnostics() || null, motionEffects: travelEffects.state(), clock: clock.diagnostics(), causal: engine.diagnostics(), dispatch: dispatcher.diagnostics(), leaseFailures, display: Object.freeze({ connected: !!releaseDisplay, errors: displayErrors, retirementBlocked: displayBlocked }),
      instruments: laneInstruments?.diagnostics() || null, materialPalettes: materialPalettes?.state() || null, laneMix: laneMix.diagnostics(), renderers: routed?.backend.renderDiagnostics() || null }) };
  return api;
}


/** @param {import('./PhysicalPlaybackContracts.js').PhysicalPlaybackOptions} options */
export function createProcgenPhysicalPlayback(options) {
  return createPhysicalPlayback(options);
}
