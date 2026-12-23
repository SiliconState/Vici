// A canvas on the front page, in a frame of its own. It is what a canvas is anywhere: the tools run in their sealed frames, every change is signed, sealed and kept in a
// history, and whoever is on it has a copy of their own that hears from the others. Two things are played. The people: a script (plays/) moves their pointers, writes in
// the bar, and changes things in their names. And the answers of the model, which were written beforehand. Whoever reaches in has it for themselves from then on.

/** Stands in front of every tool here: while the reader has stopped the canvas, no picture follows the last one. One that is new still draws itself first, and then does as it was told last. */
const HOLD = (stop) => `<script>(()=>{const next=requestAnimationFrame.bind(window),held=[],born=performance.now();let stop=false,soon=0;const set=(on)=>{stop=on;if(!on)for(const f of held.splice(0))next(f)},obey=(on)=>{const left=born+900-performance.now();clearTimeout(soon);if(on&&left>0)soon=setTimeout(set,left,true);else set(on)};window.requestAnimationFrame=(f)=>next((t)=>{if(stop)held.push(f);else f(t)});space.hear('stage',(m)=>{if('stop'in m)obey(m.stop)});${stop ? 'obey(true)' : ''}})()<\/script>`;
/** Tells when somebody reaches in, and not when they only come past: with a finger that moves the page along, or with a key that leads from one thing to the next. It runs in the
 * tools too, so it knows nothing of what is around it. */
function reach(run) {
  let by = null, at = null, soon = 0; const on = (what, f) => addEventListener(what, (e) => { if (e.isTrusted) f(e); }, { capture: true, passive: true }), off = () => { by = null; clearTimeout(soon); };
  on('pointerdown', (e) => { if (e.pointerType !== 'touch') return run('pointer'); off(); by = e.pointerId; at = [e.clientX, e.clientY]; });
  on('pointermove', (e) => { if (e.pointerId !== by || Math.hypot(e.clientX - at[0], e.clientY - at[1]) < 12) return; by = null; soon = setTimeout(run, 120, 'pointer'); }); // the browser may still take it for scrolling, and says so
  on('pointerup', (e) => { if (e.pointerId === by) { off(); run('pointer'); } }); on('pointercancel', off);
  on('keydown', (e) => { if (!e.ctrlKey && !e.metaKey && !/^(Tab|Shift|Control|Alt|Meta|CapsLock|Escape|PageUp|PageDown|F[0-9]+)$/.test(e.key)) run('key'); });
}
/** Goes along into every tool here: it says where something stands in it, does what a person would do there, and tells when a real one does something. Until then a finger that moves
 * over it moves the page, also over a tool that would have it for itself. */
