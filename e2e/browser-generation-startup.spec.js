import { expect, test } from '@playwright/test';
import { browserGenerationServer } from './helpers/browserGenerationServer.js';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';

test.use({ permissions: [] });
let build;
test.beforeAll(async () => { test.setTimeout(150000); build = await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)), outputDir: fileURLToPath(new URL('../dist/entry-check', import.meta.url)), splitProcgen: true }); });
for (const isolated of [true, false]) test('installed ProcGen generation completes module imports online and after offline reload · isolation ' + isolated + ' @boundary', async ({ page, context }, testInfo) => {
  test.setTimeout(210000);
  const server = await browserGenerationServer({ directory: dirname(build.path), isolated, scope: '/music/instrument/' });
  try {
    const failures = [];
    page.on('pageerror', error => failures.push({ kind: 'pageerror', message: error.message }));
    page.on('requestfailed', request => failures.push({ kind: 'requestfailed', url: request.url(), reason: request.failure()?.errorText }));
    await page.addInitScript(() => {
      window.__generationStartupEvents = [];
      for (const type of ['DOMContentLoaded', 'load', 'pageshow', 'pagehide', 'visibilitychange', 'error', 'unhandledrejection']) window.addEventListener(type, event => window.__generationStartupEvents.push({ type, at: performance.now(), state: document.readyState, visibility: document.visibilityState, message: event.message ?? event.reason?.message ?? null }), true);
      document.addEventListener('load', event => { if (event.target?.tagName === 'SCRIPT') window.__generationStartupEvents.push({ type: 'script-loaded', src: event.target.src, at: performance.now() }); }, true);
    });
    await page.bringToFront();
    const initial = await page.goto(server.url + 'procgen.html?e2e=1&seed=42&lanes=2');
    expect(initial.headers()['content-security-policy']).toContain('worker-src \'self\'');
    expect(initial.headers()['cross-origin-embedder-policy']).toBe(isolated ? 'require-corp' : undefined);
    await page.waitForURL(server.url + build.buildId + '/procgen.html?e2e=1&seed=42&lanes=2', { timeout: 120000 });
    const observe = async () => {
      try { await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.terrain, null, { timeout: 30000, polling: 50 }); }
      catch (error) {
        const state = await page.evaluate(async () => ({ url: location.href, readyState: document.readyState, visibility: document.visibilityState, focused: document.hasFocus(),
          status: document.getElementById('procgenRunStatus')?.textContent ?? document.getElementById('generation-status')?.textContent,
          startupError: document.getElementById('procgenStartupError')?.textContent ?? null, studio: !!window.__PROCGEN_STUDIO__, world: !!window.__PROCGEN_LANES__?.world,
          events: window.__generationStartupEvents, worker: navigator.serviceWorker.controller?.scriptURL ?? null,
          registrations: await navigator.serviceWorker.getRegistrations().then(values => values.map(value => ({ scope: value.scope, active: value.active?.state, waiting: value.waiting?.state, installing: value.installing?.state }))),
          resources: performance.getEntriesByType('resource').slice(-24).map(value => ({ name: value.name, duration: value.duration, type: value.initiatorType })) })).catch(failure => ({ diagnosticsError: failure.message }));
        await testInfo.attach('installed-generation-startup-failure.json', { contentType: 'application/json', body: JSON.stringify({ buildId: build.buildId, failures, state }) });
        throw error;
      }
      return page.evaluate(async () => {
        window.__PROCGEN_STUDIO__.transport.pause();
        const { getActiveExecutionIdentity } = await import(new URL('js/runtime/ActiveExecutionIdentity.js', window.location.href).href);
        const { admitBrowserAudioTransport } = await import(new URL('js/runtime/BrowserDeploymentPolicy.js', location.href));
        const transport = admitBrowserAudioTransport(), shared = admitBrowserAudioTransport({ sharedMemoryRequired: true });
        return { transport, shared, controlled: !!navigator.serviceWorker.controller, identity: getActiveExecutionIdentity(), lanes: window.__PROCGEN_STUDIO__.getProject().procgen.lanes.length,
          paused: window.__PROCGEN_STUDIO__.transport.getState().playing === false };
      });
    };
    const online = await observe(); expect(online.identity).toMatchObject({ activeExecution: 'bound', buildId: build.buildId });
    expect(online.lanes).toBe(2); expect(online.paused).toBe(true);
    expect(online.controlled).toBe(true);
    expect(online.transport).toMatchObject({ status: 'available', transport: 'bounded-transferable-message-port', isolationFallback: !isolated,
      capabilities: { secureContext: true, crossOriginIsolated: isolated } });
    expect(online.shared.status).toBe(isolated ? 'available' : 'unavailable');
    if (!isolated) expect(online.shared.reason).toBe('cross-origin-isolation-required');
    const bank = await page.evaluate(async () => {
      const blocked = new Promise(resolve => document.addEventListener('securitypolicyviolation', event => resolve(event.effectiveDirective), { once: true }));
      const response = await fetch('https://bank.invalid/unknown.wav').then(() => 'unexpected', () => 'refused');
      return { response, directive: await Promise.race([blocked, new Promise(resolve => setTimeout(() => resolve(null), 2500))]) };
    });
    expect(bank).toEqual({ response: 'refused', directive: 'connect-src' });
    await context.setOffline(true); const reloaded = await page.reload(); await page.bringToFront();
    expect(reloaded.fromServiceWorker()).toBe(true);
    expect(reloaded.headers()['content-security-policy']).toContain('worker-src \'self\'');
    expect(reloaded.headers()['cross-origin-opener-policy']).toBe(isolated ? 'same-origin' : undefined);
    const offline = await observe(); expect(offline.identity).toMatchObject({ activeExecution: 'bound', buildId: build.buildId });
    expect(offline.lanes).toBe(2); expect(offline.paused).toBe(true);
    await expect(page.locator('#procgenStudio')).toBeVisible();
    expect(offline.transport).toEqual(online.transport); expect(offline.shared).toEqual(online.shared);
    const route = await page.evaluate(async () => {
      const graph = await (await fetch('./procgen-entry/route.json')).json();
      const entry = new URL(document.getElementById('procgenBootModule').src);
      const stale = await fetch(entry.href + '?rev=stale');
      const mapped = graph.chunks.find(chunk => chunk.modules.includes('js/app/procgenBoot.js'));
      const map = await (await fetch(new URL(mapped.file + '.map', entry))).json();
      return { entry: entry.pathname.split('/').at(-1), expected: graph.entry, stale: stale.status,
        critical: graph.critical.length, chunks: graph.chunks.length, map: map.sources };
    });
    expect(route.entry).toEqual(route.expected);
    expect(route.stale).toBe(503);
    expect(route.map).toContain('../js/app/procgenBoot.js');
    expect(route.critical).toBeLessThan(route.chunks);
    const panel = page.locator('#midiNativeConnection');
    await expect(panel.locator('button')).toHaveCount(0);
    const endpointModule = new URL('js/app/midi-ui/NativeMidiConnectionView.js', page.url());
    const stale = await page.evaluate(url => fetch(url + '?rev=stale').then(response => response.status), endpointModule.href);
    expect(stale).toBe(503);
    await panel.evaluate(node => { node.open = true; });
    await expect.poll(() => panel.locator('button').count(), { timeout: 15000 }).toBeGreaterThan(0);
    const afterPanel = await observe();
    expect(afterPanel.identity.buildId).toEqual(offline.identity.buildId);
    expect(afterPanel.lanes).toBe(offline.lanes); expect(afterPanel.paused).toBe(true);
    await panel.evaluate(node => { node.open = false; });
    const worklet = await page.evaluate(async () => {
      const audio = new window.OfflineAudioContext(2, 8192, 48000);
      const url = new URL('js/app/midi-ui/worklet/OwnedPcmCaptureProcessor.js', location.href);
      await audio.audioWorklet.addModule(url);
      const create = protocol => new window.AudioWorkletNode(audio, 'lemmings-owned-pcm-capture-v1', { processorOptions: { protocol, epoch: 'deployment', maxFrames: 4096, targetStartFrame: 0 } });
      const stale = create(99), live = create(1);
      const messages = [], staleMessages = []; let refused = false;
      stale.onprocessorerror = () => { refused = true; };
      live.port.onmessage = event => messages.push(event.data.type);
      stale.port.onmessage = event => staleMessages.push(event.data.type);
      const source = audio.createConstantSource(); source.offset.value = 0.125; source.connect(live); source.start();
      live.connect(audio.destination); stale.connect(audio.destination);
      await audio.startRendering();
      for (let i = 0; i < 100 && (!refused || !messages.includes('stopped')); i++) await new Promise(resolve => setTimeout(resolve, 10));
      stale.port.close(); live.port.close();
      return { refused, messages, staleMessages, oldRevision: (await fetch(url.href + '?rev=wrong')).status };
    });
    expect(worklet).toMatchObject({ refused: true, staleMessages: [], oldRevision: 503 });
    expect(worklet.messages).toEqual(['ready', 'pcm', 'stopped']);
    await testInfo.attach('installed-desktop-transport.json', { contentType: 'application/json', body: JSON.stringify({ buildId: build.buildId, isolated, transport: offline.transport, bank, worklet }) });
  } finally { await server.close(); }
});
