import { normalizeLaneHeight } from './ProcgenLaneGeometry.js';
import { SoundEventBus } from '../../game/SoundEvents.js';
import { EventHandler } from '../../util/EventHandler.js';
import { assertProcgenIdentityCapacity } from './ProcgenIdentityCapacity.js';

const TERMINAL_TYPES = new Set(['lemming-exit', 'lemming-splat', 'lemming-explode', 'lemming-drown', 'lemming-fire', 'lemming-fell-off', 'ActorTerminated', 'ActionExited', 'ContactSpanEnded', 'FlightArcEnded']);
const validatePhysicalEventIdentity = value => {
  if (value?.version !== 1 || !Number.isSafeInteger(value.causalSequence) || value.causalSequence < 0 || value.causalSequence >= Number.MAX_SAFE_INTEGER ||
      !Number.isSafeInteger(value.legacySequence) || value.legacySequence < 0 || value.legacySequence >= Number.MAX_SAFE_INTEGER ||
      !['complete', 'legacy-unavailable'].includes(value.coverage)) throw new Error('Invalid physical event identity checkpoint.');
  return value;
};
const NO_CAUSES = Object.freeze([]);
const motionFields = ['kind', 'contactSpanId', 'actorId', 'laneId', 'actionPhase', 'action', 'actionInstanceId',
  'parentCauseIds', 'positionBefore', 'positionAfter', 'precision', 'physicalPayload', 'x', 'y', 'x', 'y',
  'displacementPixels', 'pathEvidence', 'contactObserved', 'contactEvidence'];
// Five containers and nine fixed numeric or boolean values. Strings, nullable
// fields and the optional parent are charged exactly as in the generic copier.
const motionBytes = motionFields.reduce((bytes, key) => bytes + key.length * 2 + 8, 5 * 32 + 9 * 8);
const stringCost = value => value === null ? 8 : typeof value === 'string' && value.length <= 4096 ? 16 + value.length * 2 : Infinity;
// The most common support observation is over unedited terrain. Its
// fixed fields use the same container, key and value charges as copyFact.
const supportFields = ['kind', 'spanId', 'actorId', 'laneId', 'action', 'actionInstanceId', 'causeKind', 'contactRole', 'positionAfter',
  'anchor', 'surfaceRevision', 'observedTick', 'precision', 'physicalPayload', 'x', 'y', 'x', 'y', 'evidence', 'contactContinuity',
  'terrainProvenance', 'surfaceCell', 'terrainFeatureId', 'pressure', 'normal', 'x', 'y', 'status', 'tag', 'materialId', 'editId', 'revision'];
const supportBytes = supportFields.reduce((bytes, key) => bytes + key.length * 2 + 8, 6 * 32 + 17 * 8) +
  stringCost('support') + stringCost('supported-body') + stringCost('tick') + stringCost('completed-support-cell') +
  stringCost('consecutive-discrete-observations') + stringCost('complete');
const copyFact = source => {
  const seen = new Set(), extended = ['CommandApplied', 'CommandRejected', 'CommandWaiting', 'TerrainWorkCommitted'].includes(source?.kind), budget = { remaining: extended ? 4096 : 512, bytes: 0, maximumBytes: extended ? 131072 : 32768 };
  const account = bytes => { budget.bytes += bytes; if (budget.bytes > budget.maximumBytes) throw new Error('Physical fact byte budget exceeded.'); };
  const copy = (value, depth) => {
    if (--budget.remaining < 0 || depth > 8) throw new Error('Physical fact exceeds its data budget.');
    if (value == null || typeof value === 'boolean') { account(8); return value; }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error('Physical fact contains a nonfinite number.');
      account(8); return value;
    }
    if (typeof value === 'string') {
      if (value.length > 4096) throw new Error('Physical fact contains an oversized string.');
      account(16 + value.length * 2); return value;
    }
    if (typeof value !== 'object' || seen.has(value)) throw new Error('Physical fact contains unsupported data.');
    account(32); seen.add(value);
    let result;
    if (Array.isArray(value)) {
      if (value.length > 128) throw new Error('Physical fact contains an oversized array.');
      result = value.map(item => copy(item, depth + 1));
    } else {
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) throw new Error('Physical fact contains an unsupported object.');
      result = {};
      // Avoid allocating a key/value pair for every scalar of every motion.
      for (const key of Object.keys(value)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw new Error('Physical fact contains an unsafe key.');
        const item = value[key];
        if (item !== undefined) { account(key.length * 2 + 8); result[key] = copy(item, depth + 1); }
      }
    }
    seen.delete(value);
    // Only the private top-level copy needs its causal identity appended.
    // Nested values are already immutable when that copy is published.
    return depth === 0 && !Array.isArray(result) ? result : Object.freeze(result);
  };
  const value = copy(source, 0); return { value, bytes: budget.bytes + 256 };
};

