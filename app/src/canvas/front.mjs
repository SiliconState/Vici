// The way in, laid out as stackhaus.xyz is: the same floor, the same type, the name in the same place, and one thing to do.
import { opened } from '../core/store-web.mjs'; import { GET, HOUSE, NAME } from '../name.mjs'; import { el } from './canvas.mjs'; import { isDark, onLook, settle } from './look.mjs'; import { scene } from './scene.mjs';

/** A way to the house, which then has the look one is in now. Where this is a program and not a page, it opens beside it. */
export function houseLink(text, beside = false) { const a = el('a', { textContent: text, ...(beside && { target: '_blank', rel: 'noopener' }) }), aim = () => { a.href = `${HOUSE.site}/?theme=${isDark() ? 'dark' : 'light'}${HOUSE.at}`; }; aim(); onLook(aim); return a; }

const HEAD = () => ['A canvas that becomes ', el('em', { textContent: 'what you need' }), '.'], LEDE = 'Say what you want and it appears. It lives on your computer, and on those of the people you invite.', facts = () => el('ul', { className: 'facts' }, ['No account', 'Works offline', 'Kept on your own computers'].map((t) => el('li', { textContent: t })));
/** For whoever comes with an address that opens nothing here: what the first screen says to them, and what they read on the canvas that is open instead. */
export const LOST = {
  part: { title: () => ['This link is ', el('em', { textContent: 'not whole' }), '.'], lede: 'A piece of it got lost on the way. Ask whoever sent it to send it once more.', note: 'That link is not whole, so it opens nothing. Ask for it once more.' },
  phone: { title: () => ['First, join the canvas.'], lede: 'On the original device, open the tool’s ··· menu, choose Open on phone, then My phone and Create link. Open that invitation here. For someone else’s canvas, ask them to invite you.', note: 'This shortcut needs the canvas first. On the original device, choose ··· → Open on phone → My phone → Create link. Or ask the owner to invite you.' },
  elsewhere: { title: () => ['This is ', el('em', { textContent: 'not an invitation' }), ' yet.'], lede: 'The address you have opens a canvas only in the browser it was copied from. Whoever has the canvas presses “Invite someone” and sends you a link.', note: 'That canvas is not in this browser, and its address alone lets nobody in. Whoever has it can send you a link: they press “Invite someone”.' },
};
export class Front {
  /** page: whether this is a page on the web, and not a program of one's own. tour: puts something under it, for those who come without an invitation. */
  constructor(root, page, tour = null) { Object.assign(this, { root, page, tour }); }
  /** Puts something in front. What was there gives way, and the rest of the page stays as it is. */
  open(over, title, ...kids) {
    document.documentElement.classList.add('entering'); const copy = el('div', { className: 'copy' }, el('p', { className: 'eyebrow', textContent: over }), el('h1', {}, title), kids);
    if (this.el) this.el.querySelector('.copy').replaceWith(copy); else this.root.append(this.el = el('div', { id: 'welcome' }, el('nav', {}, this.page ? el('a', { className: 'get', href: GET, textContent: 'Desktop app' }) : null, houseLink(HOUSE.name, !this.page)), el('div', { className: 'hero' }, copy, scene())));
  }
  /** Asks for a name. `invited` is what the canvas is called, for whoever comes with a link; `brings` is what they said they want, on the way here; `lost`: their link leads nowhere, and why. */
  ask(invited, brings, lost = null) {
    return new Promise((ok) => {
      const i = el('input', { placeholder: 'Your name', maxLength: 40, ariaLabel: 'Your name', autocomplete: 'given-name' }), b = el('button', { type: 'submit', className: 'primary', textContent: invited ? 'Come in' : 'Start' }), said = brings && !brings.problem && (brings.make ? `“${brings.make.length > 90 ? brings.make.slice(0, 88).trim() + '…' : brings.make}”` : `“${brings.tool.name}”`);
      const go = (e) => { e.preventDefault(); const v = i.value.trim(); if (!v) return i.focus(); b.disabled = i.readOnly = true; ok(v); }; this.take = (name, what) => { this.brings = what; b.disabled = i.readOnly = true; ok(name); }; // further down one can begin too, and with something: see tour.mjs
      this.told = !!lost; this.open(invited || lost ? 'An invitation' : 'A shared canvas', invited ? ['You are invited to ', el('em', { textContent: invited }), '.'] : lost ? LOST[lost].title() : HEAD(),
        el('p', { className: 'lede', textContent: lost ? `${LOST[lost].lede} Or begin a canvas of your own. What should others call you there?` : invited ? 'What you do here, everyone here sees. What should they call you?' : said ? `${said} is waiting for you on the canvas. What should others call you there?` : `${LEDE} What should they call you?` }),
        el('form', { onsubmit: go }, el('div', { className: 'row' }, i, b)), facts());
      i.focus({ preventScroll: true }); if (!invited) this.tour?.(this); if (document.prerendering) document.addEventListener('prerenderingchange', () => i.focus(), { once: true });
    });
  }
  /** The first screen for whoever only looks around. It asks for nothing. */
  around(go) { this.open('A shared canvas', HEAD(), el('p', { className: 'lede', textContent: `${LEDE} Everything below is at work right now, so reach in.` }), el('div', { className: 'choice' }, el('button', { type: 'button', className: 'primary', textContent: 'Open your canvas', onclick: go })), facts()); this.tour(this); }
  /** The canvas is there: the page goes, and the name moves to its corner. */
  leave() { document.documentElement.classList.remove('entering'); try { localStorage.setItem('been', '1'); } catch { /* see look-first.mjs */ } const was = this.el; this.el = null; if (!was) return; was.classList.add('leaving'); setTimeout(() => was.remove(), 300); }
}
/** Nothing can be shown before the browser has opened what it keeps. Should that ever take long, for whatever reason, nobody is to sit before an empty page and wonder. */
export async function ready(root, page) {
  let front = null; const slow = setTimeout(() => {
    settle(); front = new Front(root, page); front.open('One moment', ['Your browser has not opened ', el('em', { textContent: 'its storage' }), ' yet.'], el('p', { className: 'lede', textContent: `What you made is in there, and it is safe. This goes on by itself as soon as it can. If it takes long, close other tabs of ${NAME} or start your browser again.` }));
  }, 4000);
  await opened().catch(() => {}); clearTimeout(slow); if (front) { front.el.remove(); document.documentElement.classList.remove('entering'); } // if it cannot be opened at all, whoever asks for it next is told why
}
