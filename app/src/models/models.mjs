// Which model answers. Anything that can turn words into words will do, wherever it runs. The nearest that is ready goes first:
// this device, then your own machines, then ones others lend you, then the internet. Once tried on this device, a request is never retried elsewhere.
import { asked, deepSeek, direct, isClaude, nameOf, pass, rowsOf, titleOf, variant } from './providers.mjs'; import { whole } from './whole.mjs'; import { hereAt } from '../core/near.mjs';
import { accepts, effortsFor, levels, reasoning, title } from './effort.mjs';
const PLACE = ['this computer', 'your machine', 'lent to you', 'the internet'];

/** A route: { id, name, where, near: 0 to 3, free, room (characters it can take), ample (it has that room already, and using it costs no more memory), lines (how many requests it answers at the same time), is (see `whose`), think({ system, messages, signal, onText, onThought, talk }) -> { text } }.
 * onThought hears what a model thinks before it writes, from those that tell.
 * `only`: it answers this person alone, by a plan of theirs, and is never offered to others. A source: { routes() -> [route], on?(run), look?() }. */
/** How many billion numbers a model is made of, as far as its server or its name says. Most that say nothing are of middling size. */
export const billions = (name, size) => { const t = /^[\d.]+[BM]$/i.test(size ?? '') ? size : /(?:^|[^\w.])(\d+(?:\.\d+)?b|\d{3}m)(?![a-z\d])/i.exec(name)?.[1]; return t ? parseFloat(t) / (/m$/i.test(t) ? 1000 : 1) : 8; };
/** The smallest ones answer, but cannot write a tool: a better one on another machine of one's own goes first. */
const place = (r) => (r.near < 1.5 && (r.tiny ?? billions(r.name) < 3) ? 1.5 : r.near);

export const isHere = hereAt;
/** An address inside one's own network: a computer in the house, or one reached through a private net like Tailscale. */
export const isHome = (url) => {
  let h; try { h = new URL(url).hostname.replace(/^\[|\]$/g, ''); } catch { return false; } const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h);
  if (ip) { const [a, b] = [+ip[1], +ip[2]]; return a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b < 128); }
  return h.includes(':') ? /^(f[cd]|fe[89ab])/i.test(h) : !h.includes('.') || /\.(local|lan|home|internal|home\.arpa|ts\.net)$/i.test(h);
};
/** The model `model` of the server at `base`, however its address is written. Several sources may find the same one: the extension knocks itself, Spindle's engine looks too,
 * and somebody may have typed it in. */
export const whose = (base, model) => { let at = String(base); try { const u = new URL(base); at = `${isHere(base) ? 'here' : u.hostname}:${u.port || (u.protocol === 'https:' ? 443 : 80)}${u.pathname.replace(/\/+$/, '').replace(/\/v1$/, '')}`; } catch { /* as it is */ } return `${at}|${model}`; };
/** Whose cloud a model of Ollama runs in, by its name: then it is not on this computer, though it is listed there. */
export const cloudOf = (model) => (/[:-]cloud$/.test(model) ? 'ollama.com' : null);

/** How much of a canvas a model gets to read, in characters: as a rule, and at the most. */
const USUAL = 60_000, FULL = 200_000;

