import { expect } from 'chai';
import { createPatchVariationSession } from '../../js/app/midi-ui/PatchVariationSession.js';

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const source = (revision = 1) => ({ identity: { documentId: 'document', documentRevision: revision, laneId: 'lane', takeId: 'take', takeRevision: 1,
  parentHash: String(revision).repeat(64), parentPackHash: 'a'.repeat(64) }, prepared: { contentHash: 'a'.repeat(64) },
reference: { packHash: 'a'.repeat(64), definitionHash: String(revision).repeat(64), revision, definition: { name: 'Parent' } }, descriptor: {} });
const candidate = (slot, suffix = '', extra = '') => ({ id: 'candidate.' + slot + suffix, slot, state: 'compiled', name: 'Candidate ' + slot,
  provenance: { changes: [{ parameter: 'size', previous: 1, value: 1.1, unit: 'ratio' }] }, compiled: { pack: extra }, qualification: 'compiled-data-not-render-qualified' });
const generate = async options => { for (let slot = 0; slot < options.count; slot++) options.onCandidate(candidate(slot)); return { counts: { compiled: 4, rejected: 0 } }; };
const referencedCandidate = (slot, revision = 1, suffix = '') => ({ ...candidate(slot, suffix), reference: { patchId: 'candidate.' + slot + suffix,
  revision, definitionHash: String(revision).repeat(64), definition: { macros: [] } } });
const generateReferences = async options => { for (let slot = 0; slot < 4; slot++) options.onCandidate(referencedCandidate(slot)); return { counts: { compiled: 4, rejected: 0 } }; };
const rejects = async (action, code) => { let error; try { await action(); } catch (failure) { error = failure; } expect(error?.code).to.equal(code); };
const fixture = async (callbacks = {}) => {
  let current = source(); const session = createPatchVariationSession({ getSourceIdentity: () => current.identity, generate, ...callbacks });
  await session.bind(current);
  return { session, setSource: value => { current = value; }, getSource: () => current };
};

