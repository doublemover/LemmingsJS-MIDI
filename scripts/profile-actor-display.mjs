import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { cpus } from 'node:os';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { pauseWorkstationWhenReady } from '../e2e/helpers/workstationReady.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const pair = /^--(name|out)=(.+)$/.exec(arg);
  if (!pair || options[pair[1]]) throw new Error('Use --name and --out once.');
  options[pair[1]] = pair[2];
}
if (!options.name || !options.out) throw new Error('Choose an agent name and new output path.');
const report = { schema: 'desktop-actor-display/v2', name: options.name, viewport: { width: 2560, height: 1440 },
  source: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), cpu: cpus()[0].model,
  sourceHashes: Object.fromEntries(await Promise.all(['js/app/procgen/ProcgenActorEffectDisplay.js', 'js/app/procgen/ProcgenLaneRenderer.js',
    'js/app/procgen/workstation/ProcgenWorkstationView.js', 'js/app/resources/InstrumentDisplayScheduler.js'].map(async file =>
    [file, createHash('sha256').update(await readFile(new URL('../' + file, import.meta.url))).digest('hex')]))),
  harness: createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex'),
  scope: 'Desktop Chromium. Paused workstation, synthetic actor telemetry including muted sources and bypassed tails in the current graph, controlled walking positions. Real physics, semantic events and dispatcher with an in-memory sink. Canvas submission excludes GPU completion. No audio or device timing claim.',
  cases: [] };
