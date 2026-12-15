import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';
import { armActualPhysicalClock } from './helpers/physicalMidiClock.js';
import { revealWorkstationControl } from './helpers/workstationChrome.js';

test('the running master WAV preserves a calibrated stereo phrase at the post-protection tap @boundary', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1080 }); await page.goto('/README.md');
  const result = await page.evaluate(async () => {
    const { BrowserNotePreview } = await import('/js/app/midi-ui/browserNotePreview.js');
    const { createOwnedMasterCapture } = await import('/js/app/midi-ui/OwnedMasterCapture.js');
    const { createResourceBudget } = await import('/js/app/resources/ResourceBudget.js');
    const resourceBudget = createResourceBudget(), preview = new BrowserNotePreview({ resourceBudget, performanceCoordinator: null });
    const capture = createOwnedMasterCapture({ preview, resourceBudget });
    let receipt;
    try {
      if (!await preview.enable()) throw new Error(preview.getState().message);
      const ctx = preview.getAudioContext(), rate = ctx.sampleRate;
      const source = ctx.createBufferSource(), phrase = ctx.createBuffer(2, 2048, rate);
      for (let channel = 0; channel < 2; channel++) {
        const samples = phrase.getChannelData(channel);
        samples[0] = channel ? -0.25 : 0.5;
        for (let i = 256; i < samples.length; i++) samples[i] = 0.125 * Math.sin(2 * Math.PI * i / (channel ? 32 : 64));
      }
      // Drive the unity region of the actual ceiling to isolate the tap from upstream compressor makeup.
      source.buffer = phrase; source.connect(preview._limiter);
      const origin = Math.ceil((ctx.currentTime + 0.75) * rate), onset = origin + 512;
      await capture.start({ seconds: 0.5, targetStartFrame: origin });
      source.start(onset / rate);
      const deadline = performance.now() + 8000;
      while (!capture.state().manifest && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
      source.disconnect();
      const { state, artifact, manifest } = capture.state();
      if (state !== 'ready') throw new Error('Missing complete tap PCM ' + JSON.stringify(manifest));
      const reader = artifact.borrow(), chunks = [];
      try { for await (const chunk of reader.openChunks()) chunks.push(chunk); }
      finally { reader.release(); await reader.settlement; }
      const pcm = await ctx.decodeAudioData(await new Blob(chunks).arrayBuffer());
      let maxError = 0;
      for (let channel = 0; channel < 2; channel++) {
        const decoded = pcm.getChannelData(channel), expected = phrase.getChannelData(channel);
        for (let i = 0; i < decoded.length; i++) {
          const at = manifest.sourceStartFrame + i - onset;
          maxError = Math.max(maxError, Math.abs(decoded[i] - (expected[at] ?? 0)));
        }
      }
      receipt = { maxError, frames: pcm.length, channels: pcm.numberOfChannels, rate, origin,
        sourceStartFrame: manifest.sourceStartFrame, tap: manifest.tap, microphone: manifest.microphone };
    } finally {
      await capture.dispose().completion; capture.discard(); await preview.dispose();
    }
    return { ...receipt, remainingBytes: resourceBudget.diagnostics().accountedBytes };
  });
  await testInfo.attach('post-protection-master.json', { contentType: 'application/json', body: JSON.stringify(result) });
  expect(result).toMatchObject({ channels: 2, frames: Math.ceil(result.rate / 2), sourceStartFrame: result.origin,
    tap: 'post-protection-shared-browser-master', microphone: false, remainingBytes: 0 });
  expect(result.maxError).toBeLessThan(0.00001);
});

