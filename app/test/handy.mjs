// What somebody can do who has no model, or whose model is not up to it: the ready-made tools are at hand, whatever was asked for waits without going astray, and a second tool of the same sort can begin empty.
import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { check, done } from './check.mjs'; import { sleep, until } from './chrome.mjs'; import { fakeModel } from './fake-model.mjs'; import { here, html, visit } from './visit.mjs';
const only = process.argv.slice(2), sections = {}, says = (x) => x.p.inside('Bar', () => { const s = document.querySelector('#says'); return s.hidden ? '' : s.innerText.replace(/\s+/g, ' ').trim(); }), offers = (x) => x.p.inside('Bar', () => (document.querySelector('#ideas').hidden ? [] : [...document.querySelectorAll('#ideas button')].map((b) => b.querySelector('b')?.textContent ?? b.textContent)));
const box = async (x) => { await x.still(); await x.p.click(...(await x.p.find('Bar', 'textarea'))); await sleep(120); }, typed = (x) => x.p.inside('Bar', () => document.querySelector('textarea').value), panel = (x) => x.p.run(() => !document.querySelector('#sheet').hidden), kinds = (x) => x.p.run(() => Object.fromEntries([...app.space.state.kinds()].filter(([k]) => !k.startsWith('_'))));
const dialog = (x) => x.p.run(() => document.querySelector('.dialog')?.innerText.replace(/\s+/g, ' ') ?? null), answer = (x, text) => x.p.run((t) => { const b = [...document.querySelectorAll('.dialog button')].find((b) => b.textContent === t); if (!b) throw Error(`no button “${t}” in ${document.querySelector('.dialog')?.innerText}`); b.click(); }, text), add = async (x, n) => { await until('nothing else is being added', () => x.p.run(() => !app.sheet.wanted?.size || !!document.querySelector('.dialog'))); await x.p.run((n) => { app.sheet.toggle(true); [...document.querySelectorAll('#sheet [data-part=ready] button')].find((b) => b.textContent === n).click(); }, n); };

/** From nothing to a vote that others can join: with the mouse and the keyboard alone, and no word about providers. */
const vote = async (name, o) => {
  const x = await visit(name, o); try {
    await box(x); await until('the tools are offered', async () => (await offers(x)).length === 4); assert.deepEqual(await offers(x), ['Decide', 'Notes', 'Whiteboard', 'Timer']); assert.match(await says(x), /The tools below work right away\. One of your own needs a model\. Choose a model/); await x.shot(`${name}-1`);
    for (const [query, want] of [['25 minutes', ['Use Timer']], ['starting a playlist', []], ['créer une liste de tâches', ['Use Board']], ['投票', ['Use Decide']], ['grocery list', ['Use Board']]]) {
      await x.p.inside('Bar', (q) => { const t = document.querySelector('textarea'); t.value = q; t.dispatchEvent(new Event('input')); }, query);
      assert.deepEqual(await offers(x), want, query);
    }
    await x.p.inside('Bar', () => { const t = document.querySelector('textarea'); t.value = ''; t.dispatchEvent(new Event('input')); });
    await x.p.type('A vote about where we eat'); await until('only what fits', async () => (await offers(x)).join() === 'Use Decide'); await x.p.key('Enter'); await sleep(300); assert.match(await says(x), /This waits for a model\. Decide is ready to use\./); assert.equal(await panel(x), false, 'nobody is sent to choose a model'); await x.shot(`${name}-2`);
    await x.p.click(...(await x.p.find('Bar', '#ideas button'))); await until('it is there', () => x.piece('Decide')); await until('and runs', () => x.p.run(() => [...app.canvas.frames.values()].some((f) => f.name === 'Decide' && f.seen))); await until('the words have done their work', async () => (await typed(x)) === ''); assert.equal(await x.p.run(() => app.canvas.works.length), 0); assert.equal(await panel(x), false);
    await sleep(700); await x.still(); for (const o of ['Pizza', 'Ramen']) { await x.p.click(...(await x.p.find('Decide', 'input[placeholder^="Add"]'))); await x.p.type(o); await x.p.key('Enter'); await sleep(200); } await x.p.click(...(await x.p.find('Decide', '#cast'))); await until('it is voted', async () => { const k = await kinds(x); return k.opt === 2 && k.vote === 1; }); await x.shot(`${name}-3`);
    await box(x); assert.deepEqual(await offers(x), [], 'the words would be about Decide now'); await x.p.click(...(await x.p.find('Bar', '#about button'))); await until('something new again', async () => (await offers(x)).length === 4); assert.deepEqual(await offers(x), ['Notes', 'Whiteboard', 'Timer', 'Files'], 'what is there already is offered no more');
  } finally { await x.end(); }
};
sections.vote = async () => Promise.all([
  check('without a model somebody has a vote going, and never sees a word about providers', () => vote('vote', {}), 60_000),
  check('and just so on a phone', () => vote('vote-phone', { size: [390, 844], width: 390, height: 844 }), 60_000),
]);

