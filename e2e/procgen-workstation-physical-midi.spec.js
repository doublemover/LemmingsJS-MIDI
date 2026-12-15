import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';
import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import JZZ from 'jzz';
import installSmf from 'jzz-midi-smf';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { revealWorkstationControl } from './helpers/workstationChrome.js';
import { parseSmf } from '../test/support/smf.js';
import { installWebMidiStub } from './helpers/webmidiStub.js';
import { armActualPhysicalClock, finishActualPhysicalClock, downloadActualPhysicalMidi, assertCapturedClockMidi } from './helpers/physicalMidiClock.js';
// Keep tracing assertions and failure snapshots without running a second
// video encoder during clock and capture measurements.
test.use({ video: 'off', trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true } });

installSmf(JZZ);
test.beforeAll(async () => { test.setTimeout(150000); await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) }); });

test('the local browser oscillator and native pitch words follow the same tuning without MIDI access @boundary',async({page},testInfo)=>{
  await page.goto('/fileformat.txt');
  const rows=await page.evaluate(async()=>{
    const {createCausalNativeMidiSink}=await import('/js/app/procgen/workstation/CausalNativeMidiSink.js');
    const {CAUSAL_RENDER_SOURCES}=await import('/js/app/midi-ui/CausalTakeAudioRender.js');
    const {renderNativeOfflineGraph}=await import('/js/app/midi-ui/NativeOfflineDriver.js');
    const {createAudioResourceLeases}=await import('/js/app/midi-ui/AudioResourceLeases.js');
    const resources=createAudioResourceLeases(),route={protocol:'midi2',grant:9,group:2,channel:4,outputId:'simulated',sharing:'dedicated',perNoteRange:12};
    const packets=[],routes={enabled:()=>true,input:{subscribe:()=>()=>{}},registerPerformanceOwner:()=>()=>{},resolve:()=>route,allocateExecutionEpoch:()=>1,
      allowsPerformance:()=>true,recordSubmission(){},client:{session:1,now:()=>0,clockStatus:()=>({status:'synchronized'}),
        cancelExecution:async()=>({kind:'cancelled-execution'}),sendBatch:async({words})=>{packets.push(...words);return {kind:'driver-submitted',acceptedWords:words.length};}}};
    const sink=createCausalNativeMidiSink({routes,getLanes:()=>[{id:'test',outputId:route.outputId}],now:()=>0});
    const {backend}=sink.sinks[0],{execution}=backend.registerExecution({executionEpoch:'local-comparison',generation:1});
    const patch=structuredClone(CAUSAL_RENDER_SOURCES.find(s=>s.id==='native-oscillator').definition);
    Object.assign(patch.parameters,{waveform:0,attackSeconds:0.005,releaseSeconds:0.02});
    const notes=[[6900,440],[6900+1200/19,440],[6900+1200/31,440],[6900+1200*Math.log2(1.5),440],[6897.5,432]];
    const result=[],events=[];
    try{
      for(const [i,[cents,referenceHz]] of notes.entries()){
        const voiceId='test-'+i,frame=2400+i*24000;
        const intent={version:1,kind:'begin',worldId:'fixture',generation:1,batchId:i+1,actorId:i+1,intentId:voiceId,voiceId,onsetId:voiceId,
          scoreTime:{epoch:'score',beat:i,simTick:i+1},route:'local',laneId:'test',pitch:{cents,referenceHz},velocity01:0.5,expression:{}};
        const accepted=backend.begin(intent,10000+i*20000,execution);
        if(accepted.stage!=='accepted')throw new Error('Pitch was refused '+accepted.reason);
        events.push({kind:'begin',frame,voiceId,executionEpoch:'offline-'+i,laneId:'test',intent,releaseFrame:frame+19200,releaseSeconds:0.02});
      }
      await new Promise(resolve=>setTimeout(resolve,0));
      if(packets.length!==notes.length*4)throw new Error('Incomplete virtual UMP capture');
      for(const sampleRate of [44100,48000,96000]){
        const scaled=events.map(e=>({...e,frame:Math.round(e.frame*sampleRate/48000),releaseFrame:Math.round(e.releaseFrame*sampleRate/48000)}));
        const rendered=await renderNativeOfflineGraph({patch,events:scaled,frames:sampleRate*3,sampleRate},{resources});
        try{
          const pcm=rendered.buffer.getChannelData(0);
          for(const [i,event] of scaled.entries()){
            const crossings=[];
            for(let j=event.frame+Math.round(sampleRate*0.08);j<event.releaseFrame;j++)
              if(pcm[j-1]<=0 && pcm[j]>0)crossings.push(j-1-pcm[j-1]/(pcm[j]-pcm[j-1]));
            if(crossings.length<20)throw new Error('No stable oscillator crossings');
            const {referenceHz,cents}=event.intent.pitch,measured=sampleRate*(crossings.length-1)/(crossings.at(-1)-crossings[0]);
            const midiNote=(packets[i*4+3]&65535)/512,wire=440*2**((midiNote-69)/12),expected=referenceHz*2**((cents-6900)/1200);
            result.push({sampleRate,cents,referenceHz,measured,wire,expected,hardware:false});
          }
        }finally{rendered.release();}
      }
      return result;
    }finally{await sink.dispose().completion;await resources.dispose().completion;}
  });
  expect(rows).toHaveLength(15);
  for(const row of rows){
    expect(Math.abs(1200*Math.log2(row.measured/row.expected))).toBeLessThan(0.1);
    expect(Math.abs(1200*Math.log2(row.wire/row.expected))).toBeLessThanOrEqual(100/1024+1e-8);
  }
  await testInfo.attach('controlled-pitch-comparison',{body:JSON.stringify(rows),contentType:'application/json'});
});

