import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { installWebMidiStub } from './helpers/webmidiStub.js';
import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';
import { inspectLane } from './helpers/workstationDock.js';

test.use({ permissions: [] });
test.setTimeout(180000);
test.beforeAll(async () => {
  test.setTimeout(150000);
  await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
});
const ready = async (page, sampleRate = null) => {
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=42&lanes=1');
  const startup = await pauseWorkstationWhenReady(page, { timeout: 90000, retryLoading: true });
  if (startup.retried) await test.info().attach('startup-recovery.json', { body: JSON.stringify(startup), contentType: 'application/json' });
  await page.evaluate(() => { window.__variationWorld = window.__PROCGEN_LANES__.world; });
  if (sampleRate) await page.evaluate(rate => window.__PROCGEN_STUDIO__.handlers.configureAudioRuntime({ preferredSampleRate: rate }), sampleRate);
  await page.locator('#procgenListen').click();
  if (sampleRate) await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.audioRuntimeState().observation.actualSampleRate)).toBe(sampleRate);
  await page.evaluate(async () => { const studio = window.__PROCGEN_STUDIO__; await studio.handlers.selectNativeSound(studio.getProject().procgen.lanes[0].id, 'forge.glass-rivet'); });
};
const snapshot = page => page.evaluate(async () => {
  const root = new URL('./', location.href), { captureProcgenCheckpoint } = await import(new URL('js/app/procgen/workstation/ProcgenCheckpoint.js', root));
  const { hashProcgenPhysicsCheckpoint } = await import(new URL('js/app/procgen/workstation/ProcgenCheckpointProvenance.js', root));
  return { project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), physics: await hashProcgenPhysicsCheckpoint(captureProcgenCheckpoint(window.__PROCGEN_LANES__.world)),
    sameWorld: window.__variationWorld === window.__PROCGEN_LANES__.world, tick: window.__PROCGEN_LANES__.world.tickIndex };
});

