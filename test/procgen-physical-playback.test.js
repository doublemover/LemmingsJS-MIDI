import { expect } from 'chai';
import { createMidiProject, sanitizeMidiProject, reduceMidiProject } from '../js/midi/project/MidiProject.js';
import { createProcgenWorkstationProject } from '../js/app/procgen/workstation/ProcgenWorkstationProject.js';
import { createProcgenPhysicalScoreClock } from '../js/app/procgen/workstation/ProcgenPhysicalScoreClock.js';
import { createProcgenPhysicalPlayback } from '../js/app/procgen/workstation/ProcgenPhysicalPlayback.js';
import { createInstrumentExecutionLifecycle } from '../js/app/midi-ui/InstrumentExecutionLifecycle.js';

describe('ProcGen physical playback', () => {

  for (const [reason, retire, expected] of [
    ['preparation-cancelled', false, true], ['preparation-cancelled', true, false], ['unsupported-patch-or-engine', false, false]
  ]) it('bounds default patch recovery for ' + reason + (retire ? ' after disposal' : ' during binding'), async () => {
    const project = createProcgenWorkstationProject(createMidiProject());
    let attempts = 0, enables = 0;
    const backend = { prepare: async () => ++attempts === 1 ? { status: 'rejected', reason } : { status: 'ready' }, dispose() {} };
    const session = { createInstrumentBackend: () => backend, stop() {}, dispose() {}, getState: () => ({ enabled: false }), enable() { enables++; return true; } };
    const playback = createProcgenPhysicalPlayback({ audio: { createSession: () => session, getState: () => ({ enabled: true }) },
      getGraph: () => project.procgen.physicalGraph, scoreTimeline: createProcgenPhysicalScoreClock(), now: () => 0 });
    try {
      playback.stop('stopped');
      if (retire) playback.dispose();
      expect(await playback.ready()).to.equal(expected);
      expect(attempts).to.equal(expected ? 2 : 1);
      expect(enables).to.equal(0);
    } finally { await playback.dispose().completion; }
  });

  it('keeps a stopped owner generation across idle snapshots and still retires active or preparing output', async () => {
    const project = createProcgenWorkstationProject(createMidiProject());
    let stops = 0, enabled = false, preparing = false;
    const session = { getState: () => ({ enabled, ownerGeneration: stops, audioContinuation: 'idle' }),
      inspectEffectGraph: () => ({ preparing }), stop() { stops++; }, dispose() {} };
    const playback = createProcgenPhysicalPlayback({ audio: { createSession: () => session, getState: () => ({ enabled: false }) },
      getGraph: () => project.procgen.physicalGraph, scoreTimeline: createProcgenPhysicalScoreClock(), now: () => 0 });
    try {
      playback.stop('paused');
      const first = stops;
      for (let i = 0; i < 8; i++) expect(playback.stop('paused-snapshot').outcome).to.equal('complete');
      expect(stops).to.equal(first);
      preparing = true; playback.stop('paused-snapshot'); preparing = false;
      enabled = true; playback.stop('paused-snapshot'); enabled = false;
      playback.stop();
      expect(stops).to.equal(first + 3);
    } finally { await playback.dispose().completion; }
  });

  it('rejects invalid presentation delays before acquiring an audio owner', () => {
    let owners = 0;
    for (const presentationDelayMs of [-1, 1001, NaN, Infinity, '24', null]) {
      expect(() => createProcgenPhysicalPlayback({ presentationDelayMs, audio: { createSession() { owners++; } } })).to.throw(RangeError);
    }
    expect(owners).to.equal(0);
  });

  it('retains the bounded configured presentation delay independently of DSP and device latency', async () => {
    for (const presentationDelayMs of [0, 24, 128, 1000]) {
      const project = createProcgenWorkstationProject(createMidiProject());
      const playback = createProcgenPhysicalPlayback({ presentationDelayMs, getGraph: () => project.procgen.physicalGraph, scoreTimeline: createProcgenPhysicalScoreClock(), now: () => 0 });
      expect(playback.diagnostics().clock.presentationDelayMs).to.equal(presentationDelayMs);
      expect(playback.diagnostics().clock.outputLatencySeconds).to.equal(null);
      expect(playback.latencyState({ contextEpoch: 7, correlate: false })).to.deep.equal({ contextEpoch: 7, presentationDelayMs, sampleRate: null, effects: null, correlation: null });
      await playback.dispose().completion;
    }
  });

  it('counts deferred settlement once and keeps later driver acknowledgements out of admission totals', async () => {
    const project = createProcgenWorkstationProject(createMidiProject()), timeline = createProcgenPhysicalScoreClock(), context = { state: 'running', currentTime: 1, sampleRate: 48000 };
    let resolve, admission;
    const completion = new Promise(done => { resolve = done; }), backend = { prepare: async () => ({ status: 'ready' }), begin(value, frame, execution, owned) { admission = owned; return { status: 'deferred', completion, cancel: () => true }; }, end: () => ({ status: 'accepted', stage: 'scheduled' }), cancelGeneration() {}, dispose() {} };
    const session = { getState: () => ({ enabled: true }), enable: async () => true, createInstrumentBackend: () => backend, stop() {}, dispose() {} };
    const playback = createProcgenPhysicalPlayback({ audio: { createSession: () => session, getAudioContext: () => context, getState: () => ({ enabled: true }), subscribe: () => () => {} },
      getGraph: () => project.procgen.physicalGraph, scoreTimeline: timeline, now: () => 1000 });
    try {
      await playback.ready();
      const batch = { version: 1, worldId: 'world', generation: 1, batchId: 'deferred-builder', tick: 1, sourceTimeMs: 60, tickDurationMs: 60, completeness: { status: 'complete', dropped: 0 }, facts: [{ kind: 'TerrainWorkCommitted', eventId: 'builder', causalSequence: 1, actorId: 1, laneId: 0, operationKind: 'build' }] };
      playback.processBatch(batch, { bpm: 120, position: timeline.observe(batch, { bpm: 120 }) });
      expect(playback.operationalState()).to.include({ pendingAdmissions: 1, accepted: 1, rejected: 0 });
      expect(admission.acknowledge({ ackState: 'driver-submitted', acknowledgedTime: 1000, acknowledgementTimeDomain: 'performance-ms' })).to.equal(true);
      resolve({ status: 'accepted', stage: 'scheduled' }); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
      expect(playback.operationalState()).to.include({ pendingAdmissions: 0, accepted: 2, rejected: 0 });
      const transitions = playback.diagnostics().dispatch.admissions.history.filter(row => row.intentId.includes('begin'));
      expect(transitions.map(row => row.ackState)).to.deep.equal(['none', 'scheduled', 'driver-submitted']);
      expect(admission.acknowledge({ ackState: 'applied', appliedFrame: 50000 })).to.equal(true);
      expect(playback.operationalState().accepted).to.equal(2);
    } finally { await playback.dispose().completion; }
  });

  it('keeps source declarations and mix allocations stable through unrelated canonical edits', async () => {
    let project = sanitizeMidiProject(createProcgenWorkstationProject(createMidiProject())); const declared = [];
    const playback = createProcgenPhysicalPlayback({ audio: { createSession: () => ({ getState: () => ({ enabled: false }), configureLaneSources: ids => declared.push(ids), stop() {}, dispose() {} }), getState: () => ({ enabled: false }) },
      getLanes: () => project.procgen.lanes, getGraph: () => project.procgen.physicalGraph, scoreTimeline: createProcgenPhysicalScoreClock(), now: () => 0 });
    try {
      playback.synchronizeLaneMix(); const before = playback.diagnostics().laneMix, count = declared.length;
      project = reduceMidiProject(project, { type: 'procgen/lane', laneId: project.procgen.lanes[0].id, patch: { name: 'New label' } }); playback.synchronizeLaneMix();
      expect(declared.length).to.equal(count); expect(playback.diagnostics().laneMix.stateAllocations).to.equal(before.stateAllocations);
      project = reduceMidiProject(project, { type: 'procgen/lane', laneId: project.procgen.lanes[0].id, patch: { gain: .25 } }); playback.synchronizeLaneMix();
      expect(declared.length).to.equal(count); expect(playback.diagnostics().laneMix.stateAllocations).to.equal(before.stateAllocations + 1);
      project = reduceMidiProject(project, { type: 'procgen/addLane' }); playback.synchronizeLaneMix(); expect(declared.length).to.equal(count + 1);
    } finally { await playback.dispose().completion; }
  });
  it('retires the session and backend even when its state subscription and Stop throw', async () => {
    const project = createProcgenWorkstationProject(createMidiProject()), calls = [];
    const backend = { prepare: async () => ({ status: 'ready' }), dispose() { calls.push('backend'); } };
    const session = { getState: () => ({ enabled: false }), enable: async () => false,
      createInstrumentBackend: () => backend, stop() { calls.push('stop'); throw new Error('Stop failed'); }, dispose() { calls.push('session'); } };
    const playback = createProcgenPhysicalPlayback({ audio: { createSession: () => session, getState: () => ({ enabled: false }),
      subscribe: () => () => { calls.push('unsubscribe'); throw new Error('Unsubscribe failed'); } },
    getGraph: () => project.procgen.physicalGraph, scoreTimeline: createProcgenPhysicalScoreClock(), now: () => 0 });
    await playback.ready(); const receipt = playback.dispose(); await receipt.completion;
    expect(receipt.outcome).to.equal('partial'); expect(calls).to.deep.equal(['unsubscribe', 'stop', 'backend', 'session']);
    expect(playback.dispose()).to.equal(receipt); expect(calls).to.have.length(4);
  });
  it('routes a committed builder fact to the owned local semantic backend without a phrase cell', async () => {
    const project = createProcgenWorkstationProject(createMidiProject()), timeline = createProcgenPhysicalScoreClock();
    const calls = [], context = { state: 'running', currentTime: 1, sampleRate: 48000 };
    let disposed = false;
    const backend = { prepare: async () => ({ status: 'ready' }),
      begin(intent, frame, epoch) { calls.push({ kind: 'begin', intent, frame, epoch }); return { status: 'accepted', stage: 'scheduled' }; },
      end(voiceId, release, frame, epoch) { calls.push({ kind: 'end', voiceId, release, frame, epoch }); return { status: 'accepted', stage: 'scheduled' }; },
      cancelGeneration() {}, dispose() { disposed = true; } };
    const session = { getState: () => ({ enabled: true }), enable: async () => true, stop() {}, dispose() {},
      createInstrumentBackend: () => backend };
    const audio = { createSession: () => session, getAudioContext: () => context, getState: () => ({ enabled: true }), subscribe: () => () => {} };
    const playback = createProcgenPhysicalPlayback({ audio, getGraph: () => project.procgen.physicalGraph,
      scoreTimeline: timeline, now: () => 1000 });
    expect(await playback.ready()).to.equal(true);
    const batch = { version: 1, batchId: 'builder-1', worldId: 'world-1', generation: 1, tick: 1,
      sourceTimeMs: 60, tickDurationMs: 60, completeness: { status: 'complete', dropped: 0 },
      facts: [{ kind: 'TerrainWorkCommitted', eventId: 'brick-1', causalSequence: 1,
        actorId: 1, laneId: 0, operationKind: 'build' }] };
    const position = timeline.observe(batch, { bpm: 120 });
    playback.processBatch(batch, { bpm: 120, playing: true, position });
    expect(calls.map(call => call.kind)).to.deep.equal(['begin', 'end']);
    expect(calls[0].intent.mappingId).to.equal('brick-work');
    expect(calls[0].frame).to.be.greaterThan(48000);
    expect(project.procgen.lanes[0].patterns).to.have.length(0);
    playback.dispose(); expect(disposed).to.equal(true);
  });
});


