import { captureProcgenCheckpoint, captureProcgenCheckpointCooperative } from '../../js/app/procgen/workstation/ProcgenCheckpoint.js';
import type { CapturedCheckpoint, CheckpointNode, CheckpointValue } from '../../js/app/procgen/workstation/ProcgenCheckpointContracts.js';
declare const world: Parameters<typeof captureProcgenCheckpoint>[0];
const saved: CapturedCheckpoint = captureProcgenCheckpoint(world);
const asyncSnapshot: Promise<CapturedCheckpoint> = captureProcgenCheckpointCooperative(world, { isCurrent: () => true });
void asyncSnapshot;
const scalar: CheckpointValue = { special: '-0' };
const array: CheckpointNode = { type: 'Float64Array', values: [1, scalar] };
void array;
// @ts-expect-error Runtime identities cannot be reset on a captured graph.
captureProcgenCheckpoint(world).physicalIdentity.causalSequence = 0;
// @ts-expect-error No external bindings in numeric storage.
const incorrect: CheckpointNode = { type: 'Uint8Array', values: [{ external: 'world' }] };
// @ts-expect-error Node addresses cannot also be runtime resources.
const ambiguous: CheckpointValue = { ref: 1, external: 'world' };
// @ts-expect-error Map keys require a paired value.
const missing: CheckpointNode = { type: 'Map', entries: [[null]] };
// @ts-expect-error An unrecognized world graph codec must be migrated explicitly.
const future: CapturedCheckpoint = { ...saved, componentCodecs: { ...saved.componentCodecs, worldGraph: 3 } };
// @ts-expect-error Cooperative capture requires a current, exclusive read owner.
captureProcgenCheckpointCooperative(world, { maxGraphBytes: 1024 });
// @ts-expect-error Captured data cannot own an executable checkpoint read.
captureProcgenCheckpoint(saved);
