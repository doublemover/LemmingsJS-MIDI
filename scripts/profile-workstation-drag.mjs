import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { withNativeDesktopZoom } from '../e2e/helpers/nativeDesktopZoom.js';
import { installWebMidiStub } from '../e2e/helpers/webmidiStub.js';
import { pauseWorkstationWhenReady } from '../e2e/helpers/workstationReady.js';
import { withBoundaryServer } from './run-browser-boundaries.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const pair = /^--(name|out)=(.+)$/.exec(arg);
  if (!pair || options[pair[1]]) throw new Error('Use --name and --out once.');
  options[pair[1]] = pair[2];
}
if (!options.name || !options.out) throw new Error('Choose an agent name and new output path.');
const hash = async url => createHash('sha256').update(await readFile(url)).digest('hex');
const report = { schema: 'workstation-desktop-drag/v1', name: options.name, cpu: cpus()[0].model,
  harness: await hash(new URL(import.meta.url)), provenance: await hash(new URL('../provenance/runtime-artifacts.json', import.meta.url)),
  scope: 'Production CSS, paused world, trusted Chromium Pan drag and Escape. Scheduler work and pointer handler start to next animation callback are separate. No compositor, audio or device timing.',
  cases: [] };
const summarize = samples => {
  const ordered = [...samples].sort((a, b) => a - b);
  const percentile = p => ordered[Math.floor((ordered.length - 1) * p)] ?? null;
  return { count: ordered.length, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: ordered.at(-1) ?? null };
};
async function drag(page) {
  const lane = page.locator('.studio-lane-header').first(), cap = lane.locator('.studio-lane-pan').getByRole('slider');
  await cap.waitFor({ state: 'visible' });
  const box = await cap.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await cap.evaluate(async element => {
    const studio = window.__PROCGEN_STUDIO__, world = window.__PROCGEN_LANES__.world;
    const next = () => new Promise(resolve => requestAnimationFrame(resolve));
    await next(); await next();
    const before = studio.getDisplayDiagnostics(), project = JSON.stringify(studio.getProject()), tick = world.tickIndex;
    const authored = element.getAttribute('aria-valuenow'), values = new Set(), delays = [], controller = new AbortController();
    let firstMove = null, lastMove = null, moves = 0, captured = 0, editFrames = 0, pending = 0;
    const display = element.closest('.studio-lane-header').querySelector('.studio-lane-display');
    element.addEventListener('pointermove', event => {
      if (!event.isTrusted || !(event.buttons & 1)) return;
      const start = performance.now(); firstMove ??= start; lastMove = start; moves++; pending++;
      if (element.hasPointerCapture(event.pointerId)) captured++;
      values.add(element.getAttribute('aria-valuenow'));
      requestAnimationFrame(() => {
        delays.push(performance.now() - start); pending--;
        if (display.dataset.priority === 'edit') editFrames++;
      });
    }, { signal: controller.signal });
    window.__finishPanDrag = async () => {
      controller.abort(); await next(); await next();
      const after = studio.getDisplayDiagnostics({ sinceFrame: before.totalFrames });
      const writes = state => state.surfaces.find(row => row.id === 'workstation-lane-mix').writes;
      const scope = window.__WEBMIDI_STUB__.metrics();
      return { moves, durationMs: lastMove - firstMove, captured, pending, editFrames, uniqueValues: values.size, delays, authored,
        restored: element.isConnected && authored === element.getAttribute('aria-valuenow'),
        projectUnchanged: JSON.stringify(studio.getProject()) === project, worldUnchanged: world === window.__PROCGEN_LANES__.world && world.tickIndex === tick,
        outputEnabled: studio.getPlaybackState().enabled, midiSent: scope.sent, midiRequests: scope.requests,
        mounted: document.querySelectorAll('.studio-lane-header').length, registered: after.registered,
        laneWrites: writes(after) - writes(before), frames: after.measuredFrames, omitted: after.omittedFrames, schedulerMs: after.costMs,
        errors: after.surfaces.filter(row => row.errors).map(row => [row.id, row.lastError]) };
    };
  });
  await page.mouse.down();
  try {
    // Headless Chromium can consume hundreds of pointer events per second.
    // Pace the gesture independently of the display's 100 ms data cadence.
    const started = performance.now();
    for (let step = 1; step <= 240; step++) {
      const remaining = started + step * 1000 / 60 - performance.now();
      if (remaining > 0) await sleep(remaining);
      await page.mouse.move(x, y + 48 * Math.sin(step * Math.PI / 32));
    }
    await page.keyboard.press('Escape');
  } finally { await page.mouse.up(); }
  return page.evaluate(async () => {
    try { return await window.__finishPanDrag(); } finally { delete window.__finishPanDrag; }
  });
}
await withBoundaryServer(async origin => withNativeDesktopZoom(origin, async ({ page, setZoom, browserVersion }) => {
  report.browser = browserVersion;
  await installWebMidiStub(page, { trackOutput: true });
  for (const lanes of [8, 64, 1024]) {
    await page.goto(origin + '/procgen.html?e2e=1&startup=recipe&seed=42&lanes=' + lanes + '&output=midi');
    await pauseWorkstationWhenReady(page, { timeout: 90000 });
    for (const zoom of [1, 2]) {
      const { width, height, dpr } = await setZoom(zoom);
      const { delays, ...row } = await drag(page);
      const passed = row.mounted === 8 && row.moves >= 220 && row.moves === row.captured && row.moves === delays.length &&
        row.pending === 0 && row.editFrames > 0 && row.uniqueValues >= 10 && row.restored && row.projectUnchanged && row.worldUnchanged &&
        !row.outputEnabled && row.midiSent === 0 && row.midiRequests === 0 && row.laneWrites >= 24 && row.frames >= 24 && !row.omitted && !row.errors.length;
      const result = { lanes, zoom, viewport: { width, height, dpr }, ...row, nextFrameMs: summarize(delays), passed,
        meetsProposedDisplayBudget: row.schedulerMs.p95 != null && row.schedulerMs.p95 < 2 };
      report.cases.push(result); console.log(lanes, zoom, passed, result.schedulerMs, result.nextFrameMs);
    }
  }
}));
await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
if (!report.cases.every(row => row.passed)) process.exitCode = 1;
