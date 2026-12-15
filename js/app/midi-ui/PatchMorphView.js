import { PATCH_MORPHS } from '../../midi/content/PatchMorph.js';

// This rail edits a draft until Preview or Hold is requested. The prepared
// transaction alone can commit. The current project remains the baseline.
export function createPatchMorphView({ document, window, preview, inputSource = () => null }) {
  const listeners = [];
  const on = (target, event, handle) => {
    target.addEventListener(event, handle);
    listeners.push(() => target.removeEventListener(event, handle));
  };
  const node = (tag, text = '') => { const el = document.createElement(tag); el.textContent = text; return el; };
  const button = (label, action) => {
    const control = node('button', label); control.type = 'button';
    if (action) on(control, 'click', action);
    return control;
  };
  let identity, laneId, draft = 0, operation = null, disposed = false, baseline = null;
  let binding = null, pendingInput = null, preparingInput = false, baselineControls = null;
  const element = node('details'), select = node('select'), rail = node('div'), track = node('input'), number = node('input');
  const summary = node('summary', 'MORPH · new notes only'), labels = [node('span'), node('span')], actions = node('div');
  const endpoints = node('output'), controls = node('div');
  endpoints.setAttribute('aria-label', 'Morph endpoint ownership');
  controls.className = 'studio-morph-values';
  controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', 'Morph macro contributions');
  const readings = Array.from({ length: 4 }, () => { const reading = node('span'); controls.append(reading); return reading; });
  const scope = node('p'), status = node('output'), pickup = node('output');
  pickup.setAttribute('aria-label', 'Morph controller pickup');
  element.className = 'studio-patch-morph'; rail.className = 'studio-live-morph-rail'; actions.className = 'studio-morph-commands';
  select.setAttribute('aria-label', 'Authored sound morph');
  status.setAttribute('aria-label', 'Sound morph status'); status.setAttribute('role', 'status');
  for (const pair of PATCH_MORPHS) {
    const option = node('option', pair.name); option.value = pair.id; select.append(option);
  }
  for (const [input, type, label] of [[track, 'range', 'Sound morph position'], [number, 'number', 'Numeric sound morph position']]) {
    input.type = type; input.min = '0'; input.max = '1'; input.step = '0.01'; input.setAttribute('aria-label', label);
  }
  const paint = () => {
    const pair = PATCH_MORPHS.find(row => row.id === select.value) || PATCH_MORPHS[0];
    const desired = pendingInput ?? draft, lease = operation?.lease;
    track.value = number.value = String(desired);
    track.setAttribute('aria-valuetext', desired.toFixed(2) + ' · ' + pair.name);
    const effective = lease?.morph, side = effective ? Number(effective.position >= 0.5) : -1;
    endpoints.textContent = effective ? 'New onsets use ' + (side ? 'B' : 'A') + ' at ' + effective.position.toFixed(2) +
      (pendingInput == null ? '' : ' · requested ' + desired.toFixed(2)) :
      operation ? 'Preparing ' + (draft < 0.5 ? 'A' : 'B') + ' · lane baseline remains active' : 'Lane baseline active';
    controls.hidden = !effective;
    readings.forEach((reading, index) => {
      const key = pair.macros[index], value = effective?.macros[key], manual = baselineControls?.[key];
      reading.textContent = effective ? key + ' ' + value.toFixed(2) + (manual == null ? '' : ' · saved ' + manual.toFixed(2)) : '';
    });
    learn.setAttribute('aria-pressed', String(!!binding));
    learn.textContent = binding ? 'Release morph CC' : 'Learn morph CC';
    pickup.textContent = !binding ? 'Controller off' : binding.controller == null ? 'Move one controller on the selected input.' :
      'Ch ' + binding.channel + ' · CC ' + binding.controller + (binding.caught ? ' · picked up' :
        ' · move through ' + draft.toFixed(2) + ' from ' + (binding.previous / 127).toFixed(2));
    labels.forEach((label, index) => {
      label.textContent = (index ? 'B · ' : 'A · ') + (lease?.endpointNames?.[index] || pair.endpoints[index]) + ' r' + pair.revisions[index];
      label.dataset.state = side === index ? 'selected' : lease ? 'definition' : operation ? 'preparing' : 'idle';
    });
    scope.textContent = pair.boundary + ' Four macro defaults move together. Preview affects future events only. Held notes keep their sound.';
    hold.setAttribute('aria-pressed', String(operation?.gesture != null));
    latch.setAttribute('aria-pressed', String(operation?.gesture === null && !operation.controllerInput && !!operation.lease));
    commit.disabled = !operation?.lease || operation.gesture !== null || pendingInput != null;
    restore.disabled = !operation;
    hold.disabled = !!operation && operation.gesture === null;
    latch.disabled = !!operation && (operation.gesture !== null || operation.controllerInput);
    if (operation?.lease) {
      const { morph, reference } = operation.lease;
      status.textContent = 'Preview · ' + morph.position.toFixed(2) + ' · ' + reference.definition.name + ' · r' + reference.revision + ' · ' +
        Object.entries(morph.macros).map(([key, value]) => key + ' ' + value.toFixed(2)).join(' · ');
    } else if (operation) status.textContent = 'Preparing both endpoint definitions and the selected renderer…';
    else status.textContent = 'Draft ' + draft.toFixed(2) + ' · lane unchanged';
  };
  const cancel = (retainInput = false) => {
    if (!retainInput) { binding = null; pendingInput = null; }
    const prior = operation; operation = null;
    prior?.controller.abort();
    if (!disposed) paint();
  };
  const change = value => {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      number.value = String(draft); status.textContent = 'Enter a position from 0 to 1.'; return;
    }
    if (operation && !operation.controllerInput) {
      pendingInput = value; paint();
      if (operation.lease) void drainInput();
    } else { draft = value; cancel(); }
  };
  const request = async (gesture, controllerInput = false) => {
    if (operation || disposed) return;
    if (!controllerInput) { binding = null; pendingInput = null; }
    const pending = { controller: new AbortController(), gesture, lease: null, controllerInput };
    operation = pending; paint();
    try {
      const result = await preview(laneId, select.value, draft, pending.controller.signal);
      if (operation !== pending || disposed || !result.isCurrent()) {
        if (operation === pending) cancel();
        return;
      }
      pending.lease = result; paint();
      if (pendingInput != null) void drainInput();
    } catch (error) {
      if (operation === pending) { cancel(); status.textContent = error.message; }
    }
  };
  const learn = button('Learn morph CC', () => {
    if (binding) { cancel(); return; }
    const source = inputSource();
    if (!source) { pickup.textContent = 'Select an input with Thru and other Learn actions off.'; return; }
    cancel();
    binding = { ...source, controller: null, caught: false, previous: null };
    paint();
  });
  // Keep at most one preparation and the latest requested position. Each
  // preview uses the same rollback and commit owner as the manual rail.
  const drainInput = async () => {
    if (preparingInput) return;
    preparingInput = true;
    try {
      while (pendingInput != null && !disposed) {
        const position = pendingInput, prior = operation;
        if (prior && !prior.lease) break;
        pendingInput = null;
        const controllerInput = prior?.controllerInput ?? !!binding, gesture = prior?.gesture ?? null;
        if (prior?.lease) {
          try {
            if (prior.lease.retarget(position)) { draft = position; paint(); continue; }
          } catch (error) { cancel(); status.textContent = error.message; break; }
        }
        // A topology crossing needs a new renderer. Return the previous
        // preview before asking the budget owner for a replacement.
        const owner = binding, generation = identity;
        cancel(true);
        if (disposed || binding !== owner || identity !== generation) break;
        draft = position;
        await request(gesture, controllerInput);
      }
    } finally { preparingInput = false; }
  };
  const observe = event => {
    if (!binding || disposed || !element.open || document.hidden || event.type !== 'cc' ||
        !Number.isInteger(event.channel) || event.channel < 1 || event.channel > 16 ||
        event.sourceRoute !== binding.id || event.connectionEpoch !== binding.epoch ||
        !Number.isInteger(event.value) || event.value < 0 || event.value > 127 ||
        !Number.isInteger(event.controller) || event.controller < 0 || event.controller >= 120) return;
    if (binding.controller == null) {
      binding.channel = event.channel; binding.controller = event.controller; binding.previous = event.value; paint(); return;
    }
    if (binding.controller !== event.controller || binding.channel !== event.channel) return;
    const target = draft * 127;
    binding.caught ||= Math.abs(event.value - target) <= 0.5 || (event.value - target) * (binding.previous - target) <= 0;
    binding.previous = event.value;
    if (!binding.caught) { paint(); return; }
    const position = Math.round(event.value * 100 / 127) / 100;
    if (position === (pendingInput ?? draft) && operation) return;
    pendingInput = position;
    if (preparingInput) { track.value = number.value = String(position); commit.disabled = true; }
    else void drainInput();
  };
  const disconnect = () => { if (binding) cancel(); };
  const hold = button('Hold preview'), latch = button('Latch preview', () => operation ? cancel() : request(null));
  const restore = button('Recall lane sound', () => {
    if (baseline) { select.value = baseline.id; draft = baseline.position; }
    cancel();
  });
  const commit = button('Commit morph', () => {
    const current = operation;
    if (!current?.lease || current.gesture !== null || pendingInput != null) return;
    operation = null; binding = null; pendingInput = null;
    try { current.lease.commit(); paint(); status.textContent = 'Morph committed · one sound edit'; }
    catch (error) { current.controller.abort(); paint(); status.textContent = error.message; }
  });
  const release = () => { if (operation?.gesture != null) cancel(); };
  on(hold, 'pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || operation) return;
    hold.setPointerCapture(event.pointerId); request(event.pointerId);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    on(hold, type, event => { if (event.pointerId === operation?.gesture) release(); });
  on(hold, 'keydown', event => {
    if ([' ', 'Enter'].includes(event.key)) { event.preventDefault(); if (!event.repeat) request(event.key); }
  });
  on(hold, 'keyup', event => { if (event.key === operation?.gesture) release(); });
  on(hold, 'blur', release); on(window, 'blur', () => { release(); disconnect(); });
  on(document, 'visibilitychange', () => { if (document.hidden) { release(); disconnect(); } });
  on(element, 'toggle', () => { if (!element.open) cancel(); });
  on(element, 'keydown', event => { if (event.key === 'Escape') cancel(); });
  on(track, 'input', () => change(track.valueAsNumber)); on(number, 'change', () => change(number.valueAsNumber));
  on(number, 'keydown', event => { if (event.key === 'Enter') { event.preventDefault(); number.blur(); } });
  on(select, 'change', () => { draft = 0; cancel(); });
  actions.append(button('A', () => change(0)), button('Midpoint', () => change(0.5)), button('B', () => change(1)),
    hold, latch, restore, commit, learn);
  rail.append(labels[0], track, labels[1], number, endpoints, controls, actions, pickup, status);
  element.append(summary, select, scope, rail);
  return { element, cancel, observe, disconnect, update(lane, documentId) {
    const next = JSON.stringify([documentId, lane.id, lane.instrumentRef?.definitionHash, lane.patchMorph, lane.instrumentControls]);
    if (identity !== next) {
      identity = next; laneId = lane.id; baseline = lane.patchMorph; baselineControls = lane.instrumentControls?.macros || null;
      select.value = baseline?.id || PATCH_MORPHS[0].id;
      draft = baseline?.position ?? 0; cancel();
    } else if (operation?.lease && !operation.lease.isCurrent()) cancel();
  }, dispose() { disposed = true; cancel(); for (const remove of listeners.splice(0)) remove(); element.remove(); } };
}
