import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';
import { buildBrowserRuntime } from './BrowserRuntimeBuild.js';
import { pauseWorkstationWhenReady } from '../e2e/helpers/workstationReady.js';

const args = {};
for (const arg of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(arg);
  if (!match || args[match[1]]) throw new Error('Use --name and --out once each.');
  args[match[1]] = match[2];
}
if (!args.name || !args.out) throw new Error('Choose an agent name and new report path.');
const build = await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
const report = { schema: 'buffered-warp-stream/v1', name: args.name, viewport: MIN_DESKTOP_VIEWPORT, buildId: build.buildId,
  script: createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex'),
  scope: 'Local synthetic 440 Hz stereo through the installed material worker, streaming worker and AudioWorklet. Analyser before muted output. No physical device or listening measurement.',
  cases: [] };
async function exercise({ buildId, sampleRate, interrupted = false }) {
  const root = new URL('./', location.href);
  const [{ createResourceBudget }, { createOwnedStretchMaterial }, { prepareBufferedWarpVoiceOwner }, { backgroundJobService },
    { canonicalDataText }, { encodeOwnedAudioWav }] = await Promise.all([
    'js/app/resources/ResourceBudget.js', 'js/app/midi-ui/OwnedStretchMaterial.js', 'js/app/midi-ui/BufferedWarpVoiceOwner.js',
    'js/app/resources/BackgroundJobService.js', 'js/core/CanonicalData.js', 'js/app/midi-ui/OwnedAudioWav.js'].map(file => import(new URL(file, root))));
  const budget = createResourceBudget(), core = createOwnedStretchMaterial({ resourceBudget: budget });
  const context = new AudioContext({ sampleRate }), mute = context.createGain(), analyser = context.createAnalyser();
  mute.gain.value = 0; analyser.fftSize = 4096; analyser.smoothingTimeConstant = 0;
  analyser.connect(mute); mute.connect(context.destination);
  const result = { sampleRate, runs: [], interrupted };
  class UnconfirmedWorker extends Worker {
    addEventListener(type, listener, options) {
      if (type !== 'message') return super.addEventListener(type, listener, options);
      this.wrapped = event => listener(event.data.type === 'retired' ?
        { data: { ...event.data, outcome: 'unknown', message: 'Injected missing retirement confirmation' } } : event);
      return super.addEventListener(type, this.wrapped, options);
    }
    removeEventListener(type, listener, options) { super.removeEventListener(type, type === 'message' ? this.wrapped : listener, options); }
  }
  let owner, reader, job;
  try {
    await context.resume();
    if (context.sampleRate !== sampleRate) throw new Error('The requested sample rate was not honored.');
    const frames = sampleRate, pcm = new Uint8Array(frames * 8), view = new DataView(pcm.buffer);
    for (let frame = 0; frame < frames; frame++) {
      const value = Math.sin(2 * Math.PI * 440 * frame / sampleRate) * 0.1;
      view.setFloat32(frame * 8, value, true); view.setFloat32(frame * 8 + 4, value, true);
    }
    const origin = { schema: 'lemmings-sound-seed/v1', frames, sampleRate, channels: 2, tap: 'synthetic-stream-fixture',
      bakedEffects: 'none-declared', bakedCausePolicy: 'synthetic-fixture;no-physical-events', coverage: { status: 'known-material', gaps: [] },
      ancestry: [{ originKind: 'SYNTHETIC FIXTURE', completeParentArtifactHash: '0'.repeat(64) }] };
    const bytes = encodeOwnedAudioWav(pcm, frames, sampleRate, origin);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
    reader = await core.borrow();
    const wasmBytes = new Uint8Array(await reader.blob.arrayBuffer());
    const input = { applicationBuildId: buildId, pcm, originBytes: canonicalDataText(origin).bytes, firstFrame: 0, endFrame: frames, sampleRate,
      source: { sampleRate, sourceFrames: frames, formatVersion: origin.schema, immutableSourceRef: hash }, generation: 1, wasmBytes,
      options: { outputRate: sampleRate, rateRatio: 1, pitchRatio: 1, rootPitch: { cents: 6900, referenceHz: 440 } } };
    const started = performance.now();
    job = await backgroundJobService.compute({ kind: 'prepare-streaming-warp-material', ownerId: 'warp-qualification', ownerEpoch: 1,
      sourceRevision: hash, inputBytes: pcm.byteLength + wasmBytes.byteLength + 16384, maxBytes: 16 * 1048576,
      estimatedPeakBytes: 264 * 1048576, budgetAdapter: budget, deadlineMs: 180000, prepareInput: () => input });
    reader.release(); reader = null;
    const material = job.value;
    result.material = { planHash: material.planHash, algorithm: material.plan.algorithm, method: job.receipt.method };
    owner = await prepareBufferedWarpVoiceOwner({ context, destination: analyser, contextEpoch: 1, resourceBudget: budget,
      ...(interrupted ? { Worker: UnconfirmedWorker } : {}), material: { plan: material.plan, image: material.image, pcm: material.pcm } });
    job.release(); job = null;
    result.prepareMs = performance.now() - started;
    if (interrupted) return result;
    const spectrum = new Float32Array(analyser.frequencyBinCount);
    for (const [rateRatio, pitchRatio] of [[1, 1], [0.75, 2], [1.5, 0.5]]) {
      if (result.runs.length) {
        const ready = await owner.rearm();
        if (ready.status !== 'ready') throw new Error('Fresh voice rearm refused ' + ready.reason);
      }
      const voiceId = 'voice-' + result.runs.length, identity = { voiceId, onsetId: 'source-' + voiceId, generation: 1, epoch: 'fixture', sequence: 1 };
      const start = Math.ceil((context.currentTime * sampleRate + owner.preparationLeadFrames + sampleRate / 5) / 128) * 128;
      const end = start + Math.round(sampleRate * 0.4), row = { rateRatio, pitchRatio, start, end };
      result.runs.push(row);
      const receipt = await owner.begin({ identity, onsetOutputFrame: start, segment: { outputFrame: start, active: true, pitchRatio, rateRatio },
        outputGate: { attackFrames: 32, maximumEndOutputFrame: end + 512, gain01: 0.7, pan01: 0 } });
      row.preparation = receipt.preparation;
      const endReceipt = await owner.endOutputGate({ identity: { ...identity, sequence: 2 }, outputFrame: end, releaseFrames: 128 });
      if (endReceipt.status !== 'accepted') throw new Error('Release refused ' + endReceipt.reason);
      const deadline = performance.now() + 5000;
      let peak = -Infinity, bin = 0;
      while (!owner.state().ended && performance.now() < deadline) {
        if (owner.state().fault) throw new Error(owner.state().fault);
        if (context.currentTime * sampleRate > start + sampleRate * 0.2 && context.currentTime * sampleRate < end) {
          analyser.getFloatFrequencyData(spectrum);
          for (let i = 1; i < spectrum.length; i++) if (spectrum[i] > peak) { peak = spectrum[i]; bin = i; }
        }
        await new Promise(resolve => setTimeout(resolve, 8));
      }
      const gate = await owner.inspectOutputGate(), state = await owner.inspect();
      Object.assign(row, { peakDb: peak, frequencyHz: sampleRate * bin / analyser.fftSize, startObserved: gate.renderedStartOutputFrame,
        releaseObserved: gate.renderedReleaseStartOutputFrame, endObserved: gate.renderedEndOutputFrame, chunks: state.diagnostics?.chunks,
        historyResets: state.diagnostics?.historyResets, phase: state.phase });
      row.passed = state.phase === 'ended' && gate.sourceIdentity?.voiceId === voiceId && row.startObserved === start &&
        row.releaseObserved === end && row.endObserved === end + 128 && Number.isFinite(peak) && peak > -90 &&
        Math.abs(row.frequencyHz - 440 * pitchRatio) <= sampleRate / analyser.fftSize * 1.5;
    }
  } catch (error) { result.error = error.message; }
  finally {
    if (owner) {
      const start = performance.now(), receipt = owner.dispose();
      if (owner.dispose() !== receipt) throw new Error('Duplicate disposal lost its original receipt.');
      await receipt.completion; result.retirement = receipt.outcome;
      result.retirementMs = performance.now() - start;
      result.steps = receipt.resources.map(({ name, status, error }) => ({ name, status, error }));
    }
    job?.release(); reader?.release();
    const receipt = core.dispose(); await receipt.completion; result.materialRetirement = receipt.outcome;
    analyser.disconnect(); mute.disconnect(); await context.close();
    result.residual = budget.diagnostics().accountedBytes;
    // Candidate accounting charges 25% overhead on the 256 MiB reservation.
    result.passed = interrupted ? !result.error && result.retirement === 'partial' && result.residual === 256 * 1048576 * 1.25 &&
      result.steps.some(row => row.name === 'warp-processing-worker' && row.status === 'failed') &&
      result.steps.some(row => row.name === 'warp-pcm-processor' && row.status === 'completed') :
      !result.error && result.runs.length === 3 && result.runs.every(row => row.passed) &&
      result.retirement === 'complete' && result.materialRetirement === 'complete' && result.residual === 0;
  }
  return result;
}
await withBoundaryServer(async origin => {
  const browser = await chromium.launch({ headless: true });
  report.browser = browser.version();
  try {
    const page = await browser.newPage({ viewport: report.viewport, permissions: [] });
    await page.goto(origin + '/dist/browser/' + build.buildId + '/procgen.html?e2e=1&startup=recipe&seed=42&lanes=1');
    await pauseWorkstationWhenReady(page, { timeout: 90000 });
    for (const sampleRate of [44100, 48000, 96000]) {
      const result = await page.evaluate(exercise, { buildId: build.buildId, sampleRate });
      report.cases.push(result);
      console.log(sampleRate, result.passed, result.error, result.runs.map(row => row.frequencyHz));
    }
    report.unconfirmed = await page.evaluate(exercise, { buildId: build.buildId, sampleRate: 48000, interrupted: true });
  } finally { await browser.close(); }
});
await writeFile(args.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
if (!report.unconfirmed.passed || !report.cases.every(row => row.passed)) process.exitCode = 1;
