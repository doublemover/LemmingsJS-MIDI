import { getActiveExecutionIdentity, getApplicationDeploymentRoot } from '../../../runtime/ActiveExecutionIdentity.js';
import { RECOVERY_DATABASE_NAME, RECOVERY_DATABASE_VERSION, GENERATION_PIN_STORE, recoveryGenerationPin, upgradeBrowserGenerationPins, withBrowserGenerationRetentionLock } from '../../../runtime/BrowserGenerationPins.js';
import { requireSynchronousResourceAcknowledgement, retireBackgroundResult, resourceRetirementSummary, awaitBackgroundFailureRetirement } from '../../resources/ResourceRetirement.js';
import { createProcgenProjectSummary, readProcgenProjectSummary } from './ProcgenProjectSummary.js';
import { createProcgenRecoveryPageStore } from './ProcgenRecoveryPageStore.js';
import { createProcgenPreferencePages } from './ProcgenPreferencePages.js';
import { validateProcgenRecoveryJournal } from './ProcgenRecoveryJournal.js';
import { backgroundJobService } from '../../resources/BackgroundJobService.js';
import { upgradeCausalJournalStores, createCausalJournalStorage } from './ProcgenCausalJournalStorage.js';

const SESSION_VERSION = 1;
const namedError = (name, message) => Object.assign(new Error(message), { name });
/** @param {unknown} value @returns {value is Record<string, unknown>} */
const sessionObject = value => !!value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value));
/** @param {unknown} value @returns {import('./ProcgenBoundaryContracts.js').StoredSessionEnvelope} */
const validateProcgenSession = value => {
  if (!sessionObject(value) || value.format !== 'lemmings-procgen-session' || value.version !== SESSION_VERSION || !value.project || !value.world || !value.settings) throw new Error('This is not a supported ProcGen project.');
  if (!sessionObject(value.project) || !sessionObject(value.world) || !sessionObject(value.settings) ||
      !sessionObject(value.transport) || !sessionObject(value.patterns) ||
      value.patterns.version !== 1 || !Number.isFinite(value.patterns.beat) || !sessionObject(value.patterns.lanes) ||
      !Array.isArray(value.patterns.pending) || !Array.isArray(value.patterns.active)) throw new Error('Project transport or pattern state is incomplete.');
  if (value.physicalState != null && (!sessionObject(value.physicalState) || value.physicalState.version !== 1) ||
      value.camera != null && !sessionObject(value.camera) || value.ui != null && !sessionObject(value.ui)) throw new Error('Project presentation state is invalid.');
  if (value.name !== undefined && typeof value.name !== 'string' || value.savedAt !== undefined && typeof value.savedAt !== 'string' ||
      value.project.procgen !== undefined && !sessionObject(value.project.procgen)) throw new Error('Invalid project description or authored document.');
  if (typeof value.world.laneCount !== 'number' || !Number.isInteger(value.world.laneCount) || value.world.laneCount < 1 || value.world.laneCount > 1024 || !Number.isFinite(value.world.seed)) throw new Error('Invalid world settings.');
  if (value.executionIdentity != null && (!sessionObject(value.executionIdentity) || JSON.stringify(value.executionIdentity).length > 4096)) throw new Error('Invalid bounded session execution provenance.');
  if (value.recoveryJournal != null) validateProcgenRecoveryJournal(value.recoveryJournal);
  return /** @type {import('./ProcgenBoundaryContracts.js').StoredSessionEnvelope} */ (value);
};
const createProcgenSession = ({ name = 'Untitled session', project, settings, world, transport, patterns, physicalTimeline = null, physicalState = null, recoveryJournal = null, camera, ui, executionIdentity = { ...getActiveExecutionIdentity(), deploymentRoot: getApplicationDeploymentRoot()?.href || null } }) => ({
  format: 'lemmings-procgen-session', version: SESSION_VERSION, name: String(name).slice(0, 120), savedAt: new Date().toISOString(),
  executionIdentity, project, settings: { ...settings }, world, transport, patterns, physicalTimeline, physicalState, ...(recoveryJournal ? { recoveryJournal } : {}), camera, ui
});
let documentIdSequence = 0;
const createProcgenDocumentId = (crypto = globalThis.crypto) => {
  if (crypto?.randomUUID) return 'doc:' + crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (crypto?.getRandomValues) crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
  return 'doc:' + [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('') + '-' + (++documentIdSequence);
};
const legacyDocumentId = key => 'doc:legacy:' + String(key).split('').map(unit => unit.charCodeAt(0).toString(16).padStart(4, '0')).join('');
/** @param {unknown} source */
const recoverySourceLaneCount = source => {
  if (!source || typeof source !== 'object' || !('world' in source)) return undefined;
  const world = source.world; return world && typeof world === 'object' && 'laneCount' in world && typeof world.laneCount === 'number' ? world.laneCount : undefined;
};
const storageFailure = (error, fallback = 'Project storage failed.') => {
  const name = error?.name || '';
  const category = name === 'QuotaExceededError' ? 'quota' : name === 'ConflictError' ? 'conflict' : name === 'VersionError' || name === 'NotFoundError' ? 'schema' :
    name === 'AbortError' ? 'transaction-abort' : name === 'SecurityError' || name === 'InvalidStateError' ? 'unavailable' : 'transient';
  const messages = { quota: 'Project storage is full. Export this project or remove an old recovery.',
    conflict: 'This project changed in another tab. Open the latest version or save a copy.',
    schema: 'Project storage has an incompatible schema. Reload the application before retrying.',
    'transaction-abort': 'Project storage canceled the write. Retry the save; the previous project remains available.',
    unavailable: 'Browser project storage is unavailable. Export a project file to save.', transient: fallback };
  const failure = Object.assign(new Error(messages[category], { cause: error }), { name: 'ProcgenStorageError', category });
  return failure;
};
/** @param {IDBFactory} indexedDB @param {{openTimeoutMs?: number, onState?: (state: {state: string, error: unknown, generation: number}) => void, keyRange?: typeof IDBKeyRange, backgroundJobs?: typeof backgroundJobService, budgetAdapter?: {reserve(request: unknown): unknown, release(request: unknown): unknown}}} options */
const createProcgenSessionStorage = (indexedDB = globalThis.indexedDB, { openTimeoutMs = 5000, onState = () => {}, keyRange = globalThis.IDBKeyRange,
  backgroundJobs = backgroundJobService, budgetAdapter = null } = {}) => {
  if (!Number.isSafeInteger(openTimeoutMs) || openTimeoutMs < 1) throw new RangeError('Invalid project storage open timeout');
  let database = null, opening = null, generation = 0, retired = false, state = 'closed', lastError = null;
  const lifetime = new AbortController(); let checksumSequence = 0;
  /** @param {() => unknown | Promise<unknown>} prepareSnapshot @param {import('./ProcgenBoundaryContracts.js').StorageReadOptions & {laneCount?: number}} options @returns {Promise<import('./ProcgenBoundaryContracts.js').SessionSnapshotLease>} */
  const checksumSnapshot = async (prepareSnapshot, { signal, laneCount = 1024 } = {}) => {
    const controller = new AbortController(), cancel = () => controller.abort(signal?.reason || lifetime.signal.reason);
    signal?.addEventListener('abort', cancel, { once: true }); lifetime.signal.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted || lifetime.signal.aborted) cancel();
    let computed = null, snapshot = null, released = false, releaseError = null;
    const jobAborted = () => controller.abort(computed?.signal?.reason);
    const release = () => { if (releaseError) throw releaseError; if (released) return; released = true; signal?.removeEventListener('abort', cancel); lifetime.signal.removeEventListener('abort', cancel); computed?.signal?.removeEventListener('abort', jobAborted); snapshot = null; try { retireBackgroundResult(computed); } catch (error) { releaseError = error; throw error; } };
    try {
      if (checksumSequence === Number.MAX_SAFE_INTEGER) throw new Error('Recovery checksum operation identity exhausted.');
      computed = await backgroundJobs.compute({ kind: 'recovery-checksum', ownerId: 'procgen-recovery-storage', ownerEpoch: generation,
        sourceRevision: `recovery:${++checksumSequence}`, inputBytes: 0, estimatedPeakBytes: 128 * 1048576 + Math.max(1, Math.min(1024, laneCount || 1024)) * 131072,
        priority: 'recovery', budgetAdapter, signal: controller.signal, retainInput: true, isCurrent: () => !retired,
        prepareInput: async () => { snapshot = validateProcgenSession(await prepareSnapshot()); return snapshot; }, releasePreparedInput: () => { snapshot = null; } });
      computed.signal?.addEventListener('abort', jobAborted, { once: true }); if (computed.signal?.aborted) jobAborted();
      controller.signal.throwIfAborted();
      return { checksum: computed.value, get snapshot() { controller.signal.throwIfAborted(); if (!snapshot) throw namedError('AbortError', 'Checkpoint source was released'); return snapshot; }, signal: controller.signal, release };
    } catch (error) {
      try { await awaitBackgroundFailureRetirement(error); }
      finally { release(); }
      throw error;
    }
  };
  /**
   * @template {import('./ProcgenBoundaryContracts.js').SessionMetadata} Metadata
   * @param {import('./ProcgenBoundaryContracts.js').SessionSnapshotLease} computed
   * @param {Metadata} metadata
   * @returns {import('./ProcgenBoundaryContracts.js').OwnedSessionSource<Metadata>}
   */
  const ownedSource = (computed, metadata) => {
    let owner = computed;
    /** @type {import('./ProcgenBoundaryContracts.js').OwnedSessionSource<Metadata>} */
    const source = { ...metadata, schema: 'procgen-owned-source/v1', signal: computed.signal,
      get session() { if (!owner) throw namedError('AbortError', 'Checkpoint source was released'); return owner.snapshot; },
      release() { if (!owner) return; const previous = owner; owner = null; previous.release(); } };
    Object.freeze(source); return source;
  };
  const report = (next, error = null) => { state = next; lastError = error; onState({ state, error, generation }); };
  const invalidate = (db, reason) => {
    if (database !== db) return;
    database = null; generation++;
    try { db.close(); } catch { /* The connection was already closed. */ }
    if (!retired) report('unavailable', storageFailure(reason, 'Project storage connection closed. Retry the save.'));
  };
  const open = () => {
    if (retired) return Promise.reject(storageFailure(null, 'Project storage is closed.'));
    if (database) return Promise.resolve(database);
    if (opening) return opening.promise;
    const epoch = ++generation;
    report('opening');
    let resolveOpen, rejectOpen, timer = null, settled = false, request;
    const promise = new Promise((resolve, reject) => { resolveOpen = resolve; rejectOpen = reject; });
    const owner = { promise, reject: reason => finish(reason) };
    opening = owner;
    const finish = (error, db = null) => {
      if (settled) { db?.close?.(); return; }
      settled = true; clearTimeout(timer);
      if (opening === owner) opening = null;
      if (error || retired || epoch !== generation) {
        db?.close?.();
        const failure = !retired && state === 'blocked' ? storageFailure(null, 'Another tab is using project storage. Close or reload that tab, then retry.') :
          storageFailure(error, retired ? 'Project storage is closed.' : 'Project storage could not open. Retry the save.');
        if (!retired && epoch === generation) report(state === 'blocked' ? 'blocked' : 'unavailable', failure);
        rejectOpen(failure); return;
      }
      database = db;
      db.onversionchange = event => invalidate(db, event);
      db.onclose = event => invalidate(db, event);
      report('ready'); resolveOpen(db);
    };
    if (!indexedDB) { finish(namedError('SecurityError', 'IndexedDB is unavailable')); return promise; }
    try {
      request = indexedDB.open(RECOVERY_DATABASE_NAME, RECOVERY_DATABASE_VERSION);
      request.onupgradeneeded = event => {
        if (!request.result.objectStoreNames.contains('sessions')) request.result.createObjectStore('sessions', { keyPath: 'id' });
        const metadata = request.result.objectStoreNames.contains('projectMetadata') ? request.transaction.objectStore('projectMetadata') :
          request.result.createObjectStore('projectMetadata', { keyPath: 'id' });
        if (!metadata.indexNames.contains('byUpdated')) metadata.createIndex('byUpdated', ['savedAt', 'id']);
        if (event.oldVersion === 0) metadata.put({ id: 'migration:v1', kind: 'migration', revision: 0 });
        upgradeCausalJournalStores(request.result, request.transaction);
        upgradeBrowserGenerationPins(request.result, request.transaction, event.oldVersion);
      };
      request.onsuccess = () => finish(null, request.result);
      request.onerror = () => finish(request.error || new Error('IndexedDB open failed'));
      request.onblocked = () => report('blocked', storageFailure(null, 'Another tab is using project storage. Close or reload that tab, then retry.'));
      timer = setTimeout(() => finish(new Error('IndexedDB open timed out')), openTimeoutMs);
    } catch (error) { finish(error); }
    return promise;
  };
  /** @template T @param {IDBTransactionMode} mode @param {(store: IDBObjectStore, transaction: IDBTransaction) => {readonly result: T, readonly error?: unknown} | void} perform @param {string | string[]} storeName @param {AbortSignal | null} signal @returns {Promise<T>} */
  const operation = async (mode, perform, storeName = 'sessions', signal = null) => {
    signal?.throwIfAborted();
    const db = await open();
    signal?.throwIfAborted();
    if (retired || db !== database) throw storageFailure(null, 'Project storage connection changed. Retry the operation.');
    return new Promise((resolve, reject) => {
      let transaction, request, settled = false;
      const abort = () => { try { transaction?.abort(); } catch { /* The transaction already settled. */ } };
      const cleanup = () => signal?.removeEventListener('abort', abort);
      const fail = error => { if (!settled) { settled = true; cleanup(); reject(storageFailure(error)); } };
      try {
        transaction = db.transaction(storeName, mode);
        signal?.addEventListener('abort', abort, { once: true });
        request = perform(transaction.objectStore(Array.isArray(storeName) ? storeName[0] : storeName), transaction);
        transaction.oncomplete = () => { if (!settled) { settled = true; cleanup(); resolve(request?.result); } };
        transaction.onabort = () => fail(transaction.error || request?.error || namedError('AbortError', 'Transaction aborted'));
      } catch (error) { abort(); fail(error); }
    });
  };
  const saveDocument = async (id, expectedRevision, session, commitId) => {
    validateProcgenSession(session);
    if (typeof id !== 'string' || !id.startsWith('doc:') || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
        typeof commitId !== 'string' || !commitId) throw new TypeError('Invalid document save identity');
    const db = await open();
    if (retired || db !== database) throw storageFailure(null, 'Project storage connection changed. Retry the save.');
    return new Promise((resolve, reject) => {
      let transaction, receipt = null, conflict = null;
      try {
        transaction = db.transaction(['sessions', 'projectMetadata'], 'readwrite');
        const store = transaction.objectStore('sessions'), request = store.get(id);
        request.onsuccess = () => {
          const current = request.result;
          if (current && current.kind !== 'document') { conflict = storageFailure(namedError('ConflictError', 'Reserved document ID')); transaction.abort(); return; }
          if (current?.commitId === commitId) { receipt = { id, revision: current.revision, savedAt: current.savedAt, repeated: true }; return; }
          if ((current?.revision || 0) !== expectedRevision) { conflict = storageFailure(namedError('ConflictError', 'Document revision changed')); transaction.abort(); return; }
          receipt = { id, revision: expectedRevision + 1, savedAt: session.savedAt, repeated: false };
          store.put({ id, kind: 'document', revision: receipt.revision, commitId, name: session.name, savedAt: session.savedAt,
            createdAt: current?.createdAt || session.savedAt, session });
          transaction.objectStore('projectMetadata').put({ id, revision: receipt.revision, name: session.name,
            savedAt: session.savedAt, createdAt: current?.createdAt || session.savedAt, laneCount: session.world.laneCount, summary: createProcgenProjectSummary(session, { id, revision: receipt.revision }) });
        };
        transaction.oncomplete = () => resolve(receipt);
        transaction.onabort = () => reject(conflict || storageFailure(transaction.error || request.error || namedError('AbortError', 'Document write aborted')));
      } catch (error) { reject(storageFailure(error)); }
    });
  };
  const insertIfAbsent = async record => {
    const db = await open();
    if (retired || db !== database) throw storageFailure(null, 'Project storage connection changed. Retry migration.');
    return new Promise((resolve, reject) => {
      try {
        const transaction = db.transaction(['sessions', 'projectMetadata'], 'readwrite'), store = transaction.objectStore('sessions');
        const request = store.get(record.id);
        request.onsuccess = () => {
          if (request.result) return;
          store.put(record);
          if (record.kind === 'document') transaction.objectStore('projectMetadata').put({ id: record.id, revision: record.revision,
            name: record.name, savedAt: record.savedAt, createdAt: record.createdAt, laneCount: record.session.world.laneCount, summary: createProcgenProjectSummary(record.session, { id: record.id, revision: record.revision }) });
        };
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(storageFailure(transaction.error || request.error));
      } catch (error) { reject(storageFailure(error)); }
    });
  };
  const legacyBatch = async (after, signal) => {
    signal?.throwIfAborted();
    const db = await open();
    signal?.throwIfAborted();
    if (retired || db !== database) throw storageFailure(null, 'Project storage connection changed. Retry migration.');
    return new Promise((resolve, reject) => {
      try {
        const transaction = db.transaction(['sessions', 'projectMetadata'], 'readonly'), store = transaction.objectStore('sessions');
        const abort = () => { try { transaction.abort(); } catch { /* The transaction already settled. */ } };
        signal?.addEventListener('abort', abort, { once: true });
        const range = after == null ? null : keyRange.lowerBound(after, true);
        const keysOnly = typeof store.openKeyCursor === 'function';
        const request = keysOnly ? store.openKeyCursor(range) : store.openCursor(range);
        const records = [];
        let scanned = 0, nextCursor = null;
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          if (records.length === 1 || scanned === 64) { nextCursor = after; return; }
          scanned++; after = cursor.key;
          if (!keysOnly) {
            if (!cursor.value.kind && cursor.value.session) records.push(cursor.value);
            cursor.continue(); return;
          }
          const key = cursor.primaryKey;
          const metadata = transaction.objectStore('projectMetadata').get(String(key).startsWith('doc:') ? key : legacyDocumentId(key));
          metadata.onsuccess = () => {
            if (metadata.result) { cursor.continue(); return; }
            const payload = store.get(key);
            payload.onsuccess = () => { if (payload.result && !payload.result.kind && payload.result.session) records.push(payload.result); cursor.continue(); };
          };
        };
        transaction.oncomplete = () => { signal?.removeEventListener('abort', abort); resolve({ records, nextCursor }); };
        transaction.onabort = () => { signal?.removeEventListener('abort', abort); reject(storageFailure(transaction.error || request.error)); };
      } catch (error) { reject(storageFailure(error)); }
    });
  };
  let migration = null;
  const migrateLegacy = async signal => {
    signal?.throwIfAborted();
    while (migration) {
      try { await migration; } catch { /* Another caller can retry a canceled or failed migration. */ }
      signal?.throwIfAborted();
    }
    const work = (async () => {
      let complete = false;
      do {
        signal?.throwIfAborted();
        const marker = await operation('readonly', store => store.get('migration:v1'), 'projectMetadata', signal);
        if (marker && !marker.pending) return;
        const transfer = async record => {
          signal?.throwIfAborted();
          try { validateProcgenSession(record.session); } catch { return; }
          const recovery = record.id === '__recovery__', id = recovery ? 'recovery:latest' : legacyDocumentId(record.id);
          await insertIfAbsent({ id, kind: recovery ? 'recovery' : 'document', revision: 1,
            commitId: 'legacy-migration-v1', name: record.name, savedAt: record.savedAt,
            createdAt: record.savedAt, session: record.session });
        };
        if (keyRange?.lowerBound) {
          let after = null;
          do {
            const batch = await legacyBatch(after, signal);
            for (const record of batch.records) await transfer(record);
            after = batch.nextCursor;
            if (after != null) await new Promise(resolve => setTimeout(resolve, 0));
          } while (after != null);
        } else {
          const records = await operation('readonly', store => store.getAll(), 'sessions', signal);
          for (const record of records) if (!record.kind && record.session) await transfer(record);
        }
        complete = await operation('readwrite', store => {
          const request = store.get('migration:v1'), result = { result: false };
          request.onsuccess = () => {
            if ((request.result?.revision || 0) !== (marker?.revision || 0)) return;
            store.put({ id: 'migration:v1', kind: 'migration', revision: marker?.revision || 0 }); result.result = true;
          };
          return result;
        }, 'projectMetadata', signal);
      } while (!complete);
    })();
    migration = work;
    try { await work; } finally { if (migration === work) migration = null; }
  };
  const recoveryPages = createProcgenRecoveryPageStore({ open, jobs: backgroundJobs, resourceBudget: budgetAdapter, isCurrent: () => !retired, validateSession: validateProcgenSession });
  const preferencePages = createProcgenPreferencePages({ open,
    jobs: backgroundJobs, resourceBudget: budgetAdapter, isCurrent: db => !retired && (!db || db === database) });
  const causalJournalStorage = createCausalJournalStorage({ open, available: db => !retired && db === database, wrapFailure: storageFailure });
  return {
    ...causalJournalStorage,
    savePreferences: (value, options) => preferencePages.save(value, options),
    loadPreferences: options => preferencePages.load(options),
    getPreferenceDiagnostics: () => preferencePages.diagnostics(),
    openCausalWorkerSource: typeof globalThis.Worker === 'function' && indexedDB === globalThis.indexedDB ? async () => {
      const db = await open(); if (retired || database !== db) throw new Error('Causal source connection changed.');
      return { signal: lifetime.signal, isCurrent: () => !retired && database === db };
    } : null,
    supportsRecoveryFactory: true,
    getState: () => ({ state, error: lastError, generation, retired, recoveryPages: recoveryPages.stats(), preferencePages: preferencePages.diagnostics() }),
    saveDocument,
    /** @param {string} id @param {import('./ProcgenBoundaryContracts.js').StorageReadOptions} options */
    async loadDocument(id, { signal } = {}) {
      const record = await operation('readonly', store => store.get(id), 'sessions', signal);
      if (!record || record.kind !== 'document') throw new Error('Project not found.');
      return { id, revision: record.revision, name: record.name, savedAt: record.savedAt, session: validateProcgenSession(record.session) };
    },
    /** @param {string} id @param {import('./ProcgenBoundaryContracts.js').DocumentReadOptions} options */
    async loadDocumentOwned(id, { signal, expectedRevision = null } = {}) {
      /** @type {import('./ProcgenBoundaryContracts.js').StoredProjectRecord | null} */
      let record = null; let computed;
      try {
        const metadata = await operation('readonly', store => store.get(id), 'projectMetadata', signal);
        if (expectedRevision != null && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1 || metadata?.revision !== expectedRevision)) throw namedError('ConflictError', 'This project changed after selection. Refresh its metadata before opening.');
        const laneCount = Number.isInteger(metadata?.laneCount) && metadata.laneCount >= 1 && metadata.laneCount <= 1024 ? metadata.laneCount : 1024;
        computed = await checksumSnapshot(async () => {
          record = await operation('readonly', store => store.get(id), 'sessions', signal);
          if (!record || record.kind !== 'document') throw new Error('Project not found.');
          if (metadata?.laneCount != null && (metadata.revision !== record.revision || laneCount !== record.session?.world?.laneCount)) throw namedError('ConflictError', 'Stored project admission metadata changed. Select the project again.');
          return record.session;
        }, { signal, laneCount });
        if (!record) throw new Error('The project checksum did not capture its source record.');
        const result = ownedSource(computed, { kind: 'document', id, revision: record.revision, name: record.name, savedAt: record.savedAt,
          checksum: computed.checksum, verification: 'stored-document-snapshot', summary: createProcgenProjectSummary(computed.snapshot, { id, revision: record.revision, verification: 'stored-snapshot-checked' }) });
        record = null; computed = null; return result;
      } finally { computed?.release(); }
    },
    /** @param {string} id @param {import('./ProcgenBoundaryContracts.js').StorageReadOptions} options */
    async getDocumentSummary(id, { signal } = {}) {
      if (typeof id !== 'string' || !id.startsWith('doc:') || id.length > 512) throw new TypeError('Invalid project metadata identity.');
      await migrateLegacy(signal); const record = await operation('readonly', store => store.get(id), 'projectMetadata', signal);
      return record && record.kind !== 'migration' ? readProcgenProjectSummary({ ...readProcgenProjectSummary(record.summary), id: record.id, revision: record.revision, name: record.name, savedAt: record.savedAt, laneCount: record.laneCount }) : null;
    },
    /** @param {import('./ProcgenBoundaryContracts.js').StorageReadOptions} options */
    async getRecoverySummary({ signal } = {}) {
      await migrateLegacy(signal); const head = await operation('readonly', store => store.get('recovery:head'), 'sessions', signal);
      if (head) {
        if (!Number.isSafeInteger(head.generation) || head.generation < 1 || typeof head.checksum !== 'string' || !head.checksum || head.checksum.length > 128) throw namedError('RecoveryCandidateError', 'Recovery metadata is incomplete. The current project was kept.');
        return readProcgenProjectSummary({ ...readProcgenProjectSummary(head.summary), id: 'recovery:checkpoint', kind: 'recovery-checkpoint', recoveryGeneration: head.generation, checksum: head.checksum });
      }
      const legacy = await operation('readonly', store => store.count('recovery:latest'), 'sessions', signal);
      return legacy ? readProcgenProjectSummary({ id: 'recovery:legacy', kind: 'legacy-recovery', name: 'Legacy recovery (unverified)' }) : null;
    },
    /** @param {import('./ProcgenBoundaryContracts.js').StorageReadOptions} options */
    async loadLegacyRecoveryOwned({ signal } = {}) {
      let computed;
      try {
        computed = await checksumSnapshot(async () => {
          const record = await operation('readonly', store => store.get('recovery:latest'), 'sessions', signal);
          if (!record || record.kind !== 'recovery') throw namedError('RecoveryCandidateError', 'Legacy recovery is no longer available.');
          return validateProcgenSession(record.session);
        }, { signal });
        const result = ownedSource(computed, { kind: 'legacy-recovery', verification: 'unverified-legacy', summary: createProcgenProjectSummary(computed.snapshot, { id: 'recovery:legacy', kind: 'legacy-recovery' }) });
        computed = null; return result;
      } finally { computed?.release(); }
    },
    async listDocuments() {
      await migrateLegacy();
      const records = await operation('readonly', store => store.getAll(), 'projectMetadata');
      return records.filter(record => record.kind !== 'migration').map(({ id, revision, name, savedAt }) => ({ id, revision, name, savedAt }))
        .sort((a, b) => b.savedAt.localeCompare(a.savedAt) || b.id.localeCompare(a.id));
    },
    /** @param {import('./ProcgenBoundaryContracts.js').ProjectPageOptions} options */
    async listDocumentPage({ limit = 40, cursor = null, query = '', signal } = {}) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || typeof query !== 'string' || query.length > 120 ||
          cursor && (typeof cursor.savedAt !== 'string' || typeof cursor.id !== 'string')) throw new TypeError('Invalid project page request');
      await migrateLegacy(signal);
      const db = await open();
      signal?.throwIfAborted();
      if (retired || db !== database) throw storageFailure(null, 'Project storage connection changed. Retry the project list.');
      const needle = query.trim().toLocaleLowerCase();
      return new Promise((resolve, reject) => {
        let transaction;
        const abort = () => { try { transaction?.abort(); } catch { /* The transaction already settled. */ } };
        try {
          transaction = db.transaction('projectMetadata', 'readonly');
          const index = transaction.objectStore('projectMetadata').index('byUpdated');
          const range = cursor ? keyRange?.upperBound([cursor.savedAt, cursor.id], true) : null;
          if (cursor && !range) throw new Error('Project paging key ranges are unavailable');
          const request = index.openCursor(range, 'prev'), items = [];
          signal?.addEventListener('abort', abort, { once: true });
          const scanLimit = Math.max(200, limit * 8);
          let last = null, lastScanned = null, nextCursor = null, scanned = 0;
          request.onsuccess = () => {
            const entry = request.result;
            if (!entry) return;
            if (items.length === limit || scanned === scanLimit) { nextCursor = items.length === limit ? last : lastScanned; return; }
            scanned++; lastScanned = { savedAt: entry.value.savedAt, id: entry.value.id };
            const value = entry.value;
            if (value.kind === 'migration' || needle && !String(value.name).toLocaleLowerCase().includes(needle)) { entry.continue(); return; }
            items.push(readProcgenProjectSummary({ ...readProcgenProjectSummary(value.summary), id: value.id, revision: value.revision, name: value.name, savedAt: value.savedAt, laneCount: value.laneCount }));
            last = { savedAt: value.savedAt, id: value.id }; entry.continue();
          };
          transaction.oncomplete = () => { signal?.removeEventListener('abort', abort); resolve({ items, nextCursor, storageState: state }); };
          transaction.onabort = () => { signal?.removeEventListener('abort', abort); reject(storageFailure(transaction.error || request.error)); };
        } catch (error) { abort(); signal?.removeEventListener('abort', abort); reject(storageFailure(error)); }
      });
    },
    /** @param {unknown} source @param {import('./ProcgenBoundaryContracts.js').RecoveryWriteOptions} options */
    async saveRecovery(source, { signal, documentRevision = null, tick = null, sourceDocumentId = null, sourceStoredRevision = null, laneCount = recoverySourceLaneCount(source), snapshotMetadata = null, incremental = false } = {}) {
      if (incremental) {
        // Project lanes and the checkpoint base are immutable, already pinned
        // by the journal. This reservation owns new semantic continuation data.
        const token = {}, bytes = 8 * 1048576 + Math.max(1, Math.min(1024, laneCount || 1024)) * 16384;
        budgetAdapter?.reserve({ token, owner: 'incremental-recovery-snapshot', category: 'checkpoint', bytes, pinned: true, reloadable: false });
        let durableReceipt = null, operationError = null;
        try {
          signal?.throwIfAborted(); if (retired) throw new Error('Project storage closed.');
          let session = typeof source === 'function' ? await source() : source;
          if (snapshotMetadata) { const metadata = snapshotMetadata(); documentRevision = metadata.documentRevision; tick = metadata.tick; sourceDocumentId = metadata.sourceDocumentId ?? null; sourceStoredRevision = metadata.sourceStoredRevision ?? null; }
          const origin = readProcgenProjectSummary({ sourceDocumentId, sourceStoredRevision, documentRevision }); if (origin.documentRevision != null || origin.sourceDocumentId != null || origin.sourceStoredRevision != null) session = { ...session, recoverySource: { documentId: origin.sourceDocumentId, storedRevision: origin.sourceStoredRevision, editRevision: origin.documentRevision } };
          durableReceipt = await recoveryPages.save(session, { signal, documentRevision, tick, sourceDocumentId, sourceStoredRevision }); return durableReceipt;
        } catch (error) { operationError = error; throw error; } finally {
          try { requireSynchronousResourceAcknowledgement(budgetAdapter?.release({ token, owner: 'incremental-recovery-snapshot' }), 'Recovery snapshot storage'); }
          catch (error) { if (durableReceipt) durableReceipt.retirement = resourceRetirementSummary([...(durableReceipt.retirement?.failures || []), error]); else if (operationError) operationError.retirementError = error; else throw error; }
        }
      }
      if (typeof globalThis.structuredClone !== 'function') throw new Error('This browser cannot create an isolated recovery snapshot. Export the project to keep a copy.');
      if (typeof source !== 'function') validateProcgenSession(source);
      if (snapshotMetadata != null && typeof snapshotMetadata !== 'function') throw new TypeError('Recovery metadata requires an owned snapshot callback.');
      const computed = await checksumSnapshot(async () => {
        const snapshot = globalThis.structuredClone(typeof source === 'function' ? await source() : source);
        if (snapshotMetadata) { const metadata = snapshotMetadata(); documentRevision = metadata.documentRevision; tick = metadata.tick; sourceDocumentId = metadata.sourceDocumentId ?? null; sourceStoredRevision = metadata.sourceStoredRevision ?? null; }
        if (documentRevision != null && (!Number.isSafeInteger(documentRevision) || documentRevision < 0) || tick != null && (!Number.isSafeInteger(tick) || tick < 0))
          throw new TypeError('Invalid recovery snapshot revision or tick.');
        const origin = readProcgenProjectSummary({ sourceDocumentId, sourceStoredRevision, documentRevision }); if (origin.documentRevision != null || origin.sourceDocumentId != null || origin.sourceStoredRevision != null) snapshot.recoverySource = { documentId: origin.sourceDocumentId, storedRevision: origin.sourceStoredRevision, editRevision: origin.documentRevision };
        return snapshot;
      }, { signal, laneCount });
      const { checksum, snapshot: session } = computed;
      signal = computed.signal;
      /** @type {import('./ProcgenBoundaryContracts.js').RecoveryCommitReceipt | null} */
      let durableReceipt = null; let operationError = null;
      try {
        if (signal?.aborted) throw namedError('AbortError', 'Recovery write canceled');
        const db = await open();
        if (retired || db !== database) throw storageFailure(null, 'Project storage connection changed. Retry recovery.');
        return await withBrowserGenerationRetentionLock(() => new Promise((resolve, reject) => {
          signal?.throwIfAborted(); if (retired || db !== database) throw storageFailure(null, 'Project storage connection changed. Retry recovery.');
          let transaction, receipt;
          try {
            transaction = db.transaction(['sessions', GENERATION_PIN_STORE], 'readwrite');
            const abort = () => { try { transaction.abort(); } catch { /* A completed transaction needs no cancellation. */ } };
            signal?.addEventListener('abort', abort, { once: true });
            const store = transaction.objectStore('sessions'), request = store.get('recovery:head');
            request.onsuccess = () => {
              if (signal?.aborted) { transaction.abort(); return; }
              const generation = (request.result?.generation || 0) + 1, slot = generation % 2;
              receipt = { generation, checksum, documentRevision, tick };
              transaction.objectStore(GENERATION_PIN_STORE).put(recoveryGenerationPin(session, slot, generation));
              store.put({ id: `recovery:slot:${slot}`, kind: 'recovery-generation', ...receipt, sourceDocumentId, sourceStoredRevision,
                name: session.name, savedAt: session.savedAt, session });
              store.put({ id: 'recovery:head', kind: 'recovery-head', generation, slot, checksum, summary: createProcgenProjectSummary(session, { id: 'recovery:checkpoint', kind: 'recovery-checkpoint', recoveryGeneration: generation, checksum }) });
            };
            transaction.oncomplete = () => { signal?.removeEventListener('abort', abort); durableReceipt = { ...receipt, durable: true, canceledAfterCommit: signal.aborted }; resolve(durableReceipt); };
            transaction.onabort = () => { signal?.removeEventListener('abort', abort);
              reject(storageFailure(transaction.error || request.error || namedError('AbortError', 'Recovery transaction aborted'))); };
          } catch (error) { reject(storageFailure(error)); }
        }), { signal });
      } catch (error) { operationError = error; throw error; } finally { try { computed.release(); if (durableReceipt) durableReceipt.retirement = resourceRetirementSummary([]); } catch (error) { if (durableReceipt) durableReceipt.retirement = resourceRetirementSummary([error]); else if (operationError) operationError.retirementError = error; else throw error; } }
    },
    /** @param {import('./ProcgenBoundaryContracts.js').RecoveryReadOptions} options */
    async loadRecovery({ requireVerified = false, signal, owned = false, expectedGeneration = null, expectedChecksum = null } = {}) {
      await migrateLegacy();
      const head = await operation('readonly', store => store.get('recovery:head'), 'sessions', signal);
      if (expectedGeneration != null && (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 1 || typeof expectedChecksum !== 'string' || !expectedChecksum || expectedChecksum.length > 128 || !head || expectedGeneration > head.generation)) throw namedError('ConflictError', 'The selected recovery checkpoint changed. Refresh and verify it again.');
      const slots = expectedGeneration != null ? [expectedGeneration % 2] : head && Number.isSafeInteger(head.generation) && head.generation >= 0 ? [head.generation % 2, 1 - head.generation % 2] : [];
      for (const slot of slots) {
        let record, computed;
        try {
          record = await operation('readonly', store => store.get(`recovery:slot:${slot}`), 'sessions', signal);
          if (expectedGeneration != null && (record?.generation !== expectedGeneration || record?.checksum !== expectedChecksum)) throw namedError('ConflictError', 'The selected recovery checkpoint is no longer available. Refresh and verify it again.');
          if (record?.paged && record.generation <= head.generation && (record.generation !== head.generation || record.checksum === head.checksum)) return await recoveryPages.load(record, { signal, owned });
          computed = await checksumSnapshot(async () => {
            record = await operation('readonly', store => store.get(`recovery:slot:${slot}`), 'sessions', signal);
            if (expectedGeneration != null && (record?.generation !== expectedGeneration || record?.checksum !== expectedChecksum)) throw namedError('ConflictError', 'The selected recovery checkpoint changed during verification.');
            if (!record || record.kind !== 'recovery-generation' || !Number.isSafeInteger(record.generation) || record.generation > head.generation ||
                record.generation === head.generation && record.checksum !== head.checksum) throw namedError('RecoveryCandidateError', 'Recovery candidate was not committed.');
            try { validateProcgenSession(record.session); } catch { throw namedError('RecoveryCandidateError', 'Recovery candidate has an unsupported session header.'); }
            return record.session;
          }, { signal });
          if (computed.checksum === record.checksum) {
            if (owned) {
              const result = ownedSource(computed, { kind: 'recovery', generation: record.generation, checksum: record.checksum, verification: 'checksum-verified-recovery', summary: createProcgenProjectSummary(computed.snapshot, { id: 'recovery:checkpoint', kind: 'recovery-checkpoint', recoveryGeneration: record.generation, checksum: record.checksum, verification: 'checksum-verified' }) });
              record = null; computed = null; return result;
            }
            return validateProcgenSession(record.session);
          }
          throw namedError('RecoveryCandidateError', 'Stored recovery checksum differs. The current project was kept.');
        } catch (error) {
          if (expectedGeneration != null || retired || signal?.aborted || error.name !== 'RecoveryCandidateError' && !(error.name === 'BackgroundJobError' && error.code === 'invalid-data')) throw error;
        } finally { computed?.release(); }
      }
      if (requireVerified || owned) {
        const legacyCount = await operation('readonly', store => store.count('recovery:latest'), 'sessions', signal);
        if (legacyCount) throw new Error('Legacy recovery has no checksum; open it explicitly as a legacy project.');
        return null;
      }
      const legacy = await operation('readonly', store => store.get('recovery:latest'));
      return legacy ? validateProcgenSession(legacy.session) : null;
    },
    /** @param {import('./ProcgenBoundaryContracts.js').RecoveryReadOptions} options @returns {Promise<import('./ProcgenBoundaryContracts.js').OwnedSessionSource<import('./ProcgenBoundaryContracts.js').RecoveryMetadata> | null>} */
    loadRecoveryOwned(options = {}) { return this.loadRecovery({ ...options, requireVerified: true, owned: true }); },
    async removeRecovery() { if (recoveryPages.stats().writing) throw new Error('Wait for recovery publication before removing it.'); await operation('readwrite', store => {
      const first = store.get('recovery:slot:0'), second = store.get('recovery:slot:1');
      second.onsuccess = () => {
        for (const key of new Set([...(first.result?.references || []), ...(second.result?.references || [])])) if (typeof key === 'string' && key.startsWith('recovery:chunk:')) store.delete(key);
        for (const id of ['recovery:latest', 'recovery:head', 'recovery:slot:0', 'recovery:slot:1']) store.delete(id);
      }; return second;
    }); recoveryPages.invalidateCache(); },
    async estimateUsage() {
      const estimate = await globalThis.navigator?.storage?.estimate?.();
      return estimate ? { usage: estimate.usage ?? null, quota: estimate.quota ?? null } : null;
    },
    async save(id, session) {
      validateProcgenSession(session);
      await operation('readwrite', (store, transaction) => {
        const metadata = transaction.objectStore('projectMetadata'), marker = metadata.get('migration:v1');
        marker.onsuccess = () => {
          const revision = (marker.result?.revision || 0) + 1;
          if (!Number.isSafeInteger(revision)) { transaction.abort(); return; }
          store.put({ id, name: session.name, savedAt: session.savedAt, session });
          metadata.put({ id: 'migration:v1', kind: 'migration', revision, pending: true });
        };
        return marker;
      }, ['sessions', 'projectMetadata']);
      return id;
    },
    async load(id) { const record = await operation('readonly', store => store.get(id)); if (!record) throw new Error('Project not found.'); return validateProcgenSession(record.session); },
    async list() { return (await operation('readonly', store => store.getAll())).filter(value => value.session && typeof value.savedAt === 'string').map(({ id, name, savedAt }) => ({ id, name, savedAt })).sort((a, b) => b.savedAt.localeCompare(a.savedAt)); },
    async remove(id) { await operation('readwrite', (store, transaction) => { transaction.objectStore('projectMetadata').delete(id); return store.delete(id); }, ['sessions', 'projectMetadata']); },
    close() {
      if (retired) return;
      retired = true; generation++; recoveryPages.dispose(); preferencePages.dispose();
      lifetime.abort(namedError('AbortError', 'Project storage closed'));
      const pending = opening; opening = null;
      pending?.reject(new Error('Project storage closed'));
      const db = database; database = null;
      db?.close(); report('closed');
    }
  };
};
const freshProcgenSeed = (crypto = globalThis.crypto, previous = null) => {
  const value = new Uint32Array(1); crypto?.getRandomValues?.(value);
  let seed = value[0] || ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
  if (seed === previous) seed = (seed + 0x9e3779b9) >>> 0;
  return seed;
};
export { createProcgenSession, validateProcgenSession, createProcgenSessionStorage, createProcgenDocumentId, freshProcgenSeed };
