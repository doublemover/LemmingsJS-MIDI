import { renderPhysicalStudyCue } from '../js/app/procgen/workstation/PhysicalStudyCue.js';
import { physicalMusicStudyPeakBytes } from '../js/app/procgen/workstation/PhysicalMusicStudyWorkbench.js';
import { expect } from 'chai';
import { validatePhysicalJunction } from '../js/app/procgen/PhysicalJunctions.js';
import { prepareProjectJunctions } from '../js/app/procgen/workstation/PhysicalJunctionProject.js';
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
  const setup = async ({ cohorts = false } = {}) => {
    const layout = routeCircuitLayout(), factory = await createActualScoredWorldFactory({ masks });
    const settings = cohorts ? { recipe: { settings: { speed: 3, populationPolicy: {}, workerLimits: {} },
      initialReleaseGesture: { version: 1, id: 'study-spray', revision: 1, nominalGapTicks: 64, spreadTicks: 0, grouping: 'free',
        finiteBurstCount: 2, clockMode: 'locked', liveChangeBoundary: 'next-cohort', seed: 42 } } } : {};
    const owner = await factory(layout, settings), world = owner.world, clock = createProcgenPhysicalScoreClock();
    const graph = routeCircuitGraph(); delete graph.routes; world.configurePhysicalAuthoring(graph);
    const engine = createCausalMusicEngine({ world, getGraph: () => world.physicalAuthoring.graph, scoreTimeline: clock, traceLimit: 0 });
    const observe = batch => { clock.observe(batch, { bpm: 120 }); engine.processBatch(batch); }; world.soundEvents.onBatch.on(observe);
    // Let the ordinary initial actors land through real shared actions; never pose their coordinates/action frames.
    for (let tick = 0; tick < 32; tick++) world.step(0);
    world.timer.speedFactor = 0;
    const capture = () => ({ world: captureProcgenCheckpoint(world), engine: engine.snapshot(), timeline: clock.snapshot(), performance: captureCausalPerformanceState([{ id: 'lane0' }, { id: 'lane1' }]),
      authoring: { graph: world.physicalAuthoring.graph, instances: world.physicalAuthoring.instances, junctions: world.physicalJunctions.definitions }, replay: { version: 2, playing: true, bpm: 120, scoreTimeline: true, nominalSpeed: 3 } });
    const source = capture();
    let liveWorlds = 0, peakWorlds = 0;
    const createWorld = async () => { const isolated = await factory(layout, settings), scope = createProcgenRetirementScope(); liveWorlds++; peakWorlds = Math.max(peakWorlds, liveWorlds);
      return { world: isolated.world, dispose: () => scope.retire([{ name: 'actual-fixture-world', run: async () => { await isolated.dispose(); liveWorlds--; } }]) }; };
    return { world, source, capture, createWorld, worldOwnership: () => ({ liveWorlds, peakWorlds }), input: { source, projectRevision: 1, applicationBuildId: build, sourceVersions: { physical: 2, musical: 1, applicationBuildId: build }, rootPath: '/' },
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
      expect(summarizePhysicalMusicSensitivity(timed).qualification.ratioCoverage[0]).to.include({ preservedAtDeclaredPoints: false, untested: 3 });
      let elapsed = 0;
      const partial = await runWorkbenchProfileStudy({ ...fixture.input, goal, mode: 'search' }, { createWorld: fixture.createWorld, executionIdentity,
        now: () => elapsed, onProgress: progress => { if (progress.completedUnits === 1) elapsed = 2; } });
      expect(partial.status).to.equal('timeout'); expect(partial.selected).to.equal(null);
      expect(partial.rows).to.have.length(1); expect(partial.rows[0].completed).to.equal(true);
      expect(partial.coverage.untestedCandidates).to.equal(2); expect(partial.work.verificationTicks).to.equal(0);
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
  it('keeps new descendants branch-local and labels truncated correspondence even when numeric IDs coincide', () => {
    const event = (actorId, tick) => ({ identity: 'travel', eventId: 'e-' + actorId + '-' + tick, actorId, tick, position: { x: tick }, kind: 'Travel', sourceEventIds: [] });
    const branch = (reference, shift) => ({ reference, id: reference ? 'a' : 'b', trace: { causeObservations: [event(1, 1), event(1, 2 + shift), event(2, 3)] } });
    const result = summarizePhysicalCounterfactual({ schema: 'lemmings-physical-music-study/v1', mode: 'comparison', goal: { id: 'two', revision: 1 },
      rows: [branch(true, 0), branch(false, 1)], constraints: { actorIds: [1] } }, { maximumPairs: 1 });
    expect(result.correspondence.causes).to.include({ matchedCount: 2, addedCount: 1, missingCount: 1, omittedMatchedRecords: 1, completeRecordList: false });
    expect(result.correspondence.causes.added[0]).to.include({ branch: 'B', actorId: 2 });
    expect(result.emptyDifference).to.equal(false);
  });
  it('reports real two-tick drift from a one-pixel proposal and preserves the other actor', async () => {
    const fixture = await setup(), goal = mutable(createPhysicalMusicStarterGoal());
    goal.targetOnsets = []; goal.periodGoals = []; goal.periodRatios = []; goal.observationOnly = true;
    goal.allowedEdits[0].values = [82];
    try {
      const result = await runWorkbenchProfileStudy({ ...fixture.input, mode: 'comparison', goal }, { createWorld: fixture.createWorld, executionIdentity });
      const comparison = summarizePhysicalCounterfactual(result);
      expect(result.status, JSON.stringify(result.rows.map(row => [row.status, row.reason]))).to.equal('compared-fresh');
      expect(result.work.peakAccountedBytes).to.be.at.most(216 * 1048576);
      expect(result.work.retainedResultBytes).to.be.at.most(1048576);
      expect(result.rows.every(row => row.verification?.matched)).to.equal(true);
      const render = (candidate, options) => renderPhysicalStudyCue({ cue: candidate.cue, performance: candidate.auditionContinuation.performance, traceHash: candidate.verification.traceHash }, options);
      const first = await render(result.reference), second = await render(result.selected);
      expect(first.manifest.horizon).to.equal(480 * 960); expect(first.manifest.pcmHash).not.to.equal(second.manifest.pcmHash);
      expect(first.manifest.peak).to.be.greaterThan(0); expect(second.manifest.peak).to.be.greaterThan(0);
      expect(second.manifest.begins).to.equal(result.rows[1].trace.onsets.length);
      const abort = new AbortController();
      const refused = await render(result.selected, { signal: abort.signal, yieldControl: () => abort.abort() }).catch(error => error);
      expect(refused.name).to.equal('AbortError');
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
  it('releases the isolated world on cancellation during a real prefix restore or replay', async () => {
    const fixture = await setup(), goal = mutable(createPhysicalMusicStarterGoal());
    const before = await hashProcgenContinuationCheckpoint(fixture.source.world);
    goal.allowedEdits = [{ id: 'late', kind: 'worker-tick', actorId: fixture.world.actors[0].id, skillType: 'builder', values: [33, 36] }];
    goal.skillInventory.builder = 1;
    try { for (const phase of ['restore', 'replay']) {
      const controller = new AbortController(); let entered = false;
      const result = await runPhysicalMusicStudy({ ...fixture.input, mode: 'sensitivity', goal }, { executionIdentity, signal: controller.signal,
        createWorld: async options => {
          const owner = await fixture.createWorld(options);
          if (phase === 'restore' && options.checkpoint.graph.owners.find(o => o.name === 'world').props.tickIndex > fixture.world.tickIndex) {
            entered = true; controller.abort();
          }
          return owner;
        },
        yieldControl: async () => { if (phase === 'replay') { entered = true; controller.abort(); } }
      }).catch(error => error);
      expect(entered).to.equal(true); expect(result.name).to.equal('AbortError');
      expect(fixture.worldOwnership()).to.deep.equal({ liveWorlds: 0, peakWorlds: 1 });
      expect(await hashProcgenContinuationCheckpoint(captureProcgenCheckpoint(fixture.world))).to.equal(before);
    } } finally { await fixture.dispose(); }
  });
  it('invalidates changed semantic and physical state and refuses corrupted restore projections', async () => {
    const fixture = await setup(), cache = createBranchPrefixCache({ lookupDigest: async () => 'collision' });
    let reader;
    try {
      const base = fixture.source, throughTick = fixture.world.tickIndex;
      const bind = continuation => createBranchPrefixSource({ continuation, graph: continuation.authoring.graph, performance: continuation.performance,
        executionIdentity, sourceVersions: fixture.input.sourceVersions, projectRevision: 1, policy: { mode: 'search' } });
      const source = await bind(base);
      await cache.remember({ source, continuation: base });
      for (const change of [value => { value.world.seed++; }, value => { value.engine.active.push({ voiceId: 'changed-contact' }); },
        value => { value.world.graph.owners.find(owner => owner.name === 'world').props.workerClaims = { ref: 0 }; }]) {
        const copy = structuredClone(base); change(copy);
        expect(await cache.borrow({ source: await bind(copy), throughTick })).to.equal(null);
      }
      reader = await cache.borrow({ source, throughTick });
      const damaged = reader.read(); damaged.world.graph.nodes.length = 0;
      expect(await reader.verify(damaged)).to.equal(false);
      expect(cache.state()).to.include({ entries: 0, integrityFailures: 1 });
    } finally { reader?.release(); await cache.dispose().completion; await fixture.dispose(); }
  });
  it('keeps late skill search ranking and independent verification identical through cache hits', async () => {
    const fixture = await setup(), goal = mutable(createPhysicalMusicStarterGoal());
    goal.allowedEdits = [{ id: 'late', kind: 'worker-tick', actorId: fixture.world.actors[0].id, skillType: 'builder', values: [461, 462] }];
    goal.skillInventory.builder = 1;
    try {
      const run = cacheEnabled => runPhysicalMusicStudy({ ...fixture.input, goal, cacheEnabled }, { createWorld: fixture.createWorld, executionIdentity });
      const cached = await run(true), baseline = await run(false);
      expect(cached.work.cache.restoredCheckpoints).to.equal(1);
      expect(cached.work.logicalTicks).to.equal(baseline.work.logicalTicks);
      expect(cached.work.verificationTicks).to.equal(goal.horizon);
      expect(cached.selected?.verification.matched, JSON.stringify(cached.rows.map(r => [r.status, r.reason, r.verification]))).to.equal(true);
      expect(traceRows(cached)).to.deep.equal(traceRows(baseline));
      expect(cached.selected.candidateId).to.equal(baseline.selected.candidateId);
    } finally { await fixture.dispose(); }
  });
  it('keeps failed edits and exhausted budgets outside the verified search result', async () => {
    const fixture = await setup(), before = await hashProcgenContinuationCheckpoint(fixture.source.world);
    try {
      const goal = mutable(createPhysicalMusicStarterGoal());
      goal.crewConstraints.protectedRegions.push({ x1: 80, x2: 82, y1: 68, y2: 71 });
      const run = goal => runWorkbenchProfileStudy({ ...fixture.input, goal }, { createWorld: fixture.createWorld, executionIdentity });
      const refused = await run(goal);
      expect(refused.selected).to.equal(null);
      expect(refused.rows.every(row => row.reason.includes('protected terrain'))).to.equal(true);
      goal.crewConstraints.protectedRegions.pop(); goal.budgets.logicalTicks = 1;
      const limited = await run(goal);
      expect(limited.coverage).to.include({ logicalLimit: true, untestedCandidates: 3, completeDomain: false });
      expect(limited.selected).to.equal(null);
      goal.budgets.logicalTicks = 480; goal.allowedEdits = [{ id: 'skill', kind: 'worker-tick', skillType: 'miner', actorId: 999, values: [5] }];
      const unavailable = await run(goal);
      expect(unavailable.rows[0].reason).to.include('absent source actor'); expect(unavailable.selected).to.equal(null);
      expect(await hashProcgenContinuationCheckpoint(captureProcgenCheckpoint(fixture.world))).to.equal(before);
      expect(fixture.worldOwnership().liveWorlds).to.equal(0);
    } finally { await fixture.dispose(); }
  });
  it('distinguishes signed zero and rejects nonfinite source fields without republishing an invalidated reader', async () => {
    const fixture = await setup(), cache = createBranchPrefixCache({ maximumEntries: 1 }), continuation = fixture.source;
    let lease;
    try {
      const options = { continuation, graph: continuation.authoring.graph, performance: continuation.performance,
        executionIdentity, sourceVersions: fixture.input.sourceVersions, projectRevision: 1, policy: { mode: 'search' } };
      const source = await createBranchPrefixSource(options), throughTick = fixture.world.tickIndex;
      const input = offset => [{ tick: throughTick, offset }];
      expect((await cache.remember({ source, inputs: input(-0), continuation })).status).to.equal('stored');
      expect(await cache.borrow({ source, inputs: input(0), throughTick })).to.equal(null);
      for (const v of [NaN, Infinity, -Infinity]) {
        const rejected = await cache.remember({ source, inputs: input(v), continuation });
        expect(rejected.status).to.equal('not-cacheable');
      }
      lease = await cache.borrow({ source, inputs: input(-0), throughTick });
      expect(lease.receipt.boundary.tick).to.equal(throughTick);
      cache.invalidate(); expect(() => lease.read()).to.throw('retired');
      expect(await cache.borrow({ source, inputs: input(-0), throughTick })).to.equal(null);
    } finally { lease?.release(); await cache.dispose().completion; await fixture.dispose(); }
  });
  it('separates requested spread and adaptive clock changes from realized cohort boundaries', async () => {
    const fixture = await setup({ cohorts: true });
    const goal = mutable(createPhysicalMusicStarterGoal());
    goal.allowedEdits = [{ id: 'spread', kind: 'release-spread-ticks', values: [0, 12] }, { id: 'clock', kind: 'release-clock-mode', values: [0, 1] }];
    goal.crewConstraints.maximumActors = 8;
    goal.periodGoals = []; goal.periodRatios = []; goal.requiredCauseKinds = []; goal.targetOnsets = [{ time: 1, tolerance: 0 }];
    const run = horizon => runPhysicalMusicStudy({ ...fixture.input, goal: { ...goal, horizon }, mode: 'sensitivity' }, { createWorld: fixture.createWorld, executionIdentity });
    try {
      const waiting = await run(2), applied = await run(180);
      expect(waiting.rows.every(row => row.status === 'unknown' && row.metrics?.pendingControls[0]?.reason === 'release-boundary-not-observed'),
        JSON.stringify(waiting.rows.map(row => [row.status, row.reason, row.metrics?.pendingControls]))).to.equal(true);
      expect(summarizePhysicalMusicSensitivity(waiting).edges.every(edge => edge.status === 'control-not-realized')).to.equal(true);
      for (const row of applied.rows) {
        expect(row.metrics, row.reason).to.be.an('object');
        expect(row.metrics.pendingControls).to.be.empty;
        const policy = row.metrics.semanticMetrics.realizedReleasePolicy;
        expect(policy.releaseGesture.spreadTicks).to.equal(row.values.spread);
        expect(policy.adaptive).to.equal(row.values.clock === 1);
        expect(row.trace.causeKinds).to.include('ReleaseScheduleCommitted');
        expect(row.trace.births).to.be.greaterThan(0);
      }
      expect(applied.rows[0].traceHash).not.to.equal(applied.rows[1].traceHash);
      expect(fixture.world.population.releaseGesture.revision).to.equal(1);
    } finally { await fixture.dispose(); }
  });
  it('records a real junction application separately from waiting on an occupied route', async () => {
    for (const occupied of [false, true]) {
      const fixture = await setup(), world = fixture.world;
      try {
        const x = occupied ? world.actors[0].x : 150;
        const definition = validatePhysicalJunction({ id: 'selector', revision: 1, safetyVersion: 1,
          control: { x1: x, x2: x + 2, y1: 60, y2: 62 }, influence: { x1: x - 12, x2: x + 12, y1: 40, y2: 90 },
          ports: [{ id: 'in', role: 'inlet', position: { x: x - 8, y: 71 }, direction: 'right' },
            { id: 'out', role: 'outlet', position: { x: x + 8, y: 71 }, direction: 'right' }],
          configurations: [false, true].map(solid => ({ id: solid ? 'closed' : 'open', outletIds: ['out'], spans: [60, 61].map(y => ({ y, x1: x, x2: x + 2, solid })) })) });
        prepareProjectJunctions(world, [definition]).commit(); world.step(0);
        const source = fixture.capture(), goal = mutable(createPhysicalMusicStarterGoal());
        goal.allowedEdits = [{ id: 'switch', kind: 'junction-configuration', junctionId: 'selector', values: [0, 1], eligibilityTicks: 60 }];
        goal.periodGoals = []; goal.periodRatios = []; goal.horizon = 2;
        goal.requiredCauseKinds = []; goal.targetOnsets = [{ time: 1, tolerance: 0 }];
        const result = await runPhysicalMusicStudy({ ...fixture.input, source, mode: 'sensitivity', goal }, { createWorld: fixture.createWorld, executionIdentity });
        const summary = summarizePhysicalMusicSensitivity(result);
        for (const row of result.rows) {
          expect(row.metrics, row.reason).to.be.an('object');
          if (occupied) {
            expect(row.status).to.equal('unknown');
            expect(row.metrics.pendingControls[0].status).to.equal('waiting');
            expect(row.metrics.requestedMetricsMet).to.equal(false);
          } else {
            expect(row.metrics.pendingControls).to.be.empty;
            expect(row.metrics.semanticMetrics.realizedJunctions[0].actual.configurationId).to.equal(row.values.switch ? 'closed' : 'open');
          }
        }
        expect(summary.edges[0].status).to.equal(occupied ? 'control-not-realized' : 'categorical-physical-control-comparison;no-derivative');
        expect(world.queryJunction('selector').actual).to.equal(null);
      } finally { await fixture.dispose(); }
    }
  });
  it('keeps absent junctions outside musical success', async () => {
    const fixture = await setup(), goal = mutable(createPhysicalMusicStarterGoal());
    const options = { createWorld: fixture.createWorld, executionIdentity };
    try {
      goal.allowedEdits = [{ id: 'junction', kind: 'junction-configuration', junctionId: 'removed-junction', values: [0, 1] }];
      const study = await runPhysicalMusicStudy({ ...fixture.input, goal, mode: 'sensitivity' }, options);
      expect(study.coverage.completeDomain).to.equal(false);
      expect(study.rows.every(row => row.status === 'unknown' && row.reason.includes('junction'))).to.equal(true);
      const summary = summarizePhysicalMusicSensitivity(study);
      expect(summary.requestedInvariantCoverage.unknownPoints).to.have.length(2);
      expect(summary.requestedInvariantCoverage.allDeclaredSamplesMet).to.equal(false);
      expect(summary.edges[0].scorePerIntegerUnit).to.equal(null);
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
      const [left, middle, right] = report.samples, [ratio] = report.qualification.ratioCoverage;
      expect(ratio).to.deep.include({ preservedAtDeclaredPoints: false, met: [middle.candidateId], failed: [left.candidateId, right.candidateId], unknown: [], untested: 0 });
      expect(report.requestedInvariantCoverage.failingPoints.map(point => point.values['right-wall-0'])).to.deep.equal([80, 82]);
      expect(report.samples.map(sample => sample.periods[0].meanTicks)).to.deep.equal([118, 120, 122]); expect(report.domain.completeFiniteGrid).to.equal(true);
      expect(report.edges.every(edge => edge.continuousSafetyClaim === false && edge.continuousDerivativeClaim === false)).to.equal(true);
      expect(report.samples.every(sample => sample.safetyFailures.length === 0)).to.equal(true); expect(result.selected).to.equal(null);
    } finally { await fixture.dispose(); }
  });
  it('identifies a one-tick skill conflict without inventing a continuous slope across rejection', async () => {
    const fixture = await setup(), goal = mutable(createPhysicalMusicStarterGoal());
    const actorId = fixture.world.actors[0].id;
    goal.allowedEdits = [{ id: 'build', kind: 'worker-tick', skillType: 'builder', actorId, values: [4] },
      { id: 'second', kind: 'worker-tick', skillType: 'digger', actorId, values: [3, 4, 5] }];
    goal.skillInventory.builder = 1; goal.skillInventory.digger = 1; goal.horizon = 16;
    goal.periodGoals = []; goal.periodRatios = []; goal.requiredCauseKinds = []; goal.targetOnsets = [{ time: 1, tolerance: 0 }];
    try {
      const run = () => runPhysicalMusicStudy({ ...fixture.input, goal, mode: 'sensitivity' }, { createWorld: fixture.createWorld, executionIdentity });
      const study = await run(), report = summarizePhysicalMusicSensitivity(study);
      const conflict = report.samples.find(sample => sample.values.second === 4);
      expect(conflict.rejectedInputs, JSON.stringify(report.samples.map(row => [row.values, row.status, row.reason]))).not.to.be.empty;
      expect(report.edges).to.have.length(2);
      expect(report.edges.every(edge => edge.status === 'discontinuity-or-unknown' && !edge.onsetDeltas.length && edge.scorePerIntegerUnit == null)).to.equal(true);
      const repeated = summarizePhysicalMusicSensitivity(await run());
      expect(repeated.samples).to.deep.equal(report.samples); expect(repeated.edges).to.deep.equal(report.edges);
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
