// The person in the desktop window is NOT the machine in home.json. Only the
// directory and identity go here, never sync cursors, drafts, grants or settings.
import fs from 'node:fs';
import path from 'node:path';
import { b64, unb64 } from '../core/bytes.mjs';
import { publicKey } from '../core/crypto.mjs';
import { linkOf, readLink } from '../core/invite.mjs';
import { hue } from '../core/who.mjs';
import { replace } from './shelf.mjs';

const LIMIT = 4_000_000;
const fail = (code) => { throw Object.assign(Error('Desktop session unavailable'), { status: code }); };
const id = (s) => typeof s === 'string' && /^[\w-]{43}$/.test(s);
async function identity(me, person = false) {
  if (!id(me?.seed) || !id(me.pub) || b64(await publicKey(unb64(me.seed))) !== me.pub) fail(400);
  const key = { seed: me.seed, pub: me.pub };
  if (!person) return key;
  if (typeof me.name !== 'string' || !me.name.trim() || me.name.length > 80 || !hue(me.color)) fail(400);
  return { ...key, name: me.name, color: me.color };
}
async function entry(r) {
  if (!id(r?.address) || !Array.isArray(r.older) || r.older.length > 7 || !Number.isSafeInteger(r.at) || typeof r.name !== 'string') fail(400);
  for (const link of [r.link, ...r.older]) {
    if (typeof link !== 'string' || !/^[\w-]{128}(?:~[\w-]*)?$/.test(link) || readLink(link).address !== r.address) fail(400);
  }
  return { address: r.address, name: r.name.slice(0, 200), at: r.at, link: r.link, older: r.older,
    ...(r.me && { me: await identity(r.me) }), ...(r.copy && { copy: await identity(r.copy) }) };
}
async function input(req) {
  if (req.headers['content-type'] !== 'application/json') fail(415);
  const chunks = []; let size = 0;
  for await (const b of req) { if ((size += b.length) > LIMIT) fail(413); chunks.push(b); }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString()); } catch { fail(400); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400);
  return data;
}

export function desktop(dir, machine, spaces) {
  const file = path.join(dir, 'session.json');
  let state, queue = Promise.resolve();
  async function load() {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (saved.version !== 1) fail(500);
      state = { version: 1, me: await identity(saved.me, true), spaces: await Promise.all(saved.spaces.map(entry)) };
    } catch (e) {
      if (e.code !== 'ENOENT') fail(500); // never replace an unreadable session with an empty one
      state = { version: 1, me: null, spaces: [] };
    }
  }
  const available = (s) => s?.member && !s.closed && !s.leaving && !s.history.behind && s.home?.saved;
  function held({ address, link }) {
    const s = spaces.get(address);
    let name = s?.state.get('_canvas:main')?.name;
    if (typeof name !== 'string' || !name.trim()) try { name = readLink(link).hints.name; } catch { /* unable to open this canvas */ }
    const known = !!(state.me && s?.inside(state.me.pub));
    const allowed = known || !!(s?.may('invite') && !s.people.has(state.me?.pub));
    const ready = !!available(s);
    let at = 0;
    if (ready) for (const head of s.history.heads) at = Math.max(at, s.history.log.get(head)?.at ?? 0);
    return { address, name: (typeof name === 'string' && name.trim().slice(0, 200)) || 'Canvas',
      ready, known, allowed, at, changes: ready ? s.history.log.size : 0 };
  }
  async function handle(action, data) {
    // Requests are already serialized. Cache only a successful read, so Reload
    // can retry a locked file or a session repaired while the program is running.
    if (!state) await load();
    if (action === 'read') {
      const list = machine.canvases.map(held).sort((a, b) => b.at - a.at);
      return data.held ? { held: list } : { ...state, held: list };
    }
    if (action === 'open') {
      // A first-time browser can ask for a link without claiming this desktop.
      // It saves its identity only after it has actually received the link.
      const { pub } = state.me ?? await identity(data.me, true);
      const s = spaces.get(data.address), record = machine.canvases.find((c) => c.address === data.address);
      if (pub === machine.pub || data.pub !== pub || !available(s) || !record) fail(409);
      const { address, name } = held(record), hints = { name };
      // Existing members need a canvas key, not a new role or a machine invite.
      if (s.inside(pub)) return { link: linkOf({ address, key: s.history.keys.get(s.history.kid), hints }) };
      if (data.join !== true || s.people.has(pub) || !s.may('invite')) fail(403);
      return { link: await s.invite({ role: 'member', hints }) };
    }
    const importing = action === 'import';
    if (!Array.isArray(data.spaces) || (data.remove !== undefined && (!id(data.remove) || importing))) fail(400);
    if (data.field !== undefined && (importing || !['name', 'copy'].includes(data.field))) fail(400);
    if (importing && (!state.me || data.pub !== state.me.pub)) fail(409);
    const me = importing ? state.me : await identity(data.me, true);
    if (me.pub === machine.pub || (state.me && me.pub !== state.me.pub)) fail(409);
    // Merge changed entries, never replace another window's directory with a snapshot.
    const all = new Map(state.spaces.map((r) => [r.address, r]));
    for (const row of await Promise.all(data.spaces.map(entry))) {
      const old = all.get(row.address);
      if (importing && old) continue;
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
    const next = { version: 1, me: !state.me || data.rename ? me : state.me, spaces: [...all.values()] };
    const text = JSON.stringify(next);
    if (Buffer.byteLength(text) > LIMIT) fail(413);
    if (text !== JSON.stringify(state)) { replace(file, text); state = next; }
    return { ok: true };
  }
  return async (action, req) => {
    const body = await input(req);
    const task = queue.then(() => handle(action, body));
    queue = task.catch(() => {});
    return task;
  };
}
