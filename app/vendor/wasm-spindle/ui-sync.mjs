// Recursive folder drag-and-drop (webkitGetAsEntry) and Local Directory Sync
// (File System Access API showDirectoryPicker) with mandatory Myers diff approval
// before writing any workspace changes back to the user's disk.
import { renderDiffNode } from './diff.mjs';

const IGNORED_DIRS = new Set([
  '.git', 'node_modules', '__pycache__', '.venv', 'venv', '.pytest_cache',
  '.mypy_cache', '.cache', '.next', '.nuxt', 'target', 'dist', '.idea', '.vscode',
]);
const IGNORED_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);
const MAX_IMPORT_FILES = 2000;
const MAX_IMPORT_BYTES = 32 * 1024 * 1024;
const MAX_SINGLE_FILE = 8 * 1024 * 1024;

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** Reads all entries from a FileSystemDirectoryReader (Chrome returns <=100 per batch). */
function readAllEntries(reader) {
  return new Promise((resolve, reject) => {
    const out = [];
    const next = () => {
      reader.readEntries((batch) => {
        if (!batch.length) resolve(out);
        else { out.push(...batch); next(); }
      }, reject);
    };
    next();
  });
}

function entryFile(entry) {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

/** Recursively extracts dropped files AND folders from a DragEvent DataTransfer.
 * Returns `{ files: [{ path, bytes, size, file }], skipped: number, truncated: boolean }`. */
export async function extractDroppedEntries(dataTransfer) {
  const files = [];
  let totalBytes = 0;
  let skipped = 0;
  let truncated = false;

  const items = [...(dataTransfer?.items ?? [])];
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter(Boolean);

  if (!entries.length) {
    // Fallback for plain FileList drops without directory entries.
    for (const file of [...(dataTransfer?.files ?? [])]) {
      if (files.length >= MAX_IMPORT_FILES || totalBytes + file.size > MAX_IMPORT_BYTES) {
        truncated = true;
        break;
      }
      if (IGNORED_FILES.has(file.name) || file.size > MAX_SINGLE_FILE) { skipped += 1; continue; }
      const bytes = new Uint8Array(await file.arrayBuffer());
      totalBytes += bytes.length;
      const path = (file.webkitRelativePath || file.name).replace(/^\/+/, '');
      files.push({ path, bytes, size: bytes.length, file });
    }
    return { files, skipped, truncated };
  }

  async function walk(entry, prefix) {
    if (truncated) return;
    const name = entry.name;
    if (entry.isDirectory) {
      if (IGNORED_DIRS.has(name)) { skipped += 1; return; }
      const children = await readAllEntries(entry.createReader());
      for (const child of children) {
        await walk(child, prefix ? `${prefix}/${name}` : name);
        if (truncated) return;
      }
      return;
    }
    if (IGNORED_FILES.has(name)) { skipped += 1; return; }
    if (files.length >= MAX_IMPORT_FILES) { truncated = true; return; }
    const file = await entryFile(entry);
    if (file.size > MAX_SINGLE_FILE) { skipped += 1; return; }
    if (totalBytes + file.size > MAX_IMPORT_BYTES) { truncated = true; return; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    totalBytes += bytes.length;
    const path = prefix ? `${prefix}/${name}` : name;
    files.push({ path, bytes, size: bytes.length, file });
  }

  for (const entry of entries) await walk(entry, '');
  return { files, skipped, truncated };
}

/** Recursively reads a File System Access DirectoryHandle into `{ path -> Uint8Array }`. */
async function readDirectoryHandle(dirHandle, prefix = '', state = { files: new Map(), total: 0, skipped: 0, truncated: false }) {
  for await (const [name, handle] of dirHandle.entries()) {
    if (state.truncated) break;
    if (handle.kind === 'directory') {
      if (IGNORED_DIRS.has(name)) { state.skipped += 1; continue; }
      await readDirectoryHandle(handle, prefix ? `${prefix}/${name}` : name, state);
      continue;
    }
    if (IGNORED_FILES.has(name)) { state.skipped += 1; continue; }
    if (state.files.size >= MAX_IMPORT_FILES) { state.truncated = true; break; }
    const file = await handle.getFile();
    if (file.size > MAX_SINGLE_FILE) { state.skipped += 1; continue; }
    if (state.total + file.size > MAX_IMPORT_BYTES) { state.truncated = true; break; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    state.total += bytes.length;
    state.files.set(prefix ? `${prefix}/${name}` : name, bytes);
  }
  return state;
}

function bytesEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function isLikelyBinary(bytes) {
  const n = Math.min(bytes.length, 4096);
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return true;
  return false;
}

/** Writes `bytes` to `relPath` inside `rootHandle`, creating intermediate directories. */
async function writeToHandle(rootHandle, relPath, bytes) {
  const parts = relPath.split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '.' || p === '..' || p.includes('\0'))) {
    throw new Error(`Unsafe relative path: ${relPath}`);
  }
  let dir = rootHandle;
  for (let i = 0; i < parts.length - 1; i++) {
    dir = await dir.getDirectoryHandle(parts[i], { create: true });
  }
  const fileHandle = await dir.getFileHandle(parts[parts.length - 1], { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(bytes);
  } finally {
    await writable.close();
  }
}

/** Deletes `relPath` from `rootHandle` if present. */
async function deleteFromHandle(rootHandle, relPath) {
  const parts = relPath.split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '.' || p === '..' || p.includes('\0'))) {
    throw new Error(`Unsafe relative path: ${relPath}`);
  }
  let dir = rootHandle;
  for (let i = 0; i < parts.length - 1; i++) {
    dir = await dir.getDirectoryHandle(parts[i]);
  }
  await dir.removeEntry(parts[parts.length - 1]);
}

