// Whether every version of our own tools that was ever kept in a canvas is known, so that nobody is left with an old one.
//   node test/former.mjs --write   notes down those that are missing (src/canvas/former.json)
import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url'; import path from 'node:path'; import { check, done } from './check.mjs';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), file = path.join(root, 'src/canvas/former.json'), git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 5e7, stdio: ['ignore', 'pipe', 'ignore'] });
/** The same short name as in former.mjs, which only runs once it is built. */
const src = fs.readFileSync(path.join(root, 'src/canvas/former.mjs'), 'utf8'), nameOf = new Function(`return ${/export const nameOf = (.*);\n/.exec(src)[1]}`)();
const TOOLS = { bar: ['pieces/bar.html'], people: ['pieces/people.html'], cursors: ['pieces/cursors.html'], backdrop: ['pieces/backdrop.html'], Board: ['pieces/board.html'], ...Object.fromEntries(['decide', 'duel', 'files', 'jam', 'notes', 'studio', 'timer', 'whiteboard', 'zoom'].map((n) => [{ zoom: 'Deep zoom' }[n] ?? n[0].toUpperCase() + n.slice(1), [`pieces/ready/${n}.html`]])) };
const codeOf = (text) => /^<!-- piece: [^|]+ \| \d+x\d+ -->\n/.test(text) ? text.slice(text.indexOf('\n') + 1) : text;
let there = true; try { git('rev-parse', 'HEAD'); } catch { there = false; }
if (!there) { console.log('no history here to look through'); done(); } else {
  const known = JSON.parse(fs.readFileSync(file, 'utf8')), missing = [];
  for (const [name, [at]] of Object.entries(TOOLS)) {
    const today = nameOf(codeOf(fs.readFileSync(path.join(root, 'src', at), 'utf8'))), was = new Set(git('log', '--format=%h', '--', `src/${at}`).split('\n').filter(Boolean).map((h) => { try { return nameOf(codeOf(git('show', `${h}:./src/${at}`))); } catch { return null; } }).filter((n) => n && n !== today));
    for (const n of was) if (!known[name]?.includes(n)) { missing.push(`${name} ${n}`); (known[name] ??= []).push(n); } if (known[name]?.includes(today)) known[name] = known[name].filter((n) => n !== today);
  }
  if (process.argv.includes('--write')) { fs.writeFileSync(file, JSON.stringify(known, null, 1) + '\n'); console.log(`noted down: ${missing.length ? missing.join(', ') : 'nothing new'}`); }
  else await check('every earlier version of our own tools is known, so canvases that hold one show it as it is today', () => { assert.deepEqual(missing, [], 'run  node test/former.mjs --write'); return `${Object.values(known).flat().length} earlier versions of ${Object.keys(known).length} tools`; });
  done();
}
