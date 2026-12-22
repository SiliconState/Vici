// The ways two copies find each other. Each is a link: something messages go through. The space does not care which.
import { sign } from './crypto.mjs';
import { b64, toBytes, unb64 } from './bytes.mjs';

/** The tabs of one browser, and its hidden page, talk straight to each other. */
export function tabs(space, Channel = globalThis.BroadcastChannel) {
  const ch = new Channel('space:' + space.address), peers = new Map();
  const make = (sid) => {
    const link = { kind: 'tab', peer: sid, send: (m) => { try { ch.postMessage({ from: space.sid, to: sid, m }); } catch { /* closed */ } }, pass: (m) => link.send(m), changes: (list) => link.send({ has: list }), close: () => { peers.delete(sid); space.detach(link); } };
    peers.set(sid, link); space.attach(link); return link;
  };
  ch.onmessage = ({ data: d }) => {
    if (typeof d?.from !== 'string' || d.from === space.sid || (d.to && d.to !== space.sid)) return;
    if (d.bye) return peers.get(d.from)?.close();
    const known = peers.get(d.from), link = known ?? make(d.from);
    if (!known) space.hello(link);
    space.arrive(link, d.m);
  };
  ch.postMessage({ from: space.sid, m: { hi: { sid: space.sid, heads: space.history.heads } } });
  return { close() { ch.postMessage({ from: space.sid, bye: true }); for (const l of [...peers.values()]) l.close(); setTimeout(() => ch.close(), 50); } };
}

/** A machine that holds a sealed copy and is always there: at home, in the cloud, anywhere. It also passes messages on
 * and introduces people. `urls` are its addresses, nearest first (ws:// or wss://): each is tried in turn until closed. */
