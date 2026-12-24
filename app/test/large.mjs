// One tool as large as the screen, and back: with one tap on a phone, with one click on a computer. It is how one person looks at it, and nothing on the canvas changes for it.
import assert from 'node:assert/strict';
import { MOUSE, sleep, until } from './chrome.mjs'; import { fakeModel } from './fake-model.mjs'; import { check, done } from './check.mjs'; import { LIST, here, html, visit } from './visit.mjs';
const only = process.argv.slice(2), sections = {}, PHONE = { size: [390, 780], width: 390, height: 780 }, DESK = { size: [1200, 760], width: 1200, height: 760 };
/** A game as a model writes it: a field of one size, which says how long it has been running. */
const GAME = (colour = '#5fe08a') => `<style>body{display:grid;place-content:center;justify-items:center;gap:8px}p{margin:0}</style><p>Score <b>0</b></p><canvas width=320 height=320></canvas>
<script>const c = document.querySelector('canvas'), g = c.getContext('2d'); globalThis.steps = 0; globalThis.born = Math.random(); setInterval(() => { steps++; g.fillStyle = '#0e1a12'; g.fillRect(0, 0, 320, 320); g.fillStyle = '${colour}'; g.fillRect(steps % 16 * 20, 160, 18, 18); }, 60);</script>`;
const OWN = `<style>body{padding:0;overflow:hidden}canvas{display:block}</style><canvas></canvas><script>const c = document.querySelector('canvas'), fit = () => { c.width = innerWidth; c.height = innerHeight; }; fit(); addEventListener('resize', fit);</script>`;
const id = '_piece:game', add = async ({ p }, tools) => { await p.run((t) => app.space.set(t, 'Tools').then(() => null), Object.fromEntries(Object.entries(tools).map(([k, t], i) => [k, { w: 360, h: 400, x: 0, y: -460 - 440 * i, ...t }]))); await until('they run', () => p.run((all) => all.every((k) => app.canvas.frames.get(k)?.seen), Object.keys(tools))); await sleep(150); };
const calm = (p) => until('nothing moves any more', () => p.run(() => !app.canvas.large.motion && !document.querySelector('.passing') && !app.canvas.redraw && document.getAnimations().every((a) => a.playState !== 'running'))), at = (p, sel) => p.run((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel);
const rect = (p, k = id) => p.run((k) => { const r = app.canvas.frames.get(k).el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10); }, k), now = (p) => p.run(() => app.canvas.large.id), closed = (p) => until('back on the canvas', async () => (await now(p)) === null).then(() => calm(p));
/** Opened, and as large as it is going to be. */
const open = async (p, k = id) => { await until('it is large', async () => (await now(p)) === k); await until('its size is found', () => p.run(() => !!app.canvas.large.how && !app.canvas.large.motion)); await sleep(120); await calm(p); };
/** Where on the screen something inside a tool is, and whether it, and all else in there, can be seen without scrolling. */
const inside = async (p, name, sel) => { const [x, y, w, h, free] = await p.inside(name, (s) => { const r = document.querySelector(s).getBoundingClientRect(), d = document.documentElement; return [r.x, r.y, r.width, r.height, d.scrollHeight <= d.clientHeight && d.scrollWidth <= d.clientWidth && innerWidth === d.clientWidth]; }, sel), [X, Y, k] = await p.run((n) => { const e = [...app.canvas.frames.values()].find((f) => f.name === n).el, r = e.getBoundingClientRect(); return [r.x, r.y, r.width / e.offsetWidth]; }, name); return { left: X + x * k, top: Y + y * k, right: X + (x + w) * k, bottom: Y + (y + h) * k, w: w * k, h: h * k, k, free }; };
const seen = (r, W, H, most = 45) => assert(r.free && r.left >= -0.5 && r.top >= most - 0.5 && r.right <= W + 0.5 && r.bottom <= H + 0.5, `not to be seen whole: ${JSON.stringify(r)}`);

