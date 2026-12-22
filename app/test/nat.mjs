// Two homes, each behind a router of its own, and a machine on the internet between them. Everything is made inside this computer, with the
// network parts of Linux itself, so the routers are real ones; it needs no rights and leaves nothing behind. Not on other systems.
import assert from 'node:assert/strict'; import { execFileSync, spawnSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
const inside = process.env.NAT_INSIDE;
if (!inside) { // begin again in a small world of its own, where this program may make networks
  const able = process.platform === 'linux' && spawnSync('unshare', ['-Urnm', 'sh', '-c', 'mount -t tmpfs none /run && ip link add x type bridge && nft list ruleset'], { stdio: 'ignore' }).status === 0;
  if (!able) { console.log('  skipped: this system lets nobody make networks\n0 passed'); process.exit(0); }
  process.exit(spawnSync('unshare', ['-Urnm', '--kill-child', process.execPath, ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, NAT_INSIDE: '1' } }).status ?? 1);
}
const { check, done, freePort } = await import('./check.mjs'), { sleep, until } = await import('./chrome.mjs'), { tmp, visit } = await import('./visit.mjs'), { start } = await import('../dist/home.mjs');
const sh = (line) => execFileSync('sh', ['-ec', line], { stdio: ['ignore', 'pipe', 'pipe'] }).toString(), only = process.argv.slice(2);
sh('mount -t tmpfs none /run; mkdir /run/netns; ip link set lo up; ip link add net type bridge; ip addr add 203.0.113.10/24 dev net; ip link set net up');
/** A home: a router with one address outside, and one computer behind it. All homes use the same addresses inside, as real ones do. */
const NAT = { usual: 'masquerade', strict: 'masquerade random' }; let homes = 0;
function household(kind, { udp = true, slow = 0 } = {}) {
  const n = ++homes, at = 20 + n, ns = (x, c) => `nsenter --net=/run/netns/${x} ${c}`, lines = [`ip netns add r${n}`, `ip netns add h${n}`, `ip link add w${n} type veth peer name wan netns r${n}`, `ip link set w${n} master net up`, ns('r' + n, `ip link add lan type veth peer name eth netns h${n}`), ns('r' + n, `ip addr add 203.0.113.${at}/24 dev wan`), ns('r' + n, 'ip addr add 192.168.1.1/24 dev lan'), ...['lo', 'wan', 'lan'].map((d) => ns('r' + n, `ip link set ${d} up`)), ns('h' + n, 'ip addr add 192.168.1.50/24 dev eth'), ...['lo', 'eth'].map((d) => ns('h' + n, `ip link set ${d} up`)), ns('h' + n, 'ip route add default via 192.168.1.1'), ns('r' + n, 'sysctl -qw net.ipv4.ip_forward=1')];
  for (const l of lines) sh(l); fs.writeFileSync(`/run/r${n}.nft`, `
table ip nat {
  chain out {
    type nat hook postrouting priority 100
    oifname "wan" ${NAT[kind]}
  }
}
table ip filter {
  chain through {
    type filter hook forward priority 0; policy drop
    ${udp ? '' : 'meta l4proto udp drop'}
    ct state established,related accept
    iifname "lan" accept
  }
  chain me {
    type filter hook input priority 0; policy drop
    ct state established,related accept
    iifname "lan" accept
  }
}
`); sh(ns('r' + n, `nft -f /run/r${n}.nft`));
  if (slow) for (const [x, d] of [['r' + n, 'wan'], ['r' + n, 'lan']]) sh(ns(x, `tc qdisc add dev ${d} root netem delay ${slow / 2}ms`));
  const file = path.join(tmp, `browser-${n}`); fs.writeFileSync(file, `#!/bin/sh\nexec nsenter --net=/run/netns/h${n} "${process.env.REAL_CHROME ?? '/usr/bin/google-chrome'}" "$@"\n`, { mode: 0o755 }); return { n, chrome: file };
}
/** A computer on the same network as the machine, with no way out to anywhere. */
function roommate() { const n = ++homes; for (const l of [`ip netns add h${n}`, `ip link add w${n} type veth peer name eth netns h${n}`, `ip link set w${n} master net up`, ...['ip addr add 203.0.113.' + (100 + n) + '/24 dev eth', 'ip link set lo up', 'ip link set eth up'].map((c) => `nsenter --net=/run/netns/h${n} ${c}`)]) sh(l); const file = path.join(tmp, `browser-${n}`); fs.writeFileSync(file, `#!/bin/sh\nexec nsenter --net=/run/netns/h${n} "${process.env.REAL_CHROME ?? '/usr/bin/google-chrome'}" "$@"\n`, { mode: 0o755 }); return { n, chrome: file }; }
/** How long a word takes from this home to the machine and back, in milliseconds. */
const away = (place) => +/= [\d.]+\/([\d.]+)/.exec(sh(`nsenter --net=/run/netns/h${place.n} ping -c 3 -i 0.2 -q 203.0.113.10`))[1];
const at = (place, name, o) => { process.env.CHROME = place.chrome; return visit(name, o); }, lines = (x) => x.p.run(() => [...app.space.links].map((l) => l.kind)), direct = (x) => until('a line of their own', async () => (await lines(x)).includes('direct'), 12_000);
const write = (x, text) => x.p.run((t) => app.space.set({ ['task:' + t.replace(/\W/g, '')]: { title: t } }), text), reads = (x, text, ms) => until(`“${text}” arrives`, () => x.p.run((t) => app.space.state.list('task').some((r) => r.title === t), text), ms);
async function meet(name, a, b) {
  const port = await freePort(), home = await start({ port, dir: path.join(tmp, name), models: false, quiet: true, name: 'Rented' }), url = `http://203.0.113.10:${port}/`, ana = await at(a, name + '-ana', { url }); await ana.p.run((l) => app.sheet.pair(l), home.line);
  const link = await ana.p.run(async () => { app.sheet.toggle(true); await app.sheet.invite(); const v = [...document.querySelectorAll('#sheet input')].map((i) => i.value).find((i) => i.includes('~')); app.sheet.toggle(false); return v; }), bo = await at(b, name + '-bo', { url: link, who: 'Bo' });
  await write(ana, 'from Ana'); await reads(bo, 'from Ana'); await write(bo, 'from Bo'); await reads(ana, 'from Bo'); return { home, ana, bo, end: async () => { await home.close().catch(() => {}); await ana.c.kill(); await bo.c.kill(); } };
}
const tests = {
  usual: () => check('two homes with usual routers: a line of their own, which stays when the machine between them is gone', async () => { const m = await meet('usual', household('usual'), household('usual')); await direct(m.ana); await direct(m.bo); await m.home.close(); await sleep(300); await write(m.ana, 'still here'); await reads(m.bo, 'still here', 3000); await write(m.bo, 'me too'); await reads(m.ana, 'me too', 3000); await m.end(); }, 60_000),
  strict: () => check('two strict routers let nobody through: everything still arrives, by way of the machine', async () => { const m = await meet('strict', household('strict'), household('strict')); await sleep(6000); const how = await lines(m.ana); await write(m.ana, 'round the corner'); await reads(m.bo, 'round the corner', 3000); assert(how.includes('holder'), how.join()); await m.end(); }, 60_000),
  mixed: () => check('one usual router and one strict', async () => { const m = await meet('mixed', household('usual'), household('strict')); await sleep(5000); const how = await lines(m.ana); await write(m.bo, 'fine'); await reads(m.ana, 'fine', 3000); console.log(`       (${how.includes('direct') ? 'they found a line of their own' : 'by way of the machine'})`); await m.end(); }, 60_000),
  shut: () => check('an office that lets nothing out but web pages', async () => { const m = await meet('shut', household('usual', { udp: false }), household('usual')); await sleep(3000); await write(m.ana, 'through the wall'); await reads(m.bo, 'through the wall', 3000); assert(!(await lines(m.ana)).includes('direct')); await m.end(); }, 60_000),
  lan: () => check('one local network without any internet: a line of their own there too', async () => { const m = await meet('lan', roommate(), roommate()); await direct(m.ana); await m.home.close(); await sleep(300); await write(m.ana, 'just us'); await reads(m.bo, 'just us', 3000); await m.end(); }, 60_000),
  far: () => check('far apart, an ocean between them: a file of 20 MB comes in a few seconds', async () => { const a = household('usual', { slow: 75 }), b = household('usual', { slow: 75 }), ms = away(a) + away(b); assert(ms > 140, `only ${ms} ms`); const m = await meet('far', a, b); await direct(m.ana); const id = await m.ana.p.run(async () => { const b = new Uint8Array(20_000_000); for (let i = 0; i < b.length; i += 65_536) crypto.getRandomValues(b.subarray(i, i + 65_536)); return app.canvas.keepFile(new File([b], 'film.bin')); }); await until('Bo knows of it', () => m.bo.p.run((id) => !!app.space.state.get(id), id)); const t = Date.now(), n = await m.bo.p.run(async (id) => (await app.space.files.open(id)).size, id), s = (Date.now() - t) / 1000; assert.equal(n, 20_000_000); console.log(`       (20 MB in ${s.toFixed(1)} s, ${Math.round(ms)} ms there and back)`); assert(s < 30, `${s} s`); await m.end(); }, 90_000),
};
await Promise.all(Object.entries(tests).filter(([k]) => !only.length || only.includes(k)).map(([, run]) => run())); done();
