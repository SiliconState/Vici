// Signing in with ChatGPT: what is asked of OpenAI and how, that the plan answers its owner and nobody else, and what the person sees. A stand-in plays OpenAI, strictly.
import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { newKey } from '../src/core/crypto.mjs'; import { newSpace } from '../src/core/invite.mjs'; import { holder } from '../src/core/links.mjs'; import { handOver } from '../src/core/pair.mjs'; import { Space } from '../src/core/space.mjs';
import { machines, Models } from '../src/models/models.mjs'; import { Plans } from '../src/models/plan.mjs'; import { Plan } from '../src/home/plan.mjs'; import { dext } from '../src/home/lend.mjs'; import { lenders } from '../src/models/lend.mjs'; import { NAME } from '../src/name.mjs'; import { waiting } from '../src/core/jobs.mjs';
import { check, done, freePort } from './check.mjs'; import { sleep, until } from './chrome.mjs'; import { fakeOpenAI } from './fake-openai.mjs';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-test-')); process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true })); let n = 0;
const parts = {}, ANA = 'A'.repeat(43), BO = 'B'.repeat(43), talk = (content, more = {}) => ({ system: 'Be brief.', messages: [{ role: 'user', content }], ...more });
/** The program's part alone, with a clock-tight copy of what OpenAI does. */
const plan = async (o = {}) => { const ai = await fakeOpenAI(o), file = path.join(tmp, `p${++n}`, 'chatgpt.json'), told = [], p = new Plan({ file, port: () => 4747, at: ai.at, told: (w) => told.push(w) }); return { ai, p, file, told, again: () => new Plan({ file, port: () => 4747, at: ai.at }), kept: () => fs.readFileSync(file, 'utf8') }; };
const sign = async ({ ai, p }, who = ANA, how) => p.finish(new URL(await ai.goes(await p.begin(who, how))).searchParams);
const why = (run) => run.then(() => null, (e) => e);

parts.openai = async () => {
  await check('it signs in as OpenAI asks for it, and keeps what it gets in a file of one’s own', async () => {
    const x = await plan({ answer: 'Hello there.' }); const r = await sign(x, ANA, { back: 'http://localhost:4747/#x' }); assert.deepEqual(r, { who: ANA, back: 'http://localhost:4747/#x', wrong: null });
    const [b] = x.ai.begun; assert.equal(b.client_id, 'dynamic_agent_client'); assert.equal(b.agent_name_hint, NAME); assert.equal(b.redirect_uri, 'http://127.0.0.1:4747/auth/callback'); assert.equal(b.prompt, undefined);
    const h = x.p.how(ANA); assert.equal(h.on, true); assert.equal(h.account, 'ana@example.com'); assert.equal(h.seen, false); assert.deepEqual(h.models.map((m) => m.name), ['GPT-ONE', 'GPT-TWO'], 'and no hidden one'); if (process.platform !== 'win32') assert.equal(fs.statSync(x.file).mode & 0o777, 0o600);
    const got = [], [one] = x.p.routes(); assert.equal(one.only, ANA); assert.equal(one.free, false); assert.deepEqual(await one.think(talk('Hi', { onText: (t) => got.push(t) })), { text: 'Hello there.' }); assert.equal(got.join(''), 'Hello there.');
    const [q] = x.ai.asked; assert.equal(q.model, 'gpt-one'); assert.equal(q.instructions, 'Be brief.'); assert.deepEqual(q.input, [{ role: 'user', content: 'Hi' }]); const later = x.again(); assert.equal(later.how(ANA).on, true); assert.equal((await later.routes()[0].think(talk('Again'))).text, 'Hello there.'); x.ai.close(); });
  await check('a token that has run out is replaced once, however many ask at that moment', async () => {
    const x = await plan({ answer: 'Yes.' }); x.ai.does.life = 1; await sign(x); x.ai.does.life = 3600; const before = x.ai.tokens.length; const all = await Promise.all(Array.from({ length: 10 }, (_, i) => x.p.routes()[0].think(talk(`Question ${i}`)))); assert(all.every((a) => a.text === 'Yes.')); assert.equal(x.ai.tokens.length - before, 1);
    const again = x.again(); assert.equal((await again.routes()[0].think(talk('And after starting again'))).text, 'Yes.'); assert.equal(x.ai.tokens.length - before, 1, 'the new one was written down'); x.ai.close(); });
  await check('a token that is refused before its time is replaced too, and one that cannot be is the end', async () => {
    const x = await plan({ answer: 'Yes.' }); await sign(x); x.ai.good.clear(); assert.equal((await x.p.routes()[0].think(talk('Hi'))).text, 'Yes.'); x.ai.good.clear(); x.ai.refresh.clear(); const [r] = x.p.routes(), e = await why(r.think(talk('Hi'))); assert.equal(e.why, 'ended'); assert.match(e.message, /has ended/); assert.equal(x.told.at(-1), ANA);
    const h = x.p.how(ANA); assert.equal(h.on, false); assert.equal(h.ended, true); assert.equal(h.known, true); assert.deepEqual(x.p.routes(), []); const m = x.ai.asked.length; assert.equal((await why(r.think(talk('Hi')))).why, 'ended'); assert.equal(x.ai.asked.length, m);
    assert.equal((await sign(x)).wrong, null); const b = x.ai.begun.at(-1); assert.notEqual(b.client_id, 'dynamic_agent_client'); assert.equal(b.login_hint, 'ana@example.com'); assert.equal(b.agent_name_hint, undefined); assert.equal(b.ext_agent_host_id, x.ai.begun[0].ext_agent_host_id); assert.equal(x.p.how(ANA).on, true); x.ai.close(); });
  await check('whoever says no there is told so here, and is asked again the next time', async () => {
    const x = await plan(); x.ai.does.no = true; const r = await sign(x); assert.match(r.wrong, /was not allowed to use your ChatGPT plan/); assert.equal(x.p.how(ANA).on, false); assert.match(x.p.how(ANA).wrong, /not allowed/); x.ai.does.no = false; x.ai.does.scope = 'openid profile email'; assert.match((await sign(x)).wrong, /not allowed/); assert.equal(x.ai.revoked.length, 1, 'what was opened is closed again'); assert(!/"access"|"refresh"/.test(x.kept()));
    x.ai.does.scope = undefined; assert.equal((await sign(x)).wrong, null); assert.equal(x.ai.begun.at(-1).prompt, 'consent'); assert.equal(x.p.how(ANA).wrong, null); x.ai.does.scope = 'openid'; await sign(x, ANA, { other: true }); assert.equal(x.p.how(ANA).on, true, 'a no to another account does not end the one that works'); x.ai.close(); });
  await check('nothing is believed that OpenAI did not sign for this very sign-in', async () => {
    const x = await plan(); for (const does of [{ nonce: 'another' }, { sign: 'wrong' }]) { x.ai.does = does; const r = await sign(x); assert(r.wrong && !/Spindle/.test(r.wrong), r.wrong); assert.equal(x.p.how(ANA).on, false); assert(!/"access"/.test(x.kept())); } assert.equal(x.ai.revoked.length, 2); x.ai.does = {};
    assert.equal(await x.p.finish(new URLSearchParams({ code: 'x', state: 'made up' })), null); const back = new URL(await x.ai.goes(await x.p.begin(ANA))).searchParams; assert.equal((await x.p.finish(back)).wrong, null); assert.equal(await x.p.finish(back), null, 'and not twice'); x.ai.close(); });
  await check('at its limit it says so, and leaves OpenAI alone for a while', async () => {
    for (const limit of ['first', 'later']) { const x = await plan({ answer: 'Half an answer' }); await sign(x); x.ai.does.limit = limit; const [r] = x.p.routes(), e = await why(r.think(talk('Hi'))); assert.equal(e.why, 'limit'); assert.match(e.message, /reached a limit/); const m = x.ai.asked.length; assert.equal((await why(r.think(talk('Hi')))).why, 'limit'); assert.equal(x.ai.asked.length, m); x.ai.close(); } });
  await check('half an answer is never passed on as a whole one', async () => { const x = await plan({ answer: 'x'.repeat(900) }); await sign(x); const [r] = x.p.routes(); x.ai.does.cut = true; assert.match((await why(r.think(talk('Hi')))).message, /cut off/); x.ai.does = { short: true }; assert.match((await why(r.think(talk('Hi')))).message, /still not whole/); x.ai.does = { slow: 200 }; const stop = new AbortController(); setTimeout(() => stop.abort(), 100); assert(await why(r.think(talk('Hi', { signal: stop.signal })))); x.ai.close(); });
  await check('signing out ends it at OpenAI as well, and says when they did not confirm it', async () => {
    const x = await plan(); await sign(x); assert.equal(await x.p.out(ANA), true); assert.equal(x.ai.revoked.length, 1); assert(!/"access"|"refresh"|"secret"/.test(x.kept())); const h = x.p.how(ANA); assert.equal(h.on, false); assert.equal(h.known, true); assert.equal(h.ended, false); await sign(x); x.ai.does.down = true; assert.equal(await x.p.out(ANA), false); assert(!/"access"|"refresh"|"secret"/.test(x.kept())); x.ai.close(); });
  await check('another account takes the place of the first, whose sign-in is ended; two people each have their own', async () => {
    const x = await plan(); await sign(x); x.ai.does = { sub: 'user-2', email: 'work@example.com' }; assert.match((await sign(x)).wrong, /another ChatGPT account/); assert.equal((await sign(x, ANA, { other: true })).wrong, null); assert.equal(x.p.how(ANA).account, 'work@example.com'); await until('the first is ended', () => x.ai.revoked.length === 2); x.ai.does = { sub: 'user-3', email: 'bo@example.com' }; await sign(x, BO);
    assert.equal(x.p.how(ANA).account, 'work@example.com'); assert.equal(x.p.how(BO).account, 'bo@example.com'); const all = x.p.routes(); assert.deepEqual([...new Set(all.map((r) => r.only))], [ANA, BO]); assert.equal(new Set(all.map((r) => r.id)).size, 4); await all[2].think(talk('Hi')); assert.equal(x.ai.asked.at(-1).by, 'user-3'); x.ai.close(); });
  await check('signing out while a new token is on its way ends that one too', async () => {
    const x = await plan(); await sign(x); const a = x.p.of(ANA), n = x.ai.tokens.length; a.secret.expires = 0; const asking = x.p.token(a).catch((e) => e.message); await until('it is on its way', () => x.ai.tokens.length > n); assert.equal(await x.p.out(ANA), true); assert.match(await asking, /has ended/); assert.equal(x.ai.refresh.size, 0, 'nothing is left there that could go on'); assert.equal(x.p.how(ANA).on, false); assert(!fs.readFileSync(x.p.file, 'utf8').includes('"refresh"')); x.ai.close(); });
  await check('without a network, or cut off in the middle, it says so in words', async () => {
    const x = await plan(); await sign(x); const [r] = x.p.routes(); x.ai.does = { torn: true }; await assert.rejects(r.think(talk('Hi')), /was cut off in the middle/); x.ai.does = {}; x.ai.close(); await assert.rejects(r.think(talk('Hi')), (e) => /cannot be reached right now/.test(e.message) && e.why === 'later'); });
  await check('a copy of a machine forgets it and is a computer of its own', async () => { const x = await plan(); await sign(x); const copy = x.again(); copy.drop(); assert.equal(copy.how(ANA).known, false); assert.notEqual(copy.kept.host, x.p.kept.host); assert.equal(x.ai.revoked.length, 0); assert.equal(x.p.how(ANA).on, true); x.ai.close(); });
};

