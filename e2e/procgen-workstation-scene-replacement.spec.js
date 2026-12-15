import { expect, test } from './helpers/workstationValidation.js';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { useWorkstationControl } from './helpers/workstationChrome.js';
test.beforeAll(async () => {
  test.setTimeout(120000);
  await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
});
const ready = async page => { await page.goto('/dist/browser/procgen.html?e2e=1&recipe=1&seed=42&lanes=2'); await page.waitForURL(/\/dist\/browser\/[a-f0-9]{64}\/procgen\.html\?/); await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.terrain); await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); }); };
const command = (page, name) => useWorkstationControl(page, page.locator('#procgenStudioFooter').getByRole('button', { name, exact: true }), { button: name }, 'click');
const review = page => page.getByRole('region', { name: 'Review project replacement', exact: true });
const source = page => page.evaluate(() => { const studio = window.__PROCGEN_STUDIO__; window.sceneReplacementSource = { world: window.__PROCGEN_LANES__.world, project: studio.getProject(), document: studio.getDocumentState() }; });
const unchanged = page => page.evaluate(() => ({ world: window.sceneReplacementSource.world === window.__PROCGEN_LANES__.world, project: window.sceneReplacementSource.project === window.__PROCGEN_STUDIO__.getProject(), document: window.__PROCGEN_STUDIO__.getDocumentState(), original: window.sceneReplacementSource.document }));
const prepare = async page => { await command(page, 'Scenes'); const dialog = page.getByRole('dialog', { name: 'Playable physical scores', exact: true }); await dialog.getByRole('searchbox').fill('One Foot, One Sound'); await dialog.getByRole('listbox', { name: 'Scene versions' }).getByRole('option').first().click(); await dialog.getByRole('button', { name: 'Prepare fresh', exact: true }).click(); await expect(dialog.getByRole('button', { name: 'Load fresh · stopped replacement', exact: true })).toBeEnabled({ timeout: 90000 }); return dialog; };
const discard = async page => { await expect(review(page)).toBeVisible(); await review(page).getByRole('button', { name: /^(?:Discard changes and replace|Replace project)$/ }).click(); };

test('native prepared-scene Cancel preserves a partial number and focuses its exact hosted action', { tag: ['@boundary', '@workstation-save-cancel'] }, async ({ page }, info) => {
  test.setTimeout(120000); await ready(page); await page.getByRole('button', { name: 'Edit Level value', exact: true }).first().click(); const field = page.locator('.parameter-entry-popover:visible input').first(); await field.fill('+'); await field.evaluate(element => { element.setSelectionRange(1, 1); window.sceneDraft = element; }); await source(page);
  const dialog = await prepare(page), load = dialog.getByRole('button', { name: 'Load fresh · stopped replacement', exact: true }); await load.click(); await expect(review(page)).toContainText('local text draft'); await expect(page.locator('dialog[open]')).toHaveCount(1); await expect(review(page).getByRole('button', { name: 'Save project, then replace', exact: true })).toBeHidden();
  await review(page).getByRole('button', { name: 'Cancel replacement', exact: true }).click(); await expect(load).toBeFocused(); const result = await unchanged(page); expect(result.world && result.project).toBe(true); expect(result.document).toEqual(result.original);
  expect(await page.evaluate(() => ({ value: window.sceneDraft.value, caret: window.sceneDraft.selectionStart, prepared: window.__PROCGEN_STUDIO__.getScenePreparationState().canApply, operation: window.__PROCGEN_STUDIO__.getOperationState() }))).toEqual({ value: '+', caret: 1, prepared: true, operation: null }); await info.attach('native-scene-draft-cancel', { body: JSON.stringify(result), contentType: 'application/json' });
});

