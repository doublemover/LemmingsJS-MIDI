import { expect } from 'chai';
import { createNativeMidiIngress } from '../../js/midi/native/NativeMidiIngress.js';

const setup = () => {
  const input = createNativeMidiIngress({ now: () => 42 });
  const open = session => input.register({ direction: 'input', session, grant: 7, groupMask: 3, permissions: 15 });
  const send = (firstSequence, packets = [[0x20903c7f]], session = 3) => {
    const offsets = [0];
    for (const packet of packets) offsets.push(offsets.at(-1) + packet.length);
    return input.acceptColumns({ session, grant: 7, firstSequence, offsets, words: packets.flat(),
      dispatchable: packets.map(() => 1), sourceTimestampNs: packets.map(() => '-9223372036854775807'), arrivalMonoUs: packets.map(() => 42) });
  };
  open(3);
  return { input, open, send };
};

describe('native ordered ingress ownership', () => {
  it('delivers once across multi-packet batches and rejects replay, overlap and unsafe sequence successors', () => {
    const { input, send } = setup(), events = [];
    input.subscribe(event => { if (event.event === 'native-packet') events.push(event); });
    const packets = [[0x00200001], [0x10f80000], [0x30030102, 0x03000000], [0x50030180, 0xff000000, 0, 0], [0x21903c7f]];
    expect(send(0, packets)).to.equal(true);
    expect(send(0, packets)).to.equal(false);
    expect(send(4, packets)).to.equal(false);
    expect(send(Number.MAX_SAFE_INTEGER)).to.equal(false);
    expect(send(0)).to.equal(false);
    expect(events.map(event => event.packet.words)).to.deep.equal(packets);
    expect(events.every(event => event.sourceTimestampNs === '-9223372036854775807' && event.sourcePrecision === 'unknown')).to.equal(true);
    expect(send(9, [[0x10fe0000]])).to.equal(true);
    expect(events.at(-1).category).to.equal('sensing');
  });

  it('does not erase a replacement registered during the loss callback or publish the remaining old packets', () => {
    const { input, open, send } = setup(), states = [], observed = [];
    input.subscribe(event => {
      if (event.event === 'ingress-loss') { states.push(input.scope(7)); open(4); }
      if (event.event === 'native-packet' && event.session === 3) input.revoke(7);
    });
    input.subscribe(event => { if (event.event === 'native-packet') observed.push(event.session); });
    expect(send(0, [[0x20903c7f], [0x20903d7f]])).to.equal(false);
    expect(states).to.deep.equal([null]);
    expect(send(0, [[0x20903e7f]], 4)).to.equal(true);
    expect(observed).to.deep.equal([4]);
  });

  it('breaks delivery on nested ingress and permits a clean subsequent batch', () => {
    const { input, send } = setup(), seen = [];
    let nested;
    input.subscribe(event => {
      if (event.event !== 'native-packet') return;
      seen.push(event.sequence);
      if (!event.sequence) nested = send(2);
    });
    expect(send(0, [[0x20903c7f], [0x20903d7f]])).to.equal(false);
    expect(nested).to.equal(false); expect(input.scope(7).ingressEpoch).to.equal(2);
    expect(send(3)).to.equal(true); expect(seen).to.deep.equal([0, 3]);
  });
});
