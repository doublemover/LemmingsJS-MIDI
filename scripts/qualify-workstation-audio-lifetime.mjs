import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from './BrowserRuntimeBuild.js';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';
import { pauseWorkstationWhenReady } from '../e2e/helpers/workstationReady.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const match = /^--(name|out|cycles)=(.+)$/.exec(arg);
  if (!match || Object.hasOwn(options, match[1])) throw new TypeError('Use --name=NAME --out=FILE --cycles=COUNT');
  options[match[1]] = match[2];
}
const cycles = Number(options.cycles ?? 500);
assert.ok(Number.isSafeInteger(cycles) && cycles >= 1 && cycles <= 1000);
const rootDir = fileURLToPath(new URL('../', import.meta.url));
const build = await buildBrowserRuntime({ rootDir, splitProcgen: true });
const report = { schema: 'workstation-audio-lifecycle/v1', build: build.buildId, cycles, agent: options.name,
  harness: createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex'),
  platform: process.platform, viewport: MIN_DESKTOP_VIEWPORT,
  scope: 'Chromium muted with --mute-audio, default browser route. One trusted activation, then the same mounted controls in the same paused project. Measures declared resource, voice and Web Lock ownership, not acoustic clicks or resident heap.' };
const browser = await chromium.launch({ args: ['--mute-audio'] });
try {
  report.browser = browser.version();
  await withBoundaryServer(async base => {
    const page = await browser.newPage({ viewport: MIN_DESKTOP_VIEWPORT, permissions: [] });
    const errors = [];
    page.on('pageerror', error => { if (errors.length < 4) errors.push(error.message); });
    await page.addInitScript(() => {
      const Audio = window.AudioContext;
      window.nativeContexts = [];
      window.AudioContext = class extends Audio {
        constructor(options) {
          super(options);
          window.nativeContexts.push(this);
        }
      };
    });
    await page.goto(base + '/dist/browser/' + build.buildId + '/procgen.html?e2e=1&startup=recipe&seed=42&lanes=8');
    await pauseWorkstationWhenReady(page, { timeout: 90000 });
    await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.configureAudioRuntime({ preferredSampleRate: 48000 }));
    await page.locator('#procgenListen').click();
    report.measurement = await page.evaluate(async iterations => {
      const studio = window.__PROCGEN_STUDIO__, api = window.__PROCGEN_LANES__, initial = studio.getProject();
      const button = document.getElementById('procgenListen'), panic = document.getElementById('procgenPanic');
      const state = () => studio.getPlaybackState();
      const wait = async (check, reason) => {
        const until = performance.now() + 5000;
        while (!check()) {
          if (performance.now() > until) throw new Error(reason + ' ' + JSON.stringify(state()).slice(0, 1200));
          await new Promise(resolve => setTimeout(resolve, 5));
        }
      };
      const quiet = () => {
        const output = state(), audio = output.audio;
        return !output.enabled && !audio.enabled && audio.contextState !== 'running' && !audio.activeVoices && !audio.retiredVoices && !audio.performanceLease.exclusive &&
          audio.performanceLease.status === 'idle' && !audio.performanceLease.pendingRequests;
      };
      const start = performance.now(), snapshots = [], costs = [];
      const result = { completed: 0, panics: 0, terminalClosures: 0, suspensions: 0, canceledStarts: 0, snapshots };
      let lastEpoch = -1;
      for (let cycle = 1; cycle <= iterations; cycle++) {
        const before = performance.now();
        if (cycle > 1) button.click();
        await wait(() => state().enabled, 'Enable failed at cycle ' + cycle);
        const live = state().audio, context = window.nativeContexts.at(-1);
        if (!live.performanceLease.exclusive || context.state !== 'running' || live.performanceLease.leaseEpoch <= lastEpoch)
          throw new Error('Missing fresh performance ownership at cycle ' + cycle);
        lastEpoch = live.performanceLease.leaseEpoch;
        if (cycle % 100 === 0) {
          await context.close(); result.terminalClosures++;
          await wait(() => !state().enabled, 'Closed output remained enabled');
          panic.click(); result.panics++;
        } else if (cycle % 25 === 0) {
          await context.suspend(); result.suspensions++;
          await wait(() => !state().enabled, 'Interrupted output remained enabled');
          panic.click(); result.panics++;
        } else if (cycle % 3 === 0) { panic.click(); result.panics++; }
        else button.click();
        await wait(quiet, 'Retirement failed at cycle ' + cycle);
        if (cycle % 10 === 0) {
          button.click(); panic.click(); result.canceledStarts++;
          await wait(quiet, 'Pending enable survived Panic at cycle ' + cycle);
          await new Promise(resolve => setTimeout(resolve, 10));
          if (!quiet()) throw new Error('Late enable revived canceled output');
        }
        const audio = state().audio, resources = audio.resourceAccounting;
        if (resources.unreconciledReservations || resources.denials || audio.preparedPreviews ||
            audio.audition.active || studio.transport.getState().playing || studio.getProject() !== initial ||
            studio.getMidiRecordingState().recording) throw new Error('Stale output or project mutation at cycle ' + cycle);
        if (cycle === 1 || cycle % 25 === 0 || cycle === iterations) {
          const held = (await navigator.locks.query()).held.filter(lock => lock.name === 'lemmingsjs-midi:performance:v1:default');
          if (held.length) throw new Error('Unexpected retained performance lock.');
          snapshots.push({ cycle, epoch: lastEpoch, sessions: audio.sessionCount, backends: audio.instrumentBackends,
            activeVoices: audio.activeVoices, retiredVoices: audio.retiredVoices, reservations: resources.reservations,
            exactBytes: resources.exactBytes, estimatedBytes: resources.estimatedBytes, context: audio.contextState });
        }
        costs.push(performance.now() - before); result.completed++;
      }
      costs.sort((a,b) => a - b);
      result.elapsedSeconds = (performance.now() - start) / 1000;
      result.cycleP99Ms = costs[Math.ceil(costs.length * 0.99) - 1];
      result.contexts = window.nativeContexts.map(context => ({ state: context.state, sampleRate: context.sampleRate }));
      result.tick = api.world.tickIndex;
      return result;
    }, cycles);
    assert.deepEqual(errors, []);
  });
} finally { await browser.close(); }
const result = report.measurement;
assert.equal(result.completed, cycles);
assert.ok(result.contexts.filter(context => context.state !== 'closed').length <= 1);
assert.ok(result.contexts.every(context => ['suspended', 'closed'].includes(context.state)));
for (const item of result.snapshots) {
  assert.ok(item.sessions <= result.snapshots[0].sessions);
  assert.ok(item.backends <= result.snapshots[0].backends);
  assert.ok(item.reservations <= result.snapshots[0].reservations);
}
if (options.out) await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(result));
