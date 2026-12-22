// From words to working pieces: a model writes, the host runs the result out of sight and tries it like a person would, what
// goes wrong is sent back to be mended, and only what works takes its place, for everyone at once.
import { Frame } from './frame.mjs';
import { DECIDE_REPAIR, NO_PIECE, brief, complaint, drift, edited, isQuestion, readAnswer } from './guide.mjs';
import { shortId } from '../core/space.mjs';
const ROUNDS = 4, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), same = (a, b) => a?.trim().toLowerCase() === b?.trim().toLowerCase();

/** The first words of an answer, up to where a sentence ends. */
const brief_ = (says, most = 240) => { const l = says.split('\n')[0]; if (l.length <= most) return l; const cut = l.slice(0, most), end = Math.max(...['. ', '! ', '? '].map((x) => cut.lastIndexOf(x))); return end > 60 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(' ')) + '…'; };

/** just: change the piece only for this person; everyone else keeps theirs. */
export async function make(host, { text, target = null, near = null, just = false, signal, show }) {
  const state = host.space.state, pieces = host.pieces(state), kinds = [...state.kinds()].filter(([k]) => !host.hidden(k) && !k.startsWith('_')).map(([kind, count]) => ({ kind, count, rows: state.list(kind).slice(-300).map((r) => { const { key, parts, step, ...plain } = r; return { ...(kind === 'file' ? plain : r), $by: host.nameOf(r.$by) }; }), used: usedBy(pieces, kind) }));
  const { system, messages } = brief({ text, pieces, kinds, people: host.space.everyone().filter((p) => !p.machine), target, budget: host.models.room?.() ?? 60_000 });
  const box = target ? null : spotFor(host, near); let live = [], asked = false, told = ''; const drop = () => { for (const t of live.splice(0)) { t.frame?.close(); t.poke?.close(); if (t.frame && host.coming.get(t.id) === t.frame) host.coming.delete(t.id); } };
  if (box) host.reveal(box); signal.addEventListener('abort', drop); const talk = {}; // the rounds of one request are one conversation, with one model
  try {
    for (let round = 1; ; round++) {
      show({ state: round === 1 ? 'Thinking' : 'Mending it', box: target ? null : box }, true);
      const answer = await host.models.think({ system, messages, signal, talk, onText: (_, all) => { const r = readAnswer(all, { open: true }), at = r.pieces.at(-1); show({ state: at?.name ? `Writing ${at.name}` : r.pieces.length ? 'Writing' : 'Thinking', words: all.length }); } });
      signal.throwIfAborted(); const read = readAnswer(answer.text);
      const plan = read.pieces.length || read.edits.length ? plan_(host, read, { target, pieces, box }) : null, again = (why) => { messages.push({ role: 'assistant', content: answer.text }, { role: 'user', content: why }); };
      if (plan === null) { // words only: right for a question, and otherwise asked about once, because small models forget
        if (round > 1 && !asked) throw Error('The model stopped answering with a piece.'); if (asked || isQuestion(text)) return { ok: true, says: read.says || 'The model gave no answer.', pieces: [] };
        asked = true; again(NO_PIECE); continue;
      }
      told ||= read.says; // what it is for is said with the first version; later ones speak of what was mended
      if (!host.shapes && typeof plan !== 'string' && plan.some((p) => !p.was)) throw Error('You are a guest here: you can change the tools for yourself, but not add new ones.');
      if (typeof plan === 'string') { if (round >= ROUNDS) throw Error(plan); again(plan); continue; }
      show({ state: 'Trying it out', words: answer.text.length }, true);
      live = await Promise.all(plan.map((p) => tryOut(host, p, signal, { first: round === 1, pieces }))); signal.throwIfAborted();
      const bad = live.filter((t) => t.problems.length), broken = live.filter((t) => t.broken);
      if (bad.length && round < ROUNDS) { again(`I ran it. This went wrong:\n${bad.map((t) => `In ${t.name}:\n${complaint(t.problems, t.code)}`).join('\n')}\n${DECIDE_REPAIR}`); drop(); continue; }
      if (broken.length) throw Error(`It did not work after ${round} tries. ${broken[0].problems[0]?.text ?? 'It drew nothing.'}`);
      // Changing a tool must not quietly lose what it showed.
      const lost = live.flatMap((t) => (t.lost?.length ? [t] : []));
      if (lost.length) {
        show({ state: 'Waiting for you' }, true); const t = lost[0], names = t.lost.slice(0, 3).map((x) => `“${x.name}”`).join(', '), pick = await host.onLost({ name: t.name, count: t.lost.length, of: t.had, names, all: t.lost }); signal.throwIfAborted();
        if (pick === 'keep') { drop(); return { ok: false, says: `Kept ${t.name} as it was.`, pieces: [] }; }
        if (pick === 'mend' && round < ROUNDS + 2) { again(`It works, but it no longer shows ${t.lost.length} of the ${t.had} records it showed before: ${t.lost.slice(0, 12).map((x) => `${x.id} (${x.name})`).join(', ')}. Show them all again. ${DECIDE_REPAIR}`); drop(); continue; }
      }
      const v = {}, worn = [], libs = host.space.state.list('_lib');
      for (const t of live) {
        if (host.shapes) for (const l of t.frame.brought ?? []) if (!libs.some((x) => x.url === l.url)) v['_lib:' + l.hash] = { url: l.url, text: l.text };
        if (just && t.was) { worn.push(t); continue; }
        v[t.id] = t.was ? { code: t.code, ...(t.w && t.sized && { w: t.w, h: t.h }), ...(t.dock !== undefined && t.dock !== t.was.dock && { dock: t.dock }) } : { name: t.name, code: t.code, x: t.x, y: t.y, w: t.w, h: t.h, ...(t.dock && { dock: t.dock }) };
      }
      const now = live; live = []; for (const t of now) { t.poke?.close(); host.coming.set(t.id, t.frame); }
      for (const t of worn) host.wear(t.id, t.code); if (Object.keys(v).length) await host.space.set(v, text);
      for (const t of now) { host.coming.delete(t.id); t.frame.at = null; t.frame.accept(); host.settle(host.piece(t.id) ?? { id: t.id, dock: null, x: 0, y: 0, w: 400, h: 400, z: 0 }, t.frame); }
      host.refresh(); const born = now.filter((t) => !t.was && !t.dock); if (born.length) { host.focus(born.at(-1).id); host.reveal(born.at(-1)); }
      const left = now.flatMap((t) => t.problems); return { ok: true, says: (brief_(told) || `Made ${now.map((t) => t.name).join(' and ')}.`) + (left.length ? ` One thing still goes wrong: ${left[0].text}` : ''), pieces: now.map((t) => t.id) };
    }
  } finally { talk.end?.(); drop(); signal.removeEventListener('abort', drop); }
}

