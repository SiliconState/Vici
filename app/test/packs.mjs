// A long history is there at once the next time: what was opened is kept in pieces (core/packs.mjs). They may only ever save time.
import assert from 'node:assert/strict';
import { toBytes } from '../src/core/bytes.mjs'; import { emptied, parts } from '../src/core/door.mjs'; import { History } from '../src/core/history.mjs'; import { linkOf, newSpace, readLink } from '../src/core/invite.mjs'; import { pack } from '../src/core/packs.mjs'; import { Space, memory } from '../src/core/space.mjs';
import { check, done } from './check.mjs'; import { person, show } from './copies.mjs'; import { sleep, until } from './chrome.mjs'; import { visit } from './visit.mjs';

/** A disk that keeps pieces, too. */
const disk = () => { const s = memory(), box = new Map(); s.box = box; s.packs = { all: async () => [...box.values()], put: async (k, v) => { box.set(k, v); }, drop: async () => { box.clear(); } }; return s; };
let opened = 0, now = 0, most = 0; const one = History.prototype.openOne; History.prototype.openOne = function (...a) { opened++; if (!now++) queueMicrotask(() => { now = 0; }); most = Math.max(most, now); return one.apply(this, a); }; // `most`: how many were begun in one go
const open = async (link, me, store) => { opened = 0; const a = await Space.open({ link, me, store }); clearTimeout(a.packing); return a; }, look = (a) => show(a.history), put = (a) => pack(a.history, a.store.packs, new Set(), (e) => a.mark(e));
const long = async (n = 700) => { const me = { ...(await person('Ana')), color: '#a00' }, link = await newSpace(me), store = disk(), a = await open(link, me, store); await a.join(); for (let i = 0; i < n; i++) await a.set({ ['task:' + (i % 90)]: { title: `Task ${i}`, n: i } }); return { a, me, link, store }; };

