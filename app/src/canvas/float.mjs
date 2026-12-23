// What floats over the canvas as a window does: taken by its top it goes where one wants it, and by its edges and corners it grows.
// It is never out of sight, however small the browser's window gets, and on a phone it stays where it is.
import { el } from './canvas.mjs';
const LEAST = [300, 220], GAP = 8, NEAR = 22, SIDES = ['n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw'], clamp = (n, a, b) => Math.max(a, Math.min(n, b));
const COLUMNS = 620, WIDE = 760; // from the first on there are two columns, as in canvas.css; the second is how wide it gets by itself

export class Floating {
  /** `head` is what it is taken by. `home` is its own place: let go near there, it is where it belongs again. Where that depends on how tall it is, because it stands on something, it is asked for with its height. `at` is where somebody put it: { x, y, w, h }, each only if they
   * chose it. `whole`: a double-click on the top makes it as large as it goes, instead of giving it two columns. `save` hears of every change, `hold` of having it in hand, when the tools must not hear the pointer. */
  constructor(box, { head, narrow = () => false, hold = () => {}, home = null, sides = false, whole = false, save = () => {} }) {
    Object.assign(this, { box, narrow, hold, home, save, at: {} });
    const free = (e) => !narrow() && !this.at.full && !e.button && !e.target.closest('button, a, select') && !(e.target.matches('input') && e.target === document.activeElement);
    head.addEventListener('mousedown', (e) => { if (free(e)) e.preventDefault(); }); // or the browser would begin to mark text
    head.addEventListener('pointerdown', (e) => { if (free(e)) this.take(e); }); if (sides) head.addEventListener('dblclick', (e) => { if (!narrow() && !e.target.closest('button, input, select')) whole ? this.fill() : this.widen(); });
    if (sides) for (const side of SIDES) box.append(el('div', { className: `side ${side}`, onpointerdown: (e) => { if (!e.button && !this.at.full) this.pull(e, side); } }));
    const again = () => (box.isConnected ? this.lay() : removeEventListener('resize', again)); addEventListener('resize', again);
  }
  /** Somebody took it away from its own place. */
  get moved() { return !this.narrow() && this.at.x !== undefined; }
  put(at) { this.at = { ...at }; this.lay(); }

  /** Shows it where it was put, as far as that is in sight now. */
  lay() {
    const { box, at } = this, s = box.style, px = (n) => (n === undefined ? '' : `${Math.round(n)}px`), none = { left: '', top: '', width: '', height: '', maxHeight: '', bottom: '', translate: '' }; if (box.hidden) return; box.classList.toggle('full', !!at.full); if (this.narrow()) return void Object.assign(s, none); if (at.full) return void Object.assign(s, { left: px(GAP), top: px(GAP), width: px(innerWidth - 2 * GAP), height: px(innerHeight - 2 * GAP), maxHeight: 'none', bottom: 'auto', translate: 'none' });
    s.width = at.w === undefined ? '' : px(clamp(at.w, LEAST[0], innerWidth - 2 * GAP)); if (!this.moved) return void Object.assign(s, { ...none, width: s.width, height: px(at.h) });
    const [x, y] = this.sight(at.x, at.y); Object.assign(s, { left: px(x), top: px(y), height: px(at.h), maxHeight: px(innerHeight - y - GAP), bottom: 'auto', translate: 'none' });
  }
  /** As near to there as it can stand and still be seen. Low down it gets shorter instead of going under the edge. */
  sight(x, y) { return [clamp(x, GAP, Math.max(GAP, innerWidth - this.box.offsetWidth - GAP)), clamp(y, GAP, Math.max(GAP, innerHeight - LEAST[1] - GAP))]; }
  near(x, y) { const at = typeof this.home === 'function' ? this.home(this.box.offsetHeight) : this.home; return !!at && Math.hypot(x - at[0], y - at[1]) < NEAR; }

  /** Taken by its top. Its own place draws it in, but only once it has been away from there. Let go without having moved, it was a click: on the name, that is to write another. */
  take(e) {
    const name = e.target.closest('input'), r = this.box.getBoundingClientRect(), { at } = this; let away = this.moved;
    this.follow(e, (dx, dy) => { const [x, y] = this.sight(r.left + dx, r.top + dy); if (!this.near(x, y)) away = true; if (away && this.near(x, y)) { delete at.x; delete at.y; } else Object.assign(at, { x, y }); }, () => { name?.focus(); if (name && !name.readOnly) name.select(); });
  }
  /** Taken by an edge or a corner. The opposite one stays where it is. */
  pull(e, side) {
    const r = this.box.getBoundingClientRect(), { at } = this;
    this.follow(e, (dx, dy) => {
      if (side.includes('e')) at.w = clamp(r.width + dx, LEAST[0], innerWidth - GAP - r.left); if (side.includes('w')) { at.w = clamp(r.width - dx, LEAST[0], r.right - GAP); Object.assign(at, { x: r.right - at.w, y: at.y ?? r.top }); }
      if (side.includes('s')) { at.h = clamp(r.height + dy, LEAST[1], innerHeight - GAP - r.top); if (typeof this.home === 'function') Object.assign(at, { x: at.x ?? r.left, y: at.y ?? r.top }); } if (side.includes('n')) { at.h = clamp(r.height - dy, LEAST[1], r.bottom - GAP); Object.assign(at, { x: at.x ?? r.left, y: r.bottom - at.h }); }
    });
  }
  /** Wide enough for two columns, and back to what it was. */
  widen() { const { at } = this; if (this.box.offsetWidth < COLUMNS) { this.before = at.w; at.w = WIDE; } else if (this.before < COLUMNS) at.w = this.before; else delete at.w; this.lay(); this.save(at); }

  /** As large as it goes, and back to where it was. */
  fill() { if (this.at.full) delete this.at.full; else this.at.full = true; this.lay(); this.save(this.at); }

  /** Goes with the pointer until it is let go, also over the tools. A hand that only trembles moves nothing. */
  follow(e, move, still = () => {}) {
    const by = e.currentTarget, [x, y] = [e.clientX, e.clientY], quit = new AbortController(), on = (what, run) => addEventListener(what, (m) => { if (m.pointerId === e.pointerId) run(m); }, { signal: quit.signal }), { at } = this; let far = false; // heard at the window, for this box may be closed while somebody has it in hand
    try { by.setPointerCapture(e.pointerId); } catch { /* let go already */ } this.hold(true);
    on('pointermove', (m) => { const d = [m.clientX - x, m.clientY - y]; far ||= Math.hypot(...d) > 3; if (far) { move(...d); this.lay(); } });
    const end = () => { if (quit.signal.aborted) return; quit.abort(); this.hold(false); if (!far) return still(); if (this.near(at.x, at.y)) { delete at.x; delete at.y; this.lay(); } this.save(at); }; for (const what of ['pointerup', 'pointercancel', 'lostpointercapture']) on(what, end);
  }
}
