import { procgenSimulationExecutionPolicy } from './ProcgenSimulationExecutionPolicy.js';
import { procgenSimulationProfile } from './ProcgenSimulationProfiles.js';


export const PROCGEN_SIMULATION_PROTOCOL = 'lemmings-authoritative-simulation/v1';
export const SIMULATION_PACKET_BYTES = 8 * 1048576;
export const SIMULATION_MAX_CONSUMERS = 4;
export const simulationFailure = (code, message) => Object.assign(new Error(message), { name: 'ProcgenSimulationError', code });
export const simulationInteger = (value, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= min && value <= max;
export function validateSimulationManifest(value) {
  procgenSimulationProfile(value?.resourceProfile); procgenSimulationExecutionPolicy(value?.executionPolicy);
  if (!value || value.schema !== PROCGEN_SIMULATION_PROTOCOL || typeof value.ownerId !== 'string' || !value.ownerId || value.ownerId.length > 128 ||
      !simulationInteger(value.ownerEpoch, 1) || !simulationInteger(value.documentRevision) || value.checkpoint?.version !== 2 ||
      !simulationInteger(value.checkpoint.laneCount, 1, 1024) || value.resourceProfile === 'single-lane-v1' && value.checkpoint.laneCount !== 1 ||
      value.resourceProfile === 'ensemble-v1' && value.checkpoint.laneCount > 128 || typeof value.rootPath !== 'string' || value.rootPath.length > 4096 ||
      value.nominalSpeed != null && (!Number.isFinite(value.nominalSpeed) || value.nominalSpeed <= 0 || value.nominalSpeed > 1000000) ||
      !Number.isFinite(value.bpm) || value.bpm <= 0 || value.bpm > 1000000 || typeof value.playing !== 'boolean' ||
      typeof value.scoreTimeline !== 'boolean' || !value.graph || value.semantic?.version !== 1) throw simulationFailure('manifest-invalid', 'The simulation host requires one completed world and semantic continuation.');
  return value;
}
export function simulationEnvelope(manifest, type, fields = {}) {
  return { protocol: PROCGEN_SIMULATION_PROTOCOL, ownerId: manifest.ownerId, ownerEpoch: manifest.ownerEpoch, documentRevision: manifest.documentRevision, type, ...fields };
}
export const isSimulationEnvelope = (value, manifest) => value?.protocol === PROCGEN_SIMULATION_PROTOCOL && value.ownerId === manifest.ownerId &&
  value.ownerEpoch === manifest.ownerEpoch && value.documentRevision === manifest.documentRevision;
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { fatal: true });
export function encodeSimulationPacket(value, buffer, packetBytes = SIMULATION_PACKET_BYTES) {
  if (![2 * 1048576, SIMULATION_PACKET_BYTES].includes(packetBytes) || !(buffer instanceof ArrayBuffer) || buffer.byteLength !== packetBytes) throw simulationFailure('packet-ownership', 'A simulation packet needs its exclusively owned pool buffer.');
  const text = JSON.stringify(value);
  if (typeof text !== 'string' || text.length > packetBytes) throw simulationFailure('causal-capacity', 'The completed causal packet exceeds the admitted transfer capacity.');
  const encoded = encoder.encodeInto(text, new Uint8Array(buffer));
  if (encoded.read !== text.length) throw simulationFailure('causal-capacity', 'The completed causal packet exceeds the admitted transfer capacity.');
  return encoded.written;
}
// Only visit the fresh result of JSON.parse. The transfer lease already bounds
// UTF-8 bytes, and parsed trees have no cycles, accessors or sparse arrays.
function sealPacket(root) {
  let nodes = 0;
  const visit = (value, depth) => {
    if (++nodes > 500000 || depth > 48) throw simulationFailure('packet-invalid', 'Simulation packet exceeds its structural budget.');
    if (!value || typeof value !== 'object') {
      if (typeof value === 'number' && !Number.isFinite(value)) throw simulationFailure('packet-invalid', 'Simulation numbers must be finite.');
      return;
    }
    if (Array.isArray(value)) {
      if (nodes + value.length > 500000) throw simulationFailure('packet-invalid', 'Simulation packet exceeds its structural budget.');
      for (let i = 0; i < value.length; i++) visit(value[i], depth + 1);
    } else {
      for (const key in value) {
        if (!Object.hasOwn(value, key)) continue;
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw simulationFailure('packet-invalid', 'Unsafe simulation packet property.');
        visit(value[key], depth + 1);
      }
    }
    Object.freeze(value);
  };
  visit(root, 0);
  return root;
}
export function decodeSimulationPacket(buffer, bytes, packetBytes = SIMULATION_PACKET_BYTES) {
  if (![2 * 1048576, SIMULATION_PACKET_BYTES].includes(packetBytes) || !(buffer instanceof ArrayBuffer) || buffer.byteLength !== packetBytes || !simulationInteger(bytes, 1, buffer.byteLength)) throw simulationFailure('packet-invalid', 'Invalid simulation transfer lease.');
  const value = JSON.parse(decoder.decode(new Uint8Array(buffer, 0, bytes)));
  if (value?.batch?.version !== 1 || !Array.isArray(value.batch.facts) || !Array.isArray(value.intents) ||
      value.batch.snapshot?.tick !== value.batch.tick || value.batch.snapshot?.generation !== value.batch.generation ||
      !simulationInteger(value.sequence, 1)) throw simulationFailure('packet-invalid', 'A completed packet must carry the canonical PhysicalEventBatch and its matching snapshot.');
  return sealPacket(value);
}
