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
const report = { schema: 'spectral-freeze-live-offline-parity/v1', name: args.name, viewport: MIN_DESKTOP_VIEWPORT, buildId: build.buildId,
  script: createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex'),
  scope: 'Silent live capture versus the offline kernel with a shared frame origin. Offline timing includes sample comparisons. No device timing or listening claim.',
  cases: [] };

async function measure(rate) {
  const root = new URL('./js/app/midi-ui/worklet/', location.href);
  const { SpectralFreezeKernel } = await import(new URL('SpectralFreezeKernel.js', root));
  const ctx = new AudioContext({ sampleRate: rate, sinkId: { type: 'none' } }), cases = [];
  try {
    await ctx.resume();
    if (ctx.sampleRate !== rate) throw new Error('Wrong live rate');
    for (const file of ['OwnedPcmCaptureProcessor.js', 'SpectralFreezeProcessor.js']) await ctx.audioWorklet.addModule(new URL(file, root));
    for (const n of [512, 1024, 2048]) {
      const hop = n / 4, epoch = 'freeze-' + n, sourceEpoch = 7, frames = 28 * n;
      const parameters = { fftSize: n, blur01: 0.25, pitchRatio: 1.5, dampingHz: 12000, thawSeconds: 0.02, maximumHoldSeconds: 1 };
      const source = ctx.createBufferSource(), input = ctx.createBuffer(2, frames, rate);
      const a = input.getChannelData(0), b = input.getChannelData(1);
      let seed = 139;
      for (let i = 0; i < 8 * n; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        a[i] = i === 0 ? 0.5 : i < n ? 0 : i < 2 * n ? 0.125 : i < 3 * n ?
          (seed / 4294967296 - 0.5) * 0.4 : 0.25 * Math.sin(2 * Math.PI * 8 * i / n);
        b[i] = -a[i];
      }
      source.buffer = input;
      const node = new AudioWorkletNode(ctx, 'lemmings-spectral-freeze-v1', { channelCount: 2, channelCountMode: 'explicit',
        outputChannelCount: [2], processorOptions: { parameters, sourceEpoch } });
      const first = Math.ceil((ctx.currentTime + 0.3) * rate / n) * n;
      const hold = 7 * n, release = 18 * n;
      const control = node.parameters.get('hold');
      control.setValueAtTime(1, (first + hold) / rate);
      control.setValueAtTime(0, (first + release) / rate);
      let recorder, timer, ready, fault = null;
      const captures = [];
      try {
        const disposed = new Promise(resolve => {
          node.onprocessorerror = () => { fault = 'processorerror'; };
          node.port.onmessage = ({ data }) => {
            if (data.type === 'disposed') resolve(data);
            if (data.type === 'ready') ready = data;
            if (data.type === 'effect-fault') fault = data.type;
            if (data.type === 'spectral-capture') {
              if (data.sourceEpoch !== sourceEpoch) fault = 'wrong epoch';
              captures.push(data.capture);
              node.port.postMessage({ type: 'spectral-capture-consumed', sourceEpoch, serial: data.capture.serial });
            }
          };
        });
        source.connect(node);
        recorder = new AudioWorkletNode(ctx, 'lemmings-owned-pcm-capture-v1', { channelCount: 2, channelCountMode: 'explicit',
            outputChannelCount: [2], processorOptions: { protocol: 1, epoch, targetStartFrame: first, maxFrames: frames, chunkFrames: 8192, poolSize: 8 } });
          const left = new Float32Array(frames), right = new Float32Array(frames);
          let offset = 0;
          const done = new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(new Error('Spectral capture deadline exceeded')), 12000);
            recorder.onprocessorerror = () => reject(new Error('PCM capture processor failed'));
            recorder.port.onmessage = ({ data }) => {
              if (data.epoch !== epoch) return reject(new Error('Mismatched capture epoch'));
              if (data.type === 'stopped') resolve(data);
              if (data.type !== 'pcm') return;
              if (data.firstFrame !== first + offset || offset + data.frameCount > frames) return reject(new Error('Noncontiguous PCM'));
              const values = new Float32Array(data.buffer);
              for (let i = 0; i < data.frameCount; i++, offset++) { left[offset] = values[2 * i]; right[offset] = values[2 * i + 1]; }
              recorder.port.postMessage({ type: 'return-buffer', protocol: 1, epoch, index: data.index, token: data.token, buffer: data.buffer }, [data.buffer]);
            };
          });
          node.connect(recorder);
          recorder.connect(ctx.destination);
          source.start(first / rate);
          const result = await done;
          if (result.gapCount || result.droppedFrames || result.capturedFrames !== frames || offset !== frames ||
              result.sourceStartFrame !== first || result.lastFrame !== first + frames) throw new Error('Incomplete private PCM capture');

        node.port.postMessage({ type: 'dispose' });
        clearTimeout(timer);
        const retirement = await Promise.race([disposed, new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Freeze did not retire')), 4000);
        })]);
        if (fault || !ready || captures.length !== 1 || retirement.frame < first + frames) throw new Error(fault || 'Incomplete freeze lifecycle');
        const actual = captures[0];
        const offline = new SpectralFreezeKernel({ sampleRate: rate, parameters, startFrame: first });
        let difference = 0, identityError = 0, foldDown = 0, peak = 0, residual = 0, remapCos = 0, remapSin = 0, baseCos = 0, baseSin = 0;
        const started = performance.now();
        for (let i = 0; i < frames; i++) {
          offline.sample(a[i], b[i], i >= hold && i < release ? 1 : 0);
          if (!Number.isFinite(left[i]) || !Number.isFinite(right[i])) throw new Error('Nonfinite capture');
          difference = Math.max(difference, Math.abs(left[i] - Math.fround(offline.leftSample)), Math.abs(right[i] - Math.fround(offline.rightSample)));
          if (i < hold) identityError = Math.max(identityError, Math.abs(left[i] - (i < n ? 0 : a[i - n])), Math.abs(right[i] - (i < n ? 0 : b[i - n])));
          foldDown = Math.max(foldDown, Math.abs((left[i] + right[i]) * 0.5));
          if (i >= 14 * n && i < release) {
            peak = Math.max(peak, Math.abs(left[i]));
            const angle = 2 * Math.PI * 8 * i / n;
            remapCos += left[i] * Math.cos(1.5 * angle); remapSin += left[i] * Math.sin(1.5 * angle);
            baseCos += left[i] * Math.cos(angle); baseSin += left[i] * Math.sin(angle);
          }
          if (i >= frames - n) residual = Math.max(residual, Math.abs(left[i]), Math.abs(right[i]));
        }
        const offlineComparisonMs = performance.now() - started;
        const reference = offline.captureReceipt(), measuredDelay = left.findIndex(x => Math.abs(x) > 1e-6);
        const targetAmplitude = Math.hypot(remapCos, remapSin) / (2 * n), originalAmplitude = Math.hypot(baseCos, baseSin) / (2 * n);
        const matched = ['serial','requestFrame','startFrame','endFrame','configurationKey','captureEnergy','capturedSilence']
          .every(key => actual[key] === reference[key]);
        const passed = matched && actual.requestFrame === first + hold && actual.endFrame === first + hold + hop &&
          actual.startFrame === actual.endFrame - n && ready.configurationKey === offline.identity && measuredDelay === n &&
          difference <= 1e-6 && identityError <= 1e-6 && foldDown <= 1e-6 && residual <= 1e-7 && offline.faults === 0 &&
          targetAmplitude > 0.001 && targetAmplitude > 4 * originalAmplitude;
        cases.push({ rate, fftSize: n, hop, frames, measuredDelay, identityError, difference, foldDown, peak, residual,
          originalAmplitude, targetAmplitude, request: actual.requestFrame - first, captureEnd: actual.endFrame - first, matched,
          offlineComparisonMs, stateBytes: ready.stateBytes, passed });
      } finally {
        clearTimeout(timer);
        recorder?.disconnect(); recorder?.port.close(); source.disconnect(); node.disconnect(); node.port.close();
      }
    }
    return cases;
  } finally { await ctx.close(); }
}

