import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';
import { inspectLane } from './helpers/workstationDock.js';
import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';

// Preserve DOM/network traces and failure screenshots. Continuous desktop
// video encoding competes with the real-time capture clock on shared runners.
test.use({ permissions: [], video: 'off', trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true } });
test.setTimeout(120000);
test.beforeAll(async () => { await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) }); });

for (const engineId of ['worklet-sine', 'worklet-pluck']) test('an immutable worker renders a real captured physical phrase and dry stem without enabling live audio or hardware' + (engineId === 'worklet-sine' ? '' : ' with owned seed-state receipts'), { tag: ['@boundary'] }, async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    window.causalRenderAudioOpens = 0; window.causalRenderMidiRequests = 0; const NativeContext = window.AudioContext;
    window.AudioContext = class extends NativeContext { constructor(options) { window.causalRenderAudioOpens++; super(options); } };
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => { window.causalRenderMidiRequests++; throw new Error('Unexpected MIDI permission request'); } });
  });
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=42&lanes=1');
  await pauseWorkstationWhenReady(page, { timeout: 90000, retryLoading: true });
  await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__; studio.transport.pause(); window.__PROCGEN_LANES__.pause();
    studio.dispatch({ type: 'procgen/physicalGraph', graph: { version: 1, revision: studio.getProject().procgen.physicalGraph.revision + 1,
      instruments: [{ id: 'render-crossing', sourceKind: 'MotionCommitted', gateX: 40, crossingDirection: 'positive', pitchCents: 6012.34567,
        velocity01: 0.8, role: 'crossing', route: 'local' }] } });
  });
  await inspectLane(page, 'Physical');
  await page.getByLabel('Take name', { exact: true }).fill('Actual physical ' + engineId + ' revoice'); await page.getByLabel('Take name', { exact: true }).blur();
  await page.getByRole('button', { name: 'Record causal take', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.causalTakeState().recording)).toBe(true);
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.play(); window.__PROCGEN_LANES__.pause(); window.__PROCGEN_LANES__.step(96);
    window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  await page.getByRole('button', { name: 'Stop causal take', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!window.__PROCGEN_STUDIO__.handlers.causalTakeState().last?.takeId)).toBe(true);
  const before = await page.evaluate(() => ({ project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex,
    takeId: window.__PROCGEN_STUDIO__.handlers.causalTakeState().last.takeId }));
  await page.getByRole('button', { name: 'Read causal score', exact: true }).click();
  const cause = page.locator('.studio-physical-score button[data-event-id]').first();
  await cause.press('Enter');
  const frozen = page.locator('.studio-physical-score button[data-event-id][aria-pressed=true]');
  await expect(frozen).toBeVisible();
  const sourceEvent = await frozen.getAttribute('data-event-id'), sourceLabel = await frozen.textContent();
  await page.getByRole('button', { name: 'Export selected take…', exact: true }).press('Enter');
  const desk = page.locator('.studio-take-export');
  await expect(desk).toContainText('Actual physical ' + engineId + ' revoice');
  await expect(desk).toContainText('SHA-256');
  await desk.getByLabel('Take export format').selectOption('midi');
  await expect(desk.getByRole('button', { name: 'Prepare compatible MIDI1' })).toBeDisabled();
  await desk.getByLabel('Accept MIDI1 conversion and any listed gaps').check();
  await expect(desk.getByRole('button', { name: 'Prepare compatible MIDI1' })).toBeEnabled();
  await desk.getByLabel('Take export format').selectOption('wave');
  const partial = desk.getByLabel('Accept partial coverage', { exact: true });
  if (await partial.count()) {
    await expect(desk.getByRole('button', { name: 'Choose WAV settings' })).toBeDisabled();
    await partial.check();
  }
  await desk.getByRole('button', { name: 'Choose WAV settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Render causal take owned-source revoice', exact: true });
  await dialog.getByLabel('Render source model', { exact: true }).selectOption(engineId);
  await expect(dialog.getByRole('button', { name: 'Prepare revoice WAV', exact: true })).toBeEnabled();
  if (engineId === 'worklet-sine') {
    await dialog.getByLabel('Range reconstruction').selectOption('owned-state-cut');
    const enable = dialog.getByLabel('Prelisten when releasing the take seek cursor');
    await enable.check();
    const churn = await dialog.getByLabel('Take seek cursor', { exact: true }).evaluate(cursor => {
      const read = () => window.__PROCGEN_STUDIO__.getCausalAudioRenderState().seek;
      const stop = Array.from(cursor.closest('dialog').querySelectorAll('button')).find(b => b.textContent === 'Stop take seek preview');
      let maxOwners = 0, last = null;
      for (let i = 0; i < 100; i++) {
        cursor.value = String((i + 1) / 1000);
        cursor.dispatchEvent(new Event('change', { bubbles: true }));
        const owner = read();
        maxOwners = Math.max(maxOwners, owner.retainedCandidates);
        last = owner;
      }
      cursor.dispatchEvent(new Event('pointercancel', { bubbles: true }));
      return { maxOwners, last, buttonPresent: !!stop };
    });
    expect(churn.buttonPresent).toBe(true);
    expect(churn.maxOwners).toBe(1);
    expect(churn.last.queuedRequest - churn.last.request).toBe(99);
    await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getCausalAudioRenderState().seek)).toMatchObject({
      active: false, phase: 'idle', playing: false, retainedCandidates: 0, queuedRequest: null, source: null
    });
    await enable.uncheck();
    await dialog.getByLabel('Range reconstruction').selectOption('forward-preroll');
    await testInfo.attach('canceled-seek-requests', { body: JSON.stringify(churn), contentType: 'application/json' });
  }
  const endSeconds = Math.min(5, Number(await dialog.getByLabel('End seconds from capture').getAttribute('max')));
  await dialog.getByLabel('End seconds from capture').fill(String(endSeconds)); await dialog.getByLabel('Include all captured dry lane stems').check();
  await dialog.getByRole('button', { name: 'Prepare revoice WAV', exact: true }).click();
  await expect(dialog.getByRole('status', { name: '', exact: true })).toContainText('prepared', { timeout: 60000 });
  await expect(dialog.getByLabel('Prepared rendered file').locator('option')).toHaveCount(2);
  const selectedWav = dialog.getByLabel('Prepared rendered file'), evidence = dialog.locator('.studio-file-summary');
  await expect(evidence).toContainText('No delivery attempted');
  const downloading = page.waitForEvent('download'); await dialog.getByRole('button', { name: 'Download selected WAV', exact: true }).click();
  const download = await downloading, filename = testInfo.outputPath('actual-causal-' + engineId + '-master.wav'); await download.saveAs(filename);
  const bytes = await readFile(filename), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let manifest;
  for (let at = 12; at < bytes.length;) { const id = bytes.subarray(at, at + 4).toString(), size = view.getUint32(at + 4, true);
    if (id === 'lmjs') manifest = JSON.parse(bytes.subarray(at + 8, at + 8 + size).toString()); at += 8 + size + size % 2; }
  expect(manifest).toMatchObject({ schema: 'lemmings-causal-audio-render/v1', takeId: before.takeId, mode: 'intent-render', frames: Math.round(endSeconds * 48000),
    acousticReceipt: false, operation: 'sound-only-revoice', originalRecordMutated: false });
  expect(manifest.applicationBuildId).toMatch(/^[a-f0-9]{64}$/); expect(manifest.commands.capturedBegins).toBeGreaterThan(0);
  expect(manifest.commands.applied).toBe(manifest.commands.submitted); expect(manifest.statistics.peak).toBeGreaterThan(0);
  await expect(evidence).toContainText(manifest.frames + ' stereo frames at ' + manifest.sampleRate + ' Hz');
  await expect(evidence).toContainText(bytes.byteLength + ' bytes');
  await expect(evidence).toContainText('PCM SHA-256 ' + manifest.pcmHash);
  await expect(evidence).toContainText('Delivery attempt 1 · delivery-requested');
  const prior = await page.evaluate(() => window.__PROCGEN_STUDIO__.getCausalAudioRenderState().delivery);
  if (engineId === 'worklet-sine') {
    const saving = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download selected manifest' }).click();
    const report = await saving, path = testInfo.outputPath('selected.manifest.json');
    expect(report.suggestedFilename()).toMatch(/\.manifest\.json$/);
    await report.saveAs(path);
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(manifest);
    await dialog.getByText('Review a saved render manifest', { exact: true }).click();
    const review = dialog.locator('[aria-label="Render manifest review"]');
    const input = dialog.getByLabel('Review render manifest');
    await input.setInputFiles([filename, path]);
    await expect(review).toContainText('The supplied WAV header, embedded manifest and PCM SHA-256 match.');
    await expect(review).toContainText('Take, build and engine requirements match.');
    await expect(review).toContainText('Matches the selected WAV manifest.');
    expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getCausalAudioRenderState().delivery)).toEqual(prior);
    const corrupt = Buffer.from(bytes);
    corrupt[56] ^= 1;
    await input.setInputFiles([{ name: 'changed.wav', mimeType: 'audio/wav', buffer: corrupt },
      { name: 'render.json', mimeType: 'application/json', buffer: await readFile(path) }]);
    await expect(review).toContainText('PCM SHA-256 differs');
    await dialog.getByText('Review a saved render manifest', { exact: true }).click();
  }
  await selectedWav.selectOption({ index: 1 });
  await expect(evidence).toContainText('No delivery attempted');
  await expect(dialog.getByLabel('Rendered file delivery')).toHaveText('');
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getCausalAudioRenderState().delivery)).toBeNull();
  await selectedWav.selectOption({ index: 0 });
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getCausalAudioRenderState().delivery)).toEqual(prior);
  await expect(dialog.getByLabel('Rendered file delivery')).toContainText('Download requested');
  expect(manifest.realization.liveAdmissionHistoryRecreated).toBe(false); expect(manifest.stems.allCapturedLanesIncluded).toBe(true);
  if (engineId === 'worklet-sine') { expect(manifest.realization.sourceControls.seededOnsets).toBe(0); expect(manifest.realization.sourceControls.seedContracts).toEqual([]); }
  else {
    expect(manifest.realization.sourceControls.seededOnsets).toBe(manifest.commands.capturedBegins);
    expect(manifest.realization.sourceControls.seedContracts).toHaveLength(1);
    expect(manifest.realization.sourceControls.seedContracts[0]).toMatchObject({ schema: 'lemmings-owned-source-seed-contract/v1', recipe: 'owned-onset-seed-v1',
      algorithm: 'xorshift32-13-17-5-v1', source: { engineId }, restoration: { capability: 'exactSnapshot', qualification: 'declared-source-capability;not-a-PCM-equivalence-receipt' } });
  }
  const after = await page.evaluate(() => ({ project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex,
    audio: window.causalRenderAudioOpens, midi: window.causalRenderMidiRequests }));
  expect(after.project).toBe(before.project); expect(after.tick).toBe(before.tick); expect(after.audio).toBe(0); expect(after.midi).toBe(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(desk.getByRole('button', { name: 'Choose WAV settings' })).toBeFocused();
  await desk.getByRole('button', { name: 'Close take export' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Export selected take…', exact: true })).toBeFocused();
  await expect(page.locator('.studio-score-sound')).toContainText(engineId);
  await expect(frozen).toHaveAttribute('data-event-id', sourceEvent); await expect(frozen).toHaveText(sourceLabel);
  await page.getByRole('button', { name: 'Render sine WAV…', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Download selected WAV', exact: true })).toBeEnabled();
  await testInfo.attach('causal-' + engineId + '-render-manifest.json', { body: JSON.stringify(manifest), contentType: 'application/json' });
});


test('a prepared real-time print realizes a frozen physical take in a silent private context and preserves the paused world', { tag: ['@boundary'] }, async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    window.printAudioContexts = []; window.printMidiRequests = 0; window.printMicrophoneRequests = 0;
    const NativeContext = window.AudioContext;
    window.AudioContext = class extends NativeContext { constructor(options) { super(options); window.printAudioContexts.push(this); } };
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => { window.printMidiRequests++; throw new Error('Unexpected MIDI access during private print'); } });
    if (navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => { window.printMicrophoneRequests++; throw new Error('Unexpected microphone access during private print'); } });
  });
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=42&lanes=1');
  await pauseWorkstationWhenReady(page, { timeout: 90000, retryLoading: true });
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  await inspectLane(page, 'Lane'); await page.getByRole('button', { name: 'Sound library…', exact: true }).click();
  const library = page.getByRole('dialog', { name: 'Sound library', exact: true });
  await library.getByRole('button', { name: 'Prepare factory instruments', exact: true }).click();
  await expect(library.getByLabel('Saved instrument revision').locator('option')).toHaveCount(4, { timeout: 30000 });
  await library.getByLabel('Saved instrument revision').selectOption('foundation.soft-triangle@3');
  await library.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click();
  await library.getByRole('button', { name: 'Audition controls', exact: true }).click();
  await expect(library.getByLabel('Sound library status')).toContainText('Control audition completed', { timeout: 30000 });
  await library.getByRole('button', { name: 'Install auditioned pack', exact: true }).click();
  await expect(library.getByLabel('Sound library status')).toContainText('Pack installed');
  await library.getByRole('button', { name: 'Apply to selected lane', exact: true }).click();
  await expect(library.getByLabel('Sound library status')).toContainText('Instrument applied');
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => { const studio = window.__PROCGEN_STUDIO__; studio.dispatch({ type: 'procgen/physicalGraph', graph: { version: 1, revision: studio.getProject().procgen.physicalGraph.revision + 1, instruments: [{ id: 'print-crossing', sourceKind: 'MotionCommitted', gateX: 40, crossingDirection: 'positive', pitchCents: 6012.34567, velocity01: 0.8, role: 'crossing', route: 'local' }] } }); });
  await inspectLane(page, 'Physical'); await page.getByLabel('Take name', { exact: true }).fill('Private real-time print source'); await page.getByLabel('Take name', { exact: true }).blur();
  await page.getByRole('button', { name: 'Record causal take', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.causalTakeState().recording)).toBe(true);
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.play(); window.__PROCGEN_LANES__.pause(); window.__PROCGEN_LANES__.step(96); window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  await page.getByRole('button', { name: 'Stop causal take', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!window.__PROCGEN_STUDIO__.handlers.causalTakeState().last?.takeId)).toBe(true);
  const before = await page.evaluate(() => ({ project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex, contexts: window.printAudioContexts.length, takeId: window.__PROCGEN_STUDIO__.handlers.causalTakeState().last.takeId }));
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.openCausalAudioRender());
  const dialog = page.getByRole('dialog', { name: 'Render causal take owned-source revoice', exact: true });
  await dialog.getByLabel('Start seconds from capture').fill('4.1'); await dialog.getByLabel('End seconds from capture').fill('5.5');
  await dialog.getByRole('button', { name: 'Prepare real-time print · saved live instrument', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getCausalAudioRenderState().realtimePrint?.readyToPrint)).toBe(true);
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getCausalAudioRenderState().realtimePrint.plan.intents)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.printAudioContexts.length)).toBe(before.contexts);
  await dialog.getByRole('button', { name: 'Start real-time print · stop live browser output', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getCausalAudioRenderState().realtimePrint?.phase), { timeout: 60000 }).toMatch(/^(prepared|failed|canceled)$/);
  const readPrint = () => page.evaluate(() => window.__PROCGEN_STUDIO__.getCausalAudioRenderState().realtimePrint);
  let print = await readPrint(), attempts = 1;
  // A discontinuous device clock invalidates the whole capture. Require the
  // refused artifact to be partial and retired before starting a fresh print.
  if (print.phase === 'failed' && print.error?.includes('noncontiguous-render-clock')) {
    expect(print.unresolvedRetirement).toBe(0);
    expect(print.prepared?.files[0].label).toContain('Partial');
    expect(print.prepared?.frames).toBeLessThan(67200);
    expect(await page.evaluate(() => window.printAudioContexts.at(-1).state)).toBe('closed');
    await testInfo.attach('private-print-clock-discontinuity.json', { body: JSON.stringify(print), contentType: 'application/json' });
    await dialog.getByRole('button', { name: 'Prepare real-time print · saved live instrument', exact: true }).click();
    await expect.poll(async () => (await readPrint()).readyToPrint).toBe(true);
    await dialog.getByRole('button', { name: 'Start real-time print · stop live browser output', exact: true }).click();
    attempts++;
    await expect.poll(async () => (await readPrint()).phase, { timeout: 60000 }).toMatch(/^(prepared|failed|canceled)$/);
    print = await readPrint();
  }
  expect(print.phase, print.error || 'Private print did not reach acknowledged completion').toBe('prepared');
  const downloadReady = page.waitForEvent('download'); await dialog.getByRole('button', { name: 'Download selected WAV', exact: true }).click();
  const download = await downloadReady, filename = testInfo.outputPath('private-real-time-print.wav'); await download.saveAs(filename);
  const bytes = await readFile(filename), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let manifest = null, pcm = null;
  for (let at = 12; at < bytes.length;) { const id = bytes.subarray(at, at + 4).toString(), size = view.getUint32(at + 4, true); if (id === 'lmjs') manifest = JSON.parse(bytes.subarray(at + 8, at + 8 + size).toString()); if (id === 'data') pcm = bytes.subarray(at + 8, at + 8 + size); at += 8 + size + size % 2; }
  const { createHash } = await import('node:crypto');
  expect(manifest).toMatchObject({ schema: 'lemmings-causal-audio-render/v1', mode: 'real-time-intent-print', takeId: before.takeId, sampleRate: 48000, frames: 67200, timelineZeroSourceFrame: 196800, exactEndSourceFrame: 264000, fileState: 'complete-private-digital-capture', originalRecordMutated: false, acousticReceipt: false });
  expect(manifest.capture).toMatchObject({ tap: 'post-protection-private-capture-only-browser-graph', monitorOutput: 'capture-only', terminalAcknowledged: true, gaps: [], microphone: false, externalMidiAudio: false });
  expect(manifest.capture.endFrameExclusive - manifest.capture.sourceStartFrame).toBe(67200); expect(manifest.realization.peak).toBeGreaterThan(0); expect(manifest.pcmHash).toBe(createHash('sha256').update(pcm).digest('hex'));
  const after = await page.evaluate(() => ({ project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex, playing: window.__PROCGEN_STUDIO__.transport.getState().playing, contexts: window.printAudioContexts.length, closed: window.printAudioContexts.at(-1).state, midi: window.printMidiRequests, microphone: window.printMicrophoneRequests, faults: window.__PROCGEN_STUDIO__.getCausalAudioRenderState().realtimePrint.unresolvedRetirement }));
  expect(after.project).toBe(before.project); expect(after.tick).toBe(before.tick); expect(after.playing).toBe(false); expect(after.contexts).toBe(before.contexts + attempts); expect(after.closed).toBe('closed'); expect(after.midi).toBe(0); expect(after.microphone).toBe(0); expect(after.faults).toBe(0);
  await testInfo.attach('private-real-time-print-receipt.json', { body: JSON.stringify(manifest), contentType: 'application/json' });
});

