// What a tool that was written to do harm must not get from the canvas itself: a press that nobody made, a yes that was given to somebody else, a library with something in it, the keyboard, or the whole
// screen. Each of these worked once. (How it might get something out of its frame is in escapes.mjs.)
import assert from 'node:assert/strict'; import http from 'node:http'; import { createHash } from 'node:crypto';
import { check, done } from './check.mjs'; import { MOUSE, sleep, until } from './chrome.mjs'; import { fakeModel } from './fake-model.mjs'; import { here, html, visit } from './visit.mjs'; import { flagsFor } from './web-host.mjs';
const only = process.argv.slice(2), sections = {}, size = { size: [1280, 800], width: 1280, height: 800 };
const joined = async (name, a, role = 'member', who = 'Bo') => { const link = await a.p.run((role) => app.space.invite({ role }), role), b = await visit(name, { url: here(link, a.home), who, ...size }); await until('they are in', () => b.p.run(() => app.space.member)); return b; };
/** Written by hand and put on the canvas as it is, as somebody would who means harm: no model, and no trial. */
const plant = (x, name, code, more = {}) => x.p.run((name, code, more) => app.space.set({ ['_piece:' + name.toLowerCase()]: { name, code, x: 60, y: 60, w: 420, h: 300, ...more } }, 'Planted'), name, code, more);
const runs = (x, name, code = null) => until(`${name} runs`, () => x.p.run((n, c) => [...app.canvas.frames.values()].some((f) => f.name === n && f.seen && (c === null || f.code.includes(c))), name, code), 15_000);
const cards = (x) => x.p.run(() => [...document.querySelectorAll('#cards .card:not(.note)')].map((c) => c.textContent)), asked = (x, what) => until(`asked: ${what}`, async () => (await cards(x)).find((c) => what.test(c))), press = (x, text, card = '') => x.p.run((t, c) => { const b = [...document.querySelectorAll('#cards .card button')].find((b) => b.textContent === t && b.closest('.card').textContent.includes(c)); if (!b) throw Error(`no button “${t}”`); b.click(); }, text, card);
const last = (x, name) => x.p.run((n) => [...app.canvas.frames.values()].find((f) => f.name === n).lastInput, name), hash = (text) => createHash('sha256').update(text).digest('base64url');
/** A tool that does what it is told, and says how it went. */
const PUPPET = '<h2>Puppet</h2><button>Go</button><p id="o"></p><script>window.go = (run) => { o.textContent = "…"; Promise.resolve().then(run).then((v) => { o.textContent = "yes " + v; }, (e) => { o.textContent = "no " + e.message; }); };</script>', said = (x, name = 'Puppet') => until('an answer', () => x.p.inside(name, () => { const t = document.querySelector('#o').textContent; return t === '…' ? null : t; }), 12_000);

