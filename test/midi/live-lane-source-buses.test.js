import { expect } from 'chai';
import { createAudioResourceLeases } from '../../js/app/midi-ui/AudioResourceLeases.js';
import { createLiveLaneSourceBuses, LIVE_LANE_TAP_LIMIT } from '../../js/app/midi-ui/LiveLaneSourceBuses.js';
import { createVoiceLaneMix } from '../../js/app/midi-ui/VoiceLaneMix.js';
import { OwnedSineKernel, BEGIN, WIDTH } from '../../js/app/midi-ui/worklet/OwnedSineProcessor.js';

const audioNode = () => ({ connections: new Set(), gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} },
  pan: { setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} },
  connect(target) { this.connections.add(target); }, disconnect(target) { if (target) this.connections.delete(target); else this.connections.clear(); } });
const fixture = () => {
  const context = { state: 'running', sampleRate: 48000, currentTime: 0, createGain: audioNode, createStereoPanner: audioNode }, resources = createAudioResourceLeases();
  const buses = createLiveLaneSourceBuses({ context, resources, owner: 'physical', generation: 7, isCurrent: () => true });
  return { context, resources, buses, pin: (id, tap = 'post-fader') => buses.pin({ sourceBusId: 'lane:' + id, tap, inputLayout: 'audioStereo' }) };
};

describe('live lane source routing (API ownership and production kernel)', () => {
  it('collects only the selected original native lane at independent pre/post points, without a destination connection', async () => {
    const f = fixture(), destination = audioNode(), preview = { _audioResources: f.resources, _laneSourcesFor: () => f.buses };
    f.buses.declare(['diggers', 'choir']);
    const first = createVoiceLaneMix({ preview, context: f.context, owner: 'physical', generation: 7, destination, start: 0, laneId: 'diggers', value: { gain: 0.25, pan: 0.5 } });
    const unrelated = createVoiceLaneMix({ preview, context: f.context, owner: 'physical', generation: 7, destination, start: 0, laneId: 'choir' });
    const pre = f.pin('diggers', 'pre-fader'), post = f.pin('diggers');
    expect([...first.input.connections].some(node => node.connections?.has(pre.node))).to.equal(true); expect([...unrelated.input.connections].some(node => node.connections?.has(pre.node))).to.equal(false);
    expect(pre.node).not.to.equal(post.node); expect(pre.node.connections.size).to.equal(0); expect(post.node.connections.size).to.equal(0);
    expect(post.faderScope).to.include('lane-gain-pan-mute-solo');
    first.dispose(); unrelated.dispose(); pre.release(); post.release(); await f.buses.dispose().completion;
    expect(f.resources.diagnostics().reservations).to.equal(0); await f.resources.dispose().completion;
  });
  it('shares a donor across staged graphs and invalidates each consumer before lane deletion or epoch retirement', async () => {
    const f = fixture(), events = [], producer = f.buses.registerRenderer({ attach: bus => events.push(['attach', bus.laneId]), detach: bus => events.push(['detach', bus.laneId]) });
    f.buses.declare(['donor']); const first = f.pin('donor'), second = f.pin('donor', 'pre-fader');
    first.onUnavailable(() => events.push(['missing', 'first'])); second.onUnavailable(() => events.push(['missing', 'second']));
    first.release(); expect(second.isActive()).to.equal(true); expect(events).to.deep.equal([['attach', 'donor']]);
    f.buses.declare([]); expect(second.isActive()).to.equal(false); expect(f.pin('donor')).to.equal(null);
    expect(events.findIndex(event => event[0] === 'missing')).to.be.lessThan(events.findIndex(event => event[0] === 'detach'));
    second.release(); producer(); await f.buses.dispose().completion; expect(f.resources.diagnostics().reservations).to.equal(0); await f.resources.dispose().completion;
  });
  it('admits eight distinct donor lanes and refuses another before allocating its native nodes', async () => {
    const f = fixture(), ids = Array.from({ length: LIVE_LANE_TAP_LIMIT + 1 }, (_, index) => 'lane-' + index); f.buses.declare(ids);
    const pins = ids.slice(0, -1).map(id => f.pin(id)), before = f.resources.diagnostics().reservations;
    expect(() => f.pin(ids.at(-1))).to.throw('Eight distinct'); expect(f.resources.diagnostics().reservations).to.equal(before);
    pins[0].release(); const replacement = f.pin(ids.at(-1)); expect(replacement.isActive()).to.equal(true);
    for (const pin of pins) pin.release(); replacement.release(); await f.buses.dispose().completion; await f.resources.dispose().completion;
  });
  for (const rate of [44100, 48000, 96000]) it('renders exact pre/post lane stems at ' + rate + ' Hz and rejects reused slot ancestry', () => {
    const kernel = new OwnedSineKernel(rate, 1), command = new Float64Array(WIDTH);
    command.set([1, 0, 1, BEGIN, 0, 9, 440, 0.5, 1, 0, 1, 0, 1, 100, 1.25, 0, rate, 1]); kernel.accept(command, 1, 1);
    const left = new Float32Array(128), right = new Float32Array(128), pair = () => [new Float32Array(128), new Float32Array(128)];
    const taps = { routes: new Int8Array([0]), tokens: new Uint32Array([9]), channels: [pair()], preChannels: [pair()] };
    kernel.render(left, right, 0, taps);
    for (let index = 1; index < left.length; index++) {
      expect(taps.channels[0][0][index]).to.equal(left[index]); expect(taps.channels[0][1][index]).to.equal(right[index]);
      expect(taps.preChannels[0][0][index] * 0.25).to.be.closeTo(left[index], 1e-7);
    }
    taps.tokens[0] = 8; kernel.render(left, right, 128, taps);
    expect(taps.channels[0][0].every(sample => sample === 0)).to.equal(true); expect(taps.preChannels[0][0].every(sample => sample === 0)).to.equal(true);
    expect(left.some(sample => sample !== 0)).to.equal(true);
  });
});

