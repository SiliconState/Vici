// The small machine, from outside: what must hold for any program that keeps copies.
// Runs the command in process.env.HOLDER (default: ../dist/holder),
// interacting ONLY via sockets, files, and OS signals (SIGKILL / SIGTERM).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { b64, toBytes, unb64 } from '../src/core/bytes.mjs';
import { newKey, sign } from '../src/core/crypto.mjs';
import { doorOf } from '../src/core/door.mjs';
import { newSpace, readLink } from '../src/core/invite.mjs';
import { holder, tabs } from '../src/core/links.mjs';
import { greet } from '../src/core/pair.mjs';
import { memory, Space } from '../src/core/space.mjs';
import { CARRY_CSP, FRAME_HEADERS, PAGE_CSP, HEARS } from '../src/extension/sealed.mjs';
import { FORMER, SITE } from '../src/name.mjs';
import { check, done, freePort, halfTaken } from './check.mjs';
import { Holder as RefHolder } from '../src/home/holder.mjs';
import { accept as refAccept } from '../src/home/ws.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOLDER_CMD = (process.env.HOLDER || path.join(HERE, '../dist/holder')).trim();
const [CMD_BIN, ...CMD_ARGS] = HOLDER_CMD.split(/\s+/);
if (!fs.existsSync(CMD_BIN)) { console.log('  (the small machine is not built here: node build.mjs --tiny)'); done(); }
const spacesIn = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.space'));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tiny-test-'));
const liveProcs = new Set();
process.on('exit', () => {
  for (const p of liveProcs) try { p.kill('SIGKILL'); } catch {}
  fs.rmSync(tmp, { recursive: true, force: true });
});

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (what, test, ms = 6000) => {
  const end = Date.now() + ms;
  while (!(await test())) {
    if (Date.now() > end) throw Error('never happened: ' + what);
    await sleep(10);
  }
};

let dirs = 0;
const place = () => path.join(tmp, 'h' + dirs++);

function httpGet(port, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: reqPath, method: 'GET', headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

function rawTcp(port, payload, waitMs = 1000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const s = net.connect(port, '127.0.0.1', () => s.write(payload));
    const timer = setTimeout(() => { s.destroy(); resolve({ closed: false, data: Buffer.concat(chunks) }); }, waitMs);
    s.on('data', (c) => chunks.push(c));
    s.on('error', () => { clearTimeout(timer); resolve({ closed: true, data: Buffer.concat(chunks) }); });
    s.on('close', () => { clearTimeout(timer); resolve({ closed: true, data: Buffer.concat(chunks) }); });
  });
}

async function machine({ dir = place(), port = null, open = true, only = null, most = null, web = null } = {}) {
  const p = port ?? (await freePort());
  const args = [...CMD_ARGS, '--port', String(p), '--dir', dir];
  if (only !== null) args.push('--only', only);
  else if (open) args.push('--open');
  if (most !== null) args.push('--most', String(most));
  if (web !== null) args.push('--web', web);

  const proc = spawn(CMD_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  liveProcs.add(proc);
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d.toString(); });
  const exited = new Promise((resolve) => proc.once('exit', (code, signal) => { liveProcs.delete(proc); resolve({ code, signal }); }));

  // Poll /health until ready.
  const deadline = Date.now() + 5000;
  let ready = false;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw Error(`holder exited early (${proc.exitCode}): ${stderr}`);
    try {
      const r = await httpGet(p, '/health');
      if (r.status === 200 && JSON.parse(r.body).holds === true) { ready = true; break; }
    } catch {}
    await sleep(15);
  }
  if (!ready) {
    try { proc.kill('SIGKILL'); } catch {}
    throw Error(`holder never became ready on port ${p}: ${stderr}`);
  }

  return {
    proc,
    dir,
    port: p,
    url: `ws://127.0.0.1:${p}`,
    exited,
    stderr: () => stderr,
    async stop() {
      if (proc.exitCode === null) proc.kill('SIGTERM');
      return await Promise.race([exited, sleep(3000).then(() => { try { proc.kill('SIGKILL'); } catch {} return exited; })]);
    },
    async crash() {
      if (proc.exitCode === null) proc.kill('SIGKILL');
      return await exited;
    },
  };
}

const person = async (name) => ({ ...(await newKey()), name });
async function member(link, name, at, { me, store, waitOpen = true } = {}) {
  const p = me ?? (await person(name));
  const s = await Space.open({ link, me: p, store: store ?? memory() });
  await s.join();
  if (at) s.home = holder(s, at.url, { wait: 60 });
  if (at && waitOpen) await until(`${name} is in`, async () => { if (!s.member) await s.join(); return s.member && s.home.saved; });
  return s;
}
const same = (...spaces) => until('all copies agree', () => new Set(spaces.map((s) => JSON.stringify([s.state.list('task'), [...s.people.keys()].sort()]))).size === 1);
/** A new canvas: whoever started it, their own link, and one that lets others in. */
const begin = async (at, opts = {}) => { const me = await person('Ana'), own = await newSpace(me), a = await member(own, 'Ana', at, { me, ...opts }); return { a, own, link: await a.invite() }; };

const raw = (port) => new Promise((ok, no) => {
  const w = new WebSocket(`ws://127.0.0.1:${port}`), got = [];
  w.got = got;
  w.onmessage = (e) => got.push(JSON.parse(e.data));
  w.onopen = () => ok(w);
  w.onerror = no;
  w.gone = new Promise((r) => (w.onclose = (e) => r(e.code)));
});

