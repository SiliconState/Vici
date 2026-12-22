// Lines of its own for a machine at home, straight to somebody in another place. This program cannot make them, but the browser without a
// window can (power.mjs), and it is started when somebody calls. So the end of a line is over there; seen from here it is like any other.

/** What a call needs from the browser's end of the line, one after the other. */
const STEPS = new Set(['createOffer', 'createAnswer', 'setLocalDescription', 'setRemoteDescription', 'addIceCandidate']);

/** In the browser: one end, which does what it is told and says what happens. */
export class End {
  constructor(config, say) {
    this.say = say; const pc = this.pc = new RTCPeerConnection(config);
    pc.onicecandidate = (e) => { if (e.candidate) say({ on: 'found', x: e.candidate.toJSON() }); }; pc.onconnectionstatechange = () => say({ on: 'state', x: pc.connectionState });
    pc.ondatachannel = (e) => { this.wire(e.channel); say({ on: 'channel' }); };
  }
  async run({ b, what, x }) {
    if (what === 'channel') return this.wire(this.pc.createDataChannel(x)); if (what === 'send') return this.send?.(x); if (!STEPS.has(what)) return;
    try { const got = await this.pc[what](...(x ? [x] : [])); this.say({ b, got: got ? { type: got.type, sdp: got.sdp } : null }); } catch (e) { this.say({ b, wrong: String(e?.message ?? e) }); }
  }
  wire(dc) {
    const { say } = this, out = [], size = new TextEncoder(); let timer = null; this.dc = dc; dc.bufferedAmountLowThreshold = 64_000;
    /** Says how much of what was handed over has left, so that not more comes than goes. */
    const gone = () => { let i = out.length, held = 0, n = 0; while (i > 0 && held < dc.bufferedAmount) held += out[--i][1]; for (const [chars] of out.splice(0, i)) n += chars; if (n) say({ on: 'gone', x: n }); if (out.length) timer ??= setTimeout(() => { timer = null; gone(); }, 40); };
    this.send = (text) => { if (dc.readyState !== 'open') return; try { dc.send(text); } catch { return dc.close(); } out.push([text.length, size.encode(text).length]); gone(); };
    dc.onbufferedamountlow = gone; dc.onopen = () => say({ on: 'open' }); dc.onmessage = (e) => say({ on: 'text', x: e.data }); dc.onclose = () => say({ on: 'closed' });
  }
  stop() { this.pc.close(); }
}

/** Here: as much of an RTCPeerConnection as a call uses (links.mjs). */
export const peers = (power) => class {
  constructor(config) { Object.assign(this, { connectionState: 'new', localDescription: null, remoteDescription: null, dc: null, n: 0, waits: new Map() }); this.end = power.far(config, (m) => this.hear(m)); this.end.catch(() => this.lost()); }
  async step(what, x) { const end = await this.end; if (this.over) throw Error('It was closed.'); const b = ++this.n; return new Promise((ok, no) => { this.waits.set(b, { ok, no }); end.say({ b, what, x }); }); }
  createOffer() { return this.step('createOffer'); }
  createAnswer() { return this.step('createAnswer'); }
  async setLocalDescription(d) { await this.step('setLocalDescription', d); this.localDescription = d; }
  async setRemoteDescription(d) { await this.step('setRemoteDescription', { type: d?.type, sdp: d?.sdp }); this.remoteDescription = d; }
  async addIceCandidate(x) { await this.step('addIceCandidate', x); }
  createDataChannel(name) { this.end.then((e) => e.say({ what: 'channel', x: name })).catch(() => {}); return this.channel(); }
  channel() { const { end } = this, dc = this.dc = { readyState: 'connecting', bufferedAmount: 0, bufferedAmountLowThreshold: 0, send(x) { if (dc.readyState !== 'open') throw Error('It is not open.'); dc.bufferedAmount += x.length; end.then((e) => e.say({ what: 'send', x })).catch(() => {}); } }; return dc; }
  hear(m) {
    const { dc } = this; if (this.over) return; if (m.b) { const w = this.waits.get(m.b); this.waits.delete(m.b); return m.wrong ? w?.no(Error(m.wrong)) : w?.ok(m.got); }
    if (m.on === 'found') this.onicecandidate?.({ candidate: m.x }); if (m.on === 'state') { this.connectionState = m.x; this.onconnectionstatechange?.(); } if (m.on === 'channel') this.ondatachannel?.({ channel: this.channel() });
    if (m.on === 'lost') this.lost(); if (!dc) return; if (m.on === 'open') { dc.readyState = 'open'; dc.onopen?.(); } if (m.on === 'text') dc.onmessage?.({ data: m.x }); if (m.on === 'closed') this.shut();
    if (m.on === 'gone') { const was = dc.bufferedAmount; dc.bufferedAmount = Math.max(0, was - m.x); if (was > dc.bufferedAmountLowThreshold && dc.bufferedAmount <= dc.bufferedAmountLowThreshold) dc.onbufferedamountlow?.(); }
  }
  shut() { const { dc } = this; if (dc && dc.readyState !== 'closed') { dc.readyState = 'closed'; dc.onclose?.(); } }
  /** The browser has stopped, or never started. */
  lost() { if (this.over) return; this.connectionState = 'failed'; this.finish(); this.onconnectionstatechange?.(); }
  finish() { this.over = true; for (const w of this.waits.values()) w.no(Error('It was closed.')); this.waits.clear(); this.end.then((e) => e.stop()).catch(() => {}); this.shut(); }
  close() { if (this.over) return; this.connectionState = 'closed'; this.finish(); }
};
