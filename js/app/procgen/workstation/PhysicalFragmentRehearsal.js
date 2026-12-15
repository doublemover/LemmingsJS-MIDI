import { captureProcgenCheckpointCooperative, restoreProcgenCheckpoint } from './ProcgenCheckpoint.js';
import { fragmentPlacementCommand } from './PhysicalScoreFragment.js';
import { createCausalMusicEngine } from './CausalMusicEngine.js';
import { createOwnedResourceReservation } from '../../resources/OwnedResourceReservation.js';
import { createProcgenRetirementScope } from '../ProcgenRetirement.js';

const requireSource = (condition, message) => { if (!condition) throw new Error(message); };
export async function rehearsePhysicalFragment({ source, project, plan, createWorld, resourceBudget, signal,
  isCurrent = () => true, horizon = 480, yieldControl = () => new Promise(resolve => setTimeout(resolve, 0)) }) {
  requireSource(Number.isInteger(horizon) && horizon > 0 && horizon <= 4096 && plan.status === 'prepared' && typeof createWorld === 'function',
    'Prepare a compatible fragment and choose a rehearsal of 1–4096 ticks.');
  const check = () => {
    signal?.throwIfAborted();
    requireSource(isCurrent() && source.tickIndex === plan.tick && source.generation === plan.generation && source.terrainRevision === plan.review.terrainRevision,
      'The live source changed during fragment rehearsal.');
  };
  check();
  const workspace = createOwnedResourceReservation({ budget: resourceBudget, category: 'candidate', owner: 'fragment-rehearsal',
    kind: 'detached-physical-fragment', bytes: 32 * 1048576 });
  let candidate = null, engine = null, observer = null;
  try {
    const checkpoint = await captureProcgenCheckpointCooperative(source, { signal, isCurrent, maxGraphBytes: 16 * 1048576 }); check();
    const prepared = await createWorld({ checkpoint, signal });
    requireSource(prepared?.world && prepared.world !== source && typeof prepared.dispose === 'function', 'An independent fragment world is required.');
    candidate = prepared; check();
    const world = candidate.world;
    restoreProcgenCheckpoint(world, checkpoint);
    requireSource(!world.interventionState.pending.length, 'Finish pending interventions before a rehearsal.');
    const command = fragmentPlacementCommand(world, project, plan, 'fragment-rehearsal:' + plan.instance.id);
    // Only cells covered by the admitted placement may be materialized here.
    if (world.terrain) for (const span of plan.terrain.command.spans) {
      for (let chunk = Math.floor(span.x1 / world.terrain.chunkWidth); chunk <= Math.floor((span.x2 - 1) / world.terrain.chunkWidth); chunk++) {
        const lane = Math.floor(span.y / world.laneHeight), x = Math.max(span.x1, chunk * world.terrain.chunkWidth);
        if (!world.terrain.authored?.(world.laneSeeds[lane], chunk)) world._terrainChunk(lane, x);
      }
    }
    requireSource(world.enqueueIntervention(command).status === 'queued', 'The isolated world refused placement.');
    const ids = new Set(plan.instance.objectIds.pickups), crew = new Set(), crossings = [], last = new Map(), periods = [];
    const instruments = new Set(plan.instance.objectIds.instruments);
    let batches = 0, onsets = 0, censored = null, error = null;
    engine = createCausalMusicEngine({ getGraph: () => world.physicalAuthoring.graph, traceLimit: 0, resourceBudget });
    observer = batch => {
      if (error || censored) return;
      try {
        batches++;
        if (batch.completeness.status !== 'complete') { censored = 'incomplete-physical-batch'; return; }
        const intents = engine.processBatch(batch), analysis = engine.physicalAnalysis();
        if (analysis && analysis.completeness?.status !== 'complete') { censored = 'incomplete-pickup-coverage'; return; }
        for (const note of intents) if (note.kind === 'begin' && instruments.has(note.mappingId)) onsets++;
        for (const fact of analysis?.facts || []) {
          if (fact.kind !== 'PickupCrossing' || !ids.has(fact.gateId) || !fact.sourceEventIds?.length || fact.editRetrigger) continue;
          if (crossings.length >= 1024) { censored = 'crossing-capacity'; return; }
          const time = batch.tick - plan.tick - 1 + fact.fraction, key = JSON.stringify([fact.gateId, fact.actorId, fact.direction, fact.transition]);
          const previous = last.get(key); if (previous != null) periods.push({ actorId: fact.actorId, gateId: fact.gateId, ticks: time - previous });
          last.set(key, time); crew.add(fact.actorId);
          crossings.push({ actorId: fact.actorId, gateId: fact.gateId, time, direction: fact.direction, source: fact.sourceEventIds[0] });
        }
      } catch (caught) { error = caught; }
    };
    world.soundEvents.onBatch.on(observer);
    const deadline = performance.now() + 30000;
    for (let index = 0; index < horizon; index++) {
      check(); world.step(0);
      if (error) throw error;
      if (!index) {
        const outcome = world.interventionState.receipts.find(value => value.commandId === command.id);
        requireSource(outcome?.status === 'accepted', 'Isolated placement refused. ' + (outcome?.reason || 'Missing command receipt.'));
      }
      if (world.generation !== plan.generation || batches !== index + 1 || world._failedTick) censored = 'incomplete-world-continuation';
      if (performance.now() > deadline) censored = 'time-limit';
      if (censored) break;
      if ((index & 15) === 15) await yieldControl();
    }
    check();
    return { schema: 'physical-fragment-rehearsal/v1', review: plan.review, status: censored ? 'unknown' : periods.length ? 'observed-repeat' : crossings.length ? 'observed-crossing' : 'unobserved',
      reason: censored, batches, horizon, crew: [...crew], crossings, periods, onsets, output: 'none', timingGuaranteed: false,
      scope: 'fresh detached continuation with the current crew and geometry, no performance output or port guarantee' };
  } finally {
    const cleanup = createProcgenRetirementScope().retire([
      { name: 'observations', run: () => { if (candidate && observer) candidate.world.soundEvents.onBatch.off(observer); } },
      { name: 'semantic-engine', run: () => engine?.dispose() },
      { name: 'isolated-world', run: () => candidate?.dispose() }
    ]);
    await cleanup.completion;
    if (cleanup.outcome !== 'complete') throw Object.assign(new Error('Fragment rehearsal cleanup remains unresolved.'), { retirement: cleanup });
    workspace.release();
  }
}
