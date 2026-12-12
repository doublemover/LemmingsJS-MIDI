import { inspectSceneStationRehearsal } from './SceneStationPolicy.js';
import { createProcgenRetirementScope } from '../ProcgenRetirement.js';

export function createPerformanceSceneBrowser({ document, window, registry, loader, onApply = options => loader.apply(options), getDocumentIdentity = () => null, unavailableReason = null, getLiveScene = () => null, onSavedTakes = () => {}, keepPreparedOnClose = () => false, canTeachScene = () => false, onLesson = null, onCreateWorkshop = null, onCreatePreparedWorkshop = null, onCreateCircuitWorkshop = null, onCreateNursery = null, onCreateFoundry = null, onStatus = () => {} } = {}) {
  if (!document?.createElement || !registry?.page || !loader?.select || !loader?.state) throw new TypeError('The scene browser requires metadata pages and the existing candidate owner.');
  const listeners = [], rowListeners = [], retirement = createProcgenRetirementScope(); let selectionRevision = 0, disposed = false, selection = null, selectedManifest = null, page = null, offset = 0, opener = null, busy = false, dialogOwner = null, restoreFocus = null, assemblyController = null, assemblyWork = null;
  const node = (tag, text) => { const value = document.createElement(tag); if (text != null) value.textContent = text; return value; };
  const listen = (target, event, handler, rows = false) => { target.addEventListener(event, handler); (rows ? rowListeners : listeners).push(() => target.removeEventListener(event, handler)); };
  const dialog = node('dialog'), title = node('h2', 'Playable physical scores'), live = node('p'), qualification = node('p', 'Prepare builds a separate candidate; Load fresh replaces the world and sound and leaves transport paused. Rehearse renders six seconds of actual private-world traffic through the selected Prelisten route. CURRENT and NEXT stay unchanged. Rehearsal on live output is included in master capture; a separate-device cue is excluded. Render and listening qualification remain pending.');
  title.id = 'performanceSceneTitle'; dialog.className = 'studio-dialog studio-scene-browser'; dialog.setAttribute('aria-labelledby', title.id);
  const filters = node('div'), search = node('input'); search.type = 'search'; search.setAttribute('aria-label', 'Search physical scores'); filters.append(search);
  const select = (label, entries) => { const wrapper = node('label', label), input = node('select'); input.setAttribute('aria-label', label); for (const [value, text] of entries) { const option = node('option', text); option.value = value; input.append(option); } wrapper.append(input); filters.append(wrapper); return input; };
  const mechanism = select('Physical mechanism', [['', 'All mechanisms'], ...['crossing', 'work', 'flight', 'encounter', 'travel', 'contact', 'terrain', 'cooperation'].map(value => [value, value])]);
  const density = select('Density', [['', 'All densities'], ['sparse', 'Sparse'], ['medium', 'Medium'], ['dense', 'Dense']]);
  const lesson = select('Lesson level', [['', 'All lesson levels'], ...Array.from({ length: 6 }, (_, value) => [String(value), String(value)])]);
  const rows = node('div'), details = node('section'), paging = node('div'), actions = node('div'), status = node('output'); rows.setAttribute('role', 'listbox'); rows.setAttribute('aria-label', 'Scene versions'); details.setAttribute('aria-label', 'Selected physical score'); status.setAttribute('role', 'status');
  const say = text => { if (disposed) return; status.textContent = text; try { onStatus(text); } catch {} };
  const run = action => async () => { if (disposed || busy) return; const owner = dialogOwner, revision = selectionRevision; busy = true; refresh(); try { await action(); } catch (error) { if (owner === dialogOwner && revision === selectionRevision) say(error.message); } finally { busy = false; refresh(); const focus = restoreFocus; restoreFocus = null; focus?.(); } };
  const button = (parent, text, action) => { const value = node('button', text); value.type = 'button'; listen(value, 'click', action); parent.append(value); return value; };
  const chosen = row => selection?.id === row.id && selection?.version === row.version && selection?.hash === row.hash;
  const showDetails = () => {
    details.replaceChildren(); if (!selection) { details.append(node('p', 'No score selected.')); return; }
    details.append(node('h3', 'PREVIEW · ' + selection.title));
    if (!selectedManifest) { details.append(node('p', selection.reason || 'This scene version is inspectable but unsupported.')); return; }
    details.append(node('p', selectedManifest.description), node('p', selectedManifest.cost.lanes + ' lanes · at most ' + selectedManifest.cost.maximumVoices + ' authored voices · ' + selectedManifest.cost.sharedBodies + ' shared bodies. Actual source-pool admission is checked during preparation.'));
    const landmarks = node('ol');
    for (const landmark of selectedManifest.expectedLandmarks) landmarks.append(node('li', landmark.observationKind + ' · ' + landmark.sourceObjectId + ': ' + landmark.consequence + ' ' + landmark.help));
    details.append(landmarks);
    if (selectedManifest.physicalControls.length) { const controls = node('ul'); for (const control of selectedManifest.physicalControls) controls.append(node('li', control.label + ': ' + control.minimum + '–' + control.maximum + ' ' + control.unit + ' · ' + control.scope)); details.append(controls); }
    const requirements = node('details'), summary = node('summary', 'Source versions, required capabilities and credits'); requirements.append(summary);
    for (const requirement of selectedManifest.requirements.required) requirements.append(node('p', requirement.description + ' · ' + requirement.kind + '/' + requirement.id + ' r' + requirement.revision));
    requirements.append(node('p', selectedManifest.sourceVersion.id + ' r' + selectedManifest.sourceVersion.revision + ' · build ' + selectedManifest.sourceVersion.hash));
    for (const credit of selectedManifest.credits) requirements.append(node('p', credit.name + ' · ' + credit.role)); details.append(requirements);
  };
  const choose = row => {
    if (disposed) return;
    const revision = ++selectionRevision;
    selection = row; selectedManifest = null; status.textContent = '';
    try {
      if (row.supported) {
        const manifest = registry.resolve(row);
        loader.select(manifest);
        selectedManifest = manifest;
      }
    } catch (error) { say(error.message); }
    if (!selectedManifest) void loader.cancel().catch(error => { if (selectionRevision === revision) say(error.message); });
    for (const child of rows.children) child.setAttribute('aria-selected', child.dataset?.sceneKey === row.id + ':' + row.version ? 'true' : 'false');
    showDetails(); refresh();
  };
  const renderPage = () => {
    for (const remove of rowListeners.splice(0)) remove(); rows.replaceChildren();
    try { page = registry.page({ query: search.value, mechanism: mechanism.value || null, density: density.value || null, lessonLevel: lesson.value === '' ? null : Number(lesson.value), offset, limit: 24 }); }
    catch (error) {
      page = { rows: [], total: 0, nextOffset: null, failure: error.message };
    }
    if (!page.rows.length) { selectionRevision++; rows.append(node('p', page.failure || unavailableReason || 'No scenes match these filters.')); selection = selectedManifest = null; status.textContent = ''; void loader.cancel().catch(error => say(error.message)); showDetails(); }
    for (const row of page.rows) {
      const entry = node('button', row.title + (row.cost ? ' · ' + row.cost.lanes + ' lanes / ' + row.cost.maximumVoices + ' voice bound' : '') + ' · ' + (row.supported ? 'requirements unchecked' : 'unsupported version'));
      entry.type = 'button'; entry.setAttribute('role', 'option'); entry.setAttribute('aria-selected', chosen(row) ? 'true' : 'false'); entry.dataset.sceneKey = row.id + ':' + row.version;
      listen(entry, 'click', () => choose(row), true); rows.append(entry);
    }
    previous.disabled = offset === 0; next.disabled = page.nextOffset === null;
    pageLabel.textContent = page.total ? (offset + 1) + '–' + Math.min(offset + page.rows.length, page.total) + ' of ' + page.total : '0 scenes';
    if (page.rows.length && !page.rows.some(chosen)) choose(page.rows[0]); refresh();
  };
  const previous = button(paging, 'Previous scores', () => { offset = Math.max(0, offset - 24); renderPage(); });
  const pageLabel = node('output'); paging.append(pageLabel); const next = button(paging, 'Next scores', () => { if (page.nextOffset !== null) { offset = page.nextOffset; renderPage(); } });
  const assemble = async (create, query, message) => {
    await loader.cancel(); if (disposed || !dialogOwner) return; const owner = dialogOwner, sourceDocument = getDocumentIdentity(), controller = new AbortController(); assemblyController = controller;
    try { assemblyWork = create({ signal: controller.signal }); const row = await assemblyWork; controller.signal.throwIfAborted(); if (disposed || dialogOwner !== owner || getDocumentIdentity() !== sourceDocument || !row) return;
      search.value = query; mechanism.value = density.value = lesson.value = ''; offset = 0; choose(row); renderPage(); say(message);
    } finally { if (assemblyController === controller) assemblyController = assemblyWork = null; }
  };
  const nursery = typeof onCreateNursery === 'function' ? button(actions, 'Nursery · use selected finite body graft', run(() => assemble(onCreateNursery, 'Instrument Nursery', 'Three-route Nursery selected. Prepare verifies its exact source material; Load fresh remains a separate paused replacement.'))) : null;
  const workshop = typeof onCreateWorkshop === 'function' ? button(actions, 'Workshop · use selected tool graft', run(() => assemble(onCreateWorkshop, 'Tool transplant', 'Tool transplant variations assembled. Select dialogue, staggered or converging crew; Prepare verifies exact donor/body ancestry before a separate paused replacement.'))) : null;
  const circuitWorkshop = typeof onCreateCircuitWorkshop === 'function' ? button(actions, 'Workshop · use selected Circuit component kit', run(() => assemble(onCreateCircuitWorkshop, 'Circuit Workshop', 'Circuit Workshop scores assembled for available work benches and Switchyard routes. Prepare verifies the selected component kit before a separate paused replacement.'))) : null;
  const preparedWorkshop = typeof onCreatePreparedWorkshop === 'function' ? button(actions, 'Workshop · use selected muted/edge multisample', run(() => assemble(onCreatePreparedWorkshop, 'Prepared workshop', 'Prepared workshop variants assembled. Prepare verifies muted/edge source-rate PCM and the intact miner friction model before a separate paused replacement.'))) : null;
  const foundryTier = typeof onCreateFoundry === 'function' ? select('Pocket Foundry mode tier', [['8', '8 selected modes'], ['16', '16 selected modes'], ['32', '32 selected modes']]) : null;
  const foundry = typeof onCreateFoundry === 'function' ? button(actions, 'Pocket Foundry · prepare three shapes', run(async () => {
    await loader.cancel(); if (disposed || !dialogOwner) return; const owner = dialogOwner, sourceDocument = getDocumentIdentity(), controller = new AbortController(); assemblyController = controller;
    try { say('Preparing three original shape banks. The current world remains active.'); assemblyWork = onCreateFoundry({ modeCount: Number(foundryTier.value), signal: controller.signal }); const row = await assemblyWork;
      controller.signal.throwIfAborted(); if (disposed || dialogOwner !== owner || getDocumentIdentity() !== sourceDocument || !row) return;
      search.value = 'Pocket Foundry'; mechanism.value = density.value = lesson.value = ''; offset = 0; choose(row); renderPage(); say('Three original zones selected. Prepare fresh verifies their exact saved material; Load fresh remains a separate paused replacement.');
    } finally { if (assemblyController === controller) { assemblyController = assemblyWork = null; } }
  })) : null;
  const prepare = button(actions, 'Prepare fresh', run(async () => { if (!selectedManifest) return; const revision = selectionRevision, owner = dialogOwner; loader.select(selectedManifest); const result = await loader.prepare(); if (revision !== selectionRevision || owner !== dialogOwner) return; say(result.status === 'ready' ? 'Candidate ready. Inspect the changed scope, then use Load fresh.' : 'Required source or capabilities are unavailable. The live world remains active.'); }));
  const load = button(actions, 'Load fresh · stopped replacement', run(async () => {
    const owner = dialogOwner, scene = selectedManifest, sourceDocument = getDocumentIdentity(); let parked = false, acceptedDocument = sourceDocument;
    const current = () => !disposed && dialogOwner === owner && selectedManifest === scene && getDocumentIdentity() === acceptedDocument;
    try {
      const result = await onApply({ hostDialog: dialog, isCurrent: current, parkHost() { if (current() && dialog.open) { parked = true; dialog.close(); } } });
      if (result.status === 'committed' && result.documentIdentity != null) acceptedDocument = result.documentIdentity;
      if (current() && result.status !== 'unavailable') say(result.status === 'committed' ? 'Scene loaded paused. Enable local audio explicitly, then perform a real physical intervention.' : 'Scene replacement canceled.');
    } finally { if (current()) { if (parked && !dialog.open) dialog.showModal(); if (dialog.open) restoreFocus = () => { if (current() && dialog.open) (load.disabled ? closeButton : load).focus(); }; } }
  }));
  const rehearse = button(actions, 'Rehearse locally', run(() => loader.rehearse())); rehearse.disabled = true; rehearse.title = 'Enable browser audio and select a Prelisten route first. This creates a new private physical phrase, not a recording of CURRENT.';
  const stationRehearsal = button(actions, 'Rehearse with private work stations', run(() => loader.rehearse({ authoredStations: true }))); stationRehearsal.hidden = true; stationRehearsal.title = 'Explicitly arms one-shot skill stations only in the private rehearsal copy. CURRENT and NEXT feedback state is unchanged.';
  const learn = typeof onLesson === 'function' ? button(actions, 'Learn this physical cause', run(async () => { const scene = selectedManifest; if (!scene || !canTeachScene(scene)) return; await loader.cancel(); if (selectedManifest !== scene) return; if (dialog.open) dialog.close(); await onLesson(scene); })) : null;
  const stopRehearsal = button(actions, 'Stop rehearsal', async () => {
    const revision = selectionRevision, owner = dialogOwner;
    try {
      await loader.stopPreview();
      if (disposed || owner !== dialogOwner || revision !== selectionRevision || !dialog.open) return;
      const selected = rows.querySelector('[aria-selected="true"]');
      selected?.focus({ preventScroll: true });
    } catch (error) { if (owner === dialogOwner && revision === selectionRevision) say(error.message); }
  });
  button(actions, 'Cancel preparation', () => { selectionRevision++; status.textContent = ''; assemblyController?.abort(new Error('Scene assembly canceled.')); void loader.cancel().catch(error => say(error.message)); });
  button(actions, 'Open saved takes', run(async () => { await loader.cancel(); if (dialog.open) dialog.close(); await onSavedTakes(); }));
  const close = async () => { const target = opener; selectionRevision++; assemblyController?.abort(new Error('The scene browser closed.')); dialogOwner = null; if (dialog.open) dialog.close(); if (keepPreparedOnClose() && loader.state().canApply) await loader.stopPreview(); else await loader.cancel(); if (!dialogOwner && !disposed) target?.focus?.(); };
  const closeButton = button(actions, 'Close', () => { void close().catch(error => say(error.message)); }); listen(dialog, 'cancel', event => { event.preventDefault(); void close().catch(error => say(error.message)); });
  for (const input of [search, mechanism, density, lesson]) listen(input, input === search ? 'input' : 'change', () => { offset = 0; renderPage(); });
  listen(rows, 'keydown', event => { if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !page?.rows.length) return; event.preventDefault(); const at = page.rows.findIndex(chosen), index = event.key === 'Home' ? 0 : event.key === 'End' ? page.rows.length - 1 : Math.max(0, Math.min(page.rows.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1))); choose(page.rows[index]); rows.children[index]?.focus(); });
  function refresh() {
    if (disposed) return; const state = loader.state(), active = getLiveScene(); live.textContent = 'LIVE · ' + (active?.title || 'Current physical world');
    if (foundry) foundry.disabled = busy || state.retirementUnknown || state.disposed;
    if (foundryTier) foundryTier.disabled = busy;
    if (circuitWorkshop) circuitWorkshop.disabled = busy || state.retirementUnknown || state.disposed;
    if (preparedWorkshop) preparedWorkshop.disabled = busy || state.retirementUnknown || state.disposed;
    if (workshop) workshop.disabled = busy || state.retirementUnknown || state.disposed;
    if (nursery) nursery.disabled = busy || state.retirementUnknown || state.disposed;
    if (learn) learn.disabled = busy || !selectedManifest || !canTeachScene(selectedManifest);
    prepare.disabled = busy || !selectedManifest || state.retirementUnknown || state.disposed; load.disabled = busy || !selectedManifest || !state.prepared || state.phase !== 'ready' || !state.canApply;
    rehearse.disabled = busy || !selectedManifest || !state.previewAvailable || !state.canApply || !!state.preview; stationRehearsal.hidden = !inspectSceneStationRehearsal(selectedManifest).available; stationRehearsal.disabled = rehearse.disabled || stationRehearsal.hidden; stopRehearsal.disabled = !state.preview;
    if (!selectedManifest) return;
    if (state.error) status.textContent = state.error.message;
    else if (state.stoppingPreview) status.textContent = 'Stopping private rehearsal. Waiting for audio release.';
    else if (state.pending || ['world-source', 'world-assets', 'world-geometry', 'sound-assets', 'sound-compile', 'resource-admission'].includes(state.phase)) status.textContent = 'Preparing: ' + state.phase + '. Live world retained.';
    else if (state.preview) status.textContent = state.preview.state === 'preparing' ? 'Rehearsal: capturing a bounded checkpoint, simulating a private world and rendering its observed intents. CURRENT and NEXT stay unchanged.' : (state.preview.playing ? 'Playing private rehearsal' : 'Rehearsal ended') + ' · ' + state.preview.ticks + ' observed ticks · ' + (state.preview.cueIncludedInMasterCapture ? 'live output; included in master capture.' : 'separate-device cue; excluded from master capture.') + ' Stop rehearsal releases its prepared preview.';
    else if (state.phase === 'retiring') status.textContent = 'Releasing the prepared score.';
    else if (state.phase === 'idle' && status.textContent === 'Releasing the prepared score.') status.textContent = 'Preparation cleared. Prepare fresh to try again.';
    else if (state.prepared && !state.canApply) status.textContent = state.phase === 'committing' ? 'Loading the reviewed score.' : 'The source or output changed. Prepare this score again.';
    else if (state.prepared) status.textContent = 'Ready: replaces world, sound and physical mappings; transport will be paused. Local audio and recording are not enabled by the scene.';
    if (state.preview?.renderRate && state.preview.renderRate !== state.preview.outputRate)
      status.textContent += ' Cue rendered at ' + state.preview.renderRate + ' Hz. Browser output runs at ' + state.preview.outputRate + ' Hz.';
    if (state.preview?.spectrum) {
      const { bins, sources, onsetCount } = state.preview.spectrum;
      const levels = bins.map(bin => bin.hz + ' Hz ' + (bin.amplitude > 1e-8 ? (20 * Math.log10(bin.amplitude)).toFixed(1) : '<−160') + ' dBFS');
      status.textContent += ' Mid channel · 200 ms · ' + levels.join(' · ') + '. ' + onsetCount + ' physical starts. ' +
        sources.map(row => row.instrument + ' · actor ' + row.actorId + ' at tick ' + row.tick + ' · ' + row.eventId).join(' / ') +
        (sources.length < onsetCount ? ' …' : '') + '. Spectral products add no attacks.';
    }
    if (state.preview?.body?.kind === 'authored-cavity') status.textContent += ' Initial chamber targets: ' + state.preview.body.targetBindings.map(binding => binding.frequencyHz.toFixed(1) + ' Hz').join(' / ') + '. Geometry stays fixed in this private preview.';
    if (state.preview?.stations) status.textContent += ' Private stations: ' + state.preview.stations.requested + ' requested, ' + state.preview.stations.applied + ' applied, ' + state.preview.stations.rejected + ' rejected and ' + state.preview.stations.pendingAtPrefixEnd + ' pending at the prefix boundary. Live feedback state is unchanged.';
    const proof = state.prepared?.preflight;
    if (proof?.missingOptional.length) status.textContent += ' Optional unavailable: ' + proof.missingOptional.map(entry => entry.dependency.description).join(', ');
  }
  dialog.append(title, live, qualification, filters, rows, paging, details, actions, status); (document.getElementById('procgenPresentationRoot') || document.body).append(dialog);
  return Object.freeze({ open({ sceneId = null } = {}) { if (disposed) return;
    if (sceneId != null) { const requested = registry.findSupported({ id: sceneId }); if (!requested) throw new Error('The requested installed scene is unavailable.'); search.value = requested.title; mechanism.value = density.value = lesson.value = ''; offset = 0; }
    dialogOwner = {}; opener = document.activeElement; renderPage(); if (!dialog.open) dialog.showModal(); search.focus(); }, refresh, suspend: close,
  dispose() { return retirement.retire([{ name: 'scene-browser', run: async () => { disposed = true; assemblyController?.abort(new Error('The scene browser retired.')); try { await assemblyWork?.catch(() => {}); await loader.cancel(); } finally { for (const remove of [...rowListeners, ...listeners]) remove(); dialog.remove(); } } }]); } });
}
