// Heavy work, shared between the computers of everyone who is here. A tool gives a list and a function; each item is worked on
// wherever there is room, and what comes back is put together here. Whoever helps may leave at any moment, be slow, or be wrong:
// nothing depends on any computer but the one that asked. This file says who does what; `engine` is what runs the work, sealed off.
//
//   ask  -> someone who has not said yet whether they help     work -> the function, and what every item needs
//   do   -> items                                              did  <- their answers
//   end  -> it is over                                         no   <- not from me
import { b64, unb64 } from './bytes.mjs'; import { LEVEL } from './who.mjs';

// --- values on their way: JSON, with room for what JSON leaves out, and for numbers in bulk
const BULK = Object.fromEntries([Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array].map((T) => [T.name, T])), IS = '\u0000';
const flat = (x) => {
  if (x === null || typeof x === 'string' || typeof x === 'boolean') return x; const as = (is, d) => ({ [IS]: is, d });
  if (typeof x === 'number') return Number.isFinite(x) && !Object.is(x, -0) ? x : as('number', Object.is(x, -0) ? '-0' : String(x));
  if (x === undefined) return as('nothing'); if (typeof x === 'bigint') return as('bigint', String(x)); if (typeof x !== 'object') throw Error('Only numbers, text, lists, objects and typed arrays can be sent.');
  if (Array.isArray(x)) return Array.from(x, flat); if (x instanceof Date) return as('date', x.getTime()); if (x instanceof Map) return as('map', [...x].map(flat)); if (x instanceof Set) return as('set', [...x].map(flat));
  if (x instanceof ArrayBuffer) return as('buffer', b64(new Uint8Array(x))); if (ArrayBuffer.isView(x)) return as(BULK[x.constructor.name] ? x.constructor.name : 'buffer', b64(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)));
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, flat(v)]));
};
const full = (x) => {
  if (x === null || typeof x !== 'object') return x; if (Array.isArray(x)) return x.map(full); if (!(IS in x)) return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, full(v)]));
  const { [IS]: is, d } = x, bytes = () => { const u = unb64(d); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); }; if (Object.hasOwn(BULK, is)) return new BULK[is](bytes());
  return { number: () => Number(d), bigint: () => BigInt(d), date: () => new Date(d), map: () => new Map(d.map(full)), set: () => new Set(d.map(full)), buffer: bytes }[is]?.();
};
export const pack = (x) => JSON.stringify(flat(x)), unpack = (s) => full(JSON.parse(s));

/** Whether two answers are the same, as far as computers agree: the last digits may differ from one kind of browser to another. */
export function alike(a, b) {
  if (Object.is(a, b)) return true; if (typeof a === 'number' && typeof b === 'number') return a === b || Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-3);
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object' || a.constructor !== b.constructor) return false;
  if (ArrayBuffer.isView(a) || Array.isArray(a)) { if (a.length !== b.length) return false; const slack = a instanceof Uint8ClampedArray || a instanceof Uint8Array ? 1 : 0; for (let i = 0; i < a.length; i++) if (!(slack ? Math.abs(a[i] - b[i]) <= slack : a instanceof Float32Array ? Math.abs(a[i] - b[i]) <= 1e-5 * Math.max(Math.abs(a[i]), 1e-3) || Object.is(a[i], b[i]) : alike(a[i], b[i]))) return false; return true; }
  if (a instanceof ArrayBuffer) return alike(new Uint8Array(a), new Uint8Array(b)); if (a instanceof Date) return +a === +b; if (a instanceof Map || a instanceof Set) return alike([...a], [...b]);
  const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => Object.hasOwn(b, x) && alike(a[x], b[x]));
}

const PIECE = 300_000, WAY = 12_000_000, KEEP = 64_000_000, WARM = 20_000, id = () => b64(crypto.getRandomValues(new Uint8Array(9)));

