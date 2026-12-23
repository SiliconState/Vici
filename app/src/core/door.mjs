// The door of a canvas, for the machines that keep it without being able to read it. Whoever has the key of the day can work out
// the door's key and sign with it, so a machine can tell members from strangers without learning who anyone is. When the lock is
// changed, the door changes with it, and the admin who did that leaves a card, signed, that says which door counts from now on.
import { b64, toBytes, unb64 } from './bytes.mjs';
import { publicKey, sha256, sign, verify } from './crypto.mjs';

const KEY = /^[\w-]{43}$/, SIG = /^[\w-]{86}$/, isKey = (x) => typeof x === 'string' && KEY.test(x) /* a list with one key in it would look like that key */, whole = (n) => Number.isSafeInteger(n) && n >= 0;
/** A key's short name, so that it can be said which one opens a change without saying the key. */
export const kidOf = async (key) => b64(await sha256(toBytes('kid:' + b64(key)))).slice(0, 12);
export async function doorOf(key) { const seed = await sha256(toBytes('door:' + b64(key))); return { seed, pub: b64(await publicKey(seed)) }; }
/** The canvas's address for as long as it lives, whatever happens to its keys: made from who started it and its first door. */
export const addressOf = async (root, door) => b64(await sha256(toBytes(`canvas\n${root}\n${door}`)));

/** Whether they signed that. Something that is no signature at all is a plain no, and never an error: otherwise one such line, left by one admin, would stop every machine and every change of the lock that comes upon it, for good. */
const signedBy = async (by, sig, bytes) => { try { return SIG.test(sig) && (await verify(unb64(by), unb64(sig), bytes)); } catch { return false; } };

const said = (address, c) => toBytes(['lock', address, c.r, c.n, c.door, ...c.admins].join('\n'));
/** r counts the cards of whoever started the canvas, n all of them. */
export async function makeCard(address, me, { r, n, door, admins }) { const c = { r, n, door, admins }; return { ...c, by: me.pub, sig: b64(await sign(unb64(me.seed), said(address, c))) }; }

const isCard = (c) => c !== null && typeof c === 'object' && whole(c.r) && whole(c.n) && isKey(c.door) && isKey(c.by) && typeof c.sig === 'string' && Array.isArray(c.admins) && c.admins.length <= 200 && c.admins.every(isKey);
/** Whether whoever a card names has signed it. */
export const cardHolds = async (address, c) => isCard(c) && signedBy(c.by, c.sig, said(address, c));

export const firstLock = (root, door) => ({ root, r: 0, n: 0, door, admins: [root] });
/** Whether this card would come next, if whoever it names has signed it. Only an admin's counts. A card by whoever started the canvas
 * always beats the others, so an admin who turns against the rest can be put out for good. */
export function follows(lock, c) {
  if (!isCard(c)) return false;
  if (c.by === lock.root) return c.r > lock.r;
  return c.r === lock.r && lock.admins.includes(c.by) && c.n <= lock.n + 1000 && (c.n > lock.n || (c.n === lock.n && c.door > lock.door)); // of two made at the same moment, every machine picks the same one
}
/** What the lock is after this card, or null when the card does not count. */
export async function nextLock(address, lock, c) {
  return follows(lock, c) && (await cardHolds(address, c)) ? { root: lock.root, r: c.r, n: c.n, door: c.door, admins: c.admins } : null;
}

// --- erasing: the machine is told which changes to empty. It keeps the empty shell, so the history can still be checked.
const gone = (address, heads, what = 'erase') => toBytes([what, address, ...heads].join('\n'));
/** What a change is called when its content is to go: by the part of it that stays. */
export const headOf = async (s) => b64(await sha256(toBytes(s.split('.', 2).join('.')))).slice(0, 16);
export async function makeOrder(address, me, heads) { return { heads, by: me.pub, sig: b64(await sign(unb64(me.seed), gone(address, heads))) }; }
export async function orderCounts(address, lock, o) {
  if (o === null || typeof o !== 'object' || !isKey(o.by) || typeof o.sig !== 'string' || !Array.isArray(o.heads) || !o.heads.every((h) => typeof h === 'string' && /^[\w-]{16}$/.test(h))) return false;
  return (o.by === lock.root || lock.admins.includes(o.by)) && signedBy(o.by, o.sig, gone(address, o.heads));
}
/** The same for parts of files, which are called by their hashes. */
export async function makeDrop(address, me, parts) { return { parts, by: me.pub, sig: b64(await sign(unb64(me.seed), gone(address, parts, 'drop'))) }; }
export async function dropCounts(address, lock, o) {
  if (o === null || typeof o !== 'object' || !isKey(o.by) || typeof o.sig !== 'string' || !Array.isArray(o.parts) || !o.parts.every(isKey)) return false;
  return (o.by === lock.root || lock.admins.includes(o.by)) && signedBy(o.by, o.sig, gone(address, o.parts, 'drop'));
}

/** A sealed change as it travels: the name of its key, the signed shell, the content (nothing once it has been erased), and for some
 * a part that machines may read. */
const SHAPE = /^([\w-]{12})\.([\w-]{40,})\.([\w-]*)(?:\.([\w-]+))?$/;
export function parts(s) { const m = typeof s === 'string' ? SHAPE.exec(s) : null; return m && { s, kid: m[1], head: m[2], body: m[3], open: m[4] ?? '' }; }
/** A sealed change by its first characters, which are random. One whose content is gone is not the same as the whole one. */
export const tag = (s) => { const i = s.indexOf('.', 13); return s.slice(13, 29) + (i < 0 || s[i + 1] === undefined || s[i + 1] === '.' ? '-' : ''); };
export const emptied = (s) => { const p = parts(s); return `${p.kid}.${p.head}.${p.open ? '.' + p.open : ''}`; };
