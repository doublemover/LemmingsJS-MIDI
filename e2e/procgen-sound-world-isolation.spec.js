import { expect, test } from '@playwright/test';
import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';
import { inspectLane } from './helpers/workstationDock.js';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';

test.use({ permissions: [] });
test.setTimeout(180000);
test.beforeAll(async () => {
  test.setTimeout(150000);
  await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
});
const ready = async page => {
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=42&lanes=1');
  const startup = await pauseWorkstationWhenReady(page, { timeout: 90000, retryLoading: true });
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.configureAudioRuntime({ preferredSampleRate: 48000 }));
  if (startup.retried) await test.info().attach('startup-recovery.json', { body: JSON.stringify(startup), contentType: 'application/json' });
};

test('six pinned native sounds preserve the actual 1000-tick world and causal event order without a legacy pattern path', { tag: '@boundary' }, async ({ page }, testInfo) => {
  await ready(page); await page.locator('#procgenListen').click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.audioRuntimeState().observation.actualSampleRate)).toBe(48000);
  const result = await page.evaluate(async () => {
    const root = new URL('./', location.href), { captureProcgenCheckpoint } = await import(new URL('js/app/procgen/workstation/ProcgenCheckpoint.js', root)),
      { hashProcgenPhysicsCheckpoint, projectProcgenPhysicsCheckpoint } = await import(new URL('js/app/procgen/workstation/ProcgenCheckpointProvenance.js', root)),
      { hashJournalData } = await import(new URL('js/app/procgen/workstation/CausalJournalCanonical.js', root));
    const studio = window.__PROCGEN_STUDIO__;
    while (window.__PROCGEN_LANES__.world.tickIndex < 2) window.__PROCGEN_LANES__.world.step();
    const initial = studio.capture('Sound isolation fixture');
    if (studio.getProject().procgen.lanes.some(lane => lane.mode !== 'physical' || lane.patterns.length)) throw new Error('Legacy pattern path must be disabled.');
    const trace = [], control = window.__PROCGEN_LANES__.world, record = batch => trace.push(batch), initialHash = await hashProcgenPhysicsCheckpoint(initial.world);
    control.soundEvents.onBatch.on(record); for (let tick = 0; tick < 1000; tick++) control.step(tick * 16); control.soundEvents.onBatch.off(record);
    const controlCheckpoint = captureProcgenCheckpoint(control), controlHash = await hashProcgenPhysicsCheckpoint(controlCheckpoint), controlTrace = await hashJournalData(trace, { maxBytes: 32 * 1048576, maxNodes: 4000000 }); trace.length = 0;
    await studio.loadSession(initial); window.__PROCGEN_LANES__.pause();
    const world = window.__PROCGEN_LANES__.world, tickStart = world.tickIndex, projectBefore = studio.getProject(), ids = ['foundation.soft-triangle', 'forge.glass-rivet', 'material.timber', 'pluck.burrow-thumb', 'choir.hollow-ooh', 'spectrum.bubble-reed'];
    const restoredHash = await hashProcgenPhysicsCheckpoint(captureProcgenCheckpoint(world));
    world.soundEvents.onBatch.on(record); const selections = [];
    for (let tick = 0; tick < 1000; tick++) {
      if (tick % 150 === 0 && tick < 900) {
        const before = await hashProcgenPhysicsCheckpoint(captureProcgenCheckpoint(world));
        await studio.handlers.selectNativeSound('lane-1', ids[tick / 150]);
        const after = await hashProcgenPhysicsCheckpoint(captureProcgenCheckpoint(world)); if (before !== after || world !== window.__PROCGEN_LANES__.world) throw new Error('Sound selection changed the physical world.');
        selections.push(studio.getProject().procgen.lanes[0].instrumentPatchId);
      }
      world.step(tick * 16);
    }
    world.soundEvents.onBatch.off(record); const changedCheckpoint = captureProcgenCheckpoint(world), changedHash = await hashProcgenPhysicsCheckpoint(changedCheckpoint), changedTrace = await hashJournalData(trace, { maxBytes: 32 * 1048576, maxNodes: 4000000 });
    await studio.handlers.undo(); const undoHash = await hashProcgenPhysicsCheckpoint(captureProcgenCheckpoint(world));
    const difference = (left, right) => {
      const pending = [{ left, right, path: '$' }]; let visits = 0;
      while (pending.length && visits++ < 100000) {
        const pair = pending.pop(); if (Object.is(pair.left, pair.right)) continue;
        if (!pair.left || !pair.right || typeof pair.left !== 'object' || typeof pair.right !== 'object') return pair;
        const a = Object.keys(pair.left), b = Object.keys(pair.right); if (!Array.isArray(pair.left) && a.length !== b.length) return { path: pair.path, leftKeys: a.length, rightKeys: b.length };
        for (let index = a.length - 1; index >= 0; index--) { const key = a[index]; if (!Object.hasOwn(pair.right, key)) return { path: pair.path + '.' + key, missing: 'right' }; pending.push({ left: pair.left[key], right: pair.right[key], path: pair.path + '.' + key }); }
      }
      return pending.length ? { unknown: 'diagnostic traversal budget' } : null;
    };
    const mismatchStates = changedHash === controlHash ? null : { control: projectProcgenPhysicsCheckpoint(controlCheckpoint), changed: projectProcgenPhysicsCheckpoint(changedCheckpoint) };
    return { initialHash, restoredHash, mismatchStates, difference: mismatchStates ? difference(mismatchStates.control, mismatchStates.changed) : null,
      controlHash, changedHash, controlTrace, changedTrace, undoHash, selections, tickStart, tickEnd: world.tickIndex, sameWorld: world === window.__PROCGEN_LANES__.world,
      hardwareUnchanged: ['channel', 'externalProgram', 'externalPercussion', 'outputId'].every(key => studio.getProject().procgen.lanes[0][key] === projectBefore.procgen.lanes[0][key]),
      sourceOnlyFixture: false, acousticQualification: false };
  });
  await testInfo.attach('sound-world-isolation.json', { body: JSON.stringify(result), contentType: 'application/json' });
  console.info('SOUND_WORLD_ISOLATION ' + JSON.stringify({ ...result, mismatchStates: undefined }));
  expect(result.restoredHash).toBe(result.initialHash);
  expect(result.changedHash).toBe(result.controlHash); expect(result.changedTrace).toBe(result.controlTrace); expect(result.undoHash).toBe(result.changedHash);
  expect(result.selections).toHaveLength(6); expect(new Set(result.selections).size).toBe(6); expect(result.sameWorld).toBe(true); expect(result.hardwareUnchanged).toBe(true); expect(result.tickEnd - result.tickStart).toBe(1000);
});

