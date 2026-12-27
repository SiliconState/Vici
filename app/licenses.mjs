// What others made is part of every build, and the words of their licences have to travel with it. They do, as licenses.txt.
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { NAME, SOURCE, VERSION } from './src/name.mjs';
const at = (...p) => path.join(path.dirname(fileURLToPath(import.meta.url)), ...p), bar = '='.repeat(78);
const MIT = (who) => `Copyright (c) ${who}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

/** The licence that lies in somebody's package. Where there are two to choose from, the short one. */
function textIn(dir) {
  const all = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|copying)/i.test(f) && fs.statSync(path.join(dir, f)).isFile()), f = all.find((x) => /mit|bsd/i.test(x)) ?? all.find((x) => !/apache|unlicense/i.test(x)) ?? all[0];
  if (!f) throw Error(`There is no licence in ${dir}.`); return fs.readFileSync(path.join(dir, f), 'utf8').replaceAll('\r', '').trim();
}
/** [name, licence, text]: those with the same words stand together. */
function list(parts) {
  const same = new Map(); for (const [name, how, text] of parts) { if (!same.has(text)) same.set(text, { names: [], how }); same.get(text).names.push(name); }
  return [...same].map(([text, { names, how }]) => `${bar}\n${names.join('\n')}\n${how}\n${bar}\n\n${text}\n`).join('\n\n');
}

/** What runs in the page: the packages that package.json names, those they bring, and the typeface. */
export function inPage() {
  const all = Object.entries(JSON.parse(fs.readFileSync(at('package-lock.json'), 'utf8')).packages).filter(([k, v]) => k && !v.dev);
  return [...all.map(([k, v]) => [`${k.slice(k.lastIndexOf('node_modules/') + 13)} ${v.version}`, JSON.parse(fs.readFileSync(at(k, 'package.json'), 'utf8')).license, textIn(at(k))]), ['Geist and Geist Mono', 'SIL Open Font License 1.1', fs.readFileSync(at('src/canvas/fonts/OFL.txt'), 'utf8').replaceAll('\r', '').trim()]];
}
/** What the sealed machine is made of, on each of its systems. */
export function inTiny(targets) {
  const found = new Map();
  for (const target of targets) {
    const { packages, resolve } = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--filter-platform', target], { cwd: at('tiny'), encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'inherit'] })), byId = new Map(packages.map((p) => [p.id, p])), nodes = new Map(resolve.nodes.map((n) => [n.id, n])), seen = new Set(), next = [resolve.root];
    for (const id of next) { if (seen.has(id)) continue; seen.add(id); const p = byId.get(id); if (p.targets.some((t) => t.kind.includes('proc-macro'))) continue; /* that only helps to build it */ if (id !== resolve.root) found.set(`${p.name} ${p.version}`, [p.license, textIn(path.dirname(p.manifest_path))]); next.push(...nodes.get(id).deps.filter((d) => d.dep_kinds.some((k) => k.kind === null)).map((d) => d.pkg)); }
  }
  return [...[...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, [how, text]]) => [name, how, text]), ['The Rust standard library', 'MIT OR Apache-2.0', MIT('The Rust Project Contributors')], ['musl libc', 'MIT', MIT('2005-2020 Rich Felker, et al.')]];
}
/** The sign-in helper is bundled into home.mjs as well as the desktop executables. */
export const inProgram = (runtime = []) => [
  ['Wasm Spindle (signin.mjs)', 'MIT', fs.readFileSync(at('vendor/wasm-spindle/licenses/Spindle.txt'), 'utf8').trim()],
  ...runtime,
];
export const inNode = (version, text) => [[`Node.js ${version}, and what is in it`, 'MIT and others', text.replaceAll('\r', '').trim()]];

/** The whole file. `parts`: [what it is about, its list]. */
export const licenses = (parts, more = '', webTest = false) => `${NAME} ${VERSION} — Apache License, Version 2.0 (Apache-2.0)
${webTest ? 'Unreleased web test. The following links describe the previous release, not this build.\nPrevious release' : 'Release'} source: ${SOURCE}/tree/v${VERSION}
Build instructions: ${SOURCE}/blob/v${VERSION}/docs/develop.md

${fs.readFileSync(at('..', 'LICENSE'), 'utf8')}
${bar}
${NAME} ${VERSION} is built with the work of others. Here they are, with the words of their licences.\n${more && `\n${more}\n`}\n\n${parts.map(([what, l]) => `${what.toUpperCase()}\n\n${list(l)}`).join('\n\n')}`;
