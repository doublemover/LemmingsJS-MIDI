import { expect } from 'chai';
import { createOrchestralArticulationIntent, validateOrchestralArticulationPolicy } from '../../js/midi/content/OrchestralArticulationIntent.js';
import { createOrchestralBinding, decodeOrchestralFeatures, orchestralOnset, orchestralRelease } from '../../js/midi/native/OrchestralProfileAdapter.js';

const scope = { groupMask: 4, group: 2, channel: 4, protocol: 'midi2' };
const policy = validateOrchestralArticulationPolicy({ schema: 'lemmings-orchestral-articulation-policy/v1', category: 'strings', semanticId: 'sustain',
  actions: [{ action: 'building', semanticId: 'staccato', variation: 1 }, { action: 'climbing', semanticId: 'legato', variation: 0 }],
  variation: 0, direction: 2, stringAssignment: 3, resetRoundRobin: true, microtonalPolicy: 'refuse-attribute-slot-conflict',
  release: { subclass: 2, variation: 1, velocity01: 1 } });
const record = { enabled: true, id: '7e21010101', scope: 4, group: 2, channels: 1, freshness: 'current',
  orchestralFeatures: decodeOrchestralFeatures([8,0,...Array(128).fill(2)]) };
const articulation = action => createOrchestralArticulationIntent(policy, { action, strength01: .75, sourceActionId: 'actor:1' });
const onset = (binding, pitch, action = 'building') => orchestralOnset(binding, { orchestralArticulation: articulation(action) }, { ...scope, note: 60, pitch, velocity01: .75 });

describe('native orchestral pitch and articulation ownership', () => {
  it('keeps per-note pitch outside the articulation slot and explicitly returns a reused index to integer tuning', () => {
    const strict = createOrchestralBinding(record, policy, scope);
    expect(() => onset(strict,60.25)).to.throw('attribute slot');
    expect(onset(strict,60).words).to.have.length(2);
    const binding = createOrchestralBinding(record, policy, { ...scope, persistentPitch: true });
    const builder = onset(binding,60.25), climber = onset(binding,60,'climbing');
    expect(builder.words).to.deep.equal([0x42043c03,0x78800000,0x42943c11,0xbfff018b]);
    expect(climber.words).to.deep.equal([0x42043c03,0x78000000,0x42943c10,0xbfff208b]);
    expect(builder.pitchEvidence).to.include({ requested: 60.25, represented: 60.25, receiverPrecision: 'unverified' });
    const release = orchestralRelease(binding, { ...scope, note: 60 }, articulation('building'));
    expect(release).to.deep.equal([0x42843c10,0xffff2103]);
  });
  it('models pitch precedence for a receiver with a tuning table and persistent per-index pitch', () => {
    const pitches = new Map(), tuning = new Map([[60,60.08]]);
    const read = ([header,data]) => {
      const type = header >>> 20 & 15, address = header >>> 8 & 127, attribute = header & 255;
      if (type === 0 && attribute === 3) pitches.set(address,data / 2 ** 25);
      if (type === 9) return attribute === 3 ? (data & 65535) / 512 : pitches.get(address) ?? tuning.get(address) ?? address;
    };
    const first = [0x42943c00,0xffff0000];
    expect(read(first)).to.equal(60.08);
    const binding = createOrchestralBinding(record, policy, { ...scope, persistentPitch: true });
    const { words } = onset(binding,60.123456);
    read(words.slice(0,2)); expect(read(words.slice(2))).to.be.closeTo(60.123456, 1 / 2 ** 26);
    expect(read([0x42943c03,0xffff7a00])).to.equal(61);
    expect(read(first)).to.be.closeTo(60.123456, 1 / 2 ** 26);
  });
  it('refuses stale scope, unsupported variations, malformed details and invalid wire fields', () => {
    for (const patch of [{ enabled: false }, { freshness: 'stale' }, { channels: 2 }, { scope: 3 },
      { orchestralFeatures: decodeOrchestralFeatures([8,0,...Array(128).fill(1)]) }])
      expect(() => createOrchestralBinding({ ...record, ...patch }, policy, scope)).to.throw();
    for (const data of [[0], [32,0,...Array(128).fill(0)], [0,0,...Array(128).fill(17)]]) expect(() => decodeOrchestralFeatures(data)).to.throw();
    const binding = createOrchestralBinding(record, policy, scope);
    for (const patch of [{ direction: 3 },{ stringAssignment: 8 },{ variation: -1 },{ resetRoundRobin: 2 },{ subclass: 12 }])
      expect(() => orchestralOnset(binding, { orchestralArticulation: { ...articulation('building'), ...patch } }, { ...scope, note: 60, pitch: 60, velocity01: 1 })).to.throw();
  });
});
