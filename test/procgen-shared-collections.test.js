import { expect } from 'chai';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { GameResources } from '../js/game/GameResources.js';
import { ColorPalette } from '../js/render/ColorPalette.js';
import { BinaryReader } from '../js/data/BinaryReader.js';
import { RawAssetHandle } from '../js/data/file-provider/RawAssetHandle.js';
import { createResourceBudget } from '../js/app/resources/ResourceBudget.js';
import { settleProcgenCollection, ownProcgenResources } from '../js/app/procgen/ProcgenResourceFactory.js';
import { retireProcgenWorldResources } from '../js/app/procgen/ProcgenRetirement.js';

const main = async name => new Uint8Array(await readFile(new URL('../' + name + '/MAIN.DAT', import.meta.url)));
const provider = bytes => ({
  resolveAsset: async () => new RawAssetHandle(new BinaryReader(bytes.slice()), {
    verification: 'sha256', contentHash: createHash('sha256').update(bytes).digest('hex')
  })
});
const load = async (owner, palette = new ColorPalette()) => {
  const [sprites, masks, hud] = await settleProcgenCollection([
    () => owner.getLemmingsSprite(palette), () => owner.getMasks(), () => owner.getSkillPanelSprite(palette)
  ]);
  return { sprites, masks, hud };
};

describe('shared verified ProcGen collections', () => {
  it('decodes once for two pending worlds with independent animation clocks, editable masks and HUD state', async () => {
    const bytes = await main('lemmings'), budget = createResourceBudget();
    const open = () => { const owner = new GameResources(provider(bytes), { path: 'lemmings' }); owner.shareVerifiedTemplates(budget); return owner; };
    const a = open(), b = open(), [first, second] = await Promise.all([load(a), load(b)]);
    expect(a.templateStats().decoded + b.templateStats().decoded).to.equal(3);
    expect(a.templateStats().reused + b.templateStats().reused).to.equal(3);
    const left = first.sprites.lemmingAnimation.find(Boolean), right = second.sprites.lemmingAnimation.find(Boolean);
    expect(left).not.to.equal(right); expect(left.frames[0]).to.equal(right.frames[0]);
    left.restart(8); expect(right.firstFrameIndex).to.equal(0);
    const before = second.masks.GetMask(1).GetMask(0).data[0];
    first.masks.GetMask(1).GetMask(0).data[0] ^= 1;
    expect(second.masks.GetMask(1).GetMask(0).data[0]).to.equal(before);
    expect(first.hud.disabledButtonSprites).not.to.equal(second.hud.disabledButtonSprites);
    expect(first.hud.getPanelSprite()).to.equal(second.hud.getPanelSprite());
    const initial = budget.diagnostics().accountedBytes;
    a.dispose(); expect(budget.diagnostics().accountedBytes).to.equal(initial);
    const changed = open(), newPalette = new ColorPalette(); newPalette.setColorInt(1, 1234);
    await load(changed, newPalette); expect(changed.templateStats()).to.include({ decoded: 2, reused: 1 });
    const different = new GameResources(provider(await main('lemmings_ohNo')), { path: 'lemmings' });
    different.shareVerifiedTemplates(budget); await load(different); expect(different.templateStats().decoded).to.equal(3);
    changed.dispose(); different.dispose(); b.dispose(); expect(budget.diagnostics().accountedBytes).to.equal(0);
  });
  it('joins late character work after a sibling failure and retires sources before releasing the provider', async () => {
    const events = []; let complete, unblock;
    const entered = new Promise(resolve => { complete = resolve; });
    const resources = { dispose() { events.push('resources'); } };
    const lease = ownProcgenResources(resources, { release() { events.push('provider'); } });
    const failed = settleProcgenCollection([() => { throw new Error('mask load'); }, async () => {
      await new Promise(resolve => { unblock = resolve; complete(); }); events.push('characters');
    }]).catch(error => error);
    await entered; expect(events).to.be.empty; unblock();
    expect((await failed).message).to.equal('mask load');
    await retireProcgenWorldResources({ terrain: { dispose() { events.push('terrain'); } }, assets: { dispose() { events.push('display'); } }, resourceLease: lease }).completion;
    lease.release(); expect(events).to.deep.equal(['characters', 'terrain', 'display', 'resources', 'provider']);
  });
  it('refuses to publish a character catalog that finishes after its owner is disposed', async () => {
    const budget = createResourceBudget(); let started, finish;
    const pending = new Promise(resolve => { started = resolve; });
    const source = provider(await main('lemmings'));
    source.loadString = () => new Promise(resolve => { finish = resolve; started(); });
    const resources = new GameResources(source, { path: 'lemmings', characterCatalog: 'characters.json' });
    resources.shareVerifiedTemplates(budget);
    const loading = resources.getLemmingsSprite(new ColorPalette()).catch(error => error);
    await pending; resources.dispose(); finish('{}');
    expect((await loading).kind).to.equal('cancelled'); expect(resources.characterSprites).to.equal(null);
    expect(budget.diagnostics().accountedBytes).to.equal(0);
  });
});
