// Holds sealed copies and never has a key: it can neither read a canvas nor say who is in it. It keeps what members give it, passes
// messages on, and tells members who else is connected. If it dies, the others carry on and refill a new one. What it can check is the
// door: which one counts now, and that an order to erase something comes from an admin.
import fs from 'node:fs'; import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { addressOf, dropCounts, emptied, firstLock, follows, nextLock, orderCounts, parts } from '../core/door.mjs'; import { verify } from '../core/crypto.mjs'; import { isPart } from '../core/files.mjs'; import { Shelf, replace, tight, write } from './shelf.mjs';

const text = (x, most = 100) => typeof x === 'string' && x.length <= most, KEY = /^[\w-]{43}$/, MOST = 6_000_000, FORGED = 50; // so many forged cards, and a visit is over
/** The most it takes in for one canvas, without its files. It is read as one text after a start, and none can be longer than about 536 million letters: what is kept has to be there again tomorrow. */
export const LARGEST = 500_000_000;
const hash = (s) => createHash('sha256').update(s).digest('base64url'), mark = (s) => hash(s).slice(0, 12), headOf = (p) => hash(`${p.kid}.${p.head}`).slice(0, 16);
const signed = async (pub, said, sig) => { try { return await verify(Buffer.from(pub, 'base64url'), Buffer.from(sig, 'base64url'), Buffer.from(said)); } catch { return false; } };

export class Holder {
  /** may(address, visitor) decides whether a canvas that is not here yet may be kept here. own(address) says which ones its owner gave it: those of others, whom it only lets in, get less room, and there are only so many of them.
   * A canvas nobody has been connected to for a while (`rest`) is on the disk alone. */
  constructor({ dir, name = 'Holder', id = null, may = () => true, own = () => true, most = LARGEST, files = 50_000_000_000, few = { most: 100_000_000, files: 5_000_000_000, rooms: 2000 }, rest = 60_000 }) {
    Object.assign(this, { dir, name, may, own, most, files, few, rooms: new Map(), loading: new Map(), shelves: new Map() }); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.sweep = setInterval(() => { const now = performance.now(); for (const r of [...this.rooms.values()]) if (!r.live.size && !r.wait.length && now - r.used > rest) this.leave(r); }, rest / 2); this.sweep.unref?.();
    this.id = id ?? (() => { const f = path.join(dir, 'id'); try { return fs.readFileSync(f, 'utf8').trim(); } catch { const made = randomBytes(9).toString('base64url').slice(0, 10); fs.writeFileSync(f, made + '\n'); return made; } })(); // the same after every start, whatever its address
  }
  /** How much it takes in for one canvas: { most, files }. */
  room4(address) { return this.own(address) ? this : { most: Math.min(this.most, this.few.most), files: Math.min(this.files, this.few.files) }; }
  /** Whether it keeps too many canvases of others to take another. */
  crowded() { return tight(this.dir) || fs.readdirSync(this.dir).filter((f) => f.endsWith('.space') && !this.own(f.slice(0, -6))).length >= this.few.rooms; }
  has(address) { return this.rooms.has(address) || (KEY.test(address) && fs.existsSync(this.file(address))); }
  file(address) { return path.join(this.dir, address + '.space'); }
  /** The parts of files of one canvas. */
  shelf(address) { if (!this.shelves.has(address)) this.shelves.set(address, new Shelf(path.join(this.dir, address + '.files'), { most: this.files })); return this.shelves.get(address); }

