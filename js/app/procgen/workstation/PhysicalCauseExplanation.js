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

const processorReasons = new Map([
  ['invalid-command', 'Review the renderer and command format.'],
  ['kernel-queue-full', 'Reduce simultaneous changes or wait for the queue to drain.'],
  ['generation-cancelled', 'The previous playback generation stopped.'],
  ['late-command', 'The onset missed its target. Review the output latency and workload.'],
  ['kernel-voice-budget-or-range', 'Check the patch range and available voices.'],
  ['stale-voice-slot', 'The original voice slot has been reused.'],
  ['owner-lease-expired', 'The playback owner stopped renewing this voice.'],
  ['nonfinite-dsp', 'The processor stopped an invalid signal. Review the patch before retrying.'],
  ['pending-onset-cancelled', 'The voice was released before its queued attack.'],
  ['kernel-excitation-budget', 'Reduce overlapping excitation or choose another body.'],
  ['processor-error', 'Re-enable the instrument after checking processor support.'],
  ['source-forced-release', 'The source requested a forced release.'],
  ['release-complete', 'The release completed.'],
  ['worklet-source-ended', 'The source finished.'],
  ['panic', 'Panic stopped the voice.']
]);
const integer = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const code = (value, allowed) => allowed.includes(value) ? value : null;
const traceKey = (epoch, generation, voice, target) => JSON.stringify([epoch, generation, voice, target]);
const traceReason = value => processorReasons.has(value) ? value : null;

function traceIndex(renderers) {
  const matches = new Map();
  let partial = renderers.length > 17;
  const engines = renderers.slice(0, 17).map((renderer, index) => {
    const traces = renderer.traces || [], starts = new Map();
    if (renderer.truncatedTraces || traces.length > 128) partial = true;
    for (let i = Math.max(0, traces.length - 128); i < traces.length; i++) {
      const trace = traces[i];
      if (!trace.executionEpoch || !trace.voiceId || integer(trace.generation) == null || integer(trace.appliedFrame) == null) continue;
      if (trace.operation === 'voice-terminal') {
        const start = starts.get(trace.sequence);
        if (start && trace.executionEpoch === start.executionEpoch && trace.generation === start.generation &&
            trace.voiceId === start.voiceId && trace.appliedFrame >= start.appliedFrame && trace.endFrame === trace.appliedFrame &&
            (trace.stage === 'render-kernel-ended' && trace.status === 'accepted' || trace.stage === 'render-kernel-outcome' && trace.status === 'faulted')) {
          start.kernel.endFrame = trace.endFrame;
          start.kernel.endStatus = trace.status;
          start.kernel.endReason = traceReason(trace.reason);
          starts.delete(trace.sequence);
        }
        continue;
      }
      if (trace.operation !== 'begin' || integer(trace.targetFrame) == null ||
          !(trace.stage === 'render-kernel-applied' && trace.status === 'accepted' ||
            trace.stage === 'render-kernel-outcome' && ['rejected', 'cancelled', 'faulted'].includes(trace.status))) continue;
      const key = traceKey(trace.executionEpoch, trace.generation, trace.voiceId, trace.targetFrame);
      if (matches.has(key)) { partial = true; matches.set(key, null); continue; }
      const kernel = { engine: index, stage: trace.stage, appliedFrame: trace.status === 'accepted' ? trace.appliedFrame : null,
        outcomeFrame: trace.appliedFrame, status: trace.status, reason: traceReason(trace.reason), endFrame: null, endStatus: null, endReason: null };
      const match = { executionEpoch: trace.executionEpoch, voiceId: trace.voiceId, generation: trace.generation,
        appliedFrame: trace.appliedFrame, onsetId: trace.onsetId, intentId: trace.intentId, kernel };
      matches.set(key, match);
      if (trace.status === 'accepted' && integer(trace.sequence) > 0) {
        if (starts.has(trace.sequence)) { partial = true; starts.set(trace.sequence, null); }
        else starts.set(trace.sequence, match);
      }
    }
    return { engineId: /^(native|worklet)-[a-z0-9-]{1,48}$/.test(renderer.engineId) ? renderer.engineId : null,
      version: integer(renderer.runtime?.engineVersion), maxVoices: integer(renderer.capabilities?.maximumVoices),
      renderAcknowledgment: renderer.capabilities?.renderAcknowledgment === true,
      truncated: integer(renderer.truncatedTraces), faults: integer(renderer.counters?.faults), late: integer(renderer.counters?.late) };
  });
  const lookup = (event, receipt) => {
    if (event.kind !== 'begin' || receipt.sinkId !== 'physical-browser-audio' || receipt.targetTimeDomain !== 'audio-sample-frames' ||
        receipt.status !== 'accepted' || receipt.outputRequested === false || !['queued', 'scheduled'].includes(receipt.stage)) return null;
    const match = matches.get(traceKey(receipt.executionEpoch, event.generation, event.voiceId, receipt.targetFrame));
    if (!match || match.onsetId != null && match.onsetId !== event.onsetId || match.intentId != null && match.intentId !== event.intentId) return null;
    return match.kernel;
  };
  return { engines, lookup, partial };
}

