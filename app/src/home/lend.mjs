// The models on this machine, lent to its owner, and to everyone in the canvas if the owner says so. A model is a server that
// speaks the common chat format, or any command that reads a question and prints an answer.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { chat, servers } from '../models/models.mjs';

/** A command as a model: the words go in on its standard input, the answer comes out. For one that prints a JSON object per line, `answer` says
 * where in it the words are, such as "data.text": the last such line is the answer. With `when`, such as { event: "text_delta" }, each line like
 * that is the next bit of the answer, which can then be watched as it is written; and at a line like `end` the answer
 * is complete, whatever the program wants to do next. At a line like `never` it is stopped, and nothing it said is used. */
export function command({ command: line, name = path.basename(line[0]), env = {}, cwd = null, limit = 20 * 60_000, answer = null, when = null, end = null, never = null }) {
  const like = (x, want) => Object.entries(want).every(([k, v]) => (typeof v === 'string' && v.endsWith('*') ? String(x?.[k]).startsWith(v.slice(0, -1)) : x?.[k] === v)), json = (l) => { try { return JSON.parse(l); } catch { return null; } };
  return ({ system, messages, signal, onText }) => new Promise((ok, no) => {
    const p = spawn(line[0], line.slice(1), { cwd: cwd ?? bare(), env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], signal, timeout: limit }); let all = '', held = '', over = false, why = ''; const text = new TextDecoder(); // one decoder, so a letter cut in two still comes out whole
    const add = (t) => { all += t; onText?.(t); }, read = (l) => { const x = json(l); if (over || !x) return; if (never && like(x, never)) { stop(); return no(Error(`${name} wanted to do more than answer, so it was stopped.`)); } if (end && all.trim() && like(x, end)) { stop(); return ok({ text: all }); }
      const t = like(x, when ?? {}) ? answer.split('.').reduce((o, k) => o?.[k], x) : null; if (typeof t !== 'string') return; if (!when) all = t; else add(t); }, stop = () => { over = true; p.kill(); };
    p.stdout.on('data', (d) => { const t = text.decode(d, { stream: true }); if (!answer) return add(t); const lines = (held + t).split('\n'); held = lines.pop(); lines.forEach(read); }); p.stderr.on('data', (d) => { why = (why + d).slice(-2000); });
    p.on('error', (e) => over || no(e.name === 'AbortError' ? Error('Stopped.') : Error(`${name} could not be started: ${e.code ?? e.message}`))); p.on('close', (code) => { if (held) read(held); if (over) return; if (code === 0 && all.trim()) ok({ text: all }); else no(Error(`${name} gave no answer.${why.trim() ? ' ' + why.trim().split('\n').at(-1).slice(0, 200) : ''}`)); });
    p.stdin.on('error', () => {}); p.stdin.end([system, 'Answer in your message itself. Use no tools and write no files.', ...messages.map((m) => (messages.length > 1 && m.role === 'assistant' ? 'YOU ANSWERED:\n' : '') + m.content)].filter(Boolean).join('\n\n'));
  });
}

/** An empty folder of its own for programs to run in, so that they find nobody's instructions lying around. */
let folder = null; const bare = () => { if (!folder || !fs.existsSync(folder)) { folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lend-')); process.once('exit', () => fs.rmSync(folder, { recursive: true, force: true })); } return folder; };

/** Dext by its name: "dext", or { "dext": "local" } for one of its providers, or { "dext": { provider, model, effort } }. It may only answer. What is in a
 * canvas was written by several people, and could ask an agent to look around in this computer: so at the first tool it reaches for, it is stopped. */
export const dext = (o = {}) => { const { provider = null, model = null, effort = 'low' } = typeof o === 'string' ? { provider: o } : o; return { name: ['Dext', model ?? provider].filter(Boolean).join(', '), free: provider === 'local', env: { ...(provider && { DEXT_PROVIDER: provider }), ...(model && { DEXT_MODEL: model }) },
  command: ['dext', '-p', '--no-session', '--sandbox', 'read-only', '--approval', 'ask', '--effort', effort, '--output', 'stream-json'], answer: 'data', when: { event: 'text_delta' }, end: { event: 'text_block_complete' }, never: { event: 'tool_*' } }; };
const known = (x) => (x === 'dext' ? dext() : x?.dext !== undefined ? { ...dext(x.dext === true ? {} : x.dext), ...Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'dext')) } : x);

