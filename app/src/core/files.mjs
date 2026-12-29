// Large things: pictures, sound, video, anything. They stay out of the history, which every copy reads whole. A file is cut into
// parts, each part is sealed with a key made for this file alone, and its name is the hash of what it is when sealed. So anyone can
// keep parts and pass them on without being able to read them, and a part that was changed on the way gives itself away. The record
// "file:…" says what the file is called, its key and its parts, in order: whoever can read the record can read the file.
//
// Parts come from whoever has them: this disk, the machines that hold the canvas, other people's computers, several at once.
import { b64, unb64 } from './bytes.mjs';
import { open, random, seal, sha256 } from './crypto.mjs';

export const STEP = 262_144, LONG = 1_048_576, LARGEST = 2_000_000_000; // how much goes in a part, in a part of a long file, and in a file
const RETRY_FULL = 300_000;
const HASH = /^[\w-]{43}$/, sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); });
export const isPart = (h) => typeof h === 'string' && HASH.test(h);
/** The parts a record speaks of. Anyone who may write can write nonsense, so nothing is taken for granted. */
export const partsOf = (r) => (Array.isArray(r?.parts) ? r.parts.filter(isPart) : []);
/** Does a list of things, a few at a time. */
async function few(n, list, run) { const left = [...list.entries()]; await Promise.all(Array.from({ length: Math.min(n, left.length) }, async () => { while (left.length) await run(...left.shift().reverse()); })); }
/** Parts kept in memory, for tests and for copies without a disk. */
export const partsInMemory = () => { const at = new Map(); return { at, get: async (h) => at.get(h) ?? null, put: async (h, bytes) => { at.set(h, bytes); }, has: async (list) => list.filter((h) => at.has(h)), drop: async (list) => { for (const h of list) at.delete(h); } }; };

export class Files {
  /** `store` keeps parts: get(hash), put(hash, bytes), has(list), drop(list). small: files up to this size are fetched without anyone asking, `room` bytes in all. */
  constructor(space, store, { small = 25_000_000, room = 1_000_000_000 } = {}) {
    Object.assign(this, { space, store, small, room, coming: new Map(), wants: new Map(), pace: new WeakMap(), over: false, again: null, pause: 1000 });
    this.erased = new Set(); this.saving = new Map();
    const soon = () => { this.pause = 1000; this.later(300); };
    this.offs = [space.on('ready', (link) => { link.stocked = new Set(); soon(); }), space.on('met', soon), space.on('change', (ids) => { for (const id of ids) if (id.startsWith('file:')) return soon(); }), space.on('links', () => this.lostSome())];
  }
  later(ms) {
    // A full machine must not delay another transfer that's due sooner.
    const at = Date.now() + ms;
    if (this.over || (this.again && this.due <= at)) return;
    clearTimeout(this.again); this.due = at;
    this.again = setTimeout(() => { this.again = null; this.tend(); }, ms);
    this.again.unref?.();
  }
  get list() { return this.space.state.list('file').filter((r) => partsOf(r).length); }

  // --- putting one in, and getting it out
  /** Keeps a file with the canvas: gives back the name of its record. `file` is a File or a Blob. */
  async add(file, { name = file.name || 'file', type = file.type || '', only = null } = {}) {
    const { space } = this; space.check({ 'file:x': {} }); if (file.size > LARGEST) throw Error('A file may be up to 2 GB.');
    const key = random(32), step = file.size > 64_000_000 ? LONG : STEP, parts = [];
    const id = 'file:' + b64(random(9)).replace(/[-_]/g, 'x');
    try {
      // The source can disappear between reads, after earlier parts were saved.
      for (let at = 0; at === 0 || at < file.size; at += step) {
        const sealed = await seal(key, new Uint8Array(await file.slice(at, at + step).arrayBuffer())), h = b64(await sha256(sealed)); parts.push(h);
        try { await this.store.put(h, sealed); } catch (e) { throw Error(`There is no room for “${name}” on this computer.`, { cause: e }); }
      }
      const record = { name: String(name).slice(0, 200), type: String(type).slice(0, 100), size: file.size, step, key: b64(key), parts };
      if (!await space.set({ [id]: record }, `Added ${record.name.slice(0, 80)}`, true, only)) throw Error('That file was not added.');
      return id;
    } catch (e) {
      // Permission can change while the parts are being prepared. Until
      // the record is shared, these parts belong only to this attempt.
      if (!space.state.get(id)) await this.store.drop(parts).catch(() => {});
      throw e;
    }
  }
  /** The file, once all of its parts are here. If nobody who is here has it, it waits until someone does. `tell` hears how far it is, from 0 to 1. */
  async open(id, { tell = null, signal = null } = {}) {
    const r = this.space.state.get(id), parts = partsOf(r); if (!parts.length || typeof r.key !== 'string') throw Error('There is no such file here.');
    const key = unb64(r.key), out = new Array(parts.length); let n = 0;
    await few(4, parts, async (h, i) => { if (signal?.aborted) throw Error('Stopped.'); out[i] = new Blob([await open(key, await this.part(h, signal))]); tell?.(++n / parts.length); });
    return new File(out, String(r.name ?? 'file'), { type: typeof r.type === 'string' ? r.type : '' });
  }
  /** Whether the whole file is on this disk. */
  async here(id) { const parts = partsOf(this.space.state.get(id)); return parts.length > 0 && (await this.store.has(parts)).length === parts.length; }

