// Comparing two texts by their lines, and bringing together what two people wrote: tried with many texts that nobody thought of.
import { mergeReply, reverses } from '../src/canvas/conflicts.mjs';
import assert from 'node:assert/strict'; import { changes, join } from '../src/core/lines.mjs'; import { between, compared, places, sideOf } from '../src/canvas/diff.mjs'; import { readAnswer } from '../src/canvas/guide.mjs'; import { coloured } from '../src/canvas/shown.mjs'; import { check, done } from './check.mjs';
let seed = 7; const dice = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; }, text = (n, kinds) => Array.from({ length: dice(n) }, () => 'abcdefgh'[dice(kinds)]);
const apply = (a, b, list) => { const out = []; let at = 0; for (const [p, q, r, s] of list) { out.push(...a.slice(at, p), ...b.slice(r, s)); at = q; } return [...out, ...a.slice(at)]; };
const edit = (a) => { const b = [...a]; for (let i = dice(3) + 1; i--;) { const at = dice(b.length + 1); if (dice(2)) b.splice(at, dice(3)); else b.splice(at, 0, `new ${dice(9)}`); } return b; };

await check('the differences lead from one text to the other, whatever is in them', () => { for (let i = 0; i < 20_000; i++) { const a = text(9, 4), b = dice(2) ? text(9, 4) : edit(a), list = changes(a, b); assert.deepEqual(apply(a, b, list), b, JSON.stringify([a, b])); for (let k = 1; k < list.length; k++) assert(list[k][0] > list[k - 1][1], 'two that touch are one'); } });
await check('what nobody changed is never called a change', () => { assert.deepEqual(changes(['a', 'b'], ['a', 'b']), []); assert.deepEqual(changes(['a', 'b', 'c'], ['a', 'c']), [[1, 2, 1, 1]]); assert.deepEqual(changes(['a', 'c'], ['a', 'b', 'c']), [[1, 1, 1, 2]]); });
await check('two people in different places: both have their way, whoever is first', () => {
  const was = 'one\ntwo\nthree\nfour\nfive'; assert.equal(join(was, 'ONE\ntwo\nthree\nfour\nfive', 'one\ntwo\nthree\nfour\nFIVE'), 'ONE\ntwo\nthree\nfour\nFIVE'); assert.equal(join(was, 'one\nthree\nfour\nfive', 'one\ntwo\nthree\nfour\nfive\nsix'), 'one\nthree\nfour\nfive\nsix');
  for (let i = 0; i < 20_000; i++) { const a = text(12, 8), x = edit(a), y = edit(a), s = (l) => l.join('\n'), one = join(s(a), s(x), s(y)), two = join(s(a), s(y), s(x)); assert.equal(one, two, JSON.stringify([a, x, y])); const mine = join(s(a), s(x), s(y), true); assert.equal(typeof mine, 'string'); if (one !== null) assert.equal(mine, one, 'nothing clashes, so nobody comes first'); }
});
await check('nobody else changed it, or both did the same: nothing to settle', () => { for (let i = 0; i < 5000; i++) { const a = text(9, 5).join('\n'), x = edit(a.split('\n')).join('\n'); assert.equal(join(a, x, a), x); assert.equal(join(a, a, x), x); assert.equal(join(a, x, x), x); } });
await check('the same place, not alike: that is for a person to settle', () => { assert.equal(join('a\nb\nc', 'a\nB\nc', 'a\nX\nc'), null); assert.equal(join('a\nb\nc', 'a\nc', 'a\nX\nc'), null); assert.equal(join('a\nc', 'a\n1\nc', 'a\n2\nc'), null); });
await check('settled: only the place where both were, the rest of both stays', () => { const was = 'a\nb\nc\nd\ne'; assert.equal(join(was, 'a\nMINE\nc\nd\ne', 'a\nTHEIRS\nc\nd\nE', true), 'a\nMINE\nc\nd\nE'); assert.equal(join(was, 'a\nTHEIRS\nc\nd\nE', 'a\nMINE\nc\nd\ne', true), 'a\nTHEIRS\nc\nd\nE'); assert.equal(join(was, 'a\ne', 'a\nb\nC\nd\ne', true), 'a\ne'); });
await check('a very long text takes no time worth mentioning', () => { const a = Array.from({ length: 60_000 }, (_, i) => `line ${i}`), b = [...a]; b[30_000] = 'other'; const t = performance.now(); assert.deepEqual(changes(a, b), [[30_000, 30_001, 30_000, 30_001]]); assert(changes(a, a.toReversed()).length >= 1); assert(performance.now() - t < 500); });
await check('the words that differ between two lines: together they are both lines again, and nothing that both have is marked', () => {
  for (let i = 0; i < 5000; i++) { const w = () => Array.from({ length: dice(12) + 1 }, () => ['width', ': ', '32px', '; ', '{', '}', ' ', 'gray', '\n'][dice(9)]), a = w(), b = dice(3) ? edit(a) : w(), [x, y] = [a.join(''), b.join('')], is = between(x, y); if (!is) continue; assert.equal(is[0].join(''), x); assert.equal(is[1].join(''), y); assert.deepEqual(is[0].filter((_, n) => !(n % 2)), is[1].filter((_, n) => !(n % 2)), JSON.stringify([x, y])); }
  assert.deepEqual(between('a { color: gray; }', 'a { color: green; }'), [['a { color: ', 'gray', '; }'], ['a { color: ', 'green', '; }']]); assert.equal(between('one two three', 'something else'), null, 'hardly anything in common: no word is pointed at');
});
await check('every place in which two versions differ is shown once, with the line it is in now', () => {
  for (let i = 0; i < 5000; i++) { const a = text(30, 8), b = edit(a), list = places(a.join('\n'), b.join('\n')), of = (sign) => list.flatMap((p) => p.rows.filter((r) => r[0] === sign).map((r) => r.slice(1).join(''))), all = changes(a.length ? a : [''], b.length ? b : ['']); assert.deepEqual(of('-'), all.flatMap(([p, q]) => (a.length ? a : ['']).slice(p, q)), JSON.stringify([a, b])); assert.deepEqual(of('+'), all.flatMap(([, , p, q]) => (b.length ? b : ['']).slice(p, q))); }
  const was = Array.from({ length: 40 }, (_, n) => `line ${n}`), now = [...was]; now[3] = 'three'; now.splice(30, 0, 'new'); assert.deepEqual(places(was.join('\n'), now.join('\n')).map((p) => [p.line, p.rows]), [[4, [[' ', 'line 2'], ['-', 'line 3'], ['+', 'three'], [' ', 'line 4']]], [31, [[' ', 'line 29'], ['+', 'new'], [' ', 'line 30']]]]);
  assert.deepEqual(places(was.join('\n'), now.join('\n'), true).map((p) => p.rows.filter((r) => r[0] === '…')), [[['…', 24]]], 'what belongs together is one place, and says how much is left out between');
});
await check('it says which side of a tool a line belongs to', () => { const c = ['<p>a</p>', '<style>', 'p {}', '</style>', '<b>b</b>', '<script>', "const s = '<style>';", 'run();', '</script>', '<i>c</i>']; assert.deepEqual(c.map((_, n) => sideOf(c, n)), ['page', 'look', 'look', 'look', 'page', 'work', 'work', 'work', 'work', 'page']); const one = '<style>p { margin: 0; }</style><p>Tea</p><script>run(1);</script>'; assert.deepEqual([['0;', '2px;'], ['Tea', 'Cup'], ['run(1)', 'run(2)']].map(([x, y]) => places(one, one.replace(x, y))[0].side), ['look', 'page', 'work'], 'also when all of it is one line'); });
await check('an answer is held against what is there: edits, a tool that is new, one written anew, and an edit that does not fit', () => {
  const F = '`'.repeat(3), tea = Array.from({ length: 30 }, (_, n) => `<p>${n}</p>`).join('\n'), e = (a, b) => `<<<<<<< OLD\n${a}\n=======\n${b}\n>>>>>>> NEW\n`, was = (n) => (/^tea$/i.test(n ?? 'tea') ? tea : null), of = (t, codes) => compared(readAnswer(t), was, codes), edits = (...all) => `${F}edit\n<!-- piece: Tea -->\n${all.join('')}${F}`, whole = (name, code) => `${F}html\n<!-- piece: ${name} -->\n${code}\n${F}`;
  const [two] = of(edits(e('<p>1</p>', '<p>one</p>'), e('<p>20</p>', '<p>twenty</p>\n<p>and</p>'))); assert.deepEqual([two.name, two.add, two.cut, two.places.map((p) => p.line)], ['Tea', 3, 2, [2, 21]]); const [not] = of(edits(e('<p>nope</p>', '<p>x</p>'))); assert.deepEqual([not.places.length, not.places[0].line], [1, null]);
  assert.deepEqual(of(whole('Cup', '<p>a</p>\n<p>b</p>')), [{ name: 'Cup', lines: 2 }]); assert.deepEqual(of(whole('Tea', '<b>all</b>\n<b>new</b>')), [{ name: 'Tea', lines: 2, anew: true }]); assert.deepEqual(of(whole('Tea', tea))[0].places, []); assert.deepEqual(compared(readAnswer(whole('Tea', '<p>0</p>\n<p>1</p>'), { open: true }), was, undefined, true), [{ name: 'Tea', lines: 2 }], 'what is not written yet has not gone');
  const codes = new Map(); of(whole('Tea', tea.replace('<p>3</p>', '<p>three</p>')), codes); const [next] = of(whole('Tea', tea.replace('<p>3</p>', '<p>3!</p>')), codes); assert.deepEqual(next.places[0].rows.filter((r) => r[0] !== ' ').map((r) => r.slice(1).join('')), ['<p>three</p>', '<p>3!</p>'], 'what is mended is held against the last try'); assert.equal(of(edits(e('<p>3</p>', '<p>x</p>')), codes)[0].places[0].line, 4, 'and an edit to the tool itself fits all the same');
});
await check('a line has the number it has in the tool, also when the answer begins with empty lines', () => { const [d] = compared({ edits: [], pieces: [{ name: 'A', code: '\n\n<p>a</p>\n<p>c</p>', at: 0 }] }, () => '<p>a</p>\n<p>b</p>'); assert.equal(d.places[0].line, 4); });
await check('one change that is too large to be kept whole is there as far as there is room, and says how much is missing', () => { const b = Array.from({ length: 900 }, (_, n) => `new ${n} ${'x'.repeat(60)}`), [d] = compared({ edits: [], pieces: [{ name: 'A', code: ['<p>a</p>', ...b, '<p>b</p>'].join('\n'), at: 0 }] }, () => '<p>a</p>\n<p>b</p>'); assert(JSON.stringify(d).length < 40_000); assert.equal(d.places?.length, 1, JSON.stringify(d).slice(0, 200)); assert(d.places[0].rows.length > 100); assert(d.places[0].more > 100); assert.equal(d.add, 900); });
await check('code is coloured without losing a letter, and quickly, whatever a model has written', () => {
  for (const [name, code, kind] of [['one long word', 'a'.repeat(200_000), 'js'], ['a long word as a style', `<style>${'a'.repeat(200_000)}</style>`, 'html'], ['a long word in a tag', `<p ${'a'.repeat(200_000)}>`, 'html'], ['blanks after a sign', `<p x=${' '.repeat(200_000)}>`, 'html'], ['open quotes', '<a "'.repeat(20_000), 'html'], ['a small tool', '<style>\n  h2 { color: red; }\n</style>\n<h2 class="a">Tea</h2>\n<script>\n  const a = "b"; // c\n</script>', 'html']]) { const from = performance.now(), l = coloured(code, kind), took = performance.now() - from; assert.equal(l.map((x) => x.map(([, t]) => t).join('')).join('\n'), code, name); assert(took < 1500, `${name}: ${Math.round(took)} ms`); }
});
await check('a very large change is kept small enough to be kept, and says how much is missing', () => { const a = Array.from({ length: 900 }, (_, n) => `line ${n} ${'x'.repeat(60)}`), b = a.map((l, n) => (n % 6 ? l : `${l}!`)), [d] = compared({ edits: [], pieces: [{ name: 'A', code: b.join('\n'), at: 0 }] }, () => a.join('\n')); assert(JSON.stringify(d).length < 40_000); assert(d.left > 0); assert.equal(d.add, 150); assert.equal(d.places.length + d.left, 150); });
await check('a closing fence is not an edit to the last line; overlapping changes still need a decision', () => {
  for (const ending of ['', '\n']) {
    const base = 'a\nb\nc' + ending, peer = 'a\nb\nC' + ending;
    assert.equal(mergeReply(base, 'A\nb\nc\n', peer), 'A\nb\nC' + ending);
    assert.equal(mergeReply(base, 'a\nb\nC\n', peer), peer);
    assert.equal(mergeReply(base, 'a\nb\nother\n', peer), null);
  }
});
await check('a retry cannot repeat a rejected version or exactly reverse a peer edit, insertion or deletion', () => {
  const base = 'a\nb\nc', conflict = { base, rejected: 'old reply\n' };
  const retry = (current, code) => reverses(conflict, { was: { code: current }, code });
  assert(retry('a\nB\nc', 'old reply'));
  assert(retry('A\nb\nc', 'a\nb\nC\n'));
  assert(retry('extra\na\nb\nc', 'a\nb\nC'));
  assert(retry('b\nc', 'a\nb\nC'));
  assert(!retry('A\nb\nc', 'A\nb\nC'));
  assert(!retry('A\nb\nc', 'A\nb\nc\n'));
  assert(!retry(base, 'old reply'));
  assert(!retry('A\nb\nc', 'new wording\nb\nc'));
});
done();
