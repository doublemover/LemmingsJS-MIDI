import { expect } from 'chai';
import { createWorkstationDirector } from '../js/app/procgen/workstation/WorkstationDirector.js';

const setup = () => {
  const world = { generation: 1, worldId: 'source', laneCount: 8 };
  const actor = { id: 19, x: 80, y: 74, laneIndex: 0 }, moves = [];
  let lock = null;
  const renderer = { actorVisibility: { actorById: id => id === actor.id ? actor : null },
    presentation: { getSnapshot: () => ({ projectionRevision: 15 }) }, motionPolicy: { automaticCamera: true }, camera: { followFrontier() {} } };
  const director = createWorkstationDirector({ world, renderer, blocked: () => lock, reveal: lane => moves.push(lane) });
  const observe = laneId => director.observe({ generation: world.generation, completeness: { status: 'complete' }, facts: [] }, [{ kind: 'begin', laneId }]);
  return { director, moves, observe, actor, world, renderer, lock: value => { lock = value; } };
};
describe('workstation director ownership', () => {
  for (const hz of [30, 60, 144]) it('keeps a single proposal and requires handback after a held edit at ' + hz + ' Hz', () => {
    const f = setup(), { director, moves, observe } = f;
    director.select('director', null, 0); observe(3); observe(7); observe(7);
    for (let index = 1; index <= 2 * hz; index++) director.frame(index * 1000 / hz, 2);
    expect(director.state().proposal).to.equal(7); expect(moves).to.eql([]);
    f.lock('editing'); director.frame(2300, 2);
    for (const time of [4300, 6300, 8300]) {
      director.frame(time, 2); director.select('resume', null, time);
      expect(director.state().reason).to.equal('editing'); expect(moves).to.eql([]);
    }
    f.lock(null);
    for (let index = 0; index < 100; index++) observe(index % 8);
    director.frame(9000, 2); expect(moves).to.eql([]); expect(director.state().proposal).to.equal(null);
    director.select('resume', null, 9100); observe(4);
    for (let index = 1; index <= 3 * hz; index++) director.frame(9100 + index * 1000 / hz, 2);
    expect(moves).to.eql([4]); expect(director.state().intent).to.include({ owner: 'director', generation: 1, targetId: 4, projectionRevision: 15 });
  });
  it('pins independently, follows a transfer, preserves the pin on manual pan and never retargets a missing actor', () => {
    const { director, moves, actor, renderer } = setup();
    director.select('pin', { worldId: 'source', generation: 1, actorId: 19 }, 0);
    expect(moves).to.eql([]); director.select('pinned', null, 0); actor.laneIndex = 6;
    director.frame(1); expect(moves).to.eql([0, 6]); director.manual();
    expect(director.state().pinned.actorId).to.equal(19); expect(renderer.followActorId).to.equal(null);
    director.select('pinned', null, 2); actor.removed = true; director.frame(3);
    expect(director.state().message).to.include('ended'); expect(director.state().mode).to.equal('manual');
    actor.removed = false; director.frame(4); expect(moves).to.eql([0, 6, 6]);
  });
  it('freezes row crops across hidden, modal and reduced-motion holds and forgets stale pins', () => {
    const { director, renderer, world } = setup(); world.laneHeight = 96;
    renderer.workstationRows = [{ lane: 2, sourceY: 210 }];
    director.select('pin', { worldId: 'source', generation: 1, actorId: 19 }, 0);
    for (const reason of ['page hidden', 'dialog open', 'world edit']) {
      director.select('director', null, 0); director.hold(reason);
      expect(renderer.directorCrop.get(2)).to.equal(18); expect(director.state().reason).to.equal(reason);
    }
    director.select('resume', null, 1); renderer.motionPolicy.automaticCamera = false; director.frame(5000);
    expect(director.state().reason).to.equal('reduced motion');
    world.generation++; director.observe({ generation: 2 }, []); expect(director.state().pinned).to.equal(null);
    director.dispose(); expect(renderer.directorCrop).to.equal(null);
  });
});