  // --- parts
  async part(h, signal = null) {
    for (let wait = 400; ; wait = Math.min(wait * 2, 15_000)) { // whoever adds a file writes that down first, so it may still be on its way
      const found = (await this.store.get(h)) ?? (await this.fetch(h));
      if (this.erased.has(h)) throw Error('This file was erased.');
      if (found) return found;
      if (this.over || signal?.aborted) throw Error('Stopped.'); this.space.tell('files', { waits: h }); let off; await Promise.race([sleep(wait), new Promise((ok) => { off = ['ready', 'met'].map((e) => this.space.on(e, ok)); })]); off.forEach((f) => f());
    }
  }
  /** Asks those who are here now, the quickest first, and keeps what comes. Null when none of them has it. With `far`, whoever lacks it asks around for us; without, for
   * somebody else's question, they only look on their own disk. The two never wait for each other: people who all lack a part, and ask one another, would wait in a circle. */
  fetch(h, but = null, far = 1) {
    if (this.erased.has(h)) return Promise.resolve(null);
    const k = far + h, now = this.coming.get(k); if (now) return now; const all = () => [...this.space.links].filter((l) => l !== but && l.pass && (l.kind !== 'holder' || l.state === 'open') && (far || !this.wants.get(l)?.has(h))), tried = new Set();
    const p = (async () => {
      for (;;) {
        const next = all().filter((l) => !tried.has(l)).sort((a, b) => this.cost(a) - this.cost(b))[0]; if (!next || this.over) return far ? null : this.store.get(h).catch(() => null); tried.add(next);
        const t = Date.now(), bytes = await this.ask(next, h, far), pace = this.pace.get(next) ?? { ms: 0, busy: 0 };
        if (this.erased.has(h)) return null;
        if (!bytes) { this.pace.set(next, { ...pace, ms: pace.ms + 40 }); continue; }
        this.pace.set(next, { ...pace, ms: pace.ms ? pace.ms * 0.7 + (Date.now() - t) * 0.3 : Date.now() - t });
        // Both local and forwarded requests may be fetching this same part.
        if (!this.saving.has(h)) this.saving.set(h, this.store.put(h, bytes).catch(() => {}).finally(() => this.saving.delete(h)));
        await this.saving.get(h);
        return this.erased.has(h) ? null : bytes; // a full disk does not stop it from being shown
      }
    })().finally(() => this.coming.delete(k)); this.coming.set(k, p); return p;
  }
  /** How long one more part from there is likely to take. A tab of this browser has the same disk, so it is only good for asking further. */
  cost(l) { const p = this.pace.get(l), busy = this.wants.get(l)?.size ?? 0; return ((p?.ms ?? 60) + 1) * (busy + 1) + (l.kind === 'tab' ? 10_000 : 0); }
  ask(link, h, far) {
    if (!this.wants.has(link)) this.wants.set(link, new Map()); const wants = this.wants.get(link), asked = wants.get(h); if (asked) return asked.answer; let end, late;
    const answer = new Promise((ok) => {
      end = async (data) => { clearTimeout(late); wants.delete(h); if (typeof data !== 'string') return ok(null); let bytes; try { bytes = unb64(data); } catch { return ok(null); } ok(b64(await sha256(bytes)) === h ? bytes : null); }; late = setTimeout(() => end(null), 45_000); late.unref?.();
    });
    wants.set(h, { end, answer }); link.pass({ need: h, ...(far && link.kind !== 'holder' && { far }) }); return answer;
  }
  /** A link is gone, or starts over: whatever was asked there is asked somewhere else. */
  lost(l) { const wants = this.wants.get(l); this.wants.delete(l); for (const w of [...(wants?.values() ?? [])]) w.end(null); l.answers?.splice(0).forEach((x) => x.ok(null)); }
  lostSome() { for (const l of [...this.wants.keys(), ...this.space.links]) if (!this.space.links.has(l) || (l.kind === 'holder' && l.state !== 'open')) this.lost(l); }

