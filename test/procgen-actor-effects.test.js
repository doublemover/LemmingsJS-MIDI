import { expect } from 'chai';
import { ProcgenActorEffectDisplay } from '../js/app/procgen/ProcgenActorEffectDisplay.js';
import { normalizeActorEffectVisualProfile, createActorEffectVisualPreset } from '../js/app/procgen/ActorEffectVisualProfile.js';
import { connectProcgenActorEffectSource } from '../js/app/procgen/ProcgenActorEffectSource.js';
import { ProcgenActorEffectPass } from '../js/app/procgen/ProcgenActorEffectPass.js';
import { ProcgenLaneRenderer } from '../js/app/procgen/ProcgenLaneRenderer.js';
import { ProcgenRenderResources } from '../js/app/procgen/ProcgenRenderResources.js';
import { Lemming } from '../js/lemmings/Lemming.js';

const epoch = { worldId: 'world', generation: 1, executionEpoch: 2, graphRevision: 3, routeRevision: 4 };
const correlation = { executionEpoch: 2, audioFrame: 48000, presentationMs: 100, sampleRate: 48000 };
const sample = (patch = {}) => ({ version: 1, ...epoch, actorId: 2, owner: { kind: 'actor', actorId: 2 }, voiceId: 'voice2', onsetId: 'onset2', effectId: 'fx1', effectRevision: 1,
  quantity: 'pitch-modulation', value: 1, units: 'normalized-signed', evidenceClass: 'measured', muted: false, coverage: 'complete', appliedAudioFrame: 48000, window: { firstFrame: 47900, lastFrame: 48000 }, ...patch });
const managerFixture = (options = {}) => { const display = new ProcgenActorEffectDisplay(options); display.setEpoch(epoch); display.setProfile({ ...createActorEffectVisualPreset('pitch-shimmer', 'fx1'), intensity: 1, smoothingMs: 0 }); return display; };

const drawFixture = () => {
  const calls = [], canvases = [], document = { createElement() {
    const context = { globalAlpha: 1, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData(image) { this.upload = image.data.slice(); },
      drawImage(...args) { calls.push({ args, alpha: this.globalAlpha }); }, fillRect(...args) { calls.push({ anchor: args }); }, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} };
    const canvas = { width: 0, height: 0, getContext: () => context }; canvases.push(canvas); return canvas;
  } };
  const resources = new ProcgenRenderResources(document), renderer = Object.create(ProcgenLaneRenderer.prototype);
  Object.assign(renderer, { resources, window: { devicePixelRatio: 1 }, canvas: { width: 400, height: 200, getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }) },
    rasterStep: 1, scale: 2, originX: 0, originY: 0, viewWidth: 200, viewHeight: 100, presentationDpr: 1, frames: new WeakMap(), buffer: { width: 200, height: 100 },
    bufferContext: document.createElement().getContext(), effectVisibleActors: new Set(), _effectActor: null, _effectPresentationMs: 100, actorEffects: managerFixture({ budget: resources }) });
  renderer.actorEffectPass = new ProcgenActorEffectPass(renderer);
  const frame = (width, height, offsetX, offsetY) => { const data = new Uint8ClampedArray(width * height * 4).fill(255), mask = new Uint8Array(width * height).fill(1); mask[Math.floor(height / 2) * width + Math.floor(width / 2)] = 0;
    return { width, height, offsetX, offsetY, getData: () => data, getMask: () => mask }; };
  const body = frame(10, 12, -5, -12), countdown = frame(4, 4, 0, -20), actor = new Lemming(50, 40, 2);
  actor.action = { draw: graphics => graphics.drawFrame(body, actor.x, actor.y) }; actor.countdownAction = { draw: graphics => graphics.drawFrame(countdown, actor.x, actor.y) };
  return { renderer, actor, body, countdown, calls, canvases, dispose() { renderer.actorEffects.dispose(); renderer.actorEffectPass.dispose(); resources.dispose(); } };
};

