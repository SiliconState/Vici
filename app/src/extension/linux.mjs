// The Linux that Wasm Spindle carries, for pieces: a real one, compiled to WebAssembly, that runs inside this browser and can
// reach neither this computer nor the web. Files a command leaves in its folder are there for the next one.
import { linuxRunner } from 'spindle/linux-runner.mjs';
import { objectDigest } from 'spindle/linux-workspace.mjs';
export function linux(session) {
  let it = null, line = Promise.resolve(); const files = new Map(), bytes = new Map(); let links = [], folders = [];
  const run = async (command) => {
    it ??= linuxRunner(); const r = await it.run({ session, command, timeoutS: 120, network: false, links, directories: folders, files: [...files].map(([path, f]) => ({ path, ...f })), read: (object) => bytes.get(object) ?? new Uint8Array() });
    for (const w of r.writes ?? []) { const b = w.content instanceof Uint8Array ? w.content : new Uint8Array(w.content), object = await objectDigest(b); bytes.set(object, b); files.set(w.path, { size: b.length, executable: Boolean(w.executable), object }); }
    for (const path of r.deletes ?? []) files.delete(path); const mine = new Set([...files.values()].map((f) => f.object)); for (const o of bytes.keys()) if (!mine.has(o)) bytes.delete(o);
    const name = (x) => (typeof x === 'string' ? x : x.path); if (r.links?.length) links = [...links.filter((l) => !r.links.some((n) => n.path === l.path)), ...r.links]; if (r.directories?.length) folders = [...new Set([...folders.map(name), ...r.directories.map(name)])];
    return { ok: Boolean(r.success), output: String(r.output ?? '') || (r.failure ?? ''), code: r.code ?? (r.success ? 0 : 1) };
  };
  return (command) => { const p = line.then(() => run(command)); line = p.catch(() => {}); return p; };
}