async function reconfigure() {
  const root = new URL('./js/', location.href);
  const [{ createOwnerEffectGraphHost }, { prepareNativeEffectGraph }, { createAudioResourceLeases }, { createGlassHoldRecipe }] =
    await Promise.all(['app/midi-ui/OwnerEffectGraphHost', 'app/midi-ui/NativeEffectGraph', 'app/midi-ui/AudioResourceLeases', 'midi/content/SpectralFreezeRecipes']
      .map(name => import(new URL(name + '.js', root))));
  const context = new AudioContext({ sampleRate: 48000, sinkId: { type: 'none' } });
  await context.resume();
  const { retireClosedOwnedWorkletContext } = await import(new URL('app/midi-ui/OwnedWorkletModuleCache.js', root));
  const resources = createAudioResourceLeases(), controller = new AbortController();
  const host = createOwnerEffectGraphHost({ context, input: context.createGain(), dry: context.createGain(),
    destination: context.destination, resources, owner: 'freeze-transaction', prepareGraph: async (definition, options) => {
      const graph = await prepareNativeEffectGraph(definition, options);
      if (definition.revision !== 2) return graph;
      return { ...graph, async confirmReady() { await graph.confirmReady(); controller.abort(); } };
    } });
  const recipe = (fftSize, revision) => createGlassHoldRecipe({ fftSize, revision, tap: 'post-fader' }).graph;
  try {
    const first = await host.prepare(recipe(512, 1));
    const result = await host.prepare(recipe(2048, 2), { signal: controller.signal }).then(() => null, error => error.name);
    const after = host.state(), before = host.latencyState();
    if (result !== 'AbortError' || after.activeGraph?.hash !== first.activeGraph.hash || after.preparing ||
        after.retiringGraphs || before.routes !== 1 || before.latencyFrames !== 512) throw new Error('Interrupted freeze changed its predecessor');
    const retry = await host.prepare(recipe(1024, 3));
    const frames = host.latencyState().latencyFrames;
    if (retry.activeGraph?.revision !== 3 || frames !== 1024) throw new Error('Replacement could not retry');
    return { rejected: result, interruptedSize: 2048, retainedDelay: before.latencyFrames, retryDelay: frames };
  } finally {
    host.panic();
    const retired = host.dispose(); await retired.completion;
    await context.close();
    const modules = retireClosedOwnedWorkletContext(context); await modules?.completion;
    const reservations = resources.diagnostics().reservations;
    await resources.dispose().completion;
    if (modules?.outcome !== 'complete' || retired.outcome !== 'complete' || reservations) throw new Error('Freeze ownership did not retire');
  }
}

await withBoundaryServer(async origin => {
  const browser = await chromium.launch({ headless: true });
  report.browser = browser.version();
  try {
    const page = await browser.newPage({ viewport: report.viewport, permissions: [] });
    await page.goto(origin + '/dist/browser/' + build.buildId + '/procgen.html?e2e=1&startup=recipe&seed=42&lanes=1');
    await pauseWorkstationWhenReady(page, { timeout: 90000 });
    report.reconfiguration = await page.evaluate(reconfigure);
    for (const rate of [44100, 48000, 96000]) {
      const result = await page.evaluate(measure, rate);
      report.cases.push(...result);
      console.log(rate, result.map(row => [row.fftSize, row.passed, row.difference, row.foldDown]));
    }
  } finally { await browser.close(); }
});
report.passed = report.cases.length === 9 && report.cases.every(row => row.passed);
await writeFile(args.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
if (!report.passed) process.exitCode = 1;