describe('actor effect evidence and profiles', () => {
  it('preferentially displays qualified current motion over stronger blocked voices in either order', () => {
    for (const unavailable of [{ pending: true }, { muted: true }, { rejected: true }, { coverage: 'partial' },
      { bypassed: true }, { units: 'wrong' }, { evidenceClass: 'configured-parameter', presentationMs: 100 }]) {
      for (const reverse of [false, true]) {
        const display = managerFixture(), valid = sample({ value: 0.25, voiceId: 'eligible', onsetId: 'new' });
        const blocked = sample({ value: 1, voiceId: 'blocked', ...unavailable });
        for (const item of reverse ? [blocked, valid] : [valid, blocked]) expect(display.ingest(item, correlation)).to.equal(true);
        const frame = display.evaluate(2, 100);
        expect(frame.x).to.equal(0.75); expect(frame.sources[0]).to.include({ voiceId: 'eligible', contributors: 2 });
        expect(display.presented(2)).to.equal(frame); expect(display.mailboxes.get(2).policyStatic).to.equal(false);
        display.dispose();
      }
    }
  });
  it('keeps equal tap IDs separate across voices and admits fresh samples when a full mailbox has expired', () => {
    const display = managerFixture(); display.setProfile({ ...createActorEffectVisualPreset('dub-wake', 'fx1'), intensity: 1 });
    for (let i = 0; i < 12; i++) {
      expect(display.ingest(sample({ quantity: 'delay-tap-envelope', units: 'normalized', tapId: 'first', voiceId: 'voice' + i,
        sourcePosition: { x: i, y: 4 }, validUntilMs: 250 }), correlation)).to.equal(true);
    }
    expect(display.evaluate(2, 100).trails.map(tap => tap.x)).to.eql([9, 10, 11]);
    expect(display.ingest(sample({ voiceId: 'fresh' }), correlation)).to.equal(false);
    expect(display.ingest(sample({ voiceId: 'fresh' }), { ...correlation, presentationMs: 400 })).to.equal(true);
    expect(display.mailboxes.get(2).sources.size).to.equal(12); display.dispose();
  });
  it('keeps equal sequence values from independent voices and names the bounded reduction', () => {
    const display = managerFixture();
    expect(display.ingest(sample({ voiceId: 'a', onsetId: 'a', sequence: 1, value: 0.25 }), correlation)).to.equal(true);
    expect(display.ingest(sample({ voiceId: 'b', onsetId: 'b', sequence: 1, value: 0.75 }), correlation)).to.equal(true);
    const result = display.evaluate(2, 100); expect(result.x).to.equal(2.25);
    expect(result.sources[0]).to.include({ voiceId: 'b', contributors: 2, reduction: 'maximum-magnitude-qualified-voice' }); display.dispose();
  });

  it('requires complete stable owner/epoch/source identity and correlated applied frame windows', () => {
    const display = managerFixture();
    for (const patch of [{ generation: 9 }, { executionEpoch: 1 }, { graphRevision: 9 }, { routeRevision: 9 }, { owner: { kind: 'actor', actorId: 8 } }, { voiceId: '' }, { appliedAudioFrame: null }, { window: { firstFrame: 49000, lastFrame: 48000 } }, { units: {} }]) expect(display.ingest(sample(patch), correlation)).to.equal(false);
    expect(display.ingest(sample(), null)).to.equal(false); expect(display.ingest(sample(), correlation)).to.equal(true); expect(display.evaluate(2, 100).x).to.equal(3);
    expect(display.evaluate(9, 100).x).to.equal(0); display.dispose();
  });
  it('consumes the proposed AudioDisplaySample quantities with exact session and context correlation', () => {
    const display = managerFixture(); display.setEpoch({ ...epoch, contextEpoch: 7, executionEpoch: 'live/2', owner: 'game#42' });
    const value = { ...epoch, contextEpoch: 7, executionEpoch: 'live/2', owner: 'game#42', scope: 'actorVoice', actorId: 2, onsetId: 'o2', voiceId: 'v2', nodeId: 'fx1', sequence: 1,
      appliedFrame: 48000, windowStartFrame: 47900, windowEndFrame: 48000, validUntilFrame: 52800,
      quantities: [{ name: 'pitch-modulation', unit: 'normalized-signed', value: 1, evidenceClass: 'kernel-state' }], coverage: 'complete', processingState: {}, routeState: { muted: false } };
    const clock = { ...correlation, contextEpoch: 7, executionEpoch: 'live/2', uncertaintyMs: 2 };
    expect(display.ingestAudioDisplaySample(value, clock)).to.equal(true); expect(display.evaluate(2, 100).x).to.equal(3);
    expect(display.ingestAudioDisplaySample(value, clock)).to.equal(false);
    for (const patch of [{ owner: 'game#43' }, { scope: 'bus' }, { executionEpoch: 'old' }, { worldId: 'old-world' }, { validUntilFrame: 1 }]) expect(display.ingestAudioDisplaySample({ ...value, ...patch }, clock)).to.equal(false);
    expect(display.ingestAudioDisplaySample({ ...value, sequence: 2 }, { ...clock, uncertaintyMs: 100 })).to.equal(false);
    expect(display.evaluate(2, 201).x).to.equal(0);
    const delayed = { ...clock, outputLatencyMs: 120 };
    expect(display.ingestAudioDisplaySample({ ...value, sequence: 2, windowEndFrame: 53000 }, delayed)).to.equal(false);
    expect(display.ingestAudioDisplaySample({ ...value, sequence: 2 }, delayed)).to.equal(true);
    expect(display.evaluate(2, 260).x).to.equal(3);
    expect(display.evaluate(2, 321).x).to.equal(0); display.dispose();
  });
  it('preserves unknown output mute and window-peak detector evidence without claiming audible motion', () => {
    const display = managerFixture(); display.setProfile({ version: 1, enabled: true, intensity: 1, smoothingMs: 0, bindings: [{ effectId: 'fx1', quantity: 'amplitude-envelope', channel: 'scale' }] });
    display.ingest(sample({ quantity: 'amplitude-envelope', value: 0.8, units: 'normalized', muted: null, tap: 'pre-owner-bus', detectorDelayFrames: 128 }), correlation);
    const value = display.evaluate(2, 100); expect(value).to.include({ scale: 1, state: 'route-unknown' }); expect(value.sources[0]).to.include({ routeMuted: null, tap: 'pre-owner-bus', detectorDelayFrames: 128, windowLastFrame: 48000 }); display.dispose();
  });
  it('does not copy shared bus energy into actors or animate requested/configured/rejected parameters', () => {
    const display = managerFixture(); expect(display.ingest(sample({ owner: { kind: 'bus', id: 'reverb' } }), correlation)).to.equal(false);
    expect(display.getDiagnostics().aggregateSamples).to.equal(1);
    for (const patch of [{ pending: true }, { rejected: true }, { muted: true }, { bypassed: true }, { coverage: 'partial' }, { evidenceClass: 'applied-parameter' }]) {
      display.ingest(sample(patch), correlation); expect(display.evaluate(2, 100).x).to.equal(0);
    }
    display.ingest(sample({ evidenceClass: 'configured-parameter', presentationMs: 100 }), null);
    expect(display.evaluate(2, 100)).to.include({ x: 0, scale: 1, state: 'configured' }); display.dispose();
  });
  it('keeps zero-energy, measured modulation, bypassed tails and admitted onsets distinct', () => {
    const display = managerFixture(); display.setProfile({ version: 1, enabled: true, intensity: 1, smoothingMs: 0, bindings: [{ effectId: 'fx1', quantity: 'amplitude-envelope', channel: 'scale' }] });
    display.ingest(sample({ quantity: 'amplitude-envelope', value: 0, units: 'normalized' }), correlation);
    expect(display.evaluate(2, 100)).to.include({ scale: 1, state: 'applied' });
    display.ingest(sample({ quantity: 'amplitude-envelope', value: 0.8, units: 'normalized', evidenceClass: 'admitted-onset' }), correlation);
    expect(display.evaluate(2, 100).scale).to.be.closeTo(1.064, 1e-12);
    display.ingest(sample({ quantity: 'amplitude-envelope', value: 1, units: 'normalized', bypassed: true, tail: true }), correlation);
    expect(display.evaluate(2, 100)).to.include({ scale: 1.08, state: 'tail' }); display.dispose();
  });
  it('removes only the muted channel while a separately measured bypass tail continues to decay', () => {
    const display = managerFixture();
    display.setProfile({ version: 1, enabled: true, intensity: 1, smoothingMs: 120, bindings: [
      { channel: 'x', quantity: 'pitch-modulation', effectId: 'fx1' },
      { channel: 'outer', quantity: 'wet-tail-envelope', effectId: 'old' }
    ] });
    display.ingest(sample(), correlation);
    display.ingest(sample({ effectId: 'old', quantity: 'wet-tail-envelope', units: 'normalized', tail: true, bypassed: true }), correlation);
    expect(display.evaluate(2, 100)).to.include({ x: 3, outer: 1 });
    display.ingest(sample({ muted: true }), { ...correlation, presentationMs: 110 });
    expect(display.evaluate(2, 110)).to.include({ x: 0, outer: 1, state: 'tail' });
    expect(display.evaluate(2, 380)).to.include({ x: 0, outer: 0 });
    expect(display.frameKey(380)).to.include('quiet');
    display.dispose();
  });
  it('coalesces late samples, bounds future windows and fades stale evidence without an oscillator', () => {
    const display = managerFixture(); display.ingest(sample(), correlation);
    expect(display.evaluate(2, 100).x).to.equal(3); expect(display.evaluate(2, 200).x).to.equal(3);
    expect(display.evaluate(2, 290).x).to.be.closeTo(1.5, 1e-12); expect(display.evaluate(2, 380).x).to.equal(0);
    expect(display.ingest(sample({ window: { firstFrame: 47000, lastFrame: 47001 }, appliedAudioFrame: 47000 }), correlation)).to.equal(false);
    expect(display.ingest(sample({ window: { firstFrame: 48000, lastFrame: 96000 } }), correlation)).to.equal(false);
    expect(display.frameKey(2000)).to.include('quiet'); expect(display.getDiagnostics().actors).to.equal(0); display.dispose();
  });
  it('holds a static reduced marker through modulation zeros without hiding mute or expiry',()=>{
    const policy={matches:true,revision:1,release(){},retarget(){throw new Error('Decorative transition while reduced');}};
    const display=managerFixture({motionPolicy:policy});
    display.setProfile({version:1,enabled:true,intensity:1,smoothingMs:120,bindings:[
      {channel:'x',quantity:'pitch-modulation',effectId:'fx1'}]});
    for (let i=0;i<40;i++) {
      const value=[1,0,-1,0][i%4],now=100+i*20;
      expect(display.ingest(sample({value,sequence:i+1,validUntilMs:now+100}),{...correlation,presentationMs:now})).to.equal(true);
      const observed=display.evaluate(2,now);
      expect(observed).to.include({x:0,y:0,scale:1,inner:0.5});
      expect(observed.sources[0].value).to.equal(value);
      expect(display.frameKey(now)).to.include('quiet');
    }
    expect(display.evaluate(2,1000)).to.include({inner:0,outer:0,state:'stale'});
    display.ingest(sample({muted:true,sequence:50}),{...correlation,presentationMs:1001});
    expect(display.evaluate(2,1001)).to.include({inner:0,outer:0,state:'muted'});
    display.dispose();
  });
  it('caps combined channels and substitutes static accents for reduced motion and dense LOD', () => {
    const display = managerFixture(); display.setProfile({ version: 1, enabled: true, intensity: 1, smoothingMs: 0, bindings: [
      { channel: 'x', quantity: 'pitch-modulation', effectId: 'fx1', gain: 4 }, { channel: 'x', quantity: 'pitch-modulation', effectId: 'fx1', gain: 4 },
      { channel: 'inner', quantity: 'pitch-modulation', effectId: 'fx1' } ] });
    display.ingest(sample(), correlation); expect(display.evaluate(2, 100).x).to.equal(3);
    expect(display.evaluate(2, 100, { reducedMotion: true })).to.include({ x: 0, y: 0, scale: 1, inner: 0.5 });
    expect(display.evaluate(2, 100, { dense: true }).x).to.equal(0); display.dispose();
  });
  it('applies the exact authored response to each channel at one presentation instant', () => {
    const display = managerFixture(), bindings = [];
    const measured = [
      ['x', 'pitch-modulation', -0.5], ['y', 'y-modulation', 0.5],
      ['inner', 'drive-amount', 0.5], ['outer', 'filter-amount', 0.5],
      ['scale', 'amplitude-envelope', 0.5], ['trail', 'delay-tap-envelope', 0.5]
    ];
    for (const [channel, quantity, value] of measured) {
      bindings.push({ effectId: 'fx1', channel, quantity, curve: 'square', gain: 2, cap: 1, invert: true });
      display.ingest(sample({ quantity, value, patchId: 'reed', units: ['x', 'y'].includes(channel) ? 'normalized-signed' : 'normalized',
        ...(channel === 'trail' ? { tapId: 'echo', sourcePosition: { x: 2, y: 3 } } : {}) }), correlation);
    }
    const patch = { version: 1, bindings, enabled: true, intensity: 0.5, smoothingMs: 0 };
    display.setProfile(patch, { patchId: 'reed' });
    const state = display.evaluate(2, 100);
    expect(state).to.include({ x: 0.75, y: -0.75, inner: 0.75, outer: 0.75, scale: 0.98 });
    expect(state.trails[0].alpha).to.be.closeTo(0.15, 1e-9);
    for (const binding of bindings) {
      display.setProfile({ ...patch, bindings: [binding] }, { actorId: 2 });
      const isolated = display.evaluate(2, 100);
      expect(isolated.sources).to.have.length(1);
      for (const key of ['x', 'y', 'inner', 'outer', 'scale', 'trails'])
        expect(isolated[key], binding.channel + '/' + key).to.deep.equal(key === binding.channel || key === 'trails' && binding.channel === 'trail'
          ? state[key] : key === 'scale' ? 1 : key === 'trails' ? [] : 0);
    }
    display.setProfile({ ...patch, bindings: [{ ...bindings.at(-1), cap: 0 }] }, { actorId: 2 });
    expect(display.evaluate(2, 100).trails).to.be.empty;
    expect(display.profileScope(2)).to.equal('actor');
    expect(display.resetActorProfile(2)).to.equal(true); expect(display.profileScope(2)).to.equal('patch');
    expect(display.evaluate(2, 100)).to.deep.equal(state);
    display.dispose();
  });

  it('resolves tied taps by identity in either order and drops superseded positions', () => {
    for (const order of [['a','b'],['b','a']]) {
      const display = managerFixture();
      display.setProfile({ ...createActorEffectVisualPreset('dub-wake','fx1'), intensity:1 });
      const tap = tapId => sample({ quantity:'delay-tap-envelope', units:'normalized', tapId, sourcePosition:{ x:1,y:2 } });
      for (const id of order) expect(display.ingest(tap(id),correlation)).to.equal(true);
      expect(display.evaluate(2,100).sources[0].tapId).to.equal('a');
      expect(display.ingest({ ...tap('a'),sourcePosition:null },correlation)).to.equal(true);
      expect(display.evaluate(2,100).trails.map(row=>row.tapId)).to.deep.equal(['b']);
      expect(display.ingest(tap({}),correlation)).to.equal(false);
      display.dispose();
    }
  });
  it('reads CSS geometry once per drawn frame and refreshes it after resize', () => {
    const f = drawFixture(), pass = f.renderer.actorEffectPass;
    let reads=0, width=400;
    f.renderer.canvas.getBoundingClientRect=()=>{ reads++; return {left:0,top:0,width,height:200}; };
    f.renderer.actorEffects.ingest(sample(),correlation);
    for (const size of [400,800]) {
      width=size; pass.beginFrame();
      for (let i=0;i<128;i++) { pass.paddingFor(f.actor,f.body); f.actor.render(f.renderer); }
      expect(pass.canvasRect().width).to.equal(size); pass.endFrame();
    }
    expect(reads).to.equal(2); expect(pass.failures).to.equal(0); f.dispose();
  });
  it('retains only evidenced tap positions and clears only the removed actor', () => {
    const display = managerFixture(); display.setProfile({ ...createActorEffectVisualPreset('dub-wake', 'fx1'), intensity: 1, smoothingMs: 0 });
    for (let tap = 0; tap < 6; tap++) display.ingest(sample({ quantity: 'delay-tap-envelope', units: 'normalized', tapId: `tap${tap}`, sourcePosition: { x: tap * 10, y: 40 }, window: { firstFrame: 48000, lastFrame: 48000 + tap * 480 } }), correlation);
    const value = display.evaluate(2, 150); expect(value.trails.length).to.equal(3); expect(value.trails.map(tap => tap.x)).to.deep.equal([30, 40, 50]);
    display.ingest(sample({ actorId: 9, owner: { kind: 'actor', actorId: 9 }, voiceId: 'voice9', onsetId: 'onset9' }), correlation);
    display.removeActor(2); expect(display.getDiagnostics().actors).to.equal(1); expect(display.evaluate(9, 150).trails.length).to.equal(0); display.dispose();
  });
  it('bounds mailboxes and source slots with accounted retirement and immutable profile persistence', () => {
    const reservations = new Map(), display = managerFixture({ maxActors: 2, budget: { retain: (key, bytes) => reservations.set(key, bytes), release: key => reservations.delete(key) } });
    for (let id = 1; id <= 3; id++) display.ingest(sample({ actorId: id, owner: { kind: 'actor', actorId: id }, voiceId: `v${id}`, onsetId: `o${id}` }), correlation);
    expect(display.getDiagnostics()).to.include({ actors: 2, estimatedHistoryBytes: 131072 }); expect(reservations.size).to.equal(3);
    for (let source = 0; source < 20; source++) display.ingest(sample({ effectId: `fx${source}` }), correlation);
    expect(display.mailboxes.get(2).sources.size).to.equal(12);
    display.setProfile({ version: 1, enabled: true, bindings: [] }, { actorId: 2 }); const config = display.getConfiguration(); expect(Object.isFrozen(config.actors[0])).to.equal(true);
    const restored = managerFixture(); restored.restoreConfiguration(JSON.parse(JSON.stringify(config))); expect(restored.getProfile(2).enabled).to.equal(true);
    restored.setEpoch({ ...epoch, generation: 2 }); restored.restoreConfiguration(JSON.parse(JSON.stringify(config))); expect(restored.actorProfiles.size).to.equal(0);
    display.dispose(); restored.dispose(); expect(reservations.size).to.equal(0);
  });
  it('revokes only its read-only source lease on hidden state and ignores late callbacks', () => {
    const display = managerFixture(), identity = { ...epoch, executionEpoch: 'live/2', contextEpoch: 7 }, renderer = { actorEffects: display, world: { worldId: 'world', generation: 1 } };
    let receive, releases = 0;
    const backend = { observeDisplaySamples(listener, options) { receive = listener; expect(options.maxVoices).to.equal(32); expect(options.rateHz).to.equal(30); return () => releases++; } };
    const release = connectProcgenActorEffectSource({ renderer, backend, owner: 'game#42', identity, getCorrelation: () => ({ ...correlation, executionEpoch: 'live/2', contextEpoch: 7, uncertaintyMs: 1 }), maxVoices: 999, rateHz: 999 });
    display.setVisible(false); expect(releases).to.equal(1); release(); release(); expect(releases).to.equal(1);
    receive({}); expect(display.getDiagnostics().actors).to.equal(0); display.dispose(); expect(releases).to.equal(1);
  });
  it('gives deliberate actor overrides precedence over patch and global authored profiles', () => {
    const display = managerFixture(); display.setProfile({ version: 1, name: 'Patch', bindings: [] }, { patchId: 'patch' });
    display.setProfile({ version: 1, name: 'Actor', bindings: [] }, { actorId: 2 });
    expect(display.getProfile(2, 'patch').name).to.equal('Actor'); expect(display.getProfile(9, 'patch').name).to.equal('Patch');
    const normalized = normalizeActorEffectVisualProfile({ version: 1, intensity: 99, bindings: [{ effectId: 'fx1', channel: 'x', quantity: 'drive-amount' }] });
    expect(normalized.intensity).to.equal(1); expect(normalized.bindings.length).to.equal(0); display.dispose();
  });
});

