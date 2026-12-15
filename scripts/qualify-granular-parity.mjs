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
const report = { schema: 'owned-granular-live-parity/v1', name: args.name, buildId: build.buildId, viewport: MIN_DESKTOP_VIEWPORT,
  script: createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex'),
  scope: 'Muted real-time Chromium AudioWorklet against direct offline kernel at the same frame frontier. Synthetic stereo, no microphone, external MIDI or acoustic measurement.',
  cases: [] };

async function measure(rate) {
  const module = path => new URL('js/app/' + path + '.js', location.href);
  const [{ OwnedGranularKernel, GRANULAR_WIDTH }, { PROTOCOL, BEGIN, UPDATE, END, APPLIED, ENDED, FAULTED, REJECTED, RECEIPT_WIDTH },
    { computeOwnedSourceBank }] = await Promise.all(['midi-ui/worklet/OwnedGranularProcessor', 'midi-ui/worklet/OwnedSineProcessor',
    'resources/OwnedSourceBankComputation'].map(path => import(module(path))));
  const context = new AudioContext({ sampleRate: rate, latencyHint: 'interactive' });
  const bounded = async promise => {
    let timer;
    try {
      return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Worklet deadline exceeded')), 12000); })]);
    } finally { clearTimeout(timer); }
  };
  const hash = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), byte => byte.toString(16).padStart(2, '0')).join('');
  const sourceRate = 48000, sourceFrames = sourceRate * 2, voices = 8;
  let source, capture;
  try {
    if (context.sampleRate !== rate) throw new Error('Requested output rate unavailable');
    await context.resume();
    const [sourceBank] = await Promise.all([
      computeOwnedSourceBank('grain-window-v1', { yieldControl: async () => {} }),
      context.audioWorklet.addModule(module('midi-ui/worklet/OwnedGranularProcessor')),
      context.audioWorklet.addModule(module('midi-ui/worklet/OwnedPcmCaptureProcessor'))
    ]);
    const stereo = Float32Array.from({ length: sourceFrames * 2 }, (_, i) => {
      const frame = i % sourceFrames, hz = i < sourceFrames ? 220 : 331;
      return 0.25 * Math.sin(2 * Math.PI * hz * frame / sourceRate) + 0.08 * Math.cos(frame * frame * 0.000001);
    });
    const pcmHash = await hash(stereo), metadata = { schema: 'lemmings-owned-pcm-bank/v1', format: 'float32-planar-le',
      assetHash: pcmHash, pcmHash, channels: 2, frames: sourceFrames, sourceFrames, sampleRate: sourceRate,
      sourceSampleRate: sourceRate, bytes: stereo.byteLength, peak: 0.33 };
    const pcm = { descriptor: { ...metadata, bankHash: await hash(new TextEncoder().encode(JSON.stringify(metadata))) },
      planes: [stereo.slice(0, sourceFrames), stereo.slice(sourceFrames)] };
    const offline = new OwnedGranularKernel(rate, pcm, voices, sourceBank);
    const frames = 128 * Math.ceil(rate * 1.25 / 128);
    const first = Math.ceil((context.currentTime * rate + 0.45 * rate) / 128) * 128;
    const rows = [];
    const command = (kind, offset, slot, fields) => rows.push(Object.assign(new Array(GRANULAR_WIDTH).fill(0), {
      0: 1, 1: first + Math.round(offset * rate), 2: rows.length + 1, 3: kind, 4: slot, 5: slot + 1, 17: 1
    }, fields));
    for (let slot = 0; slot < voices; slot++) {
      command(BEGIN, 0, slot, { 6: 220, 7: 0.5, 8: 0.8, 9: slot % 2 ? -0.6 : 0.6, 10: 120, 12: 1, 13: 400,
        16: first + frames, 18: 193 + slot, 19: slot / 7, 20: 40, 21: 90, 22: 1, 23: 0.2,
        24: 0, 25: sourceFrames, 28: 1, 30: slot % 2, 31: 220, 32: 0.7 });
      command(UPDATE, 0.15, slot, { 14: Math.round(rate * 0.08), 15: 8, 19: 1 - slot / 7 });
      command(UPDATE, 0.3, slot, { 14: 512, 15: 128, 26: 1 });
      command(UPDATE, 0.4, slot, { 6: slot % 2 ? 242 : 198, 14: 512, 15: 9, 19: 0.4 });
      command(UPDATE, 0.65, slot, { 14: 512, 15: 128, 26: 0 });
      command(END, 1, slot, { 13: Math.ceil(0.04 * rate) });
    }
    const data = Float64Array.from(rows.flat());
    source = new AudioWorkletNode(context, 'lemmings-owned-granular-v1', { numberOfInputs: 0, outputChannelCount: [2],
      processorOptions: { pcm, sourceBank, maxVoices: voices } });
    const epoch = 'granular-parity-' + rate;
    capture = new AudioWorkletNode(context, 'lemmings-owned-pcm-capture-v1', { channelCount: 2, channelCountMode: 'explicit',
      outputChannelCount: [2], processorOptions: { protocol: 1, epoch, targetStartFrame: first, maxFrames: frames, poolSize: 16, chunkFrames: 8192 } });
    const actual = new Float32Array(frames * 2), expected = new Float32Array(frames * 2), receipts = [];
    let offset = 0, sequence = 0, identity, finishRetirement;
    const retirement = new Promise(resolve => { finishRetirement = resolve; });
    const done = new Promise((resolve, reject) => {
      capture.onprocessorerror = source.onprocessorerror = () => reject(new Error('Worklet fault'));
      source.port.onmessage = ({ data: row }) => {
        if (row.type === 'ready') identity = row;
        else if (row.type === 'receipts') {
          for (let index = 0; index < row.count; index++)
            receipts.push(Array.from(row.data.subarray(index * RECEIPT_WIDTH, (index + 1) * RECEIPT_WIDTH)));
        } else if (row.type === 'processor-retired') finishRetirement(row);
        else if (row.type.endsWith('error')) reject(new Error(row.reason || row.type));
      };
      capture.port.onmessage = ({ data: row }) => {
        if (row.epoch !== epoch) return reject(new Error('Wrong capture epoch'));
        if (row.type === 'stopped') resolve(row);
        if (row.type !== 'pcm') return;
        if (row.sequence !== ++sequence || row.firstFrame !== first + offset || offset + row.frameCount > frames)
          return reject(new Error('Noncontiguous capture'));
        actual.set(new Float32Array(row.buffer, 0, row.frameCount * 2), offset * 2);
        offset += row.frameCount;
        capture.port.postMessage({ type: 'return-buffer', protocol: 1, epoch, index: row.index, token: row.token, buffer: row.buffer }, [row.buffer]);
      };
    });
    source.connect(capture);
    // The production capture processor writes silence to its output.
    capture.connect(context.destination);
    source.port.postMessage({ type: 'commands', protocol: PROTOCOL, packetSequence: 1, count: rows.length, data });
    const terminal = await bounded(done);
    source.port.postMessage({ type: 'retire-processor', protocol: PROTOCOL, retirementProtocol: 1, retirementId: 1 });
    const retired = await bounded(retirement);
    offline.lastFrame = first;
    offline.accept(data, rows.length);
    const l = new Float32Array(128), r = new Float32Array(128);
    for (let at = 0; at < frames; at += 128) {
      offline.render(l, r, first + at);
      for (let i = 0; i < 128; i++) {
        expected[2 * (at + i)] = l[i];
        expected[2 * (at + i) + 1] = r[i];
      }
    }
    const reference = Array.from({ length: offline.receiptCount }, (_, i) =>
      Array.from(offline.receipts.subarray(i * RECEIPT_WIDTH, (i + 1) * RECEIPT_WIDTH)));
    let peak = 0, maxError = 0, silentTail = true;
    for (let i = 0; i < actual.length; i++) {
      if (!Number.isFinite(expected[i]) || !Number.isFinite(actual[i])) throw new Error('Nonfinite sample');
      peak = Math.max(peak, Math.abs(actual[i]));
      maxError = Math.max(maxError, Math.abs(actual[i] - expected[i]));
      if (i >= actual.length - 4096 && actual[i] !== 0) silentTail = false;
    }
    const liveHash = await hash(actual), offlineHash = await hash(expected);
    const receiptMatch = JSON.stringify(receipts) === JSON.stringify(reference);
    const count = kind => receipts.filter(row => row[0] === kind).length;
    const passed = identity?.pcmBankHash === pcm.descriptor.bankHash && identity?.sourceBankHash === sourceBank.hash &&
      offset === frames && terminal.sourceStartFrame === first && terminal.lastFrame === first + frames &&
      terminal.capturedFrames === frames && !terminal.droppedFrames && !terminal.gapCount && !terminal.zeroChannelFrames &&
      count(APPLIED) === rows.length && count(ENDED) === voices && !count(FAULTED) && !count(REJECTED) && receiptMatch &&
      peak > 0 && maxError === 0 && liveHash === offlineHash && silentTail && !offline.active.some(Boolean) &&
      retired.stage === 'processor-state-released' && retired.renderingContinues === false;
    return { rate, first, frames, voices, sourceRate, sourceHash: pcmHash, windowHash: identity?.sourceBankHash,
      build: identity?.buildId, commands: rows.length, applied: count(APPLIED), ended: count(ENDED), rejected: count(REJECTED),
      faults: count(FAULTED), receiptMatch, captured: offset, gaps: terminal.gapCount, droppedFrames: terminal.droppedFrames,
      peak, maxError, liveHash, offlineHash, silentTail, retirement: retired.stage, passed };
  } finally {
    source?.disconnect(); capture?.disconnect();
    source?.port.close(); capture?.port.close();
    await context.close();
  }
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
      report.cases.push(result);
      console.log(rate, result.passed, result.maxError, result.receiptMatch, result.captured);
    }
  } finally { await browser.close(); }
});
report.passed = report.cases.length === 3 && report.cases.every(row => row.passed);
await writeFile(args.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
if (!report.passed) process.exitCode = 1;
