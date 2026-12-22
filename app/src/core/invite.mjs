// A link is the whole workspace in a line of text: who started it, the key to everything in it, and an invite that lets
// its holder in with nobody online to answer the door. After the "~" come hints that may go stale: a name, and addresses to try.
import { b64, concat, toBytes, toText, unb64 } from './bytes.mjs';
import { newKey, publicKey, random, sha256, sign, verify } from './crypto.mjs';

const said = (what, pub) => toBytes(`${what}:${pub}`);

/** The workspace's door. Whoever has the workspace key can sign with it; its public half is the workspace's address, so a
 * machine that keeps a copy can tell members from strangers without the key, and without learning who anyone is. */
export async function doorOf(key) {
  const seed = await sha256(toBytes('door:' + b64(key)));
  return { seed, address: b64(await publicKey(seed)) };
}

/** An invite from `by` ({pub, seed}). kind "machine" is for a computer that belongs to the person who made it. */
export async function makeLink({ root, key, by, kind = 'invite', hints = {} }) {
  const invite = await newKey(), sig = await sign(unb64(by.seed), said(kind, invite.pub));
  const body = concat(unb64(root), key, unb64(invite.seed), sig);
  return b64(body) + '~' + b64(toBytes(JSON.stringify({ ...hints, ...(by.pub !== root && { by: by.pub }), ...(kind !== 'invite' && { kind }) })));
}

export function readLink(text) {
  const [body, rest = ''] = String(text).trim().replace(/^.*#/s, '').split('~'), bytes = unb64(body);
  if (bytes.length !== 160) throw Error('This is not a whole link.');
  let hints = {}; try { hints = JSON.parse(toText(unb64(rest))) ?? {}; } catch { /* hints are only hints */ }
  const root = b64(bytes.subarray(0, 32));
  return { root, key: bytes.slice(32, 64), invite: bytes.slice(64, 96), sig: b64(bytes.subarray(96, 160)), by: hints.by ?? root, kind: hints.kind ?? 'invite', hints };
}

/** A new workspace, and the person who starts it. */
export async function newSpace(me, hints) { return makeLink({ root: me.pub, key: random(32), by: me, hints }); }

/** What a newcomer writes to come in: proof that they hold the invite, checked by every copy on its own. */
export async function joinWith(link, me) {
  if (me.pub === link.root) return {};
  const p = b64(await publicKey(link.invite));
  return { p, c: link.sig, proof: b64(await sign(link.invite, said('member', me.pub))), ...((link.by !== link.root || link.kind === 'machine') && { from: link.by }), ...(link.kind === 'machine' && { machine: true }) };
}

/** Whether `v` lets `who` in. `isMember` answers for the past of the change that asks, never for what this copy happens to know. */
export async function mayJoin(root, who, v, isMember) {
  if (who === root) return true;
  if (![v.p, v.c, v.proof].every((x) => typeof x === 'string')) return false;
  const from = v.from ?? root;
  if (from !== root && !isMember(from)) return false;
  try {
    return (await verify(unb64(from), unb64(v.c), said(v.machine ? 'machine' : 'invite', v.p))) && (await verify(unb64(v.p), unb64(v.proof), said('member', who)));
  } catch { return false; }
}
