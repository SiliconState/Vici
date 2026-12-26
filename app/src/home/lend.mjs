// The models on this machine: servers that speak the common chat format, and any command that reads a question and prints an answer.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { accepts } from '../models/effort.mjs';
import { servers } from '../models/models.mjs'; import { Lending } from '../models/lend.mjs';

/** A command as a model: the words go in on its standard input, the answer comes out. For one that prints a JSON object per line, `answer` says
 * where in it the words are, such as "data.text": the last such line is the answer. With `when`, such as { event: "text_delta" }, each line like
 * that is the next bit of the answer, which can then be watched as it is written; and at a line like `end` the answer
 * is complete, whatever the program wants to do next. At a line like `never` it is stopped, and nothing it said is used. If it had said nothing yet, it is asked once more, and told why.
 * A line like `fault` says what went wrong, in the same place where others have the words. */
export function command({ command: line, name = path.basename(line[0]), env = {}, cwd = null, limit = 20 * 60_000, answer = null, when = null, end = null, never = null, fault = null }) {
  const like = (x, want) => Object.entries(want).every(([k, v]) => (typeof v === 'string' && v.endsWith('*') ? String(x?.[k]).startsWith(v.slice(0, -1)) : x?.[k] === v)), json = (l) => { try { return JSON.parse(l); } catch { return null; } };
  const ask = (question, again = false) => new Promise((ok, no) => {
    const { system, messages, signal, onText, beforeSend } = question;
    const retry = async () => {
      await beforeSend?.(); signal?.throwIfAborted();
      return ask(question, true);
    };
    const p = spawn(line[0], line.slice(1), { cwd: cwd ?? bare(), env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], signal, timeout: limit }); let all = '', held = '', over = false, why = '', wrong = ''; const text = new TextDecoder(); // one decoder, so a letter cut in two still comes out whole
    const add = (t) => { all += t; onText?.(t); }, read = (l) => { const x = json(l); if (over || !x) return; if (never && like(x, never)) { stop(); return !again && !all.trim() && !signal?.aborted ? ok(retry()) : no(Error(`${name} wanted to do more than answer, so it was stopped.`)); } if (end && all.trim() && like(x, end)) { stop(); return ok({ text: all }); }
      const words = answer.split('.').reduce((o, k) => o?.[k], x); if (fault && like(x, fault)) { if (typeof words === 'string') wrong = words; return; } const t = like(x, when ?? {}) ? words : null; if (typeof t !== 'string') return; if (!when) all = t; else add(t); }, stop = () => { over = true; p.kill(); };
    p.stdout.on('data', (d) => { const t = text.decode(d, { stream: true }); if (!answer) return add(t); const lines = (held + t).split('\n'); held = lines.pop(); lines.forEach(read); }); p.stderr.on('data', (d) => { why = (why + d).slice(-2000); });
    p.on('error', (e) => over || no(e.name === 'AbortError' ? Error('Stopped.') : Error(`${name} could not be started: ${e.code ?? e.message}`))); p.on('close', (code) => { if (held) read(held); if (over) return; if (code === 0 && all.trim()) ok({ text: all }); else no(silent(name, wrong || why)); });
    p.stdin.on('error', () => {}); p.stdin.end([system, 'Answer in your message itself. Use no tools and write no files.', again && 'Just now you reached for a tool, and were stopped. There are none here, not even to remember something. Write the answer.', ...messages.map((m) => (messages.length > 1 && m.role === 'assistant' ? 'YOU ANSWERED:\n' : '') + m.content)].filter(Boolean).join('\n\n'));
  }); return (o) => ask(o);
}

/** Why a program ended without a word, as far as it told. A model it could not get at itself is said to be that, with the place where it looked. */
function silent(name, why) {
  const said = why.trim().split('\n').at(-1).slice(0, 200), at = /error sending request for url \((https?:\/\/[^/)\s]+)|(?:ECONNREFUSED|connection refused)\D{0,20}((?:\d+\.){3}\d+:\d+)/i.exec(why);
  return at ? Object.assign(Error(`${name} cannot reach its model. Nothing answers at ${(at[1] ?? at[2]).replace(/^https?:\/\//, '')}.`), { why: 'away' }) : Error(`${name} gave no answer.${said ? ` ${said}` : ''}`);
}

