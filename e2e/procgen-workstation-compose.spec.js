import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';
import { inspectLane } from './helpers/workstationDock.js';

test.use({ permissions: [], video: 'off', trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true }, viewport: { width: 1920, height: 1080 } });
test.setTimeout(240000);
test.beforeAll(async () => { await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) }); });
const compose = page => page.getByRole('region', { name: 'Physical musical composition', exact: true });
async function loadTwoWalls(page) {
  await page.addInitScript(() => { window.composeMidiRequests = 0; window.navigator.requestMIDIAccess = async () => { window.composeMidiRequests++; throw new Error('Composition must not request MIDI.'); }; });
  await page.goto('/dist/browser/procgen.html?e2e=1&recipe=1&seed=42&lanes=2');
  await pauseWorkstationWhenReady(page, { retryLoading: true });
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
  await inspectLane(page, 'Compose');
  await compose(page).getByRole('button', { name: 'Prepare two-wall starter for review', exact: true }).click();
  const scenes = page.getByRole('dialog', { name: 'Playable physical scores', exact: true }), load = scenes.getByRole('button', { name: 'Load fresh · stopped replacement', exact: true });
  await expect(scenes.getByRole('region', { name: 'Selected physical score' })).toContainText('Two Walls'); await expect(load).toBeEnabled({ timeout: 90000 }); await load.click();
  const review = page.getByRole('region', { name: 'Review project replacement', exact: true });
  await expect.poll(async () => await review.isVisible() || await page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.sceneOrigin?.manifest.id === 'physical-composition.two-walls')).toBe(true);
  if (await review.isVisible()) await review.getByRole('button', { name: /^(?:Discard changes and replace|Replace project)$/ }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.sceneOrigin?.manifest.id), { timeout: 90000 }).toBe('physical-composition.two-walls');
  await scenes.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, runtime = window.__PROCGEN_LANES__; studio.transport.play();
    for (let tick = 0; tick < 32; tick++) runtime.world.step(0);
    studio.transport.pause(); runtime.pause(); window.composeSource = { actors: [...runtime.world.actors], world: runtime.world, project: studio.getProject(), tick: runtime.world.tickIndex, history: studio.handlers.historyState() };
  });
}
test('desktop Compose searches an authored finite crew, keeps selection private and queues one reversible command transaction', { tag: ['@boundary', '@workstation-physical-music'] }, async ({ page }, info) => {
  await loadTwoWalls(page);
  await inspectLane(page, 'Compose'); await compose(page).getByRole('button', { name: 'Use120/160 goal · three wall samples', exact: true }).click();
  const draft = compose(page).getByRole('textbox', { name: 'Complete physical music goal JSON', exact: true }); const originalDraft = await draft.inputValue();
  await compose(page).getByRole('button', { name: 'Sample musical sensitivity', exact: true }).click();
  await expect(compose(page)).toContainText('Ratio 3/4 · selected point failed · 1 met · 2 failed · 0 unknown · 0 untested', { timeout: 120000 });
  await expect(compose(page).getByRole('button', { name: 'Apply verified candidate · one undo step' })).toBeDisabled();
  await draft.fill(originalDraft + ' ');
  await expect(compose(page)).toContainText('Results describe the previous draft');
  await draft.fill(originalDraft);
  await compose(page).getByRole('button', { name: 'Search physical candidates', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.physicalMusicStudyState()?.study?.status), { timeout: 120000 }).toBe('qualified');
  const evidence = await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, state = studio.handlers.physicalMusicStudyState(), chosen = state.study.rows.find(row => row.id === state.study.selected.candidateId);
    return { selected: state.selectedId, candidateIds: state.study.rows.map(row => row.id), periods: chosen.metrics.periods.map(period => period.meanTicks), work: state.study.work, verified: chosen.verification,
      unchanged: window.composeSource.world === window.__PROCGEN_LANES__.world && window.composeSource.project === studio.getProject() && window.composeSource.tick === window.__PROCGEN_LANES__.world.tickIndex,
      history: studio.handlers.historyState(), originalHistory: window.composeSource.history, midiRequests: window.composeMidiRequests };
  });
  expect(evidence.periods).toEqual([120, 160]); expect(evidence.verified.matched).toBe(true); expect(evidence.unchanged).toBe(true); expect(evidence.history).toEqual(evidence.originalHistory); expect(evidence.midiRequests).toBe(0);
  await expect(compose(page).getByText(/Verified match · 1 edit/)).toBeVisible();
  await expect(compose(page).getByText(/requested 120 ticks · observed 120.00 ticks/)).toBeVisible();
  const picker = compose(page).getByRole('combobox', { name: 'Candidate ghost · selection does not edit the world', exact: true }), apply = compose(page).getByRole('button', { name: 'Apply verified candidate · one undo step', exact: true });
  await picker.focus(); await picker.selectOption(evidence.candidateIds.find(id => id !== evidence.selected)); await expect(apply).toBeDisabled(); await expect(picker).toBeFocused();
  expect(await page.evaluate(() => window.composeSource.world === window.__PROCGEN_LANES__.world)).toBe(true);
  await picker.selectOption(evidence.selected); await expect(apply).toBeEnabled();
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  await draft.focus(); await expect(draft).toBeFocused(); expect(await draft.inputValue()).toBe(originalDraft);
  await picker.focus(); await picker.press('Home'); await expect(picker).toBeFocused(); await expect(apply).toBeDisabled();
  await picker.press('ArrowDown'); await expect(picker).toHaveValue(evidence.selected); await expect(apply).toBeEnabled();
  await expect(picker).toBeFocused();
  await page.evaluate(() => { document.documentElement.style.zoom = ''; });
  await apply.click(); await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.physicalMusicStudyState()?.applied), { timeout: 90000 }).toBe(true);
  const applied = await page.evaluate(() => ({ history: window.__PROCGEN_STUDIO__.handlers.historyState(), paused: !window.__PROCGEN_STUDIO__.transport.getState().playing, preserved: window.composeSource.world === window.__PROCGEN_LANES__.world && window.composeSource.actors.every((actor, index) => actor === window.__PROCGEN_LANES__.world.actors[index]), queued: window.__PROCGEN_LANES__.world.interventionState.pending.length, tick: window.__PROCGEN_LANES__.world.tickIndex }));
  expect(applied.preserved && applied.paused).toBe(true); expect(applied.queued).toBeGreaterThan(0); expect(applied.tick).toBe(await page.evaluate(() => window.composeSource.tick)); expect(applied.history.undo).toBe(evidence.history.undo + 1);
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.undo());
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex), { timeout: 90000 }).toBe(await page.evaluate(() => window.composeSource.tick));
  await expect(apply).toBeDisabled(); expect(await draft.inputValue()).toBe(originalDraft);
  await info.attach('actual-physical-composition', { body: JSON.stringify({ evidence, applied }), contentType: 'application/json' });
});

