// Who may use whose model in this canvas. Somebody with a model lets everyone here use it, at a machine of theirs or in this browser.
// Somebody without one asks for it right where they miss it.
import { el } from './canvas.mjs'; import { kindOf, lenders, Lending } from '../models/lend.mjs';

export const quoted = (names) => { const q = names.slice(0, 3).map((n) => `“${n}”`), more = names.length - q.length; return more ? `${q.join(', ')} and ${more} more` : q.length > 1 ? `${q.slice(0, -1).join(', ')} and ${q.at(-1)}` : q[0] ?? ''; };
const named = (x, kind) => x.think.filter((m) => kindOf(m) === kind && !m.own).map((m) => m.name); // what is this person's alone is not among what they could lend

export class Loans {
  constructor({ canvas, space, models }) {
    Object.assign(this, { canvas, space, models, own: new Lending(), asked: new Map(), cards: new Map(), hopes: null });
    this.own.serve(space, (by, r) => space.isMe(by) || canvas.mine.lends?.[kindOf(r)] === true, () => Promise.all([models.settings(), canvas.refreshRules()])); space.on('say:borrow', (d, f) => this.wanted(f.by));
    models.on('change', () => { this.offer(); this.arrived(); }); space.on('people', () => { for (const c of [...this.cards.values()]) if (c.done()) c.close(); if (!models.ready()) canvas.tellAll('work'); }); this.offer();
    models.lack = () => { const l = this.could; return l && `No model yet. ${l.name} has one here${l.here ? '' : ', but is away now'}. ${l.here ? 'You can ask for it' : 'You can ask for it when they are back'}, or ${models.far ? 'choose one of your own' : 'start Ollama, LM Studio or llama.cpp on this computer'}.`; };
  }
  /** What the models of this very browser are to the others. The ones that come from others are not offered again, and neither is what a plan of this person's pays for. */
  offer() {
    const { space, own } = this; own.routes = new Map(this.models.all.filter((r) => !r.id.startsWith('machine:') && !r.only && !r.alternative && (!this.models.localOnly || r.near === 0)).map((r) => [r.id, r])); const { think, lends, ...rest } = space.offers ?? {}, now = own.routes.size ? { think: own.offers(this.canvas.mine.lends), lends: this.canvas.mine.lends ?? {} } : {};
    if (JSON.stringify({ think, lends }) !== JSON.stringify({ think: now.think, lends: now.lends })) { space.offers = { ...rest, ...now }; space.here(); }
  }
  /** What this person could let the others use: at their machines that are there now, and in this browser. */
  mine() {
    const { space } = this, me = space.self(space.me.pub), out = [];
    for (const s of space.present) { const p = space.people.get(s.by); if (p?.machine && p.owner === me && space.inside(s.by) && s.offers) { const x = out.find((y) => y.pub === s.by) ?? out[out.push({ pub: s.by, name: p.name, sids: [] }) - 1]; Object.assign(x, { think: Array.isArray(s.offers.think) ? s.offers.think : [], lends: s.offers.lends ?? {}, crew: s.offers.crew > 0 }).sids.push(s.sid); } } // one that has just started again may be listed twice: the later one counts
    if (this.own.routes.size) out.push({ pub: null, name: 'this browser', think: this.own.offers(), lends: this.canvas.mine.lends ?? {}, crew: false }); return out;
  }
  async turn(x, more) { const lends = (x.lends = { ...x.lends, ...more }); if (x.sids) { for (const sid of x.sids) await this.space.say('lend', lends, sid); return; } await Promise.all(Object.entries(more).map(([k, on]) => this.canvas.shareHere(k, on))); }
  changedLoan(kind, on) {
    if (!on) this.own.revoke(this.space, kind);
    this.offer();
  }
  /** One line with a box to tick for each thing it could do for everyone. */
  switches(x) {
    const box = (k, text) => el('label', { className: 'tick' }, el('input', { type: 'checkbox', checked: x.lends[k] === true, disabled: x.lends.fixed === true, onchange: (e) => this.turn(x, { [k]: e.currentTarget.checked }) }), el('span', { textContent: text + (x.pub ? '' : ' · until this tab closes or reloads') })), free = named(x, 'free'), paid = named(x, 'paid');
    return [free.length ? box('free', `Everyone here may use ${quoted(free)}`) : null, paid.length ? box('paid', `Everyone here may use ${quoted(paid)}. You pay for it, and some providers forbid it`) : null, x.crew ? box('crew', 'It helps everyone here with heavy work') : null].filter(Boolean);
  }
  /** One box for all of the free ones, to tick when letting somebody in: who may change everything needs a model for it. */
  welcome() {
    const all = this.mine().filter((x) => named(x, 'free').length), names = [...new Set(all.flatMap((x) => named(x, 'free')))]; if (!all.length) return null;
    return el('label', { className: 'tick' }, el('input', { type: 'checkbox', checked: all.every((x) => x.lends.free === true), disabled: all.every((x) => x.lends.fixed === true), onchange: (e) => { for (const x of all) if (!x.lends.fixed) this.turn(x, { free: e.currentTarget.checked }); } }), el('span', { textContent: `Everyone here may use my ${names.length > 1 ? 'models' : 'model'} to make tools: ${quoted(names)}${all.some((x) => !x.pub) ? ' (in this tab until it closes or reloads)' : ''}` }));
  }

