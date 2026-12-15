import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { runSpectralQuality } from './SpectralQuality.js';
import { collectRuntimeSourceClosure } from './RuntimeSourceClosure.js';

const rootDir = fileURLToPath(new URL('../', import.meta.url));
const source = async () => {
  const entries = ['scripts/SpectralQuality.js'];
  const closure = await collectRuntimeSourceClosure({ rootDir, entries, resources: [], maxFiles: 2048, maxBytes: 64 * 1048576 });
  return { revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: rootDir, encoding: 'utf8' }).trim(),
    digest: createHash('sha256').update(JSON.stringify(closure.files)).update(await fs.readFile(fileURLToPath(import.meta.url))).digest('hex'), files: closure.files.length };
};
const before = await source(), result = await runSpectralQuality(), after = await source();
if (before.digest !== after.digest || before.revision !== after.revision) throw new Error('Spectral qualification source changed during execution.');
const report = { ...result, source: before, node: process.version, platform: process.platform, architecture: process.arch, timestamp: new Date().toISOString() };
const destination = path.join(rootDir, '.tmp/spectral-quality.json');
await fs.mkdir(path.dirname(destination), { recursive: true });
await fs.writeFile(destination, JSON.stringify(report, null, 2) + '\n');
const failures = report.cases.filter(row => !row.passed);
console.log(report.cases.length + ' spectral and motion cases, ' + failures.length + ' failed. Report: ' + destination);
for (const row of failures) console.error(JSON.stringify(row));
if (failures.length) process.exitCode = 1;