async function measure({ mode, lanes }) {
  const studio = window.__PROCGEN_STUDIO__;
  if (window.__PROCGEN_LANES__.world.tickIndex) {
    if (!await studio.handlers.replay()) throw new Error('Failed to reset the fixture.');
    studio.transport.pause(); window.__PROCGEN_LANES__.pause();
  }
  const { world, renderer } = window.__PROCGEN_LANES__;
  if (world.tickIndex) throw new Error('The fixture requires the initial boundary.');
  const [{ createCausalMusicEngine }, { createCausalIntentDispatcher }, { LemmingStateType }] = await Promise.all([
    import('/js/app/procgen/workstation/CausalMusicEngine.js'), import('/js/app/procgen/workstation/CausalIntentDispatcher.js'),
    import('/js/lemmings/LemmingStateType.js')]);
  if (world.laneCount !== lanes || renderer.workstationLayout.count !== 8) throw new Error('Expected eight mounted rows, got ' + renderer.workstationLayout.count);
  const metrics = list => {
    list.sort((a, b) => a - b);
    const percentile = p => list[Math.ceil(list.length * p) - 1];
    return { count: list.length, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) };
  };
  const digest = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))))]
    .map(byte => byte.toString(16).padStart(2, '0')).join('');
  renderer.follow = false;
  const actors = [];
  for (let lane = 0; lane < 8; lane++) {
    const group = world.actors.filter(actor => actor.laneIndex === lane);
    while (group.length < 16) group.push(world._spawn(lane, false));
    group.slice(0, 16).forEach((actor, i) => {
      actor.x = 48 + 5 * i; actor.y = world.surfaceAt(lane, actor.x);
      actor.setAction(world.actions[LemmingStateType.WALKING]); actors.push(actor);
    });
  }
  const graph = { version: 1, revision: 1, instruments: [{ id: 'travel', sourceKind: 'MotionCommitted', route: 'local',
    pitchCents: 6000, velocity01: 0.7, role: 'texture', articulation: { spacingPixels: 1000000, metric: 'axis-projection',
      orientation: 'signedX', lifetimeScope: 'actorJourney', phaseMode: 'direction-reversing', sustain: true } }] };
  const engine = createCausalMusicEngine({ getGraph: () => graph });
  const tail = mode === 'tail-mute';
  const observations = { muted: 0, tail: 0, residual: 0, missing: 0, invalid: 0 };
  let frame = 0;
  const accepted = () => ({ status: 'accepted', stage: 'scheduled' });
  const sink = createCausalIntentDispatcher({ sinks: [{ id: 'fixture', route: 'local',
    backend: { begin: accepted, update: accepted, updateCanonicalTravel: accepted, end: accepted, cancelGeneration() {} } }],
  toTargetFrame: () => frame });
  const manager = renderer.actorEffects, epoch = { worldId: world.worldId, generation: world.generation, executionEpoch: 'display',
    routeRevision: 1, graphRevision: 1 };
  const channels = [['x', 'pitch-modulation'], ['y', 'y-modulation'], ['scale', 'amplitude-envelope'],
    ['inner', 'drive-amount'], ['outer', 'filter-amount'], ['trail', 'delay-tap-envelope']];
  manager.setEpoch(epoch); manager.setProfile({ version: 1, enabled: mode !== 'off', intensity: 0.75, smoothingMs: tail ? 80 : 0,
    bindings: channels.map(([channel, quantity]) => ({ channel, quantity, effectId: 'measured-fixture' })) });
  renderer.motionPolicy.configure({ paused: false });
  const output = [], physical = [], semantics = [], capture = batch => {
    const intents = engine.processBatch(batch);
    physical.push([batch.tick, batch.facts]); semantics.push(intents);
    output.push(sink.dispatch(intents, batch).map(r => [r.intentId, r.status, r.stage, r.targetFrame]));
  };
  const submit = [], frames = [], injection = [], interaction = [];
  const button = document.createElement('button');
  button.textContent = 'Measure'; button.style.cssText = 'position:fixed;top:1px;left:1px;z-index:2147483647';
  button.onclick = event => {
    if (!event.isTrusted) return;
    const start = performance.now();
    requestAnimationFrame(() => interaction.push(performance.now() - start));
  };
  button.id = 'actor-display-probe'; document.body.append(button);
  world.soundEvents.onBatch.on(capture);
  let last = null, skipped = 0;
  const render = renderer.render;
  // The probe owns presentation cadence only. Each source step still publishes.
  renderer.render = () => false;
  try {
    const sinceFrame = studio.getDisplayDiagnostics().totalFrames;
    for (let i = 0; i < 120; i++) {
      const timestamp = await new Promise(resolve => requestAnimationFrame(resolve));
      if (last != null) frames.push(timestamp - last); last = timestamp;
      if (i < 8) { frame += 960; world.step(i * 20); }
      // No movement after the eighth step. Alternate output state every
      // six frames and keep only the actor's measured repeating taps alive.
      const muted = tail && i >= 12 && Math.floor(i / 6) % 2 === 0;
      if (mode !== 'off' && i % 3 === 0) {
        const now = performance.now(), audioFrame = Math.round(now * 48);
        for (const actor of actors) for (const [, quantity] of channels) {
          const motion = quantity.endsWith('-modulation');
          manager.ingest({ version: 1, ...epoch, actorId: actor.id, owner: { kind: 'actor', actorId: actor.id }, voiceId: 'v' + actor.id,
            onsetId: 'o' + actor.id, effectId: 'measured-fixture', effectRevision: 1, quantity, value: motion ? i % 2 ? 1 : -1 : 0.7,
            units: motion ? 'normalized-signed' : 'normalized', evidenceClass: 'measured', coverage: 'complete', muted,
            bypassed: tail && i >= 12, tail: tail && i >= 12 && quantity === 'delay-tap-envelope',
            appliedAudioFrame: audioFrame, window: { firstFrame: audioFrame, lastFrame: audioFrame },
            tapId: quantity === 'delay-tap-envelope' ? 'one' : null, sourcePosition: { x: actor.x - 4, y: actor.y } },
          { executionEpoch: epoch.executionEpoch, audioFrame, presentationMs: now, sampleRate: 48000 });
        }
        injection.push(performance.now() - now);
      }
      if (mode === 'delayed' && i % 16 >= 4 && i % 16 < 12) { skipped++; continue; }
      const start = performance.now();
      render.call(renderer, true); submit.push(performance.now() - start);
      if (tail && i >= 12) {
        const value = manager.presented(actors[0].id);
        if (!value.sources.length) observations.missing++;
        if (muted && value.state === 'muted') observations.muted++;
        else if (!muted && value.state === 'tail' && value.trails.length === 1) observations.tail++;
        else observations.invalid++;
        if (value.x || value.y || value.scale !== 1 || value.inner || value.outer || muted && value.trails.length) observations.residual++;
      }
    }
    const display = studio.getDisplayDiagnostics({ sinceFrame }), effects = manager.getDiagnostics();
    const beforeRemoval = manager.getDiagnostics().actors;
    manager.removeActor(actors[0].id);
    const afterRemoval = manager.getDiagnostics().actors;
    manager.setEpoch({ ...epoch, graphRevision: 2 });
    const afterReplacement = manager.getDiagnostics();
    return { mode, lanes, drawn: renderer.renderedActors, rows: renderer.workstationLayout.count, suppliedActors: actors.length,
      batches: physical.length, intents: semantics.flat().length, accepted: output.flat().filter(r => r[1] === 'accepted').length,
      physical: await digest(physical), semantics: await digest(semantics), output: await digest(output), skipped,
      displayMs: display.costMs, displayFrames: display.measuredFrames, omittedFrames: display.omittedFrames, surfaces: display.registered,
      observations, beforeRemoval, afterRemoval, afterReplacement: { actors: afterReplacement.actors, estimatedHistoryBytes: afterReplacement.estimatedHistoryBytes },
      displayErrors: display.surfaces.reduce((sum, row) => sum + row.errors, 0), renderMs: metrics(submit), intervalMs: metrics(frames),
      interactionMs: metrics(interaction), injectionMs: metrics(injection), effects, passes: renderer.actorEffectPass.drawPasses,
      failures: renderer.actorEffectPass.failures, deliveryErrors: world.soundEvents.deliveryErrors };
  } finally {
    renderer.render = render; world.soundEvents.onBatch.off(capture); button.remove(); sink.dispose(); engine.dispose();
  }
}
await withBoundaryServer(async origin => {
  const browser = await chromium.launch({ headless: true });
  report.browser = browser.version();
  try {
    for (const lanes of [8, 64, 1024]) {
      let baseline;
      for (const mode of ['off', 'on', 'delayed', 'tail-mute']) {
        const page = await browser.newPage({ viewport: report.viewport, permissions: [] });
        try {
          await page.goto(origin + '/procgen.html?e2e=1&startup=recipe&seed=42&lanes=' + lanes);
          await pauseWorkstationWhenReady(page, { timeout: 90000 });
          const running = page.evaluate(measure, { mode, lanes });
          let done = false;
          running.then(() => { done = true; }, () => { done = true; });
          while (!done) {
            try { await page.locator('#actor-display-probe').click({ timeout: 250 }); } catch (error) { if (error.name !== 'TimeoutError') throw error; }
          }
          const row = await running;
          if (!baseline) baseline = row;
          const states = row.observations;
          const passed = !row.omittedFrames && row.displayFrames > 0 &&
            (mode !== 'tail-mute' || states.muted === 54 && states.tail === 54 && !states.residual && !states.missing && !states.invalid) &&
            row.afterRemoval === Math.max(0, row.beforeRemoval - 1) && !row.afterReplacement.actors && !row.afterReplacement.estimatedHistoryBytes &&
            row.rows === 8 && row.batches === 8 && row.intents > 0 && row.accepted > 0 && row.failures === 0 &&
            row.deliveryErrors === 0 && row.displayErrors === 0 && row.interactionMs.count > 0 && (mode === 'off' || row.passes > 0) &&
            ['physical', 'semantics', 'output'].every(key => row[key] === baseline[key]);
          console.log(lanes, mode, row.drawn, row.batches, row.intents, row.accepted, row.displayMs, passed);
          report.cases.push({ ...row, passed });
        } finally { await page.close(); }
      }
    }
  } finally { await browser.close(); }
});
await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
if (!report.cases.every(row => row.passed)) process.exitCode = 1;
