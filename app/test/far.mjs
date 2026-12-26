// People in different homes, with no machine that both can reach: they find each other at a public meeting place, draw lines of their own, and
// do without the place from then on. Here with a place of our own and stand-in lines; with real browsers and routers in outside.mjs and nat.mjs.
import assert from 'node:assert/strict'; import http from 'node:http'; import { accept } from '../src/home/ws.mjs'; import { Holder } from '../src/home/holder.mjs'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { outside } from '../src/core/connect.mjs'; import { newSpace, readLink } from '../src/core/invite.mjs'; import { holder } from '../src/core/links.mjs'; import { Space, memory } from '../src/core/space.mjs'; import { b64 } from '../src/core/bytes.mjs';
import { give, person, same, sleep, until } from './crowd.mjs'; import { check, done } from './check.mjs'; import { lines, tracker } from './tracker.mjs';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'far-')); process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true })); const only = process.argv.slice(2), jobs = [], test = (what, run, ms) => jobs.push([what, run, ms]);
const hold = async () => { const h = new Holder({ dir: fs.mkdtempSync(path.join(tmp, 'h-')) }), s = http.createServer((q, r) => r.end('ok')); s.on('upgrade', (q, k, head) => { const ws = accept(q, k, head); if (ws) h.visit(ws, {}); }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); return { h, url: `ws://127.0.0.1:${s.address().port}`, stop: async () => { h.close(); s.closeAllConnections(); await new Promise((ok) => s.close(ok)); } }; };
/** One person at their own computer. They try to come in again and again, as the app does. */
async function at(net, link, name, { me, store = memory(), offers = null, sid } = {}) {
  const s = await Space.open({ link, me: me ?? (await person(name)), store, offers, sid }); s.name = name; s.far = outside(s, { Peer: net.Of(name) }); s.trying = setInterval(() => { if (!s.member) s.join().catch(() => {}); }, 40);
  s.end = async () => { clearInterval(s.trying); s.far.close(); s.home?.close(); await s.close(); }; return s;
}
const hears = (a, ...them) => them.every((b) => a.everyone().find((p) => p.pub === b.me.pub)?.here), inside = (s) => until(`${s.name} is in`, () => s.member), all = (...s) => until('all see each other', () => s.every((a) => hears(a, ...s.filter((b) => b !== a))), 9000), alone = (s) => [...s.links].filter((l) => l.kind === 'direct').map((l) => l.peer);
/** A canvas that may be found at this place, and a link for others. */
async function begin(net, place, name = 'Ana', role) { const me = await person(name), own = await newSpace(me, { name: 'Garden' }), a = await at(net, own, name, { me }); await a.join(); await a.set({ '_canvas:meet': { on: true, at: [place.url] }, 'task:1': { title: 'Water the tomatoes' } }); return { a, me, own, link: await a.invite({ role, hints: { name: 'Garden', meet: [place.url] } }) }; }

