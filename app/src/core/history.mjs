// @ts-check
// The shared history: every change is signed by its author, names the changes it follows, and is sealed with the canvas's key of the
// day. A copy trusts nothing it is told; it checks each change by itself, so any copy can refill any other.
import { b64, toBytes, toText, unb64 } from './bytes.mjs';
import { box, boxKey, open, random, seal, sha256, sign, unbox, verify } from './crypto.mjs';
import { TOO_DEEP, trim } from './deep.mjs';
import { addressOf, cardHolds, doorOf, emptied, firstLock, headOf, kidOf, makeCard, makeDrop, makeOrder, nextLock, parts, tag } from './door.mjs';
import { holdsInvite, inviteKey } from './invite.mjs';
import { pause } from './packs.mjs';
import { State, later } from './state.mjs';
import { ACTS, LEVEL, Who, needs } from './who.mjs';
/** @import { Entry } from '../../types/core' */

/** The most characters one sealed change may have. */
export const MOST = 6_000_000;
/** So many are opened in one go, and so many let in. Then others have their turn. */
const LOT = 250, STEP = 1500;
const isText = (x) => typeof x === 'string', isThing = (x) => x !== null && typeof x === 'object' && !Array.isArray(x), texts = (x) => Array.isArray(x) && x.every(isText), NOTHING = new Set();
const boxed = (v) => isText(v.kid) && isText(v.from) && isThing(v.boxes) && Object.values(v.boxes).every(isText);

/** Shaped like a change? One malformed change must never stop a copy, for nobody can take it out of the history again. */
function fits(o) {
  return isThing(o) && isText(o.by) && Number.isSafeInteger(o.t) && isText(o.do) && isText(o.p) &&
    Array.isArray(o.after) && o.after.every((id) => isText(id) && id.length > 0);
}
function contentFits(what, v) {
  if (!isThing(v)) return false;
  switch (what) {
    case 'set': return Object.values(v).every(isThing);
    case 'join': return isText(v.name) && isText(v.box);
    case 'invite': return isText(v.p) && isText(v.box) && ['viewer', 'guest', 'member'].includes(v.role);
    case 'turn': return boxed(v) && texts(v.past) && texts(v.out) && texts(v.cancel) && isThing(v.role) && Object.values(v.role).every((r) => Object.hasOwn(LEVEL, r) && r !== 'out');
    case 'give': return boxed(v);
    case 'erase': return texts(v.ids) && (v.parts === undefined || texts(v.parts));
    default: return true;
  }
}

export class History {
  /** me and the invites in the links: whose boxes this copy can open. `older`: links to the same canvas that this person had before.
   * @param {{ address: string, key: Uint8Array, me?: { pub: string, seed: string } | null, invite?: Uint8Array | null, older?: { key: Uint8Array, invite?: Uint8Array | null }[] }} options */
  constructor({ address, key, me = null, invite = null, older = [] }) {
    this.address = address; this.first = key; this.links = [{ key, invite }, ...older]; this.me = me;
    this.log = new Map(); this.refused = []; this.junk = new Set(); this.doors = new Map();
    this.waiting = new Map(); this.held = new Map(); this.keys = new Map(); this.locked = new Map(); this.knowers = new Map();
    this.opening = null; this.passes = [];
    /** @type {[string, string][]} */ this.mine = [];
    this.kid = null; this.door = null; this.behind = false; this.changed = [];
    this.freed = []; this.hollow = new Set(); // parts of erased files; changes that came without content but were not erased
    this.who = new Who((e, act) => this.before(e, act)); this.state = new State(this.log, this.who);
  }
  get heads() { return [...this.state.heads]; }
  get people() { return this.who.people; }
  /** Learns its own names and first key. Everything else waits for this, once. */
  ready() {
    return (this.opening ??= (async () => {
      this.kid = await this.learn(this.first); this.door = await doorOf(this.first);
      if (this.me) this.mine.push([this.me.pub, this.me.seed]);
      for (const l of this.links) { await this.learn(l.key); if (l.invite) { const pub = await inviteKey(l.invite); this.passes.push({ pub, seed: l.invite }); this.mine.push([pub, b64(l.invite)]); } }
    })());
  }
  async learn(key) { const kid = await kidOf(key); if (!this.keys.has(kid)) this.keys.set(kid, key); return kid; }
  /** @param {string | null} [s] */
  refuse(why, s = null) { this.refused.push(why); if (this.refused.length > 200) this.refused.shift(); if (isText(s) && s.length <= MOST && this.junk.size < 5000) this.junk.add(s); }

