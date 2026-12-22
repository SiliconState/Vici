// The way in, laid out as stackhaus.xyz is: the same floor, the same type, the name in the same place, and one thing to do.
import { GET, HOUSE } from '../name.mjs'; import { el } from './canvas.mjs'; import { isDark, onLook } from './look.mjs'; import { scene } from './scene.mjs';

/** A way to the house, which then has the look one is in now. Where this is a program and not a page, it opens beside it. */
export function houseLink(text, beside = false) { const a = el('a', { textContent: text, ...(beside && { target: '_blank', rel: 'noopener' }) }), aim = () => { a.href = `${HOUSE.site}/?theme=${isDark() ? 'dark' : 'light'}${HOUSE.at}`; }; aim(); onLook(aim); return a; }

export class Front {
  /** page: whether this is a page on the web, and not a program of one's own. */
  constructor(root, page) { this.root = root; this.page = page; }
  /** Puts something in front. What was there gives way, and the rest of the page stays as it is. */
  open(over, title, ...kids) {
    document.documentElement.classList.add('entering'); const copy = el('div', { className: 'copy' }, el('p', { className: 'eyebrow', textContent: over }), el('h1', {}, title), kids);
    if (this.el) this.el.querySelector('.copy').replaceWith(copy); else this.root.append(this.el = el('div', { id: 'welcome' }, el('nav', {}, this.page ? el('a', { href: GET, textContent: 'Desktop app' }) : null, houseLink(HOUSE.name, !this.page)), el('div', { className: 'hero' }, copy, scene())));
  }
  /** Asks for a name. `invited` is what the canvas is called, for whoever comes with a link; `brings` is what they said they want, on the way here. */
  ask(invited, brings) {
    return new Promise((ok) => {
      const i = el('input', { placeholder: 'Your name', maxLength: 40, ariaLabel: 'Your name', autocomplete: 'given-name' }), b = el('button', { type: 'submit', className: 'primary', textContent: invited ? 'Come in' : 'Start' }), said = brings && (brings.make ? `“${brings.make.length > 90 ? brings.make.slice(0, 88).trim() + '…' : brings.make}”` : `“${brings.tool.name}”`);
      const go = (e) => { e.preventDefault(); const v = i.value.trim(); if (!v) return i.focus(); b.disabled = i.readOnly = true; ok(v); };
      this.open(invited ? 'An invitation' : 'A shared canvas', invited ? ['You are invited to ', el('em', { textContent: invited }), '.'] : ['A canvas that becomes ', el('em', { textContent: 'what you need' }), '.'],
        el('p', { className: 'lede', textContent: invited ? 'What you do here, everyone here sees. What should they call you?' : said ? `${said} is waiting for you on the canvas. What should others call you there?` : 'Say what you want and it appears. It lives on your computer, and on those of the people you invite. What should they call you?' }),
        el('form', { onsubmit: go }, el('div', { className: 'row' }, i, b)), el('ul', { className: 'facts' }, ['No account', 'Works offline', 'Kept on your own computers'].map((t) => el('li', { textContent: t }))));
      i.focus(); if (document.prerendering) document.addEventListener('prerenderingchange', () => i.focus(), { once: true });
    });
  }
  /** The canvas is there: the page goes, and the name moves to its corner. */
  leave() { document.documentElement.classList.remove('entering'); try { localStorage.setItem('been', '1'); } catch { /* see look-first.mjs */ } const was = this.el; this.el = null; if (!was) return; was.classList.add('leaving'); setTimeout(() => was.remove(), 300); }
}
