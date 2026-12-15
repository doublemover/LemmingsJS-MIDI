import { planCausalReinterpretation } from './CausalTake.js';
import { inspectCausalRuntimeExecution } from './CausalRuntimeIdentity.js';
import { queryCausalCoverage } from './CausalCoverage.js';
import { borrowCausalPage, borrowCausalTake, retireCausalRead } from './CausalReadLeases.js';

const PAGE = 48;
const short = value => typeof value === 'string' ? value.slice(0, 128) : '';
const changeKinds = new Set(['CommandApplied', 'CommandRejected', 'CommandWaiting']);
const scalar = value => ['string', 'number', 'boolean'].includes(typeof value);
const describe = object => Object.entries(object || {}).filter(([, value]) => scalar(value)).slice(0, 6)
  .map(([key, value]) => short(key) + ' ' + String(value).slice(0, 80)).join(', ');

// Keep bounded scalar summaries with the cursor, never the journal pages or
// their snapshots. A detached cursor cannot imply an observed prior state.
const cursorState = new WeakMap();
const mappingSummary = mapping => mapping && Number.isSafeInteger(mapping.revision)
  ? 'revision ' + mapping.revision + ' · ' + (mapping.instruments?.length || 0) + ' instruments' : null;
const laneSummary = lane => {
  if (!lane) return null;
  const mix = describe(lane.mix), controls = describe(lane.controls?.macros);
  return [mix, controls].filter(Boolean).join(' · ').slice(0, 192) || 'no scalar controls';
};
function historyBaseline(manifest, cursor) {
  const prior = cursor && cursorState.get(cursor);
  if (prior) return { lanes: new Map(prior.lanes), mapping: prior.mapping };
  const lanes = new Map();
  if (!cursor && !manifest.prefix) {
    for (const lane of (manifest.boundaryState?.['instrument-performance']?.lanes || []).slice(0, 1024)) lanes.set(lane.id, laneSummary(lane));
  }
  return { lanes, mapping: !cursor && !manifest.prefix ? mappingSummary(manifest.mapping) : null };
}
function describeChange(p, prior) {
  const rows = [];
  const mapping = p.kind === 'instrument-performance' ? p.mapping : p;
  if (mapping) {
    const after = mappingSummary(mapping);
    if (after) rows.push('Mapping ' + (prior.mapping || 'previous revision unavailable') + ' → ' + after);
    prior.mapping = after;
  }
  if (p.kind === 'instrument-performance') {
    const change = p.change || {};
    for (const id of change.removed || []) {
      if (rows.length < 4) rows.push(short(id) + ' · ' + (prior.lanes.get(id) || 'previous value unavailable') + ' → removed');
      prior.lanes.delete(id);
    }
    for (const lane of change.upserts || []) {
      const before = prior.lanes.get(lane.id), after = laneSummary(lane);
      if (rows.length < 4 && before !== after) rows.push(short(lane.id) + ' · ' + (before || 'previous value unavailable') + ' → ' + after);
      if (prior.lanes.size < 1024 || prior.lanes.has(lane.id)) prior.lanes.set(lane.id, after);
    }
  }
  return rows.join(' · ').slice(0, 1024);
}
function commandDiff(fact) {
  if (fact.kind === 'CommandRejected') return 'Requested → rejected · no change applied';
  if (fact.kind === 'CommandWaiting') return 'Requested → waiting · not yet applied';
  const edit = fact.terrain?.edit;
  if (Number.isSafeInteger(edit?.revisionBefore) && Number.isSafeInteger(edit.revisionAfter))
    return 'Terrain revision ' + edit.revisionBefore + ' → ' + edit.revisionAfter;
  return 'Requested → applied' + (Number.isSafeInteger(fact.appliedTick) ? ' at tick ' + fact.appliedTick : '');
}
function change(record) {
  const p = record.payload || {};
  switch (record.kind) {
  case 'marker':
    return p.type === 'coverage-gap' ? ['Gap', short(p.gap?.reason)] : ['Marker', short(p.label) || 'Untitled'];
  case 'intervention': {
    const { command, outcome } = p;
    return ['Request · ' + short(command?.kind), [short(command?.id), short(outcome?.status), short(outcome?.reason),
      describe(command?.target), describe(command?.parameters)].filter(Boolean).join(' · ')];
  }
  case 'mapping': return ['Mapping', 'Revision ' + p.revision + ' · ' + (p.instruments?.length || 0) + ' instruments'];
  case 'input-observation': {
    if (p.kind === 'intervention-cancel') return ['Canceled', short(p.commandId), 'Pending request → canceled'];
    if (p.kind !== 'instrument-performance') return ['External observation', short(p.kind) || describe(p)];
    const lanes = p.change?.upserts || [], removed = p.change?.removed || [];
    return ['Sound and mix', [lanes.length + ' updated', removed.length + ' removed',
      ...lanes.slice(0, 3).map(lane => short(lane.id) + ' · ' + describe(lane.mix)),
      p.mapping ? 'Mapping revision ' + p.mapping.revision : ''].filter(Boolean).join(' · ')];
  }
  default: return null;
  }
}

