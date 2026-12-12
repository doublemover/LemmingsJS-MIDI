import { expect } from 'chai';
import { TestDocument } from './helpers/test-dom.js';
import { createPhysicalDomainEditor } from '../js/app/procgen/workstation/PhysicalDomainEditor.js';
describe('physical scene cargo authoring surface', () => {
  it('stages a real typed courier graph without publishing or arming it, then saves one revision', () => {
    const document = new TestDocument(), saved = [], errors = []; let owner = 1, graph = { version: 1, revision: 1, instruments: [] };
    const view = createPhysicalDomainEditor({ document, getOwner: () => owner, getGraph: () => graph, saveGraph: value => { saved.push(value); graph = value; }, getInspection: () => ({ tokens: [] }), onStatus: value => errors.push(value) });
    view.open(); const dialog = document.body.children.at(-1), click = text => dialog.children.find(value => value.textContent === text).dispatchEvent({ type: 'click' }); click('Insert courier chord example'); expect(saved).to.have.length(0); click('Save scene revision'); expect(saved).to.have.length(1); expect(saved[0].cargoStations).to.have.length(2); expect(saved[0].instruments[0].sourceKind).to.equal('CargoDelivery'); expect(saved[0]).not.to.have.property('runtimeTokens'); owner++; click('Save scene revision'); expect(saved).to.have.length(1); expect(errors.at(-1)).to.include('earlier document'); view.dispose();
  });
});

import { stagePhysicalRule, replayPhysicalRule } from '../js/app/procgen/workstation/PhysicalRuleEditor.js';
import { createResourceBudget } from '../js/app/resources/ResourceBudget.js';
const base = { version: 1, revision: 1, instruments: [] };
const options = { template: 'steps', count: 2, ticks: 12, id: 'steps', radius: 5, action: 'builder', fuel: 1, cooldown: 4, cents: 6000 };
const recorded = tick => ({ payload: { version: 1, tick, batchId: 'b' + tick, worldId: 'recorded', generation: 1,
  completeness: { status: 'complete', dropped: 0 }, snapshot: { tick, generation: 1, actors: [{ actorId: 4, laneId: 0, x: tick, y: 2 }] },
  facts: [{ kind: 'MotionCommitted', actorId: 4, laneId: 0, positionBefore: { x: tick - 1, y: 2 }, positionAfter: { x: tick, y: 2 }, eventId: 'e' + tick, causalSequence: tick }] } });
const review = async (graph, records, change = {}) => {
  const budget = createResourceBudget(), controller = new AbortController();
  let released = 0;
  const journal = { openTake: async () => ({ complete: true, state: 'finalized', revision: 5 }),
    queryOwned: async request => {
      expect(request.takeRevision).to.equal(5); change.onRead?.(controller);
      return { value: { records, nextSequence: null }, release() { released++; return true; } };
    } };
  try { return await replayPhysicalRule({ journal, takeId: 'source', graph, id: 'steps', signal: controller.signal, resourceBudget: budget }); }
  finally { expect(released).to.equal(1); expect(budget.diagnostics().accountedBytes).to.equal(0); }
};
describe('physical rule authoring and replay', () => {
  it('compiles ordered work into an encounter and refuses invalid drafts without changing the parent', () => {
    const graph = stagePhysicalRule(base, { ...options, template: 'excavation' });
    expect(graph.encounters[0]).to.include({ enterRadius: 5, exitRadius: 7, distanceMetric: 'lane-x' });
    expect(graph.motifs[0].clauses[1].predicate.encounterId).to.equal(graph.encounters[0].id);
    for (const invalid of [{ count: 0 }, { template: 'unknown' }, { ticks: 5000 }, { id: '__proto__' }, { fuel: -1 }])
      expect(() => stagePhysicalRule(graph, { ...options, ...invalid })).to.throw();
    expect(graph.motifs[0].revision).to.equal(1); expect(base).not.to.have.property('motifs');
  });
  it('names the three roots and reports dry suggestions separately from semantic onsets', async () => {
    const graph = stagePhysicalRule(base, options), batches = [1, 2, 3, 4, 5, 6].map(recorded);
    const result = await review(graph, batches);
    expect(result).to.include({ matches: 2, proposedOnly: 1, commandsSent: 0, semanticBegins: 0, hardware: false });
    expect(result.examples[0].causeIds).to.deep.equal(['e1', 'e2', 'e3']);
    expect(result.examples[0].proposals[0].tick).to.equal(4);
    const next = stagePhysicalRule(graph, { ...options, action: 'harmony' });
    expect(await review(next, batches)).to.include({ ruleRevision: 2, matches: 2, proposedOnly: 0, semanticBegins: 4 });
  });
  it('releases the accepted page after cancel or a missing tick and reports expired partials', async () => {
    const graph = stagePhysicalRule(base, { ...options, ticks: 1 });
    const expired = [1, 2, 3].map(recorded); expired[1].payload.facts = []; expired[2].payload.facts = [];
    expect((await review(graph, expired)).progress.some(row => row.status === 'expired' && row.sourceEventIds[0] === 'e1')).to.equal(true);
    expect((await review(graph, [recorded(1), recorded(3)]).catch(error => error)).message).to.include('discontinuous');
    expect((await review(graph, [recorded(1)], { onRead: controller => controller.abort() }).catch(error => error)).name).to.equal('AbortError');
  });
});
