import { canonicalDataText } from '../../core/CanonicalData.js';
import { prepareExportArtifact } from '../export/ExportArtifact.js';
import { createOwnedResourceReservation } from '../resources/OwnedResourceReservation.js';

const limits = { maxBytes: 262144, maxNodes: 32768, domain: 'Render manifest' };
const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const frame = value => Number.isSafeInteger(value) && value >= 0;
const invalid = message => { throw new TypeError('Render manifest · ' + message); };
const schema = 'lemmings-causal-audio-render/v1';
const imageMode = 'captured-owned-source-image-and-actual-command-history';
const workspace = budget => createOwnedResourceReservation({
  budget, owner: 'render-manifest', kind: 'bounded-json-read-and-serialization', category: 'candidate', bytes: 4194304
});

function requirements(m) {
  if (m?.schema !== schema || !['intent-render', imageMode, 'real-time-intent-print'].includes(m.mode) ||
      typeof m.takeId !== 'string' || !m.takeId || m.takeId.length > 256 || !frame(m.takeRevision) ||
      !hash(m.sourceCanonicalHash) || !hash(m.applicationBuildId) || !hash(m.pcmHash) ||
      m.channels !== 2 || m.sampleFormat !== 'ieee-float32-le' || ![44100, 48000, 96000].includes(m.sampleRate) ||
      !frame(m.frames) || !m.frames || m.frames > (64 * 1048576 - 64) / 8 || !frame(m.timelineZeroSourceFrame) ||
      !frame(m.exactEndSourceFrame) || m.exactEndSourceFrame <= m.timelineZeroSourceFrame ||
      !Number.isSafeInteger(m.timelineZeroSourceFrame + m.frames) ||
      m.acousticReceipt !== false || m.originalRecordMutated !== false)
    invalid('Choose a completed stereo take manifest with exact frame, source and PCM identities.');
  if (m.renderedEndSourceFrame != null && m.renderedEndSourceFrame !== m.timelineZeroSourceFrame + m.frames)
    invalid('Published frame count differs from the declared render boundary.');
  const sources = m.mode === imageMode ? m.restoration?.sources : [m];
  if (!Array.isArray(sources) || !sources.length || sources.length > 1024 ||
      m.mode === imageMode && (!hash(m.imageSha256) || !hash(m.historyHash) || m.restoration?.mode !== 'initial-owned-image'))
    invalid('Captured sound requires the original image, history and source inventory.');
  const engines = new Map();
  for (const source of sources) {
    const engine = source?.engineRequirement;
    if (!hash(source?.definitionHash) || typeof engine?.engineId !== 'string' || !/^[a-z][a-z0-9-]{0,95}$/.test(engine.engineId) ||
        !frame(engine.engineVersion) || !engine.engineVersion || !hash(engine.artifactHash) || !hash(engine.parameterSchemaHash))
      invalid('The exact patch or engine requirement is missing.');
    const key = engine.engineId + '@' + engine.engineVersion + '/' + engine.artifactHash + '/' + engine.parameterSchemaHash;
    if (!engines.has(key)) engines.set(key, engine);
  }
  return [...engines.values()];
}

export function prepareRenderManifest(entry, budget) {
  const meta = entry?.artifact?.metadata();
  if (!meta?.retained) invalid('Choose a retained WAV before downloading its manifest.');
  const storage = workspace(budget);
  try {
    requirements(entry.manifest);
    const { bytes } = canonicalDataText(entry.manifest, limits);
    return prepareExportArtifact({ bytes, immutableSourceRef: meta.immutableSourceRef, formatVersion: schema,
      mediaType: 'application/json', suggestedFilename: meta.suggestedFilename.replace(/\.wav$/i, '').slice(0, 146) + '.manifest.json',
      maxBytes: limits.maxBytes, budgetAdapter: budget });
  } finally { storage.release(); }
}