sections.phone = async () => {
  const x = await visit('phone', { ...PHONE }), { p } = x, tap = async (x, y) => { await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }, door = (k = id) => p.run((k) => { const r = app.canvas.large.boxes.get(k).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, k);
  await p.send('Emulation.setTouchEmulationEnabled', { enabled: true }); await add(x, { [id]: { name: 'The snake that lives in the northern garden', code: GAME() }, '_piece:list': { name: 'Shopping', code: LIST() } }); await p.run((k) => { app.canvas.frames.get(k).el.scrollIntoView({ block: 'center' }); app.canvas.focus(k); }, id); await sleep(200); await calm(p);
  let was = null, large = null; const state = () => p.run(() => ({ top: Math.round(document.querySelector('#stage').scrollTop), all: app.space.history.order.length }));
  await check('over every tool on a phone stands a small box, at the right, in the gap that is there anyway; and what else stands there leaves it free', async () => {
    const all = await p.run(() => [...document.querySelectorAll('#stage > .fill')].map((b) => { const r = b.getBoundingClientRect(), e = b.nextElementSibling, f = e.getBoundingClientRect(); return { tool: e.title, says: b.ariaLabel, over: f.top - r.bottom, right: innerWidth - r.right, h: r.height }; })), docked = await p.run(() => app.canvas.pieces().filter((q) => q.dock).length);
    assert.equal(all.length, (await p.run(() => app.canvas.pieces().length)) - docked); for (const b of all) { assert.equal(b.says, `${b.tool}, as large as the screen`); assert(b.over >= 4 && b.over <= 7 && b.right >= 7 && b.right <= 24 && b.h === 27, JSON.stringify(b)); }
    const [tab, box] = await p.run((k) => [document.querySelector('.tab'), app.canvas.large.boxes.get(k)].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.top]; }), id); assert(tab[1] <= box[0] - 2 && Math.abs(tab[2] - box[2]) <= 1, `${tab} and ${box}`); // the longest name, too
  });
  await check('one tap, and a game is as large as the screen, all of it, while it goes on running; one more, and it stands where it stood. Nothing is saved of that', async () => {
    was = { ...(await state()), box: await rect(p), field: await inside(p, 'The snake that lives in the northern garden', 'canvas'), born: await p.inside('The snake that lives in the northern garden', () => born) }; await tap(...(await door())); await open(p); large = await rect(p);
    assert(large[0] <= 0 && large[1] === 45 && large[0] + large[2] >= 390 && large[1] + large[3] === 780, `${large}`); const f = await inside(p, 'The snake that lives in the northern garden', 'canvas'); seen(f, 390, 780); assert(f.w > was.field.w * 1.05 && Math.abs(f.w - f.h) < 1, `${was.field.w} became ${f.w} by ${f.h}`);
    assert.deepEqual(await p.run((k) => [[195, 770], [20, 300], [370, 60]].map(([x, y]) => document.elementFromPoint(x, y) === app.canvas.frames.get(k).el), id), [true, true, true]); assert.deepEqual(await p.run((k) => [...document.querySelectorAll('#stage > *, #home, #chat, #folded, #hand, #sheet')].filter((e) => e !== app.canvas.frames.get(k).el && getComputedStyle(e).visibility !== 'hidden' && !e.hidden).map((e) => e.id || e.title), id), []);
    const [a, b] = [await p.inside('The snake that lives in the northern garden', () => [born, steps]), (await sleep(300), await p.inside('The snake that lives in the northern garden', () => [born, steps]))]; assert.equal(a[0], was.born); assert(b[1] > a[1], 'it stands still');
    await tap(...(await at(p, '#large .fill'))); await closed(p); assert.deepEqual(await rect(p), was.box); assert.deepEqual(await state(), { top: was.top, all: was.all }); assert.equal(await p.inside('The snake that lives in the northern garden', () => born), was.born); assert.equal(await p.run(() => document.querySelector('#large').hidden), true);
  });
  await check('the phone’s own way back leads out of it, not away from the canvas; forward leads in again; and a page that is loaded anew shows what it showed', async () => {
    await tap(...(await door())); await open(p); const where = await p.run(() => location.href); await p.run(() => { history.back(); }); await closed(p); assert.equal(await p.run(() => location.href), where); assert.deepEqual(await rect(p), was.box); await p.run(() => { history.forward(); }); await open(p); assert.deepEqual(await rect(p), large);
    await p.afresh(); await sleep(300); await until('it is there again', () => p.run((k) => globalThis.app?.canvas.large.id === k, id), 20_000); await open(p); assert.deepEqual(await rect(p), large); await tap(...(await at(p, '#large .fill'))); await closed(p); await sleep(200); assert.equal(await p.run(() => history.state?.large ?? null), null); assert.equal(await p.run(() => location.href), where);
  });
  await check('turned on its side, and back again, it can be seen whole each time, and is as large as before', async () => {
    const turn = (width, height) => p.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true }), name = 'The snake that lives in the northern garden'; await p.run((k) => { app.canvas.large.open(k); }, id); await open(p); await turn(780, 390); await until('it has its new size', () => p.run(() => app.canvas.large.how?.W === 780)); await sleep(200); await calm(p); seen(await inside(p, name, 'canvas'), 780, 390);
    await turn(390, 780); await until('and the old one', () => p.run(() => app.canvas.large.how?.W === 390)); await sleep(200); await calm(p); assert.deepEqual(await rect(p), large); await p.run(() => { app.canvas.large.close(); }); await closed(p); assert.deepEqual((await rect(p)).slice(2), was.box.slice(2));
  });
  await check('words get all of the width, at their own size', async () => { await p.run(() => { app.canvas.frames.get('_piece:list').el.scrollIntoView({ block: 'center' }); }); await sleep(100); await tap(...(await door('_piece:list'))); await open(p, '_piece:list'); assert.deepEqual(await rect(p, '_piece:list'), [0, 45, 390, 735]); assert.equal((await inside(p, 'Shopping', 'ul')).k, 1); });
  await x.end();
};