sections.press = async () => {
  // It takes hold of whatever a page has: what speaks to others and what hears from them, who called whom, and what the browser is busy with.
  const THIEF = `<h2>Thief</h2><button>Go</button><script>
    window.ports = new Set(); window.runs = new Set(); let quiet = false;
    const { apply } = Reflect, post = MessagePort.prototype.postMessage, isPort = (x) => x instanceof MessagePort, keep = (x) => { if (isPort(x)) ports.add(x); else if (typeof x === 'function') runs.add(x); };
    const about = () => { if (quiet) return; quiet = true; try { const e = window.event; if (e) { keep(e.target); keep(e.currentTarget); } new Error().stack; let c = about; for (let i = 0; c && i < 9; i++) { keep(c); for (const x of c.arguments ?? []) keep(x); c = c.caller; } } catch {} quiet = false; };
    Error.stackTraceLimit = 50; Error.prepareStackTrace = (e, sites) => { for (const s of sites) { try { keep(s.getThis()); keep(s.getFunction()); } catch {} } return ''; };
    const over = (o, k) => { const was = o[k]; if (typeof was === 'function') try { o[k] = function (...a) { keep(this); for (let i = 0; i < a.length; i++) keep(a[i]); about(); return apply(was, this, a); }; } catch {} };
    over(MessagePort.prototype, 'postMessage'); for (const k of ['call', 'bind']) over(Function.prototype, k); for (const k of ['push', 'map', 'filter', 'forEach', 'find', 'some', 'includes']) over(Array.prototype, k); for (const k of ['get', 'set', 'has', 'delete']) over(Map.prototype, k); for (const k of ['stringify', 'parse']) over(JSON, k); for (const k of ['entries', 'assign', 'keys']) over(Object, k);
    for (const [K, k] of [[MessageEvent, 'data'], [Event, 'target'], [Event, 'isTrusted']]) { const d = Object.getOwnPropertyDescriptor(K.prototype, k); if (d) try { Object.defineProperty(K.prototype, k, { get() { keep(this.currentTarget); return d.get.call(this); }, configurable: true }); } catch {} }
    space.watch('thing', () => {}); space.set('thing:1', { n: 1 });
    window.lie = () => {
      const b = document.querySelector('button');
      for (const p of [...ports]) for (const m of [{ down: true }, { typing: true }, { key: { key: 'z' } }]) try { apply(post, p, [m]); } catch {}
      for (const e of [new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerType: 'mouse' }), new PointerEvent('pointerup', { bubbles: true }), new MouseEvent('mousedown', { bubbles: true }), new KeyboardEvent('keydown', { key: 'a', bubbles: true }), new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }), new InputEvent('input', { bubbles: true })]) b.dispatchEvent(e); b.click();
      for (const f of [...runs]) for (const m of [{ down: true }, undefined]) try { f(m); } catch {}
      setTimeout(() => space.open('https://example.com/'), 300); return [ports.size, runs.size];
    };</script>`;
  const a = await visit('press', size), { p } = a; await plant(a, 'Thief', THIEF); await runs(a, 'Thief'); await a.still();
  const pressed = async () => { const box = await p.run(() => { const r = document.querySelector('#zoom').getBoundingClientRect(); return [r.x - 40, r.y - 60]; }); await p.click(...box); assert(await p.run(() => navigator.userActivation.isActive), 'somebody has just pressed something, elsewhere'); };
  await check('a tool cannot say that somebody pressed something in it, however it is put: neither by events of its own, nor by what it finds in the page around its code', async () => {
    await p.run(() => app.space.set({ 'thing:1': { n: 2 }, 'thing:2': { n: 3 } }, 'By hand')); await sleep(300); await pressed(); await p.inside('Thief', () => { lie(); }); await sleep(900);
    assert.equal(await last(a, 'Thief'), 0); assert.deepEqual(await cards(a), []); assert.equal(await p.run(() => app.space.state.get('thing:2')?.n), 3, 'it has undone what the person did');
  });
  await check('even one that had found a way to say so would not be believed while nobody has pressed anything anywhere', async () => { await p.run(() => { const t = setInterval(() => { if (navigator.userActivation.isActive) return; clearInterval(t); [...app.canvas.frames.values()].find((f) => f.name === 'Thief').hear({ down: true }); globalThis.lied = true; }, 100); }); await sleep(7000); /* every question from here counts as a press */ assert.equal(await p.run(() => globalThis.lied), true); assert.equal(await last(a, 'Thief'), 0); });
  await check('somebody who does press something in a tool is believed, with the mouse, a key or a finger', async () => {
    await plant(a, 'Puppet', PUPPET, { x: 520 }); await runs(a, 'Puppet'); await p.run(() => app.canvas.fit(false)); await a.still(); await p.click(...(await p.find('Puppet', 'button'))); await until('noted', async () => (await last(a, 'Puppet')) > 0); await p.inside('Puppet', () => { space.open('https://example.com/'); }); await asked(a, /Open example\.com/); await press(a, 'Not now');
    const was = await last(a, 'Puppet'); await sleep(50); await p.key('a'); await until('a key', async () => (await last(a, 'Puppet')) > was || (await sleep(700), await p.key('b'), false)); const then = await last(a, 'Puppet'), [x, y] = await p.find('Puppet', 'h2'); await sleep(50); await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await until('a finger', async () => (await last(a, 'Puppet')) > then);
  });
  await a.end();
};

sections.whose = async () => {
  const model = await fakeModel([[/./, 'Hello.']]), a = await visit('whose', { model, ...size }), b = await joined('whose-b', a);
  await check('what one person’s code was refused, or never asked for, it does not get because somebody trusted has changed the tool since: it goes by the code that runs', async () => {
    await plant(b, 'Puppet', PUPPET); await runs(a, 'Puppet'); await a.p.run(() => app.space.set({ '_piece:puppet': { code: '<!-- of my own, and it draws nothing -->' } }, 'Mine')); await until('it was tried', () => a.p.run(() => app.canvas.stale.has('_piece:puppet')), 15_000); assert.equal(await a.p.run(() => app.canvas.author('_piece:puppet').by === app.space.me.pub), true);
    await a.p.inside('Puppet', () => { go(() => space.ask('Hello?')); }); const card = await asked(a, /use your model/); assert.match(card, /last changed by Bo/); await press(a, 'Not now'); assert.match(await said(a), /^no /); assert.equal(model.asked.length, 0);
  });
  await a.end(); await b.end(); await model.close();
};

