// The same cryptography in plain JavaScript (audited noble libraries), for pages that have no crypto.subtle.
import * as ed from '@noble/ed25519';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { gcm } from '@noble/ciphers/aes.js';
ed.hashes.sha512 = sha512; const { BASE } = ed.Point, ORDER = ed.Point.CURVE().n, number = (b) => { let n = 0n; for (let i = b.length - 1; i >= 0; i--) n = (n << 8n) + BigInt(b[i]); return n; };
export default {
  sha256: async (bytes) => sha256(bytes),
  publicKey: async (seed) => ed.getPublicKey(seed),
  sign: async (seed, bytes) => ed.sign(bytes, seed),
  /** As browsers do it: what stands there has to come out letter by letter. The library's own way also takes what is only right when multiplied by eight. */
  verify: async (pub, sig, bytes) => {
    const r = sig.subarray(0, 32);
    // Feed the original bytes directly instead of allocating a copy of the whole message.
    const digest = sha512.create().update(r).update(pub).update(bytes).digest();
    const k = number(digest) % ORDER;
    const is = BASE.multiply(number(sig.subarray(32)), false).subtract(ed.Point.fromBytes(pub).multiply(k, false)).toBytes();
    return is.every((x, i) => x === r[i]);
  },
  encrypt: async (k, iv, bytes) => gcm(k, iv).encrypt(bytes),
  decrypt: async (k, iv, bytes) => gcm(k, iv).decrypt(bytes),
};
/** What two people can both work out, each from their own secret and the other's public key, and nobody else can. */
export function agree(seed, pub) {
  const p = ed.Point.fromBytes(pub).clearCofactor(); if (p.is0()) throw Error('not a key'); // a made-up "key" that would give the same answer for everyone
  return p.multiply(ed.utils.getExtendedPublicKey(seed).scalar).toBytes();
}
