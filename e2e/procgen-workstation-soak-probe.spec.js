import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { run, createProcgenSoakConfig } from '../scripts/bench-procgen-soak.js';

test.beforeAll(async () => { await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) }); });
test('ProcGen soak measures completed workstation work with the bound executing generation', { tag: '@boundary' }, async ({ page }, testInfo) => {
  test.setTimeout(150000);
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=42&lanes=8');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.terrain, null, { timeout: 90000 });
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  // The probe owns a separate browser. Release the boot document and its
  // renderer before observing the second page on shared CI hosts.
  const entry = page.url();
  await page.goto('about:blank');
  const config = createProcgenSoakConfig({ argv: ['--duration=2000', '--warmup=1000', '--sample=100', '--opTimeout=90000', '--maxRuntime=120000', '--name=rook'], env: { LEMMINGS_PROCGEN_URL: entry } });
  const result = await run(config, { log() {} });
  expect(result.environment.executionIdentity.activeExecution).toBe('bound'); expect(result.environment.viewport).toEqual({ width: 1920, height: 1080 });
  expect(result.measurement.completedTicks).toBeGreaterThan(0); expect(result.measurement.observedStepCalls).toBe(result.measurement.worldTickDelta);
  expect(result.measurement.rafIntervalMs.samples).toBeGreaterThan(0); expect(result.sampleCount).toBeLessThanOrEqual(result.maximumSamples);
  await testInfo.attach('completed-work-soak-receipt', { body: JSON.stringify(result), contentType: 'application/json' });
});

test('the completed-work observer sees an actual 100 ms recovery commit stall and releases its hooks', { tag: ['@boundary', '@workstation-storage'] }, async ({ page }, info) => {
  test.setTimeout(120000);
  await page.goto('/dist/browser/procgen.html?e2e=1&recipe=1&seed=42&lanes=8');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.terrain);
  const proof = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, lanes = window.__PROCGEN_LANES__;
    studio.transport.pause(); lanes.pause();
    const { installProcgenSoakProbe } = await import('/scripts/ProcgenSoakProbe.js');
    const root = new URL('./', location.href);
    const { getActiveExecutionIdentity } = await import(new URL('js/runtime/ActiveExecutionIdentity.js', root));
    const { captureProcgenCheckpoint } = await import(new URL('js/app/procgen/workstation/ProcgenCheckpoint.js', root));
    const { hashProcgenPhysicsCheckpoint } = await import(new URL('js/app/procgen/workstation/ProcgenCheckpointProvenance.js', root));
    const world = lanes.world, step = world.step, render = lanes.renderer.render, original = globalThis.IDBObjectStore.prototype.put;
    const fingerprint = () => hashProcgenPhysicsCheckpoint(captureProcgenCheckpoint(world));
    const before = await fingerprint(), probe = installProcgenSoakProbe({ capacity: 512 });
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
    let stallMs = null, timer, recovery, measurement, failure;
    try {
      await nextFrame(); await nextFrame(); probe.resetWindow();
      const scheduled = () => {
        const deadline = performance.now() + 8;
        timer = setTimeout(() => { probe.observeDeadline(deadline); scheduled(); }, 8);
      };
      scheduled();
      globalThis.IDBObjectStore.prototype.put = function(value, ...args) {
        if (this.name === 'sessions' && value?.kind === 'recovery-head' && stallMs === null) {
          const start = performance.now();
          while (performance.now() - start < 100) { /* Controlled persistence stall inside this isolated browser fixture. */ }
          stallMs = performance.now() - start;
        }
        return original.call(this, value, ...args);
      };
      probe.measureEdit({ type: 'procgen/lane', laneId: 'lane-1', patch: { gain: 0.625 } });
      lanes.renderer.render(true); lanes.renderer.render(false);
      recovery = await probe.measureRecovery();
      await nextFrame(); await nextFrame(); await nextFrame();
      measurement = probe.report();
    } catch (error) { failure = error.message; }
    finally { clearTimeout(timer); globalThis.IDBObjectStore.prototype.put = original; probe.dispose(); }
    return { failure, measurement, recovery, stallMs, before, after: await fingerprint(),
      execution: getActiveExecutionIdentity(), hooksRestored: world.step === step && lanes.renderer.render === render && globalThis.IDBObjectStore.prototype.put === original };
  });
  await info.attach('recovery-stall-measurement', { body: JSON.stringify(proof), contentType: 'application/json' });
  expect(proof.failure).toBeFalsy(); expect(proof.execution.activeExecution).toBe('bound');
  expect(proof.hooksRestored).toBe(true); expect(proof.before).toBe(proof.after);
  expect(proof.recovery.accepted).toBe(true); expect(proof.stallMs).toBeGreaterThanOrEqual(100);
  expect(proof.measurement.editMs.samples).toBe(1); expect(proof.measurement.recoveryMs.maximum).toBeGreaterThanOrEqual(100);
  expect(proof.measurement.changedRenderMs.samples).toBeGreaterThan(0);
  expect(proof.measurement.renderMs.samples).toBeGreaterThanOrEqual(proof.measurement.changedRenderMs.samples);
  expect(proof.measurement.schedulerLatenessMs.maximum).toBeGreaterThanOrEqual(90);
  expect(proof.measurement.longTaskMs.maximum).toBeGreaterThanOrEqual(99);
  expect(proof.measurement.rafIntervalMs.maximum).toBeGreaterThanOrEqual(80);
});
