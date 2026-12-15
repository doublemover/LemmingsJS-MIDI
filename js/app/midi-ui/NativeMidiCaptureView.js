import { nativeUmpCaptureBlob } from '../../midi/native/NativeUmpCapture.js';

export function createNativeMidiCaptureView({ document, container, routes, getGrant, getGroup = () => 0, onStatus }) {
  const element = (tag, text = '') => { const node = document.createElement(tag); node.textContent = text; return node; };
  const root = element('details'); root.className = 'midi-preset-panel'; root.append(element('summary', 'Record submitted native output'));
  const controls = element('div'); controls.className = 'midi-control-group'; root.append(controls); container.append(root);
  const removers = [], buttons = [];
  let disposed = false, busy = false, prepared = null, preparation = null, selectionRevision = 0;
  const field = (text, node) => { const label = element('label'); label.className = 'midi-field'; label.append(element('span', text), node); node.setAttribute('aria-label', text); controls.append(label); return node; };
  const select = (text, choices) => { const node = field(text, element('select')); for (const [value, title] of choices) { const option = element('option', title); option.value = value; node.append(option); } return node; };
  const check = text => { const node = field(text, element('input')); node.type = 'checkbox'; return node; };
  const format = select('Submitted recording file format', [['clip', 'MIDI 2 Clip · original UMP words'], ['smf1', 'MIDI 1 (SMF1) · one group, fixed seconds, reduced resolution']]);
  const placement = select('Submitted recording start', [
    ['rebased-first-included-SDK-call', 'Start at the first included packet'],
    ['relative-to-first-captured-SDK-call', 'Keep time from the first recorded packet']
  ]);
  const metadataPolicy = select('Clip time and score metadata', [['fixed-seconds-omit-tempo-meter', 'Preserve SDK time in seconds; omit tempo/meter with a loss report'], ['strict-original-context', 'Retain source tempo/meter only at qualified Clip boundaries']]);
  const scope = select('Clip group scope', [['single-captured-grant', 'All groups of this captured output'], ['selected-group', 'Only the Group selected above']]);
  const declareTempo = check('Supply a declared initial tempo if no captured initial tempo exists'), initialTempo = field('Declared initial tempo (BPM)', element('input')); initialTempo.type = 'number'; initialTempo.min = '1.4'; initialTempo.max = '1000000'; initialTempo.value = '120';
  const incomplete = check('Explicitly export incomplete / unknown note boundaries'), relative = check('Explicitly retain baseline-dependent raw relative controllers');
  const clipStatus = element('output'); clipStatus.setAttribute('role', 'status'); root.append(clipStatus);
  let preparedRevision = -1, preparingGroup = null, preparingCapture = null;
  const releasePrepared = () => { if (prepared) { prepared.release(); prepared = null; preparedRevision = -1; } };
  const download = (bytes, type, filename) => {
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    try { const link = element('a'); link.href = url; link.download = filename; link.click(); }
    finally { setTimeout(() => URL.revokeObjectURL(url), 0); }
  };
  const status = element('output'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); root.append(status,
    element('p', 'This recording contains actual accepted and unconfirmed SDK calls for one selected native output. It preserves native call intervals and packet words, including configuration/SysEx data. It does not prove receiver or acoustic output. Saving this exact capture uses the application’s binary capture format; MIDI Clip export is a separate projection.'));
  const render = () => {
    if (disposed) return; const state = routes.outputCapture.state(), target = routes.grantState(getGrant());
    for (const button of buttons) button.disabled = busy;
    start.disabled ||= !target || target.direction !== 'output' || state.accepting || state.count > 0 || state.retainedSnapshots > 0;
    stop.disabled ||= !state.accepting; clear.disabled ||= state.accepting || state.retainedSnapshots > 0 || !state.capture; save.disabled ||= state.accepting || !state.count || state.retainedSnapshots > 0;
    status.textContent = (state.accepting ? 'Recording' : state.capture ? 'Stopped' : 'No native recording') + (state.capture ? ' · native output ' + state.capture.grant + ' · connection ' + state.capture.session : '') +
      ' · ' + state.count + '/' + state.maximumRecords + ' SDK packets · ' + state.unconfirmed + ' unconfirmed · ' + state.dropped + ' omitted · ' + state.retainedBytes + ' reserved capture bytes' +
      (state.latest?.reason ? ' · ' + state.latest.reason : '');
    const smf = format.value === 'smf1';
    if (preparation && (preparingCapture !== state.capture?.captureId ||
        preparingGroup !== null && preparingGroup !== getGroup())) preparation.abort();
    if (prepared && prepared.report.captureId !== state.capture?.captureId) releasePrepared();
    const priorSelection = prepared && (selectionRevision !== preparedRevision ||
      prepared.report.scope === 'selected-group' && prepared.report.group !== getGroup());
    placement.disabled = format.disabled = busy; metadataPolicy.disabled = scope.disabled = incomplete.disabled = busy || smf;
    prepareClip.textContent = smf ? 'Prepare submitted MIDI1 file' : 'Prepare submitted MIDI2 Clip';
    saveClip.textContent = (prepared ? !!prepared.report.smf : smf) ? 'Save prepared MIDI1 file' : 'Save prepared MIDI2 Clip';
    cancelPreparation.disabled = !preparation; cancelPreparation.hidden = !preparation;
    relative.disabled = busy;
    prepareClip.disabled ||= state.accepting || !state.count || state.retainedSnapshots > 0; saveClip.disabled ||= !prepared; saveManifest.disabled ||= !prepared; discardClip.disabled ||= !prepared;
    declareTempo.disabled = busy || smf || metadataPolicy.value !== 'strict-original-context';
    initialTempo.disabled = declareTempo.disabled || !declareTempo.checked;
    const report = prepared?.report;
    clipStatus.textContent = report ? (priorSelection ? 'Previous settings · prepare again to apply changes. ' : '') +
      (report.smf ? 'Prepared SMF1 · ' : 'Prepared MIDI2 Clip · ') + report.packets + ' accepted SDK packets · ' + report.leadingMicroseconds + ' µs leading time · ' + report.initialChannelInventory.channels.length + ' observed channels · prior receiver state unknown · ' + report.sourceLinkage.linkedPackets + ' linked to physical intents · ' + report.sourceLinkage.unlinkedPackets + ' without an intent link · ' + (report.incomplete ? 'incomplete source explicitly selected' : 'closed observed note range') + ' · ' + report.scope + (report.group == null ? '' : ', group ' + (report.group + 1)) + ' · maximum timing projection error ' + report.quantization.maximumTimingErrorUs.toFixed(3) + 'µs · ' + report.exclusions.tempoPackets + ' tempo and ' + report.exclusions.meterPackets + ' meter packets omitted · ' + report.exclusions.setupOrUnsupportedPackets + ' setup/unsupported packets excluded · ' + report.relativeReplay +
      (report.smf ? ' · ' + report.smf.messages + ' MIDI1 messages · ' + report.smf.totalLosses + ' losses including ' + report.smf.omitted + ' omitted packets · ' + Object.keys(report.smf.lossCounts).join(', ') : '') :
      smf ? 'One group only. Pitch rounds to the nearest note. Unsupported controls are omitted. Overlapping addresses and incomplete note ranges are refused. Review the loss report.' : 'Prepare a standard MIDI2 Clip from this exact submitted source using the declared projection. Original SDK capture remains separate.';
  };
  const button = (text, action) => {
    const node = element('button', text); node.type = 'button'; controls.append(node); buttons.push(node);
    const handler = async () => {
      if (busy || disposed) return;
      busy = true;
      try { render(); await action(); }
      catch (error) { if (!disposed) onStatus(error.message); }
      finally { busy = false; render(); }
    };
    node.addEventListener('click', handler); removers.push(() => node.removeEventListener('click', handler)); return node;
  };
  const start = button('Start a native output recording', () => { routes.startOutputCapture(getGrant()); onStatus('Recording exact SDK observations for this native output. Existing voices make the opening boundary unknown.'); });
  const stop = button('Stop native output recording', () => { routes.stopOutputCapture(); onStatus('Native output recording stopped at the observation boundary. No future release was added to the recording.'); });
  const clear = button('Discard native output recording', () => { releasePrepared(); routes.outputCapture.clear(); });
  const save = button('Save exact native SDK capture', async () => {
    const lease = await routes.outputCapture.snapshot({ isCurrent: () => !disposed });
    try {
      if (disposed) return;
      download(nativeUmpCaptureBlob(lease.snapshot), 'application/octet-stream', 'lemmings-native-sdk-output.nativeump');
      onStatus('Saved exact SDK words, acceptance flags and native call intervals. This is an observation artifact, not a standards MIDI Clip.');
    } finally { lease.release(); }
  });
  const cancelPreparation = element('button', 'Cancel submitted file preparation');
  cancelPreparation.type = 'button';
  const cancel = () => preparation?.abort();
  cancelPreparation.addEventListener('click', cancel);
  removers.push(() => cancelPreparation.removeEventListener('click', cancel));
  const prepareClip = button('Prepare submitted MIDI2 Clip', async () => {
    const selected = selectionRevision, selectedGroup = getGroup(), captureId = routes.outputCapture.state().capture?.captureId;
    const controller = preparation = new AbortController(); preparingCapture = captureId;
    preparingGroup = scope.value === 'selected-group' ? selectedGroup : null;
    const current = () => !disposed && !controller.signal.aborted && selected === selectionRevision &&
      (preparingGroup === null || getGroup() === preparingGroup);
    const options = { format: format.value, placement: placement.value, sourceLayer: 'driver-submitted',
      timeProjection: 'native-SDK-call-start', metadataPolicy: metadataPolicy.value, scope: scope.value, group: selectedGroup,
      ...(metadataPolicy.value === 'strict-original-context' && declareTempo.checked ? { initialTempoBpm: Number(initialTempo.value) } : {}),
      allowIncomplete: incomplete.checked, allowBaselineDependentRelative: relative.checked };
    try {
      render();
      const artifact = await routes.exportSubmittedClip(options, { signal: controller.signal, current,
        onProgress: progress => { if (current()) clipStatus.textContent = 'Preparing submitted file · ' + progress.completedUnits + '/' + progress.totalUnits; } });
      if (!current() || artifact.report.captureId !== captureId || routes.outputCapture.state().capture?.captureId !== captureId) { artifact.release(); return; }
      try { releasePrepared(); } catch (error) { artifact.release(); throw error; }
      prepared = artifact; preparedRevision = selected;
      onStatus('Submitted recording prepared. Review its coverage, scope, timing and loss report before saving.');
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally { preparation = null; preparingGroup = null; preparingCapture = null; }
  });
  controls.append(cancelPreparation);
  const saveClip = button('Save prepared MIDI2 Clip', () => prepared.report.smf ? download(prepared.bytes, 'audio/midi', 'lemmings-native-submitted.mid') : download(prepared.bytes, 'application/octet-stream', 'lemmings-native-submitted.midi2'));
  const saveManifest = button('Save Clip attribution and loss report', () => download(prepared.manifestBytes, 'application/json', prepared.report.smf ? 'lemmings-native-submitted.mid.json' : 'lemmings-native-submitted.midi2.json'));
  const discardClip = button('Discard prepared Clip', releasePrepared);
  for (const node of [format, placement, metadataPolicy, scope, declareTempo, initialTempo, incomplete, relative]) { const handler = () => { selectionRevision++; preparation?.abort(); if (format.value === 'smf1') { scope.value = 'selected-group'; metadataPolicy.value = 'fixed-seconds-omit-tempo-meter'; incomplete.checked = false; } else if (metadataPolicy.value === 'strict-original-context') scope.value = 'selected-group'; render(); }; node.addEventListener('change', handler); removers.push(() => node.removeEventListener('change', handler)); }
  const unsubscribe = routes.outputCapture.subscribe(render); render();
  return Object.freeze({ render, dispose() { if (disposed) return; disposed = true; preparation?.abort(); releasePrepared(); unsubscribe(); for (const remove of removers) remove(); root.remove(); } });
}