describe('actual Lemming action effect scope and picking', () => {
  it('restores the current drawing style after a failing foot marker or tether', () => {
    for (const method of ['fillRect', 'stroke']) {
      const f = drawFixture(), context = f.renderer.bufferContext;
      const prior = { globalAlpha: 0.45, fillStyle: 'red', strokeStyle: 'blue', lineWidth: 4 };
      Object.assign(context, prior); context[method] = () => { throw new Error('Presentation interrupted'); };
      try {
        f.renderer.actorEffects.ingest(sample(), correlation); f.actor.render(f.renderer);
        expect(f.renderer.actorEffectPass.failures).to.equal(1);
        expect(context).to.include(prior);
      } finally { f.dispose(); }
    }
  });
  it('removes orphan profile reservations even after telemetry expired and defers pruning on incomplete ticks', () => {
    const display = managerFixture();
    const visibility = { publish() {}, isCurrent: () => false, actorIds: new Map([[3, {}]]) };
    try {
      for (const actorId of [2, 3]) display.setProfile({ version: 1 }, { actorId });
      display.ingest(sample(), correlation); display.frameKey(9999);
      expect(display.mailboxes.size).to.equal(0);
      display.prune(visibility);
      expect(display.actorProfiles.size).to.equal(2);
      visibility.isCurrent = () => true; display.prune(visibility);
      expect([...display.actorProfiles.keys()]).to.deep.equal([3]);
      expect(display.getDiagnostics().profileEstimatedBytes).to.equal(8192);
    } finally { display.dispose(); }
  });
  it('displaces only the action art, preserves countdown coordinates, shared pixels and actual getClickDistance', () => {
    const f = drawFixture(), before = f.body.getData().slice(), distances = [45, 50, 55, 60].map(x => f.actor.getClickDistance(x, 35));
    f.renderer.actorEffects.ingest(sample(), correlation); f.actor.render(f.renderer);
    const draws = f.calls.filter(call => call.args);
    expect(draws[0].args.slice(1)).to.deep.equal([50, 20, 4, 4]);
    expect(draws.some(call => call.args[1] === 46.5 && call.args[2] === 28 && call.args[3] === 10)).to.equal(true);
    expect(f.calls.some(call => call.anchor)).to.equal(true); expect(f.renderer._effectActor).to.equal(null);
    expect([45, 50, 55, 60].map(x => f.actor.getClickDistance(x, 35))).to.deep.equal(distances);
    expect(f.actor.x).to.equal(50); expect(f.actor.y).to.equal(40); expect(f.body.getData()).to.deep.equal(before); expect(f.renderer.bufferContext.globalAlpha).to.equal(1); f.dispose();
  });
  it('restores scope after action failure and leaves an unsampled same-pitch actor at its true position', () => {
    const f = drawFixture(); f.renderer.actorEffects.ingest(sample(), correlation);
    const other = new Lemming(50, 40, 9); other.action = { draw: graphics => graphics.drawFrame(f.body, 50, 40) }; other.render(f.renderer);
    expect(f.calls.filter(call => call.args).at(-1).args.slice(1)).to.deep.equal([45, 28, 10, 12]);
    f.actor.action.draw = () => { throw new Error('Injected action draw failure'); }; expect(() => f.actor.render(f.renderer)).to.throw('Injected'); expect(f.renderer._effectActor).to.equal(null); f.dispose();
  });
  it('anchors recorded tap ghosts in world space while the camera pans', () => {
    const f = drawFixture(); f.renderer.actorEffects.setProfile({ ...createActorEffectVisualPreset('dub-wake', 'fx1'), intensity: 1, smoothingMs: 0 });
    f.renderer.actorEffects.ingest(sample({ quantity: 'delay-tap-envelope', units: 'normalized', tapId: 'tap1', sourcePosition: { x: 30, y: 40 } }), correlation);
    f.actor.render(f.renderer); const first = f.calls.find(call => call.args && call.alpha < 1).args[1];
    f.calls.length = 0; f.renderer.originX = 10; f.actor.render(f.renderer); const second = f.calls.find(call => call.args && call.alpha < 1).args[1];
    expect(first - second).to.equal(10); expect(f.renderer.actorEffects.mailboxes.get(2).trails[0].sourcePosition.x).to.equal(30); f.dispose();
  });
  it('builds silhouette edge caches without filling transparent holes or changing sprite pixels', () => {
    const f = drawFixture(); f.renderer.actorEffects.ingest(sample(), correlation); f.actor.render(f.renderer);
    const outline = f.renderer.actorEffectPass.outlines.get(f.body).get('inner'), upload = outline.getContext().upload;
    const hole = Math.floor(f.body.height / 2) * f.body.width + Math.floor(f.body.width / 2);
    expect(upload[hole * 4 + 3]).to.equal(0); expect(upload[(hole - 1) * 4 + 3]).to.equal(255);
    const pixels = f.renderer.actorEffectPass.maskPixels; f.actor.render(f.renderer); expect(f.renderer.actorEffectPass.maskPixels).to.equal(pixels); f.dispose();
  });
});
