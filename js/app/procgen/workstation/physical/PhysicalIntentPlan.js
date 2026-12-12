import { canonicalDataText } from '../../../../core/CanonicalData.js';
import { freeze, identity, plain } from './PhysicalSchema.js';

const plans = new WeakMap();
const physicalSources = new Set(['MotionCommitted', 'PickupCrossing', 'ActionEntered', 'ContactSpanBegan', 'TerrainWorkCommitted', 'EncounterResponse', 'ContactResolved']);
const units = new Set(['pixels', 'cents', 'ratio', 'frames', 'actors', 'cells']);
const number = value => Number.isFinite(value) && Math.abs(value) <= 1e9;
const boundedId = value => identity(value) && value.length <= 64;
const fail = message => { throw new Error('Physical intent plan: ' + message); };
const check = (value, fields) => {
  if (!plain(value) || Object.keys(value).some(key => !fields.includes(key))) fail('unsupported declaration or extra field');
};
const types = Object.freeze({
  spacing: ['pixels'], actionPhase: ['frames'], encounterSize: ['actors'], changedCells: ['cells'],
  transform: [null, 'input', 'from', 'to', 'range', 'output'],
  quantize: ['cents', 'input', 'step'], hysteresis: ['gate', 'input', 'unit', 'low', 'high'],
  delay: [null, 'input', 'unit', 'initial', 'gain'], sum: [null, 'left', 'right', 'unit', 'limit']
});

export function validatePhysicalIntentPlan(value, instrument) {
  check(value, ['version', 'nodes', 'pitch', 'velocity', 'gate', 'role', 'fallbackRole']);
  if (value.version !== 1 || !Array.isArray(value.nodes) || !value.nodes.length || value.nodes.length > 32 ||
      !physicalSources.has(instrument.sourceKind) || instrument.response || instrument.articulation || instrument.actionVoicePolicy ||
      instrument.topologyRegionId || instrument.formationId || instrument.harmonicFields || instrument.contactTravel)
    fail('choose one direct physical source and 1–32 typed nodes');
  const byId = new Map(), references = new Map(), counts = new Map(), sorted = [], visiting = new Set(), done = new Set();
  for (const node of value.nodes) {
    if (!plain(node) || typeof node.kind !== 'string' || !boundedId(node.id) || byId.has(node.id) || !Object.hasOwn(types, node.kind)) fail('unknown or duplicate node');
    const [fixed, ...fields] = types[node.kind];
    check(node, ['id', 'kind', ...fields, ...(!fields.length ? ['fallback'] : [])]);
    if (!fields.length && Object.hasOwn(node, 'fallback') && !number(node.fallback)) fail('invalid optional fallback');
    if (node.kind === 'encounterSize' && instrument.sourceKind !== 'EncounterResponse' ||
        node.kind === 'changedCells' && instrument.sourceKind !== 'TerrainWorkCommitted' ||
        node.kind === 'actionPhase' && !['MotionCommitted', 'PickupCrossing'].includes(instrument.sourceKind)) fail('descriptor has no physical source');
    const unit = fixed || (node.kind === 'transform' ? node.to : node.unit);
    if (unit !== 'gate' && !units.has(unit) || unit === 'gate' && node.kind !== 'hysteresis') fail('unknown output units');
    const edges = [];
    if (node.kind === 'transform') {
      if (!units.has(node.from) || ![node.range, node.output].every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(number)) ||
          node.range[0] >= node.range[1]) fail('invalid transform domain');
      edges.push([node.input, node.from]);
    } else if (node.kind === 'sum') {
      if (!number(node.limit) || node.limit <= 0) fail('a bounded sum needs a positive limit');
      edges.push([node.left, unit], [node.right, unit]);
    } else if (node.kind === 'quantize') {
      if (!number(node.step) || node.step < 0.001 || node.step > 24000) fail('invalid cents quantizer');
      edges.push([node.input, 'cents']);
    } else if (node.kind === 'delay') {
      if (!number(node.initial) || !number(node.gain) || Math.abs(node.gain) > 1) fail('delay requires bounded gain and one initial value');
      edges.push([node.input, unit]);
    } else if (node.kind === 'hysteresis') {
      if (!units.has(node.unit) || !number(node.low) || !number(node.high) || node.low >= node.high) fail('invalid hysteresis thresholds');
      edges.push([node.input, node.unit]);
    }
    const descriptor = Object.fromEntries(Object.keys(node).sort().map(key => [key, node[key]]));
    if (node.kind === 'transform') { descriptor.range = [...node.range]; descriptor.output = [...node.output]; }
    byId.set(node.id, { descriptor, unit }); references.set(node.id, edges);
  }
  const edge = (name, unit) => {
    const source = byId.get(name);
    if (!source) fail('missing node reference');
    if (source.unit !== unit) fail('cannot connect ' + source.unit + ' to ' + unit + ' without a transform');
    const count = (counts.get(name) || 0) + 1; if (count > 8) fail('node fan-out exceeds eight'); counts.set(name, count);
  };
  for (const edges of references.values()) for (const [name, unit] of edges) edge(name, unit);
  if (value.pitch != null) edge(value.pitch, 'cents');
  if (value.velocity != null) edge(value.velocity, 'ratio');
  if (value.gate != null) edge(value.gate, 'gate');
  if (value.role != null && !boundedId(value.role) || value.fallbackRole != null && (!boundedId(value.fallbackRole) || !value.gate)) fail('invalid role routing');
  const visit = name => {
    if (done.has(name)) return;
    if (visiting.has(name)) fail('instantaneous cycle needs a tick delay');
    visiting.add(name);
    if (byId.get(name).descriptor.kind !== 'delay') for (const [input] of references.get(name)) visit(input);
    visiting.delete(name); done.add(name); sorted.push(byId.get(name).descriptor);
  };
  const live = new Set(), demand = name => {
    if (live.has(name)) return;
    live.add(name); for (const [input] of references.get(name)) demand(input);
  };
  for (const name of [value.pitch, value.velocity, value.gate]) if (name != null) demand(name);
  if (live.size !== byId.size || ![...live].some(name => !references.get(name).length)) fail('every plan needs connected physical input');
  for (const name of [...live].sort()) visit(name);
  const rooted = new Set(sorted.filter(node => !references.get(node.id).length).map(node => node.id));
  for (let i = 0; i < sorted.length; i++) {
    const previous = rooted.size;
    for (const row of sorted) if (references.get(row.id).some(([input]) => rooted.has(input))) rooted.add(row.id);
    if (previous === rooted.size) break;
  }
  if (rooted.size !== sorted.length) fail('feedback without a physical descriptor');
  const canonical = freeze({ version: 1, nodes: sorted, pitch: value.pitch ?? null, velocity: value.velocity ?? null,
    gate: value.gate ?? null, role: value.role ?? null, fallbackRole: value.fallbackRole ?? null });
  const indexes = new Map(sorted.map((node, index) => [node.id, index]));
  const rows = sorted.map(node => ({ ...node, input: indexes.get(node.input), left: indexes.get(node.left), right: indexes.get(node.right) }));
  plans.set(canonical, { rows, pitch: indexes.get(value.pitch), velocity: indexes.get(value.velocity), gate: indexes.get(value.gate),
    stateful: rows.some(node => ['delay', 'hysteresis'].includes(node.kind)), requiredSpacing: rows.some(node => node.kind === 'spacing' && node.fallback == null) });
  return canonical;
}

