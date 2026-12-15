import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { revealWorkstationControl } from './helpers/workstationChrome.js';
import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';
import { inspectLane } from './helpers/workstationDock.js';

test.use({ permissions: [] });
test.setTimeout(180000);
test.beforeAll(async () => {
  test.setTimeout(150000);
  await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
});
test.afterEach(async ({ page }, testInfo) => { if (testInfo.status !== testInfo.expectedStatus && !page.isClosed()) {
  const diagnostic = await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, status = studio?.getPhysicalOutputDiagnostics({ includeSourceTraces: true });
    return { seed: studio?.getSoundSeedState(), clock: status?.clock, failures: status?.instruments?.failures,
      sources: status?.sourceRender?.renderers?.filter(row => row.assignedLanes).map(({ diagnostics }) => ({
        engineId: diagnostics.engineId, ready: diagnostics.readiness, counters: diagnostics.counters, traces: diagnostics.traces?.slice(-32)
      })) };
  }).catch(() => null);
  await testInfo.attach('seed-rebuild-failure-state', { body: JSON.stringify(diagnostic), contentType: 'application/json' });
} });
const state = page => page.evaluate(() => window.__PROCGEN_STUDIO__.getSoundSeedState());
const readyInstrument = async (page, field, branch = false) => {
  const instrument = async () => { const value = await state(page); return branch ? value.rebuild.instrument : value.instrument; };
  await expect.poll(async () => { const value = await instrument(); return !!value?.[field] || !value?.active && !!value?.error; }, { timeout: 45000 }).toBe(true);
  const value = await instrument(); expect(value.error).toBeNull(); expect(value[field]).toBe(true);
};
const boundary = page => page.evaluate(async () => {
  const root = new URL('./', location.href), { captureProcgenCheckpoint } = await import(new URL('js/app/procgen/workstation/ProcgenCheckpoint.js', root));
  const { hashProcgenPhysicsCheckpoint } = await import(new URL('js/app/procgen/workstation/ProcgenCheckpointProvenance.js', root));
  return { project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), physics: await hashProcgenPhysicsCheckpoint(captureProcgenCheckpoint(window.__PROCGEN_LANES__.world)),
    tick: window.__PROCGEN_LANES__.world.tickIndex, sameWorld: window.__seedRebuildWorld === window.__PROCGEN_LANES__.world };
});

const changeBudget = async (page, profile) => {
  const summary = page.locator('.studio-audio-runtime > summary');
  await revealWorkstationControl(page, summary);
  if (!await summary.evaluate(element => element.parentElement.open)) await summary.click();
  const select = page.getByLabel('Live and cue DSP budget', { exact: true });
  await select.selectOption(profile);
  await expect(select).toHaveValue(profile);
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.audioRuntimeState().workloadProfile)).toBe(profile);
  await summary.click();
  const menu = page.locator('.studio-command-menu[open]').filter({ has: summary });
  if (await menu.count()) await menu.locator(':scope > summary').click();
};

