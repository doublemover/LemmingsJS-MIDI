import { canonicalDataText } from '../../core/CanonicalData.js';
import { createResonatorMorphLiveOwner } from './ResonatorMorphLiveOwner.js';
import { createResonatorMorphReferenceOwner } from './ResonatorMorphReferenceOwner.js';
import { createResonatorMorphOwner } from './ResonatorMorphOwner.js';
import { readBrowserBuildResponse } from '../../runtime/BrowserGenerationService.js';
import { deliverArtifactToAnchor } from '../export/ExportArtifact.js';
import { createProcgenRetirementScope } from '../procgen/ProcgenRetirement.js';

const PROOF_SOURCE = new URL('../../../content/morphs/dry-bright-proof.json', import.meta.url);
const roles = ['excitation', 'pickupLeft', 'pickupRight'];
export function createResonatorMorphView({ document, window, audio, getPlayback = () => null, resourceBudget, jobs, getExecutionIdentity } = {}) {
  const listeners = [], rowListeners = [], endpointListeners = [], endpointControls = [], sourceInputs = [], retirement = createProcgenRetirementScope(), node = (tag, text) => { const value = document.createElement(tag); if (text != null) value.textContent = text; return value; };
  let disposed = false, lastCandidate = null, lastSources = '', anchors = [], selected = new Map(), busy = false, lastMapHash = '', referenceMessage = '';
  const root = node('details'); root.className = 'studio-seed-body studio-resonator-morph'; root.append(node('summary', 'MORPH MAP · reviewed named resonator correspondence'));
  const help = node('p', 'Choose two named modal endpoint JSON files or inspect the original dry/bright proof. Review pairs, unmatched modes and signed excitation/pickup sites. Prepare a next-onset map, explicit experimental paired-held body or separately owned endpoint blend. Live application uses the canonical audio owner; device behavior, physical state transfer and perceptual continuity remain unqualified.'), controls = node('div'), status = node('output'), endpoints = node('div'), table = node('div'), preview = node('pre'); controls.className = 'studio-seed-actions'; table.className = 'studio-morph-pair-table'; status.setAttribute('aria-live', 'polite');
  const listen = (element, event, handler, list = listeners) => { element.addEventListener(event, handler); list.push(() => element.removeEventListener(event, handler)); };
  const owner = createResonatorMorphOwner({ resourceBudget, jobs, onState: () => refresh() });
  const reference = createResonatorMorphReferenceOwner({ getSource: owner.referenceSource, audio, resourceBudget, jobs, getExecutionIdentity, onState: () => refresh() });
  const live = createResonatorMorphLiveOwner({ getSource: owner.referenceSource, getPlayback, resourceBudget, onState: () => refresh() });
  const say = message => { if (!disposed) status.textContent = message; };
  const run = operation => { if (busy || disposed) return; busy = true; refresh(); Promise.resolve().then(operation).catch(error => say(error.message)).finally(() => { busy = false; refresh(); }); };
  const button = (label, handler) => { const value = node('button', label); value.type = 'button'; listen(value, 'click', handler); controls.append(value); return value; };
  const sourceSettings = [];
  const files = [0, 1].map(index => {
    const name = index ? 'B' : 'A', label = node('label', 'Endpoint ' + name + ' source JSON'), input = node('input'), settings = node('details'), kind = node('select'), modeIds = node('input'), excitationId = node('input'), leftId = node('input'), rightId = node('input'), reference = node('input'), shapeFields = node('div'); input.type = 'file'; input.accept = 'application/json,.json'; input.setAttribute('aria-label', label.textContent); kind.setAttribute('aria-label', name + ' source format');
    for (const [value, text] of [['endpoint', 'Named endpoint JSON'], ['document', 'Derived endpoint with retained source'], ['fitted', 'Saved modal fit · signatures initially unknown'], ['shape', 'Solved foundry body · explicit signed sites']]) { const option = node('option', text); option.value = value; kind.append(option); }
    const field = (text, element, parent = settings) => { const label = node('label', text); element.setAttribute('aria-label', name + ' ' + text); label.append(element); parent.append(label); sourceInputs.push(element); };
    modeIds.type = 'text'; modeIds.maxLength = 2048; field('Mode IDs / solved indices · blank keeps all fit modes or the curated eight-mode shape tier', modeIds); reference.type = 'number'; reference.min = '0.000000000001'; reference.max = '1000000000000000000'; reference.step = 'any'; reference.value = '32'; for (const [text, element] of [['Excitation site ID', excitationId], ['Left pickup site ID', leftId], ['Right pickup site ID', rightId], ['Common coupling reference · use the same value for both shape endpoints', reference]]) field(text, element, shapeFields);
    const options = () => { const tokens = modeIds.value.split(',').map(value => value.trim()).filter(Boolean); return kind.value === 'shape' ? { ...(tokens.length ? { modeIndices: tokens.map(Number) } : {}), excitationSiteId: excitationId.value.trim(), pickupLeftSiteId: leftId.value.trim(), pickupRightSiteId: rightId.value.trim(), commonReference: Number(reference.value) } : kind.value === 'fitted' ? tokens.length ? { modeIds: tokens } : {} : {}; };
    const prepareSource = node('button', 'Prepare selected source'); prepareSource.type = 'button'; listen(prepareSource, 'click', () => { const file = input.files?.[0]; if (!file) { say('Choose a source JSON file first, or offer the prepared foundry body again with its selected tier.'); return; } run(async () => { if (kind.value === 'endpoint') await owner.importEndpoint(index, file); else await owner.importEndpointSource(index, file, { kind: kind.value, options: options() }); anchors = []; reviewed.checked = false; sites.checked = false; say('Source selection prepared; review signatures and correspondence.'); }); }); sourceInputs.push(prepareSource);
    const show = () => { settings.hidden = !['fitted', 'shape'].includes(kind.value); shapeFields.hidden = kind.value !== 'shape'; }; listen(kind, 'change', show); settings.prepend(node('summary', name + ' source projection settings')); settings.append(node('p', 'Choose exact source IDs. Solved projections retain their signs and use the stated common scale. Fitted amplitudes and phase do not supply independent interaction signatures. No endpoint normalization is performed.'), shapeFields); show(); const kindLabel = node('label', name + ' source format'); kindLabel.append(kind); label.append(input); controls.append(kindLabel, label, prepareSource, settings); sourceInputs.push(kind); sourceSettings[index] = { kind, options, modeIds, excitationId, leftId, rightId, reference, show };
    listen(input, 'change', () => { const file = input.files?.[0]; if (file) run(async () => { if (kind.value === 'endpoint') await owner.importEndpoint(index, file); else await owner.importEndpointSource(index, file, { kind: kind.value, options: options() }); anchors = []; reviewed.checked = false; sites.checked = false; say('Endpoint source prepared. Review exact modes, interaction signatures and correspondence before publication.'); }); }); return input;
  });
  const original = button('Load original dry / bright proof', () => run(async () => {
    const offered = await owner.importProof({ size: 65536, text: async signal => new TextDecoder('utf-8', { fatal: true }).decode(await readBrowserBuildResponse(await window.fetch(PROOF_SOURCE, { cache: 'force-cache', signal }), 65536, signal)) }); anchors = offered.anchors; sites.checked = false; reviewed.checked = false; say('Original four/six-mode endpoints loaded. Review site correspondence and mode pairs explicitly.');
  }));
  const siteLabel = node('label'), sites = node('input'); sites.type = 'checkbox'; siteLabel.append(sites, document.createTextNode(' Corresponding excitation and left/right pickup sites are intended across these endpoints'));
  const reviewLabel = node('label'), reviewed = node('input'); reviewed.type = 'checkbox'; reviewLabel.append(reviewed, document.createTextNode(' I reviewed the resolved pairs, unmatched modes, signed weights and endpoint sites'));
  const policyLabel = node('label', 'Map transition policy'), policy = node('select'); policy.setAttribute('aria-label', 'Reviewed map transition policy'); for (const [value, label] of [['next-onset-only', 'Next-onset parameters'], ['paired-synthetic-held', 'Experimental paired-held body'], ['prepared-dual-body-blend', 'Prepared blend · both endpoint bodies and tails']]) { const option = node('option', label); option.value = value; policy.append(option); } policyLabel.append(policy); controls.append(policyLabel);
  const siteMap = state => sites.checked ? Object.fromEntries(roles.map(role => [role, { a: state.endpoints[0].sites[role], b: state.endpoints[1].sites[role] }])) : {};
  const analyze = button('Analyze correspondence candidates', () => run(async () => { const state = owner.state(); reviewed.checked = false; await owner.analyze({ anchors, siteCorrespondence: siteMap(state) }); say('Candidate assignment ready. Ambiguity and missing signatures still require review.'); }));
  const resolve = button('Prepare reviewed map', () => run(async () => { if (!sites.checked || !reviewed.checked) throw new Error('Review the displayed pairs and explicit site correspondence before preparing the map.'); const state = owner.state(), pairs = [...selected].filter(([, bId]) => bId).map(([aId, bId]) => ({ aId, bId })); await owner.resolve({ pairs, siteCorrespondence: siteMap(state), reviewed: true, transitionPolicy: policy.value }); paintPreview(); say(owner.state().map.transitionPolicy === 'prepared-dual-body-blend' ? 'Reviewed two-body blend prepared. Both endpoint states and tails remain owned; audio qualification is pending.' : 'Reviewed map prepared. This is a parameter preview; audio/render qualification remains pending.'); }));
  const exportMap = button('Download reviewed map JSON', () => run(() => { const artifact = owner.prepareExport(), receipt = deliverArtifactToAnchor(artifact, { document, windowRef: window }); artifact.discard(); say(receipt.state === 'delivery-requested' ? 'Map download requested. Browser completion is unacknowledged; source endpoints remain unchanged.' : 'Map delivery: ' + receipt.state); }));
  const cancel = button('Cancel map preparation', () => owner.cancel()), uLabel = node('label', 'Parameter preview · MORPH'), u = node('input'); u.type = 'range'; u.min = '0'; u.max = '1'; u.step = '0.01'; u.value = '0.5'; u.setAttribute('aria-label', 'Reviewed map parameter preview position'); uLabel.append(u);
  const referenceControls = node('fieldset'), referenceLegend = node('legend', 'Body control reference · separate from a physical take'), referenceStatus = node('output'), referenceProgram = node('select'), referenceRate = node('select'); referenceControls.className = 'studio-morph-reference-controls'; referenceStatus.setAttribute('aria-live', 'polite'); referenceProgram.setAttribute('aria-label', 'Body control reference program'); referenceRate.setAttribute('aria-label', 'Body control reference sample rate');
  for (const [value, label] of [['endpoint-a-v1', 'Endpoint A · same finite forces'], ['endpoint-b-v1', 'Endpoint B · same finite forces'], ['held-out-and-back-v1', 'Paired body · out and back']]) { const option = node('option', label); option.value = value; referenceProgram.append(option); }
  for (const value of [44100, 48000, 96000]) { const option = node('option', value + ' Hz'); option.value = String(value); referenceRate.append(option); } referenceRate.value = '48000';
  const chosenReference = () => ({ program: referenceProgram.value, rate: Number(referenceRate.value) });
  const runReference = operation => { if (busy || disposed) return; busy = true; referenceMessage = ''; refresh(); Promise.resolve().then(operation).catch(error => { referenceMessage = error.message; }).finally(() => { busy = false; refresh(); }); };
  const referenceButton = (label, handler) => { const value = node('button', label); value.type = 'button'; listen(value, 'click', handler); return value; };
  const renderReference = referenceButton('Render body control reference', () => { const chosen = chosenReference(); runReference(() => reference.prepare(chosen.program, chosen.rate)); });
  const playReference = referenceButton('Play reference on Prelisten', () => { const chosen = chosenReference(); runReference(() => reference.play(chosen.program, chosen.rate)); });
  const stopReference = referenceButton('Stop Prelisten reference', () => { reference.stop(); });
  const cancelReference = referenceButton('Cancel reference render', () => reference.cancelPreparation());
  const exportReference = referenceButton('Download reference WAV', () => { const chosen = chosenReference(); runReference(() => { const artifact = reference.prepareExport(chosen.program, chosen.rate), receipt = deliverArtifactToAnchor(artifact, { document, windowRef: window }); artifact.discard(); referenceMessage = receipt.state === 'delivery-requested' ? 'Reference WAV download requested. Browser completion is unacknowledged.' : 'Reference delivery: ' + receipt.state; }); });
  referenceControls.append(referenceLegend, node('p', 'Two authored four-ms forces excite the reviewed body. Render prepares a hashed WAV; Play uses the existing isolated Prelisten route. No physical world or MIDI output is advanced. These experimental references have no listening or device qualification yet.'), referenceProgram, referenceRate, renderReference, cancelReference, playReference, stopReference, exportReference, referenceStatus);
  for (const input of [referenceProgram, referenceRate]) listen(input, 'change', refresh);
  const liveControls = node('fieldset'), liveStatus = node('output'), liveVoice = node('select'), livePosition = node('input'), liveDistance = node('select'); liveControls.className = 'studio-morph-reference-controls'; liveControls.append(node('legend', 'Live canonical body · experimental'));
  liveVoice.setAttribute('aria-label', 'Live morph motion owner'); livePosition.type = 'range'; livePosition.min = '0'; livePosition.max = '1'; livePosition.step = '0.005'; livePosition.value = '0'; livePosition.setAttribute('aria-label', 'Live manual MORPH'); liveDistance.setAttribute('aria-label', 'Morph route travel pixels');
  for (const distance of [128, 256, 512, 1024]) { const option = node('option', distance + ' real pixels · clamp at endpoints'); option.value = String(distance); liveDistance.append(option); } liveDistance.value = '256';
  const refreshVoices = () => { const selected = liveVoice.value, manual = node('option', 'Manual MORPH · existing owner audio sum'); manual.value = ''; liveVoice.replaceChildren(manual); for (const voice of getPlayback()?.travelEffectSources?.() || []) { const option = node('option', voice.voiceId + ' · generation ' + voice.generation); option.value = JSON.stringify([voice.voiceId, voice.generation]); liveVoice.append(option); } if ([...liveVoice.options].some(option => option.value === selected)) liveVoice.value = selected; };
  const liveButton = (label, operation, immediate = false) => { const element = node('button', label); element.type = 'button'; listen(element, 'click', () => { if (immediate) { try { operation(); } catch (caught) { say(caught.message); } } else run(operation); }); return element; };
  const refreshLive = liveButton('Refresh observed travel voices', refreshVoices), applyLive = liveButton('Prepare live reviewed body', async () => { const selected = liveVoice.value ? JSON.parse(liveVoice.value) : [null, null]; await live.prepare({ voiceId: selected[0], generation: selected[1], travelPixels: Number(liveDistance.value), morph01: Number(livePosition.value) }); }), cancelLive = liveButton('Cancel live preparation', () => live.cancel(), true), tailLive = liveButton('Neutral dry with morph tail', () => live.release('tail')), panicLive = liveButton('Panic live morph body', () => live.release('panic'));
  const rail = node('div'), ends = [node('span'), node('span')], numeric = node('input'), submitted = node('output');
  rail.className = 'studio-live-morph-rail'; rail.setAttribute('role', 'group'); rail.setAttribute('aria-label', 'Live body position');
  numeric.type = 'number'; numeric.min = '0'; numeric.max = '1'; numeric.step = '0.005';
  numeric.setAttribute('aria-label', 'Manual MORPH position');
  submitted.setAttribute('aria-label', 'Last submitted MORPH'); submitted.setAttribute('aria-live', 'off');
  let hold = null;
  const setPosition = value => {
    try { live.control(value); }
    catch (caught) { refresh(); liveStatus.textContent = caught.message; }
  };
  const jumps = [['A', 0], ['Center', 0.5], ['B', 1]].map(([label, value]) =>
    liveButton('Set ' + label, () => setPosition(value), true));
  const recall = liveButton('Recall baseline', () => live.recall(), true);
  const holdButton = node('button', 'Hold B'); holdButton.type = 'button'; holdButton.setAttribute('aria-pressed', 'false');
  const latch = node('button', 'Latch B'); latch.type = 'button'; latch.setAttribute('aria-pressed', 'false');
  let latched = null;
  const releaseHold = () => {
    const prior = hold; hold = null;
    if (prior) try { live.endHold(prior.token); } catch (caught) { liveStatus.textContent = caught.message; }
  };
  const startHold = pointer => {
    if (hold || holdButton.disabled) return;
    try {
      const token = live.hold(1);
      if (live.state().holding) hold = { token, pointer };
    } catch (caught) { liveStatus.textContent = caught.message; }
  };
  listen(holdButton, 'pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || hold) return;
    holdButton.setPointerCapture(event.pointerId); startHold(event.pointerId);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    listen(holdButton, type, event => { if (event.pointerId === hold?.pointer) releaseHold(); });
  listen(holdButton, 'keydown', event => {
    if (event.key === 'Escape') releaseHold();
    if (![' ', 'Enter'].includes(event.key)) return;
    event.preventDefault(); if (!event.repeat) startHold(event.key);
  });
  listen(holdButton, 'keyup', event => { if (hold?.pointer === event.key) releaseHold(); });
  listen(holdButton, 'blur', releaseHold); listen(window, 'blur', releaseHold);
  listen(document, 'visibilitychange', () => { if (document.hidden) releaseHold(); });
  listen(root, 'toggle', () => { if (!root.open) releaseHold(); });
  listen(latch, 'click', () => {
    const state = live.state();
    const prior = latched;
    latched = prior ? null : { expected: state.expected, position: state.position };
    try { live.control(prior ? prior.position : 1); }
    catch (caught) { latched = prior; refresh(); liveStatus.textContent = caught.message; }
  });
  listen(numeric, 'change', () => setPosition(numeric.valueAsNumber));
  listen(numeric, 'keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); numeric.blur(); }
    if (event.key === 'Escape') { event.preventDefault(); numeric.value = livePosition.value; numeric.blur(); }
  });
  listen(livePosition, 'input', () => setPosition(Number(livePosition.value)));
  const railButtons = node('div'); railButtons.className = 'studio-morph-commands';
  railButtons.append(...jumps, holdButton, latch, recall);
  rail.append(ends[0], livePosition, ends[1], numeric, railButtons, submitted);
  const paintRail = (state, current) => {
    const owned = current.active && current.currentSource && !current.routeBound;
    if (!owned || latched?.expected !== current.expected) latched = null;
    if (!current.holding) hold = null;
    for (const [index, field] of ends.entries()) {
      const endpoint = state.endpoints[index];
      field.textContent = (index ? 'B · ' : 'A · ') + (endpoint ? endpoint.id + ' r' + endpoint.revision : 'unavailable');
    }
    const disabled = !owned || current.preparing || lockedForEdit(state);
    holdButton.disabled = disabled || !!latched;
    holdButton.setAttribute('aria-pressed', String(current.holding));
    latch.disabled = disabled || current.holding;
    latch.setAttribute('aria-pressed', String(!!latched));
    for (const field of [livePosition, numeric, ...jumps, recall]) field.disabled = disabled || current.holding || !!latched;
    if (owned) {
      livePosition.value = String(current.position);
      if (document.activeElement !== numeric) numeric.value = String(current.position);
    } else numeric.value = '';
    const receipt = current.lastControl;
    submitted.textContent = !owned ? current.routeBound && current.active ? 'Travel owns the position' : 'Manual control unavailable' :
      'Baseline ' + current.baseline.toFixed(3) + ' · ' + (receipt ? 'Submitted ' + receipt.position.toFixed(3) +
        (receipt.targetFrame == null ? '' : ' at frame ' + receipt.targetFrame) +
        (receipt.appliedFrame == null ? ' · application unverified' : ' · applied at frame ' + receipt.appliedFrame) : 'Prepared position ' + current.position.toFixed(3));
  };
  const lockedForEdit = state => busy || state.active || state.unknownRetirement > 0;
  liveControls.append(node('p', 'Actual owner audio excites one reviewed body. Manual MORPH or one selected sustained voice’s committed signed travel changes retained modes. Route end freezes the body coordinate; canonical tails remain owned. Preparing a new map leaves the current body intact until explicit publication. Closing this panel leaves the canonical graph with its audio owner.'), liveVoice, liveDistance, refreshLive, applyLive, cancelLive, rail, tailLive, panicLive, liveStatus); refreshVoices();
  const paintPreview = () => { if (!owner.state().map) { preview.textContent = ''; return; } try { if (owner.state().map.transitionPolicy === 'prepared-dual-body-blend') { const b = Math.sin(Math.PI * Number(u.value) * 0.5) ** 2; preview.textContent = 'Prepared audio blend · two independent endpoint bodies/tails · A weight ' + (1 - b).toFixed(3) + ' / B weight ' + b.toFixed(3) + '. Mode parameters remain at their own endpoints. Both endpoint bodies remain owned during live application and control rendering.'; return; } const value = owner.preview(Number(u.value)); preview.textContent = 'Parameter preview only · u=' + value.u.toFixed(2) + '\n' + value.modes.map(mode => mode.id + ' · ' + mode.frequencyHz.toFixed(2) + ' Hz · amplitude T60 ' + mode.t60Seconds.toFixed(3) + ' s').join('\n'); } catch (error) { preview.textContent = error.message; } };
  listen(u, 'input', paintPreview);
  listen(policy, 'change', () => { reviewed.checked = false; owner.invalidateMap(); });
  listen(reviewed, 'change', () => { if (!reviewed.checked) owner.invalidateMap(); });
  listen(sites, 'change', () => { reviewed.checked = false; owner.invalidateMap(); });
  const draw = state => {
    for (const remove of rowListeners.splice(0)) remove(); table.replaceChildren(); selected = new Map(); const candidate = state.candidate;
    if (!candidate) return;
    selected = new Map(candidate.pairs.map(pair => [pair.aId, pair.bId])); const grid = node('table'), head = node('tr'); for (const text of ['Endpoint A', 'Resolved endpoint B', 'Confidence / alternatives']) head.append(node('th', text)); grid.append(head);
    for (const mode of state.endpoints[0].modes) {
      const row = node('tr'), choice = node('select'), cell = node('td'), pair = candidate.pairs.find(pair => pair.aId === mode.id), option = node('option', 'Unmatched · fade contribution'); option.value = ''; choice.append(option); choice.setAttribute('aria-label', 'Pair for mode ' + mode.id);
      for (const other of state.endpoints[1].modes) { const option = node('option', other.id + ' · ' + other.frequencyHz + ' Hz'); option.value = other.id; choice.append(option); } choice.value = selected.get(mode.id) || ''; cell.append(choice); row.append(node('td', mode.id + ' · ' + mode.frequencyHz + ' Hz / ' + mode.t60Seconds + ' s'), cell, node('td', (pair?.confidence || 'Unmatched candidate') + (pair?.alternatives?.length ? ' · ' + pair.alternatives.map(value => value.bId + ' cost ' + value.cost.toFixed(3)).join(', ') : ''))); grid.append(row);
      listen(choice, 'change', () => { selected.set(mode.id, choice.value); reviewed.checked = false; owner.invalidateMap(); }, rowListeners);
    }
    table.append(grid, node('p', 'Initially unmatched B modes: ' + (candidate.unmatchedBIds.join(', ') || 'none') + '. Changing pair choices recomputes the resolved unmatched set at preparation.'));
  };
  const drawEndpoints = state => {
    for (const remove of endpointListeners.splice(0)) remove(); endpointControls.length = 0; endpoints.replaceChildren();
    for (const [index, endpoint] of state.endpoints.entries()) if (endpoint) {
      const name = index ? 'B' : 'A', detail = node('details'), form = node('details'), grid = node('table'), review = node('input'), rows = [], boundary = state.sourceRevision, source = state.sourceDocuments[index]?.source; review.type = 'checkbox'; form.className = 'studio-morph-signatures';
      detail.append(node('summary', name + ' · ' + endpoint.id + ' · source ' + endpoint.sourceAssetHash.slice(0, 12)), node('pre', JSON.stringify({ sites: endpoint.sites, modes: endpoint.modes, sourceDeclaration: source ? { kind: source.kind, parentAssetHash: source.parentAssetHash, reference: source.reference, signatureMeaning: source.signatureMeaning } : 'Raw named endpoint; source declarations are not independently reverified here.' }, null, 2)));
      const heading = node('tr'); for (const text of ['Stable mode', 'Excitation', 'Left pickup', 'Right pickup']) heading.append(node('th', text)); grid.append(heading);
      const edited = () => { review.checked = false; reviewed.checked = false; owner.invalidateMap(); };
      for (const mode of endpoint.modes) { const row = node('tr'), weights = { id: mode.id }; row.append(node('th', mode.id));
        for (const role of roles) { const cell = node('td'), unknown = node('input'), value = node('input'), label = node('label', 'Unknown'); unknown.type = 'checkbox'; unknown.checked = mode[role] === null; value.type = 'number'; value.min = '-1'; value.max = '1'; value.step = '0.001'; value.value = String(mode[role] ?? 0); value.setAttribute('aria-label', name + ' ' + mode.id + ' ' + role + ' signed weight'); unknown.setAttribute('aria-label', name + ' ' + mode.id + ' ' + role + ' unknown'); label.append(unknown); cell.append(value, label); row.append(cell); weights[role] = { unknown, value }; listen(unknown, 'change', edited, endpointListeners); listen(value, 'input', edited, endpointListeners); endpointControls.push({ element: unknown, blocked: () => false }, { element: value, blocked: () => unknown.checked }); }
        rows.push(weights); grid.append(row);
      }
      const reviewLabel = node('label', ' I reviewed these signed common-reference values; each role must keep signed L1 at most one. No normalization is applied.'); reviewLabel.prepend(review); review.setAttribute('aria-label', name + ' authored signature review'); const preset = node('button', 'Author fixed ±1/8 synthetic couplings'), apply = node('button', 'Publish authored signature revision'), download = node('button', 'Download endpoint with retained source'); preset.type = apply.type = download.type = 'button';
      listen(preset, 'click', () => { if (endpoint.modes.length > 8) return; for (const [rowIndex, row] of rows.entries()) for (const role of roles) { row[role].unknown.checked = false; row[role].value.value = String(role === 'pickupRight' && rowIndex % 2 ? -0.125 : 0.125); } edited(); say('Fixed common-reference synthetic couplings entered. These are authored values, not inferred fit or physical signatures. Review before publishing.'); }, endpointListeners);
      listen(review, 'change', () => { apply.disabled = busy || owner.state().active || !review.checked; }, endpointListeners);
      listen(apply, 'click', () => run(async () => { if (!review.checked || owner.state().sourceRevision !== boundary) throw new Error('Review the current endpoint values before publishing a new signature revision.'); const weights = rows.map(row => Object.fromEntries([['id', row.id], ...roles.map(role => [role, row[role].unknown.checked ? null : row[role].value.value.trim() === '' ? NaN : Number(row[role].value.value)])])); await owner.authorSignatures(index, weights); anchors = []; reviewed.checked = false; say('Authored signatures published as a new endpoint source. Reanalyze and review the correspondence.'); }), endpointListeners);
      listen(download, 'click', () => run(() => { const artifact = owner.prepareEndpointExport(index), receipt = deliverArtifactToAnchor(artifact, { document, windowRef: window }); artifact.discard(); say('Endpoint ' + name + ' delivery: ' + receipt.state + '. Browser completion is unacknowledged.'); }), endpointListeners);
      endpointControls.push({ element: preset, blocked: () => endpoint.modes.length > 8 }, { element: review, blocked: () => false }, { element: apply, blocked: () => !review.checked }, { element: download, blocked: () => false }); form.append(node('summary', name + ' explicit excitation / pickup signature authoring'), node('p', 'Unknown weights remain unknown. Fitted spectral amplitude and phase are not physical interaction ports. Enter deliberate common-reference values for the synthetic renderer, then review this revision. Editing invalidates the draft map; the existing frozen live body remains owned.'), grid, preset, reviewLabel, apply); detail.append(form, download); endpoints.append(detail);
    }
  };
  function refresh() {
    if (disposed) return; const state = owner.state(), refs = reference.state(), mapHash = state.map?.hash || ''; if (mapHash !== lastMapHash) { lastMapHash = mapHash; reference.invalidate(); live.invalidate(); } const locked = lockedForEdit(state);
    for (const element of [...files, ...sourceInputs, original, analyze, resolve, exportMap]) element.disabled = locked; analyze.disabled ||= state.endpoints.some(value => !value); resolve.disabled ||= !state.candidate; exportMap.disabled ||= !state.map; cancel.disabled = !state.active; u.disabled = !state.map || locked;
    const liveState = live.state(); applyLive.disabled = locked || liveState.preparing || liveState.unknownRetirement > 0 || !['paired-synthetic-held', 'prepared-dual-body-blend'].includes(state.map?.transitionPolicy) || !getPlayback()?.prepareMorphEffect; cancelLive.disabled = !liveState.preparing; tailLive.disabled = panicLive.disabled = !liveState.active; liveVoice.disabled = liveDistance.disabled = refreshLive.disabled = locked || liveState.preparing;
    paintRail(state, liveState);
    liveStatus.textContent = liveState.error || (liveState.unknownRetirement ? 'Live preparation storage has unresolved retirement.' : liveState.preparing ? 'Preparing the exact reviewed body on the canonical owner…' : liveState.active ? !liveState.currentSource ? 'The old frozen body remains active. Prepare the new reviewed source before manual changes.' : liveState.bodyCount === 2 ? 'Prepared blend active · both endpoint bodies and tails are owned; ' + (liveState.routeBound ? 'observed signed travel owns readout weights.' : 'manual MORPH changes only audio weights.') : liveState.routeBound ? 'Observed signed travel owns live MORPH on the retained body.' : liveState.currentSource ? 'Prepared manual body. MORPH preserves retained synthetic state; listening qualification remains pending.' : 'The old frozen body remains active. Prepare the new reviewed source before manual changes.' : 'Prepare a reviewed paired-held map and enable physical audio before live application.');
    const sourceKey = String(state.sourceRevision);
    if (sourceKey !== lastSources) { lastSources = sourceKey; drawEndpoints(state); }
    for (const control of endpointControls) control.element.disabled = locked || control.blocked();
    if (state.candidate !== lastCandidate) { lastCandidate = state.candidate; draw(state); }
    const selectedReference = chosenReference(), readyReference = refs.references.find(value => value.program === selectedReference.program && value.sampleRate === selectedReference.rate), incompatibleReference = selectedReference.program === 'held-out-and-back-v1' && !['paired-synthetic-held', 'prepared-dual-body-blend'].includes(state.map?.transitionPolicy);
    renderReference.disabled = locked || refs.active || refs.unknownRetirement > 0 || !state.map || incompatibleReference; playReference.disabled = locked || refs.active || refs.unknownRetirement > 0 || !readyReference || !audio; exportReference.disabled = locked || refs.active || refs.unknownRetirement > 0 || !readyReference; stopReference.disabled = !refs.playing && refs.phase !== 'preparing-prelisten'; cancelReference.disabled = !refs.active;
    referenceStatus.textContent = referenceMessage || refs.error || (refs.unknownRetirement ? 'Reference retirement remains unresolved; its resources stay charged.' : refs.active ? 'Preparing the selected control reference…' : refs.phase === 'preparing-prelisten' ? 'Preparing the isolated Prelisten buffer…' : refs.phase === 'retiring-prelisten' ? 'Stopping Prelisten; resources remain charged until retirement.' : refs.playing ? 'Prepared control reference playing on Prelisten. Acoustic output is unacknowledged.' : readyReference ? 'Prepared reference · ' + selectedReference.rate + ' Hz · PCM identity retained. Listening remains unqualified.' : incompatibleReference ? 'Review paired-held or prepared-blend authority before rendering the moving control reference.' : 'Render the selected reference before Play or WAV export.');
    if (!state.map) preview.textContent = ''; if (state.error) say(state.error); else if (state.active) say(state.phase + '…');
  }
  const offerSource = async (index, kind, file, options = {}) => { if (disposed || busy) throw new Error('Finish the current morph operation before offering a source.'); await owner.importEndpointSource(index, file, { kind, options }); const fields = sourceSettings[index]; fields.kind.value = kind; fields.modeIds.value = (options.modeIds || options.modeIndices || []).join(', '); fields.excitationId.value = options.excitationSiteId || ''; fields.leftId.value = options.pickupLeftSiteId || ''; fields.rightId.value = options.pickupRightSiteId || ''; if (options.commonReference != null) fields.reference.value = String(options.commonReference); fields.show(); anchors = []; reviewed.checked = false; sites.checked = false; root.open = true; refresh(); root.scrollIntoView?.({ block: 'nearest' }); return owner.state(); };
  root.append(help, controls, siteLabel, reviewLabel, status, endpoints, table, uLabel, preview, referenceControls, liveControls); refresh();
  return Object.freeze({ element: root, offerEndpointFile: offerSource, offerEndpointSource(index, kind, source, options = {}) { return offerSource(index, kind, { size: 2 * 1048576, text: () => canonicalDataText(source, { maxBytes: 2 * 1048576, maxNodes: 131072 }).text }, options); }, state: () => Object.freeze({ ...owner.state(), reference: reference.state(), live: live.state() }), suspend() { releaseHold(); owner.cancel(); reference.suspend(); live.suspend(); }, dispose() { if (retirement.getReceipt()) return retirement.getReceipt(); disposed = true; const referenceProducer = reference.dispose(), liveProducer = live.dispose(); return retirement.retire([{ name: 'morph-owner', run: async () => { await liveProducer.completion; if (liveProducer.outcome !== 'complete') throw new Error('Live morph preparation retains unresolved ownership.'); await referenceProducer.completion; if (referenceProducer.outcome !== 'complete') throw new Error('Morph reference producers retain unresolved ownership.'); const producer = owner.dispose(); await producer.completion; if (producer.outcome !== 'complete') throw new Error('Morph endpoints or exports retain unresolved ownership.'); } }, { name: 'morph-view', run: () => { for (const remove of [...listeners.splice(0), ...rowListeners.splice(0), ...endpointListeners.splice(0)]) remove(); root.remove(); } }]); } });
}
