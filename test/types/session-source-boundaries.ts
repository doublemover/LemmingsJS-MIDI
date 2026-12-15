import { createProcgenSessionStorage, validateProcgenSession } from '../../js/app/procgen/workstation/ProcgenSessionStorage.js';
import type { OwnedSessionSource, StoredSessionEnvelope, RecoveryMetadata } from '../../js/app/procgen/workstation/ProcgenBoundaryContracts.js';
import type { CapturedCheckpoint } from '../../js/app/procgen/workstation/ProcgenCheckpointContracts.js';

declare const input: unknown;
const header = validateProcgenSession(input);
const version: 1 = header.version;
const lanes: number = header.world.laneCount;
void version; void lanes;
// @ts-expect-error A future session is not admitted by the version-one decoder.
const future: StoredSessionEnvelope = { ...header, version: 2 };
// @ts-expect-error A checked header does not imply a decoded checkpoint.
const checkpoint: CapturedCheckpoint = header.world;
// @ts-expect-error No storage lease is acquired by parsing metadata.
const unowned: OwnedSessionSource = header;
// @ts-expect-error Pending records belong to the decoder, not the view.
header.patterns.pending.push({});
// @ts-expect-error Unknown stored data cannot act as a runtime world.
header.world.step();
void future; void checkpoint; void unowned;

const storage = createProcgenSessionStorage();
async function checkSources() {
  const doc = await storage.loadDocumentOwned('doc:one', { expectedRevision: 1 });
  const stored: 'stored-document-snapshot' = doc.verification;
  // @ts-expect-error The document metadata is not a verified recovery generation.
  const wrong: OwnedSessionSource<RecoveryMetadata> = doc;
  // @ts-expect-error Named documents do not expose a recovery generation.
  doc.generation;
  // @ts-expect-error An owned read cannot replace its borrowed session.
  doc.session = header;
  void stored; void wrong; doc.release();
  const legacy = await storage.loadLegacyRecoveryOwned();
  // @ts-expect-error The legacy source has no verified checksum.
  legacy.checksum;
  legacy.release();
  const recovered = await storage.loadRecoveryOwned();
  if (recovered) {
    const hash: string = recovered.checksum;
    const verified: 'checksum-verified-recovery' = recovered.verification;
    // @ts-expect-error A recovery generation is not a named document.
    recovered.id;
    void hash; void verified; recovered.release();
  }
}
void checkSources;
