// Two people type in the same text at the same moment, in real browsers, in tools written the way tools are written: none of them knows about it.
import assert from 'node:assert/strict'; import { brief } from '../src/canvas/guide.mjs'; import { check, done } from './check.mjs'; import { sleep, until } from './chrome.mjs'; import { fakeModel } from './fake-model.mjs'; import { here, html, visit } from './visit.mjs';
const only = process.argv.slice(2), SHOTS = process.env.SHOTS;
// one keeps the box and fills it unless someone is in it; one draws everything again after each change and saves a little later; one says what it wants
const PLAIN = `<textarea id=t rows=6 style="width:100%"></textarea><p id=n></p><script>
const t = document.querySelector('#t'); let id; space.watch('memo', (all) => { if (!all.length) return; id = all[0].id; if (document.activeElement !== t) t.value = all[0].body ?? ''; document.querySelector('#n').textContent = (all[0].body ?? '').length; });
t.oninput = () => id && space.set(id, { body: t.value, touched: Date.now() });</script>`;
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
const LINES = `<input data-text="verse:1.one"><textarea rows=5 data-text="verse:1.two" style="width:100%"></textarea>`;
// one waits for a pause and saves what the box had then; one has a button to save and one to give it up; one makes a record and lets you type in it at once
const LATER = `<textarea id=t rows=5 style="width:100%"></textarea><script>
const t = document.querySelector('#t'); let id, wait, had = null; const save = () => { clearTimeout(wait); if (had === null) return; const body = had; had = null; space.set(id, { body }); };
space.watch('sheet', (all) => { if (!all.length) return; id = all[0].id; if (document.activeElement !== t && had === null) t.value = all[0].body ?? ''; });
t.oninput = () => { if (!id) return; had = t.value; clearTimeout(wait); wait = setTimeout(save, 90); }; t.onblur = save;</script>`;
const DESK = `<div id=d></div><script>
const d = document.querySelector('#d'), b = (text, run) => Object.assign(document.createElement('button'), { textContent: text, onclick: run }); let open = false;
const draw = () => { const r = space.get('card:1'); if (!r) return; d.dataset.record = r.id; d.replaceChildren(Object.assign(document.createElement('p'), { textContent: r.text }), b('Edit', () => { const t = Object.assign(document.createElement('textarea'), { value: r.text }); open = true; d.replaceChildren(t, b('Save', () => { space.set(r.id, { text: t.value }); open = false; draw(); }), b('Cancel', () => { open = false; draw(); })); t.focus(); })); };
space.watch('card', () => { if (!open) draw(); });</script>`;
const TITLE = `<div data-record="doc:a"><input id=t><input type=checkbox id=c><button id=save>Save</button><button id=late>Later</button><button id=cancel>Cancel</button></div><script>
const $ = (x) => document.querySelector(x), show = () => { const r = space.get('doc:a'); $('#t').value = r?.title ?? ''; $('#c').checked = !!r?.done; }, save = () => space.set('doc:a', { title: $('#t').value, done: $('#c').checked });
$('#save').onclick = save; $('#late').onclick = async () => { await new Promise((ok) => setTimeout(ok, 60)); save(); }; $('#cancel').onclick = show; let first = true; space.watch('doc:a', (r) => { if (r && first) { first = false; show(); } });</script>`;
const FRESH = `<button>New</button><div></div><script>
document.querySelector('button').onclick = () => { space.add('made', { at: Date.now() }); const id = space.add('jot', { text: '' }), t = document.createElement('textarea'); t.oninput = () => space.set(id, { text: t.value }); document.querySelector('div').replaceChildren(t); t.focus(); };</script>`;
/** A total, kept word for word as a model is told to keep one. */
const TALLY = `<button>+1</button> <b id=total></b><script>const button = document.querySelector('button'), total = document.querySelector('#total'); ${/button\.onclick = .*? 0\); \}\)/.exec(brief({ text: 'x', pieces: [], kinds: [], people: [] }).system)[0]}</script>`;
const filing = (state, label) => `<button onclick="space.set('task:check',{state:'${state}'})">${label}</button><p></p><script>space.watch('task:check', t => document.querySelector('p').textContent = t.state)</script>`;
const TOOLS = { Filing: filing('done', 'Finish'), Tally: TALLY, Plain: PLAIN, Redraw: REDRAW, Said: SAID, Pick: PICK, Post: FORM, Chess: CHESS, Lines: LINES, Later: LATER, Desk: DESK, Title: TITLE, Fresh: FRESH }, model = await fakeModel([
  [/add a delayed update/, html('Filing', filing('done', 'Filed') + `<script>space.watch('signal:go', r => { if (r) space.set('task:labels', { state:'filed' }) })</script>`)],
  [/listen for later/, html('Filing', filing('done', 'Filed') + `<script>space.watch('signal:later', r => { if (r) space.set('task:labels', { state:'filed' }) })</script>`)],
  [/rename Finish/, html('Filing', filing('filed', 'Filed'))],
  [/starter Board uses task.state/, html('Filing', filing('done', 'Filed'))],
  ...Object.entries(TOOLS).map(([name, code]) => [new RegExp(`make ${name}`), html(`${name} | 420x260`, code)]),
]);
const a = await visit('ana', { model }); await a.p.run((l) => app.sheet.pair(l), a.home.line); await until('kept', () => a.p.run(() => [...app.net.homes.values()].some((h) => h.saved))); const b = await visit('bo', { url: here(await a.p.run(() => app.space.invite()), a.home), who: 'Bo' });
const make = async (name) => {
  const n = model.asked.length;
  await a.made(`make ${name}`); assert.equal(model.asked.length, n + 1);
  await until('Bo has it', () => b.p.run((n) => [...app.canvas.frames.values()].some((f) => f.name === n && f.seen), name));
  for (const v of [a, b]) await v.fit();
};
const val = (v, name) => v.p.inside(name, () => document.querySelector('textarea')?.value ?? null), put = async (v, name, at) => { await v.p.click(...(await v.p.find(name, 'textarea'))); await v.p.inside(name, (at) => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(at < 0 ? t.value.length : at, at < 0 ? t.value.length : at); }, at); }, caret = (v, name) => v.p.inside(name, () => { const t = document.querySelector('textarea'); return [t.selectionStart, t.value.slice(0, t.selectionStart)]; });
const field = (v, id, f) => v.p.run((id, f) => app.space.state.get(id)?.[f], id, f), slow = async (v, text) => { for (const c of text) { await v.p.type(c); await sleep(12); } };
const part = async (n, run) => { if (!only.length || only.includes(n)) await run(); };
await part('filing', async () => {
  await check('revising a button preserves the Board lanes, count and unrelated card across offline work and reopen', async () => {
    await a.p.run(() => app.space.set({
      ...Object.fromEntries(app.space.state.list('task').map(({ id }) => [id, { $gone: true }])),
      'task:check': { title: 'Archive receipts', state: 'doing' },
      'task:print': { title: 'Print invoices', state: 'doing' },
      'task:labels': { title: 'Label folders', state: 'done' },
    }));
    await make('Filing');
    const view = (v) => v.p.inside('Board', () => [document.querySelector('header small').textContent,
      ...['check', 'print', 'labels'].map((id) => document.querySelector(`[data-record="task:${id}"]`)?.closest('.col').dataset.state)]);
    const lanes = (v, state) => until(`Board shows ${state}`, async () => {
      const [count, check, print, labels] = await view(v);
      return count === `${state === 'done' ? 2 : 1} of 3 done` && check === state && print === 'doing' && labels === 'done';
    });
    const { id } = await a.piece('Filing');
    const result = await a.build('rename Finish to Filed', id); assert(result.ok, result.says);
    assert.match(model.asked.at(-1).messages.at(-1).content, /starter Board uses task.state/);
    assert.equal((await a.last()).state, 'Done');
    await until('revised control', async () => (await b.seen('Filing')).includes('Filed'));
    for (const v of [a, b]) await lanes(v, 'doing');
    await b.p.run(() => app.net.close());
    await until('Bo offline', () => a.p.run(() => !app.canvas.company()), 30_000);
    await b.p.inside('Filing', () => document.querySelector('button').click());
    await a.p.run(() => app.space.set({ 'task:check': { note: 'Include May' } }));
    await lanes(b, 'done'); await lanes(a, 'doing');
    await until('durable offline', () => b.p.run(() => app.space.state.get('task:check').state === 'done' && !app.space.unsaved.length));
    await b.p.afresh();
    await until('Bo reopened', () => b.p.run(() => globalThis.app?.canvas.frames.get('_piece:board')?.seen).catch(() => false), 20_000);
    for (const v of [a, b]) {
      await lanes(v, 'done');
      await until('note synced', async () => await field(v, 'task:check', 'note') === 'Include May');
      await until('other view agrees', async () => (await v.seen('Filing')).includes('done'));
      assert.equal(await field(v, 'task:print', 'title'), 'Print invoices');
    }
  }, 60_000);
  await check('a late trial write while waiting for approval cannot move a completed card out of Done', async () => {
    const { id, code } = await a.piece('Filing');
    await a.p.run(async (id) => {
      const c = app.canvas;
      await c.saveNow((n) => { n.examples[id] = [{ input: '', expected: 'Filed' }]; });
      globalThis.decision = c.build('add a delayed update', id);
    }, id);
    await until('examples passed', () => a.p.run(() => [...document.querySelectorAll('.dialog button')].some((b) => b.textContent === 'Take the change')));
    await a.p.run(() => app.space.set({ 'signal:go': { now: true } }));
    await until('late trial write', () => a.p.run((id) => app.canvas.coming.get(id)?.held.some(([v]) => v['task:labels']?.state === 'filed'), id));
    const result = await a.p.run(() => {
      [...document.querySelectorAll('.dialog button')].find((b) => b.textContent === 'Take the change').click();
      return decision;
    });
    assert(!result.ok); assert.match(result.says, /starter Board/);
    assert.equal((await a.piece('Filing')).code, code);
    for (const v of [a, b]) assert.equal(await field(v, 'task:labels', 'state'), 'done');
  }, 30_000);
  await check('a watcher firing after publication cannot reset a finished card on either copy', async () => {
    const { id } = await a.piece('Filing');
    const result = await a.p.run(async (id) => {
      const c = app.canvas, previous = c.begunIn;
      await c.saveNow((n) => { delete n.examples[id]; });
      let seen = false;
      c.begunIn = async function (key, ...args) {
        if (key === id) {
          await app.space.set({ 'signal:later': { now: true } });
          const f = c.coming.get(id);
          for (let i = 0; i < 100 && !f.held.length; i++) await new Promise((ok) => setTimeout(ok, 20));
          seen = f.held.some(([v]) => v['task:labels']?.state === 'filed');
        }
        return previous.call(c, key, ...args);
      };
      try { return [(await c.build('listen for later', id)).ok, seen]; }
      finally { c.begunIn = previous; }
    }, id);
    assert.deepEqual(result, [true, true]);
    for (const v of [a, b]) {
      await until('automatic change refused', () => v.p.run(() => document.body.innerText.includes('unknown Board column')));
      assert.equal(await field(v, 'task:labels', 'state'), 'done');
    }
    // The same watcher can run again after the tool has been used.
    for (const v of [a, b]) {
      await v.p.run((id) => {
        const c = app.canvas, f = c.frames.get(id), refused = c.refused;
        f.pressed = f.lastInput = Date.now();
        globalThis.refusals = 0;
        c.refused = function (text) {
          if (text.includes('unknown Board column')) { refusals++; c.refused = refused; }
          return refused.call(c, text);
        };
      }, id);
    }
    await a.p.run(() => app.space.set({ 'signal:later': { now: false } }));
    for (const v of [a, b]) {
      await until('watcher checked again', () => v.p.run(() => refusals || app.space.state.get('task:labels').state !== 'done'));
      assert.equal(await field(v, 'task:labels', 'state'), 'done');
    }
  }, 30_000);
});
await part('tally', async () => {
  await make('Tally'); const both = [a, b], total = (v) => v.p.inside('Tally', () => +document.querySelector('#total').textContent), press = (v, n) => v.p.inside('Tally', async (n) => { for (let i = 0; i < n; i++) { document.querySelector('button').click(); await new Promise((ok) => setTimeout(ok, 30)); } }, n), is = (n) => until(`both say ${n}`, async () => (await total(a)) === n && (await total(b)) === n).catch(async (e) => { throw Error(`${e.message}: ${await total(a)} and ${await total(b)}`); });
  await check('two people press at the same moment, eight times each, and every one of them counts', async () => { await press(a, 1); await is(1); await Promise.all(both.map((v) => press(v, 8))); await is(17); });
  await check('what somebody presses while they are away counts when they are back', async () => { await b.p.run(() => app.net.close()); await until('Bo is away', () => a.p.run(() => !app.canvas.company()), 30_000); await Promise.all([press(a, 3), press(b, 4)]); assert.deepEqual([await total(a), await total(b)], [20, 21]); await sleep(300); await b.p.afresh(); await until('Bo is back', () => b.p.run(() => app.canvas.running().some((f) => f.name === 'Tally' && f.seen)).catch(() => false), 20_000); await is(24); }, 60_000);
  await check('undo takes one’s own last press back, and nobody else’s', async () => { for (const v of both) { await sleep(400); /* what a tool writes within a moment is one change */ await press(v, 1); } await is(26); await b.p.run(() => app.canvas.undo()); await is(25); await a.p.run(() => app.canvas.undo()); await is(24); assert.deepEqual(await a.p.run(() => { const by = {}; for (const r of app.space.state.list('visit')) { const n = app.canvas.nameOf(r.$by); by[n] = (by[n] ?? 0) + 1; } return by; }), { Ana: 12, Bo: 12 }); });
});
await part('plain', async () => {
  await make('Plain'); await a.p.run(() => app.space.set({ 'memo:1': { body: 'First line.\nLast line.' } })); await until('both show it', async () => (await val(a, 'Plain')).includes('Last') && (await val(b, 'Plain')).includes('Last'));
  await check('an ordinary text box: two people type in it at the same moment, both see both, and nobody’s cursor jumps', async () => {
    await put(a, 'Plain', 'First line.'.length); await put(b, 'Plain', -1); await Promise.all([slow(a, ' Ana writes here'), slow(b, ' Bo writes there')]); const all = 'First line. Ana writes here\nLast line. Bo writes there';
    await until('both have both', async () => (await val(a, 'Plain')) === all && (await val(b, 'Plain')) === all); assert.equal(await field(a, 'memo:1', 'body'), all); assert.deepEqual(await caret(a, 'Plain'), [27, 'First line. Ana writes here']); assert.equal((await caret(b, 'Plain'))[0], all.length);
    const n = await a.p.run(() => [...app.space.history.log.values()].filter((e) => e.v['memo:1']?.body?.$text).length); assert(n > 2 && n < 40, `${n} changes`); assert.equal(await a.p.run(() => app.space.state.others('memo:1', 'body').length), 0);
  });
  await check('each sees where the other is', async () => {
    await until('Bo’s cursor at Ana’s', () => a.p.inside('Plain', () => [...document.documentElement.querySelectorAll('[data-of]')].map((e) => e.textContent).join() === 'Bo')); const at = () => a.p.inside('Plain', () => { const e = document.querySelector('textarea'), s = getComputedStyle(e), c = document.createElement('canvas').getContext('2d'), r = document.querySelector('[data-of]')?.getBoundingClientRect(), t = e.getBoundingClientRect(); c.font = s.font; return r ? [Math.round(r.left - t.left - e.clientLeft - parseFloat(s.paddingLeft) - c.measureText(e.value.split('\n')[1]).width), Math.round((r.top - t.top) / parseFloat(s.fontSize))] : null; }); let last;
    await until('it stands at the end of the second line, whatever the letters look like', async () => { last = await at(); return last && Math.abs(last[0]) < 4 && last[1] >= 1; }, 5000).catch((e) => { throw Error(`${e.message}: ${last}`); }); if (SHOTS) await a.shot('together');
    for (const words of [' and', ' then', ' he pauses']) { await slow(b, words); await until('she has it', async () => (await val(a, 'Plain')).endsWith(words)); await until(`it stands behind the last letter of “${words}”`, async () => { last = await at(); return last && Math.abs(last[0]) < 4; }, 1500).catch((e) => { throw Error(`${e.message}: ${last}`); }); }
    await b.p.inside('Plain', () => document.querySelector('textarea').blur()); await until('it goes with them', () => a.p.inside('Plain', () => !document.querySelector('[data-of]')));
  });
  await check('Ctrl+Z takes back what I typed and leaves what the other typed meanwhile', async () => {
    await sleep(1700); await put(a, 'Plain', 0); await slow(a, 'Oh. '); await until('Bo sees it', async () => (await val(b, 'Plain')).startsWith('Oh. ')); await put(b, 'Plain', 4); await slow(b, 'Well, '); await until('Ana sees it', async () => (await val(a, 'Plain')).startsWith('Oh. Well, First')); await a.p.key('z', 2); await until('only hers is gone', async () => (await val(b, 'Plain')).startsWith('Well, First')); await a.p.key('y', 2); await until('and back, for both', async () => (await val(b, 'Plain')).startsWith('Oh. Well, First') && (await val(a, 'Plain')) === (await val(b, 'Plain')), 3000);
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
    const pick = (v, id) => v.p.inside('Pick', (id) => { const s = document.querySelector('select'); s.value = id; s.dispatchEvent(new Event('change')); }, id); await put(a, 'Pick', -1); await slow(a, '!'); await pick(a, 'leaf:2'); assert.equal(await val(a, 'Pick'), 'blue one'); await put(b, 'Pick', 0); await slow(b, 'dark '); await until('it is there', async () => (await field(a, 'leaf:1', 'body')) === 'dark red one!', 3000);
    assert.equal(await val(a, 'Pick'), 'blue one'); assert.equal(await field(b, 'leaf:2', 'body'), 'blue one'); await put(a, 'Pick', -1); await slow(a, '?'); await pick(b, 'leaf:2'); await until('Bo looks at it too', async () => (await val(b, 'Pick')) === 'blue one?').catch(() => pick(b, 'leaf:2')); await put(b, 'Pick', 0); await slow(b, 'sky ');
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
const pace = async (v, text, ms = 170) => { for (const c of text) { await v.p.type(c); await sleep(ms); } }, both = (what, name, all, id, f) => until(what, async () => (await val(a, name)) === all && (await val(b, name)) === all && (await field(a, id, f)) === all && (await field(b, id, f)) === all, 5000).catch(async (e) => { throw Error(`${e.message}: ${JSON.stringify([await val(a, name), await val(b, name), await field(a, id, f)])}`); });
await part('later', async () => {
  await make('Later'); await a.p.run(() => app.space.set({ 'sheet:1': { body: 'Open at nine' } })); await until('there', async () => (await val(a, 'Later')) === 'Open at nine' && (await val(b, 'Later')) === 'Open at nine');
  await check('a tool that waits for a pause before it saves: two people type at their own pace, and every letter of both stays, once', async () => {
    await put(a, 'Later', 0); await put(b, 'Later', -1); await Promise.all([pace(a, 'Helpers: '), pace(b, ' on Thursday', 130)]); await both('both have both', 'Later', 'Helpers: Open at nine on Thursday', 'sheet:1', 'body'); assert.equal((await caret(a, 'Later'))[1], 'Helpers: '); assert.equal((await caret(b, 'Later'))[0], 33);
  });
  await check('somebody stands in a box and has typed nothing yet: their first letter does not take away what another wrote there meanwhile', async () => {
    for (const v of [a, b]) await v.p.inside('Later', () => document.activeElement.blur()); await sleep(300); await put(a, 'Later', 0); await put(b, 'Later', -1); await pace(b, ' or Friday', 60); await until('Ana’s canvas has it', async () => (await field(a, 'sheet:1', 'body')).endsWith('Friday')); await pace(a, 'All '); await both('nothing is lost', 'Later', 'All Helpers: Open at nine on Thursday or Friday', 'sheet:1', 'body');
  });
  await check('in Notes, which everyone can add', async () => {
    await a.p.run(() => { const { canvas, space } = app; return space.set(Object.fromEntries([...canvas.pieces().filter((p) => /['"`]pa(ge|ra)/.test(p.code)), ...space.state.list('page'), ...space.state.list('para')].map((r) => [r.id, { $gone: true }]))).then(() => null); }); /* what other parts have left: it would ask whether to show the same */ await a.p.run(() => { app.sheet.toggle(true); [...document.querySelectorAll('#sheet [data-part=ready] button')].find((x) => x.textContent === 'Notes').click(); app.sheet.toggle(false); }); await a.p.run(() => app.space.set({ 'page:n': { title: 'Shop', rank: 1 }, 'para:n': { page: 'page:n', rank: 1, text: 'Open at nine' } }));
    const row = '[data-record="para:n"]', box = (v) => v.p.inside('Notes', (r) => document.querySelector(`${r} textarea`)?.value ?? null, row); for (const v of [a, b]) { await until('Notes', () => v.p.run(() => [...app.canvas.frames.values()].some((f) => f.name === 'Notes' && f.seen))); await v.p.run(() => app.canvas.show(app.canvas.pieces().find((x) => x.name === 'Notes').id)); await v.still(); await until('the page', async () => (await box(v)) === 'Open at nine'); await v.p.click(...(await v.p.find('Notes', `${row} .view`))); await v.p.inside('Notes', (end) => { const t = document.activeElement; t.setSelectionRange(...(end ? [t.value.length, t.value.length] : [0, 0])); }, v === b); }
    await Promise.all([pace(a, 'The helpers: '), pace(b, ' on Thursday.')]); const all = 'The helpers: Open at nine on Thursday.'; await until('both have both', async () => (await box(a)) === all && (await box(b)) === all && (await field(a, 'para:n', 'text')) === all && (await field(b, 'para:n', 'text')) === all, 5000).catch(async (e) => { throw Error(`${e.message}: ${JSON.stringify([await box(a), await box(b), await field(a, 'para:n', 'text')])}`); }); await a.p.run(() => app.canvas.remove(app.canvas.pieces().find((x) => x.name === 'Notes').id));
  });
});
await part('desk', async () => {
  await a.p.run(() => app.space.set({ 'card:1': { text: 'Bring bread' } })); await make('Desk'); const press = async (v, name, text) => v.p.click(...(await v.p.find(name, 'button', text))), shows = (v) => v.p.inside('Desk', () => document.querySelector('p')?.textContent ?? null); await until('there', async () => (await shows(b)) === 'Bring bread');
  await check('a tool with a button to save: nothing leaves before it is pressed, what another writes meanwhile is kept, and what is given up is gone', async () => {
    await press(a, 'Desk', 'Edit'); await until('open', () => a.p.inside('Desk', () => document.activeElement.tagName === 'TEXTAREA')); await a.p.inside('Desk', () => document.activeElement.setSelectionRange(99, 99)); await pace(a, ' and jam', 40); await sleep(600); assert.equal(await field(b, 'card:1', 'text'), 'Bring bread'); await b.p.run(() => app.space.type('card:1', 'text', 'Please bring bread', { was: 'Bring bread' })); await until('Ana sees it where she writes', async () => (await val(a, 'Desk')) === 'Please bring bread and jam');
    await press(a, 'Desk', 'Save'); await until('both have both', async () => (await shows(a)) === 'Please bring bread and jam' && (await shows(b)) === 'Please bring bread and jam'); await press(a, 'Desk', 'Edit'); await until('open again', () => a.p.inside('Desk', () => document.activeElement.tagName === 'TEXTAREA')); await a.p.type('no no no'); await sleep(200); await b.p.run(() => app.space.set({ 'card:1': { seen: 1 } })); await sleep(200); await press(a, 'Desk', 'Cancel'); await sleep(500);
    assert.deepEqual([await shows(a), await shows(b), await field(a, 'card:1', 'text')], Array(3).fill('Please bring bread and jam'));
  });
});
await part('title', async () => {
  await a.p.run(() => app.space.set({ 'doc:a': { title: 'Review', done: false } })); await make('Title'); const inn = (v, run, ...x) => v.p.inside('Title', run, ...x), shown = (v) => inn(v, () => document.querySelector('#t').value), press = async (v, id) => v.p.click(...(await v.p.find('Title', id))), row = (v) => v.p.run(() => { const { title, done } = app.space.state.get('doc:a'); return [title, done]; }); await until('there', async () => (await shown(b)) === 'Review');
  const write = async (v, text) => { await press(v, '#t'); await inn(v, () => document.querySelector('#t').select()); await v.p.type(text); }, away = async (v) => { await inn(v, () => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; }); await sleep(500); };
  await check('what a button saves is one change: going to another tab sends nothing that was not saved, and one step back takes back all of it', async () => {
    for (const id of ['#save', '#late']) {
      await write(a, 'Published'); await press(a, '#c'); await press(a, id); await until('Bo has it', async () => (await row(b)).join() === 'Published,true'); await write(a, 'Draft'); await away(a); assert.deepEqual(await row(a), ['Published', true]); await press(a, '#cancel'); assert.equal(await shown(a), 'Published');
      await a.p.run(() => app.canvas.undo()); await until('taken back', async () => (await row(b)).join() === 'Review,false').catch(async (e) => { throw Error(`${e.message} ${id}: ${await row(a)}`); }); await until('shown', async () => { await press(a, '#cancel'); await press(b, '#cancel'); return (await shown(a)) === 'Review' && (await shown(b)) === 'Review'; });
    }
  });
  await check('and what somebody else saved or typed there in the meantime stays', async () => {
    await inn(a, () => document.activeElement.blur()); await press(a, '#t'); await a.p.key('End'); await a.p.type(' at noon'); await b.p.run(() => app.space.type('doc:a', 'title', 'Old Review', { was: 'Review' })); await until('Ana sees it', async () => (await shown(a)) === 'Old Review at noon'); await press(a, '#save'); await until('both have both', async () => (await row(a))[0] === 'Old Review at noon' && (await row(b))[0] === 'Old Review at noon');
    // Not known to the tool yet when it saves: the letters are on their way from the canvas to the tool
    await press(a, '#t'); await a.p.key('End'); await a.p.type(', in the hall'); await a.p.run(() => { const f = [...app.canvas.frames.values()].find((x) => x.name === 'Title'), tell = f.tell.bind(f); f.tell = () => {}; setTimeout(() => { f.tell = tell; }, 400); }); await a.p.run(() => app.space.type('doc:a', 'title', 'The Old Review at noon', { was: 'Old Review at noon' })); await press(a, '#save'); await until('nothing is lost', async () => (await row(b))[0] === 'The Old Review at noon, in the hall').catch(async (e) => { throw Error(`${e.message}: ${await row(a)}`); }); await until('also in the box', async () => (await shown(a)) === 'The Old Review at noon, in the hall');
  });
  await check('what a tool writes in one go is one change, however many lines it takes; and one write that is turned away takes none of the others with it', async () => {
    const code = `<button id="one">One</button><button id="odd">Odd</button><script>const go = (odd) => { space.set('go:a', { n: 1 }); if (odd) space.set('_go:x', { n: 1 }); space.remove('go:old'); space.set('go:b', { n: 2 }); space.set('go:a', { m: 3 }); }; one.onclick = () => go(false); odd.onclick = () => go(true);</script>`, mine = () => a.p.run(() => app.space.history.order().filter((e) => e.why === 'Go').length), all = () => a.p.run(() => app.space.state.list('go').map(({ id, n, m }) => [id, n, m ?? null])), old = () => a.p.run(() => app.space.set({ 'go:old': { n: 0 }, 'go:a': { $gone: true }, 'go:b': { $gone: true } }));
    await old(); await a.p.run((code) => app.space.set({ '_piece:go': { name: 'Go', code, x: 0, y: 6000, w: 320, h: 200 } }), code); await until('it runs', () => a.p.run(() => !!app.canvas.frames.get('_piece:go')?.seen)); await a.p.run(() => app.canvas.fit(false, '_piece:go')); await a.still(); const want = [['go:a', 1, 3], ['go:b', 2, null]], sorted = async () => (await all()).sort((x, y) => (x[0] < y[0] ? -1 : 1));
    await a.p.click(...(await a.p.find('Go', '#one'))); await until('all of it is there', async () => (await all()).length === 2); assert.deepEqual(await sorted(), want); await sleep(450); assert.equal(await mine(), 1);
    await old(); await a.p.click(...(await a.p.find('Go', '#odd'))); await until('and with an odd one among them', async () => (await all()).length === 2); await sleep(450); assert.deepEqual(await sorted(), want); assert.deepEqual(await a.p.run(() => app.space.state.list('_go')), []); await a.p.run(() => app.space.set({ '_piece:go': { $gone: true } })); await until('it is gone', () => a.p.run(() => !app.canvas.frames.has('_piece:go'))); await a.p.run(() => app.canvas.fit(false)); /* what is made next is made where one looks */
  });
});
await part('fresh', async () => {
  await make('Fresh'); await check('what is typed the moment a record is made is not taken away by the record itself, which is saved a little later', async () => {
    await a.p.click(...(await a.p.find('Fresh', 'button'))); await until('the box', () => a.p.inside('Fresh', () => document.activeElement.tagName === 'TEXTAREA')); await a.p.type('H'); await a.p.type('i'); await until('Bo has it', () => b.p.run(() => app.space.state.list('jot')[0]?.text === 'Hi'), 4000).catch(async (e) => { throw Error(`${e.message}: ${JSON.stringify(await a.p.run(() => app.space.state.list('jot')))}`); }); await sleep(500); assert.equal(await a.p.run(() => app.space.state.list('jot')[0].text), 'Hi');
  });
});
await part('care', async () => {
  await a.p.run(() => app.space.set({ 'verse:1': { one: 'up\ndown', two: 'left\r\nright' } })); await make('Lines'); await until('there', async () => (await val(b, 'Lines')) === 'left\nright'); const line = (v) => v.p.inside('Lines', () => document.querySelector('input').value);
  await check('a box that cannot show a line break does not take it out of the text, not when it opens and not when someone types', async () => {
    await sleep(600); assert.deepEqual([await field(a, 'verse:1', 'one'), await field(a, 'verse:1', 'two')], ['up\ndown', 'left\r\nright']); assert.equal(await line(a), 'updown'); await a.p.click(...(await a.p.find('Lines', 'input'))); await a.p.inside('Lines', () => document.querySelector('input').setSelectionRange(6, 6)); await slow(a, ' and out'); await put(b, 'Lines', 0); await slow(b, 'far ');
    await until('both', async () => (await field(a, 'verse:1', 'one')) === 'up\ndown and out' && (await field(a, 'verse:1', 'two')) === 'far left\r\nright').catch(async (e) => { throw Error(e.message + JSON.stringify([await field(a, 'verse:1', 'one'), await field(a, 'verse:1', 'two')])); }); await until('and in the boxes', async () => (await line(b)) === 'updown and out' && (await val(a, 'Lines')) === 'far left\nright');
  });
  await check('a letter that takes several keys is left alone until it is there, whatever comes in meanwhile', async () => {
    await put(a, 'Lines', -1); for (const x of ['k', 'か', 'かん']) { await a.p.compose(x); await sleep(40); } await put(b, 'Lines', 0); await slow(b, 'so '); await sleep(700); assert.equal(await val(a, 'Lines'), 'far left\nrightかん', 'nothing moves under their hands'); assert.equal(await field(b, 'verse:1', 'two'), 'so far left\r\nright', 'and nothing half done goes out');
    await a.p.type('漢'); await until('both', async () => (await val(a, 'Lines')) === 'so far left\nright漢' && (await val(b, 'Lines')) === 'so far left\nright漢').catch(async (e) => { throw Error(e.message + JSON.stringify([await val(a, 'Lines'), await val(b, 'Lines'), await field(a, 'verse:1', 'two')])); }); assert.equal((await caret(a, 'Lines'))[1], 'so far left\nright漢');
  });
  await check('with somebody there who is busy elsewhere, what I type reaches them all the same, but in fewer changes than when we are both in that text', async () => {
    const text = 'Bring the big tent, two ropes and a good lamp for the evening. ', run = async () => { const n = () => a.p.run(() => app.space.history.log.size); await put(a, 'Lines', 0); await a.p.type('x'); await sleep(1100); const was = await n(); for (const c of text) { await a.p.type(c); await sleep(45); } await until('Bo has it', async () => (await field(b, 'verse:1', 'two')).startsWith('x' + text), 3000); return (await n()) - was; };
    await b.p.run(() => app.canvas.root.querySelector('#stage').focus()); await b.p.click(20, 400); await until('Bo is out of the box', () => a.p.run(() => ![...app.canvas.carets.values()].length)); const apart = await run(); await put(b, 'Lines', -1); await until('Bo is in it', () => a.p.run(() => app.canvas.carets.size > 0)); const both = await run(); assert(apart <= 8, `${apart} changes for ${text.length} letters`); assert(both > apart, `${both} when both are in it`); return `${apart} changes, and ${both} with both in the text`;
  });
  await check('someone alone does not fill the history with every letter, and nothing is lost when they stop', async () => {
    await b.c.kill(); await until('alone', () => a.p.run(() => !app.canvas.company())); const n = () => a.p.run(() => app.space.history.log.size), text = 'The quick brown fox jumps over the lazy dog, and the dog does not mind at all. '; await put(a, 'Lines', 0); await a.p.type('x'); await sleep(1200); const was = await n(); for (const c of text) { await a.p.type(c); await sleep(60); } const now = await n() - was; await until('all of it', async () => (await field(a, 'verse:1', 'two')).startsWith('x' + text)); assert(now <= 2, `${now} changes in five seconds of typing`); return `${(await n()) - was} changes for ${text.length} letters`;
  });
});
await Promise.all([a.end(), b.end().catch(() => {})]); model.close(); done();
