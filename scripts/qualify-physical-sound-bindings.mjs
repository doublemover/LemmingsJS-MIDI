import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { collectInstrumentArtifactProfiles } from './InstrumentArtifactClosure.js';
import { computeInstrumentArtifacts } from '../js/runtime/InstrumentArtifactManifest.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { compileSoundContent } from '../js/midi/content/SoundContentCompiler.js';
import { compileInstrumentPerformance, captureInstrumentCause } from '../js/midi/content/InstrumentPerformance.js';
import { admitRecordedSoundFixture } from '../js/midi/qualification/SoundQualificationPlan.js';
import { hashData } from '../js/core/CanonicalData.js';

const options = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(name|out|traces)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Use --traces=FILE --name=NAME --out=REPORT');
  options[match[1]] = match[2];
}
if (!options.traces || !options.out) throw new Error('Choose a controls corpus and an unused report path.');
const rootDir = fileURLToPath(new URL('../',import.meta.url));
const raw = await readFile(options.traces);
if (raw.length > 12 * 1048576) throw new Error('Oversized control corpus.');
const corpus = JSON.parse(raw), densities = ['sparse','medium','dense'];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const script = name => readFile(new URL('../' + name,import.meta.url));
const sourceHash = await hashData(corpus.source);
if (corpus.captureHarness?.profile !== 'controls' || !Array.isArray(corpus.fixtures) || corpus.fixtures.length !== 3 ||
    digest(await script('scripts/create-sound-qualification-fixtures.mjs')) !== corpus.captureHarness.sha256) throw new Error('Use current completed physical controls.');
const inventory = await collectInstrumentArtifactProfiles({ rootDir });
const descriptors = await describeNativeInstrumentEngines(await computeInstrumentArtifacts(inventory.files,inventory.profiles));
const packs = ['artificial-choir','fm-forge','plucked-garden','liquid-drawbars','ensemble-identities','struck-materials','wind-bodies','friction-bodies'];
const observations = [];
for (const density of densities) {
  const trace = await admitRecordedSoundFixture(corpus.fixtures.find(value => value.density === density));
  const file = await readFile(path.join(path.dirname(options.traces),density + '-world-capture.json'));
  if (file.length > 32 * 1048576) throw new Error('Oversized source capture.');
  const capture = JSON.parse(file), bounds = { maxBytes: 32 * 1048576, maxNodes: 2000000 };
  if (trace.sourceHash !== sourceHash || capture.sourceHash !== sourceHash || await hashData(capture.initial) !== trace.checkpointHash ||
      await hashData(capture.batches,bounds) !== trace.factHash || await hashData({ ...capture, intents: trace.revoice.intents },bounds) !== trace.revoice.sourceCanonicalHash)
    throw new Error('Fixture drift in ' + density);
  const facts = new Map();
  for (const batch of capture.batches) for (const fact of batch.facts) {
    if (facts.has(fact.eventId)) throw new Error('Duplicate control root');
    facts.set(fact.eventId,fact);
  }
  const onsets = trace.revoice.intents.filter(intent => intent.kind === 'begin');
  for (const intent of onsets) {
    const cause = intent.performanceCause, fact = facts.get(cause?.eventId);
    if (!fact || !intent.sourceEventIds.includes(cause.eventId) || fact.actorId !== intent.actorId ||
        await hashData(captureInstrumentCause(fact)) !== await hashData(cause)) throw new Error('Physical source lost its recorded root');
  }
  observations.push({ density, onsets, fixtureHash: trace.fixtureHash, factHash: trace.factHash });
}
const rows = [];
for (const pack of packs) {
  const source = JSON.parse(await script('content/sounds/' + pack + '.json'));
  const compiled = await compileSoundContent(source, { targets: descriptors.map(descriptor => ({ descriptor })) });
  for (const patch of compiled.prepared.patches) {
    const definition = patch.definition, descriptor = descriptors.find(row => row.engineId === definition.engineId);
    const bindings = (definition.causalBindings || []).filter(binding => binding.enabled !== false);
    if (!bindings.length) continue;
    const resolver = compileInstrumentPerformance(definition,descriptor.parameters);
    const controls = bindings.map(binding => ({ id: binding.id, sourceKind: binding.sourceKind, field: binding.payloadField, target: binding.target,
      unit: binding.unit, runs: [] }));
    for (const { density, onsets } of observations) {
      const measured = controls.map(() => ({ density, applied: 0, otherSource: 0, missing: 0, changed: 0, minimum: null, maximum: null }));
      for (const intent of onsets) {
        const output = resolver.resolve({},0,intent), baseline = resolver.resolve({},0,{ ...intent, performanceCause: null });
        for (const [index,binding] of bindings.entries()) {
          const outcome = output.bindingOutcomes.find(row => row.id === binding.id), row = measured[index];
          if (binding.sourceKind !== intent.performanceCause.sourceKind) { row.otherSource++; continue; }
          if (outcome?.state !== 'applied' || outcome.sourceEventId !== intent.performanceCause.eventId || outcome.sourceUnit !== binding.unit) { row.missing++; continue; }
          row.applied++;
          const result = output.values[binding.target];
          if (!Number.isFinite(result)) throw new Error('Nonfinite realized control.');
          row.minimum = Math.min(row.minimum ?? result,result); row.maximum = Math.max(row.maximum ?? result,result);
          if (result !== baseline.values[binding.target]) row.changed++;
        }
      }
      controls.forEach((control,index) => control.runs.push(measured[index]));
    }
    rows.push({ patchId: definition.id, revision: definition.revision, definitionHash: patch.definitionHash, artifactHash: descriptor.artifactHash, controls });
  }
}
const unresolved = rows.flatMap(row => row.controls.filter(control => control.runs.some(run => !run.applied || run.missing) ||
  !control.runs.some(run => run.changed)).map(control => row.patchId + '/' + control.id));
const result = { schema: 'physical-sound-binding-qualification/v1', sourceHash, corpusHash: digest(raw), captureHarness: corpus.captureHarness,
  scope: 'Measured control resolution against recorded world facts. No rendered sound, continuous gesture, hardware or listening verdict.',
  traces: observations.map(({ density, onsets, fixtureHash, factHash }) => ({ density, onsets: onsets.length, fixtureHash, factHash })),
  rows, unresolved, passed: rows.length > 0 && !unresolved.length };
await writeFile(options.out,JSON.stringify(result,null,2)+'\n',{ flag: 'wx' });
console.log(JSON.stringify({ patches: rows.length, bindings: rows.reduce((n,row) => n + row.controls.length,0), unresolved }));
if (!result.passed) process.exitCode = 1;
