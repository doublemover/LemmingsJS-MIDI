import { desktopLaneAudit } from './helpers/desktopLaneAudit.js';
import { useWorkstationControl } from './helpers/workstationChrome.js';
import { inspectLane } from './helpers/workstationDock.js';
import { expect, test } from '@playwright/test';
import { installWebMidiStub } from './helpers/webmidiStub.js';

const ready = async (page, lanes = 8, output = 'midi') => {
  await installWebMidiStub(page, { trackOutput: true });
  await page.goto(`/procgen.html?e2e=1&recipe=1&seed=42&lanes=${lanes}&output=${output}`);
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.terrain);
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
};
const activate = async page => { await page.locator('#procgenListen').click(); await useWorkstationControl(page, page.locator('#procgenMidiDevice'), {}, 'selectOption', 'pw-output-1'); await page.locator('#procgenListen').click(); await expect(page.locator('#procgenListen')).toHaveAttribute('aria-pressed', 'true'); };
const ownerState = page => page.evaluate(async () => {
  const { captureProcgenCheckpoint } = await import('/js/app/procgen/workstation/ProcgenCheckpoint.js');
  const { hashProcgenPhysicsCheckpoint } = await import('/js/app/procgen/workstation/ProcgenCheckpointProvenance.js');
  return { project: JSON.stringify(window.__PROCGEN_STUDIO__.getProject()), physics: await hashProcgenPhysicsCheckpoint(captureProcgenCheckpoint(window.__PROCGEN_LANES__.world)), sent: window.__WEBMIDI_STUB__.metrics().sent };
});

test('intentional browser output-off keeps lane pages readable and a lost MIDI destination becomes a distinct blocker', { tag: '@boundary' }, async ({ page }) => {
  await ready(page, 2, 'synth'); const display = page.locator('.studio-lane-display').first();
  await expect(display).toHaveAttribute('data-priority', 'ordinary'); await expect(display).toContainText('OFF');
  await page.locator('summary[aria-label="View actions"]').click(); await page.getByLabel('Selected lane display page').selectOption('cause'); await expect(display).toHaveAttribute('data-page', 'cause'); await expect(display).not.toContainText('World paused');
  await page.getByRole('button', { name: 'Read selected lane display', exact: true }).click(); const dialog = page.getByRole('dialog', { name: 'Selected lane display details' });
  await expect(dialog).toContainText('output local output off'); await expect(dialog).toContainText('project revision'); await page.getByRole('button', { name: 'Close lane display', exact: true }).click();
  await page.locator('summary[aria-label="View actions"]').click(); await useWorkstationControl(page, page.locator('#procgenOutput'), {}, 'selectOption', 'midi'); await activate(page);
  await page.evaluate(() => window.__WEBMIDI_STUB__.disconnectOutput('pw-output-1')); await expect(display).toHaveAttribute('data-priority', 'blocked'); await expect(display).toContainText('output disconnected');
});