  // --- sealing and opening
  said(what, body) { return toBytes(`${this.address}\n${what}\n${body}`); }
  /** Signs and seals. `what` keeps a live message from ever passing as a change.
   * @param {string | null} [kid] */
  async wrap(seed, what, body, kid = null) {
    await this.ready(); kid ??= this.kid;
    return `${kid}.${b64(await seal(this.keys.get(kid), toBytes(JSON.stringify([body, b64(await sign(unb64(seed), this.said(what, body)))]))))}`;
  }
  /** Opens and checks. The name of a change is the hash of what was signed, so a second envelope around it adds nothing. */
  async unwrap(s, what, checked = false) {
    if (!isText(s) || s.length > MOST) throw Error('too large'); await this.ready();
    const [kid, head] = s.split('.', 2), key = this.keys.get(kid); if (!key) throw Error('no key'); let body, sig, o;
    try { [body, sig] = JSON.parse(toText(await open(key, unb64(head)))); o = JSON.parse(body); trim(o, body); } catch { throw Error('cannot open'); }
    if (!isThing(o) || !isText(o.by) || !isText(sig)) throw Error('malformed');
    const said = this.said(what, body); let good = checked;
    if (!good) try { good = await verify(unb64(o.by), unb64(sig), said); } catch { /* not even a key */ }
    if (!good) throw Error('bad signature');
    return { o, id: b64(await sha256(said)) };
  }
  async openOne(p, checked) {
    try {
      const { o, id } = await this.unwrap(p.s, 'change', checked); if (!fits(o)) throw Error('malformed');
      if (!checked && (o.c ?? '') !== (p.open && b64(await sha256(toBytes(p.open))))) throw Error('altered'); // what machines may read is signed too
      const e = { id, s: p.s, kid: p.kid, by: o.by, t: o.t, at: Number.isSafeInteger(o.at) ? o.at : 0, after: o.after, do: o.do, v: {}, why: '', bare: !p.body, card: p.card };
      if (e.bare) { if (o.do !== 'set') throw Error('empty'); return e; } // its content was erased; what it is and who signed it can still be checked
      const text = await open(this.keys.get(p.kid), unb64(p.body)).then(toText).catch(() => { throw Error('cannot open'); });
      if (!checked && b64(await sha256(toBytes(text))) !== o.p) throw Error('altered'); const c = JSON.parse(text); trim(c, text);
      if (!isThing(c) || !contentFits(o.do, c.v)) throw Error('malformed'); e.v = c.v; if (isText(c.why)) e.why = c.why.slice(0, 300); return e;
    } catch (x) { this.refuse(x.message, p.s); return null; }
  }
  /** Opens sealed changes side by side: the slow part, and it needs no order. `checked` when this machine checked them before it saved
   * them, `opened` what it still has of them from the last time (see packs.mjs). Keys come first: an older one is sealed under the newer, and a newer one waits in a box for each who may have it.
   * @param {string[]} list @param {boolean} [checked] @param {Map<string, Entry<string | null>> | null} [opened]
   * @returns {Promise<Entry[]>} */
  async read(list, checked = false, opened = null) {
    await this.ready(); const out = []; let left = [];
    for (const s of list) {
      if (!isText(s) || s.length > MOST) { this.refuse(isText(s) ? 'too large' : 'malformed', s); continue; }
      const had = opened?.get(tag(s));
      if (had) { had.s = s; out.push(/** @type {Entry} */ (had)); continue; } // a packed entry now has its wire string again
      const p = parts(s); if (!p) { this.refuse('malformed', s); continue; }
      if (p.open) try { const text = toText(unb64(p.open)); p.card = JSON.parse(text); trim(p.card, text); } catch { /* not for us */ } left.push(p);
    }
    for (;;) {
      while (await this.older(left)); // what a newer key opens
      for (const [kid, set] of [...this.locked]) if (this.keys.has(kid)) { this.locked.delete(kid); left.push(...set.values()); }
      const able = left.filter((p) => this.keys.has(p.kid)), keyed = able.filter((p) => p.open), now = new Set(keyed.length ? keyed : able); if (!now.size) break;
      left = left.filter((p) => !now.has(p)); const read = [], all = [...now]; for (let i = 0; i < all.length; i += LOT) { if (i) await pause(); for (const e of await Promise.all(all.slice(i, i + LOT).map((p) => this.openOne(p, checked && !p.waited)))) if (e) read.push(e); } for (const e of read) out.push(e);
      for (const e of read) if (e.do === 'turn' || e.do === 'give') for (const [name, seed] of this.mine) if (!this.keys.has(e.v.kid) && e.v.boxes[name]) { const key = await unbox(seed, e.v.from, e.v.boxes[name]); if (key && (await kidOf(key)) === e.v.kid) { this.keys.set(e.v.kid, key); this.learned = true; } }
    }
    for (const p of left) { p.waited = true; if (!this.locked.has(p.kid)) this.locked.set(p.kid, new Map()); this.locked.get(p.kid).set(p.head + p.body.slice(0, 16), p); } // sealed with a key we were not given, or not yet
    return out;
  }
  async older(list) {
    let more = false;
    for (const p of list) if (isThing(p.card?.back) && this.keys.has(p.card.kid)) for (const [kid, sealed] of Object.entries(p.card.back)) if (!this.keys.has(kid) && isText(sealed)) try { const key = await open(this.keys.get(p.card.kid), unb64(sealed)); if ((await kidOf(key)) === kid) { this.keys.set(kid, key); this.learned = more = true; } } catch { /* not a key */ }
    return more;
  }