// Descriptors never generate events. A plan is evaluated only at a committed
// event already selected by the physical gate, action or encounter owner.
export function createPhysicalIntentPlans(instruments, previous = null, unchanged = new Set()) {
  const programs = new Map(), changes = [], values = new Float64Array(32);
  let batch = null, spacing = null, motion = null, work = 0, visits = 0, queries = 0, refused = 0, fallback = 0, lastReason = null, retained = 0;
  for (const instrument of instruments) {
    const plan = instrument.intentPlan;
    if (!plan) continue;
    const prior = previous?.lookup(instrument.id), keep = prior && unchanged.has(instrument.id);
    const program = keep ? prior : { definition: plan, ...plans.get(plan), states: new Map() };
    programs.set(instrument.id, program); retained += program.states.size;
    changes.push({ id: instrument.id, reason: keep ? 'compatible-state-retained' : prior ? 'source-or-plan-changed' : 'new-plan' });
  }
  if (!programs.size) return null;
  const reject = reason => { lastReason = reason; refused++; return null; };
  const distances = () => {
    if (spacing) return spacing;
    spacing = new Map(); queries++;
    const snapshot = batch.snapshot;
    if (snapshot?.generation !== batch.generation || snapshot.tick !== batch.tick || !Array.isArray(snapshot.actors) || snapshot.actors.length > 16384) return spacing;
    const actors = snapshot.actors;
    if (actors.some(actor => !actor || !number(actor.x) || !Number.isSafeInteger(actor.laneId) || !Number.isSafeInteger(actor.actorId))) return spacing;
    if (new Set(actors.map(actor => actor.actorId)).size !== actors.length) return spacing;
    const ordered = [...actors].sort((a, b) => a.laneId - b.laneId || a.x - b.x || a.actorId - b.actorId);
    for (let i = 1; i < ordered.length; i++) {
      const left = ordered[i - 1], right = ordered[i]; if (left.laneId !== right.laneId) continue;
      const distance = right.x - left.x;
      spacing.set(left.actorId, Math.min(spacing.get(left.actorId) ?? Infinity, distance)); spacing.set(right.actorId, distance);
    }
    return spacing;
  };
  const begin = next => { batch = next; spacing = motion = null; work = 0; };
  const finish = () => {
    if (!batch) return;
    const terminated = new Set();
    for (const fact of batch.facts) if (fact.kind === 'ActorTerminated') terminated.add(fact.actorId);
    spacing = motion = batch = null;
    if (terminated.size) for (const program of programs.values()) for (const actor of program.states.keys()) {
      if (terminated.has(actor)) { program.states.delete(actor); retained--; }
    }
  };
  const evaluate = (instrument, fact) => {
    const program = programs.get(instrument.id);
    if (!program) return fact;
    if (!Number.isSafeInteger(fact.actorId) || fact.actorId < 0 || !fact.eventId) return reject('physical-root-unavailable');
    work += program.rows.length;
    if (work > 65536) return reject('node-work-capacity');
    visits += program.rows.length;
    let state = program.states.get(fact.actorId);
    if (program.stateful && !state && retained >= 4096) return reject('actor-state-capacity');
    const initial = state?.tick === batch.tick ? state.previous : state?.tick === batch.tick - 1 ? state.next : null;
    const used = [];
    for (let i = 0; i < program.rows.length; i++) {
      const node = program.rows[i]; let result;
      switch (node.kind) {
      case 'spacing': result = distances().get(fact.actorId); break;
      case 'actionPhase':
        if (!motion) motion = new Map(batch.facts.filter(row => row.kind === 'MotionCommitted').map(row => [row.eventId, row.actionPhase]));
        result = motion.get(fact.eventId); break;
      case 'encounterSize': result = fact.responseDescriptor?.sourceCount; break;
      case 'changedCells': result = fact.physicalPayload?.changedSolidCells; break;
      case 'transform': {
        const ratio = Math.min(1, Math.max(0, (values[node.input] - node.range[0]) / (node.range[1] - node.range[0])));
        result = node.output[0] + ratio * (node.output[1] - node.output[0]); break;
      }
      case 'quantize': result = Math.round(values[node.input] / node.step) * node.step; break;
      case 'sum': result = Math.max(-node.limit, Math.min(node.limit, values[node.left] + values[node.right])); break;
      case 'delay': result = initial?.[i] ?? node.initial; break;
      case 'hysteresis': result = Number(values[node.input] >= (state?.next[i] ? node.low : node.high)); break;
      }
      if (!number(result)) {
        if (node.fallback == null) return reject('missing-' + node.kind);
        used.push(node.id); fallback++; result = node.fallback;
      }
      values[i] = result;
    }
    if (program.stateful) {
      if (!state) { state = { tick: -1, previous: null, next: null }; program.states.set(fact.actorId, state); retained++; }
      const next = [];
      for (let i = 0; i < program.rows.length; i++) {
        const node = program.rows[i]; next.push(node.kind === 'delay' ? values[node.input] * node.gain : node.kind === 'hysteresis' ? values[i] : 0);
      }
      state.tick = batch.tick; state.previous = initial ?? null; state.next = next;
    }
    const gate = program.gate == null || !!values[program.gate], definition = program.definition;
    if (!gate && !definition.fallbackRole) return reject('closed-gate');
    const pitchCents = program.pitch == null ? null : values[program.pitch], velocity01 = program.velocity == null ? null : values[program.velocity];
    if (pitchCents != null && Math.abs(pitchCents) > 24000 || velocity01 != null && (velocity01 < 0 || velocity01 > 1)) return reject('target-out-of-range');
    return { ...fact, ...(pitchCents == null ? {} : { plannedPitch: pitchCents }), ...(velocity01 == null ? {} : { velocity01 }),
      plannedRole: gate ? definition.role || instrument.role : definition.fallbackRole, plannedFallbacks: Object.freeze(used) };
  };
  const snapshot = () => freeze({ version: 1, programs: [...programs].map(([id, program]) => ({
    id, definition: program.definition, states: [...program.states].map(([actorId, state]) => ({ actorId, tick: state.tick, previous: state.previous, next: state.next }))
  })) });
  const restore = (source, through) => {
    if (source?.version !== 1 || !Array.isArray(source.programs) || source.programs.length !== programs.size) fail('missing continuation');
    let index = 0;
    for (const [id, program] of programs) {
      const row = source.programs[index++];
      if (row?.id !== id || canonicalDataText(row.definition, { maxBytes: 32768, maxNodes: 2048 }).text !== canonicalDataText(program.definition).text || !Array.isArray(row.states) || !program.stateful && row.states.length) fail('incompatible plan state');
      for (const state of row.states) {
        const valid = values => Array.isArray(values) && values.length === program.rows.length && values.every((v, i) =>
          program.rows[i].kind === 'delay' ? number(v) : program.rows[i].kind === 'hysteresis' ? v === 0 || v === 1 : v === 0);
        if (++retained > 4096 || !Number.isSafeInteger(state.actorId) || state.actorId < 0 || program.states.has(state.actorId) ||
            !Number.isSafeInteger(state.tick) || state.tick < 0 || state.tick > through || !valid(state.next) || state.previous !== null && !valid(state.previous)) fail('invalid actor memory');
        program.states.set(state.actorId, { tick: state.tick, previous: state.previous?.slice() ?? null, next: state.next.slice() });
      }
    }
  };
  return { begin, finish, evaluate, snapshot, restore, lookup: id => programs.get(id),
    missing: (instrument, actorId) => programs.get(instrument.id)?.requiredSpacing && !distances().has(actorId),
    reset() { for (const row of programs.values()) row.states.clear(); retained = 0; spacing = motion = batch = null; },
    diagnostics: () => ({ visits, queries, refused, fallback, lastReason, retained, changes: changes.map(row => ({ ...row })) }) };
}