export class Models {
  reads = {};
  efforts = {};
  constructor({ sources = [], keep, far = false, inWorker = null }) { this.inWorker = inWorker; this.far = far; this.sources = sources; this.keep = keep; this.hears = new Set(); this.asked = new Map(); this.all = []; this.chosen = null; for (const s of sources) s.on?.(() => this.look(s)); }
  async open(channel = null) {
    this.channel = channel;
    if (channel) channel.onmessage = ({ data }) => this.settings().then(() => data === 'servers' && this.look(this.addresses)).catch(() => {});
    await this.settings(); await this.look(); return this;
  }
  // A broadcast updates the other bars, but a sleeping tab can miss it.
  // Read the actual limits before sending, including after a worker probe.
  async settings() {
    const saving = this.saving;
    try {
      if (saving) await saving;
      const [choice, policy] = await Promise.all([this.keep.get('model'), this.keep.get('modelPolicy')]);
      if (saving !== this.saving) return this.settings();
      const chosen = choice ?? null, localOnly = policy?.localOnly === true, schemaOnly = policy?.schemaOnly === true, reads = policy?.reads ?? {}, efforts = policy?.efforts ?? {};
      if (this.chosen === chosen && this.localOnly === localOnly && this.schemaOnly === schemaOnly && JSON.stringify(this.reads) === JSON.stringify(reads) && JSON.stringify(this.efforts) === JSON.stringify(efforts)) return;
      Object.assign(this, { chosen, localOnly, schemaOnly, reads, efforts });
    } catch { throw Object.assign(Error('Could not check your model settings. No request sent.'), { interrupted: true }); }
    for (const run of this.hears) run();
  }
  async save(write) {
    this.saving = Promise.resolve(write);
    await this.saving; this.channel?.postMessage('changed'); await this.settings();
  }
  get addresses() { return this.sources.find((s) => s.checkServer); }
  async serversChanged(checked = null) {
    this.channel?.postMessage('servers');
    await this.settings(); return this.look(this.addresses, checked);
  }
  policy(patch) {
    // Ticking one box must not untick the other in another tab.
    const merge = (old) => ({ localOnly: old?.localOnly === true, schemaOnly: old?.schemaOnly === true, ...(old?.reads && { reads: old.reads }), ...(old?.efforts && { efforts: old.efforts }), ...(typeof patch === 'function' ? patch(old) : patch) });
    const key = 'modelPolicy';
    const write = async () => this.keep.change ? this.keep.change(key, merge) : this.keep.set(key, merge(await this.keep.get(key)));
    return this.save(write());
  }
  add(source) { this.sources.push(source); source.on?.(() => this.look(source)); return this.look(source); }
  on(what, run) { this.hears.add(run); return () => this.hears.delete(run); }
  /** Looks again at what there is: with `only`, at that one source, which has just said it has news, and what the others said last still counts. Somebody who comes or goes is
   * news of the canvas, and no reason to ask every model server and every provider again. Slow or broken sources never hold up the others. Looks can overlap, when somebody
   * joins while a model is being added: each answers with what it found itself, unless a later one was quicker. */
  async look(only = null, checked = null) {
    const ask = async (s) => { try { return await Promise.race([s === only && checked ? s.routes(checked) : s.routes(), new Promise((r) => setTimeout(r, 6000, []))]); } catch { return []; } };
    for (const s of this.sources) if (!only || s === only || !this.asked.has(s)) this.asked.set(s, ask(s)); const n = (this.n = (this.n ?? 0) + 1), lists = await Promise.all(this.sources.map((s) => this.asked.get(s)));
    if (n < (this.got ?? 0)) return this.all; this.got = n;
    const shown = () => JSON.stringify([this.label(), this.all.map((r) => [r.id, r.near, r.free, r.room, r.efforts, r.defaultEffort, r.alternative, r.also])]), was = shown();
    // Found twice, it is listed once: as the first source knows it, which asked the server itself. It still answers to its other names.
    const all = []; for (const r of lists.flat()) { const twin = r.is && all.find((x) => x.is === r.is); if (twin) twin.also.push(r.id); else all.push({ ...r, i: all.length, also: [] }); }
    this.all = all.sort((a, b) => place(a) - place(b) || a.i - b.i); if (only?.checkServer || shown() !== was) for (const run of this.hears) run(); return this.all;
  }
  choose(id) { return this.save(this.keep.set('model', id)); }
  async chooseOnline(id, was, signal) {
    const write = this.keep.chooseOnline(id, was, signal);
    try { await this.save(write); }
    catch {
      // A retry must be able to read the old choice. Do not clear a newer
      // pending write or a failed change to the user's privacy settings.
      if (this.saving === write) this.saving = null;
      throw Error('Couldn’t save your model choice. Check the available storage and try again.');
    }
    if (this.localOnly || this.chosen !== id) throw Error('Your model settings changed. Check them before switching.');
  }
  /** The one that was chosen, if it is there now. */
  get picked() { return this.all.find((r) => r.id === this.chosen || r.also.includes(this.chosen)) ?? null; }
  // An explicit choice is a constraint, not an ordering hint. Do not silently
  // send a request elsewhere if discovery loses that route or a local call fails.
  line() {
    const candidates = this.chosen ? [this.picked].filter(Boolean) : this.all.filter((r) => !r.alternative);
    if (this.localOnly) return candidates.filter((r) => r.near === 0);
    // A tiny local model can come after a machine of one's own. Once the
    // request reaches this device, never retry it on a more distant route.
    const local = candidates.findIndex((r) => r.near === 0);
    return local < 0 ? candidates : candidates.filter((r, i) => i < local || r.near === 0);
  }
  get first() { return this.line()[0] ?? null; }
  ready() { return !!this.first; }
  free() { return this.first?.free === true; }
  /** Whether the model that is next reads as much of a large canvas as it can take, or only what matters most. It does so by itself where the room for it is there already. Where a model at home would
   * have to be loaded anew for that, with more memory, it does not. Either can be changed, for each model. null: it can take no more than that anyway, so there is nothing to choose. */
  get large() { const r = this.first; return r?.room > USUAL ? this.reads[r.is ?? r.id] ?? (r.near === 3 || r.ample === true) : null; }
  read(large) { const r = this.first; return r ? this.policy((old) => ({ reads: { ...old?.reads, [r.is ?? r.id]: large } })) : Promise.resolve(); }
  effort(r = this.first) {
    const value = r && this.efforts[r.is ?? r.id];
    // Older browsers offered Medium, which the direct DeepSeek API treats as High.
    if (value === 'medium' && r.id.startsWith('url:') && deepSeek(r.id.slice(4, r.id.indexOf('|'))) && !accepts(r, value) && accepts(r, 'high')) return 'high';
    return accepts(r, value) ? value : 'auto';
  }
  setEffort(value, r = this.first) {
    if (!r || (value !== 'auto' && !accepts(r, value))) return Promise.resolve();
    return this.policy((old) => {
      const efforts = { ...old?.efforts }, key = r.is ?? r.id;
      if (value === 'auto') delete efforts[key]; else efforts[key] = value;
      return { efforts };
    });
  }
  /** How many characters of what is on the canvas may go along with a request. `least`: what it cannot do without, such as the tool that is to be changed, goes along wherever it fits. */
  room(least = 0) { return Math.min(this.first?.room ?? USUAL, Math.max(this.large ? FULL : USUAL, least)); }
  /** Whether a whole question fits, and an answer of so many letters after it, as far as anybody knows. How much a model takes is reckoned back from `room`, which is all
   * that is known of a lent one: see `fit` below. */
  fits({ system = '', messages, talk = {}, letters = Infinity }) { const room = (talk.route ?? this.first)?.room; if (!room) return true; const half = (room * MORE + GUIDES) / LETTERS, most = half + Math.min(half, WRITE); return asks(system, messages) + Math.min(letters / LETTERS, half, WRITE) <= most; }
  /** What to say when there is none. `lack` knows who in this canvas could lend one; `far` is a page from the web, which nobody's own models answer by themselves. */
  lacking() {
    if (this.planEnded?.()) return 'Your ChatGPT sign-in has ended. Sign in again, or choose another model.';
    if (this.chosen && !this.picked) return 'Your chosen model is away. Wait for it or choose another model.';
    if (this.localOnly && !this.first) return 'This device only. Choose a running model on this computer.';
    return this.lack?.() ?? (this.far ? 'This needs a model first. There are free ones too.' : 'No model yet. Start Ollama, LM Studio or llama.cpp on this computer, or choose one.'); }
  effortLabel(r, value = this.effort(r)) {
    if (!r?.efforts?.length) return '';
    return `Effort: ${title(value)}${value === 'auto' && r.defaultEffort ? ` (${title(r.defaultEffort)})` : ''}`;
  }
  label(r = this.first, effort, answeredBy = r?.name) { return r ? [answeredBy, r.where ?? PLACE[r.near], this.effortLabel(r, effort)].filter(Boolean).join(' · ') : 'no model yet'; }

