import { expect, test } from '@playwright/test';
import { inspectLane } from './helpers/workstationDock.js';

const ready = async page => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/procgen.html?e2e=1&seed=42&lanes=8');
  await page.waitForFunction(() => window.__PROCGEN_LANES__?.renderer?.getDisplayState().state === 'ready' && window.__PROCGEN_STUDIO__?.getWorldInspector?.());
  await page.evaluate(() => {
    const api = window.__PROCGEN_LANES__; api.pause(); api.renderer.follow = false; api.renderer.render();
    for (let tick = 0; tick < 512 && !api.renderer.presentation.getSnapshot()?.entities.some(entity => entity.kind === 'actor'); tick++) api.step();
  });
  await page.waitForFunction(() => window.__PROCGEN_LANES__.renderer.presentation.getSnapshot()?.entities.some(entity => entity.kind === 'actor'));
};
const landmark = page => page.evaluate(() => {
  const renderer = window.__PROCGEN_LANES__.renderer, snapshot = renderer.presentation.getSnapshot(), actor = snapshot.entities.find(entity => entity.kind === 'actor'), region = actor.regions[0];
  return { id: actor.id, actorId: actor.actorId, generation: snapshot.generation, projectionRevision: snapshot.projectionRevision,
    x: snapshot.rect.left + (region.x + region.width / 2) / snapshot.logicalSize.width * snapshot.rect.width,
    y: snapshot.rect.top + (region.y + region.height / 2) / snapshot.logicalSize.height * snapshot.rect.height,
    rect: snapshot.rect, logicalSize: snapshot.logicalSize, backingSize: snapshot.backingSize };
});
const state = page => page.evaluate(() => {
  const api = window.__PROCGEN_LANES__, studio = window.__PROCGEN_STUDIO__;
  return { generation: api.world.generation, tick: api.world.tickIndex, terrainRevision: api.world.terrainRevision,
    sequence: api.world.soundEvents._causalSequence, document: studio.getDocumentState(), playback: studio.getPlaybackState() };
});

for (const deviceScaleFactor of [1, 2]) test.describe(`world inspection at DPR ${deviceScaleFactor}`, () => {
  test.use({ deviceScaleFactor });
  test('matches actual cropped source art with pointer and keyboard inspection without issuing edits', { tag: '@boundary' }, async ({ page, browser }, testInfo) => {
    await ready(page); const target = await landmark(page), before = await state(page);
    await page.mouse.click(target.x, target.y);
    const selected = await page.evaluate(() => window.__PROCGEN_STUDIO__.getWorldInspector().getState().selection);
    expect(selected.actorId).toBe(target.actorId); expect(selected.generation).toBe(target.generation);
    await inspectLane(page, 'Selection');
    const inspection = page.getByRole('region', { name: 'World inspection', exact: true });
    await inspection.getByRole('button', { name: 'Reveal selected', exact: true }).click();
    await page.waitForFunction(id => window.__PROCGEN_LANES__.renderer.presentation.getSnapshot()?.entities.some(entity => entity.id === id), target.id);
    await inspection.getByRole('button', { name: 'Clear selection', exact: true }).click();
    const entry = page.locator('.studio-world-entities button').filter({ hasText: `Actor ${target.actorId} ·` }).first();
    await entry.focus(); await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getWorldInspector().getState().selection.actorId)).toBe(target.actorId);
    expect(await state(page)).toEqual(before);
    await testInfo.attach('world-inspection.png', { body: await page.locator('#gameCanvas').screenshot(), contentType: 'image/png' });
    await testInfo.attach('world-inspection-receipt.json', { body: JSON.stringify({ browser: browser.version(), deviceScaleFactor, target, selected, before,
      qualification: 'Production CSS, natural source-art actor, real canvas, pointer and native keyboard button; inspection emits no physical, document or transport change.' }, null, 2), contentType: 'application/json' });
  });
});

test('CSS-scaled and translated host maps through its content extent and cancels a stale-rect gesture', { tag: '@boundary' }, async ({ page }, testInfo) => {
  await ready(page);
  await page.evaluate(() => { const canvas = document.getElementById('gameCanvas'); canvas.style.transformOrigin = '0 0'; canvas.style.transform = 'translate(13px, 7px) scale(.5)'; window.__PROCGEN_LANES__.renderer.render(false); });
  const target = await landmark(page), before = await state(page);
  await page.mouse.click(target.x, target.y);
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getWorldInspector().getState().selection.actorId)).toBe(target.actorId);
  await page.evaluate(() => window.__PROCGEN_STUDIO__.getWorldInspector().clear());
  await page.mouse.move(target.x, target.y); await page.mouse.down();
  await page.evaluate(() => { document.getElementById('gameCanvas').style.transform = 'translate(23px, 7px) scale(.5)'; });
  await page.mouse.up();
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getWorldInspector().getState().selection)).toBeNull();
  expect(await state(page)).toEqual(before);
  await testInfo.attach('css-transform-inspection-receipt.json', { body: JSON.stringify({ target, before, qualification: 'Translated half-size CSS host, actual DOM content rect, stale gesture cancellation.' }, null, 2), contentType: 'application/json' });
});