test('Compare keeps forecasts, captured frames and private audio tied to a single reviewed branch', { tag: ['@boundary', '@workstation-physical-music'] }, async ({ page }, info) => {
  await loadTwoWalls(page);
  await inspectLane(page, 'Compare');
  const view = page.getByRole('region', { name: 'Compare actual physical futures' });
  const button = name => view.getByRole('button', { name, exact: true });
  const apply = button('Apply reviewed B commands · one Undo step'), evaluate = button('Evaluate original A and proposed B');
  const cursor = view.getByLabel('Read-only comparison cursor in physical ticks'), forecast = view.locator('.studio-branch-forecast');
  const unchanged = () => page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, world = window.__PROCGEN_LANES__.world, source = window.composeSource;
    return world === source.world && source.project === studio.getProject() && source.tick === world.tickIndex && !world.interventionState.pending.length &&
      source.actors.every((actor, index) => actor === world.actors[index]) && studio.handlers.historyState().undo === source.history.undo && !window.composeMidiRequests;
  });
  await evaluate.focus(); await evaluate.press('Enter');
  await expect.poll(() => page.evaluate(() => {
    const state = window.__PROCGEN_STUDIO__.handlers.physicalMusicStudyState();
    return state?.busy ? null : state?.error || (state?.study ? { status: state.study.status, reasons: state.study.rows.map(row => row.reason || null) } : null);
  }), { timeout: 90000 }).toBeTruthy();
  const diagnostic = () => page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, state = studio.handlers.physicalMusicStudyState();
    return { branches: state?.comparison?.branches.map(row => ({ id: row.id, reason: row.reason, failures: row.projectionFailures })), memory: studio.getResourceDiagnostics(), owners: studio.inspectResourceOwners()?.owners.slice(0, 14).map(row => [row.owner, Math.ceil(row.accountedBytes / 1048576)]) };
  });
  const budget = await diagnostic();
  await info.attach('branch-admission', { body: JSON.stringify(budget), contentType: 'application/json' });
  expect(await view.getByRole('status').textContent(), JSON.stringify(budget.branches)).toContain('compared-fresh');
  await expect(view).toContainText('voice0: A 120, B 122, Δ 2');
  await expect(view).toContainText('voice1: A 160, B 160, Δ 0');
  await expect(forecast).toHaveAttribute('data-confidence', 'estimated'); await expect(forecast).toContainText('0–480 ticks');
  await expect(forecast).toHaveAttribute('title', /Conversion to live transport time is unavailable/);
  expect(await forecast.locator('i').count()).toBeGreaterThan(2);
  await cursor.focus(); await cursor.press('End'); await expect(view).toContainText('actual A 480 · actual B 480');
  await view.getByLabel('Captured frame presentation').selectOption('side');
  await view.getByLabel('Comparison time alignment').selectOption('phrase-aligned');
  await cursor.press('Home'); await expect(view).toContainText('source times and audition remain fixed-origin');
  await view.getByLabel('Captured frame presentation').selectOption('overlay');
  await expect(view.getByRole('img', { name: /original A and proposed B collision/ })).toBeVisible();
  const branch = view.getByLabel('Private reference audition branch'), prepare = button('Prepare chosen A/B reference · silent');
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.openPrelistenMonitor());
  const monitor = page.getByRole('region', { name: 'PRELISTEN monitor', exact: true });
  await monitor.getByRole('button', { name: 'Enable prelisten audio', exact: true }).click();
  await monitor.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click();
  await expect(monitor.getByLabel('Prelisten route')).toContainText('ready');
  await branch.selectOption('A'); await expect(apply).toBeDisabled();
  await prepare.click();
  const audio = () => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.physicalMusicAuditionState());
  const run = button('Run prepared reference audition');
  await expect.poll(async () => (await audio())?.busy === false || !!(await view.getByRole('status').textContent())?.includes('bytes'), { timeout: 30000 }).toBe(true);
  await expect(run, JSON.stringify([budget.owners, await view.getByRole('status').textContent()])).toBeEnabled();
  const original = await audio();
  expect(original.candidateId).toMatch(/:reference$/); expect(original.manifest.peak).toBeGreaterThan(0);
  expect(original.manifest.begins).toBeGreaterThan(1);
  await run.click(); await expect.poll(async () => (await audio())?.phase).toBe('running');
  await branch.selectOption('B'); await expect.poll(audio).toBeNull(); await expect(run).toBeDisabled();
  await prepare.click(); await expect(run).toBeEnabled({ timeout: 30000 });
  const proposed = await audio(); expect(proposed.manifest.pcmHash).not.toBe(original.manifest.pcmHash);
  expect(proposed.manifest.traceHash).not.toBe(original.manifest.traceHash);
  await branch.selectOption('A'); await branch.selectOption('B'); await expect.poll(audio).toBeNull();
  expect(await unchanged()).toBe(true); await expect(apply).toBeEnabled();
  await info.attach('branch-forecast', { body: JSON.stringify({ marks: await forecast.locator('i').evaluateAll(nodes => nodes.map(node => node.title)), scope: await forecast.getAttribute('title') }), contentType: 'application/json' });
  await apply.click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.physicalMusicStudyState()?.applied), { timeout: 90000 }).toBe(true);
  await expect(forecast).toHaveAttribute('data-confidence', 'unavailable'); await expect(forecast.locator('i')).toHaveCount(0);
  expect(await page.evaluate(() => {
    const world = window.__PROCGEN_LANES__.world, source = window.composeSource;
    return world.interventionState.pending.length > 0 && source.actors.every((actor, index) => actor === world.actors[index]) &&
      window.__PROCGEN_STUDIO__.handlers.historyState().undo === source.history.undo + 1;
  })).toBe(true);
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.undo());
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_LANES__.world.actors.map(actor => actor.id)), { timeout: 90000 }).toEqual(await page.evaluate(() => window.composeSource.actors.map(actor => actor.id)));
  await expect(apply).toBeDisabled();
  expect(await page.evaluate(() => window.composeMidiRequests)).toBe(0);
});

