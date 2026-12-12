import { validatePickupGate, pickupBounds, sweptPickupCrossings } from './physical/PickupGates.js';
import { validateCausalInstrumentGraph } from './CausalMusicEngine.js';
import { digestPlan } from '../TerrainAuthoringAdapter.js';

const check = (ok, message) => { if (!ok) throw new Error(message); };
export function pickupEditSource(world) {
  const { graph, revision } = world.physicalAuthoring;
  return Object.freeze({ worldId: world.worldId, generation: world.generation, tick: world.tickIndex,
    revision, mappingRevision: graph.revision, terrainRevision: world.terrainRevision,
    junctionRevision: world.physicalJunctions.revision });
}
// Reuse actual movement from one committed boundary. This is geometric
// evidence only. Admission, hysteresis and ensemble eligibility stay live.
export function previewPickupCrossings(changes, source, movement) {
  if (!movement || movement.generation !== source.generation || movement.worldId !== source.worldId ||
      movement.tick !== source.tick || movement.terrainRevision !== source.terrainRevision ||
      movement.status !== 'complete') return { status: 'unavailable', count: null, samples: [] };
  const samples = []; let count = 0, checks = 0;
  for (const { after: gate } of changes) {
    if (gate.tuning || gate.bypass) continue;
    for (const motion of movement.segments) {
      if (gate.laneScope && !gate.laneScope.includes(motion.laneId)) continue;
      if ((checks += gate.geometry.points?.length || 4) > 32768) return { status: 'capacity', count: null, samples: [] };
      for (const hit of sweptPickupCrossings(gate, motion.before, motion.after)) {
        if (['negative', 'positive'].includes(gate.directionPolicy) && gate.directionPolicy !== hit.direction) continue;
        count++;
        if (samples.length < 8) samples.push({ gateId: gate.id, actorId: motion.actorId, sourceEventId: motion.eventId,
          direction: hit.direction, fraction: hit.fraction, transition: hit.transition });
      }
    }
  }
  return { status: 'complete', tick: source.tick, count, samples };
}
export function preparePickupEdit(world, draft, transactionId) {
  const now = pickupEditSource(world), state = world.physicalAuthoring, graph = state.graph;
  check(Object.keys(now).every(key => now[key] === draft.source?.[key]), 'The world changed. Review a new gate draft.');
  const { ids, dx, dy, pitch, direction, bypass, placement, pitchMode = 'set', fieldIds = [], root = null, priority = null, width = null } = draft;
  check(Array.isArray(fieldIds) && new Set(fieldIds).size === fieldIds.length && ['set', 'offset'].includes(pitchMode),
    'Choose distinct harmonic fields and a supported pitch operation.');
  check(Array.isArray(ids) && ids.length + fieldIds.length <= 64 && new Set(ids).size === ids.length &&
    (placement ? !ids.length && !fieldIds.length : ids.length + fieldIds.length > 0), 'Select up to 64 objects or place one new gate.');
  check(Number.isSafeInteger(dx) && Number.isSafeInteger(dy) && (pitch == null || Number.isFinite(pitch)) &&
    (bypass == null || typeof bypass === 'boolean'), 'Use whole world pixels and a finite pitch in cents.');
  check(!fieldIds.length || (!direction && pitch == null && bypass == null), 'Pitch and crossing policy apply only to gates. Use translation for a mixed group.');
  check(!ids.length && !placement || root == null && priority == null && width == null, 'Tuning root and boundary controls apply only to harmonic fields.');
  const fieldIndex = new Map((graph.harmonicFields || []).map(item => [item.id, item]));
  const current = new Map((graph.pickups || []).map(item => [item.id, item]));
  const edited = new Map(), changes = [];
  const instruments = [...graph.instruments];
  const checkGate = (gate, field = false) => {
    const b = pickupBounds(gate);
    if (dx || dy || placement) check(b.x1 >= world.leftEdgeX && b.x2 < world.width && b.y1 >= 0 && b.y2 < world.laneCount * world.laneHeight,
      'A gate leaves the active world. No changes applied.');
    if ((dx || dy || placement) && gate.laneScope) check(gate.laneScope.some(lane => b.y1 < (lane + 1) * world.laneHeight && b.y2 >= lane * world.laneHeight),
      'The wire must intersect its declared lane.');
    if (field) fieldIndex.set(gate.id, gate); else edited.set(gate.id, gate);
  };
  if (placement) {
    const { x, y, length, lane } = placement;
    check([x, y, lane, length].every(Number.isSafeInteger) && length > 0 && lane >= 0 && lane < world.laneCount &&
      Math.floor(y / world.laneHeight) === lane && Math.floor((y + length) / world.laneHeight) === lane,
    'Place both endpoints inside the same physical lane.');
    const gateId = 'pickup:' + transactionId;
    check(!current.has(gateId) && !instruments.some(item => item.id === gateId), 'The pickup identity is already present.');
    const gate = validatePickupGate({ id: gateId, revision: 1, laneScope: [lane], directionPolicy: direction || 'either', bypass: bypass ?? false,
      pitchMap: { mode: 'fixed', baseCents: pitch ?? 6900 }, geometry: { kind: 'segment', points: [{ x, y }, { x, y: y + length }] } });
    checkGate(gate);
    instruments.push({ id: gateId, sourceKind: 'PickupCrossing', pickupId: gateId, pitchCents: gate.pitchMap.baseCents,
      velocity01: 0.7, role: 'gate', route: 'local' });
    changes.push({ id: gate.id, before: null, after: gate });
  } else {
    for (const id of [...ids].sort()) {
      const gate = current.get(id);
      check(gate, 'A selected pickup was removed. Review the entire group again.');
      check(!state.instances.some(item => !item.detached && item.objectIds?.pickups?.includes(id)),
        'Detach the owning fragment before editing gate ' + id + '.');
      if (dx || dy) check(!graph.routes?.some(route => route.markers.some(marker => marker.gateId === id)),
        'Gate ' + id + ' anchors a route. Move it with the authored route path.');
      const geometry = gate.geometry;
      const moved = geometry.kind === 'band' ? { kind: 'band', bounds: {
        x1: geometry.bounds.x1 + dx, y1: geometry.bounds.y1 + dy, x2: geometry.bounds.x2 + dx, y2: geometry.bounds.y2 + dy
      } } : { kind: geometry.kind, points: geometry.points.map(point => ({ x: point.x + dx, y: point.y + dy })) };
      check(pitch == null || gate.pitchMap.mode === 'fixed', 'Only fixed-pitch gates can share a pitch edit.');
      const next = validatePickupGate({ ...gate, geometry: moved, revision: gate.revision + 1,
        directionPolicy: direction || gate.directionPolicy, bypass: bypass ?? gate.bypass,
        pitchMap: { ...gate.pitchMap, baseCents: pitch == null ? gate.pitchMap.baseCents : pitchMode === 'offset' ? gate.pitchMap.baseCents + pitch : pitch } });
      checkGate(next); changes.push({ id, before: gate, after: next });
    }
    for (const id of [...fieldIds].sort()) {
      const field = fieldIndex.get(id);
      check(field, 'A selected harmonic field was removed. Review the group.');
      check(!state.instances.some(item => !item.detached && item.objectIds?.harmonicFields?.includes(id)), 'Detach the owning fragment before editing field ' + id + '.');
      const { x1, x2, y1, y2 } = field.geometry.bounds;
      const next = { ...field, revision: field.revision + 1, priority: priority ?? field.priority, width: width ?? field.width,
        geometry: { kind: 'band', bounds: { x1: x1 + dx, x2: x2 + dx, y1: y1 + dy, y2: y2 + dy } },
        tuning: root == null ? field.tuning : { ...field.tuning, referenceCents: root } };
      checkGate(next, true); changes.push({ id, before: field, after: next });
    }
    check(dx || dy || changes.some(({ before, after }) => before.tuning ?
      before.tuning.referenceCents !== after.tuning.referenceCents || before.width !== after.width || before.priority !== after.priority :
      before.directionPolicy !== after.directionPolicy || before.bypass !== after.bypass ||
      before.pitchMap.baseCents !== after.pitchMap.baseCents), 'Change a position or property first.');
  }
  const pickups = placement ? [...current.values(), ...edited.values()] : [...current.values()].map(item => edited.get(item.id) || item);
  const candidate = validateCausalInstrumentGraph({ ...graph, instruments, pickups, ...(fieldIds.length ? { harmonicFields: [...fieldIndex.values()] } : {}), revision: graph.revision + 1, editCommandId: transactionId });
  return { changes, command: { id: transactionId, transactionId, kind: 'physical-authoring', origin: 'manual', target: { generation: world.generation },
    parameters: { authoring: { version: 1, operation: 'graph-only', transactionId, expectedRevision: now.revision,
      expectedJunctionRevision: now.junctionRevision, expectedGraphDigest: digestPlan(graph), graph: candidate,
      instances: state.instances, junctions: world.physicalJunctions.definitions, terrain: null } } } };
}