sections.wait = async () => {
  const model = await fakeModel([[/due date/, 'They have one.'], [/./, 'You could try a list.']]), x = await visit('wait'), { p } = x, about = () => p.inside('Bar', () => (document.querySelector('#about').hidden ? null : document.querySelector('#about span').textContent)), board = (await x.piece('Board')).id;
  await check('what waits for a model goes to the tool it was meant for, whatever is pressed meanwhile', async () => {
    await x.aim('Board'); await box(x); await p.type('Does every card have a due date?'); await p.key('Enter'); await until('where to choose one', () => panel(x)); assert.match(await says(x), /The change to Board waits for a model\./); await p.run(() => app.sheet.toggle(false)); await add(x, 'Timer'); await until('Timer is in front', () => p.run(() => app.canvas.pieces().find((q) => q.name === 'Timer')?.id === app.canvas.aim)); await sleep(150);
    assert.equal(await about(), 'Board', 'the bar still says so'); await x.shot('wait'); assert.equal(await typed(x), 'Does every card have a due date?'); await p.run((u) => app.sheet.addModel(u), model.url); await x.idle(); const w = await p.run(() => { const { piece, text, says } = app.canvas.works[0]; return { piece, text, says }; }); assert.deepEqual([w.piece, w.text, w.says], [board, 'Does every card have a due date?', 'They have one.']); assert.equal(await typed(x), '');
    await until('and now it is about the one in front', async () => (await about()) === 'Timer');
  });
  await check('whoever does not want to wait takes it back with one press: the words stay, and nothing is sent', async () => {
    const n = await p.run(() => app.canvas.works.length); await p.run(async () => { await app.sheet.kv.set('servers', []); await app.models.look(); }); await until('no model', () => p.run(() => !app.models.ready())); await p.run(() => app.canvas.focus(null)); await box(x); await p.type('A shelf for our books'); await p.key('Enter'); await until('it waits', async () => /This waits for a model\./.test(await says(x))); await p.run(() => app.sheet.toggle(false)); await sleep(100);
    await p.click(...(await p.find('Bar', '#off'))); await until('it waits no more', async () => !/waits/.test(await says(x))); assert.equal(await typed(x), 'A shelf for our books'); await p.run((u) => app.sheet.addModel(u), model.url); await until('a model', () => p.run(() => app.models.ready())); await sleep(500); assert.equal(await p.run(() => app.canvas.works.length), n); assert.equal(await typed(x), 'A shelf for our books');
  });
  await check('cancel waiting in one tab, then add a model: a second tab cannot send the old request or erase the draft', async () => {
    await p.run(async () => { await app.sheet.kv.set('servers', []); await app.models.look(); app.sheet.toggle(false); });
    await until('no model again', () => p.run(() => !app.models.ready()));
    await box(x); await p.key('Enter'); await until('pending', () => p.run(() => !!app.canvas.keptFor('_piece:bar').wanted));
    await p.run(() => app.canvas.saveNow()); const before = model.asked.length;
    const other = await x.c.open(await p.run(() => location.href));
    try {
      await until('also waiting', () => other.run(() => globalThis.app?.canvas.bar?.seen && !!app.canvas.keptFor('_piece:bar').wanted).catch(() => false));
      await until('the other bar is waiting', () => other.inside('Bar', () => /waits for a model/.test(document.querySelector('#says').innerText)).catch(() => false));
      await p.send('Page.bringToFront'); await p.inside('Bar', () => document.querySelector('#off').click());
      await until('taken back', () => p.run(() => !app.canvas.keptFor('_piece:bar').wanted)); await p.run(() => app.canvas.saveNow());
      await other.send('Page.bringToFront'); await other.run((u) => app.sheet.addModel(u), model.url);
      await until('other tab knows the model', () => other.run(() => app.models.ready())); await sleep(900);
      assert.equal(model.asked.length, before);
      assert.equal(await other.run(async () => (await app.canvas.keep.get()).kept['_piece:bar'].draft), 'A shelf for our books');
      assert.equal(await other.inside('Bar', () => document.querySelector('textarea').value), 'A shelf for our books');
    } finally { await other.close(); }
  }, 25_000);
  await x.end(); model.close();
};

