// Lives inside every sealed frame. It becomes the piece it is given, and gives it `space` (the shared data, the people, the
// models, the machines) and `piece` (itself). The frame has no other way out, so everything here is asked of the host.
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
   * queue behind the messages and timers that are due already, or many short pieces of work would pass for one that never ends (see also hear). */
  let began = 0, rounds = 0; const { scheduler } = W, ended = () => { began = 0; }, atPause = scheduler?.postTask ? () => scheduler.postTask(ended, { priority: 'user-blocking' }) : () => late(ended, 0);
  const go = () => { if (++rounds & 127) return true; const now = clock(); if (!began) { began = now; atPause(); } else if (now - began > (info?.trial ? 1500 : 5000)) { began = 0; throw Error('A loop here never ends: it went on for seconds without a pause, so it was stopped.'); } return true; };
  /** Whether this browser holds the page to its connection list: then nothing can leave it, whatever it tries. (The check is Wasm Spindle's.) */
  const contained = (() => { try { const p = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:9' }] }), held = p.getConfiguration().iceServers.length === 0; p.close(); return held; } catch { return typeof RTCPeerConnection === 'undefined'; } })();
  const lasts = (what, args) => /^(ask|run|build|hand|file|close|style|rename|use)$/.test(what) || (what === 'fetch' && !/^(get|head)$/i.test(args[1]?.method ?? 'get')); // it costs something, or changes something: to do it twice is not the same as once
  const call = (what, args, onPart) => new Promise((ok, no) => { const id = ++seq; if (lasts(what, args)) chose(true); calls.set(id, { ok, no, onPart }); send({ do: what, id, args }); });
  const kindOf = (id) => { const s = String(id), i = s.indexOf(':'); return i < 0 ? s : s.slice(0, i); };

  // --- the shared records, kept here too so that reading them needs no waiting
  const shelf = (kind) => { if (!kinds.has(kind)) { kinds.set(kind, new Map()); send({ do: 'need', args: [kind] }); } return kinds.get(kind); };
  const look = (id) => { const r = shelf(kindOf(id)).get(String(id)); return r ? { ...r } : null; };
  const list = (kind) => { const rows = [...shelf(String(kind)).values()].map((r) => ({ ...r })).sort((a, b) => a.$n - b.$n || (a.id < b.id ? -1 : 1)); return info?.trial && rows.length ? marked(kind, rows) : rows; };
  /** While a piece is new: a list that is read as if it were one record is said, because the piece would only show nothing, and nobody would know why. */
  const marked = (kind, rows) => { for (const f of new Set(rows.flatMap(Object.keys))) if (!(f in rows)) Object.defineProperty(rows, f, { configurable: true, get() { trouble(Error(`space.watch('${kind}') and space.list('${kind}') give a list of records, but the code reads .${f} from the list itself. For one record use its id, as in space.watch('${rows[0].id}', record => ...), or go through the list.`)); }, set(value) { Object.defineProperty(rows, f, { value, writable: true, configurable: true, enumerable: true }); } }); return rows; };
  let stirred = new Set(), within = false, wrote = false, echoes = 0, loops = false;
  /** Runs what a piece does after a change. When that changes records again, and again, it would go on without end, here or back and forth between two people. */
  const after = (run) => { const was = within; within = true; wrote = false; safely(run); within = was; if (wrote && ++echoes === 1) late(() => { echoes = 0; }, 1500); };
  const stir = (id) => { if (!stirred.size) later_(() => { const now = stirred; stirred = new Set(); for (const key of now) for (const run of watchers.get(key) ?? []) after(run); }); stirred.add(id).add(kindOf(id)); };
  function lay(id, r) { const s = shelf(kindOf(id)), old = s.get(id); for (const f of new Set([...Object.keys(old ?? {}), ...Object.keys(r ?? {})])) if (typeof (old?.[f] ?? r?.[f]) === 'string' && old?.[f] !== r?.[f]) aged(id, f, old?.[f]); if (r) s.set(id, r); else s.delete(id); stir(id); }
  function change(v, made = false) {
    if (within) { if (loops || echoes > 6) { if (!loops) { loops = true; trouble(Error('It changes records inside space.watch, which runs it again, over and over. Change records only when a person does something.')); } return; } wrote = true; }
    const n = ++seq, at = Date.now(), shared = new Map(), from = {};
    for (const [id, fields] of Object.entries(v)) for (const [f, x] of Object.entries(fields)) { const now = !made && typeof x === 'string' && f[0] !== '$' ? typed(id, f, x, (was, text) => { (from[id] ??= {})[f] = was; fields[f] = text; }) : null; if (now !== null) shared.set(id + '.' + f, now); }
    if (unsaved.size || drafts.size) { // what is saved is no draft any more. What was added to a list by itself, while somebody types, still stands in its field, but must not be added again
      const said = new Set(words_(v).map((x) => x.trim())); for (const e of unsaved.keys()) if ([e.innerText, e.textContent, e.innerHTML].some((t) => said.has(t.trim()))) unsaved.delete(e);
      for (const [e, d] of drafts) if (isWritten(e) && !texts.has(e) && d.now.trim() && said.has(d.now.trim())) { if (!made) drafts.delete(e); else if (byItself(W.event?.type, e)) d.told = true; }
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
  const parcel = () => { if (!bundle) return; const { n, v, from } = bundle; bundle = null; post({ do: 'set', id: n, args: Object.keys(from).length ? [v, from] : [v] }); };
  function gather(n, v, from) {
    if (!Object.keys(v).every((id) => id.length <= 200 && /^[^\s:_][^\s:]{0,59}(:[^\n]*)?$/.test(id))) { parcel(); return post({ do: 'set', id: n, args: [v] }); } // the canvas will not have this one, and says why: nothing else must be turned away with it
    // What is put there to begin with and what is made of it are two changes. As one, of two people who begin at the same moment the one would lose not only the beginning, which is the same, but also what they did.
    if (bundle && Object.entries(v).some(([id, fields]) => Object.entries(fields).some(([f, x]) => f[0] !== '$' && Object.hasOwn(bundle.v[id] ?? {}, f) && bundle.v[id][f] !== x))) parcel();
    const size = JSON.stringify(v).length; if (bundle && bundle.size + size > 1e6) parcel(); if (!bundle) { bundle = { v: {}, from: {}, size: 0 }; later_(parcel); } bundle.n = n; bundle.size += size;
    for (const [id, fields] of Object.entries(v)) {
      const was = bundle.v[id]; for (const f of Object.keys(fields)) { const x = from[id]?.[f]; if (x === undefined) delete bundle.from[id]?.[f]; else if (!was || !(f in was)) (bundle.from[id] ??= {})[f] = x; }
      bundle.v[id] = { ...was, ...fields, ...(was?.$gone === true && !('$gone' in fields) && { $gone: false }) }; // taken away and written again: it is there
    }
  }
  const fieldsOf = (x) => { const o = {}; for (const [f, v] of Object.entries(clone(x) ?? {})) if (f !== 'id' && f[0] !== '$') o[f] = v; return o; };

  // --- a redraw must not take the cursor out of someone's hands while they type
  const pathTo = (el) => { const out = []; for (let e = el; e && e !== D.body; e = e.parentElement) { if (e.id) { out.push('#' + e.id); break; } const r = e.dataset?.record; if (r) { out.push('@' + r); break; } out.push([...(e.parentElement?.children ?? [])].indexOf(e)); } return out; };
  const at = (path) => { let e = D.body; for (const p of [...path].reverse()) { if (typeof p === 'number') e = e?.children[p]; else e = p[0] === '#' ? D.getElementById(p.slice(1)) : D.querySelector(`[data-record="${CSS.escape(p.slice(1))}"]`); if (!e) return null; } return e; };
  const scrolled = new Set();
  // Words typed and not sent yet outlive a redraw too, also when the person is busy in another piece by then: unless the piece itself changed the field, or now shows something else there.
  const drafts = new Map(), before = new WeakMap(), isText = (e) => e?.matches?.('textarea, select, input:not([type=checkbox], [type=radio], [type=file], [type=button], [type=submit], [type=reset], [type=image])');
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
  const unsaved = new Map(), flat = (x) => x.replace(/\s+/g, ' ').trim(), words_ = (x) => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(words_) : []);
  /** Where the cursor is in free text, in letters from its beginning, and back to there. Null: at the end. */
  const spot = (e) => { const s = W.getSelection(), g = s.rangeCount ? s.getRangeAt(0) : null; if (!g || !e.contains(g.startContainer) || !e.contains(g.endContainer)) return null; const r = D.createRange(); return [[g.startContainer, g.startOffset], [g.endContainer, g.endOffset]].map(([n, i]) => { r.setStart(e, 0); r.setEnd(n, i); return r.toString().length; }); };
  const toSpot = (e, at) => {
    const s = W.getSelection(); s.selectAllChildren(e); if (!at) return s.collapseToEnd(); const g = D.createRange(), all = D.createTreeWalker(e, NodeFilter.SHOW_TEXT), ends = []; let n = 0;
    while (ends.length < 2 && all.nextNode()) { const t = all.currentNode, l = t.data.length; while (ends.length < 2 && at[ends.length] <= n + l) ends.push([t, at[ends.length] - n]); n += l; } if (ends.length < 2) return s.collapseToEnd(); g.setStart(...ends[0]); g.setEnd(...ends[1]); s.removeAllRanges(); s.addRange(g);
  };
  /** What somebody has marked in here, to copy it. Others go on meanwhile, and the tool draws itself anew: what this gives back marks the same words again then, those that stand nearest to where they were. Not while a
   * button is held down, nor for what the person does here right now: many a tool that things are dragged in marks words by accident, and is rid of them when it draws itself anew. */
  let held_ = false; function marks() {
    const s = W.getSelection(), g = !held_ && D.hasFocus() && !/^(pointer|mouse|touch|click|dblclick|drag|drop)/.test(W.event?.type) && s.rangeCount ? s.getRangeAt(0) : null, words = g && !g.collapsed ? g.toString() : '', on = D.activeElement; if (!words.trim() || words.length > 100_000) return null;
    const from = spot(D.body)?.[0] ?? 0, turned = s.anchorNode !== g.startContainer || s.anchorOffset !== g.startOffset; return () => {
      const now = D.activeElement; if (g.toString() === words || (now !== on && now !== D.body)) return; // it is as it was, or the tool has led them somewhere else
      const all = D.body.textContent, walk = D.createTreeWalker(D.body, NodeFilter.SHOW_TEXT), ends = []; let i = -1, n = 0; for (let x = all.indexOf(words); x >= 0; x = all.indexOf(words, x + 1)) if (i < 0 || Math.abs(x - from) < Math.abs(i - from)) i = x;
      while (i >= 0 && ends.length < 2 && walk.nextNode()) { const t = walk.currentNode, l = t.data.length; if (!ends.length && i < n + l) ends.push([t, i - n]); if (ends.length && i + words.length <= n + l) ends.push([t, i + words.length - n]); n += l; }
      if (ends.length === 2) s.setBaseAndExtent(...(turned ? ends.reverse() : ends).flat());
    };
  }
  function safely(run) {
    const a = D.activeElement, typing = a && a !== D.body && ('value' in a || a.isContentEditable) ? { path: pathTo(a), tag: a.tagName, value: a.value, from: null, to: null } : null, rolls = [...scrolled].filter((e) => e.isConnected && (e.scrollTop || e.scrollLeft)).map((e) => ({ e, path: pathTo(e), top: e.scrollTop, left: e.scrollLeft }));
    const free = !!typing && a.isContentEditable && typeof a.value !== 'string', stood_ = free && unsaved.has(a) ? unsaved.get(a) : null; if (typing) try { typing.from = free ? spot(a) : a.selectionStart; typing.to = a.selectionEnd; typing.direction = a.selectionDirection; } catch { /* not a text field */ }
    for (const [e, d] of drafts) if (!e.isConnected || e.value !== d.now || drafts.size > 200) drafts.delete(e); else d.path = pathTo(e);
    const held = [...texts.values()].filter((b) => b.el.isConnected).map((b) => ({ b, value: b.el.value, path: pathTo(b.el), on: b.el === a }));
    const again = typing ? null : marks(); try { run(); } catch (e) { trouble(e); }
    for (const [e, d] of drafts) if (!e.isConnected) { drafts.delete(e); const b = at(d.path); if (b?.tagName === e.tagName && (b.value === d.was || e === a)) { b.value = d.now; drafts.set(b, d); } }
    for (const r of rolls) if (!r.e.isConnected) { const e = at(r.path); if (e) { e.scrollTop = r.top; e.scrollLeft = r.left; scrolled.add(e); } scrolled.delete(r.e); }
    if (typing && !a.isConnected) { const b = at(typing.path); if (b && b.tagName === typing.tag && b !== D.activeElement) { if (before.has(a) && !before.has(b)) before.set(b, before.get(a)); if (typeof typing.value === 'string' && isText(b)) b.value = typing.value; if (stood_ !== null && b.isContentEditable && flat(a.innerText) && flat(b.innerText) === flat(stood_)) { b.replaceChildren(...a.childNodes); unsaved.set(b, stood_); } const back = () => { if (!b.isConnected) return; b.focus({ preventScroll: true }); try { if (free) toSpot(b, typing.from); else if (typing.from !== null) b.setSelectionRange(typing.from, typing.to, typing.direction); } catch { /* no selection there */ } }; if (D.hasFocus()) back(); else W.addEventListener('focus', back, { once: true }); } } // never out of the hands of someone who has gone on to another piece
    for (const { b, value, path, on } of held) { if (b.el.isConnected || texts.get(b.el) !== b) continue; const next = at(path); if (next?.tagName === b.el.tagName && !texts.has(next) && (b.said || on || value !== b.base)) { texts.delete(b.el); b.el = next; texts.set(next, b); if (next.value !== value) next.value = value; b.local = value; } else release(b); }
    again?.();
  }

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
    const open = (e) => e?.isConnected && e.type !== 'password', a = D.activeElement === D.body ? null : D.activeElement, sel = () => { try { return sortOf(a) === 'free' ? spot(a) : [a.selectionStart, a.selectionEnd, a.selectionDirection]; } catch { return null; } }, page = D.scrollingElement;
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
    for (const t of ticks) { const e = like(t); if (!e) continue; ticked.set(e, { on: t.on, at: clock() }); if (e.checked !== t.on) e.click(); }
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
      put_(e, now); if (e.value !== now) { put_(e, is); lost(); continue; } drafts.set(e, { was, raw, of, at: clock(), now, told }); tell(e, [...(told ? [] : ['input']), ...(chosen ? ['change'] : [])]); // it hears of what the one before has heard of, and has made nothing of yet
    }
    if (homeless.length) send({ homeless }); const e = on && like(on); if (e) { stood = e; caret = on.sel ?? []; }
    for (const [e, top, left] of [...rolls.map((r) => [at(r.path), r.top, r.left]), [D.scrollingElement, page[1], page[0]]]) if (e && (top || left) && !e.scrollTop && !e.scrollLeft) { e.scrollTo({ top, left, behavior: 'instant' }); if (e !== D.scrollingElement) scrolled.add(e); } // unless it has gone somewhere by itself, as to the newest line
  }
  /** The keyboard is here again: in the field where it was, at the same letter. Safari lets nobody put the cursor anywhere in a tool that has not been touched yet. There it is done with the next key, just before its letter comes. */
  function resume() {
    if (!stood?.isConnected || !(caret || !D.activeElement || D.activeElement === D.body)) return; asked = clock(); stood.focus({ preventScroll: true }); if (!caret || D.activeElement !== stood) return; const [from, to, way] = caret; caret = null;
    if (stood.isContentEditable) toSpot(stood, Number.isInteger(from) ? [from, to] : null); else if (Number.isInteger(from)) try { stood.setSelectionRange(from, to, way); } catch { /* has none */ }
  }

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
  function aged(id, f, value) { const k = key(id, f); if (!past.has(k)) { if (past.size > 2000) past.clear(); past.set(k, []); } const l = past.get(k); l.push({ until: clock(), value: value ?? '' }); while (l.length > 400 || (l.length > 40 && l.length * (value?.length ?? 0) > 2e6)) l.shift(); }
  const valueAt = (id, f, t) => past.get(key(id, f))?.find((x) => x.until >= t)?.value ?? shownIn(id, f);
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
    if (!calm) return null; const gone = parted.get(key(id, f)), i = gone && clock() - gone.left < 5000 ? hadIt(gone, x) : -1; // the box is not there any more, and the piece saves what was in it last
    if (i >= 0) { if (i > hadIt(gone, gone.given)) { call('type', [id, f, x, gone.given, null]).catch(() => {}); gone.given = x; } return x; }
    if (why !== 'input' && !shelf(kindOf(id)).has(id)) return null; const here_ = why === 'input' ? W.event.target : D.activeElement, holds = (e) => box(e) && e.value === x && drafts.get(e)?.now === x, mine = (e) => { const d = drafts.get(e); return d.of ? d.of === key(id, f) : d.was === fit(e, valueAt(id, f, d.at)); };
    const el = [here_, ...(why === 'input' ? [] : drafts.keys())].find((e) => holds(e) && mine(e)); if (el) { const d = drafts.get(el), old = texts.get(el), own = byItself(why, el); if (old) release(old); if (!own) { from(d.was, x); drafts.delete(el); keepWhat(bind(el, id, f, x), x); return null; } const b = bind(el, id, f, d.of ? d.raw : valueAt(id, f, d.at), d.was, true); b.local = b.given = x; keepWhat(b, x); soon(b, true); return x; }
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
  function pass(b) {
    const { el } = b; if (!b.said && el.value !== b.local) return release(b); // the piece has put something else there: that is not typed
    if (b.timer !== null) { clearTimeout(b.timer); b.timer = null; } const value = b.said ? el.value : b.given; if (b.sent !== null || value === b.base || composing === el) return; b.sent = value; b.since = null;
    call('type', [b.id, b.f, value, b.base, D.activeElement === el && value === el.value ? el.selectionEnd : null]).then((r) => { b.wait = r.wait; if (texts.get(b.el) !== b) return; if (!b.said && b.el.value !== b.local) return release(b); const sent = b.sent; b.sent = null; meet(b, sent, r.text); show(b); }, () => { b.sent = null; if (texts.get(b.el) !== b) return; b.el.value = b.raw; b.base = b.local = b.given = b.el.value; drafts.delete(b.el); show(b); });
  }
  /** What is typed here and what came in, put together. `was` is what both began with. */
  function meet(b, was, raw) {
    const { el } = b, mine = el.value, now = fit(el, raw); if (composing === el) { b.waits = raw; b.base = was; return; } b.raw = raw; b.base = now; b.waits = null;
    const on = D.activeElement === el, { text, places } = mine === now ? { text: mine } : weave(was, mine, now, on ? [el.selectionStart, el.selectionEnd] : []); b.given = b.said || b.given === mine ? text : b.given === was ? now : weave(was, b.given, now).text;
    if (text !== mine) { const { scrollTop, selectionDirection } = el; el.value = text; if (on) el.setSelectionRange(places[0], places[1], selectionDirection); el.scrollTop = scrollTop; if (el.style.height && el.tagName === 'TEXTAREA') { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } } // it grows with what is in it, if the piece made it so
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
    new MutationObserver((list) => {
      if (list.some((m) => m.removedNodes.length)) { for (const b of texts.values()) if (!b.el.isConnected) release(b); for (const e of drafts.keys()) if (!e.isConnected) drafts.delete(e); for (const e of scrolled) if (!e.isConnected) scrolled.delete(e); for (const e of unsaved.keys()) if (!e.isConnected) unsaved.delete(e); for (const e of ticked.keys()) if (!e.isConnected) ticked.delete(e); }
      for (const m of list) if (m.type === 'attributes') { if (m.target.isConnected) attach(m.target); } else for (const n of m.addedNodes) if (n instanceof HTMLElement && n.isConnected) { if (n.dataset.text) attach(n); for (const e of n.querySelectorAll('[data-text]')) attach(e); }
    }).observe(D, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-text'] });
    D.addEventListener('beforeinput', ({ target: e }) => { // what is there before the first letter; and whether the piece has put something else there meanwhile
      if (e.isContentEditable && !unsaved.has(e)) unsaved.set(e, e.innerText); if (!box(e)) return; if (drafts.get(e) && drafts.get(e).now !== e.value) drafts.delete(e); let b = texts.get(e); if (b && !b.said && b.local !== e.value) { release(b); b = null; } if (b) keepWhat(b, e.value);
      if (!drafts.has(e) && (b || before.get(e)?.value !== e.value || before.get(e).of)) before.set(e, b && b.local === e.value ? { value: b.base, raw: b.raw, of: key(b.id, b.f), at: clock() } : { value: e.value, at: clock() }); // from when it has shown this
    }, true);
    for (const what of ['click', 'submit']) D.addEventListener(what, ({ target: el }) => { pressed = { at: clock(), el }; }, true); D.addEventListener('keydown', (e) => { if (keyOf(e) === 'Enter' || ctrlOf(e) || metaOf(e)) pressed = { at: clock(), el: null }; }, true);
    D.addEventListener('input', ({ target: e }) => { letters.set(e, clock()); const b = texts.get(e); if (!b) return; b.local = e.value; keepWhat(b, e.value); if (b.said) { const r = shelf(kindOf(b.id)).get(b.id); if (r) lay(b.id, { ...r, [b.f]: e.value }); soon(b, true); } paint(b); }, true);
    D.addEventListener('change', ({ target: e, isTrusted }) => { if (isTrusted && isTick(e) && !(did.e === e && clock() - did.at < 1000)) ticked.set(e, { on: e.checked, at: clock() }); }, true);
    D.addEventListener('focusin', ({ target: e }) => settle(e), true); D.addEventListener('compositionstart', ({ target: e }) => { composing = e; }, true);
    D.addEventListener('compositionend', ({ target: e }) => { composing = null; const b = texts.get(e); if (!b) return; b.local = e.value; keepWhat(b, e.value); if (b.waits !== null && b.waits !== undefined) { meet(b, b.base, b.waits); show(b); } if ((b.said ? b.local : b.given) !== b.base) soon(b); }, true);
    let told = null; const tell = () => { const b = texts.get(D.activeElement), now = b && D.hasFocus() ? [b.id, b.f, b.el.selectionStart, b.el.selectionEnd, b.el.value === b.raw ? null : b.el.value] : null; if (JSON.stringify(now) !== told) { told = JSON.stringify(now); send({ do: 'caret', args: now ?? [] }); } };
    let telling = null; const tellSoon = () => { telling ??= late(() => { telling = null; tell(); }, 90); }; for (const what of ['selectionchange', 'input', 'keyup', 'pointerup', 'focusin']) D.addEventListener(what, tellSoon, true);
    D.addEventListener('focusout', ({ target: e }) => { const b = texts.get(e); if (b && b.el.value === b.local) pass(b); tellSoon(); }, true); W.addEventListener('blur', tellSoon); D.addEventListener('visibilitychange', () => { if (D.hidden) for (const b of texts.values()) if (b.live && b.el.value === b.local) { b.given = b.local; pass(b); } }); // there may be no later
    for (const what of ['scroll', 'resize']) W.addEventListener(what, repaint, true);
    W.addEventListener('keydown', (e) => { if (!e.isTrusted) return; const k = keyOf(e).toLowerCase(), b = texts.get(e.target); if (!b?.live || e.defaultPrevented || !(ctrlOf(e) || metaOf(e)) || e.altKey || (k !== 'z' && k !== 'y')) return; e.preventDefault(); if (b.el.value === b.local) b.given = b.local; pass(b); send({ do: 'untype', args: [b.id, b.f, k === 'y' || e.shiftKey] }); }); // only what was typed here, by this person
  }

  const space = {
    /** Every record of a kind, oldest first: [{ id, ...fields, $by, $at }]. */
    list, get: look,
    /** Runs now, and again after every change by anyone. `what` is a kind ("task") or one record's id ("task:x1"). */
    watch(what, run) { const key = String(what), one = key.includes(':'), go = () => run(one ? look(key) : list(key)); shelf(kindOf(key)); if (!watchers.has(key)) watchers.set(key, new Set()); watchers.get(key).add(go); after(go); return () => watchers.get(key)?.delete(go); },
    add(kind, fields = {}) { const id = `${kind}:${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join('')}`; change({ [id]: fieldsOf(fields) }, true); return id; },
    set(id, fields) { if (id && typeof id === 'object') return change(Object.fromEntries(Object.entries(id).map(([k, v]) => [k, fieldsOf(v)]))); change({ [String(id)]: fieldsOf(fields) }); },
    remove(id) { change({ [String(id)]: { $gone: true } }); },
    /** Who is here: [{ name, color, me, here, machine }]. */
    people(run) { return feed('people', run); },
    /** What was asked for and said here, from the first day on, and what came of it: [{ id, by, me, color, at, text, says, made, talk, to, state }]. */
    chat(run) { return feed('chat', run); },
    say(topic, data) { send({ do: 'say', args: [String(topic), clone(data ?? null)] }); },
    hear(topic, run) { const t = String(topic); if (!ears.has(t)) ears.set(t, new Set()); ears.get(t).add(run); return () => ears.get(t).delete(run); },
    /** Asks the model this person chose. { json: true } gives back a value. onText gets the words as they come. */
    async ask(prompt, { json = false, onText = null } = {}) { const text = await call('ask', [typeof prompt === 'string' ? prompt : JSON.stringify(prompt), { json }], onText); if (!json) return text; const m = /```(?:json)?\s*([\s\S]*?)```/.exec(text) ?? [null, text]; try { return JSON.parse(m[1]); } catch { const s = m[1], i = s.search(/[[{]/), j = Math.max(s.lastIndexOf(']'), s.lastIndexOf('}')); return JSON.parse(s.slice(i, j + 1)); } },
    hand: (agent, text) => call('hand', [agent, text]),
    run: (command) => call('run', [String(command)]),
    /** Heavy work: runs work(item, data) for every item, on this computer and on those of others who help, and gives all the answers in order. onPart(answer, i, { done, of, helpers, by }) as they come; by is whose computer did it, or null for this one. */
    spread(items, work, { data, onPart = null } = {}) {
      if (typeof work !== 'function') throw TypeError('Give the work as a function: space.spread(items, (item, data) => answer).'); const list = [...items], out = new Array(list.length), it = takeAlong(work, typeof this === 'function' ? this : W.eval, data); // `this`: how a name is looked up where the call stands (loops.mjs)
      const all = call('spread', [list, it.code, it.data], ({ got, ...how }) => { for (const [i, x, by] of got) { out[i] = x; if (onPart) safely(() => onPart(x, i, { ...how, by })); } }).then(() => out, (e) => { if (e.name !== 'AbortError') trouble(e, ' (in the work given to space.spread)'); throw Object.assign(e, { told: true }); }), id = seq; // also when the piece hides it from the person: whoever mends it has to know
      all.stop = () => send({ do: 'unspread', args: [id] }); return all;
    },
    async fetch(url, options = {}) { const o = options ?? {}, r = await call('fetch', [String(url?.url ?? url), { method: o.method, headers: o.headers ? Object.fromEntries(new Headers(o.headers)) : undefined, body: typeof o.body === 'string' ? o.body : o.body == null ? undefined : String(o.body) }]); return new Response([204, 304].includes(r.status) ? null : r.body, { status: r.status, headers: r.headers }); },
    open: (url) => send({ do: 'open', args: [String(url)] }),
    /** Files stay with the canvas. Each is a record too: { id: 'file:…', name, type, size }. */
    addFile: (file, name) => { const b = file instanceof Blob ? file : new Blob([typeof file === 'string' || ArrayBuffer.isView(file) || file instanceof ArrayBuffer ? file : JSON.stringify(file)]); return call('file', [b, String(name ?? b.name ?? 'file')]); },
    openFile: (id) => call('bytes', [String(id)]), saveFile: (id) => send({ do: 'save', args: [String(id)] }),
    // the canvas itself
    build: (text, { piece: target = null, mine = false, once = null } = {}) => call('build', [String(text), target, mine === true, once]),
    stop: (id) => send({ do: 'stop', args: [id] }), panel: (what) => send({ do: 'panel', args: [String(what)] }), // opens the canvas's own settings: people, model, machines, back
    work: (run) => feed('work', run), pieces: (run) => feed('pieces', run), camera: (run) => feed('camera', run), theme: (run) => feed('theme', run),
    place: (id, where) => call('place', [String(id), clone(where)]), close: (id) => call('close', [String(id)]), show: (id) => call('show', [String(id)]), aim: (id = null) => call('aim', [id === null ? null : String(id)]), use: (name) => call('use', [String(name)]),
    style: (tokens) => call('style', [clone(tokens)]),
  };
  function feed(what, run) { if (!told.has(what)) { told.set(what, { now: undefined, runs: new Set() }); send({ do: 'feed', args: [what] }); } const f = told.get(what); f.runs.add(run); if (f.now !== undefined) safely(() => run(clone(f.now))); return () => f.runs.delete(run); }
  /** The canvas is told only what is different. All the rest may be newer there: this may be a version that has begun while somebody was still busy in the one before. */
  const hold = (all, more) => { if (JSON.stringify(all).length >= 500_000) throw new DOMException('This is too much to keep for one person (500 KB at most). What is for everyone goes into space.set, and files into space.addFile.', 'QuotaExceededError'); info.kept = all; send({ do: 'keep', args: [more] }); };
  const piece = {
    keep(state) { const more = clone(state) ?? {}; hold({ ...info.kept, ...more }, more); },
    change: (text) => call('build', [String(text), info.id]),
    size: (w, h) => call('place', [info.id, { w, h }]), rename: (name) => call('rename', [String(name)]),
  };

  // --- trouble: said to the host in words, so a person can read it and a model can fix it
  function trouble(e, more = '') { if (notes++ > 40) return; send({ trouble: `${e?.name && e?.message ? `${e.name}: ${e.message}` : String(e?.message ?? e)}${more}`, line: where(e) }); }
  /** Where in the tool it went wrong: the innermost place in its own code. Its scripts are told from this one by a name (Chrome), by having been written into the page (Firefox) or by their address (Safari). */
  let page = placed(''), top = 0; // `top`: how many lines this browser counts above the tool
  const where = (e, n = 0) => { const { stack = '' } = Object(e), own = /(?:tool\.js|injectedScript|blob:null\/[\w-]+):(\d+)/.exec(stack); return own ? page.line(own[1] - top) : n && (!stack || e?.name === 'SyntaxError') ? page.line(n - top) : null; };
  const REACH = { 'script-src-elem': 'Libraries must be classic <script src="https://cdn.jsdelivr.net/..."></script> tags in the HTML of the piece, not added later and not modules.', 'connect-src': 'Use await space.fetch(url) to reach the web.', 'form-action': 'A form cannot send anywhere: handle its submit event and call event.preventDefault().' };
  // --- a tool may move the cursor within itself while the person is in it, and may not fetch them over from where they are typing: not when it starts, not while it is
  // tried out unseen, and not when somebody else changes something in it. Newer browsers can forbid that to a frame by themselves; see frame.mjs.
  let gone = true, asked = -1e9; const inIt = () => D.hasFocus() || (!gone && active()) || clock() - asked < 500;
  (function manners() {
    const only = (o, name, else_) => { const f = o?.[name]; if (typeof f === 'function') o[name] = function (...a) { return inIt() ? f.apply(this, a) : else_?.call(this, f, a); }; }, quietly = function (f, a) { const was = this.inert; this.inert = true; try { return f.apply(this, a); } finally { this.inert = was; } };
    for (const K of [W.HTMLElement, W.SVGElement, W.MathMLElement]) only(K?.prototype, 'focus'); only(W, 'focus'); for (const K of [W.HTMLInputElement, W.HTMLTextAreaElement]) only(K.prototype, 'select', function () { try { this.setSelectionRange(0, this.value.length); } catch { /* has no text to select */ } });
    for (const name of ['show', 'showModal']) only(W.HTMLDialogElement?.prototype, name, quietly); for (const name of ['showPopover', 'togglePopover']) only(W.HTMLElement.prototype, name, quietly);
  })();

  function listen() { // a new document forgets who listened to the old one
    const on = (what, run, how) => W.addEventListener(what, (e) => { if (e.isTrusted) run(e); }, how); // what a tool makes up itself is its own affair
    // A click that a script makes, also ours while we try a tool out, does what it does, but brings the cursor nowhere: not into the field of a label, nor into what the browser opens by itself.
    W.addEventListener('click', (e) => { if (e.isTrusted || inIt()) return; const b = e.target.closest?.('button'); for (const x of [e.target.closest?.('label')?.control, b?.commandForElement, b?.popoverTargetElement]) if (x && !x.inert) { x.inert = true; queueMicrotask(() => { x.inert = false; }); } }, true);
    // Enter and Escape that only end a letter made of several keys, as in Japanese or Chinese, reach no tool: many would send what is half written, or throw it away. Safari tells it by the old number alone.
    W.addEventListener('keydown', (e) => { if ((e.isComposing || e.keyCode === 229) && /^(Enter|Escape|Tab|Arrow)/.test(e.key)) e.stopImmediatePropagation(); }, true);
    let tab = -1e9, key_ = -1e9, press_ = -1e9, used = -1e9, heard = false; for (const what of ['pointerdown', 'mousedown', 'keydown', 'input']) on(what, () => { used = clock(); }, true); // the last time that somebody did something in here
    on('keydown', (e) => { if (caret) resume(); key_ = clock(); if (keyOf(e) === 'Tab' && !ctrlOf(e) && !metaOf(e) && !e.altKey) tab = key_; }, true); on('pointerdown', () => { press_ = clock(); heard = held_ = true; caret = null; }, true); on('pointerup', () => { held_ = false; }, true); on('pointercancel', () => { heard = held_ = false; }, true);
    on('mousedown', () => { if (!heard) { press_ = clock(); down(); } heard = false; }, true); // the only word of a press, where a browser tells the see-through layer on top of a finger instead of this tool
    // whoever goes about with the keyboard is led to where they are. The browser may have scrolled by then
    on('focusin', ({ target: e }) => { if (e !== stood) caret = null; if ((gone ? clock() - asked > 500 : clock() - key_ < 500) && clock() - press_ > 700) setTimeout(() => { if (D.activeElement !== e) return; const r = e.getBoundingClientRect(); send({ lead: [r.left, r.top, r.right, r.bottom] }); }, 30); tab = -1e9; /* it has led here, and not out of here */ }, true); on('focusout', ({ target: e }) => { penned = { e, at: clock() }; }, true);
    on('blur', (e) => { if (e.target !== W) return; gone = true; const { e: at, at: when } = penned ?? {}; stood = at && clock() - when < 100 ? at : null; if (stood && (at.isContentEditable || /^(INPUT|TEXTAREA)$/.test(at.tagName)) && clock() - tab > 1000) send({ left: clock() - used, key: at.type === 'password' }); }); on('focus', (e) => { if (e.target === W) send({ has: true }); }); for (const what of ['pointerdown', 'keydown', 'focusin']) on(what, () => { gone = false; }, true); D.addEventListener('invalid', (e) => { if (!inIt()) e.preventDefault(); }, true); // which would put the cursor there
    W.addEventListener('error', (e) => { if (e.target && e.target !== W && e.target.tagName) return void picture(e.target); send({ trouble: e.error ? `${e.error.name}: ${String(e.error.message).replace("Failed to execute 'write' on 'Document': ", '')}` : String(e.message), line: where(e.error, e.lineno) }); }, true);
    W.addEventListener('unhandledrejection', (e) => { if (!e.reason?.told) trouble(e.reason, ' (in a promise)'); });
    D.addEventListener('securitypolicyviolation', (e) => { const why = REACH[e.effectiveDirective]; if (why && e.blockedURI !== 'inline') send({ trouble: `${e.blockedURI} was not reached. ${why}`, line: e.lineNumber ? page.line(e.lineNumber - top) : null }); });
    let last_ = -1e9; for (const what of ['input', 'keydown']) on(what, () => { const now = clock(); if (now - last_ > 700) { last_ = now; send({ typing: what === 'keydown' || active() }); } }, true); // so nobody's tool changes under their hands. A script can type too: then nobody has pressed anything
    D.addEventListener('scroll', (e) => { if (e.target instanceof Element) scrolled.add(e.target); }, true);
    D.addEventListener('focusin', ({ target: e }) => { if (isText(e) && !drafts.has(e)) before.set(e, { value: e.value, at: clock() }); }, true);
    D.addEventListener('change', ({ target: e }) => { const d = drafts.get(e); if (d) d.chosen = true; }, true);
    D.addEventListener('input', ({ target: e }) => { if (isText(e)) { const d = drafts.get(e) ?? before.get(e); drafts.set(e, { was: d?.was ?? d?.value ?? '', raw: d?.raw, of: d?.of, at: d?.at ?? 0, now: e.value }); } }, true);
    // what the canvas needs to know of the pointer and the keys, since this frame is what gets them
    let last = 0; on('pointermove', (e) => { if (grab) return send({ drag: [e.screenX - grab[0], e.screenY - grab[1]] }); if (e.timeStamp - last > 45) { last = e.timeStamp; send({ at: [e.clientX, e.clientY] }); } }, { passive: true, capture: true });
    // A finger that comes down may only be there to scroll, and then the browser takes it back. So it counts when it goes up again, or when it has stayed for a while.
    let grab = null, soon = 0; const down = () => { clearTimeout(soon); soon = 0; send({ down: true }); };
    on('pointerdown', (e) => { if (e.pointerType === 'touch') { send({ finger: true }); clearTimeout(soon); soon = setTimeout(down, 300); } else down(); if (e.target.closest?.('[data-grab]') && !e.target.closest('button,a,input,textarea,select,[contenteditable]')) { grab = [e.screenX, e.screenY]; e.target.setPointerCapture?.(e.pointerId); send({ grab: true }); } }, true);
    const drop = () => { if (grab) { grab = null; send({ drop: true }); } }; on('pointerup', () => { if (soon) down(); drop(); }, true); on('pointercancel', () => { clearTimeout(soon); soon = 0; drop(); }, true);
    on('wheel', (e) => { if (e.defaultPrevented) return; if (e.ctrlKey || e.metaKey) { e.preventDefault(); return send({ wheel: [e.deltaX, e.deltaY, true, e.clientX, e.clientY] }); } for (let x = e.target; x instanceof Element; x = x.parentElement) { const s = getComputedStyle(x), y = Math.abs(e.deltaY) >= Math.abs(e.deltaX); if (y ? x.scrollHeight > x.clientHeight + 1 && /auto|scroll/.test(s.overflowY + (x === D.documentElement ? 'auto' : '')) : x.scrollWidth > x.clientWidth + 1 && /auto|scroll/.test(s.overflowX)) return; } send({ wheel: [e.deltaX, e.deltaY, false, e.clientX, e.clientY] }); }, { passive: false });
    on('keydown', (e) => { const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable, key = keyOf(e).toLowerCase(); if (key === 'escape' || ((ctrlOf(e) || metaOf(e)) && (key === 'k' || (key === 'f' && info?.finds && !shiftOf(e) && !e.altKey && !e.defaultPrevented) || (!typing && key === 'z' && !e.defaultPrevented)))) { /* a tool with an undo of its own has done it by now */ if (key !== 'escape') e.preventDefault(); send({ key: { key, shift: shiftOf(e), held: e.repeat } }); } });
    on('keyup', (e) => { if (keyOf(e) === 'Escape') send({ key: { key: 'escape', up: true } }); });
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
    // a file dropped or pasted where the piece has no use for it goes to the canvas
    W.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
    for (const [what, from] of [['drop', 'dataTransfer'], ['paste', 'clipboardData']]) W.addEventListener(what, (e) => { const f = e.isTrusted ? [...(e[from]?.files ?? [])] : []; if (!f.length || e.defaultPrevented) return; e.preventDefault(); send({ take: f, on: what === 'drop' ? [e.clientX, e.clientY] : null }); });
  }

  // --- things pages expect that a sealed page does not have
  const stored = new Map(), restore = () => { stored.clear(); for (const [k, v] of Object.entries(info.kept?.$box ?? {})) stored.set(k, v); }; // what it has in localStorage
  let large = false, fills = null, penned = null, stood = null, caret = null; // penned: what lost the keyboard last. stood: the same, if it lost it because the keyboard has left this tool. caret: where in there the cursor was, in the version before this one
  function furnish() {
    const put = (name, value) => { try { Object.defineProperty(W, name, { value, writable: true, configurable: true, enumerable: true }); } catch { /* this browser will not have it */ } };
    Object.defineProperty(W, '__go', { value: go }); put('space', space); put('piece', Object.assign(piece, { id: info.id, name: info.name })); Object.defineProperty(piece, 'kept', { get: () => clone(info.kept) ?? {} });
    Object.defineProperty(space, 'me', { get: () => clone(info.me) });
    restore(); const store = (more) => { const all = { ...info.kept?.$box, ...more }; for (const k of Object.keys(more)) if (more[k] === null) delete all[k]; hold({ ...info.kept, $box: all }, { $box: more }); restore(); };
    put('localStorage', { getItem: (k) => stored.get(String(k)) ?? null, setItem: (k, v) => { if (stored.get(String(k)) !== String(v)) store({ [k]: String(v) }); }, removeItem: (k) => { if (stored.has(String(k))) store({ [k]: null }); }, clear: () => { if (stored.size) store(Object.fromEntries([...stored.keys()].map((k) => [k, null]))); }, key: (i) => [...stored.keys()][i] ?? null, get length() { return stored.size; } });
    const session = new Map(); put('sessionStorage', { getItem: (k) => session.get(String(k)) ?? null, setItem: (k, v) => void session.set(String(k), String(v)), removeItem: (k) => void session.delete(String(k)), clear: () => session.clear(), key: (i) => [...session.keys()][i] ?? null, get length() { return session.size; } });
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
    page = placed(m.code, { whole: top > 0, away: mute ? (js) => URL.createObjectURL(new Blob([js], { type: 'text/javascript;charset=utf-8' })) : null }); D.write(page.html); D.close();
    const shown = () => late(() => { dress(info.theme); send({ shown: seen() }); }, 60);
    if (D.readyState === 'complete') shown(); else W.addEventListener('load', shown, { once: true });
  }
  let works = null; // in a frame that only works
  function hear(m) {
    began = 0; // what ran before has ended, or this would not run
    if (m.ping) return send({ pong: true }); if (m.engine) return (works ??= engine(send))(m.engine);
    if (m.become) return become(m.become);
    if (m.answer) { const c = calls.get(m.answer); if (!c) return; if ('part' in m) return c.onPart?.(m.part); calls.delete(m.answer); if (m.error) c.no(Object.assign(Error(m.error), { name: m.name ?? 'Error' })); else c.ok(m.value); return; }
    if (m.saved) { for (const [id, wait] of pending) { for (const [f, n] of wait) if (n <= m.saved) wait.delete(f); if (!wait.size) pending.delete(id); } }
    if (m.records) for (const [id, r] of m.records) { const wait = pending.get(id), mine = kinds.get(kindOf(id))?.get(id); if (wait?.has('$gone')) continue; if (r && wait && mine) for (const f of wait.keys()) { if (f in mine) r[f] = mine[f]; else delete r[f]; } for (const b of [...texts.values()]) if (b.id === id) { const value = arrived(b, typeof r?.[b.f] === 'string' ? r[b.f] : ''); if (r) r[b.f] = value; } lay(id, r); }
    if (m.kind) { const [kind, rows] = m.kind, s = kinds.get(kind) ?? new Map(); for (const r of rows) if (!pending.has(r.id)) s.set(r.id, r); kinds.set(kind, s); for (const r of rows) stir(r.id); reread({ [kind]: rows }); } // that there is nothing of a kind is no news: who watches it has been told so
    if (m.whole) { // all there is, anew. The tool hears only of what is different: one that does something whenever something changes would do it for nothing
      const had = new Map(kinds), is = (r) => JSON.stringify(r); kinds.clear(); for (const [kind, rows] of Object.entries(m.whole)) kinds.set(kind, new Map(rows.map((r) => [r.id, r])));
      for (const kind of new Set([...had.keys(), ...kinds.keys()])) { const old = had.get(kind), now = kinds.get(kind); if (!old) stir(kind); for (const id of new Set([...(old?.keys() ?? []), ...(now?.keys() ?? [])])) if (is(old?.get(id)) !== is(now?.get(id))) stir(id); } reread(m.whole);
    }
    if (m.marks) { for (const b of texts.values()) if (b.id === m.marks[0] && b.f === m.marks[1]) { b.marks = m.marks[2]; paint(b); } }
    if (m.over) { let value = null; try { value = begun(m.quiet === true); } catch { /* the tool has broken what this relies on */ } send({ answer: m.over, value }); } if (m.kept) { info.kept = m.kept; restore(); } if (m.takes) try { goOn(m.takes); } catch { /* one of the two versions has broken what this relies on */ } if (m.back) resume(); // Firefox forgets where in here the keyboard was, and a new version never knew
    if (m.said?.[0] === 'focus' && m.said[2] === null) asked = clock(); // the canvas itself, for the person
    if (m.said) for (const run of ears.get(m.said[0]) ?? []) safely(() => run(m.said[1], m.said[2]));
    if (m.seek) seek(m.seek);
    if (m.feed) { const f = told.get(m.feed[0]); if (f) { f.now = m.feed[1]; for (const run of f.runs) safely(() => run(clone(f.now))); } }
    if (m.theme) { info.theme = m.theme; dress(m.theme); } if ('column' in m) { info.column = m.column; dress(info.theme); } // one tool under another, as on a phone
    if ('large' in m && m.large !== large) { large = m.large; D.dispatchEvent(new Event('fullscreenchange')); }
    if (m.me) info.me = m.me; if (m.real) info.trial = false; // it was tried out, and is the tool itself now
    if (m.look) send({ answer: m.look, value: seen() }); if (m.thing) sized(m.size).then(() => thing(m.at)).catch(() => null).then((value) => send({ answer: m.thing, value: value ?? false })); // no answer at all is something else than that there is nothing of the kind
    if (m.poke) poke().then((did) => send({ answer: m.poke, value: did }));
  }
  /** Somebody looks for one of the records that this tool shows. It hears of it first, so that it can turn to the page that it is on. */
  function seek(id, n = 0) {
    if (!n) W.dispatchEvent(new CustomEvent('sought', { detail: id })); const e = [...D.querySelectorAll('[data-record]')].find((x) => x.dataset.record === id && x.getClientRects().length); if (!e) return void (n < 12 && late(() => seek(id, n + 1), 60));
    e.scrollIntoView({ block: 'center', inline: 'nearest' }); const line = (c) => ({ outline: `2px solid ${c}`, outlineOffset: '2px' }), ink = getComputedStyle(D.documentElement).getPropertyValue('--ink') || 'CanvasText'; e.animate([line(ink), { ...line(ink), offset: 0.6 }, line('transparent')], 2000);
  }
  /** Records have come as a whole. What the canvas has of a text is in them, and not in the records here: those also have what is typed and not sent yet. */
  const reread = (all) => { for (const b of [...texts.values()]) { const rows = all[kindOf(b.id)], r = rows?.find((x) => x.id === b.id); if (!rows || (!r && !b.said)) continue; const v = arrived(b, typeof r?.[b.f] === 'string' ? r[b.f] : ''), mine = shelf(kindOf(b.id)).get(b.id); if (mine) mine[b.f] = v; } };
  // This line to the canvas must not fall into the hands of the tool: whoever has it can say that somebody pressed a button. So nothing here leads to it but `send`. While a message is coming in, `event` would. That
  // is why it is only put down then, without a word that a tool could have changed the meaning of, and taken up a moment later, when another bell rings that leads nowhere.
  let first = { m: null, next: null }, end = first; const bell = new MessageChannel(), ring = bell.port2.postMessage.bind(bell.port2); bell.port1.onmessage = () => { first = first.next; const { m } = first; first.m = null; hear(m); };
  const start = (e) => { if (e.source !== up || !e.data?.piece || !e.ports[0]) return; W.removeEventListener('message', start); const line = e.ports[0]; post = line.postMessage.bind(line); line.onmessage = (e) => { end = end.next = { m: dataOf(e), next: null }; ring(0); }; send({ hello: { contained } }); };
  W.addEventListener('message', start);
  up.postMessage({ sealed: true }, '*');
})();