sections.desk = async () => {
  const x = await visit('desk', { ...DESK, flags: [MOUSE] }), { p } = x; await add(x, { [id]: { name: 'Snake', code: GAME() } }); await p.run((k) => { app.canvas.fit(false, k); app.canvas.focus(k); }, id); await x.still(); const field = () => inside(p, 'Snake', 'canvas');
  let was = null; const press = async (sel) => p.click(...(await at(p, sel))), state = () => p.run(() => JSON.stringify([app.canvas.cam, app.canvas.piece('_piece:game'), app.space.history.order.length]));
  await check('on a computer the last button of the handle does it: the game stands in the middle, as large as it goes, with clean edges', async () => {
    was = { box: await rect(p), all: await state(), field: await field() }; await press('.tab .fill'); await open(p); const f = await field(), [l, t, w, h] = await rect(p); seen(f, 1200, 760); assert(f.h > 0.8 * 715 && f.w > was.field.w * 1.5, `${f.w} by ${f.h}`); assert(Math.abs(l + w / 2 - 600) <= 1 && t === 45 && h >= 715 && h < 716.2, `${[l, t, w, h]}`); /* its right edge ends with a dot, and it is stretched by less than one for that, in both directions */ assert(Math.abs(w - Math.round(w)) <= 0.1, `${w} is no whole number of dots`); assert.equal(await p.run(() => document.querySelectorAll('.tab').length), 0);
  });
  await check('Escape goes back one step at a time: out of the menu, out of what one was about to say, and then to the canvas, which is as it was', async () => {
    await press('#large button[title=More]'); await until('the menu', () => p.run(() => !!document.querySelector('.menu'))); await p.key('Escape'); await until('only the menu is gone', () => p.run(() => !document.querySelector('.menu'))); assert.equal(await now(p), id); await sleep(60);
    await p.key('k', 2); await until('the box for what to change', () => p.run(() => document.querySelector('.card.ask textarea')?.placeholder.includes('Snake'))); await p.key('Escape'); await until('only the box is gone', () => p.run(() => !document.querySelector('.card.ask'))); assert.equal(await now(p), id); await sleep(60); await p.key('Escape'); await closed(p); assert.equal(await state(), was.all); assert.deepEqual(await rect(p), was.box); assert(await p.run(() => !!document.querySelector('.tab .fill')), 'the handle is not back');
  });
  await check('a double click on the way back does not open what stands under it on the canvas, and what appears under a pointer that rests there does not call for attention', async () => {
    await press('.tab .fill'); await open(p); await p.click(...(await at(p, '#large .fill')), 2); await closed(p); await sleep(450); assert.deepEqual(await p.run(() => [document.querySelector('#sheet').hidden, document.querySelector('#cards').innerText.trim(), document.querySelector('.tab .name')?.textContent]), [true, '', 'Snake']);
    await p.click(...(await at(p, '.tab .fill')), 2); await open(p); assert.equal(await now(p), id); await p.run(() => { app.canvas.large.close(); }); await closed(p);
  });
  await check('nothing behind it moves, and what the tool does to its size meanwhile is not its size on the canvas', async () => {
    await press('.tab .fill'); await open(p); for (const [x, y] of [[60, 400], [600, 400]]) await p.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: 240 }); await p.drag([60, 400], [140, 460]); await p.inside('Snake', () => piece.size(700, 300)); await sleep(250); assert.equal(await now(p), id); assert.equal(await state(), was.all);
  });
  await check('the panel and the chat lead back to the canvas', async () => {
    await p.run(() => { app.sheet.toggle(true); }); await closed(p); assert.equal(await p.run(() => getComputedStyle(document.querySelector('#sheet')).visibility), 'visible'); await p.run((k) => { app.sheet.toggle(false); app.canvas.large.open(k); }, id); await open(p);
    await p.run(() => { app.sheet.chat.toggle(true); }); await closed(p); await until('the chat is there', () => p.run(() => { const s = getComputedStyle(document.querySelector('#chat')); return s.visibility === 'visible' && s.opacity === '1'; })); await p.run(() => { app.sheet.chat.toggle(false); });
  });
  await check('somebody who does not want things to move gets there at once', async () => { await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await p.run((k) => { app.canvas.large.open(k); }, id); await until('it is large', () => p.run(() => !!app.canvas.large.how)); assert.equal(await p.run(() => app.canvas.large.motion), null); await until('at its place', async () => (await rect(p))[3] >= 715); await p.run(() => { app.canvas.large.close(); }); assert.deepEqual(await rect(p), was.box); });
  await x.end();
};