function playout(context) {
  if (!context) return null;
  const stats = context.playbackStats, freshness = code(stats?.freshness, [
    'observed-no-browser-timestamp', 'unchanged-no-browser-timestamp', 'waiting-collection-interval',
    'stale-context-not-running', 'stale-hidden-or-unknown', 'invalid-observation-clock', 'stale-observation-clock-regressed', 'not-observed'
  ]);
  const current = context.contextState === 'running' && context.visibility === 'visible' &&
    ['observed-no-browser-timestamp', 'unchanged-no-browser-timestamp'].includes(freshness);
  return { contextEpoch: integer(context.contextEpoch), series: integer(context.series), freshness,
    visibility: code(context.visibility, ['visible', 'unknown-or-hidden']),
    underrunEvents: current ? integer(stats.metrics?.underrunEvents) : null, scope: 'context-lifetime;individual-cause-unknown' };
}

export function describeSelectedProcessor({ selectedActor, evidence } = {}, { renderers = [], context } = {}) {
  const history = retained(evidence);
  const record = evidence?.record;
  const latest = selectedActor ? history.findLast(value => belongsToActor(value, selectedActor)) :
    record?.events.find(value => value.kind === 'begin') || record?.events.at(-1);
  const begin = latest?.voiceId != null && history.findLast(value => value.kind === 'begin' && value.generation === latest.generation &&
    value.worldId === latest.worldId && value.voiceId === latest.voiceId && value.onsetId === latest.onsetId &&
    (!selectedActor || belongsToActor(value, selectedActor)));
  const health = playout(context);
  const contextText = health?.underrunEvents != null
    ? 'Context ' + health.contextEpoch + ' · ' + health.underrunEvents + ' cumulative playback underruns. Individual causes are unknown.'
    : 'Playback underruns unavailable' + (health?.freshness ? ' · ' + health.freshness : '') + '.';
  if (!begin) return 'No retained onset for the latest event. ' + contextText;
  const index = traceIndex(renderers);
  const results = [];
  const outputs = causalOutputReceipts(begin.receipts);
  for (const receipt of outputs) {
    const result = index.lookup(begin, receipt);
    if (!result) continue;
    const engine = index.engines[result.engine].engineId || 'Processor';
    const message = result.status === 'accepted'
      ? 'applied the onset at frame ' + result.appliedFrame + ' (target ' + receipt.targetFrame + ').'
      : 'reported a ' + result.status + ' onset at frame ' + result.outcomeFrame + '.';
    const reason = result.endReason || result.reason;
    results.push(engine + ' ' + message + (result.endFrame == null ? '' :
      ' Voice ' + (result.endStatus === 'faulted' ? 'faulted' : 'ended') + ' at frame ' + result.endFrame + '.') +
      (reason ? ' ' + reason + ' · ' + processorReasons.get(reason) : ''));
  }
  const detail = results.length ? results.join(' ') : 'No unique local processor outcome is retained for this onset.';
  return detail + (index.partial ? ' Trace coverage is partial.' : '') + ' PCM and audibility are unverified. ' + contextText;
}

