import { actorEffectStrength, normalizeActorEffectVisualProfile } from './ActorEffectVisualProfile.js';

const MAX_ACTORS = 256, MAX_SOURCES = 12, MAX_TRAILS = 3, MAILBOX_BYTES = 65536;
const TARGET_CHANNELS = Object.freeze(['x', 'y', 'scale', 'inner', 'outer']);
const CHANNEL_BITS = Object.freeze({ x: 1, y: 2, scale: 4, inner: 8, outer: 16, trail: 0 });
const EMPTY = Object.freeze({ state: 'unknown', x: 0, y: 0, scale: 1, inner: 0, outer: 0, trails: Object.freeze([]), sources: Object.freeze([]) });
const string = value => typeof value === 'string' && value.length > 0 && value.length <= 160;
const natural = value => Number.isSafeInteger(value) && value >= 0;
const epochId = value => natural(value) || string(value);
const part = value => value.length + ':' + value;
const keyFor = source => part(source.effectId) + part(source.quantity) + part(source.voiceId) + part(source.onsetId) + (source.tapId || '');
const offsetMs = correlation => Math.max(0, Math.min(2000, Number(correlation.outputLatencyMs) || 0));

const qualifies = (binding, source) => binding.channel === 'scale' ? ['measured', 'admitted-onset'].includes(source.evidenceClass) && (['amplitude-envelope', 'onset-envelope'].includes(source.quantity) && source.units === 'normalized' && source.value >= 0 && source.value <= 1 || ['rms', 'peak'].includes(source.quantity) && source.units === 'linear-amplitude' && source.value >= 0) :
  ['x', 'y'].includes(binding.channel) ? ['measured', 'kernel-state'].includes(source.evidenceClass) && source.units === 'normalized-signed' : binding.channel === 'trail' ? source.evidenceClass === 'measured' && source.units === 'normalized' && source.tapId && source.sourcePosition : source.quantity === 'wet-tail-envelope' ? source.evidenceClass === 'measured' && source.units === 'normalized' : true;

