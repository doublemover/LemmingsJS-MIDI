import { createShapeFoundryOwner } from './ShapeFoundryOwner.js';
import { ORIGINAL_SHAPE_BODY_IDS } from '../../midi/content/OriginalShapeMeshes.js';
import { createProcgenRetirementScope } from '../procgen/ProcgenRetirement.js';

export function createShapeFoundryView({ document, audio, resourceBudget, jobs, getTargetIdentity, onApply, onOfferSharedBody, onOfferResonatorSource, onStatus = () => {} }) {
  const listeners = [], retirement = createProcgenRetirementScope(); let disposed = false, owner, preparedTarget = null, active = null, previousFocus = null;
  const node = (tag, text = '') => { const value = document.createElement(tag); value.textContent = text; return value; };
  const listen = (target, event, action) => { target.addEventListener(event, action); listeners.push(() => target.removeEventListener(event, action)); };
  const dialog = node('dialog'), title = node('h2', 'Pocket shape foundry'), fields = node('div'), actions = node('div'), status = node('output'), readiness = node('output'), details = node('pre');
  dialog.className = 'studio-dialog studio-echo-rack'; dialog.setAttribute('aria-label', 'Original shape body authoring'); status.setAttribute('role', 'status'); readiness.setAttribute('aria-label', 'Independent body compilation, audition and durability readiness'); details.setAttribute('aria-label', 'Actual geometry, solver, selected modes and qualification receipt');
  const field = (label, input) => { const wrapper = node('label', label); input.setAttribute('aria-label', label); wrapper.append(input); fields.append(wrapper); return input; };
  const select = (label, options) => { const input = field(label, node('select')); for (const [value, text] of options) { const option = node('option', text); option.value = String(value); input.append(option); } return input; };
  const shape = select('Original solid', ORIGINAL_SHAPE_BODY_IDS.map(id => [id, id.replaceAll('-', ' ')])), modes = select('Explicit mode budget', [8, 16, 32].map(value => [value, value + ' selected modes · unsupported tiers decline'])), rate = select('Prepared source rate', [44100, 48000, 96000].map(value => [value, value + ' Hz'])); rate.value = '48000';
  const duration = field('Finite body sample · seconds', node('input')); duration.type = 'number'; duration.min = '0.2'; duration.max = '4'; duration.step = '0.1'; duration.value = '2';
  const fieldKind = select('Shared pickup field', [['edge', 'Connected bar edge · invariant width'], ['surface', 'Solved bar top face · two coordinates']]);
  const lossKind = select('Shared touch loss', [['diagonal', 'Diagonal mode approximation'], ['point', 'Signed site velocity projection']]);
  const site = select('Explicit strike site', [['end', 'End'], ['shoulder', 'Shoulder'], ['corner', 'Corner']]);
  const pickupLeft = select('MORPH left solved pickup', []), pickupRight = select('MORPH right solved pickup', []), couplingReference = field('MORPH common coupling reference · same value across endpoints', node('input')); couplingReference.type = 'number'; couplingReference.min = '0.000000000001'; couplingReference.max = '1000000000000000000'; couplingReference.step = 'any'; couplingReference.value = '32'; let pickupAsset = null; const morphButtons = [];
  const config = () => ({ shapeId: shape.value, modeCount: Number(modes.value), sampleRate: Number(rate.value), seconds: Number(duration.value), fieldKind: fieldKind.value, lossKind: lossKind.value }), key = value => JSON.stringify(value), targetKey = () => key(getTargetIdentity());
  const say = text => { if (!disposed) { status.textContent = text; try { onStatus(text); } catch {} } };
  let prepareButton, auditionButton, saveButton, applyButton, refinementButton, sharedButton;
  const refresh = () => {
    if (disposed || !owner) return; const value = owner.state(), matching = key(value.config) === key(config()), targetMatches = preparedTarget === targetKey();
    readiness.textContent = 'Compiled ' + (value.compiledReady ? 'ready' : 'unavailable') + ' · isolated audition ' + (value.auditionReady ? 'complete' : 'pending') + ' · durable ' + (value.durable ? 'yes' : 'no') + (value.compiledReady && !matching ? ' · current draft differs from retained body' : '') + (value.compiledReady && !targetMatches ? ' · selected lane or document changed' : '');
    status.textContent = value.error || value.phase + (value.progress ? ' · ' + value.progress.completedUnits + '/' + value.progress.totalUnits : '');
    prepareButton.disabled = !!active || value.active; auditionButton.disabled = !!active || value.active || !value.compiledReady || !matching || !targetMatches; saveButton.disabled = !!active || value.active || !value.auditionReady; applyButton.disabled = !!active || value.active || !value.durable || !value.auditionReady || !matching || !targetMatches;
    refinementButton.disabled = !!active || value.active || !value.compiledReady || !matching || !targetMatches;
    sharedButton.disabled = !!active || value.active || !matching || !targetMatches || value.sharedBody?.state !== 'prepared' || typeof onOfferSharedBody !== 'function';
    for (const button of morphButtons) button.disabled = !!active || value.active || !matching || !targetMatches || !value.compiledReady || typeof onOfferResonatorSource !== 'function';
    pickupLeft.disabled = pickupRight.disabled = couplingReference.disabled = !!active || value.active || !value.compiledReady || !matching;
    if (value.overview?.assetHash !== pickupAsset) { pickupAsset = value.overview?.assetHash; const entries = value.overview?.pickupSites || []; for (const [index, input] of [pickupLeft, pickupRight].entries()) { const old = input.value; input.replaceChildren(); for (const entry of entries) { const option = node('option', entry.id + ' · vertex ' + entry.vertex); option.value = entry.id; input.append(option); } input.value = entries.some(entry => entry.id === old) ? old : entries[Math.min(index, entries.length - 1)]?.id || ''; } }
    if (value.sharedBody) readiness.textContent += ' · shared boundary ' + value.sharedBody.state + (value.sharedBody.reason ? ': ' + value.sharedBody.reason : '');
    if (value.refinement) {
      const { status, summary } = value.refinement;
      readiness.textContent += ' · low-mode mesh comparison ' + status.replaceAll('-', ' ') +
        ' · maximum frequency difference ' + (100 * summary.maximumRelativeFrequencyError).toFixed(1) +
        '% · minimum shape correlation ' + summary.minimumMac.toFixed(3) + ' · no automatic tier change';
    }
    if (value.overview) details.textContent = JSON.stringify({ ...value.overview, content: value.contract, sharedBoundary: value.sharedBody, meshRefinementComparison: value.refinement }, null, 2);
  };
  const run = action => () => { if (disposed || active) return; let work; try { work = action(); } catch (error) { say(error.message); return; } active = Promise.resolve(work).catch(error => say(error.message)).finally(() => { active = null; refresh(); }); refresh(); };
  const button = (label, action) => { const value = node('button', label); value.type = 'button'; listen(value, 'click', action); actions.append(value); return value; };
  prepareButton = button('Prepare original body', run(async () => {
    if (!duration.checkValidity()) throw new Error('Choose a finite body duration from 0.2 to 4 seconds.'); const snapshot = config(), target = targetKey();
    await owner.prepare(snapshot, { isCurrent: () => !disposed && key(config()) === key(snapshot) && targetKey() === target }); preparedTarget = target; say('Prepared the exact original body and selected sites. Algebraic convergence is recorded; physical mesh accuracy and listening remain unqualified.');
  }));
  auditionButton = button('Prelisten selected site', run(() => owner.audition(site.value, { isCurrent: () => preparedTarget === targetKey() })));
  sharedButton = button('Offer selected strike to shared bar boundary', () => { const model = owner.sharedMap(site.value); if (!model || preparedTarget !== targetKey()) throw new Error('Prepare the current original bar and choose its exact strike site first.'); suspend(); onOfferSharedBody(model); });
  for (const index of [0, 1]) morphButtons.push(button('Offer signed body to MORPH ' + (index ? 'B' : 'A'), run(async () => { const value = owner.state(); if (!value.compiledReady || preparedTarget !== targetKey() || key(value.config) !== key(config()) || !couplingReference.checkValidity()) throw new Error('Prepare the current exact body and choose solved sites with a valid common reference.'); const loan = owner.borrowEndpointSource(), options = { modeIndices: value.overview.tier.modeIndices, excitationSiteId: site.value, pickupLeftSiteId: pickupLeft.value, pickupRightSiteId: pickupRight.value, commonReference: Number(couplingReference.value) }; suspend(); try { await onOfferResonatorSource(index, loan.file, options); } finally { loan.release(); } })));
  saveButton = button('Save immutable instrument', run(() => owner.install()));
  refinementButton = button('Compare selected shape refinement', run(() => owner.compareRefinement({ isCurrent: () => preparedTarget === targetKey() && key(owner.state().config) === key(config()) })));
  applyButton = button('Apply to selected lane', run(async () => { await owner.apply({ isCurrent: () => preparedTarget === targetKey() && key(owner.state().config) === key(config()) }); preparedTarget = targetKey(); say('Applied the ordinary saved instrument through the lane Undo boundary. Physical routes are unchanged.'); }));
  button('Restore retained body settings', () => { const value = owner.state().config; if (!value) return; shape.value = value.shapeId; modes.value = String(value.modeCount); rate.value = String(value.sampleRate); duration.value = String(value.seconds); fieldKind.value = value.fieldKind || 'edge'; lossKind.value = value.lossKind || 'diagonal'; refresh(); });
  button('Cancel / stop prelisten', () => owner.stop());
  const suspend = () => { owner?.stop(); if (dialog.open) dialog.close(); previousFocus?.focus?.({ preventScroll: true }); };
  button('Close', suspend); listen(dialog, 'cancel', event => { event.preventDefault(); suspend(); });
  for (const input of [shape, modes, rate, duration, fieldKind, lossKind]) listen(input, 'change', () => { owner.stop(); refresh(); });
  dialog.append(title, node('p', 'Choose an original closed solid and prepare its selected modes off the audio thread. Meter scale, material assumptions, boundary conditions, signed sites and solver evidence are retained in the ordinary instrument pack. Changing the picture or painting terrain does not retune an active body.'),
    node('p', 'These coarse linear solids are experimental. Algebraic convergence does not establish mesh accuracy, physical material identity or perceptual quality. The comparison checks the same nested domain and eight low modes against declared frequency and shape tolerances. Degenerate subspaces remain inconclusive. This changes no sound, quality tier or saved pack. Site previews share one gain calibration. Playback keeps fixed body tuning and needs no native solver. The optional shared eight-mode bar boundary uses actual signed solved nodal displacements and one gain reference across sites. Edge mode holds width invariant. Top-face mode uses both coordinates with piecewise affine interpolation on its actual exposed Tet4 triangles; the second axis is not a duplicated row. Its pickup movement observes existing state without a strike. Touch loss explicitly chooses either the diagonal squared-site approximation or a signed rank-one modal-velocity projection. The latter dissipates a site projection in the declared normalized energy model and retains off-diagonal modal relationships. Neither option establishes a measured contact force or material response. Its audio excitation is not force-calibrated.'), fields, actions, readiness, status, details);
  (document.getElementById('procgenPresentationRoot') || document.body).append(dialog);
  try { owner = createShapeFoundryOwner({ audio, resourceBudget, jobs, onApply, onState: refresh }); } catch (error) { for (const remove of listeners) remove(); dialog.remove(); throw error; }
  return Object.freeze({ open() { if (disposed) return; previousFocus = document.activeElement; refresh(); if (!dialog.open) dialog.showModal(); }, suspend,
    dispose() { if (retirement.getReceipt()) return retirement.getReceipt(); suspend(); disposed = true; const receipt = owner.dispose(); return retirement.retire([{ name: 'shape-foundry-owner', run: () => receipt }, { name: 'shape-foundry-view', run: async () => { await receipt.completion; for (const remove of listeners) remove(); dialog.remove(); } }]); } });
}
