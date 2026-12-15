import { actorEffectChannels, actorEffectStrength, createActorEffectVisualPreset } from '../ActorEffectVisualProfile.js';

// A visual binding can display one quantity while the renderer reports a
// whole instrument. Read one complete packet without combining actors,
// onsets, frame windows or superseded renderer revisions.
const instrumentNodes = new Set(['worklet-pluck.voice-output', 'worklet-choir.voice-output',
  'worklet-spectrum.voice-output', 'worklet-granular.voice-output']);
export function instrumentReadout(records, now) {
  let latest = null;
  for (const row of records) {
    if (!instrumentNodes.has(row.effectId) || row.sequence == null || row.windowLastFrame == null ||
        row.presentationMs > now + 50 || !Number.isFinite(row.validUntilMs)) continue;
    if (!latest || row.presentationMs > latest.presentationMs ||
        row.presentationMs === latest.presentationMs && row.sequence > latest.sequence) latest = row;
  }
  if (!latest) return '';
  const selected = records.filter(row => row.actorId === latest.actorId && row.voiceId === latest.voiceId &&
    row.onsetId === latest.onsetId && row.effectId === latest.effectId && row.effectRevision === latest.effectRevision &&
    row.sequence === latest.sequence && row.windowLastFrame === latest.windowLastFrame);
  if (selected.length !== 12 || selected.some(row => row.rejected || row.pending || row.bypassed && !row.tail || row.coverage !== 'complete' ||
      !['kernel-state', 'applied-parameter', 'measured'].includes(row.evidenceClass))) return 'Instrument data incomplete';
  if (selected.some(row => now > row.validUntilMs)) return 'Instrument data expired';
  const values = new Map(selected.map(row => [row.quantity, row.value]));
  const value = key => values.get(key);
  const number = (key, places = 2) => Number.isFinite(value(key)) ? String(Number(value(key).toFixed(places))) : '—';
  const hz = key => number(key, 1) + ' Hz';
  let summary;
  if (latest.effectId === 'worklet-pluck.voice-output') {
    summary = 'String · pick ' + number('initial-pluck-position') + ' · brightness ' + number('initial-excitation-brightness') +
      ' · effective T60 ' + number('effective-string-t60', 3) + ' s · loop gain ' + number('loop-gain', 5) +
      ' · lowpass mix ' + number('loop-lowpass-mix') + ' · body ' + number('body-readout-mix');
  } else if (latest.effectId === 'worklet-choir.voice-output') {
    summary = 'Choir · pitch ' + hz('frequency') + ' · formant frequency / state amplitude · ' +
      [1, 2, 3].map(band => 'F' + band + ' ' + hz('formant-' + band) + ' / ' + number('formant-' + band + '-state-activity', 5)).join(' · ');
  } else if (latest.effectId === 'worklet-granular.voice-output') {
    summary = 'Cloud · grains ' + number('active-grain-children') + '/' + number('admitted-grain-child-cap') +
      ' · requested ' + number('current-requested-grain-density') + '/s · admitted mean ' + number('mean-admitted-grain-density-since-onset') + '/s';
  } else {
    const mode = value('spectrum-mode');
    summary = (mode === 2 ? 'Circular · ' + number('distance-spectral-phase', 3) + ' cycles' :
      (mode === 1 ? 'Additive' : 'Wavetable') + ' · frame ' + number('prepared-frame')) +
      (mode === 0 ? ' · harmonic limit ' + number('prepared-harmonic-limit') : ' · active partials ' + number('last-active-partials')) +
      ' · support ' + number('partial-support-low', 1) + '–' + hz('partial-support-high') +
      (mode === 2 ? ' · center ' + hz('spectral-envelope-center') : ' · cutoff ' + hz('source-filter-cutoff'));
  }
  if (summary.includes('—')) return 'Instrument data incomplete';
  return summary + ' · frame ' + latest.windowLastFrame + (latest.tail ? ' · tail' : '') +
    (latest.muted ? ' · muted' : latest.muted == null ? ' · route unknown' : ' · before output mix');
}

