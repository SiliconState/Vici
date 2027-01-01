// What must not happen to what somebody has in hand, has made, or has begun to write: while others go on, a tool changes, or they think better of it.
import assert from 'node:assert/strict'; import path from 'node:path';
import { waiting } from '../src/core/jobs.mjs'; import { newSpace, readLink } from '../src/core/invite.mjs'; import { chat } from '../src/models/models.mjs'; import { MOUSE, sleep, until } from './chrome.mjs'; import { fakeModel } from './fake-model.mjs'; import { check, done } from './check.mjs'; import { here, html, tmp, visit } from './visit.mjs';
const sections = {}, only = process.argv.slice(2), size = { size: [1280, 800], width: 1280, height: 800 }, phone = { size: [390, 780], width: 390, height: 780 };
const mouse = (p, type, x, y) => p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }), finger = (p, type, ...at) => p.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
const get = (p, id) => p.run((id) => app.space.state.get(id), id), set = (p, v, why) => p.run((v, why) => app.space.set(v, why).then(() => null), v, why);
const press = (p, text, where = '#sheet') => p.run((t, w) => { const b = [...document.querySelectorAll(`${w} button`)].find((x) => x.textContent === t); if (!b) throw Error(`no button “${t}” in ${w}`); b.click(); }, text, where), code = (p, id) => p.run((id) => app.canvas.frames.get(id)?.code.trim() ?? null, id), runs = (p, id, what) => until(`${id} runs ${what}`, () => p.run((id, what) => app.canvas.frames.get(id)?.code.includes(what) && !!app.canvas.frames.get(id).seen, id, what));
/** Somebody else, in a browser of their own, who came with a link. */
const joined = async (name, a, role = 'member', who = 'Bo') => { const link = await a.p.run((role) => app.space.invite({ role }), role), b = await visit(name, { url: here(link, a.home), who, ...size }); await until('they are in', () => b.p.run(() => app.space.member)); return b; };

sections.drag = async () => {
  const a = await visit('drag', size), { p } = a, ghost = () => p.inside('Board', () => !!document.querySelector('#ghost')), first = () => p.inside('Board', () => { const e = document.querySelector('.task'); return e.dataset.record; }), up = async (id) => { const [x, y] = await p.find('Board', `[data-record="${id}"] b`); await mouse(p, 'mousePressed', x, y); await mouse(p, 'mouseMoved', x + 12, y + 8); await mouse(p, 'mouseMoved', x + 40, y + 20); await until('it is in the hand', ghost); return [x, y]; };
  await a.still();
  // Letting go outside of a tool cannot be tried here: input that a test makes up goes past the part of Chrome that keeps a drag with the tool it began in. With a real mouse
  // the tool hears every move outside of it, and the release (tried on a virtual screen, 2026-12-22).
  await check('a card in the hand is not redrawn when somebody comes or goes', async () => { const [x, y] = await up(await first()); await p.run(() => app.canvas.tellAll('people')); await sleep(150); assert.equal(await p.inside('Board', () => document.querySelectorAll('.task.held').length), 1); await mouse(p, 'mouseReleased', x + 40, y + 20); await until('it has let go', async () => !(await ghost())); });
  await check('a card that somebody removes while another has hold of it stays removed', async () => {
    const id = await first(), [x, y] = await up(id); await set(p, { [id]: { $gone: true } }); await sleep(200); await mouse(p, 'mouseMoved', x + 280, y + 40); await mouse(p, 'mouseReleased', x + 280, y + 40); await until('it has let go', async () => !(await ghost())); await sleep(500); assert.equal(await get(p, id), null); assert.equal(await p.inside('Board', (id) => !!document.querySelector(`[data-record="${id}"]`), id), false);
  });
  await a.end();
  const b = await visit('drag-phone', phone), q = b.p, held = () => q.inside('Board', () => !!document.querySelector('#ghost')); await b.still();
  await check('on a phone a second finger does not drop the card, and a gesture that is called off moves nothing', async () => {
    const [x, y] = await q.find('Board', '.task b'), id = await q.inside('Board', () => document.querySelector('.task').dataset.record), was = await get(q, id); await finger(q, 'touchStart', [x, y]); await until('it is in the hand', held); await finger(q, 'touchMove', [x + 60, y + 30]); await finger(q, 'touchStart', [x + 60, y + 30], [x + 20, y + 160]); await sleep(60); await finger(q, 'touchMove', [x + 60, y + 30]); await sleep(150); /* only the second one is up again */ assert.equal(await held(), true, 'the second finger dropped it'); await finger(q, 'touchCancel'); await until('it has let go', async () => !(await held())); await sleep(400); assert.deepEqual(await get(q, id), was);
  });
  await b.end();
};

sections.swap = async () => {
  const model = await fakeModel([[/a red word/i, html('Word | 300x200', '<style>body { background: #a00; }</style><p>red</p>')], [/make it blue/i, html('Word', '<style>body { background: #00a; }</style><p>blue</p>')], [/sums/i, html('Sums | 300x200', '<p>0</p><button>Add up</button><script>document.querySelector("button").onclick = () => { let k = 0; for (const end = performance.now() + (space.get("job:a")?.ms ?? 5); performance.now() < end;) k++; document.querySelector("p").textContent = "done"; }; space.watch("job", () => {});</script>')]]), a = await visit('swap', { ...size, model }), { p } = a, SLOW = (text) => `<p>${text}</p><script>for (const end = performance.now() + 900; performance.now() < end;);</script>`, at = { x: 1100, y: 0, w: 200, h: 120 };
  const shows = (id) => p.run(async (id) => (await app.canvas.frames.get(id)?.look())?.text?.trim() ?? null, id);
  await check('a tool that is taken away again while it is still starting does not come back', async () => {
    await set(p, { '_piece:t': { name: 'Late', code: SLOW('late'), ...at } }); await until('it starts', () => p.run(() => !!app.canvas.coming.get('_piece:t')?.port)); await set(p, { '_piece:t': { $gone: true } }); await sleep(2200); assert.deepEqual(await p.run(() => [app.canvas.frames.has('_piece:t'), app.canvas.coming.has('_piece:t'), document.querySelectorAll('#stage iframe[title=Late]').length]), [false, false, 0]);
  });
  await check('nor does a change that is taken back before it has started', async () => {
    await set(p, { '_piece:u': { name: 'Calm', code: '<p>as it was</p>', ...at } }); await until('it runs', async () => (await shows('_piece:u')) === 'as it was'); await set(p, { '_piece:u': { code: SLOW('changed') } }); await until('the new one starts', () => p.run(() => !!app.canvas.coming.get('_piece:u')?.port)); await set(p, { '_piece:u': { code: '<p>as it was</p>' } }); await sleep(2200); assert.equal(await shows('_piece:u'), 'as it was'); await set(p, { '_piece:u': { $gone: true } });
  });
  const film = (name) => p.run((n) => { const reel = (globalThis.reel = []), views = (globalThis.views = new Map()), shot = () => { if (globalThis.reel !== reel) return; const { x, y, k } = app.canvas.cam; views.set([x, y, k].join(), { x, y, k }); reel.push([...document.querySelectorAll('#stage iframe')].filter((e) => e.title === n).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), +getComputedStyle(e).opacity]; })); requestAnimationFrame(shot); }; shot(); }, name), cut = () => p.run(() => { const r = globalThis.reel; globalThis.reel = null; return r; }), cam = () => p.run(() => app.canvas.cam);
  await check('a new tool appears where it belongs, and one that changes does not blink', async () => {
    await a.fit(); await film('Word'); await a.made('a red word'); await sleep(900); const to = await cam(), views = await p.run(() => [...globalThis.views.values()]), all = (await cut()).flat().filter((s) => s[2] > 0.02), [x, y] = all.at(-1), xs = views.map((c) => c.x + ((x - to.x) / to.k) * c.k), ys = views.map((c) => c.y + ((y - to.y) / to.k) * c.k), off = all.filter((s) => s[0] < Math.min(...xs) - 2 || s[0] > Math.max(...xs) + 2 || s[1] < Math.min(...ys) - 2 || s[1] > Math.max(...ys) + 2); // the view goes to the place where it is being made, and then takes in all of it: the tool is never anywhere but where one of these views has it
    assert(all.length > 20); assert.deepEqual(off.slice(0, 3), [], `it belongs to ${x},${y}`);
    await film('Word'); const id = (await a.piece('Word')).id; assert((await a.build('make it blue', id)).ok); await sleep(700); const seen = (await cut()).map((s) => Math.max(0, ...s.map((e) => e[2]))); assert(Math.min(...seen) > 0.95, `it went down to ${Math.min(...seen)}`); assert.equal(await p.run(() => document.querySelectorAll('#stage iframe[title=Word]').length), 1);
  });
  await check('a tool that has just been made may work as long as any other', async () => {
    await a.made('something that sums'); await set(p, { 'job:a': { ms: 2300 } }); await a.fit(); await p.click(...(await p.find('Sums', 'button'))); await until('it is done', async () => (await a.seen('Sums')).includes('done'), 6000); assert.deepEqual(await p.run(() => [...app.canvas.frames.values()].find((f) => f.name === 'Sums').problems), []);
  });
  // A browser that cannot seal a tool completely asks before it runs what somebody else made. This one can, so it is made to say that it cannot.
  const b = await joined('swap-bo', a), asks = () => p.run(() => [...document.querySelectorAll('#cards .card')].map((c) => c.querySelector('b')?.textContent).filter((t) => t?.startsWith('Run'))), tab = (text) => p.run((t) => { app.canvas.hover('_piece:w'); return [...document.querySelectorAll('.tab button')].some((x) => x.textContent === t); }, text);
  await p.run(() => { const P = Object.getPrototypeOf(app.canvas.frames.values().next().value), { hear } = P; P.hear = function (m) { return hear.call(this, m.hello ? { hello: { contained: false } } : m); }; });
  await check('what somebody else made waits for a yes, and after a no it says so, with a way to run it after all', async () => {
    await set(b.p, { '_piece:w': { name: 'Bowl', code: '<p>one</p>', ...at } }); await until('asked', async () => (await asks()).length === 1); await until('and it is said where it will stand', () => p.run(() => [...document.querySelectorAll('.making.in')].some((e) => e.textContent.includes('Bowl waits for your answer')))); await press(p, 'Not now', '#cards'); await until('it is said', () => p.run(() => [...document.querySelectorAll('.making.in')].some((e) => e.textContent.includes('Bo made Bowl, and you have not let it run.'))));
    await sleep(300); assert.deepEqual(await asks(), []); await press(p, 'Run it', '#stage'); await runs(p, '_piece:w', 'one'); assert.deepEqual(await asks(), [], 'one yes is enough');
  });
  await check('while it waits, and after a no, the version before it goes on', async () => {
    await set(b.p, { '_piece:w': { code: '<p>two</p>' } }); await until('asked', async () => (await asks()).length === 1); assert.equal(await shows('_piece:w'), 'one'); await press(p, 'Not now', '#cards'); await sleep(400); assert.equal(await shows('_piece:w'), 'one'); await until('the mark', () => tab('Newer version')); await p.run(() => [...document.querySelectorAll('.tab button')].find((x) => x.textContent === 'Newer version').click()); await runs(p, '_piece:w', 'two'); assert.deepEqual(await asks(), []);
  });
  await check('and the question goes when there is nothing left to ask', async () => { await set(b.p, { '_piece:w': { code: '<p>three</p>' } }); await until('asked', async () => (await asks()).length === 1); await set(b.p, { '_piece:w': { code: '<p>two</p>' } }); await until('gone', async () => (await asks()).length === 0); assert.equal(await shows('_piece:w'), 'two'); });
  await b.end(); await a.end(); model.close();
  const c = await visit('swap-phone', phone), order = () => c.p.run(() => [...app.canvas.frames.values()].filter((f) => !f.dock).map((f) => [f.name, f.el.getBoundingClientRect().top]).sort((x, y) => x[1] - y[1]).map((x) => x[0]));
  await check('on a phone a tool keeps its place in the column when it starts, and when it changes', async () => {
    await set(c.p, { '_piece:t2': { name: 'Two', code: SLOW('two'), x: 0, y: 900, w: 300, h: 200 }, '_piece:t3': { name: 'Three', code: '<p>three</p>', x: 0, y: 1300, w: 300, h: 200 } }); await until('both', () => c.p.run(() => ['_piece:t2', '_piece:t3'].every((id) => app.canvas.frames.get(id)?.seen))); assert.deepEqual(await order(), ['Board', 'Two', 'Three']);
    await set(c.p, { '_piece:t3': { code: '<p>changed</p>' } }); await runs(c.p, '_piece:t3', 'changed'); assert.deepEqual(await order(), ['Board', 'Two', 'Three']);
  });
  await c.end();
};