for (const strict of [false, true]) test(`somebody with nothing but a link comes in, and the place can go away after that${strict ? ' (a stricter kind of place)' : ''}`, async () => {
  const place = await tracker({ strict }), net = lines(), { a, link } = await begin(net, place), t = Date.now(), b = await at(net, link, 'Bo'); await inside(b); const took = Date.now() - t; assert.equal(b.state.get('task:1').title, 'Water the tomatoes'); await all(a, b); assert(took < 2500, `${took} ms`);
  await place.stop(); await b.set({ 'task:2': { title: 'And the beans' } }); await same(a, b); let got = null; a.on('say:cursor', (d) => { got = d; }); await b.say('cursor', { x: 1 }); await until('the pointer', () => got?.x === 1); await a.end(); await b.end(); return `in after ${took} ms`;
});
test('what the place sees: a number that says nothing, and sealed text', async () => {
  const place = await tracker(), net = lines(), { a, link, me } = await begin(net, place, 'Anastasia'), b = await at(net, link, 'Bogomil'); await inside(b); await all(a, b); await sleep(300); const all_ = place.saw.join('\n'); assert(place.saw.length > 3); const { address, key, invite } = readLink(link);
  for (const word of ['Anastasia', 'Bogomil', 'Garden', 'tomatoes', address, b64(key), b64(invite), me.pub, b.me.pub, 'candidate']) assert(!all_.includes(word), word); const rooms = new Set(place.saw.map((x) => JSON.parse(x).info_hash)); assert.equal(rooms.size, 1); assert.equal([...rooms][0].length, 20); await a.end(); await b.end(); await sleep(50); assert.equal(place.there(), 0, 'and it is told when they leave'); await place.stop();
});
test('the newcomer is there first: they come in as soon as somebody turns up', async () => { const place = await tracker(), net = lines(), { a, own, me, link } = await begin(net, place), store = a.store; await a.end(); const b = await at(net, link, 'Bo'); await sleep(500); assert(!b.member); assert.equal(b.outside, null); const t = Date.now(), again = await at(net, own, 'Ana', { me, store }); await inside(b); assert(Date.now() - t < 4000, `${Date.now() - t} ms`); await all(again, b); await again.end(); await b.end(); await place.stop(); });
test('two who know the canvas find each other again, whoever comes first', async () => { const place = await tracker(), net = lines(), { a, link } = await begin(net, place), me = await person('Bo'), store = memory(); let b = await at(net, link, 'Bo', { me, store }); await inside(b); await b.end(); await a.set({ 'task:3': { title: 'while Bo was away' } }); b = await at(net, link, 'Bo', { me, store }); await until('up to date', () => b.state.get('task:3'), 4000); await all(a, b); await a.end(); await b.end(); await place.stop(); });
/** Of two who meet, the one whose name sorts first calls. So whatever may hang on that is tried both ways round. */
const ways = [['first', 'zebra'], ['zebra', 'first']];
test('somebody came in, and closed the page before anybody had heard of it: when they are back, the others let them in', async () => {
  for (const [x, y] of ways) {
    const place = await tracker(), net = lines(), { a: ana, link, own, me: she } = await begin(net, place), store = ana.store; await ana.end(); const a = await at(net, own, 'Ana', { me: she, store, sid: x });
    const me = await person('Bo'), his = memory(), b = await Space.open({ link, me, store: his }); await give(a, b); await b.join(); assert(b.member); await b.set({ 'task:2': { title: 'written, and never sent' } }); await b.close(); await a.set({ 'task:3': { title: 'while Bo was away' } }); assert(!a.inside(me.pub), 'nobody knows of him');
    const again = await at(net, link, 'Bo', { me, store: his, sid: y }); await until('they know of each other', () => a.inside(me.pub) && again.state.get('task:3') && a.state.get('task:2'), 6000); await all(a, again); assert.equal(a.guests.size, 0, 'and he is no stranger any more'); await a.end(); await again.end(); await place.stop();
  }
});
test('somebody was let in while you were away, and whoever let them in has gone: you find each other all the same', async () => {
  for (const [x, y] of ways) {
    const place = await tracker(), net = lines(), { a, link, own, me } = await begin(net, place), store = a.store, b = await at(net, link, 'Bo'); await inside(b); await same(a, b); await a.end();
    const his = memory(), cy = await person('Cy'), first = await at(net, await b.invite({ hints: { meet: [place.url] } }), 'Cy', { me: cy, store: his }); await inside(first); await same(b, first); await first.set({ 'task:5': { title: 'from Cy' } }); await same(b, first); const link2 = first.link; await b.end(); await first.end(); // a link that Ana has never heard of either
    const ana = await at(net, own, 'Ana', { me, store, sid: x }), c = await at(net, link2, 'Cy', { me: cy, store: his, sid: y }); assert(!ana.inside(cy.pub)); await until('they know of each other', () => ana.inside(cy.pub) && ana.state.get('task:5'), 6000); await all(ana, c); await same(ana, c); await ana.end(); await c.end(); await place.stop();
  }
});
test('a link that has ended: they are told so, and get nothing', async () => { const place = await tracker(), net = lines(), { a, link } = await begin(net, place); await a.turn({ cancel: a.history.who.invites().map((i) => i.v.p) }); const b = await at(net, link, 'Bo'); await until('told', () => /no longer works/.test(b.why ?? ''), 4000); assert.equal(b.history.log.size, 0); assert.equal(net.open(), 0); assert.equal(alone(a).length, 0); await a.end(); await b.end(); await place.stop(); });
test('strangers who know the number learn nothing and get no line, whatever they send', async () => {
  const place = await tracker(), net = lines(), { a, link } = await begin(net, place), b = await at(net, link, 'Bo'); await inside(b); await all(a, b); const room = [...place.rooms.keys()][0], old = place.saw.map((x) => JSON.parse(x)).filter((m) => m.offers).map((m) => m.offers[0].offer.sdp), id = 'x'.repeat(20), ws = new WebSocket(place.url), got = []; ws.onmessage = (e) => got.push(JSON.parse(e.data)); await new Promise((ok) => { ws.onopen = ok; });
  const offer = (sdp) => ws.send(JSON.stringify({ action: 'announce', info_hash: room, peer_id: id, numwant: 10, offers: Array.from({ length: 5 }, (_, i) => ({ offer_id: 'o'.repeat(19) + i, offer: { type: 'offer', sdp } })) })), was = net.open(), sizes = [a.sessions.size, a.guests.size, a.history.log.size];
  for (const x of [...old, 'nonsense', '[]', '{}', 'null', '[null,1,"x",{}]', JSON.stringify([{ say: 'x.y', sid: 'me', n: 1 }]), JSON.stringify([{ has: ['x'], want: [], hi: { heads: [] }, say: 5 }]), JSON.stringify(Array.from({ length: 2000 }, (_, i) => ({ say: 'a.b', sid: 's' + i, n: i }))), JSON.stringify([{ say: 'z'.repeat(9000), sid: a.sid, n: 9e15 }])]) offer(x);
  await sleep(700); assert.deepEqual([a.sessions.size, a.guests.size, a.history.log.size], sizes); assert.equal(net.open(), was, 'an old call, said again, is not answered'); assert(!JSON.stringify(got).includes('Water')); await b.set({ 'task:9': { title: 'still fine' } }); await same(a, b); ws.close(); await a.end(); await b.end(); await place.stop();
});
test('twelve people: all are connected, and only five of them wait at the place. A thirteenth comes in and is introduced to everyone', async () => {
  const place = await tracker(), net = lines(), { a, link } = await begin(net, place), them = [a]; for (let i = 1; i < 12; i++) { const p = await at(net, link, 'P' + i); await inside(p); them.push(p); } await all(...them); await until('a line each', () => them.every((s) => alone(s).length === 11), 20_000); await until('five are enough', () => place.there() <= 5, 6000);
  const said = place.count(), p = await at(net, link, 'Zoe'); await inside(p); them.push(p); await until('everyone knows Zoe, and has a line', () => them.every((s) => alone(s).length === 12), 20_000); await until('five are enough', () => place.there() <= 5, 6000); const cost = place.count() - said; await Promise.all(them.map((s) => s.end())); await place.stop(); return `${cost} words at the place for the last one`;
}, 40_000);
test('a word that gets lost at a crowded place is not waited for: as soon as there is another way to somebody, they are called by that one', async () => {
  const took = await Promise.all(ways.flatMap(([x, y]) => ['answer', 'where they are', 'what counts of it'].map(async (what) => {
    const place = await tracker(), net = lines(), { a, link } = await begin(net, place), b = await at(net, link, 'Bo', { sid: x }); await inside(b); await all(a, b); const slow = a.say.bind(a); a.say = async (topic, ...more) => { if (topic === 'call') await sleep(700); return slow(topic, ...more); }; // so Bo calls first, and nothing but the place leads to Cy
    const c = await at(net, link, 'Cy', { sid: y }), say = c.say.bind(c); let lost = 0; c.say = (topic, d, to) => (topic === 'call' && to === b.sid && !c.way(to) && (what === 'answer' ? d.d : d.c) ? (lost++, what === 'what counts of it' ? say(topic, { ...d, c: [{ nothing: 'that leads to him' }] }, to) : Promise.resolve()) : say(topic, d, to)); await inside(c); await all(a, b, c); const t = Date.now();
    await until(`a line between Bo and Cy, with ${what} lost, where ${x < y ? 'Bo' : 'Cy'} calls`, () => alone(b).includes(c.sid) && alone(c).includes(b.sid), what === 'what counts of it' ? 12_000 : 7000); assert.equal(lost, 1); await Promise.all([a, b, c].map((s) => s.end())); await place.stop(); return Date.now() - t;
  }))); return `lines after ${took.join(', ')} ms`;
}, 30_000);
test('two behind routers that let nobody through hear each other by way of a third, and work together', async () => {
  const place = await tracker(), net = lines((x, y) => ![x, y].every((n) => ['Bo', 'Cy'].includes(n))), { a, link } = await begin(net, place), b = await at(net, link, 'Bo'), c = await at(net, link, 'Cy'); await inside(b); await inside(c); await all(a, b, c); assert(!alone(b).includes(c.sid)); let seen = [], mail = null, others = 0; c.on('say:cursor', (d) => seen.push(d)); c.on('say:note', (d) => { mail = d; }); a.on('say:note', () => others++);
  for (let i = 0; i < 5; i++) await b.say('cursor', i); await until('all of it, in order', () => seen.length === 5); assert.deepEqual(seen, [0, 1, 2, 3, 4]); await b.say('note', 'only for Cy', c.sid); await until('it came', () => mail === 'only for Cy'); assert.equal(others, 0); await b.set({ 'task:b': { title: 'by way of Ana' } }); await same(b, c); assert(b.near(a.sid) && !b.near(c.sid));
  await a.end(); await until('without her they are gone for each other', () => !hears(b, c) && !hears(c, b), 9000); await b.end(); await c.end(); await place.stop();
});
test('at home with a machine that only the home network can reach: somebody outside is let in by one, and heard by all', async () => {
  const place = await tracker(), net = lines((x, y) => ![x, y].includes('Bo') || ![x, y].includes('Cy')), m = await hold(), { a, link } = await begin(net, place), b = await at(net, link, 'Bo'); await inside(b); for (const s of [a, b]) s.home = holder(s, m.url); await until('both at the machine', () => a.home.saved && b.home.saved); const c = await at(net, link, 'Cy'); await inside(c); await all(a, b, c); assert(!alone(b).includes(c.sid)); // Bo and Cy get no line to each other
  let got = null; c.on('say:cursor', (d) => { got = d; }); await b.say('cursor', 'from the sofa'); await until('Cy sees it', () => got === 'from the sofa'); b.on('say:cursor', (d) => { got = d; }); await c.say('cursor', 'from the train'); await until('Bo sees it', () => got === 'from the train'); let mail = null; b.on('say:note', (d) => { mail = d; }); await c.say('note', 'hello', b.sid); await until('and a word only for Bo', () => mail === 'hello'); await Promise.all([a, b, c].map((s) => s.end())); await m.stop(); await place.stop();
});
test('nobody at the place, or no such place: nothing breaks, and it is tried again without hurry', async () => { const net = lines(), place = await tracker(), { a } = await begin(net, { url: 'ws://127.0.0.1:9' }); await until('it was tried, and nobody is there', () => [...a.far.places.values()][0]?.state === 'away'); await a.set({ '_canvas:meet': { at: [place.url] } }); await until('at the other one', () => place.there() === 1); assert.equal(a.far.places.size, 1); await a.set({ '_canvas:meet': { on: false } }); await until('gone from there', () => place.there() === 0 && a.far.places.size === 0); await a.end(); await place.stop(); });
test('a fifth of what is said at the place is lost: they still find each other, and get their lines', async () => { const place = await tracker({ loses: 0.2 }), net = lines(), { a, link } = await begin(net, place), b = await at(net, link, 'Bo'), c = await at(net, link, 'Cy'); const t = Date.now(); await until('both are in', () => b.member && c.member, 100_000); const took = Date.now() - t; await until('and have their lines', () => [a, b, c].every((s) => alone(s).length === 2), 60_000); await Promise.all([a, b, c].map((s) => s.end())); await place.stop(); return `in after ${(took / 1000).toFixed(1)} s`; }, 130_000);
test('a line that fails with an error and never says that it is closed, as Node tells it on Windows, is tried again like any other', async () => {
  const Real = globalThis.WebSocket; let n = 0; globalThis.WebSocket = class { constructor() { n++; this.readyState = 0; setTimeout(() => this.onerror?.({}), 5); } close() {} };
  try { const { a } = await begin(lines(), { url: 'ws://127.0.0.1:9' }); await until('it was tried, and nobody is there', () => [...a.far.places.values()][0]?.state === 'away'); await until('it is tried again', () => n > 1); await a.end(); } finally { globalThis.WebSocket = Real; }
});
test('a canvas that was never shown to anybody goes nowhere', async () => { const net = lines(), me = await person('Ana'), a = await at(net, await newSpace(me, { name: 'x' }), 'Ana', { me }); await a.join(); await a.set({ 'task:1': { title: 'mine' } }); await sleep(100); assert.equal(a.far.places.size, 0); await a.end(); });
test('the line breaks, and the place is gone: a third introduces them again', async () => { const place = await tracker(), net = lines(), { a, link } = await begin(net, place), b = await at(net, link, 'Bo'), c = await at(net, link, 'Cy'); await inside(b); await inside(c); await until('all lines', () => [a, b, c].every((s) => alone(s).length === 2)); await place.stop(); const line = [...b.links].find((l) => l.peer === c.sid); line.close(); await until('noticed', () => !alone(c).includes(b.sid)); await all(a, b, c); const [first] = [b, c].sort((x, y) => (x.sid < y.sid ? -1 : 1)); first.far.lines.again(); await until('a line again', () => alone(b).includes(c.sid) && alone(c).includes(b.sid), 5000); await Promise.all([a, b, c].map((s) => s.end())); });
test('a direct line that closes before its first hello does not lose a peer reachable through a third', async () => {
  const place = await tracker(), net = lines((x, y) => [x, y].includes('Ana'));
  const { a, link } = await begin(net, place), b = await at(net, link, 'Bo'), c = await at(net, link, 'Cy');
  try {
    try { await inside(b); await inside(c); await all(a, b, c); } finally { await place.stop(); }
    const throughAna = () => b.way(c.sid)?.peer === a.sid && c.way(b.sid)?.peer === a.sid;
    await until('both have a route through Ana', throughAna);
    // A channel opens and closes in the same tick. Neither end ever advertised
    // a change to its neighbours, so there is no new introduction coming.
    for (const [x, y] of [[b, c], [c, b]]) x.detach(x.attach({ kind: 'direct', peer: y.sid }));
    assert(throughAna(), 'losing the new channel must not discard the old route');
    let got;
    c.on('say:note', (d) => { got = d; });
    await b.say('note', 'by way of Ana', c.sid);
    await until('the note arrived', () => got === 'by way of Ana');
  } finally { await Promise.all([a, b, c].map((s) => s.end())); }
});
test('somebody was taken out while you were away: with the key you had you find back to the others, and whoever was taken out does not', async () => {
  for (const [x, y] of ways) {
    const place = await tracker(), net = lines(), { a, link, own, me: she } = await begin(net, place), store = a.store, me = await person('Bo'), his = memory(), eve = await person('Eve'), hers = memory(), b = await at(net, link, 'Bo', { me, store: his }), e = await at(net, link, 'Eve', { me: eve, store: hers }); await inside(b); await inside(e); await same(a, b, e);
    await b.end(); await e.end(); await a.turn({ out: [eve.pub] }); await a.set({ 'task:9': { title: 'after that' } }); await a.end(); const ana = await at(net, own, 'Ana', { me: she, store, sid: x }), out = await at(net, link, 'Eve', { me: eve, store: hers }), bo = await at(net, link, 'Bo', { me, store: his, sid: y });
    await bo.set({ 'task:8': { title: 'written with the old key' } }); await until('Bo is back', () => bo.state.get('task:9') && ana.state.get('task:8'), 8000); await all(ana, bo); await sleep(500); assert.equal(out.state.get('task:9'), null); assert(!hears(ana, out)); for (const s of [ana, bo, out]) await s.end(); await place.stop();
  }
});
for (const [what, run, ms = 20_000] of jobs) if (!only.length || only.some((o) => what.includes(o))) await check(what, run, ms);
done();
