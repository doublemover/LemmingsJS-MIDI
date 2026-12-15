import { createEmbeddedScenePatch } from './EmbeddedScenePatch.js';
import { validatePerformanceScene } from './PerformanceScene.js';

// One modal bank per tool. Contacts come from the existing work-operation
// mapping so station requests and animation frames cannot sound a tool.
const tools = {
  rivet: ['Steel rivet', [1, 2310 / 900, 4.9, 6.2], 900, 0.002, 0.18, [1, 0.5, 0.16, 0.08]],
  spring: ['Coiled spring', [1, 1.39, 2.21, 4.58], 178, 0.004, 0.54, [1, 0.85, 0.57, 0.22]],
  ratchet: ['Ratchet tooth', [1, 1.08, 2.88, 3.1], 742, 0.001, 0.06, [1, 0.75, 0.8, 0.65]],
  stone: ['Buried stone', [1, 1.52, 2.18, 3.82], 285, 0.007, 0.32, [1, 0.78, 0.26, 0.13]],
  gear: ['Clock gear', [1, 2.06, 3.03, 5.82], 481, 0.002, 0.09, [1, 0.68, 0.56, 0.15]],
  beam: ['Scaffold beam', [1, 2.74, 5.31, 9.24], 211, 0.004, 0.21, [1, 0.42, 0.32, 0.12]]
};
const kits = {
  construction: { build: 'rivet', mine: 'stone', bash: 'beam' },
  subterranean: { build: 'beam', mine: 'spring', bash: 'stone' },
  clockwork: { build: 'gear', mine: 'ratchet', bash: 'spring' }
};
function macro(id, parameter, unit, minimum, maximum, value, perceptualDirection) {
  return { id, name: id.toUpperCase(), mode: 'onset-only', default01: (value - minimum) / (maximum - minimum),
    smoothingMs: 0, perceptualDirection, targets: [{ parameter, unit, minimum, maximum, curve: 'linear', composition: 'replace', clamp: true }] };
}
export async function createWorkshopFoleyScores({ sourceHash, descriptor, scores, signal }) {
  if (descriptor?.engineId !== 'native-modal' || descriptor.maximumVoices < 12) throw new TypeError('Workshop tools need the bounded native modal bank.');
  const references = new Map(), result = [];
  for (const [id, [name, ratios, , attack, decay, scales]] of Object.entries(tools)) {
    signal?.throwIfAborted();
    const parameters = { attackSeconds: attack, decaySeconds: 0, sustain01: 1, releaseSeconds: 0.05,
      gain01: 0.36, pan01: 0, modeCount: 4, bodyT60Seconds: decay, bodySizeRatio: 1, strikePosition01: 0.2, maxBendCents: 0 };
    for (let i = 0; i < 4; i++) Object.assign(parameters, { ['mode' + i + 'Ratio']: ratios[i], ['mode' + i + 'T60Scale']: scales[i],
      ['mode' + i + 'GainA']: [0.61, 0.23, 0.1, 0.04][i], ['mode' + i + 'GainB']: [0.17, 0.3, 0.32, 0.18][i] });
    const reference = await createEmbeddedScenePatch({ descriptor, sourceHash, definition: {
      schemaVersion: 2, id: 'workshop.foley.' + id, revision: 1, name, author: 'LemmingsJS-MIDI',
      tags: ['original', 'scene', 'mechanical', 'tool-contact'], engineId: descriptor.engineId, engineVersion: 1,
      parameters, modulations: [], sampleRefs: [], mix: { gain01: parameters.gain01, pan01: 0 }, voicePolicy: { maxVoices: 4, steal: 'reject' },
      causalBindings: [{ id: 'solid-effort', sourceKind: 'TerrainWorkCommitted', payloadField: 'changedSolidCells', target: 'gain01',
        unit: 'cells', inputMin: 0, inputMax: 32, outputUnit: 'ratio', outputMin: 0.5, outputMax: 1.25, curve: 'linear',
        composition: 'scale', mode: 'onset-only', smoothingMs: 0 }],
      macros: [
        macro('force', 'attackSeconds', 's', attack * 2, attack * 0.5, attack, 'Shorten the tool attack. Changed solid cells independently scale its intensity.'),
        macro('rust', 'strikePosition01', 'normalized', 0, 1, 0.2, 'Favor the upper metallic modes on later work contacts.'),
        macro('scale', 'bodySizeRatio', 'ratio', 0.8, 1.2, 1, 'Larger tools lower all four resonances without changing work speed.'),
        macro('chamber', 'bodyT60Seconds', 's', decay * 0.5, decay * 1.5, decay, 'Extend this private tool response on later strikes.')
      ] } });
    references.set(id, reference);
  }
  for (const base of scores) for (const [kit, mapping] of Object.entries(kits)) {
    signal?.throwIfAborted();
    const original = base.scene, graph = original.causalMappings;
    const names = graph.instruments.map(instrument => mapping[instrument.operationKind]);
    const scene = validatePerformanceScene({ ...original, id: 'workshop-foley.' + kit + '.' + original.id.split('.')[1],
      title: 'Mechanical Workshop · ' + kit + ' · ' + names.map(name => tools[name][0]).join(' / '),
      description: 'Arm Physical feedback before Play to assign the workers at their stations. Each successful solid edit strikes its own tool. The number of changed cells scales the next onset from 0.5 to 1.25 over 0–32 cells. It is a relative intensity proxy. Protected, canceled and exhausted attempts stay silent. Compare the same benches in the other two kits.',
      causalMappings: { ...graph, instruments: graph.instruments.map((instrument, i) => ({ ...instrument,
        pitchCents: 6900 + 1200 * Math.log2(tools[names[i]][2] / 440), role: 'workshop-' + names[i] })) },
      patchRefs: original.patchRefs.map((patch, i) => ({ laneId: patch.laneId, reference: references.get(names[i]) })),
      physicalControls: original.physicalControls.map(control => control.id === 'damp'
        ? { ...control, id: 'chamber', label: 'CHAMBER · later tool resonance', target: 'patch-macro:chamber;next-onset-only' } : control),
      cost: { ...original.cost, maximumVoices: names.length * 4 },
      expectedLandmarks: [...original.expectedLandmarks, { id: 'tool-work', observationKind: 'TerrainWorkCommitted',
        sourceObjectId: graph.instruments[0].id, consequence: 'The first successful edit excites ' + tools[names[0]][0] + '. Its four resonances share one onset.',
        help: 'Inspect the changed cells and phase. Compare FORCE and RUST, then move the next crew with STAGGER.' }] });
    result.push({ ...base, scene });
  }
  return result;
}