test('signal-rate sidechain worklets match offline detector and mapping through delay, mute and epoch changes @boundary', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1080 }); await page.goto('/README.md');
  const records = await page.evaluate(async () => {
    const { EnvelopeFollowerKernel } = await import('/js/app/midi-ui/worklet/EnvelopeFollowerKernel.js');
    const { EnvelopeMappingKernel } = await import('/js/app/midi-ui/worklet/EnvelopeMappingKernel.js');
    const measurements = [];
    for (const sampleRate of [44100, 48000, 96000]) {
      const delay = 256, length = 16384, ctx = new globalThis.OfflineAudioContext(5, length, sampleRate);
      await ctx.audioWorklet.addModule('/js/app/midi-ui/worklet/SidechainProcessors.js');
      const donor = ctx.createBufferSource(), buffer = ctx.createBuffer(2, 4096, sampleRate);
      for (const channel of [0, 1]) {
        const data = buffer.getChannelData(channel); data.fill(channel ? -0.8 : 0.8); data.fill(0, 1024, 2048);
      }
      donor.buffer = buffer;
      const lag = ctx.createDelay(1); lag.channelCount = 2; lag.channelCountMode = 'explicit'; lag.delayTime.value = delay / sampleRate; donor.connect(lag);
      const params = { kind: 'rms', windowFrames: 31, attackSeconds: 0.002, releaseSeconds: 0.01, stereoLink: 'mean-power' };
      const node = (name, parameters, channels) => new globalThis.AudioWorkletNode(ctx, name, {
        channelCount: channels, channelCountMode: 'explicit', outputChannelCount: [1], processorOptions: { parameters, sourceEpoch: 7 }
      });
      const detector = node('lemmings-envelope-follower-v1', params, 2), retired = node('lemmings-envelope-follower-v1', params, 2);
      const ready = target => new Promise((resolve, reject) => {
        target.onprocessorerror = () => reject(new Error('Detector worklet failed'));
        target.port.onmessage = event => { if (event.data.type === 'ready') resolve(); };
      });
      await Promise.all([ready(detector), ready(retired)]);
      lag.connect(detector); lag.connect(retired);
      detector.port.postMessage({ type: 'source-status', sourceEpoch: 6, present: false });
      retired.port.postMessage({ type: 'source-status', sourceEpoch: 7, present: false });
      const merger = ctx.createChannelMerger(5), targets = [], split = ctx.createChannelSplitter(2);
      lag.connect(split); split.connect(merger, 0, 3); split.connect(merger, 1, 4);
      for (const polarity of [-1, 1]) {
        const parameters = { mapping: 'linear-amplitude', neutral01: 0.5, depth01: 0.4, polarity };
        const mapper = node('lemmings-envelope-gain-map-v1', parameters, 1);
        detector.connect(mapper); mapper.connect(merger, 0, targets.length);
        targets.push(new EnvelopeMappingKernel({ sampleRate, parameters }));
      }
      retired.connect(merger, 0, 2); merger.connect(ctx.destination); donor.start(0);
      const signal = await ctx.startRendering(), reference = new EnvelopeFollowerKernel({ sampleRate, parameters: params });
      let error = 0, peak = 0, stale = 0, inputError = 0;
      for (let i = 0; i < length; i++) {
        const frame = i - delay;
        const left = signal.getChannelData(3)[i], right = signal.getChannelData(4)[i];
        inputError = Math.max(inputError, Math.abs(left - (buffer.getChannelData(0)[frame] ?? 0)), Math.abs(right - (buffer.getChannelData(1)[frame] ?? 0)));
        reference.sample(left, right);
        peak = Math.max(peak, reference.output); stale = Math.max(stale, Math.abs(signal.getChannelData(2)[i]));
        for (let channel = 0; channel < targets.length; channel++) {
          targets[channel].sample(Math.fround(reference.output));
          error = Math.max(error, Math.abs(signal.getChannelData(channel)[i] - targets[channel].output));
        }
      }
      measurements.push({ sampleRate, delay, length, error, peak, stale, inputError });
    }
    return measurements;
  });
  await testInfo.attach('sidechain-kernel-parity.json', { body: JSON.stringify(records), contentType: 'application/json' });
  for (const row of records) {
    expect(row.peak).toBeGreaterThan(0.7); expect(row.stale).toBe(0); expect(row.inputError).toBeLessThan(0.0001); expect(row.error).toBeLessThan(0.00001);
  }
});

