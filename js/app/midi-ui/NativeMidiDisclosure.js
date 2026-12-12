// Loading the interface never opens, pairs or reconnects a device.
export function createNativeMidiDisclosure(options, load = () => import('./NativeMidiConnectionView.js')) {
  const { document, container } = options;
  const root = document.createElement('details'), summary = document.createElement('summary'), message = document.createElement('p');
  root.id = 'midiNativeConnection'; root.className = 'midi-preset-panel native-midi-connection';
  summary.textContent = 'Native MIDI / DAW'; message.setAttribute('role', 'status');
  let view = null, disposed = false, pending = false;
  const toggle = async () => {
    if (disposed || !root.open || view || pending) return;
    pending = true; message.textContent = 'Loading native MIDI controls…';
    try {
      const { createNativeMidiConnectionView } = await load();
      if (disposed || !root.open) return;
      view = createNativeMidiConnectionView({ ...options, disclosure: root });
      message.remove(); root.removeEventListener('toggle', toggle);
    } catch (error) {
      if (!disposed) message.textContent = 'Native controls unavailable. Close and reopen to retry. ' + String(error.message || error).slice(0, 256);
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