  // --- letting changes in
  /** Lets in every change whose past is here, and then those that waited for it. Returns what came in, in order. One call at a time.
   * @param {Entry[]} entries @returns {Promise<Entry[]>} */
  async take(entries) {
    const start = this.log.size, first = start === 0, came = [], filled = [];
    const todo = entries.length > 1 ? [...entries].sort((a, b) => b.t - a.t) : [...entries];
    let n = 0; if (first && todo.length > STEP) await pause(); // when it is only being opened, nobody asks anything of it yet
    for (let e; (e = todo.pop()) !== undefined;) {
      if (first && ++n % STEP === 0) await pause();
      const old = this.log.get(e.id);
      if (old) {
        if (old.bare && !e.bare && !old.gone) {
          Object.assign(old, { s: e.s, v: e.v, why: e.why, bare: false, mark: null });
          this.hollow.delete(old.id);
          if (old.i < start) filled.push(old); // otherwise already in came, not yet applied or saved
        }
        continue;
      }
      const missing = e.after.find((a) => !this.log.has(a));
      if (missing) {
        const pending = this.held.get(e.id);
        if (!pending || (pending.bare && !e.bare)) this.held.set(e.id, e);
        if (!pending) { // a refill replaces the waiting change, not its place in line
          if (!this.waiting.has(missing)) this.waiting.set(missing, []);
          this.waiting.get(missing).push(e.id);
        }
        continue;
      }
      if (!(await this.admit(e))) continue;
      e.i = this.log.size; this.log.set(e.id, e); came.push(e); if (e.bare) this.hollow.add(e.id); if (ACTS.has(e.do)) this.who.note(e);
      for (const id of this.waiting.get(e.id) ?? []) { todo.push(this.held.get(id)); this.held.delete(id); }
      this.waiting.delete(e.id);
    }
    if (came.length || filled.length) await this.settle(came, filled, first); if (this.learned) { this.learned = false; await this.choose(); }
    return came;
  }

