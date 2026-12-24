// A new version of a tool takes over from the one before, or a tool draws itself anew, while somebody is at it. What they had goes along, and nothing is done twice or to the wrong thing.
import assert from 'node:assert/strict';
import { sleep, until } from './chrome.mjs'; import { fakeModel } from './fake-model.mjs'; import { check, done } from './check.mjs'; import { html, visit } from './visit.mjs';
const sections = {}, only = process.argv.slice(2), size = { size: [1280, 800], width: 1280, height: 800 };
/** A canvas with these tools beside each other: { name: code }. */
async function canvas(name, tools, more = {}) {
  const a = await visit(name, { ...size, ...more }), { p } = a, id = (n) => `_piece:${n.toLowerCase()}`, set = (v) => p.run((v) => app.space.set(v).then(() => null), v), has = (n, what) => until(`${n} runs ${what}`, () => p.run((id, what) => app.canvas.frames.get(id)?.code.includes(what) && !!app.canvas.frames.get(id).seen, id(n), what), 20_000);
  const put = async (all) => { await set(Object.fromEntries(Object.entries(all).map(([n, code]) => [id(n), { code }]))); for (const [n, code] of Object.entries(all)) await has(n, code.slice(0, code.indexOf('</p>'))); };
  await set(Object.fromEntries(Object.keys(tools).map((n, i) => [id(n), { name: n, code: '<p>empty</p>', x: 700 + (i % 4) * 280, y: Math.floor(i / 4) * 260, w: 260, h: 240 }]))); await put(tools); await a.fit(); await a.still();
  const press = async (n, what, text) => p.click(...(await p.find(n, what, text))), text = (n, what) => p.inside(n, (s) => document.querySelector(s)?.textContent ?? null, what), value = (n, what) => p.inside(n, (s) => document.querySelector(s)?.value ?? null, what), notes = () => p.run(() => [...document.querySelectorAll('#cards .note')].map((n) => n.textContent));
  return { ...a, id, set, put, has, press, text, value, notes, focus: async (n, what) => { await press(n, 'p'); await p.inside(n, (s) => document.querySelector(s).focus(), what); }, get: (id) => p.run((id) => app.space.state.get(id), id), list: (kind) => p.run((k) => app.space.state.list(k), kind) };
}

/** What somebody has chosen or written, when the tool changes. */
sections.goes = async () => {
  const PICK = (n) => `<p>${n}</p><select><option value="">All</option><option value="p:ab12">Ana</option></select><b>all</b><script>document.querySelector('select').onchange = (e) => { document.querySelector('b').textContent = 'only ' + e.target.value; };</script>`;
  // it watches what a script puts into its field, as React does, and draws what it knows
  const WATCHED = (n) => `<p>${n}</p><input placeholder="Name"><b></b><script>const f = document.querySelector('input'), is = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); let state = '', seen = ''; Object.defineProperty(f, 'value', { configurable: true, get() { return is.get.call(this); }, set(v) { seen = '' + v; is.set.call(this, v); } }); document.addEventListener('input', () => { const now = is.get.call(f); if (now !== seen) { seen = state = now; draw(); } }); const draw = () => { document.querySelector('b').textContent = 'Hello ' + state; if (f.value !== state) f.value = state; }; setInterval(draw, 100);</script>`;
  const SLIDE = (n) => `<p>${n}</p><input type="range" value="50" oninput="space.set('light:a', { level: this.value })">`, TAG = (n) => `<p>${n}</p><input placeholder="Tag" onchange="space.add('tag', { name: this.value })">`, MEMO = (n) => `<p>${n}</p><div contenteditable style="min-height:30px;border:1px solid" onblur="space.add('memo', { text: this.innerText })"></div>`;
  const a = await canvas('over-goes', { Pick: PICK('one'), Gone: PICK('two'), Watched: WATCHED('three'), Slide: SLIDE('four'), Tag: TAG('five'), Memo: MEMO('six') }), { p } = a; await a.set({ 'light:a': { level: '50' } });
  for (const n of ['Pick', 'Gone']) { await a.focus(n, 'select'); await p.key('ArrowDown'); await until('chosen', async () => (await a.text(n, 'b')) === 'only p:ab12'); }
  await a.press('Watched', 'input'); await p.type('Marta'); await a.press('Slide', 'input'); await p.key('ArrowRight'); await a.press('Tag', 'input'); await p.type('red'); await a.press('Memo', 'div'); await p.type('Kept already'); await a.press('Memo', 'p'); await until('both are saved', async () => (await a.list('memo')).length === 1 && (await a.list('tag')).length === 1);
  await until('the light is brighter', async () => Number((await a.get('light:a')).level) > 50); await a.set({ 'light:a': { level: '20' } }); // somebody else dims it
  await a.put({ Pick: PICK('one more'), Gone: '<p>two more</p>', Watched: WATCHED('three more'), Slide: SLIDE('four more'), Tag: TAG('five more'), Memo: '<p>six more</p>' }); await sleep(400);
  await check('what is chosen in a list is chosen still, and the tool goes by it', async () => { assert.equal(await a.value('Pick', 'select'), 'p:ab12'); assert.equal(await a.text('Pick', 'b'), 'only p:ab12'); });
  await check('words arrive in a field that watches what a script puts there, as those of React do', async () => { await sleep(250); assert.equal(await a.value('Watched', 'input'), 'Marta'); assert.equal(await a.text('Watched', 'b'), 'Hello Marta'); });
  await check('a slider that has been moved does not write over what somebody has put there since', async () => assert.equal((await a.get('light:a')).level, '20'));
  await check('what was added when somebody left the field is not added once more', async () => assert.deepEqual((await a.list('tag')).map((t) => t.name), ['red']));
  await check('nobody is told of a loss that is none: a choice is no words, and what is saved is not gone', async () => assert.deepEqual(await a.notes(), []));
  await a.end();
};

