// A workspace as one member has it: the shared history, the copy on this machine's own disk, and the links to other copies.
// Links come and go (tabs, direct connections, machines that hold a copy). The space works with any of them, or none.
import { Files, partsInMemory, partsOf } from './files.mjs';
import { b64, toBytes, unb64 } from './bytes.mjs';
import { boxKey, newKey, random, sha256, sign, verify } from './crypto.mjs';
import { addressOf, doorOf, tag } from './door.mjs';
import { History } from './history.mjs';
import { holdsInvite, letIn, linkOf, newInvite, proveInvite, readLink } from './invite.mjs';
import { Mesh, reachOf } from './mesh.mjs';
import { pack, unpacked } from './packs.mjs';
import { kindOf, typedIn } from './state.mjs';
import { weave } from './text.mjs';
import { ACTS, LEVEL, needs } from './who.mjs';

export const memory = (saved = []) => { const at = new Map(); return { saved, parts: partsInMemory(), load: async () => saved, add: async (list) => { for (const e of list) if (at.has(e.id)) saved[at.get(e.id)] = e.s; else { at.set(e.id, saved.length); saved.push(e.s); } }, at: {}, async cursors() { return this.at; }, async setCursor(log, n) { this.at[log] = n; } }; };
const NEWEST = new Set(['here', 'cursor', 'on', 'caret']); // of these only the last one counts
const MANY = new Set(['cursor', 'caret']); // and these come by the dozen, so they go without the proof of whose they are: they mean something only to who has met that session
const DOOR = new Set(['here', 'bye', 'knock', 'call', 'ended']); // all that somebody who is not in has to say
export const shortId = (n = 9) => b64(random(n)).replace(/[-_]/g, 'x');
/** Each session has a key of its own, made anew every time, and is named after it. So nobody can speak under the name of somebody else's: whose it is goes along with what is said, signed with that key, and sealed.
 * To the machines this key is all that somebody is. Neither they, nor a meeting place, nor whoever was taken out and knows everybody's keys, can tell from it or from the name who that might be. */
const nameFor = async (address, pub) => { const t = b64(await sha256(toBytes(`session\n${address}\n${pub}`))); return `${t.slice(0, 12)}-${t.slice(12, 24)}`; }, whose = (address, sid, by) => toBytes(`session\n${address}\n${sid}\n${by}`);
/** Time as it passes here. The clock on the wall may be set, or may have gone on while the computer slept. */
const clock = () => performance.now();
const CHUNK = 200_000; // characters in one message between copies
const network = (link) => link.kind !== 'tab';
/** How much one sealed change takes up, roughly, before it is sealed. */
const weight = (x) => toBytes(JSON.stringify(x)).length, ROOM = 4_300_000;

// Undo and erase both rewrite old values. Pins come from the version that
// wrote the code, never from a separate, later edit of the libs field.
function carryPins(id, record, fields) {
  if (!fields || kindOf(id) !== '_piece' || !('code' in fields)) return;
  const pins = record?.fields.get('code')?.[0]?.e.v[id].libs;
  if (pins || 'libs' in fields) fields.libs = pins ?? null;
}

export class Space {
  /** Opens the copy on this machine at once. Nothing waits for a network. `link` may be a list: the newest first, then others to the same canvas. */
  static async open({ link, me, store = memory(), offers = null, sid = null }) {
    const links = [link].flat().map((x) => (typeof x === 'string' ? readLink(x) : x)), l = links[0], it = new Space(), mask = await newKey(), as = sid ?? (await nameFor(l.address, mask.pub)), history = new History({ address: l.address, key: l.key, me, invite: l.invite, older: links.slice(1) });
    Object.assign(it, { cursors: { ...(await store.cursors()) } }); // read before the changes are, so it never claims more than this copy knows
    Object.assign(it, { link: l, me, store, offers, sid: as, mask, proof: [mask.pub, b64(await sign(unb64(mask.seed), whose(l.address, as, me.pub)))], own: new Set(), stands: new Map(), address: l.address, history, starts: (await addressOf(me.pub, (await doorOf(l.key)).pub)) === l.address,
      links: new Set(), sessions: new Map(), asked: new Set(), early: new Map(), calls: [], guests: new Map(), late: new Map(), coming: new Set(), heard: new Map(), hearing: Promise.resolve(), said: Promise.resolve(), hears: new Map(), done: [], undone: [], shut: false, n: Date.now() * 1000, line: Promise.resolve(), seen: new Set(), pulling: null, unsaved: [] });
    const { packs } = store, [saved, kept] = await Promise.all([store.load(), packs && unpacked(history, packs).catch(() => new Map())]), mine = await history.take(await history.read(saved, true, kept));
    for (const e of mine) it.seen.add(tag(e.s));
    it.files = store.parts ? new Files(it, store.parts, store.limits) : null;
    it.unsaved = history.changed.splice(0); // finish an interrupted erase through the normal retry path
    await it.save();
    if (packs) { const all = [...kept.values()], had = new Set(kept.keys()); if (all.some((e) => e.s === null)) { had.clear(); await packs.drop().catch(() => {}); } it.packing = setTimeout(() => { if (!it.over) it.packed = pack(history, packs, had, (e) => it.mark(e), () => it.over).catch(() => 0); }, 4000); it.packing.unref?.(); } // one that is not on the disk as it was: its content is gone for good
    it.beat = setInterval(() => it.here(), 20_000); it.beat.unref?.(); it.tend();
    return it;
  }
  get state() { return this.history.state; }
  get people() { return this.history.people; }
  get door() { return this.history.door; }
  /** What this person may do here: 'admin', 'member', 'guest', 'viewer', or 'out'. */
  get role() { return this.people.get(this.me.pub)?.role ?? 'out'; }
  get member() { return this.role !== 'out'; }
  inside(pub) { return (this.people.get(pub)?.role ?? 'out') !== 'out'; }
  may(what, v = {}) { return LEVEL[this.role] >= needs(what, v); }

