// The guides say what is there: their links lead somewhere, every name in them exists, and nothing a tool can call is left out.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { parser } from '@lezer/javascript'; import { check, done } from './check.mjs'; import { options } from '../dist/home.mjs'; import { DOWNLOADS, SEALED } from '../src/web/downloads.mjs'; import { NAME, SITE, SOURCE, VERSION } from '../src/name.mjs'; import { PROVIDERS } from '../src/models/providers.mjs';
const root = fileURLToPath(new URL('../..', import.meta.url)), read = (f) => fs.readFileSync(path.join(root, f), 'utf8'), guides = fs.readdirSync(path.join(root, 'docs')).filter((f) => f.endsWith('.md')).map((f) => 'docs/' + f), all = ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md', 'app/README.md', 'app/tiny/README.md', ...guides], bare = (t) => t.replace(/```[\s\S]*?```/g, '');
/** The name that GitHub gives a heading in a link. */
const slug = (h) => h.trim().toLowerCase().replace(/<[^>]*>/g, '').replace(/[`*]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-'), headings = (f) => new Set([...bare(read(f)).matchAll(/^#+ (.+)$/gm)].map((m) => slug(m[1])));

await check('every link in the guides leads somewhere, and every picture is there', () => {
  let n = 0; for (const f of all) for (const m of bare(read(f)).matchAll(/\]\(([^)\s]+)\)|(?:href|src|srcset)="([^"]+)"/g)) {
    const to = m[1] ?? m[2]; n++; if (/^https?:/.test(to)) { const own = to.startsWith(`${SOURCE}/blob/main/`) ? to.slice(`${SOURCE}/blob/main/`.length) : null; if (own) assert(fs.existsSync(path.join(root, own.split('#')[0])), `${f}: ${to}`); continue; }
    const [file, at] = to.split('#'), where = file ? path.normalize(path.join(path.dirname(f), file)) : f; assert(fs.existsSync(path.join(root, where)), `${f}: ${to} is not there`); if (at) assert(headings(where).has(at), `${f}: ${where} has no heading “${at}”`);
  } return `${n} links in ${all.length} files`;
});
await check('no guide is an orphan, and no picture either', () => {
  const index = read('docs/README.md'); for (const f of guides) if (f !== 'docs/README.md') assert(index.includes(`(${path.basename(f)})`), `the index does not name ${f}`); const text = all.map(read).join(); for (const p of fs.readdirSync(path.join(root, 'docs/images'))) assert(text.includes(p), `nobody shows ${p}`);
});
await check('what a tool can call is in the guide, all of it and nothing else', () => {
  const guide = read('docs/tools.md'), code = read('app/src/canvas/runtime.js'), tree = parser.parse(code), text = (n) => code.slice(n.from, n.to), made = { space: new Set(), piece: new Set() };
  tree.iterate({ enter: (n) => {
    if (n.name === 'VariableDefinition' && text(n) in made) { const o = n.node.nextSibling?.nextSibling; if (o?.name === 'ObjectExpression') for (const p of o.getChildren('Property')) made[text(n)].add(text(p.getChild('PropertyDefinition') ?? p.firstChild)); }
    if (n.name === 'CallExpression') { const m = /^Object\.defineProperty\((space|piece), '(\w+)'/.exec(text(n)), all = /^Object\.assign\((space|piece), \{/.exec(text(n)); if (m) made[m[1]].add(m[2]); if (all) for (const p of n.node.getChild('ArgList').getChild('ObjectExpression').getChildren('Property')) made[all[1]].add(text(p.getChild('PropertyDefinition') ?? p.firstChild)); }
  } });
  for (const [name, there] of Object.entries(made)) { const told = new Set([...guide.matchAll(new RegExp(`\\b${name}\\.(\\w+)`, 'g'))].map((m) => m[1])); assert(there.size > 4, name); assert.deepEqual([...there].filter((w) => !told.has(w)), [], `${name}: not in the guide`); assert.deepEqual([...told].filter((w) => !there.has(w)), [], `${name}: in the guide, and not there`); } return `${made.space.size} of space and ${made.piece.size} of piece`;
});
await check('every operation a tool sends has a handler in the canvas, and vice versa', () => {
  const sent = new Set(), handled = new Set();
  for (const file of ['runtime.js', 'frame.mjs']) {
    const code = read('app/src/canvas/' + file), text = (n) => code.slice(n.from, n.to);
    const operation = (n) => { assert.equal(n?.name, 'String', `${file}: expected a literal operation`); return text(n).slice(1, -1); };
    parser.parse(code).iterate({ enter({ node: n }) {
      if (file === 'frame.mjs') {
        if (n.name === 'SwitchStatement' && text(n.getChild('ParenthesizedExpression').firstChild.nextSibling) === 'm.do') {
          for (const label of n.getChild('SwitchBody').getChildren('CaseLabel')) handled.add(operation(label.getChild('String')));
        }
      } else if (n.name === 'CallExpression') {
        const fn = text(n.firstChild);
        if (fn !== 'call' && fn !== 'send' && fn !== 'post') return;
        const arg = n.getChild('ArgList').firstChild.nextSibling;
        if (fn === 'call') return void sent.add(operation(arg));
        const op = arg.getChildren('Property').find((p) => text(p.firstChild) === 'do')?.lastChild;
        if (op && text(op) !== 'what') sent.add(operation(op)); // call(what, ...) forwards its first argument
      }
    } });
  }
  assert(sent.has('set') && sent.has('type'));
  assert.deepEqual(sent, handled);
  return `${sent.size} operations`;
});
await check('the colours, the options and the files that the guides name are real', () => {
  const theme = read('app/src/canvas/theme.mjs') + read('app/src/canvas/runtime.js') + read('app/src/canvas/look.mjs'); for (const [, v] of read('docs/tools.md').matchAll(/`--([\w-]+)`/g)) assert(new RegExp(`['"\`{ ,.]-{0,2}${v}['"\`:, ]`).test(theme), `--${v}`);
  for (const [, o, v] of read('docs/machines.md').matchAll(/^\| `(--[a-z-]+)( [A-Z]+)?`/gm)) options([o, ...(v || o === '--cert' ? [{ '--port': '4800', '--url': 'https://canvas.example.com', '--site': 'https://canvas.example.com', '--model': 'dext' }[o] ?? 'x'] : [])]);
  const files = new Set([...DOWNLOADS.map((d) => d[3]), ...SEALED.map((s) => s[1]), 'SHA256SUMS.txt', 'licenses.txt']), short = NAME.toLowerCase(); for (const f of all) for (const [w] of read(f).matchAll(new RegExp(`\\b(${short}-(windows|macos|linux|extension)[\\w.-]*|holder-linux-\\w+)`, 'g'))) assert(files.has(w.replace(/[.,]$/, '')) || w === `${short}-extension`, `${f}: ${w}`);
  const listed = PROVIDERS.map((p) => p.name).filter((n) => !read('docs/models.md').includes(n)); assert.deepEqual(listed, [], 'providers that the guide does not name');
  assert(read('CHANGELOG.md').includes(`## ${VERSION} `), 'this version is not in the changelog'); for (const f of ['README.md', 'docs/start.md']) assert(read(f).includes(SITE), `${f} does not say where it is`);
});
await check('downloads link to release source and notices, not the web build’s notices', () => {
  const page = read('app/dist/web/get/index.html');
  assert(page.includes(`href="${SOURCE}/tree/v${VERSION}"`));
  assert(page.includes(`href="${SOURCE}/releases/latest/download/licenses.txt"`));
});
await check('a web test build distinguishes itself from the release whose source it links to', () => {
  const notices = read('app/dist/web/licenses.txt');
  if (process.env.WEB_TEST === '1') assert(notices.includes('Unreleased web test'));
  if (notices.includes('Unreleased web test')) {
    assert(notices.includes(`Previous release source: ${SOURCE}/tree/v${VERSION}`));
    assert(!read('app/dist/web/get/index.html').includes('Unreleased web test'));
  }
});
await check('the release names the same version, licence and matching source across builds', () => {
  const license = 'Apache-2.0', text = read('LICENSE'), source = `${SOURCE}/tree/v${VERSION}`;
  assert.match(text, /^\s*Apache License\s+Version 2\.0, January 2004/);
  assert(text.includes('END OF TERMS AND CONDITIONS'));
  for (const guide of ['README.md', 'CONTRIBUTING.md']) assert(read(guide).includes(`(${license})`), guide);
  const lock = JSON.parse(read('app/package-lock.json'));
  assert.equal(lock.version, VERSION);
  for (const pkg of [JSON.parse(read('app/package.json')), lock.packages['']]) {
    assert.equal(pkg.version, VERSION);
    assert.equal(pkg.license, license);
  }
  assert(read('app/tiny/Cargo.toml').includes(`license = "${license}"`));
  for (const file of ['web/licenses.txt', 'extension/licenses.txt', 'licenses.txt']) {
    if (file === 'licenses.txt' && !fs.existsSync(path.join(root, 'app/dist', file))) continue;
    const notices = read('app/dist/' + file);
    assert(notices.startsWith(`${NAME} ${VERSION} — Apache License, Version 2.0 (${license})\n`), file);
    for (const value of [text, source]) assert(notices.includes(value), file);
    if (file === 'licenses.txt') assert(notices.includes(read('app/vendor/wasm-spindle/licenses/Spindle.txt').trim()), file);
  }
});
await check('every copy names the work of others in it', () => {
  const need = Object.keys(JSON.parse(read('app/package.json')).dependencies); for (const at of ['web', 'extension']) { const t = read(`app/dist/${at}/licenses.txt`); assert(t.includes(SOURCE)); for (const n of [...need, 'Geist', 'SIL Open Font License']) assert(t.includes(n), `${at}: ${n}`); }
  if (fs.existsSync(path.join(root, 'app/dist/licenses.txt'))) { const t = read('app/dist/licenses.txt'); assert(t.includes(SOURCE)); for (const n of [...need, 'Geist', 'Node.js v22', 'curve25519-dalek', 'mio ', 'musl', 'Rust standard library']) assert(t.includes(n), n); assert.doesNotMatch(t, /\nundefined\n/); }
});
done();
