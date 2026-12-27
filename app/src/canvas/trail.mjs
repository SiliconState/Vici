// How a request was worked out: what the model was given, what it thought and wrote, what came of trying that, and what it was told then. It belongs to whoever asked, and stays on
// their device: none of it goes into the history. What went out word for word is only there while the page is open, because samples of the records are in it, and those are kept, and
// erased, elsewhere.
import { el } from './canvas.mjs'; import { count, inside } from './shown.mjs';
/** How much of one step is kept, and of how many requests. */
const MOST = 60_000, KEPT = 60;

/** What stays of what a model was given: the words of the request, which tools there were, and how many records. What is in the records, the code and what was said before are kept where they belong, and changed
 * and taken away there: a copy here would outlive them. Of those only stays that they went along, and of what is not named here nothing. */
const STAYS = {
  words: ({ text, about }) => ({ text: text.slice(0, MOST), about }), part: ({ text, others }) => ({ text, others }), canvas: ({ tools, kinds, look }) => ({ tools, kinds: kinds.map(([kind, n]) => [kind, n]), look }),
  records: ({ kinds }) => ({ kinds: kinds.map(({ kind, count, n, targeted }) => ({ kind, count, n, ...(targeted && { targeted: true }) })) }), code: () => ({}), said: () => ({}),
};
const stays = (seen) => seen.filter((s) => Object.hasOwn(STAYS, s.what)).map((s) => ({ what: s.what, ...STAYS[s.what](s) }));

/** A step: { do, name, text, at, took, on, ok, round }. `do` is one of the words below, `name` says in a few words what it was about, and `text` is all of it. What more is known of it is for
 * whoever looks (shown.mjs): `did`, what an answer changes in the tools that are there (diff.mjs); `parts`, what was shared out; `seen`, what the model was given, taken
 * apart, of which only names and numbers stay; and, only while the page is open, `guide`, what every model is told, and `was`, which finds the code that a tool had before. */
export class Trail {
  constructor(steps = [], heard = () => {}) { Object.assign(this, { steps, heard, round: 0, was: () => null }); }
  get last() { return this.steps.at(-1) ?? null; }
  add(what, name = '', text = '', more = {}) { this.rest(); const step = { do: what, name, text, at: Date.now(), round: this.round, ...more }; this.steps.push(step); this.heard(); return step; }
  /** The step that is under way is over. */
  rest(more = {}) { const s = this.last; if (s?.on) { s.on = false; s.took = Date.now() - s.at; } if (s) Object.assign(s, more); }
  /** What a model thinks, as it comes. */
  thinks(t) { const s = this.last; if (s?.do === 'think' && s.on) s.text += t; else this.add('think', '', t, { on: true }); this.heard(); }
  /** The answer so far. Some models think aloud in it, between two marks. */
  writes(all) {
    const [, thought = '', rest = all] = /^\s*<think>([\s\S]*?)(?:<\/think>([\s\S]*)|$)/.exec(all) ?? [], text = thought || /^\s*<think>/.test(all) ? rest === all ? '' : rest : all;
    if (thought.trim()) {
      // A steered attempt starts at round one again. Never reach past the
      // update to replace the previous attempt's thoughts.
      let s = this.steps.findLast((s) => s.do !== 'write');
      if (s?.do !== 'think' || s.round !== this.round) s = this.add('think', '', '', { on: true, aloud: true });
      if (s.aloud) s.text = thought.trim();
    }
    if (!text.trim()) return this.heard(); const s = this.last; if (s?.do === 'write' && s.on) s.text = text; else this.add('write', '', text, { on: true, was: this.was }); this.heard();
  }
  /** The answer is whole now, and this is what it turned out to be. */
  wrote(name, did) { if (this.last?.do === 'write') this.rest({ name, did }); else this.rest(); }
  /** What stays when the page is closed. */
  kept() { return this.steps.map(({ guide, seen, was, on, text, ...s }) => ({ ...s, ...(seen && { seen: stays(seen) }), text: s.do === 'read' || s.do === 'tell' ? '' : text.length > MOST ? `${text.slice(0, MOST)}\n…` : text })); }
}

