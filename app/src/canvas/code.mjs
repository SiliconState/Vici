// A tool's code, in a window beside the tool. It goes where one wants it, as large as one wants it. What somebody writes there runs on the canvas a moment later, for
// them alone, as long as nothing goes wrong in it; the others get it when it is saved. Nothing written is lost: closed without saving, it is there again next time.
import { el } from './canvas.mjs'; import { Floating } from './float.mjs'; import { changes, join } from '../core/lines.mjs';
import { guardExamples } from './examples.mjs';
import { samePins } from '../core/state.mjs';
const PAUSE = 450, FREE = { top: 66, low: 96, side: 14 }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** If the editor cannot be fetched, a plain box does for it. */
function plain(parent, { text, locked, onText, onSave }) {
  const t = el('textarea', { className: 'bare', value: text, readOnly: locked, spellcheck: false, ariaLabel: 'Code', oninput: () => onText(), onkeydown: (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); onSave(); } } }), no = () => {}; let kept = null; parent.append(t);
  return { get text() { return kept ?? t.value; }, put: (s) => { t.value = s; }, load: (s, shut) => { kept = null; t.value = s; t.readOnly = !!shut; }, compare: (s) => { kept ??= t.value; t.value = s; t.readOnly = true; }, back: () => { if (kept === null) return; t.value = kept; kept = null; t.readOnly = false; }, base: no, faults: no, lock: (on) => { t.readOnly = on; }, wrap: (on) => { t.style.whiteSpace = on ? 'pre-wrap' : 'pre'; }, find: no, focus: () => t.focus(), close: () => t.remove(), go: (n) => { const at = t.value.split('\n').slice(0, n - 1).join('\n').length + (n > 1); t.focus(); t.setSelectionRange(at, at); } };
}

export class Code {
  constructor(sheet) {
    Object.assign(this, { sheet, canvas: sheet.canvas, space: sheet.space, kv: sheet.kv, id: null, at: null, wrapped: true });
    this.space.on('change', (ids) => { if (!this.id) return; const all = [...ids]; if (all.includes(this.id)) this.follow(); if (all.some((id) => id.startsWith('_piece:'))) this.names(); }); this.canvas.onDraft = (id, bad) => { if (id === this.id && !this.version) { this.faults = [bad, ...this.faults.filter((x) => x.text !== bad.text)]; this.marks(); this.tell(); } }; this.canvas.onWhen = () => { if (this.id) this.follow(); };
    this.kv.get('code').then((v) => { if (v?.at) this.at = v.at; if (v?.wrapped === false) this.wrapped = false; });
  }
  keep() { this.kv.set('code', { at: this.at, wrapped: this.wrapped }); }

