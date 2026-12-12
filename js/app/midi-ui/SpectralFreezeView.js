import { createFreezeRecipe } from '../../midi/content/SpectralFreezeRecipes.js';
import { createProcgenRetirementScope } from '../procgen/ProcgenRetirement.js';

export function createSpectralFreezeView({ document, window, getPlayback, getLanes, saveRack, onStatus = () => {} }) {
  const listeners = [], retirement = createProcgenRetirementScope(); let disposed = false, pending = null, expected = null, committed = null, held = null, latched = false, revision = 0;
  const node = (tag, text) => { const result = document.createElement(tag); if (text != null) result.textContent = text; return result; };
  const listen = (target, event, callback) => { target.addEventListener(event, callback); listeners.push(() => target.removeEventListener(event, callback)); };
  const dialog = node('dialog'), title = node('h2', 'Glass Hold'), fields = node('div'), actions = node('div'), status = node('output');
  title.id = 'spectralFreezeTitle'; dialog.className = 'studio-dialog studio-echo-rack'; dialog.setAttribute('aria-labelledby', title.id); status.setAttribute('role', 'status');
  const say = value => { if (!disposed) { status.textContent = value; try { onStatus(value); } catch {} } };
  const select = label => { const wrapper = node('label', label), input = node('select'); input.setAttribute('aria-label', label); wrapper.append(input); fields.append(wrapper); return input; };
  const option = (input, value, text) => { const entry = node('option', text); entry.value = String(value); input.append(entry); };
  const recipe = select('Freeze recipe');
  for (const [id, name] of [['glass-hold', 'Glass Hold'], ['dust-loop', 'Dust Loop'], ['breath-imprint', 'Breath Imprint']]) option(recipe, id, name);
  const source = select('Digital source'), size = select('Analysis window'), audition = select('Audition');
  for (const n of [512, 1024, 2048]) option(size, n, n + ' frames'); size.value = '1024'; option(audition, 'blend', 'Immediate dry plus spectral return'); option(audition, 'wet', 'Spectral return only');
  const slider = (label, min, max, step, initial) => { const wrapper = node('label', label), input = node('input'); input.type = 'range'; input.min = min; input.max = max; input.step = step; input.value = initial; input.setAttribute('aria-label', label); wrapper.append(input); fields.append(wrapper); return input; };
  const blur = slider('BLUR', 0, 1, 0.01, 0.15), pitch = slider('Pitch ratio · prepare to apply', 0.5, 2, 0.01, 1), thaw = slider('THAW · seconds', 0.02, 2, 0.01, 0.25), mix = slider('Return level', 0, 0.25, 0.01, 0.15);
  const duration = slider('Window · milliseconds', 120, 600, 1, 320), scan = slider('SCAN · starting position', 0, 1, .01, .5);
  const controls = [recipe, source, size, duration, scan, audition, blur, pitch, thaw, mix];
  const showMode = () => {
    const spectral = recipe.value === 'glass-hold', breath = recipe.value === 'breath-imprint';
    size.parentElement.hidden = !spectral; duration.parentElement.hidden = scan.parentElement.hidden = spectral;
    duration.min = breath ? 80 : 120; duration.max = breath ? 240 : 600; duration.value = breath ? 160 : 320;
    audition.options[0].textContent = 'Immediate dry plus return'; audition.options[1].textContent = 'Return only';
    prepare.textContent = 'Prepare ' + recipe.selectedOptions[0].textContent;
  };
  const update = value => { if (!expected || value && !committed) throw new Error('Prepare the selected freeze recipe first.'); return getPlayback().updateEffectGraph('freeze', { hold01: value }, undefined, expected); };
  const release = (all = false) => { if (held == null && !(all && latched)) return; held = null; if (all) { latched = false; latch.setAttribute('aria-pressed', 'false'); } if (latched) return; try { update(0); say('Thaw requested. The existing return will fade.'); } catch (error) { if (error.code !== 'stale-effect-control') say(error.message); } };
  const button = (label, callback, busy = false) => { const value = node('button', label); value.type = 'button'; listen(value, 'click', async () => { if (disposed || pending && !busy) return; try { await callback(); } catch (error) { say(error.message); } }); actions.append(value); return value; };
  const prepare = button('Prepare Glass Hold', async () => {
    release(true); const playback = getPlayback(); if (!playback?.prepareEffectGraph) throw new Error('The physical audio owner is unavailable.');
    const model = createFreezeRecipe({ mode: recipe.value, windowMs: Number(duration.value), scan01: Number(scan.value), sourceBusId: source.value, fftSize: Number(size.value), blur01: Number(blur.value), pitchRatio: Number(pitch.value), thawSeconds: Number(thaw.value), wet01: Number(mix.value), wetOnly: audition.value === 'wet', revision: ++revision });
    const operation = { controller: new AbortController(), promise: null }; pending = operation; for (const input of controls) input.disabled = true;
    try { operation.promise = playback.prepareEffectGraph(model.graph, { signal: operation.controller.signal, isCurrent: () => !disposed && !operation.controller.signal.aborted && pending === operation && getPlayback() === playback });
      const state = await operation.promise; if (!disposed && pending === operation && !operation.controller.signal.aborted && getPlayback() === playback) { expected = { ownerRouteRevision: state.revision, graphDefinitionHash: state.activeGraph.hash }; committed = model; say('Warming the real source window. HOLD captures the next complete analysis window; inspect its receipt for the actual interval.'); }
    } finally { if (pending === operation) pending = null; for (const input of controls) input.disabled = false; }
  });
  showMode();
  listen(recipe, 'change', showMode);
  for (const input of controls) listen(input, 'input', () => {
    release(true);
    if (expected) say('Settings changed. Prepare again to capture from the selected source.');
    committed = null;
  });
  const hold = node('button', 'Hold current window'); hold.type = 'button'; actions.append(hold);
  const press = owner => { if (disposed || pending || held != null || latched) return; try { update(1); held = owner; say('Capture requested for the current digital source window.'); } catch (error) { say(error.message); } };
  listen(hold, 'pointerdown', event => { if (event.button !== 0) return; event.preventDefault(); hold.focus(); press(event.pointerId);
    if (held === event.pointerId) { try { hold.setPointerCapture?.(event.pointerId); } catch { release(); } } });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(hold, event, e => { if (held === e.pointerId) release(); });
  listen(hold, 'keydown', event => { if ([' ', 'Enter'].includes(event.key)) { event.preventDefault(); if (!event.repeat) press(event.key); } });
  listen(hold, 'keyup', event => { if ([' ', 'Enter'].includes(event.key)) { event.preventDefault(); if (held === event.key) release(); } });
  listen(window, 'blur', () => release()); listen(hold, 'blur', () => release());
  listen(document, 'visibilitychange', () => { if (document.hidden) release(); });
  const latch = button('Latch current window', () => { if (latched) { release(true); latch.setAttribute('aria-pressed', 'false'); return; } update(1); held = null; latched = true; latch.setAttribute('aria-pressed', 'true'); say('Latch owns this digital window for up to twelve seconds. Thaw, closing or Panic releases it.'); }); latch.setAttribute('aria-pressed', 'false');
  button('Thaw', () => { release(true); latch.setAttribute('aria-pressed', 'false'); });
  button('Inspect capture', () => {
    const inspection = getPlayback()?.inspectEffectGraph?.({ requestHealth: true }), graph = inspection?.activeGraph;
    if (!committed || !expected || graph?.hash !== expected.graphDefinitionHash) throw new Error('The prepared freeze route is no longer active.');
    const receipt = graph.processors.find(entry => entry.nodeId === 'freeze')?.health;
    const captured = receipt?.lastCapture;
    const sources = inspection.windowSources;
    if (sources && sources.serial === (captured?.serial ?? receipt?.captureSerial)) {
      const actors = sources.sources.slice(0, 4).map(row => 'Actor ' + (row.actorId ?? 'unknown') + ' · lane ' + (row.laneId ?? 'unknown'));
      const detail = sources.evidence === 'captured-silence' ? 'captured silence' : actors.length ?
        'Overlapping applied voices · ' + actors.join(' / ') + (sources.sources.length > 4 || sources.omitted ? ' · more voices' : '') :
        'No matching worklet onset observed';
      say(sources.sourceBusId + ' · ' + sources.tap + ' · ' + (receipt?.state || 'captured') + ' · frames ' +
        sources.startFrame + '–' + sources.endFrame + ' · ' + detail + '. Transient capture. Individual signal contributions are unmeasured.');
      return;
    }
    if (captured && !receipt.captureSerial) {
      say(committed.sourceBusId + ' · captured frames ' + captured.startFrame + '–' + captured.endFrame +
        (captured.capturedSilence ? ' · captured silence' : '') + ' · inspect again for current playback state.');
      return;
    }
    say(!receipt ? 'Awaiting the renderer receipt; inspect again after the next audio block.' : receipt.captureSerial ? committed.sourceBusId + ' · ' + receipt.state + ' · digital frames ' + receipt.captureStartFrame + '–' + receipt.captureEndFrame + (receipt.capturedSilence ? ' · captured silence' : '') + ' · transient material, not saved in the project' : receipt.state + ' · no window captured');
  });
  button('Save static defaults', () => { if (!committed) throw new Error('Prepare the recipe before saving.'); saveRack({ schema: 'lemmings-owner-effect-rack/v1', graph: committed.graph, bypass: 'active' }); say('Recipe defaults saved. Captured material expires on reload. Use master capture to retain the performed output.'); });
  button('Panic and neutral dry', () => { release(true); pending?.controller.abort(); if (expected) getPlayback()?.setEffectBypass?.('panic', expected); expected = committed = null; say('Owned freeze history cleared and the dry path restored.'); }, true);
  const suspend = () => { release(true); latch.setAttribute('aria-pressed', 'false'); pending?.controller.abort(); if (dialog.open) dialog.close(); };
  button('Close', suspend, true); listen(dialog, 'cancel', event => { event.preventDefault(); suspend(); });
  dialog.append(title, node('p', 'Freeze the selected local digital bus. The spectral return has a fixed analysis delay; the dry attacks remain immediate. Silence can be captured, and a missing source stays unavailable. No microphone or external MIDI audio is captured.'),
    node('p', 'Dust Loop overlaps grains from 120–600 ms of stereo history. Breath Imprint filters 80–240 ms of a captured source. SCAN sets the starting position. Change settings and Prepare again. Saved defaults omit captured material.'), fields, actions, status);
  (document.getElementById('procgenPresentationRoot') || document.body).append(dialog);
  return Object.freeze({ open() { if (disposed) return; const previous = source.value; source.replaceChildren(); option(source, 'owner', 'Physical owner · pre-fader'); for (const lane of getLanes()) option(source, 'lane:' + lane.id, lane.name || lane.id); if (Array.from(source.options || []).some(entry => entry.value === previous)) source.value = previous; if (!dialog.open) dialog.showModal(); }, suspend,
    dispose() { return retirement.retire([{ name: 'freeze-surface', run: async () => { suspend(); disposed = true; const operation = pending; await operation?.promise?.catch(() => {}); for (const remove of listeners) remove(); dialog.remove(); } }]); } });
}