// --- the program, with people at it
const person = async (name, link = null) => { const me = { ...(await newKey()), name }, s = await Space.open({ link: link ?? (await newSpace(me, { name: 'Test' })), me }); await s.join(); return s; };
const to = (s, h) => holder(s, `ws://127.0.0.1:${h.port}/`, { wait: 60 }), gpt = async (s) => (await machines(s).routes()).filter((r) => /GPT/.test(r.name));
const home = async (name, ai, o = {}) => (await import('../dist/home.mjs')).start({ port: await freePort(), dir: path.join(tmp, name), models: false, quiet: true, name, site: null, chatgpt: ai.at, ...o });
const give = async (s, h) => { const got = await handOver(h.line, await s.invite({ kind: 'machine', hints: { name: 'Test' } })); await s.set({ ['_canvas:home-' + got.pub.slice(0, 10)]: { name: got.name, urls: got.urls } }, `${got.name} holds this canvas now`); return got; };
const get = (port, url, { host = `127.0.0.1:${port}`, headers = {}, at = '127.0.0.1' } = {}) => new Promise((ok, no) => { const r = http.request({ host: at, port, path: url, headers: { host, ...headers } }, (a) => { let t = ''; a.on('data', (d) => (t += d)); a.on('end', () => ok({ code: a.statusCode, headers: a.headers, text: t })); }); r.on('error', no); r.end(); });
const plans = (s) => new Plans(s, machines(s).think), known = (p) => until('the machine has told how it stands', () => p.all[0]?.how);

