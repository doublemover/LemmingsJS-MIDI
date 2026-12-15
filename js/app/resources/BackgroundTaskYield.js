export async function yieldBackgroundTask({ signal, scheduler = globalThis.scheduler, priority = 'background', timer = callback => setTimeout(callback, 0) } = {}) {
  signal?.throwIfAborted();
  if (typeof scheduler?.postTask === 'function') {
    try { await scheduler.postTask(() => {}, { priority, ...(signal ? { signal } : {}) }); signal?.throwIfAborted(); return; }
    catch { signal?.throwIfAborted(); }
  }
  await new Promise(resolve => timer(resolve)); signal?.throwIfAborted();
}

// A changing continuation is invalidated on the next transport pulse. A
// background-priority turn can starve under sustained real-time rendering.
// Keep the existing short slices but give each continuation a runnable turn.
export const yieldRecoveryTask = ({ signal } = {}) => yieldBackgroundTask({ signal, priority: 'user-visible' });