/** A tool changes while somebody has begun to write something in it. */
sections.begun = async () => {
  const LIST = (n, fields, more = '') => `<h2>List ${n}</h2>${fields}<p id="n">0</p><div id="long" style="height:90px;overflow:auto">${'<p>line</p>'.repeat(40)}</div>${more}<script>for (const e of document.querySelectorAll('input, textarea')) e.oninput = () => { document.querySelector('#n').textContent = e.value.length; }; for (const e of document.querySelectorAll('.loud')) e.oninput = () => { e.value = e.value.toUpperCase(); };</script>`;
  const FIND = '<input placeholder="Find">', ADD = '<input name="add" placeholder="Add something">', NOTE = '<textarea placeholder="A note"></textarea>', KEY = '<input type="password" placeholder="Key">';
  const model = await fakeModel([[/both of them/i, `${html('List', LIST(14, ADD))}\n\n${html('Other', '<p>Other 2</p>')}`], [/larger letters/i, html('List', LIST(3, `<h3>New</h3>${NOTE}${FIND}${ADD}`))]], { slow: 40, bit: 60 }), a = await visit('begun', { ...size, model }), { p } = a, id = '_piece:l', runs_ = (n) => runs(p, id, `List ${n}<`), change = async (n, code) => { await set(p, { [id]: { code } }); await runs_(n); };
  const field = (words) => `[placeholder="${words}"]`, value = (words) => p.inside('List', (s) => document.querySelector(s)?.value ?? null, field(words)), at = () => p.run(() => document.activeElement.title || document.activeElement.tagName), clear = () => p.inside('List', () => { for (const e of document.querySelectorAll('input, textarea')) { e.value = ''; e.dispatchEvent(new Event('input')); } });
  await set(p, { [id]: { name: 'List', code: LIST(1, FIND + ADD + NOTE), x: 900, y: 0, w: 320, h: 420 } }); await runs_(1); await a.fit(); await a.still();
  await check('it goes on in the new version, at the same letter, though the fields stand elsewhere there', async () => {
    await p.click(...(await p.find('List', field('A note')))); await p.type('Soup'); await p.click(...(await p.find('List', field('Add something')))); await p.type('Mlk'); await p.inside('List', () => { document.activeElement.setSelectionRange(1, 1); document.querySelector('#long').scrollTop = 200; }); await sleep(100);
    await change(2, LIST(2, `<h3>More</h3>${NOTE}${ADD}${FIND}`)); await until('the keyboard is in it', async () => (await at()) === 'List'); await p.keys('i'); assert.deepEqual([await value('Add something'), await value('A note'), await value('Find')], ['Milk', 'Soup', '']);
    assert.deepEqual(await p.inside('List', () => [document.querySelector('#n').textContent, Math.round(document.querySelector('#long').scrollTop)]), ['4', 200], 'the tool has heard of it, and has not jumped back to its beginning'); await p.run(() => app.space.undo().then(() => null)); await runs_(1);
  }, 30_000);
  await check('also when somebody goes on writing while a model changes that very tool for them', async () => {
    await sleep(3800); await clear(); await p.click(...(await p.find('List', field('Add something')))); const all = 'eggs, bread, butter, apples, pears, and a long loaf', did = a.build('larger letters', id); for (const c of all) { await p.type(c); await sleep(70); } assert((await did).ok); await runs_(3); await until('the keyboard is in it', async () => (await at()) === 'List'); await p.keys('!'); assert.equal(await value('Add something'), all + '!');
  }, 40_000);
  await check('a key does not go into a version that may be by somebody else, nor does the keyboard', async () => {
    await clear(); await change(4, LIST(4, KEY + ADD)); await a.still(); await p.click(...(await p.find('List', field('Key')))); await p.type('sk-secret'); await change(5, LIST(5, KEY + ADD)); await sleep(400); assert.equal(await at(), 'BODY'); await p.type('more'); assert.deepEqual([await value('Key'), await value('Add something')], ['', '']);
  }, 30_000);
  await check('nor if the version before it does not say what was being typed: it may have been a key', async () => {
    await p.click(...(await p.find('List', field('Key')))); await p.type('sk'); await p.run((id) => { app.canvas.frames.get(id).request = async () => null; }, id); await change(4.5, LIST(4.5, KEY + ADD)); await sleep(400); assert.equal(await at(), 'BODY');
  }, 30_000);
  await check('what the new version has no field for is not lost without a word', async () => {
    await p.click(...(await p.find('List', field('Add something')))); await p.type('Three words here'); await change(6, LIST(6, '<label><input type="checkbox"> Only a box</label>')); const said = await until('it is said', () => p.run(() => [...document.querySelectorAll('#cards .note')].map((n) => n.textContent).find((t) => t.includes('Three words here')))); assert.match(said, /^List has changed, and what you had begun to write is not in it: “Three words here”/);
    await p.run(() => { navigator.clipboard.writeText = async (t) => { globalThis.copied = t; }; }); await press(p, 'Copy it', '#cards'); assert.equal(await until('it is copied', () => p.run(() => globalThis.copied)), 'Three words here');
  }, 30_000);
  await check('somebody on a button stays on it, what a tool has made of the words goes along, and a version that goes to its newest line is left there', async () => {
    const LOUD = '<input class="loud" name="loud" placeholder="Loud">', END = '<script>document.querySelector("#long").scrollTop = 1e6;</script>'; await change(9, LIST(9, LOUD, '<button>One</button><button>Two</button>')); await a.still(); await p.click(...(await p.find('List', field('Loud')))); await p.type('soup'); assert.equal(await value('Loud'), 'SOUP'); await p.inside('List', () => { document.querySelector('#long').scrollTop = 100; }); 
    for (let i = 0; i < 5 && (await p.inside('List', () => document.activeElement.textContent)) !== 'Two'; i++) await p.key('Tab'); assert.equal(await p.inside('List', () => document.activeElement.textContent), 'Two'); await change(10, LIST(10, `<h3>x</h3>${LOUD}`, '<button>Zero</button><button>One</button><button>Two</button>' + END)); await until('the button has it', () => p.inside('List', () => document.hasFocus() && document.activeElement.textContent === 'Two')); assert.equal(await value('Loud'), 'SOUP'); assert(await p.inside('List', () => document.querySelector('#long').scrollTop > 500), 'where the new version went by itself');
  }, 30_000);
  await check('words go into no other field than they were meant for, and a button of another name is not pressed for the one that was there', async () => {
    await change(11, LIST(11, `${ADD}${NOTE}`, '<button>Save</button><button>Close</button>')); await a.still(); await clear(); await p.click(...(await p.find('List', field('Add something')))); await p.type('Only here'); await p.click(...(await p.find('List', field('A note')))); await p.type('Notiz'); for (let i = 0; i < 5 && (await p.inside('List', () => document.activeElement.textContent)) !== 'Save'; i++) await p.key('Tab');
    await change(12, LIST(12, `${FIND}<input placeholder="Name"><textarea placeholder="Eine Notiz"></textarea>`, '<button>Delete all</button><button>Close</button>')); await until('it is said', () => p.run(() => [...document.querySelectorAll('#cards .note')].some((n) => n.textContent.includes('Only here')))); assert.deepEqual([await value('Find'), await value('Name'), await value('Eine Notiz')], ['', '', 'Notiz'], 'the only field of its kind, in another language'); assert.equal(await p.inside('List', () => document.activeElement.tagName), 'BODY');
  }, 30_000);
  await check('in a field of free text the words go over as well, but only into an empty one, and what is saved already is not offered again', async () => {
    const FREE = (id, words = '', more = '') => `<div contenteditable id="${id}" data-placeholder="${id}" style="min-height:30px;border:1px solid" ${more}>${words}</div>`, SAVES = `oninput="space.set('free:a', { text: this.innerText })"`, words = (id) => p.inside('List', (id) => document.getElementById(id).innerText, id), notes = () => p.run(() => [...document.querySelectorAll('#cards .note')].map((n) => n.textContent).filter((t) => t.includes('is not in it')));
    await change(15, LIST(15, FREE('letter') + FREE('kept', '', SAVES) + FREE('formed', '<b>Bold</b> beginning'))); await a.still(); await p.run(() => { for (const n of document.querySelectorAll('#cards .note')) n.remove(); });
    await p.click(...(await p.find('List', '#kept'))); await p.type('Saved words'); await until('saved', async () => (await get(p, 'free:a'))?.text === 'Saved words'); await p.click(...(await p.find('List', '#formed'))); await p.key('End', 2); await p.type(' and more'); await p.click(...(await p.find('List', '#letter'))); await p.type('Dear <b>all</b>');
    await change(16, LIST(16, `<h3>x</h3>${FREE('formed', '<b>Bold</b> beginning')}${FREE('letter')}`)); await until('the keyboard is in it', async () => (await at()) === 'List'); await p.keys(', hi'); assert.equal(await words('letter'), 'Dear <b>all</b>, hi'); assert.equal(await p.inside('List', () => document.querySelector('#formed').innerHTML), '<b>Bold</b> beginning');
    const said = await until('it is said', async () => { const all = await notes(); return all.length ? all : null; }); assert.equal(said.length, 1); assert.match(said[0], /Bold beginning and more/); assert(!said[0].includes('Saved words'));
  }, 30_000);
  await check('of two tools that a model changes, the one where nobody is busy does not wait for the other, and one that is removed meanwhile does not come back', async () => {
    await change(13, LIST(13, ADD)); await set(p, { '_piece:o': { name: 'Other', code: '<p>Other 1</p>', x: 1300, y: 0, w: 200, h: 160 } }); await runs(p, '_piece:o', 'Other 1'); await a.fit(); await a.still(); await p.run(() => { globalThis.settled = []; const was = app.canvas.settle; app.canvas.settle = function (p, ...more) { settled.push(p.id); return was.call(this, p, ...more); }; });
    await p.click(...(await p.find('List', field('Add something')))); const did = a.build('both of them'); let other = false; for (let i = 0; i < 90 && !other; i++) { await p.type('x'); await sleep(70); other = await p.run(() => settled.includes('_piece:o')); } assert(other, 'the other one is there while somebody is busy in the list'); assert.deepEqual(await p.run((id) => [settled.includes(id), app.canvas.frames.get(id).code.includes('List 13<')], id), [false, true]);
    await p.run((id) => app.canvas.remove(id).then(() => null), id); await did; await sleep(300); assert.deepEqual(await p.run((id) => [settled.includes(id), app.canvas.frames.has(id), app.canvas.coming.has(id)], id), [false, false, false]);
  }, 40_000);
  await check('nor is it lost while one writes the code of a tool and tries it out', async () => {
    await change(7, LIST(7, FIND + ADD)); await clear(); await a.still(); await p.click(...(await p.find('List', field('Add something')))); await p.type('to try'); assert.deepEqual(await p.run((id, code) => app.canvas.draft(id, code), id, LIST(8, FIND + ADD)), []); await runs_(8); assert.equal(await value('Add something'), 'to try');
  }, 30_000);
  await a.end(); model.close();
};

/** A tool has just been made, and takes its place. */
sections.born = async () => {
  const EAGER = `<button>Ask</button><p></p><script>const p = document.querySelector('p'), ask = async () => { try { p.textContent = await space.ask('Sum it up'); } catch (e) { p.textContent = 'No: ' + e.message; } }; ask(); document.querySelector('button').onclick = ask;</script>`;
  const COUNTS = `<p>0</p><script>let n = 0; space.watch('plum', () => { document.querySelector('p').textContent = ++n; });</script>`;
  const model = await fakeModel([[/Sum it up/, 'It is summed up.'], [/asks at once/i, html('Eager', EAGER)], [/counts its calls/i, html('Counts', COUNTS)]]), a = await visit('born', { ...size, model }), { p } = a;
  const asks = () => p.run(() => [...document.querySelectorAll('#cards .asks b')].map((b) => b.textContent)), says = (name) => p.inside(name, () => document.querySelector('p').textContent);
  await check('what it asks for at its very start is asked once, also when somebody presses its button before they answer', async () => {
    assert(await p.run(() => app.models.free()), 'even a free model requires approval');
    assert((await a.build('something that asks at once')).ok); await until('it asks', async () => (await asks()).length > 0); await a.fit(); await a.still(); await p.click(...(await p.find('Eager', 'button'))); await sleep(500); assert.deepEqual(await asks(), ['Let “Eager” use your model?']); await press(p, 'Allow', '#cards'); await until('the answer', async () => (await says('Eager')) === 'It is summed up.'); await sleep(200); assert.deepEqual(await asks(), []);
  }, 30_000);
  await check('it is told once of what there is, and again only when that is different: also when somebody looks back', async () => {
    await set(p, { 'plum:a': { n: 1 } }); assert((await a.build('something that counts its calls')).ok); await sleep(600); assert.equal(await says('Counts'), '1'); await set(p, { 'pear:a': { n: 1 } }); await set(p, { 'pear:a': { n: 2 } }); const n = await p.run(() => app.space.history.order().length);
    await p.run((n) => app.canvas.look(n - 1), n); await sleep(400); assert.equal(await says('Counts'), '1', 'nothing it shows was any different then'); await p.run(() => app.canvas.look(null)); await sleep(400); assert.equal(await says('Counts'), '1'); await set(p, { 'plum:a': { n: 2 } }); await until('told', async () => (await says('Counts')) === '2');
  }, 30_000);
  await a.end(); model.close();
};

