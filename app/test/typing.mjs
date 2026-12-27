// Records that several people type in at once: every word stays, on every copy, whatever arrives when. `node test/typing.mjs 60` goes on for a minute from a new place.
import assert from 'node:assert/strict'; import { check, done } from './check.mjs'; import { begin, give, sleep, welcome } from './crowd.mjs'; import { History } from '../src/core/history.mjs'; import { Space } from '../src/core/space.mjs';
import { State } from '../src/core/state.mjs';
await check('a cut that lost its target does not hold the rest of a grouped undo hostage', () => {
  for (const absent of [{}, { bare: true }, { void: true }]) {
    const state = new State(new Map());
    const write = (id, body, more) => {
      const e = { id, after: [...state.heads], t: state.log.size + 1, by: 'A', do: 'set', v: { 'note:a': { body } }, ...more };
      state.log.set(id, e); state.apply(e);
    };
    write('base', 'x', absent);
    write('cut', { $text: { add: [], cut: [['base', 0, 0, 1]] } });
    write('add', { $text: { add: [['', 0, 0, 'y']], cut: [] } });
    write('undo', { $text: { undo: ['cut', 'add'] } });
    assert.equal(state.value('note:a', 'body'), absent.bare || absent.void ? '' : 'x');
    if (absent.bare) {
      const full = new State(state.log); state.log.get('base').bare = false;
      for (const e of state.log.values()) full.apply(e);
      assert.equal(full.value('note:a', 'body'), 'x');
    }
    write('redo', { $text: { undo: 'undo' } });
    assert.equal(state.value('note:a', 'body'), 'y');
  }
});
const secs = +(process.argv[2] ?? 0), N = 'note:1', body = (s) => s.state.get(N)?.body ?? null, meet = async (...all) => { for (let i = 0; i < 2; i++) for (const a of all) for (const b of all) if (a !== b) await give(a, b); };
const two = async () => { const { a } = await begin(), b = await welcome(a, 'Bo'); await give(a, b); return [a, b]; }, close = (...all) => Promise.all(all.map((s) => s.close()));

