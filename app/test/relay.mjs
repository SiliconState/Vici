// Two real browsers and coturn, all local. Require selected relay candidates,
// not just a successful direct connection with a TURN URL in the configuration.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import path from 'node:path';
import { check, done, freePort } from './check.mjs';
import { until } from './chrome.mjs';
import { invite, tmp, visit } from './visit.mjs';
import { flagsFor, host } from './web-host.mjs';
import { tracker } from './tracker.mjs';

await check('two browsers exchange signed changes through a local TURN relay', async () => {
  const port = await freePort(), password = randomBytes(24).toString('hex');
  const turn = spawn(process.env.TURNSERVER ?? 'turnserver', ['-n', '--no-cli', '--no-tls', '--no-dtls', '--no-multicast-peers', '--allow-loopback-peers', '--no-tcp-relay', '-L', '127.0.0.1', '-E', '127.0.0.1', '-p', String(port), '-r', 'localhost', '-a', '-u', `browser:${password}`, '--pidfile', path.join(tmp, 'turn.pid'), '--log-file', 'stdout', '--relay-threads=1'], { cwd: tmp, stdio: 'ignore' });
  await once(turn, 'spawn');
  const stopped = once(turn, 'exit');
  let web, place, a, b;
  const set = (x) => x.p.run(async (port, secret) => {
    app.sheet.toggle(true);
    const press = (label) => [...document.querySelectorAll('button')].find((b) => b.textContent === label).click();
    press('Connection options');
    const [url, user, pass, only] = document.querySelectorAll('.dialog input');
    const fields = [url, user, pass];
    if (fields.some((e) => !e.labels[0]?.textContent.trim())) throw Error('Missing visible TURN label');
    const [a, b, c] = fields.map((e) => e.getBoundingClientRect());
    if (a.bottom + 10 > b.top || (b.right + 10 > c.left && b.bottom + 10 > c.top)) throw Error('Crowded TURN fields');
    url.value = `turn:127.0.0.1:${port}?transport=udp`; user.value = 'browser'; pass.value = secret;
    only.click(); press('Save relay');
  }, port, password);
  try {
    web = await host({ kind: 'vercel' }); place = await tracker();
    const flags = flagsFor();
    for (const name of ['Ana', 'Bo']) {
      const x = await visit(`relay-${name}`, { url: web.url, flags, who: name });
      if (!a) a = x; else b = x;
      await set(x);
      await until('relay saved', () => x.p.run(() => !document.querySelector('.dialog') && app.sheet.relay.server()?.only));
      await x.p.run(() => app.sheet.toggle(false));
    }
    assert.equal(turn.exitCode, null, 'coturn must still be running');
    await a.p.run((at) => app.space.set({ '_canvas:meet': { on: false, at: [at] } }), place.url);
    const address = await a.p.run(() => app.space.address);
    const { message } = await invite(a);
    assert(!message.includes(password));
    await b.p.send('Page.navigate', { url: message.split('\n').at(-1) });
    await until('Bo joins', () => b.p.run((address) => globalThis.app?.address === address && app.space.member, address).catch(() => false), 20_000);
    await b.p.run(() => app.space.set({ 'note:relay': { text: document.title } }));
    await until('the change arrives', () => a.p.run(() => app.space.state.get('note:relay')?.text));
    for (const x of [a, b]) {
      const selected = await x.p.run(async () => {
        const { pc } = [...app.net.direct.calls.values()].find((c) => c.link);
        const stats = await pc.getStats();
        const pair = stats.get([...stats.values()].find((s) => s.type === 'transport' && s.selectedCandidatePairId).selectedCandidatePairId);
        return [stats.get(pair.localCandidateId).candidateType, stats.get(pair.remoteCandidateId).candidateType];
      });
      assert.deepEqual(selected, ['relay', 'relay']);
    }
    assert(!place.saw.some((s) => s.includes(password)));
    const tab = await a.c.open(await a.p.run(() => location.href));
    try {
      await until('new tab reads the relay', () => tab.run(() => globalThis.app?.sheet.relay.server()?.only).catch(() => false));
      await tab.run(() => {
        globalThis.notice = new Promise((resolve) => {
          const channel = new BroadcastChannel('turnRelay');
          channel.onmessage = ({ data }) => { channel.close(); resolve(data); };
        });
      });
      await a.p.run(() => { app.sheet.connection(); [...document.querySelectorAll('.dialog button')].find((b) => b.textContent === 'Forget relay').click(); });
      await until('forgotten', () => a.p.run(() => !app.sheet.relay.server()));
      assert.equal(await tab.run(() => notice), 'changed');
      await until('also forgotten in the other tab', () => tab.run(() => !app.sheet.relay.server()));
    } finally { await tab.close(); }
  } finally {
    turn.kill(); await stopped;
    await a?.end(); await b?.end(); await place?.stop(); await web?.stop();
  }
}, 50_000);
done();
