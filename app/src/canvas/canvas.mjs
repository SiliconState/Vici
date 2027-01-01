// The one part of the canvas that cannot be rewritten from inside it. It holds the keys and the history, runs every piece in a
// sealed frame, asks the person before a piece reaches outside, and always keeps the last version that worked.
// Everything else on screen, the bar you type in and the background too, is a piece that anyone can have changed.
import { Frame, addKept, readsSite } from './frame.mjs';
import { el, marksAll, toClipboard } from './dom.mjs';
import { listed } from './listed.mjs';
export { el, listed, marksAll, toClipboard };
import { dressOf } from './theme.mjs'; import { isDark, onLook } from './look.mjs';
import { make } from './make.mjs'; import { apart, canStop, targets, tooMany } from './parts.mjs'; import { Trails } from './trail.mjs';
import { permission } from './permissions.mjs';
import { failedRead, sourceFor } from './sources.mjs';
import { desktopSite, TOOL_BYTES, TOOL_SLOTS, toolRequest } from '../core/tool-request.mjs';
import { guardExamples } from './examples.mjs';
import { MOST, tooLong } from './request.mjs';
import { forgetTurn, interrupted, receipt } from './session.mjs';
import { findLibraries, putIn, LIBRARIES } from './libraries.mjs';
import { samePins } from '../core/state.mjs';
import { guardPage } from './loops.mjs';
import { b64, toBytes } from '../core/bytes.mjs';
import { sha256 } from '../core/crypto.mjs';
import { shortId } from '../core/space.mjs'; import { isNear, parse } from '../core/near.mjs'; import { follow, news, noted } from '../core/notes.mjs';
import { ownKind } from '../core/jobs.mjs'; import { TOO_DEEP, trim } from '../core/deep.mjs';
import { weave } from '../core/text.mjs'; import { Together } from './crew.mjs'; import { Large } from './large.mjs';

const SYSTEM = new Set(['_piece', '_theme', '_lib', '_canvas', '_review']), EDGES = new Set(['top', 'bottom', 'left', 'right']), DOCKS = new Set([...EDGES, 'back', 'over']), ENDS = new Set(['start', 'middle', 'end']);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), step8 = (v, was, least = -Infinity, most = Infinity) => (Math.abs(v - was) < 4 ? was : clamp(Math.round(v / 8) * 8, least, most)), num = (x, or) => (Number.isFinite(x) ? x : or), kindOf = (id) => (id.indexOf(':') < 0 ? id : id.slice(0, id.indexOf(':')));
/** How large a picture is, made to fit. */
async function extent(file, kind) {
  if (kind === 'audio') return [340, 100]; if (kind === 'video') return [560, 330]; const i = new Image(), url = URL.createObjectURL(file); i.src = url;
  try { await i.decode(); const k = Math.min(1, 520 / i.naturalWidth, 460 / i.naturalHeight) || 1; return [Math.max(120, Math.round(i.naturalWidth * k)), Math.max(90, Math.round(i.naturalHeight * k))]; } catch { return [420, 320]; } finally { URL.revokeObjectURL(url); }
}
/** Whether this tab is the first of this person's to ask for it. It keeps that for as long as it is open. */
const isFirst = (name) => (globalThis.navigator?.locks ? new Promise((ok) => { navigator.locks.request(name, { ifAvailable: true }, (lock) => { ok(!!lock); return lock && new Promise(() => {}); }).catch(() => ok(true)); }) : true);
/** Holds a name until it is let go of, or until this page is gone. */
const hold = (name) => { let over = false, end = null; globalThis.navigator?.locks?.request(name, () => over || new Promise((ok) => { end = ok; })).catch(() => {}); return () => { over = true; end?.(); }; };
/** Runs once nobody holds that name, and holds it as long as it runs. Where a browser knows nothing of this, or will not have it, that is now. */
const whenFree = async (name, run) => { let began = false; const go = () => { began = true; return run(); }; try { if (globalThis.navigator?.locks) return await navigator.locks.request(name, go); } catch (e) { if (began) throw e; } return go(); };
/** As much of a long text as people read of it in passing. */
const briefly = (text) => (text.length > SAID ? `${text.slice(0, SAID - 2)} …` : text);
/** Whether this code reads or writes records of that kind, as far as it says so itself: in what it asks the canvas for, or on what it shows. */
const works = (code, kind) => new RegExp(`(?:\\b(?:watch|watchChanges|list|get|add|set|remove)\\(\\s*(?:\\{\\s*\\[)?['"\`]|\\bdata-(?:text|record|field)=["']?)${kind.replace(/[^\w-]/g, '\\$&')}(?=['"\`:])`).test(code);

/** Where libraries come from, and how large one, or an answer from the web, may be. */
const LIBRARY = 3_500_000;
/** All of an answer, or none of it once it has become too large: a site that sends without end must not fill the memory first. Most say beforehand how much it will be, and then nobody has to wait for that. `head`: only that was asked for. */
async function whole(r, most, head = false) {
  const parts = [], from = r.body?.getReader(); let n = 0; if (!from) return new Uint8Array(0); if (!head && +r.headers.get('content-length') > most) { from.cancel().catch(() => {}); throw Error('it is too large'); }
  for (;;) { const { done, value } = await from.read(); if (done) break; n += value.length; if (n > most) { from.cancel().catch(() => {}); throw Error('it is too large'); } parts.push(value); }
  const all = new Uint8Array(n); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all;
}

// Pace a batch of reads in this window before dispatch, not by retrying a
// request. The program still limits all windows together. Never queue sends.
async function desktopSlot(canvas, read, signal) {
  const slots = canvas.desktopSlots ??= { active: 0, waiting: new Set() };
  const busy = () => Error('Desktop is busy. Try again later.');
  if (slots.active < TOOL_SLOTS) slots.active++;
  else {
    if (!read || slots.waiting.size >= 16) throw busy();
    const stop = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
    stop.throwIfAborted();
    await new Promise((ok, no) => {
      const drop = () => { slots.waiting.delete(next); no(signal.aborted ? signal.reason : busy()); };
      const next = () => { slots.waiting.delete(next); stop.removeEventListener('abort', drop); ok(); };
      slots.waiting.add(next);
      stop.addEventListener('abort', drop, { once: true });
    });
  }
  return () => {
    const next = slots.waiting.values().next().value;
    if (next) next(); else slots.active--;
  };
}

/** What a person's own notes about a canvas are made of. Two tabs may write them, so each part goes by itself. */
const PARTS = ['grants', 'examples', 'sources', 'kept', 'lens', 'rest', 'drafts', 'asked', 'once'];
/** How many of the requests that only this person knows of are remembered. */
const OWN = 40;
/** How long a request may be, and how much of it people read in the chat and in the history. */
const SAID = 4000;

export class Canvas {
  /** keep: this person's own notes about this canvas ({ get, set }). models: think() and what there is to choose from. starters: code that came with the product.
   * shell: how the tools every canvas begins with lie at its edges. renewed: today's code for one of our own tools as it was before. */
  constructor({ space, root, keep, models, starters = [], shell = {}, renewed = (code) => code, isOurs = () => false, frameUrl = 'frame.html', boxed = false, web = null, toolFetch = null, linux = null, contained = null, kit = null, near = null }) {
    this.toolFetch = toolFetch;
    this.near = near; this.kit = kit; // built-in pieces: { board, files, picture }
    Object.assign(this, { space, root, keep, models, shell, renewed, isOurs, frameUrl, boxed, web, linux, starters: new Set(starters), frames: new Map(), coming: new Map(), stale: new Map(), aside: new Map(), starts: new Set(), doubt: new Set(), page: shortId(), works: [], trails: new Trails(space.store?.trails), looking: null, others: new Map(), carets: new Map(), asking: [], cam: { x: 0, y: 0, k: 1 }, focused: null, aim: null, went: 0, looked: null, clear: [0, innerHeight], hovered: null, top: 10, contained, written: new Map(), mine: { grants: {}, kept: {}, lens: {}, drafts: {}, asked: {}, cam: null } });
    this.stage = el('div', { id: 'stage' }); this.hand = el('div', { id: 'hand' }); this.cards = el('div', { id: 'cards' }); this.signs = el('div'); this.hand.append(this.signs); this.boxes = new Map(); this.handle = this.naming = this.pressed = null; this.voice = el('div', { className: 'voice', role: 'status' }); // notices, for whoever hears the page instead of seeing it
    const press = (textContent, title, onclick, className = '') => el('button', { textContent, title, ariaLabel: title, onclick, className }); this.zoomed = press('100%', 'Show everything', () => { this.went = Date.now(); this.fit(); }, 'now'); this.zoomBox = el('div', { id: 'zoom' }, press('−', 'Further away', () => this.zoom(1 / 1.25)), this.zoomed, press('+', 'Closer', () => this.zoom(1.25)));
    root.append(this.stage, this.hand, this.zoomBox, this.cards, this.voice); this.home = root.querySelector('#home'); this.large = new Large(this);
  }
  async open() {
    this.saved = await this.keep.get(); this.mine = { ...this.mine, ...structuredClone(this.saved) }; this.mine.helps = false; this.mine.lends = {}; if (this.mine.cam) this.cam = { ...this.mine.cam }; await this.remains(); document.addEventListener('visibilitychange', () => this.starting());
    const { space } = this;
    space.on('change', (ids) => this.changed([...ids]));
    let me = this.meFor();
    space.on('people', () => {
      // Update space.me even for tools that don't subscribe, and before a
      // subscriber reads it in its callback. Presence alone changes neither.
      const was = me; me = this.meFor();
      if (Object.keys(me).some((key) => me[key] !== was[key])) {
        for (const f of this.running()) f.post({ me });
        if (me.role !== was.role) { this.drawHands(); this.tellAll('pieces'); this.tellAll('work'); }
      }
      this.tellAll('people');
    });
    this.models.on('change', () => {
      this.tellAll('work');
      if (this.chat?.draft) this.chat.soon();
      const preview = this.box?.querySelector('.preview');
      if (preview) preview.title = `See what will be sent · ${this.models.label()}`;
    });
    space.on('say:p', (d, f) => { if (typeof d?.topic === 'string') this.hearAll(d.topic, d.data, f.by); });
    space.on('say:cursor', (d, f) => { if (d === null) this.hearAll('cursor', { sid: f.sid, gone: true }); else if (Array.isArray(d) && !this.narrow) this.hearAll('cursor', { x: num(d[0], 0), y: num(d[1], 0), sid: f.sid }, f.by); });
    space.on('say:on', (d, f) => { this.others.set(f.sid, { by: f.by, piece: d?.piece ?? null, work: typeof d?.work === 'string' ? d.work.slice(0, 80) : null, id: d?.id ?? null, at: d?.at ?? null, asks: (Array.isArray(d?.asks) ? d.asks : []).slice(0, 8).filter((x) => /^[\w-]{1,20}$/.test(x?.id) && typeof x.text === 'string').map((x) => ({ id: x.id, text: x.text.slice(0, 500), state: String(x.state ?? '').slice(0, 80), at: num(x.at, Date.now()), of: typeof x.of === 'string' ? x.of.slice(0, 20) : null, n: num(x.n, 0) })) }); this.drawHands(); this.chat?.soon(); });
    space.on('say:caret', (d, f) => { const was = this.carets.get(f.sid)?.key; this.carets.delete(f.sid); if (typeof d?.id === 'string' && typeof d.f === 'string' && Array.isArray(d.at)) this.carets.set(f.sid, { id: d.id, f: d.f, at: d.at, by: f.by, key: d.id + '\n' + d.f }); for (const k of new Set([was, this.carets.get(f.sid)?.key])) if (k) this.tellCarets(k); });
    space.on('left', (sid) => { const c = this.carets.get(sid); if (c) { this.carets.delete(sid); this.tellCarets(c.key); } this.others.delete(sid); this.hearAll('cursor', { sid, gone: true }); this.drawHands(); this.chat?.soon(); });
    space.on('met', () => this.tellOthers());
    this.together = new Together(this, { near: this.near }); this.listen(); this.dress(); this.refresh();
    this.layAll(); setInterval(() => this.beat(), 2500); this.pickUp();
  }
  /** Opens the host's own panel at a part of it, for a piece that has a button for that. */
  panel(what) {
    if (typeof what === 'string' && what.startsWith('steer:')) return this.chat?.steer(what.slice(6));
    if (what === 'preview') return this.chat?.ahead('bar', () => { const { draft = '', about } = this.keptFor('_piece:bar'); return { text: draft, piece: about?.piece ?? null, just: !!about?.mine }; }); if (what === 'thinking') { this.large.close(); this.chat?.toggle(true); return this.chat?.think(true); } this.large.close(); if (['people', 'who', 'ready', 'model', 'machines', 'back', 'borrow', 'plan', 'chat'].includes(what)) this.onPanel?.(what); }
  /** Pieces are asked now and then whether they are there. One that no longer answers is put to rest. Where the browser runs all of
   * them in one process it holds up the others too: then all are started again, but for the one that did it. */
  beat() {
    const now = Date.now(), all = [...this.frames.values()].filter((f) => f.port), asleep = document.hidden || now - (this.beatAt ?? 0) > 5000; this.beatAt = now;
    if (asleep) { for (const f of all) f.heard = now; } const gone = all.filter((f) => now - f.heard > 9000); if (gone.length) return this.heal(gone); for (const f of all) f.post({ ping: true });
  }
  async heal(gone) {
    const unseen = gone.find((f) => !f.seen), id = gone.length === 1 ? gone[0].id : unseen?.id ?? this.suspect; for (const f of gone) { f.close(); this.frames.delete(f.id); } for (const [k, f] of this.coming) if (!f.trial) { f.close(); this.coming.delete(k); }
    const p = id && this.piece(id); this.suspect = null; if (p?.unsaved) { this.written.delete(id); this.tellOthers(); this.onDraft?.(id, { text: 'It stopped answering, so the saved one is back.', line: null }); } else if (p) { (this.mine.rest ??= {})[id] = p.code; this.saveMine(); this.note(`${p.name} stopped answering, so it was put to rest. Everything else goes on.`, 'Run it again', () => this.wake(id), 20_000); }
    this.drawHands(); if (gone.length > 1) await new Promise((r) => setTimeout(r, 1600)); this.refresh(); // the browser lets go of a stuck process only once nothing is left in it
  }
  /** A tool that never lets go, as a library can when it is to draw a chart of a wrong number, takes the whole page with it where the browser runs both in one process: in Firefox and in Safari, and so on every iPhone. Nothing here can
   * help then, and the canvas could never be opened again, because the tool would start again too. So what starts is written down where that is done at once, and struck out when it has drawn. A page that goes away, or that nobody
   * looks at, which a phone may end at any time, leaves nothing there. What still stands there after a page is gone was at it when that page stopped: see remains(). */
  starting(f = null, on = false) {
    if (!this.keep.starts || (f && (on ? this.starts.has(f) : !this.starts.delete(f)))) return; if (on) this.starts.add(f); const ids = this.gone || document.hidden ? [] : [...new Set([...this.starts].map((f) => f.id))], now = ids.join(); if (now === (this.told ?? '')) return;
    if (ids.length) this.awake ??= hold(this.turnOf(this.page)); else { this.awake?.(); this.awake = null; } this.told = now; this.keep.starts.set(this.page, ids);
  }
  /** If it was one tool, that is put to rest. If they were several, these start last this time, and one by one: should it happen again, it is one. What another tab is starting at this very moment is none of this: that is there for a second or so,
   * while a page that hangs may be there for as long as the browser lets it, also when its tab is closed. */
  async remains() {
    const { starts } = this.keep, all = starts?.all() ?? {}; if (!Object.keys(all).length) return; const there = await navigator.locks?.query().then((q) => new Set([...q.held, ...q.pending].map((l) => l.name))).catch(() => null);
    const lists = Object.entries(all).filter(([page, { at }]) => !there?.has(this.turnOf(page)) || Math.abs(Date.now() - at) > 3000).map(([page, { ids }]) => { starts.set(page, []); return ids; }), p = this.piece(lists.find((ids) => ids.length === 1)?.[0]); if (!p) return void (this.doubt = new Set(lists.flat()));
    (this.mine.rest ??= {})[p.id] = p.code; this.saveMine(); this.note(`${p.name} held up the whole page when it was started last, so it was put to rest. Everything else goes on.`, 'Run it again', () => this.wake(p.id), 60_000);
  }
  /** Runs a piece again that had been put to rest, or that did not work. A new version of it runs by itself. */
  wake(id) { delete this.mine.rest?.[id]; this.stale.delete(id); this.saveMine(); this.refresh(); }
  /** Runs what somebody else made, though this browser cannot seal it completely (see mayRun). */
  async letRun(id) {
    const change = this.stale.get(id)?.change ?? this.author(id).change;
    try { await this.changeGrant(id, 'all', this.mine.grants[id]?.all, { change }); this.wake(id); }
    catch (e) { this.note(e.message); }
  }
  /** Resolves once the tools that are here have drawn themselves, or cannot. */
  settled() { this.startNext(); return Promise.all([...this.coming.values()].filter((f) => !f.later).map((f) => f.shown)); }
  /** Soon, however much else changes until then: what somebody has just typed must not wait for the view to stand still. */
  saveMine() { this.saving ??= setTimeout(() => this.saveNow(), 250); }
  /** Two tabs may show the same canvas: each writes only what it has changed itself, and takes over what the other has. */
  saveNow(change = null) {
    clearTimeout(this.saving); this.saving = null;
    // Take the next difference only after incorporating the last transaction.
    // Otherwise a second save can put back a permission or a waiting request.
    const save = async () => {
      if (this.forgotten) return;
      const mine = structuredClone(this.mine), d = news(this.saved, mine, PARTS);
      const now = await this.keep.change((there) => { const next = noted(there, d); change?.(next); return next; });
      this.checkSharing(now);
      this.saved = structuredClone(now); follow(this.mine, mine, now, PARTS);
      this.mine.approvals = now.approvals;
    };
    return this.writingNotes = (this.writingNotes ?? Promise.resolve()).then(save, save);
  }
  /** Change just the permission that was shown. A whole tool's worth of
   * permissions may have changed elsewhere while the card was open. */
  async changeGrant(id, power, was, next, valid = null) {
    let changed = false;
    await this.saveNow((notes) => {
      // The original may also be the snapshot follow() compares against.
      const grants = { ...notes.grants[id] };
      if (JSON.stringify(grants[power]) !== JSON.stringify(was) || (valid && !valid(notes))) return;
      if (next) grants[power] = next; else delete grants[power];
      if (Object.keys(grants).length) notes.grants[id] = grants; else delete notes.grants[id];
      changed = true;
    });
    if (!changed) throw Error('Permissions changed. Check them before trying again.');
    if (power === 'thinking') { this.onApprovalChange?.(); this.tellThinkingNow(); }
  }
  async autoApprove(on) {
    await this.saveNow((notes) => {
      if (on) notes.approvals = { by: this.space.me.pub, token: shortId() };
      else delete notes.approvals;
    });
    this.onApprovalChange?.();
    this.tellThinkingNow();
  }
  // A yes lasts in this tab only. Store only stops, never allowances, so an
  // older tab can't re-enable lending when it saves its own notes or closes.
  shareHere(kind, on) {
    this.setSharing(kind, on);
    if (on) return;
    return this.saveNow((notes) => { (notes.sharing ??= {})[kind] = shortId(); })
      .then(() => this.onApprovalChange?.(), () => this.note('Stopped in this tab. Check the other tabs too: the stop could not be saved.'));
  }
  setSharing(kind, on) {
    if (kind === 'helps') { this.mine.helps = on; this.together.changedHelp(); }
    else { this.mine.lends = { ...this.mine.lends, [kind]: on }; this.loans.changedLoan(kind, on); }
  }
  checkSharing(now) {
    for (const k of ['helps', 'free', 'paid']) if (this.saved?.sharing?.[k] !== now.sharing?.[k] && (k === 'helps' ? this.mine.helps : this.mine.lends?.[k])) this.setSharing(k, false);
  }
  /** Another tab may have revoked a permission or changed the examples.
   * Refresh just those notes without publishing or replacing local edits. */
  async refreshRules() {
    if (!this.keep?.get) return;
    const before = this.saved, now = await this.keep.get();
    if (before !== this.saved) return this.refreshRules(); // a concurrent save may have finished from an older snapshot
    follow(this.mine, before ?? {}, now, ['grants', 'examples', 'sources']);
    this.mine.approvals = now.approvals;
    this.checkSharing(now);
    this.saved = { ...before, sharing: now.sharing, grants: now.grants, examples: now.examples, sources: now.sources, approvals: now.approvals };
  }
  /** The page goes away. What was changed last is not left to a disk that wants to be asked first. */
  leave() { this.gone = true; this.capture?.stop(); for (const f of this.running()) { f.modelCalls?.abort(); f.toolRequests?.abort(); } this.starting(); const d = news(this.saved, this.mine, PARTS); if (!this.forgotten && Object.values(d.parts).some((x) => Object.keys(x).length)) this.keep.leave?.(d); return this.saveNow(); }

