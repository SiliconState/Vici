// One-off desktop messages only. Loaded on pairing or the first desktop
// status check, not for canvas history, typing or file transfer.
import { ml_kem768_x25519 as kem } from '@noble/post-quantum/hybrid.js';
import { gcm } from '@noble/ciphers/aes.js';
import { b64, concat, toBytes, unb64 } from './bytes.mjs';
import { random } from './crypto.mjs';

// v1 is noble's ML-KEM-768 + X25519 preset, not the TLS wire format.
// The preset combines both secrets. Use its fresh 32-byte output once,
// without putting it in the canvas's cache of reusable keys.
export function keys() {
  const { publicKey, secretKey } = kem.keygen();
  return { key: b64(publicKey), secret: secretKey };
}
function read(text, length) {
  if (typeof text !== 'string' || text.length !== Math.ceil(length * 4 / 3)) throw Error('Unexpected key length.');
  const bytes = unb64(text);
  if (bytes.length !== length || b64(bytes) !== text) throw Error('Invalid key.');
  return bytes;
}
const label = (context) => toBytes('desktop:v1:' + context);
export function wrap(key, bytes, context) {
  const iv = random(12), { cipherText, sharedSecret } = kem.encapsulate(read(key, kem.lengths.publicKey));
  try { return { from: b64(cipherText), box: b64(concat(iv, gcm(sharedSecret, iv, label(context)).encrypt(bytes))) }; }
  finally { sharedSecret.fill(0); }
}
export function unwrap(secret, { from, box }, context) {
  const sealed = unb64(box);
  if (sealed.length < 28) throw Error('Incomplete desktop message.');
  const shared = kem.decapsulate(read(from, kem.lengths.cipherText), secret);
  try { return gcm(shared, sealed.subarray(0, 12), label(context)).decrypt(sealed.subarray(12)); }
  finally { shared.fill(0); }
}
