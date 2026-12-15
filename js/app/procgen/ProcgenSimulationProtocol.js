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

const FACT_ROWS = 'procgen-snapshot-rows/v2';
const DENSE_ROWS = 'procgen-snapshot-rows/v3';
const terrainKeys = ['status', 'tag', 'materialId', 'editId', 'revision'];
const abilityKeys = ['climb', 'parachute'];
const suffix = ['causalSequence', 'eventId', 'worldId', 'generation', 'batchId', 'simTick', 'subTick'];
const motionKeys = ['kind', 'contactSpanId', 'actorId', 'laneId', 'actionPhase', 'action', 'actionInstanceId',
  'parentCauseIds', 'positionBefore', 'positionAfter', 'precision', 'physicalPayload', ...suffix];
const supportKeys = ['kind', 'spanId', 'actorId', 'laneId', 'action', 'actionInstanceId', 'causeKind', 'contactRole',
  'positionAfter', 'anchor', 'surfaceRevision', 'observedTick', 'precision', 'physicalPayload', ...suffix];
const motionPayload = ['displacementPixels', 'pathEvidence', 'contactObserved', 'contactEvidence'];
const observedPayload = [...motionPayload, 'contactSurfaceRevision', 'contactObservedTick'];
const supportPayload = ['evidence', 'contactContinuity', 'terrainProvenance', 'surfaceCell', 'terrainFeatureId', 'pressure', 'normal'];
const pointKeys = ['x', 'y'];

function exactKeys(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const actual = Object.keys(value);
  if (actual.length !== keys.length) return false;
  for (let i = 0; i < keys.length; i++) if (actual[i] !== keys[i] || value[keys[i]] === undefined) return false;
  return true;
}
const commonBatch = batch => typeof batch.worldId === 'string' && batch.worldId.length <= 512 &&
  typeof batch.batchId === 'string' && batch.batchId.length <= 512 && Number.isSafeInteger(batch.generation) && Number.isSafeInteger(batch.tick);

// A revision is sufficient only for the exact untagged terrain record.
// Unexpected shapes, including additional evidence, stay intact.
function plainTerrain(value) {
  return value?.status === 'complete' && value.tag === null && value.materialId === null && value.editId === null &&
    simulationInteger(value.revision) && exactKeys(value, terrainKeys);
}
function unpackTerrain(revision) {
  if (!simulationInteger(revision)) throw simulationFailure('packet-invalid', 'Invalid terrain revision in dense row.');
  return { status: 'complete', tag: null, materialId: null, editId: null, revision };
}
function packFact(fact, batch) {
  const motion = fact?.kind === 'MotionCommitted';
  if (!motion && fact?.kind !== 'ContactSpanUpdated' && fact?.kind !== 'ContactSpanBegan') return fact;
  if (!exactKeys(fact, motion ? motionKeys : supportKeys) || fact.precision !== 'tick' || fact.subTick !== 0 ||
      fact.worldId !== batch.worldId || fact.generation !== batch.generation || fact.batchId !== batch.batchId ||
      fact.simTick !== batch.tick || !Number.isSafeInteger(fact.causalSequence) || !exactKeys(fact.positionAfter, pointKeys)) return fact;
  const p = fact.physicalPayload, after = fact.positionAfter;
  if (motion) {
    const observed = Object.hasOwn(p || {}, 'contactSurfaceRevision');
    if (!exactKeys(fact.positionBefore, pointKeys) || !exactKeys(p, observed ? observedPayload : motionPayload)) return fact;
    if (p.pathEvidence === 'committed-coordinate-write' && fact.eventId === batch.batchId + ':' + fact.causalSequence &&
        (observed ? p.contactObserved === true && p.contactEvidence === 'consecutive-support-endpoints-and-completed-terrain' && p.contactObservedTick === batch.tick :
          p.contactObserved === false && p.contactEvidence === 'unknown')) {
      const row = [3, fact.contactSpanId, fact.actorId, fact.laneId, fact.actionPhase, fact.action, fact.actionInstanceId, fact.parentCauseIds,
        fact.positionBefore.x, fact.positionBefore.y, after.x, after.y, p.displacementPixels, fact.causalSequence];
      if (observed) row.push(p.contactSurfaceRevision);
      return row;
    }
    const row = [0, fact.contactSpanId, fact.actorId, fact.laneId, fact.actionPhase, fact.action, fact.actionInstanceId,
      fact.parentCauseIds, fact.positionBefore.x, fact.positionBefore.y, after.x, after.y,
      p.displacementPixels, p.pathEvidence, p.contactObserved, p.contactEvidence, fact.causalSequence, fact.eventId];
    if (observed) row.push(p.contactSurfaceRevision, p.contactObservedTick);
    return row;
  }
  if (!exactKeys(fact.anchor, pointKeys) || !exactKeys(p, supportPayload) || !exactKeys(p.surfaceCell, pointKeys) ||
      fact.causeKind !== 'support' || fact.contactRole !== 'supported-body' || p.evidence !== 'completed-support-cell' ||
      p.contactContinuity !== 'consecutive-discrete-observations' || p.terrainFeatureId !== null || p.pressure !== null || p.normal !== null ||
      p.surfaceCell.x !== fact.anchor.x || p.surfaceCell.y !== fact.anchor.y) return fact;
  if (fact.observedTick === batch.tick && fact.eventId === batch.batchId + ':' + fact.causalSequence &&
      plainTerrain(p.terrainProvenance) && p.terrainProvenance.revision === fact.surfaceRevision)
    return [fact.kind === 'ContactSpanUpdated' ? 4 : 5, fact.spanId, fact.actorId, fact.laneId, fact.action, fact.actionInstanceId,
      after.x, after.y, fact.anchor.x, fact.anchor.y, fact.surfaceRevision, fact.causalSequence];
  return [fact.kind === 'ContactSpanUpdated' ? 1 : 2, fact.spanId, fact.actorId, fact.laneId, fact.action, fact.actionInstanceId,
    after.x, after.y, fact.anchor.x, fact.anchor.y, fact.surfaceRevision, fact.observedTick, p.terrainProvenance, fact.causalSequence, fact.eventId];
}

