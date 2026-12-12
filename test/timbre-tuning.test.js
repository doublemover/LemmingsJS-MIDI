import { prepareTimbreTuningReadout } from '../js/app/midi-ui/TimbreTuningTakeReadout.js';
import { strict as assert } from 'node:assert';
import { createTimbreTuningRecipe, stampTimbreTuningSet, verifyTimbreTuningSet, validateTimbreTuningBinding } from '../js/midi/content/TimbreTuningSet.js';
import { compileTimbreTuningSet } from '../js/midi/content/TimbreTuningCompiler.js';
import { analyzeTimbreTuningSet, predictedSineBeatHz, timbrePairRoughness } from '../js/app/resources/TimbreTuningAnalysis.js';
import { createHarmonicFieldResolver, validateHarmonicField } from '../js/app/procgen/workstation/physical/HarmonicFields.js';
import { createTimbreTuningBenchSession } from '../js/app/procgen/workstation/TimbreTuningBenchSession.js';
import { createBentLadderScores } from '../js/app/procgen/workstation/BentLadderScore.js';
import { createProcgenWorkstationProject, reduceCanonicalProcgenProject, sanitizeProcgenWorkstation } from '../js/app/procgen/workstation/ProcgenWorkstationProject.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { createActualScoredWorldFactory } from './helpers/actualScoredWorld.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';

const scan = { scan: { minimumRatio: 1, maximumRatio: 2, points: 17 }, sampleRate: 48000, registerHz: [110,440],
  windows: [{ id: 'attack', startSeconds: 0, endSeconds: 0, samples: 1 }, { id: 'tail', startSeconds: .5, endSeconds: 1, samples: 3 }] };