for (const quota of [false, true]) test('native scene Save-before-replace retains one modal and the exact prepared candidate' + (quota ? ' through quota refusal and retry' : ''), { tag: ['@boundary', '@workstation-storage'] }, async ({ page }, info) => {
  test.setTimeout(150000); await ready(page); await page.evaluate(() => { const studio = window.__PROCGEN_STUDIO__, lane = studio.getProject().procgen.lanes[0]; studio.dispatch({ type: 'procgen/lane', laneId: lane.id, patch: { gain: .65 } }); }); await source(page);
  const dialog = await prepare(page), load = dialog.getByRole('button', { name: 'Load fresh · stopped replacement', exact: true });
  if (quota) await page.evaluate(() => { const put = window.IDBObjectStore.prototype.put; window.sceneQuota = true; window.IDBObjectStore.prototype.put = function(value, ...args) { if (window.sceneQuota && this.name === 'sessions' && value?.kind === 'document') throw new window.DOMException('Scene source quota refusal', 'QuotaExceededError'); return put.call(this, value, ...args); }; });
  for (let attempt = 0; attempt < (quota ? 2 : 1); attempt++) {
    await load.click(); await expect(review(page)).toBeVisible(); await review(page).getByRole('button', { name: 'Save project, then replace', exact: true }).click(); const name = page.getByRole('dialog', { name: 'Project name', exact: true }); await expect(name).toBeVisible(); await expect(page.locator('dialog[open]')).toHaveCount(1); await name.getByRole('textbox').fill('Kept scene source'); await name.getByRole('button', { name: 'Save', exact: true }).click();
    if (quota && attempt === 0) { await expect(dialog).toBeVisible(); const retained = await unchanged(page); expect(retained.world && retained.project).toBe(true); expect(retained.document).toEqual(retained.original); expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getScenePreparationState().canApply)).toBe(true); await expect(load).toBeFocused(); await page.evaluate(() => { window.sceneQuota = false; }); }
  }
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.sceneOrigin?.manifest.title)).toBe('One Foot, One Sound');
  const result = await page.evaluate(async () => { const studio = window.__PROCGEN_STUDIO__, { createProcgenSessionStorage } = await import('/js/app/procgen/workstation/ProcgenSessionStorage.js'), storage = createProcgenSessionStorage(); try { const page = await storage.listDocumentPage(), row = page.items.find(item => item.name === 'Kept scene source'), saved = await storage.loadDocument(row.id); return { document: studio.getDocumentState(), worldChanged: window.sceneReplacementSource.world !== window.__PROCGEN_LANES__.world, savedGain: saved.session.project.procgen.lanes[0].gain, playing: studio.transport.getState().playing, tick: window.__PROCGEN_LANES__.world.tickIndex, receipts: studio.getNoticeState().entries.map(entry => entry.receipt).filter(Boolean) }; } finally { storage.close(); } });
  expect(result).toMatchObject({ document: { id: null, dirty: true }, worldChanged: true, savedGain: .65, playing: false, tick: 0 }); expect(result.receipts.some(row => row.kind === 'scene' && row.outcome === 'committed')).toBe(true); expect(await page.locator('dialog[open]').count()).toBe(1); await info.attach('native-scene-save-replacement', { body: JSON.stringify({ quota, result }), contentType: 'application/json' });
});

test('native lesson cancellation keeps the source and a later explicit replacement loads an empty paused control', { tag: ['@boundary', '@workstation-storage'] }, async ({ page }, info) => {
  test.setTimeout(150000); await ready(page); await source(page); const dialog = await prepare(page); await dialog.getByRole('button', { name: 'Learn this physical cause', exact: true }).click(); const lesson = page.getByRole('region', { name: 'Learn physical music', exact: true }); const empty = lesson.getByRole('button', { name: 'Load empty control', exact: true }); await empty.click(); await expect(review(page)).toBeVisible(); await review(page).getByRole('button', { name: 'Cancel replacement', exact: true }).click(); await expect(empty).toBeEnabled(); const canceled = await unchanged(page); expect(canceled.world && canceled.project).toBe(true); expect(canceled.document).toEqual(canceled.original);
  await empty.click(); await discard(page); await expect(lesson).toContainText('Loaded paused'); const result = await page.evaluate(() => ({ replaced: window.sceneReplacementSource.world !== window.__PROCGEN_LANES__.world, playing: window.__PROCGEN_STUDIO__.transport.getState().playing, actors: window.__PROCGEN_LANES__.world.activeCount, tick: window.__PROCGEN_LANES__.world.tickIndex, operation: window.__PROCGEN_STUDIO__.getOperationState() })); expect(result).toEqual({ replaced: true, playing: false, actors: 0, tick: 0, operation: null }); await info.attach('native-lesson-reviewed-replacement', { body: JSON.stringify({ canceled, result }), contentType: 'application/json' });
});

