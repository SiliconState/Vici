// Finds what is on the canvas: its tools, what is in them, what was asked for, and who belongs to it. It looks through what this device has, and only while the box is open. With nothing typed yet it is a list of
// the tools, the one used last first: with a hundred of them that is the quickest way about.
import { reviewRecords } from './review.mjs';
import { el, listed } from './canvas.mjs'; import { ownKind } from '../core/jobs.mjs'; import { READY, numberOf } from './ready.mjs';
export const LENS = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="7" cy="7" r="4.65"/><path d="m10.5 10.5 3.6 3.6"/></svg>';
/** How many of each sort are shown. More of the word is quicker than a longer list. */
const MOST = { tools: 40, records: 24, said: 12, people: 12, ready: 3 };
/** The same letters however they are written: large or small, with an accent or without. */
const plain = (s) => String(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
/** A text around the first of these words, so that one sees why it is here: in pieces, and every second one is a word that was looked for. */
function around(text, words) {
  const flat = String(text).replace(/\s+/g, ' ').trim(), low = flat.toLowerCase(), at = Math.min(...words.map((w) => low.indexOf(w)).filter((i) => i >= 0)); if (at === Infinity) return [flat.slice(0, 160)];
  let from = at > 34 ? flat.lastIndexOf(' ', at - 22) + 1 || at - 22 : 0; if (at - from > 60) from = at - 22; const [first, ...rest] = flat.slice(from, from + 160).split(new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|')})`, 'i')); return [(from ? '…' : '') + first, ...rest];
}
/** Search public fields, including numbers and the ID. File storage keys are not fields. */
function textsOf(r) {
  const texts = [];
  for (const k of Object.keys(r)) {
    if (k[0] === '$' || k === 'id') continue;
    const v = r[k];
    if (typeof v === 'number') texts.push(String(v));
    else if (typeof v === 'string' && v && v.length < 100_000 && !v.startsWith('data:')) texts.push(v);
  }
  texts.push(r.id);
  return texts;
}
const tags = (p) => /data-record|dataset\.record|data-file|dataset\.file|sought/.test(p.code);

export class Find {
  constructor(sheet) {
    this.sheet = sheet; const { canvas, root, home } = sheet; this.canvas = canvas; this.on = -1; this.hits = [];
    this.door = el('button', { id: 'find', type: 'button', title: 'Find something here (Ctrl F)', ariaLabel: 'Find something here', innerHTML: LENS, onclick: () => this.toggle() }); sheet.el.after(this.door); /* behind the panel, so that the key Tab goes from the name into the panel it opened */ canvas.finder = this.door;
    this.field = el('input', { type: 'text', placeholder: 'Find something here', ariaLabel: 'Find something here', autocomplete: 'off', spellcheck: false, enterKeyHint: 'go', oninput: () => this.draw(), onkeydown: (e) => this.key(e) }); for (const [k, v] of Object.entries({ role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'found', 'aria-autocomplete': 'list' })) this.field.setAttribute(k, v);
    this.list = el('div', { id: 'found', role: 'listbox', ariaLabel: 'Found' }); this.el = el('div', { id: 'finder', hidden: true, role: 'dialog', ariaLabel: 'Find' }, el('div', { className: 'ask' }, el('span', { innerHTML: LENS }), this.field, el('button', { type: 'button', className: 'plain', textContent: '×', ariaLabel: 'Close', onclick: () => this.close(true) })), this.list); root.append(this.el);
    canvas.onFind = () => { if (!this.el.hidden && this.el.contains(document.activeElement)) return false; this.toggle(true); return true; };
    addEventListener('pointerdown', (e) => { if (!this.el.contains(e.target) && !this.door.contains(e.target)) this.close(); });
  }
  toggle(on = this.el.hidden) {
    if (!on) return this.close(true); this.selection = null; const at = this.canvas.where; if (this.el.hidden) this.from = this.el.contains(at) ? null : at; if (this.canvas.narrow) this.sheet.toggle(false); else this.sheet.aside(); this.el.hidden = false; this.door.classList.add('open'); this.field.select(); this.field.focus({ preventScroll: true }); this.draw();
  }
  /** `back`: the keyboard goes back to where it was. Not when somebody goes on to something else: then it is there already. */
  close(back = false) { if (this.el.hidden) return; this.el.hidden = true; this.door.classList.remove('open'); this.list.replaceChildren(); this.hits = []; if (back) { const to = this.from?.isConnected && this.from !== document.body ? this.from : this.door.offsetWidth ? this.door : null; if (to) this.canvas.goTo(to); } this.from = null; }
  key(e) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (step) { e.preventDefault(); const n = this.hits.length; if (n) this.mark((this.on + step + n) % n); }
    else if (e.key === 'Enter') { e.preventDefault(); this.hits[Math.max(0, this.on)]?.click(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (this.field.value) { this.field.value = ''; this.draw(); } else this.close(true); }
  }
  mark(i) { this.hits.forEach((h, n) => { h.classList.toggle('on', n === i); h.setAttribute('aria-selected', String(n === i)); }); this.on = i; const h = this.hits[i]; if (h) { this.field.setAttribute('aria-activedescendant', h.id); h.scrollIntoView({ block: 'nearest' }); } else this.field.removeAttribute('aria-activedescendant'); }

  /** Everything that has all of the words, sort by sort: [title, [{ text, note, run }], how many there are]. */
  look(value) {
    const { canvas, sheet } = this, { space } = sheet, words = plain(value).split(/\s+/).filter(Boolean), raw = value.toLowerCase().split(/\s+/).filter(Boolean), has = (...texts) => { const all = plain(texts.join('\n')); return words.every((w) => all.includes(w)); }, out = [], add = (title, most, all) => { if (all.length) out.push([title, all.slice(0, most), all.length]); };
    const all = canvas.pieces(), used = (p) => canvas.frames.get(p.id)?.z ?? 0, tools = all.filter((p) => !p.dock).sort((a, b) => used(b) - used(a) || a.y - b.y || a.x - b.x), go = (id) => canvas.show(id);
    add('Tools', MOST.tools, tools.filter((p) => has(p.name)).map((p) => ({ text: around(p.name, raw), note: p.mine ? 'your own version' : '', run: () => go(p.id) }))); if (!words.length) return out;
    // Rank before truncating. Timestamps like 01:53:57.455Z shouldn't bury a
    // magnitude of 7.4, even when the timestamp precedes it in the same row.
    const found = [], priority = [], exact = value.trim(), numeric = Number.isFinite(Number(exact));
    let count = 0;
    for (const kind of canvas.state.kinds().keys()) {
      if (ownKind(kind)) continue;
      let choices;
      for (const r of kind === 'file' ? canvas.rows(kind) : canvas.state.list(kind)) {
        const texts = textsOf(r); if (!has(...texts)) continue;
        count++;
        const direct = r.id === exact, number = numeric && texts.includes(exact);
        const bucket = direct || number ? priority : found;
        if (!direct && bucket.length >= MOST.records) continue;
        choices ??= canvas.showing(kind).sort((a, b) => Number(tags(b)) - Number(tags(a)) || !!a.dock - !!b.dock || used(b) - used(a));
        const text = direct || number ? exact : texts.find((t) => words.some((w) => plain(t).includes(w))) ?? texts[0];
        const note = kind !== 'file' && choices.length === 1 && tags(choices[0]) ? choices[0].name : r.id;
        const item = { text: around(text, raw), note, run: () => this.reveal(r.id, choices) };
        if (direct) bucket.unshift(item); else bucket.push(item);
      }
    }
    if (count) out.push(['Records', priority.concat(found).slice(0, MOST.records), count]);
    add('Asked for', MOST.said, sheet.chat.items().filter((i) => i.text && has(i.text, i.says ?? '')).reverse().map((i) => ({ text: around(has(i.text) || !i.says ? i.text : i.says, raw), note: sheet.chat.name(i.by), run: () => sheet.chat.to(i.key) })));
    add('People and machines', MOST.people, space.everyone().filter((p) => !p.device && !p.agent && has(p.name)).map((p) => ({ text: around(p.name, raw), note: space.isMe(p.pub) ? 'you' : p.there ? 'here now' : 'away', run: () => canvas.panel(p.machine ? 'machines' : 'who') })));
    if (canvas.shapes) add('Ready to add', MOST.ready, READY.filter((r) => !tools.some((p) => numberOf(r, p.code) || p.code === r.code) && (has(r.name) || words.some((w) => w.length > 2 && r.asked.some((a) => w.startsWith(a) || a.startsWith(w))))).map((r) => ({ text: around(r.name, raw), note: r.does, run: () => sheet.add(r) })));
    return out;
  }
  // Probe only on selection, never for every keystroke. A summary may use a
  // kind without showing any of its rows. Ask for an acknowledgement, not text.
  async reveal(record, choices) {
    const { canvas, sheet } = this, state = canvas.state, token = this.selection = {};
    if (record.startsWith('file:')) {
      const exact = canvas.pieces().filter((p) => !p.dock && /data-file/.test(p.code) && p.code.includes(record));
      choices = [...new Set([...exact.map((p) => p.id), ...choices.map((p) => p.id)])].map((id) => canvas.piece(id)).filter(Boolean);
    }
    const live = choices.filter((p) => canvas.frames.get(p.id)?.seen);
    const shown = live.length && (choices.length > 1 || !tags(live[0])) ? await Promise.all(live.map((p) => canvas.frames.get(p.id).request('tagged', 300, { record }))) : [];
    if (token !== this.selection || canvas.state !== state) return;
    const tool = live[shown.indexOf(true)] ?? choices.find(tags);
    if (tool && canvas.piece(tool.id)) {
      canvas.show(tool.id);
      if (await canvas.seek(tool.id, record) || canvas.focused !== tool.id) return;
    }
    if (token !== this.selection || canvas.state !== state) return;
    const row = canvas.row(record);
    if (!row) return canvas.note('The record is no longer here.');
    const fields = Object.fromEntries(Object.entries(row).filter(([k]) => !k.startsWith('$')));
    const review = !canvas.looking && record.split(':')[0] !== 'file' && sheet.button('Review this record', () => { d.remove(); reviewRecords(sheet, record); });
    const ask = !canvas.looking && canvas.shapes && record.startsWith('file:') && sheet.button('Make with this file', () => { d.remove(); canvas.refer(record); });
    const d = sheet.dialog(record, el('p', { textContent: 'No tool showed this record. Here is what is saved.' }), el('pre', { textContent: JSON.stringify(fields, null, 2) }), review || ask);
  }
  draw() {
    const value = this.field.value.trim(), all = this.look(value); this.hits = []; this.list.replaceChildren(...all.flatMap(([title, some, count]) => [el('h3', { textContent: title }), ...some.map(({ text, note, run }) => { const h = el('button', { type: 'button', id: `found-${this.hits.length}`, role: 'option', tabIndex: -1, onclick: () => { this.close(); run(); } }, el('span', {}, text.map((t, i) => (i % 2 ? el('b', { textContent: t }) : t))), note && el('small', { textContent: note })); this.hits.push(h); return h; }), count > some.length && el('p', { className: 'small', textContent: `${count - some.length} more. Another word finds them.` })].filter(Boolean)));
    if (!this.hits.length) this.list.append(el('p', { className: 'small', textContent: value ? 'Nothing here has these words.' : 'There is no tool here yet.' })); this.list.scrollTop = 0; this.mark(value && this.hits.length ? 0 : -1);
  }
}
