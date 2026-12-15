import { expect } from 'chai';
import { createForegroundAuditionOwner } from '../../js/app/midi-ui/ForegroundAuditionOwner.js';
import { createProcgenRetirementScope } from '../../js/app/procgen/ProcgenRetirement.js';

const source = name => ({ name, kind: 'fixed-take', revision: 'revision-2', sourceRef: 'immutable-' + name });
const complete = () => createProcgenRetirementScope().retire();

describe('single foreground prelisten ownership', () => {
  it('supersedes a waiting scene with a physical branch without losing the retiring patch', async () => {
    const owner = createForegroundAuditionOwner(), stopped = [];
    const take = name => owner.acquire({ source: source(name), routeRevision: 3, onStop: () => { stopped.push(name); } });
    const patch = await take('patch'); patch.markReady(); patch.markPlaying();
    const scene = take('scene').catch(error => error);
    const branch = take('physical branch');
    expect((await scene).message).to.include('superseded');
    expect(owner.state().acceptedSources).to.equal(2); expect(stopped).to.deep.equal(['patch', 'scene']);
    expect(owner.state().foreground.source.name).to.equal('physical branch');
    await patch.close(complete()); const current = await branch;
    current.markReady(); current.markPlaying(); expect(current.isCurrent()).to.equal(true);
    const end = owner.stop(); await current.close(complete()); await end;
    expect(stopped).to.deep.equal(['patch', 'scene', 'physical branch']);
    expect(owner.state()).to.include({ active: false, acceptedSources: 0, unresolvedOwnership: false });
  });
  it('waits for the previous native source to retire before admitting its successor', async () => {
    const owner = createForegroundAuditionOwner(); let stopped = 0;
    const first = await owner.acquire({ source: source('A'), routeRevision: 3, onStop() { stopped++; } }); first.markReady(); first.markPlaying();
    let ready = false; const preparing = owner.acquire({ source: source('B'), routeRevision: 3, onStop() {} }).then(value => { ready = true; return value; });
    await Promise.resolve(); expect(stopped).to.equal(1); expect(first.signal.aborted).to.equal(true); expect(first.isCurrent()).to.equal(false);
    expect(ready).to.equal(false); expect(owner.state()).to.include({ active: true, acceptedSources: 2 });
    await first.close(complete()); const second = await preparing; expect(second.snapshot().source.name).to.equal('B');
    second.markReady(); second.markPlaying(); expect(() => first.markPlaying()).to.throw(); await second.close(complete());
    expect(owner.state()).to.include({ active: false, acceptedSources: 0 }); expect(owner.state().foreground.source.name).to.equal('B');
  });
  it('cancels a pending selection without letting late readiness regain foreground', async () => {
    const owner = createForegroundAuditionOwner(), first = await owner.acquire({ source: source('A'), routeRevision: 1, onStop() {} });
    const controller = new AbortController(), pending = owner.acquire({ source: source('B'), routeRevision: 1, signal: controller.signal, onStop() {} });
    pending.catch(() => {}); controller.abort(new Error('choice changed'));
    try { await pending; expect.fail('pending selection must reject'); } catch (error) { expect(error.message).to.include('source-operation-canceled'); }
    expect(owner.state().acceptedSources).to.equal(1); await first.close(complete()); expect(owner.state().acceptedSources).to.equal(0);
  });
  it('keeps an unknown retirement charged and blocks another source', async () => {
    const owner = createForegroundAuditionOwner(), lease = await owner.acquire({ source: source('A'), routeRevision: 1, onStop() {} });
    const failed = createProcgenRetirementScope().retire([{ name: 'native-source', run() { throw new Error('stop refused'); } }]);
    await lease.close(failed); expect(owner.state()).to.include({ acceptedSources: 1, unresolvedOwnership: true });
    try { await owner.acquire({ source: source('B'), routeRevision: 1, onStop() {} }); expect.fail('unknown source must remain unavailable'); } catch (error) { expect(error.name).to.equal('AuditionOwnershipError'); }
    const retired = owner.dispose(); await retired.completion; expect(retired.outcome).to.equal('partial');
  });
  it('does not treat a failed cancellation callback as acknowledged retirement', async () => {
    const owner = createForegroundAuditionOwner(), lease = await owner.acquire({ source: source('A'), routeRevision: 1, onStop() { throw new Error('request failed'); } });
    const stopped = owner.stop(); await lease.close(complete()); await stopped;
    expect(owner.state().unresolvedOwnership).to.equal(true); const receipt = owner.dispose(); await receipt.completion; expect(receipt.outcome).to.equal('partial');
  });
});
