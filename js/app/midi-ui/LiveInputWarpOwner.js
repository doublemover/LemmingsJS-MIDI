import { getActiveExecutionIdentity, compareActiveExecutionIdentity } from '../../runtime/ActiveExecutionIdentity.js';
import { encodeBackgroundSnapshotPages, backgroundSnapshotTransfers } from '../resources/BackgroundSnapshotPages.js';
import { createOwnedResourceReservation } from '../resources/OwnedResourceReservation.js';
import { createProcgenRetirementScope } from '../procgen/ProcgenRetirement.js';
import { acceptsWarpPitch } from '../../midi/content/BufferedWarpPlan.js';
import { prepareWarpPcmModule } from './BufferedWarpPcmModule.js';

let serialOwner = 0, active = 0;
const protocol = 'lemmings-live-warp-worker/v1', fail = message => Object.assign(new Error(message), { code: 'live-input-warp-owner-unavailable' });
export async function prepareLiveInputWarpOwner({ context, destination, sourceNode, material, resourceBudget, contextEpoch, pitchRatio = 1, rateRatio = 1, pipelineFrames = 1024,
  signal, isCurrent = () => true, onState = () => {}, Worker = globalThis.Worker, AudioWorkletNode = globalThis.AudioWorkletNode, MessageChannel = globalThis.MessageChannel } = {}) {
  const execution = getActiveExecutionIdentity('browser-background-jobs');
  if (execution.activeExecution !== 'bound' || context?.state !== 'running' || ![44100, 48000, 96000].includes(context.sampleRate) || !context.audioWorklet || !destination || sourceNode?.context !== context || typeof sourceNode.connect !== 'function' || typeof sourceNode.disconnect !== 'function' || !resourceBudget || !Number.isSafeInteger(contextEpoch) || contextEpoch < 0 || !acceptsWarpPitch(pitchRatio) || rateRatio !== 1 || !Number.isSafeInteger(pipelineFrames) || pipelineFrames < 256 || pipelineFrames > 1536 || pipelineFrames % 128 || typeof Worker !== 'function' || typeof AudioWorkletNode !== 'function' || typeof MessageChannel !== 'function' || active >= 1) throw fail('Live input needs its current explicitly owned source/context, rate one, bounded positive pipeline and exact application build.');
  signal?.throwIfAborted(); if (!isCurrent()) throw fail('The live input owner changed.');
  const identity = { ownerId: 'live-warp-' + (++serialOwner), ownerEpoch: contextEpoch + 1 }, scope = createProcgenRetirementScope({ deadlineMs: 15000 }), reservation = createOwnedResourceReservation({ budget: resourceBudget, owner: identity.ownerId, generation: contextEpoch, kind: 'causal-live-pitch-worker-and-fixed-input-output-pools', category: 'candidate', bytes: 256 * 1048576 }), controller = new AbortController(), workerRequests = new Map(), nodeRequests = new Map(); active++;
  let worker = null, node = null, connected = false, producer = null, moduleWork = null, readyMetadata = null, fault = null, disposed = false, starting = false, bound = false, terminalOutputFrame = null, inputAck = null, requestId = 0, fence = null, polling = false, completed = false,
    resolveReady, rejectReady, resolveWorkerRetired, resolveNodeRetired, resolveCompletion, rejectCompletion;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; }); ready.catch(() => {});
  const workerRetired = new Promise(resolve => { resolveWorkerRetired = resolve; }), nodeRetired = new Promise(resolve => { resolveNodeRetired = resolve; }), completion = new Promise((resolve, reject) => { resolveCompletion = resolve; rejectCompletion = reject; }); completion.catch(() => {});
  const state = () => Object.freeze({ ownerId: identity.ownerId, contextEpoch, disposed, starting, bound, completed, prepared: !!readyMetadata, fault: fault?.message || null, pendingRequests: workerRequests.size + nodeRequests.size,
    sourceMode: 'causal-live-input', rateRatio: 1, configuration: readyMetadata?.configuration || null, pipelineFrames, reportedAlgorithmLatencyFrames: readyMetadata?.reportedAlgorithmLatencyFrames ?? null, declaredSignalLatencyFrames: readyMetadata?.declaredSignalLatencyFrames ?? null,
    latencyEvidence: 'positive-transport-and-reported-algorithm-delay;not-device-or-impulse-measurement', restoration: 'semanticResume', qualification: 'experimental-live-input;final-PCM-stereo-and-device-evidence-pending' });
  const report = () => { try { onState(state()); } catch {} }, envelope = (type, fields = {}) => ({ protocol, ...identity, type, ...fields });
  const check = () => { controller.signal.throwIfAborted(); if (disposed || fault || !isCurrent() || context.state !== 'running') throw fault || fail('The live source/context or route changed.'); };
  const wait = (work, ms, message) => new Promise((resolve, reject) => { const timeout = setTimeout(() => reject(fail(message)), ms); Promise.resolve(work).then(resolve, reject).finally(() => clearTimeout(timeout)); });
  const failed = error => { fault ||= error instanceof Error ? error : fail(String(error)); controller.abort(fault); rejectReady(fault); rejectCompletion(fault); inputAck?.reject(fault); inputAck = null;
    for (const requests of [workerRequests, nodeRequests]) { for (const row of requests.values()) { clearTimeout(row.timeout); row.reject(fault); } requests.clear(); } report(); if (!disposed) dispose(); };
  const send = (type, fields = {}, transfers = []) => worker.postMessage(envelope(type, fields), transfers);
  const request = (target, type, fields = {}) => { check(); const requests = target === 'worker' ? workerRequests : nodeRequests; if (requests.size >= 16) throw fail('The bounded live control queue is occupied.'); const id = ++requestId;
    return new Promise((resolve, reject) => { const timeout = setTimeout(() => { requests.delete(id); const error = fail('The owned live processing command expired.'); reject(error); failed(error); }, 5000); requests.set(id, { resolve, reject, timeout });
      try { if (target === 'worker') send(type, { ...fields, requestId: id }); else node.port.postMessage({ type, ...identity, ...fields, requestId: id }); } catch (error) { clearTimeout(timeout); requests.delete(id); reject(error); failed(error); } }); };
  const transmit = (type, sequence, fields = {}, transfers = []) => wait(new Promise((resolve, reject) => { check(); if (inputAck) throw fail('The prior preparation page remains leased.'); inputAck = { sequence, resolve, reject }; send(type, { sequence, ...fields }, transfers); }), 30000, 'The live preparation page expired.');
  const receive = event => {
    const message = event.data; if (message?.protocol !== protocol || message.ownerId !== identity.ownerId || message.ownerEpoch !== identity.ownerEpoch) return;
    if (message.type === 'retired') { resolveWorkerRetired(message); return; } if (disposed) return;
    try {
      if (message.type === 'input-ack') { if (!inputAck || inputAck.sequence !== message.sequence) throw fail('The live preparation acknowledgment is stale.'); const row = inputAck; inputAck = null; row.resolve(); }
      else if (message.type === 'material-ready') { if (!compareActiveExecutionIdentity(message.executionIdentity, 'browser-background-jobs').matched || message.diagnostics?.configuration?.sampleRate !== context.sampleRate || message.diagnostics.rateRatio !== 1 || message.diagnostics.pipelineFrames !== pipelineFrames) throw fail('The actual live core differs from its declared build, rate or pipeline.'); readyMetadata = message.diagnostics; resolveReady(message); report(); }
      else if (message.type === 'response') { const row = workerRequests.get(message.requestId); if (!row) throw fail('The live response has no current request owner.'); clearTimeout(row.timeout); workerRequests.delete(message.requestId); row.resolve(message.value); }
      else if (message.type === 'control-applied') { try { onState(Object.freeze({ ...state(), latestControl: message })); } catch {} }
      else if (message.type === 'ended') { terminalOutputFrame = message.outputEndFrame; if (!Number.isSafeInteger(terminalOutputFrame) || terminalOutputFrame < 0) throw fail('The live input producer omitted its finite output boundary.'); report(); }
      else if (message.type === 'failed') throw fail(message.message);
    } catch (error) { failed(error); }
  };
  const aborted = () => failed(signal.reason || fail('Live input processing was canceled.'));
  const dispose = () => {
    if (scope.getReceipt()) return scope.getReceipt(); disposed = true; bound = false; controller.abort(); rejectReady(fail('The live preparation retired.')); clearInterval(fence); inputAck?.reject(fail('Live preparation retired.')); inputAck = null;
    for (const requests of [workerRequests, nodeRequests]) { for (const row of requests.values()) { clearTimeout(row.timeout); row.reject(fail('Live processing retired.')); } requests.clear(); }
    const stopNode = (async () => {
      let failure;
      if (connected) {
        try { sourceNode.disconnect(node); } catch (error) { if (error.name !== 'InvalidAccessError') failure = error; }
        connected = false;
      }
      if (!node) return;
      try {
        node.port.postMessage({ type: 'retire' });
        const receipt = await wait(nodeRetired, 5000, 'The live input/output processor did not confirm retirement.');
        if (receipt.outcome !== 'complete' || receipt.queuedPcmRetained !== false) throw fail('The live PCM processor still owns audio.');
        if (failure) throw failure;
      } finally { node.disconnect(); }
    })();
    const stopWorker = (async () => {
      await Promise.allSettled([moduleWork, producer].filter(Boolean));
      if (!worker) return;
      try {
        send('dispose');
        const receipt = await wait(workerRetired, 5000, 'The live processing worker did not confirm retirement.');
        if (receipt.outcome !== 'complete') throw fail('The live processing worker retained its source.');
      } finally { worker.terminate(); }
    })();
    return scope.retire([
      { name: 'live-input-output-processor', run: () => stopNode },
      { name: 'live-processing-worker', run: () => stopWorker },
      { name: 'live-processing-storage', run: async () => {
        const outcomes = await Promise.allSettled([stopNode, stopWorker]);
        signal?.removeEventListener('abort', aborted); worker?.removeEventListener('message', receive); node?.port.close();
        if (outcomes.some(row => row.status === 'rejected')) {
          const error = fail('The live source retains an unconfirmed retirement.');
          rejectCompletion(error); throw error;
        }
        sourceNode = material = worker = node = readyMetadata = null; reservation.release(); active--;
        if (!completed && !fault) resolveCompletion(Object.freeze({ outcome: 'canceled', sourceMode: 'causal-live-input' }));
      } }
    ]);
  };
  try {
    signal?.addEventListener('abort', aborted, { once: true }); const module = prepareWarpPcmModule(context);
    moduleWork = module; await module; check(); node = new AudioWorkletNode(context, 'lemmings-buffered-warp-pcm', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', processorOptions: { liveInput: true } });
    node.onprocessorerror = () => failed(fail('The live input/output processor failed.')); node.port.onmessage = event => { const message = event.data; if (message?.type === 'retired') resolveNodeRetired(message); else if (message?.type === 'live-response') { const row = nodeRequests.get(message.requestId); if (row) { nodeRequests.delete(message.requestId); clearTimeout(row.timeout); row.resolve(message); } } else if (message?.type === 'failed') failed(fail(message.reason)); };
    sourceNode.connect(node); connected = true; node.connect(destination); const channel = new MessageChannel(); node.port.postMessage({ type: 'attach-source', ...identity, port: channel.port1 }, [channel.port1]);
    worker = new Worker(new URL('../resources/LiveInputWarpWorker.js', import.meta.url), { type: 'module', name: identity.ownerId }); worker.addEventListener('message', receive); worker.onerror = event => { event.preventDefault?.(); failed(fail('The actual-input pitch processing worker crashed.')); }; worker.onmessageerror = () => failed(fail('The live source response could not be decoded.'));
    producer = (async () => { await transmit('prepare-start', 0, { requiredIdentity: execution, port: channel.port2 }, [channel.port2]); const payload = { sampleRate: context.sampleRate, rateRatio: 1, pitchRatio, pipelineFrames, ...(material?.image ? { image: material.image.fork ? material.image.fork({ estimatedPeakBytes: 128 * 1048576 }) : material.image } : { wasmBytes: material?.wasmBytes }) }, ownedTransferBuffers = new Set();
      if (payload.image) { ownedTransferBuffers.add(payload.image.heapBytes.buffer); ownedTransferBuffers.add(payload.image.moduleBytes.buffer); } let sequence = 0;
      for await (const packet of encodeBackgroundSnapshotPages(payload, { maxBytes: 64 * 1048576, maxNodes: 1000000, estimatedPeakBytes: 256 * 1048576, signal: controller.signal, allowOwnedWasmModule: true, ownedTransferBuffers, isCurrent: () => !disposed && !fault && isCurrent() })) { sequence = packet.sequence; await transmit('prepare-page', sequence, { packet }, backgroundSnapshotTransfers(packet)); }
      check(); material = null; send('prepare-end', { sequence }); })(); await producer; await wait(ready, 180000, 'The actual-input pitch processor did not finish preparation.'); check();
    fence = setInterval(() => { try { check(); } catch (error) { failed(error); return; } if (terminalOutputFrame !== null && !completed && !polling) { polling = true; request('node', 'input-inspect').then(value => { if (value.failure) throw fail(value.failure); if (value.renderedThroughOutputFrame >= terminalOutputFrame) { completed = true; bound = false; resolveCompletion(Object.freeze({ outcome: 'complete', terminalOutputFrame, processorRenderedThroughOutputFrame: value.renderedThroughOutputFrame, capturedThroughInputFrame: value.capturedThroughFrame, sourceMode: 'causal-live-input', acousticReceipt: false })); report(); } }).catch(failed).finally(() => { polling = false; }); } }, 50);
    return Object.freeze({ state, completion, configuration: readyMetadata.configuration,
      async start({ inputFrame, endInputFrame }) {
        check();
        if (starting || bound || completed || !Number.isSafeInteger(inputFrame) || inputFrame % 128 ||
            inputFrame < Math.ceil(context.currentTime * context.sampleRate) + 256 ||
            !Number.isSafeInteger(endInputFrame) || endInputFrame <= inputFrame || endInputFrame > inputFrame + context.sampleRate * 30)
          throw fail('Start one future aligned input interval of at most thirty seconds.');
        // Claim the interval before yielding. Once the producer starts there
        // is no safe rollback to ready if the consumer misses admission.
        starting = true;
        try {
          const begun = await request('worker', 'start', { inputFrame, endInputFrame });
          check();
          if (begun.status !== 'accepted' || begun.firstInputFrame !== inputFrame || begun.endInputFrame !== endInputFrame)
            throw fail('The producer did not accept the requested input interval.');
          const capture = await request('node', 'input-start', { inputFrame, endInputFrame });
          check();
          if (capture.status !== 'accepted' || capture.firstInputFrame !== inputFrame || capture.endInputFrame !== endInputFrame)
            throw fail(capture.reason || 'The processor did not accept the requested input interval.');
          bound = true; starting = false; report();
          return Object.freeze({ ...begun, capture, physicalOnsetRetimed: false, firstTransportOutputFrame: inputFrame + pipelineFrames,
            declaredSignalLatencyFrames: readyMetadata.declaredSignalLatencyFrames });
        } catch (error) {
          starting = false;
          if (!disposed && !fault) failed(error);
          throw error;
        }
      },
      async schedulePitch({ inputFrame, pitchRatio: value, sequence }) {
        check();
        if (!bound || completed || terminalOutputFrame !== null) return { status: 'rejected', reason: 'live-input-not-running' };
        return request('worker', 'pitch', { inputFrame, pitchRatio: value, sequence });
      },
      async inspect() { const [processing, input] = await Promise.all([request('worker', 'inspect'), request('node', 'input-inspect')]); return Object.freeze({ processing, input, acousticReceipt: false }); }, dispose });
  } catch (error) { const receipt = dispose(); await receipt.completion; if (receipt.outcome !== 'complete') error.retirement = receipt; throw error; }
}
