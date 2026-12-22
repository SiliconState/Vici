// The browser Linux (chrome/wasm-linux: Linux compiled to WebAssembly, run with no
// emulator; its runner wasm-linux/runner.mjs) in a worker of its own. Its root filesystem
// is wasm-linux/fs.json.gz, its files fetched as the guest opens them from wasm-linux/flat/,
// and its kernel wasm-linux/vmlinux.wasm.zst. Files and kernel are compressed with zstd and
// decompressed with its standalone zstd.wasm decoder (wasm-linux/zstd.mjs). It boots in under
// a second, so no VM snapshot is saved. Several commands run at once (one per thread at a
// time, each on CPUs of its own); networked commands reach Chrome's fetch gateway through
// root-only /dev/hvc2. It checks first that this browser lets a worker share memory with
// the workers it starts, and says `unavailable` when it does not (or the image is missing).
// A boot that fails otherwise says `failed`, and the next command tries again
// (linux-runner.mjs stops sending commands after a few such failures in a row).
//
// engine -> worker  { type: 'run', id, session, command, timeoutS, files, links, directories }
//                   { type: 'files', id, files | error } | { type: 'stop', id }
//                   { type: 'code_reply', id, seq, reply } | { type: 'forget', session } | { type: 'start' }
// worker -> engine  { type: 'ran', id, result } (with `called` when a script made a Spindle
//                   call, `code` its exit status) | { type: 'status', state, detail }
//                   | { type: 'need', id, objects } | { type: 'code', id, seq, request }
import { wasmIndex, zstdWasm } from './packed-wasm.mjs';
import { browserPlatform } from './wasm-linux/machine.mjs';
import { filed } from './linux-workspace.mjs';
import { hydratePkgCache, persistPkgCache } from './pkg-cache.mjs';
import { WasmLinux } from './wasm-linux/runner.mjs';
import { FS } from './wasm-linux/v86/lib/filesystem.js';
import { MemoryFileStorage, ServerFileStorageWrapper } from './wasm-linux/v86/src/browser/filestorage.js';
import { contentSize, zstdDecoder } from './wasm-linux/zstd.mjs';

const base = new URL('./wasm-linux/', import.meta.url).href;
const flatUrl = new URL('./wasm-linux/flat/', import.meta.url).href;
/** Commands running at once (the machine gives each two CPUs of its own). */
const MOST_RUNNING = 4;

const status = (state, detail = null) => postMessage({ type: 'status', state, detail });
let linux = null;
let starting = null;
let relay = null;
const queue = [];
const running = new Map();
const asked = new Map();
const guardWaiters = new Map();
let guardSeq = 0;

function askRedirectGuard(acquire) {
  const seq = ++guardSeq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      guardWaiters.delete(seq);
      resolve(false);
    }, 5000);
    guardWaiters.set(seq, (ok) => {
      clearTimeout(timer);
      resolve(Boolean(ok));
    });
    postMessage({ type: 'redirect_guard', seq, acquire: Boolean(acquire) });
  });
}

async function guardRedirect(fn) {
  const ok = await askRedirectGuard(true);
  if (!ok) throw new Error('could not enable redirect SSRF guard');
  try {
    return await fn();
  } finally {
    askRedirectGuard(false).catch(() => {});
  }
}
/** Per-job throttled UTF-8 live output stream buffers (id -> { decoder, chunks, bytes, timer }). */
const liveStreams = new Map();
const LIVE_FLUSH_MS = 120;
const LIVE_MAX_CHUNK = 16 * 1024;

function flushLive(id, final = false) {
  const entry = liveStreams.get(id);
  if (!entry) return;
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = 0;
  }
  const text = entry.chunks.join('') + (final ? entry.decoder.decode() : '');
  entry.chunks = [];
  entry.bytes = 0;
  if (final) liveStreams.delete(id);
  if (text) postMessage({ type: 'out', id, text });
}

function pushLive(id, data) {
  if (!running.has(id) || !data?.length) return;
  let entry = liveStreams.get(id);
  if (!entry) {
    entry = { decoder: new TextDecoder('utf-8', { fatal: false }), chunks: [], bytes: 0, timer: 0 };
    liveStreams.set(id, entry);
  }
  const decoded = entry.decoder.decode(data, { stream: true });
  if (!decoded) return;
  entry.chunks.push(decoded);
  entry.bytes += decoded.length;
  if (entry.bytes >= LIVE_MAX_CHUNK) {
    flushLive(id, false);
  } else if (!entry.timer) {
    entry.timer = setTimeout(() => flushLive(id, false), LIVE_FLUSH_MS);
  }
}

