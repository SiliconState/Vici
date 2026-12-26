// A pinned filename, URL or zip entry always uses '/', including on Windows.
// Use native paths only to visit the directory on disk.
import fs from 'node:fs';
import path from 'node:path';

export function files(dir, under = '') {
  return fs.readdirSync(path.join(dir, under), { withFileTypes: true }).flatMap((entry) => {
    const name = path.posix.join(under, entry.name);
    if (entry.isDirectory()) return files(dir, name);
    if (!entry.isFile()) throw Error(`Not a regular file: ${name}`);
    return [name];
  }).sort();
}