  async open(p, version = null) {
    if (this.id !== p.id) { if (this.id) this.leave(); if (!this.el) this.build(); this.show(p); } if (!this.ed) await this.fetch(); if (version && this.id === p.id) this.look(version); else if (!this.canvas.narrow) this.ed?.focus(); // on a phone that would bring up the keyboard
  }
  build() {
    const { sheet, canvas } = this, by = canvas.where;
    this.name = el('select', { className: 'name', title: 'Whose code this is', ariaLabel: 'Tool', onchange: () => { const p = canvas.piece(this.name.value); if (p) this.open(p); } }); this.when = el('select', { className: 'when', title: 'Earlier versions, and what changed in each', ariaLabel: 'Version', onchange: () => this.look(this.when.value) }); this.fold = sheet.button('Wrap', () => { this.wrapped = !this.wrapped; this.fold.ariaPressed = String(this.wrapped); this.ed?.wrap(this.wrapped); this.keep(); }); this.fold.title = 'Break long lines'; this.fold.ariaPressed = String(this.wrapped);
    const find = sheet.button('Find', () => this.ed?.find()), all = el('button', { className: 'fill', title: 'As large as it goes, and back', ariaLabel: 'As large as it goes, and back', onclick: () => this.float.fill() }); find.title = 'Find and replace (Ctrl+F)';
    this.head = el('header', { title: 'Drag it where you want it. Double-click makes it as large as it goes.' }, el('span', { className: 'dots' }), this.name, this.when, el('span', { className: 'grow' }), el('span', { className: 'acts' }, find, this.fold, sheet.button('Copy', (b) => sheet.copy(this.version?.code ?? this.ed?.text ?? this.text, b))), all, sheet.button('×', () => this.close(), 'plain'));
    this.room = el('div', { className: 'room' }); this.light = el('i', { className: 'light' }); this.says = el('span', { className: 'says' }); this.only = el('input', { type: 'checkbox', onchange: () => { this.saving?.abort(); this.hold(); this.tell(); } }); this.just = el('label', { className: 'only', title: 'Only you get this version of the tool. What is in it stays shared.' }, this.only, 'Only for me'); this.acts = el('span', { className: 'row' }); this.foot = el('footer', {}, el('span', { className: 'word', role: 'status' }, this.light, this.says), this.just, this.acts);
    const d = (this.el = el('div', { className: 'card dialog code', role: 'dialog', ariaLabel: 'Code', tabIndex: -1 }, this.head, this.room, this.foot)), gone = d.remove.bind(d); d.remove = () => { const inside = d.contains(document.activeElement); gone(); if (inside && by?.isConnected) canvas.goTo(by); }; canvas.cards.append(d);
    this.float = new Floating(d, { head: this.head, sides: true, whole: true, narrow: () => canvas.narrow, hold: (on) => canvas.grabbing(on), save: (at) => { this.at = at; this.keep(); } }); this.float.put(this.at ?? this.place());
  }
  /** Before anybody has put it somewhere: at the right, under the names of the people and over the bar. */
  place() { const w = Math.round(Math.min(860, Math.max(460, innerWidth * 0.5))); return { x: innerWidth - w - FREE.side, y: FREE.top, w, h: innerHeight - FREE.top - FREE.low }; }
  async fetch() {
    if (this.fetching) return this.fetching; const o = () => ({ tools: { el, changes }, text: this.text, locked: this.locked, wrapped: this.wrapped, kinds: () => [...this.space.state.kinds().keys()].filter((k) => !this.canvas.hidden(k) && k[0] !== '_'), onText: () => this.typed(), onSave: () => this.save() });
    return (this.fetching = (async () => { this.wait = el('pre', { textContent: this.text }); this.room.append(this.wait); let make = plain; try { make = (await import('./editor.mjs')).editor; } catch (e) { console.warn('The editor could not be fetched.', e); } this.wait.remove(); this.fetching = null; if (this.id) { this.ed = make(this.room, o()); this.ed.base(this.base); this.marks(); } })());
  }

  // --- which tool, and which version of it
  show(p) {
    const { canvas } = this, kept = canvas.mine.drafts?.[p.id]; Object.assign(this, { id: p.id, base: p.saved, text: p.saved, faults: [], tried: p.saved, busy: false, clash: null, version: null, gone: false, saved: null, went: null }); this.locked = !!canvas.looking; this.only.checked = !canvas.shapes || (kept?.just ?? p.mine); this.only.disabled = !canvas.shapes; // whom it was written for is kept with it
    if (kept && !this.locked) { const both = kept.base === p.saved ? kept.code : join(kept.base, kept.code, p.saved); if (both === null) { this.text = kept.code; this.base = kept.base; this.clash = p.saved; } else this.text = both; this.from = kept.at; } else this.from = null;
    this.ed?.load(this.text, this.locked); this.ed?.base(this.base); this.el.ariaLabel = `Code of ${p.name}`; this.names(); this.aside(p); this.tell(); if (this.text !== this.base && !this.clash) this.later(0);
  }
  names() {
    const { canvas, id } = this, all = canvas.pieces().toSorted((a, b) => !!a.dock - !!b.dock || a.name.localeCompare(b.name)), p = all.find((x) => x.id === id); this.called = p?.name ?? this.called; this.name.replaceChildren(...all.map((x) => el('option', { value: x.id, textContent: x.name })), ...(p ? [] : [el('option', { value: id, textContent: this.called ?? 'Removed' })])); this.name.value = id;
    const list = (this.list = canvas.versions(id).filter((v, i, all) => v.code !== all[i + 1]?.code).slice(0, 60)), then = el('optgroup', { label: 'What was changed' }, list.map((v) => el('option', { value: v.change, textContent: `${this.sheet.when(v.at)}, ${canvas.nameOf(v.by)}${v.why ? `: ${v.why.slice(0, 60)}` : ''}` }))); this.when.replaceChildren(el('option', { value: '', textContent: 'Now' }), then); this.when.value = this.version?.change ?? ''; this.when.hidden = !list.length;
  }
  /** An earlier version, and what was changed in it. */
  look(change) {
    const i = this.list.findIndex((v) => v.change === change), v = this.list[i]; if (!v) { this.version = null; this.ed?.back(); this.when.value = ''; if (this.text !== this.tried) this.later(0); return this.tell(); }
    this.version = v; this.when.value = change; this.ed?.compare(v.code, this.list[i + 1]?.code ?? null); this.tell();
  }