async function recordRehearsalCrossing(page) {
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=42&lanes=1');
  await pauseWorkstationWhenReady(page, { timeout: 90000, retryLoading: true });
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  await inspectLane(page, 'Lane'); await page.getByRole('button', { name: 'Sound library…', exact: true }).click();
  const library = page.getByRole('dialog', { name: 'Sound library', exact: true });
  await library.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click();
  await library.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => { const studio = window.__PROCGEN_STUDIO__; studio.dispatch({ type: 'procgen/physicalGraph', graph: { version: 1, revision: studio.getProject().procgen.physicalGraph.revision + 1, instruments: [{ id: 'print-crossing', sourceKind: 'MotionCommitted', gateX: 40, crossingDirection: 'positive', pitchCents: 6012.34567, velocity01: 0.8, role: 'crossing', route: 'local' }] } }); });
  await inspectLane(page, 'Physical'); await page.getByLabel('Take name', { exact: true }).fill('Loop source'); await page.getByLabel('Take name', { exact: true }).blur();
  await page.getByRole('button', { name: 'Record causal take', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.causalTakeState().recording)).toBe(true);
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.play(); window.__PROCGEN_LANES__.pause(); window.__PROCGEN_LANES__.step(96); window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  await page.getByRole('button', { name: 'Stop causal take', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!window.__PROCGEN_STUDIO__.handlers.causalTakeState().last?.takeId)).toBe(true);
  const snapshot = () => page.evaluate(() => ({ tick: window.__PROCGEN_LANES__.world.tickIndex,
    project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), takeId: window.__PROCGEN_STUDIO__.handlers.causalTakeState().last.takeId }));
  return snapshot;
}