test('hold preview restores on keyboard release and commits only through the explicit Apply command', async ({ page }) => {
  await ready(page); await inspectLane(page, 'Lane'); await page.getByRole('button', { name: 'Sound library…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Sound library', exact: true });
  await dialog.getByRole('button', { name: 'Prepare factory instruments', exact: true }).click();
  await expect(dialog.getByLabel('Saved instrument revision').locator('option')).toHaveCount(4, { timeout: 30000 });
  await dialog.getByLabel('Saved instrument revision').selectOption('foundation.soft-triangle@3');
  await dialog.getByRole('button', { name: 'Rehearsal on live output', exact: true }).click(); await expect(dialog.getByLabel('Prelisten route')).toContainText('ready');
  await dialog.getByRole('button', { name: 'Audition controls', exact: true }).click(); await expect(dialog.getByLabel('Sound library status')).toContainText('Control audition completed');
  await dialog.getByRole('button', { name: 'Install auditioned pack', exact: true }).click(); await expect(dialog.getByLabel('Sound library status')).toContainText('Pack installed');
  const before = await page.evaluate(() => JSON.stringify(window.__PROCGEN_STUDIO__.getProject())), hold = dialog.getByRole('button', { name: /Hold Space, Enter or pointer/ });
  await hold.focus(); await page.keyboard.down('Space'); await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.soundSelectionState().preview)).toBe(true);
  expect(await page.evaluate(() => JSON.stringify(window.__PROCGEN_STUDIO__.getProject()))).toBe(before);
  await page.keyboard.up('Space'); await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.soundSelectionState().pendingOwners)).toBe(0);
  expect(await page.evaluate(() => JSON.stringify(window.__PROCGEN_STUDIO__.getProject()))).toBe(before);
  await dialog.getByRole('button', { name: 'Apply to selected lane', exact: true }).click(); await expect(dialog.getByLabel('Sound library status')).toContainText('Instrument applied');
  await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.undo()); expect(await page.evaluate(() => JSON.stringify(window.__PROCGEN_STUDIO__.getProject()))).toBe(before);
});

