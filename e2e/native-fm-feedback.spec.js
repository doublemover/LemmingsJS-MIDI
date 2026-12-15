import { test, expect } from '@playwright/test';

test('native delayed self-FM changes actual PCM and retires with its parent source @boundary', async ({ page }, testInfo) => {
  test.setTimeout(120000); await page.goto('/README.md');
  const results = await page.evaluate(async () => {
    const { planNativeFmSource, createNativeFmSourceOwner } = await import('/js/app/midi-ui/NativeFmSource.js');
    const { NATIVE_FM_PARAMETERS } = await import('/js/app/midi-ui/NativeInstrumentSchema.js');
    const defaults = Object.fromEntries(Object.entries(NATIVE_FM_PARAMETERS).map(([id, spec]) => [id, spec.default])), results = [];
    for (const rate of [44100, 48000, 96000]) for (const note of [36, 60, 84]) {
      const render = async (feedbackIndex, indexStart) => {
        const context = new globalThis.OfflineAudioContext(1, Math.round(rate * 0.5), rate);
        const plan = planNativeFmSource({ fundamentalHz: 440 * 2 ** ((note - 69) / 12), sampleRate: rate,
          parameters: { ...defaults, modulatorRatio: 1.414, indexStart, indexEnd: indexStart, feedbackIndex } });
        const source = createNativeFmSourceOwner(context, plan, 0); source.prepare(); source.connect(context.destination); source.start(0); source.stop(0.35);
        const data = new Float32Array((await context.startRendering()).getChannelData(0)); source.disconnect();
        return { data, plan, retired: source.diagnostics().retirement };
      };
      const dry = await render(0, 2), wet = await render(0.12, 2), neutral = await render(0.12, 0), pure = await render(0, 0);
      let peak = 0, difference = 0, neutralError = 0, tail = 0, finite = true;
      for (let frame = 0; frame < wet.data.length; frame++) {
        const value = wet.data[frame]; finite &&= Number.isFinite(value); peak = Math.max(peak, Math.abs(value));
        if (frame > rate * 0.05 && frame < rate * 0.3) difference += (value - dry.data[frame]) ** 2;
        neutralError = Math.max(neutralError, Math.abs(neutral.data[frame] - pure.data[frame]));
        if (frame > rate * 0.36) tail = Math.max(tail, Math.abs(value));
      }
      results.push({ rate, note, finite, peak, differenceRms: Math.sqrt(difference / (rate * 0.25)), neutralError, tail,
        feedback: wet.plan.feedback, retired: wet.retired.outcome });
    }
    return results;
  });
  await testInfo.attach('delayed-self-fm-pcm', { contentType: 'application/json', body: JSON.stringify(results, null, 2) });
  expect(results).toHaveLength(9);
  for (const result of results) {
    expect(result.finite, JSON.stringify(result)).toBe(true); expect(result.peak).toBeLessThanOrEqual(1.00001);
    expect(result.differenceRms).toBeGreaterThan(0.0001); expect(result.neutralError).toBeLessThan(0.000002);
    expect(result.tail).toBe(0); expect(result.retired).toBe('complete'); expect(result.feedback.delayFrames).toBe(128);
  }
});