async function prepareBodyTake(page, { builder = false } = {}) {
  // Isolate seed playback from the low-latency deadline benchmark. The
  // shared live audio/MIDI clock still rejects late commands.
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=42&lanes=1&presentation=buffered');
  const startup = await pauseWorkstationWhenReady(page, { timeout: 90000, retryLoading: true });
  if (startup.retried) await test.info().attach('startup-recovery.json', { body: JSON.stringify(startup), contentType: 'application/json' });
  const delay = await page.evaluate(() => {
    window.__seedRebuildWorld = window.__PROCGEN_LANES__.world;
    return window.__PROCGEN_STUDIO__.getPhysicalOutputDiagnostics().clock.presentationDelayMs;
  });
  expect(delay).toBe(128);
  // Exercise the sampler's declared rate domain even when the desktop
  // default is 192 kHz. A rate rejection would never reach cost admission.
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.configureAudioRuntime({ preferredSampleRate: 48000 }));
  await page.locator('#procgenListen').click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.audioRuntimeState().observation.actualSampleRate)).toBe(48000);
  const dock = await inspectLane(page, 'Variations'); await dock.getByRole('button', { name: 'PRELISTEN route…', exact: true }).click();
  await page.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click();
  await page.evaluate(builder => { const studio = window.__PROCGEN_STUDIO__; studio.dispatch({ type: 'procgen/physicalGraph', graph: { version: 1,
    revision: studio.getProject().procgen.physicalGraph.revision + 1, instruments: [builder ?
      { id: 'builder-phrase', sourceKind: 'TerrainWorkCommitted', operationKind: 'build', pitchCents: 6000, velocity01: .75, role: 'percussion', route: 'local' } :
      { id: 'seed-rebuild-crossing', sourceKind: 'MotionCommitted', gateX: 40,
        crossingDirection: 'positive', pitchCents: 6000, velocity01: 0.8, role: 'crossing', route: 'local' }] } }); }, builder);
  await inspectLane(page, 'Physical'); await page.getByRole('button', { name: 'Record causal take', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.causalTakeState().recording)).toBe(true);
  await page.evaluate(builder => {
    const studio = window.__PROCGEN_STUDIO__, lanes = window.__PROCGEN_LANES__, world = lanes.world;
    studio.play(); lanes.pause();
    if (builder) {
      let actor;
      for (let n = 0; n < 64 && !actor; ++n) {
        lanes.step(1);
        actor = world.actors.find(row => !row.removed && !row.disabled && world.hasGroundAt(row.x, row.y) &&
          ['walk','walking'].includes(row.action?.getActionName?.() ?? row.action?.actionName));
      }
      if (!actor) throw new Error('No grounded actor to build the source phrase.');
      const work = world.enqueueIntervention({ id: 'seed:builder', kind: 'assign-worker', origin: 'manual',
        target: { generation: world.generation, actorId: actor.id }, parameters: { workerKind: 'builders' } });
      if (work.status !== 'queued') throw new Error('Builder intervention was refused.');
    }
    lanes.step(96); studio.transport.pause(); lanes.pause();
  }, builder);
  await page.getByRole('button', { name: 'Stop causal take', exact: true }).click();
  await expect.poll(() => page.evaluate(() => { const take = window.__PROCGEN_STUDIO__.handlers.causalTakeState(); return !!take.last?.takeId && !take.stopping; })).toBe(true);
  const before = await boundary(page);
  const render = async model => {
    await page.evaluate(async () => { await window.__PROCGEN_STUDIO__.handlers.openCausalAudioRender(); });
    const dialog = page.getByRole('dialog', { name: 'Render causal take owned-source revoice' }); await expect(dialog).toBeVisible();
    await dialog.getByLabel('Render source model', { exact: true }).selectOption(model);
    await dialog.getByLabel('Render end policy', { exact: true }).selectOption('exact-crop');
    await dialog.getByLabel('Include all captured dry lane stems', { exact: true }).check();
    const immediate = await dialog.getByRole('button', { name: 'Prepare revoice WAV', exact: true }).evaluate(button => {
      const dialog = button.closest('dialog'); button.click();
      return { harvestDisabled: [...dialog.querySelectorAll('button')].find(value => value.textContent === 'Harvest selected file as seed').disabled,
        selectionDisabled: dialog.querySelector('[aria-label="Prepared rendered file"]').disabled };
    });
    expect(immediate).toEqual({ harvestDisabled: true, selectionDisabled: true });
    await expect(dialog.getByRole('button', { name: 'Harvest selected file as seed', exact: true })).toBeEnabled({ timeout: 60000 });
    await dialog.getByLabel('Prepared rendered file', { exact: true }).selectOption('1'); return dialog;
  };
  return { before, render, dialog: await render('native-modal') };
}

test('harvesting the same Quarry render distinguishes the dry lane, printed mix and shared return @boundary', async ({ page }, testInfo) => {
  const { before, dialog } = await prepareBodyTake(page);
  await dialog.getByLabel('New render effect').selectOption('quarry-echo');
  await dialog.getByRole('button', { name: 'Prepare revoice WAV', exact: true }).click();
  const selection = dialog.getByLabel('Prepared rendered file');
  await expect(selection.locator('option')).toHaveCount(3, { timeout: 60000 });
  const lab = page.getByRole('region', { name: 'Sound seed laboratory' });
  const rows = [];
  for (const index of [1, 0, 2]) {
    if (rows.length) await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.openCausalAudioRender());
    await selection.selectOption({ index });
    await dialog.getByRole('button', { name: 'Harvest selected file as seed', exact: true }).click();
    await expect(lab).toBeVisible();
    if (rows.length) {
      await expect.poll(async () => (await state(page)).offeredSource).toBe(true);
      expect((await state(page)).analysis.candidate.ancestry.at(-1)).toEqual(rows.at(-1));
      await lab.getByRole('button', { name: 'Harvest offered file independently' }).click();
      await expect.poll(async () => (await state(page)).analysis.candidate).toBeNull();
    }
    await lab.getByRole('button', { name: 'Freeze selected region', exact: true }).press('Enter');
    await expect.poll(async () => (await state(page)).analysis.candidate?.assetReady, { timeout: 30000 }).toBe(true);
    const row = (await state(page)).analysis.candidate.ancestry.at(-1);
    expect(row.sourceGraphHash).toMatch(/^[a-f0-9]{64}$/);
    expect(row.bakedEffects).toBe(index === 1 ? 'none-declared' : row.sourceGraphHash);
    if (index === 1) {
      expect(row.sourceLaneId).toBeTruthy();
      await expect(lab).not.toContainText('Printed processing');
    } else await expect(lab).toContainText('Printed processing');
    if (index === 2) expect(row.sourceReturnNodeId).toBeTruthy();
    rows.push(row);
    await lab.getByRole('button', { name: 'Close seed dock' }).click();
  }
  expect(new Set(rows.map(row => row.sourceGraphHash)).size).toBe(1);
  expect(await boundary(page)).toEqual(before);
  await testInfo.attach('quarry-printed-taps', { body: JSON.stringify(rows), contentType: 'application/json' });
});