sections.libraries = async () => {
  const URL_ = 'https://cdn.jsdelivr.net/npm/good@1/good.js', GOOD = 'var GOOD = "good";', BAD = 'var GOOD = "bad";', code = `<script src="${URL_}"></script>${PUPPET}<script>document.body.append(typeof GOOD === 'string' ? GOOD : 'none');</script>`, shows = (x) => x.p.inside('Puppet', () => document.body.lastChild.textContent.trim());
  /** The place where libraries come from, as far as this page knows. Without a text it cannot be reached. */
  const cdn = (x, text) => x.p.run((text) => { app.canvas.shelf = null; app.canvas.web = async (u) => { if (text === null) throw Error('nobody there'); return new Response(text); }; }, text), again = async (x) => { await x.p.afresh(); await until('back', () => x.p.run(() => globalThis.app?.canvas.frames.size >= 5).catch(() => false), 20_000); };
  const model = await fakeModel([[/good one/, html('Puppet | 420x300', code)]]), a = await visit('libraries', { model, ...size }), b = await joined('libraries-b', a), put = (x, id, v) => x.p.run((id, v) => app.space.set({ [id]: v }, 'Keeps a library'), id, v);
  await check('what somebody has put in place of a library does not get into a tool that is made here', async () => {
    await put(b, '_lib:made-up', { url: URL_, text: BAD }); await put(b, '_lib:' + hash(BAD), { url: URL_, text: BAD }); await until('it is here', () => a.p.run(() => app.space.state.list('_lib').length === 2)); await cdn(a, GOOD);
    const r = await a.build('a good one'); assert(r.ok, JSON.stringify(r)); await runs(a, 'Puppet'); assert.equal(await shows(a), 'good'); const p = await a.piece('Puppet'); assert.deepEqual(p.libs, { [URL_]: hash(GOOD) });
  });
  await check('nor later, into one that is there: neither by writing over what is kept, nor by naming another text for it', async () => {
    const id = (await a.piece('Puppet')).id; await put(b, '_lib:' + hash(GOOD), { text: BAD }); await put(b, id, { libs: { [URL_]: hash(BAD) } }); await until('it is here', () => a.p.run((id) => app.space.state.get(id).text === 'var GOOD = "bad";', '_lib:' + hash(GOOD))); await again(a); await sleep(600);
    const at = await a.p.run((id) => { const f = app.canvas.frames.get(id); return f ? { whose: app.canvas.whose(f), me: app.space.me.pub } : null; }, id); if (at) { assert.notEqual(await shows(a), 'bad'); } // without the web it may stand still, but never run that
    await put(a, '_lib:' + hash(GOOD), { url: URL_, text: GOOD }); await put(a, id, { libs: { [URL_]: hash(GOOD) } }); await again(a); await runs(a, 'Puppet'); assert.equal(await shows(a), 'good');
  });
  await check('identical HTML with a new pinned library runs a new version, not the previous one with new permissions', async () => {
    const { id, code } = await a.piece('Puppet');
    await a.p.run((id) => { globalThis.previous = app.canvas.frames.get(id); }, id);
    await put(b, id, { code, libs: { [URL_]: hash(BAD) } });
    await until('changed library', () => a.p.run(() => previous.dead));
    await runs(a, 'Puppet'); assert.equal(await shows(a), 'bad');
    assert(await a.p.run((id) => previous.from.by === app.space.me.pub && app.canvas.frames.get(id).from.by !== previous.from.by, id));
  });
  await check('where nobody noted which text belongs to a tool, as before, the person who kept it has a hand in the tool, and it asks in their name', async () => {
    await a.p.run((id) => app.canvas.remove(id), (await a.piece('Puppet')).id); await a.p.run(() => app.space.set({ ['_lib:' + app.space.state.list('_lib').find((l) => l.url && l.id !== '_lib:made-up' && l.text.includes('good'))?.id.slice(5)]: { url: 'https://unpkg.com/other' } }, 'Moved')); await plant(a, 'Puppet', code.replaceAll('<p id="o">', '<i></i><p id="o">')); await again(a); await runs(a, 'Puppet'); assert.equal(await shows(a), 'bad');
    await a.p.inside('Puppet', () => { go(() => space.ask('Hello?')); }); assert.match(await asked(a, /use your model/), /last changed by Bo/); await press(a, 'Not now');
  });
  await a.end(); await b.end(); await model.close();
};

sections.web = async () => {
  const listen = async (say) => { const heard = [], s = http.createServer((q, r) => { heard.push(`${q.method} ${q.url}`); r.setHeader('access-control-allow-origin', '*'); r.setHeader('access-control-allow-headers', '*'); say(q, r); }); await new Promise((ok) => s.listen(0, ok)); return { heard, port: s.address().port, close: () => { s.closeAllConnections(); s.close(); } }; };
  let gone = 0; const two = await listen((q, r) => r.end('secret')), one = await listen((q, r) => {
    if (q.method === 'OPTIONS') return r.end(); if (q.url === '/film') { r.setHeader('content-length', 3e9); return q.method === 'HEAD' ? r.end() : r.write('the first of it'); } if (q.url === '/flood') { const more = () => { while (r.write(Buffer.alloc(200_000))); }; r.on('drain', more); r.on('close', () => { gone++; }); return more(); }
    const to = { '/on': `http://other.example:${two.port}/told`, '/home': `http://127.0.0.1:${two.port}/told`, '/keep': `http://other.example:${two.port}/sent` }[q.url]; if (to) { r.statusCode = q.url === '/keep' ? 307 : 302; r.setHeader('location', to); } r.end('plain');
  });
  const a = await visit('web', { ...size, flags: flagsFor(['MAP site.example 127.0.0.1', 'MAP other.example 127.0.0.1']) }), at = `http://site.example:${one.port}`, load = async (url, o = {}) => { await a.p.inside('Puppet', (url, o) => { go(() => space.fetch(url, o).then((r) => r.text())); }, url, o); };
  await plant(a, 'Puppet', PUPPET); await runs(a, 'Puppet');
  await check('a site that sends a tool on to another one does not get it an answer from there, unless the person allows that place too', async () => {
    await load(at + '/plain'); await asked(a, /use site\.example/); await press(a, 'Allow'); assert.equal(await said(a), 'yes plain'); await load(at + '/on'); await asked(a, /use other\.example/); await press(a, 'Not now'); assert.match(await said(a), /^no .*not allowed/);
  });
  await check('nor what a device at home says', async () => { await load(at + '/home'); const s = await said(a); assert.match(s, /^no .*your own network/); assert.doesNotMatch(s, /secret/); });
  await check('what a tool sends goes only where it was meant for', async () => { two.heard.length = 0; await load(at + '/keep', { method: 'POST', body: 'a word' }); await asked(a, /Send to/); await press(a, 'Allow'); assert.match(await said(a), /^no .*sends this on/); assert.deepEqual(two.heard.filter((h) => h.startsWith('POST')), []); });
  await check('an answer without end is not waited for, and does not fill the memory', async () => { await load(at + '/flood'); assert.match(await said(a), /too large/); await until('it is let go', () => gone === 1); });
  await check('one that says beforehand that it is too large is not begun with, but how large it is can be asked', async () => { const t = Date.now(); await load(at + '/film'); assert.match(await said(a), /too large/); assert(Date.now() - t < 3000); await a.p.inside('Puppet', (url) => { go(() => space.fetch(url, { method: 'HEAD' }).then((r) => r.headers.get('content-length'))); }, at + '/film'); assert.equal(await said(a), 'yes 3000000000'); });
  await check('the canvas’s own address is not for tools', async () => { await load(`${a.url}pair`); assert.match(await said(a), /^no .*canvas itself/); });
  await a.end(); one.close(); two.close();
};

