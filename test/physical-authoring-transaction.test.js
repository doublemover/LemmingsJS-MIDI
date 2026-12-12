import { registerPhysicalGraphAdmission } from '../js/app/procgen/PhysicalGraphAdmission.js';
import { expect } from 'chai';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';
import { digestPlan } from '../js/app/procgen/TerrainAuthoringAdapter.js';
import { captureProcgenCheckpoint, restoreProcgenCheckpoint } from '../js/app/procgen/workstation/ProcgenCheckpoint.js';
import { createProcgenRecoveryJournal, replayProcgenRecoveryJournal } from '../js/app/procgen/workstation/ProcgenRecoveryJournal.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
const graph = revision => ({ version: 1, revision, instruments: [], pickups: [{ id: 'gate', geometry: { kind: 'segment', points: [{ x: 120, y: 0 }, { x: 120, y: 32 }] } }] });
const command = (world, id = 'author:1') => ({ id, transactionId: id, kind: 'physical-authoring', origin: 'manual', target: { generation: world.generation }, parameters: { authoring: {
  version: 1, operation: 'terrain-and-graph', transactionId: id, expectedRevision: world.physicalAuthoring.revision, expectedJunctionRevision: world.physicalJunctions.revision, expectedGraphDigest: digestPlan(world.physicalAuthoring.graph), graph: graph(world.physicalAuthoring.graph.revision + 1), instances: [], junctions: [],
  terrain: { operation: 'addSolid', transactionId: id, generation: world.generation, spans: [{ x1: 100, x2: 108, y: 10 }] }
} } });
describe('one-boundary physical authoring publication', () => {
  let masks; before(async () => { masks = await loadProcgenMasks(); });
  const ready = () => { const world = new ProcgenLaneWorld({ masks, assists: false }); world.configurePhysicalAuthoring({ version: 1, revision: 1, instruments: [] }); world.soundEvents.onBatch.on(() => {}); return world; };
  it('rebinds canonical journal key order without accepting a changed same-revision graph', () => {
    const world = ready();
    try {
      const authored = graph(2); world.configurePhysicalAuthoring(authored);
      const before = world.physicalAuthoring.graph;
      const canonical = JSON.parse(JSON.stringify(before, (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value));
      world.physicalAuthoring.graph = canonical;
      expect(world.configurePhysicalAuthoring(authored)).to.equal(false);
      expect(world.physicalAuthoring.graph).to.equal(canonical);
      const changed = graph(2); changed.pickups[0].geometry.points[0].x++;
      expect(() => world.configurePhysicalAuthoring(changed)).to.throw('newer revision');
      expect(world.physicalAuthoring.graph).to.equal(canonical);
    } finally { world.dispose(); }
  });
  it('translates three mixed-pitch gates atomically and refuses obsolete, missing, protected or incompatible targets', async () => {
    const { preparePickupEdit, pickupEditSource } = await import('../js/app/procgen/workstation/PhysicalGateEdit.js');
    const world = new ProcgenLaneWorld({ masks, assists: false, laneCount: 3 });
    world.soundEvents.onBatch.on(() => {});
    try {
      const pickups = [0, 1, 2].map(n => ({ id: 'gate' + n, revision: 1, pitchMap: { mode: n === 2 ? 'strings' : 'fixed', baseCents: 6300 + 50 * n },
        laneScope: [n], geometry: { kind: 'segment', points: [{ x: 120 + n * 23, y: n * world.laneHeight + 4 }, { x: 120 + n * 23, y: n * world.laneHeight + 40 }] } }));
      world.configurePhysicalAuthoring({ version: 1, revision: 2, instruments: [], pickups });
      const initial = world.physicalAuthoring.graph, draft = { ids: pickups.map(value => value.id), dx: 4, dy: 0, source: pickupEditSource(world) };
      const plan = overrides => preparePickupEdit(world, { ...draft, ...overrides }, 'author:group');
      expect(() => plan({ ids: ['gate0','missing'] })).to.throw('removed');
      expect(() => plan({ pitch: 6600 })).to.throw('fixed-pitch');
      expect(() => plan({ dy: -200 })).to.throw('world');
      expect(() => preparePickupEdit({ ...world, physicalAuthoring: { ...world.physicalAuthoring,
        instances: [{ objectIds: { pickups: ['gate2'] } }] } }, draft, 'author:protected')).to.throw('fragment');
      const { command, changes } = plan();
      expect(changes.map(item => item.after.geometry.points[0].x)).to.deep.equal([124,147,170]);
      expect(world.physicalAuthoring.graph).to.equal(initial); expect(world.interventionState.pending).to.be.empty;
      expect(world.enqueueIntervention(command).status).to.equal('queued'); world.step();
      expect(world.interventionState.receipts.find(value => value.commandId === command.id).status).to.equal('accepted');
      expect(world.physicalAuthoring.graph.pickups.map(item => item.pitchMap.baseCents)).to.deep.equal([6300,6350,6400]);
      expect(world.physicalAuthoring.graph.pickups.map(item => item.geometry.points[0].x)).to.deep.equal([124,147,170]);
      expect(() => plan()).to.throw('changed');
    } finally { world.dispose(); }
  });
  it('publishes geometry and the effective musical graph before the same completed batch', () => {
    const world = ready(), seen = [], engine = createCausalMusicEngine({ getGraph: () => world.physicalAuthoring.graph });
    world.soundEvents.onBatch.on(batch => { seen.push({ solid: world.hasGroundAt(100, 10), revision: world.physicalAuthoring.graph.revision, intents: engine.processBatch(batch), facts: batch.facts }); });
    world.enqueueIntervention(command(world)); expect(world.hasGroundAt(100, 10)).to.equal(false); expect(world.physicalAuthoring.graph.revision).to.equal(1); world.step();
    expect(seen[0].solid).to.equal(true); expect(seen[0].revision).to.equal(2); expect(seen[0].intents).to.have.length(0); expect(seen[0].facts.filter(fact => fact.kind === 'CommandApplied')).to.have.length(1); expect(world.physicalAuthoring.lastApplied.transactionId).to.equal('author:1'); world.dispose();
  });
  it('rejects all owners when occupancy changes, a mapping changes, or a junction definition wins first', () => {
    for (const change of ['occupancy', 'mapping', 'junction']) { const world = ready(); world.enqueueIntervention(command(world));
      if (change === 'occupancy') { world.actors[0].x = 104; world.actors[0].y = 20; }
      if (change === 'mapping') world.configurePhysicalAuthoring({ version: 1, revision: 3, instruments: [] });
      if (change === 'junction') world.physicalJunctions.revision++;
      world.step(); expect(world.hasGroundAt(100, 10)).to.equal(false); expect(world.physicalAuthoring.revision).to.equal(0); expect(world.interventionState.receipts.at(-1).status).not.to.equal('accepted'); world.dispose(); }
  });
  it('captures pending atomic commands and independently replays authoring configuration plus application', async () => {
    const a = ready(), base = captureProcgenCheckpoint(a), journal = createProcgenRecoveryJournal(a, base), b = ready(); restoreProcgenCheckpoint(b, JSON.parse(JSON.stringify(base)));
    a.configurePhysicalAuthoring({ version: 1, revision: 2, instruments: [] }); a.enqueueIntervention(command(a)); a.step();
    await replayProcgenRecoveryJournal(b, JSON.parse(JSON.stringify(journal.snapshot()))); expect(captureProcgenCheckpoint(b)).to.deep.equal(captureProcgenCheckpoint(a));
    journal.dispose(); a.dispose(); b.dispose();
  });
  it('rejects interpreter resource pressure before either graph or terrain publication', () => {
    const world = ready(), old = world.physicalAuthoring.graph, release = registerPhysicalGraphAdmission(world, () => { throw new Error('observer capacity'); });
    world.enqueueIntervention(command(world)); world.step();
    expect(world.physicalAuthoring.graph).to.equal(old); expect(world.hasGroundAt(100, 10)).to.equal(false);
    expect(world.interventionState.receipts.at(-1).status).to.equal('rejected'); release(); world.dispose();
  });
  it('lets a canceled immediate configuration return staged observer capacity', () => {
    const world = ready(), calls = [], release = registerPhysicalGraphAdmission(world, () => ({ commit: () => calls.push('commit'), cancel: () => calls.push('cancel') }));
    const proposal = world.preparePhysicalAuthoring(graph(2)); proposal.admit(); proposal.cancel();
    expect(calls).to.deep.equal(['cancel']); expect(world.physicalAuthoring.graph.revision).to.equal(1);
    expect(() => proposal.commit()).to.throw('changed'); release(); world.dispose();
  });
  it('cancels an admitted placement without exposing its candidate graph or collision', () => {
    const world = ready(), before = world.physicalAuthoring; world.enqueueIntervention(command(world)); world.cancelIntervention('author:1'); world.step();
    expect(world.physicalAuthoring).to.equal(before); expect(world.hasGroundAt(100, 10)).to.equal(false); world.dispose();
  });
});
