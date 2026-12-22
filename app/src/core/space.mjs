// A workspace as one member has it: the shared history, the copy on this machine's own disk, and the links to other copies.
// Links come and go (tabs, direct connections, machines that hold a copy). The space works with any of them, or none.
import { b64, toBytes, unb64 } from './bytes.mjs';
import { random, sha256 } from './crypto.mjs';
import { History } from './history.mjs';
import { doorOf, joinWith, readLink } from './invite.mjs';

export const memory = (saved = []) => ({ saved, load: async () => saved, add: async (list) => { saved.push(...list.map((e) => e.s)); }, at: {}, async cursors() { return this.at; }, async setCursor(log, n) { this.at[log] = n; } });
const NEWEST = new Set(['here', 'cursor', 'on']); // of these only the last one counts
export const shortId = (n = 9) => b64(random(n)).replace(/[-_]/g, 'x');
const CHUNK = 200_000; // characters in one message between copies
const network = (link) => link.kind !== 'tab';
/** How much one sealed change takes up, roughly, before it is sealed. */
const weight = (x) => toBytes(JSON.stringify(JSON.stringify(x))).length, ROOM = 4_300_000;

export class Space {
  /** Opens the copy on this machine at once. Nothing waits for a network. */
  static async open({ link, me, store = memory(), offers = null, sid = shortId() }) {
    const l = typeof link === 'string' ? readLink(link) : link, door = await doorOf(l.key), it = new Space();
    Object.assign(it, { cursors: { ...(await store.cursors()) } }); // read before the changes are, so it never claims more than this copy knows
    Object.assign(it, { link: l, me, store, offers, sid, door, own: new Set(), stands: new Map(), address: door.address, history: new History({ address: door.address, key: l.key, root: l.root }),
      links: new Set(), sessions: new Map(), early: new Map(), coming: new Set(), heard: new Map(), hearing: Promise.resolve(), said: Promise.resolve(), hears: new Map(), done: [], undone: [], n: Date.now() * 1000, line: Promise.resolve(), seen: new Set(), pulling: null, unsaved: [] });
    const mine = await it.history.take(await it.history.read(await store.load(), true));
    for (const e of mine) it.seen.add(e.s.slice(0, 16));
    it.beat = setInterval(() => it.here(), 20_000); it.beat.unref?.();
    return it;
  }
  get state() { return this.history.state; }
  get people() { return this.state.people; }
  get member() { return this.people.has(this.me.pub); }

  // --- events
  on(what, run) { if (!this.hears.has(what)) this.hears.set(what, new Set()); this.hears.get(what).add(run); return () => this.hears.get(what).delete(run); }
  tell(what, ...args) { for (const run of [...(this.hears.get(what) ?? [])]) try { run(...args); } catch (e) { console.error(e); } }

  // --- writing
  /** Comes in as a member: the first time with the link's proof, later just to change name or colour. */
  async join() {
    const p = this.people.get(this.me.pub);
    if (p && p.name === this.me.name && p.color === (this.me.color ?? null)) return;
    await this.write('join', { name: this.me.name, ...(this.me.color && { color: this.me.color }), ...(p ? {} : await joinWith(this.link, this.me)) });
    this.here();
  }
  /** Changes records: { 'task:1': { title: 'x' }, ... }. One call is one change, whole or not at all. */
  set(v, why = '', undoable = true) {
    return this.next(async () => {
      v = this.revive(v); const back = this.now(v), before = this.origins(back), [e] = await this.put('set', v, why);
      if (!e) throw Error(this.history.refused.at(-1) === 'too large' ? 'That is too much for one change.' : 'This canvas has not let you in yet.');
      if (!undoable) return e.id;
      const needs = Object.fromEntries(Object.entries(back).map(([id, fields]) => [id, Object.fromEntries(Object.keys(fields).map((f) => [f, f in v[id] ? e.id : before[id][f]]))]));
      this.done.push({ v: back, why, t: e.t, needs, gives: before }); if (this.done.length > 500) this.done.shift(); this.undone.length = 0;
      return e.id;
    });
  }
  /** Writing to a record that is known here to be removed brings it back. One that somebody removed in the meantime, unknown here, stays removed. */
  revive(v) { return Object.fromEntries(Object.entries(v).map(([id, fields]) => [id, this.state.records.get(id)?.fields.get('$gone')?.[0].v === true && !('$gone' in fields) ? { ...fields, $gone: false } : fields])); }
  /** What these fields hold now, as a change that would put them back. Asked in line, so of two quick changes the second knows the first. */
  now(v) {
    const out = {};
    for (const [id, fields] of Object.entries(v)) {
      const r = this.state.records.get(id);
      out[id] = Object.fromEntries(Object.keys(fields).map((f) => [f, r?.fields.get(f)?.[0].v ?? (f === '$gone' ? false : null)]));
      if (!r) out[id].$gone = true;
    }
    return out;
  }