test('100 rapid take seeks publish only the final private cue and release it at the end', { tag: ['@boundary'] }, async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    window.seekMidiRequests = 0;
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => { window.seekMidiRequests++; throw new Error('Unexpected MIDI during seek'); } });
  });
  const snapshot = await recordRehearsalCrossing(page);
  const before = await snapshot();
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.openCausalAudioRender());
  const dialog = page.getByRole('dialog', { name: 'Render causal take owned-source revoice', exact: true });
  await dialog.getByLabel('Render source model', { exact: true }).selectOption('worklet-sine');
  await dialog.getByLabel('Range reconstruction').selectOption('owned-state-cut');
  await dialog.getByLabel('Prelisten when releasing the take seek cursor').check();
  const pending = await dialog.getByLabel('Take seek cursor', { exact: true }).evaluate(cursor => {
    for (let i = 1; i <= 100; i++) {
      cursor.value = String(4 + i / 1000);
      cursor.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return window.__PROCGEN_STUDIO__.getCausalAudioRenderState().seek;
  });
  expect(pending.queuedRequest - pending.request).toBe(99);
  expect(pending.retainedCandidates).toBe(1);
  const seek = () => page.evaluate(() => window.__PROCGEN_STUDIO__.getCausalAudioRenderState().seek);
  await expect.poll(async () => {
    const state = await seek();
    return state.error || (state.last && state.phase);
  }, { timeout: 45000 }).toBe('idle');
  const state = await seek();
  expect(state).toMatchObject({ active: false, playing: false, retainedCandidates: 0, source: null, queuedRequest: null,
    last: { takeId: before.takeId, startSeconds: 4.1, playback: { playback: { status: 'accepted' }, acousticReceipt: false } } });
  expect(state.last.targetSourceFrame).toBe(Math.round(4.1 * state.last.sampleRate));
  expect(await page.evaluate(() => window.seekMidiRequests)).toBe(0);
  expect(await snapshot()).toEqual(before);
  await testInfo.attach('completed-private-seek', { body: JSON.stringify(state), contentType: 'application/json' });
});

