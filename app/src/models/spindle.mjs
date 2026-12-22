// Every provider Wasm Spindle can use: keys and sign-ins stay in its vault on this device, and its engine makes the calls.
import { REQUESTS, CHANNEL, answersFor, startEngine } from 'spindle/shared.mjs'; import { cloudOf, whose } from './models.mjs';
export function spindle() {
  const me = crypto.randomUUID(), out = new BroadcastChannel(REQUESTS), back = new BroadcastChannel(answersFor(me)), all = new BroadcastChannel(CHANNEL), wait = new Map(), hears = new Set(), turns = new Map(); let n = 0, know = null;
  back.onmessage = ({ data: d }) => { const w = d?.to === me && wait.get(d.id); if (!w) return; wait.delete(d.id); clearTimeout(w.clock); if (d.ok) w.ok(d.result); else w.no(Error(d.error?.message ?? 'Spindle could not do that.')); };
  all.onmessage = ({ data: d }) => {
    if (['found', 'vault', 'ready'].includes(d?.type)) { know = null; for (const run of hears) run(); }
    if (d?.thread && ['event', 'turn_end'].includes(d.type)) { if (!turns.has(d.thread)) { if (turns.size > 50) turns.clear(); turns.set(d.thread, { early: [] }); } const t = turns.get(d.thread); if (t.run) t.run(d); else t.early.push(d); }
  };
  const ask = (op, args, ms = 30_000) => new Promise((ok, no) => { const id = ++n, clock = setTimeout(() => { wait.delete(id); no(Error('Spindle’s engine did not answer.')); }, ms); wait.set(id, { ok, no, clock }); out.postMessage({ to: 'engine', from: me, id, op, args }); });
  const hello = async () => { await startEngine(); for (let i = 0; ; i++) try { return await ask('hello', {}, 2500); } catch (e) { if (i > 7) throw e; } };
  return {
    ask, on: (run) => hears.add(run),
    async routes() {
      know ??= hello().catch((e) => { know = null; throw e; }); const k = await know, has = k.vault?.kinds ?? {}, out = [];
      for (const s of k.found?.local ?? []) if (s.running) for (const m of s.models.slice(0, 12)) { const name = typeof m === 'string' ? m : m.id ?? m.name; if (!name) continue; const far = cloudOf(name); out.push({ id: `spindle:${s.id}|${name}`, ...(s.base && { is: whose(s.base, name) }), name: name.split('/').pop().slice(0, 40), where: far ?? `${s.name}, this computer`, near: far ? 3 : 0, free: !far, think: run(s.id, name) }); }
      for (const p of k.catalog?.providers ?? []) if (has[p.id] && !out.some((r) => r.id.startsWith(`spindle:${p.id}|`))) { const models = [...new Set([p.default_model, ...(p.models ?? []).map((m) => (typeof m === 'string' ? m : m.id))].filter(Boolean))].slice(0, 8); for (const m of models) out.push({ id: `spindle:${p.id}|${m}`, name: m.split('/').pop().slice(0, 40), where: p.display_name ?? p.id, near: 3, free: false, think: run(p.id, m) }); }
      return out;
    },
  };
  function run(provider, model) { return async ({ system, messages, signal, onText, talk }) => {
    const only = 'Answer in your message itself. Use no tools and write no files.'; let id = talk.thread;
    if (id) await ask('send', { id, text: messages.at(-1).content });
    else { ({ id } = await ask('create', { provider, model, runner: 'none', text: `${system}\n\n${only}\n\n${messages.map((m) => (m.role === 'assistant' ? 'YOU ANSWERED:\n' : '') + m.content).join('\n\n')}` }, 60_000)); talk.thread = id; talk.end = () => ask('remove', { id }).catch(() => {}); }
    let text = ''; const stop = () => ask('stop', { id }).catch(() => {}); signal?.addEventListener('abort', stop);
    try {
      await new Promise((ok) => { const t = turns.get(id) ?? { early: [] }; turns.set(id, t); t.run = (d) => { if (d.type === 'turn_end') return ok(); const e = d.event; if (e?.type === 'model_delta' && typeof e.text === 'string') { text += e.text; onText?.(e.text); } else if (e?.type === 'model_text_withdrawn') text = ''; }; for (const d of t.early.splice(0)) t.run(d); });
    } finally { signal?.removeEventListener('abort', stop); turns.delete(id); }
    const { thread } = await ask('open', { id }); if (thread?.state === 'failed') throw Error(String(thread.note ?? 'The model could not answer.').slice(0, 300)); if (signal?.aborted) throw Error('Stopped.'); return { text };
  }; }
}
