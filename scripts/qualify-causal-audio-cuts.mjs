import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { collectInstrumentArtifactProfiles } from './InstrumentArtifactClosure.js';
import { computeInstrumentArtifacts } from '../js/runtime/InstrumentArtifactManifest.js';
import { hashData } from '../js/core/CanonicalData.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { CAUSAL_RENDER_SOURCES } from '../js/app/midi-ui/CausalTakeAudioRender.js';
import { renderCausalOwnedTake } from '../js/app/midi-ui/CausalOwnedRender.js';
import { createQuarryEcho } from '../js/midi/content/DubQuarryRack.js';
import { decodeQualificationFloatWav } from '../js/midi/qualification/SoundQualificationWav.js';

const args={};
for (const arg of process.argv.slice(2)) {
  const m=/^--(name|out)=(.+)$/.exec(arg);if (!m||args[m[1]]) throw new Error('Choose --name and --out.');
  args[m[1]]=m[2];
}
const rootDir=fileURLToPath(new URL('../',import.meta.url)),profiles=await collectInstrumentArtifactProfiles({rootDir});
const artifacts=await computeInstrumentArtifacts(profiles.files,profiles.profiles),descriptors=await describeNativeInstrumentEngines(artifacts);
const intents=[];
for (const [lane,kind,time,expression] of [[0,'begin',50],[1,'begin',70],[0,'update',120,{pressure01:0.41,pan01:0.4}],[1,'update',160,{pressure01:0.79,pan01:-0.3}],[0,'end',240],[1,'end',300]]) {
  const id=intents.length+1;
  intents.push({version:1,kind,worldId:'control',generation:1,laneId:lane,actorId:lane+1,voiceId:'actor-'+lane,onsetId:'onset-'+lane,
    intentId:'intent-'+id,sourceEventIds:['control-'+id],pitch:{cents:6000,referenceHz:440},velocity01:0.5,expression:expression||{},
    scoreTime:{sourceTimeMs:time,subTick:0,simTick:id}});
}
const revoice={version:1,operation:'sound-only-revoice',takeId:'cut-control',takeRevision:1,sourceCanonicalHash:await hashData(intents),
  sourceState:'finalized',nextSequence:null,sourceVersions:{physical:1,intent:1},coverage:{status:'known-covered'},
  boundary:{status:'captured-initial-state',state:{voices:[],sourceTimeMs:0}},finalBoundaryState:{sourceTimeMs:750},intents,
  laneRouting:{schema:'lemmings-captured-lane-routing/v1',covered:true,initial:[{id:'a',sourceIndex:0},{id:'b',sourceIndex:1}],changes:[]}};
const cases=[],yieldControl=async()=>{},digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const decode=file=>decodeQualificationFloatWav(file.bytes);
const render=input=>renderCausalOwnedTake(input,{yieldControl});
for (const source of CAUSAL_RENDER_SOURCES.filter(s=>s.id.startsWith('worklet-'))) {
  const descriptor=descriptors.find(d=>d.engineId===source.id);
  const definition=structuredClone(source.definition);
  Object.assign(definition.parameters,{attackSeconds:0.01,releaseSeconds:0.05});
  for (const sampleRate of [44100,48000,96000]) {
    const input={definition,descriptor,revoice,sampleRate,startSeconds:0,endSeconds:0.75,stemLaneIds:['a','b'],
      effectGraph:createQuarryEcho({delaySeconds:0.16,feedback:0.4,send01:0.5}),effectReturnNodeIds:['return']};
    const full=await render(input),decoded=full.files.map(decode),cuts=[];
    if (decoded.length!==4 || decoded.some(d=>d.frames!==sampleRate*0.75||d.sampleRate!==sampleRate)) throw new Error('Missing tap or bad length');
    let maximumSumError=0,silentPeak=0,returnPeak=0,tailPeak=0;
    for (let i=0;i<decoded[0].frames;i++) for (let side=0;side<2;side++) {
      const master=decoded[0].planes[side][i],wet=decoded[3].planes[side][i];
      maximumSumError=Math.max(maximumSumError,Math.abs(master-(decoded[1].planes[side][i]+decoded[2].planes[side][i]+wet)));
      if (i<sampleRate*0.05) silentPeak=Math.max(silentPeak,Math.abs(master));
      if (i>sampleRate*0.45) tailPeak=Math.max(tailPeak,Math.abs(master));
      returnPeak=Math.max(returnPeak,Math.abs(wet));
    }
    if (!(maximumSumError<1e-6 && returnPeak>0 && tailPeak>0 && silentPeak===0)) throw new Error('Bad sum or tail '+JSON.stringify({id:source.id,maximumSumError,silentPeak,returnPeak,tailPeak}));
    for (const [phase,time] of [['attack',0.053],['held',0.153],['release',0.319],['effect-tail',0.459]]) {
      const first=Math.round(time*sampleRate);
      const cut=await render({...input,startSeconds:first/sampleRate,restorationMode:'owned-state-cut'});
      const receipt=cut.manifest.restoration.stateCut;
      if (receipt?.frame!==first || !receipt.effectBytes || !receipt.sourceBytes || cut.files.length!==4) throw new Error('Missing cut receipt');
      for (const [index,file] of cut.files.entries()) {
        const original=full.files[index],expected=original.bytes.subarray(56+8*first,56+8*decoded[0].frames);
        if (file.name!==original.name || file.manifest.frames!==decoded[0].frames-first || digest(expected)!==file.manifest.pcmHash ||
            !Buffer.from(expected).equals(file.bytes.subarray(56,56+expected.length))) throw new Error('State cut PCM disagreement '+[source.id,phase,sampleRate,file.name]);
      }
      cuts.push({phase,first,frames:cut.manifest.frames,stateHash:receipt.stateHash,sourceBytes:receipt.sourceBytes,effectBytes:receipt.effectBytes,matchedFiles:4});
    }
    cases.push({engine:source.id,artifact:descriptor.artifactHash,sampleRate,frames:full.manifest.frames,maximumSumError,silentPeak,returnPeak,tailPeak,
      references:full.files.map(f=>({name:f.name,pcmHash:f.manifest.pcmHash})),cuts});
  }
}
if (cases.length!==12 || await hashData(intents)!==revoice.sourceCanonicalHash) throw new Error('Incomplete inventory or altered source.');
await writeFile(args.out,JSON.stringify({schema:'causal-cut-matrix/v1',agent:args.name,scope:'Synthetic same-pitch two-lane journal. Production owned offline source and echo kernels, float32 master, dry lanes and shared return. Exact WAV PCM range comparison, no native graph serialization or real-time claim.',revoice,cases},null,2)+'\n',{flag:'wx'});
console.log({cases:cases.length,peakError:Math.max(...cases.map(r=>r.maximumSumError))});