test('saved physical scene resumes from the exact frontier with warm resources and unchanged future identities', { tag: ['@boundary', '@workstation-storage'] }, async ({ page }, info) => {
  await loadTwoWalls(page);
  const before = await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, runtime = window.__PROCGEN_LANES__;
    window.savedSceneSource = studio.capture();
    return { hash: studio.getProject().procgen.sceneOrigin.sceneHash, tick: runtime.world.tickIndex, decoded: runtime.world.gameResources.templateStats() };
  });
  const play = () => page.evaluate(async () => {
    const root = new URL('js/app/procgen/workstation/', location.href);
    const [{ captureProcgenCheckpoint }, { hashProcgenPhysicsCheckpoint }] = await Promise.all([
      import(new URL('ProcgenCheckpoint.js', root)), import(new URL('ProcgenCheckpointProvenance.js', root))
    ]);
    const studio = window.__PROCGEN_STUDIO__, runtime = window.__PROCGEN_LANES__, world = runtime.world;
    const tick = world.tickIndex, facts = [];
    const observe = batch => { for (const fact of batch.facts) facts.push([fact.eventId, fact.actorId, batch.tick, batch.sourceTimeMs]); };
    world.soundEvents.onBatch.on(observe);
    try {
      studio.transport.play(); for (let i = 0; i < 180; i++) world.step(0);
    } finally { studio.transport.pause(); runtime.pause(); world.soundEvents.onBatch.off(observe); }
    const attacks = studio.getPhysicalDiagnostics().trace.filter(intent => intent.kind === 'begin' && intent.scoreTime.simTick > tick)
      .map(intent => [intent.intentId, intent.sourceEventIds, intent.actorId, intent.scoreTime.simTick, intent.scoreTime.sourceTimeMs]);
    return { attacks, facts, tick: world.tickIndex, physics: await hashProcgenPhysicsCheckpoint(captureProcgenCheckpoint(world)) };
  });
  const expected = await play(); expect(expected.facts.length).toBeGreaterThan(180); expect(expected.attacks.length).toBeGreaterThan(0);
  const restored = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__;
    const accepted = await studio.handlers.import(new File([JSON.stringify(window.savedSceneSource)], 'scene-checkpoint.json', { type: 'application/json' }));
    const world = window.__PROCGEN_LANES__.world;
    return { accepted, tick: world.tickIndex, hash: studio.getProject().procgen.sceneOrigin.sceneHash, decoded: world.gameResources.templateStats(),
      transport: studio.transport.getState().playing, output: studio.getPlaybackState().enabled, midiRequests: window.composeMidiRequests };
  });
  expect(restored).toMatchObject({ accepted: true, tick: before.tick, hash: before.hash, transport: false, output: false, midiRequests: 0 });
  expect(restored.decoded.reused).toBe(3); expect(restored.decoded.decoded).toBe(0);
  const actual = await play();
  expect(actual.facts).toEqual(expected.facts); expect(actual.attacks).toEqual(expected.attacks); expect(actual.physics).toEqual(expected.physics);
  await info.attach('warm-scene-continuation', { body: JSON.stringify({ before, restored, tick: actual.tick, physics: actual.physics, facts: actual.facts.length, attacks: actual.attacks }), contentType: 'application/json' });
});