await check('two people type in one note at the same moment: both keep every word, and a letter costs little', async () => {
  const [a, b] = await two(); await a.set({ [N]: { title: 'Trip', body: 'Bring a tent. '.repeat(300) } }); await meet(a, b); const all = body(a), i = 'Bring a '.length;
  await Promise.all([a.type(N, 'body', all.slice(0, i) + 'small ' + all.slice(i), { was: all, caret: i + 6 }), b.type(N, 'body', all + 'And rope.', { was: all })]); const size = Math.max(...[...a.history.log.values()].filter((e) => a.own.has(e.id)).slice(-1).map((e) => e.s.length)); assert(size < 1500, `${size} characters for one word in a note of ${all.length}`);
  await meet(a, b); assert.equal(body(a), body(b)); assert(body(a).startsWith('Bring a small tent.') && body(a).endsWith('And rope.')); assert.equal(a.state.others(N, 'body').length, 0); await close(a, b);
});
await check('somebody who has not seen the latest yet types into what they had', async () => {
  const [a, b] = await two(); await a.set({ [N]: { body: 'Milk and eggs' } }); await a.type(N, 'body', 'Milk and six eggs'); assert.equal(await a.type(N, 'body', 'Milk, bread and eggs', { was: 'Milk and eggs', caret: 11 }), 'Milk, bread and six eggs'); await meet(a, b); assert.equal(body(b), 'Milk, bread and six eggs'); await close(a, b);
});
await check('a program that writes the whole note again leaves alone what another is typing', async () => {
  const [a, b] = await two(); await a.set({ [N]: { body: 'One\nTwo' } }); await a.type(N, 'body', 'One!\nTwo'); await meet(a, b); await a.set({ [N]: { body: 'One!\nTwo\nThree' } }); await b.type(N, 'body', 'Zero\nOne!\nTwo'); await meet(a, b); assert.equal(body(a), 'Zero\nOne!\nTwo\nThree'); assert.equal(body(b), body(a)); await close(a, b);
});
await check('a value written as a whole, by someone who did not know it was typed in, replaces only what they knew of', async () => {
  const [a, b] = await two(); await a.set({ [N]: { body: 'Hello' } }); await meet(a, b); await b.set({ [N]: { body: 'Good morning' } }); await a.type(N, 'body', 'Hello there'); await meet(a, b); assert.equal(body(a), body(b)); assert(body(a).includes('Good morning') && body(a).includes('there') && !body(a).includes('Hello'), body(a));
  await a.set({ [N]: { body: 5 } }); await meet(a, b); assert.equal(body(b), 5); assert.equal(await b.type(N, 'body', 'five'), 'five'); await meet(a, b); assert.equal(body(a), 'five'); await a.set({ [N]: { body: null } }); await meet(a, b); assert.equal(body(b), null); await b.type(N, 'body', 'new'); await meet(a, b); assert.equal(body(a), 'new'); await close(a, b);
});
await check('typing in a note that was taken away brings it back, with what stands in the field. What was typed before that was known stays away with it', async () => {
  const [a, b] = await two(); await a.set({ [N]: { title: 'Trip', body: 'Bring a tent' } }); await meet(a, b); await b.set({ [N]: { $gone: true } }); await meet(a, b); const steps = a.done.length; await a.type(N, 'body', 'Bring a tent and rope', { was: 'Bring a tent', unknown: true }); await a.set({ [N]: { by: 'Ana' } }, '', true, null, new Set([N])); await meet(a, b); assert.deepEqual([body(a), body(b)], [null, null]); assert.equal(a.done.length, steps, 'nobody saw any of it, so there is nothing to take back');
  await b.undo(); await meet(a, b); assert.deepEqual([body(a), body(b)], ['Bring a tent and rope', 'Bring a tent and rope']); assert.equal(b.state.get(N).by, 'Ana'); await b.set({ [N]: { $gone: true } }); await meet(a, b); await a.type(N, 'body', 'New', { was: '' }); await meet(a, b); assert.deepEqual([body(b), b.state.get(N).title], ['New', 'Trip']); await close(a, b);
});
await check('undo takes back what I typed, a run of it at once, and never what somebody else typed in the middle of it', async () => {
  const [a, b] = await two(); await a.set({ [N]: { body: 'Start.' } }); await meet(a, b); for (const s of ['Start. I', 'Start. I am', 'Start. I am here']) await a.type(N, 'body', s); await meet(a, b); await b.type(N, 'body', 'Start. I am still here'); await meet(a, b);
  await a.undo(); assert.equal(body(a).replace(/ /g, ''), 'Start.still'); await meet(a, b); assert.equal(body(b), body(a)); await a.redo(); assert.equal(body(a), 'Start. I am still here'); await b.undo(); await meet(a, b); assert.equal(body(a), 'Start. I am here');
  await a.set({ 'task:1': { title: 'x' } }); await a.undo(`${N}|body`); assert.equal(body(a), 'Start.'); assert.equal(a.state.get('task:1').title, 'x', 'only what was typed here'); await a.redo(`${N}|body`); assert.equal(body(a), 'Start. I am here'); assert.equal(await a.undo('note:2|body'), null);
  await a.set({ [N]: { body: null } }); await a.undo(); assert.equal(body(a), 'Start. I am here'); await meet(a, b); assert.equal(body(b), body(a)); await close(a, b);
});
await check('erased for good: the note itself, or something that was written together with it', async () => {
  const [a, b] = await two(); await a.set({ [N]: { body: 'Keep this. ' }, 'note:2': { body: 'secret' } }); await a.type(N, 'body', 'Keep this. And this.'); await meet(a, b); await b.type(N, 'body', 'Keep this. Bo too. And this.'); await a.erase(['note:2']); await meet(a, b);
  assert.equal(body(a), body(b)); assert(body(a).includes('Keep this. And this.') && body(a).includes('Bo too.'), body(a)); assert.equal(a.state.get('note:2'), null); assert(![...b.history.log.values()].some((e) => JSON.stringify(e.v).includes('secret'))); await a.erase([N]); await meet(a, b); assert.equal(body(b), null); assert(!JSON.stringify([...b.history.log.values()].map((e) => e.v)).includes('Keep')); await close(a, b);
});
await check('a guest may type in a note, one who only looks may not, and a removed note comes back when it is typed in', async () => {
  const { a } = await begin(), g = await welcome(a, 'Gus', { role: 'guest' }), v = await welcome(a, 'Vi', { role: 'viewer' }); await a.set({ [N]: { body: 'a' } }); await meet(a, g, v); await g.type(N, 'body', 'ab'); await assert.rejects(v.type(N, 'body', 'x'), /look/); await meet(a, g, v); assert.equal(body(v), 'ab'); await a.set({ [N]: { $gone: true } }); assert.equal(body(a), null); await a.type(N, 'body', 'abc'); assert.equal(body(a), 'abc'); await a.undo(); assert.equal(body(a), null); await close(a, g, v);
});
await check('nonsense in place of typing, and a ladder of undos, stop nobody', async () => {
  const [a, b] = await two(); await a.set({ [N]: { body: 'ok' } }); for (const x of [null, 5, [], {}, { add: 5 }, { add: [[N, 0, 0, 'x']], cut: [] }, { undo: 'nobody' }, { undo: [] }, { undo: Array(2000).fill('x') }]) await b.next(async () => b.came(await b.history.write(b.me, 'set', { [N]: { body: { $text: x } } }), null)); await meet(a, b); assert.equal(body(a), body(b)); await a.type(N, 'body', 'fine'); await meet(a, b); assert.equal(body(b), 'fine');
  const ids = []; for (let i = 0; i < 60; i++) { const [e] = await b.next(async () => b.came(await b.history.write(b.me, 'set', { [N]: { body: { $text: { undo: ids.length ? [...ids] : 'x' } } } }), null)); ids.push(e.id); } const t = Date.now(); await meet(a, b); assert.equal(body(a), body(b)); assert(Date.now() - t < 2000); await close(a, b);
});

