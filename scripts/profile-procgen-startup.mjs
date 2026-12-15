import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { buildBrowserRuntime } from './BrowserRuntimeBuild.js';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';
import { pauseWorkstationWhenReady } from '../e2e/helpers/workstationReady.js';

const options = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(name|out|lanes|speed|cpu)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Use --name=NAME and optionally --out=REPORT --lanes=1|8|1024 --speed=FACTOR --cpu=PROFILE');
  options[match[1]] = match[2];
}
if (options.lanes && !['1','8','1024'].includes(options.lanes)) throw new Error('Choose one of the declared startup lane counts.');
if (options.speed && !(Number(options.speed) >= 0.25 && Number(options.speed) <= 10)) throw new Error('Use a playback speed from 0.25 to 10.');
if (options.cpu && !options.lanes) throw new Error('Select one lane count for CPU profiling.');
const rootDir = fileURLToPath(new URL('../', import.meta.url)), build = await buildBrowserRuntime({ rootDir, splitProcgen: true });
const report = { schema: 'procgen-startup-observation/v2', agent: options.name ?? null, host: { platform: process.platform, arch: process.arch, network: 'local HTTP, no throttling' }, buildId: build.buildId, viewport: MIN_DESKTOP_VIEWPORT, seed: 42, requestedSpeed: options.speed ? Number(options.speed) : null, cpuProfile: !!options.cpu,
  harnessHash: createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex'),
  scope: 'Direct immutable recipe entry, fresh Chromium context per lane count. Cold ends at paused workstation readiness. Warm replays the same seed in the same document. Browser resource timing excludes worker-internal requests. Memory is the shared budget estimate. First audio is the first observed local admission after a trusted Listen click and Play on the replayed world. No microphone, speaker, device or stable-runner latency claim.',
  cases: [] };
