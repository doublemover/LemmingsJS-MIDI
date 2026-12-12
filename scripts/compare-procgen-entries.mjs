import { chromium } from '@playwright/test';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';
import { pauseWorkstationWhenReady } from '../e2e/helpers/workstationReady.js';

// Optional development-only tooling. Install in the ignored tool cache with
// npm install --prefix node_modules/.cache/entry-comparison --no-save --ignore-scripts --package-lock=false esbuild@0.28.2 rollup@4.59.0
const options = {};
for (const arg of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(arg);
  if (!match || options[match[1]]) throw new Error('Use --name and --out.');
  options[match[1]] = match[2];
}
const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(path.resolve(root, 'node_modules/.cache/entry-comparison/tools.cjs'));
const esbuild = require('esbuild'), rollup = require('rollup');
if (esbuild.version !== '0.28.2' || rollup.VERSION !== '4.59.0') throw new Error('Use the pinned comparison tools.');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const source = 'js/app/procgenBoot.js', entry = path.resolve(root, source);
const output = path.join(root, 'temp', 'comparison-memory');
const report = { schema: 'procgen-entry-comparison/v1', agent: options.name, revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  harnessHash: digest(await readFile(fileURLToPath(import.meta.url))), viewport: MIN_DESKTOP_VIEWPORT, rows: [],
  scope: 'Development source, cold browser contexts, localhost HTTP. Bundles served only from Playwright memory. No generation publication, service-worker installation, live-device or cross-engine performance claim.' };