  // --- taking back. The history only ever grows: an undo is a new change that writes the old values again.
  undo() { return this.step(this.done, this.undone, 'Undo'); }
  redo() { return this.step(this.undone, this.done, 'Redo'); }
  step(from, to, word) {
    return this.next(async () => {
      const last = from.at(-1); if (!last) return null;
      const v = this.still(last), pick = (o) => Object.fromEntries(Object.entries(v).map(([id, fields]) => [id, Object.fromEntries(Object.keys(fields).map((f) => [f, o[id][f]]))]));
      if (!Object.keys(v).length) { from.pop(); this.tell('note', `Someone has changed that since, so it stays as it is${last.why ? `: ${last.why}` : '.'}`); return null; }
      const back = this.now(v); let t = 0;
      for (const part of this.split(v)) {
        const [e] = await this.put('set', part, `${word}: ${last.why || 'a change'}`); if (!e) throw Error('This could not be taken back.');
        t ||= e.t; for (const [id, fields] of Object.entries(part)) for (const f of Object.keys(fields)) this.stands.set(`${e.id}|${id}|${f}`, last.gives[id][f]);
      }
      from.pop(); to.push({ v: back, why: last.why, t, needs: pick(last.gives), gives: pick(last.needs) }); return last;
    });
  }
  /** Which change a value comes from. One that an undo wrote again still counts as the change that first wrote it. */
  origin(change, id, f) { const k = `${change}|${id}|${f}`; return this.stands.has(k) ? this.stands.get(k) : change; }
  origins(v) { return Object.fromEntries(Object.entries(v).map(([id, fields]) => [id, Object.fromEntries(Object.keys(fields).map((f) => { const w = this.state.records.get(id)?.fields.get(f)?.[0]; return [f, w ? this.origin(w.e.id, id, f) : null]; }))])); }
  /** The part of a step that is still ours to take back. What somebody else has written since stays as they left it, and so does a record they work in. */
  still(step) {
    const v = {};
    for (const [id, fields] of Object.entries(step.v)) {
      const all = this.state.records.get(id)?.fields ?? new Map();
      if (fields.$gone === true && [...all.values()].some((live) => live.some((w) => !this.own.has(w.e.id) && w.e.t >= step.t))) continue;
      const ours = Object.entries(fields).filter(([f]) => (all.get(f) ?? []).every((w) => this.origin(w.e.id, id, f) === step.needs[id][f])); if (ours.length) v[id] = Object.fromEntries(ours);
    }
    return v;
  }
  /** Old values that came in one by one may be too much to go back in one change. */
  split(v) {
    if (weight(v) < ROOM) return [v]; const parts = [{}]; let size = 0;
    for (const [id, fields] of Object.entries(v)) for (const [f, x] of Object.entries(fields)) { const n = weight({ [id]: { [f]: x } }); if (size && size + n > ROOM) { parts.push({}); size = 0; } (parts.at(-1)[id] ??= {})[f] = x; size += n; }
    return parts;
  }
  write(what, v, why) { return this.next(() => this.put(what, v, why)); }
  async put(what, v, why) { const out = await this.history.write(this.me, what, v, why); for (const e of out) this.own.add(e.id); return this.came(out, null); } // known as ours before anyone hears of it

  /** One thing at a time: changes go into the history in a single line. */
  next(run) { const p = this.line.then(run); this.line = p.catch(() => {}); return p; }

