import { causalIntentOutcome, causalOutputReceipts, isCausalCancellation, isCausalBodyApplication } from './CausalVisualProjection.js';

const belongsToActor = (event, selection) => selection.actorId != null && selection.worldId != null &&
  Number.isSafeInteger(selection.generation) && event.worldId === selection.worldId && event.generation === selection.generation &&
  (event.actorId === selection.actorId || event.sources?.some(source => source.recorded && source.actorId === selection.actorId));
// The lane display deliberately keeps its last record after history expires.
const retained = evidence => evidence?.history ?? evidence?.record?.events ?? [];

export function explainPhysicalCause({ lane, evidence, operational, mix, selectedActor = null } = {}) {
  const record = evidence?.record;
  const event = selectedActor ? retained(evidence).findLast(value => belongsToActor(value, selectedActor)) :
    record?.events.find(value => value.kind === 'begin') || record?.events.at(-1);
  const receipts = event?.receipts || [];
  const sources = event?.sources?.filter(value => value.recorded) || [], outcome = event ? causalIntentOutcome(event) : null;
  const stage = (id, label, state, detail) => Object.freeze({ id, label, state, detail });
  const output = mix?.outputState, muted = lane?.mute || ['self-muted', 'solo-suppressed', 'zero-gain'].includes(output) || lane?.gain === 0;
  const outputs = causalOutputReceipts(receipts);
  const rejected = receipts.find(value => value.status === 'rejected'), applied = outputs.find(isCausalBodyApplication);
  const submitted = outputs.find(value => value.status === 'accepted' && value.stage === 'submitted' &&
    value.targetTimeDomain === 'performance-microseconds' && value.outputRequested !== false);
  const admitted = outputs.find(value => value.status === 'accepted' && value.outputRequested !== false &&
    ['queued', 'scheduled'].includes(value.stage));
  const blocked = outcome === 'rejected' || outcome === 'cancelled';
  const stages = Object.freeze([
    stage('cause', 'Observed physical cause', sources.length ? 'observed' : 'unknown', sources.length ? sources.slice(0, 8).map(value => value.eventId + ' · actor ' + value.actorId).join('; ') :
      selectedActor ? 'No recorded physical cause for this actor in the selected lane and retained window.' :
        lane?.mode === 'pattern' ? 'This is a complementary pattern lane; a physical cause is not asserted.' : 'No eligible event observed in this retained window. A missing cause is not zero input.'),
    stage('mapping', 'Mapping and eligibility', muted ? 'blocked' : event?.mappingId ? 'observed' : 'unknown', muted ? 'The selected lane is muted, solo-suppressed or at zero gain.' :
      event?.mappingId ? event.mappingId + ' · graph ' + event.graphRevision + ' · ' + (event.mappingEvidence || 'historical mapping coverage unreported') : 'No matching historical mapping decision is retained.'),
    stage('intent', 'Intent and admission', event ? blocked ? 'blocked' : 'observed' : 'not-reached', event ? event.intentId + ' · ' + outcome + (rejected ? ' · ' + rejected.reason : '') : 'No retained musical intent. The UI does not manufacture a test note.'),
    stage('render', 'Local render or driver submission', applied ? 'applied' : submitted ? 'submitted' : blocked ? 'blocked' : admitted ? 'admitted' : 'unknown',
      applied ? 'The processor applied a body command at frame ' + applied.appliedFrame + '. This does not isolate the actor in the shared return.' :
        submitted ? 'The driver accepted a submission. Receiver playback is unverified.' :
          blocked ? 'The retained request was rejected or canceled. No applied output is confirmed.' :
            admitted ? 'Sink ' + admitted.stage + '. Applied output is unobserved.' : 'No qualified render or submission receipt is retained.'),
    stage('monitor', 'Selected monitor and output', operational?.noteOutput ? 'observed' : 'unknown', (operational?.noteOutput?.label || 'No output observation') + '. ' + (operational?.audioContext?.label || '') + ' Hearing is unverified.')
  ]);
  const recover = operational?.recoveryAction;
  const action = muted ? Object.freeze({ id: 'inspect-mix', label: 'Review selected lane mix', identity: operational?.identity, laneId: lane?.id }) :
    recover?.enabled ? Object.freeze({ ...recover, identity: operational.identity, laneId: lane?.id }) : null;
  return Object.freeze({ laneId: lane?.id ?? null, eventId: event?.intentId ?? null, sourceTick: event?.tick ?? (selectedActor ? null : record?.sourceTick ?? null),
    evidenceRevision: evidence?.revision ?? null, coverage: selectedActor ? !event ? 'unrecorded' :
      event.batchComplete && !event.omittedSources && !event.omittedReceipts && !evidence.omitted && !evidence.historyExpired &&
        !evidence.historyOmitted && event.sources.every(value => value.recorded) ? 'complete' : 'partial' : record?.completeness || 'unrecorded', stages, action,
    evidence: 'frozen-causal-lineage-and-current-owner-reports;no-acoustic-inference' });
}