function unpackFact(row, batch, dense) {
  if (!Array.isArray(row)) return row;
  const motion = dense && row[0] === 3 && (row.length === 14 || row.length === 15) && Number.isSafeInteger(row[13]);
  if (motion || row[0] === 0 && (row.length === 18 || row.length === 20)) {
    const observed = motion ? row.length === 15 : row.length === 20;
    const physicalPayload = { displacementPixels: row[12], pathEvidence: motion ? 'committed-coordinate-write' : row[13],
      contactObserved: motion ? observed : row[14], contactEvidence: motion ? (observed ? 'consecutive-support-endpoints-and-completed-terrain' : 'unknown') : row[15] };
    if (observed) {
      physicalPayload.contactSurfaceRevision = motion ? row[14] : row[18];
      physicalPayload.contactObservedTick = motion ? batch.tick : row[19];
    }
    return { kind: 'MotionCommitted', contactSpanId: row[1], actorId: row[2], laneId: row[3], actionPhase: row[4], action: row[5],
      actionInstanceId: row[6], parentCauseIds: row[7], positionBefore: { x: row[8], y: row[9] }, positionAfter: { x: row[10], y: row[11] },
      precision: 'tick', physicalPayload, causalSequence: motion ? row[13] : row[16], eventId: motion ? batch.batchId + ':' + row[13] : row[17],
      worldId: batch.worldId, generation: batch.generation, batchId: batch.batchId, simTick: batch.tick, subTick: 0 };
  }
  const short = dense && (row[0] === 4 || row[0] === 5) && row.length === 12 && Number.isSafeInteger(row[11]);
  if (short || (row[0] === 1 || row[0] === 2) && row.length === 15) {
    return { kind: row[0] === 1 || row[0] === 4 ? 'ContactSpanUpdated' : 'ContactSpanBegan', spanId: row[1], actorId: row[2], laneId: row[3],
      action: row[4], actionInstanceId: row[5], causeKind: 'support', contactRole: 'supported-body',
      positionAfter: { x: row[6], y: row[7] }, anchor: { x: row[8], y: row[9] }, surfaceRevision: row[10], observedTick: short ? batch.tick : row[11],
      precision: 'tick', physicalPayload: { evidence: 'completed-support-cell', contactContinuity: 'consecutive-discrete-observations',
        terrainProvenance: short ? unpackTerrain(row[10]) : row[12], surfaceCell: { x: row[8], y: row[9] }, terrainFeatureId: null, pressure: null, normal: null },
      causalSequence: short ? row[11] : row[13], eventId: short ? batch.batchId + ':' + row[11] : row[14], worldId: batch.worldId, generation: batch.generation, batchId: batch.batchId, simTick: batch.tick, subTick: 0 };
  }
  throw simulationFailure('packet-invalid', 'Invalid simulation fact row.');
}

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
  const dense = commonBatch(batch) && Array.isArray(batch.facts) && batch.facts.length <= 8192 && !batch.facts.some(Array.isArray);
  const lanes = [], actors = [], cohorts = [];
  for (const lane of snapshot.lanes) {
    const row = packRow(lane, laneKeys), crew = packRow(lane?.crew, crewKeys);
    if (!row || !crew) return value;
    row[8] = crew; lanes.push(row);
  }
  for (const actor of snapshot.actors) {
    const row = packRow(actor, actorKeys);
    if (!row) return value;
    const ability = row[14];
    if (dense && plainTerrain(row[13]) && typeof ability?.climb === 'boolean' && typeof ability.parachute === 'boolean' && exactKeys(ability, abilityKeys)) {
      // Distinguish compact actors by row length, never by payload type.
      row[13] = row[13].revision;
      row[14] = Number(ability.climb) + 2 * Number(ability.parachute);
      row.push(1);
    }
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
  const compactBatch = { ...batch, snapshot: { ...snapshot, lanes, actors, cohorts } };
  if (dense) {
    compactBatch.facts = batch.facts.map(fact => packFact(fact, batch));
    return [DENSE_ROWS, { ...value, batch: compactBatch }];
  }
  return [SNAPSHOT_ROWS, { ...value, batch: compactBatch }];
}