/** Controller for linking a local disk folder to a thread and performing explicit
 * import + diff-approved export back to disk. */
export function createDirSyncController({ getThreadId, ask, toast, onWorkspaceChanged }) {
  /** Thread ID -> { handle, name } (kept in memory for this panel session). */
  const linked = new Map();
  const supported = typeof globalThis.showDirectoryPicker === 'function';

  function getLinked(id = getThreadId()) {
    return id ? linked.get(id) ?? null : null;
  }

  /** Prompts user to pick a local folder and imports its files into the workspace. */
  async function importFolder(id = getThreadId()) {
    if (!supported) {
      toast('Local folder sync requires a browser with File System Access support.');
      return null;
    }
    if (!id) {
      toast('Open or start a thread before importing a local folder.');
      return null;
    }
    let handle;
    try {
      handle = await globalThis.showDirectoryPicker({ mode: 'readwrite' });
    } catch (error) {
      if (error?.name === 'AbortError') return null;
      toast(`Could not open folder: ${error.message}`);
      return null;
    }
    toast(`Reading ${handle.name}…`);
    const read = await readDirectoryHandle(handle);
    if (!read.files.size) {
      toast(`${handle.name} has no importable files.`);
      linked.set(id, { handle, name: handle.name });
      return { name: handle.name, imported: 0 };
    }
    const payload = [...read.files.entries()].map(([path, bytes]) => ({ path, bytes }));
    await ask('importFiles', { id, files: payload }, 120_000);
    linked.set(id, { handle, name: handle.name });
    onWorkspaceChanged?.(id);
    const note = read.truncated ? ' (size/file cap reached)' : '';
    toast(`Imported ${payload.length} file${payload.length === 1 ? '' : 's'} from ${handle.name}${note}.`);
    return { name: handle.name, imported: payload.length };
  }

  /** Computes workspace-vs-disk diff and opens a modal Diff Approval Sheet before writing. */
  async function syncToDisk(id = getThreadId()) {
    if (!supported) {
      toast('Local folder sync requires a browser with File System Access support.');
      return;
    }
    if (!id) return;
    let link = linked.get(id);
    if (!link) {
      try {
        const handle = await globalThis.showDirectoryPicker({ mode: 'readwrite' });
        link = { handle, name: handle.name };
        linked.set(id, link);
      } catch (error) {
        if (error?.name !== 'AbortError') toast(`Could not open folder: ${error.message}`);
        return;
      }
    }
    if (typeof link.handle.requestPermission === 'function') {
      const perm = await link.handle.requestPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        toast(`Write permission to ${link.name} was not granted.`);
        return;
      }
    }
    toast(`Comparing workspace with ${link.name}…`);
    const [diskState, wsListing] = await Promise.all([
      readDirectoryHandle(link.handle),
      ask('files', { id }),
    ]);
    const wsFiles = new Map();
    for (const file of wsListing.files ?? []) {
      const res = await ask('read', { id, path: file.path });
      wsFiles.set(file.path, res.bytes instanceof Uint8Array ? res.bytes : new Uint8Array(res.bytes));
    }

    const decoder = new TextDecoder('utf-8', { fatal: false });
    const diffs = [];
    for (const [path, wsBytes] of wsFiles) {
      const diskBytes = diskState.files.get(path);
      if (!diskBytes) {
        const binary = isLikelyBinary(wsBytes);
        diffs.push({ path, status: 'create', wsBytes, before: '', after: binary ? '' : decoder.decode(wsBytes), binary, checked: true });
      } else if (!bytesEqual(diskBytes, wsBytes)) {
        const binary = isLikelyBinary(diskBytes) || isLikelyBinary(wsBytes);
        diffs.push({ path, status: 'update', wsBytes, before: binary ? '' : decoder.decode(diskBytes), after: binary ? '' : decoder.decode(wsBytes), binary, checked: true });
      }
    }
    for (const [path, diskBytes] of diskState.files) {
      if (!wsFiles.has(path)) {
        const binary = isLikelyBinary(diskBytes);
        // Deletions default unchecked for extra safety.
        diffs.push({ path, status: 'delete', wsBytes: null, before: binary ? '' : decoder.decode(diskBytes), after: '', binary, checked: false });
      }
    }
    diffs.sort((a, b) => a.path.localeCompare(b.path));

    if (!diffs.length) {
      toast(`${link.name} is already up to date with the workspace.`);
      return;
    }

    const approved = await showSyncApprovalDialog(link.name, diffs);
    if (!approved || !approved.length) return;

    let written = 0;
    let deleted = 0;
    const failed = [];
    for (const item of approved) {
      try {
        if (item.status === 'delete') {
          await deleteFromHandle(link.handle, item.path);
          deleted += 1;
        } else {
          await writeToHandle(link.handle, item.path, item.wsBytes);
          written += 1;
        }
      } catch (error) {
        failed.push(`${item.path} (${error.message})`);
      }
    }
    const parts = [];
    if (written) parts.push(`wrote ${written}`);
    if (deleted) parts.push(`deleted ${deleted}`);
    if (failed.length) parts.push(`${failed.length} failed`);
    toast(`Synced to ${link.name}: ${parts.join(', ')}.${failed.length ? ` First error: ${failed[0]}` : ''}`);
  }

  return { supported, getLinked, importFolder, syncToDisk };
}

