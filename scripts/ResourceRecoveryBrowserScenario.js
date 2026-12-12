// Serialized by Playwright into an isolated immutable-build browser context.
export async function runResourceRecoveryBrowserScenario({ laneCount, dpr, buildId, fixtures, origin, workload='growing' }) {
  const studio = window.__PROCGEN_STUDIO__, initial = window.__PROCGEN_LANES__, budget = initial.renderer.resources.budgetAdapter;
  const { getActiveExecutionIdentity } = await import(new URL('./js/runtime/ActiveExecutionIdentity.js', window.location.href).href);
  const { createProcgenPattern } = await import(new URL('./js/app/procgen/workstation/ProcgenWorkstationProject.js', window.location.href).href);
  const { prepareProcgenRecoveryJournal } = await import(new URL('./js/app/procgen/workstation/ProcgenRecoveryCapture.js', window.location.href).href);
  const { createAudioAssetLoader } = await import(new URL('./js/app/midi-ui/AudioAssetLoader.js', window.location.href).href);
  const {backgroundJobService}=await import(new URL('./js/app/resources/BackgroundJobService.js',window.location.href).href);
  const { backgroundWorkerAdmission } = await import(new URL('./js/app/resources/BackgroundWorkerAdmission.js', window.location.href).href);
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms)), report = { laneCount, dpr, executionIdentity: getActiveExecutionIdentity(), observedLaneCount: initial.world.laneCount,
    observedDpr: window.devicePixelRatio, samples: { schedulingLatenessMs: [], clickPaintMs: [], frameGapMs: [] }, writes: [], pressure: null, candidate: null, sampleOverflow: false,
    nativeEstimates: 'Resource category cost factors include declared headroom, not measured browser/GPU/AudioBuffer heap.', contextLoss: 'synthetic lifecycle event; not native driver loss' };
  if (report.executionIdentity.buildId !== buildId || !budget?.inspectOwners) throw new Error('Resource scenario lacks its bound source or shared owner ledger.');
  let decodeContext = null, loader = null, pins = [], pulse = null, interval = null, frame = null, observer = null, sampling = false, sampleAt = performance.now(), frameAt = null;
  const push = (key, value) => { if (report.samples[key].length < 20000) report.samples[key].push(value); else report.sampleOverflow = true; };
  const owners = () => budget.inspectOwners({ maximum: 256 }); let overlapObserved = false, ownerCoverage = 'complete';
  const inspect = () => { const value = owners(); if (value.status !== 'complete') ownerCoverage = value.status;
    if (value.owners.some(owner => owner.owner === 'active-world') && value.owners.some(owner => owner.owner === 'candidate-world')) overlapObserved = true;
  };
  try {
    studio.transport.pause(); initial.pause();
    const lanes = studio.getProject().procgen.lanes;
    for (let index = 0; index < lanes.length; index++) {
      const lane = lanes[index], pattern = createProcgenPattern(lane.family, lane.role); pattern.length = 64;
      pattern.steps = Array.from({ length: 64 }, (_, step) => ({ ...pattern.steps[step % 16] }));
      studio.dispatch({ type: 'procgen/lane', laneId: lane.id, patch: { mode: 'pattern', patternPurpose: 'Resource qualification complementary control fixture', patterns: Array.from({ length: 4 }, () => pattern) } });
      if (index % 8 === 7) await delay(0);
    }
    report.patternLength = 64; report.patternLanes = studio.getProject().procgen.lanes.filter(lane => lane.patterns.length === 4 && lane.patterns.every(pattern => pattern.length === 64)).length;
    const { planTerrainCommand } = await import(new URL('./js/app/procgen/TerrainAuthoringAdapter.js', window.location.href).href);
    const commandId = 'qualification:large-terrain', world = initial.world;
    const mixed=workload==='finite-mixed';
    if (mixed) {
      if (world.tickIndex || world.activeCount) throw new Error('Finite profile requires a clean initial world.');
      world.population.initializeReleaseGesture({version:1,id:'profile-eight',revision:1,nominalGapTicks:54,spreadTicks:0,
        lanePhase:[],grouping:'free',clockMode:'locked',finiteBurstCount:8,phaseStepTicks:0,liveChangeBoundary:'next-cohort',paused:false,seed:42});
    }
    // Use only revealed, unoccupied horizontal bands. Keep the requested load
    // constant across viewport sizes without manufacturing collision masks.
    const spans = [];
    let cells = 0;
    const terrainCommand = spans => ({ operation: 'addSolid', transactionId: commandId, generation: world.generation, spans,
      materialId: 'qualification-fixture', tag: 'qualification-fill' });
    const ineligible = new Set();
    for (let lane = 0; lane < 8 && cells < 4096; lane++) {
      const boundary = Math.min(world.generatedThrough[lane], 256);
      for (let x = 64; x + 32 <= boundary && cells < 4096; x += 32) {
        world.hasGroundAt(x, lane * world.laneHeight + 8);
        for (let y = 2; y < 34 && cells < 4096; y += 8) {
          const band = Array.from({ length: 8 }, (_, i) => ({ x1: x, x2: x + 32, y: lane * world.laneHeight + y + i }));
          const plan = planTerrainCommand(terrainCommand(band), world);
          if (plan.status !== 'prepared' || plan.counts.solidAdded !== 256) { ineligible.add(plan.rejected?.[0]?.reason || plan.reason || 'occupied'); continue; }
          spans.push(...band); cells += plan.counts.solidAdded;
        }
      }
    }
    if (cells !== 4096) throw new Error('No eligible 4096-cell fixture. ' + [...ineligible].join(', '));
    const edit = world.prepareIntervention({ id: commandId, kind: 'terrain-edit', origin: 'manual', transactionId: commandId,
      target: { generation: world.generation }, parameters: { terrain: terrainCommand(spans) } });
    if (edit.outcome.status !== 'queued') throw new Error('Large terrain command was not admitted. ' + edit.outcome.reason); edit.commit(); initial.world.step();
    report.terrainEditCells = initial.world.terrainScoreState.transactions.at(-1)?.solidAdded ?? 0;
    if (report.terrainEditCells < 4096) throw new Error('Large authored terrain fixture did not produce at least 4096 actual solid edits.');
    decodeContext = new window.OfflineAudioContext(2, 1, 48000);
    loader = createAudioAssetLoader({ resourceBudget: budget, getContext: () => { throw new Error('Qualification must not open a live audio destination.'); }, fetchAsset: (ref, { signal }) => fetch(origin + '/fixtures/' + ref.contentHash + '.wav', { signal }) });
    for (const ref of fixtures) pins.push(await loader.acquire(ref, { owner: 'resource-qualification-bank', decodeContext, joinCancellation: true }));
    const duplicate = await loader.acquire(fixtures[0], { owner: 'resource-qualification-shared-pin', decodeContext, joinCancellation: true });
    report.refcountSharing = duplicate.buffer === pins[0].buffer; duplicate.release(); duplicate.release();
    studio.handlers.observe({ mode: 'overview' }); initial.renderer.cctv.setEnabled(true); initial.renderer.render(true);
    report.cctvViews = initial.renderer.cctv.views.size; report.bank = loader.diagnostics();
    const capture = await prepareProcgenRecoveryJournal(initial.world, { resourceBudget: budget, isCurrent: () => window.__PROCGEN_LANES__.world === initial.world && !studio.transport.getState().playing });
    report.initialOwners = owners(); report.capture = capture.stats().capture; report.initialBudget = budget.diagnostics();
    report.longTasks = []; report.longTaskObservation = window.PerformanceObserver.supportedEntryTypes.includes('longtask') ? 'supported' : 'unsupported';
    if (report.longTaskObservation === 'supported') { observer = new window.PerformanceObserver(list => { for (const entry of list.getEntries()) { if (report.longTasks.length < 2000) report.longTasks.push({ startTime: entry.startTime, duration: entry.duration }); else report.sampleOverflow = true; } }); observer.observe({ type: 'longtask', buffered: false }); }
    pulse = document.createElement('button'); pulse.id = 'resource-qualification-pulse'; pulse.textContent = 'Qualification interaction'; pulse.style.cssText = 'position:fixed;z-index:2147483647;left:8px;top:8px;width:220px;height:36px'; document.body.append(pulse);
    pulse.addEventListener('click', event => { if (!event.isTrusted) return; const at = performance.now(); requestAnimationFrame(() => push('clickPaintMs', performance.now() - at)); });
    sampling = true; window.__RESOURCE_QUALIFICATION_ACTIVE__ = true;
    const observeFrame = at => { if (!sampling) return; if (frameAt != null) push('frameGapMs', Math.max(0, at - frameAt)); frameAt = at; frame = requestAnimationFrame(observeFrame); }; frame = requestAnimationFrame(observeFrame);
    sampleAt = performance.now(); interval = setInterval(() => { const at = performance.now(); push('schedulingLatenessMs', Math.max(0, at - sampleAt - 8)); sampleAt = at; inspect(); }, 8);
    report.population={workload,initial:world.activeCount,birthsAtStart:world.spawnedTotal,min:world.activeCount,max:world.activeCount};
    report.mixedJobs=[];
    const runJob=async(kind,revision,cancel=false)=>{
      const started=performance.now(), controller=new AbortController();
      const sourceRevision='matrix-'+revision+'-'+kind;
      const request=backgroundJobService.compute({kind,ownerId:'mixed-recovery',ownerEpoch:world.generation,sourceRevision,
        estimatedPeakBytes:4*1048576,maxBytes:131072,priority:'interactive',budgetAdapter:budget,signal:controller.signal,
        isCurrent:()=>window.__PROCGEN_LANES__.world===world,
        prepareInput:()=>kind==='parse-json'?JSON.stringify({revision,settings:lanes.slice(0,8).map(lane=>({id:lane.id,gain:lane.gain}))}):
          {ppq:960,configurationEndTick:0,endTick:1920,sequence:{ticks:new Float64Array([0,960]),offsets:new Uint32Array([0,2,4]),
            words:new Uint32Array([0x40903c00,0x12340000,0x40803c00,0x45670000])}}});
      if (cancel) controller.abort(new Error('matrix cancellation'));
      let result;
      try {
        result=await request;
        if (cancel || result.receipt.sourceRevision!==sourceRevision ||
            (kind==='parse-json'?result.value.revision!==revision:!(result.value.bytes instanceof Uint8Array) || !result.value.bytes.length))
          throw new Error('Mixed producer returned a stale or invalid result.');
        report.mixedJobs.push({kind,revision,queueWaitMs:result.receipt.queueWaitMs,elapsedMs:performance.now()-started,
          bytes:result.receipt.retainedBytes,completed:true});
      } catch (error) {
        await error.backgroundRetirementCompletion;
        if (!cancel || error.message!=='matrix cancellation') throw error;
        report.mixedJobs.push({kind,revision,canceled:true,elapsedMs:performance.now()-started});
      } finally { result?.release(); }
    };
    const startTick = initial.world.tickIndex; studio.play();
    for (let revision = 0; revision < 8; revision++) {
      await delay(250); const before = studio.getRecoveryState(); studio.dispatch({ type: 'procgen/lane', laneId: lanes[0].id, patch: { gain: .5 + revision / 16 } });
      const started = performance.now(), playingBefore = studio.transport.getState().playing, tickBefore = initial.world.tickIndex;
      const results=await Promise.allSettled([studio.recover(),...(mixed?[runJob('parse-json',revision,revision===3),runJob('encode-midi-clip',revision)]:[])]);
      for (const result of results) if (result.status==='rejected') throw result.reason;
      const accepted=results[0].value,after=studio.getRecoveryState();
      report.population.min=Math.min(report.population.min,world.activeCount);
      report.population.max=Math.max(report.population.max,world.activeCount);
      report.population.birthsAtEnd=world.spawnedTotal;
      report.writes.push({ accepted, playingBefore, playingAfter: studio.transport.getState().playing, tickBefore, tickAfter: initial.world.tickIndex, elapsedMs: performance.now() - started, error: after.error?.message || after.snapshot.lastDeferredReason || null, failedPage: after.error?.recoveryPage || null, durable: accepted === true && after.lastCommit?.documentRevision === after.durableRevision &&
          after.durableRevision === after.pendingRevision && after.lastCommit?.generation === after.durableGeneration && after.durableGeneration !== before.durableGeneration,
      state: after.state, tick: after.durableTick, revision: after.durableRevision, snapshotMs: after.snapshot.lastMaximumSliceMs, retries: after.snapshot.retriedBoundaries - before.snapshot.retriedBoundaries, snapshotWallMs: after.snapshot.totalMs - before.snapshot.totalMs,
      encodeMs: after.storage.encodeMs - before.storage.encodeMs, commitMs: after.storage.commitMs - before.storage.commitMs, transactionMaximumSliceMs: after.storage.transactionMaximumSliceMs, maximumStoredPayloadBytes: after.storage.maximumStoredPayloadBytes,
      resultCopyMs: after.storage.resultCopyMs - before.storage.resultCopyMs, resultCopyMaximumSliceMs: after.storage.resultCopyMaximumSliceMs, resultCopyPackets: after.storage.resultCopyPackets - before.storage.resultCopyPackets,
      inputPostMaximumMs: after.storage.inputPostMaximumMs, inputCopyMs: after.storage.inputCopyMs - before.storage.inputCopyMs, inputCopyMaximumSliceMs: after.storage.inputCopyMaximumSliceMs, inputCopyPackets: after.storage.inputCopyPackets - before.storage.inputCopyPackets,
      workerQueueWaitMs: after.storage.workerQueueWaitMs - before.storage.workerQueueWaitMs, encodedPages: after.storage.encodedPages - before.storage.encodedPages,
      reusedPages: after.storage.reusedPages - before.storage.reusedPages, retirement: after.retirement });
    }
    report.playingTickDelta = initial.world.tickIndex - startTick;
    const transport = studio.transport.getState();
    report.transportAfterWrites = { playing: transport.playing, reason: transport.reason, lastDiscontinuity: transport.lastDiscontinuity, bpm: transport.bpm, speed: initial.world.timer.speedFactor };
    report.runtimeAfterWrites = initial.getOperationalState?.();
    const activePins = loader.diagnostics().activePins, pressureToken = {}; let allocated = false, rejected = false;
    try { budget.reserve({ token: pressureToken, owner: 'qualification-over-cap', category: 'other', bytes: budget.diagnostics().limitBytes + 1, pinned: true }); allocated = true; }
    catch (error) { rejected = error.name === 'ResourceBudgetError'; }
    finally { if (allocated) budget.release({ token: pressureToken, owner: 'qualification-over-cap' }); }
    const pressureTick = initial.world.tickIndex; await delay(250);
    report.pressure = { rejectedBeforeAllocation: rejected && !allocated, activeWorldPreserved: window.__PROCGEN_LANES__.world === initial.world, activePinsPreserved: loader.diagnostics().activePins === activePins, continuedTicks: initial.world.tickIndex - pressureTick };
    const renderer = initial.renderer; report.resizes = [];
    for (const [width, height] of [[1920, 1080], [2560, 1440], [1920, 1200]]) { const started = performance.now(); renderer.resize({ width: width * dpr, height: height * dpr }); report.resizes.push({ width, height, elapsedMs: performance.now() - started, display: renderer.getDisplayState(), budget: budget.diagnostics().accountedBytes }); await delay(50); }
    renderer.canvas.dispatchEvent(new Event('contextlost', { cancelable: true })); renderer.canvas.dispatchEvent(new Event('contextrestored')); await delay(100); report.displayAfterSyntheticLoss = renderer.getDisplayState();
    studio.transport.pause(); const previousWorld = window.__PROCGEN_LANES__.world, previousSeed = previousWorld.seed;
    const recoveryOverlap = studio.recover(); const candidate = await studio.handlers.seed((previousSeed + 1) >>> 0); const recoveryOverlapAccepted = await recoveryOverlap;
    const current = window.__PROCGEN_LANES__.world;
    report.candidate = { outcome: current !== previousWorld && current.seed === ((previousSeed + 1) >>> 0) ? 'committed' : current === previousWorld && candidate === false ? 'refused-with-current-world-preserved' : 'unknown',
      overlapObserved, ownerCoverage, recoveryOverlapAccepted, sourceSeed: previousSeed, resultingSeed: current.seed };
    studio.dispatch({ type: 'procgen/lane', laneId: lanes[0].id, patch: { gain: .91 } });
    const pausedAccepted = await studio.recover(); report.pausedRecovery = { accepted: pausedAccepted, error: studio.getRecoveryState().error?.message || null, playing: studio.transport.getState().playing, state: studio.getRecoveryState().state };
    report.budget = budget.diagnostics(); report.workers = backgroundWorkerAdmission.diagnostics(); report.finalOwners = owners(); report.finalBank = loader.diagnostics();
  } catch (error) { report.error = String(error.message); report.budget = budget.diagnostics(); }
  finally {
    window.__RESOURCE_QUALIFICATION_ACTIVE__ = false; sampling = false; clearInterval(interval); cancelAnimationFrame(frame); observer?.disconnect(); pulse?.remove(); studio.transport.pause();
    for (const pin of pins) pin.release(); pins = [];
    if (decodeContext?.state === 'suspended') await decodeContext.startRendering();
    const receipt = loader?.dispose(); if (receipt) { await receipt.completion; report.cleanup = { outcome: receipt.outcome, bank: loader.diagnostics() }; } else report.cleanup = { outcome: 'complete', bank: null };
  }
  return report;
}