/** What a tool keeps for one person, as a high score, while a new version of it is on its way and they go on. */
sections.kept = async () => {
  const COUNT = (n) => `<p>${n}</p><button>Count</button><b></b><script>let n = Number(localStorage.getItem('n') ?? 0), k = piece.kept.k ?? 0; const show = () => { document.querySelector('b').textContent = n + ' and ' + k; }; show(); document.querySelector('button').onclick = () => { localStorage.setItem('n', ++n); piece.keep({ k: ++k }); show(); };</script>`;
  const model = await fakeModel([[/larger/i, html('Count', COUNT('three'))]], { slow: 30, bit: 60 }), a = await canvas('over-kept', { Count: COUNT('one') }, { model }), { p } = a, at = await p.find('Count', 'button'), kept = () => p.run((id) => app.canvas.keptFor(id), a.id('Count')); let n = 0; const count = async () => { await p.click(...at); n++; };
  await check('somebody else changes it: it goes on from the last count, and not from the one it began to load with', async () => {
    for (let i = 0; i < 2; i++) await count(); await a.set({ [a.id('Count')]: { code: COUNT('two') } }); for (let i = 0; i < 5; i++) { await count(); await sleep(200); } await a.has('Count', '<p>two'); assert.equal(await a.text('Count', 'b'), `${n} and ${n}`); await count(); await sleep(100); assert.deepEqual(await kept(), { $box: { n: String(n) }, k: n });
  }, 25_000);
  await check('a model changes it for them: likewise', async () => {
    let over = false; const did = a.build('larger', a.id('Count')).then((x) => { over = true; return x; }); for (let i = 0; i < 25 && !over; i++) { await count(); await sleep(200); } assert((await did).ok); await a.has('Count', '<p>three'); assert.equal(await a.text('Count', 'b'), `${n} and ${n}`); await count(); await sleep(100); assert.deepEqual(await kept(), { $box: { n: String(n) }, k: n });
  }, 40_000);
  await check('what one version keeps leaves alone what another has kept, and what is taken out is gone', async () => {
    assert.deepEqual(await p.run((id) => { const { canvas } = app; canvas.keepFor(id, { a: 1, $box: { x: '1', y: '2' } }); canvas.keepFor(id, { b: 2, $box: { x: null } }); const { a, b, $box } = canvas.keptFor(id); return [a, b, $box.x ?? null, $box.y]; }, a.id('Count')), [1, 2, null, '2']);
    assert.equal(await p.inside('Count', () => { try { piece.keep({ much: 'x'.repeat(600_000) }); return 'kept'; } catch (e) { return e.name; } }), 'QuotaExceededError', 'and too much is said, instead of being gone the next time');
  });
  await a.end(); model.close();
};

