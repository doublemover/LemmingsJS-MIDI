import { freezeData } from '../../core/CanonicalData.js';
import { validateSoundContentReference } from './SoundContentReference.js';

export const PATCH_MORPHS = freezeData([
  { id: 'wood-glass', name: 'Wood → Glass', engine: 'native-modal',
    endpoints: ['material.timber', 'material.glass'], revisions: [1, 1], macros: ['mass', 'hardness', 'damping', 'hollow'],
    boundary: 'Modal body changes at the midpoint. Existing modes ring out.' },
  { id: 'bubble-acid', name: 'Bubble → Acid', engine: 'worklet-spectrum',
    endpoints: ['spectrum.bubble-reed', 'spectrum.acid-current-dry'], revisions: [2, 2], macros: ['body', 'edge', 'flow', 'ring'],
    boundary: 'Source shape changes at the midpoint. The Acid endpoint is dry.' },
  { id: 'breath-choir', name: 'Breath → Choir', engine: 'worklet-choir',
    endpoints: ['choir.hollow-ooh', 'choir.robot-choir'], revisions: [3, 3], macros: ['vowel', 'breath', 'size', 'chorus'],
    boundary: 'Hollow Ooh changes to Robot Choir at the midpoint. Existing singers retain their articulation.' }
]);

const find = id => {
  const pair = PATCH_MORPHS.find(row => row.id === id);
  if (!pair) throw new Error('Choose a supported authored morph.');
  return pair;
};
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const invalid = () => { throw new Error('The saved morph does not match its exact patch, source or controls.'); };
const position = u => {
  if (!Number.isFinite(u) || u < 0 || u > 1) throw new RangeError('Use a morph position from zero to one.');
  return u;
};

// A single realized endpoint owns each new event. Interpolate in authored
// control space so the normal performance compiler applies log time and
// frequency curves, physical bindings and voice limits exactly once.
export function resolvePatchMorph(id, u, endpoints) {
  return preparePatchMorph(id, endpoints).at(u);
}

export function preparePatchMorph(id, endpoints) {
  const pair = find(id);
  if (!Array.isArray(endpoints) || endpoints.length !== 2) invalid();
  const [a, b] = endpoints.map(validateSoundContentReference);
  if (!a || !b || a.packHash !== b.packHash || a.engineRequirement.artifactHash !== b.engineRequirement.artifactHash ||
      a.engineRequirement.parameterSchemaHash !== b.engineRequirement.parameterSchemaHash) invalid();
  for (const [index, ref] of [a, b].entries()) {
    if (ref.patchId !== pair.endpoints[index] || ref.revision !== pair.revisions[index] || ref.definition.engineId !== pair.engine ||
        ref.assetHashes.length || ref.definition.macros?.length !== 4) invalid();
  }
  const controls = [];
  for (const key of pair.macros) {
    const [left, right] = [a, b].map(ref => ref.definition.macros.find(control => control.id === key));
    if (!left || !right || left.momentary || right.momentary || left.targets.length !== 1 || right.targets.length !== 1) invalid();
    const x = left.targets[0], y = right.targets[0];
    if (x.composition !== 'replace' || !['linear', 'logarithmic'].includes(x.curve) ||
        ['parameter', 'minimum', 'maximum', 'curve', 'unit', 'composition'].some(key => x[key] !== y[key])) invalid();
    controls.push({ key, left: left.default01, right: right.default01 });
  }
  const names = Object.freeze([a.definition.name, b.definition.name]);
  return Object.freeze({ names, at(u) {
    const reference = position(u) < 0.5 ? a : b, macros = {};
    for (const { key, left, right } of controls)
      macros[key] = u === 0 ? left : u === 1 ? right : left + u * (right - left);
    const morph = validatePatchMorph({ version: 1, id, position: u, packHash: a.packHash,
      hashes: [a.definitionHash, b.definitionHash], macros }, reference);
    return Object.freeze({ reference, morph, instrumentControls: Object.freeze({ macros: morph.macros }) });
  } });
}

export function validatePatchMorph(value, reference) {
  const pair = find(value?.id), selected = position(value.position) < 0.5 ? 0 : 1;
  if (value.version !== 1 || !reference || reference.patchId !== pair.endpoints[selected] ||
      reference.revision !== pair.revisions[selected] || value.packHash !== reference.packHash ||
      !Array.isArray(value.hashes) || value.hashes.length !== 2 || !value.hashes.every(hash) ||
      value.hashes[selected] !== reference.definitionHash || reference.definition.engineId !== pair.engine ||
      !value.macros || Object.keys(value.macros).length !== pair.macros.length ||
      !pair.macros.every(key => Number.isFinite(value.macros[key]) && value.macros[key] >= 0 && value.macros[key] <= 1)) invalid();
  return freezeData({ version: 1, id: pair.id, position: value.position, packHash: value.packHash,
    hashes: [...value.hashes], macros: Object.fromEntries(pair.macros.map(k => [k, value.macros[k]])) });
}
