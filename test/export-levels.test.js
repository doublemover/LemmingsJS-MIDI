import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { encodeOwnedAudioWav } from '../js/app/midi-ui/OwnedAudioWav.js';
import { inspectExport, readR128Summary } from '../scripts/measure-export-levels.mjs';

function wave(values) {
  const pcm = new Uint8Array(Float32Array.from(values).buffer);
  return encodeOwnedAudioWav(pcm,values.length/2,48000,{ schema:'levels-fixture', tap:'pre-master',channels:2,frames:values.length/2,sampleRate:48000,
    pcmHash:createHash('sha256').update(pcm).digest('hex') });
}
describe('source-bound export levels', () => {
  it('measures stereo energy without cancellation and never invents a peak estimate', () => {
    const { result } = inspectExport(wave([1,-1,0,0]));
    assert.equal(result.rms,Math.SQRT1_2); assert.equal(result.atOrAboveFullScale,2);
    assert.ok(Math.abs(result.crestFactorDb-3.01029995664)<1e-9);
    assert.equal(inspectExport(wave([0,0])).result.crestFactorDb,null);
    assert.equal(result.truePeakDbtp,undefined);
  });
  it('refuses changed PCM, mismatched frame metadata and nonfinite audio', () => {
    for (const at of [44,52,56]) { const bytes = wave([.5,-.5]); bytes[at]++; assert.throws(() => inspectExport(bytes)); }
    assert.throws(() => inspectExport(wave([NaN,.1])),/Nonfinite/);
  });
  it('reports gated silence and true peak separately and fails closed on missing measurements', () => {
    const silent = readR128Summary('Summary: I: -70.0 LUFS LRA: 0.0 LU Peak: -inf dBFS');
    assert.equal(silent.integratedLufs,null); assert.equal(silent.truePeakDbtp,null);
    assert.equal(readR128Summary('Summary: I: -18.4 LUFS LRA: 1.0 LU Peak: 0.5 dBFS').atOrAboveTruePeakFullScale,true);
    assert.throws(() => readR128Summary('Summary: I: -18.4 LUFS'));
  });
});
