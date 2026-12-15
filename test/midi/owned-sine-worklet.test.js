import { exercisePhysicalBackend } from '../helpers/physicalBackendConformance.js';
import { createCausalMusicEngine } from '../../js/app/procgen/workstation/CausalMusicEngine.js';
import { sampleMotionBatch, sampleTravelGraph } from '../helpers/sampleTraversal.js';
import { fixedSourceBank } from './fixed-source-bank-fixture.js';
import { expect } from 'chai';
import { inspectVoiceInterval, workloadVoiceCount } from '../../js/app/midi-ui/AudioVoiceAdmission.js';
import { createAudioIntervalAdmission } from '../../js/app/midi-ui/AudioIntervalAdmission.js';
import { OwnedSineKernel, OwnedSineProcessor, WIDTH, PROTOCOL, RECEIPT_WIDTH, BEGIN, UPDATE, END, CANCEL, LEASE,
  APPLIED, REJECTED, ENDED, CANCELLED, DISPLAY_PROTOCOL, DISPLAY_WIDTH, DISPLAY_VOICES } from '../../js/app/midi-ui/worklet/OwnedSineProcessor.js';
import { createWorkletInstrumentBackend } from '../../js/app/midi-ui/workletInstrumentBackend.js';
import { createAudioCommandQueue } from '../../js/app/midi-ui/AudioCommandQueue.js';
import { createAudioResourceLeases } from '../../js/app/midi-ui/AudioResourceLeases.js';
import { createResourceBudget } from '../../js/app/resources/ResourceBudget.js';
import { OwnedChoirKernel, OwnedChoirProcessor, CHOIR_WIDTH, CHOIR_VOICES } from '../../js/app/midi-ui/worklet/OwnedChoirProcessor.js';
import { OwnedPluckKernel, OwnedPluckProcessor, PLUCK_WIDTH, PLUCK_VOICES } from '../../js/app/midi-ui/worklet/OwnedPluckProcessor.js';
import { OwnedSpectrumKernel, OwnedSpectrumProcessor, SPECTRUM_WIDTH, SPECTRUM_VOICES } from '../../js/app/midi-ui/worklet/OwnedSpectrumProcessor.js';
import { OwnedGranularKernel, OwnedGranularProcessor, GRANULAR_WIDTH, GRANULAR_VOICES } from '../../js/app/midi-ui/worklet/OwnedGranularProcessor.js';
import { OWNED_STATE_CHUNK_BYTES } from '../../js/app/midi-ui/worklet/OwnedSineState.js';
import { getOwnedSourceProfile } from '../../js/app/midi-ui/OwnedSourceProfiles.js';

const expectReady = async work => { const result = await work; expect(result.status, result.reason).to.equal('ready'); return result; };
const settleHostRetirement = async backend => {
  for (let count = 0; count < 32; count++) { const value = backend.renderDiagnostics().retirement; if (!value || value.state === 'retired') return value; await new Promise(resolve => setImmediate(resolve)); }
  throw new Error('The worklet host did not acknowledge retirement.');
};
const row = (opcode, frame, sequence, slot = 0, token = 1, values = {}) => {
  const data = new Array(WIDTH).fill(0);
  Object.assign(data, { 0: 1, 1: frame, 2: sequence, 3: opcode, 4: slot, 5: token, 6: 440, 7: 0.5,
    8: 1, 9: 0, 10: 48, 11: 240, 12: 0.7, 13: 240, 16: 48000 * 8, 17: 1 }, values);
  return data;
};
const accept = (kernel, rows) => kernel.accept(Float64Array.from(rows.flat()), rows.length);
const render = (kernel, frames, start = 0) => {
  const left = new Float32Array(frames), right = new Float32Array(frames); kernel.render(left, right, start); return { left, right };
};
const receipts = kernel => Array.from({ length: kernel.receiptCount }, (_, index) =>
  Array.from(kernel.receipts.slice(index * RECEIPT_WIDTH, (index + 1) * RECEIPT_WIDTH)));

describe('Bounded audio command queue', () => {
  it('orders equal frames by sequence and keeps terminal capacity when controls fill the queue', () => {
    const queue = createAudioCommandQueue({ capacity: 4, terminalReserve: 1, maxHorizonFrames: 1000 });
    queue.enqueue({ opcode: UPDATE, frame: 20, sequence: 3 }, 0);
    queue.enqueue({ opcode: BEGIN, frame: 10, sequence: 2 }, 0);
    queue.enqueue({ opcode: UPDATE, frame: 10, sequence: 1 }, 0);
    expect(queue.enqueue({ opcode: UPDATE, frame: 30, sequence: 4 }, 0).reason).to.equal('audio-queue-full');
    expect(queue.enqueue({ opcode: END, frame: 30, sequence: 5 }, 0).status).to.equal('accepted');
    expect(queue.drainThrough(100).map(item => item.sequence)).to.deep.equal([1, 2, 3, 5]);
  });

  it('bounds the horizon and invalidates only the canceled ownership', () => {
    const queue = createAudioCommandQueue({ capacity: 4, terminalReserve: 1, maxHorizonFrames: 100 });
    expect(queue.enqueue({ opcode: BEGIN, frame: 101, sequence: 1 }, 0).status).to.equal('rejected');
    queue.enqueue({ opcode: BEGIN, frame: 10, sequence: 2, owner: 'A' }, 0);
    queue.enqueue({ opcode: BEGIN, frame: 20, sequence: 3, owner: 'B' }, 0);
    expect(queue.invalidate(command => command.owner === 'A')).to.equal(1);
    expect(queue.drainThrough(100).map(command => command.owner)).to.deep.equal(['B']);
  });
});

