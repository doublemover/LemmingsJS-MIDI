import { borrowCausalPage, borrowCausalTake, retireCausalRead } from './CausalReadLeases.js';

const PAGE = 48;
const short = value => typeof value === 'string' ? value.slice(0, 128) : '';
const changeKinds = new Set(['CommandApplied', 'CommandRejected', 'CommandWaiting']);
const scalar = value => ['string', 'number', 'boolean'].includes(typeof value);
const describe = object => Object.entries(object || {}).filter(([, value]) => scalar(value)).slice(0, 6)
  .map(([key, value]) => short(key) + ' ' + String(value).slice(0, 80)).join(', ');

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
      const rows = [], more = (sequence, offset = 0) => Object.freeze({ takeId, revision, sequence, offset });
      const result = next => Object.freeze({ takeId, takeName, revision, state, durableSequence, next, rows: Object.freeze(rows),
        parent: prefix ? Object.freeze({ takeId: prefix.takeId, revision: prefix.revision, throughSequence: prefix.throughSequence }) : null });
      for (const record of page.value.records) {
        signal?.throwIfAborted();
        const { sequence: number, tick, generation } = record;
        const add = (index, scope, detail, throughSequence) => rows.push(Object.freeze({ id: number + '/' + index, sequence: number, tick,
          generation, inherited: number <= (prefix?.throughSequence ?? 0), scope, detail, throughSequence }));
        if (record.kind === 'physical-batch') {
          const facts = record.payload.facts;
          for (let i = number === sequence ? offset : 0; i < facts.length; i++) {
            const fact = facts[i]; if (!changeKinds.has(fact.kind)) continue;
            if (rows.length >= PAGE) return result(more(number, i));
            const scope = fact.kind === 'CommandApplied' ? 'Applied' : fact.kind === 'CommandWaiting' ? 'Waiting' : 'Rejected';
            const terrain = fact.terrain;
            add(i, scope, [short(fact.commandId), short(fact.requestedCommand?.kind), short(fact.reason), describe(fact.target),
              terrain && describe(terrain)].filter(Boolean).join(' · '), number + 1 <= durableSequence ? number + 1 : null);
          }
        } else {
          const entry = change(record); if (!entry) continue;
          if (rows.length >= PAGE) return result(more(number));
          add(0, ...entry, number);
        }
      }
      return result(page.value.nextSequence == null ? null : more(page.value.nextSequence));
    } finally { retireCausalRead(page); }
  } finally { retireCausalRead(source); }
}
