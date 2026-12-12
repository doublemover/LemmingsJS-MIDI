import { createActorEffectVisualPreset, normalizeActorEffectVisualProfile } from '../ActorEffectVisualProfile.js';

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
  label('Visuals', enabled); label('Intensity', intensity); label('Source', source); label('Preset', preset); label('Binding', bindingIndex); label('Exact gain', gain); label('Amplitude cap', cap); label('Source minimum', inputMin); label('Source maximum', inputMax); label('Curve', curve); label('Invert', invert); label('Link X/Y', linked); controls.append(apply, reset);
  const bindings = element('p'), policy = element('p', 'Presentation only. Live motion requires actor-owned applied samples; shared mix energy is not an actor measurement. Reduced motion keeps static accents.');
  section.append(status, effective, evidence, controls, feedback, bindings, policy); parent.append(section);
  let editOwner = '', selected = null, sourcesKey = '', evidenceKey = '', bindingKey = '', disposed = false;
  const selectedProfile = () => manager.getProfile(selected?.actorId);
  const save = patch => {
    if (!selected || selected.actorId == null) return;
    if (selected.finalReason || manager.epoch?.generation !== selected.generation || manager.epoch?.worldId !== selected.worldId) {
      feedback.textContent = 'This actor is no longer available.'; return;
    }
    const result = manager.setProfile({ ...selectedProfile(), ...patch }, { actorId: selected.actorId });
    feedback.textContent = result ? '' : 'The visual profile could not be retained. The previous look remains active.';
    if (result) renderer.render(false);
    refresh(selected);
  };
  const editBinding = patch => { const profile = selectedProfile(), index = Number(bindingIndex.value) || 0; if (!profile.bindings[index]) return; save({ bindings: profile.bindings.map((binding, position) => position === index ? { ...binding, ...patch } : binding) }); };
  on(bindingIndex, 'change', () => refresh(selected));
  on(curve, 'change', () => editBinding({ curve: curve.value }));
  on(invert, 'change', () => editBinding({ invert: invert.checked }));
  for (const [field, control] of Object.entries({ gain, cap, inputMin, inputMax })) on(control, 'change', () => {
    const value = Number(control.value);
    if (!control.value.trim() || !Number.isFinite(value) || value < Number(control.min) || value > Number(control.max) ||
        (control === inputMin || control === inputMax) && Number(inputMin.value) >= Number(inputMax.value)) {
      control.setAttribute('aria-invalid', 'true');
      feedback.textContent = 'Use a value inside the displayed range and a maximum above the minimum. The previous mapping remains active.'; return;
    }
    control.removeAttribute('aria-invalid'); editBinding({ [field]: value });
  });
  on(linked, 'change', () => { const profile = selectedProfile(), x = profile.bindings.find(binding => binding.channel === 'x'); if (!x) return; save({ bindings: linked.checked ? [...profile.bindings.filter(binding => binding.channel !== 'y'), { ...x, channel: 'y', quantity: 'y-modulation' }].slice(0, 6) : profile.bindings.filter(binding => binding.channel !== 'y') }); });
  on(enabled, 'change', () => save({ enabled: enabled.checked })); on(intensity, 'input', () => save({ intensity: Number(intensity.value) }));
  on(apply, 'click', () => { if (!selected || !source.value) return; let profile = createActorEffectVisualPreset(preset.value, source.value);
    if (preset.value === 'breathing-body') { const measured = [...(manager.mailboxes.get(selected.actorId)?.sources.values() || [])].find(record => record.effectId === source.value && ['rms', 'peak'].includes(record.quantity)); if (measured) profile = { ...profile, bindings: profile.bindings.map(binding => ({ ...binding, quantity: measured.quantity })) }; }
    save({ ...profile, enabled: enabled.checked, intensity: Number(intensity.value) }); });
  on(reset, 'click', () => save(normalizeActorEffectVisualProfile({ version: 1 })));
  const refresh = selection => {
    if (disposed) return; selected = selection?.kind === 'actor' ? selection : null;
    manager.setInspectedActor(selected?.actorId ?? null);
    const box = selected && manager.mailboxes.get(selected.actorId), records = box ? [...box.sources.values()] : [], identities = [...new Set(records.map(record => record.effectId))];
    const sourceKey = identities.join('|');
    if (sourceKey !== sourcesKey) { sourcesKey = sourceKey; while (source.firstChild) source.removeChild(source.firstChild); for (const id of identities) { const option = element('option', id); option.value = id; source.append(option); } }
    if (!identities.length) source.value = '';
    const profile = selected ? selectedProfile() : manager.profile;
    enabled.checked = !!selected && profile.enabled; if (document.activeElement !== intensity) intensity.value = String(profile.intensity);
    for (const control of [enabled, intensity, source, preset, apply, reset]) control.disabled = !selected || !identities.length;
    const now = renderer._effectPresentationMs ?? renderer.window.performance?.now?.() ?? 0, state = selected ? manager.presented(selected.actorId) : null;
    const effectiveText = state?.sources.length ? 'Displayed · X ' + state.x.toFixed(2) + ' px · Y ' + state.y.toFixed(2) +
      ' px · size ' + (100 * state.scale).toFixed(1) + '% · inner ' + state.inner.toFixed(2) + ' · outer ' + state.outer.toFixed(2) +
      ' · trails ' + state.trails.length : 'No displayed actor measurement.';
    if (effective.textContent !== effectiveText) effective.textContent = effectiveText;
    const described = state?.sources.length ? state.sources : records.map(record => ({ ...record, state: record.rejected ? 'rejected' : record.pending ? 'pending' : record.muted ? 'muted' : record.bypassed && !record.tail ? 'bypassed' : now > record.validUntilMs || now > record.presentationMs + profile.holdMs + profile.decayMs ? 'stale' : record.evidenceClass === 'configured-parameter' ? 'configured' : 'received; no active visual binding' }));
    const key = JSON.stringify(described.map(record => [record.effectId, record.quantity, record.value, record.units, record.evidenceClass, record.state, record.voiceId, record.onsetId, record.tapId, record.windowLastFrame]));
    if (key !== evidenceKey) {
      evidenceKey = key; while (evidence.firstChild) evidence.removeChild(evidence.firstChild);
      for (const record of described) evidence.append(element('p', `${record.effectId} · ${record.quantity}: ${record.value} ${record.units} · ${record.evidenceClass} · ${record.state} · voice ${record.voiceId} · onset ${record.onsetId} · tap ${record.tapId || record.tap || 'unknown'} · frames ${record.windowFirstFrame ?? '?'}–${record.windowLastFrame ?? '?'}`));
    }
    status.textContent = !selected ? 'Select an actor to inspect effect evidence.' : !manager.epoch || !manager.subscription ? 'Live effect telemetry is unavailable. No actor motion is inferred.' : !records.length ? 'No actor-owned effect samples. Configured output does not prove an audible effect.' : `${records.length} actor-owned source samples · ${state?.state || 'unknown'} · no acoustic receipt`;
    const nextBindingKey = profile.bindings.map(binding => `${binding.effectId}/${binding.quantity}:${binding.channel}`).join('|');
    if (bindingKey !== nextBindingKey) { bindingKey = nextBindingKey; while (bindingIndex.firstChild) bindingIndex.removeChild(bindingIndex.firstChild); profile.bindings.forEach((binding, index) => { const option = element('option', `${binding.channel} · ${binding.quantity}`); option.value = String(index); bindingIndex.append(option); }); }
    const currentBinding = profile.bindings[Number(bindingIndex.value) || 0];
    for (const control of [bindingIndex, gain, cap, inputMin, inputMax, invert, curve]) control.disabled = !selected || !currentBinding || !identities.length;
    const owner = JSON.stringify([selected?.actorId, bindingIndex.value, currentBinding?.effectId, currentBinding?.channel]);
    if (owner !== editOwner) {
      editOwner = owner;
      for (const control of [gain, cap, inputMin, inputMax]) control.removeAttribute('aria-invalid');
      feedback.textContent = '';
    }
    const maySync = control => document.activeElement !== control && control.getAttribute('aria-invalid') !== 'true';
    if (currentBinding) { curve.value = currentBinding.curve; if (maySync(gain)) gain.value = String(currentBinding.gain); if (maySync(cap)) cap.value = String(currentBinding.cap); if (maySync(inputMin)) inputMin.value = String(currentBinding.inputMin); if (maySync(inputMax)) inputMax.value = String(currentBinding.inputMax); invert.checked = currentBinding.invert; cap.max = ['x', 'y'].includes(currentBinding.channel) ? '3' : '1'; }
    const x = profile.bindings.find(binding => binding.channel === 'x'); linked.disabled = !selected || !x || !records.some(record => record.effectId === x.effectId && record.quantity === 'y-modulation' && ['measured', 'kernel-state'].includes(record.evidenceClass)); linked.checked = !!x && profile.bindings.some(binding => binding.channel === 'y' && binding.effectId === x.effectId);
    bindings.textContent = profile.bindings.length ? profile.bindings.map(binding => `${binding.effectId}/${binding.quantity} → ${binding.channel} (gain ${binding.gain}${binding.invert ? ', inverted' : ''})`).join('; ') : 'No visual bindings. Global defaults, patch defaults and deliberate actor overrides are supported by the profile API.';
  };
  return { refresh, dispose() { if (disposed) return; disposed = true; manager.setInspectedActor(null); for (const stop of listeners) stop(); listeners.length = 0; section.remove?.(); if (section.parentNode) section.parentNode.removeChild(section); else section.parent?.removeChild(section); } };
}
