import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';
import { buildBrowserRuntime } from './BrowserRuntimeBuild.js';
import { withBoundaryServer } from './run-browser-boundaries.js';

const args = {};
for (const arg of process.argv.slice(2)) {
  const pair = /^--(name|out)=(.+)$/.exec(arg);
  if (!pair || args[pair[1]]) throw new Error('Use --name and --out once each.');
  args[pair[1]] = pair[2];
}
if (!args.out || !/^[a-z][a-z0-9-]{0,31}$/.test(args.name)) throw new Error('Choose an agent name and a new output path.');
const rootDir = fileURLToPath(new URL('../', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const build = await buildBrowserRuntime({ rootDir });
const output = 'dist/compiler-qualification-' + randomUUID();
const command = () => JSON.parse(execFileSync(process.execPath, ['scripts/build-sound-content.js',
  '--name=' + args.name, '--output=' + output], { cwd: rootDir, encoding: 'utf8', maxBuffer: 8 * 1048576 }));
const first = command(), second = command();
assert.equal(first.catalogHash, second.catalogHash);
const catalogBytes = await readFile(first.output + '/catalog.json');
assert.equal(sha(catalogBytes), first.catalogHash);
const catalog = JSON.parse(catalogBytes);
assert.equal(catalog.packs.length, first.packs);
const report = { schema: 'sound-compiler-cross-runtime/v1', agent: args.name, buildId: build.buildId, script: sha(await readFile(fileURLToPath(import.meta.url))),
  scope: 'Two CLI publications, reversed recipe and file traversal in dedicated browser workers, and admission of each published pack. DSP and listening are independent.',
  catalogHash: first.catalogHash, patchCount: first.patches, packs: [] };
await withBoundaryServer(async origin => {
  const browser = await chromium.launch({ headless: true });
  report.chromium = browser.version();
  try {
    const page = await browser.newPage({ viewport: MIN_DESKTOP_VIEWPORT, permissions: [] });
    await page.goto(origin + '/dist/browser/' + build.buildId + '/procgen.html?e2e=1&startup=recipe&seed=42&lanes=1');
    await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__, null, { timeout: 90000 });
    await page.evaluate(() => { window.__PROCGEN_STUDIO__.transport.pause(); window.__PROCGEN_LANES__.pause(); });
    for (const entry of [...catalog.packs].reverse()) {
      const source = JSON.parse(await readFile(rootDir + 'content/sounds/' + entry.source, 'utf8'));
      const pack = JSON.parse(await readFile(first.output + '/' + entry.manifest, 'utf8'));
      source.recipes.reverse(); source.files.reverse();
      const observation = await page.evaluate(async ({ source, pack, entry }) => {
        const base = new URL('./', location.href);
        const [{ backgroundJobService }, { getNativeInstrumentCatalog }, { prepareSoundContentPack }] = await Promise.all([
          import(new URL('js/app/resources/BackgroundJobService.js', base)),
          import(new URL('js/app/midi-ui/NativeInstrumentSchema.js', base)),
          import(new URL('js/midi/content/SoundContentPack.js', base))]);
        const { descriptors } = await getNativeInstrumentCatalog();
        const result = await backgroundJobService.compute({ kind: 'compile-sound-content', ownerId: 'qualification', ownerEpoch: 1,
          sourceRevision: entry.sourceHash, maxBytes: 4 * 1048576, estimatedPeakBytes: 64 * 1048576, deadlineMs: 30000, prepareInput: () => source });
        let summary;
        try {
          const published = await prepareSoundContentPack(pack, { engineDescriptors: descriptors });
          const worker = await prepareSoundContentPack(result.value.pack, { engineDescriptors: descriptors });
          if (worker.contentHash !== published.contentHash || worker.patches.some(patch => patch.state !== 'definition-admitted'))
            throw new Error('Unbound worker patch or differing immutable publication in ' + entry.source);
          summary = { source: entry.source, workerBuildId: result.receipt.executionIdentity.buildId, method: result.receipt.method,
            contentHash: worker.contentHash, sourceHash: result.value.sourceHash, patches: worker.patches.length,
            assets: worker.pack.files.length, compilerRevision: worker.pack.compilation.compilerRevision };
        } finally { result.release(); }
        return { ...summary, retirement: result.retirementState().phase };
      }, { source, pack, entry });
      assert.equal(observation.workerBuildId, build.buildId);
      assert.equal(observation.method, 'dedicated-worker');
      assert.equal(observation.retirement, 'released');
      for (const key of ['sourceHash', 'contentHash', 'compilerRevision']) assert.equal(observation[key], entry[key], entry.source + ' ' + key);
      report.packs.push(observation);
    }
  } finally { await browser.close(); }
});
await writeFile(args.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