test('native active parameter gesture refuses replacement before admission and fresh input works after release', { tag: ['@boundary', '@workstation-save-cancel'] }, async ({ page }, info) => {
  await ready(page); const knob = page.getByRole('slider', { name: 'Level', exact: true }).first(), box = await knob.boundingBox(); await source(page); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 10);
  const held = await page.evaluate(async () => { const studio = window.__PROCGEN_STUDIO__, before = studio.getReplacementReview(); return { before, accepted: await studio.handlers.new({ review: true }), after: studio.getReplacementReview(), operation: studio.getOperationState() }; }); expect(held.before.gestures).toBeGreaterThan(0); expect(held.accepted).toBe(false); expect(held.after.gestures).toBe(held.before.gestures); expect(held.operation).toBe(null); await page.mouse.up();
  await command(page, 'New'); await expect(review(page)).toBeVisible(); await review(page).getByRole('button', { name: 'Cancel replacement', exact: true }).click(); const before = await knob.getAttribute('aria-valuenow'); await knob.focus(); await page.keyboard.press('ArrowDown'); await expect(knob).not.toHaveAttribute('aria-valuenow', before); await info.attach('native-replacement-held-gesture', { body: JSON.stringify(held), contentType: 'application/json' });
});

test('native private Prelisten retains its owner during replacement review until the source Stop control retires it', { tag: ['@boundary', '@workstation-local-audio'] }, async ({ page }, info) => {
  test.setTimeout(180000); await ready(page); await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.openPrelistenMonitor()); const monitor = page.getByRole('region', { name: 'PRELISTEN monitor', exact: true }); await monitor.getByRole('button', { name: 'Enable prelisten audio', exact: true }).click(); await monitor.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click(); await expect(monitor.getByLabel('Prelisten route')).toContainText('ready');
  await source(page); const dialog = await prepare(page); await dialog.getByRole('button', { name: 'Rehearse locally', exact: true }).click(); await expect.poll(() => page.evaluate(() => {
    const state = window.__PROCGEN_STUDIO__.getScenePreparationState();
    if (state.error) throw new Error(state.error.message);
    return state.preview?.state;
  }), { timeout: 120000 }).toBe('isolated-local');
  const rates = await page.evaluate(() => {
    const { renderRate, outputRate } = window.__PROCGEN_STUDIO__.getScenePreparationState().preview;
    return { renderRate, outputRate };
  });
  expect(rates.outputRate).toBeGreaterThan(0);
  expect(rates.renderRate).toBe([44100, 48000, 96000].includes(rates.outputRate) ? rates.outputRate : 48000);
  await dialog.getByRole('button', { name: 'Load fresh · stopped replacement', exact: true }).click(); await expect(review(page)).toContainText('Stop preview'); await expect(review(page).getByRole('button', { name: /^(?:Discard changes and replace|Replace project)$/ })).toBeDisabled(); await expect(review(page).getByRole('button', { name: 'Save project, then replace', exact: true })).toBeHidden(); await review(page).getByRole('button', { name: 'Cancel replacement', exact: true }).click(); const retained = await unchanged(page); expect(retained.world && retained.project).toBe(true);
  await dialog.getByRole('button', { name: 'Stop rehearsal', exact: true }).click();
  await expect(dialog.getByRole('listbox', { name: 'Scene versions' }).getByRole('option', { selected: true })).toBeFocused();
  await expect(dialog.getByRole('searchbox')).toHaveValue('One Foot, One Sound');
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getScenePreparationState()?.preview)).toBeNull(); await dialog.getByRole('button', { name: 'Load fresh · stopped replacement', exact: true }).click(); await discard(page); await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.sceneOrigin?.manifest.title)).toBe('One Foot, One Sound'); await info.attach('native-scene-prelisten-review', { body: JSON.stringify(retained), contentType: 'application/json' });
});


test('native lesson Skip and Close return focus without loading a world or enabling output', { tag: ['@boundary', '@workstation-physical-music', '@workstation-save-cancel'] }, async ({ page }, info) => {
  test.setTimeout(150000); await ready(page); await source(page);
  const scenes = page.locator('#procgenStudioFooter').getByRole('button', { name: 'Scenes', exact: true }), lesson = page.getByRole('region', { name: 'Learn physical music', exact: true });
  for (const action of ['Skip · explore freely', 'Close lessons']) {
    const dialog = await prepare(page); await dialog.getByRole('button', { name: 'Learn this physical cause', exact: true }).click(); await expect(lesson).toBeVisible();
    await lesson.getByRole('button', { name: action, exact: true }).click(); await expect(lesson).toBeHidden(); await expect(scenes).toBeFocused();
    const retained = await unchanged(page); expect(retained.world && retained.project).toBe(true); expect(retained.document).toEqual(retained.original);
    expect(await page.evaluate(() => ({ playing: window.__PROCGEN_STUDIO__.transport.getState().playing, operation: window.__PROCGEN_STUDIO__.getOperationState() }))).toEqual({ playing: false, operation: null });
  }
  await info.attach('native-lesson-skip-close-context', { body: JSON.stringify(await unchanged(page)), contentType: 'application/json' });
});

