// What a history adds up to. Every copy that has the same changes gets the same state, whatever order they came in.

/** The order all copies agree on: later in the history wins; a tie goes by author, then by the change's own name. */
export const later = (a, b) => a.t - b.t || (a.by < b.by ? -1 : a.by > b.by ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
export const kindOf = (id) => id.slice(0, id.indexOf(':') < 0 ? id.length : id.indexOf(':'));
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

export class State {
  /** `log` finds a change by its name: needed to tell whether one write knew of another. */
  constructor(log) { this.log = log; this.records = new Map(); this.people = new Map(); this.heads = new Set(); }

  /** Takes in one change whose own past is already here. Returns the records it touched. */
  apply(e) {
    const all = e.after.length === this.heads.size && e.after.every((h) => this.heads.has(h)); // it knew of everything here
    for (const a of e.after) this.heads.delete(a);
    this.heads.add(e.id);
    if (e.do === 'join') {
      // Name and colour come from the newest; whose machine it is, from the first (its proof). Never from the order they came in.
      const now = this.people.get(e.by), first = now && later(now.first, e) < 0 ? now.first : e, last = now && later(now.last, e) > 0 ? now.last : e;
      this.people.set(e.by, { pub: e.by, first, last, name: last.v.name.slice(0, 60), color: typeof last.v.color === 'string' ? last.v.color.slice(0, 30) : null,
        machine: first.v.machine === true, owner: first.v.machine === true ? (first.v.from ?? null) : null });
      return [];
    }
    if (e.do !== 'set') return []; // a kind this version does not know: kept and passed on, so a newer version loses nothing
    const touched = [];
    for (const [id, fields] of Object.entries(e.v)) { this.put(e, id, fields, all, touched.length); touched.push(id); }
    return touched;
  }

  /** The latest write of a field wins. One that did not know of another is kept beside it, so when two people change one
   * thing at the same moment neither's work is lost. */
  put(e, id, fields, all, nth = 0) {
    let r = this.records.get(id);
    if (!r) this.records.set(id, r = { id, fields: new Map(), born: e, nth, last: e });
    if (later(e, r.born) < 0) Object.assign(r, { born: e, nth }); // nth: its place among those that came into being with it
    if (later(e, r.last) > 0) r.last = e;
    let i = 0;
    for (const [f, v] of Object.entries(fields)) {
      const now = r.fields.get(f), first = now && later(now.first.e, e) <= 0 ? now.first : { e, i }; i++;
      const live = all ? [] : (now ?? []).filter((w) => !this.follows(e, w.e));
      live.push({ v, e });
      if (live.length > 1) live.sort((a, b) => later(b.e, a.e));
      live.first = first; r.fields.set(f, live);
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

  /** A record as plain values, or null when there is none (or it was removed). */
  get(id) {
    const r = this.records.get(id);
    if (!r || r.fields.get('$gone')?.[0].v === true) return null;
    return this.plain(r);
  }
  plain(r) {
    const out = Object.create(null);
    out.id = r.id;
    const fields = [...r.fields].sort(([, a], [, b]) => later(a.first.e, b.first.e) || a.first.i - b.first.i); // in the order they were first written, the same on every copy
    for (const [f, live] of fields) if (f !== 'id' && f[0] !== '$' && live[0].v !== null) out[f] = live[0].v;
    out.$by = r.born.by; out.$at = r.born.at; out.$edited = r.last.at;
    return out;
  }
  /** Every record of a kind, oldest first. */
  list(kind) {
    const out = [];
    for (const [id, r] of this.records) if (kindOf(id) === kind && r.fields.get('$gone')?.[0].v !== true) out.push(r);
    return out.sort((a, b) => later(a.born, b.born) || a.nth - b.nth).map((r) => this.plain(r));
  }
  kinds() {
    const out = new Map();
    for (const [id, r] of this.records) if (r.fields.get('$gone')?.[0].v !== true) out.set(kindOf(id), (out.get(kindOf(id)) ?? 0) + 1);
    return out;
  }
  /** The other values people gave a field without knowing of the one shown: [{v, by, at}]. */
  others(id, field) {
    const live = this.records.get(id)?.fields.get(field) ?? [];
    return live.slice(1).filter((w, i) => !same(w.v, live[0].v) && !live.slice(1, i + 1).some((x) => same(x.v, w.v))).map((w) => ({ v: w.v, by: w.e.by, at: w.e.at, change: w.e.id }));
  }
}
