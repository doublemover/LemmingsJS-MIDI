import { expect } from 'chai';
import { setup } from './helpers/workstation-fixture.js';
import { createMemoryCausalStore } from './helpers/causalJournalStore.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { createResourceBudget } from '../js/app/resources/ResourceBudget.js';

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const turn = () => new Promise(resolve => setImmediate(resolve));

describe('workstation replay persistence ownership', () => {
  for (const phase of ['switch', 'return', 'reverse', 'dispose']) it('retires a delayed take verification on ' + phase, async () => {
    const memory = createMemoryCausalStore(), entered = deferred(), release = deferred();
    let closed = false, held = null;
    const storage = { ...memory.storage, close() { closed = true; },
      async loadCausalTake(id) {
        if (held === id) { held = null; entered.resolve(); await release.promise; }
        return memory.storage.loadCausalTake(id);
      },
      async listCausalTakes() { return { items: [...memory.manifests.values()].map(({ takeId, revision, takeName }) => ({ takeId, revision, takeName })), nextCursor: null }; }
    };
    const f = setup({ storageOverride: storage }); f.studio.bindRuntime();
    const api = f.studio.handlers;
    const record = async takeName => { const { takeId } = await api.startCausalTake({ takeName }); await f.studio.stopCausalTake(); return takeId; };
    try {
      const a = await record('First'), b = await record('Second');
      await api.browseCausalTakes(); await api.selectCausalTake(a);
      expect((await api.inspectLastCausalTake()).takeId).to.equal(a);
      held = a; const late = api.inspectLastCausalTake(); await entered.promise;
      if (phase === 'dispose') {
        f.studio.dispose(); await turn(); expect(closed).to.equal(false);
      } else {
        await api.selectCausalTake(b); expect(api.causalTakeState().inspection).to.equal(null);
        if (phase === 'return') await api.selectCausalTake(a);
        if (phase === 'reverse') {
          const current = await api.inspectLastCausalTake();
          expect(current).to.include({ takeId: b, revision: memory.manifests.get(b).revision });
        }
      }
      release.resolve(); expect(await late).to.include({ status: 'superseded', takeId: a });
      if (phase === 'reverse') expect(api.causalTakeState().inspection.takeId).to.equal(b);
      else if (phase !== 'dispose') expect(api.causalTakeState().inspection).to.equal(null);
    } finally { release.resolve(); await f.studio.dispose().completion; }
    expect(closed).to.equal(true);
  });
  it('retains an unknown durable-write retirement acknowledged after disposal', async () => {
    const entered = deferred(), written = deferred();
    const f = setup({ windowTimers: { setTimeout() { return 1; }, clearTimeout() {} },
      storageOverride: { supportsRecoveryFactory: true, close() {}, saveRecovery() { entered.resolve(); return written.promise; } }
    });
    f.studio.bindRuntime(); const recovery = f.studio.recover(); await entered.promise;
    const disposal = f.studio.dispose();
    written.resolve({ durable: true, generation: 7, retirement: { status: 'unknown', failureCount: 1, failures: ['Native producer acknowledgment missing'] } });
    await recovery; await disposal.completion;
    expect(disposal.outcome).to.equal('partial');
    expect(disposal.resources.find(resource => resource.name === 'recovery-write').status).to.equal('failed');
    expect(f.studio.getRecoveryState().lastCommit).to.include({ generation: 7, canceledAfterCommit: true });
  });
  for (const first of ['preferences', 'recovery']) for (const fault of ['none', first]) {
    it(`interrupts ${first} and ${fault === 'none' ? 'replays after the active copy retires' : 'refuses unknown ' + fault + ' retirement'}`, async () => {
      const masks = await loadProcgenMasks(), memory = createMemoryCausalStore(), timers = [];
      const budget = createResourceBudget({ limitBytes: 384 * 1048576 });
      const copies = Object.fromEntries(['preferences', 'recovery'].map(name => [name, { token: {}, entered: deferred(), retired: deferred(), calls: 0 }]));
      let admitted = 0;
      const save = (name, signal) => {
        const copy = copies[name];
        if (copy.calls++) return Promise.resolve({ durable: true, generation: 2 });
        budget.reserve({ token: copy.token, owner: name, category: 'candidate', bytes: (name === 'preferences' ? 32 : 128) * 1048576 });
        copy.entered.resolve();
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('Canceled copy'), {
          backgroundRetirementCompletion: copy.retired.promise
        })), { once: true }));
      };
      const storage = { ...memory.storage, supportsRecoveryFactory: true, close() {},
        savePreferences(_value, { signal }) { return save('preferences', signal); },
        saveRecovery(_value, { signal }) { return save('recovery', signal); }
      };
      const f = setup({ storageOverride: storage, resourceBudget: budget, physicalOnly: true,
        worldFactory: () => new ProcgenLaneWorld({ masks, seed: 7, assists: false }),
        windowTimers: { setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length; }, clearTimeout(id) { timers[id - 1] = null; } },
        prepareInspectionWorld() {
          admitted++;
          const token = {}, world = new ProcgenLaneWorld({ masks, seed: 7, assists: false });
          budget.reserve({ token, owner: 'test-inspection', category: 'candidate', bytes: 64 * 1048576 });
          return { world, dispose() { world.dispose(); budget.release({ token, owner: 'test-inspection' }); } };
        }
      });
      try {
        f.studio.bindRuntime(); f.studio.transport.pause();
        f.runtime.lanes.step = () => f.runtime.world.step();
        const takeId = (await f.studio.handlers.startCausalTake()).takeId;
        expect(f.physicalOwner.step()).to.equal(true); await f.studio.stopCausalTake();
        await f.studio.handlers.selectCausalTake(takeId);
        timers.find(timer => timer?.delay === 250).callback(); await copies.preferences.entered.promise;
        const retire = name => {
          if (fault !== name) budget.release({ token: copies[name].token, owner: name });
          copies[name].retired.resolve({ phase: fault === name ? 'retirement-unknown' : 'canceled' });
        };
        const recovery = f.studio.recover();
        await turn();
        expect(f.studio.getPreferenceState().suspended).to.equal(true);
        expect(copies.recovery.calls).to.equal(0);
        // Recovery reserves its copy only after preference retirement. Replay
        // can interrupt either the wait or the subsequent recovery write.
        if (first === 'recovery') {
          retire('preferences');
          await copies.recovery.entered.promise;
        }
        const comparison = f.studio.handlers.compareCausalTake();
        const observed = comparison.then(result => ({ result }), error => ({ error }));
        await turn();
        expect(admitted).to.equal(0); expect(f.studio.getPreferenceState().suspended).to.equal(true);
        expect(await f.studio.recover()).to.equal(false);
        expect(copies.recovery.calls).to.equal(Number(first === 'recovery'));
        retire(first);
        await recovery; const outcome = await observed;
        if (fault !== 'none') {
          expect(outcome.error).to.equal(undefined); expect(outcome.result).to.equal(false); expect(admitted).to.equal(0);
          if (fault === 'recovery') {
            expect(f.studio.getRecoveryState().error.name).to.equal('ResourceOwnershipError');
            expect(f.studio.getRecoveryState().retirement.status).to.equal('unknown');
          }
          expect(budget.inspectOwners().owners.some(owner => owner.owner === fault)).to.equal(true);
          expect(await f.studio.recover()).to.equal(false);
          expect(copies.recovery.calls).to.equal(Number(first === 'recovery'));
          expect(await f.studio.handlers.compareCausalTake()).to.equal(false); expect(admitted).to.equal(0);
        } else {
          expect(outcome.error).to.equal(undefined); expect(outcome.result.receipt.compatibilityMatch).to.equal(true);
          expect(admitted).to.equal(1); expect(budget.diagnostics().denials).to.equal(0);
          expect(budget.inspectOwners().owners.some(owner => ['preferences', 'recovery', 'test-inspection'].includes(owner.owner))).to.equal(false);
        }
        expect(f.studio.getPreferenceState().suspended).to.equal(false);
        expect(f.studio.transport.getState().playing).to.equal(false);
      } finally {
        for (const [name, copy] of Object.entries(copies)) { budget.release({ token: copy.token, owner: name }); copy.retired.resolve({ phase: 'canceled' }); }
        const disposal = await f.studio.dispose().completion;
        if (fault !== 'none') {
          expect(disposal.outcome).to.equal('partial');
          for (const name of ['preferences', 'recovery']) if (fault === name) {
            expect(disposal.resources.find(resource => resource.name === (name === 'preferences' ? 'preference-writer' : 'recovery-write')).status).to.equal('failed');
          }
        } else expect(disposal.outcome).to.equal('complete');
        f.runtime.world.dispose();
      }
    });
  }
});
