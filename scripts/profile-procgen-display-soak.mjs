import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const match = /^--(name|output|seconds)=(.+)$/.exec(arg);
  if (!match || options[match[1]]) throw new Error('Expected --name, --output and optional --seconds');
  options[match[1]] = match[2];
}
const seconds = Number(options.seconds ?? 600);
if (!options.output || !Number.isInteger(seconds) || seconds < 5 || seconds > 3600) throw new RangeError('Provide an output path and 5–3600 seconds.');
const report = { schema:'procgen-display-soak/v1', agent:options.name, seconds, started:new Date().toISOString(),
  source:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),viewport:MIN_DESKTOP_VIEWPORT,
  scope:'Concurrent paused desktop and retained hidden BFCache realm with requested cache lifetime of 4200 seconds. DOM counters and JS heap after forced GC. No background execution or live audio inference.',
  samples:[], errors:[] };
await withBoundaryServer(async origin => {
  const browser = await chromium.launch({channel:'chromium',headless:true,args:['--enable-features=BackForwardCacheTimeToLiveControl:time_to_live_seconds/4200'],ignoreDefaultArgs:['--disable-back-forward-cache']});
  report.browser = browser.version();
  const open = async () => {
    const page = await browser.newPage({viewport:MIN_DESKTOP_VIEWPORT});
    page.on('pageerror',error=>report.errors.push(error.message.slice(0,256)));
    await page.goto(origin+'/procgen.html?e2e=1&recipe=1&seed=42&lanes=8');
    await page.waitForFunction(()=>window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.workstationEnabled);
    await page.evaluate(()=>{
      const studio = window.__PROCGEN_STUDIO__, runtime = window.__PROCGEN_LANES__;
      studio.transport.pause(); runtime.pause();
      window.displayHistory = {marker:crypto.randomUUID(),events:[]};
      for (const type of ['pagehide','visibilitychange','pageshow']) {
        window.addEventListener(type,event=>{
          const d=studio.getDisplayDiagnostics();
          window.displayHistory.events.push({type, hidden:document.hidden, persisted:event.persisted ?? null, tick:runtime.world.tickIndex,
            totalFrames:d.totalFrames, pending:d.pendingTimers+d.pendingFrames, time:Date.now()});
        });
      }
    });
    const session = await page.context().newCDPSession(page);
    return {page,session};
  };
  const capture = async ({page,session}) => {
    await session.send('HeapProfiler.collectGarbage');
    const {usedSize} = await session.send('Runtime.getHeapUsage');
    const counters = await session.send('Memory.getDOMCounters');
    const state = await page.evaluate(()=>{
      const studio=window.__PROCGEN_STUDIO__, runtime=window.__PROCGEN_LANES__, display=studio.getDisplayDiagnostics();
      return {history:window.displayHistory,tick:runtime.world.tickIndex,playing:studio.transport.getState().playing,
        enabled:studio.getPlaybackState().enabled,lanes:runtime.world.laneCount,accountedBytes:studio.getResourceDiagnostics()?.accountedBytes,
        display, effects:runtime.renderer.actorEffects.getDiagnostics() };
    });
    return {time:Date.now(),usedSize,...counters,...state};
  };
  try {
    const [idle,retained] = await Promise.all([open(),open()]);
    await wait(3000);
    report.before=await capture(retained);
    await retained.page.goto('about:blank');
    const started=performance.now();
    for (let i=0;i<=10;i++) {
      await wait(Math.max(0,started+seconds*100*i-performance.now()));
      report.samples.push(await capture(idle));
    }
    await retained.page.goBack({waitUntil:'commit'});
    await retained.page.waitForFunction(()=>window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.workstationEnabled);
    await wait(1000); report.after=await capture(retained);
    const {before,after,samples}=report;
    const hide=after.history?.events.find(e=>e.hidden && e.type==='visibilitychange');
    const show=after.history?.events.find(e=>e.type==='pageshow' && e.persisted);
    const foreground=after.history?.events.find(e=>!e.hidden && e.type==='visibilitychange');
    report.checks={
      retained:!!show && before.history.marker===after.history?.marker,
      hidden:!!hide && !!foreground && foreground.time-hide.time>=seconds*1000,
      suspended:hide?.pending===0 && hide.totalFrames===foreground?.totalFrames,
      stable:before.tick===after.tick && samples.every(row=>row.tick===samples[0].tick && row.history.marker===samples[0].history.marker),
      paused:[...samples,before,after].every(row=>row.lanes===8 && !row.playing && !row.enabled && row.display.surfaces.every(s=>!s.errors)),
      bounded:samples.every(row=>row.display.measuredFrames<=row.display.sampleCapacity && row.display.registered===samples[0].display.registered &&
        row.jsEventListeners<=samples[0].jsEventListeners+4 && row.usedSize<=samples[0].usedSize+4*1048576 && row.accountedBytes<=samples[0].accountedBytes+1048576),
      idleFrames:samples.at(-1).display.totalFrames-samples[0].display.totalFrames<=2,
      errors:report.errors.length===0
    };
  } finally { await browser.close(); }
});
report.qualified=seconds>=600 && Object.values(report.checks).every(Boolean);
await writeFile(options.output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(report.checks));
if (!Object.values(report.checks).every(Boolean)) process.exitCode=1;
