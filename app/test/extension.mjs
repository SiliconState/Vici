// What only the extension can do: stay connected with its tab closed, run Linux, use Wasm Spindle's engine and keys.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { sleep, until } from './chrome.mjs'; import { SITE } from '../src/name.mjs'; import { check, done, freePort } from './check.mjs'; import { fakeModel } from './fake-model.mjs'; import { start, LIST, html, tmp, visit } from './visit.mjs';
const EXT = fileURLToPath(new URL('../dist/extension', import.meta.url)), only = process.argv.slice(2), sections = {}, SHOTS = process.env.SHOTS;
const allow = async (p, word = 'Allow') => { await until('it asks', () => p.run(() => !!document.querySelector('.card .primary')), 15_000); await p.run((w) => [...document.querySelectorAll('.card button')].find((b) => b.textContent === w).click(), word); };

sections.first = async () => {
  const model = await fakeModel([[/shopping list/i, html('Shopping | 400x420', LIST())]]); let a;
  await check('installed: it opens its canvas by itself, and every piece runs sealed', async () => { a = await visit('first', { extension: EXT, model }); assert.deepEqual(await a.p.run(() => [...app.canvas.frames.values()].filter((f) => !f.contained).map((f) => f.name)), []); assert.equal(await a.p.run(() => document.title.includes('Ana’s canvas')), true); if (SHOTS) await a.p.shot(path.join(SHOTS, '11-extension.png')); }, 30_000);
  await check('a piece is made by asking, with a model on this computer', async () => { await a.made('A shopping list'); assert((await a.seen('Shopping')).includes('Shopping')); }, 30_000);
  await check('heavy work runs here too, on several cores, in the background', async () => {
    await a.p.run((v) => app.space.set(v), { '_piece:sum': { name: 'Sum', code: `<p>…</p><script>const times = 3, add = (x) => x * times; space.spread(Array.from({ length: 60 }, (_, i) => i), (i) => { for (const t = performance.now(); performance.now() - t < 40;); return add(i); }).then((all) => { document.querySelector('p').textContent = all.reduce((x, y) => x + y, 0); }, (e) => { document.querySelector('p').textContent = e.message; });</script>`, x: 0, y: 1000, w: 300, h: 120 } });
    const t = Date.now(); let said = ''; await until('it answers', async () => (said = await a.p.inside('Sum', () => document.querySelector('p').textContent).catch(() => '…')) !== '…', 20_000); assert.equal(said, String(3 * 59 * 30)); return `${Date.now() - t} ms for 2400 ms of work`;
  }, 30_000);
  await check('a piece runs commands in a real Linux inside the browser, once the person says yes', async () => {
    await a.p.run((v) => app.space.set(v), { '_piece:sh': { name: 'Shell', code: `<button>go</button><pre id=o></pre><script>document.querySelector('button').onclick=async()=>{try{for(const c of ['uname -s; echo $((6*7)); echo kept > note.txt','cat note.txt']){const r=await space.run(c);o.textContent+=r.ok+' '+r.output+'|'}}catch(x){o.textContent+=x.message}}</script>`, x: 0, y: 700, w: 420, h: 240 } });
    await until('it runs', () => a.p.run(() => !!app.canvas.frames.get('_piece:sh')?.seen)); await a.fit(); await a.p.click(...(await a.p.find('Shell', 'button'))); await allow(a.p); let said = ''; const t = Date.now(); await until('it answers', async () => (said = await a.p.inside('Shell', () => o.textContent)).split('|').length > 2, 60_000).catch((e) => { throw Error(`${e.message}: ${said}`); }); assert(/true Linux\s+42/.test(said) && /true kept/.test(said), said); const took = Date.now() - t;
    await a.p.run((v) => app.space.set(v), { '_piece:nosy': { name: 'Nosy', code: `<button>look</button><pre id=o></pre><script>document.querySelector('button').onclick=async()=>{try{const r=await space.run('ls -A; cat note.txt || echo nothing here');o.textContent=r.output+'|'}catch(x){o.textContent=x.message+'|'}}</script>`, x: 440, y: 700, w: 420, h: 240 } });
    await until('it runs', () => a.p.run(() => !!app.canvas.frames.get('_piece:nosy')?.seen)); await a.fit(); await a.p.click(...(await a.p.find('Nosy', 'button'))); await allow(a.p); await until('it answers too', async () => (said = await a.p.inside('Nosy', () => o.textContent)).endsWith('|'), 60_000); assert(/nothing here/.test(said) && !/kept/.test(said), `another tool’s folder is not for this one: ${said}`); return `${took} ms, the first start included`; }, 110_000);
  await check('permission is checked when a command reaches the front of its tool’s queue', async () => {
    const result = await a.p.run(async () => {
      const c = app.canvas, f = c.frames.get('_piece:sh'), linux = c.linux;
      try {
        // Keep the same tool busy until the next command has been approved.
        let release;
        const held = new Promise((ok) => { release = ok; });
        const busy = linux('echo first', f.id, () => held);
        c.linux = async (...args) => {
          const waiting = linux(...args).catch((e) => e.message);
          try { await c.changeGrant(f.id, 'run', c.mine.grants[f.id].run, null); }
          finally { release(); }
          await busy; return waiting;
        };
        return await c.runFor(f, 'echo done');
      } finally { c.linux = linux; }
    });
    assert.match(result, /permissions changed/i);
  });
  await check('what a tool keeps in its Linux stays as the last command left it: a large file can be renamed, and what was removed stays away', async () => {
    const all = ['head -c 40000000 /dev/zero > big; mkdir -p empty/deep; ln -s big short; echo small > note.txt', 'mv big large; rm short; rmdir -p empty/deep; ls', 'ls; wc -c < large', 'head -c 60000000 /dev/zero > note.txt', 'cat note.txt; wc -c < large'];
    await a.p.run((v) => app.space.set(v), { '_piece:keep': { name: 'Keep', code: `<button>go</button><pre id=o></pre><script>document.querySelector('button').onclick=async()=>{for(const c of ${JSON.stringify(all)}){try{const r=await space.run(c);o.textContent+=r.output.trim().split(/\\s+/).join(' ')+'|'}catch(x){o.textContent+=x.message+'|'}}}</script>`, x: 880, y: 700, w: 420, h: 240 } });
    await until('it runs', () => a.p.run(() => !!app.canvas.frames.get('_piece:keep')?.seen)); await a.fit(); await a.p.click(...(await a.p.find('Keep', 'button'))); await allow(a.p); let said = ''; await until('it answers', async () => (said = await a.p.inside('Keep', () => o.textContent)).split('|').length > all.length, 90_000).catch((e) => { throw Error(`${e.message}: ${said}`); });
    assert.deepEqual(said.split('|').slice(1, -1), ['large note.txt', 'large note.txt 40000000', 'note.txt was not kept: a tool\'s folder holds 64 MB.', 'small 40000000']);
  }, 110_000);
  await check('the extension catalog offers DeepSeek Flash and Pro with Max, without entering a key', async () => {
    assert.deepEqual(await a.p.run(async () => {
      const engine = app.models.sources.find((s) => s.state && s.ask), k = await engine.state(), provider = 'deepseek';
      const ids = k.has(k.catalog.providers.find((p) => p.id === provider));
      return Promise.all(['deepseek-flash', 'deepseek-v4-pro'].map(async (model) => ids.includes(model) && (await engine.ask('efforts', { provider, model })).some((v) => v.effort === 'max')));
    }), [true, true]);
  });
  await check('Wasm Spindle’s own panel still opens, for keys and sign-ins', async () => { const p = await a.c.open('panel.html'); await until('it draws', () => p.run(() => (document.body?.innerText ?? '').trim().length > 40)); await sleep(500); const bad = p.said.filter((x) => /^error/.test(x)); assert.deepEqual(bad.filter((x) => !/ERR_CONNECTION_REFUSED|CORS|ERR_FAILED/.test(x)), []); if (SHOTS) await p.shot(path.join(SHOTS, '12-panel.png')); await p.close(); }, 30_000);
  await check('the button brings back the open canvas instead of opening another', async () => { const w = await until('the worker', async () => (await a.c.targets()).find((t) => t.type === 'service_worker' && t.url.includes('space-worker.js')) ?? (await a.p.run(() => chrome.runtime.getContexts({})), null)), s = await a.c.attach(w.targetId), count = async () => (await a.c.targets()).filter((t) => t.type === 'page' && t.url.includes('canvas.html')).length; assert.equal(await count(), 1); await s.run(() => chrome.action.onClicked.dispatch({ id: 1 })); await sleep(600); assert.equal(await count(), 1); await a.p.close(); await until('closed', async () => (await count()) === 0); await s.run(() => chrome.action.onClicked.dispatch({ id: 1 })); await until('open again', async () => (await count()) === 1); }, 30_000);
  await a.c.kill(); model.close();
};
/** The extension as it is once Chrome has asked the person about one address and they said yes: no test can press that button. */
const allowed = (origin) => { const dir = path.join(tmp, 'allowed'); fs.cpSync(EXT, dir, { recursive: true }); const f = path.join(dir, 'manifest.json'), m = JSON.parse(fs.readFileSync(f)); fs.writeFileSync(f, JSON.stringify({ ...m, host_permissions: [origin] })); return dir; };
sections.server = async () => {
  let finish;
  const model = await fakeModel([[/shopping list/i, html('Shopping | 400x420', LIST())], [/timetable/i, () => new Promise((ok) => { finish = ok; })]], { key: 'a-secret', cors: false }), a = await visit('server', { extension: allowed('http://127.0.0.1/*') });
  await check('a model server that wants a key and turns web pages away still works, once Chrome may reach it', async () => { await assert.rejects(a.p.run((u) => app.sheet.addModel(u), model.url), /needs a key/); await a.p.run((u) => app.sheet.addModel(u), `${model.url} a-secret`); await until('a model', () => a.p.run(() => app.models.all.some((r) => r.name === 'stand-in' && r.near === 0))); const w = await a.made('A shopping list'); assert(w.ok); assert((await a.seen('Shopping')).includes('Shopping')); assert.equal(await a.p.run(() => JSON.stringify([...app.space.history.log.values()].map((e) => e.v)).includes('a-secret')), false, 'the key stays here'); }, 40_000);
  await check('Chrome site access never replays a tool send after a network failure', async () => {
    const result = await a.p.run(async () => {
      const c = app.canvas, f = c.frames.get('_piece:bar'), original = globalThis.fetch;
      const site = 'http://127.0.0.1:8080', key = 'send:' + site;
      let posts = 0;
      await c.changeGrant(f.id, key, undefined, { ok: true, ...c.whose(f) });
      try {
        globalThis.fetch = async (url, options) => {
          if (url !== site + '/save') return original(url, options);
          posts++; throw TypeError('connection lost');
        };
        const error = await c.fetchFor(f, site + '/save', { method: 'POST', body: 'once' }).catch(e => e.message);
        return { posts, error };
      } finally {
        globalThis.fetch = original;
        await c.changeGrant(f.id, key, c.mine.grants[f.id][key], null);
      }
    });
    assert.equal(result.posts, 1);
    assert.match(result.error, /before sending again/);
  });
  await check('a server in the extension keeps one call through reload, without leaving the key in the receipt', async () => {
    const { p } = a, n = model.asked.length;
    await a.nobody(); await a.say('Make a timetable'); await until('the server is busy', () => !!finish);
    const id = await p.run(() => app.canvas.works[0].id);
    const saved = await p.run((id) => sessionStorage.getItem(`making:${app.address}:${id}`), id);
    assert(saved && JSON.parse(saved).handle.call); assert.doesNotMatch(saved, /a-secret|Make a timetable|127\.0\.0\.1|stand-in/);
    await p.afresh(); await until('following the same turn', () => p.run((id) => globalThis.app?.canvas.works.some((w) => w.id === id && w.on), id).catch(() => false), 20_000);
    finish(html('Times | 300x200', '<p>noon</p>')); await a.idle();
    assert((await a.last()).ok); assert.match((await a.piece('Times')).code, /noon/); assert.equal(model.asked.length, n + 1);
  }, 45_000);
  finish?.(''); await a.c.kill(); model.close();
};
sections.keeper = async () => {
  const home = await start({ port: await freePort(), dir: path.join(tmp, 'keep'), models: false, quiet: true, name: 'Den' }), a = await visit('keep', { extension: EXT }); let b;
  await check('a machine is added by its one line, and soon has everything', async () => { await a.p.run((l) => app.sheet.pair(l), home.line); await until('kept', () => a.p.run(() => [...app.net.homes.values()].some((h) => h.saved)), 15_000); assert.equal(home.hold.rooms.size, 1); }, 30_000);
  await check('someone in an ordinary browser joins by link; both see each other', async () => { const link = await a.p.run(async () => { app.sheet.toggle(true); await app.sheet.invite(); const v = [...document.querySelectorAll('#sheet input')].find((i) => i.value.includes('~')).value; app.sheet.toggle(false); return v; }); assert(link.startsWith(SITE + '/#'), link.slice(0, 60)); b = await visit('bo', { url: `http://localhost:${home.port}/#${link.split('#')[1]}`, who: 'Bo' }); /* the machine has the page too: nothing here goes out to the real address */ await b.p.run(() => app.space.set({ 'task:bo': { title: 'From Bo', state: 'next' } })); await until('it arrives', async () => (await a.seen('Board')).includes('From Bo')); await until('Bo is here', () => a.p.inside('People', () => document.querySelectorAll('.p.on:not(.machine)').length === 2)); }, 30_000);
  await check('with the tab closed it stays connected: what others do is there at once when it opens again, even with nobody left to ask', async () => { const address = await a.p.run(() => app.address.slice(0, 12)); await a.p.close(); await sleep(400); await b.p.run(() => app.space.set({ 'task:bo2': { title: 'While you were away', state: 'next' } })); await sleep(1500); await b.c.kill(); await home.close(); const p = await a.c.open(`canvas.html#${address}`); await until('there', () => p.run(() => app.space.state.get('task:bo2')?.title === 'While you were away').catch(() => false), 15_000); }, 40_000);
  await a.c.kill();
};
const run = Object.keys(sections).filter((s) => !only.length || only.includes(s)); await Promise.all(run.map((s) => sections[s]().catch((e) => check(`the section “${s}” goes through`, () => { throw e; })))); done();
