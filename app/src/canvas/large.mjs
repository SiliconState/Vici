// One tool as large as the screen, and back: a game to play, a picture to look at, a list to go through with nothing else around it. That is how one person looks at it. On the canvas the tool keeps
// its place and its size, nothing of this is saved, and the others go on seeing everything as it was.
import { el } from './dom.mjs';
import { canStop } from './parts.mjs';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
/** How long it takes to get there and back; how much larger than usual words are shown at most, where there is much room for few of them; and how small a tool may become so that all of it can be seen at once. */
const GLIDE = 260, WORDS = 1.25, LEAST = 0.6;
const LATE = Symbol('late');
const form = (code) => /<(?:form|textarea|input|select)\b/i.test(code);
/** The next length that makes whole dots on the screen, which may have one and a half of them to a point. */
const even = (v) => { for (let n = 0; n < 24; n++) { const x = (v + n) * devicePixelRatio; if (Math.abs(x - Math.round(x)) < 0.02) return v + n; } return v; };
/** What stands in a tool’s code when it goes by the size of its window: only in a window of that size can one see what it does. That the page is as high as the window is how things are put in the middle, and
 * says nothing about their size. */
const GOES = /inner(Width|Height)|ResizeObserver|onresize|['"`]resize['"`]|matchMedia\(|@media[^{]*(width|height|aspect|orientation)|\d([dsl]?v(w|h|min|max|i|b)|cq\w+)\b/, goes = (code) => GOES.test(code), reads = (code) => /(client|offset)(Width|Height)|getBoundingClientRect/.test(code), grows = (code) => goes(code.replace(/height:\s*100[dsl]?vh/g, ''));
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the thing will be in a window of another size, as long as nobody knows better: what takes all the room keeps its margins, and what stands in the middle stays there. */
const guess = ({ m, w, h }, w1, h1) => (m.all ? { x: m.x, y: m.y, w: Math.max(1, m.w + w1 - w), h: Math.max(1, m.h + h1 - h) } : { x: Math.abs(w - m.w - 2 * m.x) < 8 ? (w1 - m.w) / 2 : m.x, y: Math.abs(h - m.h - 2 * m.y) < 60 ? m.y + (h1 - h) / 2 : m.y, w: m.w, h: m.h });

export class Large {
  constructor(canvas) {
    Object.assign(this, { canvas, id: null, how: null, thing: null, first: null, left: 0, turn: 0, motion: null, boxes: new Map(), sizes: new Map(), key: '' });
    const button = (textContent, title, onclick, className = '') => el('button', { textContent, title, ariaLabel: title, onclick, className }), now = () => canvas.piece(this.id);
    this.name = el('b'); this.who = el('span', { className: 'who' }); this.says = el('small', { role: 'status' }); this.marks = el('span', { className: 'marks' });
    this.change = button('Change', '', () => { const w = this.work; if (w) canvas.stopWork(w.id); else canvas.write(now(), this.change.getBoundingClientRect()); });
    this.more = button('⋯', 'More', () => canvas.openMenu(now(), this.more)); this.back = button('', 'Back to the canvas', () => this.close(), 'fill on');
    this.line = el('div', { id: 'large', role: 'toolbar', hidden: true }, this.name, this.who, this.says, this.marks, this.change, this.more, this.back); canvas.root.append(this.line);
  }
  /** The browser’s own way back leads out of it too: on a phone that is what one does without thinking, and it must not lead away from the canvas. */
  listen(on) {
    on(window, 'popstate', () => { if (this.leaving) { this.leaving = false; if (this.id) this.step(); return; } const id = history.state?.large; if (id && this.canvas.frames.has(id)) this.open(id, false); else this.close(false); });
    on(window, 'resize', () => {
      if (!this.id) return;
      clearTimeout(this.later);
      const f = this.canvas.frames.get(this.id);
      if (f && innerWidth <= 768 && form(f.code) && !this.thing?.single) {
        // Do not spend the resize delay showing desktop text at phone scale.
        const { w, h } = this.room;
        this.halt(); this.how = { w, h, s: 1, W: w, H: h }; this.lay(f);
      }
      this.later = setTimeout(() => this.fit(), 160);
    });
  }
  /** A step the browser can go back. It goes back by itself when the tool is closed another way; that takes it a moment, and by then something else may be large already. */
  step() { if (history.state?.large !== this.id) history[history.state?.large ? 'replaceState' : 'pushState']({ ...history.state, large: this.id }, ''); }
  unstep() { if (!history.state?.large || this.leaving) return; this.leaving = true; history.back(); }
  /** A page that is loaded anew, as phones do with one that was out of sight for a while, shows what it showed. */
  again() { const id = history.state?.large; if (!id) return; if (this.canvas.frames.has(id)) this.open(id, false); else history.replaceState(null, ''); }

  /** `step`: whether the browser is told of it. */
  open(id, step = true) {
    const { canvas } = this, p = canvas.piece(id), f = canvas.frames.get(id); if (!p || !f || p.dock || canvas.looking || this.id === id) return; if (this.id) this.close(false);
    canvas.focus(id); canvas.box?.close(); this.id = id; this.how = this.thing = this.first = null; this.top = canvas.stage.scrollTop;
    this.pass(); canvas.root.classList.add('large'); this.line.hidden = false; this.line.ariaLabel = p.name; f.post({ column: true, large: true }); if (canvas.company()) canvas.space.say('cursor', null).catch(() => {});
    if (step && !this.leaving) this.step();
    canvas.bars(); canvas.layAll(); f.give(); this.fit();
  }
  /** `quiet`: at once, because something else is to be looked at now. */
  close(step = true, quiet = false) {
    const { canvas, id, first } = this; if (!id) return; canvas.naming?.i.blur(); const f = canvas.frames.get(id), was = f && this.seen(f, this.thing); this.id = this.how = this.thing = null; this.turn++; clearTimeout(this.later); canvas.shut?.(); canvas.box?.close();
    this.pass(); this.left = Date.now(); canvas.root.classList.remove('large'); this.line.hidden = true; if (f) { f.el.classList.remove('large', 'sizing'); f.post({ column: canvas.narrow, large: false }); }
    canvas.bars(); canvas.layAll(); if (canvas.narrow) { canvas.stage.scrollTop = this.top; if (f && !canvas.inView(id)) f.el.scrollIntoView({ block: 'center' }); } // held another way meanwhile, the column is no longer where it was
    if (f) { const { offsetWidth: w, offsetHeight: h } = f.el; if (quiet) this.halt(); else this.glide(f, was, was.m && (first?.w === w && first.h === h ? first.m : guess(was, w, h))); f.give(); if (!quiet && !canvas.narrow) canvas.lookAt(id); } canvas.drawHands(); canvas.chat?.back(); if (step) this.unstep();
  }

  /** What was pressed gives way to something else in the same place: under the way back is the button to invite somebody. The second half of a double tap must not land there. */
  pass() { const is = this.canvas.root.classList; is.add('passing'); clearTimeout(this.passing); this.passing = setTimeout(() => is.remove('passing'), 300); }

  // --- how large
  /** What is left under the line, and inside the edges that some phones have. */
  get room() { const s = getComputedStyle(this.line), [l, r, b] = ['--l', '--r', '--b'].map((k) => parseFloat(s.getPropertyValue(k)) || 0), y = this.line.offsetHeight; return { x: l, y, w: innerWidth - l - r, h: innerHeight - y - b }; }
  /** `how`: the size it is laid out in, and by how much that is shown larger. Until that is known, which takes a moment, it stays where it is. When the window changes, it goes along as it is until it has
   * been fitted again. Where its right edge is to be seen, that is put at the end of a dot, and it is stretched by the same in both directions: otherwise browsers fill the rest of the dot with a colour from somewhere inside. */
  lay(f) {
    f.el.classList.add('large'); if (!this.how) return; const { x, y, w, h } = this.room, { how } = this, s = how.s * Math.min(w / how.W, h / how.H), d = devicePixelRatio, wide = s === 1 || how.w * s >= innerWidth ? how.w * s : Math.ceil(how.w * s * d - 0.02) / d;
    f.el.style.cssText = `position:fixed;order:${f.el.style.order || 0};left:${Math.round((x + (w - wide) / 2) * d) / d}px;top:${y}px;width:${how.w}px !important;height:${how.h}px;transform:scale(${wide / how.w})`;
  }
  /** How large it is to be. A field that keeps its size, as in many games, is shown larger, as far as it can still be seen whole with what stands around it. One that goes by the room it has gets all of it; and
   * if it has become too high there, being as high as it is wide, less width. Words, lists and forms keep together in the middle, where there is much more room than they were made for. Mostly the tool can say
   * beforehand what would become of it in a window of another size. If not, it is put into one, and looks as before until that is known. `unseen`: a new version of it, which appears once it has its size.
   * `n`: it was asked so often already, and was too busy to say anything. */
  async fit(unseen = false, n = 0) {
    const { canvas, id } = this, f = canvas.frames.get(id), p = canvas.piece(id), turn = ++this.turn; if (!f || !p) return; const { w: W, h: H } = this.room, key = `${id} ${W}x${H}`, inPlace = !this.how; let was = this.seen(f);
    const asked = async (most, more) => { const m = await f.request('thing', most, more); if (this.turn !== turn || this.id !== id || canvas.frames.get(id) !== f) throw 0; if (m === null) throw LATE; return m || null; };
    const size = (w, z) => { const h = z === 1 ? Math.round(H) : even(Math.round(H / z)), s = z === 1 ? 1 : H / h; return { w: w * z > 0.85 * W ? Math.ceil(W / s) : even(Math.round(w)), h, s, W, H }; }; // nearly all of the width is all of it; and a frame has no half dots
    const most = (m) => Math.min(W / m.needs[0], H / m.needs[1]), less = (s, how, m, k) => Math.min(s * 0.995, W / (how.w + k * m.over[0]), H / (how.h + k * m.over[1])), across = (m, s) => Math.min(W / s, Math.max(p.w, m.needs[0]));
    f.el.classList.toggle('sizing', unseen);
    try {
      let m = await asked(160, {}), how = null; was = this.seen(f, m); const known = this.sizes.get(key), real = m && (goes(p.code) || (m.all && reads(p.code))); if (inPlace && !unseen) this.first = { m, w: was.w, h: was.h };
      const put = (go, at) => { this.how = how; this.lay(f); if (!unseen) this.glide(f, was, was.m && at, go); }, ask = (w, s) => { how = size(w, s); if (!real) return asked(160, { at: [how.w, how.h] }); put(false, was.m && guess(was, how.w, how.h)); return asked(500, { size: [how.w, how.h] }); };
      // Lay out forms at the actual phone width. Scaling down a form to fit its
      // longest row would also shrink the text and every touch target.
      if (W <= 768 && form(p.code) && !m?.single) { how = size(W, 1); m = null; }
      else if (known?.code === p.code) ({ how, m } = known); // as it was the last time
      else {
        let s = m && most(m), done = false;
        if (m && (m.all || s < 1.08 || grows(p.code))) {
          m = await ask(W, 1); done = m?.whole; if (m && !done && m.w <= W && m.w > 0.8 * W) for (let n = 0, w = W, much = m.needs[1] - H; m && !done && n < 3; n++, much = m?.over[1]) { w -= (Math.max(much, m.over[1]) * m.w) / m.h + 1; if (w < 200) break; m = await ask(Math.floor(w), 1); done = m?.whole; }
          if (m) { s = most(m); done &&= s < 1.08 || how.w < W; if (!done && s < LEAST) { s = m.single ? Math.min(1, W / m.w, H / m.h) : 1; if (s < 1) { s = Math.max(s, 0.4); m = (await ask(W / s, s)) ?? m; done = true; } else m = null; } } // with a long page around it, the picture alone is seen whole; or it is more of a page than of a picture
        }
        for (let n = 0; m && !done && n < 5; n++, done = m?.whole) { if (n) s = less(s, how, m, n > 1 ? 2 : 1); s = clamp(s, 0.4, 5); m = await ask(across(m, s), s); } // the first is a guess. Then it says how much too large that is: all of it, or half if it stands in the middle
        if (!m) { const z = canvas.narrow ? 1 : clamp(Math.min(W / p.w, H / p.h), 1, WORDS); how = size(canvas.narrow ? W : Math.min(W / z, Math.max(p.w * 2.2, 760)), z); }
      }
      this.thing = m; put(true, m); this.sizes.set(key, { code: p.code, how, m }); if (unseen) this.first = null;
      for (let n = 0; m && n < 4; n++) { // whether it has come out like that
        const now = await asked(500, { size: [how.w, how.h] }); if (now) this.thing = now; if (!now || now.whole || !m.whole) break;
        const from = this.seen(f, now), s = Math.max(0.4, less(how.s, how, now, n ? 2 : 1)); how = size(across(now, s), s); this.how = how; this.lay(f); if (!unseen) this.glide(f, from, guess(from, how.w, how.h)); this.sizes.set(key, { code: p.code, how, m: now });
      }
    } catch (e) {
      if (e !== LATE) { if (e) throw e; return; } // something else has happened to it meanwhile
      if (!this.how || this.motion?.held) { this.how = size(W, 1); this.lay(f); if (!unseen) this.glide(f, was, null); } if (n < 5) this.later = setTimeout(() => this.fit(false, n + 1), 400 * (n + 1)); // so it gets all the room for now
    }
    f.el.classList.remove('sizing');
  }
  /** What one sees of it now: its box, how large it is shown, and in it what it is about, if that is a thing. */
  seen({ el: e }, m = null) { const box = e.getBoundingClientRect(); return { box, k: box.width / (e.offsetWidth || 1), w: e.offsetWidth, h: e.offsetHeight, m, round: parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0 }; }
  /** It goes from where it was to where it is now, so that one sees where it came from and where it went. What it is about keeps its shape on the way, as do words: that grows from the place it had, and the
   * window around it opens. `go`: not yet, as long as its size is still being found. */
  glide(f, was, m, go = true) {
    const e = f.el, last = this.motion, left = last && !last.held ? Math.max(120, GLIDE - (last.move.currentTime ?? 0)) : GLIDE; this.halt(); const to = e.getBoundingClientRect(), { box, k, round } = was, away = (r) => r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight; if (still() || !box.width || !to.width || away(box) || away(to)) return; // there is no journey from or to a place out of sight, and there browsers let it sleep
    const at = new DOMMatrixReadOnly(getComputedStyle(e).transform), x0 = to.left - at.e, y0 = to.top - at.f, o = m && was.m, z = o ? Math.max((o.w * k) / m.w, (o.h * k) / m.h) : k;
    const x = box.left - x0 + (o ? (o.x + o.w / 2) * k - (m.x + m.w / 2) * z : 0), y = box.top - y0 + (o ? (o.y + o.h / 2) * k - (m.y + m.h / 2) * z : 0), cut = [(box.top - y0 - y) / z, e.offsetWidth - (box.right - x0 - x) / z, e.offsetHeight - (box.bottom - y0 - y) / z, (box.left - x0 - x) / z];
    const move = e.animate({ transform: [`translate(${x}px, ${y}px) scale(${z})`, `translate(${at.e}px, ${at.f}px) scale(${at.a})`], clipPath: [`inset(${cut.map((v) => `${v}px`).join(' ')} round ${round}px)`, `inset(-40px round 0px)`] }, { duration: left, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    this.motion = { move, e, held: !go }; e.classList.add('gliding'); if (!go) move.pause(); move.finished.then(() => { if (this.motion?.move !== move) return; this.halt(); this.canvas.drawHands(); }, () => {});
  }
  halt() { const { motion } = this; this.motion = null; motion?.move.cancel(); motion?.e.classList.remove('gliding'); }
  /** A new version has taken its place. What the one before showed stays under it until it has its size. */
  anew(old) { this.fit(true).finally(() => setTimeout(() => old?.el.remove(), 240)); }

  // --- what stands around it
  /** What came of a wish is said here, for the bar is out of sight. If that is another tool, it is on the canvas. */
  done(w) {
    const { canvas } = this, other = (w.made ?? []).filter((m) => m !== this.id).at(-1); if (other && !w.made.includes(this.id)) return canvas.show(other); if (!w.says) return;
    if (w.why === 'claude' && canvas.onClaude) return canvas.onRefused({ why: w.why, message: w.says });
    if (w.ok || w.says === 'Stopped.') canvas.note(w.says); else canvas.note(w.says, 'Say it again', () => canvas.write(canvas.piece(w.piece), this.id === w.piece ? this.change.getBoundingClientRect() : null, null, w.just, w.text));
  }
  get work() { return this.canvas.works.find((w) => w.on && w.piece === this.id) ?? null; }
  /** The line over it. It is drawn anew only where it changes, so that a press on it always counts. */
  draw() {
    const { canvas, id } = this, p = canvas.piece(id), f = canvas.frames.get(id), w = this.work; if (!p || !f) return this.close(); const put = (e, k, v) => { if (e[k] !== v) e[k] = v; };
    const people = canvas.withIt(id), busy = people.find((o) => o.busy); if (canvas.naming?.id !== id) put(this.name, 'textContent', p.name); put(this.says, 'textContent', w?.localStatus ?? w?.state ?? (busy ? `${busy.name} is changing this` : '')); put(this.change, 'disabled', !!w && !canStop(w)); put(this.change, 'textContent', w ? 'Stop' : 'Change'); put(this.change, 'title', w ? 'Leave it as it is' : `Say what ${p.name} should do differently`);
    const marks = canvas.marks(p, f), key = JSON.stringify([id, canvas.narrow, people.map((o) => [o.name, o.color]), marks.map((m) => [m.textContent, m.title])]); if (key === this.key) return; this.key = key;
    this.who.replaceChildren(...people.map((o) => { const c = el('span', { textContent: canvas.narrow ? [...o.name][0]?.toUpperCase() : o.name, title: o.name }); c.style.setProperty('--c', o.color); return c; })); this.marks.replaceChildren(...marks);
  }
  /** On a phone a small box stands over every tool, at the right, in the gap that is there anyway. It lies in the column itself, and so goes along with it. */
  doors(all) {
    const { canvas, boxes } = this, want = new Map(canvas.narrow && !canvas.looking ? all.filter((p) => !p.dock && canvas.frames.has(p.id)).map((p) => [p.id, p]) : []);
    for (const [id, b] of boxes) if (!want.has(id)) { b.remove(); boxes.delete(id); }
    for (const [id, p] of want) {
      const e = canvas.frames.get(id).el; let b = boxes.get(id); if (!b) boxes.set(id, (b = el('button', { className: 'fill', onclick: () => this.open(id) })));
      b.title = b.ariaLabel = `${p.name}, as large as the screen`; b.style.order = p.order; if (b.nextSibling !== e) e.before(b);
    }
  }
}
