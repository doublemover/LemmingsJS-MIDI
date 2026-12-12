import { createOwnedResourceReservation } from '../resources/OwnedResourceReservation.js';

// Render the immutable compiled contract, never an inferred live voice count.
export function describeGraftAnatomy(contract, maximumVoices) {
  const graft = contract?.graft;
  if (!graft || graft.schema !== 'lemmings-instrument-graft/v1' || graft.ownerPolicy !== 'actor-voice') return null;
  const { exciterRef, bodyRef, observationRef, excitationCalibration: calibration, cost } = graft;
  const sealed = exciterRef.port === 'sealed-feedback-instrument-stereo-audio-output';
  const identity = ref => [ref.port, ref.revision, ref.contentHash || ref.assetHash].filter(Boolean).join(' · ');
  const voices = [maximumVoices, graft.maximumLogicalVoices].filter(value => Number.isSafeInteger(value) && value > 0);
  return Object.freeze({
    exciter: identity(exciterRef) + (sealed ? ' · sealed feedback core' : ''),
    body: identity(bodyRef) + ' · ' + bodyRef.modeCount + ' modes',
    pickup: identity(observationRef),
    calibration: calibration?.reference ? [calibration.reference,
      ...(Number.isFinite(calibration.energyBudget) ? ['energy cap ' + calibration.energyBudget] : []),
      ...(Number.isFinite(calibration.inputPeakBound) ? ['input peak bound ' + calibration.inputPeakBound] : []),
      calibration.acousticCalibration || 'acoustic calibration unverified'].join(' · ') : 'Calibration unknown. Prepare the exact source and body again.',
    ownership: ['One semantic onset per actor voice', 'one private body', (cost?.complexModalStatesPerVoice ?? cost?.outerComplexStatesPerVoice ?? bodyRef.modeCount * 2) + ' stereo modal states',
      voices.length ? 'up to ' + Math.min(...voices) + ' logical voices' : 'voice capacity unreported',
      'tail limit ' + graft.maximumTailSeconds + ' s', graft.transition, graft.templateRevision].join(' · ')
  });
}

