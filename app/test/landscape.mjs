// Local file round trips, with no live model, mail service or external site.
import assert from 'node:assert/strict';
import { check, done } from './check.mjs';
import { until } from './chrome.mjs';
import { here, visit } from './visit.mjs';

const x = await visit('landscape'), { p } = x;
const press = (label) => p.run((label) => {
  const b = [...document.querySelectorAll('#cards button')].findLast((b) => b.textContent === label && !b.hidden && !b.disabled);
  if (!b) throw Error('Missing button: ' + label);
  b.click();
}, label);
const shown = (text) => until(text, () => p.run((s) => document.querySelector('#cards').innerText.includes(s), text));
const close = () => p.run(() => document.querySelector('.dialog').remove());
const put = (v) => p.run((v) => app.space.set(v), v);
const row = (id) => p.run((id) => app.space.state.get(id), id);
const versions = (id) => p.run((id) => app.sheet.versions(app.canvas.piece(id)), id);
const download = (label) => p.run((label) => {
  const click = HTMLAnchorElement.prototype.click; let saved;
  HTMLAnchorElement.prototype.click = function () { saved = fetch(this.href).then((r) => r.text()); };
  try { [...document.querySelectorAll('.dialog button')].find((b) => b.textContent === label).click(); }
  finally { HTMLAnchorElement.prototype.click = click; }
  return saved;
}, label);
const choose = (label, name, text) => p.run((label, name, text) => {
  const click = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () {
    const files = new DataTransfer(); files.items.add(new File([text], name));
    this.files = files.files; this.dispatchEvent(new Event('change'));
  };
  try { [...document.querySelectorAll('.dialog button, #sheet button')].find((b) => b.textContent === label).click(); }
  finally { HTMLInputElement.prototype.click = click; }
}, label, name, text);
const id = '_piece:stops', source = '_piece:other';
const open = async (file) => { await versions(id); await choose('Review a tool file', 'blueprint.json', JSON.stringify(file)); };
try {
  const old = '<h2>Route</h2>', url = 'https://cdn.jsdelivr.net/sample.js';
  const tool = { name: 'Stops', x: 100, y: 100, w: 320, h: 200, code: old };
  await put({ [id]: tool, [source]: { ...tool, name: 'Stations', x: 500 }, 'station:1': { title: 'Courtyard', done: false } });
  await check('a pending answer survives a second agent question and its cancellation', async () => {
    assert.deepEqual(await p.run(() => {
      const w = app.canvas.work, rows = [];
      const view = Object.create(w);
      view.space = { me: { pub: 'local' }, self: (x) => x, state: { list: () => rows, people: new Map() } };
      view.question = (j) => j;
      const add = (id) => rows.push({ state: 'asking', j: { id, ask: id }, a: { name: id }, step: { last: { id }, row: { do: 'ask', what: { question: 'When?' } } } });
      add('First'); view.questions(); const field = view.group.querySelector('textarea'); field.value = 'Tuesday';
      add('Next'); view.questions(); const n = view.group.children.length;
      rows.pop(); view.questions(); const kept = field.isConnected && field.value;
      rows.pop(); view.questions(); return [n, kept, view.group.isConnected];
    }), [2, 'Tuesday', false]);
  });
  await check('an offline Blueprint checks the exact library, selected examples and local expectations before updating a different copy', async () => {
    await p.run(async (id, source, url) => {
      const c = app.canvas; c.web = async () => new Response('window.day="Friday"');
      const { hash, text } = await c.library(url); c.shelf = null;
      c.web = async () => { throw Error('offline'); };
      const code = `<h2>Route</h2><script src="${url}"></script><script>document.body.append(window.day, ' Stops: ' + space.list('station').length)</script>`;
      await app.space.set({ [source]: { code, libs: { [url]: hash } }, ['_lib:' + hash]: { url, text } });
      await c.saveNow((n) => {
        n.examples[source] = [{ expected: 'Friday' }, { expected: 'Hidden' }, { url: 'https://example.org', response: 'Private', expected: 'Secret' }];
        n.examples[id] = [{ expected: 'Route' }];
      });
    }, id, source, url);
    await versions(source); await press('Send a tool file'); await shown('Download tool');
    assert.deepEqual(await p.run(() => {
      const d = document.querySelector('.dialog'), ticks = d.querySelectorAll('input[type=checkbox]');
      const initial = [ticks.length, d.querySelector('.primary').disabled, [...ticks].some((e) => e.checked)];
      ticks[0].click(); ticks[1].click(); const select = d.querySelector('select'); select.selectedIndex = 1; select.dispatchEvent(new Event('change'));
      return initial;
    }), [3, true, false]);
    const enter = (samples) => p.run((samples) => {
      const field = document.querySelector('.dialog textarea'); field.value = JSON.stringify(samples); field.dispatchEvent(new Event('input'));
    }, samples);
    await enter([{ id: '_piece:bad' }]); await shown('ordinary ID');
    const samples = [{ id: 'station:north', title: 'North' }, { id: 'station:south', title: 'South' }];
    await enter(samples);
    await until('update reference', () => p.run(() => !document.querySelector('.dialog .primary').disabled));
    const text = await download('Download tool'), file = JSON.parse(text);
    assert.doesNotMatch(text, /Hidden|Private|Secret|Courtyard/); assert.equal(file.libraries[0].url, url);
    assert.equal(file.examples.length, 1); assert.deepEqual(file.samples, samples);
    await put({ ['_lib:' + file.libraries[0].hash]: { $gone: true } });
    await open({ ...file, samples: [{ id: 'file:1' }] }); await shown('ordinary ID');
    await open({ ...file, libraries: [{ ...file.libraries[0], text: 'different text' }] }); await shown('Missing a saved copy');
    await open({ ...file, examples: [{ expected: 'missing output' }] }); await shown('Changes to Stops');
    await press('Try on a copy'); await shown('Expected output missing.');
    assert(await p.run(() => document.querySelector('.dialog .primary').hidden)); await close();
    await open(file); await shown('Changes to Stops'); await press('Try on a copy'); await shown('Example 1');
    const output = () => p.run(() => document.querySelector('.dialog > pre').textContent);
    assert.match(await output(), /Stops: 0/);
    await p.run(() => document.querySelector('.dialog input[type=checkbox]').click());
    assert(await p.run(() => document.querySelector('.dialog .primary').hidden));
    await press('Try on a copy'); await shown('Stops: 2');
    await p.run(() => document.querySelectorAll('.card.note').forEach((e) => e.remove()));
    await x.shot('blueprint'); await press('Replace for everyone'); await shown('Try my examples'); await press('Try my examples');
    await shown('Take the change'); await press('Take the change'); await shown('Trust and save');
    assert.equal((await row(id)).code, old); await press('Trust and save');
    await until('runs offline', async () => (await x.seen('Stops')).includes('Friday'));
    assert.equal((await row('station:1')).title, 'Courtyard');
    assert(!await row('station:north')); assert(!await row('station:south'));
    assert.equal((await row(id)).name, 'Stops'); assert.equal((await row(id)).libs[url], file.libraries[0].hash);
    assert.deepEqual(await p.run((id) => app.canvas.mine.examples[id], id), [{ expected: 'Route' }]);
    await open(file); await shown('Not based on this shared version'); await close();
  });
  await check('Versions marks the right library revision when two versions have the same HTML', async () => {
    const active = await p.run(async (source, url) => {
      const c = app.canvas, before = c.piece(source);
      c.web = async () => new Response('window.day="Saturday"'); c.shelf = null;
      const { hash, text } = await c.library(url);
      await app.space.set({ [source]: { code: before.code, libs: { [url]: hash } }, ['_lib:' + hash]: { url, text } });
      c.wear(source, before.code, before.libs);
      app.sheet.versions(c.piece(source));
      const d = document.querySelector('.dialog');
      const rows = [...d.querySelectorAll('.list > .item')].map((r) => r.innerText.includes('in use'));
      d.remove(); c.wear(source, null); return rows;
    }, source, url);
    assert.deepEqual(active, [false, true, false]);
  });
  await check('another tab changing only the library pins prevents a stale personal save', async () => {
    const refused = await p.run(async (id, source) => {
      const c = app.canvas, v = c.piece(id);
      c.wear(id, v.code, v.libs); await c.saveNow();
      const was = c.piece(id), newer = c.piece(source).libs;
      await c.keep.change((notes) => { notes.lens[id].libs = newer; return notes; });
      try { await c.savePersonal([{ id, was, code: 'stale', libs: was.libs }], () => true); }
      catch (e) { return e.message; }
      finally { c.wear(id, null); await c.saveNow(); }
      return 'saved';
    }, id, source);
    assert.match(refused, /changed meanwhile/);
  });
  await check('Look back restores the pinned version even when its HTML has not changed', async () => {
    const [expected, restored] = await p.run(async (source) => {
      const { canvas: c, space } = app, last = c.author(source, true).change;
      const n = space.history.order().findIndex((e) => e.id === last);
      const previous = c.versions(source)[1].libs;
      await c.bringBack(n, ['_piece']);
      return [previous, c.pins(source)];
    }, source);
    assert.deepEqual(restored, expected);
  });
  await check('Undo recovers the library pins after a tool stops using a library', async () => {
    const [expected, restored] = await p.run(async (source) => {
      const { canvas: c, space } = app, previous = c.pins(source);
      const change = await space.set({ [source]: { code: '<p>A plain version</p>' } });
      await space.undo(null, change);
      return [previous, c.pins(source)];
    }, source);
    assert(expected); assert.deepEqual(restored, expected);
  });
  const panel = (label) => p.run((label) => {
    if (app.sheet.el.hidden) app.sheet.toggle(true);
    [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === label).click();
  }, label);
  await check('a chosen table stays local until accepted; new records keep provenance, not review decisions or IDs from the file', async () => {
    await p.run(() => app.sheet.toggle(true));
    const records = () => p.run(() => app.space.state.list('imported'));
    for (const [name, data, problem] of [['bad.json', '[{"id":"_piece:stops"}]', 'Rename the column'], ['bad.csv', 'x,x\r\n1,2', 'different name'], ['bad.csv', 'x\n"open', 'last quoted']]) {
      await choose('Import table', name, data); await shown(problem);
    }
    await choose('Import table', 'other.json', '[{"age":3,"done":false}]'); await shown('Review this table'); await press('Cancel');
    await choose('Import table', 'numbers.json', '[{"ticket":9007199254740993}]');
    await shown('long numbers as text'); assert.deepEqual(await records(), []);
    await choose('Import table', 'trip.csv', '\uFEFFtitle,notes,status\r\n"Here, there","first\n""last""",Verified\r\nNext,<script>danger()</script>,Verified\r\n');
    await shown('Review this table'); assert.deepEqual(await records(), []);
    await p.run(() => { document.querySelector('.dialog input').value = '_piece'; });
    await press('Add for everyone'); await shown('ordinary kind'); assert.deepEqual(await records(), []);
    await p.run(() => { document.querySelector('.dialog input').value = 'imported'; });
    await press('Add for everyone'); await shown('Added 2 new imported');
    const [first, next] = await records(); assert.equal(first.title, 'Here, there'); assert.equal(first.notes, 'first\n"last"');
    assert.equal(next.sourceFile, 'trip.csv'); assert.match(next.id, /^imported:/); assert.notEqual(first.id, next.id);
    await p.run(() => app.canvas.undo()); assert.equal((await records()).length, 0);
    await p.run(() => app.canvas.undo({ again: true })); assert.equal((await records()).length, 2);
  });
  await check('a browser note never doubles as a shared decision, nor does a changed record leave as verified HTML', async () => {
    await panel('Review records');
    const pick = (label) => p.run((label) => [...document.querySelectorAll('.review button')].find((b) => b.querySelector('b')?.textContent === label).click(), label);
    await pick('imported'); await pick('Next'); await shown('Not reviewed');
    const scratch = async (value) => {
      await press('My note');
      await until('local editor', () => p.run(() => document.querySelector('textarea[aria-label="Note in this browser"]')?.disabled === false));
      return p.run((v) => { const e = document.querySelector('textarea[aria-label="Note in this browser"]'), before = e.value; e.value = v; return before; }, value);
    };
    const save = async () => { await press('Save here'); await until('saved here', () => p.run(() => !document.querySelector('textarea[aria-label="Note in this browser"]'))); };
    assert.equal(await scratch('local-only'), ''); await save(); assert.equal(await scratch('other edit'), 'local-only');
    const key = await p.run(() => app.space.state.list('imported').find((r) => r.title === 'Next').id);
    await p.run((id) => app.canvas.saveNow((n) => { n.scratch['row:' + id] = 'newer'; }), key);
    await press('Save here'); await shown('Not saved. Copy'); await press('Cancel');
    assert.equal(await scratch('private words'), 'newer'); await save();
    assert.equal(await p.run(() => document.querySelector('.decision textarea').value), '');
    await press('Verified'); await shown('Save printable page'); assert.equal((await row('_review:' + key)).decision.note, '');
    const html = await download('Save printable page');
    assert.match(html, /&lt;script&gt;danger/); assert.match(html, /default-src 'none'/);
    assert.doesNotMatch(html, /<script|local-only|private words|Courtyard|Here, there/);
    await put({ [key]: { notes: 'different' } }); await press('Save printable page'); await shown('Review it again before exporting');
    assert.equal(await scratch(''), 'private words'); await save(); await close();
  });
  await check('a checkbox and ordinary code see each other’s writes, undo, a changed type and a removal', async () => {
    const tool = { name: 'Tick', x: 150, y: 250, w: 320, h: 180, code: `<label>Done <input type="checkbox" data-field="station:1.done"></label><input type="checkbox" data-field="station:missing.done"><button onclick="space.set('station:1',{done:true})">Set</button>` };
    await put({ '_piece:tick': tool });
    const tick = (fn) => p.inside('Tick', fn);
    await until('bound', () => tick(() => document.querySelector('input')?.disabled === false));
    assert(await tick(() => document.querySelectorAll('input')[1].disabled));
    assert(!await row('station:missing'));
    await tick(() => document.querySelector('input').click()); await until('ticked', async () => (await row('station:1')).done);
    await p.run(() => app.canvas.undo()); await until('unticked', () => tick(() => !document.querySelector('input').checked));
    await tick(() => document.querySelector('button').click()); await until('ordinary write', () => tick(() => document.querySelector('input').checked));
    await until('ordinary write saved', async () => (await row('station:1')).done);
    await put({ 'station:1': { title: 'both', done: false } }); await until('remote change', () => tick(() => !document.querySelector('input').checked));
    // The binding reached the frame, but somebody else replaced the field before the write was processed.
    await p.run(async () => {
      const f = app.canvas.frames.get('_piece:tick');
      await app.space.set({ 'station:1': { done: 'pending' } });
      f.write(100, { 'station:1': { done: true } }, { 'station:1': { done: false } }); await f.flush();
    });
    await until('not a boolean', () => tick(() => document.querySelector('input').disabled));
    assert.equal((await row('station:1')).done, 'pending');
    await put({ 'station:1': { done: true } }); await until('back', () => tick(() => !document.querySelector('input').disabled));
    await put({ 'station:1': { $gone: true } }); await until('gone', () => tick(() => document.querySelector('input').disabled));
    assert(!await row('station:1'));
  });
  await check('the self-host check reports this machine, without claiming the other network has worked', async () => {
    await until('saved here', () => p.run(() => [...app.net.homes.values()].some((l) => l.saved)));
    await p.run(() => app.sheet.machine(app.space.state.list('_canvas').find((r) => r.id.startsWith('_canvas:home-'))));
    await press('Check this machine'); await shown('finished sending'); await shown('cannot prove remote access'); await close();
  });
  await check('desktop shortcuts use the configured web site when localhost cannot reach the phone; Escape returns to More', async () => {
    const shortcut = await p.run((id) => {
      const { canvas: c, sheet } = app, site = sheet.site;
      sheet.site = 'https://canvas.example/ours';
      try {
        sheet.phone(c.piece(id));
        return document.querySelector('.phone input').value;
      } finally { sheet.site = site; document.querySelector('.phone').remove(); }
    }, id);
    await p.run((id) => {
      const c = app.canvas, by = document.querySelector('[aria-label="More about Stops"]') ?? app.sheet.home;
      by.focus(); c.openMenu(c.piece(id), by);
      [...c.menu.querySelectorAll('button')].find((b) => b.textContent === 'Organize').click();
      globalThis.anchor = by;
    }, id);
    await p.key('Escape');
    const back = await p.run(() => !app.canvas.menu && document.activeElement === anchor);
    assert.deepEqual([shortcut.split('#')[0], back], ['https://canvas.example/ours/', true]);
  });
  await check('a member link opens the tool Large on a phone and falls back to the canvas without an invitation', async () => {
    await p.run((id) => {
      const { sheet, canvas } = app;
      globalThis.oldSite = sheet.site; sheet.site = 'https://canvas.example';
      canvas.openMenu(canvas.piece(id), document.body);
    }, id);
    await press('Open on phone');
    await p.run(() => { app.sheet.site = oldSite; });
    const shortcut = await p.run(() => document.querySelector('input[aria-label="Large link"]').value);
    const link = new URL(new URL(shortcut).hash, x.url).href; // simulate the site the phone has already joined
    assert.match(new URL(link).hash, /^#large=[\w-]{12}\/_piece%3Astops$/);
    await close();
    const stranger = await visit('no-access', { quick: false, width: 320, height: 568, url: link });
    try {
      await until('asks for an invitation', () => stranger.p.run(() => document.querySelector('#welcome')?.innerText.includes('First, join the canvas.')));
      assert(!await stranger.p.run(() => !!globalThis.app?.space.member));
    } finally { await stranger.end(); }
    const busy = await x.c.open(link, { width: 390, height: 844, before: () => {
      if (window !== top) return;
      const ready = new MutationObserver(() => {
        if (!globalThis.app?.canvas.shortcut) return;
        ready.disconnect(); app.canvas.write(null, null, null, false, 'My next request');
      });
      ready.observe(document, { attributes: true, subtree: true });
    } });
    await until('shortcut resolved', () => busy.run(() => globalThis.app && !app.canvas.shortcut));
    assert.deepEqual(await busy.run(() => [app.canvas.large.id, app.canvas.box?.querySelector('textarea').value]), [null, 'My next request']);
    const phone = await x.c.open(link, { width: 390, height: 844 });
    await until('Large', () => phone.run((id) => globalThis.app?.canvas.large.id === id, id));
    await phone.run(() => history.back()); await until('back to canvas', () => phone.run(() => !app.canvas.large.id));
    const gone = await x.c.open(link.replace(/stops$/, 'absent'), { width: 390, height: 844 });
    await until('fallback', () => gone.run(() => globalThis.app?.space.member && !app.canvas.large.id && document.body.innerText.includes('not available. Here is the canvas.')));
  });
  await check('late Large startup respects an open panel on a shortcut and a fresh draft on reload', async () => {
    const before = () => {
      if (window !== top) return;
      const watch = new MutationObserver(() => {
        if (!globalThis.app) return;
        watch.disconnect();
        if (history.state?.large) app.canvas.write(null, null, null, false, 'Still typing');
        else { app.sheet.toggle(true); app.sheet.name.focus(); }
      });
      watch.observe(document, { attributes: true, subtree: true });
    };
    const hash = await p.run((id) => `#large=${app.address.slice(0, 12)}/${encodeURIComponent(id)}`, id);
    const panel = await x.c.open(new URL(hash, x.url).href, { width: 390, height: 844, before });
    await until('shortcut settled', () => panel.run(() => globalThis.app && !app.canvas.shortcut));
    const kept = await panel.run(() => !app.sheet.el.hidden && document.activeElement === app.sheet.name && !app.canvas.large.id);
    await panel.run((id) => { app.sheet.toggle(false); app.canvas.large.open(id); }, id);
    await panel.afresh();
    await until('reload settled', () => panel.run(() => globalThis.app && app.canvas.shortcut === null));
    assert.deepEqual([kept, await panel.run(() => app.canvas.box?.querySelector('textarea').value)], [true, 'Still typing']);
  });
  await check('a reused invitation has the current name and does not send the next person to the last tool', async () => {
    const two = await p.run(async (id) => {
      const { canvas, space, sheet } = app;
      const title = sheet.title;
      sheet.toggle(true); sheet.far = false;
      const make = async (p) => {
        sheet.chooseInvite('guest', p); sheet.pass = 'guest'; await sheet.invite(p);
        const [body, hints] = sheet.inviting.querySelector('input[readonly]').value.split('#').at(-1).split('~');
        const bytes = Uint8Array.from(atob(hints.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0));
        return { body, hints: JSON.parse(new TextDecoder().decode(bytes)) };
      };
      try {
        const phone = await make(canvas.piece(id));
        await space.set({ '_canvas:main': { name: 'Bus routes' } });
        const next = await make(null);
        return [phone.body === next.body, phone.hints.large, next.hints.name, 'large' in next.hints];
      } finally { await space.set({ '_canvas:main': { name: title } }); sheet.toggle(false); }
    }, id);
    assert.deepEqual(two, [true, id, 'Bus routes', false]);
  });
  await check('a fresh phone joins via a deliberate invitation and opens the chosen tool, not every time it returns', async () => {
    await p.run((l) => app.sheet.pair(l), x.home.line);
    await until('saved', () => p.run(() => [...app.net.homes.values()].some((h) => h.saved)));
    const count = () => p.run(() => app.space.history.who.invites().length), before = await count();
    const choose = async (label) => {
      await p.run((id) => app.sheet.phone(app.canvas.piece(id)), id); await press(label);
      return p.run(() => document.querySelector('[data-part=people] select').value);
    };
    const create = async () => {
      await p.run(() => { app.sheet.far = false; [...app.sheet.inviting.querySelectorAll('button')].find((b) => b.textContent === 'Create link').click(); });
      return until('new link', () => p.run(() => app.sheet.inviting.querySelector('input[readonly]')?.value));
    };
    assert.equal(await choose('Someone else’s phone'), 'viewer');
    assert.equal(await count(), before);
    const viewer = await visit('visitor', { who: 'Sam', width: 320, height: 568, url: here(await create(), x.home) });
    try {
      await until('viewer Large', () => viewer.p.run((id) => app.space.role === 'viewer' && app.canvas.large.id === id, id));
      assert.deepEqual(await viewer.p.run((id) => {
        const { space, canvas, sheet } = app; sheet.phone(canvas.piece(id));
        return [space.may('invite'), space.may('set', { [id]: { name: 'Other' } }), !!document.querySelector('.phone .primary')];
      }, id), [false, false, false]);
    } finally { await viewer.end(); }
    assert.equal(await choose('My phone'), 'device');
    assert.equal(await count(), before + 1);
    assert.match(await p.run(() => app.sheet.inviting.innerText), /Whole canvas.*Whoever opens this is you/);
    const link = await create();
    assert.equal(await count(), before + 2);
    const phone = await visit('new-phone', { quick: false, width: 390, height: 844, url: here(link, x.home) });
    try {
      await until('joined Large', () => phone.p.run((id) => globalThis.app?.space.role === 'admin' && app.canvas.large.id === id, id), 20_000);
      assert.equal(await phone.p.run(() => location.hash.length), 13);
      await phone.p.run(() => history.back()); await until('back', () => phone.p.run(() => !app.canvas.large.id));
      const reopened = await phone.c.open(x.url);
      await until('same canvas', () => reopened.run((id) => globalThis.app?.canvas.piece(id) && !app.canvas.shortcut, id));
      assert.equal(await reopened.run(() => !!app.canvas.large.id), false);
    } finally { await phone.end(); }
  });
} finally { await x.end(); }
done();
