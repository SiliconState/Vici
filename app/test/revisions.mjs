// Regression fixtures for real host actions, using only scripted model replies.
import assert from 'node:assert/strict';
import { check, done } from './check.mjs';
import { until } from './chrome.mjs';
import { html, visit } from './visit.mjs';
import { fakeModel } from './fake-model.mjs';
import { compare, prepare } from '../src/canvas/make.mjs';
import { readAnswer } from '../src/canvas/guide.mjs';
import { session } from '../src/canvas/session.mjs';

await check('tagged rows with the same text are still two different rows', () => {
  const rows = ['a', 'b'].map((id) => ({ id: 'shift:' + id, title: 'Stage hand' }));
  const see = (records) => ({ text: 'Stage hand', records });
  const { lost } = compare({ rows: () => rows }, { kinds: ['shift'] }, see(rows.map((r) => r.id)), see(['shift:a']));
  assert.deepEqual(lost.map((x) => x.id), ['shift:b']);
});
await check('two parts blocks naming one tool do not schedule competing writes', () => {
  const { parts } = readAnswer('```parts\nClock: big\nBudget: small\n```\n```parts\nclock: blue\n   with seconds\n```');
  assert.deepEqual(parts.map((p) => p.what), ['big blue with seconds', 'small']);
});
await check('Make reserves sample space for named records, not private records or schema-only values', () => {
  const rows = new Map(Array.from({ length: 2200 }, (_, i) => [`booking:${i}`, { id: `booking:${i}`, price: 10, text: 'old' }]));
  rows.get('booking:0').text = 'just corrected';
  rows.set('_review:booking:0', { id: '_review:booking:0', note: 'private note' });
  const state = { get: (id) => rows.get(id), kinds: () => [['booking', 2200], ['_review', 1]], list: (kind, n) => [...rows.values()].filter((r) => r.id.startsWith(kind + ':')).slice(-n) };
  const host = { space: { state, everyone: () => [] }, pieces: () => [], hidden: () => false, nameOf: () => 'Ana', models: {} };
  const unusual = 'booking:7 ½, "West"';
  rows.set(unusual, { id: unusual, text: 'side entrance' });
  const exact = prepare(host, { text: `For ${JSON.stringify(unusual)}, explain` });
  assert.equal(exact.kinds[0].requested, 1);
  assert.equal(exact.kinds[0].rows.at(-1).id, unusual);
  rows.delete(unusual);
  const context = () => prepare(host, { text: 'Show booking:0, booking:3 and booking:7. _review:booking:0' });
  for (const room of [60_000, 150_000]) {
    host.models.room = () => room;
    const { messages, seen } = context(), sample = seen.find((s) => s.what === 'records').kinds[0].rows;
    assert.match(messages[0].content, /just corrected/); assert.doesNotMatch(messages[0].content, /private note/);
    for (const n of [0, 3, 7]) assert.equal(sample.filter((r) => r.id === `booking:${n}`).length, 1);
    assert(messages[0].content.length < 7000);
  }
  host.models.schemaOnly = true;
  assert.doesNotMatch(context().messages[0].content, /just corrected|private note|THE RECORDS/);
});
await check('follow-ups sample the recent tool, explicit choices take precedence and a plain summary gets records', () => {
  const pieces = ['List', 'Map'].map((name, i) => ({ id: '_piece:' + i, name, shared: `space.watch('${i ? 'place' : 'item'}', draw)` }));
  const state = { records: new Map(), get() {}, kinds: () => [['item', 1], ['place', 1]], list: (k) => [{ id: k + ':1', title: 'sample of ' + k }] };
  const host = { space: { state, everyone: () => [] }, pieces: () => pieces, hidden: () => false, nameOf: () => 'Ana', models: {} };
  for (const [text, target, want] of [['Add a due date', null, ['item']], ['Show Map', null, ['place']], ['Use both Map and List', null, ['item', 'place']], ['Make it larger', pieces[1], ['place']], ['Summarize today', null, ['item', 'place']]]) {
    for (const schemaOnly of [false, true]) {
      host.models.schemaOnly = schemaOnly;
      const { messages, seen } = prepare(host, { text, target, recent: pieces[0] });
      assert.deepEqual(seen.find((x) => x.what === 'records')?.kinds.map((k) => k.kind) ?? [], schemaOnly ? [] : want);
      for (const k of ['item', 'place']) assert.equal(messages[0].content.includes('sample of ' + k), !schemaOnly && want.includes(k));
    }
  }
});
await check('a personal multipart turn cannot resume against different local code under the same shared revision', async () => {
  const canvas = { space: { address: 'sample', me: { pub: 'me' } } }, signal = new AbortController().signal;
  const target = { id: 'one', from: 'shared', code: 'old private version' };
  const context = { system: 'guide', text: 'larger', part: { of: 'change both' }, pieces: [target] };
  const open = (saved) => session(canvas, 'id', context, { just: true, target }, signal, saved);
  const old = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  let receipt;
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { setItem: (_, value) => { receipt = JSON.parse(value); }, removeItem() {} } });
  try {
    const first = await open(); first.turn({ round: 1 }).keep({ call: 'one' }); first.close();
    assert(!JSON.stringify(receipt).includes(target.code));
    context.pieces.push({ id: 'two', from: 'new' }); (await open(receipt)).close();
    context.schemaOnly = true;
    await assert.rejects(open(receipt), /context changed/);
    context.schemaOnly = false;
    target.libs = { chart: 'new version' };
    await assert.rejects(open(receipt), /context changed/);
    delete target.libs;
    target.code = 'another personal edit';
    await assert.rejects(open(receipt), /context changed/);
  } finally {
    if (old) Object.defineProperty(globalThis, 'sessionStorage', old); else delete globalThis.sessionStorage;
  }
});
let reply;
const model = await fakeModel([[/./, (prompt) => typeof reply === 'function' ? reply(prompt.split('THE REQUEST').at(-1)) : reply]]);
const x = await visit('revisions', { model }), { p } = x;
const put = (v) => p.run((v) => app.space.set(v), v);
const row = (id) => p.run((id) => app.space.state.get(id), id);
const press = (label) => p.run((label) => [...document.querySelectorAll('#cards button')].find((b) => b.textContent === label).click(), label);
const shown = (text) => until(text, () => p.run((s) => document.querySelector('#cards').innerText.includes(s), text));
const add = async (name) => {
  await p.run((n) => { app.sheet.toggle(true); [...document.querySelectorAll('[data-part=ready] button')].find((b) => b.textContent === n).click(); }, name);
  await until(name, () => x.seen(name));
};
const a = '_piece:one', b = '_piece:two', body = '<h1>Original</h1>', piece = (name, x) => ({ name, code: body, x, y: 100, w: 300, h: 220 });
try {
  await put({ [a]: piece('Stops', 20), [b]: piece('Routes', 340) });
  await until('model', () => p.run(() => app.models.ready()));
  await check('lending and helping last one tab, but a stop reaches all tabs and survives unrelated saves', async () => {
    const two = await x.c.open(await p.run(() => location.href), { width: 1200, height: 800 });
    try {
      await until('second canvas', () => two.run(() => !!globalThis.app?.canvas?.loans).catch(() => false));
      const share = (page, on) => page.run(async (on) => {
        const c = app.canvas; await c.together.helps(on); await c.loans.turn({ lends: {} }, { free: on, paid: on }); await c.saveNow();
      }, on);
      const off = (page) => page.run(() => !app.space.offers.all && !app.canvas.mine.lends.free && !app.canvas.mine.lends.paid && !app.space.offers.think?.some((r) => r.all));
      await share(p, true); assert(await off(two)); await share(two, true); assert(!await off(two));
      await share(p, false); await until('stop', () => off(two)); await two.run(() => app.canvas.saveNow());
      assert(await p.run(async () => { const n = await app.canvas.keep.get(); return !n.lends && !n.helps && ['free', 'paid', 'helps'].every((k) => typeof n.sharing[k] === 'string'); }));
      await share(two, true); await two.afresh(); await until('no on after reload', () => off(two).catch(() => false));
    } finally { await two.close(); await p.send('Page.bringToFront'); }
  });
  await check('closing Look back or returning to Now cancels the queued scrub', async () => {
    for (const back of [false, true]) assert(await p.run(async (back) => {
      const { canvas, sheet } = app;
      if (back) canvas.look(1);
      sheet.toggle(true); const slider = sheet.body.querySelector('[aria-label="Look back"]');
      slider.value = 1; slider.oninput();
      if (back) [...sheet.body.querySelectorAll('button')].find((b) => b.textContent === 'Back to now').click();
      else sheet.toggle(false);
      await new Promise((ok) => setTimeout(ok, 200)); const now = !canvas.looking; sheet.toggle(false); return now;
    }, back));
  });
  await check('Combine refuses a replacement or mixed reply and accepts a single new tool', async () => {
    const combine = async (answer) => {
      reply = answer;
      await p.run((a, b) => {
        const c = app.canvas; c.combine(c.piece(a), { x: 10, y: 10 });
        c.box.querySelector('select').value = b; c.box.querySelector('.primary').click();
      }, a, b);
      await until('combine ends', () => p.run(() => app.canvas.works[0]?.on === false));
      return p.run(() => app.canvas.works[0].ok);
    };
    const wrong = html('Stops', '<p>Wrong</p>'), right = html('Trip', '<p>New</p>');
    assert.equal(await combine(wrong), false);
    assert.equal(await combine(wrong + '\n' + right), false);
    assert(!(await x.piece('Trip')));
    assert(await combine(right)); assert(await x.piece('Trip'));
    assert.equal((await row(a)).code, body); assert.equal((await row(b)).code, body);
  });
  await check('opening Rename and leaving it untouched keeps the latest tool name', async () => {
    await p.run((id) => { app.sheet.toggle(false); app.canvas.show(id); }, a); await x.still();
    await p.run((id) => app.canvas.rename(id), a);
    assert.equal(await p.run(() => app.canvas.naming?.i.value), 'Stops');
    await put({ [a]: { name: 'Stations' } });
    await p.run(() => { app.canvas.naming.i.blur(); return app.space.next(() => null); });
    assert.equal((await row(a)).name, 'Stations');
  });
  await check('a horizontal drag keeps a concurrent vertical move', async () => {
    const [x, y] = await p.run(async (id) => {
      const { canvas: c, space } = app, f = c.frames.get(id);
      c.grab(f, { grab: true }); c.grab(f, { drag: [100, 0] });
      await space.set({ [id]: { y: 280 } });
      c.grab(f, { drop: true }); await space.next(() => null);
      const { x, y } = c.piece(id); return [x, y];
    }, a);
    assert.notEqual(x, 20); assert.equal(y, 280);
  });
  await check('resizing just the width keeps a concurrent change of height', async () => {
    const size = await p.run(async (id) => {
      const { canvas: c, space } = app, f = c.frames.get(id), from = c.piece(id);
      c.size(f, from, 400, from.h);
      await space.set({ [id]: { h: 280 } });
      c.putDown(f, 'Resized'); await space.next(() => null);
      const { w, h } = c.piece(id); return [w, h];
    }, a);
    assert.deepEqual(size, [400, 280]);
  });
  await check('a queued drag and a tool’s own queued rename cannot revive removed tools', async () => {
    const move = '_piece:drag', rename = '_piece:rename';
    await put({ [move]: piece('Drag', 20), [rename]: piece('Rename', 340) });
    await until('both running', () => p.run((a, b) => [a, b].every((id) => app.canvas.frames.get(id)?.seen), move, rename));
    const gone = await p.run(async (a, b) => {
      const { canvas: c, space } = app, f = c.frames.get(a), g = c.frames.get(b);
      const removal = space.set({ [a]: { $gone: true }, [b]: { $gone: true } });
      f.at = { x: 350 }; c.putDown(f, 'Moved');
      await Promise.all([removal, c.renameFor(g, 'Later')]);
      return [a, b].map((id) => space.state.removed(id));
    }, move, rename);
    assert.deepEqual(gone, [true, true]);
  });
  await check('a broken edit asks once for the whole tool, without applying a partial answer', async () => {
    const bad = '```edit\n<!-- piece: Stations -->\n<<<<<<< OLD\nOriginal\n=======\nPartial\n>>>>>>> NEW\n<<<<<<< OLD\nmore\n```';
    const count = model.asked.length;
    reply = bad;
    assert(!(await x.build('Change Stations', a)).ok);
    assert.equal(model.asked.length, count + 2); assert.equal((await row(a)).code, body);
    reply = (request) => request.includes('Give the whole piece') ? html('Stations', '<h1>Complete</h1>') : bad;
    assert((await x.build('Change Stations', a)).ok);
    assert.equal(model.asked.length, count + 4); assert.match((await row(a)).code, /Complete/);
    await put({ [a]: { code: body } });
  });
  await check('a duplicate name needs an explicit target and still accepts a targeted edit', async () => {
    await put({ [a]: { name: 'Schedule' }, [b]: { name: 'Schedule' } });
    reply = html('Schedule', '<h1>Selected</h1>');
    assert(!(await x.build('Change Schedule')).ok);
    assert((await x.build('Change Schedule', b)).ok);
    assert.equal((await row(a)).code, body); assert.match((await row(b)).code, /Selected/);
  });
  await check('an ambiguous multipart target is rejected before announcing or scheduling any part', async () => {
    reply = 'Both.\n```parts\nSchedule: larger\nGuest list: new\n```';
    const n = model.asked.length;
    const r = await x.build('Change Schedule and add a Guest list', null, null, false, true);
    assert(!r.ok); assert.match(r.says, /More than one tool/);
    assert.equal(model.asked.length, n + 1);
    assert.equal(await p.run(() => app.space.state.list('_said').some((s) => s.text.includes('Guest list'))), false);
  });
  await check('each part can change its own tool, not another part’s tool', async () => {
    await put({ [a]: { name: 'Hall' }, [b]: { name: 'Stage' } });
    reply = (question) => question.endsWith('Make the venue tools') ? '```parts\nHall: larger\nStage: blue\nTickets: new\n```' :
      question.endsWith('blue') ? html('Stage', '<p>Blue</p>') : html('Hall', question.endsWith('larger') ? '<h1>Large</h1>' : '<p>Wrong</p>');
    const r = await x.build('Make the venue tools', null, null, false, true);
    assert(r.ok); assert.match(r.says, /Tickets: .*Hall/);
    assert.equal((await row(b)).code.trim(), '<p>Blue</p>');
    assert.equal((await row(a)).code.trim(), '<h1>Large</h1>');
    assert(!await p.run((id) => app.canvas.versions(id).some((v) => v.code.includes('Wrong')), a));
  });
  await check('a code fence newline does not undo a concurrent last-line update', async () => {
    const old = '<h1>Price</h1>\n<hr>\n<p>20</p>';
    await put({ [a]: { name: 'Price', code: old } });
    let release;
    reply = new Promise((ok) => { release = ok; });
    const n = model.asked.length, work = x.build('make the Price title larger', a);
    await until('requested', () => model.asked.length > n);
    await put({ [a]: { code: old.replace('20', '50') } });
    release(html('Price', old.replace('Price', 'New price')));
    assert((await work).ok); assert.match((await row(a)).code, /New price[\s\S]*50/);
    assert.equal(model.asked.length, n + 1);
  });
  await check('a Make merge keeps an intervening library update even if the HTML did not change', async () => {
    const id = '_piece:times', url = 'https://cdn.jsdelivr.net/days.js';
    const code = `<h1>Time</h1>\n<script src="${url}"></script>\n<script>document.body.append(window.day)</script>`;
    const install = (day) => p.run(async (id, url, code, day) => {
      const c = app.canvas; c.shelf = null; c.web = async () => new Response(`window.day="${day}"`);
      const { hash, text } = await c.library(url); delete c.web; c.shelf = null;
      await app.space.set({ [id]: { name: 'Times', x: 100, y: 50, w: 320, h: 150, code, libs: { [url]: hash } }, ['_lib:' + hash]: { url, text } });
      return hash;
    }, id, url, code, day);
    await install('Monday'); let release;
    reply = new Promise((ok) => { release = ok; });
    const n = model.asked.length, work = x.build('Change the Times title', id);
    await until('requested', () => model.asked.length > n);
    const latest = await install('Tuesday');
    release(html('Times', code.replace('Time', 'Schedule')));
    const result = await work; assert(result.ok, result.says);
    assert.equal((await row(id)).libs[url], latest);
    await until('the latest library runs', async () => (await x.seen('Times')).includes('Tuesday'));
  });
  await check('a second tool failing during layout closes both pairs, including the already registered trial', async () => {
    reply = html('First copy', '<b>First</b>') + '\n' + html('Second copy', '<b>Second</b>');
    const result = await p.run(async () => {
      const c = app.canvas, lay = c.lay, frames = new Set();
      c.lay = function (p, f) {
        if (f.trial && ['First copy', 'Second copy'].includes(f.name)) {
          frames.add(f);
          if (f.name === 'Second copy' && f.poke) throw Error('layout failed');
        }
        return lay.call(c, p, f);
      };
      try {
        const work = await c.build('make First copy and Second copy');
        return [work.ok, work.says, frames.size, [...frames].every((f) => f.dead && !f.el.isConnected && !c.coming.has(f.id) && !c.piece(f.id))];
      } finally { c.lay = lay; }
    });
    assert.deepEqual(result, [false, 'layout failed', 4, true]);
  });
  await check('a manual preview failing during layout releases the hidden frame and its registration', async () => {
    const previewAt = (install) => p.run(async (id, install) => {
      const c = app.canvas, lay = c.lay, before = c.frames.get(id);
      let preview;
      c.lay = function (p, f) {
        if (f.trial && f.id === id) preview = f;
        if (f === preview && install === !f.el.classList.contains('trying')) throw Error('preview failed');
        return lay.call(c, p, f);
      };
      try {
        await c.draft(id, '<h2>New preview</h2><script>piece.keep({previewOnly:true})</script>');
      } catch (e) {
        return [e.message, preview.dead, preview.el.isConnected, c.coming.has(id), !!c.drafting, c.frames.get(id) === before, c.written.has(id), !!c.keptFor(id).previewOnly];
      } finally { c.lay = lay; c.undraft(id); }
    }, a, install);
    for (const install of [false, true]) assert.deepEqual(await previewAt(install), ['preview failed', true, false, false, false, true, false, false]);
  });
  await check('an installation failure cannot release a trial write as well as the replacement’s startup write', async () => {
    reply = html('Register', '<h2>Register</h2><script>space.add("arrival", {place:"Here"})</script>');
    const result = await p.run(async () => {
      const c = app.canvas, lay = c.lay;
      let trial;
      c.lay = function (p, f) {
        if (f.name === 'Register' && f.trial && !f.poke) trial = f;
        if (f === trial && !f.el.classList.contains('trying')) throw Error('installation failed');
        return lay.call(c, p, f);
      };
      try {
        const work = await c.build('make Register');
        return [trial.dead, trial.el.isConnected, c.coming.get(trial.id) === trial, work.ok, work.says];
      } finally { c.lay = lay; }
    });
    assert.deepEqual(result.slice(0, 4), [true, false, false, true]);
    assert.match(result[4], /was saved.*installation failed/);
    await until('replacement wrote', () => p.run(() => app.canvas.pieces().some(({ id, name }) => name === 'Register' && app.canvas.frames.get(id)?.seen) && app.space.state.list('arrival').length));
    assert.equal(await p.run(() => app.space.state.list('arrival').length), 1);
  });
  await check('a trial superseded just before acceptance cannot release its held writes', async () => {
    const id = '_piece:times';
    const code = (await row(id)).code + '<script>space.set("clock:seen", { day:window.day })</script>';
    await p.run((id) => {
      const c = app.canvas, original = c.begunIn;
      c.begunIn = async function (tool, ...args) {
        if (tool === id) {
          c.begunIn = original;
          const libs = c.versions(id).at(-1).libs;
          await app.space.set({ [id]: { code: c.piece(id).code, libs } });
        }
        return original.call(c, tool, ...args);
      };
      const writes = []; globalThis.dayWrites = writes;
      app.space.on('change', (ids) => { if (ids.has('clock:seen')) writes.push(app.space.state.get('clock:seen').day); });
    }, id);
    reply = html('Times', code);
    const result = await x.build('Note the day in Times', id); assert(result.ok, result.says);
    await until('replacement runs', async () => (await row('clock:seen'))?.day === 'Monday');
    // State changes before the save completes and emits 'change'. Wait for
    // that write to finish before counting the notifications it produced.
    assert.deepEqual(await p.run(() => app.space.next(() => dayWrites)), ['Monday']);
  });
  await check('a stale retry after a real overlap cannot silently undo the newer version', async () => {
    const base = '<h1>Price</h1>\n<hr>\n<p>20</p>', latest = base.replace('20', '50');
    await put({ [a]: { code: base } });
    let release;
    reply = new Promise((ok) => { release = ok; });
    const n = model.asked.length, work = x.build('bold the price', a);
    await until('requested', () => model.asked.length > n);
    await put({ [a]: { code: latest } });
    release(html('Price', base.replace('20', '<b>20</b>')));
    const r = await work;
    assert(!r.ok); assert.match(r.says, /undo a recent edit/);
    assert.equal(model.asked.length, n + 2); assert.equal((await row(a)).code, latest);
  });
  await check('Notes opens the new title immediately, then a single Undo restores the page and paragraph', async () => {
    await add('Notes');
    const page = (name) => p.inside('Notes', (name) => {
      document.querySelector('#newPg').click();
      const field = document.querySelector('#ptitle'); field.value = name; field.dispatchEvent(new Event('input')); field.dispatchEvent(new Event('blur'));
      return field.dataset.record;
    }, name);
    const first = await page('First'); await until('first', async () => (await row(first))?.title === 'First');
    const second = await page('Second'); assert.notEqual(second, first);
    await until('second', async () => (await row(second))?.title === 'Second');
    assert.equal((await row(first)).title, 'First');
    await put({ 'work:keep': { n: 1 } });
    await p.inside('Notes', () => { const b = document.querySelector('#delPg'); b.click(); b.click(); });
    await until('removed', async () => !await row(second));
    await p.run(() => app.space.undo()); assert(await row('work:keep')); assert(await row(second));
    assert(await p.run((id) => app.space.state.list('para').some((r) => r.page === id), second));
    await p.run(() => app.space.redo()); assert(!await row(second));
  });
  const leaveUntouched = async (tool, selector, id, field = 'title') => {
    await p.run((tool) => app.canvas.show(app.canvas.pieces().find((p) => p.name === tool).id), tool);
    await x.still();
    await put({ [id]: { [field]: '' } });
    await until('empty field', () => p.inside(tool, (s) => document.querySelector(s)?.value === '', selector));
    await p.click(...await p.find(tool, selector));
    await until('field focused', () => p.inside(tool, (s) => document.activeElement.matches(s), selector));
    await put({ [id]: { [field]: 'New words' } });
    await until('new words received', () => p.inside(tool, (id, f) => space.get(id)?.[f] === 'New words', id, field));
    await p.key('Tab');
    await until('left the field', () => p.inside(tool, (s) => !document.activeElement.matches(s), selector));
    assert.equal(await p.inside(tool, (id, f) => space.get(id)?.[f], id, field), 'New words');
    await until('field refreshed', () => p.inside(tool, (s) => document.querySelector(s).value === 'New words', selector));
  };
  await check('leaving an untouched page title does not write over a peer’s edit', async () => {
    await leaveUntouched('Notes', '#ptitle', await p.inside('Notes', () => document.querySelector('#ptitle').dataset.record));
  });
  await check('Notes shows a peer’s edit after leaving an untouched blank paragraph', async () => {
    const id = await p.inside('Notes', () => document.querySelector('.pb').dataset.record);
    await p.click(...await p.find('Notes', '.pb .view'));
    await until('paragraph open', () => p.inside('Notes', () => document.activeElement.matches('.pb textarea')));
    await put({ [id]: { text: 'New paragraph' } });
    await until('paragraph received', () => p.inside('Notes', (id) => space.get(id).text === 'New paragraph', id));
    await p.key('Tab');
    await until('paragraph visible', () => p.inside('Notes', () => document.querySelector('.pb .view').textContent === 'New paragraph'), 1500);
  });
  await check('leaving an untouched whiteboard note does not write over a peer’s edit', async () => {
    await add('Whiteboard');
    await put({ 'note:peer': { x: 50, y: 50, text: '' } });
    await leaveUntouched('Whiteboard', 'textarea', 'note:peer', 'text');
  });
  await check('sharing a personal version requires confirmation, current versions and passing examples', async () => {
    const start = async () => {
      await p.run((id) => { const c = app.canvas; globalThis.sharing = c.shareVersion(c.piece(id)); }, a);
      await shown('Replace for everyone');
    };
    const finished = () => p.run(() => globalThis.sharing);
    await p.run((id) => app.canvas.wear(id, '<h1>My version</h1>'), a);
    const original = (await row(a)).code;
    await start(); await press('Cancel'); await finished(); assert.equal((await row(a)).code, original);
    await start(); await put({ [a]: { code: '<h1>New shared</h1>' } });
    await press('Replace for everyone'); await finished(); assert.match((await row(a)).code, /New shared/);
    await p.run((id) => app.canvas.saveNow((n) => { n.examples[id] = [{ input: '', expected: 'Missing' }]; }), a);
    await start(); await press('Replace for everyone'); await shown('Something no longer works');
    await press('Leave it as it was'); await finished(); assert.match((await row(a)).code, /New shared/);
    await p.run((id) => app.canvas.saveNow((n) => { delete n.examples[id]; }), a);
    await start(); await press('Replace for everyone'); await finished(); assert.match((await row(a)).code, /My version/);
    assert.equal(await p.run((id) => app.canvas.piece(id).mine, a), false);
  });
  await check('one action proposes an editable Example without saving a record or a rule', async () => {
    await put({ [b]: { code: `<button onclick="space.add('trip',{day:2});document.querySelector('p').textContent='Thursday'">Next</button><p>Monday</p>` } });
    await p.run((id) => {
      app.canvas.onExamples(app.canvas.piece(id));
      document.querySelector('.examples input').value = 'Next';
    }, b);
    await press('Try on a copy'); await shown('Check the expected result'); await x.shot('example-result');
    assert.deepEqual(await p.run((id) => {
      const [, expected, count] = document.querySelectorAll('.examples input');
      return [expected.value, count.value, app.space.state.list('trip').length, app.canvas.mine.examples[id]?.length ?? 0];
    }, b), ['Thursday', '1', 0, 0]);
    await p.run(() => { document.querySelectorAll('.examples input')[1].value = 'A different result'; });
    await press('Keep this example'); await shown('Kept on this device.');
    assert.equal(await p.run((id) => app.canvas.mine.examples[id][0].expected, b), 'A different result');
    await p.run(async (id) => { document.querySelector('.dialog').remove(); await app.canvas.saveNow((n) => { delete n.examples[id]; }); }, b);
  });
  await check('button-only replay preserves a price; whole lines reject a false suffix; clearing is explicit', async () => {
    const code = `<input value="12.50" onchange="space.add('price',{n:1})"><button onclick="document.querySelector('p').textContent='Bay 4-WRONG'">Keep</button><p>Before</p>`;
    await put({ [b]: { code } });
    const run = async (extra, passed) => {
      await p.run((id, extra) => {
        const c = app.canvas, piece = c.piece(id);
        c.mine.examples[id] = [{ button: 'Keep', input: '', count: 0, expected: 'Bay 4', ...extra }];
        globalThis.testResult = c.checkChange(piece, piece.code);
      }, b, extra);
      await shown(passed ? 'Take the change' : 'Expected output missing');
      await press(passed ? 'Take the change' : 'Leave it as it was');
      assert.equal(await p.run(() => globalThis.testResult), passed);
    };
    await run({}, true); await run({ exact: true }, false); await run({ exact: true, expected: 'Bay 4-WRONG', clear: true, count: 1 }, true);
    assert.equal(await p.run(() => app.space.state.list('price').length), 0);
    await p.run((id) => app.canvas.saveNow((n) => { delete n.examples[id]; }), b);
  });
  await check('whole-canvas restore checks again when work arrives after confirmation opens', async () => {
    await put({ 'work:new': { title: 'Later' } });
    await p.run(() => app.canvas.look(app.space.history.order().length - 1));
    const restore = async () => {
      await p.run(() => { globalThis.restore = app.canvas.bringBack(app.canvas.looking.n, null, true); });
      await shown('Restore everything');
    };
    await restore(); await put({ 'work:later': { title: 'Latest' } }); await press('Restore everything');
    assert.equal(await p.run(() => globalThis.restore), 0); assert(await row('work:new')); assert(await row('work:later'));
    await restore(); await shown('2 will disappear'); await press('Restore everything');
    assert.equal(await p.run(() => globalThis.restore), 2); assert(!await row('work:new')); assert(!await row('work:later'));
    await p.run(() => app.space.undo()); assert(await row('work:new')); assert(await row('work:later'));
  });
  await check('an old option stays out of a new question and a changed ballot needs a fresh vote', async () => {
    await add('Decide');
    await put({ 'poll:main': { round: 2, first: 2, question: 'today' }, 'opt:old': { text: 'Late', round: 1 }, 'opt:other': { text: 'Different question', round: 2, question: 'else' }, 'opt:today': { text: 'Here', round: 2 } });
    await until('only the current choice', () => p.inside('Decide', () => document.querySelector('#list').innerText.includes('Here')));
    assert.equal(await p.inside('Decide', () => document.querySelectorAll('.opt').length), 1);
    await p.inside('Decide', () => document.querySelector('#cast').click());
    await until('options locked', () => p.inside('Decide', () => document.querySelector('#addI').disabled));
    await put({ 'opt:extra': { text: 'Extra', round: 2, question: 'today' } });
    await until('recast', () => p.inside('Decide', () => !document.querySelector('#cast').hidden && document.querySelector('#resSub').innerText.startsWith('0 of')));
    assert(await row('opt:old'));
  });
  await check('leaving an untouched poll title does not write over a peer’s edit', async () => {
    await leaveUntouched('Decide', '#ttl', 'poll:main');
  });
  await check('one button and two tools: a new exact line is required and neither rehearsal changes history', async () => {
    const source = `<input value="5"><button onclick="space.add('party',{arrived:+document.querySelector('input').value})">Arrive</button>`;
    const counter = (field) => `<p></p><script>space.watch('party', l=>document.querySelector('p').textContent=l.reduce((n,r)=>n+(r.${field}||0),0)+' people')</script>`;
    reply = html('Arrivals', source) + '\n' + html('Counter', counter('present'));
    assert((await x.build('make Arrivals and Counter')).ok);
    assert.equal((await x.last()).state, 'Tools tried separately');
    const id = (await x.piece('Arrivals')).id, to = (await x.piece('Counter')).id;
    const history = () => p.run(() => app.space.history.log.size);
    const check = async (expected, status, update) => {
      const n = await history();
      await p.run((id) => app.canvas.openMenu(app.canvas.piece(id), document.body), id);
      await press('Code & checks'); await press('Check a connection');
      await p.run((to, expected) => {
        const d = document.querySelector('.dialog .examples');
        d.querySelector('select').value = to;
        const [button, line] = d.querySelectorAll('input'); button.value = 'Arrive'; line.value = expected;
      }, to, expected);
      await p.run(async (update) => {
        [...document.querySelectorAll('.dialog button')].find((b) => b.textContent === 'Try on copies').click();
        if (update) await app.space.set(update);
      }, update);
      try {
        await shown(status);
        assert.equal(await history(), n + (update ? 1 : 0));
        if (update) assert.equal(await p.run(() => document.querySelectorAll('.dialog pre').length), 0);
        if (status === 'The new line appeared.') {
          const changed = await p.run((id) => {
            const c = app.canvas, d = document.querySelector('.dialog');
            try {
              c.wear(id, c.piece(id).code + '<!-- private revision -->');
              return [d.querySelector('[role=status]').textContent, d.querySelectorAll('pre').length];
            } finally { c.wear(id, null); }
          }, id);
          assert.deepEqual(changed, ['A tool changed. Check again.', 0]);
        }
      } finally { await p.run(() => document.querySelector('.dialog').remove()); }
    };
    await check('5 people', 'The expected line did not appear.');
    await put({ [to]: { code: counter('arrived') }, 'party:existing': { arrived: 9 } });
    await check('14 people', 'The new line appeared.');
    await check('9 people', 'already there before the action');
    // Same HTML; the reader's pinned script changes while the copies are running.
    const url = 'https://cdn.jsdelivr.net/counter.js';
    const code = `<script src="${url}"></script>` + counter('arrived').replace('r.arrived', 'r[window.field]');
    const version = (field) => p.run(async (url, field, code, id) => {
      const c = app.canvas, { web, shelf } = c;
      try {
        c.shelf = null; c.web = async () => new Response(`window.field="${field}"`);
        const { hash, text } = await c.library(url);
        return { [id]: { code, libs: { [url]: hash } }, ['_lib:' + hash]: { url, text } };
      } finally { c.web = web; c.shelf = shelf; }
    }, url, field, code, to);
    await put(await version('arrived'));
    await check('14 people', 'The new line appeared.');
    await check('14 people', 'A tool changed. Check again.', await version('present'));
    await check('14 people', 'The expected line did not appear.');
    await put({ [id]: { code: source + `<script>if (space.me.name==='Example') space.set('party:extra',{arrived:1})</script>` } });
    await check('14 people', 'source writes on startup');
    assert.equal(await p.run(() => app.space.state.list('party').length), 1);
  }, 35_000);
  const find = (q) => p.run((q) => app.sheet.find.look(q).find(([k]) => k === 'Records')?.[1][0]?.run(), q);
  await check('Find chooses a tagged row over a summary and shows a record without any view', async () => {
    await put({ 'quake:one': { title: 'Hualien', magnitude: 7.4 }, 'entry:hidden': { title: 'Orphan' },
      [a]: { name: 'Relay', code: `<p data-record="quake:one">Hualien</p><script>space.watch('quake',()=>{})</script>` },
      [b]: { name: 'Totals', code: `<b>Summary</b><script>space.watch('quake',()=>{})</script>` } });
    await until('both ready', async () => (await x.seen('Relay')).includes('Hualien') && (await x.seen('Totals')).includes('Summary'));
    for (const q of ['7.4', 'quake:one']) {
      await p.run((id) => app.canvas.focus(id), b); await find(q);
      assert.equal(await p.run(() => app.canvas.focused), a);
    }
    await find('entry:hidden'); await shown('Orphan');
    await press('Review this record'); await shown('Not reviewed');
    assert(await p.run(() => document.querySelector('.review dl').textContent.includes('entry:hidden')));
    await p.run(() => document.querySelector('.dialog').remove());
  });
  await check('Review follows the tool to its row and neighbors, offering a reference without losing a draft', async () => {
    await p.run((id) => {
      const c = app.canvas;
      c.keepFor('_piece:bar', { draft: 'Keep my words' }); c.onReview(c.piece(id));
      document.querySelector('.review .records button').click();
    }, a);
    await shown('Also used by Totals');
    if (process.env.SHOTS) { await x.still(); await x.shot('review-record'); }
    await press('Ask about this');
    assert.deepEqual(await p.run(() => [app.canvas.keptFor('_piece:bar').draft, app.canvas.box.querySelector('textarea').value]), ['Keep my words', 'For quake:one, ']);
    await p.run(() => { app.canvas.box.close(); app.canvas.keepFor('_piece:bar', { draft: '' }); });
  });
  await check('an exact number outranks incidental timestamps, and a count-only view is not a destination', async () => {
    const times = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`event:${i}`, { time: '01:53:57.455Z' }]));
    await put({ ...times, 'event:big': { time: '01:53:57.455Z', magnitude: 7.45, place: 'Offshore' },
      [b]: { name: 'Totals', code: `<b>Count</b><script>space.watch('event',()=>{})</script>` } });
    const top = () => p.run(() => {
      const hit = app.sheet.find.look('7.45').find(([k]) => k === 'Records')[1][0];
      return [hit.text.join(''), hit.note];
    });
    assert.deepEqual(await top(), ['7.45', 'event:big']);
    await find('7.45'); await shown('Offshore');
    assert.match(await p.run(() => document.querySelector('.dialog').innerText), /No tool showed/);
    await p.run(() => document.querySelector('.dialog').remove());
  });
  await check('Files distinguishes namesakes, refreshes metadata, reveals hidden matches and undoes a removal with bytes intact', async () => {
    await add('Files');
    const [first, second] = await p.run(async () => {
      const add = (s) => app.space.files.add(new File([s], 'rider.csv'));
      return [await add('aaa'), await add('bbb')];
    });
    await until('two files', () => p.inside('Files', () => document.querySelectorAll('.f').length === 2));
    const ids = await p.run(() => app.sheet.find.look('rider.csv').find(([k]) => k === 'Records')[1].map((r) => r.note));
    assert.deepEqual(new Set(ids), new Set([first, second]));
    assert.equal(await p.run(() => {
      app.sheet.handoff(); document.querySelector('.file-actions button').click();
      const box = app.canvas.box, text = box.querySelector('textarea').value; box.close(); return text;
    }), `For ${first}, `);
    await put({ [first]: { name: 'renamed.csv' } });
    await until('new name', async () => (await x.seen('Files')).includes('renamed.csv'));
    await p.inside('Files', () => { const input = document.querySelector('#find'); input.value = 'absent'; input.oninput(); });
    await find(first);
    await p.inside('Files', (id) => [...document.querySelectorAll('.f')].find((e) => e.dataset.record === id).querySelector('.do button:last-child').click(), first);
    await until('deleted', async () => !await row(first)); await p.run(() => app.space.undo());
    assert.equal(await p.run(async (id) => (await app.space.files.open(id)).text(), first), 'aaa');
  });
  await check('a tool file carries one saved version; preview is opt-in and isolated, acceptance checks the shared base', async () => {
    const id = '_piece:boardwalk', code = `<p>Walk</p><script>document.body.append('Stops: '+space.list('station').length); space.set('ticket:new',{n:1})</script>`;
    await put({ [id]: piece('Walk', 50), 'station:a': { name: 'Here' }, 'station:b': { name: 'There' } });
    await p.run(async (id, code) => {
      const c = app.canvas;
      await c.savePersonal([{ id, code, was: c.piece(id) }], () => true);
      app.sheet.versions(c.piece(id));
    }, id, code);
    await press('Send a tool file'); await shown('Download tool');
    const file = await p.run(async (id) => {
      const c = app.canvas, click = HTMLAnchorElement.prototype.click; let saved;
      HTMLAnchorElement.prototype.click = function () { saved = fetch(this.href).then((r) => r.json()); };
      try { [...document.querySelectorAll('.dialog button')].find((b) => b.textContent === 'Download tool').click(); }
      finally { HTMLAnchorElement.prototype.click = click; }
      await c.saveNow((n) => { delete n.lens[id]; }); c.refresh();
      return saved;
    }, id);
    assert.deepEqual(Object.keys(file).sort(), ['base', 'code', 'name']); assert.equal(file.code, code);
    const open = async (target = id, data = file) => {
      await p.run((id, data) => {
        const c = app.canvas;
        if (id) app.sheet.versions(c.piece(id)); else app.sheet.toggle(true);
        const click = HTMLInputElement.prototype.click;
        HTMLInputElement.prototype.click = function () {
          const files = new DataTransfer(); files.items.add(new File([JSON.stringify(data)], 'tool.json'));
          this.files = files.files; this.dispatchEvent(new Event('change'));
        };
        try { [...document.querySelectorAll(id ? '.dialog button' : '[data-part=ready] button')].find((b) => b.textContent === 'Review a tool file').click(); }
        finally { HTMLInputElement.prototype.click = click; }
      }, target, data);
    };
    const close = () => p.run(() => document.querySelector('.dialog').remove());
    const sample = async (n) => {
      if (n) await p.run(() => { document.querySelector('.dialog input').value = 'station:b'; });
      await press('Try on a copy');
      await until('preview with ' + n, () => p.run((n) => document.querySelector('.dialog > pre').innerText.includes('Stops: ' + n), n));
    };
    await until('back to shared', () => p.run((id) => app.canvas.frames.get(id)?.code === app.canvas.piece(id).shared, id));
    await put({ 'ticket:new': { $gone: true } });
    await open(); await shown('Review Walk');
    assert(await p.run(() => document.querySelector('.dialog > pre').hidden));
    await sample(0); await sample(1); assert(!await row('ticket:new')); await x.shot('review-tool');
    await press('Replace for everyone'); await shown('Trust and save');
    await put({ [id]: { code: '<p>Other edit</p>' } }); await press('Trust and save'); await shown('The tool changed');
    assert.match((await row(id)).code, /Other edit/); await close();
    await open(); await shown('Not based on this shared version'); await sample(0);
    assert(await p.run(() => document.querySelector('.dialog .primary').hidden)); await close();
    await open(null); await shown('Review Walk'); await sample(0); await press('Add for everyone'); await shown('Trust and save');
    assert(!await row('ticket:new')); await press('Trust and save');
    await until('accepted as a new tool', () => p.run(() => app.canvas.pieces().some((p) => p.name === 'Walk 2')));
    await until('only the accepted tool writes', () => row('ticket:new'));
    await open(id, { ...file, code: '<script src="https://unpkg.com/test"></script>' }); await shown('Include every required library');
    await p.run(() => app.sheet.toggle(false));
  });
  await check('Ctrl+Y belongs to a field while editing, otherwise to the canvas; blur cancels a held Escape', async () => {
    assert.deepEqual(await p.run(() => {
      const c = app.canvas, undo = c.undo, calls = [], field = document.createElement('textarea');
      document.body.append(field); c.undo = (o) => calls.push(o.again);
      const redo = (e) => e.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true, cancelable: true }));
      try {
        const native = redo(field), handled = !redo(document.body);
        c.key({ key: 'escape' }); window.dispatchEvent(new Event('blur'));
        return [native, handled, calls, c.escape];
      } finally { field.remove(); c.undo = undo; }
    }), [true, true, [true], null]);
  });
  await check('two independent questions stay separate when one is cancelled', async () => {
    assert.deepEqual(await p.run(async () => {
      const c = app.canvas, stop = new AbortController();
      const a = c.ask({ title: 'First', choices: true, signal: stop.signal }), b = c.ask({ title: 'Second', choices: true });
      const n = c.cards.querySelectorAll('.questions .asks').length;
      stop.abort(); c.cards.querySelector('.questions .asks .primary').click();
      return [n, await a, await b, !!c.cards.querySelector('.questions')];
    }), [2, false, true, false]);
  });
  await check('a personal Make keeps its library offline without sharing it until explicit publication', async () => {
    const id = '_piece:chart', url = 'https://cdn.jsdelivr.net/npm/chart-test.js';
    await put({ [id]: piece('Chart', 80) });
    const old = await p.run(() => { app.canvas.web = async () => new Response('window.legend="Friday";'); return app.space.state.list('_lib').length; });
    reply = html('Chart', `<script src="${url}"></script><b>Chart</b><script>document.body.append(window.legend)</script>`);
    const r = await x.build('Add a legend to Chart', id, null, true);
    assert(r.ok, r.says);
    assert.equal(await p.run(() => app.space.state.list('_lib').length), old);
    assert.deepEqual(await p.run((id) => app.canvas.frames.get(id).libs, id), (await x.piece('Chart')).libs);
    assert.equal(await p.run(async (id) => {
      const c = app.canvas; c.shelf = null; c.web = async () => { throw Error('offline'); };
      const p = c.piece(id), f = { ...p, from: c.author(id), pins: {} };
      const result = await c.dressed(f);
      return !result.problems.length && result.code.includes('Friday');
    }, id), true);
    const copy = async () => {
      await p.run((id) => app.sheet.copyTool(app.canvas.piece(id)), id);
      await press('Show the same'); await shown('Share libraries');
    };
    await copy(); await press('Cancel'); assert.equal(await p.run(() => app.space.state.list('_lib').length), old);
    const missing = await p.run(async (id) => {
      const c = app.canvas, p = c.piece(id);
      try { await c.forSharing({ ...p, libs: {} }); } catch (e) { return e.message; }
    }, id);
    assert.match(missing, /Missing a saved copy/);
    await p.run((id) => { const c = app.canvas; globalThis.sharedChart = c.shareVersion(c.piece(id)); }, id);
    await shown('Replace for everyone'); await press('Replace for everyone'); await shown('Share libraries'); await press('Share libraries');
    await p.run(() => globalThis.sharedChart);
    const hash = (await row(id)).libs[url]; assert.match((await row('_lib:' + hash)).text, /Friday/);
    await p.run((id) => app.sheet.copyTool(app.canvas.piece(id)), id); await press('Show the same');
    await until('the copy runs offline', async () => (await x.seen('Chart copy')).includes('Friday'));
    await p.run(() => { delete app.canvas.web; });
  });
  await check('library problems are reported without loading a module as a classic script', async () => {
    const problems = await p.run(async () => {
      const c = app.canvas, code = '<script type="module" src="https://unpkg.com/x"></script><script src="https://["></script>';
      return (await c.dressed({ code, pins: {} })).problems;
    });
    assert.match(problems.join(' '), /classic script/); assert.match(problems.join(' '), /invalid address/i);
  });
} finally { await x.end(); model.close(); }
done();