let ordinal = 0;
export function createPreparedBodyAnatomyView({ document, getPlayback, resourceBudget = null } = {}) {
  const storage = createOwnedResourceReservation({ budget: resourceBudget, owner: 'prepared-anatomy-' + (++ordinal), kind: 'bounded-body-contact-slot-presentation', category: 'graphics', bytes: 262144 });
  const node = (tag, text) => { const value = document.createElement(tag); if (text != null) value.textContent = text; return value; };
  const element = node('details'), summary = node('summary', 'Shared body anatomy'), status = node('p'), selector = node('select'), slots = node('dl'), contacts = node('ul'), sources = node('ul'), refreshButton = node('button', 'Refresh body owners');
  selector.setAttribute('aria-label', 'Exact prepared body revision'); status.setAttribute('role', 'status'); refreshButton.type = 'button'; contacts.setAttribute('aria-label', 'Observed preparation owners'); sources.setAttribute('aria-label', 'Owned finite strike sources');
  let disposed = false, selected = null;
  const row = (title, text) => { slots.append(node('dt', title), node('dd', text)); };
  const refresh = () => {
    if (disposed) return;
    const snapshot = getPlayback()?.preparedBodyAnatomy?.(), inventory = snapshot?.surfaces, bodies = inventory?.bodies || [], bindings = inventory?.bindings || [];
    if (bodies.length > 8 || bindings.length > 32) { selected = null; selector.replaceChildren(); selector.disabled = true; status.textContent = 'The body inventory exceeds this bounded presentation. Inspect the owner diagnostics.'; slots.replaceChildren(); contacts.replaceChildren(); sources.replaceChildren(); return; }
    const previous = selector.value || selected;
    selected = previous; selector.replaceChildren();
    for (const body of bodies) { const option = node('option', (body.quarantined ? 'Unavailable · ' : body.active ? 'Current · ' : 'Retained · ') + body.surfaceId + ' · ' + body.bodyInstanceId.slice(0, 12)); option.value = body.bodyInstanceId; selector.append(option); }
    if (!bodies.some(body => body.bodyInstanceId === selected)) selected = bodies.find(body => body.active)?.bodyInstanceId || bodies[0]?.bodyInstanceId || null; if (selected) selector.value = selected;
    slots.replaceChildren(); contacts.replaceChildren(); sources.replaceChildren(); const body = bodies.find(body => body.bodyInstanceId === selected);
    if (!body) { const network = snapshot?.sceneNetwork; status.textContent = network ? network.bodyCount + ' anchored network bodies · ' + (network.active ? 'current route' : 'route unavailable') + '. Its actual bus exciter and sparse coupling are inspected in Shared bodies.' : 'No observed prepared surface is bound. Prepare and bind a skin or bar, or load Three Hands.'; selector.disabled = true; return; }
    selector.disabled = false; const held = bindings.filter(binding => binding.bodyInstanceId === body.bodyInstanceId), finite = snapshot.finiteSources?.bodySources?.find(row => row.bodyInstanceId === body.bodyInstanceId);
    status.textContent = (body.quarantined ? 'Unavailable body · ' : body.active ? 'Current body · ' : 'Retained body · ') + held.length + ' preparation owners. Preparation moves create zero new notes; processor application and audibility remain separate evidence.';
    const actors = new Set(held.map(binding => binding.actorId)).size;
    const spans = new Set(held.map(binding => binding.contactSpanId)).size;
    row('OWNERSHIP', (previous && previous !== selected ? 'Previous body retired. ' : '') +
      (body.active ? 'New contacts use this revision.' : 'Retained tail. New contacts use the current revision.') +
      ' · ' + actors + (actors === 1 ? ' contributing actor · ' : ' contributing actors · ') +
      spans + (spans === 1 ? ' contact span' : ' contact spans') + ' · route revision ' + body.ownerRouteRevision +
      ' · ' + body.heldContactPolicy + ' · execution ' + body.executionEpoch);
    if (inventory.blocked || body.quarantined) row('AVAILABILITY', inventory.blocked || 'Body quarantined. Prepare a new revision before performing.');
    row('EXCITER', body.preparationKinds?.includes('mode-loss') ? 'Actual owner-bus audio excites this shared bar. Source-note ownership is separate from the retained ringing body; support damping adds no strike.' : (finite?.semanticGates || 0) + ' semantic source gates · ' + (finite?.pendingExciters || 0) + ' owned finite forces awaiting completion. A source end does not clear shared body energy.');
    row('BODY', body.nodeId + ' · ' + body.processorRevision + ' · surface ' + body.surfaceId + '/r' + body.surfaceRevision + ' · map ' + body.surfaceMap.id + '/r' + body.surfaceMap.revision + (body.surfaceMap.geometryPolicy === 'fixed-authored-world-map' ? ' · fixed authored coordinate guide; origin topology r' : ' · bound topology r') + body.surfaceMap.boundTopologyRevision + '. Identity: ' + body.bodyInstanceId);
    row('TOUCH / LOSS', held.filter(binding => ['touch', 'mode-loss'].includes(binding.kind)).length + ' contact contributions. Each ends independently; existing contacts keep this exact body through replacement. Released damping changes future decay and restores no lost energy.');
    row('PICKUP', held.filter(binding => ['pickup-left', 'pickup-right'].includes(binding.kind)).length + ' observed pickup owners. Pickup position changes observation only. A released pickup keeps its last observation position.');
    for (const binding of held) contacts.append(node('li', 'Actor ' + binding.actorId + ' · ' + binding.contactSpanId + ' → ' + binding.kind + (binding.lossMaskId ? ' ' + binding.lossMaskId : '') + ' · ' + binding.preparationSlot + (binding.slot == null ? '' : ' / slot ' + binding.slot) + ' · map r' + binding.mapRevision + (binding.observedSurfaceRevision != null ? ' · observed contact surface r' + binding.observedSurfaceRevision : '') + (binding.position ? ' · normalized (' + binding.position.x01.toFixed(4) + ', ' + binding.position.y01.toFixed(4) + ')' : '') + (binding.amount01 != null ? ' · requested loss ' + binding.amount01 : '') + ' · observed tick ' + binding.sourceTick + ' · target frame ' + binding.targetFrame + '.'));
    if (!held.length) contacts.append(node('li', 'No current contact contribution is owned by this body.'));
    for (const source of finite?.sources || []) sources.append(node('li', 'Actor ' + source.actorId + ' · ' + source.intentId + ' · ' + source.sourceEventCount + ' source facts · target frame ' + source.targetFrame + (source.applicationFrame == null ? ' · processor application unconfirmed.' : ' · processor acknowledged frame ' + source.applicationFrame + '. Individual acoustic audibility remains unconfirmed.')));
    if (finite?.omittedSources) sources.append(node('li', finite.omittedSources + ' more owned sources omitted from this bounded list.'));
    if (!finite?.pendingExciters) sources.append(node('li', 'No finite force is pending. Stored body energy and tail completion are separate from this source inventory.'));
  };
  const select = () => { selected = selector.value; refresh(); }, toggle = () => { if (element.open) refresh(); };
  selector.addEventListener('change', select); refreshButton.addEventListener('click', refresh); element.addEventListener('toggle', toggle);
  element.append(summary, status, selector, refreshButton, slots, node('h4', 'Observed touch and pickup contacts'), contacts, node('h4', 'Finite strike ownership'), sources);
  return Object.freeze({ element, refresh, dispose() { if (disposed) return true; storage.release(); disposed = true; selector.removeEventListener('change', select); refreshButton.removeEventListener('click', refresh); element.removeEventListener('toggle', toggle); element.remove(); return true; } });
}
