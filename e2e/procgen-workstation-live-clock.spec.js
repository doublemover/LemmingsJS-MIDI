import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { installWebMidiStub } from './helpers/webmidiStub.js';
import { useWorkstationControl } from './helpers/workstationChrome.js';
import { armActualPhysicalClock, finishActualPhysicalClock, downloadActualPhysicalMidi, assertCapturedClockMidi } from './helpers/physicalMidiClock.js';

test.beforeAll(async () => { await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) }); });

async function installLiveObservation(page) {
  await installWebMidiStub(page, { trackOutput: true, trackOutputTimestamps: true });
  await page.addInitScript(() => {
    window.__liveClockAudioOpens = 0; window.__liveClockPeak = 0; window.__liveClockNonfinite = false;
    window.__observePhysicalLiveClock = true;
    const Context = window.AudioContext, connect = window.AudioNode.prototype.connect, analysers = [];
    window.AudioContext = class extends Context { constructor(options) { super(options); window.__liveClockAudioOpens++; } };
    window.AudioNode.prototype.connect = function(destination, ...args) {
      const result = connect.call(this, destination, ...args);
      if (destination instanceof window.AudioDestinationNode && analysers.length < 4) { const analyser = this.context.createAnalyser(); analyser.fftSize = 2048; connect.call(this, analyser); analysers.push(analyser); }
      return result;
    };
    const samples = new Float32Array(2048);
    const observe = () => {
      for (const analyser of analysers) { analyser.getFloatTimeDomainData(samples); for (const sample of samples) { if (!Number.isFinite(sample)) window.__liveClockNonfinite = true; else window.__liveClockPeak = Math.max(window.__liveClockPeak, Math.abs(sample)); } }
      requestAnimationFrame(observe);
    };
    requestAnimationFrame(observe);
  });
}

async function enableLiveOutput(page, backend) {
  if (backend === 'midi') {
    await useWorkstationControl(page, page.locator('#procgenOutput'), {}, 'selectOption', 'midi');
    if (await page.locator('#procgenMidiDevice option[value="pw-output-1"]').count() === 0) await page.locator('#procgenListen').click();
    await useWorkstationControl(page, page.locator('#procgenMidiDevice'), {}, 'selectOption', 'pw-output-1');
  }
  await page.locator('#procgenListen').click(); await expect(page.locator('#procgenListen')).toHaveAttribute('aria-pressed', 'true');
}

async function advanceLive(page, target, journey) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let observed;
    await expect.poll(async () => {
      observed = await page.evaluate(() => ({ tick: window.__PROCGEN_LANES__.world.tickIndex, transport: window.__PROCGEN_STUDIO__.transport.getState() }));
      return observed.tick >= target || !observed.transport.playing && observed.transport.reason === 'suspended' && observed.transport.lastDiscontinuity?.source === 'host-wake-gap';
    }, { timeout: 15000, intervals: [20, 40, 80] }).toBe(true);
    if (observed.tick >= target) return;
    expect(attempt, JSON.stringify(observed)).toBeLessThan(2);
    journey.incidentalHostGaps ||= []; journey.incidentalHostGaps.push(observed);
    await page.waitForTimeout(100); expect(await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBe(observed.tick);
    await startLive(page);
  }
}
async function startLive(page) { await page.getByRole('button', { name: 'Play world', exact: true }).click(); }

async function externalPulses(page, count, interval, { stop = false } = {}) {
  return page.evaluate(async ({ count, interval, stop }) => {
    const midi = window.__WEBMIDI_STUB__, api = window.__PROCGEN_LANES__; midi.sendInput([0xfb]); api.resume();
    for (let index = 0; index < count; index++) { midi.sendInput([0xf8]); await new Promise(resolve => setTimeout(resolve, interval)); }
    if (stop) midi.sendInput([0xfc]);
    return { state: window.__PROCGEN_STUDIO__.transport.getState(), tick: api.world.tickIndex };
  }, { count, interval, stop });
}

