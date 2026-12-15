const finite = value => Number.isFinite(value) ? value : null;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const clock = () => globalThis.performance?.now?.() ?? Date.now();
const MAX_FIELDS = 64;
const RECORD_PRIORITY = ['type', 'accepted', 'reason', 'note', 'channel', 'token', 'requestId', 'voiceId', 'captureScope', 'outputScope', 'outputId', 'backend',
  'program', 'velocity', 'localMasterGain', 'releaseVelocity', 'durationMs', 'matchedDurationMs', 'held', 'cc', 'value', 'scheduledMs', 'intendedMs', 'offScheduledMs',
  'audioTime', 'endAudioTime', 'tick', 'beat', 'beatClock', 'baseTickMs', 'tempoBpm', 'speed', 'frameMs', 'laneIndex', 'laneCount', 'lemmingId',
  'eventWorldX', 'automationDistance', 'distanceSource', 'eventType', 'sfxId', 'triggerType', 'trackId', 'ensembleRole', 'percussion', 'scaleName', 'scaleRoot', 'scaleDegrees', 'origin', 'seed', 'generation',
  'generationStartTick', 'laneSeed', 'themeId', 'originId', 'levelId', 'projectId', 'projectUpdatedAt'];
const RECORD_PRIORITY_KEYS = new Set(RECORD_PRIORITY);
const bounded = (value, depth = 0, budget = { remaining: 256 }) => {
  if (budget.remaining-- <= 0) return null;
  if (value == null || typeof value === 'boolean') return value ?? null;
  if (typeof value === 'number') return finite(value);
  if (typeof value === 'string') return value.slice(0, 256);
  if (depth > 5) return null;
  if (Array.isArray(value)) return value.slice(0, 32).map(entry => bounded(entry, depth + 1, budget));
  if (typeof value !== 'object') return null;
  const result = {};
  for (const key of Object.keys(value).slice(0, MAX_FIELDS)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    result[key.slice(0, 64)] = bounded(value[key], depth + 1, budget);
  }
  return result;
};
const protectedKeys = new Set(['seq', 'stage', 'dispatchMs', 'projection', '__proto__', 'constructor', 'prototype']);
const identityFields = new Set(['type', 'accepted', 'channel', 'note', 'token', 'requestId', 'voiceId', 'captureScope', 'outputScope', 'outputId', 'backend', 'cc']);
const emptyProjection = () => ({ omittedFields: 0, omittedArrayItems: 0, replacedValues: 0, shortenedStrings: 0,
  shortenedKeys: 0, lifecycleIncomplete: false });
const projectScalar = (value, loss) => {
  if (value == null) return null;
  if (typeof value === 'string') {
    if (value.length > 128) loss.shortenedStrings++;
    return value.slice(0, 128);
  }
  if (Number.isFinite(value) || typeof value === 'boolean') return value;
  loss.replacedValues++;
  return null;
};
const boundedRecord = (fields, result, loss) => {
  let remaining = 2048, count = 0;
  const maximum = MAX_FIELDS - (result.stage === 'api-dispatch' && fields?.type === 'noteOff' ? 5 : 4);
  const append = key => {
    const name = key.slice(0, 64);
    if (count >= maximum || protectedKeys.has(name) || Object.hasOwn(result, name)) {
      loss.omittedFields++;
      if (identityFields.has(key)) loss.lifecycleIncomplete = true;
      return;
    }
    const raw = fields[key], array = Array.isArray(raw);
    const value = array ? raw.slice(0, 32).map(item => projectScalar(item, loss)) : projectScalar(raw, loss);
    if (array && raw.length > 32) loss.omittedArrayItems += raw.length - 32;
    if (name !== key) loss.shortenedKeys++;
    const size = name.length + JSON.stringify(value).length + 4;
    if (size > remaining) {
      loss.omittedFields++;
      if (identityFields.has(key)) loss.lifecycleIncomplete = true;
      return;
    }
    if (identityFields.has(key) && raw != null && (array || raw !== value)) loss.lifecycleIncomplete = true;
    result[name] = value;
    remaining -= size;
    count++;
  };
  if (fields != null) {
    for (const key of RECORD_PRIORITY) if (Object.hasOwn(fields, key)) append(key);
    for (const key in fields) if (Object.hasOwn(fields, key) && !RECORD_PRIORITY_KEYS.has(key)) append(key);
  }
  if (loss.omittedFields || loss.omittedArrayItems || loss.replacedValues || loss.shortenedStrings || loss.shortenedKeys || loss.lifecycleIncomplete)
    result.projection = loss;
  return result;
};
const copyRecord = record => {
  const copy = { ...record };
  for (const key in copy) if (Object.hasOwn(copy, key) && Array.isArray(copy[key])) copy[key] = copy[key].slice();
  if (record.projection) copy.projection = { ...record.projection };
  return copy;
};
export const captureGateKey = record => JSON.stringify([record.captureScope ?? null,
  record.outputScope ?? record.outputId ?? record.backend ?? null, record.channel ?? null, record.note ?? null]);
