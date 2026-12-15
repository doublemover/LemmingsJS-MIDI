export function createDeviceMutationOwner({ routes, ci, now = () => performance.now() } = {}) {
  let active = null, latest = null, serial = 0, disposed = false;
  const listeners = new Set();
  const emit = () => { for (const listener of listeners) { try { listener(); } catch {} } };
  const finish = (transaction, result) => {
    if (active !== transaction) return;
    const errors = [];
    for (const hold of transaction.holds) {
      try { if (routes.releaseObservation(hold) === false) errors.push('Observation no longer owned'); }
      catch (error) { errors.push(error.message); }
    }
    active = null;
    if (errors.length) result = { ...result, status: 'incomplete', receiverState: 'unknown', reason: errors.join(', ') };
    latest = Object.freeze({ operationId: transaction.operationId, endpoint: transaction.scope.outputGrant, connectionEpoch: transaction.scope.connectionEpoch,
      routeRevision: transaction.routeRevision, requested: transaction.requested, applyBoundary: 'owned-output-quiescent-before-control-send',
      startedHostMs: transaction.started, completedHostMs: now(), ...result });
    transaction.resolve(latest); emit();
  };
  return Object.freeze({
    async run({ requested, confirmed = false, send, isCurrent = () => true, allOutputs = false }) {
      if (disposed || active || confirmed !== true || typeof send !== 'function') return Object.freeze({ status: 'rejected', reason: 'Explicit confirmation and an idle device mutation owner are required' });
      const scope = ci.state(), affectedGrants = allOutputs ? routes.state().grants.filter(row => row.direction === 'output').map(row => row.grant) : [scope.outputGrant], holds = [];
      try { for (const grant of affectedGrants) holds.push(routes.holdForObservation(grant)); if (!affectedGrants.includes(scope.outputGrant)) throw new Error('The selected device output is no longer owned'); }
      catch (error) { for (const hold of holds) routes.releaseObservation(hold); return Object.freeze({ status: 'rejected', reason: error.message }); }
      let resolve; const completion = new Promise(done => { resolve = done; });
      const transaction = { completion, holds, resolve, scope, operationId: 'device-mutation-' + ++serial, requested: Object.freeze({ ...requested }), started: now(), routeRevision: routes.state().revision };
      active = transaction; emit();
      const current = () => {
        if (disposed || transaction.cancelled || active !== transaction || ci.state().epoch !== scope.epoch ||
            routes.client.session !== scope.connectionEpoch || !isCurrent()) return false;
        const outputs = routes.state().grants.filter(row => row.direction === 'output');
        return (!allOutputs || outputs.length === affectedGrants.length) && affectedGrants.every(grant => outputs.some(row => row.grant === grant));
      };
      const invalidate = async phase => {
        const results = await Promise.allSettled(affectedGrants.map(async grant =>
          routes.invalidateDeviceState(grant, phase + '-device-mutation:' + (requested.kind || 'profile'))));
        const failure = results.find(row => row.status === 'rejected');
        if (failure) throw failure.reason;
      };
      let result;
      try {
        await invalidate('explicit');
        if (!current()) { finish(transaction, { status: 'cancelled', receiverState: 'unknown', reason: 'Device mutation scope changed' }); return completion; }
        result = await send(current);
        await invalidate(transaction.cancelled ? 'cancelled' : 'settled');
        if (active === transaction) finish(transaction, current() ? result : { ...result, status: 'cancelled', receiverState: 'unknown', reason: 'Device mutation scope changed after submission' });
      } catch (error) { finish(transaction, { ...(result ?? (error.submission && { submission: error.submission })), status: 'incomplete', receiverState: 'unknown', reason: error.message }); }
      return completion;
    },
    state: () => Object.freeze({ busy: !!active, latest, requested: active?.requested || null }),
    subscribe(listener) { if (disposed || typeof listener !== 'function' || listeners.size >= 8) throw new Error('Device mutation observer capacity'); listeners.add(listener); return () => listeners.delete(listener); },
    cancel() { if (active) { active.cancelled = true; emit(); } },
    dispose() { if (disposed) return active?.completion || Promise.resolve(); disposed = true; if (active) active.cancelled = true; listeners.clear(); return active?.completion || Promise.resolve(); }
  });
}
