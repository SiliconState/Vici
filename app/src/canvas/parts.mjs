// One request that is several things. The model that reads it says what they are (see SEVERAL in guide.mjs), and then each is a turn of its own, at the same time as the others: with
// its own steps, its own change in the history, and its own way to go wrong. What somebody asked for stays one thing in the chat, with the parts under it.
import { listed } from './listed.mjs';
/** How many run at once, for a browser holds only so many lines to one server open; the others wait their turn. And how many there may be. */
const AT_ONCE = 5, MANY = 24;
const lines = (canvas) => Math.min(AT_ONCE, canvas.models.first?.lines ?? AT_ONCE); // a model at home may say that it does fewer
/** How `n` of them are done, in words. */
export const pace = (canvas, n) => { const most = lines(canvas); return most >= n ? 'all at the same time' : most > 1 ? `${most} at a time` : 'one after the other'; };
export const tooMany = (n) => (n > MANY ? `That is ${n} things at once. Ask for ${MANY} or fewer.` : null);

/** Resolve names once, before the parent request is published. Never announce
 * a batch to other people when we cannot even select its targets. */
export function targets(canvas, w, parts) {
  const pieces = canvas.pieces();
  return parts.map((p, n) => {
    const matches = pieces.filter((q) => q.name.trim().toLowerCase() === p.name.toLowerCase());
    const piece = matches.length < 2 ? matches[0] : matches.find((q) => q.id === w.piece);
    if (matches.length > 1 && !piece) throw Error(`More than one tool is called ${p.name}. Choose one or rename it first.`);
    return { ...p, n, line: `${p.name}: ${p.what}`, piece: piece ?? null };
  });
}

/** A published plan can still be stopped only while at least one child can be. */
export const canStop = (w) => w.on && !w.committing && (!w.parts || w.parts.some(canStop));

/** Does all parts of the request `w`. `begin` starts one, as build() does, and gives what came of it. Gives the same for all of them together. */
export async function apart(canvas, w, all, begin) {
  const line = []; let free = lines(canvas); /* the others wait here, where one sees it */ const how = free >= all.length ? 'at once' : free > 1 ? `things, ${free} at a time` : 'things, one after the other'; const { signal } = w.stop;
  const turn = () => (free > 0 ? void free-- : new Promise((ok) => { line.push(ok); })), /* nothing to wait for, or when it is over */ over = () => { const next = line.shift(); if (next) next(); else free++; };
  w.parts = []; const tell = () => { const done = w.parts.filter((x) => !x.on).length; w.state = `${all.length} ${how}${done ? `, ${done} done` : ''}`; canvas.tellAll('work'); canvas.chat?.live(); };
  const got = all.map(async (p) => {
    const child = begin(p, { id: w.id, n: p.n, of: w.text, others: all.filter((o) => o !== p).map((o) => o.line) }, { turn, over }); tell();
    const r = await child.finally(tell); return { ...r, name: p.name };
  });
  const stop = () => { for (const x of w.parts) if (canStop(x)) x.stop.abort(); }; if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
  const came = await Promise.all(got); signal.removeEventListener('abort', stop); signal.throwIfAborted();
  const made = came.flatMap((r) => r.made ?? []), bad = came.filter((r) => !r.ok), of = (is) => listed(made.filter((m) => m.new === is).map((m) => m.name)), said = came.filter((r) => r.ok && !r.made?.length);
  const says = [of(false) && `Changed ${of(false)}.`, of(true) && `Made ${of(true)}.`, ...said.map((r) => r.says), ...bad.map((r) => `${r.name}: ${r.says}`)].filter(Boolean).join(' ');
  const outcome = bad.length ? made.length ? 'Needs attention' : 'Not done' : made.length > 1 ? 'Tools tried separately' : 'Done';
  return { ok: !bad.length || made.length > 0, outcome, says, made, pieces: made.map((m) => m.id), why: made.length ? null : bad[0]?.why ?? null };
}