test('sample cue and live replacement keep independent clocks and pins under resource pressure', { tag: '@boundary' }, async ({ page }, testInfo) => {
  await ready(page);
  const result = await page.evaluate(async () => {
    const root = new URL('./js/app/', location.href);
    const [{ createBrowserNotePreview }, { createResourceBudget }, { createRoutedInstrumentBackend }, { DECODER_VERSION }] =
      await Promise.all(['midi-ui/browserNotePreview', 'resources/ResourceBudget', 'midi-ui/RoutedInstrumentBackend', 'midi-ui/AudioAssetRef']
        .map(name => import(new URL(name + '.js', root))));
    const limitBytes = 64 * 1048576, budget = createResourceBudget({ limitBytes });
    const preview = createBrowserNotePreview({ resourceBudget: budget, cueVoices: 2, cueCostUnits: 4, volume: 0.025 });
    const live = preview.createSession('held-live'), cue = preview.createSession('scrub', { workloadClass: 'cue' });
    const check = (condition, message) => { if (!condition) throw new Error(message); };
    const accept = receipt => { check(receipt?.status === 'accepted', JSON.stringify(receipt)); return receipt; };
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    const report = { scope: 'Chromium Web Audio, generated evolving PCM, explicit shared-pin adapter and real application budget. Rehearsal route. No physical output receipt.' };
    const before = window.__PROCGEN_LANES__.world.tickIndex;
    let router, pins = 0;
    try {
      check(await live.enable(), 'Live audio unavailable');
      await preview.prepareCueRoute({ mode: 'rehearsal' });
      check(await cue.enable(), 'Cue audio unavailable');
      const context = live.getAudioContext(), rate = context.sampleRate, buffer = context.createBuffer(1, rate * 3, rate);
      const pcm = buffer.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) {
        const t = i / rate;
        pcm[i] = 0.2 * Math.sin(2 * Math.PI * (165 * t + 33 * t * t)) * (1 + Math.cos(2 * Math.PI * t));
      }
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pcm.buffer)), x => x.toString(16).padStart(2, '0')).join('');
      const ref = { contentHash: hash, kind: 'sample', bytes: pcm.byteLength, frames: buffer.length, sourceSampleRate: rate, channels: 1 };
      const token = {};
      const acquire = () => {
        if (!pins) budget.reserve({ token, owner: 'fixture', kind: 'asset', bytes: pcm.byteLength });
        pins++; let active = true;
        return { ref, variant: { contentHash: hash, targetSampleRate: rate, decoderVersion: DECODER_VERSION },
          isActive: () => active, get buffer() { check(active, 'Read retired PCM'); return buffer; },
          retain() { check(active, 'Reused retired PCM'); return acquire(); },
          release() { if (!active) return false; active = false; if (!--pins) budget.release({ token, owner: 'fixture' }); return true; } };
      };
      const prepare = async (session, offset, revision) => {
        const backend = await session.createSampleInstrumentBackend({ resolveRegion: () => ({
          domain: 'source-frames', assetHash: hash, rootCents: 6000, onsetFrame: offset, endFrame: buffer.length,
          selectionSeed: 123, loop: { mode: 'forward', startFrame: rate, endFrame: rate * 2, crossfadeFrames: 0 }
        }) });
        const pin = acquire();
        try {
          const ready = await backend.prepare({ status: 'ready', receipt: { patchId: 'evolving', revision },
            patch: { id: 'evolving', revision, engineId: 'native-sample', engineVersion: 1, parameters: { releaseSeconds: 0.75 },
              mix: { gain01: 0.4, pan01: 0 }, voicePolicy: { maxVoices: 8 },
              sampleRefs: [{ sha256: hash, bytes: ref.bytes, required: true }] } }, [pin]);
          check(ready.status === 'ready', JSON.stringify(ready));
        } finally { pin.release(); }
        return backend;
      };
      const frame = () => Math.ceil(context.currentTime * rate), laneId = 'lane-1';
      const reach = async target => {
        for (let i = 0; i < 250 && frame() < target; i++) await delay(10);
        check(frame() >= target, 'The audio clock did not advance');
      };
      const intent = (voiceId, cents) => ({ version: 1, kind: 'begin', generation: 1, worldId: 'isolation',
        laneId, voiceId, onsetId: 'onset-' + voiceId, actorId: voiceId.charCodeAt(0), pitch: { cents, referenceHz: 440 }, velocity01: 0.6, expression: {} });
      const voices = backend => backend.renderDiagnostics({ includeVoices: true }).voices;
      const old = await prepare(live, 0, 1), fresh = await prepare(live, 0, 2);
      router = createRoutedInstrumentBackend({ defaultBackend: live.createInstrumentBackend(), getContext: () => context,
        getGeneration: () => 1, resourceBudget: budget });
      router.assign(laneId, 'old', old);
      const epoch = accept(router.backend.registerExecution({ generation: 1, executionEpoch: 'isolated-live' })).execution;
      accept(router.backend.renewExecutionLease(1, epoch, frame() + rate * 20));
      const support = { worldId: 'isolation', generation: 1, executionEpoch: 'isolated-live', contextEpoch: preview.getState().contextEpoch,
        graphRevision: 1, routeRevision: router.routeRevision() };
      const onsets = [];
      router.backend.setDisplayContext(support);
      const releaseDisplay = router.backend.observeDisplaySamples(sample => onsets.push(sample), {
        execution: epoch, identity: support, actorIds: [97, 99], maxVoices: 2
      });
      const chord = frame() + Math.floor(rate / 10);
      for (const [id, pitch] of [['a', 6000], ['b', 6400]]) accept(router.backend.begin(intent(id, pitch), chord, epoch));
      const cueBackend = await prepare(cue, Math.floor(rate * 0.75), 2);
      accept(cueBackend.renewExecutionLease(1, 'scrub', frame() + rate * 10));
      accept(cueBackend.begin(intent('a', 6000), frame() + Math.floor(rate / 20), 'scrub'));
      await reach(chord + rate / 20);
      const scrub = voices(cueBackend)[0];
      check(scrub?.state === 'held' && scrub.region.onsetFrame > 0, 'Cue did not progress');
      const pressure = {}, reserved = limitBytes - budget.diagnostics().accountedBytes;
      budget.reserve({ token: pressure, owner: 'pressure', kind: 'asset', bytes: reserved });
      try { router.assign(laneId, 'fresh', fresh); }
      catch (error) { report.refusal = error.name; report.available = error.availableBytes; }
      finally { budget.release({ token: pressure, owner: 'pressure' }); }
      check(router.assignment(laneId) === 'old', 'Failed admission displaced the active patch');
      router.assign(laneId, 'fresh', fresh);
      const committed = frame() + Math.floor(rate / 10);
      accept(router.backend.begin(intent('c', 6000), committed, epoch));
      const prior = router.retainAssignment(laneId), canceled = await prepare(live, Math.floor(rate / 2), 3);
      try { check(prior.restore(router.assign(laneId, 'canceled', canceled)).status === 'restored', 'Cancel lost its assignment'); }
      finally { prior.release(); }
      const stopped = preview.stopCue(); await stopped.completion;
      check(stopped.outcome === 'complete', 'Cue retirement was incomplete');
      await reach(committed + rate / 20);
      releaseDisplay();
      check(onsets.length === 2 && onsets[0].voiceId === 'a' && onsets[0].targetFrame === chord &&
        onsets[1].voiceId === 'c' && onsets[1].targetFrame === committed &&
        onsets.every(row => row.executionEpoch === support.executionEpoch && row.evidenceClass === 'admitted-onset' &&
          row.appliedFrame === null && row.acousticReceipt === false), 'Missing or misattributed native onsets ' + JSON.stringify(onsets));
      report.nativeSchedules = onsets;
      const held = voices(old), current = voices(fresh);
      check(held.length === 2 && held.every(v => v.state === 'held' && v.targetFrame === chord), 'Old chord changed');
      check(current.length === 1 && current[0].state === 'held' && current[0].targetFrame === committed &&
        current[0].region.onsetFrame === 0 && current[0].owner !== scrub.owner, 'Cue cursor leaked into live');
      Object.assign(report, { rate, hash, chord, committed, held: held.length, live: current.length, cueOffset: scrub.region.onsetFrame,
        liveOffset: current[0].region.onsetFrame, assignment: router.assignment(laneId), cueVoices: cue.getState().activeVoices, pinsAfterCue: pins });
      const release = frame() + Math.floor(rate / 10);
      report.tails = ['a', 'b', 'c'].map(id => accept(router.backend.end(id, { seconds: 0.1 }, release, epoch)).endFrame - release);
      check(report.tails.every(length => Math.abs(length - rate * 0.75) <= 1), 'Authored release mismatch ' + report.tails);
      await reach(release + rate / 20);
      check(voices(old).every(v => v.state === 'release') && voices(old).length === 2, 'Lost the old tails at ' + frame() + ' for release ' + release + ': ' + JSON.stringify(voices(old)));
      for (let i = 0; i < 100 && live.getState().activeVoices; i++) await delay(20);
      report.liveAfterRelease = live.getState().activeVoices;
    } finally {
      try { await router?.dispose().completion; }
      finally { await preview.dispose().completion; }
    }
    return { ...report, pins, bytes: budget.diagnostics().accountedBytes, tickChange: window.__PROCGEN_LANES__.world.tickIndex - before };
  });
  await testInfo.attach('sample-cue-overlap.json', { body: JSON.stringify(result), contentType: 'application/json' });
  expect(result).toMatchObject({ refusal: 'ResourceBudgetError', assignment: 'fresh', cueVoices: 0, liveAfterRelease: 0, pins: 0, bytes: 0, tickChange: 0 });
});

