import { expect } from 'chai';
import { PHYSICAL_CAPTURE_PROFILE } from '../js/app/procgen/workstation/CausalTake.js';
import { describeHistoryOperations, readCausalHistoryPage } from '../js/app/procgen/workstation/CausalHistoryPage.js';

describe('Recorded command history', () => {
  function fixture(records) {
    const releases = [];
    const lease = (value, name) => ({ value, release() { releases.push(name); return true; } });
    const manifest = { takeName: 'Fork', revision: 4, prefix: { takeId: 'source', revision: 3, throughSequence: 1 }, state: 'partial', durableSequence: 10 };
    const journal = {
      openTakeOwned: async () => lease(manifest, 'source'),
      queryOwned: async options => {
        expect(options).to.include({ takeRevision: 4, limit: 128 });
        return lease({ records: records.filter(r => r.sequence >= options.firstSequence) }, 'page');
      }
    };
    return { read: (cursor, signal) => readCausalHistoryPage({ journal, takeId: 'fork', cursor, signal }), releases, manifest };
  }
  it('separates request admission, actual rejection, performance edits and named markers without retaining payloads', async () => {
    const { read, releases } = fixture([
      { sequence: 1, kind: 'intervention', payload: { command: { id: 'dig', kind: 'skill' }, outcome: { status: 'queued' } } },
      { sequence: 2, tick: 30, kind: 'physical-batch', payload: { facts: [{ kind: 'CommandRejected', commandId: 'dig', reason: 'missed-target' }] } },
      { sequence: 4, kind: 'input-observation', payload: { kind: 'instrument-performance', change: { upserts: [{ id: 'a', mix: { gain: 1 } }] } } },
      { sequence: 5, kind: 'marker', payload: { label: 'One' } }, { sequence: 6, kind: 'marker', payload: { label: 'One' } }
    ]);
    const page = await read();
    expect(page.rows.map(r => r.scope)).to.eql(['Request · skill', 'Rejected', 'Sound and mix', 'Marker', 'Marker']);
    expect(page.rows[0].inherited).to.equal(true); expect(page.rows[0].detail).to.contain('queued');
    expect(page.rows[1]).to.include({ inherited: false, tick: 30, throughSequence: 3 }); expect(page.rows[1].detail).to.include('missed-target');
    expect(page.rows[2].detail).to.include('gain 1'); expect(page.rows[3].id).not.to.equal(page.rows[4].id);
    expect(page.rows.every(r => !r.payload && Object.isFrozen(r))).to.equal(true);
    expect(releases).to.eql(['page', 'source']);
  });
  it('separates coverage for sound and physical interpretation and does not infer missing onset ancestry', () => {
    const graph = { version: 1, revision: 7, instruments: [{ id: 'brick', sourceKind: 'TerrainWorkCommitted', pitchCents: 6000, velocity01: 1, role: 'builder', route: 'local' }] };
    const manifest = { schema: 'lemmings-causal-take', version: 1, takeId: 'a', revision: 1, captureProfile: PHYSICAL_CAPTURE_PROFILE,
      sourceVersions: {}, boundaryState: { voices: [{ voiceId: 'held' }, { voiceId: 'known', rootedSourceEventIds: ['gate'] }] },
      coverage: { status: 'partial', sourceRange: { firstTick: 4, lastTick: 8 }, available: PHYSICAL_CAPTURE_PROFILE,
        gaps: [{ firstTick: 6, lastTick: 6, kind: 'TerrainWorkCommitted', reason: 'omitted' }] } };
    const plan = describeHistoryOperations(manifest, graph);
    expect(plan).to.include({ sound: 'direct', interpretation: 'unavailable', closing: null, checkpoint: false });
    expect(plan.opening.references).to.eql(['held · onset ancestry unavailable','known · original cause gate']);
    expect(plan.requirements.join()).to.include('TerrainWorkCommitted');
    expect(describeHistoryOperations({ ...manifest, coverage: {} },graph)).to.include({ sound: 'unknown', interpretation: 'unknown' });
  });

  it('carries bounded prior values across pages and does not advance a shared cursor twice', async () => {
    const mix = gain => ({ kind: 'instrument-performance', change: { upserts: [{ id: 'drums', mix: { gain } }] } });
    const rows = Array.from({ length: 47 }, (_, index) => ({ sequence: index + 1, kind: 'marker', payload: { label: 'Cut' } }));
    const { manifest, read } = fixture([...rows,
      { sequence: 48, kind: 'input-observation', payload: mix(.75) },
      { sequence: 49, kind: 'input-observation', payload: mix(.25) },
      { sequence: 50, kind: 'mapping', payload: { revision: 4, instruments: [{}] } },
      { sequence: 51, kind: 'input-observation', payload: { kind: 'intervention-cancel', commandId: 'cancel-me' } },
      { sequence: 52, kind: 'physical-batch', payload: { facts: [{ kind: 'CommandApplied', commandId: 'draw', terrain: { edit: { revisionBefore: 8, revisionAfter: 12 } } }] } }
    ]);
    Object.assign(manifest, { durableSequence: 53, prefix: null, mapping: { revision: 3, instruments: [] },
      boundaryState: { 'instrument-performance': { lanes: [{ id: 'drums', mix: { gain: 1 } }] } } });
    const first = await read(), second = await read(first.next);
    expect(first.rows.at(-1).difference).to.include('gain 1 → gain 0.75');
    expect(second.rows[0].difference).to.include('gain 0.75 → gain 0.25');
    expect(second.rows[1].difference).to.include('revision 3 · 0 instruments → revision 4 · 1 instruments');
    expect(second.rows[2]).to.include({ scope: 'Canceled', detail: 'cancel-me' });
    expect(second.rows[3].difference).to.equal('Terrain revision 8 → 12');
    expect(await read(first.next)).to.deep.equal(second);
    expect((await read({ ...first.next })).rows[0].difference).to.include('previous value unavailable');
    expect(Object.keys(first.next)).to.deep.equal(['takeId','revision','sequence','offset']);
  });

  it('continues inside a dense batch once per command, refuses stale revisions and releases both borrows on abort', async () => {
    const facts = Array.from({ length: 101 }, (_, n) => ({ kind: 'CommandApplied', commandId: 'command-' + n }));
    const { read, releases, manifest } = fixture([{ sequence: 2, kind: 'physical-batch', payload: { facts } }]);
    const first = await read(), second = await read(first.next), last = await read(second.next);
    expect([first, second, last].map(p => p.rows.length)).to.eql([48, 48, 5]); expect(last.next).to.equal(null);
    expect([first, second, last].flatMap(p => p.rows.map(r => r.detail))).to.eql(facts.map(f => f.commandId));
    expect((await read(null, globalThis.AbortSignal.abort()).catch(e => e)).name).to.equal('AbortError');
    manifest.revision++;
    expect((await read(first.next).catch(e => e)).message).to.include('History changed');
    expect(releases).to.eql([...Array(4).fill(['page', 'source']).flat(), 'source']);
  });
});
