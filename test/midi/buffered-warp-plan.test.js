import { expect } from 'chai';
import { createResourceBudget } from '../../js/app/resources/ResourceBudget.js';
import { createBufferedWarpVoice } from '../../js/app/resources/BufferedWarpVoice.js';
import { prepareBufferedWarpPlan, validateBufferedWarpPlan, warpPreparationBoundary, mapWarpSourceFrame } from '../../js/midi/content/BufferedWarpPlan.js';
import { createWarpSegmentQueue } from '../../js/app/midi-ui/WarpSegmentQueue.js';

const h = value => value.repeat(64), plan = () => ({ schema: 'lemmings-buffered-warp-plan/v1', assetHash: h('a'), sourceRate: 44100, sourceFrames: 441000, sourceFrameRegion: [100, 441000], outputRate: 48000, rootPitch: { cents: 6000, referenceHz: 440 }, rateRatio: 0.75, pitchRatio: 2, formantPolicy: 'shift-with-pitch', loop: null, seekPolicy: 'reset-and-deterministic-preroll',
  algorithm: { id: 'fixture-owned-core', revision: 'fixture-v1', artifactHashes: [h('b'), h('c')], configurationHash: h('d'), preparedRate: 48000, inputLatencyFrames: 256, outputLatencyFrames: 128, requiredPreparationLeadFrames: 1024, restoration: 'deterministicPreroll', qualification: 'unqualified' } });
const setup = (overrides = {}) => { let sequence = 0; const identity = { voiceId: 'actor-a', onsetId: 'actual-contact-a', generation: 3, epoch: 'execution-a' }, queue = createWarpSegmentQueue({ plan: plan(), ...identity, onsetOutputFrame: 96000, ...overrides }); return { queue, identity, update: segment => queue.upsert(segment, { ...identity, sequence: ++sequence }), cancel: frame => queue.cancelFrom(frame, { ...identity, sequence: ++sequence }) }; };

