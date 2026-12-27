// From words to working pieces: a model writes, the host runs the result out of sight and tries it like a person would, what
// goes wrong is sent back to be mended, and only what works takes its place, for everyone at once.
import { Frame } from './frame.mjs';
import { samePins } from '../core/state.mjs';
import { guardExamples } from './examples.mjs';
import { reconnect, session } from './session.mjs';
import { changes, join } from '../core/lines.mjs'; import { DECIDE_REPAIR, EITHER, NO_PIECE, ONE_PART, brief, complaint, drift, edited, readAnswer, speaksOf, wantsWords } from './guide.mjs';
import { compared } from './diff.mjs'; import { pace } from './parts.mjs'; import { Trail } from './trail.mjs'; import { shortId } from '../core/space.mjs'; import { TOKENS, asLook } from './theme.mjs'; import { listed } from './canvas.mjs';
const ROUNDS = 4, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), same = (a, b) => a?.trim().toLowerCase() === b?.trim().toLowerCase();

const ended = (s) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
/** The first words of an answer, up to where a sentence ends. */
const brief_ = (says, most = 240) => { const l = says.split('\n')[0]; if (l.length <= most) return l; const cut = l.slice(0, most), end = Math.max(...['. ', '! ', '? '].map((x) => cut.lastIndexOf(x))); return end > 60 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(' ')) + '…'; };

/** Use the very same snapshot rules for the host preview and the request. Never include personal edits in a shared change. */
export function prepare(host, { text, target, recent, just, part = null }) {
  const state = host.space.state, schemaOnly = !!host.models.schemaOnly;
  const basis = (p) => ({ ...p, code: just ? p.code : p.shared, libs: just ? p.libs : host.pins?.(p.id, host.space.state), from: madeIn(host, p.id) });
  const pieces = host.pieces(state).map(basis), here = (p) => (p && pieces.find((x) => x.id === p.id)) ?? null;
  const named = pieces.filter((p) => p.id === target?.id || speaksOf(text, p.name)).map((p) => p.name);
  const follow = !named.length && here(recent), question = wantsWords(text) && !named.length;
  const more = Math.max(0, text.length + (part ? Math.min(part.of.length, 20_000) : 0) - 4000), room = host.models.room?.((here(target)?.code?.length ?? 0) + more) ?? 60_000, budget = Math.max(Math.min(room, 8000), room - more);
  // Look up explicit IDs before taking a bounded sample, even for an old row.
  const priority = new Map();
  if (!schemaOnly) {
    const include = (id) => {
      const kind = id.split(':', 1)[0];
      if (kind.startsWith('_') || host.hidden(kind) || priority.has(id)) return;
      const row = state.get(id);
      if (row) priority.set(id, row);
    };
    // A selected ID may contain spaces, punctuation or no colon. Don't
    // accidentally select other records named inside the quoted reference.
    const ref = /^For ("(?:[^"\\]|\\.)*"), /.exec(text);
    if (ref) try { include(JSON.parse(ref[1])); } catch { /* just prose */ }
    for (const [id] of text.slice(ref?.[0].length ?? 0).matchAll(/(?<![\p{L}\p{N}_-])[\p{L}\p{N}_-]+:[\p{L}\p{N}_-]+(?:[.:][\p{L}\p{N}_-]+)*/gu)) {
      include(id);
      if (priority.size === 8) break;
    }
  }
  const kinds = [];
  for (const [kind, count] of state.kinds()) {
    if (host.hidden(kind) || kind.startsWith('_')) continue;
    const used = usedBy(pieces, kind), requested = [...priority.values()].filter((r) => r.id === kind || r.id.startsWith(kind + ':'));
    if (!requested.length && !speaksOf(text, kind) && !speaksOf(text, kind + 's') && !used.some((name) => named.includes(name) || name === follow?.name) && !question) continue;
    const limit = room > 60_000 ? 2000 : 300, sample = state.list(kind, limit);
    const rows = (requested.length ? [...sample.filter((r) => !priority.has(r.id)), ...requested].slice(-limit) : sample).map((r) => {
      const { key, parts, step, ...plain } = r;
      return { ...(kind === 'file' ? plain : r), $by: host.nameOf(r.$by) };
    });
    kinds.push({ kind, count, rows, used, requested: requested.length });
  }
  const before = schemaOnly ? [] : host.chat?.before(just, part?.id) ?? [];
  const q = brief({ text, pieces, kinds, people: host.space.everyone().filter((p) => !p.machine), target: here(target), recent: here(recent), before, look: worn_(state), budget, linux: !!host.linux, schemaOnly, part, several: !part && room >= 8000 }); // a model with little room needs all of it to mend what it wrote
  return { ...q, pieces, basis, here, room, schemaOnly, kinds, part, text };
}
/** What goes along with a request, in a few words. The room itself, such as the bar and the pointers, is left out of them, unless they speak of it: nobody thinks of that as something they have. */
export function given({ pieces, shown, kinds, schemaOnly, text }) {
  const tools = listed(pieces.filter((p) => shown.has(p.id) && (!p.dock || speaksOf(text, p.name))).map((p) => p.name)), rows = listed(kinds.map((k) => k.kind));
  return [tools, rows && (schemaOnly ? `the fields of ${rows}, and nothing in them` : `what is in ${rows}`)].filter(Boolean).join(' · ') || 'your words and the canvas';
}

