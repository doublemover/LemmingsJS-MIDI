import { formatLaneGain } from './LaneMixState.js';
import { causalIntentOutcome, causalOutputReceipts, isCausalCancellation, isCausalBodyApplication, isCausalMidiRelease } from './CausalVisualProjection.js';
import { explainCausalIntentLineage, causalSourceSuppression } from './CausalIntentLineage.js';
import { explainPhysicalCause } from './PhysicalCauseExplanation.js';

export const LANE_DISPLAY_PAGES = Object.freeze(['identity', 'cause', 'parameter', 'output']);
const words = value => String(value || '').replaceAll('-', ' ');
export function createLaneDisplaySnapshot({ lane, revision = 0, page = 'identity', simulation = {}, operational = null, mix = null, evidence = null, parameter = null, activeControl = null } = {}) {
  if (!lane || typeof lane.id !== 'string' || !LANE_DISPLAY_PAGES.includes(page)) throw new Error('Invalid lane display snapshot.');
  const record = evidence?.record, event = record?.events.find(value => value.kind === 'begin') || record?.events.at(-1) || null;
  const ageTicks = record && Number.isSafeInteger(evidence.latestTick) && evidence.latestTick >= record.sourceTick ? evidence.latestTick - record.sourceTick : null;
  const stale = ageTicks !== null && ageTicks > 30;
  const receipts = event?.receipts || [], rejected = receipts.find(value => value.status === 'rejected'), degraded = receipts.find(value => value.status === 'degraded');
  const outcome = event ? causalIntentOutcome(event) : 'unconfirmed', fullyRejected = outcome === 'rejected' || outcome === 'cancelled';
  const outputs = causalOutputReceipts(receipts);
  const submitted = outputs.find(value => value.outputRequested !== false && value.status === 'accepted' && value.stage === 'submitted' && value.targetTimeDomain === 'performance-microseconds');
  const admitted = outputs.find(value => value.status === 'accepted' && value.outputRequested && ['queued', 'scheduled'].includes(value.stage));
  const applied = outputs.find(isCausalBodyApplication);
  const cancelled = receipts.find(isCausalCancellation);
  const suppression = event ? causalSourceSuppression(event) : null;
  const releaseSubmitted = outputs.find(isCausalMidiRelease);
  let outputState = !evidence?.available ? 'unavailable' : mix?.outputState || 'unreported';
  if (outputState === 'output-disconnected' && operational) {
    const route = operational.noteOutput?.state, local = operational.localBackend;
    if (route === 'not-selected' && !local?.enabled) outputState = ['error', 'interrupted'].includes(local?.state) ? 'local-output-error' : ['starting', 'preparing'].includes(local?.state) ? 'output-preparing' : 'local-output-off';
    else if (route && !['active', 'lost'].includes(route)) outputState = route === 'preparing' ? 'output-preparing' : 'midi-output-off';
  }
  const inactive = ['local-output-off', 'midi-output-off', 'output-preparing'].includes(outputState);
  const blocked = ['output-disconnected', 'local-output-error', 'self-muted', 'solo-suppressed', 'zero-gain'].includes(outputState);
  const evidenceClass = outcome === 'mixed' ? 'mixed' : outcome === 'cancelled' ? 'cancelled' : rejected ? 'rejected' : degraded ? 'degraded' : suppression ? 'suppressed' : applied ? 'processor-applied' : releaseSubmitted ? 'api-release-submitted' : submitted ? 'api-submitted' : admitted ? 'sink-admitted' : event ? 'intent-observed' : 'unknown';
  const decisionText = cancelled ? `${outcome === 'mixed' ? 'One sink cancelled' : 'Cancelled'}: ${cancelled.reason || 'unreported reason'}` : rejected ? `${outcome === 'mixed' ? 'One sink rejected' : 'Rejected'}: ${rejected.reason || 'unreported reason'}` : degraded ? `Degraded: ${degraded.reason || 'unreported reason'}` : suppression ? `Source suppressed: ${suppression}` : applied ? `Body command applied at frame ${applied.appliedFrame}; shared output unknown` : releaseSubmitted ? 'MIDI release API submitted; receiver unknown' : submitted ? '' : admitted ? `Sink ${admitted.stage}; render unknown` : event ? 'Intent observed; output unknown' : 'No intent observed';
  const selected = receipts.find(value => value.sample)?.sample;
  const articulation = selected ? [
    (selected.fallback ? 'Fallback ' : '') + selected.articulation,
    selected.group ? 'choke group ' + selected.group : '',
    selected.group && selected.scheduled != null ? selected.scheduled + (selected.scheduled === 1 ? ' prior release scheduled' : ' prior releases scheduled') : ''
  ].filter(Boolean).join(' · ') : '';
  const receiptText = [decisionText, submitted && !releaseSubmitted ? 'MIDI API submitted; receiver unknown' : ''].filter(Boolean).join('; ');
  const causeText = event ? `${event.action || event.sourceKind || 'Physical fact'} · actor ${event.actorId ?? 'shared/unknown'}` : lane.mode === 'pattern' ? 'Pattern lane; physical trace unavailable' : 'No physical intent observed';
  let top = `${lane.role || lane.family} · ${lane.mode === 'pattern' ? 'PAT' : 'PHYS'}${inactive ? ' OFF' : ''}`, bottom = `${formatLaneGain(lane.gain ?? 1)} · requested`, priority = 'ordinary';
  if (page === 'cause') { top = causeText; bottom = event ? `Tick ${event.tick} · ${stale ? 'stale' : 'past fact'} · ${record.completeness}` : 'No retained cause'; }
  if (page === 'parameter') { top = parameter?.parameter ? `${parameter.parameter} · request ${parameter.requestedValue ?? 'unknown'}` : 'Level · requested'; bottom = parameter?.parameter ? `API ${parameter.submittedValue ?? 'unknown'} · receiver unknown` : `${formatLaneGain(lane.gain ?? 1)} · local signal unknown`; }
  if (page === 'output') { top = words(outputState); bottom = articulation || receiptText; }
  if (activeControl) { priority = 'edit'; top = activeControl.name || 'Parameter draft'; bottom = `${activeControl.value ?? 'unknown'}${activeControl.unit ? ' ' + activeControl.unit : ''} · draft`; }
  if (activeControl?.error) { priority = 'blocked'; top = 'Parameter needs attention'; bottom = activeControl.error; }
  if (simulation.state === 'paused' && !activeControl && page === 'identity') top = inactive ? 'World paused · OFF' : 'World paused';
  if (blocked || fullyRejected || !evidence?.available) { priority = 'blocked'; top = !evidence?.available ? evidence?.reason || 'Display evidence unavailable' : blocked ? words(outputState) : outcome === 'cancelled' ? 'Intent cancelled' : 'Intent rejected'; bottom = rejected || cancelled ? receiptText : 'Output activity not confirmed'; }
  const patchIdentity = lane.instrumentRef?.definitionHash || lane.instrumentPatchId || null;
  const explanation = explainPhysicalCause({ lane, evidence, operational, mix });
  const detail = [lane.name, `${lane.role} · ${lane.mode}; world ${simulation.state || 'unreported'}; output ${words(outputState)}`, top, bottom, receiptText,
    selected ? 'Selected source ' + selected.map + ' / ' + selected.zone + ' · ' + articulation : '',
    `Requested lane level ${formatLaneGain(lane.gain ?? 1)}; project revision ${revision}; display evidence revision ${evidence?.revision ?? 'unknown'}; current patch ${patchIdentity || 'unknown'}`,
    event ? `Intent ${event.intentId}; batch ${event.batchId}; mapping ${event.mappingId || 'unknown'}; graph revision ${event.graphRevision ?? 'unknown'}; definition revision ${event.mappingRevision ?? 'unknown'}; ${event.mappingEvidence || 'unrecorded'}; voice ${event.voiceId || 'unknown'}` : 'Cause unknown',
    event ? `Frozen intent pitch ${event.pitchCents ?? 'unknown'} cents; velocity ${event.velocity01 ?? 'unknown'}` : '',
    ...(event ? explainCausalIntentLineage(event) : []),
    ...receipts.map(value => `${value.sinkId || 'Unknown sink'}: ${value.status || 'unknown'} / ${value.stage || 'unknown'}; target ${value.targetFrame ?? 'unknown'} ${value.targetTimeDomain || 'unreported domain'}; execution ${value.executionEpoch || 'unknown'}${value.reason ? '; ' + value.reason : ''}`),
    event ? `Sources ${event.sources.map(value => value.eventId + (value.recorded ? '' : ' (unrecorded)')).join(', ') || 'unknown'}; source tick ${event.tick}; age ${ageTicks ?? 'unknown'} ticks` : '',
    `Coverage ${record?.completeness || 'unrecorded'}; omitted ${evidence?.omitted ?? 0}; acoustic evidence unknown`,
    ...explanation.stages.map(stage => stage.label + ': ' + stage.state + ' · ' + stage.detail)].filter(Boolean).join('\n');
  const glyph = priority === 'blocked' && !['rejected', 'cancelled', 'suppressed'].includes(evidenceClass) ? '!' : { mixed: '±', rejected: '×', cancelled: '⊘', suppressed: '∅', degraded: '!', 'processor-applied': '▣', 'api-release-submitted': '↘', 'api-submitted': '↗', 'sink-admitted': '▷', 'intent-observed': '◇', unknown: '○' }[evidenceClass];
  return Object.freeze({ version: 1, laneId: lane.id, revision, projectRevision: revision, evidenceRevision: evidence?.revision ?? null, patchIdentity, name: lane.name, role: lane.role, mode: lane.mode, displayPage: page, glyph,
    sourceTick: record?.sourceTick ?? null, ageTicks, stale, outputState, evidenceClass, completeness: record?.completeness || 'unrecorded', priority, top, bottom, detail,
    recentCause: event, meter: Object.freeze({ source: 'unavailable', peak: null, rms: null }) });
}
