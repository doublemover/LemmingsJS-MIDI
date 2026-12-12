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
  const found = /^--(name|out)=(.+)$/.exec(arg);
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
    let denied=null;
    try { await run(Array(32).fill(36),64,true,0,true); } catch(error) { if (error.code !== 'intent-voice-capacity') throw error; denied=error.message; }
    if (!denied) throw new Error('Missing 32-actor refusal '+denied);
    kits.push({variant,kitHash:built.kitHash,contentHash:built.contentHash,exact:dispositions.filter(d=>d==='authored-prepared-source').length,
      approximations:dispositions.filter(d=>d==='named-approximation').length,voices,chokes,overload32:denied});
  } finally {
    await copy.release().completion;await set.discard().completion;for (const pin of pins) pin.release();
    if (resources.diagnostics().reservations) throw new Error('Retained PCM leases');
    await resources.dispose().completion;
  }
}
await writeFile(options.out,JSON.stringify({schema:'circuit-workshop-qualification/v1',agent:options.name,
  scope:'Prepared kit through owned causal renderer at 48 kHz. Synthetic authored notes. Instrument artifact inventory hash only. No live or listening qualification.',
  applicationBuildId,engineHash:descriptor.artifactHash,kits},null,2)+'\n',{flag:'wx'});
console.log({kits:kits.length,renders:kits.reduce((sum,k)=>sum+k.voices.length*3+k.chokes.length,0)});
