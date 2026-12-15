import fs from 'node:fs/promises';
import { qualifyBridge } from './native-midi/qualifyBridge.js';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createNativeMidiCodecCorpus } from './NativeMidiCodecCorpus.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const sourceFiles = ['native/midi-codec/dependencies.json', 'native/midi-codec/CMakeLists.txt', 'native/midi-codec/UmpBatchGuard.hpp', 'native/midi-companion/NativeBatch.hpp',
  'native/midi-companion/IngressHandoff.hpp', 'native/midi-companion/RawIngress.hpp', 'native/midi-codec/peer.cpp', 'native/midi-codec/ingress-probe.cpp', 'native/midi-codec/queue-probe.cpp', 'native/midi-companion/Protocol.hpp', 'native/midi-companion/MidiCiCodec.hpp',
  'scripts/native-midi/NativeMidiBridgeServer.js',
  'scripts/native-midi/NativeMidiProcess.js',
  'js/midi/native/NativeMidiBridgeClient.js',
  'scripts/native-midi/qualifyBridge.js',
  'native/midi-companion/companion.cpp',
  'native/midi-companion/EndpointProtocol.hpp',
  'native/midi-companion/NativeIo.hpp',
  'js/midi/native/NativeMidiBridgeProtocol.js',
  'js/midi/native/NativeClockMapping.js',
  'native/midi-companion/CommandReader.hpp',
  'native/midi-companion/NativeControllerRelease.hpp',
  'native/midi-companion/NativeJrTiming.hpp',
  'native/midi-companion/NativePedalOwnership.hpp',
  'native/midi-companion/UmpStreamCodec.hpp',
  'native/midi-companion/WindowsUmpEndpoint.hpp',
  'scripts/NativeMidiCodecCorpus.js', 'scripts/qualify-native-midi-codec.js', 'js/midi/protocol/UmpPacketCodec.js', 'js/midi/protocol/MidiProtocolLowering.js'];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const inventory = () => Promise.all(sourceFiles.map(async name => { const bytes = await fs.readFile(path.join(root, name)); return { path: name, bytes: bytes.length, sha256: sha256(bytes) }; }));
const execute = (command, args, options = {}) => {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', timeout: 600000, maxBuffer: 32 * 1024 * 1024, ...options });
  if (result.error || result.status !== 0) throw new Error(`${command} failed (${result.status ?? result.error?.code}):\n${String(result.stdout || '').slice(-8000)}\n${String(result.stderr || '').slice(-8000)}`);
  return result;
};

