import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';

test('immutable recipe, late Save after New and paused physical take reopen @boundary @workstation-storage', async ({ page }, info) => {
  test.setTimeout(180000);
  const build = await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
  const entry = '/dist/browser/' + build.buildId + '/procgen.html?e2e=1&recipe=1&seed=999&lanes=3&speed=2&pack=4';
  const start = async () => {
    await page.goto(entry);
    await pauseWorkstationWhenReady(page, { timeout: 90000, retryLoading: true });
    return page.evaluate(async () => {
      const { getActiveExecutionIdentity } = await import(new URL('./js/runtime/ActiveExecutionIdentity.js', location.href));
      const studio = window.__PROCGEN_STUDIO__, world = window.__PROCGEN_LANES__.world;
      return { execution: getActiveExecutionIdentity(), mode: studio.getStartupPlan().mode, lanes: world.laneCount,
        seed: world.seed, projectLanes: studio.getProject().procgen.lanes.length, speed: studio.transport.getState().gameSpeed,
        outputs: studio.getProject().procgen.lanes.map(lane => lane.outputId) };
    });
  };
  const clean = await start();
  await page.evaluate(async () => {
    const { createMidiProject } = await import(new URL('./js/midi/project/MidiProject.js', location.href));
    const { createProcgenWorkstationProject } = await import(new URL('./js/app/procgen/workstation/ProcgenWorkstationProject.js', location.href));
    const project = createProcgenWorkstationProject(createMidiProject(), { seed: 12, lanes: [{}, {}] });
    localStorage.setItem('lemmings.procgen.workstation.v1', JSON.stringify({ version: 1, project, transport: { bpm: 60, gameSpeed: 0.5, speedMode: 'bpm' } }));
  });
  const populated = await start();
  for (const result of [clean, populated]) expect(result).toMatchObject({ mode: 'recipe', lanes: 3, projectLanes: 3, seed: 999, speed: 2, outputs: [null, null, null] });
  const recorded = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, runtime = window.__PROCGEN_LANES__;
    await studio.handlers.startCausalTake({ takeName: 'Release rehearsal' });
    studio.transport.play(); for (let i = 0; i < 24; i++) runtime.world.step(0);
    studio.transport.pause(); runtime.pause();
    const receipt = await studio.handlers.stopCausalTake();
    if (!receipt?.complete) throw new Error('Incomplete take');
    const { RECOVERY_DATABASE_NAME } = await import(new URL('./js/runtime/BrowserGenerationPins.js', location.href));
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(RECOVERY_DATABASE_NAME);
      open.onerror = () => reject(open.error); open.onsuccess = () => resolve(open.result);
    });
    // A separate real transaction keeps the named save behind the old document's publication boundary.
    const tx = db.transaction('projectMetadata', 'readwrite'), store = tx.objectStore('projectMetadata');
    const deadline = performance.now() + 30000; let hold = true;
    const next = () => { if (hold && performance.now() < deadline) store.get('release:hold').onsuccess = next; };
    next();
    window.releaseWrite = () => { hold = false; db.close(); };
    studio.play(); window.savedReleaseDocument = studio.handlers.saveAs();
    return { takeId: receipt.takeId, sequence: receipt.durableSequence, tick: runtime.world.tickIndex };
  });
  const dialog = page.getByRole('dialog', { name: 'Save project copy' });
  await dialog.getByRole('textbox').fill('Release prior document');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__.getOperationalSnapshot().operations.some(op => op.kind === 'save' && op.phase === 'finalizing'));
  const outcome = await page.evaluate(async recorded => {
    const studio = window.__PROCGEN_STUDIO__, oldWorld = window.__PROCGEN_LANES__.world;
    let pending = true; window.savedReleaseDocument.then(() => { pending = false; });
    let replacement, before, focus;
    try {
      if (!await studio.handlers.new()) throw new Error('New failed');
      studio.transport.pause(); window.__PROCGEN_LANES__.pause();
      replacement = window.__PROCGEN_LANES__.world; before = studio.getDocumentState();
      focus = document.getElementById('procgenPanic'); focus.focus();
      if (!pending || replacement === oldWorld) throw new Error('Save did not overlap the document change');
    } finally { window.releaseWrite(); }
    const committed = await window.savedReleaseDocument, current = studio.getDocumentState();
    const save = studio.getNoticeState().entries.map(entry => entry.receipt).find(receipt => receipt?.kind === 'save' && receipt.accepted);
    const retired = { committed, retainedFocus: document.activeElement === focus, dirty: current.dirty,
      save, newWorld: window.__PROCGEN_LANES__.world === replacement, playing: studio.transport.getState().playing,
      unchanged: JSON.stringify(current) === JSON.stringify(before), currentId: current.id, replacementSeed: replacement.seed };
    const { createProcgenSessionStorage } = await import(new URL('./js/app/procgen/workstation/ProcgenSessionStorage.js', location.href));
    const storage = createProcgenSessionStorage();
    try {
      const item = (await storage.listDocuments()).find(doc => doc.name === 'Release prior document');
      const previous = await storage.loadDocument(item.id);
      if (!await studio.loadSession(previous.session)) throw new Error('Durable session was not restored');
      const page = await studio.handlers.browseCausalTakes('first');
      if (!page.items.some(item => item.takeId === recorded.takeId)) throw new Error('Saved take absent from browser');
      studio.handlers.selectCausalTake(recorded.takeId);
      const reopened = await studio.handlers.inspectLastCausalTake();
      return { retired, stored: { id: item.id, revision: previous.revision, seed: previous.session.world.seed }, reopened,
        worldSeed: window.__PROCGEN_LANES__.world.seed, playing: studio.transport.getState().playing, output: studio.getPlaybackState().enabled };
    } finally { storage.close(); }
  }, recorded);
  expect(outcome.retired.save.accepted).toMatchObject({ documentId: outcome.stored.id, storedRevision: outcome.stored.revision,
    editRevision: outcome.retired.save.captured.editRevision, tick: outcome.retired.save.captured.tick });
  expect(outcome.retired).toMatchObject({ committed: true, retainedFocus: true, newWorld: true, playing: false, unchanged: true, currentId: null });
  expect(outcome).toMatchObject({ stored: { revision: 1, seed: 999 }, worldSeed: 999, playing: false, output: false,
    reopened: { takeId: recorded.takeId, status: 'complete', durableSequence: recorded.sequence, paused: true } });
  await info.attach('release-document-journey', { body: JSON.stringify({ clean, populated, recorded, ...outcome }), contentType: 'application/json' });
});
