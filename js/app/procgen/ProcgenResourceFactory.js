import { GameFactory } from '../../game/GameFactory.js';
import { getDependency } from '../../core/dependencies.js';

export function createProcgenResourceFactory({ rootPath = './', Factory = getDependency('GameFactory', GameFactory) } = {}) {
  if (typeof rootPath !== 'string' || !rootPath || rootPath.length > 2048 || typeof Factory !== 'function') throw new TypeError('ProcGen resources require their configured source root and factory.');
  return new Factory(rootPath);
}

export async function settleProcgenCollection(tasks, signal) {
  // A sibling can still hold a reader after another one has failed.
  const results = await Promise.allSettled(tasks.map(task => Promise.resolve().then(() => {
    signal?.throwIfAborted(); return task();
  })));
  signal?.throwIfAborted();
  const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
  if (errors.length) throw errors.length === 1 ? errors[0] : new AggregateError(errors, 'Several required resources failed to load.');
  return results.map(result => result.value);
}

export function ownProcgenResources(resources, providerLease) {
  let released = false;
  return Object.freeze({ release() {
    if (released) return;
    released = true;
    try { resources.dispose?.(); } finally { providerLease?.release(); }
  } });
}
