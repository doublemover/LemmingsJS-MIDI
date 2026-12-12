import { expect } from 'chai';
import { createResonatorMorphLiveOwner } from '../../js/app/midi-ui/ResonatorMorphLiveOwner.js';
import { createResourceBudget } from '../../js/app/resources/ResourceBudget.js';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const source = () => ({ revision: 1, map: { hash: 'a'.repeat(64), transitionPolicy: 'paired-synthetic-held' }, a: {}, b: {} });
const failure = async operation => { try { await operation(); } catch (caught) { return caught; } throw new Error('Expected refusal.'); };
const setup = () => { let current = source(), revision = 0, mode = 'neutral', hash = null, hold = null; const events = [], budget = createResourceBudget(), playback = { inspectEffectGraph: () => ({ revision, mode, activeGraph: hash ? { hash } : null }), prepareMorphEffect: async (p, options) => { events.push(['prepare', p, options]); if (hold) await hold; options.signal.throwIfAborted(); if (!options.isCurrent()) throw new Error('stale'); revision++; mode = 'active'; hash = 'b'.repeat(64); return { state: { revision, activeGraph: { hash } } }; }, updateEffectGraph: (id, values, frame, expected) => { if (expected.ownerRouteRevision !== revision) throw new Error('stale route'); events.push(['control', id, values]); return { status: 'accepted' }; }, setEffectBypass: (next, expected) => { if (expected.ownerRouteRevision !== revision) throw new Error('stale route'); mode = next; events.push(['bypass', next]); return { mode }; } }, owner = createResonatorMorphLiveOwner({ getSource: () => current, getPlayback: () => playback, resourceBudget: budget }); return { owner, budget, events, edit() { current = { ...source(), revision: current.revision + 1 }; }, hold(value) { hold = value; }, replace() { revision++; } }; };

describe('live reviewed morph publication (controlled owner API fixtures)', () => {
  it('uses the existing owner, locks observed controls and leaves canonical graph retirement with its owner', async () => {
    const f = setup(); await f.owner.prepare(); expect(f.owner.state()).to.include({ active: true, currentSource: true, routeBound: false }); f.owner.control(0.5); expect(f.events.at(-1)).to.deep.equal(['control', 'morph-body', { morph01: 0.5 }]); f.edit(); expect(f.owner.state().currentSource).to.equal(false); expect(() => f.owner.control(0.8)).to.throw('current prepared'); expect(f.owner.state().active).to.equal(true); await f.owner.prepare({ voiceId: 'actual-voice', generation: 2 }); expect(f.owner.state().routeBound).to.equal(true); expect(() => f.owner.control(0.2)).to.throw('observed travel'); f.owner.release('tail'); expect(f.events.at(-1)).to.deep.equal(['bypass', 'tail']); const receipt = f.owner.dispose(); await receipt.completion; expect(receipt.outcome).to.equal('complete'); expect(f.budget.diagnostics().residentBytes).to.equal(0);
  });
  it('accepts 101 forward and reverse positions without re-preparing or adding physical commands', async () => {
    const f = setup(); await f.owner.prepare({ morph01: 0.25 });
    for (const sign of [1, -1]) for (let i = 0; i <= 100; i++) {
      const u = (sign > 0 ? i : 100 - i) / 100;
      f.owner.control(u);
      expect(f.owner.state().position).to.equal(u);
      expect(f.owner.state().lastControl).to.include({ position: u, appliedFrame: null });
    }
    expect(f.events.filter(([type]) => type === 'prepare')).to.have.length(1);
    expect(f.events.filter(([type]) => type === 'control')).to.have.length(202);
    f.owner.recall(); expect(f.owner.state().position).to.equal(0.25);
    await f.owner.dispose().completion;
  });
  for (const cause of ['release', 'edit', 'lost', 'suspend', 'dispose']) it('returns a momentary position only to its original body on ' + cause, async () => {
    const f = setup(); await f.owner.prepare({ morph01: 0.25 });
    f.owner.control(0.625);
    const token = f.owner.hold(1);
    expect(f.owner.state()).to.include({ holding: true, position: 1 });
    expect(() => f.owner.hold(1)).to.throw(); expect(() => f.owner.control(0.5)).to.throw();
    if (cause === 'release') f.owner.endHold(token);
    if (cause === 'edit') { f.edit(); f.owner.invalidate(); }
    if (cause === 'lost') { f.replace(); f.owner.invalidate(); }
    if (cause === 'suspend') f.owner.suspend();
    if (cause === 'dispose') await f.owner.dispose().completion;
    expect(f.owner.endHold(token)).to.equal(false);
    expect(f.events.at(-1)).to.deep.equal(['control', 'morph-body', { morph01: cause === 'lost' ? 1 : 0.625 }]);
    await f.owner.dispose().completion;
  });
  it('keeps pending source/hash workspace until cancellation settles and prevents late publication', async () => {
    const f = setup(); let release; f.hold(new Promise(resolve => { release = resolve; })); const pending = f.owner.prepare().catch(value => value); await tick(); f.owner.cancel(); expect(f.owner.state().preparing).to.equal(true); const receipt = f.owner.dispose(); await tick(); expect(receipt.outcome).to.equal('pending'); release(); expect((await pending).code).to.equal('morph-live-unavailable'); await receipt.completion; expect(receipt.outcome).to.equal('complete'); expect(f.budget.diagnostics().residentBytes).to.equal(0); expect(f.owner.state().active).to.equal(false);
  });
  it('rejects source edits and foreign route controls without replacing the frozen body', async () => {
    const f = setup(); await f.owner.prepare(); f.replace(); expect(f.owner.state().active).to.equal(false); expect(() => f.owner.release('panic')).to.throw('stale route'); let release; f.hold(new Promise(resolve => { release = resolve; })); const pending = f.owner.prepare().catch(value => value); f.edit(); release(); expect((await pending).message).to.equal('stale'); const receipt = f.owner.dispose(); await receipt.completion; expect(receipt.outcome).to.equal('complete'); expect(f.budget.diagnostics().residentBytes).to.equal(0);
  });
});