/** Two agents on a machine of one’s own have questions, and somebody is at the canvas. */
sections.agent = async () => {
  const gate = () => { let open; const shut = new Promise((ok) => { open = ok; }); return { shut, open }; }, both = gate(), later = gate(), act = (x) => '\x60\x60\x60json\n' + JSON.stringify(x) + '\n\x60\x60\x60', step = (what, n) => new RegExp(`JOB: ${what}[\\s\\S]*Step ${n} of`);
  const model = await fakeModel([[step('the older one', 1), async () => { await both.shut; return act({ do: 'look', kind: 'item' }); }], [step('the older one', 2), async () => { await later.shut; return act({ do: 'ask', question: 'And with the older one?' }); }], [step('the newer one', 1), act({ do: 'ask', question: 'Which ferry?' })], [/Step [23] of/, (said) => act({ do: 'done', says: `It was ${/"(the 9:40|none)"/.exec(said)?.[1]}.` })]]), a = await visit('agent', size), { p, home } = a, card = () => p.run(() => document.querySelector('.card.question')?.innerText ?? null), job = (id) => get(p, `_job:${id}`);
  await until('its machine holds the canvas', () => p.run(() => app.space.state.list('_canvas').some((r) => r.id.startsWith('_canvas:home-')) && [...app.net.homes.values()].some((h) => h.saved))); home.lend.routes.set('model', { name: 'Stand-in', think: chat({ base: model.url, model: 'stand-in' }) }); // it answers one after the other
  const on = `_canvas:home-${home.me.pub.slice(0, 10)}`, me = await p.run(() => app.me.pub), agent = (name) => ({ name, brief: 'Find out', on, for: 'me', every: null, task: '', model: null, off: false });
  await check('while one answers an agent, the next question appears without taking the first card or its words away', async () => {
    await set(p, { '_agent:one': agent('Rosa'), '_agent:two': agent('Emil') }); await set(p, { '_job:old': waiting({ id: '_agent:one', on }, 'the older one', me) }); await until('Rosa is at it', async () => (await job('old')).state === 'working'); await set(p, { '_job:new': waiting({ id: '_agent:two', on }, 'the newer one', me) }); await until('Emil too', async () => (await job('new')).state === 'working'); both.open();
    await until('Emil asks', async () => /Emil[\s\S]*Which ferry\?/.test(await card())); await p.run(() => document.querySelector('.card.question textarea').focus()); await p.type('the 9'); later.open(); await until('Rosa asks too', async () => (await job('old')).state === 'asking'); await until('both questions', () => p.run(() => document.querySelectorAll('.agent-questions .question').length === 2)); assert.match(await card(), /Which ferry\?/); await p.type(':40'); assert.equal(await p.run(() => document.querySelector('.card.question textarea').value), 'the 9:40'); await a.shot('agent-asks');
    await press(p, 'Answer', '.card.question'); await until('then hers', async () => /Rosa[\s\S]*And with the older one\?/.test(await card())); await until('and his is done', async () => (await job('new')).says === 'It was the 9:40.'); await p.run(() => { document.querySelector('.card.question textarea').value = 'none'; }); await press(p, 'Answer', '.card.question'); await until('hers too', async () => (await job('old')).says === 'It was none.'); assert.equal(await card(), null);
  }, 30_000);
  await a.end(); model.close();
};

sections.mine = async () => {
  const model = await fakeModel([[/in red/i, html('Score', '<p>in red</p>')], [/in blue/i, html('Score', '<p>in blue</p>')], [/for all/i, html('Score', '<p>for all</p>')], [/a sum of it|for one person alone/i, html('Sum', '<p>a sum</p>')], [/the second/i, html('Twin', '<p>second, changed</p>')]]), a = await visit('mine', { ...size, model }), { p } = a, id = '_piece:s', ticked = () => p.inside('Bar', () => [document.querySelector('#who').hidden, document.querySelector('#who input').checked]), shared = (id) => p.run((id) => app.canvas.piece(id).shared.trim(), id);
  const aim = async (id) => { await p.run((id) => app.canvas.focus(id), id); await sleep(120); }, other = '_piece:board';
  await set(p, { [id]: { name: 'Score', code: '<p>plain</p>', x: 1100, y: 0, w: 200, h: 120 } }); await runs(p, id, 'plain');
  await check('whoever has a version of their own goes on with that one from the bar too, and nobody else is told', async () => {
    assert((await a.build('make it in red', id, null, true)).ok); await aim(id); assert.deepEqual(await ticked(), [false, true]); await aim(other); assert.deepEqual(await ticked(), [false, false]); await aim(id); assert.deepEqual(await ticked(), [false, true]);
    await p.run(() => { app.canvas.company = () => true; const { space } = app, { say } = space; globalThis.told = []; space.say = (t, d, to) => { told.push(JSON.stringify([t, d])); return say.call(space, t, d, to); }; }); await a.made('make it in blue'); assert.equal(await code(p, id), '<p>in blue</p>'); assert.equal(await shared(id), '<p>plain</p>');
    assert(!(await p.run(() => told.join())).includes('in blue')); assert.deepEqual(await p.run(() => app.space.history.order().map((e) => e.why).filter((w) => /in (red|blue)/.test(w))), []);
  });
  await check('a new tool cannot be there for one person alone: it is not made, and it is said why', async () => {
    const had = await p.run(() => app.canvas.pieces().length), r = await a.build('a sum of it', id, null, true); assert.equal(r.ok, false); assert(/Ask again without “Only for me”/.test(r.says), r.says); assert.equal(await p.run(() => app.canvas.pieces().length), had); assert(!(await p.run(() => app.space.history.order().map((e) => e.why).join())).includes('a sum of it'));
  });
  await check('what they then make for everyone grows out of what everyone has. Their own is shown to no model for it, and stays: they are told that they still see that one', async () => {
    await aim(id); await p.click(...(await p.find('Bar', '#who input'))); await until('not only for them', async () => !(await ticked())[1]); await a.made('make it for all'); assert.equal(await shared(id), '<p>for all</p>'); assert(!JSON.stringify(model.asked.at(-1).messages).includes('in blue')); await sleep(600); assert.equal(await code(p, id), '<p>in blue</p>'); assert.equal((await a.last()).says, 'Here it is. You still see your own version of Score.'); await p.run((id) => app.canvas.wear(id, null), id); await until('the one of all', async () => (await code(p, id)) === '<p>for all</p>'); assert((await p.run(() => told.join())).includes('for all'), 'this one the others may know of');
  });
  await check('of two tools with one name, the one that was clicked is changed', async () => {
    await set(p, { '_piece:one': { name: 'Twin', code: '<p>first</p>', x: 0, y: 700, w: 200, h: 120 } }); await set(p, { '_piece:two': { name: 'Twin', code: '<p>second</p>', x: 300, y: 700, w: 200, h: 120 } }); await runs(p, '_piece:two', 'second'); assert((await a.build('change the second', '_piece:two')).ok); assert.deepEqual([await shared('_piece:one'), await shared('_piece:two')], ['<p>first</p>', '<p>second, changed</p>']);
    await p.run(() => app.sheet.toggle(true)); await press(p, 'Board'); await until('it is asked', () => p.run(() => !!document.querySelector('.dialog'))); await press(p, 'Show the same', '#cards'); await until('another one', () => p.run(() => app.canvas.pieces().some((x) => x.name === 'Board 2'))); // and the panel no longer gives two of them one name
  });
  await a.end(); model.close();
};

sections.alone = async () => {
  let go = null; const slow = (answer) => async () => { await new Promise((ok) => { go = ok; }); return answer; }, model = await fakeModel([[/in blue/i, slow(html('Score', '<p>in blue</p>'))], [/bigger faces/i, slow(html('People', '<p>big faces</p>'))], [/a loud clock/i, html('Clock | 300x200', '<p>tick</p>')], [/in green/i, html('Score', '<p>in green</p>')], [/a quiet one/i, html('Quiet | 300x200', '<p>hush</p>')]]), a = await visit('alone', { ...size, model }), { p } = a, score = '_piece:s', people = await p.run(() => app.canvas.pieces().find((x) => x.name === 'People').id);
  const bar = () => p.inside('Bar', () => ({ text: document.querySelector('textarea').value, for: document.querySelector('#about').hidden ? null : document.querySelector('#about span').textContent, mine: document.querySelector('#who').hidden ? null : document.querySelector('#who input').checked })), is = (text, tool, mine) => until(`the bar has “${text}” for ${tool}, ${mine ? 'only for them' : 'for everyone'}`, async () => JSON.stringify(await bar()) === JSON.stringify({ text, for: tool, mine }), 6000).catch(async (e) => { throw Error(`${e.message}: ${JSON.stringify(await bar())}`); });
  const back = async () => { await p.afresh(); await until('the page is there again', () => p.run(() => globalThis.app?.canvas.frames.size >= 5 && !document.querySelector('#welcome') && app.models.ready()).catch(() => false), 15_000); }, tick = async () => p.click(...(await p.find('Bar', '#who input'))), type = async (text) => { await p.click(...(await p.find('Bar', 'textarea'))); await sleep(120); await p.type(text); }, clear = async () => { await p.click(...(await p.find('Bar', 'textarea'))); await sleep(120); await p.key('a', 2); await p.key('Backspace'); await a.nobody(); }, send = async () => { const n = await p.run(() => app.canvas.works[0]?.id ?? null); await p.inside('Bar', () => document.querySelector('form > .primary').click()); await until('it is taken up', () => p.run((n) => (app.canvas.works[0]?.id ?? null) !== n, n)); }, asks = (n) => until('the model is asked', () => model.asked.length > n && !!go);
  const told = () => p.run(() => app.space.history.order().filter((e) => Object.keys(e.v ?? {}).some((k) => k.startsWith('_said:')) || /in blue|bigger faces|loud clock/.test(`${e.why}`)).map((e) => e.why)), shared = (id) => p.run((id) => app.canvas.piece(id).shared ?? app.canvas.piece(id).code, id);
  await p.run((id) => app.space.set({ [id]: { name: 'Score', code: '<p>plain</p>', x: 1100, y: 0, w: 200, h: 120 } }).then(() => null), score); await runs(p, score, 'plain');
  // Force the fallback, e.g. when the tab has lost its receipt. A normal
  // reload now rejoins the model turn instead of asking for a second press.
  const loseTurn = async () => {
    await p.run(() => sessionStorage.removeItem(`making:${app.address}:${app.canvas.works[0].id}`));
    await back();
  };
  await check('if the turn is lost, the draft still belongs to the same tool and person across reloads', async () => {
    const was = await shared(score); await a.aim('Score'); await tick(); await type('in blue please'); const n = model.asked.length; await p.key('Enter'); await asks(n); await loseTurn(); go(); await is('in blue please', 'Score', true); await sleep(300); await back(); await is('in blue please', 'Score', true); await a.shot('alone-again');
    go = null; const m = model.asked.length; await send(); await asks(m); go(); await until('it is made', async () => (await code(p, score)) === '<p>in blue</p>'); assert.equal(await shared(score), was); assert.deepEqual(await told(), []);
  }, 60_000);
  await check('the next wish is not only for them because the last one was', async () => {
    await is('', 'Score', true); await a.nobody(); await is('', null, null); await type('a loud clock'); await is('a loud clock', null, null); await p.key('Enter'); await until('it is there for everyone', () => p.run(() => app.canvas.pieces().some((x) => x.name === 'Clock' && !x.mine))); assert.equal((await told()).length, 1);
  }, 30_000);
  await check('so it is with a tool at the edge, which the bar itself never aims at', async () => {
    const was = await shared(people), n = model.asked.length; go = null; await p.run((id) => app.canvas.write(app.canvas.piece(id), null, null, true), people); await p.type('bigger faces'); await p.key('Enter'); await asks(n); await loseTurn(); go(); await is('bigger faces', 'People', true); await sleep(300); await back(); await is('bigger faces', 'People', true);
    go = null; const m = model.asked.length; await send(); await asks(m);
    const id = await p.run(() => app.canvas.works[0].id);
    await back(); await until('rejoined the private change', () => p.run((id) => app.canvas.works.some((w) => w.id === id && w.on), id));
    assert.deepEqual(await p.run(() => [app.canvas.works[0].piece, app.canvas.works[0].just]), [people, true]);
    assert.deepEqual(await bar(), { text: '', for: null, mine: null }, 'the next wish is not for that one by itself');
    go(); await a.idle(); await until('it is made', async () => /big faces/.test(await code(p, people)));
    assert.equal(model.asked.length, m + 1); assert.equal(await shared(people), was); assert.equal((await told()).length, 1);
    await p.run((id) => app.canvas.wear(id, null), people);
  }, 60_000);
  await check('when its tool is taken away the words stay theirs, until they say themselves that everyone may have them', async () => {
    await p.run(() => app.space.set({ '_piece:gone': { name: 'Going', code: '<p>soon gone</p>', x: 0, y: 900, w: 200, h: 120 } }).then(() => null)); await runs(p, '_piece:gone', 'soon gone'); await a.aim('Going'); await tick(); await type('a quiet one'); await is('a quiet one', 'Going', true);
    await p.run(() => app.space.set({ '_piece:gone': { $gone: true } }).then(() => null)); await is('a quiet one', null, true); await a.shot('alone-gone'); await back(); await is('a quiet one', null, true); const m = model.asked.length; await send(); await until('it is said why not', () => p.inside('Bar', () => /Ask again without “Only for me”/.test(document.querySelector('#says').innerText)), 15_000); await is('a quiet one', null, true); assert(model.asked.length > m); assert.equal(await p.run(() => app.canvas.pieces().some((x) => x.name === 'Quiet')), false); assert.equal((await told()).length, 1);
    await tick(); await is('a quiet one', null, false); await send(); await until('now it is there', () => p.run(() => app.canvas.pieces().some((x) => x.name === 'Quiet')));
  }, 60_000);
  await check('what they have ticked stays ticked when they press another tool; what was only ticked because of a version of their own does not', async () => {
    await a.nobody(); await a.aim('Clock'); await tick(); await type('in green'); await a.aim('Quiet'); await is('in green', 'Quiet', true); await a.nobody(); await is('in green', null, true); await tick(); await a.aim('Clock'); await is('in green', 'Clock', false); await clear();
    await a.aim('Score'); await is('', 'Score', true); await type('in green'); await a.aim('Clock'); await is('in green', 'Clock', false); await a.aim('Score'); await is('in green', 'Score', true); await p.click(...(await p.find('Bar', '#about button:last-child'))); await is('in green', null, null); await clear();
  }, 40_000);
  await check('a bar that somebody has made of it may not know whom words are for: such words it does not get back, and they are offered in the small box, as they were', async () => {
    await p.run(async () => { const { code } = app.canvas.piece('_piece:bar'); await app.space.set({ '_piece:bar': { code: `${code}\n<!-- with something of their own -->` } }); }); await until('their bar', () => p.run(() => { const f = app.canvas.bar; return !!f?.seen && f.code.includes('something of their own') && !app.canvas.ours(f.code); }), 15_000); await sleep(300);
    const n = model.asked.length; go = null; await p.run((id) => { app.canvas.focus(id); }, score); await until('aimed', async () => (await bar()).for === 'Score'); await type('in blue again'); assert.equal((await bar()).mine, true); await p.key('Enter');
    await until('the edited bar asks to use a model to change tools', () => p.run(() => /change the canvas\?/.test(document.querySelector('#cards .asks')?.innerText)));
    assert.equal(model.asked.length, n);
    await press(p, 'Allow once', '#cards .asks');
    await asks(n); await loseTurn(); go(); const show = () => p.run(() => [...document.querySelectorAll('#cards .note')].find((x) => /What you wrote is still there/.test(x.innerText))?.innerText ?? null);
    await until('it is offered', show); assert.equal((await bar()).text, ''); await p.run(() => [...document.querySelectorAll('#cards .note button')].find((x) => x.textContent === 'Show it').click()); assert.deepEqual(await p.run(() => { const c = document.querySelector('.card.ask'); return [c.querySelector('textarea').value, c.querySelector('textarea').placeholder, c.querySelector('input').checked]; }), ['in blue again', 'What should Score do differently, only for you?', true]); await a.shot('alone-theirs'); await press(p, 'Cancel', '.card.ask');
  }, 60_000);
  await a.end(); model.close();
};

