import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createPocketFoundryScore } from '../js/app/procgen/workstation/PocketFoundryScore.js';
import { createCausalMusicEngine } from '../js/app/procgen/workstation/CausalMusicEngine.js';
import { solveOriginalShapeRefinement } from '../js/app/resources/ShapeBodyRefinement.js';
import { solveShapeBody } from '../js/app/resources/ShapeBodySolver.js';
import { createOriginalShapeBodySource, ORIGINAL_SHAPE_BODY_IDS } from '../js/midi/content/OriginalShapeMeshes.js';
import { renderShapeBodyCalibration } from '../js/app/resources/ShapeBodyCalibration.js';
import { selectShapeBodyTier } from '../js/midi/content/ShapeBodyAsset.js';
import { createShapeBodyRecipe } from '../js/midi/content/ShapeBodyRecipe.js';
import { compileSoundContent } from '../js/midi/content/SoundContentCompiler.js';
import { createSampleMapResolver } from '../js/midi/content/SampleInstrumentMap.js';
import { measureSoundRender } from '../js/midi/qualification/SoundRenderAnalysis.js';
import { decodeQualificationFloatWav } from '../js/midi/qualification/SoundQualificationWav.js';
import { createActualScoredWorldFactory } from '../test/helpers/actualScoredWorld.js';
import { loadProcgenMasks } from './bench-procgen-lanes.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { collectInstrumentArtifactProfiles } from './InstrumentArtifactClosure.js';
import { computeInstrumentArtifacts } from '../js/runtime/InstrumentArtifactManifest.js';
import { hashData } from '../js/core/CanonicalData.js';

const options = {};
for (const arg of process.argv.slice(2)) {
  const parsed = /^--(name|out)=(.+)$/.exec(arg);
  if (!parsed || options[parsed[1]]) throw new Error('Use --name and --out.');
  options[parsed[1]] = parsed[2];
}
const rootDir = fileURLToPath(new URL('../', import.meta.url));
const profiles = await collectInstrumentArtifactProfiles({ rootDir });
const artifacts = await computeInstrumentArtifacts(profiles.files, profiles.profiles);
const descriptor = (await describeNativeInstrumentEngines(artifacts)).find(row => row.engineId === 'worklet-sample');
const hash = createHash('sha256');
for (const name of ['js/app/resources/ShapeBodySolver.js','js/midi/content/ShapeBodyAsset.js','js/app/resources/ShapeBodyRefinement.js',
  'js/midi/content/OriginalShapeMeshes.js','js/app/resources/ShapeBodyCalibration.js','js/midi/content/ShapeBodyRecipe.js'])
  hash.update(name).update(await readFile(rootDir + name));
const sourceHash = hash.digest('hex');
const report = { schema: 'pocket-foundry-matrix/v1', agent: options.name, node: process.version, sourceHash, engineHash: descriptor.artifactHash,
  scope: 'Pinned Node build. Original solids and signed site PCM. Material assumptions are authored. Numerical mesh agreement is reported separately from algebraic convergence. No automatic tier substitution, acoustic or listening qualification.',
  shapes: [], tiers: [], scenes: [] };
