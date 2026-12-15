import { expect } from 'chai';
import JZZ from 'jzz';
import installSmf from 'jzz-midi-smf';
import { createNativeUmpCapture, nativeUmpCaptureBlob } from '../../js/midi/native/NativeUmpCapture.js';
import { createNativeMidiBatchQueue } from '../../js/midi/native/NativeMidiBatchQueue.js';
import { encodeNativeSubmittedClip } from '../../js/midi/native/NativeSubmittedClip.js';
import { createResourceBudget } from '../../js/app/resources/ResourceBudget.js';
installSmf(JZZ);

const empty = 'empty-at-quiescent-boundary';
const fixed = { sourceLayer: 'driver-submitted', timeProjection: 'native-SDK-call-start', metadataPolicy: 'fixed-seconds-omit-tempo-meter', scope: 'single-captured-grant' };
const strict = { ...fixed, scope: 'selected-group', group: 1, metadataPolicy: 'strict-original-context' };
const on = [0x41933c00, 0x98760000], off = [0x41833c00, 0x12340000], tempo = [0xd1100000, 50000000, 0, 0];
const start = () => {
  const capture = createNativeUmpCapture({ resourceBudget: createResourceBudget({ limitBytes: 128 * 1048576 }) });
  capture.start({ session: 5, grant: 7, outputId: 'venue', groupMask: 3, initialOwnedNotes: empty, hostTimeMs: 0 });
  let sequence = 100;
  return { capture, record: (words, beginMonoUs, overrides = {}) => capture.record({ session: 5, grant: 7, execution: 2, nativeBatchId: 4,
    driverSequence: sequence++, kind: 'batch-packet', words, accepted: true, beginMonoUs, endMonoUs: beginMonoUs + 1, ...overrides }) };
};
const assertError = async (operation, message) => {
  let caught; try { await operation; } catch (error) { caught = error; }
  expect(caught?.message).to.match(message);
};
const events = bytes => Array.from(new JZZ.MIDI.Clip(bytes), message => [message.tt, ...Array.from({ length: message.length / 4 }, (_, i) =>
  new DataView(Uint8Array.from(message).buffer).getUint32(4 * i))]).filter(([, header]) => header !== 0xf0210000);

