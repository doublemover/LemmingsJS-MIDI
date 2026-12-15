import { validateCausalInstrumentGraph, createCausalMusicEngine } from './CausalMusicEngine.js';
import { createPhysicalFeedbackState, evaluatePhysicalFeedback } from './physical/PhysicalFeedback.js';
import { borrowCausalPage, borrowCausalTake, retireCausalRead } from './CausalReadLeases.js';
import { createOwnedResourceReservation } from '../../resources/OwnedResourceReservation.js';
import { identity } from './physical/PhysicalSchema.js';

const templates = {
  steps: ['MotionCommitted', 'MotionCommitted'],
  excavation: ['TerrainWorkCommitted', 'EncounterBegan'],
  crossing: ['PickupCrossing', 'PickupCrossing'],
  landing: ['FlightArcStarted', 'FlightArcEnded']
};
const replace = (rows, value) => [...(rows || []).filter(row => row.id !== value.id), value];
const revision = (rows, id) => (rows?.find(row => row.id === id)?.revision ?? 0) + 1;
const positive = (value, max) => Number.isSafeInteger(value) && value > 0 && value <= max;

export function stagePhysicalRule(graph, { id, template, count, ticks, radius, gate, action, fuel, cooldown, cents }) {
  if (!identity(id) || id.length > 64 || !Object.hasOwn(templates, template)) throw new Error('Use a unique rule name of up to 64 letters, digits or ID punctuation.');
  if (!positive(count, 8) || !positive(ticks, 4096)) throw new Error('Choose 1–8 events and a 1–4096 tick window.');
  if (!['accent', 'harmony', 'builder'].includes(action) || !Number.isFinite(cents) || Math.abs(cents) > 22800) throw new Error('Choose a supported action and pitch within ±22800 cents.');
  const current = validateCausalInstrumentGraph(graph), [first, second] = templates[template];
  const encounterId = id + '.meeting', responseId = id + '.response', ruleId = id + '.builder';
  if (current.instruments.some(row => row.id === responseId && row.motifId !== id) ||
      current.feedback?.conductors.some(row => row.id === ruleId && row.source.motifId !== id))
    throw new Error('This rule name already belongs to an unrelated control.');
  const predicate = kind => ({ kind, ...(kind === 'PickupCrossing' ? { pickupId: gate } : {}),
    ...(kind === 'EncounterBegan' ? { encounterId } : {}) });
  const motif = { id, revision: revision(current.motifs, id), roles: [{ id: 'source' }], mode: 'sequence',
    clauses: [{ role: 'source', predicate: predicate(first), kind: count === 1 ? 'event' : 'repeat', count, withinTicks: ticks },
      { role: 'source', predicate: predicate(second), withinTicks: ticks }],
    expiryTicks: ticks, overlapPolicy: 'first', maximumPartials: 16,
    completionMapping: { kind: action === 'harmony' ? 'harmony' : 'accent', intervals: action === 'harmony' ? [0, 700] : [0], gateTicks: 4 } };
  const next = { ...current, motifs: replace(current.motifs, motif), instruments: current.instruments.filter(row => row.id !== responseId) };
  if (template === 'excavation') {
    if (!positive(radius, 64)) throw new Error('Choose an encounter radius of 1–64 world pixels.');
    if (current.encounters?.some(row => row.id === encounterId) && !current.motifs?.some(row => row.id === id && row.clauses.some(clause => clause.predicate.encounterId === encounterId)))
      throw new Error('An unrelated encounter uses this name.');
    next.encounters = replace(current.encounters, { id: encounterId, revision: revision(current.encounters, encounterId),
      kind: 'proximity', distanceMetric: 'lane-x', enterRadius: radius, exitRadius: radius + 2,
      region: { x1: 0, x2: 1000000, y1: 0, y2: 1000000 }, densePolicy: 'censor' });
  }
  if (current.feedback || action === 'builder') next.feedback = { ...(current.feedback || { version: 1, layers: [] }),
    conductors: (current.feedback?.conductors || []).filter(row => row.id !== ruleId) };
  if (action === 'builder') {
    if (!positive(fuel, 256) || !positive(cooldown, 36000)) throw new Error('Choose 1–256 proposals and a 1–36000 tick cooldown.');
    next.feedback.conductors.push({ id: ruleId, revision: revision(current.feedback?.conductors, ruleId),
      source: { kind: 'MotifCompleted', motifId: id }, target: { version: 1, kind: 'motif-role', role: 'source' },
      command: { kind: 'assign-worker', parameters: { workerKind: 'builders' } }, fuel, refractoryTicks: cooldown });
  } else next.instruments.push({ id: responseId, sourceKind: 'MotifResponse', motifId: id, pitchCents: cents, velocity01: .65, role: 'answer', route: 'local' });
  return validateCausalInstrumentGraph(next);
}