/** The trails of one canvas in this browser. Without a disk, as in a tour, they are only there while the page is. */
export class Trails {
  constructor(disk = null) { Object.assign(this, { disk, ids: new Set(), open: new Map() }); this.ready = disk ? disk.ids().then((all) => { for (const id of all) this.ids.add(id); }).catch(() => {}) : Promise.resolve(); }
  has(id) { return this.ids.has(id); }
  /** The one that is being written, or one from before once it has been fetched: null until then, and `then` hears of it. */
  get(id, then = null) { if (this.open.has(id) || !this.disk || !this.ids.has(id)) return this.open.get(id) ?? null; this.open.set(id, null); this.disk.get(id).then((steps) => { if (steps) this.open.set(id, new Trail(steps)); else { this.ids.delete(id); this.open.delete(id); } then?.(); }, () => this.open.delete(id)); return null; }
  /** A new one. `round`: it goes on with that round after the page was loaded again, and what came before that is still known. */
  async begin(id, heard, round = 0) {
    const old = (round > 0 && this.disk ? await this.disk.get(id).catch(() => null) : null) ?? [];
    // Round numbers restart with each update. Only the current attempt will
    // replay its in-progress steps when the model connection is restored.
    const start = old.findLastIndex((s) => s.do === 'read');
    const t = new Trail(old.filter((s, i) => i < start || s.round < round), heard);
    t.save = () => this.keep(id); this.ids.add(id); this.open.set(id, t); return t;
  }
  keep(id) { const t = this.open.get(id); return t && this.disk ? this.disk.put(id, t.kept(), KEPT).catch(() => {}) : Promise.resolve(); }
  drop(id) { this.ids.delete(id); this.open.delete(id); this.disk?.drop(id).catch(() => {}); }
}

const seconds = (ms) => (ms < 950 ? '' : ms < 99_500 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);
/** What each is called: while it lasts, and after it. */
const CALLED = { ahead: ['Will see', 'Will see'], read: ['Saw', 'Saw'], think: ['Thinking', 'Thought'], write: ['Writing', 'Wrote'], try: ['Trying', 'Tried'], tell: ['Told', 'Told'], ask: ['Asks you', 'Asked you'], share: ['Shares out', 'Shared out'], did: ['Does', ''] };

/** Shows a trail, and goes on showing it while it grows: whatever somebody has opened in it, or marked, stays as it is. */
export class Steps {
  constructor() { this.el = el('div', { className: 'steps' }); this.rows = []; }
  show(steps) {
    for (const [i, s] of steps.entries()) { let r = this.rows[i]; if (r?.step !== s) { r = this.row(s); if (this.rows[i]) this.rows[i].el.replaceWith(r.el); else this.el.append(r.el); this.rows[i] = r; } r.tell(); }
    for (const r of this.rows.splice(steps.length)) r.el.remove();
  }
  /** How far down somebody is in each. An element that is put somewhere else forgets that, and this gives it back. */
  hold() { const at = this.rows.map((r) => [r.body, r.body.scrollTop]).filter(([, top]) => top > 0); return () => { for (const [body, top] of at) body.scrollTop = top; }; }
  row(s) {
    const what = el('b'), name = el('span'), lines = el('small', { className: 'count' }), view = inside(s.do), body = el('div', { className: 'all', tabIndex: 0 }, view.el), box = el('details', { open: s.do === 'think', className: `step ${s.do}` }, el('summary', {}, what, name, lines), body);
    const says = (e, t) => { if (e.textContent !== t) e.textContent = t; }; let shown = null, plain = false;
    const fill = () => {
      if (!box.open || (shown && [s.text, !!s.on, s.did, s.guide, s.effort].every((x, i) => x === shown[i]))) return; const done = shown?.[1] && !s.on; shown = [s.text, !!s.on, s.did, s.guide, s.effort]; const low = body.scrollHeight - body.scrollTop - body.clientHeight < 30;
      // Whatever a model or an agent has come up with, the chat goes on: what cannot be drawn is still there to be read.
      if (!plain) try { view.show(s); } catch (e) { plain = true; console.warn('A step could not be drawn', e); } if (plain) body.replaceChildren(el('div', { className: 'prose' }, el('p', { textContent: s.text }))); if (s.on && low) body.scrollTop = body.scrollHeight; else if (done && low && s.did?.some((d) => d.places)) body.scrollTop = 0; // whoever reads further up stays there; and what has changed is read from its beginning
    };
    box.ontoggle = fill; const tell = () => {
      const [now, then] = CALLED[s.do] ?? CALLED.did; says(what, s.on ? now : then); says(name, s.name || (s.do === 'think' && !s.on && seconds(s.took ?? 0) ? `for ${seconds(s.took)}` : '')); count(lines, ...['add', 'cut'].map((k) => (s.did ?? []).reduce((n, d) => n + (d[k] ?? 0), 0)));
      box.classList.toggle('bad', s.ok === false); box.classList.toggle('on', !!s.on); const bare = !s.text.trim() && s.do !== 'read'; box.classList.toggle('bare', bare); box.firstChild.tabIndex = bare ? -1 : 0; /* nothing is in it: then it is a line to read, and nothing to press */ fill();
    };
    box.firstChild.onclick = (e) => { if (box.classList.contains('bare')) e.preventDefault(); }; return { el: box, body, step: s, tell };
  }
}
