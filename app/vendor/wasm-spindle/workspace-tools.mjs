// Zero-boot store-native workspace tools (`list_files`, `glob`, `grep`, `read_output`)
// and direct user workspace/shell helpers for Wasm Spindle.
// All four agent tools execute directly against the thread's OPFS/SQLite store in <5ms
// without booting the Wasm Linux VM, dramatically speeding up code exploration.

const utf8Dec = new TextDecoder('utf-8', { fatal: false });
const utf8Enc = new TextEncoder();

/** Clean workspace-relative path normalization (rejects .., leading /, NUL). */
export function cleanWorkspacePath(raw) {
  if (typeof raw !== 'string') return null;
  let path = raw.trim().replace(/^\/workspace\//, '').replace(/^\.\//, '').replace(/\/+$/, '');
  if (!path || path.includes('\0') || path.startsWith('/')) return null;
  const parts = path.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..')) return null;
  return parts.join('/');
}

/** Compiles a standard glob pattern (*, **, ?, {a,b}) into a RegExp. */
function compileGlobFragment(p) {
  let src = '';
  let i = 0;
  while (i < p.length) {
    const ch = p[i];
    if (ch === '*') {
      if (p[i + 1] === '*') {
        if (p[i + 2] === '/') {
          src += '(?:.*/)?';
          i += 3;
        } else {
          src += '.*';
          i += 2;
        }
      } else {
        src += '[^/]*';
        i += 1;
      }
    } else if (ch === '?') {
      src += '[^/]';
      i += 1;
    } else if (ch === '{') {
      const end = p.indexOf('}', i + 1);
      if (end > i + 1) {
        const alts = p.slice(i + 1, end).split(',').map((a) => compileGlobFragment(a));
        src += `(?:${alts.join('|')})`;
        i = end + 1;
      } else {
        src += '\\{';
        i += 1;
      }
    } else if (/[.+^$|()[\]\\{}]/.test(ch)) {
      src += `\\${ch}`;
      i += 1;
    } else {
      src += ch;
      i += 1;
    }
  }
  return src;
}

export function globToRegExp(pattern) {
  const p = String(pattern ?? '').replace(/^\.\//, '').replace(/^\/+/, '');
  return new RegExp(`^${compileGlobFragment(p)}$`);
}

/** Ring buffer of truncated/long tool & bash outputs per session for `read_output`. */
export class OutputSpillStore {
  constructor(maxEntries = 32, maxEntryBytes = 4 * 1024 * 1024) {
    this.maxEntries = maxEntries;
    this.maxEntryBytes = maxEntryBytes;
    this.bySession = new Map();
    this.seq = 0;
  }

  record(session, label, text) {
    if (!session || typeof text !== 'string' || !text.length) return null;
    const key = `out-${++this.seq}`;
    const stored = text.length > this.maxEntryBytes ? text.slice(0, this.maxEntryBytes) : text;
    let map = this.bySession.get(session);
    if (!map) {
      map = new Map();
      this.bySession.set(session, map);
    }
    map.set(key, { id: key, label: String(label ?? 'output'), text: stored, created: Date.now() });
    while (map.size > this.maxEntries) map.delete(map.keys().next().value);
    return key;
  }

  get(session, artifact) {
    const map = this.bySession.get(session);
    if (!map || !map.size) return null;
    if (!artifact || artifact === 'latest') {
      const keys = [...map.keys()];
      return map.get(keys.at(-1)) ?? null;
    }
    return map.get(artifact) ?? null;
  }

  list(session) {
    const map = this.bySession.get(session);
    if (!map) return [];
    return [...map.values()].map(({ id, label, text }) => ({ id, label, bytes: text.length, lines: text.split('\n').length }));
  }

  forget(session) {
    this.bySession.delete(session);
  }
}

export const WORKSPACE_TOOL_DEFS = [
  {
    name: 'list_files',
    description:
      'List files and directories in the workspace instantly without starting Linux. Prefer this over `bash` ls/find/tree for inspecting project structure.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Optional subdirectory prefix (default: workspace root)' },
        recursive: { type: 'boolean', description: 'Include nested files recursively (default: true)' },
        include_hidden: { type: 'boolean', description: 'Include dotfiles/dotfolders (default: false)' },
        limit: { type: 'integer', description: 'Maximum entries to return (default: 300, max: 2000)' },
      },
      additionalProperties: false,
    },
    rerun: 'safe',
    maxOutput: 128 * 1024,
  },
  {
    name: 'glob',
    description:
      'Find workspace files matching a glob pattern (e.g. "src/**/*.ts", "*.{py,json}") instantly without starting Linux.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Glob pattern supporting *, **, ?, and {a,b}' },
        path: { type: 'string', description: 'Optional base directory prefix' },
        limit: { type: 'integer', description: 'Maximum matches (default: 200, max: 2000)' },
      },
      required: ['pattern'],
      additionalProperties: false,
    },
    rerun: 'safe',
    maxOutput: 128 * 1024,
  },
  {
    name: 'grep',
    description:
      'Search text files in the workspace for a regex or literal string instantly without starting Linux. Returns matching file:line:content lines.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Regular expression or literal text to search for' },
        path: { type: 'string', description: 'Optional file or directory prefix to search within' },
        glob: { type: 'string', description: 'Optional filename glob filter (e.g. "*.py" or "src/**/*.js")' },
        ignore_case: { type: 'boolean', description: 'Case-insensitive search (default: false)' },
        literal: { type: 'boolean', description: 'Treat pattern as literal substring rather than regex (default: false)' },
        max_matches: { type: 'integer', description: 'Maximum matching lines to return (default: 100, max: 500)' },
      },
      required: ['pattern'],
      additionalProperties: false,
    },
    rerun: 'safe',
    maxOutput: 256 * 1024,
  },
  {
    name: 'inspect_output',
    description:
      'Read lines or search within a saved/truncated command or tool output artifact from this thread without re-running the command.',
    inputSchema: {
      type: 'object',
      properties: {
        artifact: { type: 'string', description: 'Artifact id (or "latest" / omit for most recent saved output; pass "list" to list saved outputs)' },
        offset: { type: 'integer', description: '1-based starting line number (default: 1)' },
        limit: { type: 'integer', description: 'Number of lines to return (default: 200, max: 1000)' },
        tail: { type: 'integer', description: 'Read the last N lines instead of from offset' },
        find: { type: 'string', description: 'Filter to lines matching this substring (case-insensitive)' },
      },
      additionalProperties: false,
    },
    rerun: 'safe',
    maxOutput: 256 * 1024,
  },
  {
    name: 'bg_start',
    description:
      'Start a long-running background process (e.g. a Python/Node HTTP dev server, file watcher, or build) in this thread’s Linux workspace. Keeps running across tool calls; inspect logs with bg_read and stop with bg_stop. If it listens on a localhost port, the browser Preview tab can load it live.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to run in the background (e.g. "python3 -m http.server 8000")' },
        port: { type: 'integer', description: 'Optional localhost TCP port the server listens on (1024-65535) for live preview' },
        timeout_s: { type: 'integer', description: 'Maximum lifetime in seconds (default: 1800, max: 7200)' },
      },
      required: ['command'],
      additionalProperties: false,
    },
    rerun: 'no',
    maxOutput: 64 * 1024,
  },
  {
    name: 'bg_read',
    description:
      'Read recent stdout/stderr output, running status, and detected listening ports of a background job started with bg_start.',
    inputSchema: {
      type: 'object',
      properties: {
        job_id: { type: 'string', description: 'Job id returned by bg_start' },
        offset: { type: 'integer', description: 'Optional character offset returned as nextOffset by a previous bg_read call' },
      },
      required: ['job_id'],
      additionalProperties: false,
    },
    rerun: 'safe',
    maxOutput: 128 * 1024,
  },
  {
    name: 'bg_stop',
    description:
      'Stop a background job started with bg_start, return its final output, and commit any workspace files it created or modified.',
    inputSchema: {
      type: 'object',
      properties: {
        job_id: { type: 'string', description: 'Job id returned by bg_start' },
      },
      required: ['job_id'],
      additionalProperties: false,
    },
    rerun: 'no',
    maxOutput: 64 * 1024,
  },
];

