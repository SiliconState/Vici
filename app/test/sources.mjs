// Public example names only. No real web traffic, proxies, keys or attached files.
import assert from 'node:assert/strict';
import { check, done } from './check.mjs';
import { until } from './chrome.mjs';
import { visit } from './visit.mjs';
const x = await visit('sources', { width: 320, height: 568 }), { p } = x;
const id = '_piece:read', page = 'https://trains.example/times', url = page + '?city=Lake%20View', other = 'https://data.example/schedule';
const press = (text) => p.run((text) => {
  const el = [...document.querySelectorAll('#cards button')].findLast((b) => b.textContent === text);
  if (!el) throw Error('Missing ' + text); el.click();
}, text);
const shown = (text) => until(text, () => p.run((t) => document.querySelector('#cards').innerText.includes(t), text));
const run = (u = url, o = {}) => p.run((u, o) => { globalThis.result = read(u, o); }, u, o);
const get = (u = url, o = {}) => p.run((u, o) => read(u, o), u, o);
const last = () => p.run(() => result);
const close = () => p.run(() => document.querySelector('.dialog').remove());
const open = () => p.run(() => app.sheet.permissions(f));
const set = (to) => p.run((to, url) => {
  const entry = [...document.querySelectorAll('.read-options > details')].find((d) => d.firstChild.textContent === url);
  const a = entry.querySelector('input'); entry.open = a.closest('details').open = true; a.value = to;
  a.closest('.row').querySelector('button').click();
}, to, url);
const mock = () => p.run((id) => {
  globalThis.f = app.canvas.frames.get(id); globalThis.went = [];
  globalThis.read = async (u, o) => {
    try { const r = await app.canvas.fetchFor(f, u, o); return [r.status, new TextDecoder().decode(r.body)]; }
    catch (e) { return e.message; }
  };
  globalThis.fetch = async (u, o) => {
    went.push({ u, how: o.method, redirect: o.redirect, credentials: o.credentials, referrer: o.referrerPolicy });
    if (u.startsWith('https://trains.example/times') && (!o.method || o.method === 'GET')) throw TypeError('Failed to fetch');
    return new Response('from the site');
  };
}, id);
const ready = () => until('tool started', () => p.run((id) => !!globalThis.app?.canvas.frames.has(id), id).catch(() => false));
try {
  await p.run((id) => app.space.set({ [id]: { name: 'Timetable', code: '<h2>Next train</h2>', x: 60, y: 100, w: 300, h: 200 } }), id);
  await ready(); await mock();
  await check('a failed read suggests choices without forwarding, writing, or including the query in a notice', async () => {
    await run(); await shown('use trains.example'); await press('Allow');
    const failure = await last();
    assert.match(failure, /Browser read failed.*CORS.*Vici Desktop/);
    assert.doesNotMatch(failure, /denied|permission|cancelled|Lake/i);
    assert.equal(await p.run(() => went.length), 1); assert(!await p.run(() => app.canvas.cards.innerText.includes('Lake')));
    await press('Options'); await shown('Use a file once');
    await until('dialog in place', () => p.run(() => !document.querySelector('.dialog').getAnimations().length)); await x.shot('web-options');
    assert(await p.run(() => { const d = document.querySelector('.dialog'), b = d.querySelector('header .plain'), r = b.getBoundingClientRect(); return d.scrollWidth <= d.clientWidth && document.elementFromPoint(r.left + 4, r.top + 4) === b; }));
    await press('Ask for a change');
    assert(await p.run(() => { const c = app.canvas, draft = c.box.querySelector('textarea').value; c.box.close(); return !draft.includes('Lake') && draft.includes('last good') && !c.works.length; }));
  });
  await check('a file is consumed once by the identical read only, and is not added to the canvas', async () => {
    await open(); await p.run(() => {
      const click = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () {
        const transfer = new DataTransfer(); transfer.items.add(new File(['file data'], 'sample.csv')); this.files = transfer.files; this.onchange();
      };
      try { [...app.canvas.cards.querySelectorAll('button')].find((b) => b.textContent === 'Use a file once').click(); }
      finally { HTMLInputElement.prototype.click = click; }
    });
    await shown('sample.csv');
    assert(await p.run((url) => {
      const box = document.querySelector('.read-options');
      return box.querySelector('.item').textContent.includes(url) && [...box.querySelectorAll('button')].find((b) => b.textContent === 'Use a file once').disabled;
    }, url));
    await close();
    assert.match(await get(page + '?area=west'), /CORS/);
    assert.deepEqual(await get(), [200, 'file data']); assert.match(await get(), /CORS/);
    assert.deepEqual(await p.run(() => [went.length, app.space.files.list.length]), [3, 0]);
  });
  await check('a user-selected equivalent path needs its own permission, preserves queries, and never carries sends', async () => {
    await open();
    for (const bad of ['http://data.example/', 'https://localhost/', 'https://data.example/?key=1', page]) {
      await set(bad); await shown('another public HTTPS address');
      assert.equal(await p.run(() => Object.keys(app.canvas.mine.sources ?? {}).length), 0);
    }
    await set(other); await shown('Saved here.'); await close();
    assert(!await p.run(() => JSON.stringify(app.canvas.mine.sources).includes('Lake')));
    await run(); await shown('use data.example'); assert.equal(await p.run(() => went.length), 3); await press('Allow');
    assert.deepEqual(await last(), [200, 'from the site']);
    assert.deepEqual(await p.run(() => went.at(-1)), { u: other + '?city=Lake%20View', credentials: 'omit', redirect: 'error', referrer: 'no-referrer' });
    for (const query of ['?city=North', '?area=A+B&area=E%2BF&n=', '?']) {
      await get(page + query); assert.equal(await p.run(() => went.at(-1).u), other + query);
    }
    await get('https://trains.example/lines'); assert.equal(await p.run(() => went.at(-1).u), 'https://trains.example/lines');
    await run(url, { method: 'POST', body: 'write' }); await shown('Send to'); await press('Allow'); await last();
    assert.equal(await p.run(() => went.at(-1).u), url);
    await get(url, { headers: { Accept: 'application/json' } }); assert.equal(await p.run(() => went.at(-1).u), url);
    assert(!await p.run(() => JSON.stringify([...app.space.history.log.values()]).includes('data.example')));
  });
  await check('a saved tool reading on startup gets the same source as when its button is pressed', async () => {
    const result = await p.run(async (url) => {
      const c = app.canvas;
      // Hold the normal startup interval between loading the code and settle().
      c.frames.delete(f.id); c.coming.set(f.id, f);
      try { return await read(url, {}); }
      finally { c.coming.delete(f.id); c.frames.set(f.id, f); }
    }, url);
    assert.deepEqual(result, [200, 'from the site']);
    assert.equal(await p.run(() => went.at(-1).u), other + '?city=Lake%20View');
  });
  await check('saved sources survive reload, respect Examples and revocation while waiting on permission, and never follow a revision', async () => {
    await p.afresh(); await ready(); await mock(); await get(); assert.equal(await p.run(() => went.at(-1).u), other + '?city=Lake%20View');
    await p.run((url) => app.canvas.saveNow((n) => { (n.examples ??= {})[f.id] = [{ url }]; }), url);
    assert.match(await get(), /Examples pin/);
    await p.run(() => app.canvas.saveNow((n) => { delete n.examples[f.id]; delete n.grants[f.id]['site:https://data.example']; }));
    await run(); await shown('use data.example'); await open(); await press('Remove source');
    await until('removed', () => p.run(() => !Object.keys(app.canvas.mine.sources).length)); await close(); await press('Allow');
    assert.match(await last(), /changed/); assert.equal(await p.run(() => went.length), 1);
    assert.match(await get(), /CORS/); await open(); await set(other); await shown('Saved here.'); await close();
    await p.run((id) => app.space.set({ [id]: { code: '<h2>New schedule</h2>' } }), id);
    await until('new tool', () => p.run((id) => app.canvas.frames.get(id)?.code.includes('New schedule'), id)); await mock();
    await run(); await shown('use trains.example'); await press('Allow once'); assert.match(await last(), /CORS/);
    assert.equal(await p.run(() => went.at(-1).u), url);
    await open();
    const rows = await p.run(() => [...document.querySelectorAll('.dialog .item')].map((i) => i.innerText));
    await close();
    assert(rows.some((v) => v.includes('schedule') && v.includes('another version')), 'a saved path is not active on the new version');
    assert(!rows.some((v) => v.includes('data.example') && v.includes('· Allowed')), 'the old approval does not cover this version');
  });
  await check('two failed filters on one path stay distinct; a successful retry clears only its own option', async () => {
    await run(); await shown('use trains.example'); await press('Allow'); await last();
    const west = page + '?area=west';
    assert.match(await get(west), /CORS/);
    const choices = async () => {
      await open();
      const urls = await p.run(() => [...document.querySelectorAll('.read-options > details > summary')].map((e) => e.textContent));
      await close(); return urls;
    };
    const both = await choices();
    await p.run(() => { globalThis.fetch = async () => new Response('truncated', { headers: { 'content-length': '25000001' } }); });
    assert.match(await get(west), /too large/); assert.deepEqual(await choices(), both);
    await p.run(() => { globalThis.fetch = async () => new Response('back online'); });
    assert.deepEqual(await get(west), [200, 'back online']);
    assert.deepEqual([both, await choices()], [[west, url], [url]]);
  });
  await check('a late success from a previous retry cannot clear a more recent failure of the same address', async () => {
    await p.run(() => { globalThis.fetch = () => new Promise(ok => { globalThis.release = () => ok(new Response('old result')); }); });
    await run(); await until('earlier retry started', () => p.run(() => !!globalThis.release));
    await mock(); assert.match(await get(), /CORS/);
    await p.run(() => { release(); delete globalThis.release; });
    assert.deepEqual(await last(), [200, 'old result']);
    assert(await p.run(url => f.failedReads.has(url), url));
  });
  await check('an identical-code revision retires the old read options without requiring a new frame', async () => {
    await open();
    await p.run(() => app.space.set({ [f.id]: { code: f.code } }));
    await set(other);
    const message = await p.run(() => document.querySelector('.read-options [role=status]').textContent);
    await close();
    assert.match(message, /changed\. Check Permissions/);
    await open();
    assert(!await p.run(() => !!document.querySelector('.read-options > details')));
    await close();
  });
  await check('late reads from an older revision cannot add or remove choices for the current version', async () => {
    const start = async () => {
      await p.run(() => { globalThis.fetch = () => new Promise((ok, no) => { globalThis.finish = (good) => good ? ok(new Response('earlier')) : no(TypeError('offline')); }); });
      await run(); await shown('use trains.example'); await press('Allow');
      await until('read started', () => p.run(() => !!globalThis.finish));
      await p.run(() => app.space.set({ [f.id]: { code: f.code } }));
    };
    const end = async (good) => { await p.run((good) => { finish(good); delete globalThis.finish; }, good); await last(); };
    await start(); await end(false);
    const stale = await p.run(() => !!f.failedReads?.size);
    await start(); await mock();
    await p.run((u) => { globalThis.newer = read(u, {}); }, url);
    await shown('use trains.example'); await press('Allow'); assert.match(await p.run(() => newer), /CORS/);
    await end(true);
    assert.deepEqual([stale, await p.run(() => !!f.failedReads?.size)], [false, true]);
  });
  await check('closing the frame aborts a browser read as well as a desktop one', async () => {
    const result = await p.run(async () => {
      const c = app.canvas, frame = c.frames.get(f.id), original = globalThis.fetch;
      let ready, finish, signal;
      const started = new Promise(ok => { ready = ok; });
      globalThis.fetch = (_, options) => new Promise(ok => { signal = options.signal; finish = ok; ready(); });
      const url = 'https://closing.example/data', key = 'site:https://closing.example';
      try {
        await c.changeGrant(f.id, key, undefined, { ...c.whose(frame), ok: true });
        const pending = read(url, {});
        await started; frame.close(); finish(new Response('late'));
        return [!!signal?.aborted, await pending];
      } finally { globalThis.fetch = original; }
    });
    assert.equal(result[0], true); assert.match(result[1], /closed/);
  });
  await check('Chrome enforces CORS on the original read; a compatible source works through the same tool button', async () => {
    const { host, flagsFor } = await import('./web-host.mjs');
    const denied = await host(), permitted = await host({ headers: { 'access-control-allow-origin': '*' } });
    const device = await visit('browser-reads', { flags: flagsFor() });
    const tab = device.p;
    const act = (label) => tab.run((label) => [...app.canvas.cards.querySelectorAll('button')].find((b) => b.textContent === label).click(), label);
    const ask = (text) => until(text, () => tab.run((s) => app.canvas.cards.innerText.includes(s), text));
    try {
      const path = 'app.webmanifest?station=Five%20Oaks';
      await tab.run((url) => app.space.set({ '_piece:lookup': {
        name: 'Lookup', x: 200, y: 100, w: 300, h: 200,
        code: `<button>Read</button><output></output><script>document.querySelector('button').onclick=async()=>{
          const out=document.querySelector('output');
          try { out.textContent=(await (await space.fetch(${JSON.stringify(url)})).json()).name; }
          catch(e) { out.textContent=e.message; }
        }</script>`,
      } }), denied.url + path);
      await until('button', () => tab.run(() => app.canvas.frames.has('_piece:lookup')));
      const retry = () => tab.inside('Lookup', () => document.querySelector('button').click());
      await retry(); await ask('Let “Lookup” use'); await act('Allow'); await ask('Options');
      await until('blocked', async () => (await device.seen('Lookup')).includes('CORS'));
      assert.deepEqual(denied.asked, ['/' + path]); assert.deepEqual(permitted.asked, []);
      await act('Options');
      await tab.run((url) => { const input = document.querySelector('.read-options input'); input.closest('details').open = true; input.value = url; }, permitted.url + 'app.webmanifest');
      await act('Use this source'); await ask('Saved here.');
      await tab.run(() => document.querySelector('.dialog').remove());
      await retry(); await ask('Let “Lookup” use'); await act('Allow once');
      await until('read from the compatible source', async () => (await device.seen('Lookup')).includes('Vici'));
      assert.deepEqual(permitted.asked, ['/' + path]); assert.equal(denied.asked.length, 1);
    } finally { await device.end(); await denied.stop(); await permitted.stop(); }
  });
} finally { await x.end(); }
done();
