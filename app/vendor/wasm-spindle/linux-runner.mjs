// The engine's side of the browser Linux: a runner as EmbeddedClient takes one.
// Commands run in the WebAssembly Linux (wasm-linux-worker.mjs: Linux compiled to
// WebAssembly, booting in under a second at native speed with several threads' commands
// running concurrently on CPUs of their own). The worker starts with its first command
// (or warm()) and stops after a while unused, giving its memory back. A command goes
// with its workspace's list of files; the worker asks for the bytes of those its share
// does not already hold. Its identity marks its runs as sandboxed (commands reach
// neither this machine nor the extension's keys, and the web only when their thread has
// network, through Chrome or the user's WISP relay).

/** How long an idle Linux keeps its memory. */
const IDLE_MS = 10 * 60_000;

/** How many times running the wasm Linux may fail in a row (a boot, its worker) before
 * it is marked unavailable until restart. */
const WASM_FAILURES = 3;

/** Removes legacy OPFS `linux/` snapshots (`linux/state-*`) left behind by older
 * Alpine/v86 dual-Linux installs so upgrading users automatically reclaim disk space. */
export async function purgeLegacyLinuxOpfs(storage = globalThis.navigator?.storage) {
  try {
    if (!storage?.getDirectory) return false;
    const root = await storage.getDirectory();
    await root.removeEntry('linux', { recursive: true });
    return true;
  } catch {
    return false;
  }
}

/** `onCode(session, request, signal)` answers a script's Spindle call (the code-mode
 * bridge); `signal` ends with the command, so no call outlives it. `onStatus(state,
 * detail, kind)` tells the Linux's state (`kind` is always `'wasm'`). `onRun(session,
 * kind, command)`: a command of `session` starts. `filed(signal)`: the files that one
 * request of the script brought back for the workspace ([{path, bytes}], taken: given
 * once), which go into its command's copy before the script hears the answer. */
