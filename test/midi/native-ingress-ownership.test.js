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
  it('arms one grant watchdog only after sensing, extends on traffic and ignores a retired callback',()=>{
    let now=0,id=0;const timers=new Map(),loss=[];
    const input=createNativeMidiIngress({now:()=>now,setTimer(fn,delay){timers.set(++id,{fn,delay});return id;},clearTimer(key){timers.delete(key);}});
    const open=session=>input.register({session,grant:7,direction:'input',groupMask:1,permissions:4});
    const send=(session,firstSequence,word)=>input.acceptColumns({session,grant:7,firstSequence,offsets:[0,1],words:[word],
      dispatchable:[1],sourceTimestampNs:['0'],arrivalMonoUs:[now*1000]});
    const fire=key=>{const job=timers.get(key);timers.delete(key);job.fn();};
    try {
      input.subscribe(e=>{if(e.event==='ingress-loss')loss.push(e.reason);});
      open(1);send(1,0,0x20903c40);expect(timers.size).to.equal(0);
      send(1,1,0x10fe0000);expect(timers.get(1).delay).to.equal(301);
      now=290;send(1,2,0x20903e40);expect(timers.size).to.equal(1);
      now=301;fire(1);expect(timers.get(2).delay).to.equal(290);
      now=591;fire(2);expect(loss).to.deep.equal(['native-active-sensing-expired']);
      send(1,3,0x10fe0000);const late=timers.get(3).fn;
      input.revoke(7);open(2);send(2,0,0x10fe0000);now+=700;late();
      expect(input.scope(7)).to.include({session:2,ingressEpoch:1});
      expect(timers.size).to.equal(1);fire(4);expect(loss.at(-1)).to.equal('native-host-observation-gap');
      send(2,1,0x10fe0000);
    } finally {input.dispose();}
    expect(timers.size).to.equal(0);
  });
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
