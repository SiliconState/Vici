// This browser's own disk. Changes are kept sealed and under their own names, so several tabs can save the same one without harm.
import { both, noted } from './notes.mjs';
const NAME = 'canvases'; let opening = null;
const base = () => (opening ??= new Promise((ok, no) => { const r = indexedDB.open(NAME, 2); r.onupgradeneeded = () => { for (const s of ['spaces', 'changes', 'kv', 'parts']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); }; r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; ok(r.result); }; r.onerror = () => no(r.error); }).catch((e) => { opening = null; throw e; }));
const run = async (store, mode, work, how) => { const db = await base(); return new Promise((ok, no) => { const tx = db.transaction(store, mode, how), r = work(tx.objectStore(store)); tx.oncomplete = () => ok(r?.result); tx.onerror = tx.onabort = () => no(tx.error ?? Error('The browser could not save.')); }); };
export const kv = { get: (k) => run('kv', 'readonly', (s) => s.get(k)), set: (k, v) => run('kv', 'readwrite', (s) => s.put(v, k)),
  /** Changes a value in one step, so two tabs never undo each other. Gives back what it is now. */
  change: async (k, change) => { let now; await run('kv', 'readwrite', (s) => { const r = s.get(k); r.onsuccess = () => { now = change(r.result); s.put(now, k); }; return r; }); return now; } };
export const spaces = {
  get: (address) => run('spaces', 'readonly', (s) => s.get(address)), all: () => run('spaces', 'readonly', (s) => s.getAll()),
  /** Changes a record in one step, so two tabs never undo each other. */
  update: (address, change) => run('spaces', 'readwrite', (s) => { const r = s.get(address); r.onsuccess = () => { const next = change(r.result ?? null); if (next) s.put(next, address); }; return r; }),
  remove: async (address) => { for (const store of ['changes', 'parts']) await run(store, 'readwrite', (s) => s.delete(IDBKeyRange.bound([address, ''], [address, '\uffff']))); await run('spaces', 'readwrite', (s) => s.delete(address)); try { localStorage.removeItem('notes:' + address); } catch { /* it may not */ } await dropped.add(address); },
};
/** Canvases that somebody has deleted here. What comes along by itself from another address (web/moved.mjs) leaves them out, until they are wanted again: `back` is given the address, or how it begins. */
export const dropped = {
  all: async () => new Set((await kv.get('dropped')) ?? []), add: (address) => kv.change('dropped', (l) => [...new Set([...(l ?? []), address])].slice(-1000)),
  back: async (start) => { if ([...(await dropped.all())].some((a) => a.startsWith(start))) await kv.change('dropped', (l) => (l ?? []).filter((a) => !a.startsWith(start))); },
};
/** Parts of files. Which ones are here is remembered, so that asking about thousands of them is quick. */
function partsFor(address) {
  let known = null; const all = () => (known ??= run('parts', 'readonly', (s) => s.getAllKeys(IDBKeyRange.bound([address, ''], [address, '\uffff']))).then((keys) => new Set(keys.map((k) => k[1]))));
  return { get: async (h) => (await run('parts', 'readonly', (s) => s.get([address, h]))) ?? null, put: async (h, bytes) => { await run('parts', 'readwrite', (s) => s.put(bytes, [address, h])); (await all()).add(h); }, has: async (list) => { const have = await all(); return list.filter((h) => have.has(h)); }, drop: async (list) => { await run('parts', 'readwrite', (s) => { for (const h of list) s.delete([address, h]); }); const have = await all(); for (const h of list) have.delete(h); } };
}
export const storeFor = (address) => ({ parts: partsFor(address),
  load: () => run('changes', 'readonly', (s) => s.getAll(IDBKeyRange.bound([address, ''], [address, '\uffff']))),
  add: (list) => run('changes', 'readwrite', (s) => { for (const e of list) s.put(e.s, [address, e.id]); }, { durability: 'strict' }),
  cursors: async () => (await spaces.get(address))?.cursors ?? {},
  setCursor: (log, n) => spaces.update(address, (r) => (r ? { ...r, cursors: { ...r.cursors, [log]: n } } : null)),
});
/** All that lies here, by its key, as it is: for the day this page gets another address (see web/moved.mjs). */
export const shelves = { keys: (store) => run(store, 'readonly', (s) => s.getAllKeys()), values: (store, keys) => Promise.all(keys.map((k) => run(store, 'readonly', (s) => s.get(k)))), put: (store, keys, values) => run(store, 'readwrite', (s) => { keys.forEach((k, i) => s.put(values[i], k)); }, { durability: 'strict' }) };
/** This person's own notes about one canvas: what they allowed, where they were looking. When a page goes away, nothing gets done any more that has to wait for an answer, as every change to a value on this
 * disk has to. So what is new then (see notes.mjs) is laid aside where writing is done at once, and is put in its place before anything else is done with the notes. */
export const notesFor = (address) => {
  const key = 'notes:' + address, aside = () => { try { return localStorage.getItem(key); } catch { return null; } };
  const up = async () => { const left = aside(); if (!left) return; const d = JSON.parse(left); await kv.change(key, (n) => noted(n, d)); if (aside() === left) localStorage.removeItem(key); };
  return { get: async () => { await up(); return (await kv.get(key)) ?? {}; }, change: async (how) => { await up(); return kv.change(key, how); }, leave: (d) => { try { localStorage.setItem(key, JSON.stringify(both(JSON.parse(aside()), d))); } catch { /* there is no room for it, or none at all */ } } }; // another tab may have laid something there just before, when a whole window is closed
};