describe('physical clock rearm without transport changes', () => {
  it('renews a cleared native lease immediately on same-context re-enable and preserves it for unrelated notifications', async () => {
    const project = createProcgenWorkstationProject(createMidiProject()), timeline = createProcgenPhysicalScoreClock(), context = { state: 'running', currentTime: 1, sampleRate: 48000 };
    const leases = new Set(), begins = []; let enabled = true, notify, host = 1000, incarnation = 0, renewals = 0;
    const native = createInstrumentExecutionLifecycle({ prepare: async () => ({ status: 'ready' }),
      begin(intent, frame, epoch) { if (!leases.has(epoch)) return { status: 'rejected', reason: 'execution-lease-required' }; begins.push(intent.intentId); return { status: 'accepted' }; },
      end: () => ({ status: 'accepted' }), renewExecutionLease(generation, epoch) { leases.add(epoch); renewals++; return { status: 'accepted' }; },
      cancelGenerationWithReceipt: () => ({ status: 'accepted', count: 0 }), renderDiagnostics: () => ({ activeVoices: 0 }), dispose() { leases.clear(); }
    }, { getContext: () => context, getGeneration: () => incarnation, isSettled: () => true, isVoiceSettled: () => true, forget: epoch => leases.delete(epoch) }).api;
    const session = { getState: () => ({ enabled }), enable: async () => enabled, createInstrumentBackend: () => native, stop() {}, dispose() {} };
    const audio = { createSession: () => session, getAudioContext: () => context, getState: () => ({ enabled }), subscribe: listener => { notify = listener; return () => {}; } };
    const playback = createProcgenPhysicalPlayback({ audio, getGraph: () => project.procgen.physicalGraph, getLanes: () => project.procgen.lanes, scoreTimeline: timeline, now: () => host });
    const step = tick => {
      host += 60; context.currentTime += 0.06;
      const batch = { version: 1, batchId: 'native-' + tick, worldId: 'world', generation: 1, tick, sourceTimeMs: tick * 60, tickDurationMs: 60,
        completeness: { status: 'complete', dropped: 0 }, facts: [{ kind: 'TerrainWorkCommitted', eventId: 'native-event-' + tick, causalSequence: tick, actorId: 1, laneId: 0, operationKind: 'build' }] };
      playback.processBatch(batch, { bpm: 120, position: timeline.observe(batch, { bpm: 120 }) });
    };
    try {
      await playback.ready(); step(1); expect(begins).to.have.length(1); expect(renewals).to.equal(1);
      enabled = false; incarnation++; leases.clear(); notify({ enabled }); step(2);
      enabled = true; notify({ enabled }); step(3); expect(begins).to.have.length(2); expect(renewals).to.equal(2);
      const rebases = playback.diagnostics().clock.rebases; notify({ enabled }); step(4);
      expect(begins).to.have.length(3); expect(renewals).to.equal(2); expect(playback.diagnostics().clock.rebases).to.equal(rebases);
      expect(playback.diagnostics().leaseFailures).to.equal(0);
    } finally { await playback.dispose().completion; }
  });
  it('joins repeated pause, keeps a retiring rack and fences its timer against new playback', async () => {
    const project = createProcgenWorkstationProject(createMidiProject()), timeline = createProcgenPhysicalScoreClock();
    const context = { state: 'running', currentTime: 1, sampleRate: 48000 }, bypass = [];
    let activeGraph = true, stops = 0;
    const backend = { prepare: async () => ({ status: 'ready' }), cancelGeneration() {}, dispose() {} };
    const session = { getState: () => ({ enabled: true, activeVoices: 0, audioContinuation: 'idle' }), enable: async () => true,
      stop() { stops++; }, dispose() {}, createInstrumentBackend: () => backend,
      inspectEffectGraph: () => ({ activeGraph, retiringGraphs: 1 }),
      setEffectBypass: mode => { bypass.push(mode); activeGraph = false; } };
    const audio = { createSession: () => session, getAudioContext: () => context, getState: () => ({ enabled: true }) };
    const playback = createProcgenPhysicalPlayback({ audio, getGraph: () => project.procgen.physicalGraph, scoreTimeline: timeline, now: () => 1000 });
    const step = tick => {
      const batch = { version: 1, batchId: 'b' + tick, worldId: 'world', generation: 1, tick, sourceTimeMs: tick * 60, tickDurationMs: 60,
        completeness: { status: 'complete', dropped: 0 }, facts: [] };
      playback.processBatch(batch, { bpm: 120, position: timeline.observe(batch, { bpm: 120 }) });
    };
    try {
      await playback.ready(); step(1);
      const paused = playback.stop('paused');
      expect(playback.stop('paused')).to.equal(paused); expect(bypass).to.deep.equal(['tail']);
      expect(playback.diagnostics().transportRelease.mode).to.equal('paused');
      step(2); expect(playback.diagnostics().transportRelease).to.equal(null);
      await new Promise(resolve => setTimeout(resolve, 65));
      expect(stops).to.equal(0);
      activeGraph = true; playback.stop('stopped'); expect(bypass).to.deep.equal(['tail', 'neutral']);
      playback.stop(); expect(stops).to.equal(1); expect(playback.diagnostics().transportRelease).to.equal(null);
    } finally { await playback.dispose().completion; }
  });
  it('starts uncaptured local audio at the first sounding batch and still rejects subsequent late attacks', async () => {
    const project=createProcgenWorkstationProject(createMidiProject()),timeline=createProcgenPhysicalScoreClock(),calls=[];
    let host=1000;
    const context={state:'running',currentTime:1,sampleRate:48000};
    const backend={prepare:async()=>({status:'ready'}),begin:(_intent,frame)=>{calls.push(frame);return {status:'accepted',stage:'scheduled'};},
      end:()=>({status:'accepted',stage:'scheduled'}),cancelGeneration(){},dispose(){}};
    const session={getState:()=>({enabled:true}),enable:async()=>true,stop(){},dispose(){},createInstrumentBackend:()=>backend};
    const audio={createSession:()=>session,getAudioContext:()=>context,getState:()=>({enabled:true})};
    const playback=createProcgenPhysicalPlayback({audio,getGraph:()=>project.procgen.physicalGraph,scoreTimeline:timeline,now:()=>host,isEffectCaptureEnabled:()=>false});
    const step=(tick,sound)=>{
      const batch={version:1,batchId:'b'+tick,worldId:'world',generation:1,tick,sourceTimeMs:tick*60,tickDurationMs:60,
        completeness:{status:'complete',dropped:0},facts:sound?[{kind:'TerrainWorkCommitted',eventId:'e'+tick,causalSequence:tick,actorId:1,laneId:0,operationKind:'build'}]:[]};
      playback.processBatch(batch,{bpm:120,position:timeline.observe(batch,{bpm:120})});
    };
    try {
      await playback.ready();step(1,false);expect(playback.diagnostics().clock.rebases).to.equal(0);
      host+=200;context.currentTime+=0.2;step(2,true);
      expect(calls).to.deep.equal([Math.round(1.224*48000)]);
      host+=200;context.currentTime+=0.2;step(3,true);
      expect(calls).to.have.length(1);expect(playback.diagnostics().clock.rebases).to.equal(1);
      expect(playback.diagnostics().rejected).to.be.greaterThan(0);
    } finally {await playback.dispose().completion;}
  });
  it('reanchors after disable and same-rate context replacement at the next committed batch', async () => {
    const project = createProcgenWorkstationProject(createMidiProject()), timeline = createProcgenPhysicalScoreClock(), calls = [];
    let context = { state: 'running', currentTime: 1, sampleRate: 48000 }, enabled = true, notify, host = 1000;
    const backend = { prepare: async () => ({ status: 'ready' }), begin: (...args) => { calls.push(args); return { status: 'accepted', stage: 'scheduled' }; },
      end: () => ({ status: 'accepted', stage: 'scheduled' }), cancelGeneration() {}, dispose() {} };
    const session = { getState: () => ({ enabled }), enable: async () => enabled, stop() {}, dispose() {}, createInstrumentBackend: () => backend };
    const audio = { createSession: () => session, getAudioContext: () => context, getState: () => ({ enabled }), subscribe: fn => { notify = fn; return () => {}; } };
    const playback = createProcgenPhysicalPlayback({ audio, getGraph: () => project.procgen.physicalGraph, scoreTimeline: timeline, now: () => host }); await playback.ready();
    const step = tick => { const batch = { version: 1, batchId: 'b' + tick, worldId: 'world', generation: 1, tick, sourceTimeMs: tick * 60, tickDurationMs: 60,
      completeness: { status: 'complete', dropped: 0 }, facts: [{ kind: 'TerrainWorkCommitted', eventId: 'e' + tick, causalSequence: tick, actorId: 1, laneId: 0, operationKind: 'build' }] };
    playback.processBatch(batch, { bpm: 120, position: timeline.observe(batch, { bpm: 120 }) }); };
    step(1); enabled = false; notify({ enabled }); host += 60; context.currentTime += 0.06; enabled = true; notify({ enabled }); step(2);
    host += 60; context = { ...context, currentTime: 2 }; notify({ enabled }); step(3);
    expect(calls).to.have.length(3); expect(playback.diagnostics().clock.rebases).to.equal(3);
    expect(playback.diagnostics().rejected).to.equal(0); await playback.dispose().completion;
  });
});
