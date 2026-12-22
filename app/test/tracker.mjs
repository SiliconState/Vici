// A meeting place of our own for the tests: what a WebTorrent tracker does with an announcement, and a note of all it gets to see.
// `strict`: like some of them, it passes an answer on only for an offer it remembers, and once. `loses`: this part of what is said goes nowhere.
import http from 'node:http'; import { accept } from '../src/home/ws.mjs'; import { stun } from '../src/home/stun.mjs';
export async function tracker({ port = 0, host = '127.0.0.1', strict = false, mirror = false, interval = 120, loses = 0 } = {}) {
  const rooms = new Map(), saw = [], live = new Set(), server = http.createServer((q, r) => r.end('ok')); let n = 0;
  server.on('upgrade', (q, socket, head) => {
    const ws = accept(q, socket, head, { most: 70_000, first: 70_000 }); if (!ws) return; live.add(ws); const mine = new Map(); // a frame over 64 KB is more than real ones take
    ws.onmessage = (text) => {
      saw.push(text); n++; let m; try { m = JSON.parse(text); } catch { return ws.close(); } if (m.action !== 'announce' || typeof m.info_hash !== 'string' || m.info_hash.length !== 20 || typeof m.peer_id !== 'string' || m.peer_id.length !== 20) return ws.send(JSON.stringify({ action: 'announce', 'failure reason': 'invalid' }));
      const room = rooms.get(m.info_hash) ?? new Map(); rooms.set(m.info_hash, room); mine.set(m.info_hash, m.peer_id);
      if (m.event === 'stopped') { room.delete(m.peer_id); return; } const me = room.get(m.peer_id) ?? { ws, offers: new Set() }; me.ws = ws; room.set(m.peer_id, me);
      if (m.answer) { const to = room.get(m.to_peer_id); if (!to || (strict && !to.offers.delete(m.offer_id))) return ws.send(JSON.stringify({ action: 'announce', info_hash: m.info_hash, 'failure reason': 'Could not find the offer corresponding to your answer.' })); return Math.random() < loses ? null : to.ws.send(JSON.stringify({ action: 'announce', info_hash: m.info_hash, peer_id: m.peer_id, offer_id: m.offer_id, answer: m.answer })); }
      ws.send(JSON.stringify({ action: 'announce', info_hash: m.info_hash, interval, complete: 0, incomplete: room.size }));
      const others = [...room].filter(([id]) => id !== m.peer_id).sort(() => Math.random() - 0.5).slice(0, Math.min(m.numwant ?? 10, m.offers?.length ?? 0, 10));
      others.forEach(([, o], i) => { me.offers.add(m.offers[i].offer_id); if (Math.random() >= loses) o.ws.send(JSON.stringify({ action: 'announce', info_hash: m.info_hash, peer_id: m.peer_id, offer_id: m.offers[i].offer_id, offer: m.offers[i].offer })); });
    };
    ws.onclose = () => { live.delete(ws); for (const [r, id] of mine) if (rooms.get(r)?.get(id)?.ws === ws) rooms.get(r).delete(id); };
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, host, ok); }); const at = server.address().port, s = mirror ? stun(at) : null;
  return { url: `ws://${host === '0.0.0.0' ? '127.0.0.1' : host}:${at}`, port: at, saw, rooms, there: () => [...rooms.values()].reduce((a, r) => a + r.size, 0), count: () => n, stop: async () => { for (const w of live) w.close(); s?.close(); server.closeAllConnections(); await new Promise((ok) => server.close(ok)); } };
}

/** Lines between copies without a browser: as much of an RTCPeerConnection as links.mjs uses. may(a, b): whether two get through to each other. */
export function lines(may = () => true, ms = 4) {
  const all = new Map(); let n = 0, open = 0; const later = (run) => setTimeout(run, ms * (0.5 + Math.random()));
  const Of = (who) => class {
    constructor() { this.id = `${who}/${++n}`; this.who = who; this.connectionState = 'new'; this.found = 0; all.set(this.id, this); }
    createDataChannel() { return (this.dc = channel(this)); }
    async createOffer() { return { type: 'offer', sdp: this.id }; } async createAnswer() { return { type: 'answer', sdp: this.id }; }
    async setLocalDescription(d) { this.localDescription = d; for (let i = 0; i < 3; i++) setTimeout(() => this.onicecandidate?.({ candidate: { candidate: `${this.id}#${i}` } }), i * 3); this.meet(); }
    async setRemoteDescription(d) { this.remoteDescription = d; this.other = all.get(d.sdp); this.meet(); }
    async addIceCandidate(x) { if (typeof x?.candidate !== 'string') throw Error('not one'); this.found++; this.meet(); }
    meet() {
      const o = this.other; if (this.up || !o || o.other !== this || !this.found || !o.found || !may(who, o.who)) return; this.up = o.up = true; open++;
      later(() => { if (this.over || o.over) return; for (const x of [this, o]) { x.connectionState = 'connected'; x.onconnectionstatechange?.(); if (!x.dc) { x.dc = channel(x); x.ondatachannel?.({ channel: x.dc }); } } this.dc.to = o.dc; o.dc.to = this.dc; for (const x of [this, o]) { x.dc.readyState = 'open'; x.dc.onopen?.(); } });
    }
    close() { if (this.over) return; this.over = true; this.connectionState = 'closed'; const end = (x) => { if (x?.dc && x.dc.readyState !== 'closed') { x.dc.readyState = 'closed'; x.dc.onclose?.(); } }; end(this); later(() => end(this.other)); }
  };
  const channel = () => { let line = Promise.resolve(); const dc = { readyState: 'connecting', bufferedAmount: 0, to: null, send(t) { if (dc.readyState !== 'open') throw Error('not open'); dc.said = (dc.said ?? 0) + t.length; line = line.then(() => new Promise((ok) => later(() => { if (dc.to?.readyState === 'open') dc.to.onmessage?.({ data: t }); ok(); }))); } }; return dc; };
  return { Of, open: () => open };
}
