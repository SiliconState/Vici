// How it hangs together, as a drawing that works: four computers, and each has all of it. One that is cut off goes on alone, and when it is back they tell each other
// what they have missed. It is a small version of the real thing: changes have a number, everybody keeps those they know, and of two to the same place the later one counts.
const ALL = [{ id: 'ana', name: 'Ana’s laptop', color: '#c22a68' }, { id: 'ben', name: 'Ben’s computer', color: '#0a66d0' }, { id: 'cem', name: 'Cem’s phone', color: '#2f7d3b' }, { id: 'keep', name: 'A small machine, always on', color: 'var(--ink)', sealed: true }];
const START = { t0: 1, t1: 0, t2: 0, b0: 0.45, b1: 0.7, b2: 0.3, b3: 0.85, note: 0 }, pick = (list) => list[Math.floor(Math.random() * list.length)], wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

import { halt } from './halt.mjs';
export function mesh({ el, still }) {
  const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), dots = el('div', { className: 'dots' }), changes = [], links = []; lines.setAttribute('aria-hidden', 'true'); let on = false, touched = false, begun = false, held = still;

  // --- what is on a screen: a list, bars and a note. The machine has no key, so all that it has is rows of nonsense.
  const screen = () => { const at = {}, thing = (cls, ...kids) => el('span', { className: `m ${cls}` }, kids.flat()), list = thing('m-list', [0, 1, 2].map((i) => (at[`t${i}`] = el('span', {}, el('i'), el('b'))))), bars = thing('m-bars', [0, 1, 2, 3].map((i) => (at[`b${i}`] = el('i')))), note = (at.note = thing('m-note', el('b'), el('b'), el('b'))); return { el: el('span', { className: 'canvas' }, list, bars, note), show(key, v) { const e = at[key]; if (key[0] === 't') e.classList.toggle('done', !!v); else if (key[0] === 'b') e.style.setProperty('--v', v); else e.dataset.at = v; return e.closest('.m'); } }; };
  const nonsense = () => { const row = () => el('span', {}, Array.from({ length: 16 }, () => { const i = el('i'); i.style.opacity = 0.12 + Math.random() * 0.75; return i; })), e = el('span', { className: 'sealed' }, Array.from({ length: 5 }, row)); return { el: e, show() { e.prepend(row()); e.lastChild.remove(); return e; } }; };

  const all = ALL.map((who) => {
    const s = who.sealed ? nonsense() : screen(), state = el('small'), told = el('span', { className: 'untold' }), button = el('button', { type: 'button', className: `computer ${who.id}`, onclick: () => { touched = true; c.on ? cut(c) : back(c); } }, el('span', { className: 'body' }, s.el), who.sealed ? el('span', { className: 'lamp' }) : el('span', { className: 'foot' })), e = el('div', { className: `seat-of ${who.id}` }, button, el('p', {}, el('b', { textContent: who.name }), state, told)); e.style.setProperty('--c', who.color);
    const c = { ...who, el: e, button, state, told, on: true, knows: new Set(), latest: new Map(), learn(x) { if (c.knows.has(x.n)) return; c.knows.add(x.n); if (c.latest.get(x.key) > x.n) return; c.latest.set(x.key, x.n); const place = s.show(x.key, x.value); if (x.by && !still) place.animate([{ boxShadow: `0 0 0 1.5px ${x.by.color}` }, { boxShadow: `0 0 0 1.5px ${x.by.color}`, offset: 0.6 }, { boxShadow: `0 0 0 1.5px transparent` }], { duration: 1100 }); } };
    for (const [key, value] of Object.entries(START)) s.show(key, value); return c;
  });
  const say = (c) => { const mine = c.on ? 0 : changes.filter((x) => x.by === c && !all.some((o) => o !== c && o.knows.has(x.n))).length; c.state.textContent = c.on ? (c.sealed ? 'Keeps it. Cannot read it.' : 'Has all of it') : c.sealed ? 'Cut off. Nobody needs it.' : 'Cut off. Goes on alone.'; c.told.replaceChildren(...Array.from({ length: Math.min(mine, 9) }, () => el('i'))); c.el.classList.toggle('off', !c.on); c.button.setAttribute('aria-pressed', String(!c.on)); c.button.setAttribute('aria-label', `${c.name}. ${c.state.textContent} Press to ${c.on ? 'cut it off' : 'connect it again'}.`); };

  // --- the lines between them, and what travels along
  const middle = (c) => { const a = box.getBoundingClientRect(), r = c.button.firstChild.getBoundingClientRect(); return [r.left + r.width / 2 - a.left, r.top + r.height / 2 - a.top]; };
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => { const line = document.createElementNS('http://www.w3.org/2000/svg', 'line'); lines.append(line); links.push({ a, b, line }); }));
  const lay = () => { for (const { a, b, line } of links) { const [x1, y1] = middle(a), [x2, y2] = middle(b); for (const [k, v] of Object.entries({ x1, y1, x2, y2 })) line.setAttribute(k, v.toFixed(1)); } }, connect = () => { for (const { a, b, line } of links) line.classList.toggle('cut', !(a.on && b.on)); };
  async function send(from, to, x) { if (!still) { const [ax, ay] = middle(from), [bx, by] = middle(to), d = el('i'); d.style.background = x.by.color; dots.append(d); await d.animate([{ transform: `translate(${ax}px, ${ay}px)` }, { transform: `translate(${bx}px, ${by}px)` }], { duration: 520 + Math.hypot(ax - bx, ay - by) * 0.7, easing: 'cubic-bezier(.45,.05,.4,1)' }).finished.catch(() => {}); d.remove(); } if (from.on && to.on) to.learn(x); }
  const cut = (c) => { c.on = false; connect(); say(c); };
  /** Back again: what it did alone goes out, and what it has missed comes in, from whoever has it. */
  async function back(c) { c.on = true; connect(); say(c); for (const x of changes) { if (!c.on) return; const has = all.find((o) => o !== c && o.on && o.knows.has(x.n)); if (c.knows.has(x.n)) { const lack = all.filter((o) => o !== c && o.on && !o.knows.has(x.n)); if (lack.length) { for (const o of lack) send(c, o, x); await wait(still ? 0 : 90); } } else if (has) { send(has, c, x); await wait(still ? 0 : 90); } } }
  /** Somebody does something. They see it at once, whoever else is there. */
  function act(c) { const key = pick(Object.keys(START)), last = changes.findLast((x) => x.key === key)?.value ?? START[key], value = key[0] === 't' ? (last ? 0 : 1) : key[0] === 'b' ? Math.round((0.2 + Math.random() * 0.75) * 100) / 100 : (last + 1 + Math.floor(Math.random() * 2)) % 3, x = { n: changes.length + 1, key, value, by: c }; changes.push(x); c.learn(x); if (c.on) for (const o of all) if (o !== c && o.on) send(c, o, x); if (!c.on) say(c); }

  const stop = halt(el, (yes) => { held = yes; stop.show(yes); if (on && !yes) run(); }); stop.show(held);
  const box = el('div', { className: 'mesh' }, lines, dots, all.map((c) => c.el), stop); new ResizeObserver(lay).observe(box); for (const c of all) say(c);
  const people = all.filter((c) => !c.sealed);
  async function run() { if (begun) return; begun = true; let n = 0; while (box.isConnected) { if (!on || held || document.hidden) { begun = false; return; } act(people[n++ % 3 === 0 ? 0 : Math.floor(Math.random() * 3)]); if (!touched && n % 9 === 4) cut(all[[2, 3, 1][Math.floor(n / 9) % 3]]); if (!touched && n % 9 === 8) for (const c of all) if (!c.on) back(c); await wait(still ? 4000 : 1050 + Math.random() * 700); } }
  return { el: box, look(yes) { on = yes; if (yes) { lay(); run(); } }, /** The page has been behind another one, and is seen again. */ wake() { if (on && !held) run(); }, all, act, cut, back };
}
