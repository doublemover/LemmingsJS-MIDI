// Keep the operation alphabet independent of either controller implementation.
// Invalid deletions must not "reproduce" a failure by skipping a prerequisite.
export const historicalSchedules = [
  { issue: 983, signature: 'published-after-dispose', commands: ['read', 'begin-add', 'read', 'dispose', 'resolve', 'read'] },
  { issue: 984, signature: 'lost-concurrent-edit', commands: ['read', 'add', 'begin-undo', 'read', 'edit', 'resolve', 'read', 'redo', 'read'] },
  { issue: 1048, signature: 'load-rejected-after-publish', commands: ['read', 'capture', 'omit-camera', 'read', 'load', 'read'] },
  { issue: 1007, signature: 'cached-open-failure', commands: ['read', 'fail-open', 'read', 'retry', 'read'] }
];

async function replayStorage(createStorage, commands) {
  let opens = 0, failed = false;
  const storage = createStorage({ open() {
    const request = {};
    opens++;
    queueMicrotask(() => {
      if (opens === 1) {
        request.error = new Error('Transient open failure'); request.onerror();
      } else {
        request.result = { close() {}, transaction() {
          const tx = { objectStore: () => ({ getAll: () => ({ result: [] }) }) };
          queueMicrotask(() => tx.oncomplete()); return tx;
        } };
        request.onsuccess();
      }
    });
    return request;
  } });
  try {
    for (const command of commands) {
      if (command === 'read') continue;
      if (command === 'fail-open' && !opens) {
        try { await storage.list(); } catch { failed = true; }
        if (!failed || opens !== 1) throw new Error('Missing first open failure.');
      } else if (command === 'retry' && failed) {
        try { await storage.list(); }
        catch (error) {
          if (opens === 1) return { signature: 'cached-open-failure', opens };
          throw error;
        }
        return { signature: null, opens };
      } else return null;
    }
    return null;
  } finally {
    try { await storage.close(); }
    catch (error) { if (!failed || opens !== 1 || error.message !== 'Transient open failure') throw error; }
  }
}

export async function replayHistoricalSchedule({ setup, createStorage }, issue, commands) {
  if (issue === 1007) return replayStorage(createStorage, commands);
  const fixture = setup(), { studio } = fixture;
  let release, pending, saved, disposed, added = false, edited = false, resolved = false;
  const note = () => studio.getProject().procgen.lanes[0].patterns[0].steps[0].note;
  try {
    studio.bindRuntime();
    const previous = fixture.runtime;
    for (const command of commands) {
      if (command === 'read') { studio.getProject(); continue; }
      if (command === 'add' && !added) {
        await studio.handlers.addLane(); added = true;
        if (studio.getProject().procgen.lanes.length !== 2) throw new Error('Lane addition failed.');
      } else if (command === 'begin-add' || command === 'begin-undo' && added) {
        release = fixture.holdRestart();
        pending = command === 'begin-add' ? studio.handlers.addLane() : studio.handlers.undo();
      } else if (command === 'dispose' && pending) {
        disposed = studio.dispose() || {};
      } else if (command === 'edit' && pending) {
        studio.dispatch({ type: 'procgen/step', laneId: 'lane-1', slot: 0, index: 0, patch: { note: 81 } });
        edited = note() === 81;
      } else if (command === 'resolve' && pending) {
        release(); await pending; pending = null; resolved = true;
        if (disposed) {
          const replaced = previous !== fixture.runtime;
          return { signature: replaced ? 'published-after-dispose' : null, replaced };
        }
      } else if (command === 'redo' && resolved && edited) {
        const before = note(); await studio.handlers.redo();
        return { signature: note() === 81 ? null : 'lost-concurrent-edit', before, after: note() };
      } else if (command === 'capture') saved = studio.capture();
      else if (command === 'omit-camera' && saved) saved = { ...saved, camera: undefined };
      else if (command === 'load' && saved) {
        let error;
        try { await studio.loadSession(saved); } catch (failure) { error = failure; }
        const replaced = previous !== fixture.runtime;
        if (error && (!replaced || !/scale/.test(error.message))) throw error;
        return { signature: error ? 'load-rejected-after-publish' : null, replaced, playing: studio.transport.getState().playing };
      } else return null;
    }
    return null;
  } finally {
    release?.(); await pending;
    const retirement = disposed || studio.dispose(); await retirement?.completion;
  }
}
