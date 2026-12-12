import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { loadProcgenMasks } from './bench-procgen-lanes.js';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { LemmingStateType as State } from '../js/lemmings/LemmingStateType.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { createPreparedSurfaceBodyOwner } from '../js/app/procgen/workstation/PreparedSurfaceBodyOwner.js';
import { createPreparedBodyStrikeBackend } from '../js/app/procgen/workstation/PreparedBodyStrikeBackend.js';
import { createOwnedEffectGraphKernel } from '../js/app/midi-ui/OwnedEffectGraphKernel.js';
import { preparedBodyIdentity } from '../js/midi/content/PreparedSurface.js';
import { createRectangularMembraneRecipe } from '../js/midi/content/RectangularMembraneRecipe.js';

const options = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Use --name=NAME and optionally --out=FILE');
  options[match[1]] = match[2];
}
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const source = new ProcgenLaneWorld({ masks: await loadProcgenMasks(), assists: false, maxActors: 1, seed: 42 });
const actor = source.actors[0]; actor.x = 40; actor.y = source.surfaceAt(0, 40); actor.setAction(source.actions[State.BLOCKING]);
const surfaceMap = { id: 'contact-map', revision: 1, regionInstanceId: 'contact-region', sourceEditRevision: 0, boundTopologyRevision: source.terrainRevision,
  bounds: { x1: 0, y1: 0, x2: 100, y2: 100 } };
const surface = { schema: 'lemmings-prepared-surface/v1', id: 'skin', revision: 1, surfaceMap, heldContactPolicy: 'keep-old-tail', unknownPolicy: 'release',
  preparations: [{ id: 'loss', kind: 'touch', sourceLanes: [0], actions: ['blocking'], beginPolicy: 'current-observed-contact', radius01: 0.18, amount01: 0.5 }] };
const mapping = { version: 1, revision: 1, preparedSurfaces: [surface], instruments: [{ id: 'tap', sourceKind: 'ContactSpanBegan',
  pitchCents: 6000, velocity01: 0.6, role: 'finite-contact', route: 'prepared-body',
  preparedBodyStrike: { surfaceId: 'skin', surfaceRevision: 1, pulseMilliseconds: 4, amplitudeScale01: 0.8, pitchPolicy: 'fixed-prepared-body' } }] };
const batches = [], engine = createCausalMusicEngine({ getGraph: () => mapping });
try {
  source.soundEvents.onBatch.on(batch => batches.push(batch));
  for (let tick = 0; tick < 8; tick++) source.step();
} finally { source.dispose(); }
let intent;
try {
  const starts = batches.flatMap(batch => engine.processBatch(batch)).filter(row => row.kind === 'begin');
  assert.equal(starts.length, 1); [intent] = starts;
  assert.ok(batches[0].facts.some(fact => fact.kind === 'ContactSpanBegan' && intent.sourceEventIds.includes(fact.eventId)));
} finally { engine.dispose(); }
const journalHash = () => hash(JSON.stringify(batches)), original = journalHash();
const sources = ['scripts/qualify-membrane-contact.mjs','js/app/procgen/workstation/PreparedSurfaceBodyOwner.js','js/app/procgen/workstation/physical/PreparedSurfaceMapping.js','js/app/procgen/workstation/PreparedBodyStrikeBackend.js','js/app/midi-ui/OwnedEffectGraphKernel.js',
  'js/app/midi-ui/worklet/RectangularMembraneKernel.js','js/midi/content/RectangularMembraneProfile.js','lemmings_ohNo/MAIN.DAT'];
const report = { schema: 'membrane-contact-comparison/v1', agent: options.name, node: process.version, platform: process.platform,
  sourceHashes: Object.fromEntries(await Promise.all(sources.map(async name => [name, hash(await readFile(new URL('../' + name, import.meta.url)))]))),
  physicalHash: original, actorId: intent.actorId, onsetId: intent.onsetId, sourceEventIds: intent.sourceEventIds,
  scope: 'One real completed support contact. Finite excitation only, no dry signal. Separate preparation comparisons project the same contact onto explicit center and edge maps. RMS matching is analysis-only. CPU wall time per 128 samples includes loop overhead and preemption. No native audio callback, listening or device guarantee.', cases: [] };
