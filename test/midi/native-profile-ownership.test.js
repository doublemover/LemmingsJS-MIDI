import { expect } from 'chai';
import FakeTimers from '@sinonjs/fake-timers';
import { createProfileSession } from '../../js/midi/native/ProfileSession.js';
import { createMpeProfileBinding, MPE_PROFILE_ID } from '../../js/midi/native/MpeProfileAdapter.js';
import { DRUM_PROFILE_ID } from '../../js/midi/native/DrumProfileAdapter.js';

const setup = () => {
  const identity = { group: 3, inputGrant: 1, outputGrant: 2, connectionEpoch: 4, epoch: 1, localMuid: 7 };
  let receive, notify, now = 0; const invalidations = [], sent = [];
  const ci = { getPeer: () => ({ version: 2, categories: 4 }), state: () => identity,
    subscribeProtocol(fn) { receive = fn; return () => {}; }, subscribe(fn) { notify = fn; return () => {}; },
    sendReadControl: async (_, request) => { sent.push(request); }, sendProfileControl: async (_, request) => { sent.push(request); } };
  const routes = { client: { session: 4, capabilities: { ciProfileCodecVersion: 1 }, cancelExecution: async () => ({ kind: 'cancelled-execution' }) },
    holdForObservation: () => ({}), releaseObservation() {}, isGrantActive: () => true, allocateExecutionEpoch: () => 3, state: () => ({ revision: 1, grants: [{ grant: 2, direction: 'output' }] }),
    invalidateDeviceState: async (grant, reason) => { invalidations.push({ grant, reason }); } };
  const session = createProfileSession({ routes, ci, peerMuid: 17, now: () => now, timeoutMs: 100 });
  const report = (subtype, profile, extra = {}, group = 3) => receive({ kind: 'ci', epoch: 1, group,
    message: { subtype, profile, sourceMuid: 17, destinationMuid: 7, scope: 14, version: 2, ...extra } });
  const details = async (id, data) => {
    const pending = session.details(id, 14, 1); report(41, id, { target: 1, profileData: data });
    expect((await pending).status).to.equal('ok'); return session.binding(id, 14);
  };
  return { routes, report, session, sent, details, invalidations, advance(ms) { now += ms; }, retire() { identity.epoch++; notify(); } };
};