describe('Owned sine worklet kernel', () => {
  it('keeps pan ramps and lane balance sample-identical across cold and warm coefficient caches', () => {
    const warm = new OwnedSineKernel(48000), cold = new OwnedSineKernel(48000);
    for (const kernel of [warm, cold]) {
      accept(kernel, [row(BEGIN, 0, 1, 0, 1, { 9: -0.5 }), row(UPDATE, 48, 2, 0, 1, { 9: 0.75, 14: 32, 15: 4 })]);
      render(kernel, 1);
      kernel.mix[3] = 0.8; kernel.mix[4] = -0.8; kernel.mix[5] = 64;
    }
    const expected = render(warm, 128, 1);
    for (let i = 0; i < 128; i++) {
      cold.panCache.fill(2);
      const sample = render(cold, 1, i + 1);
      for (const side of ['left', 'right']) expect(sample[side][0]).to.equal(expected[side][i]);
    }
    expect(warm.panCache[0]).to.equal(0.75);
    expect(warm.panCache[3]).to.equal(-0.8);
  });

  it('cancels a scheduled attack when its end arrives before the onset in either packet order', () => {
    for (const split of [false, true]) for (const reversed of [false, true]) for (const endFrame of [511,512]) {
      const kernel = new OwnedSineKernel(48000), rows = [row(BEGIN,512,1),row(END,endFrame,2)];
      if (reversed) rows.reverse();
      if (split) { accept(kernel, [rows[0]]); render(kernel, 128); accept(kernel,[rows[1]]); }
      else accept(kernel, rows);
      const pcm = render(kernel, 1024, split ? 128 : 0);
      expect(pcm.left.every(value => value === 0) && pcm.right.every(value => value === 0)).to.equal(true);
      expect(receipts(kernel).filter(item => item[0] === CANCELLED).map(item => item[1]).sort()).to.deep.equal([1,2]);
      expect(kernel.queueLength).to.equal(0); expect(kernel.active[0]).to.equal(0);
    }
  });
  it('isolates opposite bends, sub-MIDI pressure and reversed releases in the actual stereo PCM', () => {
    const run = (slots, pressure = 0.501) => {
      const kernel = new OwnedSineKernel(48000);
      const commands = slots.flatMap(slot => [
        row(BEGIN, 0, slot + 1, slot, 1, { 6: 440, 8: 0.5, 9: slot ? 1 : -1 }),
        row(UPDATE, 256, slot + 3, slot, 1, { 6: 440 * 2 ** ((slot ? -1 : 1) / 12), 8: slot ? pressure : 0.5, 14: 32, 15: 3 }),
        row(END, slot ? 3072 : 5120, slot + 5, slot, 1, { 13: 128 })
      ]);
      accept(kernel, commands);
      const output = render(kernel, 5504);
      expect(receipts(kernel).filter(item => item[0] === ENDED).map(item => item[2])).to.deep.equal([...slots].reverse());
      return output;
    };
    const both = run([0, 1]), a = run([0]), b = run([1]), lower = run([0, 1], 0.5);
    expect(both.left).to.deep.equal(a.left); expect(both.right).to.deep.equal(b.right);
    expect(both.left).to.deep.equal(lower.left);
    const energy = (data, first, end) => data.subarray(first, end).reduce((sum, value) => sum + value * value, 0);
    const cycles = data => data.subarray(512, 3072).reduce((count, value, i, samples) =>
      count + (i && value > 0 && samples[i - 1] <= 0 ? 1 : 0), 0);
    expect(cycles(both.left)).to.be.greaterThan(cycles(both.right));
    expect(Math.sqrt(energy(both.right, 512, 3072) / energy(lower.right, 512, 3072))).to.be.closeTo(0.501 / 0.5, 1e-6);
    expect(energy(both.right, 3328, 5120)).to.equal(0);
    expect(energy(both.left, 3328, 5120)).to.be.greaterThan(0);
    expect(energy(both.left, 5376, 5504)).to.equal(0);
  });

  it('matches split and combined rendering with exact frame events and independent same-pitch voices', () => {
    const run = split => {
      const kernel = new OwnedSineKernel(48000);
      accept(kernel, [row(BEGIN, 3, 1), row(BEGIN, 3, 2, 1), row(UPDATE, 100, 3, 1, 1, { 6: 220, 8: 0.2501, 15: 3, 14: 32 }), row(END, 200, 4, 1, 1, { 13: 80 })]);
      if (!split) return render(kernel, 512).left;
      const output = new Float32Array(512); let cursor = 0;
      for (const size of [17, 64, 1, 127, 31, 128, 144]) { output.set(render(kernel, size, cursor).left, cursor); cursor += size; }
      return output;
    };
    expect(Array.from(run(false))).to.deep.equal(Array.from(run(true)));
    expect(run(false)[0]).to.equal(0); expect(run(false).slice(300).some(value => Math.abs(value) > 0)).to.equal(true);
  });

  it('makes shuffled future submission identical and preserves explicit equal-frame order', () => {
    const commands = [row(BEGIN, 0, 1), row(UPDATE, 200, 3, 0, 1, { 8: 0.2, 15: 2, 14: 16 }),
      row(UPDATE, 100, 2, 0, 1, { 8: 0.5001, 15: 2, 14: 16 }), row(UPDATE, 200, 4, 0, 1, { 8: 0.8, 15: 2, 14: 16 })];
    const a = new OwnedSineKernel(48000), b = new OwnedSineKernel(48000);
    accept(a, commands); accept(b, [...commands].reverse());
    expect(Array.from(render(a, 512).left)).to.deep.equal(Array.from(render(b, 512).left));
    expect(a.voice[8]).to.equal(0.8);
  });

  it('uses separate smoothing durations for simultaneously interrupted parameters', () => {
    const kernel = new OwnedSineKernel(48000);
    accept(kernel, [row(BEGIN, 0, 1), row(UPDATE, 10, 2, 0, 1, { 6: 880, 8: 0.2, 15: 3, 14: 100 }),
      row(UPDATE, 60, 3, 0, 1, { 8: 0.8, 15: 2, 14: 100 })]);
    render(kernel, 110); expect(kernel.voice[5]).to.equal(880);
    expect(kernel.voice[8]).to.be.lessThan(0.8);
    render(kernel, 50, 110); expect(kernel.voice[8]).to.equal(0.8);
  });

  it('purges only the matching generation and preserves another execution at the same pitch', () => {
    const kernel = new OwnedSineKernel(48000);
    accept(kernel, [row(BEGIN, 0, 1), row(BEGIN, 0, 2, 1, 1, { 0: 2 }), row(BEGIN, 1000, 3, 2), row(CANCEL, 100, 4)]);
    render(kernel, 1024); expect(Array.from(kernel.active.slice(0, 3))).to.deep.equal([0, 1, 0]);
    expect(kernel.queueLength).to.equal(0);
  });

  it('preserves emergency capacity and panics within one actual render block', () => {
    const kernel = new OwnedSineKernel(96000); accept(kernel, [row(BEGIN, 0, 1)]); render(kernel, 48);
    const commands = Array.from({ length: 450 }, (_, i) => row(UPDATE, 1000 + i, i + 2, 0, 1, { 15: 2 }));
    accept(kernel, commands); expect(kernel.counters[1]).to.equal(2);
    accept(kernel, [row(END, 100, 452)]); expect(kernel.queueLength).to.equal(449);
    kernel.panicPending = true; render(kernel, 32, 48);
    expect(kernel.active[0]).to.equal(0); expect(kernel.queueLength).to.equal(0);
    expect(receipts(kernel).some(receipt => receipt[0] === APPLIED && receipt[5] === 2)).to.equal(true);
  });

  it('rejects stale slots, late attacks, duplicate packets and out-of-Nyquist updates', () => {
    const kernel = new OwnedSineKernel(48000); render(kernel, 128);
    accept(kernel, [row(BEGIN, 0, 1)]); render(kernel, 128, 128);
    expect(kernel.active[0]).to.equal(0); expect(kernel.counters[2]).to.equal(1);
    accept(kernel, [row(BEGIN, 256, 2), row(UPDATE, 300, 3, 0, 2, { 15: 2 }), row(UPDATE, 301, 4, 0, 1, { 6: 48000, 15: 1 })]);
    kernel.accept(new Float64Array(0), 0, 1); render(kernel, 128, 256);
    expect(kernel.voice[5]).to.equal(440); expect(kernel.counters[0]).to.be.greaterThan(0);
    expect(receipts(kernel).filter(receipt => receipt[0] === REJECTED)).to.have.length.at.least(3);
  });

  it('keeps a static owned gate for 60 seconds and ends at its lease when liveness disappears', () => {
    const kernel = new OwnedSineKernel(8000);
    accept(kernel, [row(BEGIN, 0, 1, 0, 1, { 6: 220, 16: 8000 * 61, 13: 80 })]);
    for (let frame = 0; frame < 8000 * 60; frame += 128) render(kernel, 128, frame);
    expect(kernel.active[0]).to.equal(1);
    render(kernel, 8000, 8000 * 60); expect(kernel.active[0]).to.equal(0);
    expect(receipts(kernel).some(receipt => receipt[0] === ENDED && receipt[5] === 7)).to.equal(true);
  });

  for (const offset of [-1, 0, 1]) it('makes lease cutoff authoritative at render time, offset ' + offset, () => {
    const kernel = new OwnedSineKernel(48000), cutoff = 4320;
    accept(kernel, [row(BEGIN, 0, 1, 0, 1, { 10: 0, 11: 0, 12: 1, 13: 480, 16: 4800 }),
      row(LEASE, cutoff + offset, 2, 0, 1, { 16: 9600 })]);
    const pcm = render(kernel, 5000);
    const outcome = receipts(kernel).find(value => value[1] === 2 && [APPLIED, REJECTED].includes(value[0]));
    expect(outcome[0]).to.equal(offset < 0 ? APPLIED : REJECTED);
    expect(outcome[5]).to.equal(offset < 0 ? 0 : 11);
    expect(kernel.active[0]).to.equal(offset < 0 ? 1 : 0);
    expect(pcm.left.slice(4800).some(value => value !== 0)).to.equal(offset < 0);
  });

  it('rejects stale leases and an on-time command delivered after release started without rescuing its PCM', () => {
    const kernel = new OwnedSineKernel(48000);
    accept(kernel, [row(BEGIN, 0, 1, 0, 1, { 13: 480, 16: 4800 }), row(LEASE, 100, 2, 0, 1, { 16: 4800 })]);
    render(kernel, 4560); accept(kernel, [row(LEASE, 4000, 3, 0, 1, { 16: 9600 })]);
    const pcm = render(kernel, 600, 4560);
    expect(receipts(kernel).some(value => value[1] === 2 && value[0] === REJECTED && value[5] === 12)).to.equal(true);
    expect(receipts(kernel).some(value => value[1] === 3 && value[0] === REJECTED && value[5] === 11)).to.equal(true);
    expect(pcm.left.slice(240).every(value => value === 0)).to.equal(true);
  });

  it('silences a nonfinite voice while another voice and the render loop continue', () => {
    const kernel = new OwnedSineKernel(48000); accept(kernel, [row(BEGIN, 0, 1), row(BEGIN, 0, 2, 1)]);
    render(kernel, 128); kernel.voice[3] = NaN;
    const audio = render(kernel, 128, 128);
    expect(kernel.nonfinite).to.equal(1); expect(kernel.active[0]).to.equal(0); expect(kernel.active[1]).to.equal(1);
    expect(audio.left.every(Number.isFinite)).to.equal(true); expect(audio.left.some(value => Math.abs(value) > 0)).to.equal(true);
  });
});

