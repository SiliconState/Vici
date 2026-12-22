// Tells a browser the address it is seen from, which is all two browsers need to find a way to each other. Same port as the rest, over UDP.
import dgram from 'node:dgram'; import net from 'node:net';
const COOKIE = Buffer.from([0x21, 0x12, 0xa4, 0x42]);
export function answer(msg, from) {
  if (msg.length < 20 || msg.length > 600 || msg.readUInt16BE(0) !== 1 || !msg.subarray(4, 8).equals(COOKIE) || msg.readUInt16BE(2) !== msg.length - 20) return null;
  let host = from.address.replace(/%.*$/, ''); if (/^::ffff:\d+\./.test(host)) host = host.slice(7);
  const v4 = net.isIPv4(host), ip = v4 ? Buffer.from(host.split('.').map(Number)) : six(host), mask = Buffer.concat([COOKIE, msg.subarray(8, 20)]), out = Buffer.alloc(20 + 4 + 4 + ip.length);
  out.writeUInt16BE(0x0101, 0); out.writeUInt16BE(out.length - 20, 2); msg.copy(out, 4, 4, 20); out.writeUInt16BE(0x0020, 20); out.writeUInt16BE(4 + ip.length, 22); out[25] = v4 ? 1 : 2; out.writeUInt16BE(from.port ^ 0x2112, 26);
  for (let i = 0; i < ip.length; i++) out[28 + i] = ip[i] ^ mask[i]; return out;
}
function six(text) { const [a, b] = text.split('::'), left = a ? a.split(':') : [], right = b ? b.split(':') : [], all = b === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right], out = Buffer.alloc(16); all.forEach((x, i) => out.writeUInt16BE(parseInt(x, 16), i * 2)); return out; }
/** `taken` is told when another program has the port: browsers then get no help in finding a direct way to each other, and all else works. */
export function stun(port, { host, taken = () => {} } = {}) {
  const s = dgram.createSocket({ type: 'udp6', ipv6Only: false }); s.on('error', (e) => { if (e.syscall === 'bind') taken(e); }); s.on('message', (m, from) => { try { const out = answer(m, from); if (out) s.send(out, from.port, from.address, () => {}); } catch { /* nonsense */ } }); s.bind({ port, address: host }); s.unref(); return s;
}
