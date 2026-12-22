// The shared history: every change is signed by its author, names the changes it follows, and is sealed with the
// workspace's key. A copy trusts nothing it is told; it checks each change by itself, so any copy can refill any other.
import { b64, toBytes, toText, unb64 } from './bytes.mjs';
import { open, seal, sha256, sign, verify } from './crypto.mjs';
import { mayJoin } from './invite.mjs';
import { State, later } from './state.mjs';

/** The most characters one sealed change may have. */
export const MOST = 6_000_000;
const isText = (x) => typeof x === 'string', isThing = (x) => x !== null && typeof x === 'object' && !Array.isArray(x), nobody = new Set();

/** Shaped like a change? One malformed change must never stop a copy, for nobody can take it out of the history again. */
function fits(o) {
  if (!isThing(o) || !isText(o.by) || !Number.isSafeInteger(o.t) || !Array.isArray(o.after) || !o.after.every(isText) || !isText(o.do)) return false;
  if (o.do === 'set') return isThing(o.v) && Object.values(o.v).every(isThing);
  if (o.do === 'join') return isThing(o.v) && isText(o.v.name);
  return true;
}

export class History {
  constructor({ address, key, root }) {
    Object.assign(this, { address, key, root, log: new Map(), refused: [], waiting: new Map(), held: new Map() });
    this.state = new State(this.log);
  }
  get heads() { return [...this.state.heads]; }

  /** Signs and seals. `what` keeps a live message from ever passing as a change. */
  async wrap(seed, what, body) {
    return b64(await seal(this.key, toBytes(JSON.stringify([body, b64(await sign(unb64(seed), this.said(what, body)))]))));
  }
  said(what, body) { return toBytes(`${this.address}\n${what}\n${body}`); }
  /** Opens and checks. The name of a change is the hash of what was signed, so a second envelope around it adds nothing. */
  async unwrap(s, what, checked = false) {
    if (!isText(s) || s.length > MOST) throw Error('too large');
    let body, sig, o;
    try { [body, sig] = JSON.parse(toText(await open(this.key, unb64(s)))); o = JSON.parse(body); } catch { throw Error('cannot open'); }
    if (!isThing(o) || !isText(o.by) || !isText(sig)) throw Error('malformed');
    const said = this.said(what, body);
    let good = checked;
    if (!good) try { good = await verify(unb64(o.by), unb64(sig), said); } catch { /* not even a key */ }
    if (!good) throw Error('bad signature');
    return { o, id: b64(await sha256(said)) };
  }

  /** Opens sealed changes side by side: the slow part, and it needs no order. `checked` when this machine checked them before it saved them. */
  async read(list, checked = false) {
    const out = await Promise.all(list.map(async (s) => {
      try {
        const { o, id } = await this.unwrap(s, 'change', checked);
        if (!fits(o)) throw Error('malformed');
        return { id, s, by: o.by, t: o.t, at: Number.isSafeInteger(o.at) ? o.at : 0, after: o.after, do: o.do, v: o.v, why: isText(o.why) ? o.why.slice(0, 300) : '' };
      } catch (e) { this.refuse(e.message); return null; }
    }));
    return out.filter(Boolean);
  }
  refuse(why) { this.refused.push(why); if (this.refused.length > 200) this.refused.shift(); }

  /** Lets in every change whose past is here, and then those that waited for it. Returns what came in, in order. One call at a time. */
  async take(entries) {
    const came = [], todo = entries.length > 1 ? [...entries].sort((a, b) => b.t - a.t) : [...entries];
    while (todo.length) {
      const e = todo.pop();
      if (this.log.has(e.id)) continue;
      const missing = e.after.find((a) => !this.log.has(a));
      if (missing) {
        if (!this.held.has(e.id)) { this.held.set(e.id, e); if (!this.waiting.has(missing)) this.waiting.set(missing, []); this.waiting.get(missing).push(e.id); }
        continue;
      }
      if (!(await this.admit(e))) continue;
      this.log.set(e.id, e);
      e.touched = this.state.apply(e);
      came.push(e);
      for (const id of this.waiting.get(e.id) ?? []) { todo.push(this.held.get(id)); this.held.delete(id); }
      this.waiting.delete(e.id);
    }
    return came;
  }

  /** Who was a member is judged from this change's own past, never from what this copy has happened to see: otherwise copies would disagree. */
  async admit(e) {
    const past = e.after.map((a) => this.log.get(a));
    if (e.t !== 1 + past.reduce((m, p) => Math.max(m, p.t), 0)) { this.refuse('wrong counter'); return false; }
    let who = past[0]?.who ?? nobody;
    for (const p of past) if (p.who !== who && ![...p.who].every((x) => who.has(x))) who = new Set([...who, ...p.who]);
    if (e.do === 'join' && !who.has(e.by)) {
      const now = who;
      if (!(await mayJoin(this.root, e.by, e.v, (x) => now.has(x)))) { this.refuse('not invited'); return false; }
      who = new Set([...now, e.by]);
      // Who a machine belongs to is part of the proof, not something it may claim later.
      if (e.v.machine) e.v = { ...e.v, from: e.v.from ?? this.root };
    }
    if (!who.has(e.by)) { this.refuse('not a member'); return false; }
    e.who = who;
    return true;
  }

  /** Writes a change that follows everything here. */
  async write(me, what, v, why = '') {
    const after = this.heads, t = 1 + after.reduce((m, h) => Math.max(m, this.log.get(h).t), 0);
    const body = JSON.stringify({ by: me.pub, t, at: Date.now(), after, do: what, v, ...(why && { why }) });
    return this.take(await this.read([await this.wrap(me.seed, 'change', body)], true));
  }

  /** What someone whose newest changes are `heads` does not have. The log keeps the order changes came in, so each one goes after those it follows. */
  missing(heads) {
    const theirs = new Set(), todo = heads.filter((h) => this.log.has(h)), out = [];
    while (todo.length) { const id = todo.pop(); if (!theirs.has(id)) { theirs.add(id); todo.push(...this.log.get(id).after); } }
    for (const e of this.log.values()) if (!theirs.has(e.id)) out.push(e);
    return out;
  }

  /** All changes in the order every copy agrees on, for looking back. */
  order() { return [...this.log.values()].sort(later); }
  /** The state as it was after the first `n` of them. */
  past(n, order = this.order()) { const s = new State(this.log); for (const e of order.slice(0, n)) s.apply(e); return s; }
}