describe('paired spectrum and tuning', function() {
  this.timeout(30000);
  let descriptor;
  before(async () => { [descriptor] = await describeNativeInstrumentEngines([{ engineId: 'worklet-spectrum', engineVersion: 1, artifactHash: 'a'.repeat(64) }]); });
  it('preserves non-octave periods, source revisions and exact renderer taper in a complete round trip', async () => {
    const raw = await createTimbreTuningRecipe('stretched');
    const set = await stampTimbreTuningSet({ ...raw, periodRatio: 3, registerDomain: { minimumHz: 110, maximumHz: 2000 },
      partialRatios: [...raw.partialRatios.slice(0,-1), 10] });
    for (const sampleRate of [44100,48000,96000]) {
      const result = await compileTimbreTuningSet(set, { descriptor, sampleRate });
      assert.equal(result.physicalTuning.periodCents,1200 * Math.log2(3));
      assert.equal(result.admission.partials.at(-1).upperRegisterTaper01,sampleRate === 96000 ? 1 : 0);
      assert.deepEqual(validateTimbreTuningBinding(set,result.reference),set);
    }
    await assert.rejects(verifyTimbreTuningSet({ ...set, periodRatio: 2 }),/immutable reference/);
    await assert.rejects(compileTimbreTuningSet({ ...set, heldPolicy: 'retune-held' }, { descriptor, sampleRate: 48000 }),/onset-only/);
  });
  it('keeps predicted beats, register and gain-dependent model curves separate from measured spectra', async () => {
    assert.equal(predictedSineBeatHz(440,443),3);
    assert.equal(timbrePairRoughness(440,440,1,1),0);
    assert.equal(timbrePairRoughness(440,443,.5,1),timbrePairRoughness(440,443,1,1) / 2);
    const updates = [], set = await createTimbreTuningRecipe('harmonic'), result = await analyzeTimbreTuningSet({ ...scan,set }, { onProgress: row => updates.push(row) });
    assert.equal(updates.at(-1).completedUnits,68);
    assert.ok(updates.every((row,i) => row.totalUnits === 68 && row.completedUnits > (updates[i-1]?.completedUnits || 0)));
    assert.equal(result.acousticReceipt,false);
    assert.equal(result.curves.length,4);
    assert.ok(result.coincidences.find(row => row.ratio === 1.5).pairs.some(pair => pair.exactCoincidence && pair.aHz === 330));
    assert.notEqual(result.curves[0].points[1].modeledRoughness,result.curves[2].points[1].modeledRoughness);
    assert.ok(result.curves[0].points[1].modeledRoughness > result.curves[1].points[1].modeledRoughness);
    const altered = await stampTimbreTuningSet({ ...set, partialGains: set.partialGains.map(value => value / 2) });
    const second = await analyzeTimbreTuningSet({ ...scan,set: altered });
    assert.equal(second.curves[0].points[1].modeledRoughness,result.curves[0].points[1].modeledRoughness / 2);
    await assert.rejects(compileTimbreTuningSet({ ...altered, analysisReceipt: result.receipt }, { descriptor, sampleRate: 48000 }),/older/);
    let current = true;
    await assert.rejects(analyzeTimbreTuningSet({ ...scan,set }, { current: () => current, yieldControl: async () => { current = false; } }),/source changed/);
  });
  it('indexes broad tuning bands once per lane and still enforces their exact bounds', () => {
    const resolver = createHarmonicFieldResolver(), field = validateHarmonicField({ id: 'span', revision: 1, laneScope: [0],
      boundary: 'step', geometry: { kind: 'band', bounds: { x1: 8, x2: 1e9, y1: 0, y2: 96 } },
      tuning: { version: 1, id: 'span-pitch', kind: 'cents', values: [0,700] } });
    resolver.configure([field],1);
    const actors = [[10,0],[999999999,0],[5,0],[50,1]].map(([x,laneId],actorId) => ({ x,y:70,laneId,actorId }));
    resolver.observe({ worldId: 'world', generation: 1, tick: 1, snapshot: { actors } }, { membership: () => ({ status: 'complete', includes: true }) });
    assert.deepEqual(actors.map(actor => resolver.pitch(actor.actorId,6901).pitch?.cents ?? null),[6900,6900,null,null]);
    assert.throws(() => resolver.configure([field,field],2),/Duplicate/);
  });
  it('compares Bent Ladder with identical physical crossings and rejects a mismatched imported field', async () => {
    const scores = await createBentLadderScores({ sourceHash: 'b'.repeat(64), descriptor });
    const createWorld = await createActualScoredWorldFactory({ masks: await loadProcgenMasks() }), comparisons = [];
    for (const { scene,recipe } of scores) {
      const owner = await createWorld(recipe.initialTerrainLayout,{ recipe,scene }), world = owner.world;
      const engine = createCausalMusicEngine({ getGraph: () => scene.causalMappings }), batches = [], collect = batch => batches.push(batch);
      try {
        world.configurePhysicalAuthoring(scene.causalMappings); world.soundEvents.onBatch.on(collect);
        for (let tick = 0; tick < 180; tick++) world.step();
        const intents = batches.flatMap(batch => engine.processBatch(batch));
        const starts = intents.filter(value => value.kind === 'begin');
        assert.ok(starts.length >= 4); assert.equal(new Set(starts.map(value => value.mappingId)).size,4);
        const pitches = [...scene.patchRefs[0].timbreTuningSet.degreeRatios, scene.patchRefs[0].timbreTuningSet.periodRatio];
        for (const onset of starts) {
          const index = Number(onset.mappingId.split('-').at(-1));
          assert.ok(Math.abs(onset.pitch.cents - (6900 + 1200 * Math.log2(pitches[index]))) < 1e-7);
          assert.equal(onset.pitch.referenceHz,220);
        }
        comparisons.push({ intents, causes: starts.map(value => [value.scoreTime.simTick,value.actorId,value.sourceEventIds]), pitches: starts.map(value => value.pitch.cents) });
      } finally { world.soundEvents.onBatch.off(collect); engine.dispose(); await owner.dispose(); }
      const patch = scene.patchRefs[0], lane = { id: patch.laneId, instrumentRef: patch.reference, timbreTuningSet: patch.timbreTuningSet, timbreTuningFieldId: patch.timbreTuningFieldId };
      const project = createProcgenWorkstationProject({}, { physicalGraph: scene.causalMappings, lanes: [lane] });
      const data = JSON.parse(JSON.stringify(project.procgen)); assert.deepEqual(sanitizeProcgenWorkstation(data).lanes[0].timbreTuningSet, patch.timbreTuningSet);
      data.physicalGraph.harmonicFields[0].tuning.referenceHz++;
      assert.throws(() => sanitizeProcgenWorkstation(data),/one exact/);
      assert.throws(() => reduceCanonicalProcgenProject(project,{ type: 'procgen/physicalGraph',graph: { ...data.physicalGraph, revision: data.physicalGraph.revision + 1 } }),/one exact/);
    }
    assert.deepEqual(comparisons[0].causes, comparisons[1].causes); assert.notDeepEqual(comparisons[0].pitches, comparisons[1].pitches);
    const original = comparisons[0].intents, unchanged = structuredClone(original);
    const readout = target => prepareTimbreTuningReadout({ descriptor, definition: target.reference.definition, revoice: { intents: original },
      timbreTuningReadout: { sourceSet: scores[0].scene.patchRefs[0].timbreTuningSet, targetSet: target.timbreTuningSet } });
    const [a,b] = await Promise.all(scores.map(({ scene }) => readout(scene.patchRefs[0])));
    assert.deepEqual(original,unchanged);
    assert.equal(a.timbreTuningReadoutReceipt.onsetIdentityHash,b.timbreTuningReadoutReceipt.onsetIdentityHash);
    assert.notEqual(a.timbreTuningReadoutReceipt.readoutIntentHash,b.timbreTuningReadoutReceipt.readoutIntentHash);
    assert.deepEqual(b.revoice.intents.filter(item => item.kind === 'begin').map(value => value.pitch.cents),comparisons[1].pitches);
  });
});

