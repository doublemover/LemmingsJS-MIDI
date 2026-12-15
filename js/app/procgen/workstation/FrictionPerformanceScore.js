import { createReturnJunction } from './ScoreRouteJunction.js';
import { hashData } from '../../../core/CanonicalData.js';
import { createEmbeddedScenePatch } from './EmbeddedScenePatch.js';
import { validateSceneTerrainLayout } from '../SceneTerrainLayout.js';
import { validateReleaseGesture } from '../ReleaseGesture.js';
import { normalizeWorkerLimits } from '../ProcgenWorkerLimits.js';
import { normalizePopulationPolicy } from '../ProcgenPopulationPolicy.js';
import { validatePerformanceSceneRecipe } from './PerformanceSceneRecipe.js';
import { validatePerformanceScene } from './PerformanceScene.js';

export async function createFrictionPerformanceScore({ sourceHash, descriptor, brush = false }) {
  if (descriptor?.engineId !== 'worklet-friction' || descriptor.capabilities?.sealedFrictionModel !== true || descriptor.capabilities?.canonicalFrictionTravel !== true || descriptor.maximumVoices < 2) throw new TypeError('Bow Orchard needs its pinned sealed friction engine and canonical motion interface.');
  const bodies = brush ? [['grain', 2, 0.5, 0.55, 0.28], ['plate', 1, 0.25, 0.42, 0.18]] :
    [['hairline', 0, 0.4, 0.12, 0.45], ['glass-drag', 1, 0.25, 0.05, 4]];
  const patches = await Promise.all(bodies.map(async ([name, kind, pressure, body, release]) => {
    const range = kind === 2 ? [0.35, 0.65] : kind ? [0.1, 0.4] : [0.25, 0.55], definition = { schemaVersion: 2, id: (brush ? 'scene.contact-brush.' : 'scene.bow-orchard.') + name, revision: 1, name: brush ? 'Brush · ' + (kind === 2 ? 'Grain' : 'Plate') : 'Bow Orchard · ' + (kind ? 'Glass Drag' : 'Hairline'), author: 'LemmingsJS-MIDI', tags: ['original', 'scene', 'friction', 'actual-motion'], engineId: 'worklet-friction', engineVersion: 1,
      parameters: { attackSeconds: brush ? 0.018 : 0.002, decaySeconds: 0, sustain01: 1, releaseSeconds: release, gain01: 0.6, pan01: 0, frictionKind: kind, frictionDragSlope: brush ? 0.72 : 0.5, frictionPressure01: pressure, frictionContact01: brush ? 0.33 : 0.18, frictionBodyMix01: body, frictionScope: 0, frictionAxis: 0, frictionRequireSegments: 0 },
      modulations: [], sampleRefs: [], causalBindings: [], voicePolicy: { maxVoices: 1, steal: 'reject' }, mix: { gain01: 0.6, pan01: 0 },
      macros: [{ id: 'press', name: 'PRESS', mode: 'onset-only', default01: (pressure - range[0]) / (range[1] - range[0]), smoothingMs: 0, perceptualDirection: 'More normalized friction pressure on new actor bodies; moving held actors also accept existing channel pressure expression.', targets: [{ parameter: 'frictionPressure01', unit: 'normalized', minimum: range[0], maximum: range[1], curve: 'linear', composition: 'replace', clamp: true }] }] };
    return createEmbeddedScenePatch({ sourceHash, descriptor, definition });
  }));
  const laneIds = [0, 1], layout = validateSceneTerrainLayout({ schema: 'lemmings-scene-terrain/v1', id: 'terrain.bow-orchard', revision: 1, width: 1024, laneHeight: 96,
    lanes: laneIds.map(laneId => ({ laneId, regions: [{ kind: 'solid', x1: 0, x2: 1024, y1: 72, y2: 96, color: laneId ? 0xff8fbbbc : 0xffa4b18a }, { kind: 'steel', x1: 896, x2: 900, y1: 40, y2: 72, color: 0xffc2c9bf }] })) });
  const initialReleaseGesture = validateReleaseGesture({ version: 1, id: 'bow-orchard-entry', revision: 1, nominalGapTicks: 54, spreadTicks: 8, lanePhase: [{ laneId: 0, offsetTicks: 0 }, { laneId: 1, offsetTicks: 8 }], grouping: 'free', clockMode: 'locked', finiteBurstCount: 2, phaseStepTicks: 0, liveChangeBoundary: 'next-cohort', paused: false, seed: 29113 }, 2);
  const recipe = validatePerformanceSceneRecipe({ schema: 'lemmings-physical-score-recipe/v1', id: 'score.bow-orchard', revision: 1, sourceHash, seedPolicy: 'scene-seed', assistPolicy: 'manual-only', initialReleaseGesture, initialTerrainLayout: layout,
    settings: { laneCount: 2, laneHeight: 96, pack: 1, speed: 3, hazardSpacing: 1024, decoration: 'none', workerLimits: normalizeWorkerLimits(), populationPolicy: normalizePopulationPolicy({ scoutsEvery: 0, spawnSpreadTicks: 8 }) }, terrainFamilies: ['crystal', 'crystal'] });
  const recipeHash = await hashData(recipe), dependencies = [{ kind: 'physical-observation', id: 'MotionCommitted', revision: 1, hash: await hashData({ buildId: sourceHash, observation: 'MotionCommitted', physicalBatch: 1 }), description: 'Completed signed endpoint motion; no inferred microsegments or elapsed-time bow' }];
  const scene = validatePerformanceScene({ schema: 'lemmings-performance-scene/v1', id: brush ? 'contact-circle.brush' : 'bow-orchard', version: 1,
    title: brush ? 'Contact Circle · Held brush' : 'Bow Orchard',
    description: brush ? 'Select the duet DSP budget while stopped to hear both brushes. Follow the two walking actors. The left brush follows a grainy surface and the right brush excites a low glass plate. Travel supplies the rubbing force. At rest only the body rings. Reverse direction at the steel stop without a fresh attack.' : 'Select the duet DSP budget while stopped for both lanes. Two finite entrants drag Hairline and Glass Drag along a long visible route. The far steel stop reverses actual travel within the same body. Rest supplies no bow work. PRESS changes new actor bodies; held bodies accept channel pressure. This original experimental score still needs stability, browser and listening qualification.',
    sourceVersion: { id: 'procgen-workstation-source', revision: 2, hash: sourceHash }, worldRecipeRef: { id: recipe.id, revision: 1, hash: recipeHash }, seed: 29113,
    physicalControls: [{ id: 'press', label: 'PRESS · new actor bodies', scope: 'sound', unit: 'normalized', minimum: 0, maximum: 1, initial: 0.5, step: 0.01, target: 'patch-macro:press;onset-only;held-channel-pressure-remains-expression' }],
    causalMappings: { version: 1, revision: 1, instruments: laneIds.map(laneId => ({ id: 'bow-orchard-travel-' + laneId, sourceLanes: [laneId], sourceKind: 'MotionCommitted', action: 'walk', articulation: { spacingPixels: 1000000, metric: 'axis-projection', orientation: 'signedX', lifetimeScope: 'actorJourney', phaseMode: 'direction-reversing', sustain: true }, pitchCents: brush ? (laneId ? 5000 : 5200) : laneId ? 6000 : 5700, velocity01: 0.65, role: 'friction-contact', route: 'local' })) },
    patchRefs: patches.map((reference, laneId) => ({ laneId: 'bow-orchard-lane-' + laneId, reference })), mix: laneIds.map(laneId => ({ laneId: 'bow-orchard-lane-' + laneId, gain: 0.5, pan: laneId ? 40 : -40, mute: false, solo: false })), initialTransport: { playing: false, bpm: 120, gameSpeed: 3, speedMode: 'bpm' }, tutorialRef: null,
    expectedLandmarks: [{ id: 'drag-route', observationKind: 'MotionCommitted', sourceObjectId: 'bow-orchard-travel-0', consequence: 'Only committed route motion supplies the held friction force port. Stopped motion adds no work.', help: brush ? 'Enable local audio and Play. Compare the grain and plate. PRESS, DRAG, CONTACT and BODY apply to new brushes. Held actors accept pressure expression.' : 'Enable local audio and Play explicitly. The initial cohort is finite. Compare the two materials, then use existing sound controls and a fresh finite release for an onset PRESS comparison.' }, { id: 'reverse-stop', observationKind: 'MotionCommitted', sourceObjectId: 'terrain.bow-orchard', consequence: 'A real collision at the far stop reverses signed motion without a second source onset.', help: 'Observe the actor and its signed motion receipt. A visual reversal alone is not audio evidence; device and listening qualification remain pending.' }],
    requirements: { required: dependencies, optional: [], substitutableWithNamedApproximation: [] }, credits: [{ name: 'LemmingsJS-MIDI', role: 'Original finite route, sealed friction models and score', source: null }], cost: { lanes: 2, maximumVoices: 2, sharedBodies: 0, estimateClass: 'authored-upper-bound-not-measured-realtime-capacity' }, mechanisms: ['travel', 'terrain'], density: 'sparse', lessonLevel: 0 });
  return { scene, recipe, recipeHash, dependencies };
}