export function holder(space, urls, { Socket = globalThis.WebSocket, wait = 400 } = {}) {
  const list = [urls].flat(); let turn = 0, over = false, final = false, pause = wait, timer = null, told = '', reread = false, rest = 0;
  let now = { ws: null, log: null, taking: false, unsaved: 0 }; // what belongs to the connection in use, and to no other
  const out = (c, m) => { if (c.ws?.readyState === 1) c.ws.send(JSON.stringify(m)); };
  const link = { kind: 'holder', url: list[0], state: 'connecting', saved: false, name: null,
    send(m) { if (link.state === 'open' && m.say) out(now, { say: m.say, sid: m.sid, n: m.n, ...(m.to && { to: m.to }) }); },
    pass(m) { if (link.state === 'open') out(now, m); }, // parts of files, and what is said about them
    changes(list) { if (now.taking && now.ws?.readyState === 1) put(now, list); },
    /** It was taken out: it still hears that, and then nobody comes back. */
    last() { final = true; clearTimeout(timer); timer = setTimeout(() => link.close(), 5000); timer.unref?.(); if (link.state !== 'open') link.close(); },
    close() { over = true; clearTimeout(timer); for (const w of on) globalThis.removeEventListener?.(w, wake); now.ws?.close(); space.detach(link); } };
  const show = (state) => { link.state = state; link.saved = state === 'open' && now.unsaved === 0; const is = state + link.saved; if (is !== told) { told = is; space.tell('links'); } };
  const put = (c, list) => {
    let part = [], size = 0; const go = () => { if (part.length) { c.unsaved++; out(c, { put: part }); part = []; size = 0; } };
    for (const s of list) { part.push(s); if ((size += s.length) > 1_000_000) go(); }
    go(); if (link.state === 'open') show('open');
  };
  async function hear(c, m) {
    const old = () => c !== now; // the connection was replaced while we were busy: what is still said on it counts for nothing
    /** Shows that we have the key of the day, and who we are. */
    const knock = async (door = space.door) => {
      const text = toBytes(`${c.nonce}|${space.address}|${door.pub}|${space.me.pub}|${space.sid}`), began = final || space.outside ? null : space.history.began ?? space.link.hints.began, a = b64(await sign(door.seed, text)), mine = b64(await sign(unb64(space.me.seed), text));
      if (!old()) out(c, { open: { room: space.address, me: space.me.pub, sid: space.sid, door: door.pub, ...(began && { first: [String(began.root), String(began.door)] }), had: space.cursors }, door: a, mine });
    };
    // It sends a fresh number and we sign it, so nothing overheard can be used again. When the lock was changed it asks once more.
    if (m.hello) { space.files?.lost(link); link.name = m.hello.name ?? null; c.nonce = m.hello.nonce; c.taking = false; c.unsaved = 1; c.cards = 0; if (link.state === 'open') show('open'); await knock(); }
    if (m.hall) { // our key is an old one: among these is the new one, if we are to have it
      await space.receive(m.hall, link); if (!m.end || old()) return; const door = await space.history.doorFor(m.door); space.shut = !door; if (door) return knock(door);
      link.no = space.why ?? 'The lock was changed. Someone who is in has to be there to let this computer in.'; space.tell('links'); if (space.people.has(space.me.pub) && !space.member) rest = 60_000; return c.ws.close();
    }
    if (m.behind) { // it missed a change of the lock: the cards of the admins tell it which door counts
      const first = c.cards === 1 && (await space.history.doorFor(space.history.began?.door)); if (first) { c.cards++; return knock(first); } // two changed it at once, and it took the other: every machine knows the first door, and says there what came after
      if (c.cards++) { link.no = 'This machine does not know this lock. Whoever started the canvas can put that right by opening it.'; space.tell('links'); space.stuck(); rest = 3000; return c.ws.close(); }
      let part = [], size = 0; const go = () => { if (part.length) out(c, { cards: part }); part = []; size = 0; }; for (const x of space.history.cards()) { const n = JSON.stringify(x).length; if (size + n > 15_000) go(); part.push(x); size += n; } go(); return knock();
    }
    if (m.log) { c.log = m.log; link.no = null; }
    if (m.s) { await space.receive(m.s, link); if (Number.isSafeInteger(m.n) && !space.unsaved.length) await space.setCursor(c.log, m.n); }
    if (m.end) { // it has told us everything; now it gets what only we have, which also refills a machine that lost its disk
      const known = new Set(m.end.have), mine = [], all = [...space.history.log.values()]; let shared = await space.useless(known); c.unsaved = 0; c.taking = true; // whatever is written from here on goes straight out
      for (const e of all) if (known.has(await space.mark(e))) shared++; else mine.push(e.s);
      if (old()) return;
      if (shared < known.size && !reread) { reread = true; await space.setCursor(c.log, 0); return c.ws.close(); } // it has something we lost: start from its beginning, once
      if (shared === known.size) reread = false;
      pause = wait; link.opened = true; if (mine.length) put(c, mine); show('open');
      space.here(true); space.tell('ready', link);
    }
    if (m.ok) { if (!space.unsaved.length) await space.setCursor(c.log, m.ok); c.unsaved = Math.max(0, c.unsaved - 1); if (!old() && link.state === 'open') show('open'); }
    if (m.say) space.hear(m, link);
    if (m.file || m.stocked || m.kept || m.full) space.files?.hear(m, link);
    if (m.out) space.tell('dropped', m.out);
    if (m.no) { link.no = m.no; space.tell('links'); }
  }
  const go = () => {
    if (over) return;
    const c = now = { ws: null, log: null, taking: false, unsaved: 0 }; show('connecting');
    link.url = list[turn % list.length]; try { c.ws = new Socket(link.url); } catch { return again(); }
    let line = Promise.resolve(); // messages are dealt with in the order they came
    c.ws.onmessage = (e) => { line = line.then(() => (c === now ? hear(c, JSON.parse(e.data)) : null)).catch(() => {}); };
    c.ws.onclose = () => { if (c === now) again(); }; c.ws.onerror = () => {};
  };
  const again = () => { if (over) return; if (final) return link.close(); if (link.state !== 'open') turn++; show('away'); clearTimeout(timer); timer = setTimeout(go, rest || pause * (0.7 + Math.random() * 0.6)); rest = 0; pause = Math.min(pause * 1.7, 8000); };
  const wake = () => { if (!over && link.state === 'away') { pause = wait; clearTimeout(timer); go(); } }, on = ['online', 'focus', 'pageshow']; for (const w of on) globalThis.addEventListener?.(w, wake); // someone is back: no more waiting
  space.attach(link); go();
  return link;
}

