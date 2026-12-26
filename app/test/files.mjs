// Files: cut into sealed parts that anyone may keep and pass on, and nobody can read or change without the record. Also against another
// program that keeps copies, with HOLDER=path.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { createHash, randomBytes } from 'node:crypto';
import { b64 } from '../src/core/bytes.mjs'; import { STEP, partsInMemory, partsOf } from '../src/core/files.mjs'; import { holder } from '../src/core/links.mjs'; import { Space, memory } from '../src/core/space.mjs';
import { Holder } from '../src/home/holder.mjs'; import { Shelf } from '../src/home/shelf.mjs'; import { accept } from '../src/home/ws.mjs'; import { check, done, freePort } from './check.mjs'; import { begin, give, member, person, sleep, until, welcome } from './crowd.mjs';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'files-')), running = new Set(); process.on('exit', () => { for (const p of running) p.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); }); let dirs = 0; const place = () => path.join(tmp, 'd' + dirs++), HOLDER = process.env.HOLDER ?? null;
async function machine({ dir = place(), port = null, files } = {}) {
  if (HOLDER) { port ??= await freePort(); const p = spawn(HOLDER, ['--port', String(port), '--dir', dir, '--open', ...(files ? ['--files', String(files)] : [])], { stdio: 'ignore' }), gone = new Promise((ok) => p.once('exit', ok)); running.add(p); await until('the machine runs', () => fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false)); return { dir, port, url: `ws://127.0.0.1:${port}`, stop: async () => { p.kill('SIGTERM'); await gone; running.delete(p); } }; }
  const h = new Holder({ dir, ...(files && { files }) }), s = http.createServer((q, r) => r.end('ok')); s.on('upgrade', (q, sock, head) => { const ws = accept(q, sock, head); if (ws) h.visit(ws, {}); }); await new Promise((ok) => s.listen(port ?? 0, '127.0.0.1', ok)); return { h, dir, port: s.address().port, url: `ws://127.0.0.1:${s.address().port}`, stop: async () => { h.close(); s.closeAllConnections(); await new Promise((r) => s.close(r)); } };
}
const bytes = async (blob) => Buffer.from(await blob.arrayBuffer()), some = (n, name = 'a.bin', type = 'application/x-test') => new File([randomBytes(n)], name, { type }), shelf = (m, s) => { try { return fs.readdirSync(path.join(m.dir, s.address + '.files')).filter((f) => !f.endsWith('.new')); } catch { return []; } };
const kept = (m, s, id) => until('kept there', () => { const there = new Set(shelf(m, s)); return partsOf(s.state.get(id)).every((h) => there.has(h)); }, 9000), sum = (b) => createHash('sha256').update(b).digest('hex'), jobs = [], test = (what, run) => jobs.push([what, run]), close = async (m, ...all) => { for (const s of all) await s.close(); await m?.stop(); };
/** Two copies that talk straight to each other. */
function wire(a, b) { const make = (me, other, kind) => ({ kind, peer: other.sid, send: (m) => queueMicrotask(() => other.arrive(me === a ? lb : la, JSON.parse(JSON.stringify(m)))), pass(m) { this.send(m); }, changes(list) { this.send({ has: list }); }, close() {} }), la = make(a, b, 'direct'), lb = make(b, a, 'direct'); a.attach(la); b.attach(lb); a.hello(la); b.hello(lb); return () => { a.detach(la); b.detach(lb); }; }