  // --- what there is
  /** Whether this person may change the tools for everyone. Guests may still change them for themselves. */
  get shapes() { return this.space.may('set', { '_piece:x': 1 }); }
  /** Something was not written because of who this is here: said once in a while, not at every key. */
  refused(why) { if (Date.now() - (this.toldNo ?? 0) < 8000) return; this.toldNo = Date.now(); this.note(why); }
  get state() { return this.looking?.state ?? this.space.state; }
  hidden(kind) { return SYSTEM.has(kind); }
  nameOf(pub) { return this.space.people.get(pub)?.name ?? 'Someone'; }
  shape(r) { const { born, nth } = this.state.records.get(r.id), { key, parts, step, ...plain } = r; return { ...(r.id.startsWith('file:') ? plain : r), $by: this.nameOf(r.$by), $n: born.t + nth / 1e5 }; } // how a file is kept is nothing a tool needs to know
  rows(kind, last) { return this.state.list(kind, last).map((r) => this.shape(r)); }
  row(id) { if (this.hidden(kindOf(id))) return null; const r = this.state.get(id); return r ? this.shape(r) : null; }
  pieces(state = this.state) { return state.list('_piece').filter((p) => typeof p.code === 'string').map((p) => this.tool(p, state)); }
  /** One of them. This is asked at every step of the pointer, so it does not go through all that is here. */
  piece(id) { const p = typeof id === 'string' && kindOf(id) === '_piece' ? this.state.get(id) : null; return typeof p?.code === 'string' ? this.tool(p, this.state) : null; }
  tool(p, state) { return { id: p.id, name: typeof p.name === 'string' ? p.name : 'Piece', code: (state === this.space.state && (this.written.get(p.id) ?? this.mine.lens[p.id]?.code)) || this.renewed(p.code), saved: (state === this.space.state && this.mine.lens[p.id]?.code) || this.renewed(p.code), unsaved: state === this.space.state && this.written.has(p.id), mine: state === this.space.state && !!this.mine.lens[p.id], shared: this.renewed(p.code), libs: state === this.space.state && this.mine.lens[p.id] ? this.mine.lens[p.id].libs ?? null : this.pins(p.id, state), dock: DOCKS.has(p.dock) ? p.dock : null, align: ENDS.has(p.align) ? p.align : this.shell[p.id]?.align ?? 'middle', x: num(p.x, 0), y: num(p.y, 0), w: clamp(num(p.w, 440), 80, 4000), h: clamp(num(p.h, 520), 40, 4000), z: num(p.z, 0), $by: p.$by, $at: p.$at }; }
  /** Who wrote the code that is there now, in which change. What runs may be another version still: see whose(). */
  author(id, shared = false) { if (!shared && !this.looking && (this.written.has(id) || this.mine.lens[id])) return { by: this.space.me.pub, change: 'mine' }; const w = this.state.records.get(id)?.fields.get('code')?.[0]; return w ? { by: w.e.by, change: w.e.id } : { by: null, change: null }; }
  /** Which text of each library belongs to a tool, by its fingerprint: { url: hash }. It is noted in the very change that brought the code, and only there it counts: otherwise others could put something else into a tool that is trusted. */
  pins(id, state = this.state) { const l = state.records.get(id)?.fields.get('code')?.[0]?.e.v?.[id]?.libs; return l && typeof l === 'object' && !Array.isArray(l) ? l : null; }
  /** Whose code runs in a frame, and in which change it came. This is what a person has said yes to, or no. Where somebody else kept a library that is in it (see shelved), it is the work of both. */
  whose(f) { const { by, change } = f.from, l = f.lent; return l ? { by: this.space.isMe(by) ? l.by : by, change: `${change}+${l.hash}` } : { by, change }; }
  /** This person's own version of a piece: other code over the same records. Everyone else goes on with theirs. Null goes back to the one everyone has. */
  wear(id, code, libs = null, base = null) { if (code === null) delete this.mine.lens[id]; else this.mine.lens[id] = { code, base, ...(libs && { libs }), at: Date.now() }; this.saveMine(); this.refresh(); this.onWhen?.(); }
  /** A checked edit can wait a long time for a decision. Compare and replace
   * all its personal versions in one transaction, not in a later saveMine. */
  async savePersonal(edits, ready) {
    let problem, saved = false;
    await this.saveNow((notes) => {
      try {
        if (!ready(notes)) return;
        for (const { id, was } of edits) {
          const local = notes.lens[id];
          if (local?.code !== (was.mine ? was.saved : undefined) || !samePins(local?.libs, was.mine ? was.libs : null))
            throw Error(`${was.name} changed meanwhile. Check your version before saving again.`);
        }
      } catch (e) { problem = e; return; }
      for (const { id, code, libs, texts, was } of edits) {
        const base = notes.lens[id] ? notes.lens[id].base : was.from ?? this.author(id, true).change;
        notes.lens[id] = { code, base, ...(libs && { libs }), ...(texts && Object.keys(texts).length && { texts }), at: Date.now() };
      }
      saved = true;
    });
    this.refresh(); this.onWhen?.();
    if (problem) throw problem;
    return saved;
  }
  async shareVersion(p) {
    const { id, name, saved, libs } = p, version = this.author(id, true).change;
    const local = JSON.stringify(this.mine.lens[id]);
    if (!p.mine || p.unsaved) return this.note('Finish editing before sharing your version.');
    const current = () => {
      if (this.looking || !this.piece(id) || this.written.has(id) || this.author(id, true).change !== version || JSON.stringify(this.mine.lens[id]) !== local)
        throw Error(`${name} changed meanwhile. Check both versions before sharing.`);
    };
    try {
      if (!await this.ask({ title: `Replace everyone’s version of ${name}?`, text: `The last shared edit was by ${this.nameOf(this.author(id, true).by)}. Your saved version will replace the shared code, including changes made since you started yours. Undo restores the shared version, not your personal one. Make a copy instead to keep both.`, yes: 'Replace for everyone', no: 'Cancel' })) return;
      await this.saveNow(); current();
      const same = guardExamples(this, [id]);
      if (this.mine.examples?.[id]?.length && !await this.checkChange({ ...p, code: p.shared, libs: this.pins(id), mine: false }, saved, undefined, { libs, texts: this.mine.lens[id]?.texts })) return;
      const texts = await this.forSharing(p);
      if (!texts) return;
      const done = await this.space.set({ ...texts, [id]: { code: saved, ...(libs && { libs }) } }, `Shared a version of ${name}`, true, async () => {
        await this.saveNow(); current(); same(); return true;
      });
      // A different tab can still save a newer personal draft during publication.
      if (done) await this.saveNow((notes) => { if (JSON.stringify(notes.lens[id]) === local) delete notes.lens[id]; });
    } catch (e) { this.note(e.message); }
    finally { this.refresh(); this.onWhen?.(); }
  }
  versions(id) { return this.space.history.order().filter((e) => e.do === 'set' && typeof e.v[id]?.code === 'string').map((e) => ({ change: e.id, code: this.renewed(e.v[id].code), libs: e.v[id].libs, by: e.by, at: e.at, why: e.why })).reverse(); }

  // --- a version that somebody writes by hand (code.mjs): it runs for them alone, until they save it or give it up
  /** Tries it out of sight. With nothing wrong it takes the tool's place, and what it writes by itself is held back until they touch it. Gives what went wrong, or null if something else came in between. */
  async draft(id, code) {
    const p = this.piece(id), now = this.frames.get(id); if (!p || this.looking) return null;
    this.instead(id);
    const f = this.drafting = new Frame(this, { ...p, code }, { trial: true, later: true });
    this.coming.set(id, f);
    try {
      f.go(); this.stage.append(f.el); f.el.classList.add('trying'); this.lay(p, f);
      const seen = await f.drawn(8000);
      if (seen) await new Promise((r) => setTimeout(r, 150)); // some things fail only just after the start
      if (this.coming.get(id) !== f || this.looking) return null;
      const begun = await this.begunIn(id);
      if (this.coming.get(id) !== f || this.looking) return null;
      const known = new Set(now?.problems.map((x) => x.text)), bad = f.problems.filter((x) => !known.has(x.text));
      if (f.dead) return bad.length ? bad : [{ text: 'The preview stopped.', line: null }];
      if (!seen) { bad.push({ text: 'It never finished loading: something in it goes on for ever.', line: null }); this.hurry(); }
      else if (!seen.things && !p.dock) bad.push({ text: 'It draws nothing.', line: null });
      if (bad.length) return bad;
      const previous = this.written.get(id);
      this.coming.delete(id); this.written.set(id, code);
      try { this.settle(p, f, begun, true); }
      catch (e) {
        if (this.frames.get(id) !== f) {
          if (previous === undefined) this.written.delete(id); else this.written.set(id, previous);
        }
        throw e;
      }
      this.tellAll('pieces'); if (previous === undefined) this.tellOthers(); return [];
    } finally {
      if (this.drafting === f) this.drafting = null;
      if (this.coming.get(id) === f) this.coming.delete(id);
      if (this.frames.get(id) !== f) { if (!f.dead) f.close(); this.due(id); }
    }
  }
  /** Back to the one that is saved. */
  undraft(id) { if (this.drafting?.id === id) { this.drafting.close(); if (this.coming.get(id) === this.drafting) this.coming.delete(id); this.drafting = null; } if (this.written.delete(id)) { this.free(id); this.refresh(); this.tellOthers(); } else this.due(id); }
  /** What was tried has become the tool: nothing of it is held back any longer. */
  free(id) {
    const f = this.frames.get(id), p = this.piece(id);
    if (!f || f.code !== p?.saved || !samePins(f.pins, p.libs)) return;
    f.libs = p.libs;
    if (f.quiet) f.free();
  }
  /** The libraries that a version runs with, to be saved along with it. `texts`: those that are not in the canvas yet. `libs`: which text belongs to which address, for the tool itself. */
  keeps(f) { const there = (l) => this.space.state.get('_lib:' + l.hash)?.text === l.text, texts = (f?.brought ?? []).filter((l) => !there(l)); return { texts: Object.fromEntries(texts.map((l) => ['_lib:' + l.hash, { url: l.url, text: l.text }])), libs: Object.keys(f?.pins ?? {}).length ? { libs: f.pins } : {} }; }
  /** A pin alone doesn't make a copy work offline. Never publish a local text by accident. */
  async forSharing({ id, saved, libs, mine, fetched, just = false }, signal) {
    const texts = {}, local = mine && this.mine.lens[id]?.texts;
    for (const { url, kind } of findLibraries(saved)) {
      if (kind === 'module') throw Error('Use a classic script, not a module.');
      const address = parse(url);
      if (!address) throw Error(`Invalid address for a library: ${url}`);
      if (kind === 'style' && !LIBRARIES.has(address.hostname)) continue;
      const pin = libs?.[url], key = '_lib:' + pin;
      const shared = this.space.state.get(key);
      if (typeof pin === 'string' && shared && await this.genuine(shared)) continue;
      const l = fetched?.[key] ?? local?.[key];
      if (!l || typeof pin !== 'string' || !await this.genuine({ ...l, id: key }))
        throw Error(`Missing a saved copy of ${url}. Check the library before sharing.`);
      texts[key] = { url, text: l.text };
    }
    if (mine && !just && Object.keys(texts).length && !await this.ask({ title: 'Share these libraries too?', text: `Their code will be saved for everyone. Share only what you have the right to share. ${Object.values(texts).map((l) => l.url).join(', ')}`, yes: 'Share libraries', no: 'Cancel', signal })) return null;
    return texts;
  }
  /** The keyboard has left `t`: a field of this page, or a tool (`own`). If somebody was busy there a moment ago (`ago`, in ms), and another tool has taken it for itself, they get it back at once, unless they have gone
   * there with the pointer, a finger or Tab. A tool that does it again and again is put to rest. After a pause it may go where it goes, since a screen reader leads from field to field without a press or a key that a page
   * could hear of. `keep`: they get it back after any pause, for it was a field for a key ('key'), or the window was left in between ('away'). What nobody can see never keeps it: nobody can have gone there. */
  async backTo(t, own, ago, keep) {
    const at = Date.now(), near = ago < 1000, since = Math.max(at - 1000, (own ? Math.max(own.pressed, own.busy) : this.used ?? 0) - 50), wait = (ms) => new Promise((r) => setTimeout(r, ms)), n = (this.leaves = (this.leaves ?? 0) + 1);
    const went = () => [...this.frames.values()].some((x) => x !== own && x.pressed >= since); let f = null; // they have pressed in another tool since then
    for (const ms of [0, 1, 4, 25, 120]) { // word that one has lost it may come before word of who has it
      if (ms) await wait(ms); f = this.frameOf(this.where, true);
      if (!document.hasFocus()) { if ((ago < Infinity || keep) && n === this.leaves && (this.where === t || (f && !went()))) this.left = { t, own }; return; }
      if (f && f !== own) break;
    }
    const unseen = !!f && (f.dead || f.el.matches('.trying, .fresh')); if (!f || f === own || !(near || keep || unseen) || !t.isConnected || went()) return;
    const late = !unseen && (f.el.matches(':hover') || matchMedia('(hover: none)').matches); // then word of a press may come later still. A key that is about to be pasted cannot wait for it
    if (late && !keep) { await wait(400); if (went() || this.where !== f.el) return; }
    this.goTo(t); if (keep === 'key' && !near) this.voice.textContent = 'The keyboard stays in this field until you press Tab.';
    if (late && keep) { await wait(400); if (f.pressed >= since) return this.where === t ? this.goTo(f.el) : undefined; }
    if (near || unseen) { if (at - f.grabbed > 300_000) f.grabs = 0; f.grabbed = at; if (++f.grabs > 3) { if (unseen) this.turnAway(f); else if (this.frames.get(f.id) === f) this.calmDown(f); } }
  }
  /** A new version that takes the keyboard again and again while nobody can see it does not get into its place. In a copy that is clicked through it is us who do things. */
  turnAway(f) { if (f.poke || f.dead) return; f.trouble('It takes the keyboard by itself, again and again, from somebody who is typing elsewhere.'); f.close(); }
  /** The window has the keyboard again. If a tool has taken it while the window was left, no browser said a word, and the key that somebody has copied elsewhere would go there.
   * The tool may know before the page does that the window is back: then a little later (`tries`). */
  backAgain(tries = 20) { const l = this.left; if (!l) return; if (!document.hasFocus()) { if (tries) setTimeout(() => this.backAgain(tries - 1), 50); return; } this.left = null; if (this.where !== l.t) this.backTo(l.t, l.own, Infinity, 'away'); }
  /** What has the keyboard: something on this page, or the frame of a tool. */
  get where() { const e = document.activeElement; return e === this.stuck && this.holds && !this.holds.dead ? this.holds.el : e; }
  /** Puts the keyboard somewhere, in a tool perhaps: then to where it was in there. A frame's own `focus()` makes Chrome and Safari go on naming that frame wherever somebody clicks next, and do nothing when it is to get
   * the keyboard again. Its window's does not, but in Safari that works only once somebody has touched the tool. Where the first way is the only one, the tools say themselves who has it. */
  goTo(e, at) {
    const f = this.frameOf(e); if (!f) return e.focus({ preventScroll: true }); f.pressed = Date.now(); // it has not taken it for itself
    const go = () => { if (document.activeElement === e && this.where !== e) e.blur(); e.contentWindow?.focus(); if (document.activeElement !== e) { e.focus({ preventScroll: true }); this.stuck = e; } f.post({ back: true, at }); };
    go(); if (document.activeElement !== e) setTimeout(() => { if (e.isConnected && document.activeElement === document.body) go(); }); // Firefox lets it go nowhere as long as a key is being pressed
  }
  calmDown(f) { const p = this.piece(f.id); f.close(); this.frames.delete(f.id); if (p) (this.mine.rest ??= {})[p.id] = p.code; this.saveMine(); this.drawHands(); this.note(`${f.name} kept taking the keyboard away, so it was put to rest.`, 'Run it again', () => this.wake(f.id), 20_000); }
  /** One that hangs may hold up the others too, where they share a process: they are asked soon. */
  hurry() { this.beatAt = Date.now(); for (const f of this.frames.values()) if (f.port) { f.heard = Math.min(f.heard, Date.now() - 6000); f.post({ ping: true }); } }

