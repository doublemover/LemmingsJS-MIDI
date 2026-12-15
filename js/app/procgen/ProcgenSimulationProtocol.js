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
// A packet is self-contained. Fixed-order snapshot rows omit repeated
// property names in transit only. Unknown row shapes stay verbatim.
const SNAPSHOT_ROWS = 'procgen-snapshot-rows/v1';
const laneKeys = ['laneId', 'alive', 'buildingCount', 'bashingCount', 'diggingCount', 'miningCount', 'blockingCount', 'floatingCount', 'crew'];
const crewKeys = ['active', 'completed', 'failed', 'deferred', 'retiredOwnerOnly', 'observedCrew'];
const actorKeys = ['actorId', 'laneId', 'x', 'y', 'action', 'actionInstanceId', 'terminalReason', 'spawnTick', 'spawnLaneIndex',
  'direction', 'birthCohortId', 'crewOriginIds', 'crewOriginComplete', 'terrainProvenance', 'abilities'];
const slotKeys = ['laneId', 'tick', 'actorId', 'status', 'reason'];

function packRow(row, keys) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const result = new Array(keys.length);
  let index = 0;
  for (const key in row) {
    if (!Object.hasOwn(row, key)) continue;
    if (key !== keys[index] || row[key] === undefined) return null;
    result[index++] = row[key];
  }
  return index === keys.length ? result : null;
}

function packSnapshot(value) {
  const batch = value?.batch, snapshot = batch?.snapshot;
  if (!snapshot || !Array.isArray(snapshot.lanes) || snapshot.lanes.length < 64 || snapshot.lanes.length > 1024 ||
      !Array.isArray(snapshot.actors) || snapshot.actors.length > 16384 || !Array.isArray(snapshot.cohorts) || snapshot.cohorts.length > 32) return value;
  const lanes = [], actors = [], cohorts = [];
  for (const lane of snapshot.lanes) {
    const row = packRow(lane, laneKeys), crew = packRow(lane?.crew, crewKeys);
    if (!row || !crew) return value;
    row[8] = crew; lanes.push(row);
  }
  for (const actor of snapshot.actors) {
    const row = packRow(actor, actorKeys);
    if (!row) return value;
    actors.push(row);
  }
  for (const cohort of snapshot.cohorts) {
    if (!Array.isArray(cohort?.slots) || cohort.slots.length > 1024) return value;
    const slots = [];
    for (const source of cohort.slots) {
      const slot = packRow(source, slotKeys);
      if (!slot) return value;
      slots.push(slot);
    }
    cohorts.push({ ...cohort, slots });
  }
  return [SNAPSHOT_ROWS, { ...value, batch: { ...batch, snapshot: { ...snapshot, lanes, actors, cohorts } } }];
}

function checkRow(row, keys) {
  if (!Array.isArray(row) || row.length !== keys.length) throw simulationFailure('packet-invalid', 'Invalid fixed-width simulation row.');
  return row;
}
function unpackSnapshot(packet) {
  if (!Array.isArray(packet)) return packet;
  const snapshot = packet[1]?.batch?.snapshot;
  if (packet.length !== 2 || packet[0] !== SNAPSHOT_ROWS || !Array.isArray(snapshot?.lanes) || snapshot.lanes.length > 1024 ||
      !Array.isArray(snapshot.actors) || snapshot.actors.length > 16384 || !Array.isArray(snapshot.cohorts) || snapshot.cohorts.length > 32)
    throw simulationFailure('packet-invalid', 'Invalid simulation snapshot row inventory.');
  for (let i = 0; i < snapshot.lanes.length; i++) {
    const lane = checkRow(snapshot.lanes[i], laneKeys), crew = checkRow(lane[8], crewKeys);
    snapshot.lanes[i] = { laneId: lane[0], alive: lane[1], buildingCount: lane[2], bashingCount: lane[3], diggingCount: lane[4],
      miningCount: lane[5], blockingCount: lane[6], floatingCount: lane[7],
      crew: { active: crew[0], completed: crew[1], failed: crew[2], deferred: crew[3], retiredOwnerOnly: crew[4], observedCrew: crew[5] } };
  }
  for (let i = 0; i < snapshot.actors.length; i++) {
    const actor = checkRow(snapshot.actors[i], actorKeys);
    snapshot.actors[i] = { actorId: actor[0], laneId: actor[1], x: actor[2], y: actor[3], action: actor[4], actionInstanceId: actor[5],
      terminalReason: actor[6], spawnTick: actor[7], spawnLaneIndex: actor[8], direction: actor[9], birthCohortId: actor[10],
      crewOriginIds: actor[11], crewOriginComplete: actor[12], terrainProvenance: actor[13], abilities: actor[14] };
  }
  for (const cohort of snapshot.cohorts) {
    if (!Array.isArray(cohort?.slots) || cohort.slots.length > 1024) throw simulationFailure('packet-invalid', 'Invalid cohort slot inventory.');
    for (let i = 0; i < cohort.slots.length; i++) {
      const slot = checkRow(cohort.slots[i], slotKeys);
      cohort.slots[i] = { laneId: slot[0], tick: slot[1], actorId: slot[2], status: slot[3], reason: slot[4] };
    }
  }
  return packet[1];
}
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { fatal: true });
export function encodeSimulationPacket(value, buffer, packetBytes = SIMULATION_PACKET_BYTES, compact = true) {
  if (![2 * 1048576, SIMULATION_PACKET_BYTES].includes(packetBytes) || !(buffer instanceof ArrayBuffer) || buffer.byteLength !== packetBytes) throw simulationFailure('packet-ownership', 'A simulation packet needs its exclusively owned pool buffer.');
  const text = JSON.stringify(compact ? packSnapshot(value) : value);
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
  const value = unpackSnapshot(JSON.parse(decoder.decode(new Uint8Array(buffer, 0, bytes))));
  if (value?.batch?.version !== 1 || !Array.isArray(value.batch.facts) || !Array.isArray(value.intents) ||
      value.batch.snapshot?.tick !== value.batch.tick || value.batch.snapshot?.generation !== value.batch.generation ||
      !simulationInteger(value.sequence, 1)) throw simulationFailure('packet-invalid', 'A completed packet must carry the canonical PhysicalEventBatch and its matching snapshot.');
  return sealPacket(value);
}
