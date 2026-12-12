import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { buildBrowserRuntime } from './BrowserRuntimeBuild.js';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';

const options = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Use --name=NAME and optionally --out=FILE');
  options[match[1]] = match[2];
}
const build = await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
const browser = await chromium.launch();
const report = { schema: 'native-convolution-observation/v1', agent: options.name, build: build.buildId, browser: browser.version(), viewport: MIN_DESKTOP_VIEWPORT,
  harness: createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex'),
  scope: 'Chromium offline native convolution using production graphs, admission, analysis worker and retirement. Synthetic stereo PCM fixture with impulse, reflected tap and final tail tap. Times are wall-clock. Eight bodies use two concurrent four-body graphs within one context. Declared storage and PCM are distinct from browser process memory. No live audio, receiver or acoustic latency claim.',
  cases: [] };
try {
  await withBoundaryServer(async url => {
    const page = await browser.newPage({ viewport: MIN_DESKTOP_VIEWPORT, permissions: [] });
    await page.goto(url + '/dist/browser/' + build.buildId + '/procgen.html?e2e=1&recipe=1&seed=42&lanes=1');
    await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world);
    await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
    for (const sampleRate of [44100,48000,96000]) for (const seconds of [.125, 2]) for (const count of [1,4,8]) {
      const row = await page.evaluate(async ({ sampleRate, seconds, count }) => {
        const root = new URL('./js/app/', location.href);
        const [{ prepareNativeEffectGraph }, { createAudioResourceLeases }, { DECODER_VERSION }, { createProcgenRetirementScope }] =
          await Promise.all(['midi-ui/NativeEffectGraph','midi-ui/AudioResourceLeases','midi-ui/AudioAssetRef','procgen/ProcgenRetirement']
            .map(name => import(new URL(name + '.js', root))));
        const resources = createAudioResourceLeases(), graphs = [];
        let pins = 0, rendering;
        const length = Math.floor(sampleRate * seconds), frames = length + 4096;
        const context = new OfflineAudioContext(2, frames, sampleRate);
        const buffer = context.createBuffer(2, length, sampleRate);
        const taps = [[0, .5], [Math.floor(length / 3), -.125], [length - 1, .0625]];
        for (const [at, value] of taps) { buffer.getChannelData(0)[at] = value; buffer.getChannelData(1)[at] = -value; }
        const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).map(value => value.toString(16).padStart(2,'0')).join('');
        const wav = new Uint8Array(44 + length * 4), view = new DataView(wav.buffer);
        for (const [at, label] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']]) wav.set(new TextEncoder().encode(label),at);
        view.setUint32(4,wav.length-8,true); view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,2,true);
        view.setUint32(24,sampleRate,true); view.setUint32(28,sampleRate*4,true); view.setUint16(32,4,true); view.setUint16(34,16,true); view.setUint32(40,length*4,true);
        for (const [at,value] of taps) { view.setInt16(44+at*4,value*32768,true); view.setInt16(46+at*4,-value*32768,true); }
        const ref = { contentHash: await hash(wav), bytes: wav.length, channels: 2, frames: length, sourceSampleRate: sampleRate, kind: 'impulse-response',
          path: 'ir/qualification.wav', mime: 'audio/wav', decodeVersion: DECODER_VERSION, licenseId: 'NOASSERTION', attribution: 'Generated impulse fixture' };
        const pin = () => {
          pins++; let active = true;
          return { ref, buffer, variant: { decoderVersion: DECODER_VERSION, targetSampleRate: sampleRate }, retain: pin, isActive: () => active,
            release() { if (active) { active = false; pins--; } } };
        };
        const provider = { async acquireImpulse() {
          const base = pin(), scope = createProcgenRetirementScope();
          return { assets: [base], release: () => scope.retire([{ name: 'base', run: () => base.release() }]) };
        } };
        const impulse = { schema: 'lemmings-impulse-response/v1', asset: ref, layout: 'stereo', predelaySeconds: 0,
          normalizationMode: seconds < 1 ? 'native-rms' : 'none', referenceGain01: .5, maximumLinearGain: 2, latency: 'unknown-native-implementation' };
        const node = (id,kind) => ({ id, kind, parameters: {} });
        const edge = (from,to,gain01) => ({ from: { nodeId: from, port: 'audio' }, to: { nodeId: to, port: 'audio' }, gain01 });
        const started = performance.now();
        const source = context.createBufferSource(); source.buffer = context.createBuffer(2, 128, sampleRate);
        source.buffer.getChannelData(0)[0] = 1; source.buffer.getChannelData(1)[0] = 1;
        let observation;
        try {
          for (let group = 0; group < count; group += 4) {
            const nodes = [node('source','bus-in'),node('output','bus-out')], edges = [];
            for (let i = 0; i < Math.min(count-group,4); i++) {
              const id = 'body-' + i;
              nodes.push({ ...node(id,'convolution-native'), impulse });
              edges.push(edge('source',id,1),edge(id,'output',1 / count));
            }
            const graph = await prepareNativeEffectGraph({ schema:'lemmings-effect-graph/v1', id:'probe.body', revision:1, latencyPolicy:'uncompensated-native',
              maximumLatencyFrames:null, maximumTailSeconds:3, nodes, edges }, { context, resources, owner:'fixture-' + group,
              getMaterialProvider: () => provider, offlineEndFrame: frames, retireOfflineContext: () => rendering ||= context.startRendering() });
            graphs.push(graph); await graph.confirmReady();
            source.connect(graph.getInput('source')); graph.getOutput('output').connect(context.destination);
          }
          source.start(0);
          const prepared = performance.now(), allocated = resources.diagnostics();
          const rendered = await (rendering = context.startRendering()), done = performance.now();
          await Promise.all(graphs.map(graph => graph.confirmOfflineCompletion()));
          const left = rendered.getChannelData(0), right = rendered.getChannelData(1), first = left.findIndex(value => Math.abs(value) > 1e-5);
          const scale = graphs[0].diagnostics().impulses[0].analysis.normalizationScale;
          let maximumError = 0, downmix = 0, peak = 0;
          if (first < 0 || first + length > frames) throw new Error('Native impulse did not fit the observed output');
          const expected = new Float32Array(frames);
          for (const [at, value] of taps) expected[first+at] = value * scale * .5;
          for (let i = 0; i < frames; i++) {
            peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
            downmix = Math.max(downmix, Math.abs((left[i]+right[i]) / 2));
            maximumError = Math.max(maximumError, Math.abs(left[i]-expected[i]), Math.abs(right[i]+expected[i]));
          }
          if (!(maximumError < 1e-5 && downmix < 1e-6 && peak > 1e-5)) throw new Error('Routing or gain mismatch ' + JSON.stringify({ maximumError, downmix, peak, scale, first }));
          observation = { sampleRate, count, seconds, frames, first, maximumError, downmix, peak, scale, inputHash: ref.contentHash,
            normalization: impulse.normalizationMode, prepareMs: prepared-started, renderMs: done-prepared, renderSeconds: frames/sampleRate,
            graphHashes: graphs.map(graph => graph.hash), sharedImpulseBytes: length*8, allocated };
        } finally {
          for (const graph of graphs) { graph.panic(); const end = graph.dispose(); await end.completion; if (end.outcome !== 'complete') throw new Error('Incomplete graph cleanup'); }
          source.disconnect();
          if (pins || resources.diagnostics().reservations) throw new Error('Leaked impulse pin or native lease');
          await resources.dispose().completion;
        }
        return { ...observation, remainingPins: pins, remainingReservations: resources.diagnostics().reservations };
      }, { sampleRate, seconds, count });
      report.cases.push(row);
    }
  });
} finally { await browser.close(); }
const data = JSON.stringify(report,null,2) + '\n';
if (options.out) await writeFile(options.out,data,{ flag: 'wx' });
else process.stdout.write(data);