const HAND = (id, yours) => `<style>html:not(.yours) *{touch-action:pan-y!important}</style><script>(()=>{const me=${JSON.stringify(id)},own=()=>document.documentElement.classList.add('yours'),one=(q,n=0)=>{const a=document.querySelectorAll(q);return a[n<0?a.length+n:n]},box=(e)=>{if(!e)return null;const r=e.getBoundingClientRect();return[r.left+r.width/2,r.top+r.height/2,r.width,r.height]};${yours ? 'own();' : ''}space.hear('stage',(m)=>{if(m.yours)own();if(m.to!==me)return;const e=one(m.at,m.nth);if(m.n)space.say('stage',{n:m.n,box:box(e)});if('type'in m&&e){e.value=m.type;e.dispatchEvent(new Event('input',{bubbles:true}))}if(m.press)e?.click();if(m.send)e?.requestSubmit()});(${reach})((taken)=>space.say('stage',{taken}))})()<\/script>`;
const ARROW = '<svg viewBox="0 0 18 20"><path d="M1 1l5.5 16 2.6-6.6L16 8z" stroke="#fff" stroke-width="1.5"/></svg><i></i>', BAR = '_piece:bar', smooth = (t) => t * t * t * (t * (6 * t - 15) + 10), clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function show({ Canvas, Code, Space, memory, newKey, newSpace, tabs, SHELL, STARTERS, FILES, renewed, frameUrl, el, extra = {} }) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, wakes = new Set(), copies = new Map(), pointers = new Map(), asks = new Map(), known = new Set([...STARTERS, FILES.code]); let plain = '', canvas = null, code = null, next = null, answer = null, typing = false, place = null, unseen = false, held = still, paused = false, over = null, reached = false, nudged = null, n = 0, going = false;
  // What is played never takes the keyboard from whoever reads the page.
  const focus = HTMLElement.prototype.focus; HTMLElement.prototype.focus = function (o) { if (over) focus.call(this, o); };
  const tell = (what, more = {}) => frameElement?.dispatchEvent(new CustomEvent('stage', { detail: { what, ...more } })), playing = () => !over;

  // --- time, which stands still while nobody can see it
  const clock = () => { paused = (unseen || (held && !still)) && !over; if (!paused) { for (const ok of wakes) ok(); wakes.clear(); } }, all = (m) => { for (const f of canvas ? new Set([...canvas.frames.values(), ...canvas.coming.values()]) : []) f.post({ said: ['stage', m, null] }); }, stop = (on) => all({ stop: on });
  /** For whoever wants little motion, what is played happens at once, and the tools stand still. After every change they have a moment to draw it. */
  const nudge = () => { if (!still || !held) return; clearTimeout(nudged); stop(false); nudged = setTimeout(() => stop(held), 900); };
  const awake = async () => { while (paused && !over) await new Promise((ok) => wakes.add(ok)); if (over) throw over; };
  const rest = async (ms) => { for (let left = still ? Math.min(ms, 60) : ms; left > 0; ) { await awake(); const t = performance.now(); await new Promise((r) => setTimeout(r, Math.min(left, 100))); left -= Math.min(performance.now() - t, 400); } nudge(); await awake(); };
  /** Runs from 0 to 1. */
  const glide = async (ms, run, ease = smooth) => { if (still) { run(1); nudge(); return; } let t = 0, was = performance.now(); while (t < ms) { if (paused) { await awake(); was = performance.now(); } await new Promise(requestAnimationFrame); if (over) throw over; const now = performance.now(); t += Math.min(now - was, 60); was = now; run(ease(Math.min(1, t / ms))); } };
  const until = async (is, most = 15_000) => { for (const end = Date.now() + most; ; ) { const v = is(); if (v) return v; if (over) throw over; if (Date.now() > end) throw Error('The demo waited too long.'); await new Promise((r) => setTimeout(r, 40)); } };

  // --- tools, by their names
  const pieceOf = (name) => canvas.pieces().find((p) => p.name === name), frameOf = (name) => (name === 'Bar' ? canvas.frames.get(BAR) : canvas.frames.get(pieceOf(name)?.id)), post = (f, m) => f?.post({ said: ['stage', { ...m, to: f.id }, null] });
  /** Asks a tool where something stands in it, in the tool's own measure. It may only just have begun. */
  const where = async (name, at, nth = 0) => { for (let i = 0; i < 40; i++) { const f = frameOf(name), k = ++n; if (f) { const got = new Promise((ok) => { asks.set(k, ok); setTimeout(() => { if (asks.delete(k)) ok(null); }, 250); }); post(f, { n: k, at, nth }); const box = await got; if (box) return box; } if (over) throw over; await new Promise((r) => setTimeout(r, 60)); } return null; };
  const onScreen = (f, x, y) => { const r = f.el.getBoundingClientRect(), k = r.width / (f.el.offsetWidth || 1); return [r.left + x * k, r.top + y * k]; };

  // --- pointers. What one of them points at may move, and the view may too: it goes along.
  const layer = el('div', { className: 'hands' });
  function pointer(name) {
    if (pointers.has(name)) return pointers.get(name); const s = copies.get(name), own = s === canvas.space, e = el('div', { className: 'pointer' }); e.innerHTML = ARROW; e.style.setProperty('--c', own ? 'var(--ink)' : s.me.color); e.querySelector('path').style.fill = own ? 'var(--ink)' : s.me.color; if (own) e.querySelector('path').style.stroke = 'var(--card)'; else e.append(el('span', { textContent: name })); layer.append(e);
    const p = { e, base: null, xy: null, from: null, holds: null, waits: false, now() { const { base } = p; if (!base) return null; const f = base.name && frameOf(base.name); if (f) p.last = onScreen(f, base.x, base.y); else if (!base.name) p.last = [base.x * innerWidth, base.y * innerHeight]; return p.last; } }; pointers.set(name, p); return p;
  }
  const draw = () => { for (const p of pointers.values()) { if (p.holds && !p.waits) { p.waits = true; const { name, at, nth, dx, dy } = p.holds; where(name, at, nth).then((b) => { p.waits = false; if (b && p.holds) p.base = { name, x: b[0] + dx, y: b[1] + dy }; }, () => {}); } const xy = p.way ?? p.now(); if (xy) p.e.style.transform = `translate(${xy[0]}px, ${xy[1]}px)`; } };
  const tick = () => { if (over) { going = false; return; } draw(); requestAnimationFrame(tick); };
  /** To a place in a tool, by what stands there or by its own measure, or on the screen as parts of its width and height. It comes in from the nearest edge. */
  async function to(who, name, at = null, { nth = 0, dx = 0, dy = 0, ms = null } = {}) {
    const p = pointer(who), b = typeof at === 'string' ? await where(name, at, nth) : null; const base = b ? { name, x: b[0] + dx, y: b[1] + dy } : typeof at === 'string' ? null : Array.isArray(at) ? { name, x: at[0], y: at[1] } : { name: null, x: name, y: at }; if (!base) return; p.holds = null;
    const target = () => { const was = p.base; p.base = base; const xy = p.now(); p.base = was; return xy; }, end = target(), start = p.xy ?? (p.base ? p.now() : null) ?? [end[0] < innerWidth / 2 ? -30 : innerWidth + 10, clamp(end[1] + 60, 40, innerHeight - 40)], far = Math.hypot(end[0] - start[0], end[1] - start[1]), bow = Math.min(46, far * 0.09) * (end[0] > start[0] ? 1 : -1);
    p.e.classList.add('on'); await glide(ms ?? clamp(260 + far * 0.95, 340, 1050), (k) => { const e = target(), a = Math.sin(Math.PI * k) * bow; p.way = [start[0] + (e[0] - start[0]) * k + (a * (e[1] - start[1])) / (far || 1), start[1] + (e[1] - start[1]) * k - (a * (e[0] - start[0])) / (far || 1)]; }); p.way = null; p.base = base; p.xy = null;
  }
  const down = (who, on) => pointer(who).e.classList.toggle('down', on);

  const api = {
    get canvas() { return canvas; }, rest, glide, where, still, el,
    /** Opens it. `me` looks at it, `others` are on it too: [{ name, color }]. With `link` it is one that somebody opened in another frame. */
    async open({ me, others = [], name = 'Canvas', records = {}, link = null, code = [], bars = true }) {
      plain = bars ? '' : '<style>*{scrollbar-width:none!important}</style>';
      const keyed = async (p) => ({ ...(await newKey()), name: p.name, color: p.color }), mine = await keyed(me), text = link ?? (await newSpace(mine, { name })), space = await Space.open({ link: [text], me: mine, store: memory() }); tabs(space); copies.set(me.name, space); for (const c of code) known.add(c);
      if (link) await until(() => space.history.log.size, 8000); await space.join(); if (!link) await space.set({ '_canvas:main': { name }, [BAR]: SHELL[BAR], ...records }, 'Started this canvas', false);
      let kept = null; canvas = new Canvas({ space, root: document.body, keep: { get: async () => kept ?? {}, change: async (how) => (kept = how(kept ?? {})) }, models, starters: [...known], shell: SHELL, renewed, frameUrl, boxed: true, kit: { files: FILES, picture: '' } }); document.body.append(layer); tame(); await canvas.open(); document.body.classList.add('ready');
      await Promise.all(others.map(async (o) => { const s = await Space.open({ link: [await space.invite({ name: o.name })], me: await keyed(o), store: memory() }); tabs(s); copies.set(o.name, s); await until(() => s.history.log.size, 8000); await s.join(); }));
      await canvas.settled(); if (!going) { going = true; tick(); }
    },
    /** For another frame, which then is on this canvas too. */
    invite: (o) => canvas.space.invite({ name: o.name }),
    /** Somebody says what they want, and has it. says, makes: what the model answers. about: the tool it is for. */
    async wish(text, { says, makes = [], code = null, look: wears = null, about = null, mine = false, view = null, ms = 1500, pace = 27 }) {
      canvas.focus(about ? pieceOf(about)?.id ?? null : null); await rest(about ? 420 : 160); const bar = frameOf('Bar'); typing = true;
      if (still) post(bar, { at: 'textarea', type: text }); else for (let i = 1; i <= text.length; i++) { post(bar, { at: 'textarea', type: text.slice(0, i) }); await rest(pace * (0.55 + Math.random() * 0.9)); } if (mine) { await rest(200); post(bar, { at: '#who input', press: true }); } await rest(460);
      for (const m of makes) known.add(m.code), canvas.starters.add(m.code); place = makes.find((m) => m.x !== undefined) ?? null; next = { ms, text: [says, ...(code ? [code] : makes.map((m) => `\`\`\`html\n<!-- piece: ${m.name} | ${m.w}x${m.h} -->\n${m.code}\`\`\``)), ...(wears ? [`\`\`\`look\n${JSON.stringify(wears)}\n\`\`\``] : [])].join('\n') };
      typing = false; const was = canvas.works[0]?.id; post(bar, { at: 'form', send: true }); if (view) look(...view); const w = await until(() => canvas.works[0]?.id !== was && !canvas.works[0].on && canvas.works[0], 30_000).finally(() => { place = null; }); if (!w.ok) throw Error(`The demo went wrong: ${w.says}`); if (canvas.narrow) { if (makes.length) look([makes.at(-1).name]); rest(3600).then(() => post(frameOf('Bar'), { at: '#stop', press: true }), () => {}); } return w; // on a phone what it says would stand in front of what was made
    },
    to, press: async (who) => { down(who, true); await rest(190); down(who, false); await rest(90); },
    /** Takes hold of something in a tool, and goes wherever it goes. */
    async hold(who, name, at, o = {}) { await to(who, name, at, o); down(who, true); const p = pointer(who); p.holds = { name, at, nth: o.nth ?? 0, dx: o.dx ?? 0, dy: o.dy ?? 0 }; await rest(140); },
    /** Takes a slider by its knob, and `ride` moves it along: from 0 at the left to 1 at the right. */
    async knob(who, name, at, k) { const b = await where(name, at); if (!b) return () => {}; const p = pointer(who), x = (k) => b[0] + (k - 0.5) * (b[2] - 10); await to(who, name, at, { dx: x(k) - b[0] }); down(who, true); await rest(120); return (k) => { p.base = { name, x: x(k), y: b[1] }; }; },
    async let(who) { const p = pointer(who); p.holds = null; down(who, false); await rest(120); },
    /** Goes along a line in a tool with the button held down. The line is in parts of the tool's width. */
    async trace(who, name, line, ms, each) { const wide = frameOf(name).el.offsetWidth, at = (i) => [line[i][0] * wide, line[i][1] * wide], p = pointer(who); await to(who, name, at(0)); down(who, true); await glide(ms, (k) => { const i = Math.round(k * (line.length - 1)), [x, y] = at(i); p.base = { name, x, y }; each(line.slice(0, i + 1)); }, (t) => t); await rest(80); down(who, false); },
    /** What somebody's tool tells the same tool of the others, which nobody keeps. */
    hear: (who, name, topic, data) => frameOf(name)?.post({ said: [topic, data, { name: who, color: copies.get(who).me.color }] }),
    /** Opens the real window with the code of a tool, beside it. */
    async code(name, box) { code ??= new Code({ canvas, space: canvas.space, kv: { get: async () => null, set: async () => {} }, button: (text, run, cls = '') => el('button', { textContent: text, className: cls, ...(text === '×' && { title: 'Close', ariaLabel: 'Close' }), onclick: (e) => run(e.currentTarget) }), copy: (text) => navigator.clipboard?.writeText(text).catch(() => {}), when: () => 'just now' }); code.at = box; await code.open(pieceOf(name)); await until(() => code.ed); await rest(300); },
    /** Writes in it: what stands there once gives way to something else, and it runs. */
    async rewrite(was, now) { const [a, b] = code.ed.text.split(was), line = a.split('\n').length, put = (t) => { code.ed.put(a + t + b, true); code.typed(); }; code.ed.go(line); await rest(900); let same = 0; while (was[same] === now[same]) same++; for (let i = was.length - 1; i >= same; i--) { put(was.slice(0, i)); await rest(130); } for (let i = same + 1; i <= now.length; i++) { put(now.slice(0, i)); await rest(170); } await until(() => code.tried === code.text && !code.busy); },
    save: () => code.save(), whereIs: (s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? [(r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight] : null; },
    gone(who) { pointers.get(who)?.e.classList.remove('on'); },
    set: (who, v, why = 'Changed it') => copies.get(who).set(v, why, false), get: (id) => canvas.space.state.get(id), list: (kind) => canvas.space.state.list(kind),
    /** Somebody pulls at a number, and the others see it move. */
    async pull(who, id, field, end, ms) { const s = copies.get(who), start = canvas.space.state.get(id)[field]; let last = 0; await glide(ms, (k) => { const now = performance.now(); if (k < 1 && now - last < 70) return; last = now; s.set({ [id]: { [field]: Math.round((start + (end - start) * k) * 100) / 100 } }, 'Moved it', false); }); },
    /** Presses something in a tool, as whoever looks at this one. */
    async click(who, name, at, o = {}) { await to(who, name, at, o); await api.press(who); post(frameOf(name), { at, nth: o.nth ?? 0, press: true }); },
    /** Whoever looks at this one carries a file in, and lets go of it. The tool that shows files comes to stand at `spot`. */
    async drop(who, file, spot, x = 0.5, y = 0.42) { const p = pointer(who), load = el('b', { className: 'load' }, el('i'), file.name); p.e.append(load); place = { name: 'Files', w: FILES.w, h: FILES.h, ...spot }; Object.assign(FILES, { w: place.w, h: place.h }); look([]); await to(who, x, y, { ms: 1300 }); await rest(260); load.remove(); await canvas.take([file], [0, 0]); place = null; await rest(500); },
    /** A file that is there already, and the tool that shows it. */
    async file(file, spot) { await canvas.keepFile(file); await canvas.space.set({ '_piece:files': { name: 'Files', code: FILES.code, ...spot } }, 'Added a file', false); }, /** Has a version of a tool for oneself. */ wear: (name, code) => canvas.wear(pieceOf(name).id, code),
    say: (name, m) => post(frameOf(name), m), /** Writes in a field, letter by letter. */
    async write(name, at, text, pace = 45) { for (let i = 1; i <= text.length; i++) { post(frameOf(name), { at, type: text.slice(0, i) }); await rest(pace * (0.6 + Math.random() * 0.8)); } await rest(180); }, pieceOf, frameOf, look, until,
    /** While nobody can see it, and while the reader has stopped it, time stands still for what is played. In the second case so do the tools. */
    pause(on) { unseen = on; clock(); }, halt(on) { held = on; clearTimeout(nudged); clock(); stop(on); },
    /** It belongs to whoever looks at it now. */
    end(why = 'taken') { if (over) return; over = Object.assign(Error(why), { over: true }); clock(); layer.remove(); }, get over() { return !!over; }, ...extra,
  };

  /** Shows these tools as large as the room over the bar allows, and a place where one will be soon. On a phone they stand one under another, and the last of them comes up, as soon as it is there. */
  function look(names, { soft = true, most = 1, room = {} } = {}) {
    const all = names.map((n) => (typeof n === 'string' ? pieceOf(n) : n)).filter(Boolean).concat(place && !pieceOf(place.name) ? [place] : []); if (!all.length) return; if (canvas.narrow) { const { id } = all.at(-1), go = (n) => { const f = canvas.frames.get(id); if (f) canvas.stage.scrollTo({ top: f.el.offsetTop - 46, behavior: soft && !still ? 'smooth' : 'auto' }); else if (id && n && !over) setTimeout(go, 50, n - 1); }; go(60); return; }
    const x = Math.min(...all.map((p) => p.x)), y = Math.min(...all.map((p) => p.y)), w = Math.max(...all.map((p) => p.x + p.w)) - x, h = Math.max(...all.map((p) => p.y + p.h)) - y, r = { l: 18, t: 40, r: innerWidth - 18, b: innerHeight - 114, ...room }, k = Math.min(most, (r.r - r.l) / w, (r.b - r.t) / h);
    canvas.move({ k, x: r.l + (r.r - r.l - w * k) / 2 - x * k, y: r.t + (r.b - r.t - h * k) / 2 - y * k }, soft && !still);
  }

  // --- the model. Its words come as they would from a real one, and go the same way: written, tried out of sight, and put in place.
  const models = { on: () => () => {}, ready: () => true, label: () => 'played', lacking: () => '', room: () => 900_000, fits: () => true, has: () => true, all: [], first: null, choose() {}, line: () => '', look: async () => {}, free() {}, set() {},
    async think({ signal, onText }) { const { text, ms } = answer, parts = still ? 1 : Math.max(8, Math.round(ms / 60)); for (let i = 1; i <= parts; i++) { await new Promise((r) => setTimeout(r, still ? 0 : i === 1 ? 320 : 55)); signal.throwIfAborted(); onText?.('', text.slice(0, Math.ceil((text.length * i) / parts))); } return { text, model: 'played' }; } };

  function tame() {
    const on = (what, run) => addEventListener(what, run, { capture: true, passive: true }), dressed = canvas.dressed.bind(canvas), sayFor = canvas.sayFor.bind(canvas), buildFor = canvas.buildFor.bind(canvas), own = (name, run) => { const was = canvas[name].bind(canvas); canvas[name] = (...a) => (playing() ? run(...a) : was(...a)); };
    canvas.dressed = async (f) => { const r = await dressed(f); return { ...r, code: HOLD(held) + r.code + plain + HAND(f.id, reached) }; };
    canvas.sayFor = (f, topic, data) => { if (topic !== 'stage') return sayFor(f, topic, data); if (data?.taken) return taken(data.taken); asks.get(data?.n)?.(data.box); asks.delete(data?.n); };
    /** What somebody asks for here is theirs to have, on a canvas of their own: the page around this one takes them there. An answer that was written beforehand is for one wish, that of the script. */
    canvas.buildFor = (f, text, target, ...more) => { if (next) { [answer, next] = [next, null]; return buildFor(f, text, target, ...more); } tell('wish', { text: String(text).trim(), about: canvas.piece(target)?.name ?? null }); return Promise.resolve({ ok: true, says: '', pieces: [] }); };
    canvas.write = () => {}; canvas.wheel = () => {}; canvas.onLost = async () => 'take'; own('reveal', (b) => { if (place) Object.assign(b, { x: place.x, y: place.y, w: place.w, h: place.h }); }); own('spot', () => (place ? [place.x, place.y] : [0, 0])); own('fit', () => {}); canvas.lookAt = canvas.look_ = () => {};
    on('wheel', (e) => e.stopImmediatePropagation()); reach(taken); on('pointerdown', (e) => { if (e.pointerType !== 'mouse' && e.target === canvas.stage) e.stopImmediatePropagation(); });
  }
  const taken = (by) => { if (typing && by === 'pointer' && !over) post(frameOf('Bar'), { at: 'textarea', type: '' }); if (!over) api.end(); if (!reached) { reached = true; document.body.classList.add('yours'); all({ yours: true }); tell('taken'); } };
  window.stage = api; tell('here');
}
