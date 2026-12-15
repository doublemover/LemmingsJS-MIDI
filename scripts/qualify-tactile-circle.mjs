import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { collectInstrumentArtifactProfiles } from './InstrumentArtifactClosure.js';
import { computeInstrumentArtifacts } from '../js/runtime/InstrumentArtifactManifest.js';
import { describeNativeInstrumentEngines } from '../js/app/midi-ui/NativeInstrumentSchema.js';
import { createTactileCircleScores } from '../js/app/procgen/workstation/TactileCircleScore.js';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';

const args = {};
for (const arg of process.argv.slice(2)) {
  const m = /^--(name|out)=(.+)$/.exec(arg);
  if (!m || args[m[1]]) throw new Error('Expected --name=agent or --out=path.');
  args[m[1]] = m[2];
}
const rootDir = fileURLToPath(new URL('../', import.meta.url)), profiles = await collectInstrumentArtifactProfiles({ rootDir });
const artifacts = await computeInstrumentArtifacts(profiles.files, profiles.profiles);
const descriptor = (await describeNativeInstrumentEngines(artifacts)).find(d => d.engineId === 'native-modal');
const sourceHash = createHash('sha256').update(await readFile(new URL('../js/app/procgen/workstation/TactileCircleScore.js', import.meta.url))).digest('hex');
const scores = await createTactileCircleScores({ descriptor, sourceHash });
const report = { schema: 'contact-circle-modal/v1', sourceHash, artifact: descriptor.artifactHash, agent: args.name,
  scope: 'OfflineAudioContext, production modal children and authored attack. Test gain applies the stated dimensionless intensity proxy. Matched RMS residual is a digital difference only.', cases: [] };
await withBoundaryServer(async base => {
  const browser = await chromium.launch({ headless: true, channel: 'chromium' });
  try {
    report.browser = browser.version();
    const page = await browser.newPage({ viewport: MIN_DESKTOP_VIEWPORT, permissions: [] });
    await page.goto(base + '/fileformat.txt');
    for (const sampleRate of [44100, 48000, 96000]) {
      const rows = await page.evaluate(async ({ sampleRate, scores }) => {
        const { createNativeModalSourceOwner, planNativeModalSource } = await import('/js/app/midi-ui/NativeModalSource.js');
        const duration = 1.6, length = Math.ceil(sampleRate * duration), results = [];
        for (let lane = 0; lane < 4; lane++) {
          const shapes = [], variants = [];
          for (const scene of scores) {
            const parameters = scene.patchRefs[lane].reference.definition.parameters;
            const cents = scene.causalMappings.instruments[lane].pitchCents;
            const plan = planNativeModalSource({ sampleRate, parameters, fundamentalHz: 440 * 2 ** ((cents - 6900) / 1200) });
            const levels = [];
            for (const intensity of [0.25, 0.5, 0.9]) {
              const context = new OfflineAudioContext(1, length, sampleRate), gain = context.createGain();
              const owner = createNativeModalSourceOwner(context, plan, 0);
              let samples;
              try {
                owner.prepare(); owner.connect(gain); gain.connect(context.destination);
                gain.gain.setValueAtTime(0, 0); gain.gain.linearRampToValueAtTime(parameters.gain01 * intensity, parameters.attackSeconds);
                owner.start(0); owner.stop(duration - 0.04);
                samples = (await context.startRendering()).getChannelData(0);
              } finally { owner.disconnect(); gain.disconnect(); }
              let sum = 0, peak = 0, secondMoment = 0, firstMoment = 0, differences = 0;
              for (let i = 0; i < samples.length; i++) {
                const x = samples[i]; sum += x * x; peak = Math.max(peak, Math.abs(x));
                firstMoment += i * x * x; secondMoment += i * i * x * x;
                if (i) differences += (x - samples[i-1]) ** 2;
              }
              if (!(sum > 0 && peak < 1) || samples.subarray(-128).some(x => x !== 0)) throw new Error('Invalid contact output or terminal silence.');
              const rms = Math.sqrt(sum / length);
              levels.push({ intensity, rms, peak });
              if (intensity === 0.5) {
                shapes.push(Float32Array.from(samples, x => x / rms));
                variants.push({ id: scene.id, cost: plan.sourceCost, levels, energyCenterMs: 1000 * firstMoment / sum / sampleRate,
                  spreadMs: 1000 * Math.sqrt(Math.max(0, secondMoment / sum - (firstMoment / sum) ** 2)) / sampleRate,
                  normalizedHighPassEnergy: differences / sum });
              }
            }
          }
          const residual = (a, b) => Math.sqrt(shapes[a].reduce((sum, x, i) => sum + (x - shapes[b][i]) ** 2, 0) / length);
          results.push({ sampleRate, lane, variants, matched: { centerEdge: residual(0,1), centerMuted: residual(0,2), edgeMuted: residual(1,2) } });
        }
        return results;
      }, { sampleRate, scores: scores.map(score => score.scene) });
      for (const row of rows) {
        for (const variant of row.variants) {
          const [soft, medium, hard] = variant.levels;
          assert.ok(soft.rms < medium.rms && medium.rms < hard.rms);
          assert.equal(variant.cost, 4);
        }
        assert.ok(Object.values(row.matched).every(value => value > 0.1));
        assert.ok(row.variants[2].energyCenterMs < row.variants[0].energyCenterMs);
      }
      report.cases.push(...rows);
    }
  } finally { await browser.close(); }
});
const json = JSON.stringify(report, null, 2) + '\n';
if (args.out) await writeFile(args.out, json, { flag: 'wx' });
else process.stdout.write(json);