export const captureReleaseMatches = (note, record) =>
  (record.token == null || record.token === note.token) && (record.requestId == null || record.requestId === note.requestId) &&
  (record.voiceId == null || record.voiceId === note.voiceId);
const csvCell = value => value == null ? '' : '"' + String(value).replaceAll('"', '""') + '"';
const CSV_FIELDS = ['seq', 'stage', 'type', 'dispatchMs', 'intendedMs', 'scheduledMs', 'audioTime', 'tick', 'beat', 'beatClock', 'baseTickMs', 'tempoBpm', 'localMasterGain', 'speed', 'frameMs', 'outputId', 'outputScope', 'captureScope', 'backend', 'origin', 'seed', 'generation', 'generationStartTick', 'laneSeed', 'themeId', 'originId', 'levelId', 'projectId', 'projectUpdatedAt', 'scaleName', 'scaleRoot', 'scaleDegrees', 'requestId', 'token', 'voiceId', 'laneIndex', 'laneCount', 'lemmingId', 'sfxId', 'eventType', 'triggerType', 'trackId', 'ensembleRole', 'channel', 'program', 'note', 'velocity', 'releaseVelocity', 'durationMs', 'matchedDurationMs', 'cc', 'value', 'reason', 'accepted', 'held', 'waveform', 'endAudioTime', 'rms', 'peak', 'frames', 'sampleRate', 'acousticReceipt', 'count', 'projection'];

/** Observes finite output sessions. It never routes, sends or changes musical state. */
class MidiOutputCapture {
  constructor({ capacity = 4096, maxDurationMs = 120000, nowMs = clock } = {}) {
    this.capacity = clamp(Math.trunc(finite(capacity) ?? 4096), 64, 32768);
    this.maxDurationMs = clamp(finite(maxDurationMs) ?? 120000, 100, 300000);
    this._nowMs = typeof nowMs === 'function' ? nowMs : clock;
    this._ring = new Array(this.capacity);
    this._active = false;
    this._written = 0;
    this._startedMs = null;
    this._endedMs = null;
    this._metadata = {};
    this._stopReason = null;
    this._noteGates = new Map();
    this._lifecycleTruncated = 0;
    this._projection = { ...emptyProjection(), records: 0 };
  }

  start(metadata = {}) {
    this._ring.fill(undefined);
    this._noteGates.clear();
    this._lifecycleTruncated = 0;
    this._projection = { ...emptyProjection(), records: 0 };
    this._written = 0;
    this._startedMs = this._nowMs();
    this._endedMs = null;
    this._stopReason = null;
    this._metadata = bounded(metadata);
    this._active = true;
    return this.getState();
  }

  stop(reason = 'manual') {
    if (this._active) this._endedMs = this._nowMs();
    this._active = false;
    this._stopReason = String(reason).slice(0, 256);
    return this.getState();
  }

  isActive() {
    if (this._active && this._nowMs() - this._startedMs >= this.maxDurationMs) this.stop('duration-limit');
    return this._active;
  }

