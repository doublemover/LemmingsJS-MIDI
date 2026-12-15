import { expect } from 'chai';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { createThreeHandsScores } from '../js/app/procgen/workstation/ThreeHandsScore.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { LemmingStateType as State } from '../js/lemmings/LemmingStateType.js';
import { createActualScoredWorldFactory } from './helpers/actualScoredWorld.js';

describe('Three Hands shared body score', function() {
  this.timeout(60000);
  it('keeps the original contact, damper and moving observation roles separate on both skins and the modal bar', async () => {
    const [descriptor] = await describeNativeInstrumentEngines([{ engineId: 'worklet-sine', engineVersion: 1, artifactHash: 'b'.repeat(64) }]);
    const scores = await createThreeHandsScores({ sourceHash: 'a'.repeat(64), descriptor });
    const createWorld = await createActualScoredWorldFactory({ masks: await loadProcgenMasks() });
    expect(scores).to.have.length(3);
    for (const { scene, recipe } of scores) {
      const owner = await createWorld(recipe.initialTerrainLayout, { scene, recipe });
      const { world } = owner, batches = [], starts = [], commands = [];
      const engine = createCausalMusicEngine({ getGraph: () => scene.causalMappings });
      const collect = batch => batches.push(batch);
      try {
        world.configurePhysicalAuthoring(scene.causalMappings); world.soundEvents.onBatch.on(collect);
        let damper = null;
        for (let tick = 0; tick < 96; tick++) {
          if (!damper) {
            const middle = world.actors.find(actor => actor.laneIndex === 1 && actor._physicalContactSpan);
            if (middle) { damper = middle; middle.setAction(world.actions[State.BLOCKING]); }
          } else if (tick === 72) damper.setAction(world.actions[State.WALKING]);
          world.step();
          const batch = batches.at(-1); expect(batch.tick).to.equal(tick + 1);
          starts.push(...engine.processBatch(batch).filter(intent => intent.kind === 'begin'));
          commands.push(...engine.bodyPreparations().commands);
        }
        const sources = new Map(batches.flatMap(batch => batch.facts.map(fact => [fact.eventId, fact])));
        expect(starts.length, scene.id).to.be.greaterThan(0);
        for (const start of starts) {
          expect(start.mappingId).to.equal('three-hands-striker');
          expect(sources.get(start.sourceEventIds[0])).to.include({ kind: 'ContactSpanBegan', laneId: 0 });
        }
        const kind = scene.id.endsWith('felt-bridge') ? 'mode-loss' : 'touch';
        const touches = commands.filter(command => command.kind === kind);
        expect(touches.map(value => value.operation), scene.id).to.include.members(['begin','end']);
        expect(touches.every(value => value.actorId === damper.id)).to.equal(true);
        const pickup = commands.filter(command => command.kind === 'pickup-left' && command.operation !== 'end');
        expect(new Set(pickup.map(value => value.position.x)).size, scene.id).to.be.greaterThan(2);
        for (const command of pickup) expect(sources.get(command.sourceEventIds[0]).laneId).to.equal(2);
        expect(commands.some(command => command.voiceId)).to.equal(false);
      } finally { world.soundEvents.onBatch.off(collect); engine.dispose(); await owner.dispose(); }
    }
  });
});
