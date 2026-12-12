import { hashData } from '../../../core/CanonicalData.js';
import { MATERIAL_RIBBON } from '../../../midi/content/TextureExciter.js';
import { validateSceneTerrainLayout } from '../SceneTerrainLayout.js';
import { validateReleaseGesture } from '../ReleaseGesture.js';
import { normalizeWorkerLimits } from '../ProcgenWorkerLimits.js';
import { normalizePopulationPolicy } from '../ProcgenPopulationPolicy.js';
import { createEmbeddedScenePatch } from './EmbeddedScenePatch.js';
import { validatePerformanceSceneRecipe } from './PerformanceSceneRecipe.js';
import { validatePerformanceScene } from './PerformanceScene.js';

export async function createMaterialRibbonScore({ sourceHash, descriptor }) {
  if (descriptor?.engineId !== 'worklet-texture' || !descriptor.capabilities?.canonicalTextureTravel ||
      !descriptor.parameters.some(field => field.id === 'textureKind' && field.max >= 4))
    throw new TypeError('Material Ribbon requires signed travel and the installed three-material exciter.');
  const reference = await createEmbeddedScenePatch({ sourceHash, descriptor, definition: {
    schemaVersion: 2, id: 'scene.ribbon.sand-cloth-foam', revision: 1, name: 'Material Ribbon', author: 'LemmingsJS-MIDI',
    tags: ['original', 'scene', 'texture', 'signed-travel'], engineId: 'worklet-texture', engineVersion: 1,
    parameters: { attackSeconds: 0.002, decaySeconds: 0, sustain01: 1, releaseSeconds: 0.22, gain01: 0.8, pan01: 0,
      textureKind: 4, roughnessPerPixel: 0.5, dragSlope: 0.8, shade01: 0.55, textureBodySeconds: 0.05,
      textureScope: 0, textureAxis: 0, textureRequireSegments: 0 },
    modulations: [], sampleRefs: [], causalBindings: [], macros: [],
    voicePolicy: { maxVoices: 1, steal: 'reject' }, mix: { gain01: 0.8, pan01: 0 }
  } });
  const initialReleaseGesture = validateReleaseGesture({ version: 1, id: 'ribbon-entry', revision: 1,
    nominalGapTicks: 54, spreadTicks: 0, lanePhase: [{ laneId: 0, offsetTicks: 0 }], grouping: 'free',
    clockMode: 'locked', finiteBurstCount: 1, phaseStepTicks: 0, liveChangeBoundary: 'next-cohort', paused: false, seed: 29179 }, 1);
  const initialTerrainLayout = validateSceneTerrainLayout({ schema: 'lemmings-scene-terrain/v1', id: 'terrain.material-ribbon',
    revision: 1, width: 1024, laneHeight: 96, lanes: [{ laneId: 0, regions: [
      { kind: 'solid', x1: 0, x2: 36 + MATERIAL_RIBBON.sandEnd, y1: 72, y2: 96, color: 0xff87c5e1 },
      { kind: 'solid', x1: 36 + MATERIAL_RIBBON.sandEnd, x2: 36 + MATERIAL_RIBBON.clothEnd, y1: 72, y2: 96, color: 0xffb18abd },
      { kind: 'solid', x1: 36 + MATERIAL_RIBBON.clothEnd, x2: 1024, y1: 72, y2: 96, color: 0xffe5d796 },
      { kind: 'steel', x1: 352, x2: 356, y1: 40, y2: 72, color: 0xffb3cde2 }
    ] }] });
  const recipe = validatePerformanceSceneRecipe({ schema: 'lemmings-physical-score-recipe/v1', id: 'score.material-ribbon',
    revision: 1, sourceHash, seedPolicy: 'scene-seed', assistPolicy: 'manual-only', initialReleaseGesture, initialTerrainLayout,
    settings: { laneCount: 1, laneHeight: 96, pack: 1, speed: 3, hazardSpacing: 1024, decoration: 'none',
      workerLimits: normalizeWorkerLimits(), populationPolicy: normalizePopulationPolicy({ scoutsEvery: 0, spawnSpreadTicks: 0 }) },
    terrainFamilies: ['crystal'] });
  const recipeHash = await hashData(recipe), observation = 'MotionCommitted';
  const dependencies = [{ kind: 'physical-observation', id: observation, revision: 1, hash: await hashData({ buildId: sourceHash, observation, physicalBatch: 1 }),
    description: 'Completed signed horizontal travel from the start of the walk' }];
  const laneId = 'ribbon-lane', mapping = 'ribbon-travel';
  const scene = validatePerformanceScene({ schema: 'lemmings-performance-scene/v1', id: 'material-ribbon', version: 1,
    title: 'Material Ribbon', description: 'Choose the live DSP budget while stopped. Follow a single walker through sand, cloth and foam. The zones are measured from the start of the walk. The steel stop sends the same voice back through the materials. No travel means no new grains.',
    sourceVersion: { id: 'procgen-workstation-source', revision: 2, hash: sourceHash },
    worldRecipeRef: { id: recipe.id, revision: 1, hash: recipeHash }, seed: 29179,
    physicalControls: reference.definition.macros.map(macro => ({ id: macro.id, label: macro.name + ' · next walker', scope: 'sound',
      unit: 'normalized', minimum: 0, maximum: 1, initial: macro.default01, step: 0.01, target: 'patch-macro:' + macro.id + ';onset-only' })),
    causalMappings: { version: 1, revision: 1, instruments: [{ id: mapping, sourceLanes: [0], sourceKind: observation, action: 'walk',
      articulation: { spacingPixels: 1000000, metric: 'axis-projection', orientation: 'signedX', lifetimeScope: 'actorJourney', phaseMode: 'direction-reversing', sustain: true },
      pitchCents: 6000, velocity01: 0.85, role: 'spatial-texture', route: 'local' }] },
    patchRefs: [{ laneId, reference }], mix: [{ laneId, gain: 1, pan: 0, mute: false, solo: false }],
    initialTransport: { playing: false, bpm: 120, gameSpeed: 3, speedMode: 'bpm' }, tutorialRef: null,
    expectedLandmarks: [['sand', 0, 'Irregular sand grains follow visited cells.'], ['cloth', MATERIAL_RIBBON.sandEnd, 'The grains give way to a continuous rub.'],
      ['foam', MATERIAL_RIBBON.clothEnd, 'Air noise and sparse pulses mark the final band.']].map(([id, distance, consequence]) => ({
      id, observationKind: observation, sourceObjectId: mapping, consequence,
      help: 'At ' + distance + ' signed pixels from the start. Follow the reverse crossing on the same voice.' })),
    requirements: { required: dependencies, optional: [], substitutableWithNamedApproximation: [] },
    credits: [{ name: 'LemmingsJS-MIDI', role: 'Original procedural materials and signed route', source: null }],
    cost: { lanes: 1, maximumVoices: 1, sharedBodies: 0, estimateClass: 'authored-upper-bound-not-measured-realtime-capacity' },
    mechanisms: ['travel', 'terrain'], density: 'sparse', lessonLevel: 0 });
  return { scene, recipe, recipeHash, dependencies };
}