  /** Whether a change may stand in the history at all. Judged from its own past only, never from what this copy happens to have seen:
   * otherwise copies would disagree. Whether it then has any effect is another question; that is for Who. */
  async admit(e) {
    const past = e.after.map((a) => this.log.get(a)); let knows = past[0]?.knows ?? NOTHING;
    if (e.t !== 1 + past.reduce((m, p) => Math.max(m, p.t), 0)) { this.refuse('wrong counter', e.s); return false; }
    for (const p of past) if (p.knows !== knows && ![...p.knows].every((x) => knows.has(x))) knows = new Set([...knows, ...p.knows]);
    if (!past.length) { if (e.do !== 'join' || !isText(e.v.door) || (await addressOf(e.by, e.v.door)) !== this.address) { this.refuse('not how this canvas began', e.s); return false; } } // only one person can have started it
    else {
      const been = this.who.came(e.by, knows), via = e.do === 'join' && isText(e.v.via) ? this.log.get(e.v.via) : null;
      if (via ? via.do !== 'invite' || !knows.has(via.id) || !(await holdsInvite(this.address, via.v.p, e.by, e.v.proof)) : !been) { this.refuse(e.do === 'join' ? 'not invited' : 'not a member', e.s); return false; }
    }
    if (ACTS.has(e.do)) knows = new Set([...knows, e.id]); e.knows = knows; return true;
  }
  /** Whether change `e` is part of the past of `act`. */
  before(e, act) {
    if (!act.past) { const bits = (act.past = new Uint8Array((act.i >> 3) + 1)), todo = [...act.after]; while (todo.length) { const x = this.log.get(todo.pop()), b = 1 << (x.i & 7); if (bits[x.i >> 3] & b) continue; bits[x.i >> 3] |= b; todo.push(...x.after); } }
    return e.i < act.i && (act.past[e.i >> 3] & (1 << (e.i & 7))) !== 0;
  }
  /** Notes who has which key: whoever writes with it, and those it was handed to, by somebody who may do that. What is said without effect says nothing about who has a key. */
  knower(e) {
    const add = (kid, name) => { let s = this.knowers.get(kid); if (!s) this.knowers.set(kid, (s = new Set())); s.add(name); }; add(e.kid, e.by); if (!['invite', 'turn', 'give'].includes(e.do) || !this.who.counts(e)) return;
    if (e.do === 'invite') add(e.kid, e.v.p); else for (const name of [e.by, ...Object.keys(e.v.boxes)]) add(e.v.kid, name);
  }

  /** After changes came in: who is in now, what no longer counts, what is to be erased, and what it all adds up to. */
  async settle(came, filled = [], first = false) {
    const acts = came.filter((e) => ACTS.has(e.do)), hard = came.some((e) => e.do === 'turn' || e.do === 'leave' || e.do === 'erase') || filled.length > 0, touched = new Set(); this.changed = [];
    if (acts.length) { this.who.settle((id) => this.log.get(id)); await this.choose(); } if (first && came.length > STEP) await pause();
    if (hard) this.knowers.clear(); for (const e of hard ? this.log.values() : came) this.knower(e); // what counts may be another matter now
    let again = filled.length > 0; const fresh = new Set(came);
    for (const e of hard ? this.log.values() : came) { const off = !this.who.counts(e); if (!fresh.has(e) && !!e.void !== off && (e.do === 'set' || e.do === 'erase')) { again = true; for (const id of Object.keys(e.v)) touched.add(id); } e.void = off; }
    if (hard) for (const x of this.log.values()) if (x.do === 'erase' && !x.void && !x.done) { x.done = true; if (x.v.parts) this.freed.push(...x.v.parts); for (const id of x.v.ids) { const e = this.log.get(id); if (e && e.do === 'set' && this.before(e, x)) { if (!fresh.has(e)) { again = true; for (const k of Object.keys(e.v)) touched.add(k); } this.empty(e); } } }
    for (const e of filled) for (const id of Object.keys(e.v)) touched.add(id);
    if (again) { this.state = new State(this.log, this.who); for (const e of this.log.values()) e.touched = this.state.apply(e); } else { let n = 0; for (const e of came) { if (first && ++n % STEP === 0) await pause(); e.touched = this.state.apply(e); } }
    const one = came[0] ?? filled[0]; if (again && one) one.touched = [...new Set([...one.touched, ...touched])]; this.changed.push(...filled);
  }
  /** Drops the content of a change for good. What stays says who made it, when, and after what, so the rest can still be checked. */
  empty(e) { e.gone = true; this.hollow.delete(e.id); if (e.bare) return; Object.assign(e, { s: emptied(e.s), v: {}, why: '', bare: true, mark: null }); this.changed.push(e); }