const usedBy = (pieces, kind) => pieces.filter((p) => ['\'', '"', '`'].some((q) => p.code.includes(q + kind + q) || p.code.includes(q + kind + ':'))).map((p) => p.name);
function spotFor(host, near) { const w = 440, h = 520, [x, y] = host.spot(w, h, near); return { x, y, w, h }; }

/** Which pieces the answer makes and which it changes; or, in words for the model, why it cannot be used. */
function plan_(host, read, { target, pieces, box }) {
  const out = [], find = (name) => pieces.find((p) => same(p.name, name)) ?? null;
  let shift = 0;
  for (const r of [...read.edits, ...read.pieces].sort((a, b) => a.at - b.at)) { // in the order it was said: an edit after a whole piece is an edit to that
    if ('old' in r) {
      let p = out.find((x) => same(x.name, r.name)); const was = p ?? find(r.name) ?? target; if (!was) return `There is no piece called ${r.name}. ${DECIDE_REPAIR}`;
      p ??= out.find((x) => x.id === was.id); if (!p) out.push(p = { ...was, was, code: was.code });
      const code = edited(p.code, [r]); if (code === null) return `An edit to ${was.name} did not fit: its OLD lines are not in the piece exactly once. Give the whole piece in one \`\`\`html block instead.`; p.code = code; continue;
    }
    if (!r.code.trim()) return `The block was empty. ${DECIDE_REPAIR}`;
    const was = find(r.name) ?? (target && read.pieces.length === 1 ? target : null);
    if (was) { const twin = out.findIndex((x) => x.id === was.id); if (twin >= 0) out.splice(twin, 1); out.push({ ...was, was, code: r.code, dock: r.dock ?? was.dock, sized: !!r.w && !was.dock && (r.w > was.w || r.h > was.h), w: r.w ? Math.max(r.w, was.w) : was.w, h: r.h ? Math.max(r.h, was.h) : was.h }); continue; }
    const w = Math.min(Math.max(r.w ?? 440, 200), 1600), h = Math.min(Math.max(r.h ?? 520, 100), 1200), dock = r.dock, [x, y] = shift || w > box.w || h > box.h ? host.spot(w, h, [box.x + shift, box.y]) : [box.x, box.y]; shift += w + 24;
    out.push({ id: '_piece:' + shortId(), name: r.name ?? 'New piece', code: r.code, was: null, x, y, w, h, z: 0, dock });
  }
  return out;
}

