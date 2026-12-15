import assert from 'node:assert/strict';
import { describeFreezeWindow, rememberFreezeSource } from '../../js/app/midi-ui/FreezeWindowSources.js';
import { createFreezeRecipe } from '../../js/midi/content/SpectralFreezeRecipes.js';

const voice = (index, options) => ({ owner: 'music', audioLaneId: 'lane-1', appliedBeginFrame: 50,
  performanceIdentity: { actorId: index }, captureMeta: { sourceEventIds: ['event-' + index], semanticVoiceId: 'voice-' + index,
    generation: 1, executionEpoch: 'music:1' }, ...options });
const receipt = { owner: 'music', sampleRate: 48000, ownerRouteRevision: 4, graphDefinitionHash: 'a'.repeat(64),
  targetFrame: 200, nodeId: 'freeze', spectralCapture: { sourceWindowFrames: 100, capturedSilence: false, serial: 1 } };
const definition = createFreezeRecipe({ mode: 'dust-loop', sourceBusId: 'lane:lane-1' }).graph;

describe('bounded worklet overlap evidence for frozen source windows', () => {
  it('excludes unrelated owners, missing applications, half-open boundaries and ambiguous transfers', () => {
    const history = { rows: [], cursor: 0 };
    rememberFreezeSource(history, voice(1), 100);
    rememberFreezeSource(history, voice(2), 101);
    const voices = [voice(3), voice(4, { owner: 'cue' }), voice(5, { audioLaneId: 'lane-2' }),
      voice(6, { appliedBeginFrame: 200 }), voice(7, { appliedBeginFrame: undefined }), voice(8, { freezeLaneChanged: true })];
    const record = describeFreezeWindow({ receipt, definition, voices, recent: history.rows });
    assert.deepEqual(record.sources.map(row => row.actorId), [3, 2]);
    assert.deepEqual(record.sourceEventIds, ['event-3', 'event-2']);
    assert.equal(record.sources[1].endedFrame, 101);
    assert.equal(record.complete, false);
    const silence = describeFreezeWindow({ receipt: { ...receipt, spectralCapture: { ...receipt.spectralCapture, capturedSilence: true } },
      definition, voices, recent: history.rows });
    assert.equal(silence.evidence, 'captured-silence'); assert.deepEqual(silence.sources, []);
    const mixed = { ...definition, edges: [...definition.edges, { from: { nodeId: 'other' }, to: { nodeId: 'freeze' } }] };
    assert.equal(describeFreezeWindow({ receipt, definition: mixed, voices, recent: history.rows }), null);
  });
  it('retains only a bounded projection after the voice and its observers retire', () => {
    const history = { rows: [], cursor: 0 };
    for (let i = 0; i < 1024; i++) {
      const source = voice(i);
      source.captureMeta.observer = { private: true };
      rememberFreezeSource(history, source, 142);
      source.captureMeta.sourceEventIds.length = 0;
    }
    assert.equal(history.rows.length, 128);
    assert.ok(history.rows.every(row => row.captureMeta.observer == null));
    const record = describeFreezeWindow({ receipt, definition, voices: [], recent: history.rows });
    assert.equal(record.sources.length, 32); assert.equal(record.sourceEventIds.length, 32);
    assert.equal(record.omitted, 96);
    assert.ok(record.sources.every(row => row.actorId >= 896));
    assert.ok(Object.isFrozen(record.sourceEventIds));
  });
});