  /** `talk`: several questions that belong together, answered by one model; without it, this is the only one. `anyone`: this person did not ask for it just now, so what answers them alone is left out. */
  async think({ talk, ...q }) { if (talk) return this.answer({ ...q, talk }); const once = {}; try { return await this.answer({ ...q, talk: once }); } finally { once.end?.(); } }
  async answer({ system = '', messages, signal = null, onText = null, onThought = null, talk, anyone = false, freeOnly = false, checkPermission = null, turn = null, onRoute = null, onStatus = null }) {
    await this.settings();
    const resume = turn?.resume;
    const allowed = (r) => (!anyone || !r.only) && (!freeOnly || r.free === true);
    const line = (talk.route ? [talk.route] : this.line()).filter((r) => allowed(r) && (!resume || (r.id === resume.route && r.near === resume.near)));
    if (!line.length) throw Error(this.lacking());
    let why = null, begun = false;
    for (const r of line) {
      let all = ''; const quiet = new AbortController(), stop = () => quiet.abort(); signal?.addEventListener('abort', stop); if (signal?.aborted) quiet.abort();
      // Continue a request at its original level; fallbacks use their own setting.
      const effort = (resume ? resume.effort : talk.route ? talk.effort : this.effort(r)) ?? 'auto';
      const supports = (route) => effort === 'auto' || accepts(route, effort);
      const changed = () => Object.assign(Error('The model changed. Check your choice before asking again.'), { interrupted: true });
      // Selection, worker discovery and engine setup can all yield to a change
      // of policy. A repair cannot drop samples already in its conversation.
      const beforeSend = async () => {
        await Promise.all([this.settings(), r.checkSaved?.(), checkPermission?.()]); quiet.signal.throwIfAborted();
        if (this.localOnly && r.near !== 0) throw Object.assign(Error('This device only. No further requests sent.'), { interrupted: true });
        if (this.schemaOnly && talk.schemaOnly === false) throw Object.assign(Error('What is in the records is to be left out now. Ask again, and it is.'), { interrupted: true });
        const current = this.all.find((now) => now.id === r.id && now.near === r.near && allowed(now));
        if (!current || !supports(current) || (this.chosen ? this.picked?.id !== r.id : r.alternative || current.alternative)) throw changed();
      };
      try {
        if (!supports(r)) throw changed();
        const q = { system, messages, ...(effort !== 'auto' && { effort }), signal: quiet.signal, talk, turn, beforeSend, onStatus, onText: (t) => { all += t; onText?.(t, all); }, onThought: (t) => { if (typeof t === 'string' && t) onThought?.(t); } };
        if (turn) await turn.select(r, effort);
        await beforeSend();
        onRoute?.(r, effort);
        const worker = turn && this.inWorker && r.stream;
        if (resume && !worker && !r.resumable) throw Error('That model session is no longer available.');
        const out = await (worker ? this.inWorker(r, q) : r.think(q));
        talk.route = r; talk.effort = effort; return { text: out.text ?? all, model: out.answeredBy ?? r.name };
      }
      catch (e) { if (signal?.aborted) throw signal.reason ?? e; if (resume || e.interrupted) throw e; turn?.discard(); why = e; if (all) { begun = true; break; } } // it had begun to answer: another model would answer something else
      finally { signal?.removeEventListener('abort', stop); }
    }
    throw Object.assign(Error(`${line.length > 1 && !begun ? 'No model answered. ' : ''}${why?.message ?? why}`), { why: why?.why ?? 'model' }); // `why`: what the person can do about it. Another model is always worth a try
  }
}

