// Minimal WISP v1 WebSocket client for Spindle's Wasm Linux (ADR-002 Option A).
// Multiplexes raw guest TCP streams (opened via /dev/hvc2 NET_OPEN_TCP from HTTP CONNECT
// or SOCKS5h in spindle-proxy) over a single WebSocket to a user-configured WISP server
// (`wisp://` or `wisps://`, e.g. wisp-js or epoxy-server).
//
// WISP v1 wire format (5-byte little-endian header + payload):
//   [0]    type:      0x01=CONNECT, 0x02=DATA, 0x03=CONTINUE, 0x04=CLOSE
//   [1..5] stream_id: uint32 LE (0 = control)
//   CONNECT payload:  [0x01 (TCP), dst_port: uint16 LE, dst_host: UTF-8]
//   CONTINUE payload: [buffer_remaining: uint32 LE]
//   CLOSE payload:    [reason: uint8]

const WISP_CONNECT = 0x01;
const WISP_DATA = 0x02;
const WISP_CONTINUE = 0x03;
const WISP_CLOSE = 0x04;
const WISP_TCP = 0x01;
const WISP_HEADER = 5;
// A WebSocket open is NOT a WISP handshake. Wait for stream 0 so the
// first burst respects even tiny windows. CONTINUE is absolute, not additive.
const MAX_BUFFERED = 512 * 1024;
const MAX_PENDING = 16 * 1024 * 1024;
const MAX_RETRIES = 3;
const MAX_QUEUED_CHUNKS = 2048;

const utf8 = new TextEncoder();

function encodeWisp(type, streamId, payload = null) {
  const len = payload ? payload.length : 0;
  const out = new Uint8Array(WISP_HEADER + len);
  out[0] = type;
  new DataView(out.buffer).setUint32(1, streamId >>> 0, true);
  if (len) out.set(payload, WISP_HEADER);
  return out;
}

function encodeConnect(streamId, host, port) {
  const hbytes = utf8.encode(host);
  const body = new Uint8Array(3 + hbytes.length);
  body[0] = WISP_TCP;
  body[1] = port & 0xff;
  body[2] = (port >>> 8) & 0xff;
  body.set(hbytes, 3);
  return encodeWisp(WISP_CONNECT, streamId, body);
}

export class WispClient {
  constructor(url, { WebSocketImpl = globalThis.WebSocket } = {}) {
    this.url = String(url).replace(/^wisp:/i, 'ws:').replace(/^wisps:/i, 'wss:');
    this.WebSocketImpl = WebSocketImpl;
    this.ws = null;
    this.ready = false;
    this.nextId = 1;
    this.streams = new Map();
    this.queued = 0;
    this.retry = 0;
    this.connectTimer = this.handshake = this.drainTimer = null;
  }

  // Reconnect on demand, never while idle, airgapped or after a relay switch.
  // Only unopened streams can retry. Replaying a CONNECT or DATA after a
  // disconnect could duplicate a non-idempotent request.
  _drop(ws) {
    if (this.ws !== ws) return;
    this.ws = null;
    this.ready = false;
    clearTimeout(this.handshake);
    clearTimeout(this.drainTimer);
    this.drainTimer = null;
    try { ws.close(); } catch {}
    this.retry = Math.min(this.retry + 1, MAX_RETRIES + 1);
    for (const s of [...this.streams.values()]) {
      if (s.connected || this.retry > MAX_RETRIES) this._finish(s, false);
    }
    if (this.streams.size) this._ensureSocket();
  }

