// A real owner window, sealed tool and bundled server. Replace only the
// outgoing DNS and HTTPS calls. No outside service or browser login needed.
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { check, done, freePort } from './check.mjs';
import { start, tmp, visit } from './visit.mjs';
import { until } from './chrome.mjs';
import { TOOL_BYTES, toolRequest } from '../src/core/tool-request.mjs';
import { NAME, VERSION } from '../src/name.mjs';

const id = '_piece:lookup', origin = 'https://trains.example', url = origin + '/times?city=Lake%20View&line=2';
const get = { url, method: 'GET' };
await check('the desktop accepts a narrow set of destinations, headers, methods and text bodies', () => {
  for (const url of ['file:///a', 'https://localhost/', 'https://127.0.0.1/', 'https://[::1]/', 'https://host.lan/', origin + ':8080/', origin + '/#page', 'https://person@trains.example/'])
    assert.throws(() => toolRequest({ ...get, url }));
  for (const name of ['Cookie', 'Origin', 'Referer', 'Host', 'User-Agent', 'Authorization\n', 'Content-Length', 'X-Forwarded-For', 'Connection'])
    assert.throws(() => toolRequest({ ...get, headers: { [name]: 'test' } }));
  for (const data of [{ method: 'CONNECT' }, { body: 'no' }, { headers: { accept: 'a\nb' } }, { method: 'PUT', body: 'é'.repeat(500001) }, { url: 'http://trains.example/', method: 'POST' }])
    assert.throws(() => toolRequest({ ...get, ...data }));
  assert.equal(toolRequest({ ...get, method: 'HEAD' }).method, 'HEAD');
  assert.equal(toolRequest({ ...get, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' }).headers['content-type'], 'application/json');
});

const h = await start({ dir: path.join(tmp, 'owner'), port: await freePort(), quiet: true, desktop: true, local: true, models: false, heavy: false });
const lookup = dns.lookup, request = https.request, sent = [], names = [], pending = [];
let device, release, cancelled = 0;
try {
  device = await visit('owner', { home: h });
  const { p } = device;
  const act = (label) => p.run(s => [...document.querySelectorAll('.asks button')].find(b => b.textContent === s).click(), label);
  const ask = (label) => until(label, () => p.run(s => document.querySelector('.asks')?.innerText.includes(s), label));
  const startRead = (address = url, options = {}) => p.inside('Lookup', (address, options) => {
    window.reply = space.fetch(address, options).then(async r => [r.status, await r.text(), r.headers.get('etag'), r.headers.get('set-cookie')], e => e.message);
  }, address, options);
  const reply = () => p.inside('Lookup', () => window.reply);
  const local = (data) => p.run(async data => {
    const r = await fetch('/desktop/fetch', { method: 'POST', mode: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    return r.status;
  }, data);
  await p.run((id) => app.space.set({ [id]: { name: 'Lookup', x: 80, y: 120, w: 360, h: 200, code: '<h2>Next train</h2>' } }), id);
  await until('lookup ready', () => p.run(id => !!app.canvas.frames.get(id)?.seen, id));
  dns.lookup = async (name, options) => {
    if (!name.endsWith('.example.')) return lookup(name, options);
    names.push(name);
    const list = [{ address: '8.8.8.8', family: 4 }];
    if (name === 'mixed.example.') list.push({ address: '192.168.0.1', family: 4 });
    return list;
  };
  https.request = (u, options, next) => {
    const out = new EventEmitter();
    out.end = body => {
      let ip;
      options.lookup(u.hostname, {}, (_, value) => { ip = value; });
      assert.equal(options.agent, false);
      sent.push({ ip, host: u.hostname, path: options.path, body, method: options.method, headers: options.headers, verify: options.rejectUnauthorized });
      const answer = (statusCode, chunks, fields = {}) => next(Object.assign(Readable.from(chunks), {
        statusCode, headers: { 'content-type': 'text/plain', 'set-cookie': 'unused', etag: 'schedule', ...fields },
      }));
      if (u.pathname === '/page') return answer(200, [Buffer.from('<h1>Times</h1>')], { 'content-type': 'text/html' });
      if (u.pathname === '/move') return answer(307, [], { location: 'https://other.example/' });
      if (u.pathname === '/big') return answer(200, [], { 'content-length': String(TOOL_BYTES + 1) });
      if (u.pathname === '/stream') return answer(200, Array(26).fill(Buffer.alloc(1_000_000)));
      if (u.pathname === '/wait') { release = () => answer(200, [Buffer.from('late')]); return; }
      if (u.pathname === '/wait-fail') { release = () => out.emit('error', Error('private diagnostic')); return; }
      if (u.pathname === '/slow') return options.signal.addEventListener('abort', () => { cancelled++; out.emit('error', options.signal.reason); });
      if (u.pathname === '/failed') return out.emit('error', Error('private diagnostic'));
      if (u.pathname === '/empty') return answer(205, []);
      if (u.pathname === '/limited') return answer(429, [Buffer.from('later')], { 'retry-after': '60' });
      if (u.pathname === '/chart') {
        if (options.headers['user-agent'] !== `${NAME}/${VERSION}`) return answer(429, [Buffer.from('Too Many Requests')]);
        pending.push(() => answer(200, [Buffer.from(u.searchParams.get('symbol'))])); return;
      }
      answer(200, [Buffer.from('Gare '), Buffer.from('du Nord')]);
    };
    return out;
  };

  await check('--no-models leaves desktop website access available but disables the local Claude Code option', async () => {
    assert.equal(await p.run(() => !!app.sheet.desktop.claude), false);
    assert.equal(await p.run(async () => (await fetch('/desktop/claude', { method: 'POST', mode: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status), 403);
  });
  await check('a browser grant and auto-approval cannot silently promote a read; once is really once', async () => {
    await p.run(async (id, origin) => {
      const c = app.canvas, f = c.frames.get(id);
      await c.changeGrant(id, 'site:' + origin, undefined, { ok: true, ...c.whose(f) });
      await c.autoApprove(true);
    }, id, origin);
    await startRead(); await ask('read from trains.example using Vici Desktop');
    assert(!await p.run(() => document.querySelector('.asks').innerText.includes('Lake')));
    assert.deepEqual(names, []); await act('Allow once');
    assert.deepEqual(await reply(), [200, 'Gare du Nord', 'schedule', null]);
    assert.deepEqual(sent[0], { ip: '8.8.8.8', host: 'trains.example', path: '/times?city=Lake%20View&line=2', body: undefined, method: 'GET', headers: { 'user-agent': `${NAME}/${VERSION}`, 'accept-encoding': 'identity' }, verify: true });
    await startRead(); await ask('using Vici Desktop'); assert.equal(sent.length, 1); await act('Allow');
    assert.equal((await reply())[0], 200); assert.equal(sent.length, 2);
    await startRead(origin + '/info?', { method: 'HEAD' }); assert.deepEqual(await reply(), [200, '', 'schedule', null]);
    assert.equal(sent.at(-1).path, '/info?');
  });
  await check('a remote rate limit stays an HTTP response with Retry-After, not a permission error or a retry', async () => {
    const before = sent.length;
    const limited = await p.inside('Lookup', async address => {
      const r = await space.fetch(address);
      return [r.ok, r.status, r.headers.get('retry-after'), await r.text()];
    }, origin + '/limited');
    assert.deepEqual(limited, [false, 429, '60', 'later']); assert.equal(sent.length, before + 1);
    await startRead(origin + '/empty'); assert.deepEqual(await reply(), [205, '', 'schedule', null]);
  });
  await check('send consent is independent; the method, bytes and headers arrive once, even on failure', async () => {
    const options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"stop":"café"}' };
    await startRead(url, options); await ask('send to trains.example'); await act('Allow');
    assert.equal((await reply())[0], 200);
    const last = sent.at(-1);
    assert.equal(last.method, 'POST'); assert.equal(last.body, options.body);
    assert.equal(last.headers['content-type'], 'application/json'); assert.equal(last.headers['content-length'], Buffer.byteLength(options.body));
    const n = sent.length;
    await startRead(origin + '/failed', options); const error = await reply();
    assert.match(error, /before sending again/); assert.doesNotMatch(error, /diagnostic/); assert.equal(sent.length, n + 1);
    await startRead(origin + '/move', options); assert.match(await reply(), /redirects/); assert.equal(sent.length, n + 2);
  });
  await check('a text body within the byte limit travels intact even when JSON escaping makes it larger', async () => {
    const body = '\u0001'.repeat(1_000_000);
    await startRead(url, { method: 'PUT', body });
    assert.equal((await reply())[0], 200);
    assert.equal(sent.at(-1).body === body, true);
  });
  await check('a change to the options object while waiting for consent cannot hide a GET response', async () => {
    await p.inside('Lookup', () => {
      const options = { method: 'GET' };
      window.reply = space.fetch('https://stop.example/', options).then(r => r.text());
      options.method = 'HEAD';
    });
    await ask('read from stop.example'); await act('Allow once');
    assert.equal(await reply(), 'Gare du Nord');
  });
  await check('a blocked browser grant is honoured and a blocked desktop send stays blocked', async () => {
    const n = names.length;
    await p.run(async id => {
      const c = app.canvas;
      await c.changeGrant(id, 'site:https://blocked.example', undefined, { ok: false, ...c.whose(c.frames.get(id)) });
    }, id);
    await startRead('https://blocked.example/'); assert.match(await reply(), /not allowed/);
    const options = { headers: { accept: 'application/json' } };
    await startRead('https://other.example/', options); await ask('send to other.example'); await act('Block');
    assert.match(await reply(), /not allowed/);
    await startRead('https://other.example/', options); assert.match(await reply(), /not allowed/);
    assert.equal(names.length, n);
  });
  await check('a block saved while the desktop question is open prevents both the request and a stale grant', async () => {
    const before = names.length, site = 'https://pause.example';
    await startRead(site); await ask('read from pause.example');
    await p.run((id, site) => {
      const c = app.canvas;
      return c.changeGrant(id, 'site:' + site, undefined, { ok: false, ...c.whose(c.frames.get(id)) });
    }, id, site);
    await act('Allow'); assert.match(await reply(), /permissions changed/i);
    assert(!await p.run((id, site) => !!app.canvas.mine.grants[id]['desktop:site:' + site], id, site));
    assert.equal(names.length, before);
  });
  await check('a local device still uses the browser and needs permission even under auto-approval', async () => {
    const before = sent.length, hits = [];
    const device = http.createServer((req, res) => {
      hits.push(req.url); res.writeHead(200, { 'access-control-allow-origin': '*' }); res.end('local');
    });
    await new Promise(resolve => device.listen(0, '127.0.0.1', resolve));
    try {
      const address = `127.0.0.1:${device.address().port}`;
      await startRead(`http://${address}/schedule`); await ask('use ' + address);
      assert.deepEqual(hits, []); await act('Allow once');
      assert.deepEqual(await reply(), [200, 'local', null, null]);
      assert.deepEqual(hits, ['/schedule']); assert.equal(sent.length, before);
    } finally { device.closeAllConnections(); await new Promise(resolve => device.close(resolve)); }
  });
  await check('the owner receives remote pages as opaque bytes, not local HTML or cookies', async () => {
    const result = await p.run(async url => {
      const r = await fetch('/desktop/fetch', { method: 'POST', mode: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, method: 'GET' }) });
      return [r.headers.get('content-type'), r.headers.get('x-content-type-options'), r.headers.get('cache-control'), await r.text(), document.cookie];
    }, origin + '/page');
    assert.deepEqual(result, ['application/octet-stream', 'nosniff', 'no-store', '<h1>Times</h1>', '']);
  });
  await check('the server validates independently, including mixed DNS answers, redirect and streaming limits', async () => {
    const n = sent.length;
    assert.equal(await local({ ...get, headers: { Cookie: 'ignored' } }), 400);
    assert.equal(await local({ ...get, url: 'https://mixed.example/' }), 403);
    assert.equal(sent.length, n);
    for (const [path, expected] of [['/move', 422], ['/big', 413], ['/stream', 413]]) assert.equal(await local({ ...get, url: origin + path }), expected);
    assert.equal(sent.length, n + 3);
  });
  await check('a saved source needs a second decision; only the chosen site gets the original query', async () => {
    const before = sent.length;
    await p.run(async (id, origin) => {
      const c = app.canvas, path = origin + '/times', key = JSON.stringify([id, path]);
      await c.saveNow(notes => {
        notes.sources = { [key]: { id, path, to: 'https://data.example/rail', by: c.space.me.pub, change: c.whose(c.frames.get(id)).change, token: 'first' } };
      });
    }, id, origin);
    await startRead(); await ask('read from data.example using Vici Desktop');
    assert.equal(sent.length, before); await act('Allow once');
    assert.equal((await reply())[0], 200); assert.equal(sent.length, before + 1);
    assert.equal(sent.at(-1).host, 'data.example'); assert.equal(sent.at(-1).path, '/rail?city=Lake%20View&line=2');
  });
  await check('an alternate path on the same site uses one consent for one read', async () => {
    const before = sent.length, path = 'https://times.example/train';
    await p.run((id, path) => {
      const c = app.canvas;
      return c.saveNow(notes => {
        notes.sources[JSON.stringify([id, path])] = { id, path, to: path + 's', by: c.space.me.pub, change: c.whose(c.frames.get(id)).change, token: 'second' };
      });
    }, id, path);
    await startRead(path + '?city=London'); await ask('read from times.example'); await act('Allow once');
    await until('sent or prompted again', () => sent.length > before || p.run(() => !!document.querySelector('.asks')));
    if (sent.length === before) await act('Not now');
    assert.equal((await reply())[0], 200); assert.equal(sent.length, before + 1);
    assert.equal(sent.at(-1).path, '/trains?city=London');
  });
  await check('a late failure after revocation does not return the site error or add the query to Permissions', async () => {
    const site = 'https://late.example', address = site + '/wait-fail?city=London';
    await startRead(address); await ask('read from late.example'); await act('Allow');
    await until('slow request started', () => !!release);
    await p.run((id, key) => app.canvas.changeGrant(id, key, app.canvas.mine.grants[id][key], null), id, 'desktop:site:' + site);
    release(); release = null;
    const error = await reply();
    assert(!await p.run((id, address) => app.canvas.frames.get(id).failedReads?.has(address), id, address));
    assert.match(error, /permissions changed/);
  });
  await check('revocation takes precedence over late HEAD and send failures', async () => {
    for (const method of ['HEAD', 'POST']) {
      const site = 'https://later.example', key = (method === 'HEAD' ? 'desktop:site:' : 'desktop:send:') + site;
      release = null;
      await startRead(site + '/wait-fail', { method }); await ask('later.example'); await act('Allow');
      await until('request started', () => !!release);
      await p.run((id, key) => app.canvas.changeGrant(id, key, app.canvas.mine.grants[id][key], null), id, key);
      release(); release = null;
      const error = await reply();
      assert.match(error, /permissions changed/);
      if (method === 'POST') assert.match(error, /before sending again/);
    }
  });
  await check('revoking a desktop read in Permissions discards a late reply and asks again, even with auto-approval', async () => {
    await startRead(origin + '/wait'); await until('request started', () => !!release);
    const key = 'desktop:site:' + origin;
    assert.equal(await p.run((id, origin) => {
      app.sheet.permissions(app.canvas.piece(id));
      const row = [...document.querySelectorAll('.dialog .item')].find(e => e.innerText.includes('Desktop · Read · ' + origin));
      const button = row.querySelector('button'); button.click(); return button.textContent;
    }, id, origin), 'Revoke');
    await until('read revoked', () => p.run((id, key) => !app.canvas.mine.grants[id][key], id, key));
    await p.run(() => document.querySelector('.dialog').remove());
    release(); assert.match(await reply(), /permissions changed/);
    await startRead(origin + '/next'); await ask('read from trains.example using Vici Desktop'); await act('Allow');
    assert.equal((await reply())[0], 200);
  });
  const symbols = ['MU', 'VRT', 'ETN', 'ANET', 'SPY'];
  const charts = () => p.inside('Lookup', (origin, symbols) => {
    window.reply = Promise.all(symbols.map(symbol => space.fetch(origin + '/chart?symbol=' + symbol).then(r => r.text(), e => e.message)));
  }, origin, symbols);
  await check('a five-symbol batch waits for a free slot and sends each read exactly once', async () => {
    const before = sent.length;
    await charts(); await until('four in progress', () => pending.length === 4);
    pending.shift()(); await until('fifth dispatched', () => pending.length === 4, 2000);
    for (const finish of pending.splice(0)) finish();
    assert.deepEqual(await reply(), symbols); assert.equal(sent.length, before + symbols.length);
  });
  await check('revocation stops the queued fifth read before dispatch and discards the four replies', async () => {
    const before = sent.length;
    await charts(); await until('waiting for a slot', async () => pending.length === 4 && await p.run(() => app.canvas.desktopSlots.waiting.size === 1));
    await p.run((id, key) => app.canvas.changeGrant(id, key, app.canvas.mine.grants[id][key], null), id, 'desktop:site:' + origin);
    for (const finish of pending.splice(0)) finish();
    const errors = await reply();
    assert.equal(errors.length, 5); for (const text of errors) assert.match(text, /permissions changed/);
    assert.equal(sent.length, before + 4);
    await startRead(origin + '/next'); await ask('read from trains.example using Vici Desktop'); await act('Allow');
    assert.equal((await reply())[0], 200);
  });
  await check('a send whose reply is discarded still warns against sending twice', async () => {
    const before = sent.length; release = null;
    await startRead(origin + '/wait', { method: 'POST', body: 'reservation' });
    await until('send started', () => !!release);
    await p.run((id, key) => app.canvas.changeGrant(id, key, app.canvas.mine.grants[id][key], null), id, 'desktop:send:' + origin);
    release(); const error = await reply();
    assert.match(error, /permissions changed/); assert.match(error, /before sending again/);
    assert.equal(sent.length, before + 1);
  });
  await check('Permissions explains when a browser block overrides a remembered desktop approval', async () => {
    const key = 'site:' + origin;
    const rows = await p.run(async (id, key) => {
      const c = app.canvas, browser = c.mine.grants[id][key];
      await c.changeGrant(id, key, browser, { ...browser, ok: false });
      app.sheet.permissions(c.piece(id));
      const rows = [...document.querySelectorAll('.dialog .item')].map(e => e.innerText);
      document.querySelector('.dialog').remove();
      await c.changeGrant(id, key, c.mine.grants[id][key], null);
      return rows;
    }, id, key);
    assert(rows.some(row => row.includes('Desktop · Read · ' + origin + ' · Blocked by browser rule')));
  });
  await check('closing a tool cancels its pending requests and frees the desktop slots', async () => {
    await p.inside('Lookup', address => {
      for (let i = 0; i < 6; i++) space.fetch(address).catch(() => {});
    }, origin + '/slow');
    await until('all slots taken', async () => sent.filter(s => s.path === '/slow').length === 4 && await p.run(() => app.canvas.desktopSlots.waiting.size === 2));
    assert.equal(await local(get), 429);
    await p.run(id => app.space.set({ [id]: { $gone: true } }), id);
    await until('all four cancelled', () => cancelled === 4);
    await until('queue empty', () => p.run(() => !app.canvas.desktopSlots.active && !app.canvas.desktopSlots.waiting.size));
    assert.equal(sent.filter(s => s.path === '/slow').length, 4);
    assert.equal(await local(get), 200);
  });
  await check('deleting the canvas in another window invalidates a one-off decision and stops the request', async () => {
    await p.run(() => {
      const c = app.canvas, frame = c.frames.get('_piece:bar');
      window.deleting = c.fetchFor(frame, 'https://deleted.example/slow', {}).catch(e => e.message);
    });
    await ask('deleted.example'); await act('Allow once');
    await until('read in progress', () => sent.at(-1).host === 'deleted.example');
    await p.run(() => {
      const channel = new BroadcastChannel('tool-approvals:' + app.space.address);
      channel.postMessage('deleted'); channel.close();
    });
    await until('read cancelled', () => cancelled === 5);
    assert.match(await p.run(() => deleting), /permissions changed/);
  });
} finally {
  dns.lookup = lookup; https.request = request;
  await device?.end(); await h.close();
}
done();