describe('native profile allocation lifetime', () => {
  for (const id of [MPE_PROFILE_ID, DRUM_PROFILE_ID]) it('never resurrects a route after disable, re-enable and identical details for ' + id.join('.'), async () => {
    const f = setup(), mpe = id === MPE_PROFILE_ID, channels = mpe ? 4 : 1, features = mpe ? [1,1,2,2] : [1,127,127,127,127,127,127,127,127,63];
    const valid = binding => mpe ? f.session.isBindingCurrent(binding) : f.session.isProfileBindingCurrent(binding);
    const bind = async () => {
      const record = await f.details(id, features);
      return mpe ? createMpeProfileBinding(record, { groupMask: 24, protocol: 'midi2' }) : record;
    };
    try {
      f.report(36,id,{ channels }); const first = await bind(); expect(valid(first)).to.equal(true);
      if (mpe) expect(first.members.map(row => [row.group,row.channel])).to.deep.equal([[3,15],[4,0],[4,1]]);
      f.report(36,id,{ channels }); expect(valid(first)).to.equal(true);
      f.report(37,id,{ channels: 0 }); expect(valid(first)).to.equal(false);
      expect(f.session.state().retainedBytes).to.equal(0);
      f.report(36,id,{ channels }); const next = await bind();
      expect(valid(first)).to.equal(false); expect(valid(next)).to.equal(true);
      expect(valid({ ...next, peerMuid: 21 })).to.equal(false);
      expect(f.invalidations.every(row => row.grant === 2)).to.equal(true);
      f.retire(); expect(valid(next)).to.equal(false);
    } finally { await f.session.dispose(); }
  });
  it('isolates a foreign refusal and quarantines late inquiry replies after a timeout', async () => {
    const timers = FakeTimers.install({ toFake: ['setTimeout','clearTimeout'] }), f = setup();
    try {
      const request = f.session.inquire(14);
      f.report(127,null,{ transaction: 32 },2); f.report(127,null,{ transaction: 32, destinationMuid: 9 });
      expect(f.session.state().busy).to.equal(true);
      f.advance(101); timers.tick(101); expect((await request).status).to.equal('timeout');
      expect((await f.session.inquire(14)).status).to.equal('rejected');
      f.report(33,null,{ enabledProfiles: [MPE_PROFILE_ID], disabledProfiles: [] });
      expect(f.session.state().profiles).to.be.empty;
      f.advance(100);
      const next = f.session.inquire(14); f.report(33,null,{ enabledProfiles: [], disabledProfiles: [DRUM_PROFILE_ID] });
      expect((await next).status).to.equal('ok');
      expect(f.session.state().profiles[0]).to.include({ enabled: false, group: 3, scope: 14 });
      expect(f.sent).to.have.length(2);
    } finally { await f.session.dispose(); timers.uninstall(); }
  });
  it('rejects a profile change when the receiver reallocates channels during the stopped boundary', async () => {
    const f = setup();
    try {
      f.report(36, MPE_PROFILE_ID, { channels: 4 });
      let release; const waiting = new Promise(done => { release = done; });
      f.routes.invalidateDeviceState = () => waiting;
      const pending = f.session.setEnabled({ profile: MPE_PROFILE_ID, scope: 14, enabled: false, confirmed: true });
      f.report(36, MPE_PROFILE_ID, { channels: 3 });
      release();
      expect((await pending).status).to.equal('cancelled');
      expect(f.sent).to.be.empty;
      expect(f.session.binding(MPE_PROFILE_ID, 14).channels).to.equal(3);
    } finally { await f.session.dispose(); }
  });
  it('keeps a failed cancellation stale and resolves its waiter even when reporting the fault throws', async () => {
    const f = setup();
    try {
      f.report(36, MPE_PROFILE_ID, { channels: 4 });
      f.routes.client.cancelExecution = async () => ({ kind: 'cancelled-execution', cleanupUnconfirmedControls: 1 });
      f.routes.quarantineDeviceState = () => { throw new Error('Observation owner retired'); };
      const pending = f.session.setEnabled({ profile: MPE_PROFILE_ID, scope: 14, enabled: false, confirmed: true });
      await new Promise(resolve => setImmediate(resolve));
      f.report(37, MPE_PROFILE_ID, { channels: 0 });
      expect((await pending).status).to.be.oneOf(['incomplete','cancelled']);
      expect(f.session.state()).to.include({ stale: true, busy: false });
      expect(f.session.binding(MPE_PROFILE_ID, 14)).to.equal(null);
    } finally {
      const retired = f.session.dispose(); expect(f.session.dispose()).to.equal(retired); await retired;
    }
  });
  it('does not assign an unconfirmed channel count and commits the reported partial allocation', async () => {
    const f = setup();
    try {
      f.report(38,MPE_PROFILE_ID);
      const allocation = f.session.details(MPE_PROFILE_ID,14,0);
      f.report(41,MPE_PROFILE_ID,{ target: 0, profileData: [0,0,8,0] });
      expect((await allocation).status).to.equal('ok');
      const desired = { profile: MPE_PROFILE_ID, scope: 14, enabled: true, channels: 6 };
      expect((await f.session.setEnabled(desired)).status).to.equal('rejected');
      const pending = f.session.setEnabled({ ...desired, confirmed: true });
      await new Promise(resolve => setImmediate(resolve));
      expect(f.session.binding(MPE_PROFILE_ID,14)).to.equal(null);
      f.report(36,MPE_PROFILE_ID,{ channels: 4 });
      expect(await pending).to.include({ status: 'ok', acceptedChannels: 4, partialAllocation: true });
      expect(f.session.binding(MPE_PROFILE_ID,14).channels).to.equal(4);
    } finally { await f.session.dispose(); }
  });
});
