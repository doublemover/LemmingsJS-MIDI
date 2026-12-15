import assert from 'node:assert/strict';
import { createFreezeRecipe } from '../../js/midi/content/SpectralFreezeRecipes.js';
import { validateSpectralCaptureReceipt } from '../../js/midi/content/SpectralCaptureReceipt.js';
import { prepareEffectGraphRevision } from '../../js/midi/content/EffectGraphRevision.js';
import { createOwnedEffectGraphKernel } from '../../js/app/midi-ui/OwnedEffectGraphKernel.js';
import { createFreezeKernel } from '../../js/app/midi-ui/worklet/SpectralFreezeKernel.js';

describe('rolling digital freeze', () => {
  for (const [mode, low, high] of [['dust-loop',120,600],['breath-imprint',80,240]]) {
    for (const sampleRate of [44100,48000,96000]) it(mode + ' preserves the last complete stereo window across a cut at ' + sampleRate, () => {
      for (const windowMs of [low, high]) {
        const parameters = { mode, windowMs, pitchRatio: 2, blur01: 1, maximumHoldSeconds: .2, thawSeconds: .02 };
        const make = () => createFreezeKernel({ sampleRate, parameters });
        const kernel = make(), n = Math.round(sampleRate * windowMs / 1000);
        const end = Math.ceil((n + 5) / 128) * 128;
        const data = Float32Array.from({ length: end }, (_, i) => Math.sin(i * .05) * .25);
        for (let i = 0; i < end; ++i) kernel.sample(data[i], -data[i], Number(i >= end - 51));
        const receipt = validateSpectralCaptureReceipt(kernel.captureReceipt(), kernel.profile);
        assert.equal(receipt.startFrame, end - n); assert.equal(receipt.endFrame, end);
        assert.equal(receipt.capturedSilence, false);
        assert.throws(() => validateSpectralCaptureReceipt({ ...receipt, sourceWindowFrames: n + 1 }));
        const copied = make();
        for (let i = 0; i < 1024; i++) kernel.sample(0, 0, 1, false);
        for (let i = 0; i < n; ++i) assert.equal(kernel.read(i, 0, 1024), data[end - n + i]);
        const state = new Uint8Array(kernel.snapshotBytes); kernel.snapshotInto(state); copied.restoreFrom(state);
        let peak = 0;
        for (let i = 0; i < sampleRate / 4; i++) {
          kernel.sample(.73, .44, 1, false); copied.sample(.73, .44, 1, false);
          assert.equal(kernel.leftSample, copied.leftSample);
          assert.ok(Math.abs(kernel.leftSample + kernel.rightSample) < 1e-10);
          peak = Math.max(peak, Math.abs(kernel.leftSample));
        }
        assert.ok(peak > 0 && peak <= .25);
        assert.equal(kernel.leftSample, 0); assert.equal(kernel.faults, 0); assert.equal(kernel.captureSerial, 1);
        assert.equal(kernel.diagnostics().state, 'source-unavailable');
      }
    });
    it(mode + ' separates warm-up, lost input, silence, rapid re-latch and Panic', async () => {
      const parameters = { mode, windowMs: low, scan01: 0, pitchRatio: .5, blur01: 0 };
      const kernel = createFreezeKernel({ sampleRate: 48000, parameters });
      kernel.sample(.1, .1, 1);
      kernel.sample(0, 0, 1, false);
      for (let i = 0; i < 8192; i++) kernel.sample(0,0,1,true);
      assert.equal(kernel.captureReceipt(), null);
      kernel.sample(0,0,0);
      for (let i = 0; i < 128; i++) kernel.sample(0,0,1);
      assert.equal(validateSpectralCaptureReceipt(kernel.captureReceipt(), kernel.profile).capturedSilence, true);
      const hashes = new Set();
      for (let i = 0; i < 32; i++) {
        kernel.sample(.1,.1,0);
        for (let j = 0; j < 128; ++j) kernel.sample(.125, .25, 1);
        hashes.add(kernel.captureReceipt().contentChecksum);
      }
      assert.equal(kernel.captureSerial, 33); assert.equal(hashes.size,32);
      kernel.panic();
      for (let i = 0; i < 4096; i++) { kernel.sample(1,1,1); assert.equal(kernel.leftSample,0); }
      assert.ok(kernel.live.every(value => !value) && kernel.frozen.every(value => !value));
      assert.throws(() => createFreezeRecipe({ mode, windowMs: high + 1 }));
      const { graph } = createFreezeRecipe({ ...parameters, sourceBusId: 'lane:tools' });
      const plan = prepareEffectGraphRevision(graph), owner = await createOwnedEffectGraphKernel({ definition: graph });
      assert.equal(plan.processingCost.grainReadersPerFrame, 2);
      assert.equal(plan.processingCost.spectralButterfliesPerHop, 0);
      assert.equal(plan.latencyFrames, 0);
      const samples = new Float32Array([.2, -.2]), presence = new Uint8Array([1]);
      owner.update('freeze', { hold01: 1 });
      for (let i = 0; i < 8192; i++) owner.sample(0,0,samples,presence);
      assert.equal(owner.diagnostics().spectralStates[0].captureSerial, 1);
      assert.ok(owner.leftSample > 0);
      owner.panic();
    });
  }
});
