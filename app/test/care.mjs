// What must not happen to what somebody has in hand, has made, or has begun to write: while others go on, a tool changes, or they think better of it.
import assert from 'node:assert/strict';
import { sleep, until } from './chrome.mjs'; import { fakeModel } from './fake-model.mjs'; import { check, done } from './check.mjs'; import { here, html, visit } from './visit.mjs';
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
  const model = await fakeModel([[/sums/i, html('Sums | 300x200', '<p>0</p><button>Add up</button><script>document.querySelector("button").onclick = () => { let k = 0; for (const end = performance.now() + (space.get("job:a")?.ms ?? 5); performance.now() < end;) k++; document.querySelector("p").textContent = "done"; }; space.watch("job", () => {});</script>')]]), a = await visit('swap', { ...size, model }), { p } = a, SLOW = (text) => `<p>${text}</p><script>for (const end = performance.now() + 900; performance.now() < end;);</script>`, at = { x: 1100, y: 0, w: 200, h: 120 };
  const shows = (id) => p.run(async (id) => (await app.canvas.frames.get(id)?.look())?.text?.trim() ?? null, id);
  await check('a tool that is taken away again while it is still starting does not come back', async () => {
    await set(p, { '_piece:t': { name: 'Late', code: SLOW('late'), ...at } }); await until('it starts', () => p.run(() => !!app.canvas.coming.get('_piece:t')?.port)); await set(p, { '_piece:t': { $gone: true } }); await sleep(2200); assert.deepEqual(await p.run(() => [app.canvas.frames.has('_piece:t'), app.canvas.coming.has('_piece:t'), document.querySelectorAll('#stage iframe[title=Late]').length]), [false, false, 0]);
  });
  await check('nor does a change that is taken back before it has started', async () => {
    await set(p, { '_piece:u': { name: 'Calm', code: '<p>as it was</p>', ...at } }); await until('it runs', async () => (await shows('_piece:u')) === 'as it was'); await set(p, { '_piece:u': { code: SLOW('changed') } }); await until('the new one starts', () => p.run(() => !!app.canvas.coming.get('_piece:u')?.port)); await set(p, { '_piece:u': { code: '<p>as it was</p>' } }); await sleep(2200); assert.equal(await shows('_piece:u'), 'as it was'); await set(p, { '_piece:u': { $gone: true } });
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
  await check('what they then make for everyone is what they see themselves', async () => {
    await aim(id); await p.click(...(await p.find('Bar', '#who input'))); await until('not only for them', async () => !(await ticked())[1]); await a.made('make it for all'); assert.equal(await shared(id), '<p>for all</p>'); await sleep(600); assert.equal(await code(p, id), '<p>for all</p>'); assert.equal(await p.run((id) => app.canvas.piece(id).mine, id), false); assert((await p.run(() => told.join())).includes('for all'), 'this one the others may know of');
  });
  await check('of two tools with one name, the one that was clicked is changed', async () => {
    await set(p, { '_piece:one': { name: 'Twin', code: '<p>first</p>', x: 0, y: 700, w: 200, h: 120 } }); await set(p, { '_piece:two': { name: 'Twin', code: '<p>second</p>', x: 300, y: 700, w: 200, h: 120 } }); await runs(p, '_piece:two', 'second'); assert((await a.build('change the second', '_piece:two')).ok); assert.deepEqual([await shared('_piece:one'), await shared('_piece:two')], ['<p>first</p>', '<p>second, changed</p>']);
    await p.run(() => app.sheet.toggle(true)); await press(p, 'Board'); await until('another one', () => p.run(() => app.canvas.pieces().some((x) => x.name === 'Board 2'))); // and the panel no longer gives two of them one name
  });
  await a.end(); model.close();
};

sections.first = async () => {
  const model = await fakeModel([[/packing list/i, html('Packing', '<p>socks</p>')]]), a = await visit('first', size), { p } = a, stands = () => p.inside('Bar', () => document.querySelector('textarea').value), panel = () => p.run(() => !document.querySelector('#sheet').hidden);
  await check('whoever asks before there is a model loses not a word: they are shown where to choose one, and then it is made', async () => {
    await a.still(); await p.click(...(await p.find('Bar', 'textarea'))); await sleep(150); await p.type('a packing list'); await p.key('Enter'); await until('the panel', panel); assert.equal(await stands(), 'a packing list'); assert.equal(await p.run(() => app.canvas.works.length), 0); await sleep(350);
    await p.send('Page.reload'); await until('back', () => p.run(() => globalThis.app?.canvas.frames.size >= 5 && !document.querySelector('#welcome')).catch(() => false), 15_000); await until('the words', async () => (await stands()) === 'a packing list'); await sleep(300); assert.equal(await p.run(() => app.canvas.works.length), 0, 'nothing begins without them');
    await a.still(); await p.click(...(await p.find('Bar', 'form > button'))); await until('the panel', panel); const board = await code(p, '_piece:board'); await p.run(() => app.canvas.focus('_piece:board')); await until('another tool in hand', () => p.inside('Bar', () => document.querySelector('form > button').textContent === 'Change')); await p.run((u) => app.sheet.addModel(u), model.url);
    await until('it is made', () => p.run(() => app.canvas.pieces().some((x) => x.name === 'Packing'))); assert.equal(await stands(), ''); assert.equal(await code(p, '_piece:board'), board, 'what they meant when they pressed counts, not what they clicked afterwards');
  }, 40_000);
  await check('not in the small box beside a tool either; and one can leave that without a keyboard', async () => {
    const box = () => p.run(() => document.querySelector('.card.ask textarea')?.value ?? null); await p.run(() => { app.sheet.toggle(false); const { ready } = app.models; app.models.ready = () => false; globalThis.undo = () => { app.models.ready = ready; }; app.canvas.write(app.canvas.piece('_piece:board'), { x: 300, y: 300 }, null, false, 'with colours'); }); await press(p, 'Change it', '.card.ask'); assert.equal(await box(), 'with colours'); assert.equal(await panel(), true); await p.run(() => undo());
    await press(p, 'Cancel', '.card.ask'); assert.equal(await box(), null); await p.run(() => app.canvas.combine(app.canvas.piece('_piece:board'), { x: 300, y: 300 })); assert.equal(await box(), ''); await press(p, 'Cancel', '.card.ask'); assert.equal(await box(), null); assert.equal(await p.run(() => app.canvas.works.length), 1);
  });
  await a.end(); model.close();
};

sections.panel = async () => {
  const a = await visit('panel', size), { p } = a, title = () => p.run(() => document.querySelector('#sheet .title').value), foot = () => p.run(() => document.querySelector('#sheet footer').innerText);
  await check('a name is written to its end, whatever the others do meanwhile', async () => {
    await p.run(() => { app.sheet.toggle(true); const i = document.querySelector('#sheet .title'); i.focus(); i.select(); }); await p.type('Gar'); const was = await foot(); await set(p, { '_piece:board': { x: 16 } }); await sleep(400); await p.type('den'); assert.equal(await title(), 'Garden'); await p.run(() => document.querySelector('#sheet .title').blur()); await until('it has the name', () => p.run(() => app.space.state.get('_canvas:main').name === 'Garden')); await until('and then all that is new is shown', async () => (await foot()) !== was);
  });
  await check('the keyboard stays on the button it is on, so that one can go on pressing', async () => {
    for (const n of [1, 2, 3]) await set(p, { 'item:k': { n } }); await p.run(() => { app.sheet.toggle(false); app.sheet.toggle(true); [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === 'Undo').focus(); });
    for (const n of [2, 1]) { await p.key('Enter'); await until('taken back', async () => (await get(p, 'item:k'))?.n === n); await sleep(100); await set(p, { '_piece:board': { x: 16 + n * 8 } }); await sleep(400); assert.equal(await p.run(() => document.activeElement?.textContent), 'Undo'); await p.run(() => app.space.undo()); }
  }).catch(() => {});
  await check('nothing is drawn anew under a finger that is just pressing', async () => {
    await p.run(() => { app.sheet.toggle(false); app.sheet.toggle(true); document.querySelector('#sheet').scrollTop = 0; }); const at = await p.run(() => { const b = [...document.querySelectorAll('#sheet button')].find((x) => x.textContent === 'Invite someone'), r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); await p.move(...at); await mouse(p, 'mousePressed', ...at); await set(p, { '_piece:board': { x: 64 } }); await sleep(400); await mouse(p, 'mouseReleased', ...at); await until('it counted', () => p.run(() => [...document.querySelectorAll('#sheet input')].some((i) => i.value.includes('~'))));
  });
  await check('nor does it wait for ever: once the pointer has left the panel, what is new is shown', async () => {
    await p.run(() => { app.sheet.toggle(false); app.sheet.toggle(true); }); const at = await p.run(() => { const r = document.querySelector('#sheet footer').getBoundingClientRect(), s = document.querySelector('#sheet').getBoundingClientRect(); return [s.x + 30, Math.min(r.y, s.bottom) - 12, s.left > 600 ? s.left - 60 : s.right + 60]; }), was = await foot(); await p.move(at[0], at[1]); await mouse(p, 'mousePressed', at[0], at[1]); await sleep(60); assert.equal(await p.run(() => app.sheet.busy), true); await set(p, { '_piece:board': { x: 128 } }); await sleep(400); assert.equal(await foot(), was);
    await mouse(p, 'mouseMoved', at[2], 6); await until('up to date', async () => (await foot()) !== was, 3000); await mouse(p, 'mouseReleased', at[2], 6);
  });
  const b = await joined('panel-bo', a);
  await check('“Erase this for good” means the change that is shown, also when older ones arrive meanwhile', async () => {
    await b.p.run(() => app.net.close()); await set(b.p, { '_piece:theirs': { name: 'Theirs', code: '<p>theirs</p>', x: 0, y: 900, w: 200, h: 100 } }, 'Added Theirs'); for (const n of [1, 2, 3]) await set(p, { [`_piece:own${n}`]: { name: `Own ${n}`, code: `<p>${n}</p>`, x: 300 * n, y: 900, w: 200, h: 100 } }, `Added Own ${n}`);
    await p.run(() => { app.sheet.toggle(false); app.sheet.toggle(true); const order = app.space.history.order(); app.canvas.look(order.findIndex((e) => e.why === 'Added Own 2') + 1, order); app.sheet.draw(); }); const n = await p.run(() => app.space.history.log.size); await b.p.send('Page.reload'); await until('theirs has come, and sorts before', () => p.run((n) => app.space.history.log.size > n && app.space.history.order().findIndex((e) => e.why === 'Added Theirs') < app.space.history.order().findIndex((e) => e.why === 'Added Own 2'), n), 15_000); await sleep(400);
    assert((await p.run(() => document.querySelector('#sheet [data-part=back]').innerText)).includes('Added Own 2')); await press(p, 'Erase this for good…'); assert.equal(await p.run(() => document.querySelector('.dialog .list').innerText.split('\n')[0]), 'Own 2'); await p.run(() => { document.querySelector('.dialog .plain').click(); app.canvas.look(null); });
  }, 40_000);
  await b.end(); await a.end();
};

sections.turn = async () => {
  const a = await visit('turn', size); await set(a.p, { 'task:mine': { title: 'What we had', state: 'next', rank: -9 } }); const b = await joined('turn-bo', a), g = await joined('turn-guest', a, 'guest', 'Gus'), { address } = await a.p.run(() => ({ address: app.address }));
  const text = await g.p.run(async () => { const real = URL.createObjectURL; let blob; URL.createObjectURL = (x) => { blob = x; return real.call(URL, x); }; HTMLAnchorElement.prototype.click = () => {}; await app.sheet.save(); URL.createObjectURL = real; return blob.text(); }), promised = await g.p.run(() => document.querySelector('#cards').innerText); await g.end();
  await check('a copy that a guest saved opens in another browser too: to look at, and it says so', async () => {
    assert(/whoever has it can read all of it/.test(promised), promised); const c = await visit('turn-new', { ...size, who: 'Gus again' }); await c.p.run(async (t) => { app.sheet.open(await app.sheet.restore(t)); }, text).catch(() => {}); await until('it is open', () => c.p.run((at) => globalThis.app?.address === at && app.canvas.frames.size >= 5 && !document.querySelector('#welcome'), address).catch(() => false), 15_000);
    await until('all is there', async () => (await c.seen('Board')).includes('What we had')); assert.equal(await c.p.run(() => document.querySelector('#gone span').textContent), 'This is a saved copy, to look at. To take part, open a link from somebody who is in it.'); assert.equal(await c.p.run(() => app.space.may('set', { 'task:x': {} })), false); await c.p.run(() => app.sheet.toggle(true)); assert((await c.p.run(() => document.querySelector('#sheet footer').innerText)).includes('looking at a copy')); await c.end();
  }, 40_000);
  await check('whoever turns back from an invitation still has the copy they had', async () => {
    await until('kept for later', () => b.p.run(async () => (await navigator.serviceWorker.ready).active?.state === 'activated')); const bo = await b.p.run(() => app.space.me.pub); await a.p.run((out) => app.space.turn({ out: [out] }), bo); await until('out', () => b.p.run(() => app.space.outside === 'out')); const c = await joined('turn-cy', a, 'member', 'Cy'), url = here(await c.p.run(() => app.space.invite({ role: 'member' })), a.home); await c.end(); await a.end(); // they were taken out, and now they are asked back, by somebody their copy knows nothing of
    await b.p.send('Page.navigate', { url: 'about:blank' }); await sleep(150); await b.p.send('Page.navigate', { url }); await until('nobody is there', () => b.p.run(() => [...document.querySelectorAll('#welcome button')].some((x) => !x.hidden && x.textContent === 'Open one of my own instead')).catch(() => false), 20_000); await b.p.run(() => [...document.querySelectorAll('#welcome button')].find((x) => x.textContent === 'Open one of my own instead').click()).catch(() => {});
    await until('they turned back', () => b.p.run(() => !!globalThis.app?.canvas && !document.querySelector('#welcome')).catch(() => false), 20_000); await b.p.run((at) => { if (app.address !== at) app.sheet.open(at.slice(0, 12)); }, address).catch(() => {}); await until('it is there still', () => b.p.run((at) => globalThis.app?.address === at && app.space.state.get('task:mine')?.title === 'What we had', address).catch(() => false), 15_000);
  }, 60_000);
  await b.end();
};
await Promise.all((only.length ? only : Object.keys(sections)).map((n) => sections[n]().catch((e) => check(`${n} runs to its end`, () => { throw e; })))); done();
