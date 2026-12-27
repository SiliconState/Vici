// Heavy work as people meet it: what a tool asks for, who is asked to help, and what is going on right now.
import { Crew } from '../core/crew.mjs'; import { hereAt } from '../core/near.mjs'; import { Frame } from './frame.mjs';

/** A sealed frame with no tool in it, only workers (engine.js). The code it is given runs in those, and can reach nothing. That holds in every browser, also where a tool
 * has to be asked about first (see `contained` in runtime.js): what a page could get out by there does not exist in a worker. */
export class Engine extends Frame {
  constructor({ frameUrl, boxed = false }, work) {
    super({ frameUrl, boxed, trouble: (f, p) => this.fail(p.text) }, { id: 'engine', name: 'Engine', code: '' }, { trial: true }); Object.assign(this, { work, b: 0, up: false, flying: new Map() });
    this.el.className = 'engine'; Object.assign(this.el, { tabIndex: -1, ariaHidden: 'true' }); Object.assign(this.el.style, { position: 'fixed', width: '1px', height: '1px', left: '-9px', top: '0', border: '0', opacity: '0', pointerEvents: 'none' }); document.body.append(this.el);
  }
  hear(m) {
    this.heard = Date.now(); if (m.hello) { this.begin(); this.up = true; this.post({ engine: { work: this.work } }); for (const [b, f] of this.flying) this.post({ engine: { b, tasks: f.tasks } }); }
    if (m.did) { const f = this.flying.get(m.did.b); this.flying.delete(m.did.b); f?.ok(m.did); }
  }
  run(tasks) { return new Promise((ok, no) => { if (this.dead) return no(Error('It was stopped.')); const b = ++this.b; this.flying.set(b, { tasks, ok, no }); if (this.up) this.post({ engine: { b, tasks } }); }); }
  load(work) { this.work = work; if (this.up) this.post({ engine: { work } }); }
  share(cores) { this.work = { ...this.work, cores }; if (this.up) this.post({ engine: { cores } }); }
  idle() { if (this.flying.size) { this.fail('It was stopped.'); this.post({ engine: { end: true } }); } } // what nobody waits for any more
  fail(why) { for (const f of this.flying.values()) f.no(Error(why)); this.flying.clear(); }
  stop() { this.fail('It was stopped.'); this.close(); }
}

/** How much of this computer works: all of it but a little for its owner, half of it for others. */
export const coresHere = (own) => { const n = navigator.hardwareConcurrency || 2, small = navigator.userAgentData?.mobile ?? /Mobi|Android/i.test(navigator.userAgent); return small ? 1 : Math.max(1, own ? n - 1 : Math.floor(n / 2)); };

