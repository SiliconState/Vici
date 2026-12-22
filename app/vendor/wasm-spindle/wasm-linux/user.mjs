// The programs of Spindle's wasm Linux, as one task's worker runs them (the kernel's
// `user.*` imports, arch/wasm/include/asm/wasm_imports.h). A process is a wasm module
// (built for wasm32-unknown-linux-musl) and a shared memory of its own; each of its
// threads is a worker with its own instance of that module on that memory. A program
// imports `env.memory`, and `linux.syscall` and its kin straight from the kernel
// instance of its worker (a syscall is a wasm-to-wasm call), and exports `_start` and its
// function table.
//
// exec: the kernel streams the file in (`compile_begin`, `compile_write`, `compile_end`:
// compiled, its memory made, not yet used), then `instantiate(true)` makes it this
// task's image; the exec syscall returning to the old image's frames `unwind`s them and
// `call` enters the new `_start`. clone: the new task's worker starts with the parent's
// image (its memory shared for a thread, copied for a process) and `switch_entry` names
// the function it enters.
import { Halt } from './imports.mjs';

const ENOEXEC = 8;
const ENOMEM = 12;
const EFAULT = 14;
const EINVAL = 22;
const ENOSYS = 38;
const PAGE = 65536;

/** `memory`'s buffer reaching to `end`: a shared memory another thread grew shows its
 * old length here until it is looked at again (grow(0)). False when it does not. */
export function reaches(memory, end) {
  if (end <= memory.buffer.byteLength) return true;
  memory.grow(0);
  return end <= memory.buffer.byteLength;
}

/** Thrown through a replaced image's frames, back to `call`. */
const RESTART = Symbol('restart at the new image');

/** The program did what no Linux program does (its entry returned: exit is a syscall)
 * or named a function it does not have: its process ends, as at a trap. */
class ProgramFault extends Error {}

/** Raised in the kernel (see kernelFault): thrown on out of the worker, so the machine
 * ends with `message` and the runner boots a fresh one. */
export class KernelFault extends Error {}

/** The frames V8 keeps of an error's stack in a task (10 unless told): `kernelFault`
 * reads the innermost wasm frame, which an import the kernel called keeps below its own
 * JS frames (a few now; a deeper import would leave none in 10, and its fault would be
 * taken for the program's). Errors are rare here: the cost is nothing. */
const FAULT_FRAMES = 64;

/** The wasm frames of a V8 stack's text, innermost first: {name, script}
 * (`at NAME (wasm://wasm/SCRIPT:wasm-function[N]:0xOFFSET)`, or with no NAME). */
