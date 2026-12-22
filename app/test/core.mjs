// The history and everything it promises, in Node, with nothing around it.
import assert from 'node:assert/strict';
import { b64, unb64, toBytes } from '../src/core/bytes.mjs';
import * as C from '../src/core/crypto.mjs';
import plain from '../src/core/crypto-plain.mjs';
import { History } from '../src/core/history.mjs';
import { doorOf, joinWith, makeLink, newSpace, readLink } from '../src/core/invite.mjs';
import { Space } from '../src/core/space.mjs';
import { newKey } from '../src/core/crypto.mjs';
import { check, done } from './check.mjs';

const start = async () => {
  const ana = await C.newKey(), text = await newSpace(ana, { name: 'Test' }), link = readLink(text), { address } = await doorOf(link.key);
  const copy = () => new History({ address, key: link.key, root: link.root });
  return { ana, text, link, address, copy };
};
const sync = async (from, to, checked = false) => to.take(await to.read(from.missing(to.heads).map((e) => e.s), checked));
const show = (h) => JSON.stringify([[...h.state.records.keys()].sort().map((id) => h.state.get(id)), [...h.state.people.keys()].sort()]);

await check('browser and plain-JavaScript cryptography agree', async () => {
  const seed = C.random(32), msg = toBytes('hello'), pub = await C.publicKey(seed);
  assert.equal(b64(pub), b64(await plain.publicKey(seed)));
  assert.equal(b64(await C.sign(seed, msg)), b64(await plain.sign(seed, msg)));
  assert(await C.verify(pub, await plain.sign(seed, msg), msg)); assert(await plain.verify(pub, await C.sign(seed, msg), msg));
  const key = C.random(32), iv = C.random(12), sealed = await plain.encrypt(key, iv, msg);
  assert.equal(b64(await C.open(key, new Uint8Array([...iv, ...sealed]))), b64(msg));
  assert.equal(b64(await C.sha256(msg)), b64(await plain.sha256(msg)));
});
await check('a link opens to the same workspace, inside a longer address too', async () => {
  const { text, link } = await start(); assert.equal(readLink('http://x.y:1/#' + text).root, link.root); assert.equal(link.hints.name, 'Test'); assert.throws(() => readLink('nonsense'));
});
await check('a newcomer comes in with nobody online, by their own proof', async () => {
  const { ana, link, copy } = await start(), a = copy(), b = copy(), bo = await C.newKey();
  await a.write(ana, 'join', { name: 'Ana' }); await a.write(ana, 'set', { 'task:1': { title: 'one' } });
  await sync(a, b); await b.write(bo, 'join', { name: 'Bo', ...(await joinWith(link, bo)) }); await b.write(bo, 'set', { 'task:1': { done: true } });
  await sync(b, a); assert.equal(a.state.people.size, 2); assert.equal(a.state.get('task:1').done, true); assert.equal(a.state.get('task:1').title, 'one'); assert.equal(show(a), show(b));
});
await check('a member can invite others; a stranger with the key alone cannot come in or write', async () => {
  const { ana, link, copy } = await start(), a = copy(), bo = await C.newKey(), cy = await C.newKey(), eve = await C.newKey();
  await a.write(ana, 'join', { name: 'Ana' }); await a.write(bo, 'join', { name: 'Bo', ...(await joinWith(link, bo)) });
  const fromBo = readLink(await makeLink({ root: link.root, key: link.key, by: bo })); assert.equal((await a.write(cy, 'join', { name: 'Cy', ...(await joinWith(fromBo, cy)) })).length, 1);
  assert.equal((await a.write(eve, 'set', { 'task:1': { title: 'x' } })).length, 0); assert.equal((await a.write(eve, 'join', { name: 'Eve' })).length, 0);
  const forged = readLink(await makeLink({ root: link.root, key: link.key, by: eve })); assert.equal((await a.write(eve, 'join', { name: 'Eve', ...(await joinWith(forged, eve)) })).length, 0);
  assert.deepEqual([...a.state.people.values()].map((p) => p.name), ['Ana', 'Bo', 'Cy']);
});
await check('a machine belongs to whoever made its link, and cannot change that later', async () => {
  const { ana, link, copy } = await start(), a = copy(), pc = await C.newKey(), bo = await C.newKey(); await a.write(ana, 'join', { name: 'Ana' });
  const m = readLink(await makeLink({ root: link.root, key: link.key, by: ana, kind: 'machine' })); await a.write(pc, 'join', { name: 'Home PC', ...(await joinWith(m, pc)) });
  assert.equal(a.state.people.get(pc.pub).owner, ana.pub); await a.write(pc, 'join', { name: 'PC', machine: true, from: bo.pub }); assert.equal(a.state.people.get(pc.pub).owner, ana.pub); assert.equal(a.state.people.get(pc.pub).name, 'PC');
  await a.write(bo, 'join', { name: 'Bo', ...(await joinWith(link, bo)), machine: true }); assert.equal(a.state.people.has(bo.pub), false); // an ordinary invite is not a machine's
});
await check('two people change one thing at once: both copies agree, and neither change is lost', async () => {
  const { ana, link, copy } = await start(), a = copy(), b = copy(), bo = await C.newKey();
  await a.write(ana, 'join', { name: 'Ana' }); await a.write(bo, 'join', { name: 'Bo', ...(await joinWith(link, bo)) }); await a.write(ana, 'set', { 'piece:1': { code: 'v1', x: 0 } }); await sync(a, b);
  await a.write(ana, 'set', { 'piece:1': { code: 'ana' } }); await b.write(bo, 'set', { 'piece:1': { code: 'bo', x: 5 } }); await sync(a, b); await sync(b, a);
  assert.equal(show(a), show(b)); const other = a.state.others('piece:1', 'code'); assert.equal(other.length, 1); assert.deepEqual([a.state.get('piece:1').code, other[0].v].sort(), ['ana', 'bo']); assert.equal(a.state.get('piece:1').x, 5);
  await a.write(ana, 'set', { 'piece:1': { code: 'blend' } }); assert.equal(a.state.others('piece:1', 'code').length, 0);
  await sync(a, b); await a.write(ana, 'set', { 'piece:1': { x: 9 } }); await b.write(bo, 'set', { 'piece:1': { x: 9 } }); await sync(a, b); assert.equal(b.state.others('piece:1', 'x').length, 0); // the same answer twice is not a disagreement
});
await check('every order of arrival ends in the same state', async () => {
  const { ana, link, copy } = await start(), a = copy(), b = copy(), bo = await C.newKey(); await a.write(ana, 'join', { name: 'Ana' }); await a.write(bo, 'join', { name: 'Bo', ...(await joinWith(link, bo)) }); await sync(a, b);
  for (let i = 0; i < 24; i++) { await a.write(ana, 'set', { ['t:' + (i % 5)]: { n: i, a: i } }); await b.write(bo, 'set', { ['t:' + (i % 5)]: { n: -i, b: i }, ['t:' + (i % 7)]: { $gone: i % 3 === 0 } }); if (i % 6 === 5) { await sync(a, b); await sync(b, a); } }
  await sync(a, b); await sync(b, a); const want = show(a); assert.equal(show(b), want); const all = [...a.log.values()].map((e) => e.s);
  for (let k = 0; k < 12; k++) { const c = copy(), list = await c.read([...all].sort(() => Math.random() - 0.5)); for (const e of list) await c.take([e]); assert.equal(show(c), want); assert.equal(c.held.size, 0); }
});
await check('a change that is damaged, forged or malformed is refused and stops nothing', async () => {
  const { ana, copy, link, address } = await start(), a = copy(); await a.write(ana, 'join', { name: 'Ana' }); const before = a.log.size;
  const good = [...a.log.values()][0].s, bad = [good.slice(0, 40) + (good[40] === 'A' ? 'B' : 'A') + good.slice(41), 'x', '', '{}', null, 42, 'A'.repeat(50)]; await a.take(await a.read(bad));
  const eve = await C.newKey(), body = JSON.stringify({ by: ana.pub, t: 2, after: a.heads, do: 'set', v: { x: { y: 1 } } }); await a.take(await a.read([await a.wrap(eve.seed, 'change', body), await a.wrap(ana.seed, 'say', body)])); // someone else's signature; a live message posing as a change
  for (const o of [null, [], 5, { by: ana.pub }, { by: ana.pub, t: 2, after: 'x', do: 'set', v: {} }, { by: ana.pub, t: 2, after: a.heads, do: 'set', v: null }, { by: ana.pub, t: 2, after: a.heads, do: 'set', v: { a: 1 } }, { by: ana.pub, t: 9, after: a.heads, do: 'set', v: {} }, { by: ana.pub, t: 2, after: a.heads, do: 'join', v: {} }]) await a.take(await a.read([await a.wrap(ana.seed, 'change', JSON.stringify(o))]));
  assert.equal(a.log.size, before); await a.write(ana, 'set', { __proto__x: { ok: 1 }, constructor: { toString: 1 } }); await a.write(ana, 'set', JSON.parse('{"__proto__":{"__proto__":{"evil":1}}}')); assert.equal({}.evil, undefined); assert.equal(a.log.size, before + 2);
  await a.write(ana, 'from-the-future', { any: 'thing' }); assert.equal(a.log.size, before + 3); const other = new History({ address, key: C.random(32), root: link.root }); assert.equal((await other.read([good])).length, 0);
});
await check('the same change in a second envelope is still one change', async () => {
  const { ana, copy } = await start(), a = copy(); await a.write(ana, 'join', { name: 'Ana' }); const body = JSON.stringify({ by: ana.pub, t: 2, after: a.heads, do: 'set', v: { a: { n: 1 } } });
  await a.take(await a.read([await a.wrap(ana.seed, 'change', body)])); const n = a.log.size; await a.take(await a.read([await a.wrap(ana.seed, 'change', body)])); assert.equal(a.log.size, n);
});
await check('looking back shows the past as it was; removing keeps the record for undo', async () => {
  const { ana, copy } = await start(), a = copy(); await a.write(ana, 'join', { name: 'Ana' }); await a.write(ana, 'set', { 't:1': { n: 1 } }); await a.write(ana, 'set', { 't:1': { n: 2 } }); await a.write(ana, 'set', { 't:1': { $gone: true } });
  assert.equal(a.state.get('t:1'), null); assert.equal(a.state.list('t').length, 0); assert.equal(a.past(2).get('t:1').n, 1); assert.equal(a.past(3).get('t:1').n, 2); await a.write(ana, 'set', { 't:1': { $gone: false } }); assert.equal(a.state.get('t:1').n, 2);
});
await check('10,000 changes: written, opened again from disk, and sent to a newcomer', async () => {
  const { ana, copy } = await start(), a = copy(); await a.write(ana, 'join', { name: 'Ana' }); let t = performance.now(); for (let i = 0; i < 10000; i++) await a.write(ana, 'set', { ['t:' + (i % 500)]: { title: 'Task ' + i, n: i } }); const wrote = performance.now() - t;
  const all = [...a.log.values()].map((e) => e.s); t = performance.now(); const b = copy(); await b.take(await b.read([...all].reverse(), true)); const loaded = performance.now() - t; t = performance.now(); const c = copy(); await c.take(await c.read(all)); const checked = performance.now() - t;
  assert.equal(show(b), show(a)); assert.equal(show(c), show(a)); t = performance.now(); a.past(5000); return `write ${(wrote / 10000).toFixed(2)} ms each, open ${loaded.toFixed(0)} ms, newcomer checks all in ${checked.toFixed(0)} ms, look back ${(performance.now() - t).toFixed(0)} ms, ${(all.reduce((n, s) => n + s.length, 0) / 1e6).toFixed(1)} MB`;
});
await check('a removed record comes back when someone who knows it is gone writes to it again; one removed meanwhile by another stays removed', async () => {
  const me = await newKey(), bo = await newKey(), link = await newSpace({ ...me, name: 'Ana' }), a = await Space.open({ link, me: { ...me, name: 'Ana' } }), b = await Space.open({ link: await makeLink({ root: a.link.root, key: a.link.key, by: a.me }), me: { ...bo, name: 'Bo' } }), give = async (from, to) => to.receive([...from.history.log.values()].map((e) => e.s), null);
  await a.join(); await a.set({ 'task:1': { title: 'one', state: 'next' } }); await give(a, b); await b.join(); await give(b, a); await a.set({ 'task:1': { $gone: true } }); assert.equal(a.state.get('task:1'), null);
  await b.set({ 'task:1': { title: 'two' } }); await give(a, b); await give(b, a); assert.equal(a.state.get('task:1'), null); assert.equal(b.state.get('task:1'), null);
  await a.set({ 'task:1': { state: 'done' } }); await give(a, b); for (const s of [a, b]) assert.deepEqual([s.state.get('task:1').title, s.state.get('task:1').state], ['two', 'done']); await a.undo(); assert.equal(a.state.get('task:1'), null); await a.close(); await b.close();
});
await check('records that came into being together keep the order they were given in, on every copy', async () => { const me = { ...(await newKey()), name: 'Ana' }, link = await newSpace(me), a = await Space.open({ link, me }), b = await Space.open({ link, me }); await a.join(); await a.set(Object.fromEntries(['q', 'c', 'z', 'a', 'm', 'b'].map((x, n) => ['row:' + x, { n }]))); await a.set({ 'row:0': { n: 6 }, 'row:c': { seen: true } }); await b.receive(a.store.saved, {}); for (const s of [a, b]) assert.deepEqual(s.state.list('row').map((r) => r.n), [0, 1, 2, 3, 4, 5, 6]); });
done();
