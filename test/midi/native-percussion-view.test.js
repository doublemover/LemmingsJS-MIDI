import { JSDOM } from 'jsdom';
import assert from 'node:assert/strict';
import { createNativeMidiPercussionView } from '../../js/app/midi-ui/NativeMidiPercussionView.js';
import { createDrumMapBinding, decodeDrumFeatures, DRUM_PROFILE_ID } from '../../js/midi/native/DrumProfileAdapter.js';
import { validatePercussionIntentPolicy } from '../../js/midi/content/PercussionRoleIntent.js';

const turn = () => new Promise(done => setImmediate(done));
function fixture() {
  const dom = new JSDOM('<main></main>'), document = dom.window.document;
  const target = { grant: 3, channel: 3, group: 13, groupMask: 8192, protocol: 'midi2' };
  const lane = { id: 'test', outputId: 'out', percussion: validatePercussionIntentPolicy({
    schema: 'lemmings-percussion-role-policy/v1', instrumentRole: 'open-hi-hat', actions: [{ action: 'building', instrumentRole: 'closed-hi-hat', articulation: 'default' }],
    map: { kind: 'profile-default', name: 'Mapped hats', notes: [] }, overlapPolicy: 'refuse-same-note', releaseVelocity01: 0.5 }) };
  const profile = { id: '7e20030101', profile: DRUM_PROFILE_ID, enabled: true, channels: 1, group: 13, scope: 3, revision: 1, freshness: 'current',
    drumFeatures: decodeDrumFeatures([1,127,127,127,127,127,127,127,127,63]) };
  const route = { ...target, percussion: createDrumMapBinding(profile, lane.percussion, target) };
  const f = { lane, profile, target, prepared: 0, assigned: 0, session: Promise.resolve({}) };
  const view = createNativeMidiPercussionView({ document, container: document.querySelector('main'), getWireTarget: () => target,
    getLane: () => lane, getProfileSession: () => f.session, getProfileRecord: () => f.profile,
    routes: { resolve: () => route, prepareOutput: async () => { f.prepared++; }, bindPercussion: () => route },
    onAssign: () => { f.assigned++; }, onSave: (_, policy) => { lane.percussion = policy; } });
  const field = name => document.querySelector('[aria-label="' + name + '"]');
  return Object.assign(f, { field, view, close() { view.dispose(); dom.window.close(); },
    status: document.querySelector('output'), activate: [...document.querySelectorAll('button')].find(button => button.textContent.startsWith('Activate')),
    set(name, value, event = 'change') { const control = field(name); control.value = value; control.dispatchEvent(new dom.window.Event(event)); } });
}

describe('native percussion selection', () => {
  it('shows the selected pad and refuses unsaved edits and stale route signatures after Undo', async () => {
    const f = fixture();
    try {
      f.set('Role for this action', 'closed-hi-hat');
      assert.match(f.status.textContent, /note 46 .*group 14, channel 4.*closed hi hat → note 42 .*exclusive set 1/);
      f.set('Release velocity (0–1)', '', 'input'); assert.equal(f.activate.disabled, true);
      f.set('Release velocity (0–1)', '0.5', 'input'); assert.equal(f.activate.disabled, false);
      f.set('Hardware map', 'custom'); assert.equal(f.activate.disabled, true);
      f.lane.percussion = validatePercussionIntentPolicy({ ...f.lane.percussion, actions: [], instrumentRole: 'clay-disc',
        map: { name: 'Clay', kind: 'custom', notes: [{ instrumentRole: 'clay-disc', note: 36 }] } });
      f.view.render();
      assert.equal(f.field('Default physical pad / contact role').value, 'clay-disc');
      assert.match(f.status.textContent, /map not activated/); assert.equal(f.activate.disabled, false);
      f.activate.click(); await turn(); assert.equal(f.assigned, 1);
    } finally { f.close(); }
  });
  it('does not prepare or activate a switched profile with the same numeric revision', async () => {
    const f = fixture();
    try {
      let finish; f.session = new Promise(resolve => { finish = resolve; });
      f.activate.click(); f.profile = { ...f.profile, id: '7e2003017f' }; finish({}); await turn();
      assert.equal(f.prepared, 0); assert.equal(f.assigned, 0); assert.match(f.status.textContent, /changed/);
      f.target.group = 12; f.view.render(); assert.equal(f.activate.disabled, true);
    } finally { f.close(); }
  });
});
