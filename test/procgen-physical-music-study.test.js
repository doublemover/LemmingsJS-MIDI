import { physicalMusicStudyPeakBytes } from '../js/app/procgen/workstation/PhysicalMusicStudyWorkbench.js';
import { expect } from 'chai';
import { summarizePhysicalCounterfactual } from '../js/app/procgen/workstation/PhysicalCounterfactual.js';
import { createResourceBudget } from '../js/app/resources/ResourceBudget.js';
import { createBranchPrefixCache, createBranchPrefixSource } from '../js/app/procgen/workstation/BranchPrefixCache.js';
import { canonicalDataText, hashDataText } from '../js/core/CanonicalData.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';
import { createActualScoredWorldFactory } from './helpers/actualScoredWorld.js';
import { routeCircuitLayout, routeCircuitGraph } from './helpers/actualRouteCircuits.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { createProcgenPhysicalScoreClock } from '../js/app/procgen/workstation/ProcgenPhysicalScoreClock.js';
import { captureCausalPerformanceState } from '../js/app/procgen/workstation/CausalPerformanceState.js';
import { captureProcgenCheckpoint } from '../js/app/procgen/workstation/ProcgenCheckpoint.js';
import { hashProcgenContinuationCheckpoint } from '../js/app/procgen/workstation/ProcgenCheckpointProvenance.js';
import { createProcgenRetirementScope } from '../js/app/procgen/ProcgenRetirement.js';
import { createPhysicalMusicStarterGoal } from '../js/app/procgen/workstation/PhysicalMusicStarter.js';
import { evaluatePhysicalMusicGoal } from '../js/app/procgen/workstation/PhysicalMusicGoal.js';
import { runPhysicalMusicStudy } from '../js/app/procgen/workstation/PhysicalMusicStudy.js';
import { summarizePhysicalMusicSensitivity } from '../js/app/procgen/workstation/PhysicalMusicSensitivity.js';

