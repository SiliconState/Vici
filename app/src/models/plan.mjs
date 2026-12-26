// ChatGPT, through a machine of this person's own where they are signed in. What the machine tells about that is sealed for each of their devices: nobody else on the canvas
// hears of it. OpenAI gives such sign-ins to programs on people's own computers, not to web pages: so it is the machine that signs in, and this page shows it.
import { random, unbox } from '../core/crypto.mjs';
import { b64, toBytes, toText } from '../core/bytes.mjs';
import { levels } from './effort.mjs';
export const USAGE = 'https://chatgpt.com/settings/usage';

export class Plans {
  /** `own`: how it stands in this very browser, for the extension can sign in by itself: { how, on(run), signIn(other), out() }. Its models come from Spindle's engine. */
  constructor(space, think, own = null) {
    Object.assign(this, { space, think, own, at: new Map(), waits: new Map(), hears: new Set() }); space.on('people', () => this.look());
    space.on('say:planned', async (d, f) => {
      const x = this.at.get(f.sid);
      if (!x || x.by !== f.by || !this.mine(f.by) || typeof d?.box !== 'string' || d.v !== x.version) return;
      let m;
      try {
        const bytes = x.version === 1 ? (await import('../core/hybrid.mjs')).unwrap(this.keys.secret, d, `planned:${f.sid}:${space.sid}`) : await unbox(space.me.seed, d.from, d.box);
        if (!bytes || this.at.get(f.sid) !== x) return;
        m = JSON.parse(toText(bytes));
      } catch { return; }
      if (x.version === 1 && m?.key) x.key = m.key;
      const h = m?.how; if (h) { const was = JSON.stringify(x.how); x.how = { ...h, models: Array.isArray(h.models) ? h.models : [] }; if (JSON.stringify(x.how) !== was) this.tell(); }
      const w = this.waits.get(m?.id); if (w?.sid !== f.sid) return; if (m.wrong) w.no(Error(m.wrong)); else w.ok(m.is ?? {});
    }); own?.on(() => this.tell()); this.look();
  }
  mine(by) { const { space } = this, p = space.people.get(by); return !!p?.machine && !p.agent && p.owner === space.self(space.me.pub); }
  on(run) { this.hears.add(run); return () => this.hears.delete(run); }
  tell() { for (const run of this.hears) run(); }
  /** The machines of this person that are there now and can do this. Each is asked once how it stands; after that it says so by itself. */
  look() {
    const { space, at } = this, there = new Set(); let new_ = false;
    for (const s of space.present) if (s.offers?.plan === true && this.mine(s.by)) { there.add(s.sid); if (!at.has(s.sid)) { new_ = true; at.set(s.sid, { sid: s.sid, by: s.by, name: space.people.get(s.by).name, version: s.offers.planBox, how: null }); this.first(s.sid); } }
    for (const sid of at.keys()) if (!there.has(sid)) { new_ = true; at.delete(sid); } if (new_) this.tell();
  }
  /** A machine that has not heard yet whose device this is says nothing at all. So it is asked again, soon at first. What it says later than that counts as well. */
  first(sid, n = 0) { this.ask(sid, 'how', {}, [500, 1000, 2000][n] ?? 5000).catch(() => { if (n < 8 && this.at.get(sid)?.how === null) this.first(sid, n + 1); }); }
  async ask(sid, what, more = {}, ms = 40_000) {
    if (!sid) return what === 'out' ? this.own.out() : {};
    const x = this.at.get(sid), id = b64(random(16));
    let request = { id, do: what, ...more };
    if (x?.version !== undefined) {
      if (x.version !== 1) throw Error('Update this browser’s copy before using that machine.');
      const hybrid = await import('../core/hybrid.mjs');
      this.keys ??= hybrid.keys();
      // Only the initial, signed request for status carries a public key in
      // the clear within the canvas. Never send a callback URL that way.
      if (what === 'how') request = { v: 1, id, do: 'how', reply: this.keys.key };
      else {
        if (!x.key) await this.ask(sid, 'how');
        request = { v: 1, ...hybrid.wrap(x.key, toBytes(JSON.stringify({ ...request, reply: this.keys.key })), `plan:${this.space.sid}:${sid}`) };
      }
    }
    if (!x || this.at.get(sid) !== x || !this.mine(x.by)) throw Error('That machine went away.');
    return new Promise((ok, no) => {
      const end = (f) => (x) => { clearTimeout(clock); this.waits.delete(id); f(x); }, w = { sid, ok: end(ok), no: end(no) }, clock = setTimeout(() => w.no(Error('That machine does not answer.')), ms); this.waits.set(id, w); this.space.say('plan', request, sid).catch(w.no);
    });
  }
  /** Where they are signed in, and else where they could be. */
  get all() { return [...(this.own?.how ? [{ sid: null, by: 'here', name: null, how: this.own.how }] : []), ...this.at.values()]; }
  get in() { return this.all.find((x) => x.how?.on) ?? null; }
  async routes() { return [...this.at.values()].flatMap((x) => (x.how?.on ? x.how.models : []).slice(0, 12).filter((m) => typeof m?.id === 'string').map((m) => ({ id: `machine:${x.by}|${m.id}`, is: `chatgpt|${x.how.account ?? x.by}|${m.id.split('|').pop()}`, name: String(m.name ?? m.id).slice(0, 50), where: 'your ChatGPT plan', efforts: levels(m.efforts), near: 3, free: false, only: true, room: 200_000, resumable: true, think: (q) => this.think(x.sid, m.id, q) }))); }
}