// The export contains local ordinals, approved codes and numeric observations.
// Project labels, hardware addresses and free-form errors never enter the file.
export function createPhysicalSoundReport({ lane, evidence, revision, mix, selectedActor = null } = {}, { renderers = [], sampleRate, buildId, context } = {}) {
  const hash = value => /^[a-f0-9]{64}$/.test(value || '') ? value : null;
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
  const { engines, lookup, partial: truncated } = traceIndex(renderers);
  partial ||= truncated;
  const events = history.slice(-16).map(event => {
    if (event.batchComplete === false || (selectedActor && !event.batchComplete) || event.sources.length > 4 || event.receipts.length > 4 || event.omittedSources || event.omittedReceipts || event.sources.some(source => !source.recorded)) partial = true;
    const outputs = causalOutputReceipts(event.receipts);
    return { tick: integer(event.tick), generation: integer(event.generation), graphRevision: integer(event.graphRevision),
      mappingRevision: integer(event.mappingRevision), mapping: ordinal(event.mappingId), actor: ordinal(event.actorId),
      intent: ordinal(event.intentId), onset: ordinal(event.onsetId),
      requestedSourceTimeMs: Number.isFinite(event.scoreTime?.sourceTimeMs) ? event.scoreTime.sourceTimeMs : null,
      voice: ordinal(event.voiceId), kind: code(event.kind, ['begin', 'update', 'end', 'one-shot']),
      causes: event.sources.slice(0, 4).map(source => ({ id: ordinal(source.eventId), actor: ordinal(source.actorId),
        kind: /^[A-Z][A-Za-z]{1,63}$/.test(source.kind) ? source.kind : null, observed: source.recorded === true })),
      receipts: event.receipts.slice(0, 4).map(receipt => {
        const local = receipt.sinkId === 'physical-browser-audio' && receipt.targetTimeDomain === 'audio-sample-frames';
        return { execution: ordinal(receipt.executionEpoch), sink: ordinal(receipt.sinkId),
          stage: code(receipt.stage, ['queued', 'scheduled', 'submitted', 'none', 'body-strike-applied', 'rejected']),
          status: code(receipt.status, ['accepted', 'rejected', 'degraded', 'cancelled', 'deferred']),
          reason: code(receipt.reason, ['clock-unavailable', 'audio-not-ready', 'instrument-preparing', 'voice-capacity',
            'source-sample-rate-unavailable', 'kernel-stop-pending', 'kernel-acknowledgment-pressure', 'processor-error',
            'reserved-interval-capacity', 'workload-source-reservations', 'late', 'muted', 'output-unavailable']),
          targetFrame: local ? integer(receipt.targetFrame) : null,
          cancelled: isCausalCancellation(receipt),
          kernel: outputs.includes(receipt) ? lookup(event, receipt) : null,
          bodyAppliedFrame: outputs.includes(receipt) && isCausalBodyApplication(receipt) ? receipt.appliedFrame : null };
      }) };
  });
  return { schema: 'lemmings-selected-sound/v1', buildId: hash(buildId), projectRevision: integer(revision),
    playout: playout(context), patchDefinitionHash: hash(lane?.instrumentRef?.definitionHash), sampleRate: integer(sampleRate),
    mode: code(lane?.mode, ['physical', 'pattern']), muted: lane?.mute === true, zeroGain: lane?.gain === 0,
    soloSuppressed: mix?.outputState === 'solo-suppressed', engines, events, omittedEvents,
    historyExpired: integer(evidence?.historyExpired), historyOmitted: integer(evidence?.historyOmitted),
    coverage: events.length ? partial ? 'partial' : 'complete' : 'unrecorded',
    scope: selectedActor ? 'selected-actor-in-lane;shared-return-unattributed' : 'selected-lane-retained-intents;missing-kernel-evidence-is-unknown', acousticReceipt: false, pcmIncluded: false };
}
