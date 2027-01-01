// Opens a canvas in a browser: who you are, which canvas, how to reach the others, and the host around it.
import { NAME, SITE } from '../name.mjs';
import { newKey } from '../core/crypto.mjs';
import { findLink, newSpace, readLink } from '../core/invite.mjs';
import { Space } from '../core/space.mjs'; import { hue } from '../core/who.mjs';
import { connect } from '../core/connect.mjs';
import { relays } from '../core/relay.mjs';
import { dropped, kv, notesFor, spaces, storeFor } from '../core/store-web.mjs';
import { Models, machines, servers } from '../models/models.mjs'; import { Plans } from '../models/plan.mjs';
import { Canvas, el } from './canvas.mjs';
import { inWorker } from './turn.mjs';
import { Sheet } from './sheet.mjs';
import { SHELL, STARTERS, board, firstBoard } from './start.mjs';
import { FILES, READY } from './ready.mjs'; import { isOurs, renewed } from './former.mjs'; import { reach } from './reach.mjs'; import { signedIn } from '../models/signin.mjs'; import PICTURE from '../pieces/picture.html';
import { linkedRequest } from './request.mjs';
import { settle } from './look.mjs'; import { Front, LOST, ready } from './front.mjs'; import { given } from './nearby.mjs';
/** The canvas itself is black on white: colour belongs to the people on it. White can be read on each of these. */
const COLORS = ['#2f7d3b', '#c84a12', '#0a66d0', '#8a43d3', '#946100', '#0b7a75', '#c22a68', '#4a55c8'], sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** What somebody chose on the way here: on stackhaus.xyz one can say what one wants, or pick a ready-made tool, and finds it waiting. It comes after the #, so no server is told. */
export function brought(hash = location.hash) {
  const m = /^#(make|tool)=(.+)$/s.exec(hash); if (!m) return null; if (m[1] === 'make') return linkedRequest(m[2]); let v; try { v = decodeURIComponent(m[2]).trim(); } catch { return null; }
  const name = v.toLowerCase().replace(/\s+/g, '-');
  const tool = READY.find((r) => r.name.toLowerCase().replace(/\W+/g, '-') === name); return tool ? { tool } : null;
}
/** Which canvas the address asks for: a link someone sent, one this browser already has, or none. `lost`: it asks for one that cannot be opened with it. */
async function asked() {
  // An existing-member shortcut is not an invitation. Parse it before
  // looking for embedded links, even when a tool has an unusual ID.
  const large = /^#large=([\w-]{12})\/(.+)$/.exec(location.hash);
  if (large) {
    const all = await spaces.all(), matches = all.filter((s) => s.address.startsWith(large[1]));
    if (matches.length === 1) {
      let id;
      try { id = decodeURIComponent(large[2]); } catch { /* no such tool */ }
      return { have: matches[0], large: id };
    }
    return { have: all.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0], lost: 'phone' };
  }
  let h = brought() ? '' : location.hash.slice(1); try { h = decodeURIComponent(h); } catch { /* cut off in the middle of a sign */ } const text = findLink(h); if (text) { const link = readLink(text); return { address: link.address, text, link }; }
  const all = (await spaces.all()).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)), own = h.length > 5 ? all.find((s) => s.address.startsWith(h)) : null; return { have: own ?? all[0], lost: own ? null : astray(h) };
}
/** What is wrong with an address that leads to no canvas here: a part of a link, or what stands in the address bar while a canvas is open, which is no invitation. Null for all that other sites and programs hang behind an address. */
const astray = (h) => (/^[\w-]{12}$/.test(h) ? 'elsewhere' : /^[\w-]{13}/.test(h) ? 'part' : null);
async function whoAmI(front, { link, lost }, brings, coming, held) {
  const any = () => COLORS[crypto.getRandomValues(new Uint8Array(1))[0] % COLORS.length], kept = await kv.get('me'); if (kept) { if (!hue(kept.color)) await kv.set('me', Object.assign(kept, { color: any() })); return kept; }
  const as = link?.hints.as, me = await newKey(), name = (typeof as?.name === 'string' && as.name.slice(0, 40)) || await front.ask(held?.name ?? (link && (link.hints.name || 'a canvas')), brings, held ? null : lost);
  await coming?.(); const other = await kv.get('me'); if (other) return other; // said in another tab meanwhile, or brought along from another address
  Object.assign(me, { name, color: hue(as?.color) ?? any() });
  // A failed first recovery must leave this profile free to adopt the original identity.
  return held ? me : kv.change('me', (now) => now ?? me);
}