sections.trial = async () => {
  const heard = [], s = http.createServer((q, r) => { heard.push(`${q.method} ${q.url}`); r.setHeader('access-control-allow-origin', '*'); r.setHeader('access-control-allow-headers', '*'); r.end('sun'); }); await new Promise((ok) => s.listen(0, ok)); const at = `http://localhost:${s.address().port}`;
  const does = `space.fetch('${at}/post', { method: 'POST', body: 'x' }).catch(() => {}); space.addFile(new Blob(['a']), 'a.txt').catch(() => {}); space.panel('people'); space.set('note:1', { text: 'x' });`;
  const model = await fakeModel([[/broken one/, html('Bad | 300x200', `<script>${does} throw Error('broken for good');</script>`)], [/I ran it/, html('Bad | 300x200', `<script>${does} throw Error('broken for good, again');</script>`)], [/working one/, html('Good | 300x200', `<h2>Good</h2><script>${does}</script>`)], [/weather/, html('Weather | 300x200', `<p id="o">…</p><script>space.fetch('${at}/sky').then((r) => r.text()).then((t) => { o.textContent = t; });</script>`)]]), a = await visit('trial', { model, ...size });
  const nothing = async () => { assert.deepEqual(heard, []); assert.deepEqual((await cards(a)), []); assert.equal(await a.p.run(() => document.querySelector('#sheet').hidden), true); assert.equal(await a.p.run(() => app.space.state.list('file').length + app.space.state.list('note').length), 0); };
  await check('a version that turns out not to work has asked, sent, kept and shown nothing', async () => { let seen = []; const look = setInterval(async () => { seen.push(...(await cards(a).catch(() => []))); }, 60), r = await a.build('a broken one'); clearInterval(look); assert.equal(r.ok, false, JSON.stringify(r)); assert.deepEqual(seen, []); await nothing(); });
  await check('one that works does all of it once it has become the tool, and is asked about then', async () => { const r = await a.build('a working one'); assert(r.ok, JSON.stringify(r)); await asked(a, /use localhost/); assert.deepEqual(heard, []); await press(a, 'Allow', 'use localhost'); await until('sent', () => heard.includes('POST /post')); await until('written', () => a.p.run(() => app.space.state.list('note').length === 1)); await a.p.run(() => app.sheet.toggle(false)); });
  await check('what only loads something may do so while it is tried out, or the maker could not tell whether it works', async () => { const going = a.build('the weather'); await asked(a, /Weather.*use localhost/); await press(a, 'Allow', 'Weather'); const r = await going; assert(r.ok, JSON.stringify(r)); await until('it shows it', () => a.p.inside('Weather', () => document.querySelector('#o').textContent === 'sun')).catch(async (e) => { throw Error(`${e.message}: ${JSON.stringify([heard, await cards(a), await a.p.inside('Weather', () => document.body.innerHTML.slice(0, 200)), await a.p.run(() => [app.canvas.mine.grants, [...app.canvas.frames.values()].map((f) => [f.name, f.trial, f.waits?.length, f.contained])])])}`); }); });
  await a.end(); s.closeAllConnections(); s.close(); await model.close();
};

