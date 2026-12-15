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
const report = { schema: 'buffered-warp-stream/v2', name: args.name, viewport: MIN_DESKTOP_VIEWPORT, buildId: build.buildId,
  script: createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex'),
  scope: 'Synthetic 440 Hz stereo through the installed buffered and causal input paths, including a clocked AudioBufferSourceNode, workers and AudioWorklet. Analyser before muted output. No physical device or listening measurement.',
  cases: [] };
async function exercise({ buildId, sampleRate, interrupted = false, live = false }) {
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
  let owner, reader, job, source;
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
    if (live) {
      const { prepareLiveInputWarpOwner } = await import(new URL('js/app/midi-ui/LiveInputWarpOwner.js', root));
      const controls = [], buffer = context.createBuffer(2, frames, sampleRate);
      for (let channel = 0; channel < 2; channel++) {
        const data = buffer.getChannelData(channel);
        for (let frame = 0; frame < frames; frame++) data[frame] = view.getFloat32(frame * 8 + channel * 4, true);
      }
      source = context.createBufferSource(); source.buffer = buffer;
      const pipelineFrames = 1536;
      owner = await prepareLiveInputWarpOwner({ context, destination: analyser, sourceNode: source, contextEpoch: 1,
        resourceBudget: budget, material: { wasmBytes }, pipelineFrames, onState: state => {
          if (state.latestControl) controls.push(state.latestControl);
        } });
      reader.release(); reader = null;
      const inputFrame = Math.ceil((context.currentTime + 0.45) * sampleRate / 128) * 128;
      const endInputFrame = inputFrame + frames - 17, interval = { inputFrame, endInputFrame };
      const pitch = (sequence, pitchRatio, offset = 0) => owner.schedulePitch({ inputFrame: inputFrame + offset, pitchRatio, sequence });
      const row = { inputFrame, endInputFrame, pipelineFrames, controls, before: await pitch(0, 1) };
      result.runs.push(row);
      row.invalidEndRejected = await owner.start({ inputFrame, endInputFrame: inputFrame }).then(() => false, () => true);
      source.start(inputFrame / sampleRate);
      const starting = owner.start(interval);
      row.duplicateRejected = await owner.start(interval).then(() => false, () => true);
      const first = await starting;
      row.firstTransportFrame = first.firstTransportOutputFrame;
      row.signalLatencyFrames = first.declaredSignalLatencyFrames;
      const queued = [];
      for (let offset = 0; offset < 64; offset += 16) {
        const batch = Array.from({ length: 16 }, (_, index) => pitch(offset + index + 1, 1, offset + index));
        if (!offset) row.requestLimit = await pitch(65, 1, 65).then(() => false, error => error.message.includes('queue is occupied'));
        queued.push(...await Promise.all(batch));
      }
      row.admittedControls = queued.filter(value => value.status === 'accepted').length;
      row.overflow = await pitch(65, 1, 64);
      row.replacement = await pitch(66, 2, 63);
      row.replay = await pitch(66, 1, 63);
      const spectrum = new Float32Array(analyser.frequencyBinCount);
      let peak = -Infinity, bin = 0;
      const deadline = performance.now() + 5000;
      while (!owner.state().completed && performance.now() < deadline) {
        if (owner.state().fault) throw new Error(owner.state().fault);
        if (context.currentTime * sampleRate > inputFrame + 0.4 * sampleRate && context.currentTime * sampleRate < endInputFrame) {
          analyser.getFloatFrequencyData(spectrum);
          for (let i = 1; i < spectrum.length; i++) if (spectrum[i] > peak) { peak = spectrum[i]; bin = i; }
        }
        await new Promise(resolve => setTimeout(resolve, 8));
      }
      if (!owner.state().completed) throw new Error('Live capture did not reach its terminal frame.');
      row.completion = await owner.completion; row.after = await pitch(67, 1);
      row.peakDb = peak; row.frequencyHz = sampleRate * bin / analyser.fftSize;
      const { processing, input } = await owner.inspect();
      row.input = input;
      row.processing = { phase: processing.phase, frames: processing.inputFrames, padding: processing.stoppedInputZeroPaddingFrames,
        flushed: processing.flushedFrames, latency: processing.reportedAlgorithmLatencyFrames, outputFrame: processing.outputFrame };
      const last = controls.at(-1), real = endInputFrame - inputFrame;
      row.passed = row.requestLimit && row.invalidEndRejected && row.duplicateRejected && row.before.status === 'rejected' && row.after.status === 'rejected' &&
        row.admittedControls === 64 && row.replacement.status === 'accepted' && row.overflow.status === 'rejected' && row.replay.status === 'rejected' &&
        controls.length === 64 && last.sequence === 66 && last.inputFrame === inputFrame + 63 && last.outputFrame === inputFrame + 63 + pipelineFrames &&
        row.firstTransportFrame === inputFrame + pipelineFrames && row.signalLatencyFrames === pipelineFrames + row.processing.latency &&
        processing.phase === 'ended' && processing.inputFrames === real && processing.stoppedInputZeroPaddingFrames === (128 - real % 128) % 128 &&
        input.capturedThroughFrame === endInputFrame && input.renderedThroughOutputFrame === processing.outputFrame &&
        processing.outputFrame === row.firstTransportFrame + Math.ceil(real / 128) * 128 + processing.flushedFrames &&
        row.completion.outcome === 'complete' && row.completion.acousticReceipt === false && Number.isFinite(peak) && peak > -90 &&
        Math.abs(row.frequencyHz - 880) <= sampleRate / analyser.fftSize * 1.5;
      row.appliedControls = controls.length; row.lastControl = last; delete row.controls;
      return result;
    }
    const loop = { firstSourceFrame: Math.round(sampleRate / 10), endSourceFrame: Math.round(sampleRate / 4), historyPolicy: 'reset-and-deterministic-preroll' };
    const input = { applicationBuildId: buildId, pcm, originBytes: canonicalDataText(origin).bytes, firstFrame: 0, endFrame: frames, sampleRate,
      source: { sampleRate, sourceFrames: frames, formatVersion: origin.schema, immutableSourceRef: hash }, generation: 1, wasmBytes,
      options: { outputRate: sampleRate, loop, rateRatio: 1, pitchRatio: 1, rootPitch: { cents: 6900, referenceHz: 440 } } };
    const started = performance.now();
    job = await backgroundJobService.compute({ kind: 'prepare-streaming-warp-material', ownerId: 'warp-qualification', ownerEpoch: 1,
      sourceRevision: hash, inputBytes: pcm.byteLength + wasmBytes.byteLength + 16384, maxBytes: 16 * 1048576,
      estimatedPeakBytes: 264 * 1048576, budgetAdapter: budget, deadlineMs: 180000, prepareInput: () => input });
    reader.release(); reader = null;
    const material = job.value;
    result.material = { planHash: material.planHash, loop: material.plan.loop, algorithm: material.plan.algorithm, method: job.receipt.method };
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
      // Seek exactly at a chunk boundary, then discard only the later edit.
      const seek = start + 128 * Math.floor(sampleRate / 1280);
      const future = { outputFrame: end - 512, active: true, sourceFrame: 0 };
      const position = { outputFrame: seek, active: true, sourceFrame: loop.firstSourceFrame };
      const suffix = await owner.schedule(future, { ...identity, sequence: 2 });
      const moved = await owner.schedule(position, { ...identity, sequence: 3 });
      const stale = await owner.schedule(position, { ...identity, epoch: 'old', sequence: 4 });
      const canceled = await owner.cancelFrom(future.outputFrame, { ...identity, sequence: 4 });
      row.seek = { frame: seek, sourceFrame: position.sourceFrame, status: moved.status, suffix: suffix.status, stale: stale.status, canceled: canceled.removed };
      const endReceipt = await owner.endOutputGate({ identity: { ...identity, sequence: 5 }, outputFrame: end, releaseFrames: 128 });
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
        moved.status === 'accepted' && suffix.status === 'accepted' && stale.status === 'stale-source' && canceled.removed === 1 && row.historyResets >= 3 &&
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
    source?.disconnect(); job?.release(); reader?.release();
    const receipt = core.dispose(); await receipt.completion; result.materialRetirement = receipt.outcome;
    analyser.disconnect(); mute.disconnect(); await context.close();
    result.residual = budget.diagnostics().accountedBytes;
    // Candidate accounting charges 25% overhead on the 256 MiB reservation.
    result.passed = interrupted ? !result.error && result.retirement === 'partial' && result.residual === 256 * 1048576 * 1.25 &&
      result.steps.some(row => row.name === 'warp-processing-worker' && row.status === 'failed') &&
      result.steps.some(row => row.name === 'warp-pcm-processor' && row.status === 'completed') :
      !result.error && result.runs.length === (live ? 1 : 3) && result.runs.every(row => row.passed) &&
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
    report.live = [];
    for (const sampleRate of [44100, 48000, 96000]) {
      const result = await page.evaluate(exercise, { buildId: build.buildId, sampleRate, live: true });
      report.live.push(result);
      console.log('live', sampleRate, result.passed, result.error, result.runs.map(row => row.frequencyHz));
    }
    report.unconfirmed = await page.evaluate(exercise, { buildId: build.buildId, sampleRate: 48000, interrupted: true });
  } finally { await browser.close(); }
});
await writeFile(args.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
if (!report.live.every(row => row.passed) || !report.unconfirmed.passed || !report.cases.every(row => row.passed)) process.exitCode = 1;
