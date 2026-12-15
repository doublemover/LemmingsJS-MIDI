import { expect } from 'chai';
import { withFakeClockAndPerformance } from '../support/timers.js';
import { createLocalGamePreview } from '../../js/app/midi-ui/localGamePreview.js';
import { gameViewMidiMethods } from '../../js/game/game-view/GameViewMidi.js';
import { gameViewEditorModeMethods } from '../../js/game/game-view/GameViewEditorMode.js';
import { gameViewRuntimeMethods } from '../../js/game/game-view/GameViewRuntime.js';
import { gameViewLevelSelectionMethods } from '../../js/game/game-view/GameViewLevelSelection.js';
import { SoundEventBus, SoundEffectIds, SoundEventTypes } from '../../js/game/SoundEvents.js';
import { EventHandler } from '../../js/util/EventHandler.js';
import { loadLocalInstrumentFixture, localInstrumentFixture, addSemanticAudioFixturePorts } from '../helpers/local-instrument-fixture.js';
import { createMidiProject, projectToMidiConfig } from '../../js/midi/project/MidiProject.js';
import { applyGameEventMidiPreset } from '../../js/midi/project/GameEventMidiPresets.js';

const deferred = () => {
  let resolve;
  const promise = new Promise(yes => { resolve = yes; });
  return { promise, resolve };
};

const makeAudio = () => {
  const calls = [];
  const listeners = new Set();
  let enabled = false;
  let pending = null;
  let serial = 0;
  const audio = {

    getState: () => ({ enabled, message: enabled ? 'Ready' : 'Audio off' }),
    subscribe: callback => { listeners.add(callback); return () => listeners.delete(callback); },
    enableCalls: 0,
    stopCalls: 0,
    disposeCalls: 0,
    async enable() {
      if (enabled) return true;
      audio.enableCalls += 1;
      const request = serial;
      const result = pending ? await pending.promise : true;
      if (request !== serial || !result) return false;
      enabled = true;
      return true;
    },
    stop() {
      serial += 1;
      enabled = false;
      audio.stopCalls += 1; calls.push({ type: 'clear' });
      for (const callback of listeners) callback(audio.getState());
    },
    async dispose() { audio.disposeCalls += 1; enabled = false; },
    waitForUnlock() { pending = deferred(); return pending; },
    interrupt() { enabled = false; for (const callback of listeners) callback(audio.getState()); },
    calls
  };
  addSemanticAudioFixturePorts(audio, row => calls.push(row));
  return audio;
};

const makeGame = () => {
  const timer = {
    tick: 0, frameTime: 60, speedFactor: 1, onGameTick: new EventHandler(),
    getGameTicks() { return this.tick; },
    get tps() { return 1000 / this.frameTime; },
    suspend() {}, continue() {}, isRunning: () => true
  };
  const bus = new SoundEventBus(timer);
  return { soundEvents: bus, getGameTimer: () => timer, timer, stop() {} };
};
const makeView = () => ({
  ...gameViewRuntimeMethods, ...gameViewMidiMethods,
  game: makeGame(), stage: {}, midiEnabled: false, midiRouter: null,
  midiPreviewRouter: null, _midiPreviewOnDispose: null, _midiPreviewDisposed: false,
  editorMode: false, editorPlaytest: false,
  _ensureWebMidiEnabled() { throw new Error('Must never request MIDI'); }
});
const config = () => ({
  enabled: false,
  defaultChannel: 1,
  mpe: { enabled: false },
  position: { mappings: [] },
  sfx: { [SoundEffectIds.SPAWN]: { trackId: 'fixture-track', instrumentRef: localInstrumentFixture().reference, note: 60, velocity: 50, durationTicks: 2, outputId: 'external-device' } },
  triggers: { 4: { trackId: 'fixture-track', instrumentRef: localInstrumentFixture().reference, note: 67, outputId: 'second-device' } }
});

const setup = (options = {}) => {
  const view = makeView();
  const audio = makeAudio();
  let source = config();
  const local = createLocalGamePreview({ getLemmings: () => view, getConfig: () => source, audio, ...options });
  return { view, audio, local, get source() { return source; }, set source(value) { source = value; } };
};

