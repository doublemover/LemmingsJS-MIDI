import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { buildBrowserRuntime } from './BrowserRuntimeBuild.js';
import { pauseWorkstationWhenReady } from '../e2e/helpers/workstationReady.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';

const args={};
for (const argument of process.argv.slice(2)) {
  const pair=/^--(name|output|lanes)=(.+)$/.exec(argument);
  if (!pair || args[pair[1]]) throw new Error('Use --name, --output and optional --lanes.');
  args[pair[1]]=pair[2];
}
const lanes=(args.lanes||'8,128,1024').split(',').map(Number);
if (!args.output || new Set(lanes).size!==lanes.length || !lanes.every(n=>[8,128,1024].includes(n))) throw new Error('Choose an explicit report and a supported lane matrix.');
const build=await buildBrowserRuntime({rootDir:fileURLToPath(new URL('../',import.meta.url))});
const report={schema:'procgen-authoritative-delivery/v1',agent:args.name,buildId:build.buildId,timestamp:new Date().toISOString(),
  viewport:MIN_DESKTOP_VIEWPORT,scope:'Worker stepping with a required UI consumer, synthetic 100 ms main-thread stall, no playback or external output.',cases:[]};
async function measure({laneCount,isolated=false}) {
  const studio=window.__PROCGEN_STUDIO__, initial=window.__PROCGEN_LANES__, before=initial.world.tickIndex;
  studio.transport.pause(); initial.pause();
  if (initial.world.laneCount!==laneCount) throw new Error('A different world was loaded.');
  const result={laneCount,initialTick:before,profile:laneCount>128?'balanced-v1':'ensemble-v1',steps:[],batches:0,intents:0,facts:0};
  result.beforeBytes=studio.getResourceDiagnostics().accountedBytes;
  result.scope=isolated?'isolated-worker-benchmark':'workstation-shared-budget';
  result.mainLimitBytes=studio.getResourceDiagnostics().limitBytes;
  const started=performance.now();
  let host=null, standalone=null;
  try {
    const consume=packet=>{
      if (packet.sequence!==result.batches+1 || packet.batch.worldId!==initial.world.worldId) throw new Error('Out-of-order or foreign simulation batch.');
      result.batches++; result.intents+=packet.intents.length; result.facts+=packet.batch.facts.length;
      return {accepted:true};
    };
    if (isolated) {
      const rootPath=new URL('./',location.href).href;
      const [{prepareWorkerProcgenSimulationHost},{createResourceBudget},{captureCausalPerformanceState}]=await Promise.all([
        import(rootPath+'js/app/procgen/ProcgenSimulationHost.js'),import(rootPath+'js/app/resources/ResourceBudget.js'),
        import(rootPath+'js/app/procgen/workstation/CausalPerformanceState.js')]);
      const source=studio.capture('Detached worker benchmark',{resume:false}), clock=studio.transport.getState();
      // Keep the measured live world and source continuation charged. Only
      // this explicit benchmark can opt into the larger aggregate ledger.
      result.profile='dense-v1';
      standalone=createResourceBudget({limitBytes:1024*1048576});
      result.overlapBytes=studio.getResourceDiagnostics().accountedBytes + 64*1048576;
      standalone.reserve({token:result,owner:'retained-application-and-source',category:'checkpoint',bytes:result.overlapBytes,pinned:true});
      result.workerLedgerLimitBytes=standalone.diagnostics().limitBytes;
      host=await prepareWorkerProcgenSimulationHost({resourceBudget:standalone,consume,manifest:{
        schema:'lemmings-authoritative-simulation/v1',ownerId:'benchmark',ownerEpoch:1,documentRevision:1,
        resourceProfile:result.profile,rootPath,checkpoint:source.world,semantic:source.physicalState,timeline:source.physicalTimeline,
        graph:source.project.procgen.physicalGraph,performance:captureCausalPerformanceState(source.project.procgen.lanes,source.project.procgen.actorTimbreLocks),
        bpm:clock.bpm,nominalSpeed:clock.nominalSpeed,playing:true,scoreTimeline:true }});
    } else host=await studio.stageAuthoritativeSimulation({resourceProfile:result.profile,consume});
    result.prepareMs=performance.now()-started; result.preparation=host.diagnostics().preparation;
    const count=32;
    const state=host.state();
    const retry={sequence:1,documentRevision:state.documentRevision,generation:state.generation,intendedTick:before+count+1,
      command:{id:'delivery-retry',kind:'set-release-policy',target:{generation:state.generation},applyAtTick:before+count+1,
        parameters:{spawnBeatTicks:10,spawnSpreadTicks:2}}};
    for (let i=0;i<count;i++) {
      const start=performance.now(), prior=host.diagnostics().mainConsumer.bytesReceived;
      const work=host.advance(1);
      let stallMs=0;
      if (i===8) {
        const from=performance.now();
        while (performance.now()-from<100) { /* Deliberately block the required acknowledgment. */ }
        stallMs=performance.now()-from;
      }
      const {state}=await work;
      const responseMs=performance.now()-start, consumer=host.diagnostics().mainConsumer;
      if (state.tick!==before+i+1 || state.pendingCausalBatches || !state.paused || consumer.frontier!==result.batches ||
          consumer.bytesReceived<=prior || initial.world.tickIndex!==before) throw new Error('Unacknowledged, missing or double-stepped boundary.');
      result.steps.push({tick:state.tick,responseMs,stallMs,deliveryAgeMs:state.deliveryAgeMs,bytes:consumer.bytesReceived-prior});
    }
    // Submit after timing so the replay remains comparable to prior runs.
    const admitted=await host.submit(retry);
    const conflict=structuredClone(retry); conflict.command.parameters.spawnBeatTicks++;
    const refusal=await host.submit(conflict).then(()=>null,error=>error.code);
    const duplicate=await host.submit(structuredClone(retry));
    if (admitted.status!=='queued' || refusal!=='command-retry-conflict' || JSON.stringify(admitted)!==JSON.stringify(duplicate) ||
        host.state().failure) throw new Error('A command conflict corrupted the authoritative retry boundary.');
    result.retry={admitted:admitted.status,refusal,duplicateMatched:true};
    const ordinary=result.steps.filter(s=>!s.stallMs).map(s=>s.responseMs).sort((a,b)=>a-b);
    result.roundTripMs=Object.fromEntries([50,95,99].map(p=>['p'+p,ordinary[Math.ceil(ordinary.length*p/100)-1]]));
    result.consumer=host.diagnostics().mainConsumer; result.worker=host.state();
  } catch (error) { result.failure={code:error.code,message:error.message}; }
  finally {
    if (host) { const retirement=host.dispose(); await retirement.completion; result.retirement=retirement.outcome; }
    result.elapsedMs=performance.now()-started; result.mainPreserved=initial===window.__PROCGEN_LANES__ && before===initial.world.tickIndex && !studio.transport.getState().playing;
    result.budget=studio.getResourceDiagnostics()?.peakAccountedBytes;
    if (standalone) { result.isolatedPeakBytes=standalone.diagnostics().peakAccountedBytes; standalone.release({token:result,owner:'retained-application-and-source'}); result.isolatedResidualBytes=standalone.diagnostics().accountedBytes; }
  }
  return result;
}
await withBoundaryServer(async origin=>{
  const browser=await chromium.launch({headless:true});
  report.browser=browser.version();
  try {
    for (const count of lanes) {
      const page=await browser.newPage({viewport:MIN_DESKTOP_VIEWPORT,permissions:[]});
      try {
        await page.goto(origin+'/dist/browser/'+build.buildId+'/procgen.html?e2e=1&startup=recipe&seed=42&lanes='+count);
        await pauseWorkstationWhenReady(page,{timeout:180000,retryLoading:true});
        const row=await page.evaluate(measure,{laneCount:count}); report.cases.push(row);
        if (count===1024 && row.failure && row.mainPreserved) {
          report.isolated=await page.evaluate(measure,{laneCount:count,isolated:true});
          console.log(JSON.stringify(['separate-ledger',report.isolated.roundTripMs,report.isolated.failure,report.isolated.retirement]));
        }
        console.log(JSON.stringify([count,row.roundTripMs,row.failure,row.retirement]));
      } finally { await page.context().close(); }
    }
  } finally { await browser.close(); }
});
report.complete=report.cases.every(c=>!c.failure && c.mainPreserved && c.retirement==='complete' && c.steps.length===32);
report.isolatedComplete=!!report.isolated && report.isolated.steps.length===32 && report.isolated.retirement==='complete' &&
  report.isolated.mainPreserved && report.isolated.isolatedResidualBytes===0 && !report.isolated.failure;
await writeFile(args.output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
if (!report.complete) process.exitCode=1;
