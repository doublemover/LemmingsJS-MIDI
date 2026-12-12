import { expect } from 'chai';
import { createHarmonySnapshotOwner } from '../js/app/procgen/workstation/HarmonySnapshot.js';
import { validatePhysicalTuning } from '../js/app/procgen/workstation/physical/Tuning.js';
import { createResourceBudget } from '../js/app/resources/ResourceBudget.js';

const tone = (voiceId, actorId, cents = 6900) => ({ generation: 1, voiceId, actorId, laneId: 1023, kind: 'begin',
  mappingId: 'pickup', sourceEventIds: ['gate-' + actorId], pitch: { cents, referenceHz: 440 }, expression: {} });

describe('physical harmony display ownership', () => {
  it('selects late lanes before enforcing storage limits and retires held and released identities independently', () => {
    const budget = createResourceBudget(), rendered = [];
    const owner = createHarmonySnapshotOwner({ resourceBudget: budget, resolveLane: id => id, getGraph: () => ({}), inspectRenderVoices: () => rendered });
    const seeds = Array.from({ length: 1023 }, (_, laneId) => ({ ...tone(String(laneId), laneId), laneId }));
    owner.selectLane(1023, [...seeds, tone('late', 1023)]);
    expect(owner.snapshot().activeVoices.map(value => value.voiceId)).to.deep.equal(['late']);
    const late = tone('late', 1023);
    owner.observe([{ ...late, kind: 'end', laneId: 4 }]);
    expect(owner.snapshot().activeVoices[0].state).to.equal('ended');
    rendered.push({ ...late, state: 'release' });
    expect(owner.snapshot().activeVoices[0].state).to.equal('released-tail');
    rendered.length = 0;
    expect(owner.snapshot().activeVoices).to.have.length(1); expect(owner.snapshot().activeVoices).to.have.length(1);
    expect(owner.snapshot().activeVoices).to.be.empty;
    owner.observe(Array.from({ length: 515 }, (_, index) => tone('v' + index, index)));
    expect(owner.snapshot().activeVoices).to.have.length(512); expect(owner.snapshot().omitted).to.equal(3);
    owner.dispose(); expect(budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('keeps unisons separate from continuous inputs, between-degree offsets and unavailable tuning definitions', () => {
    const tuning = validatePhysicalTuning({ version: 1, id: 'nineteen', kind: 'cents', values: Array.from({ length: 19 }, (_, n) => 1200 * n / 19) });
    const field = { id: 'garden', revision: 1, tuning };
    const owner = createHarmonySnapshotOwner({ resolveLane: lane => lane, getGraph: () => ({ harmonicFields: [field] }) });
    const tonalState = { fieldId: 'garden', fieldRevision: 1, quantizedPitch: { ...tone('a', 1).pitch, tuningId: tuning.id },
      originalContinuousPitch: { cents: 6887.21, referenceHz: 440 } };
    const input = [{ ...tone('b', 2), tonalState }, { ...tone('a', 1), tonalState },
      { ...tone('c', 3), tonalState, expression: { pitchOffsetCents: 13.37 } },
      { ...tone('d', 4), pitch: { tuningId: 'unavailable' }, sourceEventIds: null }];
    const before = JSON.stringify(input);
    owner.selectLane(1023); owner.observe(input);
    const snapshot = owner.snapshot(), [a,b,c,d] = snapshot.activeVoices;
    expect(snapshot.activeVoices.map(voice => voice.voiceId)).to.deep.equal(['a','b','c','d']);
    expect(a).to.include({ pitchHz: 440, originalContinuousPitchCents: 6887.21, quantizedTargetCents: 6900, membership: 'in-tuning' });
    expect(a.axisPitchCents).to.equal(b.axisPitchCents); expect(a.causeIds).not.to.deep.equal(b.causeIds);
    expect(c).to.include({ pitchCents: 6913.37, membership: 'between-tuning-degrees' });
    expect(d).to.include({ axisPitchCents: null, quantizedTargetCents: null, membership: 'unknown', causeCoverage: 'unavailable' });
    field.revision++;
    expect(owner.snapshot().activeVoices[0]).to.include({ tuningStatus: 'historical-definition-unavailable', membership: 'unknown' });
    expect(JSON.stringify(input)).to.equal(before); expect(snapshot.acousticReceipt).to.equal(false); owner.dispose();
  });
});
