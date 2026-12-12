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
  await page.locator('#procgenListen').click();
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
