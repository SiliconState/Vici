// The chat: what was asked for here, by whom, and what came of it. It is put together from the signed history, so everybody has the same one, and nobody can speak in
// somebody else's name. What somebody asked only for themselves, or what came to nothing, is shown to them alone. Folded away it is a small box in its corner that says
// what is new. It belongs to the canvas itself, so it is there whatever anyone makes of the bar.
import { el } from './canvas.mjs'; import { Floating } from './float.mjs';
import { shortId } from '../core/space.mjs'; import { outcome, request } from '../core/jobs.mjs'; import { kindOf, later } from '../core/state.mjs';

/** What the program calls a change of its own accord. Whatever else came with a tool is what somebody asked for. */
const OURS = /^(Added|Removed|Copied|Edited|Renamed|Shared a version|Back to an earlier|Took|Kept|Brought back|Put back|Started this canvas|Changed the look|Keeps a library|Undo:|Redo:)( |$)/;
const phrase = (why) => { const [, back, what] = /^(Undo|Redo): ([\s\S]*)$/.exec(why) ?? []; return back ? `${back === 'Undo' ? 'took back' : 'did again'} “${what}”` : why.startsWith('Back to') ? `went b${why.slice(1)}` : why[0].toLowerCase() + why.slice(1); };
/** Whether a change has something to say here. Where a tool stands, and what is in it, has not. */
const speaks = (e) => e.do === 'join' || (e.do === 'set' && Object.entries(e.v).some(([id, f]) => { const kind = kindOf(id); return kind === '_said' || kind === '_theme' || (kind === '_piece' && ('code' in f || '$gone' in f || 'name' in f)) || (id === '_canvas:main' && 'name' in f); }));
const STEP = 60, LAST = 6, TOLD = 1000, LONGEST = 4000, NARROWEST = 92, ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M1.65 2.15h10.7v7.7H6.2L3.6 12.3V9.85H1.65z"/></svg>';
const word = (x, most) => (typeof x === 'string' ? x.slice(0, most) : ''), clock = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), dayOf = (at) => new Date(at).toDateString();
const dayName = (at) => { const n = Math.round((new Date(dayOf(Date.now())) - new Date(dayOf(at))) / 86_400_000); return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : new Date(at).toLocaleDateString('en', { weekday: 'long', month: 'long', day: 'numeric' }); };
const seconds = (ms) => (ms < 9950 ? (ms / 1000).toFixed(1) : ms < 100_000 ? Math.round(ms / 1000) : `${Math.round(ms / 60_000)} min`) + (ms < 100_000 ? ' s' : '');