parts.machine = async () => {
  const ai = await fakeOpenAI({ answer: 'From the plan.' }), den = await home('Den', ai, { lend: true }), ana = await person('Ana'); await give(ana, den); to(ana, den); const mine = plans(ana); await known(mine); let bo;
  const signIn = async (p, how = {}) => { const x = p.all[0], { url } = await p.ask(x.sid, 'begin', how), back = new URL(await ai.goes(url)); return { back, page: await get(den.port, back.pathname + back.search) }; };
  await check('its owner signs in from their canvas, and then it answers there', async () => {
    assert.equal(mine.in, null); const { page } = await signIn(mine); assert.equal(page.code, 200); assert.match(page.text, /You are signed in/); assert(!/<script/.test(page.text)); assert.match(page.headers['content-security-policy'], /default-src 'none'/); await until('it says so', () => mine.in); assert.equal(mine.in.how.account, 'ana@example.com');
    const all = await mine.routes(); assert.deepEqual(all.map((r) => r.name), ['GPT-ONE', 'GPT-TWO']); assert(all.every((r) => r.only)); assert.equal((await all[0].think(talk('Hi'))).text, 'From the plan.');
    assert(!('reasoning' in ai.asked.at(-1)));
    assert(all[0].efforts.includes('high'));
    await all[0].think(talk('Think longer', { effort: 'high' }));
    assert.deepEqual(ai.asked.at(-1).reasoning, { effort: 'high' });
    await assert.rejects(all[0].think(talk('No', { effort: 'invalid' })), /Choose Auto/); });
  await check('nobody else hears of it, may use it, or may ask about it, even at a machine that lends to all', async () => {
    bo = await person('Bo', await ana.invite({ hints: { name: 'Test' } })); const heard = []; for (const x of ['planned', 'thought']) bo.on('say:' + x, (d) => heard.push(d)); to(bo, den); await until('Bo is in', async () => { await bo.join(); return bo.member; }); await until('Bo sees the machine', () => bo.everyone().find((p) => p.machine)?.here); const his = plans(bo); await sleep(300); assert.equal(his.all.length, 0); assert.deepEqual(await his.routes(), []); assert.deepEqual(await gpt(bo), []); assert.deepEqual(await gpt(ana), [], 'it is not among what the machine offers at all');
    const den_ = bo.present.find((s) => s.offers?.plan), id = (await mine.routes())[0].id.split('|').slice(1).join('|'), asked = ai.asked.length; await bo.say('think', { id: 'q', model: id, messages: talk('Hi').messages }, den_.sid); for (const what of ['how', 'begin', 'out']) await bo.say('plan', { id: 'x', do: what }, den_.sid); await sleep(400); assert.equal(ai.asked.length, asked); assert.equal(heard.length, 0); assert.equal(mine.in?.how.on, true); assert.equal(ai.begun.length, 1);
    assert(!JSON.stringify([...bo.state.records.values()].map((r) => [...r.fields])).includes('ana@example.com')); assert(!JSON.stringify(bo.present).includes('ana@example.com')); });
  await check('desktop plan status and sign-in callbacks use hybrid boxes, not ordinary canvas messages', async () => {
    const x = mine.all[0], sent = [], got = [], space = den.spaces.get(ana.address);
    const off = space.on('say:plan', (d) => sent.push(d)), back = ana.on('say:planned', (d) => got.push(d));
    try {
      await mine.ask(x.sid, 'how');
      await assert.rejects(mine.ask(x.sid, 'finish', { address: 'not an address' }), /not the address of a page/);
      assert.equal(sent[0].reply.length, 1622);
      for (const d of [sent[1], ...got]) {
        assert.deepEqual(Object.keys(d).sort(), ['box', 'from', 'v']); assert.equal(d.v, 1); assert.equal(d.from.length, 1494);
      }
      assert(got.length >= 2); assert(!JSON.stringify([sent, got]).includes('ana@'));
      assert(!JSON.stringify([...ana.history.log.values()].map((e) => e.v)).includes(sent[0].reply));
    } finally { off(); back(); }
  });
  await check('an agent does not use it unless its owner says so', async () => {
    const a = { name: 'Scout', brief: 'Find places', on: '_canvas:home-' + den.me.pub.slice(0, 10), for: 'all', every: null, task: '', model: null, off: false }, asked = ai.asked.length; await ana.set({ '_agent:s': a, '_job:a': waiting({ id: '_agent:s', ...a }, 'Look', ana.me.pub) }); await sleep(900); assert.equal(ai.asked.length, asked); assert.equal(ana.state.get('_job:a').state, 'waiting'); });
  await check('a plan behind a program such as Dext stays its owner’s as well: nobody can use it or ask for it, and an agent does no work of others with it', async () => {
    assert.deepEqual([undefined, 'chatgpt', 'chatgpt-plan', 'deepseek', 'local'].map((p) => dext(p).own), [true, true, true, false, false]); den.lend.commands.push({ name: 'Plan', own: true, free: false, command: [process.execPath, '-e', "console.log(['```json',JSON.stringify({do:'done',says:'By the plan.'}),'```'].join(String.fromCharCode(10)))"] }); await den.lend.look(); await ana.say('lend', { free: true, paid: true }, mine.all[0].sid);
    const r = await until('it is offered to its owner', async () => (await machines(ana).routes()).find((x) => x.name === 'Plan')); assert.equal(r.only, true); assert.match((await r.think(talk('Hi'))).text, /By the plan/); await until('Bo has heard of it', () => bo.present.some((s) => s.offers?.think?.some((m) => m.name === 'Plan'))); assert.deepEqual(await machines(bo).routes(), []); assert.deepEqual(lenders(bo), []);
    let answer = null; bo.on('say:thought', (d) => (answer = d)); await bo.say('think', { id: 'q', model: 'run:Plan', messages: talk('Hi').messages }, bo.present.find((s) => s.offers?.plan).sid); await bo.set({ '_job:b': waiting({ id: '_agent:s', name: 'Scout', on: '_canvas:home-' + den.me.pub.slice(0, 10) }, 'Spend it', bo.me.pub) }); await until('Scout has done the owner’s job', () => ana.state.get('_job:a').state === 'done');
    await until('and says why not the other', () => /plan of its owner’s, and works for nobody else/.test(ana.state.get('_job:b').says)); await sleep(300); assert.equal(answer, null); assert.equal(ana.state.get('_job:b').state, 'waiting'); den.lend.commands.length = 0; await den.lend.look(); }, 20_000);
  await check('the way back from OpenAI is only for a browser on that very computer, and only for what began there', async () => {
    const at = '/auth/callback?code=x&state=nothing'; assert.equal((await get(den.port, at)).code, 404); for (const o of [{ host: 'evil.example' }, { host: `localhost:${den.port}` }, { headers: { 'x-forwarded-for': '1.2.3.4' } }, { headers: { 'cf-connecting-ip': '1.2.3.4' } }]) assert.equal((await get(den.port, at, o)).code, 403, JSON.stringify(o));
    for (const back of ['https://evil.example/', `http://localhost:${den.port}@evil.example/`, `http://localhost:${den.port}/x`, `http://localhost:${den.port}/#a b`, 'javascript:alert(1)', 5]) { const { page } = await signIn(mine, { back, other: true }); assert.equal(page.code, 200, String(back)); } });
  await check('one who goes on there is sent back to their canvas and nowhere else', async () => { const { page } = await signIn(mine, { back: `http://localhost:${den.port}/#abc_-1` }); assert.equal(page.code, 303); assert.equal(page.headers.location, `http://localhost:${den.port}/#abc_-1`); });
  await check('from another computer the address is carried over by hand', async () => {
    const x = mine.all[0], { url } = await mine.ask(x.sid, 'begin', {}), back = await ai.goes(url); await assert.rejects(mine.ask(x.sid, 'finish', { address: 'not an address' }), /not the address of a page/); await assert.rejects(mine.ask(x.sid, 'finish', { address: 'http://127.0.0.1:1/auth/callback?state=x&code=y' }), /too old, or did not begin here/); await mine.ask(x.sid, 'finish', { address: ` ${back} ` }); assert.equal(mine.in?.how.on, true); });
  await check('the sign-in is over when its owner says so', async () => { const n = ai.revoked.length, { sure } = await mine.ask(mine.all[0].sid, 'out'); assert.equal(sure, true); assert.equal(ai.revoked.length, n + 1); await until('it is gone', () => !mine.in); assert.deepEqual(await mine.routes(), []); });
  await check('it is over too when the last canvas of theirs is taken from the machine', async () => { await signIn(mine); await until('in again', () => mine.in); const n = ai.revoked.length; await ana.say('leave?', {}, mine.all[0].sid); await until('it was ended at OpenAI', () => ai.revoked.length === n + 1); assert.equal(den.spaces.size, 0); await until('and the file says so', () => !/"secret"/.test(fs.readFileSync(path.join(tmp, 'Den', 'chatgpt.json'), 'utf8'))); });
  await ana.close(); await bo?.close(); await den.close(); ai.close();
};

// --- what the person sees
const TOOL = () => html('Shopping | 360x420', LIST()), model = (p) => p.run(() => document.querySelector('#sheet [data-part=model]')?.innerText ?? ''), panel = (p) => p.run(() => app.canvas.panel('model')), notes = (p) => p.run(() => [...document.querySelectorAll('#cards .note')].map((n) => n.innerText).join('\n'));
const press = (p, text, at = '#sheet') => p.run((t, at) => { const b = [...document.querySelectorAll(`${at} button`)].find((b) => b.textContent === t && b.getClientRects().length); if (!b) throw Error(`no button “${t}” in ${at}: ${document.querySelector(at)?.innerText.slice(0, 300)}`); b.click(); }, text, at);
const back = (p) => until('the canvas is there again', () => p.run(() => location.hostname === 'localhost' && globalThis.app?.canvas.frames.size >= 5).catch(() => false), 20_000);
/** Somebody at the program on their own computer, and what OpenAI does there. */
const at = async (name, o = {}, more = {}, own = {}) => { const { start, visit } = await import('./visit.mjs'), ai = await fakeOpenAI({ answer: TOOL(), ...o }), home = await start({ port: await freePort(), dir: path.join(tmp, name), models: false, quiet: true, name: 'Den', chatgpt: ai.at, ...own }), x = await visit(name, { home, url: `${home.own}/`, ...more }), shot = async (n) => { await x.p.run(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})))); await x.shot(n); }; return { ...x, ai, home, shot, leave: async () => { await x.end(); await home.close(); ai.close(); } }; };
const { html, LIST } = await import('./visit.mjs');

