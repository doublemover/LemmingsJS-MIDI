// Only BEGIN acknowledgements establish an applied source. A window may
// contain tails or sources without a matching notification. Never equate
// this bounded overlap evidence with a decomposition of the mixed PCM.
export function describeFreezeWindow({ voices, recent, receipt, definition }) {
  const capture = receipt?.spectralCapture;
  if (!capture || !definition || definition.nodes.find(row => row.id === receipt.nodeId)?.kind !== 'spectral-freeze') return null;
  const source = definition.nodes.find(row => row.id === 'capture-source' && row.kind === 'sidechain-in');
  const input = id => definition.edges.filter(edge => edge.to.nodeId === id);
  const send = input('send'), wet = input(receipt.nodeId);
  if (!source || send.length !== 1 || wet.length !== 1 || send[0].from.nodeId !== 'capture-source' ||
      wet[0].from.nodeId !== 'send' || source.parameters.voiceSelection) return null;
  const { sourceBusId, tap } = source.parameters;
  const endFrame = receipt.targetFrame, startFrame = endFrame - capture.sourceWindowFrames;
  const observed = [], ids = new Set();
  let omitted = 0;
  const accept = (voice, end) => {
    if (!Number.isSafeInteger(voice.appliedBeginFrame) || voice.appliedBeginFrame >= endFrame || end <= startFrame ||
        voice.appliedBeginFrame >= end || (voice.freezeLaneChanged || voice.audioLaneId == null) && sourceBusId !== 'owner' ||
        sourceBusId !== 'owner' && sourceBusId !== 'lane:' + voice.audioLaneId) return;
    const meta = voice.captureMeta;
    if (!meta?.sourceEventIds?.length || !meta.executionEpoch || !meta.semanticVoiceId) return;
    if (observed.length === 32) { omitted++; return; }
    const row = Object.freeze({ laneId: voice.audioLaneId ?? voice.laneIndex, actorId: voice.performanceIdentity?.actorId ?? null,
      generation: meta.generation, executionEpoch: meta.executionEpoch, voiceId: meta.semanticVoiceId,
      firstAppliedFrame: voice.appliedBeginFrame, endedFrame: Number.isFinite(end) ? end : null });
    observed.push(row);
    for (const id of meta.sourceEventIds.slice(0, 8)) if (ids.size < 128 && typeof id === 'string' && id.length && id.length <= 512) ids.add(id);
  };
  if (!capture.capturedSilence) {
    for (const voice of voices) if (voice.owner === receipt.owner && !voice.kernelEnded) accept(voice, Infinity);
    for (const row of recent) if (row) accept(row, row.endedFrame);
  }
  return Object.freeze({ sourceBusId, tap, startFrame, endFrame, serial: capture.serial, sampleRate: receipt.sampleRate,
    graphDefinitionHash: receipt.graphDefinitionHash, ownerRouteRevision: receipt.ownerRouteRevision,
    sources: Object.freeze(observed), sourceEventIds: Object.freeze([...ids]), omitted,
    evidence: capture.capturedSilence ? 'captured-silence' : observed.length ? 'bounded-applied-voice-overlap' : 'no-matching-applied-voice',
    complete: false, acousticReceipt: false });
}

// Release the rich voice and observer objects immediately. Preserve only
// a bounded projection during the maximum rolling capture lookback.
export function rememberFreezeSource(history, voice, endedFrame) {
  if (voice.appliedBeginFrame == null || !voice.captureMeta?.sourceEventIds?.length) return;
  const { generation, executionEpoch, semanticVoiceId, sourceEventIds } = voice.captureMeta;
  if (typeof semanticVoiceId !== 'string' || semanticVoiceId.length > 512 || typeof executionEpoch !== 'string' ||
      executionEpoch.length > 512 || !Array.isArray(sourceEventIds)) return;
  const index = history.cursor;
  history.rows[index] = { endedFrame, appliedBeginFrame: voice.appliedBeginFrame, audioLaneId: voice.audioLaneId,
    laneIndex: voice.laneIndex, freezeLaneChanged: voice.freezeLaneChanged, performanceIdentity: { actorId: voice.performanceIdentity?.actorId },
    captureMeta: { generation, executionEpoch, semanticVoiceId, sourceEventIds: sourceEventIds.slice(0, 8).filter(id => typeof id === 'string' && id.length && id.length <= 512) } };
  history.cursor = (index + 1) % 128;
}