test('main audio profile controls retire native contexts and preserve truthful route/rate observations @boundary', async ({ page }, testInfo) => {
  test.setTimeout(120000); await page.setViewportSize({ width: 1920, height: 1080 }); await page.goto('/README.md');
  await page.evaluate(async () => {
    const { BrowserNotePreview } = await import('/js/app/midi-ui/browserNotePreview.js');
    const { createAudioRuntimeSettingsView } = await import('/js/app/midi-ui/AudioRuntimeSettingsView.js');
    const native = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!native) { globalThis.runtimeQualification = { unsupported: 'AudioContext unavailable' }; return; }
    const contexts = [], requests = [], results = []; let stops = 0;
    const preview = new BrowserNotePreview({ createAudioContext: options => { requests.push(options); const context = new native(options); contexts.push(context); return context; } });
    const view = createAudioRuntimeSettingsView({ document, readSnapshot: () => preview.getAudioRuntimeSettingsState(),
      configure: async config => { const result = await preview.configureAudioRuntime({ ...preview.getAudioRuntimeConfig(), ...config }); results.push({ result, state: preview.getState() }); return result; },
      chooseOutput: () => preview.chooseAudioOutput(), useDefault: () => preview.configureAudioRuntime({ ...preview.getAudioRuntimeConfig(), sinkPreference: '' }), resetLatency: () => preview.resetAudioLatencyStatistics() });
    preview.registerPerformanceStop(() => { stops++; }); preview.subscribe(() => view.render()); document.body.replaceChildren(view.element);
    view.element.open = true;
    const enable = document.createElement('button'); enable.textContent = 'Enable test audio'; enable.onclick = async () => { globalThis.runtimeEnable = null; globalThis.runtimeEnable = await preview.enable(); view.render(); }; document.body.append(enable);
    globalThis.runtimeQualification = { preview, view, contexts, requests, results, getStops: () => stops };
  });
  const supported = await page.evaluate(() => !globalThis.runtimeQualification.unsupported);
  if (!supported) { await testInfo.attach('native-runtime-capability', { body: JSON.stringify(await page.evaluate(() => globalThis.runtimeQualification)), contentType: 'application/json' }); return; }
  const receipts = []; let routes, final;
  try {
    for (const [profile, rate] of [['balanced', '44100'], ['robust', '96000'], ['performance', '48000']]) {
      await page.getByRole('button', { name: 'Enable test audio', exact: true }).click(); await expect.poll(() => page.evaluate(() => globalThis.runtimeEnable)).toBe(true);
      const prior = await page.evaluate(async () => { const q = globalThis.runtimeQualification; const { createNativeAudioFixture } = await import('/e2e/helpers/nativeAudioFixture.js'); const session = q.preview.createSession('settings-qualification'); await session.enable(); const fixture = await createNativeAudioFixture(session); const context = q.preview.getAudioContext(); const receipt = fixture.begin({ id: 'future-context-owner', pitchCents: 6000, velocity01: 80 / 127, targetFrame: Math.ceil((context.currentTime + 1) * context.sampleRate), endFrame: Math.ceil((context.currentTime + 2) * context.sampleRate) }); if (receipt.status !== 'accepted') throw new Error('Future native voice was refused: ' + receipt.reason); return { contextEpoch: q.preview.getState().contextEpoch, contexts: q.contexts.length }; });
      await page.getByRole('combobox', { name: 'Audio latency profile' }).selectOption(profile); await page.getByRole('combobox', { name: 'Preferred audio sample rate' }).selectOption(rate);
      await page.getByRole('button', { name: 'Apply audio settings', exact: true }).click();
      await expect(page.getByRole('status')).toContainText('Audio settings applied');
      const receipt = await page.evaluate(() => { const q = globalThis.runtimeQualification; return { latest: q.results.at(-1), states: q.contexts.map(c => c.state), contexts: q.contexts.length, stops: q.getStops(), currentNull: q.preview.getAudioContext() === null }; });
      receipts.push({ profile, requestedRate: Number(rate), ...receipt });
      expect(receipt.latest.result).toMatchObject({ status: 'rebuild-ready', requiresEnable: true }); expect(receipt.contexts).toBe(prior.contexts); expect(receipt.currentNull).toBe(true);
      expect(receipt.states.every(state => state === 'closed')).toBe(true); expect(receipt.latest.state.activeVoices).toBe(0); expect(receipt.latest.state.enabled).toBe(false);
      expect(receipt.latest.state.contextEpoch).toBeGreaterThan(prior.contextEpoch);
      await expect(page.getByRole('combobox', { name: 'Audio latency profile' })).toHaveValue(profile);
    }
    await page.getByRole('button', { name: 'Enable test audio', exact: true }).click(); await expect.poll(() => page.evaluate(() => globalThis.runtimeEnable)).toBe(true);
    routes = await page.evaluate(async () => {
      const q = globalThis.runtimeQualification, context = q.preview.getAudioContext(), count = q.contexts.length;
      const rejected = await q.preview.configureAudioRuntime({ ...q.preview.getAudioRuntimeConfig(), sinkPreference: 'lemmings-test-output-not-granted' });
      const afterRejection = q.preview.getState(); let silent, restored;
      if (typeof context.setSinkId === 'function') {
      // Exercise the actual native route API, then recover the configured default.
        try {
          await context.setSinkId({ type: 'none' }); const sink = context.sinkId;
          silent = { nativeKind: sink?.type === 'none' ? 'silent' : sink === '' ? 'default' : typeof sink === 'string' ? 'explicit-device' : 'unknown', cachedKind: q.preview.getState().audioRuntime.outputSelection.actualSink };
        }
        catch (error) { silent = { unavailable: error.name }; }
        restored = await q.preview.configureAudioRuntime({ ...q.preview.getAudioRuntimeConfig(), sinkPreference: '' });
      }
      return { rejected, afterRejection, silent, restored, afterDefault: q.preview.getState(), contextCountUnchanged: q.contexts.length === count };
    });
    expect(['failed', 'canceled', 'unsupported']).toContain(routes.rejected.status); expect(routes.afterRejection.audioRuntime.config.sinkPreference).toBe('default'); expect(routes.contextCountUnchanged).toBe(true);
    if (routes.silent?.nativeKind === 'silent') {
      expect(['configured', 'rebuild-ready']).toContain(routes.restored.status);
      if (routes.restored.status === 'rebuild-ready') expect(routes.afterDefault.audioRuntime.actualSampleRate).toBeNull();
      else expect(routes.afterDefault.audioRuntime.outputSelection).toMatchObject({ actualSink: 'default', preferenceObserved: true });
      await page.getByRole('button', { name: 'Enable test audio', exact: true }).click(); await expect.poll(() => page.evaluate(() => globalThis.runtimeEnable)).toBe(true);
      routes.afterReenable = await page.evaluate(() => globalThis.runtimeQualification.preview.getState());
      expect(routes.afterReenable.audioRuntime.outputSelection).toMatchObject({ actualSink: 'default', preferenceObserved: true });
    }
  } finally {
    final = await page.evaluate(async () => {
      const q = globalThis.runtimeQualification, state = q.preview.getState();
      await q.preview.dispose(); q.view.dispose(); return { state, requests: q.requests, contexts: q.contexts.map(c => c.state), retirement: q.preview.getState().retirement, stops: q.getStops() };
    });
    await testInfo.attach('native-main-runtime-transitions', { body: JSON.stringify({ viewport: { width: 1920, height: 1080 }, receipts, routes, final }, null, 2), contentType: 'application/json' });
  }
  expect(final.state.audioRuntime.actualSampleRate).toBeGreaterThan(0); expect(final.contexts.every(state => state === 'closed')).toBe(true); expect(final.retirement.outcome).toBe('complete'); expect(final.stops).toBeGreaterThanOrEqual(3);
});

