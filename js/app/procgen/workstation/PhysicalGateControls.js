import { compareHarmonicPriority, createHarmonicFieldResolver } from './physical/HarmonicFields.js';
import { getPointerGestureArbiter } from '../../controls/PointerGestureArbiter.js';
import { procgenScreenToWorld, procgenWorldToScreen } from '../ProcgenPresentationSnapshot.js';
import { pickupEditSource, preparePickupEdit, previewPickupCrossings } from './PhysicalGateEdit.js';

export function createPhysicalGateControls({ renderer, document, parent, on, button, node, apply, paused }) {
  if (!apply || !document.createElementNS) return null;
  const canvas = renderer.canvas, arbiter = getPointerGestureArbiter(document), host = renderer.presentation;
  const section = node('fieldset', null, 'studio-gate-controls'), message = node('p', 'Pause to edit. Gate previews are silent.');
  message.setAttribute('role', 'status');
  const group = new Set(), fields = new Set();
  let movement = null, source = null, selection = null, placing = false, drag = null, draft = null, pending = false, disposed = false;
  const field = (name, value, values = null) => {
    const label = node('label', name), input = node(values ? 'select' : 'input');
    if (values) for (const [key, text] of values) { const option = node('option', text); option.value = key; input.append(option); }
    else { input.type = 'number'; input.step = 'any'; }
    input.value = value; label.append(input); section.append(label); return input;
  };
  section.append(node('legend', 'Gates · world pixels'));
  const members = node('p', 'No gates selected');
  const overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  overlay.setAttribute('aria-hidden', 'true'); overlay.classList.add('studio-gate-ghost'); overlay.hidden = true;
  parent.append(section);
  const removeGhost = () => { overlay.replaceChildren(); overlay.remove(); };
  const display = (plan, snapshot) => {
    removeGhost();
    if (!snapshot || !host.valid(snapshot)) return;
    const { rect } = snapshot;
    Object.assign(overlay.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' });
    overlay.setAttribute('viewBox', '0 0 ' + rect.width + ' ' + rect.height);
    for (const { after } of plan.changes) {
      const bounds = after.geometry.bounds;
      const points = after.geometry.points || [{ x: bounds.x1, y: bounds.y1 }, { x: bounds.x2, y: bounds.y1 },
        { x: bounds.x2, y: bounds.y2 }, { x: bounds.x1, y: bounds.y2 }, { x: bounds.x1, y: bounds.y1 }];
      for (const row of snapshot.rows) {
        if (after.laneScope && !after.laneScope.includes(row.lane)) continue;
        const line = document.createElementNS(overlay.namespaceURI, 'polyline');
        const path = points.map(p => procgenWorldToScreen(snapshot, p.x, p.y, row.lane, { clip: false }));
        const top = row.destinationY / snapshot.logicalSize.height * rect.height;
        const bottom = (row.destinationY + row.destinationHeight) / snapshot.logicalSize.height * rect.height;
        line.style.clipPath = 'inset(' + top + 'px 0 ' + (rect.height - bottom) + 'px 0)';
        line.setAttribute('points', path.map(p => (p.x - rect.left) + ',' + (p.y - rect.top)).join(' '));
        overlay.append(line);
      }
    }
    overlay.hidden = false; document.body.append(overlay);
  };
  let previewPlan = null, previewRevision = null;
  const resetPreview = () => { draft = previewPlan = previewRevision = null; removeGhost(); commit.disabled = true; };
  const clear = (reason = 'Gate draft canceled.') => {
    const gesture = drag; drag = null; gesture?.lease.cancel('cancel');
    changes?.disconnect(); resetPreview(); group.clear(); fields.clear(); anchor = null; source = null; placing = false; draw.setAttribute('aria-pressed', 'false');
    x.value = y.value = '0'; length.value = '16'; pitch.value = direction.value = bypass.value = '';
    root.value = priority.value = width.value = ''; pitchMode.value = 'set';
    members.textContent = 'No gates selected'; message.textContent = reason; updateMembers();
  };
  const current = () => pickupEditSource(renderer.world);
  const valid = () => source && Object.entries(current()).every(([key, value]) => source[key] === value);
  const start = () => {
    if (pending || disposed || !paused()) throw new Error('Pause the live transport and finish recording first.');
    if (source && !valid()) { clear(); throw new Error('The world changed. Select the gates again.'); }
    source ||= current(); watchPanel();
  };
  const safe = action => async () => {
    try { await action(); }
    catch (error) { if (!disposed) { resetPreview(); message.textContent = error.message; } }
  };
  const draw = button('Gate · place wire', safe(() => {
    clear(); start(); placing = true; draw.setAttribute('aria-pressed', 'true');
    members.textContent = 'New vertical gate · X and Y are absolute world pixels';
    message.textContent = 'Click the world or drag a vertical wire. Preview and press Enter to commit.';
  }));
  const add = button('Add selected gate', safe(() => {
    if (placing) clear();
    start();
    if (selection?.kind !== 'gate' || !selection.objectId) throw new Error('Select a gate in the world or the entity list.');
    if (group.size + fields.size >= 64 && !group.has(selection.objectId)) throw new Error('Select at most 64 gates together.');
    group.add(selection.objectId); resetPreview(); updateMembers();
    const gates = renderer.world.physicalAuthoring.graph.pickups.filter(gate => group.has(gate.id));
    const pitches = new Set(gates.map(gate => gate.pitchMap.baseCents));
    members.textContent = gates.length + ' gates · ' + (pitches.size === 1 ? [...pitches][0] + ' cents' : 'mixed pitch') +
      ' · X and Y are offsets · ' + [...group].join(', ');
    if (fields.size) describe();
    message.textContent = 'Blank fields preserve each original value. Movement changes space only.';
  }));
  add.disabled = true; section.append(draw, add, members);
  const listing = node('details'), summary = node('summary', 'Choose gates and fields across lanes'), list = node('div');
  const pager = node('div', null, 'studio-world-actions'), count = node('span');
  let page = 0, anchor = null, inventory = [], listedGraph = null;
  const pageSize = 16, chosen = row => row.kind === 'gate' ? group : fields;
  const describe = () => {
    const selected = inventory.filter(row => chosen(row).has(row.item.id));
    const pitches = new Set(selected.filter(row => row.kind === 'gate').map(row => row.item.pitchMap.baseCents));
    const roots = new Set(selected.filter(row => row.kind === 'field').map(row => row.item.tuning.referenceCents));
    const mixed = (values, name) => values.size > 1 ? 'mixed ' + name : values.size ? name + ' ' + [...values][0] + ' cents' : null;
    members.textContent = [group.size + ' gates', fields.size + ' fields', mixed(pitches, 'pitch'), mixed(roots, 'root'),
      'X and Y are offsets', ...selected.map(row => row.item.id)].filter(Boolean).join(' · ');
  };
  const updateMembers = () => {
    if (!listing.open) return;
    const graph = renderer.world.physicalAuthoring.graph;
    if (listedGraph !== graph) {
      listedGraph = graph; page = 0; anchor = null;
      inventory = [...(graph.pickups || []).map(item => ({ kind: 'gate', item })), ...(graph.harmonicFields || []).map(item => ({ kind: 'field', item }))];
    }
    const pages = Math.max(1, Math.ceil(inventory.length / pageSize));
    page = Math.min(pages - 1, Math.max(0, page)); count.textContent = (page + 1) + ' / ' + pages;
    previous.disabled = page === 0; next.disabled = page + 1 >= pages;
    const visible = new Set(host.getSnapshot()?.entities.map(item => item.kind + ':' + item.objectId));
    list.replaceChildren();
    for (let index = page * pageSize; index < Math.min(inventory.length, (page + 1) * pageSize); index++) {
      const row = inventory[index], label = node('label'), input = node('input');
      input.type = 'checkbox'; input.checked = chosen(row).has(row.item.id); input.dataset.index = String(index);
      label.append(input, document.createTextNode(row.kind + ' ' + row.item.id +
        (visible.has((row.kind === 'gate' ? 'gate:' : 'zone:') + row.item.id) ? '' : ' · offscreen')));
      list.append(label);
    }
  };
  const change = (index, checked, range) => {
    if (placing) clear();
    start();
    if (listedGraph !== renderer.world.physicalAuthoring.graph) throw new Error('Selection inventory changed. Reopen this list.');
    const from = range && anchor != null ? anchor : index, targets = inventory.slice(Math.min(index, from), Math.max(index, from) + 1);
    if (checked && targets.filter(row => !chosen(row).has(row.item.id)).length + group.size + fields.size > 64) throw new Error('Choose at most 64 objects.');
    for (const row of targets) if (checked) chosen(row).add(row.item.id); else chosen(row).delete(row.item.id);
    anchor = index; resetPreview(); describe();
    for (const input of list.querySelectorAll('input')) { const row = inventory[Number(input.dataset.index)]; input.checked = chosen(row).has(row.item.id); }
  };
  on(list, 'click', event => {
    const input = event.target; if (input.type !== 'checkbox') return;
    try { change(Number(input.dataset.index), input.checked, event.shiftKey); }
    catch (error) { input.checked = !input.checked; message.textContent = error.message; }
  });
  on(list, 'keydown', event => {
    if (event.key !== ' ' || !event.shiftKey || event.target.type !== 'checkbox') return;
    event.preventDefault();
    try { change(Number(event.target.dataset.index), true, true); } catch (error) { message.textContent = error.message; }
  });
  const previous = button('Previous objects', () => { page--; updateMembers(); });
  const next = button('Next objects', () => { page++; updateMembers(); });
  pager.append(previous, count, next); listing.append(summary, node('p', 'Shift + Space adds a range. Only world-pixel translation applies across types.'), list, pager);
  on(listing, 'toggle', updateMembers); section.append(listing);
  const x = field('Gate X (px)', '0'), y = field('Gate Y (px)', '0'), length = field('New wire length (px)', '16');
  const pitch = field('Fixed pitch (cents)', ''), direction = field('Gate direction', '', [['','Unchanged'],['either','Either'],
    ['positive','Positive'],['negative','Negative'],['alternating','Alternating']]);
  const bypass = field('Gate state', '', [['','Unchanged'],['yes','Bypassed'],['no','Enabled']]);
  const pitchMode = field('Pitch operation', 'set', [['set','Set cents'],['offset','Offset cents']]);
  const root = field('Field tuning root (cents)', ''), priority = field('Field priority', ''), width = field('Field boundary (px)', '');
  const inspectField = button('Add selected harmonic field', safe(() => {
    if (placing) clear();
    start();
    if (selection?.kind !== 'zone') throw new Error('Select a harmonic field first.');
    listing.open = true; updateMembers();
    const index = inventory.findIndex(row => row.kind === 'field' && row.item.id === selection.objectId);
    if (index < 0) throw new Error('The selected field was removed.');
    change(index, true, false);
  }));
  inspectField.disabled = true; section.append(inspectField);
  const sample = (plan, selected) => {
    const graph = plan.command.parameters.authoring.graph, fields = graph.harmonicFields;
    if (fields.some(item => item.materialTag || item.ensembleId)) return 'Actor or material evidence required. No boundary estimate.';
    const resolver = createHarmonicFieldResolver();
    resolver.configure(fields, graph.revision);
    const { x1, x2, y1, y2 } = selected.geometry.bounds, y = (y1 + y2) / 2;
    const points = [x1 - 1, x1, x1 + Math.min((x2 - x1) / 2, selected.width / 2), (x1 + x2) / 2, x2, x2 + 1];
    const values = points.map((x, actorId) => {
      resolver.reset();
      resolver.observe({ worldId: 'preview', generation: 0, snapshot: { actors: [{ actorId, x, y, laneId: Math.floor(y / renderer.world.laneHeight) }] } },
        { membership: () => ({ status: 'complete', includes: true }) });
      const value = resolver.pitch(actorId, 6900).pitch;
      return x + ' px ' + (value ? value.fieldId + ' ' + value.cents.toFixed(2) : 'outside 6900') + ' cents';
    });
    const layers = fields.filter(item => !item.bypass && item.geometry.bounds.y1 <= y && item.geometry.bounds.y2 >= y &&
      item.geometry.bounds.x1 <= x2 && item.geometry.bounds.x2 >= x1 && (!item.laneScope || item.laneScope.includes(Math.floor(y / renderer.world.laneHeight))));
    return 'Priority order ' + layers.sort(compareHarmonicPriority).map(item => item.id + ' (' + item.priority + ')').join(', ') +
      '. Independent samples at Y ' + y + ' px for a 6900 cent input · ' + values.join(' / ');
  };
  const preview = () => {
    start(); resetPreview();
    if (!placing && !group.size && !fields.size) throw new Error('Place a wire or select gates or fields.');
    const px = x.valueAsNumber, py = y.valueAsNumber;
    const optional = input => input.value === '' ? null : input.valueAsNumber;
    const input = { source, ids: [...group], fieldIds: [...fields], pitchMode: pitchMode.value, root: optional(root),
      priority: optional(priority), width: optional(width), dx: placing ? 0 : px, dy: placing ? 0 : py, pitch: pitch.value ? pitch.valueAsNumber : null,
      direction: direction.value, bypass: bypass.value ? bypass.value === 'yes' : null,
      placement: placing ? { x: px, y: py, length: length.valueAsNumber, lane: Math.floor(py / renderer.world.laneHeight) } : null };
    const plan = preparePickupEdit(renderer.world, input, 'preview');
    const snapshot = host.getSnapshot(); display(plan, snapshot); previewRevision = snapshot?.projectionRevision;
    previewPlan = plan; draft = input; commit.disabled = false;
    const intersections = previewPickupCrossings(plan.changes, source, movement);
    const comparison = !plan.changes.some(row => row.after.pitchMap) ? '' : intersections.status !== 'complete' ?
      ' No complete movement sample for this tick.' : ' Last committed movement at tick ' + intersections.tick + ' · ' +
      intersections.count + ' geometric crossings. ' + intersections.samples.map(row => row.gateId + ' · actor ' + row.actorId +
        ' · ' + row.direction + ' · ' + row.fraction.toFixed(4) + ' tick · ' + row.sourceEventId).join(' / ') +
      ' Eligibility and future crossings are unverified.';
    const firstField = plan.changes.find(row => row.after.tuning)?.after;
    message.textContent = plan.changes.length + ' objects · all or none. ' + plan.changes.map(({ id, after }) => id + ' · ' +
      (after.tuning ? after.tuning.referenceCents + ' cents root' : after.pitchMap.baseCents + ' cents · ' + after.directionPolicy + ' · ' + after.trigger) +
      (after.bypass ? ' · bypassed' : '')).join(' / ') + '. Preview only. Apply advances one physical tick. ' +
      (firstField ? sample(plan, firstField) : '') + comparison;
  };
  const commit = button('Apply gates · one undo step', safe(async () => {
    start(); if (!draft || drag) return;
    const value = draft; pending = true; section.disabled = true;
    try {
      const receipt = await apply(value);
      if (!disposed) clear('Applied ' + receipt.commandId + ' at tick ' + renderer.world.tickIndex + '.');
    } finally { pending = false; section.disabled = false; }
  }));
  commit.disabled = true;
  for (const control of [x, y, length, pitch, direction, bypass, pitchMode, root, priority, width]) on(control, 'input', resetPreview);
  const actions = node('div', null, 'studio-world-actions');
  for (const [label, control, step] of [['Left', x, -1], ['Right', x, 1], ['Up', y, -1], ['Down', y, 1]]) {
    actions.append(button(label + ' 1 px', safe(() => { control.value = String(control.valueAsNumber + step); preview(); })));
  }
  section.append(actions, button('Preview gates', safe(preview)), commit, button('Cancel gate draft', () => clear()), message);
  const key = event => {
    if (disposed || pending || !source) return;
    if (event.key === 'Escape') { event.preventDefault(); clear(); }
    else if (event.key === 'Enter' && draft && !drag && !event.repeat) { event.preventDefault(); commit.click(); }
  };
  on(document, 'visibilitychange', () => { if (document.hidden && source && !pending) clear(); });
  on(canvas, 'keydown', key); on(section, 'keydown', event => { if (event.target.tagName !== 'BUTTON') key(event); });
  const hit = (event, snapshot) => procgenScreenToWorld(snapshot, event.clientX, event.clientY);
  const pointer = event => {
    if (disposed || !placing || pending) return;
    if (!section.closest?.('.studio-selection-panel:not([hidden])') || !section.isConnected) { clear(); return; }
    event.preventDefault(); event.stopImmediatePropagation();
    if (drag || event.button !== 0 || event.isPrimary === false) return;
    const snapshot = host.getSnapshot(), point = snapshot && hit(event, snapshot); if (!point) return;
    const token = snapshot.projectionRevision;
    const lease = arbiter.acquire({ pointerId: event.pointerId, targetKey: 'gate-wire', identity: token, captureTarget: canvas,
      getIdentity: () => valid() && paused() ? host.getSnapshot()?.projectionRevision : null,
      onCancel: () => { drag = null; resetPreview(); message.textContent = 'Gate placement canceled.'; } });
    if (!lease) return;
    drag = { lease, snapshot, point, confirm: !!draft, startX: event.clientX, startY: event.clientY };
    try { canvas.focus(); canvas.setPointerCapture(event.pointerId); } catch { lease.cancel('capture-unavailable'); }
  };
  on(canvas, 'pointerdown', pointer, true);
  const move = (event, end) => {
    const owner = drag;
    if (!owner || !owner.lease.owns(event)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const point = hit(event, owner.snapshot);
    if (!point || point.lane !== owner.point.lane) { owner.lease.cancel('outside-lane'); return; }
    const adjusted = Math.hypot(owner.startX - event.clientX, owner.startY - event.clientY) > 3;
    if (end) { if (!owner.lease.finish(event)) return; drag = null; }
    if (owner.confirm && !adjusted && end && draft) { commit.click(); return; }
    if (!adjusted && !end) return;
    const top = Math.round(owner.point.y), bottom = adjusted ? Math.round(point.y) : top + 16;
    x.value = String(Math.round(owner.point.x)); y.value = String(Math.min(top, bottom)); length.value = String(Math.max(1, Math.abs(bottom - top)));
    if (end) void safe(preview)();
    else {
      resetPreview();
      display({ changes: [{ after: { laneScope: [point.lane], geometry: { points: [{ x: Number(x.value), y: top }, { x: Number(x.value), y: bottom }] } } }] }, owner.snapshot);
    }
  };
  on(canvas, 'pointermove', event => move(event, false), true); on(canvas, 'pointerup', event => move(event, true), true);
  const panel = parent.parentElement;
  const changes = typeof document.defaultView?.MutationObserver === 'function' && panel ?
    new document.defaultView.MutationObserver(() => {
      if (source && !pending && (!section.isConnected || section.closest('[hidden]'))) clear();
    }) : null;
  const watchPanel = () => {
    if (!changes) return;
    changes.disconnect(); const surface = section.closest('.studio-selection-panel');
    if (surface) changes.observe(surface, { attributes: true, attributeFilter: ['hidden'] });
  };
  const observe = batch => {
    movement = null;
    if (disposed || batch.completeness?.status !== 'complete' || !section.closest?.('.studio-selection-panel:not([hidden])')) return;
    const segments = [];
    for (const fact of batch.facts) if (fact.kind === 'MotionCommitted') {
      if (segments.length >= 256) return;
      segments.push({ before: { x: fact.positionBefore.x, y: fact.positionBefore.y }, after: { x: fact.positionAfter.x, y: fact.positionAfter.y },
        actorId: fact.actorId, laneId: fact.laneId, eventId: fact.eventId });
    }
    movement = { segments, generation: batch.generation, tick: batch.tick, worldId: batch.worldId, status: 'complete', terrainRevision: batch.terrainRevisionAfter };
  };
  return { observe, refresh(next, snapshot) {
    selection = next; add.disabled = selection?.kind !== 'gate'; inspectField.disabled = selection?.kind !== 'zone';
    if (listing.open && listedGraph !== renderer.world.physicalAuthoring.graph) updateMembers();
    if (!source || pending) return;
    if (section.closest?.('.studio-selection-panel')?.hidden) { clear(); return; }
    if (!valid() || !paused()) { clear('Gate draft expired with its physical source.'); return; }
    if (!snapshot) { drag?.lease.cancel('lost-projection'); removeGhost(); previewRevision = null; return; }
    if (drag) arbiter.revalidate();
    if (previewPlan && snapshot.projectionRevision !== previewRevision) { display(previewPlan, snapshot); previewRevision = snapshot.projectionRevision; }
  }, dispose() { disposed = true; movement = null; changes?.disconnect(); clear(); section.remove(); } };
}
