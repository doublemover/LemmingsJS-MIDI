import { PROCGEN_DRUM_SCHEMES, createProcgenDrumMappings } from '../js/midi/project/ProcgenDrumSchemes.js';
import { loadProcgenMasks } from './bench-procgen-lanes.js';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { LemmingStateType } from '../js/lemmings/LemmingStateType.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import assert from 'node:assert/strict';
import { computeOwnedSourceBank } from '../js/app/resources/OwnedSourceBankComputation.js';
import { OwnedSampleKernel } from '../js/app/midi-ui/worklet/OwnedSampleProcessor.js';
import { BEGIN, CANCEL, CANCELLED, REJECTED, APPLIED, RECEIPT_WIDTH } from '../js/app/midi-ui/worklet/OwnedSineProcessor.js';
import { SAMPLE_LAYOUT } from '../js/app/midi-ui/OwnedSourceLayout.js';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { collectInstrumentArtifactProfiles } from './InstrumentArtifactClosure.js';
import { computeInstrumentArtifacts } from '../js/runtime/InstrumentArtifactManifest.js';
import { hashData } from '../js/core/CanonicalData.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { buildCircuitWorkshop } from '../js/app/resources/CircuitWorkshopBuilder.js';
import { CIRCUIT_WORKSHOP_VARIANTS } from '../js/midi/content/CircuitWorkshopProfile.js';
import { validateDrumKitDefinition, resolveDrumKitStrike } from '../js/midi/content/DrumKitDefinition.js';
import { prepareSoundContentPack } from '../js/midi/content/SoundContentPack.js';
import { createAudioResourceLeases } from '../js/app/midi-ui/AudioResourceLeases.js';
import { prepareOwnedPcmSet } from '../js/app/midi-ui/OwnedPcmSet.js';
import { createAuthoredNoteQualificationFixture } from '../js/midi/qualification/SoundQualificationPlan.js';
import { planCausalSourceRender, renderCausalOwnedTake } from '../js/app/midi-ui/CausalOwnedRender.js';
import { decodeQualificationFloatWav } from '../js/midi/qualification/SoundQualificationWav.js';
import { measureSoundRender } from '../js/midi/qualification/SoundRenderAnalysis.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const found = /^--(name|out|scope)=(.+)$/.exec(arg);
  if (!found || options[found[1]]) throw new Error('Use --name and --out.');
  options[found[1]] = found[2];
}
const rootDir = fileURLToPath(new URL('../',import.meta.url)), profiles = await collectInstrumentArtifactProfiles({ rootDir });
const artifacts = await computeInstrumentArtifacts(profiles.files,profiles.profiles), descriptors=await describeNativeInstrumentEngines(artifacts);
const descriptor=descriptors.find(row=>row.engineId==='worklet-sample'),applicationBuildId=await hashData(artifacts);
const yieldControl=async()=>{}, sampleRate=48000, kits=[];
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function pinSource({bytes,sha256}) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length),frames=view.getUint32(40,true)/2;
  if (digest(bytes)!==sha256 || view.getUint32(24,true)!==sampleRate || view.getUint16(22,true)!==1 || view.getUint16(34,true)!==16 ||
      bytes.length!==44+frames*2) throw new Error('Expected an immutable generated mono PCM16 region');
  const plane=Float32Array.from({length:frames},(_,i)=>view.getInt16(44+i*2,true)/32768);
  const ref={contentHash:sha256,kind:'sample',frames,channels:1,sourceSampleRate:sampleRate};
  const variant={contentHash:sha256,frames,channels:1,targetSampleRate:sampleRate,decoderVersion:'circuit-generated-pcm16-v1'};
  const buffer={length:frames,sampleRate,numberOfChannels:1,getChannelData:()=>plane};
  const retain=()=>{let active=true;return {ref,variant,buffer,isActive:()=>active,retain,release(){if (!active) return false;active=false;return true;}};};
  return retain();
}
// Stagger real starting action phases across 32 lanes. Preserve the
// production work facts, source times and causal identities through rendering.
async function workContacts() {
  const graph = { version: 1, revision: 1, instruments: [{ id: 'strikes', sourceKind: 'TerrainWorkCommitted',
    operationKind: 'build', pitchCents: 6000, velocity01: .48, role: 'physical', route: 'local' }] };
  const world = new ProcgenLaneWorld({ masks: await loadProcgenMasks(), seed: 42, laneCount: 32, maxActors: 32, assists: false });
  const engine = createCausalMusicEngine({ getGraph: () => graph, traceLimit: 0 });
  const intents = [];
  let failure;
  try {
    world.actors.forEach((actor, i) => {
      actor.setAction(world.actions[LemmingStateType.BUILDING]);
      actor.frameIndex = (8 + i % 16) % 16;
    });
    world.soundEvents.onBatch.on(batch => {
      try {
        const facts = batch.facts.filter(row => row.kind === 'TerrainWorkCommitted' && row.operationKind === 'build');
        const rows = engine.processBatch(batch), starts = rows.filter(row => row.kind === 'begin');
        assert.equal(starts.length, facts.length);
        for (const row of starts) assert.ok(facts.some(fact => fact.actorId === row.actorId && row.sourceEventIds.includes(fact.eventId)));
        intents.push(...rows);
      } catch (error) { failure ??= error; }
    });
    for (let tick = 0; tick < 32; ++tick) world.step();
    world.dispose();
    if (failure) throw failure;
    const starts = intents.filter(row => row.kind === 'begin');
    assert.equal(new Set(starts.map(row => row.actorId)).size, 32);
    assert.equal(starts.length, intents.filter(row => row.kind === 'end').length);
    assert.ok(new Set(starts.map(row => row.scoreTime.sourceTimeMs)).size >= 16);
    return { intents, digest: await hashData(intents), starts: starts.length };
  } finally { world.dispose(); engine.dispose(); }
}
if (options.scope && options.scope !== 'ownership') throw new Error('The only reduced scope is ownership.');
const contacts = options.scope ? null : await workContacts();
const bank = await computeOwnedSourceBank('sample-read-v1', { yieldControl });
function checkOwnership(plan, pcm) {
  const kernel = new OwnedSampleKernel(sampleRate, pcm, plan.patch, plan.renderVoices, bank);
  const events = plan.events.filter(event => event.kind === 'begin');
  assert.equal(events.length, 4);
  const commands = events.map(({ voice, values }, i) => {
    const packet = new Float64Array(SAMPLE_LAYOUT.width);
    Object.assign(packet, values);
    packet[0] = i === 3 ? 2 : 1;
    packet[1] = i === 3 ? 512 : 0;
    packet[2] = i + 1; packet[3] = BEGIN; packet[4] = voice.slot; packet[5] = voice.token;
    packet[16] = 96000; packet[17] = 1;
    assert.ok(kernel.setLaneIdentity(voice.slot, voice.token, plan.sourceLaneTokens.get(voice.laneId)));
    return packet;
  });
  const cancel = new Float64Array(SAMPLE_LAYOUT.width);
  cancel.set([2, 256, 5, CANCEL, -1]); cancel[17] = 1;
  for (const packet of [...commands, cancel]) kernel.accept(packet, 1);
  const render = frames => {
    const left = new Float32Array(frames), right = new Float32Array(frames);
    kernel.render(left, right, kernel.lastFrame);
    assert.ok(left.every(Number.isFinite) && right.every(Number.isFinite));
    return left;
  };
  const samples = render(1024), playing = kernel.source.inspect().voices;
  assert.equal(playing.length, 3);
  const receipts = Array.from({ length: kernel.receiptCount }, (_, index) => kernel.receipts.slice(index * RECEIPT_WIDTH, (index + 1) * RECEIPT_WIDTH));
  assert.equal(receipts.filter(row => row[0] === REJECTED).length, 0);
  assert.ok(receipts.some(row => row[0] === CANCELLED && row[1] === 4));
  assert.ok(!receipts.some(row => row[0] === APPLIED && row[1] === 4));
  assert.ok(samples.some(sample => sample !== 0));
  const parents = playing.map(row => {
    const event = events.find(event => event.voice.slot === row.slot);
    assert.equal(row.componentCount, event.voice.samplePlan.articulation.componentCount);
    assert.equal(row.token, event.voice.token);
    assert.equal(row.epoch, 1);
    return { onset: event.voice.begin.onsetId, gesture: event.voice.begin.sampleGesture,
      components: row.componentCount, token: row.token, slot: row.slot, hash: row.assetHash };
  });
  kernel.panicPending = true; render(512);
  assert.equal(kernel.source.inspect().voices.length, 0);
  assert.equal(kernel.queueLength, 0);
  assert.ok(render(512).every(sample => sample === 0));
  return { parents, canceled: events[3].voice.begin.sampleGesture, canceledBeforeOnset: true, postPanicSilentFrames: 512 };
}
for (const variant of Object.keys(CIRCUIT_WORKSHOP_VARIANTS)) {
  const built=await buildCircuitWorkshop({variant},{descriptors,applicationBuildId,yieldControl,estimatedPeakBytes:128*1048576});
  const kit=validateDrumKitDefinition(built.kit),prepared=await prepareSoundContentPack(built.pack,{engineDescriptors:descriptors});
  const definition=prepared.patches[0].archivedDefinition,resources=createAudioResourceLeases(),pins=built.assets.filter(a=>a.path.endsWith('.wav')).map(pinSource);
  const set=await prepareOwnedPcmSet(pins,{resources,owner:'circuit-qualification'}),copy=await set.copyForProcessor();
  const strike=(gmNote,instanceId='main')=>resolveDrumKitStrike(kit,{gmNote,instanceId,intensity01:1});
  const dispositions=Array.from({length:128},(_,i)=>strike(i).localDisposition);
  const run=async (notes,velocity=110,independent=false,step=0,planOnly=false)=>{
    const fixture=await createAuthoredNoteQualificationFixture({note:notes[0],velocity,gateSeconds:1,voices:notes.length});
    const revoice=structuredClone(fixture.revoice);
    for (const intent of revoice.intents) {
      const {sampleGesture,sampleKitId,pitchCents}=strike(notes[intent.actorId],independent?'kit-'+intent.actorId:'main');
      intent.sampleGesture=sampleGesture;intent.sampleKitId=sampleKitId;intent.pitch.cents=pitchCents;
      intent.scoreTime.sourceTimeMs+=step*intent.actorId;
    }
    revoice.sourceCanonicalHash=await hashData(revoice.intents);
    const input={definition,descriptor,revoice,sampleRate,applicationBuildId,pcm:copy.payload,startSeconds:0,endSeconds:1.3,tail:{mode:'exact-crop'}};
    if (planOnly) return planCausalSourceRender(input);
    const output=await renderCausalOwnedTake(input,{yieldControl});
    const file=output.files.find(f=>f.name==='master'), {planes}=decodeQualificationFloatWav(file.bytes);
    const {peak,rms,clippedSamples,nonfiniteSamples,spectralCentroidHz,decay60Seconds}=measureSoundRender(planes,sampleRate);
    if (!(rms>0) || clippedSamples || nonfiniteSamples) throw new Error('Silent, invalid or clipped '+variant+' '+notes.join(','));
    return {velocity,peak,rms,spectralCentroidHz,decay60Seconds,pcmHash:digest(new Uint8Array(planes[0].buffer))};
  };
  try {
    const ownership = checkOwnership(await run([36,38,46,39],127,false,0,true), copy.payload);
    const coincidence = await run([36,38,46],127);
    const overlappingToms = await run([41,43,45,47,48,50],110,false,8);
    if (options.scope) {
      kits.push({ variant, kitHash: built.kitHash, contentHash: built.contentHash, ownership, coincidence, overlappingToms });
      continue;
    }
    const voices=[];
    for (const voice of kit.voices) {
      const levels=[];
      for (const velocity of [24,64,110]) levels.push(await run([voice.gmNote],velocity));
      if (!(levels[0].rms<levels[1].rms && levels[1].rms<levels[2].rms)) throw new Error('Collapsed velocity response '+voice.id);
      voices.push({id:voice.id,note:voice.gmNote,assetHash:voice.assetHash,levels});
    }
    const chokes=[];
    for (const independent of [false,true]) for (const spacingMs of [0,25]) {
      const plan=await run([46,42],100,independent,spacingMs,true), cut=[...plan.voices.values()].filter(v=>v.chokeFrame!=null);
      if (cut.length!==(independent?0:1)) throw new Error('Hat choke escaped its kit');
      chokes.push({independent,spacingMs,cutFrames:cut.map(v=>v.chokeFrame),render:await run([46,42],100,independent,spacingMs)});
    }
    const legacy = PROCGEN_DRUM_SCHEMES.map(scheme => {
      const mappings = [...createProcgenDrumMappings(scheme).values()];
      const notes = [...new Set(mappings.flatMap(row => row.notes ?? [row.note]))];
      return { id: scheme.id, actions: mappings.length, notes: notes.map(note => {
        const row = strike(note);
        assert.equal(row.gmFallbackNote, note);
        return { note, voice: row.voiceId, disposition: row.localDisposition };
      }) };
    });
    const fixture = await createAuthoredNoteQualificationFixture({ note: 36, velocity: 60, gateSeconds: 2 });
    const intents = contacts.intents.map(intent => {
      const note = [36,38,41,43,45,47,48,50,42,46,39,37][intent.actorId % 12];
      const { sampleGesture, sampleKitId, pitchCents } = strike(note, 'work-' + intent.actorId);
      return { ...intent, sampleGesture, sampleKitId, pitch: { ...intent.pitch, cents: pitchCents } };
    });
    const revoice = { ...fixture.revoice, sourceVersions: { fixture: 'builder-work-v1' }, takeId: 'work:' + contacts.digest,
      intents, sourceCanonicalHash: await hashData(intents) };
    const input = { definition, descriptor, revoice, sampleRate, applicationBuildId, pcm: copy.payload, startSeconds: 0, endSeconds: 3, tail: { mode: 'exact-crop' } };
    const plan = await planCausalSourceRender(input);
    assert.equal(plan.capturedBegins, contacts.starts);
    assert.equal(plan.capturedEnds, contacts.starts);
    assert.ok(plan.peakVoices > 1 && plan.peakVoices <= 16);
    const output = await renderCausalOwnedTake(input, { yieldControl });
    const { planes } = decodeQualificationFloatWav(output.files.find(row => row.name === 'master').bytes);
    const { rms, peak, clippedSamples, nonfiniteSamples } = measureSoundRender(planes, sampleRate);
    assert.ok(rms > 0 && !clippedSamples && !nonfiniteSamples && peak < 1);
    const first = Math.round(intents[0].scoreTime.sourceTimeMs * sampleRate / 1000);
    assert.ok(planes.every(plane => plane.subarray(0, first).every(value => value === 0) && plane.subarray(-128).every(value => value === 0)));
    const work = { actors: 32, onsets: contacts.starts, ends: plan.capturedEnds, physicalIntentHash: contacts.digest, peakVoices: plan.peakVoices,
      first, rms, peak, clippedSamples, nonfiniteSamples, pcmHash: digest(new Uint8Array(planes[0].buffer)) };
    let denied=null;
    try { await run(Array(32).fill(36),64,true,0,true); } catch(error) { if (error.code !== 'intent-voice-capacity') throw error; denied=error.message; }
    if (!denied) throw new Error('Missing 32-actor refusal '+denied);
    kits.push({variant,ownership,coincidence,overlappingToms,kitHash:built.kitHash,contentHash:built.contentHash,exact:dispositions.filter(d=>d==='authored-prepared-source').length,
      approximations:dispositions.filter(d=>d==='named-approximation').length,voices,chokes,legacy,work,overload32:denied});
  } finally {
    await copy.release().completion;await set.discard().completion;for (const pin of pins) pin.release();
    if (resources.diagnostics().reservations) throw new Error('Retained PCM leases');
    await resources.dispose().completion;
  }
}
await writeFile(options.out,JSON.stringify({schema:'circuit-workshop-qualification/v1',agent:options.name,
  scope:options.scope ? 'Prepared 48 kHz Circuit kits. Maximum coincidence, overlapping toms, pre-onset cancellation in the sample kernel and Panic. No hardware or listening measurement.' : 'Prepared kit through owned causal renderer at 48 kHz. Single hits and 32 physical builders revoiced by actor. Instrument artifact inventory hash only. No live or listening qualification.',
  applicationBuildId,engineHash:descriptor.artifactHash,kits},null,2)+'\n',{flag:'wx'});
console.log({kits:kits.length,renders:kits.reduce((sum,k)=>sum+2+(k.voices ? k.voices.length*3+k.chokes.length+1 : 0),0)});