// A renderer-side admission boundary for a future AudioDisplaySample adapter.
// It does not derive actor measurements from a shared mix or create a clock.
class ProcgenActorEffectDisplay {
  constructor({ maxActors = MAX_ACTORS, budget = null, onChange = null, motionPolicy = null } = {}) {
    this.maxActors = Math.max(1, Math.min(MAX_ACTORS, Math.trunc(maxActors) || MAX_ACTORS)); this.budget = budget; this.onChange = onChange;
    this.motionPolicy = motionPolicy;
    this.mailboxes = new Map(); this.actorProfiles = new Map(); this.patchProfiles = new Map(); this.profile = normalizeActorEffectVisualProfile({ version: 1 });
    this.profileToken = {}; this.profileEstimatedBytes = 0;
    this.epoch = null; this.revision = 0; this.skipped = 0; this.rejected = 0; this.retired = false; this.aggregateSamples = 0; this.visible = true; this.subscription = null; this.inspectedActorId = null;
  }
  setEpoch(epoch) {
    if (this.retired) return false;
    if (!epoch || !string(epoch.worldId) || !natural(epoch.generation) || !epochId(epoch.executionEpoch) || !natural(epoch.graphRevision) || !natural(epoch.routeRevision)) throw new TypeError('A complete display execution epoch is required.');
    const next = Object.freeze({ worldId: epoch.worldId, generation: epoch.generation, executionEpoch: epoch.executionEpoch, graphRevision: epoch.graphRevision, routeRevision: epoch.routeRevision, contextEpoch: epochId(epoch.contextEpoch) ? epoch.contextEpoch : null, owner: string(epoch.owner) ? epoch.owner : null });
    if (this.epoch && Object.keys(next).every(key => next[key] === this.epoch[key])) return;
    this.subscription?.(); this.subscription = null;
    this.clear({ profiles: !this.epoch || this.epoch.worldId !== next.worldId || this.epoch.generation !== next.generation }); this.epoch = next; this._changed();
  }
  invalidateEpoch() { this.subscription?.(); this.subscription = null; this.clear(); this.epoch = null; this._changed(); }
  _changed() { this.revision++; try { this.onChange?.(); } catch { /* Display listeners cannot change audio admission. */ } }
  attachSubscription(release) {
    this.subscription?.(); this.subscription = null;
    if (typeof release !== 'function') return false;
    if (this.retired || !this.visible) { release(); return false; }
    let active = true; this.subscription = () => { if (!active) return; active = false; try { release(); } catch { this.rejected++; } }; return true;
  }
  setVisible(visible) {
    if (this.retired || this.visible === !!visible) return; this.visible = !!visible;
    if (!this.visible) { this.subscription?.(); this.subscription = null; this.clear({ profiles: false }); } this._changed();
  }
  _shrinkProfiles() { if (this.profileEstimatedBytes) { try { this._reserveProfiles(); } catch { /* A conservative older reservation still covers a smaller profile set. */ } } }
  setInspectedActor(actorId) {
    if (actorId != null && !natural(actorId)) throw new TypeError('Invalid inspected actor identity.');
    if (this.retired || actorId === this.inspectedActorId) return; this.inspectedActorId = actorId; this._changed();
  }
  _reserveProfiles(actorCount = this.actorProfiles.size, patchCount = this.patchProfiles.size) {
    const bytes = 4096 * (1 + actorCount + patchCount); this.budget?.retain(this.profileToken, bytes, 'effect-profile'); this.profileEstimatedBytes = bytes;
  }
  setProfile(profile, { actorId = null, patchId = null } = {}) {
    if (this.retired) return false;
    const normalized = normalizeActorEffectVisualProfile(profile);
    if (actorId != null) { if (!natural(actorId) || this.actorProfiles.size >= MAX_ACTORS && !this.actorProfiles.has(actorId)) return false; try { this._reserveProfiles(this.actorProfiles.size + (this.actorProfiles.has(actorId) ? 0 : 1)); } catch { this.skipped++; return false; } this.actorProfiles.set(actorId, normalized); }
    else if (patchId != null) { if (!string(patchId) || this.patchProfiles.size >= 64 && !this.patchProfiles.has(patchId)) return false; try { this._reserveProfiles(this.actorProfiles.size, this.patchProfiles.size + (this.patchProfiles.has(patchId) ? 0 : 1)); } catch { this.skipped++; return false; } this.patchProfiles.set(patchId, normalized); }
    else { try { this._reserveProfiles(); } catch { this.skipped++; return false; } this.profile = normalized; }
    this._changed(); return true;
  }
  profileScope(actorId) {
    if (this.actorProfiles.has(actorId)) return 'actor';
    return this.patchProfiles.has(this.mailboxes.get(actorId)?.patchId) ? 'patch' : 'global';
  }
  resetActorProfile(actorId) {
    if (this.retired || !this.actorProfiles.delete(actorId)) return false;
    this._shrinkProfiles(); this._changed(); return true;
  }
  getProfile(actorId, patchId = null) { return this.actorProfiles.get(actorId) || this.patchProfiles.get(patchId ?? this.mailboxes.get(actorId)?.patchId) || this.profile; }
  getConfiguration() { return Object.freeze({ version: 1, global: this.profile, patches: Object.freeze([...this.patchProfiles].map(([patchId, profile]) => Object.freeze({ patchId, profile }))), actors: Object.freeze([...this.actorProfiles].map(([actorId, profile]) => Object.freeze({ actorId, generation: this.epoch?.generation ?? null, profile }))) }); }
  restoreConfiguration(configuration) {
    if (this.retired) return false;
    if (!configuration || configuration.version !== 1 || !Array.isArray(configuration.patches) || configuration.patches.length > 64 || !Array.isArray(configuration.actors) || configuration.actors.length > MAX_ACTORS) throw new TypeError('Invalid actor effect visual configuration.');
    const profile = normalizeActorEffectVisualProfile(configuration.global), patches = new Map(), actors = new Map();
    for (const entry of configuration.patches) { if (!string(entry.patchId)) throw new TypeError('Invalid visual patch identity.'); patches.set(entry.patchId, normalizeActorEffectVisualProfile(entry.profile)); }
    for (const entry of configuration.actors) { if (!natural(entry.actorId)) throw new TypeError('Invalid visual actor identity.'); if (entry.generation === this.epoch?.generation) actors.set(entry.actorId, normalizeActorEffectVisualProfile(entry.profile)); }
    this._reserveProfiles(actors.size, patches.size); this.profile = profile; this.patchProfiles = patches; this.actorProfiles = actors; this._changed();
  }
  ingestAudioDisplaySample(sample, correlation) {
    const epoch = this.epoch;
    if (this.retired || !this.visible || !epoch || !epoch.owner || !sample || sample.owner !== epoch.owner || sample.worldId != null && sample.worldId !== epoch.worldId || !['generation', 'executionEpoch', 'contextEpoch', 'graphRevision', 'routeRevision'].every(key => sample[key] === epoch[key]) || epoch.contextEpoch == null || correlation?.contextEpoch !== epoch.contextEpoch || sample.scope !== 'actorVoice' || !natural(sample.sequence) || !natural(sample.validUntilFrame) ||
        !string(sample.nodeId) || !Array.isArray(sample.quantities) || sample.quantities.length > MAX_SOURCES || !Number.isFinite(correlation?.uncertaintyMs) || correlation.uncertaintyMs < 0 || correlation.uncertaintyMs > 50) {
      if (sample?.scope === 'bus' || sample?.scope === 'output') this.aggregateSamples++; this.rejected++; return false;
    }
    const validUntilMs = correlation.presentationMs + (sample.validUntilFrame - correlation.audioFrame) / correlation.sampleRate * 1000 + offsetMs(correlation);
    const scheduled = sample.evidenceClass === 'admitted-onset';
    const frame = scheduled ? sample.targetFrame : sample.appliedFrame;
    if (scheduled && (sample.nodeId !== 'native-sample.onset' || sample.appliedFrame !== null || sample.quantities.length !== 1 ||
        sample.quantities[0]?.name !== 'onset-envelope' || sample.quantities[0].evidenceClass !== 'admitted-onset' ||
        sample.quantities[0].unit !== 'normalized' || !natural(sample.observedContextFrame) ||
        frame > sample.observedContextFrame || sample.observedContextFrame > sample.validUntilFrame)) { this.rejected++; return false; }
    if (!natural(frame) || sample.validUntilFrame < frame || sample.validUntilFrame < (sample.windowEndFrame ?? frame) || !Number.isFinite(validUntilMs)) { this.rejected++; return false; }
    let accepted = false;
    for (const quantity of sample.quantities) {
      if (!quantity || typeof quantity !== 'object') { this.rejected++; continue; }
      accepted = this.ingest({ version: 1, ...epoch, ...sample, worldId: sample.worldId ?? epoch.worldId, owner: { kind: 'actor', actorId: sample.actorId }, effectId: sample.nodeId, effectRevision: sample.effectRevision ?? sample.graphRevision,
        quantity: quantity.name, units: quantity.unit, value: quantity.value, evidenceClass: quantity.evidenceClass, appliedAudioFrame: sample.appliedFrame, targetFrame: scheduled ? frame : null,
        window: { firstFrame: scheduled ? frame : sample.windowStartFrame ?? frame, lastFrame: scheduled ? frame : sample.windowEndFrame ?? frame }, validUntilMs,
        muted: typeof sample.routeState?.muted === 'boolean' ? sample.routeState.muted : null, bypassed: sample.processingState?.bypassed === true, tail: sample.processingState?.tail === true,
        pending: sample.processingState?.pending === true, rejected: sample.processingState?.faulted === true || sample.processingState?.unsupported === true,
        tap: quantity.tap ?? sample.detector?.tap, detectorDelayFrames: quantity.detectorDelayFrames ?? sample.detector?.detectorDelayFrames, tapId: quantity.tapId, sourcePosition: quantity.sourcePosition }, correlation) || accepted;
    }
    return accepted;
  }
  _syncMotion(box) {
    const revision = this.motionPolicy?.revision;
    if (box.motionRevision === revision) return;
    box.motionRevision = revision;
    // A pause or hidden interval may begin and end between draws. Keep
    // measurements for inspection, but discard decorative history.
    box.trails.length = 0;
    box.resultMs = null;
    box.smoothMs = null;
    box.policyStatic = false;
    for (const key of box.motionKeys || []) this.motionPolicy?.release(key);
    box.motionKeys = null;
    for (const channel of TARGET_CHANNELS) box.smooth[channel] = EMPTY[channel];
  }
  ingest(sample, correlation) {
    if (this.retired || !this.visible) return false;
    const epoch = this.epoch;
    if (!epoch || !sample || sample.version !== 1 || !['worldId', 'generation', 'executionEpoch', 'graphRevision', 'routeRevision'].every(key => sample[key] === epoch[key]) ||
        sample.tapId != null && !string(sample.tapId) || !string(sample.effectId) || !natural(sample.effectRevision) || !string(sample.units) || !string(sample.quantity) || !Number.isFinite(sample.value) ||
        !['measured', 'kernel-state', 'applied-parameter', 'admitted-onset', 'configured-parameter'].includes(sample.evidenceClass) || !['complete', 'partial', 'unknown'].includes(sample.coverage)) { this.rejected++; return false; }
    if (sample.owner?.kind === 'bus') { this.aggregateSamples++; this.skipped++; return false; }
    if (sample.owner?.kind !== 'actor' || !natural(sample.actorId) || sample.owner.actorId !== sample.actorId || !string(sample.voiceId) || !string(sample.onsetId)) { this.rejected++; return false; }
    const configured = sample.evidenceClass === 'configured-parameter';
    const evidenceFrame = sample.evidenceClass === 'admitted-onset' && sample.appliedAudioFrame === null ? sample.targetFrame : sample.appliedAudioFrame;
    if (!configured && (!correlation || correlation.executionEpoch !== epoch.executionEpoch || !natural(correlation.audioFrame) || !Number.isFinite(correlation.presentationMs) ||
        !Number.isFinite(correlation.sampleRate) || correlation.sampleRate <= 0 || !natural(evidenceFrame) || !natural(sample.window?.firstFrame) || !natural(sample.window?.lastFrame) ||
        sample.window.lastFrame < sample.window.firstFrame || evidenceFrame > sample.window.lastFrame || sample.window.lastFrame - sample.window.firstFrame > correlation.sampleRate * 2 || Math.abs(sample.window.lastFrame - correlation.audioFrame) > correlation.sampleRate * 2)) { this.rejected++; return false; }
    const presentationMs = configured ? Number(sample.presentationMs) : correlation.presentationMs + (sample.window.lastFrame - correlation.audioFrame) / correlation.sampleRate * 1000 + offsetMs(correlation);
    if (!Number.isFinite(presentationMs) || !configured && (presentationMs > correlation.presentationMs + 250 || presentationMs < correlation.presentationMs - 2000)) { this.rejected++; return false; }
    const receipt = Object.freeze({ effectId: sample.effectId, effectRevision: sample.effectRevision, quantity: sample.quantity, value: sample.value, units: sample.units,
      evidenceClass: sample.evidenceClass, coverage: sample.coverage, presentationMs, patchId: string(sample.patchId) ? sample.patchId : null, sequence: natural(sample.sequence) ? sample.sequence : null, validUntilMs: Number.isFinite(sample.validUntilMs) ? sample.validUntilMs : Infinity, actorId: sample.actorId, voiceId: sample.voiceId, onsetId: sample.onsetId,
      muted: typeof sample.muted === 'boolean' ? sample.muted : null, tap: string(sample.tap) ? sample.tap : null,
      windowFirstFrame: sample.window?.firstFrame ?? null, windowLastFrame: sample.window?.lastFrame ?? null, detectorDelayFrames: natural(sample.detectorDelayFrames) ? sample.detectorDelayFrames : null, bypassed: sample.bypassed === true, tail: sample.tail === true, pending: sample.pending === true, rejected: sample.rejected === true,
      tapId: string(sample.tapId) ? sample.tapId : null, sourcePosition: Number.isFinite(sample.sourcePosition?.x) && Number.isFinite(sample.sourcePosition?.y) ? Object.freeze({ x: sample.sourcePosition.x, y: sample.sourcePosition.y }) : null });
    let box = this.mailboxes.get(sample.actorId);
    if (!box) {
      while (this.mailboxes.size >= this.maxActors) { this.removeActor(this.mailboxes.keys().next().value); this.skipped++; }
      box = { sources: new Map(), trails: [], motionRevision: this.motionPolicy?.revision, result: EMPTY, resultMs: null, smoothMs: null, smooth: { x: 0, y: 0, scale: 1, inner: 0, outer: 0 }, reservation: {} };
      try { this.budget?.retain(box.reservation, MAILBOX_BYTES, 'presentation'); } catch { this.skipped++; return false; }
      this.mailboxes.set(sample.actorId, box);
    }
    this._syncMotion(box);
    const key = keyFor(receipt), previous = box.sources.get(key);
    if (previous && (receipt.presentationMs < previous.presentationMs || receipt.effectRevision < previous.effectRevision || receipt.sequence != null && previous.sequence != null && receipt.sequence <= previous.sequence)) { this.skipped++; return false; }
    if (!previous && box.sources.size >= MAX_SOURCES) {
      const profile = this.getProfile(sample.actorId);
      for (const [id, prior] of box.sources) {
        if (correlation?.presentationMs > Math.min(prior.validUntilMs, prior.presentationMs + profile.holdMs + profile.decayMs)) {
          box.sources.delete(id);
          const trail = box.trails.indexOf(prior);
          if (trail >= 0) box.trails.splice(trail, 1);
          break;
        }
      }
      if (box.sources.size >= MAX_SOURCES) { this.skipped++; return false; }
    }
    box.patchId = receipt.patchId; box.sources.set(key, receipt); box.resultMs = null;
    if (!this.motionPolicy?.matches && sample.quantity === 'delay-tap-envelope' && receipt.tapId) {
      const existing = box.trails.findIndex(tap => tap.tapId === receipt.tapId && tap.effectId === receipt.effectId && tap.voiceId === receipt.voiceId && tap.onsetId === receipt.onsetId);
      if (!receipt.sourcePosition) {
        if (existing >= 0) box.trails.splice(existing,1);
      } else if (existing >= 0) box.trails[existing] = receipt;
      else { box.trails.push(receipt); if (box.trails.length > MAX_TRAILS) box.trails.shift(); }
    }
    this._changed(); return true;
  }
  // Inspect only a frame already evaluated by presentation. Re-evaluating
  // with reduced motion here would reset smoothing on the next live frame.
  presented(actorId) {
    const box = this.mailboxes.get(actorId);
    return box?.presented || box?.result || EMPTY;
  }
  prune(visibility) {
    if (!this.mailboxes.size && !this.actorProfiles.size) return;
    visibility.publish();
    if (!visibility.isCurrent()) return;
    for (const id of this.mailboxes.keys()) if (!visibility.actorIds.has(id)) this.removeActor(id);
    let changed = false;
    for (const id of this.actorProfiles.keys()) if (!visibility.actorIds.has(id)) {
      this.actorProfiles.delete(id); changed = true;
    }
    if (changed) { this._shrinkProfiles(); this._changed(); }
  }
  evaluate(actorId, now, { reducedMotion = false, dense = false, patchId = null } = {}) {
    const box = this.mailboxes.get(actorId), profile = this.getProfile(actorId, patchId);
    if (!box || !Number.isFinite(now)) return EMPTY;
    this._syncMotion(box);
    if (!profile.enabled) {
      for (const key of box.motionKeys || []) this.motionPolicy?.release(key);
      for (const channel of TARGET_CHANNELS) box.smooth[channel] = EMPTY[channel];
      box.trails.length = 0; box.policyStatic = true; box.presented = box.result = EMPTY; box.resultMs = null; return EMPTY;
    }
    reducedMotion ||= this.motionPolicy?.matches === true;
    if (reducedMotion) box.trails.length = 0;
    if (box.resultMs === now && box.profile === profile && box.reduced === reducedMotion && box.dense === dense) {
      box.presented = box.result;
      return box.result;
    }
    const still = reducedMotion || dense;
    if (box.policyStatic && !reducedMotion && !dense) {
      for (const channel of TARGET_CHANNELS) box.smooth[channel] = box.result[channel];
      for (const key of box.motionKeys || []) this.motionPolicy?.release(key);
      box.smoothMs = now;
    }
    if (!dense || reducedMotion) box.policyStatic = reducedMotion;
    const target = { x: 0, y: 0, scale: 1, inner: 0, outer: 0 }, sources = [], trails = [];
    let state = 'unknown', staticInner = false, staticOuter = false, supportedChannels = 0;
    for (const binding of profile.bindings) {
      let source = null, contributors = 0, rank = -1, strength = 0, blocked = false, qualified = false;
      for (const candidate of box.sources.values()) {
        if (candidate.effectId !== binding.effectId || candidate.quantity !== binding.quantity) continue;
        contributors++;
        const age = now - candidate.presentationMs;
        const fade = age < -50 || now > candidate.validUntilMs ? 0 : Math.max(0, Math.min(1, 1 - Math.max(0, age - profile.holdMs) / profile.decayMs));
        const unavailable = candidate.pending || candidate.rejected || candidate.muted || candidate.bypassed && !candidate.tail || candidate.coverage !== 'complete';
        const supported = !!qualifies(binding, candidate);
        const priority = !unavailable && supported && fade > 0 ? candidate.muted === false && candidate.evidenceClass !== 'configured-parameter' ? 2 : 1 : 0;
        if (source && (priority < rank || priority === rank && (Math.abs(candidate.value) < Math.abs(source.value) ||
            Math.abs(candidate.value) === Math.abs(source.value) && (candidate.presentationMs < source.presentationMs ||
            candidate.presentationMs === source.presentationMs && (candidate.voiceId > source.voiceId ||
            candidate.voiceId === source.voiceId && (candidate.onsetId > source.onsetId || candidate.onsetId === source.onsetId && (candidate.tapId ?? '') >= (source.tapId ?? ''))))))) continue;
        source = candidate; rank = priority; strength = fade; blocked = unavailable; qualified = supported;
      }
      if (!source) continue;
      const configured = source.evidenceClass === 'configured-parameter';
      const moving = ['x', 'y', 'scale', 'trail'].includes(binding.channel), routeUnknown = source.muted == null;
      const status = blocked ? source.rejected ? 'rejected' : source.pending ? 'pending' : source.muted ? 'muted' : source.bypassed ? 'bypassed' : 'unknown' : strength <= 0 ? 'stale' : routeUnknown ? 'route-unknown' : configured ? 'configured' : !qualified ? 'unqualified' : source.tail ? 'tail' : source.evidenceClass === 'admitted-onset' ? 'scheduled' : 'applied';
      sources.push(Object.freeze({ voiceId: source.voiceId, onsetId: source.onsetId, reduction: 'maximum-magnitude-qualified-voice', contributors, effectId: source.effectId, quantity: source.quantity, channel: binding.channel, value: source.value, units: source.units, evidenceClass: source.evidenceClass, routeMuted: source.muted, sequence: source.sequence, tapId: source.tapId, effectRevision: source.effectRevision, tap: source.tap, windowFirstFrame: source.windowFirstFrame, windowLastFrame: source.windowLastFrame, detectorDelayFrames: source.detectorDelayFrames, state: status }));
      if (blocked || !qualified || strength <= 0 || (configured || routeUnknown) && moving) { if (state === 'unknown') state = status; continue; }
      state = status;
      if (still) {
        // Present a constant marker for a qualified binding, independent of
        // zero crossings, modulation polarity and the envelope's amplitude.
        // The inspector still carries the actual value and source state.
        if (profile.intensity > 0 && binding.gain > 0 && binding.cap > 0) {
          if (binding.channel === 'outer' || dense) staticOuter = true;
          else staticInner = true;
        }
        continue;
      }
      supportedChannels |= CHANNEL_BITS[binding.channel];
      const amount = actorEffectStrength(binding, source.value) * strength * profile.intensity;
      if (binding.channel === 'x' || binding.channel === 'y') target[binding.channel] += Math.max(-binding.cap, Math.min(binding.cap, amount * 3));
      else if (binding.channel === 'scale') target.scale += Math.max(-0.04, Math.min(0.08, amount * binding.cap * 0.08));
      else if (binding.channel === 'inner' || binding.channel === 'outer') target[binding.channel] = Math.max(target[binding.channel], Math.min(binding.cap, Math.abs(amount)));
      else if (binding.channel === 'trail') for (const tap of box.trails) if (tap.effectId === binding.effectId && tap.muted === false && !tap.pending && !tap.rejected && tap.evidenceClass === 'measured' && tap.units === 'normalized' && (!tap.bypassed || tap.tail) && tap.coverage === 'complete' && now <= tap.validUntilMs) {
        const fade = Math.max(0, Math.min(1, 1 - Math.max(0, now - tap.presentationMs - profile.holdMs) / profile.decayMs));
        const alpha = Math.min(binding.cap, actorEffectStrength(binding, tap.value) * fade * profile.intensity) * 0.2;
        if (alpha > 0 && now >= tap.presentationMs - 50) trails.push(Object.freeze({ x: tap.sourcePosition.x, y: tap.sourcePosition.y, alpha, tapId: tap.tapId }));
      }
    }
    // A dense view samples the same sources without owning the main view's transition.
    if (dense && !reducedMotion) {
      box.presented = Object.freeze({ ...EMPTY, state, outer: staticOuter ? 0.5 : 0, sources: Object.freeze(sources) });
      return box.presented;
    }
    if (this.motionPolicy && (reducedMotion || !profile.smoothingMs)) {
      if (box.motionKeys) {
        for (const key of box.motionKeys) this.motionPolicy.release(key);
        box.motionKeys = null;
      }
      for (const channel of TARGET_CHANNELS) box.smooth[channel] = target[channel];
    } else if (this.motionPolicy) {
      box.motionKeys ||= TARGET_CHANNELS.map(() => ({}));
      box.motionOptions ||= { from: 0, durationMs: 0, timestamp: 0 }; box.motionOptions.durationMs = profile.smoothingMs; box.motionOptions.timestamp = now;
      for (let index = 0; index < TARGET_CHANNELS.length; index++) {
        const channel = TARGET_CHANNELS[index], key = box.motionKeys[index];
        // Smooth changes between qualified values only. Muting or losing
        // the last owner must not leave an audible-looking transition.
        if (!(supportedChannels & CHANNEL_BITS[channel])) {
          this.motionPolicy.release(key); box.smooth[channel] = EMPTY[channel]; continue;
        }
        box.motionOptions.from = box.smooth[channel]; box.smooth[channel] = this.motionPolicy.retarget(key, target[channel], box.motionOptions);
      }
    } else {
      const delta = box.smoothMs == null ? Infinity : Math.max(0, Math.min(50, now - box.smoothMs)), alpha = profile.smoothingMs ? 1 - Math.exp(-delta / profile.smoothingMs) : 1;
      for (const channel of TARGET_CHANNELS) box.smooth[channel] = supportedChannels & CHANNEL_BITS[channel]
        ? box.smooth[channel] + (target[channel] - box.smooth[channel]) * alpha : EMPTY[channel];
    }
    box.smoothMs = Math.max(box.smoothMs ?? now, now); box.resultMs = now; box.profile = profile; box.reduced = reducedMotion; box.dense = dense;
    box.presented = box.result = Object.freeze({ state, x: still ? 0 : Math.max(-3, Math.min(3, box.smooth.x)), y: still ? 0 : Math.max(-3, Math.min(3, box.smooth.y)), scale: still ? 1 : Math.max(0.96, Math.min(1.08, box.smooth.scale)),
      inner: still ? staticInner ? 0.5 : 0 : Math.max(0, Math.min(1, box.smooth.inner)), outer: still ? staticOuter ? 0.5 : 0 : Math.max(0, Math.min(1, box.smooth.outer)),
      trails: Object.freeze(still ? [] : trails.slice(-MAX_TRAILS)), sources: Object.freeze(sources) }); return box.result;
  }
  frameKey(now, visibleActors = null) {
    let active = false, fresh = 0, dense = 0, staticMarkers = 0;
    for (const [actorId, box] of this.mailboxes) {
      const profile = this.getProfile(actorId);
      let last = -Infinity, live = false;
      for (const source of box.sources.values()) {
        last = Math.max(last, source.presentationMs);
        if (now < source.presentationMs - 50 || now > source.validUntilMs || now >= source.presentationMs + profile.holdMs + profile.decayMs) continue;
        fresh++;
        if (!source.pending && !source.rejected && !source.muted && (!source.bypassed || source.tail) && source.coverage === 'complete') live = true;
      }
      if (now > last + profile.holdMs + profile.decayMs + 1000) { this.removeActor(actorId); continue; }
      if (!profile.enabled || visibleActors && !visibleActors.has(actorId)) continue;
      if (box.presented && (box.presented !== box.result || box.dense)) {
        dense++;
        if (box.presented.outer > 0) staticMarkers++;
      } else if (live) active = true;
    }
    this.denseActors = dense; this.staticMarkers = staticMarkers;
    return `${this.revision}:${this.motionPolicy?.revision ?? 0}:${fresh}:${active && !this.motionPolicy?.matches ? Math.floor(now / (this.motionPolicy?.frameIntervalMs ?? 16)) : 'quiet'}`;
  }
  removeActor(actorId, { profile = false } = {}) { const box = this.mailboxes.get(actorId); if (box) { for (const key of box.motionKeys || []) this.motionPolicy?.release(key); this.budget?.release(box.reservation); this.mailboxes.delete(actorId); this.revision++; } if (profile && this.actorProfiles.delete(actorId)) this._shrinkProfiles(); }
  clear({ profiles = true } = {}) { this.denseActors = this.staticMarkers = 0; for (const actorId of this.mailboxes.keys()) this.removeActor(actorId); if (profiles) { this.actorProfiles.clear(); this._shrinkProfiles(); } }
  getDiagnostics() { return Object.freeze({ epoch: this.epoch, visible: this.visible, revision: this.revision, actors: this.mailboxes.size, maxActors: this.maxActors, sources: [...this.mailboxes.values()].reduce((count, box) => count + box.sources.size, 0), skipped: this.skipped, rejected: this.rejected, aggregateSamples: this.aggregateSamples, denseActors: this.denseActors || 0, staticMarkers: this.staticMarkers || 0, estimatedHistoryBytes: this.mailboxes.size * MAILBOX_BYTES, profileEstimatedBytes: this.profileEstimatedBytes, acousticReceipt: false }); }
  dispose() { if (this.retired) return; this.subscription?.(); this.subscription = null; this.clear(); this.patchProfiles.clear(); this.budget?.release(this.profileToken); this.profileEstimatedBytes = 0; this.retired = true; this.motionPolicy = this.budget = this.onChange = this.epoch = null; }
}
export { ProcgenActorEffectDisplay, EMPTY as EMPTY_ACTOR_EFFECT_VISUAL };
