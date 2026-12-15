import { expect } from 'chai';
import { strict as assert } from 'node:assert';
import { hashData } from '../../js/core/CanonicalData.js';
import { summarizeGestureTakeCoverage } from '../../js/midi/content/GestureTakeCoverage.js';
import { queryGestureSounds } from '../../js/midi/content/GestureSoundQuery.js';
import { validateGestureCompatibilityReceipt } from '../../js/midi/content/GestureCompatibilityReceipt.js';

const hash = letter => letter.repeat(64);
const engineRequirement = { engineId: 'worklet-sine', engineVersion: 1, artifactHash: hash('a'), parameterSchemaHash: hash('b') };
const candidate = { identity: 'tone@1', applicationBuildId: hash('c'), name: 'Tone', packHash: hash('d'), definitionHash: hash('e'), engineRequirement,
  qualityRevision: 'worklet-sine@1', preparation: 'ready', assetBytes: 512, tags: ['bright'], requiredSourceKinds: [], capabilities: { perVoicePitch: true, releaseVelocity: false } };
const query = { schema: 'lemmings-sound-query/v1', gesture: 'short-trigger', sampleRate: 48000 };
const descriptor = async (changes = {}) => {
  const data = { schema: 'lemmings-gesture-sound-descriptor/v1', fixtureHash: hash('1'), planHash: hash('2'), reportHash: hash('3'), caseHash: hash('4'),
    patchReceipt: { ...engineRequirement, applicationBuildId: candidate.applicationBuildId, packHash: candidate.packHash, definitionHash: candidate.definitionHash,
      qualityRevision: candidate.qualityRevision, patchIdentity: candidate.identity },
    controlDomain: { role: 'baseline' }, gestureFixtureId: 'short-60', evidenceScope: 'isolated control',
    sourceDomain: { sampleRate: 48000, kind: 'authored-calibration', observedSourceKinds: [], durationSeconds: 1, gateSeconds: .04, pitchHz: 260, velocity01: .5 },
    attackMeasurements: { status: 'measured', timeToReferenceSeconds: .012, resolutionSeconds: .002, referenceWithinDeclaredGate: true },
    qualificationState: 'measured-technical-pass', findings: [], subjectiveTags: [], ...changes };
  return { ...data, descriptorHash: await hashData(data) };
};
const ask = async ({ patch = {}, options = {}, take = null, changes = {} } = {}) => (await queryGestureSounds({
  query: { ...query,...options }, candidates: [{ ...candidate,...patch }], descriptors: [await descriptor(changes)], take })).candidates[0];
const take = { takeId: 'take-A', canonicalHash: hash('7'), revision: 1, coverage: 'known-covered', initialVoices: 'empty',
  factsCovered: true, availableFactKinds: ['MotionCommitted'], retainedSourceKinds: [], controlCoverage: { complete: true },
  controlVoices: [{ id: 'actor', onset: [], continuous: [], evidence: [] }] };
