import { GRAIN_WINDOW } from './GrainWindow.js';
import { createOwnedEffectState } from './OwnedEffectState.js';
import { prepareRollingGrainProfile, spectralFreezeIdentity } from '../../../midi/content/SpectralFreezeProfile.js';

const hashWord = (bits, index) => {
  let x = bits ^ Math.imul(index + 1, 0x9e3779b1);
  x = Math.imul(x ^ x >>> 16, 0x7feb352d);
  x = Math.imul(x ^ x >>> 15, 0x846ca68b);
  return (x ^ x >>> 16) >>> 0;
};
const numbers = ['frame','availableFrames','captureSerial','captureStartFrame','captureEndFrame','captureRequestFrame','capturedRequestFrame',
  'faults','mix','leftSample','rightSample','filterL','filterR','energy','nonzero','captureEnergy','rollingHash','captureHash','position','nextStart','phase','count'];
const flags = ['sourceAvailable','holdRequested','holding','muted','capturedSilence'];

// Snapshot by preserving each sample immediately before its next overwrite.
// Capture and recapture both cost constant work, independent of window size.
export class RollingGrainHold {
  constructor({ sampleRate, parameters, startFrame = 0, sourceAvailable = true }) {
    if (!Number.isSafeInteger(startFrame) || startFrame < 0 || typeof sourceAvailable !== 'boolean') throw new TypeError('Invalid rolling capture frontier.');
    this.profile = prepareRollingGrainProfile(parameters, sampleRate);
    this.parameters = this.profile.parameters;
    this.identity = spectralFreezeIdentity(this.profile);
    const n = this.profile.windowFrames;
    this.live = new Float32Array(n * 2);
    this.bits = new Uint32Array(this.live.buffer);
    this.frozen = new Float32Array(n * 2);
    this.grains = new Float64Array(2);
    for (const key of numbers) this[key] = 0;
    for (const key of flags) this[key] = false;
    this.frame = startFrame; this.sourceAvailable = sourceAvailable;
    this.captureStartFrame = this.captureEndFrame = this.captureRequestFrame = this.capturedRequestFrame = -1;
    this.fade = 1 / (sampleRate * this.parameters.thawSeconds);
    this.maxHold = Math.ceil(sampleRate * this.parameters.maximumHoldSeconds);
    this.breath = this.parameters.mode === 'breath-imprint';
    this.cutoff = 1 - Math.exp(-2 * Math.PI * (this.breath ? 2600 : 12500) / sampleRate);
    this.stateTransfer = createOwnedEffectState({ kernel: this, identity: this.identity,
      arrays: [this.live, this.frozen, this.grains],
      scalars: [...numbers.map(name => ({ name, type: 'number' })), ...flags.map(name => ({ name, type: 'boolean' }))],
      validate: data => {
        const read = data.named, frame = read('frame'), end = read('captureEndFrame');
        for (const name of ['frame','availableFrames','captureSerial','faults','nonzero','position','phase','nextStart','count'])
          if (!Number.isSafeInteger(read(name)) || read(name) < 0) throw new Error('Invalid grain frontier.');
        for (const name of ['captureHash','rollingHash']) if ((read(name) >>> 0) !== read(name)) throw new Error('Invalid window checksum.');
        if (read('mix') < 0 || read('mix') > 1 || read('nonzero') > n * 2 || read('availableFrames') > n ||
          read('position') >= n || read('nextStart') >= n || read('phase') >= this.profile.grainFrames / 2 ||
          read('count') > 2 || !Number.isSafeInteger(end) || end > frame || (read('captureSerial') ?
          end < n || end % 128 || read('captureStartFrame') !== end - n || read('capturedRequestFrame') < 0 || read('capturedRequestFrame') >= end :
          end !== -1 || read('captureStartFrame') !== -1 || read('holding') || read('mix'))) throw new Error('Invalid rolling window ownership.');
        if (read('holding') && !read('holdRequested') || read('energy') < 0 || read('energy') > n * 2048 ||
          read('captureEnergy') < 0 || read('captureEnergy') > n * 2048) throw new Error('Invalid rolling capture energy.');
        for (const name of ['captureRequestFrame','capturedRequestFrame'])
          if (!Number.isSafeInteger(read(name)) || read(name) < -1 || read(name) > frame) throw new Error('Invalid grain request.');
        for (const name of ['leftSample','rightSample','filterL','filterR']) if (Math.abs(read(name)) > 32) throw new Error('Invalid grain output.');
        for (let i = 0; i < 2 * n; ++i) if (Math.abs(data.planes[0].read(i)) > 32 || Math.abs(data.planes[1].read(i)) > 32)
          throw new Error('Invalid grain sample.');
        for (let i = 0; i < 2; ++i) if (data.planes[2].read(i) < 0 || data.planes[2].read(i) >= n) throw new Error('Invalid grain origin.');
      } });
  }
  write(index, value, preserve) {
    const old = this.live[index];
    if (preserve) this.frozen[index] = old;
    const before = old === 0 ? 0 : hashWord(this.bits[index], index);
    this.live[index] = value;
    const next = this.live[index];
    this.rollingHash = (this.rollingHash ^ before ^ (next === 0 ? 0 : hashWord(this.bits[index], index))) >>> 0;
    this.nonzero += Number(next !== 0) - Number(old !== 0);
    this.energy = this.nonzero ? Math.max(0, this.energy + next * next - old * old) : 0;
  }
  read(offset, channel, age) {
    const index = (this.captureEndFrame + offset) % this.profile.windowFrames * 2 + channel;
    return offset < age ? this.frozen[index] : this.live[index];
  }
  sample(left, right, hold = 0, sourceAvailable = this.sourceAvailable) {
    this.leftSample = this.rightSample = 0;
    if (this.muted) { this.frame++; return; }
    if (!Number.isFinite(left) || !Number.isFinite(right) || Math.abs(left) > 32 || Math.abs(right) > 32 ||
        typeof sourceAvailable !== 'boolean' || hold !== 0 && hold !== 1 || !Number.isSafeInteger(this.frame + 1)) {
      this.faults++; this.panic(); this.frame++; return;
    }
    const n = this.profile.windowFrames, offset = this.frame % n * 2;
    this.sourceAvailable = sourceAvailable;
    this.availableFrames = sourceAvailable ? Math.min(n, this.availableFrames + 1) : 0;
    if (this.holdRequested !== !!hold) {
      this.holdRequested = !!hold;
      this.captureRequestFrame = hold ? this.frame : -1;
      if (!hold) this.holding = false;
    }
    if (!sourceAvailable) this.captureRequestFrame = -1;
    const preserve = this.captureEndFrame >= 0 && this.frame - this.captureEndFrame < n;
    this.write(offset, sourceAvailable ? left : 0, preserve);
    this.write(offset + 1, sourceAvailable ? right : 0, preserve);
    ++this.frame;
    if (this.captureRequestFrame >= 0 && this.availableFrames === n && this.frame % 128 === 0) {
      this.captureSerial++; this.capturedRequestFrame = this.captureRequestFrame; this.captureRequestFrame = -1;
      this.captureEndFrame = this.frame; this.captureStartFrame = this.frame - n;
      this.capturedSilence = !this.nonzero;
      this.captureEnergy = this.capturedSilence ? 0 : Math.min(n * 2048, Math.max(Number.MIN_VALUE, this.energy));
      this.captureHash = this.rollingHash; this.holding = true;
      this.count = this.phase = this.mix = 0;
      this.nextStart = this.position = Math.round(this.parameters.scan01 * (n - 1));
    }
    // The first write after capture must preserve offset zero before
    // readers advance. Until then the live ring still holds the entire cut.
    const age = this.frame - this.captureEndFrame;
    if (age >= this.maxHold) this.holding = false;
    this.mix = this.holding ? Math.min(1, this.mix + this.fade) : Math.max(0, this.mix - this.fade);
    if (!this.mix || this.capturedSilence) { this.filterL = this.filterR = 0; return; }
    const length = this.profile.grainFrames, half = length / 2;
    if (this.phase === 0) {
      this.grains[1] = this.grains[0];
      const jitter = (hashWord(this.captureHash, this.position) / 4294967296 - .5) * half * this.parameters.blur01;
      this.grains[0] = (n + this.nextStart + jitter) % n;
      this.position = (this.position + 1) % n;
      this.nextStart = (this.nextStart + Math.round(half * (this.breath ? .25 : .75))) % n;
      this.count = Math.min(2, this.count + 1);
    }
    let l = 0, r = 0;
    const weight = GRAIN_WINDOW[Math.floor(this.phase * 2048 / length)];
    for (let i = 0; i < this.count; i++) {
      const pos = (this.grains[i] + (this.phase + i * half) * this.parameters.pitchRatio) % n;
      const first = Math.floor(pos), second = (first + 1) % n, t = pos - first, gain = i ? 1 - weight : weight;
      l += gain * (this.read(first, 0, age) * (1 - t) + this.read(second, 0, age) * t);
      r += gain * (this.read(first, 1, age) * (1 - t) + this.read(second, 1, age) * t);
    }
    this.phase = (this.phase + 1) % half;
    const alpha = this.breath ? this.cutoff / (1 + 3 * Math.min(1, age / this.profile.sampleRate)) : this.cutoff;
    this.filterL += alpha * (l - this.filterL); this.filterR += alpha * (r - this.filterR);
    this.leftSample = this.mix * this.filterL; this.rightSample = this.mix * this.filterR;
  }
  panic() {
    this.live.fill(0); this.frozen.fill(0); this.grains.fill(0);
    this.holding = this.holdRequested = false; this.muted = true; this.captureRequestFrame = -1;
    this.filterL = this.filterR = this.leftSample = this.rightSample = this.mix = this.energy = this.nonzero = this.rollingHash = 0;
  }
  captureReceipt() {
    if (!this.captureSerial) return null;
    return Object.freeze({ schema: 'lemmings-grain-capture/v1', revision: this.profile.revision, configurationKey: this.identity,
      sampleRate: this.profile.sampleRate, hopFrames: 128, serial: this.captureSerial, requestFrame: this.capturedRequestFrame,
      startFrame: this.captureStartFrame, endFrame: this.captureEndFrame, processedThroughFrame: this.frame,
      sourceWindowFrames: this.profile.windowFrames, captureEnergy: this.captureEnergy, capturedSilence: this.capturedSilence,
      contentChecksum: this.captureHash, acousticReceipt: false });
  }
  diagnostics() {
    return { revision: this.profile.revision, frame: this.frame, captureSerial: this.captureSerial, captureStartFrame: this.captureStartFrame,
      captureEndFrame: this.captureEndFrame, capturedSilence: this.capturedSilence, sourceAvailable: this.sourceAvailable,
      contentChecksum: this.captureHash, grainCount: this.count, mix: this.mix, faults: this.faults, portableMaterial: false,
      state: this.muted ? 'quarantined' : this.holding ? 'frozen' : this.mix > 0 ? 'releasing' : !this.sourceAvailable ?
        'source-unavailable' : this.captureRequestFrame >= 0 ? 'capture-pending' : this.availableFrames < this.profile.windowFrames ? 'warming' : 'ready' };
  }
  snapshotInto(bytes) { return this.stateTransfer.write(bytes); }
  restoreFrom(bytes) { return this.stateTransfer.restore(bytes); }
  get snapshotBytes() { return this.stateTransfer.byteLength; }
}
