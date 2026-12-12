import { expect } from 'chai';
import { resolveOwnedArticulationPolicy } from '../../js/app/midi-ui/OwnedArticulationPolicy.js';
import { createLaneInstrumentPreparation } from '../../js/app/midi-ui/LaneInstrumentPreparation.js';
import { createResourceBudget } from '../../js/app/resources/ResourceBudget.js';
import { nativeSoundCandidates } from '../helpers/native-sound-candidates.js';

describe('shared owned articulation and large lane preparation', () => {
  it('normalizes native numeric cancellation codes before blocking a lane', async () => {
    const { candidates } = await nativeSoundCandidates(), blocked = [], owner = createLaneInstrumentPreparation({
      session: { createInstrumentBackend() {} }, routed: { canAssign: () => true, retain: () => null, assign() {}, block(_lane, code) { expect(code).to.be.a('string'); expect(code.length).to.be.at.most(128); blocked.push(code); } },
      getCatalog: async () => { throw new globalThis.DOMException('Canceled native preparation', 'AbortError'); }
    });
    expect((await owner.synchronize([{ id: 'lane-1', instrumentRef: { ...candidates[0].reference, definition: candidates[0].definition } }]))[0].code).to.equal('preparation-canceled');
    expect(blocked).to.deep.equal(['instrument-preparing', 'preparation-canceled']); await owner.dispose().completion;
  });
  it('retains the interrupted renderer for resume while keeping the paused load status intact', async () => {
    const { candidates } = await nativeSoundCandidates(), reports = [];
    const lane = { id: 'lane-1', instrumentRef: Object.freeze({ ...candidates[0].reference, definition: candidates[0].definition }) };
    let enabled = false, attempts = 0;
    const owner = createLaneInstrumentPreparation({ session: { createInstrumentBackend() {}, getState: () => ({ enabled }) },
      routed: { canAssign: () => true, retain: () => null, assign() {}, block() {} },
      getCatalog: async () => { attempts++; throw Object.assign(new Error('Stopped'), { code: 'preparation-canceled' }); },
      onState: event => reports.push(event.state) });
    try {
      await owner.synchronize([lane]);
      expect(reports).to.deep.equal(['preparing', 'interrupted']);
      expect(owner.diagnostics().failures).to.deep.equal([{ laneId: lane.id, code: 'preparation-canceled' }]);
      enabled = true;
      await owner.resumeInterrupted(() => [lane], () => true);
      expect(attempts).to.equal(2); expect(reports.at(-1)).to.equal('unavailable');
    } finally { await owner.dispose().completion; }
  });
  it('does not let a canceled same-hash source block or report over its replacement', async () => {
    const { candidates } = await nativeSoundCandidates(), reference = { ...candidates[0].reference, definition: candidates[0].definition }, blocked = [], reports = []; let resolve, entered, catalogs = 0;
    const gate = new Promise(done => { resolve = done; }), started = new Promise(done => { entered = done; });
    const owner = createLaneInstrumentPreparation({ session: { createInstrumentBackend() {} },
      routed: { canAssign: () => true, retain: () => null, assign() {}, block(_lane, code) { blocked.push(code); } }, onState: event => reports.push(event),
      getCatalog: async () => { if (!catalogs++) { entered(); await gate; } throw Object.assign(new Error('New source unavailable'), { code: 'current-source-unavailable' }); }
    });
    const pending = owner.synchronize([{ id: 'lane-1', instrumentRef: reference }]); await started;
    const current = owner.synchronize([{ id: 'lane-1', instrumentRef: Object.freeze({ ...reference }) }]); resolve(); await pending; await current;
    expect(blocked).to.deep.equal(['instrument-preparing', 'instrument-preparing', 'current-source-unavailable']);
    expect(reports.filter(event => event.state === 'unavailable').map(event => event.code)).to.deep.equal(['current-source-unavailable']); await owner.dispose().completion;
  });
  it('joins an unfinished saved preparation on resume without reviving a stale session or retrying permanent failures', async () => {
    const { candidates } = await nativeSoundCandidates(), reference = Object.freeze({ ...candidates[0].reference, definition: candidates[0].definition });
    const lanes = [{ id: 'lane-1', instrumentRef: reference }];
    let release, entered, attempts = 0, reads = 0;
    const start = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; });
    const owner = createLaneInstrumentPreparation({
      session: { createInstrumentBackend() {} }, routed: { canAssign: () => true, retain: () => null, assign() {}, block() {} },
      getCatalog: async () => {
        if (++attempts === 1) { entered(); await gate; throw Object.assign(new Error('Stopped'), { code: 'preparation-cancelled' }); }
        throw Object.assign(new Error('Permanent'), { code: 'unknown-material' });
      }
    });
    try {
      const pending = owner.synchronize(lanes); await start;
      const resume = current => owner.resumeInterrupted(() => { reads++; return lanes; }, current);
      const stale = resume(() => false), active = resume(() => true);
      release(); await Promise.all([pending, active, stale]);
      expect(owner.diagnostics().failures).to.deep.equal([{ laneId: 'lane-1', code: 'unknown-material' }]);
      await resume(() => true);
      expect(reads).to.equal(1); expect(attempts).to.equal(2);
    } finally { release(); await owner.dispose().completion; }
  });
  it('distinguishes the authored one-shot hold from the ownership release envelope', () => {
    expect(resolveOwnedArticulationPolicy({ parameters: { attackSeconds: 0.008, decaySeconds: 0.05, releaseSeconds: 0.2 } })).to.include({
      policy: 'owned-local-envelope-hold-v1', releaseSeconds: 0.2, oneShotTailSeconds: 0.058, semanticEndsRewritten: false });
    expect(resolveOwnedArticulationPolicy({ parameters: { attackSeconds: 2, decaySeconds: 4 } }).oneShotTailSeconds).to.equal(4);
    expect(() => resolveOwnedArticulationPolicy({ parameters: { releaseSeconds: NaN } })).to.throw('profile');
  });
  it('synchronizes 1024 unpinned lanes without allocating renderers and retires bookkeeping', async () => {
    const budget = createResourceBudget(), unassigned = [], owner = createLaneInstrumentPreparation({ resourceBudget: budget,
      session: { createInstrumentBackend() { throw new Error('No renderer should be created.'); } }, routed: { assign() {}, unassign: lane => unassigned.push(lane) } });
    const lanes = Array.from({ length: 1024 }, (_, index) => ({ id: 'lane-' + index, instrumentRef: null }));
    expect(await owner.synchronize(lanes)).to.deep.equal([]); expect(owner.diagnostics()).to.include({ maxLanes: 1024, pending: 0, queued: 0 });
    expect(owner.diagnostics().metadata.enabled).to.equal(true); await owner.synchronize(lanes.slice(0, 8));
    expect(unassigned).to.have.length.at.least(1016); await owner.dispose().completion; expect(budget.diagnostics().accountedBytes).to.equal(0);
  });
});
