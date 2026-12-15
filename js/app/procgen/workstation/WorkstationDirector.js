// Presentation-only scores. The observer never writes to simulation objects or reads a random stream.
export function createWorkstationDirector({ world, renderer, reveal, blocked, onStatus = () => {} }) {
  const activity = new Uint16Array(world.laneCount), shown = new Uint32Array(world.laneCount);
  let mode = 'manual', reason = null, actor = null, pinned = null, lane = null, pending = null;
  let last = -Infinity, ordinal = 0, generation = world.generation, intent = null, message = 'Manual';
  const say = text => { if (message !== text) { message = text; onStatus(text); } };
  const valid = target => target && target.worldId === world.worldId && target.generation === world.generation;
  const resolve = target => {
    if (!valid(target)) return null;
    const current = renderer.actorVisibility?.actorById(target.actorId);
    return current && !current.removed && !current.failureReason && !current.terminalReason ? current : null;
  };
  const remember = (owner, detail, id) => {
    intent = Object.freeze({ owner, worldId: world.worldId, generation: world.generation, targetId: id,
      projectionRevision: renderer.presentation?.getSnapshot()?.projectionRevision ?? null, reason: detail });
  };
  const hold = detail => {
    if (mode === 'manual' || reason) return;
    reason = detail; pending = null; renderer.follow = false; renderer.camera?.resetPresentationClock?.();
    renderer.directorCrop = new Map((renderer.workstationRows || []).map(row => [row.lane, row.sourceY - row.lane * world.laneHeight]));
    remember('hold', detail, actor?.actorId ?? lane);
    say((mode === 'actor' ? 'Actor follow' : 'Director') + ' held · ' + detail + '. Resume explicitly.');
  };
  const manual = (detail = 'Manual') => {
    mode = 'manual'; pending = actor = lane = reason = null;
    renderer.directorCrop = renderer.followActorId = null; renderer.follow = false;
    renderer.followLaneIndex = renderer.inspectionRowAnchor = null; renderer.camera?.resetPresentationClock?.(); remember(mode, detail, null); say(detail);
  };
  const observe = (batch, intents) => {
    if (batch.generation !== generation) {
      activity.fill(0); shown.fill(0); generation = batch.generation; pending = pinned = null; ordinal = 0;
      if (mode !== 'manual') manual('Manual · generation changed');
    }
    if (mode !== 'director' || reason || batch.completeness?.status !== 'complete') return;
    for (const intent of intents || []) if (intent.kind === 'begin') {
      const index = intent.laneId;
      if (Number.isInteger(index) && index >= 0 && index < activity.length) activity[index] = Math.min(65535, activity[index] + 4);
    }
    for (const fact of batch.facts || []) if (['EncounterBegan', 'ContactResolved', 'TerrainWorkCommitted', 'PickupCrossing'].includes(fact.kind)) {
      const index = fact.laneId;
      if (Number.isInteger(index) && index >= 0 && index < activity.length) activity[index] = Math.min(65535, activity[index] + 1);
    }
  };
  const move = (index, detail) => {
    if (!Number.isInteger(index) || index < 0 || index >= activity.length || reveal(index) === false) { hold('lane hidden by the current filter'); return; }
    lane = index; renderer.followLaneIndex = lane;
    renderer.followActorId = actor?.actorId ?? null;
    renderer.camera?.followFrontier?.(); shown[index] = ++ordinal;
    remember(mode, detail, actor?.actorId ?? lane); say(detail);
  };
  const frame = (time, seconds = 6, explicit = false) => {
    if (mode === 'manual' || !Number.isFinite(time)) return;
    const subject = actor && resolve(actor);
    if (actor && !subject) { manual('Manual · followed actor ended'); return; }
    if (reason) return;
    const lock = blocked();
    if (lock) { hold(lock); return; }
    if (!explicit && renderer.motionPolicy?.automaticCamera === false) { hold('reduced motion'); return; }
    if (mode === 'actor') {
      if (lane !== subject.laneIndex || explicit) move(subject.laneIndex, 'Following actor ' + actor.actorId + ' · lane ' + (subject.laneIndex + 1));
      return;
    }
    if (pending) {
      if (time < pending.at) return;
      const next = pending; pending = null; last = time;
      move(next.index, 'Director · lane ' + (next.index + 1) + ' · recorded activity'); return;
    }
    if (!explicit && time - last < Math.max(2, Math.min(60, Number(seconds) || 6)) * 1000) return;
    last = time;
    let best = -1, rank = 0;
    for (let i = 0; i < activity.length; i++) {
      if (!activity[i]) continue;
      const score = activity[i] + Math.min(8, ordinal - shown[i]) - (lane === i ? 1 : 0);
      if (score > rank) { best = i; rank = score; }
      activity[i] = 0;
    }
    if (best < 0 || best === lane) return;
    if (explicit) move(best, 'Director · lane ' + (best + 1));
    else { pending = { index: best, at: time + 650 }; say('Director · next lane ' + (best + 1)); }
  };
  const select = (next, selection, time) => {
    if (next === 'pin') {
      if (!selection) { pinned = null; say('Pin cleared'); return; }
      if (!resolve(selection)) { say('Select a living actor to pin'); return; }
      pinned = Object.freeze({ worldId: world.worldId, generation, actorId: selection.actorId }); say('Pinned actor ' + pinned.actorId); return;
    }
    if (next === 'pinned') { if (pinned) select('actor', pinned, time); else say('Pin a living actor first'); return; }
    if (next === 'manual') { manual(); return; }
    if (next === 'resume') { if (!reason || blocked()) return; next = mode; }
    else if (blocked()) { hold('editing'); return; }
    if (!['actor', 'director'].includes(next)) throw new Error('Unsupported camera mode.');
    const target = next === 'actor' ? selection || actor || pinned : null;
    if (next === 'actor' && !resolve(target)) { manual('Manual · select a living actor to follow'); return; }
    actor = target && Object.freeze({ worldId: world.worldId, generation, actorId: target.actorId });
    activity.fill(0); last = -Infinity; mode = next; reason = pending = lane = null; renderer.directorCrop = renderer.followActorId = null;
    renderer.followLaneIndex = null; renderer.follow = false; renderer.inspectionRowAnchor = null;
    say(mode === 'actor' ? 'Following actor ' + actor.actorId : 'Director · waiting for recorded activity');
    frame(time, 6, true);
  };
  return Object.freeze({ observe, select, frame, hold, manual, message: () => message,
    state: () => ({ mode, reason, actor, pinned, lane, proposal: pending?.index ?? null, intent, message }),
    dispose() { renderer.directorCrop = renderer.followActorId = null; renderer.directorManual = null; } });
}
