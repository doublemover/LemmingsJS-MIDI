import { expect } from 'chai';
import { createSoundRealizationAdmission } from '../../js/app/midi-ui/SoundRealizationAdmission.js';
import { createLaneInstrumentPreparation } from '../../js/app/midi-ui/LaneInstrumentPreparation.js';
import { SOUND_REALIZATION_SCHEMA } from '../../js/midi/content/SoundRealizationProfiles.js';
import { createResourceBudget } from '../../js/app/resources/ResourceBudget.js';

const profile = (id, character, fallbackProfileId = null) => ({ id, definitionHash: character.repeat(64), fallbackProfileId,
  engineRequirement: { artifactHash: 'e'.repeat(64) } });
const full = profile('full', 'a', 'compact'), compact = profile('compact', 'b');
const group = { schema: SOUND_REALIZATION_SCHEMA, id: 'room', profiles: [full, compact],
  transitions: [['full', 'compact'], ['compact', 'full']].map(([from, to]) => ({ from, to, boundary: 'next-onset-only', overlapPolicy: 'old-tail-plus-new-charged-separately' })) };
const deferred = () => { let resolve; const completion = new Promise(done => { resolve = done; }); return { resolve, completion }; };
const clock = (contextEpoch, audioFrame) => ({ contextEpoch, audioFrame, sampleRate: 48000, underrunEvents: 0, deadlineUtilization01: 0.9 });
const qualifyAutomatic = ({ profile, contextEpoch, sampleRate }) => ({ contextEpoch, sampleRate, definitionHash: profile.definitionHash,
  engineArtifactHash: profile.engineRequirement.artifactHash, measurementId: 'fixture', automaticAdmission: true });

describe('authored profile ownership through asynchronous preparation', () => {
  it('retires a measured downgrade if the audio context changes before commit', async () => {
    const started = deferred(), wait = deferred(), calls = [];
    const admission = createSoundRealizationAdmission({ pressureSamples: 1, cooldownSeconds: 1, qualifyAutomatic,
      prepare: async ({ signal }) => { started.resolve(signal); await wait.completion;
        return { commit() { calls.push('commit'); }, accept() { calls.push('accept'); }, release() { calls.push('release'); } };
      } });
    await admission.request('lane', group, 'full', { effectiveProfileId: 'full', automatic: true });
    admission.observe(clock(1, 0)); const request = admission.observe(clock(1, 48000));
    expect(request.status).to.equal('preparing');
    const signal = await started.completion; admission.observe(clock(2, 0)); expect(signal.aborted).to.equal(true);
    wait.resolve();
    expect((await request.completion.catch(error => error)).code).to.equal('realization-clock-changed');
    expect(calls).to.deep.equal(['release']);
    expect(admission.state('lane')).to.include({ effectiveProfileId: 'full', effectiveDefinitionHash: full.definitionHash, state: 'active' });
    await admission.dispose().completion;
  });
  it('keeps an admitted hash when its replacement fails and surfaces uncertain cleanup', async () => {
    const budget = createResourceBudget();
    const admission = createSoundRealizationAdmission({ resourceBudget: budget, prepare: async () => ({
      validateCommit() { throw new Error('withdrawn'); }, async release() { throw new Error('unconfirmed'); }
    }) });
    const error = await admission.request('lane', group, 'full', { effectiveProfileId: 'compact' }).catch(value => value);
    expect(error.code).to.equal('retirement-unknown');
    expect(admission.state('lane')).to.include({ effectiveProfileId: 'compact', effectiveDefinitionHash: compact.definitionHash });
    const receipt = admission.dispose(); await receipt.completion;
    expect(receipt.outcome).to.equal('partial'); expect(budget.diagnostics().accountedBytes).to.be.greaterThan(0);
  });
  it('aborts a stale inventory read and releases a cleared assignment even when its lane remains', async () => {
    const borrowed = deferred(), read = deferred(), releases = [];
    const reference = { packHash: 'c'.repeat(64), definitionHash: full.definitionHash };
    let lane = { id: 'lane', instrumentRef: reference, soundQualityPolicy: 'adaptive' }, reads = 0;
    const provider = { async borrowRealizations() {
      const id = ++reads;
      if (id === 1) { borrowed.resolve(); await read.completion; }
      return { value: { group }, release: () => releases.push(id) };
    } };
    const owner = createLaneInstrumentPreparation({ session: { createInstrumentBackend() {} }, routed: { assign() {}, unassign() {} },
      getCatalog: async () => ({ descriptors: [] }), getMaterialProvider: () => provider, getLane: () => lane });
    const stale = owner.synchronizeRealization(lane.id).catch(error => error);
    await borrowed.completion;
    expect((await owner.synchronizeRealization(lane.id)).effectiveProfileId).to.equal('full');
    read.resolve(); expect((await stale).name).to.equal('AbortError'); expect(releases).to.deep.equal([1]);
    expect(owner.needsRealizationObservation()).to.equal(true);
    lane = { ...lane, instrumentRef: null };
    await owner.synchronize([lane]); await owner.dispose().completion;
    expect(releases).to.deep.equal([1, 2]); expect(owner.needsRealizationObservation()).to.equal(false);
  });
});
