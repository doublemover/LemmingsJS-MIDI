import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { qualifyWorkstationResults } from './BrowserTestCatalog.js';
import { qualifyLifecycleEngineResults } from './LifecycleEngineResults.js';
import { qualifyAudioProfileReport } from './qualify-audio-profiles.mjs';
import { createNativeMidiCodecCorpus } from './NativeMidiCodecCorpus.js';
import { evaluateSmokeResults } from './bench-smoke.js';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const requireEvidence = (ok, message) => { if (!ok) throw new Error('Release evidence: ' + message); };
const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const caseKey = row => JSON.stringify([row.file, row.line, row.title, row.tags]);
const jobs = ['checks', 'unit-coverage', 'browser-boundaries', 'workstation', 'workstation-results', 'mcp-smoke', 'native-midi-codec', 'native-midi-platform', 'lifecycle-engines'];
export const releaseCategories = Object.freeze(['workstation', 'runtime', 'delivery', 'lifecycle', 'audio', 'performance', 'codec-linux', 'codec-win32']);
export function verifyReleaseGate({ head, build, results, receipts, artifacts }) {
  requireEvidence(/^[a-f0-9]{40}$/.test(head) && hash(build?.buildId) && hash(build.assetDigest) && hash(build.codeDigest) && hash(build.closureDigest), 'invalid source or build identity');
  for (const job of jobs) requireEvidence(results?.[job]?.result === 'success', job + ' did not pass');
  requireEvidence(Array.isArray(receipts) && receipts.length === releaseCategories.length, 'missing or extra receipt');
  for (const category of releaseCategories) {
    const row = receipts.find(item => item.category === category);
    requireEvidence(row?.schema === 'lemmings-qualification-receipt/v1' && row.status === 'passed', category + ' is missing or did not pass');
    requireEvidence(row.revision === head && row.buildId === build.buildId && row.assetDigest === build.assetDigest, category + ' has stale source, build or assets');
    requireEvidence(row.backend === backends[category] && row.command === commands[category] && row.fixtureVersion === 1, category + ' backend or fixture mismatch');
    requireEvidence(Number.isFinite(Date.parse(row.timestamp)) && hash(row.artifactSha256) && artifacts[category] && sha(artifacts[category]) === row.artifactSha256, category + ' artifact or timestamp mismatch');
  }
  return true;
}
const backends = { workstation: 'chromium-desktop', runtime: 'immutable-browser', delivery: 'chromium-origin-private',
  lifecycle: 'canvas2d_main_thread', audio: 'pulseaudio-null-sink', performance: 'browser-smoke',
  'codec-linux': 'linux', 'codec-win32': 'win32' };
const commands = { workstation: 'check-browser-results.js --smoke', runtime: 'authored-durable-tape-128', delivery: 'playwright-origin-private-file-delivery',
  lifecycle: 'test-e2e:lifecycle', audio: 'qualify:audio-profiles', performance: 'bench-smoke',
  'codec-linux': 'qualify:native-midi-codec', 'codec-win32': 'qualify:native-midi-codec' };
export function qualificationReceipt(category, { head, build, timestamp, bytes, observed }) {
  requireEvidence(releaseCategories.includes(category), 'unknown feature profile');
  return { schema: 'lemmings-qualification-receipt/v1', category, status: 'passed', revision: head,
    buildId: build.buildId, assetDigest: build.assetDigest, backend: backends[category], command: commands[category],
    fixtureVersion: 1, timestamp, artifactSha256: sha(bytes), observed };
}
export function verifyLoadedBuild(actual, expected, profile) {
  requireEvidence(actual?.activeExecution === 'bound' && actual.receiptVersion === 3 && actual.binding === 'immutable-application-generation' &&
    actual.capabilityProfile === profile && typeof actual.realmId === 'string' && actual.realmId.length > 0 &&
    ['buildId', 'codeDigest', 'closureDigest', 'assetDigest', 'identityRecipe', 'harnessVersion'].every(key => actual[key] === expected[key]),
  'the executing application does not match the required build, assets or capability');
}
function attachment(report, file, name) {
  const found = [];
  const visit = suite => {
    for (const spec of suite.specs || []) if (spec.file === file) for (const test of spec.tests || []) {
      if (test.projectName !== 'workstation' || test.results?.at(-1)?.status !== 'passed') continue;
      for (const item of test.results.at(-1).attachments || []) if (item.name === name) found.push(item);
    }
    for (const child of suite.suites || []) visit(child);
  };
  for (const suite of report.suites) visit(suite);
  requireEvidence(found.length === 1 && found[0].contentType === 'application/json' && typeof found[0].body === 'string' && found[0].body.length <= 4 * 1048576, 'missing or ambiguous ' + name);
  return JSON.parse(Buffer.from(found[0].body, 'base64'));
}
export function requireDocumentJourney(journey, build) {
  const { clean, populated, recorded, retired, stored, reopened } = journey;
  for (const startup of [clean, populated]) {
    verifyLoadedBuild(startup?.execution, build, 'browser-survey-core');
    requireEvidence(startup.mode === 'recipe' && startup.lanes === 3 && startup.projectLanes === 3 && startup.seed === 999 && startup.speed === 2 &&
      isDeepStrictEqual(startup.outputs, [null, null, null]), 'startup recipe changed under stored preferences');
  }
  requireEvidence(clean.execution.realmId !== populated.execution.realmId, 'startup profiles reused one realm');
  requireEvidence(retired?.committed === true && retired.newWorld === true && retired.playing === false && retired.unchanged === true &&
    retired.currentId === null && Number.isSafeInteger(retired.replacementSeed) && retired.replacementSeed !== clean.seed &&
    stored?.id?.startsWith('doc:') && stored.revision === 1 && stored.seed === clean.seed, 'late save did not preserve the new paused document');
  requireEvidence(recorded?.takeId?.startsWith('take:') && Number.isSafeInteger(recorded.sequence) && recorded.sequence >= 48 &&
    reopened?.takeId === recorded.takeId && reopened.durableSequence === recorded.sequence && reopened.status === 'complete' &&
    reopened.paused === true && journey.worldSeed === clean.seed && journey.playing === false && journey.output === false, 'recorded take was not reopened paused at its durable prefix');
  return { cleanAndPopulated: true, priorSaveRevision: stored.revision, reopenedSequence: reopened.durableSequence };
}

