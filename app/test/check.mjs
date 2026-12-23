// A tiny test runner: each check says what must be true, in words.
import dgram from 'node:dgram'; import net from 'node:net';
let bad = 0, good = 0;
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(1)); // so that a run that is broken off tidies up after itself, too
export async function check(what, run, most = 15_000) {
  const t = performance.now();
  let clock; const late = new Promise((_, no) => { clock = setTimeout(() => no(Error('took too long')), most); });
  try { const note = await Promise.race([run(), late]); good++; console.log(`  ok   ${what}${note ? `  (${note})` : ''}`); }
  catch (e) { bad++; const said = String(e.stack ?? e); console.log(`  FAIL ${what}\n         ${(said.includes(e.message ?? '') ? said : `${e.message}\n${said}`).split('\n').slice(0, 7).join('\n         ')}`); }
  clearTimeout(clock); return performance.now() - t;
}
export function done() { console.log(`${good} passed${bad ? `, ${bad} FAILED` : ''}`); process.exit(bad ? 1 : 0); }
const tcp = (port) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.listen(port, () => s.close(() => r(true))); });
const udp = (port) => new Promise((r) => { const u = dgram.createSocket({ type: 'udp6', ipv6Only: false }); u.once('error', () => { u.close(); r(null); }); u.once('listening', () => r(u)); u.bind(port, '::'); });
/** A port nobody uses, over TCP or UDP. It is below 32768, where the system hands out none by itself, so a machine that is stopped finds it free again. */
export async function freePort() { for (;;) { const port = 20_000 + Math.floor(Math.random() * 12_000), u = await udp(port); if (!u) continue; await new Promise((r) => u.close(r)); if (await tcp(port)) return port; } }
/** A port that another program has over UDP, and nobody over TCP. */
export async function halfTaken() { for (;;) { const port = await freePort(), u = await udp(port); if (u) return { port, close: () => u.close() }; } }