export class Crew {
  /** engine({ code, data, cores, key }): something that runs the work on this computer, as { run(tasks) -> [{ got: [[k, value, error?]], ms }], load({ code, data }), stop() }.
   * cores(own): how many of this computer's cores work, for its owner or for others. helps(by): whether it works for them. near(by): another program on this same computer. */
  constructor(space, { engine, cores = () => 1, helps = () => false, near = () => false }) {
    Object.assign(this, { space, engine, cores, helps, near, jobs: new Map(), helping: new Map(), warm: new Map(), parts: new Map(), hooks: { ask: [], change: [] } });
    this.offs = [space.on('say:crew', (d, f) => this.hear(d, f)), space.on('left', (sid) => this.left(sid)), space.on('people', () => { for (const j of this.jobs.values()) j.look(); })];
  }
  on(what, run) { this.hooks[what].push(run); return () => { this.hooks[what] = this.hooks[what].filter((x) => x !== run); }; }
  tell(what, x) { for (const run of this.hooks[what]) run(x); }
  close() { this.offs.forEach((off) => off()); for (const j of [...this.jobs.values()]) j.stop(); for (const h of [...this.helping.values()]) this.drop(h); for (const w of this.warm.values()) { clearTimeout(w.timer); w.engine.stop(); } this.warm.clear(); }
  own(by) { const { space } = this, top = (p) => space.self(space.people.get(p)?.machine ? space.people.get(p).owner ?? p : p); return top(by) === top(space.me.pub); }

  // --- messages, in pieces that every machine between two people passes on
  send(to, j, what, x) { const text = pack(x), part = id(), of = Math.ceil(text.length / PIECE) || 1; for (let i = 0; i < of; i++) this.space.say('crew', { j, what, part, i, of, t: text.slice(i * PIECE, (i + 1) * PIECE) }, to).catch(() => {}); return text.length; }
  hear(d, { by, sid }) {
    if (!d || typeof d.j !== 'string' || d.j.length > 40 || typeof d.t !== 'string' || !(d.of > 0 && d.of <= KEEP / PIECE) || !(d.i >= 0 && d.i < d.of)) return; let text = d.t;
    if (d.of > 1) { const k = `${sid}|${d.part}`, p = this.parts.get(k) ?? { sid, size: 0, n: 0, all: [] }; if (p.all[d.i] !== undefined) return; p.all[d.i] = text; p.n++; p.size += text.length; this.parts.set(k, p); let held = 0; for (const x of this.parts.values()) if (x.sid === sid) held += x.size; if (held > 2 * KEEP) return this.forget(sid); if (p.n < d.of) return; this.parts.delete(k); text = p.all.join(''); }
    let x; try { x = unpack(text); } catch { return; } const job = this.jobs.get(d.j), k = `${sid}|${d.j}`, h = this.helping.get(k);
    if (d.what === 'did') job?.came(sid, x); else if (d.what === 'no') job?.leave(sid, true); else if (d.what === 'ask') this.tell('ask', { by, sid, name: String(x?.name ?? '').slice(0, 60) });
    else if (d.what === 'end') { if (h) this.drop(h); } else if (d.what === 'work') this.help(k, { j: d.j, by, sid, x }); else if (d.what === 'do') { if (h) this.work(h, x); else this.send(sid, d.j, 'no', {}); }
  }
  forget(sid) { for (const [k, p] of this.parts) if (p.sid === sid) this.parts.delete(k); }
  left(sid) { this.forget(sid); for (const j of this.jobs.values()) j.leave(sid); for (const h of [...this.helping.values()]) if (h.sid === sid) this.drop(h); }

  // --- helping somebody
  async help(k, { j, by, sid, x }) {
    const may = typeof x?.code === 'string' && this.space.inside(by) && LEVEL[this.space.people.get(this.space.self(by))?.role] >= LEVEL.guest && this.helps(by); if (!may || this.helping.has(k) || [...this.helping.values()].filter((h) => !h.own).length >= 2) return void this.send(sid, j, 'no', {});
    const own = this.own(by), h = { k, j, by, sid, own, name: String(x.name ?? '').slice(0, 60), done: 0, engine: null }; this.helping.set(k, h); h.engine = this.start({ code: x.code, data: x.data, cores: this.cores(own), key: `${sid}|${x.code}` }); this.tell('change'); h.engine.catch(() => { this.send(sid, j, 'no', {}); this.drop(h); });
  }
  async work(h, x) {
    if (!Array.isArray(x?.tasks)) return; const e = await h.engine.catch(() => null); if (!e || this.helping.get(h.k) !== h) return;
    try { const r = await e.engine.run(x.tasks); if (this.helping.get(h.k) !== h) return; h.done += x.tasks.length; this.send(h.sid, h.j, 'did', { ...r, b: x.b }); this.tell('change'); } catch { e.broken = true; this.drop(h, true); }
  }
  /** Stops helping. `say`: and tells them. */
  drop(h, say = false) { if (this.helping.get(h.k) !== h) return; this.helping.delete(h.k); if (say) this.send(h.sid, h.j, 'no', {}); h.engine?.then((e) => this.rest(e), () => {}); this.tell('change'); }