/** Both the machine and the extension keep the model turn outside the page. */
function refresh(x) {
  return check('reloading during a model turn follows the same call and commits its answer only once', async () => {
    const { p, ai } = x, n = ai.asked.length, was = ai.answer;
    let finish; ai.answer = () => new Promise((ok) => { finish = ok; });
    try {
      await x.nobody(); await x.say('Build a pocket clock'); await until('the model is working', () => !!finish, 15_000);
      const id = await p.run(() => app.canvas.works[0].id);
      await p.afresh();
      await until('the same work', () => p.run((id) => globalThis.app?.canvas.works.some((w) => w.id === id && w.on && w.state !== 'Reconnecting'), id).catch(() => false), 15_000);
      finish(html('Pocket | 300x200', '<p>twelve</p>')); await x.idle();
      const result = await x.last(); assert(result.ok, result.says); assert.match((await x.piece('Pocket')).code, /twelve/);
      assert.equal(ai.asked.length, n + 1);
      assert.equal(await p.run((id) => app.space.history.order().filter((e) => e.v?.['_said:' + id]).length, id), 1);
      assert.equal(await p.run(() => Object.keys(sessionStorage).some((s) => s.startsWith('making:'))), false);
      await x.nobody();
    } finally { finish?.(''); ai.answer = was; }
  }, 55_000);
}
parts.page = async () => {
  const x = await at('page'), { p, ai } = x;
  await check('without a model, the bar leads to the button, and the button to OpenAI and back; what was asked for is made without asking again', async () => {
    await p.click(...(await p.find('Bar', 'textarea'))); await sleep(150); await p.type('a shopping list'); await p.key('Enter'); await until('it says what is missing', async () => /model/i.test(await p.inside('Bar', () => document.querySelector('#says').innerText))); await until('the machine is known soon', () => p.run(() => app.sheet.plans.all[0]?.how), 2500); await p.click(...(await p.find('Bar', '#stop', 'Choose a model')));
    await until('the button', () => p.run(() => !![...document.querySelectorAll('#sheet button.primary')].find((b) => b.textContent === 'Continue with ChatGPT' && b.querySelector('svg.gpt')))); assert.equal(await p.run(() => [...document.querySelectorAll('#sheet button.primary')].filter((b) => b.getClientRects().length).length), 1, 'one black button'); await x.shot('plan-button');
    const slow = (latency) => p.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: -1, uploadThroughput: -1 }); await slow(300); /* so the program says that there is a model now while the page is still there that is on its way to OpenAI */ await press(p, 'Continue with ChatGPT'); await sleep(300); await back(p); await slow(0);
    await until('it is made', () => p.run(() => app.canvas.pieces().some((y) => y.name === 'Shopping')), 20_000); assert.equal(ai.begun.length, 1); assert.equal(ai.begun[0].redirect_uri, `http://127.0.0.1:${x.home.port}/auth/callback`); assert(ai.asked.every((q) => q.by === 'user-1')); }, 60_000);
  await check('the first time it says whose plan that uses, and where one sees it', async () => { const d = await until('it is said', () => p.run(() => document.querySelector('.dialog')?.innerText)); assert.match(d, /You’re using your ChatGPT plan/); assert.match(d, /Manage usage/); await x.shot('plan-welcome'); await press(p, 'Got it', '.dialog'); await until('gone', () => p.run(() => !document.querySelector('.dialog'))); });
  await check('the panel says who is signed in and that the plan is in use', async () => { await panel(p); const t = await until('it is there', async () => { const m = await model(p); return /Using ChatGPT plan/.test(m) && m; }); assert.match(t, /ana@example\.com, on Den/); assert.match(t, /GPT-ONE/); assert.doesNotMatch(t, /Continue with ChatGPT/); assert.equal(await p.run(() => document.querySelector('.plan a').href), 'https://chatgpt.com/settings/usage'); await x.shot('plan-in'); });
  await check('it is there after opening the page again, and says so only the first time', async () => { await p.afresh(); await back(p); await until('it answers', () => p.run(() => app.models.first?.only)); assert.equal(await p.run(() => app.models.label()), 'GPT-ONE · your ChatGPT plan · Effort: Auto'); await sleep(400); assert.equal(await p.run(() => !!document.querySelector('.dialog')), false); });
  await refresh(x);
  await check('at the limit there is one thing to press: where the usage is', async () => { ai.does = { limit: 'first' }; await x.say('a clock'); await until('it says so', () => p.inside('Bar', () => /reached a limit/.test(document.querySelector('#says').innerText) && document.querySelector('#stop').textContent === 'Manage usage')); assert.equal(await notes(p), '', 'and not a second time beside it'); await x.shot('plan-limit'); ai.does = {};
    await p.run(() => { globalThis.opened = []; window.open = (u) => { opened.push(u); return null; }; }); await p.click(...(await p.find('Bar', '#stop'))); await until('it leads there', () => p.run(() => opened[0] === 'https://chatgpt.com/settings/usage')); });
  await check('signing out is one press; signing in again knows the account', async () => { await panel(p); await press(p, 'Sign out'); await until('out', async () => /Continue with ChatGPT/.test(await model(p))); assert.equal(ai.revoked.length, 1); assert.match(await model(p), /Another account/); await x.shot('plan-out'); });
  await check('whoever says no at OpenAI is back in their canvas, and reads why nothing changed', async () => { ai.does = { no: true }; await press(p, 'Continue with ChatGPT'); await sleep(300); await back(p); await until('it says so', async () => /was not allowed to use your ChatGPT plan/.test(await model(p))); await x.shot('plan-no'); ai.does = {}; await press(p, 'Continue with ChatGPT'); await sleep(300); await back(p); await until('in', () => p.run(() => app.models.first?.only)); await until('a short word is enough now', async () => /You are signed in\. “GPT-ONE” answers now/.test(await notes(p))); assert.equal(await p.run(() => !!document.querySelector('.dialog')), false); await x.shot('plan-again'); }, 40_000);
  await check('whoever only presses Back finds everything as it was', async () => { await panel(p); await press(p, 'Sign out'); await until('out', async () => /Continue with ChatGPT/.test(await model(p))); ai.does = { page: true }; await press(p, 'Continue with ChatGPT'); await until('at OpenAI', () => p.run(() => document.title === 'OpenAI').catch(() => false)); await p.run(() => history.back()).catch(() => {}); await sleep(300); await back(p); await sleep(500); assert.equal(await notes(p), ''); assert.equal(await p.run(() => !!document.querySelector('.dialog')), false); ai.does = {}; });
  await x.leave();
};

const HELPER = `<h2>Helper</h2><button>Ask</button><p></p>
<script>
const p = document.querySelector('p'); let first = true;
const ask = async () => { try { p.textContent = await space.ask('Sum it up'); } catch (e) { p.textContent = 'No: ' + e.message; } };
document.querySelector('button').onclick = ask; space.watch('news', () => { if (first) first = false; else ask(); });
</script>`, cards = (p) => p.run(() => document.querySelector('#cards').innerText), helper = (p) => p.inside('Helper', () => document.querySelector('p').textContent);
/** Signed in, without the ways there: those are looked at above. */
const signed = async (x) => { const { p } = x; await until('the machine is known', () => p.run(() => app.sheet.plans.all[0]?.how)); await panel(p); await press(p, 'Continue with ChatGPT'); await sleep(300); await back(p); await until('in', () => p.run(() => app.models.first?.only)); await until('told', () => p.run(() => document.querySelector('.dialog'))); await press(p, 'Got it', '.dialog'); };