test('an active physical take excludes fresh scene preparation and remains recoverable after the refusal @boundary', async ({ page }) => {
  test.setTimeout(120000); await ready(page); await source(page);
  const takeId = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, take = await studio.handlers.startCausalTake({ takeName: 'Keep scene source' });
    window.__PROCGEN_LANES__.step(2); return take.takeId;
  });
  expect(takeId).toBeTruthy();
  await command(page, 'Scenes');
  const dialog = page.getByRole('dialog', { name: 'Playable physical scores', exact: true });
  await dialog.getByRole('searchbox').fill('One Foot, One Sound');
  await dialog.getByRole('listbox', { name: 'Scene versions' }).getByRole('option').first().click();
  await dialog.getByRole('button', { name: 'Prepare fresh', exact: true }).click();
  await expect(dialog).toContainText(/Finish active world, history and recording operations|finish.*recording/i, { timeout: 15000 });
  await expect(dialog.getByRole('button', { name: 'Load fresh · stopped replacement', exact: true })).toBeDisabled();
  const state = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, api = studio.handlers, active = api.causalTakeState().active;
    const stopped = await studio.stopCausalTake();
    return { active: active?.takeId, stopped, recording: api.causalTakeState().recording, midi: studio.getMidiRecordingState().recording,
      thru: studio.getMidiRecordingState().thru, playing: studio.transport.getState().playing };
  });
  expect(state).toMatchObject({ active: takeId, stopped: { takeId, complete: true }, recording: false, midi: false, thru: false, playing: false });
  expect(state.stopped.durableSequence).toBe(state.stopped.admittedSequence);
  const result = await unchanged(page); expect(result.world && result.project).toBe(true);
});

test('a desktop without browser audio can observe the empty control and predict with no hearing grade @boundary', async ({ page }) => {
  test.setTimeout(150000);
  await page.addInitScript(() => {
    for (const key of ['AudioContext', 'webkitAudioContext']) Object.defineProperty(window, key, { value: undefined, configurable: true });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  const scores = await prepare(page);
  await scores.getByRole('button', { name: 'Learn this physical cause' }).press('Enter');
  const lesson = page.getByRole('region', { name: 'Learn physical music' });
  const button = name => lesson.getByRole('button', { name, exact: true });
  await expect(lesson).toContainText('Browser audio is unavailable');
  await button('Load empty control').press('Enter'); await discard(page);
  await expect(lesson).toContainText('Loaded paused');
  await page.evaluate(() => window.__PROCGEN_LANES__.step());
  await expect(button('Load lesson setup')).toBeEnabled();
  await button('Load lesson setup').press('Enter'); await discard(page);
  await expect(lesson.getByLabel('Your prediction')).toBeEnabled();
  await source(page);
  await lesson.getByLabel('Your prediction').fill('The new pickup will move the crossing.');
  await button('Keep prediction · observe baseline').press('Enter');
  await expect(lesson).toContainText('unchanged physical baseline');
  await expect(button('I heard the difference · self report')).toBeDisabled();
  await button('Skip · explore freely').press('Enter');
  const retained = await unchanged(page);
  expect(retained.world && retained.project).toBe(true); expect(retained.document).toEqual(retained.original);
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getPlaybackState().enabled)).toBe(false);
});

test('keyboard lesson navigation and canceled reset preserve the project without audio @boundary', async ({ page }) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page); await source(page);
  const scores = await prepare(page);
  await scores.getByRole('button', { name: 'Learn this physical cause' }).press('Enter');
  const lesson = page.getByRole('region', { name: 'Learn physical music' });
  const button = name => lesson.getByRole('button', { name, exact: true });
  await expect(lesson.getByRole('heading')).toBeFocused();
  await button('Next lesson').press('Enter');
  await expect(lesson.getByRole('heading')).toContainText('Space Becomes Rhythm');
  await button('Back').press('Enter');
  await expect(lesson.getByRole('heading')).toContainText('One Foot, One Sound');
  await expect(button('I heard the difference · self report')).toBeDisabled();
  await button('Reset attempt').press('Enter');
  await expect(review(page)).toBeVisible();
  await review(page).getByRole('button', { name: 'Cancel replacement' }).press('Enter');
  await expect(button('Reset attempt')).toBeEnabled();
  await expect(button('Load lesson setup')).toBeDisabled();
  await button('Reset saved lesson progress').press('Enter');
  await button('Close lessons').press('Enter');
  await expect(lesson).toBeHidden();
  const retained = await unchanged(page);
  expect(retained.world && retained.project).toBe(true);
  expect(retained.document).toEqual(retained.original);
});

