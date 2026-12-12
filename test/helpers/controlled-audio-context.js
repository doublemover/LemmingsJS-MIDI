class FakeParam {
  constructor() { this.value = 1; this.events = []; }
  setValueAtTime(value, time) { this.events.push({ type: 'set', value, time }); }
  linearRampToValueAtTime(value, time) { this.events.push({ type: 'ramp', value, time }); }
  cancelScheduledValues(time) {
    this.events = this.events.filter(event => event.time < time);
  }
}

class FakeNode {
  constructor() { this.connections = []; this.disconnected = false; }
  connect(target) { this.connections.push(target); }
  disconnect(target) { if (arguments.length) this.connections = this.connections.filter(value => value !== target); else { this.disconnected = true; this.connections = []; } }
}

class FakeOscillator extends FakeNode {
  constructor() {
    super();
    this.frequency = new FakeParam();
    this.detune = new FakeParam();
    this.starts = [];
    this.stops = [];
    this.onended = null;
  }
  start(time) { this.starts.push(time); }
  stop(time) { this.stops.push(time); }
  end() { this.onended?.(); }
}

class FakeContext {
  constructor(state = 'running') {
    this.state = state;
    this.currentTime = 2;
    this.sampleRate = 48000;
    this.destination = {};
    this.oscillators = [];
    this.gains = [];
    this.panners = [];
    this.limiters = [];
    this.compressors = [];
    this.listeners = new Set();
    this.listenerTypes = new Map();
    this.resumeCalls = 0;
    this.closeCalls = 0;
    this.resumeResult = null;
  }
  createGain() {
    const node = new FakeNode();
    node.gain = new FakeParam();
    this.gains.push(node);
    return node;
  }
  createWaveShaper() {
    const node = new FakeNode();
    this.limiters.push(node);
    return node;
  }
  createDynamicsCompressor() {
    const node = new FakeNode();
    for (const key of ['threshold', 'knee', 'ratio', 'attack', 'release']) node[key] = new FakeParam();
    node.reduction = 0; this.compressors.push(node); return node;
  }
  createStereoPanner() {
    const node = new FakeNode();
    node.pan = new FakeParam();
    this.panners.push(node);
    return node;
  }
  createOscillator() {
    const node = new FakeOscillator();
    this.oscillators.push(node);
    return node;
  }
  addEventListener(name, callback) { this.listeners.add(callback); this.listenerTypes.set(callback, name); }
  removeEventListener(name, callback) { this.listeners.delete(callback); this.listenerTypes.delete(callback); }
  resume() {
    this.resumeCalls += 1;
    if (this.resumeResult) return this.resumeResult;
    this.state = 'running';
    return Promise.resolve();
  }
  close() { this.closeCalls += 1; this.state = 'closed'; return Promise.resolve(); }
  emit(name) { for (const callback of this.listeners) if (this.listenerTypes.get(callback) === name) callback(); }
  suspend() { this.state = 'suspended'; this.emit('statechange'); }
}

export { FakeParam, FakeNode, FakeOscillator, FakeContext };
