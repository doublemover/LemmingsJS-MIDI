import { test, expect } from '@playwright/test';
import { pauseWorkstationWhenReady } from './helpers/workstationReady.js';

test('native gesture learning queues one exact physical command and drawer closure disarms it @boundary', async ({page})=>{
  test.setTimeout(90000);
  await page.addInitScript(()=>{
    const protocol='lemmings-native-midi/v1';
    window.WebSocket=class extends window.EventTarget {
      constructor(){
        super(); this.readyState=1; this.bufferedAmount=0;
        queueMicrotask(()=>this.reply({event:'hello',version:1}));
        let serial=0;
        window.sendPhysicalCc=value=>this.reply({session:2,event:'ingress',grant:5,firstSequence:++serial,
          offsets:[0,2],words:[0x40b04a00,value],dispatchable:[1],arrivalMonoUs:[12345],sourceTimestampNs:['978654321012345678']});
      }
      reply(row){ this.dispatchEvent(new window.MessageEvent('message',{data:JSON.stringify({protocol,...row})})); }
      send(raw){
        const {action,requestId}=JSON.parse(raw);
        const receipt={event:'receipt',requestId,session:2};
        if (action==='authorize') this.reply({...receipt,event:'authorized',capabilities:{protocol,backendReady:true,compiledApis:[],selectedApi:0}});
        else if (action==='enumerate') this.reply({...receipt,kind:'endpoints',inventoryEpoch:1,nextCursor:null,
          endpoints:[{endpointToken:7,direction:'input',name:'Fixture keys',groupMask:1}]});
        else if (action==='open') this.reply({...receipt,kind:'opened',grant:5,endpointToken:7,direction:'input',groupMask:1,permissions:0});
        else if (action==='clock') this.reply({...receipt,kind:'clock',domain:'companion-steady-microseconds',nativeMonoUs:Math.round(performance.now()*1000)});
        else this.reply({...receipt,kind:action});
      }
      close(){ this.readyState=3; this.dispatchEvent(new Event('close')); }
    };
  });
  await page.goto('/procgen.html?e2e=1&recipe=1&seed=42&lanes=8');
  await pauseWorkstationWhenReady(page);
  await page.locator('#procgenTab').click();
  const panel=page.locator('#midiNativeConnection');
  await panel.locator('summary').first().click();
  await panel.getByLabel('Local pairing code').fill('playwright-local');
  await panel.getByRole('button',{name:'Pair companion'}).click();
  await panel.getByLabel('Native device',{exact:true}).selectOption('7');
  await panel.getByRole('button',{name:'Grant selected device'}).click();
  await panel.getByRole('button',{name:'Learn next input'}).click();
  await page.evaluate(()=>window.sendPhysicalCc(1));
  const readout=panel.getByLabel('Physical input evidence');
  await expect(readout).toContainText('32-bit carrier, source precision unknown');
  await panel.getByRole('button',{name:'Bind physical command'}).click();
  await page.evaluate(()=>window.sendPhysicalCc(0x80000001));
  await expect(readout).toContainText('Queued');
  const pending=await page.evaluate(()=>{
    const runtime=window.__PROCGEN_LANES__, command=runtime.world.interventionState.pending.at(-1), tick=runtime.world.tickIndex;
    runtime.step(); return { command,tick,value:runtime.world.population.settings.spawnBeatTicks };
  });
  expect(pending.command.origin).toBe('live-controller'); expect(pending.command.applyAtTick).toBe(pending.tick+1);
  expect(pending.value).toBeCloseTo(1+47*0x80000001/0xffffffff,10);
  await page.locator('#procgenTab').click();
  expect(await page.evaluate(()=>{
    window.sendPhysicalCc(42); return window.__PROCGEN_LANES__.world.interventionState.pending.length;
  })).toBe(0);
});
