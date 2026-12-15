const cache = new WeakMap();
export function recordBirthCohortSlot(world, laneId, actor = null, reason = null) {
  const startTick = world.cohorts ? world.population.cohortStartTick : world.generationStartTick;
  const id = `${world.worldId}:${world.generation}:cohort:${startTick}`;
  const records = world.birthCohortRecords ||= [];
  let cohort = records.find(record => record.id === id);
  if (!cohort) { cohort = { id, generation: world.generation, scheduledTick: startTick, expectedSlots: world.laneCount, slots: [], status: 'partial' }; records.push(cohort); if (records.length > 32) records.shift(); }
  const slots = cohort.slots;
  let index = slots.length;
  if (index && slots[index - 1].laneId >= laneId) {
    let low = 0;
    while (low < index) {
      const middle = (low + index) >>> 1;
      if (slots[middle].laneId < laneId) low = middle + 1;
      else index = middle;
    }
    if (slots[index]?.laneId === laneId) return id;
  }
  const slot = { laneId, tick: world.tickIndex, actorId: actor?.id ?? null, status: actor ? 'admitted' : 'missed', reason: actor ? null : reason || 'admission-unavailable' };
  if (index === slots.length) slots.push(slot);
  else slots.splice(index, 0, slot);
  cohort.status = cohort.slots.length === cohort.expectedSlots ? 'complete' : 'partial';
  world.birthCohortRevision = (world.birthCohortRevision || 0) + 1;
  return id;
}
export function completedBirthCohorts(world) {
  const previous = cache.get(world);
  if (previous?.revision === world.birthCohortRevision && previous.generation === world.generation) return previous.records;
  const sources = world.birthCohortRecords || [];
  const records = Object.freeze(sources.map(record => {
    // Slots are append-only within a cohort. The oldest cohort can roll
    // off, so use object identity instead of the prior array index.
    const index = previous?.generation === world.generation ? previous.sources.indexOf(record) : -1;
    const prior = index >= 0 ? previous.records[index] : null;
    if (prior && prior.slots.length === record.slots.length && prior.status === record.status) return prior;
    return Object.freeze({ ...record, slots: Object.freeze(record.slots.map(slot => Object.freeze({ ...slot }))) });
  }));
  cache.set(world, { revision: world.birthCohortRevision, generation: world.generation, records, sources: sources.slice() }); return records;
}
export function attachCrewOrigin(world, actor, projectId) {
  const id = `${world.worldId}:crew:${projectId}`;
  actor.crewOriginIds ||= [];
  if (!actor.crewOriginIds.includes(id)) { if (actor.crewOriginIds.length >= 16) actor.crewOriginComplete = false; else actor.crewOriginIds.push(id); }
  return id;
}
