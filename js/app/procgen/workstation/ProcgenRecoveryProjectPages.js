import { isSealedMidiProjectNode } from '../../../midi/project/MidiProjectSnapshot.js';
const schema = 'procgen-recovery-project/v1';
const unsafe = new Set(['__proto__', 'prototype', 'constructor']);
const validKey = key => typeof key === 'string' && key.length > 0 && key.length <= 128 && !unsafe.has(key);
const scalar = value => value === null || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value) || typeof value === 'string' && value.length <= 4096;
const fail = () => { throw new Error('Invalid paged recovery project.'); };

const groupedSchema = 'procgen-recovery-project/v2';
const GROUP_SIZE = 8;
const denseSchema = 'procgen-recovery-project/v3';
const DENSE_GROUP_SIZE = 32;

export function createRecoveryLaneGroups() {
  const groups = new WeakMap();
  return lanes => {
    if (!lanes.every(isSealedMidiProjectNode)) return null;
    const prior = groups.get(lanes[0]);
    if (prior && prior.length === lanes.length && lanes.every((lane, i) => prior[i] === lane)) return prior;
    const group = Object.freeze(lanes.slice()); groups.set(lanes[0], group); return group;
  };
}

export async function encodeRecoveryProject(project, encode, groupLanes = null) {
  if (!project || typeof project !== 'object' || Array.isArray(project) || !Array.isArray(project.procgen?.lanes) || project.procgen.lanes.length > 1024) fail();
  const fields = async (object, excluded) => {
    const keys = Object.keys(object).filter(key => key !== excluded); if (keys.length > 64) fail();
    const result = [];
    for (const key of keys) {
      if (!validKey(key)) fail();
      const descriptor = Object.getOwnPropertyDescriptor(object, key); if (!descriptor || !('value' in descriptor)) fail();
      const value = descriptor.value;
      if (value === undefined) continue;
      if (scalar(value)) result.push({ key, value });
      else if (value && typeof value === 'object' || typeof value === 'string') result.push({ key, page: await encode(value, 'project-field', 16 * 1048576, 129 * 1048576, isSealedMidiProjectNode(value)) });
      else fail();
    }
    return result;
  };
  const top = await fields(project, 'procgen'), procgen = await fields(project.procgen, 'lanes'), lanes = [];
  const source = project.procgen.lanes;
  if (groupLanes && source.length >= 32 && source.every(isSealedMidiProjectNode)) {
    // Amortize the worker startup only for simple, bounded recipe lanes.
    // Larger custom sources retain the eight-lane admission unit.
    const dense = source.length >= 256 && source.every(lane => !lane.instrumentRef && !lane.materialPalette &&
      !lane.timbreTuningSet && !lane.deviceParameters?.length && !lane.ccAutomation?.length &&
      !lane.nativeRouteIntent && !lane.gestureCompatibilityReceipt && Array.isArray(lane.patterns) && lane.patterns.length <= 4);
    const width = dense ? DENSE_GROUP_SIZE : GROUP_SIZE;
    for (let start = 0; start < source.length; start += width) {
      const group = groupLanes(source.slice(start, start + width));
      if (!group || group.some(lane => !lane || typeof lane !== 'object' || Array.isArray(lane))) fail();
      lanes.push(await encode(group, 'project-lanes', group.length * 1048576, group.length * 9 * 1048576, true));
    }
    return { schema: dense ? denseSchema : groupedSchema, fields: top, procgen: { fields: procgen, lanes, count: source.length } };
  }
  for (const lane of project.procgen.lanes) {
    if (!lane || typeof lane !== 'object' || Array.isArray(lane)) fail();
    lanes.push(await encode(lane, 'project-lane', 1048576, 9 * 1048576, isSealedMidiProjectNode(lane)));
  }
  return { schema, fields: top, procgen: { fields: procgen, lanes } };
}

export async function decodeRecoveryProject(layout, decode) {
  if (![schema, groupedSchema, denseSchema].includes(layout?.schema) || !Array.isArray(layout.procgen?.lanes) || layout.procgen.lanes.length > 1024) fail();
  const fields = async (entries, excluded) => {
    if (!Array.isArray(entries) || entries.length > 64) fail();
    const result = {};
    for (const entry of entries) {
      if (!entry || !validKey(entry.key) || entry.key === excluded || Object.hasOwn(result, entry.key) || Object.hasOwn(entry, 'page') === Object.hasOwn(entry, 'value')) fail();
      if (!entry.page && !scalar(entry.value)) fail();
      result[entry.key] = entry.page ? await decode(entry.page) : entry.value;
    }
    return result;
  };
  const project = await fields(layout.fields, 'procgen'), procgen = await fields(layout.procgen.fields, 'lanes'), lanes = [];
  const grouped = layout.schema !== schema, count = layout.procgen.count;
  const width = layout.schema === denseSchema ? DENSE_GROUP_SIZE : GROUP_SIZE;
  if (grouped && (!Number.isSafeInteger(count) || count < (width === DENSE_GROUP_SIZE ? 256 : 32) || count > 1024 || layout.procgen.lanes.length !== Math.ceil(count / width))) fail();
  for (const ref of layout.procgen.lanes) {
    const value = await decode(ref), group = grouped ? value : [value];
    if (!Array.isArray(group) || group.length !== (grouped ? Math.min(width, count - lanes.length) : 1)) fail();
    for (const lane of group) { if (!lane || typeof lane !== 'object' || Array.isArray(lane)) fail(); lanes.push(lane); }
  }
  return { ...project, procgen: { ...procgen, lanes } };
}