await check('a history that was opened before comes back out of the pieces, and is the same in every way', async () => {
  const { a, me, link, store } = await long(1300); await a.turn({}, 'Changed the lock'); for (let i = 0; i < 20; i++) await a.set({ 'note:late': { body: `after ${i}` } }); assert(await put(a) > 1300); assert.equal(store.box.size, 2); const was = look(a), order = a.history.order().map((e) => [e.id, e.do, e.t, e.at, e.by, e.why, JSON.stringify(e.v)]); await a.close();
  const b = await open(link, me, store); assert(opened < 6, `${opened} were opened one by one`); assert.equal(look(b), was); assert.deepEqual(b.history.order().map((e) => [e.id, e.do, e.t, e.at, e.by, e.why, JSON.stringify(e.v)]), order); assert(store.box.size === 2, 'and they stay');
  for (const e of b.history.log.values()) { const x = e.mark; if (!x) continue; e.mark = null; assert.equal(await b.mark(e), x); } // the short names for machines are the right ones, too
  await b.set({ 'task:3': { title: 'New' } }); assert.equal(b.state.get('task:3').title, 'New'); const past = b.history.past(200); assert.equal([...past.records.keys()].filter((k) => k.startsWith('task:')).length, 90); await b.close();
});
await check('a malformed disk row does not stop the rest of a packed history opening', async () => {
  const { a, me, link, store } = await long(320);
  const was = look(a); await put(a); await a.close();
  store.saved.splice(1, 0, null, 42);
  const b = await open(link, me, store);
  try {
    assert.equal(look(b), was); assert.equal(opened, 0);
    assert.deepEqual(b.history.refused, ['malformed', 'malformed']);
  } finally { await b.close(); }
});
await check('erasing content while its short name is being computed cannot cache the old name', async () => {
  const { a } = await long(1);
  try {
    const e = a.history.log.get(a.history.heads[0]), pending = a.mark(e);
    a.history.empty(e);
    const expected = await a.mark({ s: e.s });
    assert.equal(await pending, expected); assert.equal(await a.mark(e), expected);
  } finally { await a.close(); }
});
await check('what somebody erased for good is in no piece any more, whoever erased it', async () => {
  const { a, me, link, store } = await long(400), e = [...a.history.log.values()].find((x) => x.v['task:5']?.title === 'Task 5'); await put(a); assert.equal(store.box.size, 1); await a.close();
  // a tab with an older version of the page: it empties the change, and knows nothing of pieces
  store.saved[store.saved.indexOf(e.s)] = emptied(e.s); const b = await open(link, me, store); assert.equal(store.box.size, 0, 'the piece that still had it is gone'); assert.deepEqual(b.history.log.get(e.id).v, {}); assert(!look(b).includes('"Task 5"')); await b.close();
});
await check('one that is erased while the pieces are being put away is not in them', async () => {
  const { a, store } = await long(400), e = [...a.history.log.values()].find((x) => x.v['task:5']); const { put: was } = store.packs; store.packs.put = async (...x) => { await was(...x); a.history.empty(e); }; await put(a); assert.equal(store.box.size, 0); await a.close();
});
await check('a canvas that is closed while the pieces are being put away: nothing is put there any more, so one that is deleted next leaves none behind', async () => {
  const { a, me, link, store } = await long(1300); await a.close(); const { put: was } = store.packs; let puts = 0, free; const held = new Promise((ok) => { free = ok; }); store.packs.put = async (...x) => { puts++; await held; await was(...x); };
  const b = await open(link, me, store); b.packed = pack(b.history, store.packs, new Set(), (e) => b.mark(e), () => b.over); await until('the first is on its way', () => puts === 1); let shut = false; const end = b.close().then(() => { shut = true; }); await sleep(50); assert.equal(shut, false, 'it is waited for'); free(); await end; assert.equal(puts, 1); assert.equal(store.box.size, 1); await store.packs.drop(); await sleep(150); assert.equal(store.box.size, 0);
});
await check('a piece that is broken, or from somewhere else, is thrown away, and all opens as before', async () => {
  const { a, me, link, store } = await long(400), was = look(a); await put(a); await a.close(); const other = await long(400); await put(other.a); await other.a.close(); const [k, good] = [...store.box][0];
  most = 0; for (const bad of [good.slice(0, -1), new Uint8Array(0), toBytes('{"not":"sealed"}'), [...other.store.box.values()][0]]) { store.box.set(k, bad); const b = await open(link, me, store); assert.equal(look(b), was); assert(opened > 400); assert.equal(store.box.size, 0); await b.close(); store.box.set(k, good); } assert(most <= 250, `${most} were opened in one go: a page would stand still for that long`);
});
await check('a short history needs none, and a change that machines may read, or a very long one, is always opened by itself', async () => {
  const { a, store } = await long(120); assert.equal(await put(a), 0); assert.equal(store.box.size, 0); for (let i = 0; i < 300; i++) await a.set({ x: { n: i } }); await a.set({ '_piece:big': { name: 'Big', code: 'x'.repeat(30_000), x: 0, y: 0, w: 300, h: 300 } }); await a.turn({}, 'Changed the lock'); const all = a.history.log.size, n = await put(a); assert.equal(n, [...a.history.log.values()].filter((e) => !parts(e.s).open && e.s.length < 20_000).length); assert(n < all); await a.close();
});
const v = await visit('packs', { width: 1100, height: 760 }), { p } = v, kept = () => p.run(() => new Promise((ok) => { const r = indexedDB.open('canvases'); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = () => { r.result.close(); ok(q.result.filter((k) => /^pack:/.test(k)).length); }; }; })), back = async () => { await p.run(() => { globalThis.old = true; setTimeout(() => location.reload(), 0); }); await until('it is back', () => p.run(() => !globalThis.old && globalThis.app?.canvas.frames.size >= 5).catch(() => false), 20_000); };
await check('in the browser: a long history is put into pieces a moment after it was opened, erasing something empties them, and deleting the canvas takes them away', async () => {
  await p.run(async () => { for (let i = 0; i < 420; i++) await app.space.set({ ['task:' + (i % 60)]: { title: 'Task ' + i, n: i } }); }); assert.equal(await kept(), 0); await back(); await until('they are there', () => kept(), 15_000); await p.run(() => app.space.packed); await back(); assert.equal(await p.run(() => app.space.state.get('task:7').title), 'Task 367'); assert.equal(await kept(), 1);
  await p.run(() => app.space.erase(['task:7'])); await until('none has it any more', async () => (await kept()) === 0); await back(); assert.equal(await p.run(() => app.space.state.get('task:7')?.title ?? null), null); assert.equal(await p.run(() => app.space.state.get('task:8').title), 'Task 368');
  await until('new ones', () => kept(), 15_000); await p.run(() => app.sheet.spaces.remove(app.space.address)); assert.equal(await kept(), 0);
});
await v.end(); done();