test('keyboard Compose locks geometry and keeps timed-out searches separate from the active project', { tag: ['@boundary', '@workstation-physical-music'] }, async ({ page }) => {
  await loadTwoWalls(page); await inspectLane(page, 'Compose');
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  const view = compose(page), button = name => view.getByRole('button', { name, exact: true });
  const press = async name => {
    const control = button(name); await control.focus(); await expect(control).toBeFocused(); await control.press('Enter');
  };
  const apply = button('Apply verified candidate · one undo step');
  await press('Protect this rectangle'); await press('Add finite handle');
  await expect(button('Remove protected rectangle')).toBeEnabled();
  await press('Search physical candidates');
  await expect(view).toContainText('outside protected terrain', { timeout: 30000 }); await expect(apply).toBeDisabled();
  await press('Remove protected rectangle');
  const limit = view.getByLabel('Time limit in ms · 0 disables');
  await limit.focus(); await limit.press('ArrowUp'); await expect(limit).toHaveValue('1');
  await press('Search physical candidates');
  await expect(view.getByRole('status')).toContainText('Time limit reached', { timeout: 60000 });
  await expect(view.getByRole('status')).toContainText('untested'); await expect(apply).toBeDisabled();
  await limit.press('ArrowDown'); await press('Search physical candidates');
  await expect(button('Cancel study · keep draft')).toBeEnabled();
  await press('Cancel study · keep draft'); await expect(view.getByRole('status')).toContainText(/canceled/i, { timeout: 15000 });
  await expect(apply).toBeDisabled();
  expect(await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, source = window.composeSource, world = window.__PROCGEN_LANES__.world;
    return studio.getProject() === source.project && world === source.world && world.tickIndex === source.tick &&
      studio.handlers.historyState().undo === source.history.undo && !world.interventionState.pending.length && !window.composeMidiRequests;
  })).toBe(true);
});