/** An address in what somebody wrote can be pressed. It is shown as it is, so that everyone sees where it leads. What ends the sentence is no part of it, nor is a bracket that was opened before it. */
const linked = (s) => s.split(/(https?:\/\/[^\s<>"'`“”‘’]+)/).flatMap((x, n) => {
  if (!(n % 2)) return x ? [x] : []; let end = x.length; for (; end > 8; end--) { const c = x[end - 1], open = { ')': '(', ']': '[' }[c]; if (open ? x.slice(0, end).split(c).length <= x.slice(0, end).split(open).length : !/[.,;:!?*…}]/.test(c)) break; }
  return [end > 8 ? el('a', { href: x.slice(0, end), target: '_blank', rel: 'noopener noreferrer', textContent: x.slice(0, end) }) : x.slice(0, end), ...(end < x.length ? [x.slice(end)] : [])];
});
/** The few marks that models like to write with, as what they stand for. Everything else stays the words it is. */
const inline = (s) => s.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).flatMap((x, n) => (n % 2 ? [x[0] === '*' ? el('b', {}, linked(x.slice(2, -2))) : el('code', { textContent: x.slice(1, -1) })] : linked(x)));
export function written(text) {
  const out = []; let list = null;
  for (const line of text.split('\n')) {
    const [, mark, rest] = /^\s*([-*•]|\d{1,3}[.)])\s+(.*)$/.exec(line) ?? []; if (!mark) { list = null; if (line.trim()) out.push(el('p', { dir: 'auto' }, inline(line.replace(/^\s*#{1,5}\s+/, '')))); continue; }
    const tag = /\d/.test(mark) ? 'OL' : 'UL'; if (list?.tagName !== tag) out.push((list = el(tag, tag === 'OL' ? { start: parseInt(mark, 10) } : {}))); list.append(el('li', { dir: 'auto' }, inline(rest)));
  }
  return out;
}

export class Chat {
  constructor(sheet) {
    const { canvas, space, kv } = sheet, was = canvas.keptFor('_chat'), now = Date.now(); Object.assign(this, { sheet, canvas, space, kv, most: STEP, rows: new Map(), mark: null, low: 14 }); canvas.chat = this;
    Object.assign(this, { first: was.first ?? now, seen: was.at ?? now, late: new Set(was.late ?? []), known: null }); // see news()
    this.box = el('button', { id: 'folded', onclick: () => this.toggle(true) });
    this.fold = Object.assign(sheet.button('', () => this.toggle(false), 'plain less'), { title: 'Fold it away', ariaLabel: 'Fold it away' }); this.head = el('header', { title: 'Drag it where you want it' }, el('i', { className: 'dots' }), el('b', { className: 'grow', textContent: 'Chat' }), this.fold);
    this.list = el('div', { className: 'turns', role: 'log' }); this.body = el('div', { className: 'body', tabIndex: 0, ariaLabel: 'What was asked for here', onscroll: () => this.scrolled() }, this.list); this.below = el('button', { className: 'below', hidden: true, textContent: 'New below', onclick: () => this.toEnd(true) });
    this.field = el('textarea', { rows: 1, value: canvas.keptFor('_chat-draft').text ?? was.draft ?? '', placeholder: 'Write to everyone', ariaLabel: 'Write to everyone', oninput: () => { this.grow(); this.keepDraft(); }, onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.send(); } } }); // one that only ends a letter made of several keys does not get this far: see listen() in canvas.mjs
    this.foot = el('form', { hidden: true, onsubmit: (e) => { e.preventDefault(); this.send(); } }, this.field, el('button', { className: 'plain', textContent: 'Send' }));
    this.el = el('aside', { id: 'chat', hidden: true, ariaLabel: 'Chat', onkeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.toggle(false); } } }, this.head, this.body, this.below, this.foot); canvas.root.append(this.box, this.el);
    this.float = new Floating(this.el, { head: this.head, sides: true, home: (h) => [canvas.rim, innerHeight - this.low - h], narrow: () => canvas.narrow, hold: (on) => canvas.grabbing(on), save: () => { this.keep(); canvas.layAll(); } });
    new ResizeObserver(() => { if (this.open && this.end) this.toEnd(); this.tall = this.body.clientHeight; }).observe(this.body); // whoever is at the end stays there: it gets shorter when the bar beneath it grows
    this.el.addEventListener('pointerdown', () => this.front(true)); sheet.el.addEventListener('pointerdown', () => this.front(false));
    space.on('change', (ids) => { if ([...ids].some((id) => /^_(said|piece|job|step|theme|canvas:main)/.test(id))) this.soon(); }); space.on('people', () => this.soon()); document.addEventListener('visibilitychange', () => { if (!document.hidden) this.back(); });
    this.draw(); canvas.layAll(); if (!was.first) this.keepMine(); if (was.draft) this.keepDraft(); kv.get('chat').then((v) => { if (v?.at) this.float.put(v.at); if (v?.open && !canvas.narrow && this.el.hidden) this.toggle(true, true); });
  }
  get open() { return !this.el.hidden; }
  /** How much of the canvas it takes at the left. Taken from its corner, or where there would be little left beside it, it lies over the tools like any window. */
  get takes() { const w = this.canvas.rim + this.el.offsetWidth; return this.open && !this.float.moved && innerWidth - w >= 620 ? w : 0; }
  /** Whether somebody can see it: not in a tab that is out of sight, nor behind a tool that is as large as the screen. */
  get inView() { return this.open && !document.hidden && !this.canvas.large.id; }
  /** Where it stands is the same for every canvas in this browser. What was seen of it, and what stands half written in it, belongs to this one. The two are kept apart: another tab that only looks at it has nothing half written, and must not take that along. */
  keep() { this.kv.set('chat', { at: this.float.at, open: this.open }); }
  keepMine() { this.canvas.keepFor('_chat', { first: this.first, at: this.seen, late: [...this.late].slice(-200) }); }
  keepDraft() { this.canvas.keepFor('_chat-draft', { text: this.field.value }); }
  front(on) { this.el.classList.toggle('front', on); }

  /** `still`: it is as it was left, so nothing moves for it. */
  toggle(on = !this.open, still = false) {
    if (on && !still) this.canvas.large.close(); if (on === this.open) { if (on) this.front(true); return; } const { canvas } = this, inside = this.el.contains(document.activeElement); if (on) this.mark = this.news(this.items())[0]?.key ?? null; this.el.hidden = !on; this.box.hidden = on; this.el.classList.toggle('still', still); this.front(on && !still);
    if (on) { this.float.lay(); this.draw(); this.grow(); } else { this.most = STEP; this.draw(); } canvas.layAll(); // first its place, and with it how tall it is; only then where its end is
    if (on) this.place();
    if (!still) { canvas.giveWay(on); this.keep(); if (on) this.body.focus({ preventScroll: true }); else if (inside) this.box.focus({ preventScroll: true }); } canvas.tellAll('work');
  }
  /** Where one goes on reading: at the first that is new, or at the end. */
  place() { const m = this.list.querySelector('.new'); this.body.scrollTop = m ? m.offsetTop - this.body.offsetTop - 14 : this.body.scrollHeight; this.below.hidden = this.end = this.atEnd; this.scrolled(); }
  /** Opens it at one thing that was said there, however long ago, and marks that. */
  to(key) { const all = this.items(), n = all.length - all.findIndex((i) => i.key === key); this.toggle(true); if (n > all.length) return; this.most = Math.max(this.most, n + 10); this.draw(); const e = this.rows.get(key)?.el; if (!e) return; e.scrollIntoView({ block: 'center' }); this.end = this.atEnd; /* it has just opened, and must not go to its end once its height is settled */ this.scrolled(); e.animate([{ background: 'var(--wash)' }, { background: 'transparent' }], { duration: 2200, easing: 'ease-in' }); }
  /** In sight again: what has come meanwhile is marked, and whoever was at the end goes on at its beginning. */
  back() { const n = this.open && this.news(this.items())[0]; if (!n) return this.soon(); const { end } = this; this.mark = n.key; this.draw(); if (end) this.place(); }
  /** Its place at the bottom: beside what stands in the middle there, or above that where they do not fit side by side. `put` gives the row for something so wide and so tall. */
  stand(put, rim, starts) {
    if (this.open) { this.low = put(this.canvas.narrow ? innerWidth - 2 * rim : this.el.offsetWidth, 0); this.el.style.setProperty('--low', `${this.low}px`); return; }
    const off = put(NARROWEST, this.box.offsetHeight); Object.assign(this.box.style, { bottom: `${off}px`, maxWidth: `${(off > rim ? innerWidth - rim : Math.min(innerWidth, ...starts) - 10) - rim}px` });
  }

  // --- what there is to show
  color(pub) { return this.space.people.get(pub)?.color ?? 'var(--accent)'; }
  name(pub) { return this.space.isMe(pub) ? 'You' : this.canvas.nameOf(pub); }
  /** Whether it was taken out of the chat, by whoever said it or by an admin. */
  out(id, by) { const now = this.space.state.records.get(id)?.fields.get('$gone')?.[0]; return now?.v === true && (this.space.self(now.e.by) === by || this.space.people.get(now.e.by)?.role === 'admin'); }
  /** Everything, oldest first. `at` is when it was asked, `end` when it was answered. */
  items() {
    const { space, canvas } = this, { state, people } = space, out = [], came = new Set(), now = Date.now(), nameOf = (id, fields = {}) => word(fields.name, 60) || word(state.value(id, 'name'), 60) || 'A tool'; let last = 0;
    for (const e of [...space.history.log.values()].filter(speaks).sort(later)) {
      if (e.void || e.bare) continue; const end = (last = e.at > now + 120_000 ? last || now : e.at), by = space.self(e.by), i = { key: e.id, by, at: end, end }; // a computer whose clock is far ahead must not stay at the bottom for ever
      if (e.do === 'join') { const p = people.get(e.by); if (p && !p.machine && !p.device && !came.has(by) && e.by !== space.history.who.root) out.push({ ...i, event: 'came in' }); came.add(by); continue; }
      const ids = Object.keys(e.v), key = ids.find((id) => kindOf(id) === '_said'), tools = ids.filter((id) => typeof e.v[id].code === 'string' && kindOf(id) === '_piece');
      if (key) { const s = e.v[key], took = Number.isFinite(s.took) ? Math.min(Math.max(s.took, 0), 3_600_000) : 0; if (typeof s.text === 'string' && state.records.get(key)?.born === e && !this.out(key, by)) out.push({ ...i, key, change: e.id, at: end - took, took, text: word(s.text, 4000), says: word(s.says, 4000), model: word(s.model, 60), talk: s.talk === true, to: people.has(s.to) ? s.to : null, made: (Array.isArray(s.made) ? s.made : []).slice(0, 12).filter((m) => typeof m?.id === 'string').map((m) => ({ id: m.id, name: word(m.name, 60) || 'A tool', new: m.new === true })) }); continue; }
      if (!e.why || !ids.length || ids.some((id) => kindOf(id) === '_step')) continue; if (OURS.test(e.why)) { if (e.why !== 'Keeps a library') out.push({ ...i, event: phrase(e.why) }); continue; } // what an agent makes stands with its job
      if (tools.length) out.push({ ...i, text: e.why, says: '', made: tools.map((id) => ({ id, name: nameOf(id, e.v[id]), new: state.records.get(id)?.born === e })) }); // from before there was a chat
    }
    const steps = new Map(), jobs = state.list('_job'); if (jobs.length) for (const s of state.list('_step')) if (s.do === 'make' && s.state === 'done' && typeof s.out?.id === 'string') steps.set(s.job, [...(steps.get(s.job) ?? []).filter((m) => m.id !== s.out.id), { id: s.out.id, name: word(s.out.name, 60) || 'A tool', new: null }]);
    for (const j of jobs) { const first = request(state, j.id), { ask, to } = first.v?.[j.id] ?? {}, p = people.get(first.by), who = word(state.get(to)?.name, 60) || 'An agent', { over, says } = outcome(state, j); if (typeof ask === 'string') out.push({ key: j.id, by: p?.machine ? p.owner : space.self(first.by), at: first.at, end: over && Number.isFinite(j.ended) ? Math.min(j.ended, now) : first.at, text: ask.slice(0, 4000), agent: who, planned: !!p?.machine, job: j.id, says: over ? word(says, 4000) : '', state: over ? null : { waiting: `${who} has it`, working: `${who} is on step ${Number(j.step) || 1}`, asking: `${who} has a question` }[j.state] ?? word(j.state, 40), ok: j.state !== 'failed', made: steps.get(j.id) ?? [] }); }
    const has = new Set(out.map((i) => i.key)), more = (id, i) => { const key = `_said:${id}`; if (!has.has(key)) { has.add(key); out.push({ key, made: [], says: '', ...i }); } }, me = space.self(space.me.pub);
    for (const w of canvas.works) if (w.on && !w.job) more(w.id, { by: me, at: w.at, end: now, text: w.title, live: w.id, state: w.state, just: w.just });
    for (const o of canvas.others.values()) for (const x of o.asks ?? []) more(x.id, { by: space.self(o.by), at: Math.min(x.at, now), end: now, text: x.text, state: x.state || 'Working on it' });
    for (const [id, x] of Object.entries(canvas.mine.asked ?? {})) if (!x.on) more(id, { ...x, by: me, end: x.at + (x.took ?? 0), own: id });
    return out.sort((a, b) => a.at - b.at);
  }
  /** What a model is told of it with the next request, so that "and the same for breakfast" means something: the last things that were said to it, or to all. What somebody asked only for
   * themselves goes along only with more of that kind. Otherwise some of it could come to stand in a tool that everybody sees. */
  before(just = false) {
    return this.items().filter((i) => i.text && !i.state && !i.to && (just || !i.just)).slice(-LAST).map((i) => ({ by: this.canvas.nameOf(i.by), text: i.text, talk: !!i.talk, agent: i.agent ?? null, says: i.says ?? '', failed: i.ok === false, made: i.made.map((m) => ({ name: this.space.state.value(m.id, 'name') ?? m.name, new: m.new === true, gone: !this.space.state.get(m.id) })) }));
  }
  /** What tools are told of it, so that a bar or a list can show it in its own way: all that everybody can read here. What only this person has stays out, because a tool can write
   * down what it is told where others see it. */
  told(all = this.items()) {
    return all.filter((i) => i.text && !i.own && !i.just).slice(-TOLD).map((i) => ({ id: i.key, by: this.canvas.nameOf(i.by), me: this.space.isMe(i.by), color: this.color(i.by), at: i.at, text: i.text, says: i.says ?? '', made: i.made.map((m) => ({ id: m.id, name: this.space.state.value(m.id, 'name') ?? m.name, new: m.new === true })), talk: !!i.talk, to: i.to ? this.canvas.nameOf(i.to) : i.agent ?? null, state: i.state ?? null }));
  }
  /** What somebody else has said, and this person has not seen. `late`: it was said before they last looked, on a computer that was offline then. When they first came here, nothing was new. */
  news(all) {
    const unseen = (i) => (i.state ? i.at : i.end) > this.seen || this.late.has(i.key), theirs = all.filter((i) => i.text && !this.space.isMe(i.by));
    if (this.known) for (const i of theirs) if (!i.state && !this.known.has(i.key) && !unseen(i) && i.end > this.first) this.late.add(i.key); this.known = new Set(all.filter((i) => !i.state).map((i) => i.key));
    return theirs.filter(unseen);
  }
  /** Seen up to here. Another computer's clock may be a little ahead of this one. */
  saw(all = this.items()) { this.seen = Math.max(Date.now(), ...all.slice(-20).map((i) => i.end)); this.late.clear(); this.keepMine(); }

  // --- drawing it
  soon() { this.clock ??= setTimeout(() => this.draw(), 120); }
  /** How far one's own requests are changes many times a second: only those words, then. */
  live() { let known = true; for (const w of this.canvas.works) if (!w.job) { const r = this.rows.get(`_said:${w.id}`); if (w.on && r?.state) r.state.textContent = this.doing(w.state, w.words); else if (w.on || r?.state) known = false; } if (!known) this.soon(); }
  doing(state, words = 0) { return `${state || 'Working on it'}…${words ? ` ${words.toLocaleString()} characters` : ''}`; }
  draw() {
    clearTimeout(this.clock); this.clock = null; const all = this.items(), { open, body } = this, news = this.news(all), looks = this.inView && this.atEnd; if (looks) this.saw(all); this.small(looks ? [] : news);
    if (this.canvas.running().some((f) => f.feeds.has('chat'))) { const told = this.told(all), is = JSON.stringify(told); if (is !== this.heard) { this.heard = is; this.canvas.tellAll('chat', told); } }
    if (!open) { this.rows.clear(); this.list.replaceChildren(); return; }
    const end = this.atEnd, shown = all.slice(-this.most), want = [], rows = new Map(), tools = new Map(this.canvas.pieces().map((p) => [p.id, p])), keep = (key, says, make) => { const was = this.rows.get(key), r = was?.says === says ? was : { says, ...make() }; rows.set(key, r); want.push(r.el); return r; }; let day = null;
    if (all.length > shown.length) keep('earlier', '', () => ({ el: el('button', { className: 'plain earlier', textContent: 'Show earlier', onclick: () => { const h = body.scrollHeight; this.most += STEP; this.draw(); body.scrollTop += body.scrollHeight - h; } }) }));
    for (const i of shown) {
      if (dayOf(i.at) !== day) { day = dayOf(i.at); const name = dayName(i.at); keep(`day ${day} ${i.key}`, name, () => ({ el: el('h3', { textContent: name }) })); }
      if (i.key === this.mark && i !== shown[0]) keep('new', '', () => ({ el: el('div', { className: 'new', textContent: 'New' }) }));
      const { state, end: _, ...rest } = i, r = keep(i.key, JSON.stringify([rest, !!state, this.name(i.by), this.color(i.by), i.to && this.name(i.to), i.made?.map((m) => tools.get(m.id)?.name ?? null)]), () => (i.event ? this.event(i) : this.turn(i, tools))); if (r.state && !i.live) r.state.textContent = this.doing(state);
    }
    if (!all.some((i) => i.text)) keep('empty', '', () => ({ el: el('p', { className: 'small empty', textContent: 'Everything that is asked for in the bar is kept here, with what came of it.' }) }));
    const fresh = this.rows.size > 0 && shown.slice(-3).some((i) => i.text && this.rows.get(i.key)?.says !== rows.get(i.key).says); let at = this.list.firstChild; for (const e of want) { if (e === at) at = at.nextSibling; else this.list.insertBefore(e, at); } while (at) { const next = at.nextSibling; at.remove(); at = next; } this.rows = rows;
    this.foot.hidden = !this.space.may('set', { '_said:x': 1 }) || !(this.field.value || this.space.everyone().some((p) => !p.machine && !this.space.isMe(p.pub))); if (end) this.toEnd(); else if (fresh) this.below.hidden = false;
  }
  face(pub) { const i = el('i', { className: 'face', textContent: ([...this.canvas.nameOf(pub).trim()][0] ?? '?').toUpperCase() }); i.style.setProperty('--c', this.color(pub)); return i; }
  event(i) { const dot = el('i', { className: 'dot' }); dot.style.setProperty('--c', this.color(i.by)); return { el: el('p', { className: 'event' }, dot, el('span', {}, el('b', { textContent: this.name(i.by) }), ` ${i.event}`), el('time', { textContent: clock(i.at), title: new Date(i.at).toLocaleString() })) }; }
  /** One thing that was said: who, their words, and what came of it. */
  turn(i, tools) {
    const { canvas, space } = this, me = space.isMe(i.by), quiet = (text, title, run) => el('button', { type: 'button', className: 'quiet', textContent: text, title, onclick: run }), again = () => canvas.begin(i.whole ?? i.text, i.piece ?? (i.made.length === 1 && i.made[0].new === false ? i.made[0].id : null), !!i.just), bad = i.ok === false && !i.state;
    const acts = [!i.state && !i.talk && !i.job && !(bad && me) && quiet('Use again', 'Puts these words into the bar', again), i.job && quiet('Steps', 'What the agent did', () => canvas.work.steps(i.job)), !i.state && (i.own || (me && i.change)) && quiet('×', i.own ? 'Forget it' : 'Take it out of the chat. The history of the canvas still has it.', () => this.drop(i))];
    const state = i.state ? el('span', { textContent: this.doing(i.state, i.live ? canvas.works.find((w) => w.id === i.live)?.words : 0) }) : null, line = [i.just && 'Only for you', i.agent && !i.state && i.agent, i.model, i.took > 0 && i.says && seconds(i.took)].filter(Boolean).join(' · ');
    const stop = i.live ? () => canvas.stopWork(i.live) : i.job && i.state && (me || space.role === 'admin') ? () => canvas.work.stop(i.job) : null, things = i.made.map((m) => { const p = tools.get(m.id); return el('button', { type: 'button', disabled: !p, title: p ? `Go to ${p.name}` : '', onclick: () => canvas.show(m.id) }, el('b', { textContent: p?.name ?? m.name }), el('small', { textContent: !p ? 'no longer here' : m.new === null ? '' : m.new ? 'new' : 'changed' })); });
    const answer = i.state || i.says || things.length ? el('div', { className: 'answer' }, state && el('p', { className: 'doing', ariaLive: 'off' }, el('i', { className: 'beat' }), state, stop && quiet('Stop', 'Stop it', stop)), i.says && el('div', { className: bad ? 'says bad' : 'says' }, written(i.says)), things.length > 0 && el('div', { className: 'things' }, things), (line || (bad && me && !i.job)) && el('p', { className: 'by' }, el('span', { textContent: line }), bad && me && !i.job && quiet('Try again', 'Puts these words into the bar', again))) : null;
    return { state, el: el('article', { className: 'turn' }, this.face(i.by), el('div', {}, el('p', { className: 'from' }, el('b', { textContent: this.name(i.by) }), i.planned && el('small', { textContent: 'as planned' }), el('span', { className: 'acts' }, acts), el('time', { textContent: clock(i.at), title: new Date(i.at).toLocaleString() })), el('p', { className: 'words', dir: 'auto' }, (i.to || i.agent) && el('b', { textContent: `@${i.to ? canvas.nameOf(i.to) : i.agent} ` }), linked(i.text)), answer)) };
  }
  /** What it says while it is folded away: the last thing that somebody else has said since one last looked, and how many there are. */
  small(news) {
    const last = news.at(-1), name = last && this.canvas.nameOf(last.by), text = last?.text.slice(0, 200), says = JSON.stringify([last && [last.by, text, this.color(last.by), name], news.length]); if (says === this.says) return; this.says = says;
    const label = last ? `Chat, ${news.length} new. ${name}: ${text}` : 'Chat: what was asked for here, and what came of it'; Object.assign(this.box, { title: label, ariaLabel: label, className: last ? 'news' : '' }); this.box.innerHTML = ICON; this.box.append(...(last ? [this.face(last.by), el('span', { textContent: text }), ...(news.length > 1 ? [el('small', { textContent: news.length })] : [])] : [el('span', { textContent: 'Chat' })]));
  }
  get atEnd() { const { body } = this; return body.scrollHeight - body.scrollTop - body.clientHeight < 40; }
  toEnd(soft = false) { this.body.scrollTo({ top: this.body.scrollHeight, behavior: soft && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' }); this.below.hidden = this.end = true; }
  /** While its size is changing, being further up is no sign of somebody having gone there. */
  scrolled() { if (this.open && this.body.clientHeight === this.tall) this.end = this.atEnd; if (this.inView && this.atEnd) { this.below.hidden = true; this.saw(); } }

  // --- saying something to the people here: in the field below, or in the bar with “@everyone …” or “@Bo …”. No model reads it.
  grow() { const { field } = this, end = this.atEnd; this.foot.classList.toggle('some', !!field.value.trim()); field.style.height = ''; field.style.height = `${Math.min(field.scrollHeight, 128)}px`; if (end) this.toEnd(); }
  send() {
    const { field } = this, text = field.value.trim(), back = (e) => { this.canvas.note(e.message); field.value = [text, field.value].filter(Boolean).join('\n'); this.grow(); this.keepDraft(); }; if (!text) return; field.value = ''; this.grow(); this.keepDraft();
    const at = text[0] === '@' ? this.meant(text) : null, job = text[0] === '@' && !at ? this.canvas.work.meant(text) : null; (job ? this.canvas.work.hand(this.canvas.bar, job.name, job.text, true) : this.tell(at?.words ?? text, at?.to)).then(() => this.toEnd(), back);
  }
  /** One that is too long is not cut off: it stays where it was written, and one reads why. */
  async tell(words, to = null, only = null) { if (words.length > LONGEST) throw Error(`That is ${words.length.toLocaleString()} characters long. A message can have ${LONGEST.toLocaleString()}.`); return this.space.set({ [`_said:${shortId()}`]: { text: words, talk: true, ...(to && { to }) } }, `Wrote: ${words}`, false, only); }
  /** Whom it is for, and what is left of it then. Null when nobody here is meant. */
  meant(text) {
    const rest = text.slice(1), all = new Map([['everyone', null], ['all', null], ...this.space.everyone().filter((p) => !p.machine && !p.device).map((p) => [p.name.toLowerCase(), p.pub])]), hit = [...all.keys()].filter((n) => n && rest.toLowerCase().startsWith(n) && /^[\s,:]/.test(rest.slice(n.length))).sort((a, b) => b.length - a.length)[0];
    const words = hit ? rest.slice(hit.length).replace(/^[\s,:]+/, '').trim() : ''; return words ? { words, to: all.get(hit) } : null;
  }
  /** From the bar, and from whatever tool may. False when it is for none of the people. */
  async speak(text, only = null) { const at = this.meant(text); if (!at) return false; await this.tell(at.words, at.to, only); this.toggle(true); this.toEnd(); return true; }
  drop(i) { if (i.own) { delete this.canvas.mine.asked[i.own]; this.canvas.saveMine(); this.draw(); } else this.space.set({ [i.key]: { $gone: true } }, 'Took something out of the chat', false).catch((e) => this.canvas.note(e.message)); }
}
