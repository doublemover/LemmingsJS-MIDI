import { isCompiledAcousticPlan } from './AcousticMap.js';
import { cloneData, cloneMutableData, freezeData } from '../../core/CanonicalData.js';
const natural = value => Number.isSafeInteger(value) && value >= 0, number = (value, low, high) => Number.isFinite(value) && value >= low && value <= high;
const plain = value => value && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 512;
const point = value => plain(value) && Object.keys(value).every(key => ['x', 'y'].includes(key)) && [value.x, value.y].every(value => number(value, -10000000, 10000000));
const validated = new WeakSet(), attachments = new WeakSet();
export function validateSpatialAttachment(value) {
  if (attachments.has(value)) return value;
  if (!plain(value) || Object.keys(value).some(key => !['kind', 'bodyId', 'position', 'materialMode', 'articulation', 'site01'].includes(key)) || !['actor', 'struck-point', 'persistent-body'].includes(value.kind) || value.materialMode != null && !['source-instrument', 'zone-response'].includes(value.materialMode) || value.articulation != null && !['hard', 'soft', 'muted'].includes(value.articulation) || value.site01 != null && !number(value.site01, 0, 1) || (value.kind === 'persistent-body' ? !id(value.bodyId) || !point(value.position) : value.bodyId != null || value.position != null)) throw new TypeError('Spatial sources attach explicitly to an actor, struck world point or named persistent body anchor.');
  const result = freezeData(cloneData(value, { maxBytes: 2048, maxNodes: 32 }));
  attachments.add(result); return result;
}
export function validateSpatialState(raw) {
  if (validated.has(raw)) return raw;
  return sealSpatialState(cloneMutableData(raw, { maxBytes: 16384, maxNodes: 1024 }));
}
function sealSpatialState(value) {
  if (value?.schema !== 'lemmings-spatial-state/v1' || Object.keys(value).some(key => !['schema', 'mapHash', 'mapId', 'mapRevision', 'worldId', 'voiceId', 'generation', 'sourceAttachment', 'sourceWorldPosition', 'listenerWorldPosition', 'listenerMode', 'coordinateScale', 'panMode', 'distanceCurve', 'absorptionMapping', 'absorptionCutoffHz', 'occlusion01', 'gain01', 'pan01', 'lowpassHz', 'zoneSends', 'memberships', 'dryRemainder01', 'materialResponseId', 'sourceTick', 'sourceTickDurationMs', 'validUntil', 'terrainRevision', 'smoothingSeconds', 'evidence'].includes(key)) || value.mapHash != null && (typeof value.mapHash !== 'string' || !/^[a-f0-9]{64}$/.test(value.mapHash)) || ![value.mapId, value.worldId, value.voiceId].every(id) || ![value.mapRevision, value.generation, value.sourceTick, value.terrainRevision].every(natural) || !point(value.sourceWorldPosition) || !point(value.listenerWorldPosition) || !['fixed-world', 'selected-actor', 'camera-follow'].includes(value.listenerMode) || value.coordinateScale !== 'world-pixels' || !['equal-power-stereo', 'mono'].includes(value.panMode) || value.distanceCurve !== 'bounded-inverse-world-pixel-distance/v1' || value.absorptionMapping !== 'monotone-amplitude-to-minus3dB-cutoff/v1' || !number(value.absorptionCutoffHz, 20, 20000) || !number(value.dryRemainder01, 0, 1) || !number(value.occlusion01, 0, 1) || !number(value.gain01, 0, 1) || !number(value.pan01, -1, 1) || !number(value.lowpassHz, 20, 24000) || !number(value.sourceTickDurationMs, 0.1, 10000) || !number(value.smoothingSeconds, 0.008, 0.25) || !value.validUntil || Object.keys(value.validUntil).length !== 1 || !natural(value.validUntil.sourceTick) || value.validUntil.sourceTick < value.sourceTick || value.validUntil.sourceTick > value.sourceTick + 120 || value.evidence !== 'committed-world-control-observation;authored-curves;not-measured-acoustics' || value.materialResponseId !== null && !id(value.materialResponseId)) throw new TypeError('Spatial state needs exact source/listener identity, world units, bounded controls and source-tick expiry.');
  value.sourceAttachment = validateSpatialAttachment(value.sourceAttachment);
  if (!Array.isArray(value.zoneSends) || value.zoneSends.length > 8 || new Set(value.zoneSends.map(send => send.returnId)).size !== value.zoneSends.length || value.zoneSends.some(send => !send || Object.keys(send).some(key => !['returnId', 'amount01'].includes(key)) || !id(send.returnId) || !number(send.amount01, 0, 1)) || !Array.isArray(value.memberships) || value.memberships.length > 8 || new Set(value.memberships.map(member => member.zoneId)).size !== value.memberships.length || value.memberships.some(member => !member || Object.keys(member).some(key => !['zoneId', 'revision', 'priority', 'blend01', 'boundaryDistancePixels', 'materialResponseId', 'receiverGroup'].includes(key)) || ![member.zoneId, member.materialResponseId, member.receiverGroup].every(id) || !natural(member.revision) || !Number.isSafeInteger(member.priority) || Math.abs(member.priority) > 10000 || !number(member.blend01, 0, 1) || !Number.isFinite(member.boundaryDistancePixels)) || value.memberships.reduce((sum, member) => sum + member.blend01, 0) > 1 + 1e-8) throw new TypeError('Spatial memberships and shared sends must be unique, normalized and bounded.');
  const result = freezeData(value); validated.add(result); return result;
}
const absorptionCutoff = curve => {
  if (!curve?.length) return 20000; const threshold = Math.SQRT1_2; if (curve[0].gain01 <= threshold) return curve[0].frequencyHz;
  for (let index = 1; index < curve.length; index++) if (curve[index].gain01 < threshold) { const a = curve[index - 1], b = curve[index], ratio = (a.gain01 - threshold) / (a.gain01 - b.gain01); return Math.exp(Math.log(a.frequencyHz) + ratio * Math.log(b.frequencyHz / a.frequencyHz)); }
  return 20000;
};
export function evaluateSpatialState({ plan, mapHash = null, worldId, generation, voiceId, sourceAttachment, sourceWorldPosition, listenerWorldPosition, sourceTick, terrainRevision, occlusion01 = 0, tickDurationMs }) {
  const { map } = plan, listener = map.listener, dx = sourceWorldPosition.x - listenerWorldPosition.x, dy = sourceWorldPosition.y - listenerWorldPosition.y, distance = Math.hypot(dx, dy), zones = plan.evaluate(sourceWorldPosition),
    gain = listener.minimumGain01 + (1 - listener.minimumGain01) / (1 + listener.rolloff * Math.max(0, distance - listener.referenceDistancePixels) / listener.referenceDistancePixels),
    absorption = map.controls.absorb01, cutoff = absorptionCutoff(plan.responses.get(zones.materialResponseId)?.absorptionCurve), lowpass = Math.min(20000 * (cutoff / 20000) ** absorption, 20000 * (map.occlusion.closedLowpassHz / 20000) ** occlusion01), validTicks = Math.min(120, Math.max(2, Math.ceil(2000 / map.controlRateHz / Math.max(1, tickDurationMs))));
  // Compiled maps create fresh frozen zone records with schema-bounded
  // memberships. Copy the two borrowed points before sealing the result.
  const owned = isCompiledAcousticPlan(plan);
  const seal = owned ? sealSpatialState : validateSpatialState;
  return seal({ schema: 'lemmings-spatial-state/v1', ...(mapHash != null ? { mapHash } : {}), mapId: map.id, mapRevision: map.revision, worldId, generation, voiceId, sourceAttachment,
    sourceWorldPosition: owned ? { x: sourceWorldPosition.x, y: sourceWorldPosition.y } : sourceWorldPosition,
    listenerWorldPosition: owned ? { x: listenerWorldPosition.x, y: listenerWorldPosition.y } : listenerWorldPosition,
    listenerMode: listener.mode, coordinateScale: 'world-pixels', panMode: listener.panMode, distanceCurve: 'bounded-inverse-world-pixel-distance/v1', absorptionMapping: 'monotone-amplitude-to-minus3dB-cutoff/v1', absorptionCutoffHz: cutoff,
    occlusion01, gain01: gain * (1 - occlusion01 * (1 - map.occlusion.minimumGain01)), pan01: listener.panMode === 'mono' ? 0 : Math.max(-1, Math.min(1, dx / listener.panWidthPixels)), lowpassHz: Math.max(20, Math.min(24000, lowpass)),
    ...zones, sourceTick, sourceTickDurationMs: tickDurationMs, validUntil: { sourceTick: sourceTick + validTicks }, terrainRevision, smoothingSeconds: Math.max(0.008, Math.min(0.25, 1 / map.controlRateHz)), evidence: 'committed-world-control-observation;authored-curves;not-measured-acoustics' });
}
