import { createTimeTransformOwner, hasActiveTimeTransform } from '../../../midi/content/TimeTransform.js';
import { retainSoundRealizationDecision } from '../../../midi/content/SoundRealizationDecision.js';
import { createOwnedResourceReservation } from '../../resources/OwnedResourceReservation.js';
import { createProcgenRetirementScope, afterProcgenRetirement } from '../ProcgenRetirement.js';
import { retainSampleSelectionReceipt } from '../../../midi/content/SampleInstrumentMap.js';
import { createCausalSinkAdmissions } from './CausalSinkAdmissions.js';

const createStrictLiveFramePolicy = ({ nowFrame } = {}) => {
  if (typeof nowFrame !== 'function') throw new Error('A sink frame clock is required.');
  return ({ intent, targetFrame, sink }) => {
    const current = nowFrame(sink);
    if (!Number.isSafeInteger(current) || current < 0) return { status: 'rejected', reason: 'clock-unavailable' };
    if (targetFrame > current) return { status: 'accepted', targetFrame };
    if (intent.kind === 'end') return { status: 'accepted', targetFrame: current, repair: 'late-release' };
    return { status: 'rejected', reason: intent.kind === 'begin' ? 'late-attack' : 'stale-expression' };
  };
};

const createCausalIntentDispatcher = ({ sinks = [], toTargetFrame, executionEpoch = () => 'live', latePolicy = null,
  onReceipt = () => {}, getTempoBpm = () => null, resourceBudget = null, oneShotTailSeconds = 0.08, releaseSeconds = 0.04, historyLimit = 1024, maxPendingAdmissions = 128, receiptCapacity = 4096 } = {}) => {
  if (typeof toTargetFrame !== 'function' || typeof executionEpoch !== 'function' || typeof getTempoBpm !== 'function' ||
      (latePolicy != null && typeof latePolicy !== 'function') ||
      !Array.isArray(sinks) || sinks.some(sink => typeof sink?.id !== 'string' || !sink.id ||
        typeof sink.route !== 'string' || !sink.route || !sink.backend || sink.enabled != null && typeof sink.enabled !== 'function' ||
        sink.timeDomain != null && (typeof sink.timeDomain !== 'string' || !sink.timeDomain || sink.timeDomain.length > 64) ||
        sink.getAdmissionIdentity != null && typeof sink.getAdmissionIdentity !== 'function')) throw new Error('Invalid causal intent dispatch configuration.');
  if (!Number.isInteger(historyLimit) || historyLimit < 0 || historyLimit > 65536) throw new RangeError('Invalid causal receipt history bound.');
  const routes = new Map(), ids = new Set();
  for (const sink of sinks) {
    if (ids.has(sink.id)) throw new Error('Duplicate causal output sink.');
    ids.add(sink.id);
    if (!routes.has(sink.route)) routes.set(sink.route, []);
    routes.get(sink.route).push(sink);
  }
  const history = Array(historyLimit), executions = new Map(), timingOwner = createTimeTransformOwner({ mode: 'live', cacheLimit: 1024 }); let timingLease = null;
  let disposed = false, historyCursor = 0, historyCount = 0, sourceWorld = null, sourceGeneration = null;
  const retirement = createProcgenRetirementScope();
  const record = receipt => {
    const sealed = Object.freeze(receipt);
    if (historyLimit > 0) { history[historyCursor] = sealed; historyCursor = (historyCursor + 1) % historyLimit; historyCount = Math.min(historyLimit, historyCount + 1); }
    try { onReceipt(sealed); } catch { /* Diagnostics cannot change admission. */ }
    return sealed;
  };
  const admissions = createCausalSinkAdmissions({ maxPending: maxPendingAdmissions, capacity: receiptCapacity, historyLimit, publish: record });
  const routeIdentity = (sink, intent, batch) => {
    const value = sink.getAdmissionIdentity?.(intent, batch) ?? {};
    const identity = { connectionEpoch: value.connectionEpoch ?? null, routeRevision: value.routeRevision ?? sink.backend.executionIncarnation?.() ?? null, outputKey: value.outputId ?? value.sinkId ?? null };
    if (Object.values(identity).some(field => field != null && !(typeof field === 'string' && field.length > 0 && field.length <= 512 || Number.isSafeInteger(field) && field >= 0))) throw new Error('Invalid causal sink identity.');
    return identity;
  };
  const retireCurrent = (sink, current, cancel = false, transport = null) => {
    current.closed = true;
    current.retirementScope ||= createProcgenRetirementScope();
    return current.retirementScope.retire([
      ...(cancel ? [{ name: sink.id + '-cancel', run: () => {
        const result = sink.backend.cancelGenerationWithReceipt ? sink.backend.cancelGenerationWithReceipt(current.generation, current.execution, sink.id === 'physical-browser-audio' ? transport : null) :
          sink.backend.cancelGeneration?.(current.generation, current.execution);
        return result?.retirement?.schema === 'lemmings-retirement/v1' ? result.retirement : result;
      } }] : []),
      { name: sink.id + '-execution', run: () => sink.backend.retireExecution?.(current.execution) }
    ]);
  };
  const executionFor = (sink, epoch, generation) => {
    if (typeof sink.backend.registerExecution !== 'function') return { execution: epoch };
    let current = executions.get(sink.id);
    const incarnation = sink.backend.executionIncarnation?.() ?? 0;
    if (current && (current.epoch !== epoch || current.generation !== generation || !current.closed && current.incarnation !== incarnation)) {
      if (retireCurrent(sink, current).outcome !== 'complete') return { status: 'rejected', reason: 'sink-retirement-unknown' };
      executions.delete(sink.id); current = null;
    }
    if (current) return current.closed ? { status: 'rejected', reason: 'execution-retired' } : current;
    const registered = sink.backend.registerExecution({ executionEpoch: epoch, generation });
    if (registered.status !== 'accepted') return registered;
    current = { epoch, generation, execution: registered.execution, incarnation, closed: false };
    executions.set(sink.id, current); return current;
  };
  const dispatch = (intents, batch) => {
    if (disposed) return Object.freeze([]);
    if (!Array.isArray(intents) || intents.length > 8192 || !batch || !Number.isSafeInteger(batch.generation) || batch.generation < 0) throw new Error('Invalid causal intent batch.');
    sourceWorld = batch.worldId ?? null; sourceGeneration = batch.generation; admissions.sweep();
    const receipts = [], rawEpoch = executionEpoch(), epoch = typeof rawEpoch === 'string' && rawEpoch ? rawEpoch : null;
    for (const intent of intents) {
      let timing = null, timingError = null;
      try {
        if (intent?.version !== 1 || intent.generation !== batch.generation || intent.worldId != null && batch.worldId != null && intent.worldId !== batch.worldId) throw Object.assign(new Error('Invalid physical intent'), { code: 'invalid-intent' });
        if (!timingLease && hasActiveTimeTransform(intent?.timeTransformPolicy)) timingLease = createOwnedResourceReservation({ budget: resourceBudget, owner: 'causal-groove-owner', kind: 'bounded-groove-lifecycle-and-decision-metadata-estimate', category: 'audio', bytes: 48 * 1048576 });
        timing = timingOwner.apply(intent, intent?.timeTransformPolicy, { tempoBpm: getTempoBpm(intent, batch), executionEpoch: epoch || 'unavailable' });
      } catch (error) { timingError = error.code || 'time-transform-unavailable'; }

      const targets = routes.get(intent?.route) || [null];
      for (const sink of targets) {
        if (sink?.enabled) { let enabled = false; try { enabled = sink.enabled() === true; } catch {} if (!enabled) continue; }
        if (sink?.acceptsIntent) { let accepts = false; try { accepts = sink.acceptsIntent(intent) === true; } catch {} if (!accepts) continue; }
        let route = null; try { if (sink) route = routeIdentity(sink, intent, batch); } catch {}
        const base = { worldId: batch.worldId ?? intent?.worldId ?? null, onsetId: intent?.onsetId ?? null,
          eventId: intent?.eventId ?? (intent?.sourceEventIds?.length === 1 ? intent.sourceEventIds[0] : null),
          connectionEpoch: route?.connectionEpoch ?? null, routeRevision: route?.routeRevision ?? null,
          intentId: intent?.intentId ?? null, batchId: batch.batchId, generation: intent?.generation ?? null,
          ...(timing?.receipt ? { timeTransform: timing.receipt } : {}), ...(timingError ? { timeTransformFailure: timingError } : {}), voiceId: intent?.voiceId ?? null, sourceEventIds: Object.freeze(Array.isArray(intent?.sourceEventIds) ? [...intent.sourceEventIds] : []),
          sinkId: sink?.id ?? intent?.route ?? null, executionEpoch: epoch,
          ...(sink?.timeDomain ? { targetTimeDomain: sink.timeDomain } : {}) };
        if (!epoch) { receipts.push(record({ ...base, status: 'rejected', stage: 'none', reason: 'execution-epoch-unavailable' })); continue; }
        if (intent?.version !== 1 || intent.generation !== batch.generation || intent.worldId != null && batch.worldId != null && intent.worldId !== batch.worldId || typeof intent.intentId !== 'string' || !intent.intentId ||
            typeof intent.voiceId !== 'string' || !intent.voiceId || !Array.isArray(intent.sourceEventIds)) {
          receipts.push(record({ ...base, status: 'rejected', stage: 'none', reason: 'invalid-intent' })); continue;
        }
        if (!sink) { receipts.push(record({ ...base, status: 'rejected', stage: 'none', reason: 'route-unavailable' })); continue; }
        if (!route) { receipts.push(record({ ...base, status: 'rejected', stage: 'none', reason: 'sink-identity-unavailable' })); continue; }
        if (timingError && intent.kind !== 'end') { receipts.push(record({ ...base, status: 'rejected', stage: 'none', reason: timingError })); continue; }
        let frame, sourceTargetFrame;
        try { sourceTargetFrame = toTargetFrame(intent.scoreTime, batch, intent, sink); frame = timing?.scoreTime && timing.scoreTime !== intent.scoreTime ? toTargetFrame(timing.scoreTime, batch, intent, sink) : sourceTargetFrame; } catch { frame = null; }
        if (!Number.isSafeInteger(frame) || frame < 0) { receipts.push(record({ ...base, status: 'rejected', stage: 'none', reason: 'clock-unavailable' })); continue; }
        let repair = null;
        if (latePolicy) {
          let decision;
          try { decision = latePolicy({ intent, targetFrame: frame, sink, batch }); } catch { decision = null; }
          if (decision?.status === 'rejected') {
            receipts.push(record({ ...base, status: 'rejected', stage: 'none', reason: decision.reason || 'late-policy-rejected',
              sourceTargetFrame })); continue;
          }
          if (decision?.status !== 'accepted' || !Number.isSafeInteger(decision.targetFrame) || decision.targetFrame < 0) {
            receipts.push(record({ ...base, status: 'rejected', stage: 'none', reason: 'invalid-late-policy', sourceTargetFrame })); continue;
          }
          frame = decision.targetFrame; repair = decision.repair || null;
        }
        const reservation = admissions.reserve();
        if (!reservation) { receipts.push(record({ ...base, status: 'rejected', stage: 'none', reason: 'admission-capacity' })); continue; }
        let outcome, admitted = null; const acknowledgements = [];
        const admissionContext = Object.freeze({ timeTransform: timing?.receipt || null, acknowledge(update) {
          if (!admitted) { if (acknowledgements.length >= 8) return false; acknowledgements.push(Object.freeze({ ...update })); return true; }
          return admissions.acknowledgeCurrent(admitted, update);
        } });
        const physicalDuration = Number.isFinite(intent.responseGateTicks) && Number.isFinite(intent.scoreTime?.sourceTickDurationMs) ? intent.responseGateTicks * intent.scoreTime.sourceTickDurationMs / 1000 : null;
        const durationLoss = physicalDuration != null && physicalDuration > 4 ? Object.freeze({ kind: 'gate-duration-cap', requestedSeconds: physicalDuration, representedSeconds: 4 }) : null;
        try {
          const identity = executionFor(sink, epoch, intent.generation);
          if (!identity.execution) outcome = identity;
          else if (intent.kind === 'begin') outcome = sink.backend.begin(intent, frame, identity.execution, admissionContext);
          else if (intent.kind === 'update' && intent.articulationState?.transfer && typeof sink.backend.transferVoiceLane === 'function') outcome = sink.backend.transferVoiceLane(intent.voiceId, intent.laneId, frame, identity.execution);
          else if (intent.kind === 'update' && intent.articulationState?.travel && typeof sink.backend.updateCanonicalTravel === 'function') outcome = sink.backend.updateCanonicalTravel(intent.voiceId, intent, frame, identity.execution);
          else if (intent.kind === 'update' && intent.articulationState?.travel && typeof sink.backend.updateSampleTravel === 'function') outcome = sink.backend.updateSampleTravel(intent.voiceId, intent, frame, identity.execution);
          else if (intent.kind === 'update' && intent.performanceCause) outcome = typeof sink.backend.updatePhysical === 'function'
            ? sink.backend.updatePhysical(intent.voiceId, intent.performanceCause, frame, identity.execution, intent, admissionContext)
            : { status: 'accepted', stage: 'semantic-observation', outputRequested: false, reason: 'no-continuous-binding' };
          else if (intent.kind === 'update') outcome = intent.expression && Object.getPrototypeOf(intent.expression) === Object.prototype && Object.keys(intent.expression).length === 0 && intent.articulationState
            ? { status: 'accepted', stage: 'semantic-observation', outputRequested: false }
            : sink.backend.update(intent.voiceId, intent.expression, frame, identity.execution, intent.articulationState?.slewSeconds, intent, admissionContext);
          else if (intent.kind === 'end') outcome = sink.backend.end(intent.voiceId, intent.terminationReason === 'one-shot'
            ? { mode: 'one-shot', tailSeconds: physicalDuration == null ? oneShotTailSeconds : Math.min(4, Math.max(0, physicalDuration)), seconds: releaseSeconds, ...(physicalDuration != null ? { durationSource: 'physical-interval' } : {}) }
            : { seconds: intent.voiceTransition?.kind === 'crossfade' ? intent.voiceTransition.seconds : releaseSeconds, ...(intent.voiceTransition ? { transitionPolicy: 'crossfade' } : {}) }, frame, identity.execution, intent, admissionContext);
          else outcome = { status: 'rejected', reason: 'unsupported-intent-kind' };
        } catch { outcome = { status: 'rejected', reason: 'sink-exception' }; }
        if (outcome?.losses != null && (!Array.isArray(outcome.losses) || outcome.losses.length > 32)) outcome = { status: 'rejected', reason: 'invalid-sink-loss-receipt' };
        const losses = durationLoss || outcome?.losses?.length ? Object.freeze([...(durationLoss ? [durationLoss] : []), ...(outcome?.losses || [])].map(loss => Object.freeze({ ...loss }))) : null;
        const status = ['accepted', 'rejected', 'degraded', 'deferred'].includes(outcome?.status) ? outcome.status : 'rejected';
        const selectedSource = intent.kind === 'begin' && status === 'accepted' ? retainSampleSelectionReceipt(outcome) : null;
        const soundRealization = intent.kind === 'begin' && status === 'accepted' ? retainSoundRealizationDecision(outcome.soundRealization) : null;
        const stillCurrent = () => !disposed && sourceWorld === (batch.worldId ?? null) && sourceGeneration === batch.generation && executionEpoch() === epoch && (!sink.enabled || sink.enabled() === true) &&
          Object.entries(route).every(([name, value]) => routeIdentity(sink, intent, batch)[name] === value);
        admitted = admissions.open({ ...base, status, stage: status === 'rejected' ? 'none' : outcome.stage || 'accepted',
          reason: status === 'accepted' ? null : outcome?.reason || 'invalid-sink-receipt', targetFrame: frame,
          sourceTargetFrame, repair, ...(soundRealization ? { soundRealization } : {}), ...(losses ? { losses } : {}), ...(typeof outcome?.outputId === 'string' ? { outputId: outcome.outputId } : {}),
          ...(Number.isInteger(outcome?.channel) ? { channel: outcome.channel } : {}), ...(selectedSource ? { selectedSource } : {}), ...(outcome?.bodyStrike ? { bodyStrike: outcome.bodyStrike } : {}), ...(outcome?.circularTravel ? { circularTravel: outcome.circularTravel } : {}), ...(outcome?.frictionTravel ? { frictionTravel: outcome.frictionTravel } : {}), ...(outcome?.textureTravel ? { textureTravel: outcome.textureTravel } : {}), ...(outcome?.sampleTraversal ? { sampleTraversal: outcome.sampleTraversal } : {}), ...(outcome?.outputRequested === false ? { outputRequested: false } : {}) }, outcome, stillCurrent, reservation, () => !latePolicy || intent.kind === 'end' || latePolicy({ intent, targetFrame: frame, sink, batch })?.status === 'accepted');
        receipts.push(admitted); for (const acknowledgement of acknowledgements) admissionContext.acknowledge(acknowledgement);
      }
    }
    return Object.freeze(receipts);
  };
  const cancelGeneration = (generation, epoch = executionEpoch(), transport = null) => {
    if (sourceGeneration === generation) { timingOwner.reset(); timingLease?.release(); timingLease = null; }
    admissions.sweep('generation-cancelled', receipt => receipt.generation === generation && receipt.executionEpoch === epoch);
    const actions = [];
    for (const sink of sinks) {
      const current = executions.get(sink.id);
      if (current?.epoch === epoch && current.generation === generation) {
        actions.push({ name: sink.id, run: () => retireCurrent(sink, current, true, transport) });
      } else if (typeof sink.backend.registerExecution !== 'function') actions.push({ name: sink.id + '-cancel', run: () => sink.backend.cancelGeneration?.(generation, String(epoch)) });
    }
    return createProcgenRetirementScope().retire(actions);
  };
  const diagnostics = () => Object.freeze({ timeTransform: timingOwner.diagnostics(), disposed, receiptCount: historyCount, receipts: Object.freeze(Array.from({ length: historyCount }, (_, index) => history[(historyCursor - historyCount + historyLimit + index) % historyLimit])), admissions: admissions.snapshot() });
  const renewExecutionLease = (generation, epoch, untilFrame) => {
    if (disposed || !Number.isSafeInteger(untilFrame) || untilFrame < 0) return Object.freeze({ status: 'rejected', reason: 'invalid-execution-lease' });
    const outcomes = [];
    for (const sink of sinks) {
      if (sink.executionLease === false) continue;
      try { const identity = executionFor(sink, epoch, generation); outcomes.push(identity.execution && sink.backend.renewExecutionLease ?
        sink.backend.renewExecutionLease(generation, identity.execution, untilFrame) : { status: 'rejected', reason: identity.reason || 'sink-lease-unavailable' }); }
      catch { outcomes.push({ status: 'rejected', reason: 'sink-lease-failed' }); }
    }
    return Object.freeze({ status: outcomes.every(outcome => outcome?.status === 'accepted') ? 'accepted' : 'rejected', outcomes: Object.freeze(outcomes) });
  };
  const dispose = () => {
    if (retirement.getReceipt()) return retirement.getReceipt(); disposed = true;
    const admissionReceipt = admissions.dispose(), executionReceipt = createProcgenRetirementScope().retire(sinks.flatMap(sink => {
      const current = executions.get(sink.id);
      return current ? [{ name: sink.id + '-execution', run: () => retireCurrent(sink, current) }] : [];
    }));
    return retirement.retire([{ name: 'sink-admissions', run: () => admissionReceipt }, { name: 'sink-executions', run: () => executionReceipt },
      { name: 'dispatch-history', run: () => { history.fill(undefined); historyCount = historyCursor = 0; } },
      { name: 'dispatch-state', run: () => afterProcgenRetirement([admissionReceipt, executionReceipt], () => { timingOwner.reset(); timingLease?.release(); timingLease = null; executions.clear(); }) }]);
  };
  const observeDisplaySamples = (sinkId, listener, options = {}) => {
    const sink = sinks.find(candidate => candidate.id === sinkId), current = executions.get(sinkId);
    if (disposed || !current || current.closed || current.epoch !== options.identity?.executionEpoch || current.generation !== options.identity?.generation ||
        typeof sink?.backend.observeDisplaySamples !== 'function') throw new Error('The display sink has no active owned execution.');
    return sink.backend.observeDisplaySamples(listener, { ...options, execution: current.execution });
  };
  const prepareRestoredExecution = (sinkId, { executionEpoch: epoch, generation } = {}) => {
    const sink = sinks.find(sink => sink.id === sinkId);
    if (disposed || !sink || typeof sink.backend.registerExecution !== 'function' || executions.has(sinkId) || typeof epoch !== 'string' || !epoch || !Number.isSafeInteger(generation) || generation < 0) throw new Error('Restoration requires a fresh named sink execution.');
    const current = executionFor(sink, epoch, generation);
    if (!current.execution) throw new Error(current.reason || 'The restored sink did not register its execution.');
    return Object.freeze({ execution: current.execution, executionEpoch: epoch, generation });
  };
  return { captureTimeTransform: options => timingLease ? timingOwner.snapshot(options) : null,
    restoreTimeTransform(state, options) { if (state === null) return null; if (timingLease) throw new Error('Restore timing only into a fresh dispatcher.'); timingLease = createOwnedResourceReservation({ budget: resourceBudget, owner: 'causal-groove-owner', kind: 'restored-groove-lifecycle-metadata-estimate', category: 'audio', bytes: 48 * 1048576 }); try { return timingOwner.restore(state, options); } catch (error) { timingLease.release(); timingLease = null; throw error; } },
    prepareRestoredExecution, dispatch, cancelGeneration, renewExecutionLease, observeDisplaySamples, diagnostics, acknowledge: admissions.acknowledge, cancelPendingAdmissions: admissions.sweep, dispose };
};

export { createCausalIntentDispatcher, createStrictLiveFramePolicy };