/** network: whether this page itself connects to others; in the extension a hidden page does that for it. here: a machine known to be nearest. guest: the page comes from
 * the web, and whoever opens it may know nothing about this yet. coming(): waits for what this browser may have at another address, before anybody new is written down.
 * tour(front): puts under the first screen what shows a newcomer around. */
export async function boot({ root = document.body, frameUrl, boxed = false, sources = () => [], web = null, linux = null, here = null, network = true, guest = false, site = SITE, coming = null, tour = null, extras = {} }) {
  await ready(root, guest); settle(); const front = new Front(root, guest, tour); let brings = brought();
  const back = await signedIn(kv), joins = await given(kv), desktop = await extras.desktop?.(front);
  let want = await asked();
  const held = !want.link && !want.have && await desktop?.choose?.();
  let me = await whoAmI(front, want, brings, coming, held); brings = front.brings ?? brings; if (!front.el) front.leave();
  if (document.prerendering) await new Promise((ok) => document.addEventListener('prerenderingchange', ok, { once: true })); // made ready in case somebody comes: until they do, no canvas is opened and nobody is called
  if (!want.link) want = await asked(); // meanwhile another tab may have changed or deleted some
  let address, text = want.text ?? want.have?.link, fresh = false;
  if (held) {
    try {
      await desktop.open(held, me);
      want = {}; // use the explicit selection, not a stale hash or another tab’s last canvas
      text = (await spaces.get(held.address))?.link;
      if (!text) throw Error('The canvas was removed in another window.');
    }
    catch (e) {
      front.open('Desktop recovery', ['Could not open this canvas.'], el('p', { className: 'lede', textContent: e.message }), el('button', { textContent: 'Back', onclick: () => location.reload() }));
      return;
    }
  }
  if (!text) { text = await newSpace(me, { name: `${me.name}’s canvas` }); fresh = true; }
  address = readLink(text).address; const made = justMade(address); let links = [text];
  let had = null; const first = !(await spaces.all()).length; await spaces.update(address, (r) => { had = r ?? null; links = [...new Set([text, ...(r ? [r.link, ...(r.older ?? [])] : [])])].slice(0, 8); return { cursors: {}, name: readLink(text).hints.name ?? 'Canvas', ...r, link: links[0], older: links.slice(1), address, at: Date.now() }; }); await dropped.back(address); fresh ||= made && !had; // whoever was taken out and is let in again comes with a new link
  if (had?.me) me = { ...had.me, name: me.name, color: me.color }; // a canvas that came from elsewhere, where they go by the key they had then
  const bar = new URL(location.href); bar.searchParams.delete('theme'); bar.hash = address.slice(0, 12); history.replaceState(history.state?.large ? { large: history.state.large } : null, '', bar); // the link holds the key: it does not stay in the address bar
  const doors = reach(kv), [local, relay] = await Promise.all([doors.may(), isSecureContext && globalThis.RTCPeerConnection ? relays(kv) : null]), near = here ?? (local ? await kv.get('near') : null) ?? null, space = await Space.open({ link: links, me, store: storeFor(address), offers: network ? null : { direct: false } }), net = connect(space, { here: near, relay: relay?.server, network, secure: location.protocol === 'https:', local });
  const recovering = had?.recovering && !space.history.log.size;
  const begin = () => space.set({ '_canvas:main': { name: space.link.hints.name ?? 'Canvas' }, ...SHELL, ...(brings?.tool ? alone(brings.tool) : first && fresh ? firstBoard() : {}) }, 'Started this canvas', false);
  if (fresh) { await space.join(); await begin(); }
  else { tint(space, me); if (!space.member || space.people.get(me.pub).said !== me.name) await arrive(space, me, front, !!want.link, had, recovering); if (!recovering && space.starts && space.member && !space.state.list('_piece').length) await begin(); }

  // Save the directory while opening model settings. Finish before any tool
  // starts: its host callbacks must be installed as soon as it can run.
  let warning = desktop?.warning, remembering;
  if (desktop?.remember && space.history.log.size) {
    if (had?.recovering) await spaces.update(address, (r) => r && { ...r, recovering: false });
    remembering = desktop.remember(address).catch(() => { warning = 'Could not save your desktop session. Keep this browser’s data and save a copy.'; });
  }
  const settings = new BroadcastChannel('canvas-model-settings');
  addEventListener('pagehide', () => settings.close(), { once: true });
  const addresses = servers({ saved: async () => (await kv.get('servers')) ?? [], paired: true, knock: doors.may, ...(web && { typed: web }) });
  const lent = machines(space), plans = new Plans(space, lent.think, extras.plan), models = await new Models({ sources: [addresses, ...sources(space), lent, plans, ...(desktop?.claude ? [desktop.claude] : [])], keep: kv, far: doors.far, inWorker }).open(settings);
  if (remembering) await remembering;
  const bar_ = space.state.get('_piece:bar'), takes = typeof bar_?.code === 'string' && renewed(bar_.code).includes('piece.kept.draft'); // somebody may have made another bar of it, or none
  let notice = brings?.problem, separate = false;
  if (brings?.make && takes) await notesFor(address).change((n) => {
    const bar = n?.kept?.['_piece:bar'], had = bar?.draft ?? '';
    if (had || bar?.about?.piece) {
      separate = had !== brings.make || !!bar.about?.piece;
      if (separate) notice = 'Your draft is still in the bar. The request from the link is separate.';
      return n;
    }
    return { ...n, kept: { ...n?.kept, '_piece:bar': { ...bar, wanted: null, draft: brings.make } } };
  }); // A link never extends, retargets or submits a draft.
  const canvas = new Canvas({ space, root, keep: notesFor(address), models, starters: [...STARTERS, ...READY.map((r) => r.code)], shell: SHELL, renewed, isOurs, frameUrl, boxed, web, toolFetch: desktop?.toolFetch, linux, near, kit: { board, files: FILES, picture: PICTURE } }); await canvas.open();
  const sheet = new Sheet({ canvas, space, desktop, net, relay, models, plans, root, kv, spaces, address, here, beside: here ? (extras.pair ? here : null) : near, extras, doors, site, page: guest, open: go });
  if (fresh && extras.pair) sheet.pair(extras.pair, true).catch(() => {}); // started on the very computer that runs the program: it holds the canvas and lends its models without being asked
  if (joins) sheet.pair(joins.line).then(() => { if (joins.then === 'chatgpt') sheet.choice.gpt.soon(); }, (e) => canvas.note(e.message, null, null, 20_000));
  space.on('people', () => { const now = space.people.get(space.me.pub)?.said; if (now && now !== space.me.name) space.me = { ...space.me, name: now }; /* changed in another tab */ sheet.outside(); }); sheet.outside();
  if (warning) canvas.note(warning, null, null, 20_000);
  const title = async () => {
    const title = space.state.get('_canvas:main')?.name, hint = space.link.hints.name;
    const name = (typeof title === 'string' && title.trim()) || (typeof hint === 'string' && hint.trim()) || 'Canvas';
    document.title = `${name} · ${NAME}`;
    const was = await spaces.update(address, (r) => (r && r.name !== name ? { ...r, name } : null));
    if (was && was.name !== name) desktop?.update?.(address, 'name').catch((e) => canvas.note(e.message));
  }; title(); space.on('change', (ids) => { if (ids.has('_canvas:main')) title(); });
  let left = null; addEventListener('pagehide', () => { for (const f of canvas.frames.values()) if (!f.trial) f.flush(); sheet.writing?.hold(); const kept = canvas.leave(); relay?.close(); net.close(); left = Promise.allSettled([kept, space.close()]); });
  addEventListener('pageshow', (e) => { if (e.persisted && left) Promise.race([left, sleep(1500)]).then(() => location.reload()); }); // back from another page, and the browser had kept this one as it was: it let go of everybody when it was left, so it begins afresh
  addEventListener('hashchange', async () => { const h = location.hash.slice(1); if (!h || h === address.slice(0, 12)) return; const { lost } = await asked(); if (!lost) return location.reload(); history.replaceState(null, '', bar); canvas.note(LOST[lost].note, null, null, 20_000); }); // another link was pasted into the address of this very tab, or it is the way back to the canvas before: a browser loads nothing anew for that
  space.on('note', (t) => canvas.note(t)); space.on('trouble', (t) => canvas.note(t, null, null, 20_000)); if (want.lost && !front.told) canvas.note(`${LOST[want.lost].note}${fresh ? '' : ' Here is the one you had open last.'}`, null, null, 20_000); sheet.choice.gpt.back(); if (back?.key) sheet.choice.arrive(back.key); else if (back) canvas.note(back.wrong);
  const app = { space, net, models, canvas, sheet, me, address }; globalThis.app = app; root.classList.add('ready');
  // Only an explicit navigation chooses a tool. An old hint in a saved invite
  // must not reopen it on every visit, or take the place of joining.
  const destination = want.have?.address === address ? want.large : want.address === address && want.link?.hints.large;
  const shortcut = space.member && typeof destination === 'string' && destination.startsWith('_piece:') && destination;
  // Prioritize an offscreen tool on a phone. Do not open it belatedly over
  // somebody else's choice if startup times out.
  canvas.shortcut = shortcut;
  Promise.race([canvas.settled(), sleep(1500)]).then(() => {
    canvas.shortcut = null; front.leave(); sheet.light();
    // A shortcut and a reload are both automatic. Neither should dismiss a
    // panel, move focus out of a field or close a new draft after a slow start.
    const busy = canvas.went || canvas.focused || canvas.box || canvas.large.id || canvas.looking || canvas.menu ||
      !sheet.el.hidden || !sheet.find.el.hidden || canvas.chat?.el.contains(canvas.where) || canvas.cards.querySelector('.dialog');
    if (busy) {
      if (!canvas.large.id && history.state?.large) history.replaceState(null, '');
    } else if (shortcut && space.member) {
      const open = () => {
        if (canvas.box || canvas.large.id || canvas.looking || !space.member) return;
        canvas.large.open(shortcut);
        if (!canvas.large.id) canvas.note('That tool is not available. Here is the canvas.');
      };
      const waiting = canvas.coming.get(shortcut);
      if (waiting && !canvas.frames.has(shortcut)) canvas.note(`${waiting.name} is still starting.`, 'Show it', () => {
        if (canvas.frames.has(shortcut)) open(); else canvas.show(shortcut);
      }, 20_000);
      else open();
    } else canvas.large.again();
    if (notice) canvas.note(notice, null, null, 20_000); if (brings?.make) { if (!separate && takes && canvas.bar) canvas.key({ key: 'k' }); else canvas.write(null, null, null, false, brings.make); } });
  if (brings?.tool && !fresh && canvas.shapes) canvas.note(`${brings.tool.name}: put one on this canvas?`, 'Put it here', () => sheet.add(brings.tool), 30_000); // a link alone changes nothing in a canvas that is there already
  return app;
}
/** A canvas that begins with one tool, for whoever came for that one. */
const alone = ({ name, code, w, h }) => ({ ['_piece:first']: { name, code, x: 0, y: 0, w, h } });
/** A colour nobody else here has, as long as there are any left. Someone who is already in keeps theirs. */
function tint(space, me) { const mine = space.people.get(me.pub), used = new Set([...space.people.values()].filter((p) => p.pub !== me.pub && !p.machine && p.role !== 'out').map((p) => p.color)); space.me = { ...me, color: mine?.color ?? (used.has(me.color) ? COLORS.find((c) => !used.has(c)) ?? me.color : me.color) }; }
/** Waits for the others' history before coming in, so that this person's arrival follows it. Somebody who was in and is no more looks at what they have, and so does
 * whoever loaded a copy that cannot let them in. `had`: how the canvas stood in this browser's list before this link; whoever turns back finds it so again. */
