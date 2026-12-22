// Root-only /dev/hvc2 multiplexed network stream transport for Spindle's wasm Linux
// (ADR-002). Carries binary length-prefixed frames over a 3rd virtio-console so the root
// guest proxy (`spindle-proxy`) can open concurrent bidirectional streams either:
//   - Default (no relay): NET_OPEN -> Chrome's fetch gateway (`linux-net.mjs:serveStream`)
//   - WISP relay (`wisp://` / `wisps://`): NET_OPEN_TCP -> `wisp.mjs:WispClient`
//
// Binary frame wire format (little-endian, 8-byte header + payload):
//   [0]    type:      1=OPEN, 2=DATA, 3=HALF_CLOSE, 4=CLOSE, 5=READY, 6=OPEN_TCP, 7=CONFIG
//   [1]    flags:     0 (reserved)
//   [2..4] length:    uint16 LE payload byte count (0..65535)
//   [4..8] stream_id: uint32 LE stream identifier (>= 1; 0 = control)
//   [8..]  payload:   raw bytes (OPEN_TCP: [port:u16le][host:utf8]; CONFIG: [relay_on:u8])
import { dohLookup, serveStream } from '../linux-net.mjs';
import { consoleDevice } from './console.mjs';
import { WispClient } from './wisp.mjs';

export const NET_OPEN = 1;
export const NET_DATA = 2;
export const NET_HALF_CLOSE = 3;
export const NET_CLOSE = 4;
export const NET_READY = 5;
export const NET_OPEN_TCP = 6;
export const NET_CONFIG = 7;
export const NET_HEADER = 8;
/** Maximum payload sent in a single DATA frame (interleaves concurrent streams smoothly). */
export const NET_CHUNK = 32768;
/** Maximum concurrent open streams permitted per machine. */
const MAX_STREAMS = 128;

const utf8Dec = new TextDecoder();

/** Encodes one binary /dev/hvc2 multiplex frame. */
export function encodeNetFrame(type, streamId, payload = null) {
  const body = payload ? (payload instanceof Uint8Array ? payload : new Uint8Array(payload)) : null;
  const len = body ? body.length : 0;
  if (len > 0xffff) throw new RangeError(`net frame payload too large: ${len}`);
  const out = new Uint8Array(NET_HEADER + len);
  out[0] = type;
  out[1] = 0;
  out[2] = len & 0xff;
  out[3] = (len >>> 8) & 0xff;
  const view = new DataView(out.buffer);
  view.setUint32(4, streamId >>> 0, true);
  if (len) out.set(body, NET_HEADER);
  return out;
}

/** Creates the /dev/hvc2 virtio-console and binary stream multiplexer.
 * `allowed()`: returns true only while at least one networked command is running.
 * `lookup`: optional DNS-over-HTTPS resolver override (for tests).
 * `relay`: optional WISP v1 relay URL (`wisp://` or `wisps://`).
 * `onStream`: optional custom HTTP stream handler `(conn, streamId, flags, onClose) => { stop(hard) }`.
 * `onTcpStream`: optional custom TCP stream handler `(host, port, conn, streamId, onClose) => { stop(hard) }`.
 * `onReady`: called when the guest proxy sends NET_READY (stream_id = 0). */
