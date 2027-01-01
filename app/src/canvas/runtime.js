// Lives inside every sealed frame. It becomes the piece it is given, and gives it `space` (the shared data, the people, the
// models, the machines) and `piece` (itself). The frame has no other way out, so everything here is asked of the host.
import { liveInputs } from './streams.mjs';
import { weave } from '../core/text.mjs'; import { engine } from './engine.js'; import { takeAlong } from './around.mjs'; import { placed } from './loops.mjs'; import FACES from 'font-faces';
(() => {
  'use strict';
  const up = parent, W = window, D = document, clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x))), late = setTimeout.bind(W), later_ = queueMicrotask.bind(W), picture_ = requestAnimationFrame.bind(W), clock = performance.now.bind(performance);
  let post = null, bundle = null, seq = 0, info = null, notes = 0; const send = (m) => { if (bundle) parcel(); post(m); };
  // The tool runs in this same page, and is not ours: it may put something else in place of whatever a page has. So what tells us that a person did something is taken now, as the browser made it, and is
  // believed only where the browser says that it did not come from a script.
  const read = (K, name) => Function.prototype.call.bind(Object.getOwnPropertyDescriptor(K.prototype, name).get), dataOf = read(MessageEvent, 'data'), keyOf = read(KeyboardEvent, 'key'), ctrlOf = read(KeyboardEvent, 'ctrlKey'), metaOf = read(KeyboardEvent, 'metaKey'), shiftOf = read(KeyboardEvent, 'shiftKey');
  const touched = navigator.userActivation, isActive = touched && read(UserActivation, 'isActive'), active = () => !touched || isActive(touched); // somebody has pressed something in here, a few seconds ago at most
  const calls = new Map(), kinds = new Map(), watchers = new Map(), pending = new Map(), ears = new Map(), told = new Map();
  /** Asked before each round of a loop (see loops.mjs). One that has gone on for seconds without a pause will not end. Word of a pause must not
   * queue behind the messages and timers that are due already, or many short pieces of work would pass for one that never ends. Safari has only a queue of that kind, so each message and each timer says it too (see hear, and manners). */
  let began = 0, rounds = 0, hushed = null; const hush = (e) => { hushed = { e, at: clock() }; return e; }, { scheduler } = W, // `hushed`: see speakUp
     ended = () => { began = 0; }, atPause = scheduler?.postTask ? () => scheduler.postTask(ended, { priority: 'user-blocking' }) : () => late(ended, 0);
  const go = () => { if (++rounds & 127) return true; const now = clock(); if (!began) { began = now; atPause(); } else if (now - began > (info?.trial ? 1500 : 5000)) { began = 0; throw hush(Error('A loop here never ends: it went on for seconds without a pause, so it was stopped.')); } return true; };
  /** Whether this browser holds the page to its connection list: then nothing can leave it, whatever it tries. (The check is Wasm Spindle's.) */
  const contained = (() => { try { const p = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:9' }] }), held = p.getConfiguration().iceServers.length === 0; p.close(); return held; } catch { return typeof RTCPeerConnection === 'undefined'; } })();
  const lasts = (what, args) => /^(ask|run|build|hand|file|close|style|rename|use)$/.test(what) || (what === 'fetch' && !/^(get|head)$/i.test(args[1]?.method ?? 'get')); // it costs something, or changes something: to do it twice is not the same as once
  const call = (what, args, onPart) => new Promise((ok, no) => { const id = ++seq; if (lasts(what, args)) chose(true); calls.set(id, { ok, no, onPart }); send({ do: what, id, args }); });
  const kindOf = (id) => { const s = String(id), i = s.indexOf(':'); return i < 0 ? s : s.slice(0, i); };

  // --- the shared records, kept here too so that reading them needs no waiting
  const loading = new Set();
  const shelf = (kind) => { if (!kinds.has(kind)) { kinds.set(kind, new Map()); loading.add(kind); send({ do: 'need', args: [kind] }); } return kinds.get(kind); };
  const look = (id) => { const r = shelf(kindOf(id)).get(String(id)); return r ? { ...r } : null; };
  const list = (kind) => { const rows = [...shelf(String(kind)).values()].map((r) => ({ ...r })).sort((a, b) => a.$n - b.$n || (a.id < b.id ? -1 : 1)); return info?.trial && rows.length ? marked(kind, rows) : rows; };
  /** While a piece is new: a list that is read as if it were one record is said, because the piece would only show nothing, and nobody would know why. */
  const marked = (kind, rows) => { for (const f of new Set(rows.flatMap(Object.keys))) if (!(f in rows)) Object.defineProperty(rows, f, { configurable: true, get() { trouble(Error(`space.watch('${kind}') and space.list('${kind}') give a list of records, but the code reads .${f} from the list itself. For one record use its id, as in space.watch('${rows[0].id}', record => ...), or go through the list.`)); }, set(value) { Object.defineProperty(rows, f, { value, writable: true, configurable: true, enumerable: true }); } }); return rows; };
  const changes = new Map();
  const tellChanges = (kind, ids) => {
    const listeners = changes.get(kind);
    if (listeners) for (const run of [...listeners]) if (listeners.has(run)) after(() => run(ids.slice()));
  };
  let stirred = new Set(), changed = new Set(), within = false, wrote = false, echoes = 0, loops = false;
  /** Runs what a piece does after a change. When that changes records again, and again, it would go on without end, here or back and forth between two people. */
  const after = (run) => { const was = within; within = true; wrote = false; safely(run); within = was; if (wrote && ++echoes === 1) late(() => { echoes = 0; }, 1500); };
  // When a tool hears of what has changed. Most draw themselves anew then, and there are moments when somebody would lose what they are in the middle of:
  // - Many scripts take several keys for one letter, and most phones a whole word. If the field is drawn anew in the middle of that, the letter falls apart: “に” and “ほ” are never “日本”. So the tool hears of it when the letter is there, or after a few
  //   seconds without a key. `loses`: which fields of this tool are drawn anew while somebody writes in them. One that is left alone need not wait.
  // - An open list of choices, a calendar or the like closes when its field is drawn anew. While somebody chooses there (`picked`), it waits too, but not for ever: no browser says that they have closed it again without choosing.
  // - Whoever leaves a field is on the way to something else, a button or the next field. Many a tool saves what was typed at just that moment. It hears of that once they have arrived, or the button would be gone from under the mouse.
  const loses = new Map(), feeds = new Set(); let composed = 0, waits = null, picked = null;
  const midLetter = () => !!composing?.isConnected && D.activeElement === composing && clock() - composed < 5000 && loses.get(sign(composing)) !== false, busy_ = () => midLetter() || (!!picked?.e.isConnected && clock() < picked.until);
  const leaves = () => { const { type, target: e } = W.event ?? {}; return /^(change|blur|focusout)$/.test(type) && e !== W && (e.isContentEditable || (isText(e) && e.tagName !== 'SELECT')); };
  const tellOf = () => {
    if (busy_()) { waits ??= late(() => { waits = null; tellOf(); }, 250); return; } const now = stirred, fed = [...feeds]; stirred = new Set(); feeds.clear();
    if (changed.size) {
      const ids = changed, batches = new Map(); changed = new Set();
      for (const id of ids) {
        const kind = kindOf(id);
        if (!changes.has(kind)) continue;
        if (!batches.has(kind)) batches.set(kind, []);
        batches.get(kind).push(id);
      }
      for (const [kind, ids] of batches) tellChanges(kind, ids);
    }
    for (const key of now) for (const run of watchers.get(key) ?? []) after(run); for (const f of fed) tellFeed(f); lookOut();
  };
  const stir = (id, record = true) => {
    if (!stirred.size) { if (leaves()) late(tellOf, 0); else later_(tellOf); }
    const kind = kindOf(id);
    // A record can have just the kind as its ID. Do not mix it up with
    // the notification to watchers of the whole kind.
    if (record && changes.has(kind) && !loading.has(kind)) changed.add(id);
    stirred.add(id).add(kind);
  }, tellFeed = (f) => { if (busy_()) { feeds.add(f); return tellOf(); } for (const run of f.runs) safely(() => run(clone(f.now))); lookOut(); };
  function lay(id, r) { const s = shelf(kindOf(id)), old = s.get(id); for (const f of new Set([...Object.keys(old ?? {}), ...Object.keys(r ?? {})])) if (typeof (old?.[f] ?? r?.[f]) === 'string' && old?.[f] !== r?.[f]) aged(id, f, old?.[f]); if (r) s.set(id, r); else { s.delete(id); if (old) for (const b of [...texts.values()]) if (b.id === id) orphan(b); } stir(id); }
  function change(v, made = false, from = {}) {
    if (!made) for (const [id, fields] of Object.entries(v)) if (tooLate(id, fields)) delete v[id]; if (!Object.keys(v).length) return;
    if (within) { if (loops || echoes > 6) { if (!loops) { loops = true; trouble(Error('It changes records inside space.watch, which runs it again, over and over. Change records only when a person does something.')); } return; } wrote = true; }
    if (held_ > 1) hauls = true; const n = ++seq, at = Date.now(), shared = new Map(); if (/^(input|change)$/.test(W.event?.type) && W.event.target === desk?.a) { wroteAt = clock(); if (begins && W.event.type === 'input') hints = true; }
    const kept_ = drafts.get(/^(input|change|blur|focusout)$/.test(W.event?.type) ? W.event.target : echo ? typedIn : null); if (kept_) { kept_.put = clock(); kept_.as = Object.entries(v).flatMap(([id, fields]) => Object.entries(fields).filter(([, x]) => x === +kept_.now.replace(',', '.')).map(([f, x]) => [id, f, x])); } // it has made something of what they have written there, be it a day or an amount; `as`: where it has saved the very number they wrote
    for (const [id, fields] of Object.entries(v)) for (const [f, x] of Object.entries(fields)) { const now = !made && typeof x === 'string' && f[0] !== '$' ? typed(id, f, x, (was, text) => { (from[id] ??= {})[f] = was; fields[f] = text; }) : null; if (now !== null) shared.set(id + '.' + f, now); }
    const { type: why_, target: from_ } = W.event ?? {}; if (drafts.size && (why_ === 'submit' || (/^key/.test(why_) && W.event.key === 'Enter' && isWritten(from_)))) for (const e of [...drafts.keys()]) if (e === from_ || (why_ === 'submit' && e.form === from_)) { drafts.delete(e); spent.set(e, e.value); }
    if (unsaved.size || drafts.size) { // what is saved is no draft any more. What was added to a list by itself, while somebody types, still stands in its field, but must not be added again
      const said = new Set(words_(v).map((x) => x.trim())); for (const e of unsaved.keys()) if ([e.innerText, e.textContent, e.innerHTML].some((t) => said.has(t.trim()))) unsaved.delete(e);
      const sums = numbers_(v), sent = []; const news = Object.entries(v).flatMap(([id, fields]) => words_(Object.fromEntries(Object.entries(fields).filter(([f, x]) => shelf(kindOf(id)).get(id)?.[f] !== x)))); for (const [e, d] of drafts) {
        const x = d.now.trim(), alone = byItself(W.event?.type, e); if (!x || !isWritten(e) || texts.has(e) || !(said.has(x) || (!alone && ((x.length > 1 && news.some((y) => y.includes(x))) || sums.includes(+x.replace(',', '.')))))) continue; if (!made || !alone) drafts.delete(e); else d.told = true;
        if (!alone) { spent.set(e, e.value); sent.push(e); } // they have pressed Enter, or a button, and it is done: the tool may draw the field empty now
      }
      for (const box of new Set(sent.map(sentWith))) if (box) for (const [e, d] of [...drafts]) if (box.contains(e) && isWritten(e) && !texts.has(e) && /^[\d\s.,:+%-]+$/.test(d.now)) { drafts.delete(e); spent.set(e, e.value); } // hours are saved as minutes, and an amount in cents
    }
    chose(Object.keys(v).some((id) => !shelf(kindOf(id)).has(id))); for (const [id, fields] of Object.entries(v)) {
      const now = shelf(kindOf(id)).get(id), wait = pending.get(id) ?? new Map(); pending.set(id, wait);
      for (const f of Object.keys(fields)) if (!shared.has(id + '.' + f)) wait.set(f, n); if (!wait.size) pending.delete(id);
      if (fields.$gone) lay(id, null);
      else { const next = { $by: info.me.name, $at: at, $n: 1e15 + n, ...now, id, $edited: at }; for (const [f, x] of Object.entries(fields)) if (f[0] !== '$') { if (x === null) delete next[f]; else next[f] = shared.get(id + '.' + f) ?? x; } lay(id, next); }
    }
    if (shared.size) { v = Object.fromEntries(Object.entries(v).map(([id, fields]) => [id, Object.fromEntries(Object.entries(fields).filter(([f]) => !shared.has(id + '.' + f)))]).filter(([, fields]) => Object.keys(fields).length)); if (!Object.keys(v).length) return; }
    gather(n, v, from);
  }
  // What a piece writes in one go, in however many lines, goes to the canvas in one go. So it is one change there, and one step to take back.
  const parcel = () => { if (!bundle) return; const { n, v, from, watching } = bundle; bundle = null; post({ do: 'set', id: n, args: Object.keys(from).length ? [v, from] : [v], watching }); };
  function gather(n, v, from) {
    if (!Object.keys(v).every((id) => id.length <= 200 && /^[^\s:_][^\s:]{0,59}(:[^\n]*)?$/.test(id))) { parcel(); return post({ do: 'set', id: n, args: [v] }); } // the canvas will not have this one, and says why: nothing else must be turned away with it
    // What is put there to begin with and what is made of it are two changes. As one, of two people who begin at the same moment the one would lose not only the beginning, which is the same, but also what they did.
    if (bundle && Object.entries(v).some(([id, fields]) => Object.entries(fields).some(([f, x]) => f[0] !== '$' && Object.hasOwn(bundle.v[id] ?? {}, f) && bundle.v[id][f] !== x))) parcel();
    const size = JSON.stringify(v).length; if (bundle && bundle.size + size > 1e6) parcel(); if (!bundle) { bundle = { v: {}, from: {}, size: 0 }; later_(parcel); } bundle.n = n; bundle.size += size;
    // The callback may be over by the time the batch leaves this frame.
    if (within) bundle.watching = true;
    for (const [id, fields] of Object.entries(v)) {
      const was = bundle.v[id]; for (const f of Object.keys(fields)) { const x = from[id]?.[f]; if (x === undefined) delete bundle.from[id]?.[f]; else if (!was || !(f in was)) (bundle.from[id] ??= {})[f] = x; }
      bundle.v[id] = { ...was, ...fields, ...(was?.$gone === true && !('$gone' in fields) && { $gone: false }) }; // taken away and written again: it is there
    }
  }
  const fieldsOf = (x) => { const o = {}; for (const [f, v] of Object.entries(clone(x) ?? {})) if (f !== 'id' && f[0] !== '$') o[f] = v; return o; };

  // --- a redraw must not take the cursor out of someone's hands while they type
  const pathTo = (el) => { const out = []; for (let e = el; e && e !== D.body; e = e.parentElement) { const id = e.getAttribute('id'), r = e.dataset?.record; if (id) { out.push('#' + id); break; } if (r) { out.push('@' + r); break; } out.push([...(e.parentElement?.children ?? [])].indexOf(e)); } return out; };
  const at = (path) => { let e = D.body; for (const p of [...path].reverse()) { if (typeof p === 'number') e = e?.children[p]; else e = p[0] === '#' ? D.getElementById(p.slice(1)) : D.querySelector(`[data-record="${CSS.escape(p.slice(1))}"]`); if (!e) return null; } return e; };
  const scrolled = new Set();
  // Words typed and not sent yet outlive a redraw too, also when the person is busy in another piece by then: unless the piece itself changed the field, or now shows something else there.
  const drafts = new Map(), before = new WeakMap(), spent = new WeakMap(), isText = (e) => e?.matches?.('textarea, select, input:not([type=checkbox], [type=radio], [type=file], [type=button], [type=submit], [type=reset], [type=image])');
  /** Whether the number they wrote has been saved and is not there any more, for somebody has changed it since, or taken it back. Then what the tool shows is right, also when it is the very number that stood there before they wrote. */
  const movedOn = (e, x) => x?.put >= letters.get(e) && !!x.as?.some(([id, f, n]) => shelf(kindOf(id)).get(id)?.[f] !== n);
  /** Whether somebody writes in it, and does not only choose something: a list, a slider, a day. */
  const isWritten = (e) => e.isContentEditable || e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && /^(text|search|email|url|tel|number)$/.test(e.type));
  /** Something has come of what somebody has just chosen or typed: a record was changed or, if it is `made`, there is a new one, or a model was asked. A choice is done then, and no draft any more: the next version must not
   * do it again, over what others have done since. Words stay in their field, but the next version does not hear of them as if they were typed once more. */
  const chose = (made) => { const { type, target } = W.event ?? {}, d = /^(input|change)$/.test(type) && drafts.get(target); came(type, target); if (!d) return; if (!isWritten(target)) drafts.delete(target); else if (type === 'change') d.chosen = false; else if (made) d.told = true; };
  /** What somebody has ticked, and when. As long as nothing has come of it, since the button that sends it has not been pressed yet, the next version goes on with it. */
  const ticked = new Map(), isTick = (e) => !!e?.matches?.('input:is([type=checkbox], [type=radio])'); let did = { e: null, at: -1e9 };
  /** Something was changed. Did a tick do that by itself, or has what was ticked been sent? Many a tool does so only a moment after the button was pressed. */
  const came = (type, target) => {
    const e = target?.closest?.('label')?.control ?? target, put = /^(input|change)$/.test(type), press = /^(click|submit|key|pointer|mouse|touch)/.test(type); if (isTick(e) && (put || press)) { ticked.delete(e); did = { e, at: clock() }; }
    else if (press) ticked.clear(); else if (!put && !isTick(pressed.el) && !isText(pressed.el)) for (const [x, { at }] of ticked) if (at < pressed.at) ticked.delete(x);
  };
  /** Puts something into a field the way a person does. React and others watch what a script puts there, and take it for their own. */
  const own_ = [W.HTMLInputElement, W.HTMLTextAreaElement, W.HTMLSelectElement].map((K) => [K, Object.getOwnPropertyDescriptor(K.prototype, 'value').set]), put_ = (e, v) => own_.find(([K]) => e instanceof K)[1].call(e, v);
  // Fields of free text (contenteditable), and what stood in them before somebody wrote there. What the tool has saved is no draft any more.
  const unsaved = new Map(), flat = (x) => x.replace(/\s+/g, ' ').trim(), words_ = (x) => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(words_) : []), numbers_ = (x) => (typeof x === 'number' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(numbers_) : []);
  /** What is sent together with this field: its form, or what is around it as far as there is only one button. */
  const sentWith = (e) => { if (e.form) return e.form; for (let x = e.parentElement; x; x = x.parentElement) { const n = x.querySelectorAll('button, input:is([type=button], [type=submit], [type=image]), [role=button]').length; if (n) return n === 1 ? x : null; } return null; };
  /** Where the cursor is in free text, in letters from its beginning, and back to there. Null: at the end. */
  const spot = (e) => { const s = W.getSelection(), g = s.rangeCount ? s.getRangeAt(0) : null; if (!g || !e.contains(g.startContainer) || !e.contains(g.endContainer)) return null; const r = D.createRange(); return [[g.startContainer, g.startOffset], [g.endContainer, g.endOffset]].map(([n, i]) => { r.setStart(e, 0); r.setEnd(n, i); return r.toString().length; }); };
  const toSpot = (e, at) => {
    const s = W.getSelection(); s.selectAllChildren(e); if (!at) return s.collapseToEnd(); const g = D.createRange(), all = D.createTreeWalker(e, NodeFilter.SHOW_TEXT), ends = []; let n = 0;
    while (ends.length < 2 && all.nextNode()) { const t = all.currentNode, l = t.data.length; while (ends.length < 2 && at[ends.length] <= n + l) ends.push([t, at[ends.length] - n]); n += l; } if (ends.length < 2) return s.collapseToEnd(); g.setStart(...ends[0]); g.setEnd(...ends[1]); s.removeAllRanges(); s.addRange(g);
  };
  /** What somebody has marked in here, to copy it. Others go on meanwhile, and the tool draws itself anew: what this gives back marks the same words again then, those that stand nearest to where they were. Not while a
   * button is held down, nor for what the person does here right now: in many a tool that things are dragged about in, words are marked by accident, and are rid of that when it draws itself anew. */
  let held_ = 0, hauls = false, hand = null; function marks() { // `held_`: 1 if a button is down, and 2 once the mouse has moved with it. `hauls`: the tool has changed records meanwhile, so this was no marking. `hand`: what the mouse is down on
    const s = W.getSelection(), g = !held_ && !hauls && D.hasFocus() && !/^(pointer|mouse|touch|click|dblclick|drag|drop)/.test(W.event?.type) && s.rangeCount ? s.getRangeAt(0) : null, words = g && !g.collapsed ? g.toString() : '', on = D.activeElement; if (!words.trim() || words.length > 100_000) return null;
    const from = spot(D.body)?.[0] ?? 0, turned = s.anchorNode !== g.startContainer || s.anchorOffset !== g.startOffset; return (led) => { // `led`: where the cursor has gone along to
      const now = D.activeElement; if (g.toString() === words || (now !== on && now !== led && now !== D.body)) return; // it is as it was, or the tool has led them somewhere else
      const all = D.body.textContent, walk = D.createTreeWalker(D.body, NodeFilter.SHOW_TEXT), ends = []; let i = -1, n = 0; for (let x = all.indexOf(words); x >= 0; x = all.indexOf(words, x + 1)) if (i < 0 || Math.abs(x - from) < Math.abs(i - from)) i = x;
      while (i >= 0 && ends.length < 2 && walk.nextNode()) { const t = walk.currentNode, l = t.data.length; if (!ends.length && i < n + l) ends.push([t, i - n]); if (ends.length && i + words.length <= n + l) ends.push([t, i + words.length - n]); n += l; }
      if (ends.length === 2) s.setBaseAndExtent(...(turned ? ends.reverse() : ends).flat());
    };
  }
  // --- which is which, once a tool has drawn itself anew
  /** What tells one thing in a tool from another: what the code calls it, and the words in it. Not what somebody writes in there, nor how it happens to look just now. Nor a small number that only the code sees: many a tool numbers its rows, and once the first is gone, each has the number of another. */
  const LOOKS = /^(class|style|checked|selected|open|hidden|disabled|inert|width|height|tabindex|aria-(?!label$).*)$/, WRITTEN = 'textarea, select, script, style, [contenteditable]:not([contenteditable=false])';
  function sign(e) {
    let words = e.matches(WRITTEN) ? '' : e.textContent; if (words && e.firstElementChild && e.querySelector(WRITTEN)) { words = ''; const all = D.createTreeWalker(e, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => (n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : n.matches(WRITTEN) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP)); while (words.length < 400 && all.nextNode()) words += all.currentNode.data; }
    return `${e.tagName} ${e.getAttributeNames().map((a) => (LOOKS.test(a) || (a === 'value' && isText(e)) ? '' : `${a}=${/^(placeholder|title|alt|label|aria-label)$/.test(a) ? e.getAttribute(a) : e.getAttribute(a).replace(/(?<!\d)\d{1,4}(?!\d)/g, '0')}`)).join(' ')} ${flat(words.slice(0, 400))}`;
  }
  /** Looks at each thing once, and has a number for each sign: one for it word for word, and one for the same with other numbers in it, for those change all the time. `by`: the same for what stands in the fields in `x`, but for `e` itself, and for the pictures there.
   * In many a list all that tells one row from another stands in a field. Nothing if there are none, and null if there are so many that this is no row. `typed`: with what somebody has typed there and not saved yet, and not as it was before. */
  const eyes = (names = new Map()) => {
    const had = new Map(), inside = new Map(), name = (x) => { if (!names.has(x)) names.set(x, names.size); return names.get(x); }, both = (x) => [name(x), name(x.replace(/\d+/g, '0'))];
    const fields = (x) => { if (!inside.has(x)) inside.set(x, [...x.querySelectorAll('img, input, ' + WRITTEN)].filter((f) => f.tagName === 'IMG' || isText(f) || f.hasAttribute('contenteditable'))); return inside.get(x); };
    const says = (f, typed) => { if (f.tagName === 'IMG') { const x = f.getAttribute('src') ?? ''; return x.length > 300 ? x.length + x.slice(-200) : x; } return flat(isText(f) ? (typed ? null : drafts.get(f)?.was) ?? f.value : (typed ? null : unsaved.get(f)) ?? f.textContent).slice(0, 400); };
    return { names, fields, of: (e) => { if (!had.has(e)) had.set(e, both(sign(e))); return had.get(e); }, by: (x, e, typed = false) => { const all = fields(x); return !all.some((f) => f !== e) ? undefined : all.length > 30 ? null : both('~' + all.map((f) => (f === e ? '' : says(f, typed))).join('~')); } };
  };
  const holds = (e) => (e.dataset?.text ? '' : isText(e) ? e.value : e.isContentEditable ? flat(e.textContent) : ''), bare = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  /** Whether one says what the other said, but for what has just been changed in the records: a row whose name somebody has put right is still the same row. */
  function turned(p, q) {
    const zero = (x) => flat(x).replace(/\d+/g, '0'); let all = p; for (const l of past.values()) { const to = zero(shownIn(l.id, l.f)); for (let n = l.length - 1; n >= 0 && clock() - l[n].until < 10_000; n--) { const from = zero(l[n].value); if (!from || from === to || !p.includes(from)) continue; if (p.split(from).join(to) === q) return true; all = all.split(from).join(to); } }
    return all === q;
  }
  /** Where something stands in a tool. What this gives back finds it again when the tool has drawn itself anew, though others may have put something above it meanwhile, taken something away or sorted it all: whoever is busy with it must not find themselves in
   * something else. It is told by its record, by what it says, by what stands around it, as the + in the row that says “apples”, and by what comes before and after it. Null if it is gone, or if nobody could tell. `same`: it still holds what somebody has written there.
   * `sure`: 2 if it can be no other, 1 if it says something else by now but nothing else there could be it, and 0 if it only stands where it stood. `roughly`: that is all that is asked for. */
  function remember(el, see = eyes(), roughly = false) {
    const record = recordOf(el), path = pathTo(el), outer = (e) => (e.hasAttribute('data-record') || e.parentElement === D.body ? null : e.parentElement), kin = () => { const all = D.getElementsByTagName(el.tagName); return roughly || all.length > 4000 ? [] : [...all].filter((e) => recordOf(e) === record); };
    const field = isText(el) || el.isContentEditable, now_ = holds(el), mine = new Set([now_, drafts.get(el)?.was, texts.get(el)?.base, before.get(el)?.value, unsaved.has(el) ? flat(unsaved.get(el)) : now_]), was = kin(), i = was.indexOf(el);
    const up = (e, n) => { for (; e && n; n--) e = outer(e); return e; }, beside = (see, k, n) => { const x = up(k, n); return (x && see.by(x, k)) ?? ['', '']; };
    // How much of what stands around it tells it from all the others: `deep` levels of it, and if words alone cannot, what stands in the fields beside it, `row` levels up
    let left = was.map((e) => [e, e]), deep = 1, few = Infinity, row = -1; for (let e = el, n = 1; e && few > 1; e = outer(e), n++) { const as = see.of(e)[0]; left = left.filter(([, x]) => x && see.of(x)[0] === as).map(([k, x]) => [k, outer(x)]); if (left.length < few) { few = left.length; deep = n; } }
    if (few > 1) for (let x = el, n = 0; x; x = outer(x), n++) { const by = see.by(x, el); if (by === undefined) continue; if (by && (!field || inRow(el, x, outer, see)) && left.some(([k]) => beside(see, k, n)[0] !== by[0])) row = n; break; }
    const high = []; for (let x = up(el, deep), n = deep; x && high.length < 3; x = outer(x), n++) high.push(see.of(x)[0] + '~' + beside(see, el, n)[0]);
    // For each: all that word for word, and with the numbers left out, then the same without the fields beside it, and what stands in it
    const look = (see, e, said, typed) => { const out = ['', '', '', '', said]; for (let x = e, n = 0; x && (n < deep || n <= row); x = outer(x), n++) { if (n < deep) see.of(x).forEach((k, w) => { out[w] += k + '.'; out[w + 2] += k + '.'; }); if (n === row) (see.by(x, e, typed) ?? ['', '']).forEach((k, w) => { out[w] += k + '.'; }); } return out; }, old = was.map((e) => look(see, e, drafts.get(e)?.was ?? holds(e))), also = i < 0 ? null : look(see, el, '', true); // `also`: with what was typed beside it, for that may just be saved
    // Whether it still speaks of the same, though it says something else by now: a row that has got one more answer does, and another row does not. 2 if that is just what has been changed in a record
    const akin = (x, y, say) => {
      const l = y[1].split('.'), words = (s) => new Set((s[0] === '~' ? s : s.replace(/^\S+|[\w-]+=/g, ' ')).toLowerCase().match(/\p{L}+/gu) ?? []); let out = 2;
      for (const [n, k] of x[1].split('.').entries()) { if (k === l[n]) continue; const [p, q] = [say[k] ?? '', say[l[n]] ?? '']; if (turned(p, q)) continue; const [a, b] = [words(p), words(q)]; if ([...a].filter((x) => b.has(x)).length < 0.6 * Math.min(a.size, b.size)) return 0; out = 1; } return out;
    };
    // Whether that stands in it which somebody has written there or found there. `said`: what they have written by now. Some tools show what one types in a way of their own, as in capitals
    const owner = (said) => { const t = texts.get(el), all = new Set([...mine, said, t?.base, t?.local]), like = new Set([bare(now_), bare(said)]); return (x) => all.has(x) || (!!bare(x) && like.has(bare(x))); }, me = (y, w, own) => (y[w] === old[i][w] || y[w] === also[w]) && own(y[4]);
    const find = (see, said = now_) => {
      const own = owner(said), all = kin(), now = all.map((e) => look(see, e, holds(e))), is = (j, sure) => ({ e: all[j], sure, same: own(now[j][4]) }), like = (j) => { const say = [...see.names.keys()]; return Math.max(akin(old[i], now[j], say), akin(also, now[j], say)); }, me_ = (y, w) => me(y, w, own); if (i < 0) { const e = at(path); return e?.tagName === el.tagName && own(holds(e)) ? { e, sure: 0, same: true } : null; }
      let had = [...old.keys()], has = [...now.keys()]; for (const w of field && row >= 0 ? [0, 1, 2, 3] : [0, 1]) { // word for word, and then whatever the numbers are, among those that are not accounted for by then
        const n = had.length, m = has.length, me = had.indexOf(i), eq = (a, b) => { const x = old[had[a]], y = now[has[b]]; return a === me ? me_(y, w) : x[w] === y[w] && x[4] === y[4]; }, such = (x) => me_(x, w), before_ = old.filter(such).length, after_ = now.filter(such).length;
        const yes = (j, sure) => (w < 2 || like(j) ? is(j, w < 2 ? sure : Math.min(sure, 1)) : null); // the fields beside it say something else: it may be another row
        if (!w && before_ === 1 && after_ > 1) for (const [k, h] of high.entries()) { const l = [...now.keys()].filter((j) => such(now[j]) && up(all[j], deep + k) && see.of(up(all[j], deep + k))[0] + '~' + beside(see, all[j], deep + k)[0] === h); if (l.length === 1) return is(l[0], 2); if (!l.length) break; } // others have come that look alike: then more of what stands around it tells
        let head = 0, tail = 0; while (head < n && head < m && eq(head, head)) head++; while (tail < n && tail < m && eq(n - 1 - tail, m - 1 - tail)) tail++;
        const top = me < head, end = me >= n - tail, one = before_ === 1 && after_ === 1; if (top || end) return yes(has[top ? me : me + m - n], w ? (one ? 2 : n === m ? 1 : 0) : (before_ === after_ && n === m) || (before_ <= after_ && top !== end) ? 2 : 0); // all is as it was before it, or after it
        if (one) return yes(now.findIndex(such), 2);
        const left = new Map(), name = (x) => x[w] + '|' + x[4], took = (x) => { const c = left.get(name(x)) ?? 0; if (c) left.set(name(x), c - 1); return c > 0; }; for (const k of had) if (k !== i) left.set(name(old[k]), (left.get(name(old[k])) ?? 0) + 1);
        has = has.filter((j) => !took(now[j])); had = had.filter((k) => k === i || took(old[k])); if (!has.length) return null; // whatever is there now is one of the others
      }
      const only = had.length === 1 && has.length === 1 ? like(has[0]) : 0; if (only) return is(has[0], only); // all others are there, and one that says something new
      const here = old.length === now.length && own(now[i][4]) ? like(i) : 0; return here ? is(i, here) : null;
    };
    // A tool may use the same thing again for something else. `stays`: it is what it was. `taken`: it has become one of the others, or the tool says itself that it is about another record now. `other`: this here was one of the others before
    find.other = (see, e) => { if (recordOf(e) !== record) return true; const y = look(see, e, holds(e)), as = (x) => x[0] === y[0] && x[4] === y[4]; return i >= 0 && !as(old[i]) && old.some(as); };
    find.stays = (see, said = now_) => recordOf(el) === record && (i < 0 || me(look(see, el, holds(el)), 0, owner(said))); find.taken = (see) => { if (recordOf(el) !== record) return true; if (i < 0) return false; const y = look(see, el, holds(el)); return y[0] !== old[i][0] || y[4] !== old[i][4] ? old.some((x, k) => k !== i && x[0] === y[0] && x[4] === y[4]) : false; }; return find;
  }
  /** Whether the fields in `x` are those of one row, and not a list of rows with a field in each: it is one of several that are made alike. */
  function inRow(el, x, outer, see) {
    const n = see.fields(x).length, item = (x) => { if (x.matches('li, tr, [role=listitem], [role=row]')) return true; const way = []; for (let e = el; e !== x; e = e.parentElement) way.unshift([...e.parentElement.children].indexOf(e)); return [...x.parentElement.children].some((s) => s !== x && s.tagName === x.tagName && way.reduce((e, n) => e?.children[n], s)?.tagName === el.tagName); };
    for (let y = x; y && see.fields(y).length === n; y = outer(y)) if (item(y)) return true; return false;
  }
  /** Whether somebody was typing there just now, and has pressed nothing since. `theirs`: when others last changed something, `outside`: when the canvas last told of any change, also of one made here, and `quit`: when somebody last pressed Escape. */
  let theirs = -1e9, outside = -1e9, quit = -1e9; const lately = (e) => (letters.get(e) ?? -1e9) > Math.max(pressed.at, quit, clock() - 60_000);
  /** Whether one says what the other says, be it in another spelling: 12.50 and 12.5, or 5551234 and 555-1234. */
  const alike = (p, q) => { if (p === q) return true; const [n, m] = [p, q].map((x) => (x.trim() ? +x.replace(',', '.') : NaN)); return Number.isNaN(n) || Number.isNaN(m) ? !!bare(p) && bare(p) === bare(q) : n === m; };
  /** Words that have no field any more are given back to whoever wrote them, unless they stand here anyway. */
  function handBack(all) {
    const stands = (x) => flat(D.body.textContent).includes(flat(x)) || [...kinds.values()].some((rows) => [...rows.values()].some((r) => words_(r).some((y) => y.includes(x.trim()))));
    const lost = all.filter(([e, was, now]) => now.trim() && now !== was && letters.has(e) && (letters.get(e) > Math.max(pressed.at, quit) || (clock() - Math.max(pressed.at, quit) > 1500 && clock() - theirs < 3000)) && !stands(now)).map(([e, was, now, path]) => ({ ...trace(e), path: path ?? pathTo(e), was, now, written: true })); if (lost.length) send({ homeless: lost });
  }
  /** Words that somebody has typed, and that were put into the field that took the place of theirs: in the same list drawn anew, or in the next version. When they press Enter then, or go on, no browser says that anything was changed there, for a script has put it in.
   * Many a tool saves it only when it hears that, so it is said here. `asOf`: when that was said last of a field. */
  const owed = new WeakMap(), asOf = new WeakMap(), pay = (e) => { const x = owed.get(e); owed.delete(e); if (x !== undefined && e.isConnected && e.value === x) e.dispatchEvent(new Event('change', { bubbles: true })); };
  const unsaid = (e) => owed.has(e) || (letters.has(e) && isWritten(e) && !e.isContentEditable && letters.get(e) > (asOf.get(e) ?? -1e9));
  const follow = (a, b) => { if (asOf.has(a)) asOf.set(b, asOf.get(a)); if (letters.has(a)) letters.set(b, letters.get(a)); if (pressed.el === a) pressed.el = b; if (before.has(a) && !before.has(b)) before.set(b, before.get(a)); if (blind.e === a) blind = { ...blind, e: b, reset: true }; }; // what is known of a field, for the one that has taken its place
  // --- fields that keep to themselves what is going on in them
  // One for a number, or for an address, tells no script where the cursor is in it, nor that somebody has written “12.” and is about to go on: it says 12 then. If the tool draws it anew, or only sets it again, 12.50 becomes 1250, or 0.215. So it is worked out from
  // what they type. `words`: what they have written there, `at`: where the cursor is, if that is known, `all`: everything is marked, and `reset`: the tool may have set the field anew since.
  let blind = { e: null, words: '', at: null, all: false, reset: false }, tabbed = -1e9, known = -1e9; const isBlind = (e) => e?.tagName === 'INPUT' && /^(number|email)$/.test(e.type);
  /** What such a field says when these words stand in it. */
  const reads = (e, x) => { if (e.type === 'email') return x.trim(); const n = x.replace(',', '.').replace(/\.$/, ''); return /^-?(\d+(\.\d+)?|\.\d+)(e[+-]?\d+)?$/i.test(n) ? n : ''; };
  /** Whether all of it is marked, as far as the browser tells: Chrome says at least what is marked, though not where. A tool may have marked it, and then no key was pressed for that. */
  const isAll = (e) => { const x = D.activeElement === e ? String(D.getSelection() ?? '') : ''; return !!x && (x === e.value || (blind.e === e && x === blind.words)); };
  /** Whether what is known to stand there does stand there: others may have changed it since somebody was in it last. */
  const holdsStill = (e) => { const [x, y] = [reads(e, blind.words), e.value].map((s) => s.replace(/\s+/g, '')); return x === y || (!!x && !!y && +x === +y); };
  const enter = (e) => { if (blind.e !== e) blind = { e, words: e.value, at: null, all: clock() - tabbed < 200, reset: false }; if (isAll(e)) blind.all = true; return blind; };
  const cursor = (e) => { if (!isBlind(e)) return [e.selectionStart, e.selectionEnd, e.selectionDirection]; enter(e); const n = (holdsStill(e) ? blind.words : e.value).length; return blind.all ? [0, n, null] : [blind.at ?? n, blind.at ?? n, null]; };
  const place = (e, from, to, way) => { if (!isBlind(e)) return e.setSelectionRange(from, to, way ?? undefined); const { type } = e; if (unsaid(e)) owed.set(e, e.value); e.type = 'text'; try { e.setSelectionRange(from, to); } finally { e.type = type; } known = clock(); };
  /** Whether a script has marked something there since, or put the cursor somewhere. In a field that only gets other words it stands at their end. */
  const byTool = (e, { from, to }) => { if (e.isContentEditable) { const s = spot(e); return !!s && s[0] !== s[1]; } if (!isText(e) || isBlind(e)) return false; const [f, t] = cursor(e); return (f !== from || t !== to) && (f !== t || f !== e.value.length); };
  /** Somebody has changed something in one. If the tool has set it anew since the last key, the cursor was at its beginning or its end by then, and the letter has gone there: it is put where it was meant for. */
  function worked(e) {
    const el = e.target, b = blind.e === el ? blind : { words: before.get(el)?.value ?? '', at: null }, { words, at } = b, end = words.length, { inputType: how = '', data } = e, says = el.value; known = clock();
    const as = (x, i, j = i) => (/^insert/.test(how) && data ? [x.slice(0, i) + data + x.slice(j), i + data.length] : how === 'deleteContentBackward' ? [x.slice(0, i < j ? i : Math.max(0, i - 1)) + x.slice(j), i < j ? i : Math.max(0, i - 1)] : how === 'deleteContentForward' ? [x.slice(0, i) + x.slice(i < j ? j : j + 1), i] : null);
    let now = b.all ? as(words, 0, end) : at === null ? null : as(words, at), reset = false; if (now && reads(el, now[0]) !== says) {
      const shown = reads(el, words); if (b.reset && [0, shown.length].some((i) => as(shown, i)[0] === says)) { el.value = reads(el, now[0]); owed.set(el, el.value); place(el, now[1], now[1]); reset = el.value !== now[0]; } else now = null;
    }
    for (let i = end; !now && i >= 0; i--) { const x = as(words, i); if (x && reads(el, x[0]) === says) now = x; } now ??= [says, data && says.endsWith(data) ? says.length : null]; blind = { e: el, words: now[0], at: now[1], all: false, reset };
  }
  // --- a tool draws itself anew while somebody is busy in it
  // Some do that the moment they hear of a change, others in the next picture, after an answer or a pause. Some make new fields then, and some use those that are there again for something else. So what somebody is busy with is looked at before (`survey`), and
  // whenever and however it has happened, it is put where it belongs now (`mend`): their words, their cursor, and how far they had scrolled.
  // A tool may also do it of its own accord: as a game that goes on to the next word, or a clock that draws everything anew with each second. What belongs in its fields then, it knows best.
  // `desk`: what was seen last, and `leaving`: the same, while the tool is being told of something. `due`: when it was told last without drawing anything at once, so that it may do so soon. `steps`: when somebody last pressed something that leads on, as Enter or a button.
  // `wroteAt`: when it last changed a record because of a letter, and `hints`: whether it does that from the first letter on, as one that says that somebody is writing. `answer`: when it last drew something because of a letter. `idle`: how often it has drawn fields anew for no reason at all, and `beat`: a clock in it was the last to do
  // something, which no letter had set going, and `laterAt`: when it last did something that it had put off when it was told of a change (see `manners`).
  let desk = null, leaving = null, due = -1e9, steps = -1e9, wroteAt = -1e9, typedIn = null, begins = false, hints = false, letter = false, answer = -1e9, idle = 0, typedAt = -1e9, mends = 0, weary = -1e9, mending = false, drew = false, eye = null, happened = null, former = null, beat = false, echo = false, laterAt = -1e9;
  /** Whether they have pressed something that leads on since they last wrote there. */
  const acted = (d) => steps > Math.max(d.a ? letters.get(d.a) ?? -1e9 : -1e9, d.since);
  const recall = (e, see, roughly) => { try { return remember(e, see, roughly); } catch { return null; } }; // a form with a field of its own called “children” or the like answers with that
  /** How far somebody has scrolled there. `end`: to the last line, as in a chat. */
  const roll = (e) => ({ e, path: pathTo(e), top: e.scrollTop, left: e.scrollLeft, end: e.scrollTop + e.clientHeight > e.scrollHeight - 4 });
  const rolled = (e) => { scrolled.add(e); if (leaving || mending) return; if (!desk) { desk = survey(); return; } const i = desk.rolls.findIndex((r) => r.e === e); desk.rolls.splice(i < 0 ? desk.rolls.length : i, 1, roll(e)); };
  function survey() {
    const on = D.activeElement, a = on && on !== D.body && ('value' in on || on.isContentEditable || on.matches('a[href], summary, [tabindex]')) ? on : null, free = !!a && a.isContentEditable && typeof a.value !== 'string';
    for (const [e, x] of drafts) { if (bare(e.value) && bare(e.value) === bare(x.now)) x.now = e.value; /* it shows it in a way of its own, as in capitals */ if (!e.isConnected || e.value !== x.now || drafts.size > 200) drafts.delete(e); }
    for (const b of [...texts.values()]) if (b.el.isConnected && !b.said && b.el.value !== b.local && drafts.get(b.el)?.now !== b.el.value) release(b); // the tool shows something else there by now
    const held = [...texts.values()].filter((b) => b.el.isConnected), see = eyes(), many = Math.max(40, 40_000 / (1 + D.querySelectorAll('input, textarea').length)); // each one costs more the more fields there are
    const find = new Map([...new Set([...(a ? [a] : []), ...drafts.keys(), ...held.filter((b) => !b.said && b.el.value !== b.base).map((b) => b.el)])].map((e, n) => [e, recall(e, see, n >= many)]));
    const rolls = [...scrolled].filter((e) => e.isConnected && (e.scrollTop || e.scrollLeft)).map(roll);
    const d = { a, free, see, find, held: held.map((b) => [b, b.el.value === b.local ? null : b.el.value]), rolls, path: a && pathTo(a), since: a && desk?.a === a ? desk.since : a && a === former?.heir ? former.since : clock(), told: [], out: false, keys: !!a?.matches(':focus-visible'), heir: null, again: a && (isText(a) || free) ? null : marks() }; note(d); return Object.assign(d, written(d));
  }
  /** What changes with each letter: what stands in the field, and where the cursor is in it. */
  function note(d = desk) {
    const { a, free } = d ?? {}; if (!a) return; d.value = a.value; d.from = d.to = d.way = null; try { if (free) d.from = spot(a); else [d.from, d.to, d.way] = cursor(a); } catch { /* not a text field */ }
    if (free) { d.words = a.textContent; d.kids = [...a.childNodes]; }
  }
  /** `own`: whether somebody has written in the field with the cursor, and did not only go into it. `first`: what stood there before that, `stood`: the same for free text, and `live`: whether the tool saves it as it is typed. */
  function written({ a, free, value }) {
    if (!a) return { own: false, live: false, first: '', stood: null }; const stood = free && unsaved.has(a) ? unsaved.get(a) : null, b = texts.get(a);
    return { stood, live: free ? !unsaved.has(a) : !!(b?.live || b?.said), first: drafts.get(a)?.was ?? stood ?? '', own: free ? unsaved.has(a) || (letters.get(a) ?? -1e9) > pressed.at : spent.get(a) !== value && (drafts.has(a) || !!b || (isWritten(a) && (before.get(a)?.value ?? value) !== value)) };
  }
  /** `self`: the tool has done it of its own accord. */
  function mend(d, self = false) {
    const { a, free, value, own, live, first, stood } = d, text = !!a && (isText(a) || free), said = free ? flat(d.words) : value, now = eyes(d.see.names), found = new Map(), find = (e) => { if (!found.has(e)) found.set(e, d.find.get(e)?.(now, e === a ? said : drafts.get(e)?.now) ?? null); return found.get(e); };
    const on = D.activeElement, none = !on || on === D.body, last = a ? letters.get(a) ?? -1e9 : -1e9, ticks = idle > 1 || beat;
    // Whether their words may be put there again. Not if the last letter was the last one of something, as a word that is right: the tool has changed a record then, and does not do that with each letter.
    const done = !free && !hints && wroteAt >= last, puts = !done && !(a && movedOn(a, drafts.get(a))) && (!self || (!a?.isConnected && answer < last && (ticks || (none && (idle || clock() - last > 60)))));
    // The field somebody was writing in, unless it shows something else by now: another record, as one that always has the newest. Their words would be written over that.
    const now_ = (b, from) => from.some(([id, f]) => shelf(kindOf(id)).has(id) && flat(fit(b, shownIn(id, f))) === flat(holds(b))), still = (b) => { const words = live ? (a.dataset?.text ? '' : said) : first, from = words.trim() ? madeOf(words, live ? null : drafts.get(a)?.at ?? clock()) : []; return (!live && !from.length) || now_(b, from); };
    const f = a && d.find.get(a), here = !!a?.isConnected && (!f || f.stays(now, said)), r = a && !here ? find(a) : null, other = !!a?.isConnected && !here && !!(r ? r.e !== a && r.sure : f.taken(now)); // `other`: the field with the cursor is something else by now
    const b = !a ? null : a.isConnected && !other ? a : r && (text ? r.same || !own || still(r.e) : r.sure) ? r.e : null; // where they go on
    // Whether the tool has led them somewhere else, and may: it has done so because of what they have pressed, as Enter for a new line. What others do must take nobody away from where they write
    const led = !!b && (none ? b === a && !d.out : on !== a && on !== b && (self || (b === a ? !(isWritten(a) && last > steps && theirs > last && clock() - last < 10_000) : steps > Math.max(last, d.since, theirs)))); d.heir = led ? null : b;
    const lost = []; for (const [e, x] of [...drafts]) {
      const mine = e === a, gone = !e.isConnected, r = gone || (mine ? other : e.value !== x.now) ? find(e) : null; if (!gone && !(mine ? other : e.value !== x.now && (r ? r.e !== e && r.sure : d.find.get(e)?.taken(now)))) {
        if (mine || self || !isWritten(e)) continue; const k = sign(e); if (alike(e.value, x.now)) { x.now = e.value; if (!loses.has(k)) loses.set(k, false); continue; } if (pressed.at > (letters.get(e) ?? 1e9) && !isText(pressed.el)) continue;
        if (movedOn(e, x) ? false : e.value ? e.value === x.was || (x.was.trim() && now_(e, madeOf(x.was, x.at))) : !x.was && loses.get(k) !== false) e.value = x.now; else { drafts.delete(e); if (!(x.put >= letters.get(e))) lost.push([e, x.was, x.now]); } continue; // the tool has put there what the record has, and does not know yet what was typed. But one that has left it alone so far has a reason, as the next question
      }
      const to = mine && !led ? b : r?.e; drafts.delete(e); if (to && !movedOn(e, x) && (mine ? puts : !self || ticks) && (to.value === x.was || (mine && !led) || (x.was.trim() && now_(to, madeOf(x.was, x.at))))) { follow(e, to); to.value = x.now; drafts.set(to, x); } else { parts(e, [x.now]); if (!mine && isWritten(e) && !(to && alike(to.value, x.now)) && !(x.put >= letters.get(e))) lost.push([e, x.was, x.now]); }
    }
    if (lost.length && !self) handBack(lost);
    for (const r of d.rolls) if (!r.e.isConnected) { const e = at(r.path); if (e && !(r.end && e.scrollTop) && (!self || bare(e.textContent) === bare(r.e.textContent))) { /* unless they were at the newest line, and the tool has gone to the one that is it now */ e.scrollTop = r.top; e.scrollLeft = r.left; scrolled.add(e); } scrolled.delete(r.e); }
    if (d.told.length && (!b || led) && a !== on) for (const what of d.told) if (a.isConnected || what !== 'change') a.dispatchEvent(new FocusEvent(what, { bubbles: what !== 'blur' })); // the cursor is not there any more, and the tool is told so now. But nobody has finished writing there
    if (a && isWritten(a)) { const k = sign(a); if (!a.isConnected || other || (b && !led && b !== on) || a.value !== value) loses.set(k, true); else if (!loses.has(k)) loses.set(k, false); }
    if (b && !led && !(self && b === on)) {
      const kept = b === a, unpaid = own && puts && unsaid(a), reset = !kept || (last > steps && (free ? stood !== null : bare(b.value ?? '') !== bare(value ?? '') && (flat(b.value ?? '') === flat(first) || (!live && still(b))) || (!free && b.value !== value && !!b.value.trim() && +b.value === +value))); let { from, to } = d, moved = !kept || b !== on; // `reset`: the tool has put there what it knows, and does not know yet what was typed
      if (!kept) follow(a, b);
      const itself_ = kept && b === on && byTool(b, d); // the tool has given it other words, and marked them itself, as a bar that gives back what nothing came of
      if (isText(b) && typeof value === 'string' && b.value !== value) { const back = own && puts && reset; moved ||= back || !itself_; if (back) b.value = value; else if (typeof from === 'number') [from, to] = weave(value, value, b.value, [from, to]).places; if (blind.e === b && reads(b, blind.words) !== b.value) blind = { e: b, words: b.value, at: from, all: false, reset: true }; }
      if (free && b.isContentEditable && (!kept || b.textContent !== d.words || d.kids.some((n) => !n.isConnected))) { const back = stood !== null && puts && reset && flat(d.words) && flat(b.innerText) === flat(stood); moved ||= back || !itself_; if (back) { b.replaceChildren(...d.kids); unsaved.set(b, stood); } else if (Array.isArray(from) && b.textContent !== d.words) from = weave(d.words, d.words, b.textContent, from).places; }
      if (moved && unpaid) owed.set(b, b.value);
      const go = () => { if (!b.isConnected) return; if (D.activeElement !== b) b.focus({ preventScroll: true }); try { if (free) toSpot(b, from); else if (from !== null) place(b, from, to, d.way); } catch { /* no selection there */ } }; // never out of the hands of someone who has gone on to another tool
      if (moved && !(b === on && steps > Math.max(last, d.since))) { if (D.hasFocus()) go(); else W.addEventListener('focus', go, { once: true }); }
    } else if (a && !b && own && isWritten(a)) { parts(a, free ? [d.words] : [value]); if (!self && !done && (!live || lately(a))) handBack([[a, first, free ? d.words : value, d.path]]); } // somebody else has taken it away, or the tool has closed it
    for (const [t, more] of d.held) { // `more`: what somebody has typed there, and the canvas does not know yet
      if (texts.get(t.el) !== t) continue; const mine = t.el === a, gone = !t.el.isConnected, words = mine ? value : t.said ? t.el.value : more ?? t.local; if (!gone && !(mine ? other : t.el.value !== words)) continue;
      const next = t.said ? [...D.querySelectorAll('[data-text]')].find((e) => e.dataset.text === key(t.id, t.f) && !texts.has(e)) : find(t.el)?.same ? find(t.el).e : null;
      if (next && next !== t.el && next.tagName === t.el.tagName && !texts.has(next) && (t.said || mine || words !== t.base)) { texts.delete(t.el); follow(t.el, next); t.el = next; texts.set(next, t); if (next.value !== words) next.value = words; t.local = words; } else if (next !== t.el) release(t);
    }
    if (other && !b && D.activeElement === a) { a.blur(); if (free) W.getSelection().removeAllRanges(); } // it is somebody else's row now, and what they write must not go there. In free text Safari goes on writing where the cursor stands, though nobody is in it any more
    if (!self) d.again?.(led ? null : b); return b !== a || other;
  }
  /** Whether the field with the cursor was among what was taken out of the page, be it put back since. */
  const outOf = (list, a) => !!a && (!a.isConnected || list.some((m) => [...m.removedNodes].some((n) => n.contains(a))));
  function safely(run) {
    check(); const d = desk = survey(), out = leaving, was = mending, before_ = drew; drew = false; leaving = d; try { run(); } catch (e) { trouble(e); } leaving = out; const list = eye?.takeRecords() ?? []; drew ||= list.some((m) => m.type === 'childList'); if (!drew) due = clock(); blind.reset = true; drew ||= before_;
    d.out = outOf(list, d.a); mending = true; let done = true; try { done = mend(d); } finally { mending = was; } if (list.length) happened(list, true); if (done || list.length || (d.a && !d.free && d.a.value !== d.value)) renew(d);
  }
  /** Looks again: what was seen is not there any more. */
  const renew = (d = null) => { desk = null; former = d; later_(() => { if (!desk && !leaving && !mending) desk = survey(); }); };
  /** Whether the tool has drawn itself anew since. `out`: the field with the cursor was taken out of the page. */
  function check(out = false) {
    const d = desk; if (!d || leaving || mending || clock() < weary) return; const { a, free } = d, now = a?.isConnected ? eyes(d.see.names) : null, f = a && d.find.get(a), soon_ = clock() - due < 600; d.out ||= out;
    const hit = a && (d.out || !a.isConnected || a.value !== d.value || (free && (a.textContent !== d.words || (soon_ && d.kids.some((n) => !n.isConnected)))) || (f && !f.stays(now, free ? flat(d.words) : d.value)));
    if (!hit && ![...drafts].some(([e, x]) => e !== a && d.find.has(e) && (!e.isConnected || e.value !== x.now)) && !d.rolls.some((r) => !r.e.isConnected)) return;
    const self = !(soon_ && due > steps); if (!mends++) late(() => { mends = 0; }, 400); if (mends > 30) weary = clock() + 3000; // it draws itself anew because the cursor comes into a field: that must not go on without end
    if (mends > 30 || (self && (acted(d) || (a && !isText(a) && !free && !d.keys)))) return renew(); // they have pressed something, and the tool does what it does then
    if (!self) due = -1e9; Object.assign(d, written(d)); mending = true; try { mend(d, self); } finally { mending = false; } renew(d);
  }
  /** The cursor has gone out of the field in the middle of a script: either that has taken the field out of the page, and nobody has left it, or it has only taken the cursor out. Then the tool is told so after all. */
  const goneBy = (d) => { if (desk !== d) return; const list = eye.takeRecords(), out = outOf(list, d.a); if (!out) for (const what of d.told.splice(0)) d.a.dispatchEvent(new FocusEvent(what, { bubbles: what !== 'blur' })); if (list.length) happened(list); if (!out && desk === d) renew(); };
  /** After it has been told: many a tool draws itself in one of the next pictures, and may change no more than what stands in its fields. */
  let looks = 0; const lookOut = () => { const first = !looks; looks = 20; if (!first || !(desk?.a || drafts.size)) { if (first) looks = 0; return; } const next = () => { check(); if (--looks > 0) picture_(next); }; picture_(next); };
  /** Whether a script is at work just now. Only Chrome tells a field that it was left when a script takes it out of the page, and in the middle of that. */
  const E_ = Error, inScript = () => { const n = E_.stackTraceLimit; try { E_.stackTraceLimit = 5; return (new E_().stack?.match(/\n\s+at /g) ?? []).length > 2; } finally { E_.stackTraceLimit = n; } };

  // --- a new version of this tool takes the place of this one, and somebody is in the middle of something here
  const sortOf = (e) => (box(e) ? 'text' : e.isContentEditable ? 'free' : `${e.tagName} ${e.type}${isTick(e) ? ' ' + e.value : ''}`), hintOf = (e) => (e.placeholder || e.dataset?.placeholder || e.getAttribute('aria-label') || e.labels?.[0]?.textContent || (e.tagName === 'INPUT' && /^(button|submit|reset|image)$/.test(e.type) ? e.value || e.alt : isText(e) || e.isContentEditable ? '' : e.textContent)).trim().slice(0, 80) || e.getAttribute('title') || (acts(e) ? e.innerHTML.slice(0, 2000) : ''), recordOf = (e) => e.closest('[data-record]')?.dataset.record ?? null;
  /** Whether Enter or the space bar does something there. */
  const acts = (e) => e.matches('button, a[href], summary, input:is([type=button], [type=submit], [type=reset], [type=image], [type=checkbox], [type=radio]), [role=button], [role=link], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=option], [role^=menuitem]');
  const likes = (sort, record) => [...D.querySelectorAll('input, textarea, select, button, summary, a[href], [contenteditable], [tabindex]')].filter((e) => sortOf(e) === sort && recordOf(e) === record);
  const only = (all, tag) => all.filter((e) => e.tagName === tag).length === 1, trace = (e) => ({ sort: sortOf(e), record: recordOf(e), tag: e.tagName, id: e.getAttribute('id'), name: e.getAttribute('name'), hint: hintOf(e), path: pathTo(e), acts: acts(e), only: only(likes(sortOf(e), recordOf(e)), e.tagName) });
  /** The field, or button, in this version that is that one in the version before: by what it is called. Else by where it stands, if one of them has no name, or as the only one of its kind in both, unless the code calls it
   * something else. Where it could be two, or a button that says something else, it is none: words belong in no other field than they were meant for, and Enter must press nothing else. */
  function like(t) {
    const all = likes(t.sort, t.record), there = at(t.path), is = (e, k) => t[k] && e.getAttribute(k) === t[k], same = (e) => t.hint && hintOf(e) === t.hint, says = (e) => !(t.acts || acts(e)) || hintOf(e) === t.hint, other = (e) => ['id', 'name'].some((k) => t[k] && e.getAttribute(k) && !is(e, k));
    const by = [(e) => is(e, 'id') && says(e), (e) => is(e, 'name') && says(e), (e) => same(e) && e === there, same]; if (!t.acts) by.push((e) => e === there && !acts(e) && !other(e) && !(t.hint && hintOf(e)), (e) => t.only && e.tagName === t.tag && !acts(e) && !other(e) && only(all, t.tag));
    for (const fits of by) { const [e, more] = all.filter(fits); if (e && !more) return e; } return null;
  }
  /** What somebody has begun to write in here and not sent yet, where their cursor is, and how far they have scrolled. No secrets: the new version may be by somebody else. `quiet`: nothing that was typed here has gone to the
   * canvas so far, since this version was only being looked at. */
  function begun(quiet = false) {
    for (const b of [...texts.values()]) if (b.timer !== null) pass(b); // what is typed for all goes to the canvas, and comes back from there. But many a tool waits for a pause before it writes, and has not yet written the last of it
    const there = (b) => (quiet ? b.base : b.sent ?? b.base), all = (b) => b.live || b.said, rest = (b) => all(b) && b.el.value === b.local && b.local.trim() !== there(b).trim();
    const plain = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), typed_ = (e, d) => e.value !== d.was && (e.value === d.now || (e.value && plain(e.value) === plain(d.now))); // some tools write what one types in a way of their own, as in capitals
    const open = (e) => e?.isConnected && e.type !== 'password', a = D.activeElement === D.body ? null : D.activeElement, sel = () => { try { return sortOf(a) === 'free' ? spot(a) : cursor(a); } catch { return null; } }, page = D.scrollingElement;
    return {
      words: [...drafts].filter(([e, d]) => open(e) && typed_(e, d) && e.value.length < 200_000 && !(texts.has(e) && all(texts.get(e)))).map(([e, { was, raw, of, chosen, told }]) => ({ ...trace(e), was, now: e.value, raw, of, chosen, told, written: isWritten(e) }))
        .concat([...texts.values()].filter((b) => open(b.el) && rest(b) && b.local.length < 200_000).map((b) => ({ ...trace(b.el), was: there(b), now: b.local, into: [b.id, b.f], written: true })))
        .concat([...unsaved].map(([e, was]) => ({ ...trace(e), was, now: e.isConnected ? e.innerText : '' })).filter(({ was, now }) => flat(now) && flat(now) !== flat(was) && now.length < 200_000)),
      ticks: [...ticked].filter(([e, { on }]) => e.isConnected && e.checked === on).slice(0, 300).map(([e, { on }]) => ({ ...trace(e), on })), on: open(a) ? { ...trace(a), sel: sel() } : null, secret: a?.type === 'password',
      rolls: [...scrolled].filter((e) => e.isConnected && (e.scrollTop || e.scrollLeft)).slice(0, 40).map((e) => ({ path: pathTo(e), top: e.scrollTop, left: e.scrollLeft })), page: [page?.scrollLeft ?? 0, page?.scrollTop ?? 0],
    };
  }
  /** This is the new version, and goes on from there. What it has no field for is told to the canvas. */
  function goOn({ words, ticks = [], on, rolls, page }) {
    for (const t of ticks) { const e = like(t); if (!e || e.hasAttribute('data-field')) continue; ticked.set(e, { on: t.on, at: clock() }); if (e.checked !== t.on) e.click(); }
    const homeless = [], tell = (e, whats) => { const path = pathTo(e), { value } = e; for (const what of whats) { const to = e.isConnected ? e : at(path); if (to?.value === value) safely(() => to.dispatchEvent(new Event(what, { bubbles: true }))); } }; for (const d of words) {
      const e = like(d), { was, now } = d; if (d.sort === 'free') { // its words alone, for the rest of it could be a script by somebody else; and into an empty field alone, for they would replace what has a form of its own there
        const own = d.record && !e ? D.querySelector(`[data-record="${CSS.escape(d.record)}"]`) : null; if ([e, own, ...(own?.querySelectorAll('*') ?? [])].some((x) => x && flat(x.innerText ?? '') === flat(now))) continue; // it is saved, and stands there
        if (!e || flat(e.innerText)) { homeless.push(d); continue; } unsaved.set(e, was); e.innerText = now; safely(() => e.dispatchEvent(new Event('input', { bubbles: true }))); continue;
      }
      const { raw, of, chosen, told, into } = d, is = e?.value, b = e && texts.get(e), lost = () => { if (d.written && !told) homeless.push(d); }; if (is === now) continue;
      if (into && (b || is || was)) { // the rest of a text that the canvas has: it goes to the same place, together with what others have typed there since
        const [id, f] = into, all = shownIn(id, f); if (!e || (b ? b.id !== id || b.f !== f : !is) || ![fit(e, all), fit(e, was)].includes(is)) { lost(); continue; }
        put_(e, now); if (e.value !== now) { put_(e, is); lost(); continue; } const c = b ?? bind(e, id, f, was, undefined, true); c.local = now; meet(c, fit(e, was), all); drafts.set(e, { was: c.base, raw: c.raw, of: key(id, f), at: clock(), now: e.value }); tell(e, ['input']); continue;
      }
      if (!e || b?.said || (is && is !== was && !(d.written && now.startsWith(is)))) { lost(); continue; } // it has something else there, or everybody would read every letter there from now on
      put_(e, now); if (e.value !== now) { put_(e, is); lost(); continue; } drafts.set(e, { was, raw, of, at: clock(), now, told }); if (d.written && !told && !chosen) owed.set(e, now); tell(e, [...(told ? [] : ['input']), ...(chosen ? ['change'] : [])]); // it hears of what the one before has heard of, and has made nothing of yet
    }
    if (homeless.length) send({ homeless }); const e = on && like(on); if (e) { stood = e; caret = on.sel ?? []; }
    for (const [e, top, left] of [...rolls.map((r) => [at(r.path), r.top, r.left]), [D.scrollingElement, page[1], page[0]]]) if (e && (top || left) && !e.scrollTop && !e.scrollLeft) { e.scrollTo({ top, left, behavior: 'instant' }); if (e !== D.scrollingElement) scrolled.add(e); } // unless it has gone somewhere by itself, as to the newest line
  }
  /** The keyboard is here again: in the field where it was, at the same letter. Safari lets nobody put the cursor anywhere in a tool that has not been touched yet. There it is done with the next key, just before its letter comes. */
  function resume() {
    if (!stood?.isConnected || !(caret || !D.activeElement || D.activeElement === D.body)) return; asked = clock(); stood.focus({ preventScroll: true }); barred = !!caret && D.activeElement !== stood; if (!caret || barred) return; const [from, to, way] = caret; caret = null;
    if (stood.isContentEditable) toSpot(stood, Number.isInteger(from) ? [from, to] : null); else if (Number.isInteger(from)) try { place(stood, from, to, way); } catch { /* has none */ }
  }
  /** They have gone on without another key, so the cursor never was in that field here, and no browser says that somebody has left it. Many a tool saves what was typed at just that moment. */
  const leftIt = (to = null) => { if (!barred) return; barred = false; const e = stood; if (!e?.isConnected || e.contains(to)) return; pay(e); for (const [what, bubbles] of [['blur', false], ['focusout', true]]) e.dispatchEvent(new FocusEvent(what, { bubbles })); };

  // --- a text that several people may be typing in at once
  // A text field and the field of a record it shows belong together: because the piece says so, with data-text="note:x.body", or because it is
  // seen to: what someone types there is what the piece then writes to the record. From then on what others type appears in it too, and
  // nobody's words are written over. The canvas has the text itself. Here are, for each such field: `raw`, as it last came from there, and `base`, the same as this field shows
  // it; `local`, what the field had when we last saw it; and `given`, how much of that is meant for the canvas. With data-text that is every letter, at once. Otherwise it is what the piece
  // has written, and most pieces wait for a pause in the typing before they write anything: until then it is their business, and theirs to throw away.
  let composing = null; // the box somebody is writing in with several keys for one letter, as many scripts and most phones do: it is left alone until the letter is there
  const texts = new Map(), parted = new Map(), past = new Map(), key = (id, f) => id + '.' + f, box = (e) => e?.tagName === 'TEXTAREA' || (e?.tagName === 'INPUT' && /^(text|search)$/.test(e.type));
  const fit = (el, x) => (el.tagName === 'INPUT' ? x.replace(/[\r\n]/g, '') : x.replace(/\r\n?/g, '\n')); // what a box makes of a text: one line has no breaks. Nobody typed that, so it is not a change
  const shownIn = (id, f) => { const x = shelf(kindOf(id)).get(id)?.[f]; return typeof x === 'string' ? x : x == null ? '' : String(x); };
  function aged(id, f, value) { const k = key(id, f); if (!past.has(k)) { if (past.size > 2000) past.clear(); past.set(k, Object.assign([], { id, f })); } const l = past.get(k); l.push({ until: clock(), value: value ?? '' }); while (l.length > 400 || (l.length > 40 && l.length * (value?.length ?? 0) > 2e6)) l.shift(); }
  const valueAt = (id, f, t) => past.get(key(id, f))?.find((x) => x.until >= t)?.value ?? shownIn(id, f);
  /** The texts that were just this at that time, or ever since if none is given, of records that are still there or gone since: [id, field]. */
  const madeOf = (x, t = null) => { const out = [], is = (id, f) => { if ((t === null ? [shownIn(id, f), ...(past.get(key(id, f)) ?? []).map((h) => h.value)] : [valueAt(id, f, t)]).some((v) => flat(v) === flat(x))) out.push([id, f]); }; for (const rows of kinds.values()) for (const [id, r] of rows) for (const f of Object.keys(r)) if (f !== 'id' && f[0] !== '$' && (typeof r[f] === 'string' || past.has(key(id, f)))) is(id, f); for (const { id, f } of past.values()) if (!shelf(kindOf(id)).has(id)) is(id, f); return out; };
  /** What a box had, and when: a piece that waits for a pause writes that, though what others typed may have come into the box since. */
  function keepWhat(b, value) { if (b.had.at(-1)?.value === value) return; b.had.push({ value, at: clock() }); while (b.had.length > 80 || (b.had.length > 3 && b.had.length * value.length > 2e6)) b.had.shift(); }
  const hadIt = (b, x) => b.had.findLastIndex((h) => h.value === x && clock() - h.at < 10_000);
  /** Whether a piece writes by itself what somebody types in this box: while they type, or at a pause. It does not when a button, Enter or going away from the box makes it write, be it a moment later. */
  let pressed = { at: -1e9, el: null }; const letters = new WeakMap(), byItself = (why, el) => (!why || /^(input|compositionend|message|load)$/.test(why)) && !(pressed.at > (letters.get(el) ?? -1e9) && pressed.el !== el);
  /** Whether this write is what somebody is typing into a text field, or typed there a moment ago. Then it is sent as typing. Gives what the record has now, for the piece; null if it is any other write.
   * What is saved by a button is one: it stays one change, together with whatever else is written then. `from` is told what the text in the box was made from, so that what others typed meanwhile stays. */
  function typed(id, f, x, from) {
    const why = W.event?.type, calm = !why || /^(input|compositionend|change|blur|focusout|message|load)$/.test(why); // otherwise a button or a form writes it, not the typing
    for (const b of texts.values()) if (b.id === id && b.f === f) {
      const { value } = b.el, late_ = calm && value === b.local, short = late_ && value !== x && value.trim() === x; if (value !== x && !short && !(late_ && hadIt(b, x) >= 0)) continue;
      if (!b.live && !byItself(why, b.el)) { const text = short ? x : value; from(b.base, text); Object.assign(b, { raw: text, base: fit(b.el, text), given: fit(b.el, text), local: value, waits: null }); drafts.delete(b.el); return null; }
      b.local = value; b.given = short ? x : value; b.live = true; soon(b, true); return short ? x : here(b); // many write it without the space that somebody has just typed at the end
    }
    if (!calm) return null; const known = why === 'input' || shelf(kindOf(id)).has(id), here_ = why === 'input' ? W.event.target : D.activeElement, holds = (e) => box(e) && e.value === x && drafts.get(e)?.now === x, mine = (e) => { const d = drafts.get(e); return d.of ? d.of === key(id, f) : d.was === fit(e, valueAt(id, f, d.at)); };
    const el = known && [here_, ...(why === 'input' ? [] : drafts.keys())].find((e) => holds(e) && mine(e)), gone = el ? null : parted.get(key(id, f)), i = gone && clock() - gone.left < 5000 ? hadIt(gone, x) : -1; // the box is not there any more, and the piece saves what was in it last. Unless somebody has just typed that in the box that is there now
    if (i >= 0) { if (i > hadIt(gone, gone.given)) { call('type', [id, f, x, gone.given, null]).catch(() => {}); gone.given = x; } return x; } if (!known) return null;
    if (el) { const d = drafts.get(el), old = texts.get(el), own = byItself(why, el); if (old) release(old); if (!own) { from(d.was, x); drafts.delete(el); keepWhat(bind(el, id, f, x), x); return null; } const b = bind(el, id, f, d.of ? d.raw : valueAt(id, f, d.at), d.was, true); b.local = b.given = x; keepWhat(b, x); soon(b, true); return x; }
    if (holds(here_) && shelf(kindOf(id)).has(id) && !texts.has(here_)) { drafts.delete(here_); keepWhat(bind(here_, id, f, x, x, byItself(why, here_)), x); } return null; // it showed something else until now, and is written as a whole. From here on it shows this
  }
  /** `live`: the piece writes what is typed there, by itself. In others, with a button to save, it is nobody's business before that button is pressed. */
  const bind = (el, id, f, raw, base = fit(el, raw), live = false, said = false) => { const b = { el, id, f, raw, base, local: base, given: base, had: [], sent: null, live, said, timer: null, marks: [] }; texts.set(el, b); return b; };
  /** Somebody goes into a box that shows a field of the record it stands in: what others type there appears in it from now on. */
  function settle(el) { const id = box(el) && !texts.has(el) && !drafts.has(el) && el.value && el.closest('[data-record]')?.dataset.record, r = id && kinds.get(kindOf(id))?.get(id); if (!r) return; const all = Object.keys(r).filter((f) => f !== 'id' && f[0] !== '$' && typeof r[f] === 'string' && fit(el, r[f]) === el.value); if (all.length === 1) bind(el, id, all[0], r[all[0]]); }
  /** Sends what was typed: soon, and not for every letter. */
  function soon(b, first = false) { // with others in the same text, a few times a second; with others elsewhere, less often: each time is one more change that stays. Alone, at a pause, or after four seconds without one
    const now = clock(), calm = b.wait > 700; b.since ??= now; if (b.sent !== null || (b.timer !== null && !calm)) return; if (b.timer !== null) clearTimeout(b.timer);
    b.timer = late(() => { b.timer = null; pass(b); }, first && !b.wait ? 30 : calm ? Math.max(0, Math.min(b.wait, b.since + 4000 - now)) : b.wait ?? 300);
  }
  let tellPlace = () => {}; // tells the others where the cursor is: also once the canvas knows the last letters, for a place is said by the letter it is beside
  function pass(b) {
    const { el } = b; if (!b.said && el.value !== b.local) return release(b); // the piece has put something else there: that is not typed
    if (b.timer !== null) { clearTimeout(b.timer); b.timer = null; } const value = b.said ? el.value : b.given; if (b.sent !== null || value === b.base || composing === el) return; b.sent = value; b.since = null;
    call('type', [b.id, b.f, value, b.base, D.activeElement === el && value === el.value ? el.selectionEnd : null]).then((r) => { b.wait = r.wait; if (texts.get(b.el) !== b) return; if (!b.said && b.el.value !== b.local) return release(b); const sent = b.sent; b.sent = null; meet(b, sent, r.text); show(b); tellPlace(); }, () => { b.sent = null; if (texts.get(b.el) !== b) return; b.el.value = b.raw; b.base = b.local = b.given = b.el.value; drafts.delete(b.el); if (desk?.a === b.el) note(); show(b); });
  }
  /** What is typed here and what came in, put together. `was` is what both began with. */
  function meet(b, was, raw) {
    const { el } = b, mine = el.value, now = fit(el, raw); if (composing === el) { b.waits = raw; b.base = was; return; } b.raw = raw; b.base = now; b.waits = null;
    const on = D.activeElement === el, { text, places } = mine === now ? { text: mine } : weave(was, mine, now, on ? [el.selectionStart, el.selectionEnd] : []); b.given = b.said || b.given === mine ? text : b.given === was ? now : weave(was, b.given, now).text;
    if (text !== mine) { const { scrollTop, selectionDirection } = el, due = unsaid(el); el.value = text; if (due) owed.set(el, text); if (on) el.setSelectionRange(places[0], places[1], selectionDirection); if (desk?.a === el) note(); el.scrollTop = scrollTop; if (el.style.height && el.tagName === 'TEXTAREA') { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } } // it grows with what is in it, if the piece made it so
    b.local = text; const d = drafts.get(el); if (d) { if (text === now) drafts.delete(el); else Object.assign(d, { was: now, raw, of: key(b.id, b.f), at: clock(), now: text }); } if ((b.said ? text : b.given) !== now) soon(b); // what is typed is counted from what the canvas has by now, or it would be sent twice
  }
  /** The canvas has something else in this field now. Returns what the piece should see there. */
  function arrived(b, now) { if (!b.el.isConnected || (b.el.value !== b.local && !b.said)) { release(b); return now; } if (b.sent === null) meet(b, b.base, now); else b.raw = now; return here(b, now); }
  const here = (b, now = b.raw) => (!b.live || b.el.value === b.base ? now : b.el.value); // with what is typed and not sent yet
  const show = (b) => { const r = shelf(kindOf(b.id)).get(b.id), now = here(b); if (r && r[b.f] !== now) lay(b.id, { ...r, [b.f]: now }); paint(b); };
  /** This field now shows something else, or is gone. What was meant for the canvas before that is still sent. */
  function release(b) {
    texts.delete(b.el); if (b.timer !== null) { clearTimeout(b.timer); b.timer = null; } b.marks = []; paint(b); if (b.said) b.given = b.local; if (b.given !== (b.sent ?? b.base)) call('type', [b.id, b.f, b.given, b.sent ?? b.base, null]).catch(() => {});
    if (b.said) return; b.left = clock(); if (parted.size > 40) parted.clear(); parted.set(key(b.id, b.f), b); const r = shelf(kindOf(b.id)).get(b.id); if (b.local !== b.given && r?.[b.f] === b.local) lay(b.id, { ...r, [b.f]: b.given === b.base ? b.raw : b.given }); // what the piece never wrote is not in the record either
  }
  /** The record that this is a text of is gone. What was typed in it before that goes along with it, and does not bring it back: if somebody takes that back, it is all there. What is typed from now on does bring it back, with all that stands in the field by then. */
  function orphan(b) {
    const { el, id, f, said, live, local, had } = b, from = b.sent ?? b.base, given = said ? el.value : b.given; if (b.timer !== null) { clearTimeout(b.timer); b.timer = null; } b.marks = []; paint(b);
    if (given !== from) call('type', [id, f, given, from, null, true]).catch(() => {}); if (said) { el.value = ''; if (desk?.a === el) note(); bind(el, id, f, '', '', true, true); } else Object.assign(bind(el, id, f, given, given, live), { local, had });
  }
  /** Many a tool waits for a pause before it writes what somebody types. By then the row that they typed in may be gone, whoever took it away: that must not bring it back either. */
  const parting = new Map(), parts = (e, now = e.isContentEditable ? [e.textContent, e.innerHTML] : [e.value]) => { for (const x of now) if (flat(x)) parting.set(flat(x), clock()); if (parting.size > 100) parting.delete(parting.keys().next().value); };
  function tooLate(id, fields) {
    const why = W.event?.type; if (fields.$gone !== undefined || shelf(kindOf(id)).has(id) || (why && !/^(input|compositionend|change|blur|focusout|message|load)$/.test(why))) return false;
    for (const [f, x] of Object.entries(fields)) { if (typeof x !== 'string' || !past.has(key(id, f))) continue; const b = parted.get(key(id, f)), now = clock(); if (!(b && now - b.left < 5000 && hadIt(b, x) >= 0) && !(now - (parting.get(flat(x)) ?? -1e9) < 5000)) continue; if (!b || hadIt(b, x) > hadIt(b, b.given)) call('type', [id, f, x, b?.given ?? past.get(key(id, f)).at(-1).value, null, true]).catch(() => {}); if (b) b.given = x; return true; } return false;
  }
  // Bound ticks reflect an existing boolean. Never seed a missing record, or
  // carry a pending choice from an ordinary checkbox into a new binding.
  const flags = new Map();
  function flag(el) {
    const old = flags.get(el);
    if (old) { old.off(); flags.delete(el); el.disabled = old.disabled; }
    if (!el.matches('input[type=checkbox][data-field]')) return;
    ticked.delete(el);
    const [, id, field] = /^([a-z][a-z0-9_-]{0,59}:.+)\.([a-zA-Z][\w-]*)$/.exec(el.dataset.field) ?? [];
    const disabled = el.disabled;
    const show = (row) => {
      const value = row?.[field];
      el.disabled = disabled || typeof value !== 'boolean' || ['out', 'viewer'].includes(info.me.role);
      el.indeterminate = typeof value !== 'boolean'; el.checked = value === true;
    };
    const binding = { id, field, show, disabled, off() {} };
    flags.set(el, binding);
    if (!id || id.startsWith('file:')) { binding.id = null; show(null); return; }
    binding.off = space.watch(id, show);
  }
  /** <textarea data-text="note:x.body">: filled, saved and shared without another line of code. */
  function attach(el) {
    const [, id, f] = /^([^\s:]+:.*)\.([^.]+)$/.exec(el.dataset.text ?? '') ?? [], old = texts.get(el); if (old && old.said && old.id === id && old.f === f) return; if (old) release(old); if (!id || !box(el)) return;
    const { base } = bind(el, id, f, shownIn(id, f), undefined, true, true); if (el.value !== base) el.value = base; if (el.style.height && el.tagName === 'TEXTAREA') { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; }
  }
  /** Where the others are in this text. A box cannot say where a letter is, so a copy of it that nobody sees is measured. */
  const LIKE = ['fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize', 'fontFamily', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textAlign', 'textIndent', 'textTransform', 'tabSize', 'direction', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']; let glass = null;
  function paint(b) {
    glass?.querySelectorAll(`[data-of="${CSS.escape(key(b.id, b.f))}"]`).forEach((e) => e.remove()); const { el } = b; if (!b.marks.length || !el.isConnected || !el.getClientRects().length) return;
    if (!glass?.isConnected) { glass = D.createElement('div'); glass.style.cssText = 'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:2147483647'; D.documentElement.append(glass); }
    const text = el.value, r = el.getBoundingClientRect(), s = getComputedStyle(el), like = D.createElement('div'), wide = el.tagName === 'INPUT'; for (const p of LIKE) like.style[p] = s[p];
    Object.assign(like.style, { position: 'absolute', visibility: 'hidden', left: 0, top: 0, boxSizing: 'border-box', width: wide ? 'max-content' : el.clientWidth + 'px', whiteSpace: wide ? 'pre' : 'pre-wrap', overflowWrap: 'break-word' }); glass.append(like);
    const { places } = text === b.raw ? { places: b.marks.map((m) => m.to) } : weave(b.raw, b.raw, text, b.marks.map((m) => m.to)), all = b.marks.map((m, i) => ({ m, at: Math.min(places[i], text.length) })).sort((x, y) => x.at - y.at); let from = 0;
    for (const x of all) { like.append(text.slice(from, x.at), (x.el = Object.assign(D.createElement('span'), { textContent: '\u200b' }))); from = x.at; } like.append(text.slice(from) + '\u200b');
    for (const x of all) Object.assign(x, { left: x.el.offsetLeft, top: x.el.offsetTop, high: x.el.offsetHeight }); like.remove();
    for (const { m, left, top, high } of all) {
      const x = r.left + el.clientLeft + left - el.scrollLeft, y = r.top + el.clientTop + top - el.scrollTop; if (y < r.top - 2 || y + high > r.bottom + 2 || x < r.left - 2 || x > r.right + 2) continue;
      const c = D.createElement('div'), n = D.createElement('span'); c.dataset.of = key(b.id, b.f); c.style.cssText = `position:absolute;left:${x - 1}px;top:${y}px;width:2px;height:${high}px;border-radius:1px;background:${CSS.supports('color', m.color) ? m.color : 'var(--accent)'}`; n.textContent = m.name;
      n.style.cssText = `position:absolute;left:0;${y < 18 ? 'top:100%' : 'bottom:100%'};padding:1px 5px;border-radius:4px;background:inherit;color:#fff;font:600 10px/1.4 var(--font,sans-serif);white-space:nowrap`; c.append(n); glass.append(c);
    }
  }
  const repaint = () => { for (const b of texts.values()) if (b.marks.length) paint(b); };
  function shared() { // listens to what happens in text fields
    const on_ = (what, run) => D.addEventListener(what, run, true);
    happened = (list, mended) => { // `mended`: the tool was being told of something, and that is seen to
      const out = list.flatMap((m) => [...m.removedNodes]); if (!mended && list.some((m) => m.type === 'childList' && !(letter && desk?.free && desk.a.contains(m.target)))) {
        drew = true; if (letter) answer = clock(); if (idle < 2 && clock() - Math.max(typedAt, steps, due) > 900 && out.some((n) => n.matches?.('input, textarea') || n.querySelector?.('input, textarea'))) idle++; check(!!desk?.a && out.some((n) => n.contains(desk.a)));
      }
      if (out.length) { if (hand && out.some((n) => n.contains(hand.el))) hand.gone = true; for (const b of texts.values()) if (!b.el.isConnected) release(b); for (const e of drafts.keys()) if (!e.isConnected) drafts.delete(e); for (const e of scrolled) if (!e.isConnected) scrolled.delete(e); for (const e of unsaved.keys()) if (!e.isConnected) unsaved.delete(e); for (const e of ticked.keys()) if (!e.isConnected) ticked.delete(e); }
      if (out.length) for (const [el, binding] of flags) if (!el.isConnected) { binding.off(); el.disabled = binding.disabled; flags.delete(el); }
      const bindFields = (el) => { if (el.dataset.text) attach(el); if (el.hasAttribute('data-field')) flag(el); };
      for (const m of list) if (m.type === 'attributes') {
        if (!m.target.isConnected) continue;
        if (m.attributeName === 'data-text') attach(m.target);
        else if (flags.has(m.target) || m.target.hasAttribute('data-field')) flag(m.target);
      } else for (const n of m.addedNodes) if (n instanceof HTMLElement && n.isConnected) {
        bindFields(n); for (const e of n.querySelectorAll('[data-text],[data-field]')) bindFields(e);
      }
    }; eye = new MutationObserver((list) => happened(list)); eye.observe(D, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-text', 'data-field', 'type'] });
    on_('change', ({ target: el }) => {
      const bound = flags.get(el);
      if (!bound) return;
      const { id, field, show } = bound, row = id && look(id), was = row?.[field];
      if (el.disabled || el.type !== 'checkbox' || typeof was !== 'boolean' || el.dataset.field !== id + '.' + field) return show(row);
      if (el.checked !== was) change({ [id]: { [field]: el.checked } }, false, { [id]: { [field]: was } });
    });
    on_('reset', ({ target }) => later_(() => { for (const [el, b] of flags) if (el.form === target) b.show(b.id && look(b.id)); }));
    // where the cursor is: whoever goes into a field is busy there from now on, and whoever leaves it is not any more. But a field that a script has taken out of the page nobody has left
    on_('focusin', () => { if (!leaving && !mending && (!desk?.a || desk.a.isConnected)) desk = survey(); }); on_('focusout', ({ target: e }) => later_(() => { if (!leaving && !mending && e.isConnected) { happened(eye.takeRecords()); if (desk?.a === e && D.activeElement !== e) desk = survey(); } }));
    on_('selectionchange', () => { const { a, free, value, words } = desk ?? {}; if (a && D.activeElement === a && (free ? a.textContent === words : a.value === value)) note(); });
    D.addEventListener('beforeinput', ({ target: e }) => { // what is there before the first letter; and whether the piece has put something else there meanwhile
      if (e.isContentEditable && !unsaved.has(e)) unsaved.set(e, e.innerText); if (!box(e)) return; if (drafts.get(e) && drafts.get(e).now !== e.value) drafts.delete(e); let b = texts.get(e); if (b && !b.said && b.local !== e.value) { release(b); b = null; } if (b) keepWhat(b, e.value);
      if (!drafts.has(e) && (b || before.get(e)?.value !== e.value || before.get(e).of)) before.set(e, b && b.local === e.value ? { value: b.base, raw: b.raw, of: key(b.id, b.f), at: clock() } : { value: e.value, at: clock() }); // from when it has shown this
    }, true);
    for (const what of ['click', 'submit']) D.addEventListener(what, ({ target: el }) => { pressed = { at: clock(), el }; }, true); D.addEventListener('keydown', (e) => { if (keyOf(e) === 'Enter' || ctrlOf(e) || metaOf(e)) pressed = { at: clock(), el: null }; }, true);
    D.addEventListener('input', ({ target: e }) => { letters.set(e, clock()); spent.delete(e); const b = texts.get(e); if (!b) return; b.local = e.value; keepWhat(b, e.value); if (b.said) { const r = shelf(kindOf(b.id)).get(b.id); if (r) lay(b.id, { ...r, [b.f]: e.value }); soon(b, true); } paint(b); }, true);
    D.addEventListener('change', ({ target: e, isTrusted }) => { if (isTrusted && isTick(e) && !flags.has(e) && !(did.e === e && clock() - did.at < 1000)) ticked.set(e, { on: e.checked, at: clock() }); }, true);
    D.addEventListener('focusin', ({ target: e }) => settle(e), true); for (const what of ['compositionstart', 'compositionupdate']) D.addEventListener(what, ({ target: e }) => { composing = e; composed = clock(); }, true);
    D.addEventListener('compositionend', ({ target: e }) => { composing = null; if (stirred.size || feeds.size) late(tellOf, 0); /* Firefox says only after this that there is a new letter */ const b = texts.get(e); if (!b) return; b.local = e.value; keepWhat(b, e.value); if (b.waits !== null && b.waits !== undefined) { meet(b, b.base, b.waits); show(b); } if ((b.said ? b.local : b.given) !== b.base) soon(b); }, true);
    let told = null; const tell = () => { const b = texts.get(D.activeElement), now = b && D.hasFocus() ? [b.id, b.f, b.el.selectionStart, b.el.selectionEnd, b.el.value === b.raw ? null : b.el.value] : null; if (JSON.stringify(now) !== told) { told = JSON.stringify(now); send({ do: 'caret', args: now ?? [] }); } };
    let telling = null; const tellSoon = () => { telling ??= late(() => { telling = null; tell(); }, 90); }; tellPlace = tellSoon; for (const what of ['selectionchange', 'input', 'keyup', 'pointerup', 'focusin']) D.addEventListener(what, tellSoon, true);
    D.addEventListener('focusout', ({ target: e }) => { const b = texts.get(e); if (b && b.el.value === b.local) pass(b); tellSoon(); }, true); W.addEventListener('blur', tellSoon); D.addEventListener('visibilitychange', () => { if (D.hidden) for (const b of texts.values()) if (b.live && b.el.value === b.local) { b.given = b.local; pass(b); } }); // there may be no later
    for (const what of ['scroll', 'resize']) W.addEventListener(what, repaint, true);
    W.addEventListener('keydown', (e) => { if (!e.isTrusted) return; const k = keyOf(e).toLowerCase(), b = texts.get(e.target); if (!b?.live || e.defaultPrevented || !(ctrlOf(e) || metaOf(e)) || e.altKey || (k !== 'z' && k !== 'y')) return; e.preventDefault(); if (b.el.value === b.local) b.given = b.local; pass(b); send({ do: 'untype', args: [b.id, b.f, k === 'y' || e.shiftKey] }); }); // only what was typed here, by this person
  }

  /** Which record is meant. Whoever gives a whole one, as it is in a list, means that one. */
  const idOf = (x) => String(typeof x?.id === 'string' ? x.id : x);
  const space = {
    /** Every record of a kind, oldest first: [{ id, ...fields, $by, $at }]. */
    list, get: (id) => look(idOf(id)),
    /** Runs now, and again after every change by anyone. `what` is a kind ("task") or one record's id ("task:x1"). */
    watch(what, run) { const key = idOf(what), one = key.includes(':'), go = () => run(one ? look(key) : list(key)); shelf(kindOf(key)); if (!watchers.has(key)) watchers.set(key, new Set()); watchers.get(key).add(go); after(go); return () => watchers.get(key)?.delete(go); },
    /** As watch, but only the IDs. A removed ID still arrives; get then gives null. */
    watchChanges(kind, run) {
      kind = String(kind);
      if (!changes.has(kind)) changes.set(kind, new Set());
      const listeners = changes.get(kind), hear = (ids) => run(ids);
      const rows = shelf(kind); listeners.add(hear);
      if (!loading.has(kind)) after(() => hear([...rows.keys()]));
      return () => { if (listeners.delete(hear) && !listeners.size) changes.delete(kind); };
    },
    add(kind, fields = {}) { const id = `${kind}:${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join('')}`; change({ [id]: fieldsOf(fields) }, true); return id; },
    set(id, fields) { if (id && typeof id === 'object' && typeof id.id !== 'string') return change(Object.fromEntries(Object.entries(id).map(([k, v]) => [k, fieldsOf(v)]))); change({ [idOf(id)]: fieldsOf(fields ?? (typeof id === 'object' ? id : null)) }); },
    remove(id) { change({ [idOf(id)]: { $gone: true } }); },
    /** Who is here: [{ name, color, me, here, machine }]. */
    people(run) { return feed('people', run); },
    /** What was asked for and said here, from the first day on, and what came of it: [{ id, by, me, color, at, text, says, made, talk, to, state }]. */
    chat(run) { return feed('chat', run); },
    /** How this person's own requests are being worked out, live, the oldest first: [{ id, text, on, state, steps: [{ do, name, text, at, took, on, ok }] }]. */
    thinking(run) { return feed('thinking', run); },
    say(topic, data) { send({ do: 'say', args: [String(topic), clone(data ?? null)] }); },
    hear(topic, run) { const t = String(topic); if (!ears.has(t)) ears.set(t, new Set()); ears.get(t).add(run); return () => ears.get(t).delete(run); },
    /** Asks the model this person chose. { json: true } gives back a value. onText gets the words as they come. */
    async ask(prompt, { json = false, onText = null } = {}) { const text = await call('ask', [typeof prompt === 'string' ? prompt : JSON.stringify(prompt), { json }], onText); if (!json) return text; const m = /```(?:json)?\s*([\s\S]*?)```/.exec(text) ?? [null, text]; try { return JSON.parse(m[1]); } catch { const s = m[1], i = s.search(/[[{]/), j = Math.max(s.lastIndexOf(']'), s.lastIndexOf('}')); return JSON.parse(s.slice(i, j + 1)); } },
    hand: (agent, text) => call('hand', [agent, text]),
    run: (command) => call('run', [String(command)]),
    /** Heavy work: runs work(item, data) for every item, on this computer and on those of others who help, and gives all the answers in order. onPart(answer, i, { done, of, helpers, by }) as they come; by is whose computer did it, or null for this one. */
    spread(items, work, { data, onPart = null, localOnly = false, timeout = null, signal = null } = {}) {
      if (typeof work !== 'function') throw TypeError('Give the work as a function: space.spread(items, (item, data) => answer).'); const list = [...items], out = new Array(list.length), it = takeAlong(work, typeof this === 'function' ? this : W.eval, data); // `this`: how a name is looked up where the call stands (loops.mjs)
      if (timeout !== null && (!Number.isFinite(timeout) || timeout <= 0 || timeout > 2_147_483_647)) throw RangeError('Give a positive timeout in milliseconds.');
      let stopped = !!signal?.aborted;
      const job = stopped ? Promise.reject(new DOMException('Stopped.', 'AbortError')) : call('spread', [list, it.code, it.data, localOnly === true, timeout], ({ got, ...how }) => {
        for (const [i, x, by] of got) {
          if (stopped) return;
          out[i] = x; if (onPart) safely(() => onPart(x, i, { ...how, by }));
        }
      });
      const id = seq, stop = () => {
        if (stopped) return;
        stopped = true;
        send({ do: 'unspread', args: [id] });
      };
      if (!signal?.aborted) signal?.addEventListener('abort', stop, { once: true });
      const all = job.then(() => {
        if (stopped) throw new DOMException('Stopped.', 'AbortError');
        return out;
      }, (e) => {
        if (e.name !== 'AbortError') trouble(e, ' (in the work given to space.spread)');
        throw Object.assign(e, { told: true });
      }).finally(() => { stopped = true; signal?.removeEventListener('abort', stop); });
      all.stop = stop; all.partial = () => out.slice(); return all;
    },
    async fetch(url, options) {
      const { method, headers, body } = options ?? {}, verb = String(method ?? 'GET');
      const r = await call('fetch', [String(url?.url ?? url), { method: verb, headers: headers ? Object.fromEntries(new Headers(headers)) : undefined, body: body == null ? undefined : String(body) }]);
      const empty = [204, 205, 304].includes(r.status) || verb.toUpperCase() === 'HEAD';
      return new Response(empty ? null : r.body, { status: r.status, headers: r.headers });
    },
    open: (url) => send({ do: 'open', args: [String(url)] }),
    /** Files stay with the canvas. Each is a record too: { id: 'file:…', name, type, size }. */
    addFile: (file, name) => { const b = file instanceof Blob ? file : new Blob([typeof file === 'string' || ArrayBuffer.isView(file) || file instanceof ArrayBuffer ? file : JSON.stringify(file)]); return call('file', [b, String(name ?? b.name ?? 'file')]); },
    openFile: (id) => call('bytes', [idOf(id)]), saveFile: (id) => send({ do: 'save', args: [idOf(id)] }),
    // the canvas itself
    build: (text, { piece: target = null, mine = false, once = null } = {}) => call('build', [String(text), target, mine === true, once]),
    stop: (id) => send({ do: 'stop', args: [id] }), panel: (what) => send({ do: 'panel', args: [String(what)] }), // opens the canvas's own settings: people, model, machines, back
    work: (run) => feed('work', run), pieces: (run) => feed('pieces', run), camera: (run) => feed('camera', run), theme: (run) => feed('theme', run),
    place: (id, where) => call('place', [String(id), clone(where)]), close: (id) => call('close', [String(id)]), show: (id) => call('show', [String(id)]), aim: (id = null) => call('aim', [id === null ? null : String(id)]), use: (name) => call('use', [String(name)]),
    style: (tokens) => call('style', [clone(tokens)]),
  };
  function feed(what, run) {
    let f = told.get(what);
    if (!f) {
      f = { runs: new Set(), id: what === 'thinking' ? ++seq : undefined };
      told.set(what, f); send({ do: 'feed', args: [what, f.id] });
    }
    f.runs.add(run);
    if (f.now !== undefined) safely(() => run(clone(f.now)));
    return () => {
      const removed = f.runs.delete(run);
      if (removed && f.id && !f.runs.size) {
        told.delete(what); send({ do: 'unthink', args: [f.id] });
      }
      return removed;
    };
  }
  /** The canvas is told only what is different. All the rest may be newer there: this may be a version that has begun while somebody was still busy in the one before. */
  const hold = (all, more) => { if (JSON.stringify(all).length >= 500_000) throw hush(new DOMException('This is too much to keep for one person (500 KB at most). What is for everyone goes into space.set, and files into space.addFile.', 'QuotaExceededError')); info.kept = all; send({ do: 'keep', args: [more] }); };
  const piece = {
    keep(state) { const more = clone(state) ?? {}; hold({ ...info.kept, ...more }, more); },
    change: (text) => call('build', [String(text), info.id]),
    size: (w, h) => call('place', [info.id, { w, h }]), rename: (name) => call('rename', [String(name)]),
  };

  // --- trouble: said to the host in words, so a person can read it and a model can fix it
  const wordsOf = (e) => (e?.name && e?.message ? `${e.name}: ${e.message}` : String(e?.message ?? e)).replace("Failed to execute 'write' on 'Document': ", '');
  function trouble(e, more = '') { if (notes++ > 40) return; send({ trouble: wordsOf(e) + more, line: where(e) }); }
  /** Where in the tool it went wrong: the innermost place in its own code. Its scripts are told from this one by a name (Chrome), by having been written into the page (Firefox) or by their address (Safari). */
  let page = placed(''), top = 0; // `top`: how many lines this browser counts above the tool
  const where = (e, n = 0) => { const { stack = '' } = Object(e), own = /(?:tool\.js|injectedScript|blob:null\/[\w-]+):(\d+)/.exec(stack); return own ? page.line(own[1] - top) : n && (!stack || e?.name === 'SyntaxError') ? page.line(n - top) : null; };
  /** Safari says no more than “Script error.” about what goes wrong outside the tool's own scripts: in an onclick="…", and in the functions it has from here, when it asks something of them that they cannot do. No model could mend that.
   * So whatever leaves one of these is written down on its way out, and said when the browser has only that to say. */
  function speakUp(code) {
    for (const o of [space, piece]) for (const [name, { value: f }] of Object.entries(Object.getOwnPropertyDescriptors(o))) if (typeof f === 'function') o[name] = function (...a) { try { return f.apply(this, a); } catch (e) { throw hush(e); } };
    const done = new WeakSet(); for (const what of new Set([...code.matchAll(/\bon([a-z]{3,24})\s*=/gi)].map(([, x]) => x.toLowerCase()))) W.addEventListener(what, (e) => {
      for (const el of e.composedPath()) { const name = 'on' + what, js = el.nodeType === 1 && el.getAttribute(name); if (!js) continue; hush(SyntaxError(`${name}="${js.slice(0, 100)}" cannot be read as JavaScript.`)); const f = el[name]; hushed = null; if (done.has(f)) continue; if (typeof f !== 'function') { el[name] = null; /* or it would be read, and fail, once more */ continue; } const g = function (e) { try { return f.call(this, e); } catch (x) { throw hush(x); } }; done.add(g); el[name] = g; }
    }, true);
  }
  const REACH = { 'script-src-elem': 'Libraries must be classic <script src="https://cdn.jsdelivr.net/..."></script> tags in the HTML of the piece, not added later and not modules.', 'connect-src': 'Use await space.fetch(url) to reach the web.', 'form-action': 'A form cannot send anywhere: handle its submit event and call event.preventDefault().' };
  // --- a tool may move the cursor within itself while the person is in it, and may not fetch them over from where they are typing: not when it starts, not while it is
  // tried out unseen, and not when somebody else changes something in it. Newer browsers can forbid that to a frame by themselves; see frame.mjs.
  let gone = true, asked = -1e9; const inIt = () => D.hasFocus() || (!gone && active()) || clock() - asked < 500;
  (function manners() {
    const only = (o, name, else_) => { const f = o?.[name]; if (typeof f === 'function') o[name] = function (...a) { return inIt() ? f.apply(this, a) : else_?.call(this, f, a); }; }, quietly = function (f, a) { const was = this.inert; this.inert = true; try { return f.apply(this, a); } finally { this.inert = was; } };
    for (const K of [W.HTMLElement, W.SVGElement, W.MathMLElement]) only(K?.prototype, 'focus'); only(W, 'focus'); for (const K of [W.HTMLInputElement, W.HTMLTextAreaElement]) only(K.prototype, 'select', function () { try { this.setSelectionRange(0, this.value.length); } catch { /* has no text to select */ } });
    // A clock in a tool draws it anew without being asked. But a timer that a letter has set going is the answer to that letter, as the search that begins once somebody has stopped typing. And one that it has set when it was told of a change
    // draws that change, however late it comes: a slow computer takes its time.
    for (const name of ['setTimeout', 'setInterval', 'requestAnimationFrame']) { const real = W[name].bind(W); W[name] = (run, ...more) => { if (typeof run !== 'function') return real(run, ...more); const by = letter || echo, from = !by && leaving && name !== 'setInterval' ? clock() : -1e9; return real((...x) => { began = 0; /* what ran before has ended */ beat = !by; echo = by; if (from > -1e9) laterAt = clock(); if (from > steps) due = clock(); try { run.apply(W, x); } finally { later_(() => { echo = false; }); } }, ...more); }; }
    for (const name of ['show', 'showModal']) only(W.HTMLDialogElement?.prototype, name, quietly); for (const name of ['showPopover', 'togglePopover']) only(W.HTMLElement.prototype, name, quietly);
  })();

  function listen() { // a new document forgets who listened to the old one
    // A field that is taken out of the page is told by Chrome that somebody has finished writing there and has gone. Many a tool saves it then, half written. But they go on in a moment, in the same field drawn anew.
    for (const what of ['change', 'blur', 'focusout']) W.addEventListener(what, (e) => { if (what === 'change' && isTick(e.target)) return; if (mending && what === 'change' && e.isTrusted) return e.stopImmediatePropagation(); /* the cursor is only being put where it belongs: nobody has finished writing */ const d = leaving ?? (desk?.a === e.target && !mending && e.isTrusted && !e.relatedTarget && D.hasFocus() && !acted(desk) && inScript() ? desk : null); if (!d?.a || e.target !== d.a) return; e.stopImmediatePropagation(); if (d.told.push(what) === 1 && !leaving) later_(() => goneBy(d)); }, true);
    W.addEventListener('input', (e) => { typedAt = clock(); typedIn = e.target; beat = false; if (e.isTrusted) { letter = true; late(() => { letter = false; }, 0); if (isBlind(e.target)) worked(e); } if (desk?.a === e.target) note(); }, true); // before anybody else hears of it, for the tool may draw itself anew then
    W.addEventListener('input', ({ target: e }) => { const list = eye?.takeRecords(); if (list?.length) happened(list); letter = false; const x = drafts.get(e); if (x && e.value) x.now = e.value; if (desk?.a === e) note(); }); // and once it has made something of it, as capitals
    W.addEventListener('change', ({ target: e }) => { judge(); if (e === picked?.e) picked.until = clock() - keyed < 500 && !/^(select-one|color)$/.test(e.type) ? clock() + 1500 : 0; owed.delete(e); asOf.set(e, clock()); }, true); W.addEventListener('blur', ({ target: e }) => { judge(); if (e === picked?.e) picked = null; pay(e); }, true); W.addEventListener('keypress', (e) => { if (e.isTrusted && keyOf(e) === 'Enter' && e.target.tagName === 'INPUT' && !e.defaultPrevented) pay(e.target); });
    const on = (what, run, how) => W.addEventListener(what, (e) => { if (e.isTrusted) run(e); }, how); // what a tool makes up itself is its own affair
    // A click that a script makes, also ours while we try a tool out, does what it does, but brings the cursor nowhere: not into the field of a label, nor into what the browser opens by itself.
    W.addEventListener('click', (e) => { if (e.isTrusted || inIt()) return; const b = e.target.closest?.('button'); for (const x of [e.target.closest?.('label')?.control, b?.commandForElement, b?.popoverTargetElement]) if (x && !x.inert) { x.inert = true; queueMicrotask(() => { x.inert = false; }); } }, true);
    // Enter and Escape that only end a letter made of several keys, as in Japanese or Chinese, reach no tool: many would send what is half written, or throw it away. Safari tells it by the old number alone.
    W.addEventListener('keydown', (e) => { if ((e.isComposing || e.keyCode === 229) && /^(Enter|Escape|Tab|Arrow)/.test(e.key)) e.stopImmediatePropagation(); }, true);
    for (const what of ['pointerdown', 'mousedown']) on(what, (e) => { if (!desk?.a?.contains(e.target)) steps = clock(); }, true);
    on('keydown', (e) => { check(); const k = keyOf(e), way = /^(Arrow(Up|Down)|Page)/.test(k); if (k === 'Escape') quit = clock(); if (/^(Enter|Escape|Tab|F\d)/.test(k) || (way && !(e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) || ((ctrlOf(e) || metaOf(e)) && k.length === 1 && !/[acvxyz]/i.test(k))) steps = clock(); }, true);
    on('keydown', (e) => { // where the cursor goes in a field that does not tell
      const k = keyOf(e), held = ctrlOf(e) || metaOf(e) || e.altKey, n = isBlind(e.target) ? enter(e.target) : null; if (k === 'Tab') tabbed = clock(); if (!n) return; if (!holdsStill(n.e)) { n.words = n.e.value; n.reset = true; } known = clock(); const end = n.words.length, way = { ArrowLeft: -1, ArrowRight: 1 }[k];
      if (k.toLowerCase() === 'a' && (ctrlOf(e) || metaOf(e))) n.all = true; else if (held || e.shiftKey || /^(Arrow|Page|Home|End)/.test(k)) { const plain = !held && !e.shiftKey; n.at = !plain ? null : k === 'Home' ? 0 : k === 'End' ? end : !way ? null : n.all ? (way < 0 ? 0 : end) : n.at === null ? null : Math.min(end, Math.max(0, n.at + way)); n.all = false; }
      else if (n.reset && (n.all || n.at !== null) && (k.length === 1 || /^(Backspace|Delete|Unidentified|Process)$/.test(k))) place(n.e, n.all ? 0 : n.at, n.all ? end : n.at); // before the letter comes
    }, true);
    let down_ = 0; on('pointerdown', (e) => { down_ = e.clientX; if (blind.e === e.target) { blind.at = null; blind.all = false; known = clock(); } }, true); on('click', (e) => { if (blind.e !== e.target || !isBlind(e.target)) return; known = clock(); const p = e.detail === 1 && Math.abs(e.clientX - down_) < 4 ? D.caretPositionFromPoint?.(e.clientX, e.clientY) : null; blind.all = e.detail > 1; blind.at = p?.offsetNode === e.target ? p.offset : null; }, true);
    D.addEventListener('selectionchange', () => { if (blind.e === D.activeElement && clock() - known > 300) { blind.at = null; blind.all = isAll(blind.e); } }, true); // moved in a way that no key tells of, as with a finger
    let tab = -1e9, key_ = -1e9, press_ = -1e9, used = -1e9, heard = false; for (const what of ['pointerdown', 'mousedown', 'keydown', 'input']) on(what, () => { used = clock(); }, true); // the last time that somebody did something in here
    on('keydown', (e) => { if (caret) resume(); hauls = false; key_ = clock(); if (keyOf(e) === 'Tab' && !ctrlOf(e) && !metaOf(e) && !e.altKey) tab = key_; }, true); on('pointerdown', () => { press_ = clock(); heard = true; held_ = 1; hauls = false; caret = null; }, true); on('pointermove', () => { if (held_) held_ = 2; }, true); on('pointerup', () => { held_ = 0; }, true); on('pointercancel', () => { heard = false; held_ = 0; }, true);
    // What the mouse goes down on gets the click, if it does not move until it is let go, and so does what the space bar goes down on. Others change things meanwhile, and what was pressed may be drawn anew by then, put back into its list or further
    // down: no browser makes a click of that, or it says that the whole list was clicked. In a list that several people work in, one press in ten would do nothing. And one alone who changes a text and presses a button right after that has left the field
    // by pressing: if the tool saves it then and draws itself anew, the button is another one when the mouse is let go.
    let up_ = null, keyed = -1e9, fingers = false; const tickOf = (e) => [e, e.closest?.('label')?.control].find(isTick), full = (e) => `${e.tagName} ${e.getAttributeNames().map((a) => `${a}=${e.getAttribute(a)}`).join(' ')} ${tickOf(e)?.checked ?? ''} ${flat(e.textContent)}`.replace(/\d+/g, '0');
    const press = (el, e) => { if (!el || el.closest(':disabled')) return; const { clientX, clientY, screenX, screenY, ctrlKey, shiftKey, altKey, metaKey } = e; el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: W, detail: e.type === 'keyup' ? 0 : 1, clientX, clientY, screenX, screenY, ctrlKey, shiftKey, altKey, metaKey })); };
    /** Whether nobody has changed anything since this press, and the tool has not drawn anything since that it had been told before. */
    const alone = (h) => Math.max(outside, laterAt) < h.at;
    /** What the tool has done by itself for this very press is left as it is. That is asked before anybody is told that a field was left, for what comes of that is another matter. */
    const judge = (h = hand) => { if (!h || h.judged) return; h.judged = true; const calm = alone(h); if (((h.gone || !h.el.isConnected) && calm) || (h.key && h.e.defaultPrevented)) { h.own = true; if (hand === h) hand = null; } else if (h.el.isConnected && calm) h.spot = h.el.getBoundingClientRect(); };
    /** The cursor goes to the letter that was pressed. */
    const toLetter = (b, x, y) => { try { const p = D.caretPositionFromPoint?.(x, y); if (p && b.contains(p.offsetNode)) { if (b.isContentEditable) W.getSelection().collapse(p.offsetNode, p.offset); else place(b, p.offset, p.offset); } } catch { /* no letters in it */ } };
    /** The cursor goes into the field that somebody was on the way to when the tool drew it anew: to the letter they have pressed on or, if they came with the Tab key, with all of it marked, as browsers do. */
    const arrive = (r, e) => { const b = r && (r.sure || isText(r.e)) ? r.e : null, on = D.activeElement; if (!b || (on && on !== D.body)) return; b.focus({ preventScroll: true }); if (D.activeElement !== b) return; if (e.type === 'keydown') b.select?.(); else toLetter(b, e.clientX, e.clientY); };
    const taken = (el, more) => {
      const see = eyes(), find = recall(el, see), was = full(el), h = { ...more, el, see, find, was, at: clock(), gone: false, spot: el.getBoundingClientRect(), again: () => { // what this is by now. Null: it is gone, or it says something else
        if (el.isConnected && (!find || alone(h))) return el; const s = eyes(see.names), r = find?.(s), right = r?.sure === 2 && full(r.e) === was ? r.e : null; if (!el.isConnected) return right;
        return r?.e === el || find.stays(s) ? el : right ?? (r?.sure || find.taken(s) ? null : el); // many a tool uses the same button again for another row
      } }; return h;
    };
    const goes = (e, more) => {
      const el = e.target, h = hand = taken(el, { ...more, e }), now = () => h.find?.(eyes(h.see.names)); late(() => { judge(h); if (!h.own && !h.key && !el.isConnected && (isText(el) || el.isContentEditable)) arrive(now(), e); }, 0);
    };
    // Nobody sees what others have changed and acts on it within a quarter of a second. Whoever presses that soon means what the mouse stood on before: a list may have moved since then, and another row is under the mouse
    const SOON = 250; let over = null, aims = [], rest_ = 0;
    /** What the mouse stands on, just before others change something. */
    aim = () => {
      const t = clock(); aims = aims.filter((h) => t - h.at < SOON); if (!over || held_ || t < rest_) return; const e = D.elementFromPoint(over[0], over[1]); if (!e || isText(e) || e.isContentEditable || !(e.closest('button, a[href], label, summary, input, [role], [onclick]') || getComputedStyle(e).cursor === 'pointer')) return;
      aims.push(taken(e, { x: over[0], y: over[1] })); rest_ = clock() + 10 * (clock() - t); // in a long list that takes its time
    };
    /** What is pressed, then: null if that is gone, or if it says something else since a moment that is too short for anybody. */
    const meant = (e) => {
      const t = clock(), h = aims.find((h) => t - h.at < SOON && Math.hypot(e.clientX - h.x, e.clientY - h.y) < 6); aims = []; if (!h?.find) return e.target; const s = eyes(h.see.names), r = h.find(s), x = e.target.closest(h.el.tagName) ?? e.target;
      if (r?.sure === 2 && full(r.e) === h.was) { const { x: l, y: o, right, bottom } = r.e.getBoundingClientRect(); return e.clientX >= l && e.clientX <= right && e.clientY >= o && e.clientY <= bottom ? e.target : r.e; }
      return h.find.other(s, x) || (full(x) !== h.was && t - h.at < (tickOf(x) ? SOON : 120)) ? null : e.target;
    };
    const comes = (e) => { const h = hand; hand = null; if (!h || (!h.key && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 5)) return; up_ = h; late(() => { if (up_ !== h) return; up_ = null; if (h.none) return; const el = h.again(); if ((h.lost || h.gone || el !== h.el) && !(h.key && e.defaultPrevented)) press(el, e); }, 0); };
    /** A press here of which only the page around has heard: on a computer with a lot to do, the browser does not know for a moment that this tool stands there. That it was let go (`up`) may be heard here again, or there as well. */
    struck = ([x, y], up) => {
      if (up) return comes({ type: 'mouseup', clientX: x, clientY: y }); const e = D.elementFromPoint(x, y), b = e?.closest('a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]');
      send({ down: true }); asked = press_ = used = clock(); caret = null; if (b) b.focus({ preventScroll: true }); else D.activeElement?.blur?.(); if (b && (isText(b) || b.isContentEditable)) toLetter(b, x, y); else if (e) goes({ type: 'mousedown', target: e, clientX: x, clientY: y }, { x, y, lost: true });
    };
    on('pointerdown', (e) => { hand = up_ = null; fingers = e.pointerType !== 'mouse'; if (fingers || e.button) return; const { clientX: x, clientY: y } = e, to = meant(e), lost = to !== e.target; goes(lost && to ? { type: e.type, target: to, clientX: x, clientY: y } : e, { x, y, lost, none: !to }); }, true); on('pointerup', (e) => { if (fingers) return; if (hand?.key) hand = null; comes(e); }, true);
    on('mousedown', (e) => { if (fingers && !e.button) goes(e, { x: e.clientX, y: e.clientY }); }, true); on('mouseup', (e) => { if (fingers) comes(e); }, true); // a finger leaves a field only with these, which come together when it goes up again
    on('keydown', (e) => { if (e.repeat) return; hand = up_ = null; if (keyOf(e) === ' ' && e.target.matches?.('button, summary, input:is([type=button], [type=submit], [type=reset], [type=image], [type=checkbox], [type=radio])')) goes(e, { key: true }); }, true); on('keyup', (e) => { if (hand?.key && keyOf(e) === ' ') comes(e); }, true);
    on('keydown', (e) => {
      const a = D.activeElement, step = e.shiftKey ? -1 : 1; if (keyOf(e) !== 'Tab' || ctrlOf(e) || metaOf(e) || e.altKey || !(isText(a) || a?.isContentEditable)) return;
      const all = [...D.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]')]; let i = all.indexOf(a) + step; while (all[i] && (all[i].tabIndex < 0 || all[i].matches(':disabled') || !all[i].getClientRects().length)) i += step;
      const next = all[i], see = eyes(), find = next && recall(next, see); if (find) late(() => { if (!e.defaultPrevented && !next.isConnected) arrive(find(eyes(see.names)), e); }, 0);
    }, true);
    // somebody is choosing: with the mouse or a finger, or with a key that opens the list, or by typing a day or a time, one part of it after the other
    const PICKS = 'select:not([multiple], [size]), input:is([type=color], [type=date], [type=time], [type=datetime-local], [type=month], [type=week])', picks = (e, ms) => { picked = e?.matches?.(PICKS) && loses.get(sign(e)) !== false ? { e, until: clock() + ms } : null; };
    on('mousedown', (e) => { if (!e.button) picks(e.target, 20_000); }, true); on('keydown', (e) => { keyed = clock(); const k = keyOf(e), list = e.target.tagName === 'SELECT'; if (/^(Escape|Enter|Tab)$/.test(k)) picked = null; else if (!list || k === ' ' || (e.altKey && /^Arrow/.test(k))) picks(e.target, list || k === ' ' ? 20_000 : 1500); }, true);
    on('click', (e) => {
      const h = up_, el = h?.again(); up_ = null; if (!h) return; if (h.none) { e.stopImmediatePropagation(); return e.preventDefault(); } if (h.lost) { /* the browser means what lies there now */ } else if (e.target === h.el) { if (el === h.el) return; } else {
        if (h.key || !e.target.contains?.(h.el)) return; const { x, y, right, bottom } = h.spot, now = h.el.getBoundingClientRect(), moved = Math.hypot(now.x - x, now.y - y), still = e.clientX >= x && e.clientX <= right && e.clientY >= y && e.clientY <= bottom;
        if (el === h.el && (moved < 1 || (moved < 8 && !still))) return; // it is where it was, and the mouse has gone off its edge, or onto something that the tool has opened there
      }
      e.stopImmediatePropagation(); e.preventDefault(); press(el, e);
    }, true);
    on('mousedown', ({ target }) => { if (barred) late(() => leftIt(target), 0); }, true); on('mousedown', ({ target }) => leftIt(target)); // after the tool has heard of the press, as when a field is really left
    on('mousedown', () => { if (!heard) { press_ = clock(); down(); } heard = false; }, true); // the only word of a press, where a browser tells the see-through layer on top of a finger instead of this tool
    // whoever goes about with the keyboard is led to where they are. The browser may have scrolled by then
    on('focusin', ({ target: e }) => { if (e !== stood) caret = null; if ((gone ? clock() - asked > 500 : clock() - key_ < 500) && clock() - press_ > 700) late(() => { if (D.activeElement !== e) return; const r = e.getBoundingClientRect(); send({ lead: [r.left, r.top, r.right, r.bottom] }); }, 30); tab = -1e9; /* it has led here, and not out of here */ }, true); on('focusout', ({ target: e }) => { penned = { e, at: clock() }; }, true);
    on('blur', (e) => { if (e.target !== W) return; leftIt(); gone = true; const { e: at, at: when } = penned ?? {}; stood = at && clock() - when < 100 ? at : null; if (stood && (at.isContentEditable || /^(INPUT|TEXTAREA)$/.test(at.tagName)) && clock() - tab > 1000) send({ left: clock() - used, key: at.type === 'password' }); }); on('focus', (e) => { if (e.target === W) send({ has: true }); }); for (const what of ['pointerdown', 'keydown', 'focusin']) on(what, () => { gone = false; }, true); D.addEventListener('invalid', (e) => { if (!inIt()) e.preventDefault(); }, true); // which would put the cursor there
    W.addEventListener('error', (e) => { if (e.target && e.target !== W && e.target.tagName) return void picture(e.target); const x = e.error || (hushed && clock() - hushed.at < 100 ? hushed.e : null); hushed = null; send({ trouble: x ? wordsOf(x) : String(e.message), line: where(x, e.lineno) }); }, true);
    W.addEventListener('unhandledrejection', (e) => { if (!e.reason?.told) trouble(e.reason, ' (in a promise)'); });
    D.addEventListener('securitypolicyviolation', (e) => { const why = REACH[e.effectiveDirective]; if (why && e.blockedURI !== 'inline') send({ trouble: `${e.blockedURI} was not reached. ${why}`, line: e.lineNumber ? page.line(e.lineNumber - top) : null }); });
    let last_ = -1e9; for (const what of ['input', 'keydown']) on(what, () => { const now = clock(); if (now - last_ > 700) { last_ = now; send({ typing: what === 'keydown' || active() }); } }, true); // so nobody's tool changes under their hands. A script can type too: then nobody has pressed anything
    D.addEventListener('scroll', (e) => { if (e.target instanceof Element) rolled(e.target); }, true);
    D.addEventListener('focusin', ({ target: e }) => { if (isText(e) && !drafts.has(e)) before.set(e, { value: e.value, at: clock() }); }, true);
    D.addEventListener('change', ({ target: e }) => { const d = drafts.get(e); if (d) d.chosen = true; }, true);
    D.addEventListener('input', ({ target: e }) => { begins = isText(e) && !drafts.has(e); if (isText(e)) { const d = drafts.get(e) ?? before.get(e); drafts.set(e, { was: d?.was ?? d?.value ?? '', raw: d?.raw, of: d?.of, at: d?.at ?? 0, now: e.value }); } }, true);
    // what the canvas needs to know of the pointer and the keys, since this frame is what gets them
    for (const what of ['wheel', 'keydown']) on(what, () => { aims = []; rest_ = clock() + 300; }, { passive: true, capture: true }); // whoever scrolls has moved it themselves
    on('pointerout', (e) => { if (!e.relatedTarget) over = null; }, true); on('mousedown', (e) => { if (hand?.lost) e.preventDefault(); }, true); // nor does what lies there now get the keyboard
    let last = 0; on('pointermove', (e) => { over = e.pointerType === 'mouse' ? [e.clientX, e.clientY] : null; if (grab) return send({ drag: [e.screenX - grab[0], e.screenY - grab[1]] }); if (e.timeStamp - last > 45) { last = e.timeStamp; send({ at: [e.clientX, e.clientY] }); } }, { passive: true, capture: true });
    // A finger that comes down may only be there to scroll, and then the browser takes it back. So it counts when it goes up again, or when it has stayed for a while.
    let grab = null, soon = 0; const down = () => { clearTimeout(soon); soon = 0; send({ down: true }); };
    on('pointerdown', (e) => { if (e.pointerType === 'touch') { send({ finger: true }); clearTimeout(soon); soon = late(down, 300); } else down(); if (e.target.closest?.('[data-grab]') && !e.target.closest('button,a,input,textarea,select,[contenteditable]')) { grab = [e.screenX, e.screenY]; e.target.setPointerCapture?.(e.pointerId); send({ grab: true }); } }, true);
    const drop = () => { if (grab) { grab = null; send({ drop: true }); } }; on('pointerup', () => { if (soon) down(); drop(); }, true); on('pointercancel', () => { clearTimeout(soon); soon = 0; drop(); }, true);
    on('wheel', (e) => { if (e.defaultPrevented) return; if (e.ctrlKey || e.metaKey) { e.preventDefault(); return send({ wheel: [e.deltaX, e.deltaY, true, e.clientX, e.clientY] }); } for (let x = e.target; x instanceof Element; x = x.parentElement) { const s = getComputedStyle(x), y = Math.abs(e.deltaY) >= Math.abs(e.deltaX); if (y ? x.scrollHeight > x.clientHeight + 1 && /auto|scroll/.test(s.overflowY + (x === D.documentElement ? 'auto' : '')) : x.scrollWidth > x.clientWidth + 1 && /auto|scroll/.test(s.overflowX)) return; } send({ wheel: [e.deltaX, e.deltaY, false, e.clientX, e.clientY] }); }, { passive: false });
    on('keydown', (e) => { const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable, key = keyOf(e).toLowerCase(); if (key === 'escape' || ((ctrlOf(e) || metaOf(e)) && (key === 'k' || (key === 'f' && info?.finds && !shiftOf(e) && !e.altKey && !e.defaultPrevented) || (!typing && (key === 'z' || (key === 'y' && ctrlOf(e) && !e.altKey)) && !e.defaultPrevented)))) { /* a tool with an undo of its own has done it by now */ if (key !== 'escape') e.preventDefault(); send({ key: { key, shift: shiftOf(e), held: e.repeat } }); } });
    on('keyup', (e) => { if (keyOf(e) === 'Escape') send({ key: { key: 'escape', up: true } }); });
    on('blur', () => send({ key: { key: 'escape', up: true } }));
  }
  /** A picture from the web comes through the host, which asks the person once for each site. */
  async function picture(el) { const src = el.getAttribute?.('src'); if (!/^https?:/.test(src ?? '') || el.tagName === 'SCRIPT' || el.dataset.asked) return; el.dataset.asked = '1'; try { const r = await call('fetch', [src, {}]); el.src = URL.createObjectURL(new Blob([r.body], { type: r.headers['content-type'] })); } catch { /* stays empty */ } }

  /** <img data-file="file:x"> shows a file, as soon as it is here; the same for video, audio and source. <a data-file> saves it. */
  const urls = new Map(), urlOf = (id) => { if (!urls.has(id)) { const p = space.openFile(id).then((f) => URL.createObjectURL(f)); p.catch(() => urls.delete(id)); urls.set(id, p); } return urls.get(id); };
  function display(el) {
    const id = el.dataset.file; if (!id || el.$file === id) return; el.$file = id; if (el.tagName === 'A' || el.tagName === 'BUTTON') { if (!el.$saves) { el.$saves = true; el.addEventListener('click', (e) => { if (!e.defaultPrevented) { e.preventDefault(); space.saveFile(el.dataset.file); } }); } return; }
    el.classList.add('coming'); urlOf(id).then((u) => { if (el.$file !== id) return; el.classList.remove('coming'); el.src = u; if (el.tagName === 'SOURCE') el.parentElement?.load?.(); }, () => { if (el.$file === id) { el.classList.replace('coming', 'missing'); if (el.tagName === 'IMG' && !el.alt) el.alt = 'This file is not here.'; } });
  }
  function files() {
    new MutationObserver((list) => { for (const m of list) if (m.type === 'attributes') display(m.target); else for (const n of m.addedNodes) if (n instanceof HTMLElement) { if (n.dataset.file) display(n); for (const e of n.querySelectorAll('[data-file]')) display(e); } }).observe(D, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-file'] });
  }
  // Install after the tool's own window listeners so it can claim a drop or paste.
  function fileFallback() {
    W.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
    for (const [what, from] of [['drop', 'dataTransfer'], ['paste', 'clipboardData']]) W.addEventListener(what, (e) => { const f = e.isTrusted ? [...(e[from]?.files ?? [])] : []; if (!f.length || e.defaultPrevented) return; e.preventDefault(); send({ take: f, on: what === 'drop' ? [e.clientX, e.clientY] : null }); });
  }

  // --- things pages expect that a sealed page does not have
  const stored = new Map(), restore = () => { stored.clear(); for (const [k, v] of Object.entries(info.kept?.$box ?? {})) stored.set(k, v); }; // what it has in localStorage
  let large = false, fills = null, penned = null, stood = null, caret = null, barred = false, struck = () => {}, aim = () => {}; // penned: what lost the keyboard last. stood: the same, if it lost it because the keyboard has left this tool. caret: where in there the cursor was, in the version before this one. barred: this browser has not let it back there so far
  function furnish() {
    const put = (name, value) => { try { Object.defineProperty(W, name, { value, writable: true, configurable: true, enumerable: true }); } catch { /* this browser will not have it */ } };
    Object.defineProperty(W, '__go', { value: go }); put('space', space); put('piece', Object.assign(piece, { id: info.id, name: info.name })); Object.defineProperty(piece, 'kept', { get: () => clone(info.kept) ?? {} });
    Object.defineProperty(space, 'me', { get: () => clone(info.me) });
    restore(); const store = (more) => { const all = { ...info.kept?.$box, ...more }; for (const k of Object.keys(more)) if (more[k] === null) delete all[k]; hold({ ...info.kept, $box: all }, { $box: more }); restore(); };
    put('localStorage', { getItem: (k) => stored.get(String(k)) ?? null, setItem: (k, v) => { if (stored.get(String(k)) !== String(v)) store({ [k]: String(v) }); }, removeItem: (k) => { if (stored.has(String(k))) store({ [k]: null }); }, clear: () => { if (stored.size) store(Object.fromEntries([...stored.keys()].map((k) => [k, null]))); }, key: (i) => [...stored.keys()][i] ?? null, get length() { return stored.size; } });
    const session = new Map(); put('sessionStorage', { getItem: (k) => session.get(String(k)) ?? null, setItem: (k, v) => void session.set(String(k), String(v)), removeItem: (k) => void session.delete(String(k)), clear: () => session.clear(), key: (i) => [...session.keys()][i] ?? null, get length() { return session.size; } });
    liveInputs((display, options, signal) => {
      if (info.trial || !active()) throw new DOMException('Press a button in the open tool to start live input.', 'NotAllowedError');
      const opening = call('input', [display, options]), id = seq;
      signal?.addEventListener('abort', () => send({ do: 'cancelInput', args: [id] }), { once: true });
      return opening;
    });
    const own = W.fetch.bind(W); put('fetch', (url, o) => (/^(blob|data):/.test(String(url?.url ?? url)) ? own(url, o) : space.fetch(url, o)));
    put('open', (url) => { if (url) space.open(url); return null; });
    for (const [name, back] of [['alert', undefined], ['confirm', false], ['prompt', null]]) put(name, (text) => { trouble(`${name}(${JSON.stringify(String(text ?? '')).slice(0, 80)}) shows nothing here. Draw it in the piece instead.`); return back; });
    // A tool that wants the whole screen gets it the way the button above it does it, with the way back in sight. Alone on the screen it could draw anything there, also a page that asks for a key.
    const all = (el) => { fills = el; return call('large', [true]); }, whole = { get: () => (large ? fills ?? D.documentElement : null), configurable: true }; for (const [name, value] of [['requestFullscreen', function () { return all(this); }], ['webkitRequestFullscreen', function () { all(this).catch(() => {}); }]]) Object.defineProperty(W.Element.prototype, name, { value, writable: true, configurable: true });
    for (const name of ['exitFullscreen', 'webkitExitFullscreen']) Object.defineProperty(D, name, { value: () => call('large', [false]), writable: true, configurable: true }); for (const name of ['fullscreenElement', 'webkitFullscreenElement']) Object.defineProperty(D, name, whole); for (const name of ['fullscreenEnabled', 'webkitFullscreenEnabled']) Object.defineProperty(D, name, { value: true, configurable: true });
    if (!contained) for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection']) try { delete W[name]; put(name, undefined); } catch { /* not here */ }
  }

  const dress = (tokens) => { const s = D.documentElement?.style; if (!s) return; for (const [k, v] of Object.entries(tokens)) s.setProperty('--' + k, v); s.colorScheme = tokens.scheme ?? 'light'; D.documentElement.toggleAttribute('data-column', info.column === true); };
  /** What a person can see now: which records, which words. The host compares two versions with it, so nothing disappears unnoticed. */
  // In a tab nobody looks at, Chrome lays nothing out: words are then read without the help of the layout, and what is hidden is told by its style.
  const laid = () => W.innerWidth > 0 && D.body?.getClientRects().length > 0;
  const words = () => { if (!D.body) return ''; if (laid()) return D.body.innerText; const w = D.createTreeWalker(D.body, NodeFilter.SHOW_TEXT, (n) => (/^(SCRIPT|STYLE|TEMPLATE)$/.test(n.parentElement?.tagName) || !n.data.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)), out = []; while (w.nextNode()) out.push(w.currentNode.data.trim()); return out.join('\n'); };
  const visible = (e) => { if (!e.isConnected || e.disabled) return false; if (laid()) return e.getClientRects().length > 0; for (let x = e; x instanceof Element; x = x.parentElement) if (getComputedStyle(x).display === 'none') return false; return true; };
  const seen = () => ({ records: [...new Set([...D.querySelectorAll('[data-record]')].map((e) => e.dataset.record))].slice(0, 20000), text: words().slice(0, 200_000) + '\n' + [...D.querySelectorAll('input,textarea,select')].map((e) => (e.type === 'password' ? '' : e.value)).join('\n').slice(0, 100_000), things: D.body ? D.body.querySelectorAll('*').length : 0, wide: (D.documentElement?.scrollWidth ?? 0) - (D.documentElement?.clientWidth ?? 0), high: D.documentElement?.scrollHeight ?? 0 });

  // --- as large as the screen (see large.mjs)
  /** Boxes of one size in rows and columns, about as wide as they are high: a board, a keypad. Gives the room they take together. */
  function cells(e, box) {
    let all = [...e.children]; const [a] = all; if (all.length > 1 && a.childElementCount > 1 && all.every((x) => x.childElementCount === a.childElementCount)) all = all.flatMap((x) => [...x.children]); // rows with the boxes in them
    if (all.length < 4 || all.length > 3000) return null; const r = all.map(box), mid = (k) => r.map((x) => x[k]).sort((x, y) => x - y)[r.length >> 1], w = mid('width'), h = mid('height'); if (w < 14 || h < 14 || w > h * 1.7 || h > w * 1.7) return null;
    const own = r.filter((x) => Math.abs(x.width - w) < 2 && Math.abs(x.height - h) < 2), lines = (k) => new Set(own.map((x) => Math.round(x[k] / 4))).size; if (own.length < r.length * 0.9 || lines('left') < 2 || lines('top') < 2) return null;
    const left = Math.min(...own.map((x) => x.left)), top = Math.min(...own.map((x) => x.top)), right = Math.max(...own.map((x) => x.right)), bottom = Math.max(...own.map((x) => x.bottom)); return { left, top, right, bottom, width: right - left, height: bottom - top };
  }
  /** How much of what lies in here has no room, across and down. A bar to scroll with counts too: it takes room of its own, and what has become narrower for it is often less high, so that it seems to fit. */
  function lacks(e, page) {
    const s = getComputedStyle(e), all = page ? [s, getComputedStyle(D.body)] : [s], free = (k) => all.every((x) => x[k] !== 'scroll' && !/stable/.test(x.scrollbarGutter)), edge = (...k) => k.reduce((n, x) => n + (parseFloat(s[`border${x}Width`]) || 0), 0);
    const side = free('overflowY') ? Math.max(0, (page ? W.innerWidth : e.offsetWidth - edge('Left', 'Right')) - e.clientWidth) : 0, foot = free('overflowX') ? Math.max(0, (page ? W.innerHeight : e.offsetHeight - edge('Top', 'Bottom')) - e.clientHeight) : 0;
    return [Math.max(0, e.scrollWidth - e.clientWidth - side) + foot, Math.max(0, e.scrollHeight - e.clientHeight - foot) + side].map((x) => (x < 1 ? 0 : x));
  }
  /** What this tool is about, if that is a thing with a size: the field of a game, a drawing, a picture. With its place goes about how much room it needs together with all that stands beside, above and below
   * it; how much of what it lies in has no room, and would have to be scrolled to; whether it can be seen whole; and whether it takes all the room it has. Null for words, lists and forms, also with a picture
   * or two among them: they take the room they get. `at`: the same in a window of that size, found out without anything being drawn, for all that goes by its styles alone. */
  function thing(at = null) {
    const root = D.documentElement, page = D.scrollingElement ?? root; if (!at) return about(page, page.clientWidth, page.clientHeight, false);
    const style = root.getAttribute('style'), { scrollLeft, scrollTop } = page; root.style.cssText += `;width:${at[0]}px!important;height:${at[1]}px!important;min-height:0!important;max-height:none!important;min-width:0!important;max-width:none!important;overflow:hidden!important`;
    try { return about(page, ...at, true); } finally { if (style === null) root.removeAttribute('style'); else root.setAttribute('style', style); page.scrollLeft = scrollLeft; page.scrollTop = scrollTop; }
  }
  function about(page, wide, high, tried) {
    const root = D.documentElement, { scrollLeft, scrollTop } = page, boxes = new Map(), box = (e) => { let r = boxes.get(e); if (!r) boxes.set(e, r = e.getBoundingClientRect()); return r; }; let best = null, el = null;
    const kinds = new Map(), flow = (e) => { let k = kinds.get(e); if (k === undefined) { const o = getComputedStyle(e).overflow; kinds.set(e, k = /auto|scroll/.test(o) ? 'scrolls' : /hidden|clip/.test(o) ? 'cut' : ''); } return k; };
    /** What one sees of it: a map one looks at through a window, a list of moves that scrolls by itself beside the board. What scrolls together with the thing itself is wanted in full. */
    const seen_ = (e, r) => { for (; r && e && e !== D.body && e !== root; e = e.parentElement) { const k = flow(e); if (!k || (k === 'scrolls' && (!el || e.contains(el)))) continue; const c = box(e), left = Math.max(r.left, c.left), top = Math.max(r.top, c.top), right = Math.min(r.right, c.right), bottom = Math.min(r.bottom, c.bottom); r = { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }; } return r; };
    for (const e of [...D.body.querySelectorAll('*')].slice(0, 6000)) { const r = /^(canvas|svg|img|video)$/i.test(e.tagName) ? (!e.parentElement.closest('svg') && getComputedStyle(e).pointerEvents !== 'none' ? seen_(e, box(e)) : null) : seen_(e, cells(e, box)); if (r && Math.min(r.width, r.height) >= 96 && (!best || r.width * r.height > best.width * best.height)) { best = r; el = e; } }
    if (!best) return null; const x = best.left + scrollLeft, y = best.top + scrollTop, body = box(D.body), far = [body.right, body.bottom];
    const rows = [[best.top, best.bottom]], cols = [[best.left, best.right]], add = (r) => { if (r.width < 2 || r.height < 2) return; far[0] = Math.max(far[0], r.right); far[1] = Math.max(far[1], r.bottom); rows.push([r.top, r.bottom]); if (r.bottom > best.top && r.top < best.bottom) cols.push([r.left, r.right]); };
    const words = D.createTreeWalker(D.body, NodeFilter.SHOW_TEXT), range = D.createRange(); for (let n = 0; n < 6000 && words.nextNode(); n++) { const t = words.currentNode; if (!t.data.trim() || el.contains(t) || /^(SCRIPT|STYLE|TEMPLATE)$/.test(t.parentElement.tagName)) continue; range.selectNodeContents(t); add(seen_(t.parentElement, range.getBoundingClientRect())); }
    for (const e of D.body.querySelectorAll('button,input,select,textarea,canvas,svg,img,video')) if (!el.contains(e) && !e.contains(el)) add(seen_(e, box(e)));
    const rims = [0, 0]; for (let e = el.parentElement; e; e = e.parentElement) { const s = getComputedStyle(e), of = (...k) => k.reduce((n, x) => n + (parseFloat(s[`padding${x}`]) || 0) + (parseFloat(s[`border${x}Width`]) || 0), 0); rims[0] += of('Left', 'Right'); rims[1] += of('Top', 'Bottom'); }
    const room = (list, rim) => { let sum = Math.max(8, rim), end = null; for (const [from, to] of list.sort((a, b) => a[0] - b[0])) { sum += end === null ? to - from : from > end ? to - from + Math.min(from - end, 14) : Math.max(0, to - end); end = Math.max(end ?? to, to); } return sum; }; // empty stretches count for little
    const needs = [room(cols, rims[0]), room(rows, rims[1])]; if (best.width * best.height < needs[0] * needs[1] * 0.3) return null; const over = tried ? [Math.max(0, far[0] + scrollLeft - wide), Math.max(0, far[1] + scrollTop - high)].map((v) => (v < 1 ? 0 : v)) : lacks(page, true);
    for (let e = el.parentElement; e && e !== D.body && e !== page; e = e.parentElement) if (flow(e) === 'scrolls') lacks(e).forEach((v, i) => { over[i] += v; });
    return { x, y, w: best.width, h: best.height, needs, over, single: el.childElementCount === 0 || /^svg$/i.test(el.tagName), all: best.width >= wide - 40 && best.bottom + scrollTop >= high - 24, whole: !over[0] && !over[1] && x >= -1 && y >= -1 && x + best.width <= wide + 1 && y + best.height <= high + 1 };
  }
  const drawnOnce = () => new Promise((ok) => { const t = late(ok, 50); picture_(() => { clearTimeout(t); ok(); }); });
  /** Once this size has arrived here, and the tool has had the time to draw itself in it. Without one, it is as it is now. */
  async function sized(at) { if (!at) return; const [w, h] = at, end = clock() + 180; do await drawnOnce(); while ((Math.abs(W.innerWidth - w) > 1.5 || Math.abs(W.innerHeight - h) > 1.5) && clock() < end); await drawnOnce(); }

  // A saved example performs exactly one named action, not the generic poke.
  async function example({ input, button, clear }) {
    const field = [...D.querySelectorAll('textarea,input:not([type]),input[type=text],input[type=number],input[type=search]')].find((e) => visible(e) && !e.readOnly);
    if (input || clear) {
      if (!field) throw Error('No editable field.');
      put_(field, input || '');
      for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
      await drawnOnce();
    }
    if (button) {
      const buttons = [...D.querySelectorAll('button,[role=button],input[type=submit]')].filter((b) => visible(b) && (b.innerText || b.value || b.getAttribute('aria-label') || '').trim() === button);
      if (buttons.length !== 1) throw Error('Expected exactly one matching button.');
      // The replay sandbox forbids native form submissions, including local
      // submit handlers. Deliver that event without allowing a navigation.
      const submitter = buttons[0];
      const clicked = submitter.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      const form = submitter.form;
      if (clicked && submitter.isConnected && submitter.type === 'submit' && form && (form.noValidate || submitter.formNoValidate || form.checkValidity())) {
        form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter }));
      }
    }
    await new Promise((ok) => late(ok, 250)); parcel();
    return { output: words().slice(0, 200_000) };
  }

  /** Tries the piece out as a person would: fills things in, clicks what can be clicked. Only ever done in a hidden copy whose writes go nowhere. */
  async function poke() {
    const did = [], label = (e) => (e.innerText || e.value || e.title || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 40);
    const rest = (ms) => (D.hidden ? new Promise((r) => { const c = new MessageChannel(), end = clock() + ms; c.port1.onmessage = () => (clock() < end ? c.port2.postMessage(0) : r()); c.port2.postMessage(0); }) : new Promise((r) => late(r, ms))); // timers of a hidden tab run once a second at most
    const fill = () => { for (const e of D.querySelectorAll('input,textarea,select')) { if (!visible(e) || e.readOnly) continue; const type = (e.type || '').toLowerCase(); if (['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'hidden', 'image'].includes(type)) continue; if (e.tagName === 'SELECT') { if (e.options.length > 1) e.selectedIndex = 1; } else if (!e.value) put_(e, { number: '3', range: '3', date: '2030-01-02', time: '10:30', 'datetime-local': '2030-01-02T10:30', month: '2030-01', week: '2030-W02', color: '#336699', email: 'a@b.co', url: 'https://example.com', tel: '123' }[type] ?? 'Try'); for (const what of ['input', 'change']) e.dispatchEvent(new Event(what, { bubbles: true })); } };
    const step = async (what, run) => { send({ doing: what }); did.push(what); try { run(); } catch (e) { trouble(e); } await rest(25); };
    fill(); await rest(20);
    for (const f of [...D.forms].slice(0, 3)) if (visible(f)) await step(`sent the form ${label(f).split('\n')[0]}`, () => f.requestSubmit());
    const clicked = new Set();
    for (let round = 0; round < 14; round++) { const b = [...D.querySelectorAll('button,[role=button],input[type=checkbox],[onclick],summary')].find((e) => visible(e) && !clicked.has(label(e))); if (!b) break; clicked.add(label(b)); fill(); await step(`clicked “${label(b)}”`, () => b.click()); }
    await rest(60); send({ doing: null }); return did;
  }
  function become(m) {
    info = m; for (const [kind, rows] of Object.entries(m.records)) kinds.set(kind, new Map(rows.map((r) => [r.id, r])));
    D.open(); let mute = false; W.addEventListener('error', (e) => { e.preventDefault(); e.stopImmediatePropagation(); mute = !e.lineno; top = Math.max(0, e.lineno - 1); }, { capture: true, once: true }); listen(); files(); shared(); furnish(); dress(m.theme);
    D.write(`<!doctype html><meta charset="utf-8"><style>${FACES}${m.base}</style>\n<script>throw 0</script>`); D.scripts[0]?.remove(); dress(m.theme); // which shows how this browser counts, and whether it says anything
    if (mute) speakUp(m.code); page = placed(m.code, { whole: top > 0, away: mute ? (js) => URL.createObjectURL(new Blob([js], { type: 'text/javascript;charset=utf-8' })) : null }); D.write(page.html); D.close();
    fileFallback();
    const shown = () => late(() => { dress(info.theme); send({ shown: seen() }); }, 60);
    if (D.readyState === 'complete') shown(); else W.addEventListener('load', shown, { once: true });
  }
  let works = null; // in a frame that only works
  function hear(m) {
    began = 0; // what ran before has ended, or this would not run
    if (m.ping) return send({ pong: true }); if (m.engine) return (works ??= engine(send))(m.engine);
    if (m.become) return become(m.become); if (m.records || m.whole || m.feed) aim();
    if (m.answer) { const c = calls.get(m.answer); if (!c) return; if ('part' in m) return c.onPart?.(m.part); calls.delete(m.answer); if (m.error) c.no(Object.assign(Error(m.error), { name: m.name ?? 'Error' })); else c.ok(m.value); return; }
    if (m.saved) { for (const [id, wait] of pending) { for (const [f, n] of wait) if (n <= m.saved) wait.delete(f); if (!wait.size) pending.delete(id); } }
    if (m.records) outside = clock(); if (m.records) for (const [id, r] of m.records) { const wait = pending.get(id), mine = kinds.get(kindOf(id))?.get(id); if (wait?.has('$gone')) continue; if (r && wait && mine) for (const f of wait.keys()) { if (f in mine) r[f] = mine[f]; else delete r[f]; } for (const b of [...texts.values()]) if (b.id === id) { if (r || !mine) { const value = arrived(b, typeof r?.[b.f] === 'string' ? r[b.f] : ''); if (r) r[b.f] = value; } else if (b.said && b.el === D.activeElement && lately(b.el)) handBack([[b.el, b.base, b.el.value]]); } if (!r ? mine : Object.keys(r).some((f) => f[0] !== '$' && typeof r[f] !== 'object' && r[f] !== mine?.[f])) theirs = clock(); lay(id, r); }
    if (m.kind) {
      const [kind, rows] = m.kind, s = kinds.get(kind) ?? new Map();
      for (const r of rows) if (!pending.has(r.id)) s.set(r.id, r);
      kinds.set(kind, s); for (const r of rows) stir(r.id); reread({ [kind]: rows });
      // A dynamically named kind wasn't in the initial snapshot. Only now do
      // we know its initial IDs (including an actually empty list).
      if (loading.delete(kind) && changes.has(kind)) tellChanges(kind, [...s.keys()]);
    }
    if (m.whole) { // all there is, anew. The tool hears only of what is different: one that does something whenever something changes would do it for nothing
      const had = new Map(kinds), is = (r) => JSON.stringify(r); kinds.clear(); for (const [kind, rows] of Object.entries(m.whole)) kinds.set(kind, new Map(rows.map((r) => [r.id, r])));
      for (const kind of new Set([...had.keys(), ...kinds.keys()])) { const old = had.get(kind), now = kinds.get(kind); if (!old) stir(kind, false); for (const id of new Set([...(old?.keys() ?? []), ...(now?.keys() ?? [])])) if (is(old?.get(id)) !== is(now?.get(id))) stir(id); } reread(m.whole);
    }
    if (m.marks) { for (const b of texts.values()) if (b.id === m.marks[0] && b.f === m.marks[1]) { b.marks = m.marks[2]; paint(b); } }
    if (m.over) { let value = null; try { value = begun(m.quiet === true); } catch { /* the tool has broken what this relies on */ } send({ answer: m.over, value }); } if (m.kept) { info.kept = m.kept; restore(); } if (m.takes) try { goOn(m.takes); } catch { /* one of the two versions has broken what this relies on */ } if (m.at) struck(m.at, m.up); else if (m.back) resume(); // Firefox forgets where in here the keyboard was, and a new version never knew
    if (m.said?.[0] === 'focus' && m.said[2] === null) asked = clock(); // the canvas itself, for the person
    if (m.said) for (const run of ears.get(m.said[0]) ?? []) safely(() => run(m.said[1], m.said[2]));
    if (m.tagged) send({ answer: m.tagged, value: !!tagged(m.record) });
    if (m.seek) seek(m.record, m.seek);
    if (m.feed) { const f = told.get(m.feed[0]); if (f && f.id === m.feed[2]) { theirs = outside = clock(); f.now = m.feed[1]; tellFeed(f); } }
    if (m.theme) { info.theme = m.theme; dress(m.theme); } if ('column' in m) { info.column = m.column; dress(info.theme); } // one tool under another, as on a phone
    if ('large' in m && m.large !== large) { large = m.large; D.documentElement.toggleAttribute('data-expanded', large); D.dispatchEvent(new Event('fullscreenchange')); }
    if (m.me && info) {
      info.me = m.me; // before become, the initial snapshot will include it
      for (const b of flags.values()) b.show(b.id && look(b.id));
    }
    if (m.real) info.trial = false; // it was tried out, and is the tool itself now
    if (m.look) send({ answer: m.look, value: seen() }); if (m.thing) sized(m.size).then(() => thing(m.at)).catch(() => null).then((value) => send({ answer: m.thing, value: value ?? false })); // no answer at all is something else than that there is nothing of the kind
    if (m.example && info.trial) example(m).catch((e) => ({ output: '', problem: String(e.message) })).then((value) => send({ answer: m.example, value }));
    if (m.poke) poke().then((did) => send({ answer: m.poke, value: did }));
  }
  /** Somebody looks for one of the records that this tool shows. It hears of it first, so that it can turn to the page that it is on. */
  const tagged = (id) => [...D.querySelectorAll(id.startsWith('file:') ? '[data-record],[data-file]' : '[data-record]')].find((x) => (x.dataset.record === id || x.dataset.file === id) && x.getClientRects().length);
  function seek(id, answer, n = 0) {
    if (!n) W.dispatchEvent(new CustomEvent('sought', { detail: id }));
    const e = tagged(id);
    if (!e) return n < 12 ? late(() => seek(id, answer, n + 1), 60) : send({ answer, value: false });
    send({ answer, value: true });
    e.scrollIntoView({ block: 'center', inline: 'nearest' }); const line = (c) => ({ outline: `2px solid ${c}`, outlineOffset: '2px' }), ink = getComputedStyle(D.documentElement).getPropertyValue('--ink') || 'CanvasText'; e.animate([line(ink), { ...line(ink), offset: 0.6 }, line('transparent')], 2000);
  }
  /** Records have come as a whole. What the canvas has of a text is in them, and not in the records here: those also have what is typed and not sent yet. */
  const reread = (all) => { for (const b of [...texts.values()]) { const rows = all[kindOf(b.id)], r = rows?.find((x) => x.id === b.id); if (!rows || (!r && !b.said)) continue; const v = arrived(b, typeof r?.[b.f] === 'string' ? r[b.f] : ''), mine = shelf(kindOf(b.id)).get(b.id); if (mine) mine[b.f] = v; } };
  // This line to the canvas must not fall into the hands of the tool: whoever has it can say that somebody pressed a button. So nothing here leads to it but `send`. While a message is coming in, `event` would. That
  // is why it is only put down then, without a word that a tool could have changed the meaning of, and taken up a moment later, when another bell rings that leads nowhere.
  let first = { m: null, next: null }, end = first; const bell = new MessageChannel(), ring = bell.port2.postMessage.bind(bell.port2); bell.port1.onmessage = () => { beat = false; first = first.next; const { m } = first; first.m = null; hear(m); };
  const start = (e) => { if (e.source !== up || !e.data?.piece || !e.ports[0]) return; W.removeEventListener('message', start); const line = e.ports[0]; post = line.postMessage.bind(line); line.onmessage = (e) => { end = end.next = { m: dataOf(e), next: null }; ring(0); }; send({ hello: { contained } }); };
  W.addEventListener('message', start);
  up.postMessage({ sealed: true }, '*');
})();