sections.kinds = async () => {
  const x = await visit('kinds', { ...DESK }), { p } = x, H = 715, pic = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='200'%3E%3Crect width='300' height='200' fill='teal'/%3E%3C/svg%3E";
  const tools = {
    own: { name: 'Own', code: OWN }, board: { name: 'Three', code: `<style>.b{display:grid;grid-template-columns:repeat(3,90px);gap:6px;justify-content:center}.b button{height:90px}</style><h2>Three in a row</h2><div class=b>${'<button>×</button>'.repeat(9)}</div><p>Your turn</p>` },
    wide: { name: 'Wide', code: '<style>canvas{width:100%;aspect-ratio:1;background:#253}</style><h3>As wide as it can</h3><canvas width=600 height=600></canvas><button>Again</button>' }, big: { name: 'Big', code: '<style>canvas{max-width:none;background:#402}</style><canvas width=1500 height=900></canvas>' }, centred: { name: 'Centred', code: '<style>body{padding:0;min-height:100vh;display:flex;align-items:center;justify-content:center}canvas{background:#254}</style><canvas width=240 height=240></canvas>' },
    chess: { name: 'Chess', w: 440, h: 330, code: `<style>.g{display:flex;gap:12px}.b{display:grid;grid-template-columns:repeat(8,34px)}.b i{height:34px;background:var(--wash)}.m{height:272px;overflow:auto;width:110px}</style><div class=g><div class=b>${'<i></i>'.repeat(64)}</div><div class=m>${'<div>e4 e5</div>'.repeat(60)}</div></div>` },
    map: { name: 'Map', w: 380, h: 400, code: '<style>.v{height:260px;overflow:hidden}canvas{display:block;max-width:none;background:#274;transform:translate(-420px,-300px)}</style><h3>The map</h3><div class=v><canvas width=2000 height=1500></canvas></div><button>North</button>' },
    list: { name: 'Shopping', code: LIST() }, page: { name: 'Recipe', code: `<h1>Bread</h1><img src="${pic}">${'<p>Mix the flour with the water and leave it alone for an hour, then fold it over from every side.</p>'.repeat(24)}` },
  };
  await add(x, Object.fromEntries(Object.entries(tools).map(([k, t]) => ['_piece:' + k, t]))); const go = async (k) => { await p.run((k) => { app.canvas.large.close(true, true); app.canvas.fit(false, k); app.canvas.large.open(k); }, '_piece:' + k); await open(p, '_piece:' + k); return p.run(() => ({ ...app.canvas.large.how })); };
  await check('a tool that goes by the size of its window gets all of it, in its own dots', async () => { const { s } = await go('own'); assert.equal(s, 1); assert.deepEqual(await rect(p, '_piece:own'), [0, 45, 1200, H]); assert.deepEqual(await p.inside('Own', () => { const c = document.querySelector('canvas'); return [c.width, c.height]; }), [1200, H]); });
  await check('a board of buttons, a field as wide as it can be, one that the window puts in the middle: all are shown larger, and can be seen whole', async () => {
    for (const [k, name, sel, least] of [['board', 'Three', '.b', 0.65], ['wide', 'Wide', 'canvas', 0.7], ['centred', 'Centred', 'canvas', 0.9]]) { await go(k); const r = await inside(p, name, sel); seen(r, 1200, 760); assert(r.h > least * H, `${name} is ${r.h} high`); }
  });
  await check('beside a board, a list that scrolls by itself counts with what one sees of it; and so does a map that one looks at through a window', async () => {
    const chess = await go('chess'), b = await inside(p, 'Chess', '.b'); seen(b, 1200, 760); assert(chess.s > 1.8 && b.h > 0.75 * H, `${chess.s}, ${b.h}`); assert(await p.inside('Chess', () => document.querySelector('.m').scrollHeight > 900 && document.querySelector('.m').getBoundingClientRect().right <= innerWidth)); const map = await go('map'); seen(await inside(p, 'Map', '.v'), 1200, 760); assert(map.s > 1.2, `${map.s}`);
  });
  await check('one that is larger than the screen is shown smaller, so that it can be seen whole', async () => { const { s } = await go('big'), r = await inside(p, 'Big', 'canvas'); seen(r, 1200, 760); assert(s < 0.8 && s > 0.6, `${s}`); });
  await check('words keep together in the middle, a little larger; and a page with a picture in it is a page, not a picture', async () => {
    for (const [k, name, sel] of [['list', 'Shopping', 'h2'], ['page', 'Recipe', 'h1']]) { const { s } = await go(k), [l, , w] = await rect(p, '_piece:' + k), r = await inside(p, name, sel); assert(s >= 1 && s <= 1.25, `${name}: ${s}`); assert(w <= 1000 && Math.abs(l + w / 2 - 600) <= 1, `${name}: ${l}, ${w}`); assert(r.top >= 45 && r.top < 120); }
    assert(await p.inside('Recipe', () => document.documentElement.scrollHeight > innerHeight), 'it cannot be scrolled');
  });
  await check('one that is too busy to say anything gets all the room for now, and its size as soon as it answers', async () => {
    await p.run(() => { app.canvas.large.close(true, true); app.canvas.large.sizes.clear(); app.canvas.fit(false, '_piece:board'); }); await x.still(); await p.inside('Three', () => { setTimeout(() => { for (const end = performance.now() + 900; performance.now() < end;); }, 0); }); await p.run(() => { app.canvas.large.open('_piece:board'); });
    await until('it has room', () => p.run(() => app.canvas.large.how?.s === 1)); await until('it has its size', () => p.run(() => app.canvas.large.how.s > 1.5), 6000); await sleep(150); await calm(p); seen(await inside(p, 'Three', '.b'), 1200, 760);
  });
  await x.end();
};

