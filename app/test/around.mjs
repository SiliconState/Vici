// Work that uses what stands next to it: the numbers, lists and helpers go along, and nothing else does.
import assert from 'node:assert/strict'; import { takeAlong } from '../src/canvas/around.mjs'; import { guardLoops, names } from '../src/canvas/loops.mjs'; import { pack, unpack } from '../src/core/crew.mjs'; import { check, done } from './check.mjs';
/** As on another computer: only the text and the packed values arrive there. */
const there = ({ code, data }, ...items) => { let f; try { f = (0, eval)(`(${code}\n)`); } catch { f = Object.values((0, eval)(`({${code}\n})`))[0]; } const d = unpack(pack(data)); return items.map((x) => f(x, d)); };

await check('numbers, text, lists and helpers next to the work go along, from wherever the call stands', () => {
  const PAL = new Uint8Array([7, 8, 9]), deep = { a: [1, { b: 2 }] }, word = 'x'; const twice = (x) => half(x) * 4, half = (x) => x / 2; // one that uses another
  const inside = (k) => { const W = 100 + k; let last = -0; return takeAlong((i, d) => [i * W, PAL[i], deep.a[1].b, word + i, twice(i), last, d.q], (n) => eval(n), { q: 5 }); };
  assert.deepEqual(there(inside(1), 1, 2), [[101, 8, 2, 'x1', 2, -0, 5], [202, 9, 2, 'x2', 4, -0, 5]]); assert.deepEqual(there(inside(3), 1)[0][0], 103);
});
await check('the text stays the same when only the values change: so the workers stay warm', () => { let zoom = 1; const work = (x) => x * zoom, a = takeAlong(work, (n) => eval(n)); zoom = 2; const b = takeAlong(work, (n) => eval(n)); assert.equal(a.code, b.code); assert.deepEqual([there(a, 3), there(b, 3)], [[3], [6]]); });
await check('helpers of every kind: by other names, calling themselves and each other, in objects and classes', () => {
  const { floor, random: _r } = Math, F = Float64Array, even = (n) => n === 0 || odd(n - 1), odd = (n) => n !== 0 && even(n - 1), fib = (n) => (n < 2 ? n : fib(n - 1) + fib(n - 2)); function old(n) { return n ? n + old(n - 1) : 0; }
  const util = { K: 3, f(x) { return x * this.K; }, g: (x) => x + 1, list: [(x) => x - 1] }, find = /b+/g; class Base { constructor(n) { this.n = n; } up() { return this.n + 1; } } class View extends Base { get wide() { return this.up() * 10; } static make(n) { return new View(n); } } const view = new View(4);
  const [out] = there(takeAlong((x) => [floor(x / 2), new F(2).length, even(4), fib(10), old(4), util.f(2), util.g(1), util.list[0](1), 'abbbc'.replace(find, '-'), view.wide, view instanceof Object, View.make(1).wide], (n) => eval(n)), 7);
  assert.deepEqual(out, [3, 2, true, 55, 10, 6, 2, 0, 'a-c', 50, true, 20]); assert.deepEqual(there(takeAlong(fib, (n) => eval(n)), 12), [144]); const { f } = { f(x) { return x + 1; } }; assert.deepEqual(there(takeAlong(f, (n) => eval(n)), 1), [2]);
});
await check('names that only look like it are left alone', () => {
  const rows = 'never', cut = 1; let asked = []; const look = (n) => { asked.push(n); return eval(n); }, work = (item) => { /* rows */ const o = { rows: 1, b: item.cut }, s = `cut ${item.n}`; return [o.rows, s, /rows/.test('rows'), 'cut']; }; const it = takeAlong(work, look); assert.equal(it.code, String(work)); assert.equal(it.data, undefined); assert(!asked.includes('rows') && !asked.includes('cut'), asked.join());
  assert.deepEqual([...names('a ? b : c; ({ d: e, f, ...g }); h?.i.j; k .l; 1.5e3; `m${n}`; größe')].map(([n, u]) => n + [...u].map((x) => '.' + x)).filter((x) => !/^\d/.test(x)), ['a', 'b', 'c', 'e', 'f', 'g', 'h.i', 'k.l', 'n', 'größe']);
});
await check('what the work changes outside itself is not lost in silence, and the page keeps its own lists as they were', () => {
  const list = [], box = { n: 1 }; let count = 0; const at = (w) => () => there(takeAlong(w, (n) => eval(n)), 1); assert.throws(at((x) => { count++; return x; }), /constant variable/); assert.throws(at((x) => { list.push(x); }), /not extensible/); list.push(1); box.n = 2; count = 1; assert.deepEqual([list, box.n, count], [[1], 2, 1]);
});
await check('what cannot go is not known there, and names that are not there yet are no trouble', () => { assert.throws(() => there(takeAlong(() => nowhere, (n) => eval(n)), 1), /nowhere is not defined/); assert.throws(() => there(takeAlong(() => soon, (n) => eval(n)), 1), /soon is not defined/); const soon = 1; assert.equal(soon, 1); const w = new WeakMap(); assert.throws(() => there(takeAlong(() => w.get(1), (n) => eval(n)), 1), /w is not defined/); });
await check('things that do not let themselves be looked at are no trouble either', () => {
  const page = new Proxy({}, { get(_, k) { if (k === 'window') return page; throw Error('Blocked'); }, getPrototypeOf() { return null; }, ownKeys() { throw Error('Blocked'); } }), sour = { get x() { throw Error('no'); }, y: () => 5 }, ring = { n: 1 }; ring.me = ring; const { proxy, revoke } = Proxy.revocable({}, {}); revoke();
  assert.deepEqual(there(takeAlong((i) => { try { return page.x + sour.x + proxy.a; } catch { return i + sour.y() + ring.n; } }, (n) => eval(n)), 1), [7]);
});
await check('data may hold helpers too', () => { const K = 2; assert.deepEqual(there(takeAlong((x, { f, n }) => f(x) + n, (n) => eval(n), { f: (x) => x * K, n: 1 }), 4), [9]); });
await check('the call is told how to look around, on the same line', () => { const js = 'const a = 2;\nfor (;;) {\n  const b = 3; space.spread(list, (x) => x * a * b); break; }'; const out = guardLoops(js); assert.equal(out.split('\n').length, 3); let got; const space = { spread(items, work) { got = there(takeAlong(work, this), ...items); } }; Function('space', 'list', '__go', out)(space, [1, 2], () => true); assert.deepEqual(got, [6, 12]); assert.equal(guardLoops('other.spread(a); [...space.list("x")]'), 'other.spread(a); [...space.list("x")]'); });
await check('division by an outside number after counting still takes the number along', () => {
  const by = 3; assert.deepEqual(there(takeAlong((x) => x++ / by, (n) => eval(n)), 12), [4]);
});
await check('a loop stop in a quoted example is part of the answer', () => {
  const work = eval(guardLoops('(x) => { while (x > 1) x--; return `__go(),${x} __go()`; }')); assert.deepEqual(there(takeAlong(work, (n) => eval(n)), 2), ['__go(),1 __go()']);
});
await check('a function the worker already has can be the work itself', () => {
  assert.deepEqual(there(takeAlong(Math.sqrt, (n) => eval(n)), 16, 25), [4, 5]);
});
await check('a helper can have its own way of printing itself', () => {
  const more = (x) => x + 2; more.toString = () => 'more'; assert.deepEqual(there(takeAlong((x) => more(x), (n) => eval(n)), 2), [4]);
});
await check('an instance still belongs to the class that went with it', () => {
  class Count { constructor(n) { this.n = n; } } const count = new Count(4); assert.deepEqual(there(takeAlong(() => count instanceof Count && count.n, (n) => eval(n)), 0), [4]);
});
await check('spreading with a space before the name and division after a property', () => {
  const list = [2, 3], by = 4; assert.deepEqual(there(takeAlong((x) => [...  list, x.of / by], (n) => eval(n)), { of: 8 }), [[2, 3, 2]]);
});
await check('an optional call still looks up local names', () => {
  const space = { spread(list, work) { return there(takeAlong(work, this), ...list); } };
  assert.deepEqual(Function('space', guardLoops('const factor = 3; return space.spread?.([4], x => x * factor);'))(space), [12]);
});
done();