export async function createPalimpsestWalk({ sourceHash, descriptor }) {
  const base = await createFrictionPerformanceScore({ sourceHash, descriptor });
  const junction = createReturnJunction({ id: 'palimpsest-turn', firstX: 192, floorY: 72, branches: 3 });
  const recipe = validatePerformanceSceneRecipe({ ...base.recipe, id: 'score.palimpsest-walk', initialJunctions: [junction] });
  const recipeHash = await hashData(recipe);
  const scene = validatePerformanceScene({ ...base.scene, id: 'palimpsest-walk', title: 'Palimpsest Walk',
    description: 'A walker reads a signed path on the first lane. The second lane keeps a fixed route for comparison. Start with the friction bodies or apply a saved builder phrase through Seed Lab. The original work contacts remain inside the recording. The current walk controls its direction and speed. Choose the duet DSP budget while stopped for wood and glass together.',
    worldRecipeRef: { id: recipe.id, revision: 1, hash: recipeHash },
    expectedLandmarks: [
      { id: 'signed-route', observationKind: 'MotionCommitted', sourceObjectId: 'bow-orchard-travel-0',
        consequence: 'One held voice moves through the recorded material. A turn reverses travel without another strike.',
        help: 'Capture a builder phrase in a physical take and keep a frozen seed. In Seed Lab select Observed travel audio → modal body and bow-orchard-travel-0. Audition and save it, apply it to the first lane, then release a fresh actor.' },
      { id: 'return-wall', observationKind: 'MotionCommitted', sourceObjectId: junction.id,
        consequence: 'Short, middle and long select different turn positions. Only a committed return wall changes the route.',
        help: 'Before the walker reaches the wall, request a branch in Junctions. Wait for its applied receipt. Compare the reversal with the untouched second lane.' }
    ] });
  return { scene, recipe, recipeHash, dependencies: base.dependencies };
}