const frequencies = [90, 120, 150, 180, 210, 240, 270, 285, 320, 360, 405, 440, 540, 630, 720];
function spectrum(samples, rate) {
  const bins = frequencies.map(hz => {
    const c = 2 * Math.cos(2 * Math.PI * hz / rate);
    let p = 0, q = 0;
    for (const value of samples) { const next = value + c * p - q; q = p; p = next; }
    return Math.sqrt(Math.max(0, p * p + q * q - c * p * q));
  });
  const length = Math.hypot(...bins); assert.ok(length > 1e-8);
  return bins.map(bin => bin / length);
}
report.spectrumHz = frequencies;
function mapContact(x01) {
  const point = intent.articulationState.contactCoordinate.coordinate;
  const x1 = point.x - x01 * 100, y1 = point.y - 50;
  const map = { ...surfaceMap, id: 'damper-' + (x01 === 0 ? 'edge' : 'center'), bounds: { x1, y1, x2: x1 + 100, y2: y1 + 100 } };
  const score = { ...mapping, instruments: [], preparedSurfaces: [{ ...surface, id: 'loss-surface', surfaceMap: map }] };
  const commands = [], mapper = createCausalMusicEngine({ getGraph: () => score });
  try {
    for (const batch of batches) {
      assert.equal(mapper.processBatch(batch).length, 0);
      commands.push(...mapper.bodyPreparations().commands);
    }
  } finally { mapper.dispose(); }
  assert.equal(commands[0]?.operation, 'begin'); assert.equal(commands.at(-1)?.operation, 'end');
  return { map, commands, x01 };
}
function level(samples) {
  const squared = samples.reduce((sum, value) => sum + value * value, 0);
  assert.ok(squared > 0);
  const gain = Math.sqrt(samples.length / squared) * 0.01;
  const matched = samples.map(value => value * gain);
  const tail = matched.subarray(Math.floor(matched.length / 2));
  return { gain, rms: Math.sqrt(matched.reduce((sum,value) => sum + value * value, 0) / matched.length),
    tailRms: Math.sqrt(tail.reduce((sum,value) => sum + value * value, 0) / tail.length) };
}
async function render(sampleRate, pickup, gridSize, revision, preparation = null) {
  const definition = createRectangularMembraneRecipe({ revision, gridSize, pickupLeftX01: pickup, pickupLeftY01: .5,
    fundamentalHz: revision === 3 ? 240 : 180 }).graph;
  const graph = await createOwnedEffectGraphKernel({ definition, sampleRate });
  const profile = graph.plan.nodes.find(node => node.membrane).membrane;
  const identity = await preparedBodyIdentity({ documentEpoch: 'contact-proof', executionEpoch: 'performance', worldId: intent.worldId,
    generation: intent.generation, surfaceId: surface.id, surfaceRevision: surface.revision, surfaceMap, owner: 'measured-skin',
    ownerGeneration: 1, ownerRouteRevision: revision, graphDefinitionHash: graph.hash, nodeId: 'skin', processorRevision: profile.revision });
  const body = { ...identity, sampleRate, pulses: profile.pulses.map(({ frames, milliseconds }) => ({ frames, milliseconds })) };
  let command, present = true;
  const controls = [], events = [];
  const damper = preparation && createPreparedSurfaceBodyOwner({ documentEpoch: identity.documentEpoch,
    inventory: () => present ? [{ ...body, active: true }] : [], toFrame: time => Math.round((time.simTick - 1) * sampleRate * .02) + 128,
    apply(nodeId, values, targetFrame, expected) {
      assert.equal(expected.graphDefinitionHash, graph.hash);
      controls.push({ nodeId, values, targetFrame });
      return { status: 'accepted', targetFrame, graphDefinitionHash: graph.hash };
    }, panicBody() { graph.panic(); return { status: 'accepted' }; } });
  const backend = createPreparedBodyStrikeBackend({ owner: 'measured-skin', resolveBody: () => body, inventory: () => present ? [body] : [],
    observe: () => () => {}, enqueue: (node, value) => { command = value; return graph.enqueueBodyStrike(node, value); },
    panicBody() { graph.panic(); return { status: 'accepted' }; } });
  try {
    if (damper) {
      await damper.bind({ surfaceId: 'loss-surface', surfaceRevision: 1, surfaceMap: preparation.map, executionEpoch: 'performance',
        worldId: intent.worldId, generation: intent.generation, expected: { ownerRouteRevision: revision, graphDefinitionHash: graph.hash } });
      for (const command of preparation.commands) {
        const receipt = damper.consume(command, 'performance');
        assert.equal(receipt.status, 'accepted', receipt.reason);
        events.push({ command: command.commandId, operation: command.operation, sourceEventIds: command.sourceEventIds });
      }
      assert.equal(controls[0].values.touch0X01, preparation.x01);
      assert.equal(controls.at(-1).values.touch0Amount01, 0);
    }
    const execution = backend.registerExecution({ executionEpoch: 'performance', generation: intent.generation }).execution;
    const begin = backend.begin(intent, 128, execution);
    assert.equal(begin.status, 'accepted', begin.reason);
    assert.equal(backend.end(intent.voiceId, {}, 128, execution).status, 'accepted');
    const samples = new Float32Array(128 * Math.ceil(sampleRate / 256)), costs = [];
    let nextControl = 0;
    for (let start = 0; start < samples.length; start += 128) {
      const began = performance.now();
      for (let i = start; i < start + 128; i++) {
        while (nextControl < controls.length && controls[nextControl].targetFrame === i) {
          const control = controls[nextControl++]; graph.update(control.nodeId, control.values);
        }
        graph.sample(0, 0); samples[i] = graph.leftSample;
      }
      costs.push(performance.now() - began);
    }
    assert.equal(nextControl, controls.length);
    assert.ok(samples.every(Number.isFinite)); assert.ok(samples.subarray(0, 128).every(value => value === 0));
    const state = graph.diagnostics().membraneStates[0];
    assert.equal(state.faults, 0); assert.equal(state.strikes.applied, 1); assert.equal(state.strikes.ended, 1);
    assert.equal(state.strikes.activeExciters, 0); assert.equal(journalHash(), original);
    const budgetMs = 128000 / sampleRate;
    costs.sort((a,b) => a-b);
    assert.ok(graph.stateBytes > 0 && graph.stateBytes < 1048576);
    return { sampleRate, gridSize, pickup, revision, graphHash: graph.hash, bodyInstanceId: identity.bodyInstanceId,
      strike: { frame: command.frame, x: command.x01, y: command.y01, amplitude: command.amplitude01 },
      applied: state.strikes.applied, ended: state.strikes.ended, frames: samples.length, stateBytes: graph.stateBytes,
      matched: level(samples), ...(preparation ? { damping: { x01: preparation.x01, events, controls, extraOnsets: 0 } } : {}),
      pcmHash: hash(samples), spectrum: spectrum(samples, sampleRate), quantumMs: budgetMs, observedQuanta: costs.length,
      p95Ms: costs[Math.ceil(costs.length * .95)-1], maximumMs: costs.at(-1), overBudget: costs.filter(ms => ms > budgetMs).length };
  } finally {
    graph.panic(); present = false; damper?.dispose(); const retired = backend.dispose(); await retired.completion; assert.equal(retired.outcome, 'complete');
  }
}
for (const rate of [44100, 48000, 96000]) {
  const center = await render(rate,.5,8,1), edge = await render(rate,0,8,2), changed = await render(rate,.5,16,3);
  for (const row of [edge,changed]) {
    assert.deepEqual(row.strike, center.strike);
    row.distanceFromCenter = Math.hypot(...row.spectrum.map((value,i) => value - center.spectrum[i]));
    assert.ok(row.distanceFromCenter > 0.01);
  }
  const near = await render(rate,.5,8,1,mapContact(.5)), rim = await render(rate,.5,8,1,mapContact(0));
  for (const row of [near,rim]) {
    assert.deepEqual(row.strike, center.strike); assert.equal(row.graphHash, center.graphHash);
    assert.ok(Math.abs(row.matched.rms - .01) < 1e-7);
    row.distanceFromOpen = Math.hypot(...row.spectrum.map((value,i) => value - center.spectrum[i]));
    assert.ok(row.distanceFromOpen > 0.0001);
  }
  assert.notEqual(near.pcmHash, rim.pcmHash);
  report.cases.push(center, edge, changed, near, rim);
}
const json = JSON.stringify(report,null,2) + '\n';
if (options.out) await writeFile(options.out,json,{ flag: 'wx' });
else process.stdout.write(json);
