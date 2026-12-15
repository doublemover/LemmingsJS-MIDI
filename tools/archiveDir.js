import AdmZip from 'adm-zip';
import { pack } from 'tar-fs';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

export async function archiveDir(dir, format, { spawnSync: run = spawnSync } = {}) {
  const base = path.basename(dir);
  const cwd = path.dirname(dir);
  format = format.toLowerCase();
  if (format === 'zip') {
    const zip = new AdmZip();
    zip.addLocalFolder(dir, base);
    zip.writeZip(`${dir}.zip`);
  } else if (format === 'tar' || format === 'tgz' || format === 'tar.gz') {
    await pipeline(pack(cwd, { entries: [base] }), createGzip(), fs.createWriteStream(`${dir}.tar.gz`));
  } else if (format === 'rar') {
    const res = run('rar', ['a', `${base}.rar`, base], { cwd, stdio: 'inherit' });
    if (res.error || res.status !== 0) {
      throw new Error('rar command failed');
    }
  } else {
    throw new Error(`Unsupported archive format ${format}`);
  }
}