  // --- writing
  typed() { this.text = this.ed.text; this.saved = this.from = null; this.anyway = false; this.clean(); this.later(); this.tell(); }
  /** What was wrong with a line that has been changed since is no longer known to be. */
  clean() { if (this.faults.length) { this.faults = []; this.marks(); } }
  marks() { this.ed?.faults(this.faults.map((x) => x.line).filter(Boolean)); }
  later(ms = PAUSE) { clearTimeout(this.soon); this.soon = setTimeout(() => this.try(), ms); }
  /** Runs what stands here, out of sight at first. If all is well it takes the tool's place, for this person alone. */
  async try() {
    clearTimeout(this.soon); this.hold(); const { canvas, id, text } = this; if (this.version || this.clash || this.gone || this.locked) return; if (text === this.base) { canvas.undraft(id); this.tried = text; this.busy = false; this.clean(); return this.tell(); }
    this.busy = true; const n = (this.turn = (this.turn ?? 0) + 1); setTimeout(() => { if (this.busy && this.turn === n) this.tell(); }, 250);
    const bad = await canvas.draft(id, text).catch((e) => [{ text: `Could not preview: ${e.message}`, line: null }]);
    if (this.turn !== n || this.id !== id) return; this.busy = false; if (bad === null) return this.text === text ? this.later(200) : undefined;
    if (this.text === text) { this.tried = text; this.faults = bad; this.marks(); } this.tell();
  }
  /** Somebody else has changed the tool, or it was changed by a wish while this is open. Both go together where they touched different lines. */
  follow() {
    const { canvas, id } = this, p = canvas.piece(id), was = this.locked; this.locked = !!canvas.looking; if (!p) { if (!this.locked) { this.gone = true; this.tell(); } return; } this.gone = false; this.names();
    if (this.locked) { if (this.text === this.base) { this.base = this.text = p.saved; this.ed?.back(); this.ed?.put(p.saved); this.ed?.base(p.saved); } this.ed?.lock(true); return this.tell(); } if (was) { this.ed?.lock(false); if (this.tried !== this.text) this.later(0); } // it was being tried out when they began to look back
    if (p.saved === this.base) return this.tell(); const mine = this.text, by = canvas.author(id, true).by, both = mine === this.base || mine === p.saved ? p.saved : p.saved === this.sent ? mine : join(this.base, mine, p.saved); // what was written on while it was being saved goes on from there
    if (both === null) { this.clash = p.saved; this.by = by; return this.tell(); } const more = mine !== this.base && both !== p.saved; this.clash = this.saved = null; this.base = p.saved; this.text = both; if (this.version) this.look(''); this.ed?.put(both); this.ed?.base(p.saved); this.went = by && !this.space.isMe(by) ? [canvas.nameOf(by), more] : null; this.clean(); if (more) this.later(0); else { canvas.undraft(id); this.tried = both; } this.tell();
  }
  async save() {
    const { canvas, space, id } = this, just = this.only.checked, saving = new AbortController();
    const shut = () => saving.signal.aborted || this.id !== id || this.only.checked !== just || this.version || this.clash || this.gone || this.locked;
    if (shut() || this.saving || this.text === this.base) return;
    const late = Date.now() + 60_000; this.saving = saving; let text;
    try {
      for (;;) { // what is saved has been tried out just as it is: again, if meanwhile somebody has written on, here or elsewhere
        if (this.tried !== this.text) { this.tell(); await this.try(); for (let i = 0; i < 60 && this.busy; i++) await sleep(200); } if (shut() || Date.now() > late) return; // somebody else has changed the same lines, or taken it away: then the one who writes decides
        ({ text } = this); const { base } = this; if (this.tried !== text) { await sleep(50); continue; } /* a change is there a moment before anybody is told of it: that word must be able to get through */ if (text === base) return; if (this.faults.length && !this.anyway) { this.anyway = true; return; }
        const p = canvas.piece(id), f = canvas.frames.get(id); if (!p) return;
        if (f?.code === text && !samePins(f.libs, p.libs)) { this.tried = null; continue; }
        const tried = f?.code === text, { texts, libs } = canvas.keeps(tried ? f : null);
        // A forced save has no successful frame to supply the pins. Keep a
        // matching saved dependency or explain why it cannot be saved.
        if (!tried && p.libs) libs.libs = p.libs;
        const sameExamples = guardExamples(canvas, [id]), shared = canvas.author(id, true).change;
        // A personal version hides changes to the shared tool from follow().
        // Compare against what will be replaced, and never overwrite a newer one.
        const ready = (notes) => {
          sameExamples(notes);
          const latest = canvas.piece(id);
          if (shut() || latest?.saved !== base) return false;
          if (latest.mine !== p.mine || !samePins(latest.libs, p.libs)) throw Error('The version changed. Check it before saving again.');
          if (!just && p.mine && canvas.author(id, true).change !== shared) throw Error('The shared version changed. Check it before saving for everyone.');
          return true;
        };
        if (canvas.mine.examples?.[id]?.length) {
          const before = just ? { ...p, code: base } : { ...p, code: p.shared, libs: canvas.pins(id), mine: false };
          if (!await canvas.checkChange(before, text, saving.signal, { libs: libs.libs, texts }) || shut()) return;
          if (this.text !== text || this.base !== base) continue;
        }
        const verified = await canvas.forSharing({ ...p, saved: text, libs: libs.libs, fetched: texts, just }, saving.signal);
        if (!verified || shut()) return;
        if (this.text !== text || this.base !== base) continue;
        this.sent = text;
        if (just) {
          if (!await canvas.savePersonal([{ id, was: p, code: text, texts: verified, ...libs }], ready)) return;
          break;
        }
        const current = async () => {
          if (p.mine) {
            await canvas.saveNow(); // merge the latest personal version before replacing it
            if (canvas.mine.lens[id]?.code !== base || !samePins(canvas.mine.lens[id].libs, p.libs)) {
              canvas.refresh(); this.follow();
              throw Error('Your personal version changed. Check it before saving for everyone.');
            }
          } else await canvas.refreshRules();
          return ready();
        };
        if (await space.set({ ...verified, [id]: { code: text, ...libs } }, `Edited ${p.name} by hand`, true, current)) {
          if (p.mine) {
            // Another tab can still write while the shared change goes to disk.
            await canvas.saveNow((n) => { if (n.lens[id]?.code === base && samePins(n.lens[id].libs, p.libs)) delete n.lens[id]; });
            canvas.refresh(); canvas.onWhen?.();
          }
          break;
        }
        if (shut()) return; this.follow();
      }
      if (this.id !== id) { if (canvas.mine.drafts?.[id]?.code === text) this.forget(id); return; } this.base = text; this.ed?.base(text); this.anyway = false; this.saved = just ? 'me' : 'all'; this.from = this.went = null; canvas.undraft(id); this.forget(); if (this.text !== text) this.later();
    } catch (e) { if (!saving.signal.aborted) this.faults = [{ text: `It was not saved. ${e.message}`, line: null }]; }
    finally { this.saving = null; this.sent = null; this.tell(); }
  }
  /** Everything as it was. The editor can still take that back. */
  restart() { this.saving?.abort(); this.text = this.base; this.clash = null; this.ed?.put(this.base, true); this.clean(); this.from = null; this.forget(); this.try(); }
  /** What stands here and is not saved is kept with every pause, so that not even a page that is closed takes it along. */
  hold() { const { canvas, id } = this, d = canvas.mine.drafts?.[id], just = this.only?.checked === true; if (!id || (this.locked && this.text === this.base)) return; if (this.text === this.base) { if (d) this.forget(); } else if (d?.code !== this.text || d.base !== this.base || d.just !== just) { (canvas.mine.drafts ??= {})[id] = { code: this.text, base: this.base, just, at: Date.now() }; canvas.saveMine(); canvas.drawHands(); } }
  forget(id = this.id) { delete this.canvas.mine.drafts?.[id]; this.canvas.saveMine(); }
  /** What to do when both changed the same lines. */
  settle(theirs) { const now = this.clash, both = theirs ? join(this.base, now, this.text, true) : join(this.base, this.text, now, true); this.clash = null; this.base = now; this.text = both; this.ed?.put(both, true); this.ed?.base(now); this.later(0); this.tell(); }

