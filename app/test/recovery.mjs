// Exercise the real owner page with disposable accounts, not a mock of IndexedDB.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { start, tmp, visit } from './visit.mjs';
import { until } from './chrome.mjs';
import { check, done, freePort } from './check.mjs';
import { openWindow, windowsProfile } from '../src/home/window.mjs';
import { newKey } from '../src/core/crypto.mjs';
import { newSpace, readLink } from '../src/core/invite.mjs';
import { Space } from '../src/core/space.mjs';
import { desktop } from '../src/home/desktop.mjs';

const server = (dir, port, desktop = true) => start({ dir, port, quiet: true, desktop, local: true, models: false, heavy: false });
const session = (dir) => path.join(dir, 'session.json');
const saved = (dir) => JSON.parse(fs.readFileSync(session(dir), 'utf8'));
const loaded = (p) => until('canvas opens', () => p.run(() => !!globalThis.app?.canvas));
async function create(home, extra = {}) {
  const x = await visit('original', { home, ...extra });
  try {
    const { p } = x;
    const id = await p.run(async () => {
      await app.space.set({ 'task:kept': { title: 'Not a blank copy' }, '_canvas:main': { name: 'Before restart' } });
      await app.sheet.kv.set('browser-only', 'private');
      return { address: app.address, pub: app.space.me.pub };
    });
    await until('machine holds the data', () => {
      const s = home.spaces.get(id.address);
      return s?.member && s.home.saved && s.state.get('task:kept')?.title;
    });
    return id;
  } finally { await x.end(); }
}