// The export contains local ordinals, approved codes and numeric observations.
// Project labels, hardware addresses and free-form errors never enter the file.
export function createPhysicalSoundReport({ lane, evidence, revision, mix, selectedActor = null } = {}, { renderers = [], sampleRate, buildId } = {}) {
  const integer = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  const hash = value => /^[a-f0-9]{64}$/.test(value || '') ? value : null;
  const code = (value, allowed) => allowed.includes(value) ? value : null;
  const ids = new Map();
  const ordinal = value => {
    if (value == null) return null;
    if (!ids.has(value)) ids.set(value, ids.size + 1);
    return ids.get(value);
  };
  const history = selectedActor ? retained(evidence).filter(event => belongsToActor(event, selectedActor)) : retained(evidence);
  const omittedEvents = Math.max(0, history.length - 16);
  let partial = !!(omittedEvents || evidence?.omitted || evidence?.historyExpired || evidence?.historyOmitted ||
    (!selectedActor && evidence?.record?.completeness !== 'complete') || renderers.length > 17);
  const matches = new Map();
  const engines = renderers.slice(0, 17).map((renderer, index) => {
    const traces = renderer.traces || [];
    if (renderer.truncatedTraces || traces.length > 128) partial = true;
    for (const trace of traces.slice(-128)) {
      if (trace.operation !== 'begin' || !trace.executionEpoch || !trace.voiceId || integer(trace.targetFrame) == null ||
          integer(trace.generation) == null || integer(trace.appliedFrame) == null ||
          !['render-kernel-applied', 'render-kernel-outcome'].includes(trace.stage)) continue;
      const key = JSON.stringify([trace.executionEpoch, trace.generation, trace.voiceId, trace.targetFrame]);
      if (matches.has(key)) { partial = true; matches.set(key, null); continue; }
      matches.set(key, { engine: index, stage: trace.stage, appliedFrame: trace.appliedFrame,
        status: code(trace.status, ['accepted', 'rejected', 'cancelled', 'faulted']) });
    }
    return { engineId: /^(native|worklet)-[a-z-]{1,32}$/.test(renderer.engineId) ? renderer.engineId : null,
      version: integer(renderer.runtime?.engineVersion), maxVoices: integer(renderer.capabilities?.maximumVoices),
      renderAcknowledgment: renderer.capabilities?.renderAcknowledgment === true,
      truncated: integer(renderer.truncatedTraces), faults: integer(renderer.counters?.faults), late: integer(renderer.counters?.late) };
  });
  const events = history.slice(-16).map(event => {
    if (event.batchComplete === false || (selectedActor && !event.batchComplete) || event.sources.length > 4 || event.receipts.length > 4 || event.omittedSources || event.omittedReceipts || event.sources.some(source => !source.recorded)) partial = true;
    const outputs = causalOutputReceipts(event.receipts);
    return { tick: integer(event.tick), generation: integer(event.generation), graphRevision: integer(event.graphRevision),
      mappingRevision: integer(event.mappingRevision), mapping: ordinal(event.mappingId), actor: ordinal(event.actorId),
      voice: ordinal(event.voiceId), kind: code(event.kind, ['begin', 'update', 'end', 'one-shot']),
      causes: event.sources.slice(0, 4).map(source => ({ id: ordinal(source.eventId), actor: ordinal(source.actorId),
        kind: /^[A-Z][A-Za-z]{1,63}$/.test(source.kind) ? source.kind : null, observed: source.recorded === true })),
      receipts: event.receipts.slice(0, 4).map(receipt => {
        const local = receipt.sinkId === 'physical-browser-audio' && receipt.targetTimeDomain === 'audio-sample-frames';
        const key = JSON.stringify([receipt.executionEpoch, event.generation, event.voiceId, receipt.targetFrame]);
        return { execution: ordinal(receipt.executionEpoch), sink: ordinal(receipt.sinkId),
          stage: code(receipt.stage, ['queued', 'scheduled', 'submitted', 'none', 'body-strike-applied', 'rejected']),
          status: code(receipt.status, ['accepted', 'rejected', 'degraded', 'cancelled', 'deferred']),
          reason: code(receipt.reason, ['clock-unavailable', 'audio-not-ready', 'instrument-preparing', 'voice-capacity',
            'source-sample-rate-unavailable', 'kernel-stop-pending', 'kernel-acknowledgment-pressure', 'processor-error',
            'reserved-interval-capacity', 'workload-source-reservations', 'late', 'muted', 'output-unavailable']),
          targetFrame: local ? integer(receipt.targetFrame) : null,
          cancelled: isCausalCancellation(receipt),
          kernel: local && outputs.includes(receipt) && event.kind === 'begin' && receipt.status === 'accepted' && receipt.outputRequested !== false && ['queued', 'scheduled'].includes(receipt.stage) ? matches.get(key) || null : null,
          bodyAppliedFrame: outputs.includes(receipt) && isCausalBodyApplication(receipt) ? receipt.appliedFrame : null };
      }) };
  });
  return { schema: 'lemmings-selected-sound/v1', buildId: hash(buildId), projectRevision: integer(revision),
    patchDefinitionHash: hash(lane?.instrumentRef?.definitionHash), sampleRate: integer(sampleRate),
    mode: code(lane?.mode, ['physical', 'pattern']), muted: lane?.mute === true, zeroGain: lane?.gain === 0,
    soloSuppressed: mix?.outputState === 'solo-suppressed', engines, events, omittedEvents,
    historyExpired: integer(evidence?.historyExpired), historyOmitted: integer(evidence?.historyOmitted),
    coverage: events.length ? partial ? 'partial' : 'complete' : 'unrecorded',
    scope: selectedActor ? 'selected-actor-in-lane;shared-return-unattributed' : 'selected-lane-retained-intents;missing-kernel-evidence-is-unknown', acousticReceipt: false, pcmIncluded: false };
}