describe('native submitted output Clip attribution', () => {
  const compatibility = { ...fixed, format: 'smf1', scope: 'selected-group', group: 1 };
  async function project(rows, options = compatibility) {
    const { capture, record } = start();
    for (const [time, words] of rows) record(words, time);
    capture.stop({ finalOwnedNotes: empty });
    const lease = await capture.snapshot();
    try { return await encodeNativeSubmittedClip(lease.snapshot, options); }
    finally { lease.release(); capture.clear(); }
  }
  it('starts clean after an empty attempt that contained only an invalid observation', () => {
    const { capture, record } = start();
    try {
      expect(record(on, 10, { endMonoUs: 9 })).to.equal(false); capture.stop();
      expect(capture.state().dropped).to.equal(1);
      capture.start({ session: 5, grant: 7, outputId: 'venue', groupMask: 3, initialOwnedNotes: empty, hostTimeMs: 1 });
      expect(capture.state()).to.include({ dropped: 0, count: 0, unconfirmed: 0, latest: null });
    } finally { capture.dispose(); }
  });
  it('preserves the selected group for the derived tempo and validates excluded call times', async () => {
    const { bytes } = await project([[10, on], [5010, off]], { ...compatibility, format: 'clip' });
    expect(events(bytes)[0][1]).to.equal(0xd1100000);
    await assertError(project([[10, on], [1, [0x20934440]], [5010, off]]), /time regressed/);
    await assertError(project([[10, on], [5010, off]], { ...compatibility, group: 2 }), /outside the captured native grant/);
    await assertError(project([[10, on], [20, [0x22934440]], [5010, off]]), /outside the captured grant/);
  });
  it('reads a deterministic single-group SMF1 through JZZ with explicit omissions and exact call-time seconds', async () => {
    const rows = [[0,tempo],[100,on],[100,[0x41633c00,0x87654321]],[200,[0x40933c00,0x80000000]],[500100,off]];
    const { bytes, manifestBytes, report } = await project(rows);
    expect((await project(rows)).bytes).to.deep.equal(bytes);
    const parsed = new JZZ.MIDI.SMF(bytes);
    expect(parsed.type).to.equal(1); expect(parsed.ppqn).to.equal(30000); expect(parsed.length).to.equal(2);
    expect(Array.from(parsed[1]).filter(m => m[0] < 240).map(m => [m.tt, ...m])).to.deep.equal([[0,0x93,60,76],[15000,0x83,60,9]]);
    expect(parsed.player().durationMS()).to.be.closeTo(500, 0.01);
    expect(report.smf.lossCounts).to.deep.equal({ 'velocity/reduced-resolution': 2, 'controller/per-note-pitch-unavailable': 1 });
    expect(report.exclusions).to.include({ otherGroupPackets: 1, tempoPackets: 1 });
    const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
    expect(manifest.smfSha256).to.match(/^[0-9a-f]{64}$/); expect(manifest.smf.omitted).to.equal(1);
    expect(manifest.attribution[manifest.smf.examples[1].sequenceIndex].driverSequence).to.equal(102);
  });
  for (const format of ['clip', 'smf1']) it('retains omitted lead time and ordered pre-onset controls in ' + format, async () => {
    const lead = [0x20923c40], bank = [0x21b30003], lsb = [0x21b32007], program = [0x21c32d00], nextBank = [0x21b30008];
    const rows = [[1000,lead],[101000,bank],[101000,lsb],[101000,program],[101000,nextBank],
      [201000,[0x21933c40]],[202000,[0x21b34000]],[451000,[0x21833c00]]];
    const options = { ...compatibility, format, placement: 'relative-to-first-captured-SDK-call' };
    const output = await project(rows, options), rebased = await project(rows, { ...compatibility, format });
    const times = bytes => format === 'smf1' ? Array.from(new JZZ.MIDI.SMF(bytes)[1]).filter(m => m[0] < 240).map(m => m.tt) :
      events(bytes).filter(([, word]) => word >>> 28 === 2).map(([tick]) => tick);
    const ppq = format === 'smf1' ? 30000 : 48000;
    expect(times(output.bytes)).to.deep.equal([0.1,0.1,0.1,0.1,0.2,0.201,0.45].map(time => Math.round(time * ppq)));
    expect(times(rebased.bytes)[0]).to.equal(0);
    const manifest = JSON.parse(new TextDecoder().decode(output.manifestBytes));
    expect(manifest).to.include({ captureOriginMonoUs: 1000, leadingMicroseconds: 100000, placement: options.placement });
    expect(manifest.initialChannelInventory.channels).to.have.length(1);
    const channel = manifest.initialChannelInventory.channels[0];
    expect(channel).to.include({ group: 1, channel: 3, firstOnsetIndex: 5, firstOnsetTick: ppq / 5, bankMSB: 8 });
    expect(channel.program).to.deep.equal({ value: 45, sourceIndex: 3, bankMSB: 3, bankLSB: 7 });
    expect(channel.observedControls.map(c => c.words)).to.deep.equal([bank,lsb,program,nextBank]);
    expect(manifest.initialChannelInventory.receiverState).to.equal('unobserved');
    await assertError(project(rows, { ...options, placement: 'unspecified' }), /origin/);
  });
  it('keeps a declared MIDI2 bank and program separate from unknown receiver state', async () => {
    const rows = [[0, [0x41c30001,0x0a000302]], [10, on], [20, off]];
    const { report } = await project(rows, fixed);
    expect(report.initialChannelInventory.channels[0].program).to.deep.equal({ value: 10, sourceIndex: 0, bankMSB: 3, bankLSB: 2 });
    await assertError(project([[0,[0x20944455]], [101000,tempo], [201000,on], [301000,off]],
      { ...strict, placement: 'relative-to-first-captured-SDK-call' }), /declared initial tempo/);
  });
  it('uses owned rounded pitch for release and handles a later MIDI1 zero-velocity release independently', async () => {
    const rows = [[0,[0x41933c03,0x80000000 + 61 * 512 + 300]],[500,off],[600,[0x21943d40]],[900,[0x21943d00]]];
    const { bytes, report } = await project(rows);
    expect(Array.from(new JZZ.MIDI.SMF(bytes)[1]).filter(m => m[0] < 240).map(m => m[1])).to.deep.equal([62,62,61,61]);
    expect(report.smf.lossCounts['pitch/rounded-pitch']).to.equal(1);
  });
  it('refuses colliding, incomplete, mixed-protocol, unscoped or overlong SMF projections before publication', async () => {
    await assertError(project([[0,on],[1,on],[2,off],[3,off]]), /collide/);
    await assertError(project([[0,on]], { ...compatibility, allowIncomplete: true }), /closed note/);
    await assertError(project([[0,on],[1,off],[2,[0x21c30000]]]), /Mixed MIDI/);
    await assertError(project([[0,on],[1,off]], { ...compatibility, scope: 'single-captured-grant' }), /one selected group/);
    await assertError(project([[0,on],[10000000000,off]]), /time gap/);
  });
  it('links identical notes by actual submission ranges, excluding JR and other endpoints without deduplicating unisons', async () => {
    const { capture, record } = start();
    const client = { session: 5, now: () => 0, sendBatch: async ({ words }) => {
      expect(words).to.deep.equal([...on, ...on]);
      record([0x00100001], 0, { kind: 'jr-clock' });
      record(on, 100); record(on, 100);
      return { kind: 'driver-submitted', firstPacketSequence: 101, nativeBatchId: 4, acceptedWords: words.length };
    } };
    const queue = createNativeMidiBatchQueue({ client });
    const jobs = ['actor-1','actor-2'].map(intentId => queue.enqueue({ grant: 7, execution: 2, targetTimeMs: 1, words: on,
      provenance: { intentId, onsetId: intentId + '-gate', batchId: 'batch', worldId: 'world', generation: 5 } }));
    const receipts = await Promise.all(jobs.map(job => job.completion));
    expect(receipts.map(receipt => receipt.nativeBatch.packetOffset)).to.deep.equal([0, 1]);
    for (const receipt of receipts.reverse()) expect(capture.attribute({ receipt, provenance: receipt.provenance })).to.equal(true);
    expect(capture.attribute({ receipt: receipts[0], provenance: receipts[0].provenance })).to.equal(false);
    expect(record(off, 200, { grant: 8 })).to.equal(false);
    record(off, 250100); record(off, 500100);
    capture.stop({ finalOwnedNotes: empty });
    const lease = await capture.snapshot();
    try {
      expect(() => capture.clear()).to.throw('finish');
      expect(nativeUmpCaptureBlob(lease.snapshot).size).to.be.greaterThan(0);
      const result = await encodeNativeSubmittedClip(lease.snapshot, fixed);
      expect(events(result.bytes).slice(1)).to.deep.equal([[0,...on],[0,...on],[12000,...off],[24000,...off]]);
      const manifest = JSON.parse(new TextDecoder().decode(result.manifestBytes));
      expect(manifest.sources.map(source => source.intentId)).to.deep.equal(['actor-1','actor-2']);
      expect(manifest.attribution.slice(1).map(row => row.sourceRange)).to.deep.equal([0,1,undefined,undefined]);
      expect(manifest.sourceLinkage).to.deep.equal({ linkedPackets: 2, unlinkedPackets: 2, omittedRanges: 0 });
      expect(manifest).to.include({ outputId: 'venue', incomplete: false, grant: 7 });
      expect((await encodeNativeSubmittedClip(lease.snapshot, fixed)).bytes).to.deep.equal(result.bytes);
    } finally { lease.release(); queue.dispose(); capture.dispose(); }
  });
  it('integrates the actual piecewise tempo and admits a whole-note meter at its bar boundary', async () => {
    const { capture, record } = start();
    const meter = [0xd1100001,0x01000800,0,0], slower = [0xd1100000,100000000,0,0];
    record(tempo, 100); record(meter, 100); record(on, 100); record(slower, 500100);
    record([0x41633c00,0x98765432], 1000100); record(off, 3500100);
    record([0xd1100001,0x07030800,0,0], 3500100);
    capture.stop({ finalOwnedNotes: empty });
    const lease = await capture.snapshot();
    try {
      const result = await encodeNativeSubmittedClip(lease.snapshot, strict);
      expect(events(result.bytes).map(([tick]) => tick)).to.deep.equal([0,0,0,48000,72000,192000,192000]);
      expect(new JZZ.MIDI.Clip(result.bytes).player().durationMS()).to.be.closeTo(3500, .001);
      expect(result.report.quantization.maximumTimingErrorUs).to.be.lessThan(.001);
      const uniform = await encodeNativeSubmittedClip(lease.snapshot, fixed);
      expect(uniform.report.exclusions).to.include({ tempoPackets: 2, meterPackets: 2 });
      expect(new JZZ.MIDI.Clip(uniform.bytes).player().durationMS()).to.be.closeTo(3500, .001);
    } finally { lease.release(); capture.dispose(); }
  });
  for (const fault of ['unknown stop', 'future release', 'unconfirmed release']) it('requires explicit partial selection for ' + fault, async () => {
    const { capture, record } = start(); record(on, 0);
    if (fault !== 'future release') record(off, 500000, { accepted: fault === 'unknown stop' });
    capture.stop(fault === 'unknown stop' ? {} : { finalOwnedNotes: empty });
    expect(record(off, 1000000)).to.equal(false);
    const lease = await capture.snapshot();
    try {
      await assertError(encodeNativeSubmittedClip(lease.snapshot, fixed), /incomplete export/);
      const result = await encodeNativeSubmittedClip(lease.snapshot, { ...fixed, allowIncomplete: true });
      expect(result.report.incomplete).to.equal(true);
      expect(result.report.noteBoundaries.openNotes).to.equal(Number(fault !== 'unknown stop'));
      expect(events(result.bytes).slice(1).length).to.equal(fault === 'unknown stop' ? 2 : 1);
      await assertError(encodeNativeSubmittedClip({ ...lease.snapshot, clockDomain: 'unknown' }, fixed), /projection/);
      await assertError(encodeNativeSubmittedClip({ ...lease.snapshot, unconfirmed: 3 }, fixed), /confirmation counts/);
    } finally { lease.release(); capture.dispose(); }
  });
});
