// Where a machine keeps the parts of files: each one in a file of its own, called by its hash. It can read none of them.
import fs from 'node:fs'; import path from 'node:path';
import { isPart } from '../core/files.mjs';
const FREE = 500_000_000; // of the disk stays free, whatever people add
/** Puts a finished file in the place of the one before. Windows may refuse for a moment, while something reads the old one. */
export function swap(from, to) { for (let i = 1; ; i++) try { return fs.renameSync(from, to); } catch (e) { if (i > 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * i); } }
/** All of it. The system may take less than it was given. */
export const write = (fd, data) => { for (let at = 0; at < data.length;) at += fs.writeSync(fd, data, at, data.length - at); };
/** Puts a whole file in place of another, so that a crash, or the power going, leaves one or the other and never half of one. */
export const replace = (file, data) => { const t = file + '.new', fd = fs.openSync(t, 'w', 0o600); try { write(fd, Buffer.from(data)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } swap(t, file); };
/** Whether the disk is nearly full. */
export const tight = (dir) => { try { const s = fs.statfsSync(dir); return s.bavail * s.bsize < FREE; } catch { return false; } };
export class Shelf {
  constructor(dir, { most = Infinity } = {}) {
    Object.assign(this, { dir, most, all: new Map(), size: 0, n: 0, coming: new Map() }); let there = []; try { there = fs.readdirSync(dir); } catch { return; } // made when the first part comes
    for (const f of there) try { if (isPart(f)) { const { size } = fs.statSync(path.join(dir, f)); this.all.set(f, size); this.size += size; } else if (f.endsWith('.new')) fs.unlinkSync(path.join(dir, f)); } catch { /* it went meanwhile */ } // half written when it stopped
  }
  async has(list) { return list.filter((h) => this.all.has(h)); }
  async get(h) { if (!this.all.has(h)) return null; try { return await fs.promises.readFile(path.join(this.dir, h)); } catch (e) { if (e.code === 'ENOENT') this.away(h); return null; } } // any other trouble may pass
  /** Whole or not at all, also when the power goes. */
  put(h, bytes) {
    if (!isPart(h) || this.all.has(h)) return Promise.resolve(); if (this.coming.has(h)) return this.coming.get(h);
    const p = (async () => {
      if (this.size + bytes.length > this.most || this.tight()) throw Error('There is no more room for files here.'); this.size += bytes.length; // counted before it is written, because several come at once
      try { await fs.promises.mkdir(this.dir, { recursive: true, mode: 0o700 });
      const file = path.join(this.dir, `${h}.${++this.n}.new`), f = await fs.promises.open(file, 'w', 0o600); try { await f.writeFile(bytes); await f.sync(); } catch (e) { await f.close().catch(() => {}); await fs.promises.unlink(file).catch(() => {}); throw e; } await f.close(); await fs.promises.rename(file, path.join(this.dir, h)); this.all.set(h, bytes.length); } catch (e) { this.size -= bytes.length; throw e; }
    })().finally(() => this.coming.delete(h)); this.coming.set(h, p); return p;
  }
  tight() { return this.n % 16 ? this.full ?? false : (this.full = tight(fs.existsSync(this.dir) ? this.dir : path.dirname(this.dir))); }
  away(h) { this.size -= this.all.get(h) ?? 0; this.all.delete(h); }
  async drop(list) { for (const h of list) { await this.coming.get(h)?.catch(() => {}); if (!this.all.has(h)) continue; this.away(h); this.wipe(h); } }
  /** Really gone, or tried again until it is: Windows does not delete a file while something is reading it. */
  wipe(h, wait = 100) { try { fs.unlinkSync(path.join(this.dir, h)); } catch (e) { if (e.code !== 'ENOENT') setTimeout(() => { if (!this.all.has(h)) this.wipe(h, Math.min(wait * 2, 60_000)); }, wait).unref(); } }
}
