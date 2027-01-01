// @ts-check
// The person in the desktop window is NOT the machine in home.json. Only the
// directory and identity go here, never sync cursors, drafts, grants or settings.
import fs from 'node:fs';
import path from 'node:path';
import { linkOf, readLink } from '../core/invite.mjs';
import { entry, fail, isId, person } from '../core/session.mjs';
import { replace } from './shelf.mjs';

/** @import { Session, Held, RequestArgs, Listing, Opened, Saved } from '../../types/desktop' */
const LIMIT = 4_000_000;
/** @param {import('node:http').IncomingMessage} req */
export async function desktopInput(req, limit = LIMIT) {
  if (req.headers['content-type'] !== 'application/json') fail(415);
  const chunks = []; let size = 0;
  for await (const b of req) { if ((size += b.length) > limit) fail(413); chunks.push(b); }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString()); } catch { fail(400); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400);
  return data;
}

/** @param {string} dir @param {{ pub: string, canvases: { address: string, link: string }[] }} machine */
export function desktop(dir, machine, spaces) {
  const file = path.join(dir, 'session.json');
  /** @type {Session | undefined} */
  let state;
  let queue = Promise.resolve();
  async function membership(r) {
    const row = await entry(r);
    if (row.me?.pub === machine.pub || row.copy?.pub === machine.pub) fail(409);
    return row;
  }
  /** @returns {Promise<Session>} */
  async function load() {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (saved.version !== 1 || saved.me?.pub === machine.pub) fail(500);
      return { version: 1, me: await person(saved.me), spaces: await Promise.all(saved.spaces.map(membership)) };
    } catch (e) {
      if (e.code !== 'ENOENT') fail(500); // never replace an unreadable session with an empty one
      return { version: 1, me: null, spaces: [] };
    }
  }
  const available = (s) => s?.member && !s.closed && !s.leaving && !s.history.behind && s.home?.saved;
  /** @param {{ address: string, link: string }} record @returns {Held} */
  function held({ address, link }) {
    const s = spaces.get(address);
    let name = s?.state.get('_canvas:main')?.name;
    if (typeof name !== 'string' || !name.trim()) try { name = readLink(link).hints.name; } catch { /* unable to open this canvas */ }
    const pub = state?.me?.pub;
    const known = !!(pub && s?.inside(pub));
    const allowed = known || !!(s?.may('invite') && !s.people.has(pub));
    const ready = !!available(s);
    let at = 0;
    if (ready) for (const head of s.history.heads) at = Math.max(at, s.history.log.get(head)?.at ?? 0);
    return { address, name: (typeof name === 'string' && name.trim().slice(0, 200)) || 'Canvas',
      ready, known, allowed, at, changes: ready ? s.history.log.size : 0 };
  }
  /** @type {(...args: RequestArgs) => Promise<Listing | Opened | Saved>} */
  const handle = async (action, data) => {
    // Requests are already serialized. Cache only a successful read, so Reload
    // can retry a locked file or a session repaired while the program is running.
    state ??= await load();
    if (action === 'read') {
      if (data.held !== undefined && data.held !== true) fail(400);
      const list = machine.canvases.map(held).sort((a, b) => b.at - a.at);
      if (data.held) return /** @satisfies {Listing} */ ({ held: list });
      return /** @satisfies {Session & Listing} */ ({ ...state, held: list });
    }
    if (action === 'open') {
      // A first-time browser can ask for a link without claiming this desktop.
      // It saves its identity only after it has actually received the link.
      const { pub } = state.me ?? await person(data.me);
      const s = spaces.get(data.address), record = machine.canvases.find((c) => c.address === data.address);
      if (pub === machine.pub || data.pub !== pub || !available(s) || !record) fail(409);
      const { address, name } = held(record), hints = { name };
      // Existing members need a canvas key, not a new role or a machine invite.
      let link;
      if (s.inside(pub)) link = linkOf({ address, key: s.history.keys.get(s.history.kid), hints });
      else {
        if (data.join !== true || s.people.has(pub) || !s.may('invite')) fail(403);
        link = await s.invite({ role: 'member', hints });
      }
      return /** @satisfies {Opened} */ ({ link });
    }
    if (!Array.isArray(data.spaces) || (data.remove !== undefined && (!isId(data.remove) || action === 'import'))) fail(400);
    if (data.field !== undefined && (action === 'import' || !['name', 'copy'].includes(data.field))) fail(400);
    if (data.rename !== undefined && (action === 'import' || typeof data.rename !== 'boolean')) fail(400);
    let me;
    if (action === 'import') {
      if (!state.me || data.pub !== state.me.pub) fail(409);
      me = state.me;
    } else me = await person(data.me);
    if (me.pub === machine.pub || (state.me && me.pub !== state.me.pub)) fail(409);
    // Merge changed entries, never replace another window's directory with a snapshot.
    const all = new Map(state.spaces.map((r) => [r.address, r]));
    for (const row of await Promise.all(data.spaces.map(membership))) {
      const old = all.get(row.address);
      if (action === 'import' && old) continue;
      // `at` orders opens, not edits. An older window may change one field,
      // but must not restore a deleted row or roll back another window's keys.
      if (data.field) {
        if (row[data.field] === undefined) fail(400);
        if (old) all.set(row.address, { ...old, [data.field]: row[data.field] });
      } else if (!old || row.at >= old.at) {
        // A profile may have made a new backup offline. Carry over keys only
        // when the incoming directory entry doesn't have one of its own.
        if (old?.copy && !row.copy) row.copy = old.copy;
        if (old?.me && !row.me) row.me = old.me;
        all.set(row.address, row);
      }
    }
    if (data.remove) all.delete(data.remove);
    /** @type {Session} */
    const next = { version: 1, me: !state.me || data.rename ? me : state.me, spaces: [...all.values()] };
    const text = JSON.stringify(next);
    if (Buffer.byteLength(text) > LIMIT) fail(413);
    if (text !== JSON.stringify(state)) { replace(file, text); state = next; }
    return /** @satisfies {Saved} */ ({ ok: true });
  };
  return async (action, req) => {
    const body = await desktopInput(req);
    const task = queue.then(() => handle(action, body));
    queue = task.then(() => {}, () => {}); // serialize without retaining a whole read response
    return task;
  };
}