test('display loss and generation reset invalidate inspection identity without invisible edits', { tag: '@boundary' }, async ({ page }) => {
  await ready(page); const target = await landmark(page), before = await state(page);
  await page.mouse.move(target.x, target.y); await page.mouse.down();
  await page.evaluate(() => document.getElementById('gameCanvas').dispatchEvent(new Event('contextlost', { cancelable: true })));
  await page.mouse.up(); expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getWorldInspector().getState().selection)).toBeNull();
  await expect(page.locator('.studio-world-capability')).toContainText(/preparing|display|inspection/i); expect(await state(page)).toEqual(before);
  await page.getByRole('button', { name: 'Retry display', exact: true }).click();
  await page.waitForFunction(() => window.__PROCGEN_LANES__.renderer.presentation.getSnapshot()?.entities.some(entity => entity.kind === 'actor'));
  const recovered = await landmark(page); await page.mouse.click(recovered.x, recovered.y);
  await page.evaluate(() => { const api = window.__PROCGEN_LANES__; api.world.generation++; api.renderer.render(); });
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getWorldInspector().getState().selection)).toBeNull();
});

for (const deviceScaleFactor of [1, 2]) test.describe('Gate drafting at DPR ' + deviceScaleFactor, () => {
  test.use({ deviceScaleFactor, viewport: { width: 1920, height: 1080 } });
  test('a physical gate draft is silent until confirmed and preserves its presented coordinate', { tag: ['@boundary','@workstation-physical-music'] }, async ({ page }) => {
    test.setTimeout(90000); await ready(page);
    await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
    await inspectLane(page, 'Selection');
    const region = page.getByRole('region', { name: 'World inspection' });
    const draw = region.getByRole('button', { name: 'Gate · place wire', exact: true });
    const source = () => page.evaluate(() => {
      const studio = window.__PROCGEN_STUDIO__, runtime = window.__PROCGEN_LANES__;
      return { tick: runtime.world.tickIndex, history: studio.handlers.historyState().undo,
        pickups: (studio.getProject().procgen.physicalGraph.pickups || []).map(gate => ({ id: gate.id, x: gate.geometry.points?.[0]?.x })) };
    });
    const point = async () => page.evaluate(async () => {
      const api = window.__PROCGEN_LANES__, snapshot = api.renderer.presentation.getSnapshot(), row = snapshot.rows[0];
      const { procgenWorldToScreen } = await import('/js/app/procgen/ProcgenPresentationSnapshot.js');
      const x = Math.round(snapshot.originX + snapshot.viewWidth * 0.6), y = Math.round(row.sourceY + row.sourceHeight * 0.22);
      const at = procgenWorldToScreen(snapshot, x, y, row.lane);
      return { worldX: x, worldY: y, x: at.x, y: at.y };
    });
    const before = await source();
    await region.getByRole('button', { name: 'Return to director', exact: true }).click();
    await draw.click();
    expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.cameraState().reason)).toBeTruthy(); const first = await point(); await page.mouse.click(first.x, first.y);
    await expect(page.locator('.studio-gate-ghost')).toBeVisible();
    expect(await source()).toEqual(before);
    await page.keyboard.press('Escape'); await expect(page.locator('.studio-gate-ghost')).toHaveCount(0);
    await draw.click(); const next = await point();
    await page.mouse.move(next.x, next.y); await page.mouse.down();
    await page.mouse.move(next.x, next.y + 12);
    await page.evaluate(() => {
      const canvas = document.getElementById('gameCanvas');
      for (const type of ['pointerdown','pointermove','pointerup']) canvas.dispatchEvent(new PointerEvent(type,
        { bubbles: true, pointerId: 99, pointerType: 'touch', clientX: 30, clientY: 20, isPrimary: false }));
    });
    await expect(page.locator('.studio-gate-ghost')).toBeVisible();
    await page.evaluate(() => document.getElementById('gameCanvas').dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1 })));
    await page.mouse.up(); await expect(page.locator('.studio-gate-ghost')).toHaveCount(0); expect(await source()).toEqual(before);
    await page.mouse.move(next.x, next.y); await page.mouse.down(); await page.mouse.move(next.x, next.y + 15, { steps: 3 }); await page.mouse.up();
    await expect(region.getByLabel('Gate X (px)', { exact: true })).toHaveValue(String(next.worldX));
    await expect(region).toContainText('Preview only');
    expect(await source()).toEqual(before);
    await region.getByRole('button', { name: 'Apply gates · one undo step' }).click();
    await expect.poll(async () => (await source()).pickups.length, { timeout: 20000 }).toBe(before.pickups.length + 1);
    const applied = await source(); expect(applied.history).toBe(before.history + 1); expect(applied.tick).toBe(before.tick + 1);
    expect(applied.pickups.at(-1).x).toBe(next.worldX);
    await page.evaluate(() => window.__PROCGEN_LANES__.renderer.render(true));
    const clickWire = async () => {
      const target = await page.evaluate(id => {
        const snapshot = window.__PROCGEN_LANES__.renderer.presentation.getSnapshot();
        const gate = snapshot.entities.find(item => item.kind === 'gate' && item.objectId === id), region = gate.regions[0];
        const x = snapshot.rect.left + (region.x + region.width / 2) * snapshot.rect.width / snapshot.logicalSize.width;
        const y = snapshot.rect.top + (region.y + region.height / 2) * snapshot.rect.height / snapshot.logicalSize.height;
        return { x, y, hit: window.__PROCGEN_LANES__.renderer.presentation.pick(x, y).map(item => item.id),
          target: document.elementFromPoint(x, y)?.id, projection: snapshot.projectionRevision };
      }, applied.pickups.at(-1).id);
      expect(target.target, JSON.stringify(target)).toBe('gameCanvas');
      await page.mouse.click(target.x, target.y);
      expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getWorldInspector().getState().selection?.objectId), JSON.stringify(target)).toBe(applied.pickups.at(-1).id);
    };
    await clickWire();
    await region.getByRole('button', { name: 'Clear selection', exact: true }).click();
    await page.evaluate(() => {
      const renderer = window.__PROCGEN_LANES__.renderer;
      renderer.camera.applyState({ ...renderer.camera.getState(), scale: renderer.scale * 2, cameraX: renderer.originX + renderer.viewWidth * 0.35 });
      renderer.render(true);
    });
    await clickWire();
    const wire = region.getByRole('button', { name: 'Gate ' + applied.pickups.at(-1).id, exact: true });
    await wire.focus(); await page.keyboard.press('Enter');
    await region.getByRole('button', { name: 'Add selected gate' }).click();
    await region.getByRole('button', { name: 'Right 1 px' }).click();
    await expect(region).toContainText('Preview only');
    await region.getByRole('button', { name: 'Cancel gate draft' }).click();
    expect(await source()).toEqual(applied);
  });
});

