import { expect } from 'chai';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';
import { validatePhysicalJunction } from '../js/app/procgen/PhysicalJunctions.js';
import { inspectTerrainInfluence, planTerrainCommand } from '../js/app/procgen/TerrainAuthoringAdapter.js';
import { prepareProjectJunctions } from '../js/app/procgen/workstation/PhysicalJunctionProject.js';
import { alignPhysicalPorts } from '../js/app/procgen/workstation/physical/PhysicalPorts.js';
import { captureProcgenCheckpoint, restoreProcgenCheckpoint } from '../js/app/procgen/workstation/ProcgenCheckpoint.js';
const definition = () => validatePhysicalJunction({ id: 'switch', revision: 1, safetyVersion: 1,
  control: { x1: 100, x2: 102, y1: 10, y2: 12 }, influence: { x1: 90, x2: 112, y1: 0, y2: 40 },
  ports: [{ id: 'in', role: 'inlet', position: { x: 92, y: 30 }, direction: 'right' }, { id: 'out', role: 'outlet', position: { x: 110, y: 30 }, direction: 'right' }],
  configurations: [false, true].map(solid => ({ id: solid ? 'closed' : 'open', outletIds: ['out'], spans: [10, 11].map(y => ({ y, x1: 100, x2: 102, solid })) })) });
const request = (world, id, configurationId = 'closed', extra = {}) => ({ id, transactionId: id, kind: 'junction-request', origin: 'manual', target: { generation: world.generation }, parameters: { request: {
  junctionId: 'switch', authoringRevision: 1, configurationId, policy: 'waitForSafeBoundary', expiryTick: world.tickIndex + 120, ...extra } } });
