import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { expect } from 'chai';
import { loadProcgenMasks } from '../../scripts/bench-procgen-lanes.js';
import { createActualScoredWorldFactory } from './actualScoredWorld.js';
import { routeCircuitLayout, routeCircuitGraph } from './actualRouteCircuits.js';
import { createCausalMusicEngine } from '../../js/app/procgen/workstation/CausalMusicEngine.js';
import { captureProcgenCheckpoint, restoreProcgenCheckpoint } from '../../js/app/procgen/workstation/ProcgenCheckpoint.js';
import { createPhysicalFeedbackController } from '../../js/app/procgen/workstation/physical/PhysicalFeedback.js';
import { LemmingStateType } from '../../js/lemmings/LemmingStateType.js';

export async function createOverdubCircuit() {
  const masks = await loadProcgenMasks(), factory = await createActualScoredWorldFactory({ masks });
  const layout = routeCircuitLayout([81]);
  const run = async ({ count = 1, shift = 0, contenders = 1, empty = false, skip = 0, cancelFirst = false } = {}) => {
    const owner = await factory(layout, { empty }), world = owner.world;
    const graph = routeCircuitGraph([81]); delete graph.routes;
    for (const point of graph.pickups[0].geometry.points) point.x += shift;
    graph.feedback = { version: 1, conductors: [], layers: Array.from({ length: contenders }, (_, index) => ({
      id: 'overdub-' + index, revision: 1, enabled: true, baseReferences: [], rules: [{ id: 'bridge', revision: 1,
        source: { kind: 'PickupCrossing', pickupId: 'entry0', direction: 'positive' }, target: { version: 1, kind: 'source-actor' },
        command: { kind: 'assign-worker', parameters: { workerKind: 'builders' } }, fuel: 1, every: 1, offset: 0, refractoryTicks: 1, eligibilityTicks: 0 }]
    })) };
    for (const actor of world.actors) {
      actor.x = 39; actor.y = 80; actor.lookRight = true; actor.setAction(world.actions[LemmingStateType.WALKING]);
    }
    world.configurePhysicalAuthoring(graph);
    const source = captureProcgenCheckpoint(world), rows = [];
    try {
      for (let i = 0; i < count; i++) {
        restoreProcgenCheckpoint(world, source);
        const commands = [], outcomes = [], crossings = [], bricks = [], intents = [];
        const engine = createCausalMusicEngine({ getGraph: () => world.physicalAuthoring.graph, traceLimit: 0 });
        const feedback = createPhysicalFeedbackController({ world, resourceBudget: owner.budget, getGraph: () => world.physicalAuthoring.graph,
          recordInput(input) { commands.push(...input.commands); return { status: 'accepted' }; } });
        const observe = batch => {
          intents.push(...engine.processBatch(batch));
          const analysis = engine.physicalAnalysis();
          for (const fact of analysis.facts) if (fact.kind === 'PickupCrossing' && fact.gateId === 'entry0') crossings.push([batch.tick, fact.observationId]);
          for (const fact of batch.facts) {
            if (['CommandApplied','CommandRejected'].includes(fact.kind)) outcomes.push([batch.tick, fact.kind, fact.commandId, fact.reason ?? null]);
            if (fact.kind === 'TerrainWorkCommitted') bricks.push([batch.tick, fact.parentCauseIds]);
          }
          feedback.observe(batch, analysis);
        };
        world.soundEvents.onBatch.on(observe);
        try {
          feedback.arm({ epoch: 'reset-circuit' });
          if (skip) feedback.muteLayer('overdub-0', true);
          const step = 1000 / [15, 60, 120][i % 3];
          for (let tick = 1; tick <= 120 * (1 + skip); tick++) {
            if (skip && tick === 120 * skip + 1) feedback.muteLayer('overdub-0', false);
            world.step(step * tick);
            if (tick === 1 && cancelFirst) feedback.muteLayer('overdub-0', true);
            if (tick === 16 && !skip && !empty) {
              const revision = world.terrainRevision;
              feedback.muteLayer('overdub-0', true);
              expect(world.terrainRevision).to.equal(revision);
            }
          }
          expect(feedback.diagnostics().fault).to.equal(null);
          expect(world.interventionState.pending).to.be.empty;
          rows.push({ commands: commands.map(value => [value.applyAtTick, value.id, value.causality.sourceOccurrenceId]), outcomes, crossings, bricks,
            attacks: intents.filter(item => item.kind === 'begin').length });
        } finally {
          world.soundEvents.onBatch.off(observe); await feedback.dispose().completion; engine.dispose();
        }
      }
      return rows;
    } finally { await owner.dispose(); }
  };
  return run;
}

if (!isMainThread && workerData?.overdubCircuit) {
  const run = await createOverdubCircuit();
  parentPort.postMessage(await run({ count: 3 }));
}