test('looping a recorded crossing uses Prelisten and leaves the paused project untouched', { tag: ['@boundary'] }, async ({ page }, testInfo) => {
  const snapshot = await recordRehearsalCrossing(page);
  const before = await snapshot();
  await page.getByLabel('Iterations', { exact: true }).fill('2'); await page.getByLabel('Iterations', { exact: true }).blur();
  await page.getByRole('button', { name: 'Play physical loop', exact: true }).click();
  const state = () => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.causalTakeState().workbench);
  await expect.poll(async () => { const value = await state(); return value?.failure?.message || value?.phase; }, { timeout: 45000 }).toBe('loop-complete');
  const result = await state();
  expect(result.loop).toMatchObject({ active: false, completedIterations: 2, mode: 'eventTape', comparedIterations: 0, liveWorld: 'paused' });
  expect(result.loop.scheduled).toBeGreaterThan(0); expect(await snapshot()).toEqual(before);
  await testInfo.attach('physical-loop.json', { body: JSON.stringify(result.loop), contentType: 'application/json' });
  await page.getByRole('button', { name: 'Prepare physical branch', exact: true }).click();
  const step = page.getByRole('button', { name: 'Step branch 32 ticks', exact: true });
  await expect(step).toBeEnabled({ timeout: 60000 }); await step.click();
  const audition = page.getByRole('button', { name: 'Audition branch on Prelisten', exact: true });
  await expect(audition).toBeEnabled({ timeout: 30000 });
  const branchId = (await state()).active.takeId;
  await audition.click();
  await expect.poll(async () => { const owner = await state(); return owner.failure?.message || owner.phase; },
    { timeout: 30000 }).toBe('loop-playing');
  await page.getByRole('button', { name: 'Stop physical loop', exact: true }).click();
  await expect(step).toBeEnabled();
  const stopped = await state();
  expect(stopped.loop).toMatchObject({ active: false, takeId: branchId, parentTakeId: before.takeId });
  expect(stopped.active).toMatchObject({ phase: 'paused', completedBatches: 32 });
  expect(stopped.unknownRetirement).toBe(0); expect(await snapshot()).toEqual(before);
  await page.getByRole('button', { name: 'Save and close branch', exact: true }).click();
  await expect.poll(async () => (await snapshot()).takeId, { timeout: 30000 }).toBe(branchId);
});