export function linuxRunner({
  onStatus = () => {},
  onCode = async () => ({ ok: false, error: 'no Spindle calls here' }),
  onRun = () => {},
  onOutput = () => {},
  onJobEnd = () => {},
  onRedirectGuard = null,
  filed = () => [],
} = {}) {
  const machine = { url: 'wasm-linux-worker.mjs', worker: null, idle: 0 };
  let next = 0;
  let identity = null;
  let relay = null;
  /** Run id -> {done}: the command's end. */
  const waiting = new Map();
  /** Job/HTTP RPC id -> { resolve, reject }. */
  const jobRpc = new Map();
  /** Active background jobs count so idle shutdown never kills a running dev server. */
  const activeJobs = new Set();
  /** Run id -> the session its command is for, a signal that ends with it, how its files
   * are read, and whether its scripts made a Spindle call. */
  const sessions = new Map();
  /** The wasm Linux digest when found, null when missing, false once permanently unavailable. */
  let wasm;
  let wasmFailures = 0;

  const wasmFailed = () => {
    if (++wasmFailures >= WASM_FAILURES && wasm) {
      wasm = false;
      onStatus('unavailable', `it failed ${WASM_FAILURES} times in a row`, 'wasm');
    }
  };

  const wasmFound = (async () => {
    try {
      const response = await fetch(new URL('wasm-linux/identity', import.meta.url));
      const text = response.ok ? (await response.text()).trim() : '';
      wasm = text ? { identity: text } : null;
    } catch {
      wasm = null;
    }
    if (wasm) onStatus('not started', null, 'wasm');
    return wasm;
  })();

  // Clean up any legacy Alpine/v86 OPFS VM snapshots once in the background.
  const opfsPurge = purgeLegacyLinuxOpfs();

  function ensure() {
    if (machine.worker) return machine.worker;
    const worker = new Worker(new URL(machine.url, import.meta.url), { type: 'module' });
    machine.worker = worker;
    if (relay) worker.postMessage({ type: 'relay', url: relay });
    worker.onmessage = ({ data }) => {
      if (data.type === 'status') {
        if (data.state === 'unavailable') wasm = false;
        else if (data.state === 'ready') wasmFailures = 0;
        else if (data.state === 'failed') wasmFailed();
        if (wasm === false && data.state !== 'unavailable') return;
        onStatus(data.state, data.detail, 'wasm');
      } else if (data.type === 'redirect_guard') {
        Promise.resolve(onRedirectGuard ? onRedirectGuard(Boolean(data.acquire)) : false)
          .then((ok) => worker.postMessage({ type: 'redirect_guard_ack', seq: data.seq, ok: Boolean(ok) }))
          .catch(() => worker.postMessage({ type: 'redirect_guard_ack', seq: data.seq, ok: false }));
      } else if (data.type === 'out') {
        const run = sessions.get(data.id);
        if (run && !run.ended.signal.aborted && typeof data.text === 'string' && data.text) {
          try {
            onOutput(run.session, data.id, run.command, data.text);
          } catch {}
        }
      } else if (data.type === 'ran') {
        waiting.get(data.id)?.done(data.result);
        waiting.delete(data.id);
      } else if (data.type === 'job_ended') {
        activeJobs.delete(data.jobId);
        try { onJobEnd(data.jobId, data.session, data.code); } catch {}
        rest();
      } else if (data.type === 'job_reply') {
        const pending = jobRpc.get(data.id);
        jobRpc.delete(data.id);
        if (pending) {
          if (data.ok) pending.resolve(data.result);
          else pending.reject(new Error(data.error || 'background job request failed'));
        }
      } else if (data.type === 'need') {
        const run = sessions.get(data.id);
        try {
          if (!run) throw new Error('that command has ended');
          const files = data.objects.map((object) => ({ object, bytes: owned(run.read(object)) }));
          worker.postMessage({ type: 'files', id: data.id, files }, files.map((file) => file.bytes));
        } catch (error) {
          worker.postMessage({ type: 'files', id: data.id, error: String(error?.message ?? error) });
        }
      } else if (data.type === 'code') {
        const run = sessions.get(data.id);
        if (!run || run.ended.signal.aborted) return;
        run.called = true;
        const signal = AbortSignal.any([run.ended.signal]);
        Promise.resolve().then(() => onCode(run.session, data.request, signal))
          .catch((error) => ({ ok: false, may_have_run: false, error: String(error?.message ?? error) }))
          .then((reply) => {
            if (signal.aborted) return;
            const files = (filed(signal) ?? []).map((file) => ({ path: file.path, bytes: owned(file.bytes) }));
            worker.postMessage({ type: 'code_reply', id: data.id, seq: data.seq, reply, ...(files.length && { files }) }, files.map((file) => file.bytes));
          });
      }
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      for (const [id, entry] of waiting) {
        const called = Boolean(sessions.get(id)?.called);
        entry.done({ output: '', success: false, called, unavailable: true, failure: `the browser Linux failed: ${event.message}` });
        waiting.delete(id);
      }
      for (const [id, pending] of jobRpc) {
        pending.reject(new Error(`the browser Linux failed: ${event.message}`));
        jobRpc.delete(id);
      }
      activeJobs.clear();
      worker.terminate();
      if (machine.worker === worker) machine.worker = null;
      wasmFailed();
      if (wasm !== false) onStatus('failed', event.message, 'wasm');
    };
    return worker;
  }

  function rest() {
    clearTimeout(machine.idle);
    machine.idle = setTimeout(() => {
      if (waiting.size > 0 || activeJobs.size > 0 || !machine.worker) return;
      machine.worker.terminate();
      machine.worker = null;
      if (wasm) onStatus('stopped', null, 'wasm');
    }, IDLE_MS);
  }

  async function runOn(id, job, signal) {
    clearTimeout(machine.idle);
    const worker = ensure();
    const stop = () => {
      sessions.get(id)?.ended.abort();
      machine.worker?.postMessage({ type: 'stop', id });
    };
    signal?.addEventListener('abort', stop, { once: true });
    try {
      return await new Promise((done) => {
        waiting.set(id, { done });
        worker.postMessage({ type: 'run', id, ...job });
      });
    } finally {
      signal?.removeEventListener('abort', stop);
      rest();
    }
  }

  return {
    async identity() {
      if (identity) return identity;
      const found = await wasmFound;
      if (!found) throw new Error('this build carries no browser Linux');
      identity = await digest(`spindle-wasm-linux-v1\0${found.identity}`);
      return identity;
    },

    async run({ session, command, timeoutS, network, files, links, directories, read, signal }) {
      if (signal?.aborted) return { output: '', success: false, failure: 'the command was stopped before it ran' };
      const job = {
        session, command, timeoutS, network, links, directories,
        files: files.map(({ path, size, executable, object }) => ({ path, size, executable, object })),
      };
      const found = await wasmFound;
      if (signal?.aborted) return { output: '', success: false, failure: 'the command was stopped before it ran' };
      if (!(found && wasm)) return { output: '', success: false, failure: 'the wasm Linux is unavailable here' };
      try {
        onRun(session, 'wasm', command);
      } catch {}
      const id = ++next;
      sessions.set(id, { session, command, ended: new AbortController(), read, called: false });
      try {
        return told(await runOn(id, job, signal));
      } finally {
        sessions.get(id)?.ended.abort();
        sessions.delete(id);
      }
    },

    /** Routes commands' network through `url` (a wisp:// or wisps:// relay), or Chrome. */
    setRelay(url) {
      relay = url ?? null;
      machine.worker?.postMessage({ type: 'relay', url: relay });
    },

    /** A thread gone: what the Linux kept of its workspace goes. */
    forget(session) {
      machine.worker?.postMessage({ type: 'forget', session });
    },

    /** Starts a managed background job (dev server / watcher / build) on the thread's workspace. */
    async startJob({ session, command, port = null, timeoutS = 1800, network = false, files = [], links = [], directories = [], read }) {
      const found = await wasmFound;
      if (!(found && wasm)) throw new Error('the wasm Linux is unavailable here');
      clearTimeout(machine.idle);
      const worker = ensure();
      const id = ++next;
      const jobId = `job-${id}`;
      sessions.set(id, { session, command, ended: new AbortController(), read, called: false });
      try {
        const result = await new Promise((resolve, reject) => {
          jobRpc.set(id, { resolve, reject });
          worker.postMessage({
            type: 'start_job',
            id,
            job: {
              id: jobId,
              session,
              command,
              port,
              timeoutS,
              network,
              links,
              directories,
              files: files.map(({ path, size, executable, object }) => ({ path, size, executable, object })),
            },
          });
        });
        if (result.running) activeJobs.add(jobId);
        return result;
      } finally {
        sessions.delete(id);
        rest();
      }
    },

    /** Reads rolling stdout/stderr and status of a background job. */
    async readJob(jobId, { offset = 0, maxChars = 16384 } = {}, session = null) {
      if (!machine.worker) throw new Error('the wasm Linux is not running');
      const id = ++next;
      const res = await new Promise((resolve, reject) => {
        jobRpc.set(id, { resolve, reject });
        machine.worker.postMessage({ type: 'read_job', id, jobId, offset, maxChars, session });
      });
      if (!res.running) {
        activeJobs.delete(jobId);
        rest();
      }
      return res;
    },

    /** Stops a background job and returns any workspace file changes it made. */
    async stopJob(jobId, session = null) {
      if (!machine.worker) throw new Error('the wasm Linux is not running');
      const id = ++next;
      try {
        return await new Promise((resolve, reject) => {
          jobRpc.set(id, { resolve, reject });
          machine.worker.postMessage({ type: 'stop_job', id, jobId, session });
        });
      } finally {
        activeJobs.delete(jobId);
        rest();
      }
    },

    /** Forwards one HTTP/1.1 request to a running background job's private loopback port. */
    async localHttp(jobId, port, request, session = null) {
      if (!machine.worker) {
        return { ok: false, status: 502, statusText: 'Bad Gateway', headers: [], body: new Uint8Array(), error: 'the wasm Linux is not running' };
      }
      const id = ++next;
      return new Promise((resolve, reject) => {
        jobRpc.set(id, { resolve, reject });
        machine.worker.postMessage({ type: 'local_http', id, jobId, port, request, session });
      });
    },

    /** Starts the wasm Linux ahead of the first command (boots in under a second). */
    warm() {
      wasmFound.then((found) => {
        if (!found || wasm === false) return;
        ensure().postMessage({ type: 'start' });
        rest();
      });
    },

    /** The wasm Linux boots in under a second and saves no VM snapshot; prepare()
     * purges any legacy Alpine/v86 OPFS `linux/` snapshots left by older installs. */
    prepare() {
      return opfsPurge.then(() => purgeLegacyLinuxOpfs());
    },
  };
}

/** A result as the package takes it (without internal routing flags). */
function told({ called, unavailable, ...result }) {
  return result;
}

async function digest(text) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Bytes whose buffer is theirs alone (to hand to the worker without a copy). */
function owned(bytes) {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
}
