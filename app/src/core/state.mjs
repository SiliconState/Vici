// @ts-check
// What a history adds up to. Every copy that has the same changes gets the same state, whatever order they came in.
import { Text } from './text.mjs';

/** @import { Entry } from '../../types/core' */
/** The order all copies agree on: later in the history wins; a tie goes by author, then by the change's own name.
 * @param {Entry} a @param {Entry} b */
export const later = (a, b) => a.t - b.t || (a.by < b.by ? -1 : a.by > b.by ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
export const kindOf = (id) => id.slice(0, id.indexOf(':') < 0 ? id.length : id.indexOf(':'));
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** Code and its library pins are one version, regardless of URL order. */
export function samePins(a, b) {
  if (a === b) return true;
  const urls = Object.keys(a ?? {});
  return urls.length === Object.keys(b ?? {}).length && urls.every((url) => Object.hasOwn(b, url) && a[url] === b[url]);
}
/** What someone typed, as a change has it: { $text: { add, cut } } or { $text: { undo } }. Null for any other value. */
export const typedIn = (v) => (v !== null && typeof v === 'object' && '$text' in v ? v.$text : null);

/** A field that somebody has typed into. Its text is put together from all that was typed there. A value that is written as a whole
 * replaces what its writer knew of, and nothing else; of two of those the later one counts, as with any other field. */
class Typed {
  constructor(state, id, f, wrote = []) {
    this.state = state; this.id = id; this.f = f; this.text = new Text(); this.base = null;
    this.wholes = new Map(); this.there = new Set(); this.open = []; this.all = new Set();
    for (const e of wrote) this.whole(e, true);
  }
  whole(e, all = false) {
    this.all.add(e); this.wholes.set(e.id, e); this.open = this.open.filter((t) => { if (!all && !this.state.follows(e, t)) return true; this.text.cover(t.id); return false; });
    if (this.base && later(e, this.base) < 0) return;
    if (this.base) this.text.cover(this.base.id); this.base = e;
  }
  /** The letters of a value written as a whole are needed as soon as somebody types among them. */
  bring(id) {
    const e = this.wholes.get(id); if (!e || this.there.has(id)) return; this.there.add(id); const v = e.v[this.id][this.f];
    if (v) this.text.apply({ add: [['', 0, 0, v]], cut: [] }, e); if (e !== this.base) this.text.cover(id);
  }
  type(e, edit) {
    this.all.add(e); this.open.push(e); if (edit.undo) return this.text.apply(edit, e); const lost = (id) => { const x = this.state.log.get(id); return x && (x.bare || x.void); };
    for (const r of [...edit.add, ...edit.cut]) this.bring(r[0]);
    // The letters beside which this was typed may have been erased for good since. What was typed is still here, so it goes to the front.
    const add = edit.add.map((r) => (r[0] && lost(r[0]) ? ['', 0, 0, r[3]] : r)), cut = edit.cut.filter((r) => !lost(r[0])); if (add.length || cut.length) this.text.apply({ add, cut }, e);
    else this.text.empty(e);
  }
  /** Ready to be read, or typed in. */
  now() { if (this.base) this.bring(this.base.id); return this.text; }
}

export class State {
  /** `log` finds a change by its name: needed to tell whether one write knew of another.
   * @param {Map<string, Entry>} log @param {import('./who.mjs').Who | null} [who] */
  constructor(log, who = null) { this.log = log; this.who = who; this.records = new Map(); this.sorts = new Map(); this.heads = new Set(); }
  /** Everyone who ever came in, as things stand now. */
  get people() { return this.who?.people ?? new Map(); }

  /** Takes in one change whose own past is already here. Returns the records it touched.
   * @param {Entry} e */
  apply(e) {
    for (const a of e.after) this.heads.delete(a);
    const all = !this.heads.size; // no concurrent head remains, even if a parent was listed twice
    this.heads.add(e.id);
    if (e.do !== 'set' || e.void || e.bare) return []; // others decide who is in, or are of a kind this version does not know; one that does not count, or was erased, does nothing
    const touched = [];
    for (const [id, fields] of Object.entries(e.v)) { this.put(e, id, fields, all, touched.length); touched.push(id); }
    return touched;
  }

  /** The latest write of a field wins. One that did not know of another is kept beside it, so when two people change one
   * thing at the same moment neither's work is lost. */
  put(e, id, fields, all, nth = 0) {
    let r = this.records.get(id);
    if (!r) { this.records.set(id, r = { id, fields: new Map(), born: e, nth, last: e }); const kind = kindOf(id), all = this.sorts.get(kind); if (all) all.push(r); else this.sorts.set(kind, [r]); }
    if (later(e, r.born) < 0) Object.assign(r, { born: e, nth }); // nth: its place among those that came into being with it
    if (later(e, r.last) > 0) r.last = e;
    let i = 0;
    for (const [f, v] of Object.entries(fields)) {
      const edit = typedIn(v); if (edit && !Text.fits(edit)) continue; // nobody can have typed that
      const now = r.fields.get(f), first = now && later(now.first.e, e) <= 0 ? now.first : { e, i }; i++;
      const live = all ? [] : (now ?? []).filter((w) => !this.follows(e, w.e));
      live.push({ v, e });
      if (live.length > 1) live.sort((a, b) => later(b.e, a.e));
      live.first = first; live.wrote = now?.wrote ?? null; live.typed = now?.typed ?? null; r.fields.set(f, live);
      if (edit) (live.typed ??= new Typed(this, id, f, live.wrote ?? [])).type(e, edit);
      else if (typeof v === 'string') { if (live.typed) live.typed.whole(e, all); else (live.wrote ??= []).push(e); }
    }
  }

  /** Whether change `e` was made knowing of `old`. */
  follows(e, old) {
    const todo = [...e.after], seen = new Set();
    while (todo.length) {
      const id = todo.pop();
      if (id === old.id) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      const x = this.log.get(id);
      if (x && x.t > old.t) todo.push(...x.after);
    }
    return false;
  }

  /** Whether there was such a record, and it was removed. */
  removed(id) { return this.records.get(id)?.fields.get('$gone')?.[0].v === true; }
  /** A record as plain values, or null when there is none (or it was removed). */
  get(id) {
    const r = this.records.get(id);
    if (!r || this.removed(id)) return null;
    return this.plain(r);
  }
  plain(r) {
    const out = Object.create(null);
    out.id = r.id;
    const fields = [...r.fields].sort(([, a], [, b]) => later(a.first.e, b.first.e) || a.first.i - b.first.i); // in the order they were first written, the same on every copy
    for (const [f, live] of fields) if (f !== 'id' && f[0] !== '$' && live[0].v !== null) out[f] = this.shown(live);
    out.$by = r.born.by; out.$at = r.born.at; out.$edited = r.last.at;
    return out;
  }
  shown(live) { return live.typed && (typeof live[0].v === 'string' || typedIn(live[0].v)) ? live.typed.now().toString() : live[0].v; }
  /** What a field holds now, or null. */
  value(id, f) { const live = this.records.get(id)?.fields.get(f); return live ? this.shown(live) : null; }
  /** The text of a field, for typing into. */
  text(id, f) { const live = this.records.get(id)?.fields.get(f); return (live?.typed ?? new Typed(this, id, f, live?.wrote ?? [])).now(); }
  /** A change as it is best written: a whole new text for a field that people type in becomes only what is different about it, and so
   * leaves alone what others are typing there right now. */
  shape(v) {
    const out = {};
    for (const [id, fields] of Object.entries(v)) { out[id] = {}; for (const [f, x] of Object.entries(fields)) { const live = this.records.get(id)?.fields.get(f), edit = typeof x === 'string' && live?.typed ? live.typed.now().edit(x) : null; out[id][f] = edit ? { $text: edit } : x; } }
    return out;
  }
  /** All that was ever written of a kind, with what was removed, as it is kept here. */
  ever(kind) { return this.sorts.get(kind) ?? []; }
  /** Every record of a kind, oldest first. */
  list(kind, last = Infinity) {
    const rows = this.ever(kind).filter((r) => r.fields.get('$gone')?.[0].v !== true).sort((a, b) => later(a.born, b.born) || a.nth - b.nth);
    return (last < rows.length ? rows.slice(rows.length - last) : rows).map((r) => this.plain(r));
  }
  kinds() {
    const out = new Map();
    for (const [kind, all] of this.sorts) { let n = 0; for (const r of all) if (r.fields.get('$gone')?.[0].v !== true) n++; if (n) out.set(kind, n); }
    return out;
  }
  /** The other values people gave a field without knowing of the one shown: [{v, by, at}]. */
  others(id, field) {
    const all = this.records.get(id)?.fields.get(field); if (!all) return []; const now = this.shown(all), live = all.slice(1).filter((w) => !typedIn(w.v) && w.e !== all.typed?.base);
    const tool = field === 'code' && kindOf(id) === '_piece';
    const matches = (w, v, e) => same(w.v, v) && (!tool || samePins(w.e.v[id].libs, e.v[id].libs));
    return live.filter((w, i) => !matches(w, now, all[0].e) && !live.slice(0, i).some((x) => matches(w, x.v, x.e))).map((w) => ({ v: w.v, by: w.e.by, at: w.e.at, change: w.e.id }));
  }
}