  // --- having none, and asking for one
  get lenders() { return lenders(this.space); }
  /** Who could help this person to a model: { name, here, asked }, or null. */
  get could() { const all = this.lenders, l = all.find((x) => x.sids.length) ?? all[0]; return l ? { name: l.name, here: l.sids.length > 0, asked: Date.now() - (this.asked.get(l.by) ?? 0) < 60_000 } : null; }
  async borrow(l = this.lenders.find((x) => x.sids.length)) {
    if (!l) return; if (!l.sids.length) return void this.canvas.note(`${l.name} is not here now. Ask again when they are.`); if (Date.now() - (this.asked.get(l.by) ?? 0) < 60_000) return void this.canvas.note(`You have just asked ${l.name}.`);
    this.asked.set(l.by, Date.now()); this.hopes = l; this.canvas.tellAll('work'); setTimeout(() => this.canvas.tellAll('work'), 60_100); this.canvas.note(`Asked ${l.name}. If they agree, it is there by itself.`); for (const sid of l.sids) await this.space.say('borrow', {}, sid).catch(() => {});
  }
  arrived() { const l = this.hopes; if (!l || this.lenders.some((x) => x.by === l.by)) return; const r = this.models.all.find((m) => m.near === 2); if (!r) return; this.hopes = null; this.asked.delete(l.by); this.canvas.note(`You can use “${r.name}” now. ${l.name} lets everyone here use it.`); }
  /** Somebody without a model would like to use one of this person's. */
  wanted(by) {
    const { space, canvas } = this, who = space.self(by); if (!space.takesPart(by) || space.isMe(by) || space.people.get(by)?.machine || Date.now() - (this.asked.get('from ' + who) ?? 0) < 300_000) return;
    const all = this.mine().filter((x) => !x.lends.fixed), pick = (kind) => all.find((x) => x.lends[kind] !== true && named(x, kind).length), kind = pick('free') ? 'free' : 'paid', x = pick(kind); if (!x) return; this.asked.set('from ' + who, Date.now());
    const what = quoted(named(x, kind)), done = () => { const now = this.mine().find((y) => y.pub === x.pub); return !now || now.lends[kind] === true; }, close = () => { n.remove(); this.cards.delete(who); };
    const n = canvas.note(`${canvas.nameOf(who)} would like to use your model. ${what} ${x.pub ? `on ${x.name}` : 'in this tab, until you close or reload it,'} would then answer everyone in this canvas.${kind === 'paid' ? ' You pay for that, and some providers forbid it.' : ''}`, 'Lend it', async () => { this.cards.delete(who); await this.turn(x, { [kind]: true }); canvas.note(`Everyone here can use it now. To end that, press the name at the top left and look under ${x.pub ? 'Machines' : 'Model'}.`); }, 90_000); this.cards.set(who, { done, close });
  }
}
