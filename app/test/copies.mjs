// Histories alone, with no network and no disk around them: one copy for each person, and changes handed over by hand.
import assert from 'node:assert/strict'; import { b64 } from '../src/core/bytes.mjs'; import * as C from '../src/core/crypto.mjs'; import { History } from '../src/core/history.mjs'; import { linkOf, newInvite, newSpace, proveInvite, readLink } from '../src/core/invite.mjs';

export const person = async (name) => ({ ...(await C.newKey()), name });
/** One person's copy. `link` is what they were given. */
export class Copy {
  static async open(me, link) { const c = new Copy(); Object.assign(c, { me, link, h: new History({ ...link, me }) }); await c.h.ready(); return c; }
  static async start(name) { const me = await person(name), c = await Copy.open(me, readLink(await newSpace(me, {}))); await c.h.start(me, { name }); return c; }
  /** The same person, with nothing yet: another browser, or a copy that starts over. */
  again() { return Copy.open(this.me, this.link); }
  set(v, me = this.me) { return this.h.write(me, 'set', v); }
  async invite(role = 'member', kind) { const { seed, pub } = await newInvite(); await this.h.write(this.me, 'invite', { p: pub, box: await C.boxKey(b64(seed)), role, ...(kind && { kind }) }); return readLink(linkOf({ address: this.h.address, key: this.h.keys.get(this.h.kid), invite: seed })); }
  async join(name = this.me.name) { const i = this.h.who.arrivals.find((e) => e.do === 'invite' && e.v.p === this.pass); if (!i) return []; return this.h.write(this.me, 'join', { name, box: await C.boxKey(this.me.seed), via: i.id, proof: await proveInvite(this.h.address, this.link.invite, this.me) }); }
  /** Takes everything another copy could hand over: also what that copy cannot open itself. */
  async from(other, shuffled = false) { let list = [...other.h.log.values()].map((e) => e.s); for (const set of other.h.locked.values()) for (const p of set.values()) list.push(p.s); if (shuffled) list = list.sort(() => Math.random() - 0.5); return this.h.take(await this.h.read(list)); }
  /** Lets somebody in who has only the link. */
  async welcome(name, role, kind) { const c = await Copy.open(await person(name), await this.invite(role, kind)); await c.from(this); await c.join(); await this.from(c); return c; }
  get pass() { return this.h.passes[0]?.pub; }
  get in() { return Object.fromEntries([...this.h.people.values()].map((p) => [p.name, p.role])); }
  get last() { return [...this.h.log.values()].at(-1); }
  title(id = 'task:1') { return this.h.state.get(id)?.title; }
}
export const show = (h) => JSON.stringify([[...h.state.records.keys()].sort().map((id) => { const { $edited, ...r } = h.state.get(id) ?? {}; return [id, r]; }), [...h.people.values()].map((p) => [p.pub, p.name, p.role, p.owner]).sort(), h.kid]);
export const same = (...copies) => { const all = copies.map((c) => show(c.h)); for (const x of all) assert.equal(x, all[0]); };
export const sync = async (...copies) => { for (let i = 0; i < 2; i++) for (const a of copies) for (const b of copies) if (a !== b) await a.from(b); };
/** Ana, who started it, and two members who came in with the same link. */
export const trio = async () => { const ana = await Copy.start('Ana'), link = await ana.invite(), bo = await Copy.open(await person('Bo'), link), cy = await Copy.open(await person('Cy'), link); for (const c of [bo, cy]) { await c.from(ana); await c.join(); await ana.from(c); } await sync(ana, bo, cy); same(ana, bo, cy); return { ana, bo, cy, link }; };
