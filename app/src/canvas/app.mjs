// Opens a canvas in a browser: who you are, which canvas, how to reach the others, and the host around it.
import { NAME, SITE } from '../name.mjs';
import { newKey } from '../core/crypto.mjs';
import { newSpace, readLink } from '../core/invite.mjs';
import { Space } from '../core/space.mjs';
import { connect } from '../core/connect.mjs';
import { kv, notesFor, spaces, storeFor } from '../core/store-web.mjs';
import { Models, machines, servers } from '../models/models.mjs';
import { Canvas, el } from './canvas.mjs';
import { Sheet } from './sheet.mjs';
import { SHELL, STARTERS, firstBoard } from './start.mjs';
import { FILES, READY } from './ready.mjs'; import { reach } from './reach.mjs'; import { signedIn } from '../models/signin.mjs'; import PICTURE from '../pieces/picture.html';
import { dressOf } from './theme.mjs';
const COLORS = ['#3e5a2b', '#a3492f', '#2f5f8a', '#7a4a8c', '#9a6a12', '#2c6e63', '#8c3a5b', '#4f5d9a'], sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Which canvas the address asks for: a link someone sent, one this browser already has, or none. */
async function asked() {
  const h = decodeURIComponent(location.hash.slice(1)); if (h.includes('~') && h.length > 120) { try { const link = readLink(h); return { address: link.address, text: h, link }; } catch (e) { return { wrong: e.message }; } }
  const all = (await spaces.all()).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)); return { have: h.length > 5 ? all.find((s) => s.address.startsWith(h)) ?? all[0] : all[0] };
}
async function whoAmI(root, invited, as = null) {
  const kept = await kv.get('me'); if (kept) return kept;
  const me = await newKey(), name = (typeof as?.name === 'string' && as.name.slice(0, 40)) || await new Promise((ok) => { const i = el('input', { placeholder: 'Your name', maxLength: 40, ariaLabel: 'Your name' }), go = (e) => { e.preventDefault(); const v = i.value.trim(); if (!v) return i.focus(); card.remove(); ok(v); }, card = el('div', { id: 'welcome' }, el('form', { onsubmit: go }, el('div', { className: 'brand' }, el('img', { src: 'icons/icon-128.png', alt: '' }), NAME), el('h1', { textContent: invited ? `You are invited to “${invited}”` : 'A canvas that becomes what you need' }), el('p', { textContent: invited ? 'What you do here, everyone here sees. What should they call you?' : 'Say what you want and it appears. It lives on your computer, and on those of the people you invite. What should they call you?' }), el('div', { className: 'row' }, i, el('button', { type: 'submit', className: 'primary', textContent: invited ? 'Come in' : 'Start' })))); root.append(card); i.focus(); });
  const other = await kv.get('me'); if (other) return other; // said in another tab meanwhile
  Object.assign(me, { name, color: (typeof as?.color === 'string' && as.color) || COLORS[crypto.getRandomValues(new Uint8Array(1))[0] % COLORS.length] }); await kv.set('me', me); return me;
}

/** network: whether this page itself connects to others; in the extension a hidden page does that for it. here: a machine known to be nearest. guest: the page comes from
 * the web, and whoever opens it may know nothing about this yet. */
