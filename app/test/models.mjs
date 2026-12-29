// Models from several kinds of servers: how they are found, in which order they are used, and that no part of a request is lost without a word.
import assert from 'node:assert/strict'; import http from 'node:http'; import { billions, chat, claude, isHome, Models, ollama, servers, tokens, whose } from '../src/models/models.mjs'; import { asked as wanted, isClaude, offered, rowsOf } from '../src/models/providers.mjs'; import { joined, whole } from '../src/models/whole.mjs'; import { reach } from '../src/canvas/reach.mjs'; import { fakeModel } from './fake-model.mjs'; import { check, done } from './check.mjs';
import { effortsFor } from '../src/models/effort.mjs';
import { inWorker } from '../src/canvas/turn.mjs';
import { followTurns } from '../src/models/turns.mjs';
import { Lending } from '../src/models/lend.mjs';
const LIST = [{ name: 'tiny:0.6b', details: { parameter_size: '751.63M', context_length: 40960 }, capabilities: ['completion'] }, { name: 'nomic-embed-text', details: { parameter_size: '137M', context_length: 2048 }, capabilities: ['embedding'] }, { name: 'vectors:8b', details: { parameter_size: '8B', context_length: 4096 }, capabilities: ['embedding'] },
  { name: 'plain:8b', details: { parameter_size: '8.0B', context_length: 131072 }, capabilities: ['completion'] }, { name: 'coder:30b', details: { parameter_size: '30B', context_length: 262144 }, capabilities: ['completion'] }, { name: 'huge-cloud', remote_model: 'huge', remote_host: 'https://ollama.com:443', details: { parameter_size: '1T', context_length: 262144 }, capabilities: ['completion'] }];
const at = (base, more = {}) => servers({ knock: false, saved: async () => [{ base, name: 'Ollama', ...more }] }), user = (content) => ({ system: 'S', messages: [{ role: 'user', content }] });
const says = async (lines, code = 200) => { const s = http.createServer((q, r) => { q.resume(); r.writeHead(code, { 'content-type': 'application/x-ndjson' }); r.end(typeof lines === 'string' ? lines : lines.map((l) => JSON.stringify(l) + '\n').join('')); }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); return { root: `http://127.0.0.1:${s.address().port}`, close: () => { s.closeAllConnections(); s.close(); } }; };
const own = await fakeModel([[/./, 'Fine.']], { ollama: LIST }), plain = await fakeModel([[/./, 'Fine.']]);