  async hear(m, link) {
    if (isPart(m.need)) {
      let bytes = await this.store.get(m.need).catch(() => null);
      if (!bytes && m.far === 1 && link.kind !== 'holder') { // in the extension only one hidden page has the connections, and it asks for all tabs
        const own = this.coming.get('1' + m.need); if (own) bytes = (await Promise.race([own, sleep(300)])) ?? null; bytes ??= await this.fetch(m.need, link, 0); // on its way here, perhaps; but it may be coming from them
      }
      link.pass?.({ file: [m.need, bytes && !this.erased.has(m.need) ? b64(bytes) : null] });
    }
    if (Array.isArray(m.file)) this.wants.get(link)?.get(m.file[0])?.end(m.file[1]);
    if (Array.isArray(m.stocked) || isPart(m.kept) || isPart(m.full)) {
      const h = m.kept ?? m.full ?? null, i = (link.answers ?? []).findIndex((x) => x.h === h);
      const no = (link.refused ??= new Map());
      if (!m.full) { for (const x of m.kept ? [m.kept] : m.stocked) no.delete(x); }
      else if (!this.erased.has(h)) no.set(h, Date.now());
      if (i >= 0) link.answers.splice(i, 1)[0].ok(m.stocked ?? !m.full);
      if (!!link.full !== (no.size > 0)) { link.full = no.size > 0; this.space.tell('links'); }
    }
  }

  // --- making sure they are kept
  /** Gives machines what they lack, and fetches what is not here yet, so that it is here when nobody else is. */
  async tend() {
    if (this.over) return; if (this.tending) { this.more = true; return; } this.tending = true;
    try { do { this.more = false; await Promise.all([...this.space.links].filter((l) => l.kind === 'holder' && l.state === 'open').map((l) => this.supply(l).catch(() => {}))); await this.complete(); } while (this.more && !this.over); } catch { /* the disk is closing */ } finally { this.tending = false; }
  }
  async supply(link) {
    const mine = await this.store.has([...new Set(this.list.flatMap(partsOf))]), there = (link.stocked ??= new Set()), say = (m, h = null) => new Promise((ok) => { (link.answers ??= []).push({ h, ok }); link.pass(m); }), open_ = () => !this.over && link.state === 'open' && this.space.links.has(link);
    const late = Date.now() - RETRY_FULL, ask = mine.filter((h) => !there.has(h) && !(link.refused?.get(h) > late)); link.left = 0;
    for (let i = 0; i < ask.length && open_(); i += 2000) {
      const some = ask.slice(i, i + 2000), has = await say({ stock: some }); if (!Array.isArray(has)) return; for (const h of has) there.add(h); const lack = some.filter((h) => !there.has(h)); if (!lack.length) continue;
      link.left = lack.length; this.space.tell('links');
      try {
        await few(3, lack, async (h) => {
          if (!open_() || this.erased.has(h)) return;
          const bytes = await this.store.get(h).catch(() => { this.later(5000); return null; });
          if (bytes && open_() && !this.erased.has(h) && await say({ keep: [h, b64(bytes)] }, h)) there.add(h);
          link.left--;
        });
      } finally { link.left = 0; this.space.tell('links'); }
    }
    // The canvas may stay idle. Re-arm after an early check as well as a refusal.
    if (open_() && link.refused?.size) {
      let next = Infinity;
      for (const h of mine) {
        const at = link.refused.get(h);
        if (at > late && !this.erased.has(h)) next = Math.min(next, at + RETRY_FULL);
      }
      if (next !== Infinity) this.later(Math.max(0, next - Date.now()));
    }
  }
  async complete() {
    if (![...this.space.links].some((l) => (l.kind === 'holder' && l.state === 'open') || l.kind === 'direct')) return; let room = this.room, missing = false; const want = [];
    for (const r of this.list.sort((a, b) => (b.$at ?? 0) - (a.$at ?? 0))) { const size = Number(r.size) || 0; if (size > this.small || size > room) continue; room -= size; want.push(...partsOf(r)); }
    const has = new Set(await this.store.has(want)); await few(2, [...new Set(want)].filter((h) => !has.has(h)), async (h) => { if (!this.over && !(await this.fetch(h))) missing = true; });
    if (missing) { this.later(this.pause); this.pause = Math.min(this.pause * 2, 60_000); } // nobody who is here has it yet
  }
  /** Some were erased for good. */
  async forget(parts) {
    // Stop late replies before touching disk. Wait only for writes already in
    // progress, never for the network. The erase itself is durable by now.
    const writing = [];
    for (const h of parts) {
      this.erased.add(h);
      for (const wants of this.wants.values()) wants.get(h)?.end(null);
      if (this.saving.has(h)) writing.push(this.saving.get(h));
    }
    if (writing.length) await Promise.all(writing);
    await this.store.drop(parts);
    for (const l of this.space.links) {
      for (const h of parts) { l.stocked?.delete(h); l.refused?.delete(h); }
      if (l.full && !l.refused?.size) { l.full = false; this.space.tell('links'); }
    }
  }
  close() { this.over = true; clearTimeout(this.again); this.offs.forEach((f) => f()); for (const wants of this.wants.values()) for (const w of [...wants.values()]) w.end(null); for (const l of this.space.links) l.answers?.splice(0).forEach((x) => x.ok(null)); }
}
