import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buildBrowserRuntime } from './BrowserRuntimeBuild.js';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';
import { pauseWorkstationWhenReady } from '../e2e/helpers/workstationReady.js';

const rootDir = fileURLToPath(new URL('../', import.meta.url)), build = await buildBrowserRuntime({ rootDir });
const report = { schema: 'procgen-startup-observation/v1', buildId: build.buildId, viewport: MIN_DESKTOP_VIEWPORT, seed: 42,
  harnessHash: createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex'),
  scope: 'Direct immutable recipe entry, fresh Chromium context per lane count. Cold ends at paused workstation readiness. Warm replays the same seed in the same document. Browser resource timing excludes worker-internal requests. Memory is the shared budget estimate. No audio, MIDI or stable-runner latency claim.',
  cases: [] };
const browser = await chromium.launch(); report.browser = browser.version();
try {
  await withBoundaryServer(async baseURL => {
    for (const lanes of [1, 8, 1024]) {
      const context = await browser.newContext({ viewport: MIN_DESKTOP_VIEWPORT, deviceScaleFactor: 1, permissions: [] });
      try {
        const page = await context.newPage(), errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.addInitScript(() => {
          window.groundTasks = [];
          performance.setResourceTimingBufferSize(8192);
          const observer = new PerformanceObserver(list => {
            for (const task of list.getEntries()) if (window.groundTasks.length < 4096) window.groundTasks.push([task.startTime, task.duration]);
          });
          observer.observe({ type: 'longtask', buffered: true }); window.groundObserver = observer;
        });
        await page.goto(baseURL + '/dist/browser/' + build.buildId + '/procgen.html?e2e=1&startup=recipe&seed=42&lanes=' + lanes, { timeout: 180000 });
        await pauseWorkstationWhenReady(page, { timeout: 180000 });
        const row = await page.evaluate(async () => {
          const coldEnd = performance.now();
          const root = new URL('./js/', location.href);
          const [{ groundAssetActivity }, { getActiveExecutionIdentity }, { captureProcgenCheckpoint }, { hashProcgenPhysicsCheckpoint }] = await Promise.all([
            import(new URL('app/resources/GroundAssetRegistry.js', root)), import(new URL('runtime/ActiveExecutionIdentity.js', root)),
            import(new URL('app/procgen/workstation/ProcgenCheckpoint.js', root)), import(new URL('app/procgen/workstation/ProcgenCheckpointProvenance.js', root))
          ]);
          const studio = window.__PROCGEN_STUDIO__, original = window.__PROCGEN_LANES__.world;
          const measure = () => {
            const world = window.__PROCGEN_LANES__.world, memory = studio.getResourceDiagnostics();
            return { lanes: world.laneCount, tick: world.tickIndex, seed: world.seed, templates: world.gameResources.templateStats(),
              ground: groundAssetActivity(window.__PROCGEN_LANES__.renderer.resources.budgetAdapter),
              accountedBytes: memory.accountedBytes, peakAccountedBytes: memory.peakAccountedBytes, residentBytes: memory.residentBytes,
              unreleasedEstimatedBytes: memory.unreleasedEstimatedBytes, denied: memory.denials };
          };
          const cold = measure();
          const warmStart = performance.now(), accepted = await studio.handlers.replay(), warmEnd = performance.now();
          if (!accepted || original === window.__PROCGEN_LANES__.world) throw new Error('Same-seed replacement did not commit. ' + JSON.stringify({
            before: cold, after: measure(), notices: studio.getNoticeState()?.entries?.slice(-2).map(entry => entry.detail), status: document.querySelector('#procgenStatus')?.textContent,
            owners: studio.inspectResourceOwners()?.owners?.slice().sort((a,b) => b.accountedBytes - a.accountedBytes).slice(0, 6) }).slice(0, 1800));
          const warm = measure(), first = await hashProcgenPhysicsCheckpoint(captureProcgenCheckpoint(window.__PROCGEN_LANES__.world));
          if (!await studio.handlers.replay()) throw new Error('Second replacement failed.');
          const repeated = await hashProcgenPhysicsCheckpoint(captureProcgenCheckpoint(window.__PROCGEN_LANES__.world));
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const resources = performance.getEntriesByType('resource');
          const summarize = (start, end) => {
            const entries = resources.filter(item => item.startTime >= start && item.responseEnd <= end);
            const times = window.groundTasks.filter(([time]) => time >= start && time < end).map(([, ms]) => ms).sort((a, b) => a - b);
            const scripts = entries.filter(item => item.initiatorType === 'script');
            return { wallMs: end - start, requests: entries.length, transferredBytes: entries.reduce((n, item) => n + item.transferSize, 0),
              decodedBodyBytes: entries.reduce((n, item) => n + item.decodedBodySize, 0), scripts: scripts.length,
              editorRequests: scripts.filter(item => item.name.includes('/js/editor/')).length,
              e2eRequests: scripts.filter(item => item.name.includes('/js/app/e2e')).length, longTasks: times.length,
              p95LongTaskMs: times[Math.ceil(times.length * 0.95) - 1] ?? null, maxLongTaskMs: times.at(-1) ?? null };
          };
          return { buildId: getActiveExecutionIdentity().buildId, cold: { ...cold, ...summarize(0, coldEnd) },
            warm: { ...warm, ...summarize(warmStart, warmEnd) }, first, repeated, overflow: resources.length >= 8192 || window.groundTasks.length >= 4096 };
        });
        const { cold, warm } = row;
        const valid = row.buildId === build.buildId && cold.seed === 42 && warm.seed === cold.seed && cold.lanes === lanes && warm.lanes === lanes &&
          cold.templates.decoded === 3 && warm.templates.decoded === 0 && warm.templates.reused === 3 && cold.ground.prepared > 0 &&
          warm.ground.prepared === cold.ground.prepared && warm.ground.delivered > cold.ground.delivered && !warm.unreleasedEstimatedBytes &&
          row.first === row.repeated && !errors.length && !row.overflow;
        report.cases.push({ ...row, errors, valid });
        if (!valid) process.exitCode = 1;
      } finally { await context.close(); }
    }
  });
} finally { await browser.close(); console.log(JSON.stringify(report, null, 2)); }