function checkRow(row, keys) {
  if (!Array.isArray(row) || row.length !== keys.length) throw simulationFailure('packet-invalid', 'Invalid fixed-width simulation row.');
  return row;
}
function unpackSnapshot(packet) {
  if (!Array.isArray(packet)) return packet;
  const snapshot = packet[1]?.batch?.snapshot;
  const dense = packet[0] === DENSE_ROWS;
  if (packet.length !== 2 || (!dense && packet[0] !== SNAPSHOT_ROWS && packet[0] !== FACT_ROWS) || !Array.isArray(snapshot?.lanes) || snapshot.lanes.length > 1024 ||
      !Array.isArray(snapshot.actors) || snapshot.actors.length > 16384 || !Array.isArray(snapshot.cohorts) || snapshot.cohorts.length > 32)
    throw simulationFailure('packet-invalid', 'Invalid simulation snapshot row inventory.');
  if (dense || packet[0] === FACT_ROWS) {
    const { batch } = packet[1];
    if (!commonBatch(batch) || !Array.isArray(batch.facts) || batch.facts.length > 8192)
      throw simulationFailure('packet-invalid', 'Invalid simulation fact inventory.');
    for (let i = 0; i < batch.facts.length; i++) batch.facts[i] = unpackFact(batch.facts[i], batch, dense);
  }
  for (let i = 0; i < snapshot.lanes.length; i++) {
    const lane = checkRow(snapshot.lanes[i], laneKeys), crew = checkRow(lane[8], crewKeys);
    snapshot.lanes[i] = { laneId: lane[0], alive: lane[1], buildingCount: lane[2], bashingCount: lane[3], diggingCount: lane[4],
      miningCount: lane[5], blockingCount: lane[6], floatingCount: lane[7],
      crew: { active: crew[0], completed: crew[1], failed: crew[2], deferred: crew[3], retiredOwnerOnly: crew[4], observedCrew: crew[5] } };
  }
  for (let i = 0; i < snapshot.actors.length; i++) {
    const actor = snapshot.actors[i];
    if (dense && Array.isArray(actor) && actor.length === 16 && actor[15] === 1) {
      const flags = actor[14];
      if (!simulationInteger(flags, 0, 3)) throw simulationFailure('packet-invalid', 'Invalid actor abilities in dense row.');
      actor[13] = unpackTerrain(actor[13]);
      actor[14] = { climb: !!(flags & 1), parachute: !!(flags & 2) };
    } else checkRow(actor, actorKeys);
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