const setupHost = (engineId = 'worklet-sine') => {
  const source = { 'worklet-sine': [OwnedSineKernel, WIDTH, 64, OwnedSineProcessor],
    'worklet-choir': [OwnedChoirKernel, CHOIR_WIDTH, CHOIR_VOICES, OwnedChoirProcessor],
    'worklet-pluck': [OwnedPluckKernel, PLUCK_WIDTH, PLUCK_VOICES, OwnedPluckProcessor],
    'worklet-spectrum': [OwnedSpectrumKernel, SPECTRUM_WIDTH, SPECTRUM_VOICES, OwnedSpectrumProcessor] }[engineId];
  const granular = engineId === 'worklet-granular', actualSource = granular ? [OwnedGranularKernel, GRANULAR_WIDTH, GRANULAR_VOICES, OwnedGranularProcessor] : source;
  const nodes = [], contextListeners = new Set(); let contextState = 'running';
  const context = { createGain: () => ({ gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} }, connect() {}, disconnect() {} }), get state() { return contextState; }, set state(value) { contextState = value; for (const listener of contextListeners) listener(); },
    addEventListener: (type, listener) => { if (type === 'statechange') contextListeners.add(listener); }, removeEventListener: (type, listener) => { if (type === 'statechange') contextListeners.delete(listener); },
    sampleRate: 48000, currentTime: 0, audioWorklet: { async addModule() {} } };
  const preview = { _context: context, _audioResources: createAudioResourceLeases(), _generation: 0, _sessions: new Map([['owner', { generation: 0 }]]), _voices: new Set(), _semanticVoiceOwners: new Map(),
    _maxVoices: 64, _maxScheduledVoices: 96, _maxNoteSeconds: 8, _voiceSequence: 0, _nowMs: () => context.currentTime * 1000,
    _ownerReady: () => true, _workloadClass: () => 'live', getAudioContext: () => context, _channel: () => ({ gain: {} }), _captureMetadata: fields => fields,
    _intervalAdmission: createAudioIntervalAdmission({ maxIntervals: 97 }), _maxLiveScheduledVoices: 96, _workloadVoiceCount: workloadVoiceCount, _inspectVoiceInterval: inspectVoiceInterval, _inspectVoiceExtensions: () => ({ accepted: true }),
    _renderVoiceCount(voices = this._voices) { return [...voices].reduce((sum, voice) => sum + (voice.renderCost || 1), 0); },
    _destroyVoice(voice, reason) { if (this._voices.delete(voice)) { voice.onDestroy?.(reason); voice.resourceLease?.release(); } } };
  if (granular) preview._audioResources = createAudioResourceLeases();
  const createWorkletNode = (_context, _name, options) => {
    const kernel = granular ? new OwnedGranularKernel(48000, structuredClone(options.processorOptions.pcm), undefined, structuredClone(options.processorOptions.sourceBank)) : new actualSource[0](48000, undefined, options.processorOptions.sourceBank ? structuredClone(options.processorOptions.sourceBank) : undefined), node = { kernel, disconnected: false, connect() {}, disconnect() { this.disconnected = true; },
      port: { onmessage: null, close() {}, postMessage(data) {
        if (data.type === 'commands') kernel.accept(data.data, data.count, data.packetSequence);
        else if (data.type === 'panic') kernel.panicPending = true;
        node.flush();
      } }, flush() {
        for (let index = 0; index < kernel.receiptCount; index += 64) this.port.onmessage?.({ data: { type: 'receipts', protocol: PROTOCOL,
          count: Math.min(64, kernel.receiptCount - index), data: kernel.receipts.slice(index * RECEIPT_WIDTH, (index + 64) * RECEIPT_WIDTH) } });
        kernel.receiptCount = 0;
      }, render(frames, start = 0) { const result = render(kernel, frames, start); this.flush(); return result; } };
    nodes.push(node); queueMicrotask(() => node.port.onmessage?.({ data: { type: 'ready', protocol: PROTOCOL, engineId, engineVersion: 1,
      ...actualSource[3].prototype.runtimeIdentity.call({ kernel }), stateTransferProtocol: 1, stateRestoreProtocol: 1, stateChunkBytes: OWNED_STATE_CHUNK_BYTES, maxStateBytes: 16 * 1048576, maxVoices: kernel.maxVoices, ...(kernel.source?.bank ? { sourceBankHash: kernel.source.bank.hash } : {}), ...(granular ? { pcmBankHash: kernel.source.descriptor.bankHash } : {}),
      displayProtocol: DISPLAY_PROTOCOL, displayWidth: DISPLAY_WIDTH, displayVoices: DISPLAY_VOICES,
      sampleRate: 48000, width: actualSource[1], capacity: 512 } })); return node;
  };
  const backend = createWorkletInstrumentBackend(preview, 'owner', { createWorkletNode, engineId, prepareSourceBank: async id => ({ payload: fixedSourceBank(id), release() {} }) });
  const patch = { status: 'ready', patch: { id: 'worklet-test', revision: 1, engineId, engineVersion: 1,
    parameters: {}, sampleRefs: [], voicePolicy: { maxVoices: actualSource[2] }, mix: { gain01: 0.5, pan01: 0 } }, receipt: { patchId: 'worklet-test', revision: 1 } };
  const intent = voiceId => ({ version: 1, kind: 'begin', voiceId, generation: 1, velocity01: 0.8,
    pitch: { cents: 6000.001, referenceHz: 440 }, expression: {}, sourceEventIds: ['physical:1'] });
  return { preview, context, nodes, backend, patch, intent };
};

