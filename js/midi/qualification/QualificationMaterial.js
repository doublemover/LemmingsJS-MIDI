import { createSoundMaterialProvider } from '../../app/midi-ui/SoundMaterialProvider.js';
import { prepareNativeRenderMaterial } from '../../app/midi-ui/NativeRenderMaterial.js';
import { prepareOwnedRenderMaterial } from '../../app/midi-ui/OwnedRenderMaterial.js';
import { createAudioResourceLeases } from '../../app/midi-ui/AudioResourceLeases.js';
import { createResourceBudget } from '../../app/resources/ResourceBudget.js';
import { createProcgenRetirementScope } from '../../app/procgen/ProcgenRetirement.js';

// Only the selected immutable compilation and its source snapshot are visible to a run.
// The normal provider still checks WAV headers, source hashes and every ancestor.
export function createQualificationMaterial({ prepared, patch, engineDescriptors, resourceBudget = createResourceBudget() }) {
  if (!prepared?.patches.includes(patch) || patch.state !== 'definition-admitted') throw new Error('Choose a compiled material source.');
  const registry = {
    async loadPack(hash) {
      if (hash !== prepared.contentHash) throw new Error('Qualification material pack changed.');
      return { prepared, release() {} };
    },
    async loadAsset(hash, size, { signal }) {
      const file = prepared.pack.files.find(entry => entry.sha256 === hash && entry.bytes === size);
      if (!file) throw new Error('Material missing from compiled inventory.');
      const response = await fetch('/material/' + hash, { signal, redirect: 'error', credentials: 'omit' });
      if (!response.ok) throw new Error('Material missing from source snapshot.');
      const blob = await response.blob();
      if (blob.size !== size) throw new Error('Material length differs from snapshot.');
      return { blob, release() {} };
    }
  };
  const provider = createSoundMaterialProvider({ getContext: () => null, registry, resourceBudget });
  const resources = createAudioResourceLeases({ resourceBudget, ownerPrefix: 'qualification-material' });
  const retirement = createProcgenRetirementScope();
  let generation = 0;
  return Object.freeze({
    async getAssets(source, definition, { signal, sampleRate }) {
      if (source.contentHash !== prepared.contentHash || source.definitionHash !== patch.definitionHash ||
          source.patchIdentity !== patch.identity || definition.engineId !== patch.definition.engineId) throw new Error('Qualification material source changed.');
      if (!patch.definition.sampleRefs.length) return {};
      const native = definition.engineId === 'native-sample';
      const reference = { packHash: prepared.contentHash, patchId: definition.id, revision: definition.revision, definitionHash: patch.definitionHash };
      const material = await (native ? prepareNativeRenderMaterial : prepareOwnedRenderMaterial)({ provider, resources, definition: patch.definition,
        engineDescriptors, reference, sampleRate, owner: 'qualification-material', generation: ++generation, signal });
      if (!material) throw new Error('No offline adapter for this sample engine.');
      return { ...(native ? { nativeAssets: material.assets, materialDescriptor: material.descriptor } : { pcm: material.payload }),
        async release() {
          const receipt = material.release(); await receipt.completion;
          if (receipt.outcome !== 'complete') throw new Error('Qualification material release unresolved.');
        } };
    },
    dispose: () => retirement.retire([{ name: 'qualification-provider', run: () => provider.dispose() },
      { name: 'qualification-material', run: () => resources.dispose() }])
  });
}
