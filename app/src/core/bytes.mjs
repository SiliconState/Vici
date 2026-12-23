// Bytes and text, the same in a browser and in Node.
const encoder = new TextEncoder(), decoder = new TextDecoder(), OWN = typeof Uint8Array.prototype.toBase64 === 'function' && typeof Uint8Array.fromBase64 === 'function'; // newer browsers have it built in, and with large files that is many times faster
export const toBytes = (text) => encoder.encode(text);
export const toText = (bytes) => decoder.decode(bytes);

/** Base64 that survives being put in a link: no padding, no "+" or "/". */
export function b64(bytes) {
  if (OWN) return bytes.toBase64({ alphabet: 'base64url', omitPadding: true }); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
/** Either way it takes the same texts and refuses the same: whether a key or a signature is a good one must not depend on the browser. */
export function unb64(text) {
  const plain = text.replaceAll('-', '+').replaceAll('_', '/'); if (OWN) return Uint8Array.fromBase64(plain);
  const s = atob(plain), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
