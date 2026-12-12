import { chromium, firefox, webkit } from '@playwright/test';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFile, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createNativeMidiBridgeServer } from './native-midi/NativeMidiBridgeServer.js';
import { withBoundaryServer } from './run-browser-boundaries.js';
import { MIN_DESKTOP_VIEWPORT } from '../e2e/helpers/desktopViewports.js';

const executable = join(process.cwd(), 'node_modules/.cache/lemmings-native-midi', process.platform + '-' + process.arch,
  'lemmings-bridge-probe' + (process.platform === 'win32' ? '.exe' : ''));
const options = {};
for (const arg of process.argv.slice(2)) {
  const match = /^--(name|out|duration)=(.+)$/.exec(arg);
  if (!match || options[match[1]]) throw new Error('Use --name, --out and --duration in seconds.');
  options[match[1]] = match[2];
}
const duration = Number(options.duration ?? 600);
assert.ok(Number.isSafeInteger(duration) && duration > 0 && duration <= 3600);
const report = { revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), agent: options.name,
  platform: process.platform, arch: process.arch, viewport: MIN_DESKTOP_VIEWPORT,
  executableSha256: createHash('sha256').update(await readFile(executable)).digest('hex'),
  scope: 'Browser UMP over localhost to a controlled native writer. One simulated 1024-actor crowd, rotating addresses. No OS endpoint, MIDI permission, receiver or audio.',
  engines: {} };

async function exercise({ url, pairingCode, seconds }) {
  const { NativeMidiBridgeClient } = await import('/js/midi/native/NativeMidiBridgeClient.js');
  const client = new NativeMidiBridgeClient({ url });
  const check = (valid, message) => { if (!valid) throw new Error(message); };
  const lag = [], active = new Set();
  let peakKeys = 0, peakWords = 0, peakBatches = 0, faults = 0, attacks = 0, releases = 0, cleanup = 0;
  client.subscribe(row => {
    if (row.event !== 'native-driver-observation') return;
    for (let i = 0; i < row.accepted.length; ++i) {
      const word = row.words[row.offsets[i]], key = word & 0x0f0fffff;
      if (row.accepted[i] !== 1 || row.unconfirmed[i]) faults++;
      if ((word >>> 20 & 15) === 9) {
        if (active.has(key)) faults++;
        active.add(key); attacks++;
      } else {
        if (!active.delete(key)) faults++;
        releases++;
        if (row.kind === 'owned-note-cleanup') cleanup++;
      }
    }
  });
  try {
    await client.connect({ pairingCode });
    check(client.capabilities.qualification === 'controlled-bridge-probe', 'Missing in-memory backend');
    const inventory = await client.enumerate();
    const { grant } = await client.open({ inventoryEpoch: inventory.inventoryEpoch, endpointToken: inventory.endpoints[0].endpointToken, groupMask: 0x8001 });
    const send = async (round, on) => {
      const words = [];
      for (let i = 0; i < 1024; i++) {
        const address = ((i & 1) * 15 << 24) | ((i >> 1 & 15) << 16) | (((i >> 5) + (round % 4) * 32) << 8);
        words.push(((on ? 0x40900000 : 0x40800000) | address) >>> 0, on ? ((0x4001 + i) << 16) >>> 0 : 0x80000000);
      }
      const result = await client.sendBatch({ grant, execution: 1, priority: on ? 1 : 0, words, targetTimeMs: client.now() + 60,
        provenance: { round, on }, onReceipt(row) {
          if (row.kind !== 'queued') return;
          peakWords = Math.max(peakWords, row.pendingWords);
          peakBatches = Math.max(peakBatches, row.pendingBatches);
          peakKeys = Math.max(peakKeys, row.ownedKeys);
        } });
      check(result.kind === 'driver-submitted' && result.acceptedWords === words.length, 'Incomplete crowd batch');
      check(active.size === (on ? 1024 : 0) && !faults, 'Observed note ownership mismatch');
      lag.push(result.nativeMonoUs - result.deadlineUs);
    };
    const began = performance.now();
    let rounds = 0;
    while (performance.now() - began < seconds * 1000) {
      const next = performance.now() + 500;
      if (client.clockStatus().status !== 'synchronized') await client.synchronizeClock();
      await send(rounds, true);
      await send(rounds++, false);
      await new Promise(resolve => setTimeout(resolve, Math.max(0, next - performance.now())));
    }
    const elapsedMs = performance.now() - began;
    await send(rounds, true);
    const pressure = client.transportPressure(grant);
    const close = await client.closeGrant(grant);
    check(close.nativeCloseConfirmed && !close.cleanupUnconfirmedNotes && cleanup === 1024, 'Incomplete held crowd closure');
    check(peakKeys === 1024 && peakWords === 2048 && peakBatches === 1 && !pressure.pendingWords && !pressure.pendingBatches, 'Native queue accounting');
    check(!faults && !active.size && attacks === releases && releases === 1024 * (rounds + 1), 'Unbalanced terminal observations');
    lag.sort((a,b) => a - b);
    const at = fraction => lag[Math.ceil(lag.length * fraction) - 1];
    return { elapsedMs, rounds, attacks, releases, cleanup, faults, peakKeys, peakWords, peakBatches,
      callStartMinusDeadlineUs: { count: lag.length, p50: at(.5), p95: at(.95), p99: at(.99), maximum: at(1) } };
  } finally { client.disconnect(); }
}
await withBoundaryServer(async origin => {
  const bridge = await createNativeMidiBridgeServer({ executable, port: 0, origins: [origin] });
  try {
    const end = performance.now() + 10000;
    while (bridge.state === 'starting' && performance.now() < end) await delay(5);
    assert.equal(bridge.state, 'ready');
    for (const engine of [firefox, webkit, chromium]) {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: MIN_DESKTOP_VIEWPORT, permissions: [] });
        await page.goto(origin + '/preview-probe.html');
        const result = await page.evaluate(exercise, { url: bridge.url, pairingCode: bridge.issuePairingCode(), seconds: engine === chromium ? duration : 2 });
        report.engines[engine.name()] = { version: browser.version(), ...result };
        console.log(engine.name(), result);
        if (options.out) await writeFile(options.out, JSON.stringify(report, null, 2) + '\n');
      } finally { await browser.close(); }
    }
  } finally { await bridge.close(); }
});
