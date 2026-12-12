// Codec identities and numeric view tags are shared by capture, restoration,
// migration and the checked serialized graph contract.
export const CHECKPOINT_VIEW_TYPES = Object.freeze({ Uint8Array, Uint8ClampedArray, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array });

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const CHECKPOINT_COMPONENT_CODECS = Object.freeze({ worldGraph: 2, physicalIdentity: 1, clock: 1,
  terrainAssignments: 1, terrainGrowth: 1, presentationScenery: 1, causalRandom: 1 });
/** @param {unknown} saved */
export const validateCheckpointCodecs = saved => {
  if (!record(saved)) throw new Error('Invalid checkpoint header.');
  if (saved.schema != null && saved.schema !== 'lemmings-procgen-checkpoint' || saved.numericEncoding != null && saved.numericEncoding !== 'typed-f64-sentinels-v2') throw new Error('Unsupported checkpoint schema or numeric encoding.');
  if (!record(saved.physicsAlgorithms) || saved.physicsAlgorithms.causalRandom !== 'fnv1a32-avalanche-v1' || saved.physicsAlgorithms?.populationRandom !== 1 || saved.physicsAlgorithms?.terrainChallenge !== 3) throw new Error('Checkpoint random/terrain source version requires its original runtime; no implicit reseed migration.');
  if (saved.physicsAlgorithms.stallCascade !== 1 && saved.physicsAlgorithms.stallCascade !== 2) throw new Error('Unsupported checkpoint physical policy.');
  const codecs = saved.componentCodecs;
  if (codecs != null && (!record(codecs) || Object.keys(codecs).length !== Object.keys(CHECKPOINT_COMPONENT_CODECS).length ||
      Object.entries(CHECKPOINT_COMPONENT_CODECS).some(([key, version]) => codecs[key] !== version && !(key === 'terrainAssignments' && codecs[key] === 2)))) throw new Error('Unsupported checkpoint component codec.');
};
