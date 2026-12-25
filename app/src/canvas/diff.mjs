// What an answer of a model changes in the tools that are there: worked out for reading, not for a machine. Each place by itself, with what stands around it, the very words that
// differ, and which side of the tool it belongs to. Small enough to be kept with the trail (trail.mjs), where it is shown (shown.mjs).
import { changes } from '../core/lines.mjs'; import { edited } from './guide.mjs';
/** How many lines around a change go along; how much of a line goes along beside the words that differ in it; and how much there may be in all. */
const AROUND = 1, BESIDE = 24, MOST = 30_000;
const letters = (s) => s.replace(/\s+/g, '').length;

/** Two texts, each as a list of what both have and what only this one has, by turns: it always begins with what both have, be it nothing. Null when they have so little in common that it is not worth pointing at. */
export function between(old, now) {
  const [a, b] = [old, now].map((s) => s.match(/\s+|[\p{L}\p{M}\p{N}_$]+|[^\s\p{L}\p{M}\p{N}_$]/gu) ?? []), all = changes(a, b), x = [''], y = ['']; let at = 0, both = 0;
  // Between two changes a bracket or a blank that happens to be the same only makes the line restless: it goes with them.
  const near = []; for (const c of all) { const last = near.at(-1); if (last && !/[\p{L}\p{N}]/u.test(a.slice(last[1], c[0]).join(''))) { last[1] = c[1]; last[3] = c[3]; } else near.push([...c]); }
  for (const [p, q, r, s] of near) { const same = a.slice(at, p).join(''); both += letters(same); x[x.length - 1] += same; y[y.length - 1] += same; x.push(a.slice(p, q).join(''), ''); y.push(b.slice(r, s).join(''), ''); at = q; }
  const rest = a.slice(at).join(''); both += letters(rest); x[x.length - 1] += rest; y[y.length - 1] += rest; return both < Math.max(letters(old), letters(now)) * 0.35 ? null : [x, y];
}
/** Such a list by its lines, each beginning with what both have. */
function byLine(list) { const out = [['']]; list.forEach((s, i) => { s.split('\n').forEach((t, n) => { if (n) out.push(['']); const l = out.at(-1), own = i % 2; if (l.length % 2 !== own) l[l.length - 1] += t; else if (t) l.push(t); }); }); return out; }
/** A long line with a word changed in it: how it begins, for that says what it is about, then that word, and some of what stands beside it. */
function short(l) {
  if (l.length < 2 || l.join('').length < 90) return l; const last = l.length - 1, from = (s) => s.slice(0, BESIDE).replace(/(?<=\s)\S*$/, ''), to = (s) => s.slice(-BESIDE).replace(/^\S*(?=\s)/, '');
  return l.map((s, i) => { if (i % 2 || s.length <= BESIDE * 2 + 4) return s; return `${i ? from(s) : /^\s*\S{1,20}(?=\s)|/.exec(s)[0] + ' '}…${i < last ? to(s) : ''}`; });
}
const lead = (s) => /^[ \t]*/.exec(s)[0].length;
/** The lines that go and those that come, as rows: ['-', what both have, what only it has, …]. */
function rows(old, now) {
  const list = old.length && now.length ? between(old.join('\n'), now.join('\n')) : null, [x, y] = list ? list.map(byLine) : [old.map((l) => [l]), now.map((l) => [l])]; return [...x.map((l) => ['-', ...l]), ...y.map((l) => ['+', ...l])];
}
/** Which side of a tool line `n` belongs to, or what stands in it at `col`: 'look', 'work', or 'page' for what is on it. */
export function sideOf(lines, n, col = Infinity) {
  let side = 'page'; for (let i = 0; i <= n && i < lines.length; i++) for (const { index, 1: shut, 2: what } of lines[i].matchAll(/<(\/?)(style|script)\b/gi)) { const is = what.toLowerCase() === 'style' ? 'look' : 'work'; if (i === n && index >= col) break; if (shut ? side === is && (i < n || col < Infinity) : side === 'page') side = shut ? 'page' : is; } return side;
}
/** The places where two versions differ: [{ line, side, rows }], and `more` where not all of the rows are there. A row is a line that both have (' '), that goes ('-') or comes ('+'), or how many are left out (['…', n]). `one`: they belong together, however far apart. */
export function places(was, now, one = false) {
  const a = was.split('\n'), b = now.split('\n'), groups = []; for (const c of changes(a, b)) { const g = groups.at(-1); if (g && (one || c[0] - g.at(-1)[1] <= AROUND * 2)) g.push(c); else groups.push([c]); }
  return groups.map((g) => {
    const out = []; let at = Math.max(0, g[0][0] - AROUND); const same = (to) => { const n = to - at; if (n > AROUND * 2 + 1) out.push(...a.slice(at, at + AROUND).map((l) => [' ', l]), ['…', n - AROUND * 2], ...a.slice(to - AROUND, to).map((l) => [' ', l])); else out.push(...a.slice(at, to).map((l) => [' ', l])); at = to; };
    for (const [p, q, r, s] of g) { same(p); out.push(...rows(a.slice(p, q), b.slice(r, s))); at = q; } same(Math.min(a.length, at + AROUND));
    const blank = (r) => r[0] === ' ' && !r[1].trim(); while (out.length && blank(out[0])) out.shift(); while (out.length && blank(out.at(-1))) out.pop();
    const text = out.filter((r) => r[0] !== '…' && r.slice(1).join('').trim()), in_ = Math.min(...text.map((r) => lead(r.slice(1).join('')))), first = g[0];
    let col = 0; if (first[1] > first[0] && first[3] > first[2]) while (col < a[first[0]].length && a[first[0]][col] === b[first[2]][col]) col++; else col = Infinity;
    // What all of it is set in by says nothing here, and there is little room.
    return { line: first[2] + 1, side: first[3] > first[2] ? sideOf(b, first[2], col) : sideOf(a, first[0], col), rows: out.map((r) => { if (r[0] === '…') return r; const [sign, ...l] = r; let cut = in_; const less = l.map((s) => { const n = Math.min(cut, lead(s)); cut = n === s.length ? cut - n : 0; return s.slice(n); }); return [sign, ...(sign === ' ' ? [less[0].length > 200 ? `${less[0].slice(0, 200)}…` : less[0]] : short(less))]; }) };
  });
}
/** A place, or as much of it as there is room for: `more` says how many of its lines are missing then. Null when that would be next to nothing. */
function fit(p, room) { if (JSON.stringify(p).length <= room) return p; if (room < 600) return null; let n = 0; for (let size = 100; n < p.rows.length && (size += JSON.stringify(p.rows[n]).length + 1) <= room; n++); return n ? { ...p, rows: p.rows.slice(0, n), more: p.rows.length - n } : null; }
const count = (list, sign) => list.reduce((n, p) => n + p.rows.filter((r) => r[0] === sign).length, 0);