describe('source-bound bounded variation session', () => {
  it('joins repeated disposal during a synchronous candidate callback until its producer settles', async () => {
    const gate = deferred();
    let session, disposal, finished = false;
    const parent = source();
    session = createPatchVariationSession({ getSourceIdentity: () => parent.identity,
      generate: async options => {
        options.onCandidate(referencedCandidate(0));
        await gate.promise;
        return { counts: { compiled: 1, rejected: 0 } };
      },
      onChange(snapshot) {
        if (snapshot.rows[0]?.state === 'compiled' && !disposal) {
          disposal = session.dispose();
          disposal.then(() => { finished = true; });
        }
      } });
    await session.bind(parent);
    const pending = session.generate({});
    expect(disposal).to.equal(session.dispose());
    await new Promise(resolve => setImmediate(resolve)); expect(finished).to.equal(false);
    gate.resolve(); await pending;
    expect((await disposal).outcome).to.equal('complete');
    expect(session.snapshot()).to.include({ retainedBytes: 0, disposed: true, generating: false });
  });
  it('refuses an action superseded before the previous comparison finishes retiring', async () => {
    const gate = deferred(), started = deferred(), heard = [];
    const f = await fixture({ compare: async ({ candidate: value }) => {
      heard.push(value.slot);
      return { admission: {}, release() { if (value.slot === 0) { started.resolve(); return gate.promise; } } };
    } });
    await f.session.generate({});
    const [first, second, third] = f.session.snapshot().rows;
    await f.session.compare(first.id);
    const old = f.session.compare(second.id); await started.promise;
    await f.session.compare(third.id); gate.resolve();
    await rejects(() => old, 'changed-source');
    expect(heard).to.deep.equal([0, 2]); expect(f.session.snapshot().comparison.id).to.equal(third.id);
    await f.session.dispose();
  });
  it('creates a distinct unqualified revision while retaining the old exact pin and active comparison', async () => {
    let comparisonCurrent, releases = 0;
    const f = await fixture({ generate: generateReferences, keep: async () => ({ kept: true }), compare: async ({ isCurrent }) => { comparisonCurrent = isCurrent; return { admission: {}, release() { releases++; } }; },
      revise: async ({ candidate: original }) => ({ ...referencedCandidate(original.slot, 2, '.edit'), name: 'Edited exact revision' }), apply: async () => { throw new Error('Unqualified revision must not apply'); } });
    await f.session.generate({}); const old = f.session.snapshot().rows[0]; f.session.pin(old.id); await f.session.keep(old.id); await f.session.compare(old.id);
    const edited = await f.session.revise(old.id, { name: 'Edited exact revision' }), state = f.session.snapshot();
    expect(edited.id).not.to.equal(old.id); expect(edited).to.include({ kept: false, admitted: false, name: 'Edited exact revision' });
    expect(edited.reference.revision).to.equal(2); expect(state.pins[0].reference).to.deep.equal(old.reference); expect(state.comparison.id).to.equal(old.id);
    expect(comparisonCurrent()).to.equal(true); expect(releases).to.equal(0); await rejects(() => f.session.apply(edited.id), 'not-admitted');
    await f.session.dispose(); expect(releases).to.equal(1);
  });
  it('refuses an old revision completion after a new batch replaces the slots', async () => {
    const gate = deferred(), f = await fixture({ generate: generateReferences, revise: async ({ candidate: original }) => { await gate.promise; return referencedCandidate(original.slot, 2, '.late'); } });
    await f.session.generate({}); const id = f.session.snapshot().rows[0].id, pending = f.session.revise(id, { name: 'Late' });
    await f.session.generate({}); const newer = f.session.snapshot().rows.map(row => row.id); gate.resolve(); await rejects(() => pending, 'changed-source');
    expect(f.session.snapshot().rows.map(row => row.id)).to.deep.equal(newer); await f.session.dispose();
  });
  it('retains the original row on failed revision admission and bounded data pressure', async () => {
    for (const mode of ['invalid', 'capacity']) {
      const f = await fixture({ maxRetainedBytes: 65536, generate: generateReferences, revise: async ({ candidate: original }) => mode === 'invalid' ? original :
        { ...referencedCandidate(original.slot, 2, '.large'), compiled: { text: 'x'.repeat(40000) } } });
      await f.session.generate({}); const before = f.session.snapshot().rows[0];
      await rejects(() => f.session.revise(before.id, {}), mode === 'invalid' ? 'invalid-revision' : 'capacity');
      expect(f.session.snapshot().rows[0].reference).to.deep.equal(before.reference); expect(f.session.snapshot().rows[0].id).to.equal(before.id); await f.session.dispose();
    }
  });
  it('does not edit a partially generated batch or replace an already retained revision twice', async () => {
    const gate = deferred(); let ready = false;
    const f = await fixture({ generate: async options => { options.onCandidate(referencedCandidate(0)); if (!ready) await gate.promise; return { counts: { compiled: 1, rejected: 0 } }; },
      revise: async ({ candidate: original }) => referencedCandidate(original.slot, 2, '.exact') });
    const pending = f.session.generate({}); const id = f.session.snapshot().rows[0].id; f.session.pin(id);
    await rejects(() => f.session.revise(id, {}), 'generation-busy'); gate.resolve(); await pending; ready = true;
    const revised = await f.session.revise(id, {}); await rejects(() => f.session.revise(id, {}), 'existing-revision');
    expect(f.session.snapshot().rows[0].id).to.equal(revised.id); expect(f.session.snapshot().pins[0].id).to.equal(id); await f.session.dispose();
  });
  it('accepts its prepared Apply publication as the intentional document revision boundary', async () => {
    let f;
    f = await fixture({ compare: async () => ({ admission: {}, release() {} }), keep: async () => ({ saved: true }),
      apply: async ({ isCurrent }) => { expect(isCurrent()).to.equal(true); f.setSource(source(2)); return { status: 'committed' }; } });
    await f.session.generate({}); const id = f.session.snapshot().rows[0].id; await f.session.keep(id); await f.session.compare(id);
    expect(await f.session.apply(id)).to.deep.equal({ status: 'committed' }); expect(f.session.snapshot().rows[0].sourceCurrent).to.equal(false); await f.session.dispose();
  });
  it('keeping a compared candidate does not revoke its current comparison fence', async () => {
    let comparisonCurrent;
    const f = await fixture({ compare: async ({ isCurrent }) => { comparisonCurrent = isCurrent; return { admission: {}, release() {} }; }, keep: async () => ({ saved: true }) });
    await f.session.generate({}); const id = f.session.snapshot().rows[0].id;
    await f.session.compare(id); await f.session.keep(id); expect(comparisonCurrent()).to.equal(true); expect(f.session.snapshot().rows[0]).to.include({ compared: true, kept: true, admitted: true });
    await f.session.stop(); expect(f.session.snapshot().rows[0].admitted).to.equal(true); await f.session.dispose();
  });
  it('keeps four stable slots and four exact pins while new batches replace only unpinned rows', async () => {
    const { session } = await fixture(); await session.generate({ seed: 1 });
    const old = session.snapshot().rows; for (const row of old) session.pin(row.id);
    await session.generate({ seed: 2 });
    expect(session.snapshot().pins.map(row => row.id)).to.deep.equal(old.map(row => row.id));
    expect(session.snapshot().rows.map(row => row.id)).not.to.deep.equal(old.map(row => row.id));
    expect(session.snapshot().rows.every(row => !row.pinned)).to.equal(true);
    expect(() => session.pin(session.snapshot().rows[0].id)).to.throw('at most four');
    for (const row of old) session.unpin(row.id);
    expect(session.snapshot().pins).to.have.length(0); await session.dispose(); expect(session.snapshot().retainedBytes).to.equal(0);
  });
  it('delivers two rapid batches in reverse order without replacing the new slots or an early pin', async () => {
    const waits = [], fixtureState = await fixture({ generate: async options => { const gate = deferred(); waits.push({ gate, options }); await gate.promise;
      for (let slot = 0; slot < 4; slot++) options.onCandidate(candidate(slot, '.' + options.seed)); return { counts: { compiled: 4, rejected: 0 } }; } });
    const { session } = fixtureState;
    const first = session.generate({ seed: 1 }); waits[0].options.onCandidate(candidate(0, '.early')); session.pin(session.snapshot().rows[0].id);
    const second = session.generate({ seed: 2 });
    await rejects(() => session.generate({ seed: 3 }), 'generation-busy');
    waits[1].gate.resolve(); await second; waits[0].gate.resolve(); await first;
    expect(session.snapshot().rows.map(row => row.candidateId)).to.deep.equal([0, 1, 2, 3].map(slot => 'candidate.' + slot + '.2'));
    expect(session.snapshot().pins[0].candidateId).to.equal('candidate.0.early'); await session.dispose();
  });
  it('retains old pins as inspect-only after a same-name parent revision or lane/take/document change', async () => {
    const { session, setSource } = await fixture(); await session.generate({}); const id = session.snapshot().rows[0].id; session.pin(id);
    const changed = source(2); setSource(changed); await session.bind(changed);
    expect(session.snapshot().pins[0]).to.include({ sourceCurrent: false, candidateId: 'candidate.0' });
    await rejects(() => session.compare(id), 'changed-source'); await rejects(() => session.apply(id), 'changed-source'); await session.dispose();
  });
  it('requires explicit comparison and Keep before Apply and never plays on focus, pin or generation', async () => {
    const calls = []; let releases = 0;
    const { session } = await fixture({ compare: async ({ candidate: value }) => { calls.push('compare:' + value.id); return { admission: { exact: value.id }, release: () => { releases++; } }; },
      keep: async ({ candidate: value }) => { calls.push('keep:' + value.id); return { hash: value.id }; },
      apply: async ({ candidate: value, admission, kept, isCurrent }) => { expect(isCurrent()).to.equal(true); expect(admission.exact).to.equal(value.id); expect(kept.hash).to.equal(value.id); calls.push('apply:' + value.id); } });
    await session.generate({}); const id = session.snapshot().rows[0].id; session.pin(id); expect(calls).to.deep.equal([]);
    await rejects(() => session.apply(id), 'not-admitted'); await session.keep(id); await rejects(() => session.apply(id), 'not-admitted');
    await session.compare(id); await session.apply(id); await session.stop();
    expect(calls).to.deep.equal(['keep:candidate.0', 'compare:candidate.0', 'apply:candidate.0']); expect(releases).to.equal(1); await session.dispose();
  });
  it('retains compiled candidates when the reference take, capability or capacity is unavailable', async () => {
    const f = await fixture({ maxRetainedBytes: 65536 }); const missingTake = source(); missingTake.identity.takeId = null; missingTake.identity.takeRevision = null;
    f.setSource(missingTake); await f.session.bind(missingTake); await f.session.generate({}); const id = f.session.snapshot().rows[0].id;
    await rejects(() => f.session.compare(id), 'capability-unavailable'); await f.session.dispose();
    const ready = await fixture({ compare: async () => { throw new Error('Should not run'); } }); const missing = source(); missing.identity.takeId = null; ready.setSource(missing); await ready.session.bind(missing); await ready.session.generate({});
    await rejects(() => ready.session.compare(ready.session.snapshot().rows[0].id), 'missing-reference-take'); await ready.session.dispose();
    const pressure = await fixture({ maxRetainedBytes: 65536, generate: async options => { for (let slot = 0; slot < 4; slot++) options.onCandidate(candidate(slot, '', 'x'.repeat(40000))); return { counts: { compiled: 4, rejected: 0 } }; } });
    await pressure.session.generate({}); expect(pressure.session.snapshot().rows.every(row => row.code === 'capacity')).to.equal(true); expect(pressure.session.snapshot().retainedBytes).to.equal(0); await pressure.session.dispose();
  });
  it('cancels twenty delayed selections, retaining only the latest receipt and status', async () => {
    const gates = Array.from({ length: 20 }, () => deferred()), releases = [], signals = [];
    const f = await fixture({ compare: async ({ signal }) => {
      const index = signals.push(signal) - 1;
      await gates[index].promise;
      return { admission: { index }, release() { releases.push(index); } };
    } });
    await f.session.generate({});
    const slots = f.session.snapshot().rows, pending = [];
    for (let index = 0; index < 20; index++) {
      const old = index - 3;
      if (old >= 0) { gates[old].resolve(); await pending[old]; }
      const operation = f.session.compare(slots[index % 4].id);
      pending.push(index === 19 ? operation : rejects(() => operation, 'changed-source'));
      await new Promise(resolve => setImmediate(resolve));
      expect(signals).to.have.length(index + 1);
    }
    expect(signals.filter(signal => !signal.aborted)).to.have.length(1);
    gates[19].resolve(); await pending[19];
    gates[18].resolve(); gates[17].resolve(); await Promise.all(pending);
    const state = f.session.snapshot();
    expect(state.lastOutcome.code).to.equal('compare-complete');
    expect(state.comparison.id).to.equal(slots[3].id); expect(state.comparing).to.equal(false);
    expect(releases).to.have.length(19);
    await f.session.dispose(); expect(new Set(releases).size).to.equal(20);
  });
  it('lets Stop abort a comparison before its renderer settles and joins the delayed release', async () => {
    const gate = deferred(), started = deferred(); let signal, stopped = false;
    const f = await fixture({ compare: async request => {
      signal = request.signal; started.resolve();
      await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
      return { admission: {}, release: () => gate.promise };
    } });
    await f.session.generate({});
    const id = f.session.snapshot().rows[0].id;
    const pending = rejects(() => f.session.compare(id), 'changed-source');
    await started.promise; expect(f.session.snapshot().comparing).to.equal(true);
    const stop = f.session.stop().then(() => { stopped = true; });
    expect(signal.aborted).to.equal(true); await new Promise(resolve => setImmediate(resolve));
    expect(stopped).to.equal(false);
    gate.resolve(); await Promise.all([stop, pending]);
    expect(f.session.snapshot()).to.include({ comparing: false, comparison: null, retiring: 0 });
    await f.session.dispose();
  });
  it('retires stale comparison completion once without stealing a newer cue', async () => {
    const gate = deferred(), started = deferred(); let releases = 0;
    const f = await fixture({ compare: async ({ candidate: value }) => { if (value.slot === 0) { started.resolve(); await gate.promise; } return { admission: {}, release: () => { releases++; } }; } });
    await f.session.generate({}); const rows = f.session.snapshot().rows;
    const old = f.session.compare(rows[0].id); await started.promise; await f.session.compare(rows[1].id); gate.resolve();
    await rejects(() => old, 'changed-source'); expect(f.session.snapshot().comparison.id).to.equal(rows[1].id); expect(releases).to.equal(1);
    await f.session.dispose(); expect(releases).to.equal(2);
  });
  it('does not publish Keep or apply after an identity changes during the callback', async () => {
    const gate = deferred(); const f = await fixture({ keep: async ({ isCurrent }) => { await gate.promise; expect(isCurrent()).to.equal(false); return { saved: true }; } });
    await f.session.generate({}); const id = f.session.snapshot().rows[0].id, action = f.session.keep(id);
    f.setSource(source(2)); gate.resolve(); await rejects(() => action, 'changed-source'); expect(f.session.snapshot().rows[0].kept).to.equal(false); await f.session.dispose();
  });
  it('blocks admission after unresolved cue retirement and waits for canceled generation during disposal', async () => {
    const f = await fixture({ compare: async () => ({ admission: {}, release: () => ({ outcome: 'unknown' }) }) }); await f.session.generate({});
    await f.session.compare(f.session.snapshot().rows[0].id); await rejects(() => f.session.stop(), 'unknown-retirement');
    expect(f.session.snapshot().unknownRetirement).to.equal(true); await rejects(() => f.session.generate({}), 'changed-source'); await f.session.dispose();
    const gate = deferred(), g = await fixture({ generate: async () => { await gate.promise; return { counts: { compiled: 0, rejected: 4 } }; } });
    const pending = g.session.generate({}); let retired = false; const disposal = g.session.dispose().then(() => { retired = true; });
    await Promise.resolve(); expect(retired).to.equal(false); gate.resolve(); await pending; await disposal; expect(retired).to.equal(true);
  });
});
