#!/usr/bin/env node
// One computer that stays on: a PC at home, a cloud machine, a small device. It holds copies of your canvases so they can always
// be reached, serves the canvas to any browser, introduces people to each other, and lends you the models it can run.
import fs from 'node:fs'; import { createSecureContext } from 'node:tls'; import http from 'node:http'; import https from 'node:https'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { EARLIER, FORMER, NAME, SITE, VERSION } from '../name.mjs';
import { box as box_, newKey, random } from '../core/crypto.mjs'; import { b64, unb64 } from '../core/bytes.mjs';
import { readLink } from '../core/invite.mjs'; import { Space, memory } from '../core/space.mjs'; import { holder } from '../core/links.mjs'; import { homesOf, outside, wsOf } from '../core/connect.mjs'; import { isNear } from '../core/near.mjs'; import { box, pairLine, unbox } from '../core/pair.mjs';
import { Holder, LARGEST } from './holder.mjs'; import { replace } from './shelf.mjs'; import { accept } from './ws.mjs'; import { stun } from './stun.mjs'; import { Lend } from './lend.mjs'; import { CALLBACK, Plan, page as plain } from './plan.mjs'; import { kindOf } from '../models/lend.mjs'; import { openWindow } from './window.mjs';
import { FRAME_HEADERS as FRAME, FRAME_KEPT, HEARS, PAGE_CSP } from '../extension/sealed.mjs';
import { work } from './work.mjs'; import { Crew } from '../core/crew.mjs'; import { Power } from './power.mjs'; import { peers } from './lines.mjs';
import { gunzipSync } from 'node:zlib';
import { desktop } from './desktop.mjs';
import { toolNetwork } from './tool-network.mjs';
import { claudeCode } from './claude.mjs';
import FILES from 'web-files'; // static canvas files only: [path, type, base64, gzip]
import FRAME_URL from 'frame-url';

