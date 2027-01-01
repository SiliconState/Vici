// Controlled answers and local browser fixtures: not a live provider or website check.
import assert from 'node:assert/strict';
import { check, done } from './check.mjs';
import { sleep, until } from './chrome.mjs';
import { html, visit } from './visit.mjs';
import { fakeModel } from './fake-model.mjs';
import { linkedRequest, MOST } from '../src/canvas/request.mjs';
import { brief } from '../src/canvas/guide.mjs';
import { Copy, sync } from './copies.mjs';
import { packFiles, verifyFiles } from '../src/canvas/backup.mjs';
import { b64 } from '../src/core/bytes.mjs';
import { sha256 } from '../src/core/crypto.mjs';
import { decide, review, verifiedCSV } from '../src/canvas/decisions.mjs';

await check('a link preserves the entire request or gives a reason to paste it', () => {
  for (const n of [999, 1000, 1001, 1395, MOST]) {
    const text = 'x'.repeat(n - 5) + '🎯中+#';
    assert.deepEqual(linkedRequest(encodeURIComponent(text)), { make: text });
  }
  assert.match(linkedRequest('x'.repeat(MOST + 1)).problem, /Shorten/);
  assert.match(linkedRequest('%F0%9F').problem, /incomplete/);
});
await check('schema mode omits even frequent values, names and earlier words; Linux is opt-in', () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({ id: `task:${i}`, stage: 'private-value' }));
  const options = { text: 'Make a task list', pieces: [], kinds: [{ kind: 'task', count: 6, rows }], people: [{ name: 'private-name' }], before: [{ by: 'someone', text: 'private-chat', says: 'OK', made: [] }] };
  const q = brief({ ...options, schemaOnly: true });
  assert.doesNotMatch(q.system, /space\.run/); assert.match(brief({ ...options, linux: true }).system, /space\.run/);
  assert.match(q.messages[0].content, /stage text/); assert.doesNotMatch(q.messages[0].content, /private-/);
});
await check('offline decisions require resolution; source edits invalidate review even when rolled back', async () => {
  const a = await Copy.start('One'), b = await a.welcome('Two', 'member'), id = 'sample:1';
  const record = (c) => review(c.h.state, id);
  const choose = (c, v, note, seen = record(c)) => decide({ state: c.h.state, set: (patch, _, __, test) => test() ? c.set(patch) : null }, seen, v, note);
  const csv = () => verifiedCSV(a.h.state, 'sample', () => 'Reviewer');
  await a.set({ [id]: { n: 1, label: 'A "note",\nB', extra: '=1+2' } }); await sync(a, b);
  await choose(a, 'Verified', 'first'); await choose(b, 'Flagged', 'second'); await sync(a, b);
  assert.deepEqual(record(a), record(b)); assert.equal(record(a).status, 'Conflict'); assert.equal(csv().included, 0);
  assert.deepEqual(record(a).decisions.map((d) => d.note).sort(), ['first', 'second']);
  await choose(b, 'Verified', 'resolved'); await sync(a, b);
  assert.equal(csv().included, 1); assert(csv().text.includes(`"A ""note"",\nB","'=1+2"`));
  const past = record(a); await a.set({ [id]: { n: 2 } });
  assert.equal(await choose(a, 'Verified', 'late', past), null);
  assert.equal(record(a).status, 'Source changed'); assert.equal(csv().excluded, 1);
  await a.set({ [id]: { n: 1 } }); assert.equal(csv().included, 0);
  await b.set({ [id]: { n: 3 } }); await sync(a, b);
  assert.equal(record(a).conflicts[0].options.length, 2);
  assert.throws(() => choose(a, 'Verified'), /Resolve/);
  await a.set({ [id]: { n: 3 } }); await choose(a, 'Verified', 'corrected'); await sync(a, b);
  assert.equal(record(b).status, 'Verified');
});
await check('partial copies explain omissions; old copies are checked and storage failure propagates', async () => {
  const bytes = new Uint8Array([1, 2, 3]), hash = b64(await sha256(bytes)), other = b64(await sha256(new Uint8Array([4])));
  const rows = [hash, other, hash].map((h, i) => ({ size: i === 2 ? 100 : 3, key: 'key', parts: i === 2 ? [other] : [h] }));
  const state = { list: () => rows }, store = { parts: { get: async (h) => h === hash ? bytes : null } };
  const { entries, bits } = await packFiles({ state, store, files: { fetch: async () => null } }, 12);
  assert.deepEqual(entries, ['included', 'unavailable', 'too large']);
  const copy = { parts: JSON.parse('{' + bits.join('') + '}') }, result = await verifyFiles({ state }, copy);
  assert.deepEqual(result.missing, rows.slice(1));
  await assert.rejects(result.store({ put: async () => { throw Error('Disk full'); } }), /Disk full/);
});
const code = (word) => `<textarea></textarea><button>Go</button><p>${word}</p><script>
document.querySelector('button').onclick = () => {
  const v = document.querySelector('textarea').value;
  space.set('test:1', { value: v }); document.querySelector('p').textContent = '${word} ' + v;
};</script>`;
const shell = html('Unavailable | 320x200', `<button onclick="space.run('date').catch(()=>{})">Count</button>`);
let finishFirst, finishTool;
const model = await fakeModel([[/^Wait for this tool$/, () => new Promise((ok) => { finishTool = ok; })], [/make a globe/i, () => new Promise((ok) => { finishFirst = ok; })], [/use a shell|no linux/i, shell], [/change Tester/i, html('Tester', code('New'))], [/make a chart/i, 'Which column should I plot?'], [/./, 'Prose only.']]);
const x = await visit('safeguards', { model }), { p } = x, id = '_piece:tester';
const click = (word) => p.run((w) => [...document.querySelectorAll('#cards button')].find((b) => b.textContent === w).click(), word);
const shows = (word) => until(word, () => p.run((w) => document.querySelector('#cards').innerText.includes(w), word));
try {
  await check('a prose-only build is not an answer to a build request; a question is', async () => {
    const n = model.asked.length;
    assert.equal((await x.build('Build a counter')).ok, false); assert.equal((await x.last()).state, 'No tool made');
    assert.equal(model.asked.length - n, 2);
    assert.equal((await x.build('What is this?')).ok, true); assert.equal((await x.last()).state, 'Answered');
  });
  await check('the bar previews the actual model request, not a message addressed to the chat', async () => {
    const write = (v) => p.inside('Bar', (v) => {
      const text = document.querySelector('textarea'); text.value = v; text.dispatchEvent(new Event('input'));
      return !!document.querySelector('#preview').getClientRects().length;
    }, v);
    try {
      assert(await write('What is this?'));
      assert(await p.inside('Bar', () => {
        const eye = document.querySelector('[aria-label="See what will be sent"]'), text = document.querySelector('textarea').getBoundingClientRect();
        return eye.getBoundingClientRect().bottom <= text.bottom && eye.getBoundingClientRect().left >= text.right;
      }));
      const eye = async () => { await p.click(...await p.find('Bar', '#preview')); await until('what will be sent', () => p.run(() => !!document.querySelector('.unsent .step'))); };
      await eye(); assert.equal(await p.run(() => document.querySelector('.unsent .words').textContent), 'What is this?');
      await p.key('Escape'); await until('it is gone, and the chat that was opened for it', () => p.run(() => !document.querySelector('.unsent') && !app.canvas.chat.open));
      assert.equal(await p.inside('Bar', () => document.querySelector('textarea').value), 'What is this?');
      await eye(); assert(await write('What is this here?')); await until('it follows what is written', () => p.run(() => document.querySelector('.unsent .words').textContent === 'What is this here?'));
      const prompt = await p.run(async () => { document.querySelector('.unsent .step').open = true; await new Promise((ok) => setTimeout(ok, 50)); [...document.querySelectorAll('.unsent .fold')].at(-1).open = true; await new Promise((ok) => setTimeout(ok, 50)); return [...document.querySelectorAll('.unsent pre code')].map((e) => e.textContent); });
      const n = model.asked.length;
      await p.inside('Bar', () => document.querySelector('form').requestSubmit());
      await until('the previewed request', () => model.asked.length > n); await x.idle();
      assert.deepEqual(prompt, model.asked.at(-1).messages.map((m) => m.content).reverse()); assert(await p.run(() => !document.querySelector('.unsent') && app.canvas.chat.open));
      assert.equal(await write('@everyone Lunch?'), false);
    } finally { await write(''); await p.run(() => app.canvas.chat.toggle(false)); }
  });
  await check('preview beside a tool change takes no extra line; Escape leaves the draft alone', async () => {
    const n = model.asked.length;
    try {
      await p.run(() => app.canvas.write(app.canvas.piece('_piece:board'), null, null, true, 'Keep this draft'));
      await p.key('Tab');
      assert(await p.run(() => {
        const eye = document.activeElement, text = document.querySelector('.card.ask textarea').getBoundingClientRect();
        return eye.ariaLabel === 'See what will be sent' && eye.getBoundingClientRect().bottom <= text.bottom;
      }));
      const there = (is) => until(is ? 'what will be sent' : 'only the draft', () => p.run((is) => !!document.querySelector('.unsent') === is, is));
      await p.key('Enter'); await there(true);
      assert(await p.run(async () => { document.querySelector('.unsent .step').open = true; await new Promise((ok) => setTimeout(ok, 50)); return document.querySelector('.unsent .all').textContent.includes('Keep this draft'); }));
      await p.key('Escape'); await there(false);
      assert.deepEqual(await p.run(() => [app.canvas.chat.open, document.querySelector('.card.ask textarea')?.value]), [false, 'Keep this draft']);
      await p.run(() => document.querySelector('.ask .preview').click()); await there(true);
      await p.run(() => document.querySelector('.card.ask textarea').focus()); await p.key('Escape'); await there(false);
      assert.deepEqual(await p.run(() => [app.canvas.chat.open, document.querySelector('.card.ask textarea')?.value]), [false, 'Keep this draft']);
      assert.equal(model.asked.length, n);
    } finally { await p.run(() => app.canvas.box?.close()); }
  });
  await check('a repair cannot reuse the old prompt after somebody has chosen to leave out the records', async () => {
    const n = model.asked.length, build = x.build('Make a globe', null, null, false, true);
    try {
      await until('first request', () => !!finishFirst);
      await p.run(() => app.models.policy({ schemaOnly: true }));
      finishFirst('I can make that.');
      const result = await build; assert(!result.ok); assert.match(result.says, /left out now/i);
      assert.equal(model.asked.length, n + 1);
    } finally { finishFirst?.(''); await p.run(() => app.models.policy({ schemaOnly: false })); }
  });
  await check('model choices and both privacy limits follow between open tabs without a reload', async () => {
    const tab = await x.c.open(await p.run(() => location.href)), original = await p.run(() => app.models.chosen);
    try {
      await until('the second tab', () => tab.run(() => globalThis.app?.models.ready()).catch(() => false), 15_000);
      await Promise.all([p.run(() => app.models.policy({ schemaOnly: true })), tab.run(() => app.models.policy({ localOnly: true }))]);
      await tab.run(() => app.models.choose('missing'));
      const both = (t) => t.run(() => app.models.localOnly && app.models.schemaOnly && !app.models.ready() && app.models.chosen === 'missing');
      await until('same settings', async () => await both(p) && await both(tab), 3000);
    } finally {
      await tab.close(); await p.send('Page.bringToFront');
      await p.run(async (id) => { await app.models.policy({ localOnly: false, schemaOnly: false }); await app.models.choose(id); }, original);
    }
  }, 25_000);
  await check('Stop before a plain answer reaches the front of the write queue keeps it out of shared chat', async () => {
    await p.run(() => {
      const { space } = app, set = space.set;
      space.next(() => new Promise((ok) => { globalThis.unblockAnswer = ok; }));
      space.set = function (v, ...args) {
        if (Object.keys(v).some((k) => k.startsWith('_said:'))) { globalThis.queuedAnswer = app.canvas.works[0].id; space.set = set; }
        return set.call(this, v, ...args);
      };
    });
    const build = x.build('What is this?');
    try {
      await until('the answer is queued', () => p.run(() => globalThis.queuedAnswer));
      await p.run(() => app.canvas.stopWork(queuedAnswer));
    } finally { await p.run(() => unblockAnswer()); }
    assert(!(await build).ok); assert.equal((await x.last()).state, 'Stopped');
    assert.equal(await p.run(() => app.space.state.get('_said:' + queuedAnswer)), null);
  });
  await check('a question of the model is an answer, starts no repair, and what is said next is taken for the answer to it', async () => {
    const n = model.asked.length;
    const r = await x.build('Make a chart?', null, null, false, true); assert.equal(r.ok, true); assert.deepEqual(r.pieces, []);
    const w = await x.last(); assert.equal(w.state, 'Asks you'); assert.equal(w.says, 'Which column should I plot?');
    assert.equal(model.asked.length, n + 1); await x.build('What about the second?', null, null, false, true); assert.match(model.asked.at(-1).messages[1].content, /asked back: Which column should I plot\?[\s\S]*your own question/);
  });
  await check('a button needing Linux cannot pass the web trial', async () => {
    const r = await x.build('Use a shell'); assert(!r.ok, r.says); assert.match(r.says, /no linux/i);
    assert.equal(await x.piece('Unavailable'), null);
  });
  await p.run((id, code) => app.space.set({ [id]: { code, name: 'Tester', x: 0, y: 0, w: 360, h: 250 }, 'unrelated:x': { secret: 'unrelated-sample' } }), id, code('Old'));
  await until('Tester is ready', async () => (await x.seen('Tester')).includes('Old'));
  await check('a tool waits for approval even for a free model and never tries a paid fallback', async () => {
    await p.run((id) => { globalThis.toolAnswer = (async () => {
      const { canvas: c, models: m } = app, before = m.all, choice = m.chosen, tried = globalThis.attempts = [];
      const route = (id, free) => ({ id, free, near: free ? 2 : 3, name: id, also: [], think: async () => { tried.push(id); throw Error('busy'); } });
      try {
        m.all = [route('free', true), route('paid', false)]; await m.choose(null);
        await c.askFor(c.frames.get(id), 'Count', {}, () => {}).catch(() => {});
        return tried;
      } finally { m.all = before; await m.choose(choice); }
    })(); }, id);
    await shows('use your model?');
    assert.deepEqual(await p.run(() => attempts), []);
    await click('Allow once');
    assert.deepEqual(await p.run(() => toolAnswer), ['free']);
  });
  await check('removing a tool cancels its pending model call', async () => {
    const tool = '_piece:temporary', remove = () => p.run((id) => app.space.set({ [id]: { $gone: true } }), tool);
    await p.run((id) => app.space.set({ [id]: { name: 'Temporary', code: '<p>Waiting</p>', x: 0, y: 0 } }), tool);
    try {
      await until('Temporary is ready', () => p.run((id) => !!app.canvas.frames.get(id)?.seen, tool));
      await p.inside('Temporary', () => { space.ask('Wait for this tool').catch(() => {}); });
      await shows('use your model?'); await click('Allow once');
      await until('question reached the model', () => !!finishTool);
      const request = model.asked.at(-1);
      await remove();
      await until('the tool request closed', () => model.cancelled.includes(request), 3000);
    } finally { finishTool?.('Finished'); }
  });
  await check('auto-approval is local, excludes other authors and the LAN, respects blocks and revokes queued work', async () => {
    const toggle = () => p.run(() => { app.sheet.toggle(true); document.querySelector('[data-part=permissions] input').click(); });
    await toggle(); await shows('Enable auto-approval');
    assert(!await p.run(() => !!app.canvas.mine.approvals));
    await click('Enable auto-approval');
    await until('on', () => p.run(() => !!app.canvas.mine.approvals));
    await p.afresh();
    await until('local tool returns', () => p.run((id) => !!globalThis.app?.canvas.frames.get(id)?.seen, id).catch(() => false));
    const result = await p.run(async (id) => {
      const c = app.canvas, f = c.frames.get(id);
      globalThis.queued = await c.allow(f, 'model', { title: 'Ask?' });
      await c.changeGrant(id, 'run', undefined, { ok: false, ...f.from });
      return [await queued.check(), await c.allow(f, 'run', {}).then(() => false, () => true), Object.keys((await c.keep.get()).grants[id])];
    }, id);
    assert.deepEqual(result, [true, true, ['run']]);
    assert.equal(await p.run(async (id) => {
      const c = app.canvas; let redirect;
      c.web = async (_, options) => { redirect = options.redirect; return new Response('ok'); };
      await c.fetchFor(c.frames.get(id), 'https://read.example/items', {});
      return redirect;
    }, id), 'manual');
    await p.run((id) => {
      app.sheet.permissions(app.canvas.piece(id));
      const row = [...document.querySelectorAll('.dialog .item')].find((e) => e.innerText.includes('read.example'));
      if (row.innerText.includes('Auto-approved this session')) row.querySelector('button').click();
    }, id);
    await until('block an automatic use', () => p.run((id) => app.canvas.mine.grants[id]['site:https://read.example']?.ok === false, id));
    await p.run(async (id) => {
      document.querySelector('.dialog').remove(); const c = app.canvas, key = 'site:https://read.example';
      await c.changeGrant(id, key, c.mine.grants[id][key], null);
    }, id);
    for (const [power, title] of [['site:http://127.0.0.1', 'LAN?'], ['model', 'Other author?'], ['model', 'Previous version?'], ['model', 'Unpinned library?']]) {
      await p.run((id, power, title) => {
        const c = app.canvas, f = c.frames.get(id);
        const frame = { ...f, declined: new Map() };
        if (title === 'Other author?') frame.from = { by: 'someone', change: 'else' };
        if (title === 'Previous version?') frame.from = { ...f.from, change: 'old' };
        if (title === 'Unpinned library?') frame.pins = { 'https://unpkg.com/lib': 'hash' };
        globalThis.asking = c.allow(frame, power, { title }).then(() => false, () => true);
      }, id, power, title);
      await shows(title); await click('Not now'); assert(await p.run(() => asking));
    }
    const other = await x.c.open(await p.run(() => location.href));
    try {
      await until('on in the second tab', () => other.run(() => !!globalThis.app?.canvas.mine.approvals));
      await other.run(() => app.canvas.autoApprove(false));
      await until('off in the first tab', () => p.run(() => !app.canvas.mine.approvals));
      await other.run(() => app.canvas.autoApprove(true));
      await until('on again', () => p.run(() => !!app.canvas.mine.approvals));
      assert(await p.run(() => queued.check().then(() => false, (e) => e.interrupted)));
    } finally { await other.close(); }
    await toggle(); await until('off', () => p.run(() => !app.canvas.mine.approvals));
    await p.run(async (id) => { const c = app.canvas; await c.changeGrant(id, 'run', c.mine.grants[id].run, null); app.sheet.toggle(false); }, id);
  });
  await check('only consent allows a request; dismissal is temporary, Block and Revoke are reversible', async () => {
    const ask = () => p.run((id) => {
      const c = app.canvas; globalThis.answer = null;
      c.web = async () => { globalThis.requests = (globalThis.requests ?? 0) + 1; return new Response('result'); };
      c.fetchFor(c.frames.get(id), 'https://data.example/items', {}).then(() => { globalThis.answer = true; }, () => { globalThis.answer = false; });
    }, id);
    const result = async (v) => { await until('answer', () => p.run(() => globalThis.answer !== null)); assert.equal(await p.run(() => globalThis.answer), v); };
    const settings = () => p.run((id) => app.sheet.permissions(app.canvas.piece(id)), id);
    const close = () => p.run(() => document.querySelector('.dialog').remove());
    await ask(); await shows('Not now'); assert.equal(await p.run(() => globalThis.requests ?? 0), 0);
    await click('Not now'); await result(false); await ask(); await result(false);
    await settings(); await click('Reconsider'); await close();
    await ask(); await shows('Allow once'); await click('Allow once'); await result(true);
    await ask(); await shows('Block'); await click('Block'); await result(false);
    const refresh = async () => {
      await p.run(() => { globalThis.before = true; return app.canvas.saveNow(); }); await p.afresh();
      await until('the same tool after reload', () => p.run((id) => !globalThis.before && globalThis.app?.canvas.frames.has(id), id).catch(() => false), 15_000);
    };
    assert.equal(await p.run(() => globalThis.requests), 1);
    await refresh(); await ask(); await result(false); assert.equal(await p.run(() => globalThis.requests ?? 0), 0);
    await settings(); await click('Reconsider'); await close(); await ask(); await shows('Allow once'); await click('Allow'); await result(true);
    await refresh(); await ask(); await result(true); await settings();
    await p.run(() => app.canvas.saveNow()); // a different note was saved with the dialog still open
    await click('Revoke'); await close();
    await refresh();
    await p.run((id) => { (app.canvas.mine.grants[id] ??= {}).all = { change: 'earlier' }; }, id);
    await settings(); await shows('Run this version in this browser'); await click('Revoke'); await close();
    await refresh(); assert.equal(await p.run((id) => !!app.canvas.mine.grants[id]?.all, id), false);
    await ask(); await shows('Allow once'); await click('Not now'); await result(false);
    assert.equal(await p.run(() => globalThis.requests ?? 0), 0);
  }, 45_000);
  await check('revoke in one tab counts before the next read in an already open tab', async () => {
    const open = () => p.run((id) => {
      const c = app.canvas; globalThis.called = 0;
      c.web = async () => { called++; return new Response('ok'); };
      globalThis.act = () => c.fetchFor(c.frames.get(id), 'https://read.example/data', {}).then(() => true, () => false);
      globalThis.read = act();
    }, id);
    await open(); await shows('read.example'); await click('Allow');
    assert(await p.run(() => read)); await p.run(() => app.canvas.saveNow());
    const tab = await x.c.open(await p.run(() => location.href));
    try {
      await until('the second tab has the decision', () => tab.run((id) => !!globalThis.app?.canvas.mine.grants[id]?.['site:https://read.example'], id).catch(() => false));
      await tab.run((id) => { app.sheet.permissions(app.canvas.piece(id)); [...document.querySelectorAll('.dialog button')].find((b) => b.textContent === 'Revoke').click(); }, id);
      await until('removed', () => tab.run(async (id) => !(await app.canvas.keep.get()).grants[id]?.['site:https://read.example'], id));
      await p.send('Page.bringToFront'); await p.run(() => { globalThis.read = act(); });
      await until('the next request', () => p.run(() => called > 1 || !!document.querySelector('.asks')));
      assert.equal(await p.run(() => called), 1); await click('Not now'); assert.equal(await p.run(() => read), false);
    } finally { await tab.close(); }
  }, 25_000);
  await check('browser reads discard a late response if either origin lost permission', async () => {
    const errors = await p.run(async id => {
      const c = app.canvas, f = c.frames.get(id), web = c.web;
      const start = 'https://from.example', end = 'https://to.example', errors = [];
      for (const site of [start, end]) {
        const keys = [...new Set([start, site])].map(s => 'site:' + s);
        try {
          for (const key of keys) await c.changeGrant(id, key, undefined, { ok: true, ...c.whose(f) });
          c.web = async () => {
            const reply = new Response(new ReadableStream({ async pull(controller) {
              const key = 'site:' + site;
              await c.changeGrant(id, key, c.mine.grants[id][key], null);
              controller.enqueue(new TextEncoder().encode('late')); controller.close();
            } }, { highWaterMark: 0 }));
            Object.defineProperty(reply, 'url', { value: site + '/result' });
            return reply;
          };
          errors.push(await c.fetchFor(f, start + '/data', {}).then(() => 'delivered', e => e.message));
        } finally {
          c.web = web;
          for (const key of keys) if (c.mine.grants[id]?.[key]) await c.changeGrant(id, key, c.mine.grants[id][key], null);
        }
      }
      return errors;
    }, id);
    for (const error of errors) assert.match(error, /permissions changed/);
  });
  await check('re-allowing the same version does not reactivate a revoked grant', async () => {
    const ask = async () => {
      await p.run((id) => { globalThis.pendingGrant = app.canvas.allow(app.canvas.frames.get(id), 'run', { title: 'Commands?' }); }, id);
      await shows('Commands?'); await click('Allow');
      assert(await p.run(async () => (await pendingGrant).check()));
    };
    const revoke = () => p.run((id) => app.canvas.changeGrant(id, 'run', app.canvas.mine.grants[id].run, null), id);
    await ask(); await p.run(() => { globalThis.previousGrant = pendingGrant; }); await revoke();
    await ask();
    assert(await p.run(async () => (await previousGrant).check().then(() => false, (e) => e.interrupted)));
    await revoke();
  });
  await check('an approved move by my own tool is not permission to remove another tool', async () => {
    const target = '_piece:other';
    await p.run((target) => app.space.set({ [target]: { name: 'Other', code: '<p>Keep me</p>', x: 500, y: 200, w: 260, h: 200 } }), target);
    const position = () => p.run((target) => app.canvas.piece(target)?.x, target);
    try {
      await p.inside('Tester', (target) => { globalThis.moved = space.place(target, { x: 600 }); }, target);
      await shows('move other pieces?'); assert.equal(await position(), 500);
      await click('Allow'); await p.inside('Tester', () => moved);
      assert.equal(await position(), 600);
      await p.inside('Tester', (target) => { globalThis.removed = space.close(target).then(() => true, () => false); }, target);
      await shows('remove other pieces?'); await click('Not now');
      assert.equal(await p.inside('Tester', () => removed), false);
      assert.equal(await position(), 600);
    } finally {
      await p.run(async (id, target) => {
        const c = app.canvas;
        await c.changeGrant(id, 'layout', c.mine.grants[id]?.layout, null);
        await app.space.set({ [target]: { $gone: true } });
      }, id, target);
    }
  });
  await check('approving a pending move cannot bring back a tool removed in the meantime', async () => {
    const target = '_piece:pending';
    await p.run((id) => app.space.set({ [id]: { name: 'Pending', code: '<p>Pending</p>', x: 100, y: 0 } }), target);
    await p.inside('Tester', (id) => { globalThis.movePending = space.place(id, { x: 200 }).catch(() => {}); }, target);
    await shows('move other pieces?');
    await p.run((id) => app.space.set({ [id]: { $gone: true } }), target);
    await click('Allow once'); await p.inside('Tester', () => movePending);
    assert.equal(await p.run((id) => app.space.state.get(id), target), null);
  });
  await check('a permission dialog changes just the decision shown, even after a different tab saves', async () => {
    await p.run(async (id) => {
      const c = app.canvas;
      await c.saveNow((n) => { n.grants[id] = { files: { ok: true, change: 'one' } }; });
      app.sheet.permissions(c.piece(id));
      await c.keep.change((n) => { n.grants[id] = { files: { ok: false, change: 'two' }, run: { ok: false } }; return n; });
    }, id);
    try {
      await click('Revoke'); await shows('Blocked');
      assert.deepEqual(await p.run(async (id) => (await app.canvas.keep.get()).grants[id], id), { files: { ok: false, change: 'two' }, run: { ok: false } });
    } finally {
      await p.run((id) => { document.querySelector('.dialog').remove(); return app.canvas.saveNow((n) => { delete n.grants[id]; }); }, id);
    }
  });
  await check('a stale Revoke cannot leave a tool auto-approved; Block stops the next use', async () => {
    await p.run(async id => {
      const c = app.canvas;
      await c.changeGrant(id, 'files', undefined, { ok: true, ...c.whose(c.frames.get(id)) });
      app.sheet.permissions(c.piece(id));
      await c.autoApprove(true);
    }, id);
    try {
      await click('Revoke'); await shows('Permissions changed');
      assert(await p.run(() => document.querySelector('.dialog').innerText.includes('Auto-approval is on')));
      assert.equal(await p.run(id => app.canvas.mine.grants[id].files.ok, id), true);
      await click('Block'); await shows('Blocked');
      assert(await p.run(async id => {
        const c = app.canvas;
        return c.allow(c.frames.get(id), 'files', {}).then(() => false, () => true);
      }, id));
    } finally {
      await p.run(async id => {
        document.querySelector('.dialog').remove();
        const c = app.canvas; await c.autoApprove(false);
        await c.changeGrant(id, 'files', c.mine.grants[id].files, null);
      }, id);
    }
  });
  await check('remembering a new permission cannot restore a different one withdrawn in the meantime', async () => {
    await p.run(async (id) => {
      const c = app.canvas;
      await c.saveNow((n) => { n.grants[id] = { files: { ok: true, change: 'one' } }; });
      globalThis.willAllow = c.allow(c.frames.get(id), 'run', { title: 'Allow commands?' });
    }, id);
    try {
      await shows('Allow commands?');
      await p.run((id) => app.canvas.keep.change((n) => { delete n.grants[id].files; return n; }), id);
      await click('Allow'); assert(await p.run(() => willAllow.then(Boolean)));
      assert.deepEqual(await p.run(async (id) => { const c = app.canvas; await c.saveNow(); return Object.keys((await c.keep.get()).grants[id]); }, id), ['run']);
    } finally { await p.run((id) => app.canvas.saveNow((n) => { delete n.grants[id]; }), id); }
  });
  for (const [what, power, words] of [['message', 'say', '@everyone Queued message'], ['model answer', 'build', 'What is in this list?'], ['theme', 'style', null], ['file', 'files', null]]) {
    await check(`withdrawing permission prevents a queued ${what} from being shared`, async () => {
      const result = await p.run(async (id, power, words) => {
        const { canvas: c, space } = app, set = space.set, from = { by: 'someone else', change: 'test' };
        const file = power === 'files', f = { id, name: 'Tester', code: c.piece(id).code, from, lastInput: file ? 0 : Date.now() };
        await c.saveNow((n) => { n.grants[id] = { [power]: { ok: true, ...from } }; });
        let release, queued;
        const waiting = new Promise((ok) => { queued = ok; });
        space.next(() => new Promise((ok) => { release = ok; }));
        space.set = function (v, ...args) {
          const row = Object.keys(v).find((k) => k.startsWith(file ? 'file:' : words ? '_said:' : '_theme:'));
          if (row) { space.set = set; queued([row, v[row].parts]); }
          return set.call(this, v, ...args);
        };
        const send = (file ? c.addFor(f, new Blob(['pending']), 'note.txt') : words ? c.buildFor(f, words, null).then((r) => r.says) : c.styleFor(f, { paper: '#eee' })).catch((e) => e.message);
        const [row, parts] = await waiting, before = space.state.get(row);
        try { await c.keep.change((n) => { delete n.grants[id]; return n; }); }
        finally { release(); }
        return [await send, before, space.state.get(row), file ? await space.files.store.has(parts) : []];
      }, id, power, words);
      assert.match(result[0], /permissions changed/i); assert.deepEqual(result[2], result[1]); assert.deepEqual(result[3], []);
    });
  }
  await check('a personal model edit checks approval inside the local save, not before the queue', async () => {
    const result = await p.run(async (id) => {
      const c = app.canvas, f = c.frames.get(id), save = c.savePersonal;
      await c.changeGrant(id, 'build', undefined, { ok: true, ...f.from });
      let reached = false;
      c.savePersonal = async function (...args) {
        reached = true;
        await this.keep.change((n) => { delete n.grants[id].build; return n; });
        return save.apply(this, args);
      };
      try {
        const answer = await c.buildFor(f, 'Change Tester', id, true);
        return [reached, answer.says, !!(await c.keep.get()).lens[id]];
      } finally { c.savePersonal = save; }
    }, id);
    assert(result[0]); assert.match(result[1], /permissions changed/i); assert(!result[2]);
  });
  await check('a source pinned while permission is being considered counts before the read', async () => {
    await p.run((id) => {
      const c = app.canvas; globalThis.reads = 0;
      c.web = async () => { reads++; return new Response('ok'); };
      globalThis.reading = c.fetchFor(c.frames.get(id), 'https://catalog.example/items', {}).then(() => 'read', (e) => e.message);
    }, id);
    try {
      await shows('catalog.example');
      await p.run((id) => app.canvas.keep.change((n) => { n.examples[id] = [{ url: 'https://catalog.example/other' }]; return n; }), id);
      await click('Allow once'); assert.match(await p.run(() => reading), /source changed/i);
      assert.equal(await p.run(() => reads), 0);
    } finally { await p.run((id) => app.canvas.saveNow((n) => { delete n.examples[id]; }), id); }
  });
  await check('saved examples compare outputs and writes before publication without modifying records or model context', async () => {
    await p.run((id) => {
      app.canvas.onExamples(app.canvas.piece(id));
      const fields = document.querySelectorAll('.examples input,.examples textarea');
      ['private-fixture', 'Go', 'New private-fixture', '1'].forEach((v, i) => { fields[i].value = v; });
    }, id);
    await p.run(() => {
      const save = [...document.querySelectorAll('.dialog button')].find((b) => b.textContent === 'Keep this example');
      save.click(); save.click(); document.querySelector('.examples textarea').value = 'the next example';
    });
    await shows('Kept on this device.');
    assert.deepEqual(await p.run(() => [document.querySelector('.examples textarea').value, document.querySelectorAll('.dialog .item').length]), ['the next example', 1]);
    await click('Try them now'); await shows('Not all of them work');
    assert.match(await p.run(() => document.querySelector('.dialog').innerText), /Old private-fixture/);
    await p.run(() => document.querySelector('.dialog').remove());
    const build = x.build('Change Tester', id);
    await shows('Take the change'); assert.match(await x.seen('Tester'), /Old/);
    assert.equal(await p.run(() => app.space.state.get('test:1')), null);
    await click('Take the change'); assert((await build).ok); assert.equal((await x.last()).state, 'Done, and your examples work');
    assert.doesNotMatch(JSON.stringify(model.asked.at(-1)), /private-fixture|unrelated-sample/);
    assert.equal(await p.run(() => app.space.state.get('test:1')), null);
  }, 25_000);
  await check('a late private change cannot replace a newer personal version', async () => {
    const build = x.build('Change Tester', id, null, true);
    await shows('Take the change');
    try {
      await p.run((id) => app.canvas.wear(id, '<p>My newer edit</p>'), id);
      await click('Take the change');
      const result = await build;
      assert(!result.ok); assert.match(result.says, /changed meanwhile/);
      assert.equal((await x.piece('Tester')).code, '<p>My newer edit</p>');
    } finally { await p.run((id) => app.canvas.wear(id, null), id); }
  }, 25_000);
  await check('a tested personal change cannot overwrite a version saved in another tab', async () => {
    const build = x.build('Change Tester', id, null, true);
    await shows('Take the change');
    const newer = '<p>Saved in the other tab</p>';
    try {
      await p.run((id, code) => app.canvas.keep.change((n) => { n.lens[id] = { code, at: Date.now() }; return n; }), id, newer);
      await click('Take the change');
      const result = await build;
      assert(!result.ok); assert.match(result.says, /changed meanwhile/);
      assert.equal(await p.run(async (id) => { await app.canvas.saveNow(); return (await app.canvas.keep.get()).lens[id].code; }, id), newer);
    } finally { await p.run((id) => app.canvas.saveNow((n) => { delete n.lens[id]; }), id); }
  }, 25_000);
  await check('Stop while a tested change is waiting in the write queue prevents publication', async () => {
    const build = x.build('Change Tester', id);
    await shows('Take the change');
    const before = await p.run((id) => {
      const { space } = app, set = space.set;
      space.next(() => new Promise((ok) => { globalThis.resumeWrites = ok; }));
      space.set = function (v, ...args) {
        if (v[id]) { globalThis.queued = true; space.set = set; }
        return set.call(this, v, ...args);
      };
      return space.state.records.get(id).last.id;
    }, id);
    try {
      await click('Take the change'); await until('queued', () => p.run(() => globalThis.queued));
      await p.run(() => app.canvas.stopWork(app.canvas.works[0].id));
    } finally { await p.run(() => resumeWrites()); }
    assert(!(await build).ok); assert.equal((await x.last()).state, 'Stopped');
    assert.equal(await p.run((id) => app.space.state.records.get(id).last.id, id), before);
  }, 25_000);
  await check('an open examples dialog cannot remove a replacement saved elsewhere', async () => {
    const before = await p.run(async (id) => {
      const c = app.canvas; await c.saveNow(); c.onExamples(c.piece(id));
      await c.keep.change((notes) => { notes.examples[id][0].expected = 'a newer example'; return notes; });
      return c.mine.examples[id];
    }, id);
    try {
      await click('Remove'); await shows('examples changed');
      assert.equal(await p.run(async (id) => (await app.canvas.keep.get()).examples[id][0].expected, id), 'a newer example');
    } finally {
      await p.run(async (id, before) => { const c = app.canvas; document.querySelector('.dialog').remove(); await c.saveNow(); c.mine.examples[id] = before; await c.saveNow(); }, id, before);
    }
  });
  await check('a queued change cannot ignore an example saved in another tab', async () => {
    await p.run(() => app.canvas.saveNow());
    const tab = await x.c.open(await p.run(() => location.href));
    try {
      await until('examples in both tabs', () => tab.run((id) => !!globalThis.app?.canvas.mine.examples?.[id]?.length, id).catch(() => false));
      await p.send('Page.bringToFront'); const build = x.build('Change Tester', id); await shows('Take the change');
      await p.run(() => { app.space.next(() => new Promise((ok) => { globalThis.resumeSave = ok; })); });
      try {
        await click('Take the change');
        await tab.run(async (id) => { const c = app.canvas; c.mine.examples[id][0].expected = 'different'; await c.saveNow(); }, id);
      } finally { await p.run(() => resumeSave()); }
      const result = await build; assert(!result.ok); assert.match(result.says, /examples changed/i);
    } finally {
      await tab.run(async (id) => { const c = app.canvas; c.mine.examples[id][0].expected = 'New private-fixture'; await c.saveNow(); }, id);
      await tab.close(); await p.run(() => app.canvas.saveNow());
    }
  }, 25_000);
  await check('a queued change cannot pass a new example it never ran', async () => {
    const build = x.build('Change Tester', id);
    await shows('Take the change');
    const before = await p.run((id) => {
      const { space } = app, set = space.set;
      space.next(() => new Promise((ok) => { globalThis.unblockApproval = ok; }));
      space.set = function (v, ...args) {
        if (v[id]) { globalThis.queuedApproval = true; space.set = set; }
        return set.call(this, v, ...args);
      };
      return space.state.records.get(id).last.id;
    }, id);
    try {
      await click('Take the change'); await until('queued', () => p.run(() => globalThis.queuedApproval));
      await p.run((id) => { app.canvas.mine.examples[id][0].expected = 'Not in either version'; }, id);
    } finally { await p.run(() => unblockApproval()); }
    const result = await build; assert(!result.ok); assert.match(result.says, /examples changed/i);
    assert.equal(await p.run((id) => app.space.state.records.get(id).last.id, id), before);
  }, 25_000);
  await check('removing the example while testing cannot display a stale result', async () => {
    const before = await p.run((id) => {
      app.canvas.onExamples(app.canvas.piece(id)); return app.canvas.mine.examples[id];
    }, id);
    try {
      await click('Try them now'); await shows('Checking…'); await click('Remove');
      await until('testing stopped', () => p.run(() => !document.querySelector('.dialog').innerText.includes('Checking…')), 3000);
      const text = await p.run(() => document.querySelector('.dialog').innerText);
      assert.doesNotMatch(text, /of them work|private-fixture/);
      assert.match(text, /No examples/);
    } finally {
      await p.run((id, before) => { document.querySelector('.dialog').remove(); app.canvas.mine.examples[id] = before; }, id, before);
    }
  });
  await check('replay denies live calls even if the page would catch errors and print success', async () => {
    const mock = `<button onclick="space.fetch('https://other.example').catch(()=>{})">Go</button><p>New private-fixture</p>`;
    await p.run((id, code) => {
      const c = app.canvas; c.mine.examples[id][0].input = ''; c.mine.examples[id][0].count = 0;
      globalThis.decision = c.checkChange(c.piece(id), code);
    }, id, mock);
    await shows('It asked for an address that is not saved here'); await click('Leave it as it was');
    assert.equal(await p.run(() => globalThis.decision), false); assert.equal(await p.run(() => globalThis.requests ?? 0), 0);
  });
  await check('a recorded GET must match exactly; an omitted request or a changed filter fails closed', async () => {
    const url = 'https://data.example/catalog?from=2020&to=2021', response = 'recorded sample';
    const run = (code) => p.run((id, url, response, code) => {
      const c = app.canvas;
      c.mine.examples[id] = [{ url, response, expected: response, count: 0, input: '', button: 'Go' }];
      globalThis.decision = c.checkChange(c.piece(id), code);
    }, id, url, response, code);
    await run(`<button onclick="space.fetch('${url}').then(r=>r.text()).then(s=>document.querySelector('p').textContent=s)">Go</button><p></p>`);
    await shows('Take the change'); await click('Take the change'); assert.equal(await p.run(() => globalThis.decision), true);
    await run(`<button>Go</button><p>${response}</p>`);
    await shows('It did not ask for the page'); await click('Leave it as it was');
    assert.equal(await p.run(() => globalThis.decision), false);
    for (const [u, o] of [[url + '0', {}], [url, { method: 'POST' }], [url, { headers: { accept: 'application/json' } }]]) {
      assert.match(await p.run((id, u, o) => app.canvas.fetchFor(app.canvas.frames.get(id), u, o).catch((e) => e.message), id, u, o), /differs/);
    }
    assert.equal(await p.run(() => globalThis.requests ?? 0), 0);
  });
  await check('a dynamic subscription starts with the actual IDs, not a spurious empty list while they load', async () => {
    await p.run(() => app.space.set({ 'dynamic:a': { n: 1 } }));
    await p.inside('Tester', () => {
      globalThis.initial = []; globalThis.finishIds = space.watchChanges('dynamic', (ids) => initial.push(ids));
      const off = space.watchChanges('dynamic', () => initial.push('cancelled')); off();
    });
    await until('initial records', () => p.inside('Tester', () => !!space.get('dynamic:a')));
    assert.deepEqual(await p.inside('Tester', () => { finishIds(); return initial; }), [['dynamic:a']]);
  });
  await check('two changed-ID subscriptions to the same callback stop independently', async () => {
    await p.inside('Tester', () => {
      globalThis.seenIds = []; const run = (ids) => seenIds.push(...ids);
      const first = space.watchChanges('separate', run); globalThis.lastOff = space.watchChanges('separate', run); first(); first();
    });
    await p.run(() => app.space.set({ 'separate:a': { value: 1 } }));
    await until('record arrived', () => p.inside('Tester', () => !!space.get('separate:a')));
    assert.deepEqual(await p.inside('Tester', () => { lastOff(); return seenIds; }), ['separate:a']);
  });
  await check('changed-ID subscriptions send only changed records, including removals, then unsubscribe', async () => {
    await p.run(() => app.space.set({ 'row:a': { n: 1 }, 'row:b': { n: 2 } }));
    await p.inside('Tester', () => { globalThis.batches = []; globalThis.off = space.watchChanges('row', (ids) => batches.push(ids.map((id) => [id, space.get(id)?.n ?? null]))); });
    const batches = () => p.inside('Tester', () => globalThis.batches.filter((b) => b.length));
    await until('both', async () => (await batches())[0]?.length === 2);
    await p.run(() => app.space.set({ 'row:a': { n: 3 } })); await until('one', async () => (await batches()).length === 2);
    await p.run(() => app.space.set({ 'row:b': { $gone: true } })); await until('removed', async () => (await batches()).length === 3);
    await p.run(() => app.space.set({ row: { n: 5 } })); await until('an ID without a colon', async () => (await batches()).length === 4);
    await p.inside('Tester', () => off()); await p.run(() => app.space.set({ 'row:a': { n: 4 } }));
    await until('read it', () => p.inside('Tester', () => space.get('row:a').n === 4));
    assert.deepEqual((await batches()).slice(1), [[['row:a', 3]], [['row:b', null]], [['row', 5]]]);
  });
  await check('a tool using watchChanges is found as a view of those records', async () => {
    const view = '_piece:rowview';
    await p.run((view) => app.space.set({ [view]: { name: 'Row view', code: `<p>Rows</p><script>space.watchChanges('row', ids => {});</script>` } }), view);
    assert(await p.run((id) => app.canvas.showing('row').some((p) => p.id === id), view));
  });
  await check('the host can review an ordinary record and refuses to approve a stale screen', async () => {
    await p.run(() => {
      app.sheet.toggle(true);
      [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === 'Review records').click();
      [...document.querySelectorAll('.dialog .kinds button')].find((b) => b.querySelector('b').textContent === 'unrelated').click();
    });
    await click('Refresh');
    assert(await p.run(() => !document.querySelector('.dialog select') && document.querySelector('.dialog footer button').textContent === 'Save as a table'));
    await p.run(() => {
      document.querySelector('.dialog .records button').click();
      document.querySelector('.dialog textarea').value = 'My note';
      return app.space.set({ 'unrelated:x': { secret: 'corrected' } });
    });
    assert.equal(await p.run(() => !!document.querySelector('.dialog footer')), false);
    await click('Verified'); await shows('changed meanwhile');
    assert.equal(await p.run(() => document.querySelector('.dialog textarea').value), 'My note');
    await click('Verified'); await shows('Saved.');
    assert.equal(await p.run(() => app.space.state.get('_review:unrelated:x').decision.choice), 'Verified');
    assert.equal(await p.run(() => app.canvas.row('_review:unrelated:x')), null);
    await click('‹ Records');
    assert.equal(await p.run(() => document.activeElement.querySelector('small').textContent), 'Verified');
    await shows('1 of 1 eligible');
    await p.run(() => app.space.set({ 'unrelated:x': { secret: 'changed after verification' } }));
    await shows('0 of 1 eligible');
    assert.equal(await p.run(() => document.activeElement.querySelector('small').textContent), 'Source changed');
    await p.run(() => app.space.set({ 'unrelated:x': { title: 'New label' } }));
    await shows('Refresh before exporting');
    await click('Save as a table'); await shows('New label');
    await click('Save as a table'); await shows('No file created');
    await p.run(() => document.querySelector('.dialog').remove());
  });
  await check('same-name rows are distinct, notes survive browsing, and a queued review only accepts one choice', async () => {
    await p.run(async () => {
      await app.space.set({ 'pair:a': { title: 'Draft' }, 'pair:b': { title: 'Draft' } });
      app.sheet.toggle(true);
      [...app.sheet.el.querySelectorAll('button')].find((b) => b.textContent === 'Review records').click();
      [...document.querySelectorAll('.kinds b')].find((b) => b.textContent === 'pair').click();
    });
    const open = (i) => p.run((i) => { document.querySelectorAll('.records button')[i].click(); return document.querySelector('.decision textarea').value; }, i);
    try {
      assert.deepEqual(await p.run(() => [...document.querySelectorAll('.records button')].map((b) => b.innerText.includes(b.title))), [true, true]);
      await open(0);
      await p.run(() => { document.querySelector('.decision textarea').value = 'For A'; });
      await click('‹ Records'); assert.equal(await open(1), '');
      await click('‹ Records'); await click('Refresh'); assert.equal(await open(0), 'For A');
      await p.run(() => { app.space.next(() => new Promise((ok) => { globalThis.finishReview = ok; })); });
      await click('Flagged');
      assert(await p.run(() => document.querySelector('.decision textarea').readOnly && !document.querySelector('.decision button:enabled')));
      await p.run(() => finishReview()); await shows('Saved.');
      assert.deepEqual(await p.run(() => {
        const d = app.space.state.get('_review:pair:a').decision;
        return [d.choice, d.note, document.querySelector('.decision textarea').value];
      }), ['Flagged', 'For A', '']);
      await click('‹ Records'); await click('Save as a table'); await shows('No file created. None of 2 records are eligible.');
      assert.equal(await open(0), '');
    } finally { await p.run(() => { globalThis.finishReview?.(); delete globalThis.finishReview; document.querySelector('.dialog')?.remove(); }); }
  });
  await check('a failed address update preserves the working server; forgetting it stops use in another tab', async () => {
    const server = await fakeModel([[/./, 'Yes']], { key: 'fixture' }); let tab;
    try {
      await p.run((url) => app.sheet.addModel(url + ' fixture'), server.url);
      tab = await x.c.open(await p.run(() => location.href));
      await until('the other tab knows this server', () => tab.run((url) => globalThis.app?.models.all.some((r) => r.id.includes(url)), server.url).catch(() => false));
      await tab.run((url) => app.models.choose(app.models.all.find((r) => r.id.includes(url)).id), server.url);
      assert.equal(await p.run((url) => app.sheet.choice.take({ base: url, key: 'typo' }), server.url), false);
      assert(await p.run((url) => app.models.all.some((r) => r.id.includes(url)), server.url));
      await p.run(async (url) => { const c = app.sheet.choice; await c.forget((await c.saved()).find((s) => s.base === url)); }, server.url);
      assert.equal(await tab.run(() => app.models.think({ messages: [{ role: 'user', content: 'hello' }] }).then(() => true, () => false)), false);
      assert.equal(server.asked.length, 0);
      await until('no longer shown', () => tab.run(() => !app.models.ready()));
    } finally { await tab?.close(); server.close(); }
  }, 25_000);
  await check('a saved address and key can still be forgotten when the server is offline', async () => {
    const server = await fakeModel([[/./, 'Yes']], { key: 'fixture' });
    try { await p.run((url) => app.sheet.addModel(url + ' fixture'), server.url); } finally { server.close(); }
    await p.run(async () => { await app.models.look(); app.sheet.toggle(true); app.sheet.draw(); });
    await until('the offline address is offered for removal', () => p.run((url) => {
      const button = [...document.querySelectorAll('#sheet [data-part=model] button')].find((b) => b.ariaLabel === `Forget ${new URL(url).host}`);
      if (button) button.click(); return !!button;
    }, server.url), 2500);
    await until('forgotten', () => p.run(async (url) => !(await app.sheet.choice.saved()).some((s) => s.base === url), server.url));
  });
  await sleep(50);
} finally { await x.end(); model.close(); }
done();