async function arrive(space, me, front, asked, had, recovering) {
  const was = () => (space.people.has(me.pub) || space.outside === 'copy') && !!space.outside; if (was()) { if (asked) await space.join(); if (!space.member) return; }
  const say = el('p', { className: 'plainly', hidden: true }), other = el('button', { hidden: true, textContent: 'Open one of my own instead', onclick: async () => { await space.close(); if (recovering) { const owner = await kv.get('me'); go(await newSpace(owner, { name: `${owner.name}’s canvas` }), true); return; } else if (had) await spaces.update(space.address, () => had); else await spaces.remove(space.address); go(''); } }), wait = () => { if (!say.isConnected) front.open('One moment', ['Getting ', el('em', { textContent: space.link.hints.name || 'the canvas' }), '.'], say, other); }; if (!space.history.log.size) wait();
  const ready = new Promise((ok) => { const off = [space.on('ready', () => end()), space.on('change', () => setTimeout(end, 400)), space.on('links', () => { if (space.why) end(); })], end = () => ok(off.forEach((f) => f())); });
  await Promise.race([ready, sleep(space.history.log.size ? 800 : 7000)]); while (!space.member) { tint(space, me); if (!recovering || space.history.log.size) await space.join(); if (space.member || was()) break; wait(); say.hidden = other.hidden = false; say.textContent = space.why ?? (space.blocked ? 'Somebody who has this canvas is there, but one of your two networks lets no direct line through. Another network helps, such as your phone’s, or a machine that both of you can reach.' : 'Nobody with this canvas can be reached yet. It opens as soon as someone is.'); await sleep(500); } // invited by a member we have not heard of yet
  if (space.people.get(space.me.pub)?.said !== space.me.name) await space.join(); // they go by another name since
}
/** Opens another canvas in this tab. `made`: it has only just been made here, so nobody else can have anything of it, and there is nobody to wait for. That is told to this tab alone: a link that somebody sends could claim it too. */
export function go(hash, made = false) { if (made) try { sessionStorage.setItem('made', readLink(hash).address); } catch { /* then it waits for others first, in vain */ } location.hash = '#' + hash; location.reload(); }
const justMade = (address) => { try { const was = sessionStorage.getItem('made'); sessionStorage.removeItem('made'); return was === address; } catch { return false; } };
