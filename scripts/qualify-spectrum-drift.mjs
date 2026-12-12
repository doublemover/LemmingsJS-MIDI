import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { computeOwnedSourceBank } from '../js/app/resources/OwnedSourceBankComputation.js';
import { OwnedSpectrumSource, SPECTRUM_WIDTH } from '../js/app/midi-ui/worklet/OwnedSpectrumProcessor.js';
import { collectRuntimeSourceClosure } from './RuntimeSourceClosure.js';

const rootDir = fileURLToPath(new URL('../', import.meta.url));
const inventory = async () => {
  const closure = await collectRuntimeSourceClosure({ rootDir, entries: ['scripts/qualify-spectrum-drift.mjs'],
    resources: [], maxFiles: 2048, maxBytes: 64 * 1048576 });
  return createHash('sha256').update(JSON.stringify(closure.files)).digest('hex');
};
const options = {};
for (const argument of process.argv.slice(2)) {
  const match = /^--(out|name)=(.+)$/.exec(argument);
  if (!match || options[match[1]]) throw new Error('Expected --out=path or --name=agent.');
  options[match[1]] = match[2];
}
const digest = await inventory();
const bank = await computeOwnedSourceBank('spectrum-v1', { yieldControl: async () => {} });
const frequency = 20, seconds = 1800;
function measure(rate) {
  const source = new OwnedSpectrumSource(rate, 1, bank), command = new Float64Array(SPECTRUM_WIDTH);
  command[18] = 0x3171beef; command[20] = 16; command[21] = 0.37; command[23] = 1;
  command[76] = 0.2; command[77] = 2;
  for (let i = 0; i < 16; i++) {
    command[25 + i] = i + 1; command[41 + i] = 1 / (i + 1); command[57 + i] = 1;
  }
  if (!source.begin(0, frequency, command, 0)) throw new Error('Source refused 20 Hz.');
  const initial = command[18] / 2 ** 32;
  // Exactly 20 periods per second at each supported rate. Use integer sample
  // positions for the reference. Never integrate a second floating phasor.
  const reference = new Float64Array(rate);
  let maximumPhaseErrorCycles = 0, maximumWaveDifference = 0, minimumRms = Infinity, frame = 0;
  for (let second = 0; second < seconds; second++) {
    let power = 0;
    for (let i = 0; i < rate; i++) {
      const sample = source.sample(0, frequency, frame++);
      power += sample * sample;
      // Allow one second for the actual source low-pass filter to settle.
      if (second === 1) reference[i] = sample;
      if (second > 1) maximumWaveDifference = Math.max(maximumWaveDifference, Math.abs(sample - reference[i]));
      if ((i & 4095) === 0 || i === rate - 1) {
        const expected = (initial + ((i + 1) * frequency % rate) / rate) % 1;
        const delta = Math.abs(expected - source.state[0]);
        maximumPhaseErrorCycles = Math.max(maximumPhaseErrorCycles, Math.min(delta, 1 - delta));
      }
    }
    minimumRms = Math.min(minimumRms, Math.sqrt(power / rate));
  }
  return { rate, frames: frame, maximumPhaseErrorCycles, maximumWaveDifference, minimumRms,
    passed: maximumPhaseErrorCycles < 1e-7 && maximumWaveDifference < 1e-5 && minimumRms > 1e-3 };
}
const cases = [44100, 48000, 96000].map(measure);
if (await inventory() !== digest) throw new Error('Source changed during the drift run.');
const result = { schema: 'owned-spectrum-drift/v1', agent: options.name, digest, bank: bank.hash, node: process.version,
  scope: 'Offline sustained phase-aligned 16-partial table at fixed pitch. No host scheduling or audio device.', seconds, frequency, cases };
const json = JSON.stringify(result, null, 2) + '\n';
if (options.out) await writeFile(options.out, json, { flag: 'wx' });
else process.stdout.write(json);
if (cases.some(row => !row.passed)) process.exitCode = 1;
