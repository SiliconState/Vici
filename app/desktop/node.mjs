// The official Node programs that the downloads are made from. They are fetched once, and only the very files written down here are taken.
import { createHash } from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import { gunzipSync } from 'node:zlib';

export const version = 'v22.22.1';
const FROM = `https://nodejs.org/dist/${version}/`, SUMS = { // its SHASUMS256.txt says the same
  'linux-x64': '07c8aafa60644fb81adefa1ee7da860eb1920851ffdc9a37020ab0be47fbc10e',
  'linux-arm64': '1d1690e9aba47e887a275abc6d8f7317e571a0700deaef493f768377e99155f5',
  'win-x64': '923a41f268ab49ede2e3363fbdd9e790609e385c6f3ca880b4ee9a56a8133e5a',
  'darwin-arm64': '679ad4966339e4ef4900f57996714864e4211b898825bb840c3086c419fbcef2',
  'darwin-x64': '07b13722d558790fca20bb1ecf61bde24b7a4863111f7be77fc57251a407359a',
};

/** What Node is made of asks to be named wherever it goes. Its list lies beside its source. */
export async function nodeLicense(dir) {
  const file = path.join(dir, `LICENSE-${version}`), url = `https://raw.githubusercontent.com/nodejs/node/${version}/LICENSE`; if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  const r = await fetch(url).catch((e) => { throw Error(`${url} cannot be reached (${e.cause?.code ?? e.message}).`); }), text = await r.text(); if (!r.ok || createHash('sha256').update(text).digest('hex') !== 'c738ae413cf561f174e34f6961f8ca458aae2369a73640dda6234c629b98bcc4') throw Error(`${url} is not the file that is written down.`);
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, text); return text;
}

/** One file out of a tar archive. */
export function pick(tar, name) {
  for (let i = 0; i + 512 <= tar.length;) {
    const text = (a, b) => tar.toString('latin1', i + a, i + b).replace(/\0.*$/s, ''), size = parseInt(text(124, 136), 8) || 0;
    if ((text(345, 500) && text(345, 500) + '/') + text(0, 100) === name) return tar.subarray(i + 512, i + 512 + size);
    i += 512 + Math.ceil(size / 512) * 512;
  }
  throw Error(`There is no ${name} in the archive.`);
}

/** Where the program for a system is: `dir`/node-<version>-<system>/. */
export async function nodeFor(dir, system) {
  const name = `node-${version}-${system}`, win = system.startsWith('win'), file = path.join(dir, name, win ? 'node.exe' : 'bin/node'); if (fs.existsSync(file)) return file;
  const url = FROM + (win ? `${system}/node.exe` : `${name}.tar.gz`), r = await fetch(url).catch((e) => { throw Error(`${url} cannot be reached (${e.cause?.code ?? e.message}).`); }); if (!r.ok) throw Error(`${url} answers ${r.status}.`);
  const bytes = Buffer.from(await r.arrayBuffer()), sum = createHash('sha256').update(bytes).digest('hex'); if (sum !== SUMS[system]) throw Error(`${url} is not the file that is written down.`);
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.part', win ? bytes : pick(gunzipSync(bytes), `${name}/bin/node`), { mode: 0o755 }); fs.renameSync(file + '.part', file); console.log(`Fetched ${url}`); return file;
}
