// Puts the web version on the address written down in src/name.mjs, through Vercel's own command, which has to be signed in. What goes there is dist/web as it stands, so build and test first.
//   node publish.mjs         looks through it, compares it with what is online, and changes nothing
//   node publish.mjs --go    puts it there, and then compares again
// Only this one project and this one address are touched. The addresses it had before belong to the same project and have to stay with it: the page there hands over what people made at them.
import { execFileSync } from 'node:child_process'; import { createHash } from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { FORMER, SITE, SOURCE } from './src/name.mjs';
// The project at Vercel keeps this name whatever the product is called one day: a new name could be that of another project in the same account, and this would go over it.
const PROJECT = 'burgus', from = fileURLToPath(new URL('./dist/web', import.meta.url)), go = process.argv.includes('--go'), host = new URL(SITE).host, sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16), stop = (why) => { console.error(why); process.exit(1); };
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 240_000 }), quiet = (...a) => { try { return run(...a).trim(); } catch { return ''; } };

// What goes there: a copy outside of any repository, for Vercel's command would send along who wrote the last change. `_headers` is for other hosts.
if (!fs.existsSync(path.join(from, 'index.html'))) stop('There is nothing in dist/web yet: node build.mjs'); const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'web-')), 'web'); fs.cpSync(from, dir, { recursive: true, filter: (f) => path.basename(f) !== '_headers' });
const files = fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort(), served = files.filter((f) => f !== 'vercel.json'), pages = Object.fromEntries(served.filter((f) => f.endsWith('/index.html')).map((f) => [f.slice(0, -11), f])); // a page in a folder also answers without its last name, and that is how people get to it

// Nothing of whoever builds this, and nothing that looks like a key. The address of the source may be there: it is meant to be seen.
const owner = [os.userInfo().username, os.homedir(), os.hostname(), quiet('git', 'config', 'user.name'), quiet('git', 'config', 'user.email')].filter((w) => w.length > 2), odd = [/\bsk-[A-Za-z0-9_-]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY/, /\bgh[pousr]_[A-Za-z0-9]{30,}/, /\bAKIA[A-Z0-9]{16}\b/, /[\w.+-]+@(gmail|outlook|hotmail|proton|icloud|yahoo)\.\w+/i];
const found = files.flatMap((f) => { const t = fs.readFileSync(path.join(dir, f), 'utf8').replaceAll(SOURCE, ''); return [...owner.filter((w) => new RegExp(`(?<![\\w])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`, 'i').test(t)).map((w, i) => `${f}: something of yours (${['user name', 'home folder', 'computer', 'git name', 'git address'][owner.indexOf(w)] ?? i})`), ...odd.filter((re) => re.test(t)).map((re) => `${f}: ${re}`)]; });
if (found.length) stop('Not published. This does not belong on the web:\n  ' + found.join('\n  '));
console.log(`${files.length} files, ${Math.round(files.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0) / 1024)} KB, nothing personal in them.`);

/** What differs between the build and the address: each file, and each header we ask for. */
async function differs() {
  const { headers } = JSON.parse(fs.readFileSync(path.join(dir, 'vercel.json'))), want = (at) => Object.assign({}, ...headers.filter((h) => new RegExp(`^${h.source}$`).test(at)).map((h) => Object.fromEntries(h.headers.map((x) => [x.key.toLowerCase(), x.value]))));
  const one = async (f, site = SITE) => { const name = f === 'index.html' ? '/' : '/' + f, at = site === SITE ? name : site + name, file = pages[f] ?? f; try { const r = await fetch(site + name, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(15_000) }), b = Buffer.from(await r.arrayBuffer()); if (r.status !== 200) return [`${at} answers ${r.status} ${r.headers.get('x-vercel-error') ?? ''}`.trim()]; const wrong = Object.entries(want(name)).filter(([k, v]) => r.headers.get(k) !== v).map(([k]) => `${at} without the right ${k}`); return sha(b) === sha(fs.readFileSync(path.join(dir, file))) ? wrong : [`${at} is another one`, ...wrong]; } catch (e) { return [`${at} cannot be reached (${e.cause?.code ?? e.name})`]; } };
  const all = [], list = [...served, ...Object.keys(pages)]; for (let i = 0; i < list.length; i += 6) all.push(...(await Promise.all(list.slice(i, i + 6).map((f) => one(f)))).flat());
  for (const was of FORMER) all.push(...(await Promise.all(['index.html', 'carry.html', 'carry.js'].filter((f) => served.includes(f)).map((f) => one(f, was)))).flat()); return all;
}
const say = (all) => all.slice(0, 8).map((x) => '  ' + x).join('\n') + (all.length > 8 ? `\n  and ${all.length - 8} more` : '');

let now = await differs(); if (!go) { console.log(now.length ? `${SITE} is not this build yet:\n${say(now)}\nTo put it there: node publish.mjs --go` : `${SITE} is this build, every file and every header.`); fs.rmSync(path.dirname(dir), { recursive: true }); process.exit(0); }
const out = JSON.parse(run('vercel', 'deploy', dir, '--prod', '--yes', '--project', PROJECT, '--create-if-missing', '--json')); console.log(`Deployed to the project ${PROJECT}: ${out.url ?? out.deployment?.url ?? JSON.stringify(out).slice(0, 200)}`);
now = await differs(); if (now.some((x) => /DEPLOYMENT_NOT_FOUND|cannot be reached/.test(x))) { console.log(run('vercel', 'domains', 'add', host, PROJECT).trim()); }
for (const end = Date.now() + 90_000; now.length && Date.now() < end; ) { await new Promise((r) => setTimeout(r, 3000)); now = await differs(); }
fs.rmSync(path.dirname(dir), { recursive: true }); if (now.length) stop(`${SITE} is not as it should be:\n${say(now)}`); console.log(`${SITE} is this build: ${served.length} files and every header compared.`);