await check('separate persistent profiles per browser and data directory, even when a launcher fails', async () => {
  const dir = path.join(tmp, 'user data'), args = [];
  const run = (cmd, flags) => { args.push(flags); return { on(event, fn) { if (event === 'error' && cmd.endsWith('brave')) fn(); } }; };
  for (const found of [['/usr/bin/brave', '/usr/bin/chromium'], ['/home/edge/bin/google-chrome'], ['/usr/bin/chromium']]) openWindow('http://localhost/', { run, found, dir });
  assert.deepEqual(args.map((flags) => path.basename(flags[2])), ['brave', 'chromium', 'chrome', 'chromium']);
  assert.equal(args[1][2], '--user-data-dir=' + path.join(dir, 'window', 'chromium'));
  assert.deepEqual(args[1], args[3]);
});
await check('a Windows browser on WSL gets a local profile per distro, directory and browser', () => {
  const folder = String.raw`\\wsl.localhost\Ubuntu\home\ana\.vici`, local = () => String.raw`C:\Users\Ana\AppData\Local`;
  const at = (f, browser = 'chrome') => windowsProfile(f, browser, local);
  assert(at(folder).startsWith(local() + '\\'));
  assert.equal(at(folder), at(folder));
  assert.equal(new Set([at(folder), at(folder + '2'), at(folder.replace('Ubuntu', 'Debian')), at(folder, 'edge')]).size, 4);
  assert.equal(path.win32.dirname(at(folder)), path.win32.dirname(at(folder, 'edge')));
  assert.equal(at('D:\\data', 'edge'), 'D:\\data\\window\\windows-edge');
  assert.throws(() => windowsProfile(folder, 'chrome', () => folder));
});
await check('desktop requests need an object, and a refused first open never creates a session', async () => {
  const dir = path.join(tmp, 'refused'); fs.mkdirSync(dir);
  const serve = desktop(dir, { pub: (await newKey()).pub, canvases: [] }, new Map());
  const open = (body) => serve('open', Object.assign([Buffer.from(JSON.stringify(body))], { headers: { 'content-type': 'application/json' } }));
  for (const value of [null, [], 'not an object', 1]) await assert.rejects(open(value), { status: 400 });
  const me = { ...await newKey(), name: 'New', color: '#5c6052' };
  await assert.rejects(open({ me, pub: me.pub, join: true, address: me.pub }), { status: 409 });
  assert(!fs.existsSync(session(dir)));
});
await check('malformed options and incomplete directory keys do not change the saved session', async () => {
  const dir = path.join(tmp, 'invalid'); fs.mkdirSync(dir);
  const serve = desktop(dir, { pub: (await newKey()).pub, canvases: [] }, new Map());
  const call = (action, body) => serve(action, Object.assign([Buffer.from(JSON.stringify(body))], { headers: { 'content-type': 'application/json' } }));
  const me = { ...await newKey(), name: 'Ana', color: '#abc' }, link = await newSpace(me);
  const row = { link, address: readLink(link).address, name: 'Notes', at: 1, older: [] };
  await call('save', { me, spaces: [row] });
  const before = saved(dir);
  for (const held of [0, null, 'false']) await assert.rejects(call('read', { held }), { status: 400 });
  await assert.rejects(call('save', { me: { ...me, name: 'Other' }, spaces: [], rename: 'false' }), { status: 400 });
  await assert.rejects(call('import', { pub: me.pub, spaces: [], rename: true }), { status: 400 });
  for (const bad of [{ me: '' }, { copy: false }]) await assert.rejects(call('save', { me, spaces: [{ ...row, at: 2, ...bad }] }), { status: 400 });
  assert.deepEqual(saved(dir), before);
});
await check('a misplaced machine identity on disk cannot become the desktop person', async () => {
  const dir = path.join(tmp, 'machine'); fs.mkdirSync(dir);
  const me = { ...await newKey(), name: 'Home', color: '#abc' };
  const serve = desktop(dir, { pub: me.pub, canvases: [] }, new Map());
  const text = JSON.stringify({ version: 1, me, spaces: [] });
  fs.writeFileSync(session(dir), text);
  await assert.rejects(serve('read', Object.assign([Buffer.from('{}')], { headers: { 'content-type': 'application/json' } })), { status: 500 });
  assert.equal(fs.readFileSync(session(dir), 'utf8'), text);
  fs.unlinkSync(session(dir));
  const owner = { ...await newKey(), name: 'Ana', color: '#abc' }, link = await newSpace(owner);
  const row = { link, address: readLink(link).address, name: 'Notes', at: 1, older: [] };
  for (const key of ['me', 'copy']) {
    const body = JSON.stringify({ me: owner, spaces: [{ ...row, [key]: me }] });
    await assert.rejects(serve('save', Object.assign([Buffer.from(body)], { headers: { 'content-type': 'application/json' } })), { status: 409 });
  }
  assert(!fs.existsSync(session(dir)));
});
await check('full directory saves keep imported memberships and accept an offline backup key rotation', async () => {
  const dir = path.join(tmp, 'rotation'); fs.mkdirSync(dir);
  const me = { ...await newKey(), name: 'Bea', color: '#5c6052' }, member = await newKey();
  const link = await newSpace(member, {}), row = { address: readLink(link).address, link, name: 'Notes', older: [] };
  const serve = desktop(dir, { pub: (await newKey()).pub, canvases: [] }, new Map());
  const save = (at, more = {}) => serve('save', Object.assign([Buffer.from(JSON.stringify({ me, spaces: [{ ...row, at, ...more }] }))], { headers: { 'content-type': 'application/json' } }));
  const rotated = await newKey();
  await save(1, { me: member, copy: await newKey() });
  const list = await serve('read', Object.assign([Buffer.from('{"held":true}')], { headers: { 'content-type': 'application/json' } }));
  assert.deepEqual(list, { held: [] }, 'polls never return the saved identity or directory');
  await save(2, { copy: rotated }); await save(3);
  await save(1, { copy: await newKey() });
  const [kept] = saved(dir).spaces;
  assert.equal(kept.at, 3); assert.equal(kept.me.pub, member.pub); assert.equal(kept.copy.pub, rotated.pub);
});
await check('same-name canvases: newest first, separate counts, and the machine link supplies the missing title', async () => {
  const dir = path.join(tmp, 'hints'); fs.mkdirSync(dir);
  const machine = { ...await newKey(), name: 'Desk', canvases: [] }, spaces = new Map();
  const me = { ...await newKey(), name: 'Bea', color: '#5c6052' };
  const serve = desktop(dir, machine, spaces);
  const call = (action, body) => serve(action, Object.assign([Buffer.from(JSON.stringify(body))], { headers: { 'content-type': 'application/json' } }));
  try {
    for (let n = 0; n < 2; n++) {
      const link = await newSpace(machine, { name: 'Projects' }), space = await Space.open({ link, me: machine });
      const { address } = space; spaces.set(address, space); machine.canvases.push({ address, link });
      await space.join(); space.home = { saved: true };
      if (n) await space.set({ 'task:1': { text: 'New' } });
    }
    const { held, me: owner, spaces: directory } = await call('read', {});
    assert.equal(owner, null); assert.deepEqual(directory, []);
    assert.deepEqual(await call('read', { held: true }), { held });
    assert.deepEqual(held.map((r) => r.name), ['Projects', 'Projects']);
    assert(held[0].at > held[1].at && held[0].changes > held[1].changes);
    const data = { address: held[0].address, me, pub: me.pub };
    await assert.rejects(call('open', data), { status: 403 });
    assert(!fs.existsSync(session(dir)));
    const { link } = await call('open', { ...data, join: true });
    assert.equal(readLink(link).hints.name, 'Projects');
    assert(!fs.existsSync(session(dir)), 'a lost response does not claim the desktop');
  } finally { for (const space of spaces.values()) await space.close(); }
});
await check('cleared browser, restarted desktop and changed port: same admin, full history, no grants or browser settings', async () => {
  const dir = path.join(tmp, 'desktop'); let h = await server(dir, await freePort());
  try {
    const { address, pub } = await create(h);
    const s = saved(dir); assert.equal(s.me.pub, pub); assert.notEqual(pub, h.me.pub);
    assert.equal(s.spaces[0].address, address);
    assert.deepEqual(Object.keys(s.spaces[0]).sort(), ['address', 'at', 'link', 'name', 'older']);
    if (process.platform !== 'win32') assert.equal(fs.statSync(session(dir)).mode & 0o077, 0);
    await h.close(); h = await server(dir, await freePort());
    const x = await visit('fresh', { home: h, quick: false });
    try {
      const { p } = x; await loaded(p);
      assert.deepEqual(await p.run(async () => [app.address, app.space.me.pub, app.space.role, app.space.state.get('task:kept')?.title,
        await app.sheet.kv.get('browser-only'), (await app.sheet.spaces.get(app.address)).recovering]), [address, pub, 'admin', 'Not a blank copy', null, false]);
      const names = await p.run(async () => {
        const { sheet, space } = app, { rename } = sheet.desktop;
        // Someone coming online while the save is in flight is not another rename.
        sheet.desktop.rename = () => { space.tell('people'); return rename(); };
        try { await sheet.rename('New name'); }
        finally { sheet.desktop.rename = rename; }
        return [space.me.name, space.people.get(space.me.pub).called, (await sheet.me()).name];
      });
      assert.deepEqual(names, ['New name', 'New name', 'New name']); assert.equal(saved(dir).me.name, 'New name');
      const opened = saved(dir).spaces[0].at;
      // This profile opened earlier. Its title and backup are still new edits.
      await p.run(async () => {
        await app.sheet.spaces.update(app.address, (r) => ({ ...r, at: 1 }));
        await app.space.set({ '_canvas:main': { name: 'Renamed later' } });
      });
      await until('older profile updates the name', () => saved(dir).spaces[0].name === 'Renamed later');
      const copy = await p.run(async () => {
        await app.sheet.spaces.update(app.address, (r) => ({ ...r, name: 'Stale' }));
        HTMLAnchorElement.prototype.click = () => {};
        await app.sheet.save();
        return (await app.sheet.spaces.get(app.address)).copy.pub;
      });
      const row = saved(dir).spaces[0];
      assert.equal(row.copy.pub, copy); assert.equal(row.name, 'Renamed later'); assert.equal(row.at, opened);
      await p.run(() => app.sheet.desktop.remove(app.address)); assert.equal(saved(dir).spaces.length, 0);
      await p.run(() => app.sheet.desktop.update(app.address)); assert.equal(saved(dir).spaces.length, 0);
      await until('reopen available', () => p.run(async () => (await app.sheet.desktop.held())[0].ready));
      await p.run(() => app.sheet.spaces.remove(app.address));
      const wrong = await newSpace(await newKey(), {});
      assert.deepEqual(await p.run(async (link) => {
        const { desktop, spaces } = app.sheet, [row] = await desktop.held(), original = window.fetch;
        window.fetch = async () => Response.json({ link });
        try {
          const failed = (p) => p.then(() => false, () => true);
          const results = [await failed(desktop.open(row)), !await spaces.get(app.address), await failed(desktop.rename())];
          for (const bad of [{ address: 'invalid' }, { changes: -1 }, { at: 'now' }]) {
            window.fetch = async () => Response.json({ held: [{ ...row, ...bad }] });
            results.push(await failed(desktop.held()));
          }
          return results;
        } finally { window.fetch = original; }
      }, wrong), [true, true, true, true, true, true], 'a different link, a missing acknowledgement and malformed held rows are not success');
      const prefix = await p.run(async () => app.sheet.desktop.open((await app.sheet.desktop.held())[0]));
      assert.equal(prefix, address.slice(0, 12));
      assert(await p.run(async () => (await app.sheet.spaces.get(app.address)).recovering));
      assert.equal(await p.run(() => location.hash), '#' + prefix);
      await p.afresh(); await loaded(p);
      assert.deepEqual(await p.run(() => [app.space.role, app.space.state.get('task:kept')?.title]), ['admin', 'Not a blank copy']);
    } finally { await x.end(); }
  } finally { await h.close(); }
}, 35_000);
await check('upgrade: the original profile keeps its identity and populates the desktop directory', async () => {
  const dir = path.join(tmp, 'older'), port = await freePort(), keep = path.join(tmp, 'old-browser');
  fs.mkdirSync(keep); let h = await server(dir, port, false);
  try {
    const id = await create(h, { keep }); assert(!fs.existsSync(session(dir)));
    await h.close(); h = await server(dir, port);
    const other = await visit('failed open', { home: h, quick: false });
    try {
      const { p } = other;
      await until('join available', () => p.run(() => document.querySelector('#welcome .primary')?.disabled === false));
      await p.run(() => document.querySelector('#welcome .primary').click());
      await until('asked to join', () => p.run(() => !!document.querySelector('#welcome input')));
      const space = h.spaces.get(id.address); space.leaving = true;
      await p.run(() => { document.querySelector('#welcome input').value = 'Bea'; document.querySelector('#welcome form').requestSubmit(); });
      await until('refused', () => p.run(() => document.body.innerText.includes('Could not open this canvas')));
      space.leaving = false;
      assert(!fs.existsSync(session(dir)));
      await p.afresh();
      await until('upgrade still offered', () => p.run(() => document.body?.innerText.includes('previous browser profile')));
      const x = await visit('upgrade', { home: h, quick: false, keep });
      try {
        await loaded(x.p);
        assert.equal(saved(dir).me.pub, id.pub); assert.equal(saved(dir).spaces[0].address, id.address);
        assert.equal(await x.p.run(() => app.sheet.kv.get('browser-only')), 'private');
      } finally { await x.end(); }
      await p.afresh(); await loaded(p);
      assert.equal(await p.run(() => app.space.me.pub), id.pub, 'failed recovery did not claim this browser either');
    } finally { await other.end(); }
  } finally { await h.close(); }
}, 40_000);
await check('recovery offers the first usable canvas, respects a choice through polling and clears a vanished list', async () => {
  const h = await server(path.join(tmp, 'picking'), await freePort());
  const x = await visit('picking', { home: h, quick: false, before: () => {
    const original = window.fetch;
    const row = (name, ready, allowed) => ({ address: name[0].repeat(43), name, ready, allowed, known: false, changes: 1, at: 1700000000000 });
    window.held = [row('Invitation needed', true, false), row('Available', true, true), row('Loading', false, false)];
    window.fetch = (url, init) => url === '/desktop/read' ? Promise.resolve(Response.json(JSON.parse(init.body).held ? { held: window.held } : { version: 1, me: null, held: window.held, spaces: [] })) : original(url, init);
  } });
  try {
    const { p } = x;
    const state = () => p.run(() => {
      const list = document.querySelector('#welcome select'), go = document.querySelector('#welcome .primary');
      return list && [list.selectedOptions[0]?.textContent.split(' · ')[0] ?? '', list.hidden, go.disabled, go.textContent];
    });
    await until('list of held canvases', state);
    assert.deepEqual(await state(), ['Available', false, false, 'Join as a member']);
    assert(await p.run(() => {
      const labels = [...document.querySelectorAll('#welcome option')].map((o) => o.textContent);
      const time = new Date(window.held[1].at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      return labels[1].includes(time) && !labels[2].includes(time);
    }));
    await x.shot('recovery');
    await p.run(() => {
      const list = document.querySelector('#welcome select'); list.selectedIndex = 0; list.dispatchEvent(new Event('change'));
      window.held.reverse();
    });
    await until('new order', () => p.run(() => document.querySelector('#welcome option').value === window.held[0].address));
    assert.deepEqual(await state(), ['Invitation needed', false, true, 'Ask for an invitation']);
    await p.run(() => { window.held.pop(); window.held[1].allowed = false; });
    await until('choice gone', () => p.run(() => document.querySelector('#welcome select').length === 2));
    await p.run(() => { window.held[1].allowed = true; }); // No change to labels or order.
    await until('an invitation becomes available', async () => (await state())[0] === 'Available');
    await p.run(() => { window.held = []; });
    await until('empty list', async () => (await state())[1]);
    assert.deepEqual(await state(), ['', true, true, 'No held canvases']);
  } finally { await x.end(); await h.close(); }
});
await check('legacy holder without original browser: explicit new membership, not the machine or an admin', async () => {
  const dir = path.join(tmp, 'lost'); let h = await server(dir, await freePort(), false);
  try {
    const id = await create(h); await h.close(); h = await server(dir, await freePort());
    // Hold readiness back even on a fast disk. The picker must recover on its own.
    const space = h.spaces.get(id.address); space.leaving = true;
    const missing = await newSpace(await newKey(), { name: 'No longer held' });
    h.me.canvases.push({ address: readLink(missing).address, link: missing });
    const x = await visit('new member', { home: h, quick: false });
    try {
      const { p } = x;
      await until('explicit choice', () => p.run(() => document.querySelector('#welcome select')?.options.length === 2));
      await p.run(() => { const select = document.querySelector('#welcome select'); select.selectedIndex = 1; select.dispatchEvent(new Event('change')); });
      assert.equal(await p.run(() => document.querySelector('#welcome .primary').disabled), true);
      h.me.canvases.pop(); space.leaving = false;
      await until('ready without reload after the selected row disappears', () => p.run(() => !document.querySelector('#welcome .primary').disabled));
      assert.equal(await p.run(() => document.querySelector('#welcome select').value), id.address);
      const words = await p.run(() => document.querySelector('#welcome').innerText);
      assert.match(words, /previous browser profile/); assert.match(words, /admin rights.*machine ownership/);
      assert.match(words, /private models.*ChatGPT plan.*lending/);
      assert.match(await p.run(() => document.querySelector('#welcome option').textContent), /Before restart · .+ · \d+ changes · /);
      assert(!fs.existsSync(session(dir)));
      await p.run(() => document.querySelector('#welcome .primary').click());
      await until('a new name', () => p.run(() => !!document.querySelector('#welcome input')));
      assert.match(await p.run(() => document.querySelector('#welcome h1').innerText), /Before restart/);
      assert.equal(await p.run(() => document.querySelector('#welcome form button').textContent), 'Come in');
      await p.run(() => { document.querySelector('#welcome input').value = 'Bea'; document.querySelector('#welcome form').requestSubmit(); });
      await loaded(p);
      assert.deepEqual(await p.run(() => [app.space.role, app.address, app.space.state.get('task:kept')?.title]), ['member', id.address, 'Not a blank copy']);
      assert.notEqual(saved(dir).me.pub, id.pub); assert.notEqual(saved(dir).me.pub, h.me.pub);
      assert.equal(space.people.get(h.me.pub).owner, id.pub);
      const detail = await p.run((pub) => {
        app.sheet.machine({ id: '_canvas:home-' + pub.slice(0, 10), name: 'Desktop' });
        return document.querySelector('#cards .dialog').innerText;
      }, h.me.pub);
      assert.match(detail, /Only the owner or an admin/); assert.doesNotMatch(detail, /Take it out/);
    } finally { await x.end(); }
  } finally { await h.close(); }
}, 30_000);
await check('a different browser identity stays local until Switch imports missing memberships, not settings', async () => {
  const dir = path.join(tmp, 'conflict'), port = await freePort(), keep = path.join(tmp, 'other-profile');
  fs.mkdirSync(keep); let h = await server(dir, port, false);
  try {
    const old = await create(h, { keep });
    await h.close(); h = await server(dir, port);
    const first = await visit('choose new', { home: h, quick: false });
    let main;
    try {
      const { p } = first;
      await until('start new', () => p.run(() => !!document.querySelector('#welcome .choice')));
      await p.run(() => document.querySelector('#welcome .choice button:nth-child(2)').click());
      await until('owner name', () => p.run(() => !!document.querySelector('#welcome input')));
      await p.run(() => { document.querySelector('#welcome input').value = 'New owner'; document.querySelector('#welcome form').requestSubmit(); });
      await loaded(p); main = saved(dir).me.pub; assert.notEqual(main, old.pub);
      const address = await p.run(() => app.address);
      await until('held', () => h.spaces.get(address)?.home.saved);
      const earlier = h.spaces.get(old.address); earlier.leaving = true;
      await p.run(() => { app.sheet.pick(); });
      await until('Switch waits for the machine', () => p.run(() => document.querySelector('.dialog')?.innerText.includes('Loading…')));
      earlier.leaving = false;
      await until('Switch becomes usable without a reload', () => p.run(() => document.querySelector('.dialog')?.innerText.includes('Join as a member')));
      const detail = await p.run(() => document.querySelector('.dialog').innerText);
      assert.match(detail, /ChatGPT plan/); assert.match(detail, /\d+ changes/);
      assert.equal(await p.run(() => document.querySelector('.dialog p.small').textContent), 'Also held by this desktop');
    } finally { await first.end(); }
    const original = await visit('conflict', { home: h, quick: false, keep });
    try {
      const { p } = original; await loaded(p);
      assert.equal(await p.run(() => app.space.me.pub), old.pub);
      await p.run(() => app.sheet.pick());
      await p.run(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent === 'Add missing canvases to desktop').click());
      assert.equal(saved(dir).spaces.length, 1);
      await p.run(() => [...document.querySelectorAll('#cards button')].find((b) => b.textContent === 'Save on desktop').click());
      await until('imported', () => saved(dir).spaces.length === 2);
      assert.equal(saved(dir).me.pub, main);
      assert.equal(saved(dir).spaces.find((r) => r.address === old.address).me.pub, old.pub);
    } finally { await original.end(); }
    const fresh = await visit('imported', { home: h, quick: false, url: h.own + '/#' + old.address.slice(0, 12) });
    try {
      await loaded(fresh.p);
      assert.deepEqual(await fresh.p.run(async () => [app.address, app.space.role, app.space.me.pub, (await app.sheet.me()).pub, await app.sheet.kv.get('browser-only')]), [old.address, 'admin', old.pub, main, null]);
    } finally { await fresh.end(); }
  } finally { await h.close(); }
}, 45_000);
await check('a partial desktop reply cannot claim a fresh browser profile', async () => {
  const dir = path.join(tmp, 'partial'), h = await server(dir, await freePort());
  const x = await visit('partial', { home: h, quick: false, before: () => {
    const original = window.fetch;
    window.fetch = (url, init) => url === '/desktop/read' && !sessionStorage.retry
      ? Promise.resolve(Response.json({ version: 1, me: { name: 'Incomplete' }, spaces: [], held: [] }))
      : original(url, init);
  } });
  try {
    const { p } = x;
    await until('recovery message', () => p.run(() => document.body?.innerText.includes('Nothing was replaced')));
    await p.run(() => { sessionStorage.retry = '1'; }); await p.afresh();
    await until('still asked for a name', () => p.run(() => !!document.querySelector('#welcome input')));
    assert(!fs.existsSync(session(dir)));
  } finally { await x.end(); await h.close(); }
}, 25_000);
await check('an unreadable session is preserved; owner routes reject navigation and ordinary POSTs', async () => {
  const dir = path.join(tmp, 'damaged'), h = await server(dir, await freePort());
  try {
    fs.writeFileSync(session(dir), '{bad');
    for (const action of ['read', 'open', 'save', 'import', 'fetch', 'claude']) for (const method of ['GET', 'POST']) {
      const r = await fetch(`${h.own}/desktop/${action}`, { method }); assert.equal(r.status, 403); assert.equal(r.headers.get('cache-control'), 'no-store');
    }
    const x = await visit('damaged', { home: h, quick: false });
    try {
      await until('recovery message', () => x.p.run(() => document.body?.innerText.includes('Nothing was replaced')));
      assert.equal(fs.readFileSync(session(dir), 'utf8'), '{bad');
      fs.unlinkSync(session(dir)); await x.p.afresh();
      await until('retry succeeds without restarting the server', () => x.p.run(() => !!document.querySelector('#welcome input')));
    } finally { await x.end(); }
  } finally { await h.close(); }
});
done();
