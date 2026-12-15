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
const report = { schema: 'convolution-live-offline-parity/v1', name: args.name, viewport: MIN_DESKTOP_VIEWPORT, buildId: build.buildId,
  script: createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex'),
  scope: 'Digital taps only. Live AudioContext through a silent capture worklet versus OfflineAudioContext. Independent synthetic mono, stereo and four-channel IRs with a 10 ms authored predelay. No acoustic latency claim.',
  cases: [] };

async function measure(rate) {
  const root = new URL('./js/app/', location.href);
  const [{ prepareNativeEffectGraph }, { createAudioResourceLeases }, { DECODER_VERSION }, { createProcgenRetirementScope }] =
    await Promise.all(['midi-ui/NativeEffectGraph', 'midi-ui/AudioResourceLeases', 'midi-ui/AudioAssetRef', 'procgen/ProcgenRetirement']
      .map(name => import(new URL(name + '.js', root))));
  const cases = [], delay = rate / 100, length = Math.round(rate * 0.125), distance = length + delay + 512;
  const frames = distance * 3 + 1024;
  const context = new AudioContext({ sampleRate: rate, sinkId: { type: 'none' } });
  try {
    await context.resume();
    if (context.sampleRate !== rate) throw new Error('Wrong live rate');
    await context.audioWorklet.addModule(new URL('midi-ui/worklet/OwnedPcmCaptureProcessor.js', root));
    for (const channels of [1, 2, 4]) for (const normalizationMode of ['none', 'native-rms']) {
      const layout = channels === 1 ? 'mono' : channels === 2 ? 'stereo' : 'true-stereo';
      const taps = [0.5, -0.25, 0.125, 0.0625].slice(0, channels);
      const bytes = new Uint8Array(44 + channels * length * 2), view = new DataView(bytes.buffer);
      for (const [offset, value] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']]) bytes.set(new TextEncoder().encode(value), offset);
      view.setUint32(4, bytes.length - 8, true); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
      view.setUint16(22, channels, true); view.setUint32(24, rate, true); view.setUint32(28, rate * channels * 2, true);
      view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true); view.setUint32(40, bytes.length - 44, true);
      for (let ch = 0; ch < channels; ch++) view.setInt16(44 + (17 * ch * channels + ch) * 2, taps[ch] * 32768, true);
      const contentHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
      const ref = { contentHash, bytes: bytes.length, channels, frames: length, sourceSampleRate: rate, kind: 'impulse-response',
        path: 'ir/layout.wav', mime: 'audio/wav', decodeVersion: DECODER_VERSION, licenseId: 'NOASSERTION', attribution: 'Synthetic layout fixture' };
      const impulse = { schema: 'lemmings-impulse-response/v1', asset: ref, layout, predelaySeconds: 0.01,
        normalizationMode, referenceGain01: 0.5, maximumLinearGain: 2, latency: 'unknown-native-implementation' };
      const definition = { schema: 'lemmings-effect-graph/v1', id: 'live.layout', revision: 1, latencyPolicy: 'uncompensated-native',
        maximumLatencyFrames: null, maximumTailSeconds: 3,
        nodes: [{ id: 'source', kind: 'bus-in', parameters: {} }, { id: 'ir', kind: 'convolution-native', parameters: {}, impulse },
          { id: 'output', kind: 'bus-out', parameters: {} }],
        edges: [['source', 'ir'], ['ir', 'output']].map(([a, b]) => ({ from: { nodeId: a, port: 'audio' }, to: { nodeId: b, port: 'audio' }, gain01: 1 })) };
      const stimuli = [[1, 0], [0, 1], [1, -1]];
      const run = async live => {
        const ctx = live ? context : new OfflineAudioContext(2, frames, rate);
        const resources = createAudioResourceLeases(), buffer = ctx.createBuffer(channels, length, rate);
        for (let ch = 0; ch < channels; ch++) buffer.getChannelData(ch)[17 * ch] = taps[ch];
        let pins = 0, graph, recorder, rendering, timer;
        const pin = () => {
          pins++;
          let active = true;
          return { ref, buffer, variant: { decoderVersion: DECODER_VERSION, targetSampleRate: rate }, retain: pin, isActive: () => active,
            release() { if (active) { active = false; pins--; } } };
        };
        const provider = { async acquireImpulse() {
          const original = pin(), scope = createProcgenRetirementScope();
          return { assets: [original], release: () => scope.retire([{ name: 'original', run: () => original.release() }]) };
        } };
        const source = ctx.createBufferSource();
        try {
          graph = await prepareNativeEffectGraph(definition, { context: ctx, resources, owner: 'layout-test', getMaterialProvider: () => provider,
            ...(live ? {} : { offlineEndFrame: frames, retireOfflineContext: () => rendering ||= ctx.startRendering() }) });
          await graph.confirmReady();
          source.buffer = ctx.createBuffer(2, frames, rate);
          for (let i = 0; i < stimuli.length; i++) for (let ch = 0; ch < 2; ch++)
            source.buffer.getChannelData(ch)[i * distance] = stimuli[i][ch];
          source.connect(graph.getInput('source'));
          const scale = graph.diagnostics().impulses[0].analysis.normalizationScale;
          if (!live) {
            graph.getOutput('output').connect(ctx.destination);
            source.start(0);
            const result = await (rendering = ctx.startRendering());
            await graph.confirmOfflineCompletion();
            return { left: result.getChannelData(0).slice(), right: result.getChannelData(1).slice(), scale };
          }
          const first = Math.ceil((ctx.currentTime + 0.2) * rate / 128) * 128;
          const epoch = layout + '-' + normalizationMode;
          recorder = new AudioWorkletNode(ctx, 'lemmings-owned-pcm-capture-v1', { channelCount: 2, channelCountMode: 'explicit',
            outputChannelCount: [2], processorOptions: { protocol: 1, epoch, targetStartFrame: first, maxFrames: frames, chunkFrames: 8192, poolSize: 8 } });
          const left = new Float32Array(frames), right = new Float32Array(frames);
          let offset = 0;
          const done = new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(new Error('Convolution capture deadline exceeded')), 12000);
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
          graph.getOutput('output').connect(recorder);
          recorder.connect(ctx.destination);
          source.start(first / rate);
          const result = await done;
          if (result.gapCount || result.droppedFrames || result.capturedFrames !== frames || offset !== frames ||
              result.sourceStartFrame !== first || result.lastFrame !== first + frames) throw new Error('Incomplete private PCM capture');
          return { left, right, scale };
        } finally {
          clearTimeout(timer);
          recorder?.disconnect(); recorder?.port.close(); source.disconnect();
          graph?.panic();
          const retired = graph?.dispose(); await retired?.completion;
          if (pins || resources.diagnostics().reservations || retired && retired.outcome !== 'complete') throw new Error('Outstanding convolution storage');
          await resources.dispose().completion;
        }
      };
      const offline = await run(false), live = await run(true);
      const rms = Math.sqrt(taps.reduce((sum, n) => sum + n * n, 0) / (channels * length));
      const scale = normalizationMode === 'none' ? 1 : 0.00125 / Math.max(0.000125, rms) * 44100 / rate * (channels === 4 ? 0.5 : 1);
      const expected = [new Float32Array(frames), new Float32Array(frames)];
      for (let i = 0; i < stimuli.length; i++) {
        const [l, r] = stimuli[i], offset = i * distance + delay;
        expected[0][offset] = l * taps[0] * scale * 0.5;
        if (channels === 4) {
          expected[1][offset + 17] = l * taps[1] * scale * 0.5;
          expected[0][offset + 34] = r * taps[2] * scale * 0.5;
          expected[1][offset + 51] = r * taps[3] * scale * 0.5;
        } else {
          expected[1][offset + 17 * (channels - 1)] = r * taps[channels - 1] * scale * 0.5;
        }
      }
      let difference = 0, referenceError = 0, monoError = 0;
      for (let i = 0; i < frames; i++) {
        for (const n of [live.left[i], live.right[i], offline.left[i], offline.right[i]]) if (!Number.isFinite(n)) throw new Error('Nonfinite output');
        difference = Math.max(difference, Math.abs(live.left[i] - offline.left[i]), Math.abs(live.right[i] - offline.right[i]));
        referenceError = Math.max(referenceError, Math.abs(live.left[i] - expected[0][i]), Math.abs(live.right[i] - expected[1][i]),
          Math.abs(offline.left[i] - expected[0][i]), Math.abs(offline.right[i] - expected[1][i]));
        monoError = Math.max(monoError, Math.abs((live.left[i] + live.right[i] - expected[0][i] - expected[1][i]) / 2));
      }
      const first = live.left.findIndex(n => Math.abs(n) > 1e-5), offlineFirst = offline.left.findIndex(n => Math.abs(n) > 1e-5);
      const passed = first === delay && first === offlineFirst && difference < 1e-5 && referenceError < 1e-5 && monoError < 1e-5 &&
        Math.abs(scale - live.scale) < 1e-8 && live.scale === offline.scale;
      cases.push({ rate, layout, normalizationMode, contentHash, frames, scale: live.scale, expectedScale: scale,
        authoredDelay: delay, first, offlineFirst, observedAdditionalFrames: first - delay, difference, referenceError, monoError,
        outstandingReservations: 0, retainedPins: 0, passed });
    }
    return cases;
  } finally { await context.close(); }
}

await withBoundaryServer(async origin => {
  const browser = await chromium.launch({ headless: true });
  report.browser = browser.version();
  try {
    const page = await browser.newPage({ viewport: report.viewport, permissions: [] });
    await page.goto(origin + '/dist/browser/' + build.buildId + '/procgen.html?e2e=1&startup=recipe&seed=42&lanes=1');
    await pauseWorkstationWhenReady(page, { timeout: 90000 });
    for (const rate of [44100, 48000, 96000]) {
      const result = await page.evaluate(measure, rate);
      report.cases.push(...result);
      console.log(rate, result.map(row => [row.layout, row.passed, row.referenceError]));
    }
  } finally { await browser.close(); }
});
report.passed = report.cases.length === 18 && report.cases.every(row => row.passed);
await writeFile(args.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
if (!report.passed) process.exitCode = 1;