const BINARY_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|ico|pdf|zip|gz|zst|xz|tar|wasm|mp3|mp4|webm|wav|ogg|woff2?|ttf|otf|docx|xlsx|pptx|sqlite|db|pyc)$/i;
const MAX_GREP_FILE = 2 * 1024 * 1024;
const MAX_GREP_TOTAL = 24 * 1024 * 1024;

/** Creates handlers for the zero-boot store-native workspace tools (`list_files`, `glob`,
 * `grep`, `read_output`). */
export function createWorkspaceTools({ getClient, spillStore, jobs = null }) {
  async function listSessionTree(dir) {
    const client = getClient();
    const res = await client.files(dir);
    return { files: res?.files ?? [], directories: res?.directories ?? [] };
  }
  async function listSessionFiles(dir) {
    return (await listSessionTree(dir)).files;
  }

  return WORKSPACE_TOOL_DEFS.map((def) => ({
    ...def,
    timeoutS: 15,
    run: async (input = {}, call = {}) => {
      const dir = call?.session;
      if (!dir) return { error: 'no session workspace available' };
      try {
        if (def.name === 'list_files') {
          const { files, directories } = await listSessionTree(dir);
          const prefix = input.path ? cleanWorkspacePath(input.path) : '';
          if (input.path && !prefix) return { error: `invalid path: ${input.path}` };
          const recursive = input.recursive !== false;
          const hidden = input.include_hidden === true;
          const limit = Math.min(2000, Math.max(1, Number(input.limit) || 300));
          const rows = [];
          const dirsSeen = new Set();
          for (const f of files) {
            if (prefix && f.path !== prefix && !f.path.startsWith(`${prefix}/`)) continue;
            const rel = prefix ? (f.path === prefix ? f.path : f.path.slice(prefix.length + 1)) : f.path;
            if (!hidden && rel.split('/').some((seg) => seg.startsWith('.'))) continue;
            if (!recursive && rel.includes('/')) {
              const top = `${rel.split('/')[0]}/`;
              if (!dirsSeen.has(top)) {
                dirsSeen.add(top);
                rows.push(top);
              }
              continue;
            }
            rows.push(`${f.path} (${f.size} B)`);
          }
          for (const d of directories) {
            if (prefix && d !== prefix && !d.startsWith(`${prefix}/`)) continue;
            const rel = prefix ? (d === prefix ? '' : d.slice(prefix.length + 1)) : d;
            if (!rel) continue;
            if (!hidden && rel.split('/').some((seg) => seg.startsWith('.'))) continue;
            const entry = !recursive && rel.includes('/') ? `${rel.split('/')[0]}/` : `${d}/`;
            if (!dirsSeen.has(entry)) {
              dirsSeen.add(entry);
              rows.push(entry);
            }
          }
          rows.sort();
          if (!rows.length) return { content: prefix ? `(no files under ${prefix})` : '(workspace is empty)' };
          const clipped = rows.length > limit;
          const out = rows.slice(0, limit).join('\n');
          return { content: clipped ? `${out}\n[${rows.length - limit} more entries; narrow with path or limit]` : out };
        }

        if (def.name === 'glob') {
          const pattern = String(input.pattern ?? '').trim();
          if (!pattern) return { error: '`pattern` is required' };
          const prefix = input.path ? cleanWorkspacePath(input.path) : '';
          if (input.path && !prefix) return { error: `invalid path: ${input.path}` };
          const limit = Math.min(2000, Math.max(1, Number(input.limit) || 200));
          const re = globToRegExp(pattern);
          const files = await listSessionFiles(dir);
          const hits = [];
          for (const f of files) {
            if (prefix && !f.path.startsWith(`${prefix}/`)) continue;
            const rel = prefix ? f.path.slice(prefix.length + 1) : f.path;
            if (re.test(rel) || re.test(f.path)) hits.push(f.path);
          }
          hits.sort();
          if (!hits.length) return { content: `No files matched ${JSON.stringify(pattern)}.` };
          const clipped = hits.length > limit;
          const out = hits.slice(0, limit).join('\n');
          return { content: clipped ? `${out}\n[${hits.length - limit} more matches]` : out };
        }

        if (def.name === 'grep') {
          const rawPat = String(input.pattern ?? '');
          if (!rawPat) return { error: '`pattern` is required' };
          let matcher;
          if (input.literal) {
            const needle = input.ignore_case ? rawPat.toLowerCase() : rawPat;
            matcher = (line) => (input.ignore_case ? line.toLowerCase() : line).includes(needle);
          } else {
            let re;
            try {
              re = new RegExp(rawPat, input.ignore_case ? 'i' : '');
            } catch (err) {
              return { error: `invalid regular expression: ${err.message}` };
            }
            matcher = (line) => re.test(line);
          }
          const prefix = input.path ? cleanWorkspacePath(input.path) : '';
          if (input.path && !prefix) return { error: `invalid path: ${input.path}` };
          const globRe = input.glob ? globToRegExp(input.glob) : null;
          const maxMatches = Math.min(500, Math.max(1, Number(input.max_matches) || 100));
          const client = getClient();
          const files = await listSessionFiles(dir);
          const hits = [];
          let scannedBytes = 0;
          let scannedFiles = 0;
          let truncated = false;
          for (const f of files) {
            if (prefix && f.path !== prefix && !f.path.startsWith(`${prefix}/`)) continue;
            if (globRe && !globRe.test(f.path) && !globRe.test(f.path.split('/').pop())) continue;
            if (BINARY_EXT.test(f.path) || f.size > MAX_GREP_FILE) continue;
            if (scannedBytes + f.size > MAX_GREP_TOTAL) { truncated = true; break; }
            const bytes = await client.read(dir, f.path);
            scannedBytes += bytes.length;
            scannedFiles += 1;
            // Skip binary buffers containing NUL in the first 4 KiB.
            let isBin = false;
            const probe = Math.min(bytes.length, 4096);
            for (let i = 0; i < probe; i++) { if (bytes[i] === 0) { isBin = true; break; } }
            if (isBin) continue;
            const lines = utf8Dec.decode(bytes).split('\n');
            for (let idx = 0; idx < lines.length; idx++) {
              if (matcher(lines[idx])) {
                const snippet = lines[idx].length > 300 ? `${lines[idx].slice(0, 300)}…` : lines[idx];
                hits.push(`${f.path}:${idx + 1}:${snippet}`);
                if (hits.length >= maxMatches) { truncated = true; break; }
              }
            }
            if (hits.length >= maxMatches) break;
          }
          if (!hits.length) return { content: `No matches for ${JSON.stringify(rawPat)} (searched ${scannedFiles} files).` };
          const footer = truncated ? `\n[capped at ${hits.length} matches; narrow with path or glob]` : '';
          return { content: hits.join('\n') + footer };
        }

        if (def.name === 'inspect_output') {
          if (input.artifact === 'list') {
            const list = spillStore.list(dir);
            if (!list.length) return { content: 'No saved command outputs in this session yet.' };
            return { content: list.map((e) => `${e.id}: ${e.label} (${e.lines} lines, ${e.bytes} bytes)`).join('\n') };
          }
          const entry = spillStore.get(dir, input.artifact);
          if (!entry) return { error: input.artifact ? `no output artifact ${input.artifact}` : 'no saved outputs in this session yet' };
          let lines = entry.text.split('\n');
          if (input.find) {
            const needle = String(input.find).toLowerCase();
            const matched = [];
            lines.forEach((line, i) => {
              if (line.toLowerCase().includes(needle)) matched.push(`${i + 1}: ${line}`);
            });
            if (!matched.length) return { content: `No lines matched ${JSON.stringify(input.find)} in ${entry.id}.` };
            const limit = Math.min(1000, Math.max(1, Number(input.limit) || 200));
            return { content: `[${entry.id}: ${matched.length} matching lines]\n${matched.slice(0, limit).join('\n')}` };
          }
          const limit = Math.min(1000, Math.max(1, Number(input.limit) || 200));
          const start = input.tail > 0
            ? Math.max(0, lines.length - Math.min(1000, Number(input.tail)))
            : Math.max(0, (Number(input.offset) || 1) - 1);
          const slice = lines.slice(start, start + limit);
          const numbered = slice.map((l, i) => `${start + i + 1}: ${l}`).join('\n');
          return { content: `[${entry.id} (${entry.label}) lines ${start + 1}-${start + slice.length} of ${lines.length}]\n${numbered}` };
        }

        if (def.name === 'bg_start') {
          if (!jobs?.start) return { error: 'background jobs are not enabled in this runtime' };
          const command = String(input.command ?? '').trim();
          if (!command) return { error: '`command` is required' };
          const res = await jobs.start(dir, {
            command,
            port: input.port != null ? Number(input.port) : null,
            timeoutS: input.timeout_s != null ? Number(input.timeout_s) : 1800,
          });
          const lines = [
            `Started background job ${res.jobId} (${res.running ? 'running' : `exited ${res.code}`}).`,
          ];
          if (res.previewUrls?.length) lines.push(`Live preview: ${res.previewUrls.join(', ')}`);
          if (res.output?.trim()) lines.push(`Initial output:\n${res.output.trim()}`);
          return { content: lines.join('\n') };
        }

        if (def.name === 'bg_read') {
          if (!jobs?.read) return { error: 'background jobs are not enabled in this runtime' };
          const jobId = String(input.job_id ?? '').trim();
          if (!jobId) return { error: '`job_id` is required' };
          const res = await jobs.read(dir, jobId, { offset: Number(input.offset) || 0 });
          const header = `[job ${res.jobId}: ${res.running ? 'running' : `exited ${res.code}`}${res.ports?.length ? `, ports: ${res.ports.join(',')}` : ''}, nextOffset=${res.nextOffset}]`;
          return { content: `${header}\n${res.output || '(no new output)'}` };
        }

        if (def.name === 'bg_stop') {
          if (!jobs?.stop) return { error: 'background jobs are not enabled in this runtime' };
          const jobId = String(input.job_id ?? '').trim();
          if (!jobId) return { error: '`job_id` is required' };
          const res = await jobs.stop(dir, jobId);
          const lines = [`Stopped job ${res.jobId} (code ${res.code ?? 'stopped'}).`];
          if (res.changed) lines.push(`Committed ${res.changed} workspace file change(s).`);
          if (res.commitWarning) lines.push(`Note: ${res.commitWarning}`);
          if (res.output?.trim()) lines.push(`Final output tail:\n${res.output.trim().slice(-4000)}`);
          return {
            content: lines.join('\n'),
            ...(res.appFiles ? { files: res.appFiles } : {}),
          };
        }
        return { error: `unknown workspace tool ${def.name}` };
      } catch (error) {
        return { error: String(error?.message ?? error) };
      }
    },
  }));
}

/** Encodes a JS string or Uint8Array write into the shape EmbeddedClient.patchWorkspace expects. */
export function encodePatchWrite(path, content, { encoding = 'utf8', executable = false } = {}) {
  const clean = cleanWorkspacePath(path);
  if (!clean) throw new Error(`invalid workspace path: ${path}`);
  let bytes;
  if (content instanceof Uint8Array) bytes = content;
  else if (ArrayBuffer.isView(content)) bytes = new Uint8Array(content.buffer, content.byteOffset, content.byteLength);
  else if (content instanceof ArrayBuffer) bytes = new Uint8Array(content);
  else if (encoding === 'base64') {
    const bin = atob(String(content ?? ''));
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    bytes = utf8Enc.encode(String(content ?? ''));
  }
  return { path: clean, bytes, executable: Boolean(executable) };
}
