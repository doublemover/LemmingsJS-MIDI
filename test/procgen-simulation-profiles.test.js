import { expect } from 'chai';
import { procgenSimulationProfile } from '../js/app/procgen/ProcgenSimulationProfiles.js';
import { attachProcgenSimulationConsumer } from '../js/app/procgen/ProcgenSimulationConsumer.js';
import { simulationEnvelope, validateSimulationManifest, encodeSimulationPacket, decodeSimulationPacket } from '../js/app/procgen/ProcgenSimulationProtocol.js';
import { createResourceBudget } from '../js/app/resources/ResourceBudget.js';
import { encodeBackgroundSnapshotPages } from '../js/app/resources/BackgroundSnapshotPages.js';

describe('bounded single-lane independent simulation profile (#1291)', () => {
  it('admits the documented simultaneous source/output/viewport footprint without raising the default limit', () => {
    const profile = procgenSimulationProfile('single-lane-v1'), budget = createResourceBudget(), baseline = {}, sourceCapsule = {}, worker = {}, viewport = {};
    budget.reserve({ token: baseline, owner: 'existing-paused-source-and-private-output', bytes: 512 * 1048576 - 311156495 - 8454144, category: 'checkpoint' });
    budget.reserve({ token: sourceCapsule, owner: 'physical-source-capsule', bytes: 8454144, category: 'checkpoint' });
    budget.reserve({ token: worker, owner: 'single-lane-worker', bytes: profile.aggregateBytes, category: 'candidate' });
    budget.release({ token: sourceCapsule });
    budget.reserve({ token: viewport, owner: 'paused-and-live-viewports', bytes: 8 * 1048576, category: 'checkpoint' });
    expect(budget.diagnostics().accountedBytes).to.be.lessThan(budget.diagnostics().limitBytes);
    expect(profile.packetBytes).to.equal(2 * 1048576);
    expect(profile.checkpointSemanticPeakBytes).to.equal(16 * 1048576);
    expect(profile.aggregateBytes).to.be.at.least(profile.workerLimitBytes + profile.checkpointPeakBytes);
    for (const token of [viewport, worker, baseline]) budget.release({ token });
    expect(budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('binds the exclusive transfer buffer and decoded byte ceiling to the admitted profile', () => {
    const profile = procgenSimulationProfile('single-lane-v1'), buffer = new ArrayBuffer(profile.packetBytes);
    const packet = { sequence: 1, intents: [], batch: { version: 1, tick: 2, generation: 1, facts: [], snapshot: { tick: 2, generation: 1 } } };
    const bytes = encodeSimulationPacket(packet, buffer, profile.packetBytes);
    expect(decodeSimulationPacket(buffer, bytes, profile.packetBytes)).to.deep.equal(packet);
    expect(() => decodeSimulationPacket(buffer, bytes)).to.throw('transfer lease');
    expect(() => encodeSimulationPacket(packet, new ArrayBuffer(8 * 1048576), profile.packetBytes)).to.throw('pool buffer');
    expect(() => encodeSimulationPacket({ ...packet, text: 'é'.repeat(profile.packetBytes) }, buffer, profile.packetBytes)).to.throw('transfer capacity');
  });
  it('rejects corrupt packed rows and undeclared transfer formats before consumption', () => {
    const size = procgenSimulationProfile('ensemble-v1').packetBytes;
    const buffer = new ArrayBuffer(size);
    const invalid = (tag, change) => {
      const snapshot = { tick: 2, generation: 1, actors: [], lanes: [], cohorts: [], ...change };
      const data = [tag, { sequence: 1, intents: [], batch: { version: 1, tick: 2, generation: 1, facts: [], snapshot } }];
      const { written } = new TextEncoder().encodeInto(JSON.stringify(data), new Uint8Array(buffer));
      return () => decodeSimulationPacket(buffer, written, size);
    };
    expect(invalid('obsolete', {})).to.throw('inventory');
    for (const change of [{ lanes: [[1]] }, { actors: [[1]] }, { cohorts: [{ slots: [[1]] }] }])
      expect(invalid('procgen-snapshot-rows/v1', change)).to.throw('fixed-width');
    expect(invalid('procgen-snapshot-rows/v1', { lanes: Array(1025).fill(null) })).to.throw('inventory');
  });
  it('refuses truncated fact rows, unknown tags and oversized common inventories', () => {
    const size = procgenSimulationProfile('ensemble-v1').packetBytes, buffer = new ArrayBuffer(size);
    const decode = facts => {
      const snapshot = { tick: 3, generation: 1, lanes: [], actors: [], cohorts: [] };
      const batch = { version: 1, tick: 3, generation: 1, batchId: 'b', worldId: 'w', snapshot, facts };
      const text = JSON.stringify(['procgen-snapshot-rows/v2', { batch, sequence: 1, intents: [] }]);
      const { written } = new TextEncoder().encodeInto(text, new Uint8Array(buffer));
      return decodeSimulationPacket(buffer, written, size);
    };
    for (const row of [[0], [1], [2], [3, ...Array(14).fill(null)], [0, ...Array(18).fill(null)]])
      expect(() => decode([row])).to.throw('fact row');
    expect(() => decode(Array(8193).fill(null))).to.throw('fact inventory');
  });
  it('decodes legacy facts and rejects ambiguous compressed identities and invalid ability flags', () => {
    const size = procgenSimulationProfile('ensemble-v1').packetBytes, buffer = new ArrayBuffer(size);
    const decode = (version, facts, actors = []) => {
      const snapshot = { tick: 2, generation: 1, actors, lanes: [], cohorts: [] };
      const batch = { version: 1, tick: 2, generation: 1, batchId: 'b', worldId: 'w', snapshot, facts };
      const text = JSON.stringify(['procgen-snapshot-rows/v' + version, { batch, sequence: 1, intents: [] }]);
      const { written } = new TextEncoder().encodeInto(text, new Uint8Array(buffer));
      return decodeSimulationPacket(buffer, written, size);
    };
    const old = [1, 'span', 3, 0, 'walk', 'w', 5, 6, 5, 7, 0, 2, { status: 'unknown' }, 92, 'custom'];
    for (const version of [2, 3]) expect(decode(version, [old]).batch.facts[0].eventId).to.equal('custom');
    expect(() => decode(2, [[4, ...Array(11).fill(1)]])).to.throw('fact row');
    for (const row of [[3, ...Array(13).fill(1.5)], [4, ...Array(11).fill(null)], [5, 1, 2]])
      expect(() => decode(3, [row])).to.throw('fact row');
    const actor = Array(13).fill(0);
    expect(() => decode(3, [], [[...actor, -1, 1, 1]])).to.throw('terrain revision');
    expect(() => decode(3, [], [[...actor, 0, 4, 1]])).to.throw('abilities');
    expect(() => decode(3, [], [[...actor, 0, 1, 2]])).to.throw('fixed-width');
  });
  it('freezes decoded snapshots and enforces structural limits without a second serialization', () => {
    const size = procgenSimulationProfile('ensemble-v1').packetBytes, buffer = new ArrayBuffer(size);
    const packet = { sequence: 1, intents: [], batch: { version: 1, tick: 2, generation: 1, facts: [{ actor: 2 }], snapshot: { tick: 2, generation: 1 } } };
    const decode = extra => {
      const text = JSON.stringify(packet).slice(0, -1) + ',"more":' + extra + '}';
      const { written } = new TextEncoder().encodeInto(text, new Uint8Array(buffer));
      return decodeSimulationPacket(buffer, written, size);
    };
    const result = decode('[true,null,"音"]');
    expect(Object.isFrozen(result.batch.facts[0])).to.equal(true);
    expect(() => result.more.push(2)).to.throw(TypeError);
    for (const key of ['constructor', '__proto__', 'prototype']) expect(() => decode('{"' + key + '":0}')).to.throw('Unsafe');
    expect(() => decode('1e999')).to.throw('finite');
    expect(() => decode('['.repeat(48) + '0' + ']'.repeat(48))).to.throw('structural budget');
    expect(() => decode('[' + '0,'.repeat(499999) + '0]')).to.throw('structural budget');
  });
  for (const reason of ['dispose', 'overlap', 'post failed', 'post refused']) it('keeps the consumer frontier unacknowledged on ' + reason, async () => {
    const manifest = { resourceProfile: 'ensemble-v1', ownerId: 'score', ownerEpoch: 2, documentRevision: 3 };
    const packet = { sequence: 1, documentRevision: 3, intents: [], batch: { version: 1, worldId: 'w', tick: 2, generation: 1, facts: [], snapshot: { tick: 2, generation: 1 } } };
    const size = procgenSimulationProfile(manifest.resourceProfile).packetBytes, buffer = new ArrayBuffer(size);
    const bytes = encodeSimulationPacket(packet, buffer, size);
    const data = simulationEnvelope(manifest, 'causal-batch', { sequence: 1, generation: 1, tick: 2, worldId: 'w', bytes, buffer });
    const port = new globalThis.EventTarget(), replies = [];
    port.close = () => {};
    port.postMessage = message => { if (message.accepted && reason === 'post refused') return false; if (message.accepted && reason === 'post failed') throw new Error(reason); replies.push(message); };
    let calls = 0;
    const consumer = attachProcgenSimulationConsumer({ manifest, port, consume() { calls++; return true; } });
    port.dispatchEvent(new globalThis.MessageEvent('message', { data }));
    if (reason === 'overlap') port.dispatchEvent(new globalThis.MessageEvent('message', { data }));
    if (reason.startsWith('post')) await new Promise(resolve => setImmediate(resolve));
    await consumer.dispose();
    expect(calls).to.equal(reason.startsWith('post') ? 1 : 0);
    expect(consumer.state()).to.include({ frontier: 0, pending: false, bytesReceived: 0 });
    expect(replies.map(row => row.accepted)).to.deep.equal([false]);
  });
  it('keeps dense standalone measurements outside default workstation admission', () => {
    const profile=procgenSimulationProfile('dense-v1'), budget=createResourceBudget();
    expect(profile.workerLimitBytes+profile.checkpointPeakBytes).to.equal(profile.aggregateBytes);
    expect(()=>budget.reserve({token:{},owner:'dense',category:'candidate',bytes:profile.aggregateBytes})).to.throw('available');
    expect(budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('fits 128 lanes and a separate UI consumer under the shared desktop limit', () => {
    const profile = procgenSimulationProfile('ensemble-v1'), budget = createResourceBudget();
    const manifest = {schema:'lemmings-authoritative-simulation/v1',ownerId:'ensemble',ownerEpoch:1,documentRevision:0,
      resourceProfile:profile.id,checkpoint:{version:2,laneCount:128},semantic:{version:1},rootPath:'/',graph:{},bpm:120,playing:true,scoreTimeline:true};
    expect(validateSimulationManifest(manifest)).to.equal(manifest);
    expect(()=>validateSimulationManifest({...manifest,checkpoint:{version:2,laneCount:129}})).to.throw('completed world');
    expect(profile.workerLimitBytes+profile.checkpointPeakBytes).to.be.at.most(profile.aggregateBytes);
    expect(profile.inputReservationBytes).to.be.at.least(profile.inputPeakBytes);
    const tokens=[];
    for (const [owner,category,bytes] of [['retained-world-and-capsule','checkpoint',190*1048576],
      ['candidate','candidate',profile.aggregateBytes],['consumer','live',4*profile.packetBytes],['views','checkpoint',8*1048576]]) {
      const token={}; tokens.push(token); budget.reserve({token,owner,category,bytes});
    }
    expect(budget.diagnostics().accountedBytes).to.equal(506*1048576);
    for (const token of tokens) budget.release({token});
    expect(budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('refuses a larger lane source before worker creation', () => {
    const manifest = { schema: 'lemmings-authoritative-simulation/v1', ownerId: 'single-lane', ownerEpoch: 1, documentRevision: 0, resourceProfile: 'single-lane-v1', checkpoint: { version: 2, laneCount: 1 }, semantic: { version: 1 }, rootPath: '/', graph: {}, bpm: 120, playing: true, scoreTimeline: true };
    expect(validateSimulationManifest(manifest)).to.equal(manifest);
    expect(() => validateSimulationManifest({ ...manifest, checkpoint: { ...manifest.checkpoint, laneCount: 2 } })).to.throw('completed world');
    expect(procgenSimulationProfile('compact-v1').maxInputBytes).to.equal(16 * 1048576);
  });
  it('enforces the smaller source byte ceiling instead of silently expanding its clone workspace', async () => {
    const profile = procgenSimulationProfile('single-lane-v1'); let error;
    try { for await (const packet of encodeBackgroundSnapshotPages({ text: 'x'.repeat(profile.maxInputBytes + 1) }, { maxBytes: profile.maxInputBytes, maxNodes: profile.maxInputNodes, estimatedPeakBytes: profile.inputPeakBytes })) void packet; }
    catch (caught) { error = caught; }
    expect(error).to.be.instanceOf(Error);
  });
});