/** Reads a server's stream of `data:` lines. `end` hears when it was said to be over, and not just cut off. */
export async function* events(res, end = () => {}) { const read = res.body.getReader(), text = new TextDecoder(); let held = ''; for (;;) { const { value, done } = await read.read(); held += done ? '\n' : text.decode(value, { stream: true }); let i; while ((i = held.indexOf('\n')) >= 0) { const l = held.slice(0, i).trim(); held = held.slice(i + 1); if (l.startsWith('data:')) { const d = l.slice(5).trim(); if (d === '[DONE]') return end(); try { yield JSON.parse(d); } catch { /* not whole */ } } } if (done) return; } }

/** Reads a stream with one whole answer on each line, as Ollama sends them. */
export async function* answers(res) { const read = res.body.getReader(), text = new TextDecoder(); let held = ''; for (;;) { const { value, done } = await read.read(); held += done ? '\n' : text.decode(value, { stream: true }); let i; while ((i = held.indexOf('\n')) >= 0) { const l = held.slice(0, i).trim(); held = held.slice(i + 1); if (l) try { yield JSON.parse(l); } catch { /* not whole */ } } if (done) return; } }
/** How many letters make a token, how much more than tools goes along (for every three letters of them, one of records), and how long the instructions are. */
const LETTERS = 2.8, MORE = 1.34, GUIDES = 5000;
/** About how many tokens a text is: rather too many than too few. Other alphabets need more than one for a letter. */
export const tokens = (text) => { let plain = 0; for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) < 128) plain++; return Math.ceil(plain / LETTERS + (text.length - plain) * 1.4); };
const asks = (system, messages) => messages.reduce((n, m) => n + tokens(m.content) + 8, system ? tokens(system) + 8 : 0);
const why_ = async (res) => { const why = (await res.text().catch(() => '')).slice(0, 300); try { const { error } = JSON.parse(why); return error?.message ?? (typeof error === 'string' ? error : why); } catch { return why || res.statusText; } };
/** A server that was started for less than this needs says so in many ways, none of which help the person. */
const tight = (model, said, need) => (/context (length|size|window|limit)|n_ctx|too many tokens|prompt is too long|exceeds? the (available|maximum) context/i.test(said) ? Error(`${model} was started with too little room for this. Start it with a context length of ${Math.ceil(need / 4096) * 4096} or more.`) : null);
/** What an answer may take, with what a model thinks before it. */
const WRITE = 8192;
const hostOf = (url) => { try { return new URL(url).host; } catch { return null; } };

/** Ollama, asked in its own way. In the common one nobody can say how much there is to take in: on most computers it stops at 4096 tokens, and drops the rest
 * without a word. A larger size takes more memory, and the model is loaded anew for it: so it grows in steps, when a request needs it, and never shrinks. `most` is
 * what the model was made for. */