  /** What stands at the foot: how it is with what is written here, and what can be done about it. */
  tell() {
    if (!this.el) return; const { canvas, sheet } = this, button = (...a) => sheet.button(...a), edited = this.text !== this.base, worst = this.faults[0], v = this.version, just = this.only.checked; let state = '', says = '', acts = [], line = null;
    if (v) { const same = canvas.piece(this.id)?.saved === v.code; says = `${v.why ? `“${v.why.slice(0, 90)}”` : 'A change'}, by ${canvas.nameOf(v.by)}, ${sheet.when(v.at)}`; acts = [button('Back to now', () => this.look('')), !same && !this.locked && button('Use this version', () => this.use(v), 'primary')]; }
    else if (this.gone) { state = 'bad'; says = 'This tool has been removed. Undo brings it back.'; }
    else if (this.locked) says = 'You are looking back. This is how it was written then.';
    else if (this.clash) { state = 'bad'; says = `${this.by && !this.space.isMe(this.by) ? canvas.nameOf(this.by) : 'Somebody'} changed the same lines meanwhile.`; acts = [button('Take theirs', () => this.settle(true)), button('Keep mine', () => this.settle(false), 'primary')]; }
    else if (!edited) says = this.saved === 'all' ? 'Saved. Everyone has it now.' : this.saved ? 'Saved, for you alone.' : this.went ? `${this.went[0]} has just changed it.` : 'Change something, and it runs right away. Only you see it until you save.';
    else {
      if (this.busy || this.saving) { state = 'busy'; says = 'Trying it out'; } else if (worst) { state = 'bad'; line = worst.line; says = `${line ? `Line ${line}: ` : ''}${worst.text}${this.faults.length > 1 ? ` (and ${this.faults.length - 1} more)` : ''}`; } else if (this.tried !== this.text) { state = 'busy'; says = 'Trying it out'; }
      else { state = 'good'; says = this.went?.[1] ? `${this.went[0]} changed it too. It has both now, and works.` : this.from ? `This is what you wrote ${sheet.when(this.from)}. Not saved yet.` : just ? 'It works. Save it to keep it.' : 'It works. Only you see it until you save.'; }
      acts = [button('Start over', () => this.restart()), button(this.anyway ? 'Save it anyway' : 'Save', () => this.save(), this.anyway ? 'bad' : 'primary')]; acts[1].title = 'Ctrl+S'; acts[1].disabled = !!this.saving;
    }
    this.light.className = `light ${state === 'good' ? 'on' : state}`; this.light.hidden = !state; this.just.hidden = !!v || this.gone || this.locked || !!this.clash || !edited; const inside = this.acts.contains(document.activeElement), was = document.activeElement?.textContent; this.acts.replaceChildren(...acts.filter(Boolean)); if (inside) ([...this.acts.children].find((b) => b.textContent === was) ?? this.el).focus();
    const word = line ? el('button', { className: 'says', textContent: says, title: `Go to line ${line}`, onclick: () => this.ed?.go(line) }) : el('span', { className: 'says', textContent: says, title: says }); if (this.says.textContent !== says || this.says.tagName !== word.tagName) { this.says.replaceWith(word); this.says = word; }
  }
  /** An earlier version becomes the tool again. What stands here unsaved gives way to it, and the editor can bring that back. */
  async use(v) {
    const { canvas, id } = this, p = canvas.piece(id), all = canvas.shapes && !p.mine; this.look(''); if (this.text !== this.base) { this.text = this.base; this.ed?.put(this.base, true); canvas.undraft(id); } this.forget();
    if (all) { if (!(await canvas.put({ [id]: { code: v.code, ...(v.libs && { libs: v.libs }) } }, `Back to an earlier ${p.name}`))) return; } else canvas.wear(id, v.code, v.libs); if (this.id !== id) return; this.saved = all ? 'all' : 'me'; this.tell();
  }

