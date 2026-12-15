const SUPPORTED_ACTIONS = new Set(['walk', 'blocking', 'building', 'bashing', 'digging', 'mining', 'shrug']);

// Walking resolves to the first solid row, including a one-cell bridge.
// Other actions (notably blocking) explicitly query the row below the actor.
export const hasPhysicalSupport = (level, actor, x, y) =>
  actor.action?.actionName === 'walk' && level.hasGroundAt(x, y) || level.hasGroundAt(x, y + 1);
const supportRow = (level, actor, x = actor.x, y = actor.y) =>
  actor.action?.actionName === 'walk' && level.hasGroundAt(x, y) ? y : y + 1;

// A qualified contact observation is a discrete support-cell query against the
// completed terrain. It asserts neither pressure nor continuous sub-tick touch.
const observePhysicalSupport = (level, actor) => {
  if (!actor.runtime?.physicalFacts?.enabled?.(actor)) return;
  const existing = actor._physicalContactSpan;
  const covered = SUPPORTED_ACTIONS.has(actor.action?.actionName) && !actor.removed && !actor.failureReason && !actor.terminalReason;
  const anchor = { x: actor.x, y: covered ? supportRow(level, actor) : actor.y + 1 };
  const supported = covered && (anchor.y === actor.y || level.hasGroundAt(anchor.x, anchor.y));
  if (existing && existing.lastObservedTick !== level.tickIndex - 1) actor.endPhysicalContactSpan('unknown-coverage');
  else if (existing && existing.surfaceRevision !== level.terrainRevision && !level.hasGroundAt(existing.anchor.x, existing.anchor.y)) {
    actor.endPhysicalContactSpan('support-topology-invalidated');
  } else if (existing && !supported) actor.endPhysicalContactSpan(covered ? 'support-lost' : 'unsupported-action');
  if (!supported) return;
  const prior = actor._physicalContactSpan;
  const spanId = prior?.spanId ?? `${level.worldId}:${level.generation}:${actor.id}:support:${actor._physicalContactSerial = (actor._physicalContactSerial || 0) + 1}`;
  const span = { spanId, anchor, lastObservedTick: level.tickIndex, surfaceRevision: level.terrainRevision,
    actionInstanceId: actor._physicalActionInstanceId };
  actor._physicalContactSpan = span;
  // Preserve the physical span even after the observation window fills.
  if (actor.runtime.physicalFacts.admitSupport?.() === false) return;
  const kind = prior ? 'ContactSpanUpdated' : 'ContactSpanBegan';
  const terrainProvenance = level.terrainContactProvenance?.(anchor.x, anchor.y) ?? { status: 'unknown' };
  if (actor.runtime.physicalFacts.support) {
    actor.runtime.physicalFacts.support(kind, spanId, actor.id, actor.laneIndex ?? null, actor.action?.actionName || null,
      actor._physicalActionInstanceId, actor.x, actor.y, anchor.y, level.terrainRevision, level.tickIndex, terrainProvenance);
    return;
  }
  actor.runtime.physicalFacts.emit({ kind, spanId,
    actorId: actor.id, laneId: actor.laneIndex ?? null, action: actor.action?.actionName || null,
    actionInstanceId: actor._physicalActionInstanceId, causeKind: 'support', contactRole: 'supported-body',
    positionAfter: { x: actor.x, y: actor.y }, anchor, surfaceRevision: level.terrainRevision,
    observedTick: level.tickIndex, precision: 'tick', physicalPayload: { evidence: 'completed-support-cell',
      contactContinuity: 'consecutive-discrete-observations', terrainProvenance, surfaceCell: { ...anchor }, terrainFeatureId: null, pressure: null, normal: null } });
};

export { observePhysicalSupport };
