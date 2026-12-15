import { expect } from 'chai';
import JZZ from 'jzz';
import installSmf from 'jzz-midi-smf';
import { createProcgenPhysicalScoreClock } from '../js/app/procgen/workstation/ProcgenPhysicalScoreClock.js';
import { encodePhysicalTakeMidi } from '../js/app/procgen/workstation/PhysicalTakeMidiProjection.js';
import { physicalMidiEpochChoices } from '../js/app/procgen/workstation/PhysicalTakeMidiEpochs.js';
import { createProcgenCausalJournal } from '../js/app/procgen/workstation/ProcgenCausalJournal.js';
import { createCausalTakeRecorder, querySoundOnlyRevoiceOwned } from '../js/app/procgen/workstation/CausalTake.js';
import { createResourceBudget } from '../js/app/resources/ResourceBudget.js';
import { createMemoryCausalStore } from './helpers/causalJournalStore.js';
import { createTestBackgroundJobs } from './helpers/background-worker.js';
import { parseSmf } from './support/smf.js';
installSmf(JZZ);

const controls = { estimatedPeakBytes: 96 * 1048576, yieldControl: async () => {} };
const fixture = () => {
  const clock = createProcgenPhysicalScoreClock(), times = [0];
  clock.observe({ version: 1, worldId: 'source', generation: 1, tick: 0, sourceTimeMs: 0, tickDurationMs: 60 }, { bpm: 120 }); const initialClock = structuredClone(clock.snapshot());
  for (let tick = 1; tick <= 30; tick++) { const duration = tick <= 10 ? 60 : 30; times[tick] = times[tick - 1] + duration;
    clock.observe({ version: 1, worldId: 'source', generation: 1, tick, sourceTimeMs: times[tick], tickDurationMs: duration }, { bpm: tick < 20 ? 120 : 240 }); }
  let ordinal = 0;
  const intent = (kind, tick, voiceId, extra = {}) => ({ version: 1, kind, worldId: 'source', generation: 1, voiceId, onsetId: voiceId, intentId: 'intent-' + (++ordinal), batchId: 'batch-' + tick,
    sourceEventIds: ['fact-' + tick], laneId: 0, causalSequence: tick, pitch: { cents: 6900.12345, referenceHz: 440 }, velocity01: 0.0001, expression: {},
    scoreTime: { ...clock.map({ simTick: tick }), sourceTimeMs: times[tick] }, ...extra });
  const intents = [intent('begin', 10, 'A'), intent('begin', 10, 'B'), intent('update', 12, 'A', { causalSequence: null, expression: { pitchOffsetCents: 50, pressure01: 0.345, pan01: -0.5 } }),
    intent('end', 14, 'A'), intent('begin', 14, 'C', { pitch: { cents: 6000, referenceHz: 432 } }), intent('end', 16, 'B'), intent('end', 18, 'C')];
  const revoice = { version: 1, operation: 'sound-only-revoice', takeId: 'physical-midi', takeRevision: 1, sourceCanonicalHash: 'a'.repeat(64), sourceState: 'finalized', sourceComplete: true,
    boundary: { status: 'captured-initial-state', state: { sourceTimeMs: 0, voices: [], timeline: initialClock } }, finalBoundaryState: { sourceTimeMs: times[30], voices: [], timeline: clock.snapshot() },
    coverage: { status: 'known-covered' }, intents, intentCount: intents.length, nextSequence: null };
  return { clock, times, initialClock, intent, revoice };
};
const reject = async (work, message) => { let error; try { await work; } catch (caught) { error = caught; } expect(error).to.be.instanceOf(Error); if (message) expect(error.message).to.include(message); return error; };
const multiEpoch = () => {
  const f = fixture(); let timeMs = f.times[30];
  f.clock.observe({ version: 1, worldId: 'source', generation: 2, tick: 30, sourceTimeMs: timeMs, tickDurationMs: 60 }, { bpm: 90 }); const boundary = structuredClone(f.clock.snapshot());
  for (let tick = 31; tick <= 50; tick++) { timeMs += 30; f.times[tick] = timeMs; f.clock.observe({ version: 1, worldId: 'source', generation: 2, tick, sourceTimeMs: timeMs, tickDurationMs: 30 }, { bpm: 90 }); }
  const newer = (kind, tick, voiceId = 'newer') => ({ ...f.intent(kind, tick, voiceId), generation: 2, intentId: 'epoch2-' + kind + '-' + tick });
  f.revoice.intents.push(newer('begin', 34), newer('end', 40)); f.revoice.intentCount = f.revoice.intents.length;
  f.revoice.finalBoundaryState.timeline = f.clock.snapshot(); f.revoice.finalBoundaryState.sourceTimeMs = timeMs;
  return { ...f, boundary, newer };
};

