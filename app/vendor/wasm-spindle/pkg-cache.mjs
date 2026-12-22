// OPFS-backed package download cache (.cache/npm and .cache/pip) for Wasm Linux.
// Package tarballs and wheels survive the 10-minute idle worker shutdown and browser
// restarts without polluting thread workspaces, histories, or .spindle exports.
// Best-effort: silently no-ops in environments without OPFS (Node tests).

const ROOT_DIR = 'pkg-cache';
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const MAX_ENTRY_BYTES = 16 * 1024 * 1024;
const CACHED_PREFIXES = ['.cache/npm/', '.cache/pip/'];
const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;

function isCachedPath(path) {
  return CACHED_PREFIXES.some((prefix) => path.startsWith(prefix));
}

function safeParts(path) {
  const parts = path.split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '.' || p === '..' || p.includes('\0'))) return null;
  return parts;
}

async function openRoot(create = false) {
  const storage = globalThis.navigator?.storage;
  if (!storage?.getDirectory) return null;
  try {
    const root = await storage.getDirectory();
    return await root.getDirectoryHandle(ROOT_DIR, { create });
  } catch {
    return null;
  }
}

/** Walks the OPFS pkg-cache directory tree and yields { path, size, handle }. */
async function listOpfsEntries(dir, prefix = '', out = []) {
  for await (const [name, handle] of dir.entries()) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === 'directory') {
      await listOpfsEntries(handle, path, out);
    } else if (handle.kind === 'file') {
      try {
        const file = await handle.getFile();
        out.push({ path, size: file.size, mtime: file.lastModified ?? 0, handle });
      } catch {}
    }
  }
  return out;
}

/** Hydrates any OPFS-persisted .cache/npm and .cache/pip files into a workspace copy
 * if the copy does not already contain them (e.g. cold boot or after idle shutdown). */
export async function hydratePkgCache(workspaces, copy) {
  if (!workspaces || !copy) return 0;
  const dir = await openRoot(false);
  if (!dir) return 0;
  let restored = 0;
  try {
    const entries = await listOpfsEntries(dir);
    for (const entry of entries) {
      if (!isCachedPath(entry.path) || copy.placed?.has(entry.path)) continue;
      if (entry.size > MAX_ENTRY_BYTES) continue;
      try {
        const file = await entry.handle.getFile();
        const bytes = new Uint8Array(await file.arrayBuffer());
        await workspaces.put(copy, entry.path, bytes);
        restored += 1;
      } catch {}
    }
  } catch {}
  return restored;
}

/** Saves newly created .cache/npm and .cache/pip files from a kept workspace copy into
 * OPFS asynchronously, enforcing MAX_TOTAL_BYTES via oldest-first eviction. */
let persisting = false;
export async function persistPkgCache(workspaces, session) {
  if (persisting) return 0;
  persisting = true;
  try {
    return await persistPkgCacheInner(workspaces, session);
  } finally {
    persisting = false;
  }
}

async function persistPkgCacheInner(workspaces, session) {
  const kept = workspaces?.kept?.get(session);
  if (!kept) return 0;
  const fs = workspaces.fs;
  const candidates = [];
  for (const [path, entry] of kept.files) {
    if (!isCachedPath(path)) continue;
    const inode = fs.inodes[entry.id];
    if (!inode || (inode.mode & S_IFMT) !== S_IFREG) continue;
    if (inode.size <= 0 || inode.size > MAX_ENTRY_BYTES) continue;
    candidates.push({ path, id: entry.id, size: inode.size });
  }
  if (!candidates.length) return 0;
  const root = await openRoot(true);
  if (!root) return 0;
  const existing = await listOpfsEntries(root);
  const existingByPath = new Map(existing.map((e) => [e.path, e]));
  let totalBytes = existing.reduce((sum, e) => sum + e.size, 0);
  let saved = 0;
  for (const item of candidates) {
    const prev = existingByPath.get(item.path);
    if (prev && prev.size === item.size) continue;
    const parts = safeParts(item.path);
    if (!parts) continue;
    const inode = fs.inodes[item.id];
    if (!inode || (inode.mode & S_IFMT) !== S_IFREG || inode.size !== item.size) continue;
    let bytes;
    try {
      bytes = await fs.get_data(item.id, 0, item.size);
    } catch {
      continue;
    }
    if (!bytes?.length) continue;
    const delta = bytes.length - (prev?.size ?? 0);
    // Evict oldest entries if adding this file exceeds MAX_TOTAL_BYTES.
    if (totalBytes + delta > MAX_TOTAL_BYTES) {
      const oldest = [...existingByPath.values()].sort((a, b) => a.mtime - b.mtime);
      for (const victim of oldest) {
        if (totalBytes + delta <= MAX_TOTAL_BYTES) break;
        if (victim.path === item.path) continue;
        await removeOpfsPath(root, victim.path);
        existingByPath.delete(victim.path);
        totalBytes = Math.max(0, totalBytes - victim.size);
      }
    }
    if (totalBytes + delta > MAX_TOTAL_BYTES) continue;
    try {
      let cur = root;
      for (let i = 0; i < parts.length - 1; i++) {
        cur = await cur.getDirectoryHandle(parts[i], { create: true });
      }
      const fh = await cur.getFileHandle(parts.at(-1), { create: true });
      const writable = await fh.createWritable();
      await writable.write(bytes);
      await writable.close();
      totalBytes += bytes.length - (prev?.size ?? 0);
      existingByPath.set(item.path, { path: item.path, size: bytes.length, mtime: Date.now(), handle: fh });
      saved += 1;
    } catch {}
  }
  return saved;
}

async function removeOpfsPath(root, path) {
  const parts = safeParts(path);
  if (!parts) return;
  try {
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      cur = await cur.getDirectoryHandle(parts[i], { create: false });
    }
    await cur.removeEntry(parts.at(-1));
  } catch {}
}

/** Total bytes currently held in the OPFS package cache (for Settings -> Storage). */
export async function pkgCacheSize() {
  const dir = await openRoot(false);
  if (!dir) return 0;
  try {
    const entries = await listOpfsEntries(dir);
    return entries.reduce((sum, e) => sum + e.size, 0);
  } catch {
    return 0;
  }
}

/** Clears the OPFS package cache cleanly. */
export async function clearPkgCache() {
  const storage = globalThis.navigator?.storage;
  if (!storage?.getDirectory) return false;
  try {
    const root = await storage.getDirectory();
    await root.removeEntry(ROOT_DIR, { recursive: true });
    return true;
  } catch {
    return false;
  }
}
