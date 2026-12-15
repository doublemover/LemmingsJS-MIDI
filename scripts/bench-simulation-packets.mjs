import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { ProcgenLaneWorld } from '../js/app/procgen/ProcgenLaneWorld.js';
import { decodeSimulationPacket, encodeSimulationPacket, SIMULATION_PACKET_BYTES } from '../js/app/procgen/ProcgenSimulationProtocol.js';
import { loadProcgenMasks } from './bench-procgen-lanes.js';

const args = {};
for (const arg of process.argv.slice(2)) {
  const match = /^--(name|out)=(.+)$/.exec(arg);
  if (!match || args[match[1]]) throw new Error('Use --name and --out once each.');
  args[match[1]] = match[2];
}
if (!args.name || !args.out) throw new Error('Choose a name and a new report path.');
const masks = await loadProcgenMasks(), buffer = new ArrayBuffer(SIMULATION_PACKET_BYTES);
const report = { schema: 'simulation-packet-comparison/v1', name: args.name, node: process.version, cpu: cpus()[0].model.trim(),
  scope: 'Paired encode and immutable decode cost for the same completed world snapshots, in milliseconds. Excludes transfer, command admission and deadline claims. Order alternates per tick.',
  harness: createHash('sha256').update(await readFile(new URL(import.meta.url))).digest('hex'),
  protocol: createHash('sha256').update(await readFile(new URL('../js/app/procgen/ProcgenSimulationProtocol.js', import.meta.url))).digest('hex'),
  cases: [] };
const distribution = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = q => sorted[Math.ceil(sorted.length * q) - 1];
  return { p50: at(0.5), p95: at(0.95), p99: at(0.99), sum: values.reduce((sum, n) => sum + n, 0) };
};
const stats = () => ({ bytes: 0, write: [], read: [], total: [] });
for (const laneCount of [8, 128, 1024]) {
  const world = new ProcgenLaneWorld({ laneCount, seed: 42, masks, cohorts: true, assists: false, speed: 3 });
  const digest = createHash('sha256'), modes = { plain: stats(), packed: stats() };
  let batch;
  world.soundEvents.onBatch.on(value => { batch = value; });
  try {
    for (let i = 1; i <= 48; i++) {
      world.step(i * 20);
      const packet = { sequence: i, documentRevision: 1, batch, intents: [] };
      const expected = JSON.stringify(packet);
      digest.update(expected);
      for (const mode of i % 2 === 0 ? ['plain', 'packed'] : ['packed', 'plain']) {
        const entry = modes[mode], begin = performance.now();
        const bytes = encodeSimulationPacket(packet, buffer, buffer.byteLength, mode === 'packed');
        const encoded = performance.now(), decoded = decodeSimulationPacket(buffer, bytes), end = performance.now();
        if (JSON.stringify(decoded) !== expected || !Object.isFrozen(decoded.batch.snapshot.lanes[0].crew))
          throw new Error('A completed snapshot changed during delivery.');
        if (i <= 8) continue;
        entry.bytes += bytes; entry.write.push(encoded - begin); entry.read.push(end - encoded); entry.total.push(end - begin);
      }
    }
    const row = { laneCount, ticks: 40, warmup: 8, physicalHash: digest.digest('hex') };
    for (const [name, mode] of Object.entries(modes)) row[name] = { bytes: mode.bytes,
      encodeMs: distribution(mode.write), decodeMs: distribution(mode.read), totalMs: distribution(mode.total) };
    report.cases.push(row);
    console.log(laneCount, row.plain.bytes, row.packed.bytes, row.plain.totalMs.p50, row.packed.totalMs.p50);
  } finally { world.dispose(); }
}
await writeFile(args.out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