test('native physical MIDI retains captured tempo and speed changes, nominal Step and closed tick crops @boundary', async ({ page }, testInfo) => {
  test.setTimeout(180000); const armed = await armActualPhysicalClock(page, { action: true });
  await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, api = window.__PROCGEN_LANES__;
    studio.play(); api.pause(); api.step(24);
    studio.handlers.transport({ bpm: 175, speedMode: 'bpm', linked: true }); api.pause(); api.step(24); studio.transport.pause(); api.pause();
  });
  const pausedTick = await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex); await page.waitForTimeout(120);
  expect(await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBe(pausedTick);
  await page.locator('#procgenStep').click(); expect(await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBe(pausedTick + 1);
  await page.evaluate(() => { const studio = window.__PROCGEN_STUDIO__, api = window.__PROCGEN_LANES__; studio.handlers.transport({ bpm: 93, speedMode: 'game', linked: false, gameSpeed: 5 }); studio.play(); api.pause(); api.step(47); });
  const actual = await finishActualPhysicalClock(page, armed.takeId), full = await downloadActualPhysicalMidi(page), checked = assertCapturedClockMidi(actual, full);
  expect(new Set(actual.clock.timeline.epochs[0].segments.map(segment => segment.tickDurationMs)).size).toBeGreaterThanOrEqual(3);
  expect(actual.batches.find(batch => batch.tick === pausedTick + 1).tickDurationMs).toBeCloseTo(60 / (175 / 120), 8);
  const active = new Set(); let start = null;
  for (let index = 0; index < actual.intents.length - 1; index++) {
    const intent = actual.intents[index]; if (intent.kind === 'begin') active.add(intent.voiceId); else if (intent.kind === 'end') active.delete(intent.voiceId);
    if (!active.size && actual.intents[index + 1].scoreTime.simTick > intent.scoreTime.simTick + 1) { start = intent.scoreTime.simTick + 1; break; }
  }
  expect(start).not.toBeNull();
  expect(actual.intents.some(intent => intent.kind === 'begin' && intent.scoreTime.simTick > start)).toBe(true);
  const crop = page.getByRole('checkbox', { name: 'Crop physical take MIDI', includeHidden: true }); await revealWorkstationControl(page, crop); await crop.check();
  await page.getByRole('spinbutton', { name: 'Physical MIDI crop start tick', exact: true }).fill(String(start));
  await page.getByRole('spinbutton', { name: 'Physical MIDI crop end tick', exact: true }).fill(String(actual.tick));
  const cropped = await downloadActualPhysicalMidi(page), checkedCrop = assertCapturedClockMidi(actual, cropped);
  expect(cropped.filename).toContain('-ticks-' + start + '-' + actual.tick); expect(cropped.manifest.cropSelection.excludedIntents).toBeGreaterThan(0);
  const previous = await page.evaluate(() => window.__PROCGEN_STUDIO__.getExportState().artifact.artifactId), crossing = actual.intents.find(intent => intent.kind === 'begin' && intent.mappingId === 'clock-held-walk');
  expect(crossing).toBeTruthy(); expect(actual.intents.find(intent => intent.kind === 'end' && intent.voiceId === crossing.voiceId).scoreTime.simTick).toBeGreaterThan(crossing.scoreTime.simTick + 1);
  await revealWorkstationControl(page, crop); await page.getByRole('spinbutton', { name: 'Physical MIDI crop start tick', exact: true }).fill(String(crossing.scoreTime.simTick + 1));
  const invalid = page.getByRole('button', { name: 'Physical take MIDI1', exact: true, includeHidden: true }); await revealWorkstationControl(page, invalid); await invalid.click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getExportState().preparation)).toBeNull();
  const after = await page.evaluate(() => ({ artifact: window.__PROCGEN_STUDIO__.getExportState().artifact.artifactId, project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex }));
  expect(after.artifact).toBe(previous); expect(after.project).toBe(actual.project); expect(after.tick).toBe(actual.tick);
  const derive = page.getByRole('checkbox', { name: 'Derive pickups and releases at crop boundaries', includeHidden: true });
  await revealWorkstationControl(page, derive); await expect(derive).not.toBeChecked();
  await derive.check();
  const playable = await downloadActualPhysicalMidi(page);
  expect(playable.filename).toContain('-derived');
  expect(playable.manifest.derivedBoundary.pickups).toBeGreaterThan(0);
  expect(playable.manifest.lowering.begins).toBe(playable.manifest.lowering.ends);
  expect(playable.manifest.sourceCanonicalHash).toBe(cropped.manifest.sourceCanonicalHash);
  expect(playable.parsed.some(row => row.tick === 0 && (row.status & 0xf0) === 0x90)).toBe(true);
  await expect(derive).not.toBeChecked();
  await testInfo.attach('actual-physical-midi-clock-crop', { body: JSON.stringify({ actual, full: checked, cropped: checkedCrop, rejectedCrossingPreserved: after, scope: 'Ordinary unposed actors; native nominal Step and crop controls; public transport changes with controlled actual tick batches; native IndexedDB reopen and dedicated export worker; independent SMF reader. No external receiver or hardware.' }), contentType: 'application/json' });
});

