import { expect, test } from '@playwright/test';

const mountEditor = async (page, adjacent = false) => {
  await page.route('**/__state-audit-acoustics__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><link rel="stylesheet" href="/css/procgen-workstation.css"></head><body><button id="return-focus">Acoustic fields</button></body></html>' }));
  await page.goto('/__state-audit-acoustics__');
  await page.evaluate(async adjacent => {
    const [{ createAcousticFieldEditor }, { createOriginalAcousticMap, createOriginalAcousticZone }, { validateAcousticMap }] = await Promise.all([
      import('/js/app/procgen/workstation/AcousticFieldEditor.js'), import('/js/midi/content/OriginalAcousticMap.js'), import('/js/midi/content/AcousticMap.js')]);
    const initial = createOriginalAcousticMap({ zones: [createOriginalAcousticZone({ zoneId: 'initial-field', materialResponseId: 'felt', worldRegion: { kind: 'rectangle', bounds: { x1: 40, y1: 40, x2: adjacent ? 128 : 160, y2: 160 } }, transitionDistancePixels: 16 }),
      ...(adjacent ? [createOriginalAcousticZone({ zoneId: 'neighbor', materialResponseId: 'glass', worldRegion: { kind: 'rectangle', bounds: { x1: 128, y1: 40, x2: 300, y2: 160 } }, transitionDistancePixels: 16 })] : [])] });
    let revision = 1, graph = { version: 1, revision: 1, instruments: [], acousticMap: initial }; const commits = [];
    const world = { worldId: 'acoustic-state-audit', generation: 1, tickIndex: 0, terrainRevision: 0, actors: [], leftEdgeX: 0, width: 512, height: 288, laneCount: 3, laneHeight: 96,
      baseGroundAt: () => 0, editChunks: new Map(), terrainTileRevisions: new Map(), _editKey: () => 0 };
    const editor = createAcousticFieldEditor({ document, window, getGraph: () => graph, getWorld: () => world, getIdentity: () => ({ documentId: 'audit', revision }),
      commit: async edit => { graph = { ...graph, revision: ++revision, acousticMap: validateAcousticMap({ ...edit.map, revision }) }; commits.push(graph.acousticMap); } });
    window.__ACOUSTIC_STATE_AUDIT__ = { editor, initial, commits, graph: () => graph, supersede: () => { revision++; } };
    document.getElementById('return-focus').focus(); editor.open();
  }, adjacent);
  return page.getByRole('dialog', { name: 'Acoustic fields and world listener', exact: true });
};

test('the slice follows world-space blending, explicit overlap priority and zoom without editing geometry @boundary', async ({ page }) => {
  const dialog = await mountEditor(page, true), slice = dialog.locator('pre').filter({ hasText: 'calculated zone weights' });
  const order = dialog.locator('ol li'), field = dialog.getByLabel('Field', { exact: true });
  const runtime = () => page.evaluate(async () => {
    const { compileAcousticMap } = await import('/js/midi/content/AcousticMap.js');
    const state = window.__ACOUSTIC_STATE_AUDIT__;
    const result = compileAcousticMap(state.graph().acousticMap).evaluate({ x: 128, y: 144 });
    return result.memberships.map(m => m.zoneId + '=' + m.blend01.toFixed(2)).join(', ');
  });
  expect(await runtime()).toBe('initial-field=0.50, neighbor=0.50');
  await expect(slice).toContainText('128.0px: ' + await runtime());
  await expect(order.first()).toContainText('initial-field');
  await field.selectOption('neighbor');
  const left = dialog.getByLabel('Left world X'), save = dialog.getByRole('button', { name: 'Apply selected field', exact: true });
  await left.fill('300'); await save.click();
  expect(await page.evaluate(() => window.__ACOUSTIC_STATE_AUDIT__.commits.length)).toBe(0);
  await left.fill('96'); await dialog.getByLabel('Priority', { exact: true }).fill('8');
  await expect(order.first()).toContainText('initial-field');
  await save.click(); await expect(order.first()).toContainText('neighbor · priority 8');
  expect(await runtime()).toMatch(/^neighbor=1\.00/);
  await expect(slice).toContainText('128.0px: ' + await runtime());
  for (let n = 0; n < 6; n++) await dialog.getByRole('button', { name: 'Zoom preview in' }).click();
  await expect(slice).toContainText('32.0px:');
  await expect(slice).not.toContainText('neighbor=');
  await dialog.getByRole('button', { name: 'Reset preview extent' }).click();
  await expect(slice).toContainText('128.0px: ' + await runtime());
  await expect(left).toHaveValue('96');
  expect(await page.evaluate(() => window.__ACOUSTIC_STATE_AUDIT__.commits.length)).toBe(1);
});