test('keyboard rule review uses a real recorded take without changing live state or arming the conductor', { tag: ['@boundary', '@workstation-physical-music'] }, async ({ page }) => {
  await loadTwoWalls(page);
  const original = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, runtime = window.__PROCGEN_LANES__;
    const take = await studio.handlers.startCausalTake({ takeName: 'Rule rehearsal' });
    if (!take) throw new Error('Could not arm rehearsal recording.');
    studio.transport.play(); for (let tick = 0; tick < 24; tick++) runtime.world.step(0);
    studio.transport.pause(); runtime.pause();
    const stopped = await studio.handlers.stopCausalTake();
    if (!stopped.complete) throw new Error('The rehearsal take did not finalize.');
    window.ruleWorld = runtime.world;
    const before = { tick: runtime.world.tickIndex, undo: studio.handlers.historyState().undo,
      graph: JSON.stringify(studio.getProject().procgen.physicalGraph), queued: runtime.world.interventionState.pending.length };
    studio.handlers.openPhysicalScene(); return before;
  });
  const dialog = page.getByRole('dialog', { name: 'Physical scene and cargo authoring' });
  const rules = dialog.getByRole('region', { name: 'Physical rules' });
  const press = name => dialog.getByRole('button', { name, exact: true }).press('Enter');
  await rules.getByLabel('First event count').fill('9'); await press('Stage rule');
  await expect(rules.getByRole('status')).toContainText('1–8');
  await rules.getByLabel('First event count').fill('2');
  await rules.getByLabel('When matched').press('End');
  await press('Stage rule'); await expect(rules.getByRole('status')).toContainText('Staged');
  await press('Test on selected take'); await expect(rules.getByRole('status')).toContainText('no commands or sound sent', { timeout: 30000 });
  const result = JSON.parse(await rules.getByLabel('Rule evidence').textContent());
  expect(result.matches).toBeGreaterThan(0); expect(result.examples[0].causeIds.length).toBe(3); expect(result.proposedOnly).toBeGreaterThan(0);
  const after = await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, world = window.__PROCGEN_LANES__.world;
    return { tick: world.tickIndex, undo: studio.handlers.historyState().undo,
      graph: JSON.stringify(studio.getProject().procgen.physicalGraph), queued: world.interventionState.pending.length,
      sameWorld: world === window.ruleWorld, midi: window.composeMidiRequests };
  });
  expect(after).toEqual({ ...original, sameWorld: true, midi: 0 });
  await press('Save scene revision');
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.physicalGraph.motifs?.at(-1)?.id)).toBe('phrase');
  expect(await page.evaluate(() => window.__PROCGEN_LANES__.world.physicalFeedback.mode)).not.toBe('live');
  await press('Inspect live rule evidence'); await expect(rules.getByRole('status')).toContainText('separate receipts');
  await press('Close'); await expect(dialog).toHaveCount(0);
});

