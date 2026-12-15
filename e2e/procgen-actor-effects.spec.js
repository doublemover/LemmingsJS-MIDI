import { PNG } from 'pngjs';
import { desktopMotionArea, fieldAreaLimit } from './helpers/desktopMotionArea.js';
import { DESKTOP_VIEWPORTS } from './helpers/desktopViewports.js';
import { inspectLane } from './helpers/workstationDock.js';
import { expect, test } from '@playwright/test';

for (const deviceScaleFactor of [1, 2]) test.describe(`actor effect presentation at DPR ${deviceScaleFactor}`, () => {
  test.use({ deviceScaleFactor });
  test('qualified fixture samples affect action art while physical picking and event state stay unchanged', { tag: '@boundary' }, async ({ page, browser }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/procgen.html?e2e=1&seed=42&lanes=8');
    await page.waitForFunction(() => window.__PROCGEN_LANES__?.renderer?.getDisplayState().state === 'ready' && window.__PROCGEN_STUDIO__?.getWorldInspector?.());
    const before = await page.evaluate(() => {
      const api = window.__PROCGEN_LANES__; api.pause(); api.renderer.follow = false; api.renderer.render();
      for (let tick = 0; tick < 512 && !api.renderer.presentation.getSnapshot()?.entities.some(entity => entity.kind === 'actor'); tick++) api.step();
      const target = api.renderer.presentation.getSnapshot().entities.find(entity => entity.kind === 'actor'); window.__effectTarget = target;
      window.__effectState = () => ({ generation: api.world.generation, tick: api.world.tickIndex, terrainRevision: api.world.terrainRevision, sequence: api.world.soundEvents._causalSequence,
        actor: api.world.actors.filter(actor => !actor.removed).map(actor => [actor.id, actor.x, actor.y, actor.frameIndex, actor.action?.actionName]),
        document: window.__PROCGEN_STUDIO__.getDocumentState(), playback: window.__PROCGEN_STUDIO__.getPlaybackState() });
      return window.__effectState();
    });
    const pixels = await page.locator('#gameCanvas').screenshot();
    // Only the presentation clock runs during this synthetic probe. Physics
    // and transport remain paused so each camera uses the same action frame.
    await page.evaluate(() => window.__PROCGEN_LANES__.renderer.motionPolicy.configure({ paused: false }));
    const present = (sequence = 1) => page.evaluate(sequence => {
      const api = window.__PROCGEN_LANES__, renderer = api.renderer, target = window.__effectTarget, actor = renderer.actorVisibility.renderActor(target.actorId), manager = renderer.actorEffects;
      if (!actor) throw new Error('The completed presentation must resolve to its current physical actor.');
      const beforeDistances = [-6, 0, 6].map(dx => actor.getClickDistance(actor.x + dx, actor.y - 5));
      const now = performance.now(), frame = Math.round(now * 48), identity = { worldId: api.world.worldId, generation: api.world.generation, executionEpoch: 'synthetic-render-qualification', contextEpoch: 1, graphRevision: 1, routeRevision: 1 };
      manager.setEpoch({ ...identity, owner: 'synthetic-render-fixture#1' }); manager.setProfile({ version: 1, enabled: true, intensity: 1, smoothingMs: 0, holdMs: 250, decayMs: 1000, bindings: [
        ['x', 'pitch-modulation'], ['y', 'y-modulation'], ['scale', 'amplitude-envelope'], ['inner', 'drive-amount'], ['outer', 'filter-amount'], ['trail', 'delay-tap-envelope']
      ].map(([channel, quantity]) => ({ channel, quantity, effectId: 'synthetic-qualification-source' })) });
      const accepted = manager.ingestAudioDisplaySample({ ...identity, owner: 'synthetic-render-fixture#1', scope: 'actorVoice', actorId: actor.id, voiceId: `fixture-v${actor.id}`, onsetId: `fixture-o${actor.id}`, nodeId: 'synthetic-qualification-source', sequence,
        appliedFrame: frame, windowStartFrame: frame - 128, windowEndFrame: frame, validUntilFrame: frame + 48000,
        quantities: [['pitch-modulation', .75, 'normalized-signed'], ['y-modulation', .4, 'normalized-signed'], ['amplitude-envelope', .8, 'normalized'], ['drive-amount', .8, 'normalized'], ['filter-amount', .7, 'normalized'], ['delay-tap-envelope', .5, 'normalized']].map(([name, value, unit]) => ({ name, value, unit, evidenceClass: 'measured', tapId: 'actual-fixture-tap', sourcePosition: { x: actor.x - 5, y: actor.y } })),
        processingState: { bypassed: false, tail: true }, routeState: { muted: false }, coverage: 'complete' }, { ...identity, audioFrame: frame, sampleRate: 48000, presentationMs: now, uncertaintyMs: 1 });
      const terrainBefore = renderer.terrainRebuilds; renderer.render(false);
      const unchangedTerrain = renderer.terrainRebuilds - terrainBefore;
      const afterTarget = renderer.presentation.getSnapshot().entities.find(entity => entity.id === target.id);
      const original = renderer.camera.getState(), samples = [];
      try {
        for (const ratio of [1, 1.25]) {
          renderer.camera.applyState({ ...original, cameraX: 4, scale: original.scale * ratio, follow: false });
          renderer.render();
          const snapshot = renderer.presentation.getSnapshot();
          const geometry = snapshot.entities.find(entity => entity.kind === 'actor' && entity.actorId === target.actorId);
          const inCrop = snapshot.rows.some(row => row.sourceY < target.bounds.y + target.bounds.height && row.sourceY + row.sourceHeight > target.bounds.y);
          const atFrame = manager.evaluate(actor.id, now);
          samples.push({ scale: renderer.scale, inCrop, bounds: geometry?.bounds, trail: atFrame.trails[0], sourceFrames: atFrame.sources.map(item => item.windowLastFrame) });
        }
      } finally { renderer.camera.applyState(original); renderer.render(); }
      const restored = renderer.presentation.getSnapshot().entities.find(entity => entity.id === target.id);
      return { accepted, target, afterTarget, restoredBounds: restored?.bounds, samples, expectedFrame: frame, trailX: actor.x - 5, trailY: actor.y, beforeDistances, afterDistances: [-6, 0, 6].map(dx => actor.getClickDistance(actor.x + dx, actor.y - 5)),
        visual: manager.evaluate(actor.id, now), drawPasses: renderer.actorEffectPass.drawPasses, terrainRebuilds: unchangedTerrain, evidence: 'Supplied synthetic samples qualifying the production renderer; no DSP or audible-output measurement.' };
    }, sequence);
    const receipt = await present();
    expect(receipt.accepted).toBe(true); expect(receipt.drawPasses).toBeGreaterThan(0); expect(receipt.afterDistances).toEqual(receipt.beforeDistances);
    expect(receipt.restoredBounds).toEqual(receipt.target.bounds);
    for (const observation of receipt.samples) {
      if (observation.bounds || observation.inCrop) expect(observation.bounds).toEqual(receipt.target.bounds);
      expect(observation.trail).toMatchObject({ x: receipt.trailX, y: receipt.trailY });
      expect(observation.sourceFrames).toEqual(Array(6).fill(receipt.expectedFrame));
    }
    expect(receipt.afterTarget.bounds).toEqual(receipt.target.bounds); expect(receipt.terrainRebuilds).toBe(0); expect(await page.evaluate(() => window.__effectState())).toEqual(before);
    expect(await page.locator('#gameCanvas').screenshot()).not.toEqual(pixels);
    await testInfo.attach('effect-color-desktop.png', { body: await page.screenshot(), contentType: 'image/png' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => window.__PROCGEN_LANES__.renderer.motionPolicy.matches);
    const reduced = await page.evaluate(() => { const renderer = window.__PROCGEN_LANES__.renderer; renderer.render(); return renderer.actorEffects.evaluate(window.__effectTarget.actorId, performance.now(), { reducedMotion: true }); });
    expect(reduced.x).toBe(0); expect(reduced.y).toBe(0); expect(reduced.scale).toBe(1); expect(reduced.trails).toEqual([]);
    expect(await page.evaluate(() => window.__effectState())).toEqual(before);
    const staticFrames = await page.evaluate(() => {
      const { renderer, world } = window.__PROCGEN_LANES__, target = window.__effectTarget, manager=renderer.actorEffects;
      const cx=renderer.bufferContext,w=renderer.buffer.width,h=renderer.buffer.height;
      let baseline,maximumChanged=0,accepted=0,passes=0;
      for (let i=0;i<12;i++) {
        const now=performance.now(),frame=Math.round(now*48),amplitude=i%2,offset=[0,1,0,-1][i%4];
        const identity={worldId:world.worldId,generation:world.generation,executionEpoch:'synthetic-render-qualification',contextEpoch:1,graphRevision:1,routeRevision:1};
        const quantities=[['pitch-modulation',offset,'normalized-signed'],['y-modulation',offset,'normalized-signed'],
          ['amplitude-envelope',amplitude,'normalized'],['drive-amount',amplitude,'normalized'],['filter-amount',amplitude,'normalized'],
          ['delay-tap-envelope',amplitude,'normalized']].map(([name,value,unit])=>({name,value,unit,evidenceClass:'measured',tapId:'actual-fixture-tap',
          sourcePosition:{x:target.bounds.x,y:target.bounds.y}}));
        if (manager.ingestAudioDisplaySample({...identity,owner:'synthetic-render-fixture#1',scope:'actorVoice',actorId:target.actorId,
          voiceId:'fixture-v'+target.actorId,onsetId:'fixture-o'+target.actorId,nodeId:'synthetic-qualification-source',sequence:i+2,
          appliedFrame:frame,windowStartFrame:frame-128,windowEndFrame:frame,validUntilFrame:frame+48000,
          processingState:{bypassed:false,tail:true},routeState:{muted:false},coverage:'complete',quantities},
        {...identity,audioFrame:frame,sampleRate:48000,presentationMs:now,uncertaintyMs:1})) accepted++;
        const previous=renderer.actorEffectPass.drawPasses;renderer.render(true);
        if (renderer.actorEffectPass.drawPasses>previous) passes++;
        const pixels=cx.getImageData(0,0,w,h).data;
        if(!baseline)baseline=pixels;
        let changed=0;for(let p=0;p<pixels.length;p+=4) if (pixels[p]!==baseline[p]||pixels[p+1]!==baseline[p+1]||pixels[p+2]!==baseline[p+2]||pixels[p+3]!==baseline[p+3]) changed++;
        maximumChanged=Math.max(maximumChanged,changed);
      }
      return {maximumChanged,accepted,passes,width:w,height:h,dpr:window.devicePixelRatio};
    });
    expect(staticFrames).toMatchObject({maximumChanged:0,accepted:12,passes:12,dpr:deviceScaleFactor});
    expect(await page.evaluate(() => window.__effectState())).toEqual(before);
    await testInfo.attach('reduced-actor-pixels', {body:JSON.stringify(staticFrames),contentType:'application/json'});
    await page.evaluate(() => window.__PROCGEN_STUDIO__.getWorldInspector().select(window.__effectTarget.id));
    await inspectLane(page, 'Selection');
    const editor = page.locator('.studio-effect-look');
    await editor.locator('summary').click();
    await expect(editor.locator('.studio-effect-effective')).toContainText('Displayed');
    await page.evaluate(() => {
      const renderer = window.__PROCGEN_LANES__.renderer, manager = renderer.actorEffects;
      const now = performance.now(), frame = Math.floor(now * 48);
      // A different selected source never inherits the previous motion
      // binding's data. Partial telemetry is explicitly unavailable.
      const sample = { ...manager.epoch, scope: 'actorVoice', actorId: window.__effectTarget.actorId,
        nodeId: 'worklet-choir.voice-output', voiceId: 'partial', onsetId: 'partial', sequence: 42,
        appliedFrame: frame, windowStartFrame: frame - 128, windowEndFrame: frame, validUntilFrame: frame + 48000,
        processingState: {}, routeState: { muted: false }, coverage: 'complete',
        quantities: [{ name: 'formant-1', unit: 'Hz', value: 540, evidenceClass: 'applied-parameter' }] };
      manager.ingestAudioDisplaySample(sample, { ...manager.epoch, audioFrame: frame, sampleRate: 48000, presentationMs: now, uncertaintyMs: 1 });
      renderer.render(true); window.__PROCGEN_STUDIO__.getWorldInspector().refresh();
    });
    await expect(editor.locator('.studio-actor-instrument')).toContainText('Instrument data incomplete');
    const curve = editor.getByLabel('Visual binding curve');
    await curve.selectOption('square'); await expect(curve).toHaveValue('square');
    const min = editor.getByLabel('Visual source minimum');
    await min.fill('2'); await min.blur();
    await expect(min).toHaveAttribute('aria-invalid', 'true');
    await page.evaluate(() => window.__PROCGEN_LANES__.renderer.render());
    await expect(min).toHaveValue('2');
    await min.fill('-1'); await min.blur(); await expect(min).not.toHaveAttribute('aria-invalid', 'true');
    expect(await page.evaluate(() => window.__effectState())).toEqual(before);
    const preview = editor.getByLabel('Synthetic source strength');
    const profile = () => page.evaluate(() => window.__PROCGEN_LANES__.renderer.actorEffects.getConfiguration());
    const saved = await profile();
    await preview.press('End');
    await expect(editor.locator('.studio-effect-example')).toContainText('Synthetic preview · input 1.00');
    expect(await profile()).toEqual(saved);
    await editor.getByRole('button', { name: 'Remove binding' }).click();
    expect((await profile()).actors[0].profile.bindings).toHaveLength(5);
    const chooser = editor.getByLabel('Source quantity and visual channel');
    await chooser.selectOption({ label: 'pitch-modulation → x' });
    await editor.getByRole('button', { name: 'Add binding' }).click();
    await expect(editor.getByRole('button', { name: 'Add binding' })).toBeDisabled();
    expect((await profile()).actors[0].profile.bindings).toHaveLength(6);
    await editor.getByRole('button', { name: 'Reset look' }).click();
    await expect(editor.locator('.studio-effect-precedence')).toContainText('Using global look');
    expect((await profile()).actors).toHaveLength(0);
    expect(await page.evaluate(() => window.__effectState())).toEqual(before);
    await testInfo.attach('actor-effects.png', { body: await page.locator('#gameCanvas').screenshot(), contentType: 'image/png' });
    await page.setViewportSize(DESKTOP_VIEWPORTS[1]);
    await page.addStyleTag({ content: '#gameCanvas { filter: grayscale(1); }' });
    await expect(page.locator('#gameCanvas')).toHaveCSS('filter', 'grayscale(1)');
    await page.evaluate(() => window.__PROCGEN_LANES__.renderer.actorEffects.removeActor(window.__effectTarget.actorId));
    const gray = await present();
    expect(gray.accepted).toBe(true); expect(gray.visual.trails).toEqual([]); expect(gray.visual.inner).toBe(0.5);
    await testInfo.attach('effect-grayscale-reduced-desktop.png', { body: await page.screenshot(), contentType: 'image/png' });
    const resumption = await page.evaluate(() => {
      const renderer = window.__PROCGEN_LANES__.renderer, manager = renderer.actorEffects;
      const box = manager.mailboxes.get(window.__effectTarget.actorId);
      return { retainedTaps: box.trails.length, hasMeasurement: [...box.sources.values()].some(row => row.quantity === 'delay-tap-envelope') };
    });
    expect(resumption).toEqual({ retainedTaps: 0, hasMeasurement: true });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction(() => !window.__PROCGEN_LANES__.renderer.motionPolicy.matches);
    expect(await page.evaluate(() => window.__PROCGEN_LANES__.renderer.actorEffects.evaluate(window.__effectTarget.actorId, performance.now()).trails)).toEqual([]);
    const fresh = await present(2);
    expect(fresh.accepted).toBe(true); expect(fresh.visual.trails).toHaveLength(1);
    expect(await page.evaluate(() => window.__effectState())).toEqual(before);
    await page.evaluate(() => window.__PROCGEN_LANES__.renderer.motionPolicy.configure({ paused: true }));
    await testInfo.attach('actor-effects-receipt.json', { body: JSON.stringify({ browser: browser.version(), deviceScaleFactor, before, receipt, reduced, gray }, null, 2), contentType: 'application/json' });
  });
});

test('combined actor motion remains localized across desktop fullscreen transitions', { tag: '@boundary' }, async ({ page }, testInfo) => {
  test.setTimeout(120000);
  await page.setViewportSize(DESKTOP_VIEWPORTS[0]);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/procgen.html?e2e=1&seed=42&lanes=8');
  await page.waitForFunction(() => window.__PROCGEN_LANES__?.renderer?.getDisplayState().state === 'ready' && window.__PROCGEN_STUDIO__?.getWorldInspector?.());
  const before = await page.evaluate(async () => {
    const api = window.__PROCGEN_LANES__, renderer = api.renderer;
    api.pause(); window.__PROCGEN_STUDIO__.transport.pause(); renderer.follow = false;
    const { LemmingStateType } = await import('/js/lemmings/LemmingStateType.js');
    window.motionWorld = api.world;
    window.motionState = () => ({ tick: api.world.tickIndex, generation: api.world.generation,
      terrain: api.world.terrainRevision, physical: api.world.soundEvents._causalSequence,
      actors: api.world.actors.map(actor => [actor.id, actor.x, actor.y, actor.getClickDistance(actor.x, actor.y - 5)]) });
    // Arrange a dense stationary workload before taking the invariant
    // snapshot. The display samples below cannot create additional actors.
    for (let lane = 0; lane < 8; lane++) {
      const actors = api.world.actors.filter(actor => actor.laneIndex === lane && !actor.removed && !actor.failureReason);
      while (actors.length < 16) actors.push(api.world._spawn(lane, false));
      for (let i = 0; i < 16; i++) {
        const actor = actors[i];
        actor.x = 48 + i * 5; actor.y = api.world.surfaceAt(lane, actor.x);
        actor.setAction(api.world.actions[LemmingStateType.WALKING]);
      }
    }
    api.step(); renderer.render(false);
    return window.motionState();
  });
  const report = { scope: 'Full 1920x1080 CSS screens with production layout and synthetic simultaneous actor modulation. No temporal, acoustic or all-scene certification.',
    fieldAreaLimit, frames: [], staticViews: [] };
  for (const fullscreen of [false, true]) {
    if (fullscreen) {
      await page.locator('.studio-transport-overflow summary').click();
      await page.getByRole('button', { name: 'Expand fullscreen', exact: true }).click();
      await page.waitForFunction(() => document.fullscreenElement?.id === 'procgenPresentationRoot' &&
        document.getElementById('procgenStudioStage').dataset.presentation !== 'preparing');
    }
    await page.mouse.move(1, 1);
    let previous;
    for (let i = 0; i < 7; i++) {
      const result = await page.evaluate(({ i, fullscreen }) => {
        const { renderer, world } = window.__PROCGEN_LANES__, manager = renderer.actorEffects;
        if (world !== window.motionWorld) throw new Error('World changed');
        const owner = 'synthetic-screen#1', identity = { worldId: world.worldId, generation: world.generation,
          executionEpoch: fullscreen ? 'fullscreen' : 'window', contextEpoch: 1, graphRevision: 1, routeRevision: 1 };
        const bindings = [['x', 'pitch-modulation'], ['y', 'y-modulation'], ['scale', 'amplitude-envelope'],
          ['inner', 'drive-amount'], ['outer', 'filter-amount'], ['trail', 'delay-tap-envelope']];
        renderer.motionPolicy.configure({ paused: false });
        if (!i) {
          manager.setEpoch({ ...identity, owner }); manager.setProfile({ version: 1, enabled: true, intensity: 1, smoothingMs: 0,
            holdMs: 250, decayMs: 1000, bindings: bindings.map(([channel, quantity]) => ({ channel, quantity, effectId: 'screen' })) });
          renderer.render(false);
        }
        const actors = renderer.presentation.getSnapshot().entities.filter(entity => entity.kind === 'actor');
        const now = performance.now(), frame = Math.round(now * 48);
        let accepted = 0;
        for (const { actorId } of actors) {
          const actor = renderer.actorVisibility.renderActor(actorId);
          const quantities = bindings.map(([, name], index) => ({
            name, value: index < 2 ? (i % 2 ? 1 : -1) : i % 2, unit: index < 2 ? 'normalized-signed' : 'normalized',
            evidenceClass: 'measured', tapId: 'screen-fixture', sourcePosition: { x: actor.x - 5, y: actor.y }
          }));
          if (manager.ingestAudioDisplaySample({ ...identity, owner, scope: 'actorVoice', actorId, voiceId: 'v' + actorId, onsetId: 'o' + actorId,
            nodeId: 'screen', sequence: i + 1, appliedFrame: frame, windowStartFrame: frame - 128, windowEndFrame: frame, validUntilFrame: frame + 48000,
            routeState: { muted: false }, processingState: { bypassed: false, tail: true }, coverage: 'complete', quantities },
          { ...identity, audioFrame: frame, sampleRate: 48000, presentationMs: now, uncertaintyMs: 1 })) accepted++;
        }
        const passes = renderer.actorEffectPass.drawPasses;
        renderer.render(true);
        const draws = renderer.actorEffectPass.drawPasses - passes;
        if (i === 6) {
          renderer.motionPolicy.configure({ mode: 'reduce' }); renderer.render(true);
          const rows = [...manager.mailboxes.keys()].map(id => manager.presented(id));
          const markers = rows.filter(row => row.outer || row.inner).length;
          const moving = rows.filter(row => row.x || row.y || row.scale !== 1 || row.trails.length).length;
          renderer.motionPolicy.configure({ mode: 'system' }); renderer.render(true);
          const replayed = [...manager.mailboxes.keys()].filter(id => manager.presented(id).trails.length).length;
          return { accepted, visible: actors.length, draws, reduced: { markers, moving, replayed } };
        }
        return { accepted, visible: actors.length, draws };
      }, { i, fullscreen });
      expect(result.accepted, JSON.stringify({ i, fullscreen, ...result })).toBeGreaterThanOrEqual(64); expect(result.accepted).toBe(result.visible);
      expect(result.draws).toBeGreaterThan(0);
      if (i === 6) {
        expect(result.reduced.markers).toBeGreaterThanOrEqual(64);
        expect(result.reduced).toMatchObject({ moving: 0, replayed: 0 });
        report.staticViews.push({ fullscreen, ...result.reduced });
      }
      const bytes = await page.screenshot({ scale: 'css' }), current = PNG.sync.read(bytes);
      if (previous) report.frames.push({ fullscreen, i, ...result, ...desktopMotionArea(previous, current) });
      if (i === 1) await testInfo.attach(fullscreen ? 'fullscreen.png' : 'window.png', { body: bytes, contentType: 'image/png' });
      previous = current;
    }
  }
  await page.evaluate(() => document.exitFullscreen());
  expect(await page.evaluate(() => window.motionState())).toEqual(before);
  await testInfo.attach('screen-motion.json', { body: JSON.stringify(report), contentType: 'application/json' });
  expect(report.frames.every(frame => frame.general > 0 && frame.maximum <= fieldAreaLimit)).toBe(true);
  // An off-center red rectangle must fail even if the global area is small.
  const frame = { width: 800, height: 500, data: Buffer.alloc(800 * 500 * 4) };
  const changed = { ...frame, data: Buffer.from(frame.data) };
  for (let y = 306; y < 456; y++) for (let x = 619; x < 769; x++) changed.data[(y * frame.width + x) * 4] = 255;
  expect(desktopMotionArea(frame, changed)).toEqual({ maximum: 22500, general: 22500, changed: 22500 });
  expect(22500).toBeGreaterThan(fieldAreaLimit);
});