const browser = await chromium.launch(); report.browser = browser.version();
try {
  await withBoundaryServer(async baseURL => {
    for (const lanes of options.lanes ? [Number(options.lanes)] : [1, 8, 1024]) {
      const context = await browser.newContext({ viewport: MIN_DESKTOP_VIEWPORT, deviceScaleFactor: 1, permissions: [] });
      let profiler, row;
      try {
        const page = await context.newPage(), errors = [];
        const session = await context.newCDPSession(page);
        await session.send('Performance.enable');
        const performanceMetrics = async () => Object.fromEntries((await session.send('Performance.getMetrics')).metrics
          .filter(row => ['ScriptDuration','TaskDuration','V8CompileDuration','LayoutDuration','RecalcStyleDuration'].includes(row.name))
          .map(row => [row.name + 'Ms', row.value * 1000]));
        page.on('pageerror', error => errors.push(error.message));
        await page.addInitScript(() => {
          window.groundTasks = [];
          window.startupClicks = [];
          document.addEventListener('click', event => {
            if (!event.isTrusted || event.target?.id !== 'procgenListen') return;
            const click = { dispatch: performance.now(), event: event.timeStamp };
            window.startupClicks.push(click);
            requestAnimationFrame(() => requestAnimationFrame(() => { click.presented = performance.now(); }));
          },true);
          performance.setResourceTimingBufferSize(8192);
          const observer = new PerformanceObserver(list => {
            for (const task of list.getEntries()) if (window.groundTasks.length < 4096) window.groundTasks.push([task.startTime, task.duration]);
          });
          observer.observe({ type: 'longtask', buffered: true }); window.groundObserver = observer;
        });
        await page.goto(baseURL + '/dist/browser/' + build.buildId + '/procgen.html?e2e=1&startup=recipe&seed=42&lanes=' + lanes, { timeout: 180000 });
        await pauseWorkstationWhenReady(page, { timeout: 180000 });
        const coldMetrics = await performanceMetrics();
        row = await page.evaluate(async () => {
          const coldEnd = performance.now();
          const root = new URL('./js/', location.href);
          const graph = await (await fetch(new URL('./procgen-entry/route.json', location.href))).json();
          const diagnostic = path => import(new URL('./procgen-entry/' + graph.diagnostics['js/' + path], location.href));
          const [{ groundAssetActivity }, { getActiveExecutionIdentity }, { captureProcgenCheckpoint }, { hashProcgenPhysicsCheckpoint }] = await Promise.all([
            diagnostic('app/resources/GroundAssetRegistry.js'), import(new URL('runtime/ActiveExecutionIdentity.js', root)),
            diagnostic('app/procgen/workstation/ProcgenCheckpoint.js'), diagnostic('app/procgen/workstation/ProcgenCheckpointProvenance.js')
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
        row.cold.browserTiming = coldMetrics;
        if (options.speed) await page.evaluate(speed => window.__PROCGEN_STUDIO__.handlers.transport({ gameSpeed: speed }), Number(options.speed));
        const before = await page.evaluate(() => {
          const studio = window.__PROCGEN_STUDIO__, state = studio.getPhysicalOutputDiagnostics();
          return { speed: studio.transport.getState().nominalSpeed, audio: state.audioEnabled, accepted: state.accepted, tick: window.__PROCGEN_LANES__.world.tickIndex };
        });
        if (before.audio) throw new Error('Unexpected automatic browser audio activation.');
        if (options.speed && before.speed !== Number(options.speed)) throw new Error('Playback speed was not applied.');
        if (options.cpu) { await session.send('Profiler.enable'); await session.send('Profiler.start'); profiler = session; }
        await page.locator('#procgenListen').click();
        await page.waitForFunction(() => {
          return window.__PROCGEN_STUDIO__.getPlaybackState().enabled;
        }, null, { timeout: 30000 });
        const enabledMs = await page.evaluate(() => {
          const now = performance.now(); window.__PROCGEN_STUDIO__.play(); return now;
        });
        const first = await page.waitForFunction(baseline => {
          const studio = window.__PROCGEN_STUDIO__, state = studio.getPhysicalOutputDiagnostics();
          if (state.rejected > 256 && state.accepted === baseline) throw new Error('First physical onsets were rejected');
          if (!state.audioEnabled || !state.prepared || state.accepted <= baseline || !window.startupClicks[0]?.presented) return false;
          const observed = performance.now(), { event, dispatch, presented } = window.startupClicks[0];
          const tick = window.__PROCGEN_LANES__.world.tickIndex;
          studio.transport.pause(); window.__PROCGEN_LANES__.pause();
          return { accepted: state.accepted - baseline, tick, eventToHandlerMs: dispatch-event, eventToTwoFramesMs: presented-event,
            eventToAdmissionObservedMs: observed-event, observed, event, clicks: window.startupClicks.length };
        },before.accepted,{ timeout: 30000, polling: 16 });
        try {
          const result = await first.jsonValue();
          row.localAdmission = { ...result, before, playToObservationMs: result.observed-enabledMs, eventToReadyMs: enabledMs-result.event,
            scope: 'sampled local sink acceptance after explicit user activation, including observed playback time to first physical event' };
        } finally { await first.dispose(); }
        const { cold, warm } = row;
        const valid = row.localAdmission.clicks === 1 && row.localAdmission.accepted > 0 && row.localAdmission.tick > before.tick &&
          Number.isFinite(coldMetrics.V8CompileDurationMs) && row.buildId === build.buildId && cold.seed === 42 && warm.seed === cold.seed && cold.lanes === lanes && warm.lanes === lanes &&
          cold.templates.decoded === 3 && warm.templates.decoded === 0 && warm.templates.reused === 3 && cold.ground.prepared > 0 &&
          warm.ground.prepared === cold.ground.prepared && warm.ground.delivered > cold.ground.delivered && !warm.unreleasedEstimatedBytes &&
          row.first === row.repeated && !errors.length && !row.overflow;
        report.cases.push({ lanes, ...row, errors, valid });
        if (!valid) process.exitCode = 1;
      } catch (error) {
        const diagnostics = await context.pages()[0]?.evaluate(() => {
          const studio = window.__PROCGEN_STUDIO__, state = studio?.getPhysicalOutputDiagnostics();
          return { clicks: window.startupClicks, tick: window.__PROCGEN_LANES__?.world?.tickIndex, playback: studio?.getPlaybackState().enabled,
            receipts: state?.dispatch?.receipts?.slice(-5).map(r => [r.stage,r.status,r.reason,r.targetFrame,r.sourceTargetFrame]), clock: state?.clock, active: state?.audioEnabled, prepared: state?.prepared, accepted: state?.accepted, rejected: state?.rejected, transport: studio?.transport.getState().reason };
        }).catch(() => null);
        report.cases.push({ lanes, ...row, valid: false, error: error.message, diagnostics }); process.exitCode = 1;
      } finally {
        try {
          if (profiler) await writeFile(options.cpu, JSON.stringify((await profiler.send('Profiler.stop')).profile), { flag: 'wx' });
        } finally { await context.close(); }
      }
    }
  });
} finally { await browser.close(); const data = JSON.stringify(report, null, 2); if (options.out) await writeFile(options.out,data+'\n',{flag:'wx'}); console.log(data); }