test('keyboard group editing spans pages without moving objects until one physical apply', { tag: ['@boundary','@workstation-world-undo'] }, async ({ page }) => {
  test.setTimeout(90000); await ready(page);
  await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, api = window.__PROCGEN_LANES__;
    studio.transport.pause(); api.pause();
    const graph = studio.getProject().procgen.physicalGraph;
    const pickups = Array.from({ length: 17 }, (_, i) => ({ id: 'wire-' + i, revision: 1, laneScope: [i % 8],
      pitchMap: { mode: 'fixed', baseCents: 6000 + i }, geometry: { kind: 'segment', points: [12, 45].map(offset =>
        ({ x: 100 + i * 4, y: (i % 8) * api.world.laneHeight + offset })) } }));
    const harmonicFields = [0,1].map(i => ({ id: 'garden-' + i, revision: 1, priority: i, boundary: 'morph', width: 8,
      geometry: { kind: 'band', bounds: { x1: 100 + i * 15, y1: 10, x2: 180, y2: 65 } },
      tuning: { id: 'field-' + i, version: 1, kind: 'ratios', referenceCents: 6000 + i * 200, values: [[1,1],[5,4],[3,2]] } }));
    studio.dispatch({ type: 'procgen/physicalGraph', graph: { ...graph, revision: graph.revision + 1, pickups, harmonicFields } }); api.renderer.render(true);
  });
  await inspectLane(page, 'Selection');
  const panel = page.locator('.studio-gate-controls');
  const snapshot = () => page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, graph = studio.getProject().procgen.physicalGraph;
    const history = studio.handlers.historyState();
    return { tick: window.__PROCGEN_LANES__.world.tickIndex, history: history.undo + history.dropped, retained: history.undo,
      coordinates: graph.pickups.map(gate => gate.geometry.points[0].x), pitches: graph.pickups.map(gate => gate.pitchMap.baseCents),
      roots: graph.harmonicFields.map(field => field.tuning.referenceCents) };
  });
  const initial = await snapshot();
  await panel.locator('summary').click();
  await panel.getByRole('checkbox', { name: /gate wire-14\b/ }).check();
  await panel.getByRole('button', { name: 'Next objects' }).click();
  await panel.getByRole('checkbox', { name: /gate wire-16\b/ }).focus();
  await page.keyboard.press('Shift+Space');
  await expect(panel).toContainText('3 gates · 0 fields · mixed pitch');
  await panel.getByLabel('Gate X (px)').fill('4');
  await panel.getByRole('button', { name: 'Preview gates' }).click();
  await expect(panel).toContainText('3 objects · all or none');
  expect(await snapshot()).toEqual(initial);
  await panel.getByRole('button', { name: 'Apply gates · one undo step' }).click();
  await expect.poll(async () => (await snapshot()).history, { timeout: 20000 }).toBe(initial.history + 1);
  const changed = await snapshot();
  expect(changed.coordinates).toEqual(initial.coordinates.map((x, index) => index >= 14 ? x + 4 : x));
  expect(changed.pitches).toEqual(initial.pitches); expect(changed.roots).toEqual(initial.roots);
  await panel.getByRole('button', { name: 'Next objects' }).click();
  for (const id of [0,1]) await panel.getByRole('checkbox', { name: new RegExp('field garden-' + id) }).check();
  await expect(panel).toContainText('2 fields · mixed root');
  await panel.getByLabel('Field boundary (px)').fill('12');
  await panel.getByRole('button', { name: 'Preview gates' }).click();
  await expect(panel).toContainText('Priority order garden-1 (1), garden-0 (0)');
  await expect(panel).toContainText('Independent samples');
  await panel.getByRole('button', { name: 'Cancel gate draft' }).click();
  expect(await snapshot()).toEqual(changed);
  await panel.getByRole('button', { name: 'Gate · place wire' }).click();
  await panel.getByLabel('Gate X (px)').fill('220'); await panel.getByLabel('Gate Y (px)').fill('35');
  await panel.getByLabel('New wire length (px)').fill('18');
  await panel.getByLabel('Fixed pitch (cents)').fill('6301.5');
  await panel.getByRole('button', { name: 'Preview gates' }).click();
  await expect(panel).toContainText('6301.5 cents');
  expect(await snapshot()).toEqual(changed);
  await panel.getByLabel('Gate X (px)').focus(); await page.keyboard.press('Enter');
  await expect.poll(async () => (await snapshot()).history, { timeout: 20000 }).toBe(changed.history + 1);
  const placed = await snapshot(); expect(placed.retained).toBeGreaterThan(0);
  expect(placed.coordinates.at(-1)).toBe(220); expect(placed.pitches).toEqual([...changed.pitches, 6301.5]);
  expect(placed.tick).toBe(changed.tick + 1);
});