test('a captured phrase durably branches a fitted body, preserves a shared frozen project and refuses an over-budget graft cue', { tag: ['@boundary', '@workstation-local-audio'] }, async ({ page }, testInfo) => {
  const { before: capturedBoundary, render, dialog: initialDialog } = await prepareBodyTake(page);
  let before = capturedBoundary, dialog = initialDialog;
  const downloadPromise = page.waitForEvent('download'); await dialog.getByRole('button', { name: 'Download selected WAV', exact: true }).click();
  const download = await downloadPromise, file = testInfo.outputPath('original-phrase.wav'); await download.saveAs(file);
  const bytes = await readFile(file), frames = bytes.readUInt32LE(44); let onset = 0;
  const metadataAt = 56 + frames * 8;
  expect(bytes.toString('ascii', metadataAt, metadataAt + 4)).toBe('lmjs');
  const origin = JSON.parse(bytes.toString('utf8', metadataAt + 8, metadataAt + 8 + bytes.readUInt32LE(metadataAt + 4)));
  expect(origin.causalOnsets).toMatchObject({ takeId: origin.takeId, takeRevision: origin.takeRevision,
    sourceCanonicalHash: origin.sourceCanonicalHash, frames, sampleRate: origin.sampleRate });
  expect(origin.causalOnsets.entries.length).toBeGreaterThan(0);
  while (onset < frames && Math.max(Math.abs(bytes.readFloatLE(56 + onset * 8)), Math.abs(bytes.readFloatLE(60 + onset * 8))) < 0.0001) onset++;
  expect(onset).toBeLessThan(frames - 8192); const first = Math.max(0, onset - 32), end = Math.min(frames, first + 24000);
  await dialog.getByRole('button', { name: 'Harvest selected file as seed', exact: true }).click();
  const lab = page.getByRole('region', { name: 'Sound seed laboratory' }); await expect(lab).toBeVisible();
  await lab.getByLabel('Trim in · parent frame', { exact: true }).fill(String(first)); await lab.getByLabel('Trim out · exclusive parent frame', { exact: true }).fill(String(end));
  const leftHandle = lab.getByLabel('Trim in handle', { exact: true });
  await leftHandle.press('ArrowRight'); await expect(lab.getByLabel('Trim in · parent frame', { exact: true })).toHaveValue(String(first + 1));
  await leftHandle.press('ArrowLeft'); await expect(lab.getByLabel('Trim in · parent frame', { exact: true })).toHaveValue(String(first));
  await lab.getByRole('button', { name: 'Freeze selected region', exact: true }).press('Enter'); await expect.poll(async () => (await state(page)).analysis.candidate?.assetReady).toBe(true);
  const frozen = (await state(page)).analysis.candidate;
  const wave = lab.locator('.studio-seed-plot canvas');
  await expect(wave).toHaveAttribute('data-first-parent-frame', String(first));
  await expect(wave).toHaveAttribute('data-end-parent-frame', String(end));
  expect(frozen).toMatchObject({ firstParentFrame: first, endParentFrame: end, frames: end - first });
  expect(await wave.evaluate(canvas => {
    const ctx = canvas.getContext('2d');
    return [0, canvas.width - 1].map(x => Array.from(ctx.getImageData(x, 0, 1, 1).data));
  })).toEqual([[255, 221, 117, 255], [255, 153, 121, 255]]);
  await lab.getByText('BODY FIT · editable damped-sinusoid approximation', { exact: true }).click(); await lab.getByRole('button', { name: 'Estimate body modes', exact: true }).click();
  await expect.poll(async () => (await state(page)).modal.analysis?.estimate?.modes.length, { timeout: 45000 }).toBeGreaterThan(0);
  await expect(lab.getByRole('button', { name: 'Refit edited mode selection', exact: true })).toBeEnabled({ timeout: 10000 });
  await lab.getByRole('button', { name: 'Refit edited mode selection', exact: true }).click();
  await expect.poll(async () => Array.isArray((await state(page)).modal.analysis?.recipe?.manualModes), { timeout: 45000 }).toBe(true);
  const transform = lab.getByLabel('Seed recipe', { exact: true });
  await transform.selectOption('feedforward-graft');
  await lab.getByLabel('Pitch declaration', { exact: true }).selectOption('pitched');
  const modes = lab.locator('.studio-seed-mode-list > div');
  const offered = (await state(page)).modal.analysis.estimate.modes;
  const index = offered.findIndex(mode => mode.frequencyHz >= 40 && mode.frequencyHz <= 6400 &&
    mode.t60Seconds >= 0.04 && mode.t60Seconds <= 4 && mode.amplitude > 1e-10);
  expect(index).toBeGreaterThanOrEqual(0);
  const hz = Math.max(200, Math.min(1500, offered[index].frequencyHz));
  const cents = lab.getByLabel('Declared root · MIDI cents', { exact: true });
  await cents.fill(String(Math.round(6900 + 1200 * Math.log2(hz / 440)))); await cents.press('Tab');
  await modes.nth(index).getByRole('checkbox').first().check();
  const offerFit = lab.getByRole('button', { name: 'Offer reviewed modes to SPECTRUM / TUNING' });
  await offerFit.press('Enter');
  const returnToFit = page.getByRole('button', { name: 'Review estimated source modes in Seed Lab' });
  await expect(returnToFit).toBeFocused({ timeout: 15000 });
  await expect(lab).toBeHidden();
  await returnToFit.press('Enter');
  await expect(lab).toBeVisible();
  await expect(page.locator('#procgenDeepDock')).toBeHidden();
  await expect(modes.first().getByRole('spinbutton').first()).toBeFocused();
  await expect(modes.nth(index).getByRole('checkbox').first()).toBeChecked();
  await expect(transform).toHaveValue('feedforward-graft');
  expect(await boundary(page)).toEqual(before);
  await modes.nth(index).getByRole('checkbox').first().uncheck();
  await cents.fill('6000'); await cents.press('Tab');
  await lab.getByLabel('Graft body component', { exact: true }).selectOption('tin');
  await lab.getByRole('button', { name: 'Compile seed instrument', exact: true }).click();
  const anatomy = lab.locator('.studio-graft-anatomy');
  await expect(anatomy).toContainText('energy cap', { timeout: 45000 });
  const contract = (await state(page)).instrument.recipe.graft;
  await expect(anatomy).toContainText(contract.bodyRef.contentHash);
  await expect(anatomy).toContainText(contract.observationRef.contentHash);
  await expect(anatomy).toContainText('up to 2 logical voices');
  await expect(anatomy).toContainText('44 DSP units per onset');
  expect(await boundary(page)).toEqual(before);
  await lab.getByLabel('Graft body component', { exact: true }).selectOption('wood');
  await expect(anatomy).toContainText('Draft');
  await expect(anatomy).not.toContainText(contract.bodyRef.contentHash);
  await expect(lab.getByRole('button', { name: 'Apply to selected lane', exact: true })).toBeDisabled();
  await transform.selectOption('modal-body');
  await lab.getByLabel('Pitch declaration', { exact: true }).selectOption('pitched'); await lab.getByRole('button', { name: 'Compile seed instrument', exact: true }).click();
  await expect.poll(async () => {
    const value = await state(page);
    return value.instrument.recipe?.transform === 'modal-body' && value.instrument.compiledPatchReady && value.compiledDraft === value.recipeDraft;
  }, { timeout: 45000 }).toBe(true);
  const original = await state(page); expect(await boundary(page)).toEqual(before);
  await lab.getByRole('button', { name: 'Audition seed controls', exact: true }).click(); await readyInstrument(page, 'audibleAuditionReady');
  await lab.getByRole('button', { name: 'Save playable seed locally', exact: true }).click(); await readyInstrument(page, 'durable');
  await lab.getByRole('button', { name: 'Apply to selected lane', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.lanes[0].instrumentRef?.packHash)).toBe(original.instrument.contentHash);
  const frozenProject = await page.evaluate(async () => {
    const root = new URL('./', location.href), module = await import(new URL('js/app/procgen/workstation/ProcgenSessionStorage.js', root));
    const store = module.createProcgenSessionStorage(), id = 'doc:seed-rebuild-unselected', session = window.__PROCGEN_STUDIO__.capture('Unselected shared frozen graft', { resume: false });
    try { await store.saveDocument(id, 0, session, 'seed-rebuild-unselected-commit'); return await store.loadDocument(id); } finally { store.close(); }
  });
  before = await boundary(page); expect(before.physics).toBe(capturedBoundary.physics); expect(before.sameWorld).toBe(true);
  dialog = await render('worklet-sine'); await dialog.getByRole('button', { name: 'Harvest selected file as seed', exact: true }).click();
  await expect.poll(async () => (await state(page)).offeredSource).toBe(true); expect((await state(page)).analysis.candidate.assetHash).toBe(frozen.assetHash);
  await lab.getByRole('button', { name: 'Plan selected derived rebuild', exact: true }).click();
  await expect.poll(async () => { const plan = (await state(page)).rebuildPlan; return plan?.state === 'unavailable' ? { state: plan.state, blockers: plan.blockers } : plan?.state; }).toBe('rebuildable');
  const plan = (await state(page)).rebuildPlan; expect(plan.nodes.map(node => node.id)).toEqual(['source', 'region', 'modal', 'patch']);
  await lab.getByRole('button', { name: 'Prepare selected derived branch', exact: true }).click();
  await expect.poll(async () => (await state(page)).rebuild.summary?.contentHash, { timeout: 60000 }).toBeTruthy();
  const prepared = await state(page); expect(prepared.rebuild.summary.contentHash).not.toBe(original.instrument.contentHash);
  expect(prepared.analysis.candidate.assetHash).toBe(frozen.assetHash); expect(prepared.instrument.contentHash).toBe(original.instrument.contentHash); expect(await boundary(page)).toEqual(before);
  await expect(lab.getByRole('button', { name: 'Apply derived branch to selected lane', exact: true })).toBeDisabled();
  await lab.getByRole('button', { name: 'Audition derived branch', exact: true }).click(); await readyInstrument(page, 'audibleAuditionReady', true);
  await lab.getByRole('button', { name: 'Save derived branch locally', exact: true }).click(); await readyInstrument(page, 'durable', true);
  expect(await boundary(page)).toEqual(before);
  await page.evaluate(() => {
    const handlers = window.__PROCGEN_STUDIO__.handlers;
    window.originalSeedApply = handlers.applyInstalledInstrument;
    handlers.applyInstalledInstrument = () => false;
  });
  const applyBranch = lab.getByRole('button', { name: 'Apply derived branch to selected lane', exact: true });
  await applyBranch.press('Enter');
  await expect.poll(async () => (await state(page)).rebuild.error).toContain('remains saved');
  expect(await boundary(page)).toEqual(before);
  expect((await state(page)).rebuild.instrument.durable).toBe(true);
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.handlers.applyInstalledInstrument = window.originalSeedApply; });
  await applyBranch.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.lanes[0].instrumentRef?.packHash)).toBe(prepared.rebuild.summary.contentHash);
  const applied = await boundary(page); expect(applied.physics).toBe(before.physics); expect(applied.tick).toBe(before.tick); expect(applied.sameWorld).toBe(true);
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.undo()); expect(await boundary(page)).toEqual(before);
  await page.evaluate(async () => { const root = new URL('./', location.href); window.__seedRebuildOffline = {
    storage: await import(new URL('js/app/procgen/workstation/ProcgenSessionStorage.js', root)), registry: await import(new URL('js/app/midi-ui/SoundContentRegistry.js', root)),
    budget: await import(new URL('js/app/resources/ResourceBudget.js', root)), catalog: await import(new URL('js/app/midi-ui/NativeInstrumentSchema.js', root)) }; });
  await page.context().setOffline(true);
  const offline = await page.evaluate(async hashes => {
    const modules = window.__seedRebuildOffline, budget = modules.budget.createResourceBudget(), catalog = await modules.catalog.getNativeInstrumentCatalog(), store = modules.storage.createProcgenSessionStorage();
    const registry = modules.registry.createSoundContentRegistry({ indexedDB: window.indexedDB, keyRange: window.IDBKeyRange, resourceBudget: budget });
    try { const packs = []; for (const hash of hashes) { const loan = await registry.loadPack(hash, { engineDescriptors: catalog.descriptors });
      try { packs.push({ hash: loan.prepared.contentHash, patches: loan.prepared.patches.map(patch => ({ hash: patch.definitionHash, state: patch.state })) }); } finally { loan.release(); } }
    return { frozenProject: await store.loadDocument('doc:seed-rebuild-unselected'), packs }; }
    finally { registry.close(); store.close(); }
  }, [original.instrument.contentHash, prepared.rebuild.summary.contentHash]);
  await page.context().setOffline(false); expect(offline.frozenProject).toEqual(frozenProject);
  expect(offline.packs.map(pack => pack.hash)).toEqual([original.instrument.contentHash, prepared.rebuild.summary.contentHash]);
  expect(offline.packs.every(pack => pack.patches.every(patch => patch.state === 'definition-admitted'))).toBe(true);
  await lab.getByLabel('Seed recipe', { exact: true }).selectOption('feedforward-graft'); await lab.getByLabel('Graft body component', { exact: true }).selectOption('fitted');
  await lab.getByRole('button', { name: 'Plan selected derived rebuild', exact: true }).click(); await expect.poll(async () => (await state(page)).rebuildPlan?.transform).toBe('feedforward-graft');
  const graftPlan = (await state(page)).rebuildPlan;
  await lab.getByRole('button', { name: 'Prepare selected derived branch', exact: true }).click();
  await expect.poll(async () => (await state(page)).rebuild.summary?.planHash, { timeout: 60000 }).toBe(graftPlan.planHash);
  await expect.poll(async () => (await state(page)).rebuild.active).toBe(false);
  await lab.getByRole('button', { name: 'Audition derived branch', exact: true }).click();
  await expect.poll(async () => (await state(page)).rebuild.error, { timeout: 15000 })
    .toMatch(/^Audition command was rejected: (workload-source-reservations|reserved-interval-capacity)$/);
  const refusedGraft = (await state(page)).rebuild;
  expect(refusedGraft.instrument.compiledPatchReady).toBe(true); expect(refusedGraft.instrument.audibleAuditionReady).toBe(false); expect(refusedGraft.instrument.durable).toBe(false);
  await expect(lab.getByRole('button', { name: 'Apply derived branch to selected lane', exact: true })).toBeDisabled();
  expect((await state(page)).analysis.candidate.assetHash).toBe(frozen.assetHash); expect(await boundary(page)).toEqual(before);
  await changeBudget(page, 'cue');
  await lab.getByRole('button', { name: 'Audition derived branch', exact: true }).click();
  await readyInstrument(page, 'audibleAuditionReady', true);
  const admittedGraft = (await state(page)).rebuild;
  expect(admittedGraft.summary.planHash).toBe(graftPlan.planHash);
  expect(admittedGraft.instrument.durable).toBe(false);
  await changeBudget(page, 'live');
  expect(await boundary(page)).toEqual(before);
  await lab.getByRole('button', { name: 'Save derived branch locally', exact: true }).click();
  await readyInstrument(page, 'durable', true);
  await applyBranch.press('Enter');
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.lanes[0].instrumentRef?.packHash),
    { timeout: 20000 }).toBe(admittedGraft.summary.contentHash);
  const installed = await boundary(page);
  expect(installed).toMatchObject({ physics: before.physics, tick: before.tick, sameWorld: true });
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.undo());
  expect(await boundary(page)).toEqual(before);
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.redo());
  expect(await boundary(page)).toEqual(installed);
  const persisted = await page.evaluate(async () => {
    const store = window.__seedRebuildOffline.storage.createProcgenSessionStorage();
    const studio = window.__PROCGEN_STUDIO__, session = studio.capture('Fitted voice', { resume: false });
    try {
      await store.saveDocument('doc:fitted-voice', 0, session, 'fitted-voice-commit');
      const reopened = await store.loadDocument('doc:fitted-voice');
      return { reference: reopened.session.project.procgen.lanes[0].instrumentRef, paused: !reopened.session.transport.playing };
    } finally { store.close(); }
  });
  expect(persisted.reference).toEqual(JSON.parse(installed.project).procgen.lanes[0].instrumentRef);
  expect(persisted.paused).toBe(true);
  const readGraft = () => page.evaluate(() => {
    const status = window.__PROCGEN_STUDIO__.getPhysicalOutputDiagnostics({ requestSourceDiagnostics: true, includeSourceTraces: true });
    const sample = status.sourceRender.renderers.find(row => row.assignedLanes && row.diagnostics.engineId === 'worklet-sample');
    return { traces: sample?.diagnostics.traces, ready: sample?.diagnostics.readiness, counters: sample?.diagnostics.counters, key: sample?.key,
      failures: status.instruments?.failures, enabled: status.audioEnabled, accepted: status.accepted, rejected: status.rejected };
  });
  // Capture stopped the physical output session. Generate a fresh completed
  // batch before inspecting the new session, then set the performance gate.
  await lab.getByRole('button', { name: 'Close seed dock', exact: true }).click();
  await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, api = window.__PROCGEN_LANES__;
    studio.play(); api.pause(); api.step();
  });
  await expect.poll(async () => {
    const result = await readGraft();
    if (result.failures?.some(failure => failure.code === 'preparation-retirement-unknown')) throw new Error(JSON.stringify(result.failures));
    return result;
  }, { timeout: 15000 }).toMatchObject({ enabled: true, ready: 'ready' });
  const liveBefore = await readGraft();
  const gate = await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, world = window.__PROCGEN_LANES__.world;
    const actor = world.actors.find(a => !a.removed && !a.disabled && (a.action.getActionName?.() ?? a.action.actionName) === 'walk');
    if (!actor) throw new Error('No walking actor for second performance.');
    const gateX = actor.x + (actor.lookRight ? 4 : -4);
    const previous = studio.getProject().procgen.physicalGraph;
    studio.dispatch({ type: 'procgen/physicalGraph', graph: { version: 1, revision: previous.revision + 1,
      instruments: [{ id: 'fitted-voice', sourceKind: 'MotionCommitted', gateX, crossingDirection: 'either',
        pitchCents: 6000, velocity01: 0.8, role: 'crossing', route: 'local' }] } });
    return { actor: actor.id, from: actor.x, gateX, tick: world.tickIndex };
  });
  await page.evaluate(() => window.__PROCGEN_LANES__.resume());
  await expect.poll(async () => (await readGraft()).counters?.applied, { timeout: 10000 }).toBeGreaterThan(liveBefore.counters.applied);
  await expect.poll(async () => (await readGraft()).counters?.ended, { timeout: 10000 }).toBeGreaterThan(liveBefore.counters.ended);
  const liveAfter = await readGraft();
  expect(liveAfter.accepted).toBeGreaterThan(liveBefore.accepted);
  expect(liveAfter.counters.faults).toBe(0);
  // A four-mode graft costs 40 units. A second overlapping actor may
  // legitimately exceed 48. Distinguish host refusal from kernel rejection.
  const appliedCommands = liveAfter.traces.filter(row => row.stage === 'render-kernel-applied' && row.voiceId);
  const ended = liveAfter.traces.filter(row => row.stage === 'render-kernel-ended' && row.voiceId);
  expect(appliedCommands.some(row => row.appliedFrame === row.targetFrame && ended.some(end => end.voiceId === row.voiceId))).toBe(true);
  const rejected = liveAfter.traces.filter(row => row.status === 'rejected');
  expect(rejected.filter(row => row.stage !== 'none' || !['workload-source-reservations', 'reserved-interval-capacity'].includes(row.reason))).toEqual([]);
  expect(rejected.length).toBe(liveAfter.counters.rejected);
  await page.getByRole('button', { name: 'Pause world', exact: true }).click();
  await changeBudget(page, 'balanced');
  await testInfo.attach('native-seed-rebuild-receipt', { body: JSON.stringify({ frozen, original: original.instrument, plan, prepared: prepared.rebuild, applied, before, offline, refusedGraft, admittedGraft, gate, liveBefore, liveAfter, persisted }), contentType: 'application/json' });
  await page.screenshot({ path: testInfo.outputPath('seed-rebuild-desktop.png') });
});

