/** The request itself is in the canvas's private notes. Only THIS tab keeps
 * the receipt for the current model turn. A receipt is never a request to
 * start again. In particular it contains no server key or sign-in. */
import { b64, toBytes } from '../core/bytes.mjs';
import { sha256 } from '../core/crypto.mjs';
import { endWorkerTurn } from './turn.mjs';

export const interrupted = 'The page was closed or loaded again before this was done.';
const name = (canvas, id) => `making:${canvas.space.address}:${id}`;
// Even a server address or model name can contain private information.
const fingerprint = async (value) => b64(await sha256(toBytes(value)));
export function receipt(canvas, id) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(name(canvas, id)));
    const age = Date.now() - saved?.at, step = saved?.step;
    if (saved?.handle && saved.route && Number.isInteger(step?.round) && step.round >= 1 &&
        Array.isArray(step.shown) && Array.isArray(step.extra)) {
      if (!(age >= 0 && age < 30 * 60_000)) {
        // Too old to resume, but the worker or engine may still be waiting.
        forgetTurn(canvas, id);
        retireTurn(canvas, saved.handle).catch(() => {});
        return null;
      }
      // Only a successful handoff takes responsibility for releasing the turn.
      let claimed = false;
      return { ...saved, claim() { claimed = true; }, retire() {
        if (!claimed && !canvas.gone) retireTurn(canvas, saved.handle).catch(() => {});
      } };
    }
  } catch { /* no storage */ }
  return null;
}
async function retireTurn({ models, space }, handle) {
  if (handle.call) return endWorkerTurn(handle.call);
  if (handle.thread) return models.sources.find((s) => s.retireThread)?.retireThread(handle);
  const { id, previous, sid } = handle;
  if (id && previous && sid) return space.say('unthink', { id, previous }, sid);
}

export function forgetTurn(canvas, id) {
  try { sessionStorage.removeItem(name(canvas, id)); } catch { /* no storage */ }
}

/** Until a machine has reconnected there may be no route to it. Never use
 * another model, even if it comes back first. */
export async function reconnect(models, saved, signal) {
  const until = Date.now() + 15_000, seen = new Map();
  for (;;) {
    signal.throwIfAborted();
    for (const r of models.line()) if (r.near === saved.near) {
      if (!seen.has(r.id)) seen.set(r.id, await fingerprint(r.id));
      if (seen.get(r.id) === saved.route) return { ...saved, route: r.id };
    }
    if (Date.now() >= until || (models.localOnly && saved.near !== 0) || (models.chosen && models.picked)) throw Error(interrupted);
    await new Promise((r) => setTimeout(r, 150));
  }
}

/** Rebuild the initial context, rather than leaving a second copy of record
 * samples on disk. Refuse to apply a reply to different code or a different
 * question. For a repair, keep only the extra turns, not the initial prompt. */
export async function session(canvas, id, context, { just, recent, near, target }, signal, saved) {
  const { pieces, system, messages, part, text } = context;
  // Its neighbours may be finished meanwhile, and that is no other question: what one of several parts has to do with is its own words, and its own tool.
  // A personal edit does not change the shared change ID. Include its actual
  // input in the fingerprint too, without storing another copy of the code.
  const tools = part ? pieces.filter((p) => p.id === target?.id) : pieces;
  // The worker may still hold the original prompt for a continuation. A
  // change to schema-only mode must invalidate even a single part's receipt.
  const about = part ? [part.of, text, !!context.schemaOnly] : [messages[0]];
  if (part && just) about.push(tools[0]?.code);
  // The HTML doesn't say which copy of a library a personal version runs.
  if (just) for (const p of tools) if (p.libs && Object.keys(p.libs).length)
    about.push([p.id, Object.keys(p.libs).sort().map((url) => [url, p.libs[url]])]);
  const stamp = await fingerprint(JSON.stringify([canvas.space.me.pub, id, just, system, ...about, tools.map((p) => [p.id, p.from])]));
  if (saved && saved.stamp !== stamp) throw Error('The canvas or request context changed during reload. Check it before trying again.');
  let finish;
  const clear = () => forgetTurn(canvas, id);
  const discard = () => { if (!canvas.gone) { finish?.(); clear(); } finish = null; };
  signal.addEventListener('abort', clear, { once: true });
  return {
    close() { signal.removeEventListener('abort', clear); discard(); },
    turn(step) {
      if (finish) discard();
      let route, distance, effort;
      return {
        discard, resume: step.round === saved?.step.round ? saved : null,
        async select(r, level) {
          effort = level;
          route = await fingerprint(r.id); distance = r.near;
          signal.throwIfAborted();
          if (canvas.gone) throw Object.assign(Error(interrupted), { interrupted: true });
        },
        keep(handle, release) {
          signal.throwIfAborted();
          saved?.claim(); finish = release;
          clear();
          try {
            sessionStorage.setItem(name(canvas, id), JSON.stringify({ stamp, route, near: distance, effort, handle, step, recent: recent?.id, spot: near, at: Date.now() }));
          } catch { /* the ordinary cut-short recovery still has the request */ }
        },
      };
    },
  };
}