function rewrite(code, file) {
  const relative = path.relative(root, file).split(path.sep).join('/');
  if (relative.startsWith('../')) throw new Error('Outside the application source.');
  // Rebase file-relative workers, PCM and JSON resources to their exact
  // original module paths. Each output chunk is served one level below root.
  return code.replaceAll('import.meta.url', 'new URL(' + JSON.stringify('../' + relative) + ',import.meta.url).href');
}
const assets = new Map();
async function compile(name) {
  assets.clear();
  if (name === 'esm') return source;
  if (name === 'esbuild') {
    const result = await esbuild.build({ entryPoints: [entry], bundle: true, splitting: true, format: 'esm',
      platform: 'browser', target: 'es2022', write: false, outdir: output, sourcemap: 'external',
      entryNames: '[name]-[hash]', chunkNames: '[name]-[hash]', plugins: [{ name: 'module-roots', setup(build) {
        build.onLoad({ filter: /\.js$/ }, async ({ path: file }) => ({ contents: rewrite(await readFile(file, 'utf8'), file), loader: 'js' }));
      } }] });
    for (const file of result.outputFiles) assets.set(path.basename(file.path), file.contents);
  } else {
    const bundle = await rollup.rollup({ input: entry, onwarn(warning, next) { if (warning.code !== 'CIRCULAR_DEPENDENCY') next(warning); },
      plugins: [{ name: 'module-roots',
        resolveId(id, importer) {
          if (!id.startsWith('.') || !importer) return null;
          return path.resolve(path.dirname(importer), id.split('#')[0]);
        },
        transform(code, file) { return { code: rewrite(code, file), map: null }; }
      }] });
    try {
      const result = await bundle.generate({ format: 'es', sourcemap: true, entryFileNames: '[name]-[hash].js', chunkFileNames: '[name]-[hash].js' });
      for (const file of result.output) assets.set(file.fileName, Buffer.from(file.type === 'chunk' ? file.code : file.source));
    } finally { await bundle.close(); }
  }
  const filename = [...assets.keys()].find(name => /^procgenBoot-.*\.js$/.test(name));
  if (!filename) throw new Error('No emitted application entry.');
  return 'entry-comparison/' + filename;
}
const browser = await chromium.launch(); report.browser = browser.version();
try {
  await withBoundaryServer(async base => {
    for (const name of ['esm', 'esbuild', 'rollup']) {
      const row = { name, version: name === 'esm' ? null : name === 'esbuild' ? esbuild.version : rollup.VERSION, errors: [] };
      report.rows.push(row);
      const context = await browser.newContext({ viewport: MIN_DESKTOP_VIEWPORT, permissions: [] });
      try {
        const start = performance.now(), resource = await compile(name);
        row.buildMs = performance.now() - start;
        const chunks = [...assets.entries()].filter(([key]) => key.endsWith('.js'));
        row.emitted = { chunks: chunks.length, bytes: chunks.reduce((n, [, bytes]) => n + bytes.length, 0),
          maps: assets.size - chunks.length, entryHash: digest(assets.get(path.basename(resource)) || await readFile(entry)) };
        const page = await context.newPage();
        page.on('pageerror', error => { if (row.errors.length < 8) row.errors.push(error.message.slice(0, 240)); });
        await page.route('**/*', route => {
          const url = new URL(route.request().url());
          if (url.origin !== base) return route.abort();
          if (url.pathname === '/procgen.html') return readFile(path.resolve(root, 'procgen.html'), 'utf8')
            .then(html => route.fulfill({ contentType: 'text/html', body: html.replace('src="' + source + '"', 'src="' + resource + '"') }));
          if (url.pathname.startsWith('/entry-comparison/')) {
            const body = assets.get(url.pathname.slice('/entry-comparison/'.length));
            return body ? route.fulfill({ contentType: 'text/javascript', body: Buffer.from(body) }) : route.abort();
          }
          return route.continue();
        });
        const session = await context.newCDPSession(page); await session.send('Performance.enable');
        await page.addInitScript(() => performance.setResourceTimingBufferSize(8192));
        await page.goto(base + '/procgen.html?e2e=1&startup=recipe&seed=42&lanes=8', { timeout: 45000 });
        await pauseWorkstationWhenReady(page, { timeout: 30000 });
        row.metrics = Object.fromEntries((await session.send('Performance.getMetrics')).metrics.filter(m =>
          ['ScriptDuration', 'TaskDuration', 'V8CompileDuration'].includes(m.name)).map(m => [m.name + 'Ms', m.value * 1000]));
        row.cold = await page.evaluate(() => {
          const entries = performance.getEntriesByType('resource').filter(item => item.initiatorType === 'script');
          return { wallMs: performance.now(), scripts: entries.length, decodedScriptBytes: entries.reduce((n, item) => n + item.decodedBodySize, 0),
            playing: window.__PROCGEN_STUDIO__.transport.getState().playing, output: window.__PROCGEN_STUDIO__.getPlaybackState().enabled };
        });
        row.replay = await page.evaluate(async () => {
          const studio = window.__PROCGEN_STUDIO__, hashes = [];
          for (let i = 0; i < 2; i++) {
            if (!await studio.handlers.replay()) throw new Error('Replay declined.');
            const runtime = window.__PROCGEN_LANES__, world = runtime.world, physical = [];
            world.soundEvents.onBatch.on(batch => physical.push(batch.facts.map(f => [f.kind, f.actorId, f.laneId, f.positionAfter])));
            studio.play(); runtime.pause(); runtime.step(32); studio.transport.pause(); runtime.pause();
            const data = JSON.stringify([world.tickIndex, world.generation, world.seed, world.actors.map(a => [a.id, a.x, a.y]), physical]);
            const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
            hashes.push(Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join(''));
          }
          return hashes;
        });
        row.matches = row.replay.every(value => value === report.rows[0]?.replay?.[0]);
        await page.locator('#procgenListen').click();
        await page.waitForFunction(() => window.__PROCGEN_STUDIO__.getPlaybackState().enabled, null, { timeout: 12000 });
        await page.evaluate(async () => { await window.__PROCGEN_STUDIO__.handlers.replay(); });
        const startAudio = await page.evaluate(() => {
          const studio = window.__PROCGEN_STUDIO__, accepted = studio.getPhysicalOutputDiagnostics().accepted;
          studio.play(); return { accepted, time: performance.now() };
        });
        const admission = await page.waitForFunction(({ accepted, time }) => {
          const studio = window.__PROCGEN_STUDIO__, output = studio.getPhysicalOutputDiagnostics();
          if (!output.audioEnabled || output.accepted <= accepted) return false;
          studio.transport.pause(); window.__PROCGEN_LANES__.pause();
          return { accepted: output.accepted - accepted, elapsedMs: performance.now() - time };
        }, startAudio, { timeout: 12000 });
        row.audio = await admission.jsonValue(); await admission.dispose();
        const panel = page.locator('#midiNativeConnection');
        await panel.evaluate(element => { element.open = true; });
        await panel.locator('button').first().waitFor({ state: 'attached', timeout: 8000 });
        row.optional = true;
      } catch (error) { row.errors.push(error.message.slice(0, 512)); }
      finally { await context.close(); }
      console.log(name, row.cold, row.matches, row.errors);
    }
  });
} finally { await browser.close(); }
await writeFile(options.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
if (report.rows.some(row => !row.matches || row.errors.length || !row.optional || row.cold?.playing || row.cold?.output)) process.exitCode = 1;