  // --- drawing it
  /** Every piece that runs: those on screen, and new versions waiting their turn, which must not miss what happens meanwhile. */
  running() { return [...this.frames.values(), ...this.coming.values()]; }
  changed(ids) {
    if (this.looking) return this.tellAll('pieces');
    if (ids.some((id) => kindOf(id) === '_theme')) this.dress();
    if (ids.some((id) => kindOf(id) === '_piece')) { this.refresh(); if (!this.models.ready()) this.tellAll('work'); } // the bar offers the ready-made tools that are not here yet
    for (const f of this.running()) f.tell(ids);
    for (const key of new Set([...this.carets.values()].filter((c) => ids.includes(c.id)).map((c) => c.key))) this.tellCarets(key); // the letters beside them may have moved
  }
  dress() { this.theme = dressOf(this.state.get('_theme:main'), isDark()); const s = document.documentElement.style; for (const [k, v] of Object.entries(this.theme)) s.setProperty('--' + k, v); s.colorScheme = this.theme.scheme; this.bars(); for (const f of this.running()) f.post({ theme: this.theme }); this.tellAll('theme'); }
  /** The browser’s own bars, on a phone, in the colour of what is under them. */
  bars() { document.querySelector('meta[name=theme-color]')?.setAttribute('content', this.large.id ? this.theme.card : this.theme.desk); }
  refresh() {
    const now = this.pieces(), ids = new Set(now.map((p) => p.id));
    // The same HTML can run different code if a library pin changed. Keep
    // the old frame's provenance until the replacement is actually running.
    const fits = (f, p) => f?.code === p.code && !(f.past && !this.looking) &&
      (samePins(f.libs, p.libs) || (p.libs && !f.lent && samePins(f.pins, p.libs))); // just saved from a trial
    for (const [id, f] of this.frames) if (!ids.has(id)) { if (this.looking && f.asked) { f.el.style.visibility = 'hidden'; f.asked.finally(() => f.close()); } /* it has something to say yet: see aside() */ else f.close(); this.frames.delete(id); this.stale.delete(id); if (this.focused === id) this.focused = null; if (this.aim === id) this.aim = null; if (this.hovered === id) this.hovered = null; }
    for (const [id, f] of this.coming) { const p = now.find((x) => x.id === id); if (!f.trial && (!p || (!fits(f, p) && fits(this.frames.get(id), p)))) { this.coming.delete(id); f.close(); } } // taken away again, or taken back, before it had started
    for (const p of now) {
      const f = this.frames.get(p.id);
      if (this.mine.rest?.[p.id] === p.code) continue; // put to rest, until someone wakes or changes it
      if (f) f.name = p.name;
      if (this.tried(p.id)) continue; // a wish is trying out its own version of it just now, and says when it has finished
      if (!fits(f, p) && !fits(this.coming.get(p.id), p) && !fits(this.stale.get(p.id), p)) this.bring(p, f);
      else if (fits(f, p)) this.stale.delete(p.id);
      for (const x of [f, this.coming.get(p.id)]) if (fits(x, p) && !x.trial) {
        const from = this.author(p.id); // the same words, in a newer change
        if (from.change !== x.from.change) {
          x.toolRequests?.abort(); delete x.toolRequests;
          delete x.sample; delete x.failedReads; delete x.autoUsed;
        }
        x.from = from;
      }
    }
    this.capture?.check(); this.layAll(); this.tellAll('pieces');
  }
  /** Whether an answer of a model is being tried out for it. Such a trial is ended by nobody else: what is cut off looks as if it had never finished, and the model would be told to mend it. */
  tried(id) { const f = this.coming.get(id); return !!f?.trial && f !== this.drafting; }
  /** Makes way for something else that is to be tried in its place. */
  instead(id) { if (!this.tried(id)) this.coming.get(id)?.close(); }
  /** Nothing is being tried for it any more. If what runs is not what should be there, that is brought now. */
  due(id) { const p = this.piece(id), f = this.frames.get(id); if (p && (f?.code !== p.code || !samePins(f.libs, p.libs))) this.refresh(); }
  /** Runs a version of a piece out of sight, and puts it in place once it has drawn itself. One that fails leaves the last good one where it was. */
  async bring(p, now = null, { pause = 3500, most = 60_000, again = 2 } = {}) {
    this.coming.get(p.id)?.close(); this.stale.delete(p.id); const past = !!this.looking, back = past || !!now?.past;
    const f = new Frame(this, p, { quiet: p.unsaved || past, later: !now && (!p.dock || this.doubt.has(p.id)) && !p.unsaved, past }), slow = () => setTimeout(() => { if (this.coming.get(p.id) === f) { this.drawHands(); this.startSoon(); } }, 1500); this.coming.set(p.id, f); if (!f.later) this.stage.append(f.el); f.el.classList.add(now ? 'trying' : 'fresh'); this.lay(p, f);
    if (f.later) { f.slow = slow; this.startSoon(); } else if (!now) slow(); const seen = await f.drawn(now ? 7000 : 12_000); if (!f.later) this.doubt.delete(p.id); this.startSoon();
    const good = seen && (seen.things > 0 || p.dock);
    if (good && now && !back) { const end = Date.now() + most; f.ready = true; for (let told = false; this.coming.get(p.id) === f && !f.dead && Date.now() - Math.max(now.lastInput, now.busy) < pause && Date.now() < end; told = true) { if (!told) this.drawHands(); await new Promise((r) => setTimeout(r, 200)); } } // someone is in the middle of something: it changes when they pause
    let begun = good && now && !f.dead ? await this.begunIn(p.id) : null; if (this.coming.get(p.id) !== f) return f.close(); if (begun && back) begun = { ...begun, words: [], ticks: [], on: null }; // between now and then nothing goes but how far they have scrolled
    if (good && now && f.behind && !f.dead && again) return this.bring(this.piece(p.id) ?? p, this.frames.get(p.id), { pause, most, again: again - 1 }); // while they went on in the one before, that has kept something for them, and this one began without it
    this.coming.delete(p.id);
    if (good && !f.dead) return this.settle(p, f, begun); // dead: it was turned away meanwhile
    f.close(); this.stale.set(p.id, { code: p.code, libs: p.libs, ...this.whose(f), problems: f.problems, started: !!f.port, refused: !!f.refused });
    if (!now && !f.refused && !this.frames.has(p.id)) { // nothing of it ever ran here: the newest earlier version that does
      for (const v of this.versions(p.id)) if (v.code !== p.code || !samePins(v.libs, p.libs)) { const old = new Frame(this, { ...p, code: v.code, libs: v.libs ?? null, from: { by: v.by, change: v.change } }, { past, quiet: past }); this.stage.append(old.el); this.lay(p, old); const ok = await old.drawn(5000); if (!this.piece(p.id) || this.frames.has(p.id)) { old.close(); break; } if (ok?.things > 0) { this.settle(p, old); break; } old.close(); }
    }
    this.drawHands(); this.tellAll('pieces');
  }
  startSoon() { if (this.nexting) return; this.nexting = true; queueMicrotask(() => { this.nexting = false; this.startNext(); }); }
  /** Starts tools that have not run yet: at once those that are in sight, the nearest to the middle first, and the others once these are there, a few at a time. So nobody waits for what they do not see, and all of it runs in the end,
   * whether it is ever looked at or not: it may be waiting for something, or keep the time. What is out of sight starts within the view as well, unseen (see lay): elsewhere it would take a second for every step. */
  startNext() {
    const all = [...this.coming.values()], left = all.filter((f) => f.later); if (!left.length) return; const odd = (f) => this.doubt.has(f.id), at_ = all.filter((f) => !f.later && !f.trial && !f.waiting); let busy = at_.length; if (busy >= 12 || at_.some(odd)) return void (this.narrow && this.standIns());
    const { x, y, k } = this.cam, held = [this.aim, this.focused, this.large.id, this.shortcut, history.state?.large], at = (f) => {
      const p = this.piece(f.id); if (!p || held.includes(f.id)) return [false, 0]; const r = this.narrow ? (this.cardsFor?.get(f.id)?.card ?? f.el).getBoundingClientRect() : { left: x + p.x * k, top: y + p.y * k, right: x + (p.x + p.w) * k, bottom: y + (p.y + p.h) * k };
      return [r.right < 0 || r.left > innerWidth || r.bottom < 0 || r.top > innerHeight, Math.hypot((r.left + r.right - innerWidth) / 2, (r.top + r.bottom - innerHeight) / 2)];
    }, rows = left.map((f) => [f, ...at(f), odd(f)]).sort((a, b) => a[3] - b[3] || a[1] - b[1] || a[2] - b[2]), first = !rows[0][1] || all.some((f) => !f.later && !f.trial && !f.waiting && !f.el.classList.contains('trying') && Date.now() - f.made < 1400);
    for (const [f, away, , alone] of rows) { if (busy >= 12 || (away && first) || (alone && busy)) break; busy++; if (away) f.el.classList.replace('fresh', 'trying'); this.stage.append(f.el); this.lay(this.piece(f.id) ?? { id: f.id }, f); f.go(); f.slow(); if (alone) break; }
    if (this.narrow) this.standIns();
  }
  /** What somebody has begun to write in this tool, where their cursor is and how far they have scrolled: a new version goes on from there. Whoever is busy in it is not interrupted: it waits for a `pause`, but no longer than `most`.
   * One that does not answer hangs, or has just gone. */
  async begunIn(id, pause = 0, most = 0) {
    const f = this.frames.get(id), end = Date.now() + most; while (this.frames.get(id) === f && Date.now() < end && Date.now() - Math.max(f?.busy ?? 0, f?.lastInput ?? 0) < pause) await new Promise((r) => setTimeout(r, 100));
    if (!f?.seen || !f.port || f.dead) return null; const begun = await f.request('over', 1200, { quiet: f.quiet }); await Promise.race([f.sent, new Promise((r) => setTimeout(r, 1000))]); return begun; // what was typed for all is in the canvas by then
  }
  /** The new version of a tool has no field for what somebody had begun to write in the one before, or one where it would not be theirs alone. If a version comes soon that has a place for it, as when they undo the change, it is there again. */
  homeless(f, words) {
    const all = words.filter((d) => typeof d?.now === 'string' && d.now.trim()).slice(0, 50), text = all.filter((d) => !d.again).map((d) => d.now).join('\n\n'), first = [...text.trim().replace(/\s+/g, ' ')]; if (all.length) this.aside.set(f.id, { words: all.map((d) => ({ ...d, again: true })), on: null, until: Date.now() + 600_000 });
    if (text) this.note(`${f.name} has changed, and what you had begun to write is not in it: “${first.slice(0, 60).join('')}${first.length > 60 ? '…' : ''}”`, 'Copy it', () => { this.aside.delete(f.id); toClipboard(text).then(() => this.note('Copied.')); }, 120_000);
  }
  /** Somebody begins to look back. What they have begun to write in the tools of now waits here, until they are back. */
  putAside() {
    for (const f of this.frames.values()) if (!f.past && f.seen && f.port) f.asked ??= f.request('over', 1200, { quiet: f.quiet }).then((b) => { f.asked = null; const a = this.aside.get(f.id); if (b?.words.length || b?.ticks.length || b?.on) this.aside.set(f.id, { words: [...b.words, ...(a?.words ?? [])], ticks: [...(a?.ticks ?? []), ...b.ticks], on: b.on, until: Infinity }); });
  }
  /** They are back, maybe before a tool has said what was in it. Most tools of now have been here all the time, but they were shown what was there then, and what somebody had not saved yet may have gone from its field. */
  giveBack() {
    for (const f of this.frames.values()) if (!f.past && !this.coming.has(f.id)) (f.asked ?? Promise.resolve()).then(() => { if (this.looking || this.frames.get(f.id) !== f) return; const a = this.setAside(f.id); if (a?.words.length || a?.ticks?.length) f.post({ takes: { words: a.words, ticks: a.ticks, on: null, rolls: [], page: [0, 0] } }); });
  }
  setAside(id) { const a = this.aside.get(id); this.aside.delete(id); return a && a.until > Date.now() ? a : null; }
  /** It has started, and takes its place: the one it has now, for somebody may have moved or renamed it meanwhile. `begun`: what somebody was in the middle of in the one before. */
  settle(p, f, begun = null, preview = false) {
    const known = !!begun && !begun.secret;
    const old = this.frames.get(p.id), now = this.piece(p.id) ?? p, { classList: is, style } = f.el, had = !!old && old !== f && this.where === old.el; f.name = now.name; for (const k of ['tabindex', 'aria-hidden']) f.el.removeAttribute(k);
    if (is.contains('trying')) { is.replace('trying', 'fresh'); this.lay(now, f, true); style.transition = 'none'; f.el.getBoundingClientRect(); style.transition = ''; } // it was tried out in a corner, unseen: it appears where it belongs, and does not fly there
    const large = this.large.id === p.id && old !== f; if (large) is.add('sizing'); is.remove('fresh', 'stood'); this.lay(now, f, true);
    // Until layout succeeds the old frame still owns this slot. A failed
    // installation must not release trial writes or personal preferences.
    this.frames.set(p.id, f);
    if (f.trial) f.activate(preview);
    const a = f.past ? null : this.setAside(p.id); if (a) begun = { rolls: [], page: [0, 0], ...begun, words: [...(begun?.words ?? []), ...a.words], ticks: [...(a.ticks ?? []), ...(begun?.ticks ?? [])], on: begun?.on ?? a.on };
    if (f.behind) f.post({ kept: this.keptFor(p.id) }); if (begun && old !== f) f.post({ takes: begun }); if (had && known) this.goTo(f.el); /* half a key is not for a version that may be by somebody else, and without an answer nobody knows whether it was one */ if (old && old !== f) old.close(large ? 3000 : this.narrow ? 0 : 300); if (large) this.large.anew(old); if (EDGES.has(now.dock) || this.narrow) this.layAll(); if (f.code === now.code && samePins(f.libs, now.libs)) this.stale.delete(p.id); this.drawHands();
    const l = this.looked; if (l?.id === p.id && this.went <= l.at && Date.now() - l.at < 15_000) this.look_(l.id, l.born);
  }