  // --- which key is in use
  /** The key that new changes are sealed with: the one from the newest turn that counts and that nobody has turned further. */
  async choose() {
    const { start, turns, valid } = this.who; if (!start) return; const all = [{ kid: start.kid, e: start, past: [] }, ...[...valid].map((t) => ({ kid: t.v.kid, e: t, past: t.v.past }))], over = new Set(all.flatMap((x) => x.past)), ends = all.filter((x) => !over.has(x.kid)).sort((a, b) => later(a.e, b.e));
    const now = ends.filter((x) => this.keys.has(x.kid)).at(-1) ?? all.filter((x) => this.keys.has(x.kid)).sort((a, b) => later(a.e, b.e)).at(-1); this.behind = !ends.some((x) => this.keys.has(x.kid));
    const turned = new Set(turns.flatMap((t) => t.v.past)); this.ends = [start.kid, ...turns.map((t) => t.v.kid)].filter((k, i, a) => a.indexOf(k) === i && !turned.has(k));
    if (now && now.kid !== this.kid) { this.kid = now.kid; this.door = await doorOf(this.keys.get(now.kid)); }
  }
  /** Those who should have the key of the day: { name: box key }. */
  entitled() { return Object.fromEntries([...[...this.people.values()].filter((p) => p.role !== 'out').map((p) => [p.pub, p.box]), ...this.who.invites().map((i) => [i.v.p, i.v.box])]); }
  /** Those who should have it and, as far as this copy can tell, do not. */
  lacking() { const has = this.knowers.get(this.kid) ?? NOTHING; return Object.fromEntries(Object.entries(this.entitled()).filter(([name]) => !has.has(name))); }
  /** Whether an admin has to turn the lock once more: two did at the same moment, or someone has the key who should not. */
  loose() {
    if (!this.who.start || this.behind) return false; const has = this.knowers.get(this.kid) ?? NOTHING, may = this.entitled();
    if ([...this.people.values()].some((p) => p.agent && p.role !== 'out' && (this.people.get(p.by)?.role ?? 'out') === 'out')) return true; // its machine has gone
    return (this.ends?.length ?? 1) > 1 || [...this.people.keys(), ...this.who.waiting.keys()].some((pub) => has.has(pub) && !(pub in may)) || this.who.arrivals.some((i) => i.do === 'invite' && i.open && has.has(i.v.p) && !(i.v.p in may));
  }

  // --- writing
  /** Writes a change that follows everything here. `open`: the part that machines may read.
   * @param {object | null} [open] @param {string | null} [kid] */
  async write(me, what, v, why = '', open = null, kid = null) {
    return this.take(await this.prepare(me, what, v, why, open, kid));
  }
  /** Seal a change without applying it. A batch follows its own previous entry.
   * @param {object | null} open @param {string | null} kid @param {Entry} [previous] */
  async prepare(me, what, v, why, open, kid, previous) {
    await this.ready();
    const after = previous ? [previous.id] : this.heads;
    const t = 1 + (previous?.t ?? after.reduce((m, h) => Math.max(m, this.log.get(h).t), 0));
    const shut = open ? b64(toBytes(JSON.stringify(open))) : '';
    const text = JSON.stringify({ v, ...(why && { why }), x: b64(random(9)) }); if (trim(v, text, true)) throw Error(TOO_DEEP); // the grain of salt keeps anyone from guessing erased content by its hash
    const body = JSON.stringify({ by: me.pub, t, at: Date.now(), after, do: what, p: b64(await sha256(toBytes(text))), ...(shut && { c: b64(await sha256(toBytes(shut))) }) }), use = kid ?? this.kid;
    const s = `${await this.wrap(me.seed, 'change', body, use)}.${b64(await seal(this.keys.get(use), toBytes(text)))}${shut && '.' + shut}`;
    return this.read([s], true);
  }
  async start(me, v) {
    await this.ready();
    if (!this.door) throw Error('No door for this canvas');
    return this.write(me, 'join', { ...v, box: await boxKey(me.seed), door: this.door.pub });
  }