test('desktop physical take links an acknowledged live master and retains separate physical and WAV boundaries', { tag: ['@boundary', '@workstation-physical-music'] }, async ({ page }) => {
  await loadTwoWalls(page);
  await page.locator('#procgenListen').click();
  await page.evaluate(() => window.__PROCGEN_STUDIO__.play());
  await inspectLane(page, 'Physical');
  await page.getByLabel('Include live master', { exact: true }).check();
  await page.getByRole('button', { name: 'Record causal take', exact: true }).click();
  const read = () => page.evaluate(() => {
    const state = window.__PROCGEN_STUDIO__.handlers.causalTakeState();
    return { recording: state.recording, active: state.active, last: state.last, master: state.liveMaster, midi: window.composeMidiRequests };
  });
  // The tap can deliver its first packet while the initial journal is
  // still opening. Both acknowledgements must refer to the same take.
  let first;
  await expect.poll(async () => {
    first = await read();
    return first.recording && first.master?.capturedFrames > 0 && first.active?.takeId === first.master?.takeId;
  }, { timeout: 30000 }).toBe(true);
  expect(first.recording).toBe(true); expect(first.midi).toBe(0); expect(first.master.takeId).toBe(first.active.takeId);
  await page.evaluate(() => {
    const runtime = window.__PROCGEN_LANES__, studio = window.__PROCGEN_STUDIO__;
    studio.transport.play(); for (let n = 0; n < 16; n++) runtime.world.step(0);
    studio.transport.pause(); runtime.pause();
  });
  await page.getByRole('button', { name: 'Mark latest tick', exact: true }).click();
  await page.getByRole('button', { name: 'Stop causal take', exact: true }).click();
  await expect.poll(async () => (await read()).last?.takeId).toBe(first.active.takeId);
  const { last, recording, master } = await read();
  expect(recording).toBe(false); expect(master).toBeNull();
  expect(last.sourceRange.lastTick - last.sourceRange.firstTick).toBeGreaterThanOrEqual(15);
  expect(last.durableSequence).toBe(last.admittedSequence);
  expect(last.master.ownerId).toBe(first.master.ownerId); expect(last.master.capturedFrames).toBeGreaterThan(0);
  expect(last.master.endFrameExclusive - last.master.sourceStartFrame).toBeGreaterThanOrEqual(last.master.capturedFrames);
  const range = page.locator('.studio-recording-range');
  await expect(range).toContainText(last.durableSequence + ' durable records');
  await expect(range).toContainText(last.master.capturedFrames + ' stereo frames');
  await page.getByRole('button', { name: 'Review master WAV', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Discard captured PCM', exact: true })).toBeEnabled();
});

test('stop while the linked processor loads cannot start a late take or resume playback @boundary', async ({ page }) => {
  await loadTwoWalls(page);
  await page.locator('#procgenListen').click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getPlaybackState().enabled)).toBe(true);
  await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__;
    const original = window.Worklet.prototype.addModule;
    const gate = new Promise(resolve => { window.releaseCaptureModule = resolve; });
    window.Worklet.prototype.addModule = async function(url, ...rest) {
      if (String(url).includes('OwnedPcmCaptureProcessor')) {
        window.Worklet.prototype.addModule = original;
        window.captureModulePending = true;
        await gate;
      }
      return original.call(this, url, ...rest);
    };
    studio.play();
    window.pendingTake = studio.handlers.startCausalTake({ captureMaster: true });
  });
  await page.waitForFunction(() => window.captureModulePending, null, { timeout: 15000 });
  const result = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, api = studio.handlers;
    const preparing = api.causalTakeState(), stop = api.stopCausalTake();
    window.releaseCaptureModule(); await Promise.all([window.pendingTake, stop]);
    const after = api.causalTakeState();
    return { preparing: preparing.liveMaster?.state, starting: after.starting, recording: after.recording, active: after.active,
      master: after.liveMaster, playing: studio.transport.getState().playing, midi: studio.getMidiRecordingState().recording, requests: window.composeMidiRequests };
  });
  expect(result).toEqual({ preparing: 'preparing', starting: false, recording: false, active: null, master: null, playing: false, midi: false, requests: 0 });
  const retry = await page.evaluate(async () => {
    const api = window.__PROCGEN_STUDIO__.handlers;
    const take = await api.startCausalTake({ takeName: 'After cancel' });
    await api.stopCausalTake(); const last = api.causalTakeState().last;
    return { same: take.takeId === last.takeId, durable: last.durableSequence === last.admittedSequence, master: last.master };
  });
  expect(retry).toEqual({ same: true, durable: true, master: null });
});