test('private cue, rehearsal and Stop reach only their declared PCM taps across route replacement', { tag: '@boundary' }, async ({ page }, testInfo) => {
  await ready(page);
  const result = await page.evaluate(async () => {
    const root = new URL('./js/app/midi-ui/', location.href);
    const { createOwnedCueRouting } = await import(new URL('OwnedCueRouting.js', root));
    const { createAudioResourceLeases } = await import(new URL('AudioResourceLeases.js', root));
    const reports = [];
    for (const rate of [44100, 48000, 96000]) {
      for (const mode of ['separate-device', 'rehearsal', 'stop', 'lost']) {
        // The media selector and secondary sink are controlled adapters.
        // Browser AudioNodes render both taps together on one sample clock.
        const audio = new window.OfflineAudioContext(2, rate, rate);
        const master = audio.createGain(), merge = audio.createChannelMerger(2);
        master.connect(merge, 0, 0); merge.connect(audio.destination);
        const destinations = [], elements = [], devices = new window.EventTarget(), context = new window.EventTarget();
        devices.selectAudioOutput = async () => ({ kind: 'audiooutput', deviceId: 'test-sink' });
        Object.assign(context, { state: 'running', currentTime: 0,
          createGain: () => audio.createGain(), createWaveShaper: () => audio.createWaveShaper(),
          createMediaStreamDestination() {
            const node = audio.createGain(); node.connect(merge, 0, 1);
            node.stream = { getTracks: () => [] }; destinations.push(node); return node;
          }
        });
        const resources = createAudioResourceLeases();
        const route = createOwnedCueRouting({ context, resources, masterInput: master, mediaDevices: devices, createElement() {
          const element = Object.assign(new window.EventTarget(), { async setSinkId(id) { this.sinkId = id; },
            async play() {}, pause() {}, load() {} });
          elements.push(element); return element;
        } });
        const pulse = (target, value, start) => {
          const source = audio.createConstantSource(); source.offset.value = value;
          source.connect(target); source.start(start); source.stop(start + 0.25);
        };
        try {
          await route.prepare({ mode: 'separate-device' }); route.activate();
          const receipt = await route.prepare({ mode: mode === 'rehearsal' ? mode : 'separate-device' });
          route.activate(); pulse(master, 0.125, 0.125); pulse(route.getInput(), 0.4, 0.625);
          for (const type of ['pause', 'error', 'ended', 'sinkchange']) elements[0].dispatchEvent(new Event(type));
          if (mode === 'stop') route.stop();
          if (mode === 'lost') elements.at(-1).dispatchEvent(new Event('sinkchange'));
          const rendered = await audio.startRendering();
          const peak = (channel, start, end) => {
            const plane = rendered.getChannelData(channel); let maximum = 0;
            for (let i = Math.floor(start * rate); i < Math.floor(end * rate); ++i) maximum = Math.max(maximum, Math.abs(plane[i]));
            return maximum;
          };
          reports.push({ rate, mode, captured: receipt.cueIncludedInMasterCapture, state: route.state().state,
            liveMaster: peak(0, 0, 0.5), liveSecondary: peak(1, 0, 0.5),
            cueMaster: peak(0, 0.5, 1), cueSecondary: peak(1, 0.5, 1) });
        } finally {
          const retired = route.dispose(); await retired.completion;
          if (retired.outcome !== 'complete' || resources.diagnostics().reservations) throw new Error('Cue routing leaked resources.');
          for (const node of [master, merge, ...destinations]) node.disconnect();
        }
      }
    }
    return { scope: 'Browser offline PCM, controlled picker and media sink. Master input and secondary route only. No device or acoustic inference.', reports };
  });
  await testInfo.attach('cue-route-pcm', { contentType: 'application/json', body: JSON.stringify(result) });
  expect(result.reports).toHaveLength(12);
  for (const row of result.reports) {
    expect(row.liveMaster).toBe(0.125); expect(row.liveSecondary).toBe(0);
    expect(row.captured).toBe(row.mode === 'rehearsal');
    expect(row.state).toBe(row.mode === 'lost' ? 'requires-revalidation' : row.mode === 'stop' ? 'ready' : 'playing-route');
    if (row.mode === 'rehearsal') expect(row.cueMaster).toBeGreaterThan(0.1);
    else expect(row.cueMaster).toBe(0);
    if (row.mode === 'separate-device') expect(row.cueSecondary).toBeGreaterThan(0.01);
    else expect(row.cueSecondary).toBe(0);
  }
});
