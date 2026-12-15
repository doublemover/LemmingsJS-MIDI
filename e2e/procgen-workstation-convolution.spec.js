import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';
import { buildBrowserRuntime } from '../scripts/BrowserRuntimeBuild.js';

test('native room replacement under sustained input preserves the old body on refusal and clears both tails on Panic @boundary', async ({ page }, info) => {
  test.setTimeout(120000);
  const build = await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
  await page.goto('/dist/browser/' + build.buildId + '/procgen.html?e2e=1&recipe=1&seed=42&lanes=1');
  const startup = await pauseWorkstationWhenReady(page, { retryLoading: true, timeout: 90000 });
  if (startup.retried) await info.attach('startup-recovery.json', { body: JSON.stringify(startup), contentType: 'application/json' });
  await page.evaluate(() => {
    window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause();
    const button = document.createElement('button'); button.textContent = 'Start private room fixture';
    button.style.cssText = 'position:fixed;top:10px;left:10px;z-index:2147483647';
    button.onclick = () => {
      window.roomContext = new window.AudioContext({ sampleRate: 48000, sinkId: { type: 'none' } });
      window.roomActive = window.roomContext.resume(); button.remove();
    };
    document.body.append(button);
  });
  await page.getByRole('button', { name: 'Start private room fixture' }).click();
  const result = await page.evaluate(async () => {
    await window.roomActive;
    const context = window.roomContext, root = new URL('./js/', location.href);
    const [{ createOwnerEffectGraphHost }, { createAudioResourceLeases }, { createOriginalImpulseDescriptor },
      { generateProceduralImpulseSource }, { createProcgenRetirementScope }] = await Promise.all([
      'app/midi-ui/OwnerEffectGraphHost','app/midi-ui/AudioResourceLeases','midi/content/ProceduralImpulseMaterial',
      'midi/content/ProceduralImpulseSources','app/procgen/ProcgenRetirement'].map(name => import(new URL(name + '.js',root))));
    const resources = createAudioResourceLeases(), dry = context.createGain(), input = context.createGain(), wave = context.createOscillator();
    const meter = context.createAnalyser(), silence = context.createGain(); meter.fftSize = 2048;
    silence.gain.value = 0; input.gain.value = .1; wave.frequency.value = 440;
    wave.connect(input); meter.connect(silence); silence.connect(context.destination);
    const original = createOriginalImpulseDescriptor('quarry-hollow-spring'), replacement = createOriginalImpulseDescriptor('quarry-crossed-gallery');
    const graph = (impulse, revision) => ({ schema: 'lemmings-effect-graph/v1', id: 'native.room', revision,
      latencyPolicy: 'uncompensated-native', maximumLatencyFrames: null, maximumTailSeconds: 3,
      nodes: [{ id: 'source', kind: 'bus-in', parameters: {} }, { id: 'body', kind: 'convolution-native', parameters: {}, impulse }, { id: 'output', kind: 'bus-out', parameters: {} }],
      edges: [{ from: { nodeId: 'source', port: 'audio' }, to: { nodeId: 'body', port: 'audio' }, gain01: 1 }, { from: { nodeId: 'body', port: 'audio' }, to: { nodeId: 'output', port: 'audio' }, gain01: 1 }] });
    let pins = 0, policy = 'normal', entered, proceed;
    const provider = { async acquireImpulse(ref) {
      if (policy === 'hold') { entered(); await new Promise(resolve => { proceed = resolve; }); }
      if (policy === 'quota') throw new window.DOMException('Impulse storage is full', 'QuotaExceededError');
      if (policy === 'decode') throw new Error('fixture-decode-refusal');
      const id = ref.contentHash === original.asset.contentHash ? 'quarry-hollow-spring' : 'quarry-crossed-gallery';
      const bytes = generateProceduralImpulseSource(id);
      const buffer = await context.decodeAudioData(bytes.buffer);
      const retain = () => {
        pins++; let active = true;
        return { buffer, ref, variant: { decoderVersion: ref.decodeVersion, targetSampleRate: context.sampleRate },
          isActive: () => active, retain, release() { if (active) { active = false; pins--; } } };
      };
      const base = retain(), scope = createProcgenRetirementScope();
      return { assets: [base], release: () => scope.retire([{ name: 'base', run: () => base.release() }]) };
    } };
    const { prepareNativeEffectGraph } = await import(new URL('app/midi-ui/NativeEffectGraph.js', root));
    const probes = [];
    const peak = analyser => {
      const samples = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(samples);
      return samples.reduce((maximum, value) => Math.max(maximum, Math.abs(value)), 0);
    };
    const probe = node => {
      const analyser = context.createAnalyser(); analyser.fftSize = 2048;
      node.connect(analyser); analyser.connect(silence); return analyser;
    };
    const host = createOwnerEffectGraphHost({ input, dry, context, destination: meter, resources, owner: 'private-room', getMaterialProvider: () => provider,
      prepareGraph: async (definition, options) => {
        const graph = await prepareNativeEffectGraph(definition, options);
        probes.push({ hash: graph.hash, input: probe(graph.getInput('source')), wet: probe(graph.getOutput('output')) });
        return graph;
      } });
    const levels = () => probes.map(row => ({ hash: row.hash, inputPeak: peak(row.input), wetPeak: peak(row.wet) }));
    const observe = async seconds => {
      const at = context.currentTime, deadline = performance.now() + 5000;
      while (context.currentTime - at < seconds) {
        if (performance.now() > deadline) throw new Error('Private audio clock did not advance');
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      return peak(meter);
    };
    let observation;
    try {
      const opening = await host.prepare(graph(original, 1)); wave.start();
      const initialPeak = await observe(.25);
      const failed = [];
      for (policy of ['decode','hold','quota']) {
        const controller = new AbortController(), waiting = new Promise(resolve => { entered = resolve; });
        const pending = host.prepare(graph(replacement, 2), { signal: controller.signal }).then(() => 'unexpected', error => error.name + ' ' + error.message);
        if (policy === 'hold') { await waiting; controller.abort(); proceed(); }
        const reason = await pending, state = host.state();
        failed.push({ policy, reason, same: state.activeGraph?.hash === opening.activeGraph.hash, pins, preparing: state.preparing, peak: await observe(.08) });
      }
      policy = 'normal';
      const next = await host.prepare(graph(replacement, 2));
      const overlap = { previous: next.retiringGraphs, changed: next.activeGraph.hash !== opening.activeGraph.hash, pins, peak: await observe(.18) };
      // At 180 ms the 20 ms input ramp and the 2048-frame analyser
      // history have both elapsed. The old output now contains only tail.
      overlap.levels = levels();
      overlap.previousHash = opening.activeGraph.hash; overlap.activeHash = next.activeGraph.hash;
      const blocked = await host.prepare(graph(original,3)).then(() => null,error => error.code);
      host.panic(); const afterPanic = await observe(.2);
      observation = { initialPeak, failed, overlap, blocked, afterPanic, afterPanicLevels: levels(), mode: host.state().mode, sampleRate: context.sampleRate, sink: context.sinkId?.type };
    } finally {
      wave.stop(); for (const row of probes) { row.input.disconnect(); row.wet.disconnect(); }
      const retirement = host.dispose(); await retirement.completion;
      observation = { ...observation, retired: retirement.outcome, pins, reservations: resources.diagnostics().reservations };
      await resources.dispose().completion; await context.close();
    }
    return observation;
  });
  await info.attach('live-convolution.json', { body: JSON.stringify({ build: build.buildId, result, scope: 'Synthetic sustained exciter, native zero-output monitoring, no acoustic receipt' }), contentType: 'application/json' });
  expect(result).toMatchObject({ mode: 'panic', pins: 0, reservations: 0, retired: 'complete', sink: 'none', sampleRate: 48000,
    overlap: { changed: true, previous: 1, pins: 4 }, blocked: 'effect-transition-capacity' });
  expect(result.overlap.levels).toHaveLength(2);
  const [prior, active] = result.overlap.levels;
  expect(prior.hash).toBe(result.overlap.previousHash); expect(active.hash).toBe(result.overlap.activeHash);
  expect(prior.inputPeak).toBe(0); expect(prior.wetPeak).toBeGreaterThan(1e-7);
  expect(active.inputPeak).toBeGreaterThan(1e-7); expect(active.wetPeak).toBeGreaterThan(1e-7);
  for (const row of result.afterPanicLevels) expect(row).toMatchObject({ inputPeak: 0, wetPeak: 0 });
  expect(result.initialPeak).toBeGreaterThan(1e-7); expect(result.overlap.peak).toBeGreaterThan(1e-7);
  expect(result.failed[0].reason).toContain('fixture-decode-refusal'); expect(result.failed[1].reason).toContain('AbortError');
  expect(result.failed[2].reason).toContain('QuotaExceededError');
  for (const row of result.failed) { expect(row).toMatchObject({ same: true, pins: 2, preparing: 0 }); expect(row.peak).toBeGreaterThan(1e-7); }
  expect(result.afterPanic).toBe(0);
});

test('Quarry spring separates the wet return from the dry arrival and shares one impulse across sources @boundary', async ({ page }, info) => {
  test.setTimeout(120000);
  const build = await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
  await page.goto('/dist/browser/' + build.buildId + '/procgen.html?e2e=1&recipe=1&seed=42&lanes=1');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world);
  const cases = await page.evaluate(async () => {
    window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause();
    const root = new URL('./js/', location.href);
    const [{ prepareNativeEffectGraph }, { createAudioResourceLeases }, { createQuarryTapeSpring, createQuarryBody },
      { generateProceduralImpulseSource }, { createProcgenRetirementScope }] = await Promise.all([
      'app/midi-ui/NativeEffectGraph','app/midi-ui/AudioResourceLeases','midi/content/DubQuarryRack',
      'midi/content/ProceduralImpulseSources','app/procgen/ProcgenRetirement'].map(name => import(new URL(name + '.js',root))));
    const result = [];
    for (const sampleRate of [44100,48000,96000]) for (const tape of [false, true]) {
      const frames = Math.ceil(sampleRate * 3 / 128) * 128;
      const context = new window.OfflineAudioContext(4, frames, sampleRate), resources = createAudioResourceLeases();
      let pins = 0, acquisitions = 0, rendering, graph;
      const sources = [], taps = [];
      const provider = { async acquireImpulse(ref) {
        acquisitions++;
        const buffer = await context.decodeAudioData(generateProceduralImpulseSource('quarry-hollow-spring').buffer);
        const retain = () => {
          pins++; let active = true;
          return { ref, buffer, variant: { decoderVersion: ref.decodeVersion, targetSampleRate: sampleRate },
            retain, isActive: () => active, release() { if (active) { active = false; pins--; } } };
        };
        const base = retain(), scope = createProcgenRetirementScope();
        return { assets: [base], release: () => scope.retire([{ name: 'spring', run: () => base.release() }]) };
      } };
      try {
        const definition = tape ? createQuarryTapeSpring({ delaySeconds: .2, feedback: .7, send01: .5, springBlend01: .3 }) :
          createQuarryBody({ bodyId: 'quarry-hollow-spring', send01: .5 });
        graph = await prepareNativeEffectGraph(definition, { context, resources, owner: 'quarry-probe',
          getMaterialProvider: () => provider, offlineEndFrame: frames, offlineReturnNodeIds: ['return'],
          retireOfflineContext: () => rendering ||= context.startRendering() });
        const merger = context.createChannelMerger(4);
        for (const [i, output] of [graph.getOutput('output'), graph.getNodeOutput('return')].entries()) {
          const splitter = context.createChannelSplitter(2); taps.push(splitter); output.connect(splitter);
          splitter.connect(merger, 0, i * 2); splitter.connect(merger, 1, i * 2 + 1);
        }
        merger.connect(context.destination); taps.push(merger);
        const dry = new Float32Array(frames);
        for (const [index, time] of [0, .037, .105, .271].entries()) {
          const source = context.createBufferSource(); sources.push(source);
          const frame = Math.round(time * sampleRate), value = .25 / (index + 1);
          dry[frame] = value;
          const buffer = context.createBuffer(2, 128, sampleRate);
          for (const channel of [0,1]) buffer.getChannelData(channel)[0] = value;
          source.buffer = buffer; source.connect(graph.getInput('source')); source.start(frame / sampleRate);
        }
        const rendered = await (rendering = context.startRendering());
        await graph.confirmOfflineCompletion();
        const planes = Array.from({ length: 4 }, (_, i) => rendered.getChannelData(i));
        let firstWet = -1, maximumError = 0, peak = 0, monoPower = 0, tailPower = 0;
        for (let frame = 0; frame < frames; frame++) {
          const wet = (planes[2][frame] + planes[3][frame]) * .5;
          if (firstWet < 0 && Math.abs(wet) > 1e-8) firstWet = frame;
          monoPower += wet * wet;
          if (frame > sampleRate * .55) tailPower += wet * wet;
          for (let ch = 0; ch < 2; ++ch) {
            peak = Math.max(peak, Math.abs(planes[ch][frame]));
            maximumError = Math.max(maximumError, Math.abs(planes[ch][frame] - planes[ch + 2][frame] - dry[frame]));
          }
        }
        result.push({ sampleRate, tape, acquisitions, firstWet, maximumError, peak, monoPower, tailPower,
          graphHash: graph.hash, impulseCount: graph.diagnostics().impulses.length });
      } finally {
        for (const node of [...sources, ...taps]) node.disconnect();
        if (graph) {
          graph.panic();
          const retired = graph.dispose(); await retired.completion;
          if (retired.outcome !== 'complete') throw new Error('Spring ownership did not retire');
        }
        if (pins || resources.diagnostics().reservations) throw new Error('Retained spring resource');
        await resources.dispose().completion;
      }
    }
    return result;
  });
  await info.attach('quarry-return.json', { body: JSON.stringify(cases), contentType: 'application/json' });
  expect(cases).toHaveLength(6);
  for (const row of cases) {
    expect(row.acquisitions).toBe(1); expect(row.impulseCount).toBe(1);
    expect(row.maximumError).toBeLessThan(1e-6);
    expect(row.firstWet).toBeGreaterThanOrEqual(Math.floor((row.tape ? .2 : .018) * row.sampleRate) - 1);
    expect(row.firstWet).toBeLessThan((row.tape ? .21 : .028) * row.sampleRate);
    expect(row.monoPower).toBeGreaterThan(0); expect(row.tailPower).toBeGreaterThan(0);
    expect(row.peak).toBeLessThan(1);
  }
});