export async function replayPhysicalRule({ graph, id, journal, takeId, signal, resourceBudget, isCurrent = () => true }) {
  const check = () => { signal.throwIfAborted(); if (!isCurrent()) throw new Error('The take, draft or document changed.'); };
  check();
  if (!takeId || !journal) throw new Error('Select a complete recorded take first.');
  const rule = graph.motifs?.find(row => row.id === id);
  if (!rule) throw new Error('Stage the named rule before testing it.');
  const budget = createOwnedResourceReservation({ budget: resourceBudget, owner: 'physical-rule-review', kind: 'bounded-dry-branch', category: 'candidate', bytes: 8 * 1048576 });
  let engine, source, feedback, firstSequence = 1, previous = null, count = 0, matches = 0, proposals = 0, attacks = 0, clipped = false;
  const examples = [];
  try {
    source = await borrowCausalTake(journal, takeId, { signal }); check();
    const manifest = source.value;
    if (!manifest.complete || manifest.state !== 'finalized' || manifest.effectiveStatus === 'partial') throw new Error('Replay needs a complete verified take.');
    const testGraph = validateCausalInstrumentGraph({ ...graph, instruments: graph.instruments.filter(row => row.motifId === id),
      feedback: { version: 1, conductors: (graph.feedback?.conductors || []).filter(row => row.source.motifId === id && row.command.kind === 'assign-worker'), layers: [] } });
    engine = createCausalMusicEngine({ getGraph: () => testGraph, resourceBudget, traceLimit: 0 });
    do {
      const page = await borrowCausalPage(journal, { takeId, takeRevision: manifest.revision, firstSequence, kinds: ['physical-batch'], limit: 16, signal });
      try {
        check();
        for (const { payload } of page.value.records) {
          if (!payload.snapshot?.actors || payload.completeness?.status !== 'complete' || previous &&
              (payload.worldId !== previous.worldId || payload.generation !== previous.generation || payload.tick !== previous.tick + 1))
            throw new Error('Missing or discontinuous physical observations. No rule verdict is available.');
          const output = engine.processBatch(payload), analysis = engine.physicalAnalysis();
          if (analysis?.batchId !== payload.batchId || analysis.completeness.status !== 'complete')
            throw new Error('Rule coverage is incomplete or capped. No successful evaluation is claimed.');
          feedback ||= createPhysicalFeedbackState('review', payload.generation, Math.max(0, payload.tick - 1));
          const dry = evaluatePhysicalFeedback({}, testGraph, payload, analysis, feedback);
          feedback = dry.state; proposals += dry.commands.length;
          attacks += output.filter(item => item.kind === 'begin' && item.mappingId === id + '.response').length;
          for (const fact of analysis.facts) if (fact.kind === 'MotifCompleted' && fact.motifId === id) {
            matches++;
            if (examples.length < 8) examples.push({ tick: fact.recognitionTick, causeIds: fact.sourceEventIds, roles: fact.roleBindings,
              completionId: fact.observationId, proposals: dry.commands.filter(row => row.causality.sourceOccurrenceId === fact.observationId).map(row => ({ id: row.id, tick: row.applyAtTick })) });
          }
          previous = { worldId: payload.worldId, generation: payload.generation, tick: payload.tick };
          if (++count === 512) { clipped = page.value.records.at(-1)?.payload !== payload; break; }
        }
        const next = page.value.nextSequence;
        if (next != null && (!Number.isSafeInteger(next) || next <= firstSequence)) throw new Error('The take reader did not advance.');
        firstSequence = next;
      } finally { retireCausalRead(page); }
      if (firstSequence != null && count < 512) { await new Promise(resolve => setTimeout(resolve, 0)); check(); }
    } while (firstSequence != null && count < 512);
    if (!count) throw new Error('The selected take has no committed physical frames.');
    check();
    const diagnostics = engine.diagnostics().motifs;
    return { evaluation: 'Recorded observations with fresh rule state', takeId, takeRevision: manifest.revision, ruleId: id, ruleRevision: rule.revision,
      ticks: count, limitedToPrefix: clipped || firstSequence != null, matches, semanticBegins: attacks, proposedOnly: proposals, commandsSent: 0, audio: false, hardware: false,
      examples, progress: diagnostics.trace.filter(row => row.motifId === id).slice(-8), feedback: feedback.trace.slice(-8) };
  } finally {
    try { engine?.dispose(); } finally { try { retireCausalRead(source); } finally { budget.release(); } }
  }
}