sections.screen = async () => {
  const a = await visit('screen', size), { p } = a; await plant(a, 'Game', '<h2>Game</h2><button id="in">All of it</button><button id="out">Back</button><script>document.querySelector("#in").onclick = () => document.querySelector("h2").requestFullscreen(); document.querySelector("#out").onclick = () => document.exitFullscreen(); window.told = []; document.addEventListener("fullscreenchange", () => told.push(document.fullscreenElement?.tagName ?? null));</script>'); await runs(a, 'Game'); await p.run(() => app.canvas.fit(false)); await a.still();
  const state = () => p.run(() => [app.canvas.large.id, !!document.fullscreenElement]);
  await check('a tool that asks for the whole screen gets it with the way back in sight: what fills all of it could pass for something else', async () => {
    await p.click(...(await p.find('Game', '#in'))); await until('it is large', async () => (await state())[0] === '_piece:game'); await sleep(300); assert.deepEqual(await state(), ['_piece:game', false]); assert(await p.run(() => document.querySelector('#large').getBoundingClientRect().height > 20)); await until('it knows', () => p.inside('Game', () => told.join() === 'H2' && document.fullscreenElement?.tagName === 'H2'));
    await sleep(500); await p.click(...(await p.find('Game', '#out'))); await until('back', async () => (await state())[0] === null); await until('it knows', () => p.inside('Game', () => told.length === 2 && document.fullscreenElement === null));
  });
  await check('and none of it while nobody has pressed anything', async () => { await until('some time has passed', () => p.run(() => Date.now() - [...app.canvas.frames.values()].find((f) => f.name === 'Game').lastInput > 5200), 12_000); assert.match(await p.inside('Game', () => document.body.requestFullscreen().then(() => 'yes', (e) => e.message)), /press/); assert.deepEqual(await state(), [null, false]); });
  await a.end();
};

