// Loading the interface never opens, pairs or reconnects a device.
// A failed module fetch can remain cached in the document module map.
// Use a single fragment alias for explicit retry. Network and offline cache
// requests still address the same immutable URL, without a revision bypass.
const loadControls = retry => retry ? import('./NativeMidiConnectionView.js#retry') : import('./NativeMidiConnectionView.js');

export function createNativeMidiDisclosure(options, load = loadControls) {
  const { document, container } = options;
  const root = document.createElement('details'), summary = document.createElement('summary'), message = document.createElement('p');
  root.id = 'midiNativeConnection'; root.className = 'midi-preset-panel native-midi-connection';
  summary.textContent = 'Native MIDI / DAW'; message.setAttribute('role', 'status');
  let view = null, disposed = false, pending = false, failures = 0;
  const toggle = async () => {
    if (disposed || !root.open || view || pending || failures >= 2) return;
    pending = true; message.textContent = 'Loading native MIDI controls…';
    try {
      const retry = failures > 0;
      const [{ createNativeMidiConnectionView }, routing, output] = await Promise.all([
        load(retry),
        retry ? import('../../midi/native/NativeMidiRoutes.js#retry') : import('../../midi/native/NativeMidiRoutes.js'),
        retry ? import('../procgen/workstation/CausalNativeMidiSink.js#retry') : import('../procgen/workstation/CausalNativeMidiSink.js')
      ]);
      if (disposed || !root.open) return;
      const routes = options.activate ? options.activate({ ...routing, ...output }) : options.routes;
      view = createNativeMidiConnectionView({ ...options, routes, disclosure: root });
      message.remove(); root.removeEventListener('toggle', toggle);
    } catch (error) {
      if (disposed) return;
      failures++;
      // A throwing factory may have appended part of the panel. Never
      // let a retry duplicate partially installed controls.
      root.replaceChildren(summary, message);
      message.textContent = 'Native controls unavailable. ' + (failures === 1 ? 'Close and reopen to retry.' :
        'Save your work, then reload this build to try again.') + ' ' + String(error.message || error).slice(0, 256);
    } finally { pending = false; }
  };
  root.addEventListener('toggle', toggle); root.append(summary, message); container.append(root);
  return {
    render() { view?.render(); },
    dispose() {
      if (disposed) return;
      disposed = true; root.removeEventListener('toggle', toggle);
      if (view) view.dispose(); else root.remove();
    }
  };
}
