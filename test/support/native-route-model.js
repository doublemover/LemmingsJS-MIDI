import assert from 'node:assert/strict';
import { createNativeMidiRoutes } from '../../js/midi/native/NativeMidiRoutes.js';

const actions = state => {
  const scope = !state.online ? ['connect'] : !state.granted ? ['publish', 'disconnect'] :
    ['disconnect', 'retire', 'close', 'bind', 'invalidate-device', 'invalidate-group', state.held ? 'release' : 'hold'];
  return state.pending.length ? [...scope, 'oldest', 'latest', 'oldest'] : scope;
};
const initial = () => ({ epoch: 1, online: true, granted: false, held: false, bound: false, pending: [] });
function advance(state, step) {
  if (step === 'connect') { state.epoch++; state.online = true; }
  if (step === 'publish') state.granted = true;
  if (step === 'hold' || step === 'release') state.held = step === 'hold';
  if (step === 'bind') state.bound = true;
  if (step === 'disconnect' || step === 'close' || step === 'retire') {
    state.online = step !== 'disconnect';
    state.granted = state.held = state.bound = false;
  }
  if (step.startsWith('invalidate-')) { state.bound = false; state.pending.push(step); }
  if (step === 'oldest') state.pending.shift();
  if (step === 'latest') state.pending.pop();
}
export function generateNativeRouteTrace(seed, { steps = 96 } = {}) {
  const state = initial(), trace = [];
  let value = seed || 1;
  for (let i = 0; i < steps; i++) {
    const choices = actions(state).filter(step => {
      if (step === 'bind') return !state.blocked;
      if (step === 'hold') return !state.blocked;
      if (step.startsWith('invalidate-')) return !state.blocked;
      return true;
    });
    value ^= value << 13; value ^= value >>> 17; value ^= value << 5;
    const kind = choices[(value >>> 0) % choices.length];
    next(state, kind); trace.push({ kind });
  }
  return trace;
}
function next(state, kind) {
  const settled = kind === 'oldest' ? 0 : kind === 'latest' ? state.pending.length - 1 : -1;
  if (settled >= 0 && state.blocked) {
    if (state.blocked.index === settled) state.blocked = null;
    else if (state.blocked.index > settled) state.blocked.index--;
  }
  if (kind.startsWith('invalidate-')) state.blocked = { index: state.pending.length, device: kind === 'invalidate-device' };
  advance(state, kind);
  if (!state.granted) state.blocked = null;
}
export async function replayNativeRouteTrace(trace, { checkBudget = () => {} } = {}) {
  if (!Array.isArray(trace) || !trace.length || trace.length > 256) return { valid: false };
  let emit, grant = 0, token, route, step = 0, retired = 0, reused = 0, expectedRetired = 0;
  const state = initial(), pending = [], observations = [];
  const client = { state: 'connected', session: 1, capabilities: {}, clockStatus: () => ({}), now: () => step,
    subscribe(fn) { emit = fn; return () => {}; },
    async connect() { this.session = state.epoch + 1; this.state = 'connected'; grant = 0; },
    async publish() { return { grant: ++grant, session: this.session, groupMask: 1, direction: 'output', permissions: 0 }; },
    async closeGrant() { return { nativeCloseConfirmed: true }; },
    disconnect() { this.session = 0; this.state = 'disconnected'; emit({ event: 'state', state: this.state }); } };
  const routes = createNativeMidiRoutes({ client });
  let gate;
  const retire = (id, event) => {
    if (event) { retired++; return; }
    return gate;
  };
  routes.registerPerformanceOwner({ isQuiescent: () => true, invalidateGrant: retire, invalidateGroups: () => gate });
  try {
    for (const { kind } of trace) {
      checkBudget();
      if (!actions(state).includes(kind) || state.blocked && (kind === 'hold' || kind === 'bind' || kind.startsWith('invalidate-'))) return { valid: false };
      if (kind === 'connect') await routes.connect();
      if (kind === 'publish') { await routes.publish({}); if (grant === 1 && state.epoch > 1) reused++; }
      if (kind === 'bind') route = routes.bind({ grant, group: 0, channel: 0, laneId: 'lead' });
      if (kind === 'hold') token = routes.holdForObservation(grant);
      if (kind === 'release') assert.ok(routes.releaseObservation(token), 'native-model:release');
      if (kind === 'disconnect' || kind === 'close' || kind === 'retire') {
        if (state.granted) expectedRetired++;
        if (kind === 'disconnect') routes.disconnect();
        if (kind === 'close') await routes.closeGrant(grant);
        if (kind === 'retire') emit({ event: 'grant-retired', session: state.epoch, grant, reason: 'hotplug', nativeCloseConfirmed: true });
      }
      if (kind.startsWith('invalidate-')) {
        let resolve;
        gate = new Promise(done => { resolve = done; });
        const completion = kind === 'invalidate-device' ? routes.invalidateDeviceState(grant, 'model') :
          routes.invalidateDeviceGroups(grant, 1, 'model');
        pending.push({ resolve, completion }); await Promise.resolve();
      }
      if (kind === 'oldest' || kind === 'latest') {
        const owner = kind === 'oldest' ? pending.shift() : pending.pop();
        owner.resolve(); await owner.completion;
      }
      next(state, kind);
      const actual = routes.state();
      assert.equal(actual.grants.length, Number(state.granted), 'native-model:grant-count');
      assert.equal(retired, expectedRetired, 'native-model:retirement');
      assert.equal(routes.allowsOrdinaryInput(), !state.held, 'native-model:hold');
      assert.equal(routes.allowsPerformance(grant), state.granted && !state.held && !state.blocked?.device, 'native-model:output');
      assert.equal(actual.routes.length, Number(state.granted && route?.logicalDestination === actual.grants[0]?.logicalDestination), 'native-model:stale-route');
      assert.equal(Boolean(routes.resolve(route?.outputId, 'lead')), state.bound, 'native-model:binding');
      assert.ok(actual.nativeRetirements.length <= 128, 'native-model:retirement-capacity');
      if (state.granted && state.blocked) assert.throws(() => routes.bind({ grant, group: 0, channel: 0, laneId: 'lead' }), /retirement/, 'native-model:late-completion');
      observations.push({ step, kind, epoch: state.epoch, active: actual.grants.length, pending: pending.length });
      step++;
    }
    return { valid: true, transitions: step, retired, reused, late: trace.filter(row => ['oldest', 'latest'].includes(row.kind)).length };
  } catch (error) {
    error.modelTrace = trace.slice(0, step + 1); error.modelObservations = observations; throw error;
  } finally {
    for (const operation of pending) operation.resolve();
    await Promise.all(pending.map(row => row.completion));
    await routes.dispose();
  }
}
