// Which model answers. Anything that can turn words into words will do, wherever it runs. The nearest that is ready goes first:
// this device, then your own machines, then ones others lend you, then the internet. If one cannot be reached, the next takes over.
const PLACE = ['this computer', 'your machine', 'lent to you', 'the internet'];

/** A route: { id, name, where, near: 0 to 3, free, room (characters it can take), think({ system, messages, signal, onText, talk }) -> { text } }.
 * A source: { routes() -> [route], on?(run), look?() }. */
export class Models {
  constructor({ sources = [], keep }) { this.sources = sources; this.keep = keep; this.hears = new Set(); this.all = []; this.chosen = null; for (const s of sources) s.on?.(() => this.look()); }
  async open() { this.chosen = (await this.keep.get('model')) ?? null; await this.look(); return this; }
  add(source) { this.sources.push(source); source.on?.(() => this.look()); return this.look(); }
  on(what, run) { this.hears.add(run); return () => this.hears.delete(run); }
  /** Looks again at what there is. Slow or broken sources never hold up the others. Looks can overlap, when somebody joins while a model is being added:
   * each answers with what it found itself, unless a later one was quicker. */
  async look() {
    const n = (this.n = (this.n ?? 0) + 1), lists = await Promise.all(this.sources.map(async (s) => { try { return await Promise.race([s.routes(), new Promise((r) => setTimeout(r, 6000, []))]); } catch { return []; } }));
    if (n < (this.got ?? 0)) return this.all; this.got = n; const was = JSON.stringify([this.label(), this.all.map((r) => r.id)]);
    this.all = lists.flat().map((r, i) => ({ ...r, i })).sort((a, b) => a.near - b.near || a.i - b.i); if (JSON.stringify([this.label(), this.all.map((r) => r.id)]) !== was) for (const run of this.hears) run(); return this.all;
  }
  async choose(id) { this.chosen = id; await this.keep.set('model', id); for (const run of this.hears) run(); }
  line() { const one = this.all.find((r) => r.id === this.chosen); return one ? [one] : this.all; }
  get first() { return this.line()[0] ?? null; }
  ready() { return this.all.length > 0; }
  free() { return this.first?.free === true; }
  room() { return Math.min(this.first?.room ?? 60_000, 200_000); }
  label() { const r = this.first; return r ? `${r.name} · ${r.where ?? PLACE[r.near]}` : 'no model yet'; }

  async think({ system = '', messages, signal = null, onText = null, talk = {} }) {
    const line = talk.route ? [talk.route] : this.line(); if (!line.length) throw Error(this.lack?.() ?? 'No model yet. Start Ollama, LM Studio or llama.cpp on this computer, or choose one with the round button in the corner.');
    let why = null;
    for (const r of line) {
      let all = ''; const quiet = new AbortController(), stop = () => quiet.abort(); signal?.addEventListener('abort', stop); if (signal?.aborted) quiet.abort();
      try { const out = await r.think({ system, messages, signal: quiet.signal, talk, onText: (t) => { all += t; onText?.(t, all); } }); talk.route = r; return { text: out.text ?? all, model: r.name }; }
      catch (e) { if (signal?.aborted) throw signal.reason ?? e; why = e; if (all) break; } // it had begun to answer: another model would answer something else
      finally { signal?.removeEventListener('abort', stop); }
    }
    throw Error(`${line.length > 1 ? 'No model answered. ' : ''}${why?.message ?? why}`);
  }
}

/** Reads a server's stream of `data:` lines. `end` hears when it was said to be over, and not just cut off. */
export async function* events(res, end = () => {}) { const read = res.body.getReader(), text = new TextDecoder(); let held = ''; for (;;) { const { value, done } = await read.read(); held += done ? '\n' : text.decode(value, { stream: true }); let i; while ((i = held.indexOf('\n')) >= 0) { const l = held.slice(0, i).trim(); held = held.slice(i + 1); if (l.startsWith('data:')) { const d = l.slice(5).trim(); if (d === '[DONE]') return end(); try { yield JSON.parse(d); } catch { /* not whole */ } } } if (done) return; } }

/** Any server that speaks the common chat format: Ollama, LM Studio, llama.cpp, vLLM, and most providers. */
export function chat({ base, model, key = null, call = (...a) => fetch(...a), more = {} }) {
  return async ({ system, messages, signal, onText }) => {
    const res = await call(`${base.replace(/\/$/, '')}/chat/completions`, { method: 'POST', signal, headers: { 'content-type': 'application/json', ...(key && { authorization: `Bearer ${key}` }) }, body: JSON.stringify({ model, stream: true, messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages], ...more }) });
    if (!res.ok) { const why = (await res.text().catch(() => '')).slice(0, 300); let said = why; try { said = JSON.parse(why).error?.message ?? why; } catch { /* plain words */ } throw Error(`${model} answered ${res.status}: ${said || res.statusText}`); }
    let text = '', over = null; for await (const e of events(res, () => { over ??= 'stop'; })) { if (e.error) throw Error(e.error.message ?? 'The model stopped with an error.'); const c = e.choices?.[0], t = c?.delta?.content; if (t) { text += t; onText?.(t); } if (c?.finish_reason) over = c.finish_reason; }
    if (!over) throw Error(`${model} was cut off in the middle of its answer.`); if (over === 'length') throw Error(`${model} reached the most it may write at once, so its answer is not whole.`); return { text };
  };
}