test('manual MORPH returns to its exact graph after pointer loss, key release and baseline recall', { tag: ['@boundary', '@workstation-local-audio'] }, async ({ page }, testInfo) => {
  const { dialog, before } = await prepareBodyTake(page);
  await dialog.getByRole('button', { name: 'Harvest selected file as seed', exact: true }).click();
  const panel = page.locator('.studio-resonator-morph');
  await panel.locator(':scope > summary').click();
  const button = name => panel.getByRole('button', { name, exact: true });
  await button('Load original dry / bright proof').click();
  await expect(panel).toContainText('Original four/six-mode endpoints loaded', { timeout: 30000 });
  await panel.getByLabel('Reviewed map transition policy').selectOption('paired-synthetic-held');
  await panel.getByLabel(/Corresponding excitation/).check();
  await button('Analyze correspondence candidates').click();
  await expect(panel).toContainText('Candidate assignment ready', { timeout: 30000 });
  await panel.getByLabel(/I reviewed the resolved pairs/).check();
  await button('Prepare reviewed map').click();
  await button('Prepare live reviewed body').click();
  const rail = panel.getByRole('group', { name: 'Live body position' });
  const position = rail.getByRole('slider', { name: 'Live manual MORPH' });
  const numeric = rail.getByLabel('Manual MORPH position', { exact: true });
  await expect(position).toBeEnabled({ timeout: 30000 });
  await expect(rail).toContainText('proof.dry'); await expect(rail).toContainText('proof.bright');
  await button('Set Center').click(); await expect(position).toHaveValue('0.5');
  await numeric.fill('0.375'); await numeric.press('Enter'); await expect(position).toHaveValue('0.375');
  const hold = button('Hold B'); await hold.focus();
  await page.keyboard.down('Space'); await expect(position).toHaveValue('1');
  await page.keyboard.up('Space'); await expect(position).toHaveValue('0.375');
  await hold.scrollIntoViewIfNeeded(); const box = await hold.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await expect(hold).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(position).toHaveValue('0.375'); await page.mouse.up();
  await button('Latch B').click(); await expect(hold).toBeDisabled(); await expect(position).toHaveValue('1');
  await button('Latch B').click(); await expect(position).toHaveValue('0.375');
  await button('Recall baseline').click(); await expect(position).toHaveValue('0');
  await expect(rail.getByLabel('Last submitted MORPH')).toContainText('application unverified');
  await testInfo.attach('manual-morph-rail', { body: await rail.screenshot(), contentType: 'image/png' });
  await button('Neutral dry with morph tail').click(); await expect(position).toBeDisabled();
  expect(await boundary(page)).toEqual(before);
});

