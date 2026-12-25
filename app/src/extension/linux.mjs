// The Linux that Wasm Spindle carries, for pieces: a real one, compiled to WebAssembly, that runs inside this browser and can
// reach neither this computer nor the web. Files a command leaves in its folder are there for the next one of the same tool, and for no other tool.
import { linuxRunner } from 'spindle/linux-runner.mjs';
import { objectDigest } from 'spindle/linux-workspace.mjs';
/** How much a tool may leave there: beyond that, what a command wrote last is not kept. */
const ROOM = 64_000_000;
let it = null;
function folder(session) {
  let line = Promise.resolve(); const files = new Map(), bytes = new Map(); const links = new Map(), folders = new Set();
  const run = async (command, check) => {
    await check?.(); // a previous command in this folder may have taken minutes
    const full = [], was = new Map(files); it ??= linuxRunner(); const r = await it.run({ session, command, timeoutS: 120, network: false, links: [...links.values()], directories: [...folders], files: [...files].map(([path, f]) => ({ path, ...f })), read: (object) => bytes.get(object) ?? new Uint8Array() });
    const name = (x) => (typeof x === 'string' ? x : x.path), writes = (r.writes ?? []).map((w) => ({ ...w, b: w.content instanceof Uint8Array ? w.content : new Uint8Array(w.content) }));
    for (const path of [...(r.deletes ?? []), ...[...writes, ...(r.links ?? []), ...(r.directories ?? [])].map(name)]) { files.delete(path); links.delete(path); folders.delete(path); } // first of all: a file that was only renamed must not take its room twice
    const fits = (n) => n + [...files.values()].reduce((n, f) => n + f.size, 0) <= ROOM;
    for (const w of writes.sort((a, b) => a.b.length - b.b.length)) {
      if (!fits(w.b.length)) { full.push(w.path); const old = was.get(w.path); if (old && fits(old.size)) files.set(w.path, old); continue; } // what stood there before stays
      const object = await objectDigest(w.b); bytes.set(object, w.b); files.set(w.path, { size: w.b.length, executable: Boolean(w.executable), object });
    }
    for (const l of r.links ?? []) links.set(l.path, l); for (const d of r.directories ?? []) folders.add(name(d)); const mine = new Set([...files.values()].map((f) => f.object)); for (const o of bytes.keys()) if (!mine.has(o)) bytes.delete(o);
    return { ok: Boolean(r.success), output: (String(r.output ?? '') || (r.failure ?? '')) + (full.length ? `\n${full.join(', ')} ${full.length > 1 ? 'were' : 'was'} not kept: a tool's folder holds ${ROOM / 1e6} MB.` : ''), code: r.code ?? (r.success ? 0 : 1) };
  };
  return (command, check) => { const p = line.then(() => run(command, check)); line = p.catch(() => {}); return p; };
}
/** One folder for each tool of each canvas. */
export function linux() { const all = new Map(); return (command, whose = '', check = null) => { if (!all.has(whose)) all.set(whose, folder(`canvas-${all.size}-${crypto.randomUUID().slice(0, 8)}`)); return all.get(whose)(command, check); }; }
