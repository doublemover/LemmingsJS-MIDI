import { borrowCausalPage, retireCausalRead } from './CausalReadLeases.js';
import { queryCausalCoverage } from './CausalCoverage.js';
import { hashJournalData } from './CausalJournalCanonical.js';
import { createProcgenRetirementScope } from '../ProcgenRetirement.js';

const requireLoop = (ok, message) => { if (!ok) throw new Error(message); };
const identity = intent => JSON.stringify([intent.generation, intent.voiceId]);
const boundary = value => Number.isSafeInteger(value) && value >= 0;
const limit = 8192;

// Work against complete committed batch/intent pairs only. Historical IDs and
// source timestamps stay on the immutable source. Delivery always has new IDs.
export function compilePerformanceLoop({ manifest, records, firstTick, lastTick, mode = 'eventTape',
  heldVoicePolicy = 'release', reverse = false, iterations = 4, executionEpoch }) {
  requireLoop(['eventTape', 'resimulate'].includes(mode) && typeof reverse === 'boolean' && (!reverse || mode === 'eventTape') &&
    ['release', 'carry', 'retrigger'].includes(heldVoicePolicy) && Number.isInteger(iterations) && iterations > 0 && iterations <= 100 &&
    typeof executionEpoch === 'string' && executionEpoch.length > 0 && executionEpoch.length <= 128, 'Invalid physical loop policy.');
  const prefix = manifest.prefix, proof = prefix?.boundaryQualification;
  requireLoop(!prefix || prefix.mode === 'immutable-prefix' && proof?.status === 'validated-by-current-runtime-reperformance' &&
    proof.throughSequence === prefix.throughSequence && proof.sourceTakeId === prefix.takeId && proof.sourceCanonicalHash === prefix.parentHash,
  'A branch loop requires a verified immutable parent boundary.');
  requireLoop((manifest.complete || prefix && manifest.state === 'recording' && manifest.durableSequence === manifest.admittedSequence &&
    manifest.coverage?.status === 'complete') && manifest.canonicalHash && Array.isArray(manifest.boundaryState?.voices) &&
    !manifest.boundaryState.voices.length, 'Choose a complete take or flushed physical branch with a known silent starting boundary.');
  const source = manifest.coverage?.sourceRange;
  firstTick ??= source?.firstTick; lastTick ??= source?.lastTick;
  requireLoop(boundary(firstTick) && boundary(lastTick) && firstTick <= lastTick && lastTick - firstTick < 4096 &&
    queryCausalCoverage({ coverage: manifest.coverage, kind: 'musical-intents', range: { firstTick: source?.firstTick, lastTick } }).status === 'known-covered',
  'Loop boundaries require continuous physical and musical coverage.');
  const live = new Map(), spans = [], pairs = [];
  let pending = null, origin = null, end = null, count = 0, throughSequence = 0, generation = null;
  requireLoop(Array.isArray(records) && records.length <= limit, 'Narrow the loop to 4096 committed boundaries.');
  for (const record of records) {
    if (record.kind === 'physical-batch') {
      const batch = record.payload;
      requireLoop(!pending && record.tick === batch.tick && record.generation === batch.generation &&
        Number.isFinite(batch.sourceTimeMs) && Number.isFinite(batch.tickDurationMs) && batch.tickDurationMs > 0 &&
        batch.completeness?.status === 'complete', 'Incomplete physical loop batch.');
      pending = record; continue;
    }
    requireLoop(pending && record.kind === 'musical-intents' && pending.tick === record.tick && pending.generation === record.generation &&
      record.sequence === pending.sequence + 1 && record.payload.batchId === pending.payload.batchId &&
      Array.isArray(record.payload.intents), 'A loop boundary splits a causal batch.');
    const batch = pending.payload, selected = record.tick >= firstTick;
    if (selected && !pairs.length) requireLoop(!live.size, 'Choose an earlier start to include the original held attack.');
    pending = null;
    if (selected) {
      generation ??= record.generation;
      requireLoop(record.generation === generation && record.tick <= lastTick && record.tick === firstTick + pairs.length &&
        (end == null || batch.sourceTimeMs > end), 'Select a contiguous loop in one physical generation.');
      origin ??= batch.sourceTimeMs - batch.tickDurationMs; end = batch.sourceTimeMs;
      throughSequence = record.sequence; pairs.push(record.sequence);
    }
    for (const intent of record.payload.intents) {
      requireLoop(++count <= limit && intent?.voiceId && intent.generation === batch.generation && boundary(intent.generation) && ['begin', 'update', 'end'].includes(intent.kind),
        'Invalid or oversized captured gate sequence.');
      const key = identity(intent), prior = live.get(key);
      const time = intent.scoreTime, offset = (time?.simTick - batch.tick) + (time?.subTick ?? 0);
      const at = batch.sourceTimeMs + offset * batch.tickDurationMs;
      requireLoop(Number.isFinite(at), 'A captured gate has no physical time.');
      if (intent.kind === 'begin') {
        requireLoop(!prior, 'Duplicate captured onset.');
        const span = { intent, start: at, updates: [], end: null, selected };
        live.set(key, span); if (selected) spans.push(span);
      } else {
        requireLoop(prior && at >= (prior.updates.at(-1)?.at ?? prior.start), 'Captured gate history is incomplete or out of order.');
        if (intent.kind === 'end') { prior.end = at; prior.ending = intent; live.delete(key); }
        else prior.updates.push({ at, intent });
      }
    }
    if (!selected) requireLoop(live.size <= 512, 'Loop pickup inventory exceeds capacity.');
  }
  requireLoop(!pending && pairs.length === lastTick - firstTick + 1 && end > origin && end - origin <= 60000 &&
    ![...live.values()].some(span => !span.selected), 'Select complete physical boundaries spanning at most 60 seconds.');
  const durationMs = end - origin;
  for (const span of spans) {
    requireLoop(span.start >= origin && span.start <= end && (span.end ?? end) <= end &&
      (span.updates.at(-1)?.at ?? span.start) <= end, 'A delayed response crosses the selected playback interval.');
    if (reverse) {
      const start = span.start;
      span.start = origin + end - (span.end ?? end); span.end = origin + end - start;
      const states = [span.intent, ...span.updates.map(value => value.intent)];
      span.attackExpression = states.at(-1).expression;
      span.updates = span.updates.map(({ at, intent }, i) => ({ at: origin + end - at, intent,
        expression: states[i].expression })).reverse();
    }
  }
  const description = Object.freeze({ takeId: manifest.takeId, takeRevision: manifest.revision, sourceCanonicalHash: manifest.canonicalHash,
    firstTick, lastTick, throughSequence, mode, iterations, executionEpoch, durationMs, heldVoicePolicy,
    parentTakeId: prefix?.takeId ?? null, forkSequence: prefix?.throughSequence ?? null, sourceState: manifest.state ?? 'finalized',
    tailPolicy: 'short-cue-release', transformed: reverse, direction: reverse ? 'reversed event contours' : 'forward',
    sourceAttacks: spans.length, liveWorld: 'paused', snapped: false });
  const iteration = index => {
    requireLoop(boundary(index) && index < iterations, 'Loop iteration is outside the admitted range.');
    const iterationEpoch = executionEpoch + ':' + index, events = [];
    for (const [ordinal, span] of spans.entries()) {
      const held = span.end == null, carry = held && heldVoicePolicy === 'carry';
      const owner = carry ? executionEpoch + ':0' : iterationEpoch, voiceId = owner + ':' + ordinal;
      const add = (kind, at, source, expression, derived = false) => events.push({ kind, atMs: at - origin, voiceId, owner, iterationEpoch,
        source, expression, derived, order: events.length });
      if (!carry || !index) {
        const retrigger = held && heldVoicePolicy === 'retrigger' && index > 0;
        add('begin', retrigger ? origin : span.start, span.intent, span.attackExpression ?? span.intent.expression, retrigger || reverse);
      }
      for (const change of span.updates) add('update', change.at, change.intent, change.expression ?? change.intent.expression, reverse);
      if (!carry || index + 1 === iterations) add('end', span.end ?? end, span.ending ?? span.intent, null, held || reverse);
    }
    return events.sort((a, b) => a.atMs - b.atMs || a.order - b.order);
  };
  return { description, iteration };
}