export async function boot({ root = document.body, frameUrl, boxed = false, sources = () => [], web = null, linux = null, here = null, network = true, guest = false, site = SITE, extras = {} }) {
  for (const [k, v] of Object.entries(dressOf(null, matchMedia('(prefers-color-scheme: dark)').matches))) document.documentElement.style.setProperty('--' + k, v);
  const back = await signedIn(kv); let want = await asked(); const me = await whoAmI(root, want.link && (want.link.hints.name || 'a canvas'), want.link?.hints.as); if (!want.link) want = await asked(); let address, text = want.text ?? want.have?.link, fresh = false;
  if (!text) { text = await newSpace(me, { name: 'First canvas' }); fresh = true; }
  address = readLink(text).address; let links = [text];
  const first = !(await spaces.all()).length; await spaces.update(address, (r) => { links = [...new Set([text, ...(r ? [r.link, ...(r.older ?? [])] : [])])].slice(0, 8); return { cursors: {}, name: readLink(text).hints.name ?? 'Canvas', ...r, link: links[0], older: links.slice(1), address, at: Date.now() }; }); // whoever was taken out and is let in again comes with a new link
  history.replaceState(null, '', '#' + address.slice(0, 12)); // the link holds the key: it does not stay in the address bar
  const doors = reach(kv), local = await doors.may(), near = here ?? (local ? await kv.get('near') : null) ?? null, space = await Space.open({ link: links, me, store: storeFor(address), offers: network ? null : { direct: false } }), net = connect(space, { here: near, network, secure: location.protocol === 'https:', local });
  const begin = () => space.set({ '_canvas:main': { name: space.link.hints.name ?? 'Canvas' }, ...SHELL, ...(first && fresh ? firstBoard(guest) : {}) }, 'Started this canvas', false);
  if (fresh) { await space.join(); await begin(); }
  else { tint(space, me); if (!space.member || space.people.get(me.pub).name !== me.name) await arrive(space, me, root, !!want.link); if (space.starts && space.member && !space.state.list('_piece').length) await begin(); }

  const models = await new Models({ sources: [servers({ saved: async () => (await kv.get('servers')) ?? [], knock: doors.may, ...(web && { typed: web }) }), ...sources(space), machines(space)], keep: kv, far: doors.far }).open();
  const canvas = new Canvas({ space, root, keep: notesFor(address), models, starters: [...STARTERS, ...READY.map((r) => r.code)], frameUrl, boxed, web, linux, near, kit: { files: FILES, picture: PICTURE } }); await canvas.open();
  const sheet = new Sheet({ canvas, space, net, models, root, kv, spaces, address, here, extras, doors, site, open: go });
  if (fresh && extras.pair) sheet.pair(extras.pair, true).catch(() => {}); // started on the very computer that runs the program: it holds the canvas and lends its models without being asked
  space.on('people', () => sheet.outside()); sheet.outside();
  const title = () => { const name = space.state.get('_canvas:main')?.name ?? 'Canvas'; document.title = `${name} · ${NAME}`; spaces.update(address, (r) => (r && r.name !== name ? { ...r, name } : null)); }; title(); space.on('change', (ids) => { if (ids.has('_canvas:main')) title(); });
  addEventListener('pagehide', () => { for (const f of canvas.frames.values()) if (!f.trial) f.flush(); canvas.saveNow(); net.close(); space.close(); }); space.on('note', (t) => canvas.note(t)); space.on('trouble', (t) => canvas.note(t, null, null, 20_000)); if (want.wrong) canvas.note(want.wrong); if (back?.key) sheet.choice.arrive(back.key); else if (back) canvas.note(back.wrong);
  const app = { space, net, models, canvas, sheet, me, address }; globalThis.app = app; root.classList.add('ready'); return app;
}
/** A colour nobody else here has, as long as there are any left. Someone who is already in keeps theirs. */
function tint(space, me) { const mine = space.people.get(me.pub), used = new Set([...space.people.values()].filter((p) => p.pub !== me.pub && !p.machine && p.role !== 'out').map((p) => p.color)); space.me = { ...me, color: mine?.color ?? (used.has(me.color) ? COLORS.find((c) => !used.has(c)) ?? me.color : me.color) }; }
/** Waits for the others' history before coming in, so that this person's arrival follows it. Somebody who was in and is no more looks at what they have. */
async function arrive(space, me, root, asked) {
  const was = () => space.people.has(me.pub) && !!space.outside; if (was()) { if (asked) await space.join(); if (!space.member) return; }
  const say = el('p', { textContent: 'Getting the canvas…' }), wait = el('div', { id: 'welcome' }, el('div', {}, say, el('button', { textContent: 'Open one of my own instead', onclick: async () => { await space.close(); await spaces.remove(space.address); go(''); } }))); if (!space.history.log.size) root.append(wait);
  const ready = new Promise((ok) => { const off = [space.on('ready', () => end()), space.on('change', () => setTimeout(end, 400)), space.on('links', () => { if (space.why) end(); })], end = () => ok(off.forEach((f) => f())); });
  await Promise.race([ready, sleep(space.history.log.size ? 800 : 7000)]); while (!space.member) { tint(space, me); await space.join(); if (space.member || was()) break; say.textContent = space.why ?? (space.blocked ? 'Somebody who has this canvas is there, but one of your two networks lets no direct line through. Another network helps, such as your phone’s, or a machine that both of you can reach.' : 'Nobody with this canvas can be reached yet. It opens as soon as someone is.'); if (!wait.isConnected) root.append(wait); await sleep(500); } // invited by a member we have not heard of yet
  wait.remove();
}
/** Opens another canvas in this tab. */
export function go(hash) { location.hash = '#' + hash; location.reload(); }