test('a frozen builder contact reopens on Palimpsest Walk and follows a committed turn @boundary', async ({ page }, testInfo) => {
  const { dialog } = await prepareBodyTake(page, { builder: true });
  await dialog.getByRole('button', { name: 'Harvest selected file as seed', exact: true }).click();
  const lab = page.getByRole('region', { name: 'Sound seed laboratory' });
  await lab.getByRole('button', { name: 'Freeze selected region', exact: true }).click();
  await expect.poll(async () => (await state(page)).analysis.candidate?.assetReady).toBe(true);
  const frozen = (await state(page)).analysis.candidate;
  await lab.getByRole('button', { name: 'Close seed dock' }).press('Enter');
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.scenes());
  const browser = page.getByRole('dialog', { name: 'Playable physical scores' });
  await browser.getByRole('searchbox').fill('Palimpsest Walk');
  await browser.getByRole('option', { name: /Palimpsest Walk/ }).press('Enter');
  await browser.getByRole('button', { name: 'Prepare fresh' }).click();
  const load = browser.getByRole('button', { name: 'Load fresh · stopped replacement' });
  await expect.poll(() => page.evaluate(() => {
    const state = window.__PROCGEN_STUDIO__.getScenePreparationState();
    if (state.error) throw new Error(state.error.message);
    return state.canApply;
  }), { timeout: 60000 }).toBe(true);
  await load.click();
  const review = page.getByRole('region', { name: 'Review project replacement' });
  await review.getByRole('button', { name: /^(?:Discard changes and replace|Replace project)$/ }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.sceneOrigin?.manifest.id)).toBe('palimpsest-walk');
  if (await browser.isVisible()) await browser.getByRole('button', { name: 'Close', exact: true }).click();
  const reopen = page.locator('#procgenStudioFooter').getByRole('button', { name: 'Reopen frozen seed', exact: true });
  await revealWorkstationControl(page, reopen, { button: 'Reopen frozen seed' }); await reopen.press('Enter');
  await expect(lab.getByLabel('Seed recipe')).toBeFocused();
  expect((await state(page)).analysis.candidate.assetHash).toBe(frozen.assetHash);
  await lab.getByLabel('Seed recipe').selectOption('motion-body-graft');
  await lab.getByLabel('Committed local travel mapping').selectOption('bow-orchard-travel-0');
  await lab.getByLabel('Source frames per world pixel').fill('100');
  await lab.getByLabel('Pitch declaration').selectOption('pitched');
  await lab.getByLabel('Declared root · MIDI cents').fill('5700');
  await lab.getByLabel('Graft body component').selectOption('wood');
  await lab.getByRole('button', { name: 'Compile seed instrument' }).click();
  await readyInstrument(page, 'compiledPatchReady');
  const instrument = (await state(page)).instrument;
  expect(instrument.assetHash).toBe(frozen.assetHash);
  expect(instrument.recipe.traversalBinding).toMatchObject({ mappingId: 'bow-orchard-travel-0', orientation: 'signedX', framesPerWorldPixel: 100 });
  await changeBudget(page, 'cue');
  await lab.getByRole('button', { name: 'Audition seed controls' }).click();
  await readyInstrument(page, 'audibleAuditionReady');
  await lab.getByRole('button', { name: 'Save playable seed locally' }).click(); await readyInstrument(page, 'durable');
  await lab.getByRole('button', { name: 'Apply to selected lane', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.lanes[0].instrumentRef?.packHash)).toBe(instrument.contentHash);
  await lab.getByRole('button', { name: 'Close seed dock' }).press('Enter');
  await changeBudget(page, 'duet');
  const duet = () => page.evaluate(() => {
    const status = window.__PROCGEN_STUDIO__.getPhysicalOutputDiagnostics({ requestSourceDiagnostics: true, includeSourceTraces: true });
    if (status.instruments.failures.length) return { failures: status.instruments.failures };
    return Object.fromEntries(status.sourceRender.renderers.filter(row => row.assignedLanes).map(({ diagnostics }) => [diagnostics.engineId, {
      ready: diagnostics.readiness, faults: diagnostics.counters?.faults,
      begun: diagnostics.counters?.begun, applied: diagnostics.counters?.begun > 0, late: diagnostics.counters?.late
    }]));
  });
  await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, lanes = window.__PROCGEN_LANES__;
    studio.play(); lanes.pause(); lanes.step();
  });
  const lane = { ready: 'ready', faults: 0, applied: false };
  await expect.poll(duet, { timeout: 15000 }).toMatchObject({ 'worklet-sample': lane, 'worklet-friction': lane });
  const turn = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, lanes = window.__PROCGEN_LANES__, world = lanes.world;
    const request = studio.handlers.requestJunction('palimpsest-turn', 'short');
    const changes = [];
    const observe = batch => {
      for (const fact of batch.facts) if (fact.kind === 'MotionCommitted' && fact.laneId === 0)
        changes.push({ actor: fact.actorId, dx: fact.positionAfter.x - fact.positionBefore.x, tick: batch.tick });
    };
    world.soundEvents.onBatch.on(observe);
    try {
      lanes.resume();
      await new Promise(resolve => {
        const check = () => {
          if (changes.some(row => row.dx < 0) || world.tickIndex >= 320) return resolve();
          requestAnimationFrame(check);
        };
        check();
      });
    } finally { lanes.pause(); world.soundEvents.onBatch.off(observe); }
    return { requested: request.status, actual: world.queryJunction('palimpsest-turn').actual?.configurationId,
      outbound: changes.find(row => row.dx > 0), reversed: changes.find(row => row.dx < 0),
      reference: studio.getProject().procgen.lanes[0].instrumentRef.assetHashes };
  });
  expect(turn).toMatchObject({ requested: 'queued', actual: 'short' });
  expect(turn.reference).toContain(frozen.assetHash);
  expect(turn.reversed.actor).toBe(turn.outbound.actor);
  expect(turn.reversed.tick).toBeGreaterThan(turn.outbound.tick);
  const applied = { ...lane, applied: true };
  await expect.poll(duet, { timeout: 10000 }).toMatchObject({ 'worklet-sample': applied, 'worklet-friction': applied });
  await testInfo.attach('builder-travel.json', { body: JSON.stringify({ turn, renderers: await duet(), assetHash: frozen.assetHash, binding: instrument.recipe.traversalBinding }), contentType: 'application/json' });
});