test('controlled default refusal retires the actual native context and waits for a fresh enable @boundary', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1080 }); await page.goto('/README.md');
  const supported = await page.evaluate(async () => {
    const Native = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Native || typeof Native.prototype.setSinkId !== 'function') return false;
    const { BrowserNotePreview } = await import('/js/app/midi-ui/browserNotePreview.js');
    const contexts = []; let refuse = false;
    const preview = new BrowserNotePreview({ createAudioContext: options => {
      const context = new Native(options), select = context.setSinkId.bind(context); contexts.push(context);
      // Only this factory's selection is controlled. Native resume/close and
      // context state are left intact, and the separate actual-route case remains.
      context.setSinkId = async sink => { if (refuse && sink === '') { context.dispatchEvent(new Event('error')); throw new globalThis.DOMException('Controlled default refusal', 'NotFoundError'); } return select(sink); };
      return context;
    } });
    const button = document.createElement('button'); button.textContent = 'Enable controlled audio'; button.onclick = async () => { globalThis.controlledAudioReady = null; globalThis.controlledAudioReady = await preview.enable(); }; document.body.replaceChildren(button);
    globalThis.controlledAudio = { preview, contexts, refuse: () => { refuse = true; } }; return true;
  });
  if (!supported) { await testInfo.attach('controlled-native-default-capability', { body: JSON.stringify({ qualification: 'unavailable', reason: 'Native AudioContext/setSinkId unavailable' }), contentType: 'application/json' }); return; }
  let changed, final;
  try {
    await page.getByRole('button', { name: 'Enable controlled audio' }).click(); await expect.poll(() => page.evaluate(() => globalThis.controlledAudioReady)).toBe(true);
    changed = await page.evaluate(async () => { const q = globalThis.controlledAudio; await q.contexts[0].setSinkId({ type: 'none' }); q.refuse(); const result = await q.preview.configureAudioRuntime({}); return { result, contexts: q.contexts.length, states: q.contexts.map(c => c.state), currentNull: q.preview.getAudioContext() === null, state: q.preview.getState() }; });
    expect(changed.result).toMatchObject({ status: 'rebuild-ready', requiresEnable: true }); expect(changed.contexts).toBe(1); expect(changed.states).toEqual(['closed']); expect(changed.currentNull).toBe(true);
    await page.getByRole('button', { name: 'Enable controlled audio' }).click(); await expect.poll(() => page.evaluate(() => globalThis.controlledAudioReady)).toBe(true);
    expect(await page.evaluate(() => globalThis.controlledAudio.preview.getState().audioRuntime.outputSelection)).toMatchObject({ actualSink: 'default', preferenceObserved: true });
  } finally {
    final = await page.evaluate(async () => { const q = globalThis.controlledAudio; await q.preview.dispose(); return { contexts: q.contexts.length, states: q.contexts.map(c => c.state), retirement: q.preview.getState().retirement }; });
    await testInfo.attach('controlled-native-default-recovery', { body: JSON.stringify({ changed, final, scope: 'Per-instance controlled selection refusal; actual native context closure/replacement, no production globals or prototypes patched.' }, null, 2), contentType: 'application/json' });
  }
  expect(final.contexts).toBe(2); expect(final.states).toEqual(['closed', 'closed']); expect(final.retirement.outcome).toBe('complete');
});

