import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import AdmZip from 'adm-zip';
import { historicalSchedules, replayHistoricalSchedule } from '../test/support/historical-lifecycle.js';
import { shrinkModelTrace } from '../test/support/model-trace.js';

const revision = '059247e984ee0c3c8f3d5a6c1b7950be63af3541';
const root = fileURLToPath(new URL('../', import.meta.url)), options = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Expected --name=agent or --out=path.');
  options[match[1]] = match[2];
}
// Only the pinned, pre-fix JS modules and the original test adapter are
// needed. No checkout, network, dev server or historical dependencies.
const fixture = 'test/procgen-workstation-controller.test.js';
const archive = new AdmZip(execFileSync('git', ['archive', '--format=zip', revision, '--', 'js', fixture],
  { cwd: root, maxBuffer: 64 * 1048576 }));
const temporary = await mkdtemp(join(root, '.historical-lifecycle-'));
try {
  for (const entry of archive.getEntries()) {
    if (!/^js\/[\w./-]+\.(js|json)$/.test(entry.entryName) || entry.entryName.includes('..')) continue;
    const target = join(temporary, entry.entryName);
    await mkdir(dirname(target), { recursive: true }); await writeFile(target, entry.getData());
  }
  // Connect the actual camera controller for the missing optional state path
  // instead of the old fixture's unconditional assignment to a dummy object.
  const original = archive.readAsText(fixture);
  const setup = original.slice(original.indexOf('import { createProcgenWorkstation }'), original.indexOf("describe('ProcGen workstation orchestration'"))
    .replace('applyState(value) { this.restored = value; }',
      'applyState(value) { const camera = createProcgenCameraController({ canvas: target(), window, world: runtime.world, scale: 1 }); try { camera.applyState(value); } finally { camera.dispose(); } }');
  if (!setup.includes('camera.applyState(value)')) throw new Error('Pinned adapter did not match.');
  const adapter = join(temporary, 'test/adapter.js');
  await mkdir(dirname(adapter));
  await writeFile(adapter, setup + "\nimport { createProcgenCameraController } from '../js/app/procgen/ProcgenCameraController.js';\n" +
    "export { createProcgenSessionStorage as createStorage } from '../js/app/procgen/workstation/ProcgenSessionStorage.js';\nexport { setup };\n");
  const owners = await import(pathToFileURL(adapter).href);
  const report = { revision, agent: options.name, node: process.version,
    scope: 'Original controller, storage and camera with headless host adapter. Historical reproduction after remediation.',
    harnessHash: createHash('sha256').update(await readFile(fileURLToPath(import.meta.url)))
      .update(await readFile(join(root, 'test/support/historical-lifecycle.js'))).update(await readFile(adapter)).digest('hex'), cases: [] };
  for (const { issue, commands, signature } of historicalSchedules) {
    const replay = trace => replayHistoricalSchedule(owners, issue, trace);
    const fails = async trace => (await replay(trace))?.signature === signature;
    const original = await replay(commands);
    if (original?.signature !== signature) throw new Error('Baseline failed to reproduce #' + issue + ' ' + JSON.stringify(original));
    const { trace, attempts, exhausted } = await shrinkModelTrace(commands, fails);
    const observed = await replay(trace);
    if (exhausted || observed?.signature !== signature) throw new Error('Shrink failed for #' + issue);
    for (let i = 0; i < trace.length; i++) {
      if (await fails(trace.filter((_, j) => i !== j))) throw new Error('Nonminimal trace for #' + issue);
    }
    report.cases.push({ issue, commands, minimal: trace, attempts, observed });
  }
  const json = JSON.stringify(report, null, 2) + '\n';
  if (options.out) await writeFile(options.out, json, { flag: 'wx' });
  else process.stdout.write(json);
} finally { await rm(temporary, { recursive: true, force: true }); }
