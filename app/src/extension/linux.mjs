// The Linux that Wasm Spindle carries, for pieces: a real one, compiled to WebAssembly, that runs inside this browser and can
// reach neither this computer nor the web. Files a command leaves in its folder are there for the next one of the same tool, and for no other tool.
import { linuxRunner } from 'spindle/linux-runner.mjs';
import { objectDigest } from 'spindle/linux-workspace.mjs';
/** How much a tool may leave there: beyond that, what a command wrote last is not kept. */
const ROOM = 64_000_000;
let it = null;
function folder(session) {
  let line = Promise.resolve(); const files = new Map(), bytes = new Map(); let links = [], folders = [];
  const run = async (command) => {
    let full = null; it ??= linuxRunner(); const r = await it.run({ session, command, timeoutS: 120, network: false, links, directories: folders, files: [...files].map(([path, f]) => ({ path, ...f })), read: (object) => bytes.get(object) ?? new Uint8Array() });
    for (const w of r.writes ?? []) { const b = w.content instanceof Uint8Array ? w.content : new Uint8Array(w.content); if (b.length + [...files].reduce((n, [path, f]) => n + (path === w.path ? 0 : f.size), 0) > ROOM) { files.delete(w.path); full = w.path; continue; } const object = await objectDigest(b); bytes.set(object, b); files.set(w.path, { size: b.length, executable: Boolean(w.executable), object }); }
    for (const path of r.deletes ?? []) files.delete(path); const mine = new Set([...files.values()].map((f) => f.object)); for (const o of bytes.keys()) if (!mine.has(o)) bytes.delete(o);
    const name = (x) => (typeof x === 'string' ? x : x.path); if (r.links?.length) links = [...links.filter((l) => !r.links.some((n) => n.path === l.path)), ...r.links]; if (r.directories?.length) folders = [...new Set([...folders.map(name), ...r.directories.map(name)])];
    return { ok: Boolean(r.success), output: (String(r.output ?? '') || (r.failure ?? '')) + (full ? `\n${full} was not kept: a tool's folder holds ${ROOM / 1e6} MB.` : ''), code: r.code ?? (r.success ? 0 : 1) };
  };
  return (command) => { const p = line.then(() => run(command)); line = p.catch(() => {}); return p; };
}
/** One folder for each tool of each canvas. */
export function linux() { const all = new Map(); return (command, whose = '') => { if (!all.has(whose)) all.set(whose, folder(`canvas-${all.size}-${crypto.randomUUID().slice(0, 8)}`)); return all.get(whose)(command); }; }