test('FM Forge preserves timed release and velocity across the authored pitch grid @boundary', async ({ page }, testInfo) => {
  test.setTimeout(150000);
  await page.goto('/README.md');
  const report = await page.evaluate(async () => {
    const { renderNativeOfflineGraph } = await import('/js/app/midi-ui/NativeOfflineDriver.js');
    const { createAudioResourceLeases } = await import('/js/app/midi-ui/AudioResourceLeases.js');
    const { createResourceBudget } = await import('/js/app/resources/ResourceBudget.js');
    const { createBackgroundWorkerAdmission } = await import('/js/app/resources/BackgroundWorkerAdmission.js');
    const { compileSoundContent } = await import('/js/midi/content/SoundContentCompiler.js');
    const { compileInstrumentPerformance } = await import('/js/midi/content/InstrumentPerformance.js');
    const { planNativeFmSource } = await import('/js/app/midi-ui/NativeFmSource.js');
    const { describeNativeInstrumentEngines } = await import('/js/app/midi-ui/NativeInstrumentSchema.js');
    const { createSoundSpectrumPlan } = await import('/js/midi/qualification/SoundSpectralTransform.js');
    const [descriptor] = await describeNativeInstrumentEngines([{ engineId: 'native-fm', engineVersion: 1, artifactHash: 'a'.repeat(64) }]);
    const source = await (await fetch('/content/sounds/fm-forge.json')).json();
    const { prepared, sourceHash } = await compileSoundContent(source, { targets: [{ descriptor }] });
    const fft = createSoundSpectrumPlan(16384), power = new Float64Array(fft.bins), rows = [];
    for (const { definition: patch } of prepared.patches) {
      const performance = compileInstrumentPerformance(patch, descriptor.parameters);
      for (const sampleRate of [44100, 48000, 96000]) for (const note of [36, 60, 84]) {
        const releaseFrame = Math.round(sampleRate * 0.5), releaseSeconds = patch.parameters.releaseSeconds;
        const tail = releaseFrame + Math.ceil(sampleRate * releaseSeconds) + 256;
        const series = [];
        for (const velocity01 of [0.2, 0.6, 1]) {
          const budget = createResourceBudget(), resources = createAudioResourceLeases({ resourceBudget: budget }), admission = createBackgroundWorkerAdmission();
          const voiceId = 'strike', intent = { version: 1, kind: 'begin', generation: 1, voiceId, onsetId: 'strike-1', intentId: 'strike-start',
            sourceEventIds: [], actorId: null, pitch: { cents: note * 100, referenceHz: 440 }, velocity01, expression: {} };
          const parameters = performance.resolve(undefined, 0, intent).values;
          const plan = planNativeFmSource({ fundamentalHz: 440 * 2 ** ((note - 69) / 12), sampleRate, parameters });
          const events = [{ kind: 'begin', frame: 0, voiceId, intent, releaseFrame, releaseSeconds }];
          let rendered;
          try {
            rendered = await renderNativeOfflineGraph({ patch, events, sampleRate, frames: tail + 1024 }, { resources, resourceBudget: budget, admission });
            const data = rendered.buffer.getChannelData(0);
            let peak = 0, energy = 0, after = 0, total = 0, upper = 0, weighted = 0;
            for (let frame = 0; frame < data.length; frame++) {
              const value = data[frame];
              if (!Number.isFinite(value)) throw new Error('Nonfinite Forge output ' + patch.id);
              peak = Math.max(peak, Math.abs(value)); energy += value * value;
              if (frame >= tail) after = Math.max(after, Math.abs(value));
            }
            fft.writePower(data, 0, power);
            for (let i = 1; i < power.length; i++) {
              const hz = sampleRate * i / fft.size;
              total += power[i]; weighted += power[i] * hz;
              if (hz >= sampleRate * 0.4) upper += power[i];
            }
            series.push({ velocity01, peak, rms: Math.sqrt(energy / data.length), after, submitted: rendered.receipt.submitted,
              sourceCost: plan.sourceCost, indexLimited: plan.indexLimited, centroidHz: weighted / total, upperFraction: upper / total });
          } finally {
            rendered?.release(); await resources.dispose().completion; admission.dispose();
            if (budget.diagnostics().accountedBytes !== 0) throw new Error('Forge render retained its audio owner.');
          }
        }
        rows.push({ patch: patch.id, sampleRate, note, releaseFrame, releaseSeconds, series });
      }
    }
    return { sourceHash, rows, scope: 'Native offline control strikes. Energy above 0.4 times sample rate includes authored partials. This measurement does not isolate aliasing.' };
  });
  await testInfo.attach('forge-pitch-velocity', { contentType: 'application/json', body: JSON.stringify(report) });
  expect(report.rows).toHaveLength(36);
  for (const row of report.rows) {
    for (const sample of row.series) {
      expect(sample.submitted).toBe(2);
      expect(sample.peak).toBeGreaterThan(0);
      expect(sample.peak).toBeLessThan(1);
      expect(sample.after).toBe(0);
      expect(sample.centroidHz).toBeGreaterThan(0);
      // Regression ceiling for the measured top fifth of the spectrum.
      expect(sample.upperFraction).toBeLessThan(0.001);
    }
    expect(row.series[1].rms).toBeGreaterThan(row.series[0].rms);
    expect(row.series[2].rms).toBeGreaterThan(row.series[1].rms);
  }
});

