import { expect } from 'chai';
import { createTimeTransformOwner, defaultTimeTransform } from '../js/midi/content/TimeTransform.js';
import { createCausalRenderTiming } from '../js/app/midi-ui/CausalRenderTiming.js';
import { createSimScoreTimeline } from '../js/app/procgen/workstation/SimScoreTimeline.js';

const policy = (overrides = {}) => ({ ...defaultTimeTransform(), mode: 'attract', strength01: 1, ...overrides });
const clock = () => createSimScoreTimeline({ tickDurationMs: 10, tempoBpm: 120 });
const event = (timeline, tick, kind, id, transform, actorId = 3) => ({
  intentId: id + ':' + kind, voiceId: id, actorId, generation: 1, worldId: 'world', kind,
  timeTransformPolicy: transform, scoreTime: { ...timeline.map({ simTick: tick }), sourceTimeMs: tick * 10, sourceTickDurationMs: 10 }
});
const take = (timeline, intents) => ({ boundary: { state: { sourceTimeMs: 0 } },
  finalBoundaryState: { sourceTimeMs: 1000, timeline: { version: 1, worldId: 'world', timeline: timeline.snapshot() } }, intents });

describe('physical groove timing across live events and exported takes', () => {
  it('preserves per-actor ordering and exact zero-strength identity across the control range', () => {
    const timeline = clock();
    for (const mode of ['attract', 'ratioFold', 'swingField']) for (let step = 0; step <= 100; step++) {
      const owner = createTimeTransformOwner(), transform = policy({ mode, strength01: step / 100, causalLatencyMs: 30, ratioNumerator: 3, ratioDenominator: 2 });
      const events = [event(timeline, 19, 'begin', 'a', transform), event(timeline, 20, 'begin', 'b', null),
        event(timeline, 21, 'update', 'a', null), event(timeline, 22, 'end', 'b', null), event(timeline, 23, 'end', 'a', null)];
      let previous = 0;
      for (const intent of events) {
        const result = owner.apply(intent, intent.timeTransformPolicy, { tempoBpm: 120 });
        if (!step) expect(result.scoreTime).to.equal(intent.scoreTime);
        const scheduled = result.receipt?.scheduledSourceTimeMs ?? intent.scoreTime.sourceTimeMs;
        expect(scheduled).to.be.at.least(Math.max(previous, intent.scoreTime.sourceTimeMs)); previous = scheduled;
      }
      expect(owner.diagnostics().activeVoices).to.equal(0);
    }
  });
  it('retains held offsets across tempo changes, refusal, fresh execution and region exit', () => {
    const timeline = clock(), owner = createTimeTransformOwner();
    const scoped = policy({ scope: { kind: 'regions', regionIds: ['hall'] } });
    const first = event(timeline, 20, 'begin', 'v', scoped); first.regionInstanceId = 'hall';
    const outside = event(timeline, 20, 'begin', 'other', scoped, 9);
    expect(owner.apply(outside, scoped, { tempoBpm: 120 }).receipt).to.equal(null);
    const initial = owner.apply(first, scoped, { tempoBpm: 120 });
    expect(initial.receipt.outputDisplacementMs).to.be.closeTo(50, 1e-8);
    expect(() => owner.apply({ ...first, generation: 2 }, { ...scoped, strength01: 4 }, { tempoBpm: 120 })).to.throw('bounded');
    const saved = owner.snapshot(), fresh = createTimeTransformOwner();
    expect(fresh.restore(saved, { executionEpoch: 'resumed' }).restoredVoices).to.equal(1);
    timeline.append({ simTick: 21, tempoBpm: 60, tickDurationMs: 10 });
    const end = event(timeline, 25, 'end', 'v', null);
    for (const [instance, executionEpoch] of [[owner, 'offline'], [fresh, 'resumed']]) {
      const actual = instance.apply(end, null, { tempoBpm: 60, executionEpoch });
      expect(actual.receipt.scheduledSourceTimeMs).to.be.closeTo(300, 1e-8);
      expect(instance.diagnostics().activeVoices).to.equal(0);
    }
  });
  it('retains source precision and reports measured displacement for causal and bidirectional export', () => {
    const timeline = clock(), transform = policy();
    const intents = [event(timeline, 5, 'begin', 'a', transform), event(timeline, 6, 'end', 'a', null),
      event(timeline, 20, 'begin', 'b', transform), event(timeline, 21, 'end', 'b', null)];
    const source = take(timeline, intents), before = JSON.stringify(source);
    for (const sampleRate of [44100, 48000, 96000]) for (const [mode, times] of [
      ['literal', [50, 60, 200, 210]], ['captured-live', [50, 60, 250, 260]], ['offline-bidirectional', [0, 10, 250, 260]]
    ]) {
      const timing = createCausalRenderTiming(source, sampleRate, { timeTransformMode: mode });
      expect(intents.map(intent => timing.frameFor(intent))).to.deep.equal(times.map(ms => Math.round(ms * sampleRate / 1000)));
      if (mode !== 'literal') {
        const receipt = timing.receipt().groove;
        expect(receipt.maximumOutputDisplacementMs).to.be.closeTo(50, 1e-8);
        expect(receipt.rmsOutputDisplacementMs).to.be.closeTo(mode === 'captured-live' ? Math.sqrt(1250) : 50, 1e-8);
        expect(receipt.precisionPolicy).to.include('retained-source-tick-precision');
      }
    }
    expect(JSON.stringify(source)).to.equal(before);
  });
  it('never exposes partially transformed history on repeated inspection after refusal', () => {
    const timeline = clock(), begin = event(timeline, 20, 'begin', 'a', policy());
    const end = event(timeline, 21, 'end', 'a', null); end.scoreTime.beat = 999;
    const timing = createCausalRenderTiming(take(timeline, [begin, end]), 48000);
    expect(() => timing.coverage()).to.throw('disagrees');
    expect(() => timing.frameFor(begin)).to.throw('disagrees');
    const duplicate = createCausalRenderTiming(take(timeline, [begin, begin]), 48000);
    expect(() => duplicate.coverage()).to.throw('reuse an intent identity');
  });
});
