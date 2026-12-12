import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { SympatheticNetworkKernel } from '../js/app/midi-ui/worklet/SympatheticNetworkKernel.js';
import { SYMPATHETIC_MAP_RECIPES, createSympatheticMapRecipe } from '../js/midi/content/SympatheticMapRecipes.js';

const options = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Use --name=NAME and optionally --out=FILE');
  options[match[1]] = match[2];
}
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sources = ['scripts/qualify-sympathetic-networks.mjs','js/app/midi-ui/worklet/SympatheticNetworkKernel.js',
  'js/midi/content/SympatheticNetworkProfile.js','js/midi/content/SympatheticMapRecipes.js'];
const report = { schema: 'sympathetic-network-observation/v1', agent: options.name, node: process.version, platform: process.platform,
  sourceHashes: Object.fromEntries(await Promise.all(sources.map(async name => [name, hash(await readFile(new URL('../' + name, import.meta.url)))]))),
  scope: 'Offline stereo kernel. Timed 128-frame calls include wall-clock preemption, per-sample finite checks and loop overhead. The source impulse excites one body on each synthetic ring. Cold preparation, snapshot and retirement checks are outside the timed region. No live voice limit or device guarantee.', cases: [] };
const energy = kernel => kernel.state.reduce((sum,value) => sum + value * value,0);
function network(count, modes, degree) {
  const bodies = Array.from({ length: count }, (_, i) => ({ id: 'body-' + i, excitation01: i === 0 ? 1 : 0, pickup01: 1,
    modes: Array.from({ length: modes }, (_, m) => ({ frequencyHz: 180 + i * 2 + m * 225, decaySeconds: 1.2, gain01: 1 / (m + 1) })) }));
  const edges = [];
  for (let m = 0; m < modes; m++) for (let i = 0; i < count; i++) for (let step = 1; step <= degree / 2; step++)
    edges.push({ fromBody: bodies[i].id, fromMode: m, toBody: bodies[(i + step) % count].id, toMode: m, amount: 0.1 });
  return { bodies, edges, couple01: 1, damp01: 0 };
}
function measure(parameters, sampleRate, recipe, degree = null) {
  const kernel = new SympatheticNetworkKernel({ parameters, sampleRate });
  const profile = kernel.profile, costs = [];
  const alive = () => { assert.equal(kernel.muted,false); assert.equal(kernel.faults,0); };
  for (let i = 0; i < 128; i++) kernel.sample(0,0,1,0);
  assert.equal(energy(kernel),0);
  kernel.sample(1,-1,1,0); alive();
  const initial = energy(kernel), deadline = 128000 / sampleRate;
  assert.ok(initial > 0);
  let prior = initial, maximumRatio = 0, peak = 0;
  for (let quantum = 0; quantum < 96; quantum++) {
    const began = performance.now();
    for (let i = 0; i < 128; i++) {
      kernel.sample(0,0,1,0);
      peak = Math.max(peak, Math.abs(kernel.leftSample), Math.abs(kernel.rightSample));
    }
    costs.push(performance.now() - began);
    const next = energy(kernel);
    if (prior > 1e-36) maximumRatio = Math.max(maximumRatio, next / prior);
    prior = next;
  }
  alive(); assert.ok(Number.isFinite(peak) && peak > 0); assert.ok(prior < initial);
  assert.ok(maximumRatio <= profile.maximumRadius ** 256 + 1e-10);
  const bytes = new Uint8Array(kernel.snapshotBytes); kernel.snapshotInto(bytes);
  const copy = new SympatheticNetworkKernel({ parameters, sampleRate }); copy.restoreFrom(bytes);
  for (let i = 0; i < 256; i++) {
    kernel.sample(0,0,1,0); copy.sample(0,0,1,0);
    assert.equal(kernel.leftSample, copy.leftSample); assert.equal(kernel.rightSample, copy.rightSample);
  }
  // An incompatible cut may never copy the previous topology into a replacement.
  if (!recipe) {
    const retuned = structuredClone(parameters); retuned.bodies[0].modes[0].frequencyHz++;
    const smaller = structuredClone(parameters), removed = smaller.bodies.pop();
    smaller.edges = smaller.edges.filter(edge => edge.fromBody !== removed.id && edge.toBody !== removed.id);
    for (const target of [retuned, smaller]) {
      const replacement = new SympatheticNetworkKernel({ parameters: target, sampleRate });
      assert.throws(() => replacement.restoreFrom(bytes));
      assert.equal(energy(replacement),0); assert.ok(energy(kernel) > 0);
    }
  }
  copy.state[0] = NaN; copy.sample(0,0,1,0);
  assert.equal(copy.faults,1); assert.equal(copy.muted,true); assert.equal(copy.leftSample,0); assert.equal(copy.rightSample,0);
  alive(); kernel.sample(.25,.25,1,0); kernel.panic(); assert.equal(energy(kernel),0);
  costs.sort((a,b) => a-b);
  return { recipe, sampleRate, bodies: profile.bodyCount, modes: profile.modeCount, edges: profile.edges.length, degree,
    stateBytes: profile.stateBytes, snapshotBytes: bytes.length, snapshotHash: hash(bytes), initialEnergy: initial, finalEnergy: prior, maximumRatio, peak,
    exactContinuationFrames: 256, containedFaults: copy.faults, panicEnergy: energy(kernel), quantumMs: deadline,
    quanta: costs.length, p50Ms: costs[47], p95Ms: costs[91], p99Ms: costs[95], overBudget: costs.filter(cost => cost > deadline).length };
}
for (const rate of [44100,48000,96000]) {
  for (const recipe of SYMPATHETIC_MAP_RECIPES) {
    const parameters = createSympatheticMapRecipe({ recipe, couple01: 1, damp01: 0 }).graph.nodes.find(node => node.id === 'bodies').parameters;
    report.cases.push(measure(parameters,rate,recipe));
  }
  for (const size of [8,32,64]) for (const modes of [1,4,8]) for (const degree of [2,4]) {
    if (size * modes * degree / 2 > 512) continue;
    report.cases.push(measure(network(size,modes,degree),rate,null,degree));
  }
}
const json = JSON.stringify(report,null,2) + '\n';
if (options.out) await writeFile(options.out,json,{ flag: 'wx' });
else process.stdout.write(json);
