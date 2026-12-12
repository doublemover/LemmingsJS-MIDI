import assert from 'node:assert/strict';
import { createOwnedPcmSetDescriptor } from '../../js/app/resources/OwnedPcmSetVerification.js';
import { computeOwnedSourceBank } from '../../js/app/resources/OwnedSourceBankComputation.js';
import { OwnedSampleSource } from '../../js/app/midi-ui/worklet/OwnedSampleSource.js';
import { SAMPLE_LAYOUT } from '../../js/app/midi-ui/OwnedSourceLayout.js';
import { createCausalMusicEngine } from '../../js/app/procgen/workstation/CausalMusicEngine.js';
import { planSampleTraversal, sampleTraversalBeginFields } from '../../js/midi/content/SampleTraversal.js';
import { singleSampleMap } from './sampleMap.js';
import { sampleMotionBatch, sampleTravelGraph, sampleTraversalBinding } from './sampleTraversal.js';
import { createHash } from 'node:crypto';

export async function measureMarkedTravel() {
  const filter = await computeOwnedSourceBank('sample-read-v1', { yieldControl: async () => {} });
  const results = [];
  for (const sourceRate of [44100,48000,96000]) {
    const frames = sourceRate / 10, distance = frames / 2, marker = Math.floor(distance * .45);
    const plane = Float32Array.from({ length: frames }, (_, i) => i === marker ? .9 : .3 * i / frames - .15);
    const hash = createHash('sha256').update(new Uint8Array(plane.buffer)).digest('hex');
    const descriptor = { schema: 'lemmings-owned-pcm-bank/v1', assetHash: hash, pcmHash: hash, bankHash: hash, format: 'float32-planar-le',
      sourceFrames: frames, sourceSampleRate: sourceRate, frames, sampleRate: sourceRate, channels: 1, bytes: plane.byteLength,
      decoderVersion: 'marked-pcm-v1', peak: .9, sampleMagnitudeLimit: 16, evidence: 'copied-decoded-pcm-not-acoustic-qualification' };
    const pcm = { descriptor: await createOwnedPcmSetDescriptor([descriptor]), banks: [{ descriptor, planes: [plane] }] };
    const map = singleSampleMap(hash, { frames });
    map.rendererProfile = 'owned-sample-v1';
    const binding = sampleTraversalBinding({ framesPerWorldPixel: distance / 128 });
    Object.assign(map.zones[0], { playbackMode: 'positionDriven', chokeGroup: null,
      positionPolicy: { boundary: 'wrap', interpolation: 'linear', slewSeconds: .005, maximumReadDerivative: 4,
        crossfadeFrames: 256, gainLaw: 'linear', traversal: binding } });
    const patch = { id: 'marked-body', revision: 1, sampleRefs: [{ sha256: hash, bytes: plane.byteLength, required: true }],
      sampleMap: map, parameters: { releaseSeconds: .01 }, voicePolicy: { maxVoices: 2 } };
    for (const sampleRate of [44100,48000,96000]) {
      const source = new OwnedSampleSource(sampleRate, pcm, patch, 2, filter);
      const entry = source.plan.entries[0].attack, rate = sampleRate * .06, frequency = entry.rootFrequencyHz;
      const engine = createCausalMusicEngine({ getGraph: () => sampleTravelGraph() });
      const output = new Float32Array(3 * rate + 1), packet = new Float64Array(SAMPLE_LAYOUT.width);
      const owners = new Set(), voices = new Set();
      let begins = 0, maximumError = 0, maximumRest = 0;
      const path = [[0,128,128,0],[0,32,64,96]];
      try {
        for (let tick = 0; tick < 3; tick++) {
          const batch = sampleMotionBatch(tick + 1, path[0][tick], path[0][tick + 1], { action: ['walking','falling','landing'][tick] });
          batch.facts.push({ ...batch.facts[0], actorId: 2, eventId: 'secondary:' + tick, actionInstanceId: 'secondary:' + tick,
            causalSequence: batch.facts[0].causalSequence + 1, positionBefore: { x: path[1][tick], y: 10 }, positionAfter: { x: path[1][tick + 1], y: 10 } });
          const intents = engine.processBatch(batch);
          assert.equal(intents.length, 2);
          for (const intent of intents) {
            const slot = intent.actorId - 1, plan = planSampleTraversal(entry, intent, tick * rate, sampleRate);
            owners.add(plan.ownerIdentity); voices.add(intent.voiceId);
            const s = plan.segment;
            packet.fill(0);
            if (!tick) {
              assert.equal(intent.kind, 'begin'); begins++;
              Object.assign(packet, { 0: 1, 5: 1, 12: 1, 17: 1, ...sampleTraversalBeginFields(plan) });
              assert.equal(source.begin(slot, frequency, packet, 0), 1);
              assert.throws(() => planSampleTraversal({ ...entry, traversal: { ...binding, framesPerWorldPixel: 10000 } }, intent, 0, sampleRate), /bound/);
            } else {
              assert.equal(intent.kind, 'update');
              Object.assign(packet, { 1: tick * rate, 18: s.firstOutputFrame, 19: s.endOutputFrame, 20: s.firstSourceFrame, 21: s.endSourceFrame, 22: s.sequence });
              assert.equal(source.validUpdate(slot, 8, packet), true); source.applyUpdate(slot, 8, packet);
            }
          }
          for (let i = 0; i < rate; i++) {
            const frame = tick * rate + i;
            for (let slot = 0; slot < 2; slot++) {
              const value = source.sample(slot, frequency, frame);
              const expected = (path[slot][tick] + (path[slot][tick+1] - path[slot][tick]) * i / rate) * distance / 128;
              maximumError = Math.max(maximumError, Math.abs(expected - source.cursor(slot).position));
              if (!slot) {
                output[frame] = value;
                if (tick === 1 && i > sampleRate * .01) maximumRest = Math.max(maximumRest, Math.abs(value));
              }
            }
          }
        }
      } finally { engine.dispose(); }
      output[3 * rate] = source.sample(0, frequency, 3 * rate);
      assert.equal(source.cursor(0).position, 0);
      assert.equal(voices.size, 2); assert.equal(owners.size, 2); assert.equal(begins, 2);
      assert.equal(source.pcm[0][0], plane);
      assert.ok(maximumError < 1e-8 && maximumRest === 0 && output.every(Number.isFinite));
      const observed = first => {
        let peak = first;
        for (let i = first; i < first + rate; i++) if (output[i] > output[peak]) peak = i;
        return peak;
      };
      const outbound = observed(0), inbound = observed(2 * rate);
      const markerError = Math.max(Math.abs(outbound - rate * marker / distance), Math.abs(inbound - (3 * rate - rate * marker / distance)));
      assert.ok(markerError <= 1.5, 'Marked source impulse timing ' + markerError);
      const ramp = (a,b) => output[Math.floor(rate * b)] - output[Math.floor(rate * a)];
      assert.ok(ramp(.2,.8) > 0 && ramp(2.2,2.8) < 0);
      // Distinct first/last sample values expose a directional seam jump
      // if the first traversal omits its blend until the first full wrap.
      const cursor = source.cursor(0), start = 3 * rate + 1, stepFrames = Math.round(sampleRate * .02);
      const commands = [[0,64,'continuous'],[64,0,'continuous'],[frames-96,frames-32,'seek'],[frames-32,frames+32,'continuous']];
      let last = 0, maximumSeamStep = 0, sequence = cursor.lastSequence;
      for (const [index, [from, to, discontinuity]] of commands.entries()) {
        const first = start + index * stepFrames;
        assert.ok(cursor.enqueueFields(first, first + stepFrames, from, to, ++sequence, discontinuity));
        for (let frame = first; frame < first + stepFrames; ++frame) {
          const value = source.sample(0, frequency, frame);
          if (index || frame > first + stepFrames / 2) maximumSeamStep = Math.max(maximumSeamStep, Math.abs(value - last));
          last = value;
        }
      }
      assert.ok(maximumSeamStep < .001, 'Discontinuous wrap or seek ' + maximumSeamStep);
      results.push({ sourceRate, sampleRate, maximumSeamStep, begins, distance, marker, outbound, inbound, markerError, maximumError, maximumRest, sharedPlane: true });
    }
  }
  return results;
}