/** Whether this browser lets a worker hand a shared memory to a worker it starts and
 * block on it (the wasm Linux's every task does). */
async function sharesMemory() {
  try {
    const memory = new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true });
    const source = `onmessage = ({ data }) => { const word = new Int32Array(data.buffer); Atomics.store(word, 0, 1); Atomics.notify(word, 0); postMessage(Atomics.wait(word, 1, 0, 1)); };`;
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(url);
    try {
      const answer = await new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => resolve(data);
        worker.onerror = (event) => reject(new Error(event.message));
        worker.postMessage(memory);
        setTimeout(() => reject(new Error('no answer')), 5000);
      });
      return answer === 'timed-out' && new Int32Array(memory.buffer)[0] === 1;
    } finally {
      worker.terminate();
      URL.revokeObjectURL(url);
    }
  } catch {
    return false;
  }
}

/** An error that trying again will not mend. */
function lasting(message) {
  return Object.assign(new Error(message), { lasting: true });
}

function start() {
  starting ??= (async () => {
    if (!(await sharesMemory())) throw lasting('this browser does not share memory with workers');
    const [packed, index, decode, manifest] = await Promise.all([
      fetch(`${base}vmlinux.wasm.zst`).then((response) => {
        if (!response.ok) throw lasting(`no wasm Linux kernel (HTTP ${response.status})`);
        return response.arrayBuffer();
      }),
      wasmIndex().catch((error) => { throw lasting(`cannot read the wasm Linux image: ${error.message}`); }),
      WebAssembly.compileStreaming(zstdWasm()).then(zstdDecoder),
      fetch(`${base}programs.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    const size = contentSize(new Uint8Array(packed));
    if (size === null) throw lasting('the wasm Linux kernel does not say its size');
    const kernel = decode(size, new Uint8Array(packed));
    const root = new FS(new ServerFileStorageWrapper(new MemoryFileStorage(), flatUrl, decode));
    root.load_from_json(index);
    const platform = browserPlatform();
    platform.warm();
    const made = new WasmLinux({
      kernel: new Uint8Array(kernel),
      platform,
      root,
      manifest,
      cpus: 1 + 2 * MOST_RUNNING,
      relay,
      guardRedirect,
      hydrateCache: hydratePkgCache,
      persistCache: persistPkgCache,
      onStatus: status,
      onCode: (id, seq, request) => postMessage({ type: 'code', id, seq, request }),
      onOutput: (id, data) => pushLive(id, data),
      onJobEnd: (jobId, session, code) => postMessage({ type: 'job_ended', jobId, session, code }),
    });
    try {
      await made.start();
    } catch (error) {
      // Its waiting workers go with it; the next command starts afresh.
      platform.close();
      throw error;
    }
    // Messages can change Relay while the worker awaits the first boot.
    if (made.relay !== relay) made.setRelay(relay);
    linux = made;
  })().catch((error) => {
    starting = null;
    status(error.lasting ? 'unavailable' : 'failed', error.message);
    throw error;
  });
  return starting;
}

async function run(job) {
  try {
    await start();
  } catch (error) {
    return { output: '', success: false, unavailable: true, failure: `the wasm Linux is unavailable: ${error.message}` };
  }
  try {
    const result = await linux.run(job, (objects) => new Promise((resolve, reject) => {
      asked.set(job.id, ({ files, error }) => {
        if (error) reject(new Error(error));
        else resolve(new Map(files.map((file) => [file.object, new Uint8Array(file.bytes)])));
      });
      postMessage({ type: 'need', id: job.id, objects });
    }));
    return { ...result, called: Boolean(job.called) };
  } catch (error) {
    // Nothing ran when the command never reached the agent (a machine that did not boot).
    return { output: '', success: false, called: Boolean(job.called), unavailable: !job.sent, failure: `the wasm Linux could not run it: ${error.message}` };
  }
}

/** Starts what may run now: commands of threads with none running, a few in all. */
function schedule() {
  for (let at = 0; at < queue.length && running.size < MOST_RUNNING;) {
    const job = queue[at];
    if ([...running.values()].some((other) => other.session === job.session)) {
      at += 1;
      continue;
    }
    queue.splice(at, 1);
    running.set(job.id, job);
    run(job).catch((error) => ({ output: '', success: false, called: Boolean(job.called), failure: `the wasm Linux could not run it: ${error.message}` }))
      .then((result) => {
        flushLive(job.id, true);
        running.delete(job.id);
        asked.delete(job.id);
        postMessage({ type: 'ran', id: job.id, result }, result.writes?.map((write) => write.content.buffer) ?? []);
        schedule();
      });
  }
}

self.onmessage = ({ data }) => {
  if (data.type === 'run') {
    queue.push({ ...data, stopped: false, sent: false, called: false });
    schedule();
  } else if (data.type === 'files') {
    asked.get(data.id)?.(data);
    asked.delete(data.id);
  } else if (data.type === 'stop') {
    const waiting = queue.findIndex((job) => job.id === data.id);
    if (waiting >= 0) {
      const [job] = queue.splice(waiting, 1);
      postMessage({ type: 'ran', id: job.id, result: { output: '', success: false, failure: 'the command was stopped before it ran' } });
      return;
    }
    const job = running.get(data.id);
    if (job) linux ? linux.stop(job) : (job.stopped = true);
  } else if (data.type === 'code_reply') {
    // What the call brought back for the workspace is in the command's copy before its
    // script hears the answer (linux-runner.mjs `filed`).
    const job = running.get(data.id);
    const mine = linux;
    if (!mine || !job?.copy || job.stopped) return;
    filed(mine.workspaces, job.copy, data)
      .then((reply) => {
        if (linux === mine && job.copy && !job.stopped) mine.reply(data.id, data.seq, reply);
      })
      .catch((error) => console.warn('a reply did not reach the wasm Linux:', error));
  } else if (data.type === 'forget') {
    const under = [...running.values(), ...queue].some((job) => job.session === data.session);
    linux?.stopSessionJobs(data.session).catch(() => {});
    linux?.workspaces.forget(data.session, under).catch(() => {});
  } else if (data.type === 'start_job') {
    const reqId = data.id;
    (async () => {
      await start();
      const res = await linux.startJob(data.job, (objects) => new Promise((resolve, reject) => {
        asked.set(reqId, ({ files, error }) => {
          if (error) reject(new Error(error));
          else resolve(new Map(files.map((file) => [file.object, new Uint8Array(file.bytes)])));
        });
        postMessage({ type: 'need', id: reqId, objects });
      }));
      postMessage({ type: 'job_reply', id: reqId, ok: true, result: res });
    })().catch((error) => {
      asked.delete(reqId);
      postMessage({ type: 'job_reply', id: reqId, ok: false, error: String(error?.message ?? error) });
    });
  } else if (data.type === 'read_job') {
    try {
      if (!linux) throw new Error('the wasm Linux is not running');
      const res = linux.readJob(data.jobId, { offset: data.offset, maxChars: data.maxChars }, data.session ?? null);
      postMessage({ type: 'job_reply', id: data.id, ok: true, result: res });
    } catch (error) {
      postMessage({ type: 'job_reply', id: data.id, ok: false, error: String(error?.message ?? error) });
    }
  } else if (data.type === 'stop_job') {
    (async () => {
      if (!linux) throw new Error('the wasm Linux is not running');
      const res = await linux.stopJob(data.jobId, data.session ?? null);
      postMessage({ type: 'job_reply', id: data.id, ok: true, result: res }, res.writes?.map((w) => w.content.buffer) ?? []);
    })().catch((error) => {
      postMessage({ type: 'job_reply', id: data.id, ok: false, error: String(error?.message ?? error) });
    });
  } else if (data.type === 'local_http') {
    (async () => {
      if (!linux) throw new Error('the wasm Linux is not running');
      const res = await linux.localHttp(data.jobId, data.port, data.request ?? {}, data.session ?? null);
      const xfer = res.body instanceof Uint8Array && res.body.byteOffset === 0 && res.body.byteLength === res.body.buffer.byteLength
        ? [res.body.buffer] : [];
      postMessage({ type: 'job_reply', id: data.id, ok: true, result: res }, xfer);
    })().catch((error) => {
      postMessage({ type: 'job_reply', id: data.id, ok: false, error: String(error?.message ?? error) });
    });
  } else if (data.type === 'start') {
    start().catch(() => {});
  } else if (data.type === 'redirect_guard_ack') {
    guardWaiters.get(data.seq)?.(data.ok);
    guardWaiters.delete(data.seq);
  } else if (data.type === 'relay') {
    relay = data.url ?? null;
    linux?.setRelay(relay);
  }
};