export function observeBrowserRelease({ selection, shards, report, summary, reportBytes, build, head }) {
  const result = qualifyWorkstationResults(report);
  requireEvidence(selection.source.head === head && selection.source.dirty === false && summary.mode === 'smoke' && summary.reportSha256 === sha(reportBytes) &&
    isDeepStrictEqual(summary.source, selection.source) && result.passed === summary.passed && !result.skipped.length &&
    isDeepStrictEqual(result.categories, summary.categories) && isDeepStrictEqual(selection.smoke.map(caseKey).sort(), result.cases.map(caseKey).sort()), 'workstation selection, source or report mismatch');
  requireEvidence(shards.length > 0 && shards.every(item => isDeepStrictEqual(item.source, selection.source) && isDeepStrictEqual(item.smoke, selection.smoke)), 'cohort source or selection mismatch');
  const documentJourney = requireDocumentJourney(attachment(report, 'procgen-workstation-release-journey.spec.js', 'release-document-journey'), build);
  const tape = attachment(report, 'procgen-workstation-authored-tape.spec.js', commands.runtime);
  const durable = attachment(report, 'procgen-workstation-durable-tape.spec.js', 'durable-physical-tape-64');
  const soak = attachment(report, 'procgen-workstation-soak-probe.spec.js', 'completed-work-soak-receipt');
  const delivery = attachment(report, 'procgen-workstation-export-ownership.spec.js', commands.delivery);
  for (const identity of [tape.sourceVersions.applicationExecution, tape.full.executionIdentity, durable.first.executionIdentity, soak.environment.executionIdentity])
    verifyLoadedBuild(identity, build, 'browser-survey-core');
  verifyLoadedBuild(delivery.saved.preparationReceipt.executionIdentity, build, 'browser-background-jobs');
  requireEvidence(tape.ticks === 128 && tape.full.comparedBatches === tape.ticks && tape.full.executionBinding.status === 'matched' &&
    tape.sourceUnchanged && tape.liveProjectUnchanged && tape.realIndexedDbReopen && hash(tape.expectedHash) && tape.full.actualContinuationHash === tape.expectedHash &&
    tape.full.sourceCanonicalHash === tape.parentCanonicalHash && durable.ticks === 64 && durable.offlineReopen && durable.sourceUnchanged &&
    durable.parentComplete && durable.durableSequence === durable.admittedSequence, 'incomplete durable replay or reopen');
  const { measurement, environment } = soak;
  requireEvidence(soak.schema === 'lemmings-procgen-soak/v2' && soak.source.revision === head && soak.source.dirtyDiffSha256 === sha('') &&
    measurement.completedTicks > 0 && measurement.failedSteps === 0 && measurement.observedStepCalls === measurement.worldTickDelta &&
    measurement.rafIntervalMs.samples > 0 && Number.isFinite(measurement.rafIntervalMs.p99) && environment.viewport.width >= 1920 && environment.viewport.height >= 1080,
  'unbound or incomplete completed-work measurement');
  const { before, canceled, saved } = delivery;
  requireEvidence(canceled.delivery.state === 'canceled' && canceled.delivery.bytesWritten === 0 && saved.delivery.state === 'close-acknowledged' &&
    saved.delivery.evidence === 'writable-close-resolved' && saved.delivery.nativeRetirement === 'released' &&
    saved.delivery.artifactId === before.artifact.artifactId && saved.delivery.bytesWritten === before.artifact.byteLength &&
    saved.bytes.length === before.artifact.byteLength && sha(Buffer.from(saved.bytes)) === before.artifact.sha256 &&
    saved.artifact.sha256 === before.artifact.sha256 && saved.sameWorld, 'file preparation did not establish exact writable delivery');
  return {
    workstation: { passed: result.passed, categories: result.categories, cohorts: shards.length, browser: environment.browserVersion, viewport: environment.viewport },
    runtime: { documentJourney, comparedBatches: tape.ticks, reopened: true, offlineReopen: true, completedTicks: measurement.completedTicks, rafP99Ms: measurement.rafIntervalMs.p99 },
    delivery: { bytes: saved.delivery.bytesWritten, sha256: before.artifact.sha256, scope: 'controlled picker, real origin-private file and acknowledged close' }
  };
}
export function observeEngineRelease({ lifecycle, lifecycleBytes, raw, audio, closure }) {
  const result = qualifyLifecycleEngineResults(raw);
  requireEvidence(lifecycle.status === 'passed' && lifecycle.source.closureDigest === closure.closureDigest && lifecycle.source.assetDigest === closure.assetDigest &&
    lifecycle.source.codeDigest === closure.codeDigest && isDeepStrictEqual(result, lifecycle.qualification), 'lifecycle runtime closure or observations differ');
  requireEvidence(audio.status === 'passed' && audio.source.closureDigest === closure.closureDigest && audio.capabilityReference.sha256 === sha(lifecycleBytes) &&
    audio.configuredAudioBackend === backends.audio && lifecycle.configuredAudioBackend === backends.audio, 'audio environment or lifecycle artifact mismatch');
  const measured = qualifyAudioProfileReport(audio);
  requireEvidence(measured.profiles === 9 && measured.engines === 3 && audio.engines.every(entry =>
    result.engines.some(row => row.project.startsWith(entry.engine + '-') && row.browser === entry.version && row.source.audioContextAvailable === entry.available)),
  'required native audio profiles or browser identities missing');
  return { lifecycle: { passed: result.passed, engines: result.engines.map(row => row.project) }, audio: measured };
}
export function observeIngress(probe, platform) {
  requireEvidence(probe?.attempts === 16384 && probe.accepted === 8192 && probe.overflow === 8192 && probe.ordinaryNewCalls === 0 &&
    probe.lateCallbackRefused === true && hash(probe.executableSha256) && Number.isSafeInteger(probe.p99Ns) && probe.p99Ns >= 0 &&
    Number.isSafeInteger(probe.maximumNs) && probe.maximumNs >= probe.p99Ns &&
    isDeepStrictEqual(probe.sanitizers, platform === 'linux' ? ['address', 'undefined'] : []), 'incomplete native callback evidence for ' + platform);
  return { attempts: probe.attempts, accepted: probe.accepted, overflow: probe.overflow, ordinaryNewCalls: probe.ordinaryNewCalls,
    maximumNs: probe.maximumNs, p99Ns: probe.p99Ns, sanitizers: probe.sanitizers };
}

