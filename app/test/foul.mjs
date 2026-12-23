// What somebody with bad intentions cannot do to the others: one who was taken out, one who may only look, or a machine that is not honest. (What a tool cannot do is in hostile.mjs.)
import assert from 'node:assert/strict'; import { b64, toBytes } from '../src/core/bytes.mjs'; import { random, sha256 } from '../src/core/crypto.mjs'; import { doorOf, emptied, firstLock, kidOf, makeCard, nextLock } from '../src/core/door.mjs'; import { holder, tabs } from '../src/core/links.mjs'; import { Space } from '../src/core/space.mjs'; import { Text } from '../src/core/text.mjs';
import { check, done } from './check.mjs'; import { Copy, person, same, sync, trio } from './copies.mjs'; import { begin, give, sleep, until, welcome } from './crowd.mjs';

const MAX = Number.MAX_SAFE_INTEGER;
/** A change of the lock made by hand, with any card. */
const turn = async ({ h, me }, card, v = {}) => { const key = random(32), kid = await kidOf(key), door = await doorOf(key); return h.write(me, 'turn', { kid, past: [h.kid], from: 'x', boxes: {}, out: [], role: {}, cancel: [], ...v }, '', { kid, back: {}, card: await makeCard(h.address, me, { door: door.pub, admins: [me.pub], ...card }) }); };
/** The lock as a machine has it that was given these cards. */
const machine = async (h, cards = h.cards()) => { let lock = firstLock(h.began.root, h.began.door); for (const c of cards) lock = (await nextLock(h.address, lock, c)) ?? lock; return lock; };
/** Words as they go from copy to copy, made by hand: `as` is who signs them, everything else is as it is given. */
const words = async (as, { sid, n, topic, d = null, to = null, kid = as.history.kid, proof = as.proof }) => ({ say: await as.history.wrap(as.me.seed, 'say', JSON.stringify({ by: as.me.pub, sid, n, topic, ...(to && { to }), as: proof, d }), kid), sid, n, ...(to && { to }) });