describe('queued physical junction requests', () => {
  let masks; before(async () => { masks = await loadProcgenMasks(); });
  const ready = () => { const world = new ProcgenLaneWorld({ masks, assists: false }); prepareProjectJunctions(world, [definition()]).commit(); world.step(); return world; };
  it('stores definitions in the shared command queue and atomically applies a mixed solid/opening patch', () => {
    const world = ready(), batches = []; world.soundEvents.onBatch.on(batch => batches.push(batch));
    expect(world.queryJunction('switch').actual).to.equal(null); world.enqueueIntervention(request(world, 'close')); world.step();
    expect(world.hasGroundAt(100, 10)).to.equal(true); expect(world.queryJunction('switch').actual.configurationId).to.equal('closed');
    expect(batches.flatMap(batch => batch.facts).some(fact => fact.kind === 'TerrainWorkCommitted')).to.equal(false);
    world.enqueueIntervention(request(world, 'open', 'open')); world.step(); expect(world.hasGroundAt(100, 10)).to.equal(false);
    const receipt = world.interventionState.receipts.at(-1); expect(receipt.terrain.counts.solidRemoved).to.equal(4); expect(receipt.terrain.junction.passageGuaranteed).to.equal(false); world.dispose();
  });
  it('waits for actual safe influence, not merely empty changed cells, and owns no worker reservation', () => {
    const world = ready(), actor = world.actors[0]; actor.x = 110; actor.y = 55;
    expect(inspectTerrainInfluence(world, definition().influence).status).to.equal('busy');
    const before = world.terrainRevision; world.enqueueIntervention(request(world, 'wait')); world.step();
    expect(world.queryJunction('switch').pending[0].state).to.equal('waiting'); expect(world.terrainRevision).to.equal(before);
    expect(world.hasGroundAt(100, 10)).to.equal(false); actor.x = 40; actor.y = 71; world.step();
    expect(world.hasGroundAt(100, 10)).to.equal(true); expect(world.queryJunction('switch').pending).to.have.length(0); world.dispose();
  });
  it('protects active work claims and refuses unknown actor-action footprints', () => {
    const world = ready(), actor = world.actors[0], action = actor.action;
    world.accessTasks[0] = [{ footprint: { x1: 95, x2: 99, y1: 30, y2: 35 } }]; expect(inspectTerrainInfluence(world, definition().influence).reason).to.equal('claimed-work');
    world.accessTasks[0] = null; actor.x = 100; actor.y = 30; actor.action = { actionName: 'future-unsupported-action' };
    expect(inspectTerrainInfluence(world, definition().influence).reason).to.equal('unknown-actor-footprint'); actor.action = action; world.dispose();
  });
  it('rejects a stale region and cancels or expires waiting input without partial geometry', () => {
    const world = ready(); world.enqueueIntervention(request(world, 'stale')); world.setGroundAt(110, 10); world.step();
    expect(world.interventionState.receipts.at(-1).reason).to.equal('stale-junction-region'); expect(world.hasGroundAt(100, 10)).to.equal(false);
    world.enqueueIntervention(request(world, 'cancel')); expect(world.cancelIntervention('cancel')).to.equal(true); world.step(); expect(world.hasGroundAt(100, 10)).to.equal(false);
    world.enqueueIntervention(request(world, 'expire', 'closed', { expiryTick: world.tickIndex + 1 })); world.step(); expect(world.interventionState.receipts.at(-1).status).to.equal('expired'); world.dispose();
  });
  it('records uncommitted last-wins supersession without aliasing active requests', () => {
    const world = ready(); world.enqueueIntervention(request(world, 'old', 'closed', { coalesce: true })); world.enqueueIntervention(request(world, 'latest', 'open', { coalesce: true }));
    expect(world.interventionState.receipts.at(-1)).to.include({ commandId: 'old', status: 'superseded', supersededBy: 'latest' }); world.step();
    expect(world.hasGroundAt(100, 10)).to.equal(false); expect(world.queryJunction('switch').actual.configurationId).to.equal('open'); world.dispose();
  });
  it('makes definition batches speculative and preserves last-wins updates through project Undo-style revisions', () => {
    const world = new ProcgenLaneWorld({ masks, assists: false }), original = world.interventionState;
    const proposal = prepareProjectJunctions(world, [definition()]); expect(world.interventionState).to.equal(original); proposal.commit();
    const next = { ...definition(), revision: 2 }; prepareProjectJunctions(world, [next]).commit(); world.step(); expect(world.queryJunction('switch').authoringRevision).to.equal(2);
    prepareProjectJunctions(world, []).commit(); world.step(); expect(world.queryJunction('switch')).to.equal(null); world.dispose();
  });
  it('replays twenty safe switches and restores pending requests through actual checkpoint state', () => {
    const a = ready(), b = new ProcgenLaneWorld({ masks, assists: false }); restoreProcgenCheckpoint(b, JSON.parse(JSON.stringify(captureProcgenCheckpoint(a))));
    const left = [], right = []; a.soundEvents.onBatch.on(batch => left.push(batch)); b.soundEvents.onBatch.on(batch => right.push(batch));
    for (let index = 0; index < 20; index++) { const command = request(a, `switch:${index}`, index % 2 ? 'open' : 'closed'); a.enqueueIntervention(command); b.enqueueIntervention(command); a.step(); b.step(); }
    expect(left).to.deep.equal(right); expect(captureProcgenCheckpoint(a)).to.deep.equal(captureProcgenCheckpoint(b));
    a.enqueueIntervention(request(a, 'pending')); restoreProcgenCheckpoint(b, JSON.parse(JSON.stringify(captureProcgenCheckpoint(a)))); expect(b.queryJunction('switch').pending[0].requestId).to.equal('pending'); a.dispose(); b.dispose();
  });
  it('measures real two- and three-way returns, waiting across an occupied approach before switching the next traversal', async () => {
    const { createReturnJunction } = await import('../js/app/procgen/workstation/ScoreRouteJunction.js');
    const { createPhysicalJunctionPresentation } = await import('../js/app/procgen/workstation/PhysicalJunctionPresentation.js');
    const { createCausalMusicEngine } = await import('../js/app/procgen/workstation/CausalMusicEngine.js');
    const { LemmingStateType } = await import('../js/lemmings/LemmingStateType.js');
    const graph = { version: 1, revision: 1, instruments: [{ id: 'return', sourceKind: 'MotionCommitted', gateX: 40,
      crossingDirection: 'positive', pitchCents: 6900, velocity01: 0.7, role: 'arrival', route: 'local' }] };
    for (const branches of [2,3]) {
      const world = new ProcgenLaneWorld({ masks, assists: false, laneCount: 1 });
      const engine = createCausalMusicEngine({ getGraph: () => graph }), arrivals = [], applied = [];
      const observer = createPhysicalJunctionPresentation({ world });
      try {
        world.baseGroundAt = (x,y) => y >= 72 || x === 20 && y >= 50 ? 1 : 0;
        const walker = world.actors[0]; Object.assign(walker, { x: 38, y: 72, lookRight: true });
        walker.setAction(world.actions[LemmingStateType.WALKING]);
        const definition = createReturnJunction({ id: 'switch', branches });
        world.soundEvents.onBatch.on(batch => {
          for (const item of engine.processBatch(batch)) if (item.kind === 'begin') arrivals.push(batch.tick);
          for (const fact of batch.facts) if (fact.kind === 'CommandApplied' && fact.terrain?.junction) applied.push(fact.commandId);
        });
        prepareProjectJunctions(world, [definition]).commit(); world.step(); observer.select('switch');
        const choose = id => {
          expect(world.enqueueIntervention(request(world, 'choose-' + id, id, { expiryTick: world.tickIndex + 300 })).status).to.equal('queued');
          world.step();
        };
        choose('short');
        expect(world.queryJunction('switch').actual?.configurationId, JSON.stringify(world.queryJunction('switch').receipts)).to.equal('short');
        while (world.tickIndex < 40) world.step();
        const revision = world.terrainRevision;
        choose('long');
        expect(world.queryJunction('switch').pending[0].state).to.equal('waiting');
        expect(world.terrainRevision).to.equal(revision);
        while (world.tickIndex < 128) world.step();
        expect(world.queryJunction('switch').actual.configurationId).to.equal('long');
        while (world.tickIndex < 200) world.step();
        if (branches === 3) choose('middle');
        while (world.tickIndex < 490) world.step();
        const observed = observer.read().observed;
        expect(observed.slice(0,branches).map(value => value.outletId)).to.deep.equal(branches === 2 ? ['short','long'] : ['short','long','middle']);
        expect(arrivals.slice(1,branches + 1).map((tick,i) => tick - arrivals[i])).to.deep.equal(branches === 2 ? [120,160] : [120,200,160]);
        expect(applied).to.deep.equal(branches === 2 ? ['choose-short','choose-long'] : ['choose-short','choose-long','choose-middle']);
      } finally { observer.dispose(); engine.dispose(); world.dispose(); }
    }
  });
  it('records twenty actor-free switches with identical observations and no selector-triggered attacks', async () => {
    const { createCausalMusicEngine } = await import('../js/app/procgen/workstation/CausalMusicEngine.js');
    const { createPhysicalJunctionPresentation } = await import('../js/app/procgen/workstation/PhysicalJunctionPresentation.js');
    const graph = { version: 1, revision: 1, instruments: [{ id: 'contact', sourceKind: 'ContactResolved', pitchCents: 6000, velocity01: 0.5, role: 'arrival', route: 'local' }] };
    const run = cadence => {
      const world = new ProcgenLaneWorld({ masks, assists: false, cohorts: true, initialReleaseGesture: {
        version: 1, id: 'rest', revision: 1, nominalGapTicks: 64, spreadTicks: 0, grouping: 'free', clockMode: 'locked', liveChangeBoundary: 'next-cohort', paused: true } });
      const engine = createCausalMusicEngine({ getGraph: () => graph }), observer = createPhysicalJunctionPresentation({ world });
      const rows = [];
      try {
        prepareProjectJunctions(world, [definition()]).commit(); world.step(); observer.select('switch');
        world.soundEvents.onBatch.on(batch => {
          const { state, gap, observed } = observer.read();
          rows.push({ facts: batch.facts, intents: engine.processBatch(batch), gap, observed, actual: state.actual?.configurationId });
        });
        for (let i = 0; i < 20; i++) {
          world.enqueueIntervention(request(world, 'empty-' + i, i % 2 ? 'open' : 'closed'));
          world.step(i * cadence);
        }
        expect(world.activeCount).to.equal(0); expect(rows).to.have.length(20);
        expect(rows.every((row,i) => !row.intents.length && !row.observed.length && row.actual === (i % 2 ? 'open' : 'closed'))).to.equal(true);
        return rows;
      } finally { observer.dispose(); engine.dispose(); world.dispose(); }
    };
    expect(run(1000 / 15)).to.deep.equal(run(1000 / 120));
  });
  it('rejects incompatible ports and conflicting finite patch declarations', () => {
    const [inlet, outlet] = definition().ports; expect(alignPhysicalPorts(outlet, inlet).reasons).to.include('position-mismatch');
    const world = ready(); expect(() => planTerrainCommand({ operation: 'replaceSolid', generation: 1, transactionId: 'bad', spans: [{ x1: 100, x2: 102, y: 10, solid: true }, { x1: 101, x2: 103, y: 10, solid: false }] }, world)).to.throw('Conflicting'); world.dispose();
  });
});