test('desktop lane displays expose manual pages and complete text without changing project, world or MIDI', { tag: '@boundary' }, async ({ page }) => {
  await ready(page); await expect(page.locator('.studio-lane-display').first()).toBeVisible(); const before = await ownerState(page);
  await page.locator('summary[aria-label="View actions"]').click();
  for (const value of ['cause', 'parameter', 'output', 'identity']) { await page.getByLabel('Selected lane display page').selectOption(value); await expect(page.locator('.studio-lane-display').first()).toHaveAttribute('data-page', value); }
  await page.getByRole('button', { name: 'Read selected lane display', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Selected lane display details' }); await expect(dialog).toBeVisible(); await expect(dialog).toContainText('acoustic evidence unknown');
  await dialog.getByRole('button', { name: 'Measure local lane signal', exact: true }).click();
  await expect(dialog).toContainText('MIDI activity has no measured audio level');
  await expect(dialog).not.toContainText('dBFS');
  const name = await page.evaluate(() => window.__PROCGEN_STUDIO__.getProject().procgen.lanes[0].name); await expect(dialog).toContainText(name);
  await expect(dialog.getByRole('button', { name: 'Panic', exact: true })).toBeVisible(); await page.getByRole('button', { name: 'Close lane display', exact: true }).click();
  expect(await ownerState(page)).toEqual(before);
  const geometry = await page.locator('.studio-lane-display').evaluateAll(nodes => nodes.map(node => { const rect = node.getBoundingClientRect(), header = node.closest('.studio-lane-header').getBoundingClientRect(); return { width: rect.width, height: rect.height, font: window.getComputedStyle(node).fontSize, fits: rect.left >= header.left && rect.right <= header.right && rect.bottom <= header.bottom }; }));
  expect(geometry.length).toBeGreaterThan(0); expect(geometry.length).toBeLessThanOrEqual(8); for (const row of geometry) { expect(row).toMatchObject({ height: 32, font: '12px', fits: true }); expect(row.width).toBeGreaterThanOrEqual(150); }
  expect(await page.evaluate(() => [window.innerWidth, window.innerHeight, document.documentElement.scrollWidth])).toEqual([1920, 1080, 1920]);
});

test('focused lane parameter drafts temporarily override a stable manual page and never replace the OLED nodes', { tag: '@boundary' }, async ({ page }) => {
  await ready(page, 2); await inspectLane(page); await activate(page); await page.locator('summary[aria-label="View actions"]').click(); await page.getByLabel('Selected lane display page').selectOption('cause');
  await page.locator('summary[aria-label="View actions"]').click(); const before = await ownerState(page), display = page.locator('.studio-lane-display').first();
  await display.evaluate(element => { window.__laneDisplayNodes = [...element.children]; window.__laneDisplayMutations = []; window.__laneDisplayObserver = new MutationObserver(records => window.__laneDisplayMutations.push(...records.filter(record => record.type === 'childList').map(record => record.type))); window.__laneDisplayObserver.observe(element, { childList: true, subtree: true }); });
  const input = page.locator('.studio-lane-header').first().locator('.studio-lane-fader .parameter-knob-number'); await useWorkstationControl(page, input, {}, 'fill', '-'); await expect(display).toHaveAttribute('data-priority', 'edit'); await expect(display).toContainText('- · draft');
  await useWorkstationControl(page, input, {}, 'press', 'Escape'); await page.locator('.studio-lane-title').first().focus(); await expect(display).toHaveAttribute('data-page', 'cause'); await expect(display).toHaveAttribute('data-priority', 'ordinary');
  expect(await ownerState(page)).toEqual(before); expect(await display.evaluate(element => ({ stable: window.__laneDisplayNodes.every((node, index) => node === element.children[index]), mutations: window.__laneDisplayMutations.length }))).toEqual({ stable: true, mutations: 0 });
  await page.evaluate(() => window.__laneDisplayObserver.disconnect());
});

test('actual mute and solo suppression override OLED activity without altering paused physics or sending notes', { tag: '@boundary' }, async ({ page }) => {
  await ready(page, 2); await activate(page); const before = await ownerState(page), display = page.locator('.studio-lane-display').first();
  await page.evaluate(() => { const studio = window.__PROCGEN_STUDIO__, laneId = studio.getProject().procgen.lanes[0].id; studio.dispatch({ type: 'procgen/lane', laneId, patch: { mute: true } }); });
  await expect(display).toHaveAttribute('data-priority', 'blocked'); await expect(display).toContainText('self muted');
  await page.evaluate(() => { const studio = window.__PROCGEN_STUDIO__, lanes = studio.getProject().procgen.lanes; studio.dispatch({ type: 'procgen/lane', laneId: lanes[0].id, patch: { mute: false } }); studio.dispatch({ type: 'procgen/lane', laneId: lanes[1].id, patch: { solo: true } }); });
  await expect(display).toContainText('solo suppressed'); await expect(display).toHaveAttribute('data-priority', 'blocked');
  await page.evaluate(() => { const studio = window.__PROCGEN_STUDIO__; studio.dispatch({ type: 'procgen/lane', laneId: studio.getProject().procgen.lanes[1].id, patch: { solo: false } }); });
  await expect(display).toHaveAttribute('data-priority', 'ordinary'); const after = await ownerState(page); expect(after.physics).toBe(before.physics); expect(after.sent).toBe(before.sent);
  const flags = value => JSON.parse(value.project).procgen.lanes.map(({ mute, solo }) => ({ mute, solo })); expect(flags(after)).toEqual(flags(before));
});

test('paging real desktop lane displays bounds mounted rows and restores the manual page without replaying output', { tag: '@boundary' }, async ({ page }) => {
  await ready(page, 12); const before = await ownerState(page); await page.locator('summary[aria-label="View actions"]').click(); await page.getByLabel('Selected lane display page').selectOption('cause'); await page.locator('summary[aria-label="View actions"]').click();
  const first = await page.locator('.studio-lane-display').first().getAttribute('data-lane-display'); await page.getByTitle('Show next lanes').click();
  await expect(page.locator(`.studio-lane-display[data-lane-display="${first}"]`)).toHaveCount(0); expect(await page.locator('.studio-lane-display').count()).toBeLessThanOrEqual(8);
  await page.getByTitle('Show previous lanes').click(); await expect(page.locator('.studio-lane-display').first()).toHaveAttribute('data-lane-display', first); await expect(page.locator('.studio-lane-display').first()).toHaveAttribute('data-page', 'cause');
  expect(await ownerState(page)).toEqual(before); expect(await page.locator('.studio-lane-display').count()).toBeLessThanOrEqual(8);
});

test('live physical lane evidence joins real recorded MIDI IDs and leaves receiver and acoustic evidence unknown', { tag: '@boundary' }, async ({ page }) => {
  test.setTimeout(60000); await ready(page, 2); await activate(page);
  await page.evaluate(() => { window.__PROCGEN_STUDIO__.ports.configure({ recording: true }); window.__PROCGEN_LANES__.resume(); window.__PROCGEN_STUDIO__.play(); });
  const evidence = await page.waitForFunction(() => {
    const studio = window.__PROCGEN_STUDIO__, lanes = studio.getProject().procgen.lanes, displays = studio.handlers.laneDisplayState(lanes.map(lane => lane.id));
    const notes = studio.ports.getRecording().filter(row => row.intentId && (row.data[0] & 0xf0) === 0x90 && row.data[2] > 0);
    for (const display of displays) for (const event of display.evidence.record?.events || []) {
      if (!notes.some(note => note.intentId === event.intentId) || !event.receipts.some(receipt => receipt.stage === 'submitted')) continue;
      window.__PROCGEN_LANES__.pause(); studio.transport.pause(); return { event, note: notes.find(note => note.intentId === event.intentId), display };
    }
    return false;
  }, null, { timeout: 20000 });
  const value = await evidence.jsonValue(); await evidence.dispose(); expect(value.event.sources.some(source => source.recorded)).toBe(true); expect(value.event.intentId).toBe(value.note.intentId); expect(value.event.voiceId).toBe(value.note.voiceId); expect(value.event.intentId.startsWith(value.event.batchId + ':')).toBe(true);
  expect(value.event.receipts.some(receipt => receipt.stage === 'submitted' && receipt.targetTimeDomain === 'performance-microseconds')).toBe(true);
  await page.locator(`.studio-lane-header[data-lane-id="${value.display.lane.id}"] .studio-lane-title`).click();
  await page.locator('summary[aria-label="View actions"]').click(); await page.getByLabel('Selected lane display page').selectOption('output');
  await page.getByRole('button', { name: 'Read selected lane display', exact: true }).click(); const dialog = page.getByRole('dialog', { name: 'Selected lane display details' });
  await expect(dialog).toContainText('receiver unknown'); await expect(dialog).toContainText('acoustic evidence unknown'); await expect(dialog).toContainText('Frozen intent pitch'); await expect(dialog).toContainText('execution'); await dialog.getByRole('button', { name: 'Panic', exact: true }).click();
});

test('selected physical lane meter is opt-in and releases observation when its dialog closes', { tag: '@boundary' }, async ({ page }) => {
  await ready(page, 2, 'synth');
  await page.locator('#procgenListen').click();
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getPlaybackState().enabled)).toBe(true);
  // The meter needs an armed physical session, not continuous playback
  // while the driver is time-sliced. Step one completed tick from Play.
  await page.evaluate(() => {
    const studio=window.__PROCGEN_STUDIO__, lanes=window.__PROCGEN_LANES__;
    studio.play(); lanes.pause(); lanes.step(1);
  });
  await expect.poll(() => page.evaluate(() => window.__PROCGEN_STUDIO__.getPhysicalOutputDiagnostics()?.audioEnabled)).toBe(true);
  await page.locator('summary[aria-label="View actions"]').click();
  await page.getByRole('button', { name: 'Read selected lane display', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Selected lane display details' });
  await expect(dialog).toContainText('Local signal meter off');
  await dialog.getByRole('button', { name: 'Measure local lane signal', exact: true }).click();
  await expect(dialog).toContainText('Local post-fader · peak');
  await expect(dialog).toContainText('dBFS · RMS'); await expect(dialog.locator('meter')).toBeVisible();
  await page.keyboard.press('Escape'); await expect(dialog).not.toBeVisible();
  const closed = page.locator('.studio-lane-display-dialog');
  await expect(closed.locator('meter')).toHaveJSProperty('hidden', true);
  await expect(closed).toContainText('Local signal meter off');
  await page.evaluate(() => window.__PROCGEN_STUDIO__.transport.pause());
});

test('desktop lane audit distinguishes selected, muted, solo and queued states and catches four visual regressions @boundary',async({page},testInfo)=>{
  await ready(page,8);
  await page.evaluate(()=>{
    const studio=window.__PROCGEN_STUDIO__,lanes=studio.getProject().procgen.lanes;
    studio.dispatch({type:'procgen/lane',laneId:lanes[0].id,patch:{mode:'pattern',patternPurpose:'Desktop state probe',name:'Pulse',mute:true}});
    studio.dispatch({type:'procgen/lane',laneId:lanes[1].id,patch:{name:'Lead',solo:true}});
    studio.dispatch({type:'procgen/launch',laneId:lanes[0].id,slot:2});
  });
  const row=page.locator('.studio-lane-header').first(),mute=row.getByRole('button',{name:'Mute Pulse',exact:true});
  await expect(mute).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:'Solo Lead',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(row.getByRole('button',{name:/Phrase 3 on Pulse, queued/})).toHaveClass(/queued/);
  await row.locator('.studio-lane-title').focus();await page.keyboard.press('Tab');
  await expect(row.locator('[data-lane-control=solo]')).toBeFocused();
  const report=await page.evaluate(desktopLaneAudit);
  await testInfo.attach('desktop-lane-audit',{body:JSON.stringify(report),contentType:'application/json'});
  expect(report).toMatchObject({issues:[],viewport:[1920,1080],audio:false,midi:{requests:0,sent:0}});
  // Mixed pattern rows need the taller grid. Check every mounted lane.
  expect(report.rows).toBeGreaterThanOrEqual(2);
  expect(report.targets).toBe(report.rows*3+4);
  await expect(page.locator('.studio-lane-title').nth(1)).toHaveAccessibleName('Lane 2: Lead');
  await expect(page.locator('.studio-lane-title').nth(1)).toHaveText('2 · Lead');
  for(const mode of ['none','grayscale(1)']){
    const filter=await page.addStyleTag({content:'.studio-lane-headers {filter:'+mode+'}'});
    await testInfo.attach('lane-states-'+mode,{body:await page.screenshot(),contentType:'image/png'});
    await filter.evaluate(node=>node.remove());
  }
  for(const [reason,rule] of [
    ['focus','.studio-lane-header :focus-visible {outline:none!important}'],
    ['overlap','.studio-lane-header:first-child [data-lane-control=mute] {transform:translateX(-23px)}'],
    ['overflow','.studio-lane-header:first-child .studio-lane-title {transform:translateX(-2000px)}']
  ]){
    const style=await page.addStyleTag({content:rule});
    try{expect((await page.evaluate(desktopLaneAudit)).issues).toContain(reason);}
    finally{await style.evaluate(node=>node.remove());}
  }
  await row.evaluate(element=>{const meter=document.createElement('meter');meter.value=0.8;meter.id='meter-negative-control';meter.style.cssText='display:block;position:absolute;top:1px;left:1px';element.append(meter);});
  expect((await page.evaluate(desktopLaneAudit)).issues).toContain('fake-meter');
  await page.locator('#meter-negative-control').evaluate(node=>node.remove());
  await page.keyboard.press('Tab');await expect(mute).toBeFocused();
  await page.keyboard.press('Space');await expect(mute).toHaveAttribute('aria-pressed','false');
  expect(await page.evaluate(()=>window.__WEBMIDI_STUB__.metrics().sent)).toBe(0);
});