function showSyncApprovalDialog(folderName, diffs) {
  return new Promise((resolve) => {
    const dialog = el('dialog', 'sync-dialog');
    dialog.setAttribute('aria-label', `Sync changes to ${folderName}`);
    const head = el('div', 'sheet-head');
    const titleWrap = el('div', 'menu-title');
    titleWrap.append(el('p', 'eyebrow', 'Local Directory Sync'), el('h2', '', `Write changes to ${folderName}`));
    const closeBtn = el('button', 'head-icon', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Cancel');
    head.append(titleWrap, closeBtn);

    const note = el('p', 'note', 'Review every file change below before writing to your computer. Deletions are unchecked by default.');
    const list = el('div', 'sync-diff-list');

    const applyBtn = el('button', 'primary', '');
    applyBtn.type = 'button';
    const cancelBtn = el('button', '', 'Cancel');
    cancelBtn.type = 'button';

    const updateCount = () => {
      const selected = diffs.filter((d) => d.checked).length;
      applyBtn.disabled = selected === 0;
      applyBtn.textContent = `Apply ${selected} change${selected === 1 ? '' : 's'} to disk`;
    };

    for (const item of diffs) {
      const card = el('details', 'change-card');
      card.open = diffs.length <= 5;
      const sum = el('summary', 'change-summary');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = item.checked;
      cb.onclick = (e) => e.stopPropagation();
      cb.onchange = () => { item.checked = cb.checked; updateCount(); };
      const badgeCls = item.status === 'create' ? 'new' : item.status === 'delete' ? 'deleted' : 'edited';
      sum.append(cb, el('span', `badge ${badgeCls}`, item.status), el('span', 'change-path mono', item.path));
      const body = el('div', 'change-body');
      body.append(item.binary ? el('p', 'note', `Binary file (${item.status})`) : renderDiffNode(item.path, item.before, item.after, { showPath: false, cls: 'input diff diff-view' }));
      card.append(sum, body);
      list.append(card);
    }
    updateCount();

    const foot = el('div', 'confirm-actions');
    foot.append(cancelBtn, applyBtn);
    dialog.append(head, note, list, foot);
    document.body.append(dialog);

    const finish = (out) => {
      dialog.close();
      dialog.remove();
      resolve(out);
    };
    closeBtn.onclick = () => finish(null);
    cancelBtn.onclick = () => finish(null);
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    applyBtn.onclick = () => finish(diffs.filter((d) => d.checked));
    dialog.showModal();
  });
}