test('native physical MIDI preserves distinct source intervals through a controlled 200ms catch-up wake @boundary', async ({ page }, testInfo) => {
  test.setTimeout(120000); const armed = await armActualPhysicalClock(page, { speed: 10 });
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.play(); window.__PROCGEN_LANES__.resume(); });
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBeGreaterThanOrEqual(48);
  const gap = await page.evaluate(() => { const started = performance.now(), before = window.__PROCGEN_LANES__.world.tickIndex; while (performance.now() - started < 200) { /* Controlled host task stall. */ } return { requestedMs: 200, observedMs: performance.now() - started, tickBefore: before, tickAfterTask: window.__PROCGEN_LANES__.world.tickIndex }; });
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBeGreaterThanOrEqual(96);
  const actual = await finishActualPhysicalClock(page, armed.takeId), file = await downloadActualPhysicalMidi(page), checked = assertCapturedClockMidi(actual, file);
  const groups = new Map(); for (const batch of actual.batches) { const group = groups.get(batch.hostEventTimeMs) || []; group.push(batch); groups.set(batch.hostEventTimeMs, group); }
  const catchUp = [...groups.values()].filter(group => group.length > 1).sort((a, b) => b.length - a.length)[0];
  expect(gap.tickAfterTask).toBe(gap.tickBefore); expect(catchUp?.length).toBeGreaterThan(1);
  expect(new Set(catchUp.map(batch => batch.sourceTimeMs)).size).toBe(catchUp.length);
  expect(file.manifest.timing.quantization.collapsedDistinctTimes).toBe(0);
  await testInfo.attach('actual-physical-midi-catch-up', { body: JSON.stringify({ actual, gap, catchUp, file: checked, scope: 'Actual desktop timing driver and runtime pump after one controlled200ms main-thread stall; shared host wake retains distinct committed tick score times. Not OS background/suspension or listening qualification.' }), contentType: 'application/json' });
});

test('native physical MIDI excludes a controlled 500ms suspended host gap and requires explicit resume @boundary', async ({ page }, testInfo) => {
  test.setTimeout(120000); const armed = await armActualPhysicalClock(page);
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.play(); window.__PROCGEN_LANES__.resume(); });
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBeGreaterThanOrEqual(24);
  const gap = await page.evaluate(() => { const started = performance.now(), before = window.__PROCGEN_LANES__.world.tickIndex; while (performance.now() - started < 500) { /* Controlled host task suspension. */ } return { requestedMs: 500, observedMs: performance.now() - started, tickBefore: before }; });
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.transport.getState().reason)).toBe('suspended');
  const halted = await page.evaluate(() => ({ state: window.__PROCGEN_STUDIO__.transport.getState(), tick: window.__PROCGEN_LANES__.world.tickIndex }));
  await page.waitForTimeout(100); expect(await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBe(halted.tick); expect(halted.tick).toBe(gap.tickBefore); expect(halted.state.lastDiscontinuity.source).toBe('host-wake-gap');
  await page.locator('#procgenPause').click();
  await page.evaluate(() => { const api = window.__PROCGEN_LANES__; api.pause(); api.step(Math.max(1, 96 - api.world.tickIndex)); });
  const actual = await finishActualPhysicalClock(page, armed.takeId), file = await downloadActualPhysicalMidi(page), checked = assertCapturedClockMidi(actual, file);
  expect(actual.inputs.some(input => input.payload.kind === 'transport-state' && input.payload.playing === false)).toBe(true);
  await testInfo.attach('actual-physical-midi-suspended-gap', { body: JSON.stringify({ actual, gap, halted, file: checked, scope: 'Controlled500ms main-thread host gap through the actual transport driver; stops before physics catch-up and resumes through native Play world. Source-score export excludes unadvanced wall time. No OS sleep/background claim.' }), contentType: 'application/json' });
});