test('installed scores reopen offline and load the exact keyboard selection without enabling output @boundary', async ({ page, context }) => {
  test.setTimeout(150000);
  await ready(page);
  const first = await prepare(page);
  const firstProof = await page.evaluate(() => window.__PROCGEN_STUDIO__.getScenePreparationState().prepared.preflight.sceneHash);
  await first.getByRole('button', { name: 'Close', exact: true }).press('Enter');
  await context.setOffline(true);
  try {
    await page.reload();
    await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.terrain);
    await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
    await source(page);
    await page.locator('#procgenStudioFooter').getByRole('button', { name: 'Scenes', exact: true }).press('Enter');
    const scores = page.getByRole('dialog', { name: 'Playable physical scores' });
    await scores.getByRole('searchbox').fill('One Foot, One Sound');
    await scores.getByRole('option', { name: /One Foot, One Sound/ }).first().press('Enter');
    const detail = scores.getByRole('region', { name: 'Selected physical score' });
    await detail.locator('summary').press('Enter');
    await expect(detail).toContainText('procgen-workstation-source');
    await scores.getByRole('button', { name: 'Prepare fresh', exact: true }).press('Enter');
    const load = scores.getByRole('button', { name: 'Load fresh · stopped replacement' });
    await expect(load).toBeEnabled({ timeout: 60000 });
    expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getScenePreparationState().prepared.preflight.sceneHash)).toEqual(firstProof);
    expect(await unchanged(page)).toMatchObject({ world: true, project: true });
    await load.press('Enter');
    await review(page).getByRole('button', { name: /^(?:Discard changes and replace|Replace project)$/ }).press('Enter');
    await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.sceneOrigin?.manifest.title)).toBe('One Foot, One Sound');
    expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getPlaybackState().enabled)).toBe(false);
  } finally { await context.setOffline(false); }
});

