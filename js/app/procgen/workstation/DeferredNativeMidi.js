import { createProcgenRetirementScope } from '../ProcgenRetirement.js';

const disconnected = Object.freeze({ state: 'disconnected', revision: 0, routes: Object.freeze([]) });
const inactive = Object.freeze({ enabled: false, disposed: false, executions: 0, deferred: true,
  queue: Object.freeze({ pendingBatches: 0, pendingJobs: 0, pendingWords: 0 }) });
const retired = Object.freeze({ ...inactive, disposed: true });
const unavailable = Object.freeze({});

// Keep the dispatcher's sink identities stable without allocating a bridge,
// queues, capture buffers or protocol sessions until the native panel opens.
export function createDeferredNativeMidi(options) {
  const outputs = new Set(), retiring = new Set(), retirement = createProcgenRetirementScope();
  let current = null, createSink = null, disposed = false;
  function output(parameters) {
    if (disposed || outputs.size + retiring.size >= 8) throw new Error('Native MIDI owner unavailable or full.');
    const slot = { parameters, owner: null };
    const scope = createProcgenRetirementScope();
    slot.dispose = () => {
      if (scope.getReceipt()) return scope.getReceipt();
      outputs.delete(slot);
      const receipt = scope.retire([{ name: 'native-sink', run: () => slot.owner?.dispose() }]);
      if (receipt.outcome === 'complete') return receipt;
      retiring.add(receipt);
      receipt.completion.then(() => { if (receipt.outcome === 'complete') retiring.delete(receipt); });
      return receipt;
    };
    const enabled = () => !scope.getReceipt() && !disposed && !!slot.owner?.enabled();
    const sinks = ['local', 'prepared-body'].map((route, index) => {
      const accepted = () => slot.owner?.sinks[index];
      return Object.freeze({ id: 'physical-native-midi' + (parameters.mode === 'auxiliary' ? '-controls' : '') + ':' + route,
        route, enabled, executionLease: false, timeDomain: 'performance-microseconds',
        get backend() { return accepted()?.backend ?? unavailable; },
        acceptsIntent: intent => accepted()?.acceptsIntent(intent) ?? false,
        getAdmissionIdentity: intent => accepted()?.getAdmissionIdentity(intent) ?? {},
        latePolicy: request => accepted().latePolicy(request),
        toTargetFrame: score => accepted()?.toTargetFrame(score) ?? null });
    });
    if (current) slot.owner = createSink({ ...parameters, routes: current });
    outputs.add(slot);
    return Object.freeze({ sinks, enabled,
      lastOutcome: () => slot.owner?.lastOutcome() ?? null,
      observe: (score, context) => slot.owner?.observe(score, context),
      flushSourceControls: batch => slot.owner?.flushSourceControls(batch),
      synchronizeLaneMix: () => slot.owner?.synchronizeLaneMix(),
      diagnostics: () => slot.owner?.diagnostics() ?? (disposed || scope.getReceipt() ? retired : inactive),
      dispose: slot.dispose });
  }
  const activate = ({ createNativeMidiRoutes, createCausalNativeMidiSink }) => {
    if (disposed) throw new Error('Native MIDI owner retired.');
    if (current) return current;
    if (retiring.size) throw new Error('Finish retiring the previous MIDI owners before opening the panel.');
    const routes = createNativeMidiRoutes(options), staged = [];
    try {
      for (const slot of outputs) staged.push([slot, createCausalNativeMidiSink({ ...slot.parameters, routes })]);
    } catch (error) {
      const cleanup = createProcgenRetirementScope().retire(staged.map(([, owner], index) =>
        ({ name: 'staged-sink-' + index, run: () => owner.dispose() })));
      const failed = createProcgenRetirementScope().retire([
        { name: 'staged-sinks', run: () => cleanup },
        { name: 'staged-routes', run: async () => { await cleanup.completion; await routes.dispose(); } }
      ]);
      retiring.add(failed);
      failed.completion.then(() => { if (failed.outcome === 'complete') retiring.delete(failed); });
      throw error;
    }
    for (const [slot, owner] of staged) slot.owner = owner;
    createSink = createCausalNativeMidiSink;
    current = routes;
    return routes;
  };
  return Object.freeze({ output, activate,
    state: () => current?.state() ?? disconnected,
    resolve: (outputId, laneId) => current?.resolve(outputId, laneId) ?? null,
    allowsOrdinaryInput: () => !disposed && (!current || current.allowsOrdinaryInput()),
    dispose() {
      if (retirement.getReceipt()) return retirement.getReceipt();
      disposed = true;
      for (const slot of outputs) slot.dispose();
      const receipts = [...retiring];
      return retirement.retire([
        ...receipts.map((receipt, index) => ({ name: 'output-' + index, run: () => receipt })),
        { name: 'native-routes', run: async () => {
          await Promise.all(receipts.map(receipt => receipt.completion));
          await current?.dispose();
        } }
      ]);
    } });
}