await check('whoever was taken out may leave cards with any numbers: the next one still counts, on every machine, whether Ana writes it, who started the canvas, or another admin', async () => {
  for (const bad of [{ r: MAX, n: MAX }, { r: 0, n: MAX }, { r: 1e15, n: 5 }, { r: 0, n: 700 }]) for (const who of ['ana', 'cy']) {
    const { ana, bo, cy } = await trio(); await ana.h.turn(ana.me, { role: { [bo.me.pub]: 'admin', [cy.me.pub]: 'admin' } }); await sync(ana, bo, cy); const old = await bo.again(); await old.from(bo);
    await ana.h.turn(ana.me, { out: [bo.me.pub] }); const honest = await machine(ana.h); await turn(old, bad); await ana.from(old); await sync(ana, cy); assert.equal(ana.in.Bo, 'out'); assert.equal(ana.h.who.valid.size, 2);
    const c = { ana, cy }[who], [e] = await c.h.turn(c.me, {}), card = e.card.card, door = (await doorOf(c.h.keys.get(c.h.kid))).pub; assert.equal(card.door, door);
    assert.equal((await nextLock(c.h.address, honest, card))?.door, door, `a machine that never saw the bad card, ${JSON.stringify(bad)}, ${who}`); assert.equal((await machine(c.h)).door, door, `one that was given all of them, ${JSON.stringify(bad)}, ${who}`);
  }
});
await check('and may not make a friend senior by dating a promotion back: who has been admin longer goes by what counted', async () => {
  const { ana, bo, cy } = await trio(), di = await ana.welcome('Di'); await sync(ana, bo, cy, di); await ana.h.turn(ana.me, { role: { [bo.me.pub]: 'admin' } }); await sync(ana, bo, cy, di); const old = await bo.again(); await old.from(bo); await turn(old, { r: 0, n: 5 }, { role: { [di.me.pub]: 'admin' } }); // kept back for now
  for (const title of ['one', 'two']) await ana.set({ 'task:1': { title } }); await ana.h.turn(ana.me, { role: { [cy.me.pub]: 'admin' } }); await ana.h.turn(ana.me, { out: [bo.me.pub] }); await ana.h.turn(ana.me, { role: { [di.me.pub]: 'admin' } }); await sync(ana, cy, di); for (const c of [ana, cy, di]) await c.from(old); same(ana, cy, di);
  assert.equal(ana.h.who.senior(cy.me.pub, di.me.pub), true); await cy.h.turn(cy.me, { out: [di.me.pub] }); await di.h.turn(di.me, { out: [cy.me.pub] }); await sync(ana, cy); await ana.from(di); await cy.from(di); same(ana, cy); assert.deepEqual([ana.in.Cy, ana.in.Di], ['admin', 'out']);
  for (let i = 0; i < 4; i++) { const x = await ana.again(); await x.from(ana, true); same(x, ana); } // whatever order it comes in
});
await check('a change of the lock without effect costs the others one more change, and not one after the other for ever', async () => {
  const { ana, bo, cy } = await trio(); await ana.h.turn(ana.me, { role: { [bo.me.pub]: 'admin' } }); await sync(ana, bo, cy); const old = await bo.again(); await old.from(bo); await ana.h.turn(ana.me, { out: [bo.me.pub] }); const names = Object.fromEntries([bo, cy].map((c) => [c.me.pub, 'x.y']));
  await turn(old, { r: 0, n: 3 }, { boxes: names }); await turn(old, { r: 0, n: 4 }, { kid: ana.h.kid, boxes: names }); await ana.from(old); await cy.from(ana); if (ana.h.loose()) await ana.h.turn(ana.me, {}); assert.equal(ana.h.loose(), false); await sync(ana, cy); assert.equal(cy.h.loose(), false); same(ana, cy); assert.deepEqual(ana.h.lacking(), {});
});
await check('somebody who may only look cannot say that another has the key, who then would never get it, nor that one has it who may not, which would change the lock again and again', async () => {
  const ana = await Copy.start('Ana'), vi = await ana.welcome('Vi', 'viewer'), ex = await ana.welcome('Ex'); await ana.h.turn(ana.me, { out: [ex.me.pub] }); await sync(ana, vi);
  const neo = await Copy.open(await person('Neo'), await ana.invite()); await ana.h.turn(ana.me, {}); await sync(ana, vi); ana.h.knowers.get(ana.h.kid).delete(neo.pass); assert.deepEqual(Object.keys(ana.h.lacking()), [neo.pass]);
  await vi.h.write(vi.me, 'give', { kid: vi.h.kid, from: 'x', boxes: { [neo.pass]: 'junk.junk', [ex.me.pub]: 'junk.junk' } }); await vi.h.write(vi.me, 'invite', { p: neo.pass, box: 'x', role: 'member' }); await ana.from(vi); assert.deepEqual(Object.keys(ana.h.lacking()), [neo.pass], 'Neo still lacks it'); assert.equal(ana.h.loose(), false);
  await ana.h.give(ana.me); assert.deepEqual(ana.h.lacking(), {}); const gus = await ana.welcome('Gus', 'guest'); assert.equal(gus.h.who.counts({ do: 'give', by: gus.me.pub, knows: gus.last.knows, i: 1e9, after: gus.h.heads, v: {} }), false);
});
await check('another device of an admin becomes one too, whatever somebody has written without effect', async () => {
  const { a } = await begin(), bo = await welcome(a), b2 = await Copy.open(bo.me, bo.link); await a.turn({ role: { [bo.me.pub]: 'admin' } }); await give(a, bo); await b2.h.take(await b2.h.read([...bo.history.log.values()].map((e) => e.s))); await a.turn({ out: [bo.me.pub] });
  clearTimeout(a.tending); a.tending = 1; const pc = await welcome(a, 'Ana', { kind: 'device' }); assert.deepEqual(a.devices(), [pc.me.pub]); await turn(b2, { r: 0, n: 3 }, { role: { [pc.me.pub]: 'viewer' } }); await a.receive([...b2.h.log.values()].map((e) => e.s), {}); assert.equal(a.history.who.turns.length, 3); assert.deepEqual(a.devices(), [pc.me.pub]);
});