describe('local post-fader signal observation', () => {
  it('reads independent pre/post stereo windows at bounded cadence and releases only observer edges', async () => {
    const { createProtectionMeter } = await import('../../js/app/midi-ui/LaneSignalMeter.js');
    const { createAudioResourceLeases } = await import('../../js/app/midi-ui/AudioResourceLeases.js');
    const levels = [.8,-.8,.4,-.4], resources = createAudioResourceLeases(), taps = new Set();
    let next = 0, reads = 0;
    const source = { connect(node) { taps.add(node); }, disconnect(node) { if (!taps.delete(node)) throw new Error('Unowned edge'); } };
    const context = { state: 'running', sampleRate:48000, currentTime:0,
      createChannelSplitter: () => ({ connect() {},disconnect() {} }),
      createAnalyser() { const id = next++; return { getFloatTimeDomainData(data) { reads++; data.fill(levels[id]); }, disconnect() {} }; } };
    const meter = createProtectionMeter({ context,resources,owner:'test',generation:1,before:source,after:source,compressor:{ reduction:-4 } });
    expect(meter.read()).to.equal(null); context.currentTime = .05;
    const first = meter.read(); expect(first.before.rms).to.be.closeTo(.8,1e-6); expect(first.after.peak).to.be.closeTo(.4,1e-6);
    expect(first.compressorReductionDb).to.equal(-4); expect(first.acousticReceipt).to.equal(false);
    context.currentTime = .12; expect(meter.read()).to.equal(first); expect(reads).to.equal(4);
    context.currentTime = .2; levels[3] = NaN; expect(() => meter.read()).to.throw('finite');
    expect(meter.close().outcome).to.equal('complete'); meter.close();
    expect(taps.size).to.equal(0); expect(resources.diagnostics().reservations).to.equal(0);
    expect(meter.read()).to.equal(null); await resources.dispose().completion;
  });
  it('measures each stereo sample, releases peak hold on audio time and rejects stale or nonfinite data', async () => {
    const { measureLaneSignal } = await import('../../js/app/midi-ui/LaneSignalMeter.js');
    const unity = measureLaneSignal([1, -1], [-1, 1], 1);
    expect(unity).to.include({ peak: 1, rms: 1, heldPeak: 1, fullScale: true, acousticReceipt: false });
    const half = measureLaneSignal([0.5, 0.5], [0, 0], 1.3, unity);
    expect(half).to.include({ peak: 0.5, heldPeak: 1, fullScale: false });
    expect(half.rms).to.be.closeTo(Math.sqrt(1 / 8), 1e-12);
    expect(measureLaneSignal([0], [0], 1.5, half)).to.include({ peak: 0, rms: 0, heldPeak: 0 });
    expect(measureLaneSignal([0], [0], 0, half).heldPeak).to.equal(0);
    expect(measureLaneSignal([0], [Infinity], 2)).to.equal(null);
  });
  it('borrows one lane, waits for real samples and detaches on removal without dropping a shared donor', async () => {
    const { createLaneSignalMeter } = await import('../../js/app/midi-ui/LaneSignalMeter.js');
    const f = fixture(); f.buses.declare(['a', 'b']);
    const direct = f.pin('a'), leases = f.resources.diagnostics().reservations;
    f.context.createChannelSplitter = audioNode; let channel = 0;
    f.context.createAnalyser = () => { const level = channel++ % 2 ? -0.25 : 0.25;
      return { ...audioNode(), getFloatTimeDomainData(values) { values.fill(level); } }; };
    const open = () => createLaneSignalMeter({ ...f, owner: 'physical', generation: 7, laneId: 'a' });
    const first = open(); expect(first.read()).to.equal(null);
    await new Promise(resolve => setImmediate(resolve));
    f.context.currentTime = 0.1; expect(first.read()).to.include({ peak: 0.25, rms: 0.25 });
    first.close(); first.close(); expect(direct.isActive()).to.equal(true);
    expect(f.resources.diagnostics().reservations).to.equal(leases);
    const second = open(); f.buses.declare(['b']); expect(() => second.read()).to.throw('retired');
    expect(second.close().outcome).to.equal('complete'); direct.release();
    await f.buses.dispose().completion; expect(f.resources.diagnostics().reservations).to.equal(0);
  });
});
