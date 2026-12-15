import { OwnedSineKernel, WIDTH, BEGIN, UPDATE, END, RECEIPT_WIDTH, APPLIED, REJECTED, FAULTED, CANCELLED } from '../../midi-ui/worklet/OwnedSineProcessor.js';
import { encodeCausalRenderWave } from '../../midi-ui/CausalOwnedRender.js';
import { createCausalPerformanceState } from './CausalPerformanceState.js';
import { createPreparedWavePrelisten } from '../../midi-ui/PreparedWavePrelisten.js';
import { prepareExportArtifact } from '../../export/ExportArtifact.js';
import { createOwnedResourceReservation } from '../../resources/OwnedResourceReservation.js';

const rate = 48000, limit = 16 * rate;
const fail = message => { throw new Error(message); };
const toFrames = seconds => Math.round(seconds * rate);
const pause = () => new Promise(resolve => setTimeout(resolve, 0));

export async function renderPhysicalStudyCue({ cue, performance, traceHash }, { signal, yieldControl = pause } = {}) {
  signal?.throwIfAborted();
  if (!cue || cue.reason) fail(cue?.reason || 'No verified reference events are available.');
  const horizon = toFrames(cue.playbackMs / 1000);
  if (!Number.isSafeInteger(horizon) || horizon <= 0 || horizon > limit || cue.events.length > 2048 || !/^[a-f0-9]{64}$/.test(traceHash))
    fail('Choose a verified branch of at most 16 seconds for PRELISTEN.');
  const mix = createCausalPerformanceState(performance), voices = new Map(), commands = [], available = Array(8).fill(0);
  let serial = 0, frames = horizon, begins = 0;
  const command = (kind, frame, voice, fields) => {
    const packet = new Float64Array(WIDTH);
    Object.assign(packet, { 0: 1, 1: frame, 2: ++serial, 3: kind, 4: voice.slot, 5: voice.token, 17: 1 }, fields);
    commands.push(packet);
  };
  const release = (voice, frame, seconds) => {
    const duration = toFrames(seconds);
    if (!Number.isSafeInteger(duration) || duration < 1 || duration > rate * 4 || frame <= voice.start) fail('Invalid physical reference release.');
    available[voice.slot] = frame + duration + 1;
    frames = Math.max(frames, available[voice.slot]);
    command(END, frame, voice, { 13: duration });
  };
  for (const event of cue.events) {
    const timeMs = event.playbackMs + event.subTick * event.sourceTickDurationMs;
    const frame = toFrames(timeMs / 1000), key = JSON.stringify([event.generation, event.voiceId]);
    if (!Number.isSafeInteger(frame) || frame < 0 || frame > horizon + toFrames(event.sourceTickDurationMs / 1000))
      fail('A verified event is outside the comparison clock.');
    const expression = event.expression || {};
    if (Object.keys(expression).some(field => !['pressure01', 'pan01', 'pitchOffsetCents'].includes(field))) fail('This expression requires a different reference renderer.');
    if (event.kind === 'begin') {
      const slot = available.findIndex(end => end <= frame);
      if (slot === -1 || voices.has(key)) fail('The reference exceeds eight simultaneous voices including releases.');
      const voice = { slot, token: ++begins, start: frame, hz: event.referenceHz * 2 ** ((event.pitchCents - 6900) / 1200) };
      voices.set(key, voice); available[slot] = Infinity;
      const lane = mix.getMix(event.laneId), gain = mix.getLaneState(event.laneId).available ? lane?.gain ?? 1 : 0;
      command(BEGIN, frame, voice, { 6: voice.hz * 2 ** ((expression.pitchOffsetCents ?? 0) / 1200), 7: event.velocity01 * .12,
        8: expression.pressure01 ?? 1, 9: expression.pan01 ?? 0, 10: toFrames(.005), 11: toFrames(.02), 12: .8, 13: toFrames(.04),
        14: 1 + gain, 15: (lane?.pan ?? 0) / 127, 16: limit + 1 });
    } else {
      const voice = voices.get(key);
      if (!voice) fail('Reference events require their original voice start.');
      if (event.kind === 'end') {
        const tail = event.terminationReason === 'one-shot' ? event.gateTicks == null ? .08 : Math.min(4, event.gateTicks * event.sourceTickDurationMs / 1000) : 0;
        release(voice, frame + toFrames(tail), event.releaseSeconds); voices.delete(key);
      } else if (event.kind === 'update') {
        const mask = Number(expression.pitchOffsetCents != null) + 2 * Number(expression.pressure01 != null) + 4 * Number(expression.pan01 != null);
        if (mask) command(UPDATE, frame, voice, { 6: voice.hz * 2 ** ((expression.pitchOffsetCents ?? 0) / 1200),
          8: expression.pressure01 ?? 1, 9: expression.pan01 ?? 0, 14: toFrames(.008), 15: mask });
      } else fail('Unknown reference voice transition.');
    }
  }
  for (const voice of voices.values()) release(voice, Math.max(horizon, voice.start + 1), .04);
  if (!begins || frames > limit) fail('Choose a sounding branch of at most 16 seconds including release.');
  commands.sort((a, b) => a[1] - b[1] || a[2] - b[2]);
  const kernel = new OwnedSineKernel(rate, 8), pcm = new Uint8Array(frames * 8), data = new DataView(pcm.buffer);
  const left = new Float32Array(128), right = new Float32Array(128);
  let index = 0, applied = 0, peak = 0;
  for (let frame = 0; frame < frames; frame += 128) {
    if (frame && frame % 16384 === 0) { await yieldControl(); signal?.throwIfAborted(); }
    const count = Math.min(128, frames - frame);
    while (index < commands.length && commands[index][1] < frame + count) kernel.accept(commands[index++], 1);
    kernel.render(left, right, frame);
    for (let i = 0; i < kernel.receiptCount; i++) {
      const code = kernel.receipts[i * RECEIPT_WIDTH];
      if (code === REJECTED || code === FAULTED || code === CANCELLED) fail('Reference voice admission failed.');
      if (code === APPLIED) applied++;
    }
    kernel.receiptCount = 0;
    for (let i = 0; i < count; i++) {
      peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
      data.setFloat32((frame + i) * 8, left[i], true); data.setFloat32((frame + i) * 8 + 4, right[i], true);
    }
  }
  if (applied !== commands.length || !Number.isFinite(peak) || peak > 1 || kernel.nonfinite) fail('The reference did not render a complete bounded signal.');
  const pcmHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pcm)), byte => byte.toString(16).padStart(2, '0')).join('');
  signal?.throwIfAborted();
  const manifest = Object.freeze({ schema: 'physical-study-reference/v1', sampleFormat: 'ieee-float32-le', sampleRate: rate, channels: 2, frames,
    traceHash, pcmHash, peak, begins, applied, horizon, boundaryReleases: voices.size, timing: 'verified-tick-durations-fixed-origin', realization: 'owned-sine' });
  return { bytes: encodeCausalRenderWave(pcm, frames, rate, manifest), manifest };
}

export async function preparePhysicalStudyCue(source, { audio, resourceBudget, signal, isCurrent, onState }) {
  const workspace = createOwnedResourceReservation({ budget: resourceBudget, owner: 'physical-study-cue', category: 'audio', kind: 'bounded-sine-render', bytes: 20 * 1048576 });
  try {
    const { bytes, manifest } = await renderPhysicalStudyCue(source, { signal });
    if (!isCurrent()) fail('The selected branch changed before audio preparation completed.');
    const player = createPreparedWavePrelisten({ audio, resourceBudget, onState });
    const artifact = prepareExportArtifact({ bytes, immutableSourceRef: source.traceHash, formatVersion: manifest.schema, mediaType: 'audio/wav',
      suggestedFilename: 'physical-reference.wav', budgetAdapter: resourceBudget });
    return { manifest, state: player.state,
      play: () => player.play({ file: { manifest, artifact }, source: { name: source.name, kind: 'physical-study', revision: source.traceHash, sourceRef: manifest.pcmHash }, isCurrent }),
      async close() {
        const receipt = player.dispose(); await receipt.completion;
        if (receipt.outcome !== 'complete') fail('The reference audio output has unresolved ownership.');
        artifact.discard();
      } };
  } finally { workspace.release(); }
}