export function ollama({ root, model, most = 32_768, key = null, call = (...a) => fetch(...a) }) {
  let size = Math.min(16_384, most);
  return whole(model, async ({ system, messages, signal, onText, onThought, effort }) => {
    const all = [...(system ? [{ role: 'system', content: system }] : []), ...messages], size_ = asks(system, messages), need = size_ + Math.min(WRITE, most / 2); if (size_ > most * 0.9) throw Error(`${model} cannot take in this much at once. A larger model can.`);
    while (size < need && size < most) size = Math.min(most, Math.log2(size) % 1 ? (size / 3) * 4 : size * 1.5); // 16, 24, 32, 48, 64 thousand
    const res = await call(`${root}/api/chat`, { ...direct, method: 'POST', signal, headers: { 'content-type': 'application/json', ...(key && { authorization: `Bearer ${key}` }) }, body: JSON.stringify({ model, messages: all, stream: true, ...(effort && { think: effort === 'on' ? true : effort === 'off' ? false : effort }), truncate: false, shift: false, options: { num_ctx: size } }) });
    if (!res.ok) throw Error(`${model} answered ${res.status}: ${await why_(res)}`);
    let text = '', over = null; for await (const e of answers(res)) { if (e.error) throw Error(String(e.error)); const t = e.message?.content; if (e.message?.thinking) onThought?.(e.message.thinking); if (t) { text += t; onText?.(t); } if (e.done) over = e.done_reason || 'stop'; }
    if (!over) throw Error(`${model} was cut off in the middle of its answer.`); return { text, more: over === 'length' };
  }, hostOf(root));
}

/** Any server that speaks the common chat format: LM Studio, llama.cpp, vLLM, and most providers. */
export function chat({ base, model, key = null, call = (...a) => fetch(...a), more = {} }) {
  return whole(model, async ({ system, messages, signal, onText, onThought, beforeSend, effort }) => {
    const ask = (more) => call(`${base.replace(/\/$/, '')}/chat/completions`, { ...direct, method: 'POST', signal, headers: { 'content-type': 'application/json', ...(key && { authorization: `Bearer ${key}` }) }, body: JSON.stringify({ model, stream: true, messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages], ...more, ...reasoning(base, effort) }) });
    let res = await ask(more);
    if (res.status === 400 && Object.keys(more).length) { await beforeSend?.(); res = await ask({}); } // what a provider wants today, it may refuse tomorrow
    const need = () => tokens(system + messages.map((m) => m.content).join('')) + WRITE;
    if (!res.ok) { const said = await why_(res); throw tight(model, said, need()) ?? Error(`${model} answered ${res.status}: ${said}`); }
    let text = '', over = null; for await (const e of events(res, () => { over ??= 'stop'; })) { if (e.error) { const said = e.error.message ?? (typeof e.error === 'string' ? e.error : 'The model stopped with an error.'); throw tight(model, said, need()) ?? Error(said); } const c = e.choices?.[0], t = c?.delta?.content, thought = c?.delta?.reasoning_content ?? c?.delta?.reasoning; /* two names for the same */ if (thought) onThought?.(thought); if (t) { text += t; onText?.(t); } if (c?.finish_reason) over = c.finish_reason; }
    if (!over || ['insufficient_system_resource', 'aborted', 'error'].includes(over)) throw Error(`${model} was cut off in the middle of its answer.`); if (over === 'content_filter') throw Error(`${model} will not do this. Say it in other words, or choose another model.`); return { text, more: over === 'length' };
  }, hostOf(base));
}

/** Anthropic, asked in its own way. The instructions are the same each time, so it is told to keep them: that is quicker, and costs a tenth. `thinks`: this one thinks before it answers
 * whatever it is asked, but tells of it only when it is asked to. */
export function claude({ base, model, key = null, most = null, thinks = false, call = (...a) => fetch(...a) }) {
  return whole(model, async ({ system, messages, signal, onText, onThought, beforeSend, effort }) => {
    const ask = (more) => call(`${base.replace(/\/$/, '')}/messages`, { ...direct, method: 'POST', signal, headers: { 'content-type': 'application/json', ...pass(base, key) }, body: JSON.stringify({ model, max_tokens: Math.min(64_000, most ?? 64_000), stream: true, ...more, ...(effort && { output_config: { effort } }), ...(system && { system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] }), messages }) });
    let res = await ask(thinks ? { thinking: { type: 'adaptive', display: 'summarized' } } : {}); if (res.status === 400 && thinks) { await beforeSend?.(); res = await ask({}); }
    if (!res.ok) throw Error(`${model} answered ${res.status}: ${await why_(res)}`); let text = '', over = null;
    for await (const e of events(res)) { if (e.type === 'error') throw Error(e.error?.message ?? 'The model stopped with an error.'); if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') { text += e.delta.text; onText?.(e.delta.text); } if (e.delta?.type === 'thinking_delta') onThought?.(e.delta.thinking); if (e.type === 'message_delta' && e.delta?.stop_reason) over = e.delta.stop_reason; }
    if (!over) throw Error(`${model} was cut off in the middle of its answer.`); if (over === 'refusal') throw Error(`${model} will not do this. Say it in other words, or choose another model.`); if (!['end_turn', 'stop_sequence', 'max_tokens'].includes(over)) throw Error(`${model} stopped before the end, so its answer is not whole.`); return { text, more: over === 'max_tokens' };
  }, hostOf(base));
}

