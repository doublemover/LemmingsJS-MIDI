const MiB = 1048576;
const profiles = Object.freeze({
  'balanced-v1': Object.freeze({ id: 'balanced-v1', packetBytes: 8 * MiB, aggregateBytes: 352 * MiB, workerLimitBytes: 320 * MiB, inputReservationBytes: 96 * MiB, maxInputBytes: 32 * MiB, maxInputNodes: 1000000, inputPeakBytes: 96 * MiB, checkpointBytes: 32 * MiB, checkpointPeakBytes: 96 * MiB, checkpointGraphBytes: 16 * MiB, checkpointSemanticBytes: 8 * MiB }),
  'single-lane-v1': Object.freeze({ id: 'single-lane-v1', checkpointSemanticPeakBytes: 16 * MiB, packetBytes: 2 * MiB, aggregateBytes: 232 * MiB, workerLimitBytes: 168 * MiB, inputReservationBytes: 24 * MiB, maxInputBytes: 6 * MiB, maxInputNodes: 65536, inputPeakBytes: 24 * MiB, checkpointBytes: 16 * MiB, checkpointPeakBytes: 64 * MiB, checkpointGraphBytes: 8 * MiB, checkpointSemanticBytes: 4 * MiB }),
  'dense-v1': Object.freeze({ id: 'dense-v1', packetBytes: 8 * MiB, aggregateBytes: 456 * MiB, workerLimitBytes: 408 * MiB,
    inputReservationBytes: 96 * MiB, maxInputBytes: 32 * MiB, maxInputNodes: 1000000, inputPeakBytes: 96 * MiB,
    checkpointBytes: 24 * MiB, checkpointPeakBytes: 48 * MiB, checkpointGraphBytes: 16 * MiB, checkpointSemanticBytes: 4 * MiB, checkpointSemanticPeakBytes: 16 * MiB }),
  'ensemble-v1': Object.freeze({ id: 'ensemble-v1', packetBytes: 2 * MiB, aggregateBytes: 240 * MiB, workerLimitBytes: 192 * MiB,
    inputReservationBytes: 24 * MiB, maxInputBytes: 12 * MiB, maxInputNodes: 262144, inputPeakBytes: 24 * MiB,
    checkpointBytes: 12 * MiB, checkpointPeakBytes: 48 * MiB, checkpointGraphBytes: 8 * MiB, checkpointSemanticBytes: 4 * MiB, checkpointSemanticPeakBytes: 16 * MiB }),
  'compact-v1': Object.freeze({ id: 'compact-v1', packetBytes: 8 * MiB, aggregateBytes: 256 * MiB, workerLimitBytes: 192 * MiB, inputReservationBytes: 64 * MiB, maxInputBytes: 16 * MiB, maxInputNodes: 262144, inputPeakBytes: 64 * MiB, checkpointBytes: 16 * MiB, checkpointPeakBytes: 64 * MiB, checkpointGraphBytes: 8 * MiB, checkpointSemanticBytes: 4 * MiB })
});
export function procgenSimulationProfile(id = 'balanced-v1') {
  if (!Object.hasOwn(profiles, id)) throw new Error('Select a declared bounded simulation memory profile.'); return profiles[id];
}