  // --- where things are
  /** A phone, whichever way it is held: one tool under another, in its own size, instead of a floor to move about on. */
  get narrow() { return innerWidth < 640 || (innerHeight < 480 && innerWidth < 960); }
  /** How far from the edges things keep, and how much room there is between what stands there. */
  get rim() { return this.narrow ? 8 : 14; }
  /** What stands at the bottom takes this much. The bar grows with what it has to say, and nothing it speaks of may lie under it. */
  get foot() { const { bar } = this; return bar?.dock === 'bottom' ? clamp(bar.el.offsetHeight + 46, 134, innerHeight * 0.36) : 134; }
  /** The chat takes this much at the left, while it stands in its corner. */
  get side() { return this.narrow ? 0 : this.chat?.takes ?? 0; }
  get room() { return this.narrow ? { w: 1220, h: 640 } : { w: innerWidth - 60 - this.side, h: innerHeight - 88 - this.foot }; }
  /** In whole dots of the screen: at 150 % the last half of one would be cut off, and with it the line around a tool. */
  roomOf(p, f) { const m = 2 * this.rim, dots = (v) => Math.ceil(v * devicePixelRatio - 0.01) / devicePixelRatio; return { w: dots(Math.min(f?.want?.w ?? p.w, innerWidth - m)), h: dots(Math.min(f?.want?.h ?? p.h, innerHeight - m)) }; }
  layAll() {
    const all = this.pieces(), m = this.rim, was = this.root.classList.contains('narrow'); this.root.classList.toggle('narrow', this.narrow);
    if (!this.narrow && (!this.mine.cam || (was && !all.some((p) => !p.dock && this.inView(p.id))))) this.fit(false); // the first time there is a floor to look at, or back on it where nothing is
    if (this.narrow) [...all].filter((p) => !p.dock).sort((a, b) => a.y - b.y || a.x - b.x).forEach((p, i) => { p.order = i; for (const f of [this.frames.get(p.id), this.coming.get(p.id)]) if (f) f.el.style.order = i; });
    if (this.narrow !== was) { this.turned = Date.now(); if (was) this.stage.scrollTo(0, 0); for (const f of this.running()) f.post({ column: this.narrow }); } // there nothing is dragged about, and a swipe on a tool scrolls
    if (this.narrow && !was) { for (const sid of this.space.sessions.keys()) this.hearAll('cursor', { sid, gone: true }); if (this.company()) this.space.say('cursor', null).catch(() => {}); } // see cursor()
    // Whatever is in another's way at an edge goes a row further in. At the top the corners come first, and the name of the canvas before all; at the bottom the middle does, where the bar is.
    const rows = { top: [], bottom: [], left: [], right: [] }, above = (edge, from, to) => Math.max(m, ...rows[edge].filter((r) => r.from < to + 10 && from < r.to + 10).map((r) => r.end + 10)), put = (edge, from, to, deep) => { const off = above(edge, from, to); rows[edge].push({ from, to, end: off + deep }); return off; };
    const across = (w, align) => (align === 'start' ? [m, m + w] : align === 'end' ? [innerWidth - m - w, innerWidth - m] : [(innerWidth - w) / 2, (innerWidth + w) / 2]), edged = all.filter((p) => EDGES.has(p.dock)), early = (p) => (p.align === 'middle') === (p.dock === 'bottom'); this.off = new Map();
    const place = (p) => { const { w, h } = this.roomOf(p, this.frames.get(p.id) ?? this.coming.get(p.id)); this.off.set(p.id, p.dock === 'top' || p.dock === 'bottom' ? put(p.dock, ...across(w, p.align), h) : put(p.dock, 0, 1, w)); };
    const { home, finder } = this, by = finder?.offsetWidth ? finder.offsetWidth + 8 : 0; if (by) finder.style.left = `${m + home.offsetWidth + 8}px`; if (home) put('top', ...across(home.offsetWidth + by, 'start'), home.offsetHeight); edged.filter(early).forEach(place);
    const panel = this.root.querySelector('#sheet'), ends = () => panel?.offsetWidth && panel.style.setProperty('--low', `${above('bottom', ...across(panel.offsetWidth, 'start'))}px`); if (this.chat?.open) ends(); // the panel hangs from the top. It ends where the bar begins, if they do not fit side by side, and leaves the small box of the chat free
    this.chat?.stand((w, h) => put('bottom', ...across(w, 'start'), h), m, edged.filter((p) => p.dock === 'bottom' && p.align === 'middle').map((p) => across(this.roomOf(p, this.frames.get(p.id) ?? this.coming.get(p.id)).w, 'middle')[0])); if (!this.chat?.open) ends();
    if (this.zoomBox.offsetWidth) this.zoomBox.style.bottom = `${put('bottom', ...across(this.zoomBox.offsetWidth, 'end'), this.zoomBox.offsetHeight)}px`; edged.filter((p) => !early(p)).forEach(place);
    const out = this.root.querySelector('#gone'); if (out) out.style.top = this.narrow ? `${put('top', 0, innerWidth, out.offsetHeight)}px` : '';
    this.cards.style.setProperty('--low', `${put('bottom', ...across(Math.min(340, innerWidth - 2 * m), 'end'), 0)}px`); // notices come up above all of it
    for (const p of all) for (const f of [this.frames.get(p.id), this.coming.get(p.id)]) if (f) this.lay(p, f); this.large.doors(all);
    const l = this.looked, again = l && this.went <= l.at && Date.now() - l.at < 2500; // the bar has grown by its answer, and must not cover what that is about
    if (this.narrow) { // the column keeps clear of what stands at the top and at the bottom, however tall that is by now
      const [top, low] = [rows.top, rows.bottom].map((r) => Math.max(m, ...r.map((x) => x.end))), s = this.stage.style; this.clear = [top, innerHeight - low]; s.setProperty('--head', `${top + 44}px`); s.setProperty('--foot', `${low + 24}px`);
      if (again) this.look_(l.id, l.born);
    } else if (again && l.born) this.look_(l.id, true);
    this.tops = rows.top; this.paper(); this.drawHands(); this.startSoon();
  }
  /** The ruled paper everything lies on. It goes along with the tools, so that one sees oneself move. Seen from further away, every second line goes. */
  paper() { const { x, y, k } = this.cam, s = this.stage.style; let by = 80 * k; while (by < 44) by *= 2; while (by > 110) by /= 2; s.backgroundPosition = `${x}px ${y}px, ${x}px ${y}px, 0 0`; s.backgroundSize = `${by}px ${by}px, ${by}px ${by}px, auto`; }
  /** This browser tells the see-through layer on top of every finger, and not the tool that lies under it. So from now on the layers lie under the tools here: less is seen of where the others point, and one can draw and drag. */
  sink() { if (this.sunk) return; this.sunk = true; this.root.classList.add('sunk'); this.layAll(); }
  lay(p, f, installing = false) {
    const s = f.el.style, over = f.at ?? {}, box = { ...p, ...over }; f.dock = p.dock; f.el.dataset.dock = p.dock ?? ''; if (this.large.id === p.id && (installing || !f.trial)) return this.large.lay(f); f.el.classList.remove('large');
    if (p.dock === 'back' || p.dock === 'over') { s.cssText = `z-index:${p.dock === 'back' ? (this.sunk ? -2 : 0) : this.sunk ? -1 : 900000}`; return; }
    if (EDGES.has(p.dock)) {
      const m = this.rim, { w, h } = this.roomOf(p, f), side = p.dock === 'left' || p.dock === 'right';
      s.cssText = `width:${w}px;height:${h}px;z-index:800000;${side ? `top:calc(50% - ${h / 2}px)` : p.align === 'middle' ? `left:calc(50% - ${w / 2}px)` : `${p.align === 'end' ? 'right' : 'left'}:${m}px`};${p.dock}:${this.off?.get(p.id) ?? m}px`; return;
    }
    if (this.narrow) { s.cssText = `order:${s.order || 0};height:${Math.min(box.h, innerHeight * 0.8)}px`; return; }
    // What is still being tried lies within the view, though nobody sees it: browsers let the clocks of what is outside of it tick once a second only.
    const { x, y, k } = this.cam, at = f.el.classList.contains('trying') ? [0, 0] : [x + box.x * k, y + box.y * k]; s.cssText = `width:${box.w}px;height:${box.h}px;z-index:${10 + (f.z ?? clamp(p.z, 0, 700000))};transform:translate(${at[0]}px,${at[1]}px) scale(${k})`;
  }
  /** Moves the view. All pieces go with it; what is fixed to the screen stays. */
  move(cam, soft = false) {
    if (!soft) this.went = Date.now(); // by hand: whatever is finished meanwhile must not pull the view away
    this.cam = { x: num(cam.x, 0), y: num(cam.y, 0), k: clamp(num(cam.k, 1), 0.02, 3) }; this.zoomed.textContent = `${Math.round(this.cam.k * 100)}%`; this.stage.classList.toggle('soft', soft); clearTimeout(this.glides); this.glides = soft ? setTimeout(() => { this.glides = null; this.stage.classList.remove('soft'); this.drawHands(); }, 420) : null;
    if (!this.redraw) this.redraw = requestAnimationFrame(() => { this.redraw = null; for (const p of this.pieces()) if (!p.dock) { const f = this.frames.get(p.id); if (f) this.lay(p, f); const c = this.coming.get(p.id); if (c) this.lay(p, c); } this.paper(); this.drawHands(); this.tellAll('camera'); this.startNext(); });
    this.mine.cam = this.cam; this.saveMine();
  }
  /** The floor does not scroll, only the camera moves. But a browser scrolls by itself, to show the field that Tab has gone to or the line somebody types in: then the camera takes that over, or whatever is placed and
   * drawn from here on would be off by as much. What is left of the scrolling in the column means nothing here. */
  scrolls() { const { stage, cam } = this, x = stage.scrollLeft, y = stage.scrollTop; if (!x && !y) return; stage.scrollTo(0, 0); if (!this.large.id && Date.now() - (this.turned ?? 0) > 1000) this.move({ x: cam.x - x, y: cam.y - y - (y ? this.foot : 0), k: cam.k }); }
  /** The keyboard has gone to this spot in a tool, which has to be seen then. The browser alone would leave it under the bar, and cannot scroll to what lies above or to the left. */
  leadTo(f, at) {
    const p = this.piece(f.id); if (this.narrow || this.large.id || !p || p.dock || this.where !== f.el || !Array.isArray(at)) return; this.scrolls();
    const { x, y, k } = this.cam, [l, t, r, b] = [0, 1, 2, 3].map((i) => (i % 2 ? y + (p.y + clamp(num(at[i], 0), 0, p.h)) * k : x + (p.x + clamp(num(at[i], 0), 0, p.w)) * k)); this.nudge(l, t, r, b);
  }
  /** Moves the view just enough for this box on the screen to be in the clear, at once and no closer than it is. */
  nudge(l, t, r, b) {
    const { x, y, k } = this.cam, near = (a, z, from, to) => (a < from && z < to ? Math.min(from - a, to - z) : a > from && z > to ? Math.max(from - a, to - z) : 0), dx = near(l, r, 24 + this.side, innerWidth - 24), dy = near(t, b, 90, innerHeight - this.foot); if (dx || dy) this.move({ x: x + dx, y: y + dy, k });
  }
  zoom(by, at = [innerWidth / 2, innerHeight / 2]) { const k = clamp(this.cam.k * by, Math.min(0.1, this.cam.k), 3), f = k / this.cam.k; this.move({ x: at[0] - (at[0] - this.cam.x) * f, y: at[1] - (at[1] - this.cam.y) * f, k }); }
  /** Brings pieces into view: one, or all of them. The room kept free at the top is for the people who are here and a piece's own name. */
  fit(soft = true, id = null) {
    const list = this.pieces().filter((p) => !p.dock && (!id || p.id === id)); if (!list.length) return this.move({ x: innerWidth / 2, y: innerHeight / 3, k: 1 }, soft);
    const { x, y, w, h, k } = this.span(list), { room, side } = this;
    this.move({ k, x: side + (innerWidth - side - w * k) / 2 - x * k, y: 88 + Math.max(0, (room.h - h * k) / 2) - y * k }, soft);
  }
  /** The box around these pieces, and how close all of it can be seen: from further off than anybody goes by hand, if they lie that far apart. */
  span(list) { const x = Math.min(...list.map((p) => p.x)), y = Math.min(...list.map((p) => p.y)), w = Math.max(...list.map((p) => p.x + p.w)) - x, h = Math.max(...list.map((p) => p.y + p.h)) - y; return { x, y, w, h, k: clamp(Math.min(this.room.w / w, this.room.h / h), 0.02, 1) }; }
  show(id) { const p = this.piece(id); if (!p) return; if (this.large.id !== id) this.large.close(true, true); this.focus(id); if (this.narrow) this.lookAt(id, true); else if (!p.dock) this.fit(true, id); }
  /** Moves the view just enough for a box to be seen whole; closer or further only when it would not fit. */
  reveal(b, room = { l: 24 + this.side, t: 90, r: innerWidth - 24, b: innerHeight - this.foot + 4 }) {
    if (this.narrow) return; const { x, y, k } = this.cam, fits = b.w * k <= room.r - room.l && b.h * k <= room.b - room.t; if (!fits || k < 0.35) { const z = clamp(Math.min((room.r - room.l) / b.w, (room.b - room.t) / b.h), 0.2, 1); return this.move({ k: z, x: (room.l + room.r - b.w * z) / 2 - b.x * z, y: (room.t + room.b - b.h * z) / 2 - b.y * z }, true); }
    const l = x + b.x * k, t = y + b.y * k, dx = l < room.l ? room.l - l : Math.min(0, room.r - l - b.w * k), dy = t < room.t ? room.t - t : Math.min(0, room.b - t - b.h * k); if (dx || dy) this.move({ x: x + dx, y: y + dy, k }, true);
  }
  /** Moves the view so that a piece stands in this part of the screen. Gives where the view was and is, or null if it stood there already. */
  asideOf(p, [l, t, r, b]) { if (r - l < 160 || b - t < 160) return null; const from = this.cam; this.reveal(p, { l, t: t + 34, r, b }); return this.cam === from ? null : { from, to: this.cam }; }
  /** Whether enough of a piece is in view to notice it. */
  inView(id) {
    if (this.large.id) return this.large.id === id; const p = this.piece(id), e = this.frames.get(id)?.el, { x, y, k } = this.cam; if (!p || p.dock || (this.narrow && !e)) return true; // where it stands is known before it is drawn
    const r = this.narrow ? e.getBoundingClientRect() : { left: x + p.x * k, top: y + p.y * k, width: p.w * k, height: p.h * k }, [from, to] = this.narrow ? this.clear : [0, innerHeight], over = (at, size, least, most) => Math.max(0, Math.min(at + size, most) - Math.max(at, least));
    return (over(r.left, r.width, 0, innerWidth) * over(r.top, r.height, from, to)) / Math.min(r.width * r.height, innerWidth * (to - from)) > 0.3;
  }
  /** Brings a piece that was just made or changed into view. One that was changed stays where it is if it can be seen there. */
  lookAt(id, born = false) { this.looked = { id, born, at: Date.now() }; this.look_(id, born); }
  look_(id, born) {
    if (this.large.id || (!born && this.inView(id))) return; if (this.narrow) return void (this.frames.get(id) ?? this.coming.get(id))?.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // what was there before stays in view beside something new, unless everything would become small for it
    const p = this.piece(id); if (!p) return; const all = this.pieces().filter((q) => !q.dock), { x, y, k } = this.cam, whole = (q) => x + q.x * k >= this.side && x + (q.x + q.w) * k <= innerWidth && y + q.y * k >= 40 && y + (q.y + q.h) * k <= innerHeight - this.foot + 32, near = p.w * k <= this.room.w && p.h * k <= this.room.h ? k : this.span([p]).k;
    if (!born || p.dock || this.span(all).k < 0.8 * near) return this.reveal(p); if (!all.every(whole)) this.fit();
  }
  world(x, y) { return [(x - this.cam.x) / this.cam.k, (y - this.cam.y) / this.cam.k]; }
  /** The chat opens beside the tools and not over them: what can be seen moves over, a little smaller if it must. When the chat is folded away the view goes back, unless
   * somebody has moved it since. */
  giveWay(open) {
    const was = this.gave; this.gave = null; if (!open) { if (was && this.cam === was.to) this.move(was.from, true); return; }
    const { x, y, k } = this.cam, seen = this.narrow ? [] : this.pieces().filter((p) => !p.dock && this.inView(p.id)); if (!seen.length) return; const b = this.span(seen), l = this.side + 24; if (x + b.x * k >= l) return;
    const z = Math.min(k, (innerWidth - 24 - l) / b.w), cy = innerHeight / 2; if (z < 0.7 * k) return; // too much for the room there is: then it stands over them after all, and can be taken elsewhere
    this.move({ k: z, x: l + Math.max(0, (innerWidth - 24 - l - b.w * z) / 2) - b.x * z, y: cy - ((cy - y) * z) / k }, true); this.gave = { from: { x, y, k }, to: this.cam };
  }
  /** What stands on the floor already, and what is about to: a tool that is being made has its place from the moment it was asked for, or two that are made at the same time would come to lie on each other. */
  taken(own = null) { return this.pieces().filter((p) => !p.dock).concat([...this.coming.values()].map((f) => f.at).filter(Boolean), this.works.filter((w) => w.on && w.room && w.room !== own).map((w) => w.room)); }
  roomy(b, own = null) { return this.taken(own).every((p) => b.x + b.w <= p.x || p.x + p.w <= b.x || b.y + b.h <= p.y || p.y + p.h <= b.y); }
  /** A free place for a new piece: near the middle of what the person is looking at, and so that all of them together keep the shape of a screen, instead of growing into a tower. */
  spot(w, h, near = null, own = null) {
    const [cx, cy] = near ?? this.world((this.side + innerWidth) / 2, innerHeight / 2 - 40), taken = this.taken(own), gap = 24, start = near ? [cx, cy] : [cx - w / 2, cy - h / 2], free = (x, y) => taken.every((p) => x + w + gap <= p.x || p.x + p.w + gap <= x || y + h + gap <= p.y || p.y + p.h + gap <= y), snap = (n) => Math.round(n / 8) * 8;
    if (free(...start)) return start.map(snap);
    const { room } = this, screens = (list) => Math.max(1, (Math.max(...list.map((p) => p.x + p.w)) - Math.min(...list.map((p) => p.x))) / room.w, (Math.max(...list.map((p) => p.y + p.h)) - Math.min(...list.map((p) => p.y))) / room.h), now = screens(taken), cost = new Map();
    const tries = taken.flatMap((p) => [[p.x + p.w + gap, p.y], [p.x - w - gap, p.y], [p.x, p.y + p.h + gap], [p.x, p.y - h - gap]]).filter(([x, y]) => free(x, y)); for (const t of tries) cost.set(t, Math.hypot(t[0] - start[0], t[1] - start[1]) + (near ? 0 : 1500 * (screens([...taken, { x: t[0], y: t[1], w, h }]) / now - 1)));
    return (tries.sort((a, b) => cost.get(a) - cost.get(b))[0] ?? start).map(snap);
  }