  _ensureSocket() {
    if (this.ws && this.ws.readyState >= 2) return this._drop(this.ws);
    if (this.ws || this.connectTimer || !this.streams.size) return;
    if (!this.retry) return this._connect();
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      if (this.streams.size) this._connect();
    }, Math.min(1000, 100 * 2 ** (this.retry - 1)));
  }

  _connect() {
    let ws;
    try {
      ws = new this.WebSocketImpl(this.url);
    } catch {
      for (const s of [...this.streams.values()]) this._finish(s, false);
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.handshake = setTimeout(() => this._drop(ws), 5000);
    ws.onerror = ws.onclose = () => this._drop(ws);
    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      const raw = event.data instanceof ArrayBuffer
        ? new Uint8Array(event.data)
        : ArrayBuffer.isView(event.data)
          ? new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength)
          : null;
      if (!raw || raw.length < WISP_HEADER) return;
      const type = raw[0];
      const sid = new DataView(raw.buffer, raw.byteOffset, WISP_HEADER).getUint32(1, true);
      const payload = raw.subarray(WISP_HEADER);
      if (type === WISP_CONTINUE && payload.length >= 4) {
        const rem = new DataView(payload.buffer, payload.byteOffset, 4).getUint32(0, true);
        if (sid === 0) {
          if (this.ready) return;
          clearTimeout(this.handshake);
          this.ready = true;
          this.retry = 0;
          this.initialBuffer = rem;
          for (const s of this.streams.values()) this._sendConnect(s);
        } else {
          const s = this.streams.get(sid);
          if (s?.connected) {
            s.credits = rem;
            this._drain(s);
          }
        }
      } else if (type === WISP_DATA) {
        const s = this.streams.get(sid);
        if (!s?.connected || !payload.length) return;
        if ((s.conn.send_buffer?.length ?? 0) + payload.length > MAX_PENDING) this._finish(s, true);
        else s.conn.write(payload);
      } else if (type === WISP_CLOSE) {
        if (sid === 0) return this._drop(ws);
        const s = this.streams.get(sid);
        if (s?.connected) this._finish(s, false);
      }
    };
  }

  _sendConnect(s) {
    if (s.connected || s.closed || !this.ws || this.ws.readyState !== 1) return;
    s.connected = true;
    s.credits = this.initialBuffer;
    try {
      this.ws.send(encodeConnect(s.sid, s.host, s.port));
    } catch {
      this._finish(s, false);
      return;
    }
    this._drain(s);
  }

  _drain(s) {
    if (!s.connected || s.closed || !this.ws || this.ws.readyState !== 1) return;
    while (s.queue.length > 0 && s.credits > 0) {
      if (this.ws.bufferedAmount > MAX_BUFFERED) {
        // Browser WebSockets have no drain event. Share a single timer across streams.
        this.drainTimer ??= setTimeout(() => {
          this.drainTimer = null;
          for (const stream of this.streams.values()) this._drain(stream);
        }, 10);
        break;
      }
      const chunk = s.queue.shift();
      this.queued -= chunk.byteLength;
      s.credits--;
      try {
        this.ws.send(encodeWisp(WISP_DATA, s.sid, chunk));
      } catch {
        this._finish(s, false);
        return;
      }
    }
  }

  _finish(s, notifyWisp) {
    if (s.closed) return;
    s.closed = true;
    for (const chunk of s.queue) this.queued -= chunk.byteLength;
    s.queue.length = 0;
    this.streams.delete(s.sid);
    if (!this.streams.size) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
      if (this.ws && !this.ready) this._drop(this.ws);
    }
    if (notifyWisp && s.connected && this.ws && this.ws.readyState === 1) {
      try {
        this.ws.send(encodeWisp(WISP_CLOSE, s.sid, new Uint8Array([0x02])));
      } catch {}
    }
    try { s.conn.close(); } catch {}
    try { s.onClose(); } catch {}
  }

  openTcp(host, port, conn, onClose = () => {}) {
    let sid = this.nextId++;
    if (this.nextId > 0x7fffffff) this.nextId = 1;
    while (this.streams.has(sid)) sid = (sid % 0x7fffffff) + 1;

    const s = { sid, host, port, conn, onClose, credits: 0, queue: [], closed: false, connected: false };
    this.streams.set(sid, s);

    conn.on('data', (chunk) => {
      if (s.closed) return;
      if (s.queue.length >= MAX_QUEUED_CHUNKS || this.queued + chunk.byteLength > MAX_PENDING) {
        this._finish(s, true);
        return;
      }
      this.queued += chunk.byteLength;
      s.queue.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
      this._drain(s);
    });
    conn.on('close', () => this._finish(s, true));
    // WISP v1 has no half-close frame; keep stream open for server reply until full close.

    this._ensureSocket();
    if (this.ready) this._sendConnect(s);

    return {
      stop: () => this._finish(s, true),
    };
  }

  closeAll() {
    for (const s of [...this.streams.values()]) this._finish(s, true);
    clearTimeout(this.connectTimer);
    clearTimeout(this.handshake);
    clearTimeout(this.drainTimer);
    this.connectTimer = this.drainTimer = null;
    this.retry = 0;
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      this.ready = false;
      try { ws.close(); } catch {}
    }
  }
}