// Keep cursors in the tape's sequence space, including when a dense batch spans several pages.
// A committed batch is never a valid seek target without its musical companion.
export async function readCausalHistoryPage({ journal, takeId, cursor = null, signal }) {
  const sequence = cursor?.sequence ?? 1, offset = cursor?.offset ?? 0;
  if (!Number.isSafeInteger(sequence) || sequence < 1 || !Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid history cursor.');
  const source = await borrowCausalTake(journal, takeId, { signal });
  try {
    const { takeName, revision, prefix, state, durableSequence } = source.value;
    if (cursor && (cursor.takeId !== takeId || cursor.revision !== revision)) throw new Error('History changed. Open the first page again.');
    const page = await borrowCausalPage(journal, { takeId, takeRevision: revision, signal, firstSequence: sequence, limit: 128,
      kinds: ['intervention', 'physical-batch', 'input-observation', 'marker', 'mapping'] });
    try {
      const rows = [], prior = historyBaseline(source.value, cursor);
      const more = (sequence, offset = 0) => {
        const next = Object.freeze({ takeId, revision, sequence, offset });
        cursorState.set(next, prior); return next;
      };
      const result = next => Object.freeze({ takeId, takeName, revision, state, durableSequence, next, rows: Object.freeze(rows),
        parent: prefix ? Object.freeze({ takeId: prefix.takeId, revision: prefix.revision, throughSequence: prefix.throughSequence }) : null });
      for (const record of page.value.records) {
        signal?.throwIfAborted();
        const { sequence: number, tick, generation } = record;
        const add = (index, scope, detail, throughSequence, difference = '') => rows.push(Object.freeze({ id: number + '/' + index, sequence: number, tick,
          generation, inherited: number <= (prefix?.throughSequence ?? 0), scope, detail, throughSequence, difference }));
        if (record.kind === 'physical-batch') {
          const facts = record.payload.facts;
          for (let i = number === sequence ? offset : 0; i < facts.length; i++) {
            const fact = facts[i]; if (!changeKinds.has(fact.kind)) continue;
            if (rows.length >= PAGE) return result(more(number, i));
            const scope = fact.kind === 'CommandApplied' ? 'Applied' : fact.kind === 'CommandWaiting' ? 'Waiting' : 'Rejected';
            const terrain = fact.terrain;
            add(i, scope, [short(fact.commandId), short(fact.requestedCommand?.kind), short(fact.reason), describe(fact.target),
              terrain && describe(terrain)].filter(Boolean).join(' · '), number + 1 <= durableSequence ? number + 1 : null, commandDiff(fact));
          }
        } else {
          const entry = change(record); if (!entry) continue;
          if (rows.length >= PAGE) return result(more(number));
          const diff = record.kind === 'mapping' || record.kind === 'input-observation' && record.payload.kind === 'instrument-performance'
            ? describeChange(record.payload, prior) : entry[2] || '';
          add(0, entry[0], entry[1], number, diff);
        }
      }
      return result(page.value.nextSequence == null ? null : more(page.value.nextSequence));
    } finally { retireCausalRead(page); }
  } finally { retireCausalRead(source); }
}

export function describeHistoryOperations(manifest, graph) {
  const range = manifest.coverage?.sourceRange, execution = inspectCausalRuntimeExecution(manifest.sourceVersions);
  const inventory = boundary => {
    if (!Array.isArray(boundary?.voices)) return null;
    const references = boundary.voices.slice(0, 4).map(voice => {
      const id = short(voice?.voiceId) || 'unidentified voice';
      const cause = short(voice?.rootedSourceEventIds?.[0]) || short(voice?.sourceEventIds?.[0]) || short(voice?.rootVoiceId);
      return id + (cause ? ' · original cause ' + cause : ' · onset ancestry unavailable');
    });
    return Object.freeze({ voices: boundary.voices.length, references: Object.freeze(references) });
  };
  const opening = inventory(manifest.boundaryState), closing = inventory(manifest.stopBoundaryState);
  let sound = 'unknown', interpretation = 'unknown', requirements = [], missing = 0;
  if (range && Number.isSafeInteger(range.firstTick) && Number.isSafeInteger(range.lastTick) && range.firstTick <= range.lastTick) {
    const coverage = queryCausalCoverage({ coverage: manifest.coverage, range, kind: 'musical-intents' });
    sound = coverage.status === 'known-covered' ? 'direct' : coverage.status === 'known-missing' ? 'unavailable' : 'unknown';
    try {
      const plan = planCausalReinterpretation({ manifest, graph, range });
      const gaps = plan.requirements.filter(row => !row.status.startsWith('supported-'));
      missing = gaps.length;
      interpretation = plan.supported ? 'direct' : gaps.some(row => row.status === 'unavailable') ? 'unavailable' : 'unknown';
      requirements = (gaps.length ? gaps : plan.requirements).slice(0, 6).map(row => short(row.kind) + (row.reason ? ' · ' + short(row.reason) : ''));
    } catch { requirements = ['Mapping or capture profile cannot be verified']; }
  }
  return Object.freeze({ sound, interpretation, requirements: Object.freeze(requirements), missing, opening, closing, mappingRevision: graph.revision,
    build: short(execution.required?.buildId) || 'unbound', execution: execution.status, checkpoint: !!manifest.initialCheckpoint });
}