test('high-contrast fields roll back a canceled rectangle and keyboard draft, then refuse a stale revision @boundary', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  const dialog = await mountEditor(page), canvas = dialog.locator('canvas').first();
  const left = dialog.getByLabel('Left world X'), field = dialog.getByLabel('Field', { exact: true });
  await expect(dialog.getByLabel('Selected-field fill')).not.toBeChecked();
  const outline = await canvas.evaluate(node => {
    const ctx = node.getContext('2d'), x = Math.round(node.width * 40 / 512);
    return [...ctx.getImageData(x, Math.round(node.height * 96 / 288), 1, 1).data];
  });
  expect(outline).toEqual([255, 255, 255, 255]);
  await dialog.getByLabel('Preview tool').selectOption('rectangle');
  await canvas.scrollIntoViewIfNeeded(); const box = await canvas.boundingBox();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.25); await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.72, box.y + box.height * 0.4);
  await page.keyboard.press('Escape'); await page.mouse.up();
  await expect(field).toHaveValue('initial-field'); await expect(left).toHaveValue('40');
  await dialog.getByLabel('Preview tool').selectOption('reshape'); await canvas.focus();
  await page.keyboard.down('ArrowRight'); await expect(left).toHaveValue('41');
  await page.keyboard.press('Escape'); await page.keyboard.up('ArrowRight');
  await expect(left).toHaveValue('40');
  expect(await page.evaluate(() => window.__ACOUSTIC_STATE_AUDIT__.commits.length)).toBe(0);
  await canvas.press('Shift+ArrowRight'); await expect(left).toHaveValue('50');
  await expect.poll(() => page.evaluate(() => window.__ACOUSTIC_STATE_AUDIT__.commits.length)).toBe(1);
  await page.evaluate(() => window.__ACOUSTIC_STATE_AUDIT__.supersede());
  await canvas.press('ArrowRight'); await expect(left).toHaveValue('50');
  await dialog.getByRole('button', { name: 'Apply selected field', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('revision changed');
  expect(await page.evaluate(() => window.__ACOUSTIC_STATE_AUDIT__.commits.length)).toBe(1);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('#return-focus')).toBeFocused();
});

test('acoustic draft stays editable through publication, reload and repeated typed edits', { tag: ['@boundary', '@workstation-typed-controls'] }, async ({ page }) => {
  const dialog = await mountEditor(page);
  await dialog.getByLabel('Priority', { exact: true }).fill('3');
  await dialog.getByRole('button', { name: 'Apply selected field', exact: true }).click();
  await expect(dialog.getByRole('status')).toHaveText('Acoustic field saved.');
  await dialog.getByLabel('Priority', { exact: true }).fill('4');
  await dialog.getByRole('button', { name: 'Apply selected field', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__ACOUSTIC_STATE_AUDIT__.commits.length)).toBe(2);
  await dialog.getByRole('button', { name: 'Reload fields from score', exact: true }).click();
  await dialog.getByLabel('Priority', { exact: true }).fill('5');
  await dialog.getByRole('button', { name: 'Apply selected field', exact: true }).click();
  expect(await page.evaluate(() => { const state = window.__ACOUSTIC_STATE_AUDIT__; return { priorities: state.commits.map(map => map.zones[0].priority), original: state.initial.zones[0].priority, frozen: Object.isFrozen(state.commits[0].zones[0]) }; })).toEqual({ priorities: [3, 4, 5], original: 0, frozen: true });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('#return-focus')).toBeFocused();
});

test('canceling a preview gesture leaves a mutable retry draft and newly drawn fields remain editable', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const dialog = await mountEditor(page);
  const preview = dialog.locator('canvas').first();
  await dialog.getByLabel('Preview tool', { exact: true }).selectOption('pan');
  await preview.scrollIntoViewIfNeeded(); let box = await preview.boundingBox();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4); await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.4); await preview.evaluate(element => element.releasePointerCapture(1)); await page.mouse.up();
  await dialog.getByLabel('Priority', { exact: true }).fill('2'); await dialog.getByRole('button', { name: 'Apply selected field', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__ACOUSTIC_STATE_AUDIT__.commits.length)).toBe(1);
  await dialog.getByLabel('Preview tool', { exact: true }).selectOption('rectangle'); await preview.scrollIntoViewIfNeeded(); box = await preview.boundingBox();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.3); await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.5, { steps: 4 }); await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__ACOUSTIC_STATE_AUDIT__.commits.length)).toBe(2);
  await dialog.getByLabel('Priority', { exact: true }).fill('6'); await dialog.getByRole('button', { name: 'Apply selected field', exact: true }).click();
  expect(await page.evaluate(() => window.__ACOUSTIC_STATE_AUDIT__.graph().acousticMap.zones.map(zone => zone.priority))).toEqual([2, 6]);
  expect(errors).toEqual([]); await dialog.getByRole('button', { name: 'Close', exact: true }).click();
});

