import { DEFAULT_DRUM_ROLES } from '../../midi/native/DrumProfileAdapter.js';
import { validatePercussionIntentPolicy } from '../../midi/content/PercussionRoleIntent.js';

export function createNativeMidiPercussionView({ document, container, routes, getLane, getWireTarget, getProfileSession, getProfileRecord, onSave, onAssign, onStatus = () => {} }) {
  const element = (tag, text = '') => { const node = document.createElement(tag); node.textContent = text; return node; };
  const root = element('details'); root.className = 'midi-preset-panel'; root.append(element('summary', 'Percussion roles / hardware pad map'));
  const controls = element('div'); controls.className = 'midi-control-group'; root.append(controls);
  const removers = [], buttons = [], bind = (node, type, handler) => { node.addEventListener(type, handler); removers.push(() => node.removeEventListener(type, handler)); };
  const field = (label, node) => { const wrapper = element('label'); wrapper.className = 'midi-field'; wrapper.append(element('span', label), node); node.setAttribute('aria-label', label); controls.append(wrapper); return node; };
  const select = (label, values) => { const node = field(label, element('select')); for (const [value, text] of values) { const option = element('option', text); option.value = value; node.append(option); } return node; };
  const kinds = select('Hardware map', [['profile-default', 'Accepted Default Drum Note Map profile'], ['named-gm', 'Explicit General MIDI map · unverified receiver'], ['custom', 'Named custom note map · unverified receiver']]);
  const name = field('Map name', element('input')); name.maxLength = 128; name.value = 'Default Drum Note Map';
  const choices = DEFAULT_DRUM_ROLES.map(row => [row.instrumentRole, row.instrumentRole.replaceAll('-', ' ')]);
  const defaultRole = select('Default physical pad / contact role', choices), action = select('Physical action', ['walking', 'falling', 'building', 'bashing', 'digging', 'mining', 'climbing', 'blocking', 'landing', 'splatting'].map(value => [value, value]));
  const actionRole = select('Role for this action', choices);
  const note = field('Custom note for selected role', element('input')); note.type = 'number'; note.min = '0'; note.max = '127'; note.step = '1'; note.value = '36';
  const release = field('Release velocity (0–1)', element('input')); release.type = 'number'; release.min = '0'; release.max = '1'; release.step = '0.01'; release.value = '0';
  const status = element('output'); status.className = 'midi-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const rules = element('p'), custom = element('p'); root.append(status, rules, custom); container.append(root);
  let disposed = false, busy = false, serial = 0, actions = [], notes = [], laneId = null, savedSignature = null, message = '';
  const policy = () => {
    if (!release.value.trim()) throw new Error('Enter a release velocity from 0 to 1.');
    return validatePercussionIntentPolicy({ schema: 'lemmings-percussion-role-policy/v1', instrumentRole: defaultRole.value, actions, map: { kind: kinds.value, name: name.value, notes: kinds.value === 'custom' ? notes : [] }, releaseVelocity01: Number(release.value), overlapPolicy: 'refuse-same-note' });
  };
  const matches = lane => {
    try { return !!lane?.percussion && JSON.stringify(policy()) === JSON.stringify(lane.percussion); }
    catch { return false; }
  };
  const sameProfile = (previous, current) => previous && current && ['id', 'group', 'scope', 'revision'].every(key => previous[key] === current[key]);
  const render = () => {
    if (disposed) return; const lane = getLane(), target = getWireTarget(), record = getProfileRecord(), route = lane && routes.resolve(lane.outputId, lane.id);
    const signature = JSON.stringify(lane?.percussion ?? null);
    if (laneId !== (lane?.id ?? null) || savedSignature !== signature) {
      savedSignature = signature; message = '';
      laneId = lane?.id ?? null; const saved = lane?.percussion; actions = [...(saved?.actions || [])]; notes = [...(saved?.map.notes || [])];
      for (const select of [defaultRole, actionRole]) {
        for (const option of [...select.options]) if (option.dataset.authored) option.remove();
        const extra = new Set([saved?.instrumentRole, ...actions.map(row => row.instrumentRole), ...notes.map(row => row.instrumentRole)]);
        for (const role of extra) if (role && !choices.some(([value]) => value === role)) {
          const option = element('option', role.replaceAll('-', ' ')); option.value = role; option.dataset.authored = 'true'; select.append(option);
        }
      }
      defaultRole.value = saved?.instrumentRole || 'bass-drum'; actionRole.value = defaultRole.value; kinds.value = saved?.map.kind || 'profile-default'; name.value = saved?.map.name || 'Default Drum Note Map'; release.value = String(saved?.releaseVelocity01 ?? 0);
    }
    for (const button of buttons) button.disabled = busy || !lane;
    for (const control of [kinds, name, defaultRole, action, actionRole, release]) control.disabled = busy || !lane;
    const drum = record && ['7e20030101', '7e2003017f'].includes(record.id);
    features.disabled ||= !drum;
    const saved = matches(lane);
    activate.disabled ||= !saved || !target.grant || kinds.value === 'profile-default' &&
      (!drum || !record.enabled || record.freshness !== 'current' || !record.drumFeatures || record.group !== target.group || record.scope !== target.channel);
    activate.title = !saved ? 'Save this exact mapping before activation.' : '';
    note.disabled = kinds.value !== 'custom' || busy;
    const binding = lane?.percussion && route?.percussion?.policySignature === signature ? route.percussion : null;
    const actual = binding?.mapping.find(row => row.instrumentRole === lane?.percussion?.instrumentRole);
    const activePad = binding?.mapping.find(row => row.instrumentRole === actionRole.value);
    const pad = activePad && (lane.percussion.instrumentRole === actionRole.value || lane.percussion.actions.some(rule => rule.instrumentRole === actionRole.value))
      ? ' · Selected pad ' + activePad.instrumentRole.replaceAll('-', ' ') + ' → note ' + activePad.note +
        (binding.profile && activePad.mutuallyExclusiveSet ? ' · exclusive set ' + activePad.mutuallyExclusiveSet : '') : '';
    status.textContent = (lane ? 'Lane ' + (lane.name || lane.id) : 'Choose a lane') + (actual ? ' · ' + actual.instrumentRole.replaceAll('-', ' ') + ' → note ' + actual.note + ' · group ' + (route.group + 1) + ', channel ' + (route.channel + 1) + ' · ' + route.percussion.qualification : ' · map not activated') +
      (drum ? ' · receiver sound availability ' + (record.drumFeatures ? record.drumFeatures.availableNotes.length : 'unknown') : '') + pad + (!saved && lane?.percussion ? ' · Unsaved map changes' : '') + (message ? ' · ' + message : '');
    rules.textContent = actions.length ? 'Action roles: ' + actions.map(row => row.action + ' → ' + row.instrumentRole).join(' · ') : 'Actual physical attacks keep their onset identities. This map assigns their instrument role; it does not generate a rhythm.';
    custom.textContent = kinds.value === 'custom' ? 'Custom roles: ' + (notes.map(row => row.instrumentRole + ' → note ' + row.note).join(' · ') || 'Add every role used above.') :
      'Same-note overlap is explicitly refused; note addresses are never rotated into other drums. Only an accepted profile establishes its mutually exclusive sets. Local and external drum timbres may differ.';
    if (target.grant && route && route.grant !== target.grant) activate.title = 'Review the selected hardware connection before rebinding';
  };
  const button = (label, operation) => {
    const node = element('button', label); node.type = 'button'; buttons.push(node); controls.append(node);
    bind(node, 'click', async () => { if (disposed || busy) return; const owned = ++serial; busy = true; render(); try { await operation(); } catch (error) { if (!disposed && owned === serial) { message = error.message; onStatus(message); } } finally { if (owned === serial) busy = false; render(); } }); return node;
  };
  const features = button('Read drum sound availability', async () => {
    const source = getProfileRecord(), address = JSON.stringify(getWireTarget()), session = await getProfileSession(), record = getProfileRecord();
    const current = () => !disposed && address === JSON.stringify(getWireTarget()) && sameProfile(source, getProfileRecord());
    if (!current()) throw new Error('The selected drum profile changed. Review the current channel.'); if (!record || !['7e20030101', '7e2003017f'].includes(record.id)) throw new Error('Select an advertised Default Drum Note Map profile above'); const response = await session.details(record.profile, record.scope, 1); if (disposed || address !== JSON.stringify(getWireTarget()) || getProfileRecord()?.id !== record.id) return; message = response.reason || 'Drum features: ' + response.status; });
  button('Assign action to selected role', () => { const next = { action: action.value, instrumentRole: actionRole.value, articulation: 'default' }; actions = [...actions.filter(row => row.action !== next.action), next]; message = 'Action mapping drafted; save before activating'; });
  button('Remove selected action rule', () => { actions = actions.filter(row => row.action !== action.value); });
  button('Set custom note for selected role', () => {
    const value = Number(note.value); if (!note.value.trim() || !Number.isInteger(value) || value < 0 || value > 127 || notes.some(row => row.instrumentRole !== actionRole.value && row.note === value)) throw new Error('Choose a unique note number for this custom drum role');
    notes = [...notes.filter(row => row.instrumentRole !== actionRole.value), { instrumentRole: actionRole.value, note: value }]; message = 'Custom address drafted; receiver sound/choke behavior remains unverified';
  });
  button('Save percussion role intent', () => { const lane = getLane(); onSave(lane.id, policy()); message = 'Percussion intent saved. Explicitly activate the current device map before native playback.'; });
  const activate = button('Activate reviewed drum map on this channel', async () => {
    const lane = getLane(), target = getWireTarget(); if (!lane?.percussion) throw new Error('Save the lane’s percussion policy first');
    const record = lane.percussion.map.kind === 'profile-default' ? getProfileRecord() : null;
    const current = () => !disposed && getLane()?.id === lane.id && getLane()?.percussion === lane.percussion && matches(lane) &&
      JSON.stringify(getWireTarget()) === JSON.stringify(target) && (!record || sameProfile(record, getProfileRecord()));
    if (!current() || lane.percussion.map.kind === 'profile-default' && (!record || record.group !== target.group || record.scope !== target.channel || record.freshness !== 'current')) throw new Error('Save and review the current drum map first.');
    const session = record ? await getProfileSession() : null;
    if (!current() || record && !session) throw new Error('The selected drum profile changed before output preparation.');
    await routes.prepareOutput(target.grant);
    if (!current()) throw new Error('The drum map, lane or destination changed. Review it again.');
    const route = routes.bindPercussion({ laneId: lane.id, policy: lane.percussion, ...target, session, profile: record?.profile });
    onAssign(lane.id, route); message = 'Drum role mapping active on the explicitly selected channel. Its saved local kit remains independent.';
  });
  for (const node of [kinds, defaultRole, actionRole]) bind(node, 'change', render);
  for (const node of [name, release]) bind(node, 'input', render);
  bind(root, 'toggle', () => { if (root.open) render(); }); render();
  return Object.freeze({ render, dispose() { if (disposed) return; disposed = true; serial++; for (const remove of removers) remove(); root.remove(); } });
}