/** An empty folder of its own for programs to run in, so that they find nobody's instructions lying around. */
let folder = null; const bare = () => { if (!folder || !fs.existsSync(folder)) { folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lend-')); process.once('exit', () => fs.rmSync(folder, { recursive: true, force: true })); } return folder; };

/** Dext by its name: "dext", or { "dext": "local" } for one of its providers, or { "dext": { provider, model, effort } }. It may only answer. What is in a
 * canvas was written by several people, and could ask an agent to look around in this computer: so at the first tool it reaches for, it is stopped.
 * Behind it may be a ChatGPT plan, which OpenAI lets nobody share: as "dext:chatgpt", or as "dext", whatever that is set to today. Those are their owner's alone. */
const DEXT = Symbol('Dext command'), DEXT_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const dextCommand = (effort) => ['dext', '-p', '--no-session', '--sandbox', 'read-only', '--approval', 'ask', ...(effort ? ['--effort', effort] : []), '--output', 'stream-json'];
export const dext = (o = {}) => {
  const { provider, model, effort } = typeof o === 'string' ? { provider: o } : o;
  const preset = DEXT_LEVELS.includes(effort) ? effort : null;
  return { name: ['Dext', model ?? provider].filter(Boolean).join(', '), free: provider === 'local', own: !provider || /^chatgpt/.test(provider), env: { ...(provider && { DEXT_PROVIDER: provider }), ...(model && { DEXT_MODEL: model }) },
    [DEXT]: preset, command: dextCommand(preset), answer: 'data', when: { event: 'text_delta' }, end: { event: 'text_block_complete' }, never: { event: 'tool_*' }, fault: { event: 'error' } };
};
function known(x) {
  if (x === 'dext') return dext();
  if (x?.dext === undefined) return x;
  const { dext: options, ...custom } = x, config = { ...dext(options === true ? {} : options), ...custom };
  // An overridden command keeps the adapter's ownership and output rules,
  // but its arguments must never be rewritten for a remote caller.
  if (custom.command) delete config[DEXT];
  return config;
}

export class Lend extends Lending {
  /** `list` is what the owner wrote down: [{ base, key, model } or { command: [...], name, env }]. Servers on the usual ports are found by themselves. */
  constructor({ list = [], knock = true, more = () => [] }) { super(); this.more = more; list = list.map(known); this.source = servers({ knock, saved: async () => list.filter((x) => x.base) }); this.commands = list.filter((x) => Array.isArray(x.command)); }
  async look() {
    const routes = new Map();
    for (const c of this.commands) {
      const run = command(c), route = { name: c.name ?? path.basename(c.command[0]), think: run, room: c.room, free: c.free !== false, own: c.own === true };
      // Only the built-in adapter accepts a level. Never change an arbitrary command.
      if (Object.hasOwn(c, DEXT)) {
        route.efforts = DEXT_LEVELS;
        if (c[DEXT]) route.defaultEffort = c[DEXT];
        route.think = (q) => accepts(route, q.effort) ? command({ ...c, command: dextCommand(q.effort) })(q) : run(q);
      }
      routes.set('run:' + (c.name ?? c.command[0]), route);
    }
    for (const r of await this.source.routes()) routes.set(r.id, r); this.found = routes; this.put();
  }
  /** What was found, and after it what somebody signed in to. */
  put() { this.routes = new Map([...(this.found ?? []), ...this.more().map((r) => [r.id, r])]); }
  /** The model for a job: the one that was chosen for it, else the first. What is only for one person is never taken by itself. `other`: somebody else than the owner asked for the job, and no plan of the owner's works for them. */
  pick(id, other = false) { const all = id ? [this.routes.get(id)] : [...this.routes.values()].filter((r) => !r.only); return all.find((r) => r && !(other && (r.only || r.own))); }
}
