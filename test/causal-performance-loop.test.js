import { expect } from 'chai';
import { compilePerformanceLoop, runPerformanceLoop } from '../js/app/procgen/workstation/CausalPerformanceLoop.js';
import { createResourceBudget } from '../js/app/resources/ResourceBudget.js';
import { createForegroundAuditionOwner } from '../js/app/midi-ui/ForegroundAuditionOwner.js';

const fixture = () => {
  const manifest = { takeId: 'take:one', takeName: 'Gate', revision: 3, complete: true, canonicalHash: 'abc', durableSequence: 6,
    coverage: { sourceRange: { firstTick: 1, lastTick: 3 }, gaps: [] }, boundaryState: { voices: [] } };
  const records = [1, 2, 3].flatMap(tick => {
    const batchId = 'b:' + tick, generation = 1;
    const intent = { generation, kind: tick === 1 ? 'begin' : 'update', voiceId: 'held', actorId: 9,
      pitch: { cents: 6400 }, sourceEventIds: ['cross:' + tick], scoreTime: { simTick: tick }, expression: { pressure01: tick / 4 } };
    return [{ tick, generation, sequence: tick * 2 - 1, kind: 'physical-batch',
      payload: { tick, generation, batchId, sourceTimeMs: tick * 20, tickDurationMs: 20, completeness: { status: 'complete' } } },
    { tick, generation, sequence: tick * 2, kind: 'musical-intents', payload: { batchId, intents: [intent] } }];
  });
  return { manifest, records, executionEpoch: 'test-loop', iterations: 100 };
};

describe('bounded physical performance loops', () => {
  for (const heldVoicePolicy of ['release', 'carry', 'retrigger']) it('reconciles 100 iterations under ' + heldVoicePolicy, () => {
    const f = fixture(), before = JSON.stringify(f), plan = compilePerformanceLoop({ ...f, heldVoicePolicy });
    const active = new Set(), all = new Set();
    for (let i = 0; i < 100; i++) {
      const events = plan.iteration(i);
      for (const event of events) {
        expect(event.iterationEpoch).to.equal('test-loop:' + i); expect(event.source.actorId).to.equal(9);
        if (event.kind === 'begin') {
          expect(event.atMs).to.equal(heldVoicePolicy === 'retrigger' && i ? 0 : 20);
          expect(all.has(event.voiceId)).to.equal(false); all.add(event.voiceId); active.add(event.voiceId);
        } else {
          expect(active.has(event.voiceId)).to.equal(true);
          if (event.kind === 'end') active.delete(event.voiceId);
        }
      }
      expect(active.size).to.equal(heldVoicePolicy === 'carry' && i < 99 ? 1 : 0);
    }
    expect(all.size).to.equal(heldVoicePolicy === 'carry' ? 1 : 100); expect(JSON.stringify(f)).to.equal(before);
  });
  it('reverses recorded contours without inverse world execution and refuses split boundaries or missing history', () => {
    const f = fixture(), plan = compilePerformanceLoop({ ...f, reverse: true });
    expect(plan.description).to.include({ mode: 'eventTape', transformed: true });
    expect(plan.iteration(0).map(e => [e.kind, e.atMs, e.expression?.pressure01])).to.deep.equal([
      ['begin', 0, 0.75], ['update', 0, 0.5], ['update', 20, 0.25], ['end', 40, undefined]]);
    expect(() => compilePerformanceLoop({ ...f, reverse: true, mode: 'resimulate' })).to.throw();
    expect(() => compilePerformanceLoop({ ...f, firstTick: 2 })).to.throw('earlier start');
    expect(() => compilePerformanceLoop({ ...f, records: f.records.slice(0, 5) })).to.throw();
    f.manifest.coverage.gaps.push({ kind: 'physical-facts', firstTick: 1, lastTick: 1 });
    expect(() => compilePerformanceLoop(f)).to.throw('continuous');
  });
  for (const mode of ['eventTape', 'resimulate']) it('owns cancellation and fences failed comparisons before cue in ' + mode, async () => {
    const { records, manifest } = fixture(), controller = new AbortController(), leases = createForegroundAuditionOwner();
    const budget = createResourceBudget(), context = { currentTime: 0, sampleRate: 48000, state: 'running' };
    let acquired = 0, comparisons = 0, disposed = 0;
    const voices = new Set(['live-owner']);
    const audio = { getMonitorRouteState: () => ({ mode: 'rehearsal', state: 'ready', revision: 1 }), getAudioContext: () => context,
      acquireAudition: options => { acquired++; return leases.acquire(options); },
      createSession: () => ({ enable: async () => true, dispose() { disposed++; voices.delete('test:0:0'); },
        createInstrumentBackend: () => ({ prepare: () => ({ status: 'ready' }), renewExecutionLease: () => ({ status: 'accepted' }),
          begin(event) { voices.add(event.voiceId); controller.abort(new Error('Stop loop')); return { status: 'accepted' }; } }) }) };
    const runtime = { reperform: async () => { comparisons++; return { receipt: { compatibilityMatch: false } }; } };
    const journal = { verify: async () => ({ revision: 3, canonicalHash: 'abc', verifiedThroughSequence: 6 }), query: async () => ({ records }) };
    let error;
    try { await runPerformanceLoop({ journal, manifest, audio, runtime, controller, resourceBudget: budget, onProgress() { context.currentTime = 0.1; },
      options: { mode, executionEpoch: 'test' } }); } catch (caught) { error = caught; }
    expect(error.message).to.include(mode === 'resimulate' ? 'comparison failed' : 'Stop loop');
    expect(comparisons).to.equal(mode === 'resimulate' ? 1 : 0); expect(acquired).to.equal(1 - comparisons); expect(disposed).to.equal(acquired);
    expect([...voices]).to.deep.equal(['live-owner']); expect(leases.state().acceptedSources).to.equal(0);
    expect(budget.diagnostics().accountedBytes).to.equal(0);
  });
});
