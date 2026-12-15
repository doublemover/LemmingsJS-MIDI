import { createScoreRibbon } from './PhysicalScoreRibbon.js';
import { createPatchMorphView } from '../../midi-ui/PatchMorphView.js';
import { createPhysicalMusicComposeView } from './PhysicalMusicComposeView.js';
import { createPhysicalCounterfactualView } from './PhysicalCounterfactualView.js';
import { createTimbreTuningBenchView } from './TimbreTuningBenchView.js';
import { inspectNativeEndpointTransport, nativeMidi1Only, nativePortDescription, OS_NETWORK_MIDI2_CONSENT } from '../../../midi/native/NativeEndpointTransport.js';
import { defaultTimeTransform, validateTimeTransform, hasActiveTimeTransform } from '../../../midi/content/TimeTransform.js';
import { createProcgenNoticeView } from './ProcgenNoticeView.js';
import { createProcgenOperationalView } from './ProcgenOperationalView.js';
import { createAudioRuntimeSettingsView } from '../../midi-ui/AudioRuntimeSettingsView.js';
import { createLaneDisplaySnapshot, LANE_DISPLAY_PAGES } from './LaneDisplaySnapshot.js';
import { createLaneDisplayView } from './LaneDisplayView.js';
import { createCausalPhysicalHistoryView } from './CausalPhysicalHistoryView.js';
import { createAcousticFieldOverlay } from './AcousticFieldOverlay.js';
import { createCausalVisualView } from './CausalVisualView.js';
import { describeCausalReperformance } from './CausalRuntimeIdentity.js';
import { getSupportedInstrumentDefinition } from '../../../midi/content/SoundContentReference.js';
import { createModalOutputSafety } from '../../controls/ModalOutputSafety.js';
import { createKeyedControlTree } from '../../controls/KeyedControlTree.js';
import { createAutomationCurveEditor } from '../../controls/AutomationCurveEditor.js';
import { createWorkstationDock } from './WorkstationDock.js';
import { createWorkstationChrome } from './WorkstationChrome.js';
import { getProcgenCommandDispatcher } from '../../controls/ProcgenCommandDispatcher.js';
import { createProcgenCommandPalette } from '../../controls/ProcgenCommandPalette.js';
import { procgenLane, procgenLaneIndex } from './ProcgenProjectIndex.js';
import { readProcgenProjectSummary } from './ProcgenProjectSummary.js';
import { createProcgenProjectPreview } from './ProcgenProjectPreview.js';
import { createProjectReplacementDialog } from '../../controls/ProjectReplacementDialog.js';
import { createProjectNameDialog } from '../../controls/ProjectNameDialog.js';
import { createParameterKnob } from '../../controls/ParameterKnob.js';
import { createPhysicalHelpView } from './PhysicalHelpView.js';
import { explainPhysicalCause } from './PhysicalCauseExplanation.js';
import { getPointerGestureArbiter } from '../../controls/PointerGestureArbiter.js';
import { PROCGEN_SOUND_COLLECTIONS, PROCGEN_ROLES, resolveProcgenSound } from './ProcgenSoundCollections.js';
import { createAxisDescriptor, formatAxisDescriptor, describeCapturedCoordinateSample } from './AxisDescriptor.js';
import { createProcgenLaneProjection } from './ProcgenLaneProjection.js';
import { procgenStepNotes } from './ProcgenPatternEngine.js';
import { createProcgenFullscreenSession } from './ProcgenFullscreenSession.js';
import { quarterMeterPosition } from '../../../midi/project/MidiMusicalPosition.js';
import { createInstrumentDisplayScheduler } from '../../resources/InstrumentDisplayScheduler.js';
import { createProcgenRetirementScope } from '../ProcgenRetirement.js';
import { createPerformanceSceneControlView } from './PerformanceSceneControlView.js';
import { readSceneFocusControl } from './SceneFocusAction.js';
import { readSceneAcousticControl } from './SceneAcousticControl.js';
import { readSceneMacroControl } from './SceneMacroAction.js';
import { createMidiRouteDiagnostics } from './MidiRouteDiagnostics.js';
import { createLaneNavigator, createLaneNavigatorView } from './LaneNavigator.js';
import { createLaneNavigationMetadata } from './LaneNavigationMetadata.js';
import { createLaneNavigatorGroupsView } from './LaneNavigatorGroupsView.js';
import { createLaneLevelDescriptor, createLanePanDescriptor } from './LaneParameterDescriptors.js';

const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const SCALES = { Major: [0, 2, 4, 5, 7, 9, 11], Minor: [0, 2, 3, 5, 7, 8, 10], Dorian: [0, 2, 3, 5, 7, 9, 10], Lydian: [0, 2, 4, 6, 7, 9, 11], Pentatonic: [0, 2, 4, 7, 9], Chromatic: Array.from({ length: 12 }, (_, i) => i) };
const COLORS = ['#289fd1', '#6daa43', '#9362c9', '#ac855a', '#ef7440', '#dc639e', '#58aec6', '#99ac37'];
const laneColor = id => { let hash = 2166136261; for (const character of String(id)) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619); return COLORS[(hash >>> 0) % COLORS.length]; };
/** @param {Element | null | undefined} element */
const elementData = element => /** @type {HTMLElement | SVGElement} */ (element)?.dataset;
/** @param {Element | null | undefined} element */
const controlValue = element => element && 'value' in element && typeof element.value === 'string' ? element.value : undefined;
const rendererLeases = new WeakMap(), mountedViews = new WeakMap(), motionOwners = new WeakMap();

