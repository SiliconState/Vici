// Heavy work, shared between the computers of everyone who is here. A tool gives a list and a function; each item is worked on
// wherever there is room, and what comes back is put together here. Whoever helps may leave at any moment, be slow, or be wrong:
// nothing depends on any computer but the one that asked. This file says who does what; `engine` is what runs the work, sealed off.
//
//   ask  -> someone who has not said yet whether they help     work -> the function, and what every item needs
//   do   -> items                                              did  <- their answers
//   end  -> it is over                                         no   <- not from me
import { b64, unb64 } from './bytes.mjs'; import { TOO_DEEP, trim } from './deep.mjs';

// --- values on their way: JSON, with room for what JSON leaves out, and for numbers in bulk
const BULK = Object.fromEntries([Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array, DataView].map((T) => [T.name, T])), IS = '\u0000';
const flat = (x) => {
  if (x === null || typeof x === 'string' || typeof x === 'boolean') return x; const as = (is, d) => ({ [IS]: is, d });
  if (typeof x === 'number') return Number.isFinite(x) && !Object.is(x, -0) ? x : as('number', Object.is(x, -0) ? '-0' : String(x));
  if (x === undefined) return as('nothing'); if (typeof x === 'bigint') return as('bigint', String(x)); if (typeof x !== 'object') throw Error('Only numbers, text, lists, objects and typed arrays can be sent.');
  if (Array.isArray(x)) return Array.from(x, (v, i) => i in x ? flat(v) : as('gap')); if (x instanceof Date) return as('date', flat(x.getTime())); if (x instanceof Map) return as('map', [...x].map(flat)); if (x instanceof Set) return as('set', [...x].map(flat));
  if (x instanceof ArrayBuffer) return as('buffer', b64(new Uint8Array(x))); if (ArrayBuffer.isView(x)) return as(BULK[x.constructor.name] ? x.constructor.name : 'buffer', b64(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)));
  const entries = Object.entries(x).map(([k, v]) => [k, flat(v)]); return Object.hasOwn(x, IS) ? as('object', entries) : Object.fromEntries(entries);
};
const full = (x) => {
  if (x === null || typeof x !== 'object') return x; if (Array.isArray(x)) { const a = new Array(x.length); for (let i = 0; i < x.length; i++) if (x[i]?.[IS] !== 'gap') a[i] = full(x[i]); return a; } if (!(IS in x)) return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, full(v)]));
  const { [IS]: is, d } = x, bytes = () => { const u = unb64(d); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); }; if (Object.hasOwn(BULK, is)) return new BULK[is](bytes());
  return { number: () => Number(d), bigint: () => BigInt(d), date: () => new Date(full(d)), object: () => Object.fromEntries(d.map(([k, v]) => [k, full(v)])), map: () => new Map(d.map(full)), set: () => new Set(d.map(full)), buffer: bytes }[is]?.();
};
export const pack = (x) => JSON.stringify(flat(x)), unpack = (s) => { const x = JSON.parse(s); if (trim(x, s, true)) throw Error(TOO_DEEP); return full(x); };

/** Whether two answers are the same, as far as computers agree: the last digits may differ from one kind of browser to another. */
export function alike(a, b) {
  if (Object.is(a, b)) return true; if (typeof a === 'number' && typeof b === 'number') return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-3);
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object' || a.constructor !== b.constructor) return false;
  if (a instanceof DataView) return alike(new Int8Array(a.buffer, a.byteOffset, a.byteLength), new Int8Array(b.buffer, b.byteOffset, b.byteLength));
  if (ArrayBuffer.isView(a) || Array.isArray(a)) { if (a.length !== b.length) return false; const slack = a instanceof Uint8ClampedArray || a instanceof Uint8Array ? 1 : 0; for (let i = 0; i < a.length; i++) if (!(slack ? Math.abs(a[i] - b[i]) <= slack : a instanceof Float32Array ? Object.is(a[i], b[i]) || Number.isFinite(a[i]) && Math.abs(a[i] - b[i]) <= 1e-5 * Math.max(Math.abs(a[i]), 1e-3) : (i in a) === (i in b) && alike(a[i], b[i]))) return false; return true; }
  if (a instanceof ArrayBuffer) return alike(new Uint8Array(a), new Uint8Array(b)); if (a instanceof Date) return Object.is(+a, +b); if (a instanceof Map || a instanceof Set) return alike([...a], [...b]);
  const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => Object.hasOwn(b, x) && alike(a[x], b[x]));
}

