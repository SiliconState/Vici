// Keep names and IDs in the sealed records. Manifest entries follow the same
// oldest-first order as State.list('file'), not the order of retrieval.
import { b64, unb64 } from '../core/bytes.mjs';
import { sha256 } from '../core/crypto.mjs';
import { partsOf } from '../core/files.mjs';

const valid = (file, parts) => parts.length && parts.length === file.parts.length && typeof file.key === 'string';
const matches = async (h, bytes) => b64(await sha256(bytes)) === h;
export async function packFiles(space, room = 250_000_000) {
  const files = space.state.list('file'), taken = new Set(), bits = [], entries = new Array(files.length);
  const order = [...files.keys()].sort((i, j) => files[i].size - files[j].size);
  for (const i of order) {
    const file = files[i], parts = partsOf(file), mine = new Map();
    let size = 0, reason = valid(file, parts) ? null : 'invalid file record';
    if (!reason && file.size > room && !parts.some((h) => taken.has(h))) reason = 'too large';
    if (!reason) for (const h of parts) {
      if (taken.has(h) || mine.has(h)) continue;
      const bytes = (await space.store.parts.get(h).catch(() => null)) ?? (await space.files.fetch(h).catch(() => null));
      if (!bytes) { reason = 'unavailable'; break; }
      if (!await matches(h, bytes)) { reason = 'damaged part'; break; }
      const encoded = b64(bytes); size += encoded.length;
      if (size > room) { reason = 'too large'; break; }
      mine.set(h, encoded);
    }
    entries[i] = reason ?? 'included';
    if (reason) continue;
    for (const [h, s] of mine) { bits.push(`${taken.size ? ',' : ''}"${h}":"${s}"`); taken.add(h); }
    room -= size;
  }
  return { bits, entries, files };
}

// Trust the restored history for the list of required parts, not the manifest.
// Check old copies too. No writes until all included parts have been checked.
export async function verifyFiles(history, copy) {
  const files = history.state.list('file'), parts = copy.parts ?? {}, checked = new Set(), missing = [];
  const manifest = copy.manifest;
  if (manifest && (manifest.version !== 1 || manifest.changes !== history.log.size || !Array.isArray(manifest.files) || manifest.files.length !== files.length)) throw Error('The backup does not match its history.');
  for (const [i, file] of files.entries()) {
    const hashes = partsOf(file);
    let whole = !!valid(file, hashes);
    for (const h of hashes) {
      if (checked.has(h)) continue;
      if (typeof parts[h] !== 'string') { whole = false; continue; }
      if (!await matches(h, unb64(parts[h]))) throw Error('A file part is damaged. Use another copy.');
      checked.add(h);
    }
    if (whole) continue;
    if (manifest?.files[i] === 'included') throw Error('The backup is missing a file it says it includes.');
    missing.push(file);
  }
  return { missing, async store(to) {
    for (const h of checked) await to.put(h, unb64(parts[h]));
  } };
}
