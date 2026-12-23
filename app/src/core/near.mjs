// Which addresses are close by: this computer itself, or something on the same network. What comes from the web has no business there unless somebody says so.
// `host` is as the browser writes it, new URL(…).hostname: there 0x7f.1 or 2130706433 have become plain numbers already.
const four = (h) => /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h)?.slice(1).map(Number) ?? null, plain = (host) => host.toLowerCase().replace(/\.$/, '');

/** This computer. */
export const isHere = (host) => { const h = plain(host); return h === 'localhost' || h.endsWith('.localhost') || h === '[::1]' || four(h)?.[0] === 127; };

/** This computer, or something on the same network: a printer, a router, a machine in the next room. */
export function isNear(host) {
  const h = plain(host), n = four(h); if (isHere(h)) return true;
  if (n) { const [a, b] = n; return a === 0 || a === 10 || (a === 172 && b > 15 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b > 63 && b < 128) || a > 223; }
  if (h[0] === '[') return !/^\[[23]/.test(h) || /^\[200(1:0?:|1::|2:)/.test(h); // of those with colons, what begins with 2 or 3 is out in the world, but for two ways of writing an old address inside a new one
  return !h.includes('.') || /\.(local|lan|home|internal|intranet|private|corp|home\.arpa)$/.test(h);
}

/** What stands written as an address, or null when it is none. */
export const parse = (url) => { try { return typeof url === 'string' ? new URL(url) : null; } catch { return null; } };
/** Whether a whole address leads to this computer. Only the name in it counts, and all of it: localhost.example.com is somewhere else. */
export const hereAt = (url) => { const u = parse(url); return !!u?.hostname && isHere(u.hostname); };
/** Whether that is where a machine may answer: http or https, a name, perhaps a port, and nothing behind it. */
export const isPlace = (url) => typeof url === 'string' && url.length < 300 && /^https?:\/\/[^\s/?#@]+$/.test(url) && !!parse(url)?.hostname;
