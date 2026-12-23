// The server half of WebSocket, small enough to read. Anyone may connect, so nothing a stranger sends may crash or fill this machine.
import { createHash } from 'node:crypto';
const END = 0xa, PING = 0x9;

/** Takes over an HTTP upgrade. Returns { send, close, onmessage, onclose }, or null when it is not a WebSocket. */
export function accept(req, socket, head, { most = 8_000_000, first = 20_000 } = {}) {
  const key = req.headers['sec-websocket-key'];
  if (!/^[A-Za-z0-9+/]{22}==$/.test(key ?? '') || req.headers.upgrade?.toLowerCase() !== 'websocket') { socket.on('error', () => {}); socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); return null; }
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
  socket.setNoDelay(true); socket.setTimeout(0);
  let held = head?.length ? head : Buffer.alloc(0), want = 2, parts = [], size = 0, limit = first, over = false, alive = true;
  const frame = (op, data) => {
    const n = data.length, h = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.alloc(10);
    if (n >= 65536) { h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); }
    socket.write(h); if (n) socket.write(data);
  };
  const ws = {
    onmessage: null, onclose: null,
    send(text) { if (over) return; if (socket.writableLength > 256_000_000) return ws.close(1013); frame(1, Buffer.from(text)); }, // someone who does not read is let go
    trust() { limit = most; }, // until a visitor has shown who they are, they may only send little
    close(code = 1000) { if (over) return; over = true; clearInterval(pulse); try { frame(8, Buffer.from([code >> 8, code & 255])); } catch { /* gone */ } socket.end(); setTimeout(() => socket.destroy(), 1000).unref(); ws.onclose?.(); },
  };
  const pulse = setInterval(() => { if (!alive) return ws.close(1001); alive = false; frame(PING, Buffer.alloc(0)); }, 25_000); pulse.unref();
  const stop = () => { if (!over) { over = true; clearInterval(pulse); ws.onclose?.(); } socket.destroy(); }; // also when only their half is closed: a visitor who leaves must leave nothing open here
  function read() {
    while (!over && held.length >= want) {
      const fin = held[0] & 0x80, op = held[0] & 0x0f, masked = held[1] & 0x80; let n = held[1] & 0x7f, at = 2;
      if (!masked || held[0] & 0x70 || (op > 7 && (n > 125 || !fin))) return ws.close(1002);
      if (n === 126) { if (held.length < (want = 4)) return; n = held.readUInt16BE(2); at = 4; }
      else if (n === 127) { if (held.length < (want = 10)) return; const big = held.readBigUInt64BE(2); if (big > BigInt(most)) return ws.close(1009); n = Number(big); at = 10; }
      if (size + n > limit) return ws.close(1009);
      if (held.length < (want = at + 4 + n)) return;
      const mask = held.subarray(at, at + 4), data = Buffer.from(held.subarray(at + 4, at + 4 + n)); for (let i = 0; i < n; i++) data[i] ^= mask[i & 3];
      held = held.subarray(at + 4 + n); want = 2;
      if (op === 8) return ws.close(1000);
      if (op === PING) { if (socket.writableLength < 1_000_000) frame(END, data); continue; } // not for somebody who asks and asks and never reads
      if (op === END) { alive = true; continue; }
      if (op !== 0 && op !== 1) return ws.close(1003);
      if ((op === 0) !== parts.length > 0) return ws.close(1002);
      parts.push(data); size += n;
      if (fin) { const text = Buffer.concat(parts).toString('utf8'); parts = []; size = 0; alive = true; ws.onmessage?.(text); }
      else if (parts.length > 4096) return ws.close(1009);
    }
  }
  let bits = [], have = held.length; // pieces of a large message are joined once, not again at every packet
  socket.on('data', (d) => { if (over) return; bits.push(d); have += d.length; if (have < want) return; held = Buffer.concat([held, ...bits]); bits = []; read(); have = held.length; });
  socket.on('error', stop); socket.on('close', stop); socket.on('end', stop);
  queueMicrotask(() => { read(); have = held.length; });
  return ws;
}