/** Where the keyboard goes, and the view. */
sections.hands = async () => {
  const SEND = (n, name) => `<p>${n}</p><input type="submit" value="${name}" onclick="this.after('pressed')">`, ROLE = (n, name) => `<p>${n}</p><div role="button" tabindex="0">${name}</div>`, TICK = (n, name) => `<p>${n}</p><label><input type="checkbox"> ${name}</label>`, BOARD = (n) => `<p>${n}</p><div tabindex="0" style="height:80px;border:1px solid">a field to play on, ${n}</div>`, on = (n) => a.p.inside(n, () => document.activeElement.tagName);
  const a = await canvas('over-hands', { Send: SEND('one', 'Save'), Role: ROLE('two', 'Save'), Tick: TICK('three', 'Loud'), Board: BOARD('four'), Word: '<p>five</p><input placeholder="Here">' }), { p } = a;
  for (const [n, what, code] of [['Send', 'input', SEND('one more', 'Delete all')], ['Role', 'div', ROLE('two more', 'Delete all')], ['Tick', 'input', TICK('three more', 'Share it with all')]]) await check(`the keyboard does not go from “${n}” to something of another name that a key would press`, async () => {
    await a.focus(n, what); assert.notEqual(await on(n), 'BODY'); await a.put({ [n]: code }); await sleep(300); assert.equal(await on(n), 'BODY'); await p.key('Enter'); assert(!(await a.text(n, 'body')).includes('pressed'));
  });
  await check('but it stays on a field to play on, whatever is written there', async () => { await a.focus('Board', 'div'); await a.put({ Board: BOARD('four more') }); await until('it is there', async () => (await on('Board')) === 'DIV'); });
  await check('the view stays where somebody has moved it, though their cursor is in the tool that changes', async () => {
    await a.press('Word', 'input'); await p.type('x'); await sleep(3700); /* so long that the new version need not wait for a pause */ await p.run(() => app.canvas.move({ ...app.canvas.cam, x: app.canvas.cam.x - 2600 })); await sleep(200); const was = await p.run(() => ({ ...app.canvas.cam })); await a.put({ Word: '<p>five more</p><input placeholder="Here">' }); await sleep(1200); assert.deepEqual(await p.run(() => ({ ...app.canvas.cam })), was); await until('the keyboard is in it', () => p.inside('Word', () => document.activeElement.tagName === 'INPUT'));
  });
  await a.end();
};

