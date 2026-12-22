// Two people type in the same text at the same moment, in real browsers, in tools written the way tools are written: none of them knows about it.
import assert from 'node:assert/strict'; import { check, done } from './check.mjs'; import { sleep, until } from './chrome.mjs'; import { fakeModel } from './fake-model.mjs'; import { here, html, visit } from './visit.mjs';
const only = process.argv.slice(2), SHOTS = process.env.SHOTS;
// one keeps the box and fills it unless someone is in it; one draws everything again after each change and saves a little later; one says what it wants
const PLAIN = `<textarea id=t rows=6 style="width:100%"></textarea><p id=n></p><script>
const t = document.querySelector('#t'); let id; space.watch('memo', (all) => { if (!all.length) return; id = all[0].id; if (document.activeElement !== t) t.value = all[0].body ?? ''; document.querySelector('#n').textContent = (all[0].body ?? '').length; });
t.oninput = () => space.set(id, { body: t.value, touched: Date.now() });</script>`;
const REDRAW = `<div id=l></div><button id=a>Add</button><script>
const l = document.querySelector('#l'); let wait; document.querySelector('#a').onclick = () => space.add('slip', { text: '' });
space.watch('slip', (all) => l.replaceChildren(...all.map((s) => { const d = document.createElement('div'), t = document.createElement('textarea'); d.dataset.record = s.id; t.rows = 4; t.style.width = '100%'; t.value = s.text; t.oninput = () => { clearTimeout(wait); wait = setTimeout(() => space.set(s.id, { text: t.value }), 200); }; d.append(t); return d; })));</script>`;
const SAID = `<textarea rows=6 data-text="page:one.body" style="width:100%"></textarea>`;
const PICK = `<select id=s></select><textarea id=t rows=5 style="width:100%"></textarea><script>
const s = document.querySelector('#s'), t = document.querySelector('#t'); let all = []; const at = () => all.find((x) => x.id === s.value);
space.watch('leaf', (list) => { all = list; const was = s.value; s.replaceChildren(...list.map((x) => new Option(x.name, x.id))); if (was) s.value = was; if (document.activeElement !== t) t.value = at()?.body ?? ''; });
s.onchange = () => { t.value = at()?.body ?? ''; }; t.oninput = () => at() && space.set(at().id, { body: t.value });</script>`;
const FORM = `<form><textarea rows=3></textarea><button>Add</button></form><ul></ul><script>
const f = document.querySelector('form'), t = f.querySelector('textarea'), send = () => { if (t.value.trim()) space.add('post', { text: t.value.trim() }); f.reset(); t.focus(); }; f.onsubmit = (e) => { e.preventDefault(); send(); }; t.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } };
space.watch('post', (all) => document.querySelector('ul').replaceChildren(...all.map((p) => Object.assign(document.createElement('li'), { textContent: p.text }))));</script>`;
const CHESS = `<p id=l></p><button id=new>Set up</button><script>
space.watch('piece', (all) => document.querySelector('#l').replaceChildren(...all.map((p) => { const b = document.createElement('b'); b.textContent = p.name + ' ' + p.at; b.onclick = () => space.set(p.id, { at: 'd4' }); return b; })));
if (!space.list('piece').length) { space.set('piece:queen', { name: 'queen', at: 'd1' }); space.set('piece:king', { name: 'king', at: 'e1' }); space.set('theme:main', { wood: 'oak' }); space.set('canvas:main', { size: 8 }); }</script>`;
const TOOLS = { Plain: PLAIN, Redraw: REDRAW, Said: SAID, Pick: PICK, Post: FORM, Chess: CHESS }, model = await fakeModel(Object.entries(TOOLS).map(([name, code]) => [new RegExp(`make ${name}`), html(`${name} | 420x260`, code)]));
const a = await visit('ana', { model }); await a.p.run((l) => app.sheet.pair(l), a.home.line); await until('kept', () => a.p.run(() => [...app.net.homes.values()].some((h) => h.saved))); const b = await visit('bo', { url: here(await a.p.run(() => app.space.invite()), a.home), who: 'Bo' });
const make = async (name) => { await a.say(`make ${name}`); await a.made(name); await until('Bo has it', () => b.p.run((n) => [...app.canvas.frames.values()].some((f) => f.name === n && f.seen), name)); for (const v of [a, b]) await v.fit(); };
const val = (v, name) => v.p.inside(name, () => document.querySelector('textarea').value), put = async (v, name, at) => { await v.p.click(...(await v.p.find(name, 'textarea'))); await v.p.inside(name, (at) => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(at < 0 ? t.value.length : at, at < 0 ? t.value.length : at); }, at); }, caret = (v, name) => v.p.inside(name, () => { const t = document.querySelector('textarea'); return [t.selectionStart, t.value.slice(0, t.selectionStart)]; });
const field = (v, id, f) => v.p.run((id, f) => app.space.state.get(id)?.[f], id, f), slow = async (v, text) => { for (const c of text) { await v.p.type(c); await sleep(12); } };
const part = async (n, run) => { if (!only.length || only.includes(n)) await run(); };
await part('plain', async () => {
  await make('Plain'); await a.p.run(() => app.space.set({ 'memo:1': { body: 'First line.\nLast line.' } })); await until('both show it', async () => (await val(a, 'Plain')).includes('Last') && (await val(b, 'Plain')).includes('Last'));
  await check('an ordinary text box: two people type in it at the same moment, both see both, and nobody’s cursor jumps', async () => {
    await put(a, 'Plain', 'First line.'.length); await put(b, 'Plain', -1); await Promise.all([slow(a, ' Ana writes here'), slow(b, ' Bo writes there')]); const all = 'First line. Ana writes here\nLast line. Bo writes there';
    await until('both have both', async () => (await val(a, 'Plain')) === all && (await val(b, 'Plain')) === all); assert.equal(await field(a, 'memo:1', 'body'), all); assert.deepEqual(await caret(a, 'Plain'), [27, 'First line. Ana writes here']); assert.equal((await caret(b, 'Plain'))[0], all.length);
    const n = await a.p.run(() => [...app.space.history.log.values()].filter((e) => e.v['memo:1']?.body?.$text).length); assert(n > 2 && n < 40, `${n} changes`); assert.equal(await a.p.run(() => app.space.state.others('memo:1', 'body').length), 0);
  });
  await check('each sees where the other is', async () => {
    await until('Bo’s cursor at Ana’s', () => a.p.inside('Plain', () => [...document.documentElement.querySelectorAll('[data-of]')].map((e) => e.textContent).join() === 'Bo')); if (SHOTS) await a.shot('together'); const [x, y] = await a.p.inside('Plain', () => { const r = document.querySelector('[data-of]').getBoundingClientRect(), t = document.querySelector('textarea').getBoundingClientRect(); return [r.left - t.left, r.top - t.top]; }); assert(x > 100 && y > 15, `${x}, ${y}: at the end of the second line`);
    await b.p.inside('Plain', () => document.querySelector('textarea').blur()); await until('it goes with them', () => a.p.inside('Plain', () => !document.querySelector('[data-of]')));
  });
  await check('Ctrl+Z takes back what I typed and leaves what the other typed meanwhile', async () => {
    await sleep(1700); await put(a, 'Plain', 0); await slow(a, 'Oh. '); await until('Bo sees it', async () => (await val(b, 'Plain')).startsWith('Oh. ')); await put(b, 'Plain', 4); await slow(b, 'Well, '); await until('Ana sees it', async () => (await val(a, 'Plain')).startsWith('Oh. Well, First')); await a.p.key('z', 2); await until('only hers is gone', async () => (await val(b, 'Plain')).startsWith('Well, First')); await a.p.key('y', 2); await until('and back', async () => (await val(b, 'Plain')).startsWith('Oh. Well, First')); assert.equal(await val(a, 'Plain'), await val(b, 'Plain'));
  });
});
await part('redraw', async () => {
  await make('Redraw'); await a.p.run(() => app.space.set({ 'slip:1': { text: 'one' }, 'slip:2': { text: 'two' } })); await until('there', async () => (await val(b, 'Redraw')) === 'one');
  await check('a tool that draws everything again after every change, and saves a little later', async () => {
    await put(a, 'Redraw', 0); await put(b, 'Redraw', -1); await Promise.all([slow(a, 'Ana says '), slow(b, ' and Bo agrees')]); const all = 'Ana says one and Bo agrees'; await until('both have both', async () => (await val(a, 'Redraw')) === all && (await val(b, 'Redraw')) === all && (await field(a, 'slip:1', 'text')) === all).catch(async (e) => { throw Error(`${e.message}: ${JSON.stringify([await val(a, 'Redraw'), await val(b, 'Redraw'), await field(a, 'slip:1', 'text'), await field(b, 'slip:1', 'text')])}`); });
    assert.equal((await caret(a, 'Redraw'))[1], 'Ana says '); assert.equal(await a.p.inside('Redraw', () => document.activeElement.tagName), 'TEXTAREA'); assert.equal(await field(a, 'slip:2', 'text'), 'two');
  });
});
await part('said', async () => {
  await make('Said'); await check('data-text is all it takes: the box fills, saves and shares itself', async () => {
    await put(a, 'Said', 0); await slow(a, 'Hello'); await until('Bo has it', async () => (await val(b, 'Said')) === 'Hello'); await put(b, 'Said', -1); await put(a, 'Said', 0); await Promise.all([slow(a, 'Well. '), slow(b, ' everyone')]); await until('both', async () => (await val(a, 'Said')) === 'Well. Hello everyone' && (await val(b, 'Said')) === 'Well. Hello everyone'); assert.equal(await field(b, 'page:one', 'body'), 'Well. Hello everyone');
    await a.p.run(() => app.space.set({ 'page:one': { body: 'Written by a program' } })); await until('that comes in too', async () => (await val(b, 'Said')) === 'Written by a program');
  });
});
await part('pick', async () => {
  await make('Pick'); await a.p.run(() => app.space.set({ 'leaf:1': { name: 'Red', body: 'red one' }, 'leaf:2': { name: 'Blue', body: 'blue one' } })); await until('there', async () => (await val(a, 'Pick')) === 'red one' && (await val(b, 'Pick')) === 'red one');
  await check('one box for many notes: what was typed for one never lands in another', async () => {
    const pick = (v, id) => v.p.inside('Pick', (id) => { const s = document.querySelector('select'); s.value = id; s.dispatchEvent(new Event('change')); }, id); await put(a, 'Pick', -1); await slow(a, '!'); await pick(a, 'leaf:2'); assert.equal(await val(a, 'Pick'), 'blue one'); await put(b, 'Pick', 0); await slow(b, 'dark '); await sleep(600);
    assert.equal(await val(a, 'Pick'), 'blue one'); assert.equal(await field(a, 'leaf:1', 'body'), 'dark red one!'); assert.equal(await field(b, 'leaf:2', 'body'), 'blue one'); await put(a, 'Pick', -1); await slow(a, '?'); await pick(b, 'leaf:2'); await until('Bo looks at it too', async () => (await val(b, 'Pick')) === 'blue one?').catch(() => pick(b, 'leaf:2')); await put(b, 'Pick', 0); await slow(b, 'sky ');
    await until('both', async () => (await val(a, 'Pick')) === 'sky blue one?' && (await field(a, 'leaf:2', 'body')) === 'sky blue one?'); assert.equal(await field(a, 'leaf:1', 'body'), 'dark red one!');
  });
});
await part('form', async () => {
  await make('Post'); await check('a box that only adds new things stays what it is', async () => {
    await put(a, 'Post', 0); await slow(a, 'one'); await a.p.key('Enter'); await until('added', () => a.p.run(() => app.space.state.list('post').length === 1)); await slow(a, 'two'); await a.p.key('Enter'); await until('added too', () => b.p.run(() => app.space.state.list('post').length === 2)); await slow(a, 'three'); await sleep(500); assert.deepEqual(await b.p.run(() => app.space.state.list('post').map((p) => p.text)), ['one', 'two']); assert.equal(await val(a, 'Post'), 'three');
  });
});
await part('words', async () => {
  await check('a chess set may call its records piece, theme and canvas: every word is free, and what the canvas itself is made of stays out of reach', async () => {
    await make('Chess'); await until('set up', () => b.p.inside('Chess', () => document.querySelectorAll('b').length === 2)); const before = await a.p.run(() => app.canvas.pieces().map((p) => p.name).sort().join()); await b.p.click(...(await b.p.find('Chess', 'b'))); await until('moved', () => a.p.inside('Chess', () => document.querySelector('b').textContent === 'queen d4'));
    const seen = await a.p.run(() => ({ kinds: ['piece', 'theme', 'canvas'].map((k) => app.space.state.list(k).length), pieces: app.canvas.pieces().map((p) => p.name).sort().join(), used: app.canvas.running().map((f) => f.problems.length).reduce((x, y) => x + y, 0) })); assert.deepEqual(seen, { kinds: [2, 1, 1], pieces: before, used: 0 });
    assert.deepEqual(await a.p.inside('Chess', () => Promise.all([space.list('_piece').length, space.get('_piece:bar')])), [0, null]); await a.p.inside('Chess', () => space.set('_piece:bar', { code: 'mine' })); await sleep(300); assert.notEqual(await field(a, '_piece:bar', 'code'), 'mine');
  });
});
await Promise.all([a.end(), b.end()]); model.close(); done();
