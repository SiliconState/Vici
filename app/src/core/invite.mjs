// A link is a line of text that lets its holder in, with nobody online to answer the door. It says which canvas, holds the key of
// the day it was made, and an invite: a secret whose public half was written into the canvas by whoever made the link. That is why a
// link can be cancelled, and why it goes on working when the lock is changed for some other reason. After the "~" come hints that may
// go stale: a name, and addresses to try.
import { b64, concat, toBytes, toText, unb64 } from './bytes.mjs';
import { boxKey, newKey, publicKey, random, sign, verify } from './crypto.mjs';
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
/** One person under two keys: who they were in this canvas lets in who they are now, as another device of theirs and with the same say. For a saved copy that is opened elsewhere, and for what a browser
 * kept at another address. Says whether that was needed, and could be done: guests can let nobody in. `h` is the history, which has to know the old key. `as`: what this device is, if it is
 * none to write with. told(changes): hears of each step at once. */
export async function letIn(h, old, me, why, { as = null, told = () => {} } = {}) {
  const role = (pub) => h.people.get(pub)?.role ?? 'out'; if (old.pub === me.pub || role(me.pub) !== 'out' || !['member', 'admin'].includes(role(old.pub))) return false;
  const { seed, pub } = await newInvite(), [i] = await h.write(old, 'invite', { p: pub, box: await boxKey(b64(seed)), role: 'member', kind: 'device', ...(as && { name: as }) }, why); await told([i]);
  await told(await h.write(me, 'join', { name: me.name, ...(me.color && { color: me.color }), box: await boxKey(me.seed), via: i.id, proof: await proveInvite(h.address, seed, me) }));
  if (role(old.pub) === 'admin') await told(await h.turn(old, { role: { [me.pub]: 'admin' }, cancel: [pub] }, why)); return true; // nobody else will ever come in by that invite, so it ends here
}
/** And for whoever can let nobody in, not even themselves from somewhere else: the key they had here, to go on under it in this one canvas. Null if they are in already, or never were. */
export function asBefore(h, old, me) { const role = (pub) => h.people.get(pub)?.role ?? 'out'; return old.pub !== me.pub && role(me.pub) === 'out' && ['viewer', 'guest'].includes(role(old.pub)) ? { pub: old.pub, seed: old.seed } : null; }
/** What a newcomer writes to come in: proof that they hold the secret. Every copy checks it on its own. */
export const proveInvite = async (address, seed, me) => b64(await sign(seed, said(address, me.pub)));
export const holdsInvite = (address, pub, who, proof) => { try { return verify(unb64(pub), unb64(proof), said(address, who)); } catch { return Promise.resolve(false); } };
