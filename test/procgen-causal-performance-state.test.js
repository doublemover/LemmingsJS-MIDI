import { prepareCausalLaneInputs } from '../js/app/procgen/workstation/CausalPerformanceState.js';
import { sealMidiProjectSnapshot } from '../js/midi/project/MidiProjectSnapshot.js';
import { expect } from 'chai';
import { captureCausalPerformanceState, createCausalPerformanceState, diffCausalPerformanceState } from '../js/app/procgen/workstation/CausalPerformanceState.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';

describe('captured causal lane performance inputs', () => {
  const lanes = () => [{ id: 'first', instrumentControls: { macros: { breath: 0.2 } }, instrumentRef: { definition: { schemaVersion: 2, causalBindings: [{ mode: 'continuous', sourceKind: 'MotionCommitted' }] } } },
    { id: 'second', instrumentControls: { macros: {}, variationSeed: 42 } }];
  it('yields before acquiring the live frontier and abandons a superseded prevalidation', async () => {
    const source = sealMidiProjectSnapshot(Array.from({ length: 1024 }, (_, i) => ({ id: 'lane-' + i })));
    let current = true, time = 0, slices = 0;
    const options = { current: () => current, now: () => ++time, yieldTask: async () => { current = false; }, onSlice: () => { slices++; } };
    expect(await prepareCausalLaneInputs(source, options)).to.equal(false); expect(slices).to.equal(1);
    current = true;
    expect(await prepareCausalLaneInputs(source, { ...options, yieldTask: async () => {} })).to.equal(true);
    const saved = captureCausalPerformanceState(source);
    expect(saved.lanes[1023].id).to.equal('lane-1023');
    expect(captureCausalPerformanceState(source)).to.equal(saved);
    const mutableLocks=[];
    expect(captureCausalPerformanceState(source,mutableLocks)).not.to.equal(saved);
    mutableLocks.push({invalid:true});
    expect(()=>captureCausalPerformanceState(source,mutableLocks)).to.throw();
    expect(captureCausalPerformanceState(source)).to.equal(saved);
    expect(captureCausalPerformanceState([...source])).not.to.equal(saved);
  });
  it('only shares deeply sealed authoring inputs at the same numeric source position', () => {
    const source = sealMidiProjectSnapshot(lanes()), first = captureCausalPerformanceState(source);
    expect(captureCausalPerformanceState(source).lanes[0]).to.equal(first.lanes[0]);
    const reverse = captureCausalPerformanceState([...source].reverse());
    expect(reverse.lanes[0].sourceIndex).to.equal(0); expect(reverse.lanes[1].id).to.equal('first');
    expect(reverse.lanes[1]).not.to.equal(first.lanes[0]);
    const mutable = lanes(); Object.freeze(mutable[0]); const captured = captureCausalPerformanceState(mutable);
    mutable[0].instrumentControls.macros.breath = 0.91;
    expect(captureCausalPerformanceState(mutable).lanes[0].controls.macros.breath).to.equal(0.91);
    expect(captured.lanes[0].controls.macros.breath).to.equal(0.2);
  });
  it('addresses numeric physical lanes and stable IDs, copies author values and retains only changed lanes', () => {
    const source = lanes(), before = captureCausalPerformanceState(source), provider = createCausalPerformanceState(before);
    source[0].instrumentControls.macros.breath = 0.8;
    expect(provider.getControls(0)).to.equal(provider.getControls('first')); expect(provider.getControls(0).macros.breath).to.equal(0.2);
    expect(provider.getPhysicalControlKinds('first')).to.deep.equal(['MotionCommitted']);
    const after = captureCausalPerformanceState(source), change = diffCausalPerformanceState(before, after); expect(change.upserts).to.have.length(1); expect(change.removed).to.have.length(0);
    provider.apply(change); expect(provider.snapshot()).to.deep.equal(after); expect(diffCausalPerformanceState(after, provider.snapshot())).to.equal(null);
    const reordered = captureCausalPerformanceState([source[1], source[0]]); provider.apply(diffCausalPerformanceState(after, reordered)); expect(provider.getControls(1).macros.breath).to.equal(0.8);
  });
  it('retains future patch data without interpreting its opaque causal binding structure', () => {
    const source = lanes(); source[0].instrumentRef.definition = { schemaVersion: 99, causalBindings: { opaque: true } };
    const before = JSON.stringify(source), captured = captureCausalPerformanceState(source);
    expect(captured.lanes[0].physicalSourceKinds).to.deep.equal([]); expect(captured.lanes[0].controls.macros.breath).to.equal(0.2);
    expect(JSON.stringify(source)).to.equal(before);
  });
  it('rejects malformed topology atomically and refuses checkpoint restoration under different performer inputs', () => {
    const initial = captureCausalPerformanceState(lanes()), provider = createCausalPerformanceState(initial);
    const retained = provider.snapshot();
    expect(() => provider.apply({ version: 1, removed: ['first'], upserts: [] })).to.throw('Invalid causal'); expect(provider.snapshot()).to.equal(retained);
    expect(provider.snapshot()).to.deep.equal(initial);
    const graph = { version: 1, revision: 1, instruments: [] }, engine = createCausalMusicEngine({ getGraph: () => graph, getPerformanceState: provider.snapshot });
    const checkpoint = engine.snapshot(), changed = lanes(); changed[0].instrumentControls.macros.breath = 1;
    provider.apply(diffCausalPerformanceState(initial, captureCausalPerformanceState(changed)));
    expect(() => engine.restore(checkpoint)).to.throw('differ');
  });
});
