import { chromium } from '@playwright/test';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';

// A normal Playwright context forces every tab to be visible. Attach to
// a fresh, isolated browser with that override disabled. Do not attach to
// an existing browser, inject visibility events or request device access.
const options = {};
for (const arg of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(arg);
  if (!match || options[match[1]]) throw new Error('Use --name and --out.');
  options[match[1]] = match[2];
}
const report = { revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), agent: options.name,
  scope: 'Chromium default tab context, isolated profile, headless desktop viewport, no focus emulation. Browser visibility events and app state only.',
  transitions: [] };
const tempRoot = await realpath(tmpdir());
const profile = await mkdtemp(join(tempRoot, 'lemmings-visibility-'));
const child = spawn(chromium.executablePath(), ['--no-first-run', '--no-default-browser-check', '--user-data-dir=' + profile,
  '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--headless=new',
  '--window-size=1980,1220', 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
const exited = once(child, 'exit');
let browser;
try {
  const endpoint = await new Promise((resolve, reject) => {
    const stream = createInterface({ input: child.stderr });
    const timer = setTimeout(() => reject(new Error('Chromium startup timed out.')), 15000);
    stream.on('line', line => {
      const url = line.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-f0-9-]+)/)?.[1];
      if (url) { clearTimeout(timer); resolve(url); }
    });
    exited.then(() => { clearTimeout(timer); reject(new Error('Chromium closed.')); }, reject);
  });
  browser = await chromium.connectOverCDP(endpoint, { noDefaults: true });
  const [context] = browser.contexts(), page = context.pages()[0] || await context.newPage();
  await page.setViewportSize(MIN_DESKTOP_VIEWPORT);
  report.version = browser.version(); report.viewport = page.viewportSize();
  await withBoundaryServer(async base => {
    await page.addInitScript(() => {
      window.visibilityLog = [];
      document.addEventListener('visibilitychange', event => window.visibilityLog.push({ trusted: event.isTrusted, hidden: document.hidden }));
    });
    page.on('pageerror', error => console.error(error.message.slice(0, 200)));
    await page.goto(base + '/procgen.html?e2e=1&recipe=1&seed=42&lanes=8');
    await page.bringToFront();
    await page.waitForFunction(() => !document.hidden && window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.workstationEnabled, null, { timeout: 30000, polling: 250 });
    await page.evaluate(() => {
      const studio = window.__PROCGEN_STUDIO__, runtime = window.__PROCGEN_LANES__;
      studio.transport.pause(); runtime.pause(); window.selectedWorld = runtime.world;
      studio.transport.seek(3.75); window.visibilityLog.length = 0;
    });
    const snapshot = () => page.evaluate(() => {
      const studio = window.__PROCGEN_STUDIO__, world = window.__PROCGEN_LANES__.world;
      const recovery = studio.getRecoveryState(), transport = studio.transport.getState();
      return { hidden: document.hidden, events: window.visibilityLog, sameWorld: world === window.selectedWorld, tick: world.tickIndex,
        revision: studio.getDocumentState().editRevision, durable: studio.getPreferenceState().durableRevision, beat: transport.beat,
        playing: transport.playing, enabled: studio.getPlaybackState().enabled, recoveryTick: recovery.durableTick, saves: recovery.snapshot.calls };
    });
    const other = await context.newPage();
    await other.goto(base + '/fileformat.txt');
    await page.bringToFront();
    await page.waitForFunction(() => !document.hidden);
    await page.waitForFunction(() => window.__PROCGEN_STUDIO__.getRecoveryState().state === 'saved');
    await page.evaluate(() => { window.visibilityLog.length = 0; });
    for (const playing of [false, true, false]) {
      await page.evaluate(active => {
        const studio = window.__PROCGEN_STUDIO__;
        studio.dispatch({ type: 'procgen/lane', laneId: 'lane-1', patch: { name: 'Visibility ' + studio.getDocumentState().editRevision } });
        if (active) studio.play();
      }, playing);
      if (playing) await page.waitForFunction(tick => window.__PROCGEN_LANES__.world.tickIndex >= tick + 3, report.transitions.at(-1).returned.tick);
      const before = await snapshot(); assert.equal(before.playing, playing);
      await other.bringToFront();
      await page.waitForFunction(() => document.hidden, null, { polling: 100, timeout: 5000 });
      const hidden = await snapshot();
      await page.bringToFront(); await page.waitForFunction(() => !document.hidden);
      await page.waitForFunction(() => {
        const studio = window.__PROCGEN_STUDIO__;
        return studio.getPreferenceState().durableRevision === studio.getDocumentState().editRevision &&
          studio.getRecoveryState().state === 'saved';
      }, null, { timeout: 60000 });
      const returned = await snapshot();
      assert.deepEqual(returned.events.slice(before.events.length), [{ trusted: true, hidden: true }, { trusted: true, hidden: false }]);
      for (const state of [hidden, returned]) {
        assert.equal(state.playing, false); assert.equal(state.enabled, false);
        assert.equal(state.sameWorld, true); assert.equal(state.revision, before.revision);
        assert.equal(state.tick, hidden.tick); assert.equal(state.beat, hidden.beat);
      }
      if (!playing) { assert.equal(returned.beat, before.beat); assert.equal(returned.tick, before.tick); }
      assert.equal(returned.recoveryTick, returned.tick);
      assert.equal(returned.saves, before.saves + 1);
      report.transitions.push({ before, hidden, returned });
    }
    await other.close();
  });
  await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log('Verified', report.transitions.length, 'desktop tab round trips.');
} finally {
  if (browser?.isConnected()) {
    const session = await browser.newBrowserCDPSession().catch(() => null);
    await session?.send('Browser.close').catch(() => {});
    await browser.close();
  }
  if (child.exitCode == null) {
    const deadline = setTimeout(() => child.kill(), 3000);
    await exited.finally(() => clearTimeout(deadline));
  }
  const owned = await realpath(profile);
  if (owned !== profile || dirname(owned) !== tempRoot || !/^lemmings-visibility-[a-zA-Z0-9]{6}$/.test(basename(owned)))
    throw new Error('Unexpected test profile location.');
  await rm(owned, { recursive: true, maxRetries: 5 });
}