export async function qualifyNativeMidiCodec() {
  const output = path.join(root, '.tmp/native-midi-codec-qualification.json'); await fs.mkdir(path.dirname(output), { recursive: true });
  const build = path.join(root, 'node_modules/.cache/lemmings-native-midi', process.platform + '-' + process.arch);
  const receipt = { schema: 'lemmings-native-midi-codec-qualification/v1', status: 'failed', platform: process.platform, arch: process.arch, osRelease: os.release(),
    node: process.version, scope: 'controlled codec, queue, raw callback and synchronous sender without device I/O', deviceIO: false, shippingTransportQualified: false };
  try {
    receipt.revision = execute('git', ['rev-parse', 'HEAD']).stdout.trim();
    receipt.source = await inventory(); receipt.dependencies = JSON.parse(await fs.readFile(path.join(root, sourceFiles[0]), 'utf8'));
    const compiler = process.env.CXX || (process.platform === 'win32' ? 'clang++' : 'c++');
    receipt.compiler = execute(compiler, ['--version']).stdout.trim(); receipt.cmake = execute('cmake', ['--version']).stdout.split('\n')[0];
    console.log('Configuring pinned native MIDI codec dependencies in the ignored dependency cache.');
    const sanitizers = process.platform === 'linux';
    execute('cmake', ['-S', path.join(root, 'native/midi-codec'), '-B', build, '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_CXX_COMPILER=' + compiler, '-DLEMMINGS_INGRESS_SANITIZERS=' + (sanitizers ? 'ON' : 'OFF')]);
    console.log('Building the application-owned peer and ni-midi2; native device transports remain disabled.');
    execute('cmake', ['--build', build, '--target', 'lemmings-midi-codec', 'lemmings-ingress-probe', 'lemmings-queue-probe', 'lemmings-bridge-probe', '--parallel', '2']);
    const bridgeProbe = path.join(build, 'lemmings-bridge-probe' + (process.platform === 'win32' ? '.exe' : ''));
    receipt.bridge = { ...await qualifyBridge(bridgeProbe), executableSha256: sha256(await fs.readFile(bridgeProbe)) };
    const queueProbe = path.join(build, 'lemmings-queue-probe' + (process.platform === 'win32' ? '.exe' : ''));
    const queue = JSON.parse(execute(queueProbe, [], { timeout: 30000 }).stdout);
    assert.equal(queue.rounds, 512); assert.equal(queue.actors, 1024);
    assert.equal(queue.baseline.peakWords, 6145); assert.equal(queue.bulk.peakWords, 7169);
    assert.equal(queue.bulk.peakBatches, 32); assert.ok(queue.bulk.bulkChecksum > 0);
    for (const scenario of [queue.properties, queue.discovery]) {
      assert.equal(scenario.peakBatches, 32); assert.ok(scenario.peakWords > 6145 && scenario.bulkChecksum > 0);
    }
    assert.ok(queue.properties.peakWords > queue.discovery.peakWords);
    for (const scenario of [queue.baseline, queue.bulk, queue.properties, queue.discovery]) for (const distribution of [scenario.lastAttack, scenario.lastRelease, scenario.drained]) {
      const values = ['p50Ns', 'p95Ns', 'p99Ns', 'maximumNs'].map(key => distribution[key]);
      assert.ok(values.every((value, index) => Number.isSafeInteger(value) && value > 0 && (!index || value >= values[index - 1])));
    }
    receipt.dispatch = { ...queue, executableSha256: sha256(await fs.readFile(queueProbe)),
      scope: 'Prequeued equal deadlines through native guarded dispatch to a synchronous in-memory receiver. No OS driver, USB, network, acoustics or hard real-time conclusion.' };
    const probe = path.join(build, 'lemmings-ingress-probe' + (process.platform === 'win32' ? '.exe' : ''));
    const observed = JSON.parse(execute(probe, [], { timeout: 30000 }).stdout);
    assert.equal(observed.framingVectors, 169);
    assert.equal(observed.attempts, 16384); assert.equal(observed.accepted, 8192); assert.equal(observed.overflow, 8192);
    assert.equal(observed.lateCallbackRefused, true); assert.equal(observed.ordinaryNewCalls, 0);
    assert.ok(Number.isSafeInteger(observed.p99Ns) && observed.p99Ns >= 0 && Number.isSafeInteger(observed.maximumNs) && observed.maximumNs >= observed.p99Ns);
    receipt.ingress = { ...observed, sanitizers: sanitizers ? ['address', 'undefined'] : [], executableSha256: sha256(await fs.readFile(probe)),
      scope: 'Queue push only, monotonic wall time including preemption, ordinary operator new/new[] only. Each burst is twice the queue capacity. No OS input, device, end-to-end timing or hard real-time guarantee.' };
    const executable = path.join(build, 'lemmings-midi-codec' + (process.platform === 'win32' ? '.exe' : ''));
    const bytes = await fs.readFile(executable); receipt.executable = { bytes: bytes.length, sha256: sha256(bytes) };
    const cases = createNativeMidiCodecCorpus(receipt.dependencies), input = cases.map(item => item.line).join('\n') + '\n';
    const started = performance.now(), response = execute(executable, [], { input });
    receipt.peerProcessWallMs = performance.now() - started;
    const rows = response.stdout.trim().split('\n').map(line => JSON.parse(line)); assert.equal(rows.length, cases.length, 'exactly one receipt per corpus command');
    for (let at = 0; at < cases.length; at++) {
      try { cases[at].check(rows[at]); } catch (error) { throw new Error(`Native corpus case ${at}: ${cases[at].name}`, { cause: error }); }
    }
    receipt.corpus = { commands: cases.length, inputBytes: Buffer.byteLength(input), inputSha256: sha256(input), outputSha256: sha256(response.stdout), seed: '0x6d696469',
      seededWholeBatchCases: 2048, typedConstructorCases: cases.filter(item => item.name.startsWith('typed ')).length,
      scalingCases: cases.filter(item => item.line.startsWith('S ') && !item.name.startsWith('malformed')).length };
    receipt.widths = rows[1].rows;
    receipt.knownPeerLimits = { libremidiTypedFlexAndStreamWordCount: 0, cmidi2ReservedWidthsAreNotFramingAuthority: true,
      cmidi2LowNoteVelocitiesBecomeZero: true, niMidi1ParameterLoweringUnavailable: true };
    receipt.loweringProbes = rows.filter(row => row.kind === 'lower');
    const rejected = [];
    for (const [name, malformed] of [['line-capacity', 'x'.repeat(65537) + '\n'], ['embedded-nul', 'I\0\n'], ['carriage-return', 'I\r\n'], ['unterminated', 'I']]) {
      const result = spawnSync(executable, [], { input: malformed, encoding: 'utf8', timeout: 10000, maxBuffer: 4096 });
      assert.equal(result.status, 2, name); const row = JSON.parse(result.stdout); assert.equal(row.kind, 'error', name); rejected.push({ name, exitCode: result.status, reason: row.reason });
    }
    receipt.protocolRejections = rejected;
    for (const name of ['ni_midi2', 'cmidi2', 'libremidi']) {
      const directory = path.join(build, '_deps', name + '-src');
      assert.equal(execute('git', ['-C', directory, 'rev-parse', 'HEAD']).stdout.trim(), receipt.dependencies[name].revision);
      execute('git', ['-C', directory, 'diff', '--quiet', 'HEAD']);
      assert.equal(execute('git', ['-C', directory, 'ls-files', '--others', '--exclude-standard']).stdout.trim(), '');
    }
    assert.deepEqual(await inventory(), receipt.source, 'qualification source stayed immutable during build and execution');
    receipt.status = 'passed'; console.log(`Native MIDI codec qualification passed ${cases.length} commands and four bounded protocol failures.`);
  } catch (error) {
    receipt.error = String(error.stack || error); if (error.cause) receipt.cause = String(error.cause.stack || error.cause);
    console.error(receipt.error, receipt.cause || '');
  } finally { await fs.writeFile(output, JSON.stringify(receipt, null, 2) + '\n'); }
  return receipt.status === 'passed' ? 0 : 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) process.exitCode = await qualifyNativeMidiCodec();
