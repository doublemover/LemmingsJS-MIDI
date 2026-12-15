import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { loadProcgenMasks } from './bench-procgen-lanes.js';
import { compareBuilderCausality } from '../test/helpers/physicalCausality.js';
import { createActualScoredWorldFactory } from '../test/helpers/actualScoredWorld.js';
import { qualifyActualWorkCycles } from '../test/helpers/actualWorkCycles.js';
import { qualifyActualFlightArcs } from '../test/helpers/actualFlightArcs.js';
import { qualifyActualRouteCircuits } from '../test/helpers/actualRouteCircuits.js';
import { qualifyActualCrowdIntervals } from '../test/helpers/actualCrowdIntervals.js';
import { qualifyActualFormationHarmony } from '../test/helpers/actualFormationHarmony.js';
import { qualifyIncrementalTerrainTopology } from '../test/helpers/actualTerrainTopology.js';

const options = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Use --name=NAME and optionally --out=FILE.');
  options[match[1]] = match[2];
}
const hash = value => createHash('sha256').update(value).digest('hex');
const sources = ['scripts/qualify-physical-causality.mjs', 'js/app/procgen/ProcgenLaneWorld.js', 'js/app/procgen/ProcgenSoundEventBus.js',
  'js/app/procgen/workstation/CausalMusicEngine.js', 'js/app/procgen/workstation/ProcgenCheckpoint.js', 'lemmings_ohNo/MAIN.DAT',
  ...['physicalCausality','actualScoredWorld','actualWorkCycles','actualFlightArcs','actualRouteCircuits','actualCrowdIntervals','actualFormationHarmony','actualTerrainTopology'].map(name => 'test/helpers/' + name + '.js')];
const inventory = () => Promise.all(sources.map(async path => ({ path, sha256: hash(await readFile(new URL('../' + path, import.meta.url))) })));
const report = { schema: 'physical-causality/v1', agent: options.name, node: process.version, sources: await inventory(), cases: [],
  scope: 'Actual world steps with authored initial actions, production masks, scored terrain and semantic intents. No scheduler, step pattern, output device, renderer or DSP claim. Hash list covers named inputs, not the transitive build.' };
const masks = await loadProcgenMasks();
const createWorld = await createActualScoredWorldFactory({ masks });
const crowdWorld = await createActualScoredWorldFactory({ masks, maxActors: 128 });
async function measure(name, run) {
  const start = performance.now();
  try { report.cases.push({ name, result: await run(), durationMs: performance.now() - start }); }
  catch (error) { report.cases.push({ name, failure: String(error.stack || error).slice(0, 900) }); process.exitCode = 1; console.error(name, error.message.slice(0, 250)); }
}
for (const lanes of [2, 16]) await measure('builders-' + lanes, () => {
  const { reference, ...result } = compareBuilderCausality(masks, lanes);
  return { ...result, ...reference, rows: reference.rows.slice(0, 6), onsets: reference.rows.length };
});
await measure('work-cycles', async () => {
  const { clock, interruption, measuredCycles } = await qualifyActualWorkCycles({ createWorld });
  return { measuredCycles, intents: clock.intents.length, interruptedIntents: interruption.intents.length };
});
await measure('flight', async () => (await qualifyActualFlightArcs({ createWorld })).cases.map(({ name, durationTicks, activeVoices, intents }) =>
  ({ name, durationTicks, activeVoices, onsets: intents.filter(row => row.intent.kind === 'begin').length })));
await measure('route', async () => {
  const { reference, changed } = await qualifyActualRouteCircuits({ createWorld });
  return { periods: reference.periodView.rows.map(row => row.periodTicks), changed: changed.periodView.rows.map(row => row.periodTicks), restored: reference.restored };
});
await measure('crowd', async () => {
  const { reference, removed, opposing } = await qualifyActualCrowdIntervals({ createWorld: crowdWorld });
  return { original: reference.intents.filter(row => row.intent.kind === 'begin').length, removed: removed.intents.filter(row => row.intent.kind === 'begin').length, opposing: opposing.intents.filter(row => row.intent.kind === 'begin').length };
});
await measure('formation', async () => {
  const { reference, removed, empty } = await qualifyActualFormationHarmony({ createWorld: crowdWorld });
  return { original: reference.intents.filter(row => row.intent.kind === 'begin').length, removed: removed.intents.filter(row => row.intent.kind === 'begin').length, empty: empty.intents.filter(row => row.intent.kind === 'begin').length };
});
await measure('terrain-memory', async () => {
  const { fullReferenceComparisons, restoredCompleteCheckpointEqual, pendingResultRefused } = await qualifyIncrementalTerrainTopology({ createWorld: crowdWorld });
  return { fullReferenceComparisons, restoredCompleteCheckpointEqual, pendingResultRefused };
});
if (JSON.stringify(await inventory()) !== JSON.stringify(report.sources)) throw new Error('Qualification inputs changed.');
const json = JSON.stringify(report, null, 2) + '\n';
if (options.out) await writeFile(options.out, json, { flag: 'wx' });
else process.stdout.write(json);
