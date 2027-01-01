// What somebody meets who opens the page from the web and has nothing else: no search through their computer, words that are true for them, and a model
// with a sign-in or a key. The providers are stand-ins that speak as the real ones do; Chrome takes the page for one from the internet.
import assert from 'node:assert/strict'; import { createHash } from 'node:crypto'; import http from 'node:http'; import https from 'node:https'; import fs from 'node:fs';
import { until } from './chrome.mjs'; import { check, done } from './check.mjs'; import { cert, flagsFor, host, key } from './web-host.mjs'; import { html, LIST, local, visit, watched } from './visit.mjs';
const only = process.argv.slice(2), jobs = [], test = (what, run) => jobs.push([what, run]), b64url = (x) => createHash('sha256').update(x).digest('base64url');
const press = (x, text) => x.p.run((t) => { const b = [...document.querySelectorAll('#sheet button')].find((b) => b.textContent === t); if (!b) throw Error(`no button “${t}”`); b.click(); }, text);
const model = (x) => x.p.run(() => document.querySelector('#sheet [data-part=model]').innerText), panel = (x) => x.p.run(() => app.canvas.panel('model')), says = (x) => x.p.inside('Bar', () => (document.querySelector('#says').hidden ? '' : document.querySelector('#says').innerText.trim()));
const TOOL = html('Shopping | 360x420', LIST());
/** OpenRouter, Anthropic and OpenAI behind one door, as far as the page uses them. */
async function providers() {
  const seen = { codes: new Map(), asked: [] }, s = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, async (q, r) => {
    const at = q.headers.host.split(':')[0], u = new URL(q.url, 'https://' + at), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': q.headers['access-control-request-headers'] ?? '*' }, json = (x, code = 200) => { r.writeHead(code, { 'content-type': 'application/json', ...cors }); r.end(JSON.stringify(x)); }; if (q.method === 'OPTIONS') { r.writeHead(204, cors); return r.end(); }
    let body = ''; for await (const d of q) body += d; const m = body ? JSON.parse(body) : null, stream = (lines) => { r.writeHead(200, { 'content-type': 'text/event-stream', ...cors }); r.end(lines.map((l) => (typeof l === 'string' ? `data: ${l}\n\n` : `${l.type ? `event: ${l.type}\n` : ''}data: ${JSON.stringify(l)}\n\n`)).join('')); };
    if (at === 'openrouter.ai') {
      if (u.pathname === '/auth') { const p = u.searchParams, code = 'code-' + seen.codes.size; seen.codes.set(code, p.get('code_challenge')); seen.auth = Object.fromEntries(p); const back = new URL(p.get('callback_url')); if (seen.no) back.searchParams.set('error', 'access_denied'); else { back.searchParams.set('code', code); back.searchParams.set('state', seen.state ?? p.get('state')); } r.writeHead(302, { location: back.href }); return r.end(); }
      if (u.pathname === '/api/v1/auth/keys') { const half = seen.codes.get(m.code); seen.codes.delete(m.code); return half && half === b64url(m.code_verifier) && m.code_challenge_method === 'S256' ? json({ key: 'or-key' }) : json({ error: { message: 'Invalid code', code: 400 } }, 400); }
      if (u.pathname === '/api/v1/models') return json({ data: [{ id: 'maker/new', name: 'Maker: New', created: 30, context_length: 200_000, architecture: { output_modalities: ['text'] } }, { id: 'maker/old', name: 'Maker: Old', created: 10, architecture: { output_modalities: ['text'] } }, { id: 'maker/pictures', name: 'Maker: Pictures', created: 40, architecture: { output_modalities: ['image'] } }, { id: 'openrouter/free', name: 'Free Models Router', created: 5, context_length: 200_000, architecture: { output_modalities: ['text'] } }] });
      if (q.headers.authorization !== 'Bearer or-key') return json({ error: { message: 'User not found.', code: 401 } }, 401); if (u.pathname === '/api/v1/key') return json({ data: { label: 'x' } });
      seen.asked.push({ at, model: m.model });
      if (seen.pause) {
        const delta = (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
        r.writeHead(200, { 'content-type': 'text/event-stream', ...cors });
        r.write(delta(TOOL.slice(0, 200)));
        await seen.pause(m.messages.at(-1).content);
        return r.end(delta(TOOL.slice(200)) + 'data: [DONE]\n\n');
      }
      return stream([{ choices: [{ delta: { content: TOOL } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }, '[DONE]']);
    }
    if (at === 'api.deepseek.com') {
      if (q.headers.authorization !== 'Bearer ds-key') return json({}, 401);
      if (u.pathname === '/v1/models') return json({ data: [{ id: 'deepseek-v4-pro' }, { id: 'deepseek-flash' }] });
      seen.asked.push(m);
      return stream([{ choices: [{ delta: { content: TOOL }, finish_reason: 'stop' }] }, '[DONE]']);
    }
    if (at === 'api.anthropic.com') {
      if (q.headers['anthropic-dangerous-direct-browser-access'] !== 'true' || !q.headers['anthropic-version']) return json({ type: 'error', error: { type: 'authentication_error', message: 'CORS requests must set the header' } }, 401); if (q.headers['x-api-key'] !== 'an-key') return json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401);
      if (u.pathname === '/v1/models') return json({ data: [{ type: 'model', id: 'claude-new', display_name: 'Claude New', created_at: '2026-12-01T00:00:00Z', max_input_tokens: 1_000_000, max_tokens: 128_000 }, { type: 'model', id: 'claude-small', display_name: 'Claude Small', created_at: '2026-01-01T00:00:00Z', max_input_tokens: 200_000, max_tokens: 32_000 }], has_more: false });
      seen.asked.push({ at, model: m.model, max: m.max_tokens, system: m.system, roles: m.messages.map((x) => x.role) }); return stream([{ type: 'message_start', message: { id: 'x' } }, { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'x' } }, { type: 'content_block_stop', index: 0 }, { type: 'ping' }, { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: TOOL.slice(0, 200) } }, { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: TOOL.slice(200) } }, { type: 'content_block_stop', index: 1 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 9 } }, { type: 'message_stop' }]);
    }
    json({ error: 'nobody here' }, 404);
  }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); return { seen, port: s.address().port, stop: () => new Promise((ok) => { s.closeAllConnections(); s.close(ok); }) };
}
/** A page from the internet, on a computer where something listens on `doors`: [[port, where it really is]]. */
async function guest(name, { doors = [], at = null, hash = '', ...more } = {}) {
  const web = await host({ bare: false }), port = new URL(web.url).port, x = await visit(name, { url: web.url + hash, before: watched, flags: flagsFor([...['openrouter.ai', 'api.anthropic.com', 'api.deepseek.com'].map((h) => (at ? `MAP ${h}:443 127.0.0.1:${at.port}` : null)), ...[11434, 1234, 8080, 8000, 1337].map((p) => `MAP 127.0.0.1:${p} ${doors.find(([d]) => d === p)?.[1] ?? '~NOTFOUND'}`)], [`--ip-address-space-overrides=${[port, at?.port].filter(Boolean).map((p) => `127.0.0.1:${p}=public`)}`]), ...more });
  return Object.assign(x, { web, went: () => local(x), allow: (setting) => x.c.send('Browser.setPermission', { permission: { name: 'loopback-network' }, setting, origin: new URL(web.url).origin }), leave: async () => { await x.end(); await web.stop(); } });
}

