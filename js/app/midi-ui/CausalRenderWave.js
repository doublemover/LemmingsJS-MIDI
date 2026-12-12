import { canonicalDataText } from '../../core/CanonicalData.js';

const failure = (code,message) => Object.assign(new Error(message),{name:'CausalRenderError',code});
const MAX_BYTES = 64 * 1048576;
const ascii = (view, at, value) => { for (let index = 0; index < value.length; index++) view.setUint8(at + index, value.charCodeAt(index)); };
export const encodeCausalRenderWave = (pcm, frames, rate, manifest) => {
  if (!(pcm instanceof Uint8Array) || !(pcm.buffer instanceof ArrayBuffer) || !Number.isSafeInteger(frames) ||
      frames < 1 || frames > (MAX_BYTES - 64) / 8 || pcm.byteLength !== frames * 8 ||
      ![44100,48000,96000].includes(rate) || manifest?.sampleRate !== rate || manifest.frames !== frames ||
      manifest.channels !== 2 || manifest.sampleFormat !== 'ieee-float32-le')
    throw failure('wav-format', 'Expected a bounded stereo Float32 render matching its declared frames and sample rate.');
  // Check the encoded precision as well. A finite Float64 producer can
  // overflow when narrowed to Float32. Signed zero and headroom are valid.
  const samples = new DataView(pcm.buffer,pcm.byteOffset,pcm.byteLength);
  for (let i=0;i<pcm.byteLength;i+=4) if (!Number.isFinite(samples.getFloat32(i,true)))
    throw failure('nonfinite-pcm', 'The WAV contains a nonfinite Float32 sample.');
  const metadata = canonicalDataText(manifest, { maxBytes: 262144, maxNodes: 32768 }).bytes, padded = metadata.length + metadata.length % 2;
  const length = 64 + pcm.byteLength + padded;
  if (!Number.isSafeInteger(length) || length > MAX_BYTES || length - 8 > 0xffffffff) throw failure('wav-capacity', 'This render exceeds the classic stereo RIFF limit.');
  const bytes = new Uint8Array(length), view = new DataView(bytes.buffer);
  ascii(view, 0, 'RIFF'); view.setUint32(4, length - 8, true); ascii(view, 8, 'WAVE'); ascii(view, 12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 3, true); view.setUint16(22, 2, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 8, true); view.setUint16(32, 8, true); view.setUint16(34, 32, true);
  ascii(view, 36, 'fact'); view.setUint32(40, 4, true); view.setUint32(44, frames, true); ascii(view, 48, 'data'); view.setUint32(52, pcm.length, true); bytes.set(pcm, 56);
  const at = 56 + pcm.length; ascii(view, at, 'lmjs'); view.setUint32(at + 4, metadata.length, true); bytes.set(metadata, at + 8); return bytes;
};
