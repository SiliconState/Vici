// What stands under the canvases at work: how it hangs together, what one could ask for, and the ways to have it.
import { GET, HOUSE, NAME, SOURCE } from '../../name.mjs'; import { mesh } from './mesh.mjs';
const doc = (name) => `${SOURCE}/blob/main/docs/${name}`;
const FACTS = [
  ['Every computer has all of it.', 'A canvas is a history of changes, each signed by whoever made it. Copies with the same changes show the same canvas, in whatever order they came. Undo, the chat and every earlier version of a tool are read out of it.', 'How it works', doc('how-it-works.md')],
  ['Straight to each other.', 'Browsers and programs draw a direct line between them (WebRTC). Across the world they first meet at public BitTorrent servers, which see an address and a number that means nothing to them.', 'How computers find each other', doc('how-it-works.md#how-computers-find-each-other')],
  ['Locked before it leaves.', 'Every change is signed (Ed25519) and sealed (AES-256-GCM). So a machine that is always on can keep a canvas and pass it on, without a key to read it. No outside expert has checked this yet.', 'Who can read what', doc('security.md')],
  ['Any model, the nearest first.', 'One on your own computer, DeepSeek, Claude, your ChatGPT plan, or whatever speaks the common format. If one cannot be reached, the next one answers.', 'Choosing a model', doc('models.md')],
  ['Tools are pages you can read.', 'One page of HTML each, in a sealed frame, with nothing to build. Open the code, change a line, and everybody has the change when you save it.', 'Writing tools', doc('tools.md')],
  ['Work that outlives you.', 'Agents do jobs on machines of your own. They write down every step before they take it, so they go on after a crash, and whatever reaches outside waits for your yes.', 'Machines and agents', doc('machines.md')],
];
const WISHES = [
  ['At home', ['A shopping list for the four of us', 'Whose turn is it to cook?', 'Water my plants, but remind me kindly', 'Our budget for the new kitchen']],
  ['For fun', ['A light trail game for four', 'A quiz about our family', 'Draw, and the others guess', 'Fireworks when somebody has a birthday']],
  ['At work', ['A timer that gives everyone the same time to speak', 'Who is on call this month?', 'Vote on three options until Friday', 'Show the tasks on the board as a timeline']],
  ['To find out', ['A pendulum I can pull at', 'The solar system, to scale', 'Sort a thousand bars in five ways at once', 'What does compound interest do in 30 years?']],
];
const WAYS = [
  ['In any browser', 'You are here. Send a link, and whoever opens it is in.', null, null],
  ['On your computer', 'One file. It keeps your canvases on your disk, uses the models on your computer, and goes on while the browser is closed.', 'Desktop app', GET],
  ['In Chrome', 'The canvas as an extension, with a small Linux inside that tools and agents can use.', 'Extension', `${SOURCE}/releases/latest`],
  ['Always on', 'A cloud machine, a Raspberry Pi, an old laptop. It keeps the canvas within reach while everybody sleeps, and needs no key.', 'Machines', doc('machines.md')],
];

export function more({ el, still, READY, begin, page }) {
  const m = mesh({ el, still }), away = (text, href) => el('a', { className: 'on', href, textContent: text, ...(href.startsWith(SOURCE) && { target: '_blank', rel: 'noopener' }) });
  const how = el('section', { className: 'how', id: 'how' }, el('div', { className: 'words' }, el('div', {}, el('p', { className: 'eyebrow', textContent: 'How it works' }), el('h2', { textContent: 'There is nothing in the middle.' })), el('p', { textContent: 'No server owns a canvas. Every computer on it has all of it, and they tell each other what has changed. Press one to cut it off: it goes on alone, and so do the others. Press it again, and they catch up.' })), m.el,
    el('div', { className: 'facts-of' }, FACTS.map(([head, text, link, href]) => el('div', {}, el('h3', { textContent: head }), el('p', { textContent: text }), away(link, href)))));
  const field = el('input', { placeholder: 'What do you want here?', maxLength: 600, ariaLabel: 'What do you want on your canvas?', autocomplete: 'off' });
  const own = el('section', { className: 'own', id: 'yours' }, el('p', { className: 'eyebrow', textContent: 'Your turn' }), el('h2', { textContent: 'What would you make?' }),
    el('form', { className: 'wish', onsubmit: (e) => { e.preventDefault(); const make = field.value.trim(); if (make) begin({ make }); else field.focus(); } }, field, el('button', { type: 'submit', className: 'primary', textContent: 'Make' })),
    el('div', { className: 'wishes' }, WISHES.map(([head, all]) => el('div', {}, el('h3', { textContent: head }), all.map((text) => el('button', { type: 'button', textContent: text, onclick: () => begin({ make: text }) }))))),
    el('div', { className: 'ready' }, el('h3', { textContent: 'Or begin with one that is ready' }), el('div', {}, READY.map((tool) => el('button', { type: 'button', textContent: tool.name, onclick: () => begin({ tool }) })))));
  const ways = el('section', { className: 'ways' }, WAYS.map(([head, text, link, href]) => el('div', {}, el('h3', { textContent: head }), el('p', { textContent: text }), link ? away(link, href) : el('button', { type: 'button', className: 'on', textContent: 'Start here', onclick: () => { const i = page.querySelector('.hero :is(input, .choice button)'); page.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' }); i?.focus({ preventScroll: true }); } }))));
  const foot = el('footer', {}, el('p', {}, `${NAME} is made by `, el('a', { href: HOUSE.site, textContent: HOUSE.name }), '. The meteorites are from The Meteoritical Society and NASA’s open data, and the coasts from Natural Earth.'), el('nav', {}, [['Guides', `${SOURCE}/tree/main/docs`], ['Security', doc('security.md')], ['Source', SOURCE]].map(([text, href]) => el('a', { textContent: text, href, target: '_blank', rel: 'noopener' }))));
  return { all: [how, own, ways, foot], look: m.look, mesh: m, how };
}
