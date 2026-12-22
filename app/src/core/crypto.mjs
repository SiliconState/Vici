// SHA-256, Ed25519 and AES-GCM. The browser's own where it may be used; the same three in JavaScript where it may not,
// because a page served by a machine at home over plain HTTP has no crypto.subtle. A private key is always its 32-byte seed.
import { b64, concat, toBytes, unb64 } from './bytes.mjs';

const HEAD = Uint8Array.from([0x30, 0x2e, 2, 1, 0, 0x30, 5, 6, 3, 0x2b, 0x65, 0x70, 4, 0x22, 4, 0x20]); // PKCS#8, up to the seed
export const random = (n) => crypto.getRandomValues(new Uint8Array(n));

function native(S) {
  const kept = new Map(); // imported keys, so a key is only imported once
  const key = (name, make) => {
    if (!kept.has(name)) { if (kept.size > 500) kept.clear(); kept.set(name, make()); }
    return kept.get(name);
  };
  const signer = (seed) => key('s' + b64(seed), () => S.importKey('pkcs8', concat(HEAD, seed), 'Ed25519', true, ['sign']));
  const checker = (pub) => key('v' + b64(pub), () => S.importKey('raw', pub, 'Ed25519', true, ['verify']));
  const sealer = (k) => key('a' + b64(k), () => S.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']));
  return {
    sha256: async (bytes) => new Uint8Array(await S.digest('SHA-256', bytes)),
    publicKey: async (seed) => unb64((await S.exportKey('jwk', await signer(seed))).x),
    sign: async (seed, bytes) => new Uint8Array(await S.sign('Ed25519', await signer(seed), bytes)),
    verify: async (pub, sig, bytes) => S.verify('Ed25519', await checker(pub), sig, bytes),
    encrypt: async (k, iv, bytes) => new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, await sealer(k), bytes)),
    decrypt: async (k, iv, bytes) => new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv }, await sealer(k), bytes)),
  };
}

let chosen = null;
const use = () => (chosen ??= (async () => {
  if (globalThis.crypto?.subtle && !globalThis.PLAIN_CRYPTO) {
    const own = native(crypto.subtle);
    try { await own.sign(random(32), random(8)); return own; } catch { /* no Ed25519 in this browser yet */ }
  }
  return (await import('./crypto-plain.mjs')).default;
})());

export const sha256 = async (bytes) => (await use()).sha256(bytes);
export const publicKey = async (seed) => (await use()).publicKey(seed);
export const sign = async (seed, bytes) => (await use()).sign(seed, bytes);
export const verify = async (pub, sig, bytes) => { try { return await (await use()).verify(pub, sig, bytes); } catch { return false; } };
export async function seal(key, bytes) { const iv = random(12); return concat(iv, await (await use()).encrypt(key, iv, bytes)); }
export const open = async (key, sealed) => (await use()).decrypt(key, sealed.subarray(0, 12), sealed.subarray(12));
export async function newKey() { const seed = random(32); return { seed: b64(seed), pub: b64(await publicKey(seed)) }; }

// --- a box: something sealed for one person alone, who only has to have said their box key in public once
const boxSeed = (seed) => sha256(toBytes('box:' + seed));
export const boxKey = async (seed) => b64(await publicKey(await boxSeed(seed)));
const between = async (seed, pub, from, to) => sha256(toBytes(['box', from, to, b64((await import('./crypto-plain.mjs')).agree(seed, unb64(pub)))].join('\n')));
/** Seals `what` for each of `to` ({ name: box key }). One public key goes with all of the boxes. */
export async function box(what, to) {
  const seed = random(32), from = b64(await publicKey(seed)), boxes = {};
  for (const [name, pub] of Object.entries(to)) try { boxes[name] = b64(await seal(await between(seed, pub, from, pub), what)); } catch { /* not a key: whoever said so gets nothing */ }
  return { from, boxes };
}
/** Opens the box made for `seed`, or gives null. */
export async function unbox(seed, from, sealed) { try { const s = await boxSeed(seed); return await open(await between(s, from, from, b64(await publicKey(s))), unb64(sealed)); } catch { return null; } }
