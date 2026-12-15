import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createWorldSpatialControl } from '../js/app/procgen/workstation/WorldSpatialControl.js';
import { createOriginalAcousticMap, createOriginalAcousticZone } from '../js/midi/content/OriginalAcousticMap.js';
import { validateSpatialAttachment } from '../js/midi/content/SpatialState.js';

const options = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Use --name=NAME and optionally --out=FILE');
  options[match[1]] = match[2];
}
const sources = ['scripts/qualify-world-spatial.mjs','js/app/procgen/workstation/WorldSpatialControl.js','js/midi/content/AcousticMap.js','js/midi/content/SpatialState.js'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const report = { schema:'spatial-control-observation/v1', agent: options.name, node:process.version, platform:process.platform,
  sourceHashes: Object.fromEntries(await Promise.all(sources.map(async name => [name,hash(await readFile(new URL('../'+name,import.meta.url)))]))),
  scope:'Synthetic actor projections at a declared 20 Hz control cadence using the production control mapper. Costs include actor indexing, bounded terrain queries, blending, validation and freezing. Excludes physics, browser scheduling, DSP and output requests.', cases:[] };
const zones = Array.from({ length:8 },(_,index) => createOriginalAcousticZone({ zoneId: 'region-' + index,
  materialResponseId: ['felt','glass','pipe','clearing'][index%4], priority:index%2,
  worldRegion: { kind:'rectangle', bounds: { x1:index*128, x2:(index+1)*128, y1:0, y2:512 } } }));
const base = createOriginalAcousticMap({ listener: { x:512, y:256 }, zones });
const positions = Array.from({ length:1000 }, (_,actorId) => ({ actorId, x:actorId, y:24 + actorId % 456, laneId:actorId%8 }));
const owners = Array.from({ length:128 }, (_,index) => ({ voiceId:'voice-' + index, actorId:index*7, attachment:validateSpatialAttachment({kind:'actor'}) }));
for (const mode of ['fixed-world','selected-actor','camera-follow']) for (const voices of [1,32,128]) {
  let camera, reads = 0, cameraReads = 0;
  const mapper = createWorldSpatialControl({ getCameraPosition: () => { cameraReads++; return camera; }, hasSolidAt: (x,y) => { reads++; return x >= 448 && x < 480 && y >= 64; } });
  const listener = { ...base.listener, mode, ...(mode === 'selected-actor' ? { actorId:999 } : {}) };
  mapper.configure({ ...base, listener, occlusion:{ ...base.occlusion, enabled:true } });
  const times = [], visits = new Set(); let maximumReads = 0, maximumCells = 0, maximumOverlap = 0;
  for (let tick=1;tick<=160;tick++) {
    const actors = positions.map(actor => ({ ...actor, x:(actor.x + tick*9) % 1024 }));
    camera = { x:tick*5, y:140 }; reads = 0;
    const batch = { worldId:'projection',generation:1,tick,sourceTimeMs:tick*50,tickDurationMs:50,completeness:{status:'complete'},
      snapshot:{actors,terrainRevision:Math.floor(tick/20)} };
    const started = performance.now(), states = [];
    assert.ok(mapper.observe(batch)); assert.ok(mapper.due());
    for (let i=0;i<voices;i++) states.push(mapper.state(owners[i]).state);
    times.push(performance.now()-started);
    const diagnostics = mapper.diagnostics();
    assert.equal(diagnostics.actorCount,1000); assert.ok(voices <= diagnostics.maximumVoices);
    maximumReads = Math.max(maximumReads,reads); maximumCells = Math.max(maximumCells,diagnostics.cachedOcclusionCells);
    for (const state of states) {
      assert.equal(state.sourceTick,tick);
      assert.equal(state.listenerWorldPosition.x,mode === 'fixed-world' ? 512 : mode === 'selected-actor' ? actors[999].x : camera.x);
      assert.ok(Math.abs(state.dryRemainder01 + state.memberships.reduce((sum,row) => sum + row.blend01,0) - 1) < 1e-8);
      for (const member of state.memberships) visits.add(member.zoneId);
      maximumOverlap = Math.max(maximumOverlap,state.memberships.length);
    }
  }
  assert.equal(visits.size,8); assert.ok(maximumReads <= voices * 16); assert.ok(maximumCells <= 4096);
  assert.equal(cameraReads,mode === 'camera-follow' ? 160 : 0);
  mapper.reset(); assert.equal(mapper.diagnostics().cachedOcclusionCells,0);
  times.sort((a,b)=>a-b);
  report.cases.push({mode, voices, totalActors:1000, ticks:times.length, visitedZones:visits.size, maximumOverlap, maximumReads,
    maximumCells, cameraReads, p50Ms:times[79],p95Ms:times[151],p99Ms:times[158],maximumMs:times.at(-1), overBudget:times.filter(ms=>ms>50).length});
}
const json = JSON.stringify(report,null,2) + '\n';
if (options.out) await writeFile(options.out,json,{flag:'wx'}); else process.stdout.write(json);