test('native physical MIDI preserves external clock stop, loss and Continue boundaries without stale physical catch-up @boundary', async ({ page }, testInfo) => {
  test.setTimeout(150000); await installWebMidiStub(page); const armed = await armActualPhysicalClock(page, { external: true });
  const locked = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, api = window.__PROCGEN_LANES__, midi = window.__WEBMIDI_STUB__;
    midi.sendInput([0xfb]); api.resume();
    for (let index = 0; index < 16; index++) { midi.sendInput([0xf8]); await new Promise(resolve => setTimeout(resolve, 20)); }
    return { state: studio.transport.getState(), tick: api.world.tickIndex };
  });
  expect(locked.state.clockStatus).toBe('locked'); expect(locked.tick).toBeGreaterThan(armed.tick);
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.transport.getState().reason), { timeout: 5000 }).toBe('clock-lost');
  const lost = await page.evaluate(() => ({ state: window.__PROCGEN_STUDIO__.transport.getState(), tick: window.__PROCGEN_LANES__.world.tickIndex }));
  await page.waitForTimeout(100); expect(await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBe(lost.tick);
  const resumed = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, api = window.__PROCGEN_LANES__, midi = window.__WEBMIDI_STUB__; midi.sendInput([0xfb]); api.resume();
    for (let index = 0; index < 16; index++) { midi.sendInput([0xf8]); await new Promise(resolve => setTimeout(resolve, 24)); }
    midi.sendInput([0xfc]); return { state: studio.transport.getState(), tick: api.world.tickIndex };
  });
  expect(resumed.state.playing).toBe(false); expect(resumed.tick).toBeGreaterThan(lost.tick);
  await page.waitForTimeout(100); expect(await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBe(resumed.tick);
  await page.evaluate(() => { const studio = window.__PROCGEN_STUDIO__, api = window.__PROCGEN_LANES__; studio.handlers.transport({ clockSource: 'internal', bpm: 83 }); studio.play(); api.pause(); api.step(Math.max(1, 96 - api.world.tickIndex)); });
  const actual = await finishActualPhysicalClock(page, armed.takeId), file = await downloadActualPhysicalMidi(page), checked = assertCapturedClockMidi(actual, file);
  expect(actual.clock.timeline.epochs[0].segments.length).toBeGreaterThan(2);
  await testInfo.attach('actual-physical-midi-external-clock', { body: JSON.stringify({ actual, locked, lost, resumed, file: checked, scope: 'Controlled WebMIDI input port timestamps through actual MIDI parser/transport, native runtime, journal and dedicated export worker. Clock input is a declared stub; no physical MIDI device/receiver or listening claim.' }), contentType: 'application/json' });
});

test('native actual cohort generation transition exports separate captured MIDI epochs and reopens its source @boundary', async ({ page }, testInfo) => {
  test.setTimeout(180000); const armed = await armActualPhysicalClock(page, { generationFixture: true });
  const transition = await page.evaluate(() => {
    const studio = window.__PROCGEN_STUDIO__, api = window.__PROCGEN_LANES__; studio.play(); api.pause();
    const initial = api.world.generation; let steps = 0;
    while (api.world.generation === initial && steps < 384) { api.step(); steps++; }
    if (api.world.generation === initial) throw new Error('Natural bounded cohort cascade did not restart: ' + JSON.stringify(api.world.stall.snapshot(api.world.tickIndex)));
    const boundaryTick = api.world.tickIndex; api.step(96);
    return { initial, next: api.world.generation, boundaryTick, steps, sourceSetup: 'Controlled pre-take collision wall and declared stall thresholds; ordinary spawning, actions, cascade and restart; no actor posing or injected physical/semantic events.' };
  });
  const actual = await finishActualPhysicalClock(page, armed.takeId); expect(actual.batches.some(batch => batch.terminalGenerationTransition?.to === armed.generation + 1)).toBe(true);
  expect(actual.clock.timeline.epochs.length).toBeGreaterThanOrEqual(2);
  const first = assertCapturedClockMidi(actual, await downloadActualPhysicalMidi(page, { epochOrdinal: 1 })), second = assertCapturedClockMidi(actual, await downloadActualPhysicalMidi(page, { epochOrdinal: 2 }));
  expect(first.manifest.epochSelection.ordinal).toBe(1); expect(second.manifest.epochSelection.ordinal).toBe(2);
  expect(second.manifest.timing.origin.simTick).toBe(transition.boundaryTick); expect(second.manifest.timing.origin.beat).toBe(0);
  const replay = await page.evaluate(async () => { const studio = window.__PROCGEN_STUDIO__, world = window.__PROCGEN_LANES__.world, result = await studio.handlers.compareCausalTake(); return { receipt: result?.receipt || null, worldUnchanged: window.__PROCGEN_LANES__.world === world }; });
  expect(replay.receipt?.compatibilityMatch, JSON.stringify(replay.receipt)).toBe(true); expect(replay.worldUnchanged).toBe(true);
  await testInfo.attach('actual-generation-midi-epochs', { body: JSON.stringify({ actual, transition, files: [first, second], replay, scope: 'Native actual controlled-score cohort cascade and generation boundary, IndexedDB reopen, per-epoch chooser and dedicated export worker, independent SMF parsing and current-runtime compatibility comparison. No manually injected epochs, posed actors, exact-qualified or hardware claim.' }), contentType: 'application/json' });
});