const PIECE = 300_000, WAY = 12_000_000, KEEP = 64_000_000, WARM = 20_000, LONG = 120_000, id = () => b64(crypto.getRandomValues(new Uint8Array(9)));
/** Somebody may come and go several times while one job runs. Each time has a number of its own, so that nothing from the time before counts. */
const jobOf = (j) => j.split('.', 1)[0];

export class Crew {
  /** engine({ code, data, cores, key }): something that runs the work on this computer, as { run(tasks) -> [{ got: [[k, value, error?]], ms }], load({ code, data }), stop() }.
   * cores(own): how many of this computer's cores work, for its owner or for others. helps(by): whether it works for them. near(by): another program on this same computer.
   * pool: all of these on one computer, for what it gives to others is shared out among all whom it helps. turn(): resolves to a way to give the turn back, or to null when others are being helped from elsewhere here. */
  constructor(space, { engine, cores = () => 1, helps = () => false, near = () => false, pool = new Set(), turn = async () => () => {} }) {
    Object.assign(this, { space, engine, cores, helps, near, pool, turn, jobs: new Map(), helping: new Map(), warm: new Map(), parts: new Map(), ended: new Set(), slow: new Set(), hooks: { ask: [], change: [] } }); pool.add(this);
    this.offs = [space.on('say:crew', (d, f) => this.hear(d, f)), space.on('left', (sid) => this.left(sid)), space.on('people', () => { for (const j of this.jobs.values()) j.look(); })];
  }
  on(what, run) { this.hooks[what].push(run); return () => { this.hooks[what] = this.hooks[what].filter((x) => x !== run); }; }
  tell(what, x) { for (const run of this.hooks[what]) run(x); }
  close() { this.closed = true; this.pool.delete(this); clearTimeout(this.sweeping); this.parts.clear(); this.ended.clear(); this.offs.forEach((off) => off()); for (const j of [...this.jobs.values()]) j.stop(); for (const h of [...this.helping.values()]) this.drop(h); for (const w of this.warm.values()) { clearTimeout(w.timer); w.engine.stop(); } this.warm.clear(); }
  own(by) { const { space } = this, top = (p) => space.self(space.people.get(p)?.machine ? space.people.get(p).owner ?? p : p); return top(by) === top(space.me.pub); }