test('a file goes in on one computer and comes out the same on another, of any size', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m);
  for (const n of [0, 1, STEP - 1, STEP, STEP + 1, 3 * STEP + 77]) { const f = some(n, `f${n}.bin`), id = await a.files.add(f); await kept(m, a, id); await until('Bo knows of it', () => b.state.get(id)); const got = await b.files.open(id); assert.equal(got.name, f.name); assert.equal(got.type, f.type); assert.equal(got.size, n); assert.equal(sum(await bytes(got)), sum(await bytes(f))); assert.equal(partsOf(b.state.get(id)).length, Math.max(1, Math.ceil(n / STEP))); } await close(m, a, b);
});
test('the built desktop bundle survives a sealed transfer and a restart with the sender offline', async () => {
  const file = fs.readFileSync(new URL('../dist/home.mjs', import.meta.url));
  let m = await machine(), sender, reader;
  try {
    const { a, link } = await begin(m); sender = a;
    const start = performance.now(), id = await a.files.add(new File([file], 'home.mjs'));
    await kept(m, a, id);
    const upload = performance.now() - start;
    await close(m, sender); sender = null;
    m = await machine({ dir: m.dir });
    const then = performance.now();
    reader = await member(link, 'Bo', m);
    const restored = await bytes(await reader.files.open(id));
    const download = performance.now() - then;
    assert.deepEqual(restored, file);
    return `${file.length} bytes, save ${upload.toFixed()} ms, join and restore ${download.toFixed()} ms`;
  } finally { await close(m, ...[sender, reader].filter(Boolean)); }
});
test('the machine cannot read it, and keeps it when everyone has gone', async () => {
  const m = await machine(), { a, link } = await begin(m), words = 'nobody but us may read this '.repeat(20_000), id = await a.files.add(new File([words], 'diary.txt')); await kept(m, a, id); await a.close();
  const all = Buffer.concat(shelf(m, a).map((f) => fs.readFileSync(path.join(m.dir, a.address + '.files', f)))); assert(all.length > words.length && !all.includes('nobody but us')); assert(!fs.readFileSync(path.join(m.dir, a.address + '.space'), 'utf8').includes('diary')); const b = await member(link, 'Bo', m); assert.equal(await (await b.files.open(id)).text(), words); await close(m, b);
});
test('small files come to every copy by themselves; large ones when somebody opens them', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m); b.files.small = 1_000_000; const s = await a.files.add(some(300_000)), l = await a.files.add(some(1_500_000)); await kept(m, a, l); await until('the small one is here', () => b.files.here(s)); await sleep(500); assert.equal(await b.files.here(l), false); await b.files.open(l); assert.equal(await b.files.here(l), true); await close(m, a, b);
});
test('whoever waits for a file listens once, however long it takes, and not at all afterwards', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m), ears = () => ['ready', 'met'].map((e) => b.hears.get(e)?.size ?? 0), id = 'file:lost'; await a.set({ [id]: { name: 'lost.bin', type: '', size: 1, key: b64(randomBytes(32)), step: STEP, parts: [b64(randomBytes(32))] } }); await until('Bo knows of it', () => b.state.get(id));
  const before = ears(), stop = new AbortController(), got = b.files.open(id, { signal: stop.signal }).then(() => 'came', (e) => e.message); await sleep(1600); const now = ears(); assert(now.every((n, i) => n <= before[i] + 1), JSON.stringify([before, now])); stop.abort(); assert.equal(await got, 'Stopped.'); assert.deepEqual(ears(), before); await close(m, a, b);
});
test('nobody has it now: it waits, and comes when somebody does', async () => {
  const { a } = await begin(), b = await welcome(a), id = await a.files.add(some(700_000)); await give(a, b); let got = null; const p = b.files.open(id).then((f) => { got = f; }); await sleep(150); assert.equal(got, null); const apart = wire(a, b); await p; assert.equal(got.size, 700_000); apart(); await a.close(); await b.close();
});
test('it comes from several computers at once, and from another when one goes away in the middle', async () => {
  const { a } = await begin(), [b, c, d] = [await welcome(a), await welcome(a, 'Cy'), await welcome(a, 'Di')], file = some(5_000_000), id = await a.files.add(file); for (const s of [b, c, d]) { s.files.small = 0; await give(a, s); } for (const h of partsOf(a.state.get(id))) { const x = await a.store.parts.get(h); await b.store.parts.put(h, x); await c.store.parts.put(h, x); }
  const asked = { b: 0, c: 0 }; let apart = null; for (const [k, s] of Object.entries({ b, c })) { const hear = s.files.hear.bind(s.files); s.files.hear = async (m, l) => { if (m.need) { asked[k]++; await sleep(5); if (k === 'b' && asked.b > 5) return apart?.(); } return hear(m, l); }; } apart = wire(b, d); wire(c, d); const got = await d.files.open(id); assert.equal(sum(await bytes(got)), sum(await bytes(file))); assert(asked.b > 2 && asked.c > 2, JSON.stringify(asked)); for (const s of [a, b, c, d]) await s.close();
});
test('two, or three in a ring, who both lack it and ask each other first do not wait for one another', async () => {
  for (const n of [2, 3]) {
    const { a } = await begin(), all = await Promise.all(Array.from({ length: n }, (_, i) => welcome(a, 'P' + i))), file = some(700_000), id = await a.files.add(file); for (const s of all) { s.files.small = 0; await give(a, s); } for (const [i, s] of all.entries()) for (const o of all.slice(i + 1)) wire(s, o); for (const s of all) wire(a, s); await sleep(50);
    for (const [i, s] of all.entries()) for (const l of s.links) s.files.pace.set(l, { ms: l.peer === all[(i + 1) % n].sid ? 1 : 5000, busy: 0 }); // each asks the next one first
    const t = Date.now(), got = await Promise.race([Promise.all(all.map((s) => s.files.open(id))), sleep(5000)]); assert(got, `${n} people were still waiting after ${Date.now() - t} ms`); for (const f of got) assert.equal(sum(await bytes(f)), sum(await bytes(file))); for (const s of [a, ...all]) await s.close();
  }
});
test('a part that was changed on the way is not taken, and asked for elsewhere', async () => {
  const { a } = await begin(), b = await welcome(a), c = await welcome(a, 'Cy'), file = some(400_000), id = await a.files.add(file); await give(a, b); await give(a, c); for (const h of partsOf(a.state.get(id))) { const x = Uint8Array.from(await a.store.parts.get(h)); x[40] ^= 1; await c.store.parts.put(h, x); } wire(c, b); await sleep(50); assert.equal(await b.files.fetch(partsOf(a.state.get(id))[0]), null); wire(a, b); assert.equal(sum(await bytes(await b.files.open(id))), sum(await bytes(file))); for (const s of [a, b, c]) await s.close();
});
test('a blank machine in the place of a dead one gets the files again, from whoever has them', async () => {
  const m = await machine(), { a, link } = await begin(m), id = await a.files.add(some(900_000)); await kept(m, a, id); const b = await member(link, 'Bo', m); await until('Bo has it too', () => b.files.here(id)); await a.close(); await m.stop(); const n = await machine({ port: m.port }); await kept(n, b, id); await close(n, b);
});
test('two machines give each other what they lack, through whoever is connected to both', async () => {
  const m = await machine(), n = await machine(), { a } = await begin(m), id = await a.files.add(some(600_000)); await kept(m, a, id); const second = holder(a, n.url, { wait: 60 }); await kept(n, a, id); second.close(); await n.stop(); await close(m, a);
});
test('erased for good: gone from every copy and from the machine, which does not take it back', async () => {
  const m = await machine(), { a, link } = await begin(m), b = await member(link, 'Bo', m), id = await a.files.add(some(600_000, 'mistake.png')), other = await a.files.add(some(10_000)); await kept(m, a, id); await kept(m, a, other); await until('Bo has both', async () => await b.files.here(id) && b.files.here(other)); const parts = partsOf(a.state.get(id)), was = await b.store.parts.get(parts[0]); await a.erase([id], 'Erased a file');
  await until('gone there', () => !shelf(m, a).some((f) => parts.includes(f))); await until('gone at Bo’s', async () => !b.state.get(id) && !(await b.store.parts.has(parts)).length); assert.equal((await a.store.parts.has(parts)).length, 0); assert(await b.files.here(other)); await b.store.parts.put(parts[0], was); b.home.pass({ keep: [parts[0], b64(was)] }); await sleep(200); assert(!shelf(m, a).includes(parts[0])); await until('still in step', () => b.home.saved);
  await close(m, a, b); const again = await machine({ dir: m.dir }), c = await member(link, 'Cy', again); c.home.pass({ keep: [parts[0], b64(was)] }); await sleep(200); assert(!shelf(again, a).includes(parts[0]), 'also after it was started again'); assert(shelf(again, a).length > 0); await close(again, c);
});
test('a machine that is full says so, keeps what it has, and the rest goes on', async () => {
  const m = await machine({ files: 500_000 }), { a, link } = await begin(m), one = await a.files.add(some(200_000)); await kept(m, a, one); const two = await a.files.add(some(400_000)); await until('told', () => a.home.full); await sleep(150); assert(a.home.full, 'and it stays told'); await a.set({ 'task:1': { title: 'still saved' } }); await until('saved', () => a.home.saved); assert(shelf(m, a).length >= 1); assert.equal((await a.files.open(two)).size, 400_000); const b = await member(link, 'Bo', m); assert.equal(b.state.get('task:1').title, 'still saved'); await close(m, a, b);
});
test('nonsense about files stops nothing', async () => {
  const m = await machine(), { a, link } = await begin(m), id = await a.files.add(some(1000)); await kept(m, a, id); const n = shelf(m, a).length; for (const x of [{ keep: ['../../x', 'aa'] }, { keep: [b64(randomBytes(32)), 'AAAA'] }, { keep: [b64(randomBytes(32))] }, { keep: [null, null] }, { need: '../../etc/passwd' }, { need: b64(randomBytes(32)) }, { stock: ['x', null, 5] }, { stock: 'x' }, { file: [1, 2] }, { stocked: 'x' }]) a.home.pass(x); await sleep(150); assert.equal(shelf(m, a).length, n);
  await a.set({ 'file:bad': { name: 5, parts: ['x', null], key: 7 }, 'file:odd': { name: 'x', parts: [b64(randomBytes(32))], key: 'zz' } }); await assert.rejects(a.files.open('file:bad'), /no such file/); await assert.rejects(a.files.open('file:none'), /no such file/); await until('it goes on', () => a.home.saved); const b = await member(link, 'Bo', m); assert.equal((await b.files.open(id)).size, 1000); await close(m, a, b);
});
test('somebody who only looks can open files, and not add any; a guest can', async () => {
  const m = await machine(), { a } = await begin(m), id = await a.files.add(some(1000)); await kept(m, a, id); const v = await member(await a.invite({ role: 'viewer' }), 'Vi', m), g = await member(await a.invite({ role: 'guest' }), 'Gus', m); assert.equal((await v.files.open(id)).size, 1000); await assert.rejects(v.files.add(some(10)), /not change/); const own = await g.files.add(some(10)); await until('all see it', () => v.state.get(own)); await close(m, a, v, g);
});
test('a disk that is full: adding says so and leaves nothing behind; looking still works', async () => {
  const { a } = await begin(), full = () => Promise.reject(Error('QuotaExceeded')), b = await welcome(a), id = await a.files.add(some(300_000)); await give(a, b); b.store.parts.put = full; wire(a, b); assert.equal((await b.files.open(id)).size, 300_000); await assert.rejects(b.files.add(some(10, 'x.txt')), /no room for “x.txt”/); assert.equal(b.state.list('file').length, 1); await a.close(); await b.close();
});
test('the shelf of a machine: whole or not at all, and cleaned up after a crash', async () => {
  const dir = place(), s = new Shelf(dir, { most: 100 }), h = (x) => createHash('sha256').update(x).digest('base64url'); await Promise.all([s.put(h('a'), Buffer.from('a')), s.put(h('a'), Buffer.from('a'))]); await assert.rejects(s.put(h('b'), Buffer.alloc(200)), /no more room/); fs.writeFileSync(path.join(dir, h('c') + '.1.new'), 'half'); const t = new Shelf(dir); assert.deepEqual([...t.all], [[h('a'), 1]]); assert.equal(fs.readdirSync(dir).length, 1); fs.unlinkSync(path.join(dir, h('a'))); assert.equal(await t.get(h('a')), null); assert.equal(t.size, 0); await t.drop([h('a'), h('b')]);
});
test('what is erased goes from the disk also when it cannot be deleted at once; and a moment of trouble loses nothing', async () => {
  const dir = place(), s = new Shelf(dir), h = createHash('sha256').update('x').digest('base64url'), file = path.join(dir, h), { unlinkSync, promises } = fs, { readFile } = promises; await s.put(h, Buffer.from('x')); let no = 3;
  promises.readFile = (f, ...a) => (f === file ? Promise.reject(Object.assign(Error('too many open files'), { code: 'EMFILE' })) : readFile(f, ...a)); try { assert.equal(await s.get(h), null); } finally { promises.readFile = readFile; } assert.equal(String(await s.get(h)), 'x');
  fs.unlinkSync = (f) => { if (f === file && no-- > 0) throw Object.assign(Error('busy'), { code: 'EBUSY' }); return unlinkSync(f); }; try { await s.drop([h]); assert(fs.existsSync(file)); await until('it is gone', () => !fs.existsSync(file)); } finally { fs.unlinkSync = unlinkSync; }
});
const only = process.argv[2]; await Promise.all(jobs.filter(([w]) => !only || w.includes(only)).map(([w, r]) => check(w, r, 28_000))); done();
