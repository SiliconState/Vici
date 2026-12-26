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
  const signingKey = (seed, extractable) => S.importKey('pkcs8', concat(HEAD, seed), 'Ed25519', extractable, ['sign']);
  const signer = (seed) => key('s' + b64(seed), () => signingKey(seed, false));
  const checker = (pub) => key('v' + b64(pub), () => S.importKey('raw', pub, 'Ed25519', true, ['verify']));
  const sealer = (k) => key('a' + b64(k), () => S.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']));
  return {
    sha256: async (bytes) => new Uint8Array(await S.digest('SHA-256', bytes)),
    // Only public-key derivation needs an exportable key. Don't retain it or the private JWK.
    publicKey: async (seed) => unb64(await key('p' + b64(seed), async () => (await S.exportKey('jwk', await signingKey(seed, true))).x)),
    sign: async (seed, bytes) => new Uint8Array(await S.sign('Ed25519', await signer(seed), bytes)),
    verify: async (pub, sig, bytes) => S.verify('Ed25519', await checker(pub), sig, bytes),
    encrypt: async (k, iv, bytes) => new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, await sealer(k), bytes)),
    decrypt: async (k, iv, bytes) => new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv }, await sealer(k), bytes)),
  };
}

// Whether a signature holds has to come out the same everywhere, or a change would count in some copies and not in others. With what is made in the ordinary way it does. But there are a few points on this curve, of "small
// order", out of which somebody can make a key or a signature that one browser takes and another refuses. So these are turned away before the browser is asked, like all that is not written in its one proper way.
const LOW = ['', '01', 'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a', '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05'].map((h) => Uint8Array.from({ length: 32 }, (_, i) => parseInt(h.slice(2 * i, 2 * i + 2) || '0', 16)));
const ORDER = Uint8Array.from([0xed, 0xd3, 0xf5, 0x5c, 0x1a, 0x63, 0x12, 0x58, 0xd6, 0x9c, 0xf7, 0xa2, 0xde, 0xf9, 0xde, 0x14, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x10]);
/** The point at the beginning of `b`. The last byte also has its sign, which does not matter here. */
const point = (b) => { const top = b[31] & 127; if (top === 127 && b[0] >= 0xec) { let i = 1; while (i < 31 && b[i] === 255) i++; if (i === 31) return false; } return !LOW.some((p) => p.every((x, i) => x === (i === 31 ? top : b[i]))); };
const number = (b) => { for (let i = 31; i >= 0; i--) if (b[32 + i] !== ORDER[i]) return b[32 + i] < ORDER[i]; return false; };
export const regular = (pub, sig) => pub?.length === 32 && sig?.length === 64 && point(pub) && point(sig) && number(sig);

let chosen = null;
const use = () => (chosen ??= (async () => {
  if (globalThis.crypto?.subtle && !globalThis.PLAIN_CRYPTO) {
    const own = native(crypto.subtle);
    try { await own.sign(random(32), random(8)); return own; } catch {
      // Older secure contexts can still accelerate file encryption and hashing.
      const { publicKey, sign, verify } = (await import('./crypto-plain.mjs')).default;
      return { ...own, publicKey, sign, verify };
    }
  }
  return (await import('./crypto-plain.mjs')).default;
})());

export const sha256 = async (bytes) => (await use()).sha256(bytes);
export const publicKey = async (seed) => (await use()).publicKey(seed);
export const sign = async (seed, bytes) => (await use()).sign(seed, bytes);
export const verify = async (pub, sig, bytes) => { if (!regular(pub, sig)) return false; try { return await (await use()).verify(pub, sig, bytes); } catch { return false; } };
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