test('four authored slots retain an exact pin through a second batch and reopen its canonical Keep offline without autoplay or world edits', { tag: ['@boundary', '@workstation-typed-controls'] }, async ({ page }, testInfo) => {
  await ready(page); const before = await snapshot(page), dock = await inspectLane(page, 'Variations'), tray = dock.getByRole('region', { name: 'Authored sound variations' });
  await tray.getByRole('button', { name: 'Prepare parent', exact: true }).click(); await expect(tray.getByRole('slider', { name: 'Glass size', exact: true })).toBeVisible({ timeout: 30000 });
  await tray.getByRole('slider', { name: 'Glass size', exact: true }).focus(); await page.keyboard.press('ArrowUp');
  await expect(tray.getByLabel('Glass size numeric value', { exact: true })).toHaveValue('0.01');
  await tray.getByRole('button', { name: 'Edit Glass size value', exact: true }).click();
  await tray.getByLabel('Glass size numeric value', { exact: true }).fill('0.35'); await tray.getByLabel('Glass size numeric value', { exact: true }).press('Enter');
  await tray.locator('summary').click(); await tray.getByLabel('Lock parameter modulatorRatio', { exact: true }).check(); await tray.getByLabel('Variation seed', { exact: true }).fill('42');
  await tray.getByRole('button', { name: 'Generate four', exact: true }).click(); await expect(tray.locator('.studio-variation-row')).toHaveCount(4);
  await expect(tray.getByLabel('Variation status', { exact: true })).toContainText('4 compiled', { timeout: 45000 });
  const first = tray.locator('.studio-variation-row').first(); await first.locator('button').first().click(); await first.getByRole('button', { name: /^Pin / }).click();
  const pinned = await page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().session.pins[0]);
  expect(pinned.provenance.locks.parameters).toContain('modulatorRatio'); expect(pinned.provenance.changes.some(change => change.parameter === 'modulatorRatio')).toBe(false);
  await first.getByRole('button', { name: /^Compare / }).click(); await expect(tray.getByLabel('Variation status', { exact: true })).toContainText('immutable captured physical take');
  await first.getByRole('button', { name: /^Keep / }).click(); await expect(first.locator('output')).toContainText('kept', { timeout: 30000 });
  await expect(first.getByRole('button', { name: /^Apply / })).toBeDisabled();
  await tray.getByLabel('Variation seed', { exact: true }).fill('43'); await tray.getByRole('button', { name: 'Generate four', exact: true }).click();
  await expect(tray.locator('.studio-variation-row')).toHaveCount(5); await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().session.generating)).toBe(false);
  const currentFirst = tray.locator('.studio-variation-row').first().locator('button').first(); await currentFirst.focus(); await page.keyboard.press('ArrowDown');
  await expect(tray.locator('.studio-variation-row').nth(1).locator('button').first()).toBeFocused();
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().session.comparison)).toBeNull(); expect(await snapshot(page)).toEqual(before);
  const pinRow = tray.locator(`[data-candidate-id="${pinned.candidateId}"]`); await pinRow.locator('button').first().click();
  const editor = tray.getByRole('group', { name: 'Create a separate candidate revision' });
  await editor.getByLabel('Candidate revision name', { exact: true }).fill('Glass Rivet · kept user revision');
  await editor.getByRole('button', { name: 'Edit HARDNESS revision default value', exact: true }).click();
  await editor.getByLabel('HARDNESS revision default numeric value', { exact: true }).fill('0.65'); await editor.getByLabel('HARDNESS revision default numeric value', { exact: true }).press('Enter');
  await editor.getByRole('button', { name: 'Create revision', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().session.rows[0].reference?.revision)).toBe(2);
  const revised = await page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().session.rows[0]);
  expect(revised.name).toBe('Glass Rivet · kept user revision'); expect(revised.kept).toBe(false); expect(revised.admitted).toBe(false);
  expect(revised.fork.parentReference.definitionHash).toBe(pinned.reference.definitionHash);
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().session.pins[0].reference)).toEqual(pinned.reference);
  const revisedRow = tray.locator(`[data-candidate-id="${revised.candidateId}"]`); await revisedRow.getByRole('button', { name: /^Keep / }).click();
  await expect(revisedRow.locator('output')).toContainText('kept', { timeout: 30000 }); await expect(revisedRow.getByRole('button', { name: /^Apply / })).toBeDisabled();
  expect(await snapshot(page)).toEqual(before);
  await page.screenshot({ path: testInfo.outputPath('variations-pinned-1080p.png') });
  await page.evaluate(async () => { const studio = window.__PROCGEN_STUDIO__; await studio.handlers.selectNativeSound(studio.getProject().procgen.lanes[0].id, 'forge.copper-tine'); });
  await expect(tray.locator('.studio-variations-parent')).toContainText('PARENT CHANGED');
  const old = tray.locator(`[data-candidate-id="${pinned.candidateId}"]`);
  await expect(old).toHaveCount(1); await expect(old.getByRole('button', { name: /^Compare / })).toBeDisabled();
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().session.pins[0].reference)).toEqual(pinned.reference);
  await page.evaluate(async () => { const root = new URL('./', location.href); window.__variationReopen = {
    registry: await import(new URL('js/app/midi-ui/SoundContentRegistry.js', root)), budget: await import(new URL('js/app/resources/ResourceBudget.js', root)),
    catalog: await import(new URL('js/app/midi-ui/NativeInstrumentSchema.js', root)) }; });
  await page.context().setOffline(true);
  const reopened = await page.evaluate(async references => {
    const modules = window.__variationReopen, budget = modules.budget.createResourceBudget(), catalog = await modules.catalog.getNativeInstrumentCatalog();
    const registry = modules.registry.createSoundContentRegistry({ indexedDB: window.indexedDB, keyRange: window.IDBKeyRange, resourceBudget: budget }); let loan;
    const read = async reference => { loan = await registry.loadPack(reference.packHash, { engineDescriptors: catalog.descriptors });
      try { const patch = loan.prepared.patches[0], artifact = loan.prepared.pack.compilation.artifacts[0];
        return { hash: loan.prepared.contentHash, definitionHash: patch.definitionHash, name: patch.archivedDefinition.name,
          provenance: artifact.neighborhood || artifact.fork.neighborhood, fork: artifact.fork || null, hardness: patch.archivedDefinition.macros.find(macro => macro.id === 'hardness').default01 }; }
      finally { loan.release(); loan = null; } };
    try { return { original: await read(references.original), edited: await read(references.edited) }; }
    finally { loan?.release(); registry.close(); }
  }, { original: pinned.reference, edited: revised.reference });
  expect(reopened.original).toMatchObject({ hash: pinned.reference.packHash, definitionHash: pinned.reference.definitionHash, provenance: pinned.provenance, fork: null });
  expect(reopened.edited).toMatchObject({ hash: revised.reference.packHash, definitionHash: revised.reference.definitionHash, name: revised.name,
    provenance: pinned.provenance, fork: revised.fork, hardness: 0.65 });
  await testInfo.attach('kept-neighborhood-receipt', { body: JSON.stringify({ pinned, revised, reopened }), contentType: 'application/json' });
  await page.context().setOffline(false);
});

