import type { CHECKPOINT_COMPONENT_CODECS, CHECKPOINT_VIEW_TYPES } from './ProcgenCheckpointSchema.js';

type NumberEncoding = number | Readonly<{ special: '-0' | 'NaN' | 'Infinity' | '-Infinity' }>;
export type CheckpointValue = null | boolean | string | NumberEncoding | Readonly<{ special: 'undefined' }>
  | Readonly<{ ref: number; external?: never }> | Readonly<{ external: string; ref?: never }>;
type Props = Readonly<Record<string, CheckpointValue>>;
type Pairs = readonly (readonly [CheckpointValue, CheckpointValue])[];
export type CheckpointNode =
  | { readonly type: keyof typeof CHECKPOINT_VIEW_TYPES; readonly values: readonly NumberEncoding[] }
  | { readonly type: 'Set'; readonly values: readonly CheckpointValue[] }
  | { readonly type: 'Map'; readonly entries: Pairs }
  | { readonly type: 'Array'; readonly values: readonly CheckpointValue[]; readonly props: Props }
  | { readonly type: 'Object' | 'Lemming'; readonly props: Props }
  | { readonly type: 'MapObject'; readonly image: CheckpointValue; readonly props: Props }
  | { readonly type: 'Animation'; readonly lastFrameIndex: number; readonly props: Props }
  | { readonly type: 'Trigger'; readonly disabledUntilTick: number; readonly props: Props };
export interface CapturedCheckpointGraph {
  readonly nodes: readonly CheckpointNode[];
  readonly owners: readonly { readonly name: string; readonly props: Props; readonly entries?: Pairs }[];
  readonly estimatedBytes: number;
}
export type CheckpointCodecs = Omit<typeof CHECKPOINT_COMPONENT_CODECS, 'terrainAssignments'> & { readonly terrainAssignments: 1 | 2 };
export interface CheckpointIdentity {
  readonly version: 1;
  readonly causalSequence: number;
  readonly legacySequence: number;
  readonly coverage: 'complete' | 'legacy-unavailable';
}
export interface CapturedCheckpoint {
  readonly schema: 'lemmings-procgen-checkpoint';
  readonly version: 2;
  readonly generator: 'procgen-workstation-2';
  readonly componentCodecs: CheckpointCodecs;
  readonly numericEncoding: 'typed-f64-sentinels-v2';
  readonly physicsAlgorithms: Readonly<{ actorBirthAbilities?: 1; stallCascade: 1 | 2; causalRandom: 'fnv1a32-avalanche-v1'; populationRandom: 1; terrainChallenge: 3 }>;
  readonly laneCount: number;
  readonly laneHeight: number;
  readonly seed: number;
  readonly graph: CapturedCheckpointGraph;
  readonly clock: Readonly<{ speedFactor: number; eventTimeMs: number; simulationTimeMs: number }>;
  readonly physicalIdentity: CheckpointIdentity;
  readonly assets: readonly Readonly<{ family: string | null; id: string | null; revision: string | null }>[];
  readonly terrainAssignments: unknown;
  readonly terrainSettings: readonly (Readonly<{ workstation: boolean; hazardSpacing: number; laneHeight: number; sharedSpanBudget: number }> | null)[];
  readonly actorBirthAbilities?: unknown;
  readonly growth: unknown;
  readonly scenery: unknown;
}
export interface CheckpointReadOptions {
  readonly isCurrent: () => boolean;
  readonly signal?: AbortSignal;
  readonly now?: () => number;
  readonly yieldTask?: () => void | Promise<unknown>;
  readonly sliceMs?: number;
  readonly maxGraphBytes?: number;
  readonly admitGraph?: ((estimatedBytes: number) => number) | null;
  readonly onSlice?: (observation: Readonly<{ durationMs: number; units: number }>) => void;
}