export class Together {
  /** near: the machine that is a program on this very computer: { id, url }. Two on one computer would only be in each other's way. */
  constructor(canvas, { near = null, cores = coresHere } = {}) {
    const { space } = canvas, here = hereAt(near?.url) ? near.id : null; this.canvas = canvas; this.cards = new Map(); this.cores = cores;
    this.crew = new Crew(space, { cores, turn: () => this.turn(), engine: (work) => new Engine(canvas, work), helps: (by) => !this.tired && (this.crew.own(by) || canvas.mine.helps === true), near: (by) => !!here && by.startsWith(here) });
    this.crew.on('ask', (x) => this.asked(x)); this.crew.on('change', (x) => this.changed(x)); this.offer();
    navigator.getBattery?.().then((b) => { const look = () => { const was = this.tired; this.tired = !b.charging && b.level < 0.3; if (was !== this.tired) this.offer(); }; for (const e of ['levelchange', 'chargingchange']) b.addEventListener(e, look); look(); }).catch(() => {});
  }
  /** Says to the others what this computer would do for them. */
  offer() { const { space } = this.canvas, { crew, all, ...rest } = space.offers ?? {}; space.offers = { ...rest, ...(!this.tired && { crew: this.cores(true) }), ...(this.canvas.mine.helps === true && { all: this.cores(false) }) }; space.here(); }
  /** One page of this browser at a time works for others: two of them would take twice of what was promised. Whoever it helps then shares that page's turn. */
  async turn() {
    await this.canvas.refreshRules(); if (!this.canvas.mine.helps) return null;
    const { locks } = navigator; if (!locks) return () => {}; this.turns ??= { n: 0, held: new Promise((got) => { locks.request('heavy-work', { ifAvailable: true }, (lock) => (lock ? new Promise((end) => got(end)) : got(null))).catch(() => got(() => {})); }) };
    const t = this.turns; t.n++; const end = await t.held, back = () => { if (--t.n > 0) return; if (this.turns === t) this.turns = null; end?.(); }; if (end) return back; back(); return null;
  }
  helps(yes) { return this.canvas.shareHere('helps', yes); }
  changedHelp() { this.offer(); if (!this.canvas.mine.helps) for (const h of [...this.crew.helping.values()]) if (!h.own) this.crew.drop(h, true); }
  who(by) { return this.canvas.nameOf(this.canvas.space.self(by)); }
  asked({ by, name }) {
    if (this.canvas.mine.helps === true || this.tired || Date.now() - (this.askedAt ?? -1e9) < 3_600_000 || !this.canvas.space.inside(by)) return; this.askedAt = Date.now();
    this.canvas.note(`${this.who(by)}’s “${name}” has a lot to work out. This tab can help until you close or reload it. It works sealed off: it cannot see your files, or reach the web.`, 'Help', () => { this.helps(true); this.canvas.note('This tab helps with heavy work until you close or reload it. You can change that in the settings, under Heavy work.'); }, 45_000);
  }
  /** Someone whose computer is working for others sees that, and can stop it. */
  changed(x) {
    if (x?.wrong) this.canvas.note(`What ${x.wrong}’s computer sent back was not right, so that part was done again.`);
    for (const [k, c] of this.cards) if (!this.crew.helping.has(k)) { clearTimeout(c.timer); c.note?.remove(); this.cards.delete(k); }
    for (const h of this.crew.helping.values()) if (!h.own && !this.cards.has(h.k)) { const c = { note: null, timer: setTimeout(() => { c.note = this.canvas.note(`Helping ${this.who(h.by)} with “${h.name}”.`, 'Stop', () => this.crew.drop(h, true), 36e5); }, 1500) }; this.cards.set(h.k, c); }
    this.telling ??= setTimeout(() => { this.telling = null; this.canvas.onTogether?.(); }, 300);
  }
  /** For a tool. While it is only being tried out it gets this computer alone: `first` tells when there is an answer, or none will come. */
  spread(frame, items, code, data, onGot, localOnly = false) {
    if (!Array.isArray(items) || typeof code !== 'string' || code.length > 500_000) throw Error('Give a list, and the work as a function: space.spread(items, (item, data) => answer).'); if (items.length > 100_000) throw Error('That is too many parts. Put several in one: at most 100000.');
    let first; const began = new Promise((ok) => { first = ok; }), alone = () => localOnly || frame.trial || frame.poke || this.canvas.looking !== null || !this.canvas.space.member, job = this.crew.spread({ code, items, data, name: frame.name, onGot: (got, how) => { onGot(got, how); first(); }, alone, key: frame.id });
    job.first = began; (frame.spreads ??= new Set()).add(job); job.finally(() => { first(); frame.spreads.delete(job); }).catch(() => {}); return job;
  }
  /** For the panel. */
  lines() { return [...[...this.crew.jobs.values()].map((j) => ({ text: j.name, small: `${Math.floor((j.state.done / Math.max(1, j.state.of)) * 100)}%${j.state.helpers.length ? `, with ${[...new Set(j.state.helpers)].join(', ')}` : ''}`, stop: j.stop })), ...[...this.crew.helping.values()].map((h) => ({ text: `${h.name} for ${h.own ? 'you' : this.who(h.by)}`, small: `${h.done} done`, stop: () => this.crew.drop(h, true) }))]; }
}