/** What a visitor sends to be let in: they sign the machine's number with the door's key and with their own. `first`, when they know it, says how the canvas began. */
async function openMsg(nonce, link, me, sid, { first = null, door: d = null, says = null, room = null } = {}) {
  const L = readLink(link), door = d ?? (await doorOf(L.key)), name = says ?? door.pub, at = room ?? L.address;
  const said = toBytes(`${nonce}|${at}|${name}|${me.pub}|${sid}`);
  return JSON.stringify({
    open: { room: at, me: me.pub, sid, door: name, had: {}, ...(first && { first }) },
    door: b64(await sign(door.seed, said)),
    mine: b64(await sign(unb64(me.seed), said)),
  });
}
/** Whoever started a canvas can say how it began: with their own key and its first door. */
const startOf = async (link, me) => [me.pub, (await doorOf(readLink(link).key)).pub];
/** Authenticate a raw WebSocket client using real door + member keys (no holder internals needed). */
async function rawAuthed(port, link, me, sid, more = {}) {
  const w = await raw(port);
  await until('hello', () => w.got.length >= 1);
  w.send(await openMsg(w.got[0].hello.nonce, link, me, sid, more));
  await until('end', () => w.got.some((m) => m.end));
  return w;
}

/** Minimal raw TCP WebSocket client (lets us set custom headers like X-Forwarded-For or pause reading). */
function tcpWsConnect(port, extraHeaders = '') {
  return new Promise((resolve, reject) => {
    const key = Buffer.alloc(16, 0x42).toString('base64');
    const sock = net.connect(port, '127.0.0.1', () => {
      sock.write(`GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n${extraHeaders}\r\n`);
    });
    let buf = Buffer.alloc(0);
    let upgraded = false;
    const msgs = [];
    let closed = false;
    let closeCode = null;
    const closeWaiters = [];
    const onClose = () => { closed = true; for (const r of closeWaiters.splice(0)) r(closeCode); };

    function sendText(str) {
      const payload = Buffer.from(str);
      const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
      const n = payload.length;
      let hdr;
      if (n < 126) hdr = Buffer.from([0x81, 0x80 | n]);
      else if (n < 65536) { hdr = Buffer.alloc(4); hdr[0] = 0x81; hdr[1] = 0x80 | 126; hdr.writeUInt16BE(n, 2); }
      else { hdr = Buffer.alloc(10); hdr[0] = 0x81; hdr[1] = 0x80 | 127; hdr.writeBigUInt64BE(BigInt(n), 2); }
      const masked = Buffer.allocUnsafe(n);
      for (let i = 0; i < n; i++) masked[i] = payload[i] ^ mask[i & 3];
      sock.write(Buffer.concat([hdr, mask, masked]));
    }

    function drainFrames() {
      while (buf.length >= 2) {
        const op = buf[0] & 0x0f;
        let len = buf[1] & 0x7f, at = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); at = 10; }
        if (buf.length < at + len) return;
        const body = buf.subarray(at, at + len);
        buf = buf.subarray(at + len);
        if (op === 1) msgs.push(JSON.parse(body.toString('utf8')));
        else if (op === 8 && body.length >= 2) closeCode = body.readUInt16BE(0);
      }
    }

    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const head = buf.subarray(0, idx).toString('utf8');
        if (!head.startsWith('HTTP/1.1 101')) { sock.destroy(); return reject(Error('upgrade failed: ' + head.split('\r\n')[0])); }
        upgraded = true;
        buf = buf.subarray(idx + 4);
        drainFrames();
        resolve({
          sock,
          msgs,
          sendText,
          isClosed: () => closed,
          gone: () => closed ? Promise.resolve(closeCode) : new Promise((r) => closeWaiters.push(r)),
          close: () => sock.destroy(),
        });
      } else {
        drainFrames();
      }
    });
    sock.on('close', onClose);
    sock.on('error', () => { if (!upgraded) reject(Error('tcp error')); onClose(); });
  });
}

const jobs = [];
const test = (what, run) => jobs.push([what, run]);

// --- 1..15: Ported from given/net-test.mjs (pure black-box) ---

test('the program says nothing of the computer it was built on', async () => {
  assert(!fs.readFileSync(CMD_BIN).includes(os.homedir()));
});

test('two people see each other\'s changes, and who is here', async () => {
  const m = await machine(), { a, link } = await begin(m);
  await until('a ready', () => a.home.saved);
  const b = await member(link, 'Bo', m);
  await a.set({ 'task:1': { title: 'one' } }); await same(a, b);
  await b.set({ 'task:1': { done: true } }); await same(a, b);
  await until('they see each other', () => a.everyone().filter((p) => p.here).length === 2 && b.everyone().filter((p) => p.here).length === 2);
  await b.close();
  await until('one left', () => a.everyone().filter((p) => p.here).length === 1);
  await a.close(); await m.stop();
});

test('work done apart comes together, and the machine confirms what it has saved', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m);
  await same(a, b); await m.stop();
  await until('both notice', () => a.home.state !== 'open' && b.home.state !== 'open');
  await a.set({ 'task:a': { title: 'offline a' } });
  await b.set({ 'task:b': { title: 'offline b' } });
  assert.equal(a.home.saved, false);
  const again = await machine({ dir: m.dir, port: m.port });
  await same(a, b);
  assert.equal(a.state.list('task').length, 2);
  await until('saved', () => a.home.saved && b.home.saved);
  await a.close(); await b.close(); await again.stop();
});

