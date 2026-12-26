// The ready-made tools, each used by two people at once, in two browsers.
import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { sleep, until } from './chrome.mjs'; import { check, done } from './check.mjs'; import { here, visit } from './visit.mjs';
const SHOTS = process.env.SHOTS, a = await visit('ready', { size: [1500, 1000] }); await a.p.run((l) => app.sheet.pair(l), a.home.line); const link = await a.p.run(async () => { await app.sheet.invite(); return [...document.querySelectorAll('#sheet input')].find((i) => i.value.includes('~')).value; });
// Photograph the same tool at its usual width and in a narrow column, in both looks.
const looks = async (name) => {
  if (!SHOTS) return;
  if (name !== 'Board') await Promise.all(both.map((x) => x.p.move(50, 350)));
  const { id, w } = await a.piece(name);
  const look = (label) => a.p.run((l) => { app.sheet.toggle(true); [...document.querySelectorAll('#sheet [data-part=look] button')].find((b) => b.textContent === l).click(); app.sheet.toggle(false); }, label);
  for (const label of ['Light', 'Dark']) {
    await look(label);
    for (const width of [w, 340]) {
      await a.p.run((id, width) => app.space.set({ [id]: { w: width } }), id, width); await a.still(); await a.p.run((id) => app.canvas.fit(false, id), id); await sleep(350);
      await a.shot(`r-${name.toLowerCase()}-${label.toLowerCase()}-${width}`);
    }
  }
  await look('Light'); await a.p.run((id, w) => app.space.set({ [id]: { w } }), id, w);
};
if (SHOTS) await a.p.run(() => app.space.set({ 'task:first-0': { guide: true }, 'task:first-1': { who: 'Ana' } }));
await looks('Board');
await a.p.run(() => app.space.set({ '_piece:board': { $gone: true } })); await until('kept at home', () => a.p.run(() => [...app.net.homes.values()].some((h) => h.saved)));
await check('they are one click away, and need no model', async () => { await a.p.run(() => app.sheet.toggle(true)); for (const n of ['Whiteboard', 'Notes', 'Decide', 'Timer', 'Jam', 'Duel', 'Deep zoom']) { await a.p.run((n) => [...document.querySelectorAll('#sheet [data-part=ready] button')].find((b) => b.textContent === n).click(), n); await until(n, () => a.piece(n)); } const all = await a.p.run(() => app.canvas.pieces().filter((p) => !p.dock)), hit = (x, y) => x !== y && x.x < y.x + y.w && y.x < x.x + x.w && x.y < y.y + y.h && y.y < x.y + x.h; assert(!all.some((x) => all.some((y) => hit(x, y))), 'none lies on another'); });
const b = await visit('ready-bo', { url: link.replace(/\/\/[\d.]+/, '//localhost'), who: 'Bo', size: [1500, 1000] }), both = [a, b], view = (n) => Promise.all(both.map(async (x) => { await x.p.run((n) => { app.sheet.toggle(false); app.canvas.fit(false, app.canvas.pieces().find((p) => p.name === n).id); }, n); await sleep(250); await x.still(); })), shot = (n) => SHOTS && a.p.shot(path.join(SHOTS, n + '.png'));
for (const x of both) await until('every tool runs for both', () => x.p.run(() => app.canvas.pieces().every((q) => app.canvas.frames.get(q.id)?.seen)), 60_000); // on a busy computer that takes longer than any one check may
const click = async (x, n, sel, text) => x.p.click(...(await x.p.find(n, sel, text)));
await check('whiteboard: what one draws and notes, the other sees', async () => { await view('Whiteboard'); await b.p.drag(await b.p.find('Whiteboard', '#emp div'), [700, 380], 14); await until('a stroke in both', async () => (await Promise.all(both.map((x) => x.p.run(() => app.space.state.list('stroke').length || [...app.space.state.kinds()].filter(([k]) => !app.canvas.hidden(k)).length)))).every(Boolean)); await click(a, 'Whiteboard', '#an'); await sleep(150); await a.p.type('Hello Bo'); await until('Bo reads it', () => b.p.inside('Whiteboard', () => [...document.querySelectorAll('textarea')].some((t) => t.value.includes('Hello Bo')))); await shot('r-whiteboard'); });
await check('whiteboard: named controls and a line from the keyboard', async () => {
  assert(await a.p.inside('Whiteboard', () => [...document.querySelectorAll('button:not([hidden]), textarea, canvas')].every((e) => e.ariaLabel || e.textContent.trim() && !/×/.test(e.textContent))));
  const n = await b.p.inside('Whiteboard', () => space.list('stroke').length); await a.p.inside('Whiteboard', () => document.querySelector('#cvs').focus());
  for (const key of ['Enter', 'ArrowRight', 'ArrowUp', 'Enter']) await a.p.key(key); await until('line seen by Bo', () => b.p.inside('Whiteboard', (n) => space.list('stroke').length > n, n));
});
await check('whiteboard: Escape gives up a line that was begun, and with none it leads out of the large view', async () => {
  const { id } = await a.piece('Whiteboard'), large = () => a.p.run(() => app.canvas.large.id ?? null), lines = () => a.p.inside('Whiteboard', () => space.list('stroke').length), n = await lines(); await a.p.run((id) => app.canvas.large.open(id), id); await until('large', async () => (await large()) === id); await sleep(450); await a.p.inside('Whiteboard', () => document.querySelector('#cvs').focus());
  for (const key of ['Enter', 'ArrowRight', 'Escape']) await a.p.key(key); await sleep(250); assert.equal(await large(), id); await a.p.key('Escape'); await until('back on the canvas', async () => (await large()) === null, 3000); assert.equal(await lines(), n);
});
await looks('Whiteboard');
await check('notes: two people write in one page', async () => { await view('Notes'); await click(a, 'Notes', '#newPg2'); await sleep(200); await a.p.type('# Plan'); await a.p.key('Enter'); await sleep(150); await a.p.type('Ana was **here**'); await until('Bo reads it', () => b.p.inside('Notes', () => /Ana was here/.test(document.querySelector('#paras').textContent))).catch(async (e) => { throw Error(e.message + ' ' + JSON.stringify({ kept: await a.p.run(() => app.space.state.list('para')), bo: await b.p.run(() => app.space.state.list('para')), ana: await a.p.inside('Notes', () => document.body.innerText + [...document.querySelectorAll('textarea')].map((t) => `[${t.value}]`)), sees: await b.p.inside('Notes', () => document.body.innerText) }).slice(0, 1500)); }); await click(b, 'Notes', '.view', 'Plan'); await sleep(100); await b.p.type(' for us'); await until('Ana reads it', () => a.p.inside('Notes', () => /Plan for us/.test(document.querySelector('#paras').innerText + [...document.querySelectorAll('textarea')].map((t) => t.value)))); assert.match(await a.p.inside('Notes', () => document.querySelector('#paras').innerText + [...document.querySelectorAll('textarea')].map((t) => t.value)), /here/); await shot('r-notes'); });
await check('notes: if somebody deletes the page whose title one is writing, no other page gets that title, and one has the words back. Nor is another page deleted that nobody asked about', async () => {
  const titles = () => a.p.run(() => app.space.state.list('page').map((x) => x.title).sort()), bo = (v) => b.p.run((v) => app.space.set(v).then(() => null), v), is = (css) => a.p.inside('Notes', (css) => document.querySelector(css).value || document.querySelector(css).textContent, css);
  await bo({ 'page:trip': { title: 'Trip', rank: 1 }, 'page:other': { title: 'Other', rank: 2 } }); await until('Ana has both', () => a.p.inside('Notes', () => document.querySelectorAll('.pg').length === 3)); await click(a, 'Notes', '.pg', 'Trip'); await until('it is open', async () => (await is('#ptitle')) === 'Trip'); await click(a, 'Notes', '#ptitle'); await a.p.key('End'); await a.p.keys(' to Rome');
  await bo({ 'page:trip': { $gone: true } }); await sleep(700); await a.p.keys('!'); await sleep(700); assert.deepEqual([await titles(), await is('#ptitle')], [['', 'Other'], 'Other']); assert.match(await a.p.run(() => document.querySelector('#cards').textContent), /Trip to Rome/);
  await click(a, 'Notes', '#delPg'); assert.equal(await is('#delPg'), 'Sure?'); await bo({ 'page:other': { $gone: true } }); await until('it asks anew', async () => (await is('#delPg')) === 'Delete', 1500); assert.deepEqual(await titles(), ['']); await a.p.run(() => document.querySelectorAll('#cards .note').forEach((n) => n.remove()));
});
await check('decide: two orders make one answer, hidden until both have voted', async () => { await view('Decide'); for (const o of ['Pizza', 'Ramen']) { await click(a, 'Decide', 'input[placeholder^="Add"]'); await a.p.type(o); await a.p.key('Enter'); await sleep(150); } await until('Bo has both', () => b.p.inside('Decide', () => /Pizza[\s\S]*Ramen|Ramen[\s\S]*Pizza/.test(document.body.innerText))).catch(async (e) => { throw Error(e.message + ' ' + JSON.stringify({ ana: await a.p.run(() => [app.space.state.list('opt').map((o) => o.text), app.canvas.cam, app.canvas.focused, document.activeElement?.title || document.activeElement?.tagName, document.hasFocus()]), field: await a.p.inside('Decide', () => [document.querySelector('#addI').value, document.activeElement?.id, document.hasFocus()]), bo: await b.p.run(() => app.space.state.list('opt').map((o) => o.text)), sees: await b.p.inside('Decide', () => document.body.innerText.slice(0, 300)) })); }); await shot('r-decide-1');
  await click(a, 'Decide', '#ttl'); await a.p.type('What’s for lunch?'); await click(a, 'Decide', '#cast');
  await until('one vote', () => b.p.inside('Decide', () => /1 of 2/.test(document.querySelector('#resSub').textContent)));
  assert(!/Ana/.test(await b.p.inside('Decide', () => document.querySelector('#vbar').innerText)));
  await click(b, 'Decide', '#cast'); await until('answer', () => a.p.inside('Decide', () => /Winner: Pizza/.test(document.body.innerText) && /Bo/.test(document.querySelector('#vbar').innerText)));
});
await looks('Decide');
await check('decide: whoever still has the version of 0.0.6 sees the same options and the same result, after a new question too, and nobody has two votes', async () => {
  let was; try { was = execFileSync('git', ['show', 'v0.0.6:./src/pieces/ready/decide.html'], { cwd: path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return 'no history here to look through'; }
  const { id, x: x0, y: y0 } = await a.piece('Decide'), far = y0 + 4000; await a.p.run((code, id, x, y) => app.space.set({ [id]: { y }, '_piece:was': { name: 'Before', code, x: x + 520, y, w: 500, h: 580 } }), `${was.replace(/^<!-- piece: .*\n/, '')}<!-- not renewed -->`, id, x0, far); /* side by side, both in sight: what is out of sight is not drawn */ for (const x of both) await until('it runs', () => x.p.run(() => app.canvas.frames.get('_piece:was')?.seen && app.canvas.frames.get('_piece:was').code.includes('not renewed'))); for (const x of both) { await x.p.run((x, y) => app.canvas.move({ x: 60 - x, y: 60 - y, k: 1 }), x0, far); await x.still(); }
  const score = (x, n) => x.p.inside(n, () => [[...document.querySelectorAll('#bars .res-top')].map((e) => e.innerText.replace(/\s+/g, ' ')), /\d+ of \d+/.exec(document.querySelector('#resSub').textContent)?.[0], document.querySelectorAll('.opt').length]), all = () => Promise.all(both.flatMap((x) => ['Decide', 'Before'].map((n) => score(x, n)))), same = async (what, test) => { let now; await until(what, async () => { now = await all(); return new Set(now.map((s) => JSON.stringify(s))).size === 1 && test(now[0]); }, 6000).catch((e) => { throw Error(`${e.message}: ${JSON.stringify(now)}`); }); };
  const add = async (x, n, o) => { await click(x, n, 'input[placeholder^="Add"]'); await x.p.type(o); await x.p.key('Enter'); };
  await same('both votes are counted in both', ([, s]) => s === '2 of 2'); await click(a, 'Decide', '#new'); await same('the table is clear in both', ([, , n]) => n === 0);
  await add(a, 'Decide', 'By train'); await add(b, 'Before', 'By bus'); await same('both options are in both', ([, , n]) => n === 2);
  await click(b, 'Before', '#cast'); await click(a, 'Decide', '#cast'); await same('two votes', ([, s]) => s === '2 of 2'); // and now Ana votes again, with the other version, for the other one
  await click(a, 'Before', '.opt:first-child .acts button', '↓'); await same('still two votes', ([bars, s]) => s === '2 of 2' && / 1 pt/.test(bars[0]) && / 1 pt/.test(bars[1])); await click(a, 'Decide', '.opt:first-child .acts button', '↓'); await same('and two after the next', ([bars, s]) => s === '2 of 2' && / 2 pts/.test(bars[0]));
  await click(a, 'Decide', '#again'); await same('a new round in both', ([bars, s, n]) => n === 2 && s === '0 of 2' && bars.every((t) => / 0 pts/.test(t))); await a.p.run((id, y) => app.space.set({ '_piece:was': { $gone: true }, [id]: { y } }), id, y0);
});
await check('timer: they share the countdown', async () => {
  await view('Timer'); await click(a, 'Timer', '#start'); await until('running for Bo', () => b.p.inside('Timer', () => document.querySelector('#start').textContent === 'Pause'));
  await sleep(1100); assert.match(await b.seen('Timer'), /04:5\d/); await click(b, 'Timer', '#start'); await until('paused for Ana', () => a.p.inside('Timer', () => document.querySelector('#status').textContent === 'Paused'));
});
await looks('Timer');
await check('a running Timer sees role changes before its people callback, without a reload', async () => {
  const pub = await b.p.run(() => app.space.me.pub);
  const change = async (role) => {
    await a.p.run((pub, role) => app.space.turn({ role: { [pub]: role } }), pub, role);
    await until(`Bo is a ${role}`, () => b.p.run((role) => app.space.role === role, role));
    await until(`Timer updates for ${role}`, () => b.p.inside('Timer', (role) =>
      space.me.role === role && document.querySelector('#start').disabled === (role === 'viewer'), role), 2000);
    await until(`Bar updates for ${role}`, () => b.p.inside('Bar', (role) =>
      document.querySelector('#who input').disabled === (role === 'viewer'), role), 2000);
  };
  try { await change('viewer'); } finally { await change('member'); }
});
await check('jam: a beat one taps in plays for both', async () => {
  await view('Jam'); await click(a, 'Jam', '#sd');
  await until('the pattern at Bo’s', () => b.p.inside('Jam', () => document.querySelector('[aria-label="Kick, step 1"]').ariaPressed === 'true'));
  const playback = (state, button) => until(`both show ${state} and offer ${button}`, async () => (await Promise.all(both.map((x) => x.p.inside('Jam', (s, b) => document.querySelector('#st').textContent.startsWith(s) && document.querySelector('#play').textContent === b, state, button)))).every(Boolean));
  await click(b, 'Jam', '#play', 'Play'); await playback('Playing', 'Stop'); await shot('r-jam');
  await click(b, 'Jam', '#play', 'Stop'); await playback('Stopped', 'Play');
}, 40_000);
await check('jam: step, instrument and tempo have names and a pressed step reports its state', async () => {
  await view('Jam');
  const kick = '[aria-label="Kick, step 5"]'; assert(await a.p.inside('Jam', () => [...document.querySelectorAll('button')].every((b) => b.ariaLabel || /[A-Za-z]/.test(b.textContent))));
  await click(a, 'Jam', kick); await until('kick is on', () => b.p.inside('Jam', (s) => document.querySelector(s).ariaPressed === 'true', kick));
});
await looks('Jam');
await check('duel: Ana takes a seat, Bo the other, and a move is seen by both', async () => { await view('Duel'); await click(a, 'Duel', 'button', 'Seat 1'); await sleep(400); const other = await b.p.inside('Duel', () => [...document.querySelectorAll('button')].filter((b) => b.offsetParent && !b.disabled).map((b) => b.textContent.trim())); const seat = other.find((t) => /seat|join/i.test(t)); assert(seat, 'Bo is offered a seat: ' + other.join(' | ')); await click(b, 'Duel', 'button', seat); await until('both sit', () => a.p.inside('Duel', () => /Ana/.test(document.body.innerText) && /Bo/.test(document.body.innerText))); await sleep(500); await shot('r-duel'); });
const Z = 'Deep zoom', rest = (x) => until('the picture is worked out', () => x.p.inside(Z, () => !flight && !moving && document.querySelector('#progress').style.opacity === '0')), place = (x) => x.p.inside(Z, () => { const s = said(); return [s.x, s.y, s.w, s.colours, s.light].join(' '); });
await check('deep zoom: one goes somewhere, the other comes along, and steps taken quickly add up', async () => {
  await view(Z); await click(a, Z, '#showPlaces'); await click(a, Z, '.go', 'Far down'); await until('Bo is there too', async () => /e24×/.test(await b.p.inside(Z, () => document.querySelector('#depth').textContent)) && (await place(a)) === (await place(b))); await rest(a); await shot('r-zoom'); await click(a, Z, '#showPlaces');
  const [x, y] = await b.p.find(Z, '#out'), was = await b.p.inside(Z, () => view.w); for (let i = 0; i < 4; i++) { await b.p.click(x, y); await sleep(40); } await until('four steps up, at Ana’s too', async () => { const w = await a.p.inside(Z, () => view.w); return Math.abs(w / was / 2.5 ** 4 - 1) < 1e-9; });
  await a.p.run(() => app.space.set({ 'zoom:view': { x: '-0.75', y: 'nonsense', w: -1, colours: -7.5 } })); await sleep(600); await rest(b); assert.equal(await b.p.inside(Z, () => RAMPS[view.colours].length), 3072);
});
const known = (x) => until('worked out', () => x.p.inside(Z, () => !flight && !moving && !!land?.smooth)), seen = (x) => x.p.inside(Z, () => { let h = 0; for (const v of new Uint32Array(sheetCtx.getImageData(0, 0, sheet.width, sheet.height).data.buffer)) h = (Math.imul(h, 31) + v) | 0; return h; });
const still = (x) => { let was = null; return until('nothing changes any more', async () => { await known(x); const now = await seen(x); if (now === was) return true; was = now; await sleep(500); return false; }, 20_000).then(() => was); };
await check('deep zoom: one turns the light by hand while the other one goes on: both get both, and nothing is worked out again for the light', async () => {
  await a.p.run(() => app.space.set({ 'zoom:view': { x: '-0.75', y: '0.1', w: 0.5, colours: 1 } })); await until('both there', async () => (await Promise.all(both.map(place))).every((p) => / 0\.5 1 135$/.test(p))); await known(a); await known(b); await a.p.inside(Z, () => { globalThis.before = land; }); const [x, y] = await a.p.find(Z, '#light'); await a.p.drag([x, y], [x + 50, y], 10);
  const lit = (from) => until(`the light from ${from}° for both`, async () => { const [p, q] = await Promise.all(both.map((x) => x.p.inside(Z, () => view.light))); return p === q && p >= 0 && Math.abs(((p - from + 540) % 360) - 180) < 4; }); await lit(0); assert.equal(await a.p.inside(Z, () => land === before), true);
  await Promise.all([a.p.drag([x, y], [x, y - 50], 14), click(b, Z, '#in')]); await until('both', async () => { const [p, q] = [await place(a), await place(b)]; return p === q && / 0\.2 1 /.test(p); }); await lit(90); await known(a); await sleep(500); await shot('r-zoom-light');
  await a.p.click(x, y); await until('off for both', async () => (await place(b)).endsWith(' 1 -1')); await a.p.click(x, y); await lit(90);
}, 40_000);
await check('deep zoom: other colours in the middle of the work, or on the way, come out as if they had been there from the start', async () => {
  await a.p.inside(Z, () => { work(); dress({ colours: 3, light: 250 }); }); const one = await still(a); await a.p.inside(Z, () => work()); assert.equal(await still(a), one); await a.p.inside(Z, () => { visit(whereIs(FAMOUS[1]), 500); }); await sleep(150); await click(a, Z, '#colours button[title=Silver]'); await until('both', async () => (await place(a)) === (await place(b)) && (await a.p.inside(Z, () => view.w === FAMOUS[1][3] && view.colours)) === 4);
}, 60_000);
await check('deep zoom: who may only look comes along, and goes on their own when they move', async () => {
  const c = await visit('ready-vi', { url: here(await a.p.run(() => app.space.invite({ role: 'viewer' })), a.home), who: 'Vi', size: [1000, 800] }); await until('there', () => c.piece(Z)); await a.p.run(() => app.space.set({ 'zoom:view': { x: '-1.25', y: '0.1', w: 0.5, colours: 2 } })); await until('Vi comes along', () => c.p.inside(Z, () => view.w === 0.5 && view.colours === 2)); await rest(c);
  await a.p.run(() => app.space.set({ 'zoomplace:kept': { name: 'Keep', x: '0', y: '0', w: 1 } }));
  await until('saved place appears for viewer', () => c.p.inside(Z, () => !!document.querySelector('[data-record="zoomplace:kept"]')));
  assert(await c.p.inside(Z, () => !document.querySelector('[data-record="zoomplace:kept"] .drop:enabled')));
  for (const [name, selector] of [['Decide', '#addI'], ['Notes', '#newPg'], ['Whiteboard', '#an'], ['Duel', '#bJ'], ['Jam', '#sd'], ['Jam', '.c']]) {
    await until(`viewer cannot edit ${name}`, () => c.p.inside(name, (s) => document.querySelector(s).disabled, selector));
  }
  await c.p.run(() => { app.sheet.toggle(false); app.canvas.show(app.canvas.pieces().find((p) => p.name === 'Deep zoom').id); }); await sleep(500); await click(c, Z, '#in'); await until('Vi is on their own', () => c.p.inside(Z, () => own && Math.abs(view.w - 0.2) < 1e-9)); await rest(c); assert.equal(await a.p.inside(Z, () => view.w), 0.5); assert.equal(await c.p.inside(Z, () => document.querySelector('#places form').hidden), true); assert.deepEqual(await c.p.run(() => app.canvas.frames.get(app.canvas.pieces().find((p) => p.name === 'Deep zoom').id).problems.map((p) => p.text)), []); await c.end();
});
const wrong = await Promise.all(both.map((x) => x.p.run(() => [...app.canvas.frames.values()].flatMap((f) => f.problems.map((p) => f.name + ': ' + p.text))))); await check('nothing went wrong in any of them', () => assert.deepEqual(wrong, [[], []]));
await a.p.run(() => app.canvas.fit(false)); await sleep(300); await shot('r-all'); await b.end(); await a.end(); done();