  // --- pointers, keys, wheels
  listen() {
    const on = (t, what, run, o) => t.addEventListener(what, run, o); let pan = null;
    this.large.listen(on); on(this.stage, 'pointerdown', (e) => { if (e.target !== this.stage || e.button > 1 || this.large.id) return; if (this.narrow) { this.went = Date.now(); return; } this.focus(null); pan = { x: e.clientX, y: e.clientY, cam: this.cam }; this.stage.setPointerCapture(e.pointerId); this.stage.classList.add('panning'); });
    on(this.stage, 'pointermove', (e) => { if (pan) this.move({ ...pan.cam, x: pan.cam.x + e.clientX - pan.x, y: pan.cam.y + e.clientY - pan.y }); this.cursor(e.clientX, e.clientY); });
    const up = () => { pan = null; this.stage.classList.remove('panning'); }; on(this.stage, 'pointerup', up); on(this.stage, 'pointercancel', up);
    on(this.stage, 'dblclick', (e) => { if (e.target === this.stage && !this.narrow && !this.large.id) this.write(null, { x: e.clientX, y: e.clientY }, this.world(e.clientX, e.clientY)); });
    on(this.stage, 'pointerover', (e) => { const f = this.frameOf(e.target); if (f && !['back', 'over'].includes(f.dock)) this.hover(f.id); });
    on(this.hand, 'focusin', () => { const id = this.hovered ?? this.focused; if (this.narrow || this.large.id || !id || this.inView(id)) return; const r = this.frames.get(id)?.el.getBoundingClientRect(); if (r) this.nudge(r.left, r.top, r.right, r.bottom); }); // Tab has gone to the handles of a tool that is out of sight
    on(this.stage, 'scroll', () => { if (!this.narrow) return this.scrolls(); this.scrolled ??= requestAnimationFrame(() => { this.scrolled = null; this.drawHands(); this.startNext(); }); }, { passive: true });
    on(window, 'wheel', (e) => { if (this.cards.contains(e.target) || e.target.closest?.('#sheet, #chat, #finder')) return; if (this.narrow) { this.went = Date.now(); return; } e.preventDefault(); this.wheel(null, [e.deltaX, e.deltaY, e.ctrlKey || e.metaKey, e.clientX, e.clientY]); }, { passive: false });
    on(window, 'dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); }); on(window, 'drop', (e) => { if (!e.dataTransfer?.files.length) return; e.preventDefault(); this.take(e.dataTransfer.files, [e.clientX, e.clientY]); });
    on(window, 'paste', (e) => { if (e.clipboardData?.files.length) { e.preventDefault(); this.take(e.clipboardData.files); } });
    on(window, 'resize', () => { this.layAll(); this.tellAll('camera'); }); if (this.home) new ResizeObserver(() => this.layAll()).observe(this.home); onLook(() => this.dress());
    for (const what of ['pointerdown', 'mousedown', 'keydown', 'input']) on(window, what, (e) => { if (!this.frameOf(e.target)) this.used = Date.now(); }, true);
    // A press on a tool that the browser has not got onto the screen yet, on a computer with a lot to do: only the page hears of it, and left to itself Chrome puts the keyboard between the two. They have gone there all the same.
    const within = (f, e) => { const r = f.el.getBoundingClientRect(), k = r.width / (f.el.offsetWidth || 1); return [(e.clientX - r.left) / k, (e.clientY - r.top) / k]; }; on(window, 'mousedown', (e) => { const f = this.frameOf(e.target); if (!f || e.button) return; e.preventDefault(); this.goTo(f.el, within(f, e)); }, true); on(window, 'mouseup', (e) => { const f = this.frameOf(e.target); if (f && !e.button) f.post({ at: within(f, e), up: true }); }, true); let tab = 0; on(window, 'keydown', (e) => { if (/^(Tab|F6)$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) tab = Date.now(); }, true); on(window, 'focusin', () => { tab = 0; /* it has led here, and not out of here */ }, true); on(window, 'focus', () => this.backAgain()); on(window, 'beforeunload', () => { this.offAt = Date.now(); });
    on(this.root, 'focusout', (e) => { const now = Date.now(); if (!e.relatedTarget && now - tab > 1000) this.backTo(e.target, null, e.target.matches?.('input, textarea, [contenteditable=true]') ? now - (this.used ?? 0) : Infinity, e.target.type === 'password' && 'key'); });
    on(window, 'keydown', (e) => { if ((e.isComposing || e.keyCode === 229) && /^(Enter|Escape|Tab|Arrow)/.test(e.key)) e.stopImmediatePropagation(); }, { capture: true }); // it only ends a letter made of several keys; see runtime.js
    on(window, 'keydown', (e) => { const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable, key = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey; if (e.defaultPrevented && e.target.closest?.('.code')) return; if (e.key === 'Escape' || (mod && (key === 'k' || (!typing && !e.defaultPrevented && (key === 'z' || (key === 'y' && e.ctrlKey && !e.altKey)))))) { if (e.key !== 'Escape') e.preventDefault(); this.key({ key, shift: e.shiftKey, held: e.repeat }); } else if (key === 'f' && mod && !e.shiftKey && !e.altKey && !e.defaultPrevented && !e.repeat && this.onFind?.()) e.preventDefault(); }); // pressed once more, it is the browser's own
    on(window, 'keyup', (e) => { if (e.key === 'Escape') this.key({ key: 'escape', up: true }); });
    on(window, 'blur', () => this.key({ key: 'escape', up: true }));
  }
  /** Whose frame this is. `any`: also a copy that is only looked at or clicked through, and one that is just going. */
  frameOf(node, any = false) { const f = node?.tool; return f?.el === node && (any || this.frames.get(f.id) === f || this.coming.get(f.id) === f) ? f : null; }
  wheel(frame, [dx, dy, zoom, x, y]) {
    if (this.large.id) return;
    if (this.narrow) { this.went = Date.now(); return frame ? this.stage.scrollBy(0, dy) : null; }
    if (zoom) { const at = frame ? this.screen(frame, x, y) : [x, y]; return this.zoom(Math.exp(-clamp(dy, -80, 80) * 0.0045), at); }
    this.move({ ...this.cam, x: this.cam.x - dx, y: this.cam.y - dy });
  }
  screen(frame, x, y) { const r = frame.el.getBoundingClientRect(), k = r.width / (frame.el.offsetWidth || 1); return [r.left + x * k, r.top + y * k]; }
  pointer(frame, [x, y]) { this.hover(frame.id); this.cursor(...this.screen(frame, num(x, 0), num(y, 0))); }
  /** Where this person points, for the others. Told a few times a second, and only when someone is there to see it. On a phone the tools stand elsewhere and are of another
   * size, so a place there means nothing here, nor the other way round: then the name under a tool says who is in it. */
  cursor(x, y) { if (this.narrow || this.large.id) return; this.last = this.world(x, y); if (this.pointing || !this.company()) return; this.pointing = setTimeout(() => { this.pointing = null; this.space.say('cursor', this.last.map(Math.round)).catch(() => {}); }, 60); }
  company() { for (const s of this.space.present) if (s.by !== this.space.me.pub && !this.space.people.get(s.by)?.machine) return true; return false; }
  /** Whether this is a tool that came with the product, just as it came. */
  ours(code) { return this.starters.has(code) || this.isOurs(code); }
  /** The tools that show records of this kind, or write them. */
  showing(kind) { return this.pieces().filter((p) => works(p.code, kind)); }
  /** Has a tool bring one of its records into view: it scrolls there by itself, and a tool that has it on another page may turn to that (see `sought` in the guide). */
  async seek(id, rec) {
    for (let n = 0; n < 60; n++) {
      const f = this.frames.get(id);
      if (f?.seen) return f.request('seek', 1400, { record: String(rec) });
      if (this.focused !== id) break;
      await new Promise((ok) => setTimeout(ok, 80));
    }
    return false;
  }
  /** The other tools that work on the same records as this one: what is written or removed there is written or removed here. */
  recordKinds(p) { return [...this.state.kinds().keys()].filter((k) => !ownKind(k) && works(p.code, k)); }
  sharing(p) { const kinds = this.recordKinds(p); return this.pieces().filter((o) => o.id !== p.id && !o.dock && kinds.some((k) => works(o.code, k))); }
  /** Where one says what one wants, as long as somebody has not taken it away. */
  get bar() { return [...this.frames.values()].find((f) => EDGES.has(f.dock) && f.code.includes('space.build')) ?? null; }
  key({ key, shift, held, up }) {
    if (key === 'escape') {
      if (up) { clearTimeout(this.escape); this.escape = null; return; }
      if (held || this.escape) return;
      this.escape = setTimeout(() => { this.escape = null; this.onDot?.(); }, 700);
      const at = document.activeElement, q = at?.closest('.asks') ?? [...this.cards.querySelectorAll('.asks')].at(-1);
      // A preview opened over the draft closes first, even after focus has moved.
      if (this.shut) this.shut(true);
      else if (this.chat?.draft) this.chat.behind();
      else if (this.box && !this.cards.querySelector('.ask ~ .dialog')) this.box.close();
      else if (q && !at?.closest('.dialog, #sheet, #chat, #finder')) { if (q.contains(at)) q.no(); else { q.focus({ preventScroll: true }); q.scrollIntoView({ block: 'nearest' }); } }
      else if (this.large.id && !this.cards.querySelector('.dialog')) this.large.close();
      else this.onEscape?.();
      return;
    }
    if (key === 'z' || key === 'y') return this.undo({ again: key === 'y' || shift }); if (key === 'f') return void (!held && this.onFind?.());
    if (key === 'k') { if (this.large.id) return this.write(this.piece(this.large.id), this.large.change.getBoundingClientRect()); const f = this.bar; if (f) { f.give(); f.post({ said: ['focus', null, null] }); } else this.write(null); }
  }
  /** `focused` is the piece that was pressed last. `aim` is the tool a request is about: it stays while somebody goes to the bar, or to another piece at the edge, to say what they want.
   * A tool that has just been made is in front, but not aimed at: the next wish may be for something else (see `recent` in build). `after` is then the piece that the finished
   * request was about; if somebody has clicked another one since, or is writing the next wish for this one already, that stays aimed at. */
  focus(id, after) { if (id) this.onTouch?.(); this.shut?.(); const f = this.frames.get(id), aim = after !== undefined ? (this.aim === after && !this.keptFor('_piece:bar').draft ? null : this.aim) : id && f?.dock ? this.aim : id; if (after === undefined && id && !f?.dock) this.went = Date.now(); if (this.focused === id && this.aim === aim) return; this.focused = id; this.aim = aim; if (f && !f.dock) { f.z = ++this.top + 700000; f.el.style.zIndex = 10 + f.z; } this.aimed(); }
  aimed() { this.startSoon(); this.drawHands(); this.tellAll('pieces'); this.tellOthers(); }
  /** Puts a ready-made tool here, by its name. The bar offers some where there is no model, and somebody has just pressed one. */
  useFor(f, name) { if (!EDGES.has(f.dock)) throw Error('Only a piece at the edge can offer the ready-made tools.'); if (Date.now() - f.lastInput > 5000) throw Error('Somebody has to press it.'); return this.onUse?.(name) ?? null; }
  /** The bar says itself which tool is meant, or that none is. Only a piece at the edge may: another could turn a change into something new. */
  aimFrom(f, id) { if (!EDGES.has(f.dock)) throw Error('Only a piece at the edge can choose what is meant.'); id = id === null || !this.piece(id) || this.piece(id).dock ? null : id; if (this.aim === id) return; this.aim = id; this.aimed(); }
  /** Whoever types in the bar does not mean to change the bar itself, and has a button of the same name before them. So its handle goes at the first letter, although the pointer may still rest there, and comes when one points at it again. */
  typing(f) { if (f.dock && this.hovered === f.id) { clearTimeout(this.leaving); this.hovered = null; this.drawHands(); } }
  hover(id) { const f = this.frames.get(id); if (f?.dock && Date.now() - Math.max(f.lastInput, this.large.left) < 800) return; /* nor what appears under a pointer that has not moved */ clearTimeout(this.leaving); if (this.hovered !== id) { this.hovered = id; this.drawHands(); } this.leaving = setTimeout(() => { if (!this.hand.matches(':hover') && !this.menu) { this.hovered = null; this.drawHands(); } else this.hover(id); }, 1600); }
  tellOthers() { const all = this.works.filter((x) => x.on && !x.just && !x.parts), asks = all.filter((x) => !x.job).slice(0, 8).map((x) => ({ id: x.id, text: x.title.slice(0, 500), state: x.state, at: x.at, ...(x.of && { of: x.of, n: x.n }) })), [hand] = this.written.keys(), [w] = all; if (this.company()) this.space.say('on', { piece: this.aim ?? this.focused, ...(w ? { work: w.title ?? w.text, id: w.piece, at: w.at, asks } : hand && { work: 'by hand', id: hand }) }).catch(() => {}); }

  /** Dragging, from the handle above a piece or from inside it ([data-grab]). Saved once, when let go. A hand that only trembles moves nothing, and a side it was not moved along stays as it was. */
  grab(frame, m) {
    const p = this.piece(frame.id); if (m.drop) { if (!frame.lifted) return; frame.lifted = null; return this.putDown(frame, `Moved ${p?.name}`); }
    if (!p || p.dock || this.narrow || this.large.id || this.looking || !this.shapes) return; frame.lastInput = Date.now();
    if (m.grab) { frame.lifted = { x: p.x, y: p.y }; this.focus(p.id); }
    if (m.drag && frame.lifted) {
      const by = m.drag.map((d) => num(d, 0)), from = frame.lifted;
      if (!frame.at && Math.hypot(...by) <= 3) return;
      const x = step8(from.x + by[0] / this.cam.k, from.x), y = step8(from.y + by[1] / this.cam.k, from.y);
      frame.at = { ...(x !== from.x && { x }), ...(y !== from.y && { y }) };
      this.lay(p, frame); this.drawHands();
    }
  }
  size(frame, from, width, height) {
    const p = this.piece(frame.id); if (!p) return; frame.lastInput = Date.now();
    const w = step8(width, from.w, 160, 3000), h = step8(height, from.h, 80, 3000);
    frame.at = { ...(w !== from.w && { w }), ...(h !== from.h && { h }) };
    this.lay(p, frame); this.drawHands();
  }
  /** Where somebody has put it, and how large, is so for everybody from now on. If that may not be, it goes back to where it was. */
  putDown(frame, why) {
    const { id, at } = frame, was = this.piece(id), end = () => { if (frame.at === at) frame.at = null; const p = this.piece(id); if (p) this.lay(p, frame); this.drawHands(); }; if (!at) return;
    if (!was || Object.keys(at).every((k) => at[k] === was[k])) return end();
    this.put({ [id]: at }, why, true, () => !this.looking && !!this.piece(id)).then(end);
  }
  /** Goes with the pointer until it is let go, over the tools too. */
  follow(e, move, end) {
    const { pointerId, clientX, clientY } = e, quit = new AbortController(), on = (what, run) => addEventListener(what, (x) => { if (x.pointerId === pointerId) run(x); }, { signal: quit.signal }); let far = false; e.preventDefault(); this.grabbing(true);
    on('pointermove', (x) => { const by = [x.clientX - clientX, x.clientY - clientY]; far ||= Math.hypot(...by) > 3; if (far) move(...by); }); for (const what of ['pointerup', 'pointercancel']) on(what, () => { quit.abort(); this.grabbing(false); end(far); });
  }
  /** Changes something for everybody, for somebody who has just pressed a button: if it may not be, they are told why. Gives the change, or null. */
  put(v, why, undoable, only) { return this.space.set(v, why, undoable, only).catch((e) => { this.note(e.message); return null; }); }
  /** Takes back what this person did last, or just that one change, or does it again. */
  async undo({ again = false, change = null } = {}) {
    if (this.looking) return this.refused('You are looking back. Come back to now first.'); try { return await (again ? this.space.redo() : this.space.undo(null, change)); } catch (e) { this.note(e.message); }
  }

  /** What stands in the place of a piece that is not running here: slow to start, or on a phone still to be started, which keeps its place in the column; put to rest, or failing with no earlier version that works.
   * Without it there would be a hole that nobody can explain or do anything about. A card stays the same one until what it says changes, so a press on it always counts. */
  standIns() {
    const want = new Map(), had = (this.cardsFor ??= new Map());
    for (const p of [...this.pieces()].filter((x) => !x.dock).sort((a, b) => a.y - b.y || a.x - b.x).map((x, order) => ({ ...x, order }))) {
      const rests = this.mine.rest?.[p.id] === p.code, runs = this.frames.has(p.id), bad = !runs && this.stale.get(p.id), slow = !runs && this.coming.get(p.id); if (rests) want.set(p.id, [p, 'rests', `${p.name} stopped answering and is at rest.`]);
      else if (bad && bad.code === p.code) want.set(p.id, bad.refused ? [p, 'held', `${this.nameOf(bad.by)} made ${p.name}, and you have not let it run.`] : [p, bad.started ? 'fails' : 'never', `${p.name} does not work here. ${bad.problems[0]?.text ?? 'It did not draw anything.'}`]); else if (slow && !slow.trial && (this.narrow && (slow.later || slow.el.classList.contains('trying')) ? true : !slow.later && Date.now() - slow.made > 1400)) want.set(p.id, [p, 'slow', slow.waiting ? `${p.name} waits for your answer` : `Starting ${p.name}`]);
    }
    for (const [id, c] of had) if (String(want.get(id)?.slice(1)) !== c.says) { c.card.remove(); had.delete(id); }
    for (const f of this.coming.values()) f.el.classList.toggle('stood', want.get(f.id)?.[1] === 'slow');
    for (const [id, [p, why, text]] of want) {
      let c = had.get(id); if (!c) {
        const press = (name, run) => el('button', { textContent: name, onclick: run }), mend = () => this.lacks() || this.build(why === 'rests' ? 'This piece stops answering: something in it goes on for ever. Find it and mend it.' : `This piece does not work. ${this.stale.get(id)?.problems.map((x) => x.text).join(' ') || 'It does not draw anything.'} Mend it.`, id, null, false, false, false, `Mend ${p.name}`);
        had.set(id, (c = { says: String([why, text]), card: why === 'slow' ? el('div', { className: 'making in' }, el('span', { textContent: text })) : el('div', { className: 'making in resting' }, el('div', {}, el('p', { textContent: text }), press({ rests: 'Run it again', held: 'Run it' }[why] ?? 'Try again', () => (why === 'held' ? this.letRun(id) : this.wake(id))), ...(['never', 'held'].includes(why) ? [] : [press('Have it mended', mend)]), ...(this.shapes ? [press('Remove', () => this.remove(id))] : []))) })); this.stage.append(c.card);
      }
      const { x, y, k } = this.cam; c.card.style.cssText = this.narrow ? `order:${p.order}${why === 'slow' ? `;height:${Math.min(p.h, innerHeight * 0.8)}px` : ''}` : `width:${Math.max(p.w, 300)}px;height:${Math.max(p.h, 160)}px;z-index:${10 + clamp(p.z, 0, 700000)};transform:translate(${x + p.x * k}px,${y + p.y * k}px) scale(${k})`;
    }
  }

  // --- the handle over the piece in hand: its name to drag it by, and what can be done with it
  /** While a model writes, this is called many times a second. So whatever can be pressed stays the same element for as long as it says the same: otherwise it would be gone between the press and the letting go. */
  drawHands() {
    for (const f of this.frames.values()) f.el.classList.toggle('aimed', !!this.aim && f.id === this.aim);
    const chips = new Map(); if (!this.glides) for (const [sid, o] of this.others) { const id = o.work ? o.id : o.piece; if (id && this.frames.has(id) && o.by !== this.space.me.pub) chips.set(id, [...(chips.get(id) ?? []), { ...o, sid }]); }
    const clear = (top, h) => !this.narrow || (top >= this.clear[0] && top + h <= this.clear[1]); // on a phone things scroll past under what stands at the top and at the bottom
    const edges = chips.size && !this.narrow ? [...this.frames.values()].filter((f) => EDGES.has(f.dock)).map((f) => f.el.getBoundingClientRect()) : [], under = (r) => edges.some((e) => r.left < e.right && r.left + 90 > e.left && r.bottom < e.bottom && r.bottom + 26 > e.top); // where the bar is, they stand above the piece instead
    this.signs.replaceChildren(...[...chips].map(([id, list]) => { const r = this.frames.get(id).el.getBoundingClientRect(); if (!clear(r.bottom + 5, 20)) return ''; return el('div', { className: 'who', style: under(r) ? `right:${innerWidth - r.right}px;top:${r.top - 25}px` : `left:${r.left}px;top:${r.bottom + 5}px` }, list.map((o) => { const p = this.space.people.get(o.by), c = el('span', { textContent: `${p?.name ?? 'Someone'}${o.work ? ' is changing this' : ''}` }); c.style.setProperty('--c', p?.color ?? 'var(--accent)'); return c; })); }));
    const { boxes } = this, going = new Map(this.narrow ? [] : this.works.filter((w) => w.on && w.box).map((w) => [w.id, w])); for (const [id, b] of boxes) if (!going.has(id)) { b.remove(); boxes.delete(id); }
    for (const [id, { box, state }] of going) { let b = boxes.get(id); if (!b) { boxes.set(id, (b = el('div', { className: 'making' }, el('span')))); this.signs.after(b); } const { x, y, k } = this.cam; b.style.cssText = `left:${x + box.x * k}px;top:${y + box.y * k}px;width:${box.w * k}px;height:${box.h * k}px`; b.firstChild.textContent = state; }
    this.standIns(); if (this.large.id) { this.unhand(); return this.large.draw(); } if (!this.naming && (this.looking || this.glides || this.large.motion)) return this.unhand(); // what is over cannot be changed, and what is on its way has its handles once it is there
    const id = this.naming?.id ?? this.hovered ?? this.focused, f = this.frames.get(id), p = f && this.piece(id); if (!p || p.dock === 'back' || p.dock === 'over') return this.unhand();
    const r = f.el.getBoundingClientRect(), marks = this.marks(p, f); if (!p.dock && !this.naming && !clear(r.top - 33, 27)) return this.unhand(); if (p.dock && !this.hovered && !marks.some((m) => m.className === 'warn') && matchMedia('(hover: hover)').matches) return this.unhand(); // see typing()
    const key = JSON.stringify([id, p.name, p.dock, this.narrow, this.shapes, marks.map((m) => [m.textContent, m.title])]); if (this.handle?.key !== key && !(this.naming && this.handle)) { this.unhand(); this.handle = { key, ...this.handleOf(p, marks) }; this.hand.append(this.handle.tab, this.handle.grip ?? ''); }
    const { tab, grip } = this.handle; if (p.dock) tab.style.cssText = `right:${innerWidth - r.right}px;top:${r.top < 40 ? r.bottom + 5 : r.top - 32}px`;
    else { const w = tab.offsetWidth, at = Math.max(r.left, Math.min(8, r.right - w)), x = r.left < innerWidth - 40 ? Math.min(at, innerWidth - w - 8) : at, under = (this.tops ?? []).filter((t) => t.from < x + w && x < t.to).map((t) => t.end + 5); tab.style.cssText = `left:${x}px;top:${Math.max(4, r.top - 33, ...(this.narrow ? [] : under))}px`; } // where the edge of the tool is out of sight, it stays in sight
    if (grip) grip.style.cssText = `left:${r.right - 15}px;top:${r.bottom - 15}px`;
  }
  unhand() { const { handle: h } = this; if (!h) return; if (this.naming && h.tab.contains(this.naming.i)) this.naming = null; h.tab.remove(); h.grip?.remove(); this.handle = null; }
  /** Whoever presses something here means the tool as it is then, not as it was when this was drawn. */
  handleOf(p, marks) {
    const { id } = p, now = () => this.piece(id), frame = () => this.frames.get(id), tab = el('div', { className: 'tab' }), free = !p.dock && this.shapes;
    const change = el('button', { textContent: 'Change', title: `Say what ${p.name} should do differently`, onclick: () => this.write(now(), tab.getBoundingClientRect()) }), more = el('button', { textContent: '⋯', title: 'More', ariaLabel: `More about ${p.name}`, onclick: () => this.openMenu(now(), more) });
    const name = p.dock ? null : el('span', { className: 'name', textContent: p.name, title: !free ? '' : this.narrow ? 'Double-click to rename.' : 'Drag to move. Double-click to rename.' }), grip = free && !this.narrow ? el('div', { className: 'grip', title: 'Drag to resize' }) : null;
    tab.append(...(name ? [name] : []), ...marks, change, more, ...(p.dock || this.narrow ? [] : [el('button', { className: 'fill', title: 'As large as the screen', ariaLabel: `${p.name}, as large as the screen`, onclick: () => this.large.open(id) })])); if (!free) { if (name) name.style.cursor = 'default'; return { id, tab, grip, name }; } // on a phone that is always there: see doors()
    name.onpointerdown = (e) => {
      if (e.button || this.naming) return; const twice = this.pressed?.id === id && e.timeStamp - this.pressed.at < 500, f = frame(); this.grab(f, { grab: true });
      this.follow(e, (x, y) => this.grab(f, { drag: [x, y] }), (far) => { this.grab(f, { drop: true }); this.pressed = far || twice ? null : { id, at: e.timeStamp }; if (twice && !far) this.rename(id); });
    };
    if (grip) grip.onpointerdown = (e) => { if (e.button) return; const f = frame(), from = now(), { k } = this.cam; this.follow(e, (x, y) => this.size(f, from, from.w + x / k, from.h + y / k), () => this.putDown(f, `Resized ${now()?.name}`)); }; return { id, tab, grip, name };
  }
  /** Its name turns into a field to write another in, right where it stands: in its handle, or in the line over it while it is as large as the screen. */
  rename(id) {
    const p = this.piece(id), large = this.large.id === id; if (!p || p.dock || !this.shapes || this.looking) return; if (!large) { this.focus(id); this.hovered = null; this.drawHands(); } const at = large ? this.large.name : this.handle?.id === id ? this.handle.name : null; if (!at) return;
    const i = el('input', { value: p.name, maxLength: 60, ariaLabel: `Another name for ${p.name}` }), end = (save) => {
      if (this.naming?.i !== i) return;
      this.naming = null; const name = i.value.trim(), was = this.piece(id)?.name; at.textContent = was ?? '';
      if (save && name && name !== p.name.trim() && was && name !== was)
        this.put({ [id]: { name } }, `Renamed ${was} to ${name}`, true, () => !this.looking && !!this.piece(id));
      this.drawHands();
    };
    this.naming = { id, i }; at.replaceChildren(i); i.focus(); i.select(); i.onblur = () => end(true); i.onkeydown = (e) => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') { e.stopPropagation(); end(false); } };
  }
  /** What there is to say about a tool beside its name, each with what can be done about it. Whoever has a version of their own does not see the two that others made at once, and need not choose. */
  marks(p, f) {
    const { id } = p, old = this.stale.get(id), both = p.mine || !this.shapes ? 0 : this.state.others(id, 'code').length, mark = (textContent, title, onclick, className = 'warn') => el('button', { textContent, title, onclick, className }), out = [];
    if (old?.refused) out.push(mark('Newer version', `${this.nameOf(old.by)} changed it, and you have not let that run. Click to run it.`, () => this.letRun(id)));
    else if (old) out.push(mark('Newer version fails here', old.problems[0]?.text ?? 'It did not draw anything.', () => this.build(`The newest version of this piece does not work. ${(this.stale.get(id) ?? old).problems.map((x) => x.text).join(' ')} Mend it.`, id, null, false, false, false, `Mend the newest ${p.name}`)));
    if (both) out.push(mark(`${both + 1} versions`, 'Two people changed this at the same time', () => this.onBoth?.(this.piece(id), this.state.others(id, 'code')))); if (this.coming.get(id)?.ready) out.push(mark('New version: switch now', '', () => { const now = this.frames.get(id); if (now) now.lastInput = now.busy = 0; }));
    if (p.unsaved || this.mine.drafts?.[id]) out.push(mark('Not saved', p.unsaved ? 'Only you see this version. Save it where you wrote it.' : 'You changed its code and have not saved that. Press to go on with it.', () => this.onCode?.(this.piece(id))));
    else if (p.mine) out.push(mark('Yours', 'Only you see this version. Click for more.', (e) => this.openMenu(this.piece(id), e.currentTarget), '')); return out;
  }
  /** Who else has this tool in hand, or is changing it. */
  withIt(id) { return [...this.others.values()].filter((o) => o.by !== this.space.me.pub && (o.work ? o.id : o.piece) === id).map((o) => { const p = this.space.people.get(o.by); return { name: p?.name ?? 'Someone', color: p?.color ?? 'var(--accent)', busy: !!o.work }; }); }
  grabbing(on) { this.root.classList.toggle('grabbing', on); }
  /** Puts something small of the host's own by what was pressed: under it, or over it where there is no room, and whole on the screen always. */
  beside(e, at) {
    e.style.position = 'fixed'; const { offsetWidth: w, offsetHeight: h } = e, under = (at.bottom ?? at.y) + 4, over = (at.top ?? at.y) - h - 4, keep = (v, most) => Math.max(8, Math.min(v, most - 8)) + 'px';
    e.style.left = keep(at.left ?? at.x, innerWidth - w); e.style.top = keep(under + h > innerHeight - 8 && over >= 8 ? over : under, innerHeight - h);
  }
  openMenu(p, by) {
    this.shut?.();
    const { id } = p, r = by.getBoundingClientRect(), menu = this.menu = el('div', { className: 'menu' });
    const out = (e) => { if (!menu.contains(e.target)) shut(); };
    const shut = this.shut = (back = false) => {
      if (this.menu !== menu) return;
      menu.remove(); this.menu = this.shut = null;
      removeEventListener('pointerdown', out, true); removeEventListener('resize', lay);
      if (back && by.isConnected) this.goTo(by);
    };
    const lay = () => this.beside(menu, r);
    const item = (text, run, cls = '') => el('button', { textContent: text, className: cls, onclick: () => {
      shut(); const now = this.piece(id); if (now) run(now);
    } });
    // Replace the list in place. No flyout to run off the edge of a phone.
    const page = (items, focus) => {
      menu.replaceChildren(...items.filter(Boolean)); menu.scrollTop = 0; lay();
      if (focus) { focus.focus({ preventScroll: true }); focus.scrollIntoView({ block: 'nearest' }); }
    };
    const group = (name, ...items) => {
      const back = el('button', { textContent: 'Back', className: 'back', onclick: () => page(main, more) });
      const more = el('button', { textContent: name, className: 'more', onclick: () => page([back, ...items], back) });
      return more;
    };
    const other = !p.dock && this.pieces().some((o) => !o.dock && o.id !== id);
    const also = p.dock ? [] : this.sharing(p), code = item('See its code', (p) => this.onCode?.(p));
    const remove = this.shapes && item('Remove', () => this.remove(id), 'bad');
    const live = this.works.filter((w) => w.on && w.steer && w.piece === id);
    const main = [
      live.length > 0 && item(live.length === 1 ? 'Steer' : 'Steer…', () => {
        if (live.length === 1) this.chat?.steer(live[0].id);
        else this.chat?.to(`_said:${live[0].id}`);
      }),
      ...(p.mine ? [this.shapes && item('Give everyone my version', (p) => this.shareVersion(p)), item('Back to everyone’s version', () => this.wear(id, null))]
        : [item('Change it only for me', (p) => this.write(p, r, null, true))]),
      !p.dock && !this.looking && this.space.member && item('Open on phone', (p) => this.onPhone?.(p)),
      item('Versions', (p) => this.onVersions?.(p)), item('Permissions', (p) => this.onPermissions?.(p)),
      p.dock ? code : group('Code & checks', code,
        !this.looking && this.recordKinds(p).some((k) => k !== 'file' && !k.startsWith('_')) && item('Review records', (p) => this.onReview?.(p)),
        item('Examples', (p) => this.onExamples?.(p)), other && item('Check a connection', (p) => this.onConnection?.(p)),
        also.length > 0 && el('p', { className: 'small', textContent: `Shares its contents with ${listed(also.map((o) => o.name))}` })),
      p.dock ? remove : this.shapes && group('Organize', item('Rename', () => this.rename(id)),
        item(p.mine ? 'Make a copy for everyone' : 'Make a copy', (p) => { this.large.close(); this.onCopy?.(p); }),
        other && item('Combine with…', (p) => { this.large.close(); this.combine(p, r); }), remove),
    ];
    this.cards.append(menu); page(main, by === document.activeElement && main.find(Boolean));
    addEventListener('resize', lay); addEventListener('pointerdown', out, true);
  }
  /** One press brings it back: that, and not whatever this person has done since. */
  async remove(id, only = null) { const p = this.piece(id), also = p ? this.sharing(p) : [], change = p && (await this.put({ [id]: { $gone: true } }, `Removed ${p.name}`, true, only)); if (change) this.note(`Removed ${p.name}.${also.length ? ` What was in it is still in ${listed(also.map((o) => o.name))}.` : ''}`, 'Undo', () => this.undo({ change })); }

  // --- saying what you want
  /** A small box to type in, beside a piece or on the empty canvas. It is the host's own, so it works whatever happens to the bar. */
  write(p, at = null, where = null, just = false, said = '') {
    this.box?.close(); const t = el('textarea', { rows: 2, value: said, placeholder: p ? `What should ${p.name} do differently${just ? ', only for you' : ''}?` : 'What should be here?' }), only = el('input', { type: 'checkbox', checked: just || !!p?.mine || !this.shapes, disabled: !this.shapes }), go = el('button', { className: 'primary', textContent: p ? 'Change it' : 'Make it', onclick: () => {
      const text = t.value.trim(); if (!text) return t.focus(); if (text.length > MOST) { why.textContent = tooLong(text); why.hidden = false; return t.focus(); }
      if (!this.models.ready() && this.ours(this.bar?.code) && !this.keptFor('_piece:bar').draft) { box.close(); return this.nothing('', { text, piece: p?.id ?? null, just: only.checked, typed: true, waits: true }); } // the bar knows how to wait for a model
      if (this.lacks()) return;
      this.chat?.behind(true); box.close(); this.build(text, p?.id ?? null, where, only.checked, true);
    } }), why = el('p', { className: 'small bad', hidden: true });
    const preview = el('button', { className: 'plain preview', title: `See what will be sent · ${this.models.label()}`, ariaLabel: 'See what will be sent', onclick: () => this.chat?.ahead(box, () => ({ text: t.value, piece: p?.id ?? null, just: only.checked })),
      innerHTML: '<svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M1 9Q9 -2 17 9Q9 20 1 9Z"/><circle cx="9" cy="9" r="2.4"/></svg>' });
    const box = el('div', { className: 'card ask' }, el('div', { className: 'draft' }, t, preview), why, el('div', { className: 'row' }, p || (just && this.shapes) ? el('label', { className: 'only', title: 'Only you get this version of the tool. What is in it stays shared.' }, only, 'Only for me') : null, el('button', { textContent: 'Cancel', onclick: () => box.close() }), go)); box.close = () => { box.remove(); if (this.box === box) this.box = null; if (this.chat?.draft?.from === box) this.chat.behind(); }; this.box = box; t.addEventListener('input', () => this.chat?.ahead()); only.addEventListener('change', () => this.chat?.ahead());
    t.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go.click(); } }; this.cards.append(box); if (at) this.beside(box, at); t.focus();
  }
  /** Two tools have a child: a new piece made from both, over the records of both. The two stay as they are. */
  combine(p, r) {
    this.box?.close(); const others = this.pieces().filter((o) => !o.dock && o.id !== p.id), pick = el('select', {}, others.map((o) => el('option', { value: o.id, textContent: o.name }))), t = el('textarea', { rows: 2, placeholder: 'What should the new one do? (May stay empty)' }), box = el('div', { className: 'card ask' }, el('div', { className: 'row' }, el('b', { className: 'grow', textContent: `${p.name} with` }), pick), t, el('div', { className: 'row' }, el('button', { textContent: 'Cancel', onclick: () => box.close() }), el('button', { className: 'primary', textContent: 'Make one of both', onclick: () => { if (this.lacks()) return; const o = this.piece(pick.value); box.close(); if (o) this.build(`Make ONE NEW piece, with a new name of its own, that brings together what ${p.name} and ${o.name} do. It works on the same records as they do, and joins them where that helps. Leave ${p.name} and ${o.name} as they are. ${t.value.trim()}`, null, [p.x + p.w + 24, p.y], false, false, false, `One new tool out of ${p.name} and ${o.name}${t.value.trim() && `: ${t.value.trim()}`}`, { createOnly: true }); } })));
    box.close = () => { box.remove(); if (this.box === box) this.box = null; }; this.box = box; this.cards.append(box); this.beside(box, r); t.focus();
  }
  /** Has a model make or change pieces. Resolves to { ok, says, pieces }. typed: whether the person has written this just now, and not a tool. title: what people read
   * instead, where the words are the program's own and meant for the model. part: this is one of several things that somebody asked for at once (parts.mjs): { id, of, others }. line: when its turn comes. */
  async build(text, target = null, near = null, just = false, typed = false, anyone = false, title = null, { id = null, resume = null, checkPermission = null, freeOnly = false, createOnly = false, part = null, line = null } = {}) {
    just ||= !this.shapes; const all = String(text), piece = target ? this.piece(target) : null, asked = { text: all, title: title ?? briefly(all), piece: piece?.id ?? null, name: piece?.name ?? null, just, typed };
    if (all.length > MOST) return this.nothing(tooLong(all), asked);
    if (this.looking) return this.nothing('You are looking back, and nothing can be made there. Come back to now first.', asked); if (target && !piece) return this.nothing('The tool this was for is no longer here.', asked);
    if (piece && (this.coming.get(target)?.waiting || this.stale.get(target)?.refused)) return this.nothing(`There is a version of ${piece.name} that you have not let run. Run it first, then it can be changed.`, asked);
    const recent = resume ? this.piece(resume.recent) : part ? null : !piece && this.recent?.at > Date.now() - 900_000 ? this.piece(this.recent.id) : null, stop = new AbortController(), w = { id: id ?? shortId(6), ...asked, state: 'Thinking', words: 0, says: '', model: this.models.label(), on: true, at: resume ? this.mine.asked[id].at : Date.now(), stop, ...(part && { of: part.id, n: part.n, part }) };
    this.addWork(w); if (typed) this.chat?.behind(true); if (part) this.works.find((x) => x.id === part.id)?.parts?.push(w); let last = 0; const show = (more, now = false) => { const { state } = w; Object.assign(w, more); if (now || Date.now() - last > 90) { last = Date.now(); this.tellAll('work'); this.tellThinking(); this.drawHands(); this.chat?.live(); } if (w.on && w.state !== state) this.tellOthers(); };
    // What came of it goes into the chat, in the same change as the tool. What is only for this person, or came to nothing, is told to nobody else, and is kept in this browser.
    const open = !just && this.space.may('set', { '_said:x': 1 }), say = (says, made = []) => ({ text: w.title, says: String(says).slice(0, 4000), ...(w.by && { model: String(w.by).slice(0, 60) }), took: Date.now() - w.at, made, ...(w.of && { of: w.of, n: w.n }) }), tells = (says, made) => (open ? { [`_said:${w.id}`]: say(says, made) } : null);
    const keep = (ok, says, made) => { if (!typed && !title && !w.of && !made?.length) return; this.remember(w.id, { ...say(says, made), ...(w.why === 'claude' && { why: w.why }), ...(typed && w.text !== w.title && { whole: w.text }), piece: w.piece, at: w.at, ok, just }); };
    const end = !id && (typed || title) ? this.begun(w) : null;
    // Stop belongs to the request (or its parent). Steering interrupts just
    // one attempt, without releasing a slot, changing audience or losing its ID.
    let attempt, revision = 0, update;
    const cancel = () => attempt?.abort();
    stop.signal.addEventListener('abort', cancel, { once: true });
    const committing = () => {
      if (w.committing) return;
      // After the final queued guard, Stop can no longer prevent publication.
      w.committing = true; w.steer = null;
      stop.signal.removeEventListener('abort', cancel);
      this.chat?.soon(); this.tellAll('work'); this.drawHands();
    };
    if (typed && !checkPermission && !anyone && !createOnly) w.steer = (words) => {
      if (!w.on || !w.steer || stop.signal.aborted || this.gone || this.looking) throw Error('This request can no longer be steered.');
      const note = words.trim(); if (!note) throw Error('What should change?');
      const text = `${w.text}\n\nUpdate: ${note}`;
      if (text.length > MOST) throw Error(tooLong(text));
      const heading = part && w.name ? `${w.name}: ` : '';
      w.text = text; w.title = briefly(heading + text); update = note; revision++;
      const saved = this.mine.asked?.[w.id];
      if (saved?.on) {
        this.mine.asked[w.id] = { ...saved, text: w.title, whole: w.text };
        this.saveNow().catch(() => {});
      }
      cancel();
      show({ words: 0, box: null, by: null, localStatus: null, state: attempt ? 'Updating' : w.state }, true);
      this.chat?.soon(); this.tellOthers();
    };
    const trail = await this.trails.begin(w.id, () => show({}), resume?.step.round ?? 0); w.trail = trail; show({}, true); this.tellOthers(); let turns = false;
    try {
      stop.signal.throwIfAborted();
      if (line) {
        const wait = line.turn(); if (!wait) turns = true; else { show({ state: 'Waits its turn' }, true); await Promise.race([wait.then(() => { if (stop.signal.aborted) line.over(); else turns = true; }), new Promise((ok) => stop.signal.addEventListener('abort', ok, { once: true }))]); }
        stop.signal.throwIfAborted();
      }
      // A receipt can restore an answer, not a tool's permission or an
      // audience restriction. Leave those requests as drafts on reload.
      const sessionId = typed && !checkPermission && !anyone ? w.id : null;
      let done, parts;
      for (;;) {
        stop.signal.throwIfAborted();
        if (this.gone) throw Error(interrupted);
        const started = revision;
        attempt = new AbortController();
        if (revision) {
          resume?.retire(); resume = null;
          if (target && (!this.piece(target) || this.coming.get(target)?.waiting || this.stale.get(target)?.refused))
            throw Error('This tool is no longer available to change.');
          if (this.looking || (!just && !this.shapes)) throw Error('The canvas is no longer open for this change.');
          trail.round = 0;
          trail.add('tell', 'Updated request', update);
        }
        try {
          const { signal } = attempt;
          done = await make(this, { text: w.text, words: w.title, target: piece, recent, near, just, anyone, signal, show, tells, sessionId, resume, checkPermission, freeOnly, createOnly, trail, part, committing });
          if (revision !== started) continue;
          parts = null;
          if (done.parts) {
            const no = tooMany(done.parts.length); if (no) throw Error(no);
            parts = targets(this, w, done.parts);
          }
          // Tool changes commit inside make(). Plain replies and split plans
          // have their own write, still cancellable up to the same boundary.
          if (open && done.ok && !done.pieces.length && !done.kept) {
            const sent = await this.space.set(tells(done.whole, []), w.title, false, async () => {
              await checkPermission?.();
              if (signal.aborted || this.gone) return false;
              committing();
              return true;
            }).catch((e) => { if (e.interrupted) throw e; return null; });
            signal.throwIfAborted();
            if (this.gone) throw Error(interrupted);
            if (!sent) keep(true, done.whole);
          } else if (!open || !done.ok) keep(done.ok, done.whole ?? done.says, done.made);
          committing();
          if (done.thinking != null) this.chat?.think(done.thinking);
          break;
        } catch (e) {
          if (revision === started) throw e;
        }
      }
      if (parts) {
        stop.signal.throwIfAborted();
        w.committing = false; // The plan is published; its unfinished children are still cancellable.
        show({ room: null, box: null, words: 0 }, true);
        const all = await apart(this, w, parts, (p, of, line) => this.build(p.piece ? p.what : p.line, p.piece?.id ?? null, null, just, typed, anyone, p.line, { checkPermission, freeOnly, part: of, line }));
        if (this.gone) return { ok: false, says: interrupted, pieces: [] };
        const { pieces } = all, away = this.went > w.at ? pieces.find((id) => !this.inView(id)) ?? null : null; if (!away && pieces.length) this.lookAt(pieces.at(-1), all.made.some((m) => m.new));
        Object.assign(w, { on: false, ok: all.ok, says: all.says, state: all.outcome, why: all.why, made: pieces, away, box: null, took: Date.now() - w.at }); return { ok: all.ok, says: all.says, pieces };
      }
      if (done.pieces.length) this.recent = { id: done.pieces.at(-1), at: Date.now() };
      Object.assign(w, { on: false, ok: done.ok, says: done.says, state: done.outcome ?? (done.ok ? 'Done' : 'Not done'), made: done.pieces, away: done.away ?? null, box: null, took: Date.now() - w.at });
      return { ok: done.ok, says: done.says, pieces: done.pieces, made: done.made };
    }
    catch (e) {
      committing();
      if (!this.gone && !stop.signal.aborted) await new Promise((r) => setTimeout(r, Date.now() - (this.offAt ?? 0) < 1000 ? 3000 : 400)); // Firefox and Safari cut the line to the model before they say that the page goes. Then what is written down stays for the next one (see pickUp)
      if (this.gone) return { ok: false, says: interrupted, pieces: [] };
      const quit = stop.signal.aborted; Object.assign(w, { on: false, ok: false, box: null, state: quit ? 'Stopped' : 'Not done', says: quit ? 'Stopped.' : String(e?.message ?? e), why: quit ? null : e?.why ?? null, ...(w.parts && { made: w.parts.flatMap((x) => x.made ?? []) }) }); if (!w.parts) keep(false, w.says); return { ok: false, says: w.says, pieces: [], why: w.why }; }
    finally { stop.signal.removeEventListener('abort', cancel); if (turns) line.over(); trail.rest(); if (!this.gone) { this.trails.keep(w.id); forgetTurn(this, w.id); end?.(); } show({}, true); if (!w.ok && !w.made?.length && !w.of) this.spare(w); this.tellOthers(); if (piece && this.large.id === piece.id) this.large.done(w); }
  }
  /** What the tabs of this browser call something that only one of them is to do. No such name may begin with a dash, and one address in sixty-four does. */
  turnOf(id) { return `canvas:${this.space.address}:${id}`; }
  /** A request is written down before anything is done about it, for the page may go away at any time: somebody closes it, or a phone needs the room. Gives back what strikes it out again. */
  begun({ id, text, title, piece, just, typed, at, part = null }) {
    (this.mine.asked ??= {})[id] = { text: title, ...(text !== title && typed && { whole: text }), piece, just, typed, at, on: true, ...(part && { of: part.id, n: part.n, part }) }; this.saveNow().catch(() => {}); const free = hold(this.turnOf(id));
    return async () => { if (this.mine.asked?.[id]?.on) delete this.mine.asked[id]; try { await this.saveNow(); } catch { /* then it stands there once more */ } free(); }; // another tab, which has waited for this, reads there what came of it
  }
  /** What came of a request that nobody else is told of. The newest are kept, and of a few the whole text. One that is still going on is none of these yet. */
  remember(id, what) { const all = (this.mine.asked ??= {}); all[id] = what; const ids = Object.keys(all).filter((id) => !all[id].on).sort((a, b) => all[b].at - all[a].at); for (const id of ids.slice(OWN)) delete all[id]; for (const id of ids.slice(5, OWN)) delete all[id].whole; this.saveMine(); this.chat?.soon(); /* it may have been over before the chat ever saw it begin */ }
  /** One more for the list of what is going on, and of what was a moment ago. */
  addWork(w) { const whole = w.of ? this.works.findIndex((x) => x.id === w.of) : -1; this.works.splice(whole + 1, 0, w); /* a part stands after the request it belongs to, and the first is still what was asked for last */ this.works = this.works.filter((x, i) => i < 30 || x.on); }
  /** Only the original tab has a turn receipt. Another tab that was waiting on
   * its lock must give it time to reload and take the lock again. */
  pickUp() {
    for (const [id, x] of Object.entries(this.mine.asked ?? {})) if (x.on) this.recover(id);
  }
  recover(id, waited = false) {
    whenFree(this.turnOf(id), async () => {
      await this.saveNow(); const { on, typed, part = null, ...x } = this.mine.asked?.[id] ?? {};
      if (!on || this.forgotten || this.gone) return;
      const saved = typed ? receipt(this, id) : null;
      if (this.space.state.records.has(`_said:${id}`)) {
        saved?.retire(); forgetTurn(this, id); delete this.mine.asked[id]; return this.saveNow();
      }
      if (!saved && !waited) { setTimeout(() => this.recover(id, true), 3000); return; }
      await this.settled();
      if (this.gone || this.forgotten) return;
      const p = this.piece(x.piece), text = x.whole ?? x.text;
      if (saved && (!x.piece || p) && !this.looking && (x.just || this.shapes) && !this.stale.get(x.piece)?.refused) {
        try { await this.build(text, x.piece, saved.spot, x.just, true, false, part ? x.text : null, { id, resume: saved, part }); }
        finally { saved.retire(); }
        if (this.gone) return;
        if (this.mine.asked[id]?.on) delete this.mine.asked[id];
        return this.saveNow();
      }
      saved?.retire(); forgetTurn(this, id); this.remember(id, { ...x, says: interrupted, ok: false, made: [] });
      await this.saveNow(); this.chat?.soon();
      for (let i = 0; i < 150 && !this.bar?.feeds.has('work'); i++) await new Promise((r) => setTimeout(r, 100));
      if (!part) this.failed(interrupted, { text, title: x.text, piece: p?.id ?? null, name: p?.name ?? null, just: x.just, typed }, id);
    }).catch((e) => { if (!this.gone) this.note(`Could not recover the request: ${e.message}`); });
  }
  /** Whether the bar can hold words until they are asked again. Ours keeps with them which tool they are for, and whom. One that somebody has made of it may lose that when the page is loaded again, and then what was to
   * be for one person alone would go to everyone. Such words it does not get back: they are in the chat, and this offers them. */
  fits({ piece, just }) { return !(just || this.piece(piece)?.dock) || this.ours(this.bar?.code); }
  spare(x) { if (x.typed && !x.waits && !this.fits(x)) this.note('Nothing came of it. What you wrote is still there.', 'Show it', () => this.begin(x.text, x.piece, x.just), 15_000); }
  /** Point without replacing a pending draft or submitting anything. */
  refer(id, tool = null) {
    if (this.looking || !this.row(id) || (tool && !this.piece(tool))) return this.note('That selection is no longer here.');
    if (this.box) return this.note('Finish the open request first.');
    const p = this.piece(tool), just = !!p?.mine || !this.shapes;
    const ref = /^[\p{L}\p{N}_-]+:[\p{L}\p{N}_-]+(?:[.:][\p{L}\p{N}_-]+)*$/u.test(id) ? id : JSON.stringify(id);
    this.write(p, null, null, just, `For ${ref}, `);
  }
  /** Puts words that were used before into the bar, for the same tool as then, and for the same people. A bar that somebody has made of it may not know what that is, and then there is a small box for them. */
  begin(text, piece = null, just = false) {
    const f = this.bar, p = this.piece(piece); if (!f || !this.ours(f.code)) return this.write(p, null, null, just, text);
    f.give(); f.post({ feed: ['work', { ...this.feedOf('work'), put: { text, piece: p?.id ?? null, mine: just } }] });
  }
  /** There is no model for it, and one is chosen first. What was pressed is still there, to be pressed again. */
  lacks() { if (this.models.ready()) return false; this.panel('model'); return true; }
  /** Nothing comes of it, for now or at all. The bar says why, and what they wrote stands in it again. */
  nothing(says, asked) {
    const { text, title = briefly(text), piece, just, typed } = asked, id = shortId(6); this.large.close(); if (says && typed && text.length <= MOST && !(this.ours(this.bar?.code) && !this.keptFor('_piece:bar').draft)) this.remember(id, { text: title, ...(text !== title && { whole: text }), piece, just, at: Date.now(), ok: false, says, made: [] }); // there is no room for it in the bar: it is in the chat then
    return this.failed(says, asked, id);
  }
  failed(says, asked, id = shortId(6)) { this.addWork({ id, name: null, state: 'Not done', words: 0, says, model: '', on: false, ok: false, at: Date.now(), ...asked }); this.tellAll('work'); this.spare(asked); return { ok: false, says, pieces: [] }; }
  stopWork(id, frame) { for (const w of this.works) if (canStop(w) && (!id || w.id === id) && (!w.job || !frame || frame === w.frame || (frame === this.bar && this.ours(frame.code)))) w.stop.abort(); }

  // --- what a piece may ask for
  wrongWrite(v) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return 'space.set needs fields.';
    for (const [id, fields] of Object.entries(v)) { if (!id || id.length > 200 || !/^[^\s:]{1,60}(:[^\n]*)?$/.test(id)) return `"${id.slice(0, 40)}" cannot be a record's id: use "kind:name".`; if (ownKind(kindOf(id))) return `"${kindOf(id)}" begins with _, as the canvas's own kinds do. Leave the _ out.`; if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) return 'A record needs fields.'; }
    const text = JSON.stringify(v); return text.length > 2_000_000 ? 'That is too much for one change (2 MB at most).' : trim(v, text, true) ? TOO_DEEP : null;
  }
  /** Which version a saved choice describes, for the Permissions panel.
   * A personal version's fingerprint may not be known until its first request. */
  versionLabel(id, revision) {
    const f = this.frames.get(id);
    if (!f || typeof revision !== 'string') return 'a saved version';
    const { change } = this.whose(f);
    if (change === 'mine' || change?.startsWith('mine+')) {
      if (!f.personalRevision && revision.startsWith(change + ':')) return 'a personal version';
      if (f.personalRevision === revision) return 'this version';
    } else if (change === revision) return 'this version';
    return 'another version';
  }
  /** Permissions follow the code that runs and asks, even if the shared version has changed. */
  async allow(frame, power, ask) {
    const { by, change } = this.whose(frame), own = this.space.isMe(by), stock = !frame.lent && this.ours(frame.code);
    if (stock && ['layout', 'remove', 'style', 'build', 'model', 'thinking'].includes(power)) return {};
    // Drafts and private edits have no shared revision ID. Don't let every
    // future version of them inherit a single grant for the string “mine”.
    let revision = change;
    if (change === 'mine' || change?.startsWith('mine+')) {
      frame.revision ??= sha256(toBytes(JSON.stringify([frame.code, frame.libs, frame.pins]))).then(b64);
      revision = `${change}:${await frame.revision}`;
      frame.personalRevision = revision;
    }
    return permission(this, frame, power, ask, { change: revision, own, by, source: change });
  }
  /** Asks the person, in the host's own card. With the frame it is about, if there is one: when that goes, so does the question. It takes the keyboard from nobody who is in a tool or in a field, and
   * never puts a yes under anybody's fingers: Escape leads to it from anywhere, and once more says no. Whoever has answered is back where they were. */
  ask({ title, text = '', yes = 'Allow', no = 'Not now', who = null, frame = null, choices = false, signal = null }) {
    return new Promise((ok) => {
      const from = this.where, more = who ? `This piece was last changed by ${who}.` : '';
      const group = choices && (this.cards.querySelector('.questions') ?? el('div', { className: 'questions', role: 'group', ariaLabel: 'Tool permissions' }));
      const end = (v) => {
        signal?.removeEventListener('abort', card.no);
        const inside = card.contains(document.activeElement);
        frame?.questions?.delete(card); card.remove();
        if (group && !group.childElementCount) group.remove();
        if (inside && from?.isConnected) this.goTo(from);
        ok(v);
      };
      const card = el('div', { className: 'card asks', role: 'alertdialog', ariaLabel: title, tabIndex: -1 }, el('b', { textContent: title }), text && el('p', { textContent: text }), more && el('p', { className: 'small', textContent: more }), el('div', { className: 'row' }, el('button', { textContent: no, onclick: () => end(false) }), choices && el('button', { textContent: 'Block', onclick: () => end('block') }), choices && el('button', { textContent: 'Allow once', onclick: () => end('once') }), el('button', { className: 'primary', textContent: yes, title: choices ? 'Remember for this version of the tool' : yes, onclick: () => end(true) }))); card.no = () => end(false);
      if (signal?.aborted) return ok(false);
      signal?.addEventListener('abort', card.no);
      if (frame) (frame.questions ??= new Set()).add(card);
      if (choices) card.lastChild.before(el('p', { className: 'small', textContent: 'Allow or Block remembers this choice for this tool. Change it in Permissions.' }));
      if (group) {
        group.append(card);
        if (!group.isConnected) this.cards.append(group);
        if (!group.contains(document.activeElement)) group.scrollTop = group.scrollHeight;
      } else this.cards.append(card);
      this.voice.textContent = [title, text, more, 'Press Escape to answer.'].filter(Boolean).join(' '); if (!group?.contains?.(document.activeElement) && !/^(IFRAME|INPUT|TEXTAREA|SELECT)$/.test(from?.tagName) && !from?.isContentEditable) card.focus({ preventScroll: true });
    });
  }
  note(text, act = null, run = null, ms = 7000) { const n = el('div', { className: 'card note' }, el('span', { textContent: text }), act && el('button', { textContent: act, onclick: () => { n.remove(); run(); } })); this.cards.append(n); this.voice.textContent = text; setTimeout(() => n.remove(), ms); return n; }

  // --- typing in a text that others may be typing in at the same moment
  textOf(id, f) { const v = this.state.value(id, f); return typeof v === 'string' ? v : ''; }
  untypeFor(frame, id, f, again) { if (!this.looking) this.space[again ? 'redo' : 'undo'](`${id}|${f}`).catch((e) => this.note(e.message)); }
  /** Tells the others where this person is in a text. A place is said as the letter it is beside, so it holds while they type. `text`: what this person has that is not saved yet. */
  caretFor(frame, id = null, f = null, from = 0, to = 0, text = null) {
    if (!this.company() && !this.pointed) return; const has = typeof id === 'string' && typeof f === 'string' && Number.isInteger(to) && !this.looking; if (!has && this.pointed && this.pointed !== frame) return; this.pointed = has ? frame : null;
    const now = has && this.textOf(id, f), at = has && (typeof text === 'string' && text !== now ? weave(text, text, now, [to]).places[0] : to); this.space.say('caret', has ? { id, f, at: this.space.state.text(id, f).anchor(at, -1) } : null).catch(() => {});
  }
  tellCarets(key) {
    const [id, f] = key.split('\n'), t = this.space.state.text(id, f), marks = [...this.carets].filter(([, c]) => c.key === key && this.space.inside(c.by)).map(([sid, c]) => ({ sid, to: t.position(c.at), name: this.nameOf(this.space.self(c.by)), color: this.space.people.get(this.space.self(c.by))?.color ?? 'var(--accent)' }));
    for (const x of this.running()) if (x.kinds.has(kindOf(id))) x.post({ marks: [id, f, marks] });
  }
  sayFor(f, topic, data) { const now = Date.now(); f.said = (f.said ?? []).filter((t) => now - t < 1000); if (f.trial || f.said.length > 60 || typeof topic !== 'string' || JSON.stringify(data ?? null).length > 60_000) return; f.said.push(now); this.space.say('p', { topic: topic.slice(0, 80), data: data ?? null }).catch(() => {}); }
  hearAll(topic, data, by = null) { const p = by && this.space.people.get(by), from = p ? { name: p.name, color: p.color, id: this.space.self(by) } : null; for (const f of this.frames.values()) f.post({ said: [topic, data, from] }); }
  // --- files
  /** A file somebody dropped or pasted, or a piece made. */
  async keepFile(file, name = file.name, only = null) { const slow = file.size > 8_000_000 ? this.note(`Adding ${name}…`, null, null, 600_000) : null; try { return await this.space.files.add(file, { name, only }); } finally { slow?.remove(); } }
  async addFor(f, file, name) {
    if (!(file instanceof Blob)) throw Error('Give it a File or a Blob.');
    const approval = Date.now() - f.lastInput > 15_000 ? await this.allow(f, 'files', { title: `Let “${f.name}” keep files here?`, text: `It wants to add “${name.slice(0, 80)}” to this canvas by itself.` }) : {};
    return this.keepFile(file, name, approval.check);
  }
  /** Onto this computer, where the browser puts what is saved. Only when somebody has just pressed something. */
  async saveFor(f, id) { if (Date.now() - f.lastInput < 5000) await this.saveFile(id); }
  async saveFile(id) { const slow = setTimeout(() => this.note('Fetching that file…'), 1500), file = await this.space.files.open(id).finally(() => clearTimeout(slow)), a = el('a', { href: URL.createObjectURL(new Blob([file], { type: 'application/octet-stream' })), download: file.name.replace(/[\\/:*?"<>|]/g, '-') || 'file' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); }
  fromPiece(frame, [x, y]) { return this.screen(frame, num(x, 0), num(y, 0)); }
  /** Files dropped on the canvas: a few pictures, sounds or films lie where they were dropped; any others are in the Files tool. */
  async take(files, on = null, intoFiles = false) {
    const list = [...files].slice(0, 300); if (!list.length || this.looking) return; if (!this.space.may('set', { 'file:x': 1 })) return this.refused('You can look at this canvas, but not add to it.');
    let lie = 0, rest = 0; const start = on && !this.narrow ? this.world(...on) : null;
    for (const file of list) try {
      const id = await this.keepFile(file), kind = /^(image|video|audio)\//.exec(file.type)?.[1]; if (intoFiles) continue; if (!kind || list.length > 6 || !this.shapes) { rest++; continue; }
      const [w, h] = await extent(file, kind), name = file.name.replace(/\.\w+$/, '').slice(0, 40) || 'Picture', at = start ? [Math.round(start[0] - w / 2 + lie * 28), Math.round(start[1] - h / 2 + lie * 28)] : this.spot(w, h), safe = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`); lie++;
      await this.space.set({ ['_piece:' + shortId()]: { name, code: `${this.kit.picture}${{ image: `<img data-file="${id}" alt="${safe(name)}" data-grab>`, video: `<video data-file="${id}" controls playsinline></video>`, audio: `<p data-grab>${safe(name)}</p><audio data-file="${id}" controls></audio>` }[kind]}`, x: at[0], y: at[1], w, h } }, `Added ${name}`);
    } catch (e) { this.note(e.message); }
    if (!rest) return; const tool = this.pieces().find((p) => /space\.watch\(\s*['"]file['"]/.test(p.code)); if (tool) return this.show(tool.id); if (!this.shapes) return;
    const id = '_piece:' + shortId(), [x, y] = this.spot(this.kit.files.w, this.kit.files.h, start), { name, code, w, h } = this.kit.files; await this.space.set({ [id]: { name, code, x, y, w, h } }, 'Added Files'); this.show(id);
  }
  /** A plan of this person's answers what they ask themselves. Where others are too, one of them may have set a tool off: then another model answers it, and if there is none the
   * person is asked, each time. True: leave the plan out. */
  async alone(f) {
    if (Date.now() - f.lastInput < 30_000 || ![...this.space.people.values()].some((p) => p.role !== 'out' && !p.machine && !p.agent && !this.space.isMe(p.pub))) return false;
    // Even if no plan is listed yet, one can arrive in another tab before the handoff.
    const line = this.models.line(); if (!line.length || line.some((r) => !r.only)) return true;
    const asked = (this.askingFor ??= new Map()), key = f.id + '|now';
    if (f.dead || asked.has(key)) throw Error('This was not allowed.');
    const answer = this.ask({ frame: f, title: `Let “${f.name}” use your plan now?`, text: `You pressed nothing in it just now. Something that somebody else did may have set it off, and ${this.models.label()} is for you alone.`, yes: 'This once' });
    asked.set(key, answer);
    try { if (!await answer || f.dead) throw Error('This was not allowed.'); }
    finally { asked.delete(key); }
    return false;
  }
  async askFor(f, prompt, { json }, onText) {
    const freeOnly = !this.ours(f.code) && this.models.free();
    const allowed = await this.allow(f, 'model', { title: `Let “${f.name}” use your model?`, text: `It wants to ask ${this.models.label()} something. It can include canvas data in the request.` });
    const anyone = await this.alone(f);
    if (f.dead || this.gone) throw Error('The tool closed.');
    if ((f.asks = (f.asks ?? 0) + 1) > 3) { f.asks--; throw Error('Too many questions at once: wait for an answer first.'); }
    try {
      // Unlike a build, a tool's own calls have no recipient after the frame closes.
      const { signal } = f.modelCalls ??= new AbortController();
      const answer = await this.models.think({ system: json ? 'Answer with JSON only.' : '', messages: [{ role: 'user', content: prompt.slice(0, 200_000) }], signal, anyone, freeOnly, checkPermission: allowed.check, onText });
      return answer.text;
    } catch (e) { if (e.why) this.onRefused?.(e); throw e; }
    finally { f.asks--; }
  }
  async runFor(f, command) {
    if (!this.linux) throw Error('No Linux here. It runs in the extension.');
    const approval = await this.allow(f, 'run', { title: `Let “${f.name}” run commands?`, text: `They run in a sealed Linux inside your browser, not on your computer itself. First: ${command.slice(0, 160)}` });
    return this.linux(command, f.id, approval.check);
  }
  async fetchFor(f, url, o) {
    const u = new URL(url); if (!/^https?:$/.test(u.protocol)) throw Error('Only web addresses can be fetched.');
    if (u.origin === globalThis.location?.origin) throw Error('That is the address of the canvas itself, which is not for tools.'); const near = isNear(u.hostname), method = String(o.method ?? 'GET').toUpperCase();
    const read = readsSite(o);
    const pinned = () => this.mine.examples?.[f.id]?.map((x) => x.url).filter(Boolean) ?? [];
    const differs = (urls) => urls.length && (!read || method !== 'GET' || !urls.includes(url));
    if (differs(pinned())) {
      await this.refreshRules();
      if (differs(pinned())) throw Error('The method or address differs from the saved example. Check the exact source and filters under Examples.');
    }
    const sources = pinned();
    // Choose a transport before asking. Never replay a failed request through
    // the other one. Models and library downloads don't use this capability.
    const native = (at) => this.toolFetch && desktopSite(at);
    const direct = native(u);
    const prepare = (at) => toolRequest({ url: at.href.split('#')[0], method, headers: o.headers, body: o.body });
    const request = direct && prepare(u);
    const may = (at, desktop = native(at)) => {
      const power = (read ? 'site:' : 'send:') + at.origin;
      if (desktop) return this.allow(f, 'desktop:' + power, {
        title: `Let “${f.name}” ${read ? 'read from' : 'send to'} ${at.host} using Vici Desktop?`,
        text: `${method} ${at.origin} · ${read ? 'The site gets the address and query.' : 'The tool can send headers and canvas data.'} Vici contacts the site directly from this computer, without browser cookies. Browser access rules don’t apply.${at.protocol === 'http:' ? ' This connection isn’t encrypted.' : ''}`,
      });
      return this.allow(f, power, {
        title: `Let “${f.name}” use ${at.host}?`,
        text: `${isNear(at.hostname) ? 'This is a device on your own network. ' : ''}${read ? 'Read from' : 'Send to'} ${at.origin} (${method}). Even a read sends the address and query.`,
      });
    };
    const allowed = await may(u);
    let alternate, redirected, r;
    const check = async () => {
      await allowed.check();
      alternate?.check?.();
      redirected?.check.inNotes(this.mine);
      const urls = pinned();
      if (differs(urls) || (urls.length && (redirected || r?.redirected))) throw Error('The saved source changed. Check Examples and retry.');
    };
    await check();
    const get = read && method === 'GET', retry = get && f.failedReads?.get(u.href), attempt = retry?.attempt;
    if (get && !this.web && (f.sample || this.mine.sources)) alternate = await sourceFor(this, f, u, allowed, may);
    if (alternate?.to) await check();
    const expected = alternate?.to ?? u, desktop = native(expected);
    // Only explicitly approved, unpinned browser reads can follow redirects.
    const along = !desktop && !alternate && read && !allowed.automatic && !sources.length && !pinned().length;
    // A tool that closes or changes version has no recipient for a reply,
    // whether it came through desktop, a browser or an extension retry.
    const { signal } = f.toolRequests ??= new AbortController();
    const options = { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal };
    let body, failure, release;
    try {
      if (alternate?.response) r = alternate.response;
      else if (desktop) {
        release = await desktopSlot(this, read, signal);
        // A grant, saved example or alternate source can change while waiting.
        await check();
        signal.throwIfAborted();
        r = await this.toolFetch(alternate ? prepare(expected) : request, signal);
      }
      else if (alternate) r = await fetch(expected.href, { ...options, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
      else {
        const init = { ...options, method, headers: o.headers, body: o.body, redirect: along ? 'follow' : 'manual' };
        r = this.web ? await this.web(u.href, init, { read, check }) : await fetch(u.href, init);
      }

      if (r.type === 'opaqueredirect' || (!along && (r.redirected || (r.url && r.url !== expected.href)))) throw Error(`${u.host} sends this on to another address, and what a tool sends goes only where it was meant for. Ask for that address itself.`);
      const to = r.url ? new URL(r.url) : expected;
      if (to.origin !== expected.origin) {
        if (isNear(to.hostname) && !near) throw Error(`${u.host} sent this on to a device on your own network. The tool was not told what that said.`);
        await check();
        redirected = await may(to, false);
        await check();
      }
      body = await whole(r, TOOL_BYTES, method === 'HEAD');
    } catch (e) {
      if (r?.body && !r.body.locked) r.body.cancel().catch(() => {});
      failure = e;
    } finally { release?.(); }
    // Even a failure discloses information about the site. Check both
    // origins after the body finishes, before reporting it or saving a query.
    try {
      await check();
      if (failure) {
        if (r || !get || this.web || (!desktop && !alternate && !(failure instanceof TypeError))) throw failure;
        failedRead(this, f, u, allowed, expected.host);
        if (alternate) throw Error(`Could not read the alternate source ${expected.host}. Check Permissions. No other source was tried.`);
        if (desktop) throw failure;
        throw Error(`Browser read failed for ${u.host}. Check the connection, address and browser access (CORS).${desktopSite(u) ? ' For a direct read, open this canvas in an updated Vici Desktop window.' : ''}`);
      }
    } catch (e) {
      // A send may have succeeded even if its reply was lost or discarded.
      if (!read) throw Error(`${e.message} Check whether the site received it before sending again.`);
      throw e.message === 'it is too large' ? Error('That is too large to load.') : e;
    }
    // An older in-flight read must not clear a newer failure, even when
    // identical code let a newer revision reuse the very same frame.
    if (retry && r.ok && (!alternate || alternate.to) && retry.attempt === attempt && f.failedReads?.get(u.href) === retry) f.failedReads.delete(u.href);
    return { status: r.status, headers: Object.fromEntries(r.headers), body: body.buffer };
  }
  /** A tool that asks for the whole screen gets it here, with the way back in sight, once somebody has pressed something in it. */
  largeFor(f, on) { if (!on) { if (this.large.id === f.id) this.large.close(); return true; } if (Date.now() - f.lastInput > 5000) throw Error('Somebody has to press a button for that.'); this.large.open(f.id); if (this.large.id !== f.id) throw Error('Not now.'); return true; }
  openFor(f, url) { let u; try { u = new URL(url); } catch { return; } if (/^https?:$/.test(u.protocol) && Date.now() - f.lastInput < 5000) this.ask({ title: `Open ${u.host}?`, text: u.href.slice(0, 200), yes: 'Open' }).then((ok) => { if (ok) window.open(u.href, '_blank', 'noopener,noreferrer'); }); }
  /** On the way to a page that leads back here with a model. It may be there before this page is gone, and what waits for one would be begun here, and lost. Whoever stays after all goes on here. */
  goes() { if (this.models.ready()) return; this.going = true; setTimeout(() => { this.going = false; this.tellAll('work'); }, 10_000); }
  /** once: what was asked for by pressing a button earlier, and goes on by itself now. Two tabs may have waited for the same: one of them does it. */
  async buildFor(f, text, target, just = false, once = null) {
    if (this.work && text.trimStart().startsWith('@')) return this.work.request(f, text.trim());
    const freeOnly = !this.ours(f.code) && this.models.free();
    const allowed = await this.allow(f, 'build', { title: `Let “${f.name}” change the canvas?`, text: `It can ask your model (${this.models.label()}) to make and change tools. This can send canvas data to the model.` });
    const typed = f.id === '_piece:bar', stock = typed && this.ours(f.code);
    const anyone = !stock && await this.alone(f);
    const about = typeof target === 'string' && target.startsWith('_piece:') ? target : null;
    const start = (id) => this.build(text, about, null, just, typed, anyone, null, { id, freeOnly, checkPermission: allowed.check });
    if (once === null) return start();
    const none = { ok: true, says: '', pieces: [] };
    if (!stock && !(await isFirst(this.turnOf(once)))) return none;
    // The frame in this tab can still be waiting after another tab took the
    // request back. Check the words, target and audience in the same write
    // that takes it. A stale tab must not clear another person's new draft.
    let claimed = false;
    await this.saveNow((notes) => {
      const did = (notes.once ??= {}); if (did[once]) return;
      if (stock) {
        const bar = notes.kept?.[f.id], wanted = bar?.wanted;
        if (wanted?.at !== once || bar.draft?.trim() !== text || (wanted.what?.piece ?? null) !== about || !!wanted.what?.mine !== just) return;
        notes.kept[f.id] = { ...bar, draft: '', about: null, wanted: null };
      }
      claimed = did[once] = true;
      for (const k of Object.keys(did).sort((a, b) => a - b).slice(0, -20)) delete did[k];
    });
    if (stock) f.post({ kept: this.keptFor(f.id) });
    if (!claimed || this.gone || f.dead) return stock ? { ...none, missed: true } : none;
    const id = shortId(6), end = typed ? this.begun({ id, text, title: briefly(text), piece: about, just, typed, at: Date.now() }) : this.saveMine();
    const starts = () => target !== f.id && !this.frames.has(target) && this.coming.has(target) && !this.coming.get(target).waiting; for (let i = 0; i < 250 && starts(); i++) await new Promise((r) => setTimeout(r, 60)); // somebody is just back from signing in, and the tool they meant is not there yet
    return start(id).finally(() => { if (!this.gone) end?.(); });
  }
  async placeFor(f, id, where) {
    // While a window changes, what lies in a frame can measure nothing. A tool that took that for its size would never be drawn again, and so never measure anything else.
    const p = this.piece(id); if (!p || where === null || typeof where !== 'object') return; const size = (k) => k === 'w' || k === 'h', at = Object.fromEntries(['x', 'y', 'w', 'h'].filter((k) => Number.isFinite(where[k]) && (!size(k) || where[k] >= 1)).map((k) => [k, Math.round(size(k) ? Math.min(where[k], 3000) : where[k])]));
    if (id === f.id && p.dock) { f.want = { w: at.w ?? f.want?.w, h: at.h ?? f.want?.h }; return this.layAll(); } // its own room at the edge of this screen is nobody else's business
    if (f.trial || this.looking || (id === f.id && this.large.id === id)) return; /* as large as the screen it is for one person only: that is not its size on the canvas */
    const approval = id === f.id ? {} : await this.allow(f, 'layout', { title: `Let “${f.name}” move other pieces?` });
    if (Object.keys(at).some((k) => at[k] !== p[k])) await this.space.set({ [id]: at }, `${f.name} moved ${p.name}`, true, async () => {
      await approval.check?.();
      // A normal set revives a removed record. Moving a tool must not.
      return !this.looking && !!this.piece(id);
    });
  }
  async closeFor(f, id) {
    const approval = id === f.id ? {} : await this.allow(f, 'remove', { title: `Let “${f.name}” remove other pieces?` });
    await this.remove(id, approval.check);
  }
  async styleFor(f, tokens) {
    const approval = await this.allow(f, 'style', { title: `Let “${f.name}” change how the canvas looks?` });
    await this.style(tokens, approval.check);
  }
  style(tokens, only = null) { const ok = Object.fromEntries(Object.entries(tokens ?? {}).filter(([, v]) => v === null || typeof v === 'string')); return Object.keys(ok).length ? this.space.set({ '_theme:main': ok }, 'Changed the look', true, only) : null; }
  async renameFor(f, name) { if (!f.trial && name.trim()) await this.space.set({ [f.id]: { name: name.trim().slice(0, 60) } }, `Renamed ${f.name}`, true, () => !this.looking && !f.dead && !!this.piece(f.id)); }
  meFor() { const p = this.space.people.get(this.space.me.pub); return { name: p?.name ?? this.space.me.name, color: p?.color ?? this.space.me.color ?? null, role: this.space.role, id: this.space.self(this.space.me.pub), sid: this.space.sid }; }
  keptFor(id) { return this.mine.kept[id] ?? {}; }
  /** `v`: what is different. Another version of the same tool may be starting just now, and does not know of it (see bring). */
  keepFor(id, v, from = null) {
    const was = this.mine.kept[id], now = addKept(was, v), box = now.$box ?? {}; for (const k of Object.keys(box)) if (box[k] === null) delete box[k]; const text = JSON.stringify(now); if (text.length >= 500_000 || text === JSON.stringify(was)) return;
    this.mine.kept[id] = now;
    if (id === '_piece:bar') this.chat?.ahead();
    if (id === '_piece:bar' && (now.wanted || was?.wanted)) this.saveNow().catch(() => this.saveMine());
    else this.saveMine();
    for (const f of this.running()) if (f.id === id && f !== from) f.behind = true;
  }
  /** Where the browser cannot seal a page completely, code that someone else wrote waits for a yes. Until then, and after a no, what ran before stays where it is. */
  async mayRun(f) {
    if (this.contained === null) this.contained = f.contained;
    if (f.contained || f.trial || f.poke) return true; for (const { url } of findLibraries(f.code)) { const l = await this.shelved(f, url); if (l?.by) f.lent = this.lent(f, l); }
    const { by, change } = this.whose(f); if (!by || this.space.isMe(by) || this.ours(f.code)) return true;
    await this.refreshRules(); if (f.dead) return false;
    const grant = this.mine.grants[f.id]?.all;
    if (grant?.change === change) return true;
    f.waiting = true; this.startSoon();
    const ok = await this.ask({ frame: f, title: `Run “${f.name}”?`, text: `${this.nameOf(by)} made it. This browser cannot fully seal pieces the way Chrome can, so run only what you trust.`, yes: 'Run it' });
    f.waiting = false; this.drawHands();
    if (ok && !f.dead) {
      try { await this.changeGrant(f.id, 'all', grant, { change }); return !f.dead; }
      catch (e) { this.note(e.message); }
    }
    f.refused = true; f.show(null); return false;
  }

  // --- what pieces are told
  feedOf(what) {
    if (what === 'people') { return this.space.everyone().filter((p) => !p.device).map((p) => ({ id: this.space.self(p.pub), name: p.name, color: p.color, role: p.role, me: this.space.isMe(p.pub) && !p.machine, here: p.there, machine: p.machine, agent: !!p.agent, owner: p.machine && p.owner ? this.nameOf(p.owner) : null })); } // someone's laptop and phone are one person
    if (what === 'pieces') return this.pieces().map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y, w: p.w, h: p.h, dock: p.dock, align: p.dock ? p.align : null, by: this.nameOf(p.$by), mine: p.mine, focused: p.id === (p.dock ? this.focused : this.aim), fails: this.stale.has(p.id) }));
    if (what === 'camera') return { ...this.cam, w: innerWidth, h: innerHeight };
    if (what === 'theme') return this.theme; if (what === 'chat') return this.chat?.told() ?? [];
    if (what === 'work') return { model: this.models.label(), schemaOnly: !!this.models.schemaOnly, ready: this.models.ready() && !this.going, chat: !!this.chat?.open, ...(this.models.ready() && !this.going ? { could: null } : { could: this.models.localOnly || this.models.chosen ? null : this.loans?.could ?? null, lack: this.models.lacking(), ended: this.planEnded?.() ?? false, tools: (this.shapes && this.onTools?.()) || [] }), list: this.works.filter((x) => !x.of || !this.works.some((o) => o.id === x.of && o.parts)).filter((x, i) => i < 12 || x.on).map(this.workOf, this) };
    return null;
  }
  /** What a tool hears of one request of this person. */
  workOf(w) {
    const { id, text, title = text, piece, name, state, words, says, on, ok, took, model, made, away, just, typed, waits, why, of, parts, steer } = w;
    return { id, ...(on && !canStop(w) && { committing: true }), ...(steer && { steer: true }), text: typed && !on && !ok ? text : title, piece: piece ?? null, name, state, words, says, on, ok: ok ?? null, took: took ?? null, model, made: made ?? [], away: away ?? null, why: why ?? null, mine: !!just, lost: !!typed && !on && !ok && !made?.length && !of && this.fits({ piece, just }), waits: !!waits, ...(parts && { parts: parts.map(this.workOf, this) }) }; // lost: nothing came of what they wrote, and it goes back into the bar
  }
  /** How this person's own requests are being worked out, for a tool that shows it in its own way. What they asked only for themselves is left out, as in the chat, because a tool can write down what it is told
   * where others see it. One that is only being tried out gets an example. */
  thinkingOf(f) {
    if (f.trial) return [{ id: 'example', text: 'Make a timer', on: true, state: 'Writing Timer', steps: [{ do: 'read', name: 'your words', text: 'Make a timer', on: false, ok: null }, { do: 'think', name: '', text: 'They want to see how much time is left.', on: false, ok: null }, { do: 'try', name: 'one thing goes wrong', text: 'It drew nothing.', on: false, ok: false }, { do: 'write', name: 'Timer, 12 lines', text: '<h2>Timer</h2>', on: true, ok: null }] }];
    return this.works.filter((w) => !w.just && w.trail).slice(0, 12).reverse().map((w) => ({ id: w.id, of: w.of ?? null, text: w.title, on: w.on, state: w.state, steps: w.trail.steps.map((s) => ({ do: s.do, name: s.name, text: s.text.slice(-6000), at: s.at, took: s.took ?? null, on: !!s.on, ok: s.ok ?? null })) }));
  }
  async thinkingFor(f, activity) {
    if (f.trial) return f.post({ feed: ['thinking', this.thinkingOf(f), activity.id] });
    const approval = await this.allow(f, 'thinking', { signal: activity.cancel.signal, title: `Let “${f.name}” see how your models work?`, text: 'It sees your requests, model thoughts and answers, including future updates while this tool is open. Private requests are left out.' });
    if (f.dead || f.activity !== activity) return;
    f.thinking = approval;
    await this.sendThinking(f);
  }
  tellThinking() { this.thinkingSoon ??= setTimeout(() => { this.thinkingSoon = null; this.tellThinkingNow(); }, 150); } // there can be a lot of it, and several write at the same time
  async sendThinking(f) {
    const approval = f.thinking;
    try { await approval.check?.(); } catch {
      if (f.thinking === approval) { f.thinking = null; f.post({ feed: ['thinking', [], f.activity.id] }); }
      return;
    }
    if (!f.dead && f.thinking === approval) f.post({ feed: ['thinking', this.thinkingOf(f), f.activity.id] });
  }
  tellThinkingNow() { for (const f of this.running()) if (f.thinking && !f.trial) void this.sendThinking(f); }
  tellAll(what, v) {
    // Shared changes and private previews both change what a check would run.
    if (what === 'pieces') this.space.tell('pieces');
    for (const f of this.running()) if (f.feeds.has(what)) f.sendFeed(what, v ??= this.feedOf(what));
  }
  trouble(f, p) { if (!f.trial && !f.poke) { console.warn(`[${f.name}]`, p.text, p.line ?? ''); if (this.written.has(f.id)) this.onDraft?.(f.id, p); } }

  /** Whether a library is what its name says. It is kept under the fingerprint of its text, and anybody here may write in it. */
  async genuine(l) { const all = (this.proved ??= new Map()), was = all.get(l.id); if (was && was.text === l.text) return was.ok; const ok = typeof l.text === 'string' && l.id === '_lib:' + b64(await sha256(toBytes(l.text))); all.set(l.id, { text: l.text, ok }); return ok; }
  /** What the canvas keeps under the address of a library, for the code in this frame: { text, hash, by }. Which text it is the author of the tool has noted. Where they have not, as in all tools from before, it is one that
   * they kept themselves; or else somebody else's, and then `by` says whose: that person has a hand in what runs here. */
  async shelved(f, url) {
    const pin = f.libs?.[url];
    if (typeof pin === 'string') {
      const id = '_lib:' + pin, l = this.state.get(id);
      if (l && await this.genuine(l)) return { text: l.text, hash: pin, by: null };
      const local = !this.looking && f.from.change === 'mine' && this.mine.lens[f.id]?.texts?.[id];
      if (!local || !await this.genuine({ ...local, id })) return null;
      const copy = { url, text: local.text, hash: pin, by: null };
      (f.brought ??= []).push(copy);
      return copy;
    }
    let other = null; for (const l of this.state.list('_lib')) if (l.url === url && (await this.genuine(l))) { const { by } = this.state.records.get(l.id).fields.get('url')[0].e, own = by === f.from.by || (this.space.isMe(by) && this.space.isMe(f.from.by)), it = { text: l.text, hash: l.id.slice(5), by: own ? null : by }; if (own) return it; other ??= it; }
    return other;
  }
  lent(f, l) { return f.lent?.hash.includes(l.hash.slice(0, 12)) ? f.lent : { by: f.lent?.by ?? l.by, hash: [f.lent?.hash, l.hash.slice(0, 12)].filter(Boolean).join('+') }; }
  /** Puts a piece's libraries into it. They come from the shared history, so a piece works offline and long after the site it came from is gone. For what is being made here right now they come from that site itself, if it
   * can be reached: whoever saves the tool answers for all of it. */
  async dressed(f) {
    const text = new Map(), problems = [];
    for (const { url, kind } of findLibraries(f.code)) {
      if (kind === 'module') { problems.push('Use a classic script, not a module.'); continue; }
      let at;
      try { at = new URL(url); } catch { problems.push(`Invalid address for a library: ${url}`); continue; }
      if (kind === 'style' && !LIBRARIES.has(at.hostname)) { text.set(url, ''); continue; }
      const kept = await this.shelved(f, url), pin = f.libs?.[url]; let l = kept && !(kept.by && f.from.change === 'mine') ? kept : null;
      if (!l) try { const now = await this.library(url); if (typeof pin === 'string' && pin !== now.hash) throw Error('it is no longer the one this tool was made with'); (f.brought ??= []).push(now); l = { ...now, by: null }; } catch (e) { l = kept; if (!l) problems.push(`The library ${url} could not be loaded: ${e.message}`); }
      if (!l) continue; text.set(url, l.text); if (l.by) f.lent = this.lent(f, l); else f.pins[url] = l.hash;
    }
    const { code, back } = putIn(guardPage(f.code), text); f.back = back; return { code, problems };
  }
  async library(url) {
    const u = new URL(url); if (!LIBRARIES.has(u.hostname)) throw Error('Libraries come from cdn.jsdelivr.net, unpkg.com or cdnjs.cloudflare.com.'); u.protocol = 'https:';
    this.shelf ??= new Map(); if (!this.shelf.has(url)) this.shelf.set(url, (async () => { const r = await (this.web ?? fetch)(u.href, { credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw Error(`the site answered ${r.status}`); const text = new TextDecoder().decode(await whole(r, LIBRARY)); return { url, text, hash: b64(await sha256(toBytes(text))) }; })().catch((e) => { this.shelf.delete(url); throw e; })); return this.shelf.get(url);
  }

  // --- looking back
  /** Shows the canvas as it was after the first `n` changes: the pieces of then, with the data of then. Null comes back to now. */
  look(n, order = this.space.history.order()) {
    const was = this.looking; if (n === null && !was) return; this.large.close(); this.looking = n === null || n >= order.length ? null : { n, last: order[n - 1]?.id, state: this.space.history.past(n, order), openedAt: was?.openedAt ?? this.space.history.log.size }; this.root.classList.toggle('past', !!this.looking);
    if (this.looking && !was) this.putAside(); this.dress(); this.refresh(); for (const f of this.running()) f.whole(); if (was && !this.looking) this.giveBack(); this.tellAll('people'); this.onWhen?.();
  }
  /** Makes then into now, as a new change: nothing in between is lost. `only` limits it to one kind, such as the pieces. */
  async bringBack(n, only = null, confirm = false) {
    const looking = this.looking, heads = JSON.stringify(this.space.history.heads);
    const then = this.looking?.n === n ? this.looking.state : this.space.history.past(n), now = this.space.state, v = {}; // what was seen, even when older changes have come in since
    for (const id of new Set([...then.records.keys(), ...now.records.keys()])) {
      if (only && !only.includes(kindOf(id))) continue;
      const a = then.records.get(id), b = now.records.get(id), d = {};
      if (!a) {
        if (b.fields.get('$gone')?.[0].v !== true) d.$gone = true;
      } else for (const f of new Set([...a.fields.keys(), ...b.fields.keys()])) {
        const x = then.value(id, f) ?? (f === '$gone' ? false : null), y = now.value(id, f) ?? (f === '$gone' ? false : null);
        if (JSON.stringify(x) !== JSON.stringify(y)) d[f] = x;
      }
      if (a && kindOf(id) === '_piece') {
        // A change to the library alone still needs a new code revision.
        const pins = this.pins(id, then);
        if ('code' in d || !samePins(pins, this.pins(id, now))) {
          d.code = then.value(id, 'code') ?? null;
          if (pins || 'libs' in d) d.libs = pins;
        }
      }
      if (Object.keys(d).length) v[id] = d;
    }
    const ids = Object.keys(v);
    if (confirm && ids.length) {
      const removed = ids.filter((id) => v[id].$gone === true && !now.removed(id));
      const arrivals = this.space.history.log.size - looking.openedAt;
      const text = `${ids.length} records will change. ${removed.length} will disappear, including ${removed.filter((id) => kindOf(id) === 'file').length} files. ${arrivals} changes arrived since you started looking back. You can undo this.`;
      if (!await this.ask({ title: 'Restore the whole canvas?', text, yes: 'Restore everything', no: 'Cancel' })) return 0;
    }
    if (ids.length) {
      const done = await this.put(v, 'Brought back an earlier canvas', true, () => {
        if (looking !== this.looking || heads !== JSON.stringify(this.space.history.heads)) throw Error('The canvas changed. Check the restore again.');
        return true;
      });
      if (!done) return 0;
    }
    if (looking === this.looking) this.look(null);
    return ids.length;
  }
}
