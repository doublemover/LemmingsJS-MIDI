import { expect } from 'chai';
import { residual, referencePcm } from '../scripts/SpectralQuality.js';

describe('spectral quality evidence', () => {
  it('distinguishes an in-band waveform from a folded image and preserves sub-frame alignment', () => {
    const phase = t => 2 * Math.PI * t / 32;
    const source = t => Math.sin(phase(t)) + 0.5 * Math.sin(2 * Math.PI * 0.74 * t);
    const reference = referencePcm(source, 4096, 0.25);
    const clean = Float32Array.from(reference, (_, i) => Math.sin(phase(i - 0.25)));
    const folded = Float32Array.from(reference, (_, i) => source(i - 0.25));
    expect(residual(clean, reference, -60).passed).to.equal(true);
    const rejected = residual(folded, reference, -60);
    expect(rejected.passed).to.equal(false);
    expect(rejected.residualDb).to.be.closeTo(-6.02, 0.05);
    expect(rejected.residualFractions[1]).to.be.greaterThan(0.99);
  });
  it('rejects silence, changed duration and invalid samples even outside the last full FFT window', () => {
    const plane = new Float32Array(1301).fill(0.25);
    expect(() => residual(plane, new Float32Array(1301), -20)).to.throw('energy');
    expect(() => residual(plane, plane.subarray(1), -20)).to.throw('domain');
    const broken = plane.slice(); broken[1300] = NaN;
    expect(() => residual(broken, plane, -20)).to.throw('Nonfinite');
    expect(residual(new Float32Array(1301), plane, -20).passed).to.equal(false);
  });
});
