// Public meeting places. Two people in two homes have no address to give each other, and often no machine that both can reach. BitTorrent
// has the same problem, and trackers for it: small public servers where everyone who says the same number hears of the others. We go there
// for that only. Two copies of a canvas hear of each other, draw a line of their own, and from then on do without the place. What is said
// there is sealed like everything else: the place sees a number that means nothing to it, and the network addresses of those who come.
import { toBytes } from './bytes.mjs'; import { random, sha256 } from './crypto.mjs'; import { parse } from './near.mjs'; import { minded } from './socket.mjs';

export const PLACES = ['wss://tracker.openwebtorrent.com', 'wss://tracker.webtorrent.dev', 'wss://tracker.novage.com.ua:443/announce'];
/** Public servers that tell a browser the address it is seen from. A machine of one's own does that too, on the port it has. */
export const MIRRORS = ['stun:stun.cloudflare.com:3478', 'stun:stun.nextcloud.com:443'];
/** The record that says whether this canvas may be found there: { on, at }. `at`: places of one's own, which are used instead. */
export const MEET = '_canvas:meet';
const wss = (l) => (Array.isArray(l) ? l.filter((u) => typeof u === 'string' && /^wss?:\/\/[^\s/]+(\/[^\s]*)?$/.test(u) && parse(u)?.hostname).slice(0, 5) : []);
/** Where to go for this canvas. Somebody new knows it from the link, before they have the canvas. */
export function placesOf(space) {
  const r = space.state.get(MEET), hint = space.link.hints.meet, own = wss(r ? r.at : hint); if (r ? r.on !== true : space.member || !hint) return { at: [], stun: [] };
  return own.length ? { at: own, stun: own.map((u) => stunAt(u)) } : { at: PLACES, stun: MIRRORS };
}
/** The mirror that goes with a machine or a place: the same port, over UDP. */
export const stunAt = (url) => { const u = new URL(url); return `stun:${u.hostname}:${u.port || (/^(https|wss):$/.test(u.protocol) ? 443 : 80)}`; };
/** A few of those who hear each other are enough there: the five whose names sort first. They introduce the others. */
export const onDuty = (space, most = 5) => !space.member || [...space.sessions.values()].filter((s) => s.reach.waits && s.sid < space.sid && s.kind !== 'tab' && space.way(s.sid)).length < most;

const SAID = new Set(['here', 'bye', 'call', 'knock', 'ended']), FULL = 50_000, FIRST = [3000, 8000, 20_000, 45_000], letters = (n) => String.fromCharCode(...random(n));
/** A link to one place. It carries nothing but introductions. A tracker passes each offer on to another one of those who are there, so what
 * is said to all goes into as many offers as there are others. An offer can be answered once, and the answer reaches that one alone. */