  // --- events
  on(what, run) { if (!this.hears.has(what)) this.hears.set(what, new Set()); this.hears.get(what).add(run); return () => this.hears.get(what).delete(run); }
  tell(what, ...args) { for (const run of [...(this.hears.get(what) ?? [])]) try { run(...args); } catch (e) { console.error(e); } }

  // --- writing
  /** Comes in: the first time with the link's proof, later just to change name or colour. */
  async join(anew = false) {
    // A presence update can refresh this.me while the requested name waits in line.
    const { name, color } = this.me;
    const h = this.history, done = await this.next(async () => { // compare and write in one go
      const looks = { name, ...(color && { color }) }, p = this.people.get(this.me.pub);
      if (this.member) return !anew && p.said === name && p.color === (color ?? null) ? null : this.put('join', { ...looks, box: p.box });
      if (this.starts && !h.log.size) return this.came(await h.start(this.me, looks), null);
      const open = h.who.invites(), pass = h.passes.find((x) => open.some((i) => i.v.p === x.pub)); if (!pass) return null; // not heard of yet, or it no longer works
      return this.put('join', { ...looks, box: await boxKey(this.me.seed), via: open.find((i) => i.v.p === pass.pub).id, proof: await proveInvite(this.address, pass.seed, this.me) });
    });
    if (done) this.here();
  }
  /** Why this person is not in: 'left', 'out' (someone took them out), 'late' (the lock was changed just as they came), 'over' (their link has ended)
   * or 'copy' (all they have is a saved copy, and nothing that lets them in).
   * Null as long as they are in, or may still be let in. */
  get outside() {
    const h = this.history, p = this.people.get(this.me.pub); if (this.member) return null;
    if (!p && this.shut) return 'over'; // a machine has told all there is about the lock, and no key for this link was among it
    if (h.passes.some((x) => !h.who.arrivals.some((i) => i.do === 'invite' && i.v.p === x.pub))) return null; // a link nobody has told us of yet may be a good one
    if (p) return h.who.leaves.some((l) => l.by === p.pub) && !h.who.turns.some((t) => t.names.get(p.pub) === 0) ? 'left' : 'out';
    return h.who.waiting.has(this.me.pub) ? 'late' : h.passes.length ? 'over' : h.log.size && !this.starts ? 'copy' : null;
  }
  get why() { return { left: 'You left this canvas.', out: 'You were taken out of this canvas.', late: 'The lock was changed just as you came in. An admin can still let you in.', over: 'This link no longer works. Ask whoever sent it for a new one.', copy: 'This is a saved copy, to look at. To take part, open a link from somebody who is in it.' }[this.outside] ?? null; }
  /** A link for somebody else: how it lets them in was written down here first, so it can be cancelled. kind: 'machine' for a computer of one's own that stays on,
   * 'agent' for one that works by itself, 'device' for this same person elsewhere. */
  async invite({ role = 'member', kind = null, name = '', hints = {} } = {}) {
    if (!this.may('invite')) throw Error('Only members can let others in.'); const { seed, pub } = await newInvite();
    const [e] = await this.write('invite', { p: pub, box: await boxKey(b64(seed)), role, ...(kind && { kind }), ...(name && { name }) }, kind ? '' : `Made a link${name && ` for ${name}`}`); if (!e || e.void) throw Error('Only members can let others in.');
    return linkOf({ address: this.address, key: this.history.keys.get(e.kid), invite: seed, hints: { ...(kind === 'machine' && { began: this.history.began }), ...hints } }); // a machine may be the first to keep it, so it has to know how it began
  }
  /** Changes the lock. out: people who may not come in any more; role: what somebody may do from now on; cancel: links that no longer work. */
  turn({ out = [], role = {}, cancel = [] } = {}, why = '') {
    return this.next(async () => { if (!this.may('turn')) throw Error('Only an admin can do that.'); if ([...out, ...Object.keys(role)].some((pub) => !this.people.has(pub) && !this.history.who.waiting.has(pub))) throw Error('That person is not here.'); const list = await this.history.turn(this.me, { out, role, cancel }, why); await this.came(list, null); return list[0]?.id; });
  }
  /** A key that may do here what this person may, and that opens nothing else of theirs: for a file with this canvas in it. It counts as one more device of theirs, so it can be taken out like one.
   * `had`: what an earlier file got. Null for somebody who can let nobody in. */
  copyKey(had = null) {
    return this.next(async () => {
      const h = this.history, role = (k) => this.people.get(k?.pub)?.role ?? 'out', told = (list) => { for (const e of list) this.own.add(e.id); return this.came(list, null); }; if (!this.may('invite') || h.behind) return null;
      if (role(had) !== 'out') { if (this.role === 'admin' && role(had) !== 'admin') await told(await h.turn(this.me, { role: { [had.pub]: 'admin' } }, 'Saved a copy')); return had; }
      const k = await newKey(); await letIn(h, this.me, { ...k, name: this.me.name, color: this.me.color }, 'Saved a copy', { as: 'copy', told }); return role(k) === 'out' ? null : { pub: k.pub, seed: k.seed };
    });
  }
  /** Goes, by one's own wish. */
  leave() { return this.write('leave', {}); }
  /** Who that is as a person: someone may be here with a laptop and a phone, each with a key of its own, so that one can be taken out when it is lost. */
  self(pub) { const p = this.people.get(pub); return p?.device ? p.owner : pub; }
  /** Whether they do more here than look on. Only for those does anybody else's computer work, or answer. */
  takesPart(pub) { const p = this.people.get(pub), first = this.people.get(this.self(pub)); return this.inside(pub) && LEVEL[(first?.role === 'out' ? p : first)?.role] >= LEVEL.guest; }
  isMe(pub) { return this.self(pub) === this.self(this.me.pub); }
  /** Whoever belongs to a person: their other devices, their machines and agents. */
  belongings(pub) { const top = this.self(pub); return [...this.people.values()].filter((p) => (p.owner === top || p.pub === top) && p.pub !== pub && p.role !== 'out').map((p) => p.pub); }
  /** Erases records for good: from every copy, from the machines that keep them, and out of the past. What was changed together with
   * them, and still counts, is written again first. False means local storage is still retrying. */
  erase(ids, why = '') {
    return this.next(async () => {
      if (!this.may('erase')) throw Error('Only an admin can erase something for good.'); const want = new Set(ids), hit = new Set(), keep = {};
      for (const e of this.history.log.values()) if (e.do === 'set' && !e.bare && Object.keys(e.v).some((id) => want.has(id))) hit.add(e); if (!hit.size) return !this.full;
      for (const r of this.state.records.values()) {
        if (want.has(r.id)) continue;
        for (const [f, live] of r.fields) {
          if (hit.has(live[0].e) || live.typed && [...live.typed.all].some((e) => hit.has(e))) (keep[r.id] ??= {})[f] = this.state.shown(live);
        }
        carryPins(r.id, r, keep[r.id]);
      }
      for (const id of want) if (this.state.records.has(id)) keep[id] = { $gone: true };
      const h = this.history, parts = [...new Set([...hit].flatMap((e) => Object.entries(e.v).flatMap(([id, r]) => (kindOf(id) === 'file' && want.has(id) ? partsOf(r) : []))))];
      if (h.loose()) await this.came(await h.turn(this.me, {}, 'Changed the lock'), null);
      const batch = await h.erase(this.me, [...hit].map((e) => e.id), why, parts, this.split(keep));
      for (const e of batch) if (e.do === 'set') this.own.add(e.id);
      const erased = [...hit].every((e) => e.gone);
      if (erased) for (const list of [this.done, this.undone]) for (let i = list.length; i--;) if (Object.keys(list[i].v).some((id) => want.has(id))) list.splice(i, 1);
      await this.came(batch, null);
      if (!erased) throw Error('Could not erase that history for good.');
      return !this.full;
    });
  }
  /** Another device of somebody who is an admin becomes one too. Once: if it is ever given another role, that stands. */
  devices() { return this.role !== 'admin' ? [] : [...this.people.values()].filter((p) => p.device && p.role !== 'out' && p.role !== 'admin' && this.isMe(p.pub) && ![...this.history.who.valid].some((t) => t.names.has(p.pub))).map((p) => p.pub); }
  /** What somebody has to see to: handing the key to someone who was missed when the lock was changed, and changing it once more when two did
   * so at the same moment. Whoever is there does it, each after a wait of their own, so that it is mostly done once. */
  tend() {
    const h = this.history, needed = () => (this.role === 'admin' && (h.loose() || this.devices().length) ? 'turn' : this.may('give') && !h.behind && Object.keys(h.lacking()).length ? 'give' : null); if (this.tending || this.over || !needed()) return;
    this.tending = setTimeout(() => this.next(async () => { this.tending = null; const what = needed(); if (!what || this.over) return; this.tended = Math.min((this.tended ?? 0) + 1, 8); const own = this.devices(); await this.came(what === 'turn' ? await h.turn(this.me, { role: Object.fromEntries(own.map((pub) => [pub, 'admin'])) }, own.length ? 'Added a device' : 'Changed the lock') : await h.give(this.me), null); }).catch(() => {}).then(() => this.tend()), (100 + Math.random() * 900) * 2 ** (this.tended ?? 0)); this.tending.unref?.();
  }
  /** Changes records: { 'task:1': { title: 'x' }, ... }. One call is one change, whole or not at all. `only`: asked in line, right before it is written; if it says no, nothing is, and the answer is null. */
  set(v, why = '', undoable = true, only = null, unknown = null) {
    return this.next(async () => {
      if (only) {
        const ready = only(); // some decisions also check this device's private notes
        if (!(ready?.then ? await ready : ready)) return null;
      }
      v = this.state.shape(this.revive(v, unknown)); this.check(v); // A record deleted by this very change was visible and needs an Undo step.
      const remember = undoable && Object.keys(v).some((id) => !(unknown?.has(id) && this.state.removed(id)));
      const back = this.now(v), before = this.origins(back), [e] = await this.put('set', v, why);
      if (!e) throw Error(this.history.refused.at(-1) === 'too large' ? 'That is too much for one change.' : 'This canvas has not let you in yet.');
      if (remember) this.remember(v, back, before, e, why); return e.id; // what went into records that are gone nobody could see, so there is no step to take back
    });
  }
  /** Keeps what it takes to undo a change that was just written. */
  remember(v, back, before, e, why, more = {}) {
    this.untype(back, v, e); for (const id of Object.keys(back)) if (kindOf(id) === '_said') delete back[id]; if (!Object.keys(back).length) return; // what was said stays said: an undo takes back only what came of it
    const needs = Object.fromEntries(Object.entries(back).map(([id, fields]) => [id, Object.fromEntries(Object.keys(fields).map((f) => [f, f in v[id] ? e.id : before[id][f]]))]));
    this.done.push({ id: e.id, v: back, why, t: e.t, needs, gives: before, ...more }); if (this.done.length > 500) this.done.shift(); this.undone.length = 0;
  }
  /** Says at once what the others would not let count. */
  check(v) { if (!this.may('set', v)) throw Error(!this.member ? this.why ?? 'This canvas has not let you in yet.' : this.role === 'viewer' ? 'You can look at this canvas, but not change it.' : 'You are a guest here: you can use the tools, but not change them.'); }
  /** Writing to a record that is known here to be removed brings it back. One that somebody removed in the meantime, unknown here, stays removed.
   * `unknown`: those of which that was unknown where this was written, as in a tool that had not heard of it yet. */
  revive(v, unknown = null) { return Object.fromEntries(Object.entries(v).map(([id, fields]) => [id, this.state.removed(id) && !('$gone' in fields) && !unknown?.has(id) ? { ...fields, $gone: false } : fields])); }
  /** What these fields hold now, as a change that would put them back. Asked in line, so of two quick changes the second knows the first. */
  now(v) {
    const out = {};
    for (const [id, fields] of Object.entries(v)) {
      const r = this.state.records.get(id);
      out[id] = Object.fromEntries(Object.keys(fields).map((f) => [f, (r && this.state.value(id, f)) ?? (f === '$gone' ? false : null)]));
      carryPins(id, r, out[id]);
      if (!r) out[id].$gone = true;
    }
    return out;
  }

