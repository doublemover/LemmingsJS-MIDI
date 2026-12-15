import { expect } from 'chai';
import { createPhysicalMusicStudyWorkbench } from '../js/app/procgen/workstation/PhysicalMusicStudyWorkbench.js';
import { createPhysicalMusicStarterGoal } from '../js/app/procgen/workstation/PhysicalMusicStarter.js';
import { createResourceBudget } from '../js/app/resources/ResourceBudget.js';

const goal = createPhysicalMusicStarterGoal();
const setup = ({ status = 'qualified', capture = () => ({ input: {}, release() {} }), compute } = {}) => {
  let identity = 'original', commits = 0, releases = 0;
  const budget = createResourceBudget({ limitBytes: 16 * 1048576 });
  const chosen = { candidateId: 'wall', verification: { matched: true }, reviewedInputs: [{ tick: 32 }], requestedMetricsMet: status === 'qualified' };
  const result = { value: { study: { goal, rows: [{ id: 'wall' }], selected: chosen, mode: 'search', status } }, release() { releases++; } };
  const owner = createPhysicalMusicStudyWorkbench({ resourceBudget: budget, jobs: { compute: async request => compute ? compute(request, result) : result },
    captureSource: capture, getSourceIdentity: () => identity, applyContinuation: () => { commits++; return true; } });
  return { owner, change() { identity = 'changed'; }, counts: () => ({ commits, releases, bytes: budget.diagnostics().accountedBytes }) };
};
const refusal = promise => promise.then(() => { throw new Error('Expected refusal'); }, error => error);

describe('physical composition publication and retirement', () => {
  it('keeps a freshly replayed near miss inspectable without applying an unmet goal', async () => {
    const { owner, counts } = setup({ status: 'no-match-in-finite-domain' });
    await owner.start({ goal }); expect(owner.state()).to.include({ canApply: false, canAudition: true });
    await refusal(owner.apply()); await owner.dispose().completion;
    expect(counts()).to.deep.equal({ commits: 0, releases: 1, bytes: 0 });
  });
  it('rechecks the reviewed source when Apply enters the publication callback', async () => {
    for (const cause of ['disposed', 'changed', 'duplicate']) {
      const { owner, change, counts } = setup(); await owner.start({ goal });
      const pending = owner.apply();
      if (cause === 'disposed') owner.dispose();
      if (cause === 'changed') change();
      if (cause === 'duplicate') {
        await refusal(owner.apply()); expect(await pending).to.equal(true);
      } else expect((await refusal(pending)).message).to.include('changed');
      await owner.dispose().completion;
      expect(counts()).to.deep.equal({ commits: cause === 'duplicate' ? 1 : 0, releases: 1, bytes: 0 });
    }
  });
  it('joins cancellation before publication even when the worker returns a late complete result', async () => {
    let enter, resume;
    const ready = new Promise(resolve => { enter = resolve; }), held = new Promise(resolve => { resume = resolve; });
    const { owner, counts } = setup({ compute: async (_, result) => { enter(); await held; return result; } });
    const pending = owner.start({ goal }); await ready; expect(owner.cancel()).to.equal(true); resume();
    await refusal(pending); expect(owner.state()).to.include({ busy: false, canApply: false, study: null });
    await owner.dispose().completion; expect(counts()).to.deep.equal({ commits: 0, releases: 1, bytes: 0 });
  });
  it('retires a failed source capture and admits a subsequent explicit retry', async () => {
    let attempts = 0;
    const { owner, counts } = setup({ capture: () => {
      if (++attempts === 1) throw new Error('Storage was unavailable');
      return { input: {}, release() {} };
    } });
    await refusal(owner.start({ goal })); expect(owner.state().busy).to.equal(false);
    await owner.start({ goal }); expect(owner.state().canApply).to.equal(true);
    await owner.dispose().completion; expect(counts()).to.deep.equal({ commits: 0, releases: 1, bytes: 0 });
  });
});
