import { expect } from 'chai';
import { createProcgenMidiOutput } from '../../js/app/procgen/ProcgenMidiOutput.js';
import { SoundEventBus, SoundEffectIds } from '../../js/game/SoundEvents.js';
import { EventHandler } from '../../js/util/EventHandler.js';
import { makeOutput } from '../support/midi-output.js';
import { withFakeClockAndPerformance } from '../support/timers.js';

const fixture = (backend = 'midi', reviewed = true, deferredLibrary = false) => {
  const calls = [], secondCalls = [], outputs = [makeOutput([1], calls, 'first'), makeOutput([1], secondCalls, 'second')]; outputs[0].name = 'First device'; outputs[1].name = 'Second device';
  const listeners = new Map(), webMidi = { enabled: false, outputs, requests: 0,
    async enable(options) { expect(options.sysex).to.equal(false); this.requests++; this.enabled = true; },
    addListener(name, callback) { listeners.set(name, callback); }, removeListener(name) { listeners.delete(name); } };
  const local = { starts: 0, stops: 0, audio: { getState: () => ({ enabled: false }) }, getState: () => ({ enabled: false, status: 'off' }),
    start() { this.starts++; return true; }, stop() { this.stops++; }, suspendGame: () => false, resumeGame: () => false, syncConfig: () => true, setCapture() {}, dispose() {} };
  const makeView = () => {
    const timer = { frameTime: 60, speedFactor: 1, onGameTick: new EventHandler(), getGameTicks: () => 0 };
    const game = { soundEvents: new SoundEventBus(timer), getGameTimer: () => timer };
    return { game, midiPreviewRouter: null, setMidiPreviewRouter(router) { this.midiPreviewRouter?.detach(); this.midiPreviewRouter = router; router?.attach(game.soundEvents, { game }); } };
  };
  let view = makeView();
  const config = { enabled: false, mpe: { enabled: false }, defaultChannel: 1, timing: { scheduleAheadMs: 0 }, position: { mappings: [] },
    sfx: { [SoundEffectIds.SPAWN]: { note: 61, velocity: 90, durationTicks: 2, outputId: 'unrelated-saved-device' } } };
  let library = deferredLibrary ? null : webMidi, resolveLibrary, loads = 0;
  const loading = deferredLibrary ? new Promise(resolve => { resolveLibrary = resolve; }) : null;
  const output = createProcgenMidiOutput({ local, backend, getView: () => view, getConfig: () => config, getWebMidi: () => library,
    loadWebMidi: deferredLibrary ? () => { loads++; return loading; } : null });
  if (backend === 'midi' && reviewed) output.setOutputId('first');
  return { output, webMidi, local, calls, secondCalls, config, get loads() { return loads; }, supplyLibrary() { library = webMidi; resolveLibrary(webMidi); }, get view() { return view; }, changeView() { view = makeView(); }, disconnect() { webMidi.outputs = []; listeners.get('disconnected')(); } };
};
describe('procgen selected audible destination', () => {
  for (const name of ['NotAllowedError', 'SecurityError']) for (const reviewed of [false, true]) it('keeps ' + name + ' explicit during ' + (reviewed ? 'activation' : 'discovery') + ' without automatic retry or local fallback', async () => {
    const f = fixture('midi', reviewed);
    f.webMidi.enable = async () => { f.webMidi.requests++; throw Object.assign(new Error('Browser blocked MIDI access'), { name }); };
    try {
      expect(await f.output.start()).to.equal(false);
      for (let index = 0; index < 3; index++) expect(f.output.getState()).to.include({ midiPermission: 'denied', failureKind: 'permission-denied', enabled: false });
      expect(f.webMidi.requests).to.equal(1); expect(f.local.starts).to.equal(0); expect(f.calls).to.have.length(0);
      expect(f.output.getState().message).to.include('denied or blocked');
    } finally { await f.output.dispose()?.completion; }
  });
  it('loads MIDI only on explicit discovery and shares a pending discovery without activating a route', async () => {
    const f = fixture('midi', false, true);
    try {
      expect(f.loads).to.equal(0); expect(f.output.getOperationalState().midiPermission).to.equal('unknown');
      const first = f.output.discover(), second = f.output.discover(); expect(first).to.equal(second); expect(f.loads).to.equal(1);
      expect(f.webMidi.requests).to.equal(0); f.supplyLibrary(); expect(await first).to.have.length(2);
      expect(f.webMidi.requests).to.equal(1); expect(f.view.midiPreviewRouter).to.equal(null); expect(f.calls).to.have.length(0);
      f.output.setOutputId('first'); expect(await f.output.start()).to.equal(true); expect(f.loads).to.equal(1);
      f.disconnect(); expect(f.output.getState().enabled).to.equal(false);
    } finally { f.output.dispose(); }
  });
  it('does not request permission after a pending library load is stopped, disposed or replaced', async () => {
    for (const operation of ['discover', 'start']) for (const cancel of ['stop', 'dispose']) {
      const f = fixture('midi', operation === 'start', true);
      try {
        const work = f.output[operation](); f.output[cancel](); f.supplyLibrary(); await work;
        expect(f.webMidi.requests).to.equal(0); expect(f.view.midiPreviewRouter).to.equal(null); expect(f.calls).to.have.length(0);
      } finally { f.output.dispose(); }
    }
    const f = fixture('midi', true, true);
    try { const work = f.output.start(); f.changeView(); f.supplyLibrary(); expect(await work).to.equal(false); expect(f.webMidi.requests).to.equal(0); }
    finally { f.output.dispose(); }
  });
  it('discovers without choosing or activating a port, then requires a reviewed ID independent of enumeration order', async () => {
    const f = fixture('midi', false);
    try {
      expect(f.output.getState()).to.include({ enabled: false, selectedOutputId: null }); expect(f.webMidi.requests).to.equal(0);
      expect(await f.output.start()).to.equal(false); expect(f.webMidi.requests).to.equal(1); expect(f.view.midiPreviewRouter).to.equal(null);
      expect(f.output.getState()).to.include({ status: 'needs-selection', enabled: false, selectedOutputId: null, discoveredOutputCount: 2, midiPermission: 'granted' });
      expect(f.calls).to.have.length(0); expect(f.secondCalls).to.have.length(0);
      f.webMidi.outputs.reverse(); await f.output.discover(); expect(f.output.getState().selectedOutputId).to.equal(null);
      f.output.setOutputId('first'); expect(f.output.getState()).to.include({ enabled: false, selectedOutputId: 'first', selectedOutputName: 'First device' });
      expect(await f.output.start()).to.equal(true); expect(f.output.getState()).to.include({ enabled: true, outputId: 'first' }); expect(f.secondCalls).to.have.length(0);
    } finally { f.output.dispose(); }
  });
  it('isolates duplicate names, inactive endpoint removal and discovery from the activated route', async () => {
    const f = fixture('midi', false); f.webMidi.outputs.forEach(port => { port.name = 'Identical keyboard'; });
    try {
      await f.output.discover(); f.output.setOutputId('second'); expect(await f.output.start()).to.equal(true); const router = f.view.midiPreviewRouter, writes = f.secondCalls.length;
      await f.output.discover(); expect(f.view.midiPreviewRouter).to.equal(router); expect(f.secondCalls).to.have.length(writes); expect(f.calls).to.have.length(0);
      f.webMidi.outputs = f.webMidi.outputs.filter(port => port.id === 'second'); f.output.refreshDevices();
      expect(f.view.midiPreviewRouter).to.equal(router); expect(f.output.getState()).to.include({ outputId: 'second', enabled: true }); expect(f.secondCalls).to.have.length(writes);
      f.webMidi.outputs = []; f.output.refreshDevices(); expect(f.output.getState()).to.include({ enabled: false, selectedOutputId: 'second', selectedOutputName: 'Identical keyboard', failureKind: 'destination-missing' });
      f.webMidi.outputs = [makeOutput([1], [], 'second')]; f.output.refreshDevices(); expect(f.output.getState().enabled).to.equal(false);
    } finally { f.output.dispose(); }
  });
  it('cancels discovery publication and keeps denied access separate from a missing device', async () => {
    const f = fixture('midi', false); let resolve;
    try {
      f.webMidi.enable = () => new Promise(done => { resolve = () => { f.webMidi.enabled = true; done(); }; });
      const pending = f.output.discover(); f.output.stop(); resolve(); await pending;
      expect(f.output.getState()).to.include({ status: 'off', enabled: false, selectedOutputId: null }); expect(f.view.midiPreviewRouter).to.equal(null);
      f.webMidi.enabled = false; f.webMidi.enable = async () => { throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); };
      f.output.setOutputId('first'); expect(await f.output.start()).to.equal(false); expect(f.output.getState()).to.include({ midiPermission: 'denied', failureKind: 'permission-denied', enabled: false });
      expect(f.calls).to.have.length(0); expect(f.secondCalls).to.have.length(0); expect(f.local.starts).to.equal(0);
    } finally { f.output.dispose(); }
  });
  it('retires the exact connection when the catalog reuses its ID, including suspended playback', async () => {
    for (const suspended of [false, true]) {
      const f = fixture();
      try {
        expect(await f.output.start()).to.equal(true);
        if (suspended) expect(f.output.suspendGame()).to.equal(true);
        f.webMidi.outputs[0] = makeOutput([1], f.secondCalls, 'first');
        expect(f.output.getState()).to.include({ enabled: false, failureKind: 'destination-missing' });
        if (suspended) expect(await f.output.resumeGame()).to.equal(false);
        else expect(f.output.syncStatus()).to.equal(true);
        expect(f.view.midiPreviewRouter).to.equal(null);
        expect(f.secondCalls).to.have.length(0);
        expect(await f.output.start()).to.equal(true);
      } finally { f.output.dispose(); }
    }
  });
  it('refuses a device replacement with the same ID during pending permission', async () => {
    const f = fixture();
    try {
      let grant;
      f.webMidi.enable = () => new Promise(resolve => { grant = () => { f.webMidi.enabled = true; resolve(); }; });
      const pending = f.output.start();
      f.webMidi.outputs[0] = makeOutput([1], f.secondCalls, 'first');
      grant();
      expect(await pending).to.equal(false);
      expect(f.view.midiPreviewRouter).to.equal(null); expect(f.secondCalls).to.have.length(0);
      expect(f.output.getState()).to.include({ enabled: false, failureKind: 'destination-missing' });
      expect(await f.output.start()).to.equal(true);
    } finally { f.output.dispose(); }
  });
  it('reports revoked permission without mutating a route during a state read, then retires it at the existing cadence', async () => {
    const f = fixture();
    try {
      await f.output.start(); const router = f.view.midiPreviewRouter, writes = f.calls.length; f.webMidi.enabled = false;
      for (let index = 0; index < 20; index++) expect(f.output.getOperationalState()).to.include({ enabled: false, failureKind: 'permission-revoked' });
      expect(f.view.midiPreviewRouter).to.equal(router); expect(f.calls).to.have.length(writes); expect(f.output.syncStatus()).to.equal(true); expect(f.view.midiPreviewRouter).to.equal(null);
    } finally { f.output.dispose(); }
  });
  it('requires current activation admission both before and after pending permission', async () => {
    const f = fixture('midi', false); let allowed = false, resolve;
    const output = createProcgenMidiOutput({ local: f.local, backend: 'midi', getView: () => f.view, getConfig: () => f.config, getWebMidi: () => f.webMidi, canActivate: () => allowed });
    try {
      output.setOutputId('first'); expect(await output.start()).to.equal(false); expect(f.webMidi.requests).to.equal(0);
      allowed = true; f.webMidi.enable = () => new Promise(done => { resolve = () => { f.webMidi.enabled = true; done(); }; });
      const pending = output.start(); allowed = false; resolve(); expect(await pending).to.equal(false); expect(output.getState().status).to.equal('selected');
      expect(f.view.midiPreviewRouter).to.equal(null); expect(f.calls).to.have.length(0);
    } finally { output.dispose(); f.output.dispose(); }
  });
  it('publishes completed MIDI activation to bounded subscribers and isolates a failed consumer', async () => {
    const f = fixture(), states = [];
    const remove = f.output.subscribe(state => states.push(state)); f.output.subscribe(() => { throw new Error('Detached presentation'); });
    try {
      expect(await f.output.start()).to.equal(true); expect(states.at(-1)).to.include({ selectedBackend: 'midi', enabled: true, status: 'live', outputId: 'first' });
      expect(Object.isFrozen(states.at(-1))).to.equal(true); expect(f.webMidi.requests).to.equal(1);
      remove(); const count = states.length; f.output.stop(); expect(states).to.have.length(count);
    } finally { f.output.dispose(); }
  });
  it('retains held gates, unsounded phrases and sent history for span/tension edits, with deliberate source-tail cancellation', async () => {
    await withFakeClockAndPerformance(async clock => {
      const f = fixture(), source = f.config.sfx[SoundEffectIds.SPAWN];
      source.notes = [61, 65, 69]; source.durationTicks = 24; source.phrase = { enabled: true, mode: 'up', spacingTicks: 2 };
      f.config.ensemble = { enabled: false, roles: [], tension: { enabled: false, amount: 0.3 } };
      await f.output.start(); f.view.game.soundEvents.emit({ sfxId: SoundEffectIds.SPAWN }); clock.tick(1);
      const router = f.view.midiPreviewRouter, scheduler = router.scheduler;
      expect(scheduler._activeNotes.size).to.equal(1); expect(scheduler.gamePhrases.voices.size).to.equal(1);
      const gate = [...scheduler._activeNotes.values()][0], tail = [...scheduler.gamePhrases.voices.values()][0];
      scheduler.getRateSnapshot();
      const history = scheduler._rateSent.map(entry => ({ ...entry })); expect(history.length).to.be.greaterThan(0);
      const calls = f.calls.length; expect(f.output.syncConfig()).to.equal(false); expect(f.calls.length).to.equal(calls);
      f.config.automationSpans = [{ id: 'velocity-span', enabled: true, target: 'velocity', min: 50, max: 90, span: { domain: 'beats', start: 0, duration: 8, shape: 'ramp' } }];
      f.config.ensemble.tension.amount = 0.7; expect(f.output.syncConfig()).to.equal(true);
      expect([...scheduler._activeNotes.values()][0]).to.equal(gate); expect([...scheduler.gamePhrases.voices.values()][0]).to.equal(tail);
      f.config.automationSpans[0].max = 100;
      expect(f.output.syncConfig()).to.equal(true); expect(router.automationSpans.entries[0].max).to.equal(100);
      expect([...scheduler._activeNotes.values()][0]).to.equal(gate); expect([...scheduler.gamePhrases.voices.values()][0]).to.equal(tail);
      expect(scheduler._rateSent).to.deep.equal(history);
      source.eventPriority = 0; expect(f.output.syncConfig()).to.equal(true);
      expect([...scheduler._activeNotes.values()][0]).to.equal(gate); expect(scheduler._rateSent).to.deep.equal(history);
      expect(scheduler.gamePhrases.voices.size).to.equal(0);
      source.disabled = true; expect(f.output.syncConfig()).to.equal(true);
      expect(scheduler._activeNotes.size).to.equal(0); expect(scheduler._rateSent.slice(0, history.length)).to.deep.equal(history);
      expect(f.calls.some(call => call.type === 'noteOff')).to.equal(true); f.output.dispose();
    });
  });

  it('cancels pending permission on suspend and rejects a changed exact game even without a suspension callback', async () => {
    for (const suspend of [true, false]) {
      const f = fixture(); let resolve;
      f.webMidi.enable = () => { f.webMidi.requests++; return new Promise(yes => { resolve = yes; }); };
      const old = f.view, pending = f.output.start();
      if (suspend) expect(f.output.suspendGame()).to.equal(false);
      f.changeView(); f.webMidi.enabled = true; resolve(); expect(await pending).to.equal(false);
      expect(old.midiPreviewRouter).to.equal(null); expect(f.view.midiPreviewRouter).to.equal(null);
      expect(f.output.getState().enabled).to.equal(false); expect(await f.output.resumeGame()).to.equal(false);
      expect(f.output.getState().message).to.include(suspend ? 'canceled' : 'changed');
      expect(await f.output.start()).to.equal(true); expect(f.webMidi.requests).to.equal(1); expect(f.local.starts).to.equal(0); f.output.dispose();
    }
  });

  it('exposes an actual API failure without a state-read side effect, then detaches at the existing status cadence', async () => {
    await withFakeClockAndPerformance(async clock => {
      const f = fixture(), records = [], channel = f.webMidi.outputs[0].channels[1], send = channel.sendNoteOn;
      f.output.setCapture({ isActive: () => true, record(stage, fields) { records.push({ stage, ...fields }); return records.length; } });
      await f.output.start(); channel.sendNoteOn = () => { throw new Error('test port closed'); };
      f.view.game.soundEvents.emit({ sfxId: SoundEffectIds.SPAWN }); clock.tick(1);
      const router = f.view.midiPreviewRouter;
      expect(f.output.getState()).to.include({ status: 'error', enabled: false, backend: 'midi-output-error' });
      expect(f.output.getState().message).to.include('test port closed'); expect(f.view.midiPreviewRouter).to.equal(router);
      expect(records.find(record => record.stage === 'api-failed')).to.include({ accepted: false, outputId: 'first', backend: 'midi-output-api' });
      expect(f.output.syncStatus()).to.equal(true); expect(f.view.midiPreviewRouter).to.equal(null); expect(router.scheduler._activeNotes.size).to.equal(0);
      expect(f.output.getState()).to.include({ status: 'error', enabled: false, backend: 'no-active-output' }); expect(f.local.starts).to.equal(0);
      channel.sendNoteOn = send; expect(await f.output.start()).to.equal(true); expect(f.webMidi.requests).to.equal(1);
      f.output.dispose();
    });
  });

  it('never requests device permission from a URL choice or browser listening', async () => {
    const f = fixture('synth'); expect(f.webMidi.requests).to.equal(0); await f.output.start();
    expect(f.local.starts).to.equal(1); expect(f.webMidi.requests).to.equal(0);
    f.output.setBackend('midi'); expect(f.webMidi.requests).to.equal(0); expect(f.output.getState().enabled).to.equal(false); f.output.dispose();
  });
  it('sends real game notes only to the chosen device and stops its owned gates', async () => {
    await withFakeClockAndPerformance(async clock => {
      const f = fixture(); f.output.setOutputId('second'); expect(await f.output.start()).to.equal(true);
      f.view.game.soundEvents.emit({ sfxId: SoundEffectIds.SPAWN }); clock.tick(1);
      expect(f.secondCalls.filter(call => call.type === 'noteOn').map(call => call.note)).to.deep.equal([61]); expect(f.calls).to.have.length(0);
      expect(f.output.getState()).to.include({ backend: 'web-midi', outputId: 'second', outputName: 'Second device' }); expect(f.local.starts).to.equal(0);
      const scheduler = f.view.midiPreviewRouter.scheduler;
      f.output.stop(); expect(f.view.midiPreviewRouter).to.equal(null); expect(f.output.getState().backend).to.equal('no-active-output');
      expect(f.secondCalls.some(call => call.type === 'noteOff' && call.note === 61)).to.equal(true);
      expect(scheduler._activeNotes.size).to.equal(0); expect(scheduler._pendingNoteOns.size).to.equal(0); f.output.dispose();
    });
  });
  it('cancels an in-flight permission request without attaching a stale route', async () => {
    const f = fixture(); let resolve; f.webMidi.enable = () => new Promise(yes => { resolve = yes; });
    const pending = f.output.start(); f.output.stop(); f.webMidi.enabled = true; resolve();
    expect(await pending).to.equal(false); expect(f.view.midiPreviewRouter).to.equal(null); expect(f.output.getState().enabled).to.equal(false); f.output.dispose();
  });
  it('resumes with a replacement game without requesting permission or activating browser synth', async () => {
    const f = fixture(); await f.output.start(); const old = f.view;
    expect(f.output.suspendGame()).to.equal(true); expect(old.midiPreviewRouter).to.equal(null); f.changeView();
    expect(await f.output.resumeGame()).to.equal(true); expect(f.view.midiPreviewRouter).not.to.equal(null); expect(f.webMidi.requests).to.equal(1); expect(f.local.starts).to.equal(0);
    f.disconnect(); expect(f.view.midiPreviewRouter).to.equal(null); expect(f.output.getState().status).to.equal('error'); expect(f.output.getState().message).to.include('disconnected'); f.output.dispose();
  });
  it('keeps missing-device and denied-permission errors actionable without silently synthesizing', async () => {
    const f = fixture(); f.output.setOutputId('missing'); expect(await f.output.start()).to.equal(false); expect(f.output.getState().message).to.include('No selected MIDI output'); expect(f.local.starts).to.equal(0);
    f.webMidi.enabled = false; f.webMidi.enable = async () => { const error = new Error('denied'); error.name = 'NotAllowedError'; throw error; };
    expect(await f.output.start()).to.equal(false); expect(f.output.getState().message).to.include('permission denied'); f.output.dispose();
  });
});