export function createPhysicalRuleEditor({ document, editor, read, current, onStatus, getInspection, getTake, resourceBudget }) {
  const node = (tag, text = '') => { const element = document.createElement(tag); element.textContent = text; return element; };
  const section = node('section'), controls = node('div'), summary = node('p'), list = node('ol'), result = node('pre'), status = node('output');
  section.className = 'studio-rule-editor'; section.setAttribute('aria-label', 'Physical rules');
  status.setAttribute('role', 'status'); result.tabIndex = 0; result.setAttribute('aria-label', 'Rule evidence');
  const field = (label, defaultValue, choices = null) => {
    const control = node(choices ? 'select' : 'input'), wrap = node('label', label);
    control.setAttribute('aria-label', label);
    if (choices) for (const [key, title] of Object.entries(choices)) {
      const option = node('option', title); option.value = key; control.append(option);
    } else if (typeof defaultValue === 'number') { control.type = 'number'; control.step = '1'; }
    control.value = String(defaultValue); wrap.append(control); controls.append(wrap); return control;
  };
  const name = field('Rule ID', 'phrase'), template = field('Source sequence', 'steps', { steps: 'Motion → motion', excavation: 'Terrain work → encounter', crossing: 'Pickup → pickup', landing: 'Flight → landing' });
  const count = field('First event count', 3), ticks = field('Window in ticks', 120), gate = field('Pickup ID', 'entry0'), radius = field('Meeting radius in pixels', 4);
  const action = field('When matched', 'accent', { accent: 'Play an accent', harmony: 'Play a fifth', builder: 'Suggest builder next tick' });
  const cents = field('Response pitch in cents', 6000), fuel = field('Proposal limit', 4), cooldown = field('Cooldown in ticks', 24);
  let pending = null, disposed = false;
  const reset = () => {
    pending?.abort(); pending = null; result.textContent = ''; status.textContent = '';
    gate.disabled = template.value !== 'crossing'; radius.disabled = template.value !== 'excavation';
    cents.disabled = action.value === 'builder'; fuel.disabled = cooldown.disabled = !cents.disabled;
    const [first, second] = templates[template.value];
    summary.textContent = count.value + ' × ' + first + ' → ' + second + ' on the same actor within ' + ticks.value + ' ticks. ' +
      (cents.disabled ? 'Suggest a builder at the next tick, up to ' + fuel.value + ' times, with ' + cooldown.value + ' ticks between proposals.' :
        (action.value === 'accent' ? 'Accent' : 'Fifth') + ' at ' + cents.value + ' cents.') + ' First match owns the window. Testing never arms feedback.';
  };
  const showList = graph => {
    list.textContent = '';
    for (const item of graph.motifs || []) list.append(node('li', item.id + ' · revision ' + item.revision + ' · ' +
      item.clauses.map(clause => clause.count + ' × ' + clause.predicate.kind).join(' → ') + ' · ' + item.expiryTicks + ' ticks · overlap ' + item.overlapPolicy));
  };
  const write = graph => {
    const text = JSON.stringify(graph, null, 2);
    if (text.length > editor.maxLength) throw new Error('The draft exceeds the physical scene editor capacity.');
    editor.value = text; showList(graph); reset(); status.textContent = 'Staged in the current scene draft. Save scene revision to publish.';
  };
  const values = () => ({ id: name.value.trim(), template: template.value, count: Number(count.value), ticks: Number(ticks.value), gate: gate.value.trim(),
    radius: Number(radius.value), action: action.value, fuel: Number(fuel.value), cooldown: Number(cooldown.value), cents: cents.value.trim() ? Number(cents.value) : NaN });
  const buttons = node('div');
  const button = (label, fn) => {
    const control = node('button', label); control.type = 'button';
    control.addEventListener('click', async () => {
      if (disposed) return;
      if (!current()) { status.textContent = 'The source changed. Reopen the scene to continue.'; return; }
      const request = new AbortController(); pending?.abort(); pending = request;
      try { await fn(request); }
      catch (error) { if (!disposed && !request.signal.aborted && pending === request) { status.textContent = error.message; onStatus(error.message); } }
      finally { if (pending === request) pending = null; }
    });
    buttons.append(control);
  };
  button('Stage rule', () => write(stagePhysicalRule(read(), values())));
  button('Remove named rule', () => {
    const graph = read(), id = name.value.trim();
    if (!graph.motifs?.some(row => row.id === id)) throw new Error('Choose an existing motif ID.');
    const next = { ...graph, motifs: graph.motifs.filter(row => row.id !== id),
      instruments: graph.instruments.filter(row => row.id !== id + '.response' || row.motifId !== id) };
    if (graph.feedback) next.feedback = { ...graph.feedback, conductors: graph.feedback.conductors.filter(row => row.id !== id + '.builder' || row.source.motifId !== id) };
    write(validateCausalInstrumentGraph(next));
  });
  button('Test on selected take', async request => {
    const source = getTake?.(), staged = editor.value, graph = read(), id = name.value.trim();
    const owned = () => current() && !disposed && request === pending && editor.value === staged && getTake?.()?.takeId === source?.takeId;
    result.textContent = ''; status.textContent = 'Reading up to 512 completed ticks…';
    const review = source?.trackTakeRead ? source.trackTakeRead(replayPhysicalRule) : replayPhysicalRule;
    const receipt = await review({ ...source, graph, id, resourceBudget, signal: request.signal, isCurrent: owned });
    if (!owned()) return;
    status.textContent = 'Replay · ' + receipt.ticks + ' ticks · ' + receipt.matches + ' matches · ' + receipt.proposedOnly +
      ' proposed actions · no commands or sound sent.' + (receipt.limitedToPrefix ? ' Bounded prefix only.' : '');
    result.textContent = JSON.stringify(receipt, null, 2);
  });
  button('Cancel rule test', () => { result.textContent = ''; status.textContent = 'Replay canceled. Draft preserved.'; });
  button('Inspect live rule evidence', () => {
    const data = getInspection(), id = name.value.trim();
    const matching = data.motifs?.trace.filter(row => row.motifId === id).slice(-16) || [];
    result.textContent = JSON.stringify({ graphRevision: data.graphRevision, matches: matching,
      feedbackMode: data.feedback?.mode, decisions: data.feedback?.state?.trace?.slice(-16) || [] }, null, 2);
    status.textContent = 'Live observations only. Recognition, command admission and output have separate receipts.';
  });
  for (const control of [name, template, count, ticks, gate, radius, action, cents, fuel, cooldown]) control.addEventListener('input', reset);
  editor.addEventListener('input', () => { reset(); list.textContent = ''; });
  section.append(node('h3', 'Physical rules'), controls, summary, buttons, list, status, result); showList(read()); reset();
  return { element: section, invalidate: reset, dispose() { disposed = true; pending?.abort(); } };
}
