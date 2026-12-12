import { encodeUtf8 } from '../../../core/CanonicalData.js';
import { prepareSympatheticNetworkProfile, sympatheticNetworkIdentity, NETWORK_PICKUP_CONTROLS } from '../../../midi/content/SympatheticNetworkProfile.js';
import { createOwnedEffectState } from './OwnedEffectState.js';

export class SympatheticNetworkKernel {
  constructor({ sampleRate = 48000, parameters } = {}) {
    this.profile = prepareSympatheticNetworkProfile(parameters, sampleRate); this.identity = sympatheticNetworkIdentity(this.profile);
    const count = this.profile.modeCount, edges = this.profile.edges.length; this.state = new Float64Array(count * 4); this.coefficients = new Float64Array(count * 6);
    this.edgeIndices = new Uint32Array(edges * 2); this.edgeCoefficients = new Float64Array(edges * 2); this.lossMasks = new Float64Array(8); this.lossDepths = new Float64Array(this.profile.lossMasks.length * count); this.lossFactors = new Float64Array(this.profile.lossMasks.length ? count : 0);
    this.pickupPositions = new Float64Array(8); this.pickupGrid = Float64Array.from(this.profile.pickupGrid?.weights || []); this.pickupWeights = new Float64Array(this.profile.pickupGrid ? count * 2 : 0);
    if (this.profile.pickupGrid) { const grid = this.profile.pickupGrid; for (let index = 0; index < 4; index++) this.pickupPositions[index] = this.pickupPositions[index + 4] = Math.fround((index < 2 ? grid.leftPosition : grid.rightPosition)[index % 2 ? 'y01' : 'x01']); }
    for (let index = 0; index < this.profile.lossMasks.length; index++) { const mask = this.profile.lossMasks[index]; this.lossDepths.set(mask.operator ? mask.weights : mask.poleDepths, index * count); }
    for (let index = 0; index < count; index++) { const m = this.profile.modes[index]; this.coefficients.set([m.cosine, m.sine, m.longRadius, m.shortRadius, m.excitation, m.pickup], index * 6); }
    for (let index = 0; index < edges; index++) { const edge = this.profile.edges[index]; this.edgeIndices.set([edge.from, edge.to], index * 2); this.edgeCoefficients.set([edge.cosineDelta, edge.sine], index * 2); }
    this.frame = this.faults = this.leftSample = this.rightSample = 0; this.muted = false; this.couple = this.profile.parameters.couple01; this.damp = this.profile.parameters.damp01;
    this.smoothing = 1 - Math.exp(-1 / (sampleRate * 0.008));
    this.stateTransfer = createOwnedEffectState({ kernel: this, identity: this.profile.revision + ':' + sampleRate, configurationBytes: encodeUtf8(this.identity), arrays: [this.state, this.lossMasks, this.pickupPositions],
      scalars: [...['frame', 'faults', 'leftSample', 'rightSample', 'couple', 'damp'].map(name => ({ name, type: 'number' })), { name: 'muted', type: 'boolean' }], validate: data => {
        for (const name of ['frame', 'faults']) if (!Number.isSafeInteger(data.named(name)) || data.named(name) < 0) throw new Error('Invalid body frontier.');
        for (const name of ['couple', 'damp']) if (data.named(name) < 0 || data.named(name) > 1) throw new Error('Invalid body macro state.');
        for (const name of ['leftSample', 'rightSample']) if (Math.abs(data.named(name)) > 32.000001 || data.named('muted') && data.named(name) !== 0) throw new Error('Invalid body pickup state.');
        for (let index = 0; index < 8; index++) if (data.planes[1].read(index) < 0 || data.planes[1].read(index) > 1 || (index % 4 >= this.profile.lossMasks.length || data.named('muted')) && data.planes[1].read(index) !== 0) throw new Error('Invalid authored mode-loss frontier.');
        for (let index = 0; index < 8; index++) if (data.planes[2].read(index) < 0 || data.planes[2].read(index) > 1 || (!this.profile.pickupGrid || data.named('muted')) && data.planes[2].read(index) !== 0) throw new Error('Invalid authored pickup position frontier.');
        for (let channel = 0; channel < 2; channel++) { let energy = 0; for (let index = 0; index < count * 2; index++) energy += data.planes[0].read(channel * count * 2 + index) ** 2; if (energy > 1024.0001 || data.named('muted') && energy !== 0) throw new Error('Shared-body state exceeds its internal energy or cleared-state bound.'); }
      } });
  }
  setLossMask(index, amount, apply = true) { if (this.muted || !Number.isInteger(index) || index < 0 || index >= this.profile.lossMasks.length || !Number.isFinite(amount) || amount < 0 || amount > 1) throw new TypeError('The prepared body has no matching normalized mode-loss slot.'); if (apply) this.lossMasks[index + 4] = Math.fround(amount); }
  setPickupPosition(name, amount, apply = true) { const index = NETWORK_PICKUP_CONTROLS.indexOf(name); if (this.muted || !this.profile.pickupGrid || index < 0 || !Number.isFinite(amount) || amount < 0 || amount > 1) throw new TypeError('The prepared network has no matching authored observation coordinate.'); if (apply) this.pickupPositions[index + 4] = Math.fround(amount); }
  updatePickups() {
    const grid = this.profile.pickupGrid; if (!grid) return;
    const count = this.profile.modeCount;
    for (let index = 0; index < 4; index++) { const delta = this.pickupPositions[index + 4] - this.pickupPositions[index]; this.pickupPositions[index] = Math.abs(delta) < 1e-12 ? this.pickupPositions[index + 4] : this.pickupPositions[index] + delta * this.smoothing; }
    for (let channel = 0; channel < 2; channel++) {
      const x = this.pickupPositions[channel * 2] * (grid.width - 1), y = this.pickupPositions[channel * 2 + 1] * (grid.height - 1), x0 = Math.min(grid.width - 2, Math.floor(x)), y0 = Math.min(grid.height - 2, Math.floor(y)), dx = x - x0, dy = y - y0;
      const a = (y0 * grid.width + x0) * count, b = a + count, c = a + grid.width * count, d = c + count, triangular = grid.fieldRevision === 'solved-tet4-surface-v1';
      const wa = triangular ? 1 - Math.max(dx, dy) : (1 - dx) * (1 - dy), wb = triangular ? Math.max(0, dx - dy) : dx * (1 - dy), wc = triangular ? Math.max(0, dy - dx) : (1 - dx) * dy, wd = triangular ? Math.min(dx, dy) : dx * dy;
      for (let mode = 0; mode < count; mode++) this.pickupWeights[channel * count + mode] = wa * this.pickupGrid[a + mode] + wb * this.pickupGrid[b + mode] + wc * this.pickupGrid[c + mode] + wd * this.pickupGrid[d + mode];
    }
  }
  panic() { this.state.fill(0); this.lossMasks.fill(0); this.pickupPositions.fill(0); this.pickupWeights.fill(0); this.leftSample = this.rightSample = 0; this.muted = true; }
  applyPointLoss(base, count) {
    for (let slot = 0; slot < this.profile.lossMasks.length; slot++) {
      const mask = this.profile.lossMasks[slot]; if (!mask.operator || this.lossMasks[slot] === 0) continue;
      const offset = slot * count; let projection = 0;
      for (let mode = 0; mode < count; mode++) projection += this.lossDepths[offset + mode] * this.state[base + mode * 2];
      const scale = this.lossMasks[slot] * mask.projectionDepth * projection;
      for (let mode = 0; mode < count; mode++) this.state[base + mode * 2] -= scale * this.lossDepths[offset + mode];
    }
  }
  sample(left, right, couple = this.profile.parameters.couple01, damp = this.profile.parameters.damp01, bodyInputs = null) {
    this.frame++; this.leftSample = this.rightSample = 0; if (this.muted) return;
    if (!Number.isFinite(left) || !Number.isFinite(right) || Math.abs(left) > 32 || Math.abs(right) > 32 || !Number.isFinite(couple) || !Number.isFinite(damp) || couple < 0 || couple > 1 || damp < 0 || damp > 1) { this.faults++; this.panic(); return; }
    if (this.profile.inputMode === 'per-body-stereo') {
      if (!(bodyInputs instanceof Float32Array || bodyInputs instanceof Float64Array) || bodyInputs.length !== this.profile.bodyCount * 2 || left !== 0 || right !== 0) { this.faults++; this.panic(); return; }
      let leftPower = 0, rightPower = 0; for (let index = 0; index < bodyInputs.length; index++) { const value = bodyInputs[index]; if (!Number.isFinite(value)) { this.faults++; this.panic(); return; } if (index % 2) rightPower += value * value; else leftPower += value * value; }
      if (leftPower > 1024 || rightPower > 1024) { this.faults++; this.panic(); return; }
    } else if (bodyInputs !== null) { this.faults++; this.panic(); return; }
    this.couple += (couple - this.couple) * this.smoothing; this.damp += (damp - this.damp) * this.smoothing;
    const count = this.profile.modeCount;
    this.updatePickups();
    for (let index = 0; index < this.profile.lossMasks.length; index++) this.lossMasks[index] += (this.lossMasks[index + 4] - this.lossMasks[index]) * this.smoothing;
    if (this.profile.lossMasks.length) for (let index = 0; index < count; index++) { let extraLoss = 0; for (let mask = 0; mask < this.profile.lossMasks.length; mask++) if (!this.profile.lossMasks[mask].operator) extraLoss = Math.max(extraLoss, this.lossDepths[mask * count + index] * this.lossMasks[mask]); this.lossFactors[index] = 1 - extraLoss; }
    // The channels share pole radii and edge rotations, but never state.
    // Visit each pole and edge once in the original order for both planes.
    const { state, coefficients, edgeIndices, edgeCoefficients, pickupWeights } = this;
    const rightBase = count * 2, masked = this.profile.lossMasks.length !== 0;
    for (let index = 0; index < count; index++) {
      const at = index * 2, other = at + rightBase, c = index * 6;
      const radius = (coefficients[c + 2] + (coefficients[c + 3] - coefficients[c + 2]) * this.damp) * (masked ? this.lossFactors[index] : 1);
      const body = bodyInputs ? this.profile.modes[index].bodyIndex * 2 : 0;
      const cosine = coefficients[c], sine = coefficients[c + 1], excitation = coefficients[c + 4];
      const a = (state[at] * cosine - state[at + 1] * sine) * radius + (bodyInputs ? bodyInputs[body] : left) * excitation;
      const b = (state[at] * sine + state[at + 1] * cosine) * radius;
      const x = (state[other] * cosine - state[other + 1] * sine) * radius + (bodyInputs ? bodyInputs[body + 1] : right) * excitation;
      const y = (state[other] * sine + state[other + 1] * cosine) * radius;
      state[at] = Math.abs(a) < 1e-24 ? 0 : a;
      state[at + 1] = Math.abs(b) < 1e-24 ? 0 : b;
      state[other] = Math.abs(x) < 1e-24 ? 0 : x;
      state[other + 1] = Math.abs(y) < 1e-24 ? 0 : y;
    }
    for (let offset = 0; offset < edgeIndices.length; offset += 2) {
      const from = edgeIndices[offset] * 2, to = edgeIndices[offset + 1] * 2;
      const c = 1 + edgeCoefficients[offset] * this.couple, s = edgeCoefficients[offset + 1] * this.couple;
      const otherFrom = from + rightBase, otherTo = to + rightBase;
      const a = state[from], b = state[to], x = state[otherFrom], y = state[otherTo];
      const ai = state[from + 1], bi = state[to + 1], xi = state[otherFrom + 1], yi = state[otherTo + 1];
      state[from] = c * a - s * b; state[to] = s * a + c * b;
      state[otherFrom] = c * x - s * y; state[otherTo] = s * x + c * y;
      state[from + 1] = c * ai - s * bi; state[to + 1] = s * ai + c * bi;
      state[otherFrom + 1] = c * xi - s * yi; state[otherTo + 1] = s * xi + c * yi;
    }
    if (masked) { this.applyPointLoss(0, count); this.applyPointLoss(rightBase, count); }
    let powerL = 0, powerR = 0, outL = 0, outR = 0;
    const movable = this.profile.pickupGrid;
    for (let index = 0; index < count; index++) {
      const at = index * 2, other = at + rightBase;
      const a = state[at], b = state[at + 1], x = state[other], y = state[other + 1];
      powerL += a * a + b * b; powerR += x * x + y * y;
      const gain = coefficients[index * 6 + 5];
      outL += a * (movable ? pickupWeights[index] : gain);
      outR += x * (movable ? pickupWeights[count + index] : gain);
    }
    if (!(powerL <= 1024.0001 && powerR <= 1024.0001 && Math.abs(outL) <= 32.000001 && Math.abs(outR) <= 32.000001)) {
      this.faults++; this.panic(); return;
    }
    this.leftSample = outL; this.rightSample = outR;
  }
  snapshotInto(bytes) { return this.stateTransfer.write(bytes); }
  restoreFrom(bytes) { return this.stateTransfer.restore(bytes); }
  get snapshotBytes() { return this.stateTransfer.byteLength; }
  diagnostics() {
    const energy = new Float64Array(this.profile.bodyCount), count = this.profile.modeCount;
    for (let index = 0; index < count; index++) { const at = index * 2, right = count * 2 + at; energy[this.profile.modes[index].bodyIndex] += this.state[at] ** 2 + this.state[at + 1] ** 2 + this.state[right] ** 2 + this.state[right + 1] ** 2; }
    return { revision: this.profile.revision, inputMode: this.profile.inputMode, audioInputs: this.profile.audioInputs, frame: this.frame, faults: this.faults, muted: this.muted, couple: this.couple, damp: this.damp,
      bodies: this.profile.parameters.bodies.map((body, index) => ({ bodyId: body.id, energy: energy[index] })), lossMasks: this.profile.lossMasks.map((mask, index) => ({ id: mask.id, slot: index, amount01: this.lossMasks[index], target01: this.lossMasks[index + 4] })),
      pickups: this.profile.pickupGrid ? { gridId: this.profile.pickupGrid.id, left: { x01: this.pickupPositions[0], y01: this.pickupPositions[1] }, right: { x01: this.pickupPositions[2], y01: this.pickupPositions[3] }, targets: Array.from(this.pickupPositions.subarray(4)), ...this.profile.pickupPreparation } : null,
      preparation: this.profile.preparation, energyDomain: 'modeled-audio-complex-state-not-physical-terrain-energy', cost: this.profile.cost };
  }
}