/** A tool draws itself anew. */
sections.inside = async () => {
  const ROWS = `<p>rows</p><div id="all"></div><b></b><script>space.watch('row', (rows) => { document.querySelector('#all').innerHTML = [...rows].sort((a, b) => a.t < b.t ? -1 : 1).map((r) => '<button value="' + r.id + '">' + r.t + '</button>').join(''); }); document.querySelector('#all').onclick = (e) => { document.querySelector('b').textContent = e.target.value; };</script>`;
  const FREE = `<p>free</p><div id="all"></div><script>let edits = 0; const draw = () => { document.querySelector('#all').innerHTML = '<div contenteditable data-record="memo:a" style="min-height:24px">one two</div>'; }; draw(); space.watch('row', draw);</script>`;
  const LINES = `<p>lines</p><button>Draw</button><b></b><script>const mine = []; space.watch('line', (l) => { document.querySelector('b').textContent = l.length; }); document.querySelector('button').onclick = () => mine.push(space.add('line', { a: 1 })); document.addEventListener('keydown', (e) => { if (e.ctrlKey && e.key === 'z') { e.preventDefault(); const id = mine.pop(); if (id) space.remove(id); } });</script>`;
  const LINK = `<p>link</p><b></b><script>space.watch('link', (all) => { for (const l of all) space.watch(l.to, (r) => { document.querySelector('b').textContent = r ? r.title : 'none'; }); });</script>`;
  const FORM = `<p>form</p><div id="all" style="overflow:auto;height:150px"></div><script>const draw = () => { document.querySelector('#all').innerHTML = Array.from({ length: 45 }, (_, i) => '<input placeholder="' + i + '">').join(''); }; draw(); space.watch('row', draw);</script>`;
  const model = await fakeModel([[/greet/i, html('Greets', `<p>greets</p><form><input placeholder="Name"><button>Greet</button></form><b></b><script>const f = document.querySelector('input'), is = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); let state = '', seen = ''; Object.defineProperty(f, 'value', { configurable: true, get() { return is.get.call(this); }, set(v) { seen = '' + v; is.set.call(this, v); } }); document.addEventListener('input', () => { const now = is.get.call(f); if (now !== seen) seen = state = now; }); document.querySelector('form').onsubmit = (e) => { e.preventDefault(); if (state) nobodyWroteThis(state); };</script>`)]]);
  const a = await canvas('over-inside', { Rows: ROWS, Free: FREE, Lines: LINES, Link: LINK, Form: FORM }, { model }), { p } = a; await a.set({ 'row:b': { t: 'B' }, 'row:c': { t: 'C' }, 'link:a': { to: 'gadget:one' }, 'gadget:one': { title: 'A thing' } });
  await check('a button in a list keeps its own value when something new stands above it', async () => { await a.press('Rows', 'button', 'B'); assert.equal(await a.text('Rows', 'b'), 'row:b'); await a.set({ 'row:a': { t: 'A' } }); await until('it is there', () => p.inside('Rows', () => document.querySelectorAll('button').length === 3)); assert.deepEqual(await p.inside('Rows', () => [...document.querySelectorAll('button')].map((b) => b.textContent + b.value)), ['Arow:a', 'Brow:b', 'Crow:c']); });
  await check('in free text what is typed stays, and the cursor where it was', async () => { await a.press('Free', '#all div'); await p.key('Home'); await p.type('zero '); await a.set({ 'row:d': { t: 'D' } }); await sleep(200); await p.type('and '); assert.equal(await a.text('Free', '#all'), 'zero and one two'); });
  await check('all that somebody has filled in stays, in a long form too', async () => { await a.press('Form', 'input'); for (let i = 0; i < 40; i++) { await p.type(String(i)); await p.key('Tab'); } await a.set({ 'row:e': { t: 'E' } }); await sleep(200); assert.deepEqual(await p.inside('Form', () => [...document.querySelectorAll('input')].slice(0, 40).map((i) => i.value)), Array.from({ length: 40 }, (_, i) => String(i))); });
  await check('a tool with an undo of its own takes back what it drew, and the canvas does not bring it back', async () => { for (let i = 0; i < 3; i++) { await a.press('Lines', 'button'); await sleep(350); } for (const left of ['2', '1']) { await p.key('z', 2); await sleep(350); assert.equal(await a.text('Lines', 'b'), left); } });
  await check('who watches one record of a kind that is not named in the code hears of it', async () => until('it is shown', async () => (await a.text('Link', 'b')) === 'A thing'));
  await check('a tool that is tried out gets what is filled in there, though it watches its fields', async () => { await a.build('greet us').catch(() => {}); await a.idle(); assert(model.asked.length > 1 && /nobodyWroteThis/.test(JSON.stringify(model.asked.at(-1))), 'the model hears of the mistake that only shows with a name'); }, 40_000);
  await check('a tool that waits for its turn is not taken for one that has just gone', async () => {
    const n = await p.run(async () => { const { canvas, space } = app; await space.set(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`_piece:w${i}`, { name: `W${i}`, code: `<p>w${i}</p>`, x: -900 - i * 300, y: 0, w: 260, h: 200 }]))); for (let i = 0; i < 100 && ![...canvas.coming.values()].some((f) => f.later); i++) await new Promise((r) => setTimeout(r)); const wait = [...canvas.coming.values()].filter((f) => f.later).length; dispatchEvent(new MessageEvent('message', { data: { sealed: true } })); return wait; }); // so says a frame that is closed the moment after it has loaded
    assert(n > 0, 'some wait'); await until('all of them run', () => p.run(() => Array.from({ length: 30 }, (_, i) => app.canvas.frames.get(`_piece:w${i}`)).every((f) => f?.seen)), 15_000);
  }, 30_000);
  await a.end(); model.close();
};

await Promise.all((only.length ? only : Object.keys(sections)).map((n) => sections[n]().catch((e) => check(`${n} runs to its end`, () => { throw e; })))); done();
