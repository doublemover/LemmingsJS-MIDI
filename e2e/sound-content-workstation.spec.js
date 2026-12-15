import { useWorkstationControl } from './helpers/workstationChrome.js';
import { expect, test } from '@playwright/test';
import { inspectLane } from './helpers/workstationDock.js';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { qualifySoundContent } from '../scripts/QualifySoundContent.js';
import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';

test.use({ permissions: [], video: 'off', trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true } });
test.setTimeout(120000);
test.beforeAll(async () => { await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) }); });

test('liquid tables and drawbars use real worklet audition before installing the chosen source revision', { tag: ['@boundary', '@workstation-typed-controls'] }, async ({ page }) => {
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=911&lanes=1');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__);
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  await inspectLane(page, 'Lane'); await page.getByRole('button', { name: 'Sound library…', exact: true }).click(); const dialog = page.getByRole('dialog', { name: 'Sound library', exact: true });
  await dialog.getByRole('button', { name: 'Prepare liquid tables / drawbars', exact: true }).click();
  const revisions = dialog.getByLabel('Saved instrument revision'); await expect(revisions.locator('option')).toHaveCount(11, { timeout: 30000 });
  await revisions.selectOption('spectrum.pipe-crew@4'); await expect(dialog.getByLabel('Instrument source model')).toContainText('8 authored additive partials');
  await expect(dialog.getByRole('button', { name: 'Install auditioned pack', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click(); await expect(dialog.getByLabel('Prelisten route')).toContainText('ready');
  const levels = dialog.locator('.studio-protection-levels');
  await levels.locator('summary').press('Enter');
  await expect(levels).toContainText('Master · before protection');
  await expect(levels).toContainText('Rehearsal cue · before protection');
  await expect(levels).toContainText('after protection');
  await expect(levels).toContainText('compressor');
  await levels.locator('summary').press('Enter');
  await expect(levels.locator('p').first()).toBeEmpty();
  await dialog.getByRole('button', { name: 'Audition controls', exact: true }).click(); await expect(dialog.getByLabel('Sound library status')).toContainText('Control audition completed', { timeout: 15000 });
  await dialog.getByRole('button', { name: 'Install auditioned pack', exact: true }).click(); await expect(dialog.getByLabel('Sound library status')).toContainText('Pack installed');
  await dialog.getByRole('button', { name: 'Apply to selected lane', exact: true }).click(); await expect(dialog.getByLabel('Sound library status')).toContainText('Instrument applied');
  expect(await page.evaluate(() => JSON.stringify(window.__PROCGEN_STUDIO__.getProject()))).toContain('worklet-spectrum'); await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  for (const name of ['BODY', 'EDGE', 'FLOW']) await expect(page.getByRole('group', { name: name + ' · held voices', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'RING · next onset', exact: true })).toBeVisible();
});

test('Artificial Choir stages four voices and an explicit compact release and only applies a real auditioned worklet revision', async ({ page }) => {
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=911&lanes=1');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__);
  const before = await page.evaluate(() => {
    window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause();
    return { project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex };
  });
  await inspectLane(page, 'Lane'); await page.getByRole('button', { name: 'Sound library…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Sound library', exact: true });
  await dialog.getByRole('button', { name: 'Prepare artificial choir', exact: true }).click();
  const revisions = dialog.getByLabel('Saved instrument revision'); await expect(revisions.locator('option')).toHaveCount(5, { timeout: 30000 });
  await revisions.selectOption('choir.hollow-ooh-compact@1');
  await expect(dialog.getByLabel('Instrument source model')).toContainText('Release shortens from 300 ms to 180 ms');
  await revisions.selectOption('choir.hollow-ooh@3'); await expect(dialog.getByLabel('Instrument source model')).toContainText('artificial three-band formants');
  await expect(dialog.getByRole('button', { name: 'Install auditioned pack', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click(); await expect(dialog.getByLabel('Prelisten route')).toContainText('ready');
  await dialog.getByRole('button', { name: 'Audition controls', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Control audition completed', { timeout: 15000 });
  await dialog.getByRole('button', { name: 'Install auditioned pack', exact: true }).click(); await expect(dialog.getByLabel('Sound library status')).toContainText('Pack installed');
  expect(await page.evaluate(() => ({ project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex }))).toEqual(before);
  await dialog.getByRole('button', { name: 'Apply to selected lane', exact: true }).click(); await expect(dialog.getByLabel('Sound library status')).toContainText('Instrument applied');
  expect(await page.evaluate(() => JSON.stringify(window.__PROCGEN_STUDIO__.getProject()))).toContain('worklet-choir');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  for (const name of ['VOWEL', 'BREATH', 'SIZE', 'CHORUS']) await expect(page.getByRole('group', { name: name + ' · held voices', exact: true })).toBeVisible();
});

for (const fixture of [
  { title: 'Plucked Garden requires real worklet application before Install and Apply', prepare: 'Prepare plucked garden', revision: 'pluck.wire-ladder@1', count: 7 },
  { title: 'Ensemble identities prepare a separate real source and preserve the physical world through Apply and Undo', prepare: 'Prepare ensemble identities', revision: 'ensemble.timber-pickers@1', count: 1, tags: ['@boundary', '@workstation-typed-controls'] }
]) test(fixture.title, { tag: fixture.tags || [] }, async ({ page }, testInfo) => {
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=911&lanes=1');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__);
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  const worldState = () => page.evaluate(async () => {
    const root = new URL('./', location.href), world = window.__PROCGEN_LANES__.world;
    const { captureProcgenCheckpoint } = await import(new URL('js/app/procgen/workstation/ProcgenCheckpoint.js', root));
    const { hashProcgenPhysicsCheckpoint } = await import(new URL('js/app/procgen/workstation/ProcgenCheckpointProvenance.js', root));
    window.__ensembleSourceWorld ||= world;
    return { physics: await hashProcgenPhysicsCheckpoint(captureProcgenCheckpoint(world)), sameWorld: world === window.__ensembleSourceWorld, tick: world.tickIndex,
      project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()) };
  });
  const before = await worldState();
  await inspectLane(page, 'Lane'); await page.getByRole('button', { name: 'Sound library…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Sound library', exact: true });
  await dialog.getByRole('button', { name: fixture.prepare, exact: true }).click();
  const revisions = dialog.getByLabel('Saved instrument revision'); await expect(revisions.locator('option')).toHaveCount(fixture.count, { timeout: 30000 });
  await revisions.selectOption(fixture.revision); await expect(dialog.getByLabel('Instrument source model')).toContainText('seeded fractional-delay string');
  await expect(dialog.getByRole('button', { name: 'Install auditioned pack', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click(); await expect(dialog.getByLabel('Prelisten route')).toContainText('ready');
  await dialog.getByRole('button', { name: 'Audition controls', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Control audition completed', { timeout: 15000 });
  await dialog.getByRole('button', { name: 'Install auditioned pack', exact: true }).click(); await expect(dialog.getByLabel('Sound library status')).toContainText('Pack installed');
  expect(await worldState()).toEqual(before);
  await dialog.getByRole('button', { name: 'Apply to selected lane', exact: true }).click(); await expect(dialog.getByLabel('Sound library status')).toContainText('Instrument applied');
  expect(await page.evaluate(() => JSON.stringify(window.__PROCGEN_STUDIO__.getProject()))).toContain('worklet-pluck');
  const applied = await worldState(); expect(applied.physics).toBe(before.physics); expect(applied.tick).toBe(before.tick); expect(applied.sameWorld).toBe(true);
  if (fixture.tags) {
    expect(applied.project).toContain('ensemble.timber-pickers');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click(); await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.undo());
    await expect.poll(worldState).toEqual(before); await testInfo.attach('ensemble-source-world-isolation', { contentType: 'application/json', body: JSON.stringify({ before, applied, restored: await worldState() }) });
  }
});

test('struck materials audition real native mode children and expose saved onset controls after Apply', async ({ page }) => {
  await page.addInitScript(() => {
    window.materialSourcesStarted = 0; window.materialSourcesEnded = 0; const native = window.AudioContext.prototype.createOscillator;
    window.AudioContext.prototype.createOscillator = function() {
      const source = native.call(this), start = source.start.bind(source); source.start = (...args) => { window.materialSourcesStarted++; return start(...args); };
      source.addEventListener('ended', () => { window.materialSourcesEnded++; }, { once: true }); return source;
    };
  });
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=911&lanes=1');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__);
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  await inspectLane(page, 'Lane'); await page.getByRole('button', { name: 'Sound library…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Sound library', exact: true });
  await dialog.getByRole('button', { name: 'Prepare struck materials', exact: true }).click();
  const revisions = dialog.getByLabel('Saved instrument revision'); await expect(revisions.locator('option')).toHaveCount(5, { timeout: 30000 });
  await revisions.selectOption('material.timber@1'); await expect(dialog.getByLabel('Instrument source model')).toContainText('4 authored damped-sine modes');
  await dialog.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click(); await expect(dialog.getByLabel('Prelisten route')).toContainText('ready');
  await dialog.getByRole('button', { name: 'Audition controls', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Control audition completed', { timeout: 15000 });
  const children = await page.evaluate(() => ({ started: window.materialSourcesStarted, ended: window.materialSourcesEnded }));
  expect(children.started).toBe(4); await expect.poll(() => page.evaluate(() => window.materialSourcesEnded)).toBe(4);
  await dialog.getByRole('button', { name: 'Install auditioned pack', exact: true }).click(); await expect(dialog.getByLabel('Sound library status')).toContainText('Pack installed');
  await dialog.getByRole('button', { name: 'Apply to selected lane', exact: true }).click(); await expect(dialog.getByLabel('Sound library status')).toContainText('Instrument applied');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  for (const name of ['MASS', 'HARDNESS', 'DAMPING', 'HOLLOW']) await expect(page.getByLabel(name + ' · next onset', { exact: true })).toBeVisible();
});

test('FM Forge stages original source recipes and only applies the auditioned installed revision', async ({ page }) => {
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=911&lanes=2');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__);
  const before = await page.evaluate(() => {
    window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause();
    return { project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex };
  });
  await inspectLane(page, 'Lane'); await page.getByRole('button', { name: 'Sound library…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Sound library', exact: true });
  await dialog.getByRole('button', { name: 'Prepare FM Forge', exact: true }).click();
  const revisions = dialog.getByLabel('Saved instrument revision'); await expect(revisions.locator('option')).toHaveCount(4, { timeout: 30000 });
  await revisions.selectOption('forge.glass-rivet@7'); await expect(dialog.getByLabel('Instrument source model')).toContainText('1:2.71');
  await expect(dialog.getByRole('button', { name: 'Apply to selected lane', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click();
  await expect(dialog.getByLabel('Prelisten route')).toContainText('ready');
  await dialog.getByRole('button', { name: 'Audition controls', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Control audition completed', { timeout: 15000 });
  await dialog.getByRole('button', { name: 'Install auditioned pack', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Pack installed');
  expect(await page.evaluate(() => ({ project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex }))).toEqual(before);
  await dialog.getByRole('button', { name: 'Apply to selected lane', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Instrument applied');
  expect(await page.evaluate(() => JSON.stringify(window.__PROCGEN_STUDIO__.getProject()))).toContain('native-fm');
});

test('built sound library keeps world/project state unchanged through staging, audition and installation, then applies a pinned revision', async ({ page }) => {
  await page.addInitScript(() => {
    window.soundLibraryMidiRequests = 0;
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => { window.soundLibraryMidiRequests++; throw new Error('Unexpected hardware permission request'); } });
  });
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=911&lanes=2');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__);
  const before = await page.evaluate(() => {
    window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause();
    return { project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex };
  });
  await inspectLane(page, 'Lane'); await page.getByRole('button', { name: 'Sound library…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Sound library', exact: true });
  await dialog.getByRole('button', { name: 'Prepare factory instruments', exact: true }).click();
  const revisions = dialog.getByLabel('Saved instrument revision');
  await expect(revisions.locator('option')).toHaveCount(4, { timeout: 30000 }); await revisions.selectOption('foundation.soft-triangle@3');
  await expect(dialog.getByRole('button', { name: 'Apply to selected lane', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click();
  await expect(dialog.getByLabel('Prelisten route')).toContainText('ready');
  await dialog.getByRole('button', { name: 'Audition controls', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Control audition completed', { timeout: 15000 });
  await dialog.getByRole('button', { name: 'Install auditioned pack', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Pack installed');
  expect(await page.evaluate(() => ({ project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex }))).toEqual(before);
  await expect(dialog.getByRole('button', { name: 'Prepare selected material', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Apply to selected lane', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Instrument applied');
  const applied = await page.evaluate(() => ({ reference: window.__PROCGEN_STUDIO__.getProject().procgen.lanes[0].instrumentRef,
    tick: window.__PROCGEN_LANES__.world.tickIndex, hardwareRequests: window.soundLibraryMidiRequests }));
  expect(applied.reference).toMatchObject({ schema: 'lemmings-sound-reference/v1', patchId: 'foundation.soft-triangle', revision: 3 });
  expect(applied.reference.definitionHash).toMatch(/^[a-f0-9]{64}$/); expect(applied.tick).toBe(before.tick); expect(applied.hardwareRequests).toBe(0);
  await dialog.getByRole('button', { name: 'Prepare reference export', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Download prepared file', exact: true })).toBeEnabled();
  const download = page.waitForEvent('download'); await dialog.getByRole('button', { name: 'Download prepared file', exact: true }).click();
  expect((await download).suggestedFilename()).toMatch(/\.lemmings-sound$/);
  await expect(dialog.getByLabel('Sound library status')).toContainText('Download requested');
});

test('a pinned worklet lane sends actual voice measurements through physical playback to the actor view', { tag: '@boundary' }, async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=911&lanes=1');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__);
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  await inspectLane(page, 'Lane'); await page.getByRole('button', { name: 'Sound library…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Sound library', exact: true });
  await dialog.getByRole('button', { name: 'Prepare factory instruments', exact: true }).click();
  const revisions = dialog.getByLabel('Saved instrument revision');
  await expect(revisions.locator('option')).toHaveCount(4, { timeout: 30000 }); await revisions.selectOption('foundation.held-sine@2');
  await dialog.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click();
  await expect(dialog.getByLabel('Prelisten route')).toContainText('ready');
  await dialog.getByRole('button', { name: 'Audition controls', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Control audition completed', { timeout: 15000 });
  await dialog.getByRole('button', { name: 'Install auditioned pack', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Pack installed');
  await dialog.getByRole('button', { name: 'Apply to selected lane', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Instrument applied'); await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('#procgenListen').click(); await page.evaluate(() => window.__PROCGEN_STUDIO__.play());
  await page.waitForFunction(() => {
    const renderer = window.__PROCGEN_LANES__.renderer, manager = renderer.actorEffects;
    for (const [actorId, box] of manager.mailboxes) {
      const source = [...box.sources.values()].find(record => record.effectId === 'worklet-sine.voice-output' && record.quantity === 'rms' && record.evidenceClass === 'measured' && record.value > 0);
      if (!source) continue;
      window.realWorkletDisplayReceipt = { actorId, source, epoch: manager.epoch, tick: renderer.world.tickIndex };
      manager.setProfile({ version: 1, enabled: true, intensity: 1, smoothingMs: 0,
        bindings: [{ effectId: source.effectId, quantity: 'rms', channel: 'scale' }] }, { actorId }); return true;
    }
    return false;
  }, null, { timeout: 30000 });
  const receipt = await page.evaluate(async () => {
    const renderer = window.__PROCGEN_LANES__.renderer, found = window.realWorkletDisplayReceipt;
    const studio = window.__PROCGEN_STUDIO__, root = new URL('./', location.href);
    const { describeSelectedProcessor, createPhysicalSoundReport } = await import(new URL('js/app/procgen/workstation/PhysicalCauseExplanation.js', root));
    const selectedActor = { actorId: found.actorId, worldId: renderer.world.worldId, generation: renderer.world.generation };
    const [lane] = studio.handlers.laneDisplayState(studio.getProject().procgen.lanes.map(row => row.id));
    const selected = { ...lane, selectedActor }, sources = studio.handlers.selectedSoundSources();
    const report = createPhysicalSoundReport(selected, sources);
    const processor = describeSelectedProcessor(selected, sources);
    const visual = renderer.actorEffects.evaluate(found.actorId, performance.now());
    window.__PROCGEN_STUDIO__.transport.pause();
    return { ...found, visual, processor, report, observationClosed: !renderer.actorEffects.subscription };
  });
  expect(receipt.processor).toContain('worklet-sine applied the onset at frame');
  expect(receipt.report.events.some(event => event.receipts.some(row => row.kernel?.stage === 'render-kernel-applied'))).toBe(true);
  expect(receipt.report).toMatchObject({ acousticReceipt: false, pcmIncluded: false });
  expect(receipt.epoch.executionEpoch).not.toContain('@owned-execution:'); expect(receipt.source.muted).toBe(false);
  expect(receipt.source.tap).toBe('voice-pre-pan-pre-owner-bus'); expect(receipt.source.detectorDelayFrames).toBeGreaterThan(0);
  expect(receipt.visual.scale).toBeGreaterThan(1); expect(receipt.observationClosed).toBe(true);
  await testInfo.attach('real-worklet-actor-display.json', { body: JSON.stringify({ ...receipt, acousticReceipt: false }), contentType: 'application/json' });
});

test('selected control WAV rendering uses a real immutable worker without enabling local or hardware output', async ({ page }) => {
  await page.addInitScript(() => {
    window.renderAudioOpens = 0; window.renderMidiRequests = 0; const NativeContext = window.AudioContext;
    window.AudioContext = class extends NativeContext { constructor(options) { window.renderAudioOpens++; super(options); } };
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => { window.renderMidiRequests++; throw new Error('Unexpected MIDI request'); } });
  });
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=911&lanes=1');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__);
  const before = await page.evaluate(() => {
    window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause();
    return { project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex };
  });
  await inspectLane(page, 'Lane'); await page.getByRole('button', { name: 'Sound library…', exact: true }).click(); const dialog = page.getByRole('dialog', { name: 'Sound library', exact: true });
  await dialog.getByRole('button', { name: 'Prepare factory instruments', exact: true }).click();
  const revisions = dialog.getByLabel('Saved instrument revision'); await expect(revisions.locator('option')).toHaveCount(4, { timeout: 30000 });
  await revisions.selectOption('foundation.held-sine@2'); await dialog.getByLabel('Rendered reference sample rate').selectOption('44100');
  await dialog.getByRole('button', { name: 'Render controls WAV', exact: true }).click();
  await expect(dialog.getByLabel('Sound library status')).toContainText('Control reference WAV prepared at 44100 Hz', { timeout: 30000 });
  const pending = page.waitForEvent('download'); await dialog.getByRole('button', { name: 'Download prepared file', exact: true }).click();
  const download = await pending, bytes = await readFile(await download.path()); let manifest = null, pcm = null;
  for (let offset = 12; offset < bytes.length;) {
    const id = bytes.toString('ascii', offset, offset + 4), length = bytes.readUInt32LE(offset + 4), body = bytes.subarray(offset + 8, offset + 8 + length);
    if (id === 'lmjs') manifest = JSON.parse(body.toString('utf8')); if (id === 'data') pcm = body; offset += 8 + length + length % 2;
  }
  expect(manifest).toMatchObject({ schema: 'lemmings-rendered-audition/v1', sampleRate: 44100, physicalTakeEvidence: false, acousticReceipt: false,
    source: { patchIdentity: 'foundation.held-sine@2' }, tail: { state: 'all-voices-ended' } });
  expect(manifest.applicationBuildId).toMatch(/^[a-f0-9]{64}$/); expect(createHash('sha256').update(pcm).digest('hex')).toBe(manifest.pcmHash);
  expect(manifest.statistics.peak).toBeGreaterThan(0);
  const after = await page.evaluate(() => ({ project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex,
    audioOpens: window.renderAudioOpens, hardwareRequests: window.renderMidiRequests }));
  expect(after).toEqual({ ...before, audioOpens: 0, hardwareRequests: 0 });
});

test('master recording uses the real capture worklet and keeps PCM after a canceled file save', { tag: '@boundary' }, async ({ page }) => {
  await page.addInitScript(() => {
    window.captureMidiRequests = 0; window.captureMicRequests = 0;
    if (navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => {
      window.captureMicRequests++; throw new Error('Unexpected microphone request');
    } });
    window.capturePickerCount = 0; window.captureFileChunks = []; window.captureFileClosed = false;
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => { window.captureMidiRequests++; throw new Error('Unexpected MIDI request'); } });
    window.showSaveFilePicker = async () => {
      if (++window.capturePickerCount === 1) throw new window.DOMException('Canceled by fixture', 'AbortError');
      return { createWritable: async () => ({ write: async bytes => { window.captureFileChunks.push(Array.from(bytes)); },
        close: async () => { window.captureFileClosed = true; }, abort: async () => {} }) };
    };
  });
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=911&lanes=2');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__);
  await useWorkstationControl(page, page.getByRole('button', { name: 'Record audio…', exact: true }), {'button':'Record audio…'}, 'click');
  const dialog = page.getByRole('dialog', { name: 'Record browser master', exact: true });
  await expect(dialog.getByRole('button', { name: 'Start master capture', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click(); await page.locator('#procgenListen').click();
  await useWorkstationControl(page, page.getByRole('button', { name: 'Record audio…', exact: true }), {'button':'Record audio…'}, 'click');
  await dialog.getByRole('button', { name: 'Start master capture', exact: true }).click();
  await expect.poll(async () => `${await dialog.getByRole('status').textContent()}\n${(await dialog.locator('p').allTextContents()).join('\n')}`, { timeout: 15000 })
    .toMatch(/^(recording|partial) ·/);
  // Start the performance after the tap is armed so its opening notes
  // are captured even on a slow host.
  await page.evaluate(() => window.__PROCGEN_STUDIO__.play());
  await expect.poll(async () => {
    const text = await dialog.getByRole('status').textContent(); return /^partial ·/.test(text) || Number(text.match(/([\d,]+) received frames/)?.[1].replaceAll(',', '') || 0) > 24000;
  }, { timeout: 15000 }).toBe(true);
  try { await dialog.getByRole('button', { name: 'Stop capture', exact: true }).click({ timeout: 1500 }); }
  catch (error) { if (!/^(ready|partial) ·/.test(await dialog.getByRole('status').textContent())) throw error; }
  await expect(dialog.getByRole('status')).toContainText(/ready|partial/);
  await dialog.getByRole('button', { name: 'Save captured WAV', exact: true }).click(); await expect(dialog).toContainText('Save canceled. Captured PCM remains available.');
  await dialog.getByRole('button', { name: 'Save captured WAV', exact: true }).click(); await expect(dialog).toContainText('WAV stream closed successfully.');
  const receipt = await page.evaluate(() => ({ chunks: window.captureFileChunks, fileClosed: window.captureFileClosed, hardwareRequests: window.captureMidiRequests, microphoneRequests: window.captureMicRequests }));
  const bytes = Buffer.concat(receipt.chunks.map(chunk => Buffer.from(chunk))); let manifest, samples;
  for (let offset = 12; offset < bytes.length;) {
    const id = bytes.toString('ascii', offset, offset + 4), length = bytes.readUInt32LE(offset + 4), body = bytes.subarray(offset + 8, offset + 8 + length);
    if (id === 'lmjs') manifest = JSON.parse(body.toString('utf8')); if (id === 'data') samples = body; offset += 8 + length + length % 2;
  }
  expect(receipt.microphoneRequests).toBe(0);
  expect(manifest.provenance.observationWindows.reduce((total, row) => total + row.endFrameExclusive - row.firstFrame, 0)).toBe(manifest.timelineFrames);
  expect(manifest.provenance.exactGraphApplicationFrames).toBe(false);
  expect(manifest.provenance.graphRevisionHistory[0].latencyProfile).toBeTruthy();
  expect(receipt.fileClosed).toBe(true); expect(receipt.hardwareRequests).toBe(0); expect(samples.length).toBe(manifest.timelineFrames * 8);
  expect(manifest).toMatchObject({ schema: 'lemmings-master-pcm/v1', tap: 'post-protection-shared-browser-master', channels: 2,
    includesCurrentMasterOwnersAndAuditions: true, acousticEvidence: false, terminalAcknowledged: true, format: 'float32-le' });
  expect(['Ready', 'Partial']).toContain(manifest.state);
  expect(manifest.timelineFrames).toBeGreaterThan(0);
  if (manifest.state === 'Partial') {
    expect(manifest.stopReason).toBe('noncontiguous-render-clock'); expect(manifest.gaps).toEqual([]);
    expect(manifest.capturedFrames).toBe(manifest.timelineFrames); expect(manifest.clockDiscontinuity.expectedFrame).toBe(manifest.endFrameExclusive);
    expect(manifest.clockDiscontinuity.actualFrame).not.toBe(manifest.clockDiscontinuity.expectedFrame);
    expect(Number.isSafeInteger(manifest.clockDiscontinuity.actualFrame)).toBe(true);
    expect(manifest.clockDiscontinuity.frames).toBeGreaterThan(0); expect(manifest.clockDiscontinuity.frames).toBeLessThanOrEqual(8192);
  } else { expect(manifest.timelineFrames).toBeGreaterThan(24000); expect(manifest.clockDiscontinuity).toBeNull(); }
  let peak = 0, nonfinite = 0;
  for (let at = 0; at < samples.length; at += 4) { const sample = samples.readFloatLE(at); if (!Number.isFinite(sample)) nonfinite++; else peak = Math.max(peak, Math.abs(sample)); }
  expect(nonfinite).toBe(0); if (manifest.state === 'Ready') expect(peak).toBeGreaterThan(0);
  console.log('Master capture receipt ' + JSON.stringify({ state: manifest.state, frames: manifest.timelineFrames, captured: manifest.capturedFrames, stopReason: manifest.stopReason, clockDiscontinuity: manifest.clockDiscontinuity, peak, nonfinite }));
  await dialog.getByRole('button', { name: 'Discard captured PCM', exact: true }).click(); await expect(dialog.getByRole('button', { name: 'Save captured WAV', exact: true })).toBeDisabled();
});

test('gesture search accepts a measured short trigger only for its current browser build and sample rate @boundary', async ({ page, browser }) => {
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=42&lanes=1');
  await pauseWorkstationWhenReady(page, { retryLoading: true });
  const build = new URL(page.url()).pathname.split('/').at(-2), directory = 'temp/gesture-search-' + randomUUID();
  const original = await page.evaluate(() => JSON.stringify(window.__PROCGEN_STUDIO__.getProject()));
  const qualification = await qualifySoundContent(['--browser-build=' + build,
    '--input=content/sounds/native.json','--patch=foundation.short-sine','--sample-rates=48000','--case-ids=0',
    '--include-macro-grid=false','--out-dir=' + directory], { browser });
  expect(qualification.passed, JSON.stringify(qualification)).toBe(true);
  await inspectLane(page, 'Lane');
  await page.getByRole('button', { name: 'Sound library…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Sound library', exact: true });
  await dialog.getByRole('button', { name: 'Prepare factory instruments', exact: true }).click();
  const selection = dialog.getByLabel('Saved instrument revision');
  await expect(selection.locator('option')).toHaveCount(4, { timeout: 30000 });
  const search = dialog.locator('.studio-gesture-sound-query');
  await search.locator(':scope > summary').click();
  await search.getByLabel('Intersect selected saved physical take').uncheck();
  await search.getByLabel('Requested gesture').selectOption('short-trigger');
  const rate = search.getByLabel('Measured sample rate');
  await rate.selectOption('48000');
  await search.locator('input[type=file]').setInputFiles(directory + '/gesture-descriptors.json');
  await expect(search.locator('output')).toContainText('Local receipts imported', { timeout: 15000 });
  const query = search.getByRole('button', { name: 'Search staged exact revisions' });
  const lesson = search.locator('.studio-gesture-example'), priorSelection = await selection.inputValue();
  await lesson.locator('summary').click();
  await lesson.getByRole('button', { name: 'Find a response for a 40 ms contact' }).click();
  await expect(lesson).toContainText('within a measured 40 ms gate', { timeout: 15000 });
  await expect(selection).toHaveValue(priorSelection);
  const first = search.locator('ol li').first();
  await expect(first).toContainText('measured-compatible', { timeout: 15000 });
  await first.getByRole('button').click(); await expect(selection).toHaveValue('foundation.short-sine@3');
  await rate.selectOption('96000'); await expect(first.getByRole('button')).toBeDisabled();
  await query.click(); await expect(first).not.toContainText('STALE');
  await expect(search.locator('ol')).not.toContainText('measured-compatible');
  await expect(lesson).toContainText('No demonstrated match');
  expect(await page.evaluate(() => JSON.stringify(window.__PROCGEN_STUDIO__.getProject()))).toBe(original);
});
