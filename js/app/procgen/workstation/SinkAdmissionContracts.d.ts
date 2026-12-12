export type SinkAck = 'none' | 'scheduled' | 'driver-submitted' | 'applied' | 'receiver-observed';
export interface SinkIdentity {
  readonly worldId?: string | number | null;
  readonly generation?: number | null;
  readonly batchId?: string | number | null;
  readonly intentId?: string | number | null;
  readonly onsetId?: string | number | null;
  readonly voiceId?: string | number | null;
  readonly eventId?: string | number | null;
  readonly sinkId?: string | number | null;
  readonly connectionEpoch?: string | number | null;
  readonly routeRevision?: string | number | null;
  readonly targetTime?: number | null;
  readonly timeDomain?: string | null;
}
type Observed = Exclude<SinkAck, 'none'>;
export type SinkDecision =
  | { readonly status: 'accepted'; readonly outputRequested?: true; readonly ackState?: Observed }
  | { readonly status: 'accepted'; readonly outputRequested: false; readonly ackState?: 'none' }
  | { readonly status: 'deferred' | 'rejected'; readonly reason?: string; readonly outputRequested?: boolean; readonly ackState?: 'none' };
type SinkDisposition =
  | { readonly status: 'accepted'; readonly outputRequested: true; readonly ackState: Observed; readonly reason: null }
  | { readonly status: 'accepted'; readonly outputRequested: false; readonly ackState: 'none'; readonly reason: null }
  | { readonly status: 'deferred' | 'rejected'; readonly reason: string; readonly outputRequested: boolean; readonly ackState: 'none' };
export type SinkReceipt = Readonly<SinkIdentity & SinkDisposition & {
  schema: 'lemmings-sink-admission/v1';
  receiptId: string;
  receiptVersion: number;
  sequence: number;
  appliedFrame?: number;
  acknowledgedTime?: number;
  acknowledgementTimeDomain?: string;
}>;
type ClockEvidence =
  | { acknowledgedTime: number; acknowledgementTimeDomain: string }
  | { acknowledgedTime?: never; acknowledgementTimeDomain?: never };
type SinkProgress =
  | { status?: 'accepted'; ackState: 'applied' | 'receiver-observed'; appliedFrame?: number }
  | { status?: 'accepted'; ackState?: 'none' | 'scheduled' | 'driver-submitted'; appliedFrame?: never }
  | { status: 'rejected'; ackState?: 'none'; reason?: string; appliedFrame?: never };
export type SinkUpdate = Readonly<SinkIdentity & ClockEvidence & SinkProgress & { expectedVersion: number }>;
export interface SinkAdmissionOptions {
  capacity?: number;
  historyLimit?: number;
  onTransition?: (receipt: SinkReceipt) => void;
}