describe('gesture discovery uses sampled evidence and immutable take controls', () => {
  it('requires a current build, exact revision, quality and measured gate even when tags match', async () => {
    const pass = await ask({ options: { requirePerVoicePitch: true, maximumAttackSeconds: .015 } });
    expect(pass.state).to.equal('measured-compatible');
    for (const patch of [{ applicationBuildId: hash('f') },{ identity: 'tone@2' },{ qualityRevision: 'worklet-sine@2' },
      { engineRequirement: { ...engineRequirement,artifactHash: hash('1') } }]) {
      const result = await ask({ patch,options: { authoredTags: ['bright'] } });
      expect(result.state).to.equal('unknown'); expect(result.descriptorHash).to.equal(null);
    }
    for (const options of [{ sampleRate: 96000 },{ velocity01: .2 },{ gateSeconds: .02 },{ pitchHz: 270 },{ requireChoke: true }])
      expect((await ask({ options })).state).to.equal('unknown');
    expect((await ask({ changes: { attackMeasurements: { status: 'unknown' } } })).state).to.equal('unknown');
    expect((await ask({ options: { maximumAssetBytes: 64 } })).state).to.equal('unsupported');
    expect((await ask({ options: { requireReleaseVelocity: true } })).state).to.equal('unsupported');
    expect((await ask({ take, options: { maximumAttackSeconds: .005 } })).state).to.equal('measured-failure');
    await assert.rejects(ask({ changes: { findings: ['nonfinite-output'] } }), /Contradictory/);
  });
  it('keeps a slow attack as measured counterevidence without confusing it with absent coverage', async () => {
    const attackMeasurements = { status: 'measured', sampleRate: 48000, resolutionSeconds: 0.001, timeToReferenceSeconds: 0.08,
      gateSeconds: 0.04, referenceWithinDeclaredGate: false };
    const slow = await descriptor({ attackMeasurements }), fast = await descriptor();
    const missed = await ask({ changes: { attackMeasurements } });
    expect(missed.state).to.equal('measured-failure');
    expect(missed.failedEvidence).to.deep.equal([{ descriptorHash: slow.descriptorHash, state: 'missed-query-constraint',
      constraint: 'short-gate', limitSeconds: 0.04, sampleRate: 48000, timeToReferenceSeconds: 0.08 }]);
    expect(missed.reasons.join(' ')).to.contain('exceeds the gate');
    const other = await ask({ changes: { attackMeasurements }, options: { sampleRate: 44100 } });
    expect(other.state).to.equal('unknown'); expect(other.failedEvidence).to.be.empty;
    for (const descriptors of [[slow, fast], [fast, slow]]) {
      const result = (await queryGestureSounds({ query, candidates: [candidate], descriptors })).candidates[0];
      expect(result.descriptorHash).to.equal(fast.descriptorHash);
      expect(result.failedEvidence).to.deep.equal(missed.failedEvidence);
    }
    for (const bad of [{ sampleRate: 96000 }, { gateSeconds: 0.05 }, { referenceWithinDeclaredGate: true }])
      await assert.rejects(ask({ changes: { attackMeasurements: { ...attackMeasurements, ...bad } } }), /contradicts/);
  });
  it('separates preparation from a valid sampled response without treating missing readiness as a failed measurement', async () => {
    const patch = { preparation: 'unknown' };
    expect((await ask({ patch, options: { preparedOnly: false } })).state).to.equal('measured-compatible');
    const row = await ask({ patch, options: { preparedOnly: true } });
    expect(row.state).to.equal('unknown');
    expect(row.unknown).to.deep.equal(['The candidate is not currently prepared.']);
  });
  it('keeps a short one-shot unknown for sixty seconds and refuses unavailable assets and unsupported pitch', async () => {
    expect((await ask({ options: { gesture: 'held', minimumHoldSeconds: 60 } })).state).to.equal('unknown');
    expect((await ask({ patch: { preparation: 'requirements-unavailable' } })).state).to.equal('unsupported');
    expect((await ask({ options: { requirePerVoicePitch: true }, patch: { capabilities: { perVoicePitch: false } } })).state).to.equal('unsupported');
    const other = { ...candidate, identity: 'tone@2', engineRequirement: { ...engineRequirement, engineVersion: 2 } };
    const result = await queryGestureSounds({ candidates: [other, candidate], query, descriptors: [await descriptor()] });
    expect(result.candidates.map(item => [item.identity, item.state])).to.deep.equal([['tone@1', 'measured-compatible'], ['tone@2', 'unknown']]);
  });
  it('distinguishes a retained drag from a note-only take, missing topology and a censored inspection', async () => {
    const patch = { requiredSourceKinds: ['MotionCommitted'], requiredControls: [{ sourceKind: 'MotionCommitted', payloadField: 'displacementPixels', mode: 'continuous' }] };
    expect((await ask({ patch, take })).state).to.equal('requires-reinterpretation');
    expect((await ask({ patch, take: { ...take, availableFactKinds: [] } })).state).to.equal('unsupported');
    expect((await ask({ patch: { ...patch,requiredEvidence: ['topology-binding'] },take })).state).to.equal('unknown');
    const covered = { ...take,retainedSourceKinds: ['MotionCommitted'], controlVoices: [{ ...take.controlVoices[0],continuous: ['MotionCommitted.displacementPixels'] }] };
    expect((await ask({ patch,take: covered })).state).to.equal('immutable-intent-compatible');
    expect((await ask({ patch,take: { ...covered,controlCoverage: { complete: false } } })).state).to.equal('unknown');
    expect((await ask({ patch,take: { ...covered,initialVoices: 'held' } })).state).to.equal('requires-reconstruction');
  });
  it('checks cancellation after the final asynchronous page and rejects a changed descriptor or take ID', async () => {
    let current = true;
    const input = { candidates: [candidate],query,descriptors: [await descriptor()] };
    await assert.rejects(queryGestureSounds(input,{ current: () => current, yieldControl: async () => { current = false; } }),/source changed/);
    input.descriptors[0].sourceDomain.gateSeconds = .05;
    await assert.rejects(queryGestureSounds(input),/content hash/);
    const manifest = { ...take,boundaryState: { voices: [] },coverage: {} };
    const revoice = { sourceCanonicalHash: take.canonicalHash, takeId: 'other', takeRevision: 1, intents: [{}] };
    await assert.rejects(summarizeGestureTakeCoverage({ manifest,revoice }),/exact/);
    revoice.takeId = take.takeId; current = true;
    await assert.rejects(summarizeGestureTakeCoverage({ manifest,revoice },{ current: () => current, yieldControl: async () => { current = false; } }),/changed/);
  });
  it('preserves the exact application and descriptor when a suggestion is kept', async () => {
    const result = await queryGestureSounds({ candidates: [candidate],query,descriptors: [await descriptor()],take });
    const row = result.candidates[0];
    const receipt = validateGestureCompatibilityReceipt({ schema: 'lemmings-gesture-compatibility-receipt/v1', requestHash: result.requestHash,
      descriptorHash: row.descriptorHash, state: row.state, patchReceipt: row.patchReceipt, take, explanations: row.reasons,
      scope: 'exact-query-source-and-local-report-reference;not-new-render-or-listening-acceptance' });
    expect(receipt.patchReceipt.applicationBuildId).to.equal(candidate.applicationBuildId);
    expect(receipt.take.canonicalHash).to.equal(take.canonicalHash);
  });
});