async function prepareComparisonTake(page) {
  await page.evaluate(() => { const studio = window.__PROCGEN_STUDIO__; studio.dispatch({ type: 'procgen/physicalGraph', graph: { version: 1,
    revision: studio.getProject().procgen.physicalGraph.revision + 1, instruments: [{ id: 'variation-crossing', sourceKind: 'MotionCommitted', gateX: 40,
      crossingDirection: 'positive', pitchCents: 6012.34567, velocity01: 0.8, role: 'crossing', route: 'local' }] } }); });
  await inspectLane(page, 'Physical'); await page.getByRole('button', { name: 'Record causal take', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.causalTakeState().recording)).toBe(true);
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.play(); window.__PROCGEN_LANES__.pause(); window.__PROCGEN_LANES__.step(96); window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  await page.getByRole('button', { name: 'Stop causal take', exact: true }).click();
  await expect.poll(() => page.evaluate(() => { const state = window.__PROCGEN_STUDIO__.handlers.causalTakeState(); return !!state.last?.takeId && !state.stopping; })).toBe(true);
  const dock = await inspectLane(page, 'Variations'), tray = dock.getByRole('region', { name: 'Authored sound variations' });
  await tray.getByRole('button', { name: 'PRELISTEN route…', exact: true }).click(); await page.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click();
  return tray;
}

