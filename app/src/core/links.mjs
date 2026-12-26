// The ways two copies find each other. Each is a link: something messages go through. The space does not care which.
import { sign } from './crypto.mjs';
import { b64, toBytes, unb64 } from './bytes.mjs'; import { pause as breath } from './packs.mjs'; import { minded } from './socket.mjs';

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
 * and introduces people. `urls` are its addresses, nearest first (ws:// or wss://). They are tried together, the nearest a little ahead, because
 * one that cannot be reached from here may say so only after minutes, or never. Whichever speaks first is used, if it is the one that is
 * `meant`: at the same address in another home there may be another machine. */
export function holder(space, urls, { Socket = globalThis.WebSocket, wait = 400, ahead = 300, limit = 6000, still = 20_000, meant = () => true } = {}) {
  const list = [urls].flat(), first = limit; let over = false, final = false, pause = wait, timer = null, told = '', reread = false, rest = 0;
  let now = { ws: null, log: null, taking: false, unsaved: 0, tries: new Set() }; // what belongs to the connection in use, and to no other
  const out = (c, m) => { if (c.ws?.readyState === 1) c.ws.send(JSON.stringify(m)); };
  const link = { kind: 'holder', url: list[0], state: 'connecting', saved: false, name: null,
    send(m) { if (link.state === 'open' && m.say) out(now, { say: m.say, sid: m.sid, n: m.n, ...(m.to && { to: m.to }) }); },
    pass(m) { if (link.state === 'open') out(now, m); }, // parts of files, and what is said about them
    changes(list) { if (now.taking && now.ws?.readyState === 1) put(now, list); },
    /** It was taken out: it still hears that, and then nobody comes back. */
    last() { final = true; clearTimeout(timer); timer = setTimeout(() => link.close(), 5000); timer.unref?.(); if (link.state !== 'open') link.close(); },
    close() { over = true; clearTimeout(timer); clearInterval(pulse); for (const w of on) globalThis.removeEventListener?.(w, wake); hangUp(now); now.ws?.close(); space.detach(link); } };
  const show = (state) => { link.state = state; link.saved = state === 'open' && now.unsaved === 0; const is = state + link.saved; if (is !== told) { told = is; space.other(); space.tell('links'); } };
  const put = (c, list) => {
    let part = [], size = 0; const go = () => { if (part.length) { c.unsaved++; out(c, { put: part }); part = []; size = 0; } };
    for (const s of list) { part.push(s); if ((size += s.length) > 1_000_000) go(); }
    go(); if (link.state === 'open') show('open');
  };
  async function hear(c, m) {
    const old = () => c !== now; // the connection was replaced while we were busy: what is still said on it counts for nothing
    /** Shows that we have the key of the day. Who we are is none of its business: it hears the key of this session, and no more. */
    const knock = async (door = space.door) => {
      const text = toBytes(`${c.nonce}|${space.address}|${door.pub}|${space.mask.pub}|${space.sid}`), began = final || space.outside ? null : space.history.began ?? space.link.hints.began, a = b64(await sign(door.seed, text)), mine = b64(await sign(unb64(space.mask.seed), text));
      if (!old()) out(c, { open: { room: space.address, me: space.mask.pub, sid: space.sid, door: door.pub, ...(began && { first: [String(began.root), String(began.door)] }), had: space.cursors }, door: a, mine });
    };
    // It sends a fresh number and we sign it, so nothing overheard can be used again. When the lock was changed it asks once more.
    if (m.hello) { space.files?.lost(link); link.name = m.hello.name ?? null; link.machine = typeof m.hello.id === 'string' ? m.hello.id : null; c.nonce = m.hello.nonce; c.taking = false; c.unsaved = 1; c.cards = 0; if (link.state === 'open') show('open'); await knock(); }
    if (m.hall) { // our key is an old one: among these is the new one, if we are to have it
      await space.receive(m.hall, link); if (!m.end || old()) return; const door = await space.history.doorFor(m.door); space.shut = !door; if (door) return knock(door);
      link.no = space.why ?? 'The lock was changed. Someone who is in has to be there to let this computer in.'; space.tell('links'); if (space.people.has(space.me.pub) && !space.member) rest = 60_000; return c.ws.close();
    }
    if (m.behind) { // it missed a change of the lock: the cards of the admins tell it which door counts
      const first = c.cards === 1 && (await space.history.doorFor(space.history.began?.door)); if (first) { c.cards++; return knock(first); } // two changed it at once, and it took the other: every machine knows the first door, and says there what came after
      if (c.cards++) { link.no = 'This machine does not know this lock. Whoever started the canvas can put that right by opening it.'; space.tell('links'); space.stuck(); rest = 3000; return c.ws.close(); }
      let part = [], size = 0; const go = () => { if (part.length) out(c, { cards: part }); part = []; size = 0; }, all = await space.history.cards(); if (old()) return; for (const x of all) { const n = JSON.stringify(x).length; if (size + n > 15_000) go(); part.push(x); size += n; } go(); return knock();
    }
    if (m.log) { c.log = m.log; link.no = null; }
    if (m.s) { await space.receive(m.s, link); if (Number.isSafeInteger(m.n) && !space.unsaved.length) await space.setCursor(c.log, m.n); }
    if (m.end) { // it has told us everything; now it gets what only we have, which also refills a machine that lost its disk
      const known = new Set(m.end.have), mine = [], all = [...space.history.log.values()]; let shared = await space.useless(known); c.unsaved = 0; c.taking = true; // whatever is written from here on goes straight out
      let n = 0; for (const e of all) { if (known.has(await space.mark(e))) shared++; else mine.push(e.s); if (++n % 500 === 0) await breath(); }
      if (old()) return;
      if (shared < known.size && !reread) { reread = true; await space.setCursor(c.log, 0); return c.ws.close(); } // it has something we lost: start from its beginning, once
      if (shared === known.size) reread = false;
      pause = wait; link.opened = true; if (mine.length) put(c, mine); show('open');
      space.here(true); space.tell('ready', link);
    }
    if (m.ok) { if (!space.unsaved.length) await space.setCursor(c.log, m.ok); c.unsaved = Math.max(0, c.unsaved - 1); if (!old() && link.state === 'open') show('open'); }
    if (m.say) space.hear(m, link);
    if (m.file || m.stocked || m.kept || m.full) space.files?.hear(m, link);
    if (typeof m.out === 'string') space.dropped(m.out);
    if (m.no) { link.no = m.no; space.tell('links'); }
  }
  const go = () => {
    if (over) return;
    const c = now = { ws: null, log: null, taking: false, unsaved: 0, tries: new Set(), heard: Date.now() }; show('connecting'); link.url = list[0]; let i = 0;
    const dial = () => {
      clearTimeout(c.next); if (c !== now || c.ws || i >= list.length) return; const url = list[i++]; let ws; try { ws = minded(new Socket(url)); } catch { return failed(null); } // this page may not reach that one at all
      c.tries.add(ws); let line = Promise.resolve(); // messages are dealt with in the order they came
      ws.onmessage = (e) => { c.heard = Date.now(); if (!c.ws && c === now) { if (!known(e.data)) { ws.onmessage = ws.onclose = null; ws.close(); rest = 60_000; return failed(ws); } rest = 0; c.ws = ws; c.tries.delete(ws); hangUp(c); link.url = url; limit = first; } line = line.then(() => (c === now && c.ws === ws ? hear(c, JSON.parse(e.data)) : null)).catch(() => {}); };
      ws.onclose = () => { if (ws === c.ws) { if (c === now) again(); } else failed(ws); }; if (i < list.length) c.next = setTimeout(dial, ahead);
    };
    const known = (text) => { try { const { hello } = JSON.parse(text); return typeof hello?.id !== 'string' || meant(hello.id); } catch { return true; } };
    const failed = (ws) => { c.tries.delete(ws); if (c !== now || c.ws) return; if (i < list.length) return dial(); if (!c.tries.size) again(); };
    c.late = setTimeout(() => { if (c === now && !c.ws) { limit = Math.min(limit * 1.5, 20_000); again(); } }, limit); c.late.unref?.(); dial();
  };
  /** Ends the calls nobody answered. */
  const hangUp = (c) => { clearTimeout(c.next); clearTimeout(c.late); for (const ws of c.tries) { ws.onmessage = ws.onclose = null; try { ws.close(); } catch { /* never began */ } } c.tries.clear(); };
  /** A line can die without a word: the computer slept, or is on another network now. So after a silence we ask whether anyone is there. */
  const sure = (ms) => { const c = now; if (!c.ws || c.asked || over) return; c.asked = true; const was = c.heard; (link.answers ??= []).push({ h: null, ok() {} }); out(c, { stock: [] }); /* asks for nothing, and is always answered */ const t = setTimeout(() => { c.asked = false; if (c !== now || c.heard !== was || link.state === 'away') return; c.ws.onclose = null; try { c.ws.close(); } catch { /* gone */ } again(); }, ms); t.unref?.(); };
  const pulse = setInterval(() => { if (Date.now() - now.heard > still) sure(Math.min(8000, still)); }, still / 2); pulse.unref?.();
  const again = () => { if (over) return; hangUp(now); if (final) return link.close(); show('away'); clearTimeout(timer); timer = setTimeout(go, rest || pause * (0.7 + Math.random() * 0.6)); rest = 0; pause = Math.min(pause * 1.7, 8000); };
  const wake = () => { if (over) return; if (link.state === 'away') { pause = wait; clearTimeout(timer); go(); } else if (Date.now() - now.heard > still / 4) sure(3000); }, on = ['online', 'focus', 'pageshow']; for (const w of on) globalThis.addEventListener?.(w, wake); // someone is back: no more waiting
  space.attach(link); go();
  return link;
}

/** More lines than this one copy does not hold: beyond that, others pass on what is said (mesh.mjs). */
const MOST = 24;
/** Straight from computer to computer. Introduced through whatever link already works; after that it needs none of them. */
/** `stun` says which servers can tell this browser the address it is seen from; asked anew for every call, since a machine may have been added meanwhile. */
export function direct(space, { stun = () => [], relay, Peer = globalThis.RTCPeerConnection } = {}) {
  if (!Peer) return { close() {}, again() {}, busy: () => false, count: () => 0, calls: new Map() };
  const calls = new Map(), offs = [], tries = new Map(), strays = new Map(), knocks = new Set(); let over = false;
  /** Ends one line and whatever hangs on it, also when another has taken its place meanwhile: a link nobody owns would swallow what is sent to it. */
  const end = (sid, c, tried = false) => { if (calls.get(sid) === c) calls.delete(sid); clearTimeout(c.limit); if (c.over) return; c.over = true; if (c.link) { space.detach(c.link); c.link = null; tries.delete(sid); } else if (tried && !c.pc.remoteDescription) space.say('call', { no: c.no, end: true }, sid).catch(() => {}); /* no answer came: perhaps it was lost on the way */ else if (tried) { space.blocked = true; space.tell('links'); } /* both have answered, and still nothing gets through */ try { c.pc.close(); } catch { /* already */ } if (c.first || space.sid < sid) later(sid); };
  /** Tried again soon, and then less and less often: between some routers no line comes about, however often one calls. */
  const later = (sid) => { if (over || calls.has(sid)) return; const t = tries.get(sid) ?? { n: 0, clock: null }; tries.set(sid, t); clearTimeout(t.clock); t.at = Date.now() + 1000 * Math.min(600, 4 ** t.n++); t.clock = setTimeout(() => { if (space.sessions.has(sid)) meet(sid); else if (space.guests.has(sid)) { if (!calls.has(sid)) call(sid, true); } else tries.delete(sid); }, t.at - Date.now() + 5); t.clock.unref?.(); };
  const drop = (sid) => { const c = calls.get(sid); if (c) end(sid, c); };
  /** Each call has a number. Its parts may take different ways, so one can come before the call it belongs to, or long after it was given up. */
  function call(sid, first, no = Math.random().toString(36).slice(2, 12)) {
    drop(sid);
    const urls = stun(), iceServers = urls.length ? [{ urls }] : [], turn = relay?.();
    let pc;
    if (turn) {
      try {
        if (turn.server) pc = new Peer(turn.only ? { iceServers: [turn.server], iceTransportPolicy: 'relay' } : { iceServers: [...iceServers, turn.server] });
      } catch { /* An obsolete optional setting must not prevent a direct call. */ }
      if (!pc && turn.only) { space.blocked = true; space.tell('links'); return null; }
    }
    pc ??= new Peer({ iceServers });
    const c = { pc, no, early: strays.get(sid + no) ?? [], link: null, first, at: Date.now() }; c.found = c.early.length > 0; strays.delete(sid + no); calls.set(sid, c);
    const wait = (ms) => { clearTimeout(c.limit); if (!c.over && !c.link) c.limit = setTimeout(() => end(sid, c, true), ms); }; c.heard = () => wait(20_000); wait(25_000);
    /** A meeting place passes each word on to ten of those who are there, and forgets it. Where there are more, a part of a call made there may never arrive: the answer, or where the other one can be found, all of it or only the part that counts. Nobody waits for that once there is another way to them: they are called anew by that one. */
    const missed = () => { if (over || c.over || c.link) return; if (!space.way(sid) || (pc.remoteDescription && c.found && Date.now() - c.at < 8000)) return void setTimeout(missed, 1000).unref?.(); space.say('call', { no, end: true }, sid).catch(() => {}); drop(sid); tries.delete(sid); meet(sid); }; if (!space.way(sid)) setTimeout(missed, 2500).unref?.();
    const wire = (dc) => {
      dc.bufferedAmountLowThreshold = 200_000; const queue = [], slow = []; // parts of files wait until everything else has gone
      const flush = () => { while ((queue.length || slow.length) && dc.readyState === 'open' && dc.bufferedAmount < (queue.length ? 4_000_000 : 500_000)) dc.send(queue.length ? queue.shift() : slow.shift()); };
      const send = (m) => { // a data channel takes small messages only, so a large one goes in numbered parts
        const text = JSON.stringify(m), line = m.file ? slow : queue; if (text.length <= 60_000) line.push(text); else { const id = Math.random().toString(36).slice(2), of = Math.ceil(text.length / 60_000); for (let i = 0; i < of; i++) line.push(JSON.stringify({ part: [id, i, of, text.slice(i * 60_000, (i + 1) * 60_000)] })); }
        flush();
      };
      const parts = new Map(); dc.onbufferedamountlow = flush;
      dc.onopen = () => { if (calls.get(sid) !== c) return end(sid, c); /* given up while it was opening */ clearTimeout(c.limit); space.blocked = false; c.link = { kind: 'direct', peer: sid, send, pass: send, changes: (list) => send({ has: list }), close: () => end(sid, c) }; space.attach(c.link); space.hello(c.link); };
      dc.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (Array.isArray(m?.part)) { const [id, i, of, text] = m.part; if (!(of > 0 && of < 500 && i >= 0 && i < of)) return; if (parts.size > 20) parts.clear(); if (!parts.has(id)) parts.set(id, []); const p = parts.get(id); p[i] = text; if (Object.keys(p).length < of) return; parts.delete(id); try { m = JSON.parse(p.join('')); } catch { return; } }
        if (c.link) space.arrive(c.link, m);
      };
      dc.onclose = () => end(sid, c);
    };
    const found = []; let soon = null; pc.onicecandidate = (e) => { if (!e.candidate) return; found.push(e.candidate.toJSON?.() ?? e.candidate); soon ??= setTimeout(() => { soon = null; if (calls.get(sid) === c) space.say('call', { no, c: found.splice(0) }, sid).catch(() => {}); }, 60); }; // several come at once
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) end(sid, c, pc.connectionState === 'failed'); };
    if (first) { wire(pc.createDataChannel('space')); pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => space.say('call', { no, d: pc.localDescription.toJSON?.() ?? { type: pc.localDescription.type, sdp: pc.localDescription.sdp } }, sid)).then(() => { if (!pc.remoteDescription) wait(12_000); /* a machine at home may have to start its browser first */ }).catch(() => end(sid, c)); }
    else pc.ondatachannel = (e) => wire(e.channel);
    return c;
  }
  let line = Promise.resolve(); // one handshake step at a time, in order
  offs.push(space.on('say:call', (d, { sid }) => { line = line.then(async () => {
    if (over) return; let c = calls.get(sid); // closed while this waited its turn
    if (typeof d?.no !== 'string' || d.no.length > 20) return; if (d.end === true) { if (c?.no === d.no && !c.link) end(sid, c); return; } if (d.d?.type === 'offer') { if (c?.first && space.sid < sid) return; /* both called, because one was still knocking a moment ago: then the one whose name sorts first is the caller */ c = call(sid, false, d.no); }
    if (c?.no !== d.no) { if (d.c) { if (strays.size > 50) strays.clear(); strays.set(sid + d.no, [...(strays.get(sid + d.no) ?? []), d.c].flat().slice(0, 40)); } return; }
    if (d.d) {
      await c.pc.setRemoteDescription(d.d); if (!c.link) c.heard();
      for (const x of c.early.splice(0)) await c.pc.addIceCandidate(x).catch(() => {});
      if (d.d.type === 'offer') { await c.pc.setLocalDescription(await c.pc.createAnswer()); await space.say('call', { no: d.no, d: { type: c.pc.localDescription.type, sdp: c.pc.localDescription.sdp } }, sid); }
    } else if (d.c) for (const x of [d.c].flat().slice(0, 40)) { c.found = true; if (c.pc.remoteDescription) await c.pc.addIceCandidate(x).catch(() => {}); else if (c.early.length < 100) c.early.push(x); }
  }).catch(() => {}); }));
  /** Of two that meet, the one whose name sorts first calls. Tabs of one browser need no call. A program at home (`far`) goes to some trouble
   * for a line, so it has one only with those who still do not hear it otherwise after a moment. */
  const meet = (sid) => { const s = space.sessions.get(sid); if (over || !s || s.kind === 'tab' || space.sid > sid || calls.has(sid) || calls.size >= MOST || tries.get(sid)?.at > Date.now() || s.offers?.direct === false || space.offers?.direct === false) return; if (s.offers?.direct === 'far' || space.offers?.direct === 'far') { const wait = s.met + 2500 - performance.now(); if (space.near(sid)) return; if (wait > 0) { setTimeout(meet, wait + 50, sid).unref?.(); return; } } call(sid, true); };
  const guest = (sid) => { if (over || space.offers?.direct === false) return; knocks.add(sid); setTimeout(() => { knocks.delete(sid); if (!over && !calls.has(sid)) call(sid, true); }, Math.random() * 300); }; // somebody who has only a link is always called, and never calls
  /** Somebody turned up, perhaps by another way than the one by which they were called in vain. Who does not call again waits for the answer. */
  const met = (sid) => { const c = calls.get(sid); if (space.sid < sid && c?.first && !c.link && !c.pc.remoteDescription && Date.now() - c.at > 500) { drop(sid); tries.delete(sid); } meet(sid); };
  offs.push(space.on('met', met), space.on('left', (sid) => { drop(sid); clearTimeout(tries.get(sid)?.clock); tries.delete(sid); }), space.on('knock', guest));
  const all = () => { for (const sid of space.sessions.keys()) meet(sid); }, again = setInterval(all, 30_000), back = () => { for (const t of tries.values()) { t.n = 0; t.at = 0; } all(); }; again.unref?.();
  globalThis.addEventListener?.('online', back); offs.push(() => globalThis.removeEventListener?.('online', back)); // on another network it may work
  all(); return { again: all, busy: () => knocks.size > 0 || [...calls.values()].some((c) => !c.link), count: () => [...calls.values()].filter((c) => c.link).length, calls, close() { over = true; clearInterval(again); for (const t of tries.values()) clearTimeout(t.clock); offs.forEach((off) => off()); for (const sid of [...calls.keys()]) drop(sid); } };
}