/** Cancellation must not wait on a provider to acknowledge Stop. Keep a
 * rejection handler on its promise even if an update has already won. */
async function untilStopped(reply, signal) {
  let stop;
  const interrupted = new Promise((_, reject) => {
    stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
  try { return await Promise.race([reply, interrupted]); }
  finally { signal.removeEventListener('abort', stop); }
}

/** target: the piece the request is about. recent: the one that was made or changed for this person a moment ago, and may be meant.
 * just: change the piece only for this person; everyone else keeps theirs. words: what the change is called in the history. tells: what the chat says about it, as records
 * that go into the same change, so that the two come, and are erased, together. It has room for the whole answer; `says` is what the bar shows of it. trail: where all of it is written
 * down, step by step (trail.mjs). part: it is one of several that are done at the same time, and the view stays where it is for each of them.
 * A request that is several things comes back as { parts }, with nothing done yet. */
export async function make(host, { text, words = text, target = null, recent = null, near = null, just = false, anyone = false, freeOnly = false, createOnly = false, signal, show, tells = () => null, sessionId = null, resume = null, checkPermission = null, trail = new Trail(), part = null, committing = () => {} }) {
  if (resume) { show({ state: 'Reconnecting' }, true); resume = await reconnect(host.models, resume, signal); }
  const mayWrite = () => { signal.throwIfAborted(); if (host.gone) throw Error('The page closed.'); return true; };
  const readyToWrite = async () => { await checkPermission?.(); mayWrite(); committing(); return true; };
  const context = prepare(host, { text, target, recent, just, part });
  const { basis, pieces, here, room, schemaOnly, system, shown } = context;
  if (target && !here(target)) throw Error('The tool this was for is no longer here.');
  const active = sessionId && await session(host, sessionId, context, { just, recent, near, target }, signal, resume);
  let { messages } = context; target = here(target); recent = here(recent);
  const box = spotFor(host, near ?? (target && !target.dock ? [target.x + target.w + 24, target.y] : null)); let live = [], asked = false, tried = false, told = '', wears = null, needsWhole = false; const drop = () => { for (const t of live.splice(0)) { t.frame?.close(); t.poke?.close(); if (t.frame && host.coming.get(t.id) === t.frame) host.coming.delete(t.id); host.due(t.id); } };
  if (resume) {
    const step = resume.step;
    ({ asked, tried, told, wears, needsWhole = false } = step); messages = [...messages, ...step.extra];
    for (const id of step.shown) shown.add(id);
  }
  if (!target) show({ room: box }); // nothing else that is being made right now is put there
  // Each update can send different tools, records and words. Only a reload
  // continues an existing attempt; don't rewrite what an earlier one saw.
  const sent = { text: context.messages[0].content, guide: system, seen: context.seen };
  const previous = resume && trail.steps.findLast((s) => s.do === 'read');
  const readStep = previous ? Object.assign(previous, sent) : trail.add('read', given(context), sent.text, sent);
  const onRoute = (r, effort) => {
    if (signal.aborted) return;
    readStep.effort = host.models.effortLabel(r, effort);
    show({ model: host.models.label(r, effort) }, true);
  };
  // What an answer changes is held against the last version there is: what this request has written so far, or else the tool as it is.
  const conflicts = new Map();
  const by = (t, f) => host.space.state.records.get(t.id)?.fields.get(f)?.[0]?.e.by;
  const who = (pub) => host.space.isMe(pub) ? ['You have', 'you'] : [`${host.nameOf(pub)} has`, 'they'];
  const present = (p) => {
    if (p && !host.space.state.get(p.id)) throw Error(`${who(by(p, '$gone'))[0]} removed ${p.name} meanwhile, so nothing was changed.`);
  };
  const drafts = new Map(), before = (name, code) => ((name && (same(target?.name, name) ? target : pieces.find((p) => same(p.name, name)))) || (target && (!name || code === undefined || grewFrom(target.code, code)) ? target : null))?.code ?? null; /* as plan_() finds it */ trail.was = (name) => drafts.get((name ?? '').trim().toLowerCase()) ?? before(name);
  // The view goes to where something new will stand once the model begins to write it. Until then nobody knows: it may change what is here, or only say something.
  // Whoever has gone somewhere else meanwhile is left there: the bar tells them when it is finished, and takes them to it.
  const began = Date.now(), gone = () => host.went > began; let from = null, to = null, stay = false; const place = () => { if (to) return; from = host.cam; show({ box }, true); if (!gone()) host.reveal(part ? host.span(host.works.filter((w) => w.on && w.box).map((w) => w.box)) : box); to = host.cam; }, back = () => { if (to && to !== from && host.cam === to) host.move(from, true); };
  signal.addEventListener('abort', drop); const talk = { schemaOnly }; // repairs use the original context, with the same model
  let pending; // the extension can only remove a conversation once the engine has stopped
  try {
    rounds: for (let round = resume?.step.round ?? 1; ; round++) {
      signal.throwIfAborted();
      trail.round = round; trail.save?.(); const turn = active?.turn({ round, asked, tried, told, wears, needsWhole, shown: [...shown], extra: messages.slice(1) });
      show({ state: round === 1 ? 'Thinking' : 'Mending it' }, true);
      let parsedAt = -Infinity;
      pending = host.models.think({ system, messages, signal, talk, anyone, freeOnly, turn, checkPermission, onRoute,
        onThought: (t) => { if (!signal.aborted) { trail.thinks(t); show({}); } },
        onText: (_, all) => {
          if (signal.aborted) return;
          trail.writes(all);
          const tick = performance.now(); if (tick - parsedAt < 80) return; parsedAt = tick;
          const r = readAnswer(all, { open: true }), at = r.pieces.at(-1);
          if (!target && at && (at.name ? !pieces.some((p) => same(p.name, at.name)) : at.code.length > 200)) place();
          show({ state: at?.name ? `Writing ${at.name}` : r.pieces.length ? 'Writing' : 'Thinking', words: all.length });
        },
      });
      const answer = await untilStopped(pending, signal);
      pending = null;
      signal.throwIfAborted(); const read = readAnswer(answer.text); trail.writes(answer.text); const did = compared(read, before, drafts); trail.wrote(wrote(read, did), did); show({ by: answer.model, model: host.models.label(talk.route, talk.effort) }); if (read.look) wears = asLook(read.look);
      // Another round goes on from this answer. A small model has no room for every try so far: then it gets only the last one, and if that is too much, there is none.
      const next = (why, most = ROUNDS, letters = answer.text.length * 1.3) => { const more = [{ role: 'assistant', content: answer.text }, { role: 'user', content: why }]; return round >= most ? null : [[...messages, ...more], [messages[0], ...more]].find((m) => host.models.fits?.({ system, messages: m, talk, letters }) ?? true) ?? null; }, again = (why, most, name, whole = false) => { const m = next(why, most); if (m) { needsWhole = whole; messages = m; trail.add('tell', name, why); } return !!m; };
      const look = (p) => { if (pieces.reduce((n, x) => n + (shown.has(x.id) ? x.code.length : 0), p.code.length) > room || !next(LOOK(p), ROUNDS, p.code.length * 1.3)) return false; shown.add(p.id); return true; };
      // Do not ask for a replacement or retry against a removed target.
      if (read.badEdit || read.edits.length) present(target);
      // After a failed trial the model has seen a different draft. Never apply
      // its next edit to the saved code as if the two were interchangeable.
      if (needsWhole && (read.badEdit || read.edits.length))
        throw weak('The model did not give the complete tool. Nothing was changed.');
      if (read.badEdit) {
        if (!createOnly && again(`The OLD and NEW lines are incomplete or ambiguous. ${DECIDE_REPAIR}`, ROUNDS, 'what does not fit', true)) continue;
        throw weak('The model gave an incomplete edit. Nothing was changed.');
      }
      if (createOnly && (read.pieces.length !== 1 || read.parts.length || read.edits.length || read.look || read.thinking !== null ||
          !read.pieces[0].name || pieces.some((p) => same(p.name, read.pieces[0].name)))) {
        throw Error('Combine needs one new tool with its own name. Nothing was changed.');
      }
      let plan = read.pieces.length || read.edits.length ? plan_(host, read, { target, pieces, box, text, shown, look }) : null;
      if (wears && just) throw Error('The canvas looks the same for everyone, so it was left as it is. Ask again without “Only for me”.');
      // A queued answer can still be superseded. Apply this preference only
      // once the caller has accepted the answer, just like the reply itself.
      const { thinking } = read;
      if (read.parts.length) {
        const whole = !!read.pieces.length || !!read.edits.length, why = !part && whole ? EITHER : part || read.parts.length < 2 ? ONE_PART : null;
        if (!why) { const how = pace(host, read.parts.length); trail.add('share', `${read.parts.length} parts, ${how}`, read.parts.map((p) => `${p.name}: ${p.what}`).join('\n\n'), { parts: read.parts }); return { ok: true, thinking, parts: read.parts, whole: read.says || `These are done ${how}.`, says: brief_(read.says), pieces: [] }; }
        if (!whole || !part) { if (again(why, ROUNDS, 'to do it itself, in one')) continue; throw weak('The model could not say what to do.'); }
      }
      if (thinking !== null && !read.look && plan === null) return { ok: true, thinking, says: read.says, whole: read.says || (thinking ? 'You can see now how I work.' : 'Only the answers are shown now.'), pieces: [] };
      if (read.look && plan === null && !tried) { const whole = read.says || 'The canvas has another look.'; await host.space.set({ '_theme:main': wears, ...tells(whole, []) }, words, true, readyToWrite); return { ok: true, thinking, says: brief_(whole), whole, pieces: [], kept: true }; }
      if (plan === null) {
        const whole = read.says;
        if (whole && wantsWords(text)) return { ok: true, outcome: 'Answered', says: whole.length > 1200 ? `${whole.slice(0, 1200)}…` : whole, whole, pieces: [] };
        if (/[?？؟]$/.test(whole)) return { ok: true, outcome: 'Asks you', says: whole, whole, pieces: [] }; // the answer to it is the next thing they say
        if (tried) throw weak('The model stopped answering with a piece.');
        // A small model sometimes forgets the HTML. Ask once for the missing piece.
        if (!asked && again(NO_PIECE, ROUNDS, 'that the tool itself is missing')) { asked = true; continue; }
        return { ok: false, outcome: 'No tool made', says: `No tool made. ${whole || 'The model gave no answer.'}`, pieces: [] };
      }
      tried = true; told ||= read.says; // what it is for is said with the first version; later ones speak of what was mended
      if (plan.why) { if (!again(plan.why, ROUNDS, plan.name ?? 'what does not fit', !!plan.needsWhole)) throw weak(plan.tell); continue; }
      // The scheduler assigns each existing tool to one child by ID. A reply
      // may still contain several cooperating new tools, but not a sibling's.
      if (part) for (const p of plan) {
        if (p.was ? p.id !== target?.id : part.others.some((line) => same(line.split(':', 1)[0], p.name)))
          throw Error(`This part cannot change ${p.name}. Ask for that change separately.`);
      }
      if (just && plan.some((p) => !p.was)) { // a new tool would be everyone's
        if (target && again(ALONE(target), 2, 'that this is for you alone')) continue; throw Error(host.shapes ? 'That would be a new tool, and a new tool is there for everyone, so it was not made. Ask again without “Only for me”.' : 'You are a guest here: you can change the tools for yourself, but not add new ones.');
      }
      for (let times = 1; ; times++) { // once more if somebody has changed the same tool meanwhile
        show({ state: 'Trying it out', words: answer.text.length }, true); trail.add('try', listed(plan.map((p) => p.name)), '', { on: true });
        live = await Promise.all(plan.map((p) => tryOut(host, p, signal, { first: round === 1, pieces }))); signal.throwIfAborted();
        const bad = live.filter((t) => t.problems.length), broken = live.filter((t) => t.broken), wrong = bad.flatMap((t) => t.problems.map((x) => x.text));
        trail.rest({ ok: !bad.length, name: `${listed(plan.map((p) => p.name))}: ${bad.length ? `${wrong.length === 1 ? 'one thing goes' : `${wrong.length} things go`} wrong` : 'it works'}`, text: wrong.join('\n') });
        if (bad.length && !schemaOnly && again(`I ran it. This went wrong:\n${bad.map((t) => `In ${t.name}:\n${complaint(t.problems, t.code)}`).join('\n')}\n${DECIDE_REPAIR}`, ROUNDS, 'what went wrong', true)) { drop(); continue rounds; }
        if (broken.length) throw weak(`It did not work${round > 1 ? ` after ${round} tries` : ''}. ${ended(broken[0].problems[0]?.text ?? 'It drew nothing.')}${broken[0].was ? ` ${broken[0].name} is as it was.` : ''}`);
        // Changing a tool must not quietly lose what it showed.
        for (const t of live) if (t.lost?.length) {
          show({ state: 'Waiting for you' }, true); trail.add('ask', `whether ${t.lost.length} of ${t.had} may go from view`, '', { on: true });
          const names = t.lost.slice(0, 3).map((x) => `“${x.name}”`).join(', ');
          const pick = await host.onLost({ name: t.name, count: t.lost.length, of: t.had, names, all: t.lost, signal });
          signal.throwIfAborted();
          if (pick === 'keep') { drop(); return { ok: false, says: `Kept ${t.name} as it was.`, pieces: [] }; }
          if (pick === 'mend') { if (schemaOnly || !again(`It works, but it no longer shows ${t.lost.length} of the ${t.had} records it showed before: ${t.lost.slice(0, 12).map((x) => `${x.id} (${x.name})`).join(', ')}. Show them all again. ${DECIDE_REPAIR}`, ROUNDS + 2, 'to show all of them again', true)) { drop(); return { ok: false, says: `The model could not show them all. ${t.name} is as it was.`, pieces: [] }; } drop(); continue rounds; }
        }
        const sameExamples = guardExamples(host, live.filter((t) => t.was).map((t) => t.id));
        let checked = 0;
        for (const t of live) if (t.was && host.mine.examples?.[t.id]?.length) {
          show({ state: 'Checking examples' }, true); trail.add('try', `your examples for ${t.name}`, '', { on: true });
          const { libs, texts } = host.keeps(t.frame);
          const approved = await host.checkChange(t.was, t.code, signal, { libs: libs.libs, texts });
          signal.throwIfAborted(); trail.rest({ ok: approved });
          if (!approved) return { ok: false, outcome: 'Needs attention', says: `Kept ${t.name} as it was.`, pieces: [] };
          checked++;
        }
        const v = wears ? { '_theme:main': wears } : {}, worn = [];
        for (const t of live) {
          const { texts, libs } = host.keeps(t.frame);
          if (just) { worn.push({ ...t, libs: libs.libs, texts }); continue; }
          Object.assign(v, texts);
          v[t.id] = t.was ? { code: t.code, ...libs, ...(t.w && t.sized && { w: t.w, h: t.h }), ...(t.dock !== undefined && t.dock !== t.was.dock && { dock: t.dock }), ...(t.align !== t.was.align && { align: t.align }) } : { name: t.name, code: t.code, ...libs, x: t.x, y: t.y, w: t.w, h: t.h, ...(t.dock && { dock: t.dock, align: t.align }) };
        }
        const now = live, left = now.flatMap((t) => t.problems), made = now.map((t) => ({ id: t.id, name: t.name, new: !t.was }));
        const alone = `Made ${now.map((t) => t.name).join(' and ')}.`, more = [...now.filter((t) => t.beside).map((t) => `“${t.beside}” is as it was: this model could not see all of it.`), ...(left.length ? [`One thing still goes wrong: ${ended(left[0].text)}`] : [])].join(' '), own = now.filter((t) => t.was?.mine && !just).map((t) => t.name).join(' and '), says = [brief_(told) || alone, more, own && `You still see your own version of ${own}.`].filter(Boolean).join(' '), whole = [told.trim() || alone, more].filter(Boolean).join('\n\n');
        const late = () => now.filter((t) => t.was && (!host.space.state.get(t.id) || (!just && madeIn(host, t.id) !== t.was.from))); let moved = late();
        if (!moved.length) {
          for (const t of now) {
            const conflict = conflicts.get(t.id);
            if (conflict && reverses(conflict, t)) throw Error(`The retry would undo a recent edit to ${t.name}. Nothing was changed. Check both versions before trying again.`);
          }
          live = []; for (const t of now) { t.poke?.close(); if (host.coming.get(t.id) !== t.frame) { t.frame.whole(); t.frame.behind = true; } /* something else was tried in its place meanwhile, and it was told of nothing */ host.coming.set(t.id, t.frame); }
          // The queue can still be busy when Stop is pressed. Check again at the head of it.
          const ready = (notes) => {
            if (notes) checkPermission?.inNotes?.(notes);
            sameExamples(notes); mayWrite();
            if (createOnly || part) {
              const added = now.filter((t) => !t.was);
              if ((createOnly && !added.length) || (added.length && host.pieces(host.space.state).some((p) => added.some((t) => same(p.name, t.name)))))
                throw Error('That tool name is already in use. Nothing was changed.');
            }
            if (just) for (const { id, name, was } of worn) {
              const p = host.piece(id);
              if (p?.code !== was.code || p.saved !== was.saved || p.mine !== was.mine || !samePins(p.libs, was.libs)) throw Error(`${name} changed meanwhile. Check your version before asking again.`);
            }
            moved = late();
            if (!moved.length) committing();
            return !moved.length;
          };
          let is = false;
          try {
            if (Object.keys(v).length) {
              const current = async () => {
                if (checkPermission) await checkPermission(); // refreshes the examples too
                else if (now.some((t) => t.was)) await host.refreshRules();
                return ready();
              };
              await host.space.set({ ...v, ...tells(whole, made) }, words, true, current);
            }
            if (just && !moved.length) {
              await checkPermission?.();
              await host.savePersonal(worn, ready);
            }
            is = !moved.length;
          } finally { if (!is) live = now; }
        }
        if (moved.length) { // nobody's work is written over by an answer that did not know of it
          for (const t of moved) present(t);
          for (const { id } of moved) { const i = pieces.findIndex((p) => p.id === id); drafts.clear(); /* what comes next is held against what they have made of it */ pieces[i] = basis(host.pieces(host.space.state).find((p) => p.id === id)); if (target?.id === id) target = pieces[i]; } drop();
          // Merge the reply against current code and try it again with that
          // revision's dependencies, even if only the dependencies changed.
          const both = plan.map((p) => {
            const is = here(p);
            if (!is || is.from === p.was.from) return p;
            const code = mergeReply(p.was.code, p.code, is.code);
            const kept = (k) => p[k] === p.was[k] ? is[k] : p[k];
            return code === null ? null : { ...p, was: is, code, libs: is.libs, dock: kept('dock'), align: kept('align') };
          });
          if (times < 5 && both.every(Boolean)) { plan = both; continue; }
          for (const t of moved) conflicts.set(t.id, { base: t.was.code, rejected: t.code });
          if (again(moved.map((t) => MOVED(here(t), schemaOnly ? 'Another person' : host.nameOf(by(t, 'code')))).join('\n\n'), ROUNDS + 1, 'that somebody has changed it meanwhile')) continue rounds;
          const [has, they] = who(by(moved[0], 'code')); throw Error(`${has} changed ${moved[0].name} meanwhile. It is as ${they} left it: ask again.`);
        }
        await Promise.all(now.map(async (t) => { // each as soon as nobody is busy in the one before it
          const begun = t.was ? await host.begunIn(t.id, 1200, 8000) : null, is = host.piece(t.id); if (host.coming.get(t.id) === t.frame) host.coming.delete(t.id);
          if (t.frame.dead || is?.code !== t.code || !samePins(t.frame.pins, is.libs)) return t.frame.close(); // turned away, changed again or removed meanwhile, or this person sees a version of their own, and that stays
          if (t.was && t.frame.behind) { t.frame.close(); return host.bring(is, host.frames.get(t.id), { pause: 1200, most: 8000, again: 1 }); } // it is run once more, with all that the one before has kept for them until now
          t.frame.at = null;
          t.frame.libs = is.libs;
          t.frame.accept();
          host.settle(is, t.frame, begun);
        }));
        host.refresh(); const born = now.filter((t) => !t.was && !t.dock).at(-1), other = now.find((t) => !t.dock); let away = null;
        if (part) { if (born) away = host.inView(born.id) ? null : born.id; } else if (born ?? (!target && other)) { const { id } = born ?? other; if (!born) back(); stay = true; if (gone()) away = host.inView(id) ? null : id; else host.lookAt(id, !!born); if (born && !gone()) host.focus(id, target?.id ?? null); }
        return { ok: true, thinking, outcome: left.length ? 'Needs attention' : now.length > 1 ? 'Tools tried separately' : checked ? 'Done, and your examples work' : 'Done', says, whole, pieces: now.map((t) => t.id), made, away };
      }
    }
  } finally {
    trail.rest(); if (!stay && !part) back(); active?.close();
    const end = () => { if (!host.gone) talk.end?.(); };
    // Don't delay the next attempt, but let the old engine turn release its
    // thread first. It might even still be opening when the update arrives.
    if (pending && signal.aborted) Promise.resolve(pending).then(end, end);
    else end();
    drop(); signal.removeEventListener('abort', drop);
  }
}

/** What an answer is made of, in a few words. `did`: what it changes (diff.mjs). */
function wrote({ edits, parts, look, says }, did) {
  const by = new Map(), few = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`, key = (n) => (n ?? '').trim().toLowerCase(); for (const e of edits) by.set(key(e.name), (by.get(key(e.name)) ?? 0) + 1);
  const of = (d) => { const n = by.get(key(d.name)); return d.lines ? `${d.name ?? 'a tool'}${d.anew ? ' anew' : ''}, ${few(d.lines, 'line')}` : n ? `${few(n, 'edit')}${d.name ? ` to ${d.name}` : ''}` : `${d.places.length || d.left ? 'changes to' : 'nothing new in'} ${d.name ?? 'the tool'}`; };
  return [...did.map(of), parts.length && 'what the parts are', look && 'a look for the canvas'].filter(Boolean).join(' · ') || (says ? 'an answer' : 'nothing');
}
/** The look that somebody gave this canvas, if anybody did. */
const worn_ = (state) => { const l = Object.entries(state.get('_theme:main') ?? {}).filter(([k, v]) => TOKENS.includes(k) && typeof v === 'string'); return l.length ? Object.fromEntries(l) : null; };
/** It went wrong because of what the model wrote. Another one may do better, and the bar offers that. */
const weak = (text) => Object.assign(Error(text), { why: 'model' });
const usedBy = (pieces, kind) => pieces.filter((p) => ['\'', '"', '`'].some((q) => p.code.includes(q + kind + q) || p.code.includes(q + kind + ':'))).map((p) => p.name);
function spotFor(host, near) { const w = 440, h = 520, [x, y] = host.spot(w, h, near); return { x, y, w, h }; }

/** The bar, the people, the pointers and what is behind them are the room itself. Small models sometimes give a new tool one of those names. What replaces one of them has
 * to do the same thing still: without the bar nobody can ask for anything, and what lies behind everything cannot be clicked. */
const CONTROL = /<(button|input|select|textarea|form)\b/i, JOBS = ['space.build(', 'space.people(', 'space.hear('], does = (code) => JOBS.find((x) => code.includes(x)) ?? '';
export const mistaken = (was, code) => !!was.dock && ((['back', 'over'].includes(was.dock) && CONTROL.test(code) && !CONTROL.test(was.code)) || !code.includes(does(was.code)));
/** The name itself, or with a number behind it if it is taken. */
export const another = (name, taken) => { let n = 1, own = name; while (taken.some((t) => same(t, own))) own = `${name} ${++n}`; return own; };
/** A name for a tool whose model gave it none of its own: its heading, or the first words of what was asked for. */
export function nameFor(code, text, taken) {
  const head = /<(h[1-3]|title)\b[^>]*>\s*([^<]{2,40}?)\s*<\/\1>/i.exec(code)?.[2], words = text.replace(/^[^\p{L}\p{N}]*(please\s+)?((make|add|build|create|give)\s+(me\s+|us\s+)?)?((an?|the)\s+)?/iu, '').split(/\s+/).slice(0, 4).join(' ').slice(0, 40).replace(/[^\p{L}\p{M}\p{N}]+$/u, ''), name = head ?? (words ? words.replace(/^./u, (c) => c.toUpperCase()) : 'New piece'); return another(name, taken);
}
/** A model that reaches for a piece whose code it was not given can only invent it anew. So it gets to see it first. */
const LOOK = (p) => `You have not seen the code of ${p.name} yet. This is it:\n\`\`\`html\n${p.code}\n\`\`\`\nNow answer the request again. Change this piece where it has to change and keep everything else in it. If you meant a new piece, give that a name of its own.`;

// A Markdown closing fence must start on a fresh line. Don't count that
// separator as an edit touching a peer's change on the last line.
function mergeReply(base, reply, current) {
  const mine = !base.endsWith('\n') && reply.endsWith('\n') ? reply.slice(0, -1) : reply;
  return join(base, mine, current);
}

// A fresh model turn after a conflict is not proof it incorporated the new
// version. Reject an unchanged retry or an exact reversal of a changed hunk.
// Do not second-guess the meaning of newly written lines.
function reverses({ base, rejected }, { was, code }) {
  const clean = (s) => s.replace(/\n$/, '');
  if (clean(was.code) === clean(base) || clean(code) === clean(was.code)) return false;
  if (clean(code) === clean(rejected)) return true;
  const [old, current, retry] = [base, was.code, code].map((s) => clean(s).split('\n'));
  const edits = new Map(changes(current, retry).map(([i, j, a, b]) => [i, { j, a, b }]));
  return changes(old, current).some(([a, b, i, j]) => {
    const e = edits.get(i);
    return e?.j === j && old.slice(a, b).join('\n') === retry.slice(e.a, e.b).join('\n');
  });
}

/** The change that brought the code which everyone has now. */
const madeIn = (host, id) => host.space.state.records.get(id)?.fields.get('code')?.[0]?.e.id ?? null;
/** Somebody else was quicker. */
const MOVED = (p, who) => `While you were writing, ${who} changed ${p.name} in the same place. This is it now:\n\`\`\`html\n${p.code}\n\`\`\`\nDo what was asked for again, in this version, and keep what ${who} did.`;

/** Only what is there already can be another for one person than for the rest. */
const ALONE = (p) => `This change is for one person alone. A new piece would be there for everyone, so do not make one. Change ${p.name} itself, and give it under that name.`;

/** Whether one piece grew out of the other: how many of its lines are still there. */
export const grewFrom = (old, now) => { const lines = (s) => s.split('\n').map((l) => l.trim()).filter((l) => l.length > 8), had = lines(old), has = new Set(lines(now)); return had.length > 0 && had.filter((l) => has.has(l)).length / had.length >= 0.25; };

/** Which pieces the answer makes and which it changes; or { why, tell }, why it cannot be used: in words for the model, and for the person, should this be the last try. */
function plan_(host, read, { target, pieces, box, text, shown, look }) {
  const out = [], unseen = (p) => p.id !== target?.id && !shown.has(p.id), taken = () => [...pieces, ...out].map((p) => p.name), find = (name) => {
    if (target && same(target.name, name)) return target;
    const matches = pieces.filter((p) => same(p.name, name));
    if (matches.length > 1) throw Error(`More than one tool is called ${name}. Choose one or rename it first.`);
    return matches[0] ?? null;
  }; let shift = 0;
  // What this answer has made so far goes by the name that the answer gave it, though it may have got another one here.
  const draft = (name) => out.findLast((x) => (name ? same(x.said, name) || same(x.name, name) : !target));
  for (const r of [...read.edits, ...read.pieces].sort((a, b) => a.at - b.at)) { // in the order it was said: an edit after a whole piece is an edit to that
    if ('old' in r) {
      let p = draft(r.name); const was = p ? null : (r.name && find(r.name)) || target; if (!p && !was) return { why: `${r.name ? `There is no piece called ${r.name}` : 'The edit does not say which piece it is for'}. ${DECIDE_REPAIR}`, tell: 'The model wanted to change a tool that is not here.' };
      p ??= out.find((x) => x.id === was.id); if (!p && unseen(was)) return look(was) ? { why: LOOK(was), tell: '', name: `what ${was.name} looks like inside` } : { why: `You cannot see the code of ${was.name}: it is too large for you. Leave it as it is, and make a new piece with a name of its own.`, tell: `${was.name} is too large for this model: it could not see all of it, so it was left as it is. Choose a larger model to change it.` };
      if (!p) out.push(p = { ...was, was, said: r.name, code: was.code });
      const code = edited(p.code, [r]); if (code === null) return { needsWhole: true, why: `An edit to ${p.name} did not fit: its OLD lines are not in the piece exactly once. ${DECIDE_REPAIR}`, tell: `The model could not find its way in the code of ${p.name}. It is as it was.` }; p.code = code; continue;
    }
    if (!r.code.trim()) return { why: `The block was empty. ${DECIDE_REPAIR}`, tell: 'The model gave an empty answer.' };
    // Another name and other code: that is something new, though a tool was clicked.
    let was = find(r.name) ?? (target && read.pieces.length === 1 && (!r.name || grewFrom(target.code, r.code)) ? target : null), beside = null; const said = r.name, wrong = !!was && was.id !== target?.id && mistaken(was, r.code), blind = !!was && unseen(was); if (blind && look(was)) return { why: LOOK(was), tell: '', name: `what ${was.name} looks like inside` };
    if (wrong) { was = null; r.name = nameFor(r.code, text, taken()); r.dock = r.align = undefined; } else if (blind) { beside = was.name; if (was.dock) r.dock = r.align = undefined; was = null; r.name = another(r.name, taken()); }
    if (was) { const twin = out.findIndex((x) => x.id === was.id); if (twin >= 0) out.splice(twin, 1); out.push({ ...was, was, said, code: r.code, dock: r.dock ?? was.dock, align: r.align ?? (r.dock && r.dock !== was.dock ? 'middle' : was.align), sized: !!r.w && !was.dock && (r.w > was.w || r.h > was.h), w: r.w ? Math.max(r.w, was.w) : was.w, h: r.h ? Math.max(r.h, was.h) : was.h }); continue; }
    const w = Math.min(Math.max(r.w ?? 440, 200), 1600), h = Math.min(Math.max(r.h ?? 520, 100), 1200), dock = r.dock, [x, y] = shift || w > box.w || h > box.h || !host.roomy(box, box) ? host.spot(w, h, [box.x + shift, box.y], box) : [box.x, box.y]; shift += w + 24;
    out.push({ id: '_piece:' + shortId(), name: r.name ?? 'New piece', said, code: r.code, was: null, x, y, w, h, z: 0, dock, align: r.align ?? 'middle', beside });
  }
  return out;
}

/** Clicks through a copy of a piece: what it did, or null if the piece got stuck. A small computer may need long for all of it, and it is told after each step; so only
 * what says nothing for five seconds is stuck. Time in which this page itself did not run doesn't count, and the end wakes it: in a tab that is out of sight the clocks tick
 * once a minute only. */
async function through(f, signal) {
  let did, heard = f.heard, quiet = 0, last = performance.now(); const end = f.request('poke', 30_000).then((v) => { did = v ?? []; });
  while (did === undefined && !signal.aborted) { await Promise.race([end, sleep(200)]); const now = performance.now(); if (f.heard !== heard) { heard = f.heard; quiet = 0; } else quiet += Math.min(now - last, 1000); last = now; if (quiet > 5000) return null; }
  return did ?? [];
}

/** Runs a piece twice, unseen: one copy to look at and keep, one to click through. What either writes goes nowhere yet. */
async function tryOut(host, p, signal, { first, pieces }) {
  const ran = p.was && host.frames.get(p.id), old = ran && ran.code === p.was.code && samePins(ran.libs, p.was.libs) ? ran : null, /* or it would be held against another version than the one it grew out of */ frame = new Frame(host, p, { trial: true }), poke = new Frame(host, p, { trial: true, poke: true }); frame.at = p.was ? null : { x: p.x, y: p.y, w: p.w, h: p.h };
  for (const f of [frame, poke]) { host.stage.append(f.el); f.el.classList.add('trying'); host.lay(p, f); }
  host.instead(p.id); host.coming.set(p.id, frame); const t = { ...p, frame, poke, problems: [], broken: false };
  const unless = (p) => Promise.race([p, new Promise((r) => (signal.aborted ? r(null) : signal.addEventListener('abort', () => r(null), { once: true })))]);
  const [seen, second] = await Promise.all([unless(frame.drawn(9000)), unless(poke.drawn(9000))]);
  const tried = second ? await through(poke, signal) : [];
  await unless(Promise.race([Promise.all([frame, poke].flatMap((f) => [...(f.spreads ?? [])].map((job) => job.first))), sleep(6000)])); await sleep(120); // heavy work shows whether it goes well with its first answer
  if (!tried && !signal.aborted) t.problems.push({ text: `It stopped answering${poke.doing ? ` when I ${poke.doing}` : ''}: something in it goes on for ever.`, line: null });
  const did = new Set(); for (const x of [...frame.problems, ...poke.problems]) { const words = x.text + (x.doing ? ` This happened when I ${x.doing}.` : ''); if (!did.has(x.text)) { did.add(x.text); t.problems.push({ text: words, line: x.line }); } }
  if (!seen || !tried) { t.broken = !signal.aborted; host.beatAt = Date.now(); for (const f of host.frames.values()) if (f.port) { f.heard = Math.min(f.heard, Date.now() - 6000); f.post({ ping: true }); } } // the others may be held up too: see soon
  if (frame.dead || frame.unavailable || poke.unavailable) t.broken = true; // turned away, and why is among its problems
  else if (!seen) { t.broken = true; t.problems.push({ text: 'It did not finish loading: something in it runs forever, or never lets the page load.', line: null }); }
  else if (seen.things === 0 && !p.dock) { t.broken = true; t.problems.push({ text: 'The page is empty: nothing was drawn.', line: null }); }
  if (seen && frame.problems.length && !seen.text.trim() && seen.things < 3) t.broken = true;
  for (const x of drift([...frame.held, ...poke.held].map(([v]) => v), (kind) => (host.hidden(kind) ? [] : host.rows(kind, 300)), (kind) => usedBy(pieces.filter((o) => o.id !== p.id), kind))) t.problems.push({ text: x, line: null });
  if (first && seen && !p.dock && seen.wide > 12) t.problems.push({ text: `What it shows is ${Math.round(seen.wide)} pixels wider than the piece (${p.w} pixels), so part of it is cut off. Make it fit, and scroll only where that is meant.`, line: null });
  if (old && seen) { const before = await old.look(), after = (await frame.look()) ?? seen; if (before) Object.assign(t, compare(host, old, before, after)); }
  return t;
}

/** The records a person could see in the old version and cannot in the new one: by their marks where a piece has them, else by their words. */
export function compare(host, old, before, after) {
  const marks = new Set(before.records), now = new Set(after.records), lost = []; let had = 0;
  for (const kind of old.kinds) for (const r of host.rows(kind)) {
    const words = Object.entries(r).filter(([k, v]) => k !== 'id' && k[0] !== '$' && typeof v === 'string' && v.trim().length > 2).map(([, v]) => v.trim().split('\n')[0].slice(0, 60)), main = words.find((w) => before.text.includes(w)), was = marks.has(r.id) || (main && !marks.size); if (!was) continue; had++;
    if (!(now.has(r.id) || (!marks.has(r.id) && main && after.text.includes(main)))) lost.push({ id: r.id, name: main ?? words[0] ?? r.id });
  }
  return { lost, had };
}