const HERE = [['Ollama', 11434], ['LM Studio', 1234], ['llama.cpp', 8080], ['vLLM', 8000], ['Jan', 1337]];
export const isHere = (url) => { try { return /^(localhost|127\.[\d.]+|\[::1\])$/.test(new URL(url).hostname); } catch { return false; } };
/** Model servers on this computer, found by knocking, and any address the person typed in, which `typed` may reach in ways a knock should not.
 * `saved` gives [{ base, model, key, name }]. */
export function servers({ saved = async () => [], call = (...a) => fetch(...a), typed: reach = call, knock = true, ports = HERE } = {}) {
  const names = async (base, key, call, ms = 1500) => { const r = await call(`${base}/models`, { signal: AbortSignal.timeout(ms), headers: key ? { authorization: `Bearer ${key}` } : {} }); if (!r.ok) throw Error(String(r.status)); return ((await r.json()).data ?? []).map((m) => m.id).filter((x) => typeof x === 'string' && !/embed|rerank|whisper|tts/i.test(x)); };
  const short = (id) => id.split('/').pop().replace(/\.gguf$/i, '').slice(0, 40), route = (base, model, name, key, call) => ({ id: `url:${base}|${model}`, name: short(model), where: isHere(base) ? `${name}, this computer` : new URL(base).host, near: isHere(base) ? 0 : 3, free: isHere(base), think: chat({ base, model, key, call }) });
  return { async routes() {
    const mine = await saved(), known = new Set(mine.map((s) => s.base)), found = knock ? await Promise.all(ports.map(async ([name, port]) => { const base = `http://127.0.0.1:${port}/v1`; if (known.has(base)) return []; try { return (await names(base, null, call)).slice(0, 12).map((m) => route(base, m, name, null, call)); } catch { return []; } })) : [];
    const typed = await Promise.all(mine.map(async (s) => { try { return (s.model ? [s.model] : (await names(s.base, s.key, reach, 5000)).slice(0, 12)).map((m) => route(s.base, m, s.name ?? 'Model server', s.key, reach)); } catch { return s.model ? [route(s.base, s.model, s.name ?? 'Model server', s.key, reach)] : []; } })); return [...typed.flat(), ...found.flat()];
  } };
}

/** Models that others here offer, from a machine or from their browser. The words go there sealed; nobody on the way can read them. */
export function machines(space) {
  const owner = (pub) => { const p = space.people.get(pub); return p?.machine ? p.owner : space.self(pub); }, calls = new Map();
  space.on('say:thought', (d, f) => { const c = calls.get(d?.id); if (!c || c.sid !== f.sid) return; c.seen = Date.now(); if (typeof d.t === 'string') c.onText(d.t); if (d.done) c.ok({ text: typeof d.text === 'string' ? d.text : undefined }); if (d.error) c.no(Error(String(d.error).slice(0, 300))); });
  space.on('left', (sid) => { for (const c of calls.values()) if (c.sid === sid) c.no(Error('That machine went away.')); });
  return {
    on: (run) => space.on('people', run),
    async routes() { const out = []; for (const s of space.sessions.values()) { const p = space.people.get(s.by); if (!p || s.by === space.me.pub || !space.inside(s.by) || !Array.isArray(s.offers?.think)) continue; const mine = owner(s.by) === space.self(space.me.pub); for (const m of s.offers.think.slice(0, 20)) if (typeof m?.id === 'string' && (mine || m.all === true) && !out.some((r) => r.id === `machine:${s.by}|${m.id}`)) out.push({ id: `machine:${s.by}|${m.id}`, name: String(m.name ?? m.id).slice(0, 50), where: p.machine || !mine ? p.name : 'another device of yours', near: mine ? 1 : 2, free: m.free !== false, ...(Number.isFinite(m.room) && { room: m.room }), think: (r) => think(s.sid, m.id, r) }); } return out; },
  };
  function think(sid, model, { system, messages, signal, onText }) {
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    return new Promise((ok, no) => {
      const wait = setInterval(() => { if (Date.now() - c.seen > 90_000) c.no(Error('That machine stopped answering.')); }, 5000), end = (f) => (x) => { clearInterval(wait); calls.delete(id); signal?.removeEventListener('abort', stop); f(x); }, stop = () => { space.say('unthink', { id }, sid); c.no(Error('Stopped.')); }, c = { sid, seen: Date.now(), onText: (t) => onText?.(t), ok: end(ok), no: end(no) };
      calls.set(id, c); signal?.addEventListener('abort', stop); space.say('think', { id, model, system, messages }, sid).catch(c.no);
    });
  }
}