  // --- changes coming in
  receive(list, from) {
    const fresh = list.filter((s) => typeof s === 'string' && !this.seen.has(s.slice(0, 16))); if (!fresh.length) return Promise.resolve();
    const done = this.history.read(fresh).then((read) => this.next(async () => this.came(await this.history.take(read), from, new Set(fresh)))); this.coming.add(done); return done.finally(() => this.coming.delete(done));
  }
  /** What to do with changes that are now part of the history: keep them, pass them on, say so. `given`: what `from` has sent, and so has
   * already. Others may have come out of waiting only now, and those it may lack. */
  async came(entries, from, given = null) {
    if (!entries.length) return entries;
    for (const e of entries) this.seen.add(e.s.slice(0, 16));
    this.unsaved.push(...entries); await this.save();
    const list = entries.map((e) => e.s), rest = given ? list.filter((s) => !given.has(s)) : [];
    for (const l of this.links) if (l !== from) l.changes(list); else if (rest.length) l.changes(rest);
    const touched = new Set(entries.flatMap((e) => e.touched));
    if (touched.size) this.tell('change', touched, entries);
    if (entries.some((e) => e.do === 'join')) {
      for (const [sid, [o, link]] of this.early) if (this.people.has(o.by)) { this.early.delete(sid); this.met(o, link); }
      this.tell('people'); if (from) this.here();
    }
    return entries;
  }

  /** Puts on this computer's disk whatever is not there yet. If it refuses, everything waits together and is tried again: a later
   * change is never kept without the ones it builds on. */
  async save() {
    if (!this.unsaved.length) return;
    try { await this.store.add(this.unsaved); this.unsaved = []; this.full = false; }
    catch (e) { if (!this.full) this.tell('trouble', `This computer could not save the latest changes: ${e?.message ?? e}. It keeps trying.`); this.full = true; clearTimeout(this.later); this.later = setTimeout(() => this.next(() => this.save()), 5000); this.later.unref?.(); }
  }

  /** How far we have read a machine's log. Each copy goes by its own: another tab may have read further than this one knows. */
  async setCursor(log, n) { this.cursors[log] = n; await this.store.setCursor(log, n); }

  // --- links to other copies. A link has: kind, send(message), changes(list), close(). What it hears comes to arrive().
  attach(link) { this.links.add(link); this.tell('links'); return link; }
  detach(link) {
    if (!this.links.delete(link)) return;
    if (this.pulling === link) { this.pulling = null; this.pull(); }
    if (link.peer) { const s = this.sessions.get(link.peer); if (s && ![...this.links].some((l) => l.peer === link.peer)) this.gone(link.peer); }
    this.tell('links');
  }
  hello(link) { link.send({ hi: { sid: this.sid, heads: this.history.heads } }); }
  /** A message from another copy that has the key. Anything unexpected is ignored. */
  arrive(link, m) {
    if (m === null || typeof m !== 'object') return;
    if (m.hi && Array.isArray(m.hi.heads)) { link.theirs = m.hi.heads.filter((h) => typeof h === 'string').slice(0, 5000); this.here(); this.pull(); }
    if (Array.isArray(m.want)) this.give(link, m.want.filter((h) => typeof h === 'string'));
    if (Array.isArray(m.has)) this.receive(m.has, link).then(() => { if (m.end && this.pulling === link) { this.pulling = null; link.theirs = null; this.pull(); } else if (this.history.held.size && !this.pulling) { link.theirs = ['?']; this.pull(); } });
    if (typeof m.say === 'string') this.hear(m, link);
  }
  give(link, heads) {
    let part = [], size = 0;
    for (const e of this.history.missing(heads)) { part.push(e.s); if ((size += e.s.length) > CHUNK) { link.send({ has: part }); part = []; size = 0; } }
    link.send({ has: part, end: true });
  }
  /** Asks one copy at a time for what is missing here, so five friends do not each send everything. */
  pull() {
    if (this.pulling) return;
    for (const l of this.links) if (l.theirs?.some((h) => !this.history.log.has(h))) {
      this.pulling = l; l.send({ want: this.history.heads });
      const wait = setTimeout(() => { if (this.pulling === l) { this.pulling = null; l.theirs = null; this.pull(); } }, 15_000); wait.unref?.();
      return;
    }
  }