test('desktop camera holds a selected actor through editing and resumes only on explicit handback @boundary', async ({ page }) => {
  await ready(page); const target = await landmark(page);
  await page.mouse.click(target.x, target.y); await inspectLane(page, 'Selection');
  const panel = page.getByRole('group', { name: 'World camera' });
  const camera = () => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.cameraState());
  const act = name => panel.getByRole('button', { name, exact: true }).click();
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  const before = await state(page);
  await act('Pin selection'); expect((await camera()).pinned.actorId).toBe(target.actorId);
  await act('Follow actor'); expect((await camera()).actor.actorId).toBe(target.actorId);
  await inspectLane(page, 'World'); await page.getByLabel('Seed', { exact: true }).focus();
  expect((await camera()).reason).toBeTruthy();
  await page.keyboard.press('Escape'); await inspectLane(page, 'Selection');
  const held = await camera(); expect(held.reason).toBeTruthy();
  await act('Resume camera'); expect((await camera()).actor.actorId).toBe(target.actorId);
  await act('Manual'); expect((await camera()).mode).toBe('manual');
  await act('Follow pin'); expect((await camera()).actor.actorId).toBe(target.actorId);
  await act('Return to director'); expect((await camera()).mode).toBe('director');
  const after = await state(page);
  expect(after.tick).toBe(before.tick); expect(after.sequence).toBe(before.sequence);
  expect(after.terrainRevision).toBe(before.terrainRevision); expect(after.document).toEqual(before.document);
});