test('real captured physical phrase renders matched A/B through PRELISTEN and applies one kept revision with sound-only Undo', { tag: ['@boundary', '@workstation-local-audio'] }, async ({ page }, testInfo) => {
  await ready(page);
  const tray = await prepareComparisonTake(page);
  const before = await snapshot(page);
  await tray.getByRole('button', { name: 'Generate four', exact: true }).click(); await expect(tray.getByLabel('Variation status', { exact: true })).toContainText('4 compiled', { timeout: 45000 });
  const row = tray.locator('.studio-variation-row').first(); await row.getByRole('button', { name: /^Keep / }).click(); await expect(row.locator('output')).toContainText('kept', { timeout: 30000 });
  await row.getByRole('button', { name: /^Compare / }).click(); await expect(row.locator('output')).toContainText('reference qualified', { timeout: 60000 });
  let comparison = await page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().comparison);
  await testInfo.attach('physical-variation-comparison-receipt', { body: JSON.stringify(comparison), contentType: 'application/json' });
  expect(comparison.pcmHashes).toHaveLength(2); expect(comparison.pcmHashes[0]).not.toBe(comparison.pcmHashes[1]);
  expect(comparison.levels.levels.every(level => level > 0 && level <= 1)).toBe(true);
  expect(comparison.levels.sourceRms[0] * comparison.levels.levels[0]).toBeCloseTo(comparison.levels.sourceRms[1] * comparison.levels.levels[1], 12);
  await tray.getByRole('button', { name: 'A · Parent', exact: true }).click(); await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().comparison.selectedSide)).toBe('parent');
  await tray.getByRole('button', { name: 'B · Candidate', exact: true }).click(); await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().comparison.selectedSide)).toBe('candidate');
  await page.evaluate(() => { const buttons = [...document.querySelectorAll('.studio-variations > .studio-sound-actions button')]; buttons.find(button => button.textContent === 'A · Parent').click(); buttons.find(button => button.textContent === 'B · Candidate').click(); });
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().comparison.selectedSide)).toBe('candidate');
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().playing), { timeout: 10000 }).toBeNull();
  const originalComparison = comparison;
  await row.getByRole('button', { name: /^Pin / }).click(); await row.locator('button').first().click(); await tray.locator('summary').click();
  const editor = tray.getByRole('group', { name: 'Create a separate candidate revision' });
  await editor.getByLabel('Candidate revision name', { exact: true }).fill('Compared glass · revised hardness');
  await editor.getByRole('button', { name: 'Edit HARDNESS revision default value', exact: true }).click();
  await editor.getByLabel('HARDNESS revision default numeric value', { exact: true }).fill('0.7'); await editor.getByLabel('HARDNESS revision default numeric value', { exact: true }).press('Enter');
  await editor.getByRole('button', { name: 'Create revision', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().session.rows[0].reference?.revision)).toBe(2);
  const revised = await page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().session.rows[0]);
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().comparison)).toMatchObject(originalComparison);
  await expect(row.getByRole('button', { name: /^Apply / })).toBeDisabled();
  await row.getByRole('button', { name: /^Keep / }).click(); await expect(row.locator('output')).toContainText('kept', { timeout: 30000 });
  await row.getByRole('button', { name: /^Compare / }).click(); await expect(row.locator('output')).toContainText('reference qualified', { timeout: 60000 });
  comparison = await page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().comparison);
  expect(comparison.candidateHash).toBe(revised.reference.definitionHash); expect(comparison.takeId).toBe(originalComparison.takeId);
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().session.pins[0].reference.definitionHash)).toBe(originalComparison.candidateHash);
  await testInfo.attach('revised-physical-comparison-receipt', { body: JSON.stringify({ originalComparison, comparison, revised }), contentType: 'application/json' });
  expect(await snapshot(page)).toEqual(before); await page.screenshot({ path: testInfo.outputPath('variations-physical-comparison-1080p.png') });
  await row.getByRole('button', { name: /^Apply / }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.lanes[0].instrumentRef.definitionHash)).toBe(comparison.candidateHash);
  const applied = await snapshot(page); expect(applied.physics).toBe(before.physics); expect(applied.sameWorld).toBe(true); expect(applied.tick).toBe(before.tick);
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.undo()); await expect.poll(() => snapshot(page)).toEqual(before);
});