export function observeCodec(report, platform, dependencies) {
  const corpus = createNativeMidiCodecCorpus(dependencies);
  requireEvidence(report.status === 'passed' && report.platform === platform && report.deviceIO === false && report.shippingTransportQualified === false &&
    isDeepStrictEqual(report.dependencies, dependencies) && report.corpus.commands === corpus.length &&
    report.corpus.inputSha256 === sha(corpus.map(row => row.line).join('\n') + '\n') && hash(report.corpus.outputSha256) &&
    hash(report.executable.sha256) && isDeepStrictEqual(report.protocolRejections.map(row => [row.name, row.exitCode]),
    ['line-capacity', 'embedded-nul', 'carriage-return', 'unterminated'].map(name => [name, 2])), 'incomplete native codec corpus for ' + platform);
  return { commands: corpus.length, protocolRejections: report.protocolRejections.length, deviceIO: false, ingress: observeIngress(report.ingress, platform) };
}
export function observeBenchmarks(report) {
  const gate = evaluateSmokeResults(report.results, report.thresholds, { profile: 'smoke' });
  requireEvidence(report.profile === 'smoke' && report.ok && gate.ok && gate.measurementValid && isDeepStrictEqual(report.metrics, gate.metrics), 'invalid benchmark observations or regression');
  return gate.metrics;
}
