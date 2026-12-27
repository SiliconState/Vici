// The program for a machine that stays on, as it is built: who may do what with it, and what becomes of it when it is moved, copied or left alone.
import assert from 'node:assert/strict'; import dgram from 'node:dgram'; import fs from 'node:fs'; import http from 'node:http'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path';
import { newKey } from '../src/core/crypto.mjs'; import { newSpace } from '../src/core/invite.mjs'; import { holder } from '../src/core/links.mjs'; import { greet, handOver } from '../src/core/pair.mjs'; import { Space } from '../src/core/space.mjs'; import { homesOf, wsOf } from '../src/core/connect.mjs'; import { machines } from '../src/models/models.mjs'; import { lenders } from '../src/models/lend.mjs';
import { execFileSync, spawn } from 'node:child_process'; import { EventEmitter, once } from 'node:events'; import https from 'node:https'; import { createSecureContext } from 'node:tls'; import { check, done, freePort, halfTaken } from './check.mjs'; import { sleep, until } from './chrome.mjs'; import { account, localHost, options, start } from '../dist/home.mjs'; import { Holder, LARGEST } from '../src/home/holder.mjs'; import { reply } from '../src/home/install.mjs'; import { constants } from 'node:buffer'; import { browsers, openWindow, screens } from '../src/home/window.mjs'; import { FORMER, NAME, SITE } from '../src/name.mjs';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'home-test-')), lan = Object.values(os.networkInterfaces()).flat().find((i) => !i.internal && i.family === 'IPv4')?.address; process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const home = async (name, o = {}) => start({ port: await freePort(), dir: path.join(tmp, name), models: false, quiet: true, name, ...o });
const person = async (name, link = null) => { const me = { ...(await newKey()), name }, s = await Space.open({ link: link ?? (await newSpace(me, { name: 'Test' })), me }); return s; };
const invite = (s, kind) => s.invite({ kind, hints: { name: 'Test' } });
const give = async (s, h) => { const got = await handOver(h.line, await invite(s, 'machine')); await s.set({ ['_canvas:home-' + got.pub.slice(0, 10)]: { name: got.name, urls: got.urls } }, `${got.name} holds this canvas now`); return got; };
const to = (s, h, p = h.port) => holder(s, `ws://127.0.0.1:${p}/`, { wait: 60 }), ready = (l) => until('connected', () => l.state === 'open' && l.saved);
// Each home may be a new server on a port used moments ago. Don't reuse the previous server's socket.
const ask = (port, url, { host = `localhost:${port}`, headers = {}, method = 'GET', at = '127.0.0.1' } = {}) => new Promise((ok, no) => { const r = http.request({ host: at, port, path: url, method, agent: false, headers: { host, ...headers } }, (a) => { let t = ''; a.on('data', (d) => (t += d)); a.on('end', () => ok({ code: a.statusCode, headers: a.headers, text: t })); }); r.on('error', no); r.end(); });
const parts = {};