test('built desktop audio settings preserve the authored project and reprepare the physical output after replacement @boundary', async ({ page }, testInfo) => {
  // Build within this journey's declared preparation budget. The independent
  // native API case above does not need a full application build.
  test.setTimeout(120000); await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
  await page.setViewportSize({ width: 1920, height: 1080 }); await armActualPhysicalClock(page, { speed: 3 });
  await page.locator('#procgenListen').click(); await expect(page.locator('#procgenListen')).toHaveAttribute('aria-pressed', 'true');
  const prior = await page.evaluate(() => ({ project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), audio: window.__PROCGEN_STUDIO__.handlers.audioRuntimeState() }));
  const summary = page.locator('.studio-audio-runtime > summary'); await revealWorkstationControl(page, summary); await summary.click();
  await page.locator('.studio-audio-latency-breakdown > summary').click();
  await expect(page.locator('.studio-audio-latency-breakdown')).toContainText('Physical audio presentation hold: 24.0 ms');
  await expect(page.locator('.studio-audio-latency-breakdown')).toContainText('Shared mix lookahead: 6.0 ms');
  await page.getByRole('combobox', { name: 'Audio latency profile' }).selectOption('robust'); await page.getByRole('combobox', { name: 'Preferred audio sample rate' }).selectOption('44100');
  const geometry = await page.locator('.studio-audio-runtime').evaluate(element => { const box = element.getBoundingClientRect(); return { x: box.x, y: box.y, right: box.right, bottom: box.bottom, width: box.width, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight }; });
  const imagePath = testInfo.outputPath('main-audio-settings.png'); await page.screenshot({ path: imagePath });
  await testInfo.attach('main-audio-settings-desktop', { path: imagePath, contentType: 'image/png' });
  expect(geometry.x).toBeGreaterThanOrEqual(0); expect(geometry.y).toBeGreaterThanOrEqual(0); expect(geometry.right).toBeLessThanOrEqual(1920); expect(geometry.bottom).toBeLessThanOrEqual(1080);
  await page.getByRole('button', { name: 'Apply audio settings', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.handlers.audioRuntimeState().transition.last?.status)).toBe('rebuild-ready');
  await expect(page.locator('#procgenListen')).toHaveAttribute('aria-pressed', 'false');
  const stopped = await page.evaluate(() => ({ project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), audio: window.__PROCGEN_STUDIO__.handlers.audioRuntimeState(), tick: window.__PROCGEN_LANES__.world.tickIndex }));
  expect(stopped.project).toBe(prior.project); expect(stopped.audio.observation.actualSampleRate).toBeNull(); expect(stopped.audio.observation.config).toMatchObject({ latencyProfile: 'robust', preferredSampleRate: 44100 });
  expect(stopped.audio.breakdown.correlation.freshness).toBe('context-not-running'); expect(stopped.audio.breakdown.dsp.masterLookaheadMs).toBeNull();
  await page.locator('#procgenListen').click(); await expect(page.locator('#procgenListen')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Play world', exact: true }).click();
  await expect.poll(() => page.evaluate(() => { const state = window.__PROCGEN_STUDIO__.getPhysicalOutputDiagnostics(); return state.accepted + state.degraded; }), { timeout: 15000 }).toBeGreaterThan(0);
  const resumed = await page.evaluate(() => ({ project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), audio: window.__PROCGEN_STUDIO__.handlers.audioRuntimeState(), output: window.__PROCGEN_STUDIO__.getPhysicalOutputDiagnostics() }));
  expect(resumed.project).toBe(prior.project); expect(resumed.audio.observation.actualSampleRate).toBeGreaterThan(0); expect(resumed.audio.observation.contextEpoch).toBeGreaterThan(prior.audio.observation.contextEpoch);
  expect(resumed.audio.breakdown.simulation.quantizationMs).toBeGreaterThan(0); expect(resumed.audio.breakdown.queue.configuredLeadMs).toBe(24); expect(resumed.audio.breakdown.dsp.masterLookaheadMs).toBe(6);
  expect(resumed.audio.breakdown.estimatesAreAdditive).toBe(false); expect(resumed.audio.breakdown.acousticMeasurement).toBe(false);
  await page.locator('#procgenPanic').click();
  await testInfo.attach('built-main-audio-runtime-transition', { body: JSON.stringify({ viewport: page.viewportSize(), geometry, prior, stopped, resumed, scope: 'Actual built1920x1080workstation, native context replacement and physical backend admission; no acoustic receipt.' }, null, 2), contentType: 'application/json' });
});

