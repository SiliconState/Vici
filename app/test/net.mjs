// Several members and a machine that is always there, over real sockets. What must survive: any one of them.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import http from 'node:http'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path';
import { b64, toBytes, unb64 } from '../src/core/bytes.mjs'; import { newKey, sign } from '../src/core/crypto.mjs'; import { newSpace } from '../src/core/invite.mjs'; import { Space, memory } from '../src/core/space.mjs'; import { hinted, theOne } from '../src/core/connect.mjs'; import { holder, tabs } from '../src/core/links.mjs'; import { begin, give, member, person, same, sleep, until, welcome } from './crowd.mjs';
import { Holder } from '../src/home/holder.mjs'; const spacesIn = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.space')); import { accept } from '../src/home/ws.mjs'; import { check, done } from './check.mjs';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'space-net-')); process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
let dirs = 0; const place = () => path.join(tmp, 'h' + dirs++);
async function machine({ dir = place(), port = 0, ...rest } = {}) {
  const h = new Holder({ dir, ...rest }), s = http.createServer((q, r) => r.end('ok')); s.on('upgrade', (q, sock, head) => { const ws = accept(q, sock, head); if (ws) h.visit(ws, {}); });
  await new Promise((ok, no) => { s.once('error', no); s.listen(port, '127.0.0.1', ok); }); const at = s.address().port, socks = new Set(); s.on('connection', (k) => { socks.add(k); k.on('close', () => socks.delete(k)); });
  return { open: () => socks.size, h, dir, port: at, url: `ws://127.0.0.1:${at}`, stop: async () => { h.close(); s.closeAllConnections(); await new Promise((r) => s.close(r)); } };
}
const jobs = [];
const test = (what, run) => jobs.push([what, run]);
/** An address where somebody takes the call and never says a word, as a router or a stuck machine does. */
const mute = async () => { const held = new Set(), s = net.createServer((k) => { held.add(k); k.on('error', () => {}); }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); return { url: `ws://127.0.0.1:${s.address().port}`, calls: () => held.size, stop: async () => { for (const k of held) k.destroy(); await new Promise((r) => s.close(r)); } }; };
/** Between the two ends of a line, where it can be cut without either of them being told. */
async function wire(to) { let cut = false; const s = net.createServer((k) => { const o = net.connect(to, '127.0.0.1'); for (const [x, y] of [[k, o], [o, k]]) { x.on('data', (d) => { if (!x.cut) y.write(d); }); x.on('error', () => {}); x.on('close', () => { if (!x.cut) y.destroy(); }); } if (cut) k.cut = o.cut = true; k.o = o; all.add(k); }), all = new Set(); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); return { url: `ws://127.0.0.1:${s.address().port}`, cut: () => { for (const k of all) k.cut = k.o.cut = true; }, stop: async () => { for (const k of all) { k.destroy(); k.o.destroy(); } await new Promise((r) => s.close(r)); } }; }
test('two of its addresses lead nowhere, and one of those never says so: it is reached by the third at once', async () => {
  const m = await machine(), { a } = await begin(m), silent = await mute(), dead = 'ws://127.0.0.1:9', t = Date.now(); a.home.close(); a.home = holder(a, [dead, silent.url, m.url]); await until('reached', () => a.home.saved, 3000); assert(Date.now() - t < 1500, `${Date.now() - t} ms`); assert.equal(a.home.url, m.url);
  await sleep(100); assert.equal(m.open(), 1); await a.close(); await silent.stop(); await m.stop();
});
test('the nearest address is used when it answers, and nobody calls the others', async () => { const m = await machine(), n = await machine(), { a } = await begin(m); a.home.close(); a.home = holder(a, [m.url, n.url]); await until('reached', () => a.home.saved); await sleep(500); assert.equal(a.home.url, m.url); assert.equal(n.open(), 0); await a.close(); await m.stop(); await n.stop(); });
test('in another home a different machine has the same address: it is not taken for the one that is meant, and the next address is tried', async () => {
  const m = await machine({ id: 'hers' }), n = await machine({ id: 'his' }), { a } = await begin(m), meant = (id) => id === 'hers'; a.home.close(); a.home = holder(a, [n.url, m.url], { meant }); await until('reached', () => a.home.saved); assert.equal(a.home.url, m.url); assert.equal(a.home.machine, 'hers'); a.home.close();
  a.home = holder(a, n.url, { meant, wait: 60 }); await sleep(400); assert.equal(a.home.state, 'away'); assert.deepEqual(spacesIn(n.dir), []); assert.equal(n.open(), 0); await a.close(); await m.stop(); await n.stop();
  const people = new Map([['hers567890rest', { pub: 'hers567890rest', machine: true }], ['off4567890rest', { pub: 'off4567890rest', machine: true }], ['ana', { pub: 'ana' }]]), H = '_canvas:home-', others = new Map([[H + 'his4567890', 1], [H + 'pi34567890', 1]]), one = (id, is) => theOne({ people }, H + id, H + is, others);
  assert(one('hers567890', 'hers567890')); assert(!one('hers567890', 'his4567890')); assert(!one('hers567890', 'off4567890'), 'a member, though nobody has written down where it is'); assert(one('hers567890', 'new4567890'), 'a new one in its place is filled again'); assert(!one('pi34567890', 'his4567890')); assert(theOne({ people }, 'link', H + 'any', others));
});
test('a link says where to look, but cannot send anybody through a whole network', () => {
  assert.deepEqual(hinted({ homes: Array.from({ length: 5000 }, (_, i) => `http://10.0.${i >> 8}.${i & 255}:1`) }).length, 6); assert.deepEqual(hinted({ homes: [1, null, {}, 'javascript:alert(1)', 'http://a b', 'http://x.y/path', 'file:///etc', 'http://a.b:1', 'https://c.d'] }, new Set(['http://a.b:1'])), ['https://c.d']); for (const homes of [undefined, null, 'http://a.b', 5, {}]) assert.deepEqual(hinted({ homes }), []);
});
test('its only address says nothing for a while, and then works', async () => { const m = await machine(), { a } = await begin(m); a.home.close(); const port = await new Promise((ok) => { const s = net.createServer(() => {}); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); }); const held = [], stuck = net.createServer((k) => held.push(k)); await new Promise((ok) => stuck.listen(port, '127.0.0.1', ok)); a.home = holder(a, `ws://127.0.0.1:${port}`, { wait: 60, limit: 400 }); await until('it called', () => held.length); await new Promise((ok) => { stuck.close(ok); for (const k of held) k.unref(); setTimeout(ok, 50); }); const now = await machine({ port, dir: m.dir + 'x' }); await until('reached', () => a.home.saved, 4000); for (const k of held) k.destroy(); await a.close(); await now.stop(); await m.stop(); });
test('a line that dies without a word is noticed, and another is made', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m), w = await wire(m.port); a.home.close(); a.home = holder(a, w.url, { wait: 60, still: 600 }); await until('connected', () => a.home.saved); await sleep(1500); assert.equal(a.home.state, 'open'); const same_ = a.home; w.cut(); await a.set({ 'task:lost': { title: 'written into nothing' } }); await until('it arrives all the same', () => b.state.get('task:lost'), 5000); await until('saved', () => a.home.saved); assert.equal(a.home, same_); await a.close(); await b.close(); await w.stop(); await m.stop();
});
test('two people see each other\'s changes, and who is here', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m); await a.set({ 'task:1': { title: 'one' } }); await same(a, b); await b.set({ 'task:1': { done: true } }); await same(a, b);
  await until('they see each other', () => a.everyone().filter((p) => p.here).length === 2 && b.everyone().filter((p) => p.here).length === 2); await b.close(); await until('one left', () => a.everyone().filter((p) => p.here).length === 1); await a.close(); await m.stop();
});
test('work done apart comes together, and the machine confirms what it has saved', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m); await same(a, b); await m.stop(); await until('both notice', () => a.home.state !== 'open' && b.home.state !== 'open');
  await a.set({ 'task:a': { title: 'offline a' } }); await b.set({ 'task:b': { title: 'offline b' } }); assert.equal(a.home.saved, false); const again = await machine({ dir: m.dir, port: m.port }); await same(a, b); assert.equal(a.state.list('task').length, 2);
  await until('saved', () => a.home.saved && b.home.saved); await a.close(); await b.close(); await again.stop();
});
test('the machine dies with its disk: a blank one is refilled, and a newcomer gets everything from it', async () => {
  const m = await machine(), { a, link } = await begin(m); for (let i = 0; i < 30; i++) await a.set({ ['task:' + i]: { title: 't' + i } }); await until('saved', () => a.home.saved); await m.stop(); const blank = await machine({ port: m.port }); await until('refilled', () => a.home.saved, 8000); await a.close();
  const c = await member(link, 'Cy', blank); await until('all there', () => c.state.list('task').length === 30); assert.equal(c.people.size, 2); await c.close(); await blank.stop();
});
test('a machine restored from an old backup is brought up to date by whoever connects', async () => {
  const m = await machine(), { a, link } = await begin(m); await a.set({ 'task:1': { title: 'old' } }); await until('saved', () => a.home.saved); await m.stop(); const backup = place(); fs.cpSync(m.dir, backup, { recursive: true });
  const m2 = await machine({ dir: m.dir, port: m.port }); await until('back', () => a.home.state === 'open'); await a.set({ 'task:1': { title: 'new' }, 'task:2': { title: 'newer' } }); await until('saved', () => a.home.saved); await m2.stop(); const old = await machine({ dir: backup, port: m.port }); await until('saved again', () => a.home.saved); await a.close();
  const c = await member(link, 'Cy', old); await until('new', () => c.state.get('task:1')?.title === 'new' && c.state.get('task:2')); await c.close(); await old.stop();
});
test('coming back reads only what is new; a copy that lost its disk but not its place starts over by itself', async () => {
  const m = await machine(), { a, link } = await begin(m), store = memory(), me = await person('Bo'); for (let i = 0; i < 40; i++) await a.set({ ['task:' + i]: { title: 't' + i } }); let b = await member(link, 'Bo', m, { me, store }); await same(a, b); await b.close(); await a.set({ 'task:x': { title: 'x' } });
  let got = 0; const wire = memory([...store.at ? [] : []]); void wire; b = await Space.open({ link, me, store: { ...store, load: store.load, cursors: async () => store.at, setCursor: async (l, n) => { store.at[l] = n; }, add: async (list) => { got += list.length; return store.add(list); } } }); b.home = holder(b, m.url, { wait: 60 }); await until('x', () => b.state.get('task:x')); assert(got <= 2, 'read ' + got); await b.close();
  const lost = memory(); lost.at = { ...store.at }; b = await Space.open({ link, me, store: lost }); b.home = holder(b, m.url, { wait: 60 }); await until('all of it again', () => b.state.list('task').length === 41); await b.close(); await a.close(); await m.stop();
});
test('live messages reach everyone or only the one they are for, once, and are never kept', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m), c = await member(link, 'Cy', m); await until('all here', () => a.sessions.size === 2 && b.sessions.size === 2 && c.sessions.size === 2); const got = { b: [], c: [] }, before = a.history.log.size;
  b.on('say:hi', (d, f) => got.b.push([d, f.by])); c.on('say:hi', (d) => got.c.push(d)); await a.say('hi', 1); await a.say('hi', 2, b.sid); await until('b has both', () => got.b.length === 2); await sleep(60); assert.deepEqual(got.c, [1]); assert.equal(got.b[0][1], a.me.pub); assert.equal(a.history.log.size, before);
  const again = got.b.length; let caught = null; const pass = b.hear.bind(b); b.hear = (x, l) => { caught = [x, l]; return pass(x, l); }; await a.say('hi', 3); await until('three', () => got.b.length === again + 1); await pass(...caught); await pass({ ...caught[0], n: caught[0].n + 5 }, caught[1]); assert.equal(got.b.length, again + 1); // said again by someone else, it is not heard again
  for (const s of [a, b, c]) await s.close(); await m.stop();
});
test('two tabs and the outside world reach each other through one connection', async () => {
  const m = await machine(), { a, link } = await begin(m), me = await person('Bo'), hidden = await member(link, 'Bo', m, { me }), t1 = tabs(hidden), tab = await Space.open({ link, me }), t2 = tabs(tab); await until('tab has it', () => tab.people.size === 2); await tab.set({ 'task:1': { title: 'from a tab' } }); await same(a, hidden, tab);
  const got = []; a.on('say:hi', (d) => got.push(d)); tab.on('say:hi', (d) => got.push('tab ' + d)); await tab.say('hi', 'x'); await a.say('hi', 'y'); await until('both ways', () => got.length === 2); assert.deepEqual(got.sort(), ['tab y', 'x']); t2.close(); t1.close(); for (const s of [a, hidden, tab]) await s.close(); await m.stop();
});
test('undo and redo are new changes that others see', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m); await a.set({ 'task:1': { title: 'one', n: 1 } }); await a.set({ 'task:1': { title: 'two' } }); await a.undo(); assert.equal(a.state.get('task:1').title, 'one'); await a.undo(); assert.equal(a.state.get('task:1'), null); await same(a, b); await a.redo(); await a.redo(); assert.equal(a.state.get('task:1').title, 'two'); assert.equal(a.state.get('task:1').n, 1); await same(a, b); await a.close(); await b.close(); await m.stop();
});
test('a hundred changes a second from three people at once all arrive', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m), c = await member(link, 'Cy', m); await same(a, b, c); const t = Date.now(); await Promise.all([a, b, c].map(async (s, k) => { for (let i = 0; i < 100; i++) { await s.set({ [`task:${i % 20}`]: { ['by' + k]: i, last: k } }); await sleep(2); } })); await same(a, b, c); await until('saved', () => a.home.saved && b.home.saved && c.home.saved); const took = Date.now() - t; for (const s of [a, b, c]) await s.close(); await m.stop(); return `${took} ms`;
});
// --- found by a second pair of eyes (Astra), each once a way to lose work
test('a disk that refuses for a moment loses nothing: what it missed is written with the next change', async () => {
  const me = await person('Ana'), link = await newSpace(me), store = memory(), add = store.add; let full = false, said = 0; store.add = async (l) => { if (full) throw Error('disk full'); return add(l); };
  const a = await Space.open({ link, me, store }); a.on('trouble', () => said++); await a.join(); full = true; await a.set({ 'task:1': { title: 'one' } }); await a.set({ 'task:2': { title: 'two' } }); full = false; await a.set({ 'task:3': { title: 'three' } }); await a.close(); assert(said >= 1);
  const again = await Space.open({ link, me, store }); assert.deepEqual(again.state.list('task').map((x) => x.title), ['one', 'two', 'three']); await again.close();
});
test('undo after two quick changes goes back one step at a time', async () => {
  const me = await person('Ana'), a = await Space.open({ link: await newSpace(me), me }); await a.join(); await a.set({ 'task:1': { title: 'zero' } }); await Promise.all([a.set({ 'task:1': { title: 'one' } }), a.set({ 'task:1': { title: 'two' } })]); await a.undo(); assert.equal(a.state.get('task:1').title, 'one'); await a.undo(); assert.equal(a.state.get('task:1').title, 'zero');
  await a.set({ 'task:1': { title: 'x' } }); await Promise.all([a.undo(), a.undo()]); assert.equal(a.state.get('task:1'), null); await a.redo(); assert.equal(a.state.get('task:1').title, 'zero'); await a.close();
});
test('closing waits for what is still being written', async () => {
  const me = await person('Ana'), link = await newSpace(me), store = memory(), add = store.add; store.add = async (l) => { await sleep(30); return add(l); }; const a = await Space.open({ link, me, store }); await a.join(); const p = [a.set({ 'task:1': { title: 'one' } }), a.set({ 'task:2': { title: 'two' } })]; await a.close(); const saved = store.saved.length; await Promise.all(p); assert.equal(saved, 3);
});
test('a change made while a machine is being caught up reaches it before it says "saved"', async () => {
  const m = await machine(), me = await person('Ana'), link = await newSpace(me), a = await Space.open({ link, me }); await a.join(); for (let i = 0; i < 60; i++) await a.set({ ['task:' + i]: { title: 't' + i } });
  const mark = a.mark.bind(a); let once = false; a.mark = async (e) => { const x = await mark(e); if (!once) { once = true; await a.set({ 'task:late': { title: 'late' } }); } return x; }; a.home = holder(a, m.url, { wait: 60 }); await until('saved', () => a.home.saved); const kept = m.h.rooms.get(a.address).list.length; assert.equal(kept, a.history.log.size); await a.close(); await m.stop();
});
test('a machine that has no more room never says "saved"', async () => {
  const m = await machine({ most: 9000 }), { a } = await begin(m); await a.set({ 'task:1': { title: 'x'.repeat(9000) } }); await until('it says so', () => a.home.no); await sleep(150); assert.equal(a.home.saved, false); await a.close(); await m.stop();
});
test('a disk that takes only part of a write is written to until it has all of it', async () => {
  const m = await machine(), { a, link } = await begin(m); await until('open', () => a.home.saved); const real = fs.writeSync; let cut = 0; fs.writeSync = (fd, data, at = 0, n) => { if (fd !== m.h.rooms.get(a.address)?.fd) return n === undefined ? real(fd, data) : real(fd, data, at, n); const b = Buffer.from(data); const some = Math.max(1, Math.ceil((b.length - at) / 3)); cut++; return real(fd, b, at, some); };
  try { for (let i = 0; i < 5; i++) await a.set({ ['task:' + i]: { title: 'part ' + i } }); await until('saved', () => a.home.saved); } finally { fs.writeSync = real; } assert(cut > 5); await a.close(); await m.stop(); const again = await machine({ dir: m.dir }), c = await member(link, 'Cy', again); await until('all of it', () => c.state.list('task').length === 5); await c.close(); await again.stop();
});
// --- strangers and bad luck
const raw = (port) => new Promise((ok, no) => { const w = new WebSocket(`ws://127.0.0.1:${port}`), got = []; w.got = got; w.onmessage = (e) => got.push(JSON.parse(e.data)); w.onopen = () => ok(w); w.onerror = no; w.gone = new Promise((r) => (w.onclose = (e) => r(e.code))); });
test('a stranger is turned away, whatever they send, and the machine goes on', async () => {
  const m = await machine(), { a } = await begin(m), eve = await newKey(), other = await newKey();
  for (const junk of ['{', 'null', '[]', '5', '"x"', '{"open":1}', '{"open":{"room":"x"}}', '{"put":["x"]}', JSON.stringify({ open: { room: a.address, me: eve.pub, sid: 's', door: a.door.pub }, door: 'x', mine: 'x' }), 'x'.repeat(30000), JSON.stringify({ open: { room: '../../etc/passwd'.padEnd(43, 'x'), me: eve.pub, sid: 's', door: eve.pub }, door: 'x', mine: 'x' }), '{"cards":[]}', '{"hall":[]}']) { const w = await raw(m.port); w.send(junk); assert((await Promise.race([w.gone, sleep(3000).then(() => 'still open')])) !== 'still open', junk.slice(0, 40)); }
  const knock = async (w, { me = eve, door = other, says = door.pub, room = a.address, first } = {}) => { await until('hello', () => w.got.some((x) => x.hello)); const said = toBytes(`${w.got.findLast((x) => x.hello).hello.nonce}|${room}|${says}|${me.pub}|s`); w.send(JSON.stringify({ open: { room, me: me.pub, sid: 's', door: says, ...(first && { first }) }, door: b64(await sign(unb64(door.seed), said)), mine: b64(await sign(unb64(me.seed), said)) })); };
  const w = await raw(m.port); await knock(w, { says: a.door.pub }); await w.gone; assert.equal(w.got.length, 1); // says it has the key, and does not: hears nothing
  const v = await raw(m.port); await knock(v); await until('told', () => v.got.length === 2); assert.deepEqual(v.got[1], { behind: true }); v.send(JSON.stringify({ cards: [null, 5, {}, { r: 1, n: 1, door: other.pub, admins: [eve.pub], by: eve.pub, sig: 'x' }] })); await knock(v); await until('told again', () => v.got.length === 3); assert.deepEqual(v.got[2], { behind: true }); assert.equal(m.h.rooms.get(a.address).lock.door, a.door.pub); v.send(JSON.stringify({ put: ['x'] })); await v.gone; assert.equal(v.got.length, 3); // a key of their own: no more than that it is not known
  const u = await raw(m.port); await knock(u, { room: eve.pub, first: [eve.pub, other.pub] }); await u.gone; assert.match(u.got[1].no, /does not keep/); // a canvas that did not begin as they say
  // what a member once sent cannot be used by anyone else, on another connection
  const seen = []; const spy = new WebSocket(m.url); let first; spy.onmessage = (e) => { seen.push(JSON.parse(e.data)); first ??= seen[0]; }; await until('hello', () => first); const said = `${first.hello.nonce}|${a.address}|${a.door.pub}|${a.me.pub}|zz`, open = JSON.stringify({ open: { room: a.address, me: a.me.pub, sid: 'zz', door: a.door.pub }, door: b64(await sign(a.door.seed, toBytes(said))), mine: b64(await sign(unb64(a.me.seed), toBytes(said))) }); const w2 = await raw(m.port); await until('hello', () => w2.got.length); w2.send(open); await w2.gone; assert.equal(w2.got.length, 1); spy.close();
  assert.deepEqual(spacesIn(m.dir), [a.address + '.space']); await a.set({ 'task:1': { title: 'still fine' } }); await until('saved', () => a.home.saved); await a.close(); await m.stop();
});
test('broken frames, half requests and floods of connections do not stop it', async () => {
  const m = await machine(), { a } = await begin(m), head = (x) => `GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${x}\r\nSec-WebSocket-Version: 13\r\n\r\n`, ok = Buffer.alloc(16, 7).toString('base64'), send = (first, then) => new Promise((r) => { const s = net.connect(m.port, '127.0.0.1', () => { s.write(first); if (then) setTimeout(() => s.write(then), 15); }); s.on('data', () => {}); s.on('error', r); s.on('close', r); setTimeout(() => { s.destroy(); r(); }, 250); });
  await Promise.all([send('GET / HTTP/1.1\r\n\r\n'), send('\0\0\0\0'), send(head('short')), send(head(ok), Buffer.from([0x81, 5, 1, 2])), send(head(ok), Buffer.from([0x81, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])), send(head(ok), Buffer.from([0xf1, 0x80, 0, 0, 0, 0])), send(head(ok), Buffer.from([0x80, 0x80, 0, 0, 0, 0])), send(head(ok), Buffer.from([0x82, 0x81, 0, 0, 0, 0, 1])), send(head(ok), Buffer.concat(Array(5000).fill(Buffer.from([0x01, 0x80, 0, 0, 0, 0])))), ...Array.from({ length: 150 }, () => send(head(ok)))]);
  await a.set({ 'task:1': { title: 'fine' } }); await until('saved', () => a.home.saved); await until('nothing of theirs is left open', () => m.open() <= 1); await a.close(); await m.stop();
});
test('a member cannot crash it, fill it with rubbish, or take another\'s place', async () => {
  const m = await machine({ most: 200_000 }), { a, link } = await begin(m), b = await member(link, 'Bo', m); await same(a, b); const ws = () => [...m.h.rooms.values()][0].live.get(b.sid).ws; for (const junk of [{ put: [null, 5, {}, '../x', 'a b', ''] }, { put: 'x' }, { say: 5, sid: b.sid, n: 1 }, { say: 'x', sid: a.sid, n: 1 }, { say: 'x', sid: b.sid, n: 1, to: 'nobody' }, {}, []]) ws().onmessage(JSON.stringify(junk));
  const before = [...m.h.rooms.values()][0].list.length; for (const x of 'AB') ws().onmessage(JSON.stringify({ put: [`${x.repeat(12)}.${x.repeat(40)}.${x.repeat(150_000)}`] })); await sleep(50); assert.equal([...m.h.rooms.values()][0].list.length, before + 1); // rubbish that fits is kept (it cannot tell) but has a limit
  const c = await Space.open({ link, me: await person('Cy'), sid: a.sid }); c.home = holder(c, m.url, { wait: 60 }); await sleep(150); assert.notEqual(c.home.state, 'open'); assert.equal([...m.h.rooms.values()][0].live.get(a.sid).me, a.me.pub); await c.close(); const d = await member(link, 'Di', m); await until('a newcomer is not stopped by the rubbish', () => d.people.size >= 3); for (const s of [a, b, d]) await s.close(); await m.stop();
});
test('a write cut off by a crash costs that write only', async () => {
  const m = await machine(), { a, link } = await begin(m); await a.set({ 'task:1': { title: 'one' } }); await until('saved', () => a.home.saved); await a.close(); await m.stop(); const file = path.join(m.dir, a.address + '.space'); fs.appendFileSync(file, 'AAAAcutoff'); const again = await machine({ dir: m.dir }); const b = await member(link, 'Bo', again); await until('there', () => b.state.get('task:1')); await b.set({ 'task:2': { title: 'two' } }); await until('saved', () => b.home.saved); await b.close(); await again.stop(); const lines = fs.readFileSync(file, 'utf8').split('\n'); assert(!lines.some((l) => l.includes('cutoff'))); assert.equal(lines.at(-1), '');
  const third = await machine({ dir: m.dir }), c = await member(link, 'Cy', third); await until('both', () => c.state.get('task:1') && c.state.get('task:2')); await c.close(); await third.stop();
});
test('a machine that keeps only its own workspaces refuses others, and says so', async () => {
  const m = await machine({ may: () => false }), { a } = await begin(m, { wait: false }); await until('told', () => a.home.no); assert.match(a.home.no, /does not keep/); assert.equal(spacesIn(m.dir).length, 0); await a.close(); await m.stop();
});
test('a machine\'s link says whose it is', async () => {
  const m = await machine(), { a } = await begin(m), pc = await member(await a.invite({ kind: 'machine' }), 'Home PC', m); await until('seen', () => a.everyone().find((p) => p.machine)?.owner === a.me.pub); await pc.close(); await a.close(); await m.stop();
});
const only = process.argv[2]; await Promise.all(jobs.filter(([w]) => !only || w.includes(only)).map(([w, r]) => check(w, r))); 
await check('live words are heard in the order they were said, each once, even when they overtake each other on the way', async () => {
  const me = { ...(await newKey()), name: 'Ana' }, link = await newSpace(me), a = await Space.open({ link, me }), b = await Space.open({ link, me }); await a.join(); await b.receive(a.store.saved, {}); const got = [], kind = 'direct', b1 = b.attach({ kind, send() {}, changes() {}, close() {} }); b.on('say:t', (d) => got.push(d)); const on = []; a.attach({ kind, changes() {}, close() {}, send: (m) => on.push(m) });
  await Promise.all(Array.from({ length: 40 }, (_, i) => a.say('t', i % 7 ? i : { big: 'x'.repeat(300_000), i }))); const said = on.filter((m) => m.n > on[0].n - 1); assert.deepEqual(said.map((m) => m.n), said.map((m) => m.n).sort((x, y) => x - y)); for (const m of [...said, ...said]) b.hear(m, b1); await b.hearing; assert.deepEqual(got.map((d) => d.i ?? d), Array.from({ length: 40 }, (_, i) => i));
  got.length = 0; on.length = 0; for (let i = 0; i < 6; i++) await a.say('t', i); for (const i of [3, 0, 5, 1, 4, 2]) b.hear(on[i], b1); await b.hearing; assert.deepEqual([...got].sort(), [0, 1, 2, 3, 4, 5], 'none is lost when they come over two links');
  const cur = []; b.on('say:cursor', (d) => cur.push(d)); on.length = 0; for (let i = 0; i < 3; i++) await a.say('cursor', [i]); for (const i of [1, 0, 2]) b.hear(on[i], b1); await b.hearing; assert.deepEqual(cur, [[1], [2]]); await a.close(); await b.close();
});
done();
