// @ts-check
// The desktop and the browser keep the same small directory. Check and copy
// only its own fields before writing to either session.json or IndexedDB.
import { b64, unb64 } from './bytes.mjs';
import { publicKey } from './crypto.mjs';
import { readLink } from './invite.mjs';
import { hue } from './who.mjs';

/** @import { Identity, DirectoryEntry } from '../../types/desktop' */
/** @returns {never} */
export function fail(code = 400) { throw Object.assign(Error('Desktop session unavailable'), { status: code }); }
export const isId = (s) => typeof s === 'string' && /^[\w-]{43}$/.test(s);
async function identity(me) {
  if (!isId(me?.seed) || !isId(me.pub) || b64(await publicKey(unb64(me.seed))) !== me.pub) fail();
  return { seed: me.seed, pub: me.pub };
}
/** @returns {Promise<Identity>} */
export async function person(me) {
  const key = await identity(me);
  if (typeof me.name !== 'string' || !me.name.trim() || me.name.length > 80 || !hue(me.color)) fail();
  return { ...key, name: me.name, color: me.color };
}
/** @param {string} link @param {string} address */
export function checkLink(link, address) {
  if (typeof link !== 'string' || !/^[\w-]{128}(?:~[\w-]*)?$/.test(link) || readLink(link).address !== address) fail();
}
/** @param {DirectoryEntry} r @returns {Promise<DirectoryEntry>} */
export async function entry(r) {
  if (!isId(r?.address) || !Array.isArray(r.older) || r.older.length > 7 || !Number.isSafeInteger(r.at) || typeof r.name !== 'string') fail();
  for (const link of [r.link, ...r.older]) checkLink(link, r.address);
  return { address: r.address, name: r.name.slice(0, 200), at: r.at, link: r.link, older: r.older,
    ...(r.me != null && { me: await identity(r.me) }), ...(r.copy != null && { copy: await identity(r.copy) }) };
}
