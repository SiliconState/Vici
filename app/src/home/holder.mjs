// Holds sealed copies and never has a key: it can neither read a workspace nor say who is in it. It keeps what members give it,
// passes messages on, and tells members who else is connected. If it dies, the others carry on and refill a new one.
import fs from 'node:fs'; import path from 'node:path';
import { createHash, randomBytes, webcrypto as W } from 'node:crypto';

const text = (x, most = 100) => typeof x === 'string' && x.length <= most, KEY = /^[\w-]{43}$/;
const mark = (s) => createHash('sha256').update(s).digest('base64url').slice(0, 12);
/** All of it. The system may take less than it was given. */
const write = (fd, data) => { for (let at = 0; at < data.length;) at += fs.writeSync(fd, data, at, data.length - at); };
const signed = async (pub, said, sig) => { try { return await W.subtle.verify('Ed25519', await W.subtle.importKey('raw', Buffer.from(pub, 'base64url'), 'Ed25519', false, ['verify']), Buffer.from(sig, 'base64url'), Buffer.from(said)); } catch { return false; } };

export class Holder {
  /** may(address, visitor) decides whether a workspace that is not here yet may be kept here. */
  constructor({ dir, name = 'Holder', id = null, may = () => true, most = 1_000_000_000 }) {
    Object.assign(this, { dir, name, may, most, rooms: new Map() }); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.id = id ?? (() => { const f = path.join(dir, 'id'); try { return fs.readFileSync(f, 'utf8').trim(); } catch { const made = randomBytes(9).toString('base64url').slice(0, 10); fs.writeFileSync(f, made + '\n'); return made; } })(); // the same after every start, whatever its address
  }
  has(address) { return this.rooms.has(address) || (KEY.test(address) && fs.existsSync(this.file(address))); }
  file(address) { return path.join(this.dir, address + '.space'); }

  room(address) {
    let r = this.rooms.get(address);
    if (r) return r;
    r = { address, log: null, list: [], marks: new Set(), size: 0, live: new Map(), via: new Map(), wait: [], fd: null, busy: null };
    const file = this.file(address), old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '', lines = old.split('\n'), torn = lines.pop(); // a write cut off by a crash costs that write, not the machine
    if (/^log [\w-]+$/.test(lines[0] ?? '')) r.log = lines.shift().slice(4);
    for (const s of lines) if (/^[\w-]+$/.test(s)) { const m = mark(s); if (!r.marks.has(m)) { r.marks.add(m); r.list.push(s); r.size += s.length; } }
    r.fd = fs.openSync(file, 'a', 0o600);
    if (torn) { fs.closeSync(r.fd); fs.truncateSync(file, Buffer.byteLength(old) - Buffer.byteLength(torn)); r.fd = fs.openSync(file, 'a', 0o600); }
    // The name of this copy. A new disk has a new name, so members know their old place in it means nothing.
    if (!r.log) { r.log = randomBytes(9).toString('base64url'); if (!old) write(r.fd, Buffer.from(`log ${r.log}\n`)); else { fs.closeSync(r.fd); fs.writeFileSync(file, `log ${r.log}\n` + r.list.map((s) => s + '\n').join(''), { mode: 0o600 }); r.fd = fs.openSync(file, 'a', 0o600); } }
    this.rooms.set(address, r); return r;
  }

  /** On disk first, then to the others, then "saved" to whoever sent it. Writes that come together share one sync. */
  keep(r, list, from) {
    const fresh = []; let full = false;
    for (const s of list) { if (typeof s !== 'string' || s.length > 6_000_000 || !/^[\w-]+$/.test(s)) continue; const m = mark(s); if (r.marks.has(m)) continue; if (r.size + s.length > this.most) { from.tell({ no: 'This machine has no more room for this canvas.' }); full = true; break; } r.marks.add(m); r.list.push(s); r.size += s.length; fresh.push(s); }
    r.wait.push({ fresh, from, n: r.list.length, full });
    r.busy ??= setTimeout(() => this.flush(r), 5);
  }
  flush(r) {
    clearTimeout(r.busy); r.busy = null; const now = r.wait; r.wait = [];
    try {
      const lines = now.flatMap((w) => w.fresh);
      if (lines.length) { write(r.fd, Buffer.from(lines.join('\n') + '\n')); fs.fdatasyncSync(r.fd); }
      for (const w of now) { if (w.fresh.length) for (const v of r.live.values()) if (v !== w.from) v.tell({ s: w.fresh, n: w.n }); if (!w.full) w.from.tell({ ok: w.n }); }
    } catch (e) { console.error('This machine could not save:', e.message); for (const v of [...r.live.values()]) v.ws.close(1011); this.rooms.delete(r.address); try { fs.closeSync(r.fd); } catch { /* the disk is gone */ } } // never say "saved" when it is not: start over from what the disk has
  }