  record(stage, fields = {}) {
    if (!this.isActive()) return null;
    const now = this._nowMs(), loss = emptyProjection(), name = String(stage);
    if (name.length > 64) loss.shortenedStrings++;
    const record = boundedRecord(fields, { seq: this._written + 1, stage: name.slice(0, 64), dispatchMs: now }, loss);
    this._written++;
    if (record.projection) {
      this._projection.records++;
      this._projection.lifecycleIncomplete ||= loss.lifecycleIncomplete;
      this._projection.omittedFields += loss.omittedFields;
      this._projection.omittedArrayItems += loss.omittedArrayItems;
      this._projection.replacedValues += loss.replacedValues;
      this._projection.shortenedStrings += loss.shortenedStrings;
      this._projection.shortenedKeys += loss.shortenedKeys;
    }
    if (stage === 'api-dispatch' && record.accepted !== false && !loss.lifecycleIncomplete) {
      const gateKey = captureGateKey(record);
      if (record.type === 'noteOn') {
        if (this._noteGates.size >= 512) { this._noteGates.delete(this._noteGates.keys().next().value); this._lifecycleTruncated += 1; }
        const id = record.seq;
        this._noteGates.set(id, { gateKey, token: record.token, requestId: record.requestId, voiceId: record.voiceId,
          outputId: record.outputId, outputScope: record.outputScope, channel: record.channel, startMs: record.scheduledMs ?? now });
      } else if (record.type === 'noteOff') {
        for (const [id, note] of this._noteGates) {
          if (note.gateKey !== gateKey || !captureReleaseMatches(note, record)) continue;
          record.matchedDurationMs = Math.max(0, (record.scheduledMs ?? now) - note.startMs);
          this._noteGates.delete(id); break;
        }
      } else if (record.type === 'clear' || record.type === 'sendAllNotesOff' || (record.type === 'controlChange' && [120, 123].includes(record.cc))) {
        for (const [id, note] of this._noteGates) {
          if (note.outputScope === record.outputScope && note.outputId === record.outputId && (record.channel == null || note.channel === record.channel)) this._noteGates.delete(id);
        }
      }
    }
    this._ring[(record.seq - 1) % this.capacity] = record;
    return record.seq;
  }

  // Merge internal observation layers without materializing a wide spread object.
  // The null prototype keeps an own __proto__ field inert until bounded filtering.
  recordWithContext(stage, fields, defaults, captureScope) {
    if (!this.isActive()) return null;
    const merged = Object.assign(Object.create(null), defaults, fields);
    merged.captureScope = captureScope;
    return this.record(stage, merged);
  }

  getState() {
    if (this._active && this._nowMs() - this._startedMs >= this.maxDurationMs) this.stop('duration-limit');
    return { active: this._active, capacity: this.capacity, maxDurationMs: this.maxDurationMs,
      recorded: this._written, retained: Math.min(this._written, this.capacity), truncated: Math.max(0, this._written - this.capacity),
      projection: { ...this._projection }, lifecycleTruncated: this._lifecycleTruncated, observedOpenGates: this._noteGates.size,
      startedMs: this._startedMs, endedMs: this._endedMs, stopReason: this._stopReason };
  }

  snapshot() {
    const state = this.getState(), records = [];
    const first = Math.max(0, this._written - this.capacity);
    for (let index = first; index < this._written; index += 1) records.push(copyRecord(this._ring[index % this.capacity]));
    return { schemaVersion: 1, clock: 'monotonic milliseconds on the capture host',
      evidence: 'Bounded diagnostic fields for API dispatch and local synth scheduling. Use a causal take for full intents. Acoustic playback and physical device receipt are unverified.',
      metadata: bounded(this._metadata), state, records };
  }

  toJSONL() {
    const snapshot = this.snapshot(), { records, ...header } = snapshot;
    return [JSON.stringify({ kind: 'midi-capture', ...header }), ...records.map(record => JSON.stringify(record))].join('\n') + '\n';
  }

  toCSV() { return serializeMidiCaptureCSV(this.snapshot()); }
}

const serializeMidiCaptureCSV = snapshot => [CSV_FIELDS.join(','), ...(snapshot.records || []).map(record => CSV_FIELDS.map(field => csvCell(field === 'projection' && record.projection ? JSON.stringify(record.projection) : record[field])).join(','))].join('\r\n') + '\r\n';
const createMidiOutputCapture = options => new MidiOutputCapture(options);
export { MidiOutputCapture, createMidiOutputCapture, serializeMidiCaptureCSV };
