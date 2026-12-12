import path from 'node:path';
import { createHash } from 'node:crypto';
import { rollup, VERSION } from 'rollup';
import { BUILD_IDENTITY_PATH, validBrowserBuildPath } from '../js/runtime/BrowserBuildManifest.js';

const entry = 'js/app/procgenBoot.js';
const folder = 'procgen-entry';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const canonical = id => id.endsWith('#retry') ? id.slice(0, -6) : id;
const forbidden = /^(?:js\/editor\/|js\/app\/e2e\/|js\/midi\/native\/NativeMidi(?:Routes|BridgeClient|Ingress)\.js$)|\/(?:e2eHarness|bootstrap|GameView|EditorLevelLoader|SoundContentLibrary|NativeMidiConnectionView|CausalNativeMidiSink|SoundSeedLabView|PhysicalAuthoringView|CausalTakeAudioRenderView)\.js$/;

// Every module must be present in the reviewed source inventory. Use virtual
// absolute paths so source maps and chunk hashes do not encode the checkout.
export async function buildProcgenEntry({ root, fsImpl, inventory }) {
  if (VERSION !== '4.59.0') throw new Error('Unexpected ProcGen entry compiler version.');
  const byPath = new Map(inventory.map(file => [file.path, file]));
  const read = async name => {
    const expected = byPath.get(name);
    if (!expected || !validBrowserBuildPath(name)) throw new Error('Unbound ProcGen source ' + name);
    const bytes = await fsImpl.readFile(path.join(root, name));
    if (bytes.length !== expected.bytes || hash(bytes) !== expected.sha256) throw new Error('ProcGen entry input changed during bundling: ' + name);
    return bytes.toString('utf8');
  };
  const diagnostics = ['js/app/resources/GroundAssetRegistry.js', 'js/app/procgen/workstation/ProcgenCheckpoint.js',
    'js/app/procgen/workstation/ProcgenCheckpointProvenance.js'].filter(name => byPath.has(name));
  const bundle = await rollup({
    input: [entry, ...diagnostics], preserveEntrySignatures: 'strict',
    onwarn(warning, next) {
      if (warning.code === 'UNRESOLVED_IMPORT') throw new Error(warning.message);
      if (warning.code !== 'CIRCULAR_DEPENDENCY') next(warning);
    },
    plugins: [{
      name: 'immutable-procgen-entry',
      resolveId(specifier, importer) {
        if (!importer && (specifier === entry || diagnostics.includes(specifier))) return '/' + specifier;
        if (!importer || !specifier.startsWith('.')) throw new Error('Unsupported ProcGen entry dependency ' + specifier);
        const name = path.posix.normalize(path.posix.join(path.posix.dirname(importer.slice(1)), specifier));
        if (!byPath.has(canonical(name))) throw new Error('Missing ProcGen entry dependency ' + name);
        // Keep the generated execution identity at its canonical module URL.
        // It cannot be inlined into a chunk included in its own digest.
        if (name === BUILD_IDENTITY_PATH || name.startsWith('js/vendor/')) return { id: '../' + name, external: true };
        return '/' + name;
      },
      load(id) { return read(canonical(id.slice(1))); },
      resolveImportMeta(property, { moduleId }) {
        if (property !== 'url') throw new Error('Unsupported module metadata in ' + moduleId);
        return 'new URL(' + JSON.stringify('../' + moduleId.slice(1)) + ', import.meta.url).href';
      }
    }]
  });
  try {
    const result = await bundle.generate({ format: 'es', sourcemap: true, sourcemapExcludeSources: true,
      dir: '/' + folder, entryFileNames: '[name]-[hash].js', chunkFileNames: 'part-[hash].js',
      sourcemapPathTransform: name => name.replaceAll('\\', '/') });
    const chunks = new Map(), outputs = new Map();
    for (const file of result.output) {
      const name = folder + '/' + file.fileName;
      if (!validBrowserBuildPath(name) || outputs.has(name) || byPath.has(name)) throw new Error('Conflicting ProcGen entry asset ' + name);
      outputs.set(name, Buffer.from(file.type === 'chunk' ? file.code : file.source));
      if (file.type === 'chunk') chunks.set(file.fileName, file);
    }
    const boot = [...chunks.values()].find(file => file.isEntry && file.facadeModuleId === '/' + entry);
    if (!boot || chunks.size > 256) throw new Error('Invalid ProcGen chunk graph.');
    const critical = new Set(), pending = [boot.fileName];
    while (pending.length) {
      const name = pending.pop();
      if (critical.has(name) || name === '../' + BUILD_IDENTITY_PATH || name.startsWith('../js/vendor/')) continue;
      const chunk = chunks.get(name);
      if (!chunk) throw new Error('Unresolved ProcGen entry chunk ' + name);
      critical.add(name);
      for (const id of chunk.moduleIds) if (forbidden.test(canonical(id.slice(1)))) throw new Error('Optional tool entered ProcGen startup: ' + id);
      pending.push(...chunk.imports);
    }
    const html = await read('procgen.html'), marker = 'src="' + entry + '"';
    if (html.split(marker).length !== 2) throw new Error('Expected one ProcGen boot module.');
    outputs.set('procgen.html', Buffer.from(html.replace(marker, 'src="' + folder + '/' + boot.fileName + '"')));
    const graph = { schema: 'procgen-entry/v1', compiler: 'rollup@' + VERSION,
      recipeHash: hash(await fsImpl.readFile(path.join(root, 'scripts/ProcgenEntryBuild.js'))),
      originalPageHash: byPath.get('procgen.html').sha256, entry: boot.fileName, critical: [...critical].sort(),
      diagnostics: Object.fromEntries(diagnostics.map(id => {
        const facade = [...chunks.values()].find(file => file.isEntry && file.facadeModuleId === '/' + id);
        if (!facade) throw new Error('Missing profiler entry ' + id);
        return [id, facade.fileName];
      })),
      chunks: [...chunks.values()].map(file => ({ file: file.fileName, imports: file.imports, dynamic: file.dynamicImports,
        modules: file.moduleIds.map(id => id.slice(1)).sort() })).sort((a, b) => a.file < b.file ? -1 : 1) };
    outputs.set(folder + '/route.json', Buffer.from(JSON.stringify(graph) + '\n'));
    return outputs;
  } finally { await bundle.close(); }
}