  /** One visitor. They sign a number made for them alone, with the workspace's door key and with their own. */
  visit(ws, visitor = {}) {
    const nonce = randomBytes(18).toString('base64url'), tell = (m) => ws.send(JSON.stringify(m)), v = { ws, tell, me: null, sid: null }; let r = null, opening = false;
    const late = setTimeout(() => { if (!r) ws.close(1008); }, 15_000); late.unref();
    const open = async (m) => {
      const o = m.open; if (!o || typeof o !== 'object' || !KEY.test(o.room ?? '') || !KEY.test(o.me ?? '') || !text(o.sid, 40) || !o.sid || !text(m.door, 200) || !text(m.mine, 200)) return ws.close(1008);
      const said = `${nonce}|${o.room}|${o.me}|${o.sid}`;
      if (!(await signed(o.room, said, m.door)) || !(await signed(o.me, said, m.mine))) return ws.close(1008);
      if (!this.has(o.room) && !this.may(o.room, visitor)) { tell({ no: 'This machine does not keep this workspace.' }); return ws.close(1008); }
      let room = this.room(o.room); if (room.wait.length) { this.flush(room); room = this.room(o.room); } // only what is on disk is told as being here
      const other = room.live.get(o.sid);
      if (other && other.me !== o.me) return ws.close(1008); // a name someone else is using now
      room.live.delete(o.sid); other?.ws.close(1000);
      v.me = o.me; v.sid = o.sid; ws.trust(); r = room; clearTimeout(late);
      const had = Object(o.had)[room.log], n = room.list.length; let from = Number.isSafeInteger(had) && had >= 0 && had <= n ? had : 0;
      tell({ log: room.log });
      while (from < n) { const part = []; let size = 0; while (from < n && (size < 500_000 || !part.length)) { part.push(room.list[from]); size += room.list[from++].length; } tell({ s: part, n: from }); }
      tell({ end: { n, have: [...room.marks] } }); room.live.set(o.sid, v);
    };
    ws.onmessage = (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return ws.close(1007); }
      if (m === null || typeof m !== 'object') return ws.close(1007);
      if (!r && !opening && text(m.adopt, 20_000) && this.adopt) { opening = true; return void this.adopt(m.adopt, nonce).then((adopted) => tell({ adopted }), () => tell({ no: 'That line is not this machine’s.' })).finally(() => ws.close(1000)); } // its owner hands it a canvas
      if (!r) { if (opening) return ws.close(1008); opening = true; return void open(m).catch((e) => { console.error('visit:', e.message); ws.close(1011); }); }
      if (Array.isArray(m.put)) this.keep(r, m.put, v);
      if (text(m.say, 6_000_000) && text(m.sid, 40) && Number.isSafeInteger(m.n)) {
        if (m.sid !== v.sid) { // a tab that speaks through this visitor: answers to it go the same way
          const by = r.via.get(m.sid); if (r.live.has(m.sid) || (by && by !== v) || (!by && (v.tabs = (v.tabs ?? 0) + 1) > 500)) return;
          r.via.set(m.sid, v);
        }
        const out = { say: m.say, sid: m.sid, n: m.n, ...(text(m.to, 40) && { to: m.to }) };
        if (out.to) (r.live.get(out.to) ?? r.via.get(out.to))?.tell(out); else for (const x of r.live.values()) if (x !== v) x.tell(out);
      }
    };
    ws.onclose = () => { clearTimeout(late); if (r && r.live.get(v.sid) === v) { r.live.delete(v.sid); const out = [v.sid]; for (const [sid, by] of r.via) if (by === v) { r.via.delete(sid); out.push(sid); } for (const x of r.live.values()) for (const sid of out) x.tell({ out: sid }); } };
    tell({ hello: { nonce, name: this.name, id: this.id } });
  }
  close() { for (const r of [...this.rooms.values()]) { if (r.wait.length) this.flush(r); for (const v of r.live.values()) v.ws.close(1001); fs.closeSync(r.fd); } this.rooms.clear(); }
}