describe('paired draft publication ownership', () => {
  function fixture() {
    let source = { identity: 'document-A', lane: { id: 'lane-1' }, sampleRate: 48000 }, releases = 0, accepted = 0, reject = false;
    const jobs = { async compute({ prepareInput, isCurrent }) {
      const set = prepareInput().set;
      const value = { set, setHash: 'a'.repeat(64), reference: { definitionHash: 'b'.repeat(64), packHash: 'c'.repeat(64) }, physicalTuning: { id: 'pair' } };
      return { get value() { if (!isCurrent()) throw new Error('read after operation'); return value; }, release: () => { releases++; } };
    } };
    const bench = createTimbreTuningBenchSession({ jobs, getSource: () => source, reviewExternal: () => ({ status: 'reviewed' }),
      prepareRenderer: async () => ({ validateCommit() { if (reject) throw new Error('renderer changed'); }, commit() {}, accept() { accepted++; }, release() {} }),
      publishPair(previous, pair) {
        source = { ...source, identity: 'document-B', lane: { id: 'lane-2', instrumentRef: pair.reference, timbreTuningSet: pair.set }, field: { tuning: pair.physicalTuning } };
        throw new Error('document changed');
      }
    });
    return { bench, releases: () => releases, accepted: () => accepted, reject() { reject = true; } };
  }
  it('does not promote a replacement lane to committed after the old owner fails', async () => {
    const f = fixture();
    await f.bench.open(); await f.bench.prepare();
    assert.throws(() => f.bench.commit(), /document changed/);
    assert.equal(f.accepted(),0); assert.equal(f.bench.state().committed,false);
    await f.bench.dispose().completion; assert.equal(f.releases(),1);
  });
  it('retires a candidate whose final validation throws and cancels an unfinished recipe open', async () => {
    const f = fixture(), original = await f.bench.open(), pending = f.bench.open('metal');
    f.bench.cancel(); await assert.rejects(pending,/changed/); assert.equal(f.bench.state().draft,original);
    await f.bench.prepare(); f.reject(); assert.throws(() => f.bench.commit(),/renderer changed/);
    assert.equal(f.bench.state().canCommit,false);
    await f.bench.dispose().completion; assert.equal(f.releases(),1);
  });
});
