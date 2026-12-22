// The host's own panel, behind the round button in the corner. No piece can draw over the button or change what it opens, so
// whatever happens on the canvas, this always gets you back.
import { NAME, VERSION } from '../name.mjs';
import { makeLink, readLink, newSpace, doorOf } from '../core/invite.mjs';
import { homesOf } from '../core/connect.mjs';
import { greet, handOver, readPair } from '../core/pair.mjs';
import { shortId } from '../core/space.mjs';
import { later } from '../core/state.mjs';
import { el } from './canvas.mjs';
import { SHELL } from './start.mjs'; import { READY } from './ready.mjs';
const when = (at) => { const d = new Date(at), today = new Date().toDateString() === d.toDateString(); return d.toLocaleString([], today ? { hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };
const copy = async (text, by) => { try { await navigator.clipboard.writeText(text); } catch { const t = el('textarea', { value: text }); document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); } const was = by.textContent; by.textContent = 'Copied'; setTimeout(() => { by.textContent = was; }, 1500); };

export class Sheet {
  constructor(o) {
    Object.assign(this, o); const { canvas, space, models } = this;
    this.dot = el('button', { id: 'dot', title: `${NAME}: people, models, machines, looking back`, ariaLabel: 'Canvas settings', onclick: () => this.toggle() }); this.el = el('aside', { id: 'sheet', hidden: true }); this.root.append(this.el, this.dot);
    canvas.onDot = () => this.toggle(true); canvas.onTouch = () => { if (!this.el.hidden && !canvas.looking) this.toggle(false); }; canvas.onPanel = (what) => { this.toggle(true); if (what === 'people') return this.invite(); this.el.querySelector(`[data-part=${what}]`)?.scrollIntoView({ block: 'start' }); }; canvas.onVersions = (p) => this.versions(p); canvas.onCode = (p) => this.code(p); canvas.onBoth = (p, others) => this.both(p, others); canvas.onLost = (d) => this.lost(d);
    const again = () => { this.light(); if (!this.el.hidden && !this.busy) this.draw(); }; let clock = null; const soon = () => { clearTimeout(clock); clock = setTimeout(again, 150); };
    space.on('links', soon); space.on('people', soon); space.on('change', (ids) => { if ([...ids].some((id) => /^(canvas|piece|theme)/.test(id))) soon(); this.count(); }); models.on('change', soon); this.light();
    addEventListener('pointerdown', (e) => { if (!this.el.hidden && !canvas.looking && !this.el.contains(e.target) && !this.dot.contains(e.target) && !canvas.cards.contains(e.target)) this.toggle(false); });
  }
  toggle(on = this.el.hidden) { this.el.hidden = !on; this.dot.classList.toggle('open', on); if (on) { this.models.look(); this.draw(); } else if (this.canvas.looking) this.canvas.look(null); }
  /** The button's colour says whether others can be reached and whether everything here is also kept somewhere else. */
  light() { const homes = [...this.net.homes.values()], open = homes.filter((h) => h.state === 'open'), near = this.net.count > 0; this.dot.dataset.state = open.some((h) => h.saved) ? 'kept' : open.length || near ? 'busy' : homes.length ? 'away' : 'alone'; }
  row(...kids) { return el('div', { className: 'row' }, ...kids); }
  part(name, title, ...kids) { const s = el('section', {}, el('h3', { textContent: title }), ...kids); s.dataset.part = name; return s; }
  button(text, run, cls = '') { return el('button', { textContent: text, className: cls, onclick: (e) => run(e.currentTarget) }); }
  /** A field that asks for one thing and says what went wrong in words. */
  field(place, label, run, value = '') { const i = el('input', { placeholder: place, value, spellcheck: false }), why = el('p', { className: 'small bad' }), go = this.button(label, async () => { if (!i.value.trim()) return i.focus(); why.textContent = ''; go.disabled = true; try { await run(i.value.trim()); i.value = ''; } catch (e) { why.textContent = e.message; } go.disabled = false; }, 'primary'); i.onkeydown = (e) => { if (e.key === 'Enter') go.click(); }; i.onfocus = () => { this.busy = true; }; i.onblur = () => { this.busy = false; }; return el('div', {}, this.row(i, go), why); }

  draw() {
    const { space, canvas, models } = this, scroll = this.el.scrollTop, main = space.state.get('canvas:main'), homes = homesOf(space), held = [...this.net.homes.values()], everyone = space.everyone(), others = everyone.filter((p) => !p.machine && !p.me);
    const name = el('input', { className: 'title', value: main?.name ?? 'Canvas', maxLength: 60, ariaLabel: 'Name of this canvas', onchange: () => space.set({ 'canvas:main': { name: name.value.trim() || 'Canvas' } }, 'Renamed the canvas') });
    const kept = held.filter((h) => h.state === 'open' && h.saved).map((h) => h.name ?? 'a machine'), state = kept.length ? `Kept here and on ${kept.join(' and ')}.` : held.some((h) => h.state === 'open') ? 'Saving to your machine…' : homes.length ? 'Kept here. Your machine cannot be reached now; it will catch up.' : 'Kept on this computer.';
    this.el.replaceChildren(el('header', {}, name, this.button('×', () => this.toggle(false), 'plain')), el('p', { className: 'small', textContent: state }),
      this.part('people', 'People', ...(others.length ? [el('p', { textContent: others.map((p) => p.name + (p.here ? '' : ' (away)')).join(', ') })] : []), this.inviting ?? this.row(this.button('Invite someone', () => this.invite(), 'primary'))),
      this.part('ready', 'Ready-made', this.row(...READY.map((r) => this.button(r.name, () => this.add(r)))), el('p', { className: 'small', textContent: 'Use one as it is, or click it and say what it should do differently.' })),
      this.back(),
      this.part('model', 'Model', this.route(null, 'Nearest that is ready', models.all[0] ? `now ${models.all[0].name}` : 'none found yet'), ...models.all.slice(0, 14).map((r) => this.route(r.id, r.name, r.where ?? '')), this.addingModel ?? this.row(this.button('Add one by address', () => { this.addingModel = this.field('http://127.0.0.1:8080/v1', 'Add', (v) => this.addModel(v)); this.draw(); }), ...(this.extras.models ?? []).map((x) => this.button(x.text, x.run)))),
      this.part('machines', 'Machines', ...homes.map((h) => { const l = held.find((x) => x.urls?.some((u) => h.urls.includes(u))) ?? held.find((x) => x.url && h.urls.some((u) => x.url.includes(new URL(u).host))); return this.row(el('span', { className: 'grow' }, el('i', { className: 'light ' + (l?.state === 'open' ? 'on' : '') }), h.name), el('small', { textContent: l?.no ?? (l?.state === 'open' ? (l.saved ? 'has everything' : 'saving') + ([...space.people.keys()].some((k) => k.startsWith(h.id.slice(12))) ? '' : ', sealed') : 'away') }), this.button('×', () => space.set({ [h.id]: { $gone: true } }, `Stopped using ${h.name}`), 'plain')); }), homes.length ? null : el('p', { className: 'small', textContent: 'A machine that stays on keeps the canvas reachable when everyone else is away: a PC at home, a cheap cloud box, a Raspberry Pi. It can also lend you its models.' }), this.extras.pair && !homes.length ? this.row(this.button('Use this computer', () => this.pair(this.extras.pair), 'primary')) : this.addingMachine ?? this.row(this.button('Add a machine', () => { this.addingMachine = el('div', {}, el('p', { className: 'small', textContent: `Start ${NAME} on it with “node home.mjs” and paste the line it shows. One that should only keep a sealed copy, and read nothing, is added by its address alone:` }), this.field('http://192.168.1.20:4747/#pair=…', 'Add', (v) => this.pair(v))); this.draw(); }))),
      this.part('canvas', 'This canvas', this.row(this.button('New canvas', () => this.create()), this.button('Open one', () => { this.opening = this.field('Paste an invite', 'Open', async (v) => { readLink(v); this.open(v.replace(/^.*#/s, '')); }); this.draw(); }), this.button('Switch', () => this.pick())), this.opening ?? null, this.row(this.button('Save a copy', () => this.save()), this.button('Load a copy', () => this.load()), this.button('Plain bar and background', () => space.set(SHELL, 'Put back the plain bar and background'))), el('p', { className: 'small', textContent: `${NAME} ${VERSION} · ${space.history.log.size} changes · you are ${space.me.name}` })));
    this.el.scrollTop = scroll;
  }
  route(id, name, where) { const on = (this.models.chosen ?? null) === id; return el('label', { className: 'pick' + (on ? ' on' : '') }, el('input', { type: 'radio', name: 'model', checked: on, onchange: () => this.models.choose(id).then(() => this.draw()) }), el('span', { textContent: name }), el('small', { textContent: where })); }
  async addModel(v) { let base = /^https?:\/\//.test(v) ? v : 'http://' + v; const [addr, key] = base.split(/\s+/); base = addr.replace(/\/+$/, ''); if (!/\/v\d/.test(base)) base += '/v1'; const saved = ((await this.kv.get('servers')) ?? []).filter((s) => s.base !== base); await this.kv.set('servers', [...saved, { base, key: key ?? null }]); const found = await this.models.look(); if (!found.some((r) => r.id.startsWith('url:' + base))) { await this.kv.set('servers', saved); throw Error('No models answered there. If it needs a key, type it after the address, with a space between.'); } this.addingModel = null; this.busy = false; this.draw(); }

  // --- letting others in
  async invite() {
    const { space } = this, homes = homesOf(space), urls = homes.flatMap((h) => h.urls), base = urls.find((u) => u.startsWith('https:')) ?? urls.find((u) => !/localhost|127\./.test(u)) ?? null;
    const link = await makeLink({ root: space.link.root, key: space.link.key, by: space.me, hints: { name: space.state.get('canvas:main')?.name ?? 'Canvas', ...(urls.length && { homes: urls.slice(0, 4) }) } }), text = base ? `${base}/#${link}` : link, b = this.button('Copy', () => copy(text, b), 'primary');
    this.inviting = el('div', {}, el('p', { className: 'small', textContent: base ? `Anyone with this link comes straight in, in any browser${/^http:\/\/(10|192|172|169)\./.test(base) ? ' on the same network' : ''}. They can see and change everything here, so send it only to them.` : `They paste this into ${NAME} under “Open one”. They can see and change everything here, so send it only to them. Add a machine and it becomes a link that opens in any browser.` }), this.row(el('input', { value: text, readOnly: true, onfocus: (e) => e.target.select() }), b)); this.draw();
  }
  /** Puts a ready-made tool on the canvas. */
  async add({ name, w, h, code }) { const { canvas, space } = this, id = 'piece:' + shortId(), [x, y] = canvas.spot(w, h); await space.set({ [id]: { name, code, x, y, w, h } }, `Added ${name}`); this.toggle(false); canvas.focus(id); canvas.reveal({ x, y, w, h }); }
  async pair(line, quiet = false) {
    if (!line.includes('#')) return this.keepAt(line); const { space } = this, link = await makeLink({ root: space.link.root, key: space.link.key, by: space.me, kind: 'machine', hints: { name: space.state.get('canvas:main')?.name ?? 'Canvas' } }), got = await handOver(line, link); if (/^\s*http:\/\/(localhost|127\.)/.test(line)) await this.kv.set('near', { id: got.pub.slice(0, 10), url: readPair(line).url }); // on this very computer: tried first, and only by this browser
    await space.set({ ['canvas:home-' + got.pub.slice(0, 10)]: { name: got.name, urls: got.urls } }, `${got.name} holds this canvas now`, false); this.net.tell({ again: space.address }); this.addingMachine = null; this.busy = false; if (!quiet) this.canvas.note(`${got.name} holds this canvas now.`); this.draw();
  }
  /** A machine that is told nothing but where the sealed changes go. */
  async keepAt(text) {
    let url; try { url = new URL(/^https?:\/\//.test(text) ? text : 'http://' + text).origin; } catch { throw Error('That is not an address. It looks like http://192.168.1.20:4747'); }
    const got = await greet(url), id = 'canvas:home-' + got.id; await this.space.set({ [id]: { name: got.name, urls: [url] } }, `${got.name} keeps a sealed copy now`, false); this.addingMachine = null; this.busy = false; this.canvas.note(`${got.name} keeps a sealed copy now. It cannot read it.`); this.draw();
  }
  async create() { const link = await newSpace(this.space.me, { name: 'New canvas' }); this.open(link); }
  async pick() { const all = (await this.spaces.all()).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)); this.dialog('Your canvases', el('div', { className: 'list' }, all.map((s) => el('button', { className: 'item', onclick: () => this.open(s.address.slice(0, 12)) }, el('b', { textContent: s.name ?? 'Canvas' }), el('small', { textContent: s.address === this.address ? 'open now' : s.at ? when(s.at) : '' }))))); }

  // --- looking back
  back() {
    const { space, canvas } = this, order = space.history.order(), n = canvas.looking ? order.findIndex((e) => e.id === canvas.looking.last) + 1 : order.length, range = el('input', { type: 'range', min: 1, max: order.length, value: n, ariaLabel: 'Look back' }), said = el('p', { className: 'small' });
    const tell = (k) => { const e = order[k - 1]; said.textContent = k >= order.length ? `Now. ${order.length} changes so far.` : `${when(e.at)} · ${space.people.get(e.by)?.name ?? 'Someone'}: ${e.why || (e.do === 'join' ? 'came in' : 'a change')}`; }; tell(n);
    range.oninput = () => { this.busy = true; tell(+range.value); clearTimeout(this.sliding); this.sliding = setTimeout(() => { canvas.look(+range.value >= order.length ? null : +range.value, order); acts.hidden = !canvas.looking; }, 90); }; range.onchange = () => { this.busy = false; };
    const acts = this.row(this.button('Bring all of it back', () => canvas.bringBack(canvas.looking.n).then(() => this.draw())), this.button('Only the tools', () => canvas.bringBack(canvas.looking.n, ['piece', 'theme']).then(() => this.draw())), this.button('Back to now', () => { canvas.look(null); this.draw(); }, 'primary')); acts.hidden = !canvas.looking;
    return this.part('back', 'Look back', range, said, acts, this.row(this.button('Undo', () => space.undo()), this.button('Redo', () => space.redo())));
  }
  count() { /* the slider follows on the next draw */ }

  dialog(title, ...kids) { const d = el('div', { className: 'card dialog' }, el('header', {}, el('b', { textContent: title }), this.button('×', () => d.remove(), 'plain')), ...kids); this.canvas.cards.append(d); return d; }
  versions(p) {
    const list = this.canvas.versions(p.id), use = (v) => { this.space.set({ [p.id]: { code: v.code, ...(v.libs && { libs: v.libs }) } }, `Back to an earlier ${p.name}`); d.remove(); };
    const d = this.dialog(`Versions of ${p.name}`, el('div', { className: 'list' }, list.map((v, i) => el('div', { className: 'item' }, el('span', { className: 'grow' }, el('b', { textContent: v.why || 'A change' }), el('small', { textContent: `${this.canvas.nameOf(v.by)}, ${when(v.at)}` })), v.code === p.code && i === list.findIndex((x) => x.code === p.code) ? el('small', { textContent: 'in use' }) : this.button('Use this', () => use(v))))));
  }
  code(p) { const t = el('textarea', { className: 'code', value: p.code, spellcheck: false }), d = this.dialog(p.name, t, this.row(this.button('Copy', (b) => copy(t.value, b)), this.button('Save', async () => { if (t.value !== p.code) await this.space.set({ [p.id]: { code: t.value } }, `Edited ${p.name} by hand`); d.remove(); }, 'primary'))); }
  /** Two people changed one piece at the same moment. Neither version is lost; a model can make one of the two. */
  both(p, others) {
    const who = this.canvas.nameOf(this.canvas.author(p.id).by), name = (o) => this.canvas.nameOf(o.by), d = this.dialog(`${p.name} was changed twice at once`, el('p', { textContent: `You see the version by ${who}.` }), el('div', { className: 'list' }, others.map((o) => el('div', { className: 'item' }, el('b', { className: 'grow', textContent: `The one by ${name(o)}` }), this.button('Use it', () => { this.space.set({ [p.id]: { code: o.v } }, `Took ${name(o)}’s ${p.name}`); d.remove(); })))), this.row(this.button('Keep this one', () => { this.space.set({ [p.id]: { code: p.code } }, `Kept ${who}’s ${p.name}`); d.remove(); }), this.button('Make one of both', () => { d.remove(); this.canvas.build(`Two people changed this piece at the same moment. Make one version that has what each of them added.\n\n${others.map((o) => `The version by ${name(o)}:\n\`\`\`html\n${o.v}\n\`\`\``).join('\n\n')}`, p.id); }, 'primary')));
  }
  lost({ name, count, of, names }) { return new Promise((ok) => { const end = (v) => { d.remove(); ok(v); }, d = this.dialog(`The new ${name} shows less`, el('p', { textContent: `${count} of ${of} that you could see are no longer shown: ${names}${count > 3 ? ' and more' : ''}. They are still saved.` }), this.row(this.button('Keep the old one', () => end('keep')), this.button('That is fine', () => end('use')), this.button('Have it show them', () => end('mend'), 'primary'))); d.querySelector('.plain').onclick = () => end('keep'); }); }

  // --- a copy in a file: everything, still sealed, and the link that opens it
  async save() { const { space } = this, text = JSON.stringify({ kind: 'canvas', link: await makeLink({ root: space.link.root, key: space.link.key, by: space.me, hints: space.link.hints }), changes: [...space.history.log.values()].sort(later).map((e) => e.s) }), a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: `${(space.state.get('canvas:main')?.name ?? 'canvas').replace(/[^\w -]+/g, '').trim() || 'canvas'}.${NAME.toLowerCase()}` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); this.canvas.note('Saved. The file holds the whole canvas and the key to it, so keep it somewhere safe.'); }
  load() { const i = el('input', { type: 'file' }); i.onchange = async () => { try { const f = JSON.parse(await i.files[0].text()), link = readLink(f.link), { address } = await doorOf(link.key), { storeFor } = await import('../core/store-web.mjs'), { History } = await import('../core/history.mjs'), h = new History({ address, key: link.key, root: link.root }), came = await h.take(await h.read(f.changes)); if (!came.length) throw Error('There is no canvas in that file.'); await storeFor(address).add(came); await this.spaces.update(address, (r) => ({ cursors: {}, name: link.hints.name ?? 'Canvas', ...r, link: f.link, address, at: Date.now() })); this.open(address.slice(0, 12)); } catch (e) { this.canvas.note(`That file could not be opened: ${e.message}`); } }; i.click(); }
}