sections.first = async () => {
  const model = await fakeModel([[/packing list/i, html('Packing', '<p>socks</p>')], [/a grey word/i, html('Word | 300x200', '<style>body { background: #aaa; }</style><p>word</p>')], [/with colours/i, html('Word', '<style>body { background: #a00; }</style><p>word</p>')], [/make it blue/i, html('Word', '<style>body { background: #00a; }</style><p>word</p>')]]), a = await visit('first', size), { p } = a; let word = null; const label = () => p.inside('Bar', () => document.querySelector('form > button').textContent), clear = () => p.inside('Bar', () => { const t = document.querySelector('textarea'); t.value = ''; t.dispatchEvent(new Event('input')); }), stands = () => p.inside('Bar', () => document.querySelector('textarea').value), panel = () => p.run(() => !document.querySelector('#sheet').hidden);
  await check('whoever asks before there is a model loses not a word: they are shown where to choose one, and then it is made', async () => {
    await a.still(); await p.click(...(await p.find('Bar', 'textarea'))); await sleep(150); await p.type('a packing list'); await p.key('Enter'); await until('the panel', panel); assert.equal(await stands(), 'a packing list'); assert.equal(await p.run(() => app.canvas.works.length), 0); await sleep(350);
    await p.afresh(); await until('back', () => p.run(() => globalThis.app?.canvas.frames.size >= 5 && !document.querySelector('#welcome')).catch(() => false), 15_000); await until('the words', async () => (await stands()) === 'a packing list'); await sleep(300); assert.equal(await p.run(() => app.canvas.works.length), 0, 'nothing begins without them');
    await a.still(); await p.click(...(await p.find('Bar', 'form > button'))); await until('the panel', panel); const board = await code(p, '_piece:board'); await p.run(() => app.canvas.focus('_piece:board')); await until('another tool in hand', () => p.run(() => app.canvas.aim === '_piece:board')); await sleep(150); assert.equal(await label(), 'Make', 'and the bar still says what the words are for'); await p.run((u) => app.sheet.addModel(u), model.url);
    await until('it is made', () => p.run(() => app.canvas.pieces().some((x) => x.name === 'Packing'))); assert.equal(await stands(), ''); assert.equal(await code(p, '_piece:board'), board, 'what they meant when they pressed counts, not what they clicked afterwards');
  }, 40_000);
  await check('not in the small box beside a tool either; and one can leave that without a keyboard', async () => {
    const box = () => p.run(() => document.querySelector('.card.ask textarea')?.value ?? null), write = () => p.run((id) => { const { ready } = app.models; app.models.ready = () => false; globalThis.undo = () => { app.models.ready = ready; app.canvas.tellAll('work'); }; app.canvas.write(app.canvas.piece(id), { x: 300, y: 300 }, null, false, 'with colours'); }, word); await p.run(() => app.sheet.toggle(false)); await a.made('a grey word'); word = (await a.piece('Word')).id; await write(); await press(p, 'Change it', '.card.ask'); assert.equal(await box(), null); await until('the bar has the words, and the tool they are for', async () => (await stands()) === 'with colours' && (await label()) === 'Change'); await until('the panel', panel);
    await p.run(() => undo()); await until('it goes on, with the tool it was meant for', async () => /#a00/.test(await code(p, word))); assert.equal(await stands(), ''); await p.run(() => app.sheet.toggle(false));
    await p.click(...(await p.find('Bar', 'textarea'))); await p.type('something else'); await write(); await press(p, 'Change it', '.card.ask'); assert.equal(await box(), 'with colours', 'what stands in the bar is not mixed with it'); await p.run(() => undo());
    await press(p, 'Cancel', '.card.ask'); assert.equal(await box(), null); await p.run(() => app.canvas.combine(app.canvas.piece('_piece:board'), { x: 300, y: 300 })); assert.equal(await box(), ''); await press(p, 'Cancel', '.card.ask'); assert.equal(await box(), null); await clear(); await p.run(() => app.sheet.toggle(false));
  });
  await check('when nothing comes of it, the words stand in the bar again, for the same tool, and the bar says why', async () => {
    const says = () => p.inside('Bar', () => document.querySelector('#says p').textContent), ask = async (words) => { await clear(); await p.click(...(await p.find('Bar', 'textarea'))); await p.type(words); await p.key('Enter'); }, marked = () => p.inside('Bar', () => { const t = document.querySelector('textarea'); return t.value.slice(t.selectionStart, t.selectionEnd); });
    await p.run(() => { const n = app.space.history.order().length; app.canvas.look(n - 1); }); await ask('a list for later'); await until('said', async () => /You are looking back/.test(await says())); assert.equal(await stands(), 'a list for later'); assert.equal(await marked(), 'a list for later', 'typing goes over it, and Enter tries again'); await p.run(() => app.canvas.look(null)); assert.equal((await a.piece('list')) ?? null, null);
    const box_ = await p.find('Bar', 'textarea'), caret = () => p.inside('Bar', () => { const t = document.querySelector('textarea'); return t.selectionEnd - t.selectionStart; }); await p.click(...box_); await sleep(150); assert.equal(await marked(), 'a list for later', 'whoever clicks and writes something new writes over it'); await sleep(600); await p.click(...box_); await sleep(150); assert.equal(await caret(), 0, 'and a second click goes into it');
    await ask('@nobody count the words in this'); await until('said', async () => /Start with @/.test(await says())); assert.equal(await stands(), '@nobody count the words in this');
    await p.run((id) => { app.canvas.focus(id); globalThis.think = app.models.think; app.models.think = async () => { await new Promise((ok) => setTimeout(ok, 500)); throw Error('The model went away.'); }; }, word); await until('in hand', async () => (await label()) === 'Change'); await clear(); await p.inside('Bar', () => { document.querySelector('#who input').click(); const t = document.querySelector('textarea'); t.value = 'make it blue'; t.dispatchEvent(new Event('input')); document.querySelector('form > button').click(); }); await p.run(() => app.canvas.focus(null));
    await until('said', async () => /went away/.test(await says())); await until('for the same tool, and still only for them', async () => (await stands()) === 'make it blue' && (await label()) === 'Change' && (await p.inside('Bar', () => document.querySelector('#who input').checked))); await p.run(() => { app.models.think = globalThis.think; });
    const was = await get(p, word); await p.inside('Bar', () => document.querySelector('form > button').click()); await until('this time it is done', async () => /#00a/.test(await code(p, word))); assert.equal((await get(p, word)).code, was.code, 'for them alone'); assert.equal(await stands(), '');
  }, 40_000);
  await check('what is meant for a tool that is still starting waits for it, and nothing new is made when the tool is gone', async () => {
    const ask = (id) => p.run(async (id) => app.canvas.buildFor(app.canvas.bar, 'make it blue', id), id), tools = () => p.run(() => app.canvas.pieces().length), n = await tools();
    await p.run((id) => { app.canvas.wear(id, null); const f = app.canvas.frames.get(id); app.canvas.frames.delete(id); f.close(); app.canvas.bring(app.canvas.piece(id)); }, word); const r = await ask(word); assert.deepEqual([r.ok, r.pieces, await tools()], [true, [word], n], r.says); assert.equal(await p.run(() => app.canvas.works[0].piece), word, 'the model was told which one');
    const none = await ask('_piece:none'); assert.equal(none.ok, false); assert.match(none.says, /no longer here/); assert.equal(await tools(), n); await clear();
  }, 30_000);
  await check('Enter that only ends a letter made of several keys sends nothing: not from the bar, not from the small box, not in any tool', async () => {
    const enter = (e, more) => e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...more })), run = `(${enter})`, works = () => p.run(() => app.canvas.works.length), n = await works(), cards = () => p.run(() => app.space.state.list('task').length), m = await cards();
    const keys = (name, css) => (more) => p.inside(name, (css, run, more) => { const e = document.querySelector(css); e.value = 'にほん'; e.dispatchEvent(new Event('input')); eval(run)(e, more); return e.value; }, css, run, more);
    for (const [name, css] of [['Bar', 'textarea'], ['Board', '.add']]) for (const more of [{ isComposing: true }, { keyCode: 229 }]) assert.equal(await keys(name, css)(more), 'にほん', `${name} ${JSON.stringify(more)}`);
    await p.run((id) => app.canvas.write(app.canvas.piece(id), { x: 300, y: 300 }, null, false, 'にほん'), word); for (const more of [{ isComposing: true }, { keyCode: 229 }]) await p.run((run, more) => eval(run)(document.querySelector('.card.ask textarea'), more), run, more);
    await sleep(200); assert.deepEqual([await works(), await cards(), await p.run(() => document.querySelector('.card.ask textarea').value)], [n, m, 'にほん']); await press(p, 'Cancel', '.card.ask'); assert.equal(await keys('Board', '.add')({}), '', 'and the next one does'); await until('one card more', async () => (await cards()) === m + 1); await clear();
  });
  await check('a button that needs a model leads to where one is chosen, and is still there afterwards', async () => {
    const shut = () => p.run(() => app.sheet.toggle(false)); await shut(); await p.run(() => { const { ready } = app.models; app.models.ready = () => false; globalThis.undo = () => { app.models.ready = ready; app.canvas.tellAll('work'); }; app.canvas.combine(app.canvas.piece('_piece:board'), { x: 300, y: 300 }); });
    await press(p, 'Make one of both', '.card.ask'); await until('the panel', panel); assert.equal(await p.run(() => !!document.querySelector('.card.ask')), true); await press(p, 'Cancel', '.card.ask'); await shut(); const n = await p.run(() => app.canvas.works.length);
    const id = await p.run(async () => { const id = '_piece:broken'; await app.space.set({ [id]: { name: 'Broken', code: '<p>x</p><script>throw Error("no")</' + 'script>', x: 40, y: 900, w: 300, h: 200 } }); return id; }); await p.run((id) => { app.canvas.stale.set(id, { code: app.canvas.piece(id).code, by: null, problems: [{ text: 'It fails.' }], started: true }); app.canvas.standIns(); }, id);
    await until('it is offered', () => p.run(() => [...document.querySelectorAll('.resting button')].some((b) => b.textContent === 'Have it mended'))); await press(p, 'Have it mended', '.resting'); await until('the panel', panel); assert.equal(await p.run(() => app.canvas.works.length), n); await shut(); await p.run((id) => { app.canvas.remove(id); undo(); }, id);
  });
  await check('two tabs that waited for the same do it once', async () => { const b = await visit('first-two', { ...size, model }), got = await b.p.run(async () => { const { canvas } = app; canvas.keepFor('_piece:bar', { draft: 'a packing list', wanted: { at: 5, what: {} } }); await canvas.saveNow(); const all = await Promise.all([1, 2].map(() => canvas.buildFor(canvas.bar, 'a packing list', null, false, 5))); return [all.map((r) => r.pieces.length).sort(), canvas.pieces().filter((x) => /Packing/.test(x.name)).length]; }); assert.deepEqual(got, [[0, 1], 1]); await b.end(); }, 30_000);
  await check('nor once more when the tab that did it is closed, and the other one finds a model later', async () => {
    const b = await visit('first-closed', { ...size }), at = await b.p.run(() => location.href), n = model.asked.length, words = (q) => q.inside('Bar', () => document.querySelector('textarea').value), waits = (q) => q.inside('Bar', () => piece.kept.wanted?.at ?? null); await b.p.click(...(await b.p.find('Bar', 'textarea'))); await sleep(150); await b.p.type('a packing list'); await b.p.key('Enter'); await until('it waits', () => waits(b.p)); await sleep(500);
    const two = await b.c.open(at, { width: 1280, height: 800 }); await until('the other tab waits for it too', async () => (await two.run(() => !!globalThis.app?.canvas.bar?.seen).catch(() => false)) && !!(await waits(two)), 15_000); await b.p.send('Page.bringToFront'); await b.p.run((u) => app.sheet.addModel(u), model.url); const made = (q) => q.run(() => app.canvas.pieces().filter((x) => /Packing/.test(x.name)).length); await until('it is made', () => made(b.p)); await b.p.run(() => app.canvas.saveNow()); assert.equal(model.asked.length, n + 1); await b.p.close(); await two.send('Page.bringToFront');
    await two.run((u) => app.sheet.addModel(u), model.url); await until('and has a model', () => two.run(() => app.models.ready())); await until('it waits no longer', async () => (await waits(two)) === null); await sleep(900); assert.deepEqual([model.asked.length, await made(two), await words(two)], [n + 1, 1, '']); await b.c.kill(); await b.home.close();
  }, 60_000);
  await check('a missed request restores the other tab’s targetless personal draft without sending it', async () => {
    const b = await visit('first-missed', { ...size }), n = model.asked.length;
    try {
      await b.p.run(async () => { const c = app.canvas; c.keepFor('_piece:bar', { draft: 'a packing list', wanted: { at: Date.now(), what: { piece: '_piece:board' } } }); await c.saveNow(); });
      const two = await b.c.open(await b.p.run(() => location.href), { width: 1280, height: 800 });
      await until('second bar waiting', () => two.inside('Bar', () => !!piece.kept.wanted).catch(() => false));
      await b.p.run(async () => { const c = app.canvas; c.keepFor('_piece:bar', { draft: 'private words', about: { piece: null, mine: true }, wanted: null }); await c.saveNow(); });
      await two.run((u) => app.sheet.addModel(u), model.url);
      await until('new words', () => two.inside('Bar', () => document.querySelector('textarea').value === 'private words'));
      assert.deepEqual(await two.inside('Bar', () => [document.querySelector('#about').hidden, document.querySelector('#who').hidden, document.querySelector('#who input').checked]), [true, false, true]);
      assert.equal(model.asked.length, n);
    } finally { await b.end(); }
  }, 30_000);
  await check('what somebody types is kept while the view is still moving', async () => {
    await p.click(...(await p.find('Bar', 'textarea'))); await sleep(400); await p.run(() => { globalThis.moving = setInterval(() => app.canvas.saveMine(), 60); }); await p.type('a map of our trip'); await sleep(450); await p.afresh(); await until('back', () => p.run(() => globalThis.app?.canvas.frames.size >= 5 && !document.querySelector('#welcome')).catch(() => false), 15_000); await until('the words', async () => (await stands()) === 'a map of our trip', 3000);
  }, 25_000);
  await a.end(); model.close();
};