describe('local game note preview', function() {
  before(loadLocalInstrumentFixture);

  it('repairs only refused late resumptions and never moves the original release or duplicates ordinary attacks', async () => {
    const { createLiveLocalInstrumentSink } = await import('../../js/app/midi-ui/LiveLocalInstrumentSink.js');
    const { createSemanticFixtureBackend } = await import('../helpers/local-instrument-fixture.js');
    for (const [resumed, failure, jump, expected] of [[true,'late-attack',0.02,true], [false,'late-attack',0.02,false],
      [true,'late-attack',1,false], [true,'backend-failure-after-acceptance',0.02,false]]) {
      const calls = [], events = [], receipts = [];
      const context = { state: 'running', currentTime: 0, sampleRate: 48000 };
      const audio = addSemanticAudioFixturePorts({ getAudioContext: () => context, enable: async () => true, getState: () => ({ enabled: true }),
        createInstrumentBackend() {
          const backend = createSemanticFixtureBackend({ context, record: value => events.push(value) });
          return { ...backend, begin(intent, frame, execution) {
            calls.push([intent.voiceId, frame]);
            if (calls.length === 1) { context.currentTime = jump; return { status: 'rejected', reason: failure }; }
            return backend.begin(intent, frame, execution);
          } };
        } });
      const sink = createLiveLocalInstrumentSink({ audio, now: () => 0, onReceipt: receipt => receipts.push(receipt) });
      try {
        const source = config();
        await sink.prepare(source);
        expect(sink.submit({ ...source.sfx[SoundEffectIds.SPAWN], timeMs: 0, durationMs: 500, resumed })).to.equal(expected);
        expect(calls).to.have.length(expected ? 2 : 1);
        if (expected) {
          expect(calls[1][0]).to.equal(calls[0][0]);
          expect(events.filter(item => item.type === 'begin')).to.have.length(1);
          expect(events.find(item => item.type === 'end').targetFrame).to.equal(calls[0][1] + 24000);
          expect(receipts.at(-1)).to.include({ repair: 'resumed-after-late-refusal', requestedFrame: calls[0][1], targetFrame: calls[1][1] });
        } else expect(receipts.at(-1)).to.include({ status: 'rejected', reason: failure });
      } finally { await sink.dispose().completion; }
    }
  });
  it('unlocks physical-only output without assigning classic instruments or attaching a game router (#1290)', async () => {
    const state = setup({ getRoutingMode: () => 'physical' }); state.source = { enabled: false, sfx: {} };
    expect(await state.local.start()).to.equal(true); expect(state.local.getState()).to.include({ enabled: true, status: 'live' });
    expect(state.view.midiPreviewRouter).to.equal(null); expect(state.audio.calls.some(call => call.type === 'begin')).to.equal(false);
    expect(state.local.suspendGame()).to.equal(true); expect(await state.local.resumeGame()).to.equal(true);
    expect(state.view.midiPreviewRouter).to.equal(null); state.local.stop(); expect(state.local.getState().enabled).to.equal(false); await state.local.dispose();
  });
  it('requires explicit reactivation after a live routing-mode change and retires its old game router (#1290)', async () => {
    let mode = 'game-events'; const state = setup({ getRoutingMode: () => mode });
    expect(await state.local.start()).to.equal(true); const oldRouter = state.view.midiPreviewRouter; expect(oldRouter).not.to.equal(null);
    mode = 'physical'; state.local.syncConfig(); expect(state.local.getState().enabled).to.equal(false); expect(state.view.midiPreviewRouter).to.equal(null);
    expect(await state.local.start()).to.equal(true); expect(state.view.midiPreviewRouter).to.equal(null);
    mode = 'game-events'; state.local.syncConfig(); expect(state.local.getState().enabled).to.equal(false);
    expect(await state.local.start()).to.equal(true); expect(state.view.midiPreviewRouter).not.to.equal(oldRouter); await state.local.dispose();
  });
  it('does not publish a routing mode replaced during audio unlock (#1290)', async () => {
    let mode = 'physical'; const state = setup({ getRoutingMode: () => mode }), unlock = state.audio.waitForUnlock();
    const pending = state.local.start(); mode = 'game-events'; unlock.resolve(true);
    expect(await pending).to.equal(false); expect(state.local.getState().enabled).to.equal(false); expect(state.view.midiPreviewRouter).to.equal(null);
    expect(await state.local.start()).to.equal(true); expect(state.view.midiPreviewRouter).not.to.equal(null); await state.local.dispose();
  });
  it('refuses an unassigned local instrument and admits a later assigned retry', async () => {
    const state = setup(); state.source = { enabled: false, sfx: { [SoundEffectIds.SPAWN]: { note: 60 } } };
    expect(await state.local.start()).to.equal(false); expect(state.local.getState()).to.include({ enabled: false, status: 'error' });
    expect(state.local.getState().message).to.include('Choose a local instrument'); expect(state.view.midiPreviewRouter).to.equal(null);
    expect(state.audio.calls.some(call => call.type === 'begin')).to.equal(false);
    state.source = config(); expect(await state.local.start()).to.equal(true);
    state.view.game.soundEvents.emitSfx(SoundEventTypes.LEMMING_SPAWN, SoundEffectIds.SPAWN);
    expect(state.audio.calls.filter(call => call.type === 'begin')).to.have.length(1); await state.local.dispose();
  });
  it('retires a failed instrument preparation and prepares a clean retry', async () => {
    const state = setup(), catalog = state.audio.getInstrumentCatalog;
    state.audio.getInstrumentCatalog = async () => { throw new Error('catalog unavailable'); };
    expect(await state.local.start()).to.equal(false); expect(state.local.getState().status).to.equal('error'); expect(state.view.midiPreviewRouter).to.equal(null);
    state.audio.getInstrumentCatalog = catalog; expect(await state.local.start()).to.equal(true);
    state.view.game.soundEvents.emitSfx(SoundEventTypes.LEMMING_SPAWN, SoundEffectIds.SPAWN);
    expect(state.audio.calls.filter(call => call.type === 'begin')).to.have.length(1); await state.local.dispose();
  });
  it('retains one unlocked audio graph across replacement games and silences old gates', async function() {
    let current = makeView(); const old = current, audio = makeAudio();
    const local = createLocalGamePreview({ audio, getLemmings: () => current, getConfig: config });
    await local.start();
    old.game.soundEvents.emitSfx(SoundEventTypes.LEMMING_SPAWN, SoundEffectIds.SPAWN);
    const stops = audio.stopCalls;
    expect(local.suspendGame()).to.equal(true);
    expect(local.getState()).to.include({ enabled: true, status: 'suspended' });
    expect(old.game.soundEvents.onEvent.handlers.size).to.equal(0);
    expect(old.game.timer.onGameTick.handlers.size).to.equal(0);
    expect(old.midiPreviewRouter).to.equal(null);
    current = makeView();
    expect(await local.resumeGame()).to.equal(true);
    expect(audio.enableCalls).to.equal(1); expect(audio.stopCalls).to.equal(stops);
    expect(current.game.soundEvents.onEvent.handlers.size).to.equal(1);
    expect(current.game.timer.onGameTick.handlers.size).to.equal(1);
    expect(audio.calls.some(call => call.type === 'end' || call.type === 'clear')).to.equal(true);
    const count = audio.calls.filter(call => call.type === 'begin').length;
    old.game.soundEvents.emitSfx(SoundEventTypes.LEMMING_SPAWN, SoundEffectIds.SPAWN);
    expect(audio.calls.filter(call => call.type === 'begin')).to.have.length(count);
    current.game.soundEvents.emitSfx(SoundEventTypes.LEMMING_SPAWN, SoundEffectIds.SPAWN);
    expect(audio.calls.filter(call => call.type === 'begin')).to.have.length(count + 1);
    local.suspendGame(); local.panic();
    expect(await local.resumeGame()).to.equal(false);
    expect(current.midiPreviewRouter).to.equal(null);
    await local.dispose();
  });

  it('does not unlock again for a changed live view and respects interruption while suspended', async function() {
    let current = makeView(); const audio = makeAudio();
    const local = createLocalGamePreview({ audio, getLemmings: () => current, getConfig: config });
    await local.start(); current = makeView();
    expect(await local.start()).to.equal(true); expect(audio.enableCalls).to.equal(1);
    local.suspendGame(); audio.interrupt();
    expect(local.getState()).to.include({ enabled: false, status: 'error' });
    expect(await local.resumeGame()).to.equal(false);
    expect(current.midiPreviewRouter).to.equal(null);
    await local.dispose();
  });

  it('reuses immutable source identity without resetting arpeggios and refreshes after restart', async function() {
    const state = setup({ immutableConfig: true });
    await state.local.start();
    const router = state.view.midiPreviewRouter;
    router._arpStateBySfx.set('test', { index: 2 });
    const original = router.setMapping;
    let updates = 0;
    router.setMapping = function(mapping) { updates += 1; original.call(this, mapping); };
    expect(state.local.syncConfig()).to.equal(false);
    expect(state.local.syncConfig()).to.equal(false);
    expect(router._arpStateBySfx.get('test')).to.deep.equal({ index: 2 });
    expect(updates).to.equal(0);
    state.source = { ...state.source, sfx: { [SoundEffectIds.SPAWN]: { ...state.source.sfx[SoundEffectIds.SPAWN], note: 73 } } };
    expect(state.local.syncConfig()).to.equal(true);
    expect(updates).to.equal(1);
    expect(router._arpStateBySfx.get('test')).to.deep.equal({ index: 2 });
    state.local.stop();
    expect(await state.local.start()).to.equal(true);
    expect(state.view.midiPreviewRouter).not.to.equal(router);
    expect(state.view.midiPreviewRouter.mapping.config.sfx[SoundEffectIds.SPAWN].note).to.equal(73);
    await state.local.dispose();
  });

  it('refuses an explicitly unavailable local destination before initializing browser audio or routing', async function() {
    const { view, audio, local } = setup();
    view.midiAvailable = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await local.start()).to.equal(false);
    }
    expect(audio.enableCalls).to.equal(0);
    expect(audio.calls).to.deep.equal([]);
    expect(view.midiPreviewRouter).to.equal(null);
    expect(local.getState().enabled).to.equal(false);
    await local.dispose();
  });

  it('attaches a separate local router while hardware stays disabled and the project stays unchanged', async function() {
    const { view, audio, local, source } = setup();
    const before = JSON.stringify(source);
    let hardwareCalls = 0;
    view.setMidiEnabled = () => { hardwareCalls += 1; throw new Error('Hardware was already off'); };
    expect(await local.start()).to.equal(true);
    expect(local.getState()).to.include({ status: 'live', enabled: true });
    expect(view.midiRouter).to.equal(null);
    expect(view.midiEnabled).to.equal(false);
    expect(hardwareCalls).to.equal(0);
    expect(view.midiPreviewRouter.mapping.config.enabled).to.equal(true);
    expect(view.midiPreviewRouter.mapping.config.sfx[SoundEffectIds.SPAWN].outputId).to.equal(null);
    expect(view.midiPreviewRouter.mapping.config.triggers[4].outputId).to.equal(null);
    expect(view.midiPreviewRouter.scheduler._listOutputs()).to.deep.equal([]);
    expect(JSON.stringify(source)).to.equal(before);
    view.game.soundEvents.emitSfx(SoundEventTypes.LEMMING_SPAWN, SoundEffectIds.SPAWN);
    expect(audio.calls.filter(call => call.type === 'begin')).to.have.length(1);
    await local.dispose();
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(0);
    expect(view.game.timer.onGameTick.handlers.size).to.equal(0);
  });

  it('disables active hardware before attaching local routing and never restores it', async function() {
    const { view, audio, local } = setup();
    const order = [];
    const originalEnable = audio.enable;
    audio.enable = () => { if (!audio.getState().enabled) order.push('unlock'); return originalEnable(); };
    view.midiEnabled = true;
    view.setMidiEnabled = async value => { order.push(`hardware:${value}`); view.midiEnabled = value; };
    const originalAttach = view.setMidiPreviewRouter;
    view.setMidiPreviewRouter = function(router, callback) { if (router) order.push('attach'); originalAttach.call(this, router, callback); };
    expect(await local.start()).to.equal(true);
    expect(order).to.eql(['unlock', 'hardware:false', 'attach']);
    local.stop();
    expect(view.midiEnabled).to.equal(false);
    expect(order.filter(value => value.startsWith('hardware'))).to.eql(['hardware:false']);
    await local.dispose();
  });

  it('never reattaches hardware when an earlier permission request resolves after switching local', async function() {
    const { local, view } = setup();
    const permission = deferred();
    let enableRequests = 0;
    view._ensureWebMidiEnabled = () => { enableRequests += 1; return permission.promise; };
    view._loadMidiMapping = async () => { throw new Error('Stale enable must stop before loading'); };
    const hardwareStart = view.setMidiEnabled(true);
    expect(view.midiEnabled).to.equal(true);
    expect(await local.start()).to.equal(true);
    permission.resolve({ enabled: true });
    await hardwareStart;
    expect(view.midiRouter).to.equal(null);
    expect(view.midiEnabled).to.equal(false);
    expect(view.midiPreviewRouter).not.to.equal(null);
    expect(enableRequests).to.equal(1);
    await local.dispose();
  });

  it('makes repeated starts idempotent and only updates changed derived configs', async function() {
    const state = setup();
    const { local, view, audio } = state;
    await local.start();
    const router = view.midiPreviewRouter;
    let updates = 0;
    const original = router.setMapping;
    router.setMapping = function(mapping) { updates += 1; original.call(this, mapping); };
    expect(local.syncConfig()).to.equal(false);
    expect(await local.start()).to.equal(true);
    expect(view.midiPreviewRouter).to.equal(router);
    expect(audio.enableCalls).to.equal(1);
    expect(updates).to.equal(0);
    state.source = { ...state.source, enabled: true };
    expect(local.syncConfig()).to.equal(false);
    state.source.sfx[SoundEffectIds.SPAWN].note = 72;
    expect(local.syncConfig()).to.equal(true);
    expect(updates).to.equal(1);
    expect(local.syncConfig()).to.equal(false);
    await local.dispose();
  });

  it('stop during unlock prevents stale attachment and a later start works', async function() {
    const { local, view, audio } = setup();
    const pending = audio.waitForUnlock();
    const starting = local.start();
    local.stop();
    pending.resolve(true);
    expect(await starting).to.equal(false);
    expect(view.midiPreviewRouter).to.equal(null);
    expect(local.getState().status).to.equal('off');
    expect(await local.start()).to.equal(true);
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(1);
    await local.dispose();
  });

  it('a rapid restart only attaches the latest request', async function() {
    const { local, view, audio } = setup();
    const pending = audio.waitForUnlock();
    const first = local.start();
    const second = local.start();
    pending.resolve(true);
    expect(await first).to.equal(false);
    expect(await second).to.equal(true);
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(1);
    await local.dispose();
  });

  it('disposal during unlock is permanent and closes audio exactly once', async function() {
    const { local, view, audio } = setup();
    const pending = audio.waitForUnlock();
    const starting = local.start();
    const disposal = local.dispose();
    expect(local.dispose()).to.equal(disposal);
    pending.resolve(true);
    expect(await starting).to.equal(false);
    expect(await local.start()).to.equal(false);
    expect(view.midiPreviewRouter).to.equal(null);
    expect(audio.disposeCalls).to.equal(1);
    expect(local.getState().status).to.equal('disposed');
  });

  it('declines unavailable audio or game without attaching listeners', async function() {
    const { local, view, audio } = setup();
    const pending = audio.waitForUnlock();
    pending.resolve(false);
    expect(await local.start()).to.equal(false);
    expect(local.getState().status).to.equal('error');
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(0);
    await local.dispose();
    const noGame = createLocalGamePreview({ audio: makeAudio() });
    expect(await noGame.start()).to.equal(false);
    expect(noGame.getState().message).to.include('not ready');
    await noGame.dispose();
  });

  it('rejects a changed or disposed view after asynchronous audio unlock', async function() {
    let current = makeView();
    const audio = makeAudio();
    const local = createLocalGamePreview({ audio, getLemmings: () => current, getConfig: config });
    const oldView = current;
    const pending = audio.waitForUnlock();
    const starting = local.start();
    current = makeView();
    pending.resolve(true);
    expect(await starting).to.equal(false);
    expect(oldView.midiPreviewRouter).to.equal(null);
    expect(current.midiPreviewRouter).to.equal(null);
    expect(local.getState().message).to.include('changed');
    await local.dispose();
  });

  it('detaches listeners and silences queued notes after audio interruption', async function() {
    const { local, view, audio } = setup();
    await local.start();
    audio.interrupt();
    expect(view.midiPreviewRouter).to.equal(null);
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(0);
    expect(view.game.timer.onGameTick.handlers.size).to.equal(0);
    expect(local.getState()).to.include({ status: 'error', enabled: false });
    await local.dispose();
  });

  it('retains bounded phrase progression on real game ticks only', async function() {
    await withFakeClockAndPerformance(async clock => {
      const { local, view, audio } = setup({
        getConfig: () => { const project = applyGameEventMidiPreset(createMidiProject({
          enabled: false, global: { mpe: { enabled: false }, density: { velocityBoost: 0, durationScale: 0 } }
        }), 'game-major', { mode: 'phrase' }); for (const track of project.tracks) track.instrumentRef = localInstrumentFixture().reference; return projectToMidiConfig(project); }
      });
      await local.start();
      view.midiPreviewRouter._nowMs = () => view.game.timer.tick * 60;
      view.midiPreviewRouter.scheduler._nowMs = () => view.game.timer.tick * 60;
      const notes = () => audio.calls.filter(call => call.type === 'begin');
      view.game.soundEvents.emitSfx(SoundEventTypes.LEMMING_SPAWN, SoundEffectIds.SPAWN);
      expect(notes().map(call => call.note)).to.eql([76]);
      await Promise.resolve();
      expect(notes()).to.have.length(1);
      for (let index = 0; index < 8; index += 1) {
        view.game.timer.tick += 1; clock.tick(60);
        view.game.timer.onGameTick.trigger();
      }
      expect(notes().map(call => call.note)).to.eql([76, 72, 67, 64, 60]);
      local.panic();
      view.game.timer.tick += 5;
      view.game.timer.onGameTick.trigger();
      expect(notes()).to.have.length(5);
      await local.dispose();
    });
  });
});

