import { validateAudioAssetRef } from '../../app/midi-ui/AudioAssetRef.js';
import { freezeData, canonicalDataText } from '../../core/CanonicalData.js';

const finite = (value, lo, hi) => Number.isFinite(value) && value >= lo && value <= hi;
export function validateImpulseResponseDescriptor(value) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype || Object.keys(value).some(key => !['schema', 'asset', 'layout', 'predelaySeconds', 'normalizationMode', 'referenceGain01', 'maximumLinearGain', 'latency'].includes(key)) ||
      value.schema !== 'lemmings-impulse-response/v1' || !['mono', 'stereo', 'true-stereo'].includes(value.layout) || !finite(value.predelaySeconds, 0, 0.1) ||
      !['none', 'native-rms'].includes(value.normalizationMode) || !finite(value.referenceGain01, 0, 2) || !finite(value.maximumLinearGain, 0, 16) ||
      value.latency !== 'unknown-native-implementation') throw new TypeError('Invalid or unsupported native impulse-response descriptor.');
  const asset = validateAudioAssetRef(value.asset), channels = value.layout === 'mono' ? 1 : value.layout === 'stereo' ? 2 : 4;
  if (asset.kind !== 'impulse-response' || asset.channels !== channels || asset.loopMarkers) throw new TypeError('Impulse layout differs from its encoded asset or declares an unsupported loop.');
  const result = { schema: value.schema, asset, layout: value.layout, predelaySeconds: value.predelaySeconds, normalizationMode: value.normalizationMode,
    referenceGain01: value.referenceGain01, maximumLinearGain: value.maximumLinearGain, latency: 'unknown-native-implementation' };
  canonicalDataText(result, { maxBytes: 8192, maxNodes: 256 }); return freezeData(result);
}

// One calibration for worker admission, live nodes and offline receipt checks.
export function impulseResponseGain(descriptor, sampleRate, rms, absoluteSums) {
  const channels = descriptor.asset.channels;
  if (![44100,48000,96000].includes(sampleRate) || !Number.isFinite(rms) || rms < 0 ||
      !Array.isArray(absoluteSums) || absoluteSums.length !== channels || absoluteSums.some(value => !Number.isFinite(value) || value < 0))
    throw new TypeError('Impulse calibration needs the exact rate and channel measurements.');
  const normalizationScale = descriptor.normalizationMode === 'none' ? 1
    : 0.00125 / Math.max(0.000125, rms) * 44100 / sampleRate * (channels === 4 ? 0.5 : 1);
  // Sum all four paths to cover either row of the true-stereo matrix.
  const coefficientBound = channels === 4 ? absoluteSums.reduce((sum, value) => sum + value, 0) : Math.max(...absoluteSums);
  return { normalizationScale, linearGainBound: coefficientBound * normalizationScale * descriptor.referenceGain01 };
}
