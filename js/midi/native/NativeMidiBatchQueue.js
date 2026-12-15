import { parseWords } from '../protocol/UmpPacketCodec.js';
import { validateControllerPolicyIds } from './NativeMidiBridgeProtocol.js';

const failure = reason => Object.assign(new Error(reason), { notSubmitted: true });
export function createNativeMidiBatchQueue({ client, maximumWords = 65536, maximumBatches = 128, maximumJobs = 4096, maximumBytes = 8 * 1048576 } = {}) {
  for (const value of [maximumWords,maximumBatches,maximumJobs,maximumBytes]) if (!Number.isSafeInteger(value) || value<1) throw new RangeError('Invalid native queue capacity.');
  const limits = (words,batches,jobs,bytes) => ({
    words:maximumWords-Math.min(words,Math.floor(maximumWords/4)),
    batches:maximumBatches-Math.min(batches,Math.floor(maximumBatches/4)),
    jobs:maximumJobs-Math.min(jobs,Math.floor(maximumJobs/4)),
    bytes:maximumBytes-Math.min(bytes,Math.floor(maximumBytes/4))
  });
  const releaseLimits=limits(0,0,0,0),performanceLimits=limits(4096,8,1024,2097152);
  const expressionLimits=Object.fromEntries(Object.entries(performanceLimits).map(([key,value])=>[key,Math.max(1,Math.floor(value*2/3))]));
  const pressure={acceptedJobs:0,acceptedWords:0,refusedJobs:0,thinnedExpression:0,lastRefusal:null};
  const groups = new Set(), tails = new Map(), performanceChains = new Map();
  let queuedWords = 0, jobs = 0, retainedBytes = 0, flushPending = false, closed = false;
  const release = group => {
    if (group.settled) return; group.settled = true; groups.delete(group); if (tails.get(group.key) === group) tails.delete(group.key);
    group.cancelWait?.();
    queuedWords -= group.wordCount; jobs -= group.jobs.length; retainedBytes -= group.retainedBytes;
  };
  const notify = (job, row) => { try { job.onReceipt?.(Object.freeze(row)); } catch {} };
  const receiptFor = (group, job, row) => {
    if (row.kind === 'queued') return Object.freeze({ ...row, provenance: job.provenance });
    const observed = Number.isSafeInteger(row.acceptedWords), accepted = observed ? Math.min(job.words.length, Math.max(0, row.acceptedWords - job.offset)) : 0;
    const complete = observed && accepted === job.words.length;
    const failedHere = observed && row.failureWordOffset >= job.offset && row.failureWordOffset < job.offset + job.words.length;
    const unconfirmed = !!row.failedPacketUnconfirmed && (!observed || failedHere);
    let packets = 0; for (const end of job.packetEnds) if (end <= accepted) packets++;
    return Object.freeze({ ...row, session: group.session, grant: group.grant, execution: group.execution, kind: complete ? 'driver-submitted' : accepted ? 'partial' : row.kind === 'cancelled' ? 'cancelled' : 'rejected',
      acceptedWords: accepted, acceptedPackets: packets, failureWordOffset: failedHere ? row.failureWordOffset - job.offset : accepted,
      failedPacketUnconfirmed: unconfirmed, submissionExtent: !observed && unconfirmed ? 'unobserved-batch' : 'observed-prefix', provenance: job.provenance,
      nativeBatch: Object.freeze({ requestId: row.requestId ?? null, packetOffset: job.packetOffset, acceptedWords: observed ? row.acceptedWords : null, wordOffset: job.offset, totalWords: group.wordCount,
        failedPacketUnconfirmed: !!row.failedPacketUnconfirmed, reason: row.reason ?? null }) });
  };
  const settle = (group, row) => { if (group.settled) return; for (const job of group.jobs) job.resolve(receiptFor(group, job, row)); release(group); };
  const startGroup = async group => {
    const outcomes = await Promise.all(group.dependencies.map(async dependency => {
      try { const receipt = await dependency.completion; return !dependency.requireSubmitted || receipt?.kind === 'driver-submitted'; } catch { return !dependency.requireSubmitted; }
    }));
    if (outcomes.some(allowed => !allowed)) { settle(group, { kind: 'cancelled', acceptedWords: 0, failedPacketUnconfirmed: false, reason: 'dependent-native-write-was-not-submitted' }); return false; }
    if (group.settled || closed || group.session !== client.session) { settle(group, { kind: 'cancelled', acceptedWords: 0, failedPacketUnconfirmed: false, reason: 'native-batch-owner-retired' }); return false; }
    const currentClock = () => {
      if (group.clockEpoch == null) return true;
      const current = client.clockStatus();
      if (current.epoch === group.clockEpoch && current.status === 'synchronized') return true;
      settle(group, { kind: 'cancelled', acceptedWords: 0, failedPacketUnconfirmed: false, reason: 'native-clock-epoch-retired' });
      return false;
    };
    if (!currentClock()) return false;
    const lookaheadMs = client.clockStatus?.().maximumLookaheadMs ?? 1950;
    const waitMs = group.targetTimeMs - (typeof client.now === 'function' ? client.now() : performance.now()) - lookaheadMs;
    if (waitMs > 0) await new Promise(resolve => { const timer = setTimeout(() => { group.cancelWait = null; resolve(); }, Math.min(waitMs + 1, 2000)); group.cancelWait = () => { clearTimeout(timer); group.cancelWait = null; resolve(); }; });
    if (group.settled || closed || group.session !== client.session) { settle(group, { kind: 'cancelled', acceptedWords: 0, failedPacketUnconfirmed: false, reason: 'native-batch-owner-retired' }); return false; }
    if (!currentClock() || group.settled || closed) return false;
    group.started = true;
    const words = new Array(group.wordCount); let at = 0; for (const job of group.jobs) for (const word of job.words) words[at++] = word;
    const first = group.jobs[0].provenance;
    const provenance = Object.freeze({ schema: 'lemmings-native-intent-batch/v1', worldId: first.worldId, generation: first.generation, batchId: first.batchId,
      intents: group.jobs.length, receiptMapping: 'owned-browser-packet-ranges', sourceOrder: first.sourceOrder ?? null });
    let receipt;
    try { receipt = await client.sendBatch({ grant: group.grant, execution: group.execution, targetTimeMs: group.targetTimeMs, priority: group.priority, words, provenance, leasePolicyIds: [...group.leasePolicyIds],
      onReceipt: row => { for (const job of group.jobs) notify(job, receiptFor(group, job, row)); } }); }
    catch (error) { receipt = error.receipt || { kind: 'error', reason: error.message, failedPacketUnconfirmed: error.notSubmitted !== true }; }
    settle(group, receipt); return receipt.kind === 'driver-submitted';
  };
  const flush = () => {
    flushPending = false;
    for (const group of groups) {
      if (group.submitted || group.settled) continue; group.submitted = true; if (tails.get(group.key) === group) tails.delete(group.key);
      if (group.priority !== 1) { void startGroup(group); continue; }
      const key = [group.session, group.grant, group.execution, group.clockEpoch].join(':');
      const previous = performanceChains.get(key) || Promise.resolve(true);
      const completion = previous.then(allowed => {
        if (!allowed) { settle(group, { kind: 'rejected', acceptedWords: 0, failedPacketUnconfirmed: false, reason: 'preceding-native-performance-batch-failed' }); return false; }
        return startGroup(group);
      });
      performanceChains.set(key, completion);
      // Failed chains remain fenced until their execution retires. A
      // completed or rebased chain need not retain the captured job graph.
      void completion.then(allowed => {
        if (performanceChains.get(key) === completion && (allowed || closed || client.session !== group.session ||
            group.clockEpoch != null && client.clockStatus().epoch !== group.clockEpoch)) performanceChains.delete(key);
      });
    }
  };
  return Object.freeze({
    enqueue({ grant, execution, targetTimeMs, priority = 1, expression = false, words, provenance, leasePolicyIds = [], dependencies = [], onReceipt }) {
      if (closed || !Number.isSafeInteger(grant) || grant < 1 || !Number.isSafeInteger(execution) || execution < 1 || !Number.isFinite(targetTimeMs) || !Number.isInteger(priority) || priority < 0 || priority > 2) return { status: 'rejected', reason: 'native-batch-owner-unavailable' };
      let owned, metadata, packetEnds, bytes, policies;
      try {
        if (typeof SharedArrayBuffer === 'function' && words?.buffer instanceof SharedArrayBuffer) throw failure('Shared native batch words');
        if (!Array.isArray(dependencies) || dependencies.length > 16 || dependencies.some(row => !row || typeof row.completion?.then !== 'function' || typeof row.requireSubmitted !== 'boolean')) throw failure('Invalid native write dependencies');
        policies = validateControllerPolicyIds(leasePolicyIds);
        if (!Array.isArray(words) && !(words instanceof Uint32Array) || words.length>4096) throw failure('Native batch word capacity');
        owned = Array.from(words); const packets = parseWords(owned, { maximumWords: 4096, preserveUnknown: false }); if (!packets.length) throw failure('Empty native batch');
        let offset = 0; packetEnds = packets.map(packet => offset += packet.wordCount);
        const json = JSON.stringify(provenance); if (!json || json.length > 8192) throw failure('Native causal metadata capacity'); metadata = Object.freeze(JSON.parse(json)); bytes = 512 + owned.length * 8 + json.length * 2 + policies.length * 16 + dependencies.length * 64;
      } catch (error) { return { status: 'rejected', reason: error.message }; }
      const clock = client.clockStatus?.();
      if (clock?.epoch != null && clock.status !== 'synchronized') return { status: 'rejected', reason: 'native-clock-unavailable' };
      const clockEpoch = clock?.epoch ?? null;
      const advertised=client.capabilities?.maximumWordsPerBatch??4096;
      const maxWords=Number.isSafeInteger(advertised) && advertised>0 ? Math.min(4096,advertised) : 0;
      const refuse=reason=>{
        pressure.refusedJobs++; pressure.lastRefusal=reason;
        if (reason==='native-expression-thinned') pressure.thinnedExpression++;
        return {status:'rejected',reason};
      };
      if (owned.length>maxWords) return refuse('native-word-batch-limit');
      const key = JSON.stringify([client.session, grant, execution, clockEpoch, targetTimeMs, priority, metadata.worldId, metadata.generation, metadata.batchId]);
      let group = tails.get(key); if (group && (group.wordCount + owned.length > maxWords || group.jobs.length >= 1024 || group.dependencies.length + dependencies.length > 64 || dependencies.some(row => group.completions.has(row.completion)) || new Set([...group.leasePolicyIds, ...policies]).size > 64)) group = null;
      const capacity=priority===0?releaseLimits:expression?expressionLimits:performanceLimits;
      if (queuedWords+owned.length>capacity.words || jobs>=capacity.jobs || retainedBytes+bytes>capacity.bytes ||
          !group && groups.size>=capacity.batches) return refuse(priority!==0 && expression?'native-expression-thinned':'native-batch-capacity');
      if (!group) { group = { key, session: client.session, grant, execution, clockEpoch, targetTimeMs, priority, wordCount: 0, packetCount: 0, retainedBytes: 0, jobs: [], leasePolicyIds: new Set(), dependencies: [], completions: new Set(), submitted: false, started: false, settled: false }; groups.add(group); tails.set(key, group); }
      let resolve; const completion = new Promise(done => { resolve = done; });
      group.completions.add(completion); group.dependencies.push(...dependencies);
      group.jobs.push({ packetOffset: group.packetCount, offset: group.wordCount, words: owned, packetEnds, provenance: metadata, onReceipt, resolve }); group.packetCount += packetEnds.length; group.wordCount += owned.length; group.retainedBytes += bytes;
      for (const id of policies) group.leasePolicyIds.add(id);
      queuedWords += owned.length; jobs++; retainedBytes += bytes; pressure.acceptedJobs++; pressure.acceptedWords+=owned.length;
      if (!flushPending) { flushPending = true; queueMicrotask(flush); }
      return Object.freeze({ status: 'accepted', stage: 'browser-owned-batch', completion });
    },
    cancelExecution(grant, execution) {
      let removedJobs = 0, removedWords = 0;
      for (const group of [...groups]) if (!group.started && group.grant === grant && group.execution === execution) {
        removedJobs += group.jobs.length; removedWords += group.wordCount;
        settle(group, { kind: 'cancelled', session: client.session, grant, execution, acceptedWords: 0, acceptedPackets: 0, failedPacketUnconfirmed: false, reason: 'cancelled-before-native-submission' });
      }
      const prefix = [client.session, grant, execution, ''].join(':');
      for (const key of performanceChains.keys()) if (key.startsWith(prefix)) performanceChains.delete(key);
      return Object.freeze({ removedJobs, removedWords });
    },
    hasPendingGrant: grant => [...groups].some(group => group.grant === grant && !group.settled),
    state: () => {
      let oldestTargetMs=null;
      for (const group of groups) if (oldestTargetMs==null || group.targetTimeMs<oldestTargetMs) oldestTargetMs=group.targetTimeMs;
      return Object.freeze({ ...pressure, oldestTargetMs, closed, pendingBatches: groups.size, pendingWords: queuedWords, pendingJobs: jobs, retainedEstimateBytes: retainedBytes });
    },
    dispose() { if (closed) return; closed = true; performanceChains.clear(); for (const group of [...groups]) if (!group.started) settle(group, { kind: 'cancelled', acceptedWords: 0, acceptedPackets: 0, failedPacketUnconfirmed: false, reason: 'native-batch-owner-retired' }); }
  });
}