sections.weak = async () => {
  const model = await fakeModel([[/./, html('Clock | 300x200', '<script>nothing.at.all();</script>')]]), x = await visit('weak', { model }), { p } = x;
  await check('when a model does not manage, another one is a press away, and the words are still there', async () => {
    await x.say('A clock with hands'); await x.idle(); const w = await x.last(); assert.equal(w.ok, false); assert.match(w.says, /It did not work after \d tries/); assert.equal(await p.run(() => app.canvas.works[0].why), 'model'); await until('it is offered', async () => /Another model/.test(await says(x))); await x.shot('weak'); assert.equal(await typed(x), 'A clock with hands');
    await p.click(...(await p.find('Bar', '#stop', 'Another model'))); await until('the choice of models', () => panel(x)); assert.equal(await p.run(() => { const at = document.querySelector('#sheet [data-part=model]').getBoundingClientRect(), all = document.querySelector('#sheet').getBoundingClientRect(); return at.top >= all.top - 1 && at.top < all.bottom - 60; }), true, 'that part is in view'); assert.equal(await says(x), '', 'and the bar is quiet again');
  }, 40_000);
  await x.end(); model.close();
};

sections.second = async () => {
  let task;
  const kindIn = (code, kind) => new RegExp(`['"\x60](${kind}\\d+)(?:['"\x60:]|$)`).exec(code)?.[1];
  const x = await visit('second', { size: [1500, 1000] }), { p } = x, cards = (n) => p.inside(n, () => document.querySelectorAll('.task').length), cut = (n) => until(`${n} runs`, () => p.run((n) => [...app.canvas.frames.values()].some((f) => f.name === n && f.seen), n));
  await check('a second board: it is asked whether it shows the same or begins empty, and an empty one has cards of its own', async () => {
    const was = await cards('Board'); assert(was > 3); await add(x, 'Board'); await until('asked', () => dialog(x)); assert.match(await dialog(x), new RegExp(`Another Board .*Board is here already, with ${was} cards\\. The new one can show the same, or begin empty with cards of its own\\. Show the same Begin empty`)); await sleep(300); await x.shot('second-ask'); await answer(x, 'Begin empty'); await until('it is there', () => x.piece('Board 2')); await cut('Board 2'); assert.equal(await cards('Board 2'), 0);
    task = kindIn((await x.piece('Board 2')).code, 'task'); assert.match(task, /^task\d+$/);
    await p.inside('Board 2', (kind) => space.add(kind, { title: 'Buy paint', state: 'next' }), task); await until('it shows it', async () => (await cards('Board 2')) === 1); await sleep(200); assert.equal(await cards('Board'), was, 'the first one does not'); assert.equal((await kinds(x))[task], 1);
    await sleep(700); await x.still(); await p.click(...(await p.find('Board 2', '.add'))); await p.type('And brushes'); await p.key('Enter'); await until('its own way to add writes there too', async () => (await kinds(x))[task] === 2); assert.equal((await kinds(x)).task, was);
  });
  await check('Copy explains shared records first; a separate Board gets its own list even from the same starting state', async () => {
    const copy = async () => {
      await p.run(() => {
        const c = app.canvas;
        c.openMenu(c.pieces().find((q) => q.name === 'Board 2'), document.body);
        [...c.menu.querySelectorAll('button')].find((b) => b.textContent === 'Organize').click();
        [...c.menu.querySelectorAll('button')].find((b) => b.textContent === 'Make a copy').click();
      });
      assert.match(await dialog(x), /same records/);
      assert(!await x.piece('Board 2 copy'));
    };
    const remove = async () => { await p.run((id) => app.canvas.remove(id), (await x.piece('Board 2 copy')).id); };
    await copy(); await answer(x, 'Show the same'); await cut('Board 2 copy');
    assert.equal(await cards('Board 2 copy'), 2); await remove();
    const used = new Set([task]);
    for (let i = 0; i < 2; i++) {
      await copy(); await answer(x, 'Begin empty'); await cut('Board 2 copy');
      const own = kindIn((await x.piece('Board 2 copy')).code, 'task');
      assert(own && !used.has(own)); used.add(own);
      assert.equal(await cards('Board 2 copy'), 0); await remove();
    }
  });
  await check('one that shows the same says so in its menu, and when it goes, where its cards still are', async () => {
    await add(x, 'Board'); await until('asked', () => dialog(x)); assert.match(await dialog(x), /There are some here already\..*Board \d+ cards Show the same Board 2 2 cards Show the same Begin empty/); await x.shot('second-several'); await p.run(() => document.querySelectorAll('.dialog .item button')[1].click()); await until('it is there', () => x.piece('Board 3')); await cut('Board 3'); await until('it shows the same', async () => (await cards('Board 3')) === 2);
    const { id } = await x.piece('Board 3'); await p.run((id) => app.canvas.menuFor?.(id), id); const words = await p.run((id) => { const c = app.canvas; return c.sharing(c.piece(id)).map((o) => o.name); }, id); assert.deepEqual(words, ['Board 2']); await p.run((id) => app.canvas.remove(id), id); await until('it says so', () => p.run(() => [...document.querySelectorAll('.note')].some((n) => /Removed Board 3\. What was in it is still in Board 2\./.test(n.innerText)))); await p.run(() => app.canvas.remove(app.canvas.pieces().find((q) => q.name === 'Board').id)); await sleep(200); assert(!(await p.run(() => [...document.querySelectorAll('.note')].some((n) => /Removed Board\. What/.test(n.innerText)))), 'the first one was alone with its cards');
  });
  await check('what an earlier tool left behind is not lost, and does not turn up unasked', async () => { await add(x, 'Board'); await until('asked', () => dialog(x)); assert.match(await dialog(x), /An earlier Board \d+ cards Show the same Board 2 2 cards/); await answer(x, '×'); await sleep(150); assert.equal(await dialog(x), null); assert.equal(await p.run(() => app.canvas.pieces().filter((q) => /^Board/.test(q.name)).length), 1, 'nothing was added'); });
  await check('two quick presses ask once, and what begins empty has records of its own, even if somebody else put one there while it was asked', async () => {
    await p.run(() => { app.sheet.toggle(true); const b = [...document.querySelectorAll('#sheet [data-part=ready] button')].find((b) => b.textContent === 'Board'); b.click(); b.click(); }); await until('asked', () => dialog(x)); await sleep(150); assert.equal(await p.run(() => document.querySelectorAll('.dialog').length), 1);
    const free = await p.run(() => { const all = [...app.space.state.kinds().keys()], c = app.canvas.pieces().find((q) => q.name === 'Board 2').code; let n = 1; while (all.includes('task' + (n > 1 ? n : '')) || app.canvas.pieces().some((q) => q.code.includes(`'task${n > 1 ? n : ''}'`))) n++; return app.space.set({ '_piece:bo': { name: 'The one of Bo', code: c.replaceAll(/'task\d+'/g, `'task${n}'`), x: 0, y: 4000, w: 500, h: 400 } }).then(() => n); });
    await answer(x, 'Begin empty'); await until('it is there', () => p.run(() => app.canvas.pieces().filter((q) => /^Board/.test(q.name)).length === 2)); await sleep(200); assert.equal(await p.run(() => app.canvas.pieces().filter((q) => /^Board/.test(q.name)).length), 2, 'one, not two'); const name = await p.run(() => app.canvas.pieces().filter((q) => /^Board/.test(q.name) && q.name !== 'Board 2')[0].name), code = (await x.piece(name)).code; const other = kindIn(code, 'task'); assert(other && other !== task && other !== `task${free}`, `it works on ${other}`);
    await p.run((name) => app.space.set(Object.fromEntries(app.canvas.pieces().filter((q) => q.id === '_piece:bo' || q.name === name).map((q) => [q.id, { $gone: true }]))), name);
  });
  await check('what an earlier whiteboard left is offered again, even if it has notes and not one line', async () => {
    await add(x, 'Whiteboard'); await until('it is there', () => x.piece('Whiteboard')); await cut('Whiteboard'); await p.inside('Whiteboard', () => document.querySelector('#an').click()); await until('a note', async () => (await kinds(x)).note === 1); const { id } = await x.piece('Whiteboard'); await p.run((id) => app.canvas.remove(id), id); await until('gone', async () => !(await x.piece('Whiteboard')));
    await add(x, 'Whiteboard'); await until('asked', () => dialog(x)); assert.match(await dialog(x), /What was in an earlier one is still here\. The new one can show the same, or begin empty with lines of its own\. Show the same Begin empty/); await answer(x, 'Show the same'); await until('it is back', () => x.piece('Whiteboard')); await cut('Whiteboard'); await until('with its note', () => p.inside('Whiteboard', () => document.querySelectorAll('textarea').length === 1));
    await p.run((id) => app.space.set({ [id]: { $gone: true }, ...Object.fromEntries(app.space.state.list('note').map((n) => [n.id, { $gone: true }])) }), (await x.piece('Whiteboard')).id); await sleep(200);
  });
  await check('every ready-made tool can be there twice, and neither copy writes or hears what belongs to the other', async () => {
    const names = ['Whiteboard', 'Notes', 'Decide', 'Timer', 'Jam', 'Duel', 'Deep zoom', 'Studio']; await p.run(() => { app.sheet.toggle(false); app.canvas.models = app.canvas.models; });
    for (const n of names) { await add(x, n); await until(`${n} is there`, () => x.piece(n)); await add(x, n); await until(`${n} again`, () => dialog(x)); await answer(x, 'Begin empty'); await until(`${n} 2 is there`, () => x.piece(`${n} 2`)); } await p.run(() => app.canvas.fit(false)); for (const n of names) for (const m of [n, `${n} 2`]) await cut(m);
    const all = await p.run((names) => names.map((n) => { const c = app.canvas, [a, b] = [n, `${n} 2`].map((m) => c.pieces().find((q) => q.name === m)), topics = (t) => [...new Set([...t.matchAll(/\b(?:say|hear)\(['"`]([a-z]+\d*)/g)].map((m) => m[1]))]; return { n, ours: c.ours(b.code), same: c.sharing(b).map((o) => o.name), both: topics(a.code).filter((t) => topics(b.code).includes(t)), talks: topics(b.code).length }; }), names);
    for (const r of all) assert.deepEqual([r.ours, r.same, r.both], [true, [], []], JSON.stringify(r)); assert(all.filter((r) => r.talks).length >= 5); await x.shot('second-all');
    const seen = await p.run(() => app.canvas.running().filter((f) => !f.dock).map((f) => [f.name, f.problems?.length ?? 0])); assert(seen.every(([, n]) => !n), JSON.stringify(seen));
    // Each of them is used once, and only its own kinds of records come of it.
    const before = await kinds(x), use = async (n, run, base) => { const kind = kindIn((await x.piece(n)).code, base); assert(kind, n); await p.inside(n, run); await until(`${n} writes ${kind}`, async () => ((await kinds(x))[kind] ?? 0) > (before[kind] ?? 0)); };
    await use('Timer 2', () => document.querySelector('#start').click(), 'timer'); await use('Notes 2', () => document.querySelector('#newPg2').click(), 'page'); await use('Jam 2', () => [...document.querySelectorAll('button')].find((b) => /Kick, step 5/.test(b.ariaLabel ?? '')).click(), 'step'); await use('Duel 2', () => [...document.querySelectorAll('button')].find((b) => /Seat 1/.test(b.textContent)).click(), 'duel'); await use('Whiteboard 2', () => document.querySelector('#an').click(), 'note');
    const now = await kinds(x); for (const k of ['timer', 'page', 'para', 'step', 'duel', 'note', 'opt', 'poll', 'solid', 'zoomplace']) assert.equal(now[k] ?? 0, before[k] ?? 0, `${k}: nothing was written for the first one`);
  }, 90_000);
  await check('a second one is kept up to date like the first: made with an earlier version, it runs as it is today', async () => {
    const app_ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), old = (file) => { try { return execFileSync('git', ['show', `v0.0.6:./src/pieces/${file}.html`], { cwd: app_, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } }, was = old('board'); if (!was) return 'no history here to look through'; const code = was.replace(/^<!-- piece: .*\n/, '').replaceAll("'task'", "'task4'").replaceAll("className: 'task4'", "className: 'task'");
    const [is, ours, mine] = await p.run((code) => { const c = app.canvas, now = c.renewed(code); return [now !== code && now === app.canvas.pieces().find((q) => q.name === 'Board 2').code.replaceAll(/'task\d+'/g, "'task4'"), c.ours(now), c.ours(`${now}<!-- mine -->`)]; }, code); assert.deepEqual([is, ours, mine], [true, true, false]);
  });
  await x.end();
};

const found = (x) => x.p.run(() => { const e = document.querySelector('#finder'); if (e.hidden) return null; const out = {}; let of = null; for (const n of document.querySelector('#found').children) { if (n.tagName === 'H3') out[(of = n.textContent)] = []; else if (n.tagName === 'BUTTON') out[of].push([n.querySelector('span').textContent, n.querySelector('small')?.textContent ?? ''].join(' | ')); else out.says = n.textContent; } return out; });
const seek = async (x, words) => { if (!(await found(x))) await x.p.key('f', 2); await until('the box is open', () => found(x)); await x.p.run(() => { const i = document.querySelector('#finder input'); i.focus(); i.select(); }); await x.p.type(words); await sleep(60); return found(x); }, marked = (x, n) => x.p.inside(n, () => document.getAnimations().map((a) => a.effect.target.dataset?.record).filter(Boolean));
/** Somebody on their own is not shown what only a group needs; and what one has several of is told apart by its name. */
sections.alone = async () => {
  const a = await visit('alone'), parts = () => a.p.run(() => { app.sheet.toggle(true); return [...document.querySelectorAll('#sheet [data-part]')].map((e) => e.dataset.part); });
  await check('whoever is alone here reads nothing about heavy work; with somebody else here, or once they have said that they help, it is there', async () => {
    assert((await parts()).includes('machines')); assert(!(await parts()).includes('heavy')); if (process.env.SHOTS) await a.shot('alone');
    const b = await visit('alone-bo', { url: here(await a.p.run(() => app.space.invite()), a.home), who: 'Bo' }); await until('with Bo', async () => (await parts()).includes('heavy')); await b.end();
  });
  await check('one’s first canvas has one’s own name, and each further one a name of its own', async () => {
    const name = () => a.p.run(() => app.sheet.title), next = async (want) => { let waited = false; await a.p.run(() => { globalThis.was = true; app.sheet.create(); }); await until(want, () => a.p.run((w) => [!globalThis.was && globalThis.app?.sheet?.title === w && app.canvas.frames.size >= 4, /Getting/.test(document.querySelector('#welcome')?.innerText ?? '')], want).then(([there, waits]) => { waited ||= waits; return there; }).catch(() => false), 20_000); assert(!waited, 'it waits for others, who can have nothing of it'); await until('the program on this computer holds it, like the first one', () => a.p.run(() => [...app.space.state.records.keys()].some((k) => k.startsWith('_canvas:home-')))); };
    assert.equal(await name(), 'Ana’s canvas'); await next('New canvas'); await next('New canvas 2'); assert.deepEqual(await a.p.run(async () => (await app.sheet.spaces.all()).map((s) => s.name).sort()), ['Ana’s canvas', 'New canvas', 'New canvas 2']);
  });
  await a.end();
};
sections.find = async () => {
  const model = await fakeModel([[/./, 'You could try a list.']]), x = await visit('find', { model, size: [1500, 1000] }), { p } = x;
  await check('Ctrl F finds a card by its words, goes to its tool, and marks it there', async () => {
    await x.nobody(); await p.click(700, 960 - 40); await p.key('f', 2); await until('the box is open', () => found(x)); assert.deepEqual(await found(x), { Tools: ['Board | '] }, 'with nothing typed yet, the tools'); await x.shot('find-1');
    const all = await seek(x, 'somebody TOP'); assert.deepEqual(all, { Records: ['Invite somebody, at the top right | Board'] }, JSON.stringify(all)); await x.shot('find-2'); await p.key('Enter'); assert.equal(await found(x), null); await until('it is marked', async () => (await marked(x, 'Board')).length === 1); assert.equal(await p.run(() => app.canvas.piece(app.canvas.focused).name), 'Board'); await x.shot('find-3');
  });
  await check('what stands on a page that is not open is found too, and the page is opened; accents and capitals do not matter', async () => {
    await add(x, 'Notes'); await until('Notes', () => x.piece('Notes')); await until('it runs', () => p.run(() => [...app.canvas.frames.values()].some((f) => f.name === 'Notes' && f.seen))); await p.run(() => app.space.set({ 'page:a': { title: 'Trip', rank: 1 }, 'para:a': { page: 'page:a', rank: 1, text: 'We meet at the Café Müller, by the river' }, 'page:b': { title: 'Money', rank: 2 }, 'para:b': { page: 'page:b', rank: 1, text: 'Forty each' } }));
    await until('both pages', () => p.inside('Notes', () => document.querySelectorAll('.pg').length === 2)); await p.inside('Notes', () => [...document.querySelectorAll('.pg')].find((b) => /Money/.test(b.textContent)).click()); await until('the other one is open', () => p.inside('Notes', () => /Forty/.test(document.querySelector('#paras').innerText)));
    assert.deepEqual(await seek(x, 'cafe muller'), { Records: ['We meet at the Café Müller, by the river | Notes'] }); await p.key('Enter'); await until('its page is open', () => p.inside('Notes', () => /Café Müller/.test(document.querySelector('#paras').innerText))); await until('and it is marked', async () => (await marked(x, 'Notes')).includes('para:a'));
  });
  await check('from inside a tool too; Escape empties the box, then closes it, and one goes on writing where one was', async () => {
    await sleep(400); await x.still(); await p.click(...(await p.find('Notes', '#ptitle'))); await sleep(150); await p.key('f', 2); await until('the box is open', () => found(x)); await p.type('zebra'); await sleep(60); assert.deepEqual(await found(x), { says: 'Nothing here has these words.' }); await p.key('Escape'); assert.deepEqual(Object.keys(await found(x)), ['Tools']); await p.key('Escape'); assert.equal(await found(x), null); await sleep(150); await p.type('!'); await until('it lands in the title', () => p.inside('Notes', () => document.querySelector('#ptitle').value.includes('!')));
  });
  await check('what was asked for is found again in the chat; people and machines; and a tool that is not here yet', async () => {
    await x.nobody(); await x.say('What would suit a birthday?'); await x.idle(); for (let i = 0; i < 3; i++) { await x.say(`Something else, number ${i}`); await x.idle(); } const all = await seek(x, 'birthday'); assert.deepEqual(all, { 'Asked for': ['What would suit a birthday? | You'] }); await p.key('Enter'); await until('the chat shows it', () => p.run(() => { const c = document.querySelector('#chat'), t = [...c.querySelectorAll('.turn')].find((t) => /birthday/.test(t.innerText))?.getBoundingClientRect(), b = c.querySelector('.body').getBoundingClientRect(); return !c.hidden && t && t.top >= b.top - 2 && t.bottom <= b.bottom + 2; })); await x.shot('find-chat'); await p.run(() => app.sheet.chat.toggle(false));
    assert.deepEqual(await seek(x, 'den'), { 'People and machines': ['Den | here now'] }); assert.deepEqual(await seek(x, 'poll'), { 'Ready to add': ['Decide | Vote together'] }); await p.key('Enter'); await until('it is added', () => x.piece('Decide'));
  });
  await check('the wheel over what was found goes down the list, and leaves the canvas where it is', async () => {
    await p.run(() => app.space.set(Object.fromEntries(Array.from({ length: 34 }, (_, i) => ['task:c' + i, { title: `Contract ${i}`, state: 'idea', rank: i }])))); await seek(x, 'contract'); const at = () => p.run(() => [Math.max(...[...document.querySelectorAll('#finder, #finder *')].map((e) => e.scrollTop)), app.canvas.cam.x, app.canvas.cam.y]), [top, ...cam] = await at(); assert.equal(top, 0);
    const [px, py] = await p.run(() => { const r = document.querySelector('#found').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); await p.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: px, y: py, deltaX: 0, deltaY: 240 }); await until('the list goes down', async () => (await at())[0] > 100, 3000); assert.deepEqual((await at()).slice(1), cam); await p.key('Escape'); await p.key('Escape'); await p.run(() => app.space.undo());
  });
  await check('arrows go from one to the next, and a press beside the box closes it', async () => {
    const all = await seek(x, 'e'); const n = Object.values(all).flat().length; assert(n > 3); const on = () => p.run(() => [...document.querySelectorAll('#found button')].findIndex((b) => b.classList.contains('on'))); assert.equal(await on(), 0); await p.key('ArrowDown'); await p.key('ArrowDown'); assert.equal(await on(), 2); await p.key('ArrowUp'); assert.equal(await on(), 1); assert.equal(await p.run(() => document.querySelector('#finder input').getAttribute('aria-activedescendant')), 'found-1'); await p.click(1200, 30); await until('closed', async () => (await found(x)) === null);
    await seek(x, 'somebody'); await p.run(() => app.canvas.focus(app.canvas.pieces().find((q) => q.name === 'Notes').id)); await sleep(100); assert(await found(x), 'a tool that comes to the front by itself does not take it away'); await p.click(...(await p.run(() => { const r = [...document.querySelectorAll('#stage iframe')].find((f) => f.title === 'Board')?.getBoundingClientRect() ?? { x: 700, y: 400, width: 100, height: 100 }; return [Math.max(480, r.x + 20), Math.min(r.y + r.height - 20, 700)]; }))); await until('a press in a tool does', async () => (await found(x)) === null);
  });
  await check('with a hundred tools and ten thousand records it answers while one types', async () => {
    await p.run(async () => { const v = {}; for (let i = 0; i < 90; i++) v[`_piece:n${i}`] = { name: `Tool number ${i}`, code: `<p>${i}</p><script>space.watch('thing${i % 30}', () => {})<\/script>`, x: (i % 10) * 500, y: 2000 + Math.floor(i / 10) * 400, w: 400, h: 300 }; await app.space.set(v); for (let k = 0; k < 20; k++) { const w = {}; for (let i = 0; i < 500; i++) w[`thing${i % 30}:${k}-${i}`] = { title: `Thing ${k * 500 + i} about something`, note: 'Some words that stand in every one of them' }; await app.space.set(w); } });
    const took = await p.run(() => { const all = []; for (const w of ['thing 9', 'thing 99', 'words nobody', 'number 77', 'e']) { const t = performance.now(); app.sheet.find.look(w); all.push(performance.now() - t); } return all; }); const worst = Math.max(...took); assert(worst < 400, took.map((t) => t.toFixed(0)).join(' ')); const all = await seek(x, 'number 77'); assert.deepEqual(all.Tools, ['Tool number 77 | ']); return `at most ${worst.toFixed(0)} ms`;
  }, 60_000);
  await x.end(); model.close();
  await check('on a phone it is the first thing in the panel', async () => {
    const x = await visit('find-phone', { size: [390, 844], width: 390, height: 844 }), { p } = x; try {
      assert.equal(await p.run(() => document.querySelector('#find').offsetWidth), 0); await p.click(...(await p.run(() => { const r = document.querySelector('#home').getBoundingClientRect(); return [r.x + 30, r.y + 20]; }))); await until('the panel', () => panel(x)); await sleep(250); await x.shot('find-phone-1'); await p.click(...(await p.run(() => { const r = document.querySelector('#sheet .seek').getBoundingClientRect(); return [r.x + 60, r.y + 15]; }))); await until('the box', () => found(x)); assert.equal(await panel(x), false); await p.type('another device'); await sleep(80); await x.shot('find-phone-2');
      await p.click(...(await p.run(() => { const r = document.querySelector('#found button').getBoundingClientRect(); return [r.x + 60, r.y + 10]; }))); await until('it is marked', async () => (await marked(x, 'Board')).length === 1); const seen = await p.inside('Board', () => { const r = document.getAnimations()[0].effect.target.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; }); assert(seen, 'and one sees it'); await x.shot('find-phone-3');
    } finally { await x.end(); }
  }, 40_000);
};

await Promise.all(Object.entries(sections).filter(([n]) => !only.length || only.includes(n)).map(([, run]) => run())); done();
