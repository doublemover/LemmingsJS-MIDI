import { PNG } from 'pngjs';
import { expect, test } from '@playwright/test';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { fileURLToPath } from 'node:url';
import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';
import { inspectLane } from './helpers/workstationDock.js';
import { useWorkstationControl } from './helpers/workstationChrome.js';

test('keyboard spectrum bench commits one paired edit, preserves exact ratios through Undo and reloads paused @boundary', async ({ page }, info) => {
  test.setTimeout(150000);
  const build = await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
  await page.goto('/dist/browser/' + build.buildId + '/procgen.html?e2e=1&recipe=1&seed=42&lanes=1');
  await pauseWorkstationWhenReady(page);
  const before = await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, graph = studio.getProject().procgen.physicalGraph;
    studio.dispatch({ type: 'procgen/physicalGraph', graph: { ...graph, revision: graph.revision + 1,
      instruments: graph.instruments.map(instrument => ({ ...instrument, sourceLanes: [0] })) } });
    return { tick: window.__PROCGEN_LANES__.world.tickIndex, lane: studio.getProject().procgen.lanes[0] };
  });
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.configureAudioRuntime({ preferredSampleRate: 48000 }));
  await page.locator('#procgenListen').click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.audioRuntimeState().observation.actualSampleRate)).toBe(48000);
  await expect(page.locator('#procgenListen')).toHaveAttribute('aria-pressed','true');
  const dock = await inspectLane(page,'Spectrum'), panel = dock.locator('.studio-timbre-bench');
  const click = label => panel.getByRole('button',{ name: label,exact: true }).press('Enter');
  await panel.getByLabel('Original paired laboratory recipe').selectOption('stretched');
  await click('Load selected recipe as a draft');
  const state = () => page.evaluate(() => {
    const row = window.__PROCGEN_STUDIO__.handlers.timbreTuningBenchState();
    if (row?.error) throw new Error(row.error);
    return row && { draft: row.draft, analysis: row.analysis && { curves: { length: row.analysis.curves.length } }, analysisStale: row.analysisStale,
      prepared: row.prepared, canCommit: row.canCommit };
  });
  await expect.poll(async () => (await state())?.draft?.id).toBe('lab.stretched');
  const slider = panel.getByLabel('Partial 0 gain drag or keyboard', { exact: true });
  const numeric = panel.getByLabel('Partial 0 linear amplitude gain', { exact: true });
  const initial = (await state()).draft;
  const move = async () => {
    await slider.scrollIntoViewIfNeeded();
    const rect = await slider.boundingBox();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down(); await page.mouse.move(rect.x + rect.width * 0.66, rect.y + rect.height / 2, { steps: 5 });
    await page.mouse.up();
    const value = Number(await slider.inputValue());
    expect(value).toBeGreaterThan(0); expect(value).toBeLessThan(1);
    await expect.poll(async () => (await state()).draft.partialGains[0]).toBe(value);
    return value;
  };
  const dragged = await move(), draggedDraft = (await state()).draft;
  const resetDraft = async () => {
    await click('Load selected recipe as a draft');
    await expect.poll(async () => (await state()).draft).toEqual(initial);
  };
  await resetDraft();
  await numeric.fill(String(dragged)); await numeric.press('Tab');
  await expect.poll(async () => (await state()).draft).toEqual(draggedDraft);
  await resetDraft();
  await slider.focus();
  await slider.press('ArrowLeft');
  await expect(slider).toBeFocused();
  await expect.poll(async () => (await state()).draft.partialGains[0]).toBe(0.999);
  await resetDraft();
  const plot = panel.locator('.studio-spectrum-plots svg').first(), pixels = [];
  for (const [width, height] of [[1920, 1080], [2560, 1440]]) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: width === 1920 ? 'reduce' : 'no-preference' });
    await plot.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const geometry = await plot.evaluate(element => {
      const rect = element.getBoundingClientRect(), panel = element.closest('.studio-timbre-bench');
      const viewport = panel.closest('.studio-inspector-fields').getBoundingClientRect();
      return { visible: rect.top >= viewport.top - 1 && rect.bottom <= viewport.bottom + 1,
        width: rect.width, height: rect.height, overflow: panel.scrollWidth - panel.clientWidth,
        aligned: [...element.querySelectorAll('circle')].every(mark => {
          const bounds = mark.getBoundingClientRect(); return bounds.left >= rect.left && bounds.right <= rect.right;
        }) };
    });
    expect(geometry.width).toBeGreaterThan(width * 0.45); expect(geometry.overflow).toBeLessThanOrEqual(1); expect(geometry.aligned).toBe(true);
    expect(geometry.visible).toBe(true);
    const screenshot = await plot.screenshot();
    const image = PNG.sync.read(screenshot);
    // All rendered stems terminate at the horizontal axis. Check the actual
    // raster for the long baseline and the top marker, including clipping.
    const rows = [];
    for (let y = 0; y < image.height; y++) {
      let lit = 0;
      for (let x = 0; x < image.width; x++) {
        const i = (y * image.width + x) * 4;
        if (image.data[i + 1] > 100 && image.data[i + 2] > 110) lit++;
      }
      rows.push(lit);
    }
    const firstMark = rows.findIndex(count => count > 3), axis = rows.findIndex(count => count > 180);
    expect(firstMark).toBeGreaterThan(2);
    expect(axis).toBeGreaterThan(image.height * 0.7); expect(axis).toBeLessThan(image.height - 2);
    await info.attach('spectrum-' + width + '.png', { body: screenshot, contentType: 'image/png' });
    pixels.push({ width, height, geometry, firstMark, axis });
  }
  await page.setViewportSize({ width: 1920, height: 1080 });
  await info.attach('spectrum-inputs.json', { body: JSON.stringify({ dragged, pixels }), contentType: 'application/json' });
  await panel.locator('summary').filter({ hasText: 'Exact period' }).press('Enter');
  const period = panel.getByLabel('Exact tuning period ratio');
  await period.fill('3'); await period.press('Tab');
  await expect.poll(async () => (await state())?.draft?.periodRatio).toBe(3);
  await click('Analyze declared spectra · offline');
  await expect.poll(async () => (await state())?.analysis?.curves?.length, { timeout: 30000 }).toBe(9);
  const low = panel.getByLabel('Analysis register minimum Hz');
  await low.fill('120'); await low.press('Tab');
  await expect.poll(async () => (await state()).analysisStale).toBe(true);
  await click('Analyze declared spectra · offline');
  await expect.poll(async () => (await state()).analysisStale, { timeout: 30000 }).toBe(false);
  await click('Prepare both exact revisions · silent');
  await expect.poll(async () => { const value = await state(); return value.error || value.canCommit; }, { timeout: 30000 }).toBe(true);
  const prepared = (await state()).prepared;
  await click('Commit prepared spectrum + tuning · one Undo');
  const binding = () => page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, project = studio.getProject().procgen, lane = project.lanes[0];
    return { set: lane.timbreTuningSet ?? null, reference: lane.instrumentRef ?? null, field: project.physicalGraph.harmonicFields?.find(row => row.id === lane.timbreTuningFieldId) ?? null,
      tick: window.__PROCGEN_LANES__.world.tickIndex, playing: studio.transport.getState().playing };
  });
  await expect.poll(async () => (await binding()).set?.periodRatio).toBe(3);
  const saved = await binding();
  expect(saved).toMatchObject({ set: prepared.set, field: { heldPolicy: 'retain-onset', tuning: { periodCents: 1200 * Math.log2(3) } }, tick: before.tick, playing: false });
  const history = name => useWorkstationControl(page, page.locator('#procgenStudioFooter').getByRole('button',{ name,exact: true }),{ button: name },'click');
  await history('Undo'); await expect.poll(async () => (await binding()).set).toBeNull();
  expect(await binding()).toMatchObject({ reference: before.lane.instrumentRef ?? null, field: null });
  await history('Redo'); await expect.poll(binding).toEqual(saved);
  const imported = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, file = new File([JSON.stringify(studio.capture())], 'paired-spectrum.json', { type: 'application/json' });
    return { accepted: await studio.handlers.import(file), enabled: studio.getPlaybackState().enabled };
  });
  expect(imported).toEqual({ accepted: true, enabled: false }); expect(await binding()).toEqual(saved);
  await info.attach('paired-spectrum.json', { body: JSON.stringify({ build: build.buildId, saved, prepared, imported }), contentType: 'application/json' });
});
