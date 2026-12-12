import { expect } from 'chai';
import { createCausalMusicEngine, validateCausalInstrumentGraph } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';

const spacing = (fallback = null) => ({ id: 'distance', kind: 'spacing', ...(fallback == null ? {} : { fallback }) });
const scale = { id: 'pitch', kind: 'transform', input: 'distance', from: 'pixels', to: 'cents', range: [0, 100], output: [6000, 7000] };
const plan = (nodes = [spacing(), scale], pitch = 'pitch') => ({ version: 1, nodes, pitch });
const instrument = (id, intentPlan = plan()) => ({ id, intentPlan, sourceKind: 'MotionCommitted', gateX: 40,
  velocity01: .5, pitchCents: 5000, route: 'local', role: 'motion' });
const graph = (...instruments) => ({ version: 1, revision: 1, instruments });
const batch = (tick, options = {}) => ({
  version: 1, worldId: 'test', generation: 1, batchId: 'batch-' + tick, tick, completeness: { status: 'complete', dropped: 0 },
  snapshot: { tick, generation: 1, actors: [{ actorId: 1, x: 41, y: 80, laneId: 0 }, { actorId: 2, x: 67, y: 80, laneId: 0 }] },
  facts: [{ kind: 'MotionCommitted', actorId: 1, laneId: 0, actionPhase: 2, eventId: 'root-' + tick, causalSequence: tick * 2,
    positionBefore: { x: 39, y: 80 }, positionAfter: { x: 41, y: 80 } }], ...options
});
const feedback = () => plan([spacing(), scale, { id: 'last', kind: 'delay', input: 'sum', unit: 'cents', initial: 0, gain: .25 },
  { id: 'sum', kind: 'sum', left: 'pitch', right: 'last', unit: 'cents', limit: 8000 }], 'sum');

