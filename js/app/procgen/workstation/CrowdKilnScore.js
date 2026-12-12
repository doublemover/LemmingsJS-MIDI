import { hashData } from '../../../core/CanonicalData.js';
import { createColorationRack } from '../../../midi/content/DubQuarryRack.js';
import { normalizePopulationPolicy } from '../ProcgenPopulationPolicy.js';
import { normalizeWorkerLimits } from '../ProcgenWorkerLimits.js';
import { validateReleaseGesture } from '../ReleaseGesture.js';
import { validateSceneTerrainLayout } from '../SceneTerrainLayout.js';
import { validatePerformanceSceneRecipe } from './PerformanceSceneRecipe.js';
import { validatePerformanceScene } from './PerformanceScene.js';
import { createEmbeddedScenePatch } from './EmbeddedScenePatch.js';
import { SCENE_CROSS_RACK_REQUIREMENT } from './SceneEffectRack.js';

export async function createCrowdKilnScores({ sourceHash, descriptor }) {
  const lanes = [0,1], laneIds = ['kiln-low','kiln-high'], seed = 30703;
  const reference = await createEmbeddedScenePatch({ sourceHash, descriptor, definition: {
    schemaVersion: 2, id: 'scene.kiln.contact', revision: 1, name: 'Kiln contact', author: 'LemmingsJS-MIDI',
    tags: ['original','scene','contact'], engineId: 'worklet-sine', engineVersion: 1,
    parameters: { attackSeconds: .008, decaySeconds: .05, sustain01: .9, releaseSeconds: .08, gain01: .65, pan01: 0 },
    modulations: [], sampleRefs: [], macros: [], causalBindings: [], voicePolicy: { maxVoices: 2, steal: 'reject' }, mix: { gain01: .65, pan01: 0 }
  } });
  const layout = validateSceneTerrainLayout({ schema: 'lemmings-scene-terrain/v1', id: 'terrain.crowd-kiln', revision: 1,
    width: 512, laneHeight: 96, lanes: lanes.map(laneId => ({ laneId, regions: [{ kind: 'solid', x1: 0, x2: 512, y1: 72, y2: 96, color: 0xffb28066 }] })) });
  const release = validateReleaseGesture({ version: 1, id: 'kiln.entry', revision: 1, nominalGapTicks: 54, spreadTicks: 0,
    lanePhase: lanes.map(laneId => ({ laneId, offsetTicks: 0 })), grouping: 'free', clockMode: 'locked', finiteBurstCount: 2,
    phaseStepTicks: 0, liveChangeBoundary: 'next-cohort', paused: false, seed }, 2);
  const instruments = lanes.map(i => ({ id: laneIds[i], sourceKind: 'ContactSpanBegan', sourceLanes: [i], causeKind: 'support',
    pitchCents: 6900 + 1200 * Math.log2(1 + i / 2), velocity01: .8, role: 'held-support', route: 'local' }));
  const contacts = await Promise.all(['ContactSpanBegan','ContactSpanEnded'].map(async id => ({ kind: 'physical-observation', id, revision: 1,
    hash: await hashData({ sourceHash, id, policy: 'kiln-held-support-v1' }), description: 'One tone per actual support lifetime' })));
  return Promise.all(['shared','independent'].map(async join => {
    const id = 'crowd-kiln.' + join;
    const graph = createColorationRack({ recipe:'crowd-kiln', join, laneIds, press01: .8, return01: .3 });
    const recipe = validatePerformanceSceneRecipe({ schema: 'lemmings-physical-score-recipe/v1', id: 'score.' + id, revision: 1,
      sourceHash, seedPolicy: 'scene-seed', assistPolicy: 'manual-only', initialTerrainLayout: layout, initialReleaseGesture: release,
      initialEffectRack: { schema:'lemmings-owner-effect-rack/v1',graph,bypass:'active' },
      actorBirthAbilities: lanes.map(laneId => ({ laneId, climb: false, parachute: false })),
      settings: { laneCount: 2, laneHeight: 96, pack: 1, speed: 3, hazardSpacing: 1024, decoration: 'none',
        workerLimits: normalizeWorkerLimits(), populationPolicy: normalizePopulationPolicy({ scoutsEvery: 0, spawnSpreadTicks: 0 }) },
      terrainFamilies: lanes.map(() => 'crystal') });
    const recipeHash = await hashData(recipe);
    const dependencies = [...contacts, { kind: 'renderer', id: SCENE_CROSS_RACK_REQUIREMENT, revision: 1,
      hash: await hashData({ sourceHash, graph, policy:'post-fader-kiln-pair-v1' }), description:'Two post-fader lanes with ' + join + ' cubic processing' }];
    const scene = validatePerformanceScene({ schema:'lemmings-performance-scene/v1', id, version:1, title:'Crowd Kiln · ' + join,
      description:'Two finite crews sustain 440 and 660 Hz only during ground contact. Compare the shared and independent rehearsals. The shared cubic can add 220 and 880 Hz products without any new attacks. For live use, enable local audio, load saved defaults in Quarry Echo and prepare. Mute either lane to remove its contribution.',
      sourceVersion:{ id:'procgen-workstation-source',revision:2,hash:sourceHash },worldRecipeRef:{ id:recipe.id,revision:1,hash:recipeHash },
      seed, physicalControls:[], causalMappings:{ version:1,revision:1,instruments },
      patchRefs:laneIds.map(laneId => ({ laneId,reference })), mix:laneIds.map(laneId => ({ laneId,gain:.65,pan:0,mute:false,solo:false })),
      initialTransport:{ playing:false,bpm:80,gameSpeed:2,speedMode:'bpm' },tutorialRef:null,
      expectedLandmarks:laneIds.map((sourceObjectId,i) => ({ id:'kiln-contact-' + i, observationKind:'ContactSpanBegan',sourceObjectId,
        consequence:'A support contact opens the ' + (440 + i*220) + ' Hz source.',help:'Remove its actor to end the source and let its release finish.' })),
      requirements:{ required:dependencies,optional:[],substitutableWithNamedApproximation:[] },
      credits:[{name:'LemmingsJS-MIDI',role:'Original two-crew contact study',source:null}],
      cost:{ lanes:2,maximumVoices:4,sharedBodies:0,estimateClass:'authored-upper-bound-not-measured-realtime-capacity' },
      mechanisms:['contact'],density:'sparse',lessonLevel:0 });
    return { scene,recipe,recipeHash,dependencies };
  }));
}