const settings = { estimatedPeakBytes: 128 * 1048576, yieldControl: async () => {} };
const bodies = [];
for (const shapeId of ORIGINAL_SHAPE_BODY_IDS) {
  const { coarse, receipt } = await solveOriginalShapeRefinement({ shapeId, solverBuildHash: sourceHash, comparisonBuildHash: sourceHash }, settings);
  const rebuilt = await solveShapeBody({ source: createOriginalShapeBodySource(shapeId), solverBuildHash: sourceHash }, settings);
  assert.equal(coarse.assetHash, rebuilt.assetHash);
  assert.equal(coarse.validation.rigidModes, 6);
  assert.ok(coarse.validation.largestRelativeResidual < 1e-9);
  bodies.push(coarse);
  report.shapes.push({ shapeId, assetHash: coarse.assetHash, rebuildMatched: true, residual: coarse.validation.largestRelativeResidual,
    mesh: { status: receipt.status, ...receipt.summary, parentVolumeError: receipt.geometricEvidence.maximumParentVolumeRelativeError,
      coarse: receipt.coarse.vertices, fine: receipt.fine.vertices, receiptHash: receipt.receiptHash } });
}
const worldFor = await createActualScoredWorldFactory({ masks: await loadProcgenMasks() });
let reference = null;
for (const sampleRate of [44100,48000,96000]) for (const modeCount of [8,16,32]) {
  const sources = [];
  for (const asset of bodies) {
    const row = { shape: asset.id, sampleRate, modeCount };
    report.tiers.push(row);
    let tier;
    try { tier = selectShapeBodyTier(asset, { modeCount, sampleRate }); }
    catch (error) {
      if (!error.message.includes('enough supported audible modes')) throw error;
      row.status = 'insufficient-audible-modes'; continue;
    }
    const calibration = await renderShapeBodyCalibration({ asset, sampleRate, modeCount, seconds: 1 }, settings);
    const recipe = await createShapeBodyRecipe({ asset, calibration });
    const { prepared } = await compileSoundContent(recipe.source, { targets: [{ descriptor }] });
    const patch = prepared.patches[0];
    assert.equal(patch.state, 'definition-admitted');
    const definition = patch.archivedDefinition;
    const selection = createSampleMapResolver(definition.sampleMap, definition.sampleRefs, {
      patchId: definition.id, patchRevision: definition.revision, rendererProfile: definition.sampleMap.rendererProfile });
    const sites = calibration.files.map(file => {
      const { planes } = decodeQualificationFloatWav(file.bytes);
      const measured = measureSoundRender(planes, sampleRate);
      assert.ok(measured.rms > 0 && measured.peak <= .80001 && !measured.clippedSamples && !measured.nonfiniteSamples);
      const chosen = selection({ version: 1, kind: 'begin', worldId: 'contact', generation: 1, laneId: 0, actorId: 1,
        onsetId: 'same-strike', sampleGesture: file.siteId, pitch: { cents: 6900 }, velocity01: .6 });
      assert.equal(chosen.assetHash, file.hash);
      assert.ok(!chosen.selection.neutralFallback);
      return { id: file.siteId, firstFrame: Math.min(...planes.map(plane => plane.findIndex(value => value !== 0))),
        centroidHz: measured.spectralCentroidHz, decay60Seconds: measured.decay60Seconds, censored: measured.decayCensored,
        peak: measured.peak, rms: measured.rms, pcmHash: file.manifest.pcmHash };
    });
    assert.equal(new Set(sites.map(site => site.firstFrame)).size, 1);
    assert.ok(sites[0].firstFrame >= 0);
    const frequencies = sites.map(site => site.centroidHz);
    assert.ok(Math.max(...frequencies) - Math.min(...frequencies) > 1);
    Object.assign(row, { status: 'measured', salience: tier.retainedSalience01, sites });
    sources.push({ reference: { schema: 'lemmings-sound-reference/v1', packHash: prepared.contentHash, patchId: definition.id,
      revision: definition.revision, definitionHash: patch.definitionHash, definition, engineRequirement: patch.engineRequirement, assetHashes: [...patch.dependencies].sort() },
    overview: { id: asset.id, solver: asset.solver, assetHash: asset.assetHash, sampleRate, modeCount }, contract: recipe.receipt });
  }
  if (sources.length !== 3) continue;
  const { scene, recipe } = await createPocketFoundryScore({ sourceHash, descriptor,
    bundle: { schema: 'lemmings-pocket-foundry-sources/v1', sampleRate, modeCount, sources } });
  const owner = await worldFor(recipe.initialTerrainLayout, { recipe, scene });
  const engine = createCausalMusicEngine({ getGraph: () => scene.causalMappings });
  const strikes = [];
  try {
    owner.world.configurePhysicalAuthoring(scene.causalMappings, []);
    owner.world.soundEvents.onBatch.on(batch => {
      for (const intent of engine.processBatch(batch)) if (intent.kind === 'begin')
        strikes.push([batch.tick, intent.actorId, intent.laneId, intent.sampleGesture, intent.scoreTime.sourceTimeMs]);
    });
    for (let i = 0; i < 800; ++i) owner.world.step();
    assert.equal(new Set(strikes.map(row => row[2] + ':' + row[3])).size, 9);
    const timeline = await hashData(strikes);
    if (reference) assert.equal(timeline, reference); else reference = timeline;
    report.scenes.push({ modeCount, sampleRate, timeline, strikes: strikes.length, first: strikes.slice(0,3) });
  } finally { engine.dispose(); await owner.dispose(); }
}
assert.ok(report.scenes.length >= 3);
if (options.out) await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ shapes: report.shapes.map(row => row.mesh.status), tiers: report.tiers.length, scenes: report.scenes.length }));