/** Where it keeps things, unless it is told. Whoever had it under an earlier name has a folder with that one, and goes on with it: nothing is moved, and nothing can get lost on the way. */
export const folder = (home = os.homedir()) => { const all = [NAME, ...EARLIER].map((n) => path.join(home, '.' + n.toLowerCase())); return all.find((d) => fs.existsSync(path.join(d, 'home.json'))) ?? all[0]; };
export const HELP = `${NAME} ${VERSION}, on a computer that stays on.

  node home.mjs [options]

  --port N        where to listen (default 4747)
  --name TEXT     what this machine is called (default: its own name)
  --url URL       an address it can be reached at from elsewhere, such as a tunnel's; may be given more than once
  --site URL      where the web version stands that links to your canvases lead to (default ${SITE ?? 'none'}). It is a folder of plain
                  files, so it can be your own copy. With "none", people elsewhere paste your link into their own ${NAME}
  --dir FOLDER    where it keeps things (default ${folder().replace(os.homedir(), '~')})
  --model WHICH   one more model to lend: a server's address, or dext, or dext:PROVIDER; may be given more than once
  --lend          lend its models and its share of heavy work to everyone in all your canvases. For one canvas you choose that in the
                  canvas itself, under Machines. The terms of paid models may forbid it
  --no-models     lend no models and disable the local Claude Code option
  --no-heavy      take no part in heavy work; else it helps, in a sealed browser without a window, those it lends to
  --open          let anyone on the internet keep canvases here
  --local         let nothing but this computer itself reach it, for a laptop on the road
  --cert, --key   files for https of its own
  --quiet         say nothing but errors
  --window        open the canvas in a window of its own
  --version       say which one this is

Models found on this computer (Ollama, LM Studio, llama.cpp, vLLM, Jan) are used as they are. For others, write FOLDER/models.json:
  ["dext", { "base": "https://api.example.com/v1", "key": "...", "model": "..." }, { "name": "Mine", "command": ["any", "program"] }]
A command reads the question from its input and prints the answer. If it prints JSON, add where the words are, "answer": "data.text",
if they come bit by bit, which lines have them, "when": { "event": "text_delta" }, and which line ends the answer, "end": { "event": "done" }.
If it can also use tools, say which lines mean that, "never": { "event": "tool_*" }: then it is stopped, because what others write in a
canvas could ask it for your files. Dext is lent this way by itself.

Claude Code: in the local desktop window, choose Model → Continue with Claude. The installed Claude Code uses its existing
sign-in or opens your browser. It is never lent. Plan limits and extra usage charges may apply.

ChatGPT: in the canvas, press the name at the top left and then “Continue with ChatGPT”. A plan answers you alone, whatever else you lend: OpenAI
wants it so. The same goes for "dext" and "dext:chatgpt", behind which there may be one, and for whatever you write "own": true to.
`;
export function options(argv) {
  const o = { port: 4747, name: null, urls: [], dir: null, lend: false, model: [], models: true, open: false, local: false, cert: null, key: null, quiet: false, window: false, any: !argv.includes('--port') && !argv.includes('--url') }, a = [...argv];
  while (a.length) { const x = a.shift(), v = () => { if (!a.length) throw Error(`${x} needs a value.`); return a.shift(); }; switch (x) { case '--port': o.port = +v(); if (!(o.port >= 0 && o.port < 65536)) throw Error('--port needs a number.'); break; case '--name': o.name = v(); break; case '--url': o.urls.push(new URL(v()).origin); break; case '--site': { const s = v(); o.site = s === 'none' ? null : new URL(s).href.replace(/[?#].*$/, '').replace(/\/$/, ''); if (o.site && !/^https:/.test(o.site)) throw Error('--site needs an address that begins with https, or none.'); break; } case '--dir': o.dir = v(); break; case '--lend': o.lend = true; break; case '--model': { const m = v(), d = /^dext(?::(.+))?$/i.exec(m); o.model.push(d ? (d[1] ? { dext: d[1] } : 'dext') : { base: new URL(m).href.replace(/\/$/, '') }); break; } case '--no-models': o.models = false; break; case '--no-heavy': o.heavy = false; break; case '--open': o.open = true; break; case '--local': o.local = true; break; case '--cert': o.cert = v(); break; case '--key': o.key = v(); break; case '--quiet': o.quiet = true; break; case '--window': o.window = true; break; case '--help': case '-h': o.help = true; break; case '--version': case '-v': o.version = true; break; default: throw Error(`There is no option ${x}. Try --help.`); } }
  return o;
}
/** The number of the account that somebody on this computer asks from, as Linux knows it. Elsewhere, and where it cannot be found out, null. */
export function account({ remoteAddress = '', remotePort, localPort }, read = (f) => fs.readFileSync(f, 'utf8')) {
  if (process.platform !== 'linux') return null; const hex = (n) => n.toString(16).toUpperCase().padStart(4, '0'), four = remoteAddress.replace(/^::ffff:/i, ''), at = `${/^[\d.]+$/.test(four) ? four.split('.').reverse().map((n) => hex(+n).slice(2)).join('') : `${'0'.repeat(24)}01000000`}:${hex(remotePort)}`;
  for (const f of ['/proc/net/tcp', '/proc/net/tcp6']) try { for (const l of read(f).split('\n')) { const [, a, b, , , , , uid] = l.trim().split(/\s+/); if (a?.endsWith(at) && b.endsWith(':' + hex(localPort)) && /^\d+$/.test(uid)) return +uid; } } catch { /* it does not say */ }
  return null;
}
/** Windows reaches what runs in its Linux by way of a program there that belongs to the system. */
const RELAY = process.platform === 'linux' && /microsoft/i.test(os.release());
/** Whether that is the account this program runs in, as far as one can tell. */
export const ours = (uid) => uid === null || uid === process.getuid?.() || (uid === 0 && RELAY);
/** From this computer, or from its own network: not through a tunnel or a proxy, which speak from here for others. Most of them say so; a web server that does not still has an account of the system's. */
export function near(req, uid = account) {
  if (['x-forwarded-for', 'forwarded', 'cf-connecting-ip', 'true-client-ip', 'x-real-ip', 'via'].some((h) => h in req.headers)) return null;
  const ip = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, ''); if (/^127\.|^::1$/.test(ip)) { const who = (req.socket.account ??= { uid: uid(req.socket) }).uid; return !ours(who) && who < 1000 ? null : 'here'; } return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd]|fe80:)/i.test(ip) ? 'network' : null;
}

/** Prefer hybrid TLS 1.3 key exchange, keeping OpenSSL's other groups for older
 * clients. Some supported Node builds don't have ML-KEM or the DEFAULT group list. */
function tlsOptions() {
  const options = { minVersion: 'TLSv1.2', ecdhCurve: 'X25519MLKEM768:DEFAULT' };
  try { createSecureContext(options); } catch { delete options.ecdhCurve; }
  return options;
}

/** A connection that never leaves this program: to the copies on its own disk. */
const inner = (hold) => class {
  readyState = 1;
  constructor() { this.far = { send: (data) => setImmediate(() => this.readyState === 1 && this.onmessage?.({ data })), trust() {}, close: () => this.close() }; hold.visit(this.far, { near: 'here' }); }
  send(text) { setImmediate(() => this.readyState === 1 && this.far.onmessage?.(text)); }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.far.onclose?.(); setImmediate(() => this.onclose?.()); }
};

/** One program to a folder, whatever its port is and however long it takes to answer: two would write over each other. The system gives this back by itself when a program ends, even if it was killed. */
async function only(dir) {
  const { platform } = process, name = `canvases-${createHash('sha256').update(fs.realpathSync(dir)).digest('hex').slice(0, 24)}`, at = platform === 'win32' ? `\\\\.\\pipe\\${name}` : platform === 'linux' ? `\0${name}` : path.join(os.tmpdir(), name);
  const hold = () => new Promise((ok) => { const s = net.createServer((c) => c.destroy()); s.once('error', (e) => ok(e.code === 'EADDRINUSE' ? null : { listening: false, close() {} })); /* a system that has no such thing goes without */ s.listen(at, () => ok(s.unref())); }), s = await hold(); if (s || platform === 'win32' || platform === 'linux') return s;
  const there = await new Promise((ok) => { const c = net.connect(at, () => { c.destroy(); ok(true); }); c.once('error', () => ok(false)); }); if (there) return null; fs.rmSync(at, { force: true }); return hold(); // on a Mac it is a file, which stays behind when a program is killed: then nobody answers there
}
/** Where the program that has this folder can be reached, if it says so: { port, secure }. */
const running = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'running.json'), 'utf8')); } catch { return null; } };
/** This very computer, as its own browser reaches it. A certificate is made out to a name, and never to a number. */
const nearest = (port, secure) => (secure ? `https://localhost:${port}` : `http://127.0.0.1:${port}`);

