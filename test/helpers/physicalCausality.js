import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ProcgenLaneWorld } from '../../js/app/procgen/ProcgenLaneWorld.js';
import { LemmingStateType as State } from '../../js/lemmings/LemmingStateType.js';
import { createCausalMusicEngine } from '../../js/app/procgen/workstation/CausalMusicEngine.js';
import { captureProcgenCheckpoint, restoreProcgenCheckpoint } from '../../js/app/procgen/workstation/ProcgenCheckpoint.js';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const graph = { version: 1, revision: 1, instruments: [
  { id: 'hammer', sourceKind: 'TerrainWorkCommitted', operationKind: 'build', pitchCents: 6000, velocity01: 0.75, role: 'physical', route: 'local' }
] };

// Only the two starting actions are authored. Physics, masks, completed
// batches, mapping and checkpoint continuation are the production owners.
export function measureBuilderCausality(masks, { builders = 2, lanes = 2, catchUp = false, restore = false,
  listenerFault = false, sinkRefusal = false, mutation = null } = {}) {
  const make = () => new ProcgenLaneWorld({ masks, seed: 42, laneCount: lanes, maxActors: lanes, assists: false });
  const interpret = () => createCausalMusicEngine({ getGraph: () => graph, traceLimit: 0,
    deliver: intents => sinkRefusal ? intents.map(intent => ({ intentId: intent.intentId, status: 'rejected', reason: 'fixture' })) : [] });
  let world = make(), engine = interpret(), error, callbackTime, checkpoint;
  const rows = [], active = new Set(), frames = [];
  const listen = batch => {
    try {
      const facts = batch.facts.filter(fact => fact.kind === 'TerrainWorkCommitted' && fact.operationKind === 'build');
      const source = mutation === 'leader-only' ? { ...batch, facts: batch.facts.filter(fact => fact.actorId == null || fact.actorId === world.actors[0]?.id) }
        : mutation === 'callback-time' ? { ...batch, sourceTimeMs: callbackTime } : batch;
      const intents = engine.processBatch(source);
      const starts = intents.filter(intent => intent.kind === 'begin');
      assert.equal(starts.length, facts.length, 'missing physical onset at tick ' + batch.tick);
      for (const intent of intents) {
        assert.equal(intent.scoreTime.sourceTimeMs, batch.tick * 60, 'callback time replaced physical time at tick ' + batch.tick);
        assert.equal(intent.scoreTime.simTick, batch.tick);
        if (intent.kind === 'begin') {
          assert.ok(facts.some(fact => fact.actorId === intent.actorId && intent.sourceEventIds.includes(fact.eventId)), 'onset has no same-actor cause');
          assert.ok(!active.has(intent.voiceId)); active.add(intent.voiceId);
          rows.push([batch.tick, intent.actorId, intent.pitch.cents, intent.scoreTime.sourceTimeMs, intent.velocity01]);
        }
        if (intent.kind === 'end') assert.ok(active.delete(intent.voiceId), 'unowned release');
      }
      assert.equal(active.size, engine.snapshot().active.length);
      frames.push([batch.tick, batch.sourceTimeMs, facts.map(fact => [fact.actorId, fact.eventId, fact.phase]), intents.map(intent => intent.intentId)]);
    } catch (failure) { error ??= failure; }
  };
  const attach = () => {
    if (listenerFault) world.soundEvents.onBatch.on(() => { throw new Error('isolated observer failure'); });
    world.soundEvents.onBatch.on(listen);
  };
  try {
    for (const actor of world.actors.slice(0, builders)) {
      actor.setAction(world.actions[State.BUILDING]); actor.frameIndex = 8;
    }
    attach();
    for (let tick = 1; tick <= 48; tick++) {
      callbackTime = catchUp ? 2000 + Math.floor(tick / 8) * 160 : tick * 20;
      world.step(callbackTime); if (error) throw error;
      if (tick === 16) {
        const saved = captureProcgenCheckpoint(world), music = engine.snapshot();
        checkpoint = { tick, nodes: saved.graph.nodes.length, physicalIdentity: saved.physicalIdentity, voices: music.active.length };
        if (restore) {
          world.soundEvents.onBatch.off(listen); world.dispose(); engine.dispose();
          world = make(); restoreProcgenCheckpoint(world, saved); engine = interpret(); engine.restore(music); attach();
        }
      }
    }
    world.dispose(); if (error) throw error;
    assert.equal(active.size, 0);
    return { rows, checkpoint, semanticHash: digest(frames), balanced: true };
  } finally { world.soundEvents.onBatch.off(listen); world.dispose(); engine.dispose(); }
}

export function compareBuilderCausality(masks, lanes = 2) {
  const run = options => measureBuilderCausality(masks, { lanes, builders: lanes, ...options });
  const reference = run({});
  assert.equal(reference.rows.length, lanes * 3);
  assert.deepEqual([...new Set(reference.rows.map(row => row[0]))], [1, 17, 33]);
  const transforms = {};
  for (const [name, options] of Object.entries({ catchUp: { catchUp: true }, restore: { restore: true },
    isolation: { listenerFault: true }, refusedOutput: { sinkRefusal: true } })) {
    const alternate = run(options);
    assert.deepEqual(alternate, reference, name);
    transforms[name] = alternate.semanticHash;
  }
  const fewer = run({ builders: lanes - 1 }), silent = run({ builders: 0 });
  assert.deepEqual(fewer.rows, reference.rows.filter(row => row[1] !== reference.rows[lanes - 1][1]));
  assert.deepEqual(silent.rows, []);
  const counterexamples = {};
  for (const [mutation, expected] of [['leader-only', /missing physical onset/], ['callback-time', /callback time replaced physical time/]]) {
    assert.throws(() => run({ mutation, catchUp: true }), error => {
      counterexamples[mutation] = error.message.split('\n')[0]; return expected.test(error.message);
    });
  }
  return { lanes, reference, transforms, fewer: fewer.rows.length, silent: silent.rows.length, counterexamples };
}