  /** An engine that is still warm from the same work, or a new one. */
  async start({ code, data, cores, key }) { const w = this.warm.get(key); if (w) { this.warm.delete(key); clearTimeout(w.timer); if (!w.engine.dead) { await w.engine.load({ code, data, cores }); return w; } } const e = await this.engine({ code, data, cores }); return { engine: e, key }; }
  /** Kept a little while: someone who looks around in a picture asks again and again. */
  rest(w) { if (w.broken || this.warm.has(w.key) || this.warm.size > 3) return w.engine.stop(); w.engine.idle?.(); w.timer = setTimeout(() => { if (this.warm.get(w.key) === w) this.warm.delete(w.key); w.engine.stop(); }, WARM); w.timer.unref?.(); this.warm.set(w.key, w); }

  // --- asking for help
  /** Works on every item, here and wherever somebody helps. onGot([[i, answer], ...], { done, of, helpers }) is told as they come; if one turns out
   * to be wrong, it is told again. alone(): whether it is only for this computer, as long as that holds. */
  spread({ code, items, data, name = 'Work', onGot = null, alone = () => false, key = '' }) {
    const { space } = this, j = id(), n = items.length, from = new Array(n), seats = new Map(), given = new Map(), checks = []; let next = 0, spare = [], done = 0, over = false, wide = false, loose = false, open = [], told = null, asked = new Set(), mine = null, checking = 0; const began = Date.now();
    let ok, no; const all = new Promise((a, b) => { ok = a; no = b; });
    const end = (e = null) => { if (over) return; over = true; clearInterval(clock); clearTimeout(told); this.jobs.delete(j); for (const s of seats.values()) if (s.sid) this.send(s.sid, j, 'end', {}); mine?.then((w) => (e ? w.engine.stop() : this.rest(w)), () => {}); this.tell('change'); if (e) no(e); else { show(); ok(); } };
    const show = () => { clearTimeout(told); told = null; const got = open; open = []; if (!got.length && !over) return; this.tell('change'); onGot?.(got, { done, of: n, helpers: [...seats.values()].filter((s) => s.sid && s.good).map((s) => s.name) }); };
    const put = (k, value, seat) => { from[k] = seat; done++; seat.good = true; open.push([k, value, seat.name]); told ??= setTimeout(show, 30); };
    /** What is to be worked on next. When everything is given out, what is taking long somewhere else is given a second time: whoever is first counts. */
    const take = (seat) => {
      const per = seat.ms ?? this.pace(seats), most = Math.max(1, Math.min(500, Math.ceil((n - done) / 3 / this.hands(seats)), per === null ? 1 : Math.floor((seat.sid ? 400 : 120) / Math.max(per, 0.01)))), ks = [];
      while (ks.length < most) { const k = spare.length ? spare.pop() : next < n ? next++ : null; if (k === null) break; if (from[k] === undefined && !ks.includes(k)) ks.push(k); }
      if (!ks.length) for (const [k, g] of given) { if (ks.length >= most) break; if (from[k] === undefined && g.seats.size === 1 && !g.seats.has(seat) && Date.now() - g.at > Math.max(1500, 3 * (per ?? 0))) ks.push(k); }
      for (const k of ks) { const g = given.get(k) ?? { seats: new Set(), at: Date.now() }; g.seats.add(seat); given.set(k, g); } return ks;
    };
    const fill = (seat) => { if (over || seat.gone) return; while (seat.flying.size < (seat.sid ? seat.cores * 2 + 1 : seat.cores) && (seat.way < WAY || !seat.flying.size)) { const ks = take(seat); if (!ks.length) return; const b = ++seat.b; seat.flying.set(b, { ks, size: 0 }); seat.give(b, ks.map((k) => [k, items[k]])); } };
    const free = (seat, ks) => { for (const k of ks) { const g = given.get(k); g?.seats.delete(seat); if (g && !g.seats.size) given.delete(k); if (from[k] === undefined) spare.push(k); } }, round = () => { for (const s of seats.values()) fill(s); };
    const came = (seat, { b, got, ms }) => {
      const f = seat.flying.get(b); if (over || !f || seat.gone || !Array.isArray(got)) return; seat.flying.delete(b); seat.way -= f.size; const per = Number.isFinite(ms) ? ms / f.ks.length : 0; seat.ms = seat.ms === undefined ? per : seat.ms * 0.7 + per * 0.3; const left = new Set(f.ks), fresh = [];
      for (const [k, value, wrong] of got) { if (!left.delete(k)) continue; if (wrong !== undefined) { if (!seat.sid) return end(Error(String(wrong))); left.add(k); seat.fails = (seat.fails ?? 0) + 1; continue; } if (from[k] === undefined) { put(k, value, seat); fresh.push([k, value]); } }
      free(seat, left); if (seat.fails > 2) leave(seat); // it fails there; whether it fails here too will show
      if (seat.sid && !seat.own && !loose && fresh.length && (!seat.checked || Math.random() < 0.04)) { seat.checked = true; const [k, value] = fresh[Math.floor(Math.random() * fresh.length)]; checks.push({ k, value, seat }); check(); }
      if (!wide && !alone() && (n - done) * (this.pace(seats) ?? 0) / this.hands(seats) > 1200) { wide = true; look(); } settle(); round();
    };
    /** Now and then an answer from someone else is worked out again here. If it is another one, nothing they sent counts. */
    const check = async () => {
      if (checking || !checks.length || over) return; checking = 1; const { k, value, seat } = checks.shift(), again = async () => (await (await mine).engine.run([[k, items[k]]])).got[0]?.[1];
      try { const a = await again(); if (!over && !seat.gone && !alike(a, value)) { if (alike(a, await again())) { leave(seat, true); this.tell('change', { wrong: seat.name }); } else loose = true; } } catch { /* it fails here: that will show */ } checking = 0; settle(); check(); // work that differs each time cannot be checked
    };
    const settle = () => { if (!over && done === n && !checking && !checks.length) end(); };
    const leave = (seat, wrong = false) => { if (seat.gone) return; seat.gone = true; seats.delete(seat.sid); this.send(seat.sid, j, 'end', {}); for (const f of seat.flying.values()) free(seat, f.ks); if (wrong) for (let k = 0; k < n; k++) if (from[k] === seat) { from[k] = undefined; done--; spare.push(k); } for (let i = checks.length; i--;) if (checks[i].seat === seat) checks.splice(i, 1); round(); };
    /** Looks who could help. */
    const look = () => {
      if (!wide || over || alone()) return;
      for (const s of space.sessions.values()) {
        const cores = Math.min(64, Math.floor(s.offers?.crew ?? 0)); if (s.kind === 'tab' || !(cores > 0) || seats.has(s.sid) || gone.has(s.sid) || this.near(s.by) || !space.inside(s.by)) continue; const p = space.people.get(s.by), own = this.own(s.by), who = p?.device ? space.people.get(space.self(s.by))?.name : p?.name;
        if (!own && !s.offers.all) { if (!p.machine && !asked.has(s.sid)) { asked.add(s.sid); this.send(s.sid, j, 'ask', { name }); } continue; }
        const seat = { sid: s.sid, by: s.by, own, name: who ?? 'Someone', cores, flying: new Map(), b: 0, way: 0 }; seat.give = (b, tasks) => { const size = this.send(s.sid, j, 'do', { b, tasks }); seat.flying.get(b).size = size; seat.way += size; }; seats.set(s.sid, seat); this.send(s.sid, j, 'work', { code, data, name }); fill(seat); this.tell('change');
      }
    };
    const gone = new Set(), here = { sid: null, cores: this.cores(true), flying: new Map(), b: 0, way: 0, name: null, good: false }; seats.set('', here); here.give = (b, tasks) => { mine.then((w) => w.engine.run(tasks)).then((r) => came(here, { b, got: r.got, ms: r.ms }), (e) => end(e)); };
    mine = this.start({ code, data, cores: here.cores + 1, key: `${key}|${code}` }); mine.catch((e) => end(e)); const clock = setInterval(() => { if (!wide && !alone() && Date.now() - began > 1500) { wide = true; look(); } round(); }, 500); clock.unref?.();
    const job = { id: j, name, look, stop: () => end(Object.assign(Error('Stopped.'), { name: 'AbortError' })), came: (sid, x) => { const s = seats.get(sid); if (s) came(s, x ?? {}); }, leave: (sid, no = false) => { if (no) gone.add(sid); const s = seats.get(sid); if (s) leave(s); }, get state() { return { name, done, of: n, helpers: [...seats.values()].filter((s) => s.sid).map((s) => s.name) }; } };
    this.jobs.set(j, job); this.tell('change'); if (!n) end(); else fill(here); return Object.assign(all, { stop: job.stop, id: j });
  }
  hands(seats) { let n = 0; for (const s of seats.values()) n += s.cores; return n; }
  pace(seats) { const all = [...seats.values()].map((s) => s.ms).filter((x) => x !== undefined); return all.length ? all.reduce((a, b) => a + b, 0) / all.length : null; }
}