test('the machine dies with its disk (kill -9): a blank one is refilled, and a newcomer gets everything from it', async () => {
  const m = await machine(), { a, link } = await begin(m);
  for (let i = 0; i < 30; i++) await a.set({ ['task:' + i]: { title: 't' + i } });
  await until('saved', () => a.home.saved);
  await m.crash(); // SIGKILL
  const blank = await machine({ port: m.port });
  await until('refilled', () => a.home.saved, 8000);
  await a.close();
  const c = await member(link, 'Cy', blank);
  await until('all there', () => c.state.list('task').length === 30);
  assert.equal(c.people.size, 2);
  await c.close(); await blank.stop();
});

test('a machine restored from an old backup is brought up to date by whoever connects', async () => {
  const m = await machine(), { a, link } = await begin(m);
  await a.set({ 'task:1': { title: 'old' } });
  await until('saved', () => a.home.saved);
  await m.stop();
  const backup = place();
  fs.cpSync(m.dir, backup, { recursive: true });
  const m2 = await machine({ dir: m.dir, port: m.port });
  await until('back', () => a.home.state === 'open');
  await a.set({ 'task:1': { title: 'new' }, 'task:2': { title: 'newer' } });
  await until('saved', () => a.home.saved);
  await m2.stop();
  await until('noticed', () => a.home.state !== 'open'); // what it said it saved counts for that connection only
  const old = await machine({ dir: backup, port: m.port });
  await until('saved again', () => a.home.saved);
  await a.close();
  const c = await member(link, 'Cy', old);
  await until('new', () => c.state.get('task:1')?.title === 'new' && c.state.get('task:2'));
  await c.close(); await old.stop();
});

test('coming back reads only what is new; a copy that lost its disk but not its place starts over by itself', async () => {
  const m = await machine(), { a, link } = await begin(m), store = memory(), me = await person('Bo');
  await until('a open', () => a.home.state === 'open');
  for (let i = 0; i < 40; i++) await a.set({ ['task:' + i]: { title: 't' + i } });
  let b = await member(link, 'Bo', m, { me, store });
  await same(a, b); await b.close();
  await a.set({ 'task:x': { title: 'x' } });
  let got = 0;
  b = await Space.open({
    link, me,
    store: { ...store, load: store.load, cursors: async () => store.at, setCursor: async (l, n) => { store.at[l] = n; }, add: async (list) => { got += list.length; return store.add(list); } },
  });
  b.home = holder(b, m.url, { wait: 60 });
  await until('x', () => b.state.get('task:x'));
  assert(got <= 2, 'read ' + got);
  await b.close();
  const lost = memory(); lost.at = { ...store.at };
  b = await Space.open({ link, me, store: lost });
  b.home = holder(b, m.url, { wait: 60 });
  await until('all of it again', () => b.state.list('task').length === 41);
  await b.close(); await a.close(); await m.stop();
});

test('live messages reach everyone or only the one they are for, once, and are never kept', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m), c = await member(link, 'Cy', m);
  await until('all here', () => a.sessions.size === 2 && b.sessions.size === 2 && c.sessions.size === 2);
  const got = { b: [], c: [] }, before = a.history.log.size;
  b.on('say:hi', (d, f) => got.b.push([d, f.by]));
  c.on('say:hi', (d) => got.c.push(d));
  await a.say('hi', 1);
  await a.say('hi', 2, b.sid);
  await until('b has both', () => got.b.length === 2);
  await sleep(60);
  assert.deepEqual(got.c, [1]);
  assert.equal(got.b[0][1], a.me.pub);
  assert.equal(a.history.log.size, before);
  const again = got.b.length; let caught = null;
  const pass = b.hear.bind(b);
  b.hear = (x, l) => { caught = [x, l]; return pass(x, l); };
  await a.say('hi', 3);
  await until('three', () => got.b.length === again + 1);
  await pass(...caught);
  await pass({ ...caught[0], n: caught[0].n + 5 }, caught[1]);
  assert.equal(got.b.length, again + 1);
  for (const s of [a, b, c]) await s.close();
  await m.stop();
});

test('two tabs and the outside world reach each other through one connection', async () => {
  const m = await machine(), { a, link } = await begin(m), me = await person('Bo'), hidden = await member(link, 'Bo', m, { me });
  const t1 = tabs(hidden), tab = await Space.open({ link, me }), t2 = tabs(tab);
  await until('tab has it', () => tab.people.size === 2);
  await tab.set({ 'task:1': { title: 'from a tab' } });
  await same(a, hidden, tab);
  const got = [];
  a.on('say:hi', (d) => got.push(d));
  tab.on('say:hi', (d) => got.push('tab ' + d));
  await tab.say('hi', 'x');
  await a.say('hi', 'y');
  await until('both ways', () => got.length === 2);
  assert.deepEqual(got.sort(), ['tab y', 'x']);
  t2.close(); t1.close();
  for (const s of [a, hidden, tab]) await s.close();
  await m.stop();
});

test('undo and redo are new changes that others see', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m);
  await a.set({ 'task:1': { title: 'one', n: 1 } });
  await a.set({ 'task:1': { title: 'two' } });
  await a.undo(); assert.equal(a.state.get('task:1').title, 'one');
  await a.undo(); assert.equal(a.state.get('task:1'), null);
  await same(a, b);
  await a.redo(); await a.redo();
  assert.equal(a.state.get('task:1').title, 'two');
  assert.equal(a.state.get('task:1').n, 1);
  await same(a, b);
  await a.close(); await b.close(); await m.stop();
});

test('a hundred changes a second from three people at once all arrive', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m), c = await member(link, 'Cy', m);
  await same(a, b, c);
  const t = Date.now();
  await Promise.all([a, b, c].map(async (s, k) => {
    for (let i = 0; i < 100; i++) {
      await s.set({ [`task:${i % 20}`]: { ['by' + k]: i, last: k } });
      await sleep(2);
    }
  }));
  await same(a, b, c);
  await until('saved', () => a.home.saved && b.home.saved && c.home.saved);
  const took = Date.now() - t;
  for (const s of [a, b, c]) await s.close();
  await m.stop();
  return `${took} ms`;
});