/** Browsers omit the default port from Host. Only the named localhost has a desktop session. */
export function localHost(host, port, secure) {
  const match = /^(localhost|127\.0\.0\.1|\[::1\])(?::(\d+))?$/.exec(host ?? '');
  return match && Number(match[2] ?? (secure ? 443 : 80)) === port ? match[1] : null;
}

export async function start(o = {}) {
  const dir = o.dir ?? folder(); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const mine = await only(dir), at = mine ? null : running(dir);
  if (!mine) throw Object.assign(Error(`${NAME} is already running with this folder${at ? `, on port ${at.port}` : ''}.`), { twice: true, at: at?.port, secure: at?.secure === true });
  try { const h = await begin({ ...o, dir }), { close } = h; h.close = async () => { try { await close(); } finally { if (mine.listening) await new Promise((ok) => mine.close(ok)); } }; return h; } catch (e) { mine.close(); throw e; }
}
async function begin(o) {
  o = { ...options([]), any: false, ...o }; const say = o.quiet ? () => {} : o.say ?? ((...a) => console.log(...a)), { dir } = o, file = path.join(dir, 'home.json'); let me; try { me = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw Error(`${file} cannot be read: ${e.message}`); }
  const save = () => replace(file, JSON.stringify(me, null, 1));
  if (!me) { me = { ...(await newKey()), secret: b64(random(32)), canvases: [] }; save(); } if (o.name) me.name = o.name; me.name ??= os.hostname().split('.')[0] || 'Home';
  let list = []; try { list = [JSON.parse(fs.readFileSync(path.join(dir, 'models.json'), 'utf8'))].flat(); /* one alone needs no list around it */ } catch (e) { if (e.code !== 'ENOENT') say(`models.json was not used: ${e.message}`); }
  let side = null; const plan = new Plan({ file: path.join(dir, 'chatgpt.json'), port: () => side?.address()?.port ?? port, at: o.chatgpt, told: (who) => { lend.put(); for (const s of spaces.values()) for (const x of s.sessions.values()) if (s.self(x.by) === who && !s.people.get(x.by)?.machine) tellPlan(s, x, who); } });
  const lend = new Lend({ list: o.models ? [...o.model, ...list] : [], knock: o.models, more: () => plan.routes() }), spaces = new Map(), secret = unb64(me.secret), browser = new Power({ dir: path.join(dir, 'browser') }), power = o.heavy === false ? null : browser, far = () => !o.local && browser.there, all = os.availableParallelism(), cores = Math.max(1, all - 1), half = Math.max(1, Math.floor(all / 2)), pool = new Set(); // all but one for its owner; for everybody else together, half
  /** What is for everyone in a canvas, and not only for the owner: { free, paid } models, and its share of heavy work, { crew }. With --lend all of it. */
  const lends = (address) => (o.lend ? { free: true, paid: true, crew: true, fixed: true } : me.canvases.find((c) => c.address === address)?.lends ?? {});
  const offers = (address) => { const l = lends(address); return { think: lend.offers(l), lends: l, plan: true, planBox: 1, direct: far() ? 'far' : false, ...(power?.there && { crew: cores, ...(l.crew && { all: half }) }) }; };
  /** Tells a canvas what this machine offers, if that has changed. */
  const renew = (address) => { const s = spaces.get(address), now = offers(address); if (s && JSON.stringify(now) !== JSON.stringify(s.offers)) { s.offers = now; s.here(); } };

  const was = running(dir); if (was && !was.only) try { const told = await fetch(`http://127.0.0.1:${was.port}/health`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()); if (told.id === me.pub.slice(0, 10)) throw Object.assign(Error(`${NAME} is already running with this folder, on port ${was.port}.`), { twice: true, at: was.port }); } catch (e) { if (e.twice) throw e; } // versions before 0.0.6 did not hold the folder: they have to be asked

  // --- what it keeps, and for whom
  const kept = (address) => me.canvases.some((c) => c.address === address), origin = (u) => { try { return new URL(u).origin; } catch { return null; } };
  /** The pages that may bring something new: its own, by whatever name people at home have for this computer, the web version and the extension. Any other page that is open in a browser here could reach this program as well. */
  const trusts = (page) => page === undefined || [SITE, ...FORMER, o.site, ...o.urls].some((u) => u && origin(u) === page) || /^(chrome|moz)-extension:\/\/[\w-]+$/.test(page) || (/^https?:/.test(page) && !!origin(page) && isNear(new URL(page).hostname) && !/^https?:\/\/\[2/.test(page)); // an address in a new form can have one of the old ones inside, and be out in the world
  /** With an address on the web, something may stand in front of this machine. So it goes there itself now and then, to see whether that says for whom it asks. If not, everybody would seem to sit at this very computer: then nobody is believed to. */
  const probes = new Map(), seen = new Map(), blind = () => [...seen.values()].includes(true), where = (req) => { const w = near(req, o.account); return w === 'here' && blind() ? null : w; };
  const look = (u) => { const key = b64(random(18)), r = (/^https:/.test(u) ? https : http).get(`${u}/health`, { headers: { 'x-probe': key }, agent: false, timeout: 8000 }, (a) => a.resume()); probes.set(key, { u, r }); r.on('error', () => {}).on('timeout', () => r.destroy()).on('close', () => probes.delete(key)); };
  const arrived = (req) => { const p = probes.get(req.headers['x-probe']); if (!p) return; const was = blind(); seen.set(p.u, near(req, o.account) === 'here' && p.r.socket?.localPort !== req.socket.remotePort); if (blind() && !was) say(`What stands in front of this machine at ${p.u} does not say for whom it asks. Until it does, nobody counts as sitting at this computer.\nIn nginx that is one line:  proxy_set_header X-Forwarded-For $remote_addr;`); };
  const hold = new Holder({ dir: path.join(dir, 'canvases'), name: me.name, id: me.pub.slice(0, 10), may: (address, who) => o.open || (who.near !== null && trusts(who.page)) || kept(address), own: kept, ...(o.open && { few: { most: LARGEST, files: 5e10, rooms: Infinity } }) }); let port = o.port, up = false;
  hold.adopt = async (sealed, nonce) => { const m = await unbox(secret, sealed); if (m.nonce !== nonce) throw Error('old'); const c = await take(m.link); return box(secret, { name: me.name, urls: urls(), pub: me.pub, address: c }); };
  const urls = () => [...o.urls, ...Object.values(o.local ? {} : os.networkInterfaces()).flat().filter((i) => i && !i.internal && i.family === 'IPv4' && !i.address.startsWith('169.254.')).map((i) => `${o.cert ? 'https' : 'http'}://${i.address}:${port}`)].slice(0, 6);
  /** Every name it has on this very computer. */
  const own = () => ['localhost', '127.0.0.1'].map((h) => new URL(`http${o.cert ? 's' : ''}://${h}:${port}`).origin);
  async function take(link) {
    const { address } = readLink(link), old = me.canvases.find((c) => c.address === address), c = old ?? { address, link, older: [] }; if (!old) me.canvases.push(c); else if (old.link !== link) { old.older = [old.link, ...(old.older ?? [])].slice(0, 8); old.link = link; } save();
    if (spaces.get(address)?.member) await spaces.get(address).come(); else { await spaces.get(address)?.stop(); spaces.delete(address); await join(c); } return address;
  }

  /** This machine as a member: it can lend what it runs. The history is on its own disk already, with the holder. */
  async function join({ address, link, older = [] }) {
    const space = await Space.open({ link: [link, ...older], me: { pub: me.pub, seed: me.seed, name: me.name, color: '#5c6052' }, offers: offers(address), store: { ...memory(), parts: hold.shelf(address), limits: { small: Infinity, room: Infinity } } }), id = '_canvas:home-' + me.pub.slice(0, 10), others = new Map(); let settled = false, clock = null;
    space.bridge = true; if (power) space.crew = new Crew(space, { pool, engine: (w) => power.engine(w), cores: (own) => (own ? cores : half), helps: (by) => power.there && (space.crew.own(by) || lends(address).crew === true) }); const mine = (by) => space.self(by) === space.people.get(space.me.pub)?.owner, stopServing = lend.serve(space, (by, r) => (r.only ? r.only === space.self(by) : mine(by) || (!r.own && lends(address)[kindOf(r)] === true))); spaces.set(address, space);
    // Only a signed request from the owner registers a reply key. No large
    // keys in periodic presence messages, or on disk with the canvas.
    space.planReplies = new Map();
    space.on('left', (sid) => space.planReplies.delete(sid));
    space.on('say:plan', async (d, f) => {
      if (!mine(f.by) || !space.inside(f.by) || !d) return;
      const who = space.self(f.by), out = {};
      let request = d;
      if (d.v === 1) {
        try {
          const hybrid = await import('../core/hybrid.mjs');
          space.planKeys ??= hybrid.keys();
          request = d.do === 'how' ? d : JSON.parse(new TextDecoder().decode(hybrid.unwrap(space.planKeys.secret, d, `plan:${f.sid}:${space.sid}`)));
          if (typeof request?.reply !== 'string' || request.reply.length !== 1622) return;
        } catch { return; }
      } else if (d.v !== undefined || space.planReplies.get(f.sid)?.key) return;
      if (typeof request?.id !== 'string' || !mine(f.by) || !space.inside(f.by)) return;
      const reply = { by: f.by, key: d.v === 1 ? request.reply : null };
      if (space.sessions.get(f.sid)?.by === f.by) space.planReplies.set(f.sid, reply);
      try { out.is = await planFor(who, request); } catch (e) { out.wrong = e.message; }
      tellPlan(space, f, who, { id: request.id, ...out, ...(reply.key && request.do === 'how' && { key: space.planKeys.key }) }, reply);
    });
    /** Its owner decides in the canvas what is for everyone there. It is written down here, and holds until they decide otherwise. */
    space.on('say:lend', (d, f) => { const c = me.canvases.find((x) => x.address === address); if (!c || !d || !mine(f.by)) return; c.lends = { free: d.free === true, paid: d.paid === true, crew: d.crew === true }; save(); renew(address); if (space.crew && !lends(address).crew) for (const h of [...space.crew.helping.values()]) if (!h.own) space.crew.drop(h, true); });
    /** Other machines that hold this canvas. We call them, so that a PC behind a router and a box in the cloud keep each other up to
     * date, and pass on what is said, with nobody there. At first also whoever is at the address this machine had before. */
    const reach = () => {
      const here = new Set([...urls(), ...own()]), want = new Map();
      for (const h of homesOf(space)) { const to = h.urls.filter((u) => !here.has(u)); if (to.length && (h.id !== id || !settled)) want.set(h.id, to); }
      for (const [k, l] of others) if (String(want.get(k) ?? '') !== String(l.urls)) { l.close(); others.delete(k); }
      for (const [k, to] of want) if (!others.has(k) && others.size < 6) others.set(k, Object.assign(holder(space, to.map(wsOf)), { urls: to }));
    };
    /** Writes down where it can be found now: at home that may change overnight. Not before it is clear that nobody else is there under its name. */
    const settle = async () => { if (settled || space.closed) return; settled = true; const now = space.state.get(id), at = urls(); if (now && (JSON.stringify(now.urls) !== JSON.stringify(at) || now.name !== me.name)) await space.set({ [id]: { urls: at, name: me.name } }, `${me.name} moved to a new address`, false).catch(() => {}); reach(); };
    space.come = async () => {
      if (space.leaving) return; if (!space.member || space.people.get(me.pub)?.name !== me.name) await space.join(); if (!space.member) return; reach();
      const was = space.state.get(id); if (!was || JSON.stringify(was.urls) === JSON.stringify(urls())) await settle(); else clock ??= setTimeout(settle, 5000);
    };
    /** No longer keeps this canvas. Its copy is put aside, and stays until somebody deletes it. */
    const forget = async (why) => { if (space.closed) return; const who = space.people.get(me.pub)?.owner; for (const l of others.values()) l.close(); await space.stop(); spaces.delete(address); me.canvases = me.canvases.filter((c) => c.address !== address); save(); hold.drop(address); if (who && ![...spaces.values()].some((s) => s.people.get(me.pub)?.owner === who)) plan.out(who).catch(() => {}); /* they could no longer see that they are signed in here, nor end it */ say(`${why} Its copy was put aside in ${path.join(dir, 'canvases')}, until you delete it.`); };
    space.on('out', () => { if (!space.leaving) forget('This machine was taken out of a canvas.'); }); space.on('ready', space.come); space.on('people', () => { if (!space.member) space.come(); });
    space.on('say:leave?', async (d, f) => { if (space.leaving || space.self(f.by) !== space.people.get(me.pub)?.owner) return; space.leaving = true; await space.leave(); for (let i = 0; i < 100 && !space.home.saved; i++) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 300)); await forget('Its owner took this machine out of a canvas.'); }); space.on('change', (ids) => {
      if (!space.member) return void space.come(); if ([...ids].some((x) => x.startsWith('_canvas:home-'))) reach();
      const w = settled && ids.has(id) && space.state.records.get(id).fields.get('urls')?.[0]; if (w && w.e.by === me.pub && !space.own.has(w.e.id)) split(); // written with our key, but not by us
    });
    // The same key somewhere else means this machine was copied, from a snapshot or an image. Both carry on, as two machines.
    space.on('met', (sid) => { if (space.sessions.get(sid)?.by === me.pub) space.say('twin?', { x: (space.x ??= b64(random(9))) }, sid).catch(() => {}); }); space.on('say:twin?', (d, f) => { if (f.by === me.pub) space.say('twin', { x: d?.x }, f.sid).catch(() => {}); });
    space.on('say:twin', (d, f) => { if (f.by === me.pub && d?.x === space.x && space.sid > f.sid) split(); });
    space.stop = async () => { space.closed = true; stopServing(); space.far?.close(); space.work.close(); space.crew?.close(); clearTimeout(clock); await space.close(); }; space.home = holder(space, 'here', { Socket: inner(hold) }); if (far()) space.far = outside(space, { Peer: peers(browser), urls: () => [...others.values()].flatMap((l) => l.urls) }); space.work = work(space, lend, dir); return space;
  }
  /** What the owner's own devices may ask for about their ChatGPT plan. */
  async function planFor(who, d) {
    if (d.do === 'begin') { const [page, at = ''] = typeof d.back === 'string' ? d.back.split('#') : [], web = o.site === undefined ? SITE : o.site, back = [...own().map((u) => `${u}/`), web && `${web}/`].includes(page) && /^[\w-]{0,80}$/.test(at) ? `${page}#${at}` : null; return { url: await plan.begin(who, { other: d.other === true, back }), back: !!back }; } // back to a page of this program or of the web version, and nowhere else
    if (d.do === 'finish') { let q; try { q = new URL(String(d.address).trim()).searchParams; } catch { throw Error('That is not the address of a page. Copy all of it, from the bar at the top of the other tab.'); } const r = await plan.finish(q); if (!r || r.who !== who) throw Error('That sign-in is too old, or did not begin here. Try it once more.'); if (r.wrong) throw Error(r.wrong); return {}; }
    if (d.do === 'out') return { sure: await plan.out(who) }; if (d.do === 'seen') plan.seen(who); return {};
  }
  /** Only for that one device: others may carry it there, but cannot open it. */
  async function tellPlan(space, { by, sid }, who, more = {}, reply = space.planReplies.get(sid)) {
    if (reply?.by !== by || !space.inside(by) || space.self(by) !== who || space.closed) return;
    const bytes = new TextEncoder().encode(JSON.stringify({ ...more, how: plan.how(who) }));
    try {
      if (reply.key) {
        const { wrap } = await import('../core/hybrid.mjs');
        await space.say('planned', { v: 1, ...wrap(reply.key, bytes, `planned:${space.sid}:${sid}`) }, sid);
      } else {
        const { from, boxes } = await box_(bytes, { to: space.people.get(by).box });
        if (boxes.to) await space.say('planned', { from, box: boxes.to }, sid);
      }
    } catch { /* gone or invalid key: never downgrade a negotiated reply */ }
  }
  /** Goes on under a key and a name of its own, in every canvas it holds. */
  let splitting = null, splitAt = 0;
  function split() {
    if (!splitting && Date.now() - splitAt < 60_000) return null; // once is enough; whatever else is wrong, it must not go on making machines
    return splitting ??= (async () => {
      splitAt = Date.now();
      plan.drop(); lend.put(); say('This machine is a copy of another one that is running. It goes on under a name of its own.'); const n = / (\d+)$/.exec(me.name);
      for (const [address, s] of spaces) { const link = await s.invite({ kind: 'machine', hints: { ...s.link.hints, began: s.history.began } }).catch(() => null), c = me.canvases.find((x) => x.address === address); if (link && c) { c.older = [c.link, ...(c.older ?? [])].slice(0, 8); c.link = link; } for (let i = 0; i < 100 && !s.home.saved; i++) await new Promise((r) => setTimeout(r, 20)); } // it lets its new self in, and that is written down before it goes
      Object.assign(me, await newKey(), { name: n ? me.name.replace(/\d+$/, +n[1] + 1) : `${me.name} 2` }); save(); Object.assign(hold, { name: me.name, id: me.pub.slice(0, 10) });
      const all = [...spaces]; spaces.clear(); for (const [address, s] of all) { await s.stop(); const it = await join(me.canvases.find((c) => c.address === address)); it.on('ready', () => it.member && !it.state.get('_canvas:home-' + me.pub.slice(0, 10)) && it.set({ ['_canvas:home-' + me.pub.slice(0, 10)]: { name: me.name, urls: urls() } }, `${me.name} holds this canvas now`, false).catch(() => {})); }
    })().finally(() => { splitting = null; });
  }

  /** The line that lets another computer use this one. */
  const abroad = () => pairLine(o.urls[0] ?? urls().at(-1) ?? nearest(port, !!o.cert), me.secret);
  // --- what it serves
  const pages = new Map(FILES.map(([p, type, data, gzip]) => ['/' + p, { type, gzip, body: Buffer.from(data, 'base64') }]));
  const session = o.desktop === false ? null : desktop(dir, me, spaces);
  const network = session && toolNetwork(), claude = session && o.models && claudeCode();
  function serve(req, res) {
    const url = req.url.split('?')[0], page = req.headers.origin, send = (code, body, head = {}) => { res.writeHead(code, { 'content-type': 'application/json', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-opener-policy': 'same-origin', ...head }); res.end(req.method === 'HEAD' ? undefined : body); };
    const action = session && /^\/desktop\/(read|save|open|import|fetch|claude)$/.exec(url)?.[1];
    if (!action && !['GET', 'HEAD'].includes(req.method)) return send(405, '{}');
    if (url === '/health') { arrived(req); return send(200, JSON.stringify({ ok: true, holds: true, pairBox: 1, id: me.pub.slice(0, 10), name: me.name, version: VERSION, ...(o.site !== undefined && { site: o.site }) }), { vary: 'origin', ...(page && trusts(page) && { 'access-control-allow-origin': page }) }); }
    if (url === '/pair' || action) {
      const host = req.headers.host, scheme = o.cert ? 'https' : 'http';
      const headers = { 'cache-control': 'no-store', 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" };
      // Same-origin fetch by our desktop page, never a navigation or an embedded resource.
      // Native clients have no Fetch Metadata headers, so check the socket and Host too.
      const local = localHost(host, port, o.cert);
      if (!local ||
          (page !== undefined && page !== new URL(`${scheme}://${host}`).origin) ||
          ![undefined, 'same-origin'].includes(req.headers['sec-fetch-site']) ||
          ![undefined, 'empty'].includes(req.headers['sec-fetch-dest']) ||
          where(req) !== 'here' || !ours(req.socket.account.uid)) return send(403, '{}', headers);
      if (action) {
        // Unlike /pair, never used by native clients. POST even for reads so the
        // browser always supplies Origin. Only our own window uses same-origin mode.
        if (local !== 'localhost' || !page || req.headers['sec-fetch-site'] !== 'same-origin' ||
            req.headers['sec-fetch-dest'] !== 'empty' || req.headers['sec-fetch-mode'] !== 'same-origin') return send(403, '{}', headers);
        if (req.method !== 'POST') return send(405, '{}', headers);
        if (action === 'fetch') return void network(req, res, (code, body, meta) => send(code, body, { ...headers, ...meta }));
        if (action === 'claude') {
          if (!claude) return send(403, '{}', headers);
          // A progress response has already sent its HTTP status. Its last
          // line carries the same final status and body as a single reply.
          const begin = type => {
            res.writeHead(202, { ...headers, 'content-type': type, 'x-content-type-options': 'nosniff' });
            res.flushHeaders();
          };
          const finish = (status, body) => res.headersSent ? res.end(`{"status":${status},"body":${body}}\n`) : send(status, body, headers);
          return void claude(req, res, finish, () => begin('application/json'), () => {
            begin('application/x-ndjson');
            return (phase, count) => {
              if (!res.destroyed && !res.writableNeedDrain) res.write(JSON.stringify({ phase, count }) + '\n');
            };
          });
        }
        return void session(action, req).then((result) => send(200, JSON.stringify(result), headers),
          (e) => send(e.status ?? 500, '{}', headers));
      }
      return send(200, JSON.stringify({ line: pairLine(nearest(port, !!o.cert), me.secret), abroad: abroad(),
        ...(session && local === 'localhost' && { desktop: 1, toolFetch: 1, ...(claude && { claude: 1 }) }) }), headers);
    }
    if (url === CALLBACK) { // the browser of whoever signs in at OpenAI, on this very computer
      const show = (title, text, code = 200) => send(code, plain(title, text), { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" });
      if (where(req) !== 'here' || !/^127\.0\.0\.1(:\d+)?$/.test(req.headers.host ?? '')) return send(403, '{}'); if (req.method === 'HEAD') return send(200, '');
      return void plan.finish(new URL(req.url, 'http://here').searchParams).then((r) => (!r ? show('This sign-in did not begin here', 'If you began it for another machine: copy the address of this page, go back to your canvas, and paste it there.', 404) : r.back ? send(303, '', { location: r.back, 'cache-control': 'no-store' }) : r.wrong ? show('You are not signed in', r.wrong) : show('You are signed in', 'ChatGPT answers in your canvas now. You can close this tab.')), () => send(500, '{}'));
    }
    const file = pages.get(url === '/' ? '/index.html' : url); if (!file) return send(404, '{}');
    // Browsers normally take the file as built. Decode at most once for
    // clients that don't accept gzip. Never compress a dynamic response.
    const gzip = file.gzip && req.headers['accept-encoding']?.split(',').some((value) => {
      const match = /^gzip(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i.exec(value.trim());
      return match && Number(match[1] ?? 1) > 0;
    });
    const body = !file.gzip || gzip ? file.body : (file.plain ??= gunzipSync(file.body));
    send(200, body, { 'content-type': file.type, 'cache-control': 'no-cache', ...(file.gzip && { vary: 'Accept-Encoding' }), ...(gzip && { 'content-encoding': 'gzip' }),
      ...(req.url === '/' + FRAME_URL && FRAME_KEPT), ...(url === '/frame.html' ? FRAME : file.type.startsWith('text/html') ? { 'content-security-policy': PAGE_CSP, ...HEARS } : {}) });
  }
  const server = o.cert ? https.createServer({ ...tlsOptions(), cert: fs.readFileSync(o.cert), key: fs.readFileSync(o.key ?? o.cert) }, serve) : http.createServer(serve); Object.assign(server, { headersTimeout: 10_000, requestTimeout: 15_000, keepAliveTimeout: 5000, maxHeadersCount: 60 }); server.maxConnections = 5000;
  const visiting = new Set(); // Node leaves upgraded sockets open, even visitors who have not yet asked for a canvas.
  server.on('upgrade', (req, socket, head) => { const ws = accept(req, socket, head); if (ws) { visiting.add(ws); socket.once('close', () => visiting.delete(ws)); hold.visit(ws, { near: where(req), page: req.headers.origin }); } }); 
  // A browser opens connections in advance. One on which nothing was asked ends without a word: whatever is said there, Chrome takes for the answer to its next question.
  server.on('clientError', (e, socket) => { if (e.code !== 'ERR_HTTP_REQUEST_TIMEOUT' && socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); else socket.destroy(); });
  const listen = (p) => new Promise((ok, no) => { const wrong = (e) => no(e.code === 'EADDRINUSE' ? Object.assign(Error(`Port ${p} is in use. Is ${NAME} running already? Choose another with --port.`), { taken: true }) : e); server.once('error', wrong); server.listen(p, o.local ? '127.0.0.1' : undefined, () => { server.off('error', wrong); ok(); }); });
  /** Nobody said where. The very first time it goes one door on if somebody else is there, and stays at that one: a browser keeps what it knows for one address only. */
  const ports = !o.any ? [o.port] : me.port !== undefined ? [me.port] : me.canvases.length ? [o.port] : [o.port, o.port + 1, o.port + 2]; for (const p of ports) try { await listen(p); break; } catch (e) { if (!e.taken || p === ports.at(-1)) throw e; }
  // With a certificate it speaks https and nothing else, but OpenAI sends people back to a plain address of their own computer. For that alone there is a door beside it, which nobody else can reach.
  if (o.cert) { side = http.createServer((q, r) => { if (q.url.split('?')[0] === CALLBACK) return serve(q, r); r.writeHead(404); r.end(); }); await new Promise((ok, no) => { side.once('error', no); side.listen(0, '127.0.0.1', ok); }).catch(() => { side = null; }); }
  port = server.address().port; if (o.any && me.port !== port) { me.port = port; save(); } const udp = stun(port, { ...(o.local && { host: '::1' }), taken: () => o.local || say(`Another program uses UDP port ${port}, so this machine cannot help browsers find a direct way to each other. Everything else works.`) }); up = true; fs.writeFileSync(path.join(dir, 'running.json'), JSON.stringify({ port, secure: !!o.cert, only: true }));
  await lend.look(); for (const c of me.canvases) await join(c).catch((e) => say(`One canvas could not be opened: ${e.message}`));
  let round = 0; const front = () => { for (const u of o.urls) if (!seen.has(u) || round % 20 === 0) look(u); round++; }, again = setInterval(async () => { front(); await lend.look(); for (const a of spaces.keys()) renew(a); }, 30_000); again.unref(); front();
  const line = abroad(), lent = (to, whose) => { const all = lend.offers().filter((m) => (o.lend && !m.own) === whose); return all.length ? `\n  Models it lends ${to}:  ${all.map((m) => m.name).join(', ')}\n` : ''; };
  say(`${NAME} ${VERSION} is running on ${me.name}.\n\n  On this computer:   ${own()[0]}\n  To add it elsewhere, paste this line under Machines:\n                      ${line}\n${lent('you', false)}${lent('to everyone', true)}`);
  return { port, own: own()[0], me, hold, spaces, lend, plan, power, browser, line, urls, get up() { return up; }, async close() { if (!up) return; up = false; clearInterval(again); await splitting; for (const s of spaces.values()) await s.stop(); await browser.close(); hold.close(); for (const ws of visiting) ws.close(1001); udp.close(); for (const s of [server, side]) if (s) { s.closeAllConnections?.(); await new Promise((ok) => s.close(ok)); } } };
}

const run = import.meta.url && (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })(); // started, and not just taken in by another program
if (run) main();
async function main() {
  try { const o = options(process.argv.slice(2)); if (o.help) console.log(HELP); else if (o.version) console.log(`${NAME} ${VERSION}`); else { let h; try { h = await start(o); } catch (e) { if (!e.twice || !e.at || !o.window) throw e; return void openWindow(`http${e.secure ? 's' : ''}://localhost:${e.at}/`, { dir: o.dir ?? folder() }); } if (o.window) openWindow(`${h.own}/`, { dir: o.dir ?? folder() }); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => h.close().finally(() => process.exit(0))); } } catch (e) { console.error(e.message); process.exit(1); }
}