/** @param {import('./ProcgenWorkstationViewContracts.js').WorkstationViewOptions} options */
function createProcgenWorkstationView({ document, window, resourceBudget = null, getProject, getRuntime, getDocumentIdentity = () => null, getDocumentStatus = () => null, getArmedLaneIds = () => [], dispatch, handlers = {}, canCommand = name => typeof handlers[name] === 'function', state = {} }) {
  mountedViews.get(document.getElementById('gameCanvas'))?.dispose();
  for (const [key, value] of Object.entries({ slot: 0, step: 0, tab: 'Lane', tool: 'select', layout: 'strip', firstLane: 0, minimumRow: 96, inspectorWidth: 304, hazardSpacing: 160 })) if (state[key] == null) state[key] = value;
  const listeners = [], parameterControls = [], laneMixControls = new Map(), lanePanControls = new Map(), parameterCache = new Map(), curveEditors = new Map();
  const laneDisplays = new Map(), laneDisplayPages = new Map();
  const retainedLaneDrafts = new Map();
  let recentDraftKnob = null, recentDraftCurve = null, draftRevision = 0;
  const ownedKnobs = () => [...new Set([...parameterControls, ...laneMixControls.values(), ...lanePanControls.values()])].filter(control => control.element.isConnected);
  const createOwnedParameter = options => { let control, revision = 0; control = createParameterKnob({ ...options, onEntryActivity: event => { const current = control?.inspect(); if (current && revision !== current.textRevision) { revision = current.textRevision; draftRevision++; } if (current?.textDirty && typeof WeakRef === 'function') recentDraftKnob = new WeakRef(control); options.onEntryActivity?.(event); } }); return control; };
  const pendingDraftState = () => { const native = controlTree.draftState(), knobs = ownedKnobs().map(control => ({ control, state: control.inspect() })); return Object.freeze({ textDrafts: native.count + knobs.filter(value => value.state.textDirty).length + retainedLaneDrafts.size + (composeView?.hasDraft() ? 1 : 0) + (counterfactualView?.hasDraft() ? 1 : 0) + (timbreTuningView?.hasDraft() ? 1 : 0), curveDrafts: [...curveEditors.values()].filter(value => { const state = value.control.inspect(); return state.dirty || state.conflict; }).length, revision: draftRevision, fieldRevision: native.revision, gestures: Math.max(pointerArbiter.inspect() ? 1 : 0, knobs.filter(value => value.state.gestureId != null).length), labels: Object.freeze([...native.labels, ...knobs.filter(value => value.state.textDirty).map(value => String(value.control.descriptor.name || 'Parameter').slice(0, 96))].slice(0, 8)) }); };
  const restoreReplacementFocus = identity => { if (disposed || String(getDocumentIdentity()) !== identity) return false; const knobs = ownedKnobs(), recent = recentDraftKnob?.deref(); if (knobs.includes(recent) && recent.focusDraft()) return true; if (controlTree.focusDraft() || knobs.some(control => control.focusDraft())) return true;
    const recentCurve = recentDraftCurve?.deref(), entry = [...curveEditors.values()].find(value => value.control === recentCurve && (value.control.inspect().dirty || value.control.inspect().conflict));
    if (!entry) return false; state.laneId = entry.laneId; state.tab = 'Automation'; dock.open(); render(); return entry.control.focusDraft(); };
  let parameterScope = null, parameterSeen = null, viewRevision = 0, curveDocumentIdentity = getDocumentIdentity();
  let midiRouteView = null, midiRouteState = null, mixDocumentIdentity = null, patchMorphView = null, variationsView = null, composeView = null, counterfactualView = null, timbreTuningView = null;
  const pointerArbiter = getPointerGestureArbiter(document), nameDialog = createProjectNameDialog({ document, window });
  const retirement = createProcgenRetirementScope(), displayScheduler = createInstrumentDisplayScheduler({ document, window, resourceBudget });
  const on = (element, event, handler, options) => { element.addEventListener(event, handler, options); listeners.push(() => element.removeEventListener(event, handler, options)); };
  const node = (tag, text, cls) => { const el = document.createElement(tag); if (text != null) el.textContent = text; if (cls) el.className = cls; return el; };
  const button = (text, action, title = text) => { const el = node('button', text); el.type = 'button'; el.title = title; el.dataset.controlKey = 'button:' + text; return controlTree.bind(el, { click: action }); };
  const commandControls = new Map();
  const commandButton = (label, name, action = () => handlers[name]?.()) => { const control = button(label, () => { if (canCommand(name)) return action(); }); commandControls.set(control, name); return control; };
  const refreshCommandControls = () => { for (const [control, name] of commandControls) control.disabled = !canCommand(name); };
  const inMenu = (name, element) => { element.dataset.commandGroup = name; return element; };
  const select = (choices, value, changed, label) => {
    const el = node('select'); el.setAttribute('aria-label', label);
    for (const choice of choices) { const [id, text] = Array.isArray(choice) ? choice : [choice, choice]; const option = node('option', text); option.value = id; el.append(option); }
    el.value = String(value); return controlTree.bind(el, { getIdentity: getDocumentIdentity, change: event => changed(event.currentTarget.value) });
  };
  const input = (value, changed, options = {}) => {
    const el = node('input'); el.type = options.type || 'number';
    for (const key of ['min', 'max', 'step', 'placeholder']) if (options[key] != null) el[key] = String(options[key]);
    if (el.type === 'checkbox') el.checked = !!value; else el.value = value ?? '';
    return controlTree.bind(el, { getIdentity: options.getIdentity || getDocumentIdentity, change: event => {
      const current = event.currentTarget;
      if (current.type === 'checkbox') return changed(current.checked);
      if (current.type === 'text') return changed(current.value);
      const empty = !current.value.trim(), value = empty && options.nullable ? null : Number(current.value);
      if (value !== null && (empty || !Number.isFinite(value) || options.min != null && value < options.min || options.max != null && value > options.max)) {
        current.setAttribute('aria-invalid', 'true'); setStatus(empty ? 'Enter a value; an empty field is not zero.' :
          `Enter a finite value${options.min == null ? '' : ' from ' + options.min}${options.max == null ? '' : ' through ' + options.max}.`); return false;
      }
      current.removeAttribute('aria-invalid'); return changed(value);
    } });
  };

  const macroControls = new Map(), macroModes = new Map();
  const parameter = (value, changed, descriptor, options = {}) => {
    const scope = parameterScope, identity = JSON.stringify([scope, descriptor, !!options.momentary]), cacheKey = descriptor.id;
    let entry = parameterCache.get(cacheKey);
    if (entry && entry.identity !== identity) { entry.control.dispose(); parameterControls.splice(parameterControls.indexOf(entry.control), 1); parameterCache.delete(cacheKey); entry = null; }
    if (!entry) {
      entry = { identity, changed, options, token: {}, control: null };
      const invoke = name => (...args) => entry.options[name]?.(...args);
      entry.control = createOwnedParameter({ document, window, value, descriptor, ...options,
        getIdentity: () => !disposed && !superseded && parameterScope === scope ? entry.token : null,
        commit: (...args) => entry.changed(...args), preview: invoke('preview'), onFinish: invoke('onFinish'), onCancel: reason => {
          if (reason === 'external-edit' || reason === 'unavailable') setStatus('The parameter changed or became unavailable. The gesture was canceled; its draft was not committed.');
          entry.options.onCancel?.(reason);
        } });
      entry.control.element.__ownedControl = true; parameterCache.set(cacheKey, entry); parameterControls.push(entry.control);
    } else { entry.control.setState({ value, isReadOnly: !!options.readOnly, isPending: !!options.pending }); if (entry.control.inspect().gestureId == null) { entry.changed = changed; entry.options = options; } }
    parameterSeen?.add(cacheKey); if (options.macroKey) macroControls.set(options.macroKey, entry.control);
    return entry.control.element.isConnected ? controlTree.retain(entry.control.element) : entry.control.element;
  };
  const labeled = (label, control, parent) => {
    const fieldKey = state.tab + ':' + (parent.dataset.controlKey ? parent.dataset.controlKey + ':' : '') + (control.__retainedControl?.dataset.parameterId || control.dataset.parameterId || label);
    control.id = 'studio-field-' + encodeURIComponent(parameterScope + ':' + fieldKey);
    const parameterField = !!(control.__retainedControl?.dataset.parameterId || control.dataset.parameterId);
    control.dataset.fieldKey = fieldKey; const wrap = node(parameterField ? 'div' : 'label', null, parameterField ? 'studio-field studio-parameter-field' : 'studio-field'); wrap.dataset.fieldKey = fieldKey;
    if (parameterField) { wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', label); wrap.append(control); }
    else wrap.append(node('span', label), control);
    parent.append(wrap); return control;
  };
  const automationEditor = (lane, curve) => {
    const key = JSON.stringify([lane.id, curve.id]), documentIdentity = getDocumentIdentity(); let entry = curveEditors.get(key);
    if (!entry) {
      if (curveEditors.size >= 32) {
        const retired = [...curveEditors].find(([, value]) => !value.control.inspect().dirty && value.laneId !== state.laneId);
        if (retired) { retired[1].control.dispose(); curveEditors.delete(retired[0]); }
      }
      if (curveEditors.size >= 32) return node('p', 'Curve draft storage is full. Apply or discard an existing lane curve draft before opening another editor.', 'studio-hint');
      entry = { laneId: lane.id, curveId: curve.id, token: {}, control: null };
      const current = () => !disposed && !superseded && getDocumentIdentity() === documentIdentity && state.laneId === lane.id && state.tab === 'Automation' && dock.visible() && procgenLane(getProject().procgen.lanes, lane.id)?.ccAutomation.some(value => value.id === curve.id);
      try { entry.control = createAutomationCurveEditor({ document, window, curve, resourceBudget, onDraftActivity: () => { draftRevision++; if (entry.control && typeof WeakRef === 'function') recentDraftCurve = new WeakRef(entry.control); }, getIdentity: () => current() ? entry.token : null, onStatus: text => { setStatus(text); },
        commit: points => { if (!current()) return false; const target = procgenLane(getProject().procgen.lanes, lane.id); dispatch({ type: 'procgen/lane', laneId: lane.id, patch: { ccAutomation: target.ccAutomation.map(value => value.id === curve.id ? { ...value, points } : value) } }); return true; } }); }
      catch (failure) { return node('p', 'Curve editor unavailable: ' + failure.message, 'studio-hint'); }
      curveEditors.set(key, entry);
    }
    entry.control.update(curve); return entry.control.element.isConnected ? controlTree.retain(entry.control.element) : entry.control.element;
  };
  const byId = id => document.getElementById(id);
  const topbar = byId('procgenTopbar'), topbarParent = topbar.parentNode, topbarSibling = topbar.nextSibling;
  const presentationRoot = node('div', null, 'procgen-presentation-root'); presentationRoot.id = 'procgenPresentationRoot';
  topbarParent.insertBefore(presentationRoot, topbar); presentationRoot.append(topbar);
  const shell = node('main', null, 'procgen-studio'); shell.id = 'procgenStudio';
  const heading = node('div', null, 'studio-brand'); heading.append(node('strong', 'PROCGEN'), node('span', 'Living worlds. Musical stories.'));
  topbar.prepend(heading);
  const transport = node('div', null, 'studio-transport'); transport.setAttribute('aria-label', 'Musical transport'); topbar.append(transport);
  const lanes = node('div', null, 'studio-lane-headers'); lanes.setAttribute('aria-label', 'Musical lanes'); lanes.tabIndex = 0;
  const stage = node('div', null, 'studio-stage'); stage.id = 'procgenStudioStage';
  const canvas = byId('gameCanvas'), canvasParent = canvas.parentNode, canvasSibling = canvas.nextSibling; stage.append(canvas);
  const grid = node('div', null, 'studio-sequences'); grid.setAttribute('aria-label', 'Lane sequencers'); stage.append(grid);
  const inspector = node('aside', null, 'studio-inspector'); inspector.setAttribute('aria-label', 'Selected lane inspector');
  const resize = node('div', null, 'studio-resize'); resize.setAttribute('role', 'separator'); resize.tabIndex = 0;
  const tabs = node('div', null, 'studio-inspector-tabs');
  const fields = node('div', null, 'studio-inspector-fields'); fields.id = 'procgenInspectorFields';
  const conflictHost = node('div', null, 'studio-field-conflict'); conflictHost.hidden = true; conflictHost.setAttribute('role', 'status');
  inspector.append(resize, tabs, conflictHost, fields);
  shell.append(lanes, stage, inspector); topbar.after(shell);
  const footer = node('footer', null, 'studio-footer'); footer.id = 'procgenStudioFooter'; shell.after(footer);
  const panel = byId('procgenPanel'), panelParent = panel?.parentNode, panelSibling = panel?.nextSibling;
  if (panel) presentationRoot.append(panel);
  const status = node('output', 'Ready', 'studio-status');
  const noticeView = createProcgenNoticeView({ document, message: status, readSnapshot: () => handlers.operationalState?.() || null, performAction: (...args) => handlers.recoverOperational?.(...args) });
  const setStatus = (text, options) => noticeView.status(text, options);
  const modalSafety = createModalOutputSafety({ document, stop: () => handlers.stopOutput?.(), panic: () => {
    const panic = document.getElementById('procgenPanic'); if (panic) panic.click(); else handlers.panicOutput?.();
  }, onStatus: message => { setStatus(message); } });
  const projectBadge = node('span', '', 'studio-project-badge'); projectBadge.hidden = true; let recoveredCopy = null;
  const refreshProjectStatus = () => { const value = getDocumentStatus(); if (!value) return; const name = String(value.name || 'Untitled project').slice(0, 120), label = name + ' · ' + (value.recovered ? 'Recovered; save a new project' : value.id ? 'Named project r' + value.revision : 'Session only') + (value.dirty ? ' · unsaved changes' : '') + (value.saving ? ' · saving' : '');
    projectBadge.hidden = false; if (projectBadge.textContent !== label) { projectBadge.textContent = label; projectBadge.title = label; projectBadge.setAttribute('aria-label', 'Current project: ' + label); } if (recoveredCopy) recoveredCopy.hidden = !value.recovered; };
  const storageStatus = node('output', 'Unsaved', 'studio-storage-status'); storageStatus.setAttribute('aria-label', 'Project save status');
  const recoveryStatus = node('output', 'Recovery unsaved', 'studio-recovery-status'); recoveryStatus.setAttribute('aria-label', 'Crash recovery status');
  const legacyNotice = node('div', null, 'studio-legacy-conversion'); legacyNotice.hidden = true;
  footer.append(legacyNotice);
  const replacementDialog = createProjectReplacementDialog({ document, restoreDraftFocus: identity => restoreReplacementFocus(identity) });
  const controlTree = createKeyedControlTree({ document, conflictHost, onStatus: text => { setStatus(text); }, focusFallback: () => tabs.querySelector('[role="tab"][aria-selected="true"]') || dock.toggle });
  const cueStrip = node('div', null, 'studio-scene-cue'); cueStrip.setAttribute('aria-label', 'Prepared physical scene transition'); cueStrip.hidden = true;
  const currentCue = node('span', 'CURRENT · Physical world'), nextCue = node('span', 'NEXT · No candidate'), cueState = node('output'); cueState.setAttribute('aria-live', 'polite');
  const cueGo = button('GO · stop and load', () => handlers.stageGo?.()); cueGo.disabled = true;
  const cuePlay = button('Play', () => handlers.stagePlay?.());
  const cueTakeOver = button('Take over browser output', () => handlers.stageTakeOver?.());
  cueTakeOver.hidden = true;
  const stageMonitor = node('details', null, 'studio-stage-monitor');
  stageMonitor.append(node('summary', 'PRELISTEN'));
  stageMonitor.addEventListener('toggle', () => {
    if (stageActive && stageMonitor.open && !disposed) handlers.openPrelistenMonitor?.()?.mount(stageMonitor);
  });
  cueStrip.append(currentCue, nextCue, cueState, stageMonitor, button('Choose NEXT', () => handlers.scenes?.()), cueGo, cuePlay, cueTakeOver, button('Pause', () => handlers.stagePause?.()), button('Stop', () => handlers.stopOutput?.()), button('Panic', () => handlers.panicOutput?.()), button('Exit stage', () => handlers.stageExit?.())); shell.before(cueStrip);
  let projection, stroke = null, layoutKey = null, queuedBeat = null, scoreAxisSelection = null;
  const currentLaneIndex = () => ({ get: id => procgenLane(getProject().procgen.lanes, id) });
  let attachedRenderer = null, disposed = false, superseded = false, stageActive = false;
  const operationalView = createProcgenOperationalView({ document, readSnapshot: () => handlers.operationalState?.() || null,
    performAction: (...args) => handlers.recoverOperational?.(...args), cancelOperation: id => handlers.cancelOperation?.(id), onStatus: text => { setStatus(text); } });
  topbar.append(operationalView.element);
  const audioSettings = createAudioRuntimeSettingsView({ document, readSnapshot: () => handlers.audioRuntimeState?.() || null,
    configureWorkload: profile => handlers.configureAudioWorkload?.(profile), configure: value => handlers.configureAudioRuntime?.(value), chooseOutput: () => handlers.chooseAudioOutput?.(),
    useDefault: () => handlers.configureAudioRuntime?.({ sinkPreference: '' }), resetLatency: () => handlers.resetAudioLatency?.() || false });
  topbar.append(audioSettings.element);
  let includeLiveMaster = false, updatingTake = false, historySelection = null, takeExport = null;
  const recordingSummary = take => {
    const receipt = take.active || take.last, audio = take.liveMaster || receipt?.master;
    if (take.starting) return 'Preparing a source checkpoint and requested tracks…';
    if (!receipt) return 'No causal take started.';
    const range = receipt.coverage?.sourceRange || receipt.sourceRange;
    const ticks = range?.firstTick == null ? 'No physical ticks' : 'Physical ticks ' + range.firstTick + '–' + range.lastTick;
    const phase = take.stopping ? 'finalizing' : take.recording && range?.firstTick == null ? 'armed for next tick' : receipt.state;
    const frames = audio?.sourceStartFrame == null ? '' : ' [' + audio.sourceStartFrame + ', ' + audio.endFrameExclusive + ')';
    return [receipt.takeName || receipt.takeId, phase, ticks + ' · ' + receipt.admittedSequence + ' admitted',
      receipt.durableSequence + ' durable records' + (receipt.pendingBytes ? ' · ' + receipt.pendingBytes + ' bytes pending' : ''),
      audio ? 'LIVE MASTER ' + audio.state + ' · ' + audio.capturedFrames + ' stereo frames' + frames + ' · ' + audio.sampleRate + ' Hz float32' + (audio.reason ? ' · ' + audio.reason : '') : 'Physical only'].join(' · ');
  };
  const refreshRecording = () => {
    if (!updatingTake) return;
    const output = fields.querySelector('.studio-recording-range');
    if (!output) return;
    const snapshot = handlers.causalTakeState(), summary = recordingSummary(snapshot);
    if (output.textContent !== summary) output.textContent = summary;
    const cap = fields.querySelector('[data-take-phase]');
    if (cap && snapshot.active?.coverage.sourceRange.firstTick != null) cap.dataset.takePhase = 'recording';
  };
  const operationalSurface = displayScheduler.register({ id: 'workstation-operational', element: operationalView.element, intervalMs: 100,
    write: () => { const snapshot = handlers.operationalState?.() || null; operationalView.render(snapshot); audioSettings.render(); noticeView.refresh(snapshot); replacementDialog.refresh(); nameDialog.refresh(); refreshCommandControls(); refreshProjectStatus(); refreshRecording(); } }); operationalSurface.invalidate();
  let geometryPending = false, geometryRelease = null, geometryUnsubscribe = null;
  let nativePairingDraft = '', nativeAddressDraft = (window.location?.protocol === 'https:' ? 'wss:' : 'ws:') + '//127.0.0.1:8765/midi', nativeEndpointDraft = 0, nativeGrantDraft = '', nativeGroupMaskDraft = 1, nativeProtocolDraft = 'midi2', nativeApiDraft = '';
  let nativeNetworkReviewKey = null, nativeNetworkReviewed = false;
  let physicalHistoryView = null, physicalHistoryViewError = null, simulationPreview = null, simulationPreviewError = null;
  let harmonyView = null, harmonyFactory = null, harmonyPreparing = null, harmonyError = null;
  const owner = {};
  let motionControl = null, motionStatus = null, motionPolicy = null, motionUnsubscribe = null;
  if (!['system', 'reduce', 'freeze'].includes(state.motionMode)) state.motionMode = 'system';
  const priorMotionOwner = motionOwners.get(document), motionLease = { owner, baseline: priorMotionOwner ? priorMotionOwner.baseline : document.body?.getAttribute?.('data-instrument-motion') };
  motionOwners.set(document, motionLease);
  function paintMotion() {
    if (disposed || superseded) return;
    const value = motionPolicy?.getState(), mode = value?.state || (state.motionMode === 'reduce' ? 'reduced' : state.motionMode === 'freeze' ? 'frozen' : 'full');
    const previous = presentationRoot.dataset.instrumentMotion;
    presentationRoot.dataset.instrumentMotion = mode;
    if (mode !== previous) {
      if (mode === 'full') playheadSurface.publish(Object.freeze({ beat: queuedBeat ?? state.beat ?? 0 }));
      else clearPlayheads();
    }
    if (motionOwners.get(document) === motionLease && document.body?.dataset) document.body.dataset.instrumentMotion = mode;
    if (motionControl && motionControl.value !== state.motionMode) motionControl.value = state.motionMode;
    const text = !value ? 'Motion starts with the world display.' : mode === 'reduced' ? 'Reduced motion · static marks and beat readout. Automatic views held.' : mode === 'frozen' ? 'Decorative motion held. Read the beat on the transport.' : 'Motion follows instrument state.';
    if (motionStatus && motionStatus.textContent !== text) motionStatus.textContent = text;
    operationalSurface.invalidate();
  }
  function bindMotion(policy) {
    if (motionPolicy === policy) return;
    motionUnsubscribe?.(); motionUnsubscribe = null; motionPolicy = policy;
    policy?.configure({ mode: state.motionMode });
    motionUnsubscribe = policy?.subscribe(() => { if (motionPolicy === policy) paintMotion(); }) || null; paintMotion();
  }
  const releaseMotion = () => { motionUnsubscribe?.(); motionUnsubscribe = null; motionPolicy = null; };
  const retireMotion = () => {
    releaseMotion(); if (motionOwners.get(document) !== motionLease) return; motionOwners.delete(document);
    if (motionLease.baseline == null) document.body?.removeAttribute?.('data-instrument-motion'); else document.body?.setAttribute?.('data-instrument-motion', motionLease.baseline);
  };
  const detachRenderer = () => {
    const renderer = attachedRenderer; attachedRenderer = null;
    releaseMotion();
    causalView.bind(null); acousticOverlay.bind(null);
    if (!renderer) return;
    const lease = rendererLeases.get(renderer);
    if (lease?.owner !== owner) return;
    rendererLeases.delete(renderer);
    if (renderer.onWorkstationFrame === frame) renderer.onWorkstationFrame = lease.baseFrame;
    if (renderer.workstationLayout === projection) renderer.workstationLayout = lease.baseLayout;
    handlers.canvasToolAuthorityChanged?.();
    renderer.resize();
  };
  const finishGeometry = () => {
    if (!geometryPending || disposed) return;
    const renderer = getRuntime()?.lanes?.renderer || null;
    if (renderer?.presentation?.demanded && !renderer.presentation.getSnapshot()) return;
    geometryPending = false; state.presentationTransition = false; grid.inert = false;
    delete stage.dataset.presentation;
    geometryUnsubscribe?.(); geometryUnsubscribe = null;
  };
  const beginGeometry = () => {
    if (disposed) return;
    cancelPresentationGestures('geometry-transition'); stroke = null; geometryPending = true; state.presentationTransition = true;
    grid.inert = true; stage.dataset.presentation = 'preparing';
    geometryRelease?.(); geometryRelease = null;
    geometryUnsubscribe?.(); geometryUnsubscribe = null;
    const host = getRuntime()?.lanes?.renderer?.presentation;
    geometryRelease = host?.suspend?.(owner, 'The world display is preparing its fullscreen geometry.') || null;
    geometryUnsubscribe = host?.subscribe?.(() => finishGeometry()) || null;
  };
  const reflowGeometry = () => {
    if (disposed) return;
    layout(); renderRows();
    geometryRelease?.(); geometryRelease = null;
    getRuntime()?.lanes?.renderer?.render?.(false);
    finishGeometry();
  };
  const dock = createWorkstationDock({ document, window, shell, inspector, resize, tabs, fields, state, getIdentity: getDocumentIdentity,
    getContext: () => {
      const lane = selected(), renderer = getRuntime()?.lanes?.renderer, snapshot = renderer?.presentation?.getSnapshot?.(), selectedIndex = procgenLaneIndex(getProject().procgen.lanes).get(lane.id);
      const entity = renderer?.selectedWorldEntityId && snapshot?.entities?.find(value => value.id === renderer.selectedWorldEntityId && (state.tab === 'Selection' || value.lane === selectedIndex));
      const mappingId = elementData(document.activeElement?.closest?.('.studio-physical-instrument'))?.mappingId;
      const mappingTarget = state.tab === 'Physical' && getProject().procgen.physicalGraph?.instruments.some(value => value.id === mappingId) ? mappingId : null;
      return { laneId: lane.id, laneName: lane.name, editorKind: state.tab, targetScope: state.tab === 'Physical' ? 'physical-graph' : ['World', 'Selection'].includes(state.tab) ? 'world' : 'lane', targetId: elementData(document.activeElement?.closest?.('.studio-curve-editor'))?.curveId || (state.tab === 'Physical' ? mappingTarget || 'procgen.physicalGraph' : state.tab === 'Selection' ? entity?.id || snapshot?.worldId || null : state.tab === 'World' ? snapshot?.worldId || null : null),
        selectedEntity: entity ? { id: entity.id, kind: entity.kind, worldId: snapshot.worldId, generation: snapshot.generation } : null,
        dirtyBuffer: [...curveEditors.values()].filter(value => value.laneId === lane.id).map(value => ({ curveId: value.curveId, ...value.control.inspect() })) };
    }, isSuspended: () => stageActive,
    onOpen: () => render(), onClose: () => { handlers.closeHarmony?.(); cancelPresentationGestures('dock-closed'); }, onModeChange: () => cancelPresentationGestures('workspace-mode'),
    onLayout: reflowGeometry, onPreferences: () => handlers.preferences?.(), onStatus: text => { setStatus(text); } });
  on(inspector, 'focusin', () => dock.update());
  on(inspector, 'input', () => dock.update());
  on(inspector, 'click', () => dock.update());
  on(fields, 'keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !event.target.matches?.('.studio-physical-score button[data-event-id]')) return;
    const rows = [...fields.querySelectorAll('.studio-physical-score button[data-event-id]')], index = rows.indexOf(event.target);
    if (index < 0) return;
    const row = event.key === 'ArrowDown' ? rows[index + 1] : event.key === 'ArrowUp' ? rows[index - 1] :
      event.key === 'Home' ? rows[0] : event.key === 'End' ? rows.at(-1) : null;
    if (row) { event.preventDefault(); event.stopPropagation(); row.focus(); }
  });
  on(stage, 'pointerup', () => dock.update()); on(stage, 'keydown', event => { if (event.key === 'Escape') dock.update(); });
  function cancelPresentationGestures(reason) { stroke?.lease.cancel(reason); dock.cancel(reason); for (const control of parameterControls) control.cancel(reason); for (const control of laneMixControls.values()) control.cancel(reason); for (const control of lanePanControls.values()) control.cancel(reason); for (const entry of curveEditors.values()) entry.control.cancel(reason); }
  const layoutMode = select([['strip', 'Strip'], ['overlay', 'Overlay']], state.layout, value => { state.layout = value; render(); handlers.preferences?.(); }, 'Sequencer layout');
  const bpm = input(120, value => handlers.transport?.({ bpm: value, baseBpm: value }), { min: 20, max: 400, step: 0.01 }); bpm.setAttribute('aria-label', 'BPM');
  bpm.title = 'Base musical tempo. Linked game-speed mode multiplies it by the world speed; Status details show effective tempo.';
  const speedMode = select([['bpm', 'BPM'], ['game', 'Game speed']], 'bpm', value => handlers.transport?.({ speedMode: value }), 'Speed mode');
  const linked = input(true, value => handlers.transport?.({ linked: value }), { type: 'checkbox' });
  const root = select(NOTES.map((note, index) => [index, note]), getProject().global.scale.root, value => dispatch({ type: 'procgen/global', patch: { scale: { ...getProject().global.scale, root: Number(value) } } }), 'Global key');
  const scale = select(Object.keys(SCALES), 'Major', value => dispatch({ type: 'procgen/global', patch: { scale: { ...getProject().global.scale, name: value, degrees: SCALES[value] } } }), 'Global scale');
  const clock = select([['internal', 'Internal'], ['external', 'MIDI in']], 'internal', value => handlers.transport?.({ clockSource: value }), 'Clock source');
  const clockStatus = node('output', 'Internal', 'studio-clock-status');
  clockStatus.setAttribute('aria-label', 'Musical bar and denominator-note beat');
  const clockHealth = node('output', 'Internal clock', 'studio-clock-source-status'); clockHealth.setAttribute('aria-label', 'Clock source status');
  const displayStatus = node('output', 'Display ready', 'studio-display-status visually-hidden'); displayStatus.setAttribute('aria-live', 'polite');
  const retryDisplay = button('Retry display', () => handlers.retryDisplay?.(), 'Retry canvas display after context loss'); retryDisplay.hidden = true;
  const stopOutput = button('Stop music', () => handlers.stopOutput?.(), 'Stop the musical transport and flush pending output'); stopOutput.id = 'studioStopOutput';
  let fullscreenSession = null;
  const fullscreenCommand = () => { void fullscreenSession?.toggle(); };
  const fullscreenMenu = node('details', null, 'studio-transport-overflow');
  const fullscreenSummary = node('summary', 'View actions'); fullscreenMenu.append(fullscreenSummary);
  const commandSearch = node('input'); commandSearch.type = 'search'; commandSearch.placeholder = 'Find command';
  commandSearch.setAttribute('aria-label', 'Find workstation command');
  const fullscreenAction = button('Expand fullscreen', fullscreenCommand);
  on(commandSearch, 'input', () => { fullscreenAction.hidden = !!commandSearch.value.trim() &&
    !/fullscreen|expand|exit|presentation/i.test(commandSearch.value); });
  fullscreenMenu.append(commandSearch, fullscreenAction);
  const displayPage = select(LANE_DISPLAY_PAGES.map(page => [page, page[0].toUpperCase() + page.slice(1)]), 'identity', page => {
    laneDisplayPages.set(state.laneId, page); laneMixSurface.invalidate();
  }, 'Selected lane display page');
  const expandDisplay = button('Read selected lane display', () => { paintLaneDisplays(); laneDisplayDialog.showModal(); }, 'Expand the complete lane name, cause and output evidence');
  const displayPageLabel = node('label', 'Lane display page'); displayPageLabel.append(displayPage); fullscreenMenu.append(displayPageLabel, expandDisplay);
  const laneDisplayDialog = node('dialog', null, 'studio-dialog studio-lane-display-dialog'); laneDisplayDialog.setAttribute('aria-label', 'Selected lane display details');
  const laneDisplayDetails = node('pre');
  const signalReadout = node('p', 'Local signal meter off'), signalBar = document.createElement('meter');
  signalBar.min = 0; signalBar.max = 1; signalBar.hidden = true; signalBar.setAttribute('aria-label', 'Local post-fader sample peak');
  let observedLane = null, observedTime = null, changedAt = 0;
  const releaseMeter = (message = 'Local signal meter off') => {
    observedLane = observedTime = null; signalBar.hidden = true; signalBar.value = 0;
    meterToggle.textContent = 'Measure local lane signal'; signalReadout.textContent = message;
    handlers.closeLaneMeter?.();
  };
  const meterSurface = displayScheduler.register({ id: 'selected-lane-signal', element: laneDisplayDialog, intervalMs: 100, write() {
    if (!observedLane) return;
    if (!laneDisplayDialog.open || document.hidden || state.laneId !== observedLane || !laneDisplays.has(observedLane)) { releaseMeter(); return; }
    try {
      const reading = handlers.readLaneMeter?.(observedLane);
      const now = window.performance.now();
      if (reading && reading.audioTime !== observedTime) { observedTime = reading.audioTime; changedAt = now; }
      if (now - changedAt > (reading ? 500 : 2000)) { releaseMeter('No current local signal observation. MIDI activity has no measured audio level.'); return; }
      if (reading) {
        const level = value => value > 0 ? (20 * Math.log10(value)).toFixed(1) + ' dBFS' : '−∞ dBFS';
        signalBar.hidden = false; signalBar.value = Math.min(1, reading.peak);
        signalReadout.textContent = 'Local post-fader · peak ' + level(reading.peak) + ' · RMS ' + level(reading.rms) +
          ' · 0.5 s hold ' + level(reading.heldPeak) + (reading.heldPeak >= 1 ? ' · reached full scale' : '') +
          ' · stereo, ' + reading.windowFrames + ' frames before owner effects';
      }
      meterSurface.invalidate();
    } catch (error) { releaseMeter('Local meter unavailable. ' + error.message); }
  } });
  const meterToggle = button('Measure local lane signal', () => {
    if (observedLane) { releaseMeter(); return; }
    if (!laneDisplayDialog.open || document.hidden || !laneDisplays.has(state.laneId)) return;
    if (!handlers.laneMeterAvailable?.(state.laneId)) { releaseMeter('No current local signal observation. MIDI activity has no measured audio level.'); return; }
    observedLane = state.laneId; changedAt = window.performance.now();
    meterToggle.textContent = 'Stop local lane meter'; signalReadout.textContent = 'Waiting for the local post-fader signal…';
    meterSurface.invalidate();
  });
  on(laneDisplayDialog, 'close', () => releaseMeter());
  on(document, 'visibilitychange', () => { if (document.hidden && observedLane) releaseMeter(); });
  laneDisplayDialog.append(node('h2', 'Lane display evidence'), meterToggle, signalBar, signalReadout, laneDisplayDetails,
    button('Close lane display', () => { releaseMeter(); laneDisplayDialog.close(); })); presentationRoot.append(laneDisplayDialog);
  const causalView = createCausalVisualView({ document, stage, actions: fullscreenMenu, parent: presentationRoot, resourceBudget, getDocumentIdentity,
    read: readLaneDisplayValues, invalidate: () => laneMixSurface.invalidate() });
  const acousticOverlay = createAcousticFieldOverlay({ document, window, stage, actions: fullscreenMenu, resourceBudget, displayScheduler, getMap: () => handlers.acousticOverlayMap?.() || null, getState: () => handlers.acousticFieldState?.() || null });
  const stageModeButton = button('Stage mode', () => handlers.stage?.(), 'Protect live performance and prepare an explicit NEXT score');
  stageModeButton.textContent = 'Stage'; stageModeButton.setAttribute('aria-label', 'Stage mode');
  const fullscreenExit = button('Exit fullscreen', fullscreenCommand); fullscreenExit.id = 'studioFullscreenExit'; fullscreenExit.hidden = true;
  // Opening the command and changing presentation geometry must not blur a numeric draft.
  for (const action of [fullscreenSummary, fullscreenAction, fullscreenExit]) on(action, 'pointerdown', event => {
    if (event.button === 0) event.preventDefault();
  });
  const syncFullscreen = () => {
    const current = fullscreenSession?.getState();
    const entered = !!current?.entered;
    fullscreenAction.textContent = entered ? 'Exit fullscreen' : current?.state === 'requesting' ? 'Cancel fullscreen request' : 'Expand fullscreen';
    fullscreenAction.disabled = current?.state === 'exiting';
    fullscreenExit.hidden = !entered; fullscreenExit.setAttribute('aria-pressed', String(entered));
  };
  labeled('View', layoutMode, transport); labeled('Speed', speedMode, transport); labeled('BPM', bpm, transport); labeled('Link world', linked, transport);
  labeled('Key', root, transport); labeled('Scale', scale, transport); labeled('Clock', clock, transport);
  transport.append(stopOutput, dock.toggle, dock.mode, stageModeButton, clockStatus, clockHealth, displayStatus, retryDisplay, fullscreenMenu, fullscreenExit);
  fullscreenSession = createProcgenFullscreenSession({ document, root: presentationRoot, control: fullscreenAction,
    getGeneration: () => handlers.presentationGeneration?.() ?? 0,
    onTransition: () => { beginGeometry(); syncFullscreen(); },
    onReflow: () => { syncFullscreen(); reflowGeometry(); },
    onStatus: message => { setStatus(message); },
    focusFallback: () => byId('procgenPause') });
  syncFullscreen();
  const tool = select(['select', 'draw', 'erase'], state.tool, value => { state.tool = value; }, 'Step editing tool');
  const laneRange = node('output', '', 'studio-lane-range'); laneRange.setAttribute('aria-label', 'Visible lane range');
  const navigator = createLaneNavigator({ firstLane: state.firstLane });
  const navigationMetadata = createLaneNavigationMetadata({ getState: () => state.laneNavigation, setState: value => { state.laneNavigation = value; } });
  let navigationProjection = null, navigationIdentity, navigationInitialized = false, laneQueryAnchor = null;
  state.laneQuery = String(state.laneQuery || '').slice(0, 256);
  function syncLaneNavigation() {
    const source = getProject().procgen.lanes, identity = getDocumentIdentity();
    if (navigationInitialized && navigationIdentity !== identity) { state.laneQuery = ''; laneQueryAnchor = null; }
    navigationIdentity = identity; navigationInitialized = true; navigationMetadata.sync(source, identity);
    const next = navigationMetadata.visible(state.laneQuery), changed = !navigationProjection || navigationProjection.laneIndices !== next.laneIndices && navigationProjection.laneIndices.join(',') !== next.laneIndices.join(',');
    navigationProjection = next; navigator.sync(next.lanes, identity, { allLanes: navigationMetadata.allLanes(), soloLaneIds: navigationMetadata.soloLaneIds() }); return changed;
  }
  function changeLaneQuery(value) {
    if (disposed) return true;
    const next = String(value).slice(0, 256); if (!state.laneQuery && next) laneQueryAnchor = navigator.summary(state.laneId).firstVisibleId;
    state.laneQuery = next; beginGeometry(); syncLaneNavigation();
    if (!next && laneQueryAnchor) { navigator.jump(laneQueryAnchor); laneQueryAnchor = null; }
    reflowGeometry(); handlers.preferences?.(); return true;
  }
  const moveLanes = delta => { navigator.move(delta); layout(); renderRows(); handlers.preferences?.(); };
  const previousLanes = button('↑', () => moveLanes(-projection.count), 'Show previous lanes');
  const nextLanes = button('↓', () => moveLanes(projection.count), 'Show next lanes');
  const laneNavigation = node('span', null, 'studio-lane-navigation'); laneNavigation.append(previousLanes, laneRange, nextLanes); footer.append(laneNavigation, button('Clear all solos', () => handlers.clearSolos?.(), 'Clear solo on every lane; does not change self-mute or level'));
  function revealLane(id, { selectLane = false, automatic = false } = {}) {
    if (disposed || !procgenLane(getProject().procgen.lanes, id)) return false;
    if (automatic) {
      if (!navigationMetadata.visible(state.laneQuery).lanes.some(lane => lane.id === id)) return false;
      if (projection?.laneIndices?.includes(getProject().procgen.lanes.findIndex(lane => lane.id === id))) return true;
    } else navigationMetadata.reveal(id);
    if (!navigationMetadata.visible(state.laneQuery).lanes.some(lane => lane.id === id)) { state.laneQuery = ''; laneQueryAnchor = null; laneNavigator.setQuery('', false); }
    syncLaneNavigation(); if (navigator.jump(id) == null) return false;
    if (selectLane) { state.laneId = id; state.slot = procgenLane(getProject().procgen.lanes, id)?.activeSlot || 0; }
    beginGeometry(); reflowGeometry(); if (selectLane) renderInspector(); if (!automatic) handlers.preferences?.(); return true;
  }
  const laneNavigator = createLaneNavigatorView({ document, navigator, getSelection: () => state.laneId, getArmed: getArmedLaneIds, onQuery: changeLaneQuery,
    onJump: id => { if (!revealLane(id, { selectLane: true })) return; chrome.close();
      [...lanes.children].find(element => element.dataset.laneId === id)?.querySelector('.studio-lane-title')?.focus({ preventScroll: true }); } });
  const laneGroups = createLaneNavigatorGroupsView({ document, metadata: navigationMetadata, getSelection: () => state.laneId,
    onChange: ({ revealLaneId = null } = {}) => { if (disposed) return; beginGeometry(); syncLaneNavigation(); if (revealLaneId) navigator.jump(revealLaneId); reflowGeometry(); handlers.preferences?.(); } });
  laneNavigator.element.append(laneGroups.element);
  footer.append(inMenu('View', laneNavigator.element), laneNavigator.breadcrumb);
  footer.append(inMenu('Edit', button('+ Lane', () => handlers.addLane?.())), inMenu('Edit', button('− Lane', () => handlers.removeLane?.())), inMenu('Edit', button('Duplicate', () => handlers.duplicate?.())), inMenu('Edit', button('Clear', () => handlers.clear?.())), inMenu('Edit', tool),
    inMenu('Edit', button('Copy', () => handlers.copy?.())), inMenu('Edit', button('Paste', () => handlers.paste?.())), button('Undo', () => handlers.undo?.()), button('Redo', () => handlers.redo?.()));
  const records = button('● Record', () => handlers.record?.(!state.recording), 'Record MIDI input into the selected phrase'); records.id = 'studioRecord';
  const clearRecords = button('Clear MIDI recording', () => handlers.clearMidiRecording?.(), 'Clear the retained MIDI recording after stopping; prepared files and causal takes remain available'); clearRecords.id = 'studioClearRecording'; clearRecords.disabled = true;
  const fileLayout = label => {
    const select = node('select'); select.setAttribute('aria-label', label);
    for (const [id, text] of [['smf0', 'SMF0 · one combined track'], ['smf1', 'SMF1 · conductor and performance tracks']]) {
      const option = node('option', text); option.value = id; select.append(option);
    }
    return select;
  };
  const recordedLayout = fileLayout('Recorded MIDI file layout'), layoutLabel = node('label', 'MIDI layout '); layoutLabel.append(recordedLayout);
  const midiExportChoices = node('fieldset', null, 'studio-midi-export-choices'), midiExportSource = node('select'), midiExportPlacement = node('select');
  midiExportChoices.append(node('legend', 'Compatible MIDI1 file'));
  const exportSourceLabel = node('label', 'MIDI export source '); midiExportSource.setAttribute('aria-label', 'MIDI export source');
  for (const [value, text] of [['auto', 'Prefer submitted output'], ['api-accepted', 'Submitted output only'], ['intent-render', 'Authored MIDI intent']]) {
    const option = node('option', text); option.value = value; midiExportSource.append(option);
  }
  const exportPlacementLabel = node('label', 'MIDI file timing '); midiExportPlacement.setAttribute('aria-label', 'MIDI file timing');
  for (const [value, text] of [['retained-absolute-beat', 'Keep original beat position'], ['rebase-recording-start', 'Start at recording boundary']]) {
    const option = node('option', text); option.value = value; midiExportPlacement.append(option);
  }
  exportSourceLabel.append(midiExportSource); exportPlacementLabel.append(midiExportPlacement);
  midiExportChoices.append(exportSourceLabel, exportPlacementLabel, layoutLabel, node('p', 'Choose source and timing for the next MIDI file. Submitted means accepted by the MIDI API; receiver playback is unverified. Intent renders authored messages. Files keep known output connection changes separate.'));
  const clipExportChoices = node('fieldset'), clipExportTempo = node('select'); clipExportChoices.append(node('legend', 'MIDI2 Clip file'));
  const clipTempoLabel = node('label', 'Clip tempo source '); clipExportTempo.setAttribute('aria-label', 'Clip tempo source');
  for (const [value, text] of [['captured-transport', 'Captured transport tempo'], ['original-flex', 'Original Flex tempo at file start']]) {
    const option = node('option', text); option.value = value; clipExportTempo.append(option);
  }
  clipTempoLabel.append(clipExportTempo); clipExportChoices.append(clipTempoLabel, node('p', 'This Clip contains authored UMP intent for one recorded connection. It preserves groups and original values using the timing choice above. Note boundaries remain unverified. For accepted SDK calls, use Record submitted native output in the native MIDI panel.'));
  const inspectClipInput = node('input'); inspectClipInput.type = 'file'; inspectClipInput.accept = '.midi2,.clip'; inspectClipInput.hidden = true; inspectClipInput.setAttribute('aria-label', 'Inspect MIDI2 Clip file');
  on(inspectClipInput, 'change', () => { const file = inspectClipInput.files?.[0]; inspectClipInput.value = ''; if (file) handlers.inspectMidiClip?.(file); });
  clipExportChoices.append(inspectClipInput);
  const physicalMidiChoices = node('fieldset'), physicalMidiProgram = node('input'); physicalMidiChoices.append(node('legend', 'Physical take MIDI1 revoice'));
  physicalMidiProgram.type = 'number'; physicalMidiProgram.min = '1'; physicalMidiProgram.max = '128'; physicalMidiProgram.step = '1'; physicalMidiProgram.value = '1'; physicalMidiProgram.setAttribute('aria-label', 'Physical take MIDI program');
  const midiLayout = fileLayout('Physical take MIDI file layout');
  const midiMode = node('select'); midiMode.setAttribute('aria-label', 'Physical take MIDI allocation');
  for (const [id, label] of [['independent', 'Independent channels · 15 voices'],
    ['legacy-mpe', 'Legacy MPE · lower zone, 15 members'], ['ci-mpe', 'Selected lane · negotiated MIDI1 MPE Profile']]) {
    const option = node('option', label); option.value = id; midiMode.append(option);
  }
  const midiModeInfo = node('p'); midiModeInfo.setAttribute('role', 'status');
  const explainMidiMode = () => {
    midiModeInfo.textContent = midiMode.value === 'independent' ? 'Per-channel bend, pressure and pan. Melodic channels skip channel 10.' :
      (midiMode.value === 'legacy-mpe' ? 'Writes a lower zone using RPN 6. Channel 1 manages channels 2–16.' :
        'Uses the selected lane’s current single-group allocation for the whole take. The destination must already have the matching profile enabled. No negotiation is stored in the file.') +
      ' Member channels use ±48 semitones, classic pressure and CC74. Member pan is omitted and counted.';
  };
  on(midiMode, 'change', explainMidiMode); explainMidiMode();
  const physicalMidiLabel = node('label', 'New target program (1–128) '); physicalMidiLabel.append(physicalMidiProgram);
  const physicalMidiCrop = node('input'), physicalMidiOrigin = node('input'), physicalMidiEnd = node('input');
  physicalMidiCrop.type = 'checkbox'; physicalMidiCrop.setAttribute('aria-label', 'Crop physical take MIDI');
  const physicalMidiCropLabel = node('label', 'Use captured tick crop '); physicalMidiCropLabel.append(physicalMidiCrop);
  const physicalMidiCropFields = node('div'); physicalMidiCropFields.append(physicalMidiCropLabel);
  for (const [input, label] of [[physicalMidiOrigin, 'Physical MIDI crop start tick'], [physicalMidiEnd, 'Physical MIDI crop end tick']]) {
    input.type = 'number'; input.min = '0'; input.step = '1'; input.disabled = true; input.setAttribute('aria-label', label);
    const wrapper = node('label', label + ' '); wrapper.append(input); physicalMidiCropFields.append(wrapper);
  }
  const deriveMidiCrop = node('input'), deriveLabel = node('label', 'Derive pickups and releases at crop boundaries ');
  deriveMidiCrop.type = 'checkbox'; deriveMidiCrop.disabled = true; deriveLabel.append(deriveMidiCrop); physicalMidiCropFields.append(deriveLabel);
  const syncMidiCrop = preparing => {
    physicalMidiCrop.disabled = preparing;
    physicalMidiOrigin.disabled = physicalMidiEnd.disabled = deriveMidiCrop.disabled = preparing || !physicalMidiCrop.checked;
  };
  on(physicalMidiCrop, 'change', () => { deriveMidiCrop.checked = false; syncMidiCrop(false); });
  for (const field of [physicalMidiOrigin, physicalMidiEnd]) on(field, 'input', () => { deriveMidiCrop.checked = false; });
  physicalMidiChoices.append(midiLayout, midiMode, midiModeInfo, physicalMidiLabel, physicalMidiCropFields, node('p', 'Revoice the selected finished take using captured physical timing and one melodic program. Timbre and expression resolution change. Select one captured clock epoch with covered, closed note boundaries. Optional start/end ticks include both boundaries and retain selected silence. By default, a held note crossing either cut blocks export. Choose derived pickups and releases to restart those notes with captured pitch and expression. Their original envelopes cannot be restored. The file lists the added attacks and releases.'));
  const exportDesk = node('details', null, 'studio-export-desk'); exportDesk.setAttribute('aria-label', 'Prepared export'); exportDesk.hidden = true;
  const exportSummary = node('summary', 'No prepared file');
  const exportDetails = node('output', 'Choose Export or MIDI to prepare a file.', 'studio-export-details');
  const retryExport = button('Retry file', () => handlers.retryExport?.(), 'Request the same prepared file again'); retryExport.disabled = true;
  const savePrepared = button('Save file', () => handlers.savePreparedExport?.(), 'Stream the prepared file to a selected destination'); savePrepared.disabled = true;
  const cancelDelivery = button('Cancel delivery', () => handlers.cancelExportDelivery?.(), 'Stop the current file write but keep the prepared file'); cancelDelivery.disabled = true;
  const discardPrepared = button('Discard file', () => handlers.discardExport?.(), 'Release the prepared file without changing the project'); discardPrepared.disabled = true;
  const saveClipManifest = button('Save Clip manifest', () => handlers.exportClipManifest?.(), 'Download optional attribution and coverage separately; contains source identities'); saveClipManifest.disabled = true;
  const exportRouteField = node('fieldset', null, 'studio-midi-export-routes'); exportRouteField.hidden = true;
  const exportRouteLegend = node('legend', 'Choose recorded output'), exportRouteHelp = node('p'), exportRouteFilter = node('input');
  exportRouteFilter.type = 'search'; exportRouteFilter.setAttribute('aria-label', 'Find recorded MIDI output');
  const exportRouteList = node('div', null, 'studio-midi-export-options'), exportRoutePage = node('output'); exportRoutePage.setAttribute('aria-live', 'polite');
  let exportRouteChoice = null;
  const finishExportRouteChoice = (owner, error = null, outputId = null) => {
    if (!owner || exportRouteChoice !== owner) return;
    exportRouteChoice = null; owner.signal?.removeEventListener('abort', owner.abort); exportRouteField.hidden = true; exportRouteList.replaceChildren();
    exportSummary.focus?.({ preventScroll: true });
    if (error) owner.reject(error); else owner.resolve(outputId);
  };
  const validateExportRouteChoice = () => {
    const owner = exportRouteChoice; if (!owner) return true;
    let current = false; try { current = !disposed && owner.isCurrent(); } catch { /* Replaced source owners cannot authorize an export. */ }
    if (!current) finishExportRouteChoice(owner, new Error('The recorded MIDI source changed.'));
    return current;
  };
  const paintExportRoutes = () => {
    if (!validateExportRouteChoice() || !exportRouteChoice) return;
    const owner = exportRouteChoice, query = exportRouteFilter.value.trim().toLowerCase(), matches = owner.routes.filter(route => route.search.includes(query));
    owner.page = Math.max(0, Math.min(owner.page, Math.max(0, Math.ceil(matches.length / 16) - 1)));
    const first = owner.page * 16; exportRouteList.replaceChildren();
    for (const route of matches.slice(first, first + 16)) {
      const epoch = owner.scope === 'clock-epoch' ? '' : route.connectionEpoch == null ? ' · connection unrecorded' : ' · connection ' + route.connectionEpoch, revision = route.routeRevision == null ? '' : ' · route ' + route.routeRevision;
      const control = node('button', (owner.scope === 'clock-epoch' ? 'Prepare clock epoch ' : 'Prepare output ') + route.ordinal + ' · ' + (route.outputId || 'Unassigned output').slice(0, 80) + epoch + revision); control.type = 'button'; control.title = (route.outputId || 'Unassigned output') + epoch + revision;
      control.addEventListener('click', () => { if (exportRouteChoice === owner && control.isConnected && validateExportRouteChoice()) finishExportRouteChoice(owner, null, owner.selection === 'route-index' ? route.index : route.outputId); });
      exportRouteList.append(control);
    }
    exportRoutePage.textContent = matches.length ? `${owner.scope === 'clock-epoch' ? 'Clock epochs' : 'Outputs'} ${first + 1}–${Math.min(first + 16, matches.length)} of ${matches.length}` : owner.scope === 'clock-epoch' ? 'No matching captured clock epochs' : 'No matching recorded outputs';
    exportRoutePrevious.disabled = owner.page === 0; exportRouteNext.disabled = first + 16 >= matches.length;
  };
  const exportRoutePrevious = button('Previous recorded outputs', () => { if (exportRouteChoice) { exportRouteChoice.page--; paintExportRoutes(); } });
  const exportRouteNext = button('Next recorded outputs', () => { if (exportRouteChoice) { exportRouteChoice.page++; paintExportRoutes(); } });
  const exportRouteCancel = button('Cancel output choice', () => finishExportRouteChoice(exportRouteChoice, Object.assign(new Error('MIDI output selection canceled.'), { code: 'midi-export-choice-canceled' })));
  on(exportRouteFilter, 'input', () => { if (exportRouteChoice) { exportRouteChoice.page = 0; paintExportRoutes(); } });
  exportRouteField.append(exportRouteLegend, exportRouteHelp, exportRouteFilter, exportRouteList, exportRoutePage, exportRoutePrevious, exportRouteNext, exportRouteCancel);
  exportDesk.append(exportSummary, exportDetails, retryExport, savePrepared, saveClipManifest, cancelDelivery, discardPrepared, exportRouteField);
  recoveredCopy = commandButton('Save recovered copy', 'saveRecoveredCopy'); recoveredCopy.hidden = true;
  footer.append(inMenu('Edit', records), inMenu('Edit', clearRecords), noticeView.element, projectBadge, storageStatus, recoveryStatus, recoveredCopy, commandButton('Save', 'save'), inMenu('Project', commandButton('Save As', 'saveAs')),
    button('Scenes', () => handlers.scenes?.(), 'Inspect and explicitly prepare a paused physical score'), inMenu('Project', button('Rename', () => handlers.rename?.())), inMenu('Project', commandButton('Load', 'load', () => handlers.load?.({ review: true }))), inMenu('Project', commandButton('New', 'new', () => handlers.new?.({ review: true }))),
    inMenu('Project', commandButton('Export', 'export')), inMenu('Project', midiExportChoices), inMenu('Project', button('MIDI', () => handlers.exportMidi?.({ sourceLayer: midiExportSource.value, placement: midiExportPlacement.value, layout: recordedLayout.value }), 'Prepare a compatible MIDI1 file from the selected source and timing')),
    inMenu('Project', clipExportChoices), inMenu('Project', button('MIDI2 Clip', () => handlers.exportMidi?.({ format: 'ump', sourceLayer: 'authored-intent', placement: midiExportPlacement.value, tempoSource: clipExportTempo.value }), 'Export original authored UMP intent for one recorded output connection')),
    inMenu('Project', button('Inspect Clip', () => inspectClipInput.click(), 'Validate an imported Clip as data; setup and notes are never sent')),
    inMenu('Project', physicalMidiChoices), inMenu('Project', button('Physical take MIDI1', () => handlers.exportPhysicalTakeMidi?.({ format: midiLayout.value, program: Number(physicalMidiProgram.value) - 1, mode: midiMode.value,
      ...(physicalMidiCrop.checked ? { ...(deriveMidiCrop.checked ? { deriveBoundary: true } : {}), originTick: physicalMidiOrigin.value === '' ? NaN : Number(physicalMidiOrigin.value), endTick: physicalMidiEnd.value === '' ? NaN : Number(physicalMidiEnd.value) } : {}) }), 'Prepare a new MIDI1 revoice from the selected finished physical take; preserve captured source timing')),
    inMenu('World tools', button('Physical authoring…', () => handlers.openPhysicalAuthoring?.(), 'Preview and safely apply terrain or pinned fragments with whole-world Undo')),
    inMenu('World tools', button('Release…', () => handlers.openReleaseGestures?.(), 'Perform finite, phased or physically clock-locked cohort releases')),
    inMenu('World tools', button('Acoustic fields…', () => handlers.openAcousticFields?.(), 'Paint world acoustic regions and edit the independent audio listener')),
    inMenu('World tools', button('Physical scene…', () => handlers.openPhysicalScene?.(), 'Author physical gates, cargo stations and their causal instruments')),
    inMenu('World tools', button('Feedback…', () => handlers.openPhysicalFeedback?.(), 'Author, inspect and explicitly arm physical conductors and intervention layers')),
    inMenu('World tools', button('Junctions…', () => handlers.openPhysicalJunctions?.(), 'Request safe physical route changes and inspect pending versus applied configurations')),
    inMenu('Sound tools', button('Quarry Echo…', () => handlers.openQuarryEcho?.(), 'Prepare an original echo rack for the physical audio owner')),
    inMenu('Sound tools', button('Reopen frozen seed', () => handlers.reopenFrozenSeed?.(), 'Review the retained frozen material with the current lane and travel mappings')),
    inMenu('Sound tools', button('Record audio…', () => handlers.openMasterCapture?.(), 'Capture the running shared browser master as a bounded stereo WAV')),
    inMenu('Sound tools', button('Prelisten', () => handlers.openPrelistenMonitor?.(), 'Choose cue routing and stop the foreground preview')), exportDesk);
  const importInput = input('', () => {}, { type: 'file' }); importInput.accept = '.json,.procgen'; importInput.hidden = true; footer.append(importInput);
  on(importInput, 'change', () => { if (importInput.files?.[0]) handlers.import?.(importInput.files[0], { review: true }); importInput.value = ''; });
  footer.append(inMenu('Project', commandButton('Import', 'import', () => importInput.click())));
  const projectList = node('dialog', null, 'studio-dialog studio-project-picker'); projectList.setAttribute('aria-label', 'Saved projects'); presentationRoot.append(projectList);
  let pickerOwner = null, pendingPickerCloses = 0, parkedPickerOwner = null;
  const retirePicker = (owner, { cancel = false, close = false } = {}) => {
    if (!owner || owner.closed || pickerOwner !== owner) return;
    owner.closed = true; owner.generation++; owner.preview?.dispose(); pickerOwner = null; if (parkedPickerOwner === owner) parkedPickerOwner = null;
    if (cancel) handlers.cancelProjectPicker?.();
    if (close && projectList.open) { pendingPickerCloses++; projectList.close(); }
  };
  on(projectList, 'cancel', event => {
    if (event.defaultPrevented || !pickerOwner) return;
    event.preventDefault(); retirePicker(pickerOwner, { cancel: true, close: true });
  });
  on(projectList, 'close', () => { if (pendingPickerCloses) { pendingPickerCloses--; return; } retirePicker(pickerOwner, { cancel: true }); });
  const showProjectPage = (page, load, fetchPage = null, options = {}) => {
    if (disposed) return; retirePicker(pickerOwner);
    const owner = { generation: 0, closed: false, loading: false, locked: false, query: '', cursor: null, back: [], selection: null, comparison: undefined, preview: null }; pickerOwner = owner;
    const current = generation => !disposed && pickerOwner === owner && !owner.closed && owner.generation === generation;
    const items = node('div', null, 'studio-project-items'), recoveryItems = node('div'), feedback = node('p', '', 'studio-project-feedback');
    items.setAttribute('aria-label', 'Named projects'); recoveryItems.setAttribute('aria-label', 'Recovery checkpoints'); feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite');
    const search = node('input'); search.type = 'search'; search.placeholder = 'Search project names'; search.setAttribute('aria-label', 'Search project names');
    let recoveryButton = null;
    const projectName = entry => String(entry.name || 'Untitled project').slice(0, 120) + ' · ' + (entry.savedAt ? new Date(entry.savedAt).toLocaleString() : 'time not recorded') + ' · ' + String(entry.id).slice(-6) + (entry.revision == null ? '' : ' · r' + entry.revision);
    const select = entry => {
      if (!current(owner.generation) || owner.loading) return;
      owner.selection = entry; owner.comparison = undefined;
      for (const choice of [...items.children, ...(recoveryButton ? [recoveryButton] : [])]) choice.setAttribute('aria-pressed', String(choice.dataset.projectId === entry.id));
      owner.preview.render(); feedback.textContent = 'Inspect this source, then choose Open. The current project is unchanged.';
    };
    const refreshControls = () => {
      if (!current(owner.generation)) return;
      search.disabled = owner.locked; more.disabled = owner.loading || !page.nextCursor; more.hidden = !page.nextCursor;
      previous.disabled = owner.loading || !owner.back.length; previous.hidden = !owner.back.length; refresh.disabled = owner.locked;
      for (const choice of [...items.children, ...(recoveryButton ? [recoveryButton] : [])]) choice.disabled = owner.loading;
      owner.preview.render();
    };
    const openSelected = async () => {
      const entry = owner.selection; if (!current(owner.generation) || owner.loading || !entry) return;
      if (entry.kind === 'recovery-checkpoint' && entry.verification !== 'checksum-verified') return;
      const generation = owner.generation; owner.loading = owner.locked = true; refreshControls(); feedback.textContent = 'Preparing selected project. The current world is kept until commit.';
      try {
        const loaded = await load(entry.id, { ...entry, allowLegacy: entry.kind === 'legacy-recovery' }); if (!current(generation)) return;
        if (loaded) retirePicker(owner, { close: true }); else feedback.textContent = 'The selected source was not opened. The current project was kept; inspect the details or choose another source.';
      } catch (error) { if (current(generation)) feedback.textContent = error?.message || 'Project could not be opened.'; }
      finally { if (current(generation)) { owner.loading = owner.locked = false; refreshControls(); if (parkedPickerOwner === owner && !projectList.open) { parkedPickerOwner = null; projectList.showModal(); owner.preview.element.querySelector('[data-project-action=open]').focus(); } } }
    };
    const verifySelected = async () => {
      const entry = owner.selection; if (!current(owner.generation) || owner.loading || entry?.kind !== 'recovery-checkpoint' || !options.verifyRecovery) return;
      const generation = owner.generation; owner.loading = owner.locked = true; refreshControls(); feedback.textContent = 'Verifying retained recovery bytes and journal structure. The current world is unchanged.';
      try { const verified = await options.verifyRecovery(entry); if (!current(generation) || owner.selection !== entry) return; if (!verified) throw new Error('Recovery verification was canceled.'); owner.selection = verified; owner.comparison = undefined; renderRecovery(verified); feedback.textContent = (verified.recoveryGeneration !== entry.recoveryGeneration ? 'The latest complete recovery is generation ' + verified.recoveryGeneration + '. ' : '') + 'Stored bytes verified. Inspect the retained range before Open; later work may be missing. Physical replay is checked during preparation.'; }
      catch (error) { if (current(generation)) feedback.textContent = error?.message || 'Recovery could not be verified. The current project was kept.'; }
      finally { if (current(generation)) { owner.loading = owner.locked = false; refreshControls(); } }
    };
    const compareSelected = async () => {
      const entry = owner.selection; if (!current(owner.generation) || owner.loading || !entry?.sourceDocumentId || entry.verification !== 'checksum-verified' || !options.readNamedSummary) return;
      const generation = owner.generation; owner.loading = owner.locked = true; refreshControls();
      try { const comparison = await options.readNamedSummary(entry.sourceDocumentId); if (current(generation) && owner.selection === entry) owner.comparison = comparison; }
      catch (error) { if (current(generation)) feedback.textContent = error?.message || 'Named save metadata is unavailable.'; }
      finally { if (current(generation)) { owner.loading = owner.locked = false; refreshControls(); } }
    };
    owner.preview = createProcgenProjectPreview({ document, readState: () => ({ selection: owner.selection, comparison: owner.comparison, busy: owner.loading, execution: getDocumentStatus()?.execution || null }), open: openSelected, verify: verifySelected, compare: compareSelected });
    const renderRecovery = recovery => {
      recoveryItems.replaceChildren(); recoveryButton = null;
      if (recovery?.state) recoveryItems.append(node('p', recovery.message || 'Recovery metadata is unavailable.'));
      else if (!recovery) recoveryItems.append(node('p', 'No recovery checkpoint is available.'));
      else {
        recoveryButton = button(recovery.name + ' · recovery generation ' + (recovery.recoveryGeneration ?? 'unverified'), () => select(recovery)); recoveryButton.dataset.projectId = recovery.id; recoveryButton.setAttribute('aria-pressed', String(owner.selection?.id === recovery.id)); recoveryItems.append(recoveryButton);
      }
      if (owner.selection?.kind !== 'checkpoint' && owner.selection && (!recovery || recovery.state || owner.selection.id !== recovery.id || owner.selection.recoveryGeneration !== recovery.recoveryGeneration || owner.selection.checksum !== recovery.checksum)) { owner.selection = null; owner.comparison = undefined; }
      owner.preview.render();
    };
    const append = (entries, restorePageFocus = false) => {
      const focused = document.activeElement, focusedId = elementData(focused)?.projectId;
      const restoreFocus = items.contains(focused) || focused === more || focused === previous || restorePageFocus && (focused === document.body || focused === projectList);
      if (owner.selection?.kind === 'checkpoint' && !entries.some(entry => entry.id === owner.selection.id && entry.revision === owner.selection.revision)) { owner.selection = null; owner.comparison = undefined; }
      items.replaceChildren(); previous.hidden = !owner.back.length;
      for (const raw of entries) {
        const entry = readProcgenProjectSummary(raw), choice = button(projectName(entry), () => select(entry)); choice.dataset.projectId = entry.id; choice.setAttribute('aria-pressed', String(owner.selection?.id === entry.id)); items.append(choice);
      }
      if (restoreFocus) ([...items.children].find(choice => choice.dataset.projectId === focusedId) || items.firstElementChild || search).focus();
      if (!items.childElementCount) feedback.textContent = page.nextCursor ? 'No matches in this page. Continue the search with More projects.' : 'No matching named projects. Save here or import a project file.';
      owner.preview.render();
    };
    const more = button('More projects', async () => {
      if (!current(owner.generation) || owner.loading || !page.nextCursor || !fetchPage) return;
      const generation = owner.generation, cursor = page.nextCursor, query = owner.query, restorePageFocus = document.activeElement === more; owner.loading = true; refreshControls(); feedback.textContent = 'Loading more projects…';
      try { const next = await fetchPage(cursor, query); if (!current(generation) || owner.query !== query || page.nextCursor !== cursor || !next) return; owner.back.push(owner.cursor); owner.cursor = cursor; page = next; append(next.items, restorePageFocus); feedback.textContent = next.items.length ? '' : next.nextCursor ? 'No matches in this page. Continue the search with More projects.' : 'No more matching projects.'; }
      catch (error) { if (current(generation)) feedback.textContent = error?.message || 'Could not load more projects. Retry.'; }
      finally { if (current(generation)) { owner.loading = false; refreshControls(); } }
    });
    const previous = button('Previous projects', async () => {
      if (!fetchPage || owner.loading || !owner.back.length || !current(owner.generation)) return;
      const generation = owner.generation, cursor = owner.back.at(-1); owner.loading = true; refreshControls();
      try { const next = await fetchPage(cursor, owner.query); if (!current(generation) || !next) return; owner.back.pop(); owner.cursor = cursor; page = next; append(next.items); }
      catch (error) { if (current(generation)) feedback.textContent = error?.message || 'Could not load the previous projects.'; }
      finally { if (current(generation)) { owner.loading = false; refreshControls(); } }
    });
    const refresh = button('Refresh project metadata', async () => {
      if (!current(owner.generation) || owner.locked) return;
      const generation = ++owner.generation; owner.loading = true; owner.selection = null; owner.comparison = undefined; owner.cursor = null; owner.back.length = 0; refreshControls(); feedback.textContent = 'Refreshing project metadata…';
      try {
        const [named, recovery] = await Promise.allSettled([Promise.resolve().then(() => fetchPage ? fetchPage(null, owner.query) : page), Promise.resolve().then(() => options.refreshRecovery ? options.refreshRecovery() : options.recovery)]);
        if (!current(generation)) return;
        if (named.status === 'fulfilled' && named.value) { page = named.value; append(page.items); } else feedback.textContent = named.status === 'rejected' && named.reason?.message || 'Named project metadata is unavailable.';
        if (recovery.status === 'fulfilled') renderRecovery(recovery.value); else renderRecovery({ state: 'unavailable', message: recovery.reason?.message || 'Recovery metadata is unavailable.' });
      } finally { if (current(generation)) { owner.loading = false; refreshControls(); } }
    });
    search.addEventListener('change', async () => {
      if (!fetchPage || !current(owner.generation) || search.disabled) return;
      const generation = ++owner.generation, query = search.value.trim(); owner.query = query; owner.loading = true; owner.selection = null; owner.comparison = undefined;
      owner.cursor = null; owner.back.length = 0; page = { items: [], nextCursor: null }; items.replaceChildren(); refreshControls(); feedback.textContent = 'Searching projects…';
      try { const next = await fetchPage(null, query); if (!current(generation) || !next) return; page = next; append(next.items); if (next.items.length) feedback.textContent = ''; }
      catch (error) { if (current(generation)) feedback.textContent = error?.message || 'Project search failed. Retry.'; }
      finally { if (current(generation)) { owner.loading = false; refreshControls(); } }
    });
    const candidates = node('section'), body = node('div', null, 'studio-project-picker-body'); candidates.setAttribute('aria-label', 'Available project sources'); candidates.append(node('h3', 'Named projects'), items, previous, more, node('h3', 'Recovery'), recoveryItems); body.append(candidates, owner.preview.element);
    projectList.replaceChildren(node('h2', 'Saved projects'), button('Close', () => retirePicker(owner, { cancel: true, close: true })), search, refresh, body, feedback);
    append(page.items); renderRecovery(options.recovery); refreshControls();
    if (handlers.reclaimRecovery) projectList.append(button('Remove recovery checkpoint', async () => { if (!current(owner.generation) || owner.loading) return; await handlers.reclaimRecovery(); if (current(owner.generation)) refresh.click(); }));
    projectList.showModal();
  };
  const refreshMacroState = () => { for (const [key, control] of macroControls) { const [laneId, macroId] = JSON.parse(key), receipt = handlers.macroGestureState?.(laneId, macroId); if (receipt) { control.setObservations({ pickupValue: receipt.pickup01 }); const failed = receipt.delivery?.outcomes?.find(outcome => outcome.status !== 'accepted'); control.dataset.delivery = failed ? 'unavailable' : receipt.delivery?.outcomes?.length ? 'scheduled' : 'requested'; if (failed) control.title = 'Held macro was not scheduled: ' + failed.reason; } } };
  const showProjects = (entries, load, options = {}) => showProjectPage({ items: entries, nextCursor: null }, load, null, options);
  const selected = () => { const project = getProject(), lane = project.procgen.lanes.find(item => item.id === state.laneId) || project.procgen.lanes[0]; state.laneId = lane.id; return lane; };
  const viewLease = () => Object.freeze({ revision: viewRevision, selectionKey: parameterScope, laneId: state.laneId, tab: state.tab, slot: state.slot, step: state.step, documentIdentity: getDocumentIdentity() });
  const currentViewLease = lease => !disposed && !superseded && lease.revision === viewRevision && lease.selectionKey === parameterScope && lease.documentIdentity === getDocumentIdentity() && lease.laneId === state.laneId && lease.tab === state.tab && lease.slot === state.slot && lease.step === state.step;
  const selectSound = (laneId, patch) => {
    renderInspector(); const lease = viewLease(); handlers.status?.('Preparing native sound; the accepted sound and physical world are unchanged.');
    Promise.resolve().then(() => currentViewLease(lease) ? handlers.selectSoundAlias(laneId, patch) : null).catch(error => {
      if (!currentViewLease(lease)) return;
      handlers.status?.(error.message + ' Keep the previous sound, enable local listening for worklet sources, or explicitly select the Soft triangle fallback.'); renderInspector();
    });
  };
  const changeLane = patch => dispatch({ type: 'procgen/lane', laneId: selected().id, patch });
  const changePattern = patch => { if (selected().mode === 'pattern') dispatch({ type: 'procgen/pattern', laneId: selected().id, slot: state.slot, patch }); };
  const changeStep = patch => { if (selected().mode === 'pattern') dispatch({ type: 'procgen/step', laneId: selected().id, slot: state.slot, index: state.step, patch }); };
  const changePhysicalInstrument = (id, patch) => {
    const graph = getProject().procgen.physicalGraph;
    if (!graph.instruments.some(instrument => instrument.id === id)) { handlers.status?.('This physical instrument definition was removed.'); return; }
    try {
      dispatch({ type: 'procgen/physicalGraph', graph: { ...graph, revision: graph.revision + 1,
        instruments: graph.instruments.map(instrument => instrument.id === id ? { ...instrument, ...patch } : instrument) } });
    } catch (error) { handlers.status?.(error.message); renderInspector(); }
  };
  function renderInspector() {
    if (disposed) return;
    const composeFocus = (state.tab === 'Compose' && composeView?.element.contains(document.activeElement) || state.tab === 'Compare' && counterfactualView?.element.contains(document.activeElement) || state.tab === 'Spectrum' && timbreTuningView?.element.contains(document.activeElement)) ? document.activeElement : null;
    const harmonyFocus = state.tab === 'Harmony' && harmonyView?.element.contains(document.activeElement) ? document.activeElement : null;
    if (state.tab !== 'Lane' || !dock.visible()) patchMorphView?.cancel();
    if (state.tab !== 'Harmony' || !dock.visible()) handlers.closeHarmony?.();
    if (!dock.visible()) { viewRevision++; parameterScope = JSON.stringify([getDocumentIdentity(), state.laneId, state.tab, state.slot, state.tab === 'Step' || state.tab === 'Chord' ? state.step : null]); return; }
    const nextFields = node('div'), nextTabs = node('div'); macroControls.clear(); parameterSeen = new Set(); viewRevision++;
    if (state.tab !== 'MIDI') { midiRouteView?.dispose(); midiRouteView = null; }
    if (state.tab !== 'Variations') variationsView?.suspend();
    const lane = selected(); state.slot = Math.max(0, Math.min(3, state.slot));
    const pattern = lane.mode === 'pattern' ? lane.patterns[state.slot] : null;
    state.step = pattern ? Math.max(0, Math.min(state.step, pattern.length - 1)) : 0;
    const step = pattern?.steps[state.step];
    if (!pattern && ['Step', 'Chord'].includes(state.tab)) state.tab = 'Lane';
    parameterScope = JSON.stringify([getDocumentIdentity(), state.laneId, state.tab, state.slot, state.tab === 'Step' || state.tab === 'Chord' ? state.step : null]);
    for (const tab of (pattern ? ['Lane', 'Step', 'Chord', 'Harmony', 'Variations', 'MIDI', 'World', 'Selection', 'Automation'] : ['Lane', 'Physical', 'Compose', 'Compare', 'Spectrum', 'Harmony', 'Variations', 'MIDI', 'World', 'Selection', 'Automation'])) { const el = button(tab, () => { state.tab = tab; render(); handlers.preferences?.(); }); el.id = 'procgen-dock-tab-' + tab; el.setAttribute('role', 'tab'); el.setAttribute('aria-selected', String(state.tab === tab)); el.setAttribute('aria-controls', dock.panelId(tab)); el.tabIndex = state.tab === tab ? 0 : -1; nextTabs.append(el); }
    fields.setAttribute('aria-labelledby', 'procgen-dock-tab-' + state.tab);
    nextFields.replaceChildren(node('div', `${lane.family.toUpperCase()} / ${lane.role}`, 'studio-eyebrow'), node('h2', state.tab === 'Step' || state.tab === 'Chord' ? `Step ${state.step + 1} · Phrase ${state.slot + 1}` : lane.name));
    if (state.tab === 'Lane') {
      labeled('Name', input(lane.name, name => changeLane({ name }), { type: 'text' }), nextFields);
      if (lane.mode === 'physical') {
        const groove = lane.timeTransform || defaultTimeTransform('groove:' + lane.id), grooveDetails = node('details');
        grooveDetails.dataset.controlKey = 'physical-groove:' + lane.id; grooveDetails.open = state.grooveOpen === true;
        controlTree.bind(grooveDetails, { toggle: event => { state.grooveOpen = event.currentTarget.open; } });
        grooveDetails.append(node('summary', !hasActiveTimeTransform(groove) ? 'Physical timing · literal' : groove.mode === 'buffered' ? 'Physical timing · explicit ' + groove.causalLatencyMs + ' ms buffer' : 'Physical groove · ' + groove.mode));
        const changeGroove = patch => {
          if (selected().id !== lane.id) return;
          const current = selected().timeTransform || defaultTimeTransform('groove:' + lane.id);
          try {
            if (!Number.isSafeInteger(current.revision + 1)) throw new Error('Create a new groove identity before its revision limit.');
            changeLane({ timeTransform: validateTimeTransform({ ...current, ...patch, revision: current.revision + 1 }) });
          } catch (error) { handlers.status?.(error.message); }
        };
        labeled('Timing', select([['literal', 'Literal physical timing'], ['buffered', 'Literal spacing · explicit live buffer'], ['attract', 'Pulse attraction'], ['swingField', 'Swing field'], ['ratioFold', 'Ratio pulse grid']],
          groove.mode, mode => changeGroove({ mode, ...(mode === 'buffered' ? { strength01: 0, maxDisplacementMs: 0 } : mode !== 'literal' && groove.strength01 === 0 ? { strength01: 0.5 } : {}) }), 'Physical groove timing'), grooveDetails);
        if (groove.mode !== 'buffered') labeled('Strength', parameter(groove.strength01, strength01 => changeGroove({ strength01 }), { id: 'groove:strength', name: 'Groove strength', quantity: 'normalized', unit: 'normalized',
          min: 0, max: 1, step: 0.01, fineStep: 0.001, defaultValue: 0 }, { readOnly: groove.mode === 'literal' }), grooveDetails);
        if (groove.mode !== 'buffered') labeled('Pulse grid', select([1 / 64, 1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 16].map(beats => [String(beats), beats + ' quarter-note beats']),
          String(groove.gridBeats), value => changeGroove({ gridBeats: Number(value) }), 'Groove pulse grid'), grooveDetails);
        for (const [key, name, min, max, step, unit] of [
          ...(groove.mode === 'buffered' ? [] : [['maxDisplacementMs', 'Maximum attraction', 0, 2000, 1, 'ms']]), ['causalLatencyMs', 'Added live buffer', 0, 2000, 1, 'ms'],
          ...(groove.mode === 'swingField' ? [['swingRatio', 'Swing ratio', 0.5, 0.75, 0.01, 'ratio']] : []),
          ...(groove.mode === 'ratioFold' ? [['ratioNumerator', 'Ratio numerator', 1, 16, 1, 'integer'], ['ratioDenominator', 'Ratio denominator', 1, 16, 1, 'integer']] : [])
        ]) labeled(name, parameter(groove[key], value => changeGroove({ [key]: value }), { id: 'groove:' + key, name, quantity: 'authored-event-timing', unit, min, max, step, fineStep: step, defaultValue: min }, { readOnly: groove.mode === 'literal' }), grooveDetails);
        labeled('Named surface / region IDs', input(groove.scope.regionIds.join(', '), value => {
          const regionIds = [...new Set(value.split(',').map(id => id.trim()).filter(Boolean))];
          changeGroove({ scope: regionIds.length ? { kind: 'regions', regionIds } : { kind: 'lane', regionIds: [] } });
        }, { type: 'text' }), grooveDetails);
        grooveDetails.append(node('p', 'Blank scope covers this lane. Named scope requires the captured source to identify that surface or region. New onsets use the selected policy; held voices keep their timing offset. Original physical times stay in the take.', 'studio-hint'));
        grooveDetails.append(node('p', 'Live groove can delay an arrival. An earlier pulse needs enough added buffer; otherwise the arrival stays causal. Maximum/RMS desired and actual offsets are saved with timing receipts.', 'studio-hint'));
        nextFields.append(grooveDetails);
      }
      labeled('Sound collection (legacy aliases)', select(PROCGEN_SOUND_COLLECTIONS.map(c => [c.id, c.name]), lane.family, family => selectSound(lane.id, { family }), 'Sound collection'), nextFields);
      labeled('Role', select(PROCGEN_ROLES, lane.role, role => selectSound(lane.id, { role }), 'Instrument role'), nextFields);
      const collection = PROCGEN_SOUND_COLLECTIONS.find(c => c.id === lane.family).roles.find(r => r.id === lane.role);
      labeled('Patch', select(collection.patches.map(p => [p.id, p.name]), lane.patch, patch => selectSound(lane.id, { patch }), 'Sound patch'), nextFields);
      nextFields.append(node('p', `World: ${lane.worldThemeId} · sound: ${lane.instrumentPatchId} · ${lane.linkedThemePresetId === lane.worldThemeId ? 'matching theme suggestion' : 'independent world'} · ${lane.soundChangePolicy === 'new-notes-only' ? 'held voices retain their renderer' : lane.soundChangePolicy === 'crossfade-held' ? 'authored fade to new held-note realizations; phase and sample position restart' : 'authored held-note rearticulation with a new attack'}`, 'studio-hint'));
      labeled('Patch change policy', select([['new-notes-only', 'New notes only'], ['crossfade-held', 'Crossfade held notes'], ['rearticulate-held', 'Rearticulate held notes']], lane.soundChangePolicy, soundChangePolicy => changeLane({ soundChangePolicy }), 'Patch change policy'), nextFields);
      labeled('Patch switch boundary', select([['immediate', 'Immediate'], ['next-beat', 'Next quarter-note beat'], ['next-bar', 'Next bar']], lane.soundChangeBoundary || 'immediate', soundChangeBoundary => changeLane({ soundChangeBoundary }), 'Patch switch boundary'), nextFields);
      labeled('Patch switch fade', select([['0.005', '5 ms'], ['0.02', '20 ms'], ['0.05', '50 ms'], ['0.1', '100 ms'], ['0.2', '200 ms']], String(lane.soundChangeFadeSeconds ?? 0.02), value => changeLane({ soundChangeFadeSeconds: Number(value) }), 'Patch switch fade'), nextFields);
      nextFields.append(node('p', 'Held switches reserve both renderers before changing sound. If overlap is unavailable, keep the old patch or choose New notes only. Use PRELISTEN for an isolated audition.', 'studio-hint'));
      if (lane.instrumentRef) {
        labeled('Sound quality policy', select([['manual', 'Keep requested realization'], ['adaptive', 'Allow qualified runtime adaptation']], lane.soundQualityPolicy || 'manual',
          value => Promise.resolve(handlers.setLaneQualityPolicy?.(lane.id, value)).catch(error => handlers.status?.(error.message)), 'Sound quality policy'), nextFields);
        const realization = handlers.getLaneRealizationState?.(lane.id);
        nextFields.append(node('p', realization ? 'Requested ' + realization.requestedProfileId + ' · prepared ' + (realization.preparedProfileId || 'none') + ' · effective ' + (realization.effectiveProfileId || 'unavailable') + '. Held notes retain their original profile.' :
          'The saved patch is the requested realization. Automatic changes need an authored alternative, exact device/rate qualification and measured pressure; missing telemetry never triggers an upgrade.', 'studio-hint'));
      }
      nextFields.append(button('Select Soft triangle fallback', () => { Promise.resolve().then(() => handlers.selectNativeSound(lane.id, 'foundation.soft-triangle')).catch(error => handlers.status?.(error.message)); }, 'Explicit native oscillator fallback; keeps the world, performance recipe and hardware mapping unchanged'));
      const matchingWorld = button('Apply matching world', () => handlers.applyMatchingWorld?.(lane.id), 'Explicitly stage a physical world rebuild; not a sound edit'); matchingWorld.disabled = !lane.linkedThemePresetId || lane.linkedThemePresetId === lane.worldThemeId; nextFields.append(matchingWorld);
      const savedDefinition = lane.instrumentRef?.definition, controlDefinition = getSupportedInstrumentDefinition(lane.instrumentRef);
      if (controlDefinition) nextFields.append(button('Physical parameter mappings…', () => handlers.openPhysicalMappings?.(), 'Edit typed physical source quantities, exact scope, transforms and contribution ownership; no hidden notes'));
      if (lane.instrumentRef) {
        const name = typeof savedDefinition.name === 'string' ? savedDefinition.name : lane.instrumentRef.patchId;
        nextFields.append(node('p', `${name} · saved revision ${lane.instrumentRef.revision}`, 'studio-hint'));
        if (!controlDefinition) nextFields.append(node('p', `Unsupported patch schema ${savedDefinition.schemaVersion}. The saved definition is retained read-only for inspection and export. Select a supported sound explicitly to play.`, 'studio-sound-compatibility'));
      }
      if (controlDefinition?.macros?.length) nextFields.append(button('Commit performed macros', () => handlers.commitPerformedMacros?.()), button('Return macros to saved values', () => handlers.returnPerformedMacros?.()));
      const visibleMacroKeys = new Set((controlDefinition?.macros || []).map(macro => JSON.stringify([lane.id, macro.id])));
      for (const key of macroModes.keys()) if (!visibleMacroKeys.has(key)) macroModes.delete(key);
      for (const macro of controlDefinition?.macros || []) {
        const macroKey = JSON.stringify([lane.id, macro.id]), mode = macroModes.get(macroKey) || { momentary: !!macro.momentary, pressure: false }; let handle = null;
        const begin = () => handle ||= handlers.beginMacroGesture(lane.id, macro.id, { momentary: mode.momentary || mode.pressure, origin: mode.pressure ? 'pressure' : 'manual' });
        const cancel = () => { const previous = handle; handle = null; if (previous) { try { handlers.finishMacroGesture(previous, { cancel: true }); } catch (error) { handlers.status?.(error.message); } } };
        const control = parameter(lane.instrumentControls?.macros?.[macro.id] ?? macro.default01, value => {
          const previous = begin(); handle = null; handlers.previewMacroGesture(previous, value); handlers.finishMacroGesture(previous);
        }, { id: 'macro:' + macro.id, name: macro.name, quantity: 'authored-performance-macro', unit: 'normalized', min: 0, max: 1, step: 0.01, fineStep: 0.001, defaultValue: macro.default01, detents: macro.bipolar ? [macro.default01] : [] },
        { macroKey, momentary: mode.momentary || mode.pressure, readOnly: !['onset-only', 'continuous'].includes(macro.mode), preview(value, meta) {
          if (meta.phase === 'cancel' || meta.phase === 'return') { cancel(); return; }
          try { const baseline = lane.instrumentControls?.macros?.[macro.id] ?? macro.default01, pressure = mode.pressure && ['pen', 'touch'].includes(meta.pointerType) && meta.normalizedPressure != null
            ? meta.normalizedPressure * (macro.bipolar && value < baseline ? -1 : 1) : null;
          handlers.previewMacroGesture(begin(), value, pressure); } catch (error) { cancel(); handlers.status?.(error.message); }
        }, onCancel: cancel, onFinish: cancel });
        control.title = macro.perceptualDirection;
        labeled(macro.name + (macro.mode === 'continuous' ? ' · held voices' : ' · next onset'), control, nextFields); nextFields.append(node('p', macro.perceptualDirection, 'studio-hint'));
        labeled('Momentary ' + macro.name, input(mode.momentary, momentary => { macroModes.set(macroKey, { ...mode, momentary }); renderInspector(); }, { type: 'checkbox' }), nextFields);
        labeled('Pen/touch pressure ' + macro.name, input(mode.pressure, pressure => { macroModes.set(macroKey, { ...mode, pressure }); renderInspector(); }, { type: 'checkbox' }), nextFields);
        nextFields.append(button('Learn ' + macro.name + ' controller', () => { try { handlers.learnMacro(lane.id, macro.id); } catch (error) { handlers.status?.(error.message); } }, 'Observed MIDI controller with scoped pickup; pressure is normalized model input, not newtons'));
      }
      const variation = controlDefinition?.variation;
      if (variation) {
        labeled('Identity amount · next onset', input(lane.instrumentControls?.variationAmount01 ?? variation.amount01,
          variationAmount01 => changeLane({ instrumentControls: { ...lane.instrumentControls, variationAmount01 } }), { type: 'range', min: 0, max: 1, step: 0.01 }), nextFields);
        nextFields.append(button('Reroll timbre', () => changeLane({ instrumentControls: { ...lane.instrumentControls,
          variationSeed: ((lane.instrumentControls?.variationSeed ?? variation.seed) + 1) | 0 } }), 'Change only the saved musical seed for future onsets'));
        const actorLock = handlers.actorTimbreLockState?.(lane.id);
        const lockControl = input(!!actorLock?.locked, locked => handlers.lockActorTimbre?.(lane.id, locked), { type: 'checkbox' });
        lockControl.disabled = !actorLock?.available;
        labeled('Lock selected actor identity', lockControl, nextFields);
        nextFields.append(node('p', actorLock?.reason || 'Select a visible actor to lock its identity for this sound.', 'studio-hint'));
        nextFields.append(button('Clear actor locks for this sound', () => handlers.clearActorTimbreLocks?.(lane.id), 'One reversible edit; does not change world state or existing voices'));
      }
      if (handlers.previewPatchMorph) {
        patchMorphView ||= createPatchMorphView({ document, window, preview: handlers.previewPatchMorph, inputSource: handlers.morphInputSource });
        patchMorphView.update(lane, getDocumentIdentity());
        patchMorphView.element.__ownedControl = true;
        nextFields.append(patchMorphView.element.isConnected ? controlTree.retain(patchMorphView.element) : patchMorphView.element);
      }
      nextFields.append(button('Sound library…', () => handlers.openSoundLibrary?.(), 'Import, audition, install and explicitly apply a saved instrument'));
      nextFields.append(button('Shape foundry…', () => handlers.openShapeFoundry?.(), 'Prepare an original solid body, prelisten a selected strike site and apply its ordinary saved instrument'));
      labeled('Mode', select([['physical', 'Physical causes'], ['pattern', 'Complementary pattern']], lane.mode, mode =>
        changeLane(mode === 'pattern' ? { mode, patternPurpose: 'Clocked support for physical events' } :
          { mode, patternPurpose: null, patterns: [] }), 'Lane playback mode'), nextFields);
      if (pattern) {
        labeled('Physical purpose', input(lane.patternPurpose || '', patternPurpose => changeLane({ patternPurpose }), { type: 'text' }), nextFields);
        labeled('Pattern length', input(pattern.length, length => changePattern({ length }), { min: 1, max: 64 }), nextFields);
        labeled('Playback rate', select([0.125, 0.25, 0.5, 1, 2, 4, 8].map(v => [v, v + '×']), pattern.rate, value => changePattern({ rate: Number(value) }), 'Lane playback rate'), nextFields);
      } else nextFields.append(node('p', 'This lane follows committed world causes. The Physical tab edits the live instrument mapping.', 'studio-hint'));
      labeled('Level', parameter(lane.gain, gain => changeLane({ gain }), { id: 'lane-gain', name: 'Level', quantity: 'lane-gain', unit: '×', min: 0, max: 2, step: 0.01, defaultValue: 1 }), nextFields);
      labeled('Game accent', parameter(lane.eventAccent, eventAccent => changeLane({ eventAccent }), { id: 'event-accent', name: 'Game accent', quantity: 'event-velocity-multiplier', unit: '×', min: 0, max: 2, step: 0.01, defaultValue: 1 }), nextFields);
      labeled('Pan', parameter(lane.pan, pan => changeLane({ pan }), { id: 'lane-pan', name: 'Pan', quantity: 'stereo-position', unit: 'pan units', min: -127, max: 127, step: 1, fineStep: 1, defaultValue: 0, detents: [0] }), nextFields);
      const events = node('fieldset', null, 'studio-event-mask'); events.append(node('legend', 'Game events'));
      for (const action of ['build', 'bash', 'mine', 'dig', 'fall', 'land', 'spawn']) labeled(action, input(lane.eventMask?.[action] !== false, enabled => changeLane({ eventMask: { ...lane.eventMask, [action]: enabled } }), { type: 'checkbox' }), events);
      nextFields.append(events);
      if (pattern) nextFields.append(button('Reset phrase to this sound', () => handlers.resetPattern?.()));
    } else if (state.tab === 'Physical') {
      nextFields.append(node('p', 'Physical instruments use committed world facts from all actors. Pitch and velocity belong to the physical engine; no preview note is started here.', 'studio-hint'));
      const take = handlers.causalTakeState?.();
      if (take) {
        const controls = node('fieldset', null, 'studio-physical-take');
        controls.append(node('legend', 'Causal take'));
        if (take.physicalRecoveryRequired) {
          controls.append(node('p', 'Physical source coverage was lost. Held voices remain disarmed until you explicitly discard unknown state.', 'studio-hint'));
          const rearm = button('Discard unknown held state and rearm', () => handlers.rearmPhysicalMusic?.());
          rearm.disabled = take.recording || take.starting || take.recovering; controls.append(rearm);
        }
        state.takeNameDraft ||= 'Untitled take'; state.takeMarkerDraft ||= 'Marker';
        labeled('Take name', input(state.takeNameDraft, takeName => {
          state.takeNameDraft = takeName.slice(0, 120); handlers.preferences?.();
        }, { type: 'text', max: 120 }), controls);
        if (!take.starting && !take.recording && !take.recovering && !take.ownedArm) {
          const tap = node('input'); tap.type = 'checkbox'; tap.checked = includeLiveMaster;
          labeled('Include live master', controlTree.bind(tap, { change: event => { includeLiveMaster = event.target.checked; } }), controls);
          controls.append(node('p', 'Enable browser audio first for stereo WAV. Live master includes shared output, excludes cue, microphones and external devices. Audio stays in memory until saved. Uncheck for physical only.', 'studio-hint'));
        }
        const toggle = button(take.starting ? 'Cancel arming' : take.recovering ? 'Retry saving take' : take.recording ? 'Stop causal take' : 'Record causal take', () =>
          take.starting ? handlers.cancelCausalTakeArm?.() : take.recording || take.recovering ? handlers.stopCausalTake?.() :
            handlers.startCausalTake?.({ takeName: state.takeNameDraft, captureMaster: includeLiveMaster }));
        toggle.dataset.takePhase = take.starting ? 'preparing' : take.recording ? take.active?.coverage?.sourceRange?.firstTick == null ? 'armed' : 'recording' : 'idle';
        toggle.disabled = take.stopping || !!take.ownedArm && !take.starting && !take.recording && !take.recovering;
        controls.append(toggle);
        if (!take.recording && !take.recovering && !take.starting && !take.ownedArm) {
          const owned = button('Record with held sound state', () => handlers.startCausalTake?.({ takeName: state.takeNameDraft, ownedAudio: true }), 'Capture supported owned sources and creative rack at one audio frame, retain the initial image in the take and continue without a new note onset');
          owned.disabled = !take.ownedCaptureAvailable; controls.append(owned);
          controls.append(node('p', 'Held sound capture requires internal playback, physical lanes, prepared owned instruments and no external output. Source-state restoration is implemented; PCM equivalence awaits qualification.', 'studio-hint'));
        }
        if (take.ownedArm) {
          const arm = take.ownedArm;
          controls.append(node('output', 'Owned sound: ' + arm.phase.replaceAll('-', ' ') + (arm.image ? ' · initial image prepared' : '') + (arm.failure ? ' · ' + arm.failure : ''), 'studio-physical-take-status'));
          if (arm.retained && !arm.busy) {
            const retry = button('Retry recording retained sound', () => handlers.retryOwnedCausalTake?.(state.takeNameDraft)); retry.disabled = !arm.canRetry || take.recovering;
            const restore = button('Resume held sound without recording', () => handlers.restoreOwnedCausalSound?.()); restore.disabled = !arm.canRetry || take.recovering;
            const discard = button('Discard retained sound state', () => handlers.discardOwnedCausalSound?.(), 'Permanently release this captured sound image and start fresh sound only after explicit Play'); discard.disabled = arm.retirementUnknown;
            controls.append(retry, restore, discard);
            if (!arm.canRetry && !arm.retirementUnknown) controls.append(node('p', 'The original world or transport hold changed. Discard the retained sound before continuing this world.', 'studio-hint'));
          }
        }
        if (take.recovering && !take.stopping) controls.append(button('Discard unsaved tail', () => handlers.discardCausalTail?.(),
          'Confirm permanent loss of unsaved records and preserve a partial take with its exact omitted range'));
        if (take.recording) {
          labeled('Marker', input(state.takeMarkerDraft, label => { state.takeMarkerDraft = label.slice(0, 120); }, { type: 'text' }), controls);
          controls.append(button('Mark latest tick', () => handlers.markCausalTake?.(state.takeMarkerDraft),
            'Annotate the last committed physical tick without creating a musical onset'));
        }
        updatingTake = take.recording || take.starting || take.stopping;
        const receipt = take.active || take.last;
        controls.append(node('p', recordingSummary(take), 'studio-physical-take-status studio-recording-range'));
        if (take.liveMaster || receipt?.master) controls.append(button('Review master WAV', () => handlers.openMasterCapture?.()));
        if ((take.selectedTakeId || take.last) && !take.recording) {
          const selectedId = take.selectedTakeId || take.last?.takeId;
          const inspectExport = button('Export selected take…', async () => {
            const verified = await handlers.inspectLastCausalTake?.();
            if (disposed || verified?.takeId !== selectedId || !verified.hash || verified.status === 'superseded') return;
            takeExport = { expected: { takeId: verified.takeId, revision: verified.revision, hash: verified.hash }, format: 'archive', acknowledged: false, program: 1 };
            renderInspector();
            fields.querySelector('.studio-take-export select')?.focus();
          });
          controls.append(inspectExport);
          const reviewed = take.inspection;
          if (takeExport && (!reviewed || reviewed.takeId !== takeExport.expected.takeId || reviewed.revision !== takeExport.expected.revision ||
              reviewed.hash !== takeExport.expected.hash)) takeExport = null;
          if (takeExport) {
            const desk = node('fieldset', null, 'studio-take-export'), plan = takeExport;
            desk.append(node('legend', 'Export selected take'));
            const range = reviewed.firstTick == null ? 'No captured physical ticks' : 'Ticks ' + reviewed.firstTick + '–' + reviewed.lastTick;
            desk.append(node('p', [reviewed.takeName, 'Revision ' + reviewed.revision, reviewed.status, range,
              reviewed.durableSequence + ' durable records', reviewed.gaps + ' gaps', 'SHA-256 ' + reviewed.hash].join(' · '), 'studio-hint'));
            const format = select([['archive', 'Performance archive'], ['wave', 'Rendered audio'], ['midi', 'MIDI exchange']], plan.format,
              value => { plan.format = value; plan.acknowledged = false; renderInspector(); }, 'Take export format');
            desk.append(format);
            const midi = plan.format === 'midi', archive = plan.format === 'archive';
            desk.append(node('p', archive ? 'Replayable journal, checkpoints and source identities. ' + reviewed.assets + ' asset references. Linked assets must be available separately.' :
              midi ? 'MIDI1 revoice uses the captured clock and up to 15 independent melodic channels. The chosen program replaces timbre. Expression resolution changes. A lowering report travels in the file. Original UMP intent is available separately from Project → MIDI2 Clip.' :
                'Create a new WAV from recorded intent. Choose the engine, exact frame range, tail, shared effects and dry stems in the render window. This does not include external device audio.', 'studio-hint'));
            if (midi) labeled('Revoice program', input(plan.program, value => { plan.program = value; }, { min: 1, max: 128, step: 1 }), desk);
            const needsConsent = midi || !reviewed.complete || reviewed.gaps > 0;
            const prepare = button(archive ? 'Prepare verified archive' : midi ? 'Prepare compatible MIDI1' : 'Choose WAV settings', () => {
              if (plan !== takeExport || needsConsent && !plan.acknowledged) return;
              const expected = plan.expected;
              return archive ? handlers.prepareCausalArchive?.({ expected }) : midi ?
                handlers.exportPhysicalTakeMidi?.({ expected, program: plan.program - 1 }) : handlers.openCausalAudioRender?.({ expected });
            });
            prepare.disabled = needsConsent && !plan.acknowledged || !archive && reviewed.firstTick == null;
            if (reviewed.gaps) {
              const gaps = node('details');
              gaps.append(node('summary', 'Review missing coverage'));
              for (const item of reviewed.gapSummary || []) gaps.append(node('p', item.kind + ' · ticks ' + item.firstTick + '–' + item.lastTick + ' · ' + item.reason));
              if (reviewed.gaps > 8) gaps.append(node('p', 'First 8 shown. The archive includes every recorded gap.'));
              desk.append(gaps);
            }
            if (needsConsent) labeled(midi ? 'Accept MIDI1 conversion and any listed gaps' : 'Accept partial coverage',
              input(plan.acknowledged, value => { plan.acknowledged = value; renderInspector(); }, { type: 'checkbox' }), desk);
            desk.append(prepare, button('Close take export', () => {
              takeExport = null; renderInspector();
              [...fields.querySelectorAll('button')].find(item => item.textContent === 'Export selected take…')?.focus();
            }));
            controls.append(desk);
          }
          controls.append(button('Inspect take', () => handlers.inspectLastCausalTake?.(), 'Verify the stored causal take and show its durable range'));
          controls.append(button('Prepare take archive', () => handlers.prepareCausalArchive?.(), 'Prepare a verified, replayable causal take file'));
          controls.append(button('Render sine WAV…', () => handlers.openCausalAudioRender?.(), 'Render immutable captured intent through a selected sine realization with explicit range, tail and dry stems'));
        }
        controls.append(button('Browse saved takes', () => handlers.browseCausalTakes?.('first'), 'List saved causal takes from project storage'));
        if (take.takePage) {
          const page = node('div', null, 'studio-causal-take-page');
          page.append(node('p', `Saved takes · page ${take.takePageNumber}`, 'studio-hint'));
          for (const item of take.takePage.items) {
            const choose = button(`${item.takeName} · ${item.state} · ${item.durableSequence} records`, () => handlers.selectCausalTake?.(item.takeId));
            choose.setAttribute('aria-pressed', String(take.selectedTakeId === item.takeId));
            page.append(choose);
          }
          if (!take.takePage.items.length) page.append(node('p', 'No saved takes on this page.', 'studio-hint'));
          if (take.hasPreviousTakePage) page.append(button('Previous takes', () => handlers.browseCausalTakes?.('previous')));
          if (take.takePage.nextCursor) page.append(button('More takes', () => handlers.browseCausalTakes?.('next')));
          controls.append(page);
        }
        if (take.inspection) controls.append(node('p', `${take.inspection.takeName} · revision ${take.inspection.revision} · ${take.inspection.status} · ticks ${take.inspection.firstTick ?? 'unknown'}–${take.inspection.lastTick ?? 'unknown'} · ${take.inspection.gaps} coverage gaps · opens paused`, 'studio-hint'));
        if (take.inspection?.operations) {
          const plan = take.inspection.operations, review = node('details', null, 'studio-history-review');
          const current = plan.mappingRevision === getProject().procgen.physicalGraph.revision;
          review.append(node('summary', 'Compare changes to this take'), node('p', 'Source ' + take.inspection.takeId + ' · revision ' + take.inspection.revision +
            ' · ticks ' + (take.inspection.firstTick ?? '?') + '–' + (take.inspection.lastTick ?? '?') + ' · build ' + plan.build + ' · runtime ' + plan.execution));
          for (const [label, inventory] of [['Opening', plan.opening], ['Closing', plan.closing]]) {
            review.append(node('p', label + ' · ' + (inventory ? inventory.voices + ' held voices' : 'voice inventory unknown')));
            for (const reference of inventory?.references || []) review.append(node('p', reference));
          }
          review.append(node('p', 'Sound-only revoice · intent coverage ' + plan.sound + '. Retains onset order and timing. Held voices require ancestry. MIDI crop pickups are derived only by explicit choice.'),
            node('p', current ? 'Causal reinterpretation · mapping revision ' + plan.mappingRevision + ' · ' + plan.interpretation +
              '. Uses captured facts to derive new musical events. ' + (plan.missing ? plan.missing + ' unmet requirements. ' : '') + plan.requirements.join(', ') :
              'Mapping changed. Inspect the take again before comparing its coverage.'),
            node('p', 'Physical resimulation · ' + (plan.checkpoint ? 'checkpoint indexed' : 'checkpoint unavailable') +
              '. Verify the source and assets in an isolated world before branching. New actions can change physics and music. No verified reconstruction is attached.'),
            node('p', 'A published branch restores terrain, actors, mapping and clock while paused. Current mix and hardware routes are separate. Recording, thru and live feedback stay disarmed.'));
          controls.append(review);
        }
        if (take.branchAvailable && !take.recording && !take.recovering && (take.selectedTakeId || take.last)) {
          const branch = take.workbench, branchControls = node('fieldset', null, 'studio-causal-branch'); branchControls.append(node('legend', 'Take comparison and branch'));
          if (!branch?.active) {
            const page = take.commandPage, drawer = node('fieldset', null, 'studio-command-history');
            const documentStatus = getDocumentStatus(), saveMarkers = noticeView.snapshot().entries
              .map(entry => entry.receipt).filter(receipt => receipt?.kind === 'save' && receipt.accepted?.storedRevision != null && receipt.captured).slice(-6);
            drawer.append(node('legend', 'Recorded changes'), button(page ? 'First history page' : 'Browse recorded changes', () => handlers.browseCommands?.()));
            if (saveMarkers.length) {
              const saves = node('details', null, 'studio-history-save-markers');
              saves.append(node('summary', 'Recent project saves'));
              for (const receipt of saveMarkers) {
                const accepted = receipt.accepted, captured = receipt.captured;
                const current = accepted.documentIdentity === String(getDocumentIdentity()) && accepted.documentId === documentStatus?.id;
                const label = !current ? 'Earlier document' : documentStatus.revision === accepted.storedRevision &&
                  documentStatus.editRevision === captured.editRevision ? 'Current saved revision' : 'Earlier revision';
                saves.append(node('p', label + ' · ' + accepted.documentId + ' · stored revision ' + accepted.storedRevision +
                  ' · captured edit ' + captured.editRevision + ' · tick ' + (captured.tick ?? 'unknown')));
              }
              drawer.append(saves);
            }
            if (page) {
              const parent = page.parent;
              drawer.append(node('p', page.takeName + ' · ' + page.takeId + ' · revision ' + page.revision + ' · ' + page.state +
                (parent ? ' · inherited from ' + parent.takeId + ' revision ' + parent.revision + ' through record ' + parent.throughSequence : ' · original'), 'studio-hint'));
              if (page.rows.length) {
                const selected = (historySelection?.takeId === page.takeId && historySelection.revision === page.revision &&
                  page.rows.find(row => row.id === historySelection.id)) || page.rows[0];
                const choice = select(page.rows.map(row => [row.id, (row.inherited ? 'Parent · ' : '') + '#' + row.sequence + ' · tick ' + row.tick + ' · ' + row.scope + ' · ' + row.detail.slice(0, 96)]),
                  selected.id, id => { historySelection = { takeId: page.takeId, revision: page.revision, id }; render(); }, 'Recorded command or marker');
                choice.size = Math.min(6, Math.max(2, page.rows.length));
                const inspect = button('Inspect selected change', () => handlers.seekCausalHistory?.({ historyRow: { takeId: page.takeId, revision: page.revision, id: selected.id }, throughSequence: selected.throughSequence }));
                inspect.disabled = !!branch?.busy || selected.throughSequence == null;
                drawer.append(choice, node('p', 'Generation ' + selected.generation + ' · tick ' + selected.tick + ' · ' + selected.scope + ' · ' + selected.detail, 'studio-command-detail'));
                if (selected.difference) drawer.append(node('p', selected.difference, 'studio-command-diff'));
                drawer.append(inspect);
              } else drawer.append(node('p', 'No commands or markers in this window.', 'studio-hint'));
              if (page.next) drawer.append(button('More recorded changes', () => handlers.browseCommands?.('next')));
              drawer.append(node('p', branch?.inspection ? 'HISTORY · ' + branch.inspection.takeId + ' · through record ' + branch.inspection.throughSequence +
                ' · tick ' + branch.inspection.tick + '. Branch from this boundary or return to LIVE. Hardware stays off.' :
                'LIVE · Inspection pauses playback and reconstructs a separate world. Queued requests may later fail. Only a published branch replaces physical state. Current mix and hardware routes remain separate.', 'studio-hint'));
              if (branch?.inspection && branch.inspection.takeId === page.takeId) {
                const fork = button('Branch from inspected boundary', () => handlers.prepareCausalBranch?.({ throughSequence: branch.inspection.throughSequence, takeName: page.takeName.slice(0, 110) + ' branch' }));
                fork.disabled = !!branch.busy; drawer.append(fork, node('p', 'Inspection is read-only. Create a branch to audition it or restore its terrain, actors, mapping and clock. The current mix and hardware routing stay separate.', 'studio-hint'));
              }
            }
            branchControls.append(drawer);
          }
          const boundary = input(state.branchSequenceDraft ?? '', value => { state.branchSequenceDraft = value; }, { type: 'number', min: 0, step: 1, nullable: true });
          boundary.disabled = branch?.busy || !!branch?.active; labeled('Through record (empty = durable end)', boundary, branchControls);
          const options = () => ({ throughSequence: state.branchSequenceDraft === '' || state.branchSequenceDraft == null ? null : Number(state.branchSequenceDraft),
            takeName: (state.takeNameDraft || 'Untitled take').slice(0, 110) + ' branch' });
          if (!branch?.active) {
            const seek = button('Seek paused physical history', () => handlers.seekCausalHistory?.({ ...options(), viewport: { firstLane: getProject().procgen.lanes.findIndex(lane => lane.id === state.laneId) < 0 ? 0 : getProject().procgen.lanes.findIndex(lane => lane.id === state.laneId) } })); seek.disabled = !!branch?.busy; branchControls.append(seek);
            if (branch?.inspection) { const closeHistory = button('Return from history', () => handlers.closeCausalHistory?.()); closeHistory.disabled = !!branch.busy; branchControls.append(closeHistory); }
            if (!branch?.inspection) {
              const loopOptions = node('fieldset'); loopOptions.append(node('legend', 'Physical loop · reference tone on Prelisten'));
              const draft = state.loopDraft ||= { mode: 'eventTape', heldVoicePolicy: 'release', firstTick: '', lastTick: '', iterations: 4 };
              const mode = select([['eventTape', 'Recorded events'], ['resimulate', 'Resimulate each pass before cue'], ['reverse', 'Transformed · reverse events']], draft.mode, value => { draft.mode = value; }, 'Physical loop mode');
              const held = select([['release', 'Release at wrap'], ['carry', 'Carry sustained gates'], ['retrigger', 'Retrigger at wrap']], draft.heldVoicePolicy, value => { draft.heldVoicePolicy = value; }, 'Held notes at loop wrap');
              loopOptions.append(mode, held);
              for (const [key, label] of [['firstTick', 'First physical tick'], ['lastTick', 'Last physical tick'], ['iterations', 'Iterations']]) {
                const field = input(draft[key], value => { draft[key] = value; }, { type: 'number', nullable: key !== 'iterations', min: key === 'iterations' ? 1 : 0, step: 1 });
                labeled(label, field, loopOptions);
              }
              const tick = value => value === '' || value == null ? null : Number(value);
              loopOptions.append(node('p', 'Pause first. Empty ticks use the full take. Short release tails, up to 100 iterations. The live world stays paused. Recorded events never trigger new interventions. Regenerate layers in a physical branch.', 'studio-hint'),
                button('Play physical loop', () => handlers.playCausalLoop?.({ firstTick: tick(draft.firstTick), lastTick: tick(draft.lastTick),
                  iterations: Number(draft.iterations), heldVoicePolicy: draft.heldVoicePolicy, mode: draft.mode === 'reverse' ? 'eventTape' : draft.mode, reverse: draft.mode === 'reverse' })));
              loopOptions.disabled = !!branch?.busy; branchControls.append(loopOptions);
            }
            const compare = button('Compare in isolated world', () => handlers.compareCausalTake?.(options())); compare.disabled = !!branch?.busy;
            const prepare = button('Prepare physical branch', () => handlers.prepareCausalBranch?.(options())); prepare.disabled = !!branch?.busy; branchControls.append(compare, prepare);
          } else {
            const step = button('Step branch 32 ticks', () => handlers.advanceCausalBranch?.({ ticks: 32 })); step.disabled = !branch.canStep;
            const auditionBranch = button('Audition branch on Prelisten', () => handlers.playCausalLoop?.({ mode: 'eventTape', iterations: 1, heldVoicePolicy: 'release' }),
              'Play the durable parent prefix and the branch through its current paused tick with a private reference tone');
            auditionBranch.disabled = !branch.canStep || !branch.active.completedBatches; branchControls.append(auditionBranch);
            const finish = button('Save and close branch', () => handlers.finishCausalBranch?.()); finish.disabled = !!branch.busy;
            const publish = button('Use branch as live world · paused', () => handlers.publishCausalBranch?.(), 'Adopt this physical checkpoint with undo history; audio resumes semantically only after explicit Play'); publish.disabled = !branch.canStep || !take.canPublishBranch; branchControls.append(step, finish, publish);
            if (branch.canStep && !take.canPublishBranch) branchControls.append(node('p',
              take.publication?.takeId === branch.active.takeId ? 'Already applied. Save this branch before reviewing another change.' :
                'The live project changed. Save the branch and review it again before applying.', 'studio-hint'));
            const feedback = button(branch.active.inspection?.physicalLayers ? 'Disarm branch feedback' : 'Regenerate physical feedback', () => branch.active.inspection?.physicalLayers ? handlers.disarmCausalBranchFeedback?.() : handlers.armCausalBranchFeedback?.()); feedback.disabled = !branch.canStep; branchControls.append(feedback);
            if (branch.active.playbackAdmission) {
              const interpretation = button(branch.active.interpretationPlaying ? 'Pause branch interpretation' : 'Enable branch interpretation', () => handlers.setCausalBranchPlayback?.(!branch.active.interpretationPlaying));
              interpretation.disabled = !branch.canStep; branchControls.append(interpretation);
            }
            if (branch.phase === 'recovery-required') branchControls.append(button('Discard unsaved branch tail', () => handlers.finishCausalBranch?.({ discard: true })));
          }
          if (branch?.inspection || branch?.active) {
            const viewport = handlers.causalHistoryProjection?.()?.viewport;
            const firstLane = input(state.historyLaneDraft ?? viewport?.firstLane ?? 0, value => { state.historyLaneDraft = value; }, { type: 'number', min: 0, step: 1 }); labeled('History lane index', firstLane, branchControls);
            const origin = input(state.historyOriginDraft ?? viewport?.x ?? 0, value => { state.historyOriginDraft = value; }, { type: 'number', min: 0, step: 1 }); labeled('History viewport x', origin, branchControls);
            const refreshViewport = button('Show history viewport', () => handlers.projectCausalHistory?.({ firstLane: Number(state.historyLaneDraft ?? viewport?.firstLane ?? 0), x: Number(state.historyOriginDraft ?? viewport?.x ?? 0) })); refreshViewport.disabled = !!branch.busy; branchControls.append(refreshViewport);
            if (!physicalHistoryView && !physicalHistoryViewError) { try { physicalHistoryView = createCausalPhysicalHistoryView({ document, resourceBudget }); } catch (error) { physicalHistoryViewError = error.message; } }
            if (physicalHistoryView) { physicalHistoryView.render(handlers.causalHistoryProjection?.()); branchControls.append(physicalHistoryView.element); }
            if (physicalHistoryViewError) branchControls.append(node('p', physicalHistoryViewError, 'studio-hint'));
          }
          if (take.publication) branchControls.append(node('p', 'Live world from branch ' + take.publication.takeId + ' at tick ' + take.publication.tick + '. Physical ancestry retained; output uses a fresh execution and semantic audio resume.', 'studio-hint'));
          branchControls.append(node('p', 'Branch adoption restores the physical world, mapping and timeline. Current patch, macro and lane mix choices remain; output stays disarmed and audio resumes semantically.', 'studio-hint'));
          if (branch?.busy) branchControls.append(button(branch.phase.startsWith('loop-') ? 'Stop physical loop' : 'Cancel comparison / step', () => handlers.cancelCausalWorkbench?.()));
          if (branch?.loop) {
            const info = branch.loop;
            branchControls.append(node('p', [info.takeId, info.direction, info.mode, 'ticks ' + info.firstTick + '–' + info.lastTick,
              'iteration ' + (info.iteration ?? info.completedIterations) + '/' + info.iterations, info.heldVoicePolicy, 'short cue tails', 'layers off · recorded commands only',
              branch.phase === 'loop-preparing' ? 'Checking each pass before cue' : info.active ? 'Prelisten active' : 'Prelisten ended', 'live world paused'].join(' · '), 'studio-hint'));
          } else branchControls.append(node('p', branch?.active ? `${branch.active.takeId} · ${branch.phase} · tick ${branch.active.tick} · ${branch.active.completedBatches} new physical batches · output off` :
            `${branch?.phase || 'idle'} · isolated current-runtime comparison · current project unchanged · output off`, 'studio-hint'));
          if (branch?.receipt?.firstDivergence) branchControls.append(node('p', 'First recorded divergence: ' + JSON.stringify(branch.receipt.firstDivergence).slice(0, 1024), 'studio-hint'));
          if (branch?.receipt) branchControls.append(node('p', describeCausalReperformance(branch.receipt), 'studio-causal-compatibility'));
          controls.append(branchControls);
        }
        if (take.selectedTakeId || take.last) {
          if (take.scoreRetirement) controls.append(node('p', 'Score view resource retirement is unresolved. The stored take is unchanged.', 'studio-hint'));
          state.scoreTimeDomain ||= 'physical-source-time';
          labeled('Score axis', select([['physical-source-time', 'Source time'], ['causal-order', 'Causal order'], ['musical-score-time', 'Musical score time']],
            state.scoreTimeDomain, timeDomain => { state.scoreTimeDomain = timeDomain; handlers.preferences?.(); handlers.readPhysicalScore?.({ timeDomain }); }, 'Physical score time axis'), controls);
          controls.append(button('Read causal score', () => handlers.readPhysicalScore?.({ timeDomain: state.scoreTimeDomain }),
            'Inspect a bounded window of recorded physical facts without playing hardware'));
        }
        if (take.physicalScore) {
          const score = take.physicalScore, scoreList = node('div', null, 'studio-physical-score');
          if (score.axis) { const axis = formatAxisDescriptor(score.axis), ruler = node('p', axis.compact, 'studio-axis-ruler'); ruler.dataset.axisDomain = score.axis.domain; ruler.tabIndex = 0; ruler.title = axis.details; ruler.setAttribute('aria-label', axis.details); scoreList.append(ruler); }
          scoreList.append(node('p', `${score.counts.glyphs} source glyphs · ${score.counts.physicalBatches} captured batches · ${score.unknownRegions.length} uncertain regions · inspection paused`, 'studio-hint'));
          if (take.scoreInterpretation) {
            const sound = take.scoreInterpretation;
            scoreList.append(node('p', 'Prepared revoice · ' + sound.patchId + ' · ' + sound.engineId + ' · ' + sound.first + '–' + sound.last +
              ' s · original source times and output evidence retained', 'studio-score-sound'));
          }
          const coordinatePreview = node('output', 'Choose a recorded cause to compare its captured coordinates.', 'studio-axis-conversion'); coordinatePreview.setAttribute('role', 'status'); coordinatePreview.setAttribute('aria-live', 'polite'); coordinatePreview.setAttribute('aria-label', 'Recorded coordinate correspondence'); scoreList.append(coordinatePreview);
          const showCoordinates = glyph => { const sample = describeCapturedCoordinateSample(glyph); coordinatePreview.textContent = sample.text; coordinatePreview.dataset.sourceEventId = sample.sourceEventId || ''; coordinatePreview.dataset.conversionMethod = sample.method; };
          const focusedCause = scoreAxisSelection?.documentIdentity === getDocumentIdentity() && scoreAxisSelection.takeId === score.takeId &&
            scoreAxisSelection.revision === score.takeRevision ? score.glyphs.find(value => value.glyphId === scoreAxisSelection.eventId) : null;
          if (focusedCause) showCoordinates(focusedCause);
          if (score.axis && document.createElementNS) {
            scoreList.append(createScoreRibbon(document, score, focusedCause?.glyphId));
          }
          for (const glyph of score.glyphs) {
            const axis = glyph.axis.status === 'known' ? `${glyph.axis.value} ${glyph.axis.unit}${glyph.axis.epoch ? ' · epoch ' + glyph.axis.epoch : ''}` : `${glyph.axis.unit} unavailable`;
            const outcomes = glyph.intents.flatMap(intent => intent.sinkEvidence);
            const evidence = outcomes.length ? outcomes.slice(0, 4).map(outcome => [outcome.sinkId, outcome.stage, outcome.status, outcome.reason].filter(Boolean).join(' ')).join(', ') +
              (outcomes.length > 4 ? ' · ' + (outcomes.length - 4) + ' more' : '') : glyph.intents.length ? 'output unknown' :
              glyph.interpretationCoverage === 'captured-companion' ? 'no mapped intent' : 'mapping unknown';
            const row = button(`Tick ${glyph.source.tick} · ${glyph.factKind} · actor ${glyph.actorId ?? 'world'} · ${axis} · ${glyph.intents.length} intents · ${evidence}`,
              () => { scoreAxisSelection = { documentIdentity: getDocumentIdentity(), takeId: score.takeId, revision: score.takeRevision, eventId: glyph.glyphId }; showCoordinates(glyph); return handlers.inspectPhysicalScoreCause?.({ sourceSequence: glyph.source.sequence, eventId: glyph.glyphId }); },
              'Inspect the exact recorded causal parent of this source fact');
            row.dataset.eventId = glyph.glyphId;
            row.dataset.controlKey = 'recorded-event:' + score.takeId + ':' + score.takeRevision + ':' + glyph.glyphId;
            row.setAttribute('aria-pressed', String(focusedCause === glyph));
            scoreList.append(row);
          }
          if (focusedCause) {
            const details = node('div', null, 'studio-score-links');
            const strand = score.actorStrands.find(item => item.strandId === focusedCause.strandId);
            if (strand) details.append(node('p', 'Frozen strand · ' + strand.laneHistory.map(item => item.laneId == null ? 'world' : 'lane ' + (item.laneId + 1)).join(' → ') +
              ' · ' + (strand.voiceIds.slice(0, 8).join(', ') || 'no recorded voices') + (strand.voiceIds.length > 8 ? ' and ' + (strand.voiceIds.length - 8) + ' more' : ''), 'studio-hint'));
            const related = score.glyphs.filter(other => focusedCause.source.parentCauseIds.includes(other.glyphId) || other.source.parentCauseIds.includes(focusedCause.glyphId));
            for (const other of related.slice(0, 12)) {
              const relation = focusedCause.source.parentCauseIds.includes(other.glyphId) ? 'Parent' : 'Child';
              details.append(button(relation + ' · ' + other.glyphId, () => {
                const target = [...fields.querySelectorAll('.studio-physical-score button[data-event-id]')].find(row => row.dataset.eventId === other.glyphId);
                target?.focus(); target?.click();
              }));
            }
            details.append(node('p', 'Showing ' + Math.min(12, related.length) + ' of ' + related.length + ' linked events on this page.', 'studio-hint'));
            scoreList.append(details);
          }
          if (score.continuation) scoreList.append(button('More source glyphs', () => handlers.readPhysicalScore?.({ timeDomain: state.scoreTimeDomain, more: true })));
          if (take.physicalScoreParent) scoreList.append(node('p', `${take.physicalScoreParent.eventId} · parents ${take.physicalScoreParent.parentCauseIds.join(', ') || 'none recorded'} · command ${take.physicalScoreParent.commandId || 'none recorded'}`, 'studio-hint'));
          const recorded = take.physicalScoreParent?.recordedActor;
          if (recorded) scoreList.append(node('p', 'Frozen actor #' + recorded.actorId + ' · tick ' + recorded.tick + ' · lane ' +
            (recorded.laneId + 1) + ' · world (' + recorded.x + ', ' + recorded.y + ')', 'studio-hint'));
          const range = score.sourceCoverage?.sourceRange, start = score.requestedCoverage.firstTick;
          if (range) {
            const jump = tick => handlers.readPhysicalScore?.({ timeDomain: score.timeDomain, firstTick: tick });
            const span = take.scoreWindowTicks ?? 64;
            const previous = button('Previous ' + span + ' ticks', () => jump(Math.max(range.firstTick, start - span)));
            const next = button('Next ' + span + ' ticks', () => jump(score.requestedCoverage.lastTick + 1));
            previous.disabled = start <= range.firstTick; next.disabled = score.requestedCoverage.lastTick >= range.lastTick;
            const navigation = node('div', null, 'studio-score-navigation');
            navigation.append(previous, next);
            const filter = options => handlers.readPhysicalScore?.({ timeDomain: score.timeDomain, firstTick: start, ...options });
            labeled('Ticks per score window', select([8, 16, 32, 64], span, value => filter({ windowTicks: Number(value) }), 'Ticks per score window'), navigation);
            labeled('Score actor ID', input(take.scoreActor ?? '', actorId => filter({ actorId }), { min: 0, step: 1, nullable: true, placeholder: 'All actors' }), navigation);
            labeled('Start score at tick', input(start, jump, { min: range.firstTick, max: range.lastTick, step: 1 }), navigation);
            scoreList.append(navigation);
          }
          controls.append(scoreList);
        }
        nextFields.append(controls);
      }
      const simulation = handlers.simulationWorkbenchState?.();
      if (simulation) {
        const worker = node('fieldset', null, 'studio-worker-simulation'); worker.append(node('legend', 'Isolated worker simulation'));
        worker.append(node('p', 'Prepare the current physical world in a worker while the live world stays paused. The default candidate has output and recording off. The explicitly selected reference sine owns browser audio; native output requires its separate reviewed setup below.', 'studio-hint'));
        const native = handlers.nativeSimulationState?.();
        if (native) {
          const setup = node('fieldset', null, 'studio-worker-native-output'); setup.append(node('legend', 'Independent native worker output'));
          setup.append(node('p', 'Pair a separate native client and explicitly grant its output. Start from an empty held-voice boundary with physical lanes and dedicated MIDI addresses. Device profiles, saved device state and shared bodies require separate bindings. Pause parks a checkpoint and closes this native generation.', 'studio-hint'));
          const nativeBusy = native.busy || native.inUse || simulation.busy;
          const address = input(nativeAddressDraft, value => { nativeAddressDraft = value; }, { type: 'url' }); address.disabled = nativeBusy; labeled('Independent companion address', address, setup);
          const pairing = input(nativePairingDraft, value => { nativePairingDraft = value.slice(0, 128); }, { type: 'password' }); pairing.autocomplete = 'off'; pairing.maxLength = 128; pairing.spellcheck = false; pairing.disabled = nativeBusy; labeled('Fresh local pairing code', pairing, setup);
          const connect = button('Pair native worker client', () => { const pairingCode = nativePairingDraft; nativePairingDraft = ''; pairing.value = ''; return handlers.connectNativeSimulation?.({ url: nativeAddressDraft, pairingCode }); }); connect.disabled = nativeBusy; setup.append(connect);
          const capabilities = native.realm?.capabilities, apis = Array.isArray(capabilities?.compiledApis) ? capabilities.compiledApis.slice(0, 64) : [];
          if (apis.length) { nativeApiDraft ||= String(capabilities.selectedApi ?? apis[0].id); const backend = select(apis.map(api => [String(api.id), api.name]), nativeApiDraft, value => { nativeApiDraft = value; }, 'Independent native backend'); backend.disabled = nativeBusy; labeled('Native backend', backend, setup);
            const choose = button('Select independent backend', () => handlers.selectNativeSimulationBackend?.(Number(nativeApiDraft))); choose.disabled = nativeBusy; setup.append(choose); }
          const enumerate = button('Read native worker endpoints', () => handlers.enumerateNativeSimulation?.()); enumerate.disabled = nativeBusy || !native.realm?.connectionEpoch; setup.append(enumerate);
          const inventory = native.realm?.inventory, endpoints = Array.isArray(inventory?.endpoints) ? inventory.endpoints.filter(row => row.direction === 'output').slice(0, 1024) : [];
          if (endpoints.length) {
            if (!endpoints.some(row => row.endpointToken === nativeEndpointDraft)) nativeEndpointDraft = endpoints[0].endpointToken;
            const endpoint = select(endpoints.map(row => [row.endpointToken, (row.name || row.endpointToken) + (inspectNativeEndpointTransport(row).kind === 'os-managed-network-midi2' ? ' · Network MIDI 2 (OS)' : '')]), nativeEndpointDraft, value => { nativeEndpointDraft = Number(value); nativeNetworkReviewed = false; renderInspector(); }, 'Reviewed native output'); endpoint.disabled = nativeBusy; labeled('Native output endpoint', endpoint, setup);
            const groups = input(nativeGroupMaskDraft, value => { nativeGroupMaskDraft = Number(value); nativeNetworkReviewed = false; renderInspector(); }, { min: 1, max: 65535, step: 1 }); groups.disabled = nativeBusy; labeled('Output group mask · bits 0–15', groups, setup);
            const selectedEndpoint = endpoints.find(row => row.endpointToken === Number(nativeEndpointDraft)), network = inspectNativeEndpointTransport(selectedEndpoint).kind === 'os-managed-network-midi2',
              reviewKey = String(native.realm?.connectionEpoch) + ':' + inventory.inventoryEpoch + ':' + nativeEndpointDraft;
            const description = nativePortDescription(inspectNativeEndpointTransport(selectedEndpoint));
            if (description) setup.append(node('p', description, 'studio-hint'));
            if (nativeNetworkReviewKey !== reviewKey) { nativeNetworkReviewKey = reviewKey; nativeNetworkReviewed = false; }
            if (network) {
              const review = input(nativeNetworkReviewed, value => { nativeNetworkReviewed = value; renderInspector(); }, { type: 'checkbox' }); review.disabled = nativeBusy;
              labeled('Use this reviewed OS-managed network session without app-verified authentication or encryption', review, setup);
              setup.append(node('p', 'Network MIDI 2 · NET2UDP. Approve/configure the peer in Windows Network MIDI Setup. Peer address, invitation state, authentication, encryption, loss and network RTT are unavailable through this pinned endpoint API. App grant closure leaves the OS-managed session configuration in place.', 'studio-hint'));
            }
            const grant = button('Grant selected worker output', () => handlers.openNativeSimulationOutput?.({ inventoryEpoch: inventory.inventoryEpoch, endpointToken: nativeEndpointDraft, groupMask: nativeGroupMaskDraft, networkConsent: nativeNetworkReviewed ? OS_NETWORK_MIDI2_CONSENT : null })); grant.disabled = nativeBusy || network && !nativeNetworkReviewed; setup.append(grant);
          }
          const grants = native.realm?.grants?.filter(row => row.direction === 'output') || [];
          if (grants.length) {
            if (!grants.some(row => String(row.grant) === nativeGrantDraft)) nativeGrantDraft = String(grants[0].grant);
            const grant = select(grants.map(row => [String(row.grant), row.name + ' · group mask ' + row.groupMask]), nativeGrantDraft, value => { nativeGrantDraft = value; renderInspector(); }, 'Owned native worker grant'); grant.disabled = nativeBusy; labeled('Owned output grant', grant, setup);
            const protocol = select([['midi2', 'MIDI2 · explicit native protocol'], ['midi1', 'MIDI1 · declared translation and expression limits']], nativeProtocolDraft, value => { nativeProtocolDraft = value; renderInspector(); }, 'Worker output protocol'); protocol.disabled = nativeBusy; labeled('Native wire protocol', protocol, setup);
            const activeTransport = grants.find(row => String(row.grant) === nativeGrantDraft)?.transport;
            if (nativePortDescription(activeTransport)) setup.append(node('p', 'Granted output · ' + nativePortDescription(activeTransport), 'studio-hint'));
            const assign = button('Assign unassigned physical lanes · dedicated addresses', () => handlers.assignNativeSimulationLanes?.({ grant: Number(nativeGrantDraft), protocol: nativeProtocolDraft })); assign.disabled = nativeBusy || nativeProtocolDraft === 'midi2' && nativeMidi1Only(activeTransport); setup.append(assign);
          }
          const closeNative = button('Close independent native client', () => handlers.closeNativeSimulationOutput?.()); closeNative.disabled = nativeBusy || !native.realm; setup.append(closeNative);
          setup.append(node('p', native.phase + ' · ' + (native.realm?.assignments?.length || 0) + '/' + (native.requiredLanes || 0) + ' current lane routes · ' + (native.realm?.batches || 0) + ' complete packets admitted. Device submission is separate from receiver or acoustic evidence.', 'studio-hint'));
          if (native.failure || native.realm?.failure) setup.append(node('p', native.failure || native.realm.failure, 'studio-hint'));

          if (native.realm?.assignments?.length && !native.sourceCurrent && !native.inUse) setup.append(node('p', 'Review the current project and confirm its dedicated assignments before preparing the native worker source.', 'studio-hint'));
          worker.append(setup);
        }
        if (!simulation.active && !simulation.checkpointHeld && native?.initialHeldVoices > 0) { const clear = button('Clear held semantic voices for fresh worker output', () => handlers.prepareNativeWorkerBoundary?.()); clear.disabled = simulation.busy || native.mainPlaying; worker.append(clear); }
        if (simulation.checkpointHeld) {
          const receipt = simulation.checkpointReceipt, adopt = button('Use worker checkpoint as live world · paused', () => handlers.publishWorkerContinuation?.()), discard = button('Discard retained worker checkpoint', () => handlers.closeSimulationWorkbench?.());
          adopt.disabled = simulation.busy; discard.disabled = simulation.busy; worker.append(adopt, discard);
          worker.append(node('p', 'Retained in memory at tick ' + (receipt?.tick ?? 'unknown') + '. The worker producer has retired. Adoption restores world, physical mapping and timeline; current patch, macro and lane mix choices remain. Output stays disarmed and audio resumes semantically. Keep the source project unchanged while reviewing.', 'studio-hint'));
        } else if (!simulation.active) {
          const prepare = button('Prepare worker world · paused', () => handlers.startSimulationWorkbench?.()); prepare.disabled = simulation.busy || take?.recording || take?.starting || take?.recovering; worker.append(prepare);
          const owned = button('Prepare worker performance · owned reference sine', () => handlers.startSimulationWorkbench?.({ ownedAudio: true })); owned.disabled = prepare.disabled || native?.mainPlaying || native?.initialHeldVoices > 0; worker.append(owned, node('p', 'Reference sine · eight independent voices · precise pitch, pressure, pan and lane mix. This explicitly different sound has no selected patch macros, samples or creative rack. Run starts output; Pause parks its checkpoint and closes its private context.', 'studio-hint'));
          if (native?.ready) { const direct = button('Prepare worker performance · native output', () => handlers.startSimulationWorkbench?.({ nativeOutput: true })); direct.disabled = prepare.disabled; worker.append(direct); }
        } else {
          const step = button(simulation.output === 'off' ? 'Step worker 32 ticks' : 'Step · output-off mode only', () => handlers.advanceSimulationWorkbench?.()), run = button(simulation.output === 'off' ? 'Run worker · output off' : simulation.output === 'independent-owned-audio-worker' ? 'Run independent owned reference sine' : 'Run independent native output', () => handlers.resumeSimulationWorkbench?.()), pause = button(simulation.output === 'off' ? 'Pause worker and inspect' : 'Park output · paused checkpoint', () => handlers.pauseSimulationWorkbench?.()), close = button('Close worker · return to paused live world', () => handlers.closeSimulationWorkbench?.());
          step.disabled = simulation.busy || !!simulation.failure || !simulation.worker?.paused || simulation.output !== 'off'; run.disabled = simulation.busy || !!simulation.failure || !simulation.worker?.paused; pause.disabled = simulation.busy || !!simulation.failure || simulation.worker?.paused; close.disabled = simulation.busy; worker.append(step, run, pause, close);
          const detach = button('Park worker and retain checkpoint', () => handlers.detachSimulationCheckpoint?.()); detach.disabled = simulation.busy || !!simulation.failure || !simulation.worker?.paused; worker.append(detach);
          const retainRecovery = button(simulation.output === 'off' ? 'Retain current worker recovery point' : 'Park output with checkpoint', () => handlers.retainSimulationRecovery?.()); retainRecovery.disabled = simulation.busy || !!simulation.failure; worker.append(retainRecovery);
          const automatic = input(simulation.automaticRecovery, value => handlers.setSimulationRecovery?.(value), { type: 'checkbox' }); automatic.disabled = simulation.busy || !!simulation.failure || simulation.output !== 'off'; labeled('Retain recovery every 256 completed ticks · briefly pauses worker', automatic, worker);
          if (simulation.recovery) {
            const recover = button('Recover retained checkpoint · paused', () => handlers.recoverSimulationCheckpoint?.()); recover.disabled = simulation.busy; worker.append(recover);
            worker.append(node('p', 'Independent in-memory recovery point: tick ' + simulation.recovery.tick + ' · ' + simulation.recovery.physicsHash.slice(0, 16) + '. Later uncaptured progress is not recovered. The broken/current worker generation retires before this point can be adopted.', 'studio-hint'));
          }
          if (simulation.recoveryNotice) worker.append(node('p', simulation.recoveryNotice, 'studio-hint'));
          if (!simulationPreview && !simulationPreviewError) { try { simulationPreview = createCausalPhysicalHistoryView({ document, resourceBudget, label: 'Worker collision overview' }); } catch (error) { simulationPreviewError = error.message; } }
          if (simulationPreview) { const frame = handlers.simulationWorkbenchProjection?.(); try { if (frame) simulationPreview.render(frame); else if (!simulation.liveViewport?.active) simulationPreview.render(null); } finally { handlers.releaseSimulationVisualFrame?.(); } worker.append(simulationPreview.element); }
          if (simulationPreviewError) worker.append(node('p', simulationPreviewError, 'studio-hint'));
          if (simulation.liveViewport?.failure) worker.append(node('p', 'Live viewport: ' + simulation.liveViewport.failure + '. Physical/audio delivery has its separate owner.', 'studio-hint'));
        }
        const directAudio = simulation.output === 'independent-owned-audio-worker' ? simulation.outputState?.worker : null;
        if (directAudio?.source) worker.append(node('p', directAudio.source.renderedCommands + ' render-applied controls · ' + directAudio.source.activeVoices + '/8 source voices · peak ' + directAudio.source.peakPending + '/512 outstanding commands · no UI event relay. These are digital kernel receipts.', 'studio-hint'));
        worker.append(node('p', simulation.phase + ' · tick ' + (simulation.worker?.tick ?? '—') + ' · ' + (simulation.output === 'off' ? simulation.counts?.batches ?? 0 : directAudio?.consumer?.batches ?? native?.realm?.batches ?? 0) + ' complete batches admitted · ' + (simulation.output === 'off' ? simulation.counts?.intents ?? 0 : directAudio?.consumer?.submittedIntents ?? native?.realm?.submittedIntents ?? 0) + ' intents · ' + simulation.output, 'studio-hint'));
        const workerOrigin = handlers.workerContinuationOrigin?.(); if (workerOrigin) worker.append(node('p', 'Current world continues worker ' + workerOrigin.ownerId + ' from tick ' + workerOrigin.tick + ' with preserved physical checkpoint hashes.', 'studio-hint'));
        if (simulation.failure) worker.append(node('p', simulation.failure.message, 'studio-hint'));
        if (simulation.failure && simulation.active) worker.append(node('p', simulation.recovery ? 'Recover the retained completed checkpoint, or close this failed candidate to return to the original paused source world.' : 'Close this failed candidate to return to the retained paused source world. No later completed recovery point was captured.', 'studio-hint'));
        if (simulation.busy) worker.append(button('Cancel worker preparation', () => handlers.cancelSimulationWorkbench?.()));
        nextFields.append(worker);
      }
      const graph = getProject().procgen.physicalGraph;
      const search = node('input'); search.type = 'search'; search.placeholder = 'Find a physical instrument';
      search.value = state.physicalSearch || ''; search.setAttribute('aria-label', 'Find physical instrument');
      const list = node('div', null, 'studio-physical-list');
      const sourceChoices = [
        ['TerrainWorkCommitted', 'Terrain · committed work'], ['ContactResolved', 'Contact · resolved impact'],
        ['ContactSpanBegan', 'Contact · span began'], ['MotionCommitted', 'Actor · gate crossing'],
        ['ActionEntered', 'Actor · action entered']
      ];
      const sourcePatch = (instrument, sourceKind) => ({ sourceKind, action: sourceKind === 'ActionEntered' ? instrument.action || 'build' : null,
        operationKind: sourceKind === 'TerrainWorkCommitted' ? instrument.operationKind : null,
        causeKind: ['ContactResolved', 'ContactSpanBegan'].includes(sourceKind) ? instrument.causeKind : null,
        gateX: sourceKind === 'MotionCommitted' ? instrument.gateX ?? 40 : null,
        articulation: sourceKind === 'MotionCommitted' ? instrument.articulation : null, contactTravel: sourceKind === 'ContactSpanBegan' ? instrument.contactTravel : null });
      const renderPhysicalList = () => {
        const needle = (state.physicalSearch || '').trim().toLowerCase();
        const matching = graph.instruments.filter(instrument => `${instrument.id} ${instrument.sourceKind} ${instrument.role}`.toLowerCase().includes(needle));
        const visible = matching.slice(0, 40);
        list.replaceChildren(node('p', `Showing ${visible.length} of ${matching.length} matching instruments${matching.length > visible.length ? ' · refine the search' : ''}.`, 'studio-hint'));
        for (const instrument of visible) {
          const group = node('fieldset', null, 'studio-physical-instrument');
          group.dataset.controlKey = 'instrument:' + instrument.id; group.dataset.mappingId = instrument.id; group.append(node('legend', instrument.id));
          labeled('Source · all actors', select(sourceChoices, instrument.sourceKind,
            sourceKind => changePhysicalInstrument(instrument.id, sourcePatch(instrument, sourceKind)), 'Physical source'), group);
          if (instrument.sourceKind === 'TerrainWorkCommitted') labeled('Work kind', input(instrument.operationKind || '',
            operationKind => changePhysicalInstrument(instrument.id, { operationKind: operationKind.trim() || null }),
            { type: 'text' }), group);
          if (['ContactResolved', 'ContactSpanBegan'].includes(instrument.sourceKind)) labeled('Contact cause', input(instrument.causeKind || '',
            causeKind => changePhysicalInstrument(instrument.id, { causeKind: causeKind.trim() || null }), { type: 'text' }), group);
          if (instrument.sourceKind === 'ActionEntered') labeled('Action kind', input(instrument.action || 'build',
            action => changePhysicalInstrument(instrument.id, { action: action.trim() || 'build' }), { type: 'text' }), group);
          if (instrument.sourceKind === 'MotionCommitted') {
            labeled('Crossing x / world px', input(instrument.gateX, gateX => changePhysicalInstrument(instrument.id, { gateX }),
              { min: -1000000000, max: 1000000000, step: 1 }), group);
            labeled('Crossing direction', select(['either', 'positive', 'negative'], instrument.crossingDirection,
              crossingDirection => changePhysicalInstrument(instrument.id, { crossingDirection }), 'Crossing direction'), group);
          }
          labeled('Enabled', input(!instrument.mute, enabled => changePhysicalInstrument(instrument.id, { mute: !enabled }), { type: 'checkbox' }), group);
          labeled('Solo', input(instrument.solo, solo => changePhysicalInstrument(instrument.id, { solo }), { type: 'checkbox' }), group);
          labeled('Chance / %', input(Math.round(instrument.probability01 * 100), chance => changePhysicalInstrument(instrument.id,
            { probability01: chance / 100 }), { min: 0, max: 100, step: 1 }), group);
          labeled('Pitch / cents', input(instrument.pitchCents, pitchCents => changePhysicalInstrument(instrument.id, { pitchCents }),
            { min: -24000, max: 24000, step: 0.01 }), group);
          labeled('Velocity / %', input(Math.round(instrument.velocity01 * 100), velocity => changePhysicalInstrument(instrument.id,
            { velocity01: velocity / 100 }), { min: 0, max: 100, step: 1 }), group);
          labeled('Sample gesture', input(instrument.sampleGesture || '', value => changePhysicalInstrument(instrument.id, { sampleGesture: value.trim() || null }),
            { type: 'text' }), group);
          labeled('Sample kit', input(instrument.sampleKitId || '', value => changePhysicalInstrument(instrument.id, { sampleKitId: value.trim() || null }),
            { type: 'text' }), group);
          list.append(group);
        }
      };
      search.dataset.fieldKey = 'Physical:search'; search.id = 'studio-field-' + encodeURIComponent(parameterScope + ':Physical:search');
      const searchChanged = event => { state.physicalSearch = event.currentTarget.value; render({ partial: true }); };
      controlTree.bind(search, { change: searchChanged, input: searchChanged });
      nextFields.append(search, list); renderPhysicalList();
    } else if (state.tab === 'Compose') {
      composeView ||= createPhysicalMusicComposeView({ document, readSource: () => handlers.physicalMusicSource?.(), readState: () => handlers.physicalMusicStudyState?.(),
        start: input => handlers.startPhysicalMusicStudy?.(input), cancel: () => handlers.cancelPhysicalMusicStudy?.(), select: id => handlers.selectPhysicalMusicCandidate?.(id),
        apply: () => handlers.applyPhysicalMusicCandidate?.(), prepareStarter: () => handlers.preparePhysicalMusicStarter?.(), prepareAudition: () => handlers.preparePhysicalMusicAudition?.(),
        readAudition: () => handlers.physicalMusicAuditionState?.(), runAudition: () => handlers.runPhysicalMusicAudition?.(), stopAudition: () => handlers.stopPhysicalMusicAudition?.(), exportReport: () => handlers.exportPhysicalMusicStudyReport?.(), onDraftChange: () => { draftRevision++; }, onStatus: message => setStatus(message) });
      nextFields.append(composeView.element); composeView.render();
    } else if (state.tab === 'Spectrum') {
      timbreTuningView ||= createTimbreTuningBenchView({ document, readSource: () => handlers.timbreTuningSource?.(), readState: () => handlers.timbreTuningBenchState?.(),
        open: recipe => handlers.openTimbreTuningBench?.(recipe), edit: raw => handlers.editTimbreTuningDraft?.(raw), analyze: options => handlers.analyzeTimbreTuningDraft?.(options),
        invalidateAnalysis: () => handlers.invalidateTimbreTuningAnalysis?.(), prepare: options => handlers.prepareTimbreTuningPair?.(options), commit: () => handlers.commitTimbreTuningPair?.(),
        revealFit: () => handlers.revealTimbreTuningFit?.(), compareTake: () => handlers.compareTimbreTuningTake?.(), prepareProofScene: () => handlers.prepareBentLadder?.(), restore: () => handlers.restoreTimbreTuningBaseline?.(), cancel: () => handlers.cancelTimbreTuningBench?.(), onDraftChange: () => { draftRevision++; }, onStatus: message => setStatus(message) });
      nextFields.append(timbreTuningView.element); timbreTuningView.render();
    } else if (state.tab === 'Compare') {
      counterfactualView ||= createPhysicalCounterfactualView({ document, resourceBudget, readSource: () => handlers.physicalMusicSource?.(), readState: () => handlers.physicalMusicStudyState?.(),
        start: request => handlers.startPhysicalCounterfactual?.(request), cancel: () => handlers.cancelPhysicalMusicStudy?.(), select: id => handlers.selectPhysicalMusicCandidate?.(id),
        apply: () => handlers.applyPhysicalMusicCandidate?.(), discard: () => handlers.discardPhysicalMusicStudy?.(), prepareAudition: () => handlers.preparePhysicalMusicAudition?.(),
        readAudition: () => handlers.physicalMusicAuditionState?.(), runAudition: () => handlers.runPhysicalMusicAudition?.(), stopAudition: () => handlers.stopPhysicalMusicAudition?.(),
        exportReport: () => handlers.exportPhysicalMusicStudyReport?.(), onDraftChange: () => { draftRevision++; }, onStatus: message => setStatus(message) });
      nextFields.append(counterfactualView.element); counterfactualView.render();
    } else if (state.tab === 'Harmony') {
      if (harmonyFactory && !harmonyView && !harmonyError) {
        try { harmonyView = harmonyFactory({ document, resourceBudget,
          readSnapshot: () => handlers.getHarmonySnapshot?.(selected().id) || null, getGraph: () => getProject().procgen.physicalGraph,
          getLaneIndex: () => getProject().procgen.lanes.findIndex(value => value.id === selected().id),
          makePitchInput: (id, value, commit) => { const element = input(value, commit, { min: -24000, max: 24000, step: 0.01 });
            element.dataset.fieldKey = 'Harmony:pitch:' + id; element.id = 'studio-field-' + encodeURIComponent(parameterScope + ':Harmony:pitch:' + id); return element; },
          updatePitchInput: (element, value) => controlTree.update(element, String(value), { identity: getDocumentIdentity() }),
          onSelectActor: voice => handlers.revealHarmonyActor?.(voice), onPitch: (id, pitchCents) => changePhysicalInstrument(id, { pitchCents }),
          onFieldBypass: (id, bypass) => {
            const graph = getProject().procgen.physicalGraph, field = graph.harmonicFields.find(value => value.id === id);
            if (!field || field.bypass === bypass) return;
            try { dispatch({ type: 'procgen/physicalGraph', graph: { ...graph, revision: graph.revision + 1,
              harmonicFields: graph.harmonicFields.map(value => value.id === id ? { ...value, revision: value.revision + 1, bypass } : value) } }); }
            catch (error) { handlers.status?.(error.message); }
          }, onEdit: () => handlers.openPhysicalScene?.() }); }
        catch (error) { harmonyError = error.message; }
      }
      if (harmonyView) { nextFields.append(harmonyView.element); harmonyView.render(); }
      else {
        nextFields.append(node('p', harmonyError || 'Preparing the physical harmony view…', 'studio-hint'));
        if (harmonyError) nextFields.append(button('Retry harmony view', () => { harmonyError = null; renderInspector(); }));
        else if (!harmonyPreparing) harmonyPreparing = import('./PhysicalHarmonyView.js').then(module => {
          harmonyFactory = module.createPhysicalHarmonyView; harmonyPreparing = null; if (!disposed && state.tab === 'Harmony') renderInspector();
        }).catch(error => { harmonyError = error.message; harmonyPreparing = null; if (!disposed && state.tab === 'Harmony') renderInspector(); });
      }
    } else if (state.tab === 'Step' || state.tab === 'Chord') {
      labeled('Trigger', input(step.enabled, enabled => changeStep({ enabled }), { type: 'checkbox' }), nextFields);
      labeled('Scale degree', input(step.degree, degree => changeStep({ degree }), { min: -56, max: 56 }), nextFields);
      labeled('Fixed MIDI note', input(step.note ?? '', note => changeStep({ note }), { min: 0, max: 127, nullable: true }), nextFields);
      labeled('Velocity', input(step.velocity, velocity => changeStep({ velocity }), { min: 1, max: 127 }), nextFields);
      labeled('Duration / beats', input(step.duration, duration => changeStep({ duration }), { min: 0.01, max: 32, step: 0.0625 }), nextFields);
      labeled('Probability %', input(Math.round(step.probability * 100), value => changeStep({ probability: value / 100 }), { min: 0, max: 100 }), nextFields);
      labeled('Chance counter', select(['event', 'pass', 'bar'], step.probabilityBasis, probabilityBasis => changeStep({ probabilityBasis }), 'Probability counter'), nextFields);
      labeled('Condition', select(['none', 'event', 'pass', 'bar', 'terrain', 'action'], step.condition?.kind || 'none', kind => changeStep({ condition: kind === 'none' ? null : { kind, value: kind === 'terrain' ? 'ground' : kind === 'action' ? 'walk' : '', every: 2, offset: 0 } }), 'Step condition'), nextFields);
      if (step.condition) {
        if (['terrain', 'action'].includes(step.condition.kind)) {
          const choices = step.condition.kind === 'terrain' ? ['ground', 'gap', 'wall', 'steel', 'hazard'] : ['walk', 'build', 'bash', 'mine', 'dig', 'fall', 'jump', 'climb', 'float', 'block', 'idle'];
          if (step.condition.value && !choices.includes(step.condition.value)) choices.push(step.condition.value);
          labeled('Match', select(choices, step.condition.value, value => changeStep({ condition: { ...step.condition, value } }), 'Observed condition match'), nextFields);
        }
        else { labeled('Every', input(step.condition.every, every => changeStep({ condition: { ...step.condition, every } }), { min: 1, max: 64 }), nextFields); labeled('Offset', input(step.condition.offset, offset => changeStep({ condition: { ...step.condition, offset } }), { min: 0, max: 63 }), nextFields); }
      }
      labeled('Repeats', input(step.repeats, repeats => changeStep({ repeats }), { min: 1, max: 8 }), nextFields);
      for (const key of ['tie', 'hold']) labeled(key, input(step[key], value => changeStep({ [key]: value }), { type: 'checkbox' }), nextFields);
      labeled('Chord', input(!!step.chord, value => changeStep({ chord: value ? { degrees: [0, 2, 4], inversion: 0, spread: 0 } : null }), { type: 'checkbox' }), nextFields);
      if (step.chord) {
        labeled('Chord degrees', input(step.chord.degrees.join(', '), value => changeStep({ chord: { ...step.chord, degrees: value.split(',').map(Number).filter(Number.isFinite) } }), { type: 'text' }), nextFields);
        labeled('Inversion', input(step.chord.inversion, inversion => changeStep({ chord: { ...step.chord, inversion } }), { min: -7, max: 7 }), nextFields);
        labeled('Spread / octaves', input(step.chord.spread, spread => changeStep({ chord: { ...step.chord, spread } }), { min: 0, max: 3 }), nextFields);
        const pitches = procgenStepNotes(step, resolveProcgenSound(lane.family, lane.role, lane.patch), getProject().global.scale).map(note => note % 12);
        const keys = node('div', null, 'studio-keyboard'); for (let i = 0; i < 12; i++) { const key = node('i', NOTES[i]); key.className = [1, 3, 6, 8, 10].includes(i) ? 'black' : ''; if (pitches.includes(i)) key.classList.add('lit'); keys.append(key); } nextFields.append(keys);
      }
    } else if (state.tab === 'Variations') {
      variationsView ||= handlers.createVariationsView?.();
      if (variationsView) { variationsView.element.__ownedControl = true; nextFields.append(variationsView.element.isConnected ? controlTree.retain(variationsView.element) : variationsView.element); variationsView.update(); }
      else nextFields.append(node('p', 'Variation resource ownership is unavailable.', 'studio-hint'));
    } else if (state.tab === 'MIDI') {
      const ports = handlers.devices?.() || { inputs: [], outputs: [] };
      labeled('Input', select([['', 'None'], ...ports.inputs.map(p => [p.id, p.name || p.id])], state.inputId || '', id => handlers.input?.(id), 'MIDI input'), nextFields);
      labeled('Lane output', select([['', 'Default output'], ...ports.outputs.map(p => [p.id, p.name || p.id])], lane.outputId || '', outputId => changeLane({ outputId: outputId || null }), 'Lane MIDI output'), nextFields);
      midiRouteView ||= createMidiRouteDiagnostics({ document, onPolicy: policy => handlers.midiRoutePolicy?.(policy) });
      midiRouteView.element.__ownedControl = true; nextFields.append(midiRouteView.element.isConnected ? controlTree.retain(midiRouteView.element) : midiRouteView.element);
      labeled('Channel', input(lane.channel, channel => changeLane({ channel }), { min: 1, max: 16 }), nextFields);
      labeled('Clock output', select([['', 'Off'], ...ports.outputs.map(p => [p.id, p.name || p.id])], state.clockOutputId || '', id => handlers.clockOutput?.(id), 'MIDI clock output'), nextFields);
      nextFields.append(button('Activate selected MIDI clock', () => handlers.activateClockOutput?.()));
      labeled('MIDI Thru', input(state.thru, value => handlers.thru?.(value), { type: 'checkbox' }), nextFields);
      labeled('Owned external program (zero based)', input(lane.externalProgram ?? '', externalProgram => changeLane({ externalProgram }), { min: 0, max: 127, nullable: true }), nextFields);
      labeled('External percussion mapping', input(lane.externalPercussion, externalPercussion => changeLane({ externalPercussion }), { type: 'checkbox' }), nextFields);
      for (const [key, title] of [['bankMSB', 'Bank MSB'], ['bankLSB', 'Bank LSB']]) labeled(title, input(lane[key] ?? '', value => changeLane({ [key]: value }), { min: 0, max: 127, nullable: true }), nextFields);
      nextFields.append(button('Connect MIDI', () => handlers.connect?.()),
        ...(pattern ? [button('Learn step note', () => handlers.learn?.())] : []),
        node('p', 'Clock and note routing are independent. Incoming clock is never echoed.', 'studio-hint'));
      for (const [type, title, low, high] of [['sustain', 'Sustain', 0, 127], ['bend', 'Pitch bend', -8192, 8191], ['pressure', 'Pressure', 0, 127]]) {
        const target = { type, laneId: lane.id, channel: lane.channel, outputId: lane.outputId }, evidence = handlers.expressionState?.(target);
        const group = node('div', null, 'studio-midi-expression'); group.dataset.controlKey = 'midi-expression:' + (evidence?.targetKey || type);
        const control = labeled(title, input(evidence?.requestedValue ?? '', value => {
          const result = handlers.expression?.({ ...target, value, targetKey: evidence?.targetKey });
          if (result !== false) return result;
          const current = handlers.expressionState?.(target); return current?.targetKey === evidence?.targetKey && current?.requestedValue === value;
        }, {
          min: low, max: high, step: 1, placeholder: 'Unknown', getIdentity: () => handlers.expressionState?.(target)?.targetKey || null }), group);
        control.disabled = !evidence?.targetKey || evidence.canRequest === false;
        const submitted = evidence?.submittedValue == null ? '' : 'API submission ' + evidence.submittedValue;
        const state = node('output', evidence?.requestedValue == null ? 'No request observed; receiver state unknown.' :
          `Last request ${evidence.requestedValue}; ${evidence.delivery === 'submitted' ? submitted + ' accepted' : evidence.delivery === 'requested' ? 'submission pending' : 'submission unconfirmed' + (submitted ? '; earlier ' + submitted : '')}; receiver state unknown.`);
        state.setAttribute('aria-label', title + ' request evidence'); state.dataset.evidenceState = evidence?.delivery || 'unknown'; group.append(state); nextFields.append(group);
      }
      nextFields.append(node('output', state.lastMidi || 'No input received', 'studio-midi-monitor'));
      nextFields.append(node('p', pattern ? (state.inputId ? `Input ready · recording targets ${lane.name}, phrase ${state.slot + 1}.` :
        'Connect and select a MIDI input to record notes or learn a step.') :
        'Physical instruments use committed world facts. MIDI input remains available for transport and capture.', 'studio-hint'));
    } else if (state.tab === 'World') {
      nextFields.append(button('Reroll world', () => handlers.reroll?.()), button('Replay seed', () => handlers.replay?.()));
      labeled('Seed', input(getRuntime()?.world?.seed || 0, seed => handlers.seed?.(seed), { min: 0, max: 4294967295 }), nextFields);
      labeled('Trap spacing / pixels', input(state.hazardSpacing, value => { handlers.rebuild?.({ hazardSpacing: value }); }, { min: 80, max: 1024, step: 16 }), nextFields);
      labeled('Minimum display row', input(state.minimumRow, value => { state.minimumRow = value; layout(); renderRows(); }, { min: 56, max: 220, step: 4 }), nextFields);
      const observe = patch => { Object.assign(state, { observerMode: patch.mode ?? state.observerMode, observerLane: patch.laneId ?? state.observerLane, observerHold: patch.holdSeconds ?? state.observerHold }); handlers.observe?.(patch); handlers.preferences?.(); };
      labeled('Observer', select([['overview', 'Overview'], ['follow', 'Follow lane'], ['director', 'Automatic director']], state.observerMode || 'overview', mode => observe({ mode }), 'Observer mode'), nextFields);
      labeled('Follow lane', select(getProject().procgen.lanes.map(item => [item.id, item.name]), state.observerLane || lane.id, laneId => observe({ laneId }), 'Observer lane'), nextFields);
      labeled('Director hold / seconds', input(state.observerHold || 8, holdSeconds => observe({ holdSeconds }), { min: 2, max: 60 }), nextFields);
      nextFields.append(node('p', 'Scenery grows ahead through a dithered reveal. The world is shared; each lane keeps its own visual and musical character.', 'studio-hint'), button('Advanced world controls', () => byId('procgenTab')?.click()));
    } else if (state.tab === 'Automation') {
      nextFields.append(node('p', 'Controller curves repeat with musical beats or the observed lane frontier. Points are position:value pairs.', 'studio-hint'));
      const curves = lane.ccAutomation || [];
      const update = (id, patch) => changeLane({ ccAutomation: curves.map(curve => curve.id === id ? { ...curve, ...patch } : curve) });
      for (const curve of curves) {
        const group = node('fieldset', null, 'studio-automation-curve'); group.dataset.controlKey = 'curve:' + curve.id; group.append(node('legend', `CC ${curve.controller} · ${curve.id}`));
        labeled('Enabled', input(curve.enabled, enabled => update(curve.id, { enabled }), { type: 'checkbox' }), group);
        labeled('Controller', input(curve.controller, controller => update(curve.id, { controller }), { min: 0, max: 127 }), group);
        labeled('Position', select([['beat', 'Beats'], ['distance', 'World pixels']], curve.axis, axis => update(curve.id, { axis }), 'Automation position'), group);
        labeled('Loop length', input(curve.length, length => update(curve.id, { length }), { min: 0.25, max: 65536, step: 0.25 }), group);
        labeled('Curve', select(['linear', 'step'], curve.mode, mode => update(curve.id, { mode }), 'Automation curve'), group);
        group.append(automationEditor(lane, curve));
        group.append(button('Remove curve', () => changeLane({ ccAutomation: curves.filter(item => item.id !== curve.id) }))); nextFields.append(group);
      }
      if (curves.length < 16) nextFields.append(button('Add CC curve', () => { let index = 1; while (curves.some(curve => curve.id === `cc-${index}`)) index++; changeLane({ ccAutomation: [...curves, { id: `cc-${index}`, controller: 74, length: 4, points: [{ beat: 0, value: 32 }, { beat: 2, value: 100 }, { beat: 4, value: 32 }] }] }); }));
      const automation = byId('procgenSpanControls') || byId('procgenSpanFields');
      if (automation) nextFields.append(button('Open automation editor', () => { byId('procgenTab')?.click(); automation.scrollIntoView?.({ block: 'center' }); }));
      nextFields.append(button('Record MIDI CC', () => { if (handlers.record?.(true)) handlers.status?.('MIDI recording armed. CC events are captured with the performance.'); }));
    } else if (state.tab === 'Selection') {
      nextFields.append(node('p', 'World selection uses the accepted physical presentation. No accepted inspection source is attached to this view.', 'studio-hint'));
    }
    controlTree.reconcile(tabs, nextTabs, 'tabs:' + JSON.stringify([getDocumentIdentity(), !!pattern]));
    controlTree.reconcile(fields, nextFields, parameterScope);
    if (composeFocus?.isConnected && ['Compose', 'Compare', 'Spectrum'].includes(state.tab) && document.activeElement !== composeFocus) /** @type {HTMLElement} */ (composeFocus).focus({ preventScroll: true });
    if (harmonyFocus?.isConnected && state.tab === 'Harmony' && document.activeElement !== harmonyFocus) /** @type {HTMLElement} */ (harmonyFocus).focus({ preventScroll: true });
    for (const entry of curveEditors.values()) if (entry.laneId === state.laneId) { const curve = lane.ccAutomation.find(curve => curve.id === entry.curveId); if (curve) entry.control.update(curve); }
    for (const [id, entry] of parameterCache) if (!parameterSeen.has(id)) {
      entry.control.dispose(); parameterControls.splice(parameterControls.indexOf(entry.control), 1); parameterCache.delete(id);
    }
    parameterSeen = null; refreshMidiRoute();

  }
  function layout(measured = null) {
    if (disposed) return;
    const width = Math.max(1, measured?.width ?? stage.clientWidth), height = Math.max(1, measured?.height ?? stage.clientHeight);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const laneCount = getProject().procgen.lanes.length, physicalHeight = getRuntime()?.world?.laneHeight || 144;
    syncLaneNavigation(); state.firstLane = navigator.window(projection?.count || 8);
    const minimumRow = Math.max(navigationProjection.lanes.some(lane => lane.mode === 'pattern') ? 144 : 116, state.minimumRow);
    const key = JSON.stringify([width, height, dpr, laneCount, navigationProjection.laneIndices, state.firstLane, state.layout, physicalHeight, minimumRow, state.workspaceMode, state.dockHeight]);
    const changed = key !== layoutKey;
    if (changed) {
      projection = createProcgenLaneProjection({ laneCount, height, firstLane: state.firstLane, laneIndices: navigationProjection.laneIndices, mode: state.layout, physicalHeight, minimumRow });
      state.firstLane = projection.firstVisible;
      navigator.window(projection.count);
      layoutKey = JSON.stringify([width, height, dpr, laneCount, navigationProjection.laneIndices, state.firstLane, state.layout, physicalHeight, minimumRow, state.workspaceMode, state.dockHeight]);
      shell.dataset.layout = state.layout; shell.style.setProperty('--row-height', projection.rowHeight + 'px');
      canvas.style.width = width + 'px'; canvas.style.height = height + 'px';
    }
    const renderer = getRuntime()?.lanes?.renderer || null;
    const rendererChanged = renderer !== attachedRenderer;
    if (renderer !== attachedRenderer) detachRenderer();
    if (renderer && !superseded) {
      if (!attachedRenderer) {
        const previous = rendererLeases.get(renderer);
        previous?.relinquish();
        rendererLeases.set(renderer, { owner, baseLayout: previous ? previous.baseLayout : renderer.workstationLayout,
          baseFrame: previous ? previous.baseFrame : renderer.onWorkstationFrame, relinquish: () => { superseded = true; releaseMotion(); cancelPresentationGestures('view-replaced'); causalView.bind(null); acousticOverlay.bind(null); attachedRenderer = null; } });
        attachedRenderer = renderer;
        causalView.bind(renderer); acousticOverlay.bind(renderer);
        bindMotion(renderer.motionPolicy || null);
      }
      renderer.workstationLayout = projection; renderer.onWorkstationFrame = frame; handlers.canvasToolAuthorityChanged?.(); if (changed || rendererChanged) renderer.resize({ width: Math.max(1, Math.floor(width * dpr)), height: Math.max(1, Math.floor(height * dpr)) });
    }
    return changed || rendererChanged;
  }
  const createLaneFader = (laneId, value, documentIdentity) => {
    const key = 'level:' + laneId, retained = retainedLaneDrafts.get(key), token = retained?.snapshot.identity || {}; retainedLaneDrafts.delete(key);
    const control = createOwnedParameter({ document, window, presentation: 'fader', value, compact: true, contextName: laneId + ' · Level', compactLabel: 'Level / dB',
      compactFormat: gain => gain === 0 ? '−∞' : (20 * Math.log10(gain)).toFixed(1),
      focusFallback: () => lanes.querySelector('.selected .studio-lane-title') || dock.toggle, onEntryActivity: () => { if (!disposed) laneMixSurface.invalidate(); },
      descriptor: retained?.snapshot.descriptor || createLaneLevelDescriptor(laneId),
      getIdentity: () => !disposed && !superseded && getDocumentIdentity() === documentIdentity && procgenLane(getProject().procgen.lanes, laneId) ? token : null,
      onCancel: reason => { if (reason === 'external-edit') setStatus('Lane level changed outside this gesture; its draft was canceled.'); }, commit: gain => dispatch({ type: 'procgen/lane', laneId, patch: { gain } }) });
    if (retained?.documentIdentity === documentIdentity) control.restoreDraft(retained.snapshot); return control;
  };
  const createLanePan = (laneId, value, documentIdentity) => {
    const key = 'pan:' + laneId, retained = retainedLaneDrafts.get(key), token = retained?.snapshot.identity || {}; retainedLaneDrafts.delete(key);
    const control = createOwnedParameter({ document, window, value, compact: true, contextName: laneId + ' · Pan',
      descriptor: retained?.snapshot.descriptor || createLanePanDescriptor(laneId),
      getIdentity: () => !disposed && !superseded && getDocumentIdentity() === documentIdentity && procgenLane(getProject().procgen.lanes, laneId) ? token : null,
      focusFallback: () => lanes.querySelector('.selected .studio-lane-title') || dock.toggle, onEntryActivity: () => { if (!disposed) laneMixSurface.invalidate(); },
      onCancel: reason => { if (reason === 'external-edit') setStatus('Lane pan changed outside this gesture; its draft was canceled.'); },
      commit: pan => dispatch({ type: 'procgen/lane', laneId, patch: { pan } }) });
    if (retained?.documentIdentity === documentIdentity) control.restoreDraft(retained.snapshot); return control;
  };
  const retainLaneDraft = (kind, laneId, control, documentIdentity) => {
    const snapshot = control.snapshotDraft(); if (!snapshot) return;
    const key = kind + ':' + laneId; retainedLaneDrafts.delete(key);
    if (retainedLaneDrafts.size >= 16) { retainedLaneDrafts.delete(retainedLaneDrafts.keys().next().value); setStatus('An older offscreen parameter draft was discarded.'); }
    retainedLaneDrafts.set(key, { laneId, documentIdentity, snapshot });
  };
  function describeLaneSwitch(control, lane, key) {
    const label = key === 'mute' ? 'Mute' : 'Solo';
    control.setAttribute('aria-label', label + ' ' + lane.name);
    control.setAttribute('aria-pressed', String(lane[key]));
    control.title = key + ' ' + lane.name;
  }
  function describePhrase(control, lane, slot) {
    const active = slot === lane.activeSlot, queued = slot === lane.queuedSlot;
    control.setAttribute('aria-pressed', String(active));
    control.setAttribute('aria-label', 'Phrase ' + (slot + 1) + ' on ' + lane.name +
      (queued ? ', queued for the next bar' : active ? ', active' : ', launch on next bar'));
    control.classList.toggle('queued', queued);
  }
  function renderRows({ laneIds = null } = {}) {
    if (!projection) return;
    queuedBeat = null; playheadSurface.invalidate();
    const nextLanes = node('div'), nextGrid = node('div'), visibleIds = new Set(), documentIdentity = getDocumentIdentity();
    if (mixDocumentIdentity !== documentIdentity) {
      retainedLaneDrafts.clear();
      for (const control of laneMixControls.values()) control.dispose(); laneMixControls.clear();
      for (const control of lanePanControls.values()) control.dispose(); lanePanControls.clear();
      for (const display of laneDisplays.values()) display.dispose(); laneDisplays.clear(); laneDisplayPages.clear();
      laneDisplayDialog.close(); laneDisplayDetails.textContent = ''; mixDocumentIdentity = documentIdentity;
    }
    const place = (parent, child) => (parent === lanes ? nextLanes : nextGrid).append(child);
    const project = getProject();
    laneNavigator.update(getDocumentIdentity());
    if (laneNavigator.getQuery() !== state.laneQuery) laneNavigator.setQuery(state.laneQuery, false); laneGroups.update(getDocumentIdentity());
    const shown = navigationProjection.lanes.length;
    laneRange.textContent = shown ? `${projection.firstVisible + 1}–${projection.firstVisible + projection.count} of ${shown}${shown === project.procgen.lanes.length ? '' : ` shown · ${project.procgen.lanes.length} total`}` : `No matching rows · ${project.procgen.lanes.length} total`;
    previousLanes.disabled = projection.firstVisible === 0; nextLanes.disabled = projection.firstVisible + projection.count >= shown;
    for (let row = 0; row < projection.count; row++) {
      const laneIndex = projection.laneIndices[row], lane = project.procgen.lanes[laneIndex], displaySlot = state.laneId === lane.id ? state.slot : lane.activeSlot, pattern = lane.mode === 'pattern' ? lane.patterns[displaySlot] : null;
      visibleIds.add(lane.id);
      if (laneIds && !laneIds.includes(lane.id)) {
        const previousHeader = [...lanes.children].find(item => item.dataset.laneId === lane.id), previousRow = [...grid.children].find(item => item.dataset.laneId === lane.id);
        if (previousHeader && previousRow) { nextLanes.append(controlTree.retain(previousHeader)); nextGrid.append(controlTree.retain(previousRow)); continue; }
      }
      const header = node('section', null, 'studio-lane-header'); header.dataset.laneId = lane.id; header.dataset.controlKey = 'lane:' + lane.id; header.style.setProperty('--lane-color', laneColor(lane.id)); header.classList.toggle('selected', state.laneId === lane.id);
      const label = button(`${laneIndex + 1} · ${lane.name}`, () => { state.laneId = lane.id; state.slot = lane.activeSlot; state.tab = 'Lane'; render(); }, lane.name); label.className = 'studio-lane-title'; label.setAttribute('aria-label', `Lane ${laneIndex + 1}: ${lane.name}`); label.setAttribute('aria-pressed', String(state.laneId === lane.id));
      const controls = node('div', null, 'studio-lane-mini');
      for (const [key, text] of [['solo', 'S'], ['mute', 'M']]) { const el = button(text, () => dispatch({ type: 'procgen/lane', laneId: lane.id, patch: { [key]: !procgenLane(getProject().procgen.lanes, lane.id)?.[key] } }), `${key} ${lane.name}`); el.dataset.laneControl = key; describeLaneSwitch(el, lane, key); controls.append(el); }
      const slots = node('div', null, 'studio-slots');
      if (pattern) for (let slot = 0; slot < 4; slot++) { const el = button(String(slot + 1), () => { state.laneId = lane.id; state.slot = slot; dispatch({ type: 'procgen/launch', laneId: lane.id, slot }); }, `Launch phrase ${slot + 1} on next bar`); describePhrase(el, lane, slot); slots.append(el); }
      else slots.hidden = true;
      const fader = laneMixControls.get(lane.id) || createLaneFader(lane.id, lane.gain, documentIdentity);
      fader.element.classList.add('studio-lane-fader'); fader.element.dataset.laneId = lane.id; fader.element.dataset.controlKey = 'fader:' + lane.id; fader.element.__ownedControl = true; laneMixControls.set(lane.id, fader);
      fader.setState({ value: lane.gain, effectiveValue: handlers.laneMixView?.(lane.id)?.effectiveGain ?? null });
      const pan = lanePanControls.get(lane.id) || createLanePan(lane.id, lane.pan, documentIdentity);
      pan.element.classList.add('studio-lane-pan'); pan.element.dataset.laneId = lane.id; pan.element.dataset.controlKey = 'pan:' + lane.id; pan.element.__ownedControl = true; lanePanControls.set(lane.id, pan); pan.setState({ value: lane.pan });
      const display = laneDisplays.get(lane.id) || createLaneDisplayView({ document, laneId: lane.id }); laneDisplays.set(lane.id, display);
      display.element.dataset.controlKey = 'display:' + lane.id; display.element.__ownedControl = true;
      const performance = node('div', null, 'studio-lane-performance'); performance.dataset.controlKey = 'performance:' + lane.id;
      performance.append(display.element.isConnected ? controlTree.retain(display.element) : display.element, fader.element.isConnected ? controlTree.retain(fader.element) : fader.element, pan.element.isConnected ? controlTree.retain(pan.element) : pan.element);
      header.append(label, controls, performance, slots); place(lanes, header);
      const sequence = node('div', null, 'studio-sequence'); sequence.dataset.laneId = lane.id; sequence.dataset.controlKey = 'row:' + lane.id + ':' + displaySlot; sequence.dataset.slot = displaySlot; sequence.style.setProperty('--lane-color', laneColor(lane.id)); sequence.style.gridTemplateColumns = `repeat(${pattern?.length || 1}, minmax(0, 1fr))`;
      sequence.style.top = (row * projection.rowHeight + projection.rowHeight - (state.layout === 'strip' ? 25 : Math.min(44, projection.rowHeight * 0.48))) + 'px';
      sequence.style.height = (state.layout === 'strip' ? 25 : Math.min(44, projection.rowHeight * 0.48)) + 'px';
      if (!pattern) {
        sequence.classList.add('studio-physical-row');
        sequence.style.gridTemplateColumns = '1fr';
        sequence.append(node('span', 'Physical causes · live world', 'studio-physical-label'));
        place(grid, sequence);
        continue;
      }
      for (let index = 0; index < pattern.length; index++) {
        const step = pattern.steps[index], cell = button(step.tie ? '―' : step.enabled ? step.chord ? '◆' : '●' : '·', event => {
          if (state.tool !== 'select' && event?.detail > 0) return;
          const currentRow = event.currentTarget?.closest('.studio-sequence'); if (!currentRow) return;
          const currentSlot = Number(currentRow.dataset.slot); state.laneId = lane.id; state.step = index; state.slot = currentSlot; state.tab = procgenLane(getProject().procgen.lanes, lane.id)?.patterns[currentSlot]?.steps[index]?.chord ? 'Chord' : 'Step';
          if (state.tool !== 'select') dispatch({ type: 'procgen/step', laneId: lane.id, slot: currentSlot, index, patch: { enabled: state.tool === 'draw' } }); else render();
        }, `${lane.role}, step ${index + 1}, ${step.enabled ? 'on' : 'off'}, probability ${Math.round(step.probability * 100)}%`);
        cell.className = 'studio-cell'; cell.dataset.index = index; cell.dataset.controlKey = 'step:' + index; cell.classList.toggle('enabled', step.enabled); cell.classList.toggle('conditional', !!step.condition || step.probability < 1); cell.classList.toggle('selected', state.laneId === lane.id && state.step === index); cell.setAttribute('aria-pressed', String(step.enabled));
        cell.addEventListener('dblclick', event => {
          if (disposed || !event.currentTarget.isConnected || state.tool !== 'select') return;
          const currentSlot = Number(event.currentTarget.closest('.studio-sequence').dataset.slot), current = procgenLane(getProject().procgen.lanes, lane.id)?.patterns[currentSlot]?.steps[index];
          if (current) dispatch({ type: 'procgen/step', laneId: lane.id, slot: currentSlot, index, patch: { enabled: !current.enabled } });
        });
        sequence.append(cell);
      }
      place(grid, sequence);
    }
    const identity = 'rows:' + JSON.stringify(documentIdentity);
    controlTree.reconcile(lanes, nextLanes, identity); controlTree.reconcile(grid, nextGrid, identity);
    for (const [id, control] of laneMixControls) if (!visibleIds.has(id)) { retainLaneDraft('level', id, control, documentIdentity); control.dispose(); laneMixControls.delete(id); }
    for (const [id, control] of lanePanControls) if (!visibleIds.has(id)) { retainLaneDraft('pan', id, control, documentIdentity); control.dispose(); lanePanControls.delete(id); }
    for (const [key, retained] of retainedLaneDrafts) if (!procgenLane(getProject().procgen.lanes, retained.laneId)) retainedLaneDrafts.delete(key);
    if (observedLane && (!visibleIds.has(observedLane) || state.laneId !== observedLane)) releaseMeter();
    for (const [id, display] of laneDisplays) if (!visibleIds.has(id)) { display.dispose(); laneDisplays.delete(id); }
    paintLaneDisplays();
  }
  function frame(beat = state.beat || 0) {
    if (disposed || superseded) return;
    if (beat === queuedBeat) return; queuedBeat = beat;
    if (presentationRoot.dataset.instrumentMotion === 'full') playheadSurface.publish(Object.freeze({ beat }));
    laneMixSurface.invalidate();
  }
  function launched(change) {
    if (disposed) return;
    syncLaneNavigation();
    if (!change || change.structural) { renderRows(); return; }
    const affected = new Set(change.laneIds), rebuild = [], project = getProject();
    for (const header of lanes.children) {
      const id = header.dataset.laneId; if (!affected.has(id)) continue; const lane = procgenLane(project.procgen.lanes, id); if (!lane) continue;
      for (const [slot, control] of [...header.querySelector('.studio-slots').children].entries()) {
        describePhrase(control, lane, slot);
      }
      const row = [...grid.children].find(item => item.dataset.laneId === id), slot = state.laneId === id ? state.slot : lane.activeSlot;
      if (!row || Number(row.dataset.slot) === slot) continue; const pattern = lane.mode === 'pattern' ? lane.patterns[slot] : null;
      if (!pattern || row.classList.contains('studio-physical-row') || row.children.length !== pattern.length) { rebuild.push(id); continue; }
      row.dataset.slot = slot; row.dataset.controlKey = 'row:' + id + ':' + slot; delete row.dataset.playing;
      for (let index = 0; index < pattern.length; index++) {
        const step = pattern.steps[index], cell = row.children[index];
        cell.textContent = step.tie ? '―' : step.enabled ? step.chord ? '◆' : '●' : '·';
        cell.title = `${lane.role}, step ${index + 1}, ${step.enabled ? 'on' : 'off'}, probability ${Math.round(step.probability * 100)}%`;
        cell.classList.toggle('enabled', step.enabled); cell.classList.toggle('conditional', !!step.condition || step.probability < 1); cell.classList.remove('playing'); cell.setAttribute('aria-pressed', String(step.enabled));
      }
    }
    if (rebuild.length) renderRows({ laneIds: rebuild }); queuedBeat = null; playheadSurface.invalidate();
  }
  function clearPlayheads() {
    for (const row of grid.children) {
      if (row.dataset.playing == null) continue;
      row.querySelector('.playing')?.classList.remove('playing');
      delete row.dataset.playing;
    }
  }
  function paintPlayheads(_measured, packet) {
    if (disposed || superseded || presentationRoot.dataset.instrumentMotion !== 'full') return;
    const beat = packet.value?.beat ?? state.beat ?? 0, byId = currentLaneIndex();
    for (const row of grid.children) {
      const lane = byId.get(row.dataset.laneId); if (!lane) continue;
      const playhead = handlers.playhead?.(lane.id), slot = playhead?.slot ?? lane.activeSlot;
      if (String(slot) !== row.dataset.slot) { row.querySelector('.playing')?.classList.remove('playing'); delete row.dataset.playing; continue; }
      const pattern = lane.patterns?.[slot]; if (!pattern) continue;
      const index = Math.floor(Math.max(0, beat - (playhead?.origin || 0)) * 4 * pattern.rate) % pattern.length;
      if (row.dataset.playing === String(index)) continue;
      row.querySelector('.playing')?.classList.remove('playing'); row.children[index]?.classList.add('playing'); row.dataset.playing = String(index);
    }
  }
  function render({ partial = false } = {}) {
    validateExportRouteChoice();
    if (disposed) return;
    pointerArbiter.revalidate();
    if (curveDocumentIdentity !== getDocumentIdentity()) { for (const entry of curveEditors.values()) entry.control.dispose(); curveEditors.clear(); curveDocumentIdentity = getDocumentIdentity(); }
    for (const [key, entry] of curveEditors) if (!procgenLane(getProject().procgen.lanes, entry.laneId)?.ccAutomation.some(curve => curve.id === entry.curveId)) { entry.control.dispose(); curveEditors.delete(key); }
    dock.update();
    selected(); handlers.reconcileSoundPreview?.(); controlTree.update(layoutMode, state.layout, { identity: getDocumentIdentity() }); controlTree.update(root, String(getProject().global.scale.root), { identity: getDocumentIdentity() });
    const navigationChanged = syncLaneNavigation(); laneNavigator.update(getDocumentIdentity()); laneGroups.update(getDocumentIdentity()); if (partial && navigationChanged) reflowGeometry();
    const current = getProject().global.scale;
    const matched = Object.keys(SCALES).find(name => JSON.stringify(SCALES[name]) === JSON.stringify(current.degrees));
    if (!matched && ![...scale.options].some(option => option.value === current.name)) { const option = node('option', current.name); option.value = current.name; scale.append(option); }
    controlTree.update(scale, matched || current.name, { identity: getDocumentIdentity() });
    if (!partial) { layout(); renderRows(); }
    renderInspector();
    operationalSurface.invalidate(); laneMixSurface.invalidate(); records.setAttribute('aria-pressed', String(!!state.recording));
  }

  function patchStep(action) {
    if (disposed) return;
    syncLaneNavigation();
    const lane = procgenLane(getProject().procgen.lanes, action.laneId);
    const slot = action.slot ?? lane?.activeSlot;
    const row = [...grid.children].find(item => item.dataset.laneId === action.laneId && Number(item.dataset.slot) === slot);
    const step = lane?.patterns[slot]?.steps[action.index], cell = row?.children[action.index];
    if (step && cell) {
      cell.textContent = step.tie ? '―' : step.enabled ? step.chord ? '◆' : '●' : '·';
      cell.title = `${lane.role}, step ${action.index + 1}, ${step.enabled ? 'on' : 'off'}, probability ${Math.round(step.probability * 100)}%`;
      cell.classList.toggle('enabled', step.enabled);
      cell.classList.toggle('conditional', !!step.condition || step.probability < 1);
      cell.setAttribute('aria-pressed', String(step.enabled));
    }
    for (const selectedCell of grid.querySelectorAll('.studio-cell.selected')) selectedCell.classList.remove('selected');
    if (state.laneId === action.laneId && state.slot === slot) row?.children[state.step]?.classList.add('selected');
    if (state.laneId === action.laneId) render({ partial: true });
  }
  function patchProject(action, change) {
    if (disposed || !action) return;
    pointerArbiter.revalidate();
    if (action.type === 'procgen/step') { patchStep(action); return; }
    if (change.structural || action.type === 'procgen/seed') { render(); return; }
    const navigationChanged = syncLaneNavigation(); laneNavigator.update(getDocumentIdentity()); laneGroups.update(getDocumentIdentity()); if (navigationChanged) { beginGeometry(); reflowGeometry(); }
    if (['procgen/palette', 'procgen/pattern'].includes(action.type) || change.fields.some(key => ['family', 'role', 'mode', 'patterns'].includes(key))) {
      const geometryChanged = layout(); renderRows(geometryChanged ? {} : { laneIds: change.laneIds });
    }
    else for (const id of change.laneIds) {
      const lane = procgenLane(getProject().procgen.lanes, id), header = [...lanes.children].find(item => item.dataset.laneId === id);
      if (!lane || !header) continue;
      if (change.fields.includes('name')) {
        const label = header.querySelector('.studio-lane-title'), ordinal = procgenLaneIndex(getProject().procgen.lanes).get(id) + 1;
        label.textContent = ordinal + ' · ' + lane.name;
        label.title = lane.name;
        label.setAttribute('aria-label', 'Lane ' + ordinal + ': ' + lane.name);
      }
      laneMixControls.get(id)?.setState({ value: lane.gain, effectiveValue: handlers.laneMixView?.(id)?.effectiveGain ?? null });
      lanePanControls.get(id)?.setState({ value: lane.pan });
      for (const control of header.querySelectorAll('[data-lane-control]')) describeLaneSwitch(control, lane, control.dataset.laneControl);
      for (const [slot, control] of [...header.querySelector('.studio-slots').children].entries()) {
        describePhrase(control, lane, slot);
      }
    }
    laneMixSurface.invalidate();
    if (!change.laneIds.length || change.laneIds.includes(state.laneId)) render({ partial: true });
  }
  on(lanes, 'wheel', event => { if (event.defaultPrevented) return;
    const first = navigator.wheel(event, projection.rowHeight, stage.clientHeight, window.performance?.now?.() ?? Date.now());
    if (first == null) return; event.preventDefault(); if (first === state.firstLane) return; layout(); renderRows(); handlers.preferences?.();
  }, { passive: false });
  on(lanes, 'keydown', event => {
    if (event.defaultPrevented || event.target?.closest?.('.parameter-knob')) return;
    const offsets = { PageUp: -projection.count, PageDown: projection.count, ArrowUp: -1, ArrowDown: 1 };
    if (!(event.key in offsets)) return;
    event.preventDefault(); event.stopPropagation(); moveLanes(offsets[event.key]);
  });
  const paint = cell => {
    const row = cell?.closest?.('.studio-sequence');
    if (!stroke || !row || row.dataset.laneId !== stroke.laneId || Number(row.dataset.slot) !== stroke.slot) return;
    const index = Number(cell.dataset.index), step = stroke.steps[index]; if (!step) return;
    if (step.enabled !== stroke.enabled) { stroke.steps[index] = { ...step, enabled: stroke.enabled }; stroke.changed = true; }
    state.step = index; cell.classList.toggle('enabled', stroke.enabled); cell.setAttribute('aria-pressed', String(stroke.enabled)); cell.textContent = step.tie ? '―' : stroke.enabled ? step.chord ? '◆' : '●' : '·';
  };
  on(grid, 'pointerdown', event => {
    if (state.tool === 'select' || event.button !== 0) return;
    const cell = event.target.closest?.('.studio-cell'), row = cell?.closest('.studio-sequence'); if (!row) return;
    event.preventDefault();
    const lane = getProject().procgen.lanes.find(item => item.id === row.dataset.laneId), slot = Number(row.dataset.slot);
    if (!lane?.patterns?.[slot]) return;
    const source = getProject(), transform = projection;
    const lease = pointerArbiter.acquire({ pointerId: event.pointerId, targetKey: `pattern:${lane.id}:${slot}`, identity: source, captureTarget: grid,
      getIdentity: () => getProject() === source && projection === transform ? source : null,
      onCancel: () => { stroke = null; try { grid.releasePointerCapture?.(event.pointerId); } catch { /* Capture may already be released. */ } if (!disposed) renderRows(); } });
    if (!lease) return;
    stroke = { lease, pointerId: event.pointerId, laneId: lane.id, slot, steps: lane.patterns[slot].steps.slice(), enabled: state.tool === 'draw', changed: false };
    grid.setPointerCapture?.(event.pointerId);
    state.laneId = lane.id; state.slot = slot; state.tab = 'Step'; paint(cell);
  });
  on(window, 'pointermove', event => { if (stroke?.lease.owns(event)) paint(document.elementFromPoint(event.clientX, event.clientY)?.closest?.('.studio-cell')); });
  on(window, 'pointerup', event => {
    if (!stroke?.lease.finish(event)) return;
    const completed = stroke; stroke = null; try { grid.releasePointerCapture?.(completed.pointerId); } catch { /* Capture may already be released. */ }
    if (completed.changed) dispatch({ type: 'procgen/pattern', laneId: completed.laneId, slot: completed.slot, patch: { steps: completed.steps } });
    else render();
  });
  for (const type of ['pointercancel', 'lostpointercapture']) on(window, type, event => { if (stroke?.lease.owns(event)) stroke.lease.cancel(type); });
  on(window, 'blur', () => stroke?.lease.cancel('blur'));
  on(document, 'keydown', event => { if (event.key === 'Escape' && stroke) { event.preventDefault(); event.stopPropagation(); stroke.lease.cancel('escape'); } });
  const layoutSurface = displayScheduler.register({ id: 'workstation-layout', element: stage, intervalMs: 0,
    read: () => ({ width: stage.clientWidth, height: stage.clientHeight }), write: measured => { if (layout(measured)) renderRows(); },
    onError: message => { displayStatus.classList.remove('visually-hidden'); displayStatus.textContent = message; } });
  const playheadSurface = displayScheduler.register({ id: 'workstation-playheads', element: grid, intervalMs: 32, write: paintPlayheads });
  function focusedDisplayControl() {
    const active = document.activeElement, knob = /** @type {HTMLElement | null} */ (active?.closest?.('[data-parameter-id]'));
    if (knob) {
      const laneId = elementData(knob.closest('[data-lane-id]'))?.laneId || state.laneId;
      const name = knob.dataset.parameterName || knob.querySelector('.parameter-knob-label')?.textContent || 'Parameter';
      return { laneId, name, value: active.matches('input') ? controlValue(active) : knob.querySelector('.parameter-knob-value')?.textContent || controlValue(knob.querySelector('.parameter-knob-number')),
        error: active.getAttribute('aria-invalid') === 'true' ? knob.querySelector('.parameter-knob-error')?.textContent || 'Invalid parameter draft' : null };
    }
    const field = active?.closest?.('.studio-field'), name = field?.querySelector('span')?.textContent;
    return active?.matches?.('input') && ['Sustain', 'Pitch bend', 'Pressure'].includes(name) ? { laneId: state.laneId, name, value: controlValue(active) } : null;
  }
  function readLaneDisplayValues() {
    const ids = [...laneDisplays.keys()]; if (!ids.includes(state.laneId)) ids.push(state.laneId);
    return handlers.laneDisplayState?.(ids) || ids.map(id => ({ lane: procgenLane(getProject().procgen.lanes, id), mix: handlers.laneMixView?.(id), evidence: { available: true } })).filter(value => value.lane);
  }
  let physicalHelp = null;
  const openPhysicalHelp = (topic = 'evidence') => {
    physicalHelp ||= createPhysicalHelpView({ document, dispatcher: commandDispatcher, displayScheduler, resourceBudget,
      readSources: () => handlers.selectedSoundSources?.(),
      readSelected: () => ({ ...readLaneDisplayValues().find(value => value.lane.id === state.laneId), selectedActor: handlers.selectedSoundActor?.() || null }),
      onStatus: setStatus,
      openLesson: id => handlers.lessonFromHelp?.(id),
      performAction: captured => {
        const current = explainPhysicalCause(readLaneDisplayValues().find(value => value.lane.id === state.laneId)).action;
        if (!current || current.id !== captured.id || current.identity !== captured.identity || current.laneId !== captured.laneId) { setStatus('The selected cause or output state changed. Review Why no sound again.'); return false; }
        if (current.id === 'inspect-mix') { state.tab = 'Lane'; dock.open(); render(); return true; }
        return handlers.recoverOperational?.(current.id, current.identity);
      } });
    return physicalHelp.open(topic);
  };
  function paintLaneDisplays(syncControls = false) {
    if (disposed || !projection) return;
    if (state.tab === 'Harmony' && dock.visible() && harmonyView?.element.isConnected) harmonyView.render();
    const values = readLaneDisplayValues(), focused = focusedDisplayControl();
    controlTree.update(displayPage, laneDisplayPages.get(state.laneId) || 'identity', { identity: getDocumentIdentity() });
    for (const value of values) {
      const { lane, mix } = value;
      if (syncControls) {
        const level = laneMixControls.get(lane.id), pan = lanePanControls.get(lane.id);
        if (level && mix && level.inspect().gestureId == null) level.setState({ value: lane.gain, effectiveValue: mix.effectiveGain });
        if (pan && pan.inspect().gestureId == null) pan.setState({ value: lane.pan });
      }
      const snapshot = createLaneDisplaySnapshot({ ...value, page: laneDisplayPages.get(lane.id) || 'identity', activeControl: focused?.laneId === lane.id ? focused : null });
      laneDisplays.get(value.lane.id)?.update(snapshot);
      if (value.lane.id === state.laneId && laneDisplayDetails.textContent !== snapshot.detail) laneDisplayDetails.textContent = snapshot.detail;
    }
    causalView.render(values);
  }
  const laneMixSurface = displayScheduler.register({ id: 'workstation-lane-mix', element: lanes, intervalMs: 100, write: () => paintLaneDisplays(true) });
  for (const type of ['focusin', 'focusout', 'input', 'keydown', 'pointerup', 'pointercancel']) on(shell, type, () => laneMixSurface.invalidate());
  on(shell, 'pointermove', event => { if (event.buttons) laneMixSurface.invalidate(); });
  const macroSurface = displayScheduler.register({ id: 'workstation-macro-pickup', element: fields, intervalMs: 50, write: refreshMacroState });
  function refreshMidiRoute() {
    if (!midiRouteView) return;
    const lane = procgenLane(getProject().procgen.lanes, state.laneId);
    midiRouteView.update({ midi: midiRouteState || handlers.midiRouteState?.() || {}, output: handlers.outputState?.() || {}, outputId: lane?.outputId, mpe: getProject().global?.mpe || {} });
  }
  const midiSurface = displayScheduler.register({ id: 'workstation-midi', element: fields, intervalMs: 50, write: () => {
    const monitor = fields.querySelector('.studio-midi-monitor'); if (monitor && monitor.textContent !== state.lastMidi) monitor.textContent = state.lastMidi;
    refreshMidiRoute();
  } });
  const paintTransport = position => {
    if (!position || disposed || position.documentIdentity !== getDocumentIdentity()) return;
    bpm.disabled = position.clockSource === 'external';
    controlTree.update(bpm, String(Math.round((position.clockSource === 'external' ? position.bpm : position.baseBpm ?? position.bpm) * 100) / 100), { identity: getDocumentIdentity() });
    const meter = quarterMeterPosition(position.beat, getProject().transport?.timeSignature);
    const text = meter ? `${meter.bar} : ${meter.beat}` : '—'; if (clockStatus.textContent !== text) clockStatus.textContent = text;
    const quarters = meter ? meter.beats * 4 / meter.unit : null;
    const axis = meter && Number.isFinite(quarters) && quarters > 0 ? createAxisDescriptor({ domain: 'musical-beat', origin: (meter.bar - 1) * quarters, extent: quarters, authorityId: position.clockSource === 'external' ? 'Selected MIDI input · ' + (position.clockStatus || 'unobserved') : 'Internal musical transport', confidence: position.clockSource === 'external' && position.clockStatus !== 'locked' ? 'unavailable' : 'authoritative', paused: !position.playing, reason: position.clockSource === 'external' && position.clockStatus !== 'locked' ? 'Selected MIDI clock phase is ' + (position.clockStatus || 'unobserved') + '.' : null }) : null;
    clockStatus.dataset.axisDomain = 'musical-beat'; clockStatus.tabIndex = 0;
    clockStatus.title = axis ? `${meter.beats}/${meter.unit} · bar : denominator-note beat · ${position.beat} quarters · ` + formatAxisDescriptor(axis).details : 'Musical position unavailable';
    clockStatus.setAttribute('aria-description', clockStatus.title);
    clockHealth.textContent = position.clockSource === 'external' ? `MIDI clock · ${position.clockStatus}` : 'Internal clock';
    for (const [control, value] of [[linked, position.linked], [speedMode, position.speedMode], [clock, position.clockSource]]) controlTree.update(control, value, { identity: getDocumentIdentity() });
  };
  const transportSurface = displayScheduler.register({ id: 'workstation-transport', element: transport, intervalMs: 50, write: (_measured, packet) => paintTransport(packet.value) });
  const resizeObserver = typeof window.ResizeObserver === 'function' ? new window.ResizeObserver(() => layoutSurface.invalidate()) : null;
  resizeObserver?.observe(stage); on(window, 'resize', () => layoutSurface.invalidate());
  const commandDispatcher = getProcgenCommandDispatcher({ document, window });
  const commandContext = () => { const world = getRuntime?.()?.world; return { project: new WeakRef(getProject()), laneId: state.laneId, slot: state.slot, step: state.step, tab: state.tab,
    world: world ? new WeakRef(world) : null, generation: world?.generation }; };
  const commandCurrent = context => !disposed && context.project.deref() === getProject() && context.laneId === state.laneId && context.slot === state.slot &&
    context.step === state.step && context.tab === state.tab && (!context.world || context.world.deref() !== undefined) && context.world?.deref() === (getRuntime?.()?.world || undefined) && context.generation === getRuntime?.()?.world?.generation;
  const patternReady = () => !stageActive && selected().mode === 'pattern' && !!selected().patterns[state.slot]?.steps[state.step];
  const bindingDefaults = { undo: ['Ctrl+KeyZ', 'Meta+KeyZ'], redo: ['Ctrl+Shift+KeyZ', 'Meta+Shift+KeyZ', 'Ctrl+KeyY', 'Meta+KeyY'],
    copy: ['Ctrl+KeyC', 'Meta+KeyC'], paste: ['Ctrl+KeyV', 'Meta+KeyV'] };
  /** @type {import('./ProcgenWorkstationViewContracts.js').WorkstationViewCommand[]} */
  const commands = ['undo', 'redo', 'copy', 'paste'].map(action => ({ id: 'workstation.' + action, label: ({ undo: 'Undo the last edit', redo: 'Redo the last edit', copy: 'Copy the selected pattern', paste: 'Paste into the selected pattern' })[action],
    contexts: [action === 'undo' || action === 'redo' ? 'project-history' : 'optional-pattern'], bindings: bindingDefaults[action],
    enabled: () => canCommand(action) && (['undo', 'redo'].includes(action) || patternReady()), execute: () => handlers[action]?.() }));
  commands.push({ id: 'pattern.clearStep', label: 'Clear the selected step', contexts: ['optional-pattern'], bindings: ['Delete', 'Backspace'],
    enabled: () => patternReady() && state.tab === 'Step', execute: () => changeStep({ enabled: false }) });
  const stepNavigation = /** @type {Array<[string, number]>} */ ([['ArrowLeft', -1], ['ArrowRight', 1]]);
  for (const [key, direction] of stepNavigation) commands.push({ id: 'pattern.' + (direction < 0 ? 'previousStep' : 'nextStep'),
    label: direction < 0 ? 'Select the previous step' : 'Select the next step', contexts: ['optional-pattern'], bindings: [key], repeat: true, enabled: patternReady,
    execute: () => { const length = selected().patterns[state.slot].length; state.step = (state.step + length + direction) % length; state.tab = 'Step'; render(); } });
  for (const [action, label] of [['openSoundLibrary', 'Open the sound library'], ['openShapeFoundry', 'Open Shape Foundry'],
    ['openAcousticFields', 'Edit acoustic fields and audio listener'], ['openPhysicalAuthoring', 'Open physical authoring'], ['openPhysicalMappings', 'Edit physical parameter mappings'], ['openPhysicalJunctions', 'Inspect physical junctions'], ['openPhysicalScene', 'Open physical scene and cargo authoring'],
    ['openMasterCapture', 'Record the browser master'], ['openPrelistenMonitor', 'Open Prelisten routing'], ['save', 'Save the current project'], ['load', 'Open a saved project'], ['export', 'Prepare a performance file']]) {
    commands.push({ id: 'workstation.' + action, label, contexts: ['selected-lane'], enabled: () => canCommand(action), execute: () => action === 'load' ? handlers.load?.({ review: true }) : handlers[action]?.() });
  }
  commands.push({ id: 'workstation.import', label: 'Import a performance file', contexts: ['project'], enabled: () => canCommand('import'), execute: () => importInput.click() });
  commands.push({ id: 'workstation.contextHelp', label: 'Physical music concepts and current shortcuts', contexts: ['selected-lane'], enabled: () => !stageActive, execute: () => openPhysicalHelp('contact') },
    { id: 'workstation.whyNoSound', label: 'Why no sound? Explain the selected cause', contexts: ['selected-lane'], enabled: () => !stageActive, execute: () => openPhysicalHelp('evidence') });
  commands.push({ id: 'workstation.inspectLane', label: 'Inspect the selected lane in the instrument dock', contexts: ['selected-lane'], enabled: () => !stageActive, execute: () => dock.open() },
    { id: 'workstation.perform', label: 'Return to performance and close the instrument dock', contexts: ['selected-lane'], enabled: () => !stageActive, execute: () => dock.choose('perform') });
  const commandRegistration = commandDispatcher.register({ commands, priority: 100, getContext: commandContext, isCurrent: commandCurrent,
    accepts: (_event, input) => !projectList.open && (!input.interactive || input.path.some(target => target?.classList?.contains('studio-cell'))) && !input.path.some(target => target?.id === 'gameCanvas'),
    onError: error => { setStatus(error.message); } });
  const outputCommandRegistration = commandDispatcher.register({ priority: 200, isCurrent: () => !disposed,
    commands: [['panicOutput', 'Panic: release musical output'], ['stopOutput', 'Stop musical output']].map(([action, label]) => ({
      id: 'workstation.' + action, label, contexts: ['musical-output'], bindings: [], emergency: true,
      enabled: () => canCommand(action), execute: () => handlers[action]?.() })), onError: error => { setStatus(error.message); } });
  const commandPalette = createProcgenCommandPalette({ document, dispatcher: commandDispatcher, getScopeLabel: () => 'Selected lane: ' + (selected().name || selected().id),
    onStatus: message => { setStatus(message); } });
  fullscreenMenu.append(button('Commands…', () => commandPalette.open(), 'Find a desktop action and inspect its actual shortcuts'));
  fullscreenMenu.append(button('Physical music help…', () => openPhysicalHelp('contact')),
    button('Why no sound?', () => openPhysicalHelp('evidence'), 'Inspect the selected cause, mapping, intent, output and monitor evidence'));
  fullscreenMenu.append(button('Inspect world selection', () => { state.tab = 'Selection'; if (dock.visible()) render(); else dock.open(); }, 'Read selected actors and physical objects without changing their world'));

  const setupMusic = node('div', null, 'studio-setup-music'); setupMusic.setAttribute('role', 'group'); setupMusic.setAttribute('aria-label', 'Musical setup');
  const setupMusicalFields = [speedMode.parentElement, linked.parentElement, root.parentElement, scale.parentElement, clock.parentElement, clockHealth];
  for (const field of setupMusicalFields) setupMusic.append(field);
  const workspaceField = node('label', null, 'studio-menu-field'); workspaceField.append(node('span', 'Workspace mode'), dock.mode);
  motionControl = select([['system', 'System preference'], ['reduce', 'Reduced motion'], ['freeze', 'Freeze decorative motion']], state.motionMode, mode => {
    state.motionMode = mode; motionPolicy?.configure({ mode }); paintMotion(); handlers.preferences?.();
  }, 'Instrument motion');
  motionStatus = node('output', null, 'studio-motion-status'); motionStatus.setAttribute('aria-live', 'polite');
  const motionField = node('label', null, 'studio-menu-field'); motionField.append(node('span', 'Motion'), motionControl, motionStatus); paintMotion();
  const worldControls = topbar.querySelector('.procgen-world-controls');
  const chrome = createWorkstationChrome({ document, window, topbar, footer, health: operationalView.element, viewMenu: fullscreenMenu,
    setupFields: [worldControls, byId('procgenAudioControls'), audioSettings.element, setupMusic, topbar.querySelector('.procgen-status-strip')],
    viewFields: [layoutMode.parentElement, workspaceField, motionField, byId('procgenFollow')?.parentElement, byId('procgenHelp')], stageRestricted: [worldControls, setupMusic] });
  fullscreenSummary.textContent = 'View'; fullscreenSummary.setAttribute('aria-label', 'View actions');

  let stageFocus = null; const stageHidden = new Map();
  const setStageMode = enabled => {
    if (stageActive === !!enabled || disposed) return; stageActive = !!enabled;
    shell.dataset.stageMode = String(stageActive); presentationRoot.dataset.stageMode = String(stageActive); cueStrip.hidden = !stageActive;
    stageModeButton.textContent = stageActive ? 'Exit stage' : 'Stage'; stageModeButton.setAttribute('aria-label', stageActive ? 'Exit stage' : 'Stage mode'); stageModeButton.setAttribute('aria-pressed', String(stageActive));
    if (stageActive) {
      cancelPresentationGestures('stage-mode');
      const rail = footer.querySelector('.studio-prelisten');
      if (rail) { stageMonitor.append(rail); stageMonitor.open = true; }
      stageFocus = document.activeElement;
      const roots = [inspector, footer, panel, grid, dock.toggle, dock.mode, root.parentElement, scale.parentElement, clock.parentElement, layoutMode.parentElement,
        ...topbar.querySelectorAll('.procgen-world-controls'), byId('procgenOutput')?.parentElement, byId('procgenMidiDevice')];
      for (const element of roots) if (element && !stageHidden.has(element)) { stageHidden.set(element, { hidden: element.hidden, inert: element.inert }); element.hidden = true; element.inert = true; }
      stopOutput.focus();
    } else {
      const rail = stageMonitor.querySelector('.studio-prelisten');
      if (rail) footer.append(rail);
      stageMonitor.open = false;
      for (const [element, previous] of stageHidden) { element.hidden = previous.hidden; element.inert = previous.inert; } stageHidden.clear(); stageFocus?.focus?.(); stageFocus = null; }
    chrome.stage(stageActive); dock.update(); reflowGeometry();
  };
  const sceneCue = (value, current, active = stageActive, output = null) => {
    currentCue.textContent = 'CURRENT · ' + (current?.title || 'Physical world'); nextCue.textContent = 'NEXT · ' + (value?.selection?.title || 'No candidate');
    cueTakeOver.hidden = !active || !output?.canTakeOver;
    cuePlay.disabled = !active || !!output?.unavailable;
    cueGo.disabled = cuePlay.disabled || value?.canApply !== true;
    cueState.textContent = output?.message || value?.error?.message || (value?.stoppingPreview ? 'Stopping private rehearsal' : value?.prepared && !value.canApply ? 'Base changed · prepare again' : value?.phase === 'ready' ? 'Prepared stopped replacement · starts paused' : value?.phase || 'No prepared scene');
    sceneControls.refresh();
  };
  const sceneControls = createPerformanceSceneControlView({ document, parent: presentationRoot, displayScheduler,
    getScene: () => getProject().procgen.sceneOrigin?.manifest || null, getWorld: () => getRuntime()?.world || null,
    performReleaseGesture: gesture => handlers.performReleaseGesture(gesture), performCavityEdit: input => handlers.performCavityEdit(input), requestJunction: (...args) => handlers.requestJunction(...args), onStatus: text => { setStatus(text); },
    getSceneFocusState: id => readSceneFocusControl(getProject(), id), performSceneFocus: input => handlers.performSceneFocus(input),
    getSceneAcousticState: id => readSceneAcousticControl(getProject(), id), performSceneAcoustic: input => handlers.performSceneAcoustic(input),
    getSceneMacroState: id => readSceneMacroControl(getProject(), id), performSceneMacro: input => handlers.performSceneMacro(input),
    openControl: (control, scene) => {
      if (control.target.startsWith('family-room:circuit;')) return handlers.openQuarryEcho?.({ family: 'circuit', sourceLabel: scene.title });
      if (control.target.startsWith('effect-macro:THROW;') || control.target.startsWith('quarry-echo:')) return handlers.openQuarryEcho?.();
      if (control.target.startsWith('cross-excitation:')) return handlers.openCrossExcitation?.();
      if (control.target.startsWith('sound-library:')) { if (stageActive) { setStatus('Exit stage to choose the selected lane’s material or instrument.'); return; } return handlers.openSoundLibrary?.(); }
      if (control.target.startsWith('acoustic-map:')) return handlers.openAcousticFields?.();
      if (control.target.startsWith('scene-browser:')) return handlers.scenes?.();
      if (control.target.startsWith('release-gesture:')) return handlers.openReleaseGestures?.();
      if (control.target.startsWith('physical-authoring:terrain-edit')) return handlers.openPhysicalAuthoring?.();
      if (control.target.startsWith('patch-macro:')) {
        if (stageActive) { setStatus('Exit stage to open the lane macro editor.'); return; }
        const macroId = control.target.split(';')[0].slice('patch-macro:'.length), lane = getProject().procgen.lanes.find(lane => scene.patchRefs.some(patch => patch.laneId === lane.id) && getSupportedInstrumentDefinition(lane.instrumentRef)?.macros?.some(macro => macro.id === macroId));
        if (!lane) throw new Error('This score macro is unavailable in the current lane instruments.'); state.laneId = lane.id; state.tab = 'Lane'; dock.open(); render(); return;
      }
      return handlers.openPhysicalScene?.();
    } });
  const api = { stageMonitor, render, patchStep, patchProject, layout, dock, revealLane, laneNavigator: () => navigator.summary(state.laneId, getArmedLaneIds()), refreshLaneNavigation: () => { if (!disposed) laneNavigator.update(getDocumentIdentity()); }, openInspector: () => { if (dock.visible()) render(); else dock.open(); }, focusOfferedFit: () => timbreTuningView?.focusFit(), revealGlobalControl: element => chrome.reveal(element), viewSession: viewLease, stageMode: setStageMode, sceneCue, renderInspector: render, requestProjectName: nameDialog.request, pendingDraftState, restoreReplacementFocus, canReviewReplacement: hostDialog => ![...document.querySelectorAll('dialog[open]')].some(dialog => dialog !== projectList && dialog !== hostDialog && !replacementDialog.owns(dialog)), requestReplacementReview: options => replacementDialog.request({ ...options, hostDialog: options.hostDialog?.open ? options.hostDialog : projectList.open ? projectList : null, parkHost: options.parkHost || (() => { if (pickerOwner && projectList.open) { parkedPickerOwner = pickerOwner; pendingPickerCloses++; projectList.close(); } }) }), retireProjectPicker: (cancel = false) => retirePicker(pickerOwner, { cancel, close: true }), showProjects, showProjectPage, macroState: () => macroSurface.invalidate(), displayScheduler, status: setStatus, noticeState: noticeView.snapshot, operationReceipt: noticeView.operation,
    navigationDiagnostics() { const organization = navigationMetadata.getState(); return { ...navigator.summary(state.laneId, getArmedLaneIds()), mountedHeads: laneMixControls.size, mountedPans: lanePanControls.size, mountedDisplays: laneDisplays.size,
      retainedDrafts: retainedLaneDrafts.size, navigation: navigator.diagnostics(), organization: { groups: organization.groups.length, pinned: organization.pinned.length, undo: organization.undoCount, redo: organization.redoCount, retainedBytes: organization.retainedBytes, dropped: organization.dropped, projection: navigationMetadata.diagnostics() } }; },
    offerLegacyConversion(report, convert) {
      legacyNotice.replaceChildren(node('span', `Previous setup uses legacy phrases. Physical conversion will discard ${report.discardedEnabledSteps} enabled steps across ${report.laneCount} lanes.`),
        button('Convert previous setup', () => convert?.(), 'Replace the previous setup with a physical instrument graph'));
      legacyNotice.hidden = false;
    },
    clearLegacyConversion() { legacyNotice.hidden = true; legacyNotice.replaceChildren(); },
    displayState(receipt) {
      const current = receipt?.state || 'unavailable';
      displayStatus.textContent = `Display ${current}${receipt?.reason ? `: ${receipt.reason}` : ''}`;
      displayStatus.dataset.state = current;
      displayStatus.classList.toggle('visually-hidden', current === 'ready');
      retryDisplay.hidden = !['lost', 'unavailable'].includes(current);
    },
    revealPreparedExport() {
      exportDesk.open = true; exportDesk.scrollIntoView?.({ block: 'nearest' });
      (savePrepared.disabled ? retryExport : savePrepared).focus?.({ preventScroll: true });
    },
    chooseMidiExportRoute(routes, { evidence, signal, isCurrent, selection = 'output-id', scope = 'output' }) {
      signal?.throwIfAborted();
      if (disposed || !isCurrent()) return Promise.reject(new Error('The recorded MIDI source is no longer available.'));
      if (!Array.isArray(routes) || routes.length < 2 || routes.length > 4096) return Promise.reject(new Error('A bounded recorded-output choice is required.'));
      finishExportRouteChoice(exportRouteChoice, new Error('A newer MIDI output selection replaced this request.'));
      return new Promise((resolve, reject) => {
        const owner = { resolve, reject, signal, isCurrent, selection, scope, page: 0, routes: routes.map((route, index) => ({ ...route, ordinal: index + 1, search: (String(route.outputId) + ' ' + (route.connectionEpoch ?? '') + ' ' + (route.routeRevision ?? '')).toLowerCase() })) };
        owner.abort = () => finishExportRouteChoice(owner, signal.reason || new Error('MIDI export canceled.'));
        exportRouteChoice = owner; signal?.addEventListener('abort', owner.abort, { once: true });
        exportRouteFilter.value = ''; exportRouteField.hidden = false; exportDesk.hidden = false; exportDesk.open = true;
        exportRouteLegend.textContent = scope === 'clock-epoch' ? 'Choose captured clock epoch' : 'Choose recorded output';
        exportRouteCancel.textContent = scope === 'clock-epoch' ? 'Cancel clock epoch choice' : 'Cancel output choice';
        exportRoutePrevious.textContent = scope === 'clock-epoch' ? 'Previous clock epochs' : 'Previous recorded outputs';
        exportRouteNext.textContent = scope === 'clock-epoch' ? 'Next clock epochs' : 'Next recorded outputs';
        exportRouteFilter.setAttribute('aria-label', scope === 'clock-epoch' ? 'Find captured clock epoch' : 'Find recorded MIDI output');
        exportRouteFilter.placeholder = scope === 'clock-epoch' ? 'Find captured clock epoch' : 'Find recorded MIDI output';
        exportRouteHelp.textContent = scope === 'clock-epoch' ? 'One file uses one captured score origin. Only closed clock epochs are eligible. Pickups and releases within an epoch require an explicit derived crop.' : (evidence === 'api-accepted' ? 'Recorded output accepted by MIDI APIs.' : 'Authored MIDI intent; no receiver submission is claimed.') +
          ' Files keep known output connections and route revisions separate. Unrecorded connection identity remains unverified. Import each file onto its corresponding output; original channel numbers are retained.';
        paintExportRoutes(); exportRouteFilter.focus({ preventScroll: true });
      });
    },
    exportState(artifact, delivery, preparation = null, manifest = null) {
      const ready = !!artifact?.retained && Date.now() < artifact.expiresAt;
      const writing = ['writing', 'selecting'].includes(delivery?.state);
      midiExportSource.disabled = midiExportPlacement.disabled = recordedLayout.disabled = clipExportTempo.disabled = midiLayout.disabled = midiMode.disabled = physicalMidiProgram.disabled = !!preparation;
      syncMidiCrop(!!preparation);
      if (preparation) deriveMidiCrop.checked = false;
      saveClipManifest.disabled = !manifest?.retained || Date.now() >= manifest.expiresAt || !!preparation;
      exportDesk.hidden = !preparation && !artifact?.retained && !delivery?.errorKind && !['writing', 'failed', 'interrupted', 'canceled'].includes(delivery?.state);
      retryExport.disabled = !ready || writing || !artifact.deliveryModes?.includes('anchor');
      savePrepared.disabled = !ready || writing || typeof window.showSaveFilePicker !== 'function';
      cancelDelivery.disabled = !writing && !preparation; cancelDelivery.textContent = preparation ? 'Cancel preparation' : 'Cancel delivery'; discardPrepared.disabled = !artifact?.retained && !preparation;
      const size = artifact?.byteLength == null ? artifact?.streamingEstimate == null ? 'size pending' :
        `about ${artifact.streamingEstimate.toLocaleString()} bytes` : `${artifact.byteLength.toLocaleString()} bytes`;
      exportSummary.textContent = preparation ? preparation.kind === 'causal-take' ? 'Preparing causal take archive' : 'Preparing MIDI performance' : artifact ? `${artifact.suggestedFilename} · ${size}${ready ? '' : ' · expired'}` : 'No prepared file';
      exportDetails.textContent = preparation ? `${preparation.phase} · ${preparation.completedUnits.toLocaleString()}${preparation.totalUnits == null ? '' : ' / ' + preparation.totalUnits.toLocaleString()}` : artifact ? `Source ${artifact.immutableSourceRef} · ${artifact.formatVersion} · SHA-256 ${artifact.sha256 || artifact.digestState}` +
        `${artifact.coverageLossReportRef ? ` · coverage ${artifact.coverageLossReportRef}` : ''} · Delivery ${delivery?.state || 'ready'}` :
        'Choose Export or MIDI to prepare a file.';
      if (artifact?.retained || preparation) exportDesk.open = true;
    },
    storage({ dirty, savedAt, error, recovery }) {
      refreshProjectStatus();
      storageStatus.textContent = error ? 'Save failed · Export' : dirty ? 'Unsaved' : 'Saved';
      storageStatus.dataset.state = error ? 'error' : dirty ? 'dirty' : 'saved';
      storageStatus.title = error?.message || (savedAt ? 'Last saved ' + new Date(savedAt).toLocaleString() : 'No saved project yet');
      const state = recovery?.state || 'unsaved';
      recoveryStatus.textContent = `Recovery ${state}`;
      recoveryStatus.dataset.state = state;
      recoveryStatus.title = recovery?.error?.message || (recovery?.durableRevision >= 0
        ? `Last durable edit revision ${recovery.durableRevision}, world tick ${recovery.durableTick ?? 'unknown'}` : 'No recovery checkpoint yet');
    },
    launched,
    presentOutputLabel: label => operationalView.presentOutputLabel(label),
    refreshOperational: () => { operationalSurface.invalidate(); laneMixSurface.invalidate(); },
    refreshLaneDisplays: () => laneMixSurface.invalidate(),
    transport(position) {
      state.beat = position.beat;
      operationalSurface.invalidate(); transportSurface.publish(Object.freeze({ documentIdentity: getDocumentIdentity(), beat: position.beat, bpm: position.bpm, baseBpm: position.baseBpm, gameSpeed: position.gameSpeed, clockSource: position.clockSource,
        clockStatus: position.clockStatus, playing: position.playing, linked: position.linked, speedMode: position.speedMode })); frame(position.beat);
    },
    recording(value, midiState = null) {
      validateExportRouteChoice();
      laneNavigator.update(getDocumentIdentity());
      if (midiState) { midiRouteState = midiState; midiSurface.invalidate(); }
      state.recording = !!value;
      records.setAttribute('aria-pressed', String(value));
      clearRecords.disabled = !!value || !midiState?.recordedEvents;
      const foreign = midiState?.foreignRecording;
      const partial = midiState?.recordingComplete === false;
      records.textContent = foreign ? '● Retained MIDI' : partial ? '● Partial take' : '● Record';
      records.title = foreign ? 'MIDI from an earlier project state is retained. Export it or clear the recording before starting another.' : partial ? `Recording incomplete: ${midiState.incompleteReason}. Export labels the partial window.`
        : midiState?.recordingPressure >= 0.8 ? `Recording storage ${Math.round(midiState.recordingPressure * 100)}% full.`
          : 'Record MIDI input into the selected phrase';
      records.dataset.state = foreign ? 'previous' : partial ? 'partial' : midiState?.recordingPressure >= 0.8 ? 'near-cap' : value ? 'recording' : 'idle';
    },
    morphController(event) { patchMorphView?.observe(event); },
    disconnectMorphController() { patchMorphView?.disconnect(); },
    midi(text) { state.lastMidi = text; midiSurface.invalidate(); },
    dispose() {
      audioSettings.dispose(); midiRouteView?.dispose(); midiRouteView = null;
      patchMorphView?.dispose(); patchMorphView = null;
      variationsView?.dispose(); variationsView = null;
      if (stageActive) setStageMode(false);
      if (retirement.getReceipt()) return retirement.getReceipt(); disposed = true; retireMotion();
      finishExportRouteChoice(exportRouteChoice, new Error('The MIDI export view retired.'));
      if (mountedViews.get(canvas) === api) mountedViews.delete(canvas);
      return retirement.retire([
        { name: 'project-picker', run: () => retirePicker(pickerOwner, { cancel: true, close: true }) }, { name: 'fullscreen', run: () => fullscreenSession.dispose() },
        { name: 'geometry-subscription', run: () => geometryUnsubscribe?.() }, { name: 'geometry-transition', run: () => { geometryRelease?.(); state.presentationTransition = false; } },
        { name: 'modal-output-safety', run: () => modalSafety.dispose() }, { name: 'operational-view', run: () => operationalView.dispose() }, { name: 'notice-view', run: () => noticeView.dispose() }, { name: 'keyed-controls', run: () => { controlTree.dispose(); parameterCache.clear(); } }, { name: 'desktop-commands', run: () => { commandPalette.dispose(); outputCommandRegistration.dispose(); commandRegistration.dispose(); commandControls.clear(); } }, { name: 'resize-observer', run: () => resizeObserver?.disconnect() }, { name: 'name-dialog', run: () => nameDialog.dispose() }, { name: 'replacement-dialog', run: () => replacementDialog.dispose() }, { name: 'parameter-gestures', run: () => { stroke?.lease.cancel('disposed'); for (const control of parameterControls.splice(0)) control.dispose(); } },
        { name: 'workstation-chrome', run: () => chrome.dispose() }, { name: 'instrument-dock', run: () => dock.dispose() }, { name: 'curve-editors', run: () => { for (const entry of curveEditors.values()) entry.control.dispose(); curveEditors.clear(); } },
        { name: 'lane-navigator', run: () => laneNavigator.dispose() },
        { name: 'lane-organization', run: () => { laneGroups.dispose(); navigationMetadata.dispose(); } },
        { name: 'lane-mix-controls', run: () => { for (const control of [...laneMixControls.values(), ...lanePanControls.values()]) control.dispose(); laneMixControls.clear(); lanePanControls.clear(); retainedLaneDrafts.clear(); } },
        { name: 'lane-meter', run: () => { meterSurface.dispose(); releaseMeter(); } },
        { name: 'lane-displays', run: () => { for (const display of laneDisplays.values()) display.dispose(); laneDisplays.clear(); laneDisplayPages.clear(); laneDisplayDialog.close(); laneDisplayDialog.remove(); } },
        { name: 'physical-context-help', run: () => physicalHelp?.dispose() },
        { name: 'world-acoustic-overlay', run: () => acousticOverlay.dispose() },
        { name: 'causal-visual-view', run: () => causalView.dispose() },
        { name: 'physical-history-view', run: () => physicalHistoryView?.dispose() },
        { name: 'physical-compose-view', run: () => composeView?.dispose() },
        { name: 'physical-counterfactual-view', run: () => counterfactualView?.dispose() },
        { name: 'spectrum-tuning-view', run: () => timbreTuningView?.dispose() },
        { name: 'worker-simulation-preview', run: () => simulationPreview?.dispose() },
        { name: 'physical-harmony-view', run: () => { handlers.closeHarmony?.(); return harmonyView?.dispose(); } },
        { name: 'current-score-controls', run: () => sceneControls.dispose() },
        { name: 'display-scheduler', run: () => displayScheduler.dispose() },
        { name: 'renderer', run: detachRenderer }, ...listeners.map((unlisten, index) => ({ name: 'view-listener-' + index, run: unlisten })),
        { name: 'canvas', run: () => { if (canvasParent) canvasParent.insertBefore(canvas, canvasSibling?.parentNode === canvasParent ? canvasSibling : null); } },
        ...[projectList, cueStrip, shell, footer, transport, heading].map((element, index) => ({ name: 'view-element-' + index, run: () => element.remove() })),
        { name: 'legacy-panel', run: () => { if (panelParent) panelParent.insertBefore(panel, panelSibling?.parentNode === panelParent ? panelSibling : null); } },
        { name: 'topbar', run: () => topbarParent.insertBefore(topbar, topbarSibling?.parentNode === topbarParent ? topbarSibling : null) },
        { name: 'presentation-root', run: () => presentationRoot.remove() }
      ]);
    },
    getProjection: () => projection,
    getFullscreenState: () => fullscreenSession.getState()
  };
  mountedViews.set(canvas, api); return api;
}
export { createProcgenWorkstationView };