const runWorkbenchProfileStudy = (input, options) => runPhysicalMusicStudy(input, { estimatedPeakBytes: physicalMusicStudyPeakBytes(input.goal, input.mode), ...options });
const build = 'a'.repeat(64), executionIdentity = { activeExecution: 'bound', buildId: build, closureDigest: 'b'.repeat(64), harnessVersion: 1, stateSchema: 2, assetDigest: 'c'.repeat(64), capabilityProfile: 'browser-background-jobs' };
const mutable = value => JSON.parse(JSON.stringify(value));
const traceRows = study => study.rows.map(row => ({ id: row.id, status: row.status, metrics: row.metrics, traceHash: row.traceHash, continuationHash: row.continuationHash, verification: row.verification }));
describe('real physical musical-goal composition', function() {
  this.timeout(180000);
  let masks;
  before(async () => { masks = await loadProcgenMasks(); });
  const setup = async () => {
    const layout = routeCircuitLayout(), factory = await createActualScoredWorldFactory({ masks }), owner = await factory(layout), world = owner.world, clock = createProcgenPhysicalScoreClock();
    const graph = routeCircuitGraph(); delete graph.routes; world.configurePhysicalAuthoring(graph);
    const engine = createCausalMusicEngine({ world, getGraph: () => world.physicalAuthoring.graph, scoreTimeline: clock, traceLimit: 0 });
    const observe = batch => { clock.observe(batch, { bpm: 120 }); engine.processBatch(batch); }; world.soundEvents.onBatch.on(observe);
    // Let the ordinary initial actors land through real shared actions; never pose their coordinates/action frames.
    for (let tick = 0; tick < 32; tick++) world.step(0);
    world.timer.speedFactor = 0;
    const source = { world: captureProcgenCheckpoint(world), engine: engine.snapshot(), timeline: clock.snapshot(), performance: captureCausalPerformanceState([{ id: 'lane0' }, { id: 'lane1' }]),
      authoring: { graph: world.physicalAuthoring.graph, instances: world.physicalAuthoring.instances, junctions: world.physicalJunctions.definitions }, replay: { version: 2, playing: true, bpm: 120, scoreTimeline: true, nominalSpeed: 3 } };
    let liveWorlds = 0, peakWorlds = 0;
    const createWorld = async () => { const isolated = await factory(layout), scope = createProcgenRetirementScope(); liveWorlds++; peakWorlds = Math.max(peakWorlds, liveWorlds);
      return { world: isolated.world, dispose: () => scope.retire([{ name: 'actual-fixture-world', run: async () => { await isolated.dispose(); liveWorlds--; } }]) }; };
    return { world, source, createWorld, worldOwnership: () => ({ liveWorlds, peakWorlds }), input: { source, projectRevision: 1, applicationBuildId: build, sourceVersions: { physical: 2, musical: 1, applicationBuildId: build }, rootPath: '/' },
      async dispose() { world.soundEvents.onBatch.off(observe); engine.dispose(); await owner.dispose(); } };
  };
  it('keeps independent readers and exact input order even when lookup digests collide', async () => {
    const fixture = await setup(), budget = createResourceBudget({ limitBytes: 128 * 1048576 });
    const cache = createBranchPrefixCache({ resourceBudget: budget, lookupDigest: async () => 'same-bucket', maximumEntries: 2 });
    const leases = [];
    try {
      const continuation = fixture.source, tick = fixture.world.tickIndex;
      const base = { continuation, graph: continuation.authoring.graph, performance: continuation.performance,
        executionIdentity, sourceVersions: fixture.input.sourceVersions, projectRevision: 1, policy: { mode: 'search' }, resourceBudget: budget };
      const source = await createBranchPrefixSource(base);
      const inputs = [{ tick, id: 'first' }, { tick, id: 'second' }];
      const borrow = async (overrides = {}) => {
        const lease = await cache.borrow({ source, inputs, throughTick: tick, ...overrides });
        if (lease) leases.push(lease);
        return lease;
      };
      expect((await cache.remember({ source, inputs, continuation })).status).to.equal('stored');
      expect(await borrow({ inputs: [...inputs].reverse() })).to.equal(null);
      for (const change of [{ projectRevision: 2 }, { executionIdentity: { ...executionIdentity, buildId: 'd'.repeat(64) } },
        { sourceVersions: { ...base.sourceVersions, physical: 3 } }, { policy: { mode: 'comparison' } },
        { graph: { ...base.graph, revision: base.graph.revision + 1 } }, { performance: { ...base.performance, lanes: [] } }]) {
        const changed = await createBranchPrefixSource({ ...base, ...change });
        expect(await borrow({ source: changed })).to.equal(null);
      }
      expect(await borrow({ source: { ...source, assetRefs: [...source.assetRefs, { revision: 7 }] } })).to.equal(null);
      const first = await borrow(), second = await borrow();
      expect(await borrow()).to.equal(null);
      first.read().replay.bpm++;
      expect(second.read().replay.bpm).to.equal(continuation.replay.bpm);
      expect(await second.verify(second.read())).to.equal(true);
      expect(await first.verify(first.read())).to.equal(false);
      expect(cache.state()).to.include({ integrityFailures: 1, entries: 0 });
      expect(() => second.read()).to.throw('retired');
      expect(await borrow()).to.equal(null);
    } finally {
      for (const lease of leases) lease.release();
      await cache.dispose().completion; await fixture.dispose(); expect(budget.diagnostics().accountedBytes).to.equal(0);
    }
  });
  it('cancels pending stores before eviction and joins borrowed checkpoints on disposal', async () => {
    const fixture = await setup(), budget = createResourceBudget({ limitBytes: 128 * 1048576 });
    let blocked = false, notify, resume, reader;
    const entered = new Promise(resolve => { notify = resolve; }), hold = new Promise(resolve => { resume = resolve; });
    const cache = createBranchPrefixCache({ resourceBudget: budget, maximumEntries: 1, lookupDigest: async () => {
      if (blocked) { notify(); await hold; }
      return 'bucket';
    } });
    try {
      const continuation = fixture.source, source = await createBranchPrefixSource({ continuation, graph: continuation.authoring.graph,
        performance: continuation.performance, executionIdentity, sourceVersions: fixture.input.sourceVersions, projectRevision: 1, policy: { mode: 'search' }, resourceBudget: budget });
      await cache.remember({ source, continuation });
      blocked = true;
      const abort = new AbortController(), pending = cache.remember({ source: { ...source, projectRevision: 2 }, continuation, signal: abort.signal });
      await entered; abort.abort(); resume();
      expect((await pending.catch(error => error)).name).to.equal('AbortError');
      expect(cache.state()).to.include({ entries: 1, evictions: 0, busy: false });
      reader = await cache.borrow({ source, throughTick: fixture.world.tickIndex });
      const receipt = cache.dispose(); expect(cache.dispose()).to.equal(receipt);
      expect(() => reader.read()).to.throw('retired');
      expect(budget.diagnostics().accountedBytes).to.be.greaterThan(0);
      reader.release(); await receipt.completion;
      expect(receipt.outcome).to.equal('complete');
    } finally {
      resume(); reader?.release(); await cache.dispose().completion; await fixture.dispose(); expect(budget.diagnostics().accountedBytes).to.equal(0);
    }
  });
  it('preserves the live source on timeout, stale selection and cancellation at the last sample', async () => {
    const fixture = await setup(), before = await hashProcgenContinuationCheckpoint(fixture.source.world);
    try {
      const goal = mutable(createPhysicalMusicStarterGoal()); goal.budgets.wallTimeMs = 1;
      let time = 0;
      const run = options => runWorkbenchProfileStudy({ ...fixture.input, goal, mode: 'sensitivity' }, { createWorld: fixture.createWorld, executionIdentity, ...options });
      const timed = await run({ now: () => time += 5 });
      expect(timed.status).to.equal('timeout'); expect(timed.selected).to.equal(null);
      expect(timed.coverage).to.include({ completeDomain: false, untestedCandidates: 3 });
      delete goal.budgets.wallTimeMs; goal.allowedEdits[0].values = [81];
      for (const stale of [false, true]) {
        let done = false; const controller = new AbortController();
        const outcome = await run({ signal: controller.signal, current: () => !stale || !done, onProgress: () => { done = true; },
          yieldControl: async () => { if (done && !stale) controller.abort(); } }).catch(error => error);
        expect(stale ? outcome.code : outcome.name).to.equal(stale ? 'physical-study-stale' : 'AbortError');
      }
      expect(await hashProcgenContinuationCheckpoint(captureProcgenCheckpoint(fixture.world))).to.equal(before);
      expect(fixture.worldOwnership().liveWorlds).to.equal(0);
    } finally { await fixture.dispose(); }
  });
  it('finds120/160 from real crossings, agrees with a cache-off search and keeps the original source unchanged', async () => {
    const fixture = await setup(), before = await hashProcgenContinuationCheckpoint(captureProcgenCheckpoint(fixture.world));
    try {
      const goal = createPhysicalMusicStarterGoal(), run = cacheEnabled => runWorkbenchProfileStudy({ ...fixture.input, goal, cacheEnabled }, { createWorld: fixture.createWorld, executionIdentity, onProgress: value => { expect(value.completedUnits).to.be.a('number'); expect(Number.isSafeInteger(value.completedUnits)).to.equal(true); expect(value.totalUnits).to.be.at.least(value.completedUnits); expect(value.phase.length).to.be.at.most(64); } });
      const cached = await run(true), baseline = await run(false);
      expect(fixture.worldOwnership()).to.deep.equal({ liveWorlds: 0, peakWorlds: 1 });
      expect(cached.status).to.equal('qualified'); expect(cached.selected.verification.matched).to.equal(true);
      expect(cached.rows.find(row => row.id === cached.selected.candidateId).values['right-wall-0']).to.equal(81);
      expect(cached.rows.find(row => row.id === cached.selected.candidateId).metrics.periods.map(period => period.meanTicks)).to.deep.equal([120, 160]);
      expect(traceRows(cached)).to.deep.equal(traceRows(baseline)); expect(cached.work.logicalTicks).to.equal(1440); expect(cached.work.verificationTicks).to.equal(480);
      expect(cached.selected.auditionContinuation.world.graph.owners.find(owner => owner.name === 'world').props.tickIndex).to.equal(cached.base.tick);
      expect(cached.selected.applyContinuation.world.graph.owners.find(owner => owner.name === 'world').props.tickIndex).to.equal(cached.base.tick + 1);
      expect(await hashProcgenContinuationCheckpoint(captureProcgenCheckpoint(fixture.world))).to.equal(before); expect(fixture.world.interventionState.pending).to.have.length(0);
    } finally { await fixture.dispose(); }
  });
  it('reports real two-tick drift from a one-pixel proposal and preserves the other actor', async () => {
    const fixture = await setup(), goal = mutable(createPhysicalMusicStarterGoal());
    goal.targetOnsets = []; goal.periodGoals = []; goal.periodRatios = []; goal.observationOnly = true;
    goal.allowedEdits[0].values = [82];
    try {
      const result = await runWorkbenchProfileStudy({ ...fixture.input, mode: 'comparison', goal }, { createWorld: fixture.createWorld, executionIdentity });
      const comparison = summarizePhysicalCounterfactual(result);
      expect(result.status).to.equal('compared-fresh');
      expect(result.rows.every(row => row.verification?.matched)).to.equal(true);
      const periods = comparison.observedPeriods.groups;
      expect(periods.find(row => row.mappingId === 'voice0').deltaMeanTicks).to.equal(2);
      expect(periods.find(row => row.mappingId === 'voice1').deltaMeanTicks).to.equal(0);
      expect(comparison.correspondence.onsets.matches.filter(row => row.a.mappingId === 'voice1').every(row => !row.deltaTicks)).to.equal(true);
      expect(comparison.firstMusicalDifference).not.to.equal(null);
      expect(result.work.verificationTicks).to.equal(2 * goal.horizon);
      expect(fixture.worldOwnership()).to.deep.equal({ liveWorlds: 0, peakWorlds: 1 });
    } finally { await fixture.dispose(); }
  });
  it('recomputes a refused prefix in a fresh isolated world with unchanged candidate order', async () => {
    const fixture = await setup(), goal = mutable(createPhysicalMusicStarterGoal());
    goal.allowedEdits = [{ id: 'builder', kind: 'worker-tick', actorId: fixture.world.actors[0].id, skillType: 'builder', values: [401, 405] }];
    goal.skillInventory.builder = 1;
    const run = (cacheEnabled, createWorld) => runPhysicalMusicStudy({ ...fixture.input, mode: 'sensitivity', goal, cacheEnabled }, { createWorld, executionIdentity });
    let refused = 0;
    try {
      const baseline = await run(false, fixture.createWorld), reused = await run(true, fixture.createWorld);
      const recovered = await run(true, options => {
        if (options.checkpoint.graph.owners.find(owner => owner.name === 'world').props.tickIndex > fixture.world.tickIndex) {
          refused++; throw new Error('Injected missing prefix owner');
        }
        return fixture.createWorld(options);
      });
      expect(refused).to.equal(1); expect(reused.work.cache.restoredCheckpoints).to.equal(1);
      expect(traceRows(reused)).to.deep.equal(traceRows(baseline));
      expect(traceRows(recovered)).to.deep.equal(traceRows(baseline));
      expect(recovered.work.computedTicks).to.equal(baseline.work.computedTicks);
      expect(fixture.worldOwnership()).to.deep.equal({ liveWorlds: 0, peakWorlds: 1 });
    } finally { await fixture.dispose(); }
  });
  it('reports121 as unmatched only in its fully enumerated seven-value wall domain', async () => {
    const fixture = await setup();
    try { const result = await runWorkbenchProfileStudy({ ...fixture.input, goal: createPhysicalMusicStarterGoal({ unreachable: true }) }, { createWorld: fixture.createWorld, executionIdentity });
      expect(result.status).to.equal('no-match-in-finite-domain'); expect(result.coverage.completeDomain).to.equal(true); expect(result.rows).to.have.length(7);
      expect(result.rows.map(row => row.metrics.periods[0].meanTicks)).to.deep.equal([114, 116, 118, 120, 122, 124, 126]);
      expect(result.rows.every(row => !row.metrics.requestedMetricsMet)).to.equal(true); expect(result.coverage.claim).to.include('no-continuum-or-universal');
    } finally { await fixture.dispose(); }
  });
  it('samples118/120/122 without interpolating unsafe or untested worlds', async () => {
    const fixture = await setup();
    try { const result = await runWorkbenchProfileStudy({ ...fixture.input, mode: 'sensitivity', goal: createPhysicalMusicStarterGoal() }, { createWorld: fixture.createWorld, executionIdentity }), report = summarizePhysicalMusicSensitivity(result);
      expect(report.samples.map(sample => sample.periods[0].meanTicks)).to.deep.equal([118, 120, 122]); expect(report.domain.completeFiniteGrid).to.equal(true);
      expect(report.edges.every(edge => edge.continuousSafetyClaim === false && edge.continuousDerivativeClaim === false)).to.equal(true);
      expect(report.samples.every(sample => sample.safetyFailures.length === 0)).to.equal(true); expect(result.selected).to.equal(null);
    } finally { await fixture.dispose(); }
  });
  it('cannot use one actual attack for two simultaneous desired onsets', () => {
    const goal = mutable(createPhysicalMusicStarterGoal()); goal.periodGoals = []; goal.periodRatios = []; goal.requiredCauseKinds = [];
    goal.targetOnsets = [{ time: 12, tolerance: 0, mappingId: 'voice0' }, { time: 12, tolerance: 0, mappingId: 'voice0' }];
    const result = evaluatePhysicalMusicGoal(goal, [{ intentId: 'one-real-attack', timeTicks: 12, mappingId: 'voice0' }]);
    expect(result.matched).to.have.length(1); expect(result.missedTargets).to.have.length(1); expect(result.requestedMetricsMet).to.equal(false);
  });
  it('counts logical work independently of prefix savings across64 late skill siblings', async () => {
    const fixture = await setup(), goal = mutable(createPhysicalMusicStarterGoal());
    goal.allowedEdits = [{ id: 'late-builder', kind: 'worker-tick', actorId: fixture.world.actors[0].id, skillType: 'builder', values: Array.from({ length: 64 }, (_, index) => 401 + index) }];
    goal.skillInventory.builder = 1;
    try { const result = await runWorkbenchProfileStudy({ ...fixture.input, mode: 'sensitivity', goal }, { createWorld: fixture.createWorld, executionIdentity });
      expect(result.rows).to.have.length(64); expect(result.rows.every(row => row.completed === true), result.rows.find(row => row.reason)?.reason).to.equal(true);
      expect(result.rows.every(row => row.trace.causeKinds.includes('sfx:builder-step'))).to.equal(true);
      const retained = canonicalDataText(result.rows, { maxBytes: 4 * 1048576, maxNodes: 1 + 64 * 32768 });
      expect(result.work.retainedResultBytes).to.equal(retained.bytes.length); expect(result.work.retainedResultNodes).to.equal(retained.nodes);
      expect(retained.bytes.length).to.be.at.most(4 * 1048576);
      for (const row of result.rows) {
        const packed = row.trace.correspondence, decoded = packed.indices.map(index => packed.dictionary[index]);
        expect(packed.schema).to.equal('lemmings-physical-cause-dictionary/v1'); expect(decoded).to.have.length(packed.count);
        expect(await hashDataText(canonicalDataText(decoded).text)).to.equal(packed.sha256);
        expect(decoded.some(cause => cause[0] === 'sfx:builder-step' && cause[1] === fixture.world.actors[0].id && cause[2] === 0)).to.equal(true);
      } expect(result.work.logicalTicks).to.equal(30720); expect(result.work.cache.restoredCheckpoints).to.be.greaterThan(0);
      expect(result.work.computedTicks).to.be.lessThan(30720 * .35); expect(result.work.restoredTicks).to.be.greaterThan(0); expect(result.work.restoreMs).to.be.at.least(0);
      expect(result.work.verificationTicks).to.equal(0); expect(result.work.cache.reservedBytes).to.be.greaterThan(0);
    } finally { await fixture.dispose(); }
  });
});
