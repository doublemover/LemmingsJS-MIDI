import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { buildBrowserRuntime } from './BrowserRuntimeBuild.js';
import { collectBrowserRuntimeClosure } from './BrowserRuntimeClosure.js';
import { checkBrowserCategories } from './check-browser-categories.js';
import { observeBrowserRelease, observeEngineRelease, observeBenchmarks, observeCodec, qualificationReceipt, releaseCategories, verifyReleaseGate } from './ReleaseEvidence.js';

const root = fileURLToPath(new URL('../', import.meta.url)), directory = path.resolve(root, process.env.LEMMINGS_RELEASE_EVIDENCE || '.tmp/release-evidence');
const output = path.join(root, '.tmp/release-qualification.json');
const summary = { schema: 'lemmings-release-qualification/v1', profile: 'desktop-headless', timestamp: new Date().toISOString(),
  status: 'blocked', receipts: [], external: { physicalMidi: 'not-run', nativeGpu: 'not-run', acousticOutput: 'not-run', listening: 'not-run', assistiveTechnology: 'not-run', nativePicker: 'not-run' } };
const read = async name => {
  const file = path.join(directory, name), stat = await fs.stat(file);
  if (!stat.isFile() || stat.size > 96 * 1048576) throw new Error('Invalid or oversized release artifact ' + name);
  return fs.readFile(file);
};
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
try {
  const head = git('rev-parse', 'HEAD');
  summary.revision = head;
  if (process.env.GITHUB_SHA && process.env.GITHUB_SHA !== head || git('status', '--porcelain', '--untracked-files=no')) throw new Error('Release qualification requires the exact clean tracked revision.');
  const results = JSON.parse(process.env.NEEDS_RESULTS || await read('jobs.json'));
  const { manifest: build } = await buildBrowserRuntime({ rootDir: root });
  const closure = await collectBrowserRuntimeClosure({ rootDir: root });
  summary.buildId = build.buildId; summary.assetDigest = build.assetDigest;
  const artifacts = {};
  const observe = (category, bytes, observed) => {
    artifacts[category] = bytes;
    summary.receipts.push(qualificationReceipt(category, { head, build, timestamp: summary.timestamp, bytes, observed }));
  };
  const selection = checkBrowserCategories({ output: '.tmp/release-collection.json', log() {} });
  const supplied = JSON.parse(await read('workstation-browser-receipts/browser-category-selection.json'));
  if (!isDeepStrictEqual(selection, supplied)) throw new Error('The collected workstation source, capabilities or cases differ from this checkout.');
  const shards = [];
  const count = Number(process.env.WORKSTATION_COHORTS || 8);
  if (!Number.isInteger(count) || count < 1 || count > 64) throw new Error('Invalid cohort count');
  for (let index = 1; index <= count; index++) shards.push(JSON.parse(await read('workstation-source-' + index + '/browser-category-selection.json')));
  const reportBytes = await read('workstation-browser-receipts/workstation-results.json');
  const browser = observeBrowserRelease({ selection, shards, report: JSON.parse(reportBytes), reportBytes, build, head,
    summary: JSON.parse(await read('workstation-browser-receipts/workstation-result-qualification.json')) });
  for (const [category, observed] of Object.entries(browser)) observe(category, reportBytes, observed);
  const lifecycleBytes = await read('lifecycle-engine-receipts/lifecycle-engine-qualification.json');
  const audioBytes = await read('native-audio-profile-receipts/audio-profile-qualification.json');
  const engines = observeEngineRelease({ lifecycle: JSON.parse(lifecycleBytes), lifecycleBytes, closure, audio: JSON.parse(audioBytes),
    raw: JSON.parse(await read('lifecycle-engine-receipts/lifecycle-engine-results.json')) });
  observe('lifecycle', lifecycleBytes, engines.lifecycle); observe('audio', audioBytes, engines.audio);
  const benchmark = await read('benchmark-receipts/benchmark-smoke.json');
  const bench = JSON.parse(benchmark);
  if (bench.revision !== head) throw new Error('Benchmark revision mismatch');
  observe('performance', benchmark, observeBenchmarks(bench));
  const lock = JSON.parse(await fs.readFile(path.join(root, 'native/midi-codec/dependencies.json')));
  for (const [os, platform] of [['windows-2022', 'win32'], ['ubuntu-latest', 'linux']]) {
    const bytes = await read('native-midi-codec-' + os + '/native-midi-codec-qualification.json');
    const codec = JSON.parse(bytes);
    if (codec.revision !== head) throw new Error('Codec revision mismatch for ' + platform);
    observe('codec-' + platform, bytes, observeCodec(codec, platform, lock));
  }
  verifyReleaseGate({ head, build, results, receipts: summary.receipts, artifacts });
  summary.status = 'passed';
  console.log('Desktop headless release evidence passed for ' + head + ' (' + releaseCategories.length + ' categories).');
} catch (error) {
  summary.status = error.code === 'ENOENT' ? 'blocked' : 'failed'; summary.reason = error.message.slice(0, 1024);
  console.error(summary.reason); process.exitCode = 1;
} finally {
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(output, JSON.stringify(summary, null, 2) + '\n');
}