test('field edits preserve unrelated returns and refuse malformed polygon or empty coordinates', { tag: ['@boundary','@workstation-typed-controls'] }, async ({ page }) => {
  await page.emulateMedia({ contrast: 'more' });
  const dialog = await mountEditor(page);
  const apply = dialog.getByRole('button', { name: 'Apply selected field', exact: true });
  const saved = () => page.evaluate(() => window.__ACOUSTIC_STATE_AUDIT__.commits.map(map => map.zones[0]));
  await expect(dialog.getByLabel('Selected-field fill')).not.toBeChecked();
  await dialog.getByLabel('Return glass', { exact: true }).fill('0.27');
  await dialog.getByLabel('Return pipe', { exact: true }).fill('0.5');
  await apply.click(); await expect.poll(async () => (await saved()).length).toBe(1);
  await dialog.getByLabel('Priority', { exact: true }).fill('9'); await apply.click();
  const entries = await saved();
  expect(entries[1].zoneSends).toEqual([{ returnId: 'felt', amount01: 0.12 }, { returnId: 'glass', amount01: 0.27 }, { returnId: 'pipe', amount01: 0.5 }]);
  expect(entries[1].worldRegion).toEqual(entries[0].worldRegion);
  expect(entries[1].tailPolicy).toBe('retain-onset-return');
  await dialog.getByLabel('Return glass', { exact: true }).fill('0');
  await dialog.getByLabel('Shape', { exact: true }).selectOption('polygon');
  const vertices = dialog.getByLabel('Polygon world vertices, one X,Y pair per line');
  for (const input of ['40,40\n160,160\n40,160\n160,40','40,40\n,90\n160,40','40,40\n50,50\n60,60']) {
    await vertices.fill(input); await apply.click(); expect(await saved()).toHaveLength(2);
  }
  await vertices.fill('40,40\n140,160\n160,40'); await apply.click();
  const [,, final] = await saved();
  expect(final.zoneSends).toEqual([entries[1].zoneSends[0], entries[1].zoneSends[2]]);
  expect(final.worldRegion.kind).toBe('polygon');
});

test('leaving Stage restores acoustic field publication without advancing the live world', { tag: ['@boundary','@workstation-typed-controls'] }, async ({ page }) => {
  await page.goto('/procgen.html?e2e=1&workstation=1&seed=42&lanes=3');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.terrain);
  const source = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, api = window.__PROCGEN_LANES__;
    studio.transport.pause(); api.pause();
    const { createOriginalAcousticMap, createOriginalAcousticZone } = await import('/js/midi/content/OriginalAcousticMap.js');
    const current = studio.getProject().procgen.physicalGraph;
    const acousticMap = createOriginalAcousticMap({ zones: [createOriginalAcousticZone({ zoneId: 'first',
      worldRegion: { kind: 'rectangle', bounds: { x1: 10, x2: 190, y1: 12, y2: 87 } } })] });
    studio.dispatch({ type: 'procgen/physicalGraph', graph: { ...current, revision: current.revision + 1, acousticMap } });
    await studio.handlers.stage(); await studio.handlers.stageExit(); studio.handlers.openAcousticFields();
    return { tick: api.world.tickIndex, terrain: api.world.terrainRevision, undo: studio.handlers.historyState().undo };
  });
  const dialog = page.getByRole('dialog', { name: 'Acoustic fields and world listener', exact: true });
  await dialog.getByLabel('Return felt', { exact: true }).fill('0.41');
  await dialog.getByRole('button', { name: 'Apply selected field', exact: true }).click();
  await expect(dialog.getByRole('status')).toHaveText('Acoustic field saved.');
  const after = await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, { world } = window.__PROCGEN_LANES__;
    return { amount: studio.getProject().procgen.physicalGraph.acousticMap.zones[0].zoneSends[0].amount01,
      tick: world.tickIndex, terrain: world.terrainRevision, undo: studio.handlers.historyState().undo };
  });
  expect(after).toEqual({ ...source, amount: 0.41, undo: source.undo + 1 });
});