test('native physical take MIDI revoice uses recorded clocks and independent melodic channels without live output @boundary', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  await page.addInitScript(() => {
    window.physicalMidiRequests = 0;
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => { window.physicalMidiRequests++; throw new Error('Unexpected MIDI permission request'); } });
  });
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=42&lanes=1');
  const startup = await pauseWorkstationWhenReady(page, { timeout: 45000, retryLoading: true });
  await testInfo.attach('midi-workstation-startup.json', { body: JSON.stringify(startup), contentType: 'application/json' });
  const before = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__;
    studio.dispatch({ type: 'procgen/physicalGraph', graph: { version: 1, revision: studio.getProject().procgen.physicalGraph.revision + 1,
      instruments: [{ id: 'midi-crossing', sourceKind: 'MotionCommitted', gateX: 40, crossingDirection: 'positive', pitchCents: 6012.34567,
        velocity01: 0.8, role: 'crossing', route: 'local' }] } });
    await studio.handlers.startCausalTake({ takeName: 'Actual physical MIDI revoice' });
    studio.play(); window.__PROCGEN_LANES__.pause(); window.__PROCGEN_LANES__.step(96); studio.transport.pause(); window.__PROCGEN_LANES__.pause();
    await studio.handlers.stopCausalTake();
    const state = studio.handlers.causalTakeState(); if (!state.last?.takeId) throw new Error('Physical take did not finalize.');
    const capturedBpm = studio.transport.getState().bpm; studio.transport.configure({ bpm: 17 });
    return { project: JSON.stringify(studio.getProject()), tick: window.__PROCGEN_LANES__.world.tickIndex, takeId: state.last.takeId, capturedBpm, uiBpm: studio.transport.getState().bpm };
  });
  const program = page.getByRole('spinbutton', { name: 'Physical take MIDI program', includeHidden: true }); await revealWorkstationControl(page, program); await program.fill('25');
  const exportButton = page.getByRole('button', { name: 'Physical take MIDI1', exact: true, includeHidden: true }); await revealWorkstationControl(page, exportButton);
  const downloading = page.waitForEvent('download'); await exportButton.click(); const download = await downloading, bytes = await readFile(await download.path()), parsed = parseSmf(bytes);
  const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(parsed.find(row => row.type === 1).data))), independent = new JZZ.MIDI.SMF(bytes);
  const notes = parsed.filter(row => (row.status & 0xf0) === 0x90);
  expect(notes.length).toBeGreaterThan(0); expect(manifest.takeId).toBe(before.takeId); expect(manifest.lowering.program).toBe(24);
  expect(manifest.lowering.evidence).toBe('new-midi1-revoice-not-submitted-output'); expect(manifest.timing.liveLatenessApplied).toBe(false);
  const tempoBytes = parsed.find(row => row.type === 0x51).data, initialTempo = tempoBytes[0] * 65536 + tempoBytes[1] * 256 + tempoBytes[2];
  expect(initialTempo).toBe(Math.round(60000000 / before.capturedBpm)); expect(initialTempo).not.toBe(Math.round(60000000 / before.uiBpm)); expect(manifest.lowering.losses.originalTimbreReplaced).toBe(true);
  expect(parsed.at(-1).tick).toBe(manifest.timing.endTick); expect(parsed.at(-1).tick).toBeGreaterThanOrEqual(notes.at(-1).tick);
  expect(Array.from(independent[0]).filter(row => (row[0] & 0xf0) === 0x90).map(row => row.tt)).toEqual(notes.map(row => row.tick));
  const after = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, before = studio.getExportState();
    const pending = studio.handlers.exportPhysicalTakeMidi(); studio.handlers.cancelExportDelivery(); await pending;
    await studio.handlers.exportPhysicalTakeMidi({ program: 999 });
    return { tick: window.__PROCGEN_LANES__.world.tickIndex, project: JSON.stringify(studio.getProject()), requests: window.physicalMidiRequests,
      preparationReceipt: before.preparationReceipt, previousRetained: before.artifact.artifactId === studio.getExportState().artifact.artifactId };
  });
  expect(after.tick).toBe(before.tick); expect(after.project).toBe(before.project); expect(after.requests).toBe(0); expect(after.previousRetained).toBe(true);
  expect(after.preparationReceipt.method).toBe('dedicated-worker'); expect(after.preparationReceipt.outputTransport.ownedTransferredBytes).toBe(bytes.length);
  const originalFile = await page.evaluate(() => window.__PROCGEN_STUDIO__.getExportState().artifact.artifactId);
  const allocation = page.getByRole('combobox', { name: 'Physical take MIDI allocation', includeHidden: true });
  await revealWorkstationControl(page, allocation); await allocation.selectOption('ci-mpe');
  await revealWorkstationControl(page, exportButton); await exportButton.click();
  await expect(page.locator('.studio-status')).toContainText('Bind a current single-group MIDI1 MPE Profile');
  expect(await page.evaluate(() => window.__PROCGEN_STUDIO__.getExportState().artifact.artifactId)).toBe(originalFile);
  await revealWorkstationControl(page, allocation); await allocation.selectOption('legacy-mpe');
  await revealWorkstationControl(page, exportButton);
  const legacyDownload = page.waitForEvent('download'); await exportButton.click();
  const legacyBytes = await readFile(await (await legacyDownload).path()), legacy = parseSmf(legacyBytes);
  const legacyManifest = JSON.parse(new TextDecoder().decode(new Uint8Array(legacy.find(row => row.type === 1).data)));
  expect(legacyManifest.takeId).toBe(manifest.takeId);
  expect(legacyManifest.sourceCanonicalHash).toBe(manifest.sourceCanonicalHash);
  expect(legacyManifest.lowering).toMatchObject({ manager: 1, capacity: 15, setup: 'lower-zone-rpn6' });
  const legacyNotes = Array.from(new JZZ.MIDI.SMF(legacyBytes)[0]).filter(row => row[0] >> 4 === 9);
  expect(legacyNotes.map(row => row.tt)).toEqual(notes.map(row => row.tick));
  expect(legacyNotes.every(row => (row[0] & 15) > 0)).toBe(true);
  expect(await page.evaluate(() => window.physicalMidiRequests)).toBe(0);
  const layout = page.getByRole('combobox', { name: 'Physical take MIDI file layout', includeHidden: true });
  await revealWorkstationControl(page, layout); await layout.selectOption('smf1');
  await revealWorkstationControl(page, exportButton);
  const separateDownload = page.waitForEvent('download'); await exportButton.click();
  const separate = await separateDownload;
  expect(separate.suggestedFilename()).toContain('smf1');
  const tracks = new JZZ.MIDI.SMF(await readFile(await separate.path()));
  expect(tracks.type).toBe(1); expect(tracks.length).toBe(2);
  expect(Array.from(tracks[0]).some(row => row[0] < 240)).toBe(false);
  expect(Array.from(tracks[0]).some(row => row.ff === 81)).toBe(true);
  expect(Array.from(tracks[1]).filter(row => row[0] >> 4 === 9).map(row => [row.tt, ...row]))
    .toEqual(legacyNotes.map(row => [row.tt, ...row]));
  for (const track of [tracks[0], tracks[1]]) expect(track[track.length - 1].tt).toBe(legacyManifest.timing.endTick);
  expect(await page.evaluate(() => window.physicalMidiRequests)).toBe(0);
  await testInfo.attach('actual-physical-take-midi-revoice', { body: JSON.stringify({ before, after, manifest, legacyManifest, independentReader: 'jzz-midi-smf@1.9.9/jzz@1.9.6',
    scope: 'Actual captured desktop physical phrase projected from verified semantic journal, captured clock, owned worker and MIDI1 revoice. Independent-channel and legacy MPE files only. No historical submitted trace, CI Profile receiver or physical playback qualification.' }), contentType: 'application/json' });
});
test('submitted native files retain the last prepared pair through replacement failure @boundary', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/fileformat.txt');
  await page.evaluate(async () => {
    const [{ createNativeMidiRoutes }, { createNativeMidiCaptureView }, { createResourceBudget }] = await Promise.all([
      import('/js/midi/native/NativeMidiRoutes.js'), import('/js/app/midi-ui/NativeMidiCaptureView.js'), import('/js/app/resources/ResourceBudget.js')
    ]);
    const budget = createResourceBudget(), routes = createNativeMidiRoutes({ resourceBudget: budget });
    const source = routes.outputCapture, boundary = 'empty-at-quiescent-boundary';
    source.start({ session: 1, grant: 3, outputId: 'synthetic', groupMask: 3, initialOwnedNotes: boundary, hostTimeMs: 0 });
    for (const [index, header] of [0x41933c00, 0x41833c00].entries()) {
      if (!source.record({ session: 1, grant: 3, execution: 2, nativeBatchId: 4, driverSequence: index + 1,
        kind: 'batch-packet', words: [header, 0x80000000], accepted: true, beginMonoUs: index * 500000, endMonoUs: index * 500000 + 1 }))
        throw new Error('Fixture capture refused');
    }
    source.stop({ finalOwnedNotes: boundary });
    const container = document.createElement('main'), status = document.createElement('p');
    document.body.replaceChildren(container, status);
    let group = 1;
    const view = createNativeMidiCaptureView({ document, container, routes, getGrant: () => 3, getGroup: () => group,
      onStatus: message => { status.textContent = message; } });
    window.nativeFileFixture = {
      choose(value) { group = value; view.render(); },
      async close() { view.dispose(); await routes.dispose(); return budget.diagnostics().accountedBytes; }
    };
  });
  const action = name => page.getByRole('button', { name, exact: true });
  const download = async name => {
    const pending = page.waitForEvent('download');
    await action(name).click();
    const file = await pending;
    return readFile(await file.path());
  };
  try {
    await page.getByText('Record submitted native output', { exact: true }).click();
    await action('Prepare submitted MIDI2 Clip').click();
    const clip = await download('Save prepared MIDI2 Clip');
    expect(new JZZ.MIDI.Clip(clip).player().durationMS()).toBeCloseTo(500, 2);
    await page.getByLabel('Submitted recording file format').selectOption('smf1');
    await page.evaluate(() => window.nativeFileFixture.choose(2));
    await action('Prepare submitted MIDI1 file').click();
    await expect(page.getByText(/outside the captured native grant/)).toBeVisible();
    expect((await download('Save prepared MIDI2 Clip')).equals(clip)).toBe(true);
    const manifest = JSON.parse((await download('Save Clip attribution and loss report')).toString());
    expect(manifest.clipSha256).toBe(createHash('sha256').update(clip).digest('hex'));
    await page.evaluate(() => window.nativeFileFixture.choose(1));
    await action('Prepare submitted MIDI1 file').click();
    const smf = await download('Save prepared MIDI1 file');
    expect(new JZZ.MIDI.SMF(smf).type).toBe(1);
    const next = JSON.parse((await download('Save Clip attribution and loss report')).toString());
    expect(next.smfSha256).toBe(createHash('sha256').update(smf).digest('hex'));
    expect(next.captureId).toBe(manifest.captureId);
  } finally { expect(await page.evaluate(() => window.nativeFileFixture.close())).toBe(0); }
});