  /** The numbers of the next card, which every machine has to take. They follow from the cards of the turns that count, read as a machine reads them. Somebody who was taken out may still leave cards with
   * any numbers they like, and going by those, nobody could ever write one again that counts. But a machine that they have led astray a little is led back, as far as a card may skip. */
  async nextCard(me) {
    const { start, turns, valid } = this.who, list = [...turns].sort(later).filter((t) => isThing(t.card?.card)), follow = async (which) => { let lock = firstLock(start.by, start.v.door); for (const t of which) lock = (await nextLock(this.address, lock, t.card.card)) ?? lock; return lock; };
    const lock = await follow(list.filter((t) => valid.has(t))), astray = await follow(list); return { r: me.pub === start.by ? Math.max(lock.r, astray.r) + 1 : lock.r, n: Math.min(Math.max(lock.n, astray.n), lock.n + 999) + 1 };
  }
  /** Changes the lock: takes people out, gives roles, cancels invites. There is a new key, and only those who are in after this get it. */
  async turn(me, { out = [], role = {}, cancel = [] } = {}, why = '') {
    await this.ready(); for (const p of this.people.values()) if (p.agent && p.role !== 'out' && !out.includes(p.pub) && (out.includes(p.by) || (this.people.get(p.by)?.role ?? 'out') === 'out')) out = [...out, p.pub]; // a machine's agents live on it, and go with it
    const { who } = this, key = random(32), kid = await kidOf(key), door = await doorOf(key), gone = new Set(out), was = this.kid, has = this.knowers.get(was) ?? NOTHING;
    if (out.length) cancel = [...new Set([...cancel, ...who.invites().map((i) => i.v.p)])]; // whoever is taken out may have seen any link sent until now, so all of them end
    // Only those who can open this change find a box in it. The others are handed the key right after, under one they have.
    const to = Object.fromEntries(Object.entries({ ...this.entitled(), ...Object.fromEntries(Object.keys(role).map((pub) => [pub, (this.people.get(pub) ?? who.waiting.get(pub))?.box])) }).filter(([name, pub]) => pub && has.has(name) && !gone.has(name) && !cancel.includes(name)));
    const past = [...new Set([...(this.ends ?? []), was])], back = {}; for (const k of past) if (this.keys.has(k)) back[k] = b64(await seal(key, this.keys.get(k)));
    const next = new Map([...this.people.values()].map((p) => [p.pub, gone.has(p.pub) ? 'out' : role[p.pub] ?? p.role])), admins = [...who.admins().filter((a) => next.get(a) === 'admin'), ...Object.keys(role).filter((a) => next.get(a) === 'admin' && who.role(a) !== 'admin').sort()];
    const card = await makeCard(this.address, me, { ...(await this.nextCard(me)), door: door.pub, admins }), { from, boxes } = await box(key, to); this.keys.set(kid, key);
    const came = await this.write(me, 'turn', { kid, past, from, boxes, out: [...gone], role, cancel }, why, { kid, back, card }); return [...came, ...(await this.give(me))];
  }
  /** Hands the key of the day to those who should have it and were missed: someone who came in, or a link that was made, just as the lock was
   * changed. Each is told under a key they have. */
  async give(me) {
    const need = Object.entries(this.lacking()), out = []; if (!need.length || this.behind) return out; const under = new Map();
    for (const [name, pub] of need) { let kid = null; for (const [k, names] of this.knowers) if (names.has(name) && this.keys.has(k)) kid = k; if (kid) { if (!under.has(kid)) under.set(kid, {}); under.get(kid)[name] = pub; } }
    const kid = this.kid; for (const [k, to] of under) { const { from, boxes } = await box(this.keys.get(kid), to); out.push(...(await this.write(me, 'give', { kid, from, boxes }, '', { give: true }, k))); }
    return out;
  }
  /** Drops the content of these changes on every copy, also on machines that cannot read them. */
  async erase(me, ids, why = '', parts = [], replacements = []) {
    const list = ids.map((id) => this.log.get(id)).filter((e) => e?.do === 'set'), heads = await Promise.all(list.map((e) => headOf(e.s)));
    const order = { erase: await makeOrder(this.address, me, heads), ...(parts.length && { drop: await makeDrop(this.address, me, parts) }) };
    const v = { ids: list.map((e) => e.id), ...(parts.length && { parts }) };
    // Nothing, not even the deletion markers, is visible until the entire
    // sequence fits. In particular the final order can itself be too large.
    const batch = [];
    for (const fields of replacements) {
      const entries = await this.prepare(me, 'set', fields, why, null, null, batch.at(-1));
      if (entries.length !== 1) throw Error('Could not preserve the other records. Nothing was erased.');
      batch.push(entries[0]);
    }
    const erase = await this.prepare(me, 'erase', v, why, order, null, batch.at(-1));
    if (erase.length !== 1) throw Error('Could not erase that history. Nothing was erased.');
    return this.take([...batch, erase[0]]);
  }