describe('captured physical take MIDI1 projection', () => {
  it('exports one exact unison phrase under independent, legacy and agreed profile allocation with distinct setup', async () => {
    const { revoice } = fixture(), original = JSON.stringify(revoice);
    const profile = { group: 4, manager: 6, members: 2, allocationRevision: 233 };
    let starts;
    for (const mode of ['independent', 'legacy-mpe', 'ci-mpe']) {
      const options = { mode, ...(mode === 'ci-mpe' ? { profile } : {}) };
      const { manifest, bytes } = await encodePhysicalTakeMidi({ revoice, options }, controls);
      const smf = new JZZ.MIDI.SMF(bytes), messages = Array.from(smf[0]).filter(message => message[0] < 240);
      const notes = messages.filter(message => message[0] >> 4 === 9);
      const first = mode === 'ci-mpe' ? 6 : mode === 'legacy-mpe' ? 1 : 0;
      expect(notes.map(message => message[0] & 15)).to.deep.equal([first, first + 1, first]);
      expect(notes.map(message => message[1])).to.deep.equal([69, 69, 60]);
      const ticks = notes.map(message => message.tt);
      if (!starts) starts = ticks; else expect(ticks).to.deep.equal(starts);
      const selects = messages.filter(message => message[0] >> 4 === 11 && message[1] === 100 && message[2] !== 127)
        .map(message => [message[0] & 15, message[2]]);
      if (mode === 'ci-mpe') {
        expect(selects).to.deep.equal([[5, 0]]);
        expect(manifest.lowering).to.include({ manager: 6, sourceGroup: 4, allocationRevision: 233, capacity: 2 });
      } else if (mode === 'legacy-mpe') expect(selects).to.deep.equal([[0, 6], [0, 0], [1, 0], [2, 0]]);
      else expect(selects).to.deep.equal([[0, 0], [1, 0]]);
      const programs = messages.filter(message => message[0] >> 4 === 12).map(message => message[0] & 15);
      expect(programs).to.deep.equal(mode === 'independent' ? [0, 1] : [first - 1]);
      expect(manifest.lowering.losses.omittedMemberPan).to.equal(mode === 'independent' ? 0 : 1);
      const active = new Set();
      for (const message of messages) {
        const address = [message[0] & 15, message[1]].join('/');
        if (message[0] >> 4 === 9) { expect(active.has(address)).to.equal(false); active.add(address); }
        if (message[0] >> 4 === 8) expect(active.delete(address)).to.equal(true);
      }
      expect(active.size).to.equal(0);
    }
    expect(JSON.stringify(revoice)).to.equal(original);
    await reject(encodePhysicalTakeMidi({ revoice, options: { mode: 'ci-mpe', profile: { ...profile, members: 1 } } }, controls), 'capacity exhausted');
    await reject(encodePhysicalTakeMidi({ revoice, options: { mode: 'ci-mpe', profile: { ...profile, manager: 15 } } }, controls), 'single-group');
    await reject(encodePhysicalTakeMidi({ revoice, options: { mode: 'legacy-mpe', channels: [1] } }, controls), 'explicit');
  });
  it('exports a synchronized SMF1 conductor and performance across full, derived and silent crops', async () => {
    const { revoice, clock } = fixture(), epoch = clock.snapshot().timeline.currentEpoch;
    const events = track => Array.from(track).filter(row => row[0] < 240).map(row => [row.tt, ...row]);
    for (const crop of [{}, { origin: { epoch, simTick: 13 }, end: { epoch, simTick: 15 }, deriveBoundary: true },
      { origin: { epoch, simTick: 19 }, end: { epoch, simTick: 27 } }]) {
      const original = await encodePhysicalTakeMidi({ revoice, options: crop }, controls);
      const options = { ...crop, format: 'smf1' };
      const { bytes, manifest } = await encodePhysicalTakeMidi({ revoice, options }, controls);
      expect((await encodePhysicalTakeMidi({ revoice, options }, controls)).bytes).to.deep.equal(bytes);
      const file = new JZZ.MIDI.SMF(bytes), baseline = new JZZ.MIDI.SMF(original.bytes);
      expect(file.type).to.equal(1); expect(file.length).to.equal(2);
      expect(events(file[0])).to.be.empty;
      expect(events(file[1])).to.deep.equal(events(baseline[0]));
      expect(Array.from(file[0]).filter(row => row.ff === 81).map(row => row.tt))
        .to.deep.equal(Array.from(baseline[0]).filter(row => row.ff === 81).map(row => row.tt));
      expect(Array.from(file[1]).filter(row => row.ff === 81)).to.be.empty;
      for (const track of [file[0], file[1]]) expect(track[track.length - 1].tt).to.equal(manifest.timing.endTick);
      expect(file.player().durationMS()).to.be.closeTo(baseline.player().durationMS(), 0.001);
      expect(manifest.fileLayout).to.deep.equal({ format: 'smf1', tracks: 2, tempoTrack: 0, performanceTrack: 1 });
      expect(manifest.lowering).to.deep.equal(original.manifest.lowering);
    }
    await reject(encodePhysicalTakeMidi({ revoice, options: { format: 'ump' } }, controls), 'SMF0 or SMF1');
  });
  it('rejects mismatched onset ownership and a foreign generation even in an excluded prefix', async () => {
    for (const index of [2, 3]) {
      const f = multiEpoch(), epoch = physicalMidiEpochChoices(f.revoice)[1].epoch;
      f.revoice.intents[index].onsetId = 'other';
      await reject(encodePhysicalTakeMidi({ revoice: f.revoice, options: { epoch } }, controls), 'original onset');
    }
    const f = fixture();
    for (const row of f.revoice.intents) row.generation = 7;
    await reject(encodePhysicalTakeMidi({ revoice: f.revoice }, controls), 'generation differs');
  });
  it('requires explicit epoch selection and preserves each independent origin without merging note/channel history', async () => {
    const f = multiEpoch(), choices = physicalMidiEpochChoices(f.revoice);
    const error = await reject(encodePhysicalTakeMidi({ revoice: f.revoice }, controls), 'Choose one captured clock epoch'); expect(error.code).to.equal('physical-midi-epoch-choice-required');
    expect(choices.map(choice => [choice.originTick, choice.endTick])).to.deep.equal([[0, 30], [30, 50]]);
    const first = await encodePhysicalTakeMidi({ revoice: f.revoice, options: { epoch: choices[0].epoch } }, controls), second = await encodePhysicalTakeMidi({ revoice: f.revoice, options: { epoch: choices[1].epoch } }, controls);
    expect(first.manifest.lowering.begins).to.equal(3); expect(second.manifest.lowering.begins).to.equal(1);
    expect(first.manifest.epochSelection.excludedIntents).to.equal(2); expect(second.manifest.epochSelection.excludedIntents).to.equal(7);
    expect(second.manifest.timing.origin.simTick).to.equal(30); expect(second.manifest.timing.end.simTick).to.equal(50);
    expect(parseSmf(second.bytes).filter(row => (row.status & 0xf0) === 0x90).map(row => row.status & 15)).to.deep.equal([0]);
  });
  it('ignores clock epochs before the captured boundary and verifies the initial timeline remains a true prefix', async () => {
    const f = multiEpoch(); f.revoice.boundary.state.timeline = f.boundary; f.revoice.boundary.state.sourceTimeMs = f.boundary.lastSourceTimeMs;
    f.revoice.intents = f.revoice.intents.slice(-2); f.revoice.intentCount = 2;
    expect(physicalMidiEpochChoices(f.revoice)).to.have.length(1);
    const result = await encodePhysicalTakeMidi({ revoice: f.revoice }, controls); expect(result.manifest.epochSelection.available).to.equal(1); expect(result.manifest.timing.origin.simTick).to.equal(30);
    f.revoice.boundary.state.timeline.timeline.epochs.at(-1).segments.at(-1).tempoBpm = 111;
    await reject(encodePhysicalTakeMidi({ revoice: f.revoice }, controls), 'preserved prefix');
  });
  it('refuses a note crossing either side of an epoch cut without inventing a pickup or release', async () => {
    const f = multiEpoch(), choices = physicalMidiEpochChoices(f.revoice);
    f.revoice.intents = [...f.revoice.intents.slice(0, -2).filter(intent => !(intent.kind === 'end' && intent.voiceId === 'A')), { ...f.newer('end', 31, 'A'), generation: 1 }, ...f.revoice.intents.slice(-2)];
    for (const choice of choices) await reject(encodePhysicalTakeMidi({ revoice: f.revoice, options: { epoch: choice.epoch } }, controls), 'crosses the selected clock epoch');
  });
  it('rejects foreign/reversed epochs and uncovered times even in an excluded prefix', async () => {
    for (const mutate of [source => { source.intents[0].scoreTime.simTick = 999; }, source => { source.intents[0].scoreTime.beat = 999; }, source => { source.intents[0].scoreTime.epoch = 'foreign'; }]) {
      const f = multiEpoch(), epoch = physicalMidiEpochChoices(f.revoice)[1].epoch; mutate(f.revoice); await reject(encodePhysicalTakeMidi({ revoice: f.revoice, options: { epoch } }, controls));
    }
    await reject(encodePhysicalTakeMidi({ revoice: multiEpoch().revoice, options: { epoch: 'absent' } }, controls), 'outside this captured take');
  });
  it('preserves same-pitch voices, captured timing, safe same-tick reuse and trailing crop silence with independent SMF parsing', async () => {
    const f = fixture(), result = await encodePhysicalTakeMidi({ revoice: f.revoice, options: { program: 24 } }, controls), parsed = parseSmf(result.bytes);
    const on = parsed.filter(row => (row.status & 0xf0) === 0x90), off = parsed.filter(row => (row.status & 0xf0) === 0x80);
    expect(on.map(row => row.status & 15)).to.deep.equal([0, 1, 0]); expect(on.map(row => row.data[1])).to.deep.equal([1, 1, 1]);
    expect(off.map(row => row.status & 15)).to.deep.equal([0, 1, 0]);
    expect(on[0].tick).to.equal(Math.round(f.clock.map({ simTick: 10 }).beat * 960));
    expect(parsed.at(-1).tick).to.equal(Math.round(f.clock.map({ simTick: 30 }).beat * 960)); expect(parsed.at(-1).tick).to.be.greaterThan(off.at(-1).tick);
    const sameTick = parsed.filter(row => row.tick === on[2].tick && row.status < 0xf0); expect(sameTick[0].status).to.equal(0x80);
    expect(sameTick.findIndex(row => (row.status & 0xf0) === 0x90)).to.be.greaterThan(sameTick.findIndex(row => (row.status & 0xf0) === 0xe0));
    const independent = new JZZ.MIDI.SMF(result.bytes), raw = Array.from(independent[0]).filter(row => row[0] < 0xf0);
    expect(raw.filter(row => (row[0] & 0xf0) === 0x90).map(row => row.tt)).to.deep.equal(on.map(row => row.tick));
    expect(Array.from(raw[0])).to.deep.equal([0xb0, 101, 0]); expect(raw.some(row => row[0] === 0xc0 && row[1] === 24)).to.equal(true);
    expect(result.manifest.lowering.peakVoices).to.equal(2); expect(result.manifest.lowering.losses.minimumNonzeroVelocity).to.equal(3);
    expect(result.manifest.lowering.losses.maximumVelocityError).to.be.closeTo(1 / 127 - 0.0001, 1e-12);
    expect(result.manifest.timing.ordering).to.include('canonical-intent-order'); expect(result.manifest.lowering.losses.sourceIntentsWithoutFactSequence).to.equal(1);
    expect(result.manifest.lowering.losses.maximumPitchErrorCents).to.be.lessThan(0.025);
    expect((await encodePhysicalTakeMidi({ revoice: f.revoice, options: { program: 24 } }, controls)).bytes).to.deep.equal(result.bytes);
  });
  it('reports pressure/pan/pitch reduction and preserves extrema and center without sharing expressive channels', async () => {
    const f = fixture(); f.revoice.intents[0].expression = { pan01: 0, pressure01: 1, pitchOffsetCents: 0 };
    f.revoice.intents[1].expression = { pan01: 1, pressure01: 0, pitchOffsetCents: -100 };
    const result = await encodePhysicalTakeMidi({ revoice: f.revoice }, controls), parsed = parseSmf(result.bytes);
    expect(parsed.some(row => row.status === 0xb0 && row.data[0] === 10 && row.data[1] === 64)).to.equal(true);
    expect(parsed.some(row => row.status === 0xb1 && row.data[0] === 10 && row.data[1] === 127)).to.equal(true);
    expect(result.manifest.lowering.losses.pressure7bit).to.equal(1); expect(result.manifest.lowering.losses.maximumPanError).to.equal(0);
  });
  it('refuses exhausted capacity, unknown expression, silent onsets, unsupported bodies and excess bend', async () => {
    await reject(encodePhysicalTakeMidi({ revoice: fixture().revoice, options: { channels: [1] } }, controls), 'capacity exhausted');
    for (const [change, message] of [[row => { row.expression = { brightness01: 0.5 }; }, 'unsupported'], [row => { row.velocity01 = 0; }, 'silent'],
      [row => { row.route = 'prepared-body'; }, 'unsupported'], [row => { row.expression = { pitchOffsetCents: 500 }; }, 'pitch-bend range']]) {
      const f = fixture(); change(f.revoice.intents[0]); await reject(encodePhysicalTakeMidi({ revoice: f.revoice }, controls), message);
    }
    await reject(encodePhysicalTakeMidi({ revoice: fixture().revoice, options: { sourceLayer: 'api-accepted' } }, controls), 'explicit melodic');
  });
  it('rejects unobserved/open boundaries, partial paging, absent coverage and inconsistent source time instead of repairing history', async () => {
    for (const change of [source => { source.boundary.state.voices = [{}]; }, source => { source.finalBoundaryState.voices = [{}]; }, source => { source.nextSequence = 99; },
      source => { source.coverage.status = 'unknown'; }, source => { source.intents[0].scoreTime.beat = 999; }, source => { source.intents[0].scoreTime.epoch = 'foreign'; }]) {
      const f = fixture(); change(f.revoice); await reject(encodePhysicalTakeMidi({ revoice: f.revoice }, controls));
    }
    const f = fixture(); f.revoice.intents.splice(-1); f.revoice.intentCount--; await reject(encodePhysicalTakeMidi({ revoice: f.revoice }, controls), 'open voices');
    await reject(encodePhysicalTakeMidi({ revoice: fixture().revoice, options: { origin: { epoch: fixture().clock.snapshot().timeline.currentEpoch, simTick: 11 } } }, controls), 'crop origin');
  });
  it('exports only complete lifetimes inside an inclusive closed crop and retains its selected silence', async () => {
    const f = fixture(), epoch = f.clock.snapshot().timeline.currentEpoch;
    const result = await encodePhysicalTakeMidi({ revoice: f.revoice, options: { origin: { epoch, simTick: 9 }, end: { epoch, simTick: 19 } } }, controls);
    expect(result.manifest.cropSelection).to.deep.equal({ selectedIntents: 7, excludedIntents: 0, boundaryPolicy: 'inclusive-closed-no-crossing-notes' });
    expect(result.manifest.timing.origin.simTick).to.equal(9); expect(result.manifest.timing.end.simTick).to.equal(19);
    const empty = await encodePhysicalTakeMidi({ revoice: f.revoice, options: { origin: { epoch, simTick: 19 }, end: { epoch, simTick: 28 } } }, controls);
    expect(empty.manifest.cropSelection).to.include({ selectedIntents: 0, excludedIntents: 7 });
    const rows = parseSmf(empty.bytes); expect(rows.some(row => [0x80, 0x90].includes(row.status & 0xf0))).to.equal(false); expect(rows.at(-1).tick).to.equal(empty.manifest.timing.endTick); expect(rows.at(-1).tick).to.be.greaterThan(0);
    f.revoice.intents.push(f.intent('begin', 22, 'D'), f.intent('end', 24, 'D')); f.revoice.intentCount += 2;
    const later = await encodePhysicalTakeMidi({ revoice: f.revoice, options: { origin: { epoch, simTick: 21 }, end: { epoch, simTick: 25 } } }, controls);
    expect(later.manifest.cropSelection).to.include({ selectedIntents: 2, excludedIntents: 7 }); expect(later.manifest.lowering.begins).to.equal(1);
  });
  it('refuses crossing, outside, foreign and reversed crops without reconstructing a note at a cut', async () => {
    const f = fixture(), epoch = f.clock.snapshot().timeline.currentEpoch;
    for (const [start, end] of [[11, 20], [11, 12], [0, 13], [0, 17], [19, 31], [25, 20], [-1, 20]]) {
      await reject(encodePhysicalTakeMidi({ revoice: f.revoice, options: { origin: { epoch, simTick: start }, end: { epoch, simTick: end } } }, controls));
    }
    for (const origin of [{ epoch: 'foreign', simTick: 19 }, { epoch, simTick: 19, subTick: -1 }, { epoch, simTick: 19, beat: 999 }]) {
      await reject(encodePhysicalTakeMidi({ revoice: f.revoice, options: { origin } }, controls));
    }
    const exact = await encodePhysicalTakeMidi({ revoice: f.revoice, options: { origin: { epoch, simTick: 10 }, end: { epoch, simTick: 18 } } }, controls);
    expect(exact.manifest.lowering).to.include({ begins: 3, ends: 3 });
  });
  it('derives independent pickups with the last pre-cut expression and ends both voices without changing the take', async () => {
    const { revoice, clock } = fixture(), epoch = clock.snapshot().timeline.currentEpoch, original = structuredClone(revoice);
    const options = { deriveBoundary: true, origin: { epoch, simTick: 13 }, end: { epoch, simTick: 14 } };
    const { bytes, manifest } = await encodePhysicalTakeMidi({ revoice, options }, controls);
    expect(manifest.derivedBoundary).to.include({ pickups: 2, releases: 2 });
    expect(manifest.cropSelection).to.include({ selectedIntents: 2, boundaryPolicy: 'inclusive-derived-playable' });
    expect(manifest.lowering).to.include({ peakVoices: 2, begins: 3, ends: 3 });
    const raw = Array.from(new JZZ.MIDI.SMF(bytes)[0]), notes = raw.filter(m => (m[0] & 0xf0) === 0x90);
    expect(notes.map(m => m.tt)).to.deep.equal([0, 0, manifest.timing.endTick]);
    expect(notes[0][0]).not.to.equal(notes[1][0]);
    expect(raw.some(m => m.tt === 0 && m[0] === 0xd0 && m[1] === Math.round(0.345 * 127))).to.equal(true);
    expect(raw.some(m => m.tt === 0 && m[0] === 0xb0 && m[1] === 10 && m[2] === 32)).to.equal(true);
    expect(raw.filter(m => (m[0] & 0xf0) === 0x80).map(m => m.tt)).to.deep.equal(Array(3).fill(manifest.timing.endTick));
    expect(revoice).to.deep.equal(original);
    await reject(encodePhysicalTakeMidi({ revoice, options: { ...options, channels: [1] } }, controls), 'capacity');
    await reject(encodePhysicalTakeMidi({ revoice, options: { deriveBoundary: true } }, controls));
    revoice.boundary.state.voices = [{ voiceId: 'unknown' }];
    await reject(encodePhysicalTakeMidi({ revoice, options }, controls), 'empty note boundaries');
  });
  it('derives pickups and releases for an interval containing no source changes and retains no unrelated events', async () => {
    const { revoice, clock } = fixture(), epoch = clock.snapshot().timeline.currentEpoch;
    const options = { deriveBoundary: true, origin: { epoch, simTick: 10, subTick: 0.25 }, end: { epoch, simTick: 11 } };
    const { bytes, manifest } = await encodePhysicalTakeMidi({ revoice, options }, controls);
    expect(manifest.derivedBoundary).to.include({ pickups: 2, releases: 2 });
    expect(manifest.cropSelection.selectedIntents).to.equal(0);
    expect(parseSmf(bytes).filter(row => (row.status & 0xf0) === 0x90).map(row => row.tick)).to.deep.equal([0, 0]);
    expect(manifest.timing.endTick).to.be.greaterThan(0);
  });
  it('cancels between bounded lowering slices without a published byte file', async () => {
    const f = fixture(), intents = [];
    for (let index = 0; index < 128; index++) intents.push(f.intent('begin', 10, 'voice-' + index), f.intent('end', 10, 'voice-' + index));
    f.revoice.intents = intents; f.revoice.intentCount = intents.length; const controller = new AbortController(); let slices = 0;
    await reject(encodePhysicalTakeMidi({ revoice: f.revoice }, { ...controls, signal: controller.signal, yieldControl: async () => { slices++; controller.abort(new Error('physical source replaced')); } }), 'physical source replaced'); expect(slices).to.equal(1);
  });
  it('reads a finalized journal revision through the production owned semantic source and admitted worker', async () => {
    const f = fixture(), { storage } = createMemoryCausalStore(), budget = createResourceBudget(), jobs = createTestBackgroundJobs();
    const journal = createProcgenCausalJournal({ storage, resourceBudget: budget, jobs }), recorder = await createCausalTakeRecorder({ journal, takeId: 'physical-midi', documentId: 'doc', sourceVersions: { source: 1 },
      mapping: { version: 1, revision: 1, instruments: [] }, initialCheckpoint: { tick: 0 }, boundaryState: f.revoice.boundary.state });
    for (let tick = 1; tick <= 30; tick++) recorder.recordCommittedBatch({ batch: { version: 1, worldId: 'source', generation: 1, tick, batchId: 'batch-' + tick, facts: [], completeness: { status: 'complete', dropped: 0 } },
      intents: f.revoice.intents.filter(intent => intent.scoreTime.simTick === tick) });
    await recorder.stop({ boundaryState: f.revoice.finalBoundaryState }); let source, result;
    try {
      source = await querySoundOnlyRevoiceOwned({ journal, resourceBudget: budget, jobs, takeId: 'physical-midi', soundPatch: { id: 'midi1', revision: 1 }, executionEpoch: 'export-test', maxIntents: 8192 });
      result = await jobs.compute({ kind: 'encode-physical-take-midi', ownerId: 'physical-midi', ownerEpoch: 1, sourceRevision: source.value.sourceCanonicalHash, inputBytes: 4 * 1048576,
        estimatedPeakBytes: controls.estimatedPeakBytes, budgetAdapter: budget, prepareInput: () => ({ revoice: source.value }) });
      expect(result.value.manifest.lowering.begins).to.equal(3); expect(result.receipt.method).to.equal('dedicated-worker');
      expect(result.receipt.outputTransport.ownedTransferredBytes).to.equal(result.value.bytes.length);
    } finally { result?.release(); source?.release(); jobs.dispose(); }
  });
});
