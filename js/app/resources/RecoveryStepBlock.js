import { isSealedMidiProjectNode } from '../../midi/project/MidiProjectSnapshot.js';

const keys = 'enabled,degree,note,chord,velocity,duration,probability,probabilityBasis,condition,tie,hold,repeats'.split(',');
const chordKeys=['degrees','inversion','spread'];
const numeric = value => Number.isFinite(value) && !Object.is(value,-0);
const boolean = value => typeof value === 'boolean';
const shape = (value,fields) => {
  if (!value || typeof value!=='object' || Array.isArray(value)) return false;
  const own=Object.keys(value);
  return own.length===fields.length && fields.every((key,index)=>own[index]===key);
};
const simpleStep = step => shape(step,keys) && boolean(step.enabled) && numeric(step.degree) &&
  (step.note===null || numeric(step.note)) && numeric(step.velocity) && numeric(step.duration) && numeric(step.probability) &&
  ['bar','event','pass'].includes(step.probabilityBasis) && boolean(step.tie) && boolean(step.hold) && numeric(step.repeats) &&
  step.condition===null && (step.chord===null || shape(step.chord,chordKeys) && numeric(step.chord.inversion) &&
    numeric(step.chord.spread) && Array.isArray(step.chord.degrees) && step.chord.degrees.length<=8 &&
    Object.keys(step.chord.degrees).length===step.chord.degrees.length && Array.from(step.chord.degrees).every(numeric));

// This is an in-flight representation only. The worker reconstructs fresh
// records before the ordinary recovery validator, JSON codec and checksum.
export function packRecoverySteps(steps) {
  if (!Array.isArray(steps) || steps.length<8 || steps.length>64 || !isSealedMidiProjectNode(steps) ||
      !steps[0] || typeof steps[0].enabled!=='boolean' || Object.keys(steps).length!==steps.length) return null;
  const unique=[], lookup=new Map(), indices=[];
  for (const step of steps) {
    if (!simpleStep(step)) return null;
    const key=JSON.stringify(step);
    let index=lookup.get(key);
    if (index===undefined) {
      index=unique.length;
      if (index>=16) return null;
      lookup.set(key,index); unique.push(step);
    }
    indices.push(index);
  }
  const block=JSON.stringify([unique,indices]);
  return block.length<=4096?block:null;
}

export function unpackRecoverySteps(block) {
  if (typeof block!=='string' || block.length>4096) throw new Error('Invalid recovery step block.');
  const contents=JSON.parse(block);
  if (!Array.isArray(contents) || contents.length!==2) throw new Error('Invalid recovery step envelope.');
  const [unique,indices]=contents;
  if (!Array.isArray(unique) || unique.length<1 || unique.length>16 || !unique.every(simpleStep) ||
      !Array.isArray(indices) || indices.length<8 || indices.length>64 ||
      !indices.every(index=>Number.isSafeInteger(index) && index>=0 && index<unique.length))
    throw new Error('Invalid recovery step dictionary.');
  return indices.map(index=>{
    const step=unique[index];
    return step.chord===null ? {...step} : {...step,chord:{...step.chord,degrees:step.chord.degrees.slice()}};
  });
}

export function stepInventory(steps) {
  let nodes=1, bytes=steps.length*8;
  for (const step of steps) {
    nodes+=13;
    bytes+=STEP_FIELDS + 11*8 + step.probabilityBasis.length*2;
    if (step.chord) {
      const length=step.chord.degrees.length;
      nodes+=3+length; bytes+=CHORD_FIELDS + 8 + length*16;
    }
  }
  return {nodes,bytes};
}
const fieldsCost = fields=>fields.reduce((sum,key)=>sum+key.length*2+16,0);
const STEP_FIELDS=fieldsCost(keys), CHORD_FIELDS=fieldsCost(chordKeys);