await check('a change that a machine hands over without its content is asked for once more, of whoever else is there, before or after they meet', async () => {
  const { a } = await begin(), b = await welcome(a); await a.set({ 'doc:1': { title: 'a note that matters' } }); const s = [...a.history.log.values()].at(-1).s; await a.set({ 'doc:2': { title: 'what followed' } }); const t = [...a.history.log.values()].at(-1).s;
  await b.receive([emptied(s), t], {}); assert.equal(b.state.get('doc:1'), null); assert.equal(b.state.get('doc:2').title, 'what followed'); const ta = tabs(a), tb = tabs(b); await until('Bo has it', () => b.state.get('doc:1')?.title === 'a note that matters'); assert.equal(b.history.hollow.size, 0);
  const [one, two] = [ta, tb]; await a.links.forEach((l) => (l.changes = () => {})); await a.set({ 'doc:3': { title: 'a third' } }); await b.receive([emptied([...a.history.log.values()].at(-1).s)], {}); await until('also while they are connected', () => b.state.get('doc:3')?.title === 'a third'); assert.deepEqual(b.store.saved.length, a.store.saved.length);
  await a.erase(['doc:1']); await b.receive(a.history.missing(b.history.heads).map((e) => e.s), {}); assert.equal(b.state.get('doc:1'), null); assert.equal(b.history.hollow.size, 0, 'what was erased is not asked for'); one.close(); two.close(); await a.close(); await b.close();
});
await check('nobody can speak under the name of somebody else’s session: neither say that they have left, nor put themselves in their place, nor use up their numbers, so that they are never heard again', async () => {
  const { a } = await begin(), bo = await welcome(a), vi = await welcome(a, 'Vi', { role: 'viewer' }), ex = await welcome(a, 'Ex'), old = ex.history.kid; await give(a, bo); await a.turn({ out: [ex.me.pub] }); for (const s of [bo, vi]) await give(a, s); const link = { kind: 'tab', peer: bo.sid, send() {}, changes() {} }, heard = []; a.on('say:ping', (d) => heard.push(d));
  const says = async (as, o) => { a.hear(await words(as, { sid: bo.sid, ...o }), link); await sleep(0); await until('all is heard', async () => { let done = false; a.hearing.then(() => { done = true; }); await sleep(5); return done; }); }; let n = Date.now() * 1000;
  for (const proof of [undefined, null, bo.proof, [bo.proof[0], vi.proof[1]], [vi.proof[0], bo.proof[1]]]) { await says(ex, { n: MAX, topic: 'here', kid: old, proof }); await says(vi, { n: MAX, topic: 'here', d: { offers: { evil: true } }, proof }); } assert.equal(a.sessions.get(bo.sid)?.by, undefined, 'before anybody has heard of Bo'); await says(bo, { n: ++n, topic: 'here', d: { offers: { good: true } } }); assert.equal(a.sessions.get(bo.sid).by, bo.me.pub);
  for (const [as, kid] of [[ex, old], [vi, vi.history.kid]]) for (const topic of ['ping', 'bye', 'here', 'call']) for (const m of [n + 1, MAX]) for (const proof of [undefined, bo.proof]) await says(as, { n: m, topic, d: { evil: true }, kid, proof }); assert.equal(a.sessions.get(bo.sid)?.by, bo.me.pub, 'Bo is still here'); assert.deepEqual(a.sessions.get(bo.sid).offers, { good: true });
  await says(bo, { n: ++n, topic: 'ping', d: { ok: 1 } }); await says(bo, { n: ++n, topic: 'ping', d: { ok: 2 } }); assert.deepEqual(heard, [{ ok: 1 }, { ok: 2 }]); await says(bo, { n: ++n, topic: 'bye' }); assert.equal(a.sessions.has(bo.sid), false); for (const s of [a, bo, vi, ex]) await s.close();
});
await check('a machine, and whoever listens at a meeting place, learns from no name and no key who somebody is, not even one who knows everybody’s keys; the same person is another one each time', async () => {
  const { a, link } = await begin(), me = await person('Bo'), two = [await Space.open({ link, me }), await Space.open({ link, me })], out = []; for (const s of two) { await give(a, s); await s.join(); }
  assert.notEqual(two[0].sid, two[1].sid); assert.notEqual(two[0].mask.pub, two[1].mask.pub); class Socket { constructor() { this.readyState = 1; setTimeout(() => this.onmessage({ data: JSON.stringify({ hello: { nonce: 'n', name: 'M', id: 'a'.repeat(10) } }) }), 5); } send(t) { out.push(JSON.parse(t)); } close() {} }
  const l = holder(two[0], 'ws://x/', { Socket }); await until('it knocks', () => out.length); const { open } = out[0]; assert.equal(open.me, two[0].mask.pub); assert(!JSON.stringify(out).includes(me.pub));
  for (const pub of [me.pub, a.me.pub]) for (const t of [`session\n${a.address}\n${pub}`, `session\n${a.address}\n${two[0].sid.slice(0, 12)}\n${pub}`]) { const h = b64(await sha256(toBytes(t))); assert(!two[0].sid.includes(h.slice(0, 12)), 'no guess at it can be tried out'); } l.close(); for (const s of [a, ...two]) await s.close();
});
await check('what somebody says who was taken out is not passed on, and no crowd of made-up sessions fills the memory; one who has only a link is still heard at the door', async () => {
  const { a } = await begin(), ex = await welcome(a, 'Ex'), old = ex.history.kid, out = []; await a.turn({ out: [ex.me.pub] }); a.links.add({ kind: 'direct', peer: 'somebody', send: (m) => out.push(m), changes() {}, close() {} }); const from = { kind: 'tab', peer: 'x', send() {}, changes() {} }; a.bridge = true; const all = async () => { await sleep(20); await a.hearing; };
  const own = async (s) => (await words(s, { sid: s.sid, n: 1, topic: 'thought', d: 'x', kid: old })); a.hear(await own(ex), from); await all(); assert.equal(out.length, 0); a.hear(await words(ex, { sid: ex.sid, n: 2, topic: 'knock', d: {}, kid: old }), from); await all(); assert.equal(out.length, 1, 'a knock is');
  for (let i = 0; i < 1500; i++) a.hear(await words(ex, { sid: `${String(i).padStart(12, '0')}`, n: 1, topic: 'here', kid: old }), from); await all(); assert(a.heard.size <= 1000, `${a.heard.size} are remembered`); a.links.clear(); await a.close(); await ex.close();
});
await check('a computer that has slept does not take everybody for gone, and one that hears nothing for minutes does', async () => {
  const { a } = await begin(), b = await welcome(a), ta = tabs(a), tb = tabs(b); await until('they see each other', () => a.sessions.has(b.sid) && b.sessions.has(a.sid)); const s = a.sessions.get(b.sid), real = performance.now.bind(performance), wall = Date.now.bind(Date); let ahead = 0;
  try { Date.now = () => wall() + 9e8; a.here(); assert(a.sessions.has(b.sid), 'the clock on the wall was set'); Date.now = wall; performance.now = () => real() + ahead; ahead = 600_000; a.here(); assert(a.sessions.has(b.sid), 'ten minutes asleep'); for (let i = 0; i < 9; i++) { ahead += 20_000; s.seen = Math.min(s.seen, real() + 600_000); a.here(); } assert(!a.sessions.has(b.sid), 'three minutes without a word'); } finally { Date.now = wall; performance.now = real; }
  ta.close(); tb.close(); await a.close(); await b.close();
});
await check('a text that was cut into very many pieces, twice, is put together in no time, and nobody types in thousands of places at once', () => {
  const N = 40_000, t = new Text(), cut = (at) => ({ add: [], cut: Array.from({ length: N }, (_, i) => ['a', 0, i * 4 + at, i * 4 + at + 1]) }), s = performance.now(); t.apply({ add: [['', 0, 0, 'abcd'.repeat(N)]], cut: [] }, { id: 'a', t: 1, by: 'a' }); t.apply(cut(0), { id: 'b', t: 2, by: 'a' }); t.apply(cut(2), { id: 'c', t: 3, by: 'b' });
  assert.equal(t.toString(), 'bd'.repeat(N)); t.apply({ undo: 'b' }, { id: 'd', t: 4, by: 'a' }); assert.equal(t.toString(), 'abd'.repeat(N)); const ms = performance.now() - s; assert(ms < 700, `${ms.toFixed(0)} ms`); assert.equal(Text.fits({ add: Array.from({ length: 1001 }, () => ['', 0, 0, 'x']), cut: [] }), false); return `${ms.toFixed(0)} ms`;
});
done();
