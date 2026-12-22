// Lives inside every sealed frame. It becomes the piece it is given, and gives it `space` (the shared data, the people, the
// models, the machines) and `piece` (itself). The frame has no other way out, so everything here is asked of the host.
(() => {
  'use strict';
  const up = parent, W = window, D = document, clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x))), late = setTimeout.bind(W), later_ = queueMicrotask.bind(W);
  let port = null, seq = 0, info = null, notes = 0;
  const calls = new Map(), kinds = new Map(), watchers = new Map(), pending = new Map(), ears = new Map(), told = new Map();
  /** Whether this browser holds the page to its connection list: then nothing can leave it, whatever it tries. (The check is Wasm Spindle's.) */
  /** Asked before each round of a loop (see loops.mjs). One that has gone on for seconds without a pause will not end. */
  let began = 0, rounds = 0; const go = () => { if (++rounds & 127) return true; const now = performance.now(); if (!began) { began = now; late(() => { began = 0; }, 0); } else if (now - began > (info?.trial ? 1500 : 5000)) { began = 0; throw Error('A loop here never ends: it went on for seconds without a pause, so it was stopped.'); } return true; };
  const contained = (() => { try { const p = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:9' }] }), held = p.getConfiguration().iceServers.length === 0; p.close(); return held; } catch { return typeof RTCPeerConnection === 'undefined'; } })();
  const send = (m) => port.postMessage(m);
  const call = (what, args, onPart) => new Promise((ok, no) => { const id = ++seq; calls.set(id, { ok, no, onPart }); send({ do: what, id, args }); });
  const kindOf = (id) => { const s = String(id), i = s.indexOf(':'); return i < 0 ? s : s.slice(0, i); };

  // --- the shared records, kept here too so that reading them needs no waiting
  const shelf = (kind) => { if (!kinds.has(kind)) { kinds.set(kind, new Map()); send({ do: 'need', args: [kind] }); } return kinds.get(kind); };
  const look = (id) => { const r = shelf(kindOf(id)).get(String(id)); return r ? { ...r } : null; };
  const list = (kind) => [...shelf(String(kind)).values()].map((r) => ({ ...r })).sort((a, b) => a.$n - b.$n || (a.id < b.id ? -1 : 1));
  let stirred = new Set(), within = false, wrote = false, echoes = 0, loops = false;
  /** Runs what a piece does after a change. When that changes records again, and again, it would go on without end, here or back and forth between two people. */
  const after = (run) => { const was = within; within = true; wrote = false; safely(run); within = was; if (wrote && ++echoes === 1) late(() => { echoes = 0; }, 1500); };
  const stir = (id) => { if (!stirred.size) later_(() => { const now = stirred; stirred = new Set(); for (const key of now) for (const run of watchers.get(key) ?? []) after(run); }); stirred.add(id).add(kindOf(id)); };
  function lay(id, r) { const s = shelf(kindOf(id)); if (r) s.set(id, r); else s.delete(id); stir(id); }
  function change(v) {
    if (within) { if (loops || echoes > 6) { if (!loops) { loops = true; trouble(Error('It changes records inside space.watch, which runs it again, over and over. Change records only when a person does something.')); } return; } wrote = true; }
    const n = ++seq, at = Date.now();
    for (const [id, fields] of Object.entries(v)) {
      const now = shelf(kindOf(id)).get(id), wait = pending.get(id) ?? new Map(); pending.set(id, wait);
      for (const f of Object.keys(fields)) wait.set(f, n);
      if (fields.$gone) lay(id, null);
      else { const next = { $by: info.me.name, $at: at, $n: 1e15 + n, ...now, id, $edited: at }; for (const [f, x] of Object.entries(fields)) if (f[0] !== '$') { if (x === null) delete next[f]; else next[f] = x; } lay(id, next); }
    }
    send({ do: 'set', id: n, args: [v] });
  }
  const fieldsOf = (x) => { const o = {}; for (const [f, v] of Object.entries(clone(x) ?? {})) if (f !== 'id' && f[0] !== '$') o[f] = v; return o; };

  // --- a redraw must not take the cursor out of someone's hands while they type
  const pathTo = (el) => { const out = []; for (let e = el; e && e !== D.body; e = e.parentElement) { if (e.id) { out.push('#' + e.id); break; } const r = e.dataset?.record; if (r) { out.push('@' + r); break; } out.push([...(e.parentElement?.children ?? [])].indexOf(e)); } return out; };
  const at = (path) => { let e = D.body; for (const p of [...path].reverse()) { if (typeof p === 'number') e = e?.children[p]; else e = p[0] === '#' ? D.getElementById(p.slice(1)) : D.querySelector(`[data-record="${CSS.escape(p.slice(1))}"]`); if (!e) return null; } return e; };
  const scrolled = new Set();
  // Words typed and not sent yet outlive a redraw too, also when the person is busy in another piece by then: unless the piece itself changed the field, or now shows something else there.
  const drafts = new Map(), before = new WeakMap(), isText = (e) => e?.matches?.('textarea, select, input:not([type=checkbox], [type=radio], [type=file], [type=button], [type=submit])');
  function safely(run) {
    const a = D.activeElement, typing = a && a !== D.body && ('value' in a || a.isContentEditable) ? { path: pathTo(a), tag: a.tagName, value: a.value, from: null, to: null } : null, rolls = [...scrolled].filter((e) => e.isConnected && (e.scrollTop || e.scrollLeft)).map((e) => ({ e, path: pathTo(e), top: e.scrollTop, left: e.scrollLeft }));
    if (typing) try { typing.from = a.selectionStart; typing.to = a.selectionEnd; } catch { /* not a text field */ }
    for (const [e, d] of drafts) if (!e.isConnected || e.value !== d.now || drafts.size > 30) drafts.delete(e); else d.path = pathTo(e);
    try { run(); } catch (e) { trouble(e); }
    for (const [e, d] of drafts) if (!e.isConnected) { drafts.delete(e); const b = at(d.path); if (b?.tagName === e.tagName && b.value === d.was) { b.value = d.now; drafts.set(b, d); } }
    for (const r of rolls) if (!r.e.isConnected) { const e = at(r.path); if (e) { e.scrollTop = r.top; e.scrollLeft = r.left; scrolled.add(e); } scrolled.delete(r.e); }
    if (typing && !a.isConnected) { const b = at(typing.path); if (b && b.tagName === typing.tag && b !== D.activeElement) { if (typeof typing.value === 'string' && b.type !== 'checkbox' && b.type !== 'radio') b.value = typing.value; const back = () => { if (!b.isConnected) return; b.focus({ preventScroll: true }); try { if (typing.from !== null) b.setSelectionRange(typing.from, typing.to); } catch { /* no selection there */ } }; if (D.hasFocus()) back(); else W.addEventListener('focus', back, { once: true }); } } // never out of the hands of someone who has gone on to another piece
  }

  const space = {
    /** Every record of a kind, oldest first: [{ id, ...fields, $by, $at }]. */
    list, get: look,
    /** Runs now, and again after every change by anyone. `what` is a kind ("task") or one record's id ("task:x1"). */
    watch(what, run) { const key = String(what), one = key.includes(':'), go = () => run(one ? look(key) : list(key)); shelf(kindOf(key)); if (!watchers.has(key)) watchers.set(key, new Set()); watchers.get(key).add(go); after(go); return () => watchers.get(key)?.delete(go); },
    add(kind, fields = {}) { const id = `${kind}:${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join('')}`; change({ [id]: fieldsOf(fields) }); return id; },
    set(id, fields) { if (id && typeof id === 'object') return change(Object.fromEntries(Object.entries(id).map(([k, v]) => [k, fieldsOf(v)]))); change({ [String(id)]: fieldsOf(fields) }); },
    remove(id) { change({ [String(id)]: { $gone: true } }); },
    /** Who is here: [{ name, color, me, here, machine }]. */
    people(run) { return feed('people', run); },
    say(topic, data) { send({ do: 'say', args: [String(topic), clone(data ?? null)] }); },
    hear(topic, run) { const t = String(topic); if (!ears.has(t)) ears.set(t, new Set()); ears.get(t).add(run); return () => ears.get(t).delete(run); },
    /** Asks the model this person chose. { json: true } gives back a value. onText gets the words as they come. */
    async ask(prompt, { json = false, onText = null } = {}) { const text = await call('ask', [typeof prompt === 'string' ? prompt : JSON.stringify(prompt), { json }], onText); if (!json) return text; const m = /```(?:json)?\s*([\s\S]*?)```/.exec(text) ?? [null, text]; try { return JSON.parse(m[1]); } catch { const s = m[1], i = s.search(/[[{]/), j = Math.max(s.lastIndexOf(']'), s.lastIndexOf('}')); return JSON.parse(s.slice(i, j + 1)); } },
    hand: (agent, text) => call('hand', [agent, text]),
    run: (command) => call('run', [String(command)]),
    async fetch(url, options = {}) { const o = options ?? {}, r = await call('fetch', [String(url?.url ?? url), { method: o.method, headers: o.headers ? Object.fromEntries(new Headers(o.headers)) : undefined, body: typeof o.body === 'string' ? o.body : o.body == null ? undefined : String(o.body) }]); return new Response([204, 304].includes(r.status) ? null : r.body, { status: r.status, headers: r.headers }); },
    open: (url) => send({ do: 'open', args: [String(url)] }),
    /** Files stay with the canvas. Each is a record too: { id: 'file:…', name, type, size }. */
    addFile: (file, name) => { const b = file instanceof Blob ? file : new Blob([typeof file === 'string' || ArrayBuffer.isView(file) || file instanceof ArrayBuffer ? file : JSON.stringify(file)]); return call('file', [b, String(name ?? b.name ?? 'file')]); },
    openFile: (id) => call('bytes', [String(id)]), saveFile: (id) => send({ do: 'save', args: [String(id)] }),
    // the canvas itself
    build: (text, { piece: target = null, mine = false } = {}) => call('build', [String(text), target, mine === true]),
    stop: (id) => send({ do: 'stop', args: [id] }), panel: (what) => send({ do: 'panel', args: [String(what)] }), // opens the canvas's own settings: people, model, machines, back
    work: (run) => feed('work', run), pieces: (run) => feed('pieces', run), camera: (run) => feed('camera', run), theme: (run) => feed('theme', run),
    place: (id, where) => call('place', [String(id), clone(where)]), close: (id) => call('close', [String(id)]), show: (id) => call('show', [String(id)]),
    style: (tokens) => call('style', [clone(tokens)]),
  };
  function feed(what, run) { if (!told.has(what)) { told.set(what, { now: undefined, runs: new Set() }); send({ do: 'feed', args: [what] }); } const f = told.get(what); f.runs.add(run); if (f.now !== undefined) safely(() => run(clone(f.now))); return () => f.runs.delete(run); }
  const piece = {
    keep(state) { info.kept = { ...info.kept, ...clone(state) }; send({ do: 'keep', args: [info.kept] }); },
    change: (text) => call('build', [String(text), info.id]),
    size: (w, h) => call('place', [info.id, { w, h }]), rename: (name) => call('rename', [String(name)]),
  };

  // --- trouble: said to the host in words, so a person can read it and a model can fix it
  function trouble(e, more = '') { if (notes++ > 40) return; const at = /piece\.html:(\d+)|<anonymous>:(\d+)|:(\d+):\d+\)?$/m.exec(e?.stack ?? ''); send({ trouble: `${e?.name && e?.message ? `${e.name}: ${e.message}` : String(e?.message ?? e)}${more}`, line: at ? +(at[1] ?? at[2] ?? at[3]) : null }); }
  const REACH = { 'script-src-elem': 'Libraries must be classic <script src="https://cdn.jsdelivr.net/..."></script> tags in the HTML of the piece, not added later and not modules.', 'connect-src': 'Use await space.fetch(url) to reach the web.', 'form-action': 'A form cannot send anywhere: handle its submit event and call event.preventDefault().' };
  function listen() { // a new document forgets who listened to the old one
    W.addEventListener('error', (e) => { if (e.target && e.target !== W && e.target.tagName) return void picture(e.target); send({ trouble: e.error ? `${e.error.name}: ${e.error.message}` : String(e.message), line: e.lineno || null }); }, true);
    W.addEventListener('unhandledrejection', (e) => trouble(e.reason, ' (in a promise)'));
    D.addEventListener('securitypolicyviolation', (e) => { const why = REACH[e.effectiveDirective]; if (why && e.blockedURI !== 'inline') send({ trouble: `${e.blockedURI} was not reached. ${why}`, line: e.lineNumber || null }); });
    let typed = 0; D.addEventListener('input', () => { if (Date.now() - typed > 700) { typed = Date.now(); send({ typing: true }); } }, true); // so nobody's tool changes under their hands
    D.addEventListener('scroll', (e) => { if (e.target instanceof Element) scrolled.add(e.target); }, true);
    D.addEventListener('focusin', ({ target: e }) => { if (isText(e) && !drafts.has(e)) before.set(e, e.value); }, true);
    D.addEventListener('input', ({ target: e }) => { if (isText(e)) drafts.set(e, { was: drafts.get(e)?.was ?? before.get(e) ?? '', now: e.value }); }, true);
    // what the canvas needs to know of the pointer and the keys, since this frame is what gets them
    let last = 0; W.addEventListener('pointermove', (e) => { if (grab) return send({ drag: [e.screenX - grab[0], e.screenY - grab[1]] }); if (e.timeStamp - last > 45) { last = e.timeStamp; send({ at: [e.clientX, e.clientY] }); } }, { passive: true, capture: true });
    let grab = null; W.addEventListener('pointerdown', (e) => { send({ down: true }); if (e.target.closest?.('[data-grab]') && !e.target.closest('button,a,input,textarea,select,[contenteditable]')) { grab = [e.screenX, e.screenY]; e.target.setPointerCapture?.(e.pointerId); send({ grab: true }); } }, true);
    const drop = () => { if (grab) { grab = null; send({ drop: true }); } }; W.addEventListener('pointerup', drop, true); W.addEventListener('pointercancel', drop, true);
    W.addEventListener('wheel', (e) => { if (e.defaultPrevented) return; if (e.ctrlKey || e.metaKey) { e.preventDefault(); return send({ wheel: [e.deltaX, e.deltaY, true, e.clientX, e.clientY] }); } for (let x = e.target; x instanceof Element; x = x.parentElement) { const s = getComputedStyle(x), y = Math.abs(e.deltaY) >= Math.abs(e.deltaX); if (y ? x.scrollHeight > x.clientHeight + 1 && /auto|scroll/.test(s.overflowY + (x === D.documentElement ? 'auto' : '')) : x.scrollWidth > x.clientWidth + 1 && /auto|scroll/.test(s.overflowX)) return; } send({ wheel: [e.deltaX, e.deltaY, false, e.clientX, e.clientY] }); }, { passive: false });
    W.addEventListener('keydown', (e) => { const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable; if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || (!typing && e.key.toLowerCase() === 'z')))) { if (e.key !== 'Escape') e.preventDefault(); send({ key: { key: e.key.toLowerCase(), shift: e.shiftKey, held: e.repeat } }); } });
    W.addEventListener('keyup', (e) => { if (e.key === 'Escape') send({ key: { key: 'escape', up: true } }); });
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
    for (const [what, from] of [['drop', 'dataTransfer'], ['paste', 'clipboardData']]) W.addEventListener(what, (e) => { const f = [...(e[from]?.files ?? [])]; if (!f.length || e.defaultPrevented) return; e.preventDefault(); send({ take: f, on: what === 'drop' ? [e.clientX, e.clientY] : null }); });
  }

  // --- things pages expect that a sealed page does not have
  function furnish() {
    const put = (name, value) => { try { Object.defineProperty(W, name, { value, writable: true, configurable: true, enumerable: true }); } catch { /* this browser will not have it */ } };
    Object.defineProperty(W, '__go', { value: go }); put('space', space); put('piece', Object.assign(piece, { id: info.id, name: info.name })); Object.defineProperty(piece, 'kept', { get: () => clone(info.kept) ?? {} });
    Object.defineProperty(space, 'me', { get: () => clone(info.me) });
    const box = new Map(Object.entries(info.kept?.$box ?? {})), saveBox = () => piece.keep({ $box: Object.fromEntries(box) });
    put('localStorage', { getItem: (k) => box.get(String(k)) ?? null, setItem: (k, v) => { box.set(String(k), String(v)); saveBox(); }, removeItem: (k) => { box.delete(String(k)); saveBox(); }, clear: () => { box.clear(); saveBox(); }, key: (i) => [...box.keys()][i] ?? null, get length() { return box.size; } });
    const session = new Map(); put('sessionStorage', { getItem: (k) => session.get(String(k)) ?? null, setItem: (k, v) => void session.set(String(k), String(v)), removeItem: (k) => void session.delete(String(k)), clear: () => session.clear(), key: (i) => [...session.keys()][i] ?? null, get length() { return session.size; } });
    const own = W.fetch.bind(W); put('fetch', (url, o) => (/^(blob|data):/.test(String(url?.url ?? url)) ? own(url, o) : space.fetch(url, o)));
    put('open', (url) => { if (url) space.open(url); return null; });
    for (const [name, back] of [['alert', undefined], ['confirm', false], ['prompt', null]]) put(name, (text) => { trouble(`${name}(${JSON.stringify(String(text ?? '')).slice(0, 80)}) shows nothing here. Draw it in the piece instead.`); return back; });
    if (!contained) for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection']) try { delete W[name]; put(name, undefined); } catch { /* not here */ }
  }

  const dress = (tokens) => { const s = D.documentElement?.style; if (!s) return; for (const [k, v] of Object.entries(tokens)) s.setProperty('--' + k, v); s.colorScheme = tokens.scheme ?? 'light'; };
  /** What a person can see now: which records, which words. The host compares two versions with it, so nothing disappears unnoticed. */
  // In a tab nobody looks at, Chrome lays nothing out: words are then read without the help of the layout, and what is hidden is told by its style.
  const laid = () => W.innerWidth > 0 && D.body?.getClientRects().length > 0;
  const words = () => { if (!D.body) return ''; if (laid()) return D.body.innerText; const w = D.createTreeWalker(D.body, NodeFilter.SHOW_TEXT, (n) => (/^(SCRIPT|STYLE|TEMPLATE)$/.test(n.parentElement?.tagName) || !n.data.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)), out = []; while (w.nextNode()) out.push(w.currentNode.data.trim()); return out.join('\n'); };
  const visible = (e) => { if (!e.isConnected || e.disabled) return false; if (laid()) return e.getClientRects().length > 0; for (let x = e; x instanceof Element; x = x.parentElement) if (getComputedStyle(x).display === 'none') return false; return true; };
  const seen = () => ({ records: [...new Set([...D.querySelectorAll('[data-record]')].map((e) => e.dataset.record))].slice(0, 20000), text: words().slice(0, 200_000) + '\n' + [...D.querySelectorAll('input,textarea,select')].map((e) => (e.type === 'password' ? '' : e.value)).join('\n').slice(0, 100_000), things: D.body ? D.body.querySelectorAll('*').length : 0, wide: (D.documentElement?.scrollWidth ?? 0) - (D.documentElement?.clientWidth ?? 0), high: D.documentElement?.scrollHeight ?? 0 });

  /** Tries the piece out as a person would: fills things in, clicks what can be clicked. Only ever done in a hidden copy whose writes go nowhere. */
  async function poke() {
    const did = [], label = (e) => (e.innerText || e.value || e.title || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 40);
    const rest = (ms) => (D.hidden ? new Promise((r) => { const c = new MessageChannel(), end = performance.now() + ms; c.port1.onmessage = () => (performance.now() < end ? c.port2.postMessage(0) : r()); c.port2.postMessage(0); }) : new Promise((r) => late(r, ms))); // timers of a hidden tab run once a second at most
    const fill = () => { for (const e of D.querySelectorAll('input,textarea,select')) { if (!visible(e) || e.readOnly) continue; const type = (e.type || '').toLowerCase(); if (['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'hidden', 'image'].includes(type)) continue; if (e.tagName === 'SELECT') { if (e.options.length > 1) e.selectedIndex = 1; } else if (!e.value) e.value = { number: '3', range: '3', date: '2030-01-02', time: '10:30', 'datetime-local': '2030-01-02T10:30', month: '2030-01', week: '2030-W02', color: '#336699', email: 'a@b.co', url: 'https://example.com', tel: '123' }[type] ?? 'Try'; for (const what of ['input', 'change']) e.dispatchEvent(new Event(what, { bubbles: true })); } };
    const step = async (what, run) => { send({ doing: what }); did.push(what); try { run(); } catch (e) { trouble(e); } await rest(25); };
    fill(); await rest(20);
    for (const f of [...D.forms].slice(0, 3)) if (visible(f)) await step(`sent the form ${label(f).split('\n')[0]}`, () => f.requestSubmit());
    const clicked = new Set();
    for (let round = 0; round < 14; round++) { const b = [...D.querySelectorAll('button,[role=button],input[type=checkbox],[onclick],summary')].find((e) => visible(e) && !clicked.has(label(e))); if (!b) break; clicked.add(label(b)); fill(); await step(`clicked “${label(b)}”`, () => b.click()); }
    await rest(60); send({ doing: null }); return did;
  }
  function become(m) {
    info = m; for (const [kind, rows] of Object.entries(m.records)) kinds.set(kind, new Map(rows.map((r) => [r.id, r])));
    D.open(); listen(); files(); furnish(); dress(m.theme);
    D.write(`<!doctype html><meta charset="utf-8"><style>${m.base}</style>`); dress(m.theme);
    D.write(m.code); D.close();
    const shown = () => late(() => { dress(info.theme); send({ shown: seen() }); }, 60);
    if (D.readyState === 'complete') shown(); else W.addEventListener('load', shown, { once: true });
  }
  function hear({ data: m }) {
    if (m.ping) return send({ pong: true });
    if (m.become) return become(m.become);
    if (m.answer) { const c = calls.get(m.answer); if (!c) return; if ('part' in m) return c.onPart?.(m.part); calls.delete(m.answer); if (m.error) c.no(Object.assign(Error(m.error), { name: m.name ?? 'Error' })); else c.ok(m.value); return; }
    if (m.saved) { for (const [id, wait] of pending) { for (const [f, n] of wait) if (n <= m.saved) wait.delete(f); if (!wait.size) pending.delete(id); } }
    if (m.records) for (const [id, r] of m.records) { const wait = pending.get(id), mine = kinds.get(kindOf(id))?.get(id); if (wait?.has('$gone')) continue; if (r && wait && mine) for (const f of wait.keys()) { if (f in mine) r[f] = mine[f]; else delete r[f]; } lay(id, r); }
    if (m.kind) { const s = kinds.get(m.kind[0]) ?? new Map(); for (const r of m.kind[1]) if (!pending.has(r.id)) s.set(r.id, r); kinds.set(m.kind[0], s); stir(m.kind[0]); }
    if (m.whole) { for (const s of kinds.values()) for (const id of [...s.keys()]) stir(id); kinds.clear(); for (const [kind, rows] of Object.entries(m.whole)) { kinds.set(kind, new Map(rows.map((r) => [r.id, r]))); stir(kind); for (const r of rows) stir(r.id); } }
    if (m.said) for (const run of ears.get(m.said[0]) ?? []) safely(() => run(m.said[1], m.said[2]));
    if (m.feed) { const f = told.get(m.feed[0]); if (f) { f.now = m.feed[1]; for (const run of f.runs) safely(() => run(clone(f.now))); } }
    if (m.theme) { info.theme = m.theme; dress(m.theme); }
    if (m.me) info.me = m.me;
    if (m.look) send({ answer: m.look, value: seen() });
    if (m.poke) poke().then((did) => send({ answer: m.poke, value: did }));
  }
  const start = (e) => { if (e.source !== up || !e.data?.piece || !e.ports[0]) return; W.removeEventListener('message', start); port = e.ports[0]; port.onmessage = hear; send({ hello: { contained } }); };
  W.addEventListener('message', start);
  up.postMessage({ sealed: true }, '*');
})();
