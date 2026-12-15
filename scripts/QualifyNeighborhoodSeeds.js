// Executed inside the immutable qualification origin by Playwright.
export async function qualifyNeighborhoodSeeds({ source, traces, artifacts, applicationBuildId, patchId }) {
  const { describeNativeInstrumentEngines } = await import('/js/app/midi-ui/NativeInstrumentSchema.js');
  const { compileSoundContent } = await import('/js/midi/content/SoundContentCompiler.js');
  const { generatePatchNeighborhood } = await import('/js/midi/content/PatchNeighborhood.js');
  const { admitRecordedSoundFixture } = await import('/js/midi/qualification/SoundQualificationPlan.js');
  const { createSharedSoundQualificationRenderer } = await import('/js/midi/qualification/SharedSoundQualificationRenderer.js');
  const { createQualificationMaterial } = await import('/js/midi/qualification/QualificationMaterial.js');
  const { measureSoundRender, compareSoundFeatures } = await import('/js/midi/qualification/SoundRenderAnalysis.js');
  const { hashData } = await import('/js/core/CanonicalData.js');
  const descriptors = await describeNativeInstrumentEngines(artifacts);
  const { prepareSoundContentPack } = await import('/js/midi/content/SoundContentPack.js');
  const prepared = source.circuitVoice ? await prepareSoundContentPack(source.pack, { engineDescriptors: descriptors }) :
    (await compileSoundContent(source, { targets: descriptors.map(descriptor => ({ descriptor })) })).prepared;
  const patch = prepared.patches.find(row => row.definition.id === patchId && row.state === 'definition-admitted');
  if (!patch) throw new Error('Choose a current playable parent for neighborhood qualification.');
  const descriptor = descriptors.find(row => row.engineId === patch.definition.engineId);
  const reference = { schema: 'lemmings-sound-reference/v1', packHash: prepared.contentHash, patchId,
    revision: patch.definition.revision, definitionHash: patch.definitionHash, engineRequirement: patch.engineRequirement,
    assetHashes: [...patch.dependencies].sort(), definition: patch.archivedDefinition };
  const fixtures = [];
  for (const density of ['sparse', 'dense']) {
    const matches = traces.filter(row => row.density === density);
    if (matches.length !== 1) throw new Error('Provide one covered physical trace at each required density.');
    fixtures.push(await admitRecordedSoundFixture(matches[0]));
  }
  const counts = { requested: 64, compiled: 0, rejected: 0, rendered: 0, capacityRefusals: 0, failures: 0, similarToParent: 0 };
  const baseline = new Map(), signature = new Set(), rows = [];
  const rate = 48000;
  const render = async (compiled, target, parent) => {
    const material = createQualificationMaterial({ prepared: compiled, patch: target, engineDescriptors: descriptors });
    const renderer = createSharedSoundQualificationRenderer({ getAssets: material.getAssets });
    const plan = { applicationBuildId, descriptor, fixtures, definition: target.archivedDefinition, definitionHash: target.definitionHash,
      source: { patchIdentity: target.identity, definitionHash: target.definitionHash, contentHash: compiled.contentHash } };
    const observations = {};
    try {
      for (const fixture of fixtures) {
        let lease;
        try {
          lease = await renderer.render(plan, { id: 'seed-' + fixture.density, fixtureId: fixture.id, fixtureHash: fixture.fixtureHash, sampleRate: rate, controls: {} });
          const metrics = measureSoundRender(lease.planes, rate);
          const starts = fixture.revoice.intents.filter(intent => intent.kind === 'begin').length;
          if (metrics.nonfiniteSamples || metrics.clippedSamples || !(metrics.rms > 1e-8) || lease.semanticReceipt.begins !== starts ||
              lease.semanticReceipt.sourceCanonicalHash !== fixture.revoice.sourceCanonicalHash)
            throw new Error('Invalid finite range, silent render or changed source ancestry.');
          if (parent) baseline.set(fixture.density, metrics);
          const original = baseline.get(fixture.density);
          const comparison = parent || !original ? null : compareSoundFeatures(original, metrics);
          observations[fixture.density] = { status: 'rendered', starts, peak: metrics.peak, rms: metrics.rms, centroidHz: metrics.spectralCentroidHz,
            pcmHash: lease.manifest.pcmHash, comparison };
          if (!parent) { counts.rendered++; if (comparison?.nearDuplicate) counts.similarToParent++; }
        } catch (error) {
          const refused = error.code === 'intent-voice-capacity' && fixture.density === 'dense';
          observations[fixture.density] = { status: refused ? 'capacity' : 'failed', code: error.code || null, message: error.message.slice(0, 256) };
          if (!refused) counts.failures++;
          else if (!parent) counts.capacityRefusals++;
        } finally { lease?.release(); }
      }
    } finally {
      const closed = renderer.dispose(), released = material.dispose();
      await Promise.all([closed.completion, released.completion]);
      if (closed.outcome !== 'complete' || released.outcome !== 'complete') throw new Error('Unresolved campaign resources.');
    }
    return observations;
  };
  const parent = await render(prepared, patch, true);
  if (counts.failures) throw new Error('Parent unavailable ' + JSON.stringify(parent));
  for (let seed = 0; seed < counts.requested; seed++) {
    const input = { prepared, reference, descriptor, seed, count: 1 };
    const batch = await generatePatchNeighborhood(input), candidate = batch.candidates[0];
    const replay = (await generatePatchNeighborhood(input)).candidates[0];
    if (candidate.state !== replay.state || candidate.reference?.packHash !== replay.reference?.packHash || candidate.code !== replay.code)
      throw new Error('Non-deterministic generation for seed ' + seed);
    if (candidate.state !== 'compiled') { counts.rejected++; rows.push({ seed, status: 'rejected', code: candidate.code, reason: candidate.reason }); continue; }
    counts.compiled++;
    const parameterHash = await hashData(candidate.reference.definition.parameters);
    const repeated = signature.has(parameterHash); signature.add(parameterHash);
    const observations = await render(candidate.compiled.prepared, candidate.compiled.prepared.patches[0], false);
    rows.push({ seed, parameterHash, repeated, duplicateLike: candidate.duplicateLike, contentHash: candidate.reference.packHash,
      definitionHash: candidate.reference.definitionHash, observations });
  }
  return { schema: 'patch-neighborhood-render-campaign/v1', patchId, definitionHash: reference.definitionHash, applicationBuildId,
    engine: patch.engineRequirement, sampleRate: rate, counts, distinctParameterSets: signature.size,
    fixtures: fixtures.map(f => ({ density: f.density, fixtureHash: f.fixtureHash, durationSeconds: f.durationSeconds, sourceHash: f.revoice.sourceCanonicalHash })),
    parent, rows, listening: 'pending', scope: 'Physical trace replay in offline browser PCM. Level-normalized similarity is a review signal.' };
}