/** More than one tab, and a program that has a certificate. */
parts.beside = async () => {
  await check('another tab of the same canvas, opened while one is at OpenAI, does not take the answer for its own', async () => {
    const x = await at('beside'), { p, ai } = x; ai.does = { page: true }; await until('the machine is known', () => p.run(() => app.sheet.plans.all[0]?.how)); await panel(p); const here = await p.run(() => location.href); await press(p, 'Continue with ChatGPT'); await until('at OpenAI', () => p.run(() => document.title === 'OpenAI').catch(() => false));
    const two = await x.c.open(here, { width: 1200, height: 800 }); await until('the other tab', () => two.run(() => globalThis.app?.canvas.frames.size >= 5 && !!app.sheet.plans.all[0]?.how).catch(() => false), 20_000); await sleep(500); assert.equal(await two.run(() => app.sheet.el.hidden), true, 'nothing opens in it'); const url = await p.run(() => location.href); ai.does = {}; await p.send('Page.navigate', { url }); await sleep(300); await back(p);
    await until('it answers', () => p.run(() => app.models.first?.only)); await until('and says so, where one began', () => p.run(() => /using your ChatGPT plan/.test(document.querySelector('.dialog')?.innerText))); assert.equal(await two.run(() => !!document.querySelector('.dialog')), false); await x.leave();
  }, 60_000);
  await check('signing in with This device only leaves the plan unselected and says why', async () => {
    const x = await at('local-only'), { p } = x;
    try {
      await until('the machine', () => p.run(() => app.sheet.plans.all[0]?.how));
      await p.run(() => app.models.policy({ localOnly: true })); await panel(p); await press(p, 'Continue with ChatGPT'); await sleep(300); await back(p);
      await until('signed in', () => p.run(() => !!app.sheet.plans.in && !!app.models.all.length));
      await until('the limitation', () => p.run(() => /This device only/.test(document.querySelector('#cards').innerText)), 4000);
      assert.deepEqual(await p.run(() => [app.models.chosen, app.models.ready(), !!document.querySelector('.dialog')]), [null, false, false]);
    } finally { await x.leave(); }
  }, 45_000);
  await check('the same at a program that speaks https alone: there, to OpenAI and back again', async () => {
    const [key, cert] = ['key.pem', 'cert.pem'].map((f) => path.join(tmp, f)); try { execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' }); } catch { return 'not tried: there is no openssl here'; }
    const x = await at('secure', {}, { flags: ['--ignore-certificate-errors'] }, { cert, key }), { p } = x; assert.equal(await p.run(() => location.protocol), 'https:'); await until('its machine holds the canvas', () => p.run(() => app.sheet.plans.all[0]?.how)); await panel(p); assert.equal(await p.run(() => [...document.querySelectorAll('#sheet button.primary')].filter((b) => b.getClientRects().length).map((b) => b.textContent).join()), 'Continue with ChatGPT'); await press(p, 'Continue with ChatGPT'); await sleep(300); await back(p); assert.equal(await p.run(() => location.origin), x.home.own); await until('it answers', () => p.run(() => app.models.first?.only)); await x.leave();
  }, 60_000);
};
parts.shared = async () => {
  const { visit, here } = await import('./visit.mjs'), x = await at('shared', { answer: (m) => (/Sum it up/.test(m.input.at(-1).content) ? 'It is summed up.' : /Step \d+ of 60/.test(m.input.at(-1).content) ? '```json\n{"do":"done","says":"Looked at it."}\n```' : html('Helper | 300x240', HELPER)) }), { p, ai } = x; await signed(x); let y;
  await check('an agent works with it when its owner chooses it, reads what that means, and then takes jobs from its owner alone', async () => {
    await panel(p); await p.run(() => document.querySelector('[aria-controls=settings-agents]').click()); await press(p, 'Add agent'); const form = await until('the form', () => p.run(() => { const m = document.querySelector('[aria-label="Agent model"]'); return m && { now: m.selectedOptions[0].textContent, all: [...m.options].map((o) => o.textContent), who: document.querySelector('[aria-label="Takes jobs from"]').disabled, text: document.querySelector('.dialog').innerText }; }));
    assert.equal(form.now, 'GPT-ONE, your ChatGPT plan'); assert(!form.all.includes('First available')); assert.equal(form.who, true); assert.match(form.text, /counts towards your ChatGPT plan, also while you are away/); await x.shot('plan-agent'); await p.run(() => { document.querySelector('[aria-label="Agent name"]').value = 'Scout'; document.querySelector('[aria-label="Brief"]').value = 'Look at things'; }); await press(p, 'Save agent', '.dialog');
    await until('Scout is in', () => p.run(() => app.space.everyone().some((e) => e.name === 'Scout'))); await p.run(() => app.sheet.toggle(false)); const n = ai.asked.length; await x.say('@Scout look at the board'); await x.idle(); assert.equal((await x.last()).says, 'Looked at it.'); assert.equal(ai.asked.length, n + 1); }, 40_000);
  await check('someone else in the canvas sees nothing of it, and cannot make that agent spend it', async () => {
    const link = await p.run(() => app.space.invite({ hints: { name: 'Test' } })); y = await visit('shared-bo', { home: x.home, url: here(link, x.home), who: 'Bo' }); await panel(y.p); const m = await until('his choice', () => model(y.p)); assert.doesNotMatch(m, /GPT-|ana@|Using ChatGPT|Signed in/); assert.equal(await y.p.run(() => app.models.all.length), 0); const n = ai.asked.length;
    const a = await y.p.run(() => app.space.state.list('_agent')[0]); await y.p.run((j) => app.space.set({ '_job:bo': j }), waiting(a, 'Spend it', await y.p.run(() => app.space.self(app.space.me.pub)))); await sleep(700); assert.equal(ai.asked.length, n); assert.equal(await p.run(() => app.space.state.get('_job:bo').state), 'waiting'); await y.p.run(() => app.sheet.toggle(false)); });
  await check('a tool asks it when its owner presses something, not when somebody else’s change set it off', async () => {
    await x.say('a helper'); await x.idle(); await until('it is there', () => x.piece('Helper')); await x.fit(); await p.click(...(await p.find('Helper', 'button'))); await until('it asks once whether it may', async () => /use your model\?/.test(await cards(p))); await press(p, 'Allow', '#cards'); await until('the answer', async () => (await helper(p)) === 'It is summed up.');
    const n = ai.asked.length; await p.run(() => { for (const f of app.canvas.frames.values()) f.lastInput = 0; }); await y.p.run(() => app.space.set({ 'news:1': { title: 'from Bo' } })); await until('it asks each time', async () => /use your plan now\?/.test(await cards(p))); await x.shot('plan-alone'); assert.equal(ai.asked.length, n); await press(p, 'Not now', '#cards'); await until('told', async () => /No: This was not allowed/.test(await helper(p))); assert.equal(ai.asked.length, n);
    await y.p.run(() => app.space.set({ 'news:2': { title: 'again' } })); await until('and again', async () => /use your plan now\?/.test(await cards(p))); await press(p, 'This once', '#cards'); await until('the answer', async () => (await helper(p)) === 'It is summed up.'); assert.equal(ai.asked.length, n + 1); }, 40_000);
  await check('a customized bar acting without a press is a tool, not a personal plan request', async () => {
    const result = await p.run(async () => {
      const c = app.canvas, ask = c.ask, build = c.build;
      const f = { id: c.bar.id, name: 'My bar', code: c.bar.code + '<!-- edited -->', from: { by: app.space.me.pub, change: 'mine' }, lastInput: 0 };
      try {
        c.ask = async () => false;
        c.build = async () => 'sent';
        return await c.buildFor(f, 'Make a timer', null).catch((e) => e.message);
      } finally { c.ask = ask; c.build = build; }
    });
    assert.match(result, /not allowed/);
  });
  await check('This once covers only one plan request, even when two arrived together', async () => {
    const n = ai.asked.length;
    await p.run(() => {
      const c = app.canvas, f = [...c.frames.values()].find((f) => f.name === 'Helper'); f.lastInput = 0;
      globalThis.replies = 0;
      globalThis.bothAsked = Promise.allSettled([1, 2].map(() => c.askFor(f, 'Sum it up', {}, () => {}).finally(() => { replies++; })));
    });
    await until('a single pending plan decision', () => p.run(() => replies === 1 && /use your plan now\?/.test(document.querySelector('#cards').innerText))); await press(p, 'This once', '#cards');
    assert.deepEqual(await p.run(async () => (await bothAsked).map((r) => r.status).sort()), ['fulfilled', 'rejected']);
    assert.equal(ai.asked.length, n + 1);
  });
  await check('withdrawing a tool’s model permission while the plan question is open prevents the handoff', async () => {
    const n = ai.asked.length;
    await p.run(() => {
      const c = app.canvas, f = [...c.frames.values()].find((f) => f.name === 'Helper'); f.lastInput = 0;
      globalThis.didAsk = c.askFor(f, 'Sum it up', {}, () => {}).then(() => 'sent', (e) => e.message);
    });
    await until('the plan question', async () => /use your plan now\?/.test(await cards(p)));
    const grant = await p.run(async () => {
      const c = app.canvas, f = [...c.frames.values()].find((f) => f.name === 'Helper');
      const kept = c.mine.grants[f.id].model;
      await c.keep.change((n) => { delete n.grants[f.id].model; return n; }); return kept;
    });
    try {
      await press(p, 'This once', '#cards'); assert.match(await p.run(() => didAsk), /permission/i);
      assert.equal(ai.asked.length, n);
    } finally {
      await p.run((grant) => { const c = app.canvas, f = [...c.frames.values()].find((f) => f.name === 'Helper'); return c.saveNow((n) => { n.grants[f.id].model = grant; }); }, grant);
    }
  });
  await check('when a tool is refused, a note says why and leads out; when the sign-in has ended, to a new one', async () => {
    ai.does = { limit: 'first' }; await p.click(...(await p.find('Helper', 'button'))); await until('a note', async () => /reached a limit/.test(await notes(p))); assert.match(await notes(p), /Manage usage/); ai.does = {}; x.home.plan.rests.clear(); ai.good.clear(); ai.refresh.clear(); await p.click(...(await p.find('Helper', 'button'))); await until('the end is said', async () => /has ended/.test(await notes(p)) && /Sign in again/.test(await notes(p)));
    await panel(p); await until('in the panel too', async () => /Your ChatGPT sign-in has ended/.test(await model(p))); assert.doesNotMatch(await model(p), /There is none yet/, 'there was one'); assert.match(await p.run(() => app.models.lacking()), /has ended\. Sign in again/); await x.shot('plan-ended'); await press(p, 'Sign in again', '#cards'); await sleep(300); await back(p); await until('in', () => p.run(() => app.models.first?.only)); assert.equal(ai.begun.at(-1).login_hint, 'ana@example.com'); }, 40_000);
  await y?.end(); await x.leave();
};

/** The one black button of the panel. */
const black = (p) => p.run(() => [...document.querySelectorAll('#sheet button.primary')].filter((b) => b.getClientRects().length).map((b) => b.textContent).join());
parts.web = async () => {
  const { visit, start } = await import('./visit.mjs'), { host, flagsFor } = await import('./web-host.mjs'), web = await host({ bare: false }), ai = await fakeOpenAI({ answer: TOOL() }), den = await start({ port: await freePort(), dir: path.join(tmp, 'web-den'), models: false, quiet: true, name: 'Den', chatgpt: ai.at, site: web.url.slice(0, -1) });
  const x = await visit('web', { url: web.url, flags: flagsFor() }), { p, c } = x, shot = async (n) => { await p.run(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})))); await x.shot(n); }, tab = (at) => until('the other tab', async () => (await c.targets()).find((t) => t.type === 'page' && t.url.includes(at)));
  await check('on a page from the web alone it says what is needed, and leads there', async () => { await panel(p); assert.equal(await black(p), 'Sign in with OpenRouter'); await press(p, 'Continue with ChatGPT'); const t = await until('it says so', async () => { const m = await model(p); return /through a program on a computer of your own/.test(m) && m; }); assert.match(t, /Connect this computer/); await shot('plan-web'); await press(p, 'It is on another computer'); await until('the line can be pasted', () => p.run(() => !!document.querySelector('#sheet [data-part=machines] input[placeholder^="http://192.168"]'))); assert.equal(ai.begun.length, 0); });
  await check('the line that the program prints works here too, when it is on this computer, though it names the address for the network', async () => {
    const line = den.line.replace(/\/\/[^/:]+/, '//192.168.77.7'); await c.send('Browser.setPermission', { permission: { name: 'loopback-network' }, setting: 'granted', origin: new URL(web.url).origin }).catch(() => {}); await p.run((v) => { const i = document.querySelector('#sheet input[placeholder^="http://192.168"]'); i.value = v; [...i.closest('div').querySelectorAll('button')].find((b) => b.textContent === 'Add').click(); }, line);
    await until('it holds the canvas', () => p.run(() => [...app.net.homes.values()].some((l) => l.state === 'open' && l.saved)), 15_000); await until('and has told how it stands', () => p.run(() => app.sheet.plans.all[0]?.how)); await p.run(() => app.sheet.pair('http://192.168.77.7:1/#pair=' + 'a'.repeat(43)).then(() => { throw Error('went'); }, (e) => { if (!/Another device of mine/.test(e.message)) throw e; })); await p.run(() => app.sheet.pair('192.168.77.7:4747').then(() => { throw Error('went'); }, (e) => { if (!/cannot reach a plain address/.test(e.message)) throw e; })); }, 30_000);
  await check('then it goes to OpenAI and back to this page, in the same tab', async () => { await panel(p); assert.equal(await black(p), 'Continue with ChatGPT'); await press(p, 'Continue with ChatGPT'); await sleep(300); await until('back here', () => p.run((at) => location.href.startsWith(at) && globalThis.app?.canvas.frames.size >= 5, web.url).catch(() => false), 20_000); await until('it answers', () => p.run(() => app.models.first?.only), 15_000); await until('told', () => p.run(() => /using your ChatGPT plan/.test(document.querySelector('.dialog')?.innerText))); await shot('plan-web-in'); await press(p, 'Got it', '.dialog'); }, 40_000);
  const elsewhere = async () => { await p.run(() => { app.sheet.beside = null; }); await panel(p); await press(p, 'Sign out'); await until('out', async () => /Continue with ChatGPT/.test(await model(p))); ai.does = { page: true }; await press(p, 'Continue with ChatGPT'); await until('it says what happens', async () => /in the other tab/.test(await model(p))); ai.does = {}; return p.run(() => document.querySelector('#sheet [data-part=model] a').href); };
  await check('with a machine that is not known to be this computer it goes on in another tab, and here by itself', async () => { const url = await elsewhere(); await tab('/api/accounts/authorize'); await p.send('Page.bringToFront'); await shot('plan-waits'); const t = await c.open(url); await until('that tab is done', () => t.run(() => /You are signed in/.test(document.body.innerText)).catch(() => false)); await t.shot(path.join(process.env.SHOTS ?? tmp, 'plan-tab.png')); await t.close(); await p.send('Page.bringToFront'); await until('here too', () => p.run(() => app.models.first?.only)); assert.equal(await p.run(() => /in the other tab/.test(document.querySelector('#sheet').innerText)), false); }, 40_000);
  await check('a machine in another place: the address of the page that did not open is pasted here', async () => {
    const back = await ai.goes(await elsewhere()), go = (v) => p.run((v) => { const i = document.querySelector('#sheet input[placeholder^="http://127.0.0.1"]'); i.value = v; [...i.closest('div').querySelectorAll('button')].find((b) => b.textContent === 'Go on').click(); }, v); await go('http://127.0.0.1:4747/auth/callback?code=x'); await until('it says why not', async () => /too old, or did not begin here/.test(await model(p))); await go(back); await until('in', () => p.run(() => app.models.first?.only)); await until('the field is gone', () => p.run(() => !document.querySelector('#sheet input[placeholder^="http://127.0.0.1"]'))); assert.equal(ai.asked.length, 0); }, 40_000);
  await x.end(); await den.close(); await web.stop(); ai.close();
};