export class Lend {
  /** `list` is what the owner wrote down: [{ base, key, model } or { command: [...], name, env }]. Servers on the usual ports are found by themselves. */
  constructor({ list = [], knock = true, all = false, together = 1 }) {
    list = list.map(known);
    Object.assign(this, { all, together, routes: new Map(), running: new Map(), queue: [], busy: 0 });
    this.source = servers({ knock, saved: async () => list.filter((x) => x.base) }); this.commands = list.filter((x) => Array.isArray(x.command));
  }
  async look() {
    const routes = new Map(); for (const c of this.commands) routes.set('run:' + (c.name ?? c.command[0]), { name: c.name ?? path.basename(c.command[0]), think: command(c), room: c.room, free: c.free !== false });
    for (const r of await this.source.routes()) routes.set(r.id, r); this.routes = routes; return this.offers();
  }
  offers() { return { think: [...this.routes].slice(0, 20).map(([id, r]) => ({ id, name: r.name, free: r.free !== false, ...(r.room && { room: r.room }) })), ...(this.all && { all: true }) }; }
  /** An agent on this computer waits its turn too. A stopped job can leave the line without waiting for the model. */
  think(route, question) {
    const { signal } = question; signal.throwIfAborted();
    if (this.queue.length > 50) throw Error('This machine has too much to do.');
    return new Promise((ok, no) => {
      const leave = () => { this.queue = this.queue.filter((x) => x !== job); no(signal.reason); };
      const job = { run: async () => { try { ok(await route.think(question)); } catch (e) { no(e); } finally { signal.removeEventListener('abort', leave); } } };
      signal.addEventListener('abort', leave, { once: true }); this.queue.push(job); this.next();
    });
  }
  /** Answers questions that come through a canvas. `owner` is who this machine belongs to. */
  serve(space, owner) {
    const key = (sid, id) => sid + '|' + id, offs = [
      space.on('say:think', (d, from) => {
        if (typeof d?.id !== 'string' || !Array.isArray(d.messages) || (space.self(from.by) !== owner() && !this.all)) return; const r = this.routes.get(d.model), say = (m) => space.say('thought', { id: d.id, ...m }, from.sid).catch(() => {});
        if (!r) return void say({ error: 'This machine no longer has that model.' }); const k = key(from.sid, d.id); if (this.running.has(k)) return; if (this.queue.length > 50) return void say({ error: 'This machine has too much to do.' });
        const job = { k, stop: new AbortController(), run: async () => {
          let part = '', timer = null; const push = () => { timer = null; const t = part; part = ''; if (t) say({ t }); }, alive = setInterval(() => say({ t: '' }), 15_000);
          try { const out = await r.think({ system: typeof d.system === 'string' ? d.system : '', messages: d.messages.filter((m) => typeof m?.content === 'string').slice(-40).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })), signal: job.stop.signal, talk: {}, onText: (t) => { part += t; timer ??= setTimeout(push, 60); } }); clearTimeout(timer); if (job.stop.signal.aborted) return; push(); await say({ done: true, text: out.text }); }
          catch (e) { clearTimeout(timer); if (!job.stop.signal.aborted) say({ error: e.message }); } finally { clearInterval(alive); }
        } };
        this.running.set(k, job); this.queue.push(job); this.next(); const waiting = setInterval(() => (this.queue.includes(job) ? say({ t: '' }) : clearInterval(waiting)), 15_000);
      }),
      space.on('say:unthink', (d, from) => this.drop(key(from.sid, d?.id))), space.on('left', (sid) => { for (const k of [...this.running.keys()]) if (k.startsWith(sid + '|')) this.drop(k); })];
    return () => offs.forEach((off) => off());
  }
  drop(k) { const j = this.running.get(k); if (!j) return; j.stop.abort(); this.queue = this.queue.filter((x) => x !== j); this.running.delete(k); }
  next() { while (this.busy < this.together && this.queue.length) { const j = this.queue.shift(); this.busy++; j.run().finally(() => { this.busy--; this.running.delete(j.k); this.next(); }); } }
}