  // --- beside the tool
  /** The tool and its code are seen together: the view moves aside, and back again if nobody has moved it meanwhile. */
  aside(p) { const r = this.el.getBoundingClientRect(), { canvas } = this; if (p.dock || this.float.at.full) return; if (canvas.narrow) return void canvas.frames.get(p.id)?.el.scrollIntoView({ block: 'start', behavior: 'smooth' }); const left = r.left - FREE.side, right = innerWidth - r.right - FREE.side; this.moved = canvas.asideOf(p, left >= right ? [FREE.side, FREE.top, r.left - FREE.side, innerHeight - FREE.low] : [r.right + FREE.side, FREE.top, innerWidth - FREE.side, innerHeight - FREE.low]); }
  /** Goes on to something else. What is not saved is kept for next time, and the tool is again what everyone has. */
  leave() {
    const { canvas, id } = this; this.saving?.abort(); clearTimeout(this.soon); this.turn = (this.turn ?? 0) + 1; const open = this.text !== this.base; this.hold(); canvas.undraft(id); if (this.moved && canvas.cam === this.moved.to) canvas.move(this.moved.from, true); this.moved = null; this.id = null; return open;
  }
  close() {
    const p = this.canvas.piece(this.id), open = this.leave(); this.ed?.close(); this.ed = null; this.el.remove(); this.el = null; if (open && p) this.canvas.note(`What you wrote for ${p.name} is kept, but not saved for ${this.only.checked ? 'use' : 'the others'} yet.`, 'Go on with it', () => { const now = this.canvas.piece(p.id); if (now) this.open(now); }, 9000);
  }
}
