// https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html
// Bound every RGB change, including small changes and saturated red. This
// deliberately overcounts the candidate area. It does not infer flash rate
// from screenshot capture time or claim any guarantee between captures.
const fieldWidth = 341, fieldHeight = 256;
export const fieldAreaLimit = fieldWidth * fieldHeight / 4;
const linear = Float64Array.from({ length: 256 }, (_, n) => {
  const s = n / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});
const luminance = (bytes, i) => 0.2126 * linear[bytes[i]] + 0.7152 * linear[bytes[i + 1]] + 0.0722 * linear[bytes[i + 2]];

export function desktopMotionArea(previous, next) {
  const { width, height, data: b } = next, { data: a } = previous;
  if (width !== previous.width || height !== previous.height || width < fieldWidth || height < fieldHeight ||
      a.length !== b.length || a.length !== width * height * 4) throw new RangeError('Expected matching CSS-pixel RGBA frames.');
  const columns = new Uint16Array(width), ring = new Uint8Array(width * fieldHeight);
  let changed = 0, general = 0, maximum = 0;
  for (let y = 0; y < height; y++) {
    let count = 0;
    const row = y % fieldHeight * width;
    for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
      const delta = +(a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]);
      if (delta) {
        changed++;
        const left = luminance(a, i), right = luminance(b, i);
        if (Math.min(left, right) < 0.8 && Math.abs(left - right) >= 0.1) general++;
      }
      columns[x] += delta - ring[row + x]; ring[row + x] = delta;
      count += columns[x];
      if (x >= fieldWidth) count -= columns[x - fieldWidth];
      if (count > maximum) maximum = count;
    }
  }
  return { changed, general, maximum };
}
