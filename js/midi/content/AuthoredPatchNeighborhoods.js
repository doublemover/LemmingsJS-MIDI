import { freezeData } from '../../core/CanonicalData.js';

const axis = (id, name, unit, mappings) => ({ id, name, unit, minimum: -1, maximum: 1, default: 0, mappings });
const octave = (parameter, span, unit) => ({ parameter, mode: 'octaves', span, unit });
const offset = (parameter, span, unit) => ({ parameter, mode: 'offset', span, unit });
const neighborhood = (id, name, engineId, axes, constraints = []) => ({ id, version: ['native-modal', 'native-fm', 'worklet-sample'].includes(engineId) ? 2 : 1, name, engineId, engineVersion: 1,
  amount: { name: 'Variation amount', unit: 'normalized', minimum: 0, maximum: 1, default: 0.5, semantics: 'Scale both requested coordinates and a bounded quarter-axis seeded offset.' },
  axes, constraints, qualityRequirements: ['exact-engine-artifact', 'resource-admission', 'finite-reference-render', 'non-silent-reference-gesture'],
  qualification: 'authored-proposal-awaiting-listening-review' });

export const AUTHORED_PATCH_NEIGHBORHOODS = freezeData([
  neighborhood('forge.glass', 'FM Forge', 'native-fm', [
    axis('glass-size', 'Glass size', 'octaves', [octave('modulatorRatio', -0.35, 'ratio'), octave('indexSeconds', 0.45, 's')]),
    axis('hammer-hardness', 'Hammer hardness', 'normalized', [octave('indexStart', 0.65, 'dimensionless'), octave('indexEnd', 0.65, 'dimensionless'), octave('attackSeconds', -0.7, 's')])
  ], [{ kind: 'preserve-order', first: 'indexStart', second: 'indexEnd' }]),
  neighborhood('material.body', 'Modal materials', 'native-modal', [
    axis('body-size', 'Body size', 'octaves', [octave('bodySizeRatio', 0.35, 'ratio'), octave('bodyT60Seconds', 0.55, 's')]),
    axis('strike-hardness', 'Strike hardness', 'normalized', [offset('strikePosition01', 0.2, 'normalized'), octave('attackSeconds', -0.7, 's')])
  ]),
  neighborhood('pluck.material', 'Plucked strings', 'worklet-pluck', [
    axis('string-body', 'String body', 'octaves', [octave('stringT60Seconds', 0.65, 's'), octave('bodyT60Seconds', 0.4, 's')]),
    axis('pick-material', 'Pick material', 'normalized', [offset('excitationBrightness01', 0.3, 'normalized'), offset('damping01', -0.2, 'normalized'), offset('pluckPosition01', -0.08, 'normalized')])
  ]),
  neighborhood('circuit.voice', 'Circuit Workshop voice', 'worklet-sample', [
    axis('circuit-age', 'Circuit age', 'normalized', [octave('sampleLowpassHz', -2.5, 'Hz'), octave('releaseSeconds', 0.5, 's'), offset('sampleLayer2Gain01', -1.2, 'amplitude-linear')]),
    axis('circuit-snap', 'Circuit snap', 'normalized', [offset('sampleVelocityTone01', 0.6, 'normalized'), offset('sampleLayer1Gain01', 1.4, 'amplitude-linear'), offset('attackSeconds', -0.012, 's')])
  ]),
  neighborhood('wind.body', 'Wind and graft body', 'worklet-wind', [
    axis('tube-size', 'Tube size', 'octaves', [octave('acousticLengthRatio', 0.18, 'ratio'), octave('releaseSeconds', 0.3, 's')]),
    axis('air-edge', 'Air edge', 'normalized', [offset('breathLeak01', 0.2, 'normalized'), offset('bite01', 0.08, 'normalized')])
  ])
]);

// The snare atlas contains only body and filtered noise. Preserve the
// fixed pitch and vary the balance of those two audible components.
const snare = freezeData({ ...neighborhood('circuit.voice', 'Circuit Workshop snare', 'worklet-sample', [
  axis('circuit-age', 'Circuit age', 'normalized', [octave('sampleLowpassHz', -4, 'Hz'), offset('sampleVelocityTone01', 0.6, 'normalized')]),
  axis('circuit-snap', 'Circuit snap', 'normalized', [offset('sampleLayer0Gain01', -1.3, 'amplitude-linear'),
    offset('sampleLayer1Gain01', 1.2, 'amplitude-linear'), offset('attackSeconds', -0.02, 's')])
]), version: 3, amount: { name: 'Variation amount', unit: 'normalized', minimum: 0, maximum: 1, default: 0.5,
  semantics: 'Scale the requested coordinates and a seeded offset up to one axis unit. Positive snap favors noise over the tonal body.' },
seededSpan: 1 });

export function findPatchNeighborhood(engineId, neighborhoodId = null, definition = null) {
  const entry = AUTHORED_PATCH_NEIGHBORHOODS.find(row =>
    row.engineId === engineId && (neighborhoodId === null || row.id === neighborhoodId)) || null;
  if (entry?.id !== snare.id) return entry;
  const zones = definition?.sampleMap?.zones, zone = zones?.[0];
  return zones?.length === 1 && ['snare', 'short-snare'].includes(zone.articulationId) &&
    definition.tags?.includes('circuit-workshop') && zone.gainControl === 0 &&
    zone.layers?.some(layer => layer.gainControl === 1) ? snare : entry;
}
