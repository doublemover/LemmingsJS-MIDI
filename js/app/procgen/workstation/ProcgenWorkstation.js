import { prepareSceneFocusAction } from './SceneFocusAction.js';
import { prepareSceneAcousticControl } from './SceneAcousticControl.js';
import { validateAcousticMap } from '../../../midi/content/AcousticMap.js';
import { validateSpatialAttachment } from '../../../midi/content/SpatialState.js';
import { prepareCavityGeometryControl } from './CavityGeometryControl.js';
import { createAudioLatencyBreakdown } from '../../midi-ui/AudioLatencyBreakdown.js';
import { createNativeMidiDisclosure } from '../../midi-ui/NativeMidiDisclosure.js';
import { createWorkstationDirector } from './WorkstationDirector.js';
import { createLazyWorkstationToolGate } from './LazyWorkstationToolGate.js';
import { planRecordedMidiExport } from './RecordedMidiExportPlan.js';
import { planOriginalUmpClip } from './OriginalUmpRecordingSnapshot.js';
import { physicalMidiEpochChoices } from './PhysicalTakeMidiEpochs.js';
import { loadDeferredWebMidi } from '../DeferredWebMidi.js';
import { createProcgenProjectSummary } from './ProcgenProjectSummary.js';
import { createProcgenReplacementReview } from './ProcgenReplacementPolicy.js';
import { createProcgenOperationView, createProcgenOperationReceipt } from './ProcgenOperationView.js';
import { createProcgenOperationalSnapshot } from './ProcgenOperationalState.js';
import { awaitBackgroundFailureRetirement, resourceRetirementSummary } from '../../resources/ResourceRetirement.js';
import { createOwnedResourceReservation } from '../../resources/OwnedResourceReservation.js';
import { normalizeWorkstationDockPreferences } from './WorkstationDockState.js';
import { createMidiParameterEvidence } from './MidiParameterEvidence.js';
import { getActiveExecutionIdentity } from '../../../runtime/ActiveExecutionIdentity.js';
import { prepareSceneMacroAction } from './SceneMacroAction.js';
import { performanceSceneHash } from './PerformanceScene.js';
import { createPerformanceStageSession, stageOutputState } from './PerformanceStageSession.js';
import { sealMidiProjectSnapshot } from '../../../midi/project/MidiProjectSnapshot.js';
import { createPhysicalFeedbackController } from './physical/PhysicalFeedback.js';
import { validateReleaseGesture } from '../ReleaseGesture.js';
import { createPhysicalAuthoringHistory } from './PhysicalAuthoringHistory.js';
import { capturePhysicalScoreFragment, selectSpatialFragmentGraph, planPhysicalScoreFragment, fragmentPlacementCommand } from './PhysicalScoreFragment.js';
import { normalizeTerrainCommand, planTerrainCommand, digestPlan } from '../TerrainAuthoringAdapter.js';
import { prepareProjectJunctions } from './PhysicalJunctionProject.js';
import { getProcgenRecoveryJournal } from './ProcgenRecoveryJournal.js';
import { prepareProcgenRecoveryJournal } from './ProcgenRecoveryCapture.js';
import { createProcgenPreferenceWriter } from './ProcgenPreferenceWriter.js';
import { procgenLane, procgenProjectChange } from './ProcgenProjectIndex.js';
import { createProcgenPageLifecycle } from './ProcgenPageLifecycle.js';
import { sanitizeMidiProject, reduceMidiProject, projectToMidiConfig, isCanonicalMidiProject, markCanonicalMidiProject, sameMidiRuntimeInputs } from '../../../midi/project/MidiProject.js';
import { createProcgenWorkstationProject, createProcgenPattern, convertLegacyProcgenWorkstationProject } from './ProcgenWorkstationProject.js';
import { createProcgenPatternEngine } from './ProcgenPatternEngine.js';
import { getPointerGestureArbiter } from '../../controls/PointerGestureArbiter.js';
import { createProcgenTransport } from './ProcgenTransport.js';
import { createProcgenMidiPorts } from './ProcgenMidiPorts.js';
import { createProcgenWorkstationView } from './ProcgenWorkstationView.js';
import { createLaneDisplayEvidence } from './LaneDisplayEvidence.js';
import { captureProcgenCheckpoint, captureProcgenCheckpointCooperative, assetIdentity } from './ProcgenCheckpoint.js';
import { yieldRecoveryTask } from '../../resources/BackgroundTaskYield.js';
import { createContinuationYield, continuationCaptureStale } from './CooperativeContinuationCapture.js';
import { causalRuntimeSourceVersions, describeCausalReperformance } from './CausalRuntimeIdentity.js';
import { borrowCausalPage, borrowCausalTake, retireCausalRead } from './CausalReadLeases.js';
import { createProcgenLaneObserver } from './ProcgenLaneObservation.js';
import { createProcgenSession, validateProcgenSession, createProcgenSessionStorage, createProcgenDocumentId, freshProcgenSeed } from './ProcgenSessionStorage.js';
import { createProcgenPhysicalScoreClock } from './ProcgenPhysicalScoreClock.js';
import { createProcgenPhysicalPlayback } from './ProcgenPhysicalPlayback.js';
import { createCausalMidiSink } from './CausalMidiSink.js';
import { createDeferredNativeMidi } from './DeferredNativeMidi.js';
import { createProcgenCausalJournal } from './ProcgenCausalJournal.js';
import { PHYSICAL_CAPTURE_PROFILE, createCausalTakeRecorder, querySoundOnlyRevoiceOwned } from './CausalTake.js';
import { getSupportedInstrumentDefinition } from '../../../midi/content/SoundContentReference.js';
import { actorTimbreLocksFor, validateActorTimbreLock, actorTimbrePatchKey, EMPTY_ACTOR_TIMBRE_LOCKS } from '../../../midi/content/InstrumentActorLocks.js';
import { prepareCausalLaneInputs, captureCausalPerformanceState, diffCausalPerformanceState, diffCausalLanePerformance } from './CausalPerformanceState.js';
import { prepareCausalTakeArchive } from './CausalTakeArchive.js';
import { preparePickupEdit } from './PhysicalGateEdit.js';
import { createProcgenWorldInspector } from './ProcgenWorldInspector.js';
import { createProcgenRetirementScope, afterProcgenRetirement } from '../ProcgenRetirement.js';
import { resolveProcgenStartupIntent } from './ProcgenStartupIntent.js';
import { deliverArtifactToAnchor, deliverArtifactToFileHandle, prepareExportArtifact, requestExportFileHandle } from '../../export/ExportArtifact.js';
import { procgenSimulationExecutionPolicy } from '../ProcgenSimulationExecutionPolicy.js';
import { createPhysicalMusicStudyWorkbench } from './PhysicalMusicStudyWorkbench.js';
import { canonicalDataText } from '../../../core/CanonicalData.js';
import { hashProcgenContinuationCheckpoint } from './ProcgenCheckpointProvenance.js';
import { backgroundJobService } from '../../resources/BackgroundJobService.js';
import { readBrowserBuildResponse } from '../../../runtime/BrowserGenerationService.js';
import { createInstrumentMacroGestures } from '../../midi-ui/InstrumentMacroGestures.js';
import { createLaneSoundTransaction } from '../../midi-ui/LaneSoundTransaction.js';
import { createNativeSoundSelection } from '../../midi-ui/NativeSoundSelection.js';
import { resolveLegacySoundAlias } from './NativeSoundCollections.js';
import { createPatchVariationOwner } from '../../midi-ui/PatchVariationOwner.js';
import { createPatchVariationView } from '../../midi-ui/PatchVariationView.js';
import { createMasterCaptureView } from '../../midi-ui/MasterCaptureView.js';
import { createPrelistenMonitor } from '../../midi-ui/PrelistenMonitor.js';

const STORAGE_KEY = 'lemmings.procgen.workstation.v1';
const MAX_SESSION_FILE_BYTES = 64 * 1048576;
const WORLD_HISTORY_ACTIONS = new Set(['procgen/worldTheme', 'procgen/addLane', 'procgen/removeLane', 'procgen/seed',
  'procgen/physicalGraph', 'procgen/junctions', 'procgen/fragments', 'procgen/detachFragment', 'procgen/releaseGesture']);
const FAST_PROCGEN_ACTIONS = new Set(['procgen/materialPalette', 'procgen/timbreTuning', 'procgen/sceneMacro', 'procgen/sceneFocus', 'procgen/worldTheme', 'procgen/releaseGesture', 'procgen/fragments', 'procgen/detachFragment', 'procgen/junctions', 'procgen/physicalGraph', 'procgen/effectRack', 'procgen/seed', 'procgen/addLane', 'procgen/removeLane', 'procgen/lane', 'procgen/palette',
  'procgen/nativeRoutes', 'procgen/step', 'procgen/pattern', 'procgen/launch', 'procgen/launched', 'procgen/launchedBatch']);
const clone = value => JSON.parse(JSON.stringify(value));
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const historyPatchBytes = (before, after, action) => {
  const commandBytes = JSON.stringify(action).length * 2;
  const structuralBytes = before.procgen.lanes.length * 8 + 1024;
  const lane = procgenLane(before.procgen.lanes, action.laneId);
  if (action.type === 'procgen/step') {
    const pattern = lane?.patterns[action.slot ?? lane.activeSlot];
    return commandBytes + JSON.stringify(pattern?.steps[action.index] ?? null).length * 2 + structuralBytes;
  }
  if (action.type === 'procgen/pattern') return commandBytes + JSON.stringify(lane?.patterns[action.slot ?? lane.activeSlot] ?? null).length * 2 + structuralBytes;
  if (action.type === 'procgen/sceneFocus') return commandBytes + action.targets.length * 512 + structuralBytes;
  if (action.type === 'procgen/sceneMacro') return commandBytes + action.targets.reduce((bytes, target) => bytes + JSON.stringify(procgenLane(before.procgen.lanes, target.laneId)?.instrumentControls ?? null).length * 2, 0) + structuralBytes;
  if (action.type === 'procgen/nativeRoutes') { const ids = new Set(action.routes.map(route => route.laneId)); return commandBytes + JSON.stringify(before.procgen.lanes.filter(lane => ids.has(lane.id)).map(lane => ({ id: lane.id, outputId: lane.outputId, channel: lane.channel }))).length * 2 + structuralBytes; }
  if (action.type === 'procgen/lane') return commandBytes + JSON.stringify(Object.fromEntries(Object.keys(action.patch || {}).map(key => [key, lane?.[key]]))).length * 2 + structuralBytes;
  if (action.type === 'procgen/palette' || action.type === 'procgen/removeLane')
    return commandBytes + JSON.stringify(lane ?? null).length * 2 + structuralBytes;
  if (action.type === 'procgen/addLane') return commandBytes + JSON.stringify(after.procgen.lanes.at(-1)).length * 2 + structuralBytes;
  return commandBytes + structuralBytes;
};

// Keep musical edits made while assets were loading if the candidate world fails.
function rollbackWorldProject(previous, staged, current) {
  const restored = { ...previous, procgen: { ...previous.procgen } };
  for (const key of Object.keys(current)) if (key !== 'procgen' && !equal(current[key], staged[key])) restored[key] = current[key];
  for (const key of Object.keys(current.procgen)) if (!['lanes', 'seed'].includes(key) && !equal(current.procgen[key], staged.procgen[key])) restored.procgen[key] = current.procgen[key];
  restored.procgen.lanes = previous.procgen.lanes.map(lane => {
    const before = staged.procgen.lanes.find(value => value.id === lane.id), after = current.procgen.lanes.find(value => value.id === lane.id);
    if (!before || !after) return lane;
    const next = { ...lane };
    for (const key of Object.keys(after)) if (key !== 'id' && key !== 'worldThemeId' && !equal(before[key], after[key])) next[key] = after[key];
    return next;
  });
  return restored;
}

export function createProcgenWorkstation({ document, window, legacy, getRuntime, restart,
  createView = createProcgenWorkstationView, storage = createProcgenSessionStorage(window.indexedDB),
  captureCheckpoint = captureProcgenCheckpoint, continuationScheduler = createContinuationYield, transportOptions = {}, presentationDelayMs = 24, historyBytesLimit = 32 * 1024 * 1024,
  resourceBudget = null, startupIntent, startupSource = null, savedPreferences, backgroundJobs = backgroundJobService, prepareInspectionWorld = null, prepareSceneWorld = null, getInstrumentCatalog }) {
  if (!Number.isSafeInteger(historyBytesLimit) || historyBytesLimit < 1024) throw new Error('Invalid history byte limit.');
  /** @returns {import('./AudioClockContracts.js').HostMilliseconds} */
  const now = () => /** @type {import('./AudioClockContracts.js').HostMilliseconds} */ (window.performance?.now?.() ?? performance.now());
  const coldHistoryReturn = window.performance?.getEntriesByType?.('navigation')?.[0]?.type === 'back_forward';
  let saved = savedPreferences;
  if (saved === undefined) try { saved = JSON.parse(window.localStorage?.getItem(STORAGE_KEY) || 'null'); } catch { saved = null; }
  const savedDock = saved?.version === 1 ? saved.ui : null;
  if (saved?.version !== 1 || !saved.project || typeof saved.project !== 'object') saved = null;
  const initialSeed = legacy.settings.seed ?? freshProcgenSeed(window.crypto);
  const startupPlan = resolveProcgenStartupIntent({ search: window.location?.search || '', ...(startupIntent ? { intent: startupIntent } : {}), seed: initialSeed,
    legacyProject: legacy.getProject(), legacySettings: legacy.settings, saved, session: startupSource?.session, documentIdentity: startupSource?.documentIdentity, sceneRecipe: startupSource?.sceneRecipe });
  startupSource = null;
  Object.assign(legacy.settings, startupPlan.worldOptions);
  let project = sealMidiProjectSnapshot(markCanonicalMidiProject(startupPlan.project));
  /** @type {import('./ProcgenWorkstationViewContracts.js').WorkstationUiState} */
  const state = { laneId: project.procgen.lanes[0].id, slot: 0, step: 0, tab: 'Lane', tool: 'select', layout: 'strip',
    inspectorWidth: 304, firstLane: 0, minimumRow: 64, hazardSpacing: 160, observerMode: 'overview', observerLane: null, observerHold: 6,
    inputId: null, clockOutputId: null, thru: false, recording: false, lastMidi: '', ...(startupPlan.mode === 'previous-setup' ? saved?.ui || {} : {}), ...normalizeWorkstationDockPreferences(savedDock) };
  let acceptedWorldSettings = { ...legacy.settings, hazardSpacing: legacy.settings.hazardSpacing ?? state.hazardSpacing };
  state.hazardSpacing = acceptedWorldSettings.hazardSpacing;
  state.recording = false; state.thru = false; state.inputId = null; state.clockOutputId = null;
  let startupCommitted = false, deferredPersist = false, startupFailure = null;
  const operationalExecution = getActiveExecutionIdentity('browser-native-audio');
  let operationalLessonAvailable = operationalExecution.activeExecution === 'bound' && ['worklet-sine', 'worklet-pluck'].every(id => operationalExecution.instrumentArtifacts?.some(artifact => artifact.engineId === id));
  let view = null, disposed = false, boundRuntime = null, boundSession = null, unhookRouter = null, unhookWorld = null;
  const nativeMidiRoutes = createDeferredNativeMidi({ resourceBudget, canObserveInput: () => !ports?.getOperationalState().inputId && nativeGestures?.state().grant == null });
  let nativeMidiView = null, nativeGestures = null;
  const sessionIdentities = new WeakMap(), sessionAdoptions = new WeakMap();
  let ports, engine, lastPlaying = false, lastLegacySpeed = legacy.settings.speed, pendingResume = false, lastTempo = null;
  let recoveredDocument = null;
  let savedName = 'Untitled session', documentId = null, documentRevision = 0, clipboard = null, loadSerial = 0, suppressPersistence = false;
  let recordingOrigin = null;
  let lastCausalTransport = null, causalClockBlocked = false;
  let operationSerial = 0, currentOperation = null;
  let lastRecovery = now(), recoveryPending = false, recoveryTimer = null, persistTimer = null, recoveryAbort = null;
  /** @type {Promise<Error | null>} */
  let recoveryCompletion = Promise.resolve(null);
  let recoveryOwnershipFailure = null;
  const persistenceReadHolds = new Set();
  const recoverySnapshotStats = { calls: 0, totalMs: 0, maximumMs: 0, lastMs: null, slices: 0, maximumSliceMs: 0, lastMaximumSliceMs: null, retriedBoundaries: 0, deferred: 0, lastDeferredReason: null };
  let recoveryState = 'unsaved', recoveryError = null, durableRecoveryRevision = -1, durableRecoveryTick = null, durableRecoveryGeneration = null, recoveryRetirement = null, lastRecoveryCommit = null;
  let lastRecoveryError = -Infinity;
  let lastBudgetNotice = -Infinity;
  let director = null;
  let writingLegacy = false;
  let worldBusy = false, pendingWorldSettings = null;
  let laneObserver = null;
  let physicalScoreClock = createProcgenPhysicalScoreClock(), physicalClockError = false, physicalPlayback = null, preparePhysicalAudioReplacement = null, physicalAudioIncarnation = 0, physicalFeedback = null, physicalFeedbackView = null, physicalDomainEditor = null, acousticFieldEditor = null, feedbackEpoch = 0, worldInspector = null;
  let causalJournal = null, causalTake = null, causalTakeStart = null, causalTakeStop = null, causalMarkerCheckpoint = null;
  let causalWorkbench = null, causalWorkbenchLoading = null, causalWorkbenchSourceSerial = 0, lastCausalBranchPublication = null, lastWorkerPublication = null;
  const continuationExecutionIdentity = () => lastCausalBranchPublication || lastWorkerPublication ? { ...getActiveExecutionIdentity(), ...(lastCausalBranchPublication ? { physicalBranch: lastCausalBranchPublication } : {}), ...(lastWorkerPublication ? { workerContinuation: lastWorkerPublication } : {}) } : undefined;
  let causalTakeArmCanceled = false, ownedCausalArm = null, ownedCausalPersistence = null, ownedSourceCommands = null;
  let lastCausalTake = null, lastCausalInspection = null, physicalReceiptBuffer = null, physicalProvenanceBuffer = null, physicalProvenanceDropped = 0, physicalReceiptBoundary = null, causalTakeErrorReported = false;
  const takeReads = new Set();
  let causalInspectionRevision = 0, inspectionAbort = null;
  let commandPage = null, commandCursor = null, commandAbort = null;
  const invalidateInspection = () => {
    commandAbort?.abort(); commandAbort = null; commandPage = commandCursor = null;
    causalInspectionRevision++; lastCausalInspection = null;
    inspectionAbort?.abort(); inspectionAbort = null;
  };
  const trackTakeRead = action => (...args) => {
    if (disposed || takeReads.size >= 8) throw new Error('Take inspection is closed or busy.');
    const task = action(...args); takeReads.add(task);
    return task.finally(() => takeReads.delete(task));
  };
  let selectedCausalTakeId = null, causalTakePage = null, causalTakeCursor = null, causalTakeBack = [], causalTakeListSerial = 0;
  let physicalScoreProjection = null, physicalScore = null, physicalScoreQuery = null, physicalScoreAbort = null, physicalScoreSerial = 0, physicalScoreParent = null;
  let physicalScoreLease = null, physicalScoreParentLease = null, scoreViewRetirement = null;
  let soundLibrary = null, nativeSoundSelection = null, patchVariations = null;
  let linkedMasterId = null, masterCapture = null, soundSeedLab = null, shapeFoundry = null;
  let releaseGestureView = null, releaseGestureSerial = 0, physicalAuthoringView = null, quarryEchoView = null, crossExcitationView = null, travelColorationView = null, spectralFreezeView = null, sympatheticMapView = null, rectangularMembraneView = null, physicalJunctionView = null, junctionRequestSerial = 0, cavityEditSerial = 0;
  let stageSession = null, stageTransferring = false;
  let sceneCatalog = null, sceneLoader = null, sceneBrowser = null, physicalLessonView = null, physicalLessonDefaultId = null, sceneToolsPending = null;
  let prelistenMonitor = null;
  let causalAudioRender = null;
  let pendingHistory = null;
  let attachedPreviewRouter = null, previewRouterBinding = null;
  const undo = [], redo = [], listeners = [], noteEntries = new Map();
  const retirement = createProcgenRetirementScope();
  const midiParameterEvidence = createMidiParameterEvidence({ resourceBudget });
  const laneDisplayEvidence = createLaneDisplayEvidence({ resourceBudget });
  let laneDisplayWorldEpoch = 0;
  const laneDisplaySource = (world = runtime()?.world, generation = world?.generation) => JSON.stringify([documentGeneration, laneDisplayWorldEpoch, world?.worldId ?? null, generation ?? null]);
  let lastHistoryGroup = null, inputGestureSerial = 0;
  let documentGeneration = 1, projectRevision = 0, inputLease = null, inputLeaseCancel = null, mappingHistoryEpoch = 0;
  let physicalMappingsView = null;
  let editRevision = 0, savedRevision = -1, lastSavedAt = null, lastStorageError = null;
  const pendingSaveGenerations = new Set(), saveOperations = new Map();
  let savePresentationSerial = 0;
  let transportStopGeneration = 0, lastOwnedAudioResumeId = null;
  const historySizes = new WeakMap();
  const physicalHistory = createPhysicalAuthoringHistory({ resourceBudget, maxBytes: Math.max(1048576, Math.min(128 * 1048576, historyBytesLimit)) });
  const simulationCandidates = new Set(); let simulationPreparation = null, simulationCandidateSerial = 0, simulationWorkbench = null, simulationWorkbenchLoading = null, nativeSimulationWorkbench = null, nativeSimulationLoading = null;
  let physicalAuthoringAbort = null, fragmentRehearsal = null, pendingPhysicalAuthoring = null, physicalAuthoringSerial = 0;
  const queuedStudyHistory = new WeakMap();
  let historyDropped = 0;
  const historyBytes = value => {
    let bytes = historySizes.get(value);
    if (bytes == null) { bytes = JSON.stringify(value).length * 2; historySizes.set(value, bytes); }
    return bytes;
  };
  const retainedHistoryBytes = () => [...undo, ...redo].reduce((sum, entry) => sum + historyBytes(entry) + physicalHistory.bytesFor(entry), 0);
  const trimHistory = () => {
    let bytes = retainedHistoryBytes();
    while ((bytes > historyBytesLimit || [...undo, ...redo].reduce((sum, entry) => sum + physicalHistory.bytesFor(entry), 0) > physicalHistory.diagnostics().retainedLimitBytes) && (undo.length || redo.length)) {
      const entry = undo.length ? undo.shift() : redo.shift();
      bytes -= historyBytes(entry) + physicalHistory.bytesFor(entry); historyDropped++;
    }
    physicalHistory.prune(new Set([...undo, ...redo]));
  };
  const status = (text, options) => { if (!disposed) view?.status(text, options); };
  let midiConnectSerial = 0;
  const toolGate = createLazyWorkstationToolGate({
    getIdentity: () => JSON.stringify([disposed, documentGeneration, projectRevision, laneDisplayWorldEpoch, state.laneId, stageSession?.active() || false]),
    getInteraction: () => ({ hidden: document.hidden === true, focus: document.activeElement, body: document.body, dialog: document.querySelector?.('dialog[open]') || null }),
    onError: (name, error) => status(name + ' could not open: ' + String(error?.message || error).slice(0, 512))
  });
  const retirePhysicalScoreViews = ({ parentOnly = false } = {}) => {
    physicalScoreParent = null; if (!parentOnly) { physicalScore = null; physicalScoreQuery = null; }
    scoreViewRetirement = createProcgenRetirementScope().retire([
      ...(!parentOnly ? [{ name: 'physical-score-view', run: () => { if (physicalScoreLease) { retireCausalRead(physicalScoreLease); physicalScoreLease = null; } } }] : []),
      { name: 'causal-parent-view', run: () => { if (physicalScoreParentLease) { retireCausalRead(physicalScoreParentLease); physicalScoreParentLease = null; } } }
    ]); return scoreViewRetirement;
  };
  const currentStorageError = () => lastStorageError?.generation === documentGeneration ? lastStorageError.error : null;
  const executionSummary = Object.freeze({ buildId: operationalExecution.buildId ?? null, assetDigest: operationalExecution.assetDigest ?? null });
  const getDocumentStatus = () => Object.freeze({ name: String(savedName || 'Untitled project').slice(0, 120), execution: executionSummary, id: documentId, revision: documentRevision, savedRevision, editRevision, dirty: editRevision !== savedRevision, saving: pendingSaveGenerations.has(documentGeneration), recovered: recoveredDocument?.documentGeneration === documentGeneration ? recoveredDocument.summary : null });
  const storageStatus = error => {
    if (disposed) return;
    if (error) lastStorageError = { generation: documentGeneration, error: Object.freeze({ message: String(error.message || error).slice(0, 240) }) };
    view?.storage?.({ dirty: editRevision !== savedRevision, savedAt: lastSavedAt, error: currentStorageError(),
      recovery: { state: recoveryState, durableRevision: durableRecoveryRevision, durableTick: durableRecoveryTick,
        pendingRevision: editRevision, error: recoveryError, retirement: recoveryRetirement } });
  };
  const inputTarget = lease => {
    const lane = procgenLane(project.procgen.lanes, lease.laneId);
    if (lease.kind === 'physical-mapping') {
      const world = runtime()?.world;
      return lane?.instrumentRef?.definitionHash === lease.definitionHash && world?.worldId === lease.worldId && world?.generation === lease.generation &&
        lease.documentGeneration === documentGeneration ? { lane } : null;
    }
    const pattern = lane?.patterns?.[lease.slot];
    return pattern && lease.index < pattern.length && pattern.steps?.[lease.index] ? { lane, pattern } : null;
  };
  const cancelInputEdits = reason => {
    noteEntries.clear();
    if (reason === 'history changed') mappingHistoryEpoch++;
    if (inputLease) {
      const previous = inputLease, cancel = inputLeaseCancel; inputLease = null; inputLeaseCancel = null;
      if (previous.kind === 'physical-mapping') cancel?.(reason); else ports?.cancelLearn();
      if (!disposed) view?.refreshLaneNavigation?.(); status((previous.kind === 'physical-mapping' ? 'Physical source Learn' : 'MIDI Learn') + ' canceled: ' + reason + '.');
    }
  };
  const operationBoundary = () => { const world = runtime()?.world; return Object.freeze({ documentIdentity: String(documentGeneration), documentId, projectRevision, editRevision, worldId: world?.worldId ?? null, generation: world?.generation ?? null, tick: world?.tickIndex ?? null, storedRevision: documentRevision }); };
  const publishOperationReceipt = (operation, outcome, accepted = null, errorCode = null, captured = null) => {
    if (disposed || operation.receipted) return; operation.receipted = true;
    try { const receipt = createProcgenOperationReceipt({ id: operation.id, kind: operation.kind, source: operation.source, outcome, captured, accepted, errorCode }); view?.operationReceipt?.(receipt); } catch { /* History presentation cannot own a committed mutation. */ }
  };
  const getReplacementReview = () => {
    const world = runtime()?.world, drafts = view?.pendingDraftState?.() || { textDrafts: 0, gestures: 0 }, midi = ports.getState(), master = masterCapture?.state(), capture = master?.capture, rendered = causalAudioRender?.state(), audition = legacy.local.audio?.getAuditionState?.(), take = causalTake?.status();
    const projectFile = preparedExport?.metadata(), capturedFile = capture?.artifact?.metadata?.(), renderFiles = [rendered?.render?.prepared, rendered?.comparison?.prepared, rendered?.bodyComparison?.prepared].flatMap(bundle => bundle?.files || []).filter(file => file.artifact?.retained);
    const artifacts = Number(!!projectFile?.retained) + Number(!!capturedFile?.retained) + renderFiles.length, saving = pendingSaveGenerations.has(documentGeneration), preparingFile = currentOperation?.kind === 'export' || !!midiExportPreparation || !!archiveExportPreparation, delivering = !!exportPicker || !!activeExportAbort || !!master?.writing || !!master?.pickingFile || !!rendered?.writing || !!rendered?.pickingFile;
    const state = { documentIdentity: String(documentGeneration), name: savedName, dirty: editRevision !== savedRevision, physicalProgress: Number.isSafeInteger(world?.tickIndex) && world.tickIndex > 0, drafts,
      take: { recording: !!causalTake && !take.captureStopped, recovering: !!take?.captureStopped && !causalTake.canReplaceDocument(), finalizing: !!causalTakeStart || !!causalTakeStop },
      capture: { state: capture?.state || 'idle', unresolved: capture?.unresolvedOwnership === true }, recording: { active: midi.recording === true, learning: !!inputLease, retained: midi.recordedEvents },
      prelisten: { active: audition?.active === true, unresolved: audition?.unresolvedOwnership === true }, artifact: artifacts, delivery: delivering, saving, preparingFile };
    const identity = JSON.stringify([documentGeneration, projectRevision, editRevision, savedRevision, documentRevision, savedName, world?.worldId || null, world?.generation ?? null, state.physicalProgress, drafts.textDrafts, drafts.curveDrafts, drafts.revision, drafts.fieldRevision, drafts.gestures, state.take, state.capture, midi.recording === true, !!inputLease, midi.recordedEvents > 0, state.prelisten, artifacts, delivering, saving, preparingFile]);
    return createProcgenReplacementReview({ ...state, identity });
  };
  const approveReplacement = async (lease, reviewOptions = {}) => {
    const current = () => ownsOperation(lease) && String(documentGeneration) === lease.source.documentIdentity && (reviewOptions.isCurrent?.() ?? true);
    while (current()) {
      const plan = getReplacementReview();
      if (!plan.required) { lease.reviewedIdentity = plan.identity; return true; }
      if (plan.gestures) { status('Finish the current gesture before replacing the project.'); return false; }
      if (!view?.requestReplacementReview) throw new Error('This host cannot review unfinished project work. The current project was kept.');
      lease.reportPhase('reviewing');
      const decision = await view.requestReplacementReview({ hostDialog: reviewOptions.hostDialog, parkHost: reviewOptions.parkHost, readReview: getReplacementReview, signal: lease.signal, isCurrent: current, isSourceCurrent: () => !disposed && String(documentGeneration) === lease.source.documentIdentity });
      if (!current()) return false;
      if (!decision) { lease.controller.abort(); view?.retireProjectPicker?.(true); view?.restoreReplacementFocus?.(lease.source.documentIdentity); return false; }
      const latest = getReplacementReview(); if (decision.identity !== latest.identity) continue;
      if (decision.action === 'save') {
        if (!latest.canSave) continue;
        if (!await handlers.save()) { lease.controller.abort(); view?.retireProjectPicker?.(true); view?.restoreReplacementFocus?.(lease.source.documentIdentity); return false; }
        if (!current()) return false;
        const next = getReplacementReview();
        if (editRevision === savedRevision && !next.textDrafts && !next.curveDrafts && next.canReplace && !next.finalizeTake) { lease.reviewedIdentity = next.identity; return true; }
      } else if (decision.action === 'replace' && latest.canReplace) {
        if (decision.finalizeTake) {
          const revision = projectRevision, edits = editRevision; await stopCausalTake({ reason: 'reviewed-document-replacement' });
          if (!current()) return false;
          const next = getReplacementReview(); if (revision !== projectRevision || edits !== editRevision || !next.canReplace || next.finalizeTake) continue;
          lease.reviewedIdentity = next.identity; return true;
        }
        lease.reviewedIdentity = latest.identity; return true;
      }
    }
    return false;
  };
  const reviewAvailable = (hostDialog = null) => {
    if (ports.getState().recording) { status('Stop MIDI recording before replacing this project. The current note entry was kept.'); return false; }
    if (inputLease) { status('Finish or cancel MIDI Learn before replacing this project. Its current target was kept.'); return false; }
    if (view?.canReviewReplacement?.(hostDialog) === false) { status('Finish or cancel the open dialog before replacing this project.'); return false; }
    if (pendingSaveGenerations.has(documentGeneration)) { status('Wait for the pending project Save to finish before replacing it.'); return false; }
    if (currentOperation?.kind === 'export' || midiExportPreparation || archiveExportPreparation) { status('Finish or cancel file preparation before replacing the project.'); return false; }
    if (view?.pendingDraftState?.().gestures) { status('Finish the current gesture before replacing the project.'); return false; }
    return true;
  };
  const runReviewedReplacement = async (kind, perform, reviewOptions = {}) => {
    if (reviewOptions.signal?.aborted || !reviewAvailable(reviewOptions.hostDialog)) return false;
    const lease = beginOperation(kind), abort = () => lease.controller.abort(reviewOptions.signal?.reason);
    reviewOptions.signal?.addEventListener('abort', abort, { once: true });
    if (reviewOptions.signal?.aborted) abort();
    try {
      while (ownsOperation(lease)) { if (!await approveReplacement(lease, reviewOptions)) { lease.controller.abort(); return false; } if (lease.reviewedIdentity !== getReplacementReview().identity) continue; return await perform(lease); }
      return false;
    } catch (error) { finishOperation(lease, lease.signal.aborted || reviewOptions.isCurrent?.() === false ? 'canceled' : 'failed', error); throw error; }
    finally { reviewOptions.signal?.removeEventListener('abort', abort); if (!lease.receipted) finishOperation(lease); }
  };
  const beginOperation = kind => {
    if (operationSerial === Number.MAX_SAFE_INTEGER) throw new Error('Project operation identity capacity is exhausted.');
    cancelInputEdits('project transition');
    currentOperation?.controller.abort();
    const lease = { ownerId: 'procgen-workstation', generation: ++operationSerial, kind, phase: kind === 'select-session' ? 'reading' : kind === 'import' ? 'validating' : kind === 'export' ? 'encoding' : 'preparing', controller: new AbortController() };
    lease.id = 'document-operation:' + lease.generation; lease.source = operationBoundary();
    lease.reportPhase = phase => { if (!disposed && currentOperation === lease && !lease.signal.aborted) { createProcgenOperationView({ id: lease.id, kind, phase }); lease.phase = phase; try { view?.refreshOperational?.(); } catch { /* Progress presentation cannot block publication. */ } } };
    lease.signal = lease.controller.signal;
    currentOperation = lease;
    try { view?.retireProjectPicker?.(); } catch { /* Picker presentation cannot redirect the new operation. */ }
    return lease;
  };
  const ownsOperation = lease => !disposed && currentOperation === lease && !lease.signal.aborted;
  const finishOperation = (lease, outcome = lease.signal.aborted ? 'canceled' : 'retired', error = null) => {
    if (currentOperation === lease) currentOperation = null;
    publishOperationReceipt(lease, outcome, ['committed', 'committed-with-error'].includes(outcome) ? (lease.acceptedBoundary || operationBoundary()) : null, error ? String(error.code || error.name || 'operation-error').slice(0, 96) : null);
  };
  const readForOperation = async (lease, read) => {
    if (!ownsOperation(lease)) return { current: false, value: null };
    try { const value = await read(); return { current: ownsOperation(lease), value }; }
    catch (error) { if (!ownsOperation(lease)) return { current: false, value: null }; throw error; }
  };
  const listen = (target, event, handler, options) => { target?.addEventListener?.(event, handler, options); listeners.push(() => target?.removeEventListener?.(event, handler, options)); };
  listen(document, 'keydown', event => { if (event.key === 'Escape') toolGate.cancel(); });
  listen(document, 'pointerdown', () => toolGate.cancel(), true);
  const runtime = () => getRuntime?.();
  const renderer = () => runtime()?.lanes?.renderer;
  const router = () => runtime()?.view?.midiPreviewRouter;
  const selected = () => procgenLane(project.procgen.lanes, state.laneId) || project.procgen.lanes[0];
  let sampledMacroRevision = 0, sampledMacroPerformance = null, macroInputEndpoint = null;
  let macroPublicationQueued = false;
  const publishHeldMacros = () => { if (macroPublicationQueued || disposed) return; macroPublicationQueued = true; queueMicrotask(() => { macroPublicationQueued = false; if (!disposed) { physicalPlayback?.synchronizePerformance(); view?.macroState?.(); } }); };
  const macroGestures = createInstrumentMacroGestures({ resourceBudget, getLane: laneId => procgenLane(project.procgen.lanes, laneId), getDocumentEpoch: () => documentGeneration,
    commit: (laneId, instrumentControls, gestureId) => dispatch({ type: 'procgen/lane', laneId, patch: { instrumentControls } }, { historyGroup: 'macro:' + documentGeneration + ':' + gestureId }),
    onState: () => { view?.macroState?.(); physicalMappingsView?.invalidate(); publishHeldMacros(); } });
  const effectiveSoundLanes = lanes => macroGestures.lanes(soundTransactions.lanes(lanes));
  const lessonContext = (value = project) => {
    const world = runtime()?.world, bodies = physicalLessonView?.usesBodyEvidence() ? physicalPlayback?.preparedBodyAnatomy().surfaces?.bodies || [] : [];
    return { preparedBodyResidency: bodies.map(body => ({ bodyInstanceId: body.bodyInstanceId, surfaceId: body.surfaceId, active: body.active, quarantined: body.quarantined, graphDefinitionHash: body.graphDefinitionHash })), documentEpoch: documentGeneration, worldId: world?.worldId, generation: world?.generation, tick: world?.tickIndex,
      assists: world?.assists, graph: world?.physicalAuthoring?.graph || value.procgen.physicalGraph, releaseGesture: world?.population?.releaseGesture,
      soundIdentity: value.procgen.lanes.map(lane => lane.instrumentRef?.definitionHash || lane.instrumentPatchId).join('|'),
      causalTakeId: causalTake?.status().takeId ?? null,
      soundReferences: value.procgen.lanes.filter(lane => lane.instrumentRef).map(lane => ({ laneId: lane.id, definitionHash: lane.instrumentRef.definitionHash,
        packHash: lane.instrumentRef.packHash, patchId: lane.instrumentRef.patchId, revision: lane.instrumentRef.revision })) };
  };
  const sampleMacroPerformance = boundary => {
    const revision = macroGestures.revision(); if (revision === sampledMacroRevision) return;
    const next = captureCausalPerformanceState(effectiveSoundLanes(project.procgen.lanes), project.procgen.actorTimbreLocks), previous = sampledMacroPerformance || captureCausalPerformanceState(project.procgen.lanes, project.procgen.actorTimbreLocks);
    const change = diffCausalPerformanceState(previous, next);
    if (causalTake && change) { const receipt = causalTake.recordPerformance(change, boundary); if (receipt.status !== 'accepted') throw new Error('Causal take cannot admit this macro sample: ' + receipt.reason); }
    sampledMacroRevision = revision; sampledMacroPerformance = next;
  };
  const soundTransactions = createLaneSoundTransaction({ resourceBudget,
    getSource: laneId => ({ available: !macroGestures.diagnostics().active && !disposed && !worldBusy && !pendingHistory && !physicalAuthoringAbort && !causalTake && !causalTakeStart && !causalTakeStop && !!physicalPlayback,
      owner: physicalPlayback, documentGeneration, worldGeneration: runtime()?.world?.generation, selectedLaneId: selected().id,
      lane: procgenLane(project.procgen.lanes, laneId || selected().id), reason: 'Finish the current world/history/take operation before selecting sound.' }),
    prepare: (laneId, reference, options) => physicalPlayback.prepareLaneInstrument(laneId, reference, options),
    publish: (laneId, reference, patch) => dispatch({ type: 'procgen/lane', laneId, patch: { ...patch, instrumentRef: reference, instrumentControls: patch.instrumentControls || { macros: {} } } }),
    onState: event => { if (event.state === 'preview') status('Previewing incoming physical events. Release restores the prior sound; held voices keep their onset renderer.');
    else if (event.state === 'committed') status('Sound committed as one musical edit. The physical world and hardware mapping are unchanged.');
    else if (event.reason) status(event.reason); }
  });
  const setLegacyProject = (next, options = { persist: false }) => { writingLegacy = true; try { legacy.setProject(next, options); } finally { writingLegacy = false; } };
  const budgetNotice = () => { if (now() - lastBudgetNotice > 1000) { lastBudgetNotice = now(); status('Output budget reached; some notes or CC were thinned. The musical clock continues.'); } };
  const reportRouting = () => {
    const addresses = new Map(), hardware = new Map();
    for (const lane of project.procgen.lanes) {
      if (lane.mute) continue; const key = `${lane.outputId || 'default'}:${lane.channel}`, signature = JSON.stringify([lane.externalProgram, lane.bankMSB, lane.bankLSB, lane.externalPercussion]), prior = hardware.get(key);
      if (prior && prior.signature !== signature) { status(`External program/bank/percussion mapping conflicts on channel ${lane.channel} between ${prior.name} and ${lane.name}. Select separate hardware channels; native sound selection does not change this mapping.`); return; }
      hardware.set(key, { signature, name: lane.name });
    }
    for (const lane of project.procgen.lanes) for (const curve of lane.ccAutomation || []) {
      if (!curve.enabled || lane.mute) continue;
      const key = `${lane.outputId || 'default'}:${lane.channel}:${curve.controller}`;
      if (addresses.has(key)) { status(`CC ${curve.controller} on channel ${lane.channel} is shared by ${addresses.get(key)} and ${lane.name}. Use separate channels to control them independently.`); return; }
      addresses.set(key, lane.name);
    }
  };
  const syncWorldSeed = () => {
    if (worldBusy) return;
    const seed = runtime()?.world?.seed;
    if (Number.isFinite(seed) && seed !== project.procgen.seed) { project = sealMidiProjectSnapshot(markCanonicalMidiProject({ ...project, procgen: { ...project.procgen, seed } })); legacy.settings.seed = seed; setLegacyProject(project); persist(); }
  };
  const observerBlock = () => {
    const render = renderer();
    if (document.hidden) return 'page hidden';
    if (worldBusy || state.presentationTransition || render?.junctionInspectionOwner || physicalAuthoringAbort || pendingHistory) return 'editing';
    if (render?.presentation?.leases?.size || render?.presentation?.suspensions?.size || worldInspector?.getState().draft) return 'world edit';
    if (getPointerGestureArbiter(document).inspect()) return 'pointer gesture';
    if (document.activeElement?.closest?.('input,textarea,[contenteditable="true"],.studio-lane-header,.studio-curve-editor')) return 'editing';
    if (document.querySelector?.('dialog[open]')) return 'dialog open';
    return null;
  };
  const observeFrame = timestamp => director?.frame(renderer()?.motionPolicy?.presentationTime() ?? timestamp, state.observerHold);
  const holdCamera = event => {
    if (!director || event.target?.closest?.('[data-camera-command]')) return;
    if (event.type === 'visibilitychange' && !document.hidden) return;
    if (event.type === 'pointerdown' && !event.target?.closest?.('canvas,dialog,.studio-lane-header,.studio-lane-grid,.studio-inspector,.studio-grid,.studio-curve-editor')) return;
    if (event.type === 'focusin' && !event.target?.closest?.('input,textarea,select,[contenteditable="true"],.studio-lane-header,.studio-curve-editor')) return;
    director.hold(event.type === 'visibilitychange' ? 'page hidden' : 'editing');
  };
  for (const kind of ['pointerdown', 'focusin', 'visibilitychange']) listen(document, kind, holdCamera, true);
  const preferenceWriter = window.setTimeout ? createProcgenPreferenceWriter({ jobs: backgroundJobs, resourceBudget,
    authoredStorage: typeof storage.savePreferences === 'function' ? storage : null,
    storage: window.localStorage, key: STORAGE_KEY, getGeneration: () => documentGeneration,
    onState: result => { if (result.error) status('Project preferences could not be stored. Export a project file to save.'); } }) : null;
  const writePersist = ({ retiring = false } = {}) => {
    if (suppressPersistence || disposed && !retiring) return;
    if (!startupCommitted) return;
    if (worldBusy) { deferredPersist = true; return; }
    try {
      const value = { version: 1, documentRevision: editRevision, project, ui: { ...state, hazardSpacing: acceptedWorldSettings.hazardSpacing, recording: false, thru: false, lastMidi: '' }, transport: transport.snapshot() };
      if (preferenceWriter) preferenceWriter.request(value, editRevision);
      else window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(value));
    }
    catch { status('Project preferences could not be stored. Export a project file to save.'); }
  };
  const persist = ({ immediate = false, retiring = false } = {}) => {
    if (suppressPersistence || disposed && !retiring) return;
    if (!startupCommitted) return;
    if (worldBusy) { deferredPersist = true; return; }
    deferredPersist = false;
    if (immediate || !window.setTimeout) {
      if (persistTimer != null) { window.clearTimeout?.(persistTimer); persistTimer = null; }
      writePersist({ retiring }); return;
    }
    if (persistTimer == null) persistTimer = window.setTimeout(() => { persistTimer = null; writePersist(); }, 250);
  };
  const scheduleRecovery = (delay = 2000) => {
    if (disposed || suppressPersistence || !boundRuntime || !window.setTimeout) return;
    if (recoveryTimer != null) window.clearTimeout?.(recoveryTimer);
    if (recoveryState !== 'deferred') recoveryState = 'pending'; storageStatus();
    if (persistenceReadHolds.size) return;
    recoveryTimer = window.setTimeout(() => { recoveryTimer = null; void recover(); }, delay);
  };
  const holdBackgroundPersistence = () => {
    const token = {}; persistenceReadHolds.add(token);
    if (recoveryTimer != null) { window.clearTimeout?.(recoveryTimer); recoveryTimer = null; }
    recoveryAbort?.abort();
    const preferences = preferenceWriter?.suspend();
    return Object.freeze({ waiting: recoveryPending || !!preferences || !!recoveryOwnershipFailure,
      completion: Promise.allSettled([recoveryCompletion, preferences?.completion]).then(results => {
        const failures = results.flatMap(result => result.status === 'rejected' ? [result.reason] : result.value ? [result.value] : []);
        if (failures.length) throw failures.length === 1 ? failures[0] : new AggregateError(failures, 'Background persistence retirement is unresolved.');
      }), release() {
        if (!persistenceReadHolds.delete(token)) return;
        preferences?.release();
        if (!disposed && !persistenceReadHolds.size && ['pending', 'deferred'].includes(recoveryState)) scheduleRecovery();
      } });
  };
  const syncProject = (next, { history = true, historyGroup = null, historyCost = null, render = true, renderAction = null, fromLegacy = false, restoringWorld = false, worldPreparation = false } = {}) => {
    if (simulationWorkbench?.state().output !== undefined && simulationWorkbench.state().output !== 'off' && simulationWorkbench.state().active) throw new Error('Park or close the independent worker performance before changing its physical project.');
    if (physicalAuthoringAbort && !restoringWorld) throw new Error('Physical authoring owns this paused project boundary.');
    if (ownedCausalArm && !['complete', 'discarded', 'failed'].includes(ownedCausalArm.state().phase) && !(ownedCausalArm.state().phase === 'activating-world' && ['procgen/launched', 'procgen/launchedBatch'].includes(renderAction?.type))) throw new Error('Finish or discard the retained owned sound-state transaction before editing its project.');
    const change = procgenProjectChange(project, next);
    const runtimeUnchanged = sameMidiRuntimeInputs(project, next);
    const instrumentRefsChanged = change && !change.structural ? change.laneIds.some(id => {
      const before = procgenLane(project.procgen.lanes, id)?.instrumentRef, after = procgenLane(next.procgen.lanes, id)?.instrumentRef;
      return before !== after && !equal(before ?? null, after ?? null) || procgenLane(project.procgen.lanes, id)?.materialPalette !== procgenLane(next.procgen.lanes, id)?.materialPalette && !equal(procgenLane(project.procgen.lanes, id)?.materialPalette ?? null, procgenLane(next.procgen.lanes, id)?.materialPalette ?? null);
    }) : project.procgen.lanes.some((lane, index) => lane.materialPalette !== next.procgen.lanes[index]?.materialPalette && !equal(lane.materialPalette ?? null, next.procgen.lanes[index]?.materialPalette ?? null)) || project.procgen.lanes.some((lane, index) => lane.instrumentRef !== next.procgen.lanes[index]?.instrumentRef &&
      !equal(lane.instrumentRef ?? null, next.procgen.lanes[index]?.instrumentRef ?? null)) || next.procgen.lanes.some((lane, index) => lane.instrumentRef && !project.procgen.lanes[index]);
    if ((causalTake || causalTakeStart || causalTakeStop) && instrumentRefsChanged) throw new Error('Finish the causal take before changing its pinned lane instrument.');
    if ((causalTake || causalTakeStart || causalTakeStop) && !equal(project.procgen.effectRack ?? null, next.procgen.effectRack ?? null)) throw new Error('Finish the causal take before changing its saved effect defaults.');
    if (causalTake) { const world = runtime()?.world; sampleMacroPerformance({ tick: world?.tickIndex ?? 0, generation: world?.generation ?? 0 }); }
    const capturingPerformance = causalTake || causalTakeStart || causalTakeStop;
    const beforePerformanceLanes = capturingPerformance ? macroGestures.lanes(project.procgen.lanes) : null, afterPerformanceLanes = capturingPerformance ? macroGestures.lanes(next.procgen.lanes) : null;
    const actorLocksChanged = project.procgen.actorTimbreLocks !== next.procgen.actorTimbreLocks && !equal(project.procgen.actorTimbreLocks || [], next.procgen.actorTimbreLocks || []);
    const performanceChange = causalTake || causalTakeStart || causalTakeStop ? change && !change.structural && !actorLocksChanged
      ? diffCausalLanePerformance(beforePerformanceLanes, afterPerformanceLanes, change.fields.some(key => ['instrumentControls', 'instrumentRef', 'gain', 'pan', 'mute', 'solo', 'deviceParameters', 'percussion', 'orchestral', 'piano', 'pianoControls', 'organ', 'organControls', 'scoreContext'].includes(key)) ? change.laneIds : [])
      : diffCausalPerformanceState(captureCausalPerformanceState(beforePerformanceLanes, project.procgen.actorTimbreLocks), captureCausalPerformanceState(afterPerformanceLanes, next.procgen.actorTimbreLocks)) : null;
    if ((causalTakeStart || causalTakeStop) && performanceChange) throw new Error('Wait for causal take arming or saving before changing instrument controls.');
    const junctionsChanged = !equal(project.procgen.junctions || [], next.procgen.junctions || []);
    if (junctionsChanged && (causalTake || causalTakeStart || causalTakeStop)) throw new Error('Finish the causal take before editing junction definitions. Existing junction requests remain available while recording.');
    if (!restoringWorld && junctionsChanged) next = { ...next, procgen: { ...next.procgen, junctions: (next.procgen.junctions || []).map(value => {
      const previous = project.procgen.junctions?.find(prior => prior.id === value.id); if (!previous || equal(previous, value) || value.revision > previous.revision) return value;
      if (!Number.isSafeInteger(previous.revision + 1)) throw new Error('Junction revision exhausted.'); return { ...value, revision: previous.revision + 1 };
    }) } };
    const junctionProposal = !worldPreparation && junctionsChanged && runtime()?.world ? prepareProjectJunctions(runtime().world, next.procgen.junctions || []) : null;
    if (!restoringWorld && project.procgen.physicalGraph !== next.procgen.physicalGraph) for (const collection of ['harmonicFields', 'topologyRegions']) {
      const previous = project.procgen.physicalGraph[collection] || [], values = next.procgen.physicalGraph[collection];
      if (!values) continue;
      const rebased = values.map(value => { const old = previous.find(prior => prior.id === value.id); if (!old || equal(old, value) || value.revision > old.revision) return value; if (!Number.isSafeInteger(old.revision + 1)) throw new Error('Physical region revision exhausted.'); return { ...value, revision: old.revision + 1 }; });
      if (rebased.some((value, index) => value !== values[index])) next = { ...next, procgen: { ...next.procgen, physicalGraph: { ...next.procgen.physicalGraph, [collection]: rebased } } };
    }
    if (!restoringWorld && project.procgen.physicalGraph !== next.procgen.physicalGraph && JSON.stringify(project.procgen.physicalGraph.harmonicFields || []) !== JSON.stringify(next.procgen.physicalGraph.harmonicFields || [])) {
      next = { ...next, procgen: { ...next.procgen, physicalGraph: { ...next.procgen.physicalGraph, editCommandId: `field-edit:${project.procgen.physicalGraph.revision + 1}` } } };
    }
    const graphChanged = project.procgen.physicalGraph !== next.procgen.physicalGraph && !equal(project.procgen.physicalGraph, next.procgen.physicalGraph);
    if (!restoringWorld && graphChanged && next.procgen.physicalGraph.revision <= project.procgen.physicalGraph.revision) {
      if (!Number.isSafeInteger(project.procgen.physicalGraph.revision + 1)) throw new Error('Physical mapping revision exhausted.');
      next = { ...next, procgen: { ...next.procgen, physicalGraph: { ...next.procgen.physicalGraph, revision: project.procgen.physicalGraph.revision + 1 } } };
    }
    const publishedProject = sealMidiProjectSnapshot(isCanonicalMidiProject(next) ? next : markCanonicalMidiProject(createProcgenWorkstationProject(sanitizeMidiProject(next))));
    const authoringChanged = graphChanged || project.procgen.fragmentInstances !== next.procgen.fragmentInstances && !equal(project.procgen.fragmentInstances || [], next.procgen.fragmentInstances || []);
    const authoringProposal = !worldPreparation && authoringChanged ? runtime()?.world?.preparePhysicalAuthoring?.(next.procgen.physicalGraph, next.procgen.fragmentInstances || []) : null;
    authoringProposal?.admit();
    try {
      if (!restoringWorld && graphChanged && !equal(project.procgen.physicalGraph.feedback, next.procgen.physicalGraph.feedback)) physicalFeedback?.disarm();
      const mappingChanged = causalTake && graphChanged;
      if (causalTake && (mappingChanged || performanceChange)) {
        const world = runtime()?.world, boundary = { tick: world?.tickIndex ?? 0, generation: world?.generation ?? 0 };
        const receipt = performanceChange ? causalTake.recordPerformance(performanceChange, boundary, mappingChanged ? next.procgen.physicalGraph : null)
          : causalTake.recordMapping(next.procgen.physicalGraph, boundary);
        if (receipt.status !== 'accepted') throw new Error(`Causal take could not admit the performance change: ${receipt.reason}. Stop the take before editing it.`);
        if (performanceChange) sampledMacroPerformance = captureCausalPerformanceState(afterPerformanceLanes, next.procgen.actorTimbreLocks);
      }
      authoringProposal?.commit(); junctionProposal?.commit();
    } catch (error) { try { authoringProposal?.cancel(); } catch (retirementError) { error.retirementError = retirementError; } throw error; }
    if (history) {
      if (historyGroup == null || historyGroup !== lastHistoryGroup) {
        if (historyCost != null) historySizes.set(project, historyCost);
        undo.push(project); if (undo.length > 1000) { undo.shift(); historyDropped++; }
      }
      redo.length = 0;
      trimHistory();
    }
    lastHistoryGroup = history ? historyGroup : null;
    project = publishedProject;
    if (document) getPointerGestureArbiter(document).revalidate();
    engine?.cancelPendingAdmissions();
    projectRevision++; macroGestures.reconcile(); soundTransactions.reconcile();
    if (!worldPreparation || restoringWorld) {
      physicalPlayback?.synchronizeLaneMix(); publishHeldMacros();
      if (instrumentRefsChanged) void physicalPlayback?.synchronizeLaneInstruments(effectiveSoundLanes(project.procgen.lanes)).catch(error => status('Lane instrument requirements: ' + error.message));
    }
    if (!worldPreparation) editRevision++; storageStatus(); refreshSceneCue();
    if (inputLease && !inputTarget(inputLease)) cancelInputEdits('target was removed');
    if (!procgenLane(project.procgen.lanes, state.laneId)) state.laneId = project.procgen.lanes[0].id;
    state.slot = Math.max(0, Math.min(3, state.slot || 0));
    state.step = Math.max(0, Math.min((selected().patterns?.[state.slot]?.length || 1) - 1, state.step || 0));
    if (!fromLegacy) setLegacyProject(project);
    if (!runtimeUnchanged && (!worldPreparation || restoringWorld)) ports?.configure({ schedulerConfig: projectToMidiConfig(project) });
    persist();
    if (!transport.getState().playing) scheduleRecovery();
    if (render) {
      if (nativeMidiView) nativeMidiView.render();
      if (change && renderAction && view?.patchProject) view.patchProject(renderAction, change);
      else if (renderAction?.type === 'procgen/step' && view?.patchStep) view.patchStep(renderAction); else view?.render();
      if (!change || change.structural || change.fields.some(key => ['ccAutomation', 'mute', 'channel', 'outputId', 'externalProgram', 'externalPercussion', 'bankMSB', 'bankLSB'].includes(key))) reportRouting();
    } return project;
  };
  const dispatch = (action, { historyGroup = null } = {}) => {
    if (stageSession && !stageSession.permitsEdit(action)) return stageSession.reject();
    if (physicalAuthoringAbort) { status('Finish the paused physical authoring transaction before editing.'); return false; }
    if (disposed) return project;
    if (pendingHistory) {
      if (WORLD_HISTORY_ACTIONS.has(action.type) ||
          action.type === 'procgen/lane' && action.patch?.worldThemeId) {
        status('Wait for Undo or Redo to finish before changing the world.'); return false;
      }
      const next = reduceMidiProject(project, action);
      if (equal(next, project)) return project;
      const serialized = JSON.stringify(action), bytes = serialized.length * 2;
      if (pendingHistory.bytes + bytes > 1048576 || pendingHistory.commands.length >= 256) {
        status('Undo or Redo is still preparing. Finish it before adding more edits.'); return false;
      }
      const transaction = pendingHistory, command = { action: JSON.parse(serialized), historyGroup }, previous = project;
      transaction.commands.push(command); transaction.bytes += bytes;
      let updated;
      try { updated = syncProject(next, { history: false, renderAction: action }); }
      catch (error) {
        if (project === previous) { transaction.commands.splice(transaction.commands.indexOf(command), 1); transaction.bytes -= bytes; }
        throw error;
      }
      if (action.type === 'procgen/nativeRoutes' || action.type === 'procgen/lane' && action.patch?.outputId !== undefined) syncPorts({ rearm: true });
      return updated;
    }
    if (action.type === 'procgen/worldTheme' && action.worldThemeId && procgenLane(project.procgen.lanes, action.laneId)?.worldThemeId !== action.worldThemeId || action.type === 'procgen/lane' && action.patch?.worldThemeId && procgenLane(project.procgen.lanes, action.laneId)?.worldThemeId !== action.patch.worldThemeId) {
      return safe(() => rebuild({ projectNext: reduceMidiProject(project, action) }))();
    }
    const reduced = reduceMidiProject(project, action);
    if (reduced === project || !FAST_PROCGEN_ACTIONS.has(action.type) && equal(reduced, project)) return project;
    const launchAcknowledgment = action.type === 'procgen/launched' || action.type === 'procgen/launchedBatch';
    const launchChange = launchAcknowledgment ? procgenProjectChange(project, reduced) : null;
    const historyCost = !launchAcknowledgment && isCanonicalMidiProject(project) && FAST_PROCGEN_ACTIONS.has(action.type) ?
      historyPatchBytes(project, reduced, action) : null;
    const next = syncProject(reduced, { history: !launchAcknowledgment, historyGroup, historyCost,
      render: !launchAcknowledgment, renderAction: action });
    if (action.type === 'procgen/nativeRoutes' || action.type === 'procgen/lane' && action.patch?.outputId !== undefined) syncPorts({ rearm: true });
    if (launchAcknowledgment) view?.launched?.(launchChange);
    return next;
  };
  const transport = createProcgenTransport({ now, ...startupPlan.transport, ...transportOptions,
    onBeat: position => {
      const held = position.source === 'external' && pendingResume ? engine?.snapshot().active : null;
      if (held) pendingResume = false;
      engine?.onBeat({ ...position, preserveAhead: true });
      if (held?.length) engine.resume({ ...position, activeNotes: held });
    },
    onSpeed(speed) { const timer = runtime()?.world?.timer; if (timer) timer.speedFactor = speed; },
    onFlush(reason) {
      if (reason === 'owned-audio-cut') { ports?.flush(); return; }
      engine?.flush();
      ports?.flush(); router()?.scheduler?.allNotesOff?.();
      physicalPlayback?.stop(reason);
      if (['seek', 'stopped', 'midi-start', 'restored'].includes(reason)) { engine?.reset(); pendingResume = false; }
      else pendingResume = (engine?.getState().beat ?? -1) >= 0;
    },
    onStop(reason, position) {
      transportStopGeneration++;
      if (!disposed && ['clock-lost', 'suspended', 'clock-overload', 'output-disconnected'].includes(reason)) status(reason === 'suspended' && position?.lastDiscontinuity?.source === 'host-wake-gap'
        ? `Transport stopped after a ${Math.round(position.lastDiscontinuity.gapMs)} ms timing gap. Press Play to resume.`
        : 'Transport stopped: ' + reason.replaceAll('-', ' ') + '. Press Play or send MIDI Start/Continue to resume.');
    },
    onPosition(position) {
      if (disposed) return;
      if (position.playing && (physicalAuthoringAbort || causalWorkbench?.state().phase?.startsWith('loop-') && causalWorkbench.state().busy)) { transport.pause(); return; }
      if (position.playing !== lastPlaying) { lastPlaying = position.playing; legacy.setPaused(!position.playing); }
      if (!recordAcceptedCausalTransport(position)) {
        if (position.playing) transport.pause();
        view?.transport(transport.getState()); return;
      }
      if (position.playing && position.ownedAudioResume && position.ownedAudioResume.id !== lastOwnedAudioResumeId) { runtime()?.lanes?.anchorClock?.(position.ownedAudioResume.hostMs); lastOwnedAudioResumeId = position.ownedAudioResume.id; }
      if (position.playing) runtime()?.lanes?.pump?.(position.timestamp);
      syncWorldSeed(); observeFrame(position.timestamp);
      if (position.bpm !== lastTempo) { lastTempo = position.bpm; ports?.recordTempo(position.bpm, position.beat, position.timestamp); }
      view?.transport(position);
      if (position.playing && position.timestamp - lastRecovery >= 30000 && !recoveryPending && recoveryTimer == null) {
        lastRecovery = position.timestamp;
        scheduleRecovery(0);
      }
    }
  });
  const inputStep = (event, learned = false, target = null) => {
    if (event.type !== 'noteOn' && event.type !== 'noteOff') return;
    const key = `${event.channel}:${event.note}`;
    if (event.type === 'noteOn') {
      const lane = target ? project.procgen.lanes.find(item => item.id === target.laneId) : selected();
      const laneId = lane?.id, slot = target?.slot ?? state.slot, pattern = lane?.patterns?.[slot], position = transport.getState(), beat = event.beat ?? position.beat;
      if (!pattern) return false;
      const index = target ? target.index : !learned && state.recording && position.playing
        ? ((Math.floor((beat - (engine.getLanePosition(laneId)?.origin || 0)) * 4 * pattern.rate + 1e-7) % pattern.length) + pattern.length) % pattern.length : state.step;
      if (index < 0 || index >= pattern.length || !pattern.steps[index]) return false;
      const chord = learned ? [] : [...noteEntries.values()].filter(entry => entry.laneId === laneId && entry.slot === slot && entry.index === index && Math.abs(entry.beat - beat) < 0.25 / pattern.rate);
      const notes = [...new Set([...chord.map(entry => entry.note), event.note])].sort((a, b) => a - b),
        group = chord[0]?.group || { duration: 0, historyGroup: ++inputGestureSerial };
      dispatch({ type: 'procgen/step', laneId, slot, index, patch: { enabled: true, note: notes[0], velocity: event.velocity,
        chord: notes.length > 1 ? { degrees: notes.map(note => note - notes[0]), inversion: 0, spread: 0 } : null } },
      { historyGroup: group.historyGroup });
      if (!learned) noteEntries.set(key, { laneId, slot, index, beat, note: event.note, group });
      status(`Recorded note ${event.note} into step ${index + 1}.`);
      return true;
    } else {
      const start = noteEntries.get(key); if (!start) return;
      noteEntries.delete(key); start.group.duration = Math.max(start.group.duration, 1 / 96, (event.beat ?? transport.getState().beat) - start.beat);
      dispatch({ type: 'procgen/step', laneId: start.laneId, slot: start.slot, index: start.index, patch: { duration: start.group.duration } },
        { historyGroup: start.group.historyGroup });
    }
  };
  const recordingViewState = midiState => ({ ...midiState, recordingOrigin,
    foreignRecording: !!(midiState.recordedEvents && recordingOrigin && recordingOrigin.generation !== documentGeneration) });
  ports = createProcgenMidiPorts({ transport, now, resourceBudget, schedulerConfig: projectToMidiConfig(project),
    createOutputAdmission: () => legacy.local.createOutputAdmission?.(), canActivate: () => !stageSession?.active() && !worldBusy, canActivateInput: () => nativeMidiRoutes.allowsOrdinaryInput(),
    onInputSafety() { view?.disconnectMorphController?.(); },
    onMonitor(event) {
      const endpoint = ports?.getState();
      if (endpoint?.inputId) {
        macroGestures.observeController(event, { endpointId: endpoint.inputId, endpointEpoch: endpoint.inputLiveness.connectionEpoch });
        if (event.type === 'cc' && !endpoint.thru && !endpoint.learning) {
          if (macroGestures.diagnostics().active) view?.disconnectMorphController?.();
          else view?.morphController?.(event);
        }
      }
      state.lastMidi = event.type === 'system' ? `MIDI ${event.data[0].toString(16).toUpperCase()}` : `${event.type} · ch ${event.channel} · ${event.note ?? event.controller ?? ''} ${event.velocity ?? event.value ?? ''}`; view?.midi?.(state.lastMidi); },
    onState(midiState) {
      if (midiState.inputId || midiState.thru) nativeGestures?.disarm('MIDI input routing changed.');
      const endpoint = { id: midiState.inputId, epoch: midiState.inputLiveness.connectionEpoch }, prior = macroInputEndpoint; macroInputEndpoint = endpoint;
      if (midiState.thru || midiState.learning || !midiState.inputPortConnected || prior?.id && (prior.id !== endpoint.id || prior.epoch !== endpoint.epoch)) view?.disconnectMorphController?.();
      if (prior?.id && (prior.id !== endpoint.id || prior.epoch !== endpoint.epoch)) { try { macroGestures.disconnect(prior.id, prior.epoch); } catch (error) { status('Controller disconnected; its final macro value was not committed: ' + error.message); } }
      if (inputLease && midiState.inputLiveness.connectionEpoch !== inputLease.inputEndpointEpoch) cancelInputEdits('input changed');
      const wasRecording = state.recording;
      state.recording = midiState.recording;
      view?.recording?.(midiState.recording, recordingViewState(midiState));
      view?.refreshOperational?.();
      if (wasRecording && !midiState.recording && midiState.incompleteReasons.includes('recording-cap-reached'))
        status('Recording storage full. Performance continues; export is labeled partial.');
    },
    onRecord: event => { if (event.source === 'input' && !inputLease) inputStep(event); }
  });
  const routingState = () => legacy.local.getOperationalState?.() || legacy.local.getState();
  const localEnabled = () => { const output = routingState(); return output.enabled && output.selectedBackend !== 'midi'; };
  let outputEpoch = 0;
  const admission = (status, sinkId, spec, meta, reason = null) => Object.freeze({ schema: 'lemmings-sink-admission/v1', ...meta?.admissionIdentity, status, reason, sinkId,
    eventId: meta?.eventId ?? meta?.automationEventId ?? meta?.admissionIdentity?.eventId ?? null, voiceId: meta?.voiceId ?? meta?.admissionIdentity?.voiceId ?? null,
    connectionEpoch: meta?.admissionIdentity?.connectionEpoch ?? outputEpoch, targetTime: spec?.timeMs ?? null, timeDomain: 'performance-ms',
    ackState: status === 'accepted' ? 'scheduled' : 'none' });
  const sinkIdentity = (lane, output = routingState()) => {
    const local = output.selectedBackend !== 'midi';
    const route = local ? router()?.scheduler?.getOutputAdmissionIdentity?.(null) : ports.getOutputAdmissionIdentity(lane?.outputId);
    return { sinkId: local ? 'local-preview' : route?.sinkId || 'midi-default', connectionEpoch: route?.connectionEpoch ?? outputEpoch,
      routeRevision: route?.routeRevision ?? outputEpoch };
  };
  const targetSink = (meta, sinkId) => (!meta.targetSinkId || meta.targetSinkId === sinkId) && (!meta.targetSinkIds || meta.targetSinkIds.includes(sinkId));
  engine = createProcgenPatternEngine({ getProject: () => project, now,
    getSinkKey: lane => { const output = routingState(), route = sinkIdentity(lane, output); return JSON.stringify([output.selectedBackend, output.outputId, output.enabled, outputEpoch, lane?.outputId, lane?.channel, route.connectionEpoch, route.routeRevision]); },
    getAdmissionIdentity: lane => { const world = runtime()?.world; return { worldId: world?.worldId ?? null, generation: world?.generation ?? null, ...sinkIdentity(lane) }; },
    getLaneDistance: index => runtime()?.world?.frontiers?.[index] || 0,
    getLaneObservation: index => laneObserver?.(index),
    getLaneSpatialPosition: index => {
      const world = runtime()?.world, observed = laneObserver?.(index);
      return { x: observed?.x, y: observed?.y, levelWidth: world?.width, levelHeight: world?.height };
    },
    emit(spec, meta) {
      const sinkId = meta.admissionIdentity?.sinkId;
      if (!targetSink(meta, sinkId)) return admission('rejected', sinkId, spec, meta, 'sink-not-targeted');
      if (!transport.getState().playing) return admission('rejected', null, spec, meta, 'transport-stopped');
      const output = routingState();
      if (output.enabled && output.selectedBackend !== 'midi') {
        const scheduler = router()?.scheduler;
        if (scheduler?.sendNote({ ...spec, outputId: null, durationTicks: (spec.durationMs || 0) / (scheduler.tickMs || 60) }, meta)) {
          ports.recordOutput(spec, { ...meta, source: 'local-preview' });
          return admission('accepted', 'local-preview', spec, meta);
        }
        if (scheduler?.getOutputPressure?.().throttled) budgetNotice();
        return admission('rejected', 'local-preview', spec, meta, 'scheduler-rejected');
      }
      if (output.selectedBackend === 'midi' && output.enabled) {
        if (ports.sendNote(spec, meta)) return admission('accepted', sinkId, spec, meta);
        budgetNotice(); return admission('rejected', sinkId, spec, meta, 'output-rejected');
      }
      return admission('rejected', null, spec, meta, 'no-enabled-sink');
    },
    emitCC(spec, meta) {
      const sinkId = meta.admissionIdentity?.sinkId;
      if (!transport.getState().playing) return admission('rejected', sinkId, spec, meta, 'transport-stopped');
      if (!targetSink(meta, sinkId)) return admission('rejected', sinkId, spec, meta, 'sink-not-targeted');
      const event = { ...spec, type: 'cc', timestamp: spec.timeMs };
      const output = routingState();
      if (output.enabled && output.selectedBackend !== 'midi') return admission('rejected', 'local-preview', spec, meta, 'midi-cc-not-a-local-instrument-parameter');
      if (output.selectedBackend === 'midi' && output.enabled) {
        if (ports.sendEvent(event)) return admission('accepted', sinkId, spec, meta);
        budgetNotice(); return admission('rejected', sinkId, spec, meta, 'output-rejected');
      }
      return admission('rejected', null, spec, meta, 'no-enabled-sink');
    },
    onLaunchBatch: launches => dispatch({ type: 'procgen/launchedBatch', launches })
  });
  const devices = () => ({ inputs: Array.from(window.WebMidi?.inputs || []).filter(port => port.state !== 'disconnected'), outputs: Array.from(window.WebMidi?.outputs || []).filter(port => port.state !== 'disconnected') });
  let routedPortReferences = [];
  const syncPorts = ({ rearm = false, rearmDefault = false, rearmClock = false } = {}) => {
    const available = devices(), outputState = legacy.local.getState();
    const midiEnabled = outputState.selectedBackend === 'midi' && outputState.enabled;
    const selectedOutput = midiEnabled ? available.outputs.find(port => port.id === outputState.outputId) || null : null;
    const routedIds = new Set(midiEnabled ? project.procgen.lanes.map(lane => lane.outputId).filter(Boolean) : []);
    if (selectedOutput) routedIds.add(selectedOutput.id);
    const routedOutputs = available.outputs.filter(port => routedIds.has(port.id));
    const selectedInput = available.inputs.find(port => port.id === state.inputId) || null;
    const selectedClock = available.outputs.find(port => port.id === state.clockOutputId) || null;
    const references = [selectedOutput, selectedInput, selectedClock, ...routedOutputs];
    if (references.length !== routedPortReferences.length || references.some((port, index) => port !== routedPortReferences[index])) { outputEpoch++; engine?.cancelPendingAdmissions('output-epoch-changed'); }
    routedPortReferences = references;
    const laneRoutes = new Map();
    if (midiEnabled) project.procgen.lanes.forEach((lane, index) => {
      if (!lane.outputId) return;
      if (!laneRoutes.has(lane.outputId)) laneRoutes.set(lane.outputId, []);
      laneRoutes.get(lane.outputId).push(index);
    });
    ports.setNoteOutputs(available.outputs);
    ports.setNoteOutput(selectedOutput, rearmDefault ? { rearm: true } : undefined);
    ports.setActiveNoteOutputs?.([...laneRoutes].map(([outputId, laneIndices]) => ({ outputId, laneIndices, role: 'lane-note' })),
      rearm ? { rearm: true } : undefined);
    ports.setInput(selectedInput);
    void ports.setClockOutput(selectedClock, { arm: rearmClock });
  };
  const recordCausalControl = (kind, payload) => {
    if (!causalTake) return true;
    const world = runtime()?.world, tick = Number.isSafeInteger(world?.tickIndex) && world.tickIndex >= 0 ? world.tickIndex : 0;
    const generation = Number.isSafeInteger(world?.generation) && world.generation >= 0 ? world.generation : 0;
    const boundary = { tick, generation };
    try {
      const receipt = kind === 'timeline' ? causalTake.recordTimeline(payload, boundary) : causalTake.recordInput(payload, boundary);
      if (receipt.status !== 'accepted') {
        causalTake.markGap({ kind: 'all', firstTick: tick, lastTick: tick, generation, reason: 'control-record-rejected' });
        status(`Causal take control record was not admitted: ${receipt.reason}.`);
        return false;
      }
      return true;
    } catch (error) {
      try { causalTake.markGap({ kind: 'all', firstTick: tick, lastTick: tick, generation, reason: 'control-record-exception' }); } catch { /* Finalization retains the writer failure. */ }
      status('Causal take control record failed: ' + error.message);
      return false;
    }
  };
  let pageLifecycle = null;
  function recordAcceptedCausalTransport(position) {
    if (!lastCausalTransport || !causalTake || (causalTakeStop && causalTake.status().captureStopped)) return true;
    if (causalClockBlocked) return false;
    const previous = lastCausalTransport;
    if (previous.bpm !== position.bpm && !recordCausalControl('timeline', { version: 1, kind: 'tempo', bpm: position.bpm })) { causalClockBlocked = true; return false; }
    if (previous.playing !== position.playing || previous.speedFactor !== position.effectiveSpeed)
      if (!recordCausalControl('input', { version: 2, kind: 'transport-state', playing: position.playing, speedFactor: position.effectiveSpeed })) { causalClockBlocked = true; return false; }
    if (previous.bpm !== position.bpm || previous.playing !== position.playing || previous.speedFactor !== position.effectiveSpeed)
      lastCausalTransport = { playing: position.playing, bpm: position.bpm, speedFactor: position.effectiveSpeed };
    return true;
  }
  const readStageOutput = () => stageOutputState(legacy.local.getOperationalState?.() || legacy.local.getState(), stageTransferring);
  const stageBlocked = () => stageSession?.active() && readStageOutput().unavailable;
  const play = () => {
    if (stageBlocked()) { status(readStageOutput().message); return false; }
    if (causalWorkbench?.state().phase?.startsWith('loop-') && causalWorkbench.state().busy) { status('Stop the physical loop before resuming live playback.'); return; }
    if (causalAudioRender?.state().realtimePrint?.active) { status('Finish or cancel the private real-time print before resuming live playback.'); return; }
    if (ownedCausalArm && !['complete', 'discarded', 'failed'].includes(ownedCausalArm.state().phase)) { status('Finish or discard the retained owned sound-state transaction before ordinary Play.'); return; }
    if (causalClockBlocked && causalTake) { status('Save or recover the stopped take before playing.'); return; }
    if (physicalAuthoringAbort) { status('Wait for physical history preparation before playing.'); return; }
    if (simulationWorkbench?.state().active || simulationWorkbench?.state().busy || simulationWorkbench?.state().checkpointHeld || simulationWorkbenchLoading) { status('Close the isolated worker candidate before resuming the live world.'); return; }
    if (pageLifecycle && !pageLifecycle.resumeExplicitly()) { status('Page is suspended; return to the visible instrument before pressing Play.'); return; }
    const held = pendingResume ? engine.snapshot().active : null; pendingResume = false;
    transport.play(); if (held?.length) engine.resume({ ...transport.getState(), timestamp: now(), activeNotes: held });
    return transport.getState();
  };
  const configureTransport = patch => {
    const previous = transport.getState(), held = previous.playing ? engine.snapshot().active : null;
    transport.configure(patch);
    const next = transport.getState();
    if (held && previous.bpm !== next.bpm) { pendingResume = false; if (held.length) engine.resume({ ...next, timestamp: now(), activeNotes: held }); }
  };
  const beforeRestart = ({ suspendOwned = false, snapshotOnly = false } = {}) => {
    if (ownedCausalArm && !['complete', 'discarded', 'failed'].includes(ownedCausalArm.state().phase)) { if (!suspendOwned) throw new Error('Finish or discard retained owned sound before replacing the world or transport.'); ownedCausalArm.cancel(); }
    midiConnectSerial++;
    toolGate.cancel();
    nativeGestures?.disarm('World or transport retired.');
    view?.disconnectMorphController?.(); macroGestures.cancelAll(); soundTransactions.cancel('The world or transport is being replaced.');
    physicalFeedback?.disarm();
    // Page suspension stops transport without replacing the source. Let a
    // pending recovery finish before deciding if another boundary is needed.
    if (!suspendOwned) recoveryAbort?.abort();
    if (causalTake) {
      const world = runtime()?.world, tick = Number.isSafeInteger(world?.tickIndex) && world.tickIndex >= 0 ? world.tickIndex : 0;
      const generation = Number.isSafeInteger(world?.generation) && world.generation >= 0 ? world.generation : 0;
      causalTake.markGap({ kind: 'all', firstTick: tick, lastTick: tick, generation, reason: 'transport-reset-during-take' });
    }
    const playing = transport.getState().playing;
    if (playing) transport.pause();
    ports.flush();
    physicalPlayback?.stop(snapshotOnly && !playing ? 'paused-snapshot' : 'owner-stop');
    return transport.snapshot();
  };
  const causalBoundary = () => {
    const physical = physicalPlayback?.engine.snapshot();
    return { ...(runtime()?.world?.physicalFeedback ? { 'physical-feedback': runtime().world.physicalFeedback } : {}), sourceTimeMs: runtime()?.world?.simulationTimeMs ?? null, voices: physical?.active || [], travel: physical?.travel || null,
      contactSpans: physical?.active?.filter(voice => voice.lifetimeScope === 'contactSpan') || [],
      ...(physical?.preparedSurfaces ? { 'prepared-surfaces': physical.preparedSurfaces } : {}),
      ...(physical?.performanceInputs ? { 'instrument-performance': physical.performanceInputs } : {}),
      ...(physical?.swarm ? { swarm: physical.swarm } : {}), ...(physical?.cargo ? { cargo: physical.cargo } : {}), ...(physical?.activity ? { activity: physical.activity } : {}), ...(physical?.motifs ? { motifs: physical.motifs } : {}), ...(physical?.encounters ? { encounters: physical.encounters } : {}),
      ...(physical?.physicalDomain ? { 'physical-domain': physical.physicalDomain } : {}),
      ...(physical?.rhythmicResponses ? { 'rhythmic-responses': physical.rhythmicResponses } : {}),
      ...(physical?.intentPlans ? { 'physical-intent-plan-v1': physical.intentPlans } : {}),
      ...(physical?.actionAdmission ? { 'action-admission': physical.actionAdmission } : {}),
      ...(physical?.tonalInterpretation ? { 'tonal-interpretation': physical.tonalInterpretation } : {}),
      timeline: physicalScoreClock.snapshot() };
  };
  const ensureMasterCapture = () => {
    if (disposed || !resourceBudget || !legacy.local.audio) throw new Error('Browser master capture is unavailable.');
    return masterCapture ||= createMasterCaptureView({ document, window, preview: legacy.local.audio, resourceBudget, onCaptureState: refreshSceneCue, onHarvest: source => handlers.harvestSoundSeed(source), onStatus: status });
  };
  const takeAudio = takeId => {
    if (!takeId || !masterCapture) return null;
    const audio = masterCapture.state().capture;
    if (audio.takeId !== takeId) return null;
    return Object.freeze({ ownerId: audio.ownerId, takeId, state: audio.state, sampleRate: audio.sampleRate,
      sourceStartFrame: audio.sourceStartFrame, capturedFrames: audio.capturedFrames,
      endFrameExclusive: audio.manifest?.endFrameExclusive ?? (audio.sourceStartFrame == null ? null : audio.sourceStartFrame + audio.frames), reason: audio.manifest?.stopReason ?? audio.error });
  };
  const causalTakeState = () => Object.freeze({ recording: !!causalTake && !causalTake.status().captureStopped,
    recovering: !!causalTake?.status().captureStopped && !causalTake.canReplaceDocument(),
    starting: !!causalTakeStart, stopping: !!causalTakeStop, ownedArm: ownedCausalArm?.state() || null,
    ownedCaptureAvailable: !project.procgen.lanes.some(lane => lane.mode === 'pattern') && !!transport.getState().playing && transport.getState().clockSource === 'internal' && physicalPlayback?.audioContinuation.capabilities().ready === true,
    physicalRecoveryRequired: physicalPlayback?.engine.diagnostics().recoveryRequired === true,
    scoreInterpretation: physicalScore && causalAudioRender?.scoreInterpretation?.(physicalScore.takeId, physicalScore.takeRevision, physicalScore.sourceCanonicalHash),
    commandPage, liveMaster: takeAudio(linkedMasterId), active: causalTake?.status() || null, last: lastCausalTake, inspection: lastCausalInspection,
    canPublishBranch: canPublishBranch(), publication: lastCausalBranchPublication, selectedTakeId: selectedCausalTakeId, takePage: causalTakePage, takePageNumber: causalTakeBack.length + 1,
    hasPreviousTakePage: causalTakeBack.length > 0, physicalScore, physicalScoreParent, scoreWindowTicks: physicalScoreQuery?.windowTicks ?? 64, scoreActor: physicalScoreQuery?.actorId ?? null,
    scoreRetirement: scoreViewRetirement?.outcome === 'partial' ? { state: scoreViewRetirement.state, outcome: scoreViewRetirement.outcome } : null,
    branchAvailable: typeof prepareInspectionWorld === 'function' && !!resourceBudget,
    workbench: causalWorkbench?.state() || (causalWorkbenchLoading ? { phase: 'loading', busy: true } : null) });
  const getCausalWorkbench = async () => {
    if (disposed || typeof prepareInspectionWorld !== 'function' || !resourceBudget) throw new Error('Isolated take worlds are unavailable.');
    if (causalWorkbench?.state().phase === 'disposed') causalWorkbench = null;
    if (causalWorkbench) return causalWorkbench;
    if (!causalWorkbenchLoading) {
      causalWorkbenchLoading = import('./CausalTakeWorkbench.js').then(({ createCausalTakeWorkbench }) => {
        if (disposed) throw new Error('The workstation closed before take preparation.');
        return causalWorkbench = createCausalTakeWorkbench({ journal: causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs }),
          createWorld: prepareInspectionWorld, resourceBudget, getRuntimeIdentity: manifest => {
            const world = runtime()?.world; if (disposed || !world || worldBusy) throw new Error('Wait for a committed current world before comparing a take.');
            return { sourceVersions: causalRuntimeSourceVersions(world, manifest.mapping.revision), assetRefs: assetIdentity(world), liveWorld: world };
          }, onState: () => view?.renderInspector?.() });
      }).finally(() => { causalWorkbenchLoading = null; view?.renderInspector?.(); }); view?.renderInspector?.();
    }
    return causalWorkbenchLoading;
  };
  let branchBase = null;
  const branchBoundary = () => {
    const world = runtime()?.world;
    return JSON.stringify([documentGeneration, projectRevision, editRevision, world?.worldId, world?.generation, world?.tickIndex,
      world?.terrainRevision, world?.sourceEditRevision, transport.getState().playing]);
  };
  const canPublishBranch = () => !!branchBase && branchBase === branchBoundary();
  const openCausalWorkbench = async ({ throughSequence = null, branch = false, takeName = null, loop = null } = {}) => {
    if (causalTake || causalTakeStart || causalTakeStop || worldBusy || causalWorkbench?.state().busy) throw new Error('Finish the current take and world operation before comparing a stored take.');
    const takeId = selectedCausalTakeId || lastCausalTake?.takeId; if (!takeId) throw new Error('Select a stored take first.');
    if (loop && transport.getState().playing) throw new Error('Pause the live world before starting a physical loop.');
    if (!loop) beforeRestart();
    const reviewedBase = branch ? branchBoundary() : null;
    const sourceSerial = causalWorkbenchSourceSerial, persistenceHold = holdBackgroundPersistence();
    try {
      await persistenceHold.completion;
      if (disposed || sourceSerial !== causalWorkbenchSourceSerial) throw new Error('The selected take changed before comparison began.');
      const owner = await getCausalWorkbench();
      if (disposed || sourceSerial !== causalWorkbenchSourceSerial) throw new Error('The selected take changed before comparison began.');
      if (loop) {
        if (transport.getState().playing || causalTake || causalTakeStart || causalTakeStop || worldBusy) throw new Error('Live transport or recording changed during loop preparation.');
        const opened = owner.state().active;
        return owner.playLoop({ ...loop, takeId: opened?.takeId || takeId, audio: legacy.local.audio });
      }
      const result = await owner.open({ takeId, throughSequence, takeName, branchTakeId: branch ? createProcgenDocumentId(window.crypto).replace(/^doc:/, 'take:') : null });
      if (branch && result.active && !disposed && sourceSerial === causalWorkbenchSourceSerial) { branchBase = reviewedBase; view?.renderInspector?.(); }
      if (!disposed && sourceSerial === causalWorkbenchSourceSerial) status(result.active ? 'Physical branch prepared paused. Step explicitly; the current project remains unchanged.' :
        describeCausalReperformance(result.receipt));
      return result;
    } finally { persistenceHold.release(); }
  };
  const browseCommands = async (direction = 'first') => {
    const takeId = selectedCausalTakeId || lastCausalTake?.takeId;
    if (!takeId || causalTake || causalTakeStart || causalTakeStop) throw new Error('Select a finished take before browsing changes.');
    const cursor = direction === 'next' ? commandPage?.next : direction === 'refresh' ? commandCursor : null;
    if (direction === 'next' && !cursor) throw new Error('No later commands.');
    commandAbort?.abort(); const request = new AbortController(); commandAbort = request;
    try {
      const { readCausalHistoryPage } = await import('./CausalHistoryPage.js');
      request.signal.throwIfAborted();
      const journal = causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs });
      const page = await readCausalHistoryPage({ journal, takeId, cursor, signal: request.signal });
      if (request.signal.aborted || disposed || takeId !== (selectedCausalTakeId || lastCausalTake?.takeId)) return null;
      commandPage = page; commandCursor = cursor; view?.renderInspector?.(); return page;
    } catch (error) { if (request.signal.aborted) return null; throw error; }
    finally { if (commandAbort === request) commandAbort = null; }
  };
  const seekCausalHistory = async ({ throughSequence = null, viewport = {}, historyRow = null } = {}) => {
    if (disposed || causalTake || causalTakeStart || causalTakeStop || worldBusy || pendingHistory) throw new Error('Finish the current take and world operation before seeking physical history.');
    const takeId = selectedCausalTakeId || lastCausalTake?.takeId; if (!takeId) throw new Error('Select a stored take first.');
    if (historyRow && (historyRow.takeId !== takeId || historyRow.revision !== commandPage?.revision ||
        !commandPage.rows.some(row => row.id === historyRow.id && row.throughSequence === throughSequence && throughSequence != null)))
      throw new Error('This history selection changed. Choose a current row.');
    beforeRestart(); const serial = causalWorkbenchSourceSerial, hold = holdBackgroundPersistence();
    try {
      await hold.completion;
      if (disposed || serial !== causalWorkbenchSourceSerial) throw new Error('The selected take changed before history preparation.');
      const owner = await getCausalWorkbench();
      if (disposed || serial !== causalWorkbenchSourceSerial) throw new Error('The selected take changed during history preparation.');
      const result = await owner.seek({ takeId, throughSequence, viewport, takeRevision: historyRow?.revision ?? null });
      if (!disposed && serial === causalWorkbenchSourceSerial) status(result.inspection ? 'Physical history reconstructed and paused. The live project remains unchanged; output is off.' : describeCausalReperformance(result.receipt));
      return result;
    } finally { hold.release(); }
  };
  const adoptPhysicalContinuation = async (snapshot, { signal = null, branchOrigin = null, workerOrigin = null, workerHandoff = false } = {}) => {
    if (disposed || worldBusy || pendingHistory || physicalAuthoringAbort || causalTake || causalTakeStart || causalTakeStop || state.recording) throw new Error('Finish recording and physical world operations before adopting a prepared continuation.');
    beforeRestart(); const previous = project, sourceWorld = runtime()?.world, controller = new AbortController(), hold = holdBackgroundPersistence();
    /** @type {Awaited<ReturnType<typeof capturePhysicalHistory>> | null} */ let capsule = null;
    let historyPublished = false, attemptedLoadSerial = null;
    const cancel = () => controller.abort(signal.reason); signal?.addEventListener('abort', cancel, { once: true }); if (signal?.aborted) cancel(); physicalAuthoringAbort = controller;
    const publishHistory = () => { if (capsule && !historyPublished) { capsule.promote(previous); undo.push(previous); redo.length = 0; trimHistory(); historyPublished = true; } };
    try {
      await hold.completion; controller.signal.throwIfAborted();
      if (snapshot.world.laneCount !== previous.procgen.lanes.length) throw new Error('Open a project with the captured lane count before adopting this physical continuation.');
      capsule = await capturePhysicalHistory(sourceWorld, previous, controller.signal); controller.signal.throwIfAborted();
      if (disposed || project !== previous || runtime()?.world !== sourceWorld) throw new Error('The live project changed during continuation publication.');
      const assignments = snapshot.world.terrainAssignments?.laneAssignments;
      const next = sealMidiProjectSnapshot(markCanonicalMidiProject({ ...previous, procgen: { ...previous.procgen, revision: previous.procgen.revision + 1, seed: snapshot.world.seed,
        physicalGraph: snapshot.authoring.graph, fragmentInstances: snapshot.authoring.instances, junctions: snapshot.authoring.junctions,
        lanes: previous.procgen.lanes.map((lane, index) => ({ ...lane, worldThemeId: assignments?.[index] || lane.worldThemeId })) } }));
      const session = createProcgenSession({ name: savedName + (workerOrigin ? ' worker continuation' : ' branch'), project: next, settings: { ...settingsFor(next), speed: snapshot.world.clock.speedFactor }, world: snapshot.world,
        transport: { ...transport.snapshot(), clockSource: 'internal', linked: false, speedMode: 'game', gameSpeed: snapshot.world.clock.speedFactor, bpm: snapshot.replay.bpm, baseBpm: snapshot.replay.bpm, playing: false }, patterns: engine.snapshot(), physicalTimeline: snapshot.timeline, physicalState: snapshot.engine,
        executionIdentity: { ...getActiveExecutionIdentity(), simulationExecutionPolicy: procgenSimulationExecutionPolicy(snapshot.executionPolicy), ...(branchOrigin ? { physicalBranch: branchOrigin } : {}), ...(workerOrigin ? { workerContinuation: workerOrigin } : {}) },
        camera: renderer()?.camera?.getState?.(), ui: { ...state, recording: false, thru: false, inputId: null, clockOutputId: null, lastMidi: '' } });
      attemptedLoadSerial = loadSerial + 1;
      const loaded = await loadSession(session, null, { signal: controller.signal, historyRestore: true, workerHandoff });
      if (!loaded) return false;
      publishHistory(); lastCausalBranchPublication = branchOrigin; lastWorkerPublication = workerOrigin;
      transport.pause(); ports.configure({ recording: false, thru: false }); persist(); view?.render(); return true;
    } catch (error) { if (runtime()?.world !== sourceWorld && attemptedLoadSerial === loadSerial) publishHistory(); throw error; }
    finally { signal?.removeEventListener('abort', cancel); capsule?.discard(); physicalAuthoringAbort = null; hold.release(); }
  };
  const publishCausalBranch = async () => {
    if (!causalWorkbench?.state().canStep) throw new Error('Prepare a paused physical branch first.');
    if (!canPublishBranch()) throw new Error('The live project changed after this branch was prepared. Save the branch and review it against the current project.');
    const published = await causalWorkbench.publishBranch((snapshot, { signal }) => {
      if (!canPublishBranch()) throw new Error('The live project changed during branch preparation.');
      return adoptPhysicalContinuation(snapshot, { signal,
        branchOrigin: { takeId: snapshot.ancestry.takeId, parentTakeId: snapshot.ancestry.parentTakeId, tick: snapshot.ancestry.branchTick, generation: snapshot.ancestry.branchGeneration,
          sourceCanonicalHash: snapshot.ancestry.qualification.sourceCanonicalHash, actualPhysicsHash: snapshot.ancestry.qualification.actualPhysicsHash, mode: 'paused-current-runtime-physical-branch;semantic-audio-resume' } });
    });
    if (published) branchBase = null;
    if (published) status('Physical branch adopted paused with undo history. Save the branch take, then press Play explicitly to start fresh output.'); return published;
  };
  const publishWorkerContinuation = async () => {
    if (!simulationWorkbench) throw new Error('Detach a paused worker checkpoint first.');
    const result = await simulationWorkbench.publishCheckpoint((snapshot, { signal, receipt }) => adoptPhysicalContinuation(snapshot, { signal, workerHandoff: true,
      workerOrigin: { ownerId: receipt.ownerId, ownerEpoch: receipt.ownerEpoch, sourceDocumentRevision: receipt.documentRevision, worldId: receipt.worldId, generation: receipt.generation, tick: receipt.tick,
        sourceHash: receipt.sourceHash, continuationHash: receipt.continuationHash, physicsHash: receipt.physicsHash, mode: receipt.mode } }));
    if (result) status('Worker physical checkpoint adopted paused with undo history. Current sound/macro/mix choices remain; press Play explicitly for semantic audio resume.'); return result;
  };
  const finishCausalBranch = async ({ discard = false } = {}) => {
    if (!causalWorkbench?.state().active) throw new Error('No physical branch is open.');
    if (discard && !window.confirm?.('Permanently discard only the unsaved branch tail? The durable prefix and omitted range will remain recorded.')) return false;
    const result = await causalWorkbench.finish({ discardPendingReason: discard ? 'performer-discarded-undurable-branch-tail' : null });
    branchBase = null; invalidateInspection(); selectedCausalTakeId = result.takeId; lastCausalTake = result;
    physicalScoreAbort?.abort(); physicalScoreSerial++; retirePhysicalScoreViews();
    status(result.complete ? 'Physical branch saved. The current live project is unchanged.' : 'Physical branch saved as partial. Inspect its recorded coverage.');
    view?.renderInspector?.(); return result;
  };
  const browseCausalTakes = async (direction = 'first') => {
    if (typeof storage.listCausalTakes !== 'function') throw new Error('Causal take browsing is unavailable in this browser.');
    if (!['first', 'next', 'previous'].includes(direction)) throw new Error('Invalid take page direction.');
    if (direction === 'next' && !causalTakePage?.nextCursor || direction === 'previous' && !causalTakeBack.length) return causalTakePage;
    const cursor = direction === 'first' ? null : direction === 'next' ? causalTakePage.nextCursor : causalTakeBack.at(-1);
    const serial = ++causalTakeListSerial, owner = documentGeneration;
    const page = await storage.listCausalTakes({ limit: 20, cursor });
    if (disposed || owner !== documentGeneration || serial !== causalTakeListSerial) return null;
    if (direction === 'first') causalTakeBack = [];
    else if (direction === 'next') causalTakeBack.push(causalTakeCursor);
    else causalTakeBack.pop();
    causalTakeCursor = cursor; causalTakePage = page;
    const selected = page.items.find(item => item.takeId === selectedCausalTakeId);
    if (selected?.revision != null && lastCausalInspection && selected.revision !== lastCausalInspection.revision) invalidateInspection();
    view?.renderInspector?.();
    return page;
  };
  const selectCausalTake = takeId => {
    if (!causalTakePage?.items.some(item => item.takeId === takeId)) throw new Error('Choose a take from the current page.');
    causalWorkbenchSourceSerial++;
    if (causalWorkbench?.state().busy && !causalWorkbench.state().active) causalWorkbench.cancel();
    physicalScoreAbort?.abort(); physicalScoreSerial++; retirePhysicalScoreViews();
    invalidateInspection(); selectedCausalTakeId = takeId; view?.renderInspector?.();
    return takeId;
  };
  const readPhysicalScore = async ({ timeDomain = 'physical-source-time', more = false, firstTick = null, actorId = undefined, windowTicks = undefined } = {}) => {
    if (firstTick != null && (!Number.isSafeInteger(firstTick) || firstTick < 0 || more)) throw new Error('Select one valid first score tick.');
    const takeId = selectedCausalTakeId || lastCausalTake?.takeId;
    if (!takeId) throw new Error('Select a saved causal take before reading its score.');
    if (more && (!physicalScore?.continuation || physicalScoreQuery?.takeId !== takeId || physicalScoreQuery.timeDomain !== timeDomain))
      throw new Error('This score window has no continuation. Start a new reading.');
    physicalScoreAbort?.abort();
    const controller = new AbortController(), serial = ++physicalScoreSerial; physicalScoreAbort = controller;
    const journal = causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs });
    let query = physicalScoreQuery;
    const previous = query?.takeId === takeId ? query : null;
    const span = windowTicks ?? previous?.windowTicks ?? 64;
    const actor = actorId === undefined ? previous?.actorId ?? null : actorId;
    if (![8, 16, 32, 64].includes(span) || actor != null && (!Number.isSafeInteger(actor) || actor < 0))
      throw new Error('Choose an actor ID and a supported score window.');
    const requestedStart = firstTick ?? (query?.takeId === takeId && query.timeDomain !== timeDomain ? query.coverageRange.firstTick : null);
    if (!more) {
      const metadata = await borrowCausalTake(journal, takeId, { signal: controller.signal });
      try {
        const manifest = metadata.value;
        const range = manifest.coverage?.sourceRange, start = requestedStart ?? range?.firstTick;
        if (!range || !Number.isSafeInteger(start) || start < range.firstTick || start > range.lastTick)
          throw new Error('Choose a starting tick inside the recorded range.');
        const source = await borrowCausalPage(journal, { takeId, takeRevision: manifest.revision, firstTick: start, kinds: ['physical-batch'], limit: 1, signal: controller.signal });
        try {
          const first = source.value;
          const batch = first.records[0];
          if (!batch || manifest.coverage?.sourceRange?.firstTick == null || manifest.coverage.sourceRange.lastTick == null)
            throw new Error('This take has no committed physical score range to read.');
          query = { takeId, takeRevision: manifest.revision, generation: batch.generation,
            windowTicks: span, actorId: actor, actorOrRoleFilter: { actorIds: actor == null ? [] : [actor] },
            coverageRange: { firstTick: start, lastTick: Math.min(range.lastTick, start + span - 1) },
            timeDomain, resolution: { mode: 'exact' } };
        } finally { retireCausalRead(source); }
      } finally { retireCausalRead(metadata); }
    }
    if (controller.signal.aborted || serial !== physicalScoreSerial || disposed) return null;
    const { createPhysicalScoreProjection } = await import('./PhysicalScoreProjection.js');
    if (controller.signal.aborted || serial !== physicalScoreSerial || disposed) return null;
    const projection = physicalScoreProjection ||= createPhysicalScoreProjection({ journal, resourceBudget, jobs: backgroundJobs, maxRecords: 512, maxSourceFacts: 1024, maxGlyphs: 64, maxBytes: 1048576 });
    const prepared = await projection.queryPhysicalScoreOwned({ ...query, cursor: more ? physicalScore.continuation : null,
      requestId: `workstation-score-${serial}`, signal: controller.signal });
    let adopted = false;
    try {
      if (disposed || controller.signal.aborted || serial !== physicalScoreSerial) return null;
      const cleanup = retirePhysicalScoreViews();
      if (cleanup.outcome !== 'complete') throw Object.assign(new Error('The previous score view has unresolved resource retirement.'), { retirement: cleanup });
      if (disposed || controller.signal.aborted || serial !== physicalScoreSerial) return null;
      const result = prepared.value; physicalScoreLease = prepared; adopted = true;
      physicalScoreQuery = query; physicalScore = result;
      view?.renderInspector?.();
      status(`Physical score: ${result.counts.glyphs} source glyphs in this bounded window; ${result.unknownRegions.length} uncertain regions.`);
      return result;
    } finally { if (!adopted) retireCausalRead(prepared); }
  };
  /** @param {{sourceSequence?: number, eventId?: string}} options */
  const inspectPhysicalScoreCause = async ({ sourceSequence, eventId } = {}) => {
    if (!physicalScoreQuery || !physicalScore?.glyphs.some(glyph => glyph.glyphId === eventId && glyph.source.sequence === sourceSequence))
      throw new Error('Choose a source glyph from the current score window.');
    physicalScoreAbort?.abort(); const controller = new AbortController(); physicalScoreAbort = controller;
    const serial = ++physicalScoreSerial, requestId = `workstation-score-parent-${serial}`;
    const prepared = await physicalScoreProjection.queryCausalParentOwned({ ...physicalScoreQuery, sourceSequence, eventId, requestId, signal: controller.signal });
    let adopted = false;
    try {
      if (disposed || controller.signal.aborted || serial !== physicalScoreSerial) return null;
      const cleanup = retirePhysicalScoreViews({ parentOnly: true });
      if (cleanup.outcome !== 'complete') throw Object.assign(new Error('The previous causal parent view has unresolved resource retirement.'), { retirement: cleanup });
      if (disposed || controller.signal.aborted || serial !== physicalScoreSerial) return null;
      const result = prepared.value; physicalScoreParentLease = prepared; adopted = true;
      physicalScoreParent = result; view?.renderInspector?.(); return result;
    } finally { if (!adopted) retireCausalRead(prepared); }
  };
  const stopCausalTake = async ({ reason = 'user-stop' } = {}) => {
    if (ownedCausalArm?.state().busy && reason !== 'user-stop') ownedCausalArm.cancel();
    if (causalTakeStop) return causalTakeStop;
    /** @type {(value: any) => void} */ let resolveStop = () => {};
    /** @type {(reason: any) => void} */ let rejectStop = () => {};
    const operation = new Promise((resolve, reject) => { resolveStop = resolve; rejectStop = reject; });
    causalTakeStop = operation;
    if (causalTakeStart && !ownedCausalArm) cancelCausalTakeArm();
    const run = async () => {
      if (causalTakeStart) { try { await causalTakeStart; } catch { if (!causalTake) return lastCausalTake; } }
      if (causalMarkerCheckpoint) await causalMarkerCheckpoint.catch(() => {});
      if (!causalTake) return lastCausalTake;
      const recorder = causalTake, sourceRuntime = runtime(), persistenceHold = holdBackgroundPersistence(); let ownedAudioClock = null;
      try {
        await persistenceHold.completion;
        if (causalTake !== recorder || runtime() !== sourceRuntime) throw new Error('The recorded source changed before final checkpoint capture.');
        const commands = ownedSourceCommands;
        if (commands?.recorder === recorder) {
          const receipt = commands.close(); await receipt.completion;
          if (receipt.outcome !== 'complete') { const world = runtime()?.world; recorder.markGap({ kind: 'owned-source-commands', firstTick: world?.tickIndex || 0, lastTick: world?.tickIndex || 0, generation: world?.generation || 0, reason: 'source-command-terminal-fence-unavailable' }); }
          else { ownedAudioClock = commands.state().audioClock; if (ownedSourceCommands === commands) ownedSourceCommands = null; physicalPlayback?.audioContinuation.setCommandCapture(false); }
        }
        let finalCheckpoint = null;
        try {
          const world = runtime()?.world;
          if (!world) throw new Error('The recorded world is no longer available.');
          sampleMacroPerformance({ tick: world.tickIndex, generation: world.generation });
          if (!recorder.status().captureStopped) finalCheckpoint = { world: captureCheckpoint(world), engine: physicalPlayback?.engine.snapshot() || null,
            timeline: physicalScoreClock.snapshot(), replay: { version: 2, bpm: transport.getState().bpm, scoreTimeline: true, playing: transport.getState().playing } };
        } catch (error) {
          const world = runtime()?.world, tick = Number.isSafeInteger(world?.tickIndex) && world.tickIndex >= 0 ? world.tickIndex : 0;
          const generation = Number.isSafeInteger(world?.generation) && world.generation >= 0 ? world.generation : 0;
          try { recorder.markGap({ kind: 'all', firstTick: tick, lastTick: tick, generation, reason: 'final-checkpoint-unavailable' }); }
          catch { /* The recorder still owns its pending durable prefix. */ }
          status('Causal take final checkpoint unavailable: ' + error.message);
        }
        const finalizing = recorder.stop({ boundaryState: { ...causalBoundary(), ...(ownedAudioClock ? { 'owned-audio-clock': ownedAudioClock } : {}) }, finalCheckpoint, reason });
        const [receipt] = await Promise.all([finalizing, linkedMasterId && masterCapture?.stopForTake(linkedMasterId, reason === 'user-stop' ? 'user-stop' : 'context-interrupted')]);
        const master = takeAudio(receipt.takeId) || (lastCausalTake?.takeId === receipt.takeId ? lastCausalTake.master : null);
        invalidateInspection(); lastCausalTake = Object.freeze({ ...receipt, sourceRange: recorder.status().coverage.sourceRange, master }); selectedCausalTakeId = receipt.takeId;
        physicalAuthoringAbort?.abort(); physicalScoreAbort?.abort(); physicalScoreSerial++; retirePhysicalScoreViews();
        if (!recorder.canReplaceDocument()) throw new Error('Causal take saving needs recovery. Retry saving, or explicitly discard the unsaved tail before replacing the world.');
        if (causalTake === recorder) { causalTake = null; linkedMasterId = null; }
        status(receipt.complete ? `Causal take ${receipt.takeId} saved.` : `Causal take ${receipt.takeId} saved as partial. Inspect its coverage before relying on it.`);
        return receipt;
      } finally { persistenceHold.release(); }
    };
    const finish = (success, value) => {
      if (causalTakeStop === operation) causalTakeStop = null;
      try { if (!disposed) view?.renderInspector?.(); } catch (error) { rejectStop(error); return; }
      if (success) resolveStop(value); else rejectStop(value);
    };
    void run().then(value => finish(true, value), error => finish(false, error));
    return operation;
  };
  const discardCausalTail = async () => {
    if (!causalTake?.status().captureStopped || causalTakeStop) throw new Error('Finish the current saving attempt before discarding its unsaved tail.');
    if (!window.confirm?.('Permanently discard the unsaved causal take tail? The saved prefix and exact omitted range will remain inspectable.')) return false;
    causalTake.discardPending({ reason: 'performer-discarded-undurable-tail' });
    return stopCausalTake({ reason: 'explicit-tail-discard' });
  };
  const publishCausalRecorder = (recorder, sourceWorld) => {
    causalTake = recorder; causalClockBlocked = false; sampledMacroPerformance = captureCausalPerformanceState(project.procgen.lanes, project.procgen.actorTimbreLocks); sampledMacroRevision = macroGestures.revision();
    lastCausalTransport = { playing: false, bpm: transport.getState().bpm, speedFactor: sourceWorld.timer.speedFactor };
    invalidateInspection(); causalTakeErrorReported = false;
  };
  const runOwnedCausalArm = ({ takeName = 'Untitled take', record = true } = {}) => {
    if (!ownedCausalArm || causalTakeStart || causalTake || causalTakeStop) throw new Error('Finish the current take operation before restoring retained sound.');
    const arm = ownedCausalArm, pending = arm.run({ record, takeName }); causalTakeStart = pending; view?.renderInspector?.();
    return pending.then(receipt => { status(record ? 'Causal take recording with its durable initial owned sound image.' : 'Retained owned sound restored; recording remains off.'); return receipt; }).finally(() => {
      causalTakeStart = null;
      if (['complete', 'discarded', 'failed'].includes(arm.state().phase) && !arm.state().retirementUnknown) { if (ownedCausalArm === arm) ownedCausalArm = null; ownedCausalPersistence?.release(); ownedCausalPersistence = null; }
      if (!disposed) view?.renderInspector?.();
    });
  };
  const discardOwnedCausalArm = async ({ restoreSemantic = true } = {}) => {
    const arm = ownedCausalArm; if (!arm) return false;
    await arm.discard({ restoreSemantic }); if (ownedCausalArm === arm) ownedCausalArm = null;
    ownedCausalPersistence?.release(); ownedCausalPersistence = null;
    if (!disposed) { status('Retained sound state discarded. The world remains paused; press Play to start fresh output.'); view?.renderInspector?.(); } return true;
  };
  const startOwnedCausalTake = async ({ takeName }) => {
    if (ownedCausalArm) return runOwnedCausalArm({ takeName });
    if (project.procgen.lanes.some(lane => lane.mode === 'pattern') || pendingHistory || physicalAuthoringAbort || currentOperation || state.recording || state.thru || masterCapture?.state().capture?.unresolvedOwnership || ['preparing', 'recording', 'stopping'].includes(masterCapture?.state().capture?.state) || macroGestures.diagnostics().active || soundTransactions.diagnostics().active)
      throw new Error('Finish document, capture, sound and macro operations and disarm MIDI thru before owned sound capture.');
    const [{ createOwnedCausalTakeArm }, { preparePhysicalSourceCommandCapture }] = await Promise.all([import('./OwnedCausalTakeArm.js'), import('./PhysicalSourceCommandCapture.js')]);
    if (disposed || causalTake || causalTakeStart || causalTakeStop || ownedCausalArm || worldBusy || !transport.getState().playing || !physicalPlayback?.audioContinuation.capabilities().ready) throw new Error('Owned take capture needs active internal playback with a complete prepared owned-source inventory, supported creative rack and no external output.');
    const sourceRuntime = runtime(), sourceWorld = sourceRuntime.world, sourceProject = project, sourceGeneration = documentGeneration,
      sourceBoundary = Object.freeze({ worldId: sourceWorld.worldId, tick: sourceWorld.tickIndex, generation: sourceWorld.generation });
    const hold = transport.holdForOwnedAudio();
    midiConnectSerial++; toolGate.cancel(); physicalFeedback?.disarm(); recoveryAbort?.abort();
    ownedCausalPersistence = holdBackgroundPersistence();
    const current = () => !disposed && runtime() === sourceRuntime && project === sourceProject && documentGeneration === sourceGeneration && sourceWorld.tickIndex === sourceBoundary.tick && sourceWorld.generation === sourceBoundary.generation;
    ownedCausalArm = createOwnedCausalTakeArm({ hold, sourceBoundary, isCurrent: current,
      captureSession: async ({ signal }) => { await ownedCausalPersistence.completion; return capturePhysicalHistory(sourceWorld, sourceProject, signal); },
      captureAudio: options => physicalPlayback.audioContinuation.captureImage({ ...options, semanticBoundary: { schema: 'lemmings-owned-take-physical-boundary/v1', ...sourceBoundary, sourceTimeMs: sourceWorld.simulationTimeMs, graphRevision: sourceProject.procgen.physicalGraph.revision, binding: 'initial-journal-checkpoint' } }),
      encodeAudio: options => physicalPlayback.audioContinuation.encode(options),
      prepareOwner: options => preparePhysicalAudioReplacement(options),
      createRecorder: ({ takeName: recordedName, session, image, transport: held, signal }) => {
        const takeId = createProcgenDocumentId(window.crypto).replace(/^doc:/, 'take:');
        const journal = causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs });
        return createCausalTakeRecorder({ journal, takeId, takeName: recordedName, documentId: documentId || 'unsaved:' + takeId,
          sourceVersions: causalRuntimeSourceVersions(sourceWorld, sourceProject.procgen.physicalGraph.revision, session.world.version), signal,
          captureProfile: { ...PHYSICAL_CAPTURE_PROFILE, id: 'physical-owned-audio-v1', stateKinds: [...PHYSICAL_CAPTURE_PROFILE.stateKinds, 'owned-audio', 'owned-source-commands'] },
          initialCheckpoint: { world: session.world, engine: session.physicalState, timeline: session.physicalTimeline, ownedAudio: image.checkpoint(), replay: { version: 2, bpm: held.bpm, scoreTimeline: true, playing: true } },
          mapping: sourceProject.procgen.physicalGraph, assetRefs: session.world.assets || [], boundaryState: { ...causalBoundary(), 'owned-audio': image.metadata() } });
      },
      prepareCommandCapture: async options => {
        physicalPlayback.audioContinuation.setCommandCapture(true);
        ownedSourceCommands = await preparePhysicalSourceCommandCapture({ ...options, getBoundary: () => ({ tick: sourceWorld.tickIndex, generation: sourceWorld.generation }),
          onGap: () => { causalClockBlocked = true; Promise.resolve().then(() => { if (causalTake === options.recorder && !disposed) transport.pause(); }); } }); return ownedSourceCommands;
      },
      publishRecorder: recorder => publishCausalRecorder(recorder, sourceWorld),
      retireRecorder: async recorder => {
        if (ownedSourceCommands?.recorder === recorder && ownedSourceCommands.state().retirement === 'complete') ownedSourceCommands = null;
        recorder.markGap({ kind: 'all', firstTick: sourceBoundary.tick, lastTick: sourceBoundary.tick, generation: sourceBoundary.generation, reason: 'owned-audio-activation-failed' });
        lastCausalTake = await recorder.stop({ boundaryState: causalBoundary(), reason: 'owned-audio-activation-failed' }); invalidateInspection(); selectedCausalTakeId = lastCausalTake.takeId;
        if (!recorder.canReplaceDocument()) { causalTake = recorder; throw new Error('Save or explicitly discard the undurable take tail before retrying owned sound restoration.'); }
        if (causalTake === recorder) causalTake = null;
      },
      recordActivation: ({ recorder, activation, clock, image }) => {
        if (!recorder) return true;
        const receipt = recorder.recordSinkOutcome({ schema: 'lemmings-owned-take-activation/v1', source: sourceBoundary, imageSha256: image.sha256,
          sourceAudioFrame: activation.sourceAudioFrame, audioFrame: activation.audioFrame, sampleRate: activation.sampleRate, graphRevision: activation.graphRevision,
          scope: activation.scope, qualification: activation.qualification, clock, acousticReceipt: false }, sourceBoundary);
        if (receipt.status !== 'accepted') throw new Error('The take did not admit its exact owned activation boundary.'); return true;
      },
      discardAudio: async ({ restoreSemantic, session }) => {
        const receipt = physicalPlayback?.stop(); await receipt?.completion; if (receipt?.outcome && receipt.outcome !== 'complete') throw Object.assign(new Error('Physical source stop remains unresolved.'), { retirement: receipt });
        if (restoreSemantic && current()) { const fresh = await preparePhysicalAudioReplacement({ semanticState: session?.physicalState || physicalPlayback.engine.snapshot(), isCurrent: current }); fresh.engine.rearm({ discardUnknownHeldState: true }); fresh.audioContinuation.activate(); await fresh.synchronizeLaneInstruments(project.procgen.lanes); }
      }, onState: () => { if (!disposed) view?.renderInspector?.(); } });
    return runOwnedCausalArm({ takeName });
  };
  const startCausalTake = async ({ takeName = 'Untitled take', ownedAudio = false, captureMaster = false } = {}) => {
    if (causalWorkbench?.state().busy || causalWorkbenchLoading) throw new Error('Finish the take comparison or physical loop before recording.');
    if (causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish the current causal take first.');
    if (simulationWorkbench?.state().active || simulationWorkbench?.state().busy || simulationWorkbench?.state().checkpointHeld) throw new Error('Close the isolated worker candidate/checkpoint before recording a live causal take.');
    if (worldBusy || !runtime()?.world || !physicalPlayback) throw new Error('Wait for the committed world before recording a causal take.');
    if (!['commitCausalTake', 'loadCausalTake', 'loadCausalChunk', 'loadCausalCheckpoint'].every(key => typeof storage[key] === 'function'))
      throw new Error('Causal take storage is unavailable in this browser.');
    if (typeof captureMaster !== 'boolean' || captureMaster && ownedAudio) throw new Error('Choose either live master or held sound capture.');
    if (ownedAudio) return startOwnedCausalTake({ takeName });
    if (ownedCausalArm) throw new Error('Restore or discard retained owned sound before starting another take.');
    const wasPlaying = transport.getState().playing;
    beforeRestart(); causalTakeArmCanceled = false;
    const sourceRuntime = runtime(), resumeStopGeneration = transportStopGeneration, persistenceHold = holdBackgroundPersistence();
    const operation = (async () => {
      await persistenceHold.completion;
      if (disposed || causalTakeArmCanceled || runtime() !== sourceRuntime) throw new Error('The causal take source changed before capture.');
      view?.renderInspector?.();
      const replayPlaying = wasPlaying && resumeStopGeneration === transportStopGeneration, sourceBpm = transport.getState().bpm;
      const capturedWorld = captureCheckpoint(sourceRuntime.world);
      const physical = physicalPlayback.engine.snapshot(), timeline = physicalScoreClock.snapshot();
      const takeId = createProcgenDocumentId(window.crypto).replace(/^doc:/, 'take:');
      const sourceVersions = causalRuntimeSourceVersions(sourceRuntime.world, project.procgen.physicalGraph.revision, capturedWorld.version);
      const journal = causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs });
      if (captureMaster) {
        const master = ensureMasterCapture();
        linkedMasterId = takeId;
        await master.startForTake(takeId);
        if (disposed || causalTakeArmCanceled || runtime() !== sourceRuntime) throw new Error('The linked take was canceled during preparation.');
      }
      const recorder = await createCausalTakeRecorder({ journal, takeId, takeName, documentId: documentId || `unsaved:${takeId}`,
        sourceVersions, initialCheckpoint: { world: capturedWorld, engine: physical, timeline,
          replay: { version: 2, bpm: sourceBpm, scoreTimeline: true, playing: replayPlaying } },
        mapping: project.procgen.physicalGraph, assetRefs: capturedWorld.assets || [], boundaryState: causalBoundary() });
      if (disposed || causalTakeArmCanceled || runtime() !== sourceRuntime || captureMaster && takeAudio(takeId)?.state !== 'recording') {
        await recorder.stop({ boundaryState: causalBoundary(), reason: 'source-replaced-during-arm' });
        throw new Error(causalTakeArmCanceled ? 'Causal take arming was canceled.' : 'The world or live master changed while the causal take was arming.');
      }
      causalTake = recorder; causalClockBlocked = false; sampledMacroPerformance = captureCausalPerformanceState(project.procgen.lanes, project.procgen.actorTimbreLocks); sampledMacroRevision = macroGestures.revision();
      lastCausalTransport = { playing: replayPlaying, bpm: sourceBpm, speedFactor: sourceRuntime.world.timer.speedFactor };
      if (!wasPlaying || resumeStopGeneration !== transportStopGeneration) recordAcceptedCausalTransport(transport.getState());
      invalidateInspection(); causalTakeErrorReported = false;
      status(`Causal take ${takeId} recording committed world facts and musical intents.`);
      return recorder.status();
    })();
    causalTakeStart = operation;
    try { return await operation; }
    finally {
      if (!causalTake && linkedMasterId) {
        await masterCapture?.stopForTake(linkedMasterId, 'context-interrupted');
        linkedMasterId = null;
      }
      if (causalTakeStart === operation) causalTakeStart = null;
      persistenceHold.release();
      if (wasPlaying && !disposed && !causalTakeArmCanceled && runtime() === sourceRuntime && resumeStopGeneration === transportStopGeneration) play();
      if (!disposed) view?.renderInspector?.();
    }
  };
  const cancelCausalTakeArm = () => {
    if (ownedCausalArm?.cancel()) { status('Canceling owned source preparation; captured sound remains retained for recovery.'); return true; }
    if (!causalTakeStart) return false;
    causalTakeArmCanceled = true; if (linkedMasterId) void masterCapture?.stopForTake(linkedMasterId, 'context-interrupted'); status('Canceling causal take preparation after storage responds.');
    return true;
  };
  const markCausalTake = async (label, { checkpoint = false } = {}) => {
    if (!causalTake || causalTakeStop) throw new Error('Arm a causal take before adding a marker.');
    if (typeof checkpoint !== 'boolean' || checkpoint && causalMarkerCheckpoint) throw new Error('Wait for the active component checkpoint before requesting another.');
    const recorder = causalTake, world = runtime()?.world, cursor = recorder.status().sourceBoundary;
    if (!Number.isSafeInteger(cursor?.tick) || !Number.isSafeInteger(cursor?.generation)) throw new Error('Record a committed physical batch before marking its boundary.');
    let workspace = null, pending = null;
    try {
      let value = null;
      if (checkpoint) {
        if (!world || worldBusy || world.tickIndex !== cursor.tick || world.generation !== cursor.generation || !physicalPlayback) throw new Error('A component checkpoint needs the current committed physical boundary.');
        workspace = createOwnedResourceReservation({ budget: resourceBudget, owner: 'causal-marker-checkpoint', kind: 'component-snapshot-workspace-estimate', bytes: 64 * 1048576 });
        recordAcceptedCausalTransport(transport.getState()); sampleMacroPerformance(cursor);
        value = { world: captureCheckpoint(world), engine: physicalPlayback.engine.snapshot(), timeline: physicalScoreClock.snapshot(),
          replay: { version: 2, bpm: transport.getState().bpm, scoreTimeline: true, playing: transport.getState().playing } };
      }
      const receipt = recorder.mark({ label: String(label || 'Marker').slice(0, 120), boundary: 'last-committed-physical-tick' }, { tick: cursor.tick, generation: cursor.generation });
      if (receipt.status !== 'accepted') throw new Error(`The causal marker was not admitted: ${receipt.reason}.`);
      let component = null;
      if (checkpoint) { pending = recorder.checkpoint({ value, tick: cursor.tick, generation: cursor.generation }); causalMarkerCheckpoint = pending; component = await pending; }
      if (!disposed && causalTake === recorder) status(`Marker added at committed physical tick ${cursor.tick}${component ? ' with a durable component checkpoint' : ''}.`);
      return component ? Object.freeze({ ...receipt, checkpoint: component }) : receipt;
    } finally { if (causalMarkerCheckpoint === pending) causalMarkerCheckpoint = null; workspace?.release(); }
  };
  const inspectLastCausalTake = async () => {
    invalidateInspection();
    const controller = new AbortController(); inspectionAbort = controller;
    const request = causalInspectionRevision, ownerGeneration = documentGeneration;
    const takeId = selectedCausalTakeId || lastCausalTake?.takeId;
    if (!takeId) { inspectionAbort = null; throw new Error('Select a causal take before inspecting it.'); }
    const journal = causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs });
    const current = () => !disposed && request === causalInspectionRevision && documentGeneration === ownerGeneration && takeId === (selectedCausalTakeId || lastCausalTake?.takeId);
    let verification, manifest, operations;
    const superseded = Object.freeze({ status: 'superseded', takeId });
    try {
      verification = await journal.verify(takeId, { signal: controller.signal });
      if (!current()) return superseded;
      manifest = await journal.openTake(takeId, { signal: controller.signal });
      if (!current()) return superseded;
      if (manifest.revision !== verification.revision || manifest.durableSequence !== verification.verifiedThroughSequence ||
          manifest.canonicalHash !== verification.canonicalHash)
        throw new Error('The selected take changed during verification. Inspect its current revision again.');
      const { describeHistoryOperations } = await import('./CausalHistoryPage.js');
      if (!current()) return superseded;
      operations = describeHistoryOperations(manifest, project.procgen.physicalGraph);
    } catch (error) {
      if (!current()) return superseded;
      throw error;
    } finally {
      if (inspectionAbort === controller) inspectionAbort = null;
    }
    lastCausalInspection = Object.freeze({ takeId, operations, takeName: manifest.takeName, revision: manifest.revision,
      hash: manifest.canonicalHash, assets: manifest.assetRefs?.length || 0, complete: manifest.complete, status: verification.status, durableSequence: manifest.durableSequence,
      firstTick: manifest.coverage?.sourceRange?.firstTick ?? null,
      lastTick: manifest.coverage?.sourceRange?.lastTick ?? null,
      gaps: manifest.coverage?.gaps?.length ?? 0,
      gapSummary: Object.freeze((manifest.coverage?.gaps || []).slice(0, 8).map(gap => Object.freeze({
        kind: gap.kind || 'unavailable', firstTick: gap.firstTick ?? '?', lastTick: gap.lastTick ?? '?', reason: gap.reason || 'coverage unknown' }))),
      paused: manifest.inspection.paused });
    view?.renderInspector?.();
    status(`Verified ${manifest.takeName}: ${verification.status}, ${manifest.durableSequence} durable records.`);
    return lastCausalInspection;
  };
  const settingsFor = (source = project, patch = {}) => ({ ...acceptedWorldSettings, ...patch, workstation: true,
    speed: transport.getState().gameSpeed, laneCount: source.procgen.lanes.length, seed: source.procgen.seed,
    laneAssignments: source.procgen.lanes.map(lane => lane.worldThemeId) });
  const prepareSettings = () => { Object.assign(legacy.settings, settingsFor(project, pendingWorldSettings || {})); return legacy.settings; };
  const acceptWorldSettings = settings => {
    acceptedWorldSettings = { ...settings, laneAssignments: [...(settings.laneAssignments || [])] };
    state.hazardSpacing = acceptedWorldSettings.hazardSpacing;
  };
  const attachRouter = next => {
    if (next === attachedPreviewRouter) return;
    const binding = next ? next.bindWorkstationAdapter({ onEvent: () => true, getAutomationSpanState: (id, lane) => engine.getAutomationSpanState?.(id, lane) }) : null;
    previewRouterBinding?.release(); attachedPreviewRouter = next; previewRouterBinding = binding;
    next?.resetClock?.({ preserveGamePhrases: true });
  };
  /** @param {{session?: import('./ProcgenBoundaryContracts.js').SessionBindingSource, historyRestore?: boolean, autoplay?: boolean}} options */
  const bindRuntime = ({ session, historyRestore = false, autoplay = !startupCommitted } = {}) => {
    if (disposed) return null;
    let sessionIdentity = null;
    if (session) { sessionIdentity = sessionIdentities.get(session); if (!sessionIdentity) { sessionIdentity = Object.freeze({}); sessionIdentities.set(session, sessionIdentity); } }
    const next = runtime(); if (!next || (next === boundRuntime && sessionIdentity === boundSession)) return next;
    if (causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish the causal take before replacing its world.');
    const boundProject = session ? sealMidiProjectSnapshot(isCanonicalMidiProject(session.project) ? session.project : markCanonicalMidiProject(createProcgenWorkstationProject(sanitizeMidiProject(session.project)))) : project;
    if (session && sessionAdoptions.get(sessionIdentity) !== next) {
      project = boundProject; documentGeneration++; invalidateInspection(); physicalScoreAbort?.abort(); physicalScoreSerial++; retirePhysicalScoreViews(); projectRevision++; editRevision++;
      Object.assign(legacy.settings, session.settings, { workstation: true }); acceptWorldSettings(legacy.settings); lastLegacySpeed = legacy.settings.speed;
      Object.assign(state, session.ui || {}, { hazardSpacing: acceptedWorldSettings.hazardSpacing, recording: false, thru: false, inputId: null, clockOutputId: null });
      if (!procgenLane(project.procgen.lanes, state.laneId)) state.laneId = project.procgen.lanes[0].id;
      state.slot = Math.max(0, Math.min(3, state.slot || 0)); state.step = Math.max(0, Math.min((selected().patterns?.[state.slot]?.length || 1) - 1, state.step || 0));
      lastCausalBranchPublication = session.executionIdentity?.physicalBranch || null; lastWorkerPublication = session.executionIdentity?.workerContinuation || null;
      savedName = session.name; lastHistoryGroup = null; sessionAdoptions.set(sessionIdentity, next);
      if (!historyRestore) { documentId = null; documentRevision = 0; savedRevision = -1; lastSavedAt = null; undo.length = 0; redo.length = 0; }
    }
    const errors = [];
    const attempt = action => { try { action(); } catch (error) { errors.push(error); } };
    const oldRouter = unhookRouter, oldWorld = unhookWorld;
    unhookRouter = unhookWorld = null;
    boundRuntime = null; boundSession = null;
    attempt(() => oldRouter?.());
    attempt(() => oldWorld?.());
    attempt(() => physicalPlayback?.dispose());
    physicalPlayback = null;
    if (session) {
      attempt(clearDocumentRoutes);
      if (!historyRestore || legacy.local.getState().selectedBackend === 'midi') attempt(() => legacy.local.stop?.());
    }
    attempt(() => {
      if (legacy.local.setPerformanceDocumentIdentity) legacy.local.setPerformanceDocumentIdentity('workstation:' + documentGeneration);
      else legacy.local.audio?.setPerformanceDocumentIdentity?.('workstation:' + documentGeneration);
    });
    attempt(() => ports.setPerformanceDocumentIdentity?.('workstation:' + documentGeneration));
    if (!session) { lastCausalBranchPublication = null; lastWorkerPublication = null; }
    if (session) { setLegacyProject(project); if (!historyRestore) physicalHistory.clear(); trimHistory(); }
    recoveryAbort?.abort(); soundTransactions.cancel('The physical playback owner changed.');
    laneDisplayWorldEpoch++; boundRuntime = next; boundSession = sessionIdentity;
    let bindingSession = !!session;
    const playbackProject = () => bindingSession ? boundProject : project;
    try {
      next.world?.configurePhysicalAuthoring?.(boundProject.procgen.physicalGraph, boundProject.procgen.fragmentInstances || []);
      if (next.world?.prepareInterventions) prepareProjectJunctions(next.world, boundProject.procgen.junctions || []).commit();
      laneObserver = createProcgenLaneObserver(next.world);
      const bus = next.world?.soundEvents?.onEvent;
      const physicalBus = next.world?.soundEvents?.onBatch;
      physicalScoreClock = createProcgenPhysicalScoreClock(); physicalClockError = false;
      if (session?.physicalTimeline) physicalScoreClock.restore(session.physicalTimeline);
      const physicalDocumentEpoch = documentGeneration;
      const onPhysicalReceipt = receipt => {
        if (physicalDocumentEpoch !== documentGeneration || runtime()?.world !== next.world) return;
        physicalLessonView?.observeReceipt(receipt, physicalDocumentEpoch);
        if (causalTake && physicalReceiptBoundary && receipt.stage === 'effect-performance-capture') causalTake.markGap({ kind: 'effect-performance', firstTick: physicalReceiptBoundary.tick, lastTick: physicalReceiptBoundary.tick, generation: physicalReceiptBoundary.generation, reason: 'effect-performance-not-admitted' });
        if (physicalReceiptBuffer) physicalReceiptBuffer.push(receipt);
        else if (causalTake && physicalReceiptBoundary) { const recorded = causalTake.recordSinkOutcome(receipt, physicalReceiptBoundary); if (receipt.schema === 'lemmings-effect-performance/v1' && recorded.status !== 'accepted') causalTake.markGap({ kind: 'effect-performance', firstTick: physicalReceiptBoundary.tick, lastTick: physicalReceiptBoundary.tick, generation: physicalReceiptBoundary.generation, reason: 'effect-performance-not-admitted' }); }
        if (!physicalReceiptBuffer) { try { if (laneDisplayEvidence.receipt(laneDisplaySource(next.world), receipt)) view?.refreshLaneDisplays?.(); } catch {} }
      };
      const createPhysicalOwner = ({ staging = false } = {}) => {
        const physicalMidi = createCausalMidiSink({ ports, now, delayMs: presentationDelayMs, getLanes: () => effectiveSoundLanes(playbackProject().procgen.lanes),
          isEnabled: () => { const output = legacy.local.getState(); return output.selectedBackend === 'midi' && output.enabled; }, onReceipt: onPhysicalReceipt });
        let nextPlayback;
        const fresh = nextPlayback = createProcgenPhysicalPlayback({ presentationDelayMs, continuationStaging: staging, initialMorphMechanism: boundProject.procgen.sceneOrigin?.recipe.initialMorphMechanism || null, initialCavityBody: boundProject.procgen.sceneOrigin?.recipe.initialCavityBody || null, initialPreparedSurface: boundProject.procgen.sceneOrigin?.recipe.initialPreparedSurface || null, initialSympatheticBody: boundProject.procgen.sceneOrigin?.recipe.initialSympatheticBody || null, documentEpoch: 'procgen-document-' + documentGeneration + ':audio-' + (++physicalAudioIncarnation), isEffectCaptureEnabled: () => !!causalTake, world: next.world, audio: legacy.local.audio, getInstrumentCatalog, renderer: next.lanes?.renderer, resourceBudget,
          additionalOutputs: [physicalMidi, nativeMidiRoutes.output({ now, getLanes: () => effectiveSoundLanes(playbackProject().procgen.lanes), onReceipt: onPhysicalReceipt }),
            nativeMidiRoutes.output({ mode: 'auxiliary', now, getLanes: () => effectiveSoundLanes(playbackProject().procgen.lanes), onReceipt: onPhysicalReceipt })],
          onIntentProvenance: value => {
            if (!physicalProvenanceBuffer || physicalDocumentEpoch !== documentGeneration || runtime()?.world !== next.world) return;
            if (value.kind === 'omitted') { physicalProvenanceDropped += value.count; return; }
            if (physicalProvenanceBuffer.length < 512) physicalProvenanceBuffer.push(value); else physicalProvenanceDropped++;
          },
          getScoreContext: () => ({ meter: playbackProject().transport?.timeSignature || null }), getGraph: () => next.world.physicalAuthoring?.graph || playbackProject().procgen.physicalGraph, getLanes: () => effectiveSoundLanes(playbackProject().procgen.lanes), getActorTimbreLocks: () => playbackProject().procgen.actorTimbreLocks || EMPTY_ACTOR_TIMBRE_LOCKS, isPlaybackEnabled: localEnabled, scoreTimeline: physicalScoreClock, now,
          onInstrumentState: event => { if (!disposed && nextPlayback && physicalPlayback === nextPlayback && runtime() === next && (event.state === 'unavailable' || event.state === 'retirement-unknown')) status('Lane ' + event.laneId + ' instrument: ' + event.code); },
          onReceipt: onPhysicalReceipt });
        if (!staging) void nextPlayback.synchronizeLaneInstruments(boundProject.procgen.lanes).catch(error => { if (!disposed && physicalPlayback === nextPlayback && runtime() === next) status('Saved lane instruments: ' + error.message); });
        return fresh;
      };
      physicalPlayback = createPhysicalOwner();
      preparePhysicalAudioReplacement = async ({ semanticState = null, signal = null, isCurrent = () => true } = {}) => {
        const previous = physicalPlayback, fresh = createPhysicalOwner({ staging: true }); let published = false;
        try {
          signal?.throwIfAborted(); if (!isCurrent() || runtime() !== next || physicalPlayback !== previous) throw new Error('The physical audio source changed before staging.');
          if (!await fresh.ready() || !await fresh.audioContinuation.enable()) throw new Error('The fresh physical audio session could not prepare its exact context.');
          signal?.throwIfAborted(); if (!isCurrent() || runtime() !== next || physicalPlayback !== previous) throw new Error('The physical audio source changed during staging.');
          fresh.engine.restore(semanticState); physicalPlayback = fresh; published = true;
          const receipt = previous?.dispose(); await receipt?.completion;
          if (receipt?.outcome && receipt.outcome !== 'complete') throw Object.assign(new Error('The captured outgoing physical audio owner retains unresolved ownership.'), { retirement: receipt });
          return fresh;
        } catch (error) { if (!published) { const receipt = fresh.dispose(); await receipt.completion; if (receipt.outcome !== 'complete') error.retirement = receipt; } else error.preparedPhysicalOwner = fresh; throw error; }
      };
      if (session?.physicalState) physicalPlayback.engine.restore(session.physicalState);
      if (typeof next.world.step === 'function') physicalFeedback = createPhysicalFeedbackController({ world: next.world, resourceBudget, getGraph: () => project.procgen.physicalGraph, recordInput: (input, boundary) => causalTake ? causalTake.recordInput(input, boundary) : { status: 'accepted' }, onStatus: status, onFailure: () => { transport.pause(); physicalPlayback?.stop(); } });
      if (historyRestore && session?.executionIdentity?.simulationExecutionPolicy?.physicalFeedbackMode === 'preserve-live') physicalFeedback?.resumeContinuation();
      const onGameEvent = event => { if (!disposed && boundRuntime === next && runtime() === next && transport.getState().playing) engine.onGameEvent(event, now()); };
      const markPhysicalGap = (batch, reason) => {
        if (!causalTake) return;
        const tick = Number.isSafeInteger(batch?.tick) && batch.tick >= 0 ? batch.tick : 0;
        const generation = Number.isSafeInteger(batch?.generation) && batch.generation >= 0 ? batch.generation : 0;
        try { causalTake.markGap({ kind: 'physical-facts', firstTick: tick, lastTick: tick, generation, reason }); }
        catch (error) { status('Causal take coverage gap could not be written: ' + error.message); }
      };
      const onPhysicalBatch = batch => {
        if (disposed || boundRuntime !== next || runtime() !== next) return;
        nativeGestures?.observe(batch);
        const applied = Array.isArray(batch?.facts) ? batch.facts.findLast(fact => fact.kind === 'CommandApplied' && fact.terrain?.authoring) : null;
        if (applied) {
          const authored = next.world.physicalAuthoring;
          if (authored.lastApplied?.transactionId === applied.transactionId) {
            const previous = project;
            if (pendingPhysicalAuthoring?.commandId === applied.commandId) { pendingPhysicalAuthoring.capsule.promote(previous); pendingPhysicalAuthoring.promoted = true; }
            project = sealMidiProjectSnapshot(markCanonicalMidiProject({ ...project, procgen: { ...project.procgen, revision: project.procgen.revision + 1, physicalGraph: authored.graph, fragmentInstances: authored.instances, junctions: next.world.physicalJunctions.definitions } }));
            if (!queuedStudyHistory.get(next.world)?.delete(applied.commandId)) { undo.push(previous); redo.length = 0; lastHistoryGroup = null; trimHistory(); } projectRevision++; editRevision++; storageStatus(); view?.render(); persist();
          }
        }
        physicalJunctionView?.refresh(); physicalAuthoringView?.refresh();
        let position;
        try {
          position = physicalScoreClock.observe(batch, transport.getState());
        } catch (error) {
          markPhysicalGap(batch, 'clock-observation-failed');
          if (!physicalClockError) status('Physical score clock: ' + error.message);
          physicalClockError = true; return;
        }
        try {
          physicalReceiptBoundary = { tick: batch.tick, generation: batch.generation }; sampleMacroPerformance(physicalReceiptBoundary);
          physicalReceiptBuffer = []; physicalProvenanceBuffer = []; physicalProvenanceDropped = 0;
          const intents = physicalPlayback?.processBatch(batch, { bpm: transport.getState().bpm,
            playing: transport.getState().playing, position });
          try { director?.observe(batch, intents); } catch { /* Presentation cannot interrupt the recorded batch. */ }
          try { laneDisplayEvidence.observe({ sourceKey: laneDisplaySource(next.world, batch.generation), batch, intents: intents || [], receipts: physicalReceiptBuffer, provenances: physicalProvenanceBuffer, provenanceDropped: physicalProvenanceDropped, lanes: playbackProject().procgen.lanes }); view?.refreshLaneDisplays?.(); } catch {}
          if (causalTake) {
            const receipt = causalTake.recordCommittedBatch({ batch, intents: intents || [], deliveryOutcomes: physicalReceiptBuffer, bodyCommands: physicalPlayback?.engine.bodyPreparations()?.batchId === batch.batchId ? physicalPlayback.engine.bodyPreparations().commands : [], probability: physicalPlayback?.engine.probabilityAnalysis()?.batchId === batch.batchId ? physicalPlayback.engine.probabilityAnalysis() : null });
            if (receipt.status === 'rejected') { physicalFeedback?.disarm(); markPhysicalGap(batch, 'capture-admission-rejected'); }
            if (receipt.status === 'rejected' && !causalTakeErrorReported) {
              status(`Causal take became partial: ${receipt.reason}. Stop and inspect it.`); causalTakeErrorReported = true;
            }
          }
          if (physicalLessonView?.isObserving()) physicalLessonView.observe({ batch, intents: intents || [], receipts: physicalReceiptBuffer || [], context: { ...lessonContext(), assists: next.world.assists, junctionDefinitions: next.world.physicalJunctions.definitions, junctionStates: next.world.physicalJunctions.definitions.map(value => next.world.queryJunction(value.id, { includeDefinition: false }).actual).filter(Boolean), documentEpoch: physicalDocumentEpoch, activeActors: next.world.activeCount, graph: next.world.physicalAuthoring?.graph || project.procgen.physicalGraph, releaseGesture: next.world.population?.releaseGesture, soundIdentity: effectiveSoundLanes(playbackProject().procgen.lanes).map(lane => lane.instrumentRef?.definitionHash || lane.instrumentPatchId).join('|') } });
          physicalFeedback?.observe(batch, physicalPlayback?.engine.physicalAnalysis());
          try { worldInspector?.observe(batch, physicalPlayback?.engine.physicalAnalysis()); } catch { /* Inspection never changes the source batch. */ }
        }
        catch (error) {
          markPhysicalGap(batch, 'capture-exception');
          if (!causalTakeErrorReported) status('Physical performance capture: ' + error.message);
          causalTakeErrorReported = true;
        }
        finally { physicalReceiptBuffer = null; physicalProvenanceBuffer = null; }
      };
      const display = next.lanes?.renderer;
      let unsubscribeDisplay = null;
      unhookWorld = () => {
        bus?.off?.(onGameEvent); physicalBus?.off?.(onPhysicalBatch);
        unsubscribeDisplay?.();
        physicalFeedback?.dispose(); physicalFeedback = null;
        director?.dispose(); director = null;
        worldInspector?.dispose(); worldInspector = null;
        physicalPlayback?.dispose(); physicalPlayback = null;
      };
      bus?.on?.(onGameEvent); physicalBus?.on?.(onPhysicalBatch);
      unsubscribeDisplay = display?.subscribeDisplayState?.(receipt => { if (!disposed && boundRuntime === next) view?.displayState?.(receipt); });
      next.lanes?.setClockDriven?.(true);
      const unsubscribeRouter = next.view?.subscribeMidiPreviewRouter?.(value => {
        if (disposed || boundRuntime !== next) return;
        attachRouter(value); syncPorts();
      });
      unhookRouter = () => {
        try { unsubscribeRouter?.(); }
        finally { previewRouterBinding?.release(); previewRouterBinding = null; attachedPreviewRouter = null; }
      };
      attachRouter(next.view?.midiPreviewRouter);
      if (session) {
        ports.configure({ recording: false, thru: false, schedulerConfig: projectToMidiConfig(project) });
        cancelInputEdits('project loaded');
        if (!historyRestore) { documentId = null; documentRevision = 0; savedRevision = -1; lastSavedAt = null; }
        const suppressed = suppressPersistence; suppressPersistence = true;
        try {
          getPointerGestureArbiter(document).revalidate(); engine.cancelPendingAdmissions(); macroGestures.reconcile(); soundTransactions.reconcile();
          transport.restore(session.project?.procgen?.sceneOrigin ? { ...session.transport, playing: false } : session.transport); engine.restore(session.patterns); pendingResume = true;
          if (session.camera) renderer()?.camera?.applyState?.(session.camera);
        } finally { suppressPersistence = suppressed; }
        storageStatus(); refreshSceneCue(); view?.recording?.(false, recordingViewState(ports.getState())); status(historyRestore ? 'Physical history restored at its checkpoint, paused.' : 'Project loaded paused. Press Play to resume.');
      }
      bindingSession = false; prepareSettings(); legacy.setPaused(!transport.getState().playing); lastPlaying = transport.getState().playing;
      const timer = next.world?.timer; if (timer) timer.speedFactor = transport.getState().effectiveSpeed;
      syncPorts(); if (display) view?.displayState?.(display.getDisplayState?.()); view?.render(); view?.transport(transport.getState());
      if (display && next.world) {
        director = createWorkstationDirector({ world: next.world, renderer: display, blocked: observerBlock,
          reveal: index => view?.revealLane?.(project.procgen.lanes[index]?.id, { automatic: true }),
          onStatus: message => worldInspector?.cameraStatus?.(message) });
        display.directorManual = detail => director?.manual(detail);
      }
      worldInspector = createProcgenWorldInspector({ renderer: display, document, window, onCamera: mode => handlers.cameraCommand(mode),
        paused: () => !disposed && !worldBusy && !transport.getState().playing && !causalTake && !causalTakeStart && !causalTakeStop,
        applyGates: draft => applyPausedPhysicalCommand((world, source, id) => preparePickupEdit(world, draft, id).command),
        parent: document.querySelector?.('.studio-inspector'), getLaneInfo: lane => project.procgen.lanes[lane] || null,
        onRevealLane: lane => { director?.manual('Manual · reveal'); view?.revealLane?.(project.procgen.lanes[lane]?.id); }, onSelection: () => view?.renderInspector?.() });
      if (errors.length) {
        boundSession = null;
        if (!session) boundRuntime = null;
        throw errors.length === 1 ? errors[0] : new AggregateError(errors, 'The new document is paused after output or listener handoff errors.');
      }
      if (legacy.local.getState().status === 'suspended') Promise.resolve(legacy.local.resumeGame?.()).catch(error => status(error?.message || 'Reconnect the audio output.'));
      if (autoplay && !session && !pendingResume && !project.procgen.sceneOrigin && (startupCommitted || !coldHistoryReturn)) play();
      if (!startupCommitted && coldHistoryReturn) status('Page restored paused. Press Play to resume.');
      if (!startupCommitted && startupPlan.mode === 'document') {
        documentId = startupPlan.sourceIdentity.id; documentRevision = startupPlan.sourceIdentity.revision;
        savedRevision = editRevision; lastSavedAt = session?.savedAt || null;
      }
      startupCommitted = true; startupFailure = null;
      persist(); return next;
    } finally { bindingSession = false; }
  };
  const snapshotSession = (name, { recovery = false } = {}) => {
    if (worldBusy) throw new Error('Wait for the world change to finish before saving.');
    syncWorldSeed();
    const journal = recovery && getProcgenRecoveryJournal(runtime().world);
    return createProcgenSession({ name, project: recovery ? project : clone(project), settings: clone(settingsFor()),
      executionIdentity: continuationExecutionIdentity(),
      world: journal ? journal.checkpoint() : captureCheckpoint(runtime().world), recoveryJournal: journal ? journal.snapshot() : null,
      transport: transport.snapshot(), patterns: engine.snapshot(), physicalTimeline: physicalScoreClock.snapshot(),
      physicalState: physicalPlayback?.engine.snapshot() || null,
      camera: renderer()?.camera?.getState?.(), ui: { ...state, hazardSpacing: acceptedWorldSettings.hazardSpacing, recording: false, thru: false, lastMidi: '' } });
  };
  let timbreTuningBench = null, timbreTuningBenchLoading = null;
  const timbreTuningSource = () => {
    const lane = selected(), world = runtime()?.world, audio = legacy.local.audio, native = nativeMidiRoutes.state(), local = legacy.local.getState(), sampleRate = audio.getAudioContext?.()?.sampleRate || null;
    return { lane, sampleRate, worldId: world?.worldId, worldGeneration: world?.generation, graphRevision: project.procgen.physicalGraph.revision,
      available: !disposed && !worldBusy && !pendingHistory && !physicalAuthoringAbort && !causalTake && !causalTakeStart && !causalTakeStop && !macroGestures.diagnostics().active && !soundTransactions.diagnostics().active && !!physicalPlayback && !!world && !world.interventionState.pending.length && lane?.mode !== 'pattern',
      identity: JSON.stringify([documentGeneration, lane?.id, lane?.revision, lane?.instrumentRef?.definitionHash, lane?.timbreTuningSet?.revision, project.procgen.physicalGraph.revision, world?.generation, world?.interventionState.sequence, world?.interventionState.pending.length, !!causalTake, !!causalTakeStart, !!causalTakeStop, ports.getRouteRevision(), native.revision, local.selectedBackend, sampleRate]),
      external: { backend: local.selectedBackend, outputId: lane?.outputId || null, nativeRoutes: native.routes.filter(route => route.active && route.laneIds.includes(lane?.id)).map(route => ({ outputId: route.outputId, protocol: route.protocol })) },
      field: project.procgen.physicalGraph.harmonicFields?.find(field => field.id === lane?.timbreTuningFieldId) || null };
  };
  const getTimbreTuningBench = async () => {
    if (timbreTuningBench) return timbreTuningBench;
    if (!timbreTuningBenchLoading) timbreTuningBenchLoading = import('./TimbreTuningBenchSession.js').then(({ createTimbreTuningBenchSession }) => {
      if (disposed) throw new Error('The workstation closed before opening its spectrum/tuning bench.');
      return timbreTuningBench = createTimbreTuningBenchSession({ jobs: backgroundJobs, resourceBudget, getSource: timbreTuningSource,
        prepareRenderer: (laneId, reference, options) => physicalPlayback.prepareLaneInstrument(laneId, reference, options),
        reviewExternal: (source, policy) => {
          if (!source.available || !source.sampleRate) return { status: 'rejected', reason: 'Finish active world/take/gesture work and enable local audio before preparing this physical voice.' };
          if (!['local-only', 'named-device-approximation'].includes(policy)) throw new Error('Choose a named output capability review.');
          const external = source.external.backend === 'midi' || source.external.nativeRoutes.length > 0;
          if (external && policy !== 'named-device-approximation') return { status: 'rejected', reason: 'An external route is active. Explicitly review the device-defined pitch/program approximation or select local-only output.' };
          return { status: 'reviewed', policy, routeIdentity: source.external, local: 'exact-prepared-spectrum-and-float-cents-tuning', external: external ? 'device-defined-timbre-and-owned-route-pitch-policy;no-local-spectrum-or-exact-tuning-claim' : 'no-active-external-renderer' };
        },
        publishPair: (source, compiled) => {
          if (!timbreTuningSource().available || timbreTuningSource().identity !== source.identity) throw new Error('The selected voice changed before atomic pair publication.');
          const world = runtime().world, laneIndex = project.procgen.lanes.findIndex(lane => lane.id === source.lane.id), old = source.field, id = old?.id || 'timbre-field-' + laneIndex,
            field = { ...(old || { id, priority: 10000, geometry: { kind: 'band', bounds: { x1: world.leftEdgeX, x2: Math.min(world.width, 1e9), y1: laneIndex * world.laneHeight, y2: (laneIndex + 1) * world.laneHeight } }, boundary: 'step', width: 0, coordinateMap: { mode: 'nearest' }, laneScope: [laneIndex] }),
              revision: (old?.revision || 0) + 1, heldPolicy: 'retain-onset', deletionPolicy: 'retain', tuning: compiled.physicalTuning };
          if (project.procgen.physicalGraph.harmonicFields?.some(other => other.id !== id && (other.laneScope == null || other.laneScope.includes(laneIndex)) && other.priority >= field.priority && !other.bypass)) throw new Error('Another equally prioritized field owns this lane. Review its scope before replacing the paired tuning.');
          return dispatch({ type: 'procgen/timbreTuning', laneId: source.lane.id, set: compiled.set, reference: compiled.reference, fieldId: id, field });
        }, onChange: () => view?.renderInspector?.() });
    }).finally(() => { timbreTuningBenchLoading = null; });
    return timbreTuningBenchLoading;
  };
  let physicalMusicStudyWorkbench = null, physicalAudition = null, feedbackSourceReference = null, feedbackSourceRevision = 0;
  const simulationExecutionPolicy = () => procgenSimulationExecutionPolicy({ schema: 'lemmings-simulation-execution-policy/v1', physicalFeedbackMode: physicalFeedback?.isArmed() ? 'preserve-live' : 'disabled' });
  const physicalMusicSourceIdentity = () => { const world = runtime()?.world, clock = transport.getState();
    if (world?.physicalFeedback !== feedbackSourceReference) { if (!Number.isSafeInteger(++feedbackSourceRevision)) throw new Error('Feedback source identity exhausted.'); feedbackSourceReference = world?.physicalFeedback; }
    return JSON.stringify([documentGeneration, projectRevision, editRevision, world?.worldId, world?.generation, world?.tickIndex, world?.terrainRevision, world?.sourceEditRevision, clock.playing, clock.bpm, clock.nominalSpeed, clock.clockSource, clock.clockStatus, clock.speedMode, clock.linked, feedbackSourceRevision, physicalFeedback?.isArmed() === true, world?.interventionState.sequence, world?.interventionState.pending.length, macroGestures.revision()]); };
  const getPhysicalMusicStudyWorkbench = () => physicalMusicStudyWorkbench ||= createPhysicalMusicStudyWorkbench({ jobs: backgroundJobs, resourceBudget, getSourceIdentity: physicalMusicSourceIdentity,
    onChange: () => view?.render(),
    captureSource: async ({ signal }) => {
      if (disposed || worldBusy || pendingHistory || physicalAuthoringAbort || causalTake || causalTakeStart || causalTakeStop || transport.getState().playing || !physicalPlayback || macroGestures.diagnostics().active || soundTransactions.diagnostics().active || simulationWorkbench?.state().active || causalWorkbench?.state().active) throw new Error('Pause the physical project and finish active takes, branches and world operations before composition.');
      const world = runtime().world, sourceProject = project, revision = projectRevision, identity = physicalMusicSourceIdentity(), persistenceHold = holdBackgroundPersistence(); let capsule = null, transferred = false;
      try {
        await persistenceHold.completion; signal.throwIfAborted();
        if (identity !== physicalMusicSourceIdentity()) throw new Error('The composition source changed while background persistence was retiring.');
        capsule = await capturePhysicalHistory(world, sourceProject, signal); const session = capsule.session(), clock = transport.getState(); transferred = true;
        return { input: { projectRevision: revision, rootPath: new URL('../../../../', import.meta.url).href, sourceVersions: causalRuntimeSourceVersions(world, sourceProject.procgen.physicalGraph.revision),
          source: { world: session.world, engine: session.physicalState, timeline: session.physicalTimeline, executionPolicy: session.executionIdentity.simulationExecutionPolicy, performance: captureCausalPerformanceState(sourceProject.procgen.lanes, sourceProject.procgen.actorTimbreLocks),
            authoring: { graph: world.physicalAuthoring.graph, instances: world.physicalAuthoring.instances, junctions: world.physicalJunctions.definitions },
            replay: { version: 2, playing: true, bpm: clock.bpm, scoreTimeline: true, nominalSpeed: clock.nominalSpeed } } }, release: () => { if (!capsule.discard()) throw new Error('The composition source capsule could not retire.'); persistenceHold.release(); } };
      } catch (error) { if (capsule && !capsule.discard()) { transferred = true; throw Object.assign(new Error('The composition source capsule could not retire.'), { cause: error }); } transferred = false; throw error; }
      finally { if (!transferred) persistenceHold.release(); }
    }, applyContinuation: (_snapshot, receipt, proposal) => applyReviewedPhysicalInputs(receipt, proposal) });
  const capturePhysicalHistory = async (sourceWorld, sourceProject, signal) => {
    const sourceGeneration = documentGeneration, sourceTick = sourceWorld.tickIndex, sourceFeedback = sourceWorld.physicalFeedback, sourceController = physicalFeedback, sourceArmed = physicalFeedback?.isArmed() === true, policy = simulationExecutionPolicy();
    return physicalHistory.capture(sourceWorld, sourceProject, (checkpoint, capturedProject) => createProcgenSession({ name: savedName, project: capturedProject, settings: clone(settingsFor(capturedProject)), executionIdentity: { ...continuationExecutionIdentity(), simulationExecutionPolicy: policy }, world: checkpoint,
      transport: transport.snapshot(), patterns: engine.snapshot(), physicalTimeline: physicalScoreClock.snapshot(), physicalState: physicalPlayback?.engine.snapshot() || null,
      camera: renderer()?.camera?.getState?.(), ui: { ...state, hazardSpacing: acceptedWorldSettings.hazardSpacing, recording: false, thru: false, lastMidi: '' } }),
    { signal, isCurrent: () => !disposed && runtime()?.world === sourceWorld && project === sourceProject && documentGeneration === sourceGeneration && sourceWorld.tickIndex === sourceTick && sourceWorld.physicalFeedback === sourceFeedback && physicalFeedback === sourceController && (physicalFeedback?.isArmed() === true) === sourceArmed && !transport.getState().playing });
  };
  const stageAuthoritativeSimulation = async ({ rootPath = new URL('../../../../', import.meta.url).href, resourceProfile = /** @type {'compact-v1' | 'balanced-v1' | 'single-lane-v1' | 'ensemble-v1' | 'dense-v1' | null} */ (null), requiredPorts = [], consume = null, onState = () => {}, onViewport = () => {}, signal = null, continuation = null } = {}) => {
    if (disposed || !resourceBudget || simulationPreparation || simulationCandidates.size >= 2 || worldBusy || pendingHistory || physicalAuthoringAbort ||
        causalTake || causalTakeStart || causalTakeStop || transport.getState().playing || !physicalPlayback) throw new Error('Prepare a worker candidate from an exclusive paused physical project boundary.');
    const sourceWorld = runtime()?.world, sourceProject = project, sourceGeneration = documentGeneration, sourceTick = sourceWorld?.tickIndex, sourceFeedback = sourceWorld?.physicalFeedback, sourceArmed = physicalFeedback?.isArmed() === true,
      controller = new AbortController(), pending = { controller, completion: null }; simulationPreparation = pending;
    const abort = () => controller.abort(signal.reason); signal?.addEventListener('abort', abort, { once: true }); if (signal?.aborted) abort();
    const isCurrent = () => !disposed && !controller.signal.aborted && documentGeneration === sourceGeneration && project === sourceProject && runtime()?.world === sourceWorld && sourceWorld.tickIndex === sourceTick && sourceWorld.physicalFeedback === sourceFeedback && (physicalFeedback?.isArmed() === true) === sourceArmed && !transport.getState().playing;
    pending.completion = (async () => {
      let capsule = null, candidate = null, transferredHold = false, retired = true;
      const persistenceHold = holdBackgroundPersistence();
      try {
        await persistenceHold.completion; controller.signal.throwIfAborted();
        if (!isCurrent()) throw new Error('The source changed while background persistence was retiring.');
        capsule = await capturePhysicalHistory(sourceWorld, sourceProject, controller.signal); controller.signal.throwIfAborted();
        if (!isCurrent()) throw new Error('The source changed before authoritative host preparation.');
        const live = capsule.session(), source = continuation ? { world: continuation.world, physicalState: continuation.engine, physicalTimeline: continuation.timeline } : live, { prepareWorkerProcgenSimulationHost } = await import('../ProcgenSimulationHost.js'); controller.signal.throwIfAborted();
        if (!source.physicalState || !isCurrent()) throw new Error('This source has no current semantic continuation.');
        if (continuation) { const props = continuation.world.graph?.owners?.find(owner => owner.name === 'world')?.props;
          if (props?.worldId !== sourceWorld.worldId || props.generation !== sourceWorld.generation || props.tickIndex !== sourceTick || continuation.world.laneCount !== sourceProject.procgen.lanes.length) throw new Error('The selected composition audition belongs to another physical source boundary.');
        }
        candidate = await prepareWorkerProcgenSimulationHost({ resourceBudget, signal: controller.signal, requiredPorts, consume, onState, onViewport,
          manifest: { schema: 'lemmings-authoritative-simulation/v1', ownerId: 'workstation-candidate-' + (++simulationCandidateSerial), ownerEpoch: sourceGeneration,
            documentRevision: projectRevision, resourceProfile: resourceProfile || (sourceWorld.laneCount === 1 ? 'single-lane-v1' : sourceWorld.laneCount <= 128 ? 'ensemble-v1' : 'compact-v1'), rootPath, checkpoint: source.world, semantic: source.physicalState, timeline: source.physicalTimeline,
            executionPolicy: continuation?.executionPolicy || live.executionIdentity.simulationExecutionPolicy, graph: continuation?.authoring.graph || sourceProject.procgen.physicalGraph, performance: continuation?.performance || captureCausalPerformanceState(sourceProject.procgen.lanes, sourceProject.procgen.actorTimbreLocks),
            bpm: continuation?.replay.bpm || transport.getState().bpm, nominalSpeed: continuation?.replay.nominalSpeed || transport.getState().nominalSpeed, playing: true, scoreTimeline: true } });
        if (!isCurrent()) throw new Error('The source changed while its worker candidate was preparing.');
        const owned = candidate, wrapped = Object.freeze({ ...owned, async detachCheckpoint() { const checkpoint = await owned.detachCheckpoint(); simulationCandidates.delete(wrapped); persistenceHold.release(); return checkpoint; }, dispose() { const receipt = owned.dispose(); receipt.completion.then(() => { if (receipt.outcome === 'complete') { simulationCandidates.delete(wrapped); persistenceHold.release(); } }); return receipt; } });
        simulationCandidates.add(wrapped); candidate = null; transferredHold = true; return wrapped;
      } finally {
        try {
          if (candidate) { const receipt = candidate.dispose(); await receipt.completion; if (receipt.outcome !== 'complete') { retired = false; simulationCandidates.add(candidate); status('The abandoned simulation candidate retains unresolved ownership.'); } }
          if (capsule && !capsule.discard()) { retired = false; throw new Error('The simulation source checkpoint retirement remains unresolved.'); }
        } finally { if (!transferredHold && retired) persistenceHold.release(); }
      }
    })(); try { return await pending.completion; } finally { signal?.removeEventListener('abort', abort); if (simulationPreparation === pending) simulationPreparation = null; }
  };
  const getNativeSimulationWorkbench = async () => {
    if (disposed) throw new Error('The workstation closed.');
    if (nativeSimulationWorkbench?.state().disposed) nativeSimulationWorkbench = null;
    if (nativeSimulationWorkbench) return nativeSimulationWorkbench;
    if (!nativeSimulationLoading) nativeSimulationLoading = import('./ProcgenNativeOutputWorkbench.js').then(({ createProcgenNativeOutputWorkbench }) => {
      if (disposed) throw new Error('The workstation retired during native output setup.');
      return nativeSimulationWorkbench = createProcgenNativeOutputWorkbench({ resourceBudget, getLanes: () => project.procgen.lanes,
        getSourceIdentity: () => documentGeneration + ':' + projectRevision + ':' + runtime()?.world?.worldId, onState: () => { if (!disposed) view?.renderInspector?.(); } });
    }).finally(() => { nativeSimulationLoading = null; }); return nativeSimulationLoading;
  };
  const getSimulationWorkbench = async () => {
    if (disposed) throw new Error('The workstation has closed.');
    if (simulationWorkbench?.state().phase === 'disposed') simulationWorkbench = null;
    if (simulationWorkbench) return simulationWorkbench;
    if (!simulationWorkbenchLoading) simulationWorkbenchLoading = import('./ProcgenSimulationWorkbench.js').then(({ createProcgenSimulationWorkbench }) => {
      if (disposed) throw new Error('The workstation closed before worker simulation preparation.');
      return simulationWorkbench = createProcgenSimulationWorkbench({ prepareHost: stageAuthoritativeSimulation, prepareOutput: async ({ kind, signal, continuation = null }) => {
        if (kind === 'owned-audio') {
          const semantic = continuation?.engine || physicalPlayback?.engine.snapshot(), graph = continuation?.authoring.graph || project.procgen.physicalGraph, lanes = project.procgen.lanes;
          if (!Array.isArray(semantic?.active) || semantic.active.length || graph.preparedSurfaces?.length || graph.acousticMap || graph.instruments.some(instrument => instrument.route !== 'local') || lanes.some(lane => lane.mode === 'pattern'))
            throw new Error('The owned reference sine needs physical local routes, no shared prepared bodies or world-acoustic map and an empty held-voice boundary. Clear held semantic voices explicitly or choose an output-off candidate.');
          const { prepareProcgenOwnedAudioOutputRealm } = await import('../ProcgenOwnedAudioOutputRealm.js'); signal.throwIfAborted();
          return prepareProcgenOwnedAudioOutputRealm({ resourceBudget, signal, performance: continuation?.performance || captureCausalPerformanceState(lanes, project.procgen.actorTimbreLocks), onState: () => { if (!disposed) view?.renderInspector?.(); } });
        }
        if (!nativeSimulationWorkbench) throw new Error('Prepare the independent native client and dedicated output routes first.'); return nativeSimulationWorkbench.prepareAttachment({ semantic: physicalPlayback?.engine.snapshot(), graph: project.procgen.physicalGraph, lanes: project.procgen.lanes, scoreContext: { meter: project.transport?.timeSignature || null } }); }, getSourceIdentity: physicalMusicSourceIdentity, onState: () => view?.renderInspector?.() });
    }).finally(() => { simulationWorkbenchLoading = null; });
    return simulationWorkbenchLoading;
  };
  const auditionCurrent = owner => {
    const selected = physicalMusicStudyWorkbench?.state();
    return !disposed && owner === physicalAudition && !owner.closing && selected?.canAudition &&
      selected.study === owner.study && selected.selectedId === owner.id;
  };
  const closePhysicalAudition = async () => {
    const owner = physicalAudition; if (!owner) return;
    if (!owner.closing) {
      owner.controller.abort();
      owner.closing = Promise.resolve().then(async () => {
        const cue = await owner.preparation.catch(() => null);
        await cue?.close();
        if (owner === physicalAudition) physicalAudition = null;
        if (!disposed) view?.renderInspector();
      });
    }
    return owner.closing;
  };
  const stopPhysicalAudition = () => { if (physicalAudition) void closePhysicalAudition().catch(error => status(error.message)); };
  const preparePhysicalAudition = async () => {
    const selected = physicalMusicStudyWorkbench?.state(), worker = simulationWorkbench?.state();
    if (physicalAudition || worker?.active || worker?.busy || worker?.checkpointHeld || !selected?.canAudition)
      throw new Error('Close the current audition and select a verified candidate first.');
    const source = physicalMusicStudyWorkbench.auditionSource();
    const owner = physicalAudition = { id: selected.selectedId, study: selected.study, controller: new AbortController(), closing: null, cue: null, preparation: null };
    owner.preparation = import('./PhysicalStudyCue.js').then(module => module.preparePhysicalStudyCue(source, {
      audio: legacy.local.audio, resourceBudget, signal: owner.controller.signal, isCurrent: () => auditionCurrent(owner),
      onState: state => {
        if (owner !== physicalAudition || disposed) return;
        if (!state.active && state.phase === 'stopped') stopPhysicalAudition();
        view?.renderInspector();
      }
    }));
    view?.renderInspector();
    try {
      owner.cue = await owner.preparation;
      if (!auditionCurrent(owner)) throw new Error('Candidate selection changed during preparation.');
      return owner.cue.manifest;
    } catch (error) {
      if (physicalAudition === owner) await closePhysicalAudition();
      throw error;
    } finally { if (!disposed) view?.renderInspector(); }
  };
  const startSimulationWorkbench = async ({ nativeOutput = false, ownedAudio = false } = {}) => {
    if (disposed || worldBusy || pendingHistory || physicalAuthoringAbort || causalTake || causalTakeStart || causalTakeStop || transport.getState().playing || macroGestures.diagnostics().active || soundTransactions.diagnostics().active || ownedCausalArm && !['complete', 'discarded', 'failed'].includes(ownedCausalArm.state().phase)) throw new Error('Pause the live project and finish recording, retained sound, world operations and performer gestures before preparing an isolated worker candidate.');
    if (physicalAudition) throw new Error('Close the current branch audition first.');
    const sourceIdentity = physicalMusicSourceIdentity(), owner = await getSimulationWorkbench();
    if (disposed || physicalMusicSourceIdentity() !== sourceIdentity) throw new Error('The paused physical source changed before private candidate preparation.');
    const result = await owner.start({ nativeOutput, ownedAudio, viewport: { firstLane: Math.max(0, project.procgen.lanes.findIndex(lane => lane.id === state.laneId)) } });
    status(ownedAudio ? 'Owned reference sine prepared paused: eight voices with precise pitch, pressure, pan and lane mix. Run explicitly; Pause parks the physical checkpoint and closes this private audio context. Selected patch macros, samples and creative racks are unavailable in this output profile.' : nativeOutput ? 'Native worker performance prepared paused. Run explicitly to start its independent output; Pause parks a physical checkpoint and retires its device generation.' : 'Worker candidate prepared paused with output and recording off. The live world remains frozen until you close the candidate.'); return result;
  };
  const applyReviewedPhysicalInputs = async (receipt, reviewed) => {
    if (disposed || worldBusy || pendingHistory || physicalAuthoringAbort || causalTake || causalTakeStart || causalTakeStop || transport.getState().playing || simulationWorkbench?.state().active || simulationWorkbench?.state().checkpointHeld || simulationWorkbench?.state().busy) throw new Error('Close the private audition and finish active world operations before applying the paused proposal.');
    const world = runtime()?.world, previous = project, initial = reviewed?.expectedInitialBoundary, commands = reviewed?.reviewedInputs?.map(input => input.command);
    if (!world || world._failedTick || world.interventionState.pending.length || !initial || !commands?.length || commands.some(command => !command || !['physical-authoring', 'assign-worker'].includes(command.kind))) throw new Error('Apply requires the reviewed ordinary physical command tape and an empty live input queue.');
    if (physicalMusicSourceIdentity() !== receipt.sourceIdentity || world.worldId !== reviewed.base.worldId || world.generation !== reviewed.base.generation || world.tickIndex !== reviewed.base.tick || !Number.isSafeInteger(previous.procgen.revision + 1)) throw new Error('The reviewed physical source changed before Apply.');
    const controller = new AbortController(), workspace = createOwnedResourceReservation({ budget: resourceBudget, owner: 'physical-study-apply', kind: 'complete-source-comparison', category: 'candidate', bytes: 32 * 1048576 });
    physicalAuthoringAbort = controller; worldBusy = true; let capsule = null, promoted = false;
    const hold = holdBackgroundPersistence();
    try {
      await hold.completion; controller.signal.throwIfAborted();
      capsule = await capturePhysicalHistory(world, previous, controller.signal); controller.signal.throwIfAborted();
      const captured = capsule.session(), same = (a, b) => canonicalDataText(a, { maxBytes: 4 * 1048576, maxNodes: 300000 }).text === canonicalDataText(b, { maxBytes: 4 * 1048576, maxNodes: 300000 }).text;
      if (await hashProcgenContinuationCheckpoint(captured.world) !== reviewed.base.physicalHash || !same(captured.physicalState, initial.engine) || !same(captured.physicalTimeline, initial.timeline) ||
          !same(captureCausalPerformanceState(previous.procgen.lanes, previous.procgen.actorTimbreLocks), initial.performance) || !same(simulationExecutionPolicy(), initial.executionPolicy) ||
          !same(world.physicalAuthoring.graph, initial.authoring.graph) || transport.getState().bpm !== initial.replay.bpm || transport.getState().nominalSpeed !== initial.replay.nominalSpeed ||
          physicalMusicSourceIdentity() !== receipt.sourceIdentity) throw new Error('The complete physical, musical or clock source changed; compare/search again before Apply.');
      const proposal = world.prepareInterventions(commands);
      if (proposal.status !== 'prepared') throw new Error('The reviewed command transaction was not admitted: ' + proposal.outcomes.filter(value => value.status !== 'queued').map(value => value.reason).join(', '));
      const published = sealMidiProjectSnapshot(markCanonicalMidiProject({ ...previous, procgen: { ...previous.procgen, revision: previous.procgen.revision + 1 } }));
      proposal.commit(); capsule.promote(previous); promoted = true;
      project = published; undo.push(previous); redo.length = 0; lastHistoryGroup = null; trimHistory(); projectRevision++; editRevision++;
      queuedStudyHistory.set(world, new Set(commands.filter(command => command.kind === 'physical-authoring').map(command => command.id)));
      storageStatus(); status('Reviewed physical commands queued as one Undo step. Playback remains paused; Play applies them at their actual physical boundaries.');
      return Object.freeze({ status: 'queued-paused', commandIds: commands.map(command => command.id), sourceTick: world.tickIndex, liveActorsPreserved: true });
    } finally {
      hold.release(); if (!promoted) capsule?.discard(); workspace.release();
      if (physicalAuthoringAbort === controller) physicalAuthoringAbort = null; worldBusy = false; if (!disposed) { persist(); view?.render(); }
    }
  };
  const applyPausedPhysicalCommand = async buildCommand => {
    if (disposed || worldBusy || pendingHistory || physicalAuthoringAbort || causalTake || causalTakeStart || causalTakeStop || transport.getState().playing) throw new Error('Pause playback and finish the take/world operation before physical authoring. Use a physical branch for recorded performance edits.');
    const sourceWorld = runtime()?.world, previous = project; if (sourceWorld?.interventionState.pending.length) throw new Error('Let existing physical requests reach a boundary before authoring a new transaction.'); if (!sourceWorld || sourceWorld._failedTick || !Number.isSafeInteger(project.procgen.revision + 1)) throw new Error('No writable physical authoring boundary.');
    beforeRestart(); const controller = new AbortController(); physicalAuthoringAbort = controller; worldBusy = true; let capsule = null;
    const hold = holdBackgroundPersistence();
    try {
      await hold.completion; controller.signal.throwIfAborted();
      capsule = await capturePhysicalHistory(sourceWorld, previous, controller.signal); controller.signal.throwIfAborted();
      if (!Number.isSafeInteger(++physicalAuthoringSerial)) throw new Error('Physical authoring command identity exhausted.');
      const command = buildCommand(sourceWorld, project, `physical-author:${sourceWorld.generation}:${sourceWorld.tickIndex}:${physicalAuthoringSerial}`), proposal = sourceWorld.prepareIntervention(command);
      if (proposal.outcome.status !== 'queued') throw new Error('Physical authoring was not admitted: ' + proposal.outcome.reason);
      pendingPhysicalAuthoring = { commandId: command.id, capsule, promoted: false }; proposal.commit(); sourceWorld.step();
      const receipt = sourceWorld.interventionState.receipts.findLast(value => value.commandId === command.id);
      if (receipt?.status !== 'accepted') throw new Error('Physical authoring rejected without a partial candidate: ' + (receipt?.reason || 'missing receipt'));
      if (!pendingPhysicalAuthoring.promoted || project.procgen.physicalGraph !== sourceWorld.physicalAuthoring.graph || !undo.includes(previous)) { if (pendingPhysicalAuthoring.promoted && !undo.includes(previous)) undo.push(previous); throw new Error('Physical authoring applied but its project/history publication failed. Prior checkpoint retained; export recovery before continuing.'); }
      status(`Physical authoring applied at tick ${sourceWorld.tickIndex}; playback remains paused.`); return receipt;
    } finally {
      hold.release(); if (!pendingPhysicalAuthoring?.promoted) capsule?.discard(); pendingPhysicalAuthoring = null;
      if (physicalAuthoringAbort === controller) physicalAuthoringAbort = null; worldBusy = false; if (!disposed) { persist(); view?.render(); }
    }
  };
  // Only reuse a durable paused capture on the very same world boundary.
  // An editor or camera move can occur without advancing the document or tick.
  let durablePausedBoundary = null;
  const pausedBoundary = world => {
    if (!world || transport.getState().playing) return null;
    const { beat, bpm, baseBpm, gameSpeed, speedMode, linked, clockSource, nextPulse } = transport.snapshot();
    const position = { beat, bpm, baseBpm, gameSpeed, speedMode, linked, clockSource, nextPulse };
    return [documentId, documentRevision, world.worldId, world.generation,
      world.tickIndex, world.terrainRevision, world.interventionState?.sequence, world.physicalJunctions?.revision,
      JSON.stringify(renderer()?.camera?.getState?.()), JSON.stringify(position),
      JSON.stringify({ ...state, hazardSpacing: acceptedWorldSettings.hazardSpacing, recording: false, thru: false, lastMidi: '', inputId: null, clockOutputId: null })];
  };
  const recover = async () => {
    if (disposed || worldBusy || recoveryPending || recoveryOwnershipFailure || persistenceReadHolds.size || !runtime()?.world) return false;
    if (recoveryTimer != null) { window.clearTimeout?.(recoveryTimer); recoveryTimer = null; }
    recoveryPending = true; lastRecovery = now(); recoveryState = 'saving'; recoveryError = null; storageStatus();
    const controller = new AbortController(); recoveryAbort = controller;
    /** @type {(failure: Error | null) => void} */
    let settleRecovery = () => {};
    let recoveryCleanupFailure = recoveryOwnershipFailure; recoveryCompletion = new Promise(resolve => { settleRecovery = resolve; });
    const sourceDocumentGeneration = documentGeneration;
    const pausedPreferences = preferenceWriter?.suspend();
    let capturedPausedBoundary = null;
    let capturedRevision = editRevision, capturedTick = runtime().world.tickIndex ?? null, capturedDocumentId = documentId, capturedStoredRevision = documentRevision;
    try {
      if (pausedPreferences) await pausedPreferences.completion;
      controller.signal.throwIfAborted();
      const world = runtime().world, journal = getProcgenRecoveryJournal(world);
      if (journal && !journal.stats().complete) {
        if (transport.getState().playing) throw new Error('Recovery journal needs compaction. Pause playback to capture a new bounded checkpoint.');
        await prepareProcgenRecoveryJournal(world, { resourceBudget, signal: controller.signal,
          isCurrent: () => !disposed && runtime()?.world === world && documentGeneration === sourceDocumentGeneration && !transport.getState().playing });
      }
      if (project.procgen.lanes.length >= 128 && journal) {
        const plan = project;
        const prepared = await prepareCausalLaneInputs(plan.procgen.lanes, {
          actorTimbreLocks: plan.procgen.actorTimbreLocks || EMPTY_ACTOR_TIMBRE_LOCKS,
          signal: controller.signal, current: () => !disposed && !worldBusy && project === plan && runtime()?.world === world,
          yieldTask: yieldRecoveryTask, onSlice: slice => { recoverySnapshotStats.maximumSliceMs = Math.max(recoverySnapshotStats.maximumSliceMs, slice.durationMs); }
        });
        if (!prepared) throw continuationCaptureStale();
      }
      const captureRecovery = async () => {
        if (disposed || documentGeneration !== sourceDocumentGeneration) throw new Error('Recovery document changed before snapshot admission.');
        let maxSlice = 0;
        syncWorldSeed(); const sourceProject = project, sourceWorld = runtime().world, sourceTick = sourceWorld.tickIndex, sourcePhysical = physicalPlayback,
          sourceRevision = editRevision, sourceStoredRevision = documentRevision, sourceDocumentId = documentId,
          current = () => !disposed && documentGeneration === sourceDocumentGeneration && project === sourceProject && runtime()?.world === sourceWorld &&
            sourceWorld.tickIndex === sourceTick && physicalPlayback === sourcePhysical && !worldBusy,
          onSlice = slice => { maxSlice = Math.max(maxSlice, slice.durationMs || 0); recoverySnapshotStats.slices++; recoverySnapshotStats.maximumSliceMs = Math.max(recoverySnapshotStats.maximumSliceMs, slice.durationMs || 0); },
          turns = continuationScheduler({ signal: controller.signal, onSlice, yieldTask: yieldRecoveryTask }),
          options = { signal: controller.signal, isCurrent: current, onSlice, yieldTask: turns.pause };
        const snapshotStarted = now(); let session;
        try {
          const patterns = await engine.snapshotCooperative(options), physicalState = sourcePhysical ? await sourcePhysical.engine.snapshotCooperative({ ...options,
            ...(sourceWorld.laneCount >= 128 ? { estimatedPeakBytes: 16 * 1048576 } : {}) }) : null;
          controller.signal.throwIfAborted(); if (!current()) throw continuationCaptureStale();
          const journal = getProcgenRecoveryJournal(sourceWorld);
          if (!journal && transport.getState().playing) throw continuationCaptureStale();
          const checkpoint = journal ? journal.checkpoint() : await captureProcgenCheckpointCooperative(sourceWorld, options);
          controller.signal.throwIfAborted(); if (!current()) throw continuationCaptureStale();
          capturedPausedBoundary = pausedBoundary(sourceWorld);
          session = createProcgenSession({ name: savedName + ' (recovery)', project: sourceProject, settings: clone(settingsFor(sourceProject)),
            executionIdentity: continuationExecutionIdentity(),
            world: checkpoint, recoveryJournal: journal ? journal.snapshot() : null, transport: transport.snapshot(), patterns, physicalState,
            physicalTimeline: physicalScoreClock.snapshot(), camera: renderer()?.camera?.getState?.(),
            ui: { ...state, hazardSpacing: acceptedWorldSettings.hazardSpacing, recording: false, thru: false, lastMidi: '' } });
          if (!current()) throw continuationCaptureStale();
        }
        finally { turns.finish(); recoverySnapshotStats.lastMaximumSliceMs = maxSlice; const elapsed = Math.max(0, now() - snapshotStarted); recoverySnapshotStats.calls++; recoverySnapshotStats.lastMs = elapsed; recoverySnapshotStats.totalMs += elapsed; recoverySnapshotStats.maximumMs = Math.max(recoverySnapshotStats.maximumMs, elapsed); }
        capturedRevision = sourceRevision; capturedTick = sourceTick; capturedDocumentId = sourceDocumentId; capturedStoredRevision = sourceStoredRevision; recoverySnapshotStats.lastDeferredReason = null; return session;
      };
      // A transport pulse may advance while a cooperative copy yields. Retry
      // at a new complete tick only while the same user edit still owns the
      // request. No playback command or document change is replayed.
      const requestedRevision = editRevision;
      const captureStableBoundary = async () => {
        for (let attempt = 0; ; attempt++) {
          try { return await captureRecovery(); }
          catch (error) {
            controller.signal.throwIfAborted();
            if (error.code !== 'continuation-source-changed' || attempt >= 2 || disposed || worldBusy ||
                sourceDocumentGeneration !== documentGeneration || runtime()?.world !== world ||
                editRevision !== requestedRevision || !transport.getState().playing) throw error;
            recoverySnapshotStats.retriedBoundaries++;
          }
        }
      };
      const source = storage.supportsRecoveryFactory ? captureStableBoundary : await captureStableBoundary();
      const receipt = storage.saveRecovery ? await storage.saveRecovery(source, { signal: controller.signal, documentRevision: capturedRevision, tick: capturedTick,
        laneCount: runtime().world.laneCount, incremental: !!getProcgenRecoveryJournal(runtime().world), snapshotMetadata: () => ({ documentRevision: capturedRevision, tick: capturedTick, sourceDocumentId: capturedDocumentId, sourceStoredRevision: capturedStoredRevision }) }) : await storage.save('__recovery__', source);
      if (receipt?.retirement?.status === 'unknown') recoveryCleanupFailure = Object.assign(new Error('Recovery is durably saved but resource retirement is unresolved.'), { name: 'ResourceOwnershipError' });
      if (receipt?.durable) lastRecoveryCommit = Object.freeze({ documentGeneration: sourceDocumentGeneration, documentRevision: capturedRevision, tick: capturedTick, generation: receipt.generation, canceledAfterCommit: receipt.canceledAfterCommit || controller.signal.aborted, retirement: receipt.retirement || null });
      if (disposed) return false;
      if (documentGeneration !== sourceDocumentGeneration || controller.signal.aborted && !receipt?.durable) { recoveryState = 'pending'; storageStatus(); return false; }
      recoveryRetirement = recoveryCleanupFailure ? resourceRetirementSummary([recoveryCleanupFailure]) : receipt?.retirement || null;
      if (recoveryRetirement?.status === 'unknown') {
        status('Recovery is durably saved; resource cleanup is unresolved. New large operations may remain blocked.');
      }
      durablePausedBoundary = capturedPausedBoundary;
      durableRecoveryRevision = capturedRevision; durableRecoveryTick = capturedTick;
      durableRecoveryGeneration = receipt?.generation ?? durableRecoveryGeneration;
      recoveryState = editRevision === capturedRevision ? 'saved' : 'pending'; storageStatus();
      return true;
    }
    catch (error) {
      try { await awaitBackgroundFailureRetirement(error); } catch (failure) { recoveryCleanupFailure = failure; error = failure; }
      recoveryCleanupFailure ||= error.retirementError || (error.name === 'ResourceOwnershipError' ? error : null);
      if (recoveryCleanupFailure) recoveryRetirement = resourceRetirementSummary([recoveryCleanupFailure]);
      if (disposed) return false;
      if (controller.signal.aborted && !recoveryCleanupFailure) { recoveryState = 'pending'; storageStatus(); return false; }
      if (error.code === 'continuation-source-changed' && !recoveryCleanupFailure) {
        recoveryState = 'deferred'; recoveryError = null; recoverySnapshotStats.deferred++; recoverySnapshotStats.lastDeferredReason = 'The source changed during bounded capture; the prior durable revision is preserved.'; storageStatus();
        if (now() - lastRecoveryError >= 60000) { lastRecoveryError = now(); status('Recovery is waiting for a stable completed boundary. Pause to capture a large continuation; the prior saved recovery remains available.'); }
        return false;
      }
      recoveryState = 'unavailable'; recoveryError = error; storageStatus();
      if (now() - lastRecoveryError >= 60000) {
        lastRecoveryError = now(); status('Recovery checkpoint was not saved. Export this project if storage remains unavailable. ' + (error?.message || ''));
      }
      return false;
    }
    finally {
      if (recoveryAbort === controller) recoveryAbort = null;
      recoveryOwnershipFailure ||= recoveryCleanupFailure;
      // An expensive completed write must not immediately reacquire the
      // background writer on the very next pulse.
      lastRecovery = now(); recoveryPending = false; settleRecovery(recoveryOwnershipFailure); pausedPreferences?.release();
      if (!disposed && ['pending', 'deferred'].includes(recoveryState) && !transport.getState().playing) scheduleRecovery();
    }
  };
  const capture = (name = savedName, { resume = true } = {}) => {
    if (worldBusy) throw new Error('Wait for the world change to finish before saving.');
    if (!runtime()?.world) throw new Error('The world is not ready to save.');
    const wasPlaying = transport.getState().playing; beforeRestart({ snapshotOnly: true });
    try {
      return snapshotSession(name);
    } finally { if (resume && wasPlaying) play(); }
  };
  let preparedExport = null, preparedManifest = null, lastDelivery = null, activeExportAbort = null, exportPicker = null, midiExportPreparation = null, archiveExportPreparation = null, lastMidiExportReceipt = null, exportPreparationRevision = 0;
  const cancelExportPicker = () => {
    const source = exportPicker; exportPicker = null;
    if (source && preparedExport === source.artifact) {
      lastDelivery = Object.freeze({ deliveryId: null, artifactId: source.artifact.artifactId, sinkKind: 'file-picker',
        state: 'canceled', bytesWritten: 0, errorKind: 'cancelled', evidence: 'selection-revoked' });
      publishExportState();
    }
  };
  const archiveExportTasks = new Set(), exportDigests = new Set();
  let exportDigestRetirementFailed = false;
  const trackExportDigest = artifact => {
    const pending = artifact.digest();
    exportDigests.add(pending);
    const settled = () => {
      exportDigests.delete(pending);
      if (artifact.metadata().budgetState === 'failed-or-unknown') exportDigestRetirementFailed = true;
      if (!disposed && (preparedExport === artifact || preparedManifest === artifact)) {
        try { publishExportState(); } catch { /* Optional presentation cannot change digest ownership. */ }
      }
    };
    pending.then(settled, settled);
    return artifact;
  };
  const exportPreparationState = () => archiveExportPreparation && !archiveExportPreparation.controller.signal.aborted ? Object.freeze({ kind: 'causal-take', phase: 'verifying sources', completedUnits: 0, totalUnits: null }) : midiExportPreparation && !midiExportPreparation.controller.signal.aborted ? Object.freeze({ kind: 'midi', phase: midiExportPreparation.phase,
    completedUnits: midiExportPreparation.completedUnits, totalUnits: midiExportPreparation.totalUnits }) : null;
  const publishExportState = () => { if (!disposed) view?.exportState?.(preparedExport?.metadata() || null, lastDelivery, exportPreparationState(), preparedManifest?.metadata() || null); };
  const prepareDownload = ({ bytes, filename, type, sourceRef, formatVersion, lossRef = null, manifestBytes = null }) => {
    if (disposed) throw new Error('The export owner is retired.');
    const artifact = trackExportDigest(prepareExportArtifact({ bytes, immutableSourceRef: sourceRef, formatVersion,
      mediaType: type, suggestedFilename: filename, coverageLossReportRef: lossRef, budgetAdapter: resourceBudget }));
    let manifest = null;
    try { if (manifestBytes) manifest = trackExportDigest(prepareExportArtifact({ bytes: manifestBytes, immutableSourceRef: sourceRef, formatVersion: 'procgen-original-ump-sidecar/v1',
      mediaType: 'application/json', suggestedFilename: filename + '.json', budgetAdapter: resourceBudget })); }
    catch (error) { artifact.discard(); throw error; }
    ++exportPreparationRevision;
    exportPicker = null; preparedExport?.discard(); preparedManifest?.discard(); preparedExport = artifact; preparedManifest = manifest; lastDelivery = null; publishExportState();
    return artifact;
  };
  /** @param {{signal?: AbortSignal, expected?: {takeId: string, revision: number, hash: string}}} options */
  const prepareCausalArchive = ({ signal, expected = null } = {}) => {
    signal?.throwIfAborted();
    if (disposed) throw new Error('The export owner is retired.');
    if (causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish the causal take before preparing its archive.');
    const takeId = selectedCausalTakeId || lastCausalTake?.takeId;
    if (!takeId) throw new Error('No finished causal take is selected.');
    if (archiveExportTasks.size >= 4) throw new Error('Previous archive preparations are still retiring. Retry after their source reads settle.');
    archiveExportPreparation?.controller.abort(); midiExportPreparation?.controller.abort();
    if (currentOperation?.kind === 'export') currentOperation.controller.abort();
    const request = ++exportPreparationRevision, ownerGeneration = documentGeneration, controller = new AbortController();
    const pending = { controller }, cancel = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', cancel, { once: true }); archiveExportPreparation = pending; publishExportState();
    const isCurrent = () => !disposed && !controller.signal.aborted && request === exportPreparationRevision && ownerGeneration === documentGeneration && takeId === (selectedCausalTakeId || lastCausalTake?.takeId);
    const journal = causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs });
    const work = (async () => {
      try {
        const prepared = await prepareCausalTakeArchive({ journal, storage, takeId, expected, resourceBudget, jobs: backgroundJobs, signal: controller.signal });
        if (!isCurrent()) { prepared.artifact.discard(); return Object.freeze({ status: 'superseded', takeId }); }
        exportPicker = null; preparedExport?.discard(); preparedManifest?.discard(); preparedManifest = null; preparedExport = prepared.artifact; lastDelivery = null;
        publishExportState(); status(`Causal take ${prepared.manifest.takeName} archive ready. Use Save file to stream its verified source records.`);
        return prepared.artifact.metadata();
      } catch (error) { if (!isCurrent()) return Object.freeze({ status: 'superseded', takeId }); throw error; }
      finally {
        signal?.removeEventListener('abort', cancel);
        if (archiveExportPreparation === pending) { archiveExportPreparation = null; if (request === exportPreparationRevision) publishExportState(); }
      }
    })();
    archiveExportTasks.add(work); work.then(() => archiveExportTasks.delete(work), () => archiveExportTasks.delete(work)); return work;
  };
  const deliverPrepared = () => {
    if (!preparedExport) return null;
    lastDelivery = deliverArtifactToAnchor(preparedExport, { document, windowRef: window });
    if (lastDelivery.errorKind === 'artifact-expired') { preparedExport.discard(); status('Prepared file expired. Export again.'); }
    else if (lastDelivery.state === 'failed') status('File is prepared, but the browser download request failed. Use Retry file.');
    publishExportState();
    return lastDelivery;
  };
  /** @param {{deliver?: boolean, signal?: AbortSignal}} options */
  const prepareProjectExport = async ({ deliver = true, signal } = {}) => {
    signal?.throwIfAborted();
    if (worldBusy) throw new Error('Wait for the world change to finish before exporting.');
    archiveExportPreparation?.controller.abort(); midiExportPreparation?.controller.abort();
    const lease = beginOperation('export'), generation = documentGeneration, revision = editRevision, id = documentId, name = savedName;
    const request = ++exportPreparationRevision, cancel = () => lease.controller.abort(signal.reason);
    signal?.addEventListener('abort', cancel, { once: true });
    let computed = null, sourceTick = null, sourceGeneration = null, preparedResult = false, preparationFailure = null;
    const persistenceHold = holdBackgroundPersistence();
    try {
      if (persistenceHold.waiting) await persistenceHold.completion; lease.signal.throwIfAborted();
      computed = await backgroundJobs.compute({ kind: 'encode-json', ownerId: 'procgen-export', ownerEpoch: generation,
        sourceRevision: `${generation}:${revision}`, inputBytes: 0, estimatedPeakBytes: 128 * 1048576 + project.procgen.lanes.length * 131072,
        signal: lease.signal, budgetAdapter: resourceBudget, isCurrent: () => ownsOperation(lease) && documentGeneration === generation && editRevision === revision && request === exportPreparationRevision,
        prepareInput: () => {
          const snapshot = capture(), world = snapshot.world?.graph?.owners?.find(owner => owner.name === 'world')?.props;
          sourceTick = world?.tickIndex ?? snapshot.world?.tickIndex ?? null; sourceGeneration = world?.generation ?? null; return snapshot;
        }, onProgress: phase => status(`Preparing project file: ${phase.phase}.`) });
      if (!ownsOperation(lease) || documentGeneration !== generation || editRevision !== revision || request !== exportPreparationRevision) return null;
      const artifact = prepareDownload({ bytes: computed.value, filename: name.replace(/[^a-z0-9_-]+/gi, '-') + '.procgen.json', type: 'application/json',
        sourceRef: `project:${id}:${revision}:${sourceGeneration ?? 'unknown'}:${sourceTick ?? 'unknown'}`, formatVersion: 'procgen-session/v1' });
      preparedResult = true;
      if (deliver && deliverPrepared()?.state === 'delivery-requested') status('Project download requested. Check your browser downloads. Retry file uses the same prepared project.');
      else if (!deliver) status('Project checkpoint ready. Choose Save file or Retry file to request delivery.');
      return artifact.metadata();
    } catch (error) { preparationFailure = error; if (!ownsOperation(lease) || request !== exportPreparationRevision || generation !== documentGeneration) return null; throw error; }
    finally { try { computed?.release(); } finally { signal?.removeEventListener('abort', cancel); finishOperation(lease, preparedResult ? 'prepared' : lease.signal.aborted || generation !== documentGeneration || revision !== editRevision ? 'canceled' : 'failed', preparationFailure); persistenceHold.release(); } }
  };
  /** @param {import('./ProcgenBoundaryContracts.js').MidiExportRequest} options */
  const prepareMidiExport = async ({ format = 'midi1', layout = 'smf0', outputRouteId, outputRouteIndex, sourceLayer, placement = 'retained-absolute-beat', tempoSource = 'captured-transport' } = {}) => {
    if (!['midi1', 'ump'].includes(format)) throw new RangeError('Choose original UMP Clip or compatible MIDI1.');
    const clip = format === 'ump';
    sourceLayer ??= clip ? 'authored-intent' : 'auto';
    archiveExportPreparation?.controller.abort();
    if (currentOperation?.kind === 'export') currentOperation.controller.abort();
    midiExportPreparation?.controller.abort();
    const controller = new AbortController(), source = ports.createRecordingExportSource({ protocol: clip ? 'ump' : 'midi1' }), generation = documentGeneration, id = recordingOrigin ? recordingOrigin.documentId : documentId,
      request = ++exportPreparationRevision, state = source.state;
    const pending = { controller, phase: 'queued', completedUnits: 0, totalUnits: source.count }; midiExportPreparation = pending; publishExportState();
    const isCurrent = () => !disposed && !controller.signal.aborted && documentGeneration === generation && request === exportPreparationRevision && source.isCurrent();
    let computed = null;
    try {
      const options = { bpm: transport.getState().bpm, beatsPerBar: project.transport?.timeSignature?.beats, beatUnit: project.transport?.timeSignature?.unit, sourceLayer, placement,
        ...(clip ? { tempoSource, ppq: 960 } : { layout }),
        ...(outputRouteId === undefined ? {} : { outputRouteId }), ...(outputRouteIndex === undefined ? {} : { outputRouteIndex }) };
      const window = { recordingId: source.id, recordingRevision: source.revision, recordingComplete: state.recordingComplete, originalComplete: state.originalUmp.complete, originalReason: state.originalUmp.reason, originalDropped: state.originalUmp.dropped, originalUnmappedTimes: state.originalUmp.unmappedTimes, incompleteReason: state.incompleteReason, incompleteReasons: state.incompleteReasons,
        retainedRange: state.retainedRange, firstLostSequence: state.firstLostSequence, droppedRecords: state.droppedRecords, droppedCategories: state.droppedCategories };
      computed = await backgroundJobs.compute({ kind: clip ? 'encode-recorded-ump-clip' : 'encode-recorded-midi', ownerId: 'procgen-midi-export', ownerEpoch: generation,
        sourceRevision: `${source.id}:${source.revision}:${source.count}`, inputBytes: source.inputBytes, estimatedPeakBytes: source.estimatedPeakBytes,
        signal: controller.signal, budgetAdapter: resourceBudget, isCurrent, retainInput: true, releasePreparedInput: source.release,
        prepareInput: async ({ signal }) => {
          const snapshot = await source.prepareInput({ signal, onProgress: progress => {
            if (isCurrent()) { Object.assign(pending, progress); publishExportState(); }
          } });
          const plan = () => {
            const layer = options.sourceLayer;
            if (clip) return planOriginalUmpClip(snapshot, options);
            if (layer !== 'auto' && layer !== 'api-accepted' && layer !== 'intent-render') throw new RangeError('Select recorded output or authored MIDI intent explicitly.');
            return planRecordedMidiExport(snapshot, { ...options, sourceLayer: layer });
          };
          try { plan(); }
          catch (error) {
            if (error.code !== 'midi-export-route-selection-required' || !view?.chooseMidiExportRoute) throw error;
            signal.throwIfAborted(); if (!isCurrent()) throw new Error('The recorded source changed before output selection.');
            pending.phase = 'Choose recorded output'; publishExportState();
            options.outputRouteIndex = await view.chooseMidiExportRoute(error.routes, { evidence: error.evidence, signal, isCurrent, selection: 'route-index' });
            signal.throwIfAborted(); if (!isCurrent()) throw new Error('The recorded source changed while choosing its output.');
            plan();
          }
          return { snapshot, window, options };
        }, onProgress: progress => { if (isCurrent()) { Object.assign(pending, progress); publishExportState(); } } });
      if (!isCurrent()) return null;
      const { bytes, manifestBytes } = computed.value, manifest = clip ? computed.value.report : computed.value.manifest;
      const routeSuffix = manifest.exportPlan.routeCount > 1 ? '-output-' + manifest.exportPlan.selectedRouteOrdinal : '';
      const artifact = prepareDownload({ bytes, filename: 'procgen-performance' + routeSuffix + (clip ? '-intent' : '') + (manifest.complete ? '' : '-partial') + (clip ? '.midi2' : '.mid'), type: clip ? 'application/octet-stream' : 'audio/midi', manifestBytes,
        sourceRef: `recording:${source.id}:${id ?? 'unsaved'}:${source.revision}:${source.count}:${state.retainedRange.firstSequence ?? 0}:${state.retainedRange.lastSequence ?? 0}`,
        formatVersion: clip ? 'midi-clip-file/v1' : manifest.fileLayout.format + '/v1', lossRef: clip ? 'optional-original-ump-sidecar' : 'embedded-midi-manifest' });
      lastMidiExportReceipt = Object.freeze({ artifactId: artifact.artifactId, receipt: computed.receipt });
      if (deliverPrepared()?.state === 'delivery-requested') {
        if (clip) { status(`${manifest.complete ? 'Original' : 'Partial original'} UMP intent Clip download requested. Note boundaries remain unverified. Save the optional manifest to retain attribution and coverage; it includes source identities.`); return artifact.metadata(); }
        const evidence = manifest.evidence === 'api-accepted' ? 'submitted output' : 'rendered preview intent';
        const reasons = state.incompleteReasons.length ? state.incompleteReasons.join(', ') : manifest.reason;
        status(manifest.complete ? `Recorded ${evidence} download requested. Check your browser downloads.` :
          `Partial ${evidence} download requested: ${reasons}; ${manifest.omittedOnsets} unmatched onset(s) omitted.`);
      }
      return artifact.metadata();
    } catch (error) {
      if (!isCurrent()) return null;
      if (error.code === 'midi-export-choice-canceled') { status('MIDI export canceled. Any previous prepared file remains ready.'); return null; }
      throw error;
    }
    finally { computed?.release(); source.release(); if (midiExportPreparation === pending) { midiExportPreparation = null; publishExportState(); } }
  };
  const inspectMidiClip = async file => {
    if (!(file instanceof Blob) || file.size < 56 || file.size > 64 * 1048576) throw new RangeError('Choose a MIDI Clip File between56bytes and64MiB.');
    archiveExportPreparation?.controller.abort(); midiExportPreparation?.controller.abort();
    if (currentOperation?.kind === 'export') currentOperation.controller.abort();
    const controller = new AbortController(), generation = documentGeneration, request = ++exportPreparationRevision;
    const pending = { controller, phase: 'validating imported Clip', completedUnits: 0, totalUnits: file.size }; midiExportPreparation = pending; publishExportState();
    const isCurrent = () => !disposed && !controller.signal.aborted && generation === documentGeneration && request === exportPreparationRevision;
    let computed = null;
    try {
      computed = await backgroundJobs.compute({ kind: 'inspect-midi-clip', ownerId: 'procgen-midi-export', ownerEpoch: generation, sourceRevision: 'import:' + request,
        inputBytes: file.size, estimatedPeakBytes: 64 * 1048576 + file.size * 6, signal: controller.signal, budgetAdapter: resourceBudget, isCurrent,
        prepareInput: async () => ({ bytes: new Uint8Array(await file.arrayBuffer()) }),
        onProgress: progress => { if (isCurrent()) { Object.assign(pending, progress); publishExportState(); } } });
      if (!isCurrent()) return null;
      const artifact = prepareDownload({ bytes: file, filename: 'validated-import.midi2', type: 'application/octet-stream', sourceRef: 'validated-clip-import:' + request,
        formatVersion: 'midi-clip-file/v1', lossRef: 'validated-data-only-no-hardware-or-project-import' });
      lastMidiExportReceipt = Object.freeze({ artifactId: artifact.artifactId, receipt: computed.receipt });
      status(`Clip validated at${computed.value.ppq}PPQ. No setup or notes were sent. The unchanged file is ready for Save file or Retry file; project and physical playback import remain unavailable.`);
      return artifact.metadata();
    } catch (error) { if (!isCurrent()) return null; throw error; }
    finally { computed?.release(); if (midiExportPreparation === pending) { midiExportPreparation = null; publishExportState(); } }
  };
  const preparePhysicalTakeMidi = async ({ expected = null, format = 'smf0', deriveBoundary = false, program = 0, mode = 'independent', bendRangeSemitones = mode === 'independent' ? 2 : 48, epoch = null, originTick = null, endTick = null } = {}) => {
    if (!Number.isInteger(program) || program < 0 || program > 127 || ![2, 12, 24, 48, 96].includes(bendRangeSemitones)) throw new RangeError('Choose a valid MIDI target program and pitch-bend range.');
    if (!['smf0', 'smf1'].includes(format) || !['independent', 'legacy-mpe', 'ci-mpe'].includes(mode)) throw new Error('Choose a supported MIDI file target.');
    const route = () => nativeMidiRoutes.resolve(selected()?.outputId, selected()?.id);
    const selectedRoute = mode === 'ci-mpe' ? route() : null;
    const mpe = selectedRoute?.mpe;
    if (mode === 'ci-mpe' && (!mpe || mpe.protocol !== 'midi1-in-ump' || mpe.pressureForm !== 'classic' ||
        mpe.thirdAxisForm !== 'classic' || !mpe.features.pitchBend || !mpe.features.pressure || !mpe.features.thirdAxis ||
        mpe.members.some((address, index) => address.group !== mpe.manager.group || address.channel !== mpe.manager.channel + index + 1)))
      throw new Error('Bind a current single-group MIDI1 MPE Profile with classic pressure, bend and third axis on the selected lane.');
    const profile = mpe ? { group: mpe.manager.group, manager: mpe.manager.channel + 1,
      members: mpe.members.length, allocationRevision: mpe.allocationRevision } : null;
    const cropped = originTick != null || endTick != null;
    if (typeof deriveBoundary !== 'boolean' || deriveBoundary && !cropped) throw new Error('Choose explicit crop boundaries before deriving MIDI pickups.');
    if (cropped && (!Number.isSafeInteger(originTick) || originTick < 0 || !Number.isSafeInteger(endTick) || endTick < originTick)) throw new RangeError('Choose both captured crop ticks, with the end at or after the start.');
    if (causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish the physical take before preparing its MIDI revoice.');
    const takeId = selectedCausalTakeId || lastCausalTake?.takeId;
    if (!takeId) throw new Error('Select a finished physical take first.');
    archiveExportPreparation?.controller.abort(); midiExportPreparation?.controller.abort();
    if (currentOperation?.kind === 'export') currentOperation.controller.abort();
    const controller = new AbortController(), generation = documentGeneration, request = ++exportPreparationRevision;
    const pending = { controller, phase: 'reading captured physical intent', completedUnits: 0, totalUnits: null }; midiExportPreparation = pending; publishExportState();
    const isCurrent = () => !disposed && !controller.signal.aborted && generation === documentGeneration && request === exportPreparationRevision && takeId === (selectedCausalTakeId || lastCausalTake?.takeId);
    let source = null, computed = null;
    try {
      const journal = causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs });
      source = await querySoundOnlyRevoiceOwned({ journal, resourceBudget, jobs: backgroundJobs, takeId, executionEpoch: 'physical-midi-' + request,
        soundPatch: { id: mode === 'independent' ? 'midi1-independent-melodic-channels' : mode, revision: 1 }, limit: 8192, maxIntents: 8192, maxBytes: 4 * 1048576, signal: controller.signal });
      if (!isCurrent()) return null;
      if (expected && (expected.takeId !== takeId || expected.revision !== source.value.takeRevision || expected.hash !== source.value.sourceCanonicalHash))
        throw new Error('The MIDI source changed. Inspect the current take again.');
      const epochs = physicalMidiEpochChoices(source.value);
      if (epoch == null && epochs.length > 1) {
        if (!view?.chooseMidiExportRoute) throw new Error('Choose one captured MIDI clock epoch before preparing a file.');
        pending.phase = 'Choose captured clock epoch'; publishExportState();
        const index = await view.chooseMidiExportRoute(epochs.map((entry, index) => ({ outputId: 'Clock epoch ' + (index + 1) + ' · ticks ' + entry.originTick + '–' + entry.endTick, index })),
          { scope: 'clock-epoch', evidence: 'intent-render', selection: 'route-index', signal: controller.signal, isCurrent });
        controller.signal.throwIfAborted(); if (!isCurrent()) return null;
        if (!Number.isSafeInteger(index) || index < 0 || index >= epochs.length) throw new Error('The selected captured clock epoch is unavailable.');
        epoch = epochs[index].epoch;
      }
      const selectedEpoch = epoch ?? epochs[0].epoch;
      const intentCount = source.value.intents.length;
      computed = await backgroundJobs.compute({ kind: 'encode-physical-take-midi', ownerId: 'procgen-midi-export', ownerEpoch: generation, sourceRevision: source.value.sourceCanonicalHash,
        inputBytes: 4 * 1048576 + 65536, estimatedPeakBytes: 32 * 1048576 + intentCount * 8192, signal: controller.signal, budgetAdapter: resourceBudget, isCurrent,
        prepareInput: () => ({ revoice: source.value, options: { program, bendRangeSemitones, ...(format === 'smf1' ? { format } : {}), ...(mode === 'independent' ? {} : { mode }), ...(profile ? { profile } : {}), ...(deriveBoundary ? { deriveBoundary } : {}), ...(epoch == null ? {} : { epoch }),
          ...(cropped ? { origin: { epoch: selectedEpoch, simTick: originTick }, end: { epoch: selectedEpoch, simTick: endTick } } : {}) } }),
        onProgress: progress => { if (isCurrent()) { Object.assign(pending, progress); publishExportState(); } } });
      if (!isCurrent()) return null;
      const { bytes, manifest } = computed.value;
      if (selectedRoute && route() !== selectedRoute) throw new Error('MPE allocation changed before export. Review the current destination.');
      const artifact = prepareDownload({ bytes, filename: 'physical-take-revoice' + (format === 'smf1' ? '-smf1' : '') + (mode === 'independent' ? '' : '-' + mode) + (deriveBoundary ? '-derived' : '') + (manifest.epochSelection.available > 1 ? '-epoch-' + manifest.epochSelection.ordinal : '') + (cropped ? '-ticks-' + originTick + '-' + endTick : '') + (manifest.sourceComplete ? '' : '-partial') + '.mid', type: 'audio/midi',
        sourceRef: `causal-take:${takeId}:${manifest.takeRevision}:${manifest.sourceCanonicalHash}`, formatVersion: 'physical-take-midi1/v1', lossRef: 'embedded-physical-midi-lowering-manifest' });
      lastMidiExportReceipt = Object.freeze({ artifactId: artifact.artifactId, receipt: computed.receipt });
      if (deliverPrepared()?.state === 'delivery-requested') status((deriveBoundary ? 'Derived crop with ' + manifest.derivedBoundary.pickups + ' pickups and ' + manifest.derivedBoundary.releases + ' releases. ' : '') + 'Physical take MIDI1 revoice download requested. ' + format.toUpperCase() + ' · captured tempo and program ' + (program + 1) + '. ' + manifest.lowering.protocol + ' · ' + manifest.lowering.capacity + ' voices. Receiver setup and playback remain unverified.');
      return artifact.metadata();
    } catch (error) { if (!isCurrent()) return null; throw error; }
    finally { try { computed?.release(); } finally { try { retireCausalRead(source); } finally { if (midiExportPreparation === pending) { midiExportPreparation = null; publishExportState(); } } } }
  };
  const getShareExportDescriptor = () => {
    const world = runtime()?.world, takeId = selectedCausalTakeId || lastCausalTake?.takeId;
    const capture = masterCapture?.state().capture;
    const busy = disposed || !world || worldBusy || pendingHistory || physicalAuthoringAbort || currentOperation || causalTake || causalTakeStart || causalTakeStop || state.recording ||
      capture?.unresolvedOwnership || ['preparing', 'recording', 'stopping'].includes(capture?.state);
    const kind = takeId ? 'causal-take' : 'project';
    return Object.freeze({ kind, available: !busy,
      sourceToken: JSON.stringify([documentGeneration, editRevision, world?.generation ?? null, world?.sourceEditRevision ?? null, takeId ?? null]),
      title: takeId ? 'Selected causal take archive' : 'Current project checkpoint',
      scope: busy ? 'Finish active world, document, history and recording operations before preparing a performance file.' : takeId
        ? 'Uses the selected finished take, its verified source hashes, physical checkpoints and journal records. Complete or partial coverage is retained in the archive.'
        : 'Captures the current edited project and physical world when preparation begins. This checkpoint does not contain a recorded causal take.',
      omitted: takeId ? 'External instrument or source assets may need a separate package. MIDI or audio alone does not preserve this physical take.'
        : 'Stored takes, their causal history, audio and separately supplied assets are not included. Select a finished causal take first to export its archive.' });
  };
  /** @param {ReturnType<typeof getShareExportDescriptor>} reviewed @param {{signal?: AbortSignal}} options */
  const prepareShareExport = (reviewed, { signal } = {}) => {
    signal?.throwIfAborted();
    const current = getShareExportDescriptor();
    if (!current.available || reviewed?.kind !== current.kind || reviewed?.sourceToken !== current.sourceToken) throw new Error('The reviewed performance source changed. Open sharing again to select the current source.');
    return current.kind === 'causal-take' ? prepareCausalArchive({ signal }) : prepareProjectExport({ deliver: false, signal });
  };
  /** @template {unknown[]} Args @template Result @param {(...args: Args) => Result} fn @returns {(...args: Args) => Promise<Awaited<Result> | false>} */
  const safe = fn => /** @type {(...args: Args) => Promise<Awaited<Result> | false>} */ (async (...args) => { try { return await fn(...args); } catch (error) { status(error?.message || String(error), { severity: currentStorageError()?.message === error?.message ? 'info' : 'error', code: typeof error?.code === 'string' ? error.code : '', detail: String(error?.stack || error).slice(0, 512) }); return false; } });
  const clearDocumentRoutes = () => {
    state.recording = false; state.thru = false; state.inputId = null; state.clockOutputId = null; state.lastMidi = '';
    ports.configure({ recording: false, thru: false });
    ports.setInput(null);
    void ports.setClockOutput(null);
  };
  const prepareSceneAdoption = recipe => {
    if (disposed || worldBusy || pendingHistory || physicalAuthoringAbort || causalTake || causalTakeStart || causalTakeStop || state.recording || masterCapture?.state?.().capture?.unresolvedOwnership || ['preparing', 'recording', 'stopping'].includes(masterCapture?.state?.().capture?.state)) throw new Error('Finish active document, history and recording operations before applying a scene.');
    const next = sealMidiProjectSnapshot(markCanonicalMidiProject(recipe.project));
    const first = next.procgen.lanes[0]?.id;
    if (!first || !Number.isFinite(recipe.transport?.bpm)) throw new Error('The prepared scene has no initial lane or tempo.');
    const clock = { ...recipe.transport, clockSource: 'internal', linked: true, baseBpm: recipe.transport.bpm };
    const settings = { ...recipe.settings, workstation: true };
    let consumed = false;
    return () => {
      if (consumed) throw new Error('The scene has already been adopted.');
      consumed = true;
      const suppressed = suppressPersistence;
      suppressPersistence = true;
      try {
        project = next; projectRevision++; editRevision++; documentGeneration++;
        documentId = null; documentRevision = 0; savedRevision = -1; lastSavedAt = null; savedName = recipe.name;
        undo.length = 0; redo.length = 0; lastHistoryGroup = null; state.laneId = first; state.firstLane = 0; state.slot = state.step = 0;
        Object.assign(legacy.settings, settings); acceptWorldSettings(legacy.settings); lastLegacySpeed = legacy.settings.speed;
        transport.stop(); clearDocumentRoutes();
        if (legacy.local.getState().selectedBackend === 'midi') legacy.local.stop?.();
        cancelInputEdits('scene applied'); soundTransactions.cancel('A prepared scene is replacing this document.');
        invalidateInspection(); physicalScoreAbort?.abort(); physicalScoreSerial++; retirePhysicalScoreViews();
        physicalHistory.clear(); trimHistory();
        transport.configure(clock); engine.reset(); pendingResume = true;
        setLegacyProject(project, { persist: false });
        macroGestures.reconcile(); storageStatus();
      } finally { suppressPersistence = suppressed; }
    };
  };
  const applyPreparedScene = async (reviewOptions = {}) => {
    if (stageBlocked()) { status(readStageOutput().message); return { status: 'canceled' }; }
    const reviewedCandidate = sceneLoader?.state().prepared?.operationId;
    const isCurrent = () => !stageBlocked() && reviewedCandidate != null && reviewedCandidate === sceneLoader?.state().prepared?.operationId && (reviewOptions.isCurrent?.() ?? true);
    const result = await runReviewedReplacement('scene', async lease => {
      lease.reportPhase('preparing');
      const hold = holdBackgroundPersistence();
      try {
        await hold.completion;
        if (!isCurrent() || !ownsOperation(lease)) return { status: 'canceled' };
        const applied = await sceneLoader.apply({ signal: lease.signal, isCurrent: () => isCurrent() && ownsOperation(lease) && lease.reviewedIdentity === getReplacementReview().identity,
          onCommit: () => lease.reportPhase('committing'), onCommitted: () => { lease.acceptedBoundary = operationBoundary(); } });
        if (applied.status === 'committed') { const documentIdentity = lease.acceptedBoundary.documentIdentity; finishOperation(lease, 'committed'); return Object.freeze({ ...applied, documentIdentity }); }
        return applied;
      } catch (error) { if (lease.acceptedBoundary) finishOperation(lease, 'committed-with-error', error); throw error; }
      finally { hold.release(); }
    }, { ...reviewOptions, isCurrent });
    return result || Object.freeze({ status: 'canceled' });
  };
  function refreshSceneCue() { if (disposed) return; try { sceneBrowser?.refresh(); view?.sceneCue?.(sceneLoader?.state(), project.procgen.sceneOrigin?.manifest || null, stageSession?.active(), stageSession?.active() ? readStageOutput() : null); } catch { /* Cue display cannot own a performance mutation. */ } }
  const stopScenePreview = () => {
    if (!sceneLoader) return;
    void sceneLoader.stopPreview().catch(error => status('Rehearsal release failed. ' + error.message));
  };
  const sceneBaseIdentity = () => {
    if (disposed || !runtime()?.world || worldBusy || pendingHistory || physicalAuthoringAbort || causalTake || causalTakeStart || causalTakeStop || state.recording || masterCapture?.state?.().capture?.unresolvedOwnership || ['preparing', 'recording', 'stopping'].includes(masterCapture?.state?.().capture?.state)) throw new Error('Finish active world, history and recording operations before preparing a scene.');
    const audio = legacy.local.getState(), world = runtime().world, clock = transport.getState();
    const lease = audio.performanceLease || audio.audio?.performanceLease;
    return JSON.stringify([documentGeneration, projectRevision, editRevision, world.generation, world.sourceEditRevision ?? null, state.outputId ?? null, state.inputId ?? null, state.clockOutputId ?? null, !!state.thru, audio.enabled, audio.selectedBackend, audio.outputId ?? audio.selectedOutputId ?? null, audio.outputSinkId ?? null, lease?.leaseEpoch ?? null, clock.bpm, clock.baseBpm, clock.gameSpeed, clock.speedMode, clock.linked, clock.clockSource]);
  };
  const openPerformanceScenes = async ({ showBrowser = true } = {}) => {
    if (disposed) return;
    if (!sceneBrowser) {
      sceneToolsPending ||= (async () => {
        const [installed, loading, adapter, browsing, audio, rehearsal, lessons, lessonView] = await Promise.all([
          import('./PerformanceSceneInstalledCatalog.js'), import('./PerformanceSceneLoader.js'), import('./PerformanceSceneWorldAdapter.js'), import('./PerformanceSceneBrowser.js'), import('../../midi-ui/NativeInstrumentSchema.js'), import('./PerformanceSceneRehearsal.js'), import('./PhysicalLessonCatalog.js'), import('./PhysicalLessonView.js')
        ]);
        if (disposed) return;
        const getCatalog = getInstrumentCatalog || audio.getNativeInstrumentCatalog;
        sceneCatalog = await installed.createInstalledPerformanceSceneCatalog({ getCatalog, resourceBudget }); if (disposed) { const receipt = sceneCatalog.dispose(); await receipt.completion; if (receipt.outcome !== 'complete') throw new Error('Scene catalog retirement remains unresolved.'); return; }
        sceneLoader = loading.createPerformanceSceneLoader({ getBaseIdentity: sceneBaseIdentity, resolveDependency: sceneCatalog.resolveDependency,
          prepareCandidate: typeof prepareSceneWorld === 'function' ? adapter.createPerformanceSceneWorldAdapter({ getCatalog, getOrigin: (scene, variants) => sceneCatalog.origin(scene, variants), prepareWorld: prepareSceneWorld, resourceBudget, getMaterialProvider: legacy.local.audio?.getSoundMaterialProvider ? () => legacy.local.audio.getSoundMaterialProvider() : null }) : async () => { throw new Error('This host does not provide staged world publication.'); },
          preparePreview: typeof prepareInspectionWorld === 'function' && legacy.local.audio && resourceBudget ? rehearsal.createPerformanceSceneRehearsal({ audio: legacy.local.audio, prepareInspectionWorld, jobs: backgroundJobs, resourceBudget }) : null,
          onState: refreshSceneCue });
        const definitions = await lessons.createInstalledPhysicalLessons(sceneCatalog); if (disposed) return; physicalLessonDefaultId = definitions[0]?.setupScene.id || null; operationalLessonAvailable = !!physicalLessonDefaultId; view?.refreshOperational?.();
        if (definitions.length) physicalLessonView = lessonView.createPhysicalLessonView({ document, window, definitions, cancelLoad: () => sceneLoader.cancel(), onStatus: status,
          loadScene: async (reference, { signal }) => {
            if (stageSession?.active()) throw new Error('Exit Stage before loading a lesson world.');
            signal.throwIfAborted(); const scene = sceneCatalog.registry.resolve(reference);
            if (await performanceSceneHash(scene) !== reference.hash) throw new Error('The lesson source changed.'); signal.throwIfAborted(); sceneLoader.select(scene);
            const prepared = await sceneLoader.prepare(); signal.throwIfAborted(); if (prepared.status !== 'ready') {
              const detail = sceneLoader.state().error?.message || 'The selected score requires unavailable material.';
              throw new Error(detail + ' Restore the requirement and retry this lesson step. The current world remains active.');
            }
            const applied = await applyPreparedScene({ signal }); signal.throwIfAborted(); if (applied.status !== 'committed') throw new Error(applied.status === 'unavailable' ? (sceneLoader.state().error?.message || 'Lesson material changed.') + ' Restore it and retry this step.' : 'Lesson setup was canceled.');
            const world = runtime().world; return { sceneHash: reference.hash, worldId: world.worldId, generation: world.generation, documentEpoch: documentGeneration, assists: world.assists, junctionDefinitions: world.physicalJunctions.definitions, junctionStates: world.physicalJunctions.definitions.map(value => world.queryJunction(value.id, { includeDefinition: false }).actual).filter(Boolean), graph: world.physicalAuthoring.graph, releaseGesture: world.population.releaseGesture, soundIdentity: effectiveSoundLanes(project.procgen.lanes).map(lane => lane.instrumentRef?.definitionHash || lane.instrumentPatchId).join('|') };
          } });
        sceneBrowser = browsing.createPerformanceSceneBrowser({ document, window, registry: sceneCatalog.registry, loader: sceneLoader, onApply: applyPreparedScene, getDocumentIdentity: () => String(documentGeneration),
          onCreateFoundry: sceneCatalog.available ? async ({ modeCount, signal }) => {
            signal.throwIfAborted(); const identity = sceneBaseIdentity(), sampleRate = legacy.local.audio?.getAudioContext?.()?.sampleRate || 48000, cached = sceneCatalog.getPreparedFoundry({ modeCount, sampleRate }); if (cached) return cached;
            const { createPocketFoundryAssembly } = await import('./PocketFoundryAssembly.js'); signal.throwIfAborted();
            const owner = createPocketFoundryAssembly({ audio: legacy.local.audio, resourceBudget, getCatalog, onState: value => { if (!disposed) status('Pocket Foundry: ' + value.phase + (value.progress ? ' · ' + value.progress.completedUnits + '/' + value.progress.totalUnits : '')); } });
            try { const bundle = await owner.prepare({ modeCount, sampleRate, signal, isCurrent: () => !disposed && sceneBaseIdentity() === identity }); signal.throwIfAborted(); return await sceneCatalog.addPocketFoundry(bundle, { signal }); }
            finally { const receipt = owner.dispose(); await receipt.completion; if (receipt.outcome !== 'complete') throw new Error('The Pocket Foundry preparation retains unresolved source ownership.'); }
          } : null,
          onCreateCircuitWorkshop: sceneCatalog.available ? async ({ signal } = { signal: undefined }) => { const identity = sceneBaseIdentity(), reference = selected().instrumentRef; if (!reference) throw new Error('Save and apply the intended component Circuit Workshop kit, then select its lane before assembling this score.'); const rows = await sceneCatalog.addCircuitWorkshop(reference, { signal }); signal?.throwIfAborted(); if (disposed || sceneBaseIdentity() !== identity || selected().instrumentRef !== reference) throw new Error('The selected kit or document changed during Circuit workshop assembly.'); return rows[0]; } : null,
          onCreatePreparedWorkshop: sceneCatalog.available ? async ({ signal } = { signal: undefined }) => { const identity = sceneBaseIdentity(), reference = selected().instrumentRef; if (!reference) throw new Error('Save and apply an owned sampler with muted/muted-edge articulations, then select its lane before assembling Prepared workshop.'); const rows = await sceneCatalog.addPreparedWorkshop(reference, { signal }); signal?.throwIfAborted(); if (disposed || sceneBaseIdentity() !== identity || selected().instrumentRef !== reference) throw new Error('The selected multisample or document changed during workshop assembly.'); return rows[0]; } : null,
          onCreateWorkshop: sceneCatalog.available ? async ({ signal } = { signal: undefined }) => { const identity = sceneBaseIdentity(), reference = selected().instrumentRef; if (!reference) throw new Error('Save and apply the intended finite tool/body graft in Seed Lab, then select its lane before assembling the workshop.'); const rows = await sceneCatalog.addWorkshopTool(reference, { signal }); signal?.throwIfAborted(); if (disposed || sceneBaseIdentity() !== identity) throw new Error('The selected graft or document changed during workshop assembly.'); return rows[0]; } : null,
          onCreateNursery: sceneCatalog.available ? async ({ signal } = { signal: undefined }) => { const identity = sceneBaseIdentity(), reference = selected().instrumentRef; if (!reference) throw new Error('Prepare, save and apply a finite sample/FM → body graft in Seed Lab, then select that lane before opening Nursery.'); const row = await sceneCatalog.addNurseryStrike(reference, { signal }); signal?.throwIfAborted(); if (disposed || sceneBaseIdentity() !== identity) throw new Error('The selected lane or document changed during Nursery assembly. Select the current strike again.'); return row; } : null,
          canTeachScene: scene => definitions.some(value => value.setupScene.id === scene.id && value.setupScene.version === scene.version), onLesson: scene => physicalLessonView?.open(scene.id),
          keepPreparedOnClose: () => stageSession?.active(), unavailableReason: sceneCatalog.reason, getLiveScene: () => project.procgen.sceneOrigin?.manifest || null, onSavedTakes: () => handlers.load({ review: true }), onStatus: status });
      })().catch(error => { sceneToolsPending = null; throw error; });
      await sceneToolsPending;
    }
    if (!disposed && showBrowser) sceneBrowser?.open();
  };
  /** @param {unknown} value @param {ReturnType<typeof beginOperation> | null} admittedLease @param {{signal?: AbortSignal, historyRestore?: boolean, workerHandoff?: boolean}} options */
  async function loadSession(value, admittedLease = null, { signal, historyRestore = false, workerHandoff = false } = {}) {
    if (stageSession?.active()) return stageSession.reject();
    if (ownedCausalArm) throw new Error('Restore or discard retained owned sound before loading another world.');
    if (workerHandoff && (simulationWorkbench?.state().phase !== 'publishing-worker' || simulationWorkbench.state().active)) throw new Error('Only the admitted detached worker checkpoint publisher may hand off this world.');
    if (!workerHandoff && (simulationWorkbench?.state().active || simulationWorkbench?.state().busy || simulationWorkbench?.state().checkpointHeld)) await simulationWorkbench.close();
    signal?.throwIfAborted();
    if (disposed || (admittedLease && !ownsOperation(admittedLease))) return false;
    if (worldBusy) throw new Error('A world change is already running. Wait for it to finish.');
    if (causalTake || causalTakeStart || causalTakeStop) await stopCausalTake({ reason: 'document-replacement' });
    signal?.throwIfAborted();
    if (disposed || admittedLease && !ownsOperation(admittedLease)) return false;
    if (worldBusy) throw new Error('A world change is already running. Wait for it to finish.');
    const lease = admittedLease || beginOperation('load');
    lease.reportPhase('validating');
    let session, validatedProject;
    const serial = ++loadSerial;
    try {
      session = validateProcgenSession(value);
      if (session.project?.procgen?.version !== 2) {
        const conversion = convertLegacyProcgenWorkstationProject(session.project, { strategy: 'physical-default' });
        const summary = `Convert this legacy project to physical playback? ${conversion.report.discardedEnabledSteps} enabled phrase steps will be removed across ${conversion.report.laneCount} lanes. Physical mappings replace the old event-advanced phrases. Unpinned local sounds use supported native aliases; external MIDI routing is retained. The imported source will not be overwritten.`;
        if (typeof window.confirm !== 'function' || !window.confirm(summary)) { if (!admittedLease) finishOperation(lease, 'canceled'); return false; }
        session = { ...session, project: conversion.project, patterns: null, physicalTimeline: null, physicalState: null };
      }
      if (session.physicalTimeline) createProcgenPhysicalScoreClock().restore(session.physicalTimeline);
      validatedProject = sealMidiProjectSnapshot(markCanonicalMidiProject(createProcgenWorkstationProject(sanitizeMidiProject(session.project))));
      if (validatedProject.procgen.lanes.length !== session.world.laneCount) throw new Error('Project lanes and world checkpoint do not match.');
      const preparedEngine = createProcgenPatternEngine({ getProject: () => validatedProject, now });
      if (session.patterns) preparedEngine.restore(session.patterns);
      else session = { ...session, patterns: preparedEngine.snapshot() };
      signal?.throwIfAborted();
    } catch (error) { if (!admittedLease) finishOperation(lease, 'failed', error); throw error; }
    const cancel = () => lease.controller.abort(signal.reason);
    signal?.addEventListener('abort', cancel, { once: true });
    worldBusy = true;
    const previous = transport.getState(), oldSettings = { ...legacy.settings };
    const previousRuntime = runtime();
    let loaded = false;
    const prepared = { ...session, name: session.name ?? 'Untitled session', project: validatedProject, camera: session.camera || null, ui: session.ui || {} };
    const preferenceHold = recoveryPending ? holdBackgroundPersistence() : preferenceWriter?.suspend();
    try {
      if (preferenceHold) await preferenceHold.completion; lease.signal.throwIfAborted();
      beforeRestart();
      lease.reportPhase('preparing');
      const restarted = await restart({ session: prepared, lease, historyRestore });
      if (!ownsOperation(lease) || serial !== loadSerial) return false;
      if (restarted === false) throw new Error('World preparation was canceled.');
      lease.reportPhase('committing');
      bindRuntime({ session: prepared, historyRestore }); loaded = true; return true;
    } catch (error) {
      if (!ownsOperation(lease)) return false;
      if (runtime() !== previousRuntime) {
        transport.pause(); ports.flush(); suppressPersistence = false;
        status('The new world is paused after a presentation error. Export a recovery copy before continuing.');
        throw error;
      }
      Object.assign(legacy.settings, oldSettings); lastLegacySpeed = legacy.settings.speed; if (previous.playing) play(); throw error;
    } finally {
      signal?.removeEventListener('abort', cancel); worldBusy = false;
      if (loaded ? lease.kind !== 'select-session' : lease.kind !== 'select-session' || runtime() !== previousRuntime) finishOperation(lease, loaded ? 'committed' : runtime() !== previousRuntime ? 'committed-with-error' : lease.signal.aborted ? 'canceled' : 'failed');
      if (deferredPersist && startupCommitted && (loaded || runtime() === previousRuntime)) persist();
      preferenceHold?.release();
    }
  }
  /** @param {{seed?: number, fresh?: boolean, projectNext?: object, history?: boolean, worldSettings?: {hazardSpacing?: number}, admittedLease?: ReturnType<typeof beginOperation>}} options */
  async function rebuild({ seed = project.procgen.seed, fresh = false, projectNext = null, history = true, worldSettings = {}, admittedLease = null } = {}) {
    if (ownedCausalArm) throw new Error('Restore or discard retained owned sound before rebuilding the world.');
    if (disposed || admittedLease && !ownsOperation(admittedLease)) return false;
    if (simulationWorkbench?.state().active || simulationWorkbench?.state().busy || simulationWorkbench?.state().checkpointHeld) await simulationWorkbench.close();
    if (stageSession?.active()) return stageSession.reject();
    if (worldBusy) throw new Error('A world change is already running. Wait for it to finish.');
    if (causalTake || causalTakeStart || causalTakeStop) await stopCausalTake({ reason: 'world-rebuild' });
    if (disposed || admittedLease && !ownsOperation(admittedLease)) return false;
    if (worldBusy) throw new Error('A world change is already running. Wait for it to finish.');
    const lease = admittedLease || beginOperation('rebuild');
    worldBusy = true;
    const previous = project, oldSettings = settingsFor(), previousTransport = transport.getState(), previousPatterns = engine.snapshot();
    const priorHistory = new Set(undo), previousRedo = [...redo];
    const previousRuntime = runtime();
    let completed = false, rolledBack = false, staged = previous, candidateSettings = oldSettings, resumeStopGeneration = transportStopGeneration, acceptedWorldEdit = false;
    const acceptWorldEdit = () => { if (!acceptedWorldEdit) { acceptedWorldEdit = true; editRevision++; storageStatus(); } };
    const mayResume = () => previousTransport.playing && resumeStopGeneration === transportStopGeneration;
    const ownTransportStop = action => {
      const current = mayResume(); action(); if (current) resumeStopGeneration = transportStopGeneration;
    };
    const preferenceHold = recoveryPending ? holdBackgroundPersistence() : preferenceWriter?.suspend();
    try {
      if (preferenceHold) await preferenceHold.completion; lease.signal.throwIfAborted();
      ownTransportStop(() => beforeRestart());
      if (Object.keys(worldSettings).some(key => key !== 'hazardSpacing') || worldSettings.hazardSpacing != null &&
      (!Number.isFinite(worldSettings.hazardSpacing) || worldSettings.hazardSpacing < 80 || worldSettings.hazardSpacing > 1024)) throw new Error('Invalid world recipe patch.');
      const source = projectNext || project;
      const freshPlan = fresh ? resolveProcgenStartupIntent({ search: '?startup=fresh', seed }) : null;
      const next = freshPlan?.project || { ...source, procgen: { ...source.procgen, seed } };
      if (fresh) { Object.assign(legacy.settings, freshPlan.worldOptions); ownTransportStop(() => transport.configure({ ...freshPlan.transport, baseBpm: 120 })); legacy.setSpeed(freshPlan.worldOptions.speed); lastLegacySpeed = legacy.settings.speed; }
      candidateSettings = settingsFor(next, { ...(freshPlan?.worldOptions || {}), ...worldSettings });
      pendingWorldSettings = candidateSettings;
      syncProject(next, { history, worldPreparation: true }); staged = project;
      Object.assign(legacy.settings, candidateSettings);
      const restarted = await restart({ lease });
      if (!ownsOperation(lease)) return false;
      if (restarted === false) throw new Error('World preparation was canceled.');
      lease.reportPhase('committing');
      acceptWorldEdit(); acceptWorldSettings(candidateSettings);
      if (fresh) {
        documentGeneration++; invalidateInspection(); physicalScoreAbort?.abort(); physicalScoreSerial++; retirePhysicalScoreViews(); savedName = 'Untitled session'; documentId = null; documentRevision = 0; savedRevision = -1; lastSavedAt = null;
        undo.length = 0; redo.length = 0; lastHistoryGroup = null; physicalHistory.clear(); trimHistory();
      }
      engine.reset(); ownTransportStop(() => transport.stop()); pendingResume = false;
      if (fresh) {
        clearDocumentRoutes();
      }
      bindRuntime({ autoplay: false });
      if (fresh) { view?.recording?.(false, recordingViewState(ports.getState())); storageStatus(); }
      if (mayResume()) play(); status(fresh ? 'New project ready.' : 'World rebuilt.'); completed = true; return true;
    } catch (error) {
      if (!ownsOperation(lease)) return false;
      if (runtime() !== previousRuntime) {
        transport.pause(); ports.flush(); suppressPersistence = false;
        acceptWorldEdit(); acceptWorldSettings(candidateSettings);
        status('The rebuilt world is paused after a presentation error. Export a recovery copy before continuing.');
        throw error;
      }
      const restored = rollbackWorldProject(previous, staged, project);
      // Remove only this terrain transaction. Rebase every later accepted edit
      // independently, retaining its Undo boundary instead of collapsing history.
      const rebased = undo.filter(entry => priorHistory.has(entry) || entry !== previous).map(entry => {
        if (priorHistory.has(entry)) return entry;
        const value = rollbackWorldProject(previous, staged, entry);
        historySizes.set(value, historyBytes(entry)); return value;
      });
      const hadConcurrentHistory = undo.some(entry => !priorHistory.has(entry) && entry !== previous);
      syncProject(restored, { history: false, render: false, restoringWorld: true, worldPreparation: true });
      undo.splice(0, undo.length, ...rebased);
      if (!hadConcurrentHistory) redo.splice(0, redo.length, ...previousRedo);
      trimHistory();
      acceptWorldSettings(oldSettings); Object.assign(legacy.settings, oldSettings);
      lastLegacySpeed = legacy.settings.speed;
      ownTransportStop(() => transport.restore(previousTransport)); engine.restore(previousPatterns); pendingResume = true;
      rolledBack = true;
      if (mayResume()) play();
      try { view?.render(); } catch { /* Rollback authority remains recoverable without its presentation. */ }
      throw error;
    } finally { pendingWorldSettings = null; worldBusy = false; finishOperation(lease, completed ? 'committed' : runtime() !== previousRuntime ? 'committed-with-error' : lease.signal.aborted ? 'canceled' : 'failed'); if (deferredPersist && startupCommitted && (completed || rolledBack)) persist(); preferenceHold?.release(); }
  }
  const changesWorld = next => next.procgen.seed !== project.procgen.seed || next.procgen.lanes.length !== project.procgen.lanes.length || next.procgen.lanes.some((lane, index) => lane.worldThemeId !== project.procgen.lanes[index]?.worldThemeId);
  const historyMove = async (from, to) => {
    if (!from.length || pendingHistory || worldBusy) return false;
    cancelInputEdits('history changed');
    const previous = project, next = from.at(-1), movedCost = historyBytes(next), physicalSnapshot = physicalHistory.get(next);
    if (physicalSnapshot) {
      if (causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish the take or use a physical branch before rewinding physical history.');
      beforeRestart(); const controller = new AbortController(); physicalAuthoringAbort = controller; worldBusy = true; let capsule = null;
      const hold = holdBackgroundPersistence();
      try {
        await hold.completion; controller.signal.throwIfAborted();
        capsule = await capturePhysicalHistory(runtime().world, previous, controller.signal); worldBusy = false;
        const loaded = await loadSession(physicalSnapshot, null, { signal: controller.signal, historyRestore: true }); if (!loaded) return false;
        from.pop(); capsule.promote(previous); historySizes.set(previous, movedCost); to.push(previous); trimHistory(); return true;
      } finally { hold.release(); capsule?.discard(); physicalAuthoringAbort = null; worldBusy = false; }
    }
    if (!changesWorld(next)) {
      syncProject(next, { history: false }); from.pop(); historySizes.set(previous, movedCost); to.push(previous); trimHistory(); return true;
    }
    const undoBefore = [...undo], redoBefore = [...redo];
    const transaction = { commands: [], bytes: 0 }; pendingHistory = transaction;
    let committed = false, failure = null;
    try { committed = !!await rebuild({ projectNext: next, seed: next.procgen.seed, history: false }); }
    catch (error) { failure = error; }
    if (disposed) { pendingHistory = null; return false; }
    undo.splice(0, undo.length, ...undoBefore); redo.splice(0, redo.length, ...redoBefore);
    if (committed) { from.pop(); historySizes.set(previous, movedCost); to.push(previous); trimHistory(); }
    syncProject(committed ? next : previous, { history: false, render: false });
    pendingHistory = null;
    for (const { action, historyGroup } of transaction.commands) {
      const reduced = reduceMidiProject(project, action);
      if (!equal(reduced, project)) syncProject(reduced, { historyGroup, render: false });
    }
    view?.render();
    if (failure) throw failure;
    return committed;
  };
  const ensureSoundSeedLab = createSoundSeedLabView => { if (disposed || !resourceBudget || !legacy.local.audio) throw new Error('Sound authoring ownership is unavailable.'); return soundSeedLab ||= createSoundSeedLabView({ document, window, audio: legacy.local.audio, getPlayback: () => physicalPlayback, resourceBudget, jobs: backgroundJobs,
    displayScheduler: view?.displayScheduler, getTargetIdentity: () => ({ documentGeneration, projectRevision, laneId: selected().id }), onOfferTimbreTuningFit: (fit, options) => handlers.offerTimbreTuningFit(fit, options), onPrepareFoundBell: (prepared, options) => handlers.prepareFoundBell(prepared, options), onPrepareGlacierWeather: (prepared, options) => handlers.prepareGlacierWeather(prepared, options),
    getTravelMappings: () => { const lane = project.procgen.lanes.findIndex(value => value.id === selected().id); return (runtime()?.world.physicalAuthoring?.graph?.instruments || []).filter(value => { const a = value.articulation; return value.route === 'local' && (!value.sourceLanes || value.sourceLanes.includes(lane)) && (value.sourceKind === 'ContactSpanBegan' && value.causeKind === 'support' && value.contactTravel?.lifetimeScope === 'contactSpan' || value.sourceKind === 'MotionCommitted' && a?.sustain && a.lifetimeScope === 'actorJourney' && a.metric === 'axis-projection' && ['signedX', 'signedY'].includes(a.orientation) && a.phaseMode === 'direction-reversing'); }); }, onApply: (candidate, options) => handlers.applyInstalledInstrument(candidate, options), onStatus: status }); };
  const getOperationalSnapshot = (output = legacy.local.getOperationalState?.() || legacy.local.getState(), midi = ports.getOperationalState()) => {
    const world = runtime()?.world, laneRuntime = runtime()?.lanes?.getOperationalState?.(), position = transport.getState(), metrics = legacy.getOperationalMetrics?.();
    const identity = JSON.stringify([documentGeneration, projectRevision, editRevision, world?.worldId || null, world?.generation, outputEpoch, midi.routeRevision,
      output.selectedOutputId || output.outputId || null, output.enabled, output.status, position.clockSource, position.clockStatus, state.laneId, !!currentStorageError(), recoveryState, !!stageSession?.active(), startupFailure]);
    const operations = [];
    if (currentOperation) operations.push(createProcgenOperationView({ id: currentOperation.id, kind: currentOperation.kind, phase: currentOperation.signal.aborted ? 'canceling' : currentOperation.phase, cancelable: !currentOperation.signal.aborted, blockingScopes: worldBusy ? ['world-replacement', 'project-io', 'history'] : currentOperation.kind === 'export' ? ['project-export'] : [] }));
    for (const operation of saveOperations.values()) if (operation.documentGeneration === documentGeneration) operations.push(createProcgenOperationView({ id: operation.id, kind: 'save', phase: operation.phase, blockingScopes: ['project-save'] }));
    if (['starting', 'discovering', 'unlocking'].includes(output.status) || ['unlocking', 'starting'].includes(output.audio?.status)) operations.push(createProcgenOperationView({ id: 'output:' + outputEpoch, kind: 'output', phase: 'connecting', blockingScopes: ['output-activation'] }));
    if (physicalPlayback?.pendingInstrumentCount?.() > 0) operations.push(createProcgenOperationView({ id: 'sounds:' + documentGeneration + ':' + projectRevision, kind: 'sound', phase: 'loading-sounds', blockingScopes: ['lane-sound'] }));
    return createProcgenOperationalSnapshot({ identity, documentIdentity: String(documentGeneration), documentRevision: editRevision, operations, simulation: { available: !!world && !startupFailure, preparing: !startupFailure && (worldBusy || !world && !startupCommitted), failure: startupFailure,
      canStartFresh: !!document.getElementById('procgenStartupFresh'),
      paused: laneRuntime?.paused ?? (world?.timer?.speedFactor === 0 || (legacy.isPaused?.() ?? !position.playing)), requestedSpeed: legacy.settings.speed,
      achievedTicksPerSecond: metrics && world && metrics.generation === world.generation ? metrics.achievedTicksPerSecond : null, measurementTime: metrics?.observedAt, tickDurationMs: world?.timer?.TIME_PER_FRAME_MS },
    transport: position, output, midi, physical: physicalPlayback?.operationalState?.() || null, lanes: project.procgen.lanes,
    storage: { error: currentStorageError() }, recovery: { state: recoveryState, error: recoveryError, lessonAvailable: operationalLessonAvailable }, stage: !!stageSession?.active() });
  };
  const reportStartupFailure = error => {
    if (disposed || startupCommitted) return false;
    startupFailure = String(error?.message || 'The initial world could not be prepared.').slice(0, 200); view?.refreshOperational?.(); return true;
  };
  const expressionTarget = (event, { requireSelected = true, output = null, midi = null } = {}) => {
    if (disposed || !event || !['sustain', 'bend', 'pressure'].includes(event.type)) return null;
    const lane = event.laneId ? procgenLane(project.procgen.lanes, event.laneId) : selected();
    if (!lane || requireSelected && lane.id !== selected().id) return null;
    const channel = event.channel ?? lane.channel;
    if (!Number.isInteger(channel) || channel < 1 || channel > 16 || event.laneId && (event.laneId !== lane.id || channel !== lane.channel || (event.outputId ?? null) !== (lane.outputId ?? null))) return null;
    output ||= legacy.local.getOperationalState?.() || legacy.local.getState(); midi ||= ports.getOperationalState();
    const outputId = event.outputId || lane.outputId || output.outputId || output.selectedOutputId || midi.noteOutputId || null;
    const route = midi.outputRoutes.find(value => value.outputId === outputId), key = JSON.stringify([documentGeneration, lane.id, output.selectedBackend,
      output.outputGeneration ?? null, outputId, route?.connectionEpoch ?? null, channel, 'owned-channel-expression', event.type]);
    if (key.length > 1024) return null;
    return Object.freeze({ key, parameter: event.type, outputId, channel, endpointEpoch: route?.connectionEpoch ?? null,
      endpointName: route?.name || output.selectedOutputName || outputId || 'No MIDI destination', available: route?.active === true });
  };
  /** @param {string} laneId */
  const actorTimbreSource = laneId => {
    const lane = procgenLane(project.procgen.lanes, laneId), definition = getSupportedInstrumentDefinition(lane?.instrumentRef);
    const selection = worldInspector?.getState().selection, world = runtime()?.world;
    if (disposed || worldBusy || pendingHistory || !definition?.variation || !selection || !world ||
        selection.worldId !== world.worldId || selection.generation !== world.generation || selection.actorId == null) return null;
    const identity = { worldId: world.worldId, generation: world.generation, actorId: selection.actorId };
    const lock = actorTimbreLocksFor(project.procgen.actorTimbreLocks, identity)?.find(value => value.patchId === definition.id && value.patchRevision === definition.revision) || null;
    if (!lock && (selection.finalReason || !renderer()?.actorVisibility?.actorById(selection.actorId))) return null;
    return { lane, definition, identity, lock };
  };
  /** @param {string} laneId */
  const actorTimbreLockState = laneId => {
    const source = actorTimbreSource(laneId);
    return Object.freeze({ available: !!source, locked: !!source?.lock, actorId: source?.identity.actorId ?? null,
      reason: source ? 'Identity offsets for this actor and sound stay fixed through future timbre rerolls. Strike variation stays event-owned.' : 'Select a current visible actor to lock its identity for this sound.',
      count: project.procgen.actorTimbreLocks?.length || 0 });
  };
  /** @param {string} laneId @param {boolean} locked */
  const lockActorTimbre = (laneId, locked) => {
    if (typeof locked !== 'boolean') throw new Error('Choose an explicit actor identity lock state.');
    if (stageSession?.active()) return stageSession.reject();
    const source = actorTimbreSource(laneId);
    if (!source || causalTakeStart || causalTakeStop || physicalAuthoringAbort || soundTransactions.diagnostics().active || macroGestures.diagnostics().active) throw new Error('Finish the current gesture and select a current actor before changing its timbre lock.');
    if (!!source.lock === locked) return false;
    const previous = project.procgen.actorTimbreLocks || [];
    const locks = locked ? [...previous, validateActorTimbreLock({ version: 1, ...source.identity, patchId: source.definition.id, patchRevision: source.definition.revision,
      seed: source.lane.instrumentControls?.variationSeed ?? source.definition.variation.seed,
      amount01: source.lane.instrumentControls?.variationAmount01 ?? source.definition.variation.amount01 })] : previous.filter(value => value !== source.lock);
    const result = dispatch({ type: 'procgen/actorTimbreLocks', locks });
    if (!result || result === false) throw new Error('The actor timbre lock was not admitted.');
    status(locked ? 'Actor identity locked for this sound at future onsets.' : 'Actor identity unlocked for future onsets.'); return true;
  };
  /** @param {string} laneId */
  const clearActorTimbreLocks = laneId => {
    if (stageSession?.active()) return stageSession.reject();
    const definition = getSupportedInstrumentDefinition(procgenLane(project.procgen.lanes, laneId)?.instrumentRef);
    if (disposed || worldBusy || pendingHistory || !definition || causalTakeStart || causalTakeStop || physicalAuthoringAbort || soundTransactions.diagnostics().active || macroGestures.diagnostics().active) throw new Error('Finish the current operation before clearing sound identity locks.');
    const previous = project.procgen.actorTimbreLocks || [], key = actorTimbrePatchKey({ patchId: definition.id, patchRevision: definition.revision });
    const locks = previous.filter(value => actorTimbrePatchKey(value) !== key);
    if (locks.length === previous.length) return false;
    return dispatch({ type: 'procgen/actorTimbreLocks', locks }) !== false;
  };
  const handlers = {
    actorTimbreLockState, lockActorTimbre, clearActorTimbreLocks,
    laneMeterAvailable: laneId => procgenLane(project.procgen.lanes, laneId)?.mode !== 'pattern' && physicalPlayback?.operationalState().audioEnabled === true,
    readLaneMeter: laneId => physicalPlayback?.readLaneMeter(laneId),
    closeLaneMeter: () => physicalPlayback?.closeLaneMeter(),
    selectedSoundActor: () => {
      const selection = worldInspector?.getState().selection, world = runtime()?.world;
      return selection?.actorId != null && world && selection.worldId === world.worldId && selection.generation === world.generation
        ? { actorId: selection.actorId, worldId: world.worldId, generation: world.generation } : null;
    },
    selectedSoundSources: () => ({ buildId: operationalExecution.buildId,
      context: legacy.local.audio?.getAudioRuntimeObservation?.(),
      sampleRate: legacy.local.audio?.getAudioContext?.()?.sampleRate, renderers: physicalPlayback?.soundReportSources() || [] }),
    laneDisplayState(laneIds) {
      laneDisplayEvidence.setLanes(laneIds);
      const output = legacy.local.getOperationalState?.() || legacy.local.getState(), midi = ports.getOperationalState();
      const operational = getOperationalSnapshot(output, midi), sourceKey = laneDisplaySource(), hasParameters = midiParameterEvidence.hasRecords();
      return laneIds.map(laneId => {
        const lane = procgenLane(project.procgen.lanes, laneId); if (!lane) return null;
        let parameter = null;
        if (hasParameters) for (const type of ['sustain', 'bend', 'pressure']) {
          const target = expressionTarget({ type, laneId, channel: lane.channel, outputId: lane.outputId }, { requireSelected: false, output, midi });
          const value = target && midiParameterEvidence.read(target);
          if (value?.revision && (!parameter || value.revision > parameter.revision)) parameter = value;
        }
        return { lane, revision: projectRevision, simulation: operational.simulation, operational, mix: physicalPlayback?.laneMixView(laneId) || null, evidence: laneDisplayEvidence.read(laneId, sourceKey), parameter };
      }).filter(Boolean);
    },
    operationalState: () => getOperationalSnapshot(),
    audioRuntimeState: () => {
      const snapshot = legacy.local.audio?.getAudioRuntimeSettingsState?.(); if (!snapshot) return null;
      const world = runtime()?.world, physical = physicalPlayback?.latencyState({ contextEpoch: snapshot.observation?.contextEpoch ?? null, correlate: document.visibilityState === 'visible' }) || null;
      return Object.freeze({ ...snapshot, breakdown: createAudioLatencyBreakdown({ observation: snapshot.observation, observedAtHostMs: now(),
        tickDurationMs: world?.timer?.TIME_PER_FRAME_MS, speed: world?.timer?.speedFactor, paused: !transport.getState().playing,
        physical, masterLookaheadMs: snapshot.masterLookaheadMs }) });
    },
    configureAudioWorkload: profile => {
      const audio = legacy.local.audio;
      if (!audio?.configureWorkloadProfile || disposed || worldBusy || transport.getState().playing || causalTake || causalTakeStart || causalTakeStop ||
          soundTransactions.diagnostics().active || masterCapture?.state().capture?.state === 'recording')
        return { status: 'rejected', reason: 'pause-performance' };
      const receipt = audio.configureWorkloadProfile(profile);
      view?.refreshOperational?.(); return receipt;
    },
    configureAudioRuntime: safe(/** @param {import('../../midi-ui/AudioRuntimeContracts.js').AudioRuntimeConfigInput} input */ async input => {
      const audio = legacy.local.audio;
      if (!audio?.configureAudioRuntime || !audio.getAudioRuntimeConfig) return false;
      const result = await audio.configureAudioRuntime({ ...audio.getAudioRuntimeConfig(), ...input }); view?.refreshOperational?.(); return result;
    }),
    chooseAudioOutput: safe(async () => { const result = await legacy.local.audio?.chooseAudioOutput?.(); view?.refreshOperational?.(); return result; }),
    resetAudioLatency: () => legacy.local.audio?.resetAudioLatencyStatistics?.() || false,
    cancelOperation(id) {
      const lease = currentOperation;
      if (!lease || lease.id !== id || lease.signal.aborted || lease.phase === 'committing') return false;
      lease.controller.abort(); if (lease.kind === 'select-session') { view?.retireProjectPicker?.(); finishOperation(lease); }
      view?.refreshOperational?.(); return true;
    },
    recoverOperational: async (action, identity) => {
      const current = getOperationalSnapshot();
      if (disposed || identity !== current.identity || action !== current.recoveryAction.id) { status('Operational state changed. Review the current action.'); return false; }
      if (action === 'discover') return legacy.local.discover?.();
      if (action === 'listen' || action === 'activate') return legacy.local.start();
      if (action === 'take-over-output') return legacy.local.takeOverPerformance?.() ?? false;
      if (action === 'export') return handlers.export();
      if (action === 'play') return handlers.stagePlay();
      if (action === 'exit-stage') return handlers.stageExit();
      if (action === 'startup-fresh') { const control = document.getElementById('procgenStartupFresh'); if (!control) return false; control.click(); return true; }
      if (action === 'review-output' || action === 'review-backend') {
        const control = document.getElementById(action === 'review-output' ? 'procgenMidiDevice' : 'procgenOutput'); if (control) view.revealGlobalControl?.(control); control?.focus?.({ preventScroll: true }); return !!control;
      }
      if (action === 'inspect-midi' || action === 'inspect-clock') { state.tab = 'MIDI'; view.openInspector(); return true; }
      if (action === 'inspect-physical' || action === 'inspect-mix') { state.tab = action === 'inspect-mix' ? 'Lane' : selected().mode === 'pattern' ? 'Lane' : 'Physical'; view.openInspector(); return true; }
      if (action === 'lesson') { await openPerformanceScenes({ showBrowser: false }); if (disposed || getOperationalSnapshot().identity !== identity) return false;
        if (!physicalLessonView || !physicalLessonDefaultId) throw new Error('No installed isolated lesson is available. The current world is unchanged.');
        physicalLessonView.open(physicalLessonDefaultId); return true; }
      return false;
    },
    clearSolos: () => {
      if (!project.procgen.lanes.some(lane => lane.solo)) return;
      if (!Number.isSafeInteger(project.procgen.revision + 1)) throw new Error('Project revision exhausted.');
      syncProject(markCanonicalMidiProject({ ...project, procgen: { ...project.procgen, revision: project.procgen.revision + 1, lanes: project.procgen.lanes.map(lane => lane.solo ? { ...lane, solo: false } : lane) } }));
    },
    openCausalAudioRender: safe(async (options = {}) => {
      const takeId = selectedCausalTakeId || lastCausalTake?.takeId;
      if (disposed || !resourceBudget || !takeId || causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish and select a saved causal take before rendering its intent.');
      const generation = documentGeneration;
      const factory = await toolGate.open('Take render', () => import('../../midi-ui/CausalTakeAudioRenderView.js'), module => module);
      if (!factory) return false;
      const { createCausalTakeAudioRenderView } = factory;
      await causalWorkbench?.releaseComparisonCache();
      if (disposed || causalTake || causalTakeStart || causalTakeStop || generation !== documentGeneration || takeId !== (selectedCausalTakeId || lastCausalTake?.takeId)) throw new Error('The selected take changed while releasing comparison resources.');
      const journal = causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs });
      causalAudioRender ||= createCausalTakeAudioRenderView({ document, window, journal, resourceBudget, jobs: backgroundJobs, onClose: () => { if (!disposed && physicalScore) view?.renderInspector?.(); },
        audio: legacy.local.audio, onPrelisten: () => handlers.openPrelistenMonitor(),
        getMaterialProvider: () => legacy.local.audio?.getSoundMaterialProvider(),
        getSavedRack: () => project.procgen.effectRack || null,
        beforeRealtimePrint: async () => {
          if (disposed || worldBusy || pendingHistory || physicalAuthoringAbort || state.recording || masterCapture?.state().capture?.unresolvedOwnership || ['preparing', 'recording', 'stopping'].includes(masterCapture?.state().capture?.state) || causalTake || causalTakeStart || causalTakeStop || ownedCausalArm || simulationWorkbench?.state().active || simulationWorkbench?.state().busy) throw new Error('Finish capture and park the isolated worker before stopping live browser output for an explicit real-time print.');
          transport.pause(); return Object.freeze({ paused: true, documentGeneration, source: 'explicit-real-time-print;live-browser-output-stop-authorized' });
        },
        onHarvest: source => handlers.harvestSoundSeed(source), displayScheduler: view?.displayScheduler, onStatus: status }); await causalAudioRender.open({ takeId, expected: options && typeof options === 'object' && 'expected' in options ? options.expected : null, instrumentRef: selected().instrumentRef || null, timbreTuningPairs: options && typeof options === 'object' && 'timbreTuningPairs' in options ? options.timbreTuningPairs : null });
    }),
    openPrelistenMonitor() {
      if (disposed || !legacy.local.audio) return;
      prelistenMonitor ||= createPrelistenMonitor({ document, audio: legacy.local.audio, displayScheduler: view?.displayScheduler,
        home: document.getElementById('procgenStudioFooter') || document.body, onStatus: status });
      if (stageSession?.active() && view?.stageMonitor) { view.stageMonitor.open = true; prelistenMonitor.mount(view.stageMonitor); }
      else prelistenMonitor.mountHome();
      return prelistenMonitor;
    },
    timbreTuningSource,
    timbreTuningBenchState: () => timbreTuningBench?.state() || null,
    openTimbreTuningBench: async recipe => (await getTimbreTuningBench()).open(recipe),
    editTimbreTuningDraft: raw => timbreTuningBench?.edit(raw),
    invalidateTimbreTuningAnalysis: () => timbreTuningBench?.invalidateAnalysis(),
    analyzeTimbreTuningDraft: options => timbreTuningBench?.analyze(options),
    prepareTimbreTuningPair: options => timbreTuningBench?.prepare(options),
    commitTimbreTuningPair: () => timbreTuningBench?.commit(),
    prepareGlacierWeather: async (prepared, { signal = null, isCurrent = () => true } = {}) => {
      signal?.throwIfAborted(); const identity = sceneBaseIdentity(), workspace = createOwnedResourceReservation({ budget: resourceBudget, owner: 'glacier-weather-source', kind: 'captured-weather-scene-reference-handoff', category: 'candidate', bytes: 2 * 1048576 });
      try {
        await openPerformanceScenes({ showBrowser: false }); signal?.throwIfAborted(); if (disposed || !isCurrent() || sceneBaseIdentity() !== identity) throw new Error('The captured weather source or document changed.');
        const rows = await sceneCatalog.addGlacierWeather(prepared, { signal }); signal?.throwIfAborted(); if (disposed || !isCurrent() || sceneBaseIdentity() !== identity) throw new Error('The document changed before the weather palette was selected.');
        sceneBrowser.open({ sceneId: rows[0].id }); return rows;
      } finally { workspace.release(); }
    },
    prepareFoundBell: async (prepared, { signal = null, isCurrent = () => true } = {}) => {
      signal?.throwIfAborted();
      const identity = sceneBaseIdentity(), parent = [...(prepared.contract?.ancestry || [])].reverse().find(entry => entry.originKind === 'OFFLINE REVOICE');
      if (!parent?.takeId) throw new Error('Found Bell needs a frozen revoice of its saved one-contact source take. General fitted-body authoring remains available for other material.');
      const journal = causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs }), workspace = createOwnedResourceReservation({ budget: resourceBudget, owner: 'found-bell-source-proof', kind: 'one-contact-source-query-and-retained-receipt', category: 'candidate', bytes: 4 * 1048576 }); let metadata = null, source = null;
      try {
        const { prepareFoundBellSourceReceipt } = await import('../../../midi/content/FoundBellSourceReceipt.js');
        metadata = await borrowCausalTake(journal, parent.takeId, { signal }); source = await querySoundOnlyRevoiceOwned({ journal, resourceBudget, jobs: backgroundJobs, takeId: parent.takeId, takeRevision: parent.takeRevision, soundPatch: { id: 'found-bell-source-inspection', revision: 1 }, executionEpoch: 'found-bell-source-inspection', limit: 8192, maxIntents: 32768, maxBytes: 4 * 1048576, signal });
        signal?.throwIfAborted(); if (disposed || !isCurrent() || sceneBaseIdentity() !== identity) throw new Error('The document changed during Found Bell source inspection.');
        const receipt = await prepareFoundBellSourceReceipt({ contract: prepared.contract, manifest: metadata.value, revoice: source.value });
        await openPerformanceScenes({ showBrowser: false }); signal?.throwIfAborted(); if (disposed || !isCurrent() || sceneBaseIdentity() !== identity) throw new Error('The document changed during Found Bell assembly.');
        const row = await sceneCatalog.addFoundBell(prepared, receipt, { signal }); signal?.throwIfAborted(); if (disposed || !isCurrent() || sceneBaseIdentity() !== identity) throw new Error('The document changed before the Found Bell lesson was selected.');
        sceneBrowser.open({ sceneId: row.id }); return row;
      } finally { let failure = null; for (const loan of [source, metadata]) if (loan) { try { retireCausalRead(loan); } catch (error) { failure ||= error; } } workspace.release(); if (failure) throw failure; }
    },
    offerTimbreTuningFit: async (fit, options) => {
      const owner = await getTimbreTuningBench(), source = timbreTuningSource();
      if (!source.lane || source.lane.mode === 'pattern') throw new Error('Select a physical voice before offering a fitted paired spectrum.');
      if (stageSession?.active() || options?.isCurrent?.() === false) throw new Error('Return to the current Seed Lab fit before opening Spectrum.');
      const result = await owner.offerFit(fit, options);
      if (disposed || options?.isCurrent?.() === false) return null;
      state.tab = 'Spectrum'; view?.openInspector(); view?.focusOfferedFit?.(); return result;
    },
    revealTimbreTuningFit: () => {
      const reference = timbreTuningBench?.state().draft?.fitSources?.[0]?.fitRef;
      if (!reference) throw new Error('The selected paired draft has no retained source-fit revision.');
      return toolGate.open('Sound seed lab', () => import('../../midi-ui/SoundSeedLabView.js'),
        ({ createSoundSeedLabView }) => {
          const bench = timbreTuningBench?.state();
          if (bench?.busy || bench?.stale || bench?.draft?.fitSources?.[0]?.fitRef.hash !== reference.hash || stageSession?.active())
            throw new Error('The reviewed source changed. Return to the current fitted spectrum.');
          const shown = ensureSoundSeedLab(createSoundSeedLabView).revealReviewedFit(reference);
          if (shown) view?.dock?.choose('perform', { focus: false });
          return shown;
        });
    },
    compareTimbreTuningTake: async () => {
      const bench = timbreTuningBench?.state();
      if (!bench?.canCommit || !bench.baseline || !bench.prepared?.set) throw new Error('Load a saved source pair, record/select its take, then prepare a proposed pair before fixed-take A/B.');
      return handlers.openCausalAudioRender({ timbreTuningPairs: { sourceSet: bench.baseline, targetSet: bench.prepared.set } });
    },
    prepareBentLadder: async () => {
      await openPerformanceScenes({ showBrowser: false }); const reference = sceneCatalog?.registry.findSupported({ id: 'bent-ladder.harmonic' });
      if (!reference) throw new Error('The pinned sparse-spectrum Bent Ladder score is unavailable in this build.');
      sceneBrowser.open({ sceneId: reference.id }); const result = await sceneLoader.prepare();
      status('Bent Ladder harmonic pair prepared for review. Load it explicitly, record one empty-boundary take, then prepare a stretched Spectrum / Tuning draft for fixed-take A/B.'); return result;
    },
    restoreTimbreTuningBaseline: () => timbreTuningBench?.restoreBaseline(),
    cancelTimbreTuningBench: () => timbreTuningBench?.cancel(),
    physicalMusicSource() { const world = runtime()?.world; if (!world) return null; const population = world.population, gesture = population.releaseGesture;
      return { worldId: world.worldId, generation: world.generation, tick: world.tickIndex, width: world.width, height: world.height, leftEdgeX: world.leftEdgeX, graph: project.procgen.physicalGraph, junctions: world.physicalJunctions.definitions.map(definition => ({ id: definition.id, revision: definition.revision, configurations: definition.configurations.map(configuration => configuration.id) })),
        actorIds: world.actors.filter(actor => !actor.removed && !actor.disabled && !actor.failureReason && !actor.terminalReason).map(actor => actor.id), assists: world.assists,
        finiteCrew: !world.cohorts || !population.pendingReleaseGesture && !population.adaptive && (gesture?.paused === true || population.gestureRun?.remaining === 0),
        tickDurationMs: 60 / transport.getState().nominalSpeed, bpm: transport.getState().bpm };
    },
    preparePhysicalMusicStarter: async () => {
      await openPerformanceScenes({ showBrowser: false }); const reference = sceneCatalog?.registry.findSupported({ id: 'physical-composition.two-walls' });
      if (!reference) throw new Error('The bound two-wall starter is unavailable in this build.');
      sceneBrowser.open({ sceneId: reference.id }); const result = await sceneLoader.prepare();
      status('Two-wall starter prepared for review. Apply it explicitly in Scenes, then Run until both ordinary entrants have landed, Pause and return to Compose.'); return result;
    },
    preparePhysicalMusicAudition: preparePhysicalAudition,
    physicalMusicAuditionState: () => {
      const owner = physicalAudition; if (!owner) return null;
      const player = owner.cue?.state();
      return { active: !!owner.cue, candidateId: owner.id, current: auditionCurrent(owner), manifest: owner.cue?.manifest,
        phase: owner.closing ? 'closing' : !player ? 'rendering' : player.playing ? 'running' : player.active ? player.phase : 'paused',
        busy: !!owner.closing || !player || player.active && !player.playing };
    },
    runPhysicalMusicAudition: () => {
      const owner = physicalAudition;
      if (!owner?.cue || !auditionCurrent(owner)) throw new Error('Prepare the current verified candidate first.');
      return owner.cue.play();
    },
    stopPhysicalMusicAudition: closePhysicalAudition,
    physicalMusicStudyState: () => physicalMusicStudyWorkbench?.state() || null,
    startPhysicalMusicStudy: input => {
      if (physicalAudition) throw new Error('Close the current branch audition first.');
      return getPhysicalMusicStudyWorkbench().start(input);
    },
    startPhysicalCounterfactual: async request => { const identity = physicalMusicSourceIdentity(), { compilePhysicalCounterfactualRequest } = await import('./PhysicalCounterfactual.js');
      if (disposed || physicalAudition || physicalMusicSourceIdentity() !== identity) throw new Error('Close private audio and keep the comparison source unchanged.');
      const compiled = compilePhysicalCounterfactualRequest(request); return getPhysicalMusicStudyWorkbench().start({ ...compiled, mode: 'comparison' });
    },
    cancelPhysicalMusicStudy: () => physicalMusicStudyWorkbench?.cancel(),
    selectPhysicalMusicCandidate: id => {
      const result = getPhysicalMusicStudyWorkbench().select(id);
      if (physicalAudition && !auditionCurrent(physicalAudition)) void closePhysicalAudition().catch(error => status(error.message));
      return result;
    },
    applyPhysicalMusicCandidate: async () => {
      const before = physicalMusicStudyWorkbench?.state();
      if (physicalAudition) await closePhysicalAudition();
      const after = physicalMusicStudyWorkbench?.state();
      if (!before?.canApply || after?.study !== before.study || after?.selectedId !== before.selectedId) throw new Error('Review the current selection again before Apply.');
      return getPhysicalMusicStudyWorkbench().apply();
    },
    discardPhysicalMusicStudy: async () => { if (physicalAudition) await closePhysicalAudition(); return physicalMusicStudyWorkbench?.discard(); },
    exportPhysicalMusicStudyReport: async () => {
      const owner = getPhysicalMusicStudyWorkbench(), source = owner.state(), report = owner.report(); let computed = null;
      try { computed = await backgroundJobs.compute({ kind: 'encode-canonical-json', ownerId: 'physical-music-study-export', ownerEpoch: documentGeneration,
        sourceRevision: report.sourceIdentity?.baseContinuationHash || report.partial?.baseContinuationHash || report.base.physicalHash, inputBytes: 0, estimatedPeakBytes: 64 * 1048576, maxBytes: 8 * 1048576, budgetAdapter: resourceBudget,
        isCurrent: () => !disposed && owner.state().study === source.study && owner.state().partial === source.partial, prepareInput: () => report });
      const artifact = prepareDownload({ bytes: new TextEncoder().encode(computed.value), filename: 'physical-music-study.json', type: 'application/json',
        sourceRef: 'physical-study:' + (report.sourceIdentity?.baseContinuationHash || report.partial?.baseContinuationHash || report.base.physicalHash), formatVersion: 'lemmings-physical-music-study-report/v1' });
      deliverPrepared(); return artifact.metadata();
      } finally { computed?.release(); }
    },
    acousticOverlayMap: () => runtime()?.world?.physicalAuthoring?.graph?.acousticMap || null,
    acousticFieldState: options => physicalPlayback?.spatialState(options) || null,
    openAcousticFields() {
      return toolGate.open('Acoustic fields', () => import('./AcousticFieldEditor.js'), ({ createAcousticFieldEditor }) => {
        const identity = () => ({ documentEpoch: documentGeneration, worldId: runtime()?.world?.worldId || null, generation: runtime()?.world?.generation ?? null, graphRevision: project.procgen.physicalGraph.revision, laneId: selected().id });
        acousticFieldEditor ||= createAcousticFieldEditor({ document, window, getGraph: () => project.procgen.physicalGraph, getWorld: () => runtime()?.world, getRenderer: renderer, getIdentity: identity, getLaneIndex: () => project.procgen.lanes.indexOf(selected()), getSpatialState: () => physicalPlayback?.spatialState({ includeSources: true }) || null, onOpenMaterialLibrary: () => handlers.openSoundLibrary(), resourceBudget, displayScheduler: view?.displayScheduler, onStatus: status,
          commit: command => {
            if (command?.schema !== 'lemmings-draft-field-edit/v1' || command.fieldKind !== 'acoustic-zone' || JSON.stringify(command.source) !== JSON.stringify(identity())) throw new Error('The acoustic field source changed. Reload before applying.');
            if (worldBusy || pendingHistory || stageSession?.active() || physicalAuthoringAbort) throw new Error('Finish the current score operation before editing acoustic fields.');
            const graph = project.procgen.physicalGraph, previous = graph.acousticMap, next = validateAcousticMap(command.map), content = value => { if (!value) return null; const { revision, ...rest } = value; return canonicalDataText(rest, { maxBytes: 131072, maxNodes: 16384 }).text; };
            const zones = next.zones.map(zone => { const prior = previous?.zones.find(value => value.zoneId === zone.zoneId); return { ...zone, revision: prior ? content(zone) === content(prior) ? prior.revision : prior.revision + 1 : 1 }; }), proposed = { ...next, zones }, acousticMap = previous && content(proposed) === content(previous) ? previous : validateAcousticMap({ ...proposed, revision: previous?.id === next.id ? previous.revision + 1 : 1 });
            let instruments = graph.instruments; if (command.mapping) { if (!instruments.some(instrument => instrument.id === command.mapping.mappingId)) throw new Error('The physical mapping was removed.'); const attachment = validateSpatialAttachment(command.mapping.attachment); instruments = instruments.map(instrument => instrument.id === command.mapping.mappingId ? { ...instrument, spatialAttachment: attachment } : instrument); }
            if (dispatch({ type: 'procgen/physicalGraph', graph: { ...graph, revision: graph.revision + 1, acousticMap, instruments } }) === false) throw new Error('The acoustic field edit was not applied.');
          } }); acousticFieldEditor.open();
      });
    },
    openPhysicalScene() {
      return toolGate.open('Physical scene', () => import('./PhysicalDomainEditor.js'), ({ createPhysicalDomainEditor }) => {
        physicalDomainEditor ||= createPhysicalDomainEditor({ document, resourceBudget,
          getTake: () => ({ trackTakeRead, takeId: selectedCausalTakeId || lastCausalTake?.takeId, journal: causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs }) }),
          getOwner: () => documentGeneration, getGraph: () => project.procgen.physicalGraph, saveGraph: graph => dispatch({ type: 'procgen/physicalGraph', graph }), getInspection: () => ({ graphRevision: project.procgen.physicalGraph.revision, motifs: physicalPlayback?.engine.diagnostics().motifs, feedback: physicalFeedback?.diagnostics(), terrainRevision: runtime()?.world?.terrainRevision ?? null, preparedSurfaces: physicalPlayback?.engine.diagnostics().preparedSurfaces, bodyBindings: physicalPlayback?.preparedSurfaceBodies(), swarm: physicalPlayback?.engine.diagnostics().swarm, cargo: physicalPlayback?.engine.diagnostics().cargo, physical: physicalPlayback?.engine.physicalAnalysis() }), onStatus: status }); physicalDomainEditor.open();
      });
    },
    openPhysicalFeedback() {
      return toolGate.open('Feedback', () => import('./PhysicalFeedbackView.js'), ({ createPhysicalFeedbackView }) => {
        physicalFeedbackView ||= createPhysicalFeedbackView({ document, getOwner: () => documentGeneration, getGraph: () => project.procgen.physicalGraph, getState: () => physicalFeedback?.diagnostics(), save: feedback => dispatch({ type: 'procgen/physicalGraph', graph: { ...project.procgen.physicalGraph, revision: project.procgen.physicalGraph.revision + 1, feedback } }), arm: () => handlers.armPhysicalFeedback(), disarm: () => physicalFeedback?.disarm(), mute: (id, muted) => physicalFeedback?.muteLayer(id, muted), capture: input => handlers.captureInterventionLayer(input), onStatus: status }); physicalFeedbackView.open();
      });
    },
    armPhysicalFeedback() { if (!physicalFeedback || worldBusy || pendingHistory || physicalAuthoringAbort) throw new Error('No writable live physical world.'); if (!Number.isSafeInteger(++feedbackEpoch)) throw new Error('Feedback epoch exhausted.'); return physicalFeedback.arm({ mode: 'live', epoch: `live:${documentGeneration}:${runtime().world.generation}:${runtime().world.tickIndex}:${feedbackEpoch}` }); },
    disarmPhysicalFeedback: () => physicalFeedback?.disarm(),
    captureInterventionLayer(input) { if (!physicalFeedback) throw new Error('No physical command capture owner.'); const graph = project.procgen.physicalGraph, layer = physicalFeedback.capture(input), feedback = graph.feedback || { version: 1, conductors: [], layers: [] }; dispatch({ type: 'procgen/physicalGraph', graph: { ...graph, revision: graph.revision + 1, feedback: { ...feedback, layers: [...feedback.layers.filter(value => value.id !== layer.id), layer] } } }); return layer; },
    openReleaseGestures() {
      return toolGate.open('Release gestures', () => import('./ReleaseGestureView.js'), ({ createReleaseGestureView }) => {
        releaseGestureView ||= createReleaseGestureView({ document, getOwner: () => documentGeneration, displayScheduler: view?.displayScheduler, getProject: () => project, getState: () => ({ population: runtime()?.world?.population.snapshot(), pending: (runtime()?.world?.interventionState.pending || []).filter(command => command.kind === 'set-release-gesture').map(command => ({ id: command.id, applyAtTick: command.applyAtTick })) }), save: gesture => dispatch({ type: 'procgen/releaseGesture', gesture: { ...gesture, revision: Math.max(gesture.revision, project.procgen.releaseGesture?.id === gesture.id ? project.procgen.releaseGesture.revision : 0) + 1 } }), perform: gesture => handlers.performReleaseGesture(gesture), cancel: () => handlers.cancelReleaseGestures(), onStatus: status }); releaseGestureView.open();
      });
    },
    performReleaseGesture(input) {
      const world = runtime()?.world; if (!world || worldBusy || pendingHistory || physicalAuthoringAbort) throw new Error('Wait for an available physical command boundary.');
      const current = world.population.pendingReleaseGesture || world.population.releaseGesture, revision = Math.max(input.revision, current?.id === input.id ? current.revision : 0) + 1, gesture = validateReleaseGesture({ ...input, revision }, world.laneCount);
      if (!Number.isSafeInteger(++releaseGestureSerial)) throw new Error('Release gesture identity exhausted.');
      const command = { id: `release:${world.generation}:${world.tickIndex}:${releaseGestureSerial}`, kind: 'set-release-gesture', origin: 'manual', target: { generation: world.generation }, parameters: { gesture } }, proposal = world.prepareIntervention(command);
      if (causalTake && causalTake.recordIntervention(command, proposal.outcome, { tick: world.tickIndex, generation: world.generation }).status !== 'accepted') throw new Error('Take could not admit the release gesture.');
      return proposal.commit();
    },
    performCavityEdit({ scene, world: sourceWorld, controlId, value }) {
      const world = runtime()?.world;
      if (!world || sourceWorld !== world || scene !== project.procgen.sceneOrigin?.manifest || worldBusy || pendingHistory || physicalAuthoringAbort || causalTakeStart || causalTakeStop || stageSession?.active()) throw new Error('Review the current writable chamber before editing it.');
      if (!Number.isSafeInteger(++cavityEditSerial)) throw new Error('Chamber edit identity exhausted.');
      const command = prepareCavityGeometryControl({ scene, world, controlId, value, transactionId: 'cavity:' + world.generation + ':' + world.tickIndex + ':' + cavityEditSerial }), proposal = world.prepareIntervention(command);
      if (causalTake && causalTake.recordIntervention(command, proposal.outcome, { tick: world.tickIndex, generation: world.generation }).status !== 'accepted') throw new Error('Take could not admit the chamber edit.');
      const receipt = proposal.commit(); if (receipt.status !== 'queued') throw new Error(receipt.reason || 'The chamber edit was not admitted.'); return Object.freeze({ ...receipt, transactionId: command.transactionId });
    },
    cancelReleaseGestures() { const world = runtime()?.world; if (!world || worldBusy || pendingHistory || physicalAuthoringAbort) return { cancelled: 0 }; let cancelled = 0; for (const command of [...world.interventionState.pending]) if (command.kind === 'set-release-gesture') { if (causalTake && causalTake.recordInput({ version: 1, kind: 'intervention-cancel', commandId: command.id }, { tick: world.tickIndex, generation: world.generation }).status !== 'accepted') throw new Error('Take could not admit cancellation.'); if (world.cancelIntervention(command.id, 'release-user-cancelled')) cancelled++; } return { cancelled, alreadyAdmittedCohortsUnchanged: true }; },
    openPhysicalAuthoring() {
      return toolGate.open('Terrain and fragments', () => import('./PhysicalAuthoringView.js'), ({ createPhysicalAuthoringView }) => {
        physicalAuthoringView ||= createPhysicalAuthoringView({ document, resourceBudget, displayScheduler: view?.displayScheduler, getWorld: () => runtime()?.world, getProject: () => project, getAnalysis: () => physicalPlayback?.engine.physicalAnalysis(),
          previewTerrain: input => handlers.previewTerrainAuthoring(input), applyTerrain: input => handlers.applyTerrainAuthoring(input), captureFragment: input => handlers.capturePhysicalFragment(input),
          getProjection: () => renderer()?.presentation?.getSnapshot?.(), rehearseFragment: (id, options) => handlers.rehearsePhysicalFragment(id, options),
          previewFragment: (id, options) => handlers.previewPhysicalFragment(id, options), placeFragment: (id, options) => handlers.placePhysicalFragment(id, options),
          saveFragments: fragments => dispatch({ type: 'procgen/fragments', fragments }), detachFragment: instanceId => dispatch({ type: 'procgen/detachFragment', instanceId }), cancelPending: () => physicalAuthoringAbort?.abort(), discardPhysicalHistory: () => handlers.discardPhysicalHistory(), onStatus: status });
        physicalAuthoringView.open();
      });
    },
    discardPhysicalHistory() {
      if (worldBusy || physicalAuthoringAbort || pendingHistory) throw new Error('Finish the physical history operation first.');
      for (const stack of [undo, redo]) { const index = stack.findLastIndex(entry => physicalHistory.get(entry)); if (index >= 0) { historyDropped += index + 1; stack.splice(0, index + 1); } }
      physicalHistory.clear(); trimHistory(); return { status: 'history-discarded', worldUnchanged: true, retained: physicalHistory.diagnostics() };
    },
    previewTerrainAuthoring(input) {
      const world = runtime()?.world; if (!world || world._stepping) throw new Error('Wait for a completed physical boundary.');
      const plan = planTerrainCommand({ ...input, generation: world.generation, transactionId: 'terrain-preview:' + world.generation + ':' + world.tickIndex }, world);
      const changed = [];
      for (const cell of plan.cells) {
        const previous = changed.at(-1);
        if (previous && previous.y === cell.y && previous.x2 === cell.x) previous.x2++;
        else changed.push({ x1: cell.x, x2: cell.x + 1, y: cell.y });
      }
      return { status: plan.status, reason: plan.reason, counts: plan.counts, conflicts: plan.rejected, patchCount: plan.patchCount,
        changedCells: plan.cells.length, changedSpans: changed, previewHardwareNotes: false,
        review: { documentGeneration, worldId: world.worldId, generation: world.generation, tick: world.tickIndex, projectRevision,
          terrainRevision: world.terrainRevision, digest: plan.digest, expectedScoreRevision: plan.command.expectedScoreRevision,
          expectedRegionRevisionSet: plan.command.expectedRegionRevisionSet } };
    },
    async applyTerrainAuthoring(input) {
      const frozenInput = clone(input);
      const current = handlers.previewTerrainAuthoring(frozenInput);
      const review = frozenInput.review || current.review;
      const verify = plan => {
        if (JSON.stringify(plan.review) !== JSON.stringify(review)) throw new Error('Terrain or selection changed. Preview the current stroke before applying.');
        if (plan.status !== 'prepared') throw new Error('Terrain stroke refused. ' + plan.reason);
      };
      verify(current);
      if (!current.changedCells) return { status: 'no-change', counts: current.counts, changedSpans: [], historyAdded: false };
      return applyPausedPhysicalCommand((world, source, id) => {
        verify(handlers.previewTerrainAuthoring(frozenInput));
        return { id, transactionId: id, kind: 'physical-authoring', origin: 'manual', target: { generation: world.generation }, parameters: { authoring: {
          version: 1, operation: 'terrain-and-graph', transactionId: id, expectedRevision: world.physicalAuthoring.revision, expectedJunctionRevision: world.physicalJunctions.revision, expectedGraphDigest: digestPlan(world.physicalAuthoring.graph),
          graph: { ...source.procgen.physicalGraph, revision: source.procgen.physicalGraph.revision + 1, editCommandId: id }, instances: source.procgen.fragmentInstances || [], junctions: source.procgen.junctions || [],
          terrain: normalizeTerrainCommand({ ...frozenInput, generation: world.generation, transactionId: id,
            expectedScoreRevision: review.expectedScoreRevision, expectedRegionRevisionSet: review.expectedRegionRevisionSet })
        } } };
      });
    },
    capturePhysicalFragment(input) {
      const world = runtime()?.world; if (!world || worldBusy || physicalAuthoringAbort || world._stepping) throw new Error('Wait for an available authoring boundary.');
      const previous = project.procgen.fragments?.find(fragment => fragment.id === input.id), b = input.bounds;
      const junctions = input.junctions ?? (project.procgen.junctions || []).filter(junction => junction.influence.x1 >= b.x1 && junction.influence.x2 <= b.x2 && junction.influence.y1 >= b.y1 && junction.influence.y2 <= b.y2);
      const fragment = capturePhysicalScoreFragment(world, { ...input, revision: previous ? previous.revision + 1 : 1, source: { revision: `project:${project.procgen.revision}`, projectId: documentId }, junctions,
        graph: input.graph || selectSpatialFragmentGraph(project.procgen.physicalGraph, b) });
      if (dispatch({ type: 'procgen/fragments', fragments: [...(project.procgen.fragments || []).filter(value => value.id !== fragment.id), fragment] }) === false) throw new Error('The fragment library could not accept this capture.');
      return { status: 'captured', id: fragment.id, revision: fragment.revision, externalReferences: fragment.externalReferences, geometrySpans: fragment.collision.spans.length, existingInstancesUpdated: false };
    },
    previewPhysicalFragment(id, options) {
      const fragment = project.procgen.fragments?.find(value => value.id === id); if (!fragment) throw new Error('Select a saved fragment.');
      const plan = planPhysicalScoreFragment(runtime().world, project, fragment, options);
      const review = { ...plan.review, documentGeneration, projectRevision };
      if (options.review && (options.review.documentGeneration !== documentGeneration || options.review.projectRevision !== projectRevision))
        throw new Error('Preview the placement again in the current document.');
      return { status: plan.status, review, issues: plan.issues, unresolved: plan.unresolved, counts: plan.terrain.counts, alignments: plan.alignments,
        instance: plan.instance, ports: plan.ports, collision: plan.collision, remapping: plan.remapping, requiredAssets: fragment.requiredAssets,
        bounds: fragment.bounds, origin: fragment.pixelOrigin, lane: Math.floor(options.y / runtime().world.laneHeight), previewHardwareNotes: false };
    },
    async rehearsePhysicalFragment(id, options) {
      if (disposed || worldBusy || physicalAuthoringAbort || pendingHistory || transport.getState().playing || causalTake || causalTakeStart || causalTakeStop ||
          !prepareInspectionWorld || !resourceBudget) throw new Error('Pause a loaded physical project and finish other operations before rehearsal.');
      const source = runtime().world, current = project, controller = new AbortController();
      const snapshot = handlers.previewPhysicalFragment(id, options);
      if (snapshot.status !== 'prepared') throw new Error('Resolve placement conflicts before rehearsal.');
      const plan = planPhysicalScoreFragment(source, current, current.procgen.fragments.find(value => value.id === id), options);
      physicalAuthoringAbort = controller; const hold = holdBackgroundPersistence();
      const task = fragmentRehearsal = (async () => {
        try {
          await hold.completion; controller.signal.throwIfAborted();
          const { rehearsePhysicalFragment } = await import('./PhysicalFragmentRehearsal.js');
          return await rehearsePhysicalFragment({ source, project: current, plan, signal: controller.signal, createWorld: prepareInspectionWorld,
            resourceBudget, isCurrent: () => !disposed && source === runtime()?.world && current === project && !transport.getState().playing });
        } finally { hold.release(); if (physicalAuthoringAbort === controller) physicalAuthoringAbort = null; }
      })();
      try { return await task; } finally { if (fragmentRehearsal === task) fragmentRehearsal = null; }
    },
    placePhysicalFragment(id, options) {
      const frozenOptions = clone(options);
      frozenOptions.review = handlers.previewPhysicalFragment(id, frozenOptions).review;
      return applyPausedPhysicalCommand((world, source, commandId) => {
        if (documentGeneration !== frozenOptions.review.documentGeneration || projectRevision !== frozenOptions.review.projectRevision) throw new Error('Fragment placement belongs to a previous revision.');
        const fragment = source.procgen.fragments?.find(value => value.id === id); if (!fragment) throw new Error('Saved fragment is unavailable.');
        const plan = planPhysicalScoreFragment(world, source, fragment, frozenOptions); if (plan.status !== 'prepared') throw new Error('Fragment placement is blocked: ' + JSON.stringify(plan.issues));
        return fragmentPlacementCommand(world, source, plan, commandId);
      });
    },
    openPhysicalJunctions() {
      return toolGate.open('Junctions', () => import('./PhysicalJunctionView.js'), ({ createPhysicalJunctionView }) => {
        view?.openInspector?.();
        physicalJunctionView ||= createPhysicalJunctionView({ document, window, getRuntime: runtime, displayScheduler: view?.displayScheduler,
          canRequest: () => !disposed && !worldBusy && !pendingHistory && !physicalAuthoringAbort && !causalTakeStart && !causalTakeStop,
          canAuthor: () => !disposed && !stageSession?.active() && !worldBusy && !pendingHistory && !physicalAuthoringAbort,
          onRevealLane: lane => { state.firstLane = lane; state.laneId = project.procgen.lanes[lane]?.id || state.laneId; state.tab = 'Physical'; view?.renderInspector?.(); view?.layout?.(); view?.launched?.(); },
          onObserveCrossing: crossing => { runtime()?.lanes?.renderer?.render?.(true); if (worldInspector?.select(`${crossing.generation}:actor:${crossing.actorId}`)) { worldInspector.reveal(); state.tab = 'Selection'; view?.openInspector?.(); } else status('This observed actor is no longer in the current visible actor index.'); },
          getDefinitions: () => project.procgen.junctions || [], query: id => runtime()?.world?.queryJunction?.(id, { includeDefinition: false }),
          save: junctions => { if (stageSession?.active()) throw new Error('Exit Stage before editing junction definitions.'); if (worldBusy || pendingHistory || physicalAuthoringAbort) throw new Error('Wait for the world/history transaction.'); const result = dispatch({ type: 'procgen/junctions', junctions }); if (result === false) throw new Error('Junction definitions were not admitted. Finish the current edit operation.'); return result; },
          request: (junctionId, configurationId, policy) => handlers.requestJunction(junctionId, configurationId, policy), cancel: id => handlers.cancelJunctionRequest(id), onStatus: status });
        physicalJunctionView.open();
      });
    },
    requestJunction(junctionId, configurationId, policy = 'waitForSafeBoundary') {
      const world = runtime()?.world; if (!world || worldBusy || pendingHistory || physicalAuthoringAbort || causalTakeStart || causalTakeStop) throw new Error('Wait for a committed world boundary.');
      const definition = world.physicalJunctions.definitions.find(value => value.id === junctionId); if (!definition) throw new Error('Junction definition has not reached its command boundary.');
      if (!Number.isSafeInteger(++junctionRequestSerial)) throw new Error('Junction request identity exhausted.');
      const id = `junction:${world.generation}:${world.tickIndex}:${junctionRequestSerial}`, command = { id, transactionId: id, kind: 'junction-request', origin: 'manual', target: { generation: world.generation },
        parameters: { request: { junctionId, configurationId, authoringRevision: definition.revision, expiryTick: world.tickIndex + 120, policy, coalesce: true } } };
      const proposal = world.prepareIntervention(command);
      if (causalTake && causalTake.recordIntervention(command, proposal.outcome, { tick: world.tickIndex, generation: world.generation }).status !== 'accepted') throw new Error('Junction request was not admitted by the take.');
      const result = proposal.commit(); if (result.status !== 'queued') throw new Error(result.reason); status('Junction request queued; no route success is implied.'); return result;
    },
    cancelJunctionRequest(commandId) {
      const world = runtime()?.world; if (!world || worldBusy || causalTakeStart || causalTakeStop) throw new Error('Wait for the committed world.');
      if (!world.interventionState.pending.some(command => command.id === commandId && command.kind === 'junction-request')) return false;
      if (causalTake && causalTake.recordInput({ version: 1, kind: 'intervention-cancel', commandId }, { tick: world.tickIndex, generation: world.generation }).status !== 'accepted') throw new Error('Take could not admit the cancellation.');
      return world.cancelIntervention(commandId);
    },
    openRectangularMembrane() {
      if (disposed || !physicalPlayback) { status('The shared skin is unavailable.'); return; }
      return toolGate.open('Shared skin', () => import('../../midi-ui/RectangularMembraneView.js'), ({ createRectangularMembraneView }) => {
        rectangularMembraneView ||= createRectangularMembraneView({ document, resourceBudget, getPlayback: () => physicalPlayback, getLanes: () => project.procgen.lanes,
          saveRack: rack => { if (disposed || worldBusy || pendingHistory || causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish the current world or take operation before saving effect defaults.'); dispatch({ type: 'procgen/effectRack', rack }); }, onStatus: status });
        rectangularMembraneView.open();
      });
    },
    openSympatheticMap(foundryModel = null) {
      return toolGate.open('Sympathetic map', () => import('../../midi-ui/SympatheticMapView.js'), ({ createSympatheticMapView }) => {
        if (disposed || !physicalPlayback) { status('Shared audio bodies are unavailable.'); return; }
        sympatheticMapView ||= createSympatheticMapView({ document, resourceBudget, getPlayback: () => physicalPlayback, getLanes: () => project.procgen.lanes,
          saveRack: rack => { if (disposed || worldBusy || pendingHistory || causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish the current world or take operation before saving effect defaults.'); dispatch({ type: 'procgen/effectRack', rack }); }, onStatus: status });
        sympatheticMapView.open(foundryModel);
      });
    },
    openSpectralFreeze() {
      if (disposed || !physicalPlayback) { status('Physical spectral freeze is unavailable.'); return; }
      return toolGate.open('Spectral freeze', () => import('../../midi-ui/SpectralFreezeView.js'), ({ createSpectralFreezeView }) => {
        spectralFreezeView ||= createSpectralFreezeView({ document, window, getPlayback: () => physicalPlayback, getLanes: () => project.procgen.lanes,
          saveRack: rack => { if (disposed || worldBusy || pendingHistory || causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish the current world or take operation before saving effect defaults.'); dispatch({ type: 'procgen/effectRack', rack }); }, onStatus: status });
        spectralFreezeView.open();
      });
    },
    openTravelColoration() {
      if (disposed || !physicalPlayback) { status('Physical travel color is unavailable.'); return; }
      return toolGate.open('Travel color', () => import('../../midi-ui/TravelColorationView.js'), ({ createTravelColorationView }) => {
        travelColorationView ||= createTravelColorationView({ document, getPlayback: () => physicalPlayback,
          saveRack: rack => { if (disposed || worldBusy || pendingHistory || causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish the current world or take operation before saving effect defaults.'); dispatch({ type: 'procgen/effectRack', rack }); }, onStatus: status });
        travelColorationView.open();
      });
    },
    openCrossExcitation() {
      if (disposed || !physicalPlayback) { status('Physical lane effects are unavailable.'); return; }
      return toolGate.open('Cross excitation', () => import('../../midi-ui/CrossExcitationView.js'), ({ createCrossExcitationView }) => {
        crossExcitationView ||= createCrossExcitationView({ document, getPlayback: () => physicalPlayback, getLanes: () => project.procgen.lanes, getSavedRack: () => project.procgen.effectRack || null,
          saveRack: rack => { if (disposed || worldBusy || pendingHistory || causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish the current world or take operation before saving effect defaults.'); dispatch({ type: 'procgen/effectRack', rack }); }, onStatus: status });
        crossExcitationView.open();
      });
    },
    openQuarryEcho(request = null) {
      if (disposed || !physicalPlayback) { status('Physical owner effects are unavailable.'); return; }
      return toolGate.open('Quarry Echo', () => import('../../midi-ui/QuarryEchoView.js'), ({ createQuarryEchoView }) => {
        quarryEchoView ||= createQuarryEchoView({ document, window, onPerformanceReceipt: receipt => physicalLessonView?.observeEffect(receipt, lessonContext()), onRectangularMembrane: () => handlers.openRectangularMembrane(), onSympatheticMap: () => handlers.openSympatheticMap(), onSpectralFreeze: () => handlers.openSpectralFreeze(), onTravelColoration: () => handlers.openTravelColoration(), onCrossExcitation: () => handlers.openCrossExcitation(), getPlayback: () => physicalPlayback, getSavedRack: () => project.procgen.effectRack || null,
          saveRack: rack => { if (disposed || worldBusy || pendingHistory || causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish the current world or take operation before saving effect defaults.'); dispatch({ type: 'procgen/effectRack', rack }); }, onStatus: status });
        quarryEchoView.open(request);
      });
    },
    reopenFrozenSeed: safe(() => {
      if (disposed || !soundSeedLab) throw new Error('Freeze a region from a completed render or master capture before reopening Seed Lab.');
      return soundSeedLab.reopenFrozen();
    }),
    harvestSoundSeed(source) {
      if (disposed || !resourceBudget || !legacy.local.audio) throw new Error('Sound-seed ownership is unavailable.');

      return toolGate.open('Sound seed lab', () => import('../../midi-ui/SoundSeedLabView.js'),
        ({ createSoundSeedLabView }) => ensureSoundSeedLab(createSoundSeedLabView).open(source));
    },
    openMasterCapture() {
      if (disposed || !resourceBudget || !legacy.local.audio) { status('Browser master capture is unavailable.'); return; }
      ensureMasterCapture().open();
    },
    applyMatchingWorld(laneId = selected().id) { const lane = procgenLane(project.procgen.lanes, laneId); if (!lane?.linkedThemePresetId) throw new Error('This sound has no matching physical world suggestion.'); return dispatch({ type: 'procgen/worldTheme', laneId, worldThemeId: lane.linkedThemePresetId }); },
    gestureSoundTakeIdentity: () => JSON.stringify([documentGeneration, selectedCausalTakeId || lastCausalTake?.takeId || null, lastCausalTake?.revision || null, lastCausalTake?.canonicalHash || null]),
    /** @param {{signal?: AbortSignal}} options */
    async gestureSoundTake({ signal } = {}) {
      const takeId = selectedCausalTakeId || lastCausalTake?.takeId;
      if (!takeId || causalTake || causalTakeStart || causalTakeStop) throw new Error('Finish and select a saved physical take, or explicitly query calibration fixtures without a take.');
      const identity = handlers.gestureSoundTakeIdentity(), journal = causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs });
      const workspace = createOwnedResourceReservation({ budget: resourceBudget, owner: 'gesture-take-coverage', kind: 'bounded-per-voice-source-control-coverage', category: 'candidate', bytes: 4 * 1048576 }); let handedOff = false, metadata = null, source = null;
      try {
        metadata = await borrowCausalTake(journal, takeId, { signal }); const manifest = metadata.value;
        source = await querySoundOnlyRevoiceOwned({ journal, resourceBudget, jobs: backgroundJobs, takeId, takeRevision: manifest.revision, soundPatch: { id: 'gesture-query-inspection', revision: 1 }, executionEpoch: 'gesture-query-inspection', limit: 8192, maxIntents: 32768, maxBytes: 4 * 1048576, signal });
        signal?.throwIfAborted(); if (identity !== handlers.gestureSoundTakeIdentity() || source.value.sourceCanonicalHash !== manifest.canonicalHash) throw new Error('The selected take changed during compatibility inspection.');
        const { summarizeGestureTakeCoverage } = await import('../../../midi/content/GestureTakeCoverage.js'); signal?.throwIfAborted();
        const value = await summarizeGestureTakeCoverage({ manifest, revoice: source.value }, { signal, current: () => identity === handlers.gestureSoundTakeIdentity(), yieldControl: () => new Promise(resolve => window.setTimeout(resolve, 0)) });
        handedOff = true; return Object.freeze({ value, release: () => workspace.release() });
      } finally { let failure = null; for (const loan of [source, metadata]) if (loan) { try { retireCausalRead(loan); } catch (error) { failure ||= error; } } if (!handedOff || failure) workspace.release(); if (failure) throw failure; }
    },
    openSoundLibrary() {
      if (disposed || !resourceBudget || !legacy.local.audio) { status('Sound library resource ownership is unavailable.'); return; }
      return toolGate.open('Sound library', () => import('../../midi-ui/SoundContentLibrary.js'), ({ createSoundContentLibrary }) => {
        soundLibrary ||= createSoundContentLibrary({ document, window, audio: legacy.local.audio, resourceBudget, jobs: backgroundJobs, onSharedSpace: request => handlers.openQuarryEcho(request),
          getPreparedGestureInstrument: () => {
            const lane = selected(), reference = lane?.instrumentRef;
            if (!reference) return null;
            const prepared = physicalPlayback?.preparedAssignment?.(lane.id);
            return prepared?.instrumentKey === reference.packHash + ':' + reference.definitionHash
              ? { ...prepared, documentGeneration, execution: physicalPlayback.operationalState().clock.anchor?.executionEpoch ?? null } : null;
          },
          getGestureTake: options => handlers.gestureSoundTake(options), getGestureTakeIdentity: () => handlers.gestureSoundTakeIdentity(),
          onApplyMaterialPalette: (request, options) => handlers.applyMaterialPalette(request, options), getMaterialTargetIdentity: () => JSON.stringify([documentGeneration, selected().id, selected().instrumentRef?.definitionHash || null, project.procgen.physicalGraph.revision]),
          onApply: (candidate, options) => handlers.applyInstalledInstrument(candidate, options), onStatus: status, monitor: handlers.openPrelistenMonitor() });
        soundLibrary.open();
      });
    },
    createVariationsView() {
      if (disposed || !resourceBudget || !legacy.local.audio) return null;
      patchVariations ||= createPatchVariationOwner({ window, audio: legacy.local.audio, resourceBudget, jobs: backgroundJobs,
        ...(getInstrumentCatalog ? { getCatalog: getInstrumentCatalog } : {}),
        getJournal: () => causalJournal ||= createProcgenCausalJournal({ storage, resourceBudget, jobs: backgroundJobs }),
        getSource: () => ({ identity: { documentId, documentGeneration, documentRevision: editRevision, laneId: selected().id, worldGeneration: runtime()?.world?.generation ?? null },
          reference: selected().instrumentRef || null, takeId: selectedCausalTakeId || lastCausalTake?.takeId || null,
          available: !disposed && !worldBusy && !pendingHistory && !physicalAuthoringAbort && !causalTakeStart && !causalTakeStop }),
        onReveal: () => handlers.openPrelistenMonitor(), onApply: async (candidate, options) => {
          const transaction = await soundTransactions.select(candidate, { signal: options.signal, laneId: options.laneId, hold: true });
          if (!options.isCurrent()) { transaction.cancel(); throw new Error('The variation source changed before lane publication.'); }
          const committed = transaction.commit(), reference = candidate.reference;
          physicalLessonView?.observeMaterial({ kind: 'kept-fork-applied', laneId: options.laneId, definitionHash: reference.definitionHash,
            packHash: reference.packHash, patchId: reference.patchId, revision: reference.revision }, lessonContext());
          return committed;
        } });
      return createPatchVariationView({ document, window, owner: patchVariations });
    },
    async offerMorphSource(index, kind, source, options = {}) {
      if (disposed || !resourceBudget || !legacy.local.audio) throw new Error('Resonator authoring ownership is unavailable.');

      const generation = documentGeneration;
      const { createSoundSeedLabView } = await import('../../midi-ui/SoundSeedLabView.js');
      options.signal?.throwIfAborted();
      if (disposed || generation !== documentGeneration) throw new Error('The resonator source document changed.');
      return ensureSoundSeedLab(createSoundSeedLabView).offerMorphSource(index, kind, source, options);
    },
    openShapeFoundry() {
      if (disposed || !resourceBudget || !legacy.local.audio) { status('Shape foundry resource ownership is unavailable.'); return; }
      return toolGate.open('Shape foundry', () => import('../../midi-ui/ShapeFoundryView.js'), ({ createShapeFoundryView }) => {
        shapeFoundry ||= createShapeFoundryView({ document, audio: legacy.local.audio, resourceBudget, jobs: backgroundJobs, getTargetIdentity: () => ({ documentGeneration, projectRevision, laneId: selected().id }),
          onApply: (candidate, options) => handlers.applyInstalledInstrument(candidate, options), onOfferSharedBody: model => handlers.openSympatheticMap(model), onOfferResonatorSource: (index, file, options) => handlers.offerMorphSource(index, 'shape', file, options), onStatus: status }); shapeFoundry.open();
      });
    },
    async applyMaterialPalette(request, { signal = null, isCurrent = () => true } = {}) {
      signal?.throwIfAborted(); if (disposed || worldBusy || pendingHistory || causalTake || causalTakeStart || causalTakeStop || !physicalPlayback) throw new Error('Finish the current world/take operation before applying a contact material palette.');
      const lane = selected(), sourceGraph = project.procgen.physicalGraph, sourceWorld = runtime()?.world, sourceDocument = documentGeneration,
        action = { type: 'procgen/materialPalette', laneId: lane.id, palette: request.palette, articulation: request.articulation, site01: request.site01 }, current = () => !disposed && !worldBusy && !pendingHistory && !causalTake && !causalTakeStart && !causalTakeStop && documentGeneration === sourceDocument && runtime()?.world === sourceWorld && selected().id === lane.id && procgenLane(project.procgen.lanes, lane.id)?.instrumentRef === lane.instrumentRef && project.procgen.physicalGraph === sourceGraph && isCurrent();
      reduceMidiProject(project, action); const candidate = await physicalPlayback.prepareMaterialPalette(request.palette, { signal, isCurrent: current }); let published = false;
      try { signal?.throwIfAborted(); if (!current()) throw new Error('The contact palette target changed before publication.'); candidate.commit();
        try { dispatch(action); published = true; } catch (error) { if (procgenLane(project.procgen.lanes, lane.id)?.materialPalette?.identityHash === request.palette.identityHash && project.procgen.physicalGraph !== sourceGraph) published = true; if (!published) throw error; status('Contact palette applied; presentation refresh: ' + error.message); }
        candidate.accept(); return Object.freeze({ status: 'committed', laneId: lane.id, paletteId: candidate.palette.id, undoEntries: 1 });
      } finally { if (!published) candidate.release(); }
    },
    /** @param {unknown} candidate @param {{signal?: AbortSignal, hold?: boolean, isCurrent?: () => boolean, compatibilityReceipt?: object, sourceEvidence?: object}} options */
    async applyInstalledInstrument(candidate, { signal, hold = false, isCurrent, compatibilityReceipt = null, sourceEvidence = null } = {}) {
      const laneId = selected().id, sourceDocument = documentGeneration, committed = await soundTransactions.select(candidate, { signal, hold, isCurrent, patch: { gestureCompatibilityReceipt: compatibilityReceipt }, laneId });
      if (!hold && sourceEvidence && sourceDocument === documentGeneration) { const reference = procgenLane(project.procgen.lanes, laneId)?.instrumentRef;
        if (committed && typeof committed === 'object' && 'definitionHash' in committed && reference?.definitionHash === committed.definitionHash) physicalLessonView?.observeMaterial({ ...sourceEvidence, laneId, definitionHash: reference.definitionHash,
          packHash: reference.packHash, patchId: reference.patchId, revision: reference.revision, assetHashes: reference.assetHashes }, lessonContext()); }
      return committed;
    },
    getLaneRealizationState: laneId => physicalPlayback?.laneRealizationState(laneId) || null,
    openPhysicalMappings() {
      if (!resourceBudget || !physicalPlayback) throw new Error('The physical parameter owner is unavailable.');
      return toolGate.open('Physical parameter mappings', () => Promise.all([import('../../midi-ui/PhysicalMappingEditorOwner.js'), import('../../midi-ui/PhysicalMappingEditorView.js')])
        .then(([owner, surface]) => ({ ...owner, ...surface })), async ({ createPhysicalMappingEditorOwner, createPhysicalMappingEditorView }) => {
        if (!physicalMappingsView) {
          const owner = createPhysicalMappingEditorOwner({ window, resourceBudget, jobs: backgroundJobs,
            getSource: () => { const lane = selected(), world = runtime()?.world; return {
              available: !disposed && !worldBusy && !pendingHistory && !physicalAuthoringAbort && !causalTake && !causalTakeStart && !causalTakeStop && !!world,
              documentGeneration, historyEpoch: mappingHistoryEpoch, laneId: lane.id, laneName: lane.name, laneIndex: project.procgen.lanes.indexOf(lane),
              worldId: world?.worldId, worldGeneration: world?.generation, reference: lane.instrumentRef, controls: lane.instrumentControls }; },
            subscribePhysical: consume => { const bus = runtime()?.world?.soundEvents?.onBatch; if (!bus) throw new Error('The completed physical event stream is unavailable.');
              const listener = batch => { try { consume(batch); } catch (error) { status('Physical mapping observation unavailable: ' + error.message); } };
              bus.on(listener); return () => bus.off(listener); },
            acquireInputLease: (target, cancel) => {
              if (inputLease || disposed || worldBusy) throw new Error('Finish or cancel the current input edit before physical source Learn.');
              const lease = { ...target, id: ++inputGestureSerial, kind: 'physical-mapping', documentGeneration,
                inputEndpointEpoch: ports.getState().inputLiveness.connectionEpoch, armedAt: now(), policy: 'fixed-target;physical-observations-only' };
              if (!inputTarget(lease)) throw new Error('The named mapping target is no longer current.');
              inputLease = lease; inputLeaseCancel = cancel; view?.refreshLaneNavigation?.();
              return Object.freeze({ isCurrent: () => inputLease === lease && !!inputTarget(lease),
                release() { if (inputLease === lease) { inputLease = null; inputLeaseCancel = null; view?.refreshLaneNavigation?.(); } return true; } });
            }, onApply: (candidate, options) => handlers.applyInstalledInstrument(candidate, options), onState: () => physicalMappingsView?.invalidate() });
          try { physicalMappingsView = createPhysicalMappingEditorView({ document, owner, resourceBudget, displayScheduler: view.displayScheduler,
            readRuntimeValues: parameterId => physicalPlayback?.mappingParameterValues?.(selected().id, parameterId) || [], onStatus: status }); }
          catch (error) { const receipt = owner.dispose(); await receipt.completion; if (receipt.outcome !== 'complete') error.retirement = receipt; throw error; }
        }
        physicalMappingsView.open();
      });
    },
    getHarmonySnapshot: laneId => physicalPlayback?.harmonySnapshot(laneId) || null,
    closeHarmony: () => physicalPlayback?.closeHarmony(),
    revealHarmonyActor(voice) {
      runtime()?.lanes?.renderer?.render?.(true);
      if (worldInspector?.select(voice.generation + ':actor:' + voice.actorId)) { worldInspector.reveal(); state.tab = 'Selection'; view?.openInspector?.(); }
      else status('That causal actor is outside the current presented selection. Its voice and cause IDs remain in the harmony list.');
    },
    async setLaneQualityPolicy(laneId, soundQualityPolicy) {
      dispatch({ type: 'procgen/lane', laneId, patch: { soundQualityPolicy } });
      try {
        const state = await physicalPlayback?.synchronizeLaneRealization(laneId);
        status(state ? 'Requested profile ' + state.requestedProfileId + '; effective ' + state.effectiveProfileId + '. Automatic transitions require exact runtime qualification.' : 'This sound has no available authored alternatives. Its requested profile remains active.');
        view?.render(); return state;
      } catch (error) { status('The quality request was saved; its current renderer remains active. ' + error.message); throw error; }
    },
    canvasToolAuthorityChanged() { legacy.refreshCanvasToolAuthority?.(); },
    morphInputSource() {
      const midi = ports.getState();
      if (!midi.inputId || !midi.inputPortConnected || midi.thru || midi.learning || inputLease || worldBusy || pendingHistory || stageSession?.active() ||
          midi.inputLiveness.mode === 'expired' || macroGestures.diagnostics().active) return null;
      return { id: midi.inputId, epoch: midi.inputLiveness.connectionEpoch };
    },
    previewPatchMorph(laneId, id, position, signal) {
      const lane = selected();
      if (lane.id !== laneId || !resourceBudget || !window.fetch || lane.materialPalette || lane.timbreTuningSet)
        throw new Error('Select a single local lane without a material palette or paired tuning.');
      nativeSoundSelection ||= createNativeSoundSelection({ fetch: window.fetch.bind(window), jobs: backgroundJobs, resourceBudget, ...(getInstrumentCatalog ? { getCatalog: getInstrumentCatalog } : {}) });
      return soundTransactions.select(ownerSignal => nativeSoundSelection.prepareMorph(id, position, { signal: ownerSignal }), { laneId, signal, hold: true });
    },
    selectNativeSound(laneId, patchId) {
      if (!resourceBudget || !window.fetch) return Promise.reject(new Error('Native sound source ownership is unavailable. Keep the previous sound.'));
      nativeSoundSelection ||= createNativeSoundSelection({ fetch: window.fetch.bind(window), jobs: backgroundJobs, resourceBudget, ...(getInstrumentCatalog ? { getCatalog: getInstrumentCatalog } : {}) });
      return soundTransactions.select(signal => nativeSoundSelection.prepare(patchId, { signal }), { laneId });
    },
    selectSoundAlias(laneId, patch) {
      const lane = procgenLane(project.procgen.lanes, laneId); if (!lane || selected().id !== laneId) return Promise.reject(new Error('Select this lane before changing sound.'));
      const alias = resolveLegacySoundAlias({ family: patch.family ?? lane.family, role: patch.role ?? lane.role, patch: patch.patch ?? null });
      if (!resourceBudget || !window.fetch) return Promise.reject(new Error('Native sound source ownership is unavailable. The prior sound is unchanged.'));
      nativeSoundSelection ||= createNativeSoundSelection({ fetch: window.fetch.bind(window), jobs: backgroundJobs, resourceBudget, ...(getInstrumentCatalog ? { getCatalog: getInstrumentCatalog } : {}) });
      return soundTransactions.select(signal => nativeSoundSelection.prepare(alias.patchId, { signal }), { laneId, patch: alias.lanePatch });
    },
    performSceneFocus(input) {
      if (worldBusy || pendingHistory || physicalAuthoringAbort || causalTakeStart || causalTakeStop) throw new Error('Finish the current score or take operation before changing scene balance.');
      const action = prepareSceneFocusAction(project, input), before = project, result = dispatch(action); if (!result) throw new Error('The complete scene balance edit was not admitted.');
      return Object.freeze({ status: result === before ? 'unchanged' : 'committed', physicalMutation: false, laneIds: Object.freeze(action.targets.map(target => target.laneId)) });
    },
    performSceneAcoustic(input) {
      if (worldBusy || pendingHistory || physicalAuthoringAbort || causalTakeStart || causalTakeStop) throw new Error('Finish the current score or take operation before changing its acoustic map.');
      const action = prepareSceneAcousticControl(project, input); if (!action) return Object.freeze({ status: 'unchanged' });
      if (!dispatch(action)) throw new Error('The acoustic map edit was not admitted.');
      return Object.freeze({ status: 'committed', mapRevision: action.graph.acousticMap.revision, physicalMutation: false, application: 'prepared-map-transition;retain-onset-body' });
    },
    performSceneMacro(input) {
      if (worldBusy || pendingHistory || physicalAuthoringAbort || causalTakeStart || causalTakeStop || soundTransactions.diagnostics().active || macroGestures.diagnostics().active) throw new Error('Finish the current world, sound, take or macro gesture before applying a scene macro.');
      const action = prepareSceneMacroAction(project, input), before = project, result = dispatch(action);
      if (!result || result === false) throw new Error('The scene macro edit was not admitted.');
      return Object.freeze({ status: result === before ? 'unchanged' : 'committed', value01: action.value01, laneIds: Object.freeze(action.targets.map(target => target.laneId)), physicalMutation: false, application: 'next-causal-onset' });
    },
    beginMacroGesture: (laneId, macroId, options) => { if (worldBusy || pendingHistory || physicalAuthoringAbort || causalTakeStart || causalTakeStop || soundTransactions.diagnostics().active) throw new Error('Finish the pending sound/world/take operation before a macro gesture.'); return macroGestures.begin(laneId, macroId, options); },
    previewMacroGesture: (handle, value, pressure = null) => pressure == null ? macroGestures.set(handle, value) : macroGestures.pressure(handle, pressure),
    finishMacroGesture: (handle, options) => macroGestures.finish(handle, options), macroGestureState: (laneId, macroId) => Object.freeze({ ...macroGestures.state(laneId, macroId), delivery: physicalPlayback?.performanceView(laneId) || null }),
    commitPerformedMacros: () => macroGestures.commitAll(), returnPerformedMacros: () => macroGestures.cancelAll(),
    learnMacro(laneId, macroId) { const endpoint = ports.getState(), epoch = documentGeneration, reference = procgenLane(project.procgen.lanes, laneId)?.instrumentRef;
      if (!endpoint.inputId || !reference) throw new Error('Select a connected input and an admitted instrument first.');
      ports.learnNext(event => { const current = ports.getState(); if (documentGeneration !== epoch || current.inputId !== endpoint.inputId || current.inputLiveness.connectionEpoch !== endpoint.inputLiveness.connectionEpoch || procgenLane(project.procgen.lanes, laneId)?.instrumentRef !== reference) { status('Macro Learn source changed; no mapping was installed.'); return; }
        if (!['cc', 'pressure', 'bend'].includes(event.type)) { status('Macro Learn needs a CC, channel pressure or pitch-bend observation; notes are not macro triggers.'); return; }
        macroGestures.bindController(laneId, macroId, { endpointId: endpoint.inputId, endpointEpoch: endpoint.inputLiveness.connectionEpoch, channel: event.channel, controller: event.controller, type: event.type });
        status(event.type === 'pressure' ? 'Pressure learned as momentary normalized model input. Release returns to the saved baseline.' : 'Controller learned with pickup. Commit performed macros saves one edit per gesture; disconnect keeps the exact last accepted value.');
      }); status('Move the selected input controller to observe a scoped macro mapping.');
    },
    reconcileSoundPreview: () => { macroGestures.reconcile(); return soundTransactions.reconcile(); }, cancelSoundPreview: () => soundTransactions.cancel(), soundSelectionState: () => soundTransactions.diagnostics(),
    status, preferences: persist, presentationGeneration: () => documentGeneration,
    laneMixView: laneId => physicalPlayback?.laneMixView(laneId),
    devices, midiRouteState: () => ports.getState(), outputState: () => legacy.local.getState(),
    midiRoutePolicy: safe(/** @param {string} policy */ policy => {
      if (policy === 'local') {
        const selector = document.getElementById('procgenOutput');
        if (!selector) throw new Error('Browser preview selection is unavailable.');
        selector.value = 'synth'; selector.dispatchEvent(new window.Event('change', { bubbles: true }));
        syncPorts(); view.renderInspector(); persist(); status('Browser preview selected. Press Listen locally to start.'); return;
      }
      const mpe = { ...project.global.mpe };
      if (policy === 'shared') mpe.enabled = false;
      else if (['reject', 'steal-oldest'].includes(policy)) mpe.voicePolicy = policy;
      else if (['manual', 'send-zone'].includes(policy)) mpe.configuration = policy;
      else throw new Error('Unknown MIDI expression policy.');
      dispatch({ type: 'procgen/global', patch: { mpe } });
    }),
    engineState: () => engine.getState(), playhead: id => engine.getLanePosition?.(id),
    rearmPhysicalMusic: safe(() => {
      if (disposed || worldBusy || causalTake || causalTakeStart) throw new Error('Stop recording and finish world operations before discarding unknown held state.');
      physicalPlayback?.engine.rearm({ discardUnknownHeldState: true });
      status('Physical music rearmed at the next complete boundary; unknown held state was discarded.'); view.renderInspector();
    }),
    nativeSimulationState: () => ({ ...(nativeSimulationWorkbench?.state() || { phase: nativeSimulationLoading ? 'loading' : 'idle', busy: !!nativeSimulationLoading, inUse: false, ready: false, realm: null, failure: null, sourceCurrent: false }), initialHeldVoices: physicalPlayback?.engine.diagnostics().activeVoices || 0, mainPlaying: transport.getState().playing }),
    prepareNativeWorkerBoundary: safe(async () => { if (disposed || transport.getState().playing || worldBusy || pendingHistory || physicalAuthoringAbort || causalTake || causalTakeStart || causalTakeStop || simulationWorkbench?.state().active || simulationWorkbench?.state().busy || simulationWorkbench?.state().checkpointHeld) throw new Error('Pause live playback and finish source/take operations before clearing its held semantic state.'); const receipt = physicalPlayback?.stop(); await receipt?.completion; if (receipt && receipt.outcome !== 'complete') throw new Error('The outgoing local source retains unresolved ownership.'); physicalPlayback?.engine.rearm({ discardUnknownHeldState: true }); status('Held semantic voices cleared explicitly for a fresh independent performance. Physical world state is unchanged.'); view?.renderInspector?.(); }),
    connectNativeSimulation: safe(/** @param {{url: string, pairingCode: string}} options */ async options => (await getNativeSimulationWorkbench()).connect(options)),
    enumerateNativeSimulation: safe(async () => (await getNativeSimulationWorkbench()).enumerate()),
    selectNativeSimulationBackend: safe(/** @param {number} api */ async api => (await getNativeSimulationWorkbench()).selectBackend(api)),
    openNativeSimulationOutput: safe(/** @param {{inventoryEpoch:number,endpointToken:number,groupMask:number,networkConsent?:string|null}} options */ async options => (await getNativeSimulationWorkbench()).open(options)),
    assignNativeSimulationLanes: safe(/** @param {{grant:number,protocol:'midi1'|'midi2'}} options */ async options => (await getNativeSimulationWorkbench()).assign(options)),
    closeNativeSimulationOutput: safe(async () => nativeSimulationWorkbench?.close()),
    simulationWorkbenchState: () => simulationWorkbench?.state() || { phase: simulationWorkbenchLoading ? 'loading' : 'idle', active: false, checkpointHeld: false, checkpointReceipt: null, busy: !!simulationWorkbenchLoading, worker: null, counts: null, failure: null, output: 'off' },
    simulationWorkbenchProjection: () => simulationWorkbench?.projection() || null, releaseSimulationVisualFrame: () => simulationWorkbench?.releaseVisualFrame() || false, startSimulationWorkbench: safe(startSimulationWorkbench),
    advanceSimulationWorkbench: safe(() => simulationWorkbench?.advance(32)), pauseSimulationWorkbench: safe(() => simulationWorkbench?.pause()), resumeSimulationWorkbench: safe(() => simulationWorkbench?.resume()),
    retainSimulationRecovery: safe(() => simulationWorkbench?.retainRecovery()), recoverSimulationCheckpoint: safe(() => simulationWorkbench?.recoverCheckpoint()), setSimulationRecovery: safe(/** @param {boolean} value */ (value = false) => simulationWorkbench?.setAutomaticRecovery(value)),
    detachSimulationCheckpoint: safe(() => simulationWorkbench?.detachCheckpoint()), publishWorkerContinuation: safe(publishWorkerContinuation), workerContinuationOrigin: () => lastWorkerPublication,
    projectSimulationWorkbench: safe(viewport => simulationWorkbench?.project(viewport)), closeSimulationWorkbench: safe(() => simulationWorkbench?.close()), cancelSimulationWorkbench: () => simulationWorkbench?.cancel(),
    restoreOwnedCausalSound: safe(() => runOwnedCausalArm({ record: false })), retryOwnedCausalTake: safe(/** @param {string} takeName */ (takeName = 'Untitled take') => runOwnedCausalArm({ takeName })), discardOwnedCausalSound: safe(() => discardOwnedCausalArm()),
    causalTakeState, startCausalTake: safe(startCausalTake), stopCausalTake: safe(stopCausalTake), discardCausalTail: safe(discardCausalTail), cancelCausalTakeArm,
    markCausalTake: safe(markCausalTake), inspectLastCausalTake: safe(trackTakeRead(inspectLastCausalTake)),
    prepareCausalArchive: safe(prepareCausalArchive), browseCausalTakes: safe(trackTakeRead(browseCausalTakes)), selectCausalTake: safe(selectCausalTake),
    readPhysicalScore: safe(trackTakeRead(readPhysicalScore)), inspectPhysicalScoreCause: safe(trackTakeRead(inspectPhysicalScoreCause)),
    browseCommands: safe(trackTakeRead(browseCommands)), seekCausalHistory: safe(seekCausalHistory), closeCausalHistory: safe(() => causalWorkbench?.closeInspection()),
    causalHistoryProjection: () => causalWorkbench?.projection() || null, projectCausalHistory: safe(viewport => causalWorkbench?.projectViewport(viewport)), publishCausalBranch: safe(publishCausalBranch),
    playCausalLoop: safe(options => openCausalWorkbench({ loop: options })), compareCausalTake: safe(openCausalWorkbench), prepareCausalBranch: safe(/** @param {Parameters<typeof openCausalWorkbench>[0]} options */ (options = {}) => openCausalWorkbench({ ...options, branch: true })),
    armCausalBranchFeedback: safe(() => { if (!causalWorkbench) throw new Error('Prepare an explicit physical branch first.'); return causalWorkbench.armFeedback(); }),
    disarmCausalBranchFeedback: safe(() => causalWorkbench?.disarmFeedback()),
    advanceCausalBranch: safe(options => { if (!causalWorkbench) throw new Error('Prepare a physical branch first.'); return causalWorkbench.advance(options); }),
    setCausalBranchPlayback: safe(playing => { if (!causalWorkbench) throw new Error('Prepare a physical branch first.'); return causalWorkbench.setPlayback(playing); }),
    cancelCausalWorkbench: () => causalWorkbench?.cancel(), finishCausalBranch: safe(finishCausalBranch),
    historyBusy: () => pendingHistory !== null,
    historyState: () => Object.freeze({ undo: undo.length, redo: redo.length,
      retainedBytes: retainedHistoryBytes(), physical: physicalHistory.diagnostics(), byteLimit: historyBytesLimit, dropped: historyDropped }),
    stopOutput({ preservePosition = false } = {}) {
      nativeGestures?.disarm('Output stopped.'); stopScenePreview();
      soundSeedLab?.suspend(); shapeFoundry?.suspend(); physicalFeedback?.disarm();
      if (preservePosition) transport.pause(); else transport.stop();
      pendingResume = false;
      status(preservePosition ? 'Transport paused. Owned notes released and effect tails may continue.' : 'Transport stopped. Owned output release requested.');
      return transport.getState();
    },
    stage: safe(async () => {
      stageSession ||= createPerformanceStageSession({ canEnter: () => !disposed && !startupFailure && !!runtime()?.world && legacy.local.getState().status !== 'starting' && !worldBusy && !pendingHistory && !physicalAuthoringAbort && !soundTransactions.diagnostics().active && !macroGestures.diagnostics().active && !document.querySelector?.('dialog[open]'),
        getIdentity: () => JSON.stringify([documentGeneration, projectRevision]), setPresentation: value => view?.stageMode?.(value), getCandidate: () => sceneLoader?.state(),
        applyCandidate: options => applyPreparedScene(options), cancelCandidate: () => sceneLoader?.cancel(), onStatus: status });
      const result = await (stageSession.active() ? stageSession.exit() : stageSession.enter()); legacy.refreshShortcutHints?.(); view?.sceneCue?.(sceneLoader?.state(), project.procgen.sceneOrigin?.manifest || null, stageSession.active()); return result;
    }),
    stageExit: safe(async () => { const result = await stageSession?.exit(); legacy.refreshShortcutHints?.(); return result; }), stageGo: safe(() => stageBlocked() ? false : stageSession?.go()),
    stageTakeOver: safe(async () => {
      if (!stageSession?.active() || !readStageOutput().canTakeOver || typeof legacy.local.takeOverPerformance !== 'function') return false;
      stageTransferring = true;
      transport.pause(); pendingResume = false;
      try {
        const ready = await legacy.local.takeOverPerformance();
        if (!disposed && stageSession?.active()) status(ready ? 'Browser output ready. Playback stays paused until Play.' : 'Output transfer was not confirmed. Review the current owner.');
        return !!ready;
      } finally { stageTransferring = false; refreshSceneCue(); }
    }),
    stagePlay: () => play(), stagePause() { transport.pause(); },
    panicOutput() { view?.disconnectMorphController?.(); nativeGestures?.disarm('Panic'); stopPhysicalAudition(); stopScenePreview(); if (simulationWorkbench?.state().output !== undefined && simulationWorkbench.state().output !== 'off') void simulationWorkbench.close({ urgent: true }).then(() => status('Independent worker execution and output closure confirmed.'), error => status('Independent worker Panic: ' + error.message)); else if (nativeSimulationWorkbench) { const receipt = nativeSimulationWorkbench.dispose(); receipt.completion.then(() => { if (receipt.outcome !== 'complete') status('Native worker device cleanup remains unconfirmed.'); }); } midiConnectSerial++; soundSeedLab?.suspend(); shapeFoundry?.suspend(); physicalFeedback?.disarm(); ports.panic(); physicalPlayback?.stop(); physicalPlayback?.setEffectBypass?.('panic'); status('Owned output Panic requested; native device closure is reported separately.'); },
    lessonFromHelp: safe(async id => {
      const generation = documentGeneration;
      await openPerformanceScenes({ showBrowser: false });
      if (disposed || generation !== documentGeneration || stageSession?.active() || document.querySelector?.('dialog[open]')) return false;
      if (!physicalLessonView) throw new Error('This build has no installed physical lessons. The current project is unchanged.');
      physicalLessonView.open(id);
      return true;
    }),
    scenes: safe(openPerformanceScenes),
    transport(patch) { configureTransport(patch); if (patch.gameSpeed != null) legacy.setSpeed(patch.gameSpeed, { owned: true }); editRevision++; storageStatus(); persist(); if (!transport.getState().playing) scheduleRecovery(); },
    addLane: safe(async () => { if (!await rebuild({ projectNext: reduceMidiProject(project, { type: 'procgen/addLane' }) })) return false; state.laneId = project.procgen.lanes.at(-1).id; view.render(); return true; }),
    removeLane: safe(async () => { await rebuild({ projectNext: reduceMidiProject(project, { type: 'procgen/removeLane', laneId: selected().id }) }); }),
    duplicate() { const lane = selected(), pattern = lane.patterns?.[state.slot]; if (!pattern) return false; const slot = (state.slot + 1) % 4; dispatch({ type: 'procgen/pattern', laneId: lane.id, slot, patch: clone(pattern) }); state.slot = slot; view.render(); return true; },
    clear() { const lane = selected(), pattern = lane.patterns?.[state.slot]; if (!pattern) return false; dispatch({ type: 'procgen/pattern', laneId: lane.id, slot: state.slot, patch: { steps: pattern.steps.map(step => ({ ...step, enabled: false, tie: false })) } }); return true; },
    copy() { const pattern = selected().patterns?.[state.slot]; if (!pattern) return false; clipboard = clone(pattern); status('Phrase copied.'); return true; },
    paste() { if (!clipboard || !selected().patterns?.[state.slot]) return false; dispatch({ type: 'procgen/pattern', laneId: selected().id, slot: state.slot, patch: clone(clipboard) }); return true; },
    undo: safe(() => historyMove(undo, redo)),
    redo: safe(() => historyMove(redo, undo)),
    resetPattern() { if (!selected().patterns?.[state.slot]) return false; dispatch({ type: 'procgen/pattern', laneId: selected().id, slot: state.slot, patch: createProcgenPattern(selected().family, selected().role, state.slot) }); return true; },
    record(value) {
      if (disposed) return false;
      const before = ports.getState();
      if (value && recordingViewState(before).foreignRecording) { status('MIDI recording belongs to an earlier project state. Export it or clear the recording before starting another.'); return false; }
      const midiState = ports.configure({ recording: !!value }); state.recording = midiState.recording; noteEntries.clear();
      if (state.recording && (!recordingOrigin || !before.recordedEvents)) recordingOrigin = Object.freeze({ generation: documentGeneration, documentId });
      view.recording(state.recording, recordingViewState(midiState));
      if (state.recording) ports.recordTempo(transport.getState().bpm, transport.getState().beat);
      else if (value && midiState.lastConfigurationFailure?.reason === 'recording-index-budget') status('MIDI recording not started: ' + midiState.lastConfigurationFailure.message);
      return state.recording;
    },
    clearMidiRecording() {
      if (disposed) return false;
      if (ports.getState().recording) { status('Stop MIDI recording before clearing its retained events.'); return false; }
      ports.clearRecording(); recordingOrigin = null; noteEntries.clear(); view.recording(false, recordingViewState(ports.getState()));
      status('MIDI recording cleared. Prepared files and causal takes are unchanged.'); return true;
    },
    learn() {
      if (inputLease) { cancelInputEdits('canceled by user'); return false; }
      const lane = selected(), lease = { id: ++inputGestureSerial, documentGeneration, projectRevision,
        laneId: lane.id, slot: state.slot, index: state.step,
        inputEndpointEpoch: ports.getState().inputLiveness.connectionEpoch, armedAt: now(), policy: 'fixed-target' };
      if (!inputTarget(lease)) return false;
      inputLease = lease;
      view?.refreshLaneNavigation?.();
      const accept = event => {
        if (inputLease !== lease || lease.documentGeneration !== documentGeneration ||
            lease.inputEndpointEpoch !== ports.getState().inputLiveness.connectionEpoch || !inputTarget(lease)) {
          if (inputLease === lease) cancelInputEdits('target or input changed');
          return;
        }
        if (event.type !== 'noteOn') { ports.learnNext(accept); return; }
        inputLease = null;
        view?.refreshLaneNavigation?.();
        inputStep(event, true, lease);
      };
      ports.learnNext(accept); status('Play a MIDI note to learn this step.'); return true;
    },
    cancelLearn() { cancelInputEdits('canceled by user'); },
    input(id) { cancelInputEdits('input changed'); state.inputId = id || null; syncPorts(); view.renderInspector(); persist(); },
    clockOutput(id) { state.clockOutputId = id || null; syncPorts({ rearmClock: true }); persist(); },
    activateClockOutput() { syncPorts({ rearmClock: true }); },
    thru(value) { if (value) nativeGestures?.disarm('Thru enabled.'); state.thru = !!value; ports.configure({ thru: state.thru }); },
    connect: safe(async () => {
      const request = ++midiConnectSerial, generation = documentGeneration, world = runtime()?.world;
      const current = () => !disposed && request === midiConnectSerial && generation === documentGeneration && world === runtime()?.world;
      try {
        const midi = window.WebMidi || await loadDeferredWebMidi({ document, window });
        if (!current()) return false;
        if (!midi || midi.supported === false) throw new Error('Web MIDI is unavailable in this browser.');
        bindMidiEvents(midi);
        if (!midi.enabled) await midi.enable({ sysex: false });
        if (!current()) return false;
        if (!midi.enabled) throw new Error('MIDI access did not become available. Connect again to retry.');
        syncPorts({ rearmDefault: true }); view.renderInspector(); status('MIDI connected. Choose note and clock ports, then press Play.'); return true;
      } catch (error) { if (current()) throw error; return false; }
    }),
    expressionState(event) {
      const target = expressionTarget(event); return target ? Object.freeze({ ...midiParameterEvidence.read(target), endpointName: target.endpointName,
        endpointEpoch: target.endpointEpoch, available: target.available, channel: target.channel, canRequest: !stageSession?.active() }) : null;
    },
    expression(event) {
      const request = { ...event, type: event.type === 'pitchBend' ? 'bend' : event.type }, target = expressionTarget(request);
      if (!target || request.targetKey && request.targetKey !== target.key) { status('MIDI expression target changed. Review the current output before sending.'); return false; }
      let ticket;
      try { ticket = midiParameterEvidence.request(target, request.value, now()); }
      catch (error) { status('MIDI expression was not sent: ' + error.message); return false; }
      let submitted = false;
      try { submitted = ports.sendEvent({ type: target.parameter, value: request.value, channel: target.channel, outputId: target.outputId }) === true; }
      catch (error) { status('MIDI expression submission is unconfirmed: ' + error.message); }
      finally { midiParameterEvidence.settle(ticket, submitted, now()); view?.renderInspector?.(); }
      return submitted;
    },
    save: safe(async ({ asCopy = false, rename = false } = {}) => {
      if (pendingSaveGenerations.has(documentGeneration)) return false;
      if (saveOperations.size >= 32) throw new Error('Finish earlier project saves before starting another.');
      if (worldBusy) throw new Error('Wait for the world change to finish before saving.');
      pendingSaveGenerations.add(documentGeneration);
      if (savePresentationSerial === Number.MAX_SAFE_INTEGER) { pendingSaveGenerations.delete(documentGeneration); throw new Error('Save operation identity capacity is exhausted.'); }
      const saveOperation = { id: 'save:' + documentGeneration + ':' + (++savePresentationSerial), kind: 'save', source: operationBoundary(), documentGeneration, phase: 'naming', outcome: 'canceled', captured: null, accepted: null, errorCode: null }; saveOperations.set(documentGeneration, saveOperation);
      const wasPlaying = transport.getState().playing;
      const saveDocumentGeneration = documentGeneration, saveOperationSerial = operationSerial, saveOperationLease = currentOperation;
      let resumeStopGeneration = transportStopGeneration;
      let persistenceHold = null;
      try {
        beforeRestart(); resumeStopGeneration = transportStopGeneration;
        const promptName = asCopy || rename || !documentId;
        const name = promptName ? await view.requestProjectName({ value: savedName, isCurrent: () => !disposed && documentGeneration === saveDocumentGeneration && operationSerial === saveOperationSerial, title: asCopy ? 'Save project copy' : rename ? 'Rename project' : 'Project name' }) : savedName;
        if (name == null || disposed || documentGeneration !== saveDocumentGeneration || operationSerial !== saveOperationSerial) return false;
        if (!name.trim()) { status('Enter a project name to save.'); return false; }
        saveOperation.phase = 'quiescing'; view?.refreshOperational?.();
        // Aborting recovery does not synchronously release the observer copy.
        // Join it before the synchronous snapshot and unblock recovery as soon
        // as this save owns its data, even if the durable write is slow.
        persistenceHold = holdBackgroundPersistence();
        if (persistenceHold.waiting) await persistenceHold.completion;
        if (disposed || documentGeneration !== saveDocumentGeneration || operationSerial !== saveOperationSerial) return false;
        const resumeWasCurrent = transportStopGeneration === resumeStopGeneration;
        const session = capture(name, { resume: false }), revision = editRevision, lessonSnapshot = physicalLessonView?.isObserving() ? clone(lessonContext(session.project)) : null;
        persistenceHold.release(); persistenceHold = null;
        if (resumeWasCurrent) resumeStopGeneration = transportStopGeneration;
        const id = asCopy || !documentId ? createProcgenDocumentId(window.crypto) : documentId;
        const expectedRevision = asCopy || !documentId ? 0 : documentRevision;
        saveOperation.phase = 'finalizing'; saveOperation.captured = { ...operationBoundary(), documentId: id, editRevision: revision }; saveOperation.outcome = 'unknown'; view?.refreshOperational?.();
        const receipt = storage.saveDocument ? await storage.saveDocument(id, expectedRevision, session, createProcgenDocumentId(window.crypto).replace(/^doc:/, 'commit:')) :
          (await storage.save(name, session), null);
        saveOperation.outcome = 'committed'; saveOperation.accepted = { ...saveOperation.captured, documentId: receipt?.id ?? saveOperation.captured.documentId, storedRevision: receipt?.revision ?? null };
        if (disposed) return false;
        if (documentGeneration !== saveDocumentGeneration) return true;
        if (receipt) { documentId = receipt.id; documentRevision = receipt.revision; }
        recoveredDocument = null; savedName = name; savedRevision = revision; lastSavedAt = session.savedAt; lastStorageError = null; storageStatus();
        if (lessonSnapshot) physicalLessonView?.observeDocument({ kind: 'project-saved', documentId: receipt?.id ?? null, storedRevision: receipt?.revision ?? null, tick: lessonSnapshot.tick, durable: !!receipt }, lessonSnapshot);
        if (operationSerial === saveOperationSerial) status(editRevision === revision ? 'Saved ' + name + '.' : 'Snapshot saved; newer edits are unsaved.'); return true;
      } catch (error) {
        saveOperation.errorCode = String(error.code || error.name || 'save-error').slice(0, 96);
        if (saveOperation.phase !== 'finalizing') saveOperation.outcome = 'failed';
        if (disposed || documentGeneration !== saveDocumentGeneration || saveOperation.phase !== 'finalizing' && operationSerial !== saveOperationSerial) return false;
        if (saveOperation.outcome === 'committed') { saveOperation.outcome = 'committed-with-error'; throw error; }
        storageStatus(error); throw error;
      } finally {
        publishOperationReceipt(saveOperation, saveOperation.outcome, saveOperation.accepted, saveOperation.errorCode, saveOperation.captured);
        persistenceHold?.release();
        pendingSaveGenerations.delete(saveDocumentGeneration); saveOperations.delete(saveDocumentGeneration); if (!disposed) view?.refreshOperational?.();
        if (!disposed && wasPlaying && documentGeneration === saveDocumentGeneration && operationSerial === saveOperationSerial && !saveOperationLease?.signal.aborted &&
            transportStopGeneration === resumeStopGeneration && !transport.getState().playing) play();
      }
    }),
    saveAs: safe(() => handlers.save({ asCopy: true })),
    saveRecoveredCopy: safe(() => recoveredDocument?.documentGeneration === documentGeneration ? handlers.save({ asCopy: true }) : false),
    rename: safe(() => handlers.save({ rename: true })),
    cancelProjectPicker() {
      if (currentOperation?.kind === 'select-session' && currentOperation.phase !== 'committing') { const lease = currentOperation; lease.controller.abort(); finishOperation(lease, 'canceled'); view?.refreshOperational?.(); }
    },
    load: safe(async ({ review = false } = {}) => {
      if (review && !reviewAvailable()) return false;
      if (worldBusy) throw new Error('A world change is already running. Wait for it to finish.');
      const lease = beginOperation('select-session');
      try {
        const listing = await readForOperation(lease, async () => {
          const page = storage.listDocumentPage ? await storage.listDocumentPage({ signal: lease.signal }) : null;
          if (!ownsOperation(lease)) return null;
          const entries = page ? null : storage.listDocuments ? await storage.listDocuments() : await storage.list();
          let recovery = { state: 'unsupported', message: 'Recovery metadata is unavailable in this host.' };
          if (storage.getRecoverySummary) try { recovery = await storage.getRecoverySummary({ signal: lease.signal }); } catch (error) { if (!ownsOperation(lease)) throw error; recovery = { state: 'unavailable', message: String(error.message || error).slice(0, 240) }; }
          return { page, entries, recovery };
        });
        if (!listing.current) return false;
        const { page, entries, recovery } = listing.value; lease.reportPhase('selecting');
        const sourceForSelection = (id, selection = {}) => {
          if (id === 'recovery:checkpoint') { if (!storage.loadRecoveryOwned) throw new Error('Verified recovery loading is unavailable in this host.'); return storage.loadRecoveryOwned({ signal: lease.signal, expectedGeneration: selection.recoveryGeneration, expectedChecksum: selection.checksum }); }
          if (id === 'recovery:legacy') { if (selection.allowLegacy !== true || !storage.loadLegacyRecoveryOwned) throw new Error('Explicit consent is required to open unverified legacy recovery.'); return storage.loadLegacyRecoveryOwned({ signal: lease.signal }); }
          return storage.loadDocumentOwned ? storage.loadDocumentOwned(id, { signal: lease.signal, expectedRevision: selection.revision ?? null }) : storage.loadDocument ? storage.loadDocument(id) : Promise.resolve(storage.load(id)).then(session => ({ session, id: null, revision: 0 }));
        };
        const verifyRecovery = async () => {
          if (!ownsOperation(lease)) return null; lease.reportPhase('validating'); let record;
          try { const source = await readForOperation(lease, () => sourceForSelection('recovery:checkpoint')); record = source.value; if (!source.current) return null; if (record?.verification !== 'checksum-verified-recovery') throw new Error('This host did not verify the stored recovery bytes. The current project was kept.'); return record.summary || createProcgenProjectSummary(record.session, { id: 'recovery:checkpoint', kind: 'recovery-checkpoint', recoveryGeneration: record.generation, checksum: record.checksum, verification: 'checksum-verified' }); }
          finally { try { record?.release?.(); } finally { if (ownsOperation(lease)) lease.reportPhase('selecting'); } }
        };
        const pickerOptions = { recovery, verifyRecovery, readNamedSummary: async id => { if (!storage.getDocumentSummary) return null; const source = await readForOperation(lease, () => storage.getDocumentSummary(id, { signal: lease.signal })); return source.current ? source.value : null; }, refreshRecovery: async () => { if (!storage.getRecoverySummary) return null; const source = await readForOperation(lease, () => storage.getRecoverySummary({ signal: lease.signal })); return source.current ? source.value : null; } };
        const loadSelected = async (id, selection = {}) => {
          if (!ownsOperation(lease)) return false;
          if (typeof id !== 'string' || !id || id.length > 512) throw new Error('The selected project identity is unavailable. Refresh its metadata before opening.');
          if (review && !await approveReplacement(lease)) return false;
          if ((lease.openAttempts || 0) === Number.MAX_SAFE_INTEGER) throw new Error('Project Open attempt identity capacity is exhausted.');
          const attempt = { id: lease.id + ':open:' + (lease.openAttempts = (lease.openAttempts || 0) + 1), source: operationBoundary() };
          lease.reportPhase('reading');
          const preferenceHold = preferenceWriter?.suspend(); let record, loaded = false;
          try {
            const source = await readForOperation(lease, async () => {
              if (preferenceHold) await preferenceHold.completion;
              if (!ownsOperation(lease)) return null;
              return sourceForSelection(id, selection);
            });
            record = source.value;
            if (!source.current) return false;
            if (review && lease.reviewedIdentity !== getReplacementReview().identity && !await approveReplacement(lease)) return false;
            if (selection.revision != null && !id.startsWith('recovery:') && record.revision !== selection.revision) throw new Error('This project changed after selection. Refresh its metadata before opening.');
            lease.reportPhase('validating');
            loaded = await loadSession(record.session, lease, { signal: record.signal });
            if (loaded) {
              if (id.startsWith('recovery:')) { recoveredDocument = { documentGeneration, summary: record.summary || createProcgenProjectSummary(record.session, { id, kind: id === 'recovery:legacy' ? 'legacy-recovery' : 'recovery-checkpoint', recoveryGeneration: record.generation, checksum: record.checksum }) }; status('Recovery checkpoint loaded paused. Save a recovered copy to keep it as a new named project.'); }
              else { recoveredDocument = null; documentId = record.id; documentRevision = record.revision; savedRevision = editRevision; lastSavedAt = record.session.savedAt;
                const context = lessonContext(); physicalLessonView?.observeDocument({ kind: 'project-reopened', documentId: record.id, storedRevision: record.revision, tick: context.tick, durable: !!record.id && Number.isSafeInteger(record.revision) }, context); }
              storageStatus(); finishOperation(lease, 'committed');
            }
            return loaded;
          } catch (error) {
            if (loaded) finishOperation(lease, 'committed-with-error', error);
            else if (ownsOperation(lease)) try { status('Project Open refused: ' + (error?.message || String(error)), { severity: 'warning', scope: 'operation', operationId: attempt.id, target: attempt.source.documentIdentity, createdRevision: attempt.source.editRevision, code: 'project-open-refused', present: false, detail: JSON.stringify({ projectId: id.slice(0, 192), selectedRevision: Number.isSafeInteger(selection.revision) ? selection.revision : null, recoveryGeneration: Number.isSafeInteger(selection.recoveryGeneration) ? selection.recoveryGeneration : null, cause: String(error?.code || error?.name || 'read-error').slice(0, 96) }) }); } catch { /* Failed-attempt history cannot replace the original error. */ }
            throw error;
          }
          finally { try { record?.release?.(); } finally { preferenceHold?.release(); if (ownsOperation(lease)) lease.reportPhase('selecting'); } }
        };
        if (page && view.showProjectPage) view.showProjectPage(page, loadSelected, async (cursor, query) => {
          const next = await readForOperation(lease, () => storage.listDocumentPage({ cursor, query, signal: lease.signal }));
          return next.current ? next.value : null;
        }, pickerOptions);
        else view.showProjects(entries || page.items, loadSelected, pickerOptions);
        return ownsOperation(lease);
      } catch (error) { if (!ownsOperation(lease)) return false; finishOperation(lease, 'failed', error); throw error; }
      finally { if (!ownsOperation(lease)) finishOperation(lease); }
    }),
    reclaimRecovery: safe(async () => { await storage.removeRecovery?.(); status('Old recovery checkpoint removed. Named projects were kept.'); }),
    import: safe(/** @param {import('./ProcgenBoundaryContracts.js').ProjectImportFile} file @param {{review?: boolean}} options */ async (file, { review = false } = {}) => {
      if (review && !reviewAvailable()) return false;
      if (worldBusy) throw new Error('A world change is already running. Wait for it to finish.');
      const lease = beginOperation('import');
      let computed = null, imported = false, importFailure = null;
      /** @type {import('./ProcgenBoundaryContracts.js').PreferenceReadHold | null} */
      let preferenceHold = null;
      try {
        const source = await readForOperation(lease, async () => {
          if (file?.size != null && (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > MAX_SESSION_FILE_BYTES)) throw new Error('Project file exceeds the 64 MiB import limit.');
          if (review && !await approveReplacement(lease)) { lease.controller.abort(); return null; }
          if (!ownsOperation(lease)) return null; lease.reportPhase('validating');
          const generation = documentGeneration, revision = editRevision, inputBytes = file.size ?? 0;
          preferenceHold = preferenceWriter?.suspend();
          if (preferenceHold) await preferenceHold.completion; lease.signal.throwIfAborted();
          return backgroundJobs.compute({ kind: 'parse-json', ownerId: 'procgen-import', ownerEpoch: generation,
            sourceRevision: `${generation}:${revision}`, inputBytes, estimatedPeakBytes: Math.min(400 * 1048576, 64 * 1048576 + inputBytes * 24),
            signal: lease.signal, budgetAdapter: resourceBudget, isCurrent: () => ownsOperation(lease) && documentGeneration === generation && editRevision === revision,
            prepareInput: async ({ signal }) => {
              if (typeof file.stream !== 'function') return file.text();
              const bytes = await readBrowserBuildResponse(new globalThis.Response(file.stream()), MAX_SESSION_FILE_BYTES, signal);
              return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
            }, onProgress: phase => status(`Preparing project: ${phase.phase}.`) });
        });
        computed = source.value;
        if (!source.current) return false;
        if (review && lease.reviewedIdentity !== getReplacementReview().identity && !await approveReplacement(lease)) { lease.controller.abort(); return false; }
        imported = await loadSession(computed.value, lease); return imported;
      } catch (error) { importFailure = error; throw error; }
      finally { try { computed?.release(); } finally { finishOperation(lease, imported ? 'committed' : lease.signal.aborted ? 'canceled' : 'failed', importFailure); preferenceHold?.release(); } }
    }),
    export: safe(() => prepareProjectExport()),
    exportMidi: safe(prepareMidiExport),
    inspectMidiClip: safe(inspectMidiClip),
    exportPhysicalTakeMidi: safe(preparePhysicalTakeMidi),
    exportClipManifest() {
      if (!preparedManifest) { status('No optional Clip manifest is prepared.'); return null; }
      const receipt = deliverArtifactToAnchor(preparedManifest, { document, windowRef: window });
      status(receipt.state === 'delivery-requested' ? 'Optional Clip attribution and coverage manifest download requested. It contains source identities.' : 'The manifest remains prepared; retry its download.');
      publishExportState(); return receipt;
    },
    retryExport() {
      if (exportPicker || activeExportAbort) { status('Finish the current file delivery before retrying.'); return null; }
      const receipt = deliverPrepared();
      if (!receipt) { status('No prepared file is available to retry.'); return null; }
      if (receipt.state === 'delivery-requested') status('Prepared file download requested again. Check your browser downloads.');
      return receipt;
    },
    discardExport() {
      const preparing = !!archiveExportPreparation || !!midiExportPreparation || currentOperation?.kind === 'export';
      archiveExportPreparation?.controller.abort(); midiExportPreparation?.controller.abort();
      if (currentOperation?.kind === 'export') currentOperation.controller.abort();
      ++exportPreparationRevision;
      if (!preparedExport) { publishExportState(); if (preparing) status('File preparation canceled. The source project is unchanged.'); return preparing; }
      exportPicker = null; preparedExport.discard(); preparedManifest?.discard(); preparedExport = preparedManifest = null; lastDelivery = null;
      publishExportState(); status('Prepared file discarded. The source project is unchanged.'); return true;
    },
    cancelExportDelivery() {
      if (archiveExportPreparation) { archiveExportPreparation.controller.abort(); status('Canceling archive preparation. The previous prepared file remains ready.'); return true; }
      if (midiExportPreparation) { midiExportPreparation.controller.abort(); status('Canceling MIDI preparation. The previous prepared file remains ready.'); return true; }
      if (exportPicker) {
        cancelExportPicker();
        status('Save selection canceled. A late file choice will be ignored.'); return true;
      }
      if (!activeExportAbort) return false;
      activeExportAbort.abort(); status('Canceling file delivery. The prepared file remains ready.'); return true;
    },
    retryDisplay() { return renderer()?.recover?.() || false; },
    async savePreparedExport() {
      if (!preparedExport) { status('Prepare a project or MIDI export first.'); return null; }
      if (activeExportAbort || exportPicker) { status('A file delivery is already in progress.'); return null; }
      const artifact = preparedExport, request = { artifact }; exportPicker = request;
      lastDelivery = Object.freeze({ deliveryId: null, artifactId: artifact.artifactId, sinkKind: 'file-picker',
        state: 'selecting', bytesWritten: 0, errorKind: null, evidence: 'awaiting-selection' });
      const picking = requestExportFileHandle(artifact, { windowRef: window });
      publishExportState();
      const selected = await picking, ownsSelection = exportPicker === request;
      if (ownsSelection) exportPicker = null;
      if (disposed || !ownsSelection || preparedExport !== artifact) {
        const replaced = disposed || preparedExport !== artifact;
        return Object.freeze({ deliveryId: null, artifactId: artifact.artifactId, sinkKind: 'file-picker', state: 'canceled', bytesWritten: 0,
          errorKind: replaced ? 'source-replaced' : 'cancelled', evidence: replaced ? 'artifact-retired-before-delivery' : 'selection-revoked' });
      }
      if (selected.state !== 'selected') {
        if (selected.errorKind === 'artifact-expired') artifact.discard();
        lastDelivery = Object.freeze({ deliveryId: null, artifactId: artifact.artifactId, sinkKind: 'file-picker',
          state: selected.state, bytesWritten: 0, errorKind: selected.errorKind, evidence: 'picker-result' });
        status(selected.state === 'canceled' ? 'File picker canceled. The prepared file remains ready.' :
          `Save file unavailable: ${selected.errorKind}. The prepared file remains ready.`);
        publishExportState();
        return lastDelivery;
      }
      const controller = new AbortController(); activeExportAbort = controller;
      lastDelivery = Object.freeze({ deliveryId: null, artifactId: artifact.artifactId, sinkKind: 'file-handle',
        state: 'writing', bytesWritten: 0, errorKind: null, evidence: 'delivery-in-progress' });
      publishExportState();
      let delivery;
      try { delivery = await deliverArtifactToFileHandle(artifact, selected.handle, { signal: controller.signal }); }
      finally { if (activeExportAbort === controller) activeExportAbort = null; }
      if (!disposed && preparedExport === artifact) {
        lastDelivery = delivery;
        status(delivery.state === 'close-acknowledged' ? 'File stream closed successfully. Verify the saved file before relying on it.' :
          `File delivery ${delivery.state}: ${delivery.errorKind}. The prepared file remains ready.`);
        publishExportState();
      }
      return delivery;
    },
    new: safe(({ review = false } = {}) => { const perform = lease => rebuild({ seed: freshProcgenSeed(window.crypto, project.procgen.seed), fresh: true, admittedLease: lease }); return review ? runReviewedReplacement('rebuild', perform) : perform(null); }),
    reroll: safe(() => rebuild({ seed: freshProcgenSeed(window.crypto, project.procgen.seed) })),
    replay: safe(() => rebuild()), rebuild: safe(worldSettings => rebuild({ worldSettings })), seed: safe(seed => rebuild({ seed: Number(seed) >>> 0 })),
    cameraState: () => director?.state(),
    cameraCommand(mode) {
      const selection = worldInspector?.getState().selection, render = renderer();
      director?.select(mode, mode === 'pin' || mode === 'actor' ? selection : null, render?.motionPolicy?.presentationTime() ?? now());
      return director?.state();
    },
    observe(patch) {
      state.observerMode = patch.mode ?? state.observerMode; state.observerLane = patch.laneId ?? state.observerLane; state.observerHold = patch.holdSeconds ?? state.observerHold;
      const render = renderer(), index = project.procgen.lanes.findIndex(lane => lane.id === state.observerLane);
      if (state.observerMode !== 'director') director?.manual();
      if (state.observerMode === 'overview') { if (render) render.followLaneIndex = null; render?.camera?.setZoom?.(render.camera.minimumScale()); }
      else if (state.observerMode === 'follow') { if (index >= 0) { view?.revealLane?.(state.observerLane); if (render) render.followLaneIndex = index; } render?.camera?.followFrontier?.(); view.render(); }
      else { render?.cctv?.setEnabled?.(true); render?.cctv?.setMode?.('director'); handlers.cameraCommand('director'); }
      persist();
    }
  };
  const canCommand = (name, args = []) => {
    if (disposed || typeof handlers[name] !== 'function' || stageSession && !stageSession.permitsCommand(name, args)) return false;
    if ((worldBusy || currentOperation?.phase === 'committing') && ['new', 'load', 'import', 'save', 'saveAs', 'saveRecoveredCopy', 'export', 'rebuild'].includes(name)) return false;
    if (['new', 'load', 'import'].includes(name) && (pendingSaveGenerations.has(documentGeneration) || currentOperation?.kind === 'export' || midiExportPreparation || archiveExportPreparation)) return false;
    if (name === 'saveRecoveredCopy' && recoveredDocument?.documentGeneration !== documentGeneration) return false;
    if (pendingSaveGenerations.has(documentGeneration) && ['save', 'saveAs', 'saveRecoveredCopy'].includes(name)) return false;
    if (name === 'copy' || name === 'paste') return !!selected().patterns?.[state.slot] && (name === 'copy' || !!clipboard);
    if (name === 'undo' || name === 'redo') {
      const stack = name === 'undo' ? undo : redo;
      return !pendingHistory && !worldBusy && !physicalAuthoringAbort && stack.length > 0 &&
        (!physicalHistory.get(stack.at(-1)) || !(causalTake || causalTakeStart || causalTakeStop));
    }
    return true;
  };
  for (const [name, action] of Object.entries(handlers)) if (typeof action === 'function') handlers[name] = (...args) => {
    if (stageSession && !stageSession.permitsCommand(name, args)) return stageSession.reject();
    try { const result = Reflect.apply(action, undefined, args); refreshSceneCue(); return result?.then ? Promise.resolve(result).finally(refreshSceneCue) : result; } catch (error) { refreshSceneCue(); throw error; }
  };
  const nativeHost = document.getElementById?.('procgenNativeMidiHost') || document.getElementById?.('midiDevicesView');
  if (nativeHost) nativeMidiView = createNativeMidiDisclosure({ document, container: nativeHost, activate: nativeMidiRoutes.activate,
    connectPhysicalInput(create, onChange, routes) {
      if (disposed) throw new Error('The physical instrument has retired.');
      const owner = create({input:routes.input,getWorld:()=>runtime()?.world,onChange,
        canMap:()=>!disposed && !document.hidden && !state.thru && !ports.getOperationalState().inputId && routes.allowsPhysicalInput() &&
          !worldBusy && !pendingHistory && !physicalAuthoringAbort && !causalTakeStart && !causalTakeStop && !simulationWorkbench?.state().active,
        submit(world,command,source) {
          if (world!==runtime()?.world || world._stepping) throw new Error('Wait for a completed physical boundary.');
          const proposal=world.prepareIntervention(command);
          if (causalTake) {
            const boundary={tick:world.tickIndex,generation:world.generation};
            const observation={version:1,kind:'external-observation',effect:'observation-only',
              sourceId:command.id+'@'+source.sourceTimestampNs+'ns/arrival-'+source.arrivalMonoUs+'us',timestamp:source.observedHostMs,
              bytes:source.words.flatMap(word=>[word>>>24,(word>>>16)&255,(word>>>8)&255,word&255])};
            if (causalTake.recordInput(observation,boundary).status!=='accepted' ||
                causalTake.recordIntervention(command,proposal.outcome,boundary).status!=='accepted')
              throw new Error('The take refused this native gesture.');
          }
          return proposal.commit();
        }
      });
      nativeGestures=owner; return owner;
    },
    getLanes: () => project.procgen.lanes, getSelectedLaneId: () => state.laneId, onStatus: status,
    onAssign(laneId, route) { const result = dispatch({ type: 'procgen/lane', laneId, patch: { outputId: route.outputId, channel: route.channel + 1, ...(route.reconnectIntent ? { nativeRouteIntent: route.reconnectIntent } : procgenLane(project.procgen.lanes, laneId)?.outputId !== route.outputId ? { nativeRouteIntent: null } : {}) } }); if (result === false) throw new Error('Finish the current operation before changing lane routes'); },
    onSaveOrgan(laneId, organ) { const result = dispatch({ type: 'procgen/lane', laneId, patch: { organ, ...(organ.routeMode === 'primary' ? { piano: null, orchestral: null, percussion: null, externalPercussion: false } : {}) } }); if (result === false) throw new Error('Finish the current operation before changing organ/rotary policy'); },
    onSaveScoreContext(laneId, scoreContext) { const result = dispatch({ type: 'procgen/lane', laneId, patch: { scoreContext } }); if (result === false) throw new Error('Finish the current operation before changing authored score context'); },
    onSaveOrganControls(laneId, organControls) { const result = dispatch({ type: 'procgen/lane', laneId, patch: { organControls } }); if (result === false) throw new Error('Finish the current operation before changing drawbars or rotary controls'); },
    onSavePiano(laneId, piano) { const result = dispatch({ type: 'procgen/lane', laneId, patch: { piano, ...(procgenLane(project.procgen.lanes, laneId)?.organ?.routeMode === 'primary' ? { organ: null } : {}), orchestral: null, percussion: null, externalPercussion: false } }); if (result === false) throw new Error('Finish the current operation before changing the piano policy'); },
    onSavePianoControls(laneId, pianoControls) { const result = dispatch({ type: 'procgen/lane', laneId, patch: { pianoControls } }); if (result === false) throw new Error('Finish the current operation before changing shared pedals'); },
    onSaveArticulation(laneId, orchestral) { const result = dispatch({ type: 'procgen/lane', laneId, patch: { orchestral, ...(procgenLane(project.procgen.lanes, laneId)?.organ?.routeMode === 'primary' ? { organ: null } : {}), piano: null, percussion: null, externalPercussion: false } }); if (result === false) throw new Error('Finish the current operation before changing articulation intent'); },
    onSavePercussion(laneId, percussion) { const result = dispatch({ type: 'procgen/lane', laneId, patch: { percussion, ...(procgenLane(project.procgen.lanes, laneId)?.organ?.routeMode === 'primary' ? { organ: null } : {}), piano: null, orchestral: null, externalPercussion: true } }); if (result === false) throw new Error('Finish the current operation before changing percussion roles'); },
    onSaveParameterMappings(laneId, deviceParameters) { const result = dispatch({ type: 'procgen/lane', laneId, patch: { deviceParameters } }); if (result === false) throw new Error('Finish the current operation before changing device-expression mappings'); },
    onRequestPatch(laneId, intent) { const result = dispatch({ type: 'procgen/lane', laneId, patch: { devicePatch: intent, bankMSB: intent.bankPC[0], bankLSB: intent.bankPC[1], externalProgram: intent.bankPC[2] } }); if (result === false) throw new Error('Finish the current operation before selecting a device patch'); },
    onBindPatch(laneId, intent, route) { const result = dispatch({ type: 'procgen/lane', laneId, patch: { devicePatch: intent, bankMSB: intent.bankPC[0], bankLSB: intent.bankPC[1], externalProgram: intent.bankPC[2], outputId: route.outputId, channel: route.channel + 1 } }); if (result === false) throw new Error('Finish the current operation before binding the device patch'); },
    onAssignMany(rows) { const result = dispatch({ type: 'procgen/nativeRoutes', routes: rows.map(row => ({ laneId: row.laneId, outputId: row.route?.outputId || row.outputId, channel: row.route ? row.route.channel + 1 : null, nativeRouteIntent: row.route?.reconnectIntent || ((row.route?.outputId || row.outputId) === procgenLane(project.procgen.lanes, row.laneId)?.outputId ? procgenLane(project.procgen.lanes, row.laneId)?.nativeRouteIntent || null : null) })) }); if (result === false) throw new Error('Finish the current operation before changing lane routes'); }
  });
  view = createView({ document, window, resourceBudget, getProject: () => project, getRuntime, getDocumentIdentity: () => documentGeneration, getDocumentStatus,
    getArmedLaneIds: () => [inputLease?.laneId, state.recording && procgenLane(project.procgen.lanes, state.laneId)?.mode === 'pattern' ? state.laneId : null].filter(Boolean), dispatch, handlers, canCommand, state });
  const outputRouteKey = state => JSON.stringify([state.selectedBackend, state.enabled === true, state.outputId ?? null]);
  const expressionOutputKey = state => JSON.stringify([state.selectedBackend, state.enabled === true, state.outputId ?? state.selectedOutputId ?? null, state.outputGeneration ?? null]);
  const initialOutput = legacy.local.getState();
  const leaseKey = output => {
    const lease = output.performanceLease || output.audio?.performanceLease;
    return [lease?.status, lease?.leaseEpoch, lease?.reason, output.status === 'starting'].join('|');
  };
  let observedLease = leaseKey(initialOutput);
  let observedOutputRoute = outputRouteKey(initialOutput), observedMidiActivation = initialOutput.selectedBackend === 'midi' && initialOutput.enabled === true;
  let observedExpressionOutput = expressionOutputKey(initialOutput);
  const unsubscribeOutputState = legacy.local.subscribe?.(state => {
    if (disposed) return; const current = state || legacy.local.getState(), next = outputRouteKey(current), midiActivation = current.selectedBackend === 'midi' && current.enabled === true, rearmDefault = midiActivation && !observedMidiActivation;
    observedMidiActivation = midiActivation;
    const nextLease = leaseKey(current), changed = next !== observedOutputRoute || nextLease !== observedLease;
    observedLease = nextLease;
    if (next !== observedOutputRoute) { observedOutputRoute = next; syncPorts({ rearmDefault }); }
    if (changed && (stageSession?.active() || sceneLoader)) refreshSceneCue();
    view?.refreshOperational?.();
    const expressionOutput = expressionOutputKey(current);
    if (expressionOutput !== observedExpressionOutput) { observedExpressionOutput = expressionOutput; view?.renderInspector?.(); }
  });
  if (typeof unsubscribeOutputState === 'function') listeners.push(unsubscribeOutputState);
  const unregisterPerformanceStop = legacy.local.audio?.registerPerformanceStop?.(async reason => {
    const suspended = ['page-suspended', 'page-frozen', 'bfcache-revalidation'].includes(reason);
    handlers.stopOutput({ preservePosition: suspended }); state.recording = false; state.thru = false; ports.configure({ recording: false, thru: false });
    view?.recording?.(false, recordingViewState(ports.getState()));
    // Returning to the same output after takeover must not revive a prior GO.
    await Promise.all([sceneLoader?.cancel(),
      stopCausalTake({ reason: reason === 'audio-runtime-change' ? 'audio-runtime-change' : 'cross-tab-performance-stop' })]);
    if (ports.getState().lastCleanup?.uncertain) throw new Error('Owned MIDI release is unconfirmed; performance takeover remains blocked.');
  });
  if (typeof unregisterPerformanceStop === 'function') listeners.push(unregisterPerformanceStop);
  if (saved?.project?.procgen?.version !== 2 && saved?.project?.procgen) {
    try {
      const conversion = convertLegacyProcgenWorkstationProject(saved.project, { strategy: 'physical-default' });
      view.offerLegacyConversion?.(conversion.report, safe(async () => {
        if (!await rebuild({ projectNext: conversion.project })) return false;
        view.clearLegacyConversion?.(); status('Previous setup converted to the physical play model.');
        return true;
      }));
    } catch (error) { status(error?.message || 'Previous setup requires an explicit physical conversion.'); }
  }
  const unsubscribeProject = legacy.subscribeProject?.(next => { if (!disposed && !writingLegacy && next !== project) syncProject(next, { fromLegacy: true }); });
  if (unsubscribeProject) listeners.push(unsubscribeProject);
  const syncLegacyControls = () => {
    if (legacy.settings.speed !== lastLegacySpeed) { lastLegacySpeed = legacy.settings.speed; configureTransport({ gameSpeed: lastLegacySpeed }); persist(); }
    if (legacy.isPaused() === transport.getState().playing) { if (legacy.isPaused()) transport.pause(); else play(); }
  };
  for (const id of ['procgenPause', 'procgenSpeedUp', 'procgenSpeedDown', 'procgenSpeed', 'procgenSpeedReadout']) {
    const el = document.getElementById(id); listen(el, 'click', syncLegacyControls); listen(el, 'change', syncLegacyControls); listen(el, 'contextmenu', syncLegacyControls);
  }
  listen(document, 'keyup', syncLegacyControls);
  listen(document, 'keydown', event => { if (event.key === 'Escape' && inputLease) cancelInputEdits('canceled by user'); });
  pageLifecycle = createProcgenPageLifecycle({ document, window, suspend: ({ reason }) => {
    toolGate.cancel();
    if (exportPicker) cancelExportPicker();
    physicalAuthoringAbort?.abort(); physicalAuthoringView?.suspend(); acousticFieldEditor?.suspend(); physicalMappingsView?.suspend(); quarryEchoView?.suspend(); crossExcitationView?.suspend(); travelColorationView?.suspend(); spectralFreezeView?.suspend(); sympatheticMapView?.suspend(); rectangularMembraneView?.suspend(); physicalJunctionView?.suspend();
    soundSeedLab?.suspend(); shapeFoundry?.suspend();
    stopPhysicalAudition(); stopScenePreview();
    void masterCapture?.suspend();
    causalAudioRender?.suspend();
    invalidateInspection(); causalWorkbenchSourceSerial++;
    if (simulationWorkbench) { const receipt = simulationWorkbench.dispose(); receipt.completion.then(() => { if (receipt.outcome !== 'complete') status('Worker candidate retirement remains unresolved.'); }); }
    const workbench = causalWorkbench;
    if (workbench) void workbench.dispose().then(() => { if (causalWorkbench === workbench) causalWorkbench = null; }, error => status('Branch recovery: ' + error.message));
    state.thru = false; ports.configure({ recording: false, thru: false });
    beforeRestart({ suspendOwned: true }); ports.stopPerformance?.(reason); legacy.local.stop?.();
    const preferences = preferenceWriter?.state();
    if (persistTimer != null || !preferences || preferences.durableRevision !== editRevision &&
        preferences.pendingRevision !== editRevision) persist({ immediate: true });
    const suspendedWorld = runtime()?.world, suspendedGeneration = documentGeneration;
    const ensureRecovery = () => {
      if (disposed || worldBusy || recoveryOwnershipFailure || suspendedGeneration !== documentGeneration ||
          runtime()?.world !== suspendedWorld || transport.getState().playing) return;
      const currentBoundary = pausedBoundary(suspendedWorld);
      if (recoveryState === 'saved' && lastRecoveryCommit?.documentGeneration === suspendedGeneration &&
          durableRecoveryRevision === editRevision && durableRecoveryTick === suspendedWorld?.tickIndex &&
          durablePausedBoundary !== null && currentBoundary && durablePausedBoundary.every((v,i)=>v===currentBoundary[i])) return;
      void recover();
    };
    if (recoveryPending) void recoveryCompletion.then(ensureRecovery);
    else ensureRecovery();
    if (causalTake || causalTakeStart) void stopCausalTake({ reason }).catch(error => status('Causal take finalization: ' + error.message));
    status('Page suspended. Press Play after returning to resume.');
  }, restore: ({ paused }) => {
    if (!paused) return;
    transport.pause(); ports.flush(); view?.transport(transport.getState());
    if (state.tab === 'MIDI') view?.renderInspector?.();
    status('Page restored paused. Press Play to resume.');
  } });
  listeners.push(() => pageLifecycle.dispose());
  listen(document.getElementById('procgenPanic'), 'click', () => handlers.panicOutput());
  const disconnected = () => { syncPorts(); view.renderInspector(); };
  const connected = () => { syncPorts(); view.renderInspector(); status('MIDI device connected. Press Play or send MIDI Start/Continue to resume.'); };
  let midiEventOwner = null;
  const bindMidiEvents = midi => {
    if (midiEventOwner === midi) return;
    midiEventOwner?.removeListener?.('disconnected', disconnected); midiEventOwner?.removeListener?.('connected', connected);
    midiEventOwner = midi; midiEventOwner?.addListener?.('disconnected', disconnected); midiEventOwner?.addListener?.('connected', connected);
  };
  bindMidiEvents(window.WebMidi);
  listeners.push(() => bindMidiEvents(null));
  let interventionSerial = 0;
  const canWorldShortcut = action => !disposed && (action === 'restartLevel' ? !stageSession?.active() :
    action === 'nuke' || action === 'nukeInstant' ? !stageSession?.active() && !!runtime()?.world && !worldBusy && !causalTakeStart && !causalTakeStop : true);
  const releasePhysicalControls = legacy.setPhysicalControlOwner?.({
    localRoutingMode: () => project.procgen.lanes.some(lane => lane.mode === 'pattern') ? 'game-events' : 'physical',
    presentOutputLabel: label => !disposed && view?.presentOutputLabel?.(label) === true,
    getRecipeSpeed: () => transport.getState().gameSpeed, canActivateOutput: () => !stageSession?.active(), canShortcut: canWorldShortcut,
    getShareExportDescriptor, prepareShareExport, revealPreparedExport: () => view?.revealPreparedExport?.(),
    closeInputPanel: () => nativeGestures?.disarm('Panel closed.'),
    canRestart: () => !stageSession?.active() || stageSession.reject(), outputChanged: refreshSceneCue, operationalChanged: () => view?.refreshOperational?.(),
    speed(value) { configureTransport({ gameSpeed: value }); legacy.setSpeed(value, { owned: true }); lastLegacySpeed = legacy.settings.speed; persist(); refreshSceneCue(); return value; },
    step() {
      const source = runtime(), timer = source?.world?.timer;
      if (disposed || worldBusy || stageSession?.active() || causalTakeStart || causalTakeStop || causalClockBlocked && causalTake || !timer || typeof source.lanes?.step !== 'function') return false;
      transport.pause(); if (causalClockBlocked && causalTake) return false;
      const state = transport.getState(), speedFactor = state.nominalSpeed;
      if (!recordCausalControl('input', { version: 2, kind: 'transport-state', playing: false, speedFactor })) { causalClockBlocked = true; return false; }
      timer.speedFactor = speedFactor;
      try { source.lanes.step(); return true; }
      finally {
        timer.speedFactor = 0;
        if (!recordCausalControl('input', { version: 2, kind: 'transport-state', playing: false, speedFactor: 0 })) causalClockBlocked = true;
      }
    },
    nuke(laneId) {
      const world = runtime()?.world; if (!canWorldShortcut('nuke')) return false;
      const command = { id: `manual-nuke:${world.generation}:${world.tickIndex}:${++interventionSerial}`, kind: laneId == null ? 'nuke-all' : 'nuke-lane',
        origin: 'manual', target: { generation: world.generation, ...(laneId == null ? {} : { laneId }) }, applyAtTick: world.tickIndex + 1 };
      const proposal = world.prepareIntervention(command);
      if (causalTake) {
        const receipt = causalTake.recordIntervention(command, proposal.outcome, { tick: world.tickIndex, generation: world.generation });
        if (receipt.status !== 'accepted') { status('Nuke was not applied: take input admission failed.'); return false; }
      }
      return proposal.commit().status === 'queued';
    }
  });
  prepareSettings(); setLegacyProject(project, { persist: false }); legacy.setSpeed(transport.getState().gameSpeed); lastLegacySpeed = legacy.settings.speed; view.render(); view.transport(transport.getState()); storageStatus();
  return { getProject: () => project, getInputEditLease: () => inputLease && Object.freeze({ ...inputLease }),
    getMidiRecordingState: () => Object.freeze(recordingViewState(ports.getState())),
    getExportState: () => Object.freeze({ artifact: preparedExport?.metadata() || null, manifest: preparedManifest?.metadata() || null, delivery: lastDelivery, preparation: exportPreparationState(),
      preparationReceipt: lastMidiExportReceipt?.artifactId === preparedExport?.artifactId ? lastMidiExportReceipt?.receipt || null : null }),
    getDisplayDiagnostics: options => view.displayScheduler?.diagnostics(options) || null,
    getNoticeState: () => view.noticeState?.() || null,
    getCausalAudioRenderState: () => causalAudioRender?.state() || null,
    getNavigationDiagnostics: () => view.navigationDiagnostics?.() || null,
    getVariationState: () => patchVariations?.state() || null,
    getSoundSeedState: () => soundSeedLab?.state() || null,
    getPreferenceState: () => preferenceWriter?.state() || null,
    getDocumentState: () => Object.freeze({ id: documentId, revision: documentRevision, editRevision, savedRevision,
      dirty: editRevision !== savedRevision, savedAt: lastSavedAt }),
    getOperationState: () => currentOperation ? Object.freeze({ kind: currentOperation.kind, generation: currentOperation.generation, aborted: currentOperation.signal.aborted }) : null,
    getResourceDiagnostics: () => resourceBudget?.diagnostics() || null,
    inspectResourceOwners: () => resourceBudget?.inspectOwners?.() || null,
    getRecoveryState: () => Object.freeze({ snapshot: Object.freeze({ ...recoverySnapshotStats }), state: recoveryState, pendingRevision: editRevision, durableRevision: durableRecoveryRevision,
      durableTick: durableRecoveryTick, durableGeneration: durableRecoveryGeneration, error: recoveryError, retirement: recoveryRetirement, lastCommit: lastRecoveryCommit, journal: getProcgenRecoveryJournal(runtime()?.world)?.stats() || null, storage: storage.getState?.().recoveryPages || null }),
    getStartupPlan: () => ({ ...startupPlan, project: clone(startupPlan.project) }), getLaneAssignments: () => project.procgen.lanes.map(lane => lane.worldThemeId),
    laneMixView: laneId => physicalPlayback?.laneMixView(laneId),
    getOperationalSnapshot, getReplacementReview, getDocumentStatus, reportStartupFailure,
    getPlaybackState: () => { const output = legacy.local.getState(), activity = output.selectedBackend === 'midi' ? ports.getOutputActivity() : router()?.scheduler?.getOutputActivity?.(); return { ...output,
      activeNotes: activity?.activeNotes || 0, pendingNotes: activity?.pendingNotes || 0, noteActivityAvailable: !!activity,
      pressure: output.selectedBackend === 'midi' ? ports.getState().pressure : router()?.scheduler?.getOutputPressure?.() || ports.getState().pressure }; },
    prepareSettings, bindRuntime, beforeRestart, stopCausalTake, prepareSceneAdoption, loadSession, capture, recover, dispatch, play, handlers, state, transport, ports, engine,
    getPhysicalAnalysis: () => physicalPlayback?.engine.physicalAnalysis() || null, getPhysicalDiagnostics: () => physicalPlayback?.engine.diagnostics() || null,
    getScenePreparationState: () => sceneLoader?.state() || null,
    getPhysicalOutputDiagnostics: options => physicalPlayback?.diagnostics(options) || null,
    getPhysicalScoreClock: () => physicalScoreClock, getWorldInspector: () => worldInspector,
    stageAuthoritativeSimulation,
    getSimulationHostState: () => Object.freeze({ preparing: !!simulationPreparation, candidates: Object.freeze([...simulationCandidates].map(candidate => candidate.diagnostics())), defaultEnabled: false }),
    get settings() { return legacy.settings; },
    dispose() {
      if (disposed) return retirement.retire();
      ownedCausalArm?.cancel();
      disposed = true; invalidateInspection(); loadSerial++;
      const operation = currentOperation; currentOperation = null;
      const timer = recoveryTimer; recoveryTimer = null;
      const pendingPersist = persistTimer; persistTimer = null;
      const removeListeners = listeners.splice(0);
      const storageReaders = createProcgenRetirementScope();
      return retirement.retire([
        { name: 'physical-score-request', run: () => physicalScoreAbort?.abort() },
        { name: 'physical-authoring-request', run: () => physicalAuthoringAbort?.abort() },
        { name: 'fragment-rehearsal', run: () => fragmentRehearsal?.catch(error => { if (error.retirement) throw error; }) },
        { name: 'input-edits', run: () => cancelInputEdits('workstation closed') },
        { name: 'authoritative-simulation-candidates', run: async () => {
          simulationPreparation?.controller.abort(); if (simulationPreparation) await Promise.allSettled([simulationPreparation.completion]);
          const receipts = [...simulationCandidates].map(candidate => candidate.dispose()); await Promise.all(receipts.map(receipt => receipt.completion));
          if (receipts.some(receipt => receipt.outcome !== 'complete')) throw new Error('An authoritative simulation candidate retains unresolved ownership.'); simulationCandidates.clear();
        } },
        { name: 'final-preferences', run: () => persist({ immediate: true, retiring: true }) },
        { name: 'storage-readers', run: () => storageReaders.retire([
          { name: 'take-inspection-reads', run: () => takeReads.size ? Promise.allSettled([...takeReads]) : null },
          { name: 'causal-take', run: async () => { if (causalTake || causalTakeStart || causalTakeStop) await stopCausalTake({ reason: 'workstation-disposed' }); await discardOwnedCausalArm({ restoreSemantic: false }); } },
          { name: 'causal-workbench', run: () => causalWorkbench?.dispose() },
          { name: 'physical-branch-prelisten', run: closePhysicalAudition },
          { name: 'physical-music-composition', run: () => physicalMusicStudyWorkbench?.dispose() },
          { name: 'spectrum-tuning-bench', run: async () => { await timbreTuningBenchLoading?.catch(() => {}); const receipt = timbreTuningBench?.dispose(); await receipt?.completion; if (receipt?.outcome && receipt.outcome !== 'complete') throw new Error('The spectrum/tuning bench retains unresolved resources.'); } },
          { name: 'simulation-workbench', run: async () => { const receipt = simulationWorkbench?.dispose(); await receipt?.completion; if (receipt && receipt.outcome !== 'complete') throw new Error('The simulation output generation is still owned.'); await nativeSimulationLoading?.catch(() => {}); return nativeSimulationWorkbench?.dispose(); } },
          { name: 'archive-exports', run: () => archiveExportTasks.size ? Promise.allSettled([...archiveExportTasks]) : null }
        ]) },
        { name: 'preference-writer', run: () => preferenceWriter?.dispose({ flush: true }) },
        { name: 'operation', run: () => operation?.controller.abort() },
        { name: 'recovery-write', run: async () => { recoveryAbort?.abort(); const failure = await recoveryCompletion; if (failure) throw failure; } },
        { name: 'recovery-timer', run: () => { if (timer != null) window.clearTimeout?.(timer); } },
        { name: 'persist-timer', run: () => { if (pendingPersist != null) window.clearTimeout?.(pendingPersist); } },
        { name: 'physical-control-owner', run: () => releasePhysicalControls?.() },
        { name: 'prepared-export', run: () => { archiveExportPreparation?.controller.abort(); midiExportPreparation?.controller.abort(); activeExportAbort?.abort(); try { preparedExport?.discard(); } finally { preparedManifest?.discard(); } } },
        { name: 'export-digests', run: async () => {
          // Replaced artifacts can still own native Blob reads. Discard stops
          // new readers but the reservation retires after the digest settles.
          await Promise.all([...exportDigests]);
          if (exportDigestRetirementFailed) throw new Error('An export digest reservation failed to retire.');
        } },
        { name: 'router-hook', run: () => unhookRouter?.() },
        { name: 'world-hook', run: () => unhookWorld?.() },
        { name: 'macro-gestures', run: () => macroGestures.dispose() },
        { name: 'sound-transactions', run: () => soundTransactions.dispose() },
        { name: 'stage-session', run: () => stageSession?.dispose() },
        { name: 'scene-tools', run: async () => { await sceneToolsPending?.catch(() => {}); const lessons = physicalLessonView?.dispose(); if (lessons) { await lessons.completion; if (lessons.outcome !== 'complete') throw new Error('Lesson preparation retirement remains unresolved.'); } physicalLessonView = null; const browserReceipt = await sceneBrowser?.dispose(); if (browserReceipt?.completion) { await browserReceipt.completion; if (browserReceipt.outcome !== 'complete') throw new Error('Scene browser retirement remains unresolved.'); } sceneBrowser = null; const loaderReceipt = await sceneLoader?.dispose(); if (loaderReceipt?.completion) { await loaderReceipt.completion; if (loaderReceipt.outcome !== 'complete') throw new Error('Scene loader retirement remains unresolved.'); } sceneLoader = null; const catalogReceipt = sceneCatalog?.dispose(); if (catalogReceipt) { await catalogReceipt.completion; if (catalogReceipt.outcome !== 'complete') throw new Error('Scene catalog retirement remains unresolved.'); } sceneCatalog = null; sceneToolsPending = null; } },
        { name: 'native-sound-selection', run: () => nativeSoundSelection?.dispose() },
        { name: 'physical-playback', run: () => physicalPlayback?.dispose() },
        { name: 'physical-score-views', run: () => retirePhysicalScoreViews() },
        { name: 'sound-library', run: () => soundLibrary?.dispose() },
        { name: 'patch-variations', run: () => patchVariations?.dispose() },
        { name: 'release-gesture-view', run: () => releaseGestureView?.dispose() },
        { name: 'physical-rule-editor', run: () => physicalDomainEditor?.dispose() },
        { name: 'physical-feedback-editor', run: () => physicalFeedbackView?.dispose() },
        { name: 'acoustic-field-editor', run: () => acousticFieldEditor?.dispose() },
        { name: 'physical-authoring-view', run: () => physicalAuthoringView?.dispose() },
        { name: 'physical-authoring-history', run: () => afterProcgenRetirement([storageReaders.getReceipt()], () => physicalHistory.dispose()) },
        { name: 'physical-junction-view', run: () => physicalJunctionView?.dispose() },
        { name: 'lazy-tool-requests', run: () => toolGate.dispose() },
        { name: 'rectangular-membrane-view', run: () => rectangularMembraneView?.dispose() },
        { name: 'sympathetic-map-view', run: () => sympatheticMapView?.dispose() },
        { name: 'spectral-freeze-view', run: () => spectralFreezeView?.dispose() },
        { name: 'travel-colour-view', run: () => travelColorationView?.dispose() },
        { name: 'cross-excitation-view', run: () => crossExcitationView?.dispose() },
        { name: 'quarry-echo-view', run: () => quarryEchoView?.dispose() },
        { name: 'physical-mapping-editor', run: () => physicalMappingsView?.dispose() },
        { name: 'sound-seed-lab', run: () => soundSeedLab?.dispose() },
        { name: 'shape-foundry', run: () => shapeFoundry?.dispose() },
        { name: 'master-capture', run: async () => { const seed = soundSeedLab?.dispose(); if (seed) { await seed.completion; if (seed.outcome !== 'complete') throw new Error('Sound-seed readers still own the capture source.'); } return masterCapture?.dispose(); } },
        { name: 'causal-audio-render', run: async () => { const seed = soundSeedLab?.dispose(); if (seed) { await seed.completion; if (seed.outcome !== 'complete') throw new Error('Sound-seed readers still own the render source.'); } return causalAudioRender?.dispose(); } },
        { name: 'prelisten-monitor', run: () => prelistenMonitor?.dispose() },
        { name: 'transport', run: () => transport.dispose()?.completion },
        { name: 'midi-ports', run: () => ports.dispose() },
        { name: 'native-physical-gestures', run: () => nativeGestures?.dispose() },
        { name: 'native-midi-view', run: () => nativeMidiView?.dispose() },
        { name: 'native-midi-routes', run: () => afterProcgenRetirement([physicalPlayback?.dispose()], () => nativeMidiRoutes.dispose()) },
        { name: 'midi-parameter-evidence', run: () => midiParameterEvidence.dispose() },
        { name: 'lane-display-evidence', run: () => laneDisplayEvidence.dispose() },
        ...removeListeners.map((remove, index) => ({ name: `listener-${index}`, run: remove })),
        { name: 'view', run: () => view.dispose() },
        { name: 'storage', run: () => {
          const close = () => createProcgenRetirementScope().retire([
            { name: 'journal-qualifications', run: () => causalJournal?.releaseQualifications() }, { name: 'database', run: () => storage.close?.() }
          ]);
          return afterProcgenRetirement([storageReaders.getReceipt()], close);
        } }
      ]);
    }
  };
}