test('native captured epoch chooser exports one closed score origin and cancels without replacing its prior file @boundary', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  await page.goto('/dist/browser/procgen.html?e2e=1&workstation=1&seed=42&lanes=1');
  const startup = await pauseWorkstationWhenReady(page, { timeout: 45000, retryLoading: true });
  await testInfo.attach('midi-workstation-startup.json', { body: JSON.stringify(startup), contentType: 'application/json' });
  const fixture = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__;
    const load = relative => import(new URL(relative, window.location.href).href);
    const [{ createProcgenSessionStorage }, { createProcgenCausalJournal }, { createCausalTakeRecorder }, { createProcgenPhysicalScoreClock }, { createResourceBudget }] = await Promise.all([
      load('js/app/procgen/workstation/ProcgenSessionStorage.js'), load('js/app/procgen/workstation/ProcgenCausalJournal.js'), load('js/app/procgen/workstation/CausalTake.js'),
      load('js/app/procgen/workstation/ProcgenPhysicalScoreClock.js'), load('js/app/resources/ResourceBudget.js')]);
    const clock = createProcgenPhysicalScoreClock(), journal = createProcgenCausalJournal({ storage: createProcgenSessionStorage(indexedDB), resourceBudget: createResourceBudget() });
    clock.observe({ version: 1, worldId: 'epoch-fixture', generation: 1, tick: 0, sourceTimeMs: 0, tickDurationMs: 60 }, { bpm: 120 });
    const takeId = 'native-epoch-fixture', recorder = await createCausalTakeRecorder({ journal, takeId, documentId: 'epoch-fixture', sourceVersions: { source: 1 },
      mapping: { version: 1, revision: 1, instruments: [] }, initialCheckpoint: { tick: 0 }, boundaryState: { sourceTimeMs: 0, voices: [], timeline: clock.snapshot() } });
    let milliseconds = 0;
    for (let tick = 1; tick <= 12; tick++) {
      const generation = tick <= 5 ? 1 : 2, duration = tick <= 5 ? 60 : 30; milliseconds += duration;
      clock.observe({ version: 1, worldId: 'epoch-fixture', generation, tick, sourceTimeMs: milliseconds, tickDurationMs: duration }, { bpm: generation === 1 ? 120 : 90 });
      const kind = [2, 8].includes(tick) ? 'begin' : [4, 10].includes(tick) ? 'end' : null;
      const intents = kind ? [{ version: 1, kind, worldId: 'epoch-fixture', generation, batchId: 'epoch-batch-' + tick, intentId: 'epoch-intent-' + tick, voiceId: 'voice-' + generation,
        onsetId: 'voice-' + generation, laneId: 0, sourceEventIds: ['fact-' + tick], causalSequence: tick, pitch: { cents: generation === 1 ? 6000 : 6700, referenceHz: 440 }, velocity01: 0.75, expression: {},
        scoreTime: { ...clock.map({ simTick: tick }), sourceTimeMs: milliseconds } }] : [];
      recorder.recordCommittedBatch({ batch: { version: 1, worldId: 'epoch-fixture', generation, tick, batchId: 'epoch-batch-' + tick, facts: [], completeness: { status: 'complete', dropped: 0 },
        ...(tick === 5 ? { terminalGenerationTransition: { from: 1, to: 2, reason: 'fixture-generation-boundary' } } : {}) }, intents });
      if (tick === 5) clock.observe({ version: 1, worldId: 'epoch-fixture', generation: 2, tick, sourceTimeMs: milliseconds, tickDurationMs: 30 }, { bpm: 90 });
    }
    await recorder.stop({ boundaryState: { sourceTimeMs: milliseconds, voices: [], timeline: clock.snapshot() } });
    await studio.handlers.browseCausalTakes('first'); if (await studio.handlers.selectCausalTake(takeId) !== takeId) throw new Error('Stored epoch fixture was not selected.');
    return { takeId, tick: window.__PROCGEN_LANES__.world.tickIndex, project: JSON.stringify(studio.getProject()) };
  });
  const exportButton = page.getByRole('button', { name: 'Physical take MIDI1', exact: true, includeHidden: true }); await revealWorkstationControl(page, exportButton); await exportButton.click();
  const field = page.locator('.studio-midi-export-routes'); await expect(field.getByText('Choose captured clock epoch', { exact: true })).toBeVisible();
  const downloading = page.waitForEvent('download'); await field.getByRole('button', { name: /^Prepare clock epoch 2/ }).click();
  const download = await downloading, bytes = await readFile(await download.path()), parsed = parseSmf(bytes), manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(parsed.find(row => row.type === 1).data)));
  expect(download.suggestedFilename()).toContain('-epoch-2'); expect(manifest.epochSelection).toMatchObject({ ordinal: 2, available: 2, selectedIntents: 2, excludedIntents: 2 });
  expect(manifest.timing.origin.simTick).toBe(5); expect(manifest.timing.end.simTick).toBe(12);
  expect(parsed.filter(row => (row.status & 0xf0) === 0x90).map(row => row.data[0])).toEqual([67]);
  const previous = await page.evaluate(() => window.__PROCGEN_STUDIO__.getExportState().artifact.artifactId);
  await revealWorkstationControl(page, exportButton); await exportButton.click(); await expect(field.getByRole('button', { name: 'Cancel clock epoch choice', exact: true })).toBeVisible();
  await field.getByRole('button', { name: 'Cancel clock epoch choice', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getExportState().preparation)).toBeNull();
  const after = await page.evaluate(() => ({ artifact: window.__PROCGEN_STUDIO__.getExportState().artifact.artifactId, tick: window.__PROCGEN_LANES__.world.tickIndex, project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()) }));
  expect(after.artifact).toBe(previous); expect(after.tick).toBe(fixture.tick); expect(after.project).toBe(fixture.project);
  await testInfo.attach('captured-clock-epoch-midi-choice', { body: JSON.stringify({ fixture, after, manifest,
    scope: 'Controlled captured-clock/semantic fixture through native IndexedDB journal, owned worker and desktop epoch chooser. No actual generation-transition physics, receiver or hardware qualification.' }), contentType: 'application/json' });
});