parts.connect = async () => {
  const { visit, start } = await import('./visit.mjs'), { host, flagsFor } = await import('./web-host.mjs'), web = await host({ bare: false }), ai = await fakeOpenAI({ answer: TOOL() }), port = await freePort(), beside = await freePort(), site = web.url.slice(0, -1);
  const x = await visit('connect', { url: web.url, flags: flagsFor([4747, 4748, 4749].map((p) => `MAP localhost:${p} ${p < 4749 ? `127.0.0.1:${p === 4747 ? port : beside}` : '~NOTFOUND'}`), [`--ip-address-space-overrides=127.0.0.1:${new URL(web.url).port}=public`]) }), { p, c } = x, shot = async (n) => { await p.run(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})))); await x.shot(n); };
  const canvas = await p.run(() => app.address), there = () => until('the canvas is there again', () => p.run((at) => location.href.startsWith(at) && globalThis.app?.canvas.frames.size >= 5, web.url).catch(() => false), 20_000), asks = () => until('the program asks', () => p.run((own) => location.origin === own && /Let pages\.example.* use this computer\?/.test(document.querySelector('#welcome h1')?.innerText), den.own).catch(() => false), 15_000), wish = async () => { await panel(p); if (!/Connect this computer/.test(await model(p))) await press(p, 'Continue with ChatGPT'); await until('the way there', async () => /Connect this computer/.test(await model(p))); await press(p, 'Connect this computer', '#sheet [data-part=model]'); };
  await c.send('Browser.setPermission', { permission: { name: 'loopback-network' }, setting: 'granted', origin: new URL(web.url).origin });
  await check('when the program is not running it says so, and where to get it', async () => { await wish(); await until('it says so', async () => /does not answer on this computer\. Open it/.test(await model(p))); assert.equal(await p.run(() => [...document.querySelectorAll('#sheet [data-part=model] a')].find((a) => a.textContent === 'Get Vici')?.href), 'https://vici.stackhaus.xyz/get'); assert.equal(await p.run(() => location.origin), site); }, 20_000);
  await check('another program at its door, which answers with a page of its own, is not taken for it: the next door is tried', async () => {
    const at = (port, answer) => new Promise((ok) => { const s = http.createServer((q, r) => { const [code, type, body] = answer(q); r.writeHead(code, { 'content-type': type, 'access-control-allow-origin': '*' }); r.end(body); }); s.listen(port, '127.0.0.1', () => ok(s)); }), other = await at(port, () => [404, 'text/html', '<!doctype html><title>Nothing here</title>']);
    await wish(); await until('it says so in words', async () => /does not answer on this computer\. Open it/.test(await model(p))); assert.doesNotMatch(await model(p), /JSON|token/i); const next = await at(beside, (q) => (q.url === '/health' ? [200, 'application/json', JSON.stringify({ ok: true, holds: true, id: 'x' })] : [200, 'text/html', '<!doctype html><title>The next door</title>']));
    await wish(); await until('there', () => p.run(() => document.title === 'The next door' && location.port === '4748').catch(() => false), 10_000); for (const s of [other, next]) { s.closeAllConnections(); await new Promise((ok) => s.close(ok)); } await p.send('Page.navigate', { url: `${web.url}#${canvas.slice(0, 12)}` }); await there();
  }, 50_000);
  // Discovery uses a mapped port to avoid reaching a real desktop. Serve the
  // page at the test desktop's actual origin: /pair checks the port as well.
  const den = await start({ port: await freePort(), dir: path.join(tmp, 'connect-den'), models: false, quiet: true, name: 'Den', chatgpt: ai.at, site });
  let future = true;
  const discovery = http.createServer((q, r) => {
    if (future && q.url === '/health') {
      r.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': site });
      return r.end(JSON.stringify({ holds: true, id: 'newer', pairBox: 2 }));
    }
    if (q.url === '/health') return http.get(den.own + q.url, { headers: { origin: q.headers.origin } }, (health) => {
      r.writeHead(health.statusCode, health.headers); health.pipe(r);
    });
    r.writeHead(307, { location: den.own + q.url }); r.end();
  });
  await new Promise((ok, no) => discovery.once('error', no).listen(port, '127.0.0.1', ok));
  await check('an unknown desktop pairing version asks for an update, not a legacy exchange', async () => {
    try {
      await wish(); await until('update notice', async () => /Update this browser/.test(await model(p)));
      assert.equal(await p.run(() => location.origin), site);
    } finally { future = false; }
  });
  await check('its owner is asked at the program, and a no changes nothing', async () => { await wish(); await asks(); assert(await p.run(() => /^#give=v1\.[\w-]{1622}\./.test(location.hash))); await shot('connect-asks'); assert.equal(await p.run(() => document.activeElement?.textContent), 'Allow'); await press(p, 'Not now', '#welcome'); await there(); assert.equal(await p.run(() => app.address), canvas); assert.equal(den.me.canvases.length, 0); }, 50_000);
  await check('a yes brings them back to the same canvas, which the program then keeps too, and on to what they wanted', async () => {
    await wish(); await asks(); await press(p, 'Allow', '#welcome'); await until('OpenAI was asked', () => ai.begun.length === 1, 30_000); await there(); await until('it answers', () => p.run(() => globalThis.app?.models.first?.only).catch(() => false), 15_000); /* the page may still be leaving for the sign-in */ assert.equal(await p.run(() => app.address), canvas); await until('it holds the canvas', () => p.run(() => [...app.net.homes.values()].some((l) => l.state === 'open' && l.saved)), 15_000); await until('told', () => p.run(() => /using your ChatGPT plan/.test(document.querySelector('.dialog')?.innerText))); await press(p, 'Got it', '.dialog');
  }, 90_000);
  await check('nothing that the browser remembers of the way opens anything', async () => { const { entries } = await p.send('Page.getNavigationHistory'), all = JSON.stringify([entries, web.asked]); assert(entries.length > 2); assert(!all.includes(den.me.secret) && !/#pair=/.test(all)); assert(!JSON.stringify(await p.run(async () => (await new Promise((ok) => { const r = indexedDB.open('fold'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }))?.name ?? '')).includes(den.me.secret)); });
  await check('it goes to that one address only, sealed for the page that asked; a page that did not ask makes nothing of it', async () => {
    const n = den.me.canvases.length, homes = () => p.run(() => app.space.state.list('_canvas').filter((r) => r.id.startsWith('_canvas:home-')).length), had = await homes(); await p.send('Page.navigate', { url: `http://localhost:4747/#give=${'A'.repeat(42)}E.${canvas.slice(0, 12)}` }); await asks(); const seen = []; await p.run(() => { addEventListener('pagehide', () => {}); }); await press(p, 'Allow', '#welcome'); await there(); assert.equal(await p.run(() => location.hash), '#' + canvas.slice(0, 12)); await sleep(700); assert.equal(await homes(), had); assert.equal(den.me.canvases.length, n); assert.equal(seen.length, 0);
    await p.send('Page.navigate', { url: `${web.url}#given=${'A'.repeat(43)}.${'B'.repeat(60)}.${canvas.slice(0, 12)}` }); await sleep(300); await there(); assert.equal(await homes(), had);
  }, 60_000);
  await check('at the program itself one can copy the line for another computer', async () => { await p.send('Page.navigate', { url: 'http://localhost:4747/' }); await until('the way in, or the canvas', () => p.run(() => !!document.querySelector('#welcome input') || !!globalThis.app).catch(() => false), 15_000); await p.run(() => { const i = document.querySelector('#welcome input'); if (i) { i.value = 'Ana'; document.querySelector('#welcome form button').click(); } }); await until('the canvas', () => p.run(() => globalThis.app?.canvas.frames.size >= 5).catch(() => false), 20_000); await until('this computer holds it', () => p.run(() => app.net.homes.size > 0)); await p.run(() => app.canvas.panel('machines')); await press(p, 'Use this computer elsewhere'); assert.equal(await p.run(() => document.querySelector('#sheet [data-part=machines] input[readonly]').value), den.line); await shot('connect-line'); }, 60_000);
  discovery.close(); await x.end(); await den.close(); await web.stop(); ai.close();
};
parts.extension = async () => {
  const { visit, here, start } = await import('./visit.mjs'), { cert, flagsFor, key } = await import('./web-host.mjs'), EXT = fileURLToPath(new URL('../dist/extension', import.meta.url)), dir = path.join(tmp, 'may'); fs.cpSync(EXT, dir, { recursive: true }); // as it is once Chrome has asked the person and they said yes: no test can press that button
  const f = path.join(dir, 'manifest.json'); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f)), host_permissions: ['https://auth.openai.com/*', 'https://api.openai.com/*', 'http://127.0.0.1/*'] }));
  const ai = await fakeOpenAI({ answer: TOOL(), tls: { key: fs.readFileSync(key), cert: fs.readFileSync(cert) } }), flags = flagsFor(['auth.openai.com', 'api.openai.com'].map((h) => `MAP ${h}:443 127.0.0.1:${ai.port}`)), x = await visit('ext', { extension: dir, flags }), { p } = x, engine = (op, args = {}) => p.run(async (op, args) => { const m = await import(chrome.runtime.getURL('shared.mjs')), me = crypto.randomUUID(), o = new BroadcastChannel(m.REQUESTS), b = new BroadcastChannel(m.answersFor(me)); return new Promise((ok, no) => { b.onmessage = ({ data: d }) => (d.ok ? ok(d.result) : no(Error(d.error?.message))); o.postMessage({ to: 'engine', from: me, id: 1, op, args }); }); }, op, args), shot = async (n) => { await p.run(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})))); await x.shot(n); };
  await check('in the extension it is one press too: a tab, and back with a model', async () => {
    await until('the engine has told', () => p.run(() => app.sheet.plans.all[0]?.how)); await panel(p); assert.equal(await black(p), 'Continue with ChatGPT'); await shot('plan-ext'); await press(p, 'Continue with ChatGPT'); await until('it answers', () => p.run(() => app.models.first?.only), 30_000); await until('told', () => p.run(() => /using your ChatGPT plan/.test(document.querySelector('.dialog')?.innerText))); await press(p, 'Got it', '.dialog');
    assert.equal(ai.begun[0].agent_name_hint, NAME, 'under its own name'); assert.equal((await x.c.targets()).filter((t) => t.type === 'page' && /openai|127\.0\.0\.1/.test(t.url)).length, 0, 'the tab is closed again'); const m = await model(p); assert.match(m, /Using ChatGPT plan/); assert.match(m, /ana@example\.com/); assert.match(m, /gpt-one/); assert.doesNotMatch(m, /gpt-6/, 'only what this account has'); await shot('plan-ext-in'); assert.equal(await p.run(() => document.querySelector('#sheet .pick.on').innerText.split('\n')[0]), 'gpt-one', 'and it is the one that is ticked'); }, 60_000);
  await check('it makes tools, by the plan and by nothing else', async () => { await x.made('A shopping list'); assert(ai.asked.length >= 1 && ai.asked.every((q) => q.by === 'user-1')); }, 40_000);
  await refresh({ ...x, ai });
  await check('the extension follows a repair already running in the original thread', async () => {
    const was = ai.answer, n = ai.asked.length; let finish;
    ai.answer = () => ai.asked.length === n + 1 ? 'I can make that.' : new Promise((ok) => { finish = ok; });
    try {
      await x.say('Build a sundial'); await until('the repair is running', () => !!finish, 15_000);
      const id = await p.run(() => app.canvas.works[0].id);
      await p.afresh();
      await until('the repair returns', () => p.run((id) => globalThis.app?.canvas.works.some((w) => w.id === id && w.state === 'Mending it'), id).catch(() => false), 20_000);
      finish(html('Sundial | 300x200', '<p>Noon</p>')); await x.idle();
      const result = await x.last(); assert(result.ok, result.says);
      assert.match((await x.piece('Sundial')).code, /Noon/); assert.equal(ai.asked.length, n + 2);
      await until('the engine released it', async () => (await engine('hello')).threads.length === 0, 6000);
      await x.nobody();
    } finally { finish?.(''); ai.answer = was; }
  }, 55_000);
  await check('news of unrelated engine threads cannot detach a running canvas turn', async () => {
    const was = ai.answer, n = ai.asked.length; let finish;
    ai.answer = () => new Promise((ok) => { finish = ok; });
    try {
      await x.say('Build a compass'); await until('the model is busy', () => !!finish, 15_000);
      await p.run(async () => {
        const { CHANNEL } = await import(chrome.runtime.getURL('shared.mjs'));
        const news = new BroadcastChannel(CHANNEL);
        for (let i = 0; i < 60; i++) news.postMessage({ type: 'turn_end', thread: `elsewhere-${i}` });
        news.close();
      });
      finish(html('Compass | 300x200', '<p>North</p>'));
      await until('the turn finishes', () => p.run(() => !app.canvas.works[0].on), 6000);
      assert.match((await x.piece('Compass')).code, /North/); assert.equal(ai.asked.length, n + 1);
      await until('no abandoned thread', async () => (await engine('hello')).threads.length === 0, 6000);
      await x.nobody();
    } finally { finish?.(''); ai.answer = was; }
  }, 40_000);
  await check('Stop after reloading an engine turn finishes it and leaves no thread, even when the provider is still waiting', async () => {
    const n = ai.asked.length, was = ai.answer;
    let finish; ai.answer = () => new Promise((ok) => { finish = ok; });
    try {
      await x.say('Build a calendar'); await until('waiting for the answer', () => !!finish, 15_000);
      const id = await p.run(() => app.canvas.works[0].id);
      await p.afresh();
      await until('the same engine turn', () => p.run((id) => globalThis.app?.canvas.works.some((w) => w.id === id && w.on && w.state === 'Thinking'), id).catch(() => false), 20_000);
      await p.inside('Bar', () => document.querySelector('#stop').click());
      await until('stopped', async () => (await x.last()).state === 'Stopped', 6000);
      await until('the thread is removed', async () => (await engine('hello')).threads.length === 0, 6000);
      finish(html('Calendar | 300x200', '<p>late</p>')); await sleep(300);
      assert.equal(ai.asked.length, n + 1); assert.equal(await x.piece('Calendar'), null);
      assert.equal(await p.run((id) => !!app.space.state.get('_said:' + id) || !!sessionStorage.getItem(`making:${app.address}:${id}`), id), false);
      await p.click(...(await p.find('Bar', 'textarea'))); await p.key('a', 2); await p.key('Backspace');
    } finally { finish?.(''); ai.answer = was; }
  }, 55_000);
  await check('a changed request context retires the extension turn instead of leaving a running thread', async () => {
    const n = ai.asked.length, was = ai.answer; let finish;
    ai.answer = () => new Promise((ok) => { finish = ok; });
    try {
      await x.say('Build a pocket calendar'); await until('waiting for the answer', () => !!finish, 15_000);
      const id = await p.run(() => app.canvas.works[0].id);
      await p.run(() => app.space.set({ '_piece:later': { code: '<p>Later</p>', name: 'Later' } }));
      await p.afresh();
      await until('the request is returned', () => p.run((id) => globalThis.app?.canvas.works.some((w) => w.id === id && !w.on && /context changed/.test(w.says)), id).catch(() => false), 20_000);
      await until('no abandoned thread', async () => (await engine('hello')).threads.length === 0, 6000);
      assert.equal(ai.asked.length, n + 1);
    } finally {
      finish?.(''); ai.answer = was;
      await p.inside('Bar', () => { const t = document.querySelector('textarea'); t.value = ''; t.dispatchEvent(new Event('input')); });
    }
  }, 45_000);
  await check('its owner cannot lend it, for it is not among what can be lent; nobody else hears of it', async () => {
    assert.equal(await p.run(() => app.sheet.loans.mine().flatMap((m) => app.sheet.loans.switches(m)).length), 0); const den = await start({ port: await freePort(), dir: path.join(tmp, 'ext-den'), models: false, quiet: true, name: 'Den' }); await p.run((l) => app.sheet.pair(l), den.line.replace(/\/\/[^/:]+/, '//localhost')); const link = await p.run(() => app.space.invite({ hints: { name: 'Test' } })), y = await visit('ext-bo', { home: den, url: here(link, den), who: 'Bo' });
    await until('they see each other', () => y.p.run(() => app.space.everyone().some((e) => e.name === 'Ana' && e.here))); await panel(y.p); await sleep(500); assert.equal(await y.p.run(() => app.models.all.length), 0); assert(!(await y.p.run(() => JSON.stringify(app.space.present))).includes('gpt-')); assert.doesNotMatch(await model(y.p), /gpt-|ana@/); await y.end(); await den.close(); }, 60_000);
  await check('when one model fails the next one answers, and no conversation that is over stays behind in the engine', async () => {
    const one = await p.run(() => app.models.first.id); await p.run(() => app.models.choose(null)); ai.does = { fail: one.split('|')[1] }; const n = ai.asked.length, r = await p.run(() => app.models.think({ messages: [{ role: 'user', content: 'Hi' }] })); assert.equal(r.text, TOOL()); assert.deepEqual(ai.asked.slice(n).map((q) => q.model), ['gpt-one', 'gpt-two']); ai.does = {}; await p.run((id) => app.models.choose(id), one);
    await until('nothing is left', async () => (await engine('hello')).threads.length === 0, 5000); }, 40_000);
  await check('at the limit the bar leads to the usage', async () => { ai.does = { limit: 'first' }; await p.run(() => app.sheet.toggle(false)); await x.say('a clock'); await until('it says so', () => p.inside('Bar', () => /reached a limit/.test(document.querySelector('#says').innerText) && document.querySelector('#stop').textContent === 'Manage usage'), 30_000); ai.does = {}; }, 40_000);
  await check('a sign-in that has ended says so, and one press begins the next, with the same account', async () => {
    ai.good.clear(); ai.refresh.clear(); await x.say('a clock'); await until('it says so', () => p.inside('Bar', () => /sign-in has ended/.test(document.querySelector('#says').innerText) && document.querySelector('#stop').textContent === 'Sign in again'), 30_000); await panel(p); await until('the panel too', async () => /Your ChatGPT sign-in has ended/.test(await model(p))); assert.equal(await p.run(() => app.models.all.length), 0); const n = ai.begun.length;
    await p.run(() => app.sheet.toggle(false)); await p.click(...(await p.find('Bar', '#stop', 'Sign in again'))); await until('in again', () => p.run(() => app.models.first?.only), 30_000); await panel(p); assert.equal(ai.begun.length, n + 1); assert.equal(ai.begun.at(-1).login_hint, 'ana@example.com'); await p.run(() => document.querySelectorAll('.note').forEach((n) => n.remove())); }, 60_000);
  await check('while the keys are locked it says so at once, and sends nobody to OpenAI for nothing', async () => {
    const n = ai.begun.length; await engine('protect', { passphrase: 'a long passphrase' }); await engine('lock', {}); await p.run(() => document.querySelector('[aria-controls=settings-providers][aria-expanded=false]')?.click()); await until('locked', async () => /Continue with ChatGPT/.test(await model(p))); await press(p, 'Continue with ChatGPT'); await until('it says so', async () => /Your keys are locked/.test(await model(p))); assert.equal(ai.begun.length, n); await engine('unlock', { passphrase: 'a long passphrase' }); await until('there again', () => p.run(() => app.models.first?.only), 20_000); }, 40_000);
  await check('a no at OpenAI, or a tab that is closed, changes nothing; signing out ends it there', async () => {
    await panel(p); await until('the panel says who is signed in', async () => /Sign out/.test(await model(p))); await press(p, 'Sign out'); await until('out', async () => /Continue with ChatGPT/.test(await model(p))); assert.equal(ai.revoked.length, 1); ai.does = { no: true }; await press(p, 'Continue with ChatGPT'); await until('it says so', async () => /Vici was not allowed to use your ChatGPT plan/.test(await model(p)), 20_000); assert.doesNotMatch(await model(p), /Spindle/);
    ai.does = { page: true }; await press(p, 'Continue with ChatGPT'); const t = await until('that tab', async () => (await x.c.targets()).find((t) => t.type === 'page' && t.url.includes('auth.openai.com'))); assert.equal(ai.begun.at(-1).prompt, 'consent'); await x.c.send('Target.closeTarget', { targetId: t.targetId }); await sleep(400); assert.doesNotMatch(await model(p), /undefined|null/); ai.does = {}; await press(p, 'Continue with ChatGPT'); await until('in again', () => p.run(() => app.models.first?.only), 30_000); assert.equal(ai.begun.at(-1).login_hint, 'ana@example.com'); assert.equal(await p.run(() => !!document.querySelector('.dialog')), false); }, 60_000);
  await x.end(); ai.close();
};

const only = process.argv.slice(2); for (const [name, run] of Object.entries(parts)) if (!only.length || only.includes(name)) { console.log(`\n${name}`); await run(); } done();