/** People who type, write, remove, undo and erase on copies that hear from each other now and then. */
async function story(n) {
  let seed = n * 7919 + 17; const rnd = (k) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % k; }, said = [], words = new Map(), rough = n % 3 === 0; let k = 0;
  const { a } = await begin(), all = [a, await welcome(a, 'Bo'), await welcome(a, 'Cy')]; await a.set({ [N]: { body: 'The first line.\nThe second one.' }, 'note:2': { body: 'x' } }); await meet(...all);
  try {
    for (let i = 0; i < 40; i++) {
      const s = all[rnd(3)], o = all[rnd(3)], now = body(s), str = typeof now === 'string' ? now : '', any = rnd(str.length + 1), open = str.lastIndexOf('<', any - 1), at = open > str.lastIndexOf('>', any - 1) ? str.indexOf('>', any) + 1 : any, what = rnd(rough ? 14 : 9), w = `<${s.me.name}${k++}>`; said.push(`${s.me.name} ${what} ${w}`);
      if (what < 5) { await s.type(N, 'body', str.slice(0, at) + w + str.slice(at), { was: str, caret: at + w.length }); words.set(w, s); }
      else if (what < 7) await give(o, s); else if (what === 7) { await s.undo(`${N}|body`); words.clear(); } else if (what === 8) { await s.redo(`${N}|body`); words.clear(); }
      else if (what === 9) await s.set({ [N]: { body: rnd(4) ? w + 'whole' : null } }); else if (what === 10) await s.type(N, 'body', str.slice(0, at) + str.slice(Math.min(str.length, at + rnd(20))), { was: str, caret: at }); else if (what === 11) await s.set({ [N]: { $gone: rnd(2) === 1 } }); else if (what === 12) await s.undo(); else await a.erase(rnd(3) ? ['note:2'] : [N]);
    }
    await meet(...all); const want = JSON.stringify([a.state.get(N), a.state.get('note:2'), a.state.others(N, 'body')]); for (const s of all) assert.equal(JSON.stringify([s.state.get(N), s.state.get('note:2'), s.state.others(N, 'body')]), want, s.me.name);
    if (!rough) for (const w of words.keys()) assert(body(a).includes(w), `${w} is lost in ${body(a)}`);
    const again = new History({ address: a.address, key: a.link.key, me: a.me }), list = [...a.history.log.values()].map((e) => e.s); for (let i = list.length - 1; i > 0; i--) { const j = rnd(i + 1); [list[i], list[j]] = [list[j], list[i]]; } for (let i = 0; i < list.length; i += 7) await again.take(await again.read(list.slice(i, i + 7))); assert.equal(JSON.stringify(again.state.get(N)), JSON.stringify(a.state.get(N)), 'in any order'); // each in a different order
    const order = a.history.order(); for (const i of [0, rnd(order.length), rnd(order.length), order.length]) a.history.past(i, order).get(N); assert.equal(JSON.stringify(a.history.past(order.length, order).get(N)), JSON.stringify(a.state.get(N)), 'looking back');
  } catch (e) { throw Error(`story ${n}: ${e.message}\n${said.join('\n')}`); } finally { await close(...all); }
}
await check('random stories of three people whose copies hear from each other now and then: in the end they have the same, in whatever order it came, and no word is lost', async () => {
  const end = Date.now() + secs * 1000, from = +(process.argv[3] ?? (secs ? Math.floor(Math.random() * 1e6) : 1)); let n = 0; do await story(from + n++); while (secs ? Date.now() < end : n < 45); return `${n} stories from ${from}`;
}, secs * 1000 + 30_000);
done();
