import { freezeData, canonicalDataText } from '../../core/CanonicalData.js';

export const SPECTRAL_FREEZE_REVISION = 'owned-radix2-stft-freeze-v3-linked-polarity';
export const ROLLING_GRAIN_REVISION = 'linked-stereo-rolling-grains-v1';
export function prepareRollingGrainProfile(raw, sampleRate) {
  const breath = raw.mode === 'breath-imprint';
  const p = { windowMs: breath ? 160 : 320, pitchRatio: 1, blur01: .15, scan01: .5, thawSeconds: .25, maximumHoldSeconds: 12, ...raw };
  if (![44100,48000,96000].includes(sampleRate) || !['dust-loop','breath-imprint'].includes(p.mode) ||
      Object.keys(p).some(key => !['mode','windowMs','pitchRatio','blur01','scan01','thawSeconds','maximumHoldSeconds'].includes(key)) ||
      !Number.isInteger(p.windowMs) || p.windowMs < (breath ? 80 : 120) || p.windowMs > (breath ? 240 : 600) ||
      ![p.pitchRatio,p.scan01,p.blur01,p.thawSeconds,p.maximumHoldSeconds].every(Number.isFinite) ||
      p.pitchRatio < .5 || p.pitchRatio > 2 || p.scan01 < 0 || p.scan01 > 1 || p.blur01 < 0 || p.blur01 > 1 ||
      p.thawSeconds < .02 || p.thawSeconds > 2 || p.maximumHoldSeconds < .1 || p.maximumHoldSeconds > 15)
    throw new RangeError('Choose a supported rolling capture window, pitch, scan, blur and thaw.');
  const frames = Math.round(p.windowMs * sampleRate / 1000);
  return freezeData({ revision: ROLLING_GRAIN_REVISION, sampleRate, parameters: p, windowFrames: frames, hopFrames: 128,
    grainFrames: 2 * Math.round(sampleRate * (breath ? .012 : .024)), windowId: 'hann-2048-v1',
    stateBytes: frames * 16 + 16384 + 131072, captureTransportBytes: 131072, maximumUnacknowledgedCaptures: 4,
    processingLatencyFrames: 0, maximumTailFrames: Math.ceil((p.maximumHoldSeconds + p.thawSeconds) * sampleRate) + 128,
    maximumLinearGain: 1, maximumOutputAmplitude: 32, gainBoundDomain: 'bounded-history-input-peak',
    phaseMode: 'two-overlapping-linked-stereo-grains', capturePolicy: 'next-complete-128-frame-boundary',
    latencyPolicy: 'immediate-dry;capture-needs-complete-history', captureNormalization: 'unity-no-silence-boost',
    storagePolicy: 'two-private-stereo-rolling-windows;no-project-pcm' });
}
export function prepareSpectralFreezeProfile(raw = {}, sampleRate = 48000) {
  if (raw && Object.getPrototypeOf(raw) === Object.prototype && Object.hasOwn(raw, 'mode')) return prepareRollingGrainProfile(raw, sampleRate);
  if (![44100, 48000, 96000].includes(sampleRate) || !raw || Object.getPrototypeOf(raw) !== Object.prototype ||
      Object.keys(raw).some(key => !['fftSize', 'thawSeconds', 'maximumHoldSeconds', 'pitchRatio', 'blur01', 'dampingHz'].includes(key))) throw new TypeError('Invalid spectral freeze profile.');
  const p = { fftSize: 1024, thawSeconds: 0.15, maximumHoldSeconds: 12, pitchRatio: 1, blur01: 0, dampingHz: 12000, ...raw };
  if (![512, 1024, 2048].includes(p.fftSize) || ![p.thawSeconds, p.maximumHoldSeconds, p.pitchRatio, p.blur01, p.dampingHz].every(Number.isFinite) ||
      p.thawSeconds < 0.02 || p.thawSeconds > 2 || p.maximumHoldSeconds < 0.1 || p.maximumHoldSeconds > 30 || p.pitchRatio < 0.5 || p.pitchRatio > 2 ||
      p.blur01 < 0 || p.blur01 > 1 || p.dampingHz < 1000 || p.dampingHz > sampleRate * 0.45) throw new RangeError('Spectral window, hold, resynthesis or damping exceeds its prepared domain.');
  const n = p.fftSize, bins = n / 2 + 1;
  return freezeData({ revision: SPECTRAL_FREEZE_REVISION, sampleRate, parameters: p, hopFrames: n / 4, bins,
    stateBytes: (8 * n + 10 * bins + 4) * 8 + n * 4 + 131072, captureTransportBytes: 131072, maximumUnacknowledgedCaptures: 4, processingLatencyFrames: n,
    maximumTailFrames: Math.ceil((p.maximumHoldSeconds + p.thawSeconds) * sampleRate) + n * 2,
    maximumLinearGain: 2, maximumOutputAmplitude: 64, gainBoundDomain: 'bounded-history-input-peak;not-a-frozen-output-energy-bound',
    windowId: 'periodic-sqrt-hann', overlapNormalization: 0.5,
    phaseMode: 'per-channel-instantaneous-frequency;link-exact-copies-and-inversions;conjugate-symmetric-real-resynthesis',
    capturePolicy: 'next-global-hop-after-request-and-complete-connected-input-window',
    latencyPolicy: 'causal-N-frame-overlap-add;dry-preservation-is-an-explicit-host-choice',
    captureNormalization: 'attenuate-only-spectral-L1-bound-to-half-window-input-peak;no-silence-boost',
    storagePolicy: 'bounded-spectral-and-overlap-state;no-source-PCM-archive',
    qualification: 'digital-fixtures-only;device-cost-and-listening-unqualified' });
}
export const spectralFreezeIdentity = profile => canonicalDataText({ revision: profile.revision, sampleRate: profile.sampleRate, parameters: profile.parameters,
  hopFrames: profile.hopFrames, windowId: profile.windowId, overlapNormalization: profile.overlapNormalization, phaseMode: profile.phaseMode }).text;
