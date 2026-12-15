import { RECORDING_EXPORT_SCHEMA, recordingExportPeakBytes } from './MidiRecordingExportSnapshot.js';
import { smfVariable, smfTempo, smfHeader, smfTrackHeader, smfBeatTick } from './ProcgenSmfBytes.js';
import { planRecordedMidiExport } from './RecordedMidiExportPlan.js';
import { hashData } from '../../../core/CanonicalData.js';

export async function encodeRecordedMidi({ snapshot, window, options = {} } = {}, { signal, current = () => true, estimatedPeakBytes,
  onProgress = () => {}, yieldControl = () => new Promise(resolve => setTimeout(resolve, 0)) } = {}) {
  if (options.sourceTime !== undefined) throw new TypeError('Recorded output columns cannot substitute for a typed physical MIDI source.');
  const layout = options.layout ?? 'smf0', separate = layout === 'smf1';
  if (!separate && layout !== 'smf0') throw new RangeError('Choose SMF0 or SMF1 for a recording.');
  const count = snapshot?.count;
  if (!Number.isSafeInteger(estimatedPeakBytes) || estimatedPeakBytes < recordingExportPeakBytes(count) || snapshot.schema !== RECORDING_EXPORT_SCHEMA ||
      !(snapshot.timing instanceof Float64Array) || snapshot.timing.length !== count * 2 || !(snapshot.messages instanceof Uint8Array) || snapshot.messages.length !== count * 5 ||
      !(snapshot.routes instanceof Uint32Array) || snapshot.routes.length !== count || !Array.isArray(snapshot.outputIds) || snapshot.outputIds.length > 4096 ||
      [snapshot.timing, snapshot.messages, snapshot.routes].some(column => !(column.buffer instanceof ArrayBuffer)) ||
      snapshot.outputIds.some(id => typeof id !== 'string' || id.length > 4096) || snapshot.outputIds.reduce((sum, id) => sum + id.length, 0) > 524288 || !window || typeof window.recordingComplete !== 'boolean')
    throw new TypeError('Recorded MIDI requires its complete bounded source columns and workspace.');
  const guard = () => { signal?.throwIfAborted(); if (!current()) throw new Error('Recorded MIDI source ownership changed.'); };
  const checkpoint = async (phase, done) => { guard(); onProgress({ phase, completedUnits: done, totalUnits: count }); await yieldControl(); guard(); };
  guard();
  const { timing, messages, routes } = snapshot, ppq = Math.max(24, Math.min(32767, Math.round(Number(options.ppq) || 480)));
  const keep = new Uint8Array(count), next = new Uint32Array(count), ticks = new Float64Array(count), pending = new Map();
  const order = new Uint32Array(count);
  let ordered = 0, sorted = true;
  let omittedOnsets = 0, omittedReleases = 0, retained = 0, firstTempo = null, originalUmpInputs = 0;
  const counts = new Uint32Array(snapshot.outputIds.length * 2);
  for (let index = 0; index < count; index++) {
    const kind = messages[index * 5 + 4];
    if (kind === 4) originalUmpInputs++;
    if (kind === 1 || kind === 2) {
      if (routes[index] >= snapshot.outputIds.length) throw new TypeError('Malformed recorded MIDI route.');
      counts[routes[index] * 2 + kind - 1]++;
    }
    if (kind === 3) {
      const beat = timing[index * 2], bpm = timing[index * 2 + 1]; smfBeatTick(beat, ppq); smfTempo(bpm);
      if (!firstTempo || beat < firstTempo.beat) firstTempo = { beat, bpm };
    }
    if (index % 4096 === 4095) await checkpoint('selecting-recording-evidence', index + 1);
  }
  if (originalUmpInputs && !counts.some(value => value > 0)) throw Object.assign(new Error('Original UMP intent requires an explicit MIDI1 lowering plan; this source has no captured MIDI1 output.'), { code: 'original-ump-needs-lowering' });
  const plan = planRecordedMidiExport(snapshot, options, counts, firstTempo?.beat ?? null), submitted = plan.sourceLayer === 'api-accepted', evidence = submitted ? 1 : 2;
  for (let index = 0; index < count; index++) {
    const m = index * 5, kind = messages[m + 4], status = messages[m], family = status & 0xf0, length = messages[m + 3];
    if (kind > 4 || !Number.isFinite(timing[index * 2]) || kind === 4 && (status || messages[m + 1] || messages[m + 2] || length)) throw new RangeError('Malformed recording column.');
    if (kind === 1 || kind === 2) {
      if (status < 0x80 || status >= 0xf0 || length !== ([0xc0, 0xd0].includes(family) ? 2 : 3) || messages[m + 1] > 127 || messages[m + 2] > 127 || routes[index] >= snapshot.outputIds.length)
        throw new TypeError('Malformed recorded MIDI message.');
    }
    if (kind === 3 || kind === evidence && routes[index] === plan.routeIndex) {
      ticks[index] = smfBeatTick(timing[index * 2] - plan.originBeat, ppq);
      if (ordered && ticks[index] < ticks[order[ordered - 1]]) sorted = false;
      order[ordered++] = index;
    }
    if (index % 4096 === 4095) await checkpoint('ordering-recording', index + 1);
  }
  // Pair in receiver order. Scheduled messages may have been recorded
  // before earlier events, and equal ticks must keep submission order.
  guard();
  if (!sorted) {
    onProgress({ phase: 'sorting-recording', completedUnits: 0, totalUnits: ordered });
    order.subarray(0, ordered).sort((a, b) => ticks[a] - ticks[b] || a - b); guard();
  }
  for (let i = 0; i < ordered; i++) {
    const index = order[i], m = index * 5, status = messages[m], family = status & 0xf0;
    const on = family === 0x90 && messages[m + 2] > 0, off = family === 0x80 || family === 0x90 && !messages[m + 2];
    if (!on && !off) keep[index] = 1;
    else {
      const key = (status & 15) * 128 + messages[m + 1], queue = pending.get(key);
      if (on) {
        if (queue) { next[queue.tail] = index + 1; queue.tail = index; queue.count++; }
        else pending.set(key, { head: index, tail: index, count: 1 });
      } else if (!queue) omittedReleases++;
      else { keep[queue.head] = keep[index] = 1; queue.head = next[queue.head] - 1; if (!--queue.count) pending.delete(key); }
    }
    if (i % 4096 === 4095) await checkpoint('balancing-recording-notes', i + 1);
  }
  for (const queue of pending.values()) omittedOnsets += queue.count;
  let quantizedEvents = 0, maximumBeatError = 0, collapsedDistinctTimes = 0, previousBeat = -1;
  for (let i = 0; i < ordered; i++) {
    const row = order[i];
    if (keep[row]) {
      const beat = timing[2 * row] - plan.originBeat, error = Math.abs(beat - ticks[row] / ppq);
      if (error) quantizedEvents++;
      maximumBeatError = Math.max(maximumBeatError, error);
      if (retained && ticks[order[retained - 1]] === ticks[row] && beat !== previousBeat) collapsedDistinctTimes++;
      previousBeat = beat; order[retained++] = row;
    }
    if (i % 4096 === 4095) await checkpoint('measuring-recording-timing', i + 1);
  }
  const incomplete = !window.recordingComplete || window.firstLostSequence != null || window.droppedRecords ||
    window.incompleteReason || window.incompleteReasons?.length || Object.values(window.droppedCategories ?? {}).some(Boolean);
  const complete = !incomplete && !omittedOnsets && !omittedReleases;
  const reason = window.incompleteReason || window.incompleteReasons?.[0] || (incomplete ? 'incomplete-recording' : complete ? null : 'unpaired-note-boundary');
  const routeHash = plan.routeIndex == null ? null : await hashData({ outputId: snapshot.outputIds[plan.routeIndex] }); guard();
  const initialTempo = Object.freeze({ source: firstTempo ? 'captured-boundary' : 'caller-declared', bpm: firstTempo?.bpm ?? options.bpm ?? 120,
    firstCapturedBeat: firstTempo?.beat ?? null, unobservedPrefixBeats: firstTempo ? plan.placement === 'rebase-recording-start' ? 0 : firstTempo.beat : null });
  const exportPlan = Object.freeze({ ...plan, selectedOutputHash: routeHash, ppq, initialTempo });
  const endTick = retained ? ticks[order[retained - 1]] : 0;
  const manifest = { schema: 'procgen-recording-window/v1', complete, reason, reasons: window.incompleteReasons,
    fileLayout: { format: layout, tracks: separate ? 2 : 1, tempoTrack: 0, performanceTrack: separate ? 1 : 0, endTick },
    quantization: { policy: 'nearest-tick', quantizedEvents, maximumBeatError, collapsedDistinctTimes },
    ...(window.recordingId != null ? { recordingId: window.recordingId, recordingRevision: window.recordingRevision } : {}),
    evidence: submitted ? 'api-accepted' : 'intent-render', retainedRange: window.retainedRange, firstLostSequence: window.firstLostSequence,
    droppedRecords: window.droppedRecords, droppedCategories: window.droppedCategories, omittedOnsets, omittedReleases, exportPlan,
    ...(originalUmpInputs ? { excludedOriginalUmpIntents: originalUmpInputs } : {}) };
  const payload = new TextEncoder().encode(JSON.stringify(manifest)); if (payload.length > 4096) throw new RangeError('Recording manifest exceeds the 4 KiB export limit.');
  const denominator = [1, 2, 4, 8, 16, 32].includes(options.beatUnit) ? options.beatUnit : 4;
  const initial = [0, ...smfTempo(initialTempo.bpm), 0, 0xff, 0x58, 4, Math.min(255, Math.max(1, Math.round(options.beatsPerBar) || 4)), Math.log2(denominator), 24, 8,
    0, 0xff, 0x01, ...smfVariable(payload.length), ...payload];
  const lengths = [initial.length, 0], previous = [0, 0];
  for (let index = 0; index < retained; index++) {
    const row = order[index], tempo = messages[row * 5 + 4] === 3, track = separate && !tempo ? 1 : 0;
    lengths[track] += smfVariable(ticks[row] - previous[track]).length + (tempo ? 6 : messages[row * 5 + 3]);
    previous[track] = ticks[row];
    if (index % 4096 === 4095) await checkpoint('sizing-recording-file', index + 1);
  }
  for (let track = 0; track < manifest.fileLayout.tracks; track++) lengths[track] += smfVariable(endTick - previous[track]).length + 3;
  const byteLength = 22 + lengths[0] + (separate ? 8 + lengths[1] : 0);
  if (byteLength > 64 * 1048576) throw new RangeError('Recorded MIDI exceeds its bounded output.');
  const bytes = new Uint8Array(byteLength), offsets = [22 + initial.length, 30 + lengths[0]];
  bytes.set(smfHeader(ppq, lengths[0], separate)); bytes.set(initial, 22);
  if (separate) bytes.set(smfTrackHeader(lengths[1]), 22 + lengths[0]);
  previous.fill(0);
  for (let index = 0; index < retained; index++) {
    const row = order[index], m = row * 5, tempo = messages[m + 4] === 3, track = separate && !tempo ? 1 : 0;
    const delta = smfVariable(ticks[row] - previous[track]);
    bytes.set(delta, offsets[track]); offsets[track] += delta.length; previous[track] = ticks[row];
    if (tempo) { const data = smfTempo(timing[row * 2 + 1]); bytes.set(data, offsets[track]); offsets[track] += data.length; }
    else { const length = messages[m + 3]; for (let byte = 0; byte < length; byte++) bytes[offsets[track]++] = messages[m + byte]; }
    if (index % 4096 === 4095) await checkpoint('encoding-recording-file', index + 1);
  }
  for (let track = 0; track < manifest.fileLayout.tracks; track++)
    bytes.set([...smfVariable(endTick - previous[track]), 0xff, 0x2f, 0], offsets[track]);
  guard();
  return { bytes, manifest };
}
