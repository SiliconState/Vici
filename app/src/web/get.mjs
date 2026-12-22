// The page with the downloads works without this. This finds out what somebody is sitting at, and puts that first, with how to open it.
import { isDark, onLook, settle } from '../canvas/look.mjs'; import { HOUSE, NAME } from '../name.mjs';
import { DOWNLOADS, at, steps, which } from './downloads.mjs';
const $ = (s) => document.querySelector(s), el = (tag, textContent) => Object.assign(document.createElement(tag), { textContent });
settle(); const house = $('[data-house]'), aim = () => { house.href = `${HOUSE.site}/?theme=${isDark() ? 'dark' : 'light'}${HOUSE.at}`; }; aim(); onLook(aim);

function show(id) {
  const [, system, more, file, mb] = DOWNLOADS.find((d) => d[0] === id), go = $('#go'), list = $('#steps'), what = $('#what');
  Object.assign(go, { href: at(file), textContent: id === 'chrome' ? 'Download the extension' : `Download for ${system.split(' ')[0]}` }); what.textContent = `${file}, ${mb} MB${id.startsWith('mac') || id.endsWith('arm') ? `, for ${more}` : ''}`;
  list.replaceChildren(...steps(id, file).map((s) => { const li = document.createElement('li'); li.append(...[s].flat().map((t, i) => (i % 2 ? el('code', t) : t))); return li; })); list.hidden = false;
  for (const a of document.querySelectorAll('.files > a')) a.classList.toggle('on', a.dataset.id === id);
}
for (const a of document.querySelectorAll('.files > a')) a.addEventListener('click', () => show(a.dataset.id)); // it loads down, and beside it stands how to open it
const id = await which(); if (id === 'phone') { Object.assign($('#go'), { href: '/', textContent: 'Open the canvas' }); $('#what').textContent = `${NAME} is a page on a phone, with nothing to install. The programs are for a computer.`; } else if (id) show(id);