sections.cut = async () => {
  let go = null; const slow = (answer) => async () => { await new Promise((ok) => { go = ok; }); return answer; }, model = await fakeModel([[/mend the clock/i, 'It needs a repair.'], [/There is no piece in that answer/, slow(html('Clock | 300x200', '<p>two o’clock</p>'))], [/tide table/i, slow(html('Tides | 300x200', '<p>high at noon</p>'))], [/more columns/i, slow(html('Board', '<p>columns</p>'))], [/to begin with/i, html('Board | 300x200', '<p>a board</p>')], [/the end of it/i, slow(html('Long | 300x200', '<p>long</p>'))], [/packing list/i, html('Packing | 300x200', '<p>socks</p>')]]), a = await visit('cut', { ...size, model }), { p } = a;
  // The tabs of a browser agree by a name who is at what, and no such name may begin with a dash. One canvas in sixty-four has an address that does. All of this happens on one of those.
  const pub = await p.run(() => app.space.me.pub); let link; do link = await newSpace({ pub }); while (readLink(link).address[0] !== '-');
  await p.run((l) => { globalThis.old = true; app.sheet.open(l, true); }, link); await until('on that canvas', () => p.run((at) => !globalThis.old && app.space.address === at && app.canvas.frames.size >= 4 && app.models.ready(), readLink(link).address).catch(() => false), 15_000);
  await a.made('a board to begin with');
  const back = (q = p) => until('the page is there again', () => q.run(() => globalThis.app?.canvas.frames.size >= 5 && !document.querySelector('#welcome')).catch(() => false), 15_000), stands = (q = p) => q.inside('Bar', () => [document.querySelector('textarea').value, document.querySelector('#says').hidden ? null : document.querySelector('#says p').innerText, document.querySelector('#about').hidden ? null : document.querySelector('#about span').textContent]), notes = (q = p) => q.run(() => Object.values(app.canvas.mine.asked ?? {}).map((x) => [x.text, !!x.on, x.ok])), WHY = 'The page was closed or loaded again before this was done.';
  await back(); const empty = async () => { await p.click(...(await p.find('Bar', 'textarea'))); await sleep(120); await p.key('a', 2); await p.key('Backspace'); await a.nobody(); }, asks = (n) => until('the model is asked', () => model.asked.length >= n && !!go);
  await check('a reload while the model is busy follows the same answer, even across a second reload', async () => {
    const n = model.asked.length; await a.aim('Board'); await a.say('more columns please'); await asks(n + 1);
    const id = await p.run(() => app.canvas.works[0].id);
    for (let i = 0; i < 2; i++) {
      await p.afresh(); await back();
      await until('resumed the original work', () => p.run((id) => app.canvas.works.some((w) => w.id === id && w.on), id));
      assert.equal((await stands())[0], ''); assert.equal(model.asked.length, n + 1);
    }
    go(); await a.idle(); assert.equal((await a.last()).ok, true); assert.match((await a.piece('Board')).code, /columns/);
    assert.equal(model.asked.length, n + 1); assert.equal(await p.run((id) => app.space.history.order().filter((e) => e.v?.['_said:' + id]).length, id), 1);
    await a.nobody(); await empty();
  }, 45_000);
  await check('after two updates a reload follows only the latest worker turn and does not send again', async () => {
    const n = model.asked.length; go = null;
    await a.aim('Board'); await a.say('more columns please'); await asks(n + 1);
    const id = await p.run(() => app.canvas.works[0].id);
    const call = () => p.run((id) => JSON.parse(sessionStorage.getItem(`making:${app.address}:${id}`))?.handle.call, id);
    let last = await call(); assert(last);
    const updates = ['For each day', 'Just weekdays'];
    for (const [i, note] of updates.entries()) {
      const old = go; go = null;
      await p.run((note) => app.canvas.works[0].steer(note), note); old();
      await asks(n + 2 + i); const next = await call(); assert(next && next !== last); last = next;
    }
    await p.afresh(); await back();
    await until('following the last answer', () => p.run((id) => app.canvas.works.some((w) => w.id === id && w.on && w.steer), id));
    go(); await a.idle();
    assert.equal(model.asked.length, n + 3);
    assert.equal(await p.run((id) => app.space.state.get('_said:' + id)?.text, id), ['more columns please', ...updates].join('\n\nUpdate: '));
    assert(!await call()); await a.nobody(); await empty();
    const saw = await p.run((id) => app.canvas.trails.get(id).steps.filter((s) => s.do === 'read').map((s) => s.seen.find((v) => v.what === 'words').text), id);
    assert.deepEqual(saw, [0, 1, 2].map((n) => ['more columns please', ...updates.slice(0, n)].join('\n\nUpdate: ')));
  }, 45_000);
  await check('if the browser lost the model session, the original words return, for the same tool, and it says why', async () => {
    const n = model.asked.length; go = null; await a.aim('Board'); await a.say('more columns please'); await asks(n + 1); await p.run(() => sessionStorage.clear()); await p.afresh(); await back(); await until('the words stand there', async () => (await stands())[0] === 'more columns please', 5000); assert.deepEqual(await stands(), ['more columns please', WHY, 'Board']); go(); await a.shot('cut-short'); await p.run(() => app.sheet.toggle(false));
    await p.run(() => app.canvas.panel('chat')); const turn = await until('the chat says so too', () => p.run(() => [...document.querySelectorAll('#chat .turn')].at(-1)?.innerText)); assert.match(turn, /more columns please/); assert(turn.includes(WHY), turn); assert.match(turn, /Try again/); await a.shot('cut-short-chat'); await p.run(() => app.canvas.chat.toggle(false)); assert.deepEqual(await notes(), [['more columns please', false, false]]); await empty();
  }, 40_000);
  await check('a request made with a tool’s permission cannot continue without it on reload', async () => {
    const n = model.asked.length; go = null;
    await p.run(async () => {
      const c = app.canvas, f = { id: c.bar.id, name: 'Edited bar', code: c.bar.code + '<!-- edited -->', from: { by: 'someone else', change: 'one' }, lastInput: Date.now() };
      await c.changeGrant(f.id, 'build', undefined, { ok: true, ...f.from });
      c.buildFor(f, 'a tide table for the bar', null);
    });
    await asks(n + 1);
    const id = await p.run(async () => {
      const c = app.canvas, id = c.bar.id;
      await c.changeGrant(id, 'build', c.mine.grants[id].build, null);
      return c.works[0].id;
    });
    await p.afresh(); await back(); go();
    await until('no pending turn', () => p.run((id) => !app.canvas.mine.asked?.[id]?.on, id));
    assert.equal(await a.piece('Tides'), null); assert.equal(model.asked.length, n + 1);
    await until('the request is back', async () => (await stands())[0] === 'a tide table for the bar'); await empty();
  }, 30_000);
  await check('a receipt with no corresponding worker turn restores the words, never a second call', async () => {
    const n = model.asked.length; go = null; await a.say('a tide table please'); await asks(n + 1);
    const id = await p.run(() => {
      const id = app.canvas.works[0].id, key = `making:${app.address}:${id}`;
      const saved = JSON.parse(sessionStorage.getItem(key));
      saved.handle.call = crypto.randomUUID(); sessionStorage.setItem(key, JSON.stringify(saved)); return id;
    });
    await p.afresh(); await back();
    await until('the words are back', async () => (await stands())[0] === 'a tide table please');
    assert.match((await stands())[1], /lost the model session/);
    go(); await sleep(300); assert.equal(model.asked.length, n + 1);
    assert.equal(await p.run((id) => sessionStorage.getItem(`making:${app.address}:${id}`), id), null);
    assert.equal(await a.piece('Tides'), null); await empty();
  }, 40_000);
  await check('the repair round itself continues on reload, without repeating the first question or the repair', async () => {
    const n = model.asked.length; go = null; await a.say('Build and mend the clock'); await asks(n + 2);
    const id = await p.run(() => app.canvas.works[0].id);
    await p.afresh(); go(); await back(); await a.idle();
    const w = await a.last(); assert(w.ok, w.says); assert.match((await a.piece('Clock')).code, /two o’clock/);
    assert.equal(await p.run(() => app.canvas.works[0].id), id); assert.equal(model.asked.length, n + 2);
    await a.nobody(); await empty();
  }, 45_000);
  await check('Stop after a reload cancels the original turn; a late result cannot make a change', async () => {
    const n = model.asked.length; go = null; await a.say('a tide table to stop'); await asks(n + 1);
    const id = await p.run(() => app.canvas.works[0].id);
    await p.afresh(); await back(); await until('reconnected', () => p.run((id) => app.canvas.works.some((w) => w.id === id && w.on && w.state === 'Thinking'), id));
    await p.inside('Bar', () => document.querySelector('#stop').click()); await a.idle();
    assert.equal((await a.last()).state, 'Stopped'); go(); await sleep(400);
    assert.equal(await a.piece('Tides'), null); assert.equal(model.asked.length, n + 1);
    assert.equal(await p.run((id) => !!sessionStorage.getItem(`making:${app.address}:${id}`) || !!app.space.state.get('_said:' + id), id), false);
    await empty();
  }, 45_000);
  await check('an expired receipt releases the waiting call and restores the request without resending', async () => {
    const n = model.asked.length; go = null; await a.say('a tide table please'); await asks(n + 1);
    try {
      await p.run(() => {
        const key = `making:${app.address}:${app.canvas.works[0].id}`, saved = JSON.parse(sessionStorage.getItem(key));
        saved.at -= 31 * 60_000; sessionStorage.setItem(key, JSON.stringify(saved));
      });
      await p.afresh(); await back();
      await until('the words are back', async () => (await stands())[0] === 'a tide table please', 10_000);
      await until('the expired call closes', () => model.cancelled.includes(model.asked[n]), 3000);
      assert.equal(model.asked.length, n + 1);
    } finally { go(); await empty(); }
  }, 30_000);
  await check('a reload never applies an old reply to a changed tool, and restores the original target and private scope', async () => {
    const n = model.asked.length, board = await a.piece('Board'); go = null;
    await p.run((id) => { app.canvas.build('more columns, just here', id, null, true, true); }, board.id);
    await asks(n + 1);
    const id = await p.run(() => app.canvas.works[0].id);
    await p.run((id) => app.space.set({ [id]: { code: '<p>another version</p>' } }), board.id);
    await p.afresh(); await back(); await a.idle();
    const w = await a.last(); assert(!w.ok); assert.match(w.says, /context changed/);
    await until('the private draft returns', async () => (await stands())[0] === 'more columns, just here');
    assert.equal((await stands())[2], 'Board'); assert(await p.inside('Bar', () => document.querySelector('#who input').checked));
    const cancelled = await until('the abandoned call closes', () => model.cancelled.includes(model.asked[n]), 3000).catch(() => false);
    go(); await sleep(350);
    assert.equal((await a.piece('Board')).code, '<p>another version</p>'); assert.equal(model.asked.length, n + 1);
    assert.equal(await p.run((id) => !!sessionStorage.getItem(`making:${app.address}:${id}`) || !!app.space.state.get('_said:' + id), id), false);
    await empty();
    assert(cancelled, 'discarding an obsolete receipt should release the worker call');
    await until('the recovered draft is cleared before opening another tab', () => p.run(() => !app.canvas.keptFor('_piece:bar').draft));
    await p.run(() => app.canvas.saveNow());
  }, 45_000);
  await check('another tab leaves it alone as long as this one is at it, and has the words when this one is closed', async () => {
    const at = await p.run(() => location.href), open = async () => { const q = await a.c.open(at, { width: 1280, height: 800 }); await back(q); return q; }, one = await open(), ask = async () => { const n = model.asked.length; go = null; await one.click(...(await one.find('Bar', 'textarea'))); await sleep(150); await one.type('a tide table'); await one.key('Enter'); await asks(n + 1); await sleep(500); };
    await ask(); let two = await open(); await sleep(1500); assert.deepEqual((await stands(two)).slice(0, 2), ['', null], 'it is still being made in the other tab'); go(); await until('it is made', () => two.run(() => app.canvas.pieces().some((x) => x.name === 'Tides'))); await sleep(700); assert.equal((await stands(two))[0], ''); assert(!(await notes(two)).some(([, on]) => on)); await two.close();
    await ask(); two = await open(); await sleep(800); assert.equal((await stands(two))[0], ''); await one.close(); await until('the words are here now', async () => (await stands(two))[0] === 'a tide table', 8000); assert.equal((await stands(two))[1], WHY); go(); await two.close();
  }, 60_000);
  await check('nor does the other tab say of a request for one person alone that it was cut short, when it was done', async () => {
    const at = await p.run(() => location.href), n = model.asked.length, open = async () => { const q = await a.c.open(at, { width: 1280, height: 800 }); await back(q); return q; }, one = await open(); await one.inside('Bar', () => { const t = document.querySelector('textarea'); t.value = ''; t.dispatchEvent(new Event('input')); }); await sleep(400); go = null; await one.run((id) => { app.canvas.write(app.canvas.piece(id), null, null, true, 'more columns, for me'); document.querySelector('.card.ask .primary').click(); }, (await a.piece('Board')).id); await asks(n + 1); const two = await open(); await sleep(1200); go(); await until('it is made', () => one.run(() => app.canvas.works[0].ok === true)); await sleep(1500);
    assert.deepEqual((await stands(two)).slice(0, 2), ['', null]); const of = (await notes(two)).filter(([text]) => text === 'more columns, for me'); assert.deepEqual(of, [['more columns, for me', false, true]]); await one.close(); await two.close(); await p.send('Page.bringToFront');
  }, 60_000);
  await check('and where two tabs have waited for the same, it is done once there too', async () => { assert.deepEqual(await p.run(async () => { const { canvas } = app; canvas.keepFor('_piece:bar', { draft: 'a packing list', wanted: { at: 7, what: {} } }); await canvas.saveNow(); const all = await Promise.all([1, 2].map(() => canvas.buildFor(canvas.bar, 'a packing list', null, false, 7))); return all.map((r) => r.pieces.length).sort(); }), [0, 1]); }, 30_000);
  await check('what was finished in the last moment is not said to have been cut short', async () => {
    await p.send('Page.bringToFront'); await p.afresh(); await back(); await sleep(600); await empty(); await until('the bar is empty', async () => (await stands())[0] === ''); await p.run(async () => { app.canvas.mine.asked.late = { text: 'a late one', typed: true, at: Date.now(), on: true }; await app.space.set({ '_said:late': { text: 'a late one', says: 'Made it.', took: 5, made: [] } }, 'a late one', false); await app.canvas.saveNow(); }); await p.afresh(); await back(); await until('it is struck out', async () => !(await notes()).some(([text]) => text === 'a late one')); await sleep(600); assert.equal((await stands())[0], '');
  }, 40_000);
  await check('a long request gets to the model whole, and is whole again in the bar when nothing came of it', async () => {
    const long = `${'A page for every plant in the garden. '.repeat(800)}This is the end of it`, paste = (text) => p.inside('Bar', (text) => { const e = document.querySelector('textarea'); e.focus(); e.value = text; e.dispatchEvent(new Event('input')); }, text), n = model.asked.length; go = null; assert(long.length > 30_000);
    await paste(long); await p.inside('Bar', () => document.querySelector('form').requestSubmit()); await asks(n + 1); assert(model.asked.at(-1).messages.at(-1).content.includes(long), 'some of it was left out'); await p.run(() => sessionStorage.clear()); await p.afresh(); await back(); await until('the words stand there', async () => (await stands())[0] !== '', 5000); assert.equal((await stands())[0] === long, true); go(); await empty();
    await p.run(() => app.canvas.panel('chat')); const turn = await until('it is in the chat', () => p.run(() => [...document.querySelectorAll('#chat .turn')].find((x) => /A page for every plant/.test(x.innerText))?.querySelector('.words').innerText)); assert.equal(turn.length, 4000); assert.match(turn, / …$/); await p.run(() => [...document.querySelectorAll('#chat .turn')].find((x) => /A page for every plant/.test(x.innerText)).querySelector('.by .quiet').click()); await until('all of it is in the bar', async () => (await stands())[0] === long); await p.run(() => app.canvas.chat.toggle(false));
    const far = 'x'.repeat(100_001), m = model.asked.length; await empty(); await paste(far); await p.inside('Bar', () => document.querySelector('form').requestSubmit()); await until('it is not taken', async () => /^That is 100,001 characters long\. A request can have 100,000\.$/.test((await stands())[1] ?? '')); assert.equal((await stands())[0] === far, true); assert.equal(model.asked.length, m);
    await paste('something else'); const card = () => p.run(() => { const c = document.querySelector('.card.ask'); return c && [c.querySelector('textarea').value.length, c.querySelector('p.bad').hidden ? null : c.querySelector('p.bad').innerText]; }); await p.run((far) => { app.canvas.write(app.canvas.pieces().find((x) => x.name === 'Board'), null, null, false, far); document.querySelector('.card.ask .primary').click(); }, far); assert.deepEqual(await card(), [100_001, 'That is 100,001 characters long. A request can have 100,000.'], 'nor by the small box, where the bar has no room for it'); await a.shot('too-long'); await p.run(() => app.canvas.box.close()); assert.equal((await stands())[0], 'something else'); await empty();
  }, 60_000);
  await check('one that takes long is not forgotten because of all that is asked and done meanwhile', async () => {
    const long = `${'A page for every bird in the garden. '.repeat(200)}This is the end of it`, n = model.asked.length; go = null; await p.run((long) => { app.canvas.build(long, null, null, false, true); }, long); await asks(n + 1); const id = await p.run(() => app.canvas.works[0].id);
    await p.run(() => { for (let i = 0; i < 45; i++) { app.canvas.remember(`done${i}`, { text: `done ${i}`, whole: 'w'.repeat(5000), says: 'Done.', at: Date.now() + i, ok: true, just: true, made: [] }); app.canvas.addWork({ id: `done${i}`, title: `done ${i}`, state: 'Done', on: false, ok: true, says: 'Done.', at: Date.now() }); } app.canvas.tellAll('work'); });
    assert.deepEqual(await p.run((id) => { const { asked } = app.canvas.mine, all = Object.values(asked); return [asked[id]?.whole?.length, asked[id]?.on, all.filter((x) => !x.on).length, all.filter((x) => !x.on && x.whole).length, app.canvas.works.length, app.canvas.works.some((w) => w.id === id)]; }, id), [long.length, true, 40, 5, 31, true]); assert.equal(await p.inside('Bar', () => document.querySelector('#stop').hidden), false, 'and it can still be stopped'); await p.inside('Bar', () => document.querySelector('#stop').click()); await until('it is stopped', () => p.run((id) => app.canvas.works.find((w) => w.id === id)?.on === false, id)); go?.(); await sleep(200); await empty();
  }, 40_000);
  await check('a message or a job that is too long is not cut off either: it stays where it was written, and one reads why', async () => {
    const say = `@everyone ${'y'.repeat(4001)}`, n = await p.run(() => app.space.history.log.size); await empty(); await p.type(say); await p.key('Enter'); await until('it says so', async () => (await stands())[1] === 'That is 4,001 characters long. A message can have 4,000.'); assert.equal((await stands())[0], say);
    assert.deepEqual(await p.run(async () => { const { chat } = app.canvas; chat.toggle(true); chat.field.value = 'z'.repeat(4002); chat.send(); await new Promise((r) => setTimeout(r, 300)); return [chat.field.value.length, [...document.querySelectorAll('#cards .note')].some((x) => /That is 4,002 characters long\. A message can have 4,000\./.test(x.innerText))]; }), [4002, true]); await p.run(() => { app.canvas.chat.field.value = ''; app.canvas.chat.toggle(false); });
    assert.match(await p.run(() => app.canvas.work.hand(app.canvas.bar, 'Scout', 'x'.repeat(12_001), true).catch((e) => e.message)), /That is 12,001 characters long\. A job can have 12,000\./); assert.equal(await p.run(() => app.space.history.log.size), n); await empty();
  }, 30_000);
  await check('nor is anything lost when the browser itself is gone the moment after one has asked, as on a phone that needs the room', async () => {
    const keep = path.join(tmp, 'cut-gone'), one = await visit('cut-gone', { ...phone, model, home: a.home, keep }), at = await one.p.run(() => location.href), n = model.asked.length;
    await one.p.click(...(await one.p.find('Bar', 'textarea'))); await sleep(200); await one.p.type('a tide table for the bay'); await one.p.key('Enter'); await until('the model is asked', () => model.asked.length > n); await one.c.kill(); await sleep(800); // no page hears a word of that
    const two = await visit('cut-gone-again', { ...phone, home: a.home, keep, url: at, quick: false }); await back(two.p); await until('the words stand there', async () => (await stands(two.p))[0] !== '', 8000); assert.deepEqual((await stands(two.p)).slice(0, 2), ['a tide table for the bay', WHY]); go?.(); await two.c.kill();
  }, 60_000);
  await a.end(); model.close();
};

