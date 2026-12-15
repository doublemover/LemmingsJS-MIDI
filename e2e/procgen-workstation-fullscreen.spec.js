import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { withNativeDesktopZoom } from './helpers/nativeDesktopZoom.js';
import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';
import { useWorkstationControl } from './helpers/workstationChrome.js';
import { MIN_DESKTOP_VIEWPORT } from './helpers/desktopViewports.js';
import { expect, test } from '@playwright/test';

test('browser fullscreen policy rejection preserves the desktop world and local performance ownership', { tag: '@boundary' }, async ({ page }) => {
  test.setTimeout(90000); await page.setViewportSize(MIN_DESKTOP_VIEWPORT);
  await page.route(/\/procgen\.html(?:\?|$)/, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'permissions-policy': 'fullscreen=()' } });
  });
  await page.goto('/procgen.html?e2e=1&seed=42&lanes=3');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.terrain);
  const before = await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__; studio.transport.pause(); window.policyWorld = window.__PROCGEN_LANES__.world;
    window.policyCanvas = document.getElementById('gameCanvas'); window.policyProject = JSON.stringify(studio.getProject());
    return { revision: studio.getDocumentState(), output: studio.getPlaybackState().enabled, recording: studio.state.recording, thru: studio.state.thru, tick: window.policyWorld.tickIndex };
  });
  await page.locator('.studio-transport-overflow summary').click(); await page.getByRole('button', { name: 'Expand fullscreen', exact: true }).click();
  await expect(page.locator('.studio-status')).toContainText('Fullscreen could not start');
  const after = await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__;
    return { revision: studio.getDocumentState(), output: studio.getPlaybackState().enabled, recording: studio.state.recording, thru: studio.state.thru, tick: window.__PROCGEN_LANES__.world.tickIndex,
      sameWorld: window.policyWorld === window.__PROCGEN_LANES__.world, sameCanvas: window.policyCanvas === document.getElementById('gameCanvas'),
      sameProject: window.policyProject === JSON.stringify(studio.getProject()), fullscreen: document.fullscreenElement };
  });
  expect(after).toEqual({ ...before, sameWorld: true, sameCanvas: true, sameProject: true, fullscreen: null });
  await expect(page.getByRole('button', { name: 'Expand fullscreen', exact: true })).toBeEnabled();
});

test('production workstation reaccepts the same world and canvas after fullscreen geometry changes', { tag: ['@boundary'] }, async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize(MIN_DESKTOP_VIEWPORT);
  await page.goto('/procgen.html?e2e=1&seed=42&lanes=3');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.terrain);
  await page.evaluate(() => {
    window.__PROCGEN_STUDIO__.transport.pause();
    window.fullscreenWorld = window.__PROCGEN_LANES__.world;
    window.fullscreenCanvas = document.getElementById('gameCanvas');
    const renderer = window.__PROCGEN_LANES__.renderer;
    window.fullscreenPresentationRelease = renderer.presentation.subscribe(() => {});
    renderer.render(false);
  });
  await page.waitForFunction(() => window.__PROCGEN_LANES__.renderer.presentation.getSnapshot());
  const geometry = () => page.evaluate(() => {
    const renderer = window.__PROCGEN_LANES__.renderer;
    const snapshot = renderer.presentation.getSnapshot();
    const rect = document.getElementById('gameCanvas').getBoundingClientRect();
    return { fullscreen: document.fullscreenElement?.id || null, snapshot: !!snapshot,
      width: snapshot?.rect.width, height: snapshot?.rect.height,
      domWidth: rect.width, domHeight: rect.height,
      sameWorld: window.fullscreenWorld === window.__PROCGEN_LANES__.world,
      sameCanvas: window.fullscreenCanvas === document.getElementById('gameCanvas'),
      stagePreparing: document.getElementById('procgenStudioStage').dataset.presentation === 'preparing' };
  });
  await page.locator('.studio-transport-overflow summary').click();
  await page.getByRole('button', { name: 'Expand fullscreen' }).click();
  await page.waitForFunction(() => document.fullscreenElement?.id === 'procgenPresentationRoot');
  await expect.poll(geometry).toMatchObject({ fullscreen: 'procgenPresentationRoot', snapshot: true,
    sameWorld: true, sameCanvas: true, stagePreparing: false });
  const entered = await geometry();
  expect(entered.width).toBeCloseTo(entered.domWidth, 0);
  expect(entered.height).toBeCloseTo(entered.domHeight, 0);

  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(geometry).toMatchObject({ fullscreen: null, snapshot: true,
    sameWorld: true, sameCanvas: true, stagePreparing: false });
  await page.setViewportSize({ width: 2560, height: 1440 });
  await expect.poll(geometry).toMatchObject({ snapshot: true, sameWorld: true, sameCanvas: true, stagePreparing: false });
  const resized = await geometry();
  expect(resized.width).toBeCloseTo(resized.domWidth, 0);
  expect(resized.height).toBeCloseTo(resized.domHeight, 0);

  await page.getByRole('button', { name: 'Expand fullscreen' }).click();
  await expect.poll(geometry).toMatchObject({ fullscreen: 'procgenPresentationRoot', snapshot: true,
    sameWorld: true, sameCanvas: true, stagePreparing: false });
  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(geometry).toMatchObject({ fullscreen: null, snapshot: true,
    sameWorld: true, sameCanvas: true, stagePreparing: false });
  await page.evaluate(() => window.fullscreenPresentationRelease());
});