describe('typed event-rooted physical intent plans', () => {
  it('uses the actual two-actor gate crossing and shares one completed pose index across all mappings', async () => {
    const masks = await loadProcgenMasks(), world = new ProcgenLaneWorld({ masks, seed: 42, laneCount: 1, assists: false });
    const current = graph(...Array.from({ length: 32 }, (_, index) => instrument('voice' + index)));
    const engine = createCausalMusicEngine({ getGraph: () => current });
    const rows = [];
    const observe = completed => {
      const result = engine.processBatch(completed);
      if (result.length) rows.push({ result, completed });
    };
    try {
      world._spawn(0);
      world.soundEvents.onBatch.on(observe);
      for (let i = 0; i < 64 && !rows.length; i++) world.step();
      expect(rows.length).to.be.greaterThan(0);
      const { completed, result } = rows[0];
      const actor = completed.snapshot.actors.find(row => row.actorId === result[0].actorId);
      const nearest = Math.min(...completed.snapshot.actors.filter(row => row.actorId !== actor.actorId).map(row => Math.abs(actor.x - row.x)));
      expect(result.filter(intent => intent.kind === 'begin').length).to.be.at.least(32);
      expect(result[0].pitch.cents).to.equal(6000 + Math.min(100, nearest) * 10);
      expect(completed.facts.some(row => row.eventId === result[0].sourceEventIds[0])).to.equal(true);
      expect(engine.diagnostics().intentPlans.queries).to.equal(1);
    } finally { world.soundEvents.onBatch.off(observe); engine.dispose(); world.dispose(); }
  });
  it('matches the simple adjacent actor calculation across 1024 lanes and skips idle plans', () => {
    const current = graph(instrument('active'), { ...instrument('disabled'), mute: true });
    const engine = createCausalMusicEngine({ getGraph: () => current, maxBeginsPerBatch: 1024, traceLimit: 0 });
    const sample = batch(1); sample.snapshot.actors = []; sample.facts = [];
    for (let lane = 0; lane < 1024; lane++) {
      const actorId = lane * 2, gap = 1 + lane % 64;
      sample.snapshot.actors.push({ laneId: lane, actorId, x: 41 }, { laneId: lane, actorId: actorId + 1, x: 41 + gap });
      sample.facts.push({ ...batch(1).facts[0], laneId: lane, actorId, causalSequence: lane + 1, eventId: 'source-' + lane });
    }
    const onsets = engine.processBatch(sample).filter(row => row.kind === 'begin');
    expect(onsets).to.have.length(1024);
    for (const note of onsets) {
      const peer = sample.snapshot.actors.find(actor => actor.laneId === note.laneId && actor.actorId !== note.actorId);
      expect(note.pitch.cents).to.equal(6000 + Math.abs(peer.x - 41) * 10);
      expect(note.sourceEventIds).to.deep.equal(['source-' + note.laneId]);
    }
    expect(engine.diagnostics().intentPlans).to.include({ queries: 1, visits: 2048, refused: 0, retained: 0 });
    engine.processBatch(batch(2, { facts: [] }));
    expect(engine.diagnostics().intentPlans.queries).to.equal(1); engine.dispose();
  });
  it('bounds delayed feedback over 10000 committed events and restores without synthetic attacks', async function() {
    this.timeout(30000);
    let current = graph(instrument('voice', feedback()));
    const engine = createCausalMusicEngine({ getGraph: () => current, traceLimit: 0 });
    for (let tick = 1; tick <= 10000; tick++) {
      const result = engine.processBatch(batch(tick));
      if (result.length !== 2 || result[0].pitch.cents !== (tick === 1 ? 6260 : tick === 2 ? 7825 : 8000))
        throw new Error('Delayed response differed from the exact recurrence at ' + tick);
      if (tick === 2) current = { ...graph(instrument('voice', feedback()), { ...instrument('other'), mute: true }), revision: 2 };
    }
    const d = engine.diagnostics().intentPlans;
    expect(d.retained).to.equal(1); expect(d.changes[0].reason).to.equal('compatible-state-retained');
    const cut = engine.snapshot(), copy = await engine.snapshotCooperative();
    expect(copy.intentPlans).to.deep.equal(cut.intentPlans);
    const restored = createCausalMusicEngine({ getGraph: () => current, traceLimit: 0 });
    restored.restore(JSON.parse(JSON.stringify(cut)));
    expect(restored.processBatch(batch(10000))).to.deep.equal([]);
    expect(restored.processBatch(batch(10001, { facts: [] }))).to.deep.equal([]);
    const afterRest = restored.processBatch(batch(10002));
    expect(afterRest).to.deep.equal(engine.processBatch(batch(10002)));
    expect(afterRest[0].pitch.cents).to.equal(6260);
    const damaged = structuredClone(restored.snapshot()); damaged.intentPlans.programs[0].states[0].tick = 10003;
    expect(() => restored.restore(damaged)).to.throw('actor memory');
    expect(restored.snapshot().physicalCursor.tick).to.equal(10002);
    const terminal = batch(10003); terminal.facts.push({ kind: 'ActorTerminated', actorId: 1, laneId: 0, causalSequence: 20007, eventId: 'terminal' });
    engine.processBatch(terminal);
    expect(engine.diagnostics().intentPlans.retained).to.equal(0);
    engine.dispose(); restored.dispose();
  });
  it('evaluates a typed quantizer, input hysteresis, optional fallback and explicit role at the physical root', () => {
    const current = graph(instrument('one', { ...plan([spacing(30), scale, { kind: 'quantize', id: 'q', input: 'pitch', step: 100 },
      { kind: 'hysteresis', id: 'open', input: 'distance', unit: 'pixels', low: 10, high: 25 }], 'q'), gate: 'open', role: 'lead', fallbackRole: 'answer' }));
    const engine = createCausalMusicEngine({ getGraph: () => current });
    const sound = (tick, gap) => { const sample = batch(tick); sample.snapshot.actors[1].x = 41 + gap; return engine.processBatch(sample)[0]; };
    expect(sound(1, 22).role).to.equal('answer'); expect(sound(2, 26).pitch.cents).to.equal(6300);
    expect(sound(3, 11).role).to.equal('lead'); expect(sound(4, 9).role).to.equal('answer');
    const fallback = engine.processBatch(batch(5, { snapshot: null }))[0];
    expect(fallback.planFallbacks).to.deep.equal(['distance']); expect(fallback.pitch.cents).to.equal(6300);
    engine.dispose();
  });
  it('releases an owned action when required spacing disappears, with no restart from a new snapshot', () => {
    const current = graph({ ...instrument('held'), sourceKind: 'ActionEntered', action: 'walk' });
    const engine = createCausalMusicEngine({ getGraph: () => current });
    const sample = batch(1); Object.assign(sample.facts[0], { kind: 'ActionEntered', action: 'walk', actionInstanceId: 'walking' });
    const [voice] = engine.processBatch(sample);
    const [end] = engine.processBatch(batch(2, { snapshot: null, facts: [] }));
    expect(end).to.include({ kind: 'end', voiceId: voice.voiceId, terminationReason: 'required-descriptor-unavailable' });
    expect(engine.processBatch(batch(3, { facts: [] }))).to.be.empty; engine.dispose();
  });
  it('keeps a held contact across unrelated edits and ends it once when its input becomes required', () => {
    const contact = { ...instrument('held', { ...plan([spacing(5), scale]), role: 'contact' }), sourceKind: 'ContactSpanBegan', causeKind: 'support' };
    let current = graph(contact);
    const engine = createCausalMusicEngine({ getGraph: () => current });
    const sample = batch(1); Object.assign(sample.facts[0], { kind: 'ContactSpanBegan', causeKind: 'support', spanId: 'span-1',
      actionInstanceId: 'walk-1', anchor: { x: 41, y: 80 }, surfaceRevision: 1, observedTick: 1 });
    const [voice] = engine.processBatch(sample); expect(voice.role).to.equal('contact');
    current = { ...graph(contact, instrument('other')), revision: 2 };
    expect(engine.processBatch(batch(2, { facts: [] }))).to.be.empty;
    expect(engine.snapshot().active[0]).to.include({ voiceId: voice.voiceId, plannedPitch: 6260 });
    current = { ...graph({ ...contact, intentPlan: plan() }), revision: 3 };
    const end = engine.processBatch(batch(3, { facts: [] }));
    expect(end).to.have.length(1);
    expect(end[0]).to.include({ kind: 'end', voiceId: voice.voiceId, role: 'contact', terminationReason: 'mapping-changed' });
    expect(end[0].pitch.cents).to.equal(voice.pitch.cents);
    expect(engine.diagnostics().intentPlans.changes[0].reason).to.equal('source-or-plan-changed');
    const terminal = batch(4); Object.assign(terminal.facts[0], { kind: 'ContactSpanEnded', spanId: 'span-1' });
    expect(engine.processBatch(terminal)).to.be.empty; engine.dispose();
  });
  it('refuses cycles, implicit conversions, missing references and invalid imported fields before live publication', () => {
    const current = graph(instrument('voice')), engine = createCausalMusicEngine({ getGraph: () => current });
    engine.processBatch(batch(1)); const before = engine.snapshot();
    const invalid = [
      plan([spacing()], 'distance'), plan([spacing(), { ...scale, input: 'pitch' }]),
      plan([spacing(), { ...scale, id: 'distance' }]), plan([spacing(), { ...scale, extra: 'bad' }]),
      plan([spacing(), scale, { id: 'q', kind: 'quantize', step: 100, input: 'q' }], 'q'),
      plan([spacing(), { ...scale, id: '__proto__' }]), plan([spacing(), { ...scale, range: [0, 0] }])
    ];
    for (let i = 0; i < 128; i++) invalid.push(plan([spacing(), { ...scale, input: 'unavailable-' + i }]));
    for (const input of invalid) expect(() => engine.prepareGraph({ ...graph(instrument('voice', input)), revision: 2 })).to.throw();
    expect(() => validateCausalInstrumentGraph(graph(instrument('voice', invalid[0])))).to.throw('pixels to cents');
    expect(engine.snapshot()).to.deep.equal(before); expect(engine.processBatch(batch(2))[0].pitch.cents).to.equal(6260); engine.dispose();
  });
});