describe('Owned worklet host lifecycle', () => {
  it('renders installed support and travel voices through the dispatcher and owned kernel', async () => {
    const { backend, nodes, patch, context } = setupHost(); let source;
    try {
      await expectReady(backend.prepare(patch));
      source = await exercisePhysicalBackend(backend, 128);
      await Promise.resolve();
      const wave = nodes[0].render(12000);
      expect(wave.left.every(Number.isFinite)).to.equal(true);
      expect(wave.left.some(sample => Math.abs(sample) > 1e-6)).to.equal(true);
      const report = backend.renderDiagnostics({ includeTraces: true });
      expect(report.counters.rejected).to.equal(0); expect(report.activeVoices).to.equal(0);
      const ends = report.traces.filter(row => row.stage === 'render-kernel-ended');
      expect(ends).to.have.length(2); expect(report.counters).to.include({ begun: 2, ended: 2 });
      expect(ends.map(row => row.voiceId).sort()).to.deep.equal(source.intents.filter(row => row.kind === 'begin').map(row => row.voiceId).sort());
      expect(ends.every(row => row.status === 'accepted' && Number.isSafeInteger(row.appliedFrame))).to.equal(true);
    } finally { context.state = 'closed'; source?.dispose(); await backend.dispose().completion; }
  });
  it('keeps completed release and panic reasons distinct from invalid-command refusals', async () => {
    for (const mode of ['release', 'panic', 'invalid']) {
      const { backend, nodes, patch, intent, preview, context } = setupHost();
      try {
        await expectReady(backend.prepare(patch)); backend.renewExecutionLease(1, 'live', 48000);
        if (mode === 'invalid') {
          const send = nodes[0].port.postMessage;
          nodes[0].port.postMessage = data => { if (data.type === 'commands') for (let index = 0; index < data.count; index++) if (data.data[index * WIDTH + 3] === BEGIN) data.data[index * WIDTH + 6] = NaN; send(data); };
        }
        expect(backend.begin(intent('terminal'), 100).status).to.equal('accepted');
        if (mode === 'release') expect(backend.end('terminal', { seconds: 0.001 }, 300).status).to.equal('accepted');
        await Promise.resolve(); nodes[0].render(256);
        if (mode === 'panic') { context.currentTime = 256 / 48000; backend.onOwnerStop(); }
        nodes[0].render(512, 256);
        const diagnostics = backend.renderDiagnostics({ includeTraces: true });
        if (mode === 'invalid') {
          expect(diagnostics.traces.some(trace => trace.stage === 'render-kernel-outcome' && trace.status === 'rejected' && trace.reason === 'invalid-command')).to.equal(true);
          expect(diagnostics.counters.rejected).to.equal(1);
          expect(diagnostics.traces.some(trace => trace.stage === 'render-kernel-ended')).to.equal(false);
        } else {
          const ended = diagnostics.traces.filter(trace => trace.stage === 'render-kernel-ended');
          expect(ended).to.have.length(1);
          expect(ended[0]).to.include({ status: 'accepted', reason: mode === 'release' ? 'release-complete' : 'panic' });
          const retired = diagnostics.traces.filter(trace => trace.stage === 'host-voice-retired');
          expect(retired).to.have.length(1); expect(retired[0].appliedFrame).to.equal(null);
          expect(diagnostics.counters.rejected).to.equal(0);
        }
        expect(diagnostics.counters.faults).to.equal(0); expect(preview._voices.size).to.equal(0);
      } finally {
        context.state = 'closed'; await backend.dispose().completion;
        expect(preview._audioResources.diagnostics().reservations).to.equal(0);
      }
    }
  });

  it('owns circular phase through canonical travel updates and defers release through the completed observation', async () => {
    const { backend, nodes, patch, preview } = setupHost('worklet-spectrum'); patch.patch.parameters = { sourceMode: 2, attackSeconds: 0.005, decaySeconds: 0, sustain01: 1, releaseSeconds: 0.01 };
    const engine = createCausalMusicEngine({ getGraph: () => sampleTravelGraph() });
    const outbound = engine.processBatch(sampleMotionBatch(1, 0, 1))[0], rest = engine.processBatch(sampleMotionBatch(2, 1, 1))[0], returned = engine.processBatch(sampleMotionBatch(3, 1, 0))[0];
    await expectReady(backend.prepare(patch)); backend.renewExecutionLease(1, 'live', 24000);
    const begin = backend.begin(outbound, 0); expect(begin.status).to.equal('accepted'); expect(begin.circularTravel.endPhaseCycles).to.equal(1 / 512);
    expect(backend.updateCanonicalTravel(outbound.voiceId, rest, 2880).status).to.equal('accepted'); expect(backend.updateCanonicalTravel(outbound.voiceId, returned, 5760).status).to.equal('accepted');
    expect(backend.end(outbound.voiceId, { seconds: 0.01 }, 6000).effectiveTargetFrame).to.equal(8640);
    await Promise.resolve(); const output = nodes[0].render(9500); expect(output.left.every(Number.isFinite)).to.equal(true); expect(output.left.some(value => value !== 0)).to.equal(true);
    expect(nodes[0].kernel.source.circular[0].state[0]).to.equal(0); expect(preview._voices.size).to.equal(0);
    expect(backend.renderDiagnostics().counters.rejected).to.equal(0); engine.dispose(); await backend.dispose().completion;
  });

  it('reconciles delayed per-voice renewal with requested, queued and effective bounds kept separate', async () => {
    const { backend, nodes, patch, intent, context, preview } = setupHost();
    patch.patch.parameters = { attackSeconds: 0, decaySeconds: 0, sustain01: 1, releaseSeconds: 0.01 };
    await backend.prepare(patch); backend.renewExecutionLease(1, 'live', 4800); backend.begin(intent('early'), 0);
    await Promise.resolve(); nodes[0].render(4000);
    context.currentTime = 4000 / 48000;
    const pending = [], send = nodes[0].port.postMessage;
    nodes[0].port.postMessage = data => pending.push(data);
    const receipt = backend.renewExecutionLease(1, 'live', 9600); await Promise.resolve();
    expect(receipt).to.include({ status: 'accepted', stage: 'queued', applied: false, renewalSemantics: 'per-voice' });
    expect(backend.renderDiagnostics().executionLeases[0]).to.include({ requestedLeaseEndFrame: 9600, effectiveLeaseEndFrame: 4800, pending: 1 });
    nodes[0].render(560, 4000); context.currentTime = 4560 / 48000;
    nodes[0].port.postMessage = send; for (const packet of pending) send(packet);
    nodes[0].render(1, 4560);
    expect(backend.renderDiagnostics().executionLeases[0]).to.include({ effectiveLeaseEndFrame: 4800, pending: 0, failure: 'execution-lease-too-late' });
    expect([...preview._voices][0].end).to.equal(0.1);
    expect(backend.renderDiagnostics({ includeTraces: true }).traces.some(trace => trace.status === 'rejected' && trace.operation === 'execution-lease' && trace.effectiveLeaseEndFrame === 4800)).to.equal(true);
    nodes[0].render(300, 4561); expect(preview._voices.size).to.equal(0); backend.dispose();
  });

  it('prepares every non-PCM source with the real resource owner and retains runtime storage through disposal', async () => {
    for (const engineId of ['worklet-sine', 'worklet-pluck', 'worklet-choir', 'worklet-spectrum']) {
      const { backend, nodes, patch, preview, context, intent } = setupHost(engineId), resources = createAudioResourceLeases(); preview._audioResources = resources;
      await expectReady(backend.prepare(patch)); expect(nodes).to.have.length(1);
      const profile = getOwnedSourceProfile(engineId); expect(resources.diagnostics().exactBytes).to.be.at.least(profile.sourceBytes({ sampleRate: 48000, pcm: null }));
      backend.renewExecutionLease(1, 'live', 48000);
      const accepted = backend.begin(intent('seed-receipt'), 128); expect(accepted.status).to.equal('accepted');
      if (engineId === 'worklet-sine') expect(accepted.sourceSeed).to.equal(undefined);
      else { expect(accepted.sourceSeed.contract.source.engineId).to.equal(engineId); expect(accepted.sourceSeed.contract.source.buildId).to.equal(profile.runtime.buildId); }
      const receipt = backend.dispose(); await receipt.completion; expect(receipt.outcome).to.equal('complete');
      // Module code is a separate context-lifetime estimate.
      context.state = 'closed'; resources.confirmClosedContext(); expect(resources.diagnostics().reservations).to.equal(0); await resources.dispose().completion;
    }
  });
  it('prepares a verified PCM clone for the real granular kernel and retains it through parent release', async () => {
    const { backend, nodes, patch, preview, intent, context } = setupHost('worklet-granular'), samples = Float32Array.from({ length: 4800 }, (_, frame) => Math.sin(frame * 0.03) * 0.5),
      ref = { contentHash: 'a'.repeat(64), bytes: 19244, kind: 'sample', frames: samples.length, sourceSampleRate: 48000 },
      variant = { contentHash: ref.contentHash, frames: samples.length, channels: 1, targetSampleRate: 48000, decoderVersion: 'explicit-test-decoded-pcm-v1' },
      buffer = { length: samples.length, numberOfChannels: 1, sampleRate: 48000, getChannelData: () => samples };
    const pin = () => { let active = true; return { ref, variant, buffer, isActive: () => active, retain: pin, release: () => { if (!active) return false; active = false; return true; } }; };
    patch.patch.sampleRefs = [{ id: 'source', sha256: ref.contentHash, bytes: ref.bytes, required: true }]; patch.patch.parameters.motionRequired = 0;
    const prepared = await backend.prepare(patch, [pin()]); expect(prepared.status).to.equal('ready'); expect(prepared.sourceBank.bankHash).to.match(/^[a-f0-9]{64}$/);
    expect(preview._audioResources.diagnostics().consumerOwnedReservations).to.equal(3);
    const execution = backend.registerExecution({ executionEpoch: 'granular-source', generation: 1 }).execution;
    expect(backend.begin(intent('cloud'), 128, execution)).to.include({ status: 'accepted', stage: 'queued' }); await Promise.resolve(); const rendered = nodes[0].render(4096);
    expect(rendered.left.some(value => Math.abs(value) > 1e-5)).to.equal(true); expect(nodes[0].kernel.source.inspect().clouds[0].admittedGrains).to.be.greaterThan(0);
    backend.cancelGeneration(1, execution); await Promise.resolve(); nodes[0].render(2048, 4096); expect(nodes[0].kernel.source.inspect().activeGrains).to.equal(0);
    await backend.dispose().completion; expect(preview._audioResources.diagnostics().reservations).to.equal(1); context.state = 'closed'; expect(preview._audioResources.diagnostics().reservations).to.equal(0);
  });
  it('rejects unsupported table layouts before constructing a kernel or allocating a voice', async () => {
    const { backend, nodes, patch, preview } = setupHost('worklet-spectrum'); patch.patch.parameters.partialCount = 4;
    expect((await backend.prepare(patch)).status).to.equal('rejected'); expect(nodes).to.have.length(0); expect(preview._voices.size).to.equal(0); await backend.dispose().completion;
  });
  it('carries completed physical controls through the real host queue into each owned source without a new attack', async () => {
    for (const [engineId, target, stateIndex, expected] of [['worklet-choir', 'breath01', 9, 0.9], ['worklet-pluck', 'damping01', 3, 0.9 * (1 - 0.95 * 0.9)], ['worklet-spectrum', 'scan01', 8, 0.9]]) {
      const { backend, nodes, patch, intent, context } = setupHost(engineId), observed = [];
      patch.patch.causalBindings = [{ id: 'movement', sourceKind: 'MotionCommitted', payloadField: 'displacementPixels', unit: 'world-pixel', target,
        inputMin: 0, inputMax: 8, outputMin: 0.1, outputMax: 0.9, outputUnit: 'normalized', curve: 'linear', composition: 'replace', mode: 'continuous', smoothingMs: 8 }];
      await expectReady(backend.prepare(patch)); const execution = backend.registerExecution({ executionEpoch: 'physical-source', generation: 1 }).execution;
      const stop = backend.observeCommandOutcomes(outcome => observed.push(outcome), { execution });
      expect(backend.begin(intent('held'), 128, execution).status).to.equal('accepted');
      const cause = { sourceKind: 'MotionCommitted', eventId: 'motion:one', evidence: 'completed-world-fact', values: { displacementPixels: { value: 8, unit: 'world-pixel' } } };
      expect(backend.updatePhysical('held', cause, 256, execution)).to.include({ status: 'accepted', stage: 'queued' });
      expect(backend.updatePhysical('held', cause, 255, execution).reason).to.equal('out-of-order-physical-control');
      await Promise.resolve(); nodes[0].render(1024); context.currentTime = 1024 / 48000;
      expect(nodes[0].kernel.source.state[stateIndex]).to.be.closeTo(expected, 1e-9); expect(nodes[0].kernel.voice[2]).to.equal(1);
      expect(observed.filter(outcome => outcome.stage === 'render-kernel-applied')).to.have.length(2);
      expect(backend.updatePhysical('held', { ...cause, eventId: 'motion:missing', values: {} }, 1152, execution)).to.include({ outputRequested: false, reason: 'no-qualified-control-measurement' });
      stop(); backend.cancelGeneration(1, execution); await Promise.resolve(); nodes[0].render(1024, 1024); await backend.dispose().completion;
    }
  });
  it('retires more than 1024 executions without consuming lifetime identity capacity', async () => {
    const { backend, nodes, patch, intent } = setupHost(); await backend.prepare(patch);
    let oldest;
    for (let index = 0; index < 1100; index++) {
      const { execution } = backend.registerExecution({ executionEpoch: 'reusable-label', generation: 1 });
      oldest ??= execution;
      expect(backend.begin(intent('same'), 48000, execution).status).to.equal('accepted');
      backend.cancelGeneration(1, execution); await Promise.resolve(); nodes[0].render(1);
      expect(backend.renderDiagnostics().executions).to.include({ active: 0, retiring: 0 });
    }
    expect(backend.begin(intent('stale'), 48000, oldest).reason).to.equal('execution-retired');
    expect(backend.update('same', {}, 48000, oldest).reason).to.equal('execution-retired');
    expect(backend.end('same', {}, 48000, oldest).reason).to.equal('execution-retired');
    expect(backend.renderDiagnostics().executions).to.include({ retired: 1100, peak: 1 });
    backend.dispose();
  });

  it('holds retiring identities through kernel cancellation and release-tail acknowledgment', async () => {
    const { backend, nodes, patch, intent, context } = setupHost(); await backend.prepare(patch);
    const handles = Array.from({ length: 64 }, (_, index) => backend.registerExecution({ executionEpoch: `run-${index}`, generation: 1 }).execution);
    expect(backend.registerExecution({ executionEpoch: 'overflow', generation: 1 }).reason).to.equal('execution-identity-capacity');
    backend.begin(intent('tail'), 100, handles[0]); await Promise.resolve(); nodes[0].render(128);
    context.currentTime = 128 / 48000; backend.retireExecution(handles[0]); await Promise.resolve();
    expect(backend.renderDiagnostics().executions.retiring).to.equal(1);
    nodes[0].render(128, 128);
    expect(backend.renderDiagnostics().executions.retiring).to.equal(1);
    nodes[0].render(256, 256); context.currentTime = 512 / 48000;
    expect(backend.registerExecution({ executionEpoch: 'replacement', generation: 1 }).status).to.equal('accepted');
    expect(backend.begin(intent('tail'), 1000, handles[0]).reason).to.equal('execution-retired');
    backend.dispose();
  });

  it('does not spend numeric epoch slots on unrelated rejected voice admissions', async () => {
    const { backend, patch, intent, preview } = setupHost(); await backend.prepare(patch);
    const blockers = Array.from({ length: 32 }, () => ({ start: 0, releaseAt: 8, end: 8, renderCost: 2 }));
    for (const voice of blockers) preview._voices.add(voice);
    for (let index = 0; index < 100; index++) expect(backend.begin(intent('budget'), 480, `rejected-${index}`).reason).to.equal('reserved-interval-capacity');
    for (const voice of blockers) preview._voices.delete(voice);
    expect(backend.begin(intent('admitted'), 480, 'fresh').status).to.equal('accepted'); backend.dispose();
  });

  it('fences a faulted incarnation while allowing its replacement to register the same label', async () => {
    const { backend, nodes, patch, intent } = setupHost(); await backend.prepare(patch);
    const old = backend.registerExecution({ executionEpoch: 'live', generation: 1 }).execution;
    backend.begin(intent('same'), 100, old); nodes[0].onprocessorerror(); await settleHostRetirement(backend); await expectReady(backend.prepare(patch));
    const next = backend.registerExecution({ executionEpoch: 'live', generation: 1 }).execution;
    expect(backend.begin(intent('same'), 100, old).reason).to.equal('execution-retired');
    expect(backend.begin(intent('same'), 100, next).status).to.equal('accepted');
    backend.cancelGeneration(1, old); expect(backend.renderDiagnostics().activeVoices).to.equal(1); backend.dispose();
  });

  it('counts release layers reserved by another local backend before admitting a worklet source', async () => {
    const { backend, patch, intent, preview } = setupHost(); await backend.prepare(patch);
    for (let n = 0; n < 32; n++) preview._voices.add({ start: 0, releaseAt: 8, end: 8, renderCost: 2 });
    expect(backend.begin(intent('over-budget'), 480).reason).to.equal('reserved-interval-capacity');
    expect(backend.renderDiagnostics().activeVoices).to.equal(0); backend.dispose();
  });

  it('requires a verified runtime handshake and joins applied receipts to independent executions', async () => {
    const { backend, nodes, patch, intent, preview } = setupHost();
    expect(backend.begin(intent('same'), 100).reason).to.equal('audio-not-ready');
    await expectReady(backend.prepare(patch));
    expect(backend.begin(intent('same'), 100, 'live').stage).to.equal('queued');
    expect(backend.begin(intent('same'), 100, 'cue').status).to.equal('accepted');
    await Promise.resolve();
    nodes[0].render(256);
    const applied = backend.renderDiagnostics({ includeTraces: true }).traces.filter(trace => trace.stage === 'render-kernel-applied');
    expect(applied.map(trace => trace.executionEpoch)).to.deep.equal(['live', 'cue']);
    expect(applied.every(trace => trace.appliedFrame === 100 && trace.operation === 'begin')).to.equal(true);
    backend.dispose(); expect(preview._voices.size).to.equal(0);
  });

  it('cancels unsent future voices and refuses delayed commands from that immutable generation', async () => {
    const { backend, patch, intent, preview } = setupHost(); await backend.prepare(patch);
    expect(backend.begin(intent('future'), 48000).status).to.equal('accepted');
    const cancellation = backend.cancelGenerationWithReceipt(1, 'live');
    expect(cancellation.removedBeforeSubmission).to.equal(1); expect(preview._voices.size).to.equal(0);
    expect(backend.begin(intent('future'), 48000).reason).to.equal('generation-cancelled');
    backend.dispose();
  });

  it('retains a failed render boundary without claiming voice application', async () => {
    const { backend, nodes, patch, intent } = setupHost(); await backend.prepare(patch);
    backend.begin(intent('broken'), 100);
    nodes[0].port.onmessage({ data: { type: 'render-error', protocol: 1, frame: 256, expectedFrame: 128, reason: 'source-frame-discontinuity' } });
    const report = backend.renderDiagnostics({ includeTraces: true });
    expect(report.counters).to.include({ begun: 0, faults: 1 });
    expect(report.traces.find(row => row.stage === 'render-kernel-error')).to.include({ frame: 256, expectedFrame: 128, appliedFrame: null });
    await settleHostRetirement(backend); await backend.dispose().completion;
  });
  it('contains processor failure, retains patch inspection and recovers with a new kernel', async () => {
    const { backend, nodes, patch, intent, preview } = setupHost(); await backend.prepare(patch); backend.begin(intent('a'), 100);
    nodes[0].onprocessorerror(); expect(preview._voices.size).to.equal(0); expect(nodes[0].disconnected).to.equal(true);
    expect(backend.renderDiagnostics().readiness).to.equal('processor-error');
    expect((await backend.prepare(patch)).reason).to.equal('audio-retirement-pending');
    await settleHostRetirement(backend); await expectReady(backend.prepare(patch)); expect(nodes).to.have.length(2);
    expect(backend.begin(intent('b'), 100).status).to.equal('accepted'); backend.dispose();
  });
  it('contains native teardown failure, closes independent leaves and retains uncertain runtime storage', async () => {
    const { backend, nodes, patch, intent, preview, context } = setupHost();
    const budget = createResourceBudget({ limitBytes: 2 * 1024 * 1024 }); preview._audioResources = createAudioResourceLeases({ resourceBudget: budget });
    await backend.prepare(patch); backend.begin(intent('a'), 100); backend.begin(intent('b'), 100);
    let disconnects = 0, portCloses = 0;
    nodes[0].disconnect = () => { disconnects++; throw new Error('disconnect failed'); };
    nodes[0].port.close = () => { portCloses++; };
    nodes[0].onprocessorerror();
    expect(preview._voices.size).to.equal(0); expect(portCloses).to.equal(1); expect(disconnects).to.equal(1);
    await settleHostRetirement(backend); expect(backend.renderDiagnostics().retirement.outcome).to.equal('partial');
    expect((await backend.prepare(patch)).reason).to.equal('audio-retirement-unknown');
    expect(preview._audioResources.retireOwner('owner').outcome).to.equal('partial');
    expect(budget.diagnostics().accountedBytes).to.be.greaterThan(0);
    await backend.dispose().completion; expect(portCloses).to.equal(1); expect(disconnects).to.equal(1);
    context.state = 'closed'; preview._audioResources.confirmClosedContext(); expect(budget.diagnostics().accountedBytes).to.equal(0);
  });

  it('holds one global command credit through withheld receipts and deduplicates repeated cancellation', async () => {
    const { backend, nodes, patch, intent } = setupHost(); await backend.prepare(patch);
    const sent = []; nodes[0].port.postMessage = value => sent.push(value);
    expect(backend.begin(intent('bounded'), 100).status).to.equal('accepted'); await Promise.resolve();
    for (let index = 0; index < 600; index++) {
      backend.update('bounded', { pressure01: index % 2 ? 0.2 : 0.8 }, 101 + index); await Promise.resolve();
      expect(backend.renderDiagnostics().outstandingCommands).to.be.at.most(backend.renderDiagnostics().outstandingCapacity);
    }
    const before = backend.renderDiagnostics(); expect(before.counters.rejected).to.be.greaterThan(0);
    const first = backend.cancelGenerationWithReceipt(1, 'live'); await Promise.resolve(); const count = sent.length;
    for (let index = 0; index < 10000; index++) expect(backend.cancelGenerationWithReceipt(1, 'live').stage).to.equal(first.stage);
    await Promise.resolve(); expect(sent).to.have.length(count); expect(backend.renderDiagnostics().cancellationReceipts).to.equal(1);
    backend.onOwnerStop(); const stopped = sent.length; backend.onOwnerStop(); expect(sent).to.have.length(stopped); backend.dispose();
  });

  it('reconciles withheld admission and applied receipts after repeated cancellation without borrowing a second credit',async()=>{
    const {backend,nodes,patch,intent,preview,context}=setupHost();
    await backend.prepare(patch);
    const node=nodes[0], packets=[], deliver=node.port.onmessage;
    node.port.onmessage=event=>packets.push(event);
    const handle=backend.registerExecution({generation:1,executionEpoch:'deferred'}).execution;
    expect(backend.begin(intent('deferred'),100,handle).status).to.equal('accepted');
    await Promise.resolve();
    const scheduled=backend.renderDiagnostics();
    expect(scheduled.awaitingKernelAdmission).to.equal(1);
    node.render(128); context.currentTime=128/48000;
    expect(backend.renderDiagnostics().outstandingCommands).to.equal(1);
    const first=backend.cancelGenerationWithReceipt(1,handle);
    expect(first.stage).to.equal('scheduled-cancellation-requested');
    for (let i=0;i<10000;i++) {
      const result=backend.cancelGenerationWithReceipt(1,handle);
      if (result.count!==0) throw new Error('A repeated cancellation queued additional work.');
    }
    await Promise.resolve();
    const held=backend.renderDiagnostics();
    expect(held.outstandingCommands).to.be.at.most(held.outstandingCapacity);
    expect(held.executions.retiring).to.equal(1);
    node.render(8192,128);
    expect(packets.length).to.be.greaterThan(2);
    node.port.onmessage=deliver;
    for (const event of packets) deliver.call(node.port,event);
    await Promise.resolve();
    expect(backend.renderDiagnostics()).to.include({outstandingCommands:0,inFlight:0,awaitingKernelAdmission:0});
    expect(backend.inspectExecution(handle,'deferred')).to.include({state:'retired',voiceSettled:true});
    expect(preview._voices.size).to.equal(0);
    await backend.dispose().completion;
  });

  it('releases repeated Stop reservations, including admitted onsets still in host and kernel queues', async () => {
    const { backend, nodes, patch, intent, preview, context } = setupHost(); await backend.prepare(patch);
    for (let pass = 0; pass < 5; pass++) {
      const current = pass * 512; context.currentTime = current / 48000;
      backend.begin(intent('near:' + pass), current + 100);
      backend.begin(intent('far:' + pass), current + 48000);
      backend.onOwnerStop();
      expect(backend.begin(intent('too-soon'), current + 100).reason).to.equal('kernel-stop-pending');
      nodes[0].render(256, current);
      expect(backend.renderDiagnostics().inFlight).to.equal(0);
      expect(preview._voices.size).to.equal(0);
    }
    backend.dispose();
  });

  it('settles Stop immediately while addModule is still pending without constructing a kernel', async () => {
    const { backend, context, nodes, patch } = setupHost();
    context.audioWorklet.addModule = () => new Promise(() => {});
    const pending = backend.prepare(patch); backend.onOwnerStop();
    expect((await pending).reason).to.equal('preparation-cancelled'); expect(nodes).to.have.length(0);
    backend.dispose();
  });

  it('accepts an earlier control after a future end was queued and submits the source batch together', async () => {
    const { backend, nodes, patch, intent } = setupHost(); await backend.prepare(patch);
    backend.begin(intent('a'), 100); backend.end('a', { seconds: 0.01 }, 1000);
    expect(backend.update('a', { pressure01: 0.5001 }, 500).status).to.equal('accepted');
    await Promise.resolve(); expect(nodes[0].kernel.lastPacket).to.equal(1);
    nodes[0].render(1200);
    expect(backend.renderDiagnostics().counters.rejected).to.equal(0);
    backend.dispose();
  });

  it('denies fixed runtime storage before loading a module or constructing a worklet node', async () => {
    const { backend, context, nodes, patch, preview } = setupHost();
    const budget = createResourceBudget({ limitBytes: 4096 }); preview._audioResources = createAudioResourceLeases({ resourceBudget: budget });
    let moduleCalls = 0; context.audioWorklet.addModule = async () => { moduleCalls++; };
    expect((await backend.prepare(patch)).reason).to.equal('audio-resource-budget');
    expect(moduleCalls).to.equal(0); expect(nodes).to.have.length(0);
    expect(budget.diagnostics().accountedBytes).to.equal(0); backend.dispose();
  });

  it('rolls back failed initialization and releases admitted runtime/voice memory on processor failure', async () => {
    const { backend, context, nodes, patch, preview, intent } = setupHost();
    const budget = createResourceBudget({ limitBytes: 1024 * 1024 }); preview._audioResources = createAudioResourceLeases({ resourceBudget: budget });
    context.audioWorklet.addModule = async () => { throw new Error('module-load-failed'); };
    expect((await backend.prepare(patch)).reason).to.equal('module-load-failed');
    expect(budget.diagnostics().accountedBytes).to.equal(0);
    context.audioWorklet.addModule = async () => {};
    await expectReady(backend.prepare(patch));
    backend.begin(intent('funded'), 100); await Promise.resolve();
    expect(preview._audioResources.diagnostics().reservations).to.equal(3);
    nodes[0].onprocessorerror();
    await settleHostRetirement(backend); expect(preview._voices.size).to.equal(0); expect(budget.diagnostics().accountedBytes).to.equal(0);
    backend.dispose();
  });
});
