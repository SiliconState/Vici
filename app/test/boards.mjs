// Cards, choices and a shared clock, in the frames people use.
import assert from 'node:assert/strict';
import { MOUSE, sleep, until } from './chrome.mjs'; import { check, done } from './check.mjs'; import { here, visit } from './visit.mjs';
const size = { size: [1280, 800], width: 1280, height: 800 }, a = await visit('boards', { ...size, flags: [MOUSE] }), { p } = a;
const set = (v) => p.run((v) => app.space.set(v), v), get = (id) => p.run((id) => app.space.state.get(id), id);
const add = async (name) => { await p.run((n) => { app.sheet.toggle(true); [...document.querySelectorAll('#sheet [data-part=ready] button')].find((b) => b.textContent === n).click(); }, name); await until(name, () => a.piece(name)); await p.run(() => app.sheet.toggle(false)); await a.still(); };
const board = (f, ...args) => p.inside('Board', f, ...args), decide = (f, ...args) => p.inside('Decide', f, ...args);
const tasks = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['task:t' + i, { title: 'Card ' + i, state: 'idea', rank: i }]));
const clear = (kind) => p.run((k) => app.space.set(Object.fromEntries(app.space.state.list(k).map(({ id }) => [id, { $gone: true }]))), kind);
const click = async (x, name, selector, text) => x.p.click(...await x.p.find(name, selector, text));
const fit = async (x, name) => { await x.p.run((n) => app.canvas.fit(false, app.canvas.pieces().find((p) => p.name === n).id), name); await x.still(); };
const keys = async (...names) => { for (const k of names) await p.key(k); };
const same = ({ $edited, ...r }) => r;
await a.still(); await clear('task'); await set({ 'task:ice': { title: 'Buy ice', state: 'idea', rank: 2, detail: { where: 'corner shop' } } });
for (const w of [1020, 340]) {
  await set({ '_piece:board': { w } }); await until('width', () => board((w) => innerWidth === w, w)); await a.still();
  for (const finger of [false, true]) await check(`${finger ? 'finger' : 'mouse'} takes and passes a one-line card at the centre and edges, ${w}px`, async () => {
    const [cx, cy] = await p.find('Board', '.task .who');
    const [width, height, name] = await board(() => { const b = document.querySelector('.who'); return [b.offsetWidth, b.offsetHeight, b.tagName]; });
    const scale = await p.run(() => app.canvas.cam.k);
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) {
      const x = cx + dx * (width / 2 - 2) * scale, y = cy + dy * (height / 2 - 2) * scale, had = (await get('task:ice'))?.who;
      if (finger) { await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
      else await p.click(x, y);
      await until(`assigned at ${dx},${dy}`, async () => (await get('task:ice'))?.who === (had ? '' : 'Ana'), 1600);
      await until('spoken label', () => board((label) => document.querySelector('.who').ariaLabel === label, had ? 'Take it' : 'Ana has it. Pass it on'), 1000);
    }
    assert.equal(name, 'BUTTON');
  });
}
const rename = (x, name) => x.p.run((n) => app.sheet.rename(n), name);
await check('whoever goes by another name keeps their cards, and a board from before can still pass one on', async () => {
  const says = () => board(() => document.querySelector('.who').ariaLabel), shown = () => board(() => document.querySelectorAll('.task').length), colour = () => board(() => document.querySelector('.who').style.getPropertyValue('--person'));
  assert(!(await get('task:ice')).who); await click(a, 'Board', '.who'); await until('hers', async () => (await says()) === 'Ana has it. Pass it on'); await rename(a, 'Anna Berg'); await until('under the name she has now', async () => (await says()) === 'Anna Berg has it. Pass it on');
  assert.equal((await get('task:ice')).who, 'Ana', 'nothing was written for that'); assert.equal(await colour(), await p.run(() => app.canvas.meFor().color)); await click(a, 'Board', '#mine'); await until('only hers', () => board(() => document.querySelector('#mine').ariaPressed === 'true')); await sleep(250); assert.equal(await shown(), 1); await click(a, 'Board', '#mine');
  await set({ 'task:ice': { who: 'Bo' } }); await until('whoever is written there now', async () => (await says()) === 'Bo has it. Pass it on'); await click(a, 'Board', '.who'); await until('hers again', async () => (await says()) === 'Anna Berg has it. Pass it on');
  await rename(a, 'Ana'); await until('and under the first name', async () => (await says()) === 'Ana has it. Pass it on'); await click(a, 'Board', '.who'); await until('nobody’s', async () => (await says()) === 'Take it'); await until('also in the canvas', async () => (await get('task:ice')).who === ''); assert.equal((await get('task:ice')).person, undefined);
});
await check('the card menu by keyboard: arrows, Tab, Escape, rename, move and return focus', async () => {
  const active = () => board(() => document.activeElement.textContent);
  await board(() => document.querySelector('.who').focus()); await keys('Tab', 'Enter'); assert.equal(await active(), 'Rename');
  await keys('ArrowDown'); assert.equal(await active(), 'Move to Next'); await keys('Tab'); assert.equal(await active(), 'Move to Doing');
  await keys('Escape'); assert.equal(await active(), '⋯'); await keys('Enter', 'Enter'); await p.type('Buy more ice'); await keys('Enter');
  await until('renamed', async () => (await get('task:ice')).title === 'Buy more ice');
  await keys('Enter', 'ArrowDown', 'Enter'); await until('moved', () => board(() => document.activeElement.closest('.col')?.dataset.state === 'next')); await until('also in the canvas', async () => (await get('task:ice')).state === 'next');
  assert.equal(await active(), '⋯');
});
await check('a rename keeps its field, focus, caret and scroll while someone else changes the board', async () => {
  await p.click(...await p.find('Board', '.task b'), 2); await p.type('A draft');
  const left = await board(() => { const field = globalThis.field = document.querySelector('.task input'); field.setSelectionRange(2, 5); return document.querySelector('#cols').scrollLeft; });
  await set({ 'task:ice': { note: 'A large bag', who: 'Ana' } }); await until('new owner', () => board(() => document.querySelector('.who').ariaLabel.includes('Ana')));
  assert.deepEqual(await board(() => [field === document.activeElement, field.value, field.selectionStart, field.selectionEnd, document.querySelector('#cols').scrollLeft]), [true, 'A draft', 2, 5, left]); await keys('Escape');
});
await check('Remove and Undo restore the same card, including its author, age and extra fields', async () => {
  const was = await get('task:ice'); await click(a, 'Board', '.more'); await click(a, 'Board', '#menu button', 'Remove');
  await until('removed', async () => !(await get(was.id))); assert.match(await a.seen('Board'), /Removed "Buy more ice"\./);
  await click(a, 'Board', '#notice button'); await until('revived', () => get(was.id)); assert.deepEqual(same(await get(was.id)), same(was));
});
await check('examples do not count, and clear together without touching our cards', async () => {
  await set({ 'task:g': { guide: true, state: 'done', title: 'Example' }, 'task:h': { guide: true, state: 'next', title: 'Example two' } });
  await until('examples', () => board(() => document.querySelectorAll('.task').length === 3)); assert.match(await a.seen('Board'), /0 of 1 done/);
  await click(a, 'Board', '#clear'); await until('ours alone', () => p.run(() => app.space.state.list('task').length === 1)); assert.equal((await get('task:ice')).who, 'Ana');
  await until('the button goes too', () => board(() => document.querySelector('#clear').hidden)); await click(a, 'Board', '#notice button'); await until('both back', () => p.run(() => app.space.state.list('task').length === 3));
});
await check('an example that is given other words is one of ours: it counts, and stays when the examples are cleared; one that is only moved does not', async () => {
  const wide = async (w) => { await set({ '_piece:board': { w } }); await until('width', () => board((w) => innerWidth === w, w)); await fit(a, 'Board'); }; await wide(1020); await sleep(350); await p.click(...await p.find('Board', '[data-record="task:g"] b'), 2); await p.type('Call the plumber'); await keys('Enter'); await until('renamed', async () => (await get('task:g')).title === 'Call the plumber'); await until('it counts', async () => /1 of 2 done/.test(await a.seen('Board')));
  await click(a, 'Board', '[data-record="task:h"] .more'); await click(a, 'Board', '#menu button', 'Move to Doing'); await until('moved', async () => (await get('task:h')).state === 'doing'); await sleep(250);
  await click(a, 'Board', '#clear'); await until('one gone', () => p.run(() => app.space.state.list('task').length === 2)); assert.deepEqual(await p.run(() => app.space.state.list('task').map((t) => t.title).sort()), ['Buy more ice', 'Call the plumber']); await set({ 'task:g': { $gone: true } }); await wide(340); await until('ours alone', () => board(() => document.querySelectorAll('.task').length === 1));
});
await check('assigning an example makes it real before Clear examples', async () => {
  await set({ 'task:own': { guide: true, state: 'next', title: 'Owned' }, 'task:spare': { guide: true, state: 'next', title: 'Spare' } });
  await until('assigned card drawn', () => board(() => !!document.querySelector('[data-record="task:own"] .who')));
  await board(() => document.querySelector('[data-record="task:own"] .who').click());
  await until('claimed', async () => (await get('task:own')).guide === false);
  await board(() => document.querySelector('#clear').click());
  await until('other gone', async () => !await get('task:spare'));
  assert.equal((await get('task:own')).who, 'Ana');
  await set({ 'task:own': { $gone: true } });
});
await check('copy includes columns, owners and cards, and a refusal is visible', async () => {
  await board(() => navigator.clipboard.writeText = async (t) => { globalThis.message = t; }); await click(a, 'Board', '#copy');
  assert.match(await board(() => message), /Ideas[\s\S]*Next[\s\S]*Buy more ice \(Ana\)[\s\S]*Doing[\s\S]*Done/);
  await board(() => navigator.clipboard.writeText = async () => { throw Error('No'); }); await click(a, 'Board', '#copy'); assert.match(await a.seen('Board'), /Could not copy/);
});
await clear('task'); await set({ '_piece:board': { w: 1020 }, ...tasks(200) }); await until('200 cards', () => board(() => document.querySelectorAll('.task').length === 200)); await sleep(300);
await check('the menu stays inside the lower edge, leaves Take clear and closes on a click away', async () => {
  await board(() => { const list = document.querySelector('.list'); list.scrollTop = list.scrollHeight; }); await sleep(120);
  const selector = '[data-record="task:t199"] .more'; await click(a, 'Board', selector);
  assert(await board(() => {
    const r = document.querySelector('#menu').getBoundingClientRect();
    return r.width && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && [...document.querySelectorAll('.who')].every((b) => {
      const t = b.getBoundingClientRect(); return t.right <= r.left || t.left >= r.right || t.bottom <= r.top || t.top >= r.bottom;
    });
  }));
  await click(a, 'Board', 'header small'); assert(await board((s) => document.querySelector('#menu').hidden && document.querySelector(s) === document.activeElement, selector));
  await board(() => { document.querySelector('.list').scrollTop = 0; });
});
// Time from the first change at the host until a frame with the answer laid out. A burst is twenty separate changes.
const timed = async (tool, writes, selector, limit) => {
  const start = await p.run(async (writes) => { const t = performance.timeOrigin + performance.now(); await Promise.all(writes.map((v) => app.space.set(v))); return t; }, writes);
  const ms = await tool((s, t) => new Promise((resolve) => { const see = () => document.querySelector(s)?.getClientRects().length ? resolve(Math.round(performance.timeOrigin + performance.now() - t)) : requestAnimationFrame(see); see(); }), selector, start);
  assert(ms < limit, `${ms} ms, expected less than ${limit}`); return ms + ' ms';
};
await check('no animation on the first draw; a change keeps all the cards and animates at most 30', async () => {
  const code = await p.run(() => app.canvas.frames.get('_piece:board').code);
  const probe = '<script>window.moves = []; const animate = Element.prototype.animate; Element.prototype.animate = function(...a) { moves.push(this); return animate.apply(this, a); };</script>';
  await set({ '_piece:board': { code: probe + code } }); await until('instrumented', () => board(() => !!window.moves && document.querySelectorAll('.task').length === 200));
  assert.equal(await board(() => { globalThis.was = [...document.querySelectorAll('.task')]; return moves.length; }), 0);
  await set({ 'task:t199': { rank: -1 } }); await until('last first', () => board(() => document.querySelector('.task').dataset.record === 'task:t199'));
  assert(await board(() => was.every((c) => c.isConnected) && moves.length <= 30));
  await set({ '_piece:board': { code }, 'task:t199': { rank: 199 } }); await until('ordinary board', () => board(() => !window.moves && document.querySelectorAll('.task').length === 200)); await sleep(250);
});
await check('one card among 200 moves within 150 ms', async () => timed(board, [{ 'task:t0': { state: 'next' } }], '[data-state=next] [data-record="task:t0"]', 150));
await check('twenty more arrive within 500 ms', async () => timed(board, Array.from({ length: 20 }, (_, i) => ({ ['task:b' + i]: { title: 'Another ' + i, state: 'idea', rank: -i - 1 } })), '[data-record="task:b19"]', 500));
await clear('task'); await add('Decide'); await decide(() => document.readyState);
const options = Object.fromEntries(Array.from({ length: 500 }, (_, i) => ['opt:o' + i, { text: 'Choice ' + i }]));
await check('Decide draws 500 options with the last two first within 1500 ms', async () => timed(decide, [options, { 'vote:Ana': { order: ['opt:o499', 'opt:o498'], round: 1, by: 'Ana' } }], '#list [data-record="opt:o499"]:first-child + [data-record="opt:o498"]:nth-last-child(499)', 1500));
await clear('opt'); await clear('vote'); await fit(a, 'Decide');
const first = () => decide(() => document.querySelector('.opt b')?.textContent), ballot = () => decide(() => space.list('vote').find((v) => v.round === (space.get('poll:main')?.round || 1)));
await set({ 'poll:main': { title: 'Lunch?', round: 1 }, 'opt:soup': { text: 'Soup' }, 'opt:pie': { text: 'Pie', detail: 'Apple' } });
await until('lunch', async () => await first() === 'Soup');
await check('arrows and dragging arrange a private order until Cast, then update the vote', async () => {
  await click(a, 'Decide', '.opt:first-child .acts button', '↓'); await until('pie first', async () => await first() === 'Pie'); assert(!await ballot()); await sleep(250);
  await p.drag(await p.find('Decide', '.opt b', 'Pie'), await p.find('Decide', '.opt:last-child .acts', '↑').then(([x, y]) => [x, y + 16]));
  await until('soup first', async () => await first() === 'Soup'); assert(!await ballot());
  await click(a, 'Decide', '#cast'); await until('cast', async () => (await ballot())?.order[0] === 'opt:soup' && (await a.seen('Decide')).includes('updates your vote'));
  await click(a, 'Decide', '.opt:first-child .acts button', '↓'); await until('updated', async () => (await ballot())?.order[0] === 'opt:pie');
  await until('options settled', () => decide(() => document.querySelector('.opt b').textContent === 'Pie' && !document.querySelector('#list').getAnimations({ subtree: true }).length));
});
await check('Remove is clear of Down; Undo brings the option back into the vote', async () => {
  const was = await get('opt:pie'); assert(await decide(() => { const b = document.querySelector('.rm'); return b.getBoundingClientRect().left - b.previousElementSibling.getBoundingClientRect().right > 10; }));
  await click(a, 'Decide', '[data-record="opt:pie"] .rm'); await until('removed', async () => !(await get('opt:pie')));
  await click(a, 'Decide', '#notice button'); await until('back', async () => await first() === 'Pie'); assert.deepEqual(same(await get('opt:pie')), same(was));
});
await check('Vote again keeps the question and options but starts a fresh round', async () => {
  await click(a, 'Decide', '#again'); await until('round two', async () => (await get('poll:main')).round === 2);
  await until('ready for another vote', () => decide(() => !document.querySelector('#cast').hidden));
  assert.equal(await ballot(), undefined); assert.equal((await get('poll:main')).title, 'Lunch?'); assert.equal(await decide(() => document.querySelectorAll('.opt').length), 2);
  await click(a, 'Decide', '#cast'); await until('round two cast', async () => (await ballot())?.round === 2 && (await a.seen('Decide')).includes('Winner: Pie'));
  assert.deepEqual(await p.run(() => app.space.state.list('vote').map((v) => [v.id, v.round])), [['vote:Ana', 2]], 'in the one place where a version before 0.0.7 keeps her vote too');
});
await check('whoever votes with an older version as well has one ballot, and so has whoever has two for another reason: the last one counts', async () => {
  const shows = () => decide(() => [document.querySelector('#resSub').textContent, document.querySelector('#resTtl').textContent, ...[...document.querySelectorAll('#bars .res-top span')].map((e) => e.textContent)]); await set({ 'vote:Ana': { order: ['opt:soup', 'opt:pie'], round: 2, by: 'Ana' } }); await until('hers', async () => (await shows())[1] === 'Winner: Soup'); assert.equal(await first(), 'Soup');
  await sleep(20); await set({ 'vote:another': { order: ['opt:pie', 'opt:soup'], round: 2, by: 'Ana', person: await p.run(() => app.space.me.pub) } }); await until('the later one', async () => (await shows())[1] === 'Winner: Pie'); assert.deepEqual(await shows(), ['1 of 1 voted', 'Winner: Pie', '1 pt', '0 pts']); await set({ 'vote:another': { $gone: true }, 'vote:Ana': { order: ['opt:pie', 'opt:soup'] } }); await until('as before', async () => (await shows())[1] === 'Winner: Pie');
});
await check('copy the result, start a new question, read the old answer and undo in one step', async () => {
  await decide(() => navigator.clipboard.writeText = async (t) => { globalThis.message = t; }); await click(a, 'Decide', '#copy');
  assert.match(await decide(() => message), /Lunch\?\nWinner: Pie\n1. Pie — 1 pt\n2. Soup — 0 pts/);
  await sleep(350); const was = await ballot(); await click(a, 'Decide', '#new'); await until('new question', async () => (await get('poll:main')).first === 3);
  assert.deepEqual(await p.run(() => ['opt', 'vote'].map((k) => app.space.state.list(k).length)), [0, 0], 'versions before 0.0.7 show every option there is'); await set({ 'opt:bike': { text: 'Bike', round: 3 } }); await until('one from there is shown here', async () => (await first()) === 'Bike'); assert.equal(await decide(() => document.querySelector('#rd').textContent), 'Round 1'); await p.run(() => app.space.undo());
  await until('empty', () => decide(() => document.querySelector('#ttl').value === '' && !document.querySelector('.opt')));
  await click(a, 'Decide', '#history summary'); assert.match(await a.seen('Decide'), /decided earlier[\s\S]*Lunch\?[\s\S]*Winner: Pie/i);
  await p.run(() => app.space.undo()); await until('old question', () => decide(() => document.querySelector('#ttl').value === 'Lunch?' && document.querySelectorAll('.opt').length === 2));
  assert.deepEqual(same(await ballot()), same(was)); assert.equal(await decide(() => space.list('decision').length), 0);
});
await add('Timer');
const link = await p.run(() => app.space.invite({ role: 'member' })), b = await visit('clock', { url: here(link, a.home), who: 'Bo', ...size }), both = [a, b];
await until('Bo sees the timer', () => b.piece('Timer')); await Promise.all(both.map((x) => fit(x, 'Timer')));
const timer = (x, f) => x.p.inside('Timer', f), times = () => Promise.all(both.map((x) => timer(x, () => document.querySelector('#time').textContent.split(':').reduce((n, s) => n * 60 + +s, 0))));
const state = (s) => until(s, async () => (await Promise.all(both.map((x) => timer(x, () => document.querySelector('#status').textContent)))).every((t) => t === s));
const watchSound = (x) => timer(x, () => { globalThis.rings = 0; const start = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (...args) { rings++; return start.apply(this, args); }; });
await check('two clocks agree within a second, with no writes while they run', async () => {
  await click(a, 'Timer', '#lengths button'); await until('one minute', async () => (await times()).every((s) => s === 60));
  const spots = await Promise.all(both.map((x) => x.p.find('Timer', '#start'))); await Promise.all(both.map((x, i) => x.p.click(...spots[i]))); await state('Running'); await sleep(500);
  const saved = await get('timer:main'); await sleep(2200); const [x, y] = await times();
  assert(x > 54 && x < 60 && Math.abs(x - y) <= 1); assert.deepEqual(await get('timer:main'), saved);
});
await check('whoever presses Start a blink after somebody else has done so does not stop it, and whoever presses later does', async () => {
  await click(a, 'Timer', '#reset'); await state('Ready'); await sleep(1100); const late = timer(b, () => new Promise((ok) => { const s = document.querySelector('#start'), o = new MutationObserver(() => { if (s.textContent !== 'Pause') return; o.disconnect(); setTimeout(() => { s.click(); ok(s.textContent); }, 80); }); o.observe(s, { childList: true, characterData: true, subtree: true }); }));
  await click(a, 'Timer', '#start'); assert.equal(await late, 'Pause'); await sleep(500); await state('Running'); await click(b, 'Timer', '#start'); await state('Paused'); await click(b, 'Timer', '#start'); await state('Running');
});
await check('one person pauses and the other adds a minute; reset returns to the chosen length', async () => {
  await click(a, 'Timer', '#more'); await until('extended while running', async () => (await times()).every((s) => s > 110 && s <= 120));
  await click(b, 'Timer', '#start'); await state('Paused'); const [left] = await times(); await sleep(1200); assert.deepEqual(await times(), [left, left]);
  await click(a, 'Timer', '#more'); await until('one minute more', async () => (await times()).every((s) => s === left + 60));
  await click(b, 'Timer', '#start'); await state('Running'); await click(a, 'Timer', '#reset'); await state('Ready'); assert.deepEqual(await times(), [60, 60]);
});
await check('what is no time starts nothing, for nobody, and a press on a length puts it right', async () => {
  await click(a, 'Timer', '#custom'); await p.type('1:60'); await click(a, 'Timer', '#start'); await sleep(500); assert.deepEqual(await times(), [60, 60]); await state('Ready'); assert.equal((await get('timer:main')).end || 0, 0);
  await click(a, 'Timer', '#lengths button'); await until('a minute stands there', () => timer(a, () => document.querySelector('#custom').value === '1')); await click(a, 'Timer', '#start'); await state('Running'); await click(a, 'Timer', '#reset'); await state('Ready');
});
await check('a click into the minutes marks them, to write over them, also where the cursor comes there only afterwards, as in Safari; the next click goes into them', async () => {
  const marked = () => timer(a, () => { const e = document.querySelector('#custom'); return e.value.slice(e.selectionStart, e.selectionEnd); }), goes = () => timer(a, () => { const e = document.querySelector('#custom'); e.focus(); e.click(); e.setSelectionRange(0, 0); return new Promise((ok) => setTimeout(ok, 30)); });
  await timer(a, () => document.activeElement?.blur()); await goes(); assert.equal(await marked(), '1'); await sleep(900); await goes(); assert.equal(await marked(), ''); await timer(a, () => document.activeElement.blur());
  await p.run(() => { app.sheet.toggle(true); [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === 'Invite someone').click(); [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === 'Create link').click(); }); const link = () => p.run(async () => { const i = [...document.querySelectorAll('#sheet input')].find((i) => i.value.includes('~')); if (!i) return null; i.focus(); i.click(); i.setSelectionRange(0, 0); await new Promise((ok) => setTimeout(ok, 30)); const is = i.value.slice(i.selectionStart, i.selectionEnd) === i.value; i.blur(); return [is]; }); assert.deepEqual(await until('the link', link), [true], 'the link to copy'); await p.run(() => app.sheet.toggle(false));
});
await check('the end sounds once for both, not again on a redraw or reload', async () => {
  await Promise.all(both.map(watchSound)); await click(a, 'Timer', '#custom'); await p.type('0:02'); await p.key('Enter'); await until('two seconds', async () => (await times()).every((s) => s === 2));
  await click(a, 'Timer', '#start'); await state('Running'); await state('Time’s up'); await p.run(() => app.canvas.tellAll('people')); await sleep(1100);
  assert.deepEqual(await times(), [0, 0]); for (const x of both) assert.equal(await timer(x, () => rings), 1);
  await p.afresh(); await until('back', () => p.run(() => globalThis.app?.canvas.frames.size >= 5).catch(() => false)); await state('Time’s up');
  await watchSound(a); await fit(a, 'Timer'); await click(a, 'Timer', '#time'); await p.run(() => app.canvas.tellAll('people')); await sleep(1200); assert.equal(await timer(a, () => rings), 0);
});
await check('a vote of somebody who is away stands under the name they have now', async () => {
  await rename(b, 'Bo Berg'); const id = await b.p.run(() => app.canvas.meFor().id); await until('Ana knows', () => p.run(() => app.space.everyone().some((x) => x.name === 'Bo Berg'))); await b.end(); await until('Bo has gone', () => p.run(() => app.space.everyone().find((x) => x.name === 'Bo Berg')?.there === false), 20_000);
  await p.run((id) => app.space.set({ ['vote:' + id]: { by: 'Bo', person: id, round: +app.space.state.get('poll:main')?.round || 1, order: app.space.state.list('opt').map((o) => o.id) } }), id); await until('it is told', async () => /Bo Berg/.test(await a.seen('Decide'))).catch(async (e) => { throw Error(`${e.message}: ${await a.seen('Decide')}`); });
}, 40_000);
await add('Files');
await check('a viewer sees the time, board and files but cannot edit them', async () => {
  const c = await visit('clock-view', { url: here(await p.run(() => app.space.invite({ role: 'viewer' })), a.home), who: 'Vi', ...size });
  try {
    await until('viewer sees timer', () => c.piece('Timer'));
    await until('time up', () => timer(c, () => document.querySelector('#time').textContent === '00:00'));
    assert(await timer(c, () => [...document.querySelectorAll('button,input')].every((e) => e.disabled)));
    await until('cannot add cards', () => c.p.inside('Board', () => document.querySelector('.add')?.disabled));
    await until('cannot add files', () => c.p.inside('Files', () => document.querySelector('#add')?.disabled));
    await c.p.run(() => app.sheet.toggle(true));
    assert(await c.p.run(() => document.querySelector('#sheet').innerText.includes('Read only.')));
  } finally { await c.end(); }
});
await a.end(); done();