await check('Ollama is found out by itself; its best model for the work goes first, a tiny one last, and none that only makes vectors', async () => {
  const all = await at(own.url).routes(); assert.deepEqual(all.map((r) => r.name), ['coder:30b', 'plain:8b', 'huge-cloud', 'tiny:0.6b']); assert.deepEqual(all.map((r) => r.tiny), [false, false, false, true]); assert(all[0].room > 500_000 && all[3].room > 60_000 && all[3].room < 120_000, all.map((r) => r.room).join());
});
await check('a model that runs in its maker’s cloud is never called one on this computer, though it is listed here', async () => { const all = await at(own.url).routes(), of = (n) => { const r = all.find((r) => r.name === n); return [r.where, r.near, r.free]; }; assert.deepEqual(of('huge-cloud'), ['ollama.com', 3, false]); assert.deepEqual(of('plain:8b'), ['Ollama, this computer', 0, true]); });
await check('a yes to “may this page look on your computer” stands, though the page was just looking up whether it had been given before', async () => {
  const real = globalThis.fetch, wait = (ms, x) => new Promise((ok) => setTimeout(ok, ms, x)); globalThis.fetch = async () => { throw TypeError('nobody there'); };
  try { const kept = new Map(), doors = reach({ get: (k) => wait(60, kept.get(k)), set: async (k, v) => { await wait(60); kept.set(k, v); } }, { far: true }), was = doors.may(); await wait(10); const now = doors.ask(); assert.deepEqual([await was, await now, doors.open, await doors.may(), kept.get('knocks')], [true, true, true, true, true]); } finally { globalThis.fetch = real; }
});
await check('Ollama is told how much there is to take in, so that it drops nothing; the size grows in steps, and never shrinks', async () => {
  const r = (await at(own.url).routes()).find((r) => r.name === 'plain:8b'), size = async (n) => { own.asked.length = 0; let heard = ''; assert.equal((await r.think({ ...user('word '.repeat(n)), onText: (t) => { heard += t; } })).text, 'Fine.'); assert.equal(heard, 'Fine.'); const m = own.asked[0]; assert.deepEqual([m.truncate, m.shift, m.messages[0].role], [false, false, 'system']); return m.options.num_ctx; };
  assert.deepEqual([await size(10), await size(9000), await size(20_000), await size(10)], [16384, 24576, 49152, 49152]);
});
await check('more than a model can take in is refused in plain words, before it is sent', async () => { const small = ollama({ root: own.url.slice(0, -3), model: 'small', most: 8192 }); own.asked.length = 0; await assert.rejects(small(user('word '.repeat(6000))), /small cannot take in this much at once\. A larger model can/); assert.equal(own.asked.length, 0); await small(user('word '.repeat(1500))); assert.equal(own.asked[0].options.num_ctx, 8192); });
await check('whatever fits by our count is taken: the most that may go along, with instructions and records', async () => {
  const { brief } = await import('../src/canvas/guide.mjs'), rows = Array.from({ length: 300 }, (_, i) => ({ id: `note:${i}`, body: 'word '.repeat(70), $by: 'Ana', $at: 1.766e12 }));
  for (const most of [8192, 16_384, 32_768, 40_960, 131_072]) { const s = await fakeModel([[/./, 'Fine.']], { ollama: [{ name: 'm', details: { context_length: most }, capabilities: ['completion'] }] }), [r] = await at(s.url).routes(), size = r.room - 200, target = { id: 'a', name: 'A', code: '<p>word word</p>\n'.repeat(size / 17), w: 1, h: 1 }, q = brief({ text: 'What is in it?', pieces: [target], kinds: [{ kind: 'note', count: 300, rows }], people: [], target, budget: r.room }); assert(q.shown.has('a')); const { text } = await r.think(q); assert.equal(text, 'Fine.', String(most)); assert(s.asked[0].options.num_ctx <= most); s.close(); }
});
await check('an answer that breaks off or ends in an error is not taken for whole, and neither is one that never gets further', async () => {
  const bit = { message: { content: 'half' }, done: false }, of = async (lines, code) => { const s = await says(lines, code); try { return await ollama({ root: s.root, model: 'M' })(user('x')).then((a) => a.text, (e) => e.message); } finally { s.close(); } };
  assert.match(await of([bit]), /M was cut off/); assert.match(await of([bit, { message: { content: '' }, done: true, done_reason: 'length' }]), /reached the most it may write, and its answer is still not whole/); assert.match(await of([{ message: { content: '', thinking: 'hm' }, done: true, done_reason: 'length' }]), /before it said anything/); assert.equal(await of([bit, { error: 'out of memory' }]), 'out of memory'); assert.match(await of('{"error":"model not found"}', 404), /^M answered 404: model not found$/); assert.equal(await of([{ message: { content: '', thinking: 'hm' }, done: false }, bit, { message: { content: '' }, done: true }]), 'half');
});
await check('a model whose server is gone, or goes in the middle of an answer, is said to be, in words that help and with what one can do', async () => {
  const s = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/event-stream' }); r.write('data: {"choices":[{"delta":{"content":"Once upon a time"}}]}\n\n'); setTimeout(() => r.destroy(), 60); }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); const { port } = s.address(), base = `http://127.0.0.1:${port}/v1`, all = [chat({ base, model: 'M' }), claude({ base, model: 'M' }), ollama({ root: base.slice(0, -3), model: 'M' })], fails = (f) => f(user('x')).then(() => assert.fail('it answered'), (e) => [e.message, e.why]);
  assert.deepEqual(await fails(all[0]), ['M was cut off in the middle of its answer.', 'away']); s.closeAllConnections(); await new Promise((ok) => s.close(ok));
  for (const f of all) assert.deepEqual(await fails(f), [`M cannot be reached. Nothing answers at 127.0.0.1:${port}.`, 'away']); const quit = new AbortController(); quit.abort(); await assert.rejects(all[0]({ ...user('x'), signal: quit.signal }), (e) => e.name === 'AbortError', 'somebody who stops it is not told that');
  const m = new Models({ keep: { get: async () => null, set: async () => {} }, sources: [{ routes: async () => [{ id: 'a', name: 'M', near: 0, think: all[0] }] }] }); await m.open(); await assert.rejects(m.think(user('x')), (e) => e.why === 'away' && /^M cannot be reached/.test(e.message)); m.all[0].think = async () => { throw Error('It would not.'); }; await assert.rejects(m.think(user('x')), (e) => e.why === 'model' && e.message === 'It would not.', 'another one is always worth a try');
  // With several of them, "No model answered" is said only when none did: not when one had begun, after which no other is asked
  let asked = 0; const two = new Models({ keep: { get: async () => null, set: async () => {} }, sources: [{ routes: async () => [{ id: 'a', name: 'A', near: 0, think: async ({ onText }) => { onText('Once'); throw Error('A was cut off.'); } }, { id: 'b', name: 'B', near: 0, think: async () => { asked++; throw Error('B is busy.'); } }] }] }); await two.open();
  await assert.rejects(two.think(user('x')), { message: 'A was cut off.' }); assert.equal(asked, 0); two.all[0].think = async () => { throw Error('A is busy.'); }; await assert.rejects(two.think(user('x')), { message: 'No model answered. B is busy.' }); assert.equal(asked, 1);
});
await check('a model named by hand on an Ollama elsewhere is asked in its own way too, and one that is not in the list still counts', async () => { const [r] = await at(own.url, { model: 'plain:8b' }).routes(); own.asked.length = 0; await r.think(user('x')); assert.equal(own.asked[0].options.num_ctx, 16384); const [n] = await at(own.url, { model: 'not-there' }).routes(); assert.equal(n.name, 'not-there'); });
await check('any other server is asked in the common way, and once only what it is', async () => { let n = 0; const s = servers({ knock: false, saved: async () => [{ base: plain.url }], typed: (u, o) => { if (u.endsWith('/api/version')) n++; return fetch(u, o); } }); const [r] = await s.routes(); await s.routes(); assert.equal(r.name, 'stand-in'); assert.equal(n, 1); assert.equal((await r.think(user('x'))).text, 'Fine.'); assert.equal(plain.asked.at(-1).options, undefined); });
await check('a server that takes the call and says nothing holds up nobody for longer than one question would', async () => { const s = http.createServer(() => {}); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); const t = Date.now(), all = await servers({ knock: false, saved: async () => [{ base: `http://127.0.0.1:${s.address().port}/v1`, model: 'silent' }, { base: plain.url }] }).routes(), took = Date.now() - t; s.closeAllConnections(); s.close(); assert.deepEqual(all.map((r) => r.name), ['silent', 'stand-in']); assert(took < 3500, `${took} ms`); return `${took} ms`; });
await check('a server that was started with too little room is said to be, with the size it needs', async () => {
  for (const said of ['the request exceeds the available context size. try increasing the context size or enable context shift', 'This model\'s maximum context length is 4096 tokens.', 'n_ctx is too small']) { const s = await says(JSON.stringify({ error: { message: said } }), 400); await assert.rejects(chat({ base: `${s.root}/v1`, model: 'M' })(user('word '.repeat(4000))), /M was started with too little room for this\. Start it with a context length of \d{5} or more/); s.close(); }
  const s = await says('{"error":{"message":"no such model"}}', 404); await assert.rejects(chat({ base: `${s.root}/v1`, model: 'M' })(user('x')), /^Error: M answered 404: no such model$/); s.close();
});
await check('somebody who comes or goes is no reason to ask every server and provider again: only whoever has news is asked', async () => {
  const kept = { get: async () => null, set: async () => {} }, n = { server: 0, lent: 0, late: 0 }; let news, off = null; const route = (id, near) => ({ id, name: id, near, think: async () => ({ text: '' }) }), server = { routes: async () => { n.server++; if (off) throw off; return [route('server', 0)]; } }, lent = { on: (run) => { news = run; }, routes: async () => { n.lent++; return n.lent > 1 ? [route('lent', 2)] : []; } };
  const m = new Models({ keep: kept, sources: [server, lent] }), names = () => m.all.map((r) => r.id); await m.open(); assert.deepEqual([n, names()], [{ server: 1, lent: 1, late: 0 }, ['server']]); await news(); assert.deepEqual([n, names()], [{ server: 1, lent: 2, late: 0 }, ['server', 'lent']]);
  await m.add({ routes: async () => { n.late++; return [route('late', 1)]; } }); assert.deepEqual([n, names()], [{ server: 1, lent: 2, late: 1 }, ['server', 'late', 'lent']]); off = Error('gone'); await m.look(); assert.deepEqual([n, names()], [{ server: 2, lent: 3, late: 2 }, ['late', 'lent']], 'whoever opens the panel hears how it is now'); await news(); assert.deepEqual(names(), ['late', 'lent']);
});
await check('a capable model on another machine of one’s own goes before a tiny one here, and both before those of others', async () => {
  const of = async (...routes) => (await new Models({ keep: {}, sources: [{ routes: async () => routes.map(([name, near, more]) => ({ id: name, name, near, ...more })) }] }).look()).map((r) => r.id).join(' ');
  assert.equal(await of(['cloud-70b', 3], ['lent-30b', 2], ['qwen3:0.6b', 0], ['mine-35b', 1]), 'mine-35b qwen3:0.6b lent-30b cloud-70b'); assert.equal(await of(['mine-35b', 1], ['here-8b', 0], ['plain', 0]), 'here-8b plain mine-35b'); assert.equal(await of(['tinyllama', 0, { tiny: true }], ['mine', 1]), 'mine tinyllama', 'its server knows better than its name');
  for (const [name, n, size] of [['Qwen3.6-35B-A3B-UD-Q4', 35], ['gemma3:270m', 0.27], ['glm-4.5-air-1m', 8], ['mixtral-8x7b', 8], ['DeepSeek-R1-0528-Qwen3-8B', 8], ['tinyllama:latest', 1.1, '1.1B']]) assert.equal(billions(name, size), n, name);
});
await check('a model that two sources find is listed once, as the one knows it that asked the server itself; it goes by both names', async () => {
  const [cloud] = (await at(own.url).routes()).filter((r) => r.name === 'huge-cloud'), root = own.url.replace('127.0.0.1', 'localhost').replace(/\/v1$/, '/'), copy = { ...cloud, id: 'spindle:ollama|huge-cloud', is: whose(root, 'huge-cloud'), where: 'Ollama, this computer', near: 0, free: true }, kept = new Map([['model', copy.id]]), m = await new Models({ keep: { get: async (k) => kept.get(k), set: async (k, v) => kept.set(k, v) }, sources: [at(own.url), { routes: async () => [copy] }] }).open();
  assert.equal(m.all.filter((r) => r.name === 'huge-cloud').length, 1); assert.deepEqual([m.first.id, m.first.near, m.first.free, m.free()], [cloud.id, 3, false, false], 'chosen by its other name, and known for what it is');
});
await check('local failures, missing choices, queued requests and repairs never bypass the route policy', async () => {
  let calls = 0, here = true;
  const local = { id: 'a', name: 'Here', near: 0, think: async () => { throw Error('busy'); } };
  const provider = { id: 'b', name: 'There', near: 3, think: async () => { calls++; return { text: 'OK' }; } };
  const keep = new Map(), sources = [{ routes: async () => here ? [local, provider] : [provider] }];
  const m = await new Models({ keep, sources }).open();
  await assert.rejects(m.think(user('x')), /busy/);
  await m.choose('a'); here = false; await m.look(); assert(!m.ready());
  await assert.rejects(m.think(user('x')), /chosen model is away/);
  await m.policy({ localOnly: true, schemaOnly: true }); await m.choose(null);
  const reopened = await new Models({ keep, sources }).open(); assert(reopened.schemaOnly && !reopened.ready());
  for (const talk of [{}, { route: provider }]) await assert.rejects(reopened.think({ ...user('x'), talk }), /device only/);
  assert.equal(calls, 0); await reopened.policy({ localOnly: false }); await reopened.think(user('x')); assert.equal(calls, 1);
});
await check('settings in another tab count before a handoff, even if that tab has not been heard from', async () => {
  const keep = new Map(), sent = [], sources = [{ routes: () => ['a', 'b'].map((id) => ({ id, name: id, near: 3, think: async () => { sent.push(id); return { text: 'OK' }; } })) }];
  const a = await new Models({ keep, sources }).open(), b = await new Models({ keep, sources }).open();
  await a.policy({ localOnly: true }); await b.policy({ schemaOnly: true });
  assert.deepEqual(keep.get('modelPolicy'), { localOnly: true, schemaOnly: true });
  await assert.rejects(b.think(user('one')), /device only/i);
  await a.policy({ localOnly: false });
  await assert.rejects(a.think({ ...user('two'), talk: { schemaOnly: false } }), /left out now/i);
  await a.policy({ schemaOnly: false });
  const talk = {}; await a.think({ ...user('three'), talk }); await b.choose('b');
  await assert.rejects(a.think({ ...user('repair'), talk }), /model changed/i);
  await a.think(user('new')); assert.deepEqual(sent, ['a', 'b']);
});
await check('a cloud model saved under a local address stays off-device even if discovery fails', async () => {
  const source = servers({ knock: false, saved: async () => [{ base: own.url, model: 'helper:cloud' }], call: async () => { throw Error('offline'); } });
  const m = await new Models({ keep: new Map([['modelPolicy', { localOnly: true }]]), sources: [source] }).open();
  assert.equal(m.all[0].near, 3); assert(!m.ready());
});
await check('when a tool asked to use a free model, its fallback must also be free', async () => {
  const tried = [], route = (id, free) => ({ id, name: id, near: free ? 2 : 3, free, think: async () => { tried.push(id); throw Error('busy'); } });
  const m = await new Models({ keep: new Map(), sources: [{ routes: () => [route('borrowed', true), route('provider', false)] }] }).open();
  await assert.rejects(m.think({ ...user('x'), freeOnly: true }), /busy/);
  assert.deepEqual(tried, ['borrowed']);
});
await check('after a local attempt not even a tiny model falls through to the internet', async () => {
  const tried = [], route = (id, near) => ({ id, name: id, near, think: async () => { tried.push(id); throw Error('busy'); } });
  const m = await new Models({ keep: new Map(), sources: [{ routes: () => [route('machine', 1), route('tiny:1b', 0), route('provider', 3)] }] }).open();
  await assert.rejects(m.think(user('x')), /busy/);
  assert.deepEqual(tried, ['machine', 'tiny:1b']);
});
await check('direct model requests exclude cookies, referrers, cache and redirects', async () => {
  const requests = [], call = async (_url, opts) => { requests.push(opts); throw Error('offline'); };
  const options = { base: plain.url, root: own.url, model: 'm', call };
  for (const build of [chat, ollama, claude]) await assert.rejects(build(options)(user('x')), /offline/);
  await assert.rejects(offered({ ...options, key: 'test' }), /does not answer/);
  assert.equal(requests.length, 4);
  for (const o of requests) assert.deepEqual([o.credentials, o.referrerPolicy, o.cache, o.redirect], ['omit', 'no-referrer', 'no-store', 'error']);
});
await check('an unsupported worker gets no prompt; only fresh requests can go directly to the model', async () => {
  const probes = [], controller = { postMessage(m, [p]) { probes.push(m); p.postMessage('old'); p.close(); } };
  Object.defineProperty(navigator, 'serviceWorker', { value: { controller }, configurable: true });
  try {
    let direct = 0;
    const route = { think() { direct++; return { text: 'OK' }; } };
    const run = (resume) => inWorker(route, { ...user('private'), turn: { resume }, signal: new AbortController().signal });
    assert.deepEqual(await run(null), { text: 'OK' });
    await assert.rejects(run({ handle: { call: 'old' } }), /lost the model session/);
    assert.equal(direct, 1); assert.deepEqual(probes, [{ op: 'canvas-turns?' }, { op: 'canvas-turns?' }]);
    controller.postMessage = (m, [p]) => { probes.push(m); p.postMessage('canvas-turns:3'); p.close(); };
    await inWorker(route, { ...user('private'), effort: 'off', turn: {}, signal: new AbortController().signal });
    assert.equal(direct, 2); assert.deepEqual(probes.at(-1), { op: 'canvas-turns?' });
  } finally { delete navigator.serviceWorker; }
});
await check('a long Max answer renews the worker without resending, even when window timers stall', async () => {
  const { fetch, setInterval, clearInterval } = globalThis, now = Date.now;
  const timers = new Map(), holds = new Set(), sent = [], asked = [], started = Promise.withResolvers();
  let receive, finish, release;
  const source = { type: 'window', frameType: 'top-level', url: 'https://example.org/', id: 'one' };
  const controller = { postMessage(data, ports = []) {
    sent.push(data);
    receive({ source, data, ports, waitUntil(p) { holds.add(p); p.then(() => holds.delete(p)); } });
  } };
  const tick = async (ms) => { timers.get(ms)(); await new Promise((ok) => setImmediate(ok)); };
  try {
    globalThis.self = { addEventListener(_, run) { receive = run; } };
    globalThis.location = new URL(source.url);
    Object.defineProperty(navigator, 'serviceWorker', { value: { controller }, configurable: true });
    globalThis.setInterval = (run, ms) => { timers.set(ms, run); return ms; };
    globalThis.clearInterval = (id) => timers.delete(id);
    globalThis.fetch = async (_, { body, signal }) => {
      asked.push(JSON.parse(body)); started.resolve();
      return new Promise((ok, no) => {
        signal.addEventListener('abort', () => no(signal.reason));
        finish = () => ok(new Response('data: {"choices":[{"delta":{"content":"Ready"}}]}\n\ndata: [DONE]\n\n'));
      });
    };
    followTurns('/');
    const route = { stream: () => ({ type: 'chat', options: { base: 'https://api.deepseek.com/v1', model: 'deepseek-v4-pro' } }) };
    const turn = { keep(_, close) { release = close; } }, signal = new AbortController().signal;
    const result = inWorker(route, { ...user('one'), effort: 'max', turn, signal, onText() {} });
    await Promise.race([started.promise, result]);
    assert.equal(asked[0].reasoning_effort, 'max');
    assert.deepEqual(asked[0].thinking, { type: 'enabled' });
    Date.now = () => now() + 90_000;
    await tick(2000);
    for (let i = 0; i < 28; i++) { // seven minutes, without any more window timers
      const [last] = holds;
      await tick(15_000);
      assert.equal(holds.size, 1); assert(!holds.has(last));
      assert.deepEqual(sent.at(-1), { op: 'canvas-turn:here', id: sent[1].id });
    }
    finish(); assert.deepEqual(await result, { text: 'Ready' });
    release(); await new Promise((ok) => setImmediate(ok));
    assert.equal(holds.size, 0); assert.equal(timers.size, 0); assert.equal(asked.length, 1);
    // A closed window cannot renew the next turn. It must still expire.
    controller.postMessage(sent[1], [new MessageChannel().port2]);
    for (let i = 0; i < 5; i++) await tick(15_000);
    assert.equal(holds.size, 0); assert.equal(timers.size, 0);
  } finally {
    release?.(); Object.assign(globalThis, { fetch, setInterval, clearInterval }); Date.now = now;
    delete navigator.serviceWorker; delete globalThis.self; delete globalThis.location;
  }
});
await check('tightening model privacy before a handoff or a repair prevents the next request', async () => {
  let calls = 0;
  const route = { id: 'a', name: 'Provider', near: 3, stream: () => ({}), think: async () => { calls++; return { text: 'OK' }; } };
  const m = await new Models({ keep: new Map(), sources: [{ routes: () => [route] }], inWorker }).open();
  const controller = { postMessage(_, [p]) { m.policy({ localOnly: true }); p.postMessage('old'); p.close(); } };
  Object.defineProperty(navigator, 'serviceWorker', { value: { controller }, configurable: true });
  try {
    const turn = { select() {}, discard() {} };
    await assert.rejects(m.think({ ...user('one'), turn }), /device only/i);
    await m.policy({ localOnly: false, schemaOnly: true });
    await assert.rejects(m.think({ ...user('two'), talk: { route, schemaOnly: false } }), /left out now/i);
    assert.equal(calls, 0);
  } finally { delete navigator.serviceWorker; }
});
await check('a direct model cannot ask for another part after a switch to this device only', async () => {
  let calls = 0;
  const think = whole('Model', async () => {
    calls++;
    await m.policy({ localOnly: true });
    return { text: 'A'.repeat(100), more: calls === 1 };
  });
  const m = await new Models({ keep: new Map(), sources: [{ routes: () => [{ id: 'remote', name: 'Model', near: 3, think }] }] }).open();
  await assert.rejects(m.think(user('one')), /device only/i);
  assert.equal(calls, 1);
});
await check('retrying without optional provider settings still requires permission to send the prompt', async () => {
  let calls = 0;
  const think = chat({ base: 'https://model.example/v1', model: 'test', more: { max_tokens: 4000 }, call: async () => {
    calls++; await m.policy({ localOnly: true }); return new Response('unsupported', { status: 400 });
  } });
  const m = await new Models({ keep: new Map(), sources: [{ routes: () => [{ id: 'remote', name: 'Model', near: 3, think }] }] }).open();
  await assert.rejects(m.think(user('one')), /device only/i);
  assert.equal(calls, 1);
});
await check('what a lent model thinks goes to whoever asked, apart from the answer, and all of it again to a device that comes back', async () => {
  const on = {}, heard = [], from = { by: 'Ana', sid: 'before' }, now = { by: 'Ana', sid: 'after' }, space = { address: 'one', me: { pub: 'Me' }, people: new Map(), self: (k) => k, inside: () => true, takesPart: () => true, on: (k, f) => { on[k] = f; return () => delete on[k]; }, say: async (_, d, sid) => { heard.push({ sid, ...d }); } }, turn = { id: 'two', model: 'echo' }, lend = new Lending(); let q;
  lend.routes.set('echo', { think: (x) => { q = x; return new Promise(() => {}); } }); const close = lend.serve(space, () => true);
  try { on['say:think']({ ...turn, messages: user('x').messages, follow: true }, from); q.onThought('Hm, '); q.onThought('yes.'); q.onText('Fi'); await new Promise((ok) => setTimeout(ok, 120)); assert.deepEqual([heard.map((x) => x.h ?? '').join(''), heard.map((x) => x.t ?? '').join('')], ['Hm, yes.', 'Fi']); heard.length = 0; on.left(from.sid); on['say:follow'](turn, now); await new Promise((ok) => setTimeout(ok, 20)); const x = heard.find((x) => x.sid === 'after'); assert.deepEqual([x.h, x.t], ['Hm, yes.', 'Fi']); } finally { close(); }
});
await check('a machine can hand a finished turn back to the returning device, while permission still holds', async () => {
  const on = {}, heard = [], from = { by: 'Ana', sid: 'before' }, now = { by: 'Ana', sid: 'after' };
  const space = { address: 'one', me: { pub: 'Me' }, people: new Map(), self: (k) => k,
    inside: () => true, takesPart: () => true, on: (k, f) => { on[k] = f; return () => delete on[k]; },
    say: async (_, d, sid) => { heard.push({ sid, ...d }); } };
  const model = 'echo', turn = { id: 'one', model }, lend = new Lending();
  let allowed = true, calls = 0, finish;
  lend.routes.set(model, { think: () => { calls++; return new Promise((ok) => { finish = ok; }); } });
  const close = lend.serve(space, () => allowed);
  try {
    on['say:think']({ ...turn, messages: user('x').messages, follow: true }, from);
    on.left(from.sid); finish({ text: 'one result' }); await new Promise((ok) => setImmediate(ok));
    assert.deepEqual(heard, []);
    allowed = false; on['say:follow'](turn, now); assert(heard.pop().error);
    allowed = true; on['say:follow'](turn, now);
    assert.deepEqual(heard.pop(), { id: 'one', sid: 'after', done: true, text: 'one result' });
    on['say:unthink'](turn, from); assert.equal(lend.running.size, 1);
    on['say:unthink'](turn, now); assert.equal(lend.running.size, 0); assert.equal(calls, 1);
  } finally { close(); }
});
await check('stopping a loan ends active and queued requests but leaves the owner’s turn alone', async () => {
  const on = {}, heard = [], space = { address: 'one', me: { pub: 'Me' }, people: new Map(), self: (k) => k, inside: () => true,
    takesPart: () => true, on: (k, f) => { on[k] = f; return () => delete on[k]; }, say: async (_, d) => { heard.push(d); } };
  const lend = new Lending(); let active;
  lend.routes.set('m', { free: false, think: ({ signal }) => new Promise((ok) => { active = signal; signal.addEventListener('abort', () => ok({})); }) });
  const close = lend.serve(space, () => true);
  try {
    for (const by of ['Ana', 'Bo', 'Me']) on['say:think']({ id: by, model: 'm', messages: [] }, { by, sid: by });
    lend.revoke(space, 'free'); assert.equal(lend.running.size, 3);
    lend.revoke(space, 'paid'); assert(active.aborted); assert.equal(lend.running.size, 1);
    assert.deepEqual(heard.filter((x) => x.error).map((x) => x.id), ['Ana', 'Bo']);
  } finally { close(); }
});
await check('a request waiting its turn cannot use a model that is no longer lent to it', async () => {
  const on = {}, heard = [], space = { address: 'one', me: { pub: 'Me' }, people: new Map(), self: (k) => k, inside: () => true,
    takesPart: () => true, on: (k, f) => { on[k] = f; return () => delete on[k]; }, say: async (_, d) => { heard.push(d); } };
  const lend = new Lending({ together: 0 }); let allowed = true, sent = 0;
  lend.routes.set('m', { think: async () => { sent++; return { text: 'OK' }; } });
  const close = lend.serve(space, () => allowed);
  try {
    on['say:think']({ id: 'test', model: 'm', messages: user('x').messages }, { by: 'Ana', sid: 'one' });
    assert.equal(lend.queue.length, 1); allowed = false; lend.together = 1; lend.next();
    await new Promise((ok) => setImmediate(ok)); assert.equal(sent, 0); assert(heard[0]?.error);
    allowed = true; lend.together = 0;
    const route = lend.routes.get('m'); route.efforts = ['high'];
    on['say:think']({ id: 'queued', model: 'm', effort: 'high', messages: user('x').messages }, { by: 'Ana', sid: 'one' });
    assert.equal(lend.queue.length, 1); lend.routes.set('m', { ...route, efforts: ['low'] });
    lend.together = 1; lend.next(); await new Promise((ok) => setImmediate(ok));
    assert.equal(sent, 0); assert.match(heard.at(-1).error, /Choose Auto/);
  } finally { close(); }
});
await check('a reloaded page can retire its unclaimed machine turn, but not one already being followed elsewhere', async () => {
  const on = {}, space = { address: 'one', me: { pub: 'Me' }, people: new Map(), self: (k) => k, inside: () => true,
    takesPart: () => true, on: (k, f) => { on[k] = f; return () => delete on[k]; }, say: async () => {} };
  const lend = new Lending(), close = lend.serve(space, () => true), model = 'local', from = { by: 'Ana', sid: 'old' };
  lend.routes.set(model, { think: async () => ({ text: 'one result' }) });
  try {
    const request = { model, messages: user('x').messages, follow: true };
    for (const id of ['first', 'second']) on['say:think']({ ...request, id }, from);
    on['say:follow']({ model, id: 'first' }, { by: 'Ana', sid: 'other' });
    const retire = (by, id) => on['say:unthink']({ id, previous: from.sid }, { by, sid: 'new' });
    retire('Ana', 'first'); retire('Bo', 'second'); assert.equal(lend.running.size, 2);
    retire('Ana', 'second'); assert.equal(lend.running.size, 1);
  } finally { close(); }
});
await check('two servers with the same model stay two, and the one that is chosen answers', async () => {
  const [a, b] = await Promise.all(['A', 'B'].map((x) => fakeModel([[/./, x]]))), m = await new Models({ keep: new Map(), sources: [servers({ knock: false, saved: async () => [{ base: a.url }, { base: b.url }] })] }).open(); assert.equal(m.all.length, 2); for (const [i, x] of [[1, 'B'], [0, 'A']]) { await m.choose(m.all[i].id); assert.equal((await m.think(user('x'))).text, x); } a.close(); b.close();
});
await check('a model chosen by name is known for what it is, however many its server has before it', async () => {
  const many = await fakeModel([[/./, 'Fine.']], { ollama: [...Array.from({ length: 14 }, (_, i) => ({ name: `coder-${i}:30b`, details: { parameter_size: '30B', context_length: 65536 }, capabilities: ['completion'] })), { name: 'huge', remote_host: 'https://ollama.com:443', details: { context_length: 262144 }, capabilities: ['completion'] }] }), of = async (model) => { const all = await at(many.url, { model }).routes(); assert.equal(all.length, 1); return all[0]; };
  const r = await of('huge'); assert.deepEqual([r.name, r.where, r.near, r.free], ['huge', 'ollama.com', 3, false]); assert(r.room > 200_000); await r.think(user('x')); assert(many.asked.at(-1).options.num_ctx > 0, 'asked in its own way'); assert.deepEqual([(await of('new:120b-cloud')).near, (await of('not-there')).near], [3, 0]); many.close();
});
await check('a computer in one’s own house is one’s own, and not the internet; with a key it may cost something', async () => {
  for (const h of ['192.168.1.5', '10.0.0.2:8080', '172.20.1.1', '100.101.2.3', 'pi:11434', 'den.local', 'box.tail1234.ts.net', '[fd00::1]:80']) assert(isHome(`http://${h}/v1`), h); for (const h of ['api.example.com', '172.32.0.1', '100.128.0.1', '11.0.0.1', '[2001:db8::1]', 'local.example.com', '192.169.1.1']) assert(!isHome(`https://${h}/v1`), h);
  const of = async (more) => { const [r] = await servers({ knock: false, saved: async () => [{ base: 'http://192.168.1.5:8080/v1', ...more }], typed: (u, o) => fetch(u.replace('http://192.168.1.5:8080/v1', plain.url).replace('http://192.168.1.5:8080', plain.url.slice(0, -3)), o) }).routes(); return [r.name, r.where, r.near, r.free]; };
  assert.deepEqual(await of({}), ['stand-in', '192.168.1.5:8080', 1, true]); assert.deepEqual(await of({ key: 'k' }), ['stand-in', '192.168.1.5:8080', 1, false]);
});
await check('llama.cpp is taken for what it was started with, which its list does not say; one that loads its models on demand is not made to', async () => {
  const llama = { n_ctx: 102_400, slots: 4 }, s = await fakeModel([[/./, 'Fine.']], { name: '/models/Qwen4-35B-A3B-Q4.gguf', llama }), source = at(s.url), [r] = await source.routes();
  assert.deepEqual([r.name, r.near, r.ample, r.lines, r.tiny], ['Qwen4-35B-A3B-Q4', 0, true, 4, false]); assert(r.room > 180_000 && r.room < 200_000, String(r.room));
  llama.busy = true; const t = Date.now(), [again] = await source.routes(); assert.deepEqual([again.room, again.lines], [r.room, 4], 'too busy to say it: then it is as it was'); assert(Date.now() - t < 2500); s.close();
  const many = { n_ctx: 65_536, router: true }, b = await fakeModel([[/./, 'Fine.']], { llama: many }), [x] = await at(b.url).routes(); assert(x.room > 100_000 && x.ample); assert.equal(many.asked, undefined); b.close();
  const [p] = await at(plain.url).routes(); assert.deepEqual([p.room, p.ample, p.lines], [undefined, undefined, undefined]);
});
await check('a large canvas is read as far as there is room for it already; each model can be told otherwise, and what is to be changed goes along in any case', async () => {
  const kept = new Map(), keep = { get: async (k) => structuredClone(kept.get(k)), set: async (k, v) => { kept.set(k, structuredClone(v)); } }, route = (id, more) => ({ id, is: id, name: `${id}:8b`, near: 0, ...more }), source = { routes: async () => [route('qwen', { room: 188_000, ample: true }), route('ollama', { room: 700_000 }), route('small', { room: 20_000, ample: true }), route('unknown'), route('far', { near: 3, room: 900_000 })] };
  const m = await new Models({ keep, sources: [source] }).open(), of = async (id) => { await m.choose(id); return [m.large, m.room()]; };
  assert.deepEqual(await of('qwen'), [true, 188_000]); assert.deepEqual(await of('ollama'), [false, 60_000]); assert.deepEqual(await of('small'), [null, 20_000]); assert.deepEqual(await of('unknown'), [null, 60_000]); assert.deepEqual(await of('far'), [true, 200_000]);
  await m.choose('qwen'); await m.read(false); assert.deepEqual([m.large, m.room(), m.room(90_000), m.room(400_000)], [false, 60_000, 90_000, 188_000]); await m.policy({ schemaOnly: true }); await m.choose('ollama'); await m.read(true); assert.deepEqual([m.large, m.room()], [true, 200_000]); assert.deepEqual(await of('far'), [true, 200_000]);
  const other = await new Models({ keep, sources: [source] }).open(); await other.choose('qwen'); assert.deepEqual([other.large, other.schemaOnly, other.room()], [false, true, 60_000]); await other.read(true); await m.settings(); assert.deepEqual([m.large, m.room()], [true, 188_000]);
});
await check('model capabilities limit effort choices, including explicit opt-outs', () => {
  const levels = (model, info) => effortsFor('chat', 'https://api.openai.com/v1', model, info);
  assert.deepEqual(levels('gpt-5.1'), ['none', 'low', 'medium', 'high']);
  assert.deepEqual(levels('gpt-5.2', { supported_reasoning_levels: [] }), []);
  assert.deepEqual(levels('gpt-5.2', { supported_parameters: ['temperature'] }), []);
  assert.deepEqual(effortsFor('ollama', '', 'gpt-oss:20b', { capabilities: ['completion'] }), []);
  assert.deepEqual(levels('gpt-5.2', { supported_reasoning_levels: [{ effort: 'high' }, 'unknown', 'low'] }), ['low', 'high']);
  assert.deepEqual(effortsFor('claude', '', 'claude-opus-4-6', { capabilities: { effort: { levels: { low: { supported: false }, high: { supported: true } } } } }), ['high']);
  assert.deepEqual(effortsFor('chat', '', 'unknown', { supported_parameters: ['temperature'] }), []);
});
await check('a saved DeepSeek key can switch models, without adding a paid fallback or making a pinned machine offer more models', async () => {
  const base = 'https://api.deepseek.com/v1', flash = 'deepseek-flash', pro = 'deepseek-v4-pro', id = (m) => `url:${base}|${m}`;
  const saved = [{ base, key: 'one', model: flash }], bodies = [], keep = new Map();
  let offered = [pro, flash, 'unrelated'];
  const call = async (u, o) => {
    if (u === base + '/models') return Response.json({ data: offered.map((id) => ({ id })) });
    assert.equal(u, base + '/chat/completions');
    bodies.push({ ...JSON.parse(o.body), auth: o.headers.authorization });
    return new Response('data: [DONE]\n');
  };
  const options = { saved: async () => saved, knock: false, call }, source = servers({ ...options, paired: true });
  const m = await new Models({ keep, sources: [source] }).open();
  assert.deepEqual(m.all.map((r) => r.id), [id(flash), id(pro)]);
  assert.deepEqual(m.line().map((r) => r.id), [id(flash)]);
  await m.policy({ efforts: { [whose(base, flash)]: 'medium' } }); assert.equal(m.effort(), 'high');
  assert.deepEqual((await servers(options).routes()).map((r) => r.id), [id(flash)]);
  for (const r of m.all) {
    assert.deepEqual(r.efforts, ['off', 'low', 'high', 'max']); await m.choose(r.id);
    for (const level of ['auto', 'off', 'low', 'high', 'max']) {
      await m.setEffort(level); await m.think(user('hi')); const b = bodies.at(-1);
      assert.equal(b.auth, 'Bearer one'); assert.equal(id(b.model), r.id);
      assert.equal(b.max_tokens, 393216);
      assert.deepEqual(b.thinking, level === 'auto' ? undefined : { type: level === 'off' ? 'disabled' : 'enabled' });
      assert.equal(b.reasoning_effort, ['auto', 'off'].includes(level) ? undefined : level);
    }
  }
  const reopened = await new Models({ keep, sources: [source] }).open();
  assert.equal(reopened.first.id, id(pro)); assert.equal(reopened.effort(), 'max');
  const old = reopened.first;
  offered = [flash]; await reopened.look(); assert(!reopened.ready(), 'no silent switch back');
  saved.push({ base, model: pro, key: 'another' }); await assert.rejects(old.checkSaved(), /saved model changed/);
  saved.length = 0; await assert.rejects(old.checkSaved(), /saved model changed/);
  offered = [flash, pro]; saved.push({ base, model: 'deepseek-v4-flash', key: 'a' }, { base, model: pro, key: 'b' });
  await m.look(); assert.equal(m.all.length, 2);
  for (const r of m.all) { await m.choose(r.id); await m.think(user('separate')); }
  assert.deepEqual(bodies.slice(-2).map((b) => [b.model, b.auth]), [['deepseek-v4-flash', 'Bearer a'], [pro, 'Bearer b']]);
  assert.deepEqual(effortsFor('chat', 'https://proxy.example/v1', pro), ['low', 'medium', 'high']);
});
await check('effort follows the model, not the tab or the repair, and Auto sends no override', async () => {
  const keep = new Map(), source = at(plain.url), a = await new Models({ keep, sources: [source] }).open();
  const talk = {};
  await a.setEffort('high'); await a.policy({ schemaOnly: true });
  const b = await new Models({ keep, sources: [source] }).open(); assert.equal(b.effort(), 'high');
  await b.think({ ...user('first'), talk }); await a.setEffort('auto');
  await b.think({ ...user('repair'), talk }); await b.think(user('new'));
  assert.deepEqual(plain.asked.slice(-3).map((m) => m.reasoning_effort), ['high', 'high', undefined]);
  assert(b.schemaOnly); assert(!('reasoning_effort' in plain.asked.at(-1)));
  const fallback = await new Models({ keep, sources: [{ routes: () => [{ id: 'first', name: 'first', near: 0, efforts: ['low'], think: async (q) => { assert.equal(q.effort, 'low'); throw Error('away'); } }] }, source] }).open();
  await fallback.setEffort('medium', fallback.all[1]); await fallback.setEffort('low');
  const tried = [];
  await fallback.think({ ...user('fallback'), onRoute: (_, level) => tried.push(level) });
  assert.deepEqual(tried, ['low', 'medium']); assert.equal(plain.asked.at(-1).reasoning_effort, 'medium');
  b.all = [{ ...b.first, efforts: ['low'] }];
  await assert.rejects(b.think({ ...user('repair'), talk }), /model changed/);
});
await check('a resumed request never silently switches to Auto when its effort is no longer supported', async () => {
  const seen = [], route = { id: 'one', near: 0, resumable: true, efforts: ['low'], think: async () => { seen.push('sent'); return { text: 'OK' }; } };
  const m = await new Models({ keep: new Map(), sources: [{ routes: () => [route] }] }).open();
  const resume = { route: 'one', near: 0, effort: 'high' };
  const turn = { resume, select: (_, level) => seen.push(level) };
  await assert.rejects(m.think({ ...user('one'), turn }), /model changed/i);
  assert.deepEqual(seen, []);
  resume.effort = 'low';
  await m.think({ ...user('one'), turn });
  assert.deepEqual(seen, ['low', 'sent']);
});
await check('provider effort stays outside the prompt, with native levels and no extra field on Auto', async () => {
  for (const [build, base, field] of [[chat, 'https://openrouter.ai/api/v1', 'reasoning'], [claude, 'https://api.anthropic.com/v1', 'output_config']]) {
    const bodies = [], call = async (_, o) => {
      bodies.push(JSON.parse(o.body));
      return new Response(build === chat ? 'data: [DONE]\n' : 'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n');
    };
    const request = build({ base, call, model: 'M' }); await request(user('x')); await request({ ...user('x'), effort: 'high' });
    assert(!(field in bodies[0])); assert.deepEqual(bodies[1][field], { effort: 'high' }); assert.deepEqual(bodies[0].messages, bodies[1].messages);
  }
  const server = await fakeModel([[/./, 'Fine.']], { ollama: ['gpt-oss:20b', 'other:8b'].map((name) => ({ name, capabilities: ['completion', 'thinking'], details: { context_length: 32768 } })) });
  try {
    const m = await new Models({ keep: new Map(), sources: [at(server.url)] }).open();
    await m.setEffort('medium'); await m.think(user('one'));
    await m.choose(m.all[1].id); assert.equal(m.effort(), 'auto'); await m.setEffort('off'); await m.think(user('two'));
    assert.deepEqual(server.asked.map((x) => x.think), ['medium', false]);
  } finally { server.close(); }
});
await check('what still fits is told by how much there is to read and how much to write', async () => {
  const m = new Models({ keep: {}, sources: [{ routes: async () => [{ id: 'a', name: 'a', near: 0, room: Math.round(((8192 - 4096) * 2.8 - 5000) / 1.34) }] }] }); await m.look(); const fits = (asked, letters) => m.fits({ messages: [{ content: 'x'.repeat(asked * 2.8) }], letters });
  assert.deepEqual([fits(4000), fits(4200), fits(6000, 2000), fits(7500, 2000), fits(7500, 1000)], [true, false, true, false, true]); assert(new Models({ keep: {} }).fits({ messages: [{ content: 'x'.repeat(1e6) }] }), 'nothing is known: then it is tried');
});
{ // longer than a model may write at once
  const F = '\x60'.repeat(3), row = "  '................................',\n", game = `<!-- piece: Race | 640x480 -->\n<canvas></canvas>\n<script>\nconst CAR = [\n${row.repeat(40)}];\n${Array.from({ length: 90 }, (_, i) => `function part${i}(x) { return \x60\${x} and ${i * 7}\x60; }`).join('\n')}\n</script>`, full = `Steer with the arrows.\n\n${F}html\n${game}\n${F}\nHave fun!`;
  /** A model that may write `most` letters at once, and has its own way of going on. */
  const writer = (all, most, way = (next) => next, seen = []) => async ({ messages, onText }) => { const on = messages.length > 1, from = on ? messages.at(-2).content.length : 0; if (on) assert.equal(messages.at(-2).content, all.slice(0, from), 'what it hears of its own answer is what it wrote'); const next = all.slice(from, from + most), text = on ? way(next, messages.at(-2).content) : next; seen.push(messages); for (let i = 0; i < text.length; i += 90) onText?.(text.slice(i, i + 90)); return { text, more: from + most < all.length }; };
  const WAYS = { 'word for word': (n) => n, 'with the last lines once more': (n, was) => was.slice(-170) + n, 'with the block opened again': (n) => `${F}html\n${n}`, 'with a word before it': (n) => `Here is the rest:\n\n${F}html\n${n}`, 'with a block that has no name': (n) => `${F}\n${n}` };
  await check('what is longer than a model may write at once is written in parts, and comes out as if it had come at once, whatever a model does at the seams', async () => {
    for (const [name, way] of Object.entries(WAYS)) for (const most of [900, 1777, 3333, full.indexOf(`\n${F}\nHave`) + 1]) { if (most === 900 && /once more/.test(name)) continue; /* there it stops between rows that are all alike: nobody could tell */ const seen = []; let heard = ''; const { text } = await whole('M', writer(full, most, (n, was) => (was.lastIndexOf(F) === was.indexOf(F) && n.trimStart().indexOf(F) !== 0 ? way(n, was) : n), seen))({ ...user('A race'), onText: (t) => { heard += t; } }); assert.equal(text, full, `${name}, ${most} at a time`); assert(seen.length > 1); assert.equal(heard, full, `what was told on the way: ${name}, ${most} at a time`); for (const m of seen.slice(1)) assert.deepEqual(m.map((x) => x.role), ['user', 'assistant', 'user']); }
  });
  await check('a block that ends in the next part is closed and not opened again, and one that is written anew takes the place of the first', () => {
    const cut = full.slice(0, full.indexOf(`${F}\nHave`)), second = `${F}\n\nAnd one more:\n\n${F}html\n<p>x</p>\n${F}`; assert.equal(joined(cut, `${F}\nHave fun!`), full); assert.equal(joined(cut, second), cut + second); assert.equal(joined(cut, `${F}\n\nStart it like this:\n\n${F}\nnpm start\n${F}`), `${cut}${F}\n\nStart it like this:\n\n${F}\nnpm start\n${F}`); assert.equal(joined(full.slice(0, 2000), `Sorry, here is all of it:\n\n${F}html\n${game}\n${F}\nHave fun!`), full); assert.equal(joined(full.slice(0, 2000), `${game}\n${F}\nHave fun!`), full);
    assert.equal(joined('The ferry leaves at', ' noon.'), 'The ferry leaves at noon.'); const rows = `${F}js\n${row.repeat(9)}`; assert.equal(joined(rows, row.repeat(3)), rows + row.repeat(3), 'rows of a picture that are alike all stay'); for (const [a, b] of [["  '..XX....XX..',\n", "  'XXXXXXXXXXXX',\n"], ['  [0, 0, 1, 1, 0, 0],\n', '  [1, 1, 1, 1, 1, 1],\n']]) assert.equal(joined(`${F}js\nconst A = [\n${b}${a}`, `${a}${b}];\n`), `${F}js\nconst A = [\n${b}${a}${a}${b}];\n`, 'also when it is the first two of them');
    const code = `${F}js\nconst car = makeCar(3);\nconst road = makeRoad(9);\n`; assert.equal(joined(code, 'const road = makeRoad(9);\nstart(car, road);\n'), `${code}start(car, road);\n`, 'a line of code that comes twice would stop the whole tool');
  });
  await check('what is told on the way is the answer itself, also where a line broke off, all of it was written again, or nothing was told', async () => {
    const run = async (parts, quiet = false) => { let n = 0, heard = ''; const { text } = await whole('M', async ({ onText }) => { const t = parts[n++]; if (!quiet) for (const c of t.match(/[^]{1,7}/g)) onText(c); return { text: t, more: n < parts.length }; })({ ...user('x'), onText: (t) => { heard += t; } }); assert.equal(heard, text); return text; };
    const dent = [`Your list.\n${F}html\n<!-- piece: List -->\n<p>Call the dent`, `<p>Call the dentist</p>\n${F}\nDone.`]; assert.equal(await run(dent), `Your list.\n${F}html\n<!-- piece: List -->\n<p>Call the dentist</p>\n${F}\nDone.`); assert.equal(await run(dent, true), await run(dent)); assert.equal(await run(['The ferry leaves at noon, and it comes back', ' at four.']), 'The ferry leaves at noon, and it comes back at four.');
    assert.equal(await run([full.slice(0, 2000), `Sorry, here is all of it:\n\n${F}html\n${game}\n${F}\nHave fun!`]), full);
  });
  await check('a line that is longer than all a model writes at once is finished too, and quickly', async () => {
    const all = `A tool.\n${F}html\n<!-- piece: Grid -->\n<script>\nconst data = [${Array.from({ length: 630 }, (_, i) => i).join(',')}];\n</script>\n${F}`, seen = []; let heard = ''; const { text } = await whole('M', writer(all, 1400, undefined, seen))({ ...user('A grid'), onText: (t) => { heard += t; } }); assert.equal(text, all); assert.equal(heard, all); assert(seen.length <= 4, `${seen.length} times`);
  });
  await check('two boxes that are alike stay two, and a line that has a name is there once', () => {
    const before = `${F}html\n<!-- piece: Tiles -->\n<main>\n`; for (const l of ['<button class="tile"></button>', '<input type="checkbox">', '<td class="n">0</td>', '<i class="lane"></i><i class="lane"></i>', '<rect width="8" height="8"/>']) assert.equal(joined(`${before}${l}\n`, `${l}\n</main>\n`), `${before}${l}\n${l}\n</main>\n`, l);
    for (const l of ['<button id="start"></button>', '<button class="big">Start the race</button>', '<section class="grid">', '<script src="three.js"></script>']) assert.equal(joined(`${before}${l}\n`, `${l}\n<p>And so on</p>\n`), `${before}${l}\n<p>And so on</p>\n`, l);
  });
  await check('a model that thinks until it may write no more is asked once more, to be brief', async () => { const seen = []; const { text } = await whole('M', async (q) => { seen.push(q.messages.at(-1).content); return seen.length === 1 ? { text: '', more: true } : { text: 'Fine.', more: false }; })(user('Hello')); assert.equal(text, 'Fine.'); assert.match(seen[1], /^Hello\n\nYour last try was used up by thinking/); });
  await check('it is so with every kind of server, and DeepSeek is asked for all that it may write', async () => {
    for (const ollama of [null, [{ name: 'stand-in', details: { parameter_size: '8B', context_length: 131072 }, capabilities: ['completion'] }]]) { const s = await fakeModel([[/race/, full]], { most: 1500, ollama }), [r] = await at(s.url).routes(); assert.equal((await r.think(user('a race'))).text, full); assert(s.asked.length > 3 && s.asked.length < 9, String(s.asked.length)); s.close(); }
    const lines = (...all) => all.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), sent = []; const { text } = await claude({ base: 'https://api.anthropic.com/v1', model: 'claude-x', key: 'k', call: async (u, o) => { sent.push(JSON.parse(o.body)); const [t, end] = [['One, two, ', 'max_tokens'], ['three, four and all the others that come after them.', 'end_turn']][sent.length - 1]; return new Response(lines({ type: 'content_block_delta', delta: { type: 'text_delta', text: t.padEnd(sent.length === 1 ? 60 : 0, '.') } }, { type: 'message_delta', delta: { stop_reason: end } })); } })(user('Count')); assert.equal(text, `${'One, two, '.padEnd(60, '.')}three, four and all the others that come after them.`); assert.deepEqual(sent[1].messages.map((m) => m.role), ['user', 'assistant', 'user']);
    const asks = [], of = (code) => chat({ base: 'https://api.deepseek.com/v1', model: 'deepseek-flash', more: wanted('https://api.deepseek.com/v1'), call: async (u, o) => { asks.push(JSON.parse(o.body).max_tokens); return asks.length === 1 && code ? new Response('{"error":{"message":"max_tokens is too large"}}', { status: code }) : new Response('data: {"choices":[{"delta":{"content":"Fine."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'); } })(user('x'));
    assert.equal((await of()).text, 'Fine.'); assert.deepEqual(asks.splice(0), [393_216]); assert.equal((await of(400)).text, 'Fine.'); assert.deepEqual(asks, [393_216, undefined], 'and if it will not have that one day, it is asked without'); assert.deepEqual(wanted('https://api.openai.com/v1'), {});
    for (const [why, say] of [['insufficient_system_resource', /cut off/], ['content_filter', /will not do this/]]) await assert.rejects(chat({ base: 'https://x.example/v1', model: 'M', call: async () => new Response(`data: {"choices":[{"delta":{"content":"Fi"},"finish_reason":"${why}"}]}\n\ndata: [DONE]\n\n`) })(user('x')), say);
  });
}
await check('tokens are counted rather too high than too low, in other alphabets too', () => { assert(tokens('The ferry leaves the harbour at noon. '.repeat(100)) > 900); assert(tokens('你好世界'.repeat(100)) >= 400); assert(tokens('Привет, мир. '.repeat(100)) > 400); });
await check('Anthropic is asked in its own way, with no more than the model may write; its thoughts are not taken for the answer, and every other end but the good one is said', async () => {
  const lines = (...all) => all.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), text = (t) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: t } }), end = (stop_reason) => ({ type: 'message_delta', delta: { stop_reason } }), thought = { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Hm' } }; let sent = null;
  const ask = (body, { code = 200, most = null } = {}) => { const heard = []; return claude({ base: 'https://api.anthropic.com/v1', model: 'claude-x', key: 'k', most, call: async (u, o) => { sent = { u, headers: o.headers, body: JSON.parse(o.body) }; return new Response(body, { status: code }); } })({ ...user('Hello'), onText: (t) => heard.push(t) }).then((r) => [r.text, heard.join('|')]); };
  assert.deepEqual(await ask(lines({ type: 'message_start', message: {} }, thought, { type: 'ping' }, text('Fi'), text('ne.'), end('end_turn'), { type: 'message_stop' }), { most: 128_000 }), ['Fine.', 'Fi|ne.']); assert.equal(sent.u, 'https://api.anthropic.com/v1/messages'); assert.deepEqual([sent.headers['x-api-key'], sent.headers.authorization, sent.headers['anthropic-dangerous-direct-browser-access']], ['k', undefined, 'true']); assert.deepEqual([sent.body.max_tokens, sent.body.stream, sent.body.system[0].text, sent.body.system[0].cache_control.type, sent.body.messages], [64_000, true, 'S', 'ephemeral', [{ role: 'user', content: 'Hello' }]]); assert(!('temperature' in sent.body) && !('thinking' in sent.body), 'nothing that newer models refuse'); await ask(lines(text('x'), end('end_turn')), { most: 8192 }); assert.equal(sent.body.max_tokens, 8192);
  await assert.rejects(ask(lines(text('Fi'))), /cut off/); await assert.rejects(ask(lines(text('Fi'), end('max_tokens'))), /reached the most/); await assert.rejects(ask(lines(text('Fi'), end('tool_use'))), /stopped before the end/); await assert.rejects(ask(lines(text('Fi'), end('refusal'))), /will not do this/); await assert.rejects(ask(lines(text('Fi'), { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })), /Overloaded/); await assert.rejects(ask(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'prompt is too long' } }), { code: 400 }), /answered 400: prompt is too long/);
  assert(isClaude('https://api.anthropic.com/v1') && !isClaude('https://api.anthropic.com.example.org/v1') && !isClaude('https://example.org/api.anthropic.com/'), 'its way is kept for its own address');
});
await check('what a model thinks before it writes is heard apart from its answer, from every kind of server that tells', async () => {
  const hear = async (think) => { const thoughts = [], { text } = await think({ ...user('Hello'), onThought: (t) => thoughts.push(t) }); return [thoughts.join(''), text]; }, sse = (...all) => async () => new Response(all.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')), base = 'https://example.org/v1', end = { choices: [{ delta: {}, finish_reason: 'stop' }] };
  for (const field of ['reasoning_content', 'reasoning']) assert.deepEqual(await hear(chat({ base, model: 'M', call: sse({ choices: [{ delta: { [field]: 'Hm, ' } }] }, { choices: [{ delta: { [field]: 'yes.' } }] }, { choices: [{ delta: { content: 'Fine.' } }] }, end) })), ['Hm, yes.', 'Fine.'], field);
  const s = await fakeModel([[/./, { thinks: 'Hm.', says: 'Fine.' }]], { ollama: [{ name: 'M' }] }); assert.deepEqual(await hear(ollama({ root: s.url.slice(0, -3), model: 'M' })), ['Hm.', 'Fine.']); s.close();
  const bodies = [], block = (type, more) => ({ type: 'content_block_delta', delta: { type, ...more } }), anthropic = (thinks, refuses = false) => claude({ base, model: 'M', thinks, call: async (u, o) => { bodies.push(JSON.parse(o.body)); return refuses && bodies.at(-1).thinking ? new Response('{"error":{"message":"thinking is not supported"}}', { status: 400 }) : sse(block('thinking_delta', { thinking: 'Hm.' }), block('signature_delta', { signature: 'x' }), block('text_delta', { text: 'Fine.' }), { type: 'message_delta', delta: { stop_reason: 'end_turn' } })(); } });
  assert.deepEqual(await hear(anthropic(true)), ['Hm.', 'Fine.']); assert.deepEqual(bodies.at(-1).thinking, { type: 'adaptive', display: 'summarized' }); await hear(anthropic(false)); assert(!('thinking' in bodies.at(-1)), 'one that would not think by itself is not made to'); const n = bodies.length; assert.deepEqual(await hear(anthropic(true, true)), ['Hm.', 'Fine.']); assert.deepEqual(bodies.slice(n).map((b) => 'thinking' in b), [true, false], 'and one that refuses is asked without');
});
await check('the list of a provider: what writes text, the newest first; a wrong key is said to be wrong, also where the list is open to everybody', async () => {
  const all = [{ id: 'old', created: 1 }, { id: 'new', created: 9 }, { id: 'text-embedding-3', created: 10 }, { id: 'gpt-image-2', created: 11 }, { id: 'sees', created: 5, architecture: { output_modalities: ['text'] } }, { id: 'draws', created: 12, architecture: { output_modalities: ['image'] } }]; assert.deepEqual(rowsOf({ data: all }).map((m) => m.id), ['new', 'sees', 'old']); assert.deepEqual(rowsOf([{ id: 'a' }, { id: 'b' }]).map((m) => m.id), ['a', 'b'], 'without dates the order of the list stays'); assert.deepEqual(rowsOf({ data: [{ id: 'x', created_at: '2026-01-01T00:00:00Z' }, { id: 'y', created_at: '2026-12-01T00:00:00Z' }] }).map((m) => m.id), ['y', 'x']); assert.deepEqual(rowsOf(null), []);
  const open = (good) => async (u, o) => (u.endsWith('/key') ? new Response('{}', { status: o.headers.authorization === `Bearer ${good}` ? 200 : 401 }) : new Response(JSON.stringify({ data: [{ id: 'm/one', name: 'One', created: 3 }, { id: 'openrouter/free', name: 'Free', created: 1 }] }))), base = 'https://openrouter.ai/api/v1'; assert.deepEqual(await offered({ base, key: 'good', call: open('good') }), [{ id: 'openrouter/free', name: 'Free' }, { id: 'm/one', name: 'One' }]); await assert.rejects(offered({ base, key: 'bad', call: open('good') }), /OpenRouter does not take that key/);
  await assert.rejects(offered({ base: 'https://api.x.ai/v1', key: 'bad', call: async () => new Response('{}', { status: 400 }) }), /xAI does not take that key/); await assert.rejects(offered({ base: 'https://api.x.ai/v1', key: 'k', call: async () => new Response('{}', { status: 503 }) }), /answered 503/); await assert.rejects(offered({ base: 'https://api.x.ai/v1', key: 'k', call: async () => { throw TypeError('Failed to fetch'); } }), /xAI does not answer/); await assert.rejects(offered({ base: 'https://api.x.ai/v1', key: 'k', call: async () => new Response('{"data":[]}') }), /no model for this key/);
});
own.close(); plain.close(); done();