test('Stage retires old readiness on filtering and keeps only the final prepared score for GO @boundary', async ({ page }) => {
  test.setTimeout(180000);
  await ready(page); await source(page);
  await page.getByRole('button', { name: 'Stage mode', exact: true }).press('Enter');
  const strip = page.locator('.studio-scene-cue'), go = strip.getByRole('button', { name: 'GO · stop and load' });
  await expect(go).toBeDisabled();
  await strip.getByRole('button', { name: 'Choose NEXT' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Playable physical scores' });
  const query = dialog.getByRole('searchbox'), detail = dialog.getByRole('region', { name: 'Selected physical score' });
  const load = dialog.getByRole('button', { name: 'Load fresh · stopped replacement' });
  const choose = async title => {
    await query.fill(title);
    await dialog.getByRole('option', { name: new RegExp(title, 'i') }).first().press('Enter');
    await expect(detail.getByRole('heading')).toContainText(title);
    await expect(load).toBeDisabled();
    await expect(dialog).not.toContainText('Ready: replaces world');
    await dialog.getByRole('button', { name: 'Prepare fresh', exact: true }).press('Enter');
    await expect(load).toBeEnabled({ timeout: 60000 });
  };
  await choose('One Foot, One Sound');
  await query.fill('unavailable-score-98765');
  await expect(dialog).toContainText('No scenes match');
  await expect(load).toBeDisabled();
  await choose('Space Becomes Rhythm');
  await choose('Work Becomes Percussion');
  await detail.locator('summary').press('Enter');
  await expect(detail).toContainText('procgen-workstation-source');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(strip).toContainText('NEXT · Work Becomes Percussion');
  await expect(go).toBeEnabled();
  const retained = await unchanged(page);
  expect(retained.world && retained.project).toBe(true);
  expect(retained.document).toEqual(retained.original);
  await go.press('Enter');
  await expect(review(page)).toBeVisible();
  await review(page).getByRole('button', { name: 'Cancel replacement' }).press('Enter');
  await expect(go).toBeEnabled();
  await strip.getByRole('button', { name: 'Panic', exact: true }).press('Enter');
  await strip.getByRole('button', { name: 'Exit stage' }).press('Enter');
  await expect(strip).toBeHidden();
  expect((await unchanged(page)).world).toBe(true);
});

test('physical help resolves every example to an installed lesson without starting audio or replacing the project @boundary', async ({ page }) => {
  test.setTimeout(100000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  const actorId = await page.evaluate(() => {
    const lanes = window.__PROCGEN_LANES__, studio = window.__PROCGEN_STUDIO__;
    for (let step = 0; step < 64 && lanes.world.actors.length < 2; step++) lanes.step();
    lanes.renderer.render(true);
    const actor = lanes.renderer.presentation.getSnapshot()?.entities.find(value => value.kind === 'actor');
    if (!actor || !studio.getWorldInspector().select(actor.id)) throw new Error('A presented actor is required for selected help.');
    return studio.getWorldInspector().getState().selection.actorId;
  });
  await source(page);
  const menu = page.locator('.studio-transport-overflow');
  const help = page.getByRole('dialog', { name: 'Physical music help and selected cause' });
  const lesson = page.getByRole('region', { name: 'Learn physical music' });
  const open = async () => {
    if (!await menu.evaluate(element => element.open)) await menu.locator('summary').press('Space');
    await menu.getByRole('button', { name: 'Why no sound?', exact: true }).press('Enter');
    await expect(help.getByRole('searchbox')).toBeFocused();
  };
  await open();
  await expect(help).toContainText('Observed physical cause');
  await expect(help.getByRole('heading', { name: /Selected cause/ })).toContainText('Actor ' + actorId);
  await expect(help).toContainText('Hearing is unverified');
  const downloads = [];
  page.on('download', file => downloads.push(file));
  const download = help.getByRole('button', { name: 'Download selected sound report' });
  const nextActorId = await download.evaluate(button => {
    const inspector = window.__PROCGEN_STUDIO__.getWorldInspector();
    const selected = inspector.getState().selection.actorId;
    const actors = window.__PROCGEN_LANES__.renderer.presentation.getSnapshot().entities.filter(entity => entity.kind === 'actor');
    for (const actor of actors) {
      if (inspector.select(actor.id) && inspector.getState().selection.actorId !== selected) {
        // Change the selection and request a download in the same frame,
        // before the scheduled help refresh can catch up.
        button.click();
        return inspector.getState().selection.actorId;
      }
    }
    throw new Error('Expected two distinct presented actors.');
  });
  expect(nextActorId).not.toBe(actorId);
  await expect(help).toContainText('Review the updated cause before downloading');
  await expect(help.getByRole('heading', { name: /Selected cause/ })).toContainText('Actor ' + nextActorId);
  const saving = page.waitForEvent('download');
  await download.press('Enter');
  const file = await saving;
  expect(file.suggestedFilename()).toBe('selected-sound.json');
  const report = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(report).toMatchObject({ schema: 'lemmings-selected-sound/v1', scope: 'selected-actor-in-lane;shared-return-unattributed', acousticReceipt: false, pcmIncluded: false });
  expect(report.events.length).toBeLessThanOrEqual(16);
  expect(downloads).toHaveLength(1);
  expect(await file.failure()).toBeNull();
  await expect(help).not.toContainText('Command unavailable in this view');
  await help.locator('summary').press('Enter');
  await expect(help.locator('dl')).toContainText('Save the current project');
  const examples = await help.locator('button[data-lesson-id]').evaluateAll(buttons => [...new Set(buttons.map(button => button.dataset.lessonId))]);
  expect(examples).toEqual(expect.arrayContaining(['space-becomes-rhythm', 'one-foot-one-sound', 'make-and-keep', 'hear-the-fossil', 'move-the-memory']));
  await help.getByRole('searchbox').fill('no-matching-example-8672');
  await expect(help).toContainText('No matching topics');
  for (const [index, id] of examples.entries()) {
    if (index) await open();
    const name = id.replaceAll('-', ' ');
    await help.getByRole('searchbox').fill(name);
    const find = help.getByRole('button', { name: 'Find lesson · ' + name, exact: true }).first();
    await expect(find).toBeVisible();
    await find.press('Enter');
    await expect(lesson.getByRole('heading')).toBeFocused({ timeout: 15000 });
    await expect(lesson.getByRole('heading')).toHaveAttribute('data-lesson-id', 'lesson.' + id);
    await expect(lesson.getByRole('button', { name: 'I heard the difference · self report' })).toBeDisabled();
    await lesson.getByRole('button', { name: 'Close lessons' }).press('Enter');
  }
  const retained = await unchanged(page);
  expect(retained.world && retained.project).toBe(true);
  expect(retained.document).toEqual(retained.original);
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getPlaybackState().enabled)).toBe(false);
});

test('Stage withdraws GO during master capture and retires private rehearsal before desktop takeover @boundary', async ({ page, context }) => {
  test.setTimeout(210000);
  await ready(page);
  const second = await context.newPage();
  await ready(second);
  await page.bringToFront();
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.openPrelistenMonitor());
  const monitor = page.getByRole('region', { name: 'PRELISTEN monitor', exact: true });
  await monitor.getByRole('button', { name: 'Enable prelisten audio', exact: true }).click();
  await monitor.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click();
  await expect(monitor.getByLabel('Prelisten route')).toContainText('ready');
  await source(page);
  await page.getByRole('button', { name: 'Stage mode', exact: true }).press('Enter');
  const strip = page.locator('.studio-scene-cue'), go = strip.getByRole('button', { name: 'GO · stop and load' });
  const dialog = page.getByRole('dialog', { name: 'Playable physical scores' });
  const select = async () => {
    await strip.getByRole('button', { name: 'Choose NEXT' }).press('Enter');
    await dialog.getByRole('searchbox').fill('One Foot, One Sound');
    await dialog.getByRole('option', { name: /One Foot, One Sound/ }).first().press('Enter');
    await dialog.getByRole('button', { name: 'Prepare fresh', exact: true }).press('Enter');
    await expect(dialog.getByRole('button', { name: 'Rehearse locally', exact: true })).toBeEnabled({ timeout: 60000 });
  };
  await select(); await page.keyboard.press('Escape'); await expect(go).toBeEnabled();
  const preparedId = await page.evaluate(() => window.__PROCGEN_STUDIO__.getScenePreparationState().prepared.operationId);
  await page.keyboard.press('Tab');
  await page.evaluate(() => document.querySelector('#procgenPresentationRoot').requestFullscreen());
  await page.waitForFunction(() => document.fullscreenElement?.id === 'procgenPresentationRoot');
  await page.evaluate(() => document.exitFullscreen());
  await expect(go).toBeEnabled();
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getScenePreparationState().prepared.operationId)).toBe(preparedId);
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.openMasterCapture());
  const capture = page.getByRole('dialog', { name: 'Record browser master', exact: true });
  await capture.getByLabel('Maximum audio capture duration').selectOption('30');
  await capture.getByRole('button', { name: 'Start master capture', exact: true }).click();
  await expect(capture.getByRole('status')).toContainText('recording');
  await expect(go).toBeDisabled();
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.stageGo())).toBe(false);
  await capture.getByRole('button', { name: 'Stop capture', exact: true }).click();
  await expect(capture.getByRole('status')).toHaveText(/^(ready|partial) ·/);
  await capture.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(go).toBeEnabled();
  await select();
  const scene = () => page.evaluate(() => window.__PROCGEN_STUDIO__.getScenePreparationState());
  const play = async () => {
    await dialog.getByRole('button', { name: 'Rehearse locally', exact: true }).press('Enter');
    await expect.poll(async () => {
      const snapshot = await scene();
      if (snapshot.error) throw new Error(snapshot.error.message);
      return snapshot.preview?.state;
    }, { timeout: 60000 }).toBe('isolated-local');
  };
  await play();
  await dialog.getByRole('group', { name: 'Output safety' }).getByRole('button', { name: 'Panic' }).press('Enter');
  await expect.poll(scene).toMatchObject({ preview: null, stoppingPreview: false });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  const stageMonitor = strip.locator('.studio-stage-monitor');
  if (!await stageMonitor.evaluate(node => node.open)) await stageMonitor.locator('summary').press('Enter');
  await expect(monitor.getByLabel('Prelisten route')).toContainText('requires-revalidation');
  await monitor.getByRole('button', { name: 'Rehearsal on live output', exact: true }).press('Enter');
  await expect(monitor.getByLabel('Prelisten route')).toContainText('ready');
  await select(); await play();
  await second.bringToFront();
  await second.getByRole('button', { name: 'Stage mode', exact: true }).press('Enter');
  const otherStrip = second.locator('.studio-scene-cue');
  const take = otherStrip.getByRole('button', { name: 'Take over browser output', exact: true });
  await expect(otherStrip).toContainText('Another tab owns performance output');
  await expect(otherStrip.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
  expect(await second.evaluate(() => window.__PROCGEN_STUDIO__.handlers.stagePlay())).toBe(false);
  await take.press('Enter');
  await expect.poll(() => second.evaluate(() => window.__PROCGEN_STUDIO__.getPlaybackState().enabled)).toBe(true);
  await expect(take).toBeHidden();
  await expect(otherStrip.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  expect(await second.evaluate(() => window.__PROCGEN_STUDIO__.transport.getState().playing)).toBe(false);
  expect(await scene()).toMatchObject({ preview: null, prepared: null, selection: null, canApply: false });
  await expect(go).toBeDisabled();
  expect(await unchanged(page)).toMatchObject({ world: true, project: true });
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getPlaybackState().enabled)).toBe(false);
});