test('a stranger is turned away, whatever they send, and the machine goes on', async () => {
  const m = await machine(), { a, own } = await begin(m), eve = await newKey(), other = await newKey(), hers = { pub: other.pub, seed: unb64(other.seed) };
  for (const junk of [
    '{', 'null', '[]', '5', '"x"', '{"open":1}', '{"open":{"room":"x"}}', '{"put":["x"]}',
    JSON.stringify({ open: { room: a.address, me: eve.pub, sid: 's', door: a.door.pub }, door: 'x', mine: 'x' }),
    'x'.repeat(30000),
    JSON.stringify({ open: { room: '../../etc/passwd'.padEnd(43, 'x'), me: eve.pub, sid: 's', door: eve.pub }, door: 'x', mine: 'x' }),
    '{"cards":[]}', '{"hall":[]}',
  ]) {
    const w = await raw(m.port);
    w.send(junk);
    assert((await Promise.race([w.gone, sleep(3000).then(() => 'still open')])) !== 'still open', junk.slice(0, 40));
  }
  // Says it has the key of the door, and does not: hears nothing
  const w = await raw(m.port);
  await until('hello', () => w.got.length);
  w.send(await openMsg(w.got[0].hello.nonce, own, eve, 's', { door: hers, says: a.door.pub }));
  assert.equal(await w.gone, 1008);
  assert.equal(w.got.length, 1);

  // A door of their own: told no more than that it is not known here, and nothing they add makes it known
  const v = await raw(m.port), nonce = () => v.got.findLast((x) => x.hello).hello.nonce;
  await until('hello', () => v.got.length);
  v.send(await openMsg(nonce(), own, eve, 's', { door: hers }));
  await until('told', () => v.got.length === 2);
  assert.deepEqual(v.got[1], { behind: true });
  v.send(JSON.stringify({ cards: [null, 5, {}, { r: 1, n: 1, door: other.pub, admins: [eve.pub], by: eve.pub, sig: 'x' }] }));
  v.send(await openMsg(nonce(), own, eve, 's', { door: hers }));
  await until('told again', () => v.got.length === 3);
  assert.deepEqual(v.got[2], { behind: true });
  v.send(JSON.stringify({ put: ['x'] }));
  assert.equal(await v.gone, 1008);

  // A canvas that did not begin as they say
  const u = await raw(m.port);
  await until('hello', () => u.got.length);
  u.send(await openMsg(u.got[0].hello.nonce, own, eve, 's', { door: hers, room: eve.pub, first: [eve.pub, other.pub] }));
  assert.equal(await u.gone, 1008);
  assert.match(u.got[1].no, /does not keep/);

  // Replay of a valid signed open on a different connection fails
  const seen = [];
  const spy = new WebSocket(m.url);
  let first;
  spy.onmessage = (e) => { seen.push(JSON.parse(e.data)); first ??= seen[0]; };
  await until('hello', () => first);
  const w2 = await raw(m.port);
  await until('hello', () => w2.got.length);
  w2.send(await openMsg(first.hello.nonce, own, a.me, 'zz'));
  assert.equal(await w2.gone, 1008);
  assert.equal(w2.got.length, 1);
  spy.close();

  assert.deepEqual(spacesIn(m.dir), [a.address + '.space']);
  await a.set({ 'task:1': { title: 'still fine' } });
  await until('saved', () => a.home.saved);
  await a.close(); await m.stop();
});

test('broken frames, half requests and floods of connections do not stop it', async () => {
  const m = await machine(), { a } = await begin(m);
  const head = (x) => `GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${x}\r\nSec-WebSocket-Version: 13\r\n\r\n`;
  const ok = Buffer.alloc(16, 7).toString('base64');
  const sendExpectClose = (first, then) => new Promise((resolve) => {
    let closedByServer = false;
    const s = net.connect(m.port, '127.0.0.1', () => {
      s.write(first);
      if (then) setTimeout(() => { if (!s.destroyed) s.write(then); }, 15);
    });
    s.on('data', () => {});
    s.on('end', () => { closedByServer = true; s.destroy(); });
    s.on('error', () => { closedByServer = true; });
    s.on('close', () => resolve(closedByServer));
    setTimeout(() => { s.destroy(); }, 1000);
  });
  const sendFlood = (first) => new Promise((r) => {
    const s = net.connect(m.port, '127.0.0.1', () => s.write(first));
    s.on('data', () => {}); s.on('error', r); s.on('close', r);
    setTimeout(() => { s.destroy(); r(); }, 200);
  });

  const closedResults = await Promise.all([
    sendExpectClose('GET / HTTP/1.1\r\n\r\n'),
    sendExpectClose('\0\0\0\0'),
    sendExpectClose(head('short')),
    sendExpectClose(head(ok), Buffer.from([0x81, 5, 1, 2])),
    sendExpectClose(head(ok), Buffer.from([0x81, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])),
    sendExpectClose(head(ok), Buffer.from([0xf1, 0x80, 0, 0, 0, 0])),
    sendExpectClose(head(ok), Buffer.from([0x80, 0x80, 0, 0, 0, 0])),
    sendExpectClose(head(ok), Buffer.from([0x82, 0x81, 0, 0, 0, 0, 1])),
    sendExpectClose(head(ok), Buffer.concat(Array(5000).fill(Buffer.from([0x01, 0x80, 0, 0, 0, 0])))),
  ]);
  assert(closedResults.every(Boolean), 'every broken request/frame must be closed by server: ' + JSON.stringify(closedResults));

  await Promise.all(Array.from({ length: 150 }, () => sendFlood(head(ok))));
  await a.set({ 'task:1': { title: 'fine' } });
  await until('saved', () => a.home.saved);
  const h = await httpGet(m.port, '/health');
  assert.equal(JSON.parse(h.body).ok, true);
  await a.close(); await m.stop();
});