test('the selected lane meter observes stereo post-fader levels and releases on panic @boundary', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 }); await page.goto('/README.md');
  const result = await page.evaluate(async () => {
    const { BrowserNotePreview } = await import('/js/app/midi-ui/browserNotePreview.js');
    const { createResourceBudget } = await import('/js/app/resources/ResourceBudget.js');
    const budget = createResourceBudget(), preview = new BrowserNotePreview({ resourceBudget: budget, performanceCoordinator: null });
    const session = preview.createSession('signal-calibration');
    session.configureLaneSources(['a', 'b']); await session.enable();
    const ctx = preview.getAudioContext(), buses = preview._laneSourcesFor(session.getState().ownerId, ctx);
    const source = ctx.createBufferSource(), buffer = ctx.createBuffer(2, 4096, ctx.sampleRate);
    buffer.getChannelData(0).fill(0.5); buffer.getChannelData(1).fill(-0.5);
    const post = ctx.createGain(); post.gain.value = 0.5; source.buffer = buffer; source.loop = true;
    source.connect(post);
    const unregister = buses.registerVoice({ laneId: 'a', pre: source, post });
    source.start();
    const measure = async (lane, level) => {
      const deadline = performance.now() + 3000;
      let reading;
      do {
        await new Promise(resolve => setTimeout(resolve, 40));
        reading = session.readLaneMeter(lane);
        if (reading && Math.abs(reading.rms - level) < 1e-6) return reading;
      } while (performance.now() < deadline);
      throw new Error('Unexpected post-fader level ' + JSON.stringify(reading));
    };
    const measured = await measure('a', 0.25);
    post.gain.value = 0; const muted = await measure('a', 0);
    post.gain.value = 2; const full = await measure('a', 1);
    const unrelated = await measure('b', 0); const donors = buses.diagnostics().donors;
    preview.panic(); const released = buses.diagnostics().donors;
    unregister(); source.stop(); source.disconnect(); post.disconnect();
    await session.dispose(); await preview.dispose();
    return { measured, muted, full, unrelated, donors, released, bytes: budget.diagnostics().accountedBytes };
  });
  expect(result.measured).toMatchObject({ peak: 0.25, rms: 0.25, acousticReceipt: false });
  expect(result.muted.peak).toBe(0); expect(result.full.fullScale).toBe(true); expect(result.unrelated.peak).toBe(0);
  expect(result.donors.map(item => item.laneId)).toEqual(['b']);
  expect(result.released).toEqual([]); expect(result.bytes).toBe(0);
});