describe('GameView local preview lifecycle', function() {
  before(loadLocalInstrumentFixture);
  it('detaches the previous bus on level change and reattaches despite hardware being disabled', async function() {
    const { local, view, audio } = setup();
    await local.start();
    const previousGame = view.game;
    let stops = 0;
    previousGame.stop = () => { stops += 1; };
    Object.assign(view, {
      autoMoveTimer: null,
      gameResources: { getLevelGroups: () => [], getLevel: async () => ({}) },
      _getSavedLevelEntries: () => [], _isSavedGroupIndex: () => false,
      changeHtmlText() {}, updateQuery() {}, log: { debug() {} }, stage: null,
      start() { this.game = makeGame(); this._attachMidiPreview(this.game); }
    });
    await gameViewLevelSelectionMethods.loadLevel.call(view); await new Promise(resolve => setImmediate(resolve));
    expect(stops).to.equal(1);
    expect(previousGame.soundEvents.onEvent.handlers.size).to.equal(0);
    expect(previousGame.timer.onGameTick.handlers.size).to.equal(0);
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(1);
    expect(audio.calls.some(call => call.type === 'clear')).to.equal(true);
    await local.dispose();
  });

  it('silences editor entry, attaches playtest, detaches its stop and reattaches after exit', async function() {
    const { local, view } = setup();
    await local.start();
    view.editorSession = {};
    gameViewEditorModeMethods.enterEditorMode.call(view);
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(0);
    gameViewEditorModeMethods.setEditorPlaytest.call(view, true);
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(1);
    gameViewEditorModeMethods.setEditorPlaytest.call(view, false);
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(0);
    gameViewEditorModeMethods.exitEditorMode.call(view);
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(1);
    await local.dispose();
  });

  it('does not attach an editor-only game until playtest starts', async function() {
    const { local, view } = setup();
    view.editorMode = true;
    await local.start();
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(0);
    gameViewEditorModeMethods.setEditorPlaytest.call(view, true);
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(1);
    await local.dispose();
  });

  it('silences pause without detaching, preserving game-clock phrases for single steps', async function() {
    const { local, view, audio } = setup();
    await local.start();
    gameViewRuntimeMethods.suspend.call(view);
    expect(audio.calls.some(call => call.type === 'clear')).to.equal(true);
    expect(view.game.soundEvents.onEvent.handlers.size).to.equal(1);
    await local.dispose();
  });

  it('GameView disposal stops the monitor and prevents stale routing', async function() {
    const { local, view } = setup();
    await local.start();
    view.stage = null;
    view.autoMoveTimer = null;
    view.resumeTimer = null;
    const disposedGame = view.game;
    gameViewEditorModeMethods.dispose.call(view);
    expect(view.game).to.equal(null);
    expect(view._midiPreviewDisposed).to.equal(true);
    expect(view.midiPreviewRouter).to.equal(null);
    expect(local.getState().status).to.equal('off');
    expect(disposedGame.soundEvents.onEvent.handlers.size).to.equal(0);
    expect(await local.start()).to.equal(false);
    await local.dispose();
  });

  for (const customLevel of [false, true]) {
    it(`attaches preview before ${customLevel ? 'custom-level' : 'normal'} game start with hardware off`, async function() {
      const { local, view } = setup();
      const game = makeGame();
      let startedWithPreview = false;
      Object.assign(game, {
        loadLevel: async () => {}, setGameDisplay() {}, setGuiDisplay() {},
        onGameEnd: new EventHandler(),
        start() { startedWithPreview = this.soundEvents.onEvent.handlers.size === 1; }
      });
      Object.assign(view, {
        game: null, gameFactory: { getGame: async () => game }, gameResources: {},
        stage: { getGameDisplay: () => ({}), getGuiDisplay: () => ({}), setCursorSprite() {} },
        _applyHistoryRetentionPolicy() {}, _registerMidiFlagTriggers() {},
        changeHtmlText() {}, log: { log(error) { throw new Error(String(error)); } },
        gameSpeedFactor: 1
      });
      await local.start();
      if (customLevel) await gameViewLevelSelectionMethods._startWithLevel.call(view, {});
      else await gameViewRuntimeMethods.start.call(view);
      expect(startedWithPreview).to.equal(true);
      expect(view.game).to.equal(game);
      expect(view.midiEnabled).to.equal(false);
      await local.dispose();
    });
  }

  it('normal stop reports off without a spurious interruption error', async function() {
    const statuses = [];
    const { local } = setup({ onStateChange: state => statuses.push(state.status) });
    await local.start();
    local.stop();
    expect(statuses.filter((status, index) => index === 0 || status !== statuses[index - 1])).to.eql(['off', 'starting', 'live', 'off']);
    await local.dispose();
  });

});

describe('exclusive local and hardware destinations', function() {
  it('a hardware enable through any GameView entry point stops local audition first', async function() {
    const order = [];
    const view = { ...gameViewMidiMethods, game: null, initMidiRouting: async () => { order.push('hardware'); } };
    view.setLocalAudioStopHandler(() => { order.push('stop-local'); });
    await view.setMidiEnabled(true);
    expect(order).to.deep.equal(['stop-local', 'hardware']);
    view.setLocalAudioStopHandler(null);
    await view.setMidiEnabled(false);
  });
});