test('a member cannot crash it, fill it with rubbish, or take another\'s place', async () => {
  const m = await machine({ most: 200_000 }), { a, link } = await begin(m), b = await member(link, 'Bo', m);
  await same(a, b);
  const rawB = await rawAuthed(m.port, link, await person('RawBo'), 'raw-bo-sid');
  for (const junk of [
    { put: [null, 5, {}, '../x', 'a b', ''] },
    { put: 'x' },
    { say: 5, sid: 'raw-bo-sid', n: 1 },
    { say: 'x', sid: a.sid, n: 1 },
    { say: 'x', sid: 'raw-bo-sid', n: 1, to: 'nobody' },
    {},
    [],
  ]) {
    rawB.send(JSON.stringify(junk));
  }
  const file = path.join(m.dir, a.address + '.space');
  const linesBefore = fs.readFileSync(file, 'utf8').trimEnd().split('\n').length;
  const big = (x) => `${x.repeat(12)}.${x.repeat(40)}.${x.repeat(150_000)}`, bigA = big('A'), bigB = big('B');
  rawB.send(JSON.stringify({ put: [bigA] }));
  rawB.send(JSON.stringify({ put: [bigB] }));
  await until('no room message', () => rawB.got.some((x) => x.no && /no more room/.test(x.no)));
  await until('ok received', () => rawB.got.filter((x) => x.ok !== undefined).length >= 2);
  const linesAfter = fs.readFileSync(file, 'utf8').trimEnd().split('\n');
  assert.equal(linesAfter.length, linesBefore + 1);
  assert(linesAfter.includes(bigA));
  assert(!linesAfter.includes(bigB));
  rawB.close();

  // Trying to take `a.sid` with a different key is refused with 1008.
  const c = await Space.open({ link, me: await person('Cy'), sid: a.sid });
  c.home = holder(c, m.url, { wait: 60 });
  await sleep(150);
  assert.notEqual(c.home.state, 'open');
  await c.close();
  // Verify `a` is still live and working.
  await a.set({ 'task:alive': { title: 'yes' } });
  await until('b sees alive', () => b.state.get('task:alive')?.title === 'yes');

  const d = await member(link, 'Di', m);
  await until('a newcomer is not stopped by the rubbish', () => d.people.size >= 3);
  for (const s of [a, b, d]) await s.close();
  await m.stop();
});

test('a write cut off by a crash (kill -9) costs that write only', async () => {
  const m = await machine(), { a, link } = await begin(m);
  await a.set({ 'task:1': { title: 'one' } });
  await until('saved', () => a.home.saved);
  await m.crash(); // SIGKILL immediately after ok!
  await a.close();

  const file = path.join(m.dir, a.address + '.space');
  fs.appendFileSync(file, 'AAAAcutoff');

  const again = await machine({ dir: m.dir });
  const b = await member(link, 'Bo', again);
  await until('there', () => b.state.get('task:1')?.title === 'one');
  await b.set({ 'task:2': { title: 'two' } });
  await until('saved', () => b.home.saved);
  await b.close(); await again.stop();

  const lines = fs.readFileSync(file, 'utf8').split('\n');
  assert(!lines.some((l) => l.includes('cutoff')));
  assert.equal(lines.at(-1), '');

  const third = await machine({ dir: m.dir }), c = await member(link, 'Cy', third);
  await until('both', () => c.state.get('task:1') && c.state.get('task:2'));
  await c.close(); await third.stop();
});

test('a machine that keeps only its own workspaces refuses others, and says so', async () => {
  const allowedMe = await person('Allowed'), allowedLink = await newSpace(allowedMe);
  const allowedAddr = readLink(allowedLink).address;
  const m = await machine({ open: false, only: allowedAddr });
  const { a } = await begin(m, { waitOpen: false });
  await until('told', () => a.home.no);
  assert.match(a.home.no, /does not keep/);
  assert.equal(spacesIn(m.dir).length, 0);
  await a.close();

  // Allowed workspace succeeds.
  const okMember = await member(allowedLink, 'Allowed', m, { me: allowedMe });
  await until('allowed saved', () => okMember.home.saved);
  assert.deepEqual(spacesIn(m.dir), [allowedAddr + '.space']);
  await okMember.close(); await m.stop();
});

test('a machine\'s link says whose it is', async () => {
  const m = await machine(), { a } = await begin(m);
  const pc = await member(await a.invite({ kind: 'machine' }), 'Home PC', m);
  await until('seen', () => a.everyone().find((p) => p.machine)?.owner === a.me.pub);
  await pc.close(); await a.close(); await m.stop();
});

// --- 16..22: Additional MUST requirements ---

