import { getPointerGestureArbiter } from '../../controls/PointerGestureArbiter.js';
import { readTerrainCell } from '../TerrainAuthoringAdapter.js';
export function createPhysicalAuthoringView({ document, getWorld, getProject, getAnalysis = () => null, displayScheduler, resourceBudget = null, previewTerrain, applyTerrain, captureFragment, previewFragment, placeFragment, getProjection = () => null, rehearseFragment = null, saveFragments, detachFragment, cancelPending = () => {}, discardPhysicalHistory = () => {}, onStatus = () => {} }) {
  let dialog = null, fragmentPreview = null, surface = null, lease = null, canvas = null, context = null, disposed = false, previousFocus = null, token = null, lastSignature = null, lastDraw = null, selectionRevision = 0;
  let cells = new Set(), bounds = null, cursor = { x: 0, y: 0 }, busy = false, generation = 0;
  const arbiter = getPointerGestureArbiter(document), node = (tag, text = '') => { const element = document.createElement(tag); element.textContent = text; return element; };
  const report = error => onStatus(error?.message || String(error));
  const close = () => { generation++; if (fragmentPreview) { fragmentPreview.width = fragmentPreview.height = 0; fragmentPreview = null; } cancelPending(); lease?.cancel('authoring-closed'); lease = null; surface?.dispose(); surface = null; dialog?.remove(); dialog = null; canvas = null; context = null; cells.clear(); if (token) { try { resourceBudget?.release({ token, owner: 'physical-authoring-preview' }); token = null; } catch (error) { report(error); } } previousFocus?.focus?.({ preventScroll: true }); };
  const identity = () => { const world = getWorld(); return world ? `${world.worldId}:${world.generation}:${world.tickIndex}:${world.terrainRevision}:${getProject().procgen.revision}:${JSON.stringify(bounds)}` : ''; };
  const draw = () => {
    if (!context || !bounds) return; const world = getWorld(); if (!world) return;
    const signature = identity(); if (signature !== lastSignature) { lease?.cancel('source-replaced'); lastSignature = signature; }
    const drawKey = `${signature}:${selectionRevision}:${cursor.x}:${cursor.y}`; if (drawKey === lastDraw) return; lastDraw = drawKey;
    const width = bounds.x2 - bounds.x1, height = bounds.y2 - bounds.y1;
    const pixels = context.createImageData(width, height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const value = readTerrainCell(world, bounds.x1 + x, bounds.y1 + y), offset = (y * width + x) * 4;
      const color = cells.has(`${x}:${y}`) ? [255, 195, 40] : value.status !== 'complete' ? [170, 30, 140] : value.steel ? [150, 165, 180] : value.color ? [80, 175, 140] : [15, 22, 32]; pixels.data.set([...color, 255], offset); }
    pixels.data[(cursor.y * width + cursor.x) * 4] = 255; context.putImageData(pixels, 0, 0);
    for (const encounter of getProject().procgen.physicalGraph?.encounters || []) { const r = encounter.region; if (r.x2 <= bounds.x1 || r.x1 >= bounds.x2 || r.y2 <= bounds.y1 || r.y1 >= bounds.y2) continue; context.strokeStyle = '#f6cb5b'; context.lineWidth = 1; context.strokeRect?.(r.x1 - bounds.x1, r.y1 - bounds.y1, r.x2 - r.x1, r.y2 - r.y1); }
  };
  const refresh = () => { if (surface) surface.invalidate(); else draw(); };
  const spans = () => { const rows = new Map(); for (const key of cells) { const [x, y] = key.split(':').map(Number), row = rows.get(y) || []; row.push(x); rows.set(y, row); }
    const result = []; for (const [y, row] of [...rows].sort((a, b) => a[0] - b[0])) { row.sort((a, b) => a - b); for (const x of row) { const previous = result.at(-1); if (previous && previous.y === bounds.y1 + y && previous.x2 === bounds.x1 + x) previous.x2++; else result.push({ y: bounds.y1 + y, x1: bounds.x1 + x, x2: bounds.x1 + x + 1 }); } } if (!result.length || result.length > 128) throw new Error('Select 1–128 contiguous row spans (at most 8,192 cells).'); return result; };
  const open = () => {
    if (disposed) return; close(); previousFocus = document.activeElement; const ownerGeneration = generation; dialog = node('dialog'); dialog.setAttribute('aria-label', 'Physical terrain and fragment authoring'); dialog.style.maxWidth = 'min(96vw, 1000px)';
    const title = node('h2', 'Physical authoring'), note = node('p', 'Preview is read-only. Apply requires paused playback, no active take and an empty physical command queue; it captures Undo, advances one real physical boundary, and stays paused. Unknown/protected cells are never silently generated or moved. Amber rectangles are authored encounter regions, not collisions.'), result = node('pre'); result.setAttribute('aria-live', 'polite'); result.style.maxHeight = '180px'; result.style.overflow = 'auto';
    let reviewed = null;
    const action = (label, run) => { const button = node('button', label); button.type = 'button'; button.addEventListener('click', async () => { if (busy) return; busy = true; button.disabled = true; try { const value = await run(); if (ownerGeneration === generation && value != null) result.textContent = JSON.stringify(value, null, 2).slice(0, 12000); } catch (error) { if (ownerGeneration === generation) { result.textContent = error.message; report(error); } } finally { busy = false; button.disabled = false; if (ownerGeneration === generation) refresh(); } }); return button; };
    const number = (label, value, min, max) => { const wrap = node('label', label + ' '), input = node('input'); input.type = 'number'; input.value = String(value); input.min = String(min); input.max = String(max); input.step = '1'; input.style.width = '6em'; wrap.append(input); return { wrap, input }; };
    const x = number('World X', 100, 0, 1e9), y = number('World Y', 0, 0, 1e9), width = number('Width', 32, 1, 128), height = number('Height', 32, 1, 128), origin = node('fieldset'); origin.append(node('legend', 'Finite world-space region'), x.wrap, y.wrap, width.wrap, height.wrap);
    canvas = node('canvas'); canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'Terrain cell selection. Drag to paint cells; arrows move cursor, Space toggles, Escape clears.'); canvas.style.cssText = 'width:min(70vw,512px);max-height:512px;image-rendering:pixelated;touch-action:none;border:1px solid #8797aa';
    const setBounds = () => { const values = [x, y, width, height].map(field => field.input.valueAsNumber); if (!values.every(Number.isSafeInteger) || values[0] < 0 || values[1] < 0 || values[2] < 1 || values[3] < 1 || values[2] > 128 || values[3] > 128 || values[2] * values[3] > 8192) throw new Error('Choose an integer region of at most 8,192 cells.'); lease?.cancel('region-changed'); reviewed = null; cells.clear(); cursor = { x: 0, y: 0 };
      const nextToken = token || {}; resourceBudget?.reserve({ token: nextToken, owner: 'physical-authoring-preview', category: 'canvas', bytes: values[2] * values[3] * 12 + 131072 + 640 * 220 * 4, pinned: true, reloadable: false }); token = nextToken;
      bounds = { x1: values[0], y1: values[1], x2: values[0] + values[2], y2: values[1] + values[3] }; canvas.width = values[2]; canvas.height = values[3]; canvas.style.aspectRatio = `${values[2]}/${values[3]}`; context = canvas.getContext('2d'); if (!context) throw new Error('Canvas preview is unavailable.'); lastSignature = null; lastDraw = null; selectionRevision++; draw(); };
    origin.append(action('Inspect region', setBounds));
    const position = event => { const r = canvas.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) return cursor; return { x: Math.max(0, Math.min(canvas.width - 1, Math.floor((event.clientX - r.left) * canvas.width / r.width))), y: Math.max(0, Math.min(canvas.height - 1, Math.floor((event.clientY - r.top) * canvas.height / r.height))) }; };
    const paint = point => { let a = { ...cursor }, dx = Math.abs(point.x - a.x), dy = -Math.abs(point.y - a.y), sx = a.x < point.x ? 1 : -1, sy = a.y < point.y ? 1 : -1, error = dx + dy;
      for (;;) { cells.add(`${a.x}:${a.y}`); if (a.x === point.x && a.y === point.y) break; const next = 2 * error; if (next >= dy) { error += dy; a.x += sx; } if (next <= dx) { error += dx; a.y += sy; } } cursor = point; selectionRevision++; refresh(); };
    canvas.addEventListener('pointerdown', event => { if (busy || event.button !== 0 || !bounds) return; const frozen = identity(), before = new Set(cells); const nextLease = arbiter.acquire({ pointerId: event.pointerId, targetKey: 'physical-terrain-brush', identity: frozen, getIdentity: identity, captureTarget: canvas, onCancel() { cells = before; selectionRevision++; lease = null; refresh(); } }); if (!nextLease) return; lease = nextLease; cursor = position(event); paint(cursor); try { canvas.setPointerCapture?.(event.pointerId); } catch { lease.cancel('capture-unavailable'); return; } event.preventDefault(); });
    canvas.addEventListener('pointermove', event => { if (lease?.owns(event)) paint(position(event)); });
    canvas.addEventListener('pointerup', event => { if (lease?.finish(event)) lease = null; });
    for (const type of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(type, event => { if (lease?.owns(event)) lease.cancel(type); });
    canvas.addEventListener('keydown', event => { if (busy || !bounds) return; if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Escape'].includes(event.key)) event.preventDefault(); if (event.key === 'Escape') { lease?.cancel('escape'); cells.clear(); } else if (event.key === ' ') { const key = `${cursor.x}:${cursor.y}`; if (!cells.delete(key)) cells.add(key); } else { cursor.x = Math.max(0, Math.min(canvas.width - 1, cursor.x + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0))); cursor.y = Math.max(0, Math.min(canvas.height - 1, cursor.y + (event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0))); } selectionRevision++; refresh(); });
    const operation = node('select'); operation.setAttribute('aria-label', 'Terrain operation'); for (const value of ['addSolid', 'removeSolid', 'annotate']) { const option = node('option', value); option.value = value; operation.append(option); }
    const tag = node('input'), material = node('input'); tag.placeholder = 'Material tag (required for annotate)'; tag.maxLength = 128; tag.setAttribute('aria-label', 'Terrain semantic tag'); material.placeholder = 'Material identity'; material.maxLength = 128; material.setAttribute('aria-label', 'Terrain material identity');
    const terrainInput = () => {
      if ([x, y, width, height].some(({ input }, index) => input.valueAsNumber !== [bounds.x1, bounds.y1, bounds.x2 - bounds.x1, bounds.y2 - bounds.y1][index]))
        throw new Error('Inspect the changed region before editing its cells.');
      return { operation: operation.value, spans: spans(), tag: tag.value || null, materialId: material.value || null };
    };
    const review = () => {
      if (lease) throw new Error('Finish or cancel the brush gesture first.');
      const input = terrainInput(), plan = previewTerrain(input);
      reviewed = { input: JSON.stringify(input), identity: identity(), plan };
      return plan;
    };
    const commit = async () => {
      if (lease) throw new Error('Finish or cancel the brush gesture first.');
      const input = terrainInput();
      if (!reviewed) review();
      if (reviewed.input !== JSON.stringify(input) || reviewed.identity !== identity())
        throw new Error('The selection or physical source changed. Preview the current stroke before applying.');
      const plan = reviewed.plan;
      if (plan.status !== 'prepared') return plan;
      result.textContent = 'Applying ' + plan.changedCells + ' changed cells as one physical transaction…';
      const receipt = await applyTerrain({ ...input, review: plan.review });
      reviewed = null;
      return { ...receipt, changedCells: plan.changedCells, changedSpans: plan.changedSpans, previewCounts: plan.counts };
    };
    const terrain = node('fieldset'); terrain.append(node('legend', 'Bounded terrain brush'), canvas, action('Select entire region', () => { for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) cells.add(`${x}:${y}`); selectionRevision++; }), action('Clear selection', () => { cells.clear(); selectionRevision++; }), operation, tag, material,
      action('Preview terrain', review), action('Apply terrain + physical Undo', commit));
    const fragmentId = node('input'); fragmentId.value = 'fragment-1'; fragmentId.maxLength = 96; fragmentId.setAttribute('aria-label', 'Captured fragment identity');
    const captureSpec = node('textarea'); captureSpec.rows = 4; captureSpec.cols = 65; captureSpec.maxLength = 262144; captureSpec.value = JSON.stringify({ ports: [], parameters: [], allowedInterventions: [] }, null, 2); captureSpec.setAttribute('aria-label', 'Additional fragment authoring specifications JSON');
    const capture = node('fieldset'); capture.append(node('legend', 'Capture immutable region + spatial musical dependencies'), fragmentId, captureSpec, action('Capture to project library', async () => { const result = await captureFragment({ ...JSON.parse(captureSpec.value), id: fragmentId.value, bounds }); refreshChoices(); libraryText.value = JSON.stringify(getProject().procgen.fragments || [], null, 2); return result; }));
    const choice = node('select'); choice.setAttribute('aria-label', 'Saved fragment'); for (const fragment of getProject().procgen.fragments || []) { const option = node('option', `${fragment.id} r${fragment.revision}`); option.value = fragment.id; choice.append(option); }
    const namespace = node('input'); namespace.value = `instance-${Date.now().toString(36)}`; namespace.maxLength = 48; namespace.setAttribute('aria-label', 'Fresh instance namespace');
    const placement = node('textarea'); placement.rows = 6; placement.cols = 65; placement.maxLength = 1048576; placement.setAttribute('aria-label', 'Explicit placement bindings, parameters and optional reflection evidence JSON');
    const anchor = node('select'); anchor.setAttribute('aria-label', 'Fragment placement anchor');
    const passport = node('p'), ghost = node('canvas'), details = node('pre');
    fragmentPreview = ghost; ghost.width = 0; ghost.height = 0; ghost.style.cssText = 'width:100%;max-width:640px;display:block;background:#152436';
    ghost.hidden = true; ghost.setAttribute('aria-label', 'Projected fragment draft · dashed collision spans and directional ports');
    details.style.cssText = 'white-space:pre-wrap;max-height:12em;overflow:auto';
    details.setAttribute('aria-label', 'Fragment dependencies and port declarations');
    let proposal = null;
    const invalidate = () => { proposal = null; ghost.hidden = true; passport.textContent = 'Placement untested. Preview the current origin and bindings.'; };
    const fillAnchors = fragment => {
      invalidate(); anchor.replaceChildren(); const origin = node('option', 'Origin'); origin.value = ''; anchor.append(origin);
      for (const port of fragment?.ports || []) { const option = node('option', port.role + ' · ' + port.id + ' · ' + port.direction); option.value = port.id; anchor.append(option); }
      details.textContent = fragment ? JSON.stringify({ source: fragment.source, included: Object.keys(fragment.graph).filter(key => Array.isArray(fragment.graph[key]) && fragment.graph[key].length),
        requiredAssets: fragment.requiredAssets, externalReferences: fragment.externalReferences, ports: fragment.ports, runtimeState: fragment.runtimeState }, null, 2) : '';
    };
    const fillBindings = () => { const fragment = getProject().procgen.fragments?.find(value => value.id === choice.value); fillAnchors(fragment); placement.value = JSON.stringify({ transform: 'translate', bindings: Object.fromEntries((fragment?.externalReferences || []).map(ref => [`${ref.kind}:${ref.id}`, null])), parameters: {}, connections: [] }, null, 2); };
    const refreshChoices = () => { const selected = choice.value; choice.replaceChildren(); for (const fragment of getProject().procgen.fragments || []) { const option = node('option', `${fragment.id} r${fragment.revision}`); option.value = fragment.id; choice.append(option); } if ([...(getProject().procgen.fragments || [])].some(fragment => fragment.id === selected)) choice.value = selected; fillBindings(); };
    choice.addEventListener('change', fillBindings); fillBindings();
    for (const element of [anchor, namespace, placement, x.input, y.input]) element.addEventListener('input', invalidate);
    const placementInput = () => {
      const options = JSON.parse(placement.value), fragment = getProject().procgen.fragments?.find(value => value.id === choice.value);
      if (!fragment) throw new Error('Choose a captured fragment.');
      const port = anchor.value ? fragment.ports.find(value => value.id === anchor.value) : null;
      if (anchor.value && !port) throw new Error('The chosen placement anchor changed.');
      const dx = port ? options.transform === 'reflect-x' ? fragment.bounds.x2 - 1 - port.position.x : port.position.x : 0;
      const originX = x.input.valueAsNumber - dx, originY = y.input.valueAsNumber - (port?.position.y ?? 0);
      if (![originX,originY].every(value => Number.isSafeInteger(value) && value >= 0)) throw new Error('Choose whole-pixel destination coordinates inside the world.');
      return { ...options, namespace: namespace.value, x: originX, y: originY };
    };
    const paintFragment = plan => {
      const frame = getProjection(), ctx = ghost.getContext('2d');
      if (!ctx || !frame) { ghost.hidden = true; return; }
      if (!ghost.width) { ghost.width = 640; ghost.height = 220; }
      ghost.hidden = false; ctx.clearRect(0, 0, ghost.width, ghost.height);
      const sx = ghost.width / frame.viewWidth, sy = ghost.height / frame.logicalSize.height;
      const px = x => (x - frame.originX) * sx;
      ctx.strokeStyle = '#ffda82'; ctx.fillStyle = '#92e7e2'; ctx.lineWidth = 1.5;
      for (const row of frame.rows) {
        const py = y => (row.destinationY + (y - row.sourceY) * row.destinationHeight / row.sourceHeight) * sy;
        ctx.save(); ctx.beginPath(); ctx.rect(0,row.destinationY * sy,ghost.width,row.destinationHeight * sy); ctx.clip();
        ctx.setLineDash([4,3]);
        const { x, y } = plan.instance.transform;
        ctx.strokeRect(px(x), py(y), plan.bounds.x2 * sx, py(y + plan.bounds.y2) - py(y));
        for (const span of plan.collision.spans) if (span.solid) ctx.fillRect(px(span.x1), py(span.y), Math.max(1, (span.x2 - span.x1) * sx), Math.max(1,py(span.y + 1) - py(span.y)));
        ctx.setLineDash([]);
        for (const port of plan.ports) {
          const x = px(port.position.x), y = py(port.position.y), d = port.direction === 'left' ? -1 : 1;
          ctx.beginPath(); ctx.moveTo(x - 6*d, y - 5); ctx.lineTo(x + 6*d, y); ctx.lineTo(x - 6*d, y + 5); ctx.closePath();
          if (port.role === 'inlet') ctx.stroke(); else ctx.fill();
          ctx.fillText(port.id, x + 8, y - 5);
        }
        ctx.restore();
      }
      ghost.dataset.projection = String(frame.projectionRevision);
    };
    const planPlacement = () => {
      invalidate(); const options = placementInput(), value = previewFragment(choice.value, options);
      proposal = { id: choice.value, options, review: value.review, source: identity(), status: value.status };
      passport.textContent = value.status + ' · ' + value.bounds.x2 + ' × ' + value.bounds.y2 + ' px · lane ' + (value.lane + 1) +
        ' · origin ' + options.x + ', ' + options.y + ' · Δ ' + (options.x - value.origin.x) + ', ' + (options.y - value.origin.y) +
        ' px · traversal untested. Outlined inlets and solid outlets are declarations only.';
      details.textContent = JSON.stringify({ issues: value.issues, ports: value.ports, alignments: value.alignments, unresolved: value.unresolved,
        remapping: value.remapping, external: value.instance.bindings, requiredAssets: value.requiredAssets }, null, 2);
      paintFragment(value);
      return { status: value.status, review: value.review, counts: value.counts, previewHardwareNotes: false };
    };
    const reviewedPlacement = () => {
      const options = placementInput();
      if (proposal?.status !== 'prepared' || proposal.id !== choice.value || identity() !== proposal.source || JSON.stringify(options) !== JSON.stringify(proposal.options))
        throw new Error('Preview this placement again before applying or rehearsing.');
      return { ...options, review: proposal.review };
    };
    const place = node('fieldset'); place.append(node('legend', 'Place a pinned fragment (origin above)'), choice, namespace, anchor, placement, passport, ghost, details,
      action('Bind sound routes to local browser', () => { invalidate(); const value = JSON.parse(placement.value); for (const key of Object.keys(value.bindings || {})) if (key.startsWith('route:')) value.bindings[key] = 'local'; placement.value = JSON.stringify(value, null, 2); }),
      action('Preview fragment', planPlacement), action('Rehearse 480 physical ticks', async () => {
        const options = reviewedPlacement(), original = proposal;
        if (!rehearseFragment) throw new Error('An independent physical world is unavailable.');
        const receipt = await rehearseFragment(choice.value, options);
        if (original !== proposal || ownerGeneration !== generation || identity() !== original.source) throw new Error('This rehearsal belongs to an earlier placement.');
        passport.textContent = receipt.status + ' · ' + receipt.batches + ' ticks · actors ' + (receipt.crew.join(', ') || 'none observed') +
          ' · ' + receipt.onsets + ' onsets · repeated intervals ' + (receipt.periods.slice(0, 8).map(item => item.ticks).join(', ') || 'unobserved') + ' ticks. Applies only to this crew and source.';
        return receipt;
      }), action('Place fragment + physical Undo', async () => {
        const receipt = await placeFragment(choice.value, reviewedPlacement()); invalidate();
        const option = node('option', namespace.value); option.value = namespace.value; instance.append(option); instance.value = namespace.value;
        return receipt;
      }));
    const instance = node('select'); instance.setAttribute('aria-label', 'Placed fragment instance'); for (const value of getProject().procgen.fragmentInstances || []) { const option = node('option', `${value.id}${value.detached ? ' (detached)' : ''}`); option.value = value.id; instance.append(option); } place.append(instance, action('Detach instance (keep objects)', () => detachFragment(instance.value)));
    const library = node('details'), libraryText = node('textarea'); libraryText.rows = 8; libraryText.cols = 65; libraryText.maxLength = 4194304; libraryText.value = JSON.stringify(getProject().procgen.fragments || [], null, 2); libraryText.setAttribute('aria-label', 'Canonical fragment library JSON'); library.append(node('summary', 'Versioned fragment library JSON'), libraryText, action('Save library revisions', async () => { await saveFragments(JSON.parse(libraryText.value)); refreshChoices(); return { status: 'library-saved', instancesUpdated: false }; }));
    const exit = node('button', 'Close'); exit.addEventListener('click', close); dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.append(title, note, origin, terrain, capture, place, library, action('Inspect physical activity, silence and recent causes', getAnalysis), action('Inspect encounter geometry and participants', () => (getProject().procgen.physicalGraph?.encounters || []).map(value => ({ id: value.id, region: value.region, participants: value.participants, enterRadius: value.enterRadius, exitRadius: value.exitRadius, groupingToleranceTicks: value.groupingToleranceTicks, response: value.response }))), action('Discard physical Undo checkpoints and older history', discardPhysicalHistory), result, exit); document.body.append(dialog);
    surface = displayScheduler?.register({ id: 'physical-authoring-preview', element: canvas, intervalMs: 250, read: identity, write: draw, onError: report });
    try { dialog.showModal(); setBounds(); exit.focus(); } catch (error) { report(error); close(); }
  };
  return { open, refresh, suspend: close, dispose() { disposed = true; close(); } };
}
