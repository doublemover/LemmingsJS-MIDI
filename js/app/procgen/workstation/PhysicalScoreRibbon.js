import { projectAxisValue } from './AxisDescriptor.js';

const marks = {
  'work-cycle': 'M-4 3 L0 -4 L4 3 M-2 0 H2',
  encounter: 'M-5 0 L0 -4 L5 0 L0 4 Z', 'contact-span': 'M-5 -2 H5 V2 H-5 Z',
  'action-span': 'M-4 -4 V4 H4 V-4', transfer: 'M-5 3 L4 -3 M-1 -3 H4 V2',
  flight: 'M-5 3 Q0 -10 5 3', travel: 'M-5 0 H5 M2 -3 L5 0 L2 3',
  rest: 'M-3 -4 V4 M3 -4 V4', crossing: 'M-5 0 H5 M0 -5 V5',
  'direction-change': 'M4 -3 H-4 V3 H4 M1 0 L4 3 L1 6',
  intervention: 'M-4 -4 H4 V4 H-4 Z', lifecycle: 'M-4 -4 L4 4 M-4 4 L4 -4',
  'source-event': 'M0 -4 V4'
};
export function scoreMarks(score) {
  if (!score?.axis || !Array.isArray(score.glyphs) || score.glyphs.length > 64 || score.resolution.mode !== 'exact')
    throw new Error('The score ribbon accepts one exact page of up to 64 physical events.');
  const rows = new Map(), columns = new Map();
  const points = score.glyphs.map((glyph, index) => {
    if (!rows.has(glyph.strandId)) rows.set(glyph.strandId, rows.size);
    const row = rows.get(glyph.strandId), axis = projectAxisValue(score.axis, glyph.axis.value);
    const x = axis.status === 'known' && glyph.axis.status === 'known' && !axis.outside ? Math.round(74 + axis.fraction * 532) : 638;
    const key = row + '/' + x;
    columns.set(key, (columns.get(key) || 0) + 1);
    const dropped = glyph.intents.some(intent => intent.sinkEvidence.some(receipt => ['dropped', 'rejected', 'failed'].includes(receipt.status)));
    return { id: glyph.glyphId, index, actorId: glyph.actorId, row, x, key, kind: glyph.kind, dropped, label: glyph.factKind };
  });
  return { rows: rows.size, points, counts: columns };
}

export function createScoreRibbon(document, score, selected) {
  const { points, rows, counts } = scoreMarks(score), height = Math.max(1, rows) * 28 + 20;
  const vector = (tag, attributes, text) => {
    const item = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) item.setAttribute(name, String(value));
    if (text != null) item.textContent = text;
    return item;
  };
  const figure = document.createElement('figure'); figure.className = 'studio-score-ribbon';
  const caption = document.createElement('figcaption');
  caption.textContent = 'Frozen trace · ticks ' + score.requestedCoverage.firstTick + '–' + score.requestedCoverage.lastTick +
    ' · ' + points.length + ' events · select a row below for its exact cause.';
  const svg = vector('svg', { viewBox: '0 0 660 ' + height, role: 'img', 'aria-label': 'Frozen physical score. ' + points.length +
    ' events on ' + rows + ' actor strands. The question mark column contains events without a captured coordinate.' });
  svg.append(vector('text', { x: 633, y: 12 }, '?'));
  if (score.unknownRegions.length) {
    const gap = vector('g', { 'data-coverage': 'uncertain' });
    gap.append(vector('title', {}, score.unknownRegions.slice(0, 8).map(region => region.reason || region.kind).join(', ')));
    // The strip marks uncertainty for the page. Unknown coordinates must not be plotted as exact times.
    gap.append(vector('path', { d: Array.from({ length: 67 }, (_, index) => 'M' + (70 + index * 8) + ' 10 l5 -6').join(' '), stroke: 'currentColor' }));
    svg.append(gap);
  }
  const shown = new Set(), labels = new Set();
  for (const point of points) {
    const { id, row, x, key, dropped, kind } = point, y = 26 + 28 * row;
    if (!labels.has(row)) {
      labels.add(row); svg.append(vector('text', { x: 2, y: y + 4 }, point.actorId == null ? 'World' : '#' + point.actorId),
        vector('path', { d: 'M68 ' + y + ' H612', stroke: 'currentColor', opacity: '.35' }));
    }
    const group = vector('g', { 'data-event-id': id, 'data-score-kind': kind, 'data-score-order': point.index,
      'data-selected': selected === id, transform: 'translate(' + x + ' ' + y + ')' });
    group.append(vector('title', {}, point.label + ' · ' + id + (dropped ? ' · dropped output' : '')));
    if (!shown.has(key)) {
      const count = counts.get(key);
      group.append(vector('path', { d: marks[kind] || marks['source-event'], stroke: 'currentColor', fill: 'none', 'stroke-width': 1.7 }));
      if (count > 1) group.append(vector('text', { x: 5, y: -4 }, '×' + count));
      shown.add(key);
    }
    if (dropped) group.append(vector('path', { d: 'M-3 7 L3 12 M3 7 L-3 12', stroke: 'currentColor', 'stroke-width': 2 }));
    if (selected === id) group.append(vector('circle', { r: 8, stroke: 'currentColor', 'stroke-width': 2, fill: 'none' }));
    svg.append(group);
  }
  const legend = document.createElement('details'), heading = document.createElement('summary');
  heading.textContent = 'Score legend and coverage'; legend.append(heading);
  const explanation = document.createElement('p');
  explanation.textContent = 'Arrows show travel and transfers. Arcs show flight, triangles show work, diamonds show encounters, and bars show contact or rest. A cross below a mark indicates rejected or dropped output. Counts combine events at the same display position. Hatching at the top flags uncertain coverage on this page. Missing evidence stays unknown.';
  legend.append(explanation);
  for (const region of score.unknownRegions.slice(0, 8)) {
    const note = document.createElement('p'); note.textContent = region.kind + ' · ' + (region.reason || 'unknown coverage');
    legend.append(note);
  }
  figure.append(caption, svg, legend); return figure;
}