test('HTTP /health, --web static files, /frame.html exact headers, no directory listing, traversal defense', async () => {
  const webRoot = place();
  const outsideFile = path.join(tmp, 'secret-outside.txt');
  fs.writeFileSync(outsideFile, 'TOP_SECRET');
  fs.mkdirSync(path.join(webRoot, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(webRoot, 'index.html'), '<h1>hi</h1>');
  fs.writeFileSync(path.join(webRoot, 'app.js'), 'console.log(1);');
  fs.writeFileSync(path.join(webRoot, 'style.css'), 'body{}');
  fs.writeFileSync(path.join(webRoot, 'frame.html'), '<p>sandboxed</p>');
  for (const f of ['show.html', 'carry.html']) fs.writeFileSync(path.join(webRoot, f), '<p>in a frame</p>');
  fs.writeFileSync(path.join(webRoot, 'sub', 'inside.txt'), 'inside');
  fs.symlinkSync(outsideFile, path.join(webRoot, 'escape-link.txt'));

  const m = await machine({ web: webRoot });

  const health = await httpGet(m.port, '/health');
  assert.equal(health.status, 200);
  assert.deepEqual(Object.keys(JSON.parse(health.body)), ['ok', 'holds', 'id', 'name']);
  assert.equal(health.headers['access-control-allow-origin'], undefined); assert.equal(health.headers.vary, 'Origin');
  assert.equal((await httpGet(m.port, '/health', { origin: 'https://evil.example' })).headers['access-control-allow-origin'], undefined);

  const idx = await httpGet(m.port, '/');
  assert.equal(idx.status, 200);
  assert.match(idx.headers['content-type'], /text\/html/);
  assert.equal(idx.body.toString(), '<h1>hi</h1>');

  const js = await httpGet(m.port, '/app.js');
  assert.equal(js.status, 200);
  assert.match(js.headers['content-type'], /javascript/);

  const css = await httpGet(m.port, '/style.css');
  assert.equal(css.status, 200);
  assert.match(css.headers['content-type'], /text\/css/);

  // Sealed exactly as everywhere else, and kept for good when asked for by the name of what is in it
  const frame = await httpGet(m.port, '/frame.html'), named = await httpGet(m.port, '/frame.html?0123456789ab');
  assert.equal(frame.body.toString(), '<p>sandboxed</p>');
  for (const r of [frame, named]) for (const [name, val] of Object.entries(FRAME_HEADERS)) assert.equal(r.headers[name], val, name);
  assert.equal(frame.headers['cache-control'], 'no-cache'); assert.match(named.headers['cache-control'], /immutable/);
  const front = await httpGet(m.port, '/');
  assert.equal(front.headers['content-security-policy'], PAGE_CSP); assert.equal(front.headers['permissions-policy'], HEARS['permissions-policy']); assert.match(front.headers['cache-control'], /no-cache/);

  // What stands in frames of the page itself may be there, and nowhere else
  assert.equal((await httpGet(m.port, '/show.html')).headers['content-security-policy'], PAGE_CSP.replace("frame-ancestors 'none'", "frame-ancestors 'self'"));
  { const { headers } = await httpGet(m.port, '/carry.html'); assert.equal(headers['content-security-policy'], CARRY_CSP); assert.equal(headers['permissions-policy'], HEARS['permissions-policy']); }

  // No directory listing
  const dirReq = await httpGet(m.port, '/sub');
  assert.equal(dirReq.status, 404);
  const dirSlash = await httpGet(m.port, '/sub/');
  assert.equal(dirSlash.status, 404);

  // Path traversal & odd encodings over raw TCP (avoiding Node URL normalization)
  for (const badPath of [
    '/../secret-outside.txt',
    '/%2e%2e/secret-outside.txt',
    '/%2E%2e/secret-outside.txt',
    '/sub/../../secret-outside.txt',
    '/..%2fsecret-outside.txt',
    '/..%5csecret-outside.txt',
    '/%c0%afsecret-outside.txt',
    '/index.html%00.txt',
    '/escape-link.txt',
  ]) {
    const res = await rawTcp(m.port, `GET ${badPath} HTTP/1.1\r\nHost: x\r\n\r\n`);
    const txt = res.data.toString('utf8');
    assert(!txt.includes('TOP_SECRET'), `leaked secret on ${badPath}`);
    assert(/^HTTP\/1\.1 40[034]/.test(txt), `expected 400/403/404 for ${badPath}, got: ${txt.slice(0, 60)}`);
  }

  await m.stop();
});

test('UDP STUN binding requests answer XOR-MAPPED-ADDRESS (IPv4 and IPv6) and ignore everything else', async () => {
  const m = await machine();

  async function stunQuery(family, host, extraAttr = Buffer.alloc(0)) {
    const sock = dgram.createSocket(family);
    await new Promise((r) => sock.bind(0, host, r));
    const localPort = sock.address().port;
    const tx = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const hdr = Buffer.alloc(20);
    hdr.writeUInt16BE(0x0001, 0);
    hdr.writeUInt16BE(extraAttr.length, 2);
    hdr.writeUInt32BE(0x2112a442, 4);
    tx.copy(hdr, 8);
    const req = Buffer.concat([hdr, extraAttr]);

    const reply = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('STUN timeout')), 2000);
      sock.once('message', (msg) => { clearTimeout(timer); resolve(msg); });
      sock.send(req, m.port, host);
    });
    sock.close();
    return { reply, tx, localPort };
  }

  // IPv4 STUN
  const v4 = await stunQuery('udp4', '127.0.0.1');
  assert.equal(v4.reply.length, 32);
  assert.equal(v4.reply.readUInt16BE(0), 0x0101);
  assert.equal(v4.reply.readUInt16BE(2), 12);
  assert.equal(v4.reply.readUInt32BE(4), 0x2112a442);
  assert.deepEqual(v4.reply.subarray(8, 20), v4.tx);
  assert.equal(v4.reply.readUInt16BE(20), 0x0020);
  assert.equal(v4.reply.readUInt16BE(22), 8);
  assert.equal(v4.reply[25], 0x01);
  assert.equal(v4.reply.readUInt16BE(26) ^ 0x2112, v4.localPort);
  const ip4 = [v4.reply[28] ^ 0x21, v4.reply[29] ^ 0x12, v4.reply[30] ^ 0xa4, v4.reply[31] ^ 0x42];
  assert.deepEqual(ip4, [127, 0, 0, 1]);

  // IPv4 STUN with SOFTWARE attribute (padded to 4 bytes)
  const swAttr = Buffer.from([0x80, 0x22, 0x00, 0x04, 0x74, 0x65, 0x73, 0x74]);
  const v4Attr = await stunQuery('udp4', '127.0.0.1', swAttr);
  assert.equal(v4Attr.reply.length, 32);

  // IPv6 STUN
  const v6 = await stunQuery('udp6', '::1');
  assert.equal(v6.reply.length, 44);
  assert.equal(v6.reply.readUInt16BE(0), 0x0101);
  assert.equal(v6.reply.readUInt16BE(2), 24);
  assert.equal(v6.reply[25], 0x02);
  assert.equal(v6.reply.readUInt16BE(26) ^ 0x2112, v6.localPort);
  const mask16 = Buffer.concat([Buffer.from([0x21, 0x12, 0xa4, 0x42]), v6.tx]);
  const ip6Bytes = Buffer.alloc(16);
  for (let i = 0; i < 16; i++) ip6Bytes[i] = v6.reply[28 + i] ^ mask16[i];
  const expectedLoopback6 = Buffer.alloc(16); expectedLoopback6[15] = 1;
  assert.deepEqual(ip6Bytes, expectedLoopback6);

  // Garbage / non-binding UDP is silently ignored
  const gSock = dgram.createSocket('udp4');
  let gotGarbageReply = false;
  gSock.on('message', () => { gotGarbageReply = true; });
  for (const junk of [Buffer.from('hello'), Buffer.alloc(20), Buffer.from([0x01, 0x01, 0, 0, 0x21, 0x12, 0xa4, 0x42, ...Array(12).fill(0)])]) {
    gSock.send(junk, m.port, '127.0.0.1');
  }
  await sleep(150);
  gSock.close();
  assert.equal(gotGarbageReply, false);

  await m.stop();
});

