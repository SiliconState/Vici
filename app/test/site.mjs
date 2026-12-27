// The web version on an ordinary web address, with nothing behind it that knows what a canvas is: people who have a browser and nothing else.
import assert from 'node:assert/strict'; import { createHash } from 'node:crypto'; import { execFile } from 'node:child_process'; import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { sleep, until } from './chrome.mjs'; import { check, done, freePort } from './check.mjs'; import { flagsFor, host, WEB } from './web-host.mjs'; import { invite, local, start, tmp, visit, watched } from './visit.mjs'; import { tracker } from './tracker.mjs'; import { FORMER, SITE, SOURCE } from '../src/name.mjs'; import { DOWNLOADS, which } from '../src/web/downloads.mjs';
const only = process.argv.slice(2), jobs = [], test = (what, run) => jobs.push([what, run]), flags = flagsFor();
const titles = (x) => x.p.run(() => app.space.state.list('task').map((r) => r.title).sort().join()), write = (x, t) => x.p.run((t) => app.space.set({ ['task:' + t.replace(/\W/g, '')]: { title: t } }), t), reads = (x, t) => until(`“${t}” arrives`, async () => (await titles(x)).includes(t));
const press = (x, text) => x.p.run((t) => { const b = [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === t); if (!b) throw Error(`no button “${t}”`); b.click(); }, text);
/** `far`: Chrome takes the page and the meeting place for ones from the internet, as they will be. Then it asks people before a page may reach into their own network. */
async function together(kind, far = false) {
  const place = await tracker(), web = await host({ kind }), flags = flagsFor([], far ? [`--ip-address-space-overrides=${[web.url, place.url].map((u) => `127.0.0.1:${new URL(u).port}=public`)}`] : []), a = await visit(kind + '-ana', { url: web.url, flags }); await a.p.run((at) => app.space.set({ '_canvas:meet': { on: false, at } }), [place.url]); await write(a, 'from Ana'); const { message, says } = await invite(a);
  assert(message.startsWith('Come to my canvas “Ana’s canvas”. It opens in any browser.\n\n' + web.url + '#'), message.slice(0, 120)); assert.match(says, /This link opens the canvas in any browser, while one of you or a machine that holds this canvas is online/); assert.doesNotMatch(says, /same network|paste it into/); await until('Ana waits there', () => place.there() === 1);
  const link = message.split('\n').at(-1), t = Date.now(), b = await visit(kind + '-bo', { url: link, who: 'Bo', flags }); await until('Bo is in', () => b.p.run(() => app.space.member)); const ms = Date.now() - t; await reads(b, 'from Ana'); await write(b, 'from Bo'); await reads(a, 'from Bo'); assert(!(await b.p.run(() => location.href)).includes(link.split('#')[1].slice(0, 60)), 'the key does not stay in the address bar');
  const secret = link.split('#')[1].slice(0, 40), odd = web.asked.filter((u) => u.includes(secret) || !(u === '/' || /^\/(health|frame|offline\.js|licenses\.txt|canvas\.(js|css)|look\.js|samples\.js|fonts\/[\w-]+\.woff2|part-\w+\.js|app\.webmanifest|icons\/[\w.-]+|favicon\.ico|(frame|show)\.html|show|demo\/(tour|show)\.(js|css))(\?\w+)?$/.test(u))); assert.deepEqual(odd, [], 'the web host learns nothing but that somebody opens the page'); assert.equal(web.asked.filter((u) => u.startsWith('/demo/tour.js')).length, 1, 'whoever is invited goes straight in, without the front page'); return { a, b, web, place, ms };
}
test('a host that only hands out files: two people with nothing but a browser, who share no machine', async () => {
  const { a, b, web, place, ms } = await together('bare'); await a.end(); await b.end(); await web.stop(); await place.stop(); return `Bo in ${(ms / 1000).toFixed(1)} s after opening the link, browser start and typing a name included`;
});
test('a host with our headers and detours: the same; the frames are held to their list; and it opens when the host is gone', async () => {
  const { a, b, web, place } = await together('pages'); assert(await sealed(b), 'the headers arrive'); assert(web.asked.some((u) => /^\/frame\?/.test(u)), 'there was a detour');
  await gone({ a, b, web, place });
});
test('Vercel: the offline installer does not replace the browser’s own cached frame navigation', async () => {
  const web = await host({ kind: 'vercel' }); let a;
  try {
    web.before['/offline.js'] = `const original = self.fetch.bind(self); let mode;
      self.fetch = (url, opts) => { if (String(url).startsWith('frame.html?')) mode = opts?.cache; return original(url, opts); };
      self.addEventListener('message', (e) => { if (e.data === 'frame-cache') e.ports[0].postMessage(mode); });`;
    a = await visit('frame-cache', { url: web.url, flags });
    assert.equal(await a.p.run(async () => {
      const { active } = await navigator.serviceWorker.ready, { port1, port2 } = new MessageChannel();
      return new Promise((ok) => { port1.onmessage = (e) => ok(e.data); active.postMessage('frame-cache', [port2]); });
    }), 'no-store');
  } finally { await a?.end(); await web.stop(); }
});
test('Vercel, which reads its wishes from a file of its own: no detour, the frames are held to their list, what never changes is kept, and it opens when the host is gone', async () => {
  const { a, b, web, place } = await together('vercel', true); assert(await sealed(b), 'the headers arrive'); assert((await b.p.run(() => [...app.space.links].map((l) => l.kind))).includes('direct'), 'a line of their own, in the same house'); assert.deepEqual(await b.p.run(async () => [...new Set(await Promise.all(['local-network', 'loopback-network', 'local-network-access'].map((name) => navigator.permissions.query({ name }).then((p) => p.state, () => 'prompt'))))]), ['prompt'], 'nobody was asked anything'); assert(!web.asked.some((u) => /^\/frame\?/.test(u)), 'no detour');
  const get = (at) => b.p.run(async (at) => { const r = await fetch(at, { cache: 'reload' }); return [r.status, r.headers.get('cache-control'), r.headers.get('content-security-policy') ?? '']; }, at), part = web.asked.find((u) => /^\/part-/.test(u)); assert.match((await get(part))[1], /immutable/); assert.match((await get('/'))[1], /max-age=0/); assert.match((await get('/'))[2], /frame-ancestors 'none'/); assert.match((await get('/frame.html'))[2], /^sandbox allow-scripts/); assert.equal((await get('/vercel.json'))[0], 404);
  await gone({ a, b, web, place });
});
test('links with an address it had before lead on to the one of today, and a link that is pasted into a tab that is open leads there too', async () => {
  // All names lead to our stand-in, and everything else nowhere: nothing of this leaves the computer. What was made at the old addresses is in moved.mjs.
  const place = await tracker(), web = await host({ kind: 'vercel' }), flags = flagsFor([SITE, ...FORMER].map((u) => `MAP ${new URL(u).hostname} 127.0.0.1:${new URL(web.url).port}`)), a = await visit('was-ana', { url: SITE + '/', flags }); await a.p.run((at) => app.space.set({ '_canvas:meet': { on: true, at } }), [place.url]); await write(a, 'from Ana'); const link = (await invite(a, SITE + '/#')).message.split('\n').at(-1);
  for (const [n, was] of FORMER.entries()) { const b = await visit('was-bo' + n, { url: link.replace(SITE, was), who: 'Bo' + n, flags }); assert.equal(await b.p.run(() => location.origin + location.search), SITE); await until('Bo is in', () => b.p.run(() => app.space.member)); await reads(b, 'from Ana'); await write(b, 'from Bo' + n); await reads(a, 'from Bo' + n); await b.end(); }
  const c = await visit('was-cy', { url: SITE + '/', flags, who: 'Cy' }), own = await c.p.run(() => app.address), at = (address) => until('that canvas', () => c.p.run((x) => globalThis.app?.address === x && app.space.member, address).catch(() => false), 15_000); await write(c, 'of my own'); await c.p.send('Page.navigate', { url: link }); await at(await a.p.run(() => app.address)); await reads(c, 'from Ana'); assert(!(await c.p.run(() => location.href)).includes('~'), 'the key does not stay in the address'); await c.p.run(() => history.back()); await at(own); await reads(c, 'of my own');
  await c.end(); await a.end(); await web.stop(); await place.stop();
});
test('the page with the downloads puts first what fits the computer, says how to open it, and works without its script; search engines may find it and the way in, but no frame', async () => {
  const A = 'Mozilla/5.0 (', W = [['Windows NT 10.0; Win64; x64) Chrome/150', 'windows'], ['Macintosh; Intel Mac OS X 10_15_7) Version/19.0 Safari/605.1.15', 'mac-arm'], ['Macintosh; Intel Mac OS X 10_15_7) Chrome/150', 'mac-intel', 'x86'], ['X11; Linux x86_64) Chrome/150', 'linux', 'x86'], ['X11; Linux aarch64) Firefox/150', 'linux-arm'], ['X11; CrOS x86_64 16000.1.0) Chrome/150', 'chrome'], ['iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0', 'phone'], ['Linux; Android 16; Pixel 9) Chrome/150 Mobile', 'phone']];
  for (const [ua, id, architecture] of W) assert.equal(await which({ userAgent: A + ua, ...(architecture && { userAgentData: { getHighEntropyValues: async () => ({ architecture }) } }) }), id, ua); assert.equal(await which({ userAgent: A + 'Macintosh; Intel Mac OS X 10_15_7) Version/19.0 Safari/605.1.15', maxTouchPoints: 5 }), 'phone', 'an iPad says it is a Mac'); assert.equal(await which({ userAgent: 'curl/8' }), null);
  for (const kind of ['pages', 'vercel']) {
    const web = await host({ kind }), x = await visit('get-' + kind, { url: web.url + 'icons/icon-128.png', flags, quick: false }), { p } = x; await p.send('Page.navigate', { url: web.url + 'get' }); await until('it knows the computer', () => p.run(() => /^Download for/.test(document.querySelector('#go')?.textContent)).catch(() => false)); const [, , , file] = DOWNLOADS.find((d) => d[0] === (process.arch === 'arm64' ? 'linux-arm' : 'linux'));
    assert.equal(await p.run(() => document.querySelector('#go').href), `${SOURCE}/releases/latest/download/${file}`); assert.match(await p.run(() => document.querySelector('#steps').innerText), new RegExp(`\\./${file}`)); assert.deepEqual(await p.run(() => [...document.querySelectorAll('.files > a')].map((a) => a.href.split('/').pop())), DOWNLOADS.map((d) => d[3])); await p.run(() => { const a = document.querySelector('[data-id=windows]'); a.addEventListener('click', (e) => e.preventDefault()); a.click(); }); assert.match(await p.run(() => document.querySelector('#steps').innerText), /More info/); await x.shot('get-' + kind);
    const head = (at) => p.run(async (at) => { const r = await fetch(at, { cache: 'reload' }); return [r.status, r.headers.get('x-robots-tag'), (r.headers.get('content-security-policy') ?? '').slice(0, 18)]; }, at); assert.deepEqual(await head('/get'), [200, null, "default-src 'self'"]); assert.deepEqual(await head('/'), [200, null, "default-src 'self'"]); assert.equal((await head('/frame.html'))[1], 'noindex'); await x.end(); await web.stop();
  }
  const page = fs.readFileSync(new URL('../dist/web/get/index.html', import.meta.url), 'utf8'); assert.doesNotMatch(page, /%[A-Z]+%/); for (const [, , , file] of DOWNLOADS) assert(page.includes(`/${file}"`), file);
});
test('publishing goes to the one project, whatever the product is called, and not at all with something personal in it', async () => {
  // A copy of the script with another product name, a stand-in for Vercel's command, and one for the address. Nothing leaves this computer.
  const at = fs.mkdtempSync(path.join(tmp, 'publish-')), online = path.join(at, 'online'), put = (f, text, mode) => { fs.mkdirSync(path.dirname(path.join(at, f)), { recursive: true }); fs.writeFileSync(path.join(at, f), text, { mode }); };
  let hides = true; const s = http.createServer((q, r) => { if (hides && q.headers.host.startsWith('localhost')) { r.writeHead(404); return r.end(); } const f = path.join(online, q.url === '/' ? 'index.html' : q.url === '/get' && !hides ? 'get/index.html' : q.url); if (!fs.statSync(f, { throwIfNoEntry: false })?.isFile()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'x-wish': 'yes' }); r.end(fs.readFileSync(f)); }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  put('src/name.mjs', `export const NAME = 'Stackhaus', SITE = 'http://127.0.0.1:${s.address().port}', SOURCE = 'https://example.com/${os.userInfo().username}/it', FORMER = ['http://localhost:${s.address().port}'];`); put('dist/web/carry.html', '<p>hands over</p>'); fs.mkdirSync(path.join(at, 'desktop')); for (const f of ['publish.mjs', 'inventory.mjs', 'desktop/personal.mjs']) fs.copyFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), path.join(at, f)); put('dist/web/index.html', '<p>a page</p>'); put('dist/web/_headers', 'for others'); put('dist/web/vercel.json', JSON.stringify({ headers: [{ source: '/', headers: [{ key: 'X-Wish', value: 'yes' }] }] }));
  put('bin/vercel', `#!/usr/bin/env node\nconst fs = require('node:fs'), a = process.argv.slice(2); fs.appendFileSync(${JSON.stringify(path.join(at, 'asked'))}, JSON.stringify(a) + '\\n'); if (a[0] === 'deploy') { fs.cpSync(a[1], ${JSON.stringify(online)}, { recursive: true }); console.log(JSON.stringify({ url: 'there' })); }\n`, 0o755);
  const run = () => new Promise((ok) => execFile(process.execPath, ['publish.mjs', '--go'], { cwd: at, env: { ...process.env, PATH: `${path.join(at, 'bin')}:${process.env.PATH}` } }, (e, out, err) => ok({ code: e?.code ?? 0, says: out + err }))), asked = () => (fs.existsSync(path.join(at, 'asked')) ? fs.readFileSync(path.join(at, 'asked'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  try {
    put('dist/web/notes.txt', `kept in ${os.homedir()} for now`); const bad = await run(); assert.equal(bad.code, 1); assert.match(bad.says, /Not published[\s\S]*notes\.txt/); assert.deepEqual(asked(), [], 'nothing was sent'); fs.rmSync(path.join(at, 'dist/web/notes.txt'));
    for (const file of ['.env', 'session.jsonl', 'backup.vici', 'source.js.map', 'server.pem']) {
      put('dist/web/' + file, 'test');
      const blocked = await run();
      assert.equal(blocked.code, 1); assert.match(blocked.says, /Unexpected file/);
      assert.deepEqual(asked(), []); fs.rmSync(path.join(at, 'dist/web', file));
    }
    put('dist/web/get/index.html', `<a href="https://example.com/${os.userInfo().username}/it/releases">the address of the source is meant to be seen</a>`); hides = false;
    const built = ['index.html', 'carry.html', 'get/index.html', 'vercel.json'];
    const digest = (f) => createHash('sha256').update(fs.readFileSync(path.join(at, 'dist/web', f))).digest('hex');
    put('dist/web-files.json', JSON.stringify(Object.fromEntries(built.map((f) => [f, digest(f)]))));
    for (const file of ['notes.txt', 'carry.html']) {
      put('dist/web/' + file, 'not in the build');
      const blocked = await run(); assert.equal(blocked.code, 1); assert.match(blocked.says, /changed since the build/);
      fs.rmSync(path.join(at, 'dist/web', file));
    }
    assert.match((await run()).says, /missing since the build/); assert.deepEqual(asked(), []);
    put('dist/web/carry.html', '<p>hands over</p>');
    const good = await run(); assert.equal(good.code, 0, good.says); assert.match(good.says, /is this build: 3 files and every header compared/); assert.equal(asked().length, 1);
    fs.rmSync(path.join(at, 'bin/vercel')); hides = true; put('bin/vercel', '#!/bin/sh\nexit 1\n', 0o755); const look = await new Promise((ok) => execFile(process.execPath, ['publish.mjs'], { cwd: at }, (e, out) => ok(out))); assert.match(look, /is not this build yet:\n {2}\/get answers 404/, 'a page that only answers with its last name is noticed'); assert.match(look, /http:\/\/localhost:\d+\/carry\.html answers 404/, 'and so is an address of before that hands over nothing any more'); assert.equal(asked().length, 1); const [a] = asked(); assert.equal(a[0], 'deploy'); assert.equal(a[a.indexOf('--project') + 1], 'burgus', 'not a project named after the product'); assert(!fs.existsSync(path.join(online, '_headers')));
  } finally { s.closeAllConnections(); s.close(); }
});
/** Whether Chrome holds every tool to the list of what it may do, and not only the page it stands in. */
const sealed = (x) => x.p.run(() => app.canvas.frames.size > 0 && [...app.canvas.frames.values()].every((f) => f.contained));
/** The host goes away: the page still opens, and both go on. */
async function gone({ a, b, web, place }) {
  await until('it is kept', () => b.p.run(async () => { await navigator.serviceWorker.ready; for (const n of await caches.keys()) if ((await (await caches.open(n)).keys()).some((r) => r.url.includes('/frame.html?'))) return true; return false; })); await web.stop(); await b.p.run(() => { globalThis.old = true; }); await b.p.send('Page.reload'); await until('it opens again', () => b.p.run(() => !globalThis.old && globalThis.app?.canvas.frames.size >= 4 && [...app.canvas.frames.values()].every((f) => f.seen)).catch(() => false), 15_000);
  if (web.asked.some((u) => /^\/frame\?/.test(u))) assert.equal(await b.p.run(() => fetch(document.querySelector('#stage iframe').src.replace('/frame.html', '/frame'), { cache: 'reload' }).then((r) => r.status, () => 0)), 200, 'also by the name it has at this host, for Firefox and Safari remember that one');
  assert.match(await b.p.run(async () => (await (await fetch('licenses.txt')).text()).split('\n')[0]), /\(Apache-2\.0\)$/, 'the licence is available offline');
  await reads(b, 'from Ana'); await write(a, 'without the host'); await reads(b, 'without the host'); await a.end(); await b.end(); await place.stop();
}
test('Ana has the program at home and Bo only a browser: her link opens the web version for him, he comes in through her program, his page knocks on nothing of his own meanwhile, and what he does while her browser is closed is there when she is back', async () => {
  const place = await tracker(), web = await host({ bare: false }), home = await start({ port: await freePort(), dir: path.join(tmp, 'home-ana'), models: false, quiet: true, name: 'Den', site: web.url.slice(0, -1) }), a = await visit('home-ana', { home }); await a.p.run((at) => app.space.set({ '_canvas:meet': { on: false, at } }), [place.url]); await write(a, 'from Ana'); const { message } = await invite(a, web.url + '#'), b = await visit('home-bo', { url: message.split('\n').at(-1), who: 'Bo', flags, before: watched }); await reads(b, 'from Ana');
  await until('he has a line to her and to her program', () => b.p.run(() => [...app.space.links].filter((l) => l.kind === 'direct').length === 2)); assert.deepEqual((await local(b)).filter((u) => !u.startsWith(place.url)), [], 'her computer’s own address means his computer to him'); await a.p.send('Page.navigate', { url: 'about:blank' }); await until('she has gone', () => b.p.run(() => !app.space.everyone().some((p) => p.name === 'Ana' && p.here))); await write(b, 'while she is away'); await sleep(800); await b.end(); await web.stop(); await place.stop();
  await a.p.send('Page.navigate', { url: a.url }); await until('open again', () => a.p.run(() => !!globalThis.app?.space.member).catch(() => false)); await reads(a, 'while she is away'); await a.end(); await home.close();
});
/** Nothing of it is in the browser yet: the first visit, as with an invitation. `which` says what does not arrive. */
const lossy = async (name, web, which, at = '') => { const x = await visit(name, { url: 'about:blank', flags, quick: false }), lost = await x.p.lose(which); await x.p.send('Page.navigate', { url: web.url + at }); return { ...x, lost, name: () => x.p.run(() => !!document.querySelector('#welcome input')).catch(() => false), text: () => x.p.run(() => document.body.innerText).catch(() => '') }; };
test('something was lost while the page loaded, as when a phone leaves the Wi-Fi: it begins again by itself, and what the link brought is still there', async () => {
  const web = await host({ kind: 'vercel' }), needs = ['canvas.js', 'canvas.css', ...[...fs.readFileSync(path.join(WEB, 'canvas.js'), 'utf8').matchAll(/from"\.\/(part-\w+\.js)"/g)].map((m) => m[1])]; assert(needs.length > 2, needs.join());
  const one = async (f) => { const x = await lossy('lost-' + f.replace(/\W/g, ''), web, (u, n) => n === 1 && u.endsWith('/' + f), '#make=a%20list%20for%20dinner'); await until('it lost ' + f, () => x.lost.length === 1); await until(f + ' came after all', x.name, 5000); await until('with its styles', () => x.p.run(() => getComputedStyle(document.querySelector('#home')).position === 'fixed').catch(() => false)); await until('and all it was asked', async () => /“a list for dinner” is waiting/.test(await x.text())); assert.equal(await x.p.run(() => history.state), null); await x.c.kill(); };
  const left = [...needs]; await Promise.all([1, 2].map(async () => { while (left.length) await one(left.shift()); })); await web.stop(); return `${needs.length} files, one after the other`;
});
test('the answer of the machine it comes from was lost: the page asks once more, or it would take it for some web server and keep nothing there', async () => {
  const home = await start({ port: await freePort(), dir: path.join(tmp, 'lost-home'), models: false, quiet: true, name: 'Den' }), x = await visit('lost-den', { url: 'about:blank', quick: false }), lost = await x.p.lose((u, n) => n === 1 && /\/(health|pair)$/.test(u)); await x.p.send('Page.navigate', { url: `http://localhost:${home.port}/` }); await until('asked for a name', () => x.p.run(() => !!document.querySelector('#welcome input')).catch(() => false)); assert.equal(lost.length, 2);
  await x.p.run(() => { document.querySelector('#welcome input').value = 'Ana'; document.querySelector('#welcome form').requestSubmit(); }); await until('the canvas is kept there', () => x.p.run(() => [...(globalThis.app?.net.homes.values() ?? [])].some((h) => h.saved))); await x.c.kill(); await home.close();
});
test('while something is lost for longer, because there is no network, the page says so and goes on by itself; and what never comes does not make it go round for ever', async () => {
  const web = await host({ kind: 'vercel' }), says = /^\S+ did not load completely\. It tries again by itself\.\s+Try now$/;
  const away = async () => { let back = false; const x = await lossy('lost-all', web, (u, n) => !back && !(u === web.url && n === 1)); await until('it says so', async () => says.test((await x.text()).trim())); await x.shot('lost'); await sleep(2500); assert(says.test((await x.text()).trim()), 'it stays, and is no error page of the browser'); back = true; await until('it goes on', x.name, 5000); await x.c.kill(); };
  const never = async () => { let loads = 0; const x = await lossy('lost-never', web, (u) => { if (u === web.url) loads++; return u.endsWith('/canvas.js'); }); await until('it says so', async () => says.test((await x.text()).trim()), 12_000); const was = loads; await sleep(4000); assert(loads === was && loads < 12, `${was} and then ${loads} times`); await x.p.run(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Try now').click()); await until('pressed, it tries again', () => loads > was); await x.c.kill(); };
  await Promise.all([away(), never()]); await web.stop();
});
for (const [what, run] of jobs) if (!only.length || only.some((o) => what.includes(o))) await check(what, run, 60_000);
done();
