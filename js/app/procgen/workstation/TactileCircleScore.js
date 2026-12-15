import { hashData } from '../../../core/CanonicalData.js';
import { validateSceneTerrainLayout } from '../SceneTerrainLayout.js';
import { validateReleaseGesture } from '../ReleaseGesture.js';
import { normalizeWorkerLimits } from '../ProcgenWorkerLimits.js';
import { normalizePopulationPolicy } from '../ProcgenPopulationPolicy.js';
import { validatePerformanceSceneRecipe } from './PerformanceSceneRecipe.js';
import { validatePerformanceScene } from './PerformanceScene.js';
import { createEmbeddedScenePatch } from './EmbeddedScenePatch.js';

// Center/edge weights describe a chosen observation site. No impact energy,
// anatomical hand position or tuning is inferred from an actor's velocity.
const voices = [
  ['skin', 'Skin bowl', 4800, 0.002, 0.48, [1, 1.59, 2.14, 2.65], [0.65, 0.19, 0.09, 0.03], [0.18, 0.39, 0.24, 0.14]],
  ['block', 'Hollow block', 6600, 0.001, 0.12, [1, 2.73, 4.18, 7.14], [0.59, 0.24, 0.1, 0.04], [0.24, 0.31, 0.22, 0.17]],
  ['shaker', 'Seed shaker', 8200, 0.003, 0.057, [1, 1.41, 2.57, 4.73], [0.18, 0.31, 0.31, 0.17], [0.08, 0.23, 0.34, 0.31]],
  ['felt', 'Felt mallet', 5700, 0.018, 0.69, [1, 2.76, 5.4, 8.93], [0.72, 0.16, 0.045, 0.018], [0.49, 0.32, 0.08, 0.04]]
];
function macro(id, parameter, unit, minimum, maximum, initial, perceptualDirection) {
  return { id, name: id.toUpperCase(), mode: 'onset-only', default01: (initial - minimum) / (maximum - minimum),
    smoothingMs: 0, perceptualDirection, targets: [{ parameter, unit, minimum, maximum, curve: 'linear', composition: 'replace', clamp: true }] };
}
export async function createTactileCircleScores({ descriptor, sourceHash, signal }) {
  if (descriptor?.engineId !== 'native-modal' || descriptor.maximumVoices < 4) throw new TypeError('The contact circle needs four-mode native bodies.');
  const lanes = [0, 1, 2, 3], seed = 23841;
  const layout = validateSceneTerrainLayout({ schema: 'lemmings-scene-terrain/v1', id: 'terrain.contact-circle', revision: 1,
    width: 512, laneHeight: 96, lanes: lanes.map(laneId => ({ laneId, regions: [
      { kind: 'solid', x1: 8, x2: 512, y1: 80, y2: 96, color: 0xff78533c },
      { kind: 'solid', x1: 8, x2: 21, y1: 62, y2: 80, color: 0xff93785a },
      { kind: 'solid', x1: 142 + laneId * 17, x2: 148 + laneId * 17, y1: 62, y2: 80, color: 0xff93785a }
    ] })) });
  const recipe = validatePerformanceSceneRecipe({ schema: 'lemmings-physical-score-recipe/v1', id: 'score.contact-circle',
    revision: 1, sourceHash, seedPolicy: 'scene-seed', assistPolicy: 'manual-only', initialTerrainLayout: layout,
    initialReleaseGesture: validateReleaseGesture({ version: 1, id: 'contact-circle.entrants', revision: 1, nominalGapTicks: 54,
      spreadTicks: 24, lanePhase: lanes.map(laneId => ({ laneId, offsetTicks: laneId * 8 })), grouping: 'free', clockMode: 'locked',
      finiteBurstCount: 16, phaseStepTicks: 0, liveChangeBoundary: 'next-cohort', paused: false, seed }, 4),
    actorBirthAbilities: lanes.map(laneId => ({ laneId, climb: false, parachute: false })),
    settings: { laneCount: 4, laneHeight: 96, pack: 1, speed: 3, hazardSpacing: 1024, decoration: 'none', workerLimits: normalizeWorkerLimits(),
      populationPolicy: normalizePopulationPolicy({ scoutsEvery: 0, spawnSpreadTicks: 24 }) }, terrainFamilies: lanes.map(() => 'crystal') });
  const recipeHash = await hashData(recipe), dependencies = [{ kind: 'physical-observation', id: 'ContactResolved', revision: 1,
    hash: await hashData({ recipeHash, cause: 'wall' }), description: 'Actual wall impact on one of four material rows.' }];
  const scores = [];
  for (const [site, position, damping] of [['center', 0, 1], ['edge', 1, 0.72], ['muted', 0.24, 0.37]]) {
    const patchRefs = [];
    for (const [index, [id, name, , attack, duration, ratios, a, b]] of voices.entries()) {
      signal?.throwIfAborted();
      const attackSeconds = Math.max(0.001, attack * (site === 'edge' ? 0.8 : 1)), bodyT60Seconds = duration * damping;
      const parameters = { attackSeconds, decaySeconds: 0, sustain01: 1, releaseSeconds: Math.min(0.18, bodyT60Seconds),
        gain01: 0.31, pan01: 0, modeCount: 4, bodyT60Seconds, bodySizeRatio: 1, strikePosition01: position, maxBendCents: 0 };
      for (let mode = 0; mode < 4; mode++) Object.assign(parameters, { ['mode' + mode + 'Ratio']: ratios[mode],
        ['mode' + mode + 'T60Scale']: [1, 0.71, 0.46, 0.28][mode], ['mode' + mode + 'GainA']: a[mode], ['mode' + mode + 'GainB']: b[mode] });
      const reference = await createEmbeddedScenePatch({ descriptor, sourceHash, definition: {
        schemaVersion: 2, id: 'contact-circle.' + id + '.' + site, revision: 1, name: name + ' · ' + site, author: 'LemmingsJS-MIDI',
        tags: ['original', 'scene', 'tactile', 'modal', site], engineId: descriptor.engineId, engineVersion: 1, parameters,
        modulations: [], sampleRefs: [], causalBindings: [], mix: { gain01: 0.31, pan01: 0 }, voicePolicy: { maxVoices: 4, steal: 'reject' },
        macros: [
          macro('hardness', 'attackSeconds', 's', attack * 1.3, Math.max(0.0005, attack * 0.7), attackSeconds, 'Shorten the attack of the next physical contact.'),
          macro('body', 'bodyT60Seconds', 's', 0.02, duration * 1.25, bodyT60Seconds, 'Extend the modal decay of the next strike.'),
          macro('edge', 'strikePosition01', 'normalized', 0, 1, position, 'Move from central to edge mode weights at constant pan.'),
          macro('air', 'mode3GainB', 'amplitude-linear', 0, 0.4, b[3], 'Raise the highest edge component as EDGE opens.')
        ] } });
      patchRefs.push({ laneId: 'circle-' + index, reference });
    }
    const scene = validatePerformanceScene({ schema: 'lemmings-performance-scene/v1', id: 'contact-circle.' + site, version: 1,
      title: 'Contact Circle · ' + site, description: 'Sixteen finite entrants across four lanes. Skin bowl, block, seed shaker and felt mallet sound on actual wall impact. The site is an authored choice and intensity is a dimensionless proxy. Change the spacing to hear a new physical arrangement.',
      sourceVersion: { id: 'procgen-workstation-source', revision: 2, hash: sourceHash }, worldRecipeRef: { id: recipe.id, revision: 1, hash: recipeHash }, seed,
      physicalControls: [{ id: 'spread', label: 'SPREAD · later cohorts', scope: 'physical', unit: 'count', minimum: 0, maximum: 53, initial: 24, step: 1, target: 'release-gesture:spreadTicks;next-cohort' },
        { id: 'edge', label: 'EDGE · later strikes', scope: 'sound', unit: 'normalized', minimum: 0, maximum: 1, initial: position, step: 0.01, target: 'patch-macro:edge;next-onset-only' }],
      causalMappings: { version: 1, revision: 1, instruments: lanes.map(index => ({ id: 'circle-contact-' + index, sourceKind: 'ContactResolved',
        sourceLanes: [index], causeKind: 'wall', pitchCents: voices[index][2], role: 'contact-' + voices[index][0], route: 'local', velocity01: 0.65 })) },
      patchRefs, mix: patchRefs.map(({ laneId }, index) => ({ laneId, gain: 0.45, pan: index * 20 - 30, mute: false, solo: false })),
      initialTransport: { playing: false, bpm: 120, gameSpeed: 3, speedMode: 'game' }, tutorialRef: null,
      expectedLandmarks: [{ id: 'wall', observationKind: 'ContactResolved', sourceObjectId: 'circle-contact-0',
        consequence: 'Each actor owns its strike. A new attack requires a new observed wall contact.',
        help: 'Compare the center, edge and muted versions with unchanged entry timing. EDGE controls modal weights on the next contact.' }],
      requirements: { required: dependencies, optional: [], substitutableWithNamedApproximation: [] },
      credits: [{ name: 'LemmingsJS-MIDI', role: 'Original modal contact recipes', source: null }],
      cost: { lanes: 4, maximumVoices: 16, sharedBodies: 0, estimateClass: 'authored-upper-bound-not-measured-realtime-capacity' },
      mechanisms: ['contact', 'terrain'], density: 'medium', lessonLevel: 1 });
    scores.push({ scene, recipe, recipeHash, dependencies });
  }
  return scores;
}