test('left as it is, it takes new canvases only from people on its network, and not from web pages that happen to be open there or from what speaks for others', async () => {
  const m = await machine({ open: false });
  const me = await person('Ana'), link = await newSpace(me), { address } = readLink(link), first = await startOf(link, me);

  async function tryOpen(extraHeader) {
    const c = await tcpWsConnect(m.port, extraHeader);
    await until('hello', () => c.msgs.length >= 1);
    c.sendText(await openMsg(c.msgs[0].hello.nonce, link, me, 's1', { first }));
    return c;
  }

  for (const hdr of [
    'X-Forwarded-For: 203.0.113.9\r\n',
    'Forwarded: for=203.0.113.9\r\n',
    'CF-Connecting-IP: 203.0.113.9\r\n',
    'True-Client-IP: 203.0.113.9\r\n',
    'X-Real-IP: 203.0.113.9\r\n',
    'Via: 1.1 proxy\r\n',
    'Origin: https://evil.example\r\n',
    `Origin: http://evil.example:${m.port}\r\n`,
    'Origin: null\r\n',
    `Origin: ${SITE}.evil.example\r\n`,
  ]) {
    const c = await tryOpen(hdr);
    const code = await c.gone();
    assert.equal(code, 1008, `expected 1008 with ${hdr.trim()}`);
    assert(c.msgs.some((x) => x.no && /does not keep/.test(x.no)));
    assert.equal(spacesIn(m.dir).length, 0);
  }

  // The canvas's own pages can, by whatever name people have for the machine
  for (const page of [SITE, ...FORMER, `http://localhost:${m.port}`, 'http://192.168.1.7:4747', 'http://pi.local:4747', 'chrome-extension://abcdefghijklmnopabcdefghijklmnop']) {
    const eve = await person('Eve'), own = await newSpace(eve), c = await tcpWsConnect(m.port, `Origin: ${page}\r\n`); await until('hello', () => c.msgs.length >= 1);
    c.sendText(await openMsg(c.msgs[0].hello.nonce, own, eve, 's1', { first: await startOf(own, eve) })); await until(page, () => c.msgs.some((x) => x.end)); c.close();
    const at = readLink(own).address; assert(spacesIn(m.dir).includes(at + '.space')); fs.rmSync(path.join(m.dir, at + '.space'));
    assert.equal((await httpGet(m.port, '/health', { origin: page })).headers['access-control-allow-origin'], page);
  }

  // Local visitor without forwarding header CAN create the workspace
  const local = await tryOpen('');
  await until('local opened', () => local.msgs.some((x) => x.end));
  assert.deepEqual(spacesIn(m.dir), [address + '.space']);
  local.close();

  // Now that the workspace exists on disk, even a forwarded visitor can open it!
  const ext = await tryOpen('X-Forwarded-For: 203.0.113.9\r\n');
  await until('existing opened via proxy', () => ext.msgs.some((x) => x.end));
  ext.close();

  await m.stop();
});

test('slow reader is dropped once 16 MB waits for it', async () => {
  const m = await machine();
  const me = await person('Ana'), link = await newSpace(me);
  const fast = await rawAuthed(m.port, link, me, 'fast-sid', { first: await startOf(link, me) });

  const slow = await tcpWsConnect(m.port);
  await until('slow hello', () => slow.msgs.length >= 1);
  slow.sendText(await openMsg(slow.msgs[0].hello.nonce, link, await person('Slow'), 'slow-sid'));
  await until('slow ready', () => slow.msgs.some((x) => x.end));

  // Stop reading from slow's TCP socket completely!
  slow.sock.pause();

  // Blast ~30 MB of live `say` frames (500 KB each) from `fast` -> fills TCP sendbuf + 16 MB app write_buf.
  const bigPayload = 'S'.repeat(500_000);
  for (let i = 0; i < 60; i++) {
    if (fast.got.some((x) => x.out === 'slow-sid')) break;
    fast.send(JSON.stringify({ say: bigPayload, sid: 'fast-sid', n: i + 1 }));
    await sleep(5);
  }

  await until('fast notified slow dropped', () => fast.got.some((x) => x.out === 'slow-sid'), 8000);
  slow.close();
  fast.close();
  await m.stop();
});