  /** What was typed is taken back by its name, not by writing the old text again: others may have typed in between. */
  untype(back, v, e) { for (const [id, fields] of Object.entries(v)) for (const [f, x] of Object.entries(fields)) if (typedIn(x)) back[id][f] = { $text: { undo: [e.id] } }; }

  /** Types into a field that others may be typing into at the same moment. `was` is the text as this person had it before, `caret` where they
   * are in it now. Returns the text as it is after that. A run of typing is one step to take back.
   * In a record that was taken away it is what stands in their field that comes back, and not what stood there then. `unknown`: they did not know of it yet, so it stays away, with what they typed. */
  type(id, f, next, { was = null, caret = null, why = '', unknown = false } = {}) {
    return this.next(async () => {
      this.check({ [id]: { [f]: next } }); const now = this.state.value(id, f), shown = typeof now === 'string' ? now : '', gone = this.state.removed(id), both = was === null || was === shown || (gone && !unknown) ? { text: next, places: [caret] } : weave(was, next, shown, [caret ?? next.length]);
      const edit = this.state.text(id, f).edit(both.text, both.places[0]); if (!edit) return shown;
      const v = this.revive({ [id]: { [f]: { $text: edit } } }, unknown ? new Set([id]) : null), back = this.now(v), before = this.origins(back), key = `${id}|${f}`, [e] = await this.put('set', v, why); if (!e) throw Error('That is too much for one change.'); if (gone && unknown) return this.state.value(id, f); // nothing that anybody could see, so there is no step to take back
      const last = this.done.at(-1), more = last?.typing === key && !this.undone.length && e.at - last.at < 1500 && e.at - last.from < 20_000 && last.v[id][f].$text.undo.length < 300;
      if (more) { last.v[id][f].$text.undo.push(e.id); last.at = e.at; } else this.remember(v, back, before, e, why, { typing: key, from: e.at, at: e.at });
      return this.state.value(id, f);
    });
  }