  // --- messages, in pieces that every machine between two people passes on
  send(to, j, what, x) { const text = pack(x), part = id(), of = Math.ceil(text.length / PIECE) || 1; for (let i = 0; i < of; i++) this.space.say('crew', { j, what, part, i, of, t: text.slice(i * PIECE, (i + 1) * PIECE) }, to).catch(() => {}); return text.length; }
  hear(d, { by, sid }) {
    if (!d || typeof d.j !== 'string' || d.j.length > 40 || typeof d.t !== 'string' || !Number.isInteger(d.of) || !Number.isInteger(d.i) || !(d.of > 0 && d.of <= KEEP / PIECE) || !(d.i >= 0 && d.i < d.of)) return; let text = d.t;
    const k = `${sid}|${d.j}`, job = this.jobs.get(jobOf(d.j)), h = this.helping.get(k); if (this.ended.has(k) || (d.what === 'did' && !job?.asked(sid, d.j))) return;
    if ((d.what === 'work' && h) || (['work', 'do'].includes(d.what) && !h && !this.may(by))) return this.refuse(k, sid, d.j); // before any of it is laid by
    if (d.of > 1) { if (!['work', 'do', 'did'].includes(d.what)) return; text = this.whole(k, d, this.space.self(by), sid); if (text === null) return; }
    let x; try { x = unpack(text); } catch { return; }
    if (d.what === 'did') job.came(sid, x, d.j); else if (d.what === 'no') job?.leave(sid, d.j); else if (d.what === 'ask') this.tell('ask', { by, sid, name: String(x?.name ?? '').slice(0, 60) });
    else if (d.what === 'end') { this.forget(sid, d.j); this.over(k); if (h) this.drop(h); } else if (d.what === 'work') this.help(k, { j: d.j, by, sid, x }); else if (d.what === 'do') { if (h) this.work(h, x); else this.early(k, d, by, sid, x, text.length); }
  }
  /** Puts together what came in pieces. Null as long as some are missing. */
  whole(job, d, who, sid) {
    const k = `${sid}|${d.part}`, p = this.parts.get(k) ?? { sid, who, job, j: d.j, what: d.what, of: d.of, size: 0, n: 0, all: [] }; if (p.of !== d.of || p.all[d.i] !== undefined) return null; p.all[d.i] = d.t; p.n++;
    if (!this.lay(k, p, d.t.length)) return null; if (p.n === p.of) { this.parts.delete(k); return p.all.join(''); } return null;
  }
  /** Items may overtake the work they belong to, all of it or its last pieces, when a quicker line opens between two people just then. They wait for it here. */
  early(k, d, by, sid, x, size) { const at = `${sid}|early ${d.j}`, p = this.parts.get(at) ?? { sid, who: this.space.self(by), job: k, j: d.j, what: 'do', size: 0, all: [] }; if (p.all.length < 200) { p.all.push(x); this.lay(at, p, size); } }
  /** What is laid by has its limits, for each person and for all, and does not wait for ever. */
  lay(k, p, size) {
    p.size += size; p.at = performance.now(); this.parts.set(k, p); let all = 0, own = 0, n = 0; for (const x of this.parts.values()) { all += x.size; if (x.who === p.who) { own += x.size; n++; } } if (own > 1.5 * KEEP || n > 300 || all > 3 * KEEP) { this.forget(p.sid); return false; }
    if (!this.sweeping) this.sweep(); return true;
  }
  /** The last part may arrive just before a sweep. Do not wait for new traffic. */
  sweep() {
    const now = performance.now(); let next = Infinity;
    for (const [k, p] of this.parts) if (p.at + LONG <= now) this.parts.delete(k); else next = Math.min(next, p.at + LONG);
    this.sweeping = this.parts.size ? setTimeout(() => this.sweep(), Math.ceil(next - now)) : null;
    this.sweeping?.unref?.();
  }
  /** Once, and from then on nothing about that is heard any more. */
  refuse(k, sid, j) { if (!this.helping.has(k)) this.over(k); this.send(sid, j, 'no', {}); }
  over(k) { this.ended.add(k); if (this.ended.size > 512) this.ended.delete(this.ended.values().next().value); }
  forget(sid, j = null) { for (const [k, p] of this.parts) if ((!sid || p.sid === sid) && (!j || p.j === j || jobOf(p.j) === j)) this.parts.delete(k); }
  left(sid) { this.forget(sid); for (const j of this.jobs.values()) j.leave(sid); for (const h of [...this.helping.values()]) if (h.sid === sid) this.drop(h); }