test('a standalone Circuit snare opens its own three-source variation parent without applying the whole kit', { tag: ['@boundary', '@workstation-local-audio'] }, async ({ page }, testInfo) => {
  await ready(page, 48000);
  const before = await snapshot(page);
  await inspectLane(page, 'Lane');
  await page.getByRole('button', { name: 'Sound library…', exact: true }).click();
  const library = page.getByRole('dialog', { name: 'Sound library', exact: true });
  const choice = library.getByLabel('Circuit Workshop kit or standalone voice');
  await expect(choice.locator('option')).toHaveCount(17);
  await expect(choice).toHaveValue('');
  await choice.selectOption('snare');
  await library.getByRole('button', { name: 'Prepare Circuit Workshop · component edition', exact: true }).click();
  const status = library.getByLabel('Sound library status');
  await expect(status).toContainText('one fixed-pitch voice', { timeout: 60000 });
  await library.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click();
  await expect(library.getByLabel('Prelisten route')).toContainText('ready');
  await library.getByRole('button', { name: 'Audition controls', exact: true }).click();
  await expect(status).toContainText('Control audition completed', { timeout: 30000 });
  await library.getByRole('button', { name: 'Install auditioned pack', exact: true }).click();
  await expect(status).toContainText('Pack installed');
  expect(await snapshot(page)).toEqual(before);
  await library.getByRole('button', { name: 'Apply to selected lane', exact: true }).click();
  await expect(status).toContainText('Instrument applied');
  const applied = await page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.lanes[0].instrumentRef);
  expect(applied.drumKit).toBeUndefined();
  expect(applied.definition.sampleMap.zones).toHaveLength(1);
  expect(applied.definition.sampleMap.zones[0].articulationId).toBe('snare');
  expect(applied.definition.sampleMap.zones[0].layers).toHaveLength(2);
  await page.keyboard.press('Escape'); await expect(library).toBeHidden();
  const dock = await inspectLane(page, 'Variations'), tray = dock.getByRole('region', { name: 'Authored sound variations' });
  await tray.getByRole('button', { name: 'Prepare parent', exact: true }).click();
  await expect(tray.getByRole('slider', { name: 'Circuit snap', exact: true })).toBeVisible({ timeout: 30000 });
  await tray.getByRole('button', { name: 'Generate four', exact: true }).click();
  await expect(tray.getByLabel('Variation status', { exact: true })).toContainText('4 compiled', { timeout: 45000 });
  const state = await page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState().session);
  expect(state.parent.definitionHash).toBe(applied.definitionHash);
  expect(state.rows.every(row => row.state === 'compiled')).toBe(true);
  for (const row of state.rows) {
    expect(row.provenance.neighborhoodVersion).toBe(3);
    expect(row.provenance.changes.some(change => change.parameter === 'sampleLayer1Gain01')).toBe(true);
    expect(row.provenance.changes.some(change => change.parameter === 'sampleLayer2Gain01')).toBe(false);
  }
  expect((await snapshot(page)).physics).toBe(before.physics);
  await testInfo.attach('circuit-voice-neighborhood', { contentType: 'application/json', body: JSON.stringify({ applied, state }) });
});

test('twenty candidate auditions share one captured phrase and never write to the live world or MIDI', { tag: ['@boundary', '@workstation-local-audio'] }, async ({ page }, testInfo) => {
  test.setTimeout(300000);
  await installWebMidiStub(page, { trackOutput: true });
  await ready(page, 48000);
  const tray = await prepareComparisonTake(page), before = await snapshot(page);
  const midi = () => page.evaluate(() => window.__WEBMIDI_STUB__.metrics());
  const initialOutput = await midi(), results = [];
  await tray.locator('summary').click();
  const seed = tray.getByLabel('Variation seed', { exact: true });
  const state = () => page.evaluate(() => window.__PROCGEN_STUDIO__.getVariationState());
  const stop = tray.getByRole('button', { name: 'Stop comparison', exact: true });
  for (let batch = 0; batch < 5; batch++) {
    await seed.fill(String(41 + batch));
    const previous = (await state()).session.generation;
    await tray.getByRole('button', { name: 'Generate four', exact: true }).click();
    await expect.poll(async () => {
      const session = (await state()).session;
      return session.generation > previous && !session.generating && session.rows.filter(row => row.state === 'compiled').length;
    }, { timeout: 45000 }).toBe(4);
    const choices = tray.locator('.studio-variation-row');
    if (batch === 0) {
      await choices.first().getByRole('button', { name: /^Compare / }).click();
      await stop.click();
      await expect.poll(async () => {
        const current = await state();
        return !current.comparison && !current.session.comparing && !current.session.retiring && current.session.rows.every(row => !row.busy);
      }).toBe(true);
    }
    for (let slot = 0; slot < 4; slot++) {
      const hash = (await state()).session.rows[slot].reference.definitionHash;
      await choices.nth(slot).getByRole('button', { name: /^Compare / }).click();
      await expect.poll(async () => {
        const current = await state();
        return !current.session.comparing && current.comparison?.candidateHash;
      }, { timeout: 30000 }).toBe(hash);
      const { comparison, unresolvedRetirement } = await state();
      expect(unresolvedRetirement).toBe(0);
      expect(comparison.levels.sourceRms[0] * comparison.levels.levels[0]).toBeCloseTo(comparison.levels.sourceRms[1] * comparison.levels.levels[1], 12);
      results.push(comparison);
    }
    expect(await snapshot(page)).toEqual(before);
    expect(await midi()).toEqual(initialOutput);
  }
  await stop.click();
  await expect.poll(async () => (await state()).comparison).toBeNull();
  expect(new Set(results.map(row => row.candidateHash)).size).toBe(20);
  expect(new Set(results.map(row => row.sourceCanonicalHash)).size).toBe(1);
  expect(new Set(results.map(row => row.takeId + '/' + row.takeRevision)).size).toBe(1);
  expect(await snapshot(page)).toEqual(before); expect(await midi()).toEqual(initialOutput);
  await testInfo.attach('twenty-auditions', { body: JSON.stringify({ results, midi: initialOutput, physics: before.physics }), contentType: 'application/json' });
});

