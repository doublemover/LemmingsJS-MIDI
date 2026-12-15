import { createHash } from 'node:crypto';
import { open, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const db = peak => peak > 0 ? 20 * Math.log10(peak) : null;
const maximumBytes = 256 * 1048576;
const unsupported = () => { throw new Error('Use an unmodified stereo float32 workstation WAV with a complete source manifest.'); };

export function inspectExport(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 66 || bytes.length > maximumBytes) unsupported();
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u32 = at => view.getUint32(at,true), u16 = at => view.getUint16(at,true);
  const tag = at => String.fromCharCode(...bytes.subarray(at,at+4));
  const rate = u32(24), frames = u32(44), offset = 56 + u32(52);
  if (tag(0) !== 'RIFF' || u32(4)+8 !== bytes.length || tag(8) !== 'WAVE' || tag(12) !== 'fmt ' || u32(16) !== 16 ||
      u16(20) !== 3 || u16(22) !== 2 || ![44100,48000,96000].includes(rate) || u32(28) !== rate*8 || u16(32) !== 8 || u16(34) !== 32 ||
      tag(36) !== 'fact' || u32(40) !== 4 || !frames || tag(48) !== 'data' || u32(52) !== frames*8 || offset+8 > bytes.length ||
      tag(offset) !== 'lmjs' || u32(offset+4) > 4*1048576 || offset+8+u32(offset+4)+(u32(offset+4)%2) !== bytes.length) unsupported();
  const metadata = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(offset+8,offset+8+u32(offset+4))));
  const pcm = bytes.subarray(56,offset), pcmHash = sha(pcm);
  if (metadata?.pcmHash !== pcmHash || metadata.frames !== frames || metadata.sampleRate !== rate || metadata.channels !== 2 ||
      typeof metadata.schema !== 'string' || metadata.schema.length > 128 || typeof metadata.tap !== 'string' || metadata.tap.length > 256) unsupported();
  let peak = 0, square = 0, clipped = 0;
  for (let index=56;index<offset;index+=4) {
    const value = view.getFloat32(index,true);
    if (!Number.isFinite(value)) throw new Error('Nonfinite PCM in export');
    peak = Math.max(peak, Math.abs(value)); square += value*value; if (Math.abs(value) >= 1) clipped++;
  }
  const rms = Math.sqrt(square/(frames*2));
  const hashes = Object.fromEntries(['applicationBuildId','intentHash','sourceCanonicalHash','definitionHash']
    .filter(key => typeof metadata[key] === 'string' && /^[a-f0-9]{64}$/.test(metadata[key])).map(key=>[key,metadata[key]]));
  return { pcm, result: { schema:'export-levels/v1', source: { schema:metadata.schema, tap:metadata.tap, ...hashes, fileHash:sha(bytes), pcmHash },
    sampleRate:rate, frames, channels:2, samplePeak:peak, samplePeakDbfs:db(peak), rms, rmsDbfs:db(rms), crestFactorDb:peak ? db(peak/rms) : null,
    atOrAboveFullScale:clipped, acousticReceipt:false } };
}

export function readR128Summary(stderr) {
  const text = stderr.slice(stderr.lastIndexOf('Summary:'));
  const field = label => {
    const token = text.split(label)[1]?.trim().split(/\s+/)[0];
    if (token === '-inf') return null;
    if (!token || !Number.isFinite(Number(token))) throw new Error('Missing FFmpeg EBU R128 field ' + label);
    return Number(token);
  };
  const integrated = field('I:'), truePeakDbtp = field('Peak:');
  return { integratedLufs: integrated > -70 ? integrated : null, loudnessRangeLu: field('LRA:'), truePeakDbtp,
    atOrAboveTruePeakFullScale: truePeakDbtp == null ? null : truePeakDbtp >= 0,
    scope: 'FFmpeg ebur128 summary, 0.1 dB display precision. Gated silence and unavailable values use null. Digital estimate only.' };
}

async function run() {
  const options = {};
  for (const argument of process.argv.slice(2)) {
    const match = /^--(name|input|out|ffmpeg)=(.+)$/.exec(argument);
    if (!match || options[match[1]]) unsupported();
    options[match[1]] = match[2];
  }
  if (!options.input) throw new Error('Use --input=FILE.wav with optional --out=REPORT.json and --ffmpeg=EXECUTABLE');
  const file = await open(options.input,'r');
  let bytes;
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > maximumBytes) unsupported();
    bytes = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes,offset,bytes.length-offset,offset);
      if (!bytesRead) unsupported();
      offset += bytesRead;
    }
    if ((await file.stat()).size !== bytes.length) unsupported();
  } finally { await file.close(); }
  const { pcm, result } = inspectExport(bytes);
  result.agent = options.name ?? null;
  result.r128 = null;
  if (options.ffmpeg) {
    const invoke = (args, input) => {
      const process = spawnSync(options.ffmpeg,args,{ input, encoding:'utf8', maxBuffer:1048576, timeout:120000, windowsHide:true });
      if (process.error || process.status !== 0) throw new Error('FFmpeg measurement failed. ' + (process.error?.message || process.stderr.slice(-256)));
      return process;
    };
    const version = invoke(['-version']).stdout.split(/\r?\n/)[0];
    const response = invoke(['-hide_banner','-nostats','-loglevel','info','-f','f32le','-ar',String(result.sampleRate),'-ac','2','-i','pipe:0',
      '-af','ebur128=peak=true:framelog=verbose','-f','null','-'],pcm);
    result.r128 = { ...readR128Summary(response.stderr), version };
  }
  const json = JSON.stringify(result,null,2) + '\n';
  if (options.out) await writeFile(options.out,json,{flag:'wx'}); else process.stdout.write(json);
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await run();