function assertLiveFrames(actual, backend) {
  const byIntent = new Map(actual.intents.map(intent => [intent.intentId, intent])), byBatch = new Map(actual.batches.map(batch => [batch.batchId, batch]));
  const sink = backend === 'audio' ? 'physical-browser-audio' : 'physical-midi:local';
  const timed = actual.outcomes.filter(outcome => outcome.sinkId === sink && Number.isSafeInteger(outcome.sourceTargetFrame));
  expect(timed.length).toBeGreaterThan(0); let checked = 0, lateAttacks = 0, repairedReleases = 0;
  const admittedBegins = new Set(), degradedBegins = new Set();
  for (const outcome of timed) {
    expect(outcome.targetTimeDomain).toBe(backend === 'audio' ? 'audio-sample-frames' : 'performance-microseconds');
    const intent = byIntent.get(outcome.intentId), batch = byBatch.get(outcome.batchId); expect(intent).toBeTruthy(); expect(batch).toBeTruthy();
    const anchor = backend === 'audio' ? batch.audioAnchor : batch.midiAnchor; expect(anchor).toBeTruthy();
    expect(intent.scoreTime.epoch).toBe(anchor.scoreEpoch);
    const host = anchor.hostMs + (intent.scoreTime.beat - anchor.beat) * 60000 / anchor.bpm;
    const expected = backend === 'audio' ? Math.round((anchor.contextSeconds + (host + anchor.presentationDelayMs - anchor.correlationHostMs) / 1000) * anchor.sampleRate) : Math.round(host * 1000);
    expect(outcome.sourceTargetFrame).toBe(expected); checked++;
    if (intent.kind === 'begin' && ['accepted', 'degraded'].includes(outcome.status)) {
      admittedBegins.add(intent.intentId); expect(outcome.targetFrame).toBe(outcome.sourceTargetFrame); expect(outcome.repair).toBeNull();
      if (outcome.status === 'degraded') {
        degradedBegins.add(intent.intentId); expect(backend).toBe('midi');
        const loss = outcome.losses?.find(loss => loss.kind === 'midi1-semitone-quantization');
        expect(loss).toBeTruthy(); expect(loss.requestedCents).toBe(intent.pitch.cents); expect(loss.representedCents).toBe(Math.round(intent.pitch.cents / 100) * 100);
      }
    }
    if (outcome.reason === 'late-attack') { lateAttacks++; expect(intent.kind).toBe('begin'); expect(outcome.status).toBe('rejected'); }
    if (outcome.repair) { expect(intent.kind).toBe('end'); expect(outcome.repair).toBe('late-release'); expect(outcome.targetFrame).toBeGreaterThanOrEqual(outcome.sourceTargetFrame); repairedReleases++; }
  }
  expect(admittedBegins.size).toBeGreaterThan(0);
  return { sink, checked, admittedBegins: admittedBegins.size, degradedBegins: degradedBegins.size, lateAttacks, repairedReleases, timeDomain: backend === 'audio' ? 'audio-sample-frames' : 'performance-microseconds' };
}