export function createProcgenActorEffectInspector({ renderer, document, parent }) {
  const manager = renderer.actorEffects; if (!manager) return null;
  const listeners = [], element = (tag, text) => { const node = document.createElement(tag); if (text != null) node.textContent = text; return node; };
  const on = (target, type, handler) => { target.addEventListener(type, handler); listeners.push(() => target.removeEventListener?.(type, handler)); };
  const section = element('details'); section.className = 'studio-effect-look'; section.append(element('summary', 'EFFECT LOOK'));
  const status = element('p', 'Select an actor to inspect effect evidence.'), evidence = element('div'), controls = element('div'); controls.className = 'studio-effect-look-controls';
  const enabled = element('input'); enabled.type = 'checkbox'; enabled.setAttribute('aria-label', 'Enable actor effect visuals');
  const intensity = element('input'); intensity.type = 'range'; intensity.min = '0'; intensity.max = '1'; intensity.step = '0.05'; intensity.setAttribute('aria-label', 'Actor effect visual intensity');
  const source = element('select'); source.setAttribute('aria-label', 'Effect visual source');
  const preset = element('select'); preset.setAttribute('aria-label', 'Actor effect visual preset');
  for (const [id, label] of [['pitch-shimmer', 'Pitch shimmer'], ['breathing-body', 'Breathing body'], ['dub-wake', 'Dub wake'], ['resonant-shell', 'Resonant shell']]) { const option = element('option', label); option.value = id; preset.append(option); }
  const bindingIndex = element('select'); bindingIndex.setAttribute('aria-label', 'Visual binding');
  const mapping = element('select'); mapping.setAttribute('aria-label', 'Source quantity and visual channel');
  const add = element('button', 'Add binding'), remove = element('button', 'Remove binding');
  add.type = remove.type = 'button';
  const preview = element('input'); preview.type = 'range'; preview.min = '0'; preview.max = '100'; preview.value = '50';
  preview.setAttribute('aria-label', 'Synthetic source strength');
  const example = element('output'); example.className = 'studio-effect-example';
  const precedence = element('p'); precedence.className = 'studio-effect-precedence';
  const gain = element('input'); gain.type = 'number'; gain.min = '0'; gain.max = '4'; gain.step = '0.01'; gain.setAttribute('aria-label', 'Visual binding gain');
  const cap = element('input'); cap.type = 'number'; cap.min = '0'; cap.max = '3'; cap.step = '0.05'; cap.setAttribute('aria-label', 'Visual binding amplitude cap');
  const inputMin = element('input'); inputMin.type = 'number'; inputMin.min = '-16'; inputMin.max = '15'; inputMin.step = '0.01'; inputMin.setAttribute('aria-label', 'Visual source minimum');
  const inputMax = element('input'); inputMax.type = 'number'; inputMax.min = '-15'; inputMax.max = '16'; inputMax.step = '0.01'; inputMax.setAttribute('aria-label', 'Visual source maximum');
  const invert = element('input'); invert.type = 'checkbox'; invert.setAttribute('aria-label', 'Invert visual binding');
  const linked = element('input'); linked.type = 'checkbox'; linked.setAttribute('aria-label', 'Link qualified modulation axes');
  const curve = element('select'); curve.setAttribute('aria-label', 'Visual binding curve');
  for (const [id, name] of [['linear', 'Linear'], ['sqrt', 'Square root'], ['square', 'Square']]) {
    const option = element('option', name); option.value = id; curve.append(option);
  }
  const effective = element('p'); effective.className = 'studio-effect-effective';
  const feedback = element('p'); feedback.setAttribute('role', 'status');
  const apply = element('button', 'Apply look'); apply.type = 'button'; const reset = element('button', 'Reset look'); reset.type = 'button';
  const label = (text, control) => { const node = element('label', text); node.append(control); controls.append(node); };
  label('Visuals', enabled); label('Intensity', intensity); label('Source', source); label('Preset', preset); label('Quantity → channel', mapping); controls.append(add); label('Binding', bindingIndex); label('Exact gain', gain); label('Amplitude cap', cap); label('Source minimum', inputMin); label('Source maximum', inputMax); label('Curve', curve); label('Invert', invert); label('Link X/Y', linked); label('Synthetic strength', preview); controls.append(remove, apply, reset);
  const bindings = element('p'), policy = element('p', 'Presentation only. Live motion requires actor-owned applied samples; shared mix energy is not an actor measurement. Reduced motion keeps static accents.');
  const instrument = element('p'); instrument.className = 'studio-actor-instrument';
  instrument.setAttribute('aria-label', 'Applied instrument state');
  instrument.hidden = true;
  section.append(status, instrument, effective, precedence, controls, example, feedback, bindings, evidence, policy); parent.append(section);
  let mappingKey = '', editOwner = '', selected = null, sourcesKey = '', evidenceKey = '', bindingKey = '', disposed = false;
  const selectedProfile = () => manager.getProfile(selected?.actorId);
  const save = patch => {
    if (!selected || selected.actorId == null) return;
    if (selected.finalReason || manager.epoch?.generation !== selected.generation || manager.epoch?.worldId !== selected.worldId) {
      feedback.textContent = 'This actor is no longer available.'; return;
    }
    const result = patch === null ? manager.resetActorProfile(selected.actorId) :
      manager.setProfile({ ...selectedProfile(), ...patch }, { actorId: selected.actorId });
    feedback.textContent = result ? '' : 'The visual profile could not be retained. The previous look remains active.';
    if (result) renderer.render(false);
    refresh(selected);
  };
  const editBinding = patch => { const profile = selectedProfile(), index = Number(bindingIndex.value) || 0; if (!profile.bindings[index]) return; save({ bindings: profile.bindings.map((binding, position) => position === index ? { ...binding, ...patch } : binding) }); };
  const updateExample = () => {
    const binding = selected && selectedProfile().bindings[Number(bindingIndex.value) || 0];
    if (!binding) { example.textContent = ''; return; }
    const sourceValue = binding.inputMin + (binding.inputMax - binding.inputMin) * Number(preview.value) / 100;
    const amount = actorEffectStrength(binding, sourceValue) * selectedProfile().intensity;
    const output = ['x', 'y'].includes(binding.channel) ? Math.max(-binding.cap, Math.min(binding.cap, amount * 3)).toFixed(2) + ' px'
      : binding.channel === 'scale' ? (100 + Math.max(-4, Math.min(8, amount * binding.cap * 8))).toFixed(2) + '%'
        : (Math.min(binding.cap, Math.abs(amount)) * (binding.channel === 'trail' ? 0.2 : 1)).toFixed(3);
    example.textContent = 'Synthetic preview · input ' + sourceValue.toFixed(2) + ' → ' + binding.channel + ' ' + output + ' · before smoothing and motion limits';
  };
  on(preview, 'input', updateExample);
  on(source, 'change', () => refresh(selected));
  on(mapping, 'change', () => refresh(selected));
  on(add, 'click', () => {
    if (!selected || add.disabled || !mapping.value) return;
    const [quantity, channel] = JSON.parse(mapping.value), profile = selectedProfile();
    const added = { effectId: source.value, quantity, channel };
    save({ bindings: [...profile.bindings, added] });
    const index = selectedProfile().bindings.findIndex(item => item.channel === channel && item.quantity === quantity && item.effectId === added.effectId);
    if (index >= 0) { bindingIndex.value = String(index); refresh(selected); }
  });
  on(remove, 'click', () => {
    if (!selected || remove.disabled) return;
    save({ bindings: selectedProfile().bindings.filter((_, index) => index !== Number(bindingIndex.value)) });
  });
  on(bindingIndex, 'change', () => refresh(selected));
  on(curve, 'change', () => editBinding({ curve: curve.value }));
  on(invert, 'change', () => editBinding({ invert: invert.checked }));
  for (const [field, control] of Object.entries({ gain, cap, inputMin, inputMax })) on(control, 'change', () => {
    const value = Number(control.value);
    if (!control.value.trim() || !Number.isFinite(value) || value < Number(control.min) || value > Number(control.max) ||
        (control === inputMin || control === inputMax) && (!inputMin.value.trim() || !inputMax.value.trim() ||
          Number(inputMin.value) < -16 || Number(inputMin.value) > 15 || Number(inputMax.value) < -15 || Number(inputMax.value) > 16 ||
          Number(inputMin.value) >= Number(inputMax.value))) {
      control.setAttribute('aria-invalid', 'true');
      feedback.textContent = 'Use a value inside the displayed range and a maximum above the minimum. The previous mapping remains active.'; return;
    }
    control.removeAttribute('aria-invalid');
    if (control === inputMin || control === inputMax) {
      inputMin.removeAttribute('aria-invalid'); inputMax.removeAttribute('aria-invalid');
      editBinding({ inputMin: Number(inputMin.value), inputMax: Number(inputMax.value) });
    } else editBinding({ [field]: value });
  });
  on(linked, 'change', () => {
    if (!selected || linked.disabled) return;
    const profile = selectedProfile(), x = profile.bindings.find(binding => binding.channel === 'x');
    if (!x) return;
    const others = profile.bindings.filter(binding => binding.channel !== 'y' || binding.effectId !== x.effectId);
    save({ bindings: linked.checked ? [...others, { ...x, channel: 'y', quantity: 'y-modulation' }] : others });
  });
  on(enabled, 'change', () => save({ enabled: enabled.checked })); on(intensity, 'input', () => save({ intensity: Number(intensity.value) }));
  on(apply, 'click', () => { if (!selected || !source.value) return; let profile = createActorEffectVisualPreset(preset.value, source.value);
    if (preset.value === 'breathing-body') { const measured = [...(manager.mailboxes.get(selected.actorId)?.sources.values() || [])].find(record => record.effectId === source.value && ['rms', 'peak'].includes(record.quantity)); if (measured) profile = { ...profile, bindings: profile.bindings.map(binding => ({ ...binding, quantity: measured.quantity })) }; }
    save({ ...profile, enabled: enabled.checked, intensity: Number(intensity.value) }); });
  on(reset, 'click', () => save(null));
  const refresh = selection => {
    if (disposed) return; selected = selection?.kind === 'actor' ? selection : null;
    manager.setInspectedActor(selected?.actorId ?? null);
    const box = selected && !selected.finalReason && manager.epoch?.worldId === selected.worldId && manager.epoch.generation === selected.generation && manager.mailboxes.get(selected.actorId), records = box ? [...box.sources.values()] : [], identities = [...new Set(records.map(record => record.effectId))];
    const sourceKey = JSON.stringify(identities);
    if (sourceKey !== sourcesKey) { sourcesKey = sourceKey; const previous = source.value; while (source.firstChild) source.removeChild(source.firstChild); for (const id of identities) { const option = element('option', id); option.value = id; source.append(option); } if (identities.includes(previous)) source.value = previous; }
    if (!identities.length) source.value = '';
    const profile = selected ? selectedProfile() : manager.profile;
    const pairs = [...new Set(records.filter(record => record.effectId === source.value).map(record => record.quantity))]
      .flatMap(quantity => actorEffectChannels(quantity).map(channel => [quantity, channel]));
    const nextMappingKey = JSON.stringify([source.value, pairs]);
    if (mappingKey !== nextMappingKey) {
      mappingKey = nextMappingKey;
      const previous = mapping.value;
      while (mapping.firstChild) mapping.removeChild(mapping.firstChild);
      for (const pair of pairs) { const option = element('option', pair.join(' → ')); option.value = JSON.stringify(pair); mapping.append(option); }
      if (pairs.some(pair => JSON.stringify(pair) === previous)) mapping.value = previous;
    }
    const editable = !!selected && !selected.finalReason && manager.epoch?.generation === selected.generation && manager.epoch?.worldId === selected.worldId;
    const scope = selected && manager.profileScope(selected.actorId);
    precedence.textContent = selected ? 'Using ' + scope + ' look · actor overrides patch, then global. Edits affect this actor only.' : '';
    mapping.disabled = !editable || !pairs.length;
    add.disabled = mapping.disabled || profile.bindings.length >= 6 || profile.bindings.some(binding => binding.effectId === source.value && JSON.stringify([binding.quantity, binding.channel]) === mapping.value);
    enabled.checked = !!selected && profile.enabled; if (document.activeElement !== intensity) intensity.value = String(profile.intensity);
    for (const control of [source, preset, apply]) control.disabled = !editable || !identities.length;
    enabled.disabled = intensity.disabled = !editable;
    reset.disabled = !editable || scope !== 'actor';
    const now = renderer._effectPresentationMs ?? renderer.window.performance?.now?.() ?? 0, state = box ? manager.presented(selected.actorId) : null;
    const reading = section.open && records.length ? instrumentReadout(records, now) : '';
    if (instrument.textContent !== reading) { instrument.textContent = reading; instrument.hidden = !reading; }
    const effectiveText = state?.sources.length ? 'Displayed · X ' + state.x.toFixed(2) + ' px · Y ' + state.y.toFixed(2) +
      ' px · size ' + (100 * state.scale).toFixed(1) + '% · inner ' + state.inner.toFixed(2) + ' · outer ' + state.outer.toFixed(2) +
      ' · trails ' + state.trails.length : 'No displayed actor measurement.';
    const readout = manager.denseActors ? effectiveText + ' · Previous dense view showed ' + manager.staticMarkers +
      ' static marker requests among ' + manager.denseActors + ' actors with telemetry. Other actors are outside this count.' : effectiveText;
    if (effective.textContent !== readout) effective.textContent = readout;
    const described = state?.sources.length ? state.sources : records.map(record => ({ ...record, state: record.rejected ? 'rejected' : record.pending ? 'pending' : record.muted ? 'muted' : record.bypassed && !record.tail ? 'bypassed' : now > record.validUntilMs || now > record.presentationMs + profile.holdMs + profile.decayMs ? 'stale' : record.evidenceClass === 'configured-parameter' ? 'configured' : 'received; no active visual binding' }));
    const key = JSON.stringify(described.map(record => [record.effectId, record.quantity, record.value, record.units, record.evidenceClass, record.state, record.voiceId, record.onsetId, record.tapId, record.windowLastFrame]));
    if (key !== evidenceKey) {
      evidenceKey = key; while (evidence.firstChild) evidence.removeChild(evidence.firstChild);
      for (const record of described) evidence.append(element('p', `${record.effectId} · ${record.quantity}: ${record.value} ${record.units} · ${record.evidenceClass} · ${record.state} · voice ${record.voiceId} · onset ${record.onsetId} · tap ${record.tapId || record.tap || 'unknown'} · frames ${record.windowFirstFrame ?? '?'}–${record.windowLastFrame ?? '?'}`));
    }
    status.textContent = !selected ? 'Select an actor to inspect effect evidence.' : !manager.epoch || !manager.subscription ? 'Live effect telemetry is unavailable. No actor motion is inferred.' : !records.length ? 'No actor-owned effect samples. Configured output does not prove an audible effect.' : `${records.length} actor-owned source samples · ${state?.state || 'unknown'} · no acoustic receipt`;
    const nextBindingKey = JSON.stringify(profile.bindings.map(binding => [binding.effectId, binding.quantity, binding.channel]));
    if (bindingKey !== nextBindingKey) { bindingKey = nextBindingKey; while (bindingIndex.firstChild) bindingIndex.removeChild(bindingIndex.firstChild); profile.bindings.forEach((binding, index) => { const option = element('option', `${binding.channel} · ${binding.quantity} · ${binding.effectId}`); option.value = String(index); bindingIndex.append(option); }); }
    const currentBinding = profile.bindings[Number(bindingIndex.value) || 0];
    for (const control of [bindingIndex, gain, cap, inputMin, inputMax, invert, curve, preview, remove]) control.disabled = !editable || !currentBinding;
    const owner = JSON.stringify([selected?.worldId, selected?.generation, selected?.actorId, bindingIndex.value, currentBinding?.effectId, currentBinding?.quantity, currentBinding?.channel]);
    if (owner !== editOwner) {
      editOwner = owner;
      for (const control of [gain, cap, inputMin, inputMax]) control.removeAttribute('aria-invalid');
      feedback.textContent = '';
    }
    const maySync = control => document.activeElement !== control && control.getAttribute('aria-invalid') !== 'true';
    if (currentBinding) { curve.value = currentBinding.curve; if (maySync(gain)) gain.value = String(currentBinding.gain); if (maySync(cap)) cap.value = String(currentBinding.cap); if (maySync(inputMin)) inputMin.value = String(currentBinding.inputMin); if (maySync(inputMax)) inputMax.value = String(currentBinding.inputMax); invert.checked = currentBinding.invert; cap.max = ['x', 'y'].includes(currentBinding.channel) ? '3' : '1'; }
    const x = profile.bindings.find(binding => binding.channel === 'x'); linked.disabled = !selected || !x || !records.some(record => record.effectId === x.effectId && record.quantity === 'y-modulation' && ['measured', 'kernel-state'].includes(record.evidenceClass)); linked.checked = !!x && profile.bindings.some(binding => binding.channel === 'y' && binding.effectId === x.effectId);
    linked.disabled = !editable || !linked.checked && (linked.disabled || profile.bindings.length >= 6);
    updateExample();
    bindings.textContent = profile.bindings.length ? profile.bindings.map(binding => `${binding.effectId}/${binding.quantity} → ${binding.channel} (gain ${binding.gain}${binding.invert ? ', inverted' : ''})`).join('; ') : 'No visual bindings. Global defaults, patch defaults and deliberate actor overrides are supported by the profile API.';
  };
  on(section, 'toggle', () => refresh(selected));
  return { refresh, dispose() { if (disposed) return; disposed = true; manager.setInspectedActor(null); for (const stop of listeners) stop(); listeners.length = 0; section.remove?.(); if (section.parentNode) section.parentNode.removeChild(section); else section.parent?.removeChild(section); } };
}
