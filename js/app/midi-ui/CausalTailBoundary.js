// Scan the complete bounded render. A silent gap before a delayed return is
// never enough to conclude that the effect's tail has finished.
export const CAUSAL_TAIL_THRESHOLD = 0.0001;
export function resolveCausalTail({ firstFrame, endFrame, renderedEnd, lastAbove, sampleRate }) {
  if (![firstFrame,endFrame,renderedEnd,lastAbove].every(Number.isSafeInteger) || firstFrame < 0 || endFrame <= firstFrame ||
      renderedEnd < endFrame || lastAbove < -1 || lastAbove >= renderedEnd || ![44100,48000,96000].includes(sampleRate))
    throw new RangeError('Invalid measured tail boundary.');
  const guardFrames = Math.ceil(sampleRate * 0.05);
  const selectedEnd = lastAbove < endFrame ? endFrame : Math.min(renderedEnd, lastAbove + 1 + guardFrames);
  return Object.freeze({ frames:selectedEnd-firstFrame,renderedEndSourceFrame:selectedEnd,threshold:Object.freeze({
    peakAmplitude:CAUSAL_TAIL_THRESHOLD,decibelsFullScale:-80,guardFrames,lastAboveFrame:lastAbove<endFrame?null:lastAbove,
    evaluatedEndSourceFrame:renderedEnd,trimmedFrames:renderedEnd-selectedEnd,scope:'maximum-absolute-sample-over-all-exported-channels'
  }) });
}
