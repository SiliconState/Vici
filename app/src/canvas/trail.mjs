// How a request was worked out: what the model was given, what it thought and wrote, what came of trying that, and what it was told then. It belongs to whoever asked, and stays on
// their device: none of it goes into the history. What went out word for word is only there while the page is open, because samples of the records are in it, and those are kept, and
// erased, elsewhere.
import { el } from './canvas.mjs'; import { written } from './prose.mjs';
/** How much of one step is kept, and of how many requests. */
const MOST = 60_000, KEPT = 60;

/** A step: { do, name, text, at, took, on, ok, round }. `do` is one of the words below, `name` says in a few words what it was about, and `text` is all of it. */
export class Trail {
  constructor(steps = [], heard = () => {}) { Object.assign(this, { steps, heard, round: 0 }); }
  get last() { return this.steps.at(-1) ?? null; }
  add(what, name = '', text = '', more = {}) { this.rest(); const step = { do: what, name, text, at: Date.now(), round: this.round, ...more }; this.steps.push(step); this.heard(); return step; }
  /** The step that is under way is over. */
  rest(more = {}) { const s = this.last; if (s?.on) { s.on = false; s.took = Date.now() - s.at; } if (s) Object.assign(s, more); }
  /** What a model thinks, as it comes. */
  thinks(t) { const s = this.last; if (s?.do === 'think' && s.on) s.text += t; else this.add('think', '', t, { on: true }); this.heard(); }
  /** The answer so far. Some models think aloud in it, between two marks. */
  writes(all) {
    const [, thought = '', rest = all] = /^\s*<think>([\s\S]*?)(?:<\/think>([\s\S]*)|$)/.exec(all) ?? [], text = thought || /^\s*<think>/.test(all) ? rest === all ? '' : rest : all;
    if (thought.trim()) { let s = this.steps.findLast((s) => s.do === 'think' && s.round === this.round); if (!s) s = this.add('think', '', '', { on: true, aloud: true }); if (s.aloud) s.text = thought.trim(); }
    if (!text.trim()) return this.heard(); const s = this.last; if (s?.do === 'write' && s.on) s.text = text; else this.add('write', '', text, { on: true }); this.heard();
  }
  /** The answer is whole now, and this is what it turned out to be. */
  wrote(name) { if (this.last?.do === 'write') this.rest({ name }); else this.rest(); }
  /** What stays when the page is closed. */
  kept() { return this.steps.map(({ guide, on, text, ...s }) => ({ ...s, text: s.do === 'read' ? '' : text.length > MOST ? `${text.slice(0, MOST)}\n…` : text })); }
}

/** The trails of one canvas in this browser. Without a disk, as in a tour, they are only there while the page is. */
export class Trails {
  constructor(disk = null) { Object.assign(this, { disk, ids: new Set(), open: new Map() }); this.ready = disk ? disk.ids().then((all) => { for (const id of all) this.ids.add(id); }).catch(() => {}) : Promise.resolve(); }
  has(id) { return this.ids.has(id); }
  /** The one that is being written, or one from before once it has been fetched: null until then, and `then` hears of it. */
  get(id, then = null) { if (this.open.has(id) || !this.disk || !this.ids.has(id)) return this.open.get(id) ?? null; this.open.set(id, null); this.disk.get(id).then((steps) => { if (steps) this.open.set(id, new Trail(steps)); else { this.ids.delete(id); this.open.delete(id); } then?.(); }, () => this.open.delete(id)); return null; }
  /** A new one. `round`: it goes on with that round after the page was loaded again, and what came before that is still known. */
  async begin(id, heard, round = 0) {
    const old = round > 0 && this.disk ? await this.disk.get(id).catch(() => null) : null, t = new Trail((old ?? []).filter((s) => s.round < round), heard);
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
    const what = el('b'), name = el('span'), prose = s.do === 'think', body = el(prose ? 'div' : 'pre', { className: 'all', tabIndex: 0 }), box = el('details', { open: prose, className: `step ${s.do}` }, el('summary', {}, what, name), body);
    const says = (e, t) => { if (e.textContent !== t) e.textContent = t; }; let shown = null;
    const fill = () => {
      if (!box.open || (shown?.[0] === s.text && shown[1] === !!s.on)) return; shown = [s.text, !!s.on]; const low = body.scrollHeight - body.scrollTop - body.clientHeight < 30;
      if (prose && !s.on) body.replaceChildren(...written(s.text)); else if (s.guide) body.replaceChildren(el('code', { textContent: s.text }), el('details', {}, el('summary', { textContent: 'And how to write a tool, the same each time' }), el('code', { textContent: s.guide }))); else body.textContent = s.text;
      if (s.on && low) body.scrollTop = body.scrollHeight; // whoever reads further up stays there
    };
    box.ontoggle = fill; const tell = () => {
      const [now, then] = CALLED[s.do] ?? CALLED.did; says(what, s.on ? now : then); says(name, s.name || (s.do === 'think' && !s.on && seconds(s.took ?? 0) ? `for ${seconds(s.took)}` : ''));
      box.classList.toggle('bad', s.ok === false); box.classList.toggle('on', !!s.on); box.classList.toggle('bare', !s.text.trim()); fill();
    };
    box.firstChild.onclick = (e) => { if (box.classList.contains('bare')) e.preventDefault(); }; return { el: box, body, step: s, tell };
  }
}
