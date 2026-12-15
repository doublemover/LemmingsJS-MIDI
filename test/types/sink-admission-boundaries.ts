import { createSinkAdmissionRegistry } from '../../js/app/procgen/workstation/SinkAdmissionRegistry.js';
const registry = createSinkAdmissionRegistry();
const requested = registry.open({ sinkId: 'audio', connectionEpoch: 1, generation: 1 }, { status: 'accepted' });
// @ts-expect-error A semantic observation cannot claim submitted audio.
registry.open({}, { status: 'accepted', outputRequested: false, ackState: 'driver-submitted' });
// @ts-expect-error A deferred operation has no applied receipt.
registry.open({}, { status: 'deferred', ackState: 'applied' });
if (requested) {
  // @ts-expect-error Driver submission cannot certify a render frame.
  registry.advance(requested, { expectedVersion: 1, ackState: 'driver-submitted', appliedFrame: 128 });
  // @ts-expect-error Acknowledgement times require an explicit clock domain.
  registry.advance(requested, { expectedVersion: 1, acknowledgedTime: 400 });
  // @ts-expect-error Consumers cannot advance the stored version in place.
  requested.receiptVersion++;
  if (requested.status === 'accepted' && !requested.outputRequested) {
    const state: 'none' = requested.ackState;
    void state;
  }
}
