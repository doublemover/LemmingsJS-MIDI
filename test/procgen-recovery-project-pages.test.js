import { expect } from 'chai';
import { encodeRecoveryProject, decodeRecoveryProject, createRecoveryLaneGroups } from '../js/app/procgen/workstation/ProcgenRecoveryProjectPages.js';
import { sealMidiProjectSnapshot } from '../js/midi/project/MidiProjectSnapshot.js';

describe('authored recovery project layout', () => {
  it('pages fields and lanes separately and round-trips the complete authored value', async () => {
    const project = sealMidiProjectSnapshot({ name: 'project', global: { root: 3 }, procgen: { revision: 1, physicalGraph: { nodes: [] }, lanes: [{ id: 'a' }, { id: 'b' }] } });
    const pages = [], layout = await encodeRecoveryProject(project, async (value, kind, maxBytes, peak, reusable) => { pages.push({ value, kind, maxBytes, peak, reusable }); return { key: String(pages.length - 1) }; });
    expect(pages.length).to.equal(4); expect(pages.every(page => page.reusable)).to.equal(true);
    expect(await decodeRecoveryProject(layout, async ref => pages[Number(ref.key)].value)).to.deep.equal(project);
  });
  it('shares only verified ordered groups and refuses a short middle or oversized last page', async () => {
    const project = sealMidiProjectSnapshot({ procgen: { lanes: Array.from({ length: 33 }, (_, i) => ({ id: 'lane-' + i, value: i })) } });
    const grouped = createRecoveryLaneGroups(), encoded = [];
    const encode = async value => { encoded.push(value); return { key: encoded.length - 1 }; };
    const layout = await encodeRecoveryProject(project, encode, grouped);
    expect(layout.procgen.lanes).to.have.length(5);
    const read = async ref => encoded[ref.key];
    expect(await decodeRecoveryProject(layout, read)).to.eql(project);
    const changed = sealMidiProjectSnapshot({ procgen: { lanes: project.procgen.lanes.map((lane, i) => i === 9 ? { ...lane, value: 99 } : lane) } });
    await encodeRecoveryProject(changed, encode, grouped);
    expect(encoded[0]).to.equal(encoded[5]); expect(encoded[1]).not.to.equal(encoded[6]); expect(encoded[2]).to.equal(encoded[7]);
    for (const key of [1, 4]) {
      const bad = await decodeRecoveryProject(layout, async ref => ref.key === key ? [] : read(ref)).catch(error => error);
      expect(bad).to.be.instanceOf(Error);
    }
    const mutable = structuredClone(project);
    expect((await encodeRecoveryProject(mutable, encode, grouped)).procgen.lanes).to.have.length(33);
  });
  it('rejects ambiguous fields and prototype pollution without publishing a partial project', async () => {
    const valid = { schema: 'procgen-recovery-project/v1', fields: [], procgen: { fields: [], lanes: [] } };
    for (const entry of [{ key: '__proto__', value: 1 }, { key: 'name', page: {}, value: 'ambiguous' }, { key: 'procgen', value: null }]) {
      let error; try { await decodeRecoveryProject({ ...valid, fields: [entry] }, async () => ({})); } catch (value) { error = value; } expect(error).to.exist;
    }
  });
});
