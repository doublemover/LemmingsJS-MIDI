import { releaseAudioResourceAfterRetirement } from './AudioResourceLeases.js';
import { createProcgenRetirementScope } from '../procgen/ProcgenRetirement.js';

const frames = 2048;
export function measureLaneSignal(left, right, audioTime, previous = null) {
  if (!left?.length || left.length !== right?.length || !Number.isFinite(audioTime) || audioTime < 0) return null;
  let peak = 0, sum = 0;
  for (let i = 0; i < left.length; i++) {
    const a = left[i], b = right[i];
    peak = Math.max(peak, Math.abs(a), Math.abs(b));
    sum += a * a + b * b;
  }
  if (!Number.isFinite(sum)) return null;
  if (previous && (audioTime < previous.audioTime || audioTime - previous.audioTime > 0.5)) previous = null;
  const held = previous && audioTime < previous.holdUntil && previous.heldPeak > peak;
  return Object.freeze({ source: 'browser-lane-post-fader', audioTime, windowFrames: left.length,
    peak, rms: Math.sqrt(sum / (2 * left.length)), heldPeak: held ? previous.heldPeak : peak,
    holdUntil: held ? previous.holdUntil : audioTime + 0.5, fullScale: peak >= 1, acousticReceipt: false });
}

// A single selected-lane observer borrows the existing post-fader donor. Each
// channel is read independently so antiphase samples do not cancel in a downmix.
export function createLaneSignalMeter({ context, resources, owner, generation, laneId, buses }) {
  if (!context?.createAnalyser || !context.createChannelSplitter || context.state !== 'running') throw new Error('Browser signal analysis is unavailable.');
  const lease = resources.reserve({ owner, generation, kind: 'lane-signal-observer', bytes: frames * 2 * 4, estimateBytes: 128 * 1024, consumerOwned: true });
  const scope = createProcgenRetirementScope(), abort = new AbortController(), channels = [];
  let pin, splitter, ready = false, last = null, fault = null, connected = false, started = 0;
  const close = () => {
    if (scope.getReceipt()) return scope.getReceipt();
    const receipt = scope.retire([
      { name: 'close-admission', run: () => { ready = false; abort.abort(); last = null; } },
      { name: 'donor', run: () => { if (connected) pin.node.disconnect(splitter); } },
      { name: 'splitter', run: () => splitter?.disconnect() },
      ...channels.map(({ analyser }, i) => ({ name: 'channel-' + i, run: () => analyser.disconnect() })),
      { name: 'lane-pin', run: () => pin?.release() }
    ]);
    releaseAudioResourceAfterRetirement(lease, receipt);
    return receipt;
  };
  try {
    pin = buses.pin({ sourceBusId: 'lane:' + laneId, tap: 'post-fader', inputLayout: 'audioStereo' });
    if (!pin) throw new Error('The selected local lane is unavailable.');
    splitter = context.createChannelSplitter(2);
    for (let i = 0; i < 2; i++) {
      const analyser = context.createAnalyser();
      channels.push({ analyser, samples: new Float32Array(frames) });
      analyser.fftSize = frames; splitter.connect(analyser, i);
    }
    pin.node.connect(splitter); connected = true;
    pin.onUnavailable(close);
    pin.confirmReady({ signal: abort.signal }).then(() => {
      if (!abort.signal.aborted) { started = context.currentTime; ready = true; }
    }).catch(error => {
      if (!abort.signal.aborted) { fault = error; try { close(); } catch (failure) { fault = failure; } }
    });
  } catch (error) { close(); throw error; }
  return Object.freeze({ laneId, close, read() {
    if (fault) throw fault;
    if (abort.signal.aborted || !pin.isActive() || context.state !== 'running') throw new Error('The local signal source has retired.');
    const now = context.currentTime;
    if (!ready || (now - started) * context.sampleRate < frames) return null;
    if (last?.audioTime === now) return last;
    for (const { analyser, samples } of channels) analyser.getFloatTimeDomainData(samples);
    last = measureLaneSignal(channels[0].samples, channels[1].samples, now, last);
    if (!last) throw new Error('The lane has no finite signal reading.');
    return last;
  } });
}

// Capture only on explicit display demand. Both taps are side branches.
// The post window has its own processing latency, so subtraction would
// misreport a gain change whenever a transient crosses the window edge.
export function createProtectionMeter({ context, resources, owner, generation, before, after, compressor = null }) {
  if (!context?.createAnalyser || !context.createChannelSplitter || context.state !== 'running' || !before || !after)
    throw new Error('Stereo protection taps are unavailable.');
  const lease = resources.reserve({ owner, generation, kind: 'stereo-protection-monitor', bytes: frames * 4 * 4,
    estimateBytes: 256 * 1024, consumerOwned: true });
  const scope = createProcgenRetirementScope(), releases = [], taps = [];
  const close = () => {
    if (scope.getReceipt()) return scope.getReceipt();
    const receipt = scope.retire(releases.reverse());
    releaseAudioResourceAfterRetirement(lease, receipt); return receipt;
  };
  try {
    for (const source of [before,after]) {
      const splitter = context.createChannelSplitter(2), channels = [];
      releases.push({ name: 'splitter-' + taps.length, run: () => splitter.disconnect() });
      for (let i = 0; i < 2; i++) {
        const analyser = context.createAnalyser();
        releases.push({ name: 'observer-' + taps.length + '-' + i, run: () => analyser.disconnect() });
        analyser.fftSize = frames; splitter.connect(analyser,i);
        channels.push({ analyser, samples: new Float32Array(frames) });
      }
      source.connect(splitter);
      releases.push({ name: 'tap-' + taps.length, run: () => source.disconnect(splitter) });
      taps.push(channels);
    }
  } catch (error) { close(); throw error; }
  const started = context.currentTime;
  let latest = null;
  return Object.freeze({ close, read() {
    const now = context.currentTime;
    if (scope.getReceipt() || context.state !== 'running' || (now-started)*context.sampleRate < frames) return null;
    if (latest && now >= latest.audioTime && now-latest.audioTime < .1) return latest;
    const measure = (channels, prior) => {
      for (const { analyser, samples } of channels) analyser.getFloatTimeDomainData(samples);
      const result = measureLaneSignal(channels[0].samples,channels[1].samples,now,prior);
      if (!result) throw new Error('Protection taps did not return finite stereo samples.');
      return Object.freeze({ ...result, source: owner });
    };
    const reduction = compressor?.reduction;
    latest = Object.freeze({ scope: owner, audioTime: now, sampleRate: context.sampleRate, frames,
      before: measure(taps[0],latest?.before), after: measure(taps[1],latest?.after),
      compressorReductionDb: Number.isFinite(reduction) ? reduction : null,
      scopeNote: 'independent-digital-windows;not-time-aligned-or-intersample-peak', acousticReceipt: false });
    return latest;
  } });
}