test('keyboard fullscreen keeps the desktop draft, scene and accepted geometry across native zoom @boundary', async ({ baseURL }, info) => {
  test.setTimeout(180000);
  await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
  await withNativeDesktopZoom(baseURL, async ({ page, setZoom, read }) => {
    page.setDefaultTimeout(12000);
    await page.goto(baseURL + '/dist/browser/procgen.html?e2e=1&recipe=1&seed=42&lanes=2');
    await pauseWorkstationWhenReady(page, { timeout: 90000, retryLoading: true });
    const before = await page.evaluate(() => {
      const api = window.__PROCGEN_LANES__, studio = window.__PROCGEN_STUDIO__;
      window.fullscreenFixture = { api, studio, world: api.world, canvas: document.getElementById('gameCanvas'),
        release: api.renderer.presentation.subscribe(() => {}) };
      api.renderer.render(false);
      return { tick: api.world.tickIndex, revision: studio.getDocumentState(), project: JSON.stringify(studio.getProject()), enabled: studio.getPlaybackState().enabled };
    });
    const geometry = async fullscreen => {
      await page.waitForFunction(expected => {
        const fixture = window.fullscreenFixture, snapshot = fixture.api.renderer.presentation.getSnapshot();
        const rect = fixture.canvas.getBoundingClientRect();
        return (document.fullscreenElement?.id === 'procgenPresentationRoot') === expected && !!snapshot &&
          !document.querySelector('.studio-sequences').inert && !fixture.studio.state.presentationTransition &&
          ['top','left','width','height'].every(key => Math.abs(snapshot.rect[key] - rect[key]) < 1);
      }, fullscreen, { timeout: 15000 });
      const native = await read();
      expect(native.width).toBeGreaterThanOrEqual(1920); expect(native.height).toBeGreaterThanOrEqual(1080);
      await expect(page.locator('#procgenPanic')).toBeVisible();
      return { width: native.width, height: native.height, zoom: native.zoom, dpr: native.dpr };
    };
    const menu = page.locator('.studio-transport-overflow summary'), enter = page.getByRole('button', { name: 'Expand fullscreen', exact: true });
    await menu.press('Enter'); await enter.press('Enter');
    const observations = [await geometry(true)];
    const exit = page.locator('#studioFullscreenExit'); await expect(exit).toBeVisible();
    const bpm = page.getByRole('spinbutton', { name: 'BPM', exact: true });
    await bpm.fill('401'); await bpm.press('Enter'); await expect(bpm).toHaveAttribute('aria-invalid', 'true');
    await setZoom(2); observations.push(await geometry(true));
    await expect(bpm).toHaveValue('401'); await expect(bpm).toHaveAttribute('aria-invalid', 'true');
    await exit.click(); observations.push(await geometry(false));
    await expect(bpm).toHaveValue('401'); await bpm.press('Escape'); await expect(bpm).not.toHaveValue('401');
    if (!await enter.isVisible()) await menu.press('Enter');
    await enter.press('Enter', { timeout: 5000 }); observations.push(await geometry(true));
    await useWorkstationControl(page, page.locator('#procgenStudioFooter').getByRole('button', { name: 'Scenes', exact: true }), { button: 'Scenes' }, 'click');
    const dialog = page.getByRole('dialog', { name: 'Playable physical scores', exact: true });
    const search = dialog.getByRole('searchbox'); await search.fill('One Foot, One Sound');
    await dialog.getByRole('listbox', { name: 'Scene versions' }).getByRole('option').first().click();
    await dialog.getByRole('button', { name: 'Prepare fresh', exact: true }).click();
    const load = dialog.getByRole('button', { name: 'Load fresh · stopped replacement', exact: true });
    await expect(load).toBeEnabled({ timeout: 90000 });
    await setZoom(1); observations.push(await geometry(true));
    await page.evaluate(() => document.exitFullscreen()); observations.push(await geometry(false));
    await expect(load).toBeEnabled(); await expect(search).toHaveValue('One Foot, One Sound');
    const after = await page.evaluate(() => {
      const { api, studio, world, canvas, release } = window.fullscreenFixture; release();
      return { tick: world.tickIndex, revision: studio.getDocumentState(), project: JSON.stringify(studio.getProject()), enabled: studio.getPlaybackState().enabled,
        same: studio === window.__PROCGEN_STUDIO__ && api === window.__PROCGEN_LANES__ && world === api.world && canvas === document.getElementById('gameCanvas'),
        prepared: studio.getScenePreparationState().canApply };
    });
    expect(after).toEqual({ ...before, same: true, prepared: true });
    await info.attach('desktop-zoom-fullscreen.json', { body: JSON.stringify(observations), contentType: 'application/json' });
  });
});
