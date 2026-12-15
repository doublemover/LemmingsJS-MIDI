// Build world primitives once per immutable graph. Projection, drawing and
// hit-testing use the same clipped coordinates for each presented lane.
const shapes = new WeakMap();
export function musicalObjects(graph) {
  if (!graph) return [];
  const saved = shapes.get(graph); if (saved) return saved;
  const objects = [];
  const add = (kind, item, geometry, label, cause) => {
    const id = item.id ?? item.zoneId, box = geometry.bounds;
    const points = geometry.points || [{ x: box.x1, y: box.y1 }, { x: box.x2, y: box.y1 }, { x: box.x2, y: box.y2 }, { x: box.x1, y: box.y2 }];
    const closed = !!box || geometry.kind === 'polygon';
    const xs = points.map(point => point.x), ys = points.map(point => point.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    objects.push(Object.freeze({ kind, objectId: id, label, cause, objectRevision: item.revision ?? graph.revision,
      laneScope: item.laneScope ?? null, disabled: !!item.bypass, direction: item.directionPolicy || null,
      points, closed, bounds: { x, y, width: Math.max(0.001, Math.max(...xs) - x), height: Math.max(0.001, Math.max(...ys) - y) } }));
  };
  for (const item of graph.pickups || []) add('gate', item, item.geometry, 'Gate ' + item.id,
    [item.bypass ? 'Bypassed' : item.trigger, item.directionPolicy, item.pitchMap?.baseCents + ' cents'].join(' · '));
  for (const item of graph.harmonicFields || []) add('zone', item, item.geometry, 'Harmonic field ' + item.id,
    [item.tuning?.id, item.boundary, item.heldPolicy].join(' · '));
  for (const item of graph.acousticMap?.zones || []) add('acoustic', item, item.worldRegion, 'Acoustic zone ' + item.zoneId, 'Spatial send boundary');
  if (Object.isFrozen(graph)) shapes.set(graph, Object.freeze(objects));
  return objects;
}

export function projectMusicalRegion(source, row, origin, extent, width) {
  if (source.laneScope && !source.laneScope.includes(row.lane)) return null;
  const sx = width / extent, sy = row.destinationHeight / row.sourceHeight;
  const left = Math.max(0, (source.bounds.x - origin) * sx - 6), top = Math.max(0, (source.bounds.y - row.sourceY) * sy - 6);
  const right = Math.min(width, (source.bounds.x + source.bounds.width - origin) * sx + 6);
  const bottom = Math.min(row.destinationHeight, (source.bounds.y + source.bounds.height - row.sourceY) * sy + 6);
  if (left >= right || top >= bottom) return null;
  const path = Object.freeze(source.points.map(point => Object.freeze({
    x: (point.x - origin) * sx, y: row.destinationY + (point.y - row.sourceY) * sy
  })));
  return Object.freeze({ lane: row.lane, x: left, y: top + row.destinationY, width: right - left, height: bottom - top,
    path, closed: source.closed });
}

export function hitsMusicalPath(region, point) {
  let inside = false;
  const path = region.path;
  for (let i = 1; i < path.length + (region.closed ? 1 : 0); i++) {
    const a = path[i - 1], b = path[i % path.length], dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    if ((point.x - a.x - t * dx) ** 2 + (point.y - a.y - t * dy) ** 2 <= 36) return true;
    if (region.closed && (a.y > point.y) !== (b.y > point.y) && point.x < a.x + dx * (point.y - a.y) / dy) inside = !inside;
  }
  return inside;
}

export function drawMusicalObject(context, entity, scale, selected) {
  if (!context.beginPath || !context.clip) return;
  for (const region of entity.regions) {
    const points = region.path;
    context.save();
    try {
      context.beginPath(); context.rect(region.x * scale, region.y * scale, region.width * scale, region.height * scale); context.clip();
      context.strokeStyle = selected ? '#ffe49a' : entity.disabled ? '#aab7c7' : entity.kind === 'gate' ? '#68eee3' : entity.kind === 'zone' ? '#d6aaff' : '#ffbb82';
      context.lineWidth = (selected ? 2 : 1.25) * scale;
      if (entity.disabled) context.setLineDash?.([2 * scale, 4 * scale]);
      context.beginPath(); context.moveTo(points[0].x * scale, points[0].y * scale);
      for (const point of points.slice(1)) context.lineTo(point.x * scale, point.y * scale);
      if (region.closed) context.closePath(); context.stroke();
      if (entity.kind === 'gate' && !region.closed) {
        const a = points[0], b = points[1], length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, nx = (b.y - a.y) / length, ny = (a.x - b.x) / length;
        for (const sign of entity.direction === 'positive' ? [1] : entity.direction === 'negative' ? [-1] : [-1, 1]) {
          context.beginPath(); context.moveTo((x - 3 * ny) * scale, (y + 3 * nx) * scale);
          context.lineTo((x + sign * 5 * nx) * scale, (y + sign * 5 * ny) * scale);
          context.lineTo((x + 3 * ny) * scale, (y - 3 * nx) * scale); context.stroke();
        }
      }
      if (selected) for (const point of points) context.strokeRect((point.x - 3) * scale, (point.y - 3) * scale, 6 * scale, 6 * scale);
    } finally { context.restore(); }
  }
}
