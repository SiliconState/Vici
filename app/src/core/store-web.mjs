// This browser's own disk. Changes are kept sealed and under their own names, so several tabs can save the same one without harm.
import { both, noted } from './notes.mjs';
const NAME = 'canvases', stay = () => {}; let opening = null;
/** Chrome keeps a page that somebody has just left, as it stands, in case they come back. One that is left at the very moment it asks for this disk is kept along with its question, and as long as it is, no other
 * page of this address gets an answer: they would all stay empty. A page that wants to hear when it is unloaded is not kept, so this one does until it has its answer. Chrome is giving that up, except for pages
 * that ask for it with a header, so every server of ours sends it: HEARS in extension/sealed.mjs. */
const base = () => {
  if (opening) return opening; globalThis.addEventListener('unload', stay); const heard = () => globalThis.removeEventListener('unload', stay);
  opening = new Promise((ok, no) => {
    const r = indexedDB.open(NAME, 2); r.onupgradeneeded = () => { for (const s of ['spaces', 'changes', 'kv', 'parts']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; ok(r.result); }; r.onerror = () => no(r.error);
  }).catch((e) => { opening = null; throw e; });
  opening.then(heard, heard); return opening;
};
/** When this disk can be read. */
export const opened = async () => { await base(); };
const run = async (stores, mode, work, how) => { const db = await base(); return new Promise((ok, no) => { const all = [stores].flat(), tx = db.transaction(all, mode, how), r = work(...all.map((s) => tx.objectStore(s))); tx.oncomplete = () => ok(r?.result); tx.onerror = tx.onabort = () => no(tx.error ?? Error('The browser could not save.')); }); };
export const kv = { get: (k) => run('kv', 'readonly', (s) => s.get(k)), set: (k, v) => run('kv', 'readwrite', (s) => s.put(v, k)),
  // A slow sign-in must not overwrite a newer choice in another tab. Read
  // both settings and conditionally write inside the same transaction.
  chooseOnline: (id, was, signal) => run('kv', 'readwrite', (s) => {
    const choice = s.get('model'), policy = s.get('modelPolicy');
    policy.onsuccess = () => {
      if (!signal.aborted && (choice.result ?? null) === was && !policy.result?.localOnly) s.put(id, 'model');
    };
  }),
  /** Changes a value in one step, so two tabs never undo each other. Gives back what it is now.
   * @template T
   * @param {string} k @param {(old: T | undefined) => T} change @returns {Promise<T>} */
  change: async (k, change) => { let now; await run('kv', 'readwrite', (s) => { const r = s.get(k); r.onsuccess = () => { now = change(r.result); s.put(now, k); }; return r; }); return now; } };
export const spaces = {
  get: (address) => run('spaces', 'readonly', (s) => s.get(address)), all: () => run('spaces', 'readonly', (s) => s.getAll()),
  /** Changes a record in one step, so two tabs never undo each other. */
  update: (address, change) => run('spaces', 'readwrite', (s) => { const r = s.get(address); r.onsuccess = () => { const next = change(r.result ?? null); if (next) s.put(next, address); }; return r; }),
  remove: async (address) => { for (const store of ['changes', 'parts']) await run(store, 'readwrite', (s) => s.delete(IDBKeyRange.bound([address, ''], [address, '\uffff']))); await packsFor(address).drop(); await trailsFor(address).clear(); await run('kv', 'readwrite', (s) => s.delete('notes:' + address)); await run('spaces', 'readwrite', (s) => s.delete(address)); try { for (const k of ['notes:', 'starts:']) localStorage.removeItem(k + address); } catch { /* it may not */ } await dropped.add(address); },
};
/** Canvases that somebody has deleted here. What comes along by itself from another address (web/moved.mjs) leaves them out, until they are wanted again: `back` is given the address, or how it begins. */
export const dropped = {
  all: async () => new Set((await kv.get('dropped')) ?? []), add: (address) => kv.change('dropped', (l) => [...new Set([...(l ?? []), address])].slice(-1000)),
  back: async (start) => { if ([...(await dropped.all())].some((a) => a.startsWith(start))) await kv.change('dropped', (l) => (l ?? []).filter((a) => !a.startsWith(start))); },
};
/** Parts of files. The disk itself is asked which ones are here, each time: other tabs bring some and throw some away too, and what one of them remembered would soon be wrong. */
const partsFor = (address) => ({
  get: async (h) => (await run('parts', 'readonly', (s) => s.get([address, h]))) ?? null, put: (h, bytes) => run('parts', 'readwrite', (s) => s.put(bytes, [address, h])),
  has: async (list) => { if (!list.length) return []; const sorted = [...list].sort(), have = new Set((await run('parts', 'readonly', (s) => s.getAllKeys(IDBKeyRange.bound([address, sorted[0]], [address, sorted.at(-1)])))).map((k) => k[1])); return list.filter((h) => have.has(h)); },
  drop: (list) => run('parts', 'readwrite', (s) => { for (const h of list) s.delete([address, h]); }),
});
/** Changes that were opened here before, many in a piece (core/packs.mjs). They lie among the settings: a place of their own would be one that a tab with an older version of this page does not know of. */
const packed = (address) => IDBKeyRange.bound(`pack:${address}:`, `pack:${address}:\uffff`), packsFor = (address) => ({
  all: () => run('kv', 'readonly', (s) => s.getAll(packed(address))), put: (name, bytes) => run('kv', 'readwrite', (s) => s.put(bytes, `pack:${address}:${name}`)), drop: () => run('kv', 'readwrite', (s) => s.delete(packed(address))),
});
/** How requests of this person were worked out (canvas/trail.mjs). Each goes by the moment it was first written down, so the oldest come first and are the first to go. */
const trailed = (address) => IDBKeyRange.bound(`trail:${address}:`, `trail:${address}:\uffff`), trailsFor = (address) => {
  const keys = () => run('kv', 'readonly', (s) => s.getAllKeys(trailed(address))), idOf = (key) => key.slice(key.lastIndexOf(':') + 1), find = async (id) => (await keys()).find((k) => idOf(k) === id);
  return {
    ids: async () => (await keys()).map(idOf), get: async (id) => { const key = await find(id); return key ? kv.get(key) : null; }, clear: () => run('kv', 'readwrite', (s) => s.delete(trailed(address))),
    put: (id, steps, most) => run('kv', 'readwrite', (s) => { s.getAllKeys(trailed(address)).onsuccess = (e) => { const all = e.target.result, key = all.find((k) => idOf(k) === id); s.put(steps, key ?? `trail:${address}:${String(Date.now()).padStart(14, '0')}:${id}`); if (!key) for (const k of all.slice(0, Math.max(0, all.length + 1 - most))) s.delete(k); }; }),
    drop: async (id) => { const key = await find(id); if (key) await run('kv', 'readwrite', (s) => s.delete(key)); },
  };
};
/** Where the names of changes are parted, so that a long history comes in several pieces and the page can breathe in between. */
const EDGES = ['', '7', 'F', 'N', 'V', 'd', 'l', 't', '\uffff'];
export const storeFor = (address) => ({ parts: partsFor(address), packs: packsFor(address), trails: trailsFor(address),
  load: async () => { const got = []; await run('changes', 'readonly', (s) => { for (let i = 1; i < EDGES.length; i++) s.getAll(IDBKeyRange.bound([address, EDGES[i - 1]], [address, EDGES[i]], false, true)).onsuccess = (e) => got.push(e.target.result); }); return got.flat(); },
  add: (list) => run(list.some((e) => e.bare) ? ['changes', 'kv'] : 'changes', 'readwrite', (s, kv) => { for (const e of list) s.put(e.s, [address, e.id]); kv?.delete(packed(address)); kv?.delete(trailed(address)); }, { durability: 'strict' }), // what is erased goes from everywhere in one step
  cursors: async () => (await spaces.get(address))?.cursors ?? {},
  setCursor: (log, n) => spaces.update(address, (r) => (r ? { ...r, cursors: { ...r.cursors, [log]: n } } : null)),
});
/** All that lies here, by its key, as it is: for the day this page gets another address (see web/moved.mjs). */
export const shelves = { keys: (store) => run(store, 'readonly', (s) => s.getAllKeys()), values: async (store, keys) => {
  if (!keys.length) return [];
  let reads;
  await run(store, 'readonly', (s) => { reads = keys.map((key) => s.get(key)); });
  return reads.map((r) => r.result);
}, put: (store, keys, values) => run(store, 'readwrite', (s) => { keys.forEach((k, i) => s.put(values[i], k)); }, { durability: 'strict' }) };
/** This person's own notes about one canvas: what they allowed, where they were looking. When a page goes away, nothing gets done any more that has to wait for an answer, as every change to a value on this
 * disk has to. So what is new then (see notes.mjs) is laid aside where writing is done at once, and is put in its place before anything else is done with the notes. */
export const notesFor = (address) => {
  const key = 'notes:' + address, aside = () => { try { return localStorage.getItem(key); } catch { return null; } };
  const up = async () => { const left = aside(); if (!left) return; let d; try { d = JSON.parse(left); } catch { /* interrupted write */ } if (d?.parts) await kv.change(key, (n) => noted(n, d)); if (aside() === left) localStorage.removeItem(key); };
  const going = 'starts:' + address, starts = { all: () => { try { return JSON.parse(localStorage.getItem(going)) ?? {}; } catch { return {}; } }, set: (page, ids) => { const { [page]: _, ...rest } = starts.all(), all = ids.length ? { ...rest, [page]: { ids, at: Date.now() } } : rest; try { if (Object.keys(all).length) localStorage.setItem(going, JSON.stringify(all)); else localStorage.removeItem(going); } catch { /* there is no room for it, or none at all */ } } }; // { page: the tools it is starting, and since when }: see Canvas.starting
  return { starts, get: async () => { await up(); return (await kv.get(key)) ?? {}; }, change: async (how) => { await up(); return kv.change(key, how); }, leave: (d) => { try { localStorage.setItem(key, JSON.stringify(both(JSON.parse(aside()), d))); } catch { /* there is no room for it, or none at all */ } } }; // another tab may have laid something there just before, when a whole window is closed
};