describe('buffered warp coordinate plans and canonical committed prefixes (DSP qualification pending)', () => {
  it('resets a seek on the exact chunk boundary and flushes finite input once without an explicit end', async () => {
    const raw = { ...plan(), sourceRate: 48000, rateRatio: 1, sourceFrameRegion: [100, 1100] };
    const configuration = { outputLatencyFrames: 128, inputLatencyFrames: 256, bufferFrames: 512 };
    const calls = [], chunks = [], budget = createResourceBudget();
    const core = { configuration, configurationHash: h('d'), resetSpectralHistory() { calls.push('reset'); }, flush() {} };
    const history = { configuration, configurationHash: core.configurationHash, plan: validateBufferedWarpPlan(raw),
      process(_, sourceFrame) { calls.push(sourceFrame); } };
    const { identity } = setup();
    const voice = createBufferedWarpVoice({ core, history, ...identity, onsetOutputFrame: 1024, preparedAtOutputFrame: 0,
      resourceBudget: budget, publish: chunk => { chunks.push(chunk.terminal); return { accepted: true }; } });
    try {
      for (const [sequence, segment] of [[1, { outputFrame: 1024 }], [2, { outputFrame: 1152, sourceFrame: 972 }], [3, { outputFrame: 1281, sourceFrame: 100 }]])
        voice.schedule({ ...segment, active: true }, { ...identity, sequence });
      for (let i = 0; i < 5; i++) await voice.processChunk();
      expect(calls).to.deep.equal(['reset', 228, 'reset', 1100]);
      expect(chunks).to.deep.equal([false, false, false, false, true]);
      expect(voice.diagnostics()).to.include({ bodyOutputFrames: 256, tailFrames: 384, historyResets: 2 });
      expect(voice.diagnostics().schedule.ended).to.equal(true);
    } finally { voice.dispose({ producerRetired: true }); }
    expect(budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('binds source/output rates, root, independent pitch/rate and actual artifact/configuration identities', async () => {
    const original = plan(), result = await prepareBufferedWarpPlan(original), hash = result.planHash; expect(result.plan.sourceRate).to.equal(44100); expect(result.plan.algorithm.preparedRate).to.equal(48000); expect(result.backendEvidence).to.include('not-established'); original.rootPitch.cents = 7200; expect(result.plan.rootPitch.cents).to.equal(6000); expect((await prepareBufferedWarpPlan(original)).planHash).not.to.equal(hash); expect(result.plan.algorithm.qualification).to.equal('unqualified');
  });
  it('reports missed preparation without moving the target onset or claiming device delay', () => {
    const value = plan(), ready = warpPreparationBoundary(value, { preparedAtOutputFrame: 1000, targetOutputFrame: 2024 }), late = warpPreparationBoundary(value, { preparedAtOutputFrame: 1001, targetOutputFrame: 2024 }); expect(ready.status).to.equal('prepared-in-domain'); expect(late).to.include({ status: 'missed-preparation-deadline', targetOutputFrame: 2024, attackRetimed: false, inputLatencyFrames: 256, outputLatencyFrames: 128 }); expect(late.deviceLatency).to.include('separate');
  });
  it('keeps the inactive prefix and rebuilds source position after out-of-order target insertion', () => {
    const f = setup(); f.update({ outputFrame: 144000, active: true, rateRatio: 1.5 }); f.update({ outputFrame: 120000, active: true, rateRatio: 1 }); expect(() => f.queue.at(168000)).to.throw('missing physical onset'); f.update({ outputFrame: 96000, active: true }); expect(f.queue.at(95999)).to.include({ active: false, sourceFrame: 100 }); expect(f.queue.at(144000)).to.include({ sourceFrame: 38687.5, pitchRatio: 2 }); expect(f.queue.at(168000).sourceFrame).to.equal(71762.5);
    const publication = f.queue.prepareCommit(168000); expect(publication.segments.map(segment => segment.outputFrame)).to.deep.equal([96000, 120000, 144000]); expect(publication.initialState.active).to.equal(false); expect(publication.inactiveUntilOutputFrame).to.equal(96000); expect(publication.finalLifecycle).to.deep.equal({ begun: true, ended: false });
  });
  it('replaces same-frame automation without pruning unrelated future segments and rejects older canonical updates', () => {
    const f = setup(); f.update({ outputFrame: 96000, active: true }); f.update({ outputFrame: 120000, active: true, rateRatio: 1 }); f.update({ outputFrame: 144000, active: true, pitchRatio: 0.5 }); f.update({ outputFrame: 120000, active: true, rateRatio: 1.5 }); expect(f.queue.at(144000)).to.include({ sourceFrame: 49712.5, pitchRatio: 0.5 }); expect(f.queue.upsert({ outputFrame: 120000, active: true, rateRatio: 0.75 }, { ...f.identity, sequence: 2 }).status).to.equal('stale-command'); expect(f.queue.prepareCommit(150000).segments).to.have.length(3);
  });
  it('freezes pending/committed prefixes, permits future edits and acknowledges only the exact publication', () => {
    const f = setup(); f.update({ outputFrame: 96000, active: true }); const first = f.queue.prepareCommit(110000); expect(() => f.update({ outputFrame: 100000, active: false })).to.throw('pending prefix'); f.update({ outputFrame: 120000, active: true, rateRatio: 1 }); expect(() => f.queue.acknowledge(structuredClone(first))).to.throw('exact pending'); expect(f.queue.acknowledge(first)).to.include({ status: 'committed', frontier: 110000 }); expect(() => f.update({ outputFrame: 110000, active: false })).to.throw('committed or pending'); const second = f.queue.prepareCommit(130000); expect(second.segments.map(segment => segment.outputFrame)).to.deep.equal([120000]); expect(second.initialState.outputFrame).to.equal(110000); expect(second.initialState.sourceFrame).to.equal(9746.875); expect(second.finalState.sourceFrame).to.equal(25825); f.queue.acknowledge(second); expect(f.queue.diagnostics()).to.include({ commands: 0, begun: true, ended: false });
  });
  it('retains unknown publication identity and cannot unlock its prefix by discarding local state', () => {
    const f = setup(); f.update({ outputFrame: 96000, active: true }); const publication = f.queue.prepareCommit(110000); expect(f.queue.retainUnknown(publication).unknownPublication).to.equal(true); expect(() => f.queue.rejectUnpublished(publication)).to.throw('unknown'); expect(() => f.queue.at(120000)).to.throw('unknown'); expect(f.queue.invalidate()).to.include({ retired: true, unknownPublication: true, pendingThroughOutputFrame: 110000 }); expect(f.queue.diagnostics().producerRetirement).to.include('not-established');
  });
  it('supports known-unpublished retry, cancellation and stop before first output without resurrecting a source', () => {
    const f = setup(); f.update({ outputFrame: 96000, active: true }); f.update({ outputFrame: 120000, active: true, rateRatio: 1.5 }); const publication = f.queue.prepareCommit(130000); f.queue.rejectUnpublished(publication); expect(f.cancel(96000).removed).to.equal(2); f.update({ outputFrame: 95000, active: false }); expect(f.queue.at(130000)).to.include({ active: false, sourceFrame: 100 }); f.update({ outputFrame: 144000, active: true }); expect(() => f.queue.prepareCommit(150000)).to.throw('revive');
  });
  it('keeps explicit seeks and loop resets in source-rate coordinates across committed anchors', () => {
    const raw = plan(); raw.sourceRate = raw.outputRate = 48000; raw.sourceFrames = 200; raw.sourceFrameRegion = [100, 200]; raw.loop = { firstSourceFrame: 120, endSourceFrame: 140, historyPolicy: 'reset-and-deterministic-preroll' }; raw.rateRatio = 1.5; const f = setup({ plan: raw, onsetOutputFrame: 0 }); f.update({ outputFrame: 0, active: true }); expect(f.queue.at(27)).to.include({ sourceFrame: 120.5, loopIteration: 1 }); const publication = f.queue.prepareCommit(27); f.queue.acknowledge(publication); expect(f.queue.at(40)).to.include({ sourceFrame: 120, loopIteration: 2 }); f.update({ outputFrame: 41, active: true, sourceFrame: 130 }); expect(f.queue.at(41)).to.include({ sourceFrame: 130, loopIteration: 0, historyPolicy: 'reset-and-deterministic-preroll' });
  });
  it('closes a finite region at its exclusive end without reading out-of-region audio', () => {
    const raw = plan(); raw.sourceFrames = 200; raw.sourceFrameRegion = [100, 200]; const f = setup({ plan: raw, onsetOutputFrame: 0 }); f.update({ outputFrame: 0, active: true }); expect(f.queue.at(1000)).to.include({ sourceFrame: 200, active: false, boundary: 'exclusive-region-end;no-read' }); const admitted = validateBufferedWarpPlan(raw); expect(() => mapWarpSourceFrame(admitted, { outputFrame: 0, sourceFrame: Infinity, active: true, rateRatio: 1, pitchRatio: 1 }, 1)).to.throw('mapping state');
  });
  it('rejects stale owners, unqualified control domains, unavailable rate conversion and over-capacity queues', () => {
    const f = setup({ capacity: 2 }); expect(f.queue.upsert({ outputFrame: 96000, active: true }, { ...f.identity, epoch: 'old', sequence: 1 }).status).to.equal('stale-source'); f.update({ outputFrame: 96000, active: true }); f.update({ outputFrame: 120000, active: true }); expect(() => f.update({ outputFrame: 130000, active: true })).to.throw('capacity'); expect(() => f.update({ outputFrame: 120000, active: true, rateRatio: -1 })).to.throw('positive');
    for (const change of [{ rateRatio: 0 }, { rateRatio: -1 }, { pitchRatio: 4 }, { formantPolicy: 'dynamic' }, { sourceFrameRegion: [0, 500000] }, { algorithm: { ...plan().algorithm, preparedRate: 44100 } }]) expect(() => validateBufferedWarpPlan({ ...plan(), ...change })).to.throw();
  });
});
