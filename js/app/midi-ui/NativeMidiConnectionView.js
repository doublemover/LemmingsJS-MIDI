import { inspectNativeEndpointTransport, nativeMidi1Only, nativePortDescription, OS_NETWORK_MIDI2_CONSENT } from '../../midi/native/NativeEndpointTransport.js';
import { createNativeMidiCaptureView } from './NativeMidiCaptureView.js';
import { createNativeMidiScoreContextView } from './NativeMidiScoreContextView.js';
import { createNativeMidiOrganView } from './NativeMidiOrganView.js';
import { createNativeMidiPianoView } from './NativeMidiPianoView.js';
import { createNativeMidiArticulationView } from './NativeMidiArticulationView.js';
import { createNativeMidiPercussionView } from './NativeMidiPercussionView.js';
import { createNativeMidiParameterView } from './NativeMidiParameterView.js';
import { createNativeMidiEndpointView } from './NativeMidiEndpointView.js';
import { createNativeMidiPatchView } from './NativeMidiPatchView.js';
import { createNativePhysicalGestures } from '../procgen/workstation/NativePhysicalGestures.js';
import { createNativeMidiPropertyView } from './NativeMidiPropertyView.js';

const element = (document, tag, text, className) => { const node = document.createElement(tag); if (text) node.textContent = text; if (className) node.className = className; return node; };
export function createNativeMidiConnectionView({ connectPhysicalInput = null, document, container, disclosure = null, routes, getLanes, getSelectedLaneId, onAssign, onAssignMany, onRequestPatch, onBindPatch, onSaveParameterMappings, onSavePercussion, onSaveArticulation, onSavePiano, onSavePianoControls, onSaveOrgan, onSaveOrganControls, onSaveScoreContext, onStatus = () => {} }) {
  if (!container) return { render() {}, dispose() {} };
  const root = disclosure || element(document, 'details', '', 'midi-preset-panel native-midi-connection'); root.id = 'midiNativeConnection';
  if (!disclosure) root.append(element(document, 'summary', 'Native MIDI / DAW'));
  root.append(element(document, 'p', 'Pair the optional companion to use native UMP devices or publish a performance source for a DAW. Each connection is explicitly granted.', 'midi-help'));
  const controls = element(document, 'div', '', 'midi-control-group'), routeControls = element(document, 'div', '', 'midi-control-group');
  const removers = [], buttons = [], bindEvent = (node, type, handler) => { node.addEventListener(type, handler); removers.push(() => node.removeEventListener(type, handler)); };
  const field = (label, node, parent = controls) => { const wrapper = element(document, 'label', '', 'midi-field'); wrapper.append(element(document, 'span', label), node); node.setAttribute('aria-label', label); parent.append(wrapper); return node; };
  const input = (label, value, type = 'text', parent = controls) => { const node = element(document, 'input'); node.type = type; node.value = value; return field(label, node, parent); };
  const select = (label, parent = controls) => field(label, element(document, 'select'), parent);
  const checkbox = label => { const node = input(label, '', 'checkbox'); node.checked = false; return node; };
  const button = (text, action, parent = controls, urgent = false) => {
    const node = element(document, 'button', text); node.type = 'button'; buttons.push(node);
    bindEvent(node, 'click', async () => { if (busy && !urgent) return; const operation = ++operationSerial; busy = true; render(); try { await action(); } catch (error) { if (operation === operationSerial) { message.textContent = error.message; onStatus(error.message); } } finally { if (operation === operationSerial) busy = false; render(); } }); parent.append(node); return node;
  };
  const bridgeUrl = input('Companion address', routes.client.url, 'url'), pairing = input('Local pairing code', '', 'password'); pairing.autocomplete = 'off'; pairing.spellcheck = false;
  const connect = button('Pair companion', async () => { routes.client.setUrl(bridgeUrl.value); const pairingCode = pairing.value; pairing.value = ''; await routes.connect({ pairingCode }); await showBackend(); });
  const disconnect = button('Disconnect companion', () => routes.disconnect(), controls, true);
  const backend = select('Native backend'), switchBackend = button('Select backend', async () => { await routes.client.selectBackend(Number(backend.value)); await showBackend(); });
  async function showBackend() {
    if (!routes.client.capabilities?.backendReady) {
      message.textContent = routes.client.capabilities?.compiledApis?.length ? 'Paired. Backend unavailable. Choose another compiled UMP backend or retry when the service is available.' : 'Paired. This companion has no compiled native UMP backend.';
      return;
    }
    await routes.enumerate();
    message.textContent = 'Paired. Select a device or publish a performance source.';
  }
  const endpoint = select('Native device'), refresh = button('Refresh native devices', () => routes.enumerate());
  const networkReview = checkbox('Use this reviewed OS-managed network session without app-verified authentication or encryption'), networkStatus = element(document, 'p', '', 'midi-help');
  networkStatus.setAttribute('aria-live', 'polite'); let networkReviewKey = null;
  const uncertaintyBudget = input('Clock uncertainty budget (µs)', '25000', 'number'), nativeLookahead = input('Maximum native output lookahead (ms)', '1950', 'number');
  uncertaintyBudget.min = '100'; uncertaintyBudget.max = '25000'; uncertaintyBudget.step = '100'; nativeLookahead.min = '25'; nativeLookahead.max = '1950'; nativeLookahead.step = '1';
  const timingPolicy = button('Apply timing budget with performance stopped', async () => { await routes.setTimingPolicy({ maximumUncertaintyUs: Number(uncertaintyBudget.value), maximumLookaheadMs: Number(nativeLookahead.value) }); message.textContent = 'Timing budget applied and clock recalibrated. Rebind affected native lanes before the next performance.'; });
  const groups = input('Granted groups (1–16, comma-separated)', '1');
  const sysex = checkbox('Allow SysEx / CI data and mixed data sets'), timing = checkbox('Allow timing'), sensing = checkbox('Allow active sensing'), control = checkbox('Allow endpoint control');
  const groupMask = () => {
    if (!groups.value.trim() && control.checked) return 0;
    const values = groups.value.split(',').map(value => Number(value.trim()));
    if (!values.length || values.length > 16 || values.some(value => !Number.isInteger(value) || value < 1 || value > 16)) throw new Error('Choose explicit group numbers from 1 to 16');
    return values.reduce((mask, value) => mask | 1 << value - 1, 0);
  };
  const permissions = () => Number(sysex.checked) | Number(timing.checked) << 1 | Number(sensing.checked) << 2 | Number(control.checked) << 3;
  const open = button('Grant selected device', async () => {
    const snapshot = routes.state(); if (!endpoint.value) throw new Error('Select a native input or output first');
    const grant = await routes.open({ inventoryEpoch: snapshot.inventory.inventoryEpoch, endpointToken: Number(endpoint.value), groupMask: groupMask(), permissions: permissions(), networkConsent: networkReview.checked ? OS_NETWORK_MIDI2_CONSENT : null }); selectedGrant = grant.grant;
    message.textContent = grant.direction === 'input' ? 'Input granted. Native packets retain source timestamps and precision provenance.' : 'Output granted. Assign a lane before sending.';
  });
  const publicationName = input('Published endpoint name', 'Lemmings Performance');
  const publish = button('Publish Lemmings Performance', async () => { const grant = await routes.publish({ name: publicationName.value, direction: 'output', groupMask: groupMask(), permissions: permissions() }); selectedGrant = grant.grant; message.textContent = 'Performance source published. Select it in your DAW and assign lanes below. DAW recording compatibility is unverified.'; });
  const publishInput = button('Publish control input', async () => { const grant = await routes.publish({ name: publicationName.value + ' Control', direction: 'input', groupMask: groupMask(), permissions: permissions() }); selectedGrant = grant.grant; message.textContent = 'Separate control input published under its own grant.'; });
  const active = select('Owned connection', routeControls);
  const connectionProtocol = element(document, 'p', '', 'midi-help');
  connectionProtocol.setAttribute('aria-label', 'Owned connection protocol');
  routeControls.append(connectionProtocol);
  const pressure = element(document,'p','','midi-help');
  pressure.setAttribute('aria-label','Selected native output pressure');
  const showPressure = () => {
    const row = active.value && routes.client.transportPressure?.(Number(active.value));
    pressure.hidden = !row;
    if (!row) { pressure.textContent = ''; return; }
    const target = row.oldestTargetMs === null ? '' : ' · earliest target ' + (row.oldestTargetMs - routes.client.now()).toFixed(1) + ' ms from now';
    pressure.textContent = 'Connection #' + row.grant + ' · ' + row.pendingBatches + '/' + row.maximumPendingBatches + ' pending batches · ' +
      row.pendingWords + ' UMP words' + target + ' · ' + row.acceptedWords + ' words admitted by browser · ' + row.refusedBatches +
      ' capacity refusals' + (row.lastRefusal ? ' · ' + row.lastRefusal : '') + '. Driver timing unverified.';
  };
  const revoke = button('Revoke connection / unpublish', async () => { if (!active.value) throw new Error('Select an owned connection'); await routes.closeGrant(Number(active.value)); message.textContent = 'Connection revoked; owned notes cleaned up by the companion.'; }, routeControls, true);
  const revalidate = button('Revalidate the requested groups on this owned connection', async () => { const id = Number(active.value); await routes.enumerate(); const receipt = await routes.revalidateGroups(id, groupMask()); message.textContent = 'Owned groups revalidated against current metadata. Explicitly rebind affected lanes and discover any retired CI scope again.'; selectedGrant = receipt.grant; }, routeControls);
  const lane = select('Lane', routeControls), group = select('Group', routeControls), channel = select('Channel', routeControls), protocol = select('Requested channel protocol', routeControls), sharing = select('Channel ownership', routeControls);
  for (let value = 0; value < 16; value++) { const a = element(document, 'option', String(value + 1)); a.value = String(value); group.append(a); const b = a.cloneNode(true); channel.append(b); }
  for (const [value, label] of [['midi2', 'MIDI2 · receiver support unverified'], ['midi1-in-ump', 'MIDI1 in UMP · reduced expression']]) { const option = element(document, 'option', label); option.value = value; protocol.append(option); }
  for (const [value, label] of [['dedicated', 'Dedicated lane channel'], ['shared-ensemble', 'Share ensemble channel explicitly']]) { const option = element(document, 'option', label); option.value = value; sharing.append(option); }
  const bendRange = select('Receiver per-note bend range', routeControls);
  for (const value of [0, 1, 2, 12, 24, 48, 96]) {
    const option = element(document, 'option', value ? 'Receiver set to ±' + value + ' semitones' : 'Off · fixed onset pitch');
    option.value = String(value); bendRange.append(option);
  }
  const noteManagement = input('Receiver supports per-note detach and reset before each attack', '', 'checkbox', routeControls);
  bindEvent(bendRange, 'change', () => render());
  const pitchHelp = element(document, 'p', '', 'midi-help');
  pitchHelp.textContent = 'For a dedicated MIDI2 channel only. Confirm the receiver accepts Pitch 7.9, independent note indexes and per-note bends. Choose its existing range. The app does not change receiver sensitivity. Use detach and reset to isolate sustained tails on receivers that support both flags. Without this, an old sustained voice may follow a reused note index. Reconfirm after reconnect.';
  routeControls.append(pitchHelp);
  let pitchScope = null;
  for (const target of [lane, channel, protocol, sharing]) bindEvent(target, 'change', () => render());
  const transferStatus = element(document, 'output', '', 'midi-status');
  const confirmTransfer = input('Allow one fixed test ramp on this published virtual group', '', 'checkbox', routeControls);
  const startProbe = kind => async () => {
    const confirmed = confirmTransfer.checked; confirmTransfer.checked = false;
    await routes.dataTransfer.start({ grant: Number(active.value), group: Number(group.value), kind, confirmed });
  };
  const sysexProbe = button('Send SysEx8 loopback ramp', startProbe('sysex8'), routeControls);
  const dataProbe = button('Send mixed data loopback ramp', startProbe('mixed-data-set'), routeControls);
  const cancelProbe = button('Cancel outgoing test data', () => routes.dataTransfer?.cancel(), routeControls, true);
  let reviewedTransfer = null;
  const cancelReceive = button('Cancel incoming data assembly', () => {
    const incoming = reviewedTransfer;
    if (incoming) routes.input.cancelTransfer(incoming.grant, incoming);
  }, routeControls, true);
  routeControls.append(transferStatus);
  let transferScope = null;
  bindEvent(group, 'change', () => render()); bindEvent(confirmTransfer, 'change', () => render());
  const assign = button('Route this lane', async () => {
    const selection = [active.value, lane.value, group.value, channel.value, protocol.value, sharing.value, bendRange.value, noteManagement.checked];
    await routes.prepareOutput(Number(active.value));
    if (disposed || [active.value, lane.value, group.value, channel.value, protocol.value, sharing.value, bendRange.value, noteManagement.checked].some((value, i) => value !== selection[i]))
      throw new Error('The native destination or pitch declaration changed during preparation. Review the route again.');
    if (!getLanes().some(value => value.id === lane.value)) throw new Error('Choose a current lane');
    const route = routes.bind({ laneId: lane.value, grant: Number(active.value), group: Number(group.value), channel: Number(channel.value), protocol: protocol.value, sharing: sharing.value, perNoteRange: Number(bendRange.value) || null, perNoteManagement: noteManagement.checked === true });
    onAssign(lane.value, route); message.textContent = 'Lane routed to group ' + (route.group + 1) + ', channel ' + (route.channel + 1) + '.';
  }, routeControls);
  const all = button('Allocate dedicated channels to all lanes', async () => {
    const grant = Number(active.value), selectedProtocol = protocol.value, ids = getLanes().map(value => value.id);
    await routes.prepareOutput(grant);
    const current = getLanes();
    if (disposed || grant !== Number(active.value) || selectedProtocol !== protocol.value ||
        current.length !== ids.length || current.some((row, index) => row.id !== ids[index]))
      throw new Error('The lane list or native output changed before allocation. Review the current selection.');
    const result = routes.allocateDedicated(ids, { grant, protocol: selectedProtocol }, onAssignMany);
    const assigned = result.filter(value => value.status === 'assigned').length; message.textContent = assigned + ' lanes assigned; ' + (result.length - assigned) + ' remain local only. Channels are never wrapped.';
  }, routeControls);
  const rememberRoute = button('Remember this lane route for reconnect', async () => {
    const selectedLane = getLanes().find(value => value.id === lane.value), route = routes.resolve(selectedLane?.outputId, selectedLane?.id);
    if (!route) throw new Error('Route this lane explicitly before remembering its destination');
    const reconnectIntent = await routes.saveRouteIntent(route); onAssign(selectedLane.id, { ...route, reconnectIntent }); message.textContent = 'Saved destination fingerprint and group/channel intent. Reconnect always requires a new grant and explicit review.';
  }, routeControls);
  const reviewReconnect = button('Review saved routes on selected connection', async () => { reconnectPlan = await routes.previewReconnect(Number(active.value), getLanes()); reconnectPage = 0; message.textContent = 'Reconnect review reads current identity and routing capacity. It sends no MIDI.'; }, routeControls);
  const applyReconnect = button('Apply reviewed reconnect routes', async () => {
    await routes.applyReconnect(reconnectPlan, getLanes, onAssignMany); reconnectPlan = null;
    message.textContent = 'Reviewed base routes restored. Re-activate saved device patches, profiles and expression mappings explicitly before performance.';
  }, routeControls);
  const previousReconnect = button('Previous reconnect review page', () => { reconnectPage--; }, routeControls), nextReconnect = button('Next reconnect review page', () => { reconnectPage++; }, routeControls);
  const reconnectInfo = element(document, 'output'), reconnectRows = element(document, 'div'); reconnectInfo.setAttribute('role', 'status'); reconnectInfo.setAttribute('aria-live', 'polite'); routeControls.append(reconnectInfo, reconnectRows);
  const paintReconnect = () => {
    const rows = reconnectPlan?.rows || [], first = reconnectPage * 64;
    reconnectInfo.textContent = reconnectPlan ? 'Explicit connection #' + reconnectPlan.grant + ' · fingerprint ' + reconnectPlan.deviceFingerprint.slice(0, 12) + ' · ' + rows.filter(row => row.status === 'ready').length + ' ready / ' + rows.length + ' saved routes · rows ' + (rows.length ? first + 1 : 0) + '–' + Math.min(first + 64, rows.length) : 'Saved destination intent never opens or activates a device automatically.';
    reconnectRows.replaceChildren(); if (!rows.length) return;
    const table = element(document, 'table'), header = element(document, 'tr'); for (const title of ['Lane', 'Group / channel', 'Reconnect review']) header.append(element(document, 'th', title)); table.append(header);
    const names = new Map(getLanes().map(lane => [lane.id, lane.name || lane.id]));
    for (const row of rows.slice(first, first + 64)) { const tr = element(document, 'tr'); for (const text of [names.get(row.laneId) || row.laneId, row.group == null ? '—' : (row.group + 1) + ' / ' + (row.channel + 1), row.status + (row.reason ? ' · ' + row.reason : row.reactivation.length ? ' · then review ' + row.reactivation.join(', ') : '')]) tr.append(element(document, 'td', text)); table.append(tr); }
    reconnectRows.append(table);
  };
  const exportTrace = button('Save native wire trace', () => {
    const blob = new Blob([JSON.stringify(routes.wireTrace(), null, 2)], { type: 'application/json' }), url = URL.createObjectURL(blob), link = element(document, 'a'); link.href = url; link.download = 'lemmings-native-wire-trace.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 0);
  }, routeControls);
  const ciInput = select('CI receive connection', routeControls), ciPeer = select('Discovered peer', routeControls);
  const showCi = () => {
    const state = ciSession?.state(); ciStatus.textContent = state ? 'Device discovery: ' + state.status + (state.reason ? ' · ' + state.reason : '') + ' · ' + state.peers.length + ' peers' : 'Device features unknown. Discovery requires separately selected SysEx input and output grants.';
    options(ciPeer, (state?.peers || []).map(peer => [peer.muid, 'Peer 0x' + peer.muid.toString(16).padStart(7, '0') + ' · CI v' + peer.version + ' · ' + peer.freshness]), 'Choose a discovered peer');
  };
  const ensureCi = async () => {
    const selected = { inputGrant: Number(ciInput.value), outputGrant: Number(active.value), group: Number(group.value) }, previous = ciSession?.state();
    if (ciSession && (previous.inputGrant !== selected.inputGrant || previous.outputGrant !== selected.outputGrant || previous.group !== selected.group || ['stale', 'disposed'].includes(previous.status))) {
      ciUnsubscribe?.(); ciUnsubscribe = null; await routes.closeCiSession(ciSession); ciSession = null;
    }
    if (!ciSession) { ciSession = routes.createCiSession(selected); ciUnsubscribe = ciSession.subscribe(showCi); showCi(); } return ciSession;
  };
  const ciDiscover = button('Discover device features (SysEx)', async () => { const session = await ensureCi(); await session.discover(); showCi(); }, routeControls);
  const ciInformation = button('Read endpoint information', async () => { if (!ciSession || !ciPeer.value) throw new Error('Discover and select a current peer'); const reply = await ciSession.endpointInformation(Number(ciPeer.value)); message.textContent = 'Endpoint information received: ' + reply.informationData.length + ' bytes.'; showCi(); }, routeControls);
  const ciProcess = button('Read Process Inquiry support', async () => { if (!ciSession || !ciPeer.value) throw new Error('Discover and select a current peer'); const reply = await ciSession.processCapabilities(Number(ciPeer.value)); message.textContent = 'Device Process Inquiry feature bitmap: 0x' + reply.supportedFeatures.toString(16) + '.'; showCi(); }, routeControls);
  const ciClose = button('Close device discovery', async () => { ciUnsubscribe?.(); ciUnsubscribe = null; if (ciSession) await routes.closeCiSession(ciSession); ciSession = null; showCi(); }, routeControls);
  const profileScope = select('Profile scope', routeControls);
  for (const [value, label] of [['channel', 'Selected channel / manager'], ['126', 'Selected group'], ['127', 'Function block — all profiles']]) { const option = element(document, 'option', label); option.value = value; profileScope.append(option); }
  const profileChoice = select('Device profile', routeControls), profileChannels = input('Requested profile channels (including manager)', '2', 'number', routeControls);
  profileChannels.min = '1'; profileChannels.max = '256'; profileChannels.step = '1';
  const profileConsent = input('Apply this profile change to the selected device; playback is stopped and controllers may be reassigned', '', 'checkbox', routeControls);
  const selectedProfile = () => profileSession?.state().profiles.find(row => [row.group, row.scope, row.id].join(':') === profileChoice.value) || null;
  const showProfiles = () => {
    const state = profileSession?.state(), previous = profileChoice.value;
    options(profileChoice, (state?.profiles || []).map(row => [[row.group, row.scope, row.id].join(':'), (row.specification?.name || 'Unreviewed profile ' + row.id.match(/../g).join(' ')) +
      ' · group ' + (row.group + 1) + ' · ' + (row.scope < 16 ? 'channel ' + (row.scope + 1) : row.scope === 126 ? 'group scope' : 'function-block scope') +
      ' · ' + (row.enabled == null ? 'unknown' : row.enabled ? 'enabled' : 'disabled') + (row.channels == null ? '' : ' · ' + row.channels + ' channels') + (row.origin === 'changed-externally' ? ' · changed externally' : '')]), 'Read and select a profile');
    if (previous !== profileChoice.value) profileConsent.checked = false;
    const row = selectedProfile(), result = state?.latest, mutable = !!row?.specification && row.group === state?.group && row.freshness === 'current' && row.supported;
    profileStatus.textContent = state ? 'Device profiles: ' + state.profiles.length + ' · ' + (state.busy ? 'pending' : result?.status || 'idle') + (result?.reason ? ' · ' + result.reason : '') +
      (row?.allocation ? ' · channel allocation ' + row.allocation.current + ' / ' + row.allocation.maximum : '') +
      (row?.mpeFeatures ? ' · bend ' + (row.mpeFeatures.pitchBend ? 'supported' : 'unsupported') + ' · pressure form ' + row.mpeFeatures.pressure + ' · third-axis form ' + row.mpeFeatures.thirdAxis : '') +
      (row ? ' · ' + (row.specification?.revision || 'Unreviewed specification; read-only inspection') : '') : 'Device profiles are unknown until queried.';
    profileEnable.disabled = busy || !mutable || !profileConsent.checked; profileDisable.disabled = busy || !mutable || !profileConsent.checked;
    profileDetails.disabled = busy || !row || row.group !== state?.group;
    mpeFeatures.disabled = busy || row?.id !== '7e31000101' || row?.group !== state?.group; mpeAssign.disabled = busy || row?.id !== '7e31000101' || row?.group !== state?.group || !row?.enabled || !row?.mpeFeatures || !Number.isInteger(row?.channels); profileCancel.disabled = !state?.busy;
  };
  const ensureProfile = async () => {
    const session = await ensureCi(), peerMuid = Number(ciPeer.value);
    if (!ciPeer.value) throw new Error('Discover and select a current Profile Configuration peer');
    if (!profileSession || profileCi !== session || profileSession.state().peerMuid !== peerMuid) {
      profileUnsubscribe?.(); profileUnsubscribe = null; profileSession = routes.createProfileSession(session, peerMuid); profileCi = session;
      profileUnsubscribe = profileSession.subscribe(showProfiles); profileConsent.checked = false;
    }
    return profileSession;
  };
  const profileRead = button('Read supported device profiles', async () => { const session = await ensureProfile(); const result = await session.inquire(profileScope.value === 'channel' ? Number(channel.value) : Number(profileScope.value)); message.textContent = result.reason || 'Profile inquiry: ' + result.status; showProfiles(); }, routeControls);
  const profileDetails = button('Read profile channel allocation', async () => { const session = await ensureProfile(), row = selectedProfile(); if (!row || row.group !== session.state().group) throw new Error('Select a profile in the current group'); const result = await session.details(row.profile, row.scope, 0); message.textContent = result.reason || 'Channel allocation: ' + result.status; showProfiles(); }, routeControls);
  const changeProfile = async enabled => {
    const row = selectedProfile(), session = await ensureProfile(); if (!row || row.group !== session.state().group) throw new Error('Select a reviewed profile in the current group');
    if (disposed || selectedProfile()?.revision !== row.revision) throw new Error('The selected profile changed. Review it again.');
    const result = await session.setEnabled({ profile: row.profile, scope: row.scope, enabled, channels: Number(profileChannels.value), confirmed: profileConsent.checked });
    profileConsent.checked = false; message.textContent = result.reason || (result.status === 'ok' ? 'Device reported the requested profile state. Review its accepted channel count, then explicitly reassign affected native lanes.' : 'Profile change: ' + result.status); showProfiles();
  };
  const profileEnable = button('Enable selected profile', () => changeProfile(true), routeControls), profileDisable = button('Disable selected profile', () => changeProfile(false), routeControls);
  const mpePressure = select('MPE pressure form', routeControls), mpeThird = select('MPE third-axis form', routeControls);
  for (const picker of [mpePressure, mpeThird]) for (const [value, label] of [['classic', 'Classic controller'], ['bipolar', 'Negotiated bipolar registered controller']]) { const option = element(document, 'option', label); option.value = value; picker.append(option); }
  const mpeFeatures = button('Read MPE optional features', async () => {
    const session = await ensureProfile(), row = selectedProfile(); if (!row || row.id !== '7e31000101' || row.group !== session.state().group) throw new Error('Select the current-group MPE profile');
    const result = await session.details(row.profile, row.scope, 1); message.textContent = result.reason || 'MPE features: ' + result.status; showProfiles();
  }, routeControls);
  const mpeAssign = button('Use accepted MPE allocation for this lane', async () => {
    const selectedLane = lane.value, selectedProtocol = protocol.value, selectedPressure = mpePressure.value, selectedAxis = mpeThird.value;
    const row = selectedProfile(), session = await ensureProfile(); if (!row || row.group !== session.state().group) throw new Error('Select an enabled MPE profile in this group');
    if (!getLanes().some(value => value.id === lane.value)) throw new Error('Choose a current lane');
    await routes.prepareOutput(session.state().outputGrant);
    if (disposed || selectedLane !== lane.value || selectedProtocol !== protocol.value || selectedPressure !== mpePressure.value ||
        selectedAxis !== mpeThird.value || selectedProfile()?.revision !== row.revision) throw new Error('The MPE allocation or destination changed. Review it again.');
    const route = routes.bindMpe({ laneId: lane.value, session, profile: row.profile, scope: row.scope, protocol: protocol.value, pressureForm: mpePressure.value, thirdAxisForm: mpeThird.value });
    onAssign(lane.value, route); message.textContent = 'CI MPE uses manager group ' + (route.mpe.manager.group + 1) + ', channel ' + (route.mpe.manager.channel + 1) + ' and ' + route.mpe.members.length +
      ' independent members. Lane gain controls the cohort on its manager. Program recall stays a separate device change; shared same-pitch voices use separate members.'; showProfiles();
  }, routeControls);
  const profileCancel = button('Cancel profile request', () => { profileSession?.cancel(); showProfiles(); }, routeControls, true);
  bindEvent(profileChoice, 'change', () => { profileConsent.checked = false; if (selectedProfile()?.specification?.channelStructure === 'single-channel') profileChannels.value = '1'; showProfiles(); percussionView.render(); }); bindEvent(profileConsent, 'change', showProfiles);
  const isolated = checkbox('Device idle; no other playback, controller or Thru traffic');
  const showReport = () => {
    const state = reportSession?.state(), result = state?.latest; cancelState.disabled = !state?.busy; reportStatus.textContent = state ? 'Controller state: ' + state.phase + (state.probe ? ' · checking reportable categories' : '') + (result?.reason ? ' · ' + result.reason : '') : 'Controller state is unknown until an isolated report completes.';
    reportValues.replaceChildren();
    if (!result?.observation) return;
    const observation = result.observation;
    reportValues.append(element(document, 'p', observation.values.length + ' reported values · ' + observation.conflicts.length + ' newer local-edit conflicts · unreported values remain unknown.', 'midi-help'));
    const table = element(document, 'table'), head = element(document, 'tr');
    for (const label of ['Group / channel', 'Reported control', 'Raw value', 'Wire bits']) head.append(element(document, 'th', label)); table.append(head);
    for (const entry of observation.values.slice(0, 64)) { const row = element(document, 'tr'); for (const text of [(entry.group + 1) + ' / ' + (entry.channel == null ? '—' : entry.channel + 1), entry.kind + (entry.index === '' ? '' : ' ' + entry.index), String(entry.value), String(entry.wireBits)]) row.append(element(document, 'td', text)); table.append(row); }
    reportValues.append(table); if (observation.values.length > 64) reportValues.append(element(document, 'p', 'Showing the first 64 values. The original input trace retains the received packets.', 'midi-help'));
  };
  const readState = button('Read selected channel state', async () => {
    const session = await ensureCi(); if (!ciPeer.value) throw new Error('Discover and select a current peer');
    if (reportSession && reportCi !== session) { reportUnsubscribe?.(); reportSession = null; reportCi = null; }
    if (!reportSession) { reportSession = routes.createMessageReportSession(session); reportCi = session; reportUnsubscribe = reportSession.subscribe(showReport); }
    const owner = reportSession;
    const result = await owner.read({ peerMuid: Number(ciPeer.value), channel: Number(channel.value), controllers: 63, quiescent: isolated.checked });
    if (owner !== reportSession) return; message.textContent = result.status === 'complete' ? 'Read-only controller state received; authored settings remain separate.' : result.reason || result.status; showReport();
  }, routeControls);
  const cancelState = button('Cancel state read', () => reportSession?.cancel(), routeControls, true);
  const exportInput = button('Save native input trace', () => {
    const blob = new Blob([JSON.stringify(routes.input.trace(), null, 2)], { type: 'application/json' }), url = URL.createObjectURL(blob), link = element(document, 'a'); link.href = url; link.download = 'lemmings-native-input-trace.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 0);
  }, routeControls);
  const status = element(document, 'output', '', 'midi-status'), message = element(document, 'p', '', 'midi-help'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const details = element(document, 'p', '', 'midi-help'); details.textContent = 'A native connection does not verify the receiver or DAW. Queued, driver-submitted, receiver-observed and audible are separate stages. Receiver protocol, conversion and original hardware precision remain unknown until independently qualified.';
  const inputStatus = element(document, 'output', '', 'midi-status'); inputStatus.setAttribute('aria-live', 'off');
  const ciStatus = element(document, 'output', '', 'midi-status'); ciStatus.setAttribute('role', 'status'); ciStatus.setAttribute('aria-live', 'polite');
  const reportStatus = element(document, 'output', '', 'midi-status'), reportValues = element(document, 'div'); reportStatus.setAttribute('role', 'status'); reportStatus.setAttribute('aria-live', 'polite');
  const profileStatus = element(document, 'output', '', 'midi-status'); profileStatus.setAttribute('role', 'status'); profileStatus.setAttribute('aria-live', 'polite');
  root.append(controls, networkStatus, routeControls, pressure, status, inputStatus, ciStatus, profileStatus, reportStatus, reportValues, message, details); if (!disclosure) container.append(root);
  const endpointView = createNativeMidiEndpointView({ document, container: root, routes, getOutputGrant: () => Number(active.value) || null, onStatus });
  const propertyView = createNativeMidiPropertyView({ document, container: root, routes, getCiSession: ensureCi, getPeerMuid: () => ciPeer.value ? Number(ciPeer.value) : null, onStatus });
  const patchView = createNativeMidiPatchView({ document, container: root, routes, getCiSession: ensureCi, getPeerMuid: () => ciPeer.value ? Number(ciPeer.value) : null, getLaneId: () => lane.value,
    getWireTarget: () => ({ grant: Number(active.value), group: Number(group.value), channel: Number(channel.value), protocol: protocol.value }), onRequestPatch, onBindPatch, onStatus });
  const parameterView = createNativeMidiParameterView({ document, container: root, routes, getCiSession: ensureCi, getPeerMuid: () => ciPeer.value ? Number(ciPeer.value) : null,
    getLane: () => getLanes().find(row => row.id === lane.value), getWireTarget: () => ({ grant: Number(active.value), group: Number(group.value), channel: Number(channel.value), protocol: protocol.value }), onSaveMappings: onSaveParameterMappings, onStatus });
  let profileSession = null, profileCi = null, profileUnsubscribe = null;
  let reportSession = null, reportCi = null, reportUnsubscribe = null, ciSession = null, ciUnsubscribe = null, inputTimer = null;
  const renderInput = () => {
    const input = routes.input.state(), transfer = input.lastTransfer;
    const activeTransfers = routes.input.activeTransfers?.() ?? [];
    reviewedTransfer = transfer?.status === 'receiving' ? transfer : activeTransfers.at(-1) ?? null;
    cancelReceive.disabled = !reviewedTransfer;
    cancelReceive.textContent = reviewedTransfer
      ? 'Cancel incoming data assembly · grant ' + reviewedTransfer.grant + ' · group ' + (reviewedTransfer.group + 1) +
        (reviewedTransfer.streamId == null ? ' · data set ' + reviewedTransfer.dataSetId : ' · stream ' + reviewedTransfer.streamId)
      : 'Cancel incoming data assembly';
    inputStatus.textContent = (transfer ? transfer.kind + ' · group ' + (transfer.group + 1) + ' · ' + transfer.status + ' · ' + transfer.bytes +
      ' bytes' + (transfer.reason ? ' · ' + transfer.reason : '') + ' · ' : '') + input.receivedPackets + ' native input packets · ' + input.losses + ' loss boundaries' + (input.lastObservation ? ' · ' + input.lastObservation.category + (input.lastObservation.jrTiming ? ' · JR ' + input.lastObservation.jrTiming.status + ' · ' + input.lastObservation.jrTiming.reason : '') : ''); };
  let reconnectPlan = null, reconnectPage = 0;
  let operationSerial = 0, disposed = false, busy = false, selectedGrant = null, inventoryEpoch = null, backendIdentity = null, laneSignature = '';
  const percussionView = createNativeMidiPercussionView({ document, container: root, routes, getLane: () => getLanes().find(row => row.id === lane.value),
    getWireTarget: () => ({ grant: Number(active.value), group: Number(group.value), channel: Number(channel.value), protocol: protocol.value }), getProfileSession: ensureProfile, getProfileRecord: selectedProfile,
    onSave: onSavePercussion, onAssign, onStatus });
  const articulationView = createNativeMidiArticulationView({ document, container: root, routes, getLane: () => getLanes().find(row => row.id === lane.value),
    getWireTarget: () => ({ grant: Number(active.value), group: Number(group.value), channel: Number(channel.value), protocol: protocol.value }), getProfileSession: ensureProfile, getProfileRecord: selectedProfile,
    onSave: onSaveArticulation, onAssign, onStatus });
  const pianoView = createNativeMidiPianoView({ document, container: root, routes, getLane: () => getLanes().find(row => row.id === lane.value),
    getWireTarget: () => ({ grant: Number(active.value), group: Number(group.value), channel: Number(channel.value), protocol: protocol.value }), getProfileSession: ensureProfile, getProfileRecord: selectedProfile,
    onSave: onSavePiano, onSaveControls: onSavePianoControls, onAssign, onStatus });
  const organView = createNativeMidiOrganView({ document, container: root, routes, getLane: () => getLanes().find(row => row.id === lane.value),
    getWireTarget: () => ({ grant: Number(active.value), group: Number(group.value), channel: Number(channel.value), protocol: protocol.value }), getProfileSession: ensureProfile, getProfileState: () => profileSession?.state(),
    onSave: onSaveOrgan, onSaveControls: onSaveOrganControls, onAssign, onStatus });
  const options = (node, rows, placeholder) => {
    const previous = node.value; node.replaceChildren(); const empty = element(document, 'option', placeholder); empty.value = ''; node.append(empty);
    for (const [value, label] of rows) { const option = element(document, 'option', label); option.value = String(value); node.append(option); } node.value = [...node.options].some(option => option.value === previous) ? previous : '';
  };
  const captureView = createNativeMidiCaptureView({ document, container: root, routes, getGrant: () => Number(active.value), getGroup: () => Number(group.value), onStatus });
  const scoreContextView = createNativeMidiScoreContextView({ document, container: root, routes, getLane: () => getLanes().find(row => row.id === lane.value), getReceiveScope: () => ({ grant: Number(ciInput.value), group: Number(group.value) }), onSave: onSaveScoreContext, onStatus });
  let gestures=null, gestureTimer=null, showGesture=()=>{};
  if (connectPhysicalInput) {
    const group=element(document,'fieldset','','midi-control-group');
    group.append(element(document,'legend','Physical input · local commands only'),
      element(document,'p','Choose an owned input with Thru off and no native outputs. Learn a note for a skill or single cell, or a controller for release timing. Edits apply at the next tick. Close this panel to disarm. Committed edits remain in the world.','midi-help'));
    const target=select('Physical command',group);
    for (const [kind,label] of [['spawnBeatTicks','Release gap · ticks'],['spawnSpreadTicks','Release spread · ticks'],
      ['builders','Builder'],['miners','Miner'],['diggers','Digger'],['bashers','Basher'],['addSolid','Add solid cell'],['removeSolid','Remove solid cell']]) {
      const option=element(document,'option',label); option.value=kind; target.append(option);
    }
    const actor=input('Target actor ID','','number',group),x=input('Cell X','','number',group),y=input('Cell Y','','number',group);
    const cohort=input('Rotate skill notes across the target actor’s current birth cohort','','checkbox',group);
    const min=input('Minimum ticks','1','number',group),max=input('Maximum ticks','48','number',group);
    const deadband=input('Deadband fraction','0','number',group),smoothing=input('Smoothing fraction','0','number',group);
    const step=input('Ticks per relative increment','1','number',group),pickup=input('Wait for pickup','','checkbox',group);
    for (const field of [min,max,deadband,smoothing,step]) field.step='any';
    const notice=element(document,'p','','midi-help'); notice.setAttribute('aria-label','Physical input evidence');
    const learn=button('Learn next input',()=>gestures.learn(Number(active.value)),group);
    const bind=button('Bind physical command',()=>gestures.bind({grant:Number(active.value),target:target.value,actorId:actor.valueAsNumber,cohort:cohort.checked===true,
      x:x.valueAsNumber,y:y.valueAsNumber,min:min.valueAsNumber,max:max.valueAsNumber,pickup:pickup.checked,
      relativeStep:step.valueAsNumber,deadband:deadband.valueAsNumber,smoothing:smoothing.valueAsNumber}),group);
    const stop=button('Disarm physical input',()=>gestures.disarm(),group,true);
    group.append(notice); root.append(group);
    showGesture=()=>{
      if (disposed || !gestures) return;
      gestures.revalidate();
      const state=gestures.state(),source=state.learned||state.last?.source;
      learn.disabled=busy || !routes.input.scope(Number(active.value));
      bind.disabled=busy || !state.learned || state.grant!==Number(active.value);
      stop.disabled=state.grant==null;
      const label=source ? ' · '+source.status+' · group '+(source.group+1)+' · channel '+(source.channel+1)+
        (source.note!=null?' · note '+source.note:'')+(source.controller!=null?' · controller '+source.controller:'')+
        (source.bank!=null?' · bank '+source.bank+' index '+source.index:'')+' · '+source.value+' ('+source.bits+'-bit carrier, source precision unknown) · '+source.sourceTimestampNs+' ns' : '';
      notice.textContent=state.notice+' · '+state.active+' mappings · '+state.held+' held'+label+(state.last?.id?' · '+state.last.id:'')+
        (state.last?.cohortId?' · '+state.last.cohortId+' · actor '+state.last.command.target.actorId:'');
    };
    gestures=connectPhysicalInput(createNativePhysicalGestures,()=>{
      if (!disposed && root.open && gestureTimer===null) gestureTimer=setTimeout(()=>{ gestureTimer=null; showGesture(); },80);
    },routes);
  }
  function render() {
    if (disposed) return;
    if (!root.open) return;
    const state = routes.state(), connected = !!state.connectionEpoch, writable = state.grants.some(row => row.direction === 'output');
    const available = connected && !!routes.client.capabilities?.backendReady;
    for (const node of buttons) node.disabled = busy;
    connect.disabled ||= connected; disconnect.disabled = !connected; refresh.disabled ||= !available; open.disabled ||= !available || !state.inventory; publish.disabled ||= !available; publishInput.disabled ||= !available;
    const selected = state.grants.find(row => row.grant === (selectedGrant || Number(active.value)));
    const transfer = routes.dataTransfer?.state(), sending = ['queued', 'sending'].includes(transfer?.status);
    const nextScope = JSON.stringify([state.connectionEpoch, selected?.grant, group.value, selected?.groupMask]);
    if (transferScope !== nextScope) { transferScope = nextScope; confirmTransfer.checked = false; }
    confirmTransfer.disabled = !routes.dataTransfer || !selected?.virtual || selected.direction !== 'output' || !(selected.permissions & 1) ||
      !group.value || !(selected.groupMask & 1 << Number(group.value)) || busy || sending;
    sysexProbe.disabled = dataProbe.disabled = confirmTransfer.disabled || !confirmTransfer.checked;
    cancelProbe.disabled = !sending;
    transferStatus.textContent = transfer ? transfer.kind + ' · ' + transfer.status + ' · ' + transfer.submittedBytes + '/' + transfer.requestedBytes +
      ' bytes submitted · receiver unconfirmed' + (transfer.reason ? ' · ' + transfer.reason : '') : 'Only the fixed 0–255 diagnostic pattern can be sent. Received data stays inert.';
    revalidate.disabled ||= !selected || selected.virtual || routes.client.capabilities?.groupRetirementVersion !== 1 || !(selected.originalGroupMask & ~selected.groupMask);
    switchBackend.disabled ||= !connected || !!state.grants.length; revoke.disabled = !state.grants.length; assign.disabled ||= !writable; all.disabled ||= !writable; exportTrace.disabled ||= !state.traceRecords; exportInput.disabled ||= !state.ingress.receivedPackets; renderInput();
    timingPolicy.disabled ||= !connected; rememberRoute.disabled ||= !routes.resolve(getLanes().find(value => value.id === lane.value)?.outputId, lane.value); reviewReconnect.disabled ||= !writable || !active.value; applyReconnect.disabled ||= !reconnectPlan?.rows.some(row => row.status === 'ready') || reconnectPlan.grant !== Number(active.value); previousReconnect.disabled ||= reconnectPage <= 0; nextReconnect.disabled ||= !reconnectPlan || (reconnectPage + 1) * 64 >= reconnectPlan.rows.length; paintReconnect();
    status.textContent = state.state + (connected ? ' · native UMP · ' + state.grants.length + ' owned connections · clock ' + state.clock.status + ' · epoch ' + (state.clock.epoch ?? 'unknown') + (Number.isFinite(state.clock.uncertaintyUs) ? ' · uncertainty ≤' + Math.ceil(state.clock.uncertaintyUs) + 'µs / ' + state.clock.maximumUncertaintyUs + 'µs · estimated drift ' + state.clock.driftPpm.toFixed(1) + 'ppm' : '') + (state.clock.reason ? ' · ' + state.clock.reason : '') : ' · local audio remains available');
    const capabilities = routes.client.capabilities;
    const ciReady = !!capabilities?.ciCodec && connected && state.grants.some(row => row.direction === 'input' && (row.permissions & 1)) && state.grants.some(row => row.direction === 'output' && (row.permissions & 1));
    ciDiscover.disabled ||= !ciReady; ciInformation.disabled ||= !ciSession; ciProcess.disabled ||= !ciSession; ciClose.disabled ||= !ciSession; readState.disabled ||= !ciReady || capabilities?.ciMessageReportCodecVersion !== 1; cancelState.disabled = !reportSession?.state().busy; showReport(); profileRead.disabled ||= !ciReady || capabilities?.ciProfileCodecVersion !== 1; showProfiles();
    options(ciInput, state.grants.filter(row => row.direction === 'input' && (row.permissions & 1)).map(row => [row.grant, row.endpoint?.name || 'Published control input']), 'Choose a SysEx input'); showCi();
    const choices = capabilities?.compiledApis ?? [];
    const identity = JSON.stringify([state.connectionEpoch, capabilities?.selectedApi, choices]);
    if (identity !== backendIdentity) {
      backendIdentity = identity;
      options(backend, choices.map(api => [api.id, api.name]), 'Choose backend');
      backend.value = choices.some(api => api.id === capabilities?.selectedApi) ? String(capabilities.selectedApi) : '';
      inventoryEpoch = null;
      endpoint.value = '';
    }
    backend.disabled = busy || !connected || !choices.length || !!state.grants.length;
    switchBackend.disabled ||= backend.disabled || !backend.value;
    if (state.inventory?.inventoryEpoch !== inventoryEpoch) { inventoryEpoch = state.inventory?.inventoryEpoch ?? null; options(endpoint, (state.inventory?.endpoints || []).map(row => [row.endpointToken, row.name + (inspectNativeEndpointTransport(row).kind === 'os-managed-network-midi2' ? ' · Network MIDI 2 (OS)' : '') + ' · device #' + row.endpointToken + ' · ' + row.direction + (row.groupMask == null ? ' · group support unknown' : ' · groups ' + Array.from({ length: 16 }, (_, i) => row.groupMask & 1 << i ? i + 1 : null).filter(Boolean).join(','))]), 'Choose a native device'); }
    const selectedEndpoint = state.inventory?.endpoints.find(row => row.endpointToken === Number(endpoint.value)), transport = inspectNativeEndpointTransport(selectedEndpoint), network = transport.kind === 'os-managed-network-midi2';
    const reviewKey = JSON.stringify([state.connectionEpoch, state.inventory?.inventoryEpoch, endpoint.value,
      transport.kind, transport.id, transport.code, selectedEndpoint?.direction, groups.value, permissions()]);
    if (networkReviewKey !== reviewKey) { networkReview.checked = false; networkReviewKey = reviewKey; }
    networkReview.parentElement.hidden = !network; networkReview.disabled = busy || !connected;
    const portable = transport.evidence === 'matched-ump-port-api';
    networkStatus.hidden = !network && !portable; networkStatus.textContent = network ? 'Network MIDI 2 · OS-managed NET2UDP. Configure and approve the peer in Windows Network MIDI Setup. Peer address, pending invitations, authentication, encryption, packet loss and link RTT are not observed by this pinned endpoint adapter. Closing the app grant does not remove the OS session. New endpoint/bridge generations require fresh review.' : '';
    if (portable) networkStatus.textContent = nativePortDescription(transport);
    open.disabled ||= !selectedEndpoint || network && !networkReview.checked;
    options(active, state.grants.map(row => [row.grant, (row.endpoint?.name || 'Published ' + row.direction) + ' · connection #' + row.grant + ' · ' + row.direction]), 'Choose an owned connection');
    if (selectedGrant && state.grants.some(row => row.grant === selectedGrant)) active.value = String(selectedGrant);
    const owned = state.grants.find(row => row.grant === Number(active.value));
    connectionProtocol.textContent = nativePortDescription(owned?.transport);
    connectionProtocol.hidden = !connectionProtocol.textContent;
    const incompatible = protocol.value === 'midi2' && nativeMidi1Only(owned?.transport);
    assign.disabled ||= !owned || owned.direction !== 'output' || incompatible;
    all.disabled ||= !owned || owned.direction !== 'output' || incompatible;
    showPressure(); showGesture();
    const lanes = getLanes(), signature = lanes.map(value => value.id + ':' + value.name).join('|');
    if (signature !== laneSignature) { laneSignature = signature; options(lane, lanes.map(value => [value.id, value.name || value.id]), 'Choose a lane'); if (!lane.value) lane.value = getSelectedLaneId(); }
    const nextPitchScope = JSON.stringify([state.connectionEpoch, active.value, lane.value, group.value, channel.value, protocol.value, sharing.value]);
    if (nextPitchScope !== pitchScope) { bendRange.value = '0'; noteManagement.checked = false; pitchScope = nextPitchScope; }
    bendRange.disabled = busy || !writable || incompatible || protocol.value !== 'midi2' || sharing.value !== 'dedicated';
    if (!Number(bendRange.value)) noteManagement.checked = false;
    noteManagement.disabled = bendRange.disabled || !Number(bendRange.value);
    endpointView.render(); propertyView.render(); patchView.render(); parameterView.render(); percussionView.render(); articulationView.render(); pianoView.render(); organView.render(); scoreContextView.render(); captureView.render();
  }
  bindEvent(root, 'toggle', () => { if (root.open) render(); else gestures?.disarm('Panel closed.'); });
  bindEvent(backend, 'change', render);
  bindEvent(endpoint, 'change', render); bindEvent(networkReview, 'change', render);
  for (const field of [groups, sysex, timing, sensing, control]) bindEvent(field, 'input', render);
  bindEvent(active, 'change', () => { gestures?.disarm('Input selection changed.'); selectedGrant = Number(active.value) || null; reconnectPlan = null; reconnectPage = 0; render(); });
  for (const picker of [lane, group, channel, protocol, ciInput, ciPeer]) bindEvent(picker, 'change', render);
  let pressureTimer=null;
  const removePressure=routes.client.subscribe?.(event=>{
    if (disposed || !root.open || event.event!=='receipt' || pressureTimer!=null) return;
    pressureTimer=setTimeout(()=>{ pressureTimer=null; if (!disposed && root.open) showPressure(); },100);
  });
  const unsubscribe = routes.subscribe(event => { if (!event) gestures?.revalidate(); if (!root.open) return; if (!event) render(); else if (inputTimer == null) inputTimer = setTimeout(() => { inputTimer = null; if (root.open) { renderInput(); scoreContextView.render(); exportInput.disabled = busy || !routes.input.state().receivedPackets; } }, 50); }); render();
  return { render, dispose() { if (disposed) return; disposed = true; operationSerial++; unsubscribe(); gestures?.dispose(); clearTimeout(gestureTimer); removePressure?.(); clearTimeout(pressureTimer); endpointView.dispose(); propertyView.dispose(); patchView.dispose(); parameterView.dispose(); percussionView.dispose(); articulationView.dispose(); pianoView.dispose(); organView.dispose(); scoreContextView.dispose(); captureView.dispose(); profileUnsubscribe?.(); profileUnsubscribe = null; ciUnsubscribe?.(); ciUnsubscribe = null; reportUnsubscribe?.(); reportUnsubscribe = null; clearTimeout(inputTimer); inputTimer = null; for (const remove of removers) remove(); root.remove(); } };
}
