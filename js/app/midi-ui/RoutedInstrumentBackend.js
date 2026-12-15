import { validateAcousticMaterialSelection } from '../../midi/content/AcousticMaterialSelection.js';
import { materialArticulationControls } from '../../midi/content/MaterialPalette.js';
import { validateObservedMaterialResponse } from '../../midi/content/MaterialResponseMap.js';
import { createRoutedInstrumentContinuation } from './RoutedInstrumentContinuation.js';
import { validateInstrumentSwitchPolicy, instrumentSwitchFidelity } from '../../midi/content/InstrumentSwitchPolicy.js';
import { createInstrumentExecutionLifecycle } from './InstrumentExecutionLifecycle.js';
import { createProcgenRetirementScope } from '../procgen/ProcgenRetirement.js';
import { createOwnedResourceReservation } from '../resources/OwnedResourceReservation.js';

const reject = reason => Object.freeze({ status: 'rejected', reason, stage: 'none' });
const keyFor = (epoch, voiceId) => JSON.stringify([epoch, voiceId]);
const validLane = lane => typeof lane === 'string' && lane.length > 0 && lane.length <= 160;
let nextRouter = 0;

export function createRoutedInstrumentBackend({ defaultBackend, getContext, getGeneration, resolveLane = value => String(value), maxChildren = 17, maxVoices = 512,
  defaultReleaseSeconds = null, defaultOneShotTailSeconds = null, maxLanes = 1024, resourceBudget = null, requiredInstrumentKey = () => null, getLaneMix = () => ({ gain: 1, pan: 0 }), getPerformanceControls = () => null, resolveSharedTopologyBody = null, resolveMaterialVariant = null, onTopologyBody = null } = {}) {
  if (!defaultBackend?.registerExecution || !defaultBackend?.inspectExecution || typeof getContext !== 'function' || typeof getGeneration !== 'function' || typeof resolveLane !== 'function' ||
      !Number.isInteger(maxChildren) || maxChildren < 2 || maxChildren > 65 || !Number.isInteger(maxVoices) || maxVoices < 1 || maxVoices > 2048 ||
      !Number.isSafeInteger(maxLanes) || maxLanes < 1 || maxLanes > 1024 || typeof requiredInstrumentKey !== 'function' || [getPerformanceControls, resolveSharedTopologyBody, resolveMaterialVariant, onTopologyBody].some(callback => callback != null && typeof callback !== 'function')) throw new TypeError('Invalid routed instrument owner.');
  if ([defaultReleaseSeconds, defaultOneShotTailSeconds].some(value => value != null && (!Number.isFinite(value) || value < 0 || value > 4))) throw new TypeError('Invalid default release policy.');
  const defaults = { key: 'default', backend: defaultBackend, retirement: null, assignedLanes: 0, releaseSeconds: defaultReleaseSeconds, oneShotTailSeconds: defaultOneShotTailSeconds },
    children = new Map([['default', defaults]]), assignments = new Map(), assignmentVersions = new Map(), executions = new Map(), voices = new Map(), switches = new Map();
  const retirement = createProcgenRetirementScope(), displayObservers = new Set();
  const metadata = createOwnedResourceReservation({ budget: resourceBudget, owner: 'routed-instruments-' + (++nextRouter), kind: 'routed-instrument-metadata', category: 'audio', bytes: 4096 });
  const metadataBytes = ({ lanes = 0, renderers = 0, voices: extraVoices = 0, epochs = 0, displays = 0 } = {}) => 4096 +
    (assignments.size + lanes) * 512 + (children.size + renderers) * 17408 + (voices.size + extraVoices) * 4096 +
    (executions.size + epochs) * (maxChildren * 256 + 1024) + (displayObservers.size + displays) * (maxChildren * 128 + 1024);
  const reserveMetadata = extra => metadata.resize(metadataBytes(extra));
  let disposed = false, voiceCursor = voices.entries(), collected = 0, routeRevision = 0, assignmentSerial = 0, displayContext = null;
  const attachDisplay = (observer, child, handle) => {
    if (!observer.active || observer.children.has(child) || typeof child.backend.observeDisplaySamples !== 'function') return;
    try {
      const release = child.backend.observeDisplaySamples(observer.listener, { ...observer.options, execution: handle });
      if (typeof release !== 'function') throw new Error('Renderer display lease is unavailable.'); observer.children.set(child, release);
    } catch { observer.failures++; }
  };
  const stateFor = (child, execution, voiceId = null) => {
    try { const result = child.backend.inspectExecution(execution, voiceId); return result?.status === 'accepted' ? result : null; } catch { return null; }
  };
  const collectVoices = (limit = 16) => {
    const count = Math.min(limit, voices.size);
    for (let index = 0; index < count && voices.size; index++) {
      let item = voiceCursor.next(); if (item.done) { voiceCursor = voices.entries(); item = voiceCursor.next(); if (item.done) break; }
      const [key, voice] = item.value;
      if (voice.prior?.length) voice.prior = voice.prior.filter(part => stateFor(part.child, part.execution, voice.voiceId)?.voiceSettled !== true);
      if (!voice.prior?.length && stateFor(voice.child, voice.execution, voice.voiceId)?.voiceSettled === true) { voices.delete(key); collected++; }
    }
  };
  const childSettled = child => {
    for (const execution of executions.values()) {
      const handle = execution.children.get(child);
      if (handle && stateFor(child, handle)?.settled !== true) return false;
    }
    return true;
  };
  const retireChild = child => {
    if (child.retirementScope) return child.retirementScope.getReceipt();
    child.retirementScope = createProcgenRetirementScope();
    const handles = [...executions.values()].filter(execution => execution.children.has(child));
    child.retirement = child.retirementScope.retire([
      ...[...displayObservers].filter(observer => observer.children.has(child)).map((observer, index) => ({ name: 'display-' + index, run: () => {
        const release = observer.children.get(child); release(); observer.children.delete(child);
      } })),
      ...handles.map((execution, index) => ({ name: 'execution-' + index, run: () => child.backend.retireExecution(execution.children.get(child)) })),
      { name: 'renderer', run: () => child.backend.dispose() }
    ]);
    const acknowledge = receipt => { if (receipt.outcome === 'complete') { children.delete(child.key); for (const execution of handles) execution.children.delete(child); } };
    acknowledge(child.retirement); if (child.retirement.state !== 'retired') child.retirement.completion.then(acknowledge);
    return child.retirement;
  };
  const collect = () => {
    const context = getContext(), frame = Math.ceil((context?.currentTime || 0) * (context?.sampleRate || 1));
    for (const [lane, plan] of switches) if (plan.accepted && frame >= plan.frame) { switches.delete(lane); plan.previousPin?.release(); }
    collectVoices();
    for (const child of children.values()) if (child !== defaults && !child.pins && !child.assignedLanes && !child.retirementScope && childSettled(child)) retireChild(child);
    if (!disposed && metadataBytes() < metadata.receipt().declaredBytes) reserveMetadata();
  };
  const executionFor = (child, epoch, generation) => {
    let execution = executions.get(epoch);
    if (!execution) { if (executions.size >= 64) return null; try { reserveMetadata({ epochs: 1 }); } catch { return null; }
      execution = { generation, children: new Map(), leaseUntil: null }; executions.set(epoch, execution); }
    if (execution.generation !== generation || child.retirementScope) return null;
    if (!execution.children.has(child)) {
      const registered = child.backend.registerExecution({ executionEpoch: epoch, generation }); if (registered?.status !== 'accepted') return null;
      if (execution.leaseUntil != null) {
        let accepted = false;
        try { accepted = child.backend.renewExecutionLease(generation, registered.execution, execution.leaseUntil)?.status === 'accepted'; }
        finally { if (!accepted) child.backend.retireExecution(registered.execution); }
        if (!accepted) return null;
      }
      execution.children.set(child, registered.execution);
      for (const observer of displayObservers) if (observer.active && observer.epoch === epoch) attachDisplay(observer, child, registered.execution);
    }
    return execution.children.get(child);
  };
  const realizeHeld = (child, voice, policy, frame) => {
    const execution = executionFor(child, voice.epoch, voice.intent.generation); if (!execution) throw new Error('The incoming held execution could not be admitted.');
    const controls = getPerformanceControls(voice.laneId, voice.sourceLaneId, voice.performanceIdentity) || { macros: {} };
    const performanceControls = { ...controls, macros: Object.fromEntries(Object.entries(controls.macros || {}).filter(([id]) => child.macroIds.includes(id))) };
    const intent = { ...voice.intent, expression: { ...voice.expression }, performanceControls, laneMix: getLaneMix(voice.laneId, voice.sourceLaneId), audioLaneId: voice.laneId,
      voiceTransition: policy.mode === 'crossfade-held' ? { kind: 'crossfade', seconds: policy.fadeSeconds, fromVoiceId: voice.voiceId } : null };
    const outcome = child.backend.begin(intent, frame, execution);
    if (outcome?.status !== 'accepted') throw Object.assign(new Error('Incoming held realization rejected: ' + (outcome?.reason || 'renderer-unavailable') +
      '. Keep the old patch or choose New notes only to avoid overlap.'), { code: outcome?.reason || 'switch-overlap-unavailable' });
    return { voice, execution, articulation: outcome.articulation || child, intent };
  };
  const publishHeld = (child, row, policy, frame) => {
    const voice = row.voice, prior = { child: voice.child, execution: voice.execution, articulation: voice.articulation, startFrame: voice.startFrame, untilFrame: frame };
    let outcome; try { outcome = prior.child.backend.end(voice.voiceId, { seconds: policy.fadeSeconds, transitionPolicy: 'crossfade' }, frame, prior.execution); }
    catch (error) { outcome = reject(error.code || 'outgoing-switch-release-failed'); }
    voice.prior.push(prior); voice.child = child; voice.execution = row.execution; voice.startFrame = frame; voice.articulation = row.articulation;
    voice.intent = row.intent; voice.performanceInput = JSON.stringify(row.intent.performanceControls?.macros || {});
    return outcome;
  };
  const begin = (intent, targetFrame, epoch) => {
    if (disposed) return reject('disposed');
    if (continuation.pending()) return reject('routing-restoration-pending');
    if (!Number.isSafeInteger(intent?.generation) || intent.generation < 0 || typeof intent.voiceId !== 'string' || !intent.voiceId || intent.voiceId.length > 512) return reject('invalid-intent');
    collectVoices();
    if (voices.size >= maxVoices) collectVoices(voices.size);
    if (voices.size >= maxVoices || voices.has(keyFor(epoch, intent?.voiceId))) return reject('routed-voice-capacity-or-duplicate');
    let lane; try { lane = resolveLane(intent.laneId); } catch { return reject('lane-unavailable'); }
    const assigned = assignments.get(lane), plan = switches.get(lane), beforeBoundary = plan?.accepted && targetFrame < plan.frame;
    let child = beforeBoundary ? plan.previous || defaults : assigned || defaults;
    let materialVariant = null;
    if (intent.materialState || intent.acousticMaterialState) {
      let material; try { if (intent.materialState) validateObservedMaterialResponse(intent.materialState); material = intent.acousticMaterialState ? validateAcousticMaterialSelection(intent.acousticMaterialState, { intent }) : validateObservedMaterialResponse(intent.materialState); } catch { return reject('invalid-material-source-evidence'); }
      if (material.worldId !== intent.worldId || material.generation !== intent.generation || material.actorId !== intent.actorId || !intent.sourceEventIds?.includes(material.sourceEventId) || switches.has(lane)) return reject('material-source-or-switch-unavailable');
      try { materialVariant = resolveMaterialVariant?.(intent, lane) || null; } catch { return reject('material-palette-unavailable'); }
      if (!materialVariant || materialVariant.patchId !== material.patchId || typeof materialVariant.key !== 'string' || typeof materialVariant.instrumentKey !== 'string') return reject('material-palette-not-prepared');
      child = children.get(materialVariant.key); if (!child || child.retirementScope || child.instrumentKey !== materialVariant.instrumentKey || child.assignedLanes <= 0 && !child.pins) return reject('material-body-not-prepared');
    }
    if (intent.spatialUnavailable) return reject(intent.spatialUnavailable);
    if (intent.spatialState && child.backend.capabilities?.worldSpatialControl !== true) return reject('world-spatial-renderer-unavailable');
    if (child.blocked) return reject(child.reason);
    let expected; try { expected = materialVariant?.instrumentKey || requiredInstrumentKey(lane, intent.laneId); } catch { return reject('lane-requirement-unavailable'); }
    if (expected && (beforeBoundary && !materialVariant ? assigned?.instrumentKey : child.instrumentKey || child.key) !== expected) return reject('pinned-instrument-not-prepared');
    let sharedBody = null;
    if (intent.topologyBinding && (intent.topologyBinding.bodyId !== child.bodyId || intent.topologyBinding.dampingMacroId && !child.macroIds?.includes(intent.topologyBinding.dampingMacroId))) {
      try { sharedBody = resolveSharedTopologyBody?.(intent, targetFrame); } catch {}
      if (!sharedBody || sharedBody.bodyId !== intent.topologyBinding.bodyId || sharedBody.boundTopologyRevision !== intent.topologyBinding.boundTopologyRevision || !Number.isSafeInteger(sharedBody.bodyRevision) || sharedBody.bodyRevision < 1 || !Number.isSafeInteger(sharedBody.ownerRouteRevision) || sharedBody.ownerRouteRevision < 0 || !/^[a-f0-9]{64}$/.test(sharedBody.graphDefinitionHash) || !/^[a-f0-9]{64}$/.test(sharedBody.bodyIdentityHash) || intent.topologyBinding.dampingMacroId) return reject('topology-body-or-macro-unavailable');
    }
    const execution = executionFor(child, epoch, intent.generation); if (!execution) return reject('renderer-execution-unavailable');
    try { reserveMetadata({ voices: 1 }); } catch { return reject('audio-resource-budget'); }
    const laneMix = getLaneMix(lane, intent.laneId); if (!laneMix) return reject('lane-unavailable');
    if (laneMix.muted || laneMix.soloSuppressed || laneMix.gain === 0) return reject(laneMix.muted ? 'lane-muted' : laneMix.soloSuppressed ? 'lane-solo-suppressed' : 'lane-zero-gain');
    const outcome = child.backend.begin({ ...intent, laneMix, audioLaneId: lane }, targetFrame, execution);
    if (outcome?.status === 'accepted') voices.set(keyFor(epoch, intent.voiceId), { child, execution, epoch, laneId: lane, sourceLaneId: intent.laneId, mix: laneMix, mixFault: false, voiceId: intent.voiceId, articulation: outcome.articulation || child, startFrame: targetFrame, intent, expression: { ...intent.expression }, observations: new Map(), prior: [], ended: false, performanceIdentity: Object.freeze({ worldId: intent.worldId, generation: intent.generation, actorId: intent.actorId, onsetId: intent.onsetId }), performanceInput: JSON.stringify(intent.performanceControls?.macros || {}) });
    if (outcome?.status === 'accepted' && beforeBoundary && plan.policy.mode !== 'new-notes-only') {
      try { const row = realizeHeld(plan.child, voices.get(keyFor(epoch, intent.voiceId)), plan.policy, plan.frame); const release = publishHeld(plan.child, row, plan.policy, plan.frame);
        if (release?.status !== 'accepted') return Object.freeze({ ...outcome, switchStatus: 'degraded', switchReason: release?.reason || 'outgoing-switch-release-failed' });
      } catch (error) { return Object.freeze({ ...outcome, switchStatus: 'degraded', switchReason: error.code || 'incoming-switch-overlap-rejected' }); }
    }
    if (sharedBody) try { onTopologyBody?.(Object.freeze({ status: outcome?.status || 'rejected', stage: 'shared-topology-body-excitation', intentId: intent.intentId, sourceEventIds: intent.sourceEventIds, generation: intent.generation, voiceId: intent.voiceId, targetFrame, topologyBody: Object.freeze({ ...sharedBody }), acousticReceipt: false })); } catch {}
    return child.realization && outcome?.status === 'accepted' ? Object.freeze({ ...outcome, soundRealization: child.realization }) : outcome;
  };
  const callPart = (voice, part, method, value, frame, rampSeconds) => {
    const renderer = part.child.backend;
    if (method === 'end' && value?.transitionPolicy !== 'crossfade' && part.articulation.releaseSeconds != null) value = { ...value, seconds: part.articulation.releaseSeconds,
      ...(value?.mode === 'one-shot' && value.durationSource !== 'physical-interval' && part.articulation.oneShotTailSeconds != null ? { tailSeconds: part.articulation.oneShotTailSeconds } : {}) };
    if (typeof renderer[method] !== 'function') return ['updatePhysical', 'updateCanonicalTravel', 'updateSampleTravel'].includes(method) ?
      Object.freeze({ status: 'accepted', stage: 'semantic-observation', outputRequested: false, reason: 'no-continuous-binding' }) : reject('held-control-unavailable');
    return renderer[method](voice.voiceId, value, method === 'end' ? frame : Math.max(frame, part.startFrame), part.execution, rampSeconds);
  };
  const voiceCall = (method, voiceId, value, frame, epoch, rampSeconds) => {
    if (disposed) return reject('disposed'); if (continuation.pending()) return reject('routing-restoration-pending'); const voice = voices.get(keyFor(epoch, voiceId));
    if (!voice) return reject('voice-unavailable');
    const outcome = callPart(voice, voice, method, value, frame, rampSeconds);
    const prior = (voice.prior || []).filter(part => frame < part.untilFrame && stateFor(part.child, part.execution, voiceId)?.voiceSettled !== true);
    const outcomes = prior.map(part => callPart(voice, part, method, value, frame, rampSeconds));
    if (outcome?.status === 'accepted') {
      if (method === 'end') voice.ended = true;
      else if (method === 'update') voice.expression = { ...voice.expression, ...value };
      else voice.observations.set(method, { value, rampSeconds });
    }
    return outcomes.some(row => row?.status !== 'accepted') ? Object.freeze({ ...outcome, status: 'degraded', reason: 'outgoing-switch-control-rejected', outgoing: Object.freeze(outcomes) }) : outcome;
  };
  const applyMix = (voice, frame, laneId = voice.laneId, sourceLaneId = voice.sourceLaneId) => {
    if (!Number.isSafeInteger(frame) || frame < 0) return reject('lane-mix-clock-unavailable');
    const mix = getLaneMix(laneId, sourceLaneId), transferred = laneId !== voice.laneId;
    if (voice.mixFault) return reject('lane-mix-owner-ended');
    if (!transferred && mix && ['gain', 'pan'].every(key => voice.mix?.[key] === mix[key])) { voice.mix = mix; voice.sourceLaneId = sourceLaneId; return { status: 'accepted', stage: 'unchanged' }; }
    frame = Math.max(frame, voice.mixFrame ?? 0);
    const parts = voice.prior?.length ? [voice,...voice.prior] : [voice];
    let outcome = null, failed = !mix;
    for (const part of parts) {
      if (stateFor(part.child,part.execution,voice.voiceId)?.voiceSettled === true) continue;
      const target = Math.max(frame,part.startFrame);
      let result;
      try { result = mix && part.child.backend.updateLaneMix?.(voice.voiceId, mix, target, part.execution, laneId); }
      catch { result = null; }
      if (part===voice) outcome=result;
      if (result?.status !== 'accepted') failed=true;
    }
    if (!failed) {
      voice.mix=mix; voice.laneId=laneId; voice.sourceLaneId=sourceLaneId; voice.mixFrame=frame;
      return outcome || {status:'accepted',stage:'tail-only'};
    }
    voice.mixFault = true;
    const terminations = parts.map(part=>{
      if (stateFor(part.child,part.execution,voice.voiceId)?.voiceSettled===true) return null;
      try { return part.child.backend.end(voice.voiceId, { seconds: 0.005, force: true }, frame, part.execution); }
      catch { return reject('lane-mix-cleanup-failed'); }
    });
    return { status: 'degraded', reason: mix ? 'lane-mix-failed-owner-ended' : 'lane-removed-owner-ended',
      termination:terminations[0], outgoing:Object.freeze(terminations.slice(1)) };
  };
  const synchronizeLaneMix = frame => {
    if (continuation.pending()) return reject('routing-restoration-pending');
    if (!Number.isSafeInteger(frame) || frame < 0 || disposed) return { status: 'rejected', reason: 'lane-mix-clock-unavailable' };
    collectVoices(maxVoices); const outcomes = [...voices.values()].map(voice => Object.freeze({ voiceId: voice.voiceId, laneId: voice.laneId, ...applyMix(voice, frame) }));
    return Object.freeze({ status: outcomes.every(value => value.status === 'accepted') ? 'accepted' : 'degraded', outcomes: Object.freeze(outcomes) });
  };
  const synchronizePerformance = frame => {
    if (continuation.pending()) return reject('routing-restoration-pending');
    if (!Number.isSafeInteger(frame) || frame < 0 || disposed) return reject('performance-clock-unavailable');
    collectVoices(maxVoices); const outcomes = [];
    for (const voice of voices.values()) {
      let input, expected; try { input = getPerformanceControls(voice.laneId, voice.sourceLaneId, voice.performanceIdentity); const material = voice.intent.acousticMaterialState || voice.intent.materialState; if (input && material) input = { ...input, macros: { ...materialArticulationControls(material), ...input.macros } }; expected = material ? voice.child.instrumentKey : requiredInstrumentKey(voice.laneId, voice.sourceLaneId); } catch { outcomes.push(Object.freeze({ laneId: voice.laneId, status: 'rejected', reason: 'performance-source-unavailable' })); continue; }
      if (input == null || expected && expected !== (voice.child.instrumentKey || voice.child.key)) continue;
      const key = JSON.stringify(input.macros || {}); if (key === voice.performanceInput) continue;
      let result; try { result = voice.child.backend.updatePerformance?.(voice.voiceId, input, Math.max(frame, voice.startFrame), voice.execution); } catch { result = null; }
      if (result?.status === 'accepted') { voice.performanceInput = key; voice.observations.set('updatePerformance', { value: input }); }
      outcomes.push(Object.freeze({ voiceId: voice.voiceId, laneId: voice.laneId, status: result?.status || 'rejected', stage: result?.stage || 'none', reason: result?.reason || (result ? null : 'held-performance-unavailable'), sequence: result?.sequence ?? null, acousticReceipt: false }));
    }
    return Object.freeze({ status: outcomes.every(value => value.status === 'accepted') ? 'accepted' : 'degraded', outcomes: Object.freeze(outcomes) });
  };
  const transferVoiceLane = (voiceId, laneId, frame, epoch) => {
    if (continuation.pending()) return reject('routing-restoration-pending');
    const voice = voices.get(keyFor(epoch, voiceId)); if (!voice) return reject('voice-unavailable');
    let resolved; try { resolved = resolveLane(laneId); } catch { return reject('lane-unavailable'); }
    if (!validLane(resolved)) return reject('lane-unavailable'); return applyMix(voice, frame, resolved, laneId);
  };
  const cancelGenerationWithReceipt = (generation, epoch, transport = null) => {
    const execution = executions.get(epoch), outcomes = [];
    const receipt = createProcgenRetirementScope().retire(execution && execution.generation === generation ? [...execution.children].map(([child, handle]) => ({ name: child.key, run: () => {
      const outcome = child.backend.cancelGenerationWithReceipt(generation, handle, transport); outcomes.push(outcome);
      return outcome?.retirement?.schema === 'lemmings-retirement/v1' ? outcome.retirement : outcome;
    } })) : []);
    return Object.freeze({ status: receipt.outcome === 'partial' ? 'degraded' : 'accepted', count: outcomes.reduce((sum, outcome) => sum + (outcome?.count || 0), 0), retirement: receipt });
  };
  const renewExecutionLease = (generation, epoch, until) => {
    if (continuation.pending()) return reject('routing-restoration-pending');
    if (disposed || !Number.isSafeInteger(generation) || generation < 0 || !Number.isSafeInteger(until) || until < 0) return reject('invalid-execution-lease');
    let execution = executions.get(epoch); if (!execution) { if (executions.size >= 64) return reject('execution-identity-capacity');
      try { reserveMetadata({ epochs: 1 }); } catch { return reject('audio-resource-budget'); }
      execution = { generation, children: new Map(), leaseUntil: null }; executions.set(epoch, execution); }
    if (execution.generation !== generation || execution.leaseUntil != null && until <= execution.leaseUntil) return reject('stale-execution-lease');
    const outcomes = [...execution.children].map(([child, handle]) => child.backend.renewExecutionLease(generation, handle, until));
    if (outcomes.some(outcome => outcome?.status !== 'accepted')) return reject('renderer-lease-rejected'); execution.leaseUntil = until; return Object.freeze({ status: 'accepted' });
  };
  const continuation = createRoutedInstrumentContinuation({ children, assignments, executions, voices, switches, getContext, executionFor, reserveMetadata, retireChild, collect, maxVoices, maxChildren, resourceBudget,
    getBindings: () => lifecycle.api.captureExecutionBindings(), retireExecution: execution => lifecycle.api.retireExecution(execution), isDisposed: () => disposed });
  const backend = { captureRoutingContinuation: continuation.capture, stageRoutingContinuation: continuation.stage, begin, transferVoiceLane, updateSpatial: (...args) => voiceCall('updateSpatial', ...args), updatePerformance: (...args) => voiceCall('updatePerformance', ...args), update: (...args) => voiceCall('update', ...args), updatePhysical: (...args) => voiceCall('updatePhysical', ...args), updateSamplePosition: (...args) => voiceCall('updateSamplePosition', ...args), updateSampleTravel: (...args) => voiceCall('updateSampleTravel', ...args), updateCanonicalTravel: (...args) => voiceCall('updateCanonicalTravel', ...args), end: (...args) => voiceCall('end', ...args), renewExecutionLease,
    setDisplayContext(value) {
      if (!value || typeof value.worldId !== 'string' || !Number.isSafeInteger(value.graphRevision) || value.graphRevision < 0 ||
          !Number.isSafeInteger(value.routeRevision) || value.routeRevision < 0) throw new TypeError('Invalid routed display context.');
      displayContext = Object.freeze({ worldId: value.worldId, graphRevision: value.graphRevision, routeRevision: value.routeRevision });
      for (const child of children.values()) { try { child.backend.setDisplayContext?.(displayContext); } catch { /* Display admission cannot affect sound routing. */ } }
    },
    observeDisplaySamples(listener, options = {}) {
      const epoch = options.identity?.executionEpoch, execution = executions.get(epoch);
      if (disposed || !execution || typeof listener !== 'function' || displayObservers.size >= 4 || execution.generation !== options.identity?.generation) throw new TypeError('Routed display observation is unavailable.');
      reserveMetadata({ displays: 1 });
      const observer = { epoch, listener, options, children: new Map(), active: true, failures: 0, retirement: createProcgenRetirementScope() };
      const release = () => {
        observer.active = false;
        const receipt = observer.retirement.retire([...observer.children].map(([child, stop]) => ({ name: child.key, run: stop })));
        if (receipt.outcome !== 'complete') throw Object.assign(new Error('Routed display retirement is incomplete.'), { retirement: receipt });
        observer.children.clear(); displayObservers.delete(observer);
      };
      observer.release = release; displayObservers.add(observer);
      for (const [child, handle] of execution.children) attachDisplay(observer, child, handle); return release;
    },
    cancelGenerationWithReceipt, cancelGeneration: (...args) => cancelGenerationWithReceipt(...args).count,
    capabilities: Object.freeze({ routedInstruments: true, independentSamePitch: true, ownedGates: true, renderAcknowledgment: false }),
    renderDiagnostics: (options = {}) => { collect(); return Object.freeze({ children: children.size, assignments: assignments.size, retainedVoices: voices.size, pendingSwitches: switches.size,
      maxLanes, maxChildren, maxVoices, metadata: metadata.receipt(), collectedVoices: collected, routeRevision, displayObservers: displayObservers.size, displayFailures: [...displayObservers].reduce((sum, observer) => sum + observer.failures, 0),
      unknownRetirement: [...children.values()].filter(child => child.retirement?.outcome === 'partial').length,
      renderers: Object.freeze([...children.values()].map(child => Object.freeze({ key: child.key, assignedLanes: child.assignedLanes, retirement: child.retirement?.outcome || null,
        soundRealization: child.realization || null, diagnostics: child.backend.renderDiagnostics(options) }))) }); },
    dispose: () => { disposed = true; let sources, routing; return retirement.retire([
      { name: 'routing-continuation', run: () => routing = continuation.dispose() },
      { name: 'owned-renderers', run: () => sources = createProcgenRetirementScope().retire([
        ...[...displayObservers].map((observer, index) => ({ name: 'display-' + index, run: observer.release })),
        ...[...children.values()].map(child => ({ name: child.key, run: () => retireChild(child) }))]) },
      { name: 'routing-metadata', run: async () => { await routing?.completion; if (routing?.outcome && routing.outcome !== 'complete') throw new Error('Restored routing still has unresolved ownership.'); await sources.completion; if (sources.outcome !== 'complete') throw new Error('Routed renderer metadata still has unresolved owners.');
        switches.clear(); assignments.clear(); assignmentVersions.clear(); voices.clear(); executions.clear(); displayObservers.clear(); metadata.release(); } }
    ]); }
  };
  const lifecycle = createInstrumentExecutionLifecycle(backend, { getContext, getGeneration,
    isSettled: epoch => { const execution = executions.get(epoch); return !execution || [...execution.children].every(([child, handle]) => stateFor(child, handle)?.settled === true); },
    isVoiceSettled: (voiceId, epoch) => { const voice = voices.get(keyFor(epoch, voiceId)); return !voice || [voice, ...(voice.prior || [])].every(part => stateFor(part.child, part.execution, voiceId)?.voiceSettled === true); },
    forget: epoch => {
      const execution = executions.get(epoch);
      const receipt = createProcgenRetirementScope().retire(execution ? [...execution.children].map(([child, handle]) => ({ name: child.key, run: () => {
        const result = child.backend.retireExecution(handle);
        if (result?.status !== 'accepted') throw new Error('Child execution retirement was not accepted.'); return result.retirement;
      } })) : []);
      if (receipt.outcome !== 'complete') throw Object.assign(new Error('Routed execution retirement is incomplete.'), { retirement: receipt });
      executions.delete(epoch); for (const [key, voice] of voices) if (voice.epoch === epoch) voices.delete(key); collect();
    }
  });
  return Object.freeze({ backend: lifecycle.api, captureContinuation: continuation.capture, stageContinuation: options => lifecycle.api.stageRoutingContinuation(options),
    soundReportSources() {
      if (disposed) return [];
      const roots = new Map(lifecycle.api.captureExecutionBindings().map(binding => [binding.epoch, binding]));
      const sources = [];
      for (const child of children.values()) {
        if (child.retirementScope || !child.backend.captureExecutionBindings) continue;
        const bindings = new Map(child.backend.captureExecutionBindings().map(binding => [binding.epoch, binding]));
        const diagnostics = child.backend.renderDiagnostics({ includeTraces: true }), traces = [];
        const recent = diagnostics.traces || [];
        const first = Math.max(0, recent.length - 128);
        for (let i = first; i < recent.length; i++) {
          const trace = recent[i];
          if (trace.operation !== 'begin' && trace.operation !== 'voice-terminal') continue;
          const source = bindings.get(trace.executionEpoch), root = roots.get(source?.executionEpoch);
          if (!root || root.generation !== source.generation || root.generation !== trace.generation) continue;
          traces.push({ ...trace, executionEpoch: root.executionEpoch });
        }
        sources.push({ engineId: diagnostics.engineId, runtime: diagnostics.runtime, capabilities: diagnostics.capabilities,
          counters: diagnostics.counters, readiness: diagnostics.readiness,
          truncatedTraces: (diagnostics.truncatedTraces || 0) + first, traces });
      }
      return sources;
    },
    canAssign(key) { collect(); const child = children.get(key); return !disposed && !continuation.pending() && (child ? !child.retirementScope : children.size < maxChildren); },
    assign(lane, key, renderer, { releaseSeconds = null, oneShotTailSeconds = null, bodyId = null, macroIds = [], instrumentKey = key, realization = null } = {}) {
      if (!validLane(lane) || typeof key !== 'string' || !key || key.length > 256 || key === 'default' || disposed || continuation.pending() || !renderer?.inspectExecution) throw new TypeError('Invalid lane instrument assignment.');
      if (typeof instrumentKey !== 'string' || !instrumentKey || instrumentKey.length > 256) throw new TypeError('Invalid pinned renderer identity.');
      if ([releaseSeconds, oneShotTailSeconds].some(value => value != null && (!Number.isFinite(value) || value < 0 || value > 4))) throw new TypeError('Invalid authored release policy.');
      if (bodyId != null && (typeof bodyId !== 'string' || bodyId.length > 128) || !Array.isArray(macroIds) || macroIds.length > 4 || macroIds.some(id => typeof id !== 'string' || id.length > 128)) throw new TypeError('Invalid prepared body identity.');
      collect(); if (!assignments.has(lane) && assignments.size >= maxLanes) throw new Error('Routed lane capacity exceeded.'); let child = children.get(key);
      if (child && (child.backend !== renderer || child.retirementScope || child.instrumentKey !== instrumentKey || child.bodyId !== bodyId || JSON.stringify(child.macroIds) !== JSON.stringify(macroIds)) || !child && children.size >= maxChildren) throw new Error('Lane instrument replacement exceeds retained renderer capacity.');
      if (!Number.isSafeInteger(assignmentSerial + 1)) throw new Error('Lane assignment identity exhausted.');
      reserveMetadata({ lanes: assignments.has(lane) ? 0 : 1, renderers: child ? 0 : 1 });
      if (!child) { child = { key, instrumentKey, backend: renderer, retirement: null, assignedLanes: 0, pins: 0, releaseSeconds, oneShotTailSeconds, bodyId, macroIds: [...macroIds] }; children.set(key, child);
        if (displayContext) { try { renderer.setDisplayContext?.(displayContext); } catch { /* Presentation cannot prevent prepared sound assignment. */ } }
      }
      const previous = assignments.get(lane);
      child.realization = realization;
      if (previous !== child) { if (previous && !previous.blocked) previous.assignedLanes--; child.assignedLanes++; routeRevision++; } assignments.set(lane, child); assignmentVersions.set(lane, ++assignmentSerial); return Object.freeze({ laneId: lane, key, revision: assignmentSerial });
    },
    preparedAssignment(lane) {
      const child = assignments.get(lane);
      if (disposed || continuation.pending() || !child || child.blocked || child.retirementScope || switches.has(lane) ||
          getContext()?.state !== 'running' || child.key !== child.instrumentKey) return null;
      const version = assignmentVersions.get(lane);
      const state = child.backend.renderDiagnostics();
      if (state.readiness !== 'ready' || assignments.get(lane) !== child || version !== assignmentVersions.get(lane) || disposed) return null;
      return Object.freeze({ laneId: lane, instrumentKey: child.instrumentKey, revision: version });
    },
    hasPendingSwitch(lane) { collect(); return switches.has(lane); },
    stageSwitch(lane, receipt, policyRaw, frame, previousPin) {
      const policy = validateInstrumentSwitchPolicy(policyRaw), child = assignments.get(lane), context = getContext();
      if (disposed || continuation.pending() || switches.has(lane) || !context || context.state !== 'running' || !Number.isSafeInteger(frame) ||
          frame < Math.ceil(context.currentTime * context.sampleRate) || frame > Math.ceil((context.currentTime + 5) * context.sampleRate) ||
          child?.key !== receipt?.key || assignmentVersions.get(lane) !== receipt.revision || typeof child.backend.setRendererPublication !== 'function') throw new Error('The staged renderer or score boundary is unavailable.');
      const previous = previousPin?.key ? children.get(previousPin.key) : defaults, selected = [], staged = [];
      collectVoices(maxVoices);
      if (policy.mode !== 'new-notes-only') for (const voice of voices.values()) if (voice.laneId === lane && !voice.ended && voice.startFrame < frame &&
          stateFor(voice.child, voice.execution, voice.voiceId)?.voiceSettled !== true) selected.push(voice);
      const plan = { frame, policy, child, previous, previousPin: null, scheduled:false, accepted: false, canceled: false, retirement: null };
      const cancel = () => {
        if (plan.accepted || plan.canceled) return plan.retirement?.getReceipt();
        plan.canceled = true; switches.delete(lane);
        plan.retirement = createProcgenRetirementScope();
        return plan.retirement.retire([
          ...(plan.scheduled ? [{ name:'revoke-incoming-publication', run:()=>{
            const now=Math.ceil(context.currentTime*context.sampleRate);
            const result=child.backend.setRendererPublication(0,Math.max(now,frame));
            if (result?.status!=='accepted') throw new Error('Incoming publication cancellation was not acknowledged.');
          }}] : []),
          ...[...new Map(staged.map(row => [row.execution, row])).values()].map((row, index) => ({ name: 'silent-incoming-' + index,
            run: () => child.backend.cancelGenerationWithReceipt(row.voice.intent.generation, row.execution)?.retirement }))]);
      };
      switches.set(lane, plan);
      try {
        for (const voice of selected) {
          const row = realizeHeld(child, voice, policy, frame); staged.push(row);
          for (const [method, observation] of voice.observations) if (method !== 'updatePerformance' && typeof child.backend[method] === 'function') {
            const result = child.backend[method](voice.voiceId, observation.value, frame, row.execution, observation.rampSeconds);
            if (result?.status !== 'accepted') throw new Error('Incoming held control rejected: ' + (result?.reason || method));
          }
        }
      } catch (error) { const retirement = cancel(); if (retirement?.outcome !== 'complete') error.retirement = retirement; throw error; }
      const validate = () => {
        if (disposed || plan.canceled || plan.accepted || getContext() !== context || context.state !== 'running' || switches.get(lane) !== plan ||
            assignments.get(lane) !== child || assignmentVersions.get(lane) !== receipt.revision || Math.ceil(context.currentTime * context.sampleRate) > frame) throw new Error('The staged patch boundary expired or its owner changed.');
      };
      const schedule = () => {
        validate();
        if (plan.scheduled) return;
        const publication=child.backend.setRendererPublication(1,frame);
        if (publication?.status!=='accepted') throw new Error('Incoming renderer publication was not accepted.');
        plan.scheduled=true;
        validate();
      };
      return Object.freeze({ policy, targetFrame: frame, fidelity: instrumentSwitchFidelity(policy), validate, schedule, cancel,
        accept() {
          if (!plan.scheduled) schedule();
          if (disposed || plan.canceled || plan.accepted || switches.get(lane)!==plan ||
              assignments.get(lane)!==child || assignmentVersions.get(lane)!==receipt.revision)
            throw new Error('The scheduled renderer no longer owns this lane.');
          plan.accepted = true;
          if (previous && !previous.retirementScope) { previous.pins = (previous.pins || 0) + 1; let released = false;
            plan.previousPin = { release() { if (!released) { released = true; previous.pins--; } } }; }
          const outcomes = [];
          for (const row of staged) outcomes.push(publishHeld(child, row, policy, frame));
          return Object.freeze({ status: outcomes.every(row => row?.status === 'accepted') ? 'accepted' : 'degraded', stage: 'authored-instrument-switch-submitted',
            policy, targetFrame: frame, heldVoices: staged.length, fidelity: instrumentSwitchFidelity(policy), evidence: 'API-admission;not-rendered-or-acoustic-proof', outcomes: Object.freeze(outcomes) });
        } });
    },
    find: key => children.get(key)?.retirementScope ? null : children.get(key)?.backend || null,
    retain(key) { const child = children.get(key); if (!child || child.retirementScope || disposed) return null; child.pins = (child.pins || 0) + 1; let released = false;
      return Object.freeze({ backend: child.backend, release() { if (!released) { released = true; child.pins--; collect(); } } }); },
    assignment: lane => assignments.get(lane)?.key || null, assignmentBackend: lane => disposed ? null : assignments.get(lane)?.backend || null,
    retainAssignment(lane) {
      if (!validLane(lane) || disposed) throw new Error('Lane assignment owner is unavailable.');
      const previous = assignments.get(lane) || null; if (previous && !previous.blocked) previous.pins = (previous.pins || 0) + 1;
      let released = false;
      return Object.freeze({ key: previous?.key || null,
        restore(receipt) {
          if (released || disposed || continuation.pending()) throw new Error('Previous lane assignment lease is retired or held by restoration.');
          if (receipt?.laneId !== lane || assignmentVersions.get(lane) !== receipt.revision || assignments.get(lane)?.key !== receipt.key) return Object.freeze({ status: 'superseded', restoresNewerSelection: false });
          if (!Number.isSafeInteger(assignmentSerial + 1) || previous?.retirementScope) throw new Error('Previous lane renderer cannot be restored.');
          const current = assignments.get(lane); if (current && !current.blocked) current.assignedLanes--;
          if (previous) { if (!previous.blocked) previous.assignedLanes++; assignments.set(lane, previous); assignmentVersions.set(lane, ++assignmentSerial); }
          else { assignments.delete(lane); assignmentVersions.delete(lane); assignmentSerial++; }
          routeRevision++; collect(); return Object.freeze({ status: 'restored', key: previous?.key || null });
        },
        release() { if (released) return; released = true; if (previous && !previous.blocked) previous.pins--; collect(); }
      });
    },
    unassign(lane) { if (continuation.pending()) throw new Error('Complete routing restoration before changing lane assignments.'); const previous = assignments.get(lane); if (assignments.delete(lane)) { assignmentVersions.delete(lane); if (!previous.blocked) previous.assignedLanes--; routeRevision++; } collect(); },
    block(lane, reason) { if (!validLane(lane) || typeof reason !== 'string' || !reason || reason.length > 128 || disposed || continuation.pending() || !assignments.has(lane) && assignments.size >= maxLanes) throw new TypeError('Invalid lane requirement failure.');
      if (!Number.isSafeInteger(assignmentSerial + 1)) throw new Error('Lane assignment identity exhausted.');
      reserveMetadata({ lanes: assignments.has(lane) ? 0 : 1 });
      const previous = assignments.get(lane); if (previous && !previous.blocked) previous.assignedLanes--;
      if (!assignments.get(lane)?.blocked || assignments.get(lane).reason !== reason) routeRevision++; assignments.set(lane, { blocked: true, reason }); assignmentVersions.set(lane, ++assignmentSerial); collect(); },
    spatialSources() { collectVoices(maxVoices); return [...voices.values()].filter(voice => voice.intent.spatialState).map(voice => ({ voiceId: voice.voiceId, worldId: voice.intent.worldId, generation: voice.intent.generation, actorId: voice.intent.actorId, bodyPatchId: voice.intent.acousticMaterialState?.patchId || voice.intent.materialState?.patchId || null, spatialState: voice.spatialState || voice.intent.spatialState })); },
    updateSpatialStates(states, frame) {
      if (!Array.isArray(states) || states.length > 128 || !Number.isSafeInteger(frame) || frame < 0) return [{ status: 'rejected', reason: 'spatial-source-capacity' }];
      const byId = new Map(states.map(state => [JSON.stringify([state.worldId, state.generation, state.voiceId]), state])), outcomes = [];
      for (const voice of voices.values()) {
        const state = byId.get(JSON.stringify([voice.intent.worldId, voice.intent.generation, voice.voiceId])); if (!state || !voice.intent.spatialState) continue;
        const delay = Number.isSafeInteger(voice.intent.spatialSourceFrame) ? Math.max(0, voice.startFrame - voice.intent.spatialSourceFrame) : 0, target = Math.max(voice.startFrame, frame + delay), outcome = voiceCall('updateSpatial', voice.voiceId, state, target, voice.epoch);
        if (outcome.status === 'accepted') voice.spatialState = state; outcomes.push(Object.freeze({ ...outcome, voiceId: voice.voiceId, state, sourceOwnerDelayFrames: delay, timing: 'preserved-actual-owner-onset-delay', targetFrame: target }));
      } return outcomes;
    },
    synchronizeLaneMix, synchronizePerformance, routeRevision: () => routeRevision,
    collect, dispose: lifecycle.api.dispose
  });
}
