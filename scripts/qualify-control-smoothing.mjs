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
const report = { schema: 'native-control-smoothing/v1', name: args.name, viewport: MIN_DESKTOP_VIEWPORT, buildId: build.buildId,
  script: createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex'),
  scope: 'Desktop Chromium OfflineAudioContext. One native signal path plus a DC automation probe. 60 Hz gestures with 3 ms reversals. Hann-windowed energy at or above 6 kHz as a fraction of total. No audibility claim.',
  cases: [] };

async function measure(rate) {
  const root = new URL('./js/app/midi-ui/', location.href);
  const { createSmoothedAudioParameter } = await import(new URL('SmoothedAudioParameter.js', root));
  const { OwnedRadix2FFT } = await import(new URL('worklet/OwnedRadix2FFT.js', root));
  const n = rate === 96000 ? 65536 : 32768, fft = new OwnedRadix2FFT(n, { offlineMaximumSize: n });
  const frames = n + 4096, slew = .008, cases = [];
  const changes = [];
  for (let i = 0; i < 34; i++) {
    const frame = Math.round((.055 + i / 60) * rate);
    const value = i % 2;
    changes.push([frame, value]);
    if (i % 4 === 2) changes.push([frame + Math.round(rate * .003), 1 - value]);
  }
  for (const [parameter, low, high] of [['gain', .1, .9], ['pan', -.8, .8], ['pitchCents', -700, 700], ['cutoffHz', 350, 3600]]) {
    const render = async mode => {
      const ctx = new OfflineAudioContext(2, frames, rate), merger = ctx.createChannelMerger(2);
      const wave = ctx.createOscillator(), dc = ctx.createConstantSource();
      const gain = ctx.createGain(), pan = ctx.createStereoPanner(), filter = ctx.createBiquadFilter();
      wave.frequency.value = parameter === 'cutoffHz' ? 1500 : 440;
      filter.type = 'lowpass'; filter.Q.value = 0;
      const target = { gain: gain.gain, pan: pan.pan, pitchCents: wave.detune, cutoffHz: filter.frequency }[parameter];
      if (parameter === 'pan') {
        const splitter = ctx.createChannelSplitter(2); wave.connect(pan).connect(splitter); splitter.connect(merger, 0, 0);
      } else {
        const output = parameter === 'cutoffHz' ? wave.connect(filter) : parameter === 'gain' ? wave.connect(gain) : wave;
        output.connect(merger, 0, 0);
      }
      dc.connect(merger, 0, 1); merger.connect(ctx.destination);
      // The second channel measures the same automation on a DC probe.
      for (const dest of [target, dc.offset]) {
        if (mode === 'step') {
          dest.setValueAtTime(low, 0);
          for (const [frame, value] of changes) dest.setValueAtTime(value ? high : low, frame / rate);
          continue;
        }
        const param = mode === 'fallback' ? { setValueAtTime: dest.setValueAtTime.bind(dest),
          linearRampToValueAtTime: dest.linearRampToValueAtTime.bind(dest), cancelScheduledValues: dest.cancelScheduledValues.bind(dest) } : dest;
        const curve = createSmoothedAudioParameter({ param, startTime: 0, initialValue: low, smoothingSeconds: slew });
        for (const [frame, value] of changes) if (!curve.insert(value ? high : low, frame / rate, 0)) throw new Error('Refused control');
      }
      wave.start(0); dc.start(0);
      const rendered = await ctx.startRendering(), pcm = rendered.getChannelData(0), control = rendered.getChannelData(1);
      let step = 0, lateFrames = 0, tested = 0, power = 0;
      for (let i = 1; i < frames; i++) {
        if (!Number.isFinite(pcm[i]) || !Number.isFinite(control[i])) throw new Error('Nonfinite automation');
        step = Math.max(step, Math.abs(control[i] - control[i - 1]) / (high - low));
        power += pcm[i] * pcm[i];
      }
      for (let i = 0; i < changes.length; i++) {
        const [frame, value] = changes[i], deadline = frame + Math.ceil(rate * slew);
        if (changes[i + 1]?.[0] <= deadline) continue;
        let reached = deadline;
        while (reached < frames && Math.abs(control[reached] - (value ? high : low)) > 1e-5 * (high - low)) reached++;
        lateFrames = Math.max(lateFrames, reached - deadline); tested++;
      }
      const real = new Float64Array(n), imaginary = new Float64Array(n);
      for (let i = 0; i < n; i++) real[i] = pcm[i] * (.5 - .5 * Math.cos(2 * Math.PI * i / n));
      fft.transform(real, imaginary);
      let outside = 0, total = 0;
      for (let i = 0; i <= n / 2; i++) {
        const energy = real[i] ** 2 + imaginary[i] ** 2;
        total += energy;
        if (i * rate / n >= 6000) outside += energy;
      }
      return { pcm, control, stats: { step, lateFrames, tested, rms: Math.sqrt(power / frames), highBandFraction: outside / total } };
    };
    const abrupt = (await render('step')).stats, normal = await render('smooth'), fallback = await render('fallback');
    let fallbackError = 0;
    for (let i = 0; i < frames; i++) fallbackError = Math.max(fallbackError, Math.abs(normal.pcm[i] - fallback.pcm[i]),
      Math.abs(normal.control[i] - fallback.control[i]) / (high - low));
    const smooth = normal.stats, reductionDb = 10 * Math.log10(abrupt.highBandFraction / smooth.highBandFraction);
    const passed = smooth.step < .01 && smooth.step < abrupt.step && smooth.tested > 20 && smooth.lateFrames <= 128 &&
      smooth.rms > .01 && Number.isFinite(reductionDb) && reductionDb > 0 && fallbackError < 1e-5;
    cases.push({ parameter, rate, low, high, frames, fftFrames: n, events: changes.length, smoothingFrames: Math.ceil(rate * slew),
      abrupt, smooth, reductionDb, fallbackError, passed });
  }
  return cases;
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
      console.log(rate, result.map(row => [row.parameter, row.passed, row.reductionDb, row.fallbackError]));
    }
  } finally { await browser.close(); }
});
report.passed = report.cases.length === 12 && report.cases.every(row => row.passed);
await writeFile(args.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
if (!report.passed) process.exitCode = 1;
