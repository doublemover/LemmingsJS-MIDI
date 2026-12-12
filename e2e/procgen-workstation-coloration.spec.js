import { expect, test } from '@playwright/test';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { fileURLToPath } from 'node:url';
import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';

test('coloration is staged, prepared on the native rack and restored from exact saved defaults @boundary', async ({ page }) => {
  test.setTimeout(120000);
  const build = await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
  await page.goto('/dist/browser/' + build.buildId + '/procgen.html?e2e=1&recipe=1&seed=42&lanes=1');
  await pauseWorkstationWhenReady(page);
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