  // --- taking back. The history only ever grows: an undo is a new change that writes the old values again.
  /** `typing`: only what was typed in this one field, as "id|field". `change`: only this one, whatever came after it. */
  undo(typing = null, change = null) { return this.step(this.done, this.undone, 'Undo', typing, change); }
  redo(typing = null) { return this.step(this.undone, this.done, 'Redo', typing); }
  step(from, to, word, typing = null, change = null) {
    return this.next(async () => {
      const i = change ? from.findLastIndex((x) => x.id === change) : typing ? from.findLastIndex((x) => x.typing === typing) : from.length - 1, last = from[i]; if (!last) return null;
      const v = this.state.shape(this.still(last)), pick = (o) => Object.fromEntries(Object.entries(v).map(([id, fields]) => [id, Object.fromEntries(Object.keys(fields).map((f) => [f, o[id][f]]))]));
      if (!Object.keys(v).length) { from.splice(i, 1); this.tell('note', `Someone has changed that since, so it stays as it is${last.why ? `: ${last.why}` : '.'}`); return null; }
      this.check(v); const back = this.now(v); let t = 0;
      for (const part of this.split(v)) {
        const [e] = await this.put('set', part, `${word}: ${last.why || 'a change'}`); if (!e) throw Error('This could not be taken back.');
        t ||= e.t; this.untype(back, part, e); for (const [id, fields] of Object.entries(part)) for (const [f, x] of Object.entries(fields)) if (!typedIn(x)) this.stands.set(`${e.id}|${id}|${f}`, last.gives[id][f]);
      }
      from.splice(i, 1); to.push({ id: last.id, v: back, why: last.why, t, needs: pick(last.gives), gives: pick(last.needs), typing: last.typing }); return last;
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
      const ours = Object.entries(fields).filter(([f, x]) => {
        const key = f === 'libs' && 'code' in fields && kindOf(id) === '_piece' ? 'code' : f;
        return typedIn(x) || (all.get(key) ?? []).every((w) => this.origin(w.e.id, id, key) === step.needs[id][key]);
      });
      if (ours.length) v[id] = Object.fromEntries(ours);
    }
    return v;
  }
  /** Old values that came in one by one may be too much to go back in one change. */
  split(v) {
    if (weight(v) < ROOM) return [v]; const parts = [{}]; let size = 0;
    for (const [id, fields] of Object.entries(v)) {
      const pair = kindOf(id) === '_piece' && 'code' in fields && 'libs' in fields;
      for (const [f, x] of Object.entries(fields)) {
        if (pair && f === 'libs') continue;
        const group = pair && f === 'code' ? { code: x, libs: fields.libs } : { [f]: x };
        const n = weight({ [id]: group });
        if (size && size + n > ROOM) { parts.push({}); size = 0; }
        Object.assign(parts.at(-1)[id] ??= {}, group); size += n;
      }
    }
    return parts;
  }
  write(what, v, why) { return this.next(() => this.put(what, v, why)); }
  async put(what, v, why) {
    if (this.role === 'admin' && this.history.loose()) await this.came(await this.history.turn(this.me, {}, 'Changed the lock'), null); // whoever has gone still has the key: nothing new is written with it
    const out = await this.history.write(this.me, what, v, why); for (const e of out) this.own.add(e.id); return this.came(out, null); // known as ours before anyone hears of it
  }

  /** One thing at a time: changes go into the history in a single line. */
  next(run) { const p = this.line.then(run); this.line = p.catch(() => {}); return p; }

  // --- changes coming in
  receive(list, from) {
    const fresh = list.filter((s) => typeof s === 'string' && !this.seen.has(tag(s))); if (!fresh.length) return Promise.resolve();
    const done = this.history.read(fresh).then((read) => this.next(async () => this.came(await this.history.take(read), from, new Set(fresh)))); this.coming.add(done); return done.finally(() => this.coming.delete(done));
  }
  /** What to do with changes that are now part of the history: keep them, pass them on, say so. `given`: what `from` has sent, and so has
   * already. Others may have come out of waiting only now, and those it may lack. */
  async came(entries, from, given = null) {
    const h = this.history, changed = h.changed.splice(0); if (!entries.length && !changed.length) return entries;
    for (const batch of [entries, changed]) for (const e of batch) this.seen.add(tag(e.s));
    const acts = entries.some((e) => ACTS.has(e.do));
    if (acts) for (const s of [...this.sessions.values()]) if (!this.inside(s.by)) this.gone(s.sid); // before anything new is passed on
    if (entries.some((e) => e.do === 'erase')) for (const list of [this.done, this.undone]) for (let i = list.length; i--;) if (Object.values(list[i].gives).some((f) => Object.values(f).some((id) => h.log.get(id)?.gone))) list.splice(i, 1); // what is erased cannot be brought back by undo either
    const news = [...entries, ...changed.filter((e) => !e.bare)]; // what came without its content, and has it now, is as new to everybody else as it is here
    for (const e of entries) this.unsaved.push(e);
    // An erase can change an entry in this very batch or one still waiting for disk.
    if (changed.length) this.unsaved = [...new Set(this.unsaved.concat(changed))];
    await this.save();
    const list = news.map((e) => e.s), rest = given ? list.filter((s) => !given.has(s)) : [];
    if (list.length) for (const l of this.links) if (l !== from) l.changes(list); else if (rest.length) l.changes(rest);
    if (entries.some((e) => h.hollow.has(e.id))) for (const l of this.links) this.refill(l);
    const touched = new Set(news.flatMap((e) => e.touched));
    if (touched.size) this.tell('change', touched, news);
    if (acts) {
      for (const [sid, [o, link]] of this.early) if (this.inside(o.by)) { this.early.delete(sid); this.met(o, link); }
      for (const [sid, g] of this.guests) if (this.inside(g.by)) { clearTimeout(g.until); this.guests.delete(sid); }
      for (const o of this.calls.splice(0)) if (this.inside(o.by)) this.tell('say:call', o.d, { by: o.by, sid: o.sid }); else this.calls.push(o);
      this.tell('people'); if (from) this.here(); if (!this.member && this.people.has(this.me.pub)) this.tell('out');
    }
    if (acts || entries.some((e) => e.do === 'give')) { if (!h.loose() && !Object.keys(h.lacking()).length) this.tended = 0; this.tend(); }
    return entries;
  }

  /** Puts on this computer's disk whatever is not there yet. If it refuses, everything waits together and is tried again: a later
   * change is never kept without the ones it builds on. */
  async save() {
    const { freed } = this.history;
    if (!this.unsaved.length && !freed.length) return;
    clearTimeout(this.later);
    if (!this.full) this.tell('storage');
    try {
      if (this.unsaved.length) { await this.store.add(this.unsaved); this.unsaved = []; }
      // Never discard file bytes before the erase is durable. A committed
      // erase also reconstructs this list on open if cleanup was interrupted.
      if (freed.length) { await this.files?.forget(freed); freed.length = 0; }
      this.full = false;
    } catch (e) {
      const first = !this.full; this.full = true;
      if (first) {
        const what = this.unsaved.length ? 'save the latest changes' : 'finish erasing files';
        this.tell('trouble', `This computer could not ${what}: ${e?.message ?? e}. It keeps trying.`);
      }
      this.later = setTimeout(() => this.next(() => this.save()), 5000); this.later.unref?.();
    }
    this.tell('storage');
  }

  /** How far we have read a machine's log. Each copy goes by its own: another tab may have read further than this one knows. */
  async setCursor(log, n) { this.cursors[log] = n; await this.store.setCursor(log, n); }

  // --- links to other copies. A link has: kind, send(message), changes(list), close(). What it hears comes to arrive().
  attach(link) { this.links.add(link); this.other(); this.tell('links'); return link; }
  detach(link) {
    if (!this.links.delete(link)) return;
    this.files?.lost(link); // a sender waiting for a reply may have no downloads on this link
    this.other();
    if (this.pulling === link) { this.pulling = null; this.pull(); }
    if (link.peer && this.sessions.has(link.peer) && ![...this.links].some((l) => l.peer === link.peer)) {
      // Losing a direct line need not mean the person left. Keep a route via
      // another peer or machine while asking for fresh proof of presence.
      if (link.kind === 'direct' && !this.over && this.way(link.peer)) this.dropped(link.peer);
      else this.gone(link.peer);
    }
    this.tell('links');
  }
  hello(link) { link.send({ hi: { sid: this.sid, heads: this.history.heads } }); }
  /** A message from another copy that has the key. Anything unexpected is ignored. */
  arrive(link, m) {
    if (m === null || typeof m !== 'object') return;
    if (m.hi && Array.isArray(m.hi.heads)) { link.theirs = m.hi.heads.filter((h) => typeof h === 'string').slice(0, 5000); this.here(); this.pull(); this.refill(link); }
    if (Array.isArray(m.want)) this.give(link, m.want.filter((h) => typeof h === 'string'), Array.isArray(m.bare) ? m.bare.slice(0, 5000) : []);
    if (Array.isArray(m.has)) this.receive(m.has, link).then(() => { if (m.end && this.pulling === link) { this.pulling = null; link.theirs = null; this.pull(); } else if (this.history.held.size && !this.pulling) { link.theirs = ['?']; this.pull(); } });
    if (typeof m.say === 'string') this.hear(m, link);
    if (m.need || m.file) this.files?.hear(m, link);
  }
  give(link, heads, bare = []) {
    let part = [], size = 0, whole;
    const add = (e) => {
      part.push(e.s);
      if ((size += e.s.length) > CHUNK) { link.send({ has: part }); part = []; size = 0; }
    };
    const missing = this.history.missing(heads);
    if (bare.length) { // Refills first. A change may also be in the ordinary reply.
      whole = new Set();
      for (const id of bare) { const e = this.history.log.get(id); if (e && !e.bare) whole.add(e); }
      for (const e of whole) add(e);
    }
    for (const e of missing) if (!whole?.has(e)) add(e);
    link.send({ has: part, end: true });
  }
  /** A machine that is not honest may hand over changes without their content, as if they had been erased. Nobody else would ever send them again, for they are here. So each of the others is asked for them, once. */
  refill(link) {
    if (!link.peer || !this.history.hollow.size) return; link.asked ??= new Set(); const bare = [...this.history.hollow].filter((id) => !link.asked.has(id)).slice(0, 5000); if (!bare.length) return;
    for (const id of bare) link.asked.add(id); link.send({ want: this.history.heads, bare });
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
    const n = ++this.n, sealing = this.history.wrap(this.me.seed, 'say', JSON.stringify({ by: this.me.pub, sid: this.sid, n, topic, ...(to && { to }), ...(!MANY.has(topic) && { as: this.proof }), d }), this.guests.get(to)?.kid ?? (DOOR.has(topic) ? this.late.get(to) : undefined)), before = this.said; // a guest knows the key of their link, which may be an older one; and who was away knows the one from before
    const mine = (async () => { await before; this.pass({ say: await sealing, sid: this.sid, n, ...(to && { to }) }, () => true, topic); })(); this.said = mine.catch(() => {}); return mine; // sealed side by side, sent in the order they were said
  }
  pass(m, may, topic) {
    const links = [...this.links].filter((l) => may(l) && (!l.only || l.only.has(topic))), way = m.to && this.way(m.to, links); if (way) return way.send(m, topic);
    const reached = new Set(links.filter((l) => l.peer).map((l) => l.peer));
    for (const l of links) if (l.peer || m.to || l.only || [...this.sessions.keys()].some((sid) => !reached.has(sid)) || !this.sessions.size) l.send(m, topic);
  }
  /** What this copy reaches by itself. In the extension's tabs that is what the hidden page reaches. */
  get reach() { const at = [], to = []; let of = null; for (const l of this.links) if (l.kind === 'holder') { if (l.state === 'open' && l.machine) at.push(l.machine); } else if (l.kind === 'direct') to.push(l.peer); else if (l.kind === 'tab' && this.sessions.get(l.peer)?.offers?.keeper) of = l.peer; return { at, to, ...(of && { of }) }; }
  /** Who is near whom, as far as is known. Worked out when it is asked for, and again when something has changed. */
  get mesh() { return (this.meshed ??= new Mesh({ sid: this.sid, ...reachOf(this.reach), bridge: !!this.bridge }, [...this.sessions].map(([sid, s]) => [sid, { sid, ...s.reach, bridge: !!this.people.get(s.by)?.machine }]))); }
  /** Something has changed about whom this copy reaches: the others hear of it soon. */
  other() { this.meshed = null; if (this.telling || this.over) return; this.telling = setTimeout(() => { this.telling = null; const now = JSON.stringify(this.reach); if (now !== this.toldReach && !this.over) this.here(); }, 400); this.telling.unref?.(); }
  /** Whether somebody hears this copy without anybody's help. */
  near(sid) { const m = this.mesh, s = m.all.get(sid); return !!s && m.near(m.me, s); }
  /** The one line by which somebody is reached: their own, a machine both are connected to, or whoever passes it on. Null when none is known. */
  way(sid, links = [...this.links]) {
    const own = links.find((l) => l.peer === sid); if (own) return own; const m = this.mesh, s = m.all.get(sid); if (!s) return null;
    const by = (x) => { const w = m.whole(x); return links.find((l) => l.kind === 'direct' && l.peer === w.sid) ?? links.find((l) => l.kind === 'holder' && l.state === 'open' && w.at.has(l.machine)) ?? null; };
    const direct = by(s); if (direct) return direct; const c = m.between(m.me, s); return c ? by(c) : null;
  }
  /** Whether it is on this copy to pass on, over that line, what somebody says. */
  carries(o, l) {
    if (l.kind === 'tab' || o.to) return !!o.to && this.way(o.to, [l]) === l; const m = this.mesh, a = o.topic === 'here' ? { sid: o.sid, ...reachOf(o.d), bridge: !!this.people.get(o.by)?.machine } : m.all.get(o.sid); if (!a) return false;
    if (l.peer) { const b = m.all.get(l.peer); return !!b && b.sid !== a.sid && m.mine(a, b); } for (const b of m.all.values()) if (b.at.has(l.machine) && b !== m.me && b.sid !== a.sid && m.mine(a, b)) return true; return false;
  }
  /** Opened side by side, but heard in the order they came, and each only once: the same words may come over several links, and overtake each other. */
  hear(m, from) {
    if (typeof m.sid !== 'string' || !Number.isSafeInteger(m.n) || m.sid === this.sid || !this.unheard(m, this.sessions.get(m.sid)?.by)) return;
    const opened = this.history.unwrap(m.say, 'say').then(async (r) => (r.o.sid === m.sid && (await this.owns(r.o)) ? r : null)).catch(() => null); this.hearing = this.hearing.then(async () => { const r = await opened; if (r) this.heed(r.o, m, from); });
  }
  /** Whether a session is really theirs who speaks there. Before 0.0.7 a name said nothing, and had no line in it. */
  async owns({ sid, by, as }) { return sid[12] !== '-' || this.sessions.get(sid)?.by === by || (Array.isArray(as) && as.length === 2 && as.every((x) => typeof x === 'string') && (await nameFor(this.address, as[0])) === sid && verify(unb64(as[0]), unb64(as[1]), whose(this.address, sid, by))); }
  unheard({ sid, n }, by) { const h = this.heard.get(`${by}|${sid}`); return !h || (n > h.top - 500 && !h.seen.has(n)); }
  heed(o, m, from) {
    if (o.sid !== m.sid || o.n !== m.n || (o.to ?? null) !== (m.to ?? null) || !this.unheard(o, o.by) || (this.sessions.get(o.sid)?.by ?? o.by) !== o.by) return; // one session is one person's
    if (!this.inside(o.by) && !DOOR.has(o.topic) && (this.people.has(o.by) || m.say.split('.', 1)[0] !== this.history.kid)) return; // somebody who was taken out, or who has no more than an old key, is not passed on either
    const key = `${o.by}|${o.sid}`; let h = this.heard.get(key); if (!h) { this.heard.set(key, h = { top: 0, seen: new Set(), last: {} }); if (this.heard.size > 1000) for (const [k] of this.heard) if (k !== key && !this.sessions.has(k.slice(k.indexOf('|') + 1))) { this.heard.delete(k); if (this.heard.size <= 800) break; } } h.seen.add(o.n); h.top = Math.max(h.top, o.n); if (h.seen.size > 1000) for (const n of h.seen) if (n <= h.top - 500) h.seen.delete(n);
    // One browser's tabs and the outside world reach each other through whoever is connected to both. A machine does the same for all its links.
    // Nothing crosses between a meeting place and the rest: whoever is there speaks for themselves only.
    if (o.to !== this.sid && !from.only) this.pass(m, (l) => l !== from && !l.only && (this.bridge || network(l) !== network(from) || this.carries(o, l)), o.topic);
    if (o.to && o.to !== this.sid) return; if (NEWEST.has(o.topic)) { if (o.n < (h.last[o.topic] ?? 0)) return; h.last[o.topic] = o.n; }
    if (!this.inside(o.by)) { // live words travel faster than changes: someone new may be heard before their arrival is known
      const kid = m.say.split('.', 1)[0]; if (o.topic === 'here') { if (this.early.size < 100) this.early.set(o.sid, [o, from]); if (from.only) this.unknown(o, kid); } if (o.topic === 'knock') this.knocked(o, kid).catch(() => {});
      if (o.topic === 'call') { if (!this.member || this.guests.get(o.sid)?.by === o.by) this.tell('say:call', o.d, { by: o.by, sid: o.sid }); else if (this.calls.length < 200) this.calls.push(o); }
      if (o.topic === 'ended' && !this.member && this.history.passes.some((x) => x.pub === o.d?.p)) { this.shut = true; this.tell('links'); } return;
    }
    if (o.topic === 'here') { const kid = m.say.split('.', 1)[0]; if (kid === this.history.kid) this.late.delete(o.sid); else this.late.set(o.sid, kid); this.met(o, from); } // who was away while the lock was changed is answered with the key they had, until they have the new one
    else if (o.topic === 'bye') this.gone(o.sid);
    else this.tell('say:' + o.topic, o.d, { by: o.by, sid: o.sid });
  }
  /** Somebody with a link, who has nothing of the canvas yet, asks whoever hears it for a line to get it over. */
  async knock() { if (this.member || this.outside) return; for (const x of this.history.passes.slice(0, 3)) await this.say('knock', { p: x.pub, proof: await proveInvite(this.address, x.seed, this.me) }).catch(() => {}); }
  /** Whoever holds a link that is still open gets that line. What they write there to come in is looked at like everything else. */
  async knocked(o, kid) {
    if (!this.member || this.guests.size > 50 || typeof o.d?.p !== 'string' || !(await holdsInvite(this.address, o.d.p, o.by, o.d.proof))) return; const { who } = this.history, open = who.invites().some((i) => i.v.p === o.d.p); if (!open && !who.arrivals.some((i) => i.do === 'invite' && i.v.p === o.d.p)) return;
    this.host(o, kid); if (open) this.tell('knock', o.sid); else await this.say('ended', { p: o.d.p }, o.sid);
  }
  /** Somebody at a meeting place says that they are in, and nothing here speaks of them: they came while we were away, or were gone before
   * their arrival had reached anybody. They do not knock, and nobody else may be there to tell us. But they speak with the key of the day, which
   * only those have who may read everything. So they get a line too, and over it each of the two learns what they had not heard of. */
  unknown(o, kid) { if (!this.member || kid !== this.history.kid || (this.guests.size > 50 && !this.guests.has(o.sid))) return; this.host(o, kid); this.tell('knock', o.sid); }
  host(o, kid) { clearTimeout(this.guests.get(o.sid)?.until); const until = setTimeout(() => this.guests.delete(o.sid), 120_000); until.unref?.(); this.guests.set(o.sid, { by: o.by, kid, until }); }
  /** Tells the others that this session is here, and what its machine offers. `ask`: and that it would like to hear the same from them. `to`: tells only one. */
  here(ask = false, to = null) {
    if (!this.member || !this.links.size) return; const reach = this.reach; if (!to) this.toldReach = JSON.stringify(reach);
    this.say('here', { offers: this.offers, ...reach, ...(this.waits && { waits: true }), ...(ask && { ask: true }) }, to).catch(() => {}); if (to) return;
    const now = clock(), slept = now - (this.lately ?? now); this.lately = now; if (slept > 90_000) for (const s of this.sessions.values()) s.seen += slept; // this computer was asleep, so nobody can have been heard
    for (const [sid, s] of [...this.sessions]) if (s.seen < now - 150_000) this.gone(sid); this.lost(); // left without a word
  }
  met(o, link) {
    const now = this.sessions.get(o.sid), offers = o.d?.offers ?? null, news = !now || JSON.stringify(now.offers) !== JSON.stringify(offers);
    this.sessions.set(o.sid, { sid: o.sid, by: o.by, offers, seen: clock(), met: now?.met ?? clock(), kind: link.kind, reach: reachOf(o.d) }); this.meshed = null;
    if (!now || o.d?.ask === true) this.here(false, o.sid); // an answer goes to whoever asked: those in between may not know yet who hears whom
    if (!now) this.tell('met', o.sid);
    if (news) this.tell('people');
  }
  /** Whoever was heard only by way of somebody who has gone is asked whether they can still be heard. */
  lost() { for (const s of this.sessions.values()) if (s.kind !== 'tab' && s.kind !== 'meet' && !this.way(s.sid)) this.dropped(s.sid); }
  /** How long nothing was heard of a session, in milliseconds. */
  silent(s) { return clock() - s.seen; }
  /** Everyone who is here now and can be reached. Of some we only know from a meeting place that they are there. */
  get present() { return [...this.sessions.values()].filter((s) => s.kind !== 'meet' || this.way(s.sid)); }
  /** A machine says that this session's line to it has ended. It may still be here in another way, or be back in a moment. So it is asked, and has gone if it says nothing. */
  dropped(sid) {
    if (!this.sessions.has(sid) || this.asked.has(sid)) return; this.asked.add(sid); const later = (ms, run) => { setTimeout(run, ms).unref?.(); };
    later(300, () => { const at = clock(); this.say('here', { offers: this.offers, ...this.reach, ask: true }, sid).catch(() => {}); later(3500, () => { this.asked.delete(sid); if (this.sessions.get(sid)?.seen < at) this.gone(sid); }); }); // what it said before that may still be on its way
  }
  gone(sid) { this.late.delete(sid); if (this.sessions.delete(sid)) { this.meshed = null; this.lost(); this.tell('left', sid); this.tell('people'); } }

  /** Everyone who is in: who they are, what they may do, and whether they are here now, with this device (`here`) or with any of theirs (`there`). */
  everyone() {
    const here = new Map([[this.me.pub, [this.sid]]]);
    for (const s of this.present) here.set(s.by, [...(here.get(s.by) ?? []), s.sid]); const cut = new Set([...this.sessions.values()].filter((s) => !here.has(s.by) && clock() - s.met > 15_000).map((s) => s.by)); // they are there, and no line to them comes about
    const all = [...this.people.values()].filter((p) => p.role !== 'out').map((p) => { const speaks = p.device ? this.people.get(p.owner)?.speaks : null, itself = speaks === p.pub; return { pub: p.pub, name: p.name, called: p.called, color: p.color, role: p.role, machine: p.machine, agent: p.agent, device: itself ? false : p.device, owner: itself ? null : speaks ?? p.owner, by: p.by, me: p.pub === this.me.pub, here: here.has(p.pub), cut: cut.has(p.pub), sids: here.get(p.pub) ?? [] }; });
    const with_ = new Set(all.filter((p) => p.here && p.device).map((p) => p.owner)); for (const p of all) p.there = p.here || with_.has(p.pub) || (!!p.agent && here.has(p.by)); return all;
  }
  /** How many of what a machine has are things this copy was given and could not use. They are no sign that something was lost here. */
  async useless(known) { let n = 0; for (const s of [...this.history.junk, ...[...this.history.locked.values()].flatMap((m) => [...m.values()].map((p) => p.s)), ...[...this.history.held.values()].map((e) => e.s)]) if (known.has(b64(await sha256(toBytes(s))).slice(0, 12))) n++; return n; }
  /** A machine believes a card that the rest of us do not. Only whoever started the canvas can overrule that. */
  stuck() { if (this.starts && this.role === 'admin' && Date.now() - (this.freed ?? 0) > 60_000) { this.freed = Date.now(); this.turn({}, 'Changed the lock').catch(() => {}); } }
  /** The short name of a sealed change, by which a machine without the key lists what it has. */
  async mark(e) {
    while (e.mark == null) {
      const s = e.s, mark = b64(await sha256(toBytes(s))).slice(0, 12);
      if (e.s === s) e.mark = mark; // not erased or refilled while we waited
    }
    return e.mark;
  }

  async close() {
    this.over = true; this.files?.close(); clearInterval(this.beat); clearTimeout(this.tending); clearTimeout(this.packing); clearTimeout(this.telling); await Promise.allSettled([...this.coming, this.packed]); await this.next(() => this.save()); clearTimeout(this.later);
    if (this.links.size) await this.say('bye').catch(() => {});
    for (const l of [...this.links]) l.close();
  }
}
export { unb64 };
