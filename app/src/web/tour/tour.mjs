// What stands under the first screen on the web: canvases at work, one under the other, and how it all hangs together. Nothing here is a film. Each is a canvas in a frame
// of its own (show.mjs), and what happens on it is written down in plays/. It is opened when one comes near it, and plays while one looks. Whoever reaches in has it.
import { halt } from './halt.mjs'; import { more } from './more.mjs'; import { PLAYS } from './plays/plays.mjs';
const slug = (s) => s.toLowerCase().replace(/\W+/g, '-'), SHOW = new URL('../show.html', import.meta.url).href;

/** `begin`: what to do with what somebody chooses, where the page stands at an address of its own. */
export function tour({ front, el, READY = [], begin = null }) {
  const at = !!begin; // there what is behind the # is ours. On the first page it belongs to the canvas
  const page = front.el, css = el('link', { rel: 'stylesheet', href: new URL('tour.css', import.meta.url).href }), narrow = () => innerWidth < 760, demos = [], still = matchMedia('(prefers-reduced-motion: reduce)').matches; let over = false;
  /** Whoever wants what they have seen, or something of their own, begins with that. */
  begin ??= (what) => {
    const name = el('input', { placeholder: 'Your name', maxLength: 40, ariaLabel: 'Your name', autocomplete: 'given-name' }), d = el('dialog', { className: 'begin', ariaLabel: 'Begin' }, el('button', { type: 'button', className: 'plain', textContent: '×', ariaLabel: 'Close', onclick: () => d.close() }), el('p', { className: 'eyebrow', textContent: what.tool ? 'Ready-made' : 'A canvas of your own' }), el('h3', { textContent: what.tool ? what.tool.name : `“${what.make}”` }), el('p', { textContent: what.tool ? 'It will be there when you come in. What should others call you?' : 'It will be waiting for you there. What should others call you?' }),
      el('form', { onsubmit: (e) => { e.preventDefault(); const v = name.value.trim(); if (!v) return name.focus(); d.close(); front.take(v, what); } }, name, el('button', { type: 'submit', className: 'primary', textContent: 'Start' }))); d.onclose = () => d.remove(); page.append(d); d.showModal(); name.focus();
  };

  // --- one canvas at work
  class Demo {
    constructor(play) {
      const { id, head, text, steps, people, frames = [{}] } = play; Object.assign(this, { play, turn: 0, stages: [], at: -1, seen: false, close: false, state: 'off' });
      this.faces = el('span', { className: 'faces' }, people.map((p) => { const i = el('i', { textContent: p.name[0], title: p.name }); i.style.setProperty('--c', p.color); return i; })); this.again = el('button', { type: 'button', className: 'again', textContent: 'Play again', onclick: () => this.play_(0) }); this.halt = halt(el, (yes) => this.hold(yes)); this.rooms = frames.map((f) => el('div', { className: `room ${f.kind ?? ''}` })); this.seats = this.rooms.map((room, i) => { const p = people.find((p) => p.name === frames[i].who) ?? people[i], seat = el('div', { className: `seat ${frames[i].kind ?? ''}` }, frames.length > 1 ? el('p', { className: 'whose' }, el('i'), `${p.name}’s ${frames[i].kind ?? 'screen'}`) : '', room); seat.style.setProperty('--c', p.color); return seat; });
      this.list = el('ol', { className: 'steps' }, steps.map((s, i) => el('li', {}, el('button', { type: 'button', onclick: () => this.play_(i) }, el('small', { textContent: i + 1 }), el('span', { textContent: s.say }))))); this.yours = el('p', { className: 'yours' }, el('b', { textContent: 'Your turn. ' }), play.yours);
      this.box = el('div', { className: 'box' }, el('div', { className: 'top' }, el('i'), el('i'), el('i'), el('b', { textContent: play.canvas }), this.faces, this.again, this.halt), el('div', { className: 'rooms' }, this.seats), this.list, this.yours);
      this.el = el('section', { className: `demo ${play.shape ?? ''}`, id }, el('div', { className: 'words' }, el('h2', { textContent: head }), el('p', { textContent: text })), this.box); this.set('off'); this.hold(still);
    }
    set(state, at = this.at) { this.state = state; this.at = at; this.box.dataset.state = state; [...this.list.children].forEach((li, i) => { li.className = i < at || state === 'done' || state === 'taken' ? 'been' : i === at ? 'now' : ''; li.style.setProperty('--long', `${this.play.steps[i].secs ?? 9}s`); }); }
    /** On a phone there is room for one screen at a time: that of whoever says what they want. */
    turnTo(n) { this.seats.forEach((e, i) => e.classList.toggle('front', i === n)); }
    /** Somebody wants to see this step. */
    play_(from) { this.hold(still); this.start(from); }
    /** The reader stops it, or lets it go on. For whoever wants little motion, all of them stand still until then. */
    hold(yes) { this.held = yes; this.halt.show(yes); this.box.classList.toggle('held', yes); for (const s of this.stages) s.halt(yes); }
    /** Opens it, as it stood before this step. */
    async start(from = 0) {
      const { steps } = this.play;
      this.stop(); const my = ++this.turn, on = () => my === this.turn && !over; this.want = from; this.set('coming', from); this.turnTo((steps[from] ?? steps.at(-1)).on ?? 0);
      try {
        const { play, rooms } = this, { frames = [{}], people, records = {} } = play, all = steps.flatMap((s) => s.makes ?? []), had = steps.slice(0, from), before = { ...records }; for (const s of had) { for (const m of s.own ? [] : s.makes ?? []) before[`_piece:${slug(m.name)}`] = { name: m.name, code: m.code, x: m.x ?? 0, y: m.y ?? 0, w: m.w, h: m.h }; for (const [k, v] of Object.entries({ ...(s.look && { '_theme:main': s.look }), ...s.leaves })) before[k] = { ...before[k], ...v }; }
        const stages = await Promise.all(rooms.map((room, n) => new Promise((ok) => { const f = el('iframe', { src: SHOW, title: `${play.canvas}: a canvas you can reach into` }); f.addEventListener('stage', ({ detail: d }) => { if (!on()) return; if (d.what === 'here') ok(f.contentWindow.stage); else if (d.what === 'taken') this.taken(); else if (d.what === 'wish') begin({ make: d.text }); }); room.replaceChildren(f); }))); if (!on()) return;
        this.stages = stages; for (const s of stages) s.halt(this.held); const [first, ...more] = stages, seat = (f, n) => people.find((p) => p.name === f.who) ?? people[n], sits = frames.map(seat); first.pause(!this.seen);
        await first.open({ me: sits[0], others: people.filter((p) => !sits.includes(p)), name: play.canvas, records: before, code: all.map((m) => m.code) }); for (const [i, s] of more.entries()) { s.pause(!this.seen); await s.open({ bars: frames[i + 1].kind !== 'phone', me: sits[i + 1], link: await first.invite(sits[i + 1]), name: play.canvas, code: all.map((m) => m.code) }); } if (!on()) return;
        const names = [...new Set(had.flatMap((s) => (s.makes ?? []).map((m) => m.name)))]; if (names.length) for (const s of stages) s.look(...(had.findLast((s) => s.view)?.view ?? [names]), { soft: false }); for (const s of had) if (s.own) for (const m of s.makes) stages[s.on ?? 0].wear(m.name, m.code); await play.ready?.(from, ...stages); this.box.classList.add('there');
        for (let i = from; i < steps.length; i++) { const s = steps[i]; await first.rest(i === from ? 500 : 900); if (!on()) return; this.set('plays', i); this.turnTo(s.on ?? 0); await s.before?.(...stages); if (s.says) await stages[s.on ?? 0].wish(s.say, { view: [names], ...s }); for (const m of s.makes ?? []) if (!names.includes(m.name)) names.push(m.name); await s.then?.(...stages); await first.rest(s.rest ?? 1300); }
        if (on()) { for (const s of stages) s.end('done'); this.set('done'); }
      } catch (e) { if (on() && !e?.over) { console.warn(e); for (const s of this.stages) s.end('done'); this.set('done'); } }
    }
    taken() { if (this.state === 'taken') return; for (const s of this.stages) if (!s.over) s.end(); this.set('taken'); this.hold(false); }
    stop() { this.turn++; this.stages = []; this.box.classList.remove('there'); for (const r of this.rooms) r.replaceChildren(); this.set('off', -1); }
    look(seen) { if (seen === this.seen) return; this.seen = seen; for (const s of this.stages) s.pause(!seen || document.hidden); }
  }
  /** Each of them is a whole canvas with its tools, so there are only ever a few at a time: those nearest to the middle of the screen. One that plays gives way a little later than it came, and one that somebody has reached into later still. */
  const plan = () => { if (over) return; const near = demos.filter((d) => d.close).sort((a, b) => a.far() - b.far()).slice(0, innerHeight > 1500 ? 3 : 2); for (const d of demos) if (d.state !== 'off' && !near.includes(d)) { const { at } = d; d.stop(); d.want = d.play.steps[at] ? at : first(d); } for (const d of near) if (d.state === 'off') d.start(d.want ?? first(d)); }, first = (d) => (still ? d.play.steps.length : 0); // for whoever wants little motion it opens as it is at the end
  for (const p of PLAYS) demos.push(new Demo(p)); for (const d of demos) d.far = () => { const r = d.box.getBoundingClientRect(); return Math.abs((r.top + r.bottom - innerHeight) / 2) * (d.state === 'off' ? 1 : d.state === 'taken' ? 0.5 : 0.75); };
  const about = (e) => demos.find((d) => d.box === e.target), coming = new IntersectionObserver((all) => { for (const e of all) about(e).close = e.isIntersecting; plan(); }, { root: page, rootMargin: '70% 0px' }), seen = new IntersectionObserver((all) => { for (const e of all) about(e).look(e.intersectionRatio > 0.4 || e.intersectionRect.height > innerHeight * 0.45); plan(); }, { root: page, threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] });
  let settled = null; page.addEventListener('scroll', () => { clearTimeout(settled); settled = setTimeout(plan, 160); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (over) return; for (const d of demos) for (const s of d.stages) s.pause(!d.seen || document.hidden); if (!document.hidden) rest.mesh.wake(); });

  // --- the page
  const go = (to) => to.scrollIntoView({ behavior: still ? 'auto' : 'smooth' }), way = (text, to) => el('a', { className: 'way', href: `#${to.id}`, textContent: text, onclick: (e) => { e.preventDefault(); go(to); } }); // the address stays as it is: what is behind its # belongs to the canvas
  const cue = el('button', { type: 'button', className: 'cue', onclick: () => go(lead) }, el('span', { textContent: 'See it at work' })), lead = el('header', { className: 'lead', id: 'work' }, el('p', { className: 'eyebrow', textContent: 'At work' }), el('h2', { textContent: 'Every one of these began as a sentence.' }), el('p', { textContent: 'Nothing here is a film. These are canvases, running in your browser right now. The people on them are played by this page, and the answers were written beforehand. The rest is real, so reach in whenever you like.' }));
  const rest = more({ el, still, READY, begin, page }), drawn = new IntersectionObserver(([e]) => rest.look(e.isIntersecting), { root: page, threshold: 0.25 });
  css.onload = () => { if (over) return; page.classList.add('long'); page.append(cue, el('main', { className: 'tour' }, lead, demos.map((d) => d.el), rest.all)); page.querySelector('nav').prepend(way('At work', lead), way('How it works', rest.how)); for (const d of demos) { coming.observe(d.box); seen.observe(d.box); } drawn.observe(rest.mesh.el); const to = at && document.getElementById(location.hash.slice(1)); if (to && page.contains(to)) to.scrollIntoView({ behavior: 'instant' }); }; // a link may lead to one of them
  document.head.append(css); // not a moment without its shape
  const end = front.leave.bind(front); front.leave = () => { over = true; coming.disconnect(); seen.disconnect(); drawn.disconnect(); rest.look(false); for (const d of demos) d.stop(); end(); setTimeout(() => css.remove(), 400); }; return { demos, rest };
}