const wait = (ms, signal) => new Promise((resolve, reject) => {
  signal.throwIfAborted();
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
  signal.addEventListener('abort', stop, { once: true });
});

export async function runPerformanceLoop({ journal, manifest, runtime, audio, options, controller, onProgress, resourceBudget }) {
  const { signal } = controller, takeId = manifest.takeId;
  const route = audio?.getMonitorRouteState(), context = audio?.getAudioContext();
  requireLoop(context?.state === 'running' && ['ready', 'playing-route'].includes(route?.state) &&
    ['rehearsal', 'separate-device'].includes(route.mode), 'Enable audio and choose a Prelisten route before looping.');
  const check = () => {
    signal.throwIfAborted();
    requireLoop(context === audio.getAudioContext() && context.state === 'running' && audio.getMonitorRouteState().revision === route.revision,
      'Loop prelisten route or clock changed.');
  };
  const token = {}, owner = 'causal-loop', scope = createProcgenRetirementScope();
  let loan, audition, session;
  resourceBudget?.reserve({ token, owner, generation: 0, kind: 'checkpoint', bytes: 16 * 1048576, pinned: true, reloadable: false });
  try {
    check();
    const verified = await journal.verify(takeId, { signal });
    requireLoop(verified.revision === manifest.revision && verified.canonicalHash === manifest.canonicalHash && verified.verifiedThroughSequence === manifest.durableSequence, 'Take verification changed before looping.');
    loan = await borrowCausalPage(journal, { takeId, takeRevision: manifest.revision, kinds: ['physical-batch', 'musical-intents'],
      lastTick: options.lastTick ?? manifest.coverage.sourceRange.lastTick, limit, signal });
    check();
    const { records, nextSequence } = loan.value;
    requireLoop(nextSequence == null, 'Narrow the loop to one complete captured page.');
    const plan = compilePerformanceLoop({ ...options, manifest, records }), { description } = plan;
    requireLoop(description.sourceAttacks > 0, 'The selected interval has no captured attacks.');
    const sourceHash = await hashJournalData(records, { maxBytes: 8 * 1048576, maxNodes: 500000 });
    const rate = context.sampleRate, frames = Math.round(description.durationMs * rate / 1000);
    requireLoop(frames > 0, 'The selected phrase is shorter than one output frame.');
    const result = { ...description, sourceHash, completedIterations: 0, comparedIterations: 0, scheduled: 0, active: true };
    const compare = async index => {
      const { receipt } = await runtime.reperform({ takeId, throughSequence: description.throughSequence, mode: 'compatibility',
        executionEpoch: description.executionEpoch + ':' + index, signal, useValidatedCheckpoint: false });
      check();
      requireLoop(receipt.compatibilityMatch && receipt.boundaryComplete && receipt.takeRevision === manifest.revision &&
        receipt.sourceCanonicalHash === manifest.canonicalHash && receipt.throughSequence === description.throughSequence &&
        receipt.comparedBatches === records.length / 2, 'Physical loop comparison failed before cue admission.');
      result.comparedIterations++;
    };
    // Preflight all iterations from the original checkpoint. Replay cost may
    // exceed a short phrase. Never make this a render-clock deadline.
    if (description.mode === 'resimulate') {
      requireLoop(records.length / 2 * description.iterations <= 10000, 'Choose fewer iterations or a shorter take for physical resimulation.');
      for (let i = 0; i < description.iterations; i++) {
        await compare(i); onProgress({ ...result, active: false, iteration: i + 1 });
      }
    }
    check();
    audition = await audio.acquireAudition({ source: { name: 'Physical loop · ' + manifest.takeName.slice(0, 110),
      kind: 'physical-take-loop', revision: String(manifest.revision), sourceRef: takeId },
    routeRevision: route.revision, signal, onStop: reason => controller.abort(new Error(String(reason))) });
    check();
    session = audio.createSession('Physical loop ' + description.executionEpoch, { workloadClass: 'cue' });
    requireLoop(await session?.enable(), 'Could not acquire isolated loop cue voices.'); check();
    const backend = session.createInstrumentBackend({ gateMode: 'owned' });
    const patch = { id: 'physical-loop-reference', revision: 1, engineId: 'native-oscillator', engineVersion: 1,
      parameters: {}, sampleRefs: [], voicePolicy: { maxVoices: 64 }, mix: { gain01: 0.4, pan01: 0 } };
    const ready = await backend.prepare({ status: 'ready', patch, receipt: { patchId: patch.id, revision: patch.revision } });
    requireLoop(ready.status === 'ready', 'Loop reference instrument refused preparation.'); check();
    audition.markReady();
    const until = async frame => {
      const deadline = performance.now() + 2000 + Math.max(0, frame / rate - context.currentTime) * 1000;
      while (context.currentTime * rate < frame) {
        check(); requireLoop(performance.now() < deadline, 'The cue clock stopped advancing.');
        await wait(Math.min(100, Math.max(1, (frame / rate - context.currentTime) * 1000)), signal);
      }
      check();
    };
    const accepted = response => requireLoop(response?.status === 'accepted', 'Loop cue refused ' + (response?.reason || 'event'));
    const start = Math.ceil((context.currentTime + 0.25) * rate);
    const epoch = description.executionEpoch;
    let leaseGeneration = null;
    let lastLease = 0;
    const renew = at => {
      const deadline = at + frames + Math.ceil(rate);
      if (deadline <= lastLease) return;
      if (leaseGeneration != null && description.heldVoicePolicy === 'carry') accepted(backend.renewExecutionLease(leaseGeneration, epoch, deadline));
      lastLease = deadline;
    };
    for (let index = 0; index < description.iterations; index++) {
      const base = start + index * frames;
      await until(base - rate * 0.25);
      requireLoop(context.currentTime * rate <= base, 'Loop preparation missed its boundary. Playback stopped without a late attack.');
      renew(base);
      onProgress({ ...result, iteration: index + 1 });
      if (!index) audition.markPlaying();
      for (const event of plan.iteration(index)) {
        const target = base + Math.round(event.atMs * rate / 1000);
        await until(target - rate * 0.25);
        const { voiceId, source, expression } = event;
        check();
        if (event.kind === 'begin') {
          if (leaseGeneration == null) {
            accepted(backend.renewExecutionLease(source.generation, epoch, lastLease)); leaseGeneration = source.generation;
          }
          accepted(backend.begin({ ...source, kind: 'begin', voiceId, onsetId: voiceId, expression: expression ?? {} }, target, epoch));
        } else if (event.kind === 'update') accepted(backend.update(voiceId, expression ?? {}, target, epoch));
        else accepted(backend.end(voiceId, { seconds: 0.015, ...(source.terminationReason === 'one-shot' ?
          { mode: 'one-shot', tailSeconds: 0.04 } : {}) }, target, epoch));
        result.scheduled++;
      }
      if (description.heldVoicePolicy !== 'carry') leaseGeneration = null;
      result.completedIterations++;
    }
    await until(start + description.iterations * frames + Math.ceil(0.06 * rate));
    return { ...result, active: false };
  } finally {
    const cleanup = scope.retire([{ name: 'cue', run: () => session?.dispose() }, { name: 'source', run: () => retireCausalRead(loan) },
      { name: 'loop-workspace', run: () => { if (resourceBudget?.release({ token, owner }) === false) throw new Error('Loop workspace retirement failed.'); } }]);
    await cleanup.completion; await audition?.close(cleanup);
    if (cleanup.outcome !== 'complete') throw Object.assign(new Error('Loop ownership remains unresolved.'), { retirement: cleanup });
  }
}
