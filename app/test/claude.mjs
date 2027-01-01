// Exercise the bundled local server and owner browser. Replace only the CLI;
// no Claude account, installation, API key or network access required.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { check, done, freePort } from './check.mjs';
import { html, start, tmp, visit } from './visit.mjs';
import { until } from './chrome.mjs';

const bin = path.join(tmp, 'bin'), log = path.join(tmp, 'calls'), mode = path.join(tmp, 'mode');
const calls = () => fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(s => JSON.parse(s)) : [];
const prompts = () => calls().filter(c => c.args.includes('-p') && !c.args.includes('--input-format'));
const lists = () => calls().filter(c => c.args.includes('--input-format'));
const logins = () => calls().filter(c => c.args.includes('login'));
const set = value => fs.writeFileSync(mode, value);
fs.mkdirSync(bin); set('off');
fs.writeFileSync(path.join(bin, 'claude'), `#!${process.execPath}
const fs = require('node:fs'), args = process.argv.slice(2), cwd = process.cwd();
const mode = fs.readFileSync(${JSON.stringify(mode)}, 'utf8'), input = fs.readFileSync(0, 'utf8');
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({args, cwd, input, pid:process.pid, files:fs.readdirSync(cwd)}) + '\\n');
const say = o => console.log(JSON.stringify(o));
if (args.includes('status')) {
  const off = mode === 'off' || mode.startsWith('login:');
  say({loggedIn:!off, authMethod:off ? 'none' : mode === 'key' ? 'api_key' : 'claude.ai', apiProvider:'firstParty', email:'private@example.test'});
  if (off) process.exitCode = mode === 'login:broken' ? 2 : 1;
} else if (args.includes('login')) {
  console.log('private sign-in URL'); console.error('private diagnostic');
  const file = ${JSON.stringify(mode)};
  if (mode === 'login:wait') {
    const timer = setInterval(() => { if (fs.readFileSync(file,'utf8') !== mode) clearInterval(timer); }, 20);
  } else if (mode === 'login:success') fs.writeFileSync(file, 'ok');
  else if (mode === 'login:key') fs.writeFileSync(file, 'key');
  else if (mode === 'login:fail') process.exitCode = 1;
} else if (args.includes('--input-format')) {
  const models = [ ['default','opus-5-6'], ['opus','opus-5-6'], ['sonnet','sonnet-5-6'], ['haiku','haiku-5-5-20260201'], ['fable','fable-5-2'], ['custom','private'] ]
    .map(([value,id]) => ({ value, resolvedModel:'claude-'+id, description:'private account text' }));
  if (mode === 'older') models[0].resolvedModel = models[1].resolvedModel = 'claude-opus-5-5';
  if (mode === 'unknown') {
    models[0].resolvedModel = 'private'; models.push({value:'opus',resolvedModel:'claude-opus-9-8'});
  }
  say({type:'system',subtype:'ui_invalidate'});
  say({type:'control_response',response:{subtype:'success',request_id:'versions',response:{models,account:'private account'}}});
} else if (mode === 'progress' || mode === 'partial') {
  say({type:'system',subtype:'init',account:'private'});
  say({type:'system',subtype:'api_retry',error:'private'});
  say({type:'stream_event',event:{type:'message_start'}});
  say({type:'stream_event',event:{type:'content_block_delta',delta:{type:'thinking_delta',thinking:'private thoughts'}}});
  process.stdout.write('{"type":"stream_event",');
  setTimeout(() => {
    console.log('"event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"private draft"}}}');
    if (mode === 'progress') setTimeout(() => say({type:'result',subtype:'success',is_error:false,stop_reason:'end_turn',result:'Bonjour, café!'}), 250);
  }, 50);
} else if (mode === 'hold') setTimeout(() => {}, 20000);
else if (mode === 'junk') console.log('private diagnostic');
else if (mode.startsWith('api:')) {
  const status = Number(mode.slice(4));
  say({type:'result',subtype:'success',is_error:true,api_error_status:status,stop_reason:'stop_sequence',result:'private diagnostic ' + (status === 400 ? 'Prompt is too long' : '')});
  process.exitCode = 1;
} else {
  const bad = mode === 'fail'; console.error('private error');
  const modelUsage = mode === 'build' ? {'claude-opus-5-5':{costUSD:123}} : mode === 'mixed' ? {'claude-opus-5-5':{},'claude-haiku-5-5':{}} : mode === 'custom' ? {'claude-opus-5-5-private':{}} : undefined;
  say({type:'result',subtype:'success',modelUsage,is_error:bad,stop_reason:mode === 'cut' ? 'tool_use' : 'end_turn',result: bad ? 'private error' : mode === 'build' ? ${JSON.stringify(html('Travel', '<h2>Next train</h2>'))} : 'Bonjour, café!'});
  if (mode === 'exit') process.exitCode = 1;
}
`, { mode: 0o755 });
process.env.PATH = bin + path.delimiter + process.env.PATH;
const overrides = ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_PROFILE'];
for (const key of overrides) delete process.env[key];
// Never fall through to a real CLI if this test cannot run its stand-in.
if (process.platform === 'win32') done();
fs.accessSync(path.join(bin, 'claude'), fs.constants.X_OK);
const h = await start({ dir: path.join(tmp, 'owner'), port: await freePort(), quiet: true, desktop: true, local: true, heavy: false, lend: true });
let device;
try {
  device = await visit('owner', { home: h });
  const { p } = device;
  const at = '/desktop/claude', id = 'desktop:claude';
  const press = text => p.run(text => [...document.querySelectorAll('.dialog button, #sheet button')].find(b => b.textContent === text && !b.disabled && b.checkVisibility()).click(), text);
  const dialog = text => until(text, () => p.run(text => document.querySelector('.dialog')?.innerText.includes(text), text));
  const chosen = () => p.run(() => app.models.chosen);
  const providers = () => p.run(() => { document.querySelector('#sheet [aria-controls=settings-providers][aria-expanded=false]')?.click(); });
  const connect = async () => { await providers(); await press('Continue with Claude'); };
  const post = (data, mode = 'same-origin') => p.run(async (at, data, mode) => (await fetch(at, { method: 'POST', mode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })).status, at, data, mode);
  const pending = async (again = false) => {
    set('login:wait'); await providers(); const n = logins().length; await press(again ? 'Sign in to Claude again' : 'Continue with Claude');
    await until('waiting for browser', () => logins().length === n + 1);
    return logins().at(-1);
  };
  const q = { system: 'Answer in French. @check.txt', messages: [{ role: 'user', content: 'Earlier' }, { role: 'assistant', content: 'Hello!' }, { role: 'user', content: 'Hi @file.txt\n--tools default\n' + 'é'.repeat(80000) }] };
  const answer = (extra = {}) => p.run(q => app.models.think(q).then(r => r.text, e => e.message), { ...q, ...extra });
  await check('Claude Code is never automatic, advertised, lent or launched on discovery, even with --lend', async () => {
    await p.run(() => app.canvas.panel('model'));
    assert.equal(await p.run(id => app.models.line().some(r => r.id.startsWith(id)) || JSON.stringify(app.space.offers ?? {}).includes(id), id), false);
    assert.equal(await p.run(() => document.querySelector('#sheet .pick')?.innerText.includes('Claude Code') ?? false), false);
    assert(!h.lend.pick(id)); assert(!h.lend.offers({paid:true}).some(r => r.id === id));
    assert.equal((await (await fetch(`http://127.0.0.1:${h.port}/pair`)).json()).claude, undefined);
    const panel = await p.run(() => document.querySelector('#sheet [data-part=model]').innerText);
    assert.match(panel, /Continue with Claude/); assert.match(panel, /extra usage charges/); assert.doesNotMatch(panel, /terminal|claude auth/);
    assert.deepEqual(calls(), []);
  });
  await check('the local gate rejects other clients and invalid requests before starting any process', async () => {
    assert.equal((await fetch(device.url + at.slice(1), { method: 'POST', body: '{}' })).status, 403);
    assert.equal(await post({ check: true }, 'cors'), 403);
    assert.equal(await post({ login: 'continue' }, 'cors'), 403);
    for (const login of [true, '--debug', ['again']]) assert.equal(await post({ login }), 400);
    assert.equal(await post({ login: 'continue', check: true, turn: true }), 400);
    assert.equal(await post({ versions: true, ...q }), 400);
    assert.equal(await post({ versions: 'true' }), 400);
    assert.equal(await post({ versions: true }, 'cors'), 403);
    assert.equal(await post(q), 412);
    for (const data of [{}, { ...q, effort: '--debug' }, { ...q, messages: [null] }, { ...q, model: '--debug' }, { ...q, model: ['opus'] }, { ...q, model: 'claude-opus-9-8' }, { ...q, model: 'claude-opus-5-6 --debug' }, { ...q, effort: 'ultracode' }]) assert.equal(await post(data), 400);
    assert.deepEqual(calls(), []);
  });
  await check('when missing, Claude Code has an installation link and a retry, not a terminal instruction', async () => {
    await p.run(() => {
      const original = window.fetch;
      window.fetch = (...args) => {
        if (args[0] !== '/desktop/claude') return original(...args);
        window.fetch = original; return Promise.resolve(new Response('{}', { status: 404 }));
      };
    });
    await connect(); await dialog('Get Claude Code');
    assert.equal(await p.run(() => document.querySelector('.dialog a').href), 'https://code.claude.com/docs/en/setup');
    await press('Cancel'); assert.deepEqual(calls(), []);
  });
  await check('only the owner can start one login at a time; closing the dialog cancels the process', async () => {
    const { pid, cwd, args, files, input } = await pending();
    assert.deepEqual(args, ['--safe-mode', 'auth', 'login', '--claudeai']);
    assert.deepEqual(files, []); assert.equal(input, '');
    await dialog('browser'); assert.equal(await post({ login: 'again' }), 429);
    await press('Cancel');
    await until('login stopped', () => { try { process.kill(pid, 0); return false; } catch { return !fs.existsSync(cwd); } });
    assert.equal(await chosen(), null); assert.equal(logins().length, 1);
  });
  await check('browser sign-in shows progress and can restart in place without leaving two login processes', async () => {
    const before = logins().length, { cwd } = await pending();
    try {
      await dialog('Open browser again');
      const view = await p.run(() => document.querySelector('.dialog').innerText);
      assert.match(view, /Open browser again/); assert.doesNotMatch(view, /Checking Claude Code|private/);
      await press('Open browser again');
      await until('one fresh attempt', () => !fs.existsSync(cwd) && logins().length === before + 2);
      assert.equal(await chosen(), null);
    } finally {
      await press('Cancel'); await until('no sign-in left', () => !fs.existsSync(logins().at(-1).cwd));
    }
  });
  await check('a failed status command cannot start a browser even if it printed signed-out JSON', async () => {
    set('login:broken'); const before = logins().length;
    const result = await post({ login: 'continue' });
    assert.equal(logins().length, before); assert.equal(result, 502);
  });
  await check('an interrupted Desktop connection gives a useful retry without a model switch', async () => {
    await p.run(() => {
      const original = window.fetch;
      window.fetch = (...args) => {
        if (args[0] !== '/desktop/claude') return original(...args);
        window.fetch = original; return Promise.reject(new TypeError('Failed to fetch'));
      };
    });
    await connect(); await dialog('Try again');
    const message = await p.run(() => document.querySelector('.dialog [role=status]').innerText);
    await press('Cancel'); assert.equal(await chosen(), null); assert.match(message, /Desktop/);
  });
  await check('a missing sign-in confirmation cannot select a model', async () => {
    await p.run(() => {
      const original = window.fetch;
      window.fetch = (...args) => {
        if (args[0] !== '/desktop/claude') return original(...args);
        window.fetch = original; return Promise.resolve(Response.json({}));
      };
    });
    await connect(); await dialog('confirm your Claude sign-in'); await press('Cancel');
    assert.equal(await chosen(), null);
  });
  await check('the selection transaction respects a newer saved choice, local-only and cancellation', async () => {
    const outcome = await p.run(async id => {
      const { kv } = app.sheet, stop = new AbortController(), result = [];
      const attempt = async () => { await kv.chooseOnline(id, null, stop.signal); result.push((await kv.get('model')) ?? null); };
      const policy = await kv.get('modelPolicy');
      try {
        await kv.set('model', 'other'); await attempt();
        await kv.set('model', null); await kv.set('modelPolicy', { localOnly: true }); await attempt();
        await kv.set('modelPolicy', policy); stop.abort(); await attempt();
      } finally { await kv.set('model', null); await kv.set('modelPolicy', policy); }
      return result;
    }, id);
    assert.deepEqual(outcome, ['other', null, null]);
  });
  await check('a new provider form cancels the old login without losing the new draft', async () => {
    const { cwd } = await pending();
    await press('Use a key');
    await p.run(() => { document.querySelector('#sheet [aria-label="Your key"]').value = 'test draft'; });
    set('ok'); await until('old login closed', () => !fs.existsSync(cwd));
    await until('no login dialog', () => p.run(() => !document.querySelector('.dialog')));
    const draft = await p.run(() => document.querySelector('#sheet [aria-label="Your key"]')?.value);
    const model = await chosen();
    await p.run(async () => { await app.models.choose(null); app.sheet.choice.show(null); });
    assert.equal(draft, 'test draft'); assert.equal(model, null);
  });
  await check('local-only and a changed model choice win even during browser sign-in', async () => {
    await pending(); await p.run(() => app.models.policy({ localOnly: true })); set('ok');
    await dialog('Only models on this device'); await press('Cancel'); assert.equal(await chosen(), null);
    const before = calls().length;
    await connect(); await dialog('Only models on this device'); await press('Cancel');
    assert.equal(calls().length, before); await p.run(() => app.models.policy({ localOnly: false }));
    await pending(); await p.run(() => app.models.choose('other')); set('ok');
    await dialog('choice changed'); await press('Cancel'); assert.equal(await chosen(), 'other');
    await p.run(() => app.models.choose(null));
  });
  await check('login failure or a signed-out or key result never selects Claude or exposes diagnostics', async () => {
    set('login:fail'); await connect(); await dialog('didn’t finish');
    assert.equal(await chosen(), null); set('off'); await press('Try again'); await dialog('didn’t finish');
    assert.equal(await chosen(), null); set('login:key'); await press('Try again'); await dialog('another provider');
    const before = logins().length; await press('Try again'); await dialog('another provider');
    assert.equal(logins().length, before); assert.equal(await chosen(), null);
    assert(!await p.run(() => document.querySelector('.dialog').innerText.includes('private')));
    await press('Cancel');
  });
  await check('a failed preference write can be retried without a reload or a second browser sign-in', async () => {
    const before = logins().length; set('login:success');
    await p.run(() => {
      const { kv } = app.sheet, original = kv.chooseOnline;
      kv.chooseOnline = async () => { kv.chooseOnline = original; throw Error('save failed'); };
    });
    try {
      await connect(); await dialog('Try again'); assert.equal(await chosen(), null);
      await press('Try again');
      await until('retried', () => p.run(() => !document.querySelector('.dialog') || !document.querySelector('.dialog .primary').hidden));
      assert.equal(await chosen(), id); assert.equal(logins().length, before + 1);
    } finally { await p.run(async () => { await app.models.choose(null); app.sheet.choice.show(null); }); }
  });
  await check('one click opens sign-in only when needed, checks again and selects Default without a prompt', async () => {
    const before = calls().length; set('login:success'); await connect();
    await until('signed in', async () => await chosen() === id);
    const status = ['--safe-mode', 'auth', 'status', '--json'];
    assert.deepEqual(calls().slice(before, before + 3).map(c => c.args), [status, ['--safe-mode', 'auth', 'login', '--claudeai'], status]);
    await until('version choices', () => p.run(() => document.querySelector('.families')?.innerText.includes('Opus 5.6')));
    assert.deepEqual(prompts(), []);
    await p.run(() => [...document.querySelectorAll('#sheet .pick span')].find(s => s.textContent === 'Automatic').click());
    await until('back to Automatic', () => p.run(() => !app.models.chosen && document.querySelector('#sheet').innerText.includes('Continue with Claude')));
  });
  await check('an existing Claude sign-in takes one click and no browser, prompt or account details', async () => {
    const before = calls().length; await connect();
    await until('selected', async () => await chosen() === id);
    assert.deepEqual(prompts(), []);
    assert.deepEqual(calls()[before].args, ['--safe-mode', 'auth', 'status', '--json']);
    assert.deepEqual(await p.run(() => { const {near, only, free} = app.models.first; return [near, only, free]; }), [3, true, false]);
    assert(!await p.run(() => document.body.innerText.includes('private@example.test')));
  });
  await check('Claude versions are from initialize alone; no prompt, descriptions or account data enter the picker', async () => {
    await until('version check', () => p.run(() => document.querySelector('.families')?.innerText.includes('Opus 5.6')));
    const { args, input } = lists().at(-1);
    assert.deepEqual(JSON.parse(input), { type: 'control_request', request_id: 'versions', request: { subtype: 'initialize' } });
    for (const flag of ['--safe-mode', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence']) assert(args.includes(flag));
    assert.equal(args[args.indexOf('--tools') + 1], '');
    assert.deepEqual(await p.run(() => [...document.querySelectorAll('.family .pick')].map(x => x.innerText)), ['Default · Opus 5.6', 'Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5', 'Fable 5.2']);
    assert.deepEqual(await p.run(() => app.sheet.choice.versions), {default:'Opus 5.6',opus:'Opus 5.6',sonnet:'Sonnet 5.6',haiku:'Haiku 5.5',fable:'Fable 5.2'});
    assert.equal(prompts().length, 0);
    assert.match(await p.run(() => document.querySelector('[data-part=model] h3').innerText), /Claude.*Default · Opus 5.6/);
  });
  await check('prompt goes only on stdin without file references, tools or persistence; return only the answer', async () => {
    await p.run(() => app.models.setEffort('high'));
    assert.equal(await answer(), 'Bonjour, café!'); assert.equal(prompts().length, 1);
    const { args, input, cwd, files } = prompts()[0];
    assert.deepEqual(files, []); assert.notEqual(cwd, process.cwd()); assert(!args.includes('--model'));
    await until('working folder removed', () => !fs.existsSync(cwd));
    for (const flag of ['-p', '--safe-mode', '--disable-slash-commands', '--strict-mcp-config', '--no-session-persistence']) assert(args.includes(flag));
    assert(args.includes('--include-partial-messages') && args.includes('--verbose'));
    for (const [flag, value] of [['--tools',''], ['--effort','high'], ['--output-format','stream-json'], ['--permission-mode','dontAsk']]) assert.equal(args[args.indexOf(flag) + 1], value);
    assert(!args.join(' ').includes('Earlier')); assert(!input.includes('@')); assert.deepEqual(JSON.parse(input), q);
  });
  await check('sign-out, a switch to a key, local-only, free-only and a request for someone else cannot use the route', async () => {
    const count = logins().length;
    set('off'); assert.match(await answer(), /Sign in to Claude again/); assert.equal(logins().length, count);
    set('key'); assert.match(await answer(), /another provider/);
    set('ok'); const before = calls().length;
    for (const flags of [{ anyone: true }, { freeOnly: true }]) assert.notEqual(await answer(flags), 'Bonjour, café!');
    await p.run(() => app.models.policy({localOnly:true})); assert.match(await answer(), /device only/i);
    await p.run(() => app.models.policy({localOnly:false})); assert.equal(calls().length, before); assert.equal(prompts().length, 1);
  });
  await check('an API key or custom endpoint in the desktop environment blocks the subscription route', async () => {
    const before = prompts().length;
    for (const key of overrides) {
      process.env[key] = 'unused';
      try { assert.match(await answer(), /another provider/); } finally { delete process.env[key]; }
    }
    assert.equal(prompts().length, before);
  });
  await check('failed, malformed, nonzero and incomplete replies never become tool code or leak diagnostics', async () => {
    for (const [mode, expected] of [['fail', /did not finish/], ['junk', /expected JSON/], ['exit', /did not finish/], ['cut', /without a complete answer/]]) {
      set(mode); const before = prompts().length, result = await answer();
      assert.match(result, expected); assert.doesNotMatch(result, /private/); assert.equal(prompts().length, before + 1);
    }
  });
  await check('a CLI result marked success with an API error gives a safe reason and is never retried', async () => {
    for (const [status, expected] of [[401, /sign-in/], [403, /access/], [404, /access/], [429, /rate or usage limit/], [400, /too long/], [529, /service error/]]) {
      set(`api:${status}`); const before = prompts().length, result = await answer();
      assert.match(result, expected); assert.doesNotMatch(result, /private/); assert.equal(prompts().length, before + 1);
    }
  });
  await check('selecting a Claude model sends only its alias and its own slider level, including Extra high and Max', async () => {
    set('ok');
    const pick = async name => {
      await p.run(name => [...document.querySelectorAll('.family .pick span')].find(s => s.textContent.startsWith(name)).click(), name);
      await until(name, () => p.run(name => app.models.first?.name === `Claude Code · ${name}`, name));
    };
    const slide = async (n, effort, label) => {
      assert.equal(await p.run(n => {
        const input = document.querySelector('#sheet .effort input'); input.value = n;
        input.dispatchEvent(new Event('input')); input.dispatchEvent(new Event('change'));
        return input.ariaValueText;
      }, n), label);
      await until(label, () => p.run(e => app.models.effort() === e, effort));
    };
    for (const [name, n, effort, label] of [['Sonnet', 4, 'xhigh', 'Extra high'], ['Opus', 5, 'max', 'Max']]) {
      await pick(name); assert.equal(await p.run(() => app.models.effort()), 'auto');
      await slide(n, effort, label);
      assert.equal(await answer(), 'Bonjour, café!');
      const { args, input } = prompts().at(-1);
      assert.deepEqual(args.slice(-4), ['--model', name.toLowerCase(), '--effort', effort]); assert.deepEqual(JSON.parse(input), q);
    }
    await pick('Haiku'); assert.equal(await answer(), 'Bonjour, café!');
    assert.deepEqual(prompts().at(-1).args.slice(-2), ['--model', 'haiku']); assert(!prompts().at(-1).args.includes('--effort'));
    await pick('Fable'); assert.equal(await p.run(() => app.models.effort()), 'auto');
    await pick('Default'); assert.equal(await p.run(() => app.models.effort()), 'high');
    await pick('Opus'); assert.equal(await p.run(() => app.models.effort()), 'max');
  });
  await check('exact versions go to Claude Code unchanged, separately from a family and its effort', async () => {
    const select = async model => {
      await p.run(model => {
        const pick = document.querySelector('[aria-label="Exact Claude version"]');
        pick.focus(); pick.value = 'desktop:claude:' + model; pick.dispatchEvent(new Event('change'));
      }, model);
      await until(model, () => p.run(model => app.models.chosen === 'desktop:claude:' + model && !document.querySelector('.families input:checked'), model));
      assert.equal(await p.run(() => document.activeElement.ariaLabel), 'Exact Claude version');
    };
    set('older'); await p.afresh();
    await until('family is restored', () => p.run(() => globalThis.app?.models.first?.alias === 'opus' && app.canvas.frames.size >= 5));
    await p.run(() => app.canvas.panel('model')); await press('Check versions');
    await until('older picker', () => p.run(() => document.querySelector('.families input:checked')?.ariaLabel === 'Claude Code · Opus 5.5'));
    assert.deepEqual(await p.run(() => [...document.querySelectorAll('.family option:enabled')].map(o => o.textContent)), ['Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5', 'Fable 5.2']);
    for (const model of ['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-5-6']) {
      await select(model);
      assert.equal(await p.run(() => app.models.effort()), 'auto');
      assert.equal(await answer(), 'Bonjour, café!');
      assert.deepEqual(prompts().at(-1).args.slice(-2), ['--model', model]);
    }
    assert.deepEqual(await p.run(() => [document.querySelector('.families input[value="desktop:claude:opus"]').ariaLabel, document.querySelector('[data-part=model] h3 small').textContent]), ['Claude Code · Opus 5.5', 'Claude · Opus 5.6']);
    await p.run(() => app.models.setEffort('xhigh'));
    assert.equal(await p.run(async q => (await app.models.think(q)).model, q), 'Claude Code · Opus 5.6 (requested)');
    assert.deepEqual(prompts().at(-1).args.slice(-4), ['--model', 'claude-opus-5-6', '--effort', 'xhigh']);
    set('build'); assert.equal(await p.run(async q => (await app.models.think(q)).model, q), 'Claude Code · Opus 5.5');
    const before = prompts().length; set('api:403'); assert.match(await answer(), /access/);
    assert.equal(prompts().length, before + 1); assert.equal(await chosen(), `${id}:claude-opus-5-6`);
    set('ok'); await p.afresh();
    await until('exact version is restored', () => p.run(() => globalThis.app?.models.first?.exact === 'Opus 5.6' && app.canvas.frames.size >= 5));
    await p.run(() => app.canvas.panel('model'));
    assert.deepEqual(await p.run(() => [app.models.effort(), document.querySelector('.family select').value, document.querySelector('[data-part=model] h3 small').textContent]), ['xhigh', `${id}:claude-opus-5-6`, 'Claude · Opus 5.6']);
    await p.run(() => document.querySelector('.families input[value="desktop:claude:opus"]').click());
    await until('family effort is restored', () => p.run(() => app.models.effort() === 'max' && document.querySelector('.family select').value === ''));
  });
  await check('an explicit sign-in can refresh a rejected account without resetting the model or replaying a prompt', async () => {
    const before = logins().length; set('api:401'); assert.match(await answer(), /Sign in to Claude again/);
    assert.equal(logins().length, before); const turns = prompts().length;
    set('ok'); await providers(); await press('Sign in to Claude again');
    await until('signed in again', async () => logins().length === before + 1 && await p.run(() => !document.querySelector('.dialog')));
    assert.equal(await chosen(), id + ':opus'); assert.equal(await p.run(() => app.models.effort()), 'max');
    assert.equal(prompts().length, turns);
  });
  await check('an account refresh blocks new turns and invalidates checks made before sign-in', async () => {
    set('ok'); const before = prompts().length;
    const ticket = await p.run(async () => (await (await fetch('/desktop/claude', { method:'POST', mode:'same-origin', headers:{'Content-Type':'application/json'}, body:JSON.stringify({check:true,turn:true}) })).json()).ticket);
    assert(ticket); const { cwd } = await pending(true);
    const during = await post({ check: true, turn: true });
    set('ok'); await until('refresh finished', () => !fs.existsSync(cwd));
    await until('back to desktop', () => p.run(() => !document.querySelector('.dialog')));
    const after = await post({ ...q, ticket });
    assert.deepEqual([during, after, prompts().length - before], [429, 412, 0]);
  });
  await check('the chosen alias and effort survive reload without launching a CLI or lending the route', async () => {
    const before = calls().length; await p.afresh();
    await until('Opus is back', () => p.run(() => globalThis.app?.models.first?.id === 'desktop:claude:opus' && app.canvas.frames.size >= 5));
    assert.equal(await p.run(() => app.models.effort()), 'max');
    assert.equal(await p.run(() => JSON.stringify(app.space.offers ?? {}).includes('desktop:claude')), false);
    assert.equal(calls().length, before);
  });
  await check('only the owner opens the version check, and unknown or conflicting entries can be checked again', async () => {
    set('unknown'); const before = calls().length;
    await p.run(() => app.canvas.panel('model'));
    assert.equal(await p.run(() => !!app.sheet.choice.lookup), false);
    assert.equal(calls().length, before);
    await press('Check versions');
    await until('unambiguous versions only', () => p.run(() => !!app.sheet.choice.versions?.haiku));
    assert.deepEqual(await p.run(() => [...document.querySelectorAll('.family .pick')].slice(0,2).map(x => x.innerText)), ['Default', 'Opus']);
    set('ok'); await press('Check versions');
    await until('known again', () => p.run(() => document.querySelector('.families').innerText.includes('Opus 5.6')));
    await p.run(() => { document.querySelector('[aria-controls=settings-model]').click(); app.sheet.toggle(false); });
  });
  await check('the owner sees a compact summary and can unfold the model with the keyboard without losing focus', async () => {
    await p.run(() => { document.querySelector('#home').click(); document.querySelector('[aria-controls=settings-model]').focus(); });
    assert.deepEqual(await p.run(() => [document.activeElement.ariaExpanded, document.querySelector('#settings-model').hidden, document.querySelector('[data-part=model] h3 small').textContent]), ['false', true, 'Claude · Opus 5.6']);
    await p.key('Enter'); await p.run(() => app.sheet.draw());
    assert.deepEqual(await p.run(() => [document.activeElement.getAttribute('aria-controls'), document.activeElement.ariaExpanded, document.querySelector('.family :checked').ariaLabel, document.querySelector('#settings-providers').hidden]), ['settings-model', 'true', 'Claude Code · Opus 5.6', true]);
    await p.run(() => app.sheet.toggle(false));
  });
  await check('missing, private or ambiguous usage cannot fabricate a version for the answer', async () => {
    for (const mode of ['ok', 'mixed', 'custom']) {
      set(mode); assert.equal(await p.run(async q => (await app.models.think(q)).model, q), 'Claude Code · Opus');
    }
  });
  await check('Make builds a real sealed tool from the answer; only one check can authorize each turn', async () => {
    set('build'); const before = prompts().length;
    await p.run(() => app.sheet.toggle(false));
    const result = await device.build('Make a Travel tool'); assert(result.ok, result.says);
    await until('Travel is running', async () => (await device.seen('Travel')).includes('Next train'));
    assert.equal(prompts().length, before + 1);
    assert.equal(await p.run(() => app.canvas.chat.items().findLast(i => i.text === 'Make a Travel tool').model), 'Claude Code · Opus 5.5');
    assert.equal(await chosen(), id + ':opus');
    set('ok');
    assert.deepEqual(await p.run(async q => {
      const post = body => fetch('/desktop/claude', { method: 'POST', mode: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const { ticket } = await (await post({ check: true, turn: true })).json();
      return Promise.all([1, 2].map(async () => (await post({ ...q, ticket })).status)).then(list => list.sort());
    }, q), [200, 412]);
    assert.equal(prompts().length, before + 2);
  });
  await check('the bar offers sign-in where the request failed and keeps the draft without resending it', async () => {
    set('off'); const before = logins().length, turns = prompts().length, words = 'Make a time zone clock';
    await device.nobody(); await device.say(words); await device.idle();
    assert.equal(logins().length, before);
    const bar = () => p.inside('Bar', () => [document.querySelector('#stop').innerText, document.querySelector('textarea').value]);
    assert.deepEqual(await bar(), ['Sign in to Claude', words]);
    set('login:success'); await p.click(...await p.find('Bar', '#stop'));
    await until('signed in from the bar', async () => logins().length === before + 1 && await p.run(() => !document.querySelector('.dialog')));
    assert.equal((await bar())[1], words); assert.equal(await chosen(), id + ':opus');
    assert.equal(await p.inside('Bar', () => document.querySelector('#says').hidden), true, 'the sign-in warning must go away');
    assert.equal(prompts().length, turns);
  });
  await check('a saved private error from the terminal-only build offers a working sign-in instead', async () => {
    await p.run(() => {
      app.canvas.remember('legacy', { text: 'My old draft', at: Date.now(), ok: false, made: [], says: 'Sign in with your Claude account in a terminal: claude auth login. Then try again.' });
      app.canvas.panel('chat');
    });
    const last = () => p.run(() => [...document.querySelectorAll('.turn')].find(t => t.innerText.includes('My old draft'))?.innerText);
    await until('old draft in chat', last);
    assert.doesNotMatch(await last(), /terminal|claude auth/);
    const before = logins().length; set('login:wait');
    await p.run(() => [...document.querySelectorAll('.turn button')].findLast(b => b.textContent === 'Sign in to Claude').click());
    await until('sign-in from the old error', () => logins().length === before + 1);
    await press('Cancel'); await until('closed', () => !fs.existsSync(logins().at(-1).cwd));
  });
  await check('only progress reaches the owner before a verified result, never drafts, diagnostics or thoughts', async () => {
    set('progress'); const before = prompts().length;
    const result = await p.run(async q => {
      const original = window.fetch, status = [], text = []; let wire;
      window.fetch = async (...args) => {
        const response = await original(...args);
        if (args[0] === '/desktop/claude' && response.status === 202) wire = response.clone().text();
        return response;
      };
      try {
        const answer = await app.models.think({ ...q, onStatus: s => status.push(s), onText: t => text.push(t) });
        return { status, text: text.join(''), answer: answer.text, wire: await wire };
      } finally { window.fetch = original; }
    }, q);
    assert.match(result.status.join(' '), /Claude Code retrying.*Claude responding.*Claude thinking.*Claude writing · 13 characters/);
    assert.equal(result.status.at(-1), null); assert.equal(result.text, 'Bonjour, café!'); assert.equal(result.answer, result.text);
    assert.doesNotMatch(JSON.stringify(result), /private/); assert.equal(prompts().length, before + 1);
    set('partial'); assert.match(await answer(), /expected JSON/); assert.equal(prompts().length, before + 2);
  });
  await check('a stalled check and a stalled answer are distinct and never replay the prompt', async () => {
    const results = await p.run(async q => {
      const original = window.fetch, errors = [];
      try {
        for (const check of [true, false]) {
          let calls = 0;
          window.fetch = (...args) => {
            if (args[0] !== '/desktop/claude') return original(...args);
            calls++;
            if (check) return Promise.resolve(Response.json({}, {status:504}));
            if (calls === 1) return Promise.resolve(Response.json({ ticket:'one' }));
            return Promise.resolve(Response.json({status:502,body:{reason:'idle'}}, {status:202}));
          };
          errors.push([await app.models.think(q).catch(e => e.message), calls]);
        }
      } finally { window.fetch = original; }
      return errors;
    }, q);
    assert.match(results[0][0], /sign-in.*No prompt sent/); assert.match(results[1][0], /No progress.*Auto effort/);
    assert.deepEqual(results.map(r => r[1]), [1, 2]);
  });
  await check('the local request shows when it is waiting for Claude and can still be stopped', async () => {
    set('hold'); const before = prompts().length;
    await p.run(() => { app.canvas.chat.toggle(false); });
    const waiting = device.build('Make a tiny world clock');
    await until('waiting for Claude', () => prompts().length === before + 1);
    try {
      await until('elapsed time in the bar', () => p.inside('Bar', () => /Waiting for Claude · [1-9]\d* s/.test(document.querySelector('#says p').innerText)));
      assert.equal(await p.run(() => app.canvas.works[0].state), 'Thinking', 'do not announce the private provider to other people');
    } finally {
      await p.run(() => app.canvas.stopWork(app.canvas.works[0].id));
      assert.equal((await waiting).ok, false);
      await until('process stopped', () => !fs.existsSync(prompts().at(-1).cwd));
    }
  });
  await check('a missing ticket stops the prompt before it leaves the window', async () => {
    const result = await p.run(async q => {
      const original = window.fetch, bodies = [];
      window.fetch = (...args) => {
        if (args[0] !== '/desktop/claude') return original(...args);
        bodies.push(Object.keys(JSON.parse(args[1].body))); return Promise.resolve(Response.json({}));
      };
      try { return [await app.models.think(q).catch(e => e.message), bodies]; }
      finally { window.fetch = original; }
    }, q);
    assert.match(result[0], /No prompt sent/); assert.deepEqual(result[1], [['check', 'turn']]);
  });
  await check('a permission withdrawn during the account check stops the prompt before handoff', async () => {
    set('ok'); const before = prompts().length;
    const result = await p.run(async q => {
      const original = window.fetch; let changed = false;
      window.fetch = async (...args) => {
        const r = await original(...args);
        if (args[0] === '/desktop/claude' && JSON.parse(args[1].body).check) changed = true;
        return r;
      };
      try {
        return await app.models.think({ ...q, checkPermission: () => { if (changed) throw Error('revoked'); } }).catch(e => e.message);
      } finally { window.fetch = original; }
    }, q);
    assert.equal(result, 'revoked'); assert.equal(prompts().length, before);
  });
  await check('Stop kills the running process and removes the working folder', async () => {
    set('hold'); const before = prompts().length;
    await p.run(q => { window.stopClaude = new AbortController(); window.pendingClaude = app.models.think({ ...q, signal:stopClaude.signal }).catch(e => e.name); }, q);
    await until('running', () => prompts().length > before); const { pid, cwd } = prompts().at(-1);
    const refresh = await post({ login: 'again' });
    assert.equal(await p.run(() => { stopClaude.abort(); return pendingClaude; }), 'AbortError');
    await until('gone', () => { try { process.kill(pid, 0); return false; } catch { return !fs.existsSync(cwd); } });
    assert.equal(refresh, 429, 'cannot change the account during a prompt');
  });
  await check('Automatic during a repair or final permission check cannot reuse a previous explicit choice', async () => {
    set('ok'); const before = calls().length;
    const errors = await p.run(async q => {
      const m = app.models, route = m.first;
      const first = await m.think({ ...q, checkPermission: () => m.choose(null) }).catch(e => e.message);
      const repair = await m.think({ ...q, talk: {route} }).catch(e => e.message);
      return [first, repair];
    }, q);
    for (const e of errors) assert.match(e, /model changed/);
    assert.equal(calls().length, before);
  });
} finally { await device?.end(); await h.close(); }
done();