  /** One canvas, read from disk the first time. `began` is needed when it is new here: who started it and its first door. */
  async room(address, began = null) {
    const r = this.rooms.get(address); if (r) { r.used = performance.now(); return r; }
    if (!this.loading.has(address)) this.loading.set(address, this.load(address, began).finally(() => this.loading.delete(address))); return this.loading.get(address);
  }
  async load(address, began) {
    const r = { address, log: null, lock: null, doors: new Set(), gone: new Set(), freed: new Set(), shelf: this.shelf(address), list: [], marks: new Set(), size: 0, live: new Map(), via: new Map(), wait: [], fd: null, busy: null, line: Promise.resolve(), used: performance.now() };
    const file = this.file(address), old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '', lines = old.split('\n'), torn = lines.pop(); // a write cut off by a crash costs that write, not the machine
    // The first line names this copy, and says how the canvas began. A new disk has a new name, so members know their old place in it means nothing.
    const top = /^log ([\w-]+) ([\w-]{43}) ([\w-]{43})$/.exec(lines[0] ?? ''); if (top) lines.shift(); if (top) began = [top[2], top[3]]; if (!began) throw Error('nobody said how this canvas began'); r.log = top?.[1] ?? randomBytes(9).toString('base64url'); r.top = `log ${r.log} ${began.join(' ')}\n`; r.lock = firstLock(...began);
    for (const s of lines) if (parts(s)) { const m = mark(s); if (!r.marks.has(m)) { r.marks.add(m); r.list.push(s); r.size += s.length; } }
    if (!top) replace(file, r.top + r.list.map((s) => s + '\n').join('')); else if (torn) fs.truncateSync(file, Buffer.byteLength(old) - Buffer.byteLength(torn));
    r.fd = fs.openSync(file, 'a', 0o600); await this.follow(r, r.list.filter((s) => parts(s).open)); r.used = performance.now(); this.rooms.set(address, r); return r;
  }

  /** On disk first, then to the others, then "saved" to whoever sent it. Writes that come together share one sync. */
  keep(r, list, from) {
    const fresh = [], own = this.own(r.address), most = this.room4(r.address).most; let full = false;
    for (let s of list) {
      if (typeof s !== 'string' || s.length > MOST) continue; const p = parts(s); if (!p) continue; if (p.body && r.gone.size && r.gone.has(headOf(p))) s = emptied(s); // what was erased does not come back
      const m = mark(s); if (r.marks.has(m)) continue; if (r.size + s.length > most || (!own && !fresh.length && tight(this.dir))) { from.tell({ no: 'This machine has no more room for this canvas.' }); full = true; break; } r.marks.add(m); r.list.push(s); r.size += s.length; fresh.push(s);
    }
    r.wait.push({ fresh, from, n: r.list.length, full });
    r.busy ??= setTimeout(() => this.flush(r), 5);
  }
  flush(r) {
    clearTimeout(r.busy); r.busy = null; const now = r.wait; r.wait = [];
    try {
      const lines = now.flatMap((w) => w.fresh);
      if (lines.length) { write(r.fd, Buffer.from(lines.join('\n') + '\n')); fs.fdatasyncSync(r.fd); }
      for (const w of now) { if (w.fresh.length) for (const v of r.live.values()) if (v !== w.from) v.tell({ s: w.fresh, n: w.n }); if (!w.full) w.from.tell({ ok: w.n }); }
      const said = lines.filter((s) => parts(s).open); if (said.length) r.line = r.line.then(() => this.follow(r, said)).catch((e) => this.lost(r, e));
    } catch (e) { this.lost(r, e); }
  }
  /** A room that is not used any more: whoever is in it comes again, and then it is read from the disk. Somebody who is still at its door sees by `over` that it is not the one that counts. */
  leave(r, code = 1000) { r.over = true; if (this.rooms.get(r.address) === r) this.rooms.delete(r.address); if (r.fd !== null) try { fs.closeSync(r.fd); } catch { /* the disk is gone */ } r.fd = null; for (const v of [...r.live.values()]) v.ws.close(code); }
  /** Never says "saved" when it is not: starts over from what the disk has. */
  lost(r, e) { if (!r.over) console.error('This machine could not save:', e.message); this.leave(r, 1011); }

  /** Reads what was left for machines: which door counts from now on, and what is to be erased. */
  async follow(r, list) {
    if (r.over) return; const door = r.lock.door, had = r.gone.size;
    for (const s of list) {
      let c; try { c = JSON.parse(Buffer.from(parts(s).open, 'base64url')); } catch { continue; } if (c === null || typeof c !== 'object') continue;
      if (c.card) this.turn(r, await nextLock(r.address, r.lock, c.card), c.card); if (c.erase && (await orderCounts(r.address, r.lock, c.erase))) for (const h of c.erase.heads) r.gone.add(h);
      if (c.drop && (await dropCounts(r.address, r.lock, c.drop))) { for (const h of c.drop.parts) r.freed.add(h); await r.shelf.drop(c.drop.parts); }
    }
    if (r.over) return; if (r.gone.size > had) this.empty(r); if (r.lock.door !== door) this.again(r);
  }
  turn(r, lock, card) { if (lock && follows(r.lock, card)) { /* another may have come first while it was checked */ r.doors.add(r.lock.door); r.lock = lock; r.doors.delete(lock.door); } }
  /** Drops the content of what was erased, on this disk too. The place of each change in the list stays the same. */
  empty(r) {
    let hit = false; if (r.wait.length) this.flush(r); if (r.over) return;
    r.list = r.list.map((s) => { const p = parts(s); if (!p.body || !r.gone.has(headOf(p))) return s; hit = true; const t = emptied(s); r.marks.delete(mark(s)); r.marks.add(mark(t)); r.size += t.length - s.length; return t; }); if (!hit) return;
    if (r.fd !== null) fs.closeSync(r.fd); r.fd = null; replace(this.file(r.address), r.top + r.list.map((s) => s + '\n').join('')); r.fd = fs.openSync(this.file(r.address), 'a', 0o600);
  }
  /** The lock was changed: everyone who is connected has to show that they have the new key. */
  again(r) { const all = [...r.live.values()]; r.live.clear(); r.via.clear(); for (const v of all) v.again(); }