  // --- helping somebody
  /** Whether this computer works for them now. Whoever may only look on has no work done by others, only by computers of their own. */
  may(by) { return this.space.inside(by) && this.helps(by) && (this.own(by) || (this.space.takesPart(by) && this.others().length < 2 && !this.slow.has(this.space.self(by)))); }
  /** Everybody else whom this computer helps, in whatever canvas. */
  others() { return [...this.pool].flatMap((c) => [...c.helping.values()].filter((h) => !h.own)); }
  /** What each of the others gets: together no more than there is for all of them. */
  part() { return Math.max(1, Math.floor(this.cores(false) / Math.max(1, this.others().length))); }
  async help(k, { j, by, sid, x }) {
    const at = `${sid}|early ${j}`, first = this.parts.get(at)?.all ?? []; this.parts.delete(at);
    if (typeof x?.code !== 'string' || this.helping.has(k) || !this.may(by)) return this.refuse(k, sid, j);
    const own = this.own(by), h = { k, j, by, sid, own, name: String(x.name ?? '').slice(0, 60), done: 0, late: 0, engine: null, back: null }; this.helping.set(k, h);
    h.engine = (async () => { if (!own) { const back = await this.turn(); if (!back) throw Error('not now'); if (this.helping.get(k) !== h) { back(); throw Error('over'); } h.back = back; } return this.start({ code: x.code, data: x.data, cores: own ? this.cores(true) : this.part(), limit: own ? 0 : LONG, key: `${sid}|${x.code}` }); })();
    this.divide(); this.tell('change'); h.engine.catch(() => { this.send(sid, j, 'no', {}); this.drop(h); }); for (const t of first) this.work(h, t);
  }
  /** Somebody else has come or gone: what there is for others is shared out anew. */
  divide() { const n = this.part(); for (const h of this.others()) if (h.cores !== n) { h.cores = n; h.engine?.then((w) => w.engine.share?.(n), () => {}); } }
  async work(h, x) {
    if (!Array.isArray(x?.tasks)) return; const e = await h.engine.catch(() => null); if (!e || this.helping.get(h.k) !== h) return;
    try { const r = await e.engine.run(x.tasks); if (this.helping.get(h.k) !== h) return; if (r.late && ++h.late > 2) { this.slow.add(this.space.self(h.by)); return this.drop(h, true); } /* it never ends, or is nothing for somebody else's computer */ h.done += x.tasks.length; this.send(h.sid, h.j, 'did', { ...r, b: x.b }); this.tell('change'); } catch { if (this.helping.get(h.k) === h) { e.broken = true; this.drop(h, true); } }
  }
  /** Stops helping. `say`: and tells them. */
  drop(h, say = false) { if (this.helping.get(h.k) !== h) return; this.helping.delete(h.k); if (say) this.send(h.sid, h.j, 'no', {}); h.engine?.then((e) => this.rest(e), () => {}).then(() => h.back?.()); this.divide(); this.tell('change'); }

  /** An engine that is still warm from the same work, or a new one. */
  async start({ code, data, cores, limit = 0, key }) { const w = this.warm.get(key), work = { code, data, cores, limit }; if (w) { this.warm.delete(key); clearTimeout(w.timer); if (!w.engine.dead) try { await w.engine.load(work); return w; } catch (e) { w.engine.stop(); throw e; } } const e = await this.engine(work); return { engine: e, key }; }
  /** Kept a little while: someone who looks around in a picture asks again and again. */
  rest(w) { if (this.closed || w.broken || this.warm.has(w.key) || this.warm.size > 3) return w.engine.stop(); w.engine.idle?.(); w.timer = setTimeout(() => { if (this.warm.get(w.key) === w) this.warm.delete(w.key); w.engine.stop(); }, WARM); w.timer.unref?.(); this.warm.set(w.key, w); }