for (const backend of ['audio', 'midi']) for (const scenario of ['rates-pause-step', 'catch-up', 'host-gap', 'external-clock', 'generation']) test('native ' + backend + ' preserves original physical clocks through ' + scenario + ' @boundary', { tag: ['@boundary', '@workstation-physical-music'] }, async ({ page }, testInfo) => {
  test.setTimeout(90000); page.setDefaultTimeout(15000); await installLiveObservation(page);
  const armed = await armActualPhysicalClock(page, { external: scenario === 'external-clock', speed: 3, generationFixture: scenario === 'generation' });
  await enableLiveOutput(page, backend); const setupRequests = await page.evaluate(() => window.__WEBMIDI_STUB__.metrics().requests), journey = { scenario, backend, setupRequests };
  if (scenario === 'external-clock') {
    journey.locked = await externalPulses(page, 16, 20); expect(journey.locked.state.clockStatus).toBe('locked');
    await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.transport.getState().reason), { timeout: 5000 }).toBe('clock-lost');
    journey.lost = await page.evaluate(() => ({ state: window.__PROCGEN_STUDIO__.transport.getState(), tick: window.__PROCGEN_LANES__.world.tickIndex }));
    await page.waitForTimeout(100); expect(await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBe(journey.lost.tick);
    journey.continued = await externalPulses(page, 16, 24, { stop: true }); expect(journey.continued.state.playing).toBe(false); expect(journey.continued.tick).toBeGreaterThan(journey.lost.tick);
    await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.transport({ clockSource: 'internal', bpm: 83 })); await startLive(page); await advanceLive(page, 110, journey);
  } else {
    await startLive(page); await advanceLive(page, 24, journey);
    if (scenario === 'catch-up') {
      journey.positiveControl = await page.evaluate(() => {
        const source = window.__PROCGEN_STUDIO__.getPhysicalOutputDiagnostics(), world = window.__PROCGEN_LANES__.world;
        return { speed: 3, observedTickDurationMs: window.__physicalClockBatches.at(-1)?.tickDurationMs, tick: world.tickIndex, generation: world.generation, accepted: source.accepted, degraded: source.degraded, rejected: source.rejected,
          observedPcmPeak: window.__liveClockPeak, scope: 'ordinary-source-playback-before-accelerated-catch-up;not-ten-times-realtime-capacity' };
      });
      expect(journey.positiveControl.observedTickDurationMs).toBe(20);
      expect(journey.positiveControl.accepted + journey.positiveControl.degraded).toBeGreaterThan(0);
      await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.transport({ speedMode: 'game', linked: false, gameSpeed: 10 }));
      journey.catchUpStartTick = await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex);
      await advanceLive(page, journey.catchUpStartTick + 48, journey);
      journey.catchUpTickDurationMs = await page.evaluate(() => window.__physicalClockBatches.at(-1)?.tickDurationMs); expect(journey.catchUpTickDurationMs).toBe(6);
    }
    if (scenario === 'rates-pause-step') {
      await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.transport({ bpm: 175, speedMode: 'bpm', linked: true })); await advanceLive(page, 48, journey);
      await page.getByRole('button', { name: 'Pause world', exact: true }).click(); journey.pausedTick = await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex);
      await page.waitForTimeout(100); expect(await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBe(journey.pausedTick);
      await page.locator('#procgenStep').click(); expect(await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBe(journey.pausedTick + 1);
      await page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.transport({ bpm: 93, speedMode: 'game', linked: false, gameSpeed: 5 })); await startLive(page); await advanceLive(page, 110, journey);
    } else if (scenario === 'catch-up' || scenario === 'host-gap') {
      journey.gap = await page.evaluate(milliseconds => { const started = performance.now(), before = window.__PROCGEN_LANES__.world.tickIndex; while (performance.now() - started < milliseconds) { /* Controlled host stall. */ } return { requestedMs: milliseconds, observedMs: performance.now() - started, before, afterTask: window.__PROCGEN_LANES__.world.tickIndex }; }, scenario === 'catch-up' ? 200 : 500);
      expect(journey.gap.afterTask).toBe(journey.gap.before);
      if (scenario === 'host-gap') {
        await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.transport.getState().reason)).toBe('suspended');
        expect(await page.evaluate(() => window.__PROCGEN_LANES__.world.tickIndex)).toBe(journey.gap.before); await startLive(page);
      }
      await advanceLive(page, 110, journey);
    } else {
      await expect.poll(() => page.evaluate(() => window.__PROCGEN_LANES__.world.generation), { timeout: 15000 }).toBeGreaterThan(armed.generation);
      journey.boundary = await page.evaluate(() => ({ generation: window.__PROCGEN_LANES__.world.generation, tick: window.__PROCGEN_LANES__.world.generationStartTick }));
      await advanceLive(page, journey.boundary.tick + 96, journey);
    }
  }
  if (backend === 'midi') await expect.poll(() => page.evaluate(() => window.__WEBMIDI_STUB__.metrics().messages.filter(message => (message.bytes[0] & 0xf0) === 0x90 && message.bytes[2]).length), { timeout: 15000, intervals: [10, 20, 40] }).toBeGreaterThan(0);
  const beforeFinalization = await page.evaluate(() => ({ diagnostics: window.__PROCGEN_STUDIO__.getPhysicalOutputDiagnostics(), peak: window.__liveClockPeak, nonfinite: window.__liveClockNonfinite, opens: window.__liveClockAudioOpens, midi: window.__WEBMIDI_STUB__.metrics() }));
  const actual = await finishActualPhysicalClock(page, armed.takeId);
  const live = await page.evaluate(() => ({ diagnostics: window.__PROCGEN_STUDIO__.getPhysicalOutputDiagnostics(), peak: window.__liveClockPeak, nonfinite: window.__liveClockNonfinite, opens: window.__liveClockAudioOpens, midi: window.__WEBMIDI_STUB__.metrics() }));
  await testInfo.attach('native-live-clock-observation-' + backend + '-' + scenario, { body: JSON.stringify({ journey, actual, beforeFinalization, live }), contentType: 'application/json' });
  await page.locator('#procgenPanic').click(); await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getPlaybackState().activeNotes)).toBe(0);
  const stopped = await page.evaluate(() => window.__PROCGEN_STUDIO__.getPhysicalOutputDiagnostics());
  const frames = assertLiveFrames(actual, backend);
  const standardMidi = stopped.externalOutputs.filter(output => Object.hasOwn(output, 'ownedVoices')), nativeMidi = stopped.externalOutputs.filter(output => !Object.hasOwn(output, 'ownedVoices'));
  expect(standardMidi).toHaveLength(1); expect(standardMidi[0].ownedVoices).toBe(0);
  expect(nativeMidi.length).toBeGreaterThan(0); for (const output of nativeMidi) expect(output).toMatchObject({ enabled: false, executions: 0, queue: { pendingBatches: 0, pendingWords: 0, pendingJobs: 0 } });
  if (backend === 'audio') { expect(live.opens).toBe(1); expect(live.nonfinite).toBe(false); expect(live.peak).toBeGreaterThan(1e-8); expect(live.midi.requests).toBe(scenario === 'external-clock' ? 1 : 0); }
  else { expect(live.opens).toBe(0); expect(live.midi.requests).toBe(setupRequests); expect(setupRequests).toBeGreaterThan(0); expect(setupRequests).toBeLessThanOrEqual(scenario === 'external-clock' ? 2 : 1); const notes = live.midi.messages.filter(message => (message.bytes[0] & 0xf0) === 0x90 && message.bytes[2]); expect(notes.length).toBeGreaterThan(0); expect(notes.every(message => Number.isFinite(message.requestedTimestampMs))).toBe(true); }
  if (scenario === 'catch-up') {
    const groups = new Map(), batches = actual.batches.filter(batch => batch.tick > journey.catchUpStartTick), ids = new Set(batches.map(batch => batch.batchId));
    for (const batch of batches) groups.set(batch.hostEventTimeMs, (groups.get(batch.hostEventTimeMs) || 0) + 1);
    expect(Math.max(...groups.values())).toBeGreaterThan(1);
    const outcomes = actual.outcomes.filter(outcome => ids.has(outcome.batchId) && outcome.sinkId === frames.sink && Number.isSafeInteger(outcome.sourceTargetFrame));
    expect(outcomes.length).toBeGreaterThan(0);
    journey.acceleratedOutcomes = { timed: outcomes.length, admitted: outcomes.filter(outcome => ['accepted', 'degraded'].includes(outcome.status)).length,
      lateAttacks: outcomes.filter(outcome => outcome.reason === 'late-attack').length, profile: 'original-targets-even-when-all-accelerated-attacks-are-late' };
  }
  await testInfo.attach('native-live-clock-' + backend + '-' + scenario, { body: JSON.stringify({ journey, frames, stopped, viewport: page.viewportSize(), scope: 'Actual desktop runtime/owned local audio or declared WebMIDI output stub; independently recomputed original sink targets, strict lateness and terminal ownership. Catch-up includes a declared3x ordinary playback positive control before the10x phase; accelerated original targets and late rejections remain measured, with no10x realtime-capacity claim. Internal PCM and API submissions only; no receiver, OS suspension or acoustic qualification.' }), contentType: 'application/json' });
});