test('FM neutral and harmonic and inharmonic sidebands follow transposed carrier ratios @boundary', async ({ page }, testInfo) => {
  await page.goto('/README.md');
  const rows = await page.evaluate(async () => {
    const { planNativeFmSource, createNativeFmSourceOwner } = await import('/js/app/midi-ui/NativeFmSource.js');
    const { NATIVE_FM_PARAMETERS } = await import('/js/app/midi-ui/NativeInstrumentSchema.js');
    const defaults = Object.fromEntries(Object.entries(NATIVE_FM_PARAMETERS).map(([id, spec]) => [id, spec.default]));
    const rows = [];
    for (const sampleRate of [44100, 48000, 96000]) for (const fundamentalHz of [200, 400, 800]) {
      const render = async (ratio, index) => {
        const context = new globalThis.OfflineAudioContext(1, sampleRate, sampleRate);
        let source;
        if (ratio === null) {
          source = context.createOscillator(); source.frequency.value = fundamentalHz;
        } else {
          const plan = planNativeFmSource({ fundamentalHz, sampleRate, parameters: { ...defaults,
            carrierRatio: 1, modulatorRatio: ratio, dualPair: 0, secondaryMix01: 0, pitchSettleCents: 0,
            indexStart: index, indexEnd: index, feedbackIndex: 0 } });
          source = createNativeFmSourceOwner(context, plan, 0); source.prepare();
        }
        source.connect(context.destination); source.start(0);
        try { return (await context.startRendering()).getChannelData(0).slice(); }
        finally { source.stop(1); source.disconnect(); }
      };
      const carrier = await render(null, 0), neutral = await render(2.71, 0);
      let neutralError = 0;
      for (let i = 0; i < carrier.length; i++) neutralError = Math.max(neutralError, Math.abs(carrier[i] - neutral[i]));
      for (const ratio of [2, 2.71]) {
        const samples = await render(ratio, 0.6);
        // Exact integer cycles across one second avoid window leakage at
        // the expected upper sideband and at the other ratio's frequency.
        const amplitude = multiple => {
          let real = 0, imaginary = 0;
          const step = 2 * Math.PI * fundamentalHz * multiple / sampleRate;
          for (let i = 0; i < samples.length; i++) {
            real += samples[i] * Math.cos(step * i); imaginary -= samples[i] * Math.sin(step * i);
          }
          return 2 * Math.hypot(real, imaginary) / samples.length;
        };
        rows.push({ sampleRate, fundamentalHz, ratio, neutralError,
          upperHz: fundamentalHz * (1 + ratio), upper: amplitude(1 + ratio), other: amplitude(ratio === 2 ? 3.71 : 3) });
      }
    }
    return rows;
  });
  await testInfo.attach('fm-sidebands', { body: JSON.stringify(rows), contentType: 'application/json' });
  expect(rows).toHaveLength(18);
  for (const row of rows) {
    // Native audio-rate modulation and an unconnected frequency parameter
    // can use different oscillator paths. Bound sample error at -100 dBFS.
    expect(row.neutralError).toBeLessThan(0.00001);
    expect(row.upper).toBeGreaterThan(0.1);
    expect(row.other).toBeLessThan(row.upper * 0.01);
  }
});