/** Runs a piece twice, unseen: one copy to look at and keep, one to click through. What either writes goes nowhere yet. */
async function tryOut(host, p, signal, { first, pieces }) {
  const old = p.was ? host.frames.get(p.id) : null, frame = new Frame(host, p, { trial: true }), poke = new Frame(host, p, { trial: true, poke: true }); frame.at = p.was ? null : { x: p.x, y: p.y, w: p.w, h: p.h };
  for (const f of [frame, poke]) { host.stage.append(f.el); f.el.classList.add('trying'); host.lay(p, f); }
  host.coming.get(p.id)?.close(); host.coming.set(p.id, frame); const t = { ...p, frame, poke, problems: [], broken: false };
  const wait = (f, ms) => Promise.race([f.drawn(ms), new Promise((r) => signal.addEventListener('abort', () => r(null), { once: true }))]);
  const [seen, second] = await Promise.all([wait(frame, 9000), wait(poke, 9000)]); const tried = second ? await poke.request('poke', 6000) : []; await Promise.race([Promise.all([frame, poke].flatMap((f) => [...(f.spreads ?? [])].map((job) => job.first))), sleep(6000), new Promise((r) => signal.addEventListener('abort', r, { once: true }))]); await sleep(120); // heavy work shows whether it goes well with its first answer if (!tried && !signal.aborted) t.problems.push({ text: `It stopped answering${poke.doing ? ` when I ${poke.doing}` : ''}: something in it goes on for ever.`, line: null });
  const did = new Set(); for (const x of [...frame.problems, ...poke.problems]) { const words = x.text + (x.doing ? ` This happened when I ${x.doing}.` : ''); if (!did.has(x.text)) { did.add(x.text); t.problems.push({ text: words, line: x.line }); } }
  if (!seen || !tried) { t.broken = !seen; host.beatAt = Date.now(); for (const f of host.frames.values()) if (f.port) { f.heard = Math.min(f.heard, Date.now() - 6000); f.post({ ping: true }); } } // the others may be held up too: see soon
  if (!seen) { t.broken = true; t.problems.push({ text: 'It did not finish loading: something in it runs forever, or never lets the page load.', line: null }); }
  else if (seen.things === 0 && !p.dock) { t.broken = true; t.problems.push({ text: 'The page is empty: nothing was drawn.', line: null }); }
  if (seen && frame.problems.length && !seen.text.trim() && seen.things < 3) t.broken = true;
  for (const x of drift([...frame.held, ...poke.held], (kind) => (host.hidden(kind) ? [] : host.rows(kind).slice(-300)), (kind) => usedBy(pieces.filter((o) => o.id !== p.id), kind))) t.problems.push({ text: x, line: null });
  if (first && seen && !p.dock && seen.wide > 12) t.problems.push({ text: `What it shows is ${Math.round(seen.wide)} pixels wider than the piece (${p.w} pixels), so part of it is cut off. Make it fit, and scroll only where that is meant.`, line: null });
  if (old && seen) { const before = await old.look(), after = (await frame.look()) ?? seen; if (before) Object.assign(t, compare(host, old, before, after)); }
  return t;
}

/** The records a person could see in the old version and cannot in the new one: by their marks where a piece has them, else by their words. */
export function compare(host, old, before, after) {
  const marks = new Set(before.records), now = new Set(after.records), lost = []; let had = 0;
  for (const kind of old.kinds) for (const r of host.rows(kind)) {
    const words = Object.entries(r).filter(([k, v]) => k !== 'id' && k[0] !== '$' && typeof v === 'string' && v.trim().length > 2).map(([, v]) => v.trim().split('\n')[0].slice(0, 60)), main = words.find((w) => before.text.includes(w)), was = marks.has(r.id) || (main && !marks.size); if (!was) continue; had++;
    if (!(now.has(r.id) || (main && after.text.includes(main)))) lost.push({ id: r.id, name: main ?? words[0] ?? r.id });
  }
  return { lost, had };
}