test('authored lane morph previews roll back without history and commit one sound-only edit', { tag: ['@boundary', '@workstation-local-audio'] }, async ({ page }) => {
  await installWebMidiStub(page, { trackOutput: true });
  await ready(page, 48000);
  await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__;
    await studio.handlers.connect(); studio.handlers.input('pw-input-1');
  });
  const before = await snapshot(page);
  const dock = await inspectLane(page, 'Lane'), morph = dock.locator('.studio-patch-morph');
  await morph.locator('summary').click();
  const action = name => morph.getByRole('button', { name, exact: true });
  const state = () => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.soundSelectionState());
  const status = morph.getByLabel('Sound morph status');
  for (const id of ['wood-glass', 'bubble-acid', 'breath-choir']) {
    await morph.getByLabel('Authored sound morph').selectOption(id);
    await action('Midpoint').click();
    await action('Latch preview').click();
    await expect(status).toContainText('Preview ·', { timeout: 30000 });
    expect((await state()).preview).toBe(true);
    const position = morph.getByRole('slider', { name: 'Sound morph position' });
    const ownership = morph.getByLabel('Morph endpoint ownership');
    await expect(ownership).toContainText('New onsets use B at 0.50');
    await position.press('ArrowRight');
    await expect(ownership).toContainText('New onsets use B at 0.51');
    await expect(action('Latch preview')).toHaveAttribute('aria-pressed', 'true');
    await expect(morph.getByRole('group', { name: 'Morph macro contributions' }).locator('span')).toHaveCount(4);
    await position.press('Home'); await position.press('End'); await position.press('Home');
    await expect(ownership).toContainText('New onsets use A at 0.00', { timeout: 30000 });
    await expect(action('Commit morph')).toBeEnabled();
    expect(await snapshot(page)).toEqual(before);
    await action('Recall lane sound').click();
    await expect.poll(async () => (await state()).pendingOwners).toBe(0);
    expect(await snapshot(page)).toEqual(before);
  }
  await action('Midpoint').click(); await action('Learn morph CC').click();
  const pickup = morph.getByLabel('Morph controller pickup');
  await page.evaluate(() => {
    const input = window.__WEBMIDI_STUB__;
    for (const data of [[0xb0, 74, 3], [0xb0, 74, 31], [0xb1, 74, 127], [0xb0, 73, 127]]) input.sendInput(data);
  });
  await expect(pickup).toContainText('move through 0.50');
  expect((await state()).preview).toBe(false);
  await page.evaluate(() => {
    for (let i = 64; i <= 127; i++) window.__WEBMIDI_STUB__.sendInput([0xb0, 74, i]);
  });
  await expect(status).toContainText('Preview · 1.00', { timeout: 30000 });
  await expect(action('Latch preview')).toHaveAttribute('aria-pressed', 'false');
  await expect(action('Commit morph')).toBeEnabled();
  expect(await snapshot(page)).toEqual(before);
  await page.evaluate(() => window.__WEBMIDI_STUB__.disconnectInput());
  await expect(action('Learn morph CC')).toBeVisible();
  await expect.poll(async () => (await state()).pendingOwners).toBe(0);
  expect(await snapshot(page)).toEqual(before);
  await action('Hold preview').focus(); await page.keyboard.down('Space'); await page.keyboard.up('Space');
  await expect.poll(async () => (await state()).pendingOwners).toBe(0);
  expect(await snapshot(page)).toEqual(before);
  await morph.getByLabel('Numeric sound morph position').fill('0.65');
  await morph.getByLabel('Numeric sound morph position').press('Enter');
  await action('Latch preview').click(); await expect(action('Commit morph')).toBeEnabled({ timeout: 30000 });
  await morph.getByRole('slider', { name: 'Sound morph position' }).press('ArrowRight');
  await expect(status).toContainText('Preview · 0.66');
  await action('Commit morph').click();
  const lane = await page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.lanes[0]);
  expect(lane.patchMorph).toMatchObject({ id: 'breath-choir', position: 0.66 });
  expect(lane.instrumentControls.macros).toEqual(lane.patchMorph.macros);
  expect((await snapshot(page)).physics).toBe(before.physics);
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.undo());
  await expect.poll(() => snapshot(page)).toEqual(before);
});

