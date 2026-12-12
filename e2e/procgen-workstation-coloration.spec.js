import { expect, test } from '@playwright/test';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { fileURLToPath } from 'node:url';
import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';

test('coloration is staged, prepared on the native rack and restored from exact saved defaults @boundary', async ({ page }) => {
  test.setTimeout(120000);
  const build = await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
  await page.goto('/dist/browser/' + build.buildId + '/procgen.html?e2e=1&recipe=1&seed=42&lanes=1');
  await pauseWorkstationWhenReady(page);
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.configureAudioRuntime({ preferredSampleRate: 48000 }));
  await page.locator('#procgenListen').click(); await expect(page.locator('#procgenListen')).toHaveAttribute('aria-pressed','true');
  const before = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__; await studio.handlers.openQuarryEcho();
    return { tick:window.__PROCGEN_LANES__.world.tickIndex, graph:studio.getProject().procgen.physicalGraph };
  });
  const room = page.getByRole('dialog',{ name:'Quarry Echo · physical owner' });
  const recipe = room.getByLabel('Quarry effect recipe'), status = room.getByLabel('Quarry effect status');
  await recipe.selectOption('crushed-pollen');
  await expect(room).toContainText('Intentional alias-rich hold');
  await room.getByRole('slider',{ name:/GRAIN/ }).press('End');
  await room.getByRole('button',{ name:'Prepare effect',exact:true }).click();
  await expect(status).toContainText('effect prepared',{timeout:15000});
  await room.getByRole('button',{ name:'Save defaults',exact:true }).click();
  await expect(status).toContainText('rack defaults saved');
  await recipe.selectOption('folded-wire');
  await room.getByRole('button',{name:'Load saved defaults',exact:true}).click();
  await expect(recipe).toHaveValue('crushed-pollen');
  await expect(room.getByRole('slider',{name:/GRAIN/})).toHaveValue('3');
  const after = await page.evaluate(() => {
    const project = window.__PROCGEN_STUDIO__.getProject().procgen;
    return {tick:window.__PROCGEN_LANES__.world.tickIndex,graph:project.physicalGraph,profile:project.effectRack.graph.nodes.find(node => node.id === 'color').parameters.coloration};
  });
  expect(after).toMatchObject({ ...before, profile:{mode:'alias-rich-hold',bits:6,holdRateHz:4000} });
  await room.getByRole('button',{ name:'Clear echo tails',exact:true }).click(); await expect(status).toContainText('requested');
});

test('Dust Echo keeps the held send owned across unrelated key releases and restores it on blur @boundary', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/procgen.html?e2e=1&recipe=1&seed=42&lanes=1');
  await pauseWorkstationWhenReady(page);
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.configureAudioRuntime({ preferredSampleRate: 48000 }));
  await page.locator('#procgenListen').click();
  await expect(page.locator('#procgenListen')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.openQuarryEcho());
  const dialog = page.getByRole('dialog', { name: 'Quarry Echo · physical owner' });
  const status = dialog.getByLabel('Quarry effect status'), recipe = dialog.getByLabel('Quarry effect recipe');
  const send = dialog.getByRole('button', { name: 'Hold to send physical voices into the Quarry return' });
  const time = dialog.getByLabel('TIME · milliseconds', { exact: true });
  const wet = dialog.getByLabel('RETURN · shared level', { exact: true });
  await recipe.selectOption('dust');
  await expect(time).toHaveValue('140');
  await time.press('End'); await expect(time).toHaveValue('220');
  await wet.press('End'); await expect(wet).toHaveValue('0.24');
  await dialog.getByRole('button', { name: 'Prepare effect', exact: true }).click();
  await expect(status).toContainText('effect prepared', { timeout: 15000 });
  await send.focus();
  await page.keyboard.down('Space');
  await expect(status).toContainText('Sending physical owner');
  await page.keyboard.press('Enter');
  await expect(status).toContainText('Sending physical owner');
  await page.keyboard.press('Tab');
  await expect(status).toContainText('THROW released to SPACE');
  await page.keyboard.up('Space');
  await dialog.getByRole('button', { name: 'Save defaults' }).click();
  await expect(status).toContainText('rack defaults saved');
  await recipe.selectOption('echo');
  await expect(time).toHaveAttribute('max', '750');
  await dialog.getByRole('button', { name: 'Load saved defaults' }).click();
  await expect(recipe).toHaveValue('dust');
  await expect(time).toHaveValue('220'); await expect(wet).toHaveValue('0.24');
});

for (const [mode, label, duration] of [['dust-loop', 'Dust Loop', '320'], ['breath-imprint', 'Breath Imprint', '160']])
  test(label + ' captures only the selected digital source and saves transient-free defaults @boundary', async ({ page }) => {
    test.setTimeout(90000);
    await page.goto('/procgen.html?e2e=1&recipe=1&seed=42&lanes=1');
    await pauseWorkstationWhenReady(page);
    await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.configureAudioRuntime({ preferredSampleRate: 48000 }));
    await page.locator('#procgenListen').click();
    await expect(page.locator('#procgenListen')).toHaveAttribute('aria-pressed','true');
    await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.openSpectralFreeze());
    const dialog = page.getByRole('dialog', { name: 'Glass Hold' });
    const button = name => dialog.getByRole('button', { name, exact: true });
    await dialog.getByLabel('Freeze recipe').selectOption(mode);
    await expect(dialog.getByLabel('Window · milliseconds')).toHaveValue(duration);
    await dialog.getByRole('slider', { name: /SCAN/ }).press('Home');
    await button('Prepare ' + label).click();
    await expect(dialog).toContainText('Warming the real source window', { timeout: 15000 });
    const latch = button('Latch current window');
    await latch.press('Enter');
    await expect(latch).toHaveAttribute('aria-pressed','true');
    await expect.poll(async () => {
      await button('Inspect capture').click();
      return dialog.innerText();
    }, { timeout: 8000 }).toContain('captured silence');
    await button('Thaw').press('Enter');
    await expect(latch).toHaveAttribute('aria-pressed','false');
    await button('Save static defaults').click();
    const saved = await page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.effectRack);
    expect(saved.graph.nodes.find(node => node.id === 'freeze').parameters).toMatchObject({ mode, windowMs: Number(duration), scan01: 0 });
    expect(JSON.stringify(saved)).not.toMatch(/contentChecksum|capturedSilence|captureSerial/);
    await button('Panic and neutral dry').press('Enter');
    await expect(dialog).toContainText('Owned freeze history cleared');
  });
