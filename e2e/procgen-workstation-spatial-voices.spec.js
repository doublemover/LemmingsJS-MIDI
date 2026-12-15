import { expect, test } from '@playwright/test';
import { MIN_DESKTOP_VIEWPORT } from './helpers/desktopViewports.js';

test('native world spatial routes mirror stereo energy, preserve centered mono and retire each pin @boundary', async ({ page }, info) => {
  await page.goto('/procgen.html?e2e=1&recipe=1&seed=42&lanes=1');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world);
  const cases = await page.evaluate(async () => {
    window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause();
    const [{ createWorldSpatialControl }, { createOriginalAcousticMap }, { createAudioResourceLeases }, { createVoiceSpatialRoute }] =
      await Promise.all(['/js/app/procgen/workstation/WorldSpatialControl.js','/js/midi/content/OriginalAcousticMap.js',
        '/js/app/midi-ui/AudioResourceLeases.js','/js/app/midi-ui/VoiceSpatialRoute.js'].map(path => import(path)));
    const receipt = [];
    for (const channels of [1,2]) for (const mode of ['equal-power-stereo','mono']) for (const offset of [-256,0,256]) {
      const map = createOriginalAcousticMap({ listener: { x:512, y:64 } });
      const control = createWorldSpatialControl({ getCameraPosition: () => { throw new Error('Unexpected camera read'); } });
      control.configure({ ...map, listener: { ...map.listener, panMode:mode, rolloff:0 } });
      control.observe({ worldId:'world',generation:1,tick:1,sourceTimeMs:60,tickDurationMs:20,completeness:{ status:'complete' },
        snapshot:{ terrainRevision:1,actors:[] } });
      const position = { x:512 + offset, y:64 };
      const state = control.state({ voiceId:'fixed',attachment:{ kind:'struck-point' },sourcePosition:position }).state;
      position.x = 9999;
      if (state.sourceWorldPosition.x !== 512 + offset) throw new Error('Borrowed position changed presented state');
      const resources = createAudioResourceLeases(), context = new window.OfflineAudioContext(2,4096,48000);
      let pins = 0;
      const zoneOwner = { pin() { pins++; return { mapId: map.id, mapRevision:map.revision, returns:[], release() { pins--; } }; } };
      const route = createVoiceSpatialRoute({ context, resources, owner:'listener', generation:1, start:0, state, zoneOwner });
      try {
        const source = context.createBufferSource(); source.buffer = context.createBuffer(channels,4096,48000);
        for (let i=0;i<4096;i++) {
          const sample = .2 * Math.sin(2 * Math.PI * 375 * i / 48000);
          source.buffer.getChannelData(0)[i] = sample;
          if (channels === 2) source.buffer.getChannelData(1)[i] = .5 * sample;
        }
        source.connect(route.input); route.output.connect(context.destination); source.start(0);
        const rendered = await context.startRendering();
        const powers = [0,1].map(channel => rendered.getChannelData(channel).subarray(1024).reduce((sum,value) => sum + value*value,0));
        receipt.push({channels,mode,offset,powers,pan:state.pan01,gain:state.gain01});
      } finally {
        const retired = await route.dispose(); await retired.completion;
        if (retired.outcome !== 'complete' || pins || resources.diagnostics().reservations) throw new Error('Incomplete spatial cleanup');
        await resources.dispose().completion;
      }
    }
    return receipt;
  });
  expect(page.viewportSize()).toEqual(MIN_DESKTOP_VIEWPORT);
  for (const channels of [1,2]) {
    const [left,center,right] = cases.filter(row => row.channels === channels && row.mode === 'equal-power-stereo').map(row => row.powers);
    expect(left[0]).toBeGreaterThan(1); expect(right[1]).toBeCloseTo(left[0],5);
    expect(left[1]).toBeLessThan(1e-10); expect(right[0]).toBeLessThan(1e-10);
    if (channels === 1) { expect(center[0]).toBeCloseTo(center[1],6); expect(center[0]+center[1]).toBeCloseTo(left[0],4); }
    else expect(center[0]).toBeCloseTo(4*center[1],5);
    for (const row of cases.filter(entry => entry.channels === channels && entry.mode === 'mono')) {
      expect(row.pan).toBe(0); expect(row.powers[0]).toBeGreaterThan(1); expect(row.powers[0]).toBeCloseTo(row.powers[1],6);
    }
  }
  await info.attach('world-spatial-stereo.json', { body: JSON.stringify(cases), contentType:'application/json' });
});
