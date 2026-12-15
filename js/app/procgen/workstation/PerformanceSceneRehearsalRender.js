import { createEffectSourceSampler } from '../../midi-ui/EffectSourceBindings.js';
import { sceneSympatheticBodyModel, SCENE_SYMPATHETIC_REQUIREMENT } from './SceneSympatheticBody.js';
import { prepareScenePreparedSurfaceRehearsal, renderScenePreparedSurfaceRehearsal } from './ScenePreparedSurfaceRehearsal.js';
import { SCENE_PREPARED_SURFACE_REQUIREMENT } from './ScenePreparedSurface.js';
import { prepareSceneCavityRehearsal } from './SceneCavityRehearsal.js';
import { SCENE_CAVITY_REQUIREMENT } from './SceneCavityBody.js';
import { createCausalRenderTiming } from '../../midi-ui/CausalRenderTiming.js';
import { inspectSceneStationRehearsal, sceneStationRehearsalReceipt } from './SceneStationPolicy.js';
import { prepareSceneRehearsalLane, sceneOwnedMaterialReceipt } from './SceneRehearsalLane.js';
import { NATIVE_OFFLINE_SOURCE_IDS } from '../../midi-ui/NativeOfflineProfile.js';
import { encodeNativeOfflineRender } from '../../resources/NativeOfflineEncoding.js';
import { prepareSceneEffectRack, sceneEffectSourceBindings, SCENE_EFFECT_RACK_REQUIREMENTS } from './SceneEffectRack.js';
import { prepareEffectGraphRevision, effectGraphHash } from '../../../midi/content/EffectGraphRevision.js';
import { createResonatorMorphGraph } from '../../../midi/content/ResonatorMorphGraph.js';
import { travelColorationValue } from '../../../midi/content/TravelColorationRecipes.js';
import { createOwnedEffectGraphKernel } from '../../midi-ui/OwnedEffectGraphKernel.js';
import { validatePerformanceSceneRecipe } from './PerformanceSceneRecipe.js';
import { verifySceneMorphMechanism, sceneMorphMechanismCost } from './SceneMorphMechanism.js';
import { canonicalDataText, hashData, freezeData, cloneData } from '../../../core/CanonicalData.js';
import { renderCausalOwnedTake, planCausalSourceRender, encodeCausalRenderWave } from '../../midi-ui/CausalOwnedRender.js';
import { createLaneMixState } from './LaneMixState.js';

const failure = message => Object.assign(new Error(message), { name: 'PerformanceSceneError', code: 'scene-rehearsal-render-unavailable' });
const digest = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
// A rectangular 200 ms window spans an integral number of cycles for all
// four bins. Keep analysis outside the audio callback and bound the work.
function measureKiln(left, right, frames, rate, intents) {
  const count = rate / 5, first = Math.floor((frames - count) / 2);
  if (first < 0) throw failure('The contact spectrum needs a complete window.');
  const starts = intents.filter(intent => intent.kind === 'begin');
  const sources = starts.slice(0, 8).map(intent => ({ actorId: intent.actorId, lane: intent.laneId,
    tick: intent.scoreTime.simTick, eventId: intent.sourceEventIds[0], instrument: intent.mappingId }));
  const bins = [220,440,660,880].map(hz => {
    let real = 0, imaginary = 0;
    for (let i = 0; i < count; i++) {
      const mid = (left[first + i] + right[first + i]) / 2, angle = 2 * Math.PI * hz * i / rate;
      real += mid * Math.cos(angle); imaginary += mid * Math.sin(angle);
    }
    return { hz, amplitude: Math.hypot(real, imaginary) * 2 / count };
  });
  return { firstFrame: first, frames: count, channel: 'mid', bins, sources, onsetCount: starts.length };
}

