import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from './BrowserRuntimeBuild.js';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const match = /^--(name|out|cycles)=(.+)$/.exec(arg);
  if (!match || options[match[1]]) throw new Error('Use --name, --out and --cycles.');
  options[match[1]] = match[2];
}
const cycles = Number(options.cycles ?? 500);
assert.ok(Number.isSafeInteger(cycles) && cycles >= 1 && cycles <= 1000);
const build = await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
const report = { build: build.buildId, cycles, agent: options.name, platform: process.platform, viewport: MIN_DESKTOP_VIEWPORT,
  harness: createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex'),
  scope: 'One native Chromium context with no audible sink. Four sustained tones and a silent monitoring tap. Alternating shared delay topologies with live automation, stale controls, bypass, Panic and retirement. Counters cover declared resources.' };
const browser = await chromium.launch();
try {
  report.browser = browser.version();
  await withBoundaryServer(async url => {
    const page = await browser.newPage({ viewport: MIN_DESKTOP_VIEWPORT, permissions: [] });
    await page.goto(url + '/dist/browser/' + build.buildId + '/procgen.html?e2e=1&recipe=1&seed=42&lanes=1');
    await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world);
    await page.evaluate(() => {
      window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause();
      const button = document.createElement('button'); button.textContent = 'Start controlled rack';
      button.style.cssText = 'position:fixed;top:10px;left:10px;z-index:2147483647';
      button.onclick = () => {
        window.ownedContext = new window.AudioContext({ sampleRate: 48000, sinkId: { type: 'none' } });
        window.ownedStart = window.ownedContext.resume(); button.remove();
      };
      document.body.append(button);
    });
    await page.getByRole('button', { name: 'Start controlled rack' }).click();
    report.measurement = await page.evaluate(async count => {
      await window.ownedStart;
      const context = window.ownedContext, root = new URL('./js/', location.href);
      const [{ createOwnerEffectGraphHost }, { createAudioResourceLeases }, { createQuarryEcho, createQuarryDust, createQuarryTape, createQuarryDuck },
        { retireClosedOwnedWorkletContext }] = await Promise.all(['app/midi-ui/OwnerEffectGraphHost', 'app/midi-ui/AudioResourceLeases',
        'midi/content/DubQuarryRack', 'app/midi-ui/OwnedWorkletModuleCache'].map(name => import(new URL(name + '.js', root))));
      const resources = createAudioResourceLeases(), input = context.createGain(), meter = context.createAnalyser(), mute = context.createGain();
      input.gain.value = .04; mute.gain.value = 0; meter.fftSize = 1024; meter.connect(mute); mute.connect(context.destination);
      const sources = [220, 277, 330, 415].map(frequency => {
        const source = context.createOscillator(); source.frequency.value = frequency; source.connect(input); source.start(); return source;
      });
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const check = (condition, reason) => { if (!condition) throw new Error(reason); };
      const read = new Float32Array(meter.fftSize);
      const peak = () => { meter.getFloatTimeDomainData(read); let value = 0; for (const sample of read) value = Math.max(value,Math.abs(sample)); return value; };
      const recipes = [createQuarryEcho, createQuarryDust, createQuarryTape, createQuarryDuck];
      const result = { sampleRate: context.sampleRate, sink: context.sinkId?.type, completed: 0, preparations: 0, staleRefusals: 0, controls: 0,
        maximumGraphs: 0, maximumReservations: 0, maximumPostPanic: 0, minimumActivePeak: 1, maximumActivePeak: 0, samples: [] };
      const start = context.currentTime;
      let floor = null;
      try {
        for (let cycle = 0; cycle < count; cycle++) {
          const dry = context.createGain(); input.connect(dry); dry.connect(meter);
          const host = createOwnerEffectGraphHost({ input, dry, context, destination: meter, resources, owner: 'rack-' + cycle });
          try {
            const open = async (index, revision) => {
              const state = await host.prepare(recipes[index % 4]({ revision, send01: .2, delaySeconds: .2, feedback: .7, return01: .15 }));
              check(state.activeGraph && !state.unresolvedRetirement && state.mode === 'active', 'Graph publication failed');
              result.maximumGraphs = Math.max(result.maximumGraphs, 1 + state.retiringGraphs);
              result.maximumReservations = Math.max(result.maximumReservations, resources.diagnostics().reservations);
              result.preparations++;
              return { ownerRouteRevision: state.revision, graphDefinitionHash: state.activeGraph.hash };
            };
            const first = await open(cycle, 1);
            for (let step = 0; step < 4; step++) {
              for (const [id, values] of [['send',{ gain01: step % 2 ? 0 : .55 }], ['echo',{ delaySeconds: .16 + step * .015 }]]) {
                check(host.update(id, values, undefined, first).status === 'accepted', 'Missing control receipt');
                result.controls++;
              }
              await wait(75);
            }
            const other = await open(cycle + 1, 2);
            try { host.update('send', { gain01: .2 }, undefined, first); }
            catch (error) { if (error.code !== 'stale-effect-control') throw error; result.staleRefusals++; }
            await wait(300);
            const active = peak(); result.maximumActivePeak = Math.max(result.maximumActivePeak, active);
            result.minimumActivePeak = Math.min(result.minimumActivePeak, active);
            check(active > 0 && active < 1, 'Invalid live graph output at ' + cycle);
            host.bypass(['neutral','tail','mute'][cycle % 3], other);
            await wait(100);
            host.panic(); input.gain.value = 0; await wait(100);
            result.maximumPostPanic = Math.max(result.maximumPostPanic, peak());
            check(!host.state().unresolvedRetirement, 'Unresolved transition');
          } finally {
            const retired = host.dispose(); await retired.completion; check(retired.outcome === 'complete', 'Unknown host retirement');
            input.disconnect(dry); dry.disconnect(); input.gain.value = .04;
          }
          const stats = resources.diagnostics();
          floor ??= stats.reservations;
          check(stats.reservations === floor && !stats.unreconciledReservations, 'Resource baseline changed at ' + cycle);
          result.completed++;
          if (!cycle || (cycle + 1) % 50 === 0) result.samples.push({ cycle: cycle + 1, reservations: stats.reservations,
            exactBytes: stats.exactBytes, estimatedBytes: stats.estimatedBytes, elapsedSeconds: context.currentTime - start });
          const target = start + (cycle + 1) * 1.2;
          while (context.currentTime < target) {
            check(context.state === 'running', 'Context stopped');
            await wait(Math.max(10, (target - context.currentTime) * 1000));
          }
        }
        result.elapsedSeconds = context.currentTime - start;
      } finally {
        for (const source of sources) { source.stop(); source.disconnect(); }
        input.disconnect(); meter.disconnect(); mute.disconnect(); await context.close();
        const modules = retireClosedOwnedWorkletContext(context); await modules?.completion;
        result.remaining = resources.diagnostics(); await resources.dispose().completion;
      }
      return result;
    }, cycles);
  });
} finally { await browser.close(); }
assert.equal(report.measurement.remaining.reservations, 0);
assert.equal(report.measurement.completed, cycles);
assert.equal(report.measurement.staleRefusals, cycles);
assert.ok(report.measurement.maximumGraphs <= 2);
assert.ok(report.measurement.elapsedSeconds >= cycles * 1.2);
assert.equal(report.measurement.maximumPostPanic, 0);
if (options.out) await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(report.measurement);
