import { qualifyNeighborhoodSeeds } from './QualifyNeighborhoodSeeds.js';
import { getBundledSoundMaterial } from '../js/midi/content/BundledSoundMaterial.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { collectRuntimeSourceClosure } from './RuntimeSourceClosure.js';
import { collectInstrumentArtifactProfiles } from './InstrumentArtifactClosure.js';
import { computeInstrumentArtifacts } from '../js/runtime/InstrumentArtifactManifest.js';
import { canonicalDataText } from '../js/core/CanonicalData.js';
import { launchAudioEvidenceBrowser, readAudioEvidenceOptions } from './audio-evidence-browser.js';

export async function qualifySoundContent(args, { browser: sharedBrowser } = {}) {
  const root = fileURLToPath(new URL('../', import.meta.url)), options = {};
  for (const arg of args) { const match = /^--(input|patch|traces|neighborhood-seeds|out-dir|sample-rates|control-profile|case-ids|engine-stack-only|browser-build|include-macro-grid|include-engine-stack|maximum-cases|maximum-render-seconds|maximum-output-bytes|browser|channel|executable)=(.+)$/.exec(arg); if (!match || options[match[1]]) throw new Error('Unknown or repeated sound qualification option.'); options[match[1]] = match[2]; }
  const neighborhood = options['neighborhood-seeds'] != null;
  if (neighborhood && (options['neighborhood-seeds'] !== '64' || !options.traces || !options.patch ||
      Object.keys(options).some(key => !['input', 'patch', 'traces', 'out-dir', 'neighborhood-seeds', 'browser', 'channel', 'executable'].includes(key))))
    throw new Error('Neighborhood qualification requires one patch, sparse/dense traces and exactly 64 seeds.');
  if (options['control-profile'] && (!['endpoints','physical'].includes(options['control-profile']) || options['case-ids'] || options['include-engine-stack'] || options['include-macro-grid'] !== 'false' || !options.traces)) throw new Error('Control endpoints require physical traces and the paired grid disabled.');
  if (options['engine-stack-only'] && (options['engine-stack-only']!=='true' || options['case-ids'] || options['include-engine-stack']!=='true'))
    throw new Error('Select engine stack cases explicitly and independently of case IDs.');
  if (options['case-ids'] && (!/^\d{1,4}(?:,\d{1,4}){0,127}$/.test(options['case-ids']) ||
    new Set(options['case-ids'].split(',').map(Number)).size !== options['case-ids'].split(',').length)) throw new Error('Choose up to 128 distinct case ordinals.');
  if (options['include-macro-grid'] != null && !['true', 'false'].includes(options['include-macro-grid'])) throw new Error('Macro grid must be explicit true or false.');
  if (options['include-engine-stack'] != null && !['true', 'false'].includes(options['include-engine-stack'])) throw new Error('Engine stack fixtures must be explicit true or false.');
  if (!options.input || !options.patch || !options['out-dir']) throw new Error('Explicit --input= recipe, --patch= identity and new --out-dir= under temp/ are required. This command performs deferred runtime qualification.');
  const inside = (parent, child) => { const relative = path.relative(parent, child); return relative && !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative); };
  const circuit = neighborhood && options.input === 'circuit:clean';
  const input = circuit ? null : await fs.realpath(path.resolve(root, options.input)); if (!circuit && !inside(path.join(root, 'content', 'sounds'), input)) throw new Error('Recipe must be inside content/sounds.');
  const sourceBytes = circuit ? Buffer.from(JSON.stringify({ circuitVoice: options.patch })) : await fs.readFile(input); if (sourceBytes.length > 8 * 1048576) throw new Error('Recipe exceeds its source bound.'); const source = JSON.parse(sourceBytes);
  const traces = [];
  if (options.traces) { const filename = await fs.realpath(path.resolve(root, options.traces)); if (!inside(root, filename)) throw new Error('Trace fixture must be inside the project.'); const bytes = await fs.readFile(filename); if (bytes.length > 12 * 1048576) throw new Error('Trace fixture exceeds its bound.'); traces.push(...JSON.parse(bytes).fixtures); }
  const output = path.resolve(root, options['out-dir']); if (!inside(path.join(root, 'temp'), output)) throw new Error('Qualification artifacts belong under temp, never runtime bundles.');
  await fs.mkdir(path.dirname(output), { recursive: true }); if (!inside(path.join(await fs.realpath(root), 'temp'), path.join(await fs.realpath(path.dirname(output)), path.basename(output)))) throw new Error('Output ancestor escapes temp.'); await fs.mkdir(output);
  const entries = ['js/midi/qualification/QualificationMaterial.js', 'js/app/resources/BackgroundJobWorker.js', 'js/midi/qualification/SoundQualificationRunner.js', 'js/midi/qualification/SoundQualificationPlan.js', 'js/midi/qualification/SharedSoundQualificationRenderer.js', 'js/midi/qualification/SoundListeningReview.js',
    'js/midi/content/SoundContentCompiler.js', 'js/midi/content/GestureSoundDescriptor.js', 'js/app/midi-ui/NativeInstrumentSchema.js'];
  if (neighborhood) entries.push('js/midi/content/PatchNeighborhood.js');
  const closure = await collectRuntimeSourceClosure({ rootDir: root, entries, maxFiles: 1024, maxBytes: 64 * 1048576 });
  if (closure.dependencies.length) throw new Error('Qualification browser source has unresolved dependencies.');
  const profiles = await collectInstrumentArtifactProfiles({ rootDir: root }), artifacts = await computeInstrumentArtifacts(profiles.files, profiles.profiles), inventory = new Map();
  for (const file of [...closure.files, ...profiles.files]) { const previous = inventory.get(file.path); if (previous && previous.sha256 !== file.sha256) throw new Error('Source changed during qualification snapshot.'); inventory.set(file.path, file); }
  const snapshot = new Map(); for (const file of inventory.values()) { const bytes = await fs.readFile(path.join(root, file.path)); if (bytes.length !== file.bytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw new Error('Source changed before immutable browser snapshot.'); snapshot.set('/' + file.path, bytes); }
  const material = new Map();
  let materialBytes = 0;
  for (const file of source.files || []) {
    if (getBundledSoundMaterial(file) || material.has(file.sha256)) continue;
    if (!/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.bytes) || file.bytes < 1 ||
      (materialBytes += file.bytes) > 256 * 1048576) throw new Error('Invalid or oversized qualification asset inventory.');
    const directory = path.resolve(root, 'content/sounds/assets'), candidate = await fs.realpath(path.resolve(directory, file.path));
    if (!inside(directory, candidate) || (await fs.stat(candidate)).size !== file.bytes) throw new Error('Qualification asset outside declared inventory.');
    const bytes = await fs.readFile(candidate);
    if (bytes.length !== file.bytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw new Error('Qualification material hash differs from recipe.');
    material.set(file.sha256, { bytes, contentType: file.mediaType });
  }
  const manifest = { schema: 'lemmings-qualification-source-snapshot/v1', files: [...inventory.values()].sort((a, b) => a.path.localeCompare(b.path)), recipeHash: createHash('sha256').update(sourceBytes).digest('hex'), artifacts };
  let applicationBuildId = createHash('sha256').update(canonicalDataText(manifest).bytes).digest('hex');
  if (options['browser-build']) {
    const requested = options['browser-build'];
    if (!/^[a-f0-9]{64}$/.test(requested)) throw new Error('Choose a built immutable browser generation.');
    const { verifyBrowserBuildManifest, BUILD_IDENTITY_PATH } = await import('../js/runtime/BrowserBuildManifest.js');
    const directory = path.join(root,'dist','browser',requested);
    const build = JSON.parse(await fs.readFile(path.join(directory,'runtime-build.json'),'utf8'));
    const template = await fs.readFile(path.join(root,BUILD_IDENTITY_PATH),'utf8');
    const { identity, files } = await verifyBrowserBuildManifest(build,{ expectedBuildId: requested, template });
    const indexed = new Map(files.map(file => [file.path,file]));
    for (const file of inventory.values()) {
      const built = indexed.get(file.path);
      if (!built) continue;
      if (file.path === BUILD_IDENTITY_PATH) {
        const bytes = await fs.readFile(path.join(directory,file.path));
        if (createHash('sha256').update(bytes).digest('hex') !== built.sha256) throw new Error('Built identity carrier changed.');
        snapshot.set('/' + file.path,bytes);
      } else if (file.sha256 !== built.sha256) throw new Error('Measured source differs from the requested browser generation: ' + file.path);
    }
    const sourcePath = path.relative(root,input).split(path.sep).join('/');
    if (indexed.get(sourcePath)?.sha256 !== manifest.recipeHash ||
      artifacts.some(item => !identity.instrumentArtifacts?.some(row => row.engineId === item.engineId && row.engineVersion === item.engineVersion && row.artifactHash === item.artifactHash)))
      throw new Error('Recipe or instrument profiles do not match this browser generation.');
    manifest.qualificationClosureHash = applicationBuildId;
    manifest.browserGeneration = requested;
    applicationBuildId = requested;
  }
  await fs.writeFile(path.join(output, 'source-snapshot.json'), JSON.stringify({ ...manifest, applicationBuildId }, null, 2), { flag: 'wx' });
  // AudioWorklet module fetches can bypass Playwright request routing.
  const server=http.createServer((request,response)=>{
    const pathname=new URL(request.url,'http://127.0.0.1').pathname;
    const bytes=snapshot.get(pathname);
    if (request.method!=='GET' || !bytes) { response.writeHead(404).end(); return; }
    const type=pathname.endsWith('.json')?'application/json':pathname.endsWith('.wasm')?'application/wasm':'text/javascript';
    response.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'}).end(bytes);
  });
  if (sharedBrowser && (options.browser || options.channel || options.executable)) throw new Error('A borrowed browser cannot select another executable.');
  const { browser, environment } = sharedBrowser ? { browser: sharedBrowser, environment: {
    browserName: sharedBrowser.browserType().name(), browserVersion: sharedBrowser.version(), channel: null,
    measurementScope: 'digital-offline', launchOwner: 'existing-playwright-project', chromiumSandbox: null,
    realtime: 'not-run', listened: 'not-run', physicalLoopback: 'not-run'
  } } : await launchAudioEvidenceBrowser(readAudioEvidenceOptions(args));
  let context;
  try {
    await new Promise((resolve,reject)=>{ server.once('error',reject); server.listen(0,'127.0.0.1',resolve); });
    const origin='http://127.0.0.1:'+server.address().port;
    context = await browser.newContext({ viewport: MIN_DESKTOP_VIEWPORT, permissions: [] }); const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url()); if (url.origin !== origin) return route.abort();
      if (request.method() === 'POST' && url.pathname === '/artifact') {
        const name = url.searchParams.get('name'), expected = url.searchParams.get('sha256'), bytes = request.postDataBuffer();
        if (!/^(?:case-\d+\.wav|case-\d+\.json|plan\.json|gesture-descriptors\.json)$/.test(name || '') || !/^[a-f0-9]{64}$/.test(expected || '') || !bytes || bytes.length > 64 * 1048576 || createHash('sha256').update(bytes).digest('hex') !== expected) return route.fulfill({ status: 400, body: 'Invalid qualification artifact.' });
        try { await fs.writeFile(path.join(output, name), bytes, { flag: 'wx' }); return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ path: name, sha256: expected, bytes: bytes.length }) }); }
        catch (error) { return route.fulfill({ status: 409, body: error.message }); }
      }
      if (request.method() !== 'GET') return route.abort();
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Private source-bound sound qualification</title>' });
      if (url.pathname.startsWith('/material/')) {
        const asset = material.get(url.pathname.slice(10));
        return asset ? route.fulfill({ contentType: asset.contentType, body: asset.bytes }) : route.abort();
      }
      return snapshot.has(url.pathname) ? route.continue() : route.abort();
    });
    await page.goto(origin+'/');
    if (neighborhood) {
      if (circuit) {
        const { buildCircuitWorkshop } = await import('../js/app/resources/CircuitWorkshopBuilder.js');
        const { describeNativeInstrumentEngines } = await import('../js/app/midi-ui/NativeInstrumentSchema.js');
        const built = await buildCircuitWorkshop({ voiceId: options.patch }, { applicationBuildId, descriptors: await describeNativeInstrumentEngines(artifacts),
          estimatedPeakBytes: 128 * 1048576, yieldControl: async () => {} });
        for (const asset of built.assets) material.set(asset.sha256, { bytes: Buffer.from(asset.bytes), contentType: asset.path.endsWith('.wav') ? 'audio/wav' : 'application/json' });
        source.pack = built.pack;
        options.patch = built.pack.id;
      }
      const report = await page.evaluate(qualifyNeighborhoodSeeds, { source, traces, artifacts, applicationBuildId, patchId: options.patch });
      const reportHash = createHash('sha256').update(canonicalDataText(report, { maxBytes: 4 * 1048576, maxNodes: 262144 }).bytes).digest('hex');
      const harness = await fs.readFile(new URL('./QualifyNeighborhoodSeeds.js', import.meta.url));
      await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ report, reportHash, environment, browserErrors: errors,
        campaignSha256: createHash('sha256').update(harness).digest('hex') }, null, 2) + '\n', { flag: 'wx' });
      return { reportHash, counts: report.counts, directory: path.relative(root, output),
        passed: !errors.length && report.counts.compiled > 0 && !report.counts.failures && report.counts.rendered > 0 };
    }
    const reportText = await page.evaluate(async ({ source, traces, artifacts, applicationBuildId, options }) => {
      const { describeNativeInstrumentEngines } = await import('/js/app/midi-ui/NativeInstrumentSchema.js');
      const { compileSoundContent } = await import('/js/midi/content/SoundContentCompiler.js');
      const { createSoundQualificationPlan } = await import('/js/midi/qualification/SoundQualificationPlan.js');
      const { createSharedSoundQualificationRenderer } = await import('/js/midi/qualification/SharedSoundQualificationRenderer.js');
      const { runSoundQualification } = await import('/js/midi/qualification/SoundQualificationRunner.js');
      const { canonicalDataText, hashData } = await import('/js/core/CanonicalData.js');
      const descriptors = await describeNativeInstrumentEngines(artifacts), compiled = await compileSoundContent(source, { targets: descriptors.map(descriptor => ({ descriptor })) });
      const patch = compiled.prepared.patches.find(value => value.definition.id === options.patch); if (!patch) throw new Error('Selected patch is not a compiled concrete recipe.');
      const descriptor = descriptors.find(value => value.engineId === patch.definition.engineId), fullPlan = await createSoundQualificationPlan({ definition: patch.archivedDefinition, descriptor, applicationBuildId, traces,
        ...(options['include-engine-stack'] ? { includeEngineStack: options['include-engine-stack'] === 'true' } : {}),
        ...(options['include-macro-grid'] ? { includeMacroGrid: options['include-macro-grid'] === 'true' } : {}),
        ...(options['sample-rates'] ? { sampleRates: options['sample-rates'].split(',').map(Number) } : {}), source: { packId: compiled.prepared.pack.id, packVersion: compiled.prepared.pack.version,
          contentHash: compiled.prepared.contentHash, patchIdentity: patch.definition.id + '@' + patch.definition.revision, definitionHash: patch.definitionHash, attribution: compiled.prepared.pack.attribution } });
      let plan = fullPlan;
      if (options['case-ids'] || options['engine-stack-only'] || options['control-profile']) {
        const { planHash: parentPlanHash, ...data } = fullPlan;
        if (options['control-profile'] && !fullPlan.fixtures.some(f => f.physicalTakeEvidence && f.density === 'medium')) throw new Error('Missing medium physical fixture.');
        const ids = new Set(options['control-profile']==='physical' ? fullPlan.cases.flatMap((row,index) =>
          ['macro-endpoint','baseline'].includes(row.role) && fullPlan.fixtures.some(f=>f.id===row.fixtureId && f.physicalTakeEvidence && f.density==='medium') ? [index] : []) :
          options['control-profile'] ? fullPlan.cases.flatMap((row, index) =>
            ['macro-endpoint', 'repeat', 'panic'].includes(row.role) || row.role === 'baseline' && fullPlan.fixtures.some(f => f.id === row.fixtureId && (f.note != null || f.density === 'medium')) ? [index] : []) :
            options['engine-stack-only'] ? fullPlan.cases.flatMap((row,index)=>row.fixtureId.startsWith('engine-stack-')?[index]:[]) :
              options['case-ids'].split(',').map(Number));
        const cases = fullPlan.cases.filter((row, index) => ids.has(index));
        if (!cases.length || cases.length !== ids.size || cases.some(row => row.role === 'repeat' &&
          !cases.some(other => other.role === 'baseline' && other.fixtureHash === row.fixtureHash && other.sampleRate === row.sampleRate)))
          throw new Error('Unknown selected case or missing repeat baseline.');
        const subset = { ...data, cases, coverage: { ...data.coverage, selection: 'diagnostic-subset', parentPlanHash,
          parentCaseCount: fullPlan.cases.length, excludedCaseIds: fullPlan.cases.filter((_, i) => !ids.has(i)).map(row => row.id), fullProfileQualified: false } };
        plan = { ...subset, planHash: await hashData(subset, { maxBytes: 16 * 1048576, maxNodes: 1000000 }) };
      }
      const digest = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
      const write = async ({ name, bytes, sha256 }) => { const response = await fetch('/artifact?name=' + encodeURIComponent(name) + '&sha256=' + sha256, { method: 'POST', body: bytes }); if (!response.ok) throw new Error('Artifact publication rejected: ' + await response.text()); return response.json(); };
      const planBytes = canonicalDataText(plan, { maxBytes: 16 * 1048576, maxNodes: 1048576 }).bytes; await write({ name: 'plan.json', bytes: planBytes, sha256: await digest(planBytes) });
      const { createQualificationMaterial } = await import('/js/midi/qualification/QualificationMaterial.js');
      const material = createQualificationMaterial({ prepared: compiled.prepared, patch, engineDescriptors: descriptors });
      const renderer = createSharedSoundQualificationRenderer({ getAssets: material.getAssets });
      try { const report = await runSoundQualification(plan, { renderer, writeArtifact: write, writeCase: async ({ id, row }) => { const bytes = canonicalDataText(row, { maxBytes: 262144, maxNodes: 32768 }).bytes; await write({ name: id.replace(':', '-') + '.json', bytes, sha256: await digest(bytes) }); },
        ...(options['maximum-cases'] ? { maximumCases: Number(options['maximum-cases']) } : {}), ...(options['maximum-render-seconds'] ? { maximumRenderSeconds: Number(options['maximum-render-seconds']) } : {}),
        ...(options['maximum-output-bytes'] ? { maximumOutputBytes: Number(options['maximum-output-bytes']) } : {}) });
      const { createGestureSoundDescriptors } = await import('/js/midi/content/GestureSoundDescriptor.js'), descriptors = await createGestureSoundDescriptors(plan, report),
        bytes = canonicalDataText(descriptors, { maxBytes: 16 * 1048576, maxNodes: 1000000 }).bytes;
      await write({ name: 'gesture-descriptors.json', bytes, sha256: await digest(bytes) }); return canonicalDataText(report,{maxBytes:16*1048576,maxNodes:1000000}).text; }
      finally { if (!renderer.diagnostics().blocked && !renderer.diagnostics().active) { const receipt = renderer.dispose(); await receipt.completion; const release = material.dispose(); await release.completion;
        if (receipt.outcome !== 'complete' || release.outcome !== 'complete') throw new Error('Qualification renderer retirement unresolved.'); } }
    }, { source, traces, artifacts, applicationBuildId, options });
    const report=JSON.parse(reportText);
    await fs.writeFile(path.join(output, 'report.json'), canonicalDataText({ report, environment, browserErrors: errors }, {maxBytes:20*1048576,maxNodes:1100000}).text, { flag: 'wx' });
    const incomplete = options['case-ids'] || options['engine-stack-only'] || options['control-profile'] ? report.coverage.completedCases !== report.coverage.expectedCases : !report.coverage.complete;
    return { reportHash: report.reportHash, state: report.state, coverage: report.coverage, acceptance: report.acceptance,
      directory: path.relative(root, output), passed: !errors.length && !incomplete && !report.acceptance.technicalFailures };
  } finally {
    try { try { await context?.close(); } finally { if (!sharedBrowser) await browser.close(); } }
    finally { server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
  }
}