  // --- asking for help
  /** Works on every item, here and wherever somebody helps. onGot([[i, answer], ...], { done, of, helpers }) is told as they come; if one turns out
   * to be wrong, it is told again. alone(): whether it is only for this computer, as long as that holds. */
  spread({ code, items, data, name = 'Work', onGot = null, alone = () => false, key = '' }) {
    const { space } = this, j = id(), n = items.length, from = new Array(n), seats = new Map(), given = new Map(), checks = []; let next = 0, spare = [], done = 0, turns = 0, over = false, wide = false, loose = false, open = [], told = null, asked = new Set(), mine = null, checking = 0; const began = Date.now();
    let ok, no; const all = new Promise((a, b) => { ok = a; no = b; });
    const end = (e = null) => { if (over) return; over = true; clearInterval(clock); clearTimeout(told); this.jobs.delete(j); this.forget(null, j); for (const s of seats.values()) if (s.sid) this.send(s.sid, s.j, 'end', {}); mine?.then((w) => (e ? w.engine.stop() : this.rest(w)), () => {}); this.tell('change'); if (e) no(e); else { show(); ok(); } };
    const show = () => { clearTimeout(told); told = null; const got = open; open = []; if (!got.length && !over) return; this.tell('change'); try { onGot?.(got, { done, of: n, helpers: [...seats.values()].filter((s) => s.sid && s.good).map((s) => s.name) }); } catch (e) { if (over) no(e); else end(e); } };
    const put = (k, value, seat) => { given.delete(k); from[k] = seat; done++; seat.good = true; open.push([k, value, seat.name]); told ??= setTimeout(show, 30); };
    /** What is to be worked on next. When everything is given out, what is taking long somewhere else is given a second time: whoever is first counts. */
    const take = (seat) => {
      const per = seat.ms ?? this.pace(seats), most = Math.max(1, Math.min(500, Math.ceil((n - done) / 3 / this.hands(seats)), per === null ? 1 : Math.floor((seat.sid ? 400 : 120) / Math.max(per, 0.01)))), ks = [];
      while (ks.length < most) { const k = spare.length ? spare.pop() : next < n ? next++ : null; if (k === null) break; if (from[k] === undefined && !ks.includes(k)) ks.push(k); }
      if (!ks.length) for (const [k, g] of given) { if (ks.length >= most) break; if (from[k] === undefined && (!seat.sid || g.seats.size === 1) && !g.seats.has(seat) && Date.now() - g.at > Math.max(1500, 3 * (per ?? 0))) ks.push(k); }
      for (const k of ks) { const g = given.get(k) ?? { seats: new Set(), at: Date.now() }; g.seats.add(seat); given.set(k, g); } return ks;
    };
    const fill = (seat) => { if (over || seat.gone) return; while (seat.flying.size < (seat.sid ? seat.cores * 2 + 1 : seat.cores) && (seat.way < WAY || !seat.flying.size)) { const ks = take(seat); if (!ks.length) return; const b = ++seat.b; seat.flying.set(b, { ks, size: 0 }); seat.give(b, ks.map((k) => [k, items[k]])); } };
    const free = (seat, ks) => { for (const k of ks) { const g = given.get(k); g?.seats.delete(seat); if (g && !g.seats.size) given.delete(k); if (from[k] === undefined) spare.push(k); } }, round = () => { for (const s of seats.values()) fill(s); };
    const came = (seat, { b, got, ms }) => {
      const f = seat.flying.get(b); if (over || !f || seat.gone || !Array.isArray(got)) return; seat.flying.delete(b); seat.way -= f.size; if (Number.isFinite(ms) && ms >= 0) { const per = Math.min(ms, LONG) / f.ks.length; seat.ms = seat.ms === undefined ? per : seat.ms * 0.7 + per * 0.3; } const left = new Set(f.ks), fresh = [];
      for (const [k, value, wrong] of got) { if (!left.delete(k)) continue; if (wrong !== undefined) { if (!seat.sid) return end(Error(String(wrong))); left.add(k); seat.fails = (seat.fails ?? 0) + 1; continue; } if (from[k] === undefined) { put(k, value, seat); fresh.push([k, value]); } }
      free(seat, left); if (seat.fails > 2) { gone.add(seat.sid); leave(seat); } // it fails there; whether it fails here too will show
      if (seat.sid && !seat.own && !loose && fresh.length && (!seat.checked || Math.random() < 0.04)) { seat.checked = true; const [k, value] = fresh[Math.floor(Math.random() * fresh.length)]; checks.push({ k, value, seat }); check(); }
      if (!wide && !alone() && (n - done) * (this.pace(seats) ?? 0) / this.hands(seats) > 1200) { wide = true; look(); } settle(); round();
    };
    /** Now and then an answer from someone else is worked out again here. If it is another one, nothing they sent counts. */
    const check = async () => {
      if (checking || !checks.length || over) return; checking = 1; const { k, value, seat } = checks.shift(), again = async () => (await (await mine).engine.run([[k, items[k]]])).got[0]?.[1];
      try { const a = await again(); if (!over && !alike(a, value)) { if (alike(a, await again()) && !over) { leave(seat, true); this.tell('change', { wrong: seat.name }); } else loose = true; } } catch { /* it fails here: that will show */ } checking = 0; settle(); check(); // work that differs each time cannot be checked
    };
    const settle = () => { if (!over && done === n && !checking && !checks.length) end(); };
    const leave = (seat, wrong = false) => {
      if (!seat.gone) { seat.gone = true; seats.delete(seat.sid); this.send(seat.sid, seat.j, 'end', {}); for (const f of seat.flying.values()) free(seat, f.ks); }
      if (wrong) { gone.add(seat.sid); for (let k = 0; k < n; k++) if (from[k] === seat) { from[k] = undefined; done--; spare.push(k); } for (let i = checks.length; i--;) if (checks[i].seat === seat) checks.splice(i, 1); } round();
    };
    /** Looks who could help. */
    const look = () => {
      if (!wide || over || alone()) return;
      for (const s of space.present) {
        const own = this.own(s.by), { crew, all } = s.offers ?? {}, cores = Math.min(64, Math.floor(Number(!own && typeof all === 'number' ? all : crew) || 0)); if (s.kind === 'tab' || !(cores > 0) || seats.has(s.sid) || gone.has(s.sid) || this.near(s.by) || !space.inside(s.by)) continue; const p = space.people.get(s.by), who = p?.device ? space.people.get(space.self(s.by))?.name : p?.name;
        if (!own && !all) { if (!p.machine && !asked.has(s.sid)) { asked.add(s.sid); this.send(s.sid, j, 'ask', { name }); } continue; }
        const seat = { j: `${j}.${++turns}`, sid: s.sid, by: s.by, own, name: who ?? 'Someone', cores, flying: new Map(), b: 0, way: 0 }; seat.give = (b, tasks) => { const size = this.send(s.sid, seat.j, 'do', { b, tasks }); seat.flying.get(b).size = size; seat.way += size; }; seats.set(s.sid, seat); this.send(s.sid, seat.j, 'work', { code, data, name }); fill(seat); this.tell('change');
      }
    };
    const gone = new Set(), here = { sid: null, cores: this.cores(true), flying: new Map(), b: 0, way: 0, name: null, good: false }; seats.set('', here); here.give = (b, tasks) => { mine.then((w) => !over && w.engine.run(tasks)).then((r) => { if (!over) came(here, { b, got: r.got, ms: r.ms }); }).catch((e) => end(e)); };
    let clock;
    if (n) {
      mine = this.start({ code, data, cores: here.cores + 1, key: `${key}|${code}` });
      mine.catch((e) => end(e));
      clock = setInterval(() => { if (!wide && !alone() && Date.now() - began > 1500) { wide = true; look(); } round(); }, 500);
      clock.unref?.();
    }
    const job = { id: j, name, look, asked: (sid, as) => seats.get(sid)?.j === as, stop: () => end(Object.assign(Error('Stopped.'), { name: 'AbortError' })), came: (sid, x, as) => { const s = seats.get(sid); if (s?.j === as) came(s, x ?? {}); }, /** `no`: they said so, about this job or their part in it. Without it their line has ended, and they may be back. */ leave: (sid, no = null) => { const s = seats.get(sid); if (no !== null && no !== j && no !== s?.j) return; if (no !== null) gone.add(sid); if (s) leave(s); }, get state() { return { name, done, of: n, helpers: [...seats.values()].filter((s) => s.sid).map((s) => s.name) }; } };
    this.jobs.set(j, job); this.tell('change'); if (!n) end(); else fill(here); return Object.assign(all, { stop: job.stop, id: j });
  }
  hands(seats) { let n = 0; for (const s of seats.values()) n += s.cores; return n; }
  pace(seats) { const all = [...seats.values()].map((s) => s.ms).filter((x) => x !== undefined); return all.length ? all.reduce((a, b) => a + b, 0) / all.length : null; }
}