test('clean stop on SIGTERM closes visitors with 1001 and exits 0', async () => {
  const m = await machine();
  const me = await person('Ana'), link = await newSpace(me);
  const w = await rawAuthed(m.port, link, me, 'sigterm-sid', { first: await startOf(link, me) });
  const exitPromise = m.stop();
  const closeCode = await w.gone;
  const { code, signal } = await exitPromise;
  assert.equal(closeCode, 1001);
  assert.equal(code, 0, `expected exit code 0, got code=${code} signal=${signal}`);
});

test('disk format interoperability: HOLDER and given/holder.mjs take over each other\'s folder', async () => {
  const dir = place();
  // Step 1: start our HOLDER, create space + changes, stop.
  const m1 = await machine({ dir });
  const { a, link } = await begin(m1);
  await a.set({ 'task:1': { title: 'from-holder' } });
  await until('saved 1', () => a.home.saved);
  await a.close();
  await m1.stop();

  const file = path.join(dir, a.address + '.space');
  const logLine1 = fs.readFileSync(file, 'utf8').split('\n')[0];
  assert.equal(logLine1.replace(/^log [\w-]+ /, ''), [a.history.began.root, a.history.began.door].join(' ')); // how the canvas began, so that a new start of the program knows whom to believe

  // Step 2: start given/holder.mjs directly on the EXACT same folder!
  const refH = new RefHolder({ dir });
  const refSrv = http.createServer((q, r) => r.end('ok'));
  refSrv.on('upgrade', (q, sock, head) => { const ws = refAccept(q, sock, head); if (ws) refH.visit(ws, {}); });
  await new Promise((ok) => refSrv.listen(0, '127.0.0.1', ok));
  const refPort = refSrv.address().port;

  const b = await member(link, 'Bo', { url: `ws://127.0.0.1:${refPort}` });
  await until('ref sees task:1', () => b.state.get('task:1')?.title === 'from-holder');
  await b.set({ 'task:2': { title: 'from-ref-js' } });
  await until('ref saved task:2', () => b.home.saved);
  await b.close();
  refH.close(); refSrv.closeAllConnections(); await new Promise((r) => refSrv.close(r));

  // Verify log ID preserved
  const logLine2 = fs.readFileSync(file, 'utf8').split('\n')[0];
  assert.equal(logLine2, logLine1);

  // Step 3: start our HOLDER again on the same folder, verify both changes!
  const m2 = await machine({ dir });
  const c = await member(link, 'Cy', m2);
  await until('holder sees both', () => c.state.get('task:1')?.title === 'from-holder' && c.state.get('task:2')?.title === 'from-ref-js');
  await c.close();
  await m2.stop();
});

test('unwritable workspace closes visitors with 1011 and never says ok', async () => {
  const dir = place();
  fs.mkdirSync(dir, { recursive: true });
  const me = await person('FullDisk'), link = await newSpace(me), first = await startOf(link, me);
  const spaceFile = path.join(dir, readLink(link).address + '.space');
  fs.writeFileSync(spaceFile, `log abcdefghijkl ${first.join(' ')}\n`);
  fs.chmodSync(spaceFile, 0o400);

  const m = await machine({ dir });
  const w = await raw(m.port);
  await until('hello', () => w.got.length >= 1);
  w.send(await openMsg(w.got[0].hello.nonce, link, me, 'full-sid', { first }));
  const code = await w.gone;
  assert.equal(code, 1011);
  assert(!w.got.some((x) => x.ok !== undefined), 'must never say ok on failed disk write');

  // Server stays alive and healthy for other workspaces!
  const { a } = await begin(m);
  await a.set({ 'task:1': { title: 'other workspace fine' } });
  await until('other saved', () => a.home.saved);
  await a.close();
  await m.stop();
});

test('it says who it is, the same after a restart and at another address', async () => {
  const m = await machine(), one = await greet(`http://127.0.0.1:${m.port}`); assert.match(one.id, /^[\w-]{10}$/); assert.equal(JSON.parse((await httpGet(m.port, '/health')).body).id, one.id); await m.stop();
  const again = await machine({ dir: m.dir }); assert.deepEqual(await greet(`http://127.0.0.1:${again.port}`), one); await again.stop();
  const other = await machine(); assert.notEqual((await greet(`http://127.0.0.1:${other.port}`)).id, one.id); await other.stop();
});

test('another program has its UDP port: it says so, and holds canvases all the same', async () => {
  const taken = await halfTaken(), m = await machine({ port: taken.port }), { a } = await begin(m);
  await a.set({ 'task:1': { title: 'held' } });
  await until('saved', () => a.home.state === 'open' && a.home.saved);
  assert.match(m.stderr(), /UDP port \d+ cannot be used .*Everything else works/);
  await a.close(); await m.stop(); taken.close();
});

const onlyFilter = process.argv[2], left = jobs.filter(([w]) => !onlyFilter || w.includes(onlyFilter));
await Promise.all(Array.from({ length: 5 }, async () => { while (left.length) { const [w, r] = left.shift(); await check(w, r, 25_000); } }));
done();
