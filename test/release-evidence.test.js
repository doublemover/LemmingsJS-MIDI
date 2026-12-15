import { expect } from 'chai';
import { evaluateReleaseReadiness, REQUIRED_SECTIONS } from '../scripts/check-release-readiness.js';
import { requireDocumentJourney, qualificationReceipt, releaseCategories, verifyLoadedBuild, verifyReleaseGate, observeIngress, observeBenchmarks } from '../scripts/ReleaseEvidence.js';

const head = 'a'.repeat(40), build = { buildId: 'b'.repeat(64), codeDigest: 'c'.repeat(64), assetDigest: 'd'.repeat(64),
  closureDigest: 'e'.repeat(64), harnessVersion: 'browser-survey-v1', identityRecipe: 'normalized-data-slot-v2-instruments' };
const evidence = () => {
  const artifacts = {}, results = Object.fromEntries(['checks', 'unit-coverage', 'browser-boundaries', 'workstation', 'workstation-results',
    'mcp-smoke', 'native-midi-codec', 'native-midi-platform', 'lifecycle-engines'].map(job => [job, { result: 'success' }]));
  const receipts = releaseCategories.map(category => {
    const bytes = artifacts[category] = Buffer.from(category + ' report');
    return qualificationReceipt(category, { head, build, timestamp: '2026-12-11T10:00:00Z', bytes, observed: { scope: 'fixture' } });
  });
  return { head, build, results, receipts, artifacts };
};

describe('desktop release qualification', () => {
  it('requires a saturated native callback probe with loss accounting, late refusal and target sanitizers', () => {
    const probe = { attempts: 16384, accepted: 8192, overflow: 8192, ordinaryNewCalls: 0, maximumNs: 500, p99Ns: 100,
      lateCallbackRefused: true, executableSha256: 'a'.repeat(64), sanitizers: ['address', 'undefined'] };
    expect(observeIngress(probe, 'linux').accepted).to.equal(8192);
    expect(observeIngress({ ...probe, sanitizers: [] }, 'win32').maximumNs).to.equal(500);
    for (const patch of [{ sanitizers: [] }, { ordinaryNewCalls: 1 }, { lateCallbackRefused: false }, { maximumNs: 99 },
      { overflow: 8191 }, { executableSha256: '' }]) expect(() => observeIngress({ ...probe, ...patch }, 'linux')).to.throw('callback evidence');
  });
  it('rejects profile reuse, a late save that revives playback and truncated or substituted take reopens', () => {
    const startup = realmId => ({ mode: 'recipe', seed: 999, speed: 2, lanes: 3, projectLanes: 3, outputs: [null, null, null],
      execution: { ...build, realmId, activeExecution: 'bound', receiptVersion: 3, binding: 'immutable-application-generation', capabilityProfile: 'browser-survey-core' } });
    const journey = { clean: startup('clean'), populated: startup('populated'), recorded: { takeId: 'take:first', sequence: 50 },
      retired: { committed: true, newWorld: true, playing: false, unchanged: true, currentId: null, replacementSeed: 1 },
      stored: { id: 'doc:original', revision: 1, seed: 999 }, reopened: { takeId: 'take:first', status: 'complete', durableSequence: 50, paused: true },
      worldSeed: 999, playing: false, output: false };
    expect(requireDocumentJourney(journey, build).reopenedSequence).to.equal(50);
    for (const patch of [{ populated: journey.clean }, { retired: { ...journey.retired, playing: true } }, { output: true },
      { reopened: { ...journey.reopened, durableSequence: 49 } }, { reopened: { ...journey.reopened, takeId: 'take:unrelated' } }])
      expect(() => requireDocumentJourney({ ...journey, ...patch }, build)).to.throw('Release evidence');
  });
  it('requires every job and capability independently of checklist syntax', () => {
    const markdown = REQUIRED_SECTIONS.map(name => '## ' + name + '\n- [x] reviewed').join('\n');
    expect(evaluateReleaseReadiness(markdown).ok).to.equal(true);
    expect(() => verifyReleaseGate({ head, build, results: {}, receipts: [], artifacts: {} })).to.throw('did not pass');
    expect(verifyReleaseGate(evidence())).to.equal(true);
    for (const category of releaseCategories) {
      const missing = evidence(); missing.receipts = missing.receipts.filter(row => row.category !== category);
      expect(() => verifyReleaseGate(missing)).to.throw('missing');
    }
    for (const status of ['not-run', 'blocked', 'unsupported', 'failed']) {
      const result = evidence(); result.receipts[0].status = status;
      expect(() => verifyReleaseGate(result)).to.throw('workstation');
    }
  });
  it('rejects source substitution, edited artifacts, invented backend claims and a missing workstation cohort', () => {
    for (const [field, value] of [['revision', 'f'.repeat(40)], ['assetDigest', 'f'.repeat(64)], ['buildId', '0'.repeat(64)],
      ['backend', 'native-gpu'], ['command', 'only-unit-tests'], ['timestamp', 'never']]) {
      const result = evidence(); result.receipts[0][field] = value;
      expect(() => verifyReleaseGate(result), field).to.throw('workstation');
    }
    const changed = evidence(); changed.artifacts.audio[0] ^= 1;
    expect(() => verifyReleaseGate(changed)).to.throw('artifact');
    const skipped = evidence(); delete skipped.results.workstation;
    expect(() => verifyReleaseGate(skipped)).to.throw('workstation did not pass');
  });
  it('requires the identity of the loaded realm and refuses a different asset or execution profile', () => {
    const loaded = { ...build, activeExecution: 'bound', binding: 'immutable-application-generation', realmId: 'loaded', receiptVersion: 3, capabilityProfile: 'browser-survey-core' };
    verifyLoadedBuild(loaded, build, 'browser-survey-core');
    for (const bad of [{ realmId: null }, { activeExecution: 'unbound' }, { codeDigest: '9'.repeat(64) },
      { assetDigest: '1'.repeat(64) }, { capabilityProfile: 'browser-background-jobs' }])
      expect(() => verifyLoadedBuild({ ...loaded, ...bad }, build, 'browser-survey-core')).to.throw('executing application');
    expect(() => observeBenchmarks({ ok: true, profile: 'smoke', results: {}, thresholds: {} })).to.throw();
  });
});
