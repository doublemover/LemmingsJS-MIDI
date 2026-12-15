import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { loadProcgenMasks } from './bench-procgen-lanes.js';
import { collectRuntimeSourceClosure } from './RuntimeSourceClosure.js';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { LemmingStateType as State } from '../js/lemmings/LemmingStateType.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { createDefaultPhysicalGraph } from '../js/app/procgen/workstation/ProcgenWorkstationProject.js';
import { createProcgenPhysicalScoreClock } from '../js/app/procgen/workstation/ProcgenPhysicalScoreClock.js';
import { captureProcgenCheckpoint } from '../js/app/procgen/workstation/ProcgenCheckpoint.js';
import { causalRuntimeSourceVersions } from '../js/app/procgen/workstation/CausalRuntimeIdentity.js';
import { hashData, canonicalDataText } from '../js/core/CanonicalData.js';
const root = fileURLToPath(new URL('../', import.meta.url));
const options = {};
for (const arg of process.argv.slice(2)) { const match = /^--(out-dir|profile|name)=(.+)$/.exec(arg); if (!match || Object.hasOwn(options, match[1])) throw new Error('Unknown or repeated fixture option.'); options[match[1]] = match[2]; }
const profile = options.profile || 'standard', agent = options.name || null;
const motion = ['travel','action','route','walls','single-strike'].includes(profile);
if (!options['out-dir'] || !motion && !['standard', 'identity64', 'tactile', 'controls', 'contacts64'].includes(profile) || agent != null && !/^[a-z][a-z0-9-]{0,31}$/.test(agent)) throw new Error('Explicit new --out-dir=temp/... and supported standard/identity64/tactile/controls/contacts64 profile required; this captures authored initial poses and real committed world steps, not acoustic validation.');
function physicalControlGraph(mode) {
  const base = {id:'journey',pitchCents:6000,velocity01:0.7,role:'motion',route:'local'};
  const graph = {version:1,revision:1};
  if (mode==='walls') return {...graph,instruments:[{...base,sourceKind:'ContactResolved',causeKind:'wall'}]};
  if (mode==='single-strike') return {...graph,instruments:[{...base,sourceKind:'MotionCommitted',gateX:40,crossingDirection:'positive'}]};
  const articulation={spacingPixels:1000000,metric:'axis-projection',orientation:'signedX',lifetimeScope:mode==='action'?'actionInstance':'actorJourney',phaseMode:'direction-reversing',sustain:true};
  if (mode==='route') {
    graph.pickups=[40,80].map((x,i)=>({id:i?'exit':'entry',revision:1,laneScope:[0],directionPolicy:'positive',geometry:{kind:'segment',points:[{x,y:62},{x,y:76}]}}));
    graph.routes=[{id:'path',revision:1,branchId:'walk',loop:false,tolerancePixels:0,markers:[{gateId:'entry'},{gateId:'exit'}],
      segments:[{id:'leg',path:[{x:40,y:72},{x:80,y:72}]}]}];
    Object.assign(articulation,{metric:'qualified-route-arc-pixels',orientation:'directed-route',routeId:'path'});
  }
  return {...graph,instruments:[{...base,sourceKind:'MotionCommitted',articulation}]};
}
const out = path.resolve(root, options['out-dir']); if (!out.startsWith(path.join(root, 'temp') + path.sep)) throw new Error('Fixture corpus must be a new temp subdirectory.');
await fs.mkdir(path.dirname(out), { recursive: true }); const realParent = await fs.realpath(path.dirname(out)); if (!(realParent + path.sep).startsWith(path.join(await fs.realpath(root), 'temp') + path.sep)) throw new Error('Fixture output ancestor escapes temp.'); await fs.mkdir(out);
const source = await collectRuntimeSourceClosure({ rootDir: root, entries: ['js/app/procgen/ProcgenLaneWorld.js', 'js/app/procgen/workstation/CausalMusicEngine.js'], maxBytes: 32 * 1048576 });
const masks = await loadProcgenMasks(), fixtures = [], sourceHash = await hashData(source), captureBounds = { maxBytes: 32 * 1048576, maxNodes: 2000000 };
for (const [density, count] of profile === 'contacts64' ? [['dense',16]] : motion ? [['medium',2]] : [['sparse', 1], ['medium', 4], ['dense', profile === 'identity64' ? 64 : 12]]) {
  const chunks = new Map(), terrain = { chunkWidth: 256, surface: () => 72, configure() {}, reset() { chunks.clear(); }, getChunk(_seed, index) {
    if (!chunks.has(index)) { const solid = new Uint32Array(768), steel = new Uint32Array(768);
      for (let y = 0; y < 96; y++) for (let x = 0; x < 256; x++) { const wx = index * 256 + x, bit = y * 256 + x; if (y >= 72 || (wx === 20 || wx === 81) && y >= 48) solid[bit >>> 5] |= 1 << (bit & 31); }
      chunks.set(index, { solid, steel, topProfile: new Uint8Array(256).fill(72), gapWidth: 0, barrierWidth: 0 }); }
    return chunks.get(index);
  } };
  const population = profile === 'controls' ? count + 2 : count;
  const world = new ProcgenLaneWorld({ masks, terrain, worldId: 'sound-qualification-' + (profile === 'standard' ? '' : profile + '-') + density, seed: 701, assists: false, cohorts: true, laneCount: 1, maxActors: population }),
    graph = profile === 'contacts64' ? physicalControlGraph('walls') : motion ? physicalControlGraph(profile) : profile === 'controls' ? { version: 1, revision: 1, instruments: [
      { id: 'crossing', sourceKind: 'MotionCommitted', gateX: 40, crossingDirection: 'positive', pitchCents: 6000, velocity01: .5, role: 'gate', route: 'local' },
      { id: 'wall', sourceKind: 'ContactResolved', pitchCents: 6200, velocity01: .55, role: 'contact', route: 'local' },
      { id: 'brick', sourceKind: 'TerrainWorkCommitted', operationKind: 'build', pitchCents: 6400, velocity01: .6, role: 'builder', route: 'local' },
      { id: 'landing', sourceKind: 'FlightArc', response: { type: 'flightArc', mode: 'landing-height', sustain: false, landingStrike: true,
        terminalStrike: false, updateEveryTicks: 1, deadbandCents: 0, landingGesture: 'safe-landing' }, pitchCents: 6000, velocity01: .6, role: 'flight', route: 'local' }
    ] } : profile === 'tactile' ? { ...createDefaultPhysicalGraph(701), instruments: createDefaultPhysicalGraph(701).instruments.map(instrument => ({ ...instrument, pitchCents: 6000 })) } :
      profile === 'identity64' ? { version: 1, revision: 1, instruments: [{ id: 'identity-crossing', sourceKind: 'MotionCommitted', gateX: 352, crossingDirection: 'positive', pitchCents: 6000, velocity01: 0.6, role: 'crossing', route: 'local' }] } : createDefaultPhysicalGraph(701), clock = createProcgenPhysicalScoreClock();
  let selectedGraph = graph;
  const engine = createCausalMusicEngine({ getGraph: () => selectedGraph, scoreTimeline: clock }), batches = [], intents = []; let captureError = null;
  try {
    for (let i = 0; i < count; i++) { const lane = 0, x = profile === 'contacts64' ? 79 - i * 3 : profile === 'identity64' ? 351 - i * 2 : profile === 'walls' ? 79 - i * 4 : 39 - i * (motion ? 6 : 1), actor = world._spawn(lane, false); if (!actor) throw new Error('Real actor admission rejected the fixture population.'); Object.assign(actor, { x, y: world.surfaceAt(lane, x), lookRight: true, furthestX: x, scout: false }); actor.setAction(world.actions[State.WALKING]); }
    if (profile === 'controls') {
      const builder = world._spawn(0, false), falling = world._spawn(0, false);
      if (!builder || !falling) throw new Error('Missing physical control actors.');
      Object.assign(builder, { x: 116, y: 72, furthestX: 116, lookRight: true, scout: false });
      builder.setAction(world.actions[State.BUILDING]); builder.frameIndex = 8;
      Object.assign(falling, { x: 184, y: 46, furthestX: 184, lookRight: true, scout: false });
      falling.setAction(world.actions[State.FALLING]);
    }
    const initial = captureProcgenCheckpoint(world), checkpointHash = await hashData(initial);
    world.soundEvents.onBatch.on(batch => { try { if (batch.completeness.status !== 'complete' || batch.completeness.dropped) throw new Error('Fixture has censored physical facts.'); clock.observe(batch, { bpm: 120 }); batches.push(batch); intents.push(...engine.processBatch(batch)); } catch (error) { captureError ||= error; } });
    const stopTick = motion ? 32 : null;
    for (let tick = 0; tick < (motion ? 64 : 240); tick++) {
      if (tick === stopTick) selectedGraph = { version: 1, revision: 2, instruments: [] };
      world.step(); if (captureError) throw captureError;
    }
    if (profile === 'contacts64') {
      const contacts = batches.flatMap(batch => batch.facts.filter(fact => fact.kind === 'ContactResolved' && fact.causeKind === 'wall'));
      const begins = intents.filter(intent => intent.kind === 'begin'), ends = intents.filter(intent => intent.kind === 'end');
      if (contacts.length !== 64 || begins.length !== 64 || ends.length !== 64 ||
          new Set(begins.map(intent => intent.actorId)).size !== count ||
          contacts.some(fact => begins.filter(intent => intent.sourceEventIds.includes(fact.eventId) && intent.actorId === fact.actorId).length !== 1))
        throw new Error('Expected 64 real wall contacts with one source and release each: ' + JSON.stringify([contacts.length, begins.length, ends.length, batches.flatMap(b => b.facts).find(fact => fact.kind === 'ContactResolved')]));
    }
    if (motion && (intents.filter(row=>row.kind==='begin').length !== count || intents.filter(row=>row.kind==='end').length !== count))
      throw new Error('Expected one completed physical voice per actor, observed '+intents.map(x=>x.kind).join(','));
    if (!intents.some(intent => intent.kind === 'begin') || intents.length > 8192 || world.actors.some(actor => actor.failureReason || actor.terminalReason)) throw new Error('The real-world fixture did not retain complete surviving semantic activity.');
    if (profile === 'controls') {
      const sources = intents.filter(intent => intent.kind === 'begin').map(intent => intent.performanceCause);
      for (const [kind, field] of [['MotionCommitted','displacementPixels'],['ContactResolved','stepHeightPixels'],
        ['FlightArcEnded','descentFromPeakPixels'],['TerrainWorkCommitted','changedSolidCells']]) {
        if (!sources.some(source => source?.sourceKind === kind && Number.isFinite(source.values?.[field]?.value)))
          throw new Error('The live control corpus did not measure ' + kind + '.' + field);
      }
    }
    const final = captureProcgenCheckpoint(world), factHash = await hashData(batches, captureBounds), durationSeconds = batches.at(-1).sourceTimeMs / 1000;
    const sourceCanonicalHash = await hashData({ sourceHash, initial, graph, ...(motion ? {stopTick, selectedGraph}:{}), batches, intents, final }, captureBounds);
    const revoice = { version: 1, operation: 'sound-only-revoice', takeId: 'fixture:' + density + ':' + sourceCanonicalHash, takeRevision: 1, sourceCanonicalHash,
      sourceState: 'finalized', nextSequence: null, sourceVersions: causalRuntimeSourceVersions(world, graph.revision), coverage: { status: 'known-covered' },
      boundary: { status: 'captured-initial-state', state: { voices: [], sourceTimeMs: 0 } }, finalBoundaryState: { sourceTimeMs: durationSeconds * 1000, timeline: clock.snapshot() }, intents };
    fixtures.push({ id: 'real-circuit-' + density, density, evidence: 'recorded-committed-world', physicalTakeEvidence: true, sourceHash, checkpointHash, factHash, revoice, fixtureHash: await hashData(revoice), durationSeconds,
      observed: { actors: world.actors.length, distinctSoundingActors: new Set(intents.filter(intent => intent.kind === 'begin').map(intent => intent.actorId)).size, lanes: world.laneCount, begins: intents.filter(intent => intent.kind === 'begin').length, batches: batches.length }, captureProfile: profile, initialConditions: 'authored-actor-poses;production-world-steps', originalCorpus: true, acousticEvidence: false });
    if (profile === 'identity64' && count === 64 && fixtures.at(-1).observed.distinctSoundingActors !== 64) throw new Error('Identity fixture did not record all64distinct real actor births.');
    const bytes = canonicalDataText({ initial, graph, ...(motion ? {stopTick, selectedGraph}:{}), batches, final, sourceHash }, captureBounds).bytes;
    await fs.writeFile(path.join(out, density + '-world-capture.json'), bytes, { flag: 'wx' });
  } finally { engine.dispose(); world.dispose(); }
}
const captureHarness = { path: 'scripts/create-sound-qualification-fixtures.mjs', sha256: createHash('sha256').update(await fs.readFile(fileURLToPath(import.meta.url))).digest('hex'), profile, agent };
const bytes = canonicalDataText({ schema: 'lemmings-real-sound-fixture-corpus/v1', source, captureHarness, fixtures }, { maxBytes: 12 * 1048576, maxNodes: 1048576 }).bytes;
await fs.writeFile(path.join(out, 'fixtures.json'), bytes, { flag: 'wx' });
console.log(JSON.stringify({ path: path.relative(root, path.join(out, 'fixtures.json')), sha256: createHash('sha256').update(bytes).digest('hex'), densities: fixtures.map(value => ({ density: value.density, ...value.observed })), acousticQualification: 'not-performed' }, null, 2));
