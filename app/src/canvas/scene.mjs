// What this is, shown instead of explained: somebody says what they want and it appears, somebody else uses it, and then it is changed. It is a drawing, and says so.
import { el } from './canvas.mjs';
const BEN = '#0a66d0', LIST = [['Pasta', 'A', '#c84a12'], ['Tomatoes', 'B', BEN], ['Basil', 'C', '#2f7d3b']], still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export function scene() {
  const line = ([text, who, c]) => { const u = el('u', { textContent: '✓' }), e = el('em', { textContent: who }); e.style.setProperty('--c', c); return el('div', { className: 'line' }, u, text, e); }, clock = el('div', { className: 'clock', textContent: '12:00' });
  const list = el('div', { className: 'thing', style: 'left:6%;top:9%;width:47%' }, el('b', { textContent: 'Tonight’s dinner' }), LIST.map(line)), timer = el('div', { className: 'thing', style: 'left:59%;top:15%;width:34%' }, el('b', { textContent: 'Oven' }), clock);
  const says = el('q'), make = el('kbd', { textContent: 'Make' }), hand = el('div', { className: 'hand' }); hand.innerHTML = `<svg viewBox="0 0 18 20"><path d="M1 1l5.5 16 2.6-6.6L16 8z" fill="${BEN}" stroke="#fff" stroke-width="1.5"/></svg><span>Ben</span>`; hand.style.setProperty('--c', BEN);
  const floor = el('div', { className: 'floor' }, list, timer, el('div', { className: 'ask' }, says, make), hand), box = el('div', { className: 'scene', role: 'img', ariaLabel: 'A drawing of a canvas. Somebody asks for a dinner list and it appears. Ben ticks off the tomatoes. A timer is asked for and appears too, and then the list is changed to show who brings what.' }, el('div', { className: 'top' }, el('i'), el('i'), el('i'), el('span', { textContent: 'A canvas · illustrated' })), floor);
  for (const t of [list, timer]) t.className = 'thing in'; list.classList.add('named'); list.children[2].classList.add('done'); clock.textContent = '11:42'; // it begins as it ends, so there is something to see from the first moment on
  if (still()) return box;

  const rest = (ms) => new Promise((ok) => setTimeout(ok, ms)), at = (x, y) => { hand.style.transform = `translate(${(floor.clientWidth * x) / 100}px,${(floor.clientHeight * y) / 100}px)`; }, on = () => box.isConnected;
  /** Somebody types it, letter by letter, and presses the button. */
  const say = async (text, word = 'Make') => { make.textContent = word; for (let i = 1; i <= text.length && on(); i++) { says.textContent = text.slice(0, i); await rest(24 + Math.random() * 34); } await rest(420); make.classList.add('on'); await rest(170); make.classList.remove('on'); says.textContent = ''; };
  /** The line somebody types in is in sight. On a small phone it stands further down: until one gets there, the drawing stays as it is, and nobody looks at an empty sheet. */
  const seen = () => new Promise((ok) => { const o = new IntersectionObserver((all) => { if (all.at(-1).isIntersecting) { o.disconnect(); ok(); } }, { threshold: 1 }); o.observe(says.parentElement); });
  const appear = async (thing) => { thing.classList.add('in', 'wait'); await rest(1100); thing.classList.remove('wait'); };
  (async () => {
    if (document.prerendering) await new Promise((ok) => document.addEventListener('prerenderingchange', ok, { once: true })); await rest(2600); let left = 720, tick = null;
    while (on()) {
      await seen(); hand.style.opacity = 0; for (const t of [list, timer]) t.classList.remove('in'); clearInterval(tick); await rest(600); list.className = timer.className = 'thing'; list.children[2].classList.remove('done'); clock.textContent = '12:00'; await rest(500);
      await say('A list for tonight’s dinner'); await appear(list); await rest(500);
      at(96, 58); hand.style.opacity = 1; await rest(60); at(9.5, 35); await rest(1250); list.children[2].classList.add('done'); await rest(700); at(44, 62);
      await say('A timer we all see'); await appear(timer); left = 720; tick = setInterval(() => { left--; clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; }, 1000); await rest(900);
      list.classList.add('aim'); await rest(500); await say('Show who brings what', 'Change'); list.classList.add('redo'); await rest(900); list.classList.remove('redo'); list.classList.add('named'); await rest(700); list.classList.remove('aim'); make.textContent = 'Make'; await rest(4200);
    }
    clearInterval(tick);
  })();
  return box;
}
