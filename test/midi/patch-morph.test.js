import { expect } from 'chai';
import { readFile } from 'node:fs/promises';
import { compileSoundContent } from '../../js/midi/content/SoundContentCompiler.js';
import { createLaneSoundTransaction } from '../../js/app/midi-ui/LaneSoundTransaction.js';
import { PATCH_MORPHS, resolvePatchMorph, preparePatchMorph } from '../../js/midi/content/PatchMorph.js';
import { compileInstrumentPerformance } from '../../js/midi/content/InstrumentPerformance.js';
import { describeNativeInstrumentEngines } from '../../js/app/midi-ui/NativeInstrumentSchema.js';
import { createProcgenLane } from '../../js/app/procgen/workstation/ProcgenWorkstationProject.js';

const filenames = ['struck-materials', 'liquid-drawbars', 'artificial-choir'];
describe('authored lane transitions on incoming events', () => {
  for (const [index, pair] of PATCH_MORPHS.entries()) it('sweeps 101 positions and reopens both exact endpoints for ' + pair.name, async () => {
    const [descriptor] = await describeNativeInstrumentEngines([{ engineId: pair.engine, engineVersion: 1, artifactHash: 'a'.repeat(64) }]);
    const source = JSON.parse(await readFile(new URL('../../content/sounds/' + filenames[index] + '.json', import.meta.url), 'utf8'));
    const { prepared } = await compileSoundContent(source, { targets: [{ descriptor }] });
    const refs = pair.endpoints.map(patchId => {
      const patch = prepared.patches.find(entry => entry.definition.id === patchId);
      return { schema: 'lemmings-sound-reference/v1', packHash: prepared.contentHash, patchId,
        revision: patch.definition.revision, definitionHash: patch.definitionHash, engineRequirement: patch.engineRequirement,
        assetHashes: [], definition: patch.archivedDefinition };
    });
    const preparedMorph = preparePatchMorph(pair.id, refs);
    const plans = refs.map(ref => compileInstrumentPerformance(ref.definition, descriptor.parameters));
    for (let step = 0; step <= 100; step++) {
      const u = step / 100, side = u < 0.5 ? 0 : 1;
      const { reference, morph, instrumentControls } = resolvePatchMorph(pair.id, u, refs);
      expect(preparedMorph.at(u).morph).to.deep.equal(morph);
      expect(reference.definitionHash).to.equal(refs[side].definitionHash);
      const actor = { actorId: 1, generation: 2, worldId: 'morph-sweep', onsetId: 'one-contact' };
      const effective = plans[side].resolve({ ...instrumentControls, variationAmount01: 0 }, 0, actor);
      for (const macro of reference.definition.macros) {
        const target = macro.targets[0], amount = instrumentControls.macros[macro.id];
        const expected = target.curve === 'logarithmic' ? target.minimum * (target.maximum / target.minimum) ** amount :
          target.minimum + (target.maximum - target.minimum) * amount;
        expect(effective.values[target.parameter]).to.be.closeTo(expected, 1e-8);
      }
      if ([0, 50, 100].includes(step)) {
        if (step !== 50) expect(plans[side].resolve(instrumentControls, 0, actor).values).to.deep.equal(plans[side].resolve({}, 0, actor).values);
        const lane = createProcgenLane(0, { instrumentRef: reference, patchMorph: morph, instrumentControls });
        const restored = createProcgenLane(0, JSON.parse(JSON.stringify(lane)));
        expect(restored.patchMorph).to.deep.equal(morph); expect(restored.instrumentControls).to.deep.equal(lane.instrumentControls);
        const changed = createProcgenLane(0, { ...lane, instrumentRef: null, instrumentPatchId: null }, lane);
        expect(changed.patchMorph).to.equal(undefined);
        const wrong = structuredClone(morph); wrong.hashes[side] = 'b'.repeat(64);
        expect(() => createProcgenLane(0, { ...lane, patchMorph: wrong })).to.throw('saved morph');
      }
    }
    let lane = { id: 'lane', soundChangePolicy: 'new-notes-only' }, preparations = 0, commits = 0;
    const transactionSource = { available: true, owner: {}, documentGeneration: 1, worldGeneration: 1, selectedLaneId: lane.id };
    const owner = createLaneSoundTransaction({ getSource: () => ({ ...transactionSource, lane }),
      prepare: async () => { preparations++; return { commit() {}, accept() {}, release() {} }; },
      publish: (id, instrumentRef, patch) => { commits++; lane = { ...lane, ...patch, instrumentRef }; }
    });
    try {
      const lease = await owner.select(() => ({ ...preparedMorph.at(0), morphPlan: preparedMorph }), { laneId: lane.id, hold: true });
      for (const value of [0.1, 0.42, 0.08, 0.49]) {
        expect(lease.retarget(value)).to.equal(true);
        expect(owner.lanes([lane])[0].instrumentControls).to.deep.equal(preparedMorph.at(value).instrumentControls);
      }
      expect(lease.retarget(0.5)).to.equal(false); expect(lease.morph.position).to.equal(0.49);
      expect(preparations).to.equal(1); expect(commits).to.equal(0);
      lease.commit(); expect(commits).to.equal(1); expect(lane.patchMorph.position).to.equal(0.49);
      expect(() => lease.retarget(0.1)).to.throw();
    } finally { await owner.dispose().completion; }
    for (const u of [NaN, Infinity, -0.1, 1.1]) expect(() => resolvePatchMorph(pair.id, u, refs)).to.throw();
    expect(() => resolvePatchMorph(pair.id, 0, [refs[0], null])).to.throw();
    expect(() => resolvePatchMorph(pair.id, 1, [refs[0], { ...refs[1], packHash: 'f'.repeat(64) }])).to.throw();
  });
});
