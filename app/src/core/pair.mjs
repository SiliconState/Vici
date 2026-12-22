// Giving a canvas to a machine of yours. The machine shows one line; whoever has that line can hand it canvases. What is
// handed over is sealed with the secret in the line, so it is safe over plain HTTP, through a tunnel, or past a nosy router.
import { b64, toBytes, toText, unb64 } from './bytes.mjs';
import { open, seal } from './crypto.mjs'; import { minded } from './socket.mjs';
export const pairLine = (url, secret) => `${url}/#pair=${secret}`;
export function readPair(line) { const m = /^\s*(https?:\/\/[^\s/#]+)\/?#pair=([\w-]{43})\s*$/.exec(line); if (!m) throw Error('That is not the line the machine shows. It looks like http://192.168.1.20:4747/#pair=…'); return { url: m[1], secret: unb64(m[2]) }; }
export const box = async (secret, what) => b64(await seal(secret, toBytes(JSON.stringify(what))));
export const unbox = async (secret, text) => JSON.parse(toText(await open(secret, unb64(text))));
/** Asks a machine who it is. Enough for one that only keeps sealed copies: it needs no secret, because it is given none. */
export function greet(url, { Socket = globalThis.WebSocket, limit = 8000 } = {}) {
  return new Promise((ok, no) => {
    let ws; const end = (f, x) => { clearTimeout(clock); ws.onclose = null; ws.close(); f(x); }, gone = () => end(no, Error(`No machine for canvases answered at ${url}.`)), clock = setTimeout(gone, limit);
    try { ws = minded(new Socket(url.replace(/^http/, 'ws') + '/')); } catch (e) { clearTimeout(clock); return no(Error(`This page cannot reach ${url}: ${e.message}`)); }
    ws.onclose = gone; ws.onmessage = (e) => { try { const h = JSON.parse(e.data).hello; if (typeof h.nonce !== 'string' || !/^[\w-]{6,20}$/.test(h.id ?? '')) throw Error('old'); end(ok, { id: h.id, name: String(h.name || new URL(url).hostname).slice(0, 60) }); } catch { gone(); } };
  });
}
/** Over a WebSocket, because that is what both ends speak anyway and no browser rule about private networks stands in its way. */
export function handOver(line, link, { Socket = globalThis.WebSocket, limit = 20_000 } = {}) {
  const { url, secret } = readPair(line);
  return new Promise((ok, no) => {
    const end = (f, x) => { clearTimeout(clock); ws.onclose = null; ws.close(); f(x); }, gone = () => end(no, Error(`Nothing answered at ${url}. Is the machine on, and can this computer reach it?`)), clock = setTimeout(gone, limit); let ws;
    try { ws = minded(new Socket(url.replace(/^http/, 'ws') + '/')); } catch (e) { clearTimeout(clock); return no(Error(`This page cannot reach ${url}: ${e.message}`)); }
    ws.onclose = gone;
    ws.onmessage = async (e) => { try { const m = JSON.parse(e.data); if (m.hello) ws.send(JSON.stringify({ adopt: await box(secret, { link, nonce: m.hello.nonce }) })); else if (m.adopted) { ws.onclose = null; end(ok, await unbox(secret, m.adopted)); } // it hangs up right after, which is no failure
      else if (m.no) end(no, Error('The machine did not accept that line. Copy it again from its window.')); } catch (x) { end(no, x); } };
  });
}