test('a complete Circuit kit fork reopens from installed material with the original choke relationships @boundary', async ({ page }) => {
  await ready(page, 48000);
  const open = async () => {
    await inspectLane(page, 'Lane');
    await page.getByRole('button', { name: 'Sound library…', exact: true }).click();
  };
  await open();
  const library = page.getByRole('dialog', { name: 'Sound library', exact: true });
  const status = library.getByLabel('Sound library status');
  const action = name => library.getByRole('button', { name, exact: true });
  await library.locator('summary').filter({ hasText: 'Fork a complete Circuit kit' }).click();
  await library.getByLabel('Kit fork name').fill('Tin stairs');
  await library.getByLabel('SNAP default').fill('0.32');
  await action('Prepare complete kit fork').click();
  await expect(status).toContainText('Tin stairs: 16 original', { timeout: 60000 });
  const audition = async () => {
    await action('Rehearsal on live output').click();
    await expect(library.getByLabel('Prelisten route')).toContainText('ready');
    await action('Audition controls').click();
    await expect(status).toContainText('Control audition completed', { timeout: 30000 });
  };
  await audition();
  await action('Install auditioned pack').click(); await expect(status).toContainText('Pack installed');
  const apply = async () => {
    await action('Apply to selected lane').click();
    await expect(status).toContainText('Instrument applied', { timeout: 30000 });
    return page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.lanes[0].instrumentRef);
  };
  const first = await apply();
  expect(first.drumKit.definition.name).toBe('Tin stairs');
  expect(first.drumKit.definition.voices).toHaveLength(16);
  expect(first.definition.macros.find(m => m.id === 'snap').default01).toBe(0.32);
  await page.keyboard.press('Escape');
  await ready(page, 48000); await open();
  await action('Browse installed packs').click();
  await library.getByRole('button', { name: /^Tin stairs · component strikes/ }).click();
  await expect(status).toContainText('Installed definitions staged');
  await audition();
  const reopened = await apply();
  expect(reopened.drumKit).toEqual(first.drumKit);
  expect(reopened.packHash).toBe(first.packHash);
  expect(reopened.drumKit.definition.chokeGroups[0].members.sort()).toEqual(['closed-hat','open-hat','pedal-hat']);
});