  /** The door with this name, if one of the keys known here opens it. */
  async doorFor(pub) { for (const key of [...this.keys.values()].reverse()) { const d = this.doors.get(key) ?? (await doorOf(key)); this.doors.set(key, d); if (d.pub === pub) return d; } return null; }
  /** What a machine that keeps this canvas has to know before it can tell who may come in: how it began, and the cards since. */
  get began() { const s = this.who.start; return s ? { root: s.by, door: s.v.door } : null; }
  /** Only of turns that count, and only if they hold: anybody may lay something beside a change of theirs that looks like a card, and a machine takes whoever brings it too many of those for a stranger. */
  async cards() { const out = []; for (const t of [...this.who.valid].sort(later)) if (await cardHolds(this.address, t.card?.card)) { const { r, n, door, admins, by, sig } = t.card.card; out.push({ r, n, door, admins, by, sig }); } return out; } // and only what belongs to a card: whoever made it may have put more beside it

  /** What someone whose newest changes are `heads` does not have. The log keeps the order changes came in, so each one goes after those it follows.
   * @param {string[]} heads @returns {Entry[]} */
  missing(heads) {
    if (!heads.length) return [...this.log.values()]; // first sync: everything, already in order
    // A single settled tip covers the whole log. Only peel a short, unbranched
    // tail: at a merge, or while take() is ahead of State, use full ancestry.
    if (this.state.heads.size === 1) {
      let e = this.log.get(this.state.heads.values().next().value);
      const tips = new Set(heads), tail = [];
      while (e && e.i === this.log.size - 1 - tail.length && tail.length <= 256) {
        if (tips.has(e.id)) return tail.reverse();
        if (e.after.length !== 1) break;
        tail.push(e); e = this.log.get(e.after[0]);
      }
    }
    const theirs = new Set(), todo = heads.filter((h) => this.log.has(h)), out = [];
    while (todo.length) { const id = todo.pop(); if (!theirs.has(id)) { theirs.add(id); todo.push(...this.log.get(id).after); } }
    for (const e of this.log.values()) if (!theirs.has(e.id)) out.push(e);
    return out;
  }

  /** All changes in the order every copy agrees on, for looking back. */
  order() { return [...this.log.values()].sort(later); }
  /** The state as it was after the first `n` of them. */
  past(n, order = this.order()) { const s = new State(this.log, this.who); for (const e of order.slice(0, n)) s.apply(e); return s; }
}
export { firstLock, needs };