/** An answer (see readAnswer in guide.mjs) held against what is there: [{ name, lines }] for what is new, or written `anew`, and [{ name, add, cut, places, left }] for what changes. `was` gives the code that a
 * tool has now, by its name and what is written for it, or nothing. `codes`: what has been written so far, by the names in small letters; what this answer writes is put in there. `left`: how many places there was no room for.
 * `live`: it is still being written. What is missing from a tool then has not gone, it has not come yet. */
export function compared({ edits, pieces }, was = () => null, codes = new Map(), live = false) {
  const out = [], key = (name) => (name ?? '').trim().toLowerCase(); let room = MOST;
  const put = (name, list) => { let x = out.find((o) => o.places && key(o.name) === key(name)); if (!x) out.push(x = { name, add: 0, cut: 0, places: [], left: 0 }); x.add += count(list, '+'); x.cut += count(list, '-'); for (const p of list) { const q = fit(p, room); if (!q) { x.left++; continue; } room -= JSON.stringify(q).length; x.places.push(q); } };
  for (const r of [...edits, ...pieces].sort((a, b) => a.at - b.at)) {
    let old = codes.get(key(r.name)) ?? was(r.name, r.code);
    if ('old' in r) { let next = old == null ? null : edited(old, [r]); if (next === null && old !== was(r.name)) { old = was(r.name); next = old == null ? null : edited(old, [r]); } /* it goes on from the tool itself, and not from the last try */ if (next === null) put(r.name, places(r.old, r.now, true).map((p) => ({ ...p, line: null, side: null }))); else { put(r.name, places(old, next, true)); codes.set(key(r.name), next); } continue; }
    const lines = r.code.trim().split('\n').length; if (live) { out.push({ name: r.name, lines }); continue; } const a = old == null ? [] : old.trim().split('\n'), gone = old == null ? 0 : changes(a, r.code.trim().split('\n')).reduce((n, [p, q]) => n + q - p, 0); codes.set(key(r.name), r.code);
    if (old == null) out.push({ name: r.name, lines }); else if (a.length > 12 && gone > a.length * 0.75) out.push({ name: r.name, lines, anew: true }); /* hardly a line is left of what it was: then one reads it as it is now */ else { const above = /^\s*/.exec(r.code)[0].split('\n').length - 1; put(r.name, places(old.trim(), r.code.trim()).map((p) => ({ ...p, line: p.line + above }))); }
  }
  return out;
}
