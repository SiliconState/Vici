// Public meeting places. Two people in two houses have no address to give each other, and often no machine that both can reach. BitTorrent
// has the same problem, and trackers for it: small public servers where everyone who says the same number hears of the others. We go there
// for that only. Two copies of a canvas hear of each other, draw a line of their own, and from then on do without the place. What is said
// there is sealed like everything else: the place sees a number that means nothing to it, and the network addresses of those who come.
import { toBytes } from './bytes.mjs'; import { random, sha256 } from './crypto.mjs';

export const PLACES = ['wss://tracker.openwebtorrent.com', 'wss://tracker.webtorrent.dev', 'wss://tracker.novage.com.ua:443/announce'];
/** Public servers that tell a browser the address it is seen from. A machine of one's own does that too. */
export const MIRRORS = ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'];
/** The record that says whether this canvas may be found there: { on, at }, where `at` are places of one's own. */
export const MEET = '_canvas:meet';
/** Where to go for this canvas. Somebody new knows it from the link, before they have the canvas. */
export const placesOf = (space) => { const r = space.state.get(MEET), wss = (l) => l.filter((u) => typeof u === 'string' && /^wss?:\/\/[^\s]+$/.test(u)).slice(0, 5); if (r) return r.on !== true ? [] : Array.isArray(r.at) && wss(r.at).length ? wss(r.at) : PLACES; const m = space.link.hints.meet; return space.member || !m ? [] : Array.isArray(m) && wss(m).length ? wss(m) : PLACES; };

const SAID = new Set(['here', 'bye', 'call', 'knock']), MOST = 10, FULL = 50_000, letters = (n) => String.fromCharCode(...random(n));
/** A link to one place. It carries nothing but introductions. A tracker passes each offer on to one of the others who are there, so whatever
 * is said goes into as many offers as there are others, and a few more for those we have not heard of yet. */
export function meeting(space, url, { Socket = globalThis.WebSocket, every = 100_000, gather = 150, wait = 1000 } = {}) {
  const me = letters(20), seen = new Map(); let ws = null, room = null, over = false, begun = false, fresh = true, at = 0, spoke = 0, pause = wait, queue = [], late = null, clock = null, timer = null;
  const link = { kind: 'meet', url, state: 'connecting', only: SAID, changes() {}, close,
    send(m, topic) {
      if (typeof m.say !== 'string') return; if (!m.to && topic !== 'bye') { if (!fresh && Date.now() - at < every) return; fresh = false; at = Date.now(); } // that somebody is here is said often, and seldom needed
      queue.push({ say: m.say, sid: m.sid, n: m.n, ...(m.to && { to: m.to }) }); if (queue.length > 40) queue.shift(); late ??= setTimeout(flush, topic === 'bye' ? 0 : gather);
    } };
  const flush = () => {
    late = null; const old = Date.now() - 300_000; for (const [id, t] of seen) if (t < old) seen.delete(id);
    while (queue.length && ws?.readyState === 1) {
      const n = Math.min(MOST, seen.size + 2), part = [queue.shift()]; let size = part[0].say.length; while (queue.length && (size + queue[0].say.length) * n < FULL) { size += queue[0].say.length; part.push(queue.shift()); }
      const sdp = JSON.stringify(part); tell({ numwant: n, ...(!begun && { event: 'started' }), offers: Array.from({ length: n }, () => ({ offer_id: letters(20), offer: { type: 'offer', sdp } })) }); begun = true;
    }
  };
  const tell = (more) => ws.send(JSON.stringify({ action: 'announce', info_hash: room, peer_id: me, uploaded: 0, downloaded: 0, left: 1, ...more }));
  /** Says that this copy is here, or, for somebody who has only a link so far, that they would like to come in. */
  const speak = () => { fresh = true; spoke = Date.now(); if (space.member) space.here(); else space.knock(); };
  const hear = (m) => {
    if (m?.info_hash !== room) return; if (m.interval > 0) every = Math.min(300_000, Math.max(60_000, m.interval * 900)); const text = (m.offer ?? m.answer)?.sdp; if (typeof text !== 'string' || typeof m.peer_id !== 'string' || m.peer_id === me || text.length > 200_000) return;
    let list; try { list = JSON.parse(text); } catch { return; } if (!Array.isArray(list)) return; const known = seen.has(m.peer_id); if (!known && seen.size > 500) return; seen.set(m.peer_id, Date.now());
    for (const x of list.slice(0, 40)) space.arrive(link, { say: x?.say, sid: x?.sid, n: x?.n, ...(x?.to && { to: x.to }) }); if (!known) { clearTimeout(timer); timer = setTimeout(speak, Math.max(0, 1500 - (Date.now() - spoke))); } // now they hear of us
  };
  const again = () => { clearTimeout(clock); if (over) return; clock = setTimeout(() => { if (ws?.readyState === 1) speak(); again(); }, every); clock.unref?.(); };
  const go = async () => {
    if (over) return; room ??= String.fromCharCode(...(await sha256(toBytes('meet:' + space.address))).slice(0, 20)); let s; try { s = new Socket(url); } catch { return; } // this page may not go there
    if (over) return s.close(); ws = s; begun = false; show('connecting');
    s.onopen = () => { pause = wait; show('open'); speak(); again(); }; s.onmessage = (e) => { try { hear(JSON.parse(e.data)); } catch { /* not for us */ } }; s.onerror = () => {};
    s.onclose = () => { if (over || ws !== s) return; show('away'); clearTimeout(timer); timer = setTimeout(go, pause * (0.7 + Math.random() * 0.6)); timer.unref?.(); pause = Math.min(pause * 2, 120_000); };
  };
  const show = (state) => { if (link.state !== state) { link.state = state; space.tell('links'); } }, wake = () => { if (!over && link.state === 'away') { pause = wait; clearTimeout(timer); go(); } };
  function close() { if (over) return; flush(); over = true; for (const t of [late, clock, timer]) clearTimeout(t); globalThis.removeEventListener?.('online', wake); if (ws?.readyState === 1) tell({ event: 'stopped' }); ws?.close(); space.detach(link); }
  globalThis.addEventListener?.('online', wake); space.attach(link); go(); return link;
}
