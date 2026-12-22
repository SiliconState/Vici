// The same cryptography in plain JavaScript (audited noble libraries), for pages that have no crypto.subtle.
import * as ed from '@noble/ed25519';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { gcm } from '@noble/ciphers/aes.js';
ed.hashes.sha512 = sha512;
export default {
  sha256: async (bytes) => sha256(bytes),
  publicKey: async (seed) => ed.getPublicKey(seed),
  sign: async (seed, bytes) => ed.sign(bytes, seed),
  verify: async (pub, sig, bytes) => ed.verify(sig, bytes, pub),
  encrypt: async (k, iv, bytes) => gcm(k, iv).encrypt(bytes),
  decrypt: async (k, iv, bytes) => gcm(k, iv).decrypt(bytes),
};
/** What two people can both work out, each from their own secret and the other's public key, and nobody else can. */
export function agree(seed, pub) {
  const p = ed.Point.fromBytes(pub).clearCofactor(); if (p.is0()) throw Error('not a key'); // a made-up "key" that would give the same answer for everyone
  return p.multiply(ed.utils.getExtendedPublicKey(seed).scalar).toBytes();
}