async function verifyWave(file, manifest, metadata, budget, signal) {
  const pcmBytes = manifest.frames * 8, padded = metadata.length + metadata.length % 2;
  const size = 64 + pcmBytes + padded;
  if (size > 64 * 1048576 || file.size !== size || typeof file.slice !== 'function')
    invalid('WAV size does not match the declared frame count and manifest.');
  const header = new DataView(await file.slice(0, 56).arrayBuffer());
  signal?.throwIfAborted();
  if (header.byteLength !== 56 || header.getUint32(0) !== 0x52494646 || header.getUint32(4, true) !== size - 8 ||
      header.getUint32(8) !== 0x57415645 || header.getUint32(12) !== 0x666d7420 || header.getUint32(16, true) !== 16 ||
      header.getUint16(20, true) !== 3 || header.getUint16(22, true) !== 2 || header.getUint32(24, true) !== manifest.sampleRate ||
      header.getUint32(28, true) !== manifest.sampleRate * 8 || header.getUint16(32, true) !== 8 || header.getUint16(34, true) !== 32 ||
      header.getUint32(36) !== 0x66616374 || header.getUint32(40, true) !== 4 || header.getUint32(44, true) !== manifest.frames ||
      header.getUint32(48) !== 0x64617461 || header.getUint32(52, true) !== pcmBytes)
    invalid('Expected the original stereo Float32 WAV header and frame count.');
  const chunk = new Uint8Array(await file.slice(56 + pcmBytes).arrayBuffer());
  signal?.throwIfAborted();
  const view = new DataView(chunk.buffer);
  if (chunk.length !== 8 + padded || view.getUint32(0) !== 0x6c6d6a73 || view.getUint32(4, true) !== metadata.length ||
      metadata.some((value, index) => value !== chunk[index + 8]) || metadata.length % 2 && chunk.at(-1) !== 0)
    invalid('The WAV embeds a different render manifest.');
  const hold = createOwnedResourceReservation({ budget, owner: 'render-manifest', kind: 'pcm-digest-overlap',
    category: 'candidate', bytes: Math.max(4096, 2 * pcmBytes) });
  try {
    const pcm = await file.slice(56, 56 + pcmBytes).arrayBuffer();
    signal?.throwIfAborted();
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', pcm));
    signal?.throwIfAborted();
    if (pcm.byteLength !== pcmBytes || Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') !== manifest.pcmHash)
      invalid('The WAV PCM SHA-256 differs from the render manifest.');
  } finally { hold.release(); }
}

export async function reviewRenderManifest(file, { budget, getCatalog, source, selected, signal, wave } = {}) {
  if (!Number.isSafeInteger(file?.size) || file.size <= 0 || file.size > limits.maxBytes || typeof file.arrayBuffer !== 'function')
    invalid('Choose a JSON manifest up to 256 KiB.');
  signal?.throwIfAborted();
  const storage = workspace(budget);
  try {
    const bytes = await file.arrayBuffer();
    signal?.throwIfAborted();
    if (!(bytes instanceof ArrayBuffer) || bytes.byteLength !== file.size) invalid('The manifest size changed during reading.');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    let m;
    try { m = JSON.parse(text); } catch { invalid('This file is not valid JSON.'); }
    const canonical = canonicalDataText(m, limits);
    if (canonical.text !== text) invalid('Choose the original canonical manifest without duplicate fields or edits.');
    const engines = requirements(m);
    if (wave) await verifyWave(wave, m, canonical.bytes, budget, signal);
    const catalog = await getCatalog();
    signal?.throwIfAborted();
    const issues = [];
    const exactTake = source?.takeId === m.takeId && source?.revision === m.takeRevision && source?.hash === m.sourceCanonicalHash;
    const exactFile = selected?.artifact?.metadata().retained && canonicalDataText(selected.manifest, limits).text === text;
    if (!exactTake) issues.push('Open take ' + m.takeId + ' revision ' + m.takeRevision + ' with source SHA-256 ' + m.sourceCanonicalHash + '.');
    if (catalog?.executionIdentity?.buildId !== m.applicationBuildId) issues.push('Required application build ' + m.applicationBuildId + ' differs from this build.');
    for (const engine of engines) {
      const found = catalog?.state === 'bound-application-engines' && catalog.descriptors.find(d =>
        d.engineId === engine.engineId && d.engineVersion === engine.engineVersion);
      const name = engine.engineId + ' @' + engine.engineVersion;
      if (!found) issues.push('Missing engine ' + name + ' · artifact ' + engine.artifactHash + '.');
      else {
        if (found.artifactHash !== engine.artifactHash) issues.push(name + ' requires artifact ' + engine.artifactHash + '.');
        if (found.parameterSchemaHash !== engine.parameterSchemaHash) issues.push(name + ' requires parameter schema ' + engine.parameterSchemaHash + '.');
      }
    }
    const lines = [
      m.mode + ' · ' + m.frames + ' frames at ' + m.sampleRate + ' Hz · source frame ' + m.timelineZeroSourceFrame + '.',
      'PCM SHA-256 ' + m.pcmHash + '.',
      exactFile ? 'Matches the selected WAV manifest.' : 'Independent manifest. No matching WAV selected.',
      issues.length ? issues.join(' ') : 'Take, build and engine requirements match.',
      wave ? 'The supplied WAV header, embedded manifest and PCM SHA-256 match.' : 'PCM bytes have not been verified.',
      'Read-only comparison. Source asset availability remains unverified.'
    ];
    return Object.freeze({ text: lines.join(' '), matchesSelectedFile: !!exactFile, matchesSource: exactTake, verifiedWave: !!wave, unresolved: Object.freeze(issues) });
  } finally { storage.release(); }
}
