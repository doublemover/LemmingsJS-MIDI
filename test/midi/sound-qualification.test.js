import { expect } from 'chai';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { hashData } from '../../js/core/CanonicalData.js';
import { describeNativeInstrumentEngines } from '../../js/app/midi-ui/NativeInstrumentSchema.js';
import { compileSoundContent } from '../../js/midi/content/SoundContentCompiler.js';
import { planCausalSourceRender, renderCausalOwnedTake } from '../../js/app/midi-ui/CausalOwnedRender.js';
import { createSoundQualificationPlan, createAuthoredNoteQualificationFixture, createEngineStackQualificationFixtures, requiredFixtureVoices } from '../../js/midi/qualification/SoundQualificationPlan.js';
import { measureSoundRender, compareSoundFeatures, matchSoundLevels } from '../../js/midi/qualification/SoundRenderAnalysis.js';
import { runSoundQualification } from '../../js/midi/qualification/SoundQualificationRunner.js';
import { decodeQualificationFloatWav } from '../../js/midi/qualification/SharedSoundQualificationRenderer.js';
import { createBlindSoundListeningSet, findNearDuplicateSounds, recordSoundListeningReview } from '../../js/midi/qualification/SoundListeningReview.js';
import { encodeOwnedAudioWav } from '../../js/app/midi-ui/OwnedAudioWav.js';
const sine = (gain = 0.1, phase = 0) => Float32Array.from({ length: 4800 }, (_, i) => gain * Math.sin(2 * Math.PI * 440 * i / 48000 + phase));
const fixture = async () => {
  const source = JSON.parse(await readFile(new URL('../../content/sounds/plucked-garden.json', import.meta.url), 'utf8'));
  const descriptors = await describeNativeInstrumentEngines([{ engineId: 'worklet-pluck', engineVersion: 1, artifactHash: 'a'.repeat(64) }]);
  const compiled = await compileSoundContent(source, { targets: descriptors.map(descriptor => ({ descriptor })) }), patch = compiled.prepared.patches[0];
  return createSoundQualificationPlan({ definition: patch.archivedDefinition, descriptor: descriptors[0], applicationBuildId: 'b'.repeat(64), sampleRates: [48000], includeMacroGrid: true,
    source: { packId: compiled.prepared.pack.id, packVersion: compiled.prepared.pack.version, patchIdentity: patch.definition.id + '@' + patch.definition.revision,
      contentHash: compiled.prepared.contentHash, definitionHash: patch.definitionHash, attribution: compiled.prepared.pack.attribution } });
};
const reportWith = async (metrics, source = 'first') => {
  const value = { schema: 'lemmings-sound-qualification-report/v1', source, results: [{ case: { id: 'case:0', role: 'baseline', fixtureHash: 'c'.repeat(64), sampleRate: 48000 },
    state: 'listening-pending', artifact: { path: 'case-0.wav', sha256: 'd'.repeat(64), bytes: 100 }, digitalReceipt: { state: 'technically-valid', metrics } }] };
  return { ...value, reportHash: await hashData(value) };
};
describe('source-bound sound qualification tooling', () => {
  it('measures finite PCM and flags identical/gain-only sounds without interpreting similarity as quality', async () => {
    const a = measureSoundRender([sine(), sine()], 48000, { fundamentalHz: 440 }), b = measureSoundRender([sine(0.4), sine(0.4)], 48000, { fundamentalHz: 440 });
    expect(a.nonfiniteSamples).to.equal(0); expect(a.rms).to.be.closeTo(0.1 / Math.sqrt(2), 1e-6); expect(a.spectralCentroidHz).to.be.closeTo(440, 30);
    expect(compareSoundFeatures(a, b).nearDuplicate).to.equal(true); expect(compareSoundFeatures(a, b).levelDifferenceDb).to.be.closeTo(-12.0412, 1e-3);
    const matched = matchSoundLevels(a, b); expect(matched.gainA * a.rms).to.equal(matched.gainB * b.rms);
    const swapped = await findNearDuplicateSounds([await reportWith(a), await reportWith(a, 'identical-copy')]); expect(swapped.pairs).to.have.length(1); expect(swapped.automaticRejection).to.equal(false);
  });
  it('does not erase anti-phase stereo or admit silence/nonfinite samples as a passing duplicate', () => {
    const wave = sine(), anti = Float32Array.from(wave, value => -value), measured = measureSoundRender([wave, anti], 48000, { fundamentalHz: 440 });
    expect(measured.spectralCentroidHz).to.be.closeTo(440, 30);
    const silence = measureSoundRender([new Float32Array(4800), new Float32Array(4800)], 48000); expect(compareSoundFeatures(silence, measured).status).to.equal('unsupported');
    wave[5] = NaN; anti[7] = Infinity; const failed = measureSoundRender([wave, anti], 48000); expect(failed.nonfiniteSamples).to.equal(2); expect(Number.isFinite(failed.peak)).to.equal(true);
  });
  it('measures a short off-grid transient without increasing the spectral window budget', () => {
    const burst = hz => { const samples = new Float32Array(201120); for (let index = 0; index < 512; index++) samples[2400 + index] = 0.1 * Math.sin(2 * Math.PI * hz * index / 48000); return samples; };
    const low = measureSoundRender([burst(1500)], 48000), high = measureSoundRender([burst(6000)], 48000);
    expect(low.spectralCentroidHz).to.be.closeTo(1500, 60); expect(high.spectralCentroidHz).to.be.closeTo(6000, 60);
    expect(low.spectralSlices).to.have.length(32); expect(low.spectralSlices.some(slice => slice.firstFrame <= 2400 && slice.firstFrame + 2048 >= 2912 && slice.power > 0)).to.equal(true);
    expect(low.spectralSampling.policy).to.equal('uniform-with-10ms-energy-peak-anchor-v1');
    expect(measureSoundRender([new Float32Array(20)], 48000).spectralCentroidHz).to.equal(null);
    expect(measureSoundRender([burst(1500)], 48000).normalizedFeatures.spectrum).to.deep.equal(low.normalizedFeatures.spectrum);
  });
  it('separates map refusals from broken assets and exercises actual overlapping kit limits without unowned variation', async () => {
    const source = JSON.parse(await readFile(new URL('../../content/sounds/tactile-contacts.json', import.meta.url), 'utf8'));
    const descriptors = await describeNativeInstrumentEngines(['native-sample', 'worklet-sample'].map(engineId => ({ engineId, engineVersion: 1, artifactHash: 'a'.repeat(64) })));
    const compiled = await compileSoundContent(source, { targets: descriptors.map(descriptor => ({ descriptor })) });
    for (const patch of compiled.prepared.patches) {
      const plan = await createSoundQualificationPlan({ definition: patch.archivedDefinition, descriptor: descriptors.find(d => d.engineId === patch.definition.engineId),
        applicationBuildId: 'b'.repeat(64), sampleRates: [48000], source: { patchIdentity: patch.identity, contentHash: compiled.prepared.contentHash, definitionHash: patch.definitionHash } });
      expect(plan.cases.filter(c => c.role === 'negative-sample-range')).to.have.length(12);
      expect(plan.cases.filter(c => c.role === 'baseline')).to.have.length(6);
      const negative = plan.cases.find(c => c.role === 'negative-voice-budget');
      const onsets = plan.fixtures.find(f => f.id === negative.fixtureId).revoice.intents.filter(i => i.kind === 'begin');
      expect(new Set(onsets.map(i => i.sampleKitId)).size).to.equal(patch.definition.voicePolicy.maxVoices + 1);
      expect(plan.cases.some(c => c.controls.variationAmount01 != null)).to.equal(false);
    }
  });

  it('enumerates all note/velocity/release combinations, actual macro endpoints, finite paired grids and negative/Panic/repeat cases', async () => {
    const plan = await fixture(), baseline = plan.cases.filter(value => value.role === 'baseline'); expect(baseline).to.have.length(18);
    expect(plan.coverage.missingPhysicalDensities).to.deep.equal(['sparse', 'medium', 'dense']);
    expect(plan.profile.revision).to.equal(3); expect(plan.coverage.identityVariation).to.equal('requires-recorded-fixtures');
    expect(plan.cases.some(value => value.role.startsWith('identity-'))).to.equal(false);
    expect(plan.cases.filter(value => value.role === 'macro-endpoint')).to.have.length(plan.definition.macros.length * 3);
    expect(plan.cases.filter(value => value.role === 'paired-macro-grid')).to.have.length(plan.definition.macros.length * (plan.definition.macros.length - 1) / 2 * 25);
    expect(plan.cases.some(value => value.role === 'negative-voice-budget')).to.equal(true); expect(plan.cases.some(value => value.role === 'negative-unsupported-control')).to.equal(true); expect(plan.cases.some(value => value.role === 'panic')).to.equal(true);
    expect(plan.fixtures.every(value => value.physicalTakeEvidence === false)).to.equal(true);
  });
  it('passes explicit target controls into actual shared source planning/rendering without editing immutable patch defaults', async () => {
    const plan = await fixture(), macro = plan.definition.macros.find(value => value.targets.some(target => target.parameter === 'excitationBrightness01')) || plan.definition.macros[0], source = await createAuthoredNoteQualificationFixture({ note: 60, velocity: 64, gateSeconds: 0.2 });
    const base = { definition: plan.definition, descriptor: plan.descriptor, revoice: source.revoice, sampleRate: 48000, endSeconds: source.durationSeconds }, before = await hashData(plan.definition);
    const low = await planCausalSourceRender({ ...base, targetControls: { macros: { [macro.id]: 0 }, variationAmount01: 0 } }), high = await planCausalSourceRender({ ...base, targetControls: { macros: { [macro.id]: 1 }, variationAmount01: 0 } });
    expect(macro.targets.some(target => [...low.voices.values()][0].parameters[target.parameter] !== [...high.voices.values()][0].parameters[target.parameter])).to.equal(true);
    const a = await renderCausalOwnedTake({ ...base, targetControls: { macros: { [macro.id]: 0 }, variationAmount01: 0 } }, { yieldControl: async () => {} });
    const b = await renderCausalOwnedTake({ ...base, targetControls: { macros: { [macro.id]: 1 }, variationAmount01: 0 } }, { yieldControl: async () => {} });
    const left = decodeQualificationFloatWav(a.files[0].bytes).planes[0], right = decodeQualificationFloatWav(b.files[0].bytes).planes[0]; expect(left.some((value, index) => value !== right[index])).to.equal(true);
    expect(await hashData(plan.definition)).to.equal(before);
  });
  it('uses the actual owned Panic opcode and measures its bounded final silence separately from semantic intents', async () => {
    const plan = await fixture(), source = await createAuthoredNoteQualificationFixture({ note: 60, velocity: 64, gateSeconds: 1.2 }), panicFrame = 14592;
    const result = await renderCausalOwnedTake({ definition: plan.definition, descriptor: plan.descriptor, revoice: source.revoice, sampleRate: 48000, endSeconds: source.durationSeconds, panicFrame }, { yieldControl: async () => {} });
    expect(result.manifest.panic.frame).to.equal(panicFrame); const pcm = decodeQualificationFloatWav(result.files[0].bytes);
    expect(pcm.planes.every(plane => plane.subarray(panicFrame + 256).every(value => value === 0))).to.equal(true);
    expect(result.manifest.commands.capturedBegins).to.equal(1); expect(result.manifest.commands.submitted).to.equal(2);
  });
  it('retains failed exact inputs and partial coverage when a backend is missing instead of accepting a silent fallback', async () => {
    const plan = await fixture(), saved = [];
    const report = await runSoundQualification(plan, { renderer: { render: async () => { throw new Error('OfflineAudioContext unavailable'); } }, maximumCases: 2,
      writeArtifact: async () => { throw new Error('Must not publish missing output'); }, writeCase: async value => saved.push(value) });
    expect(saved).to.have.length(2); expect(report.results.every(value => value.state === 'degraded-backend' && value.case.fixtureHash)).to.equal(true);
    expect(report.coverage.complete).to.equal(false); expect(report.coverage.omittedCaseIds.length).to.equal(plan.cases.length - 2); expect(report.acceptance.accepted).to.equal(false);
  });
  it('does not promote a diagnostic rerun to full coverage even when every selected case finishes', async () => {
    const full = await fixture(), { planHash: parentPlanHash, ...data } = full;
    const subset = { ...data, cases: data.cases.slice(0, 1), coverage: { ...data.coverage, selection: 'diagnostic-subset', parentPlanHash,
      parentCaseCount: data.cases.length, missingPhysicalDensities: [], excludedCaseIds: data.cases.slice(1).map(row => row.id) } };
    const report = await runSoundQualification({ ...subset, planHash: await hashData(subset) }, {
      renderer: { render: async () => { throw new Error('OfflineAudioContext unavailable'); } }, writeCase: async () => {}, writeArtifact: async () => {} });
    expect(report.coverage).to.include({ complete: false, completedCases: 1, parentPlanHash });
    expect(report.coverage.omittedCaseIds).to.have.length(full.cases.length - 1);
  });
  it('keeps skipped or incomplete hearing observations pending and binds reviewer history to exact package hashes', async () => {
    const value = { schema: 'lemmings-blind-sound-listening/v1', trials: [{ id: 'trial', conditions: ['headphones', 'small-speakers'], contexts: ['quiet', 'dense-ensemble'], verdicts: ['heard', 'not-heard', 'objection', 'skipped'] }] };
    const packageManifest = { ...value, packageHash: await hashData(value) }, input = { reviewer: 'reviewer-alias', timestamp: '2026-10-25T00:00:00Z', verdicts: [{ trialId: 'trial', condition: 'headphones', context: 'quiet', verdict: 'heard', notes: 'More attack detail.' }] };
    const first = await recordSoundListeningReview({ packageManifest, input }); expect(first.state).to.equal('listening-pending');
    input.verdicts = value.trials[0].conditions.flatMap(condition => value.trials[0].contexts.map(context => ({ trialId: 'trial', condition, context, verdict: 'heard', notes: '' })));
    const second = await recordSoundListeningReview({ packageManifest, previous: first, input }); expect(second.state).to.equal('listening-accepted'); expect(second.previousReviewHash).to.equal(first.reviewHash); expect(second.technicalQualificationIsSeparate).to.equal(true);
    let failure; try { await recordSoundListeningReview({ packageManifest, previous: { ...first, reviewer: 'tampered' }, input }); } catch (error) { failure = error; } expect(failure.message).to.include('not intact');
  });
  it('requires explicit scoped review for physical defaults while preserving every other technical refusal', async () => {
    const plane = sine(), interleaved = Float32Array.from({ length: plane.length * 2 }, (_, index) => plane[index >>> 1]);
    const pcm = new Uint8Array(interleaved.length * 4), view = new DataView(pcm.buffer);
    interleaved.forEach((value, index) => view.setFloat32(index * 4, value, true));
    const bytes = encodeOwnedAudioWav(pcm, plane.length, 48000, { scope: 'controlled-review-policy-fixture' });
    const value = await reportWith(measureSoundRender([plane, plane], 48000)); delete value.reportHash;
    const row = value.results[0]; row.state = 'technical-review-required'; row.digitalReceipt.state = 'requires-review'; row.digitalReceipt.findings = ['missing-qualified-physical-control-source'];
    row.admissionReceipt = { physicalSourceCoverage: { missingOnsetBindings: 1 } };
    row.artifact = { path: 'case-0.wav', sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
    const report = { ...value, reportHash: await hashData(value) }, request = right => ({ pairs: [{ reportA: report, reportB: right, caseA: 'case:0', caseB: 'case:0', intendedDifference: 'Controlled policy fixture.' }], seed: 4,
      readArtifact: async () => bytes, writeArtifact: async ({ name, bytes, sha256 }) => ({ path: name, sha256, bytes: bytes.length }) });
    await assert.rejects(() => createBlindSoundListeningSet(request(report)), /technically valid/);
    const prepared = await createBlindSoundListeningSet({ ...request(report), allowUnqualifiedPhysicalDefaults: true });
    expect(prepared.publicManifest.trials[0]).to.include({ listeningScope: 'actor-identity-with-authored-physical-defaults', bindingAcceptance: 'not-qualified-by-this-listening-package', automaticAcceptance: false });
    expect(prepared.publicManifest.trials[0].technicalCaveats).to.deep.equal(['missing-qualified-physical-control-source']);
    for (const findings of [['missing-qualified-physical-control-source', 'full-scale-or-clipped-output'], ['repeat-tolerance-exceeded']]) {
      const changed = structuredClone(value); changed.results[0].digitalReceipt.findings = findings;
      const changedReport = { ...changed, reportHash: await hashData(changed) };
      await assert.rejects(() => createBlindSoundListeningSet({ ...request(changedReport), allowUnqualifiedPhysicalDefaults: true }), /technically valid/);
    }
    const changed = structuredClone(value); changed.results[0].admissionReceipt.physicalSourceCoverage.missingOnsetBindings = 0;
    const changedReport = { ...changed, reportHash: await hashData(changed) };
    await assert.rejects(() => createBlindSoundListeningSet({ ...request(changedReport), allowUnqualifiedPhysicalDefaults: true }), /technically valid/);
  });
});

describe('engine comparison workload occupancy',()=>{
  it('counts release overlap at each sample rate and includes a shared low-density control',async()=>{
    const fixtures=await createEngineStackQualificationFixtures();
    expect(new Set(fixtures.map(item=>item.id)).size).to.equal(20);
    for (const sampleRate of [44100,48000,96000]) for (const voices of [2,16,32,64]) {
      const burst=fixtures.find(item=>item.id==='engine-stack-drum-burst-'+voices);
      expect(requiredFixtureVoices(burst,sampleRate,.04)).to.equal(voices);
      expect(requiredFixtureVoices(burst,sampleRate,.06)).to.equal(voices*2);
      expect(requiredFixtureVoices(burst,sampleRate,.6)).to.equal(voices*4);
    }
  });
});