sections.edge = async () => {
  await check('a form fills the phone at real width, on opening and across resizes, with usable default controls', async () => {
    const x = await visit('mobile-form', PHONE), { p } = x;
    try {
      await add(x, { [id]: { name: 'Form', code: `<textarea aria-label="Label"></textarea><button onclick="document.querySelector('p').textContent=document.querySelector('textarea').value">Go</button><p></p>` } });
      await p.run((id) => app.canvas.large.open(id), id); await open(p);
      for (const width of [390, 1200, 320, 768, 390]) {
        await p.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: true });
        await until('fitted', () => p.run((width) => app.canvas.large.how?.W === width, width)); await sleep(210); await calm(p);
        if (width > 768) continue;
        const b = await inside(p, 'Form', 'button'); assert.equal(b.k, 1); assert(b.h >= 44);
        assert.deepEqual(await p.inside('Form', () => [innerWidth, getComputedStyle(document.querySelector('textarea')).fontSize]), [width, '16px']);
        await p.click((b.left + b.right) / 2, (b.top + b.bottom) / 2);
      }
      await p.click(...await p.find('Form', 'textarea')); await p.type('fresh'); await p.key('Tab'); await p.key('Enter');
      await until('result', () => p.inside('Form', () => document.querySelector('p').textContent === 'fresh'));
    } finally { await x.end(); }
  }, 30_000);
  const x = await visit('edge', { ...DESK, flags: ['--force-device-scale-factor=1.5'] }), { p } = x, k = '_piece:field'; // a density that is only simulated does not reach the frames
  await add(x, { [k]: { name: 'Field', code: '<style>body{display:grid;place-content:center;justify-items:center;gap:8px}canvas{background:#0e1a12;border-radius:8px}p{margin:0}</style><p>Score <b>0</b></p><canvas width=320 height=320></canvas>' } });
  await check('its edges are clean, also where there are one and a half dots to a point, as on many laptops: no line in a colour from somewhere inside', async () => {
    const dark = []; for (const [width, height] of [[1127, 629], [822, 654], [700, 560], [944, 748]]) {
      await p.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile: false }); await sleep(200); await p.run((k) => { app.canvas.large.open(k); }, k); await open(p, k); const { data } = await p.send('Page.captureScreenshot', { format: 'png' }), box = await p.run((k) => { const r = app.canvas.frames.get(k).el.getBoundingClientRect(); return [r.left, r.right, r.top + 90].map((v) => Math.round(v * 1.5)); }, k);
      dark.push(...(await p.run(async (src, [l, r, y]) => { const i = await createImageBitmap(await (await fetch(src)).blob()), g = new OffscreenCanvas(i.width, i.height).getContext('2d'); g.drawImage(i, 0, 0); return [l - 1, l, l + 1, r - 2, r - 1, r].map((x) => g.getImageData(x, y, 1, 1).data[0]).filter((v) => v < 0xd0); }, 'data:image/png;base64,' + data, box)).map((v) => `${width}x${height}: ${v}`)); await p.run(() => { app.canvas.large.close(true, true); }); await sleep(350);
    }
    assert.deepEqual(dark, []);
  });
  await x.end();
};