test('opening it touches nothing on the visitor’s computer, and no permission is asked for', async () => {
  const x = await guest('quiet'); assert.equal(await x.p.run(() => isSecureContext && location.protocol), 'https:'); await panel(x); await x.p.run(() => new Promise((ok) => setTimeout(ok, 1200))); assert.deepEqual(await x.went(), []); assert.equal(await x.p.run(async () => (await navigator.permissions.query({ name: 'loopback-network' })).state), 'prompt', 'this Chrome takes the page for one from the internet'); await x.leave();
});
test('a newcomer’s first board says what one can do here; that a model is missing is said when one is wanted, in words that fit', async () => {
  const x = await guest('hello'), cards = await x.p.run(() => app.space.state.list('task').map((t) => t.title)); assert(cards.includes('Drag this card to Done') && !cards.some((t) => /Raspberry|every day/.test(t)), cards.join()); assert.equal(await says(x), '', 'nothing lies over the board'); await x.shot('public-first');
  await x.p.click(...(await x.p.find('Bar', 'textarea'))); await until('it is said now', async () => /One of your own needs a model/.test(await says(x))); assert.doesNotMatch(await says(x), /Ollama|this computer/); await x.p.click(...(await x.p.find('Bar', '#stop', 'Choose a model'))); await until('the choice', async () => /Sign in with OpenRouter/.test(await model(x))); await x.shot('public-model'); await x.leave();
});
test('a phone: the first board can be used, and the question for a model fits on the screen', async () => {
  const x = await guest('phone', { width: 390, height: 760 }); await x.shot('public-phone'); await x.p.click(...(await x.p.find('Bar', 'textarea'))); await until('it is said', async () => /One of your own needs a model/.test(await says(x))); const wide = await x.p.inside('Bar', () => document.documentElement.scrollWidth <= innerWidth + 1); assert(wide); await x.shot('public-phone-bar'); await x.p.click(...(await x.p.find('Bar', '#stop', 'Choose a model'))); await until('the choice', async () => /Use a key/.test(await model(x))); await x.shot('public-phone-model'); await x.leave();
});
test('a model on this computer is looked for when the button is pressed, found, and found again next time without a question', async () => {
  const seen = [], s = http.createServer((q, r) => { seen.push(q.url); setTimeout(() => { r.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); r.end(JSON.stringify({ data: [{ id: 'mine-7b' }] })); }, 2200); }); /* a computer that is busy with its model takes its time */ await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const x = await guest('mine', { doors: [[1337, `127.0.0.1:${s.address().port}`]] }); await panel(x); assert.equal(seen.length, 0); await x.allow('granted'); await press(x, 'Look on this computer'); await until('it is found', async () => /mine-7b/.test(await model(x))); await x.p.afresh(); await until('open again', () => x.p.run(() => !!globalThis.app?.models.ready()).catch(() => false)); assert.equal(await x.p.run(() => app.models.first.name), 'mine-7b'); await x.leave(); s.closeAllConnections(); s.close();
});
/** Firefox and Safari: they know what the question is called and answer that they would still have to put it, but they never do. And they do not know how a page says where it wants to go. */
const never = `(${watched})(); { const P = navigator.permissions, { query } = P, R = globalThis.Request; P.query = (x) => (x.name === 'loopback-network' ? Promise.resolve({ state: 'prompt' }) : query.call(P, x)); globalThis.Request = class extends R { constructor(u, o) { super(u, o && Object.fromEntries(Object.keys(o).filter((k) => k !== 'targetAddressSpace').map((k) => [k, o[k]]))); } }; }`;
test('a browser that says for ever that it would have to ask, and never does, has not said no: a model on this computer is found, and found again', async () => {
  const s = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); r.end(JSON.stringify({ data: [{ id: 'mine-7b' }] })); }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const x = await guest('never-asks', { doors: [[1337, `127.0.0.1:${s.address().port}`]], before: `() => { ${never} }` }); await panel(x); await x.allow('granted'); assert.deepEqual(await x.went(), [], 'nothing before it is wanted'); await press(x, 'Look on this computer'); await until('it is found', async () => { const m = await model(x); if (/was not allowed/.test(m)) throw Error(m); return /mine-7b/.test(m); }); await x.p.afresh(); await until('open again', () => x.p.run(() => !!globalThis.app?.models.ready()).catch(() => false)); assert.equal(await x.p.run(() => app.models.first.name), 'mine-7b'); await x.leave(); s.closeAllConnections(); s.close();
});
test('in Safari a page from the web may not look at the computer, and nobody hears of it: so the page says that, and what helps', async () => {
  const x = await guest('safari-looks', { before: `() => { ${never} Object.defineProperty(navigator, 'vendor', { value: 'Apple Computer, Inc.' }); }` }); await panel(x); await press(x, 'Look on this computer'); await until('it says what helps', async () => /Safari lets no page from the web look at this computer\. Open \w+ there and use the window it opens/.test(await model(x)));
  await press(x, 'Continue with ChatGPT'); await press(x, 'Connect this computer'); await until('and that of the program', async () => /Safari lets no page from the web reach this computer\. Open \w+ there, and use the window it opens/.test(await panel(x).then(() => x.p.run(() => document.querySelector('#sheet').innerText)))); assert.match(await x.p.run(() => app.sheet.pair('http://192.168.77.7:1/#pair=' + 'a'.repeat(43)).then(() => 'went', (e) => e.message)), /^Safari lets no page from the web reach a computer like this one\. Open \w+ there, press “Open one”/); await x.leave();
});
test('when it may not look, or something is there that answers no strange page, it says what to do', async () => {
  const s = http.createServer((q, r) => { r.writeHead(q.headers.origin ? 403 : 200); r.end('Ollama is running'); }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const x = await guest('shy', { doors: [[11434, `127.0.0.1:${s.address().port}`]] }); await panel(x); await x.allow('denied'); await press(x, 'Look on this computer'); await until('refused', async () => /was not allowed to look/.test(await model(x))); await x.allow('granted'); await press(x, 'Look on this computer'); await until('Ollama is explained', async () => /Ollama runs on this computer, but answers no page/.test(await model(x))); assert((await model(x)).includes(`OLLAMA_ORIGINS=${new URL(x.web.url).origin}`)); await x.shot('public-shy'); await x.leave(); s.closeAllConnections(); s.close();
});
test('llama.cpp as others start it: one that takes no strange page is explained, one that wants a key says so, and with the key it answers', async () => {
  let strict = true; const s = http.createServer((q, r) => { const cors = strict ? {} : { 'access-control-allow-origin': q.headers.origin ?? '*', 'access-control-allow-headers': '*' }, say = (code, x) => { r.writeHead(code, { 'content-type': 'application/json', ...cors }); r.end(JSON.stringify(x)); }; if (q.method === 'OPTIONS') return say(200, {}); if (strict && q.headers.origin) return say(403, { error: { message: 'Cross-origin request not allowed (see --cors-origins)', code: 403 } }); if (q.headers.authorization !== 'Bearer k') return say(401, { error: { message: 'Invalid API Key', code: 401 } }); return say(200, { data: [{ id: 'mine-30b', meta: { n_ctx: 65536 } }] }); }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const x = await guest('llama', { doors: [[8080, `127.0.0.1:${s.address().port}`]] }), add = async (v) => { await press(x, 'Add one by address'); await x.p.run((v) => { document.querySelector('#sheet input[placeholder^="http://127"]').value = v; }, v); await press(x, 'Add'); }; await panel(x); await x.allow('granted'); await press(x, 'Look on this computer'); await until('what to do', async () => (await model(x)).includes(`If it is llama.cpp, start it with --cors-origins ${new URL(x.web.url).origin}, then look again.`));
  strict = false; await press(x, 'Look on this computer'); await until('the key', async () => /port 8080 on this computer wants a key\. Press “Add one by address” and type 127\.0\.0\.1:8080, a space, and the key/.test(await model(x))); await add('127.0.0.1:8080 wrong'); await until('a wrong one', async () => /port 8080 on this computer does not take that key/.test(await model(x))); await x.p.run(() => app.sheet.choice.show(null)); await add('127.0.0.1:8080 k'); await until('it answers', async () => /mine-30b/.test(await model(x))); await x.leave(); s.closeAllConnections(); s.close();
});
test('one press signs in at OpenRouter; back here a free model answers at once, and what was typed is still there', async () => {
  const at = await providers(), x = await guest('signin', { at }); await x.p.click(...(await x.p.find('Bar', 'textarea'))); await x.p.type('A shopping list'); await until('the draft is kept', () => x.p.run(() => Object.values(app.canvas.mine.kept).some((k) => k?.draft === 'A shopping list'))); await x.p.run(() => app.canvas.saveNow()); const was = await x.p.run(() => app.address);
  await panel(x); await press(x, 'Sign in with OpenRouter'); await until('back, with a model', () => x.p.run(() => globalThis.app?.models.first?.name === 'Free Models Router').catch(() => false), 20_000); assert.equal(await x.p.run(() => app.address), was, 'the same canvas'); assert.equal(await x.p.run(() => location.search), '', 'the address bar has forgotten the code'); assert.deepEqual([at.seen.auth.callback_url, at.seen.auth.code_challenge_method, at.seen.auth.expiration], [x.web.url, 'S256', '90-days']);
  await until('the others are offered', async () => /“Free Models Router” answers now\. OpenRouter has 2 more/.test(await model(x))); assert.deepEqual(await x.p.run(() => [...document.querySelectorAll('#sheet [data-part=model] select[aria-label="Model"] option')].map((o) => o.textContent)), ['Maker: New', 'Maker: Old'], 'the newest first, and none that only draws'); await x.shot('public-signed-in'); await x.p.run(() => app.sheet.toggle(false));
  assert.equal(await x.p.inside('Bar', () => document.querySelector('textarea').value), 'A shopping list'); await x.p.click(...(await x.p.find('Bar', 'textarea'))); await x.p.key('Enter'); await x.idle(); const w = await x.last(); assert(w.ok, w.says); assert.equal(at.seen.asked[0].model, 'openrouter/free'); assert((await x.piece('Shopping'))?.id); assert(!JSON.stringify(x.web.asked).includes('or-key')); await x.leave(); await at.stop();
});
test('one press signs in without replacing a local-only choice or offering to lend a provider', async () => {
  const at = await providers(), x = await guest('local-signin', { at });
  try {
    await x.p.run(() => app.models.policy({ localOnly: true })); await panel(x); await press(x, 'Sign in with OpenRouter');
    await until('saved the provider', () => x.p.run(() => !!globalThis.app?.models.all.length && /Free Models Router/.test(document.querySelector('#sheet')?.innerText)).catch(() => false), 20_000);
    assert.deepEqual(await x.p.run(() => [app.models.ready(), app.models.chosen, app.sheet.loans.own.routes.size]), [false, null, 0]);
    assert.doesNotMatch(await model(x), /answers now/); assert.equal(at.seen.asked.length, 0);
  } finally { await x.leave(); await at.stop(); }
});
test('refreshing the web page mid-stream keeps one press, one whole linked request and one publication', async () => {
  const text = `Make a shopping list. ${'Include the quantity. '.repeat(70)}End with a total 🎯`;
  const at = await providers(), x = await guest('stream', { at, hash: '#make=' + encodeURIComponent(text) }), { p } = x;
  let finish, asked;
  at.seen.pause = (content) => new Promise((ok) => { asked = content; finish = ok; });
  try {
    await panel(x); await press(x, 'Sign in with OpenRouter');
    await until('signed in', () => p.run(() => globalThis.app?.models.ready() && !!navigator.serviceWorker.controller && !!app.canvas.bar).catch(() => false), 20_000);
    await p.run(() => app.sheet.toggle(false));
    assert.equal(await p.inside('Bar', () => document.querySelector('textarea').value), text);
    assert.equal(at.seen.asked.length, 0);
    await p.inside('Bar', () => document.querySelector('form').requestSubmit());
    const started = () => p.run(() => { const w = globalThis.app?.canvas.works[0]; return w?.on && w.words > 0 && w.id; }).catch(() => false);
    const id = await until('the first lines', started, 15_000);
    assert(asked.endsWith(text));
    const saved = await p.run((id) => sessionStorage.getItem(`making:${app.address}:${id}`), id);
    assert(JSON.parse(saved).handle.call); assert.doesNotMatch(saved, /or-key|Include the quantity/);
    await p.afresh(); assert.equal(await until('the same lines after refresh', started, 20_000), id);
    finish(); await x.idle(); assert.equal((await x.last()).ok, true);
    assert.equal(at.seen.asked.length, 1); assert.match((await x.piece('Shopping')).code, /form\.onsubmit/);
    assert.deepEqual(await p.run((id) => [app.space.history.order().filter((e) => e.v?.['_said:' + id]).length, sessionStorage.getItem(`making:${app.address}:${id}`)], id), [1, null]);
  } finally { finish?.(); await x.leave(); await at.stop(); }
});
test('whoever presses Make first and signs in then finds it being made when they come back', async () => {
  const at = await providers(), x = await guest('goes-on', { at }), opened = (which) => until(which, () => x.p.run((w) => !!globalThis.app && (w === 'another' ? app.address !== localStorage.first : app.address === localStorage.first) && app.canvas.frames.size >= 4 && !document.querySelector('#welcome'), which).catch(() => false), 15_000);
  await x.p.run(() => { localStorage.first = app.address; app.sheet.create(); }); await opened('another'); const later = await x.p.run(async () => { const { address } = app; app.sheet.open((await app.sheet.spaces.get(localStorage.first)).link); return address; }); await opened('the first'); await x.p.run((other) => app.sheet.spaces.update(other, (r) => ({ ...r, at: Date.now() + 60_000 })), later); // as if it had been opened in another tab since
  await x.p.click(...(await x.p.find('Bar', 'textarea'))); await x.p.type('A shopping list'); await x.p.key('Enter');
  // Board is now a suggestion, not a substitute for the requested model turn.
  await until('the request is waiting', () => x.p.inside('Bar', () => /This waits for a model\. Board is ready to use\./.test(document.querySelector('#says').innerText)));
  assert(await x.p.run(() => document.querySelector('#sheet').hidden));
  await x.still(); // The bar grows when the starter and the pending request appear.
  await x.p.click(...await x.p.find('Bar', '#stop', 'Choose a model'));
  await until('where to choose a model', () => x.p.run(() => !document.querySelector('#sheet').hidden)); assert.match(await says(x), /This waits for a model/); await x.shot('public-goes-on');
  await press(x, 'Sign in with OpenRouter'); await until('back, and it is made', () => x.p.run(() => app.canvas.pieces().some((p) => p.name === 'Shopping')).catch(() => false), 25_000); assert.equal(await x.p.run(() => app.address === localStorage.first), true, 'in the canvas they were in'); assert.equal(await x.p.inside('Bar', () => document.querySelector('textarea').value), ''); assert.deepEqual(await x.p.run(() => [document.querySelector('#sheet').hidden, /You are signed in\. “Free Models Router” answers now/.test(document.querySelector('#cards').innerText)]), [true, true]); await x.shot('public-made');
  await x.p.afresh(); await until('open again', () => x.p.run(() => !!globalThis.app?.models.ready() && app.canvas.frames.size >= 6).catch(() => false), 15_000); await new Promise((r) => setTimeout(r, 500)); assert.equal(await x.p.run(() => app.canvas.works.length), 0, 'and it is made once'); assert.equal(at.seen.asked.length, 1); await x.leave(); await at.stop();
});
test('a sign-in that did not begin here is not taken, and neither is a refusal', async () => {
  const at = await providers(), x = await guest('forged', { at }), note = (re) => until(String(re), () => x.p.run((s) => !globalThis.old && !!globalThis.app && new RegExp(s).test(document.querySelector('#cards')?.innerText ?? ''), re.source).catch(() => false), 15_000), go = async () => { await panel(x); await x.p.run(() => { globalThis.old = true; }); await press(x, 'Sign in with OpenRouter'); }; at.seen.codes.set('stolen', 'x'); await x.p.run(() => { globalThis.old = true; }); await x.p.send('Page.navigate', { url: x.web.url + '?code=stolen&state=x' }); await note(/did not begin here/); assert.equal(await x.p.run(() => location.search), '');
  at.seen.state = 'another'; await go(); await note(/did not begin here/); at.seen.no = true; await go(); await note(/You were not signed in/); assert.equal(await x.p.run(() => app.models.ready()), false); await x.leave(); await at.stop();
});
test('DeepSeek with a key: one compact row, per-model slider, Max in the request and one Forget', async () => {
  const at = await providers(), x = await guest('deepseek', { at, width: 320, height: 740 }), { p } = x;
  try {
    await panel(x); await press(x, 'Use a key');
    await p.run(() => {
      const pick = document.querySelector('#sheet select[aria-label=Provider]'); pick.value = 'https://api.deepseek.com/v1'; pick.onchange();
      document.querySelector('#sheet input[type=password]').value = 'ds-key';
    });
    await press(x, 'Go on'); await until('both choices', async () => /Flash/.test(await model(x)) && /Pro/.test(await model(x)));
    await press(x, 'Flash');
    await until('Flash selected', () => p.run(() => document.querySelector('.deepseek :checked')?.ariaLabel === 'DeepSeek Flash'));
    assert.deepEqual(await p.run(async () => {
      const section = document.querySelector('#sheet [data-part=model]'), row = section.querySelector('.deepseek');
      section.scrollIntoView({ block: 'start' });
      return [(await app.sheet.choice.saved()).length, row.querySelectorAll('label').length, row.scrollWidth <= row.clientWidth, !!section.querySelector('select'), app.sheet.loans.own.routes.size];
    }), [1, 2, true, false, 1]);
    await p.click(...await p.run(() => { const b = document.querySelector('.deepseek label:last-child').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }));
    await until('Pro selected', () => p.run(() => app.models.first.id.endsWith('|deepseek-v4-pro')));
    assert.doesNotMatch(await model(x), /now DeepSeek Flash/);
    await p.run(() => document.querySelector('.effort input').focus()); await p.key('End');
    await until('Max', () => p.run(() => app.models.effort() === 'max' && document.querySelector('.effort input').ariaValueText === 'Max'));
    await p.afresh(); await until('saved Pro at Max', () => p.run(() => globalThis.app?.models.first?.id.endsWith('|deepseek-v4-pro') && app.models.effort() === 'max').catch(() => false));
    await x.made('A shopping list');
    assert.equal(at.seen.asked.length, 1); const [body] = at.seen.asked;
    assert.deepEqual([body.model, body.thinking, body.reasoning_effort], ['deepseek-v4-pro', { type: 'enabled' }, 'max']);
    await panel(x); await p.run(() => document.querySelector('.deepseek label').click());
    await until('Flash still uses Auto', () => p.run(() => app.models.first.id.endsWith('|deepseek-flash') && app.models.effort() === 'auto'));
    // The saved addresses arrive asynchronously after the new selection is drawn.
    await until('one Forget for both models', () => p.run(() => document.querySelectorAll('.deepseek .plain').length === 1));
    await p.run(() => document.querySelector('.deepseek .plain').click());
    await until('both gone', () => p.run(async () => !app.models.all.length && !(await app.sheet.choice.saved()).length));
    assert.deepEqual(await p.run(async () => {
      const { choice } = app.sheet, base = 'https://api.deepseek.com/v1';
      const flash = { base, key: 'ds-key', model: 'deepseek-flash' }, pro = { base, key: 'other-key', model: 'deepseek-v4-pro' };
      await app.sheet.kv.set('servers', [flash, pro]); await app.models.serversChanged();
      await app.models.choose(`url:${base}|${pro.model}`); await choice.forget(pro);
      return [app.models.ready(), app.models.all.map((m) => m.name)];
    }), [false, ['deepseek-flash']], 'forgetting an independent Pro key never silently charges the Flash key');
  } finally { await x.leave(); await at.stop(); }
});
test('a provider with a key: a wrong one is said to be wrong, the newest model comes first, a tool is made, and the key can be forgotten', async () => {
  const at = await providers(), x = await guest('key', { at }); await panel(x); await press(x, 'Use a key'); const give = (k) => x.p.run((k) => { const p = document.querySelector('#sheet [data-part=model]'), s = p.querySelector('select'); s.value = 'https://api.anthropic.com/v1'; s.onchange(); p.querySelector('input[type=password]').value = k; [...p.querySelectorAll('button')].find((b) => b.textContent === 'Go on').click(); }, k);
  await give('wrong'); await until('it is refused', async () => /Anthropic does not take that key/.test(await model(x))); await x.shot('public-key'); await give('an-key'); await until('its models', () => x.p.run(() => document.querySelector('#sheet [data-part=model] select')?.value === 'claude-new')); await x.p.run(() => { document.querySelector('#sheet [data-part=model] select').value = 'claude-small'; }); await press(x, 'Use it'); await until('it is chosen', () => x.p.run(() => app.models.picked?.name === 'Claude Small')); assert.match(await model(x), /Claude Small\s+Anthropic/); await x.p.run(() => app.sheet.toggle(false));
  await x.made('A shopping list'); const { max, system, roles } = at.seen.asked[0]; assert.equal(max, 32_000, 'no more than this model may write'); assert.equal(system[0].cache_control.type, 'ephemeral'); assert.deepEqual(roles, ['user']); assert((await x.piece('Shopping'))?.id);
  await panel(x); await until('it can be forgotten', () => x.p.run(() => !!document.querySelector('#sheet .pick button'))); await x.p.run(() => document.querySelector('#sheet .pick button').click()); await until('it is gone', () => x.p.run(() => !app.models.ready())); assert.equal(await x.p.run(async () => new Promise((ok) => { const r = indexedDB.open('canvases'); r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').getAll(); g.onsuccess = () => ok(JSON.stringify(g.result).includes('an-key')); }; })), false, 'and so is the key'); await x.leave(); await at.stop();
});
await Promise.all([0, 1].map(async (n) => { for (const [what, run] of jobs.filter(([what], i) => i % 2 === n && (!only.length || only.some((o) => what.includes(o))))) await check(what, run, 60_000); })); done();