  // --- live messages: sealed and signed like changes, but never kept (who is here, pointers, words as they are thought)
  async say(topic, d = null, to = null) {
    const n = ++this.n, sealing = this.history.wrap(this.me.seed, 'say', JSON.stringify({ by: this.me.pub, sid: this.sid, n, topic, ...(to && { to }), d })), before = this.said;
    const mine = (async () => { await before; this.pass({ say: await sealing, sid: this.sid, n, ...(to && { to }) }, () => true); })(); this.said = mine.catch(() => {}); return mine; // sealed side by side, sent in the order they were said
  }
  pass(m, may) {
    const links = [...this.links].filter(may), straight = m.to && links.find((l) => l.peer === m.to);
    if (straight) return straight.send(m);
    const reached = new Set(links.filter((l) => l.peer).map((l) => l.peer));
    for (const l of links) if (l.peer || m.to || [...this.sessions.keys()].some((sid) => !reached.has(sid)) || !this.sessions.size) l.send(m);
  }
  /** Opened side by side, but heard in the order they came, and each only once: the same words may come over several links, and overtake each other. */
  hear(m, from) {
    if (typeof m.sid !== 'string' || !Number.isSafeInteger(m.n) || m.sid === this.sid || !this.unheard(m)) return;
    const opened = this.history.unwrap(m.say, 'say').catch(() => null); this.hearing = this.hearing.then(async () => { const r = await opened; if (r) this.heed(r.o, m, from); });
  }
  unheard({ sid, n }) { const h = this.heard.get(sid); return !h || (n > h.top - 500 && !h.seen.has(n)); }
  heed(o, m, from) {
    if (o.sid !== m.sid || o.n !== m.n || (o.to ?? null) !== (m.to ?? null) || !this.unheard(o)) return;
    let h = this.heard.get(o.sid); if (!h) this.heard.set(o.sid, h = { top: 0, seen: new Set(), last: {} }); h.seen.add(o.n); h.top = Math.max(h.top, o.n); if (h.seen.size > 1000) for (const n of h.seen) if (n <= h.top - 500) h.seen.delete(n);
    // One browser's tabs and the outside world reach each other through whoever is connected to both. A machine does the same for all its links.
    if (o.to !== this.sid) this.pass(m, (l) => l !== from && (this.bridge || network(l) !== network(from)));
    if (o.to && o.to !== this.sid) return; if (NEWEST.has(o.topic)) { if (o.n < (h.last[o.topic] ?? 0)) return; h.last[o.topic] = o.n; }
    if (!this.people.has(o.by)) { if (o.topic === 'here' && this.early.size < 100) this.early.set(o.sid, [o, from]); return; } // live words travel faster than changes: someone new may be heard before their arrival is known
    if (o.topic === 'here') this.met(o, from);
    else if (o.topic === 'bye') this.gone(o.sid);
    else this.tell('say:' + o.topic, o.d, { by: o.by, sid: o.sid });
  }
  /** Tells the others that this session is here, and what its machine offers. `ask`: and that it would like to hear the same from them. */
  here(ask = false) {
    if (!this.member || !this.links.size) return;
    this.say('here', { offers: this.offers, ...(ask && { ask: true }) }).catch(() => {});
    const old = Date.now() - 150_000; for (const [sid, s] of [...this.sessions]) if (s.seen < old) this.gone(sid); // left without a word
  }
  met(o, link) {
    const now = this.sessions.get(o.sid), offers = o.d?.offers ?? null, news = !now || JSON.stringify(now.offers) !== JSON.stringify(offers);
    this.sessions.set(o.sid, { sid: o.sid, by: o.by, offers, seen: Date.now(), kind: link.kind });
    if (!now || o.d?.ask === true) this.here();
    if (!now) this.tell('met', o.sid);
    if (news) this.tell('people');
  }
  gone(sid) { if (this.sessions.delete(sid)) { this.tell('left', sid); this.tell('people'); } }

  /** Everyone who has ever come in, newest state: who they are, and whether they are here now. */
  everyone() {
    const here = new Map([[this.me.pub, [this.sid]]]);
    for (const s of this.sessions.values()) here.set(s.by, [...(here.get(s.by) ?? []), s.sid]);
    return [...this.people.values()].map((p) => ({ pub: p.pub, name: p.name, color: p.color, machine: p.machine, owner: p.owner, me: p.pub === this.me.pub, here: here.has(p.pub), sids: here.get(p.pub) ?? [] }));
  }
  /** The short name of a sealed change, by which a machine without the key lists what it has. */
  async mark(e) { return (e.mark ??= b64(await sha256(toBytes(e.s))).slice(0, 12)); }

  async close() {
    clearInterval(this.beat); await Promise.allSettled([...this.coming]); await this.next(() => this.save()); clearTimeout(this.later);
    if (this.links.size) await this.say('bye').catch(() => {});
    for (const l of [...this.links]) l.close();
  }
}
export { unb64 };