// Musical subscribers are outside the physics transaction. A faulty output
// cannot interrupt another actor or hide the committed batch from its peers.
class IsolatedEventHandler extends EventHandler {
  constructor(onError, quarantine = false) { super(); this.onError = onError; this.quarantine = quarantine; this.quarantined = new Set(); }
  trigger(value) {
    if (this._snapshotDirty) { this._snapshot = Array.from(this.handlers); this._snapshotDirty = false; }
    for (const handler of this._snapshot) {
      if (this.quarantined.has(handler)) continue;
      try { handler(value); } catch (error) {
        if (this.quarantine) this.quarantined.add(handler);
        this.onError(error);
      }
    }
  }
  off(handler) { this.quarantined.delete(handler); super.off(handler); }
  dispose() { this.quarantined.clear(); super.dispose(); }
}

// Shared actions report actual world coordinates; an event emitted during a
// boundary-crossing action must already identify its destination stripe.
class ProcgenSoundEventBus extends SoundEventBus {
  constructor(timer, laneCount, laneHeight = 96) {
    super(timer);
    this.laneCount = laneCount; this.laneHeight = normalizeLaneHeight(laneHeight);
    this.deliveryErrors = 0; this.lastDeliveryError = null;
    const onError = error => { this.deliveryErrors++; this.lastDeliveryError = String(error?.message || error); };
    this.onEvent = new IsolatedEventHandler(onError);
    this.onBatch = new IsolatedEventHandler(onError, true);
    this._tick = null; this._sealed = [];
    this._causalSequence = 0; this._maxFacts = 4096; this._maxTerminalFacts = 256; this._maxFactBytes = 8 * 1048576; this._maxTerminalFactBytes = 524288; this._lastFactBudget = null;
    this.identityCoverage = 'complete';
  }
  beginTick({ worldId, generation, tick, terrainRevisionBefore, sourceTimeMs = null, tickDurationMs = null, ordinal = 0 }) {
    if (this._tick) throw new Error('A physical tick is already being collected.');
    this.assertTickIdentityCapacity();
    this._sealed = [];
    this._tick = { worldId, generation, tick, terrainRevisionBefore, sourceTimeMs, tickDurationMs,
      facts: [], terminalFacts: [], factBytes: 0, terminalBytes: 0, dropped: 0, ordinal };
  }
  emit(event) {
    if (!this._tick && event) assertProcgenIdentityCapacity(this._sequence, 1, 'Legacy physical event');
    if (event && event.laneIndex == null && Number.isFinite(event.y)) {
      event = { ...event, laneIndex: Math.max(0, Math.min(this.laneCount - 1, Math.floor(event.y / this.laneHeight))) };
    }
    if (this._tick) return this._stage(event, true);
    return super.emit(event);
  }
  admitSupportObservation() {
    const tick = this._tick;
    if (!tick || !this.onBatch.handlers.size) return false;
    if (tick.facts.length < this._maxFacts && tick.factBytes + 256 <= this._maxFactBytes) return true;
    tick.dropped++;
    return false;
  }
  emitPhysicalFact(event) {
    if (!this._tick || !this.onBatch.handlers.size) return null;
    return this._stage(event, false);
  }
  emitSupport(kind, spanId, actorId, laneId, action, instance, x, y, supportY, revision, observedTick, terrain) {
    const tick = this._tick;
    if (!tick || !this.onBatch.handlers.size) return null;
    const bytes = supportBytes + stringCost(kind) + stringCost(spanId) + stringCost(action) + stringCost(instance);
    const plain = terrain?.status === 'complete' && terrain.tag === null && terrain.materialId === null && terrain.editId === null &&
      terrain.revision === revision && Object.keys(terrain).length === 5;
    const fast = plain && bytes <= 32768 && Number.isFinite(actorId) && (laneId === null || Number.isFinite(laneId)) &&
      Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(supportY) && Number.isFinite(revision) && Number.isFinite(observedTick);
    if (fast && (tick.facts.length >= this._maxFacts || tick.factBytes + bytes + 256 > this._maxFactBytes)) { tick.dropped++; return null; }
    const terrainProvenance = fast ? Object.freeze({ status: 'complete', tag: null, materialId: null, editId: null, revision }) : terrain;
    const fact = { kind, spanId, actorId, laneId, action, actionInstanceId: instance, causeKind: 'support', contactRole: 'supported-body',
      positionAfter: Object.freeze({ x, y }), anchor: Object.freeze({ x, y: supportY }), surfaceRevision: revision, observedTick, precision: 'tick',
      physicalPayload: Object.freeze({ evidence: 'completed-support-cell', contactContinuity: 'consecutive-discrete-observations',
        terrainProvenance, surfaceCell: Object.freeze({ x, y: supportY }), terrainFeatureId: null, pressure: null, normal: null }) };
    if (!fast) return this.emitPhysicalFact(fact);
    return this._admit(tick, fact, bytes + 256, false, true);
  }
  emitMotion(actorId, laneId, phase, action, instance, parent, x0, y0, x1, y1, contactSpanId) {
    const tick = this._tick;
    if (!tick || !this.onBatch.handlers.size) return null;
    if (tick.facts.length >= this._maxFacts) { tick.dropped++; return null; }
    const displacementPixels = Math.hypot(x1 - x0, y1 - y0);
    const pathEvidence = 'committed-coordinate-write', contactEvidence = contactSpanId ? 'consecutive-support-endpoints' : 'unknown';
    const bytes = motionBytes + stringCost('MotionCommitted') + stringCost('tick') + stringCost(pathEvidence) +
      stringCost(contactEvidence) + stringCost(contactSpanId) + stringCost(action) + stringCost(instance) + (parent ? stringCost(parent) : 0);
    const fast = bytes <= 32768 && Number.isFinite(actorId) && Number.isFinite(phase) && (laneId === null || Number.isFinite(laneId)) &&
      Number.isFinite(x0) && Number.isFinite(y0) && Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(displacementPixels);
    if (fast && tick.factBytes + bytes + 256 > this._maxFactBytes) { tick.dropped++; return null; }
    const fact = { kind: 'MotionCommitted', contactSpanId, actorId, laneId, actionPhase: phase, action, actionInstanceId: instance,
      parentCauseIds: parent ? Object.freeze([parent]) : NO_CAUSES, positionBefore: Object.freeze({ x: x0, y: y0 }),
      positionAfter: Object.freeze({ x: x1, y: y1 }), precision: 'tick',
      physicalPayload: Object.freeze({ displacementPixels, pathEvidence, contactObserved: contactSpanId !== null, contactEvidence }) };
    if (!fast) return this.emitPhysicalFact(fact);
    return this._admit(tick, fact, bytes + 256, false, true);
  }
  _stage(event, legacy) {
    if (this._tick) {
      const current = this._tick;
      // Preserve terminal slots and the same dropped count without building
      // a deep copy of nonterminal observations that cannot enter this tick.
      let copied;
      try {
        if ((current.facts.length>=this._maxFacts || current.factBytes+256>this._maxFactBytes) &&
            !TERMINAL_TYPES.has(event?.kind) && !TERMINAL_TYPES.has(event?.type)) {
          current.dropped++; return null;
        }
        copied=copyFact(event);
      } catch { current.dropped++; return null; }
      const normal = current.facts.length < this._maxFacts && current.factBytes + copied.bytes <= this._maxFactBytes;
      const terminal = !normal && (TERMINAL_TYPES.has(copied.value?.kind) || TERMINAL_TYPES.has(copied.value?.type)) &&
        current.terminalFacts.length < this._maxTerminalFacts && current.terminalBytes + copied.bytes <= this._maxTerminalFactBytes;
      if (!normal && !terminal) { current.dropped++; return null; }
      const fact = copied.value && typeof copied.value === 'object' && !Array.isArray(copied.value) ? copied.value : { ...copied.value };
      return this._admit(current, fact, copied.bytes, legacy, normal);
    }
    return null;
  }
  _admit(current, fact, bytes, legacy, normal) {
    assertProcgenIdentityCapacity(this._causalSequence, 1, 'Physical event sequence');
    const causalSequence = ++this._causalSequence;
    fact.causalSequence = causalSequence;
    fact.eventId = this.pendingBatchIdentity() + ':' + causalSequence;
    if (this._interventionCommandId && !fact.commandId) fact.commandId = this._interventionCommandId;
    fact.worldId=current.worldId; fact.generation=current.generation; fact.batchId=this.pendingBatchIdentity();
    fact.simTick=current.tick; fact.subTick=0; fact.precision=fact.precision||'tick';
    const entry = { fact, legacy };
    if (normal) { current.facts.push(entry); current.factBytes += bytes; }
    else { current.terminalFacts.push(entry); current.terminalBytes += bytes; }
    return Object.freeze(fact);
  }
  _seal(snapshot, terrainRevisionAfter, transitionTo = null) {
    const current = this._tick;
    if (!current) throw new Error('No physical tick is being collected.');
    if (!this.onBatch.handlers.size && !current.facts.length && !current.terminalFacts.length) return null;
    const facts = current.terminalFacts.length ? [...current.facts, ...current.terminalFacts].sort((a, b) => a.fact.causalSequence - b.fact.causalSequence) : current.facts;
    const batchId = this.pendingBatchIdentity();
    const identified = facts.map(entry => entry.fact);
    // A motion's earlier support query is only a candidate. Join it to the
    // completed terrain observation after every actor has had a chance to edit
    // support. This is discrete endpoint evidence, never swept contact.
    const contacts = new Map(), byCommand = new Map();
    for (const fact of identified) {
      if (fact.kind==='ContactSpanBegan' || fact.kind==='ContactSpanUpdated') contacts.set(fact.spanId,fact);
      if (fact.commandId && !['CommandApplied','CommandRejected','CommandWaiting'].includes(fact.kind)) {
        let ids=byCommand.get(fact.commandId);
        if (!ids) { ids=[]; byCommand.set(fact.commandId,ids); }
        ids.push(fact.eventId);
      }
    }
    for (let index=0;index<identified.length;index++) {
      const fact=identified[index];
      if (fact.kind!=='MotionCommitted' || !fact.contactSpanId) continue;
      const contact = contacts.get(fact.contactSpanId);
      const qualified = contact && contact.actorId === fact.actorId && contact.actionInstanceId === fact.actionInstanceId && contact.observedTick === current.tick;
      const physicalPayload = Object.freeze({ ...fact.physicalPayload, contactObserved: !!qualified,
        contactEvidence: qualified ? 'consecutive-support-endpoints-and-completed-terrain' : 'unknown',
        contactSurfaceRevision: qualified ? contact.surfaceRevision : null, contactObservedTick: qualified ? contact.observedTick : null });
      identified[index]=Object.freeze({ ...fact, physicalPayload, contactSpanId:qualified?fact.contactSpanId:null });
    }
    const legacyFacts=[];
    for (let i=0;i<identified.length;i++) {
      const fact=identified[i];
      if (fact.kind==='CommandApplied' || fact.kind==='CommandRejected')
        identified[i]=Object.freeze({ ...fact, physicalEventIds:Object.freeze(byCommand.get(fact.commandId)||[]) });
      if (facts[i].legacy) legacyFacts.push(identified[i]);
    }
    const sealedFacts=Object.freeze(identified);
    const batch = Object.freeze({ version: 1, worldId: current.worldId, generation: current.generation,
      tick: current.tick, batchId, physicsOrderVersion: 1,
      sourceTimeMs: current.sourceTimeMs, tickDurationMs: current.tickDurationMs,
      firstSequence: sealedFacts[0]?.causalSequence ?? null, lastSequence: sealedFacts.at(-1)?.causalSequence ?? null,
      terrainRevisionBefore: current.terrainRevisionBefore, terrainRevisionAfter, snapshotRevision: snapshot?.revision ?? null,
      facts: sealedFacts, snapshot, terminalGenerationTransition: transitionTo == null ? null : Object.freeze({ from: current.generation, to: transitionTo }),
      completeness: current.dropped ? Object.freeze({ status: 'incomplete', dropped: current.dropped }) : Object.freeze({ status: 'complete', dropped: 0 }) });
    this._lastFactBudget = Object.freeze({ factBytes: current.factBytes, terminalBytes: current.terminalBytes, maximumFactBytes: this._maxFactBytes, maximumTerminalBytes: this._maxTerminalFactBytes, dropped: current.dropped, accounting: 'bounded-copy-estimate' });
    this._sealed.push({ batch, legacyFacts });
    return batch;
  }
  sealGeneration(snapshot, terrainRevisionAfter, nextGeneration) {
    const current = this._tick;
    if (!current) return;
    if (this._sealed.length) throw new Error('A physical tick supports at most one generation transition.');
    this._seal(snapshot, terrainRevisionAfter, nextGeneration);
    this._tick = { worldId: current.worldId, generation: nextGeneration, tick: current.tick,
      terrainRevisionBefore: terrainRevisionAfter, sourceTimeMs: current.sourceTimeMs,
      tickDurationMs: current.tickDurationMs, facts: [], terminalFacts: [], factBytes: 0, terminalBytes: 0, dropped: 0, ordinal: current.ordinal + 1 };
  }
  factBudget() { return this._lastFactBudget; }
  assertTickIdentityCapacity() {
    // One ordinary batch and, at most, one post-restart batch. Dropped facts do
    // not allocate identities, so these admitted inventories are a strict bound.
    const capacity = 2 * (this._maxFacts + this._maxTerminalFacts);
    assertProcgenIdentityCapacity(this._causalSequence, capacity, 'Physical event sequence');
    assertProcgenIdentityCapacity(this._sequence, capacity, 'Legacy physical event');
  }
  pendingBatchIdentity() { const tick = this._tick; return tick ? tick.batchId ??= `${tick.worldId}:${tick.generation}:${tick.tick}:${tick.ordinal}` : null; }
  commitTick(snapshot, terrainRevisionAfter) {
    this._seal(snapshot, terrainRevisionAfter);
    const sealed = this._sealed;
    this._tick = null; this._sealed = [];
    for (const { batch, legacyFacts } of sealed) {
      this.onBatch.trigger(batch);
      for (const fact of legacyFacts) super.emit(fact);
    }
    return sealed.map(entry => entry.batch);
  }
  abortTick() { this._tick = null; this._sealed = []; }
  snapshotIdentity() {
    if (this._tick) throw new Error('Cannot checkpoint an uncommitted physical tick.');
    return Object.freeze({ version: 1, causalSequence: this._causalSequence, legacySequence: this._sequence, coverage: this.identityCoverage });
  }
  restoreIdentity(value) {
    if (this._tick) throw new Error('Cannot replace an uncommitted physical identity.');
    const next = value == null ? { causalSequence: 0, legacySequence: 0, coverage: 'legacy-unavailable' } : validatePhysicalEventIdentity(value);
    this._causalSequence = next.causalSequence; this._sequence = next.legacySequence; this.identityCoverage = next.coverage;
    this._queue.length = 0;
  }
  dispose() { this.abortTick(); this.onBatch.dispose(); super.dispose(); }
}
export { ProcgenSoundEventBus, validatePhysicalEventIdentity };