test('physical lanes reach the wind, bow, brush and ribbon processors at desktop rate @boundary', async ({ page }, info) => {
  test.setTimeout(210000);
  await ready(page);
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.configureAudioRuntime({ preferredSampleRate: 48000 }));
  await page.locator('#procgenListen').click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.audioRuntimeState().observation.actualSampleRate)).toBe(48000);
  const evidence = [];
  for (const [title, engineId] of [['Breathing Stairwell', 'worklet-wind'], ['Bow Orchard', 'worklet-friction'], ['Held brush', 'worklet-friction'], ['Material Ribbon', 'worklet-texture']]) {
    await command(page, 'Scenes');
    const dialog = page.getByRole('dialog', { name: 'Playable physical scores' });
    await dialog.getByRole('searchbox').fill(title);
    await dialog.getByRole('option', { name: new RegExp(title) }).first().press('Enter');
    await dialog.getByRole('button', { name: 'Prepare fresh', exact: true }).press('Enter');
    await expect.poll(() => page.evaluate(() => {
      const state = window.__PROCGEN_STUDIO__.getScenePreparationState();
      if (state.error) throw new Error(state.error.message);
      return state.canApply;
    }), { timeout: 60000 }).toBe(true);
    await dialog.getByRole('button', { name: 'Load fresh · stopped replacement' }).press('Enter');
    await discard(page);
    await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.sceneOrigin?.manifest.title)).toContain(title);
    if (await dialog.isVisible()) await dialog.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await page.evaluate(() => {
      const studio = window.__PROCGEN_STUDIO__;
      if (studio.handlers.audioRuntimeState().workloadProfile !== 'duet') {
        const receipt = studio.handlers.configureAudioWorkload('duet');
        if (receipt.status !== 'applied') throw new Error(JSON.stringify(receipt));
      }
      // The first falling tick starts the audio timeline. Do not pause
      // just the simulation while the sound clock continues to advance.
      studio.play();
    });
    const read = () => page.evaluate(engine => {
      const status = window.__PROCGEN_STUDIO__.getPhysicalOutputDiagnostics({ requestSourceDiagnostics: true, includeSourceTraces: true });
      if (status.instruments.failures.length) throw new Error(JSON.stringify(status.instruments.failures));
      return status.sourceRender.renderers.filter(row => row.assignedLanes && row.diagnostics.engineId === engine)
        .map(({ diagnostics }) => ({ ready: diagnostics.readiness, applied: diagnostics.counters.applied, faults: diagnostics.counters.faults,
          voices: [...new Set(diagnostics.traces.filter(row => row.stage === 'render-kernel-applied' && row.voiceId).map(row => row.voiceId))] }));
    }, engineId);
    const count = engineId === 'worklet-texture' ? 1 : 2;
    await expect.poll(async () => (await read()).map(row => row.ready)).toEqual(Array(count).fill('ready'));
    try { await expect.poll(async () => (await read()).map(row => row.applied > 1 && row.voices.length > 0), { timeout: 12000 }).toEqual(Array(count).fill(true)); }
    catch (error) {
      const detail = await page.evaluate(() => {
        const studio = window.__PROCGEN_STUDIO__, status = studio.getPhysicalOutputDiagnostics({ requestSourceDiagnostics: true, includeSourceTraces: true });
        return { budget: studio.handlers.audioRuntimeState().workloadProfile, reasons: status.dispatch.receipts.filter(r => r.status === 'rejected').slice(0, 5).map(r => [r.intentId,r.reason]), clock: status.clock, tick: window.__PROCGEN_LANES__.world.tickIndex,
          children: status.sourceRender.renderers.filter(row => row.assignedLanes).map(({ diagnostics }) => [diagnostics.engineId, diagnostics.counters, diagnostics.traces.slice(0, 2)]) };
      });
      throw new Error(title + JSON.stringify(detail) + error.message);
    }
    const lanes = await read();
    expect(lanes.map(row => row.faults)).toEqual(Array(count).fill(0));
    expect(new Set(lanes.map(row => row.voices[0])).size).toEqual(count);
    evidence.push({ title, engineId, lanes });
    await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  }
  await info.attach('owned-gesture-receipts', { body: JSON.stringify(evidence), contentType: 'application/json' });
});