function wasmFrames(stack) {
  const frames = [];
  for (const line of String(stack ?? '').split('\n')) {
    const found = /^\s*at (?:(\S+) \()?(wasm:\/\/wasm\/[^\s:()]+):wasm-function\[\d+\]/.exec(line);
    if (found) frames.push({ name: found[1] ?? '', script: found[2] });
  }
  return frames;
}

/** Whether `error`, caught where the kernel entered the program (`call`), came out of
 * the kernel: its innermost wasm frame is the kernel's (`kernelStack`, the stack of
 * `call` itself, which the kernel called, says which script that is), so kernel code
 * trapped or an import it called threw. The kernel is then half way through something
 * (an interrupt entered and never left, a lock held) and must not go on. Returns where
 * (for the machine's end), or null: raised in the program (the kernel ends its
 * process), or a stack that does not say. */
export function kernelFault(error, kernelStack) {
  if (error instanceof ProgramFault) return null;
  const [caller] = wasmFrames(kernelStack);
  if (!caller || wasmFrames(error?.stack)[0]?.script !== caller.script) return null;
  return faultLine(error);
}

/** A fault out of the kernel in a line: what it was and the innermost kernel functions
 * it came out of (up to the program's frames, when a program called it), and, thrown
 * in an import the kernel called, the file and line that threw; or null when its stack
 * shows no wasm frame. Outside `call` every wasm frame a worker has is the kernel's
 * (task.mjs). */
export function faultLine(error) {
  const stack = String(error?.stack ?? '');
  const frames = wasmFrames(stack);
  if (!frames.length) return null;
  const { script } = frames[0];
  const inner = frames.findIndex((frame) => frame.script !== script);
  // By function: V8 puts the module's name first (`vmlinux.o.NAME` for
  // wasm://wasm/vmlinux.o-HASH).
  const module = `${script.slice('wasm://wasm/'.length).replace(/-[0-9a-f]+$/, '')}.`;
  const where = frames.slice(0, Math.min(3, inner < 0 ? frames.length : inner))
    .map(({ name }) => (name.startsWith(module) ? name.slice(module.length) : name) || '?');
  // The innermost frame, when it is JavaScript's: its file's name, line and column.
  const first = stack.split('\n').find((line) => /^\s*at /.test(line)) ?? '';
  const thrown = /wasm:\/\//.test(first) ? null : /([^/\s()]+:\d+:\d+)\)?\s*$/.exec(first);
  return `the kernel faulted (${error?.name ?? 'Error'}: ${error?.message ?? error}) in ${where.join(' < ')}${thrown ? `, thrown at ${thrown[1]}` : ''}`;
}

/** The memory a program imports ({minimum, maximum, shared}), or null: one memory,
 * `env.memory`, shared, with a maximum (its threads share it; it is made to that size). */
export function programMemory(bytes) {
  let at = 8;
  const leb = () => {
    let result = 0;
    let shift = 0;
    for (;;) {
      const byte = bytes[at++];
      if (byte === undefined) throw new RangeError('cut short');
      result += (byte & 0x7f) * 2 ** shift;
      if (!(byte & 0x80)) return result;
      shift += 7;
    }
  };
  const text = () => {
    const length = leb();
    const value = new TextDecoder().decode(bytes.subarray(at, at + length));
    at += length;
    return value;
  };
  let found = null;
  while (at < bytes.length) {
    const id = bytes[at++];
    const size = leb();
    const end = at + size;
    if (id === 5 && leb() > 0) return null; // a memory of its own
    if (id === 2) {
      for (let count = leb(); count > 0; count--) {
        const module = text();
        const name = text();
        const kind = bytes[at++];
        if (kind === 0) leb();
        else if (kind === 1) { at++; const flags = leb(); leb(); if (flags & 1) leb(); }
        else if (kind === 3) at += 2;
        else if (kind === 4) { at++; leb(); }
        else if (kind === 2) {
          const flags = leb();
          const minimum = leb();
          const maximum = flags & 1 ? leb() : null;
          if (found || module !== 'env' || name !== 'memory' || flags & 4 || !(flags & 2) || maximum === null) return null;
          found = { minimum, maximum, shared: true };
        } else return null;
      }
    }
    at = end;
  }
  return found;
}

/** What a program may import: its memory, and the kernel's calls for programs. */
const LINUX = new Set(['syscall', 'get_thread_area', 'copy_siginfo']);
function importsAllowed(module) {
  return WebAssembly.Module.imports(module).every(({ module: from, name, kind }) =>
    (from === 'env' && name === 'memory' && kind === 'memory') || (from === 'linux' && LINUX.has(name) && kind === 'function'));
}

/** A copy of `image`'s memory (a process cloned without sharing it): the same size and
 * limit, its own. */
export function copyImage(image) {
  const pages = image.memory.buffer.byteLength / PAGE;
  const memory = new WebAssembly.Memory({ initial: pages, maximum: image.maximum, shared: true });
  new Uint8Array(memory.buffer).set(new Uint8Array(image.memory.buffer));
  return { module: image.module, memory, maximum: image.maximum };
}

/** Compact, zero-dependency synchronous streaming SHA-256 (FIPS 180-4).
 * Used to verify packaged Wasm binaries against the build-time R1 allowlist
 * directly from kernel memory without holding a 34.8 MB SharedArrayBuffer. */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const SHA256_W = new Uint32Array(64);

export class Sha256 {
  constructor() {
    this.h0 = 0x6a09e667; this.h1 = 0xbb67ae85; this.h2 = 0x3c6ef372; this.h3 = 0xa54ff53a;
    this.h4 = 0x510e527f; this.h5 = 0x9b05688c; this.h6 = 0x1f83d9ab; this.h7 = 0x5be0cd19;
    this.block = new Uint8Array(64);
    this.blockLen = 0;
    this.totalBytes = 0;
  }
  #compress(buf, off) {
    const W = SHA256_W;
    for (let i = 0; i < 16; i++) {
      const p = off + (i << 2);
      W[i] = ((buf[p] << 24) | (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const v1 = W[i - 15];
      const s0 = ((v1 >>> 7) | (v1 << 25)) ^ ((v1 >>> 18) | (v1 << 14)) ^ (v1 >>> 3);
      const v2 = W[i - 2];
      const s1 = ((v2 >>> 17) | (v2 << 15)) ^ ((v2 >>> 19) | (v2 << 13)) ^ (v2 >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let a = this.h0, b = this.h1, c = this.h2, d = this.h3;
    let e = this.h4, f = this.h5, g = this.h6, h = this.h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    this.h0 = (this.h0 + a) >>> 0; this.h1 = (this.h1 + b) >>> 0;
    this.h2 = (this.h2 + c) >>> 0; this.h3 = (this.h3 + d) >>> 0;
    this.h4 = (this.h4 + e) >>> 0; this.h5 = (this.h5 + f) >>> 0;
    this.h6 = (this.h6 + g) >>> 0; this.h7 = (this.h7 + h) >>> 0;
  }
  update(bytes) {
    let off = 0;
    const len = bytes.length;
    this.totalBytes += len;
    if (this.blockLen > 0) {
      const take = Math.min(64 - this.blockLen, len);
      this.block.set(bytes.subarray(0, take), this.blockLen);
      this.blockLen += take;
      off += take;
      if (this.blockLen === 64) {
        this.#compress(this.block, 0);
        this.blockLen = 0;
      }
    }
    while (off + 64 <= len) {
      this.#compress(bytes, off);
      off += 64;
    }
    if (off < len) {
      this.block.set(bytes.subarray(off), 0);
      this.blockLen = len - off;
    }
    return this;
  }
  hex() {
    const bitHi = Math.floor(this.totalBytes / 0x20000000) >>> 0;
    const bitLo = (this.totalBytes << 3) >>> 0;
    this.block[this.blockLen++] = 0x80;
    if (this.blockLen > 56) {
      this.block.fill(0, this.blockLen, 64);
      this.#compress(this.block, 0);
      this.blockLen = 0;
    }
    this.block.fill(0, this.blockLen, 56);
    const dv = new DataView(this.block.buffer);
    dv.setUint32(56, bitHi, false);
    dv.setUint32(60, bitLo, false);
    this.#compress(this.block, 0);
    const words = [this.h0, this.h1, this.h2, this.h3, this.h4, this.h5, this.h6, this.h7];
    let out = '';
    for (const w of words) out += w.toString(16).padStart(8, '0');
    return out;
  }
}

export function sha256Hex(bytes) {
  return new Sha256().update(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).hex();
}

const S_IFMT = 0o170000;
const S_IFDIR = 0o040000;
const S_IFREG = 0o100000;
/** Writable/runtime top-level directories excluded from the trusted program allowlist. */
const SKIP_TOP = new Set(['dev', 'proc', 'sys', 'tmp', 'var', 'home', 'runs', 'workspace']);
/** Core boot binaries compiled synchronously before READY (~3 MB vs 35 MB for full userland). */
const CORE_NAMES = new Set(['busybox', 'spindle-agent', 'spindle-proxy', 'spindle-nettools', 'init', 'sh', 'hush']);

function addAllow(allowlist, size, hash) {
  let set = allowlist.get(size);
  if (!set) {
    set = new Set();
    allowlist.set(size, set);
  }
  set.add(hash);
}

/** Validates and asynchronously compiles a trusted Wasm binary into `{ hash, module, wanted, size }`. */
async function compileTrustedBytes(raw) {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) return null;
  let wanted;
  try {
    wanted = programMemory(bytes);
  } catch {
    return null;
  }
  if (!wanted) return null;
  try {
    const module = await WebAssembly.compile(bytes);
    if (!importsAllowed(module)) return null;
    const exported = new Set(WebAssembly.Module.exports(module).map(({ name }) => name));
    if (!exported.has('_start') || !exported.has('__indirect_function_table')) return null;
    return { hash: sha256Hex(bytes), module, wanted, size: bytes.length };
  } catch {
    return null;
  }
}

/** Builds a SHA-256 indexed pre-compiled program cache (and cryptographic R1 allowlist)
 * from trusted raw Wasm binaries (`Iterable<Uint8Array>`). Uses 0 bytes of SharedArrayBuffer
 * (replaces the previous 34.8 MB SAB) while preserving zero-copy streaming validation and
 * zero dynamic compilations for cached binaries. */
export async function programCacheFromBytes(binaries, { allowlistOnly = true, lazyHashes = [] } = {}) {
  const allowlist = new Map();
  const compiled = new Map();
  const items = await Promise.all([...binaries].map(compileTrustedBytes));
  for (const item of items) {
    if (!item || compiled.has(item.hash)) continue;
    addAllow(allowlist, item.size, item.hash);
    compiled.set(item.hash, { module: item.module, wanted: item.wanted, size: item.size });
  }
  for (const entry of lazyHashes) {
    if (entry && typeof entry.sha256 === 'string' && Number.isFinite(entry.size)) {
      addAllow(allowlist, entry.size, entry.sha256);
    }
  }
  let count = 0;
  for (const set of allowlist.values()) count += set.size;
  return { allowlist, compiled, allowlistOnly, count };
}

/** Walks `root` (a v86 FS) for regular executable files outside writable top-level dirs. */
function walkExecutables(root) {
  const seen = new Set();
  const found = [];
  const walk = (id, depth, path) => {
    if (seen.has(id)) return;
    seen.add(id);
    const inode = root.inodes[id];
    if (!inode) return;
    const type = inode.mode & S_IFMT;
    if (type === S_IFDIR && inode.direntries) {
      for (const [name, child] of inode.direntries) {
        if (name === '.' || name === '..') continue;
        if (depth === 0 && SKIP_TOP.has(name)) continue;
        walk(child, depth + 1, path ? `${path}/${name}` : name);
      }
    } else if (type === S_IFREG && (inode.mode & 0o111) && inode.size >= 8) {
      const base = path.split('/').pop() ?? '';
      found.push({ id, size: inode.size, path, core: CORE_NAMES.has(base) });
    }
  };
  walk(0, 0, '');
  return found;
}

/** Prepares a lazy SHA-256 program cache for `root`:
 * - When `manifest` (`programs.json`) is supplied, builds the full R1 SHA-256 allowlist
 *   immediately without decompressing non-core binaries, compiles ONLY core boot binaries
 *   synchronously before READY, and returns `warmRest()` to compile remaining binaries
 *   lazily in the background right after READY.
 * - Without a manifest, hashes executables on `root`, compiles core binaries before READY,
 *   and defers compilation of non-core binaries to `warmRest()`. */
export async function preparePrograms(root, { allowlistOnly = true, manifest = null, onCompiled = null } = {}) {
  const allowlist = new Map();
  const compiled = new Map();
  const execs = walkExecutables(root);
  const byPath = new Map(execs.map((e) => [e.path, e]));

  const coreInodes = [];
  const restInodes = [];

  if (Array.isArray(manifest) && manifest.length > 0) {
    for (const item of manifest) {
      if (!item || typeof item.sha256 !== 'string' || !Number.isFinite(item.size)) continue;
      addAllow(allowlist, item.size, item.sha256);
      const cleanPath = String(item.path ?? '').replace(/^\/+/, '');
      const node = byPath.get(cleanPath);
      if (!node) continue;
      if (item.core || node.core) coreInodes.push({ ...node, expectedHash: item.sha256 });
      else restInodes.push({ ...node, expectedHash: item.sha256 });
    }
  } else {
    for (const node of execs) {
      if (node.core) coreInodes.push(node);
      else restInodes.push(node);
    }
  }

  const readNode = async (node) => {
    try {
      const data = await root.Read(node.id, 0, node.size);
      return data && data.length === node.size ? data : null;
    } catch {
      return null;
    }
  };

  // Compile ONLY core boot binaries before READY (typically busybox + spindle-agent + spindle-nettools).
  const coreResults = await Promise.all(coreInodes.map(async (node) => {
    const data = await readNode(node);
    if (!data) return null;
    const item = await compileTrustedBytes(data);
    if (!item) return null;
    if (node.expectedHash && item.hash !== node.expectedHash) return null;
    return item;
  }));
  for (const item of coreResults) {
    if (!item) continue;
    addAllow(allowlist, item.size, item.hash);
    compiled.set(item.hash, { module: item.module, wanted: item.wanted, size: item.size });
  }

  // If no build-time manifest was provided, hash remaining executables now so the allowlist
  // is complete before READY, while still deferring expensive WebAssembly.compile to warmRest().
  const pendingBytes = [];
  if (!Array.isArray(manifest) || manifest.length === 0) {
    const restData = await Promise.all(restInodes.map(async (node) => ({ node, data: await readNode(node) })));
    for (const { node, data } of restData) {
      if (!data || data.length < 8 || data[0] !== 0x00 || data[1] !== 0x61 || data[2] !== 0x73 || data[3] !== 0x6d) continue;
      const hash = sha256Hex(data);
      addAllow(allowlist, data.length, hash);
      pendingBytes.push({ node, data, hash });
    }
  }

  let count = 0;
  for (const set of allowlist.values()) count += set.size;
  const programs = { allowlist, compiled, allowlistOnly, count };

  let warming = null;
  const warmRest = () => {
    warming ??= (async () => {
      const queue = pendingBytes.length ? pendingBytes : restInodes.map((node) => ({ node, data: null, hash: node.expectedHash ?? null }));
      for (const item of queue) {
        if (item.hash && compiled.has(item.hash)) continue;
        // Yield between files so active commands never contend with background compilation.
        await new Promise((r) => setTimeout(r, 0));
        const data = item.data ?? await readNode(item.node);
        if (!data) continue;
        const done = await compileTrustedBytes(data);
        if (!done) continue;
        if (item.hash && done.hash !== item.hash) continue;
        if (!compiled.has(done.hash)) {
          const entry = { module: done.module, wanted: done.wanted, size: done.size };
          compiled.set(done.hash, entry);
          onCompiled?.(done.hash, entry);
        }
      }
    })().catch(() => {});
    return warming;
  };

  return { programs, warmRest };
}

/** Walks `root` and pre-compiles every trusted packaged Wasm executable into a SHA-256
 * program cache + R1 allowlist (awaits full completion; use `preparePrograms` for lazy boot). */
export async function precompilePrograms(root, { allowlistOnly = true, manifest = null } = {}) {
  const { programs, warmRest } = await preparePrograms(root, { allowlistOnly, manifest });
  await warmRest();
  return programs;
}

/** The `user` imports of one task's worker. `kernelMemory`: the machine's memory;
 * `kernel()`: this worker's kernel instance (made after these imports); `image`: the
 * process image the task starts with ({module, memory, maximum}, a clone's), or null;
 * `programs`: optional SHA-256 program cache ({allowlist, compiled, allowlistOnly});
 * `onCompiled`: optional callback when an allowlisted lazy binary compiles on-demand. */
export function userImports(kernelMemory, kernel, image = null, programs = null, onCompiled = null) {
  let current = image;
  let instance = null;
  let compiling = null;
  let compiledMask = null;
  let fast = null;
  let rejected = false;
  let pending = null;
  // Worker-local cache of lazily compiled allowlisted modules (avoids recompiling if the
  // same worker execs a binary before background warming broadcasts it).
  const localCompiled = new Map();
  // Results of the siginfo copies of nested SA_SIGINFO handlers (null: not asked).
  const siginfo = [];

  const lookupCompiled = (hash) => programs?.compiled?.get(hash) ?? localCompiled.get(hash) ?? null;

  const table = () => instance.exports.__indirect_function_table;
  /** The program's function `index` (a clone's entry, a signal handler). */
  const programFunction = (index) => {
    const found = index < table().length ? table().get(index) : null;
    if (typeof found !== 'function') throw new ProgramFault(`no function ${index} in the program`);
    return found;
  };
  const start = () => {
    instance.exports._start();
    throw new ProgramFault('_start returned without exiting');
  };
  let entry = start;

  /** `length` bytes at `at` of `memory`, or null when they are not all inside it. */
  const bytesOf = (memory, at, length) => (reaches(memory, at + length) ? new Uint8Array(memory.buffer, at, length) : null);
  /** Copies between memories; the bytes not copied (all, or none). */
  const copy = (toMemory, to, fromMemory, from, length) => {
    if (!length) return 0;
    const target = bytesOf(toMemory, to, length);
    const source = bytesOf(fromMemory, from, length);
    if (!target || !source) return length;
    target.set(source);
    return 0;
  };
  /** The user word at `at` (aligned, inside the process's memory) for atomics. */
  const word = (at) => {
    if (!current || at & 3 || !reaches(current.memory, at + 4)) return null;
    return new Int32Array(current.memory.buffer, at, 1);
  };
  const putKernelWord = (at, value) => {
    if (at & 3 || !reaches(kernelMemory, at + 4)) return false;
    new Int32Array(kernelMemory.buffer, at, 1)[0] = value;
    return true;
  };

  function instantiate(fresh) {
    if (fresh) {
      current = pending;
      pending = null;
    }
    const exports = kernel().exports;
    instance = new WebAssembly.Instance(current.module, {
      env: { memory: current.memory },
      linux: {
        syscall: exports.syscall,
        get_thread_area: exports.get_thread_area,
        copy_siginfo(to) {
          const result = exports.copy_siginfo(to);
          if (siginfo.length) siginfo[siginfo.length - 1] = result;
          return result;
        },
      },
    });
  }

  return {
    /** Makes the instance a clone starts with (before the kernel enters the task). */
    prepare() {
      if (current) instantiate(false);
    },
    /** Accepts a newly compiled WebAssembly.Module streamed in from background warming. */
    addCompiled(hash, entry) {
      if (hash && entry) localCompiled.set(hash, entry);
    },
    imports: {
      compile_begin(size) {
        compiling = null;
        compiledMask = null;
        fast = null;
        rejected = false;
        pending = null;
        const total = size >>> 0;
        if (programs) {
          const allowed = programs.allowlist?.get(total) ?? null;
          if (!allowed?.size && programs.allowlistOnly) {
            // Fast-reject untrusted size without allocating or hashing anything.
            rejected = true;
            return 0;
          }
          if (allowed?.size && programs.allowlistOnly) {
            // If every allowlisted binary of this exact size is already compiled, stream
            // directly into Sha256 with ZERO Uint8Array copy/allocation!
            let allReady = true;
            for (const h of allowed) {
              if (!lookupCompiled(h)) { allReady = false; break; }
            }
            if (allReady) {
              fast = { size: total, written: 0, hasher: new Sha256(), allowed };
              return 0;
            }
          }
        }
        try {
          compiling = new Uint8Array(total);
          compiledMask = { total, written: 0, sequential: true };
          return 0;
        } catch {
          return -ENOMEM;
        }
      },
      compile_write(buf, offset, size) {
        const from = buf >>> 0;
        const to = offset >>> 0;
        const length = size >>> 0;
        if (!reaches(kernelMemory, from + length)) return -EINVAL;
        if (rejected) return 0;
        if (fast) {
          if (to + length > fast.size) return -EINVAL;
          if (to === fast.written) {
            if (length > 0) fast.hasher.update(new Uint8Array(kernelMemory.buffer, from, length));
            fast.written = to + length;
            return 0;
          }
          // Non-sequential write starting at non-zero offset (before any bytes streamed):
          // fall back cleanly to buffered compilation + full-buffer SHA-256 at compile_end.
          if (fast.written === 0) {
            try {
              compiling = new Uint8Array(fast.size);
              compiledMask = { total: fast.size, written: 0, ranges: [] };
              fast = null;
            } catch {
              fast = null;
              return -ENOMEM;
            }
          } else {
            // Out-of-order mid-stream after bytes were already consumed: reject safely.
            fast = null;
            rejected = true;
            return 0;
          }
        }
        if (!compiling || to + length > compiling.length) return -EINVAL;
        compiling.set(new Uint8Array(kernelMemory.buffer, from, length), to);
        if (compiledMask) {
          if (compiledMask.sequential && to === compiledMask.written) {
            compiledMask.written = to + length;
          } else {
            compiledMask.sequential = false;
            compiledMask.ranges ??= compiledMask.written > 0 ? [[0, compiledMask.written]] : [];
            compiledMask.ranges.push([to, to + length]);
          }
        }
        return 0;
      },
      compile_end(maximumPages) {
        let module;
        let wanted;
        if (rejected) {
          rejected = false;
          return -ENOEXEC;
        }
        if (fast) {
          const done = fast;
          fast = null;
          if (done.written !== done.size) return -ENOEXEC;
          const hash = done.hasher.hex();
          if (!done.allowed.has(hash)) return -ENOEXEC;
          const hit = lookupCompiled(hash);
          if (!hit) return -ENOEXEC;
          ({ module, wanted } = hit);
        } else {
          const bytes = compiling;
          const mask = compiledMask;
          compiling = null;
          compiledMask = null;
          if (!bytes) return -EINVAL;
          // Verify complete byte coverage (catches truncated writes even with out-of-order chunks).
          if (mask) {
            if (mask.sequential) {
              if (mask.written !== mask.total) return -ENOEXEC;
            } else {
              const sorted = (mask.ranges ?? []).sort((a, b) => a[0] - b[0]);
              let covered = 0;
              for (const [s, e] of sorted) {
                if (s > covered) return -ENOEXEC;
                if (e > covered) covered = e;
              }
              if (covered !== mask.total) return -ENOEXEC;
            }
          }
          const hash = programs ? sha256Hex(bytes) : null;
          const hit = hash ? lookupCompiled(hash) : null;
          if (hit) {
            ({ module, wanted } = hit);
          } else {
            const allowed = hash ? Boolean(programs?.allowlist?.get(bytes.length)?.has(hash)) : false;
            if (programs?.allowlistOnly && !allowed) return -ENOEXEC;
            try {
              wanted = programMemory(bytes);
              if (!wanted) return -ENOEXEC;
              module = new WebAssembly.Module(bytes);
              if (!importsAllowed(module)) return -ENOEXEC;
              const exported = new Set(WebAssembly.Module.exports(module).map(({ name }) => name));
              if (!exported.has('_start') || !exported.has('__indirect_function_table')) return -ENOEXEC;
              if (allowed && hash) {
                const entry = { module, wanted, size: bytes.length };
                localCompiled.set(hash, entry);
                onCompiled?.(hash, entry);
              }
            } catch {
              return -ENOEXEC;
            }
          }
        }
        const maximum = Math.min(wanted.maximum, maximumPages >>> 0);
        if (maximum < wanted.minimum) return -ENOMEM;
        try {
          pending = { module, memory: new WebAssembly.Memory({ initial: wanted.minimum, maximum, shared: true }), maximum };
        } catch {
          return -ENOMEM;
        }
        return 0;
      },
      compile_abort() {
        compiling = null;
        compiledMask = null;
        fast = null;
        rejected = false;
        pending = null;
      },
      instantiate: (fresh) => instantiate(Boolean(fresh)),
      call() {
        if (!(Error.stackTraceLimit >= FAULT_FRAMES)) Error.stackTraceLimit = FAULT_FRAMES;
        for (;;) {
          try {
            entry();
          } catch (error) {
            if (error === RESTART) continue;
            // The kernel halting this worker (the task died) unwinds through here.
            if (error instanceof Halt) throw error;
            // Out of the kernel: never back into it. The machine ends (task.mjs), and
            // its commands run again on a fresh one.
            const fault = kernelFault(error, new Error().stack);
            if (fault) throw new KernelFault(fault);
            // A trap in the program (unreachable, a bad access): the kernel ends the
            // process.
            return;
          }
        }
      },
      switch_entry(fn, arg) {
        entry = () => {
          programFunction(fn >>> 0)(arg);
          throw new ProgramFault("a thread's function returned without exiting");
        };
      },
      unwind() {
        entry = start;
        throw RESTART;
      },
      call_signal_handler(fn, sig) {
        programFunction(fn >>> 0)(sig);
      },
      call_siginfo_handler(trampoline, fn, sig) {
        siginfo.push(null);
        try {
          programFunction(trampoline >>> 0)(fn, sig);
          return siginfo.at(-1) ?? -EINVAL;
        } finally {
          try {
            kernel().exports.clear_siginfo();
          } finally {
            siginfo.pop();
          }
        }
      },
      halt_signal_handler() {},
      read: (to, from, length) => (current ? copy(kernelMemory, to >>> 0, current.memory, from >>> 0, length >>> 0) : length >>> 0),
      write: (to, from, length) => (current ? copy(current.memory, to >>> 0, kernelMemory, from >>> 0, length >>> 0) : length >>> 0),
      write_zeroes(to, length) {
        const target = current && bytesOf(current.memory, to >>> 0, length >>> 0);
        if (!target) return length >>> 0;
        target.fill(0);
        return 0;
      },
      futex_atomic_op(oldval, uaddr, op, oparg) {
        const target = word(uaddr >>> 0);
        if (!target) return -EFAULT;
        const operations = [
          () => Atomics.exchange(target, 0, oparg),
          () => Atomics.add(target, 0, oparg),
          () => Atomics.or(target, 0, oparg),
          () => Atomics.and(target, 0, ~oparg),
          () => Atomics.xor(target, 0, oparg),
        ];
        if (!operations[op]) return -ENOSYS;
        return putKernelWord(oldval >>> 0, operations[op]()) ? 0 : -EFAULT;
      },
      futex_atomic_cmpxchg(oldval, uaddr, expected, replacement) {
        const target = word(uaddr >>> 0);
        if (!target) return -EFAULT;
        return putKernelWord(oldval >>> 0, Atomics.compareExchange(target, 0, expected, replacement)) ? 0 : -EFAULT;
      },
    },
    /** The task's process image now (a clone of it takes it along). */
    get image() {
      return current;
    },
  };
}
