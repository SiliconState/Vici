// A link is a line of text that lets its holder in, with nobody online to answer the door. It says which canvas, holds the key of
// the day it was made, and an invite: a secret whose public half was written into the canvas by whoever made the link. That is why a
// link can be cancelled, and why it goes on working when the lock is changed for some other reason. After the "~" come hints that may
// go stale: a name, and addresses to try.
import { b64, concat, toBytes, toText, unb64 } from './bytes.mjs';
import { newKey, publicKey, random, sign, verify } from './crypto.mjs';
import { addressOf, doorOf } from './door.mjs';

export const linkOf = ({ address, key, invite = null, hints = {} }) => b64(concat(unb64(address), key, invite ?? new Uint8Array(32))) + '~' + b64(toBytes(JSON.stringify(hints)));
/** The link in a text: in the message it was sent with, or behind the # of an address. The last one counts, because what stands before it
 * can hold words of others, such as the name of the canvas. */
export const findLink = (text) => String(text).match(/(?<![\w-])[\w-]{128}(?:~[\w-]*)?(?![\w-])/g)?.at(-1) ?? null;
export function readLink(text) {
  const [body, rest = ''] = (findLink(text) ?? '').split('~'); let bytes; try { bytes = unb64(body); } catch { bytes = []; }
  if (bytes.length !== 96) throw Error('This is not a whole link.');
  let hints = null; try { hints = JSON.parse(toText(unb64(rest))); } catch { /* hints are only hints */ }
  const invite = bytes.slice(64, 96);
  return { address: b64(bytes.subarray(0, 32)), key: bytes.slice(32, 64), invite: invite.some((x) => x) ? invite : null, hints: hints !== null && typeof hints === 'object' ? hints : {} };
}

/** The same link, with more hints for whoever opens it. */
export const withHints = (text, more) => { const { hints, ...l } = readLink(text); return linkOf({ ...l, hints: { ...hints, ...more } }); };

/** A new canvas, for the person who starts it. This link lets nobody else in. */
export async function newSpace(me, hints) { const key = random(32), door = await doorOf(key); return linkOf({ address: await addressOf(me.pub, door.pub), key, hints }); }

const said = (address, who) => toBytes(`come in:${address}:${who}`);
/** A secret for a link, and its public half for the canvas. */
export async function newInvite() { const k = await newKey(); return { seed: unb64(k.seed), pub: k.pub }; }
export const inviteKey = async (seed) => b64(await publicKey(seed));
/** What a newcomer writes to come in: proof that they hold the secret. Every copy checks it on its own. */
export const proveInvite = async (address, seed, me) => b64(await sign(seed, said(address, me.pub)));
export const holdsInvite = (address, pub, who, proof) => { try { return verify(unb64(pub), unb64(proof), said(address, who)); } catch { return Promise.resolve(false); } };
