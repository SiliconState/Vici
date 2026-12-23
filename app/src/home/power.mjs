// A browser without a window, for what only browsers can do: this machine's part in heavy work, in the same sealed frames as in everybody's
// browser, and direct lines to people in other places (lines.mjs). It is started when there is something to do and let go when there is not.
// Where there is no such browser, this machine does without both.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import { b64 } from '../core/bytes.mjs'; import { random } from '../core/crypto.mjs'; import { pack, unpack } from '../core/crew.mjs'; import { FRAME_HEADERS } from '../extension/sealed.mjs';
import { accept } from './ws.mjs'; import { browsers } from './window.mjs';
import PAGE from 'power-text'; import FRAME from 'frame-text';
const FLAGS = ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--mute-audio'];

export class Power {
  /** dir: a folder of its own, for what the browser writes while it runs. It is emptied each time. */
  constructor({ dir, found = browsers(), rest = 60_000, limit = 25_000 }) { Object.assign(this, { dir, found, rest, limit, line: null, n: 0, all: new Map() }); }
  /** Browsers keep their own guard up only for an ordinary user, and without it nothing of others runs here. */
  get there() { return this.found.length > 0 && process.getuid?.() !== 0; }

  /** The browser, once it is there: { say, end }. */
  open() {
    clearTimeout(this.timer); return this.line ??= (async () => {
      const key = b64(random(24)); if (!this.begun) { this.begun = true; await this.sweep(this.dir); } /* left by a program that was killed */ if (this.closed) throw Error('It was stopped.'); fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 }); const dir = fs.mkdtempSync(path.join(this.dir, 'b-')); let used = false, up; const there = new Promise((ok) => { up = ok; });
      const server = http.createServer((q, r) => { const url = q.url.split('?')[0], page = url === '/' || url === '/frame.html'; if (q.headers.host !== at) { r.writeHead(403); return r.end(); } r.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', ...(url === '/frame.html' ? FRAME_HEADERS : { 'content-security-policy': `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src 'self'; connect-src ws://${at}` }) }); r.end(url === '/' ? `<!doctype html><meta charset="utf-8"><body><script type="module">${PAGE}</script>` : page ? FRAME : ''); });
      server.on('upgrade', (q, socket, head) => { if (used || q.url !== '/' + key) return socket.destroy(); used = true; const ws = accept(q, socket, head, { most: 200_000_000 }); if (ws) { ws.trust(); up(ws); } }); // it can be used once, and only by the browser that was given it
      await new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); }); const at = `127.0.0.1:${server.address().port}`;
      if (this.closed) { server.close(); await this.sweep(dir); throw Error('It was stopped.'); }
      const first = path.join(dir, 'start.html'); fs.writeFileSync(first, `<!doctype html><script>location.replace(${JSON.stringify(`http://${at}/#${key}`)})</script>`, { mode: 0o600 }); // the key stands in here, where only this user reads it: everybody on this computer sees how a program was started
      const p = spawn(this.found[0], [...FLAGS, `--user-data-dir=${dir}`, pathToFileURL(first).href], { stdio: 'ignore', detached: process.platform !== 'win32' }), kill = (how) => { try { if (process.platform === 'win32') p.kill(how); else process.kill(-p.pid, how); } catch { /* gone */ } } /* and all that it started */, gone = new Promise((ok) => { p.once('exit', ok); p.once('error', ok); }); try { os.setPriority(p.pid, 10); } catch { /* then it is as important as everything else */ } // whoever sits here comes first
      const end = () => { if (this.now !== line) return; this.now = this.line = null; clearTimeout(this.timer); for (const e of this.all.values()) e.fail(Error('The browser here has stopped.')); this.all.clear(); ws?.close(); kill('SIGTERM'); const hard = setTimeout(() => kill('SIGKILL'), 3000); server.closeAllConnections(); server.close(); this.swept = Promise.all([this.swept, gone.then(() => { clearTimeout(hard); kill('SIGKILL'); return this.sweep(dir, 10); })]); }, line = { pid: p.pid, say: (x) => ws?.send(pack(x)), end, gone }; let ws = null; this.now = line;
      let timer; ws = await Promise.race([there, gone.then(() => null), new Promise((ok) => { timer = setTimeout(ok, this.limit, null).unref(); })]); clearTimeout(timer); if (this.closed) { ws?.close(); throw Error('It was stopped.'); } if (!ws) { end(); this.found = this.found.slice(1); throw Error('No browser here could be started without a window.'); }
      ws.onmessage = (text) => { let m; try { m = unpack(text); } catch { return; } this.all.get(m?.e)?.hear(m); }; ws.onclose = end; gone.then(end); return line;
    })().catch((e) => { this.line = null; throw e; });
  }
  /** Something that runs this work, as the crew wants it. */
  async engine(work) {
    const line = await this.open(); if (this.closed) throw Error('It was stopped.'); clearTimeout(this.timer); const e = ++this.n, flying = new Map(), all = this.all; let b = 0; const out = { get dead() { return !all.has(e); },
      run: (tasks) => new Promise((ok, no) => { if (!this.all.has(e)) return no(Error('It was stopped.')); flying.set(++b, { ok, no }); line.say({ e, what: 'do', x: { b, tasks } }); }), load: (x) => line.say({ e, what: 'work', x }), share: (n) => line.say({ e, what: 'share', x: n }),
      idle: () => { if (flying.size) { it.fail(Error('It was stopped.')); line.say({ e, what: 'idle' }); } }, stop: () => { if (this.leave(line, e)) it.fail(Error('It was stopped.')); } };
    const it = { hear: (m) => { const f = flying.get(m.b); flying.delete(m.b); if (m.wrong) f?.no(Error(m.wrong)); else f?.ok({ got: m.got, ms: m.ms, ...(m.late && { late: true }) }); }, fail: (w) => { for (const f of flying.values()) f.no(w); flying.clear(); } }; try { line.say({ e, what: 'work', x: work }); } catch (err) { if (!all.size) line.end?.(); throw err; } this.all.set(e, it); return out;
  }
  /** The far end of a line to somebody in another place. `hear` gets what happens there. */
  async far(config, hear) { const line = await this.open(); if (this.closed) throw Error('It was stopped.'); clearTimeout(this.timer); const e = ++this.n; line.say({ e, what: 'line', x: config }); this.all.set(e, { hear, fail: () => hear({ on: 'lost' }) }); return { say: (x) => { if (this.all.has(e)) line.say({ e, what: 'step', x }); }, stop: () => { this.leave(line, e); } }; }
  /** One of them is done. The browser stays for a while, in case there is more. */
  leave(line, e) { if (!this.all.delete(e)) return false; line.say({ e, what: 'stop' }); if (!this.all.size) { this.timer = setTimeout(() => this.now?.end(), this.rest); this.timer.unref(); } return true; }
  /** Takes away what a browser wrote, and nothing of one that was started meanwhile. Parts of it may still be writing for a moment after it was stopped. */
  async sweep(dir, tries = 0) { for (;; tries--) try { await fs.promises.rm(dir, { recursive: true, force: true }); break; } catch { if (tries <= 0) return; await new Promise((ok) => setTimeout(ok, 300)); } await fs.promises.rmdir(this.dir).catch(() => {}); /* unless there is something in it */ }
  async close() { this.closed = true; clearTimeout(this.timer); const opening = this.line; this.now?.end(); await opening?.catch(() => {}); await this.swept; }
}