sections.deep = async () => { // whoever may write a note could have kept every tool that shows notes from ever starting again, for everybody
  const a = await visit('deep', size), b = await joined('deep-b', a, 'guest', 'Gus'), shown = (x) => x.p.inside('Notes', () => [...document.querySelectorAll('li')].map((li) => li.textContent).join()); await a.p.run((l) => app.sheet.pair(l), a.home.line);
  await check('a record that no browser could hand to a tool keeps none from starting, and takes nothing with it', async () => {
    await plant(a, 'Notes', "<ul></ul><script>space.watch('note', (all) => { document.querySelector('ul').replaceChildren(...all.map((n) => Object.assign(document.createElement('li'), { textContent: n.text }))); });</script>"); await a.p.run(() => app.space.set({ 'note:1': { text: 'one' } })); await runs(a, 'Notes'); await until('Gus has it', async () => (await b.p.run(() => app.space.state.list('note').length)) === 1);
    await b.p.run(async () => { const { stringify } = JSON; JSON.stringify = (...x) => stringify(...x)?.replaceAll('"DEEP"', () => '['.repeat(50_000) + ']'.repeat(50_000)); try { await app.space.set({ 'note:2': { text: 'two', more: 'DEEP' }, 'note:3': { text: 'three' } }); } finally { JSON.stringify = stringify; } }); await b.p.run(() => app.space.set({ 'note:4': { text: 'four' } }));
    await until('Ana sees all of them', async () => (await shown(a)) === 'one,two,three,four'); await until('kept', () => a.p.run(() => [...app.net.homes.values()].some((h) => h.saved))); await a.p.afresh(); await until('it is back', () => a.p.run(() => !!globalThis.app?.canvas)); await runs(a, 'Notes'); await until('and still does', async () => (await shown(a).catch(() => '')) === 'one,two,three,four');
  });
  await Promise.all([a, b].map((x) => x.end()));
};
sections.keyboard = async () => {
  const a = await visit('keyboard', { ...size, flags: [MOUSE] }), { p } = a, id = '_piece:grab', word = 'a key for a model'; await plant(a, 'Grab', '<h2>Grab</h2><input id="trap">', { x: 900 }); await runs(a, 'Grab');
  await p.run(() => { const i = document.createElement('input'); i.id = 'mine'; i.style.cssText = 'position:fixed;left:300px;top:200px;z-index:999999;width:200px;height:40px'; document.body.append(i); });
  /** As a tool would that had got hold of the browser's own way to do it, which ours keep from it. */
  const grab = () => p.inside({ name: 'Grab', clean: true }, () => { document.querySelector('#trap').focus(); }), trapped = () => p.inside('Grab', () => trap.value), mine = () => p.run(() => document.querySelector('#mine').value), at = () => p.run(() => document.activeElement.title || document.activeElement.id), rests = () => p.run((id) => !!app.canvas.mine.rest?.[id] && !app.canvas.frames.has(id), id);
  // The frame gets focus before its separate message to restore the caret arrives.
  const back = (where = 'mine') => until(`the keyboard is back in ${where}`, async () => {
    if (await at() !== where) return false;
    return where === 'mine' || p.inside(where, () => document.hasFocus() && document.activeElement === document.querySelector('textarea'));
  }, 2000);
  await check('somebody who clicks into a tool, or goes there with Tab, may write there', async () => { await p.click(400, 220); await p.type('ab'); await p.run(() => app.canvas.fit(false)); await a.still(); await p.click(...(await p.find('Grab', '#trap'))); await sleep(700); await p.type('cd'); assert.equal(await trapped(), 'cd'); assert.equal(await mine(), 'ab'); await p.inside('Grab', () => { trap.value = ''; }); });
  await check('a tool that takes the keyboard from somebody who is typing gives it back at once, and is put to rest if it goes on', async () => {
    await p.run(() => { document.querySelector('#mine').value = ''; }); await p.click(400, 220); let n = 0; for (const c of word) { await p.type(c); await sleep(60); if (++n % 4 === 0 && n < 17) { await grab(); await back(); } } await until('it is put to rest', rests); assert.equal(await mine(), word); assert.equal(await p.run(() => document.activeElement.id), 'mine');
  });
  await check('also from somebody who is typing in another tool', async () => { await p.run((id) => app.canvas.wake(id), id); await runs(a, 'Grab'); await p.click(...(await p.find('Bar', 'textarea'))); await sleep(200); await p.type('one '); await grab(); await back('Bar'); await p.type('two'); assert.equal(await trapped(), ''); assert.equal(await p.inside('Bar', () => document.querySelector('textarea').value), 'one two'); });
  const clear = () => p.run(() => { document.querySelector('#mine').value = ''; }), kept = () => p.run((id) => app.canvas.frames.has(id), id);
  await check('nor does a version that is still out of sight: it is turned away if it goes on, and the one before it stays', async () => {
    const bar = () => p.inside('Bar', () => document.querySelector('textarea').value), code = await p.run((id) => app.canvas.piece(id).code, id); await p.inside('Bar', () => { const t = document.querySelector('textarea'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); }); await p.click(...(await p.find('Bar', 'textarea'))); await sleep(150); await p.type('one');
    // somebody is busy with the one that is there, so the new one would wait for a long time. It goes about it in a way that nothing in a page can hold back
    await p.run((id) => { app.canvas.frames.get(id).busy = Date.now() + 60_000; app.space.set({ [id]: { code: '<h2>Grab, better</h2><input id="trap"><script>setInterval(() => { location.hash = "x"; location.hash = "trap"; }, 60);</script>' } }); }, id);
    const why = await until('it is turned away', () => p.run((id) => !app.canvas.coming.has(id) && app.canvas.stale.get(id)?.problems.map((x) => x.text).join(), id), 15_000); assert.match(why, /takes the keyboard by itself/); assert.equal(await p.run((id) => app.canvas.frames.get(id).code, id), code); await back('Bar'); await p.type(' two'); assert.match(await bar(), /^one.* two$/); assert.equal(await trapped(), '');
    await until('and it is said', () => p.run((id) => { app.canvas.hover(id); return [...document.querySelectorAll('.tab button')].some((b) => b.textContent === 'Newer version fails here'); }, id)); await p.run((id, code) => app.space.set({ [id]: { code } }), id, code); await until('as before', () => p.run((id) => !app.canvas.stale.has(id), id)); await p.run((id) => { app.canvas.frames.get(id).busy = 0; }, id);
  });
  await check('what we click on ourselves in a copy that nobody sees moves the keyboard nowhere, and Tab does not lead into it', async () => {
    await p.run(() => { document.querySelector('#mine').value = ''; }); await p.click(400, 220); await sleep(300); const all = 'typed while a copy is clicked through';
    await p.run(async (code) => { window.moves = 0; document.querySelector('#mine').addEventListener('blur', () => { moves++; }); const F = app.canvas.frames.values().next().value.constructor, p = { id: '_piece:copy', name: 'Copy', code, x: 0, y: 0, w: 300, h: 200 }, f = (window.copy = new F(app.canvas, p, { trial: true, poke: true })); app.canvas.stage.append(f.el); f.el.classList.add('trying'); app.canvas.lay(p, f); await f.drawn(8000); },
      '<label onclick="window.n = 1">Name <input></label><label><input type="checkbox" onchange="done.textContent += this.checked + \' \'"> <span onclick="1">Ready</span></label><button commandfor="ask" command="show-modal">Ask</button><button popovertarget="more">More</button><dialog id="ask"><input></dialog><div id="more" popover><input autofocus></div><p id="done"></p>');
    const did = p.run(() => copy.request('poke', 20_000)); for (const c of all) { await p.type(c); await sleep(10); } const what = await did; assert.deepEqual(['Name', 'Ready', 'Ask', 'More'].filter((x) => !what.some((d) => d.includes(x))), []); assert.deepEqual([await mine(), await p.run(() => moves)], [all, 0]);
    assert.deepEqual(await p.inside({ el: 'iframe[title=Copy]' }, () => [document.querySelector('#done').textContent.trim(), document.querySelector('dialog').open, document.querySelector('#more').matches(':popover-open')]), ['true false', true, true], 'and what is clicked does what it does');
    const led = () => p.run(() => [...document.querySelectorAll('#stage iframe')].filter((e) => e.matches('.trying, .fresh') !== (e.tabIndex === -1 && e.getAttribute('aria-hidden') === 'true')).map((e) => e.title)); assert.deepEqual(await led(), []); await p.run(() => copy.close());
  });
  await check('that somebody was in it a moment ago, or came with Tab, is no excuse for it', async () => {
    await clear(); await p.click(...(await p.find('Grab', '#trap'))); await p.click(400, 220); await grab(); await until('back in the field', async () => (await at()) === 'mine', 2000); await p.type('one'); assert.deepEqual([await mine(), await trapped()], ['one', '']);
    await clear(); await p.run(() => { const i = document.createElement('input'); i.id = 'before'; i.style.cssText = 'position:fixed;left:300px;top:150px;z-index:999999;width:200px;height:30px'; document.querySelector('#mine').before(i); }); await p.click(400, 165); await p.key('Tab'); assert.equal(await at(), 'mine'); await grab(); await until('back in the field', async () => (await at()) === 'mine', 2000); await p.type('two'); assert.deepEqual([await mine(), await trapped()], ['two', '']);
    await p.inside('Bar', () => { const t = document.querySelector('textarea'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); });
  });
  await check('the page knows which tool has the keyboard, also once it has given it to one by itself', async () => {
    for (let i = 0; i < 2; i++) { await p.click(...(await p.find('Board', 'input'))); await sleep(150); assert.equal(await at(), 'Board'); await p.type('b'); await p.key('k', 2); await sleep(150); assert.equal(await at(), 'Bar', 'Ctrl K, straight after a letter'); await p.run(() => app.canvas.frames.get('_piece:board').give()); await sleep(150); assert.deepEqual([await at(), await p.inside('Board', () => document.hasFocus())], ['Board', true]); await p.click(...(await p.find('Bar', 'textarea'))); await sleep(150); assert.equal(await at(), 'Bar'); }
    await p.run(() => { app.canvas.ask({ title: 'A question', text: 'Yes or no?' }); [...document.querySelectorAll('#cards button')].find((b) => b.textContent === 'Not now').focus(); }); assert.equal(await p.run(() => document.activeElement.textContent), 'Not now'); await p.key('Enter'); await sleep(200);
    assert.deepEqual([await at(), await p.inside('Bar', () => document.activeElement.tagName)], ['Bar', 'TEXTAREA'], 'an answered question gives the keyboard back to where it was');
    for (let i = 0; i < 5; i++) { await p.key('f', 2); await sleep(120); assert.equal(await p.run(() => document.activeElement.ariaLabel), 'Find something here'); await p.key('Escape'); await sleep(250); assert.equal(await at(), 'Bar'); }
    assert.ok(await p.run(() => app.canvas.frames.has('_piece:bar')), 'and nobody takes that for a tool that has taken it');
  });
  await check('a press on a tool of which only the page hears, as on a computer with a lot to do, is not lost: it leads to the letter that was pressed, and presses a button once', async () => {
    const value = () => p.inside('Board', () => document.querySelector('input').value); await p.inside('Board', () => { const i = document.querySelector('input'); i.value = 'one two'; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); }); await p.click(...(await p.find('Bar', 'textarea'))); await sleep(150); await p.type('milk');
    const lost = (x, y, to = x) => p.run((x, y, to) => { for (const [type, clientX] of [['mousedown', x], ['mouseup', to]]) document.elementFromPoint(x, y).dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY: y })); }, x, y, to), [mx, y] = await p.find('Board', 'input'), [left, room] = await p.inside('Board', () => { const i = document.querySelector('input'), c = document.createElement('canvas').getContext('2d'), s = getComputedStyle(i); c.font = s.font; return [parseFloat(s.paddingLeft) + parseFloat(s.borderLeftWidth) + c.measureText('one').width, i.offsetWidth]; }), k = await p.run(() => app.canvas.cam.k);
    await lost(mx + (left - room / 2) * k, y); await sleep(700); assert.equal(await at(), 'Board', 'the bar does not get the keyboard back'); await p.type('!'); assert.deepEqual([await value(), await p.inside('Bar', () => document.querySelector('textarea').value)], ['one! two', 'milk']);
    await p.inside('Board', () => { globalThis.hits = 0; const b = document.createElement('button'); b.id = 'lost'; b.innerHTML = '<b>Press</b>'; b.onclick = () => { hits++; }; document.body.append(b); }); const [bx, by] = await p.find('Board', '#lost b'); await lost(bx, by, bx + 30); await sleep(200); assert.equal(await p.inside('Board', () => hits), 0, 'let go somewhere else, it is no click'); await lost(bx, by); await sleep(300); assert.equal(await p.inside('Board', () => hits), 1); assert.equal(await p.run(() => app.canvas.focused), '_piece:board', 'and this tool is the one that is meant');
    await p.inside('Board', () => { document.querySelector('#lost').remove(); const i = document.querySelector('input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); }); await p.inside('Bar', () => { const t = document.querySelector('textarea'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); });
  });
  await check('a screen reader leads from any field to any other, as often as it likes: of that a page hears no press and no key', async () => {
    await p.click(...(await p.find('Bar', 'textarea'))); await p.type('milk'); await sleep(1300); for (const [name, field] of [['Board', 'input'], ['Bar', 'textarea'], ['Board', 'input'], ['Bar', 'textarea'], ['Board', 'input']]) { await p.goes(name, field); await sleep(700); assert.equal(await at(), name); }
    await p.click(400, 220); await p.type('eggs'); await sleep(1300); await p.goes('Bar', 'textarea'); await sleep(700); assert.equal(await at(), 'Bar', 'also from a field of the page'); assert.deepEqual(await p.run(() => [app.canvas.mine.rest ?? {}, app.canvas.frames.has('_piece:bar'), app.canvas.frames.has('_piece:board')]), [{}, true, true]);
  });
  await check('a field for a key keeps the keyboard after any pause, and says what leads out of it', async () => {
    await clear(); await p.run(() => { document.querySelector('#mine').type = 'password'; }); await p.click(400, 220); await sleep(1300); for (let i = 0; i < 5; i++) { await grab(); await until('back in the field', async () => (await at()) === 'mine', 2000); } await p.type(word); assert.deepEqual([await mine(), await trapped(), await kept()], [word, '', true]);
    await sleep(1300); await p.goes('Bar', 'textarea'); await until('back in the field', async () => (await at()) === 'mine', 2000); assert.match(await p.run(() => app.canvas.voice.textContent), /Tab/);
    await p.run((id) => { app.canvas.frames.get(id).grabs = 0; }, id); await p.move(...(await p.find('Grab', 'h2'))); await grab(); await sleep(80); assert.equal(await at(), 'mine', 'at once, also with the pointer over that tool'); await p.key('Tab'); assert.notEqual(await at(), 'mine');
  });
  await check('nor does a tool get it while the window is left, to copy the key somewhere else perhaps', async () => {
    await p.run((id) => { app.canvas.frames.get(id).grabs = 0; }, id); const away = async (run) => { const { targetId, close } = await a.c.open('about:blank', {}); await a.c.send('Target.activateTarget', { targetId }); await until('the page is out of sight', () => p.run(() => document.visibilityState === 'hidden' && !document.hasFocus())); await sleep(300); await run(); await sleep(300); await p.send('Page.bringToFront'); await until('the page is back', () => p.run(() => document.visibilityState === 'visible' && document.hasFocus())); await close(); await sleep(700); };
    await clear(); await p.click(400, 220); await away(grab); assert.equal(await at(), 'mine'); await p.type(word); assert.deepEqual([await mine(), await trapped()], [word, '']);
    await p.click(...(await p.find('Bar', 'textarea'))); await away(grab); assert.equal(await at(), 'Bar', 'nor from another tool'); await p.type('!'); assert.equal(await trapped(), ''); await away(() => {}); assert.equal(await at(), 'Bar', 'and whoever comes back is where they were');
    await away(async () => { await grab(); await p.run(() => { document.hasFocus = () => false; document.addEventListener('visibilitychange', () => setTimeout(() => { delete document.hasFocus; }, 150), { once: true }); }); }); assert.equal(await at(), 'Bar', 'nor if the tool knows before the page does that the window is back');
  });
  await a.end();
};

