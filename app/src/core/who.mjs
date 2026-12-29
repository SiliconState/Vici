// @ts-check
// Who is in, and what each may do. It is worked out from the history alone, so every copy that has the same changes gives the same
// answer, and nobody keeps a list that others have to believe.
//
// Four kinds of change decide it: "invite", "join" (with proof of an invite), "turn" (an admin changes the lock: takes people out,
// gives roles, cancels invites) and "leave". Copies are often apart, so things are done by people who could not know of each other.
// Two rules settle that:
//   - What someone did at the same moment as they were taken out does not count. Otherwise they could go on, and say it was before.
//   - When two admins take each other out at the same moment, the one who has been admin longer stays.
import { kindOf, later } from './state.mjs';
/** @import { Person } from '../../types/core' */

export const ROLES = /** @type {const} */ (['out', 'viewer', 'guest', 'member', 'admin']);
export const LEVEL = Object.fromEntries(ROLES.map((r, i) => [r, i]));
/** What only members change: the tools themselves, and what the canvas does by itself. Guests use what is there; viewers look. */
const shapes = (kind) => kind[0] === '_' && kind !== '_job' && kind !== '_said'; // what begins with _ is the canvas itself, for members; asking an agent for something and speaking in the chat are for guests too. Every other word is free: it is what the tools are made of
export const needs = (what, v) => (what === 'set' ? (Object.keys(v).some((id) => shapes(kindOf(id))) ? LEVEL.member : LEVEL.guest) : { invite: LEVEL.member, give: LEVEL.member, turn: LEVEL.admin, erase: LEVEL.admin }[what] ?? LEVEL.viewer);
/** A person's colour. It is put into the rules of a page, so it is one written in numbers, and nothing else. */
export const hue = (c) => (typeof c === 'string' && /^#([\da-f]{3}|[\da-f]{6})$/i.test(c) ? c : null);
export const ACTS = new Set(['join', 'invite', 'turn', 'leave']);

/** Of the events that `knows` holds, those that no other one came after. */
const newest = (events, knows) => { const seen = events.filter((x) => knows.has(x.e.id)); return seen.length < 2 ? seen : seen.filter((x) => !seen.some((y) => y !== x && y.e.knows.has(x.e.id))); };

export class Who {
  /** `before(e, act)`: whether change `e` is part of the past of `act`. */
  constructor(before) {
    this.before = before; this.start = null; this.turns = []; this.leaves = []; this.arrivals = [];
    this.joins = new Map(); this.valid = new Set(); this.on = new Map(); this.known = new Set();
    /** @type {Map<string, Person>} */ this.people = new Map();
    /** @type {Map<string, Person>} */ this.waiting = new Map();
    /** @type {(a: string, b: string) => boolean} */ this.senior = () => false;
  }
  get root() { return this.start?.by ?? null; }

  /** Takes note of a change that decides who is in. Its past is already here. */
  note(e) {
    this.known.add(e.id);
    if (e.do === 'turn') {
      e.names = new Map([...Object.entries(e.v.role).map(([pub, role]) => [pub, LEVEL[role] ?? 0]), ...e.v.out.map((pub) => [pub, 0])]);
      const mine = [...(e.by === this.root ? [{ e: this.start, level: 4 }] : []), ...this.turns.filter((t) => t.names.has(e.by)).map((t) => ({ e: t, level: t.names.get(e.by) }))], now = newest(mine, e.knows);
      if (now.length && now.every((x) => x.level === 4)) this.turns.push(e); // by someone who was no admin even in their own eyes, it never counts
    } else if (e.do === 'leave') this.leaves.push(e); else { if (e.do === 'join') { if (!e.after.length && (!this.start || later(e, this.start) < 0)) this.start = e; if (!this.joins.has(e.by)) this.joins.set(e.by, []); this.joins.get(e.by).push(e.id); } this.arrivals.push(e); }
  }

  /** Whether someone had come in, ever, as far as `knows` goes. */
  came(pub, knows) { return this.joins.get(pub)?.some((id) => knows.has(id)) ?? false; }

  /** Works everything out again. Called whenever one of these changes has come in; there are few of them. */
  settle(find) {
    const { start, root, before } = this, turns = [...this.turns].sort(later), naming = new Map(), on = (this.on = new Map()); let first = new Map();
    /** Whether `a` has been an admin longer than `b`. */
    const senior = (this.senior = (a, b) => { if (a === b || b === root) return false; if (a === root) return true; const x = first.get(a), y = first.get(b); return !!x && (!y || (x === y ? a < b : later(x, y) < 0)); });
    const put = (map, pub, e, level) => { if (!map.has(pub)) map.set(pub, []); map.get(pub).push({ e, level }); };
    if (start) put(naming, root, start, 4); for (const t of turns) for (const [pub, level] of t.names) put(naming, pub, t, level); for (const l of this.leaves) put(naming, l.by, l, 0);
    // Whether a turn counts hangs on what its author was then: on earlier turns, and on those that a more senior admin made at the same moment.
    let told = new Map(); const busy = new Set(), good = (t) => {
      if (t.do !== 'turn') return true; if (told.has(t)) return told.get(t); if (busy.has(t)) return false; busy.add(t);
      const mine = (naming.get(t.by) ?? []).filter((x) => x.e !== t), now = newest(mine.filter((x) => t.knows.has(x.e.id) && good(x.e)), t.knows);
      const ok = now.length > 0 && now.every((x) => x.level === 4) && !mine.some((x) => x.level < 4 && x.e.do === 'turn' && !t.knows.has(x.e.id) && senior(x.e.by, t.by) && !before(t, x.e) && good(x.e));
      busy.delete(t); told.set(t, ok); return ok;
    };
    // Who has been admin longer goes by the turns that count, and which of them count goes by who has been admin longer. So it is worked out anew until nothing changes: a turn without effect, written
    // later and dated back, makes nobody senior. Each time they are asked in the same order, and so every copy gets the same answers.
    this.valid = new Set(turns); for (let i = 0; i < 6; i++) {
      first = new Map(); for (const t of turns) if (this.valid.has(t)) for (const [pub, level] of t.names) if (level === 4 && !first.has(pub)) first.set(pub, t);
      told = new Map(); const was = this.valid; this.valid = new Set([...turns].sort((a, b) => (senior(a.by, b.by) ? -1 : senior(b.by, a.by) ? 1 : later(a, b))).filter(good)); if (this.valid.size === was.size && [...this.valid].every((t) => was.has(t))) break;
    }

    if (start) put(on, root, start, 4); for (const t of turns) if (this.valid.has(t)) for (const [pub, level] of t.names) put(on, pub, t, level); for (const l of this.leaves) put(on, l.by, l, 0);
    /** @type {Map<string, Person>} */
    const all = new Map();
    for (const e of [...this.arrivals].sort(later)) {
      if (e.do === 'invite') { e.open = this.level(e.by, e) >= needs('invite'); continue; }
      const i = typeof e.v.via === 'string' ? find(e.v.via) : null, comes = e !== start && !!i?.open && this.level(e.by, e) === 0 && !this.shut(i, e); if (comes) put(on, e.by, e, LEVEL[i.v.role]);
      const p = all.get(e.by); if (p && this.level(e.by, e) === 0) continue; const kind = i?.v.kind ?? null, host = i && all.get(i.by);
      // A device link says a name but doesn't choose one. On rejoining, keep the last
      // choice made on this device to compare with those made on the others below.
      const said = e.v.name.slice(0, 60), inherited = comes && kind === 'device';
      const keep = inherited && p?.in && p.named ? p : null;
      // Whose machine or device it is comes from the invite it first came with.
      all.set(e.by, { pub: e.by, since: e.at, ...(!p || (comes && !p.in) ? { ...p, machine: kind === 'machine' || kind === 'agent', agent: kind === 'agent' && (i.v.name ?? true), device: kind === 'device' && (i.v.name === 'copy' ? 'copy' : true), owner: kind ? host?.owner ?? i.by : null, by: i?.by ?? null } : p),
        in: comes || e === start || p?.in === true, box: e.v.box, said, name: keep ? keep.name : said,
        color: keep ? keep.color : hue(e.v.color), named: inherited ? keep?.named ?? null : e });
    }
    this.people = new Map(); this.waiting = new Map(); // waiting: came with a link that had just stopped working. An admin may still let them in
    for (const p of all.values()) { const now = newest(on.get(p.pub) ?? [], this.known); if (!now.length) { this.waiting.set(p.pub, p); continue; } p.role = ROLES[Math.min(...now.map((x) => x.level))]; this.people.set(p.pub, p); }
    // Two may have chosen one name, and the tools know people by theirs: whoever came later is shown with a number, the same in every copy. It stays theirs when the other one leaves.
    // All devices of one person go by one name, the one that was chosen last on any of them. Whoever has lost the device they began with, and has taken it out, is still here: another one stands for them in the list then.
    const taken = new Set(), those = [...this.people.values()], firstOf = (p) => (p.device ? this.people.get(p.owner) : null);
    for (const p of those) {
      const first = firstOf(p);
      if (first && p.named && (!first.named || later(p.named, first.named) > 0)) Object.assign(first, { name: p.name, color: p.color, named: p.named });
    }
    for (const copy of [false, true]) for (const p of those) { const first = firstOf(p); if (p.role !== 'out' && first?.role === 'out' && !first.speaks && (p.device === 'copy') === copy) first.speaks = p.pub; }
    for (const p of those) { if (p.machine || p.device) continue; p.called = p.name; for (let n = 2; taken.has(p.name.toLowerCase()); n++) p.name = `${p.called} ${n}`; taken.add(p.name.toLowerCase()); } for (const p of those) { const first = firstOf(p); if (first) Object.assign(p, { name: first.name, color: first.color, called: first.called }); }
  }

  /** What someone may do at change `e`: by the newest that `e` knew of, the strictest when several are newest. What happened at the same
   * moment, and `e` could not know of, only ever takes away. */
  level(pub, e) {
    const all = this.on.get(pub); if (!all) return 0;
    let level = Math.min(...newest(all, e.knows).map((x) => x.level)); if (!Number.isFinite(level)) return 0;
    for (const x of all) if (x.level < level && x.e.do !== 'join' && !e.knows.has(x.e.id) && !this.before(e, x.e)) level = x.level;
    return level;
  }
  /** Whether a change has its effect. */
  counts(e) { return e.do === 'turn' ? this.valid.has(e) : e.do === 'invite' ? e.open === true : this.level(e.by, e) >= needs(e.do, e.v); }
  /** Whether an invite no longer worked when `j` used it, or does not now. Taking anyone out ends all that were made until then: that person may have seen any of them. */
  shut(i, j = null) {
    const over = (x) => !i.knows.has(x.id) && !(j && this.before(j, x));
    for (const t of this.valid) if ((t.v.out.length || t.v.cancel.includes(i.v.p) || (t.names.get(i.by) ?? 4) < LEVEL.member) && over(t)) return true;
    return this.leaves.some((l) => l.by === i.by && over(l));
  }
  invites() { return this.arrivals.filter((e) => e.do === 'invite' && e.open && !this.shut(e)); }
  role(pub) { return this.people.get(pub)?.role ?? 'out'; }
  /** Those who are admins, longest first. */
  admins() { return [...this.people.values()].filter((p) => p.role === 'admin').map((p) => p.pub).sort((a, b) => (this.senior(a, b) ? -1 : 1)); }
}