export function meeting(space, url, { Socket = globalThis.WebSocket, every = 100_000, gather = 150, wait = 1000, first = FIRST } = {}) {
  const me = letters(20), seen = new Map(), owed = new Map(); let there = 9, ws = null, room = null, over = false, begun = false, fresh = true, at = 0, spoke = 0, n = 0, pause = wait, queue = [], late = null, clock = null, timer = null;
  const link = { kind: 'meet', url, state: 'connecting', only: SAID, changes() {}, close,
    send(m, topic) {
      if (typeof m.say !== 'string') return; if (!m.to && topic !== 'bye') { if (!fresh && Date.now() - at < every) return; fresh = false; at = Date.now(); } // that somebody is here is said often, and seldom needed there
      queue.push({ say: m.say, sid: m.sid, n: m.n, ...(m.to && { to: m.to }) }); if (queue.length > 40) queue.shift(); late ??= setTimeout(flush, topic === 'bye' ? 0 : gather);
    } };
  const flush = () => {
    late = null; if (ws?.readyState !== 1) return; const now = Date.now(); for (const [id, t] of seen) if (t < now - 300_000) seen.delete(id); for (const [sid, o] of owed) if (o.at < now - 60_000) owed.delete(sid);
    for (const sid of new Set(queue.map((m) => m.to))) { const o = owed.get(sid); if (!o) continue; owed.delete(sid); const part = queue.filter((m) => m.to === sid); queue = queue.filter((m) => m.to !== sid); tell({ to_peer_id: o.peer, offer_id: o.id, answer: { type: 'answer', sdp: JSON.stringify(part) } }); }
    while (queue.length) {
      const to = Math.min(10, Math.max(5, there, seen.size + 1)), part = [queue.shift()]; let size = part[0].say.length; while (queue.length && (size + queue[0].say.length) * to < FULL) { size += queue[0].say.length; part.push(queue.shift()); }
      const sdp = JSON.stringify(part); tell({ numwant: to, ...(!begun && { event: 'started' }), offers: Array.from({ length: to }, () => ({ offer_id: letters(20), offer: { type: 'offer', sdp } })) }); begun = true;
    }
  };
  const tell = (more) => ws.send(JSON.stringify({ action: 'announce', info_hash: room, peer_id: me, uploaded: 0, downloaded: 0, left: 1, ...more }));
  /** Says that this copy is here, or, for somebody who has only a link so far, that they would like to come in. */
  const speak = () => { fresh = true; spoke = Date.now(); if (space.member) space.here(); else space.knock(); };
  const hear = (m) => {
    if (m?.info_hash !== room) return; if (m.incomplete >= 0) there = m.incomplete + (m.complete >= 0 ? m.complete : 0) - 1; if (m.interval > 0) every = Math.min(300_000, Math.max(60_000, m.interval * 900)); const text = (m.offer ?? m.answer)?.sdp; if (typeof text !== 'string' || typeof m.peer_id !== 'string' || m.peer_id === me || text.length > 200_000) return;
    let list; try { list = JSON.parse(text); } catch { return; } if (!Array.isArray(list)) return; const known = seen.has(m.peer_id); if (!known && seen.size > 500) return; seen.set(m.peer_id, Date.now()); if (m.offer && typeof m.offer_id === 'string' && typeof list[0]?.sid === 'string' && owed.size < 500) owed.set(list[0].sid, { peer: m.peer_id, id: m.offer_id, at: Date.now() });
    for (const x of list.slice(0, 40)) space.arrive(link, { say: x?.say, sid: x?.sid, n: x?.n, ...(x?.to && { to: x.to }) }); if (!known) { clearTimeout(timer); timer = setTimeout(speak, Math.max(50, 1500 - (Date.now() - spoke))); } // now they hear of us
  };
  /** Often at first, as long as nobody else is reached. The place forgets what was said there as soon as it was passed on. */
  const again = () => { clearTimeout(clock); if (over) return; const alone = ![...space.sessions.keys()].some((sid) => space.way(sid)); clock = setTimeout(() => { if (ws?.readyState === 1) speak(); again(); }, alone && n < first.length ? first[n++] : every); clock.unref?.(); };
  const go = async () => {
    if (over) return; room ??= String.fromCharCode(...(await sha256(toBytes('meet:' + space.address))).slice(0, 20)); let s; try { s = minded(new Socket(url)); } catch { return; } // this page may not go there
    if (over) return s.close(); ws = s; begun = false; show('connecting');
    s.onopen = () => { pause = wait; n = 0; show('open'); speak(); again(); }; s.onmessage = (e) => { try { hear(JSON.parse(e.data)); } catch { /* not for us */ } };
    s.onclose = () => { if (over || ws !== s) return; seen.clear(); owed.clear(); show('away'); clearTimeout(timer); timer = setTimeout(go, pause * (0.7 + Math.random() * 0.6)); timer.unref?.(); pause = Math.min(pause * 2, 120_000); };
  };
  const show = (state) => { if (link.state !== state) { link.state = state; space.tell('links'); } }, wake = () => { if (!over && link.state === 'away') { pause = wait; clearTimeout(timer); go(); } };
  function close() { if (over) return; flush(); over = true; for (const t of [late, clock, timer]) clearTimeout(t); globalThis.removeEventListener?.('online', wake); if (ws?.readyState === 1) tell({ event: 'stopped' }); ws?.close(); space.detach(link); }
  globalThis.addEventListener?.('online', wake); space.attach(link); go(); return link;
}