export function netConsole({
  allowed = () => false,
  lookup = dohLookup,
  guardRedirect = null,
  relay = null,
  onStream = null,
  onTcpStream = null,
  onReady = () => {},
} = {}) {
  /** stream_id -> { conn, handle } */
  const streams = new Map();
  let pending = new Uint8Array(0);
  let ready = false;
  let relayUrl = relay ?? null;
  let wisp = relayUrl ? new WispClient(relayUrl) : null;

  const sendFrame = (type, streamId, payload = null) => {
    device.send(encodeNetFrame(type, streamId, payload));
  };

  const sendConfig = () => {
    if (!ready) return;
    sendFrame(NET_CONFIG, 0, new Uint8Array([relayUrl ? 1 : 0]));
  };

  const makeConn = (streamId) => {
    const handlers = { data: [], shutdown: [], close: [] };
    let closed = false;
    const emit = (event, arg) => {
      for (const fn of handlers[event]) fn(arg);
    };
    // A proxy may have restarted and reused this id while its old handler
    // was finishing. Only the current owner can close or write the stream.
    const active = () => !closed && streams.get(streamId)?.conn === conn;
    const conn = {
      send_buffer: {
        get length() {
          return device.pending;
        },
      },
      on(event, fn) {
        handlers[event]?.push(fn);
      },
      write(data) {
        if (!active()) return;
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        for (let at = 0; at < bytes.length; at += NET_CHUNK) {
          sendFrame(NET_DATA, streamId, bytes.subarray(at, Math.min(bytes.length, at + NET_CHUNK)));
        }
      },
      close() {
        if (!active()) return;
        closed = true;
        streams.delete(streamId);
        sendFrame(NET_CLOSE, streamId);
      },
      release() { conn.close(); },
      _emitData(bytes) {
        if (!closed) emit('data', bytes);
      },
      _emitShutdown() {
        if (!closed) emit('shutdown');
      },
      _emitClose() {
        if (!active()) return;
        closed = true;
        streams.delete(streamId);
        emit('close');
      },
    };
    return conn;
  };

  const handleFrame = (type, flags, streamId, payload) => {
    if (type === NET_READY) {
      // The replacement proxy starts its own stream id sequence.
      if (ready) {
        const stale = [...streams.values()];
        streams.clear();
        for (const entry of stale) entry.handle?.stop?.(true);
      }
      ready = true;
      sendConfig();
      onReady();
      return;
    }
    if (type === NET_OPEN || type === NET_OPEN_TCP) {
      if (streamId === 0) return;
      if (streams.has(streamId)) {
        const existing = streams.get(streamId);
        existing.conn.close();
        existing.handle?.stop?.(true);
        return;
      }
      if (!allowed() || streams.size >= MAX_STREAMS) {
        sendFrame(NET_CLOSE, streamId);
        return;
      }
      if (type === NET_OPEN_TCP) {
        if ((!wisp && !onTcpStream) || payload.length < 3) {
          sendFrame(NET_CLOSE, streamId);
          return;
        }
        const port = payload[0] | (payload[1] << 8);
        const host = utf8Dec.decode(payload.subarray(2));
        if (!host || port <= 0 || port > 65535) {
          sendFrame(NET_CLOSE, streamId);
          return;
        }
        const conn = makeConn(streamId);
        const entry = { conn, handle: null };
        streams.set(streamId, entry);
        const onClose = () => { if (streams.get(streamId) === entry) streams.delete(streamId); };
        entry.handle = onTcpStream
          ? onTcpStream(host, port, conn, streamId, onClose)
          : wisp.openTcp(host, port, conn, onClose);
        return;
      }
      const conn = makeConn(streamId);
      const entry = { conn, handle: null };
      streams.set(streamId, entry);
      const onClose = () => { if (streams.get(streamId) === entry) streams.delete(streamId); };
      entry.handle = onStream
        ? onStream(conn, streamId, flags, onClose)
        : serveStream(conn, { scheme: null, onClose, lookup, guardRedirect });
      return;
    }
    const entry = streams.get(streamId);
    if (!entry) return;
    if (type === NET_DATA) {
      if (payload.length) entry.conn._emitData(payload);
    } else if (type === NET_HALF_CLOSE) {
      entry.conn._emitShutdown();
    } else if (type === NET_CLOSE) {
      entry.conn._emitClose();
    }
  };

  const feed = (chunk) => {
    if (!chunk.length) return;
    let buf;
    if (pending.length) {
      buf = new Uint8Array(pending.length + chunk.length);
      buf.set(pending, 0);
      buf.set(chunk, pending.length);
    } else {
      buf = chunk;
    }
    let at = 0;
    while (buf.length - at >= NET_HEADER) {
      const type = buf[at];
      const flags = buf[at + 1];
      const len = buf[at + 2] | (buf[at + 3] << 8);
      if (buf.length - at < NET_HEADER + len) break;
      const view = new DataView(buf.buffer, buf.byteOffset + at, NET_HEADER);
      const streamId = view.getUint32(4, true);
      const payload = len ? buf.slice(at + NET_HEADER, at + NET_HEADER + len) : new Uint8Array(0);
      at += NET_HEADER + len;
      handleFrame(type, flags, streamId, payload);
    }
    pending = at < buf.length ? buf.slice(at) : new Uint8Array(0);
  };

  const device = consoleDevice({ output: feed });

  return {
    device,
    get ready() {
      return ready;
    },
    get activeStreams() {
      return streams.size;
    },
    setRelay(url) {
      const next = url ?? null;
      if (next === relayUrl) {
        sendConfig();
        return;
      }
      if (wisp) { wisp.closeAll(); wisp = null; }
      relayUrl = next;
      if (relayUrl) wisp = new WispClient(relayUrl);
      sendConfig();
    },
    /** Closes all open streams (e.g. when the last networked command finishes or the machine ends). */
    closeAll({ hard = false } = {}) {
      for (const entry of [...streams.values()]) {
        if (entry.handle?.stop) entry.handle.stop(hard);
        else entry.conn.close();
      }
      streams.clear();
      if (hard && wisp) wisp.closeAll();
    },
  };
}
