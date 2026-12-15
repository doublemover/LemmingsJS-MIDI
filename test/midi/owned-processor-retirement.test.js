import { expect } from 'chai';
import { retireOwnedProcessorState } from '../../js/app/midi-ui/OwnedProcessorRetirement.js';
import { BEGIN, PROTOCOL, WIDTH, OwnedSineProcessor } from '../../js/app/midi-ui/worklet/OwnedSineProcessor.js';

describe('owned processor state retirement (protocol fixtures awaiting the combined pass)', () => {
  it('anchors the first command horizon to an already-running context before the first process turn', () => {
    const contextFrame = 48000 * 120;
    const properties = [[OwnedSineProcessor.prototype, 'port', { postMessage() {} }], [globalThis, 'sampleRate', 48000], [globalThis, 'currentFrame', contextFrame]];
    const previous = properties.map(([target, key]) => Object.getOwnPropertyDescriptor(target, key));
    try {
      for (const [target, key, value] of properties) Object.defineProperty(target, key, { configurable: true, value });
      const processor = new OwnedSineProcessor({ processorOptions: { maxVoices: 1 } });
      const send = (sequence, offset) => {
        const frame = contextFrame + offset, data = new Float64Array(WIDTH);
        data.set([1, frame, sequence, BEGIN, 0, 1, 440, 0.5, 1, 0, 48, 240, 0.7, 240, 0, 0, frame + 48000, 1]);
        processor.port.onmessage({ data: { type: 'commands', protocol: PROTOCOL, packetSequence: sequence, count: 1, data } });
      };
      send(1, 7200); send(2, 480001);
      expect(processor.kernel.queueLength).to.equal(1);
      expect(processor.kernel.queue[1]).to.equal(contextFrame + 7200);
      expect(processor.kernel.counters[0]).to.equal(1);
    } finally {
      properties.forEach(([target, key], i) => {
        if (previous[i]) Object.defineProperty(target, key, previous[i]); else delete target[key];
      });
    }
  });
  it('mutes a partially rendered block, reports the frame gap once and still acknowledges retirement', () => {
    const messages = [], port = { postMessage: data => messages.push(data) };
    const properties = [[OwnedSineProcessor.prototype, 'port', port], [globalThis, 'sampleRate', 48000], [globalThis, 'currentFrame', 256]];
    const previous = properties.map(([target, key]) => Object.getOwnPropertyDescriptor(target, key));
    try {
      for (const [target, key, value] of properties) Object.defineProperty(target, key, { configurable: true, value });
      const processor = new OwnedSineProcessor({ processorOptions: { maxVoices: 1 } });
      processor.kernel.lastFrame = 128;
      processor.kernel.render = () => { processor.kernel.receiptCount = 1; throw new RangeError('skipped frame'); };
      const outputs = Array.from({ length: 3 }, () => [new Float32Array(128).fill(1), new Float32Array(128).fill(1)]);
      expect(processor.process([], outputs)).to.equal(true);
      expect(outputs.flat().every(channel => channel.every(sample => sample === 0))).to.equal(true);
      processor.process([], outputs);
      port.onmessage({ data: { type: 'retire-processor', protocol: PROTOCOL, retirementProtocol: 1, retirementId: 1 } });
      expect(messages.map(row => row.type)).to.deep.equal(['ready', 'render-error', 'processor-retired']);
      expect(messages[1]).to.include({ frame: 256, expectedFrame: 128, reason: 'source-frame-discontinuity' });
      expect(processor.kernel).to.equal(null);
    } finally {
      properties.forEach(([target, key], i) => {
        if (previous[i]) Object.defineProperty(target, key, previous[i]); else delete target[key];
      });
    }
  });
  it('drops the real processor kernel before acknowledging and refuses further rendering', async () => {
    const saved = { port: Object.getOwnPropertyDescriptor(OwnedSineProcessor.prototype, 'port'), rate: Object.getOwnPropertyDescriptor(globalThis, 'sampleRate') };
    const main = { onmessage: null, close() { this.closed = true; }, postMessage(data) { thread.onmessage?.({ data }); } };
    const thread = { onmessage: null, postMessage(data) { main.onmessage?.({ data }); } };
    Object.defineProperty(OwnedSineProcessor.prototype, 'port', { configurable: true, value: thread }); globalThis.sampleRate = 48000;
    try {
      const processor = new OwnedSineProcessor({ processorOptions: { maxVoices: 1 } }), receipt = await retireOwnedProcessorState({ port: main }, { state: 'running' });
      expect(receipt).to.include({ stage: 'processor-state-released', renderingContinues: false, acousticReceipt: false });
      expect(processor.kernel).to.equal(null); expect(thread.onmessage).to.equal(null); expect(main.closed).to.equal(true);
      const outputs = [[new Float32Array(128).fill(1), new Float32Array(128).fill(1)]];
      expect(processor.process([], outputs)).to.equal(false); expect(outputs[0][0].every(value => value === 0)).to.equal(true);
    } finally {
      for (const [target, key, descriptor] of [[OwnedSineProcessor.prototype, 'port', saved.port], [globalThis, 'sampleRate', saved.rate]]) {
        if (descriptor) Object.defineProperty(target, key, descriptor); else delete target[key];
      }
    }
  });
  it('keeps a missing acknowledgement unknown and retains the concrete producer for recovery', async () => {
    const node = { port: { postMessage() {}, close() {} } }, context = { state: 'running' }; let error;
    try { await retireOwnedProcessorState(node, context, { timeoutMs: 1 }); } catch (value) { error = value; }
    expect(error?.message).to.include('timed out'); expect(error.retainedProducer.node).to.equal(node); expect(error.retainedProducer.context).to.equal(context);
  });
  it('accepts confirmed context closure while rejecting forged same-request completion', async () => {
    const listeners = new Set(), context = { state: 'running', addEventListener(type, listener) { listeners.add(listener); }, removeEventListener(type, listener) { listeners.delete(listener); } };
    const node = { port: { close() {}, postMessage() { context.state = 'closed'; for (const listener of listeners) listener(); } } };
    expect((await retireOwnedProcessorState(node, context)).stage).to.equal('closed-context'); expect(listeners.size).to.equal(0);
    context.state = 'running'; node.port.postMessage = data => node.port.onmessage({ data: { type: 'processor-retired', retirementId: data.retirementId, protocol: 1, retirementProtocol: 1, stage: 'processor-state-released', frame: 0, renderingContinues: true } });
    let error; try { await retireOwnedProcessorState(node, context); } catch (value) { error = value; }
    expect(error?.message).to.equal('Invalid owned processor retirement receipt.'); expect(listeners.size).to.equal(0);
  });
});
