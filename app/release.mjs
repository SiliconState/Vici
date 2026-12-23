// Gathers what a release at GitHub holds into dist/release/, under the names that the page at /get leads to.
//   node build.mjs --tiny=all --desktop && node release.mjs
//   gh release create v0.0.3 dist/release/* --title "Vici 0.0.3" --notes-file FILE       (with the number from src/name.mjs)
import { createHash } from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { zip } from './desktop/zip.mjs'; import { NAME, VERSION } from './src/name.mjs'; import { DOWNLOADS, SEALED } from './src/web/downloads.mjs';
const dist = fileURLToPath(new URL('dist', import.meta.url)), to = path.join(dist, 'release'), files = (dir, under = '') => fs.readdirSync(path.join(dir, under), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(dir, path.join(under, e.name)) : [path.join(under, e.name)])).sort();
fs.rmSync(to, { recursive: true, force: true }); fs.mkdirSync(to, { recursive: true });
const short = NAME.toLowerCase(), extension = `${short}-extension.zip`, late = fs.statSync(path.join(dist, 'web/index.html')).mtimeMs - 600_000, gone = [];
const take = (from, name) => { const f = path.join(dist, from, name); if (!fs.existsSync(f) || fs.statSync(f).mtimeMs < late) return gone.push(name); fs.copyFileSync(f, path.join(to, name)); };
// one folder in the zip, so that it can be unpacked anywhere and that folder chosen in Chrome
fs.writeFileSync(path.join(to, extension), zip(files(path.join(dist, 'extension')).map((f) => [`${short}-extension/${f.replaceAll(path.sep, '/')}`, fs.readFileSync(path.join(dist, 'extension', f))])));
for (const [, , , name] of DOWNLOADS) if (name !== extension) take('desktop', name); for (const [, name] of SEALED) take('.', name); take('.', 'licenses.txt');
if (gone.length) { console.error(`Not there, or older than the rest: ${gone.join(', ')}. Run  node build.mjs --tiny=all --desktop`); process.exit(1); }
const other = DOWNLOADS.map(([, , , name, mb]) => [name, fs.statSync(path.join(to, name)).size / 1e6, mb]).filter(([, is, mb]) => Math.abs(is - mb) > 1);
if (other.length) { console.error(`The page with the downloads says otherwise: ${other.map(([name, is, mb]) => `${name} has ${is.toFixed(1)} MB, not ${mb}`).join(', ')}. Correct it in src/web/downloads.mjs, and build again`); process.exit(1); }
const all = fs.readdirSync(to).sort(), home = os.homedir(), told = home.length < 7 ? [] : [...all.map((f) => path.join(to, f)), ...files(path.join(dist, 'extension')).map((f) => path.join(dist, 'extension', f)), path.join(dist, 'home.mjs')].filter((f) => fs.readFileSync(f).includes(home)); // what is in a zip is read where it was before
if (told.length) { console.error(`It says on whose computer it was built: ${told.map((f) => path.relative(dist, f)).join(', ')}. Nothing of that belongs in a release`); process.exit(1); }
fs.writeFileSync(path.join(to, 'SHA256SUMS.txt'), all.map((f) => `${createHash('sha256').update(fs.readFileSync(path.join(to, f))).digest('hex')}  ${f}\n`).join(''));
for (const f of [...all, 'SHA256SUMS.txt']) console.log(`${(fs.statSync(path.join(to, f)).size / 1e6).toFixed(1).padStart(6)} MB  ${f}`); console.log(`${NAME} ${VERSION} is ready in ${path.relative(process.cwd(), to)}`);
