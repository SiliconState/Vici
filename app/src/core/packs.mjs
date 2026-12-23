// A long history is there at once the next time. Opening every change by itself is what takes the time when there are thousands of them, so what has been opened here is kept a second time, many changes in
// one piece, sealed like the rest. A piece is only a shortcut. Every change still lies on the disk by itself, and counts: what a piece says of it is taken only if it still lies there just as it was. So a
// content that was erased for good is not read out of a piece, and the pieces that still had it are thrown away.
import { b64, toBytes, toText } from './bytes.mjs'; import { open, seal, sha256 } from './crypto.mjs'; import { tag } from './door.mjs';
/** From how many on it is worth it, how many go into one piece, and how long one may be: what is longer takes no less time that way. */
const FEW = 300, MANY = 1000, LONG = 20_000;
/** Lets whatever else is waiting have its turn, or the page would stand still. No timer does that: those hardly go on in a tab nobody looks at. */
export const pause = () => new Promise((ok) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); ok(); }; port2.postMessage(0); });
const keyFor = (h) => sha256(toBytes(`pack\n${h.address}\n${b64(h.first)}`));

/** What was opened here before, by the tags of the changes. */
export async function unpacked(history, shelf) {
  const key = await keyFor(history), out = new Map(); let n = 0;
  for (const bytes of await shelf.all()) try { if (++n % 3 === 0) await pause(); for (const [name, id, kid, by, t, at, after, what, v, why, mark] of JSON.parse(toText(await open(key, bytes)))) out.set(name, { id, s: null, kid, by, t, at, after, do: what, v, why, bare: false, card: undefined, mark }); } catch { await shelf.drop(); return new Map(); } // from another link to the same canvas, or half written
  return out;
}
/** Puts together what is not in a piece yet. `had`: the tags of what is. `mark` gives a change's short name for machines, which takes its time as well. Once it is `over`, nothing more is put there:
 * the canvas may be deleted next. */
export async function pack(history, shelf, had, mark, over = () => false) {
  const rest = [...history.log.values()].filter((e) => !e.card && !e.bare && e.s.length < LONG && !had.has(tag(e.s))); if (rest.length < FEW) return 0; const key = await keyFor(history);
  for (let i = 0; i < rest.length; i += MANY) {
    const some = rest.slice(i, i + MANY); let n = 0; for (const e of some) { await mark(e); if (++n % 250 === 0) await pause(); } if (over()) break; const whole = some.filter((e) => !e.bare); if (!whole.length) continue;
    const sealed = await seal(key, toBytes(JSON.stringify(whole.map((e) => [tag(e.s), e.id, e.kid, e.by, e.t, e.at, e.after, e.do, e.v, e.why, e.mark])))); if (over()) break; await shelf.put(tag(whole[0].s), sealed); for (const e of whole) had.add(tag(e.s));
    if (whole.some((e) => e.bare)) await shelf.drop(); // erased just now, while it was being put away
  }
  return rest.length;
}
