// Keep the two exact one-dimensional subspaces of a stereo stream intact.
// Independent spectral phase estimates can otherwise decorrelate even duplicate
// input. Once stereo content enters the history the tail must remain stereo.
export class StretchStereoHistory {
  constructor() { this.reset(); }
  reset() { this.equal = true; this.opposite = true; }
  observe(left, right, count) {
    if (!this.equal && !this.opposite) return;
    for (let i = 0; i < count; i++) {
      if (left[i] !== right[i]) this.equal = false;
      if (left[i] !== -right[i]) this.opposite = false;
      if (!this.equal && !this.opposite) return;
    }
  }
  write(left, right, offset, l, r) {
    if (this.equal) { left[offset] = right[offset] = (l + r) * 0.5; }
    else if (this.opposite) { left[offset] = (l - r) * 0.5; right[offset] = -left[offset]; }
    else { left[offset] = l; right[offset] = r; }
  }
}