sections.panel = async () => {
  const a = await visit('panel', size), { p } = a, title = () => p.run(() => document.querySelector('#sheet .title').value), foot = () => p.run(() => document.querySelector('#sheet footer').innerText);
  await check('the licence in the panel opens the notices shipped with this copy', async () => {
    await p.run(() => app.sheet.toggle(true));
    assert.equal(await p.run(() => document.querySelector('#sheet footer a[href="licenses.txt"]')?.textContent), 'Apache 2.0');
    if (process.env.WEB_TEST === '1') {
      assert.match(await foot(), /web test/);
      assert.match(await foot(), /Release source/);
    }
    assert.match(await p.run(async () => (await (await fetch('licenses.txt')).text()).split('\n')[0]), /\(Apache-2\.0\)$/);
  });
  await check('hover leaves a gap above a grid without moving it or shrinking the clickable heading', async () => {
    await until('panel in place', () => p.run(() => !app.sheet.el.getAnimations().length));
    for (const name of ['ready', 'canvas', 'look']) {
      const [x, y, top] = await p.run(name => {
        app.sheet.reveal(name);
        const grid = document.querySelector(`#settings-${name} > .cells`), r = grid.getBoundingClientRect();
        return [r.left + 20, r.top - 2, r.top];
      }, name);
      await p.move(x, y);
      const [edge, gap] = await p.run(name => {
        const button = document.querySelector(`[aria-controls=settings-${name}]:hover`), style = getComputedStyle(button);
        const edge = document.querySelector(`#settings-${name} > .cells`).getBoundingClientRect().top;
        return [edge, edge - button.getBoundingClientRect().bottom + (style.backgroundClip === 'padding-box' ? parseFloat(style.borderBottomWidth) : 0)];
      }, name);
      assert.equal(edge, top); assert(gap >= 4, name);
      await p.click(x, y);
      assert(await p.run(name => document.getElementById('settings-' + name).hidden, name));
    }
  });
  await check('a name is written to its end, whatever the others do meanwhile', async () => {
    await p.run(() => { app.sheet.toggle(true); const i = document.querySelector('#sheet .title'); i.focus(); i.select(); }); await p.type('Ga'); const was = await foot(); await set(p, { '_piece:board': { x: 16 } }); await sleep(400); await p.type('r'); await p.run(() => app.sheet.pair(app.sheet.extras.pair, true)); /* as at the start, when it may take longer than somebody needs to open the panel */ await p.type('de'); await p.run(() => app.sheet.draw()); await p.type('n'); assert.equal(await title(), 'Garden'); await p.run(() => document.querySelector('#sheet .title').blur()); await until('it has the name', () => p.run(() => app.space.state.get('_canvas:main').name === 'Garden')); await until('and then all that is new is shown', async () => (await foot()) !== was);
  });
  await check('the keyboard stays on the button it is on, so that one can go on pressing', async () => {
    for (const n of [1, 2, 3]) await set(p, { 'item:k': { n } }); await p.run(() => { app.sheet.toggle(false); app.sheet.toggle(true); [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === 'Undo').focus(); });
    for (const n of [2, 1]) { await p.key('Enter'); await until('taken back', async () => (await get(p, 'item:k'))?.n === n); await sleep(100); await set(p, { '_piece:board': { x: 16 + n * 8 } }); await sleep(400); assert.equal(await p.run(() => document.activeElement?.textContent), 'Undo'); await p.run(() => app.space.undo()); }
  });
  await check('also in a small form of the panel, which stays as it is while everything around it is drawn anew', async () => {
    await p.run(() => { app.sheet.choice.show(app.sheet.choice.withKey()); [...document.querySelectorAll('#sheet [data-part=model] button')].find((b) => b.textContent === 'Go on').focus(); }); const was = await foot(); await set(p, { '_piece:board': { x: 96 } }); await until('drawn anew', async () => (await foot()) !== was); assert.equal(await p.run(() => document.activeElement?.textContent), 'Go on'); await p.run(() => app.sheet.choice.show(null));
  });
  await check('nothing is drawn anew under a finger that is just pressing', async () => {
    await p.run(() => { app.sheet.toggle(false); app.sheet.toggle(true); document.querySelector('#sheet .body').scrollTop = 0; }); const at = await p.run(() => { const b = [...document.querySelectorAll('#sheet button')].find((x) => x.textContent === 'Invite someone'), r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); await p.move(...at); await mouse(p, 'mousePressed', ...at); await set(p, { '_piece:board': { x: 64 } }); await sleep(400); await mouse(p, 'mouseReleased', ...at); await until('it counted', () => p.run(() => [...document.querySelectorAll('#sheet button')].some((i) => i.textContent === 'Create link')));
    await p.run(() => [...document.querySelectorAll('#sheet [data-part=people] button')].find((b) => b.textContent === 'Cancel').click());
  });
  await check('nor does it wait for ever: once the pointer has left the panel, what is new is shown', async () => {
    // Drag away from a button, not from selectable text: a selection should delay redrawing.
    const at = await p.run(() => {
      app.sheet.toggle(false); app.sheet.toggle(true); app.sheet.body.scrollTop = 0;
      const s = document.querySelector('#sheet').getBoundingClientRect();
      const b = [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === 'Invite someone').getBoundingClientRect();
      return [b.x + b.width / 2, b.y + b.height / 2, s.left > 600 ? s.left - 60 : s.right + 60];
    }), was = await foot(); await p.move(at[0], at[1]); await mouse(p, 'mousePressed', at[0], at[1]); await sleep(60); assert.equal(await p.run(() => app.sheet.busy), true); await set(p, { '_piece:board': { x: 128 } }); await sleep(400); assert.equal(await foot(), was);
    await mouse(p, 'mouseMoved', at[2], 6); await until('up to date', async () => (await foot()) !== was, 3000); await mouse(p, 'mouseReleased', at[2], 6);
  });
  await check('a button that copies says so for a moment, and then again what it does, though it was pressed twice', async () => {
    await p.run(() => { navigator.clipboard.writeText = async (t) => { globalThis.copied = t; }; app.canvas.onPanel('people'); [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === 'Create link').click(); }); const says = () => p.run(() => [...document.querySelectorAll('#sheet button')].map((b) => b.textContent).filter((t) => /^(Copy|Copied)$/.test(t)).join()); await until('a link', async () => /Copy/.test(await says())); const was = await says(); for (const n of [1, 2]) { void n; await p.run(() => [...document.querySelectorAll('#sheet button')].find((b) => /^(Copy|Copied)$/.test(b.textContent)).click()); await until('it says so', async () => /Copied/.test(await says())); await sleep(300); } await sleep(1900); assert.equal(await says(), was); assert((await p.run(() => copied)).length > 100);
  });
  const b = await joined('panel-bo', a);
  await check('“Erase this for good” means the change that is shown, also when older ones arrive meanwhile', async () => {
    await b.p.run(() => app.net.close()); await set(b.p, { '_piece:theirs': { name: 'Theirs', code: '<p>theirs</p>', x: 0, y: 900, w: 200, h: 100 } }, 'Added Theirs'); for (const n of [1, 2, 3]) await set(p, { [`_piece:own${n}`]: { name: `Own ${n}`, code: `<p>${n}</p>`, x: 300 * n, y: 900, w: 200, h: 100 } }, `Added Own ${n}`);
    await p.run(() => { app.sheet.toggle(false); app.sheet.toggle(true); const order = app.space.history.order(); app.canvas.look(order.findIndex((e) => e.why === 'Added Own 2') + 1, order); app.sheet.draw(); }); const n = await p.run(() => app.space.history.log.size); await b.p.afresh(); await until('theirs has come, and sorts before', () => p.run((n) => app.space.history.log.size > n && app.space.history.order().findIndex((e) => e.why === 'Added Theirs') < app.space.history.order().findIndex((e) => e.why === 'Added Own 2'), n), 15_000); await sleep(400);
    assert((await p.run(() => document.querySelector('#sheet [data-part=back]').innerText)).includes('Added Own 2')); await press(p, 'Erase this for good…'); assert.equal(await p.run(() => document.querySelector('.dialog .list').innerText.split('\n')[0]), 'Own 2'); await p.run(() => { document.querySelector('.dialog .plain').click(); app.canvas.look(null); });
  }, 40_000);
  await b.end(); await a.end();
};

sections.float = async () => {
  const a = await visit('float', { ...size, size: [1280, 860], height: 800 }), { p } = a, rect = (s = '#sheet') => p.run((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r?.width ? [r.left, r.top, r.width, r.height].map(Math.round) : null; }, s), open = async (s, how) => { await how(); await until(`${s} is open`, async () => !!(await rect(s)) && (await p.run((s) => !document.querySelector(s).getAnimations().length, s))); }, name = () => open('#sheet', () => p.click(40, 36));
  const drag = async ([x, y], [dx, dy], midway = null) => { await mouse(p, 'mouseMoved', x, y); await mouse(p, 'mousePressed', x, y); for (let i = 1; i <= 5; i++) await mouse(p, 'mouseMoved', x + (dx * i) / 5, y + (dy * i) / 5); await midway?.(); await mouse(p, 'mouseReleased', x + dx, y + dy); }, top = async () => { const [x, y, w] = await rect(); return [x + w - 92, y + 26]; }, near = (is, should, what) => assert(is.length === should.length && is.every((n, i) => should[i] === null || Math.abs(n - should[i]) <= 1), `${what ?? 'it stands'}: ${is}, not ${should}`);
  await until('the name in its corner', async () => (await rect('#home'))[0] === 14); await a.still(); await name();
  await check('at its own place the panel covers neither the bar nor the small box of the chat, also when the bar grows', async () => {
    const left = () => p.run(() => { const at = (e) => e.getBoundingClientRect(), s = at(document.querySelector('#sheet')), b = at([...app.canvas.frames.values()].find((f) => f.name === 'Bar').el); return { beside: b.left - s.right, bar: b.top - s.bottom, box: at(document.querySelector('#folded')).top - s.bottom, high: s.height }; }), says = (t) => p.inside('Bar', (t) => { const e = document.querySelector('textarea'); e.value = t; e.dispatchEvent(new Event('input', { bubbles: true })); }, t);
    const was = await left(); assert(was.beside < 0, 'they fit side by side here, so this shows nothing'); assert(was.bar >= 9 && was.box >= 9, JSON.stringify(was)); await says('one\ntwo\nthree\nfour'); await until('it makes room', async () => { const now = await left(); return now.high < was.high - 20 && now.bar >= 9; }); await says(''); await until('and takes it back', async () => Math.abs((await left()).high - was.high) < 2);
  });
  await check('taken by its top the panel goes where one wants it, over a tool too, and nothing else moves', async () => {
    const was = await rect(), cam = await p.run(() => ({ ...app.canvas.cam })), board = await a.piece('Board'); near(was.slice(0, 3), [14, 66, 400]); await drag(await top(), [520, 90]); near(await rect(), [534, 156, 400, null]); const [, y, , h] = await rect(); assert(y + h <= 800, 'it hangs over the edge'); assert.deepEqual([await p.run(() => ({ ...app.canvas.cam })), await a.piece('Board')], [cam, board]); assert.equal(await p.run(() => document.documentElement.classList.contains('grabbing') || app.canvas.root.classList.contains('grabbing')), false);
  });
  await check('there it stays while one goes on working, on the canvas and in a tool, and is there again next time', async () => {
    await p.click(200, 760); await p.click(...(await p.find('Board', '.task b'))); await sleep(200); near(await rect(), [534, 156, null, null]); await p.key('Escape'); await p.run(() => app.sheet.toggle(false)); assert.equal(await rect(), null); await sleep(150); await p.afresh(); await until('back', () => p.run(() => globalThis.app?.canvas.frames.size >= 5 && document.querySelector('#home').getBoundingClientRect().left === 14).catch(() => false), 15_000); await a.still(); await name(); near(await rect(), [534, 156, 400, null]);
  });
  await check('every edge and corner can be pulled; the opposite one stays, and it never gets too small to use', async () => {
    const pull = async (from, by, should) => { const [x, y, w, h] = await rect(), X = { w: x, e: x + w }, Y = { n: y, s: y + h }, at = [X[from.at(-1)] ?? x + w / 2, Y[from[0]] ?? y + h / 2]; await drag(at, by); near(await rect(), should([x, y, w, h]), from); };
    await pull('s', [0, -200], ([x, y, w, h]) => [x, y, w, h - 200]); await pull('e', [60, 0], ([x, y, w, h]) => [x, y, w + 60, h]); await pull('w', [-40, 0], ([x, y, w, h]) => [x - 40, y, w + 40, h]); await pull('n', [0, 30], ([x, y, w, h]) => [x, y + 30, w, h - 30]); await pull('se', [30, 40], ([x, y, w, h]) => [x, y, w + 30, h + 40]); await pull('nw', [-20, -10], ([x, y, w, h]) => [x - 20, y - 10, w + 20, h + 10]); await pull('ne', [10, 10], ([x, y, w, h]) => [x, y + 10, w + 10, h - 10]); await pull('sw', [10, 10], ([x, y, w, h]) => [x + 10, y, w - 10, h + 10]);
    await pull('se', [-900, -700], ([x, y]) => [x, y, 300, 220]); await pull('w', [500, 0], ([x, y, w, h]) => [x, y, w, h]); assert.equal(await p.run(() => { const b = document.querySelector('#sheet .body'); return b.scrollHeight > b.clientHeight && b.scrollWidth <= b.clientWidth; }), true, 'all of it can still be reached');
  });
  await check('with room for it, it stands in two columns; one button does that, and takes it back', async () => {
    const columns = () => p.run(() => new Set([...document.querySelectorAll('#sheet .half')].map((e) => Math.round(e.getBoundingClientRect().left))).size), press = () => p.run(() => document.querySelector('#sheet .columns').click()); assert.equal(await columns(), 1); await press(); near(await rect(), [null, null, 760, null]); assert.equal(await columns(), 2); await press(); near(await rect(), [null, null, 300, null]); assert.equal(await columns(), 1);
    const [x, y] = await top(); for (const n of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: n }); near(await rect(), [null, null, 760, null], 'a double click on its top'); await press();
  });
  await check('a click on the name writes another; taken by the name it moves, and nothing is written', async () => {
    const [x, y] = await rect(), at = [x + 60, y + 26], writes = () => p.run(() => { const i = document.querySelector('#sheet .title'); return document.activeElement === i && i.selectionEnd - i.selectionStart === i.value.length; }); await p.run(() => document.activeElement.blur()); await drag(at, [-90, 20]); near(await rect(), [x - 90, y + 20, null, null]); assert.equal(await writes(), false); await p.click(at[0] - 90, at[1] + 20); assert.equal(await writes(), true); await p.type('Garden'); await p.key('Enter'); await p.run(() => document.activeElement.blur()); await until('renamed', () => p.run(() => app.space.state.get('_canvas:main').name === 'Garden'));
  });
  await check('it is never out of sight, however small the window gets, and goes back when there is room again', async () => {
    await drag(await top(), [700, 600]); const far = await rect(), window_ = (width, height) => p.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }), inside = async (w, h) => { const [x, y, W, H] = await rect(); assert(x >= 0 && y >= 0 && x + W <= w && y + H <= h, `${[x, y, W, H]} in ${[w, h]}`); }; await inside(1280, 800); await window_(700, 500); await sleep(100); await inside(700, 500); await window_(1280, 800); await sleep(100); near(await rect(), far);
  });
  await check('on a phone it stands where it always does', async () => { await p.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 1, mobile: true }); await sleep(150); near(await rect(), [8, 60, 374, null]); assert.deepEqual(await p.run(() => ['.side', '.dots', '.columns'].filter((s) => document.querySelector(`#sheet ${s}`).checkVisibility())), [], 'nothing that is of no use there'); await p.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }); await sleep(150); });
  await check('brought back under the name it is a menu again, which closes when one goes on to something else', async () => {
    const [x, y] = await rect(); await drag(await top(), [14 - x + 12, 66 - y + 9]); near((await rect()).slice(0, 2), [14, 66]); await drag(await top(), [9, 0]); near((await rect()).slice(0, 2), [14, 66], 'moved a little and let go'); assert.equal(await p.run(() => app.sheet.float.moved), false); await p.click(900, 760); await until('closed', async () => !(await rect()));
  });
  await check('what asks something in the middle can be moved aside too, to see what lies under it', async () => {
    await open('.dialog', () => p.run(() => { app.sheet.toggle(true); [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === 'Switch').click(); })); const [x, y, w] = await rect('.dialog'); await drag([x + w - 120, y + 24], [150, 160]); near((await rect('.dialog')).slice(0, 3), [x + 150, y + 160, w]); await p.key('Escape'); await until('closed', async () => !(await rect('.dialog')));
  });
  await a.end();
};

