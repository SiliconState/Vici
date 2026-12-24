// Every provider Wasm Spindle can use: keys and sign-ins stay in its vault on this device, and its engine makes the calls.
import { REQUESTS, CHANNEL, answersFor, startEngine } from 'spindle/shared.mjs'; import { cloudOf, whose } from './models.mjs'; import { NAME } from '../name.mjs'; const PLAN = 'chatgpt-plan';
export function spindle() {
  const me = crypto.randomUUID(), out = new BroadcastChannel(REQUESTS), back = new BroadcastChannel(answersFor(me)), all = new BroadcastChannel(CHANNEL), wait = new Map(), hears = new Set(), turns = new Map(), refused = new Set(); let n = 0, know = null;
  back.onmessage = ({ data: d }) => { const w = d?.to === me && wait.get(d.id); if (!w) return; wait.delete(d.id); clearTimeout(w.clock); if (d.ok) w.ok(d.result); else w.no(Error(d.error?.message ?? 'Spindle could not do that.')); };
  all.onmessage = ({ data: d }) => {
    if (['found', 'vault', 'ready'].includes(d?.type)) { know = null; for (const run of hears) run(); }
    if (d?.thread && ['event', 'turn_end'].includes(d.type)) { if (!turns.has(d.thread)) { if (turns.size > 50) turns.clear(); turns.set(d.thread, { early: [] }); } const t = turns.get(d.thread); if (t.run) t.run(d); else t.early.push(d); }
  };
  const ask = (op, args, ms = 30_000) => new Promise((ok, no) => { const id = ++n, clock = setTimeout(() => { wait.delete(id); no(Error('Spindle’s engine did not answer.')); }, ms); wait.set(id, { ok, no, clock }); out.postMessage({ to: 'engine', from: me, id, op, args }); });
  const hello = async () => { await startEngine(); for (let i = 0; ; i++) try { return await ask('hello', {}, 2500); } catch (e) { if (i > 7) throw e; } };
  /** `has`: the models a provider has for this person, the usual one first. The engine puts what the provider itself told in front, and behind that the names it was built with. */
  const state = () => (know ??= hello().then((k) => ({ ...k, has: (p) => { const all = (p.models ?? []).slice(0, k.found?.models?.[p.id]?.count || undefined).map((m) => (typeof m === 'string' ? m : m.id)).filter(Boolean), first = all.indexOf(p.default_model); if (first > 0) all.unshift(...all.splice(first, 1)); return all; } }), (e) => { know = null; throw e; }));
  return {
    // `state` is what the engine knows: its providers, what was found, whose sign-ins it keeps. After a change that was made from here it is asked anew.
    // `refused`: the plans whose sign-in was not accepted any more, though the engine still counts on it: so it is when somebody ends it at OpenAI.
    ask, on: (run) => hears.add(run), state, stale: () => { know = null; }, refused,
    async routes() {
      const k = await state(), has = k.vault?.kinds ?? {}, out = [];
      for (const s of k.found?.local ?? []) if (s.running) for (const m of s.models.slice(0, 12)) { const name = typeof m === 'string' ? m : m.id ?? m.name; if (!name) continue; const far = cloudOf(name); out.push({ id: `spindle:${s.id}|${name}`, ...(s.base && { is: whose(s.base, name) }), name: name.split('/').pop().slice(0, 40), where: far ?? `${s.name}, this computer`, near: far ? 3 : 0, free: !far, resumable: true, think: run(s.id, name) }); }
      // A plan of this person's answers them alone: so OpenAI wants it.
      for (const p of k.catalog?.providers ?? []) if (has[p.id] && !k.vault.ended?.[p.id] && !refused.has(p.id) && !out.some((r) => r.id.startsWith(`spindle:${p.id}|`))) { const plan = p.oauth_flow?.protocol === PLAN; const models = (plan ? k.has(p) : [...new Set([p.default_model, ...(p.models ?? []).map((m) => (typeof m === 'string' ? m : m.id))].filter(Boolean))]).slice(0, 8); for (const m of models) out.push({ id: `spindle:${p.id}|${m}`, name: m.split('/').pop().slice(0, 40), where: plan ? 'your ChatGPT plan' : p.display_name ?? p.id, near: 3, free: false, ...(plan && { only: true, is: `chatgpt|${k.vault.accounts?.[p.id] ?? 'here'}|${m}` }), resumable: true, think: run(p.id, m, plan) }); }
      return out;
    },
  };
  function run(provider, model, plan = false) { return async ({ system, messages, signal, onText, talk, turn }) => {
    const only = 'Answer in your message itself. Use no tools and write no files.';
    const first = `${system}\n\n${only}\n\n${messages.map((m) => (m.role === 'assistant' ? 'YOU ANSWERED:\n' : '') + m.content).join('\n\n')}`;
    const old = turn?.resume?.handle;
    let id = talk.thread, opened;
    signal?.throwIfAborted();
    if (old) {
      // The engine, not this tab, runs the turn. It can already be done by
      // the time this listener is back. Never send the prompt a second time.
      id = old.thread;
      if (!id) throw Error('The original model thread is gone.');
      opened = await ask('open', { id });
      const t = opened.thread;
      if ((opened.status?.settings?.runner ?? 'none') !== 'none' || t?.provider !== provider || t.model !== model) throw Error('The model thread changed.');
    } else if (id) await ask('send', { id, text: messages.at(-1).content });
    else ({ id } = await ask('create', { provider, model, runner: 'none', text: first }, 60_000));
    talk.thread = id; talk.end = () => ask('remove', { id }).catch(() => {});
    let text = ''; const stop = () => ask('stop', { id }).catch(() => {});
    if (signal?.aborted) stop(); else { signal?.addEventListener('abort', stop); turn?.keep({ thread: id }); }
    try {
      if (!opened || opened.running) await new Promise((ok) => { const t = turns.get(id) ?? { early: [] }; turns.set(id, t); t.run = (d) => { if (d.type === 'turn_end') return ok(); const e = d.event; if (e?.type === 'model_delta' && typeof e.text === 'string') { text += e.text; onText?.(e.text); } else if (e?.type === 'model_text_withdrawn') text = ''; }; for (const d of t.early.splice(0)) t.run(d); });
    } finally { signal?.removeEventListener('abort', stop); turns.delete(id); }
    const { thread, history } = opened && !opened.running ? opened : await ask('open', { id });
    if (thread?.state === 'failed') {
      const e = troubled(String(thread.note ?? 'The model could not answer.'), plan); talk.end(); talk.thread = talk.end = null; // nothing can go on in a conversation that failed: whoever answers next begins one of their own
      if (e.why === 'ended') { refused.add(provider); for (const run of hears) run(); } throw e;
    }
    if (signal?.aborted) throw Error('Stopped.');
    if (old) {
      const last = history?.messages?.at(-1), prompt = history?.messages?.at(-2);
      const plain = (m) => m?.content?.filter((b) => b.type === 'text').map((b) => b.text).join('');
      if (thread?.state !== 'idle' || last?.role !== 'assistant' || prompt?.role !== 'user' || plain(prompt) !== (turn.resume.step.round === 1 ? first : messages.at(-1).content)) throw Error('The original model turn is not complete.');
      text = plain(last);
    }
    return { text };
  }; }
}
/** What the engine says of a turn that failed, without its hints for a terminal. Two things somebody with a ChatGPT plan can do something about: the canvas offers what helps. */
function troubled(note, plan) {
  if (plan && /usage_limit_exceeded|chatgpt\.com\/settings\/usage/.test(note)) return Object.assign(Error(`Your ChatGPT plan has reached a limit: its own, or the one set for ${NAME} there.`), { why: 'limit' });
  if (plan && /sign-in has ended|rejected the credentials/.test(note)) return Object.assign(Error('Your ChatGPT sign-in has ended.'), { why: 'ended' });
  const says = note.replace(/^failed:\s*/i, '').split(/(?<=\.)\s+/).filter((s) => !s.includes('`spindle')).join(' ') || note; return Error((says[0].toUpperCase() + says.slice(1)).slice(0, 300));
}