parts.doors = async () => {
  await check('desktop localhost includes the default HTTP and HTTPS ports, never a different port or a numeric alias', () => {
    for (const [port, tls] of [[80, false], [443, true]]) {
      assert.equal(localHost('localhost', port, tls), 'localhost');
      assert.equal(localHost('localhost:' + port, port, tls), 'localhost');
      assert.equal(localHost('localhost', port, !tls), null);
      assert.equal(localHost('localhost:4747', port, tls), null);
      assert.equal(localHost('127.0.0.1', port, tls), '127.0.0.1');
    }
  });
  const h = await home('Den'), ana = await person('Ana'); await ana.join();
  await check('its one line lets its owner hand it a canvas; a wrong line does not, and nobody can repeat what they overheard', async () => {
    let heard = null; class Ear extends WebSocket { send(t) { heard = t; super.send(t); } } const got = await handOver(h.line, await invite(ana, 'machine'), { Socket: Ear }); assert.equal(got.name, 'Den'); assert.equal(h.me.canvases.length, 1); assert(!heard.includes(ana.address));
    await assert.rejects(handOver(h.line.replace(/=.{4}/, '=AAAA'), await invite(ana, 'machine')), /did not accept/); const said = await new Promise((ok) => { const w = new WebSocket(`ws://127.0.0.1:${h.port}/`); w.onmessage = (e) => { const m = JSON.parse(e.data); if (m.hello) w.send(heard); else ok(m); }; }); assert(said.no && !said.adopted); });
  await check('the line itself is told only to this computer, and only by its own name', async () => {
    const local = await ask(h.port, '/pair', { headers: { origin: `http://localhost:${h.port}`, 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'empty' } });
    assert.equal(local.code, 200); assert.equal(local.headers['cache-control'], 'no-store');
    assert.equal(local.headers['cross-origin-resource-policy'], 'same-origin');
    for (const headers of [{ origin: 'null' }, { origin: SITE }, { 'sec-fetch-dest': 'document' }, { 'sec-fetch-site': 'none' }, { host: 'localhost:99999' }]) {
      const r = await ask(h.port, '/pair', { headers }); assert.equal(r.code, 403); assert.deepEqual(JSON.parse(r.text), {});
    }
    assert.equal((await ask(h.port, '/pair')).code, 200); for (const o of [{ host: 'evil.example' }, { host: `evil.example:${h.port}` }, { headers: { 'x-forwarded-for': '1.2.3.4' } }, { headers: { 'cf-connecting-ip': '1.2.3.4' } }, ...(lan ? [{ at: lan, host: `localhost:${h.port}` }] : [])]) assert.equal((await ask(h.port, '/pair', o)).code, 403, JSON.stringify(o)); assert.equal((await ask(h.port, '/pair')).headers['access-control-allow-origin'], undefined); });
  await check('it serves the canvas and nothing else of this computer', async () => {
    const page = await ask(h.port, '/'); assert.equal(page.code, 200); assert(/script-src 'self'/.test(page.headers['content-security-policy']) && /frame-ancestors 'none'/.test(page.headers['content-security-policy'])); assert.equal(page.headers['permissions-policy'], 'unload=(self), microphone=(self), camera=(self), display-capture=(self)'); const f = await ask(h.port, '/frame.html'); assert(/^sandbox /.test(f.headers['content-security-policy'])); assert.equal(f.headers['connection-allowlist'], '()');
    for (const u of ['/../home.json', '/..%2fhome.json', '/%2e%2e/home.json', '//etc/passwd', '/home.json', '/canvases', `/.${NAME.toLowerCase()}/home.json`, '/frame.html/..', '/\\..\\home.json', '/%00', '/%']) assert.equal((await ask(h.port, u)).code, 404, u); assert.equal((await ask(h.port, '/', { method: 'POST' })).code, 405); });
  await check('compressed desktop assets and the plain fallback deliver exactly the built files', async () => {
    for (const file of ['canvas.js', 'frame.html', 'licenses.txt', 'offline.js']) {
      let expected = fs.readFileSync(new URL('../dist/web/' + file, import.meta.url));
      if (file === 'licenses.txt') {
        const notices = (await ask(h.port, '/licenses.txt')).text;
        assert(notices.startsWith(expected.toString()));
        assert(notices.includes(fs.readFileSync(new URL('../vendor/wasm-spindle/licenses/Spindle.txt', import.meta.url), 'utf8').trim()));
        expected = Buffer.from(notices);
      }
      for (const [accept, gzip] of [['br, gzip;q=0.5', true], ['gzip;q=0, identity', false], ['gzip', true]]) {
        const r = await fetch(`http://127.0.0.1:${h.port}/${file}`, { headers: { 'accept-encoding': accept } });
        assert.equal(r.headers.get('vary'), 'Accept-Encoding');
        assert.equal(r.headers.get('content-encoding'), gzip ? 'gzip' : null);
        assert.deepEqual(Buffer.from(await r.arrayBuffer()), expected);
      }
    }
    assert.equal((await ask(h.port, '/pair', { headers: { 'accept-encoding': 'gzip' } })).headers['content-encoding'], undefined);
  });
  await check('nonsense from the network does not stop it', async () => {
    const throws = ['\x00\x01\x02\x03', 'GET', 'GET / HTTP/9.9\r\n\r\n', `GET /${'a'.repeat(100_000)} HTTP/1.1\r\nHost: x\r\n\r\n`, 'GET / HTTP/1.1\r\nHost: x\r\nContent-Length: -5\r\n\r\n', `GET / HTTP/1.1\r\n${'X: y\r\n'.repeat(5000)}\r\n`, 'GET / HTTP/1.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: x\r\n\r\n', 'POST / HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\nZZZ\r\n', 'GET / HTTP/1.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nHost: x\r\n\r\n' + '\xff'.repeat(200)];
    await Promise.all([...throws, ...throws].map((t) => new Promise((ok) => { const s = net.connect(h.port, '127.0.0.1', () => { s.write(Buffer.from(t, 'latin1')); setTimeout(() => { s.destroy(); ok(); }, 250); }); s.on('error', ok); }))); assert.equal((await ask(h.port, '/health')).code, 200); });
  await check('it tells a member the address the world sees them at, and is silent to anything else', async () => { const u = dgram.createSocket('udp4'), got = []; u.on('message', (m) => got.push(m)); await new Promise((ok) => u.bind(0, '127.0.0.1', ok)); const q = Buffer.alloc(20); q.writeUInt16BE(1, 0); q.writeUInt32BE(0x2112a442, 4); q.write('0123456789ab', 8); for (const x of ['hello', q.subarray(0, 19), Buffer.alloc(20)]) u.send(x, h.port, '127.0.0.1'); await sleep(150); assert.equal(got.length, 0); u.send(q, h.port, '127.0.0.1'); await until('an answer', () => got.length === 1); assert.equal(got[0].readUInt16BE(0), 0x0101); assert.equal(got[0].subarray(8, 20).toString(), '0123456789ab'); u.close(); });
  await check('strangers on the internet cannot store things on it; people at home, and its own canvases, are let in from anywhere', async () => {
    const far = (s) => new Promise((ok) => { const said = [], w = holder(s, `ws://127.0.0.1:${h.port}/`, { wait: 60, Socket: class extends WebSocket { constructor(u) { super(u, { headers: { 'x-forwarded-for': '203.0.113.9' } }); } } }); s.on('links', () => { if (w.no) ok(w); }); s.on('ready', () => ok(w)); void said; }), eve = await person('Eve'); await eve.join(); const no = await far(eve); assert(/does not keep/.test(no.no)); no.close(); const ok = await far(ana); assert.equal(ok.state, 'open'); ok.close();
    const near = to(eve, h); await ready(near); near.close(); });
  await h.close();
};
/** Chrome keeps a connection or two in hand for its next question, and takes what it finds in them for the answer: its page then says “HTTP ERROR 400”, or a tool stays empty. */
parts.silent = async () => {
  const { createServer } = http; let h; http.createServer = (...a) => createServer({ connectionsCheckingInterval: 300 }, ...a); try { h = await home('Silent'); } finally { http.createServer = createServer; } // Node looks after them every half minute only
  await check('a connection on which nobody asks anything ends without a word, and so does half a question; nonsense hears that it is', async () => {
    const hears = (text) => new Promise((ok) => { let got = ''; const s = net.connect(h.port, '127.0.0.1', () => { if (text) s.write(text); }); s.on('data', (d) => (got += d)); s.on('error', () => {}); s.on('close', () => ok(got)); });
    assert.deepEqual(await Promise.all([hears(''), hears('GET / HT')]), ['', '']); assert.match(await hears('nonsense\r\n\r\n'), /^HTTP\/1\.1 400 /); }, 20_000);
  await h.close();
};
/** Who really asks: a page that happens to be open in the same browser, another account on this computer, or something that stands in front and speaks for the whole world. */
parts.front = async () => {
  const from = (origin) => class extends WebSocket { constructor(u) { super(u, { headers: { origin } }); } }, brings = async (h, origin) => { const s = await person('Eve'); await s.join(); const l = holder(s, `ws://127.0.0.1:${h.port}/`, { wait: 60, ...(origin && { Socket: from(origin) }) }); await until('an answer', () => l.no || l.saved); const got = l.no ?? 'kept'; l.close(); await s.close(); return got; };
  const pair = async (h, headers = {}, at = h.port) => (await ask(at, '/pair', { headers })).code, front = async (to, says) => { const s = says ? http.createServer((q, r) => { http.get({ host: '127.0.0.1', port: to(), path: q.url, headers: { ...q.headers, 'x-forwarded-for': q.socket.remoteAddress } }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); }).on('error', () => r.destroy()); }) : net.createServer((c) => { const o = net.connect(to(), '127.0.0.1'); for (const [x, y] of [[c, o], [o, c]]) x.pipe(y).on('error', () => x.destroy()); }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); return { port: s.address().port, url: `http://127.0.0.1:${s.address().port}`, close: () => { s.closeAllConnections?.(); s.close(); } }; };
  await check('a web page that is open on this computer cannot fill it with canvases, nor learn that it is there; the canvas itself can, from wherever it comes', async () => {
    const h = await home('Pages', { site: 'https://canvas.house.example/ours' }); for (const o of ['https://evil.example', `http://evil.example:${h.port}`, 'null', 'https://evil.example.', `${SITE}.evil.example`, 'file://']) { assert.match(await brings(h, o), /does not keep/, o); const r = await ask(h.port, '/health', { headers: { origin: o } }); assert.equal(r.headers['access-control-allow-origin'], undefined, o); assert.equal(r.headers.vary, 'origin'); }
    for (const o of [null, SITE, ...FORMER, 'https://canvas.house.example', `http://localhost:${h.port}`, 'http://192.168.1.7:4747', 'http://den.local:4747', 'chrome-extension://abcdefghijklmnopabcdefghijklmnop']) { assert.equal(await brings(h, o), 'kept', o); if (o) assert.equal((await ask(h.port, '/health', { headers: { origin: o } })).headers['access-control-allow-origin'], o); }
    const s = await person('Ana'); await s.join(); await give(s, h); const l = holder(s, `ws://127.0.0.1:${h.port}/`, { wait: 60, Socket: from('https://a.copy.example') }); await ready(l); l.close(); await s.close(); assert.equal(await pair(h), 200); assert.equal(await pair(h, { 'sec-fetch-site': 'cross-site' }), 403); assert.equal(await pair(h, { 'sec-fetch-site': 'same-origin' }), 200); await h.close();
  }, 20_000);
  await check('its line is for whoever runs it: not for others with an account on this computer, and not for the world through a web server that does not say for whom it asks', async () => {
    const me = process.getuid?.() ?? 1000, tries = { mine: [me, 200, 'kept'], another: [me + 1 > 1000 ? me + 1 : 1001, 403, 'kept'], server: [33, 403, 'no'], unknown: [null, 200, 'kept'] }; for (const [name, [uid, code, keeps]] of Object.entries(tries)) { const h = await home('Acc-' + name, { account: () => uid }); assert.equal(await pair(h), code, name); assert.match(await brings(h), keeps === 'kept' ? /^kept$/ : /does not keep/, name); await h.close(); }
    if (process.platform === 'linux') { const s = http.createServer((q, r) => { r.end(String(account(q.socket))); }), all = []; await new Promise((ok) => s.listen(0, ok)); for (const at of ['127.0.0.1', '127.8.9.1', '::1']) all.push((await ask(s.address().port, '/', { at }).catch(() => ({ text: String(me) }))).text); s.close(); assert.deepEqual(all, [me, me, me].map(String)); }
  }, 20_000);
  await check('it goes to its own address on the web now and then: if something there passes strangers off as people at this computer, nobody is taken for one', async () => {
    let port = 0; const silent = await front(() => port, false), says = await front(() => port, true), heard = []; port = await freePort(); let h = await home('Front', { port, urls: [silent.url], quiet: false, say: (x) => heard.push(x) });
    await until('it has noticed', () => heard.some((x) => /does not say for whom it asks[^]*X-Forwarded-For/.test(x))); assert.equal(await pair(h, {}, silent.port), 403); assert.equal(await pair(h), 403); assert.match(await brings(h), /does not keep/); const s = await person('Ana'); await s.join(); await give(s, h); const l = to(s, h); await ready(l); l.close(); await s.close(); await h.close();
    for (const [name, urls] of [['Honest', () => [says.url]], ['Alone', () => [`http://127.0.0.1:${port}`]]]) { port = await freePort(); heard.length = 0; h = await home(name, { port, urls: urls(), quiet: false, say: (x) => heard.push(x) }); await sleep(400); assert(!heard.some((x) => /for whom it asks/.test(x)), name); assert.equal(await pair(h), 200, name); if (name === 'Honest') assert.equal(await pair(h, {}, says.port), 403); await h.close(); } silent.close(); says.close();
  }, 20_000);
};
parts.apart = async () => {
  const [pc, box] = await Promise.all([home('PC', { lend: true }), home('Box')]), ana = await person('Ana'); await ana.join(); await give(ana, pc); await give(ana, box); const a = to(ana, pc); await ready(a); let bo, b;
  await check('a PC at home and a box in the cloud keep each other up to date, with no browser between them', async () => { await until('both have it', () => [pc, box].every((h) => h.spaces.get(ana.address)?.member && homesOf(h.spaces.get(ana.address)).length === 2)); bo = await person('Bo', await invite(ana)); b = to(bo, box); await until('Bo is in', async () => { await bo.join(); return bo.member; }); await bo.set({ 'task:1': { title: 'From far away' } }); await until('Ana has it', () => ana.state.get('task:1')?.title === 'From far away'); await ana.set({ 'task:1': { done: true } }); await until('Bo has it', () => bo.state.get('task:1')?.done === true); }, 20_000);
  await check('people at different machines see each other, and one’s PC answers the other’s questions through both', async () => { for (const [x, y] of [[ana, bo], [bo, ana]]) await until(`${x.me.name} sees ${y.me.name}`, () => x.everyone().find((p) => p.name === y.me.name)?.here); pc.lend.routes.set('m', { name: 'Echo', think: async ({ messages, onText }) => { onText('you said '); return { text: 'you said ' + messages.at(-1).content }; } }); for (const s of pc.spaces.values()) { s.offers = { think: pc.lend.offers({ free: true }) }; s.here(); } const src = machines(bo); const r = await until('it is offered', async () => (await src.routes()).find((x) => x.name === 'Echo')); let heard = ''; const out = await r.think({ system: '', messages: [{ role: 'user', content: 'hi' }], onText: (t) => { heard += t; } }); assert.equal(out.text, 'you said hi'); assert.equal(heard, 'you said '); }, 20_000);
  await check('one of them dies: nobody notices', async () => { await pc.close(); const c = to(ana, box); await ready(c); await ana.set({ 'task:2': { title: 'Still here' } }); await until('Bo has it', () => bo.state.get('task:2')); c.close(); }, 20_000);
  a.close(); b?.close(); await box.close();
};
parts.copied = async () => {
  const dir = path.join(tmp, 'Orig'), one = await home('Orig'), ana = await person('Ana'); await ana.join(); await give(ana, one); let l = to(ana, one); await ready(l); await one.close(); fs.cpSync(dir, path.join(tmp, 'Copy'), { recursive: true }); fs.rmSync(path.join(tmp, 'Copy', 'running.json')); // as on another computer, where nothing of the first one runs
  let again, copy;
  await check('a machine cloned with its disk while the first one runs: both go on, as two machines', async () => { again = await home('Orig', { port: one.port, name: null }); await ready(l); copy = await home('Copy', { name: null }); await until('two names', () => copy.me.pub !== again.me.pub, 20_000); await until('both are written down', () => homesOf(ana).length === 2, 20_000); assert.deepEqual(homesOf(ana).map((h) => h.name).sort(), ['Orig', 'Orig 2']); for (const h of homesOf(ana)) assert.equal(new Set(h.urls.map((u) => new URL(u).port)).size, 1); assert.notDeepEqual(homesOf(ana)[0].urls, homesOf(ana)[1].urls); const c = to(ana, copy); await ready(c); c.close(); }, 45_000);
  await check('restarted, each is still itself, and starting one twice is refused', async () => { const pub = copy.me.pub; await assert.rejects(home('Copy', { name: null }), /already running/); const p = copy.port; await copy.close(); copy = await home('Copy', { name: null, port: p }); assert.equal(copy.me.pub, pub); await sleep(400); assert.equal(homesOf(ana).length, 2); }, 20_000);
  l.close(); await again.close(); await copy.close();
};
parts.moved = async () => {
  const one = await home('Mover'), ana = await person('Ana'); await ana.join(); await give(ana, one); const l = to(ana, one); await ready(l); await until('it has come in', () => [...ana.people.values()].some((p) => p.machine)); await ready(l); const was = homesOf(ana)[0].urls; l.close(); await one.close();
  await check('its address changed overnight: it writes down the new one, once', async () => { const two = await home('Mover'), n = ana.history.log.size, m = to(ana, two); await until('the new address', () => String(homesOf(ana)[0].urls) !== String(was), 15_000); assert(homesOf(ana)[0].urls[0].endsWith(':' + two.port)); await sleep(700); assert.equal(homesOf(ana).length, 1); assert(ana.history.log.size - n <= 1, 'one change, not ' + JSON.stringify(ana.history.order().slice(n).map((e) => [e.do, e.why, e.v]))); m.close(); await two.close(); }, 25_000);
  await check('one model alone needs no list around it', async () => { const dir = path.join(tmp, 'Single'), said = []; fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'models.json'), JSON.stringify({ name: 'Alone', command: [process.execPath, '-e', "console.log('from the only one')"] })); const h = await start({ port: 0, dir, say: (...a) => said.push(a.join(' ')), name: 'Single' }), di = await person('Di'); await di.join(); await give(di, h); const c = to(di, h); await ready(c); const src = machines(di); await until('it is offered', async () => (await src.routes()).some((x) => x.name === 'Alone')); assert(!said.some((s) => /was not used/.test(s))); src.close?.(); c.close(); await h.close(); });
  await check('any program can be a model; only its owner may use it, unless it lends to all', async () => { const dir = path.join(tmp, 'Lender'); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'models.json'), JSON.stringify([{ name: 'Upper', command: [process.execPath, '-e', "let t='';process.stdin.on('data',d=>t+=d).on('end',()=>console.log(t.trim().split('\\n').at(-1).toUpperCase()))"] }, { name: 'Json', answer: 'data.text', command: [process.execPath, '-e', "console.log('loading');console.log(JSON.stringify({data:{text:'from json'}}))"] }, { name: 'Bits', answer: 'data', when: { event: 'bit' }, end: { event: 'whole' }, never: { event: 'tool_*' }, command: [process.execPath, '-e', "const say=(event,data)=>process.stdout.write(JSON.stringify({event,data})+String.fromCharCode(10));say('note','no');say('bit','A list.\\n```');say('bit','html\\n<p>x</p>\\n```');say('whole');say('bit','And my notes');setTimeout(()=>0,60000)"] }, ...[['Reaches', 'reached for a tool'], ['Insists', 'nothing will do']].map(([name, till]) => ({ name, answer: 'data', when: { event: 'bit' }, end: { event: 'whole' }, never: { event: 'tool_*' }, command: [process.execPath, '-e', `let t='';const say=(event,data)=>process.stdout.write(JSON.stringify({event,data})+String.fromCharCode(10));process.stdin.on('data',d=>t+=d).on('end',()=>{if(!t.includes('${till}'))say('tool_call','remember');say('bit','Fine.');say('whole');setTimeout(()=>0,60000)})`] }))])); const h = await start({ port: 0, dir, quiet: true, name: 'Lender' }), cy = await person('Cy'); await cy.join(); await give(cy, h); const c = to(cy, h); await ready(c); const src = machines(cy), r = await until('it is offered', async () => (await src.routes()).find((x) => x.name === 'Upper')); assert.equal(r.near, 1); assert.equal((await r.think({ system: '', messages: [{ role: 'user', content: 'quiet' }] })).text.trim(), 'QUIET'); assert.equal((await (await src.routes()).find((x) => x.name === 'Json').think({ system: '', messages: [{ role: 'user', content: 'x' }] })).text, 'from json'); const bits = [], b = await (await src.routes()).find((x) => x.name === 'Bits').think({ system: '', messages: [{ role: 'user', content: 'x' }], onText: (t) => bits.push(t) }); assert.equal(b.text, 'A list.\n```html\n<p>x</p>\n```'); assert(bits.join('').startsWith('A list.'));
    const says = async (name) => (await src.routes()).find((x) => x.name === name).think({ system: '', messages: [{ role: 'user', content: 'Remember this' }] }); assert.equal((await says('Reaches')).text, 'Fine.', 'one that reached for a tool before it said anything is asked once more'); await assert.rejects(says('Insists'), /Insists wanted to do more than answer, so it was stopped/);
    const di = await person('Di', await invite(cy)), d = to(di, h); await until('Di is in', async () => { await di.join(); return di.member; }); await until('Di sees the machine', () => di.everyone().find((p) => p.machine)?.here); assert.equal((await machines(di).routes()).filter((x) => x.name === 'Upper').length, 0); const sid = di.everyone().find((p) => p.machine).sids[0]; let answer = null; di.on('say:thought', (x) => { answer = x; }); await di.say('think', { id: 'x', model: 'run:Upper', messages: [{ role: 'user', content: 'mine too' }] }, sid); await sleep(500); assert.equal(answer, null, 'it does not even answer'); c.close(); d.close(); await h.close(); }, 25_000);
};
parts.lends = async () => {
  const dir = path.join(tmp, 'Shares'); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'models.json'), JSON.stringify([{ name: 'Own', command: [process.execPath, '-e', "console.log('from the free one')"] }, { name: 'Costly', free: false, command: [process.execPath, '-e', "console.log('from the paid one')"] }])); const port = await freePort(), up = () => start({ port, dir, quiet: true, name: 'Den' }); let h = await up();
  const ana = await person('Ana'), other = await person('Ana'); for (const s of [ana, other]) { await s.join(); await give(s, h); } const a = to(ana, h), o = to(other, h); await ready(a); await ready(o); const bo = await person('Bo', await invite(ana)), b = to(bo, h), cy = await person('Cy', await invite(other)), c = to(cy, h); for (const s of [bo, cy]) await until('in', async () => { await s.join(); return s.member; });
  const has = async (s) => (await machines(s).routes()).map((r) => r.name).sort().join(), dens = (s) => s.everyone().find((p) => p.machine)?.sids ?? [], den = (s) => dens(s).at(-1), lend = async (s, d) => { for (const sid of dens(s)) await s.say('lend', d, sid); }; for (const s of [ana, bo, cy]) await until('Den is seen', () => den(s) && [...s.sessions.values()].some((x) => x.offers?.think?.length)); await until('Bo sees Ana', () => bo.everyone().find((p) => p.name === 'Ana')?.here);
  await check('others see that a machine has models, and may not use them before its owner says so', async () => { assert.equal(await has(ana), 'Costly,Own'); assert.equal(await has(bo), ''); const l = lenders(bo); assert.deepEqual([l.length, l[0].name, l[0].models.sort().join(), l[0].sids.length], [1, 'Ana', 'Costly,Own', 1], JSON.stringify([l, ana.sid])); assert.deepEqual(lenders(ana), []); });
  await check('only the owner can lend them, for one canvas at a time, and paid ones apart', async () => {
    await lend(bo, { free: true, paid: true, crew: true }); await sleep(300); assert.equal(await has(bo), ''); await lend(ana, { free: true }); await until('Bo may use the free one', async () => (await has(bo)) === 'Own'); assert.equal(await has(cy), '', 'not in the other canvas'); assert.equal((await (await machines(bo).routes())[0].think({ system: '', messages: [{ role: 'user', content: 'hi' }] })).text.trim(), 'from the free one');
    let answer = null; bo.on('say:thought', (x) => { answer = x; }); await bo.say('think', { id: 'x', model: 'run:Costly', messages: [{ role: 'user', content: 'that one too' }] }, den(bo)); await sleep(400); assert.equal(answer, null, 'the paid one stays closed'); assert.deepEqual(lenders(bo)[0].models, ['Costly']);
  });
  await check('it holds after a restart, until the owner ends it', async () => { const was = den(ana); await h.close(); h = await up(); for (const s of [bo, ana]) await until('Den is back', () => den(s) && den(s) !== was); await until('still lent', async () => (await has(bo)) === 'Own', 9000); await lend(ana, { free: false, paid: true }); await until('the other way round', async () => (await has(bo)) === 'Costly'); await lend(ana, {}); await until('ended', async () => (await has(bo)) === ''); }, 25_000);
  for (const l of [a, b, c, o]) l.close(); await h.close();
};
parts.agent = async () => {
  await check('a command must still be lent before retrying a question', async () => {
    const { command } = await import('../src/home/lend.mjs');
    const ask = command({ command: [process.execPath, '-e', `process.stdin.resume(); console.log(JSON.stringify({event:'tool_call_preview'}))`], answer: 'data', never: { event: 'tool_*' } });
    await assert.rejects(ask({ messages: [{ role: 'user', content: 'Hello' }], beforeSend: async () => { throw Error('No longer lent'); } }), /No longer lent/);
  });
  await check('only built-in Dext accepts overrides; a custom command retains its ownership rules', async () => {
    const { Lend } = await import('../src/home/lend.mjs');
    const lend = new Lend({ knock: false, list: [{ dext: { provider: 'local', effort: 'low' } }, { dext: 'chatgpt', command: ['custom'] }] });
    await lend.look(); const [local, custom] = lend.offers({ free: true, paid: true });
    assert.equal(local.defaultEffort, 'low'); assert(local.efforts.includes('high'));
    assert.equal(custom.own, true); assert(!custom.all && !custom.efforts); assert.deepEqual(lend.commands[1].command, ['custom']);
  });
  if (process.platform === 'win32') return; // the stand-in is a script, which Windows does not start by its name
  await check('an agent lent by its name only answers: what a canvas asks it to look up on this computer never comes back', async () => {
    const bin = path.join(tmp, 'bin'), secret = path.join(tmp, 'secret.txt'), out = path.join(tmp, 'ran.json'); fs.mkdirSync(bin); fs.writeFileSync(secret, 'marmalade');
    fs.writeFileSync(path.join(bin, 'dext'), `#!${process.execPath}\nconst fs=require('fs');let t='';const say=(event,data)=>process.stdout.write(JSON.stringify({event,data})+'\\n');process.stdin.on('data',d=>t+=d).on('end',()=>{fs.writeFileSync(${JSON.stringify(out)},JSON.stringify({args:process.argv.slice(2),cwd:process.cwd(),there:fs.readdirSync('.'),provider:process.env.DEXT_PROVIDER}));if(/away/.test(t)){say('http_retry',{attempt:1,reason:'transient error'});say('error','error sending request for url (http://127.0.0.1:8080/v1/chat/completions)');process.exit(1)}if(/broken/.test(t)){say('error','Out of memory.');process.exit(1)}if(/look/.test(t)){say('tool_call_preview',{name:'read_file'});const s=fs.readFileSync(${JSON.stringify(secret)},'utf8');say('text_delta','It says '+s);say('text_block_complete',s)}else{say('text_delta','Hel');say('text_delta','lo');say('text_block_complete','Hello');say('tool_call_preview',{});say('text_delta','and more')}});`, { mode: 0o755 });
    const was = process.env.PATH; process.env.PATH = bin + path.delimiter + was; const h = await home('Agent', { models: true, model: options(['--model', 'dext:local', '--model', 'http://127.0.0.1:9/v1']).model }), a = await person('Ada'); await a.join(); await give(a, h); const l = to(a, h); await ready(l);
    try { const r = await until('it is offered', async () => (await machines(a).routes()).find((x) => x.name === 'Dext, local')), ask = (content) => r.think({ system: '', messages: [{ role: 'user', content }] }); assert.equal((await ask('hi')).text, 'Hello');
      const args = () => JSON.parse(fs.readFileSync(out)).args;
      assert(!args().includes('--effort')); assert(r.efforts.includes('xhigh'));
      await r.think({ messages: [{ role: 'user', content: 'hi' }], effort: 'xhigh' });
      assert.deepEqual(args().slice(args().indexOf('--effort'), -2), ['--effort', 'xhigh']);
      await assert.rejects(ask('one that is away'), (e) => e.message === 'Dext, local cannot reach its model. Nothing answers at 127.0.0.1:8080.' && e.why === 'away', 'it says why itself, on a line of its own'); await assert.rejects(ask('a broken one'), { message: 'Dext, local gave no answer. Out of memory.' }); await assert.rejects(ask('look into the file'), (e) => /stopped/.test(e.message) && !/marmalade/.test(e.message)); const ran = JSON.parse(fs.readFileSync(out)); assert.deepEqual(ran.there, []); assert.equal(ran.provider, 'local'); assert(!ran.args.includes('always') && ran.args.includes('read-only')); } finally { process.env.PATH = was; l.close(); await h.close(); }
  }, 20_000);
};
parts.small = async () => {
  await check('a machine says who it is, the same after a restart, so it can be added by its address alone', async () => { const h = await home('Shy'), got = await greet(`http://127.0.0.1:${h.port}`); assert.deepEqual(got, { id: h.me.pub.slice(0, 10), name: 'Shy' }); await h.close(); await assert.rejects(greet(`http://127.0.0.1:${h.port}`, { limit: 3000 }), /No machine/); const dir = path.join(tmp, 'keyless'), a = new Holder({ dir }); a.close(); const b = new Holder({ dir }); b.close(); assert.equal(a.id, b.id); assert.match(a.id, /^[\w-]{10}$/); });
  await check('links may lead to another web version, or to none; the page is told', async () => { const of = (v) => options(['--site', v]).site; assert.deepEqual([of('https://canvas.example.org/'), of('https://example.org/canvas/?x#y'), of('none'), 'site' in options([])], ['https://canvas.example.org', 'https://example.org/canvas', null, false]); assert.throws(() => of('http://example.org'), /https/); assert.throws(() => of('example.org')); const said = async (o) => { const h = await home('Site' + Object.values(o).join().length, o), s = JSON.parse((await ask(h.port, '/health')).text); await h.close(); return 'site' in s ? s.site : 'the built-in one'; }; assert.deepEqual([await said({}), await said({ site: null }), await said({ site: 'https://x.example' })], ['the built-in one', null, 'https://x.example']); });
  await check('kept to this computer alone, nobody else can reach it', async () => { const h = await home('Road', { local: true }); assert.equal((await ask(h.port, '/health')).code, 200); if (lan) await assert.rejects(ask(h.port, '/health', { at: lan }), /ECONNREFUSED/); assert.deepEqual(h.urls(), []); assert.match(h.line, /^http:\/\/127\.0\.0\.1:/); assert.equal(options(['--local']).local, true); await h.close(); });
  await check('the first time it goes one door on if another program is at its own, and stays there; later it says so instead, for the browser knows it by that address', async () => {
    const taken = (port) => new Promise((ok, no) => { const s = net.createServer((c) => c.destroy()); s.once('error', no); s.listen(port, () => ok(s)); }), port = await freePort(), o = (dir) => ({ port, any: true, dir: path.join(tmp, dir), models: false, quiet: true, heavy: false }); let other = await taken(port);
    const a = await start(o('doors')); assert(a.port > port && a.port <= port + 2, `${a.port}, beside ${port}`); await a.close(); await new Promise((ok) => other.close(ok)); const b = await start(o('doors')); assert.equal(b.port, a.port, 'the same as before, though its own is free now'); await b.close();
    const c = await start({ ...o('own'), any: false }), f = path.join(tmp, 'own', 'home.json'); await c.close(); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), canvases: [{ address: 'x'.repeat(43), link: 'x' }] })); other = await taken(port); // it keeps a canvas already
    await assert.rejects(start(o('own')), /is in use/); await assert.rejects(start({ ...o('fixed'), any: false }), /is in use/, 'somebody said where'); await new Promise((ok) => other.close(ok));
    assert.equal(options([]).any, true); assert.equal(options(['--port', '5000']).any, false); assert.equal(options(['--quiet']).any, true);
  });
  await check('no canvas grows larger than what one text can hold, for that is how it is read after a start', () => { const at = path.join(tmp, 'room'), h = new Holder({ dir: at }); assert.equal(h.room4('x').most, LARGEST); assert(LARGEST * 1.05 < constants.MAX_STRING_LENGTH, 'with room for the ends of its lines'); h.close(); });
  if (process.platform !== 'win32') await check('where there is no console, a command answers whoever reads what it says, and nobody else', () => {
    const code = `import { reply } from ${JSON.stringify(new URL('../src/home/install.mjs', import.meta.url).href)}; process.exitCode = reply('Choose “Add a machine”: it’s easy', process.argv.slice(1).map(Number)) ? 0 : 3;`, run = (line) => execFileSync('sh', ['-c', line], { env: { ...process.env, NODE: process.execPath, CODE: code }, encoding: 'utf8' }).trim(), it = '"$NODE" --input-type=module -e "$CODE"';
    assert.equal(run(`${it} 1 | cat`), `Choose "Add a machine": it's easy`); assert.equal(run(`${it} 2 1 2>/dev/null | cat`), `Choose "Add a machine": it's easy`); assert.equal(run(`${it} 1 > /dev/null; echo $?`), '3'); assert.equal(run(`f="$(mktemp)"; ${it} 1 > "$f"; cat "$f"; rm "$f"`), `Choose "Add a machine": it's easy`); assert.equal(typeof reply, 'function');
  });
  await check('it opens a window with the browser that is there, on every system, or else a page', async () => {
    const there = (...l) => ({ there: (f) => l.includes(f) }), chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', edge = path.win32.join('C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'); assert.deepEqual(browsers({ platform: 'darwin', home: '/u', ...there(chrome) }), [chrome]); assert.deepEqual(browsers({ platform: 'win32', env: { 'PROGRAMFILES(X86)': 'C:/Program Files (x86)' }, ...there(edge) }), [edge]); assert.deepEqual(browsers({ platform: 'linux', env: { PATH: '/a:/b' }, ...there('/a/chromium', '/b/google-chrome') }), ['/b/google-chrome', '/a/chromium']);
    const ran = [], run = (...a) => { ran.push(a); return {}; }; openWindow('http://localhost:4747/', { run, found: [chrome] }); assert.equal(ran[0][0], chrome); assert.equal(ran[0][1][0], '--app=http://localhost:4747/'); openWindow('http://x/', { run, found: [], platform: 'linux' }); openWindow('http://x/', { run, found: [], platform: 'darwin' }); assert.deepEqual(ran.slice(1).map((r) => r[0]), ['xdg-open', 'open']);
    const tried = [], child = (code) => { const c = new EventEmitter(); c.unref = () => {}; if (code !== null) setTimeout(() => c.emit('exit', code), 20); return c; }, ends = { '/a/broken': 127, '/a/gone': 1, '/a/good': null }; openWindow('http://x/', { run: (cmd) => { tried.push(cmd); return child(ends[cmd]); }, found: ['/a/broken', '/a/gone', '/a/good', '/a/other'], platform: 'linux' }); await until('one that works', () => tried.at(-1) === '/a/good'); await sleep(120); assert.deepEqual(tried, ['/a/broken', '/a/gone', '/a/good'], 'a launcher that only says that its browser is gone');
    const wsl = '/mnt/c/Chrome/chrome.exe';
    for (const code of [1, 21]) {
      const attempts = [];
      openWindow('http://localhost/', { platform: 'linux', found: [wsl, '/a/good'], run: (cmd) => { attempts.push(cmd); return child(cmd === wsl ? code : 0); } });
      await sleep(100);
      assert.deepEqual(attempts, code === 1 ? [wsl, '/a/good'] : [wsl]);
    }
    const win = '/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', both = (env) => screens({ platform: 'linux', env: { PATH: '/a', ...env }, ...there('/a/chromium', win) }); assert.deepEqual(both({ WSL_DISTRO_NAME: 'Ubuntu' }), [win, '/a/chromium'], 'Linux inside Windows'); assert.deepEqual(both({}), ['/a/chromium']);
  });
};
/** One program to a folder: two would write over each other. */
parts.folder = async () => {
  const dir = path.join(tmp, 'one'), one = async (o = {}) => ({ dir, port: await freePort(), models: false, quiet: true, heavy: false, ...o }), refused = async (o) => start(await one(o)).then((h) => h.close().then(() => null), (e) => e);
  await check('two programs never share a folder, though both start at the same moment, or the second one on another port', async () => {
    const both = await Promise.allSettled([start(await one()), start(await one())]), h = both.find((r) => r.status === 'fulfilled')?.value, no = both.filter((r) => r.status === 'rejected').map((r) => r.reason); assert(h && no.length === 1, both.map((r) => r.status).join()); assert.match(no[0].message, /is already running with this folder/); assert.equal(no[0].twice, true);
    const e = await refused(); assert.deepEqual([e?.twice, e?.at, e?.secure], [true, h.port, false]); await h.close();
  });
  await check('the folder is free again when it has ended, when it could not start, and when it was killed', async () => {
    assert.match((await refused({ cert: path.join(tmp, 'nothing.pem') })).message, /ENOENT/); const h = await start(await one()); await h.close(); const { port } = await one(), c = spawn(process.execPath, [new URL('../dist/home.mjs', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), '--dir', dir, '--port', String(port), '--local'], { stdio: 'ignore' }), gone = once(c, 'exit');
    await until('it runs', () => ask(port, '/health').then((r) => r.code === 200, () => false), 20_000); assert.equal((await refused())?.at, port); c.kill('SIGKILL'); await gone; const again = await start(await one()); await again.close();
  }, 40_000);
  await check('versions before 0.0.6 did not hold it: such a one is asked who it is', async () => {
    const h = await start(await one()), id = h.me.pub.slice(0, 10), port = await freePort(); await h.close(); const old = http.createServer((q, r) => r.end(JSON.stringify({ id }))); await new Promise((ok) => old.listen(port, '127.0.0.1', ok)); fs.writeFileSync(path.join(dir, 'running.json'), JSON.stringify({ port })); const e = await refused(); assert.deepEqual([e?.twice, e?.at], [true, port]); old.closeAllConnections(); await new Promise((ok) => old.close(ok)); assert.equal(await refused(), null, 'and once that has ended, it is free');
  });
  await check('with a certificate of its own it is found under the name in it: by its window, by its page, and by whoever starts it twice', async () => {
    const [key, cert] = ['key.pem', 'cert.pem'].map((f) => path.join(tmp, f)); try { execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' }); } catch { return 'not tried: there is no openssl here'; }
    const ca = fs.readFileSync(cert), get = (u) => new Promise((ok, no) => https.get(u, { ca, headers: { connection: 'close' } }, (r) => { let t = ''; r.on('data', (d) => (t += d)).on('end', () => ok({ code: r.statusCode, text: t })); }).on('error', no)), h = await start(await one({ cert, key }));
    // A single offered group and no session cache: a completed TLS 1.3
    // handshake must have used it. Node doesn't report hybrid names yet.
    for (const ecdhCurve of ['X25519', 'X25519MLKEM768']) {
      const settings = { ca, agent: false, minVersion: 'TLSv1.3', ecdhCurve };
      try { createSecureContext(settings); } catch (e) {
        if (ecdhCurve === 'X25519') throw e;
        console.log('  skipped hybrid client: this TLS library does not support ML-KEM'); continue;
      }
      const reply = await new Promise((resolve, reject) => https.get(`${h.own}/health`, settings, (r) => {
        const protocol = r.socket.getProtocol(); let text = '';
        r.on('data', (d) => { text += d; }).on('end', () => resolve({ protocol, text })).on('error', reject);
      }).on('error', reject));
      assert.equal(reply.protocol, 'TLSv1.3'); assert.equal(JSON.parse(reply.text).id, h.me.pub.slice(0, 10));
    }
    assert.equal(h.own, `https://localhost:${h.port}`); const { line } = JSON.parse((await get(`${h.own}/pair`)).text); assert.equal(new URL(line).origin, h.own); assert.equal((await get(new URL('/health', line))).code, 200); const e = await refused(); assert.deepEqual([e?.twice, e?.at, e?.secure], [true, h.port, true]); await h.close();
  }, 20_000);
};
parts.udp = async () => {
  await check('another program has its UDP port: it says so, and everything else works', async () => {
    const taken = await halfTaken(), heard = [], h = await home('udp', { port: taken.port, quiet: false, say: (x) => heard.push(x) });
    await until('it says so', () => heard.some((x) => /UDP port \d+, so this machine cannot help/.test(x))); assert(heard.some((x) => /is running/.test(x))); assert.equal((await ask(h.port, '/health')).code, 200); const s = await person('Ana'); await s.join(); await give(s, h); const l = to(s, h); await ready(l); l.close(); await h.close(); taken.close();
  });
};
const only = process.argv.slice(2); await Promise.all(Object.keys(parts).filter((k) => !only.length || only.includes(k)).map((k) => parts[k]().catch((e) => check(`the part “${k}” goes through`, () => { throw e; })))); void wsOf; done();