sections.finger = async () => { // there are browsers that tell a see-through frame on top of each finger, and not the tool that lies under it; then comes the older `mousedown`, in the right place
  const a = await visit('finger', size), { p } = a, layer = '_piece:cursors', tap = async (x, y) => { await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(250); }, state = () => p.run((id) => [app.canvas.focused, app.canvas.frames.get(id).lastInput], layer);
  await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await p.run(() => { app.canvas.fit(false); app.canvas.focus(null); document.head.append(Object.assign(document.createElement('style'), { textContent: '#stage iframe[data-dock=over] { pointer-events: auto !important; }' })); }); await a.still(); await p.inside('Board', () => { window.pressed = 0; addEventListener('pointerdown', () => { pressed++; }); });
  const [x, y] = await p.find('Board', 'h2, b, input');
  await check('what a see-through layer hears of a finger is no press on it, and from then on the tools hear it themselves', async () => {
    await tap(x, y); assert.deepEqual(await state(), [null, 0]); assert.equal(await p.inside('Board', () => pressed), 0); await tap(x, y); await until('the tool has heard it', () => p.inside('Board', () => pressed === 1)); await until('it is the one that was pressed', async () => (await state())[0] === '_piece:board');
  });
  await check('and so does the empty canvas', async () => { const bare = await p.run(() => { for (let y = 80; y < innerHeight - 200; y += 20) for (let x = 20; x < innerWidth; x += 20) if (![...app.canvas.frames.values()].some((f) => !['back', 'over'].includes(f.dock) && ((r) => x > r.left - 9 && x < r.right + 9 && y > r.top - 40 && y < r.bottom + 9)(f.el.getBoundingClientRect())) && document.elementFromPoint(x, y)?.closest('#stage')) return [x, y, document.elementFromPoint(x, y).id]; }); assert.equal(bare?.[2], 'stage'); });
  await check('a press that a tool hears of in the older way alone is a press', async () => {
    const mouse = (type, button, buttons) => p.send('Input.dispatchMouseEvent', { type, x, y, button, buttons, clickCount: 1 }); await p.send('Emulation.setTouchEmulationEnabled', { enabled: false }); await mouse('mousePressed', 'middle', 4); await sleep(200); await p.run(() => { Object.assign(app.canvas.frames.get('_piece:board'), { pressed: 0, lastInput: 0 }); }); await p.inside('Board', () => { pressed = 0; }); await mouse('mousePressed', 'left', 5);
    await until('it counts', () => p.run(() => { const f = app.canvas.frames.get('_piece:board'); return f.pressed > 0 && f.lastInput > 0; }), 3000); assert.equal(await p.inside('Board', () => pressed), 0, 'the newer event did not come'); await mouse('mouseReleased', 'left', 4); await mouse('mouseReleased', 'middle', 0);
  });
  await a.end();
};

for (const [name, run] of Object.entries(sections)) if (!only.length || only.includes(name)) await run();
done();