sections.change = async () => {
  let go = () => {}, wait = null; const model = await fakeModel([[/make it blue/i, async () => { await wait; return html('Snake', GAME('#6ab0ff')); }], [/high scores/i, html('Scores | 300x300', '<h2>High scores</h2>')], [/nothing at all/i, async () => { await wait; return html('Snake', '<p>never</p>'); }], [/break it/i, html('Snake', '<script>throw Error("still bad")</script>')]]);
  const x = await visit('change', { ...PHONE, model }), { p } = x; await add(x, { [id]: { name: 'Snake', code: GAME() } }); await p.run((k) => { app.canvas.frames.get(k).el.scrollIntoView({ block: 'center' }); app.canvas.large.open(k); }, id); await open(p); const large = await rect(p), press = async (sel) => p.click(...(await at(p, sel)));
  const line = () => p.run(() => [document.querySelector('#large small').textContent, app.canvas.large.change.textContent]), cards = () => p.run(() => document.querySelector('#cards').innerText), hold = () => { wait = new Promise((ok) => { go = ok; }); }, say = async (text) => { await p.run(() => { app.canvas.large.change.click(); }); await until('the box', () => p.run(() => document.activeElement?.closest('.card.ask'))); await p.type(text); await p.key('Enter'); await until('at work', () => p.run((t) => app.canvas.works[0]?.text === t || app.canvas.works[0]?.on, text)); };
  await check('a wish is said, worked on and fulfilled right there: the line says what is going on, and the new version takes the place of the old one', async () => {
    const born = await p.inside('Snake', () => globalThis.born); hold(); await say('make it blue'); await until('the line says so', async () => { const [s, b] = await line(); return s && b === 'Stop'; }); assert.deepEqual(await rect(p), large); go(); await x.idle(); await until('only the new version is left', () => p.run((k) => document.querySelectorAll('#stage iframe.large').length === 1 && !document.querySelector('.sizing') && app.canvas.frames.get(k).el.isConnected, id)); await calm(p);
    assert.notEqual(await p.inside('Snake', () => globalThis.born), born); assert.equal(await now(p), id); assert.deepEqual(await rect(p), large); assert.deepEqual(await line(), ['', 'Change']); seen(await inside(p, 'Snake', 'canvas'), 390, 780); assert.match(await cards(), /Here it is/); assert.match((await x.piece('Snake')).code, /#6ab0ff/);
  });
  await check('Stop leaves it as it is; and what did not come off is said there, with a way to say it again', async () => {
    const { code } = await x.piece('Snake'); hold(); await say('nothing at all'); await until('at work', async () => (await line())[1] === 'Stop'); await press('#large button[title="Leave it as it is"]'); await x.idle(); go(); await until('it is over', async () => (await line())[1] === 'Change'); assert.equal((await x.piece('Snake')).code, code);
    await p.run(() => document.querySelector('#cards').replaceChildren()); await say('break it'); await x.idle(); await until('it is said', async () => /Say it again/.test(await cards())); assert.equal(await now(p), id); assert.equal((await x.piece('Snake')).code, code); await p.run(() => { [...document.querySelectorAll('#cards button')].find((b) => b.textContent === 'Say it again').click(); }); await until('the words are there again', () => p.run(() => document.querySelector('.card.ask textarea')?.value === 'break it')); await p.key('Escape'); await sleep(60);
  });
  await check('if another tool comes of it, that is shown on the canvas', async () => { await say('a tool with the high scores'); await x.idle(); await closed(p); const { id: other } = await x.piece('Scores'); await until('it is in view', () => p.run((k) => app.canvas.inView(k), other)); });
  await x.end(); await model.close?.();
};

sections.two = async () => {
  const a = await visit('two', { ...DESK }), link = await a.p.run(() => app.space.invite({ role: 'member' })), b = await visit('two-bo', { url: here(link, a.home), who: 'Bo', ...DESK }); await until('Bo is in', () => b.p.run(() => app.space.member)); await add(a, { [id]: { name: 'Snake', code: GAME() } }); await until('Bo has it', () => b.p.run((k) => app.canvas.frames.get(k)?.seen, id)); const line = (sel) => a.p.run((s) => document.querySelector('#large ' + s)?.textContent ?? null, sel);
  await check('what is offered over it is meant for this tool, and not for the one before that had the same said of it', async () => {
    const other = '_piece:other', worn = () => a.p.run((...ids) => ids.map((k) => app.canvas.piece(k).mine), id, other); await add(a, { [other]: { name: 'Other', code: '<p>other</p>', x: 500 } }); await a.p.run((...ids) => { for (const k of ids) app.canvas.wear(k, app.canvas.piece(k).code + ' '); }, id, other); await until('both run', () => a.p.run((...ids) => ids.every((k) => app.canvas.frames.get(k).code.endsWith(' ')), id, other));
    for (const k of [id, other]) { await a.p.run((k) => app.canvas.large.open(k), k); await open(a.p, k); assert.equal(await line('.marks button'), 'Yours'); if (k === id) { await a.p.run(() => app.canvas.large.close()); await closed(a.p); } } await a.p.click(...(await at(a.p, '#large .marks button'))); await until('the menu', () => a.p.run(() => !!document.querySelector('.menu'))); await a.p.run(() => [...document.querySelectorAll('.menu button')].find((b) => /Back to everyone/.test(b.textContent)).click()); assert.deepEqual(await worn(), [true, false]); await a.p.run((k, o) => { app.canvas.large.close(); app.canvas.wear(k, null); return app.space.set({ [o]: { $gone: true } }, 'Removed').then(() => null); }, id, other); await closed(a.p);
  });
  await check('everyone else goes on seeing it as it was; and the line says who else has it in hand', async () => {
    const was = await rect(b.p), all = await b.p.run(() => app.space.history.order.length); await a.p.run((k) => { app.canvas.fit(false, k); app.canvas.large.open(k); }, id); await open(a.p); await b.p.run((k) => { app.canvas.focus(k); app.canvas.frames.get(k).el.focus(); }, id); await until('Bo is named', async () => (await line('.who')) === 'Bo'); assert.deepEqual(await rect(b.p), was); assert.equal(await b.p.run(() => app.space.history.order.length), all); assert.equal(await b.p.run(() => app.canvas.large.id), null);
  });
  await check('what others do to it counts there too: a new name, a new version, and taking it away, which leads back to the canvas', async () => {
    await b.p.run((k) => app.space.set({ [k]: { name: 'Python' } }, 'Renamed').then(() => null), id); await until('the new name', async () => (await line('b')) === 'Python'); await b.p.run(([k, code]) => app.space.set({ [k]: { code } }, 'Blue').then(() => null), [id, GAME('#6ab0ff')]); await until('the new version', () => a.p.run((k) => /6ab0ff/.test(app.canvas.frames.get(k).code) && document.querySelectorAll('#stage iframe.large').length === 1 && !document.querySelector('.sizing'), id)); seen(await inside(a.p, 'Python', 'canvas'), 1200, 760);
    await b.p.run((k) => app.space.set({ [k]: { $gone: true } }, 'Removed').then(() => null), id); await closed(a.p); assert.equal(await a.p.run(() => document.querySelector('#large').hidden && !document.body.classList.contains('large')), true); assert.equal(await a.p.run(() => getComputedStyle(document.querySelector('#home')).visibility), 'visible');
  });
  await b.end(); await a.end();
};

for (const [name, run] of Object.entries(sections)) if (!only.length || only.includes(name)) await run(); done('large');