export async function renderPerformanceSceneRehearsal(input, { descriptors, buildId, signal, isCurrent = () => true, yieldControl = () => new Promise(resolve => setTimeout(resolve, 0)), maxWorkingBytes = 128 * 1048576 } = {}) {
  const check = () => { signal?.throwIfAborted(); if (!isCurrent()) throw failure('The rehearsal execution changed.'); };
  check(); const scene = cloneData(input?.scene, { maxBytes: 1048576, maxNodes: 65536 }), source = cloneData(input?.source, { maxBytes: 8 * 1048576, maxNodes: 524288 }), rate = input?.sampleRate;
  if (!scene || scene.schema !== 'lemmings-performance-scene/v1' || !Number.isSafeInteger(scene.cost?.lanes) || scene.cost.lanes < 1 || scene.cost.lanes > 8 || ![0, 1, 2, 4].includes(scene.cost.sharedBodies) ||
      !Array.isArray(scene.patchRefs) || scene.patchRefs.length !== scene.cost.lanes || !Array.isArray(scene.mix) || scene.mix.length !== scene.cost.lanes || !Number.isSafeInteger(scene.cost.maximumVoices) || scene.cost.maximumVoices < 1 || scene.cost.maximumVoices > 64 ||
      new Set(scene.patchRefs.map(row => row?.laneId)).size !== scene.cost.lanes || scene.patchRefs.some(row => typeof row?.laneId !== 'string' || !row.laneId.length || row.laneId.length > 128) ||
      scene.mix.some(row => !scene.patchRefs.some(patch => patch.laneId === row?.laneId) || typeof row.mute !== 'boolean' || typeof row.solo !== 'boolean') ||
      Object.keys(input).some(key => !['scene', 'sceneHash', 'source', 'sampleRate', 'recipe', 'nativeLanes', 'ownedLanes'].includes(key)) || ![44100, 48000, 96000].includes(rate) ||
      scene.sourceVersion?.hash !== buildId || await hashData(scene, { maxBytes: 1048576, maxNodes: 65536 }) !== input.sceneHash || source?.schema !== 'lemmings-scene-rehearsal-source/v1' || source.sceneHash !== input.sceneHash || source.initialTick !== 0 ||
      source.seed !== scene.seed || !Number.isFinite(source.sourceTimeMs) || source.sourceTimeMs < 0 || typeof source.worldId !== 'string' || !source.worldId.length || source.worldId.length > 256 || !Number.isSafeInteger(source.generation) || source.generation < 0 ||
      !Array.isArray(source.intents) || source.intents.length > 8192 || !Number.isSafeInteger(source.ticks) || source.ticks < 1 || source.ticks > 512 || !Number.isFinite(source.durationSeconds) || source.durationSeconds <= 0 || source.durationSeconds > 6.1 ||
      source.intents.some(intent => !Number.isSafeInteger(intent.laneId) || intent.laneId < 0 || intent.laneId >= scene.cost.lanes || !['local', ...(input.recipe?.initialPreparedSurface ? ['prepared-body'] : [])].includes(intent.route)) ||
      !Number.isSafeInteger(maxWorkingBytes) || maxWorkingBytes < 64 * 1048576) throw failure('This rehearsal needs an exact installed scene, a bounded complete private source and at most eight local lanes with exact owned material.');
  if (source.stations != null) {
    const stations = source.stations, profile = inspectSceneStationRehearsal(scene), requests = stations.requests, outcomes = stations.outcomes, pending = stations.pendingAtPrefixEnd;
    if (!profile.available || stations.schema !== 'lemmings-private-scene-stations/v1' || stations.policy !== profile.policy || stations.sceneHash !== input.sceneHash || stations.liveWorldArmedByRehearsal !== false || stations.liveFeedbackChanged !== false || stations.historicalPerformanceEvidence !== false || stations.maximumRequests !== profile.maximumRequests || !Array.isArray(requests) || requests.length > profile.maximumRequests || !Array.isArray(outcomes) || outcomes.length > requests.length || !Array.isArray(pending) || pending.length > requests.length || requests.some(row => row?.command?.kind !== 'assign-worker' || row.command.target?.generation !== source.generation || !Number.isSafeInteger(row.command.target?.actorId) || row.command.target.actorId < 0) || new Set(requests.map(row => row.command.id)).size !== requests.length || new Set(outcomes.map(row => row?.commandId)).size !== outcomes.length || outcomes.some(row => !requests.some(request => request.command.id === row?.commandId) || !['CommandApplied', 'CommandRejected'].includes(row.kind) || !Number.isSafeInteger(row.tick) || row.tick < 1 || row.tick > source.ticks) || new Set(pending).size !== pending.length || pending.some(id => !requests.some(row => row.command.id === id) || outcomes.some(row => row.commandId === id))) throw failure('The private station request/outcome ledger differs from the authored one-shot profile and captured prefix.');
  }
  const ownedLanes = input.ownedLanes ?? [];
  if (!Array.isArray(ownedLanes) || ownedLanes.length > 8 || new Set(ownedLanes.map(row => row?.sourceIndex)).size !== ownedLanes.length || ownedLanes.some(row => !row || Object.keys(row).some(key => !['sourceIndex', 'pcm', 'verifiedDependencyHashes'].includes(key)) || !Number.isSafeInteger(row.sourceIndex) || row.sourceIndex < 0 || row.sourceIndex >= scene.cost.lanes || NATIVE_OFFLINE_SOURCE_IDS.includes(scene.patchRefs[row.sourceIndex].reference.engineRequirement.engineId) || row.pcm != null && (!Number.isSafeInteger(row.pcm?.descriptor?.bytes) || row.pcm.descriptor.bytes < 1)) || ownedLanes.filter(row => row.pcm != null).length > 4 || ownedLanes.reduce((sum, row) => sum + (row.pcm?.descriptor?.bytes || 0), 0) > 16 * 1048576) throw failure('Owned rehearsal material has an invalid or oversized complete lane inventory.');
  const nativeLanes = input.nativeLanes ?? [];
  if (!Array.isArray(nativeLanes) || nativeLanes.length > 4 || new Set(nativeLanes.map(row => row?.sourceIndex)).size !== nativeLanes.length || nativeLanes.some(row => !row || Object.keys(row).some(key => !['sourceIndex', 'input'].includes(key)) || !Number.isSafeInteger(row.sourceIndex) || row.sourceIndex < 0 || row.sourceIndex >= scene.cost.lanes || !NATIVE_OFFLINE_SOURCE_IDS.includes(scene.patchRefs[row.sourceIndex].reference.engineRequirement.engineId) || !Array.isArray(row.input?.planes) || row.input.planes.length !== 2 || row.input.planes.some(plane => !(plane instanceof Float32Array))) || nativeLanes.reduce((bytes, row) => bytes + row.input.planes.reduce((sum, plane) => sum + plane.byteLength, 0), 0) > 32 * 1048576) throw failure('Native rehearsal PCM has an invalid or oversized complete lane inventory.');
  let bodyModel = null, bodyPlan = null, recipeHash = null, bodyRecipe = null, cavity = null, preparedSurface = null, sympathetic = null, effects = null;
  if (scene.cost.sharedBodies) {
    if (maxWorkingBytes < 96 * 1048576) throw failure('The complete shared-body rehearsal needs at least 96 MiB of admitted workspace.');
    const recipe = bodyRecipe = validatePerformanceSceneRecipe(input.recipe); recipeHash = await hashData(recipe, { maxBytes: 131072, maxNodes: 8192 });
    if (recipeHash !== scene.worldRecipeRef.hash || recipe.id !== scene.worldRecipeRef.id || recipe.sourceHash !== buildId || recipe.settings.laneCount !== scene.cost.lanes || !recipe.initialMorphMechanism && !recipe.initialCavityBody && !recipe.initialPreparedSurface && !recipe.initialSympatheticBody) throw failure('The shared rehearsal body needs the exact authored recipe and executing source.');
    if (recipe.initialSympatheticBody) { sympathetic = sceneSympatheticBodyModel(recipe.initialSympatheticBody, rate); bodyPlan = sympathetic.plan; if (sympathetic.bodyCount !== scene.cost.sharedBodies) throw failure('The authored network omitted a declared persistent body.'); }
    else if (recipe.initialPreparedSurface) { preparedSurface = await prepareScenePreparedSurfaceRehearsal({ scene, mechanism: recipe.initialPreparedSurface, source, sampleRate: rate, signal, yieldControl }); bodyPlan = preparedSurface.plan; check(); }
    else if (recipe.initialCavityBody) { cavity = await prepareSceneCavityRehearsal({ scene, mechanism: recipe.initialCavityBody, source, sampleRate: rate }); bodyPlan = prepareEffectGraphRevision(cavity.model.graph, { sampleRate: rate }); check(); }
    else { const mechanism = await verifySceneMorphMechanism(recipe.initialMorphMechanism, scene.causalMappings.instruments); check(); if (sceneMorphMechanismCost(mechanism).bodyCount !== scene.cost.sharedBodies) throw failure('The shared body count differs from the exact prepared strategy.'); bodyModel = await createResonatorMorphGraph(mechanism, rate); bodyPlan = prepareEffectGraphRevision(bodyModel.graph, { sampleRate: rate }); check(); }
  } else if (input.recipe != null) {
    const recipe = validatePerformanceSceneRecipe(input.recipe); recipeHash = await hashData(recipe, { maxBytes: 131072, maxNodes: 8192 });
    if (recipeHash !== scene.worldRecipeRef.hash || recipe.id !== scene.worldRecipeRef.id || recipe.sourceHash !== buildId || recipe.settings.laneCount !== scene.cost.lanes || !recipe.initialEffectRack) throw failure('The rehearsal rack needs its exact authored recipe and executing source.');
    effects = prepareSceneEffectRack(recipe.initialEffectRack, rate); check();
  }
  const rackRequirements = scene.requirements?.required?.filter(entry => entry.kind === 'renderer' && SCENE_EFFECT_RACK_REQUIREMENTS.includes(entry.id)) || [];
  if (effects ? rackRequirements.length !== 1 || rackRequirements[0].id !== effects.requirementId : rackRequirements.length) throw failure('The declared scene rack cannot be omitted or inserted as an unlisted mechanism.');
  if (!!cavity !== scene.requirements?.required?.some(entry => entry.kind === 'renderer' && entry.id === SCENE_CAVITY_REQUIREMENT) || !cavity && source.cavity != null) throw failure('The declared observed cavity route cannot be omitted or inserted into another private scene.');
  if (!!preparedSurface !== scene.requirements?.required?.some(entry => entry.kind === 'renderer' && entry.id === SCENE_PREPARED_SURFACE_REQUIREMENT) || !preparedSurface && source.preparedSurface != null) throw failure('The prepared-surface stream cannot be omitted or inserted into an unrelated private score.');
  if (!!sympathetic !== scene.requirements?.required?.some(entry => entry.kind === 'renderer' && entry.id === SCENE_SYMPATHETIC_REQUIREMENT)) throw failure('The anchored sympathetic route cannot be omitted or inserted into another private score.');
  if (!!bodyRecipe?.initialMorphMechanism?.controlSource !== !!source.bodyMotion) throw failure('A gate-driven body requires its declared complete actor-control attachment.');
  const sourceHash = await hashData(source, { maxBytes: 8 * 1048576, maxNodes: 524288 }), mix = createLaneMixState(); check(); mix.synchronize(scene.mix.map(row => ({ ...row, id: row.laneId })));
  const effectSources = effects?.cross ? sceneEffectSourceBindings(effects, scene.patchRefs.map(row => row.laneId)) : null, networkSources = sympathetic ? sceneEffectSourceBindings(sympathetic, scene.patchRefs.map(row => row.laneId)) : null, tapIds = [...new Set([...(effectSources?.laneIds || []), ...(networkSources?.laneIds || [])])];
  const frames = Math.ceil((source.durationSeconds + 0.5) * rate) + (bodyPlan?.maximumTailFrames || effects?.previewTailFrames || 0);
  const tapBytes = frames * tapIds.length * 8; if (!Number.isSafeInteger(tapBytes) || frames * 48 + tapBytes + (effects?.plan.stateBytes || 0) + 32 * 1048576 > maxWorkingBytes) throw failure('The complete simultaneous lane taps, mix and rack exceed the admitted rehearsal workspace.');
  const tapChannels = tapIds.map(() => [new Float32Array(frames), new Float32Array(frames)]), left = new Float64Array(frames), right = new Float64Array(frames), lanes = [], ownedMaterial = []; let outputFrames = 0;
  for (let index = 0; index < scene.patchRefs.length; index++) {
    const sourceMaterial = ownedLanes.find(row => row.sourceIndex === index) || null, lane = await prepareSceneRehearsalLane({ scene, source, sourceHash, buildId, sampleRate: rate, index, descriptors, sourceMaterial }), { row, reference, descriptor, intents, laneHash } = lane, state = mix.mix(row.laneId); check();
    if (preparedSurface?.profile.finite) { lanes.push({ laneId: row.laneId, sourceIndex: index, patchDefinitionHash: reference.definitionHash, sourceCanonicalHash: laneHash, begins: intents.filter(intent => intent.kind === 'begin').length, mix: state, frames: 0, realization: { method: 'finite-model-force-into-one-shared-body;no-dry-source-render' } }); continue; }
    const native = NATIVE_OFFLINE_SOURCE_IDS.includes(descriptor.engineId), preparedNative = nativeLanes.find(entry => entry.sourceIndex === index); let result;
    if (native) {
      if (!preparedNative) throw failure('This native scene lane needs its actual separately prepared OfflineAudioContext result.');
      const payload = preparedNative.input, manifest = payload.manifest, plan = await planCausalSourceRender({ ...lane.input, signal, maxPlanningBytes: maxWorkingBytes }); check();
      if (Object.keys(payload).some(key => !['mode', 'manifest', 'planes', 'firstFrame', 'endFrame', 'stemLaneIds'].includes(key)) || payload.mode !== 'causal-take' || payload.firstFrame !== 0 || payload.endFrame !== plan.outputEnd || payload.stemLaneIds?.length !== 0 || manifest?.schema !== 'lemmings-causal-audio-render/v1' || manifest.applicationBuildId !== buildId || manifest.sourceCanonicalHash !== laneHash || manifest.takeId !== plan.source.takeId || manifest.takeRevision !== plan.source.takeRevision || manifest.definitionHash !== reference.definitionHash || manifest.intentHash !== plan.intentHash || manifest.frames !== plan.outputFrames || manifest.sampleRate !== rate || manifest.timelineZeroSourceFrame !== 0 || manifest.exactEndSourceFrame !== plan.endFrame || manifest.tail?.mode !== 'boundary-release' || manifest.tail.maxSeconds !== 0.5 || manifest.effectGraph != null || manifest.nativeScheduling?.method !== 'native-offline-audio-context' || manifest.nativeScheduling.nativeSourceBackend !== descriptor.engineId || manifest.nativeScheduling.frames !== plan.outputEnd || !['engineId', 'engineVersion', 'artifactHash', 'parameterSchemaHash'].every(key => manifest.engineRequirement?.[key] === reference.engineRequirement[key])) throw failure('The native lane differs from its exact private source, engine, intent plan or completed frame interval.');
      result = await encodeNativeOfflineRender(payload, { signal, yieldControl, maxWorkingBytes: maxWorkingBytes - frames * 16 - 4 * 1048576 }); check();
    } else {
      if (preparedNative) throw failure('An owned lane cannot be replaced by unrelated native PCM.');
      result = await renderCausalOwnedTake(lane.input, { signal, yieldControl, maxWorkingBytes: maxWorkingBytes - frames * 16 - 4 * 1048576 }); check();
    }
    if (sourceMaterial) ownedMaterial.push(await sceneOwnedMaterialReceipt(sourceMaterial, reference));
    const file = result.files[0], count = file?.manifest.frames;
    if (result.files.length !== 1 || !Number.isSafeInteger(count) || count < 1 || count > frames || file.manifest.sampleRate !== rate || file.bytes.byteLength < 64 + count * 8) throw failure('A lane render exceeded its declared cue layout.');
    const view = new DataView(file.bytes.buffer, file.bytes.byteOffset, file.bytes.byteLength);
    if (view.getUint32(52, true) !== count * 8) throw failure('The owned lane WAV layout changed.');
    const tap = tapChannels[tapIds.indexOf(row.laneId)];
    const pan = state.pan, angle = (pan <= 0 ? pan + 1 : pan) * Math.PI / 2, c = Math.cos(angle), s = Math.sin(angle);
    for (let first = 0; first < count; first += 16384) {
      check(); const end = Math.min(count, first + 16384);
      for (let frame = first; frame < end; frame++) { const l = view.getFloat32(56 + frame * 8, true), r = view.getFloat32(60 + frame * 8, true);
        const mixedLeft = state.gain * (pan <= 0 ? l + r * c : l * c), mixedRight = state.gain * (pan <= 0 ? r * s : r + l * s); left[frame] += mixedLeft; right[frame] += mixedRight; if (tap) { tap[0][frame] = mixedLeft; tap[1][frame] = mixedRight; } }
      await yieldControl();
    }
    outputFrames = Math.max(outputFrames, count); lanes.push({ laneId: row.laneId, sourceIndex: index, patchDefinitionHash: reference.definitionHash, sourceCanonicalHash: laneHash, intentHash: file.manifest.intentHash,
      begins: intents.filter(intent => intent.kind === 'begin').length, mix: state, frames: count, sourcePcmHash: file.manifest.pcmHash, tail: file.manifest.tail, realization: native ? { method: 'native-offline-audio-context;worker-encoded-and-mixed', nativeScheduling: file.manifest.nativeScheduling, crossBrowserBitIdentity: false } : { method: 'owned-worker-source' } });
  }
  let bodyReceipt = null;
  if (sympathetic) {
    const graph = await createOwnedEffectGraphKernel({ definition: sympathetic.model.graph, sampleRate: rate }), sampler = createEffectSourceSampler(networkSources, tapIds, tapChannels), sourceFrames = outputFrames; outputFrames += bodyPlan.maximumTailFrames;
    if (outputFrames > frames) throw failure('The anchored network exceeded its admitted source and complete body tail.');
    let maximumBodyEnergy = 0;
    try {
      for (let first = 0; first < outputFrames; first += 4096) { check(); const end = Math.min(outputFrames, first + 4096);
        for (let frame = first; frame < end; frame++) { const sourceLeft = frame < sourceFrames ? Math.fround(left[frame]) : 0, sourceRight = frame < sourceFrames ? Math.fround(right[frame]) : 0; graph.sample(sourceLeft, sourceRight, sampler.fill(sourceLeft, sourceRight, frame), sampler.present); left[frame] = graph.leftSample; right[frame] = graph.rightSample; }
        graph.assertHealthy(); const health = graph.diagnostics().sympatheticStates[0]; if (!health || health.bodies.length !== sympathetic.bodyCount) throw failure('The private network omitted a persistent body.'); maximumBodyEnergy = Math.max(maximumBodyEnergy, ...health.bodies.map(body => body.energy)); await yieldControl();
      }
      const health = graph.diagnostics().sympatheticStates[0]; if (health.faults || health.muted) throw failure('The owned network faulted during its declared tail.');
      bodyReceipt = { kind: 'anchored-sympathetic-network', sourceBindings: networkSources, strategy: sympathetic.strategy, bodyCount: sympathetic.bodyCount, modeCount: sympathetic.modeCount, graphHash: graph.hash, mapHash: await hashData(sympathetic.mechanism), rootBody: sympathetic.mechanism.rootBody, anchors: sympathetic.mechanism.anchors, ...(sympathetic.mechanism.sourceInstrumentIds ? { sourceInstrumentIds: sympathetic.mechanism.sourceInstrumentIds, ...(sympathetic.mechanism.bodySourceRoutes ? { bodySourceRoutes: sympathetic.mechanism.bodySourceRoutes, excitationPolicy: 'per-body-declared-lane-audio-inputs' } : {}) } : {}),
        sourceOnsets: source.intents.filter(intent => intent.kind === 'begin').length, semanticOnsetsAdded: 0, faults: health.faults, modeledMaximumBodyEnergy: maximumBodyEnergy, sourceFrames, tailFrames: bodyPlan.maximumTailFrames, tailPolicy: 'declared-complete-network-tail;no-replayed-live-macro-gestures', historicalPerformanceEvidence: false, acousticReceipt: false };
    } finally { graph.panic(); }
  }
  if (preparedSurface) {
    const sourceFrames = Math.max(outputFrames, Math.ceil(source.durationSeconds * rate)); outputFrames = sourceFrames + bodyPlan.maximumTailFrames;
    if (outputFrames > frames) throw failure('The shared surface exceeded its admitted source and complete tail window.');
    bodyReceipt = await renderScenePreparedSurfaceRehearsal({ prepared: preparedSurface, left, right, sourceFrames, outputFrames, signal, yieldControl }); check();
  }
  if (bodyModel) {
    const mechanism = bodyRecipe.initialMorphMechanism, begin = source.intents.find(intent => intent.kind === 'begin' && intent.mappingId === mechanism.instrumentId);
    if (!begin) throw failure('A shared-body rehearsal needs its actual complete matching journey source; no synthetic onset is inserted.');
    const controls = [], controlTiming = createCausalRenderTiming({ boundary: { state: { sourceTimeMs: source.sourceTimeMs } }, finalBoundaryState: { sourceTimeMs: source.sourceTimeMs + source.durationSeconds * 1000 } }, rate); let lastFrame = -1, lastValue = null, ended = false;
    const actorControls = mechanism.controlSource ? source.bodyMotion?.controls : null;
    if (mechanism.controlSource && (source.bodyMotion?.schema !== 'lemmings-private-scene-body-motion/v1' || source.bodyMotion.historicalPerformanceEvidence !== false || !Array.isArray(actorControls) || actorControls.length < 1 || actorControls.length > 8192 || source.bodyMotion.owner?.source?.voiceId !== begin.voiceId || source.bodyMotion.owner?.instrumentId !== begin.mappingId || actorControls[0].cause !== 'first-accepted-gate-onset' || actorControls[0].signedDistancePixels !== 0)) throw failure('The gate-driven body needs its complete actual private actor-control stream.');
    for (const intent of actorControls || source.intents) {
      if (actorControls && (intent.schema !== 'lemmings-scene-body-motion-control/v1' || intent.kind !== 'control' || intent.worldId !== begin.worldId || intent.generation !== begin.generation || intent.actorId !== begin.actorId || intent.voiceId !== begin.voiceId || intent.instrumentId !== begin.mappingId || !Number.isSafeInteger(intent.sourceTick) || intent.sourceTick < 1 || intent.sourceTick > source.ticks || !Number.isSafeInteger(intent.sourceSequence) || intent.sourceSequence < 1 || !Array.isArray(intent.sourceEventIds) || !intent.sourceEventIds.length || !Number.isFinite(intent.signedDistancePixels) || Math.abs(intent.signedDistancePixels) > 2e9)) throw failure('An actor body control differs from its exact gate onset, actor or complete source frontier.');
      if (!actorControls && (intent.voiceId !== begin.voiceId || intent.generation !== begin.generation || intent.mappingId !== begin.mappingId)) continue;
      if (ended) throw failure('The bound journey contains a control after its source end.');
      if (!Number.isFinite(intent.scoreTime?.sourceTimeMs) || intent.scoreTime.sourceTimeMs < source.sourceTimeMs || intent.scoreTime.sourceTimeMs > source.sourceTimeMs + source.durationSeconds * 1000) throw failure('A body control lies outside the captured source clock.');
      const frame = controlTiming.frameFor(intent); if (frame > Math.ceil(source.durationSeconds * rate)) throw failure('A body control lies outside the captured source clock.'); if (frame < lastFrame) throw failure('The body route is not in canonical source order.'); lastFrame = frame;
      if (intent.kind === 'end') { ended = true; continue; }
      const distance = actorControls ? intent.signedDistancePixels : intent.articulationState?.signedDistancePixels; if (!Number.isFinite(distance)) continue;
      const value = Math.fround(travelColorationValue(bodyModel.control, distance)); if (value === lastValue) continue; lastValue = value;
      controls.push({ frame, value, ...(actorControls ? { cause: intent.cause, sourceTick: intent.sourceTick, sourceSequence: intent.sourceSequence } : { intentId: intent.intentId }), sourceEventIds: intent.sourceEventIds, signedDistancePixels: distance });
    }
    const graph = await createOwnedEffectGraphKernel({ definition: bodyModel.graph, sampleRate: rate }), sourceFrames = outputFrames; outputFrames += bodyPlan.maximumTailFrames;
    if (outputFrames > frames) throw failure('The shared body exceeded its admitted source and tail window.'); let cursor = 0;
    for (let first = 0; first < outputFrames; first += 4096) {
      check(); const end = Math.min(outputFrames, first + 4096);
      for (let frame = first; frame < end; frame++) { while (cursor < controls.length && controls[cursor].frame <= frame) { const control = controls[cursor++]; graph.update(bodyModel.control.nodeId, { morph01: control.value }); }
        graph.sample(frame < sourceFrames ? Math.fround(left[frame]) : 0, frame < sourceFrames ? Math.fround(right[frame]) : 0); left[frame] = graph.leftSample; right[frame] = graph.rightSample; }
      await yieldControl();
    }
    const diagnostics = graph.diagnostics(), states = bodyModel.bodyCount === 2 ? diagnostics.blendBodyStates : diagnostics.pairedBodyStates, health = states[0]; if (states.length !== 1 || !health || health.faults || bodyModel.bodyCount === 2 && health.bodyCount !== 2 || cursor !== controls.length) throw failure('The shared rehearsal body faulted or omitted a physical control.');
    bodyReceipt = { ...sceneMorphMechanismCost(mechanism), graphHash: graph.hash, mapHash: bodyModel.mapHash, profileIdentity: bodyModel.profileIdentity, recipeHash, sourceVoiceId: begin.voiceId, sourceGeneration: begin.generation, instrumentId: begin.mappingId, ...(actorControls ? { controlSource: mechanism.controlSource, sourceActorId: begin.actorId, bodyMotionHash: await hashData(source.bodyMotion, { maxBytes: 4 * 1048576, maxNodes: 262144 }) } : {}), controlCount: controls.length, controlScheduleHash: await hashData(controls, { maxBytes: 4 * 1048576, maxNodes: 262144 }), firstControlFrame: controls[0]?.frame ?? null, lastControlFrame: controls.at(-1)?.frame ?? null,
      finalMorph01: health.morph01, sourceFrames, tailFrames: bodyPlan.maximumTailFrames, tailPolicy: 'declared-maximum-body-tail-after-last-source-output;hard-owned-deadline', semanticOnsetsAdded: 0, faults: health.faults, energy: health.energy, inputWork: health.inputWork, positiveLoss: health.positiveLoss, physicalTakeEvidence: false, acousticReceipt: false };
    graph.panic(); check();
  }
  if (cavity) {
    const graph = await createOwnedEffectGraphKernel({ definition: cavity.model.graph, sampleRate: rate }), sourceFrames = outputFrames; outputFrames += bodyPlan.maximumTailFrames;
    if (outputFrames > frames) throw failure('The private cavity exceeded its admitted source and complete body tail.');
    let maximumBodyEnergy = 0;
    for (let first = 0; first < outputFrames; first += 4096) { check(); const end = Math.min(outputFrames, first + 4096);
      for (let frame = first; frame < end; frame++) { graph.sample(frame < sourceFrames ? Math.fround(left[frame]) : 0, frame < sourceFrames ? Math.fround(right[frame]) : 0); left[frame] = graph.leftSample; right[frame] = graph.rightSample; }
      graph.assertHealthy(); const health = graph.diagnostics().sympatheticStates[0]; if (!health || health.bodies.length !== cavity.profile.bodyCount) throw failure('The private cavity renderer omitted its exact body inventory.'); maximumBodyEnergy = Math.max(maximumBodyEnergy, ...health.bodies.map(body => body.energy)); await yieldControl();
    }
    const health = graph.diagnostics().sympatheticStates[0];
    bodyReceipt = { kind: 'authored-cavity', strategy: cavity.profile.strategy, bodyCount: cavity.profile.bodyCount, retainedBodiesDeclared: cavity.profile.retainedBodies, modeCount: cavity.profile.modeCount, mapId: cavity.model.mapId, mapRevision: cavity.model.mapRevision, bodyIdentityHash: cavity.model.bodyIdentityHash, geometryHash: cavity.geometryHash, graphHash: graph.hash, sourceOnsets: cavity.sourceOnsets, semanticOnsetsAdded: 0, faults: health.faults, modeledMaximumBodyEnergy: maximumBodyEnergy, sourceFrames, tailFrames: bodyPlan.maximumTailFrames, recipeHash, tailPolicy: 'declared-complete-tail-after-real-source-output', geometryPolicy: source.cavity.policy, targetBindings: cavity.model.bindings, historicalPerformanceEvidence: false, acousticReceipt: false };
    graph.panic(); check();
  }
  let effectReceipt = null;
  if (effects) {
    const sourceFrames = outputFrames; outputFrames += effects.previewTailFrames;
    if (outputFrames > frames) throw failure('The scene rack exceeded its admitted source and tail window.');
    effectReceipt = { latencyFrames: effects.plan.latencyFrames, latencyPolicy: effects.rack.graph.latencyPolicy, definitionHash: await hashData(effects.rack.graph, { maxBytes: 65536, maxNodes: 8192 }), graphHash: await effectGraphHash(effects.plan), sourceFrames, tailFrames: effects.previewTailFrames, declaredMaximumTailFrames: effects.plan.maximumTailFrames, tailTruncatedByPreviewBound: effects.previewTailFrames < effects.plan.maximumTailFrames, tailPolicy: 'four-second-preview-bound-after-source-output;full-rack-tail-remains-explicit', controls: 'authored-static-defaults;no-replayed-throw-gestures', semanticOnsetsAdded: 0, acousticReceipt: false, ...(effectSources ? { sourceBindings: effectSources, tapBytes, sidechainEvidence: 'same-private-lane-PCM-before-shared-processing;authored-post-fader-mix' } : {}),
      ...(effects.native ? { definition: effects.rack.graph, processingRevisions: effects.plan.processingRevisions, realization: 'awaiting-native-offline-owner' } : {}) };
    if (!effects.native) {
      const graph = await createOwnedEffectGraphKernel({ definition: effects.rack.graph, sampleRate: rate }), sampler = effectSources ? createEffectSourceSampler(effectSources, tapIds, tapChannels) : null;
      if (graph.hash !== effectReceipt.graphHash) throw failure('The owned effect kernel differs from its prepared plan.');
      for (let first = 0; first < outputFrames; first += 4096) {
        check(); const end = Math.min(outputFrames, first + 4096);
        for (let frame = first; frame < end; frame++) { const sourceLeft = frame < sourceFrames ? Math.fround(left[frame]) : 0, sourceRight = frame < sourceFrames ? Math.fround(right[frame]) : 0; graph.sample(sourceLeft, sourceRight, sampler?.fill(sourceLeft, sourceRight, frame) || null, sampler?.present || null); left[frame] = graph.leftSample; right[frame] = graph.rightSample; }
        await yieldControl();
      }
      if (effects.rack.graph.id.startsWith('color.crowd-kiln.')) effectReceipt.spectrum = measureKiln(left,right,sourceFrames,rate,source.intents);
      graph.assertHealthy(); if (effectSources) effectReceipt.realization = graph.diagnostics(); graph.panic(); check();
    }
  }
  const manifestBase = { schema: 'lemmings-scene-rehearsal-render/v1', sceneHash: input.sceneHash, sourceHash, applicationBuildId: buildId, initialTick: 0, ticks: source.ticks, sourceDurationSeconds: source.durationSeconds,
    sampleRate: rate, frames: outputFrames, channels: 2, sampleFormat: 'ieee-float32-le', lanes, ...(ownedMaterial.length ? { ownedMaterial } : {}), ...(bodyReceipt ? { recipeHash, body: bodyReceipt } : {}), ...(effectReceipt ? { recipeHash, effects: effectReceipt } : {}),
    scope: sympathetic ? 'new-private-world-source;actual-root-excitation;one-anchored-sparse-network;declared-complete-tail' : preparedSurface ? 'new-private-world-source;actual-mapped-strikes-and-preparations;one-persistent-body;held-last-preparation-during-declared-tail' : cavity ? 'new-private-world-source;complete-invariant-initial-cavity;actual-work-contact-excitation;declared-complete-body-tail' : effectReceipt ? 'new-private-world-source;authored-static-lane-mix-and-saved-effect-rack;declared-stopped-source-tail;no-replayed-live-gestures' : bodyReceipt ? (bodyReceipt.bodyCount === 2 ? 'new-private-world-source;authored-static-lane-mix;two-independent-endpoint-bodies;actual-journey-readout-MORPH;both-declared-body-tails' : 'new-private-world-source;authored-static-lane-mix;one-reviewed-shared-body;actual-journey-MORPH;declared-source-and-body-tail') : 'new-private-world-source-render;authored-static-lane-gain-and-stereo-pan;half-second-boundary-release', currentWorldAdvanced: false, nextWorldAdvanced: false, externalOutput: false,
    ...(source.stations ? { privateStations: sceneStationRehearsalReceipt(source.stations) } : {}), historicalPerformanceEvidence: false, acousticReceipt: false, renderQualification: 'not-independently-qualified' };
  if (effects?.native) {
    const planes = [new Float32Array(outputFrames), new Float32Array(outputFrames)];
    for (let first = 0; first < outputFrames; first += 16384) { check(); const end = Math.min(outputFrames, first + 16384);
      for (let frame = first; frame < end; frame++) { const l = Math.fround(left[frame]), r = Math.fround(right[frame]); if (!Number.isFinite(l) || !Number.isFinite(r)) throw failure('Scene mix produced non-finite PCM.'); planes[0][frame] = l; planes[1][frame] = r; } await yieldControl(); }
    const planeByteHashes = await Promise.all(planes.map(plane => digest(plane.buffer))), endian = new Uint32Array([0x01020304]); check();
    const manifest = freezeData(manifestBase); canonicalDataText(manifest, { maxBytes: 262144 });
    return { schema: 'lemmings-scene-rack-source-pcm/v1', frames: outputFrames, channels: 2, sampleRate: rate, planes, planeByteHashes,
      planeHashByteOrder: new Uint8Array(endian.buffer)[0] === 4 ? 'little-endian' : 'big-endian', manifest };
  }
  const pcm = new Uint8Array(outputFrames * 8), view = new DataView(pcm.buffer); let peak = 0, squares = 0;
  for (let first = 0; first < outputFrames; first += 16384) { check(); const end = Math.min(outputFrames, first + 16384);
    for (let frame = first; frame < end; frame++) { const l = Math.fround(left[frame]), r = Math.fround(right[frame]); if (!Number.isFinite(l) || !Number.isFinite(r)) throw failure('Scene mix produced non-finite PCM.');
      view.setFloat32(frame * 8, l, true); view.setFloat32(frame * 8 + 4, r, true); peak = Math.max(peak, Math.abs(l), Math.abs(r)); squares += l * l + r * r; } await yieldControl(); }
  const manifest = freezeData({ ...manifestBase, pcmHash: await digest(pcm), statistics: { peak, rms: Math.sqrt(squares / (outputFrames * 2)) } }); check();
  canonicalDataText(manifest, { maxBytes: 262144 }); return { bytes: encodeCausalRenderWave(pcm, outputFrames, rate, manifest), manifest };
}
