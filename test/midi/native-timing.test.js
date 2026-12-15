import { expect } from 'chai';
import FakeTimers from '@sinonjs/fake-timers';
import { createNativeClockMapping } from '../../js/midi/native/NativeClockMapping.js';
import { createIncomingJrContext } from '../../js/midi/native/IncomingJrContext.js';
import { createNativeMidiBatchQueue } from '../../js/midi/native/NativeMidiBatchQueue.js';
import { decodeUmpPacket } from '../../js/midi/protocol/UmpPacketCodec.js';

const turn = () => new Promise(resolve => setImmediate(resolve));
const clock = tick => decodeUmpPacket([0x00100000 | tick]);
const timestamp = tick => decodeUmpPacket([0x00200000 | tick]);
const note = decodeUmpPacket([0x20903c7f]);

describe('native timing ownership and bounded reconstruction', () => {
  for (const drift of [-400, 0, 400]) it('bounds projected onset error under asymmetric round trips at ' + drift + ' ppm', () => {
    let now = 0;
    const map = createNativeClockMapping({ now: () => now });
    const nativeTime = ms => Math.round(100000 + ms * (1000 + drift / 1000));
    const errors = [];
    for (let sample = 1; sample <= 40; sample++) {
      const beforeMs = sample * 1000, outgoing = sample % 3 === 0 ? 2 : 1;
      now = beforeMs + 3;
      map.observe({ beforeMs, afterMs: now, nativeMonoUs: nativeTime(beforeMs + outgoing) });
      for (let index = 0; index < 32; index++) {
        const time = now + (index * 73 % 1000), projection = map.project(time);
        errors.push(Math.abs(projection.deadlineUs - nativeTime(time)));
        expect(projection.mapping.acousticTiming).to.equal('not-measured');
      }
    }
    errors.sort((a, b) => a - b);
    const [p50, p95, p99] = [.5,.95,.99].map(p => errors[Math.ceil(errors.length * p) - 1]);
    expect(p50).to.be.at.most(800);
    expect(p95).to.be.at.most(1100);
    expect(p99).to.be.at.most(1300);
    expect(Math.abs(map.status().driftPpm - drift)).to.be.lessThan(40);
    expect(() => map.project(now + 2000)).to.throw('horizon');
  });
  it('retires expired, regressed and interrupted mappings before the next projection', () => {
    let now = 1000; const epochs = [];
    const map = createNativeClockMapping({ now: () => now, onRetire: row => epochs.push(row.epoch) });
    const sync = () => map.observe({ beforeMs: now - 1, afterMs: now, nativeMonoUs: now * 1000 });
    sync(); now += 5001; expect(() => map.project(now)).to.throw('stale');
    sync(); now -= 1; expect(map.status().status).to.equal('unavailable');
    sync(); expect(() => map.observe({ beforeMs: now, afterMs: now + 8000, nativeMonoUs: 1 })).to.throw('suspended');
    sync(); now = NaN; expect(map.status().status).to.equal('unavailable');
    expect(epochs).to.deep.equal([2,3,4,5]);
  });
  it('unwraps JR over zero and never reuses stale or reordered timestamps', () => {
    const jr = createIncomingJrContext({ configured: true });
    expect(jr.observe(timestamp(1), 0).status).to.equal('unknown');
    jr.observe(clock(65532), 1000);
    expect(jr.observe(timestamp(2), 1001).sourceTimeUs).to.equal(65538 * 32);
    jr.observe(clock(4), 1256);
    expect(jr.observe(note, 1300).sourceTimeUs).to.equal(65538 * 32);
    expect(jr.observe(timestamp(0), 1301).status).to.equal('unknown');
    expect(jr.observe(timestamp(1), 1302).status).to.equal('unknown');
    expect(jr.observe(timestamp(5), 1303).status).to.equal('bounded-reconstruction');
    jr.observe(clock(8000), 257128);
    expect(jr.observe(note, 257129).status).to.equal('unknown');
    expect(jr.observe(timestamp(8001), 257130).sourceTimeUs).to.equal(73537 * 32);
    const epoch = jr.state().epoch;
    jr.observe(clock(40768), 257140); expect(jr.state().epoch).to.equal(epoch + 1);
    expect(jr.observe(note, 257141).sourceTimeUs).to.equal(null);
    jr.observe(timestamp(40769), 257142);
    expect(jr.observe(note, 800000)).to.equal(null);
    expect(jr.state().reason).to.equal('jr-clock-context-expired');
    jr.configure(false, 'receiver disabled'); jr.observe(clock(4), 800010);
    expect(jr.observe(timestamp(5), 800015).sourceTimeUs).to.equal(null);
  });
  for (const delay of ['queued','dependency','lookahead']) it('retires ' + delay + ' jobs when the native clock rebases in the same session', async () => {
    const timers = FakeTimers.install({ toFake: ['setTimeout', 'clearTimeout'] });
    let epoch = 1, release; const calls = [];
    const dependency = new Promise(resolve => { release = resolve; });
    const client = { session: 1, now: () => 0, clockStatus: () => ({ status: 'synchronized', epoch, maximumLookaheadMs: 50 }),
      sendBatch: async row => { calls.push(row.words); return { kind: 'driver-submitted', acceptedWords: 1 }; } };
    const queue = createNativeMidiBatchQueue({ client });
    try {
      const options = { execution: 1, grant: 1, targetTimeMs: 10, provenance: {} };
      const old = queue.enqueue({ ...options, words: [0x20903c7f], targetTimeMs: delay === 'lookahead' ? 100 : 10,
        dependencies: delay === 'dependency' ? [{ completion: dependency, requireSubmitted: true }] : [] });
      if (delay !== 'queued') await turn();
      epoch++; const fresh = queue.enqueue({ ...options, words: [0x20903d7f] });
      release({ kind: 'driver-submitted' }); timers.tick(100);
      expect(await old.completion).to.include({ kind: 'cancelled', acceptedWords: 0 });
      expect((await fresh.completion).kind).to.equal('driver-submitted');
      expect(calls).to.deep.equal([[0x20903d7f]]); expect(queue.state().pendingJobs).to.equal(0);
    } finally { queue.dispose(); timers.uninstall(); }
  });
});