  /** One visitor. They sign a number made for them alone, with the canvas's door key and with their own. */
  visit(ws, visitor = {}) {
    const tell = (m) => ws.send(JSON.stringify(m)), v = { ws, tell, me: null, sid: null }; let r = null, busy = false, nonce, tries, late, behind = null, once = false, forged = 0;
    v.again = () => { r = null; busy = false; tries = 0; nonce = randomBytes(18).toString('base64url'); clearTimeout(late); late = setTimeout(() => { if (!r) ws.close(1008); }, 15_000); late.unref(); tell({ hello: { nonce, name: this.name, id: this.id } }); };
    const open = async (m) => {
      const o = m.open; if (!o || typeof o !== 'object' || ![o.room, o.me, o.door].every((x) => text(x) && KEY.test(x)) || !text(o.sid, 40) || !o.sid || !text(m.door, 200) || !text(m.mine, 200) || ++tries > 8) return ws.close(1008);
      const said = `${nonce}|${o.room}|${o.door}|${o.me}|${o.sid}`; if (!(await signed(o.door, said, m.door)) || !(await signed(o.me, said, m.mine))) return ws.close(1008);
      const began = Array.isArray(o.first) && o.first.length === 2 && o.first.every((x) => text(x) && KEY.test(x)) && (await addressOf(...o.first)) === o.room ? o.first : null;
      if (!this.has(o.room) && !(began && this.may(o.room, visitor))) { tell({ no: 'This machine does not keep this canvas.' }); return ws.close(1008); }
      if (!this.has(o.room) && !this.own(o.room) && this.crowded()) { tell({ no: 'This machine has no more room.' }); return ws.close(1008); }
      let room = await this.room(o.room, began); if (room.wait.length) { this.flush(room); room = await this.room(o.room, began); } await room.line; if (room.over) room = await this.room(o.room, began); // only what is on disk is told as being here
      if (o.door !== room.lock.door) { // an old key: here is what a member needs to get the new one. A key unknown here: then it is this machine that missed something
        if (!room.doors.has(o.door)) { behind = room; return tell({ behind: true }); }
        let part = [], size = 0; for (const s of room.list) if (parts(s).open) { part.push(s); if ((size += s.length) > 500_000) { tell({ hall: part }); part = []; size = 0; } } return tell({ hall: part, end: true, door: room.lock.door });
      }
      const other = room.live.get(o.sid);
      if (other && other.me !== o.me) return ws.close(1008); // a name someone else is using now
      room.live.delete(o.sid); if (other && other !== v) other.ws.close(1000);
      v.me = o.me; v.sid = o.sid; ws.trust(); r = room; clearTimeout(late); behind = null;
      const had = Object(o.had)[room.log], n = room.list.length; let from = Number.isSafeInteger(had) && had >= 0 && had <= n ? had : 0;
      tell({ log: room.log });
      while (from < n) { const part = []; let size = 0; while (from < n && (size < 500_000 || !part.length)) { part.push(room.list[from]); size += room.list[from++].length; } tell({ s: part, n: from }); }
      tell({ end: { n, have: [...room.marks] } }); room.live.set(o.sid, v);
    };
    /** Cards from somebody this machine does not know yet. They need no trust: each is signed by an admin, or does not count. A few that do not hold are passed over, for an older program also brings what somebody else in the canvas has forged. */
    const cards = async (list) => { const room = (behind = await this.room(behind.address)), door = room.lock.door; await room.line; for (const c of list.slice(0, 200)) if (forged < FORGED && follows(room.lock, c)) { const next = await nextLock(room.address, room.lock, c); if (next) this.turn(room, next, c); else forged++; } if (room.lock.door !== door) this.again(room); if (forged >= FORGED) ws.close(1008); };
    const first = (run) => { busy = true; run.catch((e) => { console.error('visit:', e.message); ws.close(1011); }).finally(() => { busy = false; const m = queue.shift(); if (m) hear(m); }); }, queue = [];
    const hear = (m) => {
      if (!r) { // before the door
        if (busy) return queue.length < 100 ? void queue.push(m) : ws.close(1008);
        if (!once && text(m.adopt, 20_000) && this.adopt) { once = true; return first(this.adopt(m.adopt, nonce).then((adopted) => tell({ adopted }), () => tell({ no: 'That line is not this machine’s.' })).finally(() => ws.close(1000))); } // its owner hands it a canvas
        if (m.open) return first(open(m)); if (behind && Array.isArray(m.cards) && ++tries < 200) return first(cards(m.cards)); if (!v.me) ws.close(1008); return; // from someone who was in until now, it was sent before they knew
      }
      if (Array.isArray(m.put)) this.keep(r, m.put, v);
      if (Array.isArray(m.stock)) tell({ stocked: m.stock.slice(0, 5000).filter((h) => isPart(h) && (r.shelf.all.has(h) || r.freed.has(h))) }); // nobody has to bring again what was erased
      if (isPart(m.need)) r.shelf.get(m.need).then((bytes) => tell({ file: [m.need, bytes ? bytes.toString('base64url') : null] })).catch(() => {});
      if (Array.isArray(m.keep) && isPart(m.keep[0]) && text(m.keep[1], 2_000_000)) this.shelve(r, m.keep[0], Buffer.from(m.keep[1], 'base64url'), tell);
      if (text(m.say, MOST) && text(m.sid, 40) && Number.isSafeInteger(m.n)) {
        if (m.sid !== v.sid) { // a tab that speaks through this visitor: answers to it go the same way
          const by = r.via.get(m.sid); if (r.live.has(m.sid) || (by && by !== v) || (!by && (v.tabs = (v.tabs ?? 0) + 1) > 500)) return;
          r.via.set(m.sid, v);
        }
        const out = { say: m.say, sid: m.sid, n: m.n, ...(text(m.to, 40) && { to: m.to }) };
        if (out.to) (r.live.get(out.to) ?? r.via.get(out.to))?.tell(out); else for (const x of r.live.values()) if (x !== v) x.tell(out);
      }
    };
    ws.onmessage = (raw) => { let m; try { m = JSON.parse(raw); } catch { return ws.close(1007); } if (m === null || typeof m !== 'object') return ws.close(1007); hear(m); };
    ws.onclose = () => { clearTimeout(late); queue.length = 0; if (r && r.live.get(v.sid) === v) { r.live.delete(v.sid); const out = [v.sid]; for (const [sid, by] of r.via) if (by === v) { r.via.delete(sid); out.push(sid); } for (const x of r.live.values()) for (const sid of out) x.tell({ out: sid }); r.used = performance.now(); } };
    v.again();
  }
  /** One part of a file, if it is what its name says. */
  shelve(r, h, bytes, tell) { if (createHash('sha256').update(bytes).digest('base64url') !== h) return tell({ full: h }); if (r.freed.has(h)) return tell({ kept: h }); r.shelf.most = this.room4(r.address).files; r.shelf.put(h, bytes).then(() => (r.freed.has(h) ? r.shelf.drop([h]) : null)).then(() => tell({ kept: h }), () => tell({ full: h })); }
  /** Stops keeping a canvas. What was kept is put aside under another name, for its owner to delete. */
  drop(address) { const r = this.rooms.get(address); if (r) { if (r.wait.length) this.flush(r); this.leave(r); } this.shelves.delete(address); for (const [from, to] of [['space', 'left'], ['files', 'left-files']]) try { fs.renameSync(path.join(this.dir, `${address}.${from}`), path.join(this.dir, `${address}.${to}`)); } catch { /* there was none, or one from before is there */ } }
  close() { clearInterval(this.sweep); for (const r of [...this.rooms.values()]) { if (r.wait.length) this.flush(r); this.leave(r, 1001); } }
}
