// This browser's own disk. Changes are kept sealed and under their own names, so several tabs can save the same one without harm.
const NAME = 'space-canvas'; let opening = null;
const base = () => (opening ??= new Promise((ok, no) => { const r = indexedDB.open(NAME, 1); r.onupgradeneeded = () => { for (const s of ['spaces', 'changes', 'kv']) r.result.createObjectStore(s); }; r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; ok(r.result); }; r.onerror = () => no(r.error); }).catch((e) => { opening = null; throw e; }));
const run = async (store, mode, work, how) => { const db = await base(); return new Promise((ok, no) => { const tx = db.transaction(store, mode, how), r = work(tx.objectStore(store)); tx.oncomplete = () => ok(r?.result); tx.onerror = tx.onabort = () => no(tx.error ?? Error('The browser could not save.')); }); };
export const kv = { get: (k) => run('kv', 'readonly', (s) => s.get(k)), set: (k, v) => run('kv', 'readwrite', (s) => s.put(v, k)),
  /** Changes a value in one step, so two tabs never undo each other. Gives back what it is now. */
  change: async (k, change) => { let now; await run('kv', 'readwrite', (s) => { const r = s.get(k); r.onsuccess = () => { now = change(r.result); s.put(now, k); }; return r; }); return now; } };
export const spaces = {
  get: (address) => run('spaces', 'readonly', (s) => s.get(address)), all: () => run('spaces', 'readonly', (s) => s.getAll()),
  /** Changes a record in one step, so two tabs never undo each other. */
  update: (address, change) => run('spaces', 'readwrite', (s) => { const r = s.get(address); r.onsuccess = () => { const next = change(r.result ?? null); if (next) s.put(next, address); }; return r; }),
  remove: async (address) => { await run('changes', 'readwrite', (s) => s.delete(IDBKeyRange.bound([address, ''], [address, '\uffff']))); await run('spaces', 'readwrite', (s) => s.delete(address)); },
};
export const storeFor = (address) => ({
  load: () => run('changes', 'readonly', (s) => s.getAll(IDBKeyRange.bound([address, ''], [address, '\uffff']))),
  add: (list) => run('changes', 'readwrite', (s) => { for (const e of list) s.put(e.s, [address, e.id]); }, { durability: 'strict' }),
  cursors: async () => (await spaces.get(address))?.cursors ?? {},
  setCursor: (log, n) => spaces.update(address, (r) => (r ? { ...r, cursors: { ...r.cursors, [log]: n } } : null)),
});
/** This person's own notes about one canvas: what they allowed, where they were looking. */
export const notesFor = (address) => ({ get: async () => (await kv.get('notes:' + address)) ?? {}, change: (how) => kv.change('notes:' + address, how) });