test('browser takeover finalizes linked audio and physical records without rearming the former tab @boundary', async ({ page, context }, testInfo) => {
  const other = await context.newPage();
  await loadTwoWalls(page);
  await other.goto('/dist/browser/procgen.html?e2e=1&recipe=1&seed=91&lanes=2');
  await pauseWorkstationWhenReady(other, { retryLoading: true });
  await page.locator('#procgenListen').click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getPlaybackState().enabled)).toBe(true);
  const id = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__;
    const take = await studio.handlers.startCausalTake({ captureMaster: true });
    studio.play();
    return take.takeId;
  });
  expect(id).toBeTruthy();
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__.handlers.causalTakeState().liveMaster?.capturedFrames > 0);
  await expect(other.locator('#procgenListen')).toHaveText('Take over browser output');
  await other.locator('#procgenListen').click();
  await expect.poll(() => other.evaluate(() => window.__PROCGEN_STUDIO__.getPlaybackState().enabled), { timeout: 15000 }).toBe(true);
  const previous = await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, state = studio.handlers.causalTakeState(), midi = studio.getMidiRecordingState();
    return { recording: state.recording, active: state.active, tap: state.liveMaster, last: state.last, playing: studio.transport.getState().playing,
      context: studio.getPlaybackState().audio.contextState, midi: midi.recording, thru: midi.thru, requests: window.composeMidiRequests };
  });
  expect(previous).toMatchObject({ recording: false, active: null, tap: null, playing: false, context: 'suspended', midi: false, thru: false, requests: 0 });
  expect(previous.last.takeId).toBe(id);
  expect(previous.last.durableSequence).toBe(previous.last.admittedSequence);
  const audio = previous.last.master;
  expect(audio.takeId).toBe(id); expect(audio.capturedFrames).toBeGreaterThan(0);
  expect(audio.endFrameExclusive - audio.sourceStartFrame).toBeGreaterThanOrEqual(audio.capturedFrames);
  await testInfo.attach('linked-take-handoff.json', { body: JSON.stringify(previous), contentType: 'application/json' });
});
