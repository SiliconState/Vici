// The browser without a window: going to rest, closing just as it is asked to start, and holding the ends of lines to other places.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawn } from 'node:child_process'; import { start } from '../dist/home.mjs'; import { check, done } from './check.mjs'; import { sleep } from './crowd.mjs'; import { peers } from '../src/home/lines.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'power-')), home = await start({ dir, models: false, local: true, port: 0, quiet: true }), { power } = home;
try {
  await check('idle tells everyone who was waiting, and the engine can work again', async () => {
    power.line = Promise.resolve({ say() {} }); const e = await power.engine({});
    try { const p = e.run([[0, 1]]); e.idle(); await assert.rejects(Promise.race([p, sleep(20)]), /stopped/); const next = e.run([[1, 2]]); power.all.get(power.n).hear({ b: 2, got: [[1, 2]] }); assert.deepEqual((await next).got, [[1, 2]]); } finally { e.stop(); power.line = null; }
  });
  await check('work that took too long is said to have, so that whoever sends it is helped no more', async () => {
    power.line = Promise.resolve({ say() {} }); const e = await power.engine({}); try { const p = e.run([[0, 1]]), q = e.run([[1, 1]]), { hear } = power.all.get(power.n); hear({ b: 1, got: [[0, null, 'It took too long.']], ms: 9, late: true }); hear({ b: 2, got: [[1, 1]], ms: 1 }); assert.deepEqual([(await p).late, (await q).late], [true, undefined]); } finally { e.stop(); power.line = null; }
  });
  await check('a new engine arriving as the last stops keeps the browser awake', async () => {
    let ended = false; power.rest = 10; power.now = { end() { ended = true; } }; power.line = Promise.resolve({ say() {} });
    const e = await power.engine({}), next = power.engine({}); e.stop(); const other = await next; await sleep(30); other.stop(); power.now = power.line = null; assert(!ended);
  });
  await check('a failed first send leaves no engine behind', async () => {
    power.line = Promise.resolve({ say() { throw Error('not sent'); } }); await assert.rejects(power.engine({}), /not sent/); power.line = null; assert.equal(power.all.size, 0);
  });
  await check('closing during the first clean up starts no browser afterwards', async () => {
    power.found = [process.execPath]; const opening = power.open().catch(() => {}); await power.close(); await opening; await power.swept; assert.equal(power.found.length, 1); assert(!fs.existsSync(power.dir));
  });
  await check('how it was started, which everybody on this computer can read, does not give away the key to it', async () => {
    const p = new power.constructor({ dir: path.join(dir, 'told') }); if (!p.there || process.platform !== 'linux') return 'not looked at here'; const { pid } = await p.open(), told = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split(/[\0 ]/); assert(told.some((a) => a.endsWith('start.html')), told.join(' ')); assert(!told.some((a) => /127\.0\.0\.1|#/.test(a)), told.join(' '));
    const page = path.join(told.find((a) => a.startsWith('--user-data-dir=')).slice(16), 'start.html'); assert.equal(fs.statSync(page).mode & 0o77, 0); assert.equal(fs.statSync(path.dirname(page)).mode & 0o77, 0); await p.close();
  });
  await check('a browser that starts while the last one is still going away keeps its files', async () => {
    const two = path.join(dir, 'two'), p = new power.constructor({ dir: two }); if (!p.there) return 'no browser that may be used here'; const first = await p.open(), sweep = p.sweep.bind(p); p.sweep = async (...x) => { await sleep(500); return sweep(...x); }; // its last parts are still writing
    first.end(); await p.open(); await p.swept; assert.equal(fs.readdirSync(two).length, 1); await p.close(); assert(!fs.existsSync(two), 'and nothing is left behind');
  });
  /** Two machines without a window, and a line between them: what each needs from the other goes from hand to hand here. */
  const pair = async (P, Q) => {
    const a = new P({ iceServers: [] }), b = new Q({ iceServers: [] }), early = [[], []], out = { a, b, got: [], back: [], lost: [] }, later = async (pc, list, x) => { if (pc.remoteDescription) await pc.addIceCandidate(x); else list.push(x); };
    a.onicecandidate = (e) => later(b, early[1], e.candidate); b.onicecandidate = (e) => later(a, early[0], e.candidate); const both = [new Promise((ok) => { out.x = a.createDataChannel('space'); out.x.onopen = ok; out.x.onmessage = (e) => out.back.push(e.data); out.x.onclose = () => out.lost.push('a'); }), new Promise((ok) => { b.ondatachannel = ({ channel }) => { out.y = channel; channel.onopen = ok; channel.onmessage = (e) => out.got.push(e.data); channel.onclose = () => out.lost.push('b'); }; })];
    await a.setLocalDescription(await a.createOffer()); await b.setRemoteDescription(a.localDescription); for (const x of early[1].splice(0)) await b.addIceCandidate(x); await b.setLocalDescription(await b.createAnswer()); await a.setRemoteDescription(b.localDescription); for (const x of early[0].splice(0)) await a.addIceCandidate(x); await Promise.all(both); return out;
  }, wait = async (what, test, ms = 8000) => { const end = Date.now() + ms; while (!test()) { if (Date.now() > end) throw Error('never happened: ' + what); await sleep(10); } };
  const one = new power.constructor({ dir: path.join(dir, 'one'), rest: 400 }), other = new power.constructor({ dir: path.join(dir, 'other'), rest: 400 });
  if (one.there) {
    await check('two machines without a window get a line to each other: words both ways, in order, and 20 MB without piling up', async () => {
      const l = await pair(peers(one), peers(other)); l.x.send('hello'); l.y.send('hello yourself, ä€😀'); await wait('both heard', () => l.got.length && l.back.length); assert.deepEqual([l.got[0], l.back[0]], ['hello', 'hello yourself, ä€😀']); assert.deepEqual([l.a.connectionState, l.b.connectionState], ['connected', 'connected']);
      const part = 'é'.repeat(30_000), n = 350, t = Date.now(); let i = 0, most = 0; l.got.length = 0; l.x.bufferedAmountLowThreshold = 200_000; const flush = () => { while (i < n && l.x.bufferedAmount < 1_000_000) { l.x.send(i++ + part); most = Math.max(most, l.x.bufferedAmount); } }; l.x.onbufferedamountlow = flush; flush(); await wait('all of it', () => l.got.length === n, 20_000); const ms = Date.now() - t; assert(l.got.every((x, k) => x === k + part)); assert(most < 1_100_000); await wait('nothing is left over', () => l.x.bufferedAmount === 0);
      l.x.onclose = () => l.lost.push('a'); l.a.close(); await wait('the other end hears of it', () => l.lost.includes('b')); assert.throws(() => l.x.send('more'), /not open/); l.b.close(); await wait('and the browsers go when they are no longer needed', () => !one.now && !other.now, 4000); return `${Math.round((n * 60) / 1000 / (ms / 1000))} MB/s`;
    });
    await check('the browser dies in the middle of it: the line has ended, and the next one gets a new browser', async () => { const l = await pair(peers(one), peers(one)), { pid } = one.now; let state = null; l.a.onconnectionstatechange = () => { state = l.a.connectionState; }; process.kill(pid, 'SIGKILL'); await wait('both ends know', () => l.lost.includes('a') && l.lost.includes('b')); assert.equal(state, 'failed'); await assert.rejects(l.a.createOffer(), /closed|stopped/); const again = await pair(peers(one), peers(one)); assert.notEqual(one.now.pid, pid); again.a.close(); again.b.close(); });
    await check('a line that was given up before the browser was there leaves nothing behind', async () => { const P = peers(other), a = new P({}); a.createDataChannel('space'); const offer = a.createOffer(); a.close(); await assert.rejects(offer, /closed/); await (await other.open()); await wait('nothing is left', () => other.all.size === 0); });
  }
  if (one.there) await check('closing at any moment of a start leaves nothing behind', async () => {
    for (const ms of [30, 120, 300, 700]) { const x = new power.constructor({ dir: path.join(dir, 'quick' + ms) }), opens = x.open().catch(() => null); await sleep(ms); await x.close(); await opens; await sleep(400); assert(!fs.existsSync(x.dir), `after ${ms} ms: ${fs.existsSync(x.dir) && fs.readdirSync(x.dir, { recursive: true }).slice(0, 5)}`); }
  });
  if (one.there && process.platform !== 'win32') await check('the program is killed, with no time for a last word: its browser goes too', async () => {
    const js = `import { start } from ${JSON.stringify(new URL('../dist/home.mjs', import.meta.url).href)}; const h = await start({ dir: ${JSON.stringify(path.join(dir, 'killed'))}, models: false, local: true, port: 0, quiet: true }); await h.browser.open(); console.log(h.browser.now.pid); setInterval(() => {}, 1000);`;
    const p = spawn(process.execPath, ['--input-type=module', '-e', js], { stdio: ['ignore', 'pipe', 'ignore'] }), pid = Number(await new Promise((ok, no) => { p.stdout.once('data', (d) => ok(String(d))); p.once('exit', () => no(Error('it did not start'))); setTimeout(no, 20_000, Error('no browser after 20 s')).unref(); })), alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
    assert(pid > 1 && alive()); p.kill('SIGKILL'); const t = Date.now(); while (alive() && Date.now() - t < 9000) await sleep(50); assert(!alive(), 'the browser is still there'); return `gone after ${Date.now() - t} ms`;
  });
  await one.close(); await other.close();
} finally { await home.close(); fs.rmSync(dir, { recursive: true, force: true }); }
done();