test('a live installed scene retains its physical roots across audio, two revoices, MIDI and archive reopen @boundary', { tag: ['@boundary', '@workstation-physical-music'] }, async ({ page }, testInfo) => {
  test.setTimeout(150000);
  await installLiveObservation(page);
  const armed = await armActualPhysicalClock(page, { speed: 1 });
  const before = await page.evaluate(() => ({ output: window.__PROCGEN_STUDIO__.getPlaybackState().enabled, midi: window.__WEBMIDI_STUB__.metrics().requests }));
  expect(before).toEqual({ output: false, midi: 0 });
  const journey = {};
  await enableLiveOutput(page, 'audio'); await startLive(page); await advanceLive(page, 48, journey);
  const actual = await finishActualPhysicalClock(page, armed.takeId);
  const frames = assertLiveFrames(actual, 'audio');
  expect(frames.admittedBegins).toBeGreaterThan(0);
  await page.locator('#procgenPanic').click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getPlaybackState().activeNotes)).toBe(0);
  const file = await downloadActualPhysicalMidi(page), midi = assertCapturedClockMidi(actual, file);
  const result = await page.evaluate(async id => {
    const root = new URL('./js/app/procgen/workstation/', location.href);
    const [{ createProcgenSessionStorage }, { createProcgenCausalJournal }, { querySoundOnlyRevoice },
      { prepareCausalTakeArchive, inspectCausalTakeArchive }] = await Promise.all(['ProcgenSessionStorage','ProcgenCausalJournal','CausalTake','CausalTakeArchive']
      .map(name => import(new URL(name + '.js', root))));
    const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))))
      .map(byte => byte.toString(16).padStart(2, '0')).join('');
    const storage = createProcgenSessionStorage(), journal = createProcgenCausalJournal({ storage });
    try {
      const manifest = await journal.openTake(id);
      const read = patch => querySoundOnlyRevoice({ journal, takeId: id, soundPatch: { id: patch }, executionEpoch: 'review:' + patch });
      const first = await read('worklet-sine'), second = await read('worklet-pluck');
      const source = await journal.query({ takeId: id, limit: 4096 });
      if (source.nextSequence != null || first.nextSequence != null || second.nextSequence != null) throw new Error('Incomplete bounded source page');
      const batches = source.records.filter(record => record.kind === 'physical-batch').map(record => record.payload);
      const roots = new Map(batches.flatMap(batch => batch.facts.map(fact => [fact.eventId, fact])));
      const starts = first.intents.filter(intent => intent.kind === 'begin');
      const unrooted = starts.filter(intent => !intent.sourceEventIds.some(key => {
        const fact = roots.get(key); return fact?.kind === 'MotionCommitted' && fact.actorId === intent.actorId;
      }));
      const { artifact } = await prepareCausalTakeArchive({ journal, storage, takeId: id });
      let inspection;
      try {
        const lease = artifact.borrow();
        try { inspection = await inspectCausalTakeArchive(lease.openChunks()); }
        finally { lease.release(); }
      } finally { artifact.discard(); }
      const current = await journal.verify(id), studio = window.__PROCGEN_STUDIO__, reopened = await studio.handlers.inspectLastCausalTake();
      return { takeId: id, sourceVersions: manifest.sourceVersions, canonicalHash: current.canonicalHash, sourceStatus: current.status,
        physicalHash: await digest(batches), intents: await digest(first.intents), alternate: await digest(second.intents), onsets: starts.length, unrooted: unrooted.length,
        revoices: [first, second].map(value => ({ epoch: value.executionEpoch, hash: value.sourceCanonicalHash, complete: value.sourceComplete })),
        inspection, reopened, currentTick: window.__PROCGEN_LANES__.world.tickIndex, playing: studio.transport.getState().playing,
        notes: studio.getPlaybackState().activeNotes, midiRequests: window.__WEBMIDI_STUB__.metrics().requests,
        peak: window.__liveClockPeak, nonfinite: window.__liveClockNonfinite };
    } finally { journal.dispose?.(); storage.close(); }
  }, armed.takeId);
  await testInfo.attach('physical-performance-chain.json', { body: JSON.stringify({ ...result, frames, midi, journey,
    midiHash: createHash('sha256').update(file.bytes).digest('hex'), scope: 'Installed world, observed music roots, sink admission and aggregate digital peak. No per-voice acoustic attribution. Hardware unrun.' }), contentType: 'application/json' });
  expect(result).toMatchObject({ canonicalHash: actual.canonicalHash, sourceStatus: 'complete', unrooted: 0, notes: 0, playing: false,
    midiRequests: 0, nonfinite: false, currentTick: actual.tick, reopened: { takeId: armed.takeId, paused: true, status: 'complete' },
    inspection: { complete: true, canonicalHash: actual.canonicalHash, inspection: { paused: true, hardware: false, recording: false, thru: false } } });
  expect(result.intents).toBe(result.alternate); expect(result.onsets).toBe(actual.intents.filter(intent => intent.kind === 'begin').length);
  expect(result.onsets).toBeGreaterThan(0); expect(result.peak).toBeGreaterThan(1e-8);
  expect(result.revoices[0].epoch).not.toBe(result.revoices[1].epoch);
  for (const value of result.revoices) expect(value).toMatchObject({ complete: true, hash: actual.canonicalHash });
});