sections.turn = async () => {
  const a = await visit('turn', size); await set(a.p, { '_canvas:main': { name: 'Überraschung: タロ / 3' } }); await set(a.p, { 'task:mine': { title: 'What we had', state: 'next', rank: -9 } }); const b = await joined('turn-bo', a), g = await joined('turn-guest', a, 'guest', 'Gus'), { address } = await a.p.run(() => ({ address: app.address }));
  const gus = await g.p.run(() => ({ pub: app.me.pub, seed: app.me.seed, name: app.me.name, color: app.me.color })), text = await g.p.run(async () => { const real = URL.createObjectURL; let blob; URL.createObjectURL = (x) => { blob = x; return real.call(URL, x); }; HTMLAnchorElement.prototype.click = function () { globalThis.savedAs = this.download; }; await app.sheet.save(); URL.createObjectURL = real; return blob.text(); }), called = await g.p.run(() => savedAs), promised = await g.p.run(() => document.querySelector('#cards').innerText); await g.end();
  await check('a copy that a guest saved opens in another browser too: to look at, and it says so', async () => {
    assert(/whoever has it can read all of it/.test(promised), promised); assert.equal(called.replace(/ +/g, ' '), 'Überraschung タロ 3.vici', 'the file is called what the canvas is called, without what no file may be called'); const c = await visit('turn-new', { ...size, who: 'Gus again' }); await c.p.run(async (t) => { app.sheet.open(await app.sheet.restore(t)); }, text).catch(() => {}); await until('it is open', () => c.p.run((at) => globalThis.app?.address === at && app.canvas.frames.size >= 5 && !document.querySelector('#welcome'), address).catch(() => false), 15_000);
    await until('all is there', async () => (await c.seen('Board')).includes('What we had')); assert.equal(await c.p.run(() => document.querySelector('#gone span').textContent), 'This is a saved copy, to look at. To take part, open a link from somebody who is in it.'); assert.equal(await c.p.run(() => app.space.may('set', { 'task:x': {} })), false); await c.p.run(() => app.sheet.toggle(true)); assert((await c.p.run(() => document.querySelector('#sheet footer').innerText)).includes('looking at a copy')); await c.end();
    // A file from before had the key they go by everywhere. It goes on doing what it was for: they are that guest again, in this canvas alone.
    const f = { ...JSON.parse(text), me: gus }, d = await visit('turn-old', { ...size, who: 'Gus at work' }), own = await d.p.run(() => app.me.pub); assert.equal(JSON.parse(text).me, undefined, 'there is no key of theirs in it any more'); await d.p.run(async (t) => { app.sheet.open(await app.sheet.restore(t)); }, JSON.stringify(f)).catch(() => {}); await until('it is open', () => d.p.run((at) => globalThis.app?.address === at && app.canvas.frames.size >= 5 && !document.querySelector('#welcome'), address).catch(() => false), 15_000);
    assert.deepEqual(await d.p.run(() => [app.space.role, app.space.outside, app.me.pub, app.space.may('set', { 'task:x': {} })]), ['guest', null, gus.pub, true]); assert.equal(await d.p.run(async () => (await app.sheet.me()).pub), own); await d.end();
  }, 40_000);
  await check('whoever turns back from an invitation still has the copy they had', async () => {
    await until('kept for later', () => b.p.run(async () => (await navigator.serviceWorker.ready).active?.state === 'activated')); const bo = await b.p.run(() => app.space.me.pub); await a.p.run((out) => app.space.turn({ out: [out] }), bo); await until('out', () => b.p.run(() => app.space.outside === 'out')); const c = await joined('turn-cy', a, 'member', 'Cy'), url = here(await c.p.run(() => app.space.invite({ role: 'member' })), a.home); await c.end(); await a.end(); // they were taken out, and now they are asked back, by somebody their copy knows nothing of
    await b.p.send('Page.navigate', { url: 'about:blank' }); await sleep(150); await b.p.send('Page.navigate', { url }); await until('nobody is there', () => b.p.run(() => [...document.querySelectorAll('#welcome button')].some((x) => !x.hidden && x.textContent === 'Open one of my own instead')).catch(() => false), 20_000); await b.p.run(() => [...document.querySelectorAll('#welcome button')].find((x) => x.textContent === 'Open one of my own instead').click()).catch(() => {});
    await until('they turned back', () => b.p.run(() => !!globalThis.app?.canvas && !document.querySelector('#welcome')).catch(() => false), 20_000); await b.p.run((at) => { if (app.address !== at) app.sheet.open(at.slice(0, 12)); }, address).catch(() => {}); await until('it is there still', () => b.p.run((at) => globalThis.app?.address === at && app.space.state.get('task:mine')?.title === 'What we had', address).catch(() => false), 15_000);
  }, 60_000);
  await b.end();
};
/** On most laptops a pixel of the page is one and a half of the screen, so a hairline is thinner than one. */
sections.fine = async () => {
  const a = await visit('fine', { ...size, flags: ['--force-device-scale-factor=1.5', MOUSE] }), { p } = a; await p.send('Emulation.setDeviceMetricsOverride', { width: 1120, height: 700, deviceScaleFactor: 0, mobile: false }); await a.still();
  await check('at 150 %, as on many laptops, no box at the edge is cut off', async () => {
    assert.equal(await p.run(() => Math.round(devicePixelRatio * 100)), 150); const room = (name) => p.inside(name, () => { const r = [...document.body.children].filter((e) => !/^(STYLE|SCRIPT)$/.test(e.tagName) && e.offsetWidth).map((e) => e.getBoundingClientRect()); return [innerWidth - Math.max(...r.map((x) => x.right)), innerHeight - Math.max(...r.map((x) => x.bottom))]; });
    for (const name of ['Bar', 'People']) { let left; await until(`${name} is whole`, async () => { left = await room(name); return left.every((x) => x > -0.01); }, 4000).catch(() => assert.fail(`${name} is cut off by ${left}`)); }
  });
  await check('nor when it is an odd number of pixels wide: it gets whole dots of the screen, so that the line around it is there on every side', async () => {
    for (const w of [171, 172, 173, 174]) { const [W, H] = await p.run((w) => { const f = [...app.canvas.frames.values()].find((f) => f.name === 'People'); f.want = { w, h: 43 }; app.canvas.layAll(); const r = f.el.getBoundingClientRect(); return [r.width * devicePixelRatio, r.height * devicePixelRatio]; }, w); assert([W, H].every((x) => Math.abs(x - Math.round(x)) < 0.02) && W >= w * 1.5 - 0.02 && W < w * 1.5 + 1, `${w} wide: ${W} by ${H} dots`); }
  });
  await check('whoever types in the bar has one button called Change before them, not two: the handle of the bar itself goes at the first letter, and comes when one points at it', async () => {
    const handle = () => p.run(() => !!document.querySelector('.tab')), gone = async () => !(await handle()), [x, y] = await p.find('Bar', 'textarea'); await a.nobody(); await p.move(x, y); await until('it is there', handle); await p.click(x, y); await p.type('later'); await until('it goes, with the pointer still there', gone, 1000);
    assert.equal(await p.run(() => app.canvas.piece(app.canvas.focused).name), 'Bar'); await p.move(x + 2, y); await sleep(150); assert(await gone(), 'a hand that shakes brought it back'); await sleep(800); await p.move(x + 9, y); await until('and is back when one points at it', handle);
    await p.type(' on'); await until('it goes again', gone, 1000); await p.move(560, 60); await sleep(200); assert(await gone(), 'it came although one points elsewhere'); assert.equal(await p.inside('Bar', () => document.querySelector('textarea').value), 'later on');
  });
  await a.end();
};
await Promise.all((only.length ? only : Object.keys(sections)).map((n) => sections[n]().catch((e) => check(`${n} runs to its end`, () => { throw e; })))); done();
