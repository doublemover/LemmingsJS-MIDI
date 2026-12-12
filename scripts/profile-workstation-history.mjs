import { chromium, firefox, webkit } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';

const options={};
for (const arg of process.argv.slice(2)) {
  const match=/^--(name|out)=(.+)$/.exec(arg);
  if (!match || options[match[1]]) throw new Error('Use --name and --out.');
  options[match[1]]=match[2];
}
const report={revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),agent:options.name,viewport:MIN_DESKTOP_VIEWPORT,
  scope:'Headless desktop browser history and foreground selection. Count a retained world only on persisted pageshow with matching object identity. No synthetic visibility events.',engines:[]};
const state=page=>page.evaluate(()=>{
  const studio=window.__PROCGEN_STUDIO__, runtime=window.__PROCGEN_LANES__;
  return {marker:window.historyEvidence.marker,events:window.historyEvidence.events,hidden:document.hidden,
    sameWorld:runtime.world===window.historyWorld,tick:runtime.world.tickIndex,revision:studio.getDocumentState().editRevision,
    durable:studio.getPreferenceState().durableRevision,name:studio.getProject().procgen.lanes[0].name,
    recovery:studio.getRecoveryState().state,recoveryTick:studio.getRecoveryState().durableTick,saves:studio.getRecoveryState().snapshot.calls,beat:studio.transport.getState().beat,playing:studio.transport.getState().playing,output:studio.getPlaybackState().enabled,mode:studio.getStartupPlan().mode};
});
await withBoundaryServer(async base=>{
  for (const [engine,type,launch] of [
    ['chromium',chromium,{channel:'chromium',ignoreDefaultArgs:['--disable-back-forward-cache','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']}],
    ['firefox',firefox,{firefoxUserPrefs:{'browser.sessionhistory.max_total_viewers':4,'layers.acceleration.disabled':true,'gfx.webrender.software':true}}],
    ['webkit',webkit,{}]
  ]) {
    const row={engine,errors:[]}; report.engines.push(row);let browser;
    try {
      browser=await type.launch({headless:true,...launch});row.version=browser.version();
      const ctx=await browser.newContext({viewport:MIN_DESKTOP_VIEWPORT,permissions:[]});
      const page=await ctx.newPage();page.setDefaultTimeout(90000);
      let phase='boot';
      row.jobs={};
      page.on('requestfailed',r=>{if (r.url().includes('BackgroundJobWorker')) (row.interruptedRequests??=[]).push({phase,reason:r.failure()?.errorText});});
      page.on('worker',worker=>{
        if (worker.url().includes('BackgroundJobWorker')) row.jobs[phase]=(row.jobs[phase]||0)+1;
      });
      page.on('pageerror',e=>row.errors.push(phase+' '+e.message.slice(0,256)));
      await page.addInitScript(()=>{
        window.historyEvidence={marker:crypto.randomUUID?.()??(performance.timeOrigin+':'+Math.random()),events:[]};
        for (const type of ['pagehide','pageshow','visibilitychange','freeze','resume']) window.addEventListener(type,e=>{
          if (window.historyEvidence.events.length<64) window.historyEvidence.events.push({type,hidden:document.hidden,persisted:e.persisted??null});
        },true);
      });
      const ready=()=>page.waitForFunction(()=>window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.workstationEnabled);
      await page.goto(base+'/procgen.html?e2e=1');await ready();
      await page.evaluate(()=>{
        const studio=window.__PROCGEN_STUDIO__, runtime=window.__PROCGEN_LANES__;
        studio.transport.pause();runtime.pause();window.historyWorld=runtime.world;
        studio.transport.seek(3.75);
        studio.dispatch({type:'procgen/lane',laneId:'lane-1',patch:{name:'History revision'}});
      });
      await page.waitForFunction(()=>{ const studio=window.__PROCGEN_STUDIO__,s=studio.getPreferenceState();return !s.active && s.durableRevision===studio.getDocumentState().editRevision; });
      await page.evaluate(()=>window.__PROCGEN_STUDIO__.recover());
      row.before=await state(page);
      if (engine==='chromium') {
        const session=await ctx.newCDPSession(page);
        await session.send('Emulation.setFocusEmulationEnabled',{enabled:false});
      }
      phase='switch';const second=await ctx.newPage();await second.bringToFront();
      await page.waitForFunction(()=>document.hidden,null,{timeout:2000,polling:100}).catch(()=>{});
      row.background=await state(page);await page.bringToFront();await second.close();
      await page.waitForFunction(()=>!document.hidden);
      await page.waitForFunction(()=>{const studio=window.__PROCGEN_STUDIO__,s=studio.getPreferenceState();return !s.active && !s.suspended && studio.getRecoveryState().state==='saved';});
      row.foreground=await state(page);
      phase='leaving';await page.goto(base+'/fileformat.txt');phase='returning';await page.goBack({waitUntil:'commit'});await ready();
      await page.waitForFunction(()=>window.__PROCGEN_STUDIO__.getProject().procgen.lanes[0].name==='History revision');
      row.returned=await state(page);
      const {before,background,foreground,returned}=row;
      const persisted=returned.events.some(e=>e.type==='pageshow' && e.persisted);
      row.navigation=persisted?'persisted':'cold';
      row.focusTransition=background.hidden && !foreground.hidden?'observed':'unobserved';
      row.checks={
        stablePausedWorld:[background,foreground].every(s=>s.sameWorld && s.tick===before.tick && s.revision===before.revision),
        positionPreserved:!persisted || returned.beat===before.beat,
        noAutoplay:[before,background,foreground,returned].every(s=>!s.output && !s.playing),
        sameSavedEdit:before.revision===before.durable && returned.name===before.name && before.name==='History revision',
        consistentOwnership:persisted?returned.sameWorld && before.marker===returned.marker && returned.revision===before.revision && returned.tick===before.tick:
          !returned.sameWorld && before.marker!==returned.marker && returned.mode==='previous-setup'
      };
      await ctx.close();
    } catch(e) { row.errors.push(e.message.slice(0,500)); }
    finally { await browser?.close(); }
  }
});
await writeFile(options.out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
for (const r of report.engines) {
  console.log(r.engine,r.navigation,r.focusTransition,r.checks,r.errors);
  if (!r.checks || r.errors.length || !Object.values(r.checks).every(Boolean)) process.exitCode=1;
}