/** How long a program on this computer may take to say that it is there. One that is not there is refused at once, after two seconds on Windows; but one whose computer is busy with a model takes its time. */
export const PATIENCE = 5000;
export const HERE = [['Ollama', 11434], ['LM Studio', 1234], ['llama.cpp', 8080], ['vLLM', 8000], ['Jan', 1337]];
/** Model servers on this computer, found by knocking, and any address the person typed in, which `typed` may reach in ways a knock should not.
 * `saved` gives [{ base, model, key, name }]. `knock` may be a question of its own: a page from the web has to ask first. */
export function servers({ saved = async () => [], paired = false, call = (...a) => fetch(...a), typed: reach = call, knock = true, ports = HERE } = {}) {
  /** Of several on one server, the one that is likely to do best goes first: not a very small one, and rather one made for writing programs. Else as the server lists them. */
  const best = (id, size) => (billions(id, size) < 3 ? 2 : 0) + (/cod(e|er|ing)|devstral/i.test(id) ? 0 : 1);
  const short = (id) => id.split('/').pop().replace(/\.gguf$/i, '').slice(0, 40), fit = (most) => (most > 0 ? { room: Math.max(4000, Math.round(((most - Math.min(WRITE, most / 2)) * LETTERS - GUIDES) / MORE)) } : {});
  const route = (base, model, name, key, call, { most = null, ample = false, lines = null, far = null, size = null, longest = null, title = null, ollamaAt = null, thinks = false, info = {} } = {}) => {
    // A server may still accept the model by name when discovery failed.
    if (isHere(base) || isHome(base)) far ||= cloudOf(model);
    const here = isHere(base) && !far, home = isHome(base) && !far;
    const type = ollamaAt ? 'ollama' : isClaude(base) ? 'claude' : 'chat';
    const options = { model, key, ...(ollamaAt ? { root: ollamaAt, most } : { base, ...(type === 'claude' ? { most: longest, thinks } : { more: asked(base) }) }) };
    const think = { ollama, chat, claude }[type]({ ...options, call }), efforts = effortsFor(type, base, model, info);
    return { id: `url:${base}|${model}`, is: whose(base, model), name: title ?? short(model), where: here ? `${name}, this computer` : far ?? nameOf(base) ?? new URL(base).host, near: here ? 0 : home ? 1 : 3, free: here || (home && !key), tiny: billions(model, size) < 3, ...fit(most), ...(ample && { ample }), ...(lines > 0 && { lines }), efforts, think, stream: () => ({ type, options }) };
  };
  /** The models of a server, each as what `route` needs to know. Any server may be Ollama, wherever it is, and that one is asked in its own way. Both questions go out
   * at once, so that one that is switched off holds nobody up twice; what it turned out to be is remembered. */
  const own = new Map(), started = new Map();
  const list = async (base, key, call, ms = PATIENCE, want = null) => {
    const since = Date.now();
    const meant = (name) => name === want || name === `${want}:latest`, among = (all, name, rank) => (want ? all.filter((m) => meant(name(m))) : all.filter((m) => fine(name(m))).sort((a, b) => rank(a) - rank(b)).slice(0, 12)); // one that was chosen by name counts wherever it stands in the list
    const ask = async (url, body, most = ms) => { const r = await call(url, { ...direct, signal: AbortSignal.timeout(most), headers: { ...pass(base, key), ...(body && { 'content-type': 'application/json' }) }, ...(body && { method: 'POST', body: JSON.stringify(body) }) }); if (!r.ok) throw Error(String(r.status)); return r.json(); }, fine = (x) => typeof x === 'string' && !/embed|rerank|whisper|tts/i.test(x), root = /\/v1$/.test(base) && !nameOf(base) ? base.slice(0, -3) : null; // a provider that is known by name is no Ollama
    const [is, plain] = await Promise.all([own.get(base) ?? (root && ask(`${root}/api/version`).then((v) => typeof v?.version === 'string', () => false)), ask(`${base}/models${isClaude(base) ? '?limit=200' : ''}`).catch((e) => e)]); if (is || !(plain instanceof Error)) own.set(base, !!is);
    if (is) {
      const { models } = await ask(`${root}/api/tags`).catch(() => ({})); if (Array.isArray(models)) { const own_ = among(models, (m) => m?.name, (m) => best(m.name, m.details?.parameter_size)); if (want && !own_.length) own_.push({ name: want }); return (await Promise.all(own_.map(async (m) => {
        const about = m.details?.context_length > 0 && Array.isArray(m.capabilities) ? m : await ask(`${root}/api/show`, { model: m.name }).catch(() => null), most = about?.details?.context_length ?? Object.entries(about?.model_info ?? {}).find(([k]) => k.endsWith('.context_length'))?.[1]; if (Array.isArray(about?.capabilities) && !about.capabilities.includes('completion') && !want) return null;
        const far = m.remote_host ? String(m.remote_host).replace(/^https?:\/\//, '').replace(/[:/].*$/, '') : cloudOf(m.name); const able = most > 0 ? most : far ? 131_072 : 32_768; return [m.name, { most: able, far, size: m.details?.parameter_size, ollamaAt: root, info: about ?? m }]; // a model may run in its maker's cloud, though it is listed here
      }))).filter(Boolean); }
    }
    if (plain instanceof Error) throw plain; const rows = among(want ? (Array.isArray(plain) ? plain : plain.data ?? []) : rowsOf(plain), (m) => m?.id, (m) => (isHere(base) || isHome(base) ? best(m.id) : 0));
    // The list of llama.cpp says what a model was made for, and not what it was started with. That it tells elsewhere. One with several models to load says it in the list, and must not be asked: it would load one.
    // Whoever is too busy to say it is taken for what they last said, and nobody waits long for it: see look().
    const [one] = rows, at = `${base}|${one?.id}`; if (root && rows.length === 1 && one.owned_by === 'llamacpp' && !one.status) await ask(`${root}/props`, null, Math.max(1, Math.min(1500, 5500 - (Date.now() - since)))).then((p) => { const n = p?.default_generation_settings?.n_ctx; if (n > 0) started.set(at, { n_ctx: n, caps: p.chat_template_caps, lines: p.total_slots > 0 ? p.total_slots : null }); }, () => {});
    const has = (m) => [started.get(`${base}|${m.id}`)?.n_ctx, m.max_model_len, m.loaded_context_length, m.context_length, m.context_window, m.meta?.n_ctx].find((x) => x > 0) ?? null;
    return rows.map((m) => [m.id, { info: { ...m, ...started.get(`${base}|${m.id}`)?.caps }, ample: has(m) !== null, lines: started.get(`${base}|${m.id}`)?.lines ?? null, title: nameOf(base) ? titleOf(m) : null, longest: m.max_tokens > 0 ? m.max_tokens : null, thinks: m.capabilities?.thinking?.types?.adaptive?.supported === true && !/-4-/.test(m.id), /* those before the fifth think only when they are told to, and that would cost more than what was asked for */ most: m.max_input_tokens > 0 ? m.max_input_tokens : has(m) ?? (m.max_context_length > 0 ? m.max_context_length : null) }]);
  };
  // A worker or repair may still hold a route from before a key was
  // forgotten. Do not wait for the next round of discovery to retire it.
  const same = (x, s) => x.base === s.base && x.model === s.model && x.key === s.key;
  const canPair = (s, mine) => paired && !s.separate && deepSeek(s.base) && variant(s.model) && !mine.some((x) => x !== s && x.base === s.base && variant(x.model));
  const from = async (s, pair = false) => {
    const all = await list(s.base, s.key, reach, s.model ? 2500 : 5000, pair ? null : s.model).catch(() => []);
    // A browser key can switch to the other model the provider lists. This is
    // an explicit choice only, never an automatic fallback or a new loan.
    // A machine's models.json and separately saved keys stay pinned as written.
    let rows = all;
    if (pair) {
      const other = all.find(([id]) => variant(id) && variant(id) !== variant(s.model));
      rows = [all.find(([id]) => id === s.model) ?? [s.model]];
      if (other) rows.push(other);
    }
    if (s.model && !rows.length) rows = [[s.model]];
    return rows.map(([m, more]) => {
      const r = route(s.base, m, s.name ?? 'Model server', s.key, reach, more);
      if (pair && m !== s.model) r.alternative = true;
      if (paired && !pair && s.model && deepSeek(s.base)) r.separate = true;
      r.checkSaved = async () => {
        const mine = await saved(), current = mine.find((x) => same(x, s));
        if (!current || (r.alternative && !canPair(current, mine)))
          throw Object.assign(Error('The saved model changed. Check your choice before asking again.'), { interrupted: true });
      };
      return r;
    });
  };
  return {
    async checkServer(s) { return { server: s, routes: await from(s) }; },
    async routes(checked) {
      const mine = await saved(), known = new Set(mine.map((s) => s.base));
      const look = async () => ((typeof knock === 'function' ? await knock() : knock) ? Promise.all(ports.map(async ([name, port]) => { const base = `http://127.0.0.1:${port}/v1`; if (known.has(base)) return []; try { return (await list(base, null, call)).map(([m, more]) => route(base, m, name, null, call, more)); } catch { return []; } })) : []);
      const [found, typed] = await Promise.all([look(), Promise.all(mine.map((s) => checked && same(s, checked.server) ? checked.routes : from(s, canPair(s, mine)).catch(() => [])))]);
      return [...typed.flat(), ...found.flat()]; // both at once: neither waits for the other
    },
  };
}

/** Models that others here offer, from a machine or from their browser. The words go there sealed; nobody on the way can read them. */
export function machines(space) {
  const owner = (pub) => { const p = space.people.get(pub); return p?.machine ? p.owner : space.self(pub); }, calls = new Map();
  space.on('say:thought', (d, f) => { const c = calls.get(d?.id); if (!c || c.sid !== f.sid) return; c.seen = Date.now(); c.heard = true; if (typeof d.h === 'string') c.onThought(d.h); if (typeof d.t === 'string') c.onText(d.t); if (d.done) c.ok({ text: typeof d.text === 'string' ? d.text : undefined }); if (d.error) c.no(Object.assign(Error(String(d.error).slice(0, 300)), typeof d.why === 'string' && { why: d.why })); });
  space.on('left', (sid) => { for (const c of calls.values()) if (c.sid === sid) c.no(Object.assign(Error('That machine went away.'), { interrupted: true })); });
  return {
    think, on: (run) => space.on('people', run),
    async routes() { const out = []; for (const s of space.present) { const p = space.people.get(s.by); if (!p || s.by === space.me.pub || !space.inside(s.by) || !Array.isArray(s.offers?.think)) continue; const mine = owner(s.by) === space.self(space.me.pub), may = space.takesPart(space.me.pub); for (const m of s.offers.think.slice(0, 20)) if (typeof m?.id === 'string' && (mine || (may && m.all === true)) && !out.some((r) => r.id === `machine:${s.by}|${m.id}`)) out.push({ id: `machine:${s.by}|${m.id}`, name: String(m.name ?? m.id).slice(0, 50), where: p.machine || !mine ? p.name : 'another device of yours', near: mine ? 1 : 2, free: m.free !== false, efforts: levels(m.efforts), ...(accepts(m, m.defaultEffort) && { defaultEffort: m.defaultEffort }), ...(Number.isFinite(m.room) && { room: m.room }), ...(m.ample === true && { ample: true }), ...(m.lines > 0 && { lines: Number(m.lines) }), ...(m.own === true && { only: true }), resumable: true, think: (r) => think(s.sid, m.id, r) }); } return out; },
  };
  function think(sid, model, { system, messages, signal, onText, onThought, turn, effort }) {
    signal?.throwIfAborted();
    const old = turn?.resume?.handle;
    if (old && (old.sid !== sid || !old.id)) throw Error('That machine no longer has this turn.');
    const id = old?.id ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, '0')).join('');
    const release = () => space.say('unthink', { id }, sid).catch(() => {});
    turn?.keep({ id, sid, previous: space.sid }, release);
    return new Promise((ok, no) => {
      const end = (f) => (x) => { clearInterval(wait); calls.delete(id); signal?.removeEventListener('abort', stop); f(x); };
      const stop = () => { if (!turn) release(); c.no(Error('Stopped.')); };
      const c = { sid, seen: Date.now(), onText: (t) => onText?.(t), onThought: (t) => onThought?.(t), ok: end(ok), no: end(no) };
      const wait = setInterval(() => {
        if (Date.now() - c.seen > (old && !c.heard ? 10_000 : 90_000)) c.no(Object.assign(Error('That machine stopped answering.'), { interrupted: true }));
      }, 2500);
      calls.set(id, c); signal?.addEventListener('abort', stop);
      // No system, prompt or second provider call on recovery, even if an older
      // machine doesn't know how to follow a turn.
      space.say(old ? 'follow' : 'think', old ? { id, model } : { id, model, system, messages, ...(effort && { effort }), follow: !!turn }, sid).catch(c.no);
    });
  }
}
