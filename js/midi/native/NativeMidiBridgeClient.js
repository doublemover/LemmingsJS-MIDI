import { createNativeClockMapping } from './NativeClockMapping.js';
import { NATIVE_MIDI_BRIDGE_PROTOCOL, NATIVE_MIDI_MAX_WORDS, encodeNativeMidiBatch } from './NativeMidiBridgeProtocol.js';

const bridgeUrl = value => {
  const address = new URL(value);
  if (!['ws:', 'wss:'].includes(address.protocol) || address.hostname !== '127.0.0.1' || address.pathname !== '/midi' || address.search || address.hash || address.username || address.password) throw new Error('Native MIDI requires an explicit loopback bridge URL');
  if (globalThis.location?.protocol === 'https:' && address.protocol !== 'wss:') throw new Error('HTTPS applications require a trusted WSS native bridge');
  return address.href;
};

const beforeSubmission = reason => Object.assign(new Error(reason), { notSubmitted: true });
export class NativeMidiBridgeClient {
  #traffic = new Map();
  #inventoryRevision = 0;
  // A restarted companion can assign session 1 again. Keep wire IDs on
  // the socket and allocate strictly increasing epochs for application owners.
  #wireSession = 0;
  #lastEpoch = 0;
  #socket = null; #requests = new Map(); #listeners = new Set(); #sequence = 0; #session = 0; #timer = null;
  #clock; #grants = new Map(); #state = 'disconnected'; #capabilities = null; #connect = null; #lastClock = 0; #clockRequest = 0; #clockPending = 0;
  constructor({ url = (globalThis.location?.protocol === 'https:' ? 'wss:' : 'ws:') + '//127.0.0.1:8765/midi', WebSocketImpl = globalThis.WebSocket, now = () => performance.now() } = {}) {
    this.url = bridgeUrl(url); this.WebSocketImpl = WebSocketImpl; this.now = now;
    this.#clock = createNativeClockMapping({ now, onRetire: row => { if (this.#session) this.#emit({ event: 'clock-epoch-retired', session: this.#session, ...row }); } });
  }
  setUrl(url) { if (this.#socket) throw new Error('Disconnect before changing the bridge address'); this.url = bridgeUrl(url); }
  get state() { return this.#state; }
  get session() { return this.#session; }
  get capabilities() { return this.#capabilities; }
  hasGrant(grant) { return this.#grants.has(grant); }
  transportPressure(grant) {
    if (!this.#grants.has(grant) || this.#grants.get(grant).direction !== 'output') return null;
    const totals = this.#traffic.get(grant);
    let pendingBatches=0,pendingWords=0,oldestTargetMs=null;
    for (const {batch} of this.#requests.values()) if (batch?.grant === grant) {
      pendingBatches++; pendingWords+=batch.words;
      if (oldestTargetMs == null || batch.targetTimeMs < oldestTargetMs) oldestTargetMs=batch.targetTimeMs;
    }
    return Object.freeze({grant,session:this.#session,protocol:'ump',pendingBatches,pendingWords,oldestTargetMs,
      acceptedBatches:totals?.acceptedBatches??0,acceptedWords:totals?.acceptedWords??0,refusedBatches:totals?.refusedBatches??0,
      lastRefusal:totals?.lastRefusal??null,maximumWordsPerBatch:Math.min(NATIVE_MIDI_MAX_WORDS,this.#capabilities.maximumWordsPerBatch??NATIVE_MIDI_MAX_WORDS),
      maximumPendingBatches:Math.min(32,this.#capabilities.maximumPendingBatches??128),evidence:'browser-bridge-admission'});
  }
  subscribe(listener) { this.#listeners.add(listener); return () => this.#listeners.delete(listener); }
  #emit(row) { for (const listener of this.#listeners) { try { listener(Object.freeze(row)); } catch { /* Observers cannot alter transport ownership. */ } } }
  #setState(state, reason = null) { this.#state = state; this.#emit({ event: 'state', state, reason }); }
  async connect({ pairingCode } = {}) {
    if (this.#socket || typeof pairingCode !== 'string' || !pairingCode || pairingCode.length > 128) throw new Error('A fresh local pairing code is required');
    if (typeof this.WebSocketImpl !== 'function') throw new Error('WebSocket is unavailable');
    this.#setState('pairing'); this.#sequence = 0;
    let socket;
    try { socket = this.#socket = new this.WebSocketImpl(this.url); socket.binaryType = 'arraybuffer'; }
    catch (error) { this.#socket = null; this.#setState('disconnected', error.message); throw error; }
    const connected = new Promise((resolve, reject) => { this.#connect = { resolve, reject }; });
    socket.addEventListener('error', () => { if (this.#socket === socket) this.#retire('not-installed-or-unreachable', socket); });
    socket.addEventListener('close', () => { if (this.#socket === socket) this.#retire('disconnected', socket); });
    socket.addEventListener('message', event => {
      if (this.#socket !== socket) return;
      try {
        if (typeof event.data !== 'string' || event.data.length > 65536) throw new Error('Invalid native MIDI reply');
        const row = JSON.parse(event.data); if (row.protocol !== NATIVE_MIDI_BRIDGE_PROTOCOL) throw new Error('Native MIDI version mismatch');
        if (row.event === 'hello') {
          if (row.version !== 1 || this.#state !== 'pairing') throw new Error('Native MIDI handshake mismatch');
          this.#request('authorize', { pairingCode }, { pairing: true }).catch(error => this.#retire(error.message, socket)); pairingCode = null; return;
        }
        if (row.event === 'authorized') {
          if (this.#state !== 'pairing' || this.#requests.get(row.requestId)?.action !== 'authorize' || this.#session || !Number.isInteger(row.session) || row.session <= 0 || row.session > 0xffffffff || this.#lastEpoch >= Number.MAX_SAFE_INTEGER || row.capabilities?.protocol !== NATIVE_MIDI_BRIDGE_PROTOCOL) throw new Error('Invalid native session');
          this.#wireSession = row.session;
          this.#session = this.#lastEpoch = Math.max(this.#lastEpoch + 1, row.session);
          row.wireSession = row.session; row.session = this.#session;
          this.#capabilities = Object.freeze(row.capabilities); this.#setState(row.capabilities.backendReady ? 'connected' : 'native-backend-unavailable');
          if (this.#socket !== socket) return;
          const pending = this.#requests.get(row.requestId); if (pending) { clearTimeout(pending.timeout); this.#requests.delete(row.requestId); pending.resolve(row); }
          this.#timer = setInterval(() => {
            if (this.#socket !== socket) return;
            this.#request('heartbeat', {}, { priority: true }).catch(error => this.#retire(error.message, socket));
            if (!this.#clockPending && this.now() - this.#lastClock >= 2000) this.synchronizeClock().catch(error => { if (this.#socket === socket) this.#emit({ event: 'clock-unavailable', reason: error.message }); });
          }, 1000);
          this.#connect?.resolve(row); this.#connect = null; return;
        }
        if (row.session != null) {
          if (row.session !== this.#wireSession) throw new Error('Stale native MIDI session');
          row.wireSession = row.session; row.session = this.#session;
        }
        if (row.event === 'ports-changed' || row.event === 'backend-state' || row.event === 'receipt' && row.kind === 'backend') this.#inventoryRevision++;
        if (row.event === 'receipt') {
          const pending = this.#requests.get(row.requestId); if (!pending) return;
          if (row.kind === 'queued') { try { pending.onReceipt?.(Object.freeze(row)); } catch { /* Admission observers cannot retire a grant. */ } this.#emit(row); return; }
          this.#requests.delete(row.requestId); clearTimeout(pending.timeout);
          if (row.kind === 'opened') this.#grants.set(row.grant, Object.freeze({ ...row, connectionEpoch: this.#session }));
          if (row.kind === 'closed') { this.#grants.delete(row.grant); this.#traffic.delete(row.grant); }
          if (row.kind === 'revalidated-groups' && this.#grants.has(row.grant)) this.#grants.set(row.grant, Object.freeze({ ...this.#grants.get(row.grant), groupMask: row.groupMask, endpointMetadata: row.endpointMetadata }));
          if (row.kind === 'backend') { this.#capabilities = Object.freeze({ ...this.#capabilities, backendReady: row.ready, selectedApi: row.api }); this.#setState(row.ready ? 'connected' : 'native-backend-unavailable'); }
          try { pending.onReceipt?.(Object.freeze(row)); } catch { /* Terminal receipts must settle the removed request. */ }
          if (row.kind === 'error') pending.reject(Object.assign(new Error(row.reason), { receipt: row })); else pending.resolve(Object.freeze(row));
        } else if (row.event === 'backend-state') {
          if (!this.#capabilities?.compiledApis?.some(api => api.id === row.api) || typeof row.ready !== 'boolean')
            throw new Error('Unknown native backend transition');
          this.#capabilities = Object.freeze({ ...this.#capabilities, selectedApi: row.api, backendReady: row.ready });
          this.#setState(row.ready ? 'connected' : 'native-backend-unavailable');
          if (this.#socket !== socket) return;
        } else if (row.event === 'grant-retired') { this.#grants.delete(row.grant); this.#traffic.delete(row.grant); }
        else if (row.event === 'grant-groups-retired' && this.#grants.has(row.grant)) this.#grants.set(row.grant, Object.freeze({ ...this.#grants.get(row.grant), groupMask: row.groupMask, endpointMetadata: row.endpointMetadata }));
        else if (row.event === 'unavailable' || row.event === 'session-retired' || row.event === 'fatal') { this.#emit(row); this.#retire(row.reason || row.state || row.event, socket); return; }
        this.#emit(row);
      } catch (error) { this.#retire(error.message, socket); }
    });
    const timeout = setTimeout(() => this.#retire('pairing-timeout', socket), 15000);
    try { await connected; if (this.#socket !== socket) throw new Error('Native connection retired'); await this.synchronizeClock(); if (this.#socket !== socket) throw new Error('Native connection retired'); return this; } finally { clearTimeout(timeout); }
  }
  #request(action, fields = {}, { pairing = false, priority = false, binary = null, onReceipt } = {}) {
    if (!this.#socket || this.#socket.readyState !== 1 || !pairing && !this.#session || this.#sequence >= 0xffffffff || this.#requests.size >= (priority ? 64 : 56) || this.#socket.bufferedAmount > (priority ? 1048576 : 983040)) return Promise.reject(beforeSubmission('Native bridge unavailable or at capacity'));
    const socket = this.#socket, requestId = ++this.#sequence;
    const session=this.#session, owner=binary && this.#grants.get(binary.grant);
    let payload;
    try { payload = binary ? encodeNativeMidiBatch({ ...binary, session: this.#wireSession, requestId }) : JSON.stringify({ protocol: NATIVE_MIDI_BRIDGE_PROTOCOL, session: this.#wireSession, requestId, action, ...fields }); }
    catch (error) { error.notSubmitted = true; return Promise.reject(error); }
    let batch;
    if (binary) {
      if (!owner || this.#grants.get(binary.grant)!==owner || socket!==this.#socket || session!==this.#session || requestId!==this.#sequence)
        return Promise.reject(beforeSubmission('Native output changed while encoding'));
      const { grant,priority:rank,targetTimeMs }=binary;
      const words=new DataView(payload).getUint32(32,true);
      const totals=this.#traffic.get(grant) || {acceptedBatches:0,acceptedWords:0,refusedBatches:0,lastRefusal:null};
      this.#traffic.set(grant,totals);
      let allWords=0,batches=0,endpoint=0,control=0;
      for (const request of this.#requests.values()) if (request.batch) {
        allWords+=request.batch.words; batches++;
        if (request.batch.grant===grant) { endpoint++; if (request.batch.rank===2) control++; }
      }
      const maxWords=this.#capabilities.maximumWordsPerBatch??NATIVE_MIDI_MAX_WORDS;
      const maxBatches=this.#capabilities.maximumPendingBatches??128;
      const normalLimit=maxBatches-Math.min(8,Math.floor(maxBatches/4));
      const reason=!Number.isSafeInteger(maxWords) || !Number.isSafeInteger(maxBatches) || maxWords<1 || maxBatches<1 ? 'invalid-native-capacity'
        : words>maxWords ? 'native-word-batch-limit'
          : allWords+words>(rank===0?65536:61440) || batches>=(rank===0?Math.min(maxBatches,64):Math.min(normalLimit,56)) ? 'native-session-queue-capacity'
            : endpoint>=(rank===0?32:28) || rank===2 && control>=8 ? 'native-endpoint-queue-capacity' : null;
      if (reason) {
        totals.refusedBatches++; totals.lastRefusal=reason;
        return Promise.reject(beforeSubmission(reason));
      }
      batch={ grant,words,rank,targetTimeMs };
      totals.acceptedBatches++; totals.acceptedWords+=words;
    }
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => this.#retire('native-receipt-timeout', socket), 10000);
      this.#requests.set(requestId, { resolve, reject, timeout, onReceipt, action, batch });
      try { socket.send(payload); } catch (error) { clearTimeout(timeout); this.#requests.delete(requestId); reject(error); this.#retire('native-send-failed', socket); }
    });
  }
  async synchronizeClock() {
    const request = ++this.#clockRequest, socket = this.#socket, session = this.#session, before = this.now();
    this.#clockPending = request;
    let row;
    try { row = await this.#request('clock'); }
    finally { if (this.#clockPending === request) this.#clockPending = 0; }
    const after = this.now();
    if (socket !== this.#socket || session !== this.#session) throw new Error('Clock session retired');
    if (request !== this.#clockRequest) throw new Error('Clock request superseded');
    if (row.kind !== 'clock' || row.domain !== 'companion-steady-microseconds' || !Number.isSafeInteger(row.nativeMonoUs) || row.nativeMonoUs < 0 || after < before) { this.#clock.invalidate('invalid-native-clock-observation'); throw new Error('Native monotonic clock unavailable'); }
    const mapping = this.#clock.observe({ beforeMs: before, afterMs: after, nativeMonoUs: row.nativeMonoUs });
    this.#lastClock = after; this.#emit({ event: 'clock-updated', mapping }); return mapping;
  }
  clockStatus() { return this.#clock.status(); }
  setTimingPolicy(policy) { const state = this.#clock.setPolicy(policy); this.#clockRequest++; return state; }
  async enumerate() {
    const revision = this.#inventoryRevision, socket = this.#socket;
    if (!this.#capabilities?.backendReady) throw new Error('Select an available native UMP backend');
    const endpoints = [], tokens = new Set(), session = this.#session, api = this.#capabilities?.selectedApi;
    let cursor = 0, inventoryEpoch = null;
    do {
      const row = await this.#request('enumerate', { cursor, limit: 16 });
      if (revision !== this.#inventoryRevision || socket !== this.#socket || session !== this.#session || api !== this.#capabilities?.selectedApi || row.kind !== 'endpoints' ||
          !Number.isSafeInteger(row.inventoryEpoch) || row.inventoryEpoch < 1 || inventoryEpoch != null && inventoryEpoch !== row.inventoryEpoch) throw new Error('Native inventory changed during enumeration');
      inventoryEpoch = row.inventoryEpoch; if (!Array.isArray(row.endpoints) || endpoints.length + row.endpoints.length > 1024) throw new Error('Native endpoint inventory capacity');
      if (row.endpoints.length > 16 || row.nextCursor !== null && (!row.endpoints.length ||
          row.nextCursor !== cursor + row.endpoints.length || row.nextCursor >= 1024))
        throw new Error('Invalid native inventory continuation');
      for (const endpoint of row.endpoints) {
        if (!Number.isSafeInteger(endpoint?.endpointToken) || endpoint.endpointToken < 1 || tokens.has(endpoint.endpointToken) ||
            !['input','output'].includes(endpoint.direction) || endpoint.transport?.source === 'libremidi-ump' && endpoint.transport.api !== api)
          throw new Error('Invalid native endpoint identity');
        tokens.add(endpoint.endpointToken);
      }
      endpoints.push(...row.endpoints); cursor = row.nextCursor;
    } while (cursor !== null);
    return Object.freeze({ inventoryEpoch, endpoints: Object.freeze(endpoints.map(row => Object.freeze({ ...row, ...(row.transport ? { transport: Object.freeze({ ...row.transport }) } : {}), connectionEpoch: this.#session }))) });
  }
  revalidateGroups(grant, { inventoryEpoch, groupMask }) { return this.#request('revalidateGroups', { grant, inventoryEpoch, groupMask }); }
  registerControllerPolicy(grant, resetWords) {
    if (this.#capabilities?.controllerCleanupVersion !== 1) return Promise.reject(beforeSubmission('Native controller cleanup support is required'));
    return this.#request('controllerPolicy', { grant, operation: 'register', resetWords });
  }
  retireControllerPolicy(grant, policy) { return this.#request('controllerPolicy', { grant, operation: 'retire', policy }, { priority: true }); }
  setJrMode(grant, enabled) { return this.#request('jrMode', { grant, enabled }); }
  encodeStream(grant, { operation, parameters = [] }) { return this.#request('streamEncode', { grant, operation, parameters }); }
  decodeStream(grant, words) { return this.#request('streamDecode', { grant, words }); }
  encodeCi(grant, { group, operation, sourceMuid, destinationMuid = 0x0fffffff, scope = 127, parameters = [] }) { return this.#request('ciEncode', { grant, group, operation, sourceMuid, destinationMuid, scope, parameters }); }
  decodeCi(grant, payload) {
    if (!Array.isArray(payload) && !(payload instanceof Uint8Array) || payload.length < 13 || payload.length > 2048 || Array.from(payload).some(byte => !Number.isInteger(byte) || byte < 0 || byte > 127)) return Promise.reject(beforeSubmission('Invalid CI payload'));
    const payloadHex = Array.from(payload, byte => byte.toString(16).padStart(2, '0')).join('');
    return this.#request('ciDecode', { grant, payloadHex });
  }
  selectBackend(api) { return this.#request('selectBackend', { api }); }
  open({ inventoryEpoch, endpointToken, groupMask, permissions = 0 }) { return this.#request('open', { inventoryEpoch, endpointToken, groupMask, permissions }); }
  publish({ name = 'Lemmings Performance', direction = 'output', groupMask, permissions = 0 }) { return this.#request('publish', { name, direction, groupMask, permissions }); }
  closeGrant(grant) { return this.#request('close', { grant }, { priority: true }); }
  cancelExecution(grant, execution) { return this.#request('cancel', { grant, execution }, { priority: true }); }
  sendBatch({ grant, execution, targetTimeMs, priority = 1, words, provenance = {}, leasePolicyIds = [], onReceipt }) {
    if (!this.#grants.has(grant) || this.#grants.get(grant).direction !== 'output') return Promise.reject(beforeSubmission('Native output grant required'));
    if (leasePolicyIds.length && this.#capabilities?.controllerCleanupVersion !== 1) return Promise.reject(beforeSubmission('Native controller cleanup support is required'));
    const clock = this.clockStatus(); if (clock.status !== 'synchronized') return Promise.reject(beforeSubmission('Native clock is stale or uncertain'));
    const now = this.now(); if (!Number.isFinite(targetTimeMs) || targetTimeMs > now + clock.maximumLookaheadMs || priority !== 0 && targetTimeMs < now - 50) return Promise.reject(beforeSubmission('Native target outside scheduling horizon'));
    let projected; try { projected = this.#clock.project(targetTimeMs); } catch (error) { return Promise.reject(beforeSubmission(error.message)); }
    const deadlineUs = projected.deadlineUs; provenance = { ...provenance, timestampMapping: { sourceDomain: 'performance-ms', destinationDomain: clock.domain, epoch: clock.epoch, revision: clock.revision, rate: clock.rate, offsetUs: clock.offsetUs, uncertaintyUs: clock.uncertaintyUs, validUntilMs: clock.validUntilMs, sourceTargetMs: targetTimeMs, deadlineUs, policy: 'native-owned-deadline-queue;SDK-call-receipt-is-not-acoustic-timing' } };
    return this.#request('send', {}, { priority: priority === 0, binary: { grant, execution, deadlineUs, targetTimeMs, priority, words, provenance, leasePolicyIds }, onReceipt });
  }
  #retire(reason, socket = this.#socket) {
    if (socket !== this.#socket) return; if (!socket && !this.#connect) return; this.#socket = null; clearInterval(this.#timer); this.#timer = null;
    for (const request of this.#requests.values()) { clearTimeout(request.timeout); request.reject(new Error(reason)); } this.#requests.clear();
    this.#connect?.reject(new Error(reason)); this.#connect = null; this.#session = 0; this.#wireSession = 0; this.#clockPending = 0; this.#lastClock = 0; this.#clock.clear(); this.#grants.clear(); this.#traffic.clear(); this.#capabilities = null;
    if (socket && socket.readyState < 2) socket.close(1000, 'Application session retired'); this.#setState('disconnected', reason);
  }
  disconnect() { if (this.#session) this.#request('disconnect', {}, { priority: true }).catch(() => {}); this.#retire('explicit-disconnect'); }
}