test('acoustic map collection protects a preparing glass return and retires a removed zone after its final voice @boundary', async ({ page }) => {
  test.setTimeout(90000);
  const build = await buildBrowserRuntime({ rootDir: fileURLToPath(new URL('../', import.meta.url)) });
  await page.goto('/dist/browser/' + build.buildId + '/procgen.html?e2e=1&startup=recipe&seed=42&lanes=1');
  await pauseWorkstationWhenReady(page, { timeout: 60000 });
  const result = await page.evaluate(async () => {
    const root = new URL('./js/', location.href);
    const [{ createAcousticZoneAudioOwner }, { createAudioResourceLeases }, { createOriginalAcousticMap, createOriginalAcousticZone },
      { generateProceduralImpulseSource }, { createProcgenRetirementScope }] = await Promise.all([
      'app/midi-ui/AcousticZoneAudioOwner','app/midi-ui/AudioResourceLeases','midi/content/OriginalAcousticMap',
      'midi/content/ProceduralImpulseSources','app/procgen/ProcgenRetirement'].map(name => import(new URL(name + '.js',root))));
    const sampleRate = 48000, context = new window.AudioContext({ sampleRate, sinkId: { type: 'none' } }), resources = createAudioResourceLeases();
    let pins = 0, acquisitions = 0;
    const owner = createAcousticZoneAudioOwner({ context, resources, owner: 'zone-removal', generation: 1,
      destination: context.destination, getMaterialProvider: () => provider });
    const zone = createOriginalAcousticZone({ zoneId: 'glass', materialResponseId: 'glass',
      worldRegion: { kind: 'rectangle', bounds: { x1: 0, y1: 0, x2: 64, y2: 64 } } });
    const map = createOriginalAcousticMap({ zones: [zone] });
    const provider = { async acquireImpulse(ref) {
      acquisitions++; owner.collect();
      const buffer = await context.decodeAudioData(generateProceduralImpulseSource('quarry-hollow-spring').buffer);
      const retain = () => {
        pins++; let active = true;
        return { ref, buffer, variant: { decoderVersion: ref.decodeVersion, targetSampleRate: sampleRate },
          retain, isActive: () => active, release() { if (active) { active = false; pins--; } } };
      };
      const base = retain(), scope = createProcgenRetirementScope();
      return { assets: [base], release: () => scope.retire([{ name: 'spring', run: () => base.release() }]) };
    } };

    let summary;
    try {
      await context.resume();
      const ready = await owner.prepare(map), first = owner.pin(ready), second = owner.pin(ready);
      const glass = pin => pin.returns.find(row => row.id === 'glass').node;
      const shared = !!glass(first) && glass(first) === glass(second);
      first.release();
      const next = await owner.prepare(createOriginalAcousticMap({ revision: 2 }));
      const fresh = owner.pin(next), removed = glass(fresh) === null;
      fresh.release();
      const waitSeconds = async seconds => {
        const deadline = performance.now() + 8000, target = context.currentTime + seconds;
        while (context.currentTime < target) {
          if (performance.now() > deadline) throw new Error('Silent context stalled');
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        owner.collect();
      };
      await waitSeconds(3.05);
      const held = owner.state().retainedMaps, heldPins = pins;
      second.release(); second.release();
      const draining = owner.state().retainedMaps;
      await waitSeconds(3.05);
      const deadline = performance.now() + 3000;
      while (owner.state().retainedMaps > 1 && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
      summary = { shared, acquisitions, removed, held, heldPins, draining, remaining: owner.state().retainedMaps, pins, fault: owner.state().fault };
    } finally {
      const retired = owner.dispose(); await retired.completion;
      await context.close();
      const reservations = resources.diagnostics().reservations;
      await resources.dispose().completion;
      if (retired.outcome !== 'complete' || reservations) throw new Error('Zone resources did not retire');
    }
    return summary;
  });
  expect(result).toEqual({ shared: true, acquisitions: 1, removed: true, held: 2, heldPins: 2, draining: 2, remaining: 1, pins: 0, fault: null });
});