/** Straight from computer to computer. Introduced through whatever link already works; after that it needs none of them. */
export function direct(space, { stun = [], Peer = globalThis.RTCPeerConnection } = {}) {
  if (!Peer) return { close() {}, count: () => 0 };
  const calls = new Map(), offs = []; let over = false;
  /** Ends one line and whatever hangs on it, also when another has taken its place meanwhile: a link nobody owns would swallow what is sent to it. */
  const end = (sid, c) => { if (calls.get(sid) === c) calls.delete(sid); clearTimeout(c.limit); if (c.link) { space.detach(c.link); c.link = null; } try { c.pc.close(); } catch { /* already */ } };
  const drop = (sid) => { const c = calls.get(sid); if (c) end(sid, c); };
  function call(sid, first) {
    drop(sid);
    const pc = new Peer({ iceServers: stun.length ? [{ urls: stun }] : [] }), c = { pc, early: [], link: null }; calls.set(sid, c);
    c.limit = setTimeout(() => { if (!c.link) end(sid, c); }, 25_000);
    const wire = (dc) => {
      dc.bufferedAmountLowThreshold = 200_000; const queue = [], slow = []; // parts of files wait until everything else has gone
      const flush = () => { while ((queue.length || slow.length) && dc.readyState === 'open' && dc.bufferedAmount < (queue.length ? 4_000_000 : 500_000)) dc.send(queue.length ? queue.shift() : slow.shift()); };
      const send = (m) => { // a data channel takes small messages only, so a large one goes in numbered parts
        const text = JSON.stringify(m), line = m.file ? slow : queue; if (text.length <= 60_000) line.push(text); else { const id = Math.random().toString(36).slice(2), of = Math.ceil(text.length / 60_000); for (let i = 0; i < of; i++) line.push(JSON.stringify({ part: [id, i, of, text.slice(i * 60_000, (i + 1) * 60_000)] })); }
        flush();
      };
      const parts = new Map(); dc.onbufferedamountlow = flush;
      dc.onopen = () => { if (calls.get(sid) !== c) return end(sid, c); /* given up while it was opening */ clearTimeout(c.limit); c.link = { kind: 'direct', peer: sid, send, pass: send, changes: (list) => send({ has: list }), close: () => end(sid, c) }; space.attach(c.link); space.hello(c.link); };
      dc.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (Array.isArray(m?.part)) { const [id, i, of, text] = m.part; if (!(of > 0 && of < 500 && i >= 0 && i < of)) return; if (parts.size > 20) parts.clear(); if (!parts.has(id)) parts.set(id, []); const p = parts.get(id); p[i] = text; if (Object.keys(p).length < of) return; parts.delete(id); try { m = JSON.parse(p.join('')); } catch { return; } }
        if (c.link) space.arrive(c.link, m);
      };
      dc.onclose = () => end(sid, c);
    };
    pc.onicecandidate = (e) => { if (e.candidate) space.say('call', { c: e.candidate.toJSON?.() ?? e.candidate }, sid); };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) end(sid, c); };
    if (first) { wire(pc.createDataChannel('space')); pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => space.say('call', { d: pc.localDescription.toJSON?.() ?? { type: pc.localDescription.type, sdp: pc.localDescription.sdp } }, sid)).catch(() => end(sid, c)); }
    else pc.ondatachannel = (e) => wire(e.channel);
    return c;
  }
  let line = Promise.resolve(); // one handshake step at a time, in order
  offs.push(space.on('say:call', (d, { sid }) => { line = line.then(async () => {
    if (over) return; let c = calls.get(sid); // closed while this waited its turn
    if (d?.d?.type === 'offer') c = call(sid, false);
    if (!c) return;
    if (d.d) {
      await c.pc.setRemoteDescription(d.d);
      for (const x of c.early.splice(0)) await c.pc.addIceCandidate(x).catch(() => {});
      if (d.d.type === 'offer') { await c.pc.setLocalDescription(await c.pc.createAnswer()); await space.say('call', { d: { type: c.pc.localDescription.type, sdp: c.pc.localDescription.sdp } }, sid); }
    } else if (d.c) { if (c.pc.remoteDescription) await c.pc.addIceCandidate(d.c).catch(() => {}); else c.early.push(d.c); }
  }).catch(() => {}); }));
  // Of two that meet, the one whose name sorts first calls. Tabs of one browser need no call.
  const meet = (sid) => { const s = space.sessions.get(sid); if (s && s.kind !== 'tab' && space.sid < sid && !calls.has(sid) && s.offers?.direct !== false) call(sid, true); };
  offs.push(space.on('met', meet), space.on('left', drop));
  const again = setInterval(() => { for (const sid of space.sessions.keys()) meet(sid); }, 30_000); again.unref?.();
  for (const sid of space.sessions.keys()) meet(sid);
  return { count: () => [...calls.values()].filter((c) => c.link).length, calls, close() { over = true; clearInterval(again); offs.forEach((off) => off()); for (const sid of [...calls.keys()]) drop(sid); } };
}
