// Spindle's wasm Linux as a runner: a machine booted on a 9p root (its image: busybox,
// the agent and the `spindle` command; guest/), kept running between commands. A task
// takes a signal only when it calls the kernel and holds its CPU until then, so a program
// computing without calls outlives SIGKILL: its agent says so (an END `lingering`), and
// that machine takes no more commands while a fresh one boots beside it; it ends once
// its own commands do, or after RESTART_WAIT_MS. Only eligible offline work can run
// again (see run). Each command has its own CPUs and a copy of its thread's workspace
// on the root share (linux-workspace.mjs). The agent (guest/src/agent.rs) speaks over
// hvc1; hvc0 is the kernel's. The host keeps the share across machine restarts.
//
// new WasmLinux({kernel, platform, root, cpus, memory, onCode, onStatus, log})
//   kernel: vmlinux.wasm's bytes; platform: machine.mjs's nodePlatform() or
//   browserPlatform(); root: the image as a v86 filesystem (ninep.mjs `filesystem`, or
//   one loaded from fs.json); cpus: CPU 0 is the agent's, and each command gets two of
//   the others (9: four commands at once, each on CPUs of its own; an idle CPU costs a
//   waiting worker); onCode(id, seq, request) answers a script's Spindle call (through
//   reply()).
import { base64, decodeBase64 } from '../linux-frames.mjs';
import { Workspaces } from '../linux-workspace.mjs';
import { consoleDevice } from './console.mjs';
import { entropyDevice } from './entropy.mjs';
import { bootMachine } from './machine.mjs';
import { netConsole } from './net.mjs';
import { MOUNT_OPTIONS, closeTop, ninepDevice } from './ninep.mjs';
import { preparePrograms } from './user.mjs';

/** Most output a command returns (the package keeps far less in the transcript). */
const MAX_OUTPUT = 4 * 1024 * 1024;
/** How long past its own timeout, or after a Stop, a command's END may take before its
 * machine counts as stuck (the agent ends a command within half a second, then syncs the
 * share, which a great deal just written makes slower). */
const GRACE_MS = 10_000;
/** How long a machine a command's processes outlived keeps running its other commands. */
const RESTART_WAIT_MS = 3000;
/** The longest a boot may take before it counts as failed. */
const BOOT_MS = 60_000;
/** While commands run, the agent is asked every PING_MS whether it is there; a machine
 * whose agent has not answered for SILENT_MS is stuck, whatever the commands' own times. */
const PING_MS = 2000;
const SILENT_MS = 20_000;

const stopped = (failure) => ({ output: '', success: false, failure });

export class WasmLinux {
  constructor({ kernel, platform, root, cpus = 9, memory, allowlistOnly = true, manifest = null, lookup, guardRedirect = null, hydrateCache = null, persistCache = null, relay = null, onStream = null, onTcpStream = null, onCode = () => {}, onOutput = null, onJobEnd = null, onStatus = () => {}, log = () => {} }) {
    Object.assign(this, { kernel, platform, root, cpus, memory, allowlistOnly, manifest, lookup, guardRedirect, hydrateCache, persistCache, relay, onStream, onTcpStream, onCode, onOutput, onJobEnd, onStatus, log });
    this.workspaces = new Workspaces(root);
    root.detached = new Set();
    this.shares = new Map(); // share -> network, including retiring machines
    /** Pre-compiled packaged Wasm binaries + kernel module (reused across restarts). */
    this.programs = null;
    this.warmPrograms = null;
    this.kernelModule = null;
    /** The machine new commands run on: {machine, agent, listeners, gone, end, running,
     * retiring}, or null. */
    this.current = null;
    this.starting = null;
    /** Machines booted so far. */
    this.boots = 0;
    /** Command id -> the machine it runs on (where its scripts' replies go). */
    this.on = new Map();
    /** Background job id -> { session, mine, copy, log, baseOffset, ports, running, code, ended, resolveEnded, cleanup }. */
    this.jobs = new Map();
    this.httpSeq = 0;
  }

  /** The machine new commands run on, booted when there is none (the agent answering). */
  start() {
    this.starting ??= this.boot().catch((error) => {
      this.starting = null;
      throw error;
    });
    return this.starting;
  }

  async boot() {
    this.onStatus('booting');
    // Whatever made the share (an index, a test's tree), its top is root's alone.
    closeTop(this.root);
    const listeners = new Set();
    const agent = agentConsole(listeners);
    let mine = null;
    const net = netConsole({
      allowed: () => (mine?.networked ?? 0) > 0,
      relay: this.relay,
      ...(this.lookup ? { lookup: this.lookup } : {}),
      ...(this.guardRedirect ? { guardRedirect: this.guardRedirect } : {}),
      ...(this.onStream ? { onStream: this.onStream } : {}),
      ...(this.onTcpStream ? { onTcpStream: this.onTcpStream } : {}),
    });
    // One cancellable lifetime signal. Promise.race with a shared pending
    // promise retains a reaction (and the END payload) per command until reboot.
    const lifetime = new AbortController();
    const ended = error => lifetime.abort(error);
    const gone = new Promise(resolve => lifetime.signal.addEventListener('abort', () => resolve(), { once: true }));
    const started = Date.now();
    // Pre-compile kernel + ONLY core boot Wasm binaries before READY; remaining packaged
    // binaries warm lazily in the background after READY while staying R1 SHA-256 verified.
    const [kernelModule, prepared] = await Promise.all([
      this.kernelModule ?? WebAssembly.compile(this.kernel instanceof Uint8Array ? this.kernel : new Uint8Array(this.kernel)),
      this.programs
        ? Promise.resolve({ programs: this.programs, warmRest: this.warmPrograms ?? (() => Promise.resolve()) })
        : preparePrograms(this.root, { allowlistOnly: this.allowlistOnly, manifest: this.manifest }),
    ]);
    this.kernelModule = kernelModule;
    this.programs = prepared.programs;
    this.warmPrograms = prepared.warmRest;
    const share = ninepDevice(this.root, 'root');
    const machine = await bootMachine({
      kernel: this.kernel,
      kernelModule: this.kernelModule,
      platform: this.platform,
      cpus: this.cpus,
      ...(this.memory ? { memory: this.memory } : {}),
      programs: this.programs,
      // hvc0: kernel boot console; hvc1: spindle-agent frames; hvc2: root-only network mux.
      devices: [
        consoleDevice({ output: (bytes) => this.log(new TextDecoder().decode(bytes)) }),
        agent.device,
        net.device,
        share,
        entropyDevice(),
      ],
      // Interrupts and the kernel's housekeeping on CPU 0, the agent's: no command runs
      // there (guest/src/agent.rs), and the others are full dynticks (spindle.config).
      cmdline: `console=hvc0 root=root rootfstype=9p rootflags=${MOUNT_OPTIONS} rw init=/sbin/init irqaffinity=0${this.cpus > 1 ? ` nohz_full=1-${this.cpus - 1}` : ''} quiet`,
      console: (text) => this.log(text),
    });
    mine = { machine, agent, net, listeners, gone, signal: lifetime.signal, end: ended, running: 0, networked: 0, retiring: false, timer: 0, over: false, heard: Date.now(), pings: 0 };
    this.shares.set(share, net);
    // A settings change may have raced compilation or bootMachine().
    net.setRelay(this.relay);
    machine.ended.then((outcome) => {
      this.shares.delete(share);
      net.closeAll({ hard: true });
      ended(new Error(`the wasm Linux ended: ${outcome.error ?? 'it powered off'}`));
      this.forget(mine);
      clearTimeout(mine.timer);
      if (!mine.over) this.onStatus('ended', outcome.error ?? 'it powered off');
      mine.over = true;
    });
    const ready = waitFor(listeners, (kind, id) => kind === 'READY' && id === '0', BOOT_MS, mine.signal);
    try {
      await ready;
    } catch (error) {
      machine.stop();
      throw new Error(`the wasm Linux did not start: ${error.message}`);
    } finally {
      ready.cancel();
    }
    // The agent starting again on a running machine: what it ran will never be told.
    listeners.add((kind, id) => {
      if (kind === 'READY' && id === '0') this.end(mine, 'its agent restarted');
    });
    // Anything from the agent says it is there.
    listeners.add(() => {
      mine.heard = Date.now();
    });
    const heartbeat = setInterval(() => {
      if (mine.over) return clearInterval(heartbeat);
      if (!mine.running) {
        mine.heard = Date.now();
        return;
      }
      if (Date.now() - mine.heard > SILENT_MS) this.end(mine, `stopped answering (no word from its agent in ${SILENT_MS / 1000} s)`);
      else mine.agent.send('PING', String(++mine.pings));
    }, PING_MS);
    machine.ended.then(() => clearInterval(heartbeat));
    this.current = mine;
    this.boots += 1;
    this.onStatus('ready', `booted in ${Date.now() - started} ms`);
    // Warm remaining non-core userland Wasm binaries lazily in the background after READY.
    this.warmPrograms?.();
  }

  /** Switches WISP v1 relay mode (`wisp://`/`wisps://`, or null for Chrome fetch gateway). */
  setRelay(url) {
    this.relay = url ?? null;
    // A retiring machine may still have active commands on other CPUs.
    for (const net of this.shares.values()) net.setRelay(this.relay);
  }

  /** No new command goes to `mine` any more. */
  forget(mine) {
    if (this.current !== mine) return;
    this.current = null;
    this.starting = null;
  }

  /** Ends `mine` (every command on it fails, or runs again on the next machine). */
  end(mine, why) {
    if (!mine || mine.over) return;
    mine.over = true;
    this.onStatus('ended', why);
    this.forget(mine);
    clearTimeout(mine.timer);
    mine.end(new Error(`the wasm Linux ${why}`));
    mine.machine.stop();
  }

  /** Ends the machine new commands run on; the next command boots another. */
  restart(why = 'restarted') {
    this.end(this.current, why);
  }

  /** `mine`'s processes outlived a command's END: it takes no more commands, a fresh
   * machine boots for them, and it ends once its own are done, or after RESTART_WAIT_MS. */
  retire(mine) {
    if (mine.retiring) return;
    mine.retiring = true;
    this.forget(mine);
    this.start().catch(() => {});
    mine.timer = setTimeout(() => this.end(mine, 'ended what a command left running'), RESTART_WAIT_MS);
    this.settle(mine);
  }

  settle(mine) {
    if (mine.retiring && !mine.running) this.end(mine, 'ended what a command left running');
    // A guest can unlink an open file, and an old machine can still have
    // requests outstanding. Only recycle slots between commands on a single
    // quiet share, never ones an outstanding fid or workspace still names.
    const { root, shares, workspaces } = this;
    if (mine !== this.current || mine.running || shares.size !== 1 || !root.detached.size) return;
    const [share] = shares.keys();
    if (root.pending9p) return;
    const held = new Set(share.server.fids.map(fid => fid?.inodeid));
    for (const id of root.detached) {
      if (held.has(id) || workspaces.watched.has(id)) continue;
      const inode = root.inodes[id];
      if (inode.nlinks === 0 || (root.IsDirectory(id) && !inode.direntries.has('..'))) {
        delete root.inodedata[id]; // including cached readdir buffers
        root.inodes[id] = null;
        root.free_slots.push(id); // CreateInode still assigns a fresh qid
      }
      root.detached.delete(id);
    }
  }

  /** Runs one command (job: wasm-linux-worker.mjs's `run` message, with `stopped` kept up to
   * date by stop()): its copy of the workspace made (`fetchFiles(objects)` gives the
   * bytes of those the share lacks), the command run, what it changed read back. One cut
   * off by its machine's end runs again, once, on the next machine, unless it made a
   * Spindle call (journaled, maybe billed), had network access or was stopped. */
  async run(job, fetchFiles) {
    let missed = 0;
    for (let attempt = 0; ; attempt++) {
      await this.start();
      if (job.stopped) return stopped('the command was stopped before it ran');
      const mine = this.current;
      // A machine gone between its boot and now (or before the command reached it): a
      // fresh one, a few times, without counting it as the command's one run again.
      if (!mine || mine.over || mine.retiring) {
        if (++missed > 4) throw new Error('the wasm Linux kept ending before the command reached it');
        attempt -= 1;
        continue;
      }
      job.sent = false;
      mine.running += 1;
      let result;
      try {
        result = await this.runOn(mine, job, fetchFiles);
      } finally {
        mine.running -= 1;
        this.settle(mine);
      }
      if (result.later) {
        // What it left running could still write to its copy: read once its machine
        // (and so all of that) is gone.
        const { copy, ...told } = result.later;
        this.retire(mine);
        await mine.gone;
        try {
          return { ...told, ...(await this.workspaces.collect(copy)) };
        } catch (error) {
          return { ...told, success: false, failure: `the workspace it left was not kept: ${error.message}` };
        }
      }
      const { interrupted, unsent, ...told } = result;
      if (unsent && ++missed <= 4) {
        attempt -= 1;
        continue;
      }
      // WISP never replays a connected stream. Don't defeat that guarantee
      // by replaying the whole shell command after a machine fault, either.
      // The root proxy multiplexes requests, so we cannot attribute a POST
      // to one particular concurrent network-enabled command.
      if (interrupted && !job.network && !job.called && !job.stopped && attempt === 0) continue;
      return told;
    }
  }

  async runOn(mine, job, fetchFiles) {
    const { workspaces } = this;
    const plan = workspaces.plan(job.session, job);
    let copy;
    try {
      const bytes = plan.need.size ? await fetchFiles([...plan.need]) : new Map();
      if (job.stopped) {
        await workspaces.abandon(plan);
        return stopped('the command was stopped before it ran');
      }
      const hadKept = Boolean(plan.kept);
      copy = await workspaces.build(plan, job, bytes);
      // On cold boot or after idle shutdown (no kept in-memory copy yet), hydrate OPFS
      // package download caches (.cache/npm, .cache/pip) into the workspace copy.
      if (!hadKept && this.hydrateCache) {
        await this.hydrateCache(workspaces, copy).catch(() => {});
      }
    } catch (error) {
      await workspaces.abandon(plan);
      throw error;
    }
    if (mine.over || mine.retiring) {
      await workspaces.drop(copy);
      throw new Error('the wasm Linux restarted while starting the background job; retry');
    }
    if (job.stopped) {
      await workspaces.drop(copy);
      return stopped('the command was stopped before it ran');
    }
    // Its machine retired or ended while the copy was made: the copy goes, the command
    // goes to the next machine.
    if (mine.over || mine.retiring) {
      await workspaces.drop(copy);
      return { ...stopped('the wasm Linux became unavailable before the command ran'), unsent: true };
    }
    const chunks = [];
    let size = 0;
    const id = String(job.id);
    const collect = (kind, fid, data) => {
      if (fid !== id) return;
      if (kind === 'RPC') {
        const { seq, request } = JSON.parse(new TextDecoder().decode(data));
        job.called = true;
        this.onCode(job.id, seq, request);
        return;
      }
      // The agent sends one byte past the most kept: the mark that output was cut.
      if (kind !== 'OUT' || size > MAX_OUTPUT) return;
      chunks.push(data);
      size += data.length;
      if (this.onOutput) {
        try {
          this.onOutput(job.id, data);
        } catch {}
      }
    };
    mine.listeners.add(collect);
    this.on.set(id, mine);
    const ended = waitFor(mine.listeners, (kind, fid) => kind === 'END' && fid === id, job.timeoutS * 1000 + GRACE_MS, mine.signal);
    ended.catch(() => {});
    // A Stop the agent does not answer in time: the machine is stuck.
    let stopTimer = 0;
    job.stopping = () => {
      mine.agent.send('STOP', id);
      stopTimer ||= setTimeout(() => this.end(mine, 'did not stop a command'), GRACE_MS);
    };
    const hasNetwork = Boolean(job.network);
    if (hasNetwork) mine.networked += 1;
    let end;
    const sentAt = Date.now();
    try {
      mine.agent.send('RUN', id, JSON.stringify({ command: job.command, timeout_s: job.timeoutS, dir: copy.dir, network: hasNetwork }));
      job.copy = copy;
      job.sent = true;
      if (job.stopped) job.stopping();
      end = JSON.parse(new TextDecoder().decode(await ended));
    } catch (error) {
      // Its machine ended by itself (a fault in its kernel, a panic: its end says why),
      // or stuck (or ended for another command): every command on it ends, then its
      // copy goes.
      const why = /^the wasm Linux ended: /.test(error?.message ?? '') ? error.message : '';
      this.end(mine, `stopped answering (command ${id}, ${Math.round((Date.now() - sentAt) / 1000)} s after it went)`);
      job.copy = null;
      await workspaces.drop(copy);
      if (job.stopped) return stopped('the command was stopped');
      // Past its own time it is a timeout (most likely the very runaway that stalled the
      // machine), not a command to run again.
      if (job.sent && Date.now() >= sentAt + job.timeoutS * 1000) return stopped(`the command did not finish within ${job.timeoutS} s`);
      // There need not be another machine until a later command starts one.
      const reason = why || 'the wasm Linux stopped answering';
      const warning = hasNetwork && job.sent ? '; network requests may already have been sent' : '';
      return { ...stopped(reason + warning), interrupted: true };
    } finally {
      if (hasNetwork) {
        mine.networked -= 1;
        if (mine.networked === 0) mine.net.closeAll();
      }
      ended.cancel();
      mine.listeners.delete(collect);
      job.copy = null;
      this.on.delete(id);
      clearTimeout(stopTimer);
      job.stopping = null;
    }
    const output = new TextDecoder().decode(concat(chunks).subarray(0, MAX_OUTPUT)) + (size > MAX_OUTPUT ? '\n[output cut at 4 MiB]' : '');
    if (end.timed_out || end.stopped) {
      // What it left running may still write to its copy until its machine is gone.
      if (end.lingering) {
        this.retire(mine);
        mine.gone.then(() => workspaces.drop(copy));
      } else {
        await workspaces.drop(copy);
      }
      return { output, success: false, failure: end.timed_out ? `the command did not finish within ${job.timeoutS} s` : 'the command was stopped' };
    }
    if (end.lingering) return { later: { output, success: end.code === 0, code: end.code, copy } };
    try {
      const collected = await workspaces.collect(copy);
      if (hasNetwork && this.persistCache) {
        this.persistCache(workspaces, job.session).catch(() => {});
      }
      return { output, success: end.code === 0, code: end.code, ...collected };
    } catch (error) {
      return { output, success: false, failure: `the workspace it left was not kept: ${error.message}` };
    }
  }

  /** Stops a command (one not yet with the agent stops before it runs). */
  stop(job) {
    job.stopped = true;
    if (job.sent) job.stopping?.();
  }

  /** A script's Spindle call answered. */
  reply(id, seq, reply) {
    this.on.get(String(id))?.agent.send('REPLY', String(id), JSON.stringify({ seq, reply }));
  }

  /** Starts a managed background job (e.g. dev server, file watcher, long build) that
   * keeps running across tool calls in its own isolated namespace and streams logs into a
   * rolling ring buffer inspectable via `readJob` and reachable over `localHttp`. */
  async startJob(job, fetchFiles) {
    // Bound concurrent running background jobs to protect browser worker memory.
    const activeAll = [...this.jobs.values()].filter((j) => j.running);
    if (activeAll.length >= 8) throw new Error('at most 8 background jobs may run at once; stop an existing job first');
    const activeInSession = activeAll.filter((j) => j.session === job.session);
    if (activeInSession.length >= 3) throw new Error('at most 3 background jobs may run per thread; stop an existing job first');
    // Prune oldest finished uncollected jobs so RAM and 9p copies never accumulate unboundedly.
    if (this.jobs.size >= 32) {
      for (const [oldId, old] of this.jobs) {
        if (!old.running) {
          this.jobs.delete(oldId);
          this.workspaces.drop(old.copy).catch(() => {});
          if (this.jobs.size < 32) break;
        }
      }
    }
    await this.start();
    const mine = this.current;
    if (!mine || mine.over || mine.retiring) throw new Error('the wasm Linux is unavailable');
    const { workspaces } = this;
    const plan = workspaces.plan(job.session, job);
    let copy;
    try {
      const bytes = plan.need.size ? await fetchFiles([...plan.need]) : new Map();
      const hadKept = Boolean(plan.kept);
      copy = await workspaces.build(plan, job, bytes);
      if (!hadKept && this.hydrateCache) await this.hydrateCache(workspaces, copy).catch(() => {});
    } catch (error) {
      await workspaces.abandon(plan);
      throw error;
    }
    if (mine.over || mine.retiring) {
      await workspaces.drop(copy);
      throw new Error('the wasm Linux restarted while starting the background job; retry');
    }
    const id = String(job.id);
    const MAX_JOB_LOG = 512 * 1024;
    const ports = new Set();
    if (Number.isInteger(job.port) && job.port >= 1 && job.port <= 65535) ports.add(job.port);
    let resolveEnded;
    const ended = new Promise((resolve) => { resolveEnded = resolve; });
    const entry = {
      id,
      session: job.session,
      command: job.command,
      mine,
      copy,
      network: Boolean(job.network),
      decoder: new TextDecoder('utf-8', { fatal: false }),
      log: '',
      baseOffset: 0,
      ports,
      running: true,
      code: null,
      lingering: false,
      ended,
      resolveEnded,
      listener: null,
    };
    const detectPorts = (chunk) => {
      const re = /(?:(?:https?:\/\/)?(?:127\.0\.0\.1|0\.0\.0\.0|localhost):(\d{2,5}))|\bport\s+(\d{2,5})\b/gi;
      let m;
      while ((m = re.exec(chunk)) !== null) {
        const p = Number(m[1] ?? m[2]);
        if (p >= 1024 && p <= 65535) entry.ports.add(p);
      }
    };
    const listener = (kind, fid, data) => {
      if (fid !== id) return;
      if (kind === 'OUT') {
        const text = entry.decoder.decode(data, { stream: true });
        if (text) {
          detectPorts(text);
          entry.log += text;
          if (entry.log.length > MAX_JOB_LOG) {
            const cut = entry.log.length - MAX_JOB_LOG;
            entry.log = entry.log.slice(cut);
            entry.baseOffset += cut;
          }
        }
      } else if (kind === 'END') {
        const tail = entry.decoder.decode();
        if (tail) entry.log += tail;
        let info = {};
        try { info = JSON.parse(new TextDecoder().decode(data)); } catch {}
        entry.running = false;
        entry.code = info.code ?? null;
        entry.lingering = Boolean(info.lingering);
        mine.listeners.delete(listener);
        mine.running = Math.max(0, mine.running - 1);
        if (entry.network) {
          mine.networked = Math.max(0, mine.networked - 1);
          if (mine.networked === 0) mine.net.closeAll();
        }
        this.settle(mine);
        this.onJobEnd?.(entry.id, entry.session, entry.code);
        entry.resolveEnded(info);
      }
    };
    entry.listener = listener;
    mine.listeners.add(listener);
    mine.running += 1;
    if (entry.network) mine.networked += 1;
    mine.gone.then(() => {
      if (!entry.running) return;
      entry.running = false;
      mine.listeners.delete(listener);
      mine.running = Math.max(0, mine.running - 1);
      if (entry.network) mine.networked = Math.max(0, mine.networked - 1);
      this.onJobEnd?.(entry.id, entry.session, -9);
      entry.resolveEnded({ code: -9, stopped: true });
    });
    this.jobs.set(id, entry);
    mine.agent.send('RUN', id, JSON.stringify({
      command: job.command,
      timeout_s: Math.min(Math.max(Number(job.timeoutS) || 1800, 10), 7200),
      dir: copy.dir,
      network: entry.network,
    }));
    // Brief settle window so fast-failing commands or immediate port banners are visible.
    await Promise.race([ended, new Promise((r) => setTimeout(r, 150))]);
    return {
      jobId: id,
      running: entry.running,
      code: entry.code,
      ports: [...entry.ports],
      output: entry.log.slice(-4096),
      nextOffset: entry.baseOffset + entry.log.length,
    };
  }

  /** Reads stdout/stderr output and status of a running or recently exited background job. */
  readJob(jobId, { offset = 0, maxChars = 16384 } = {}, session = null) {
    const entry = this.jobs.get(String(jobId));
    if (!entry || (session && entry.session !== session)) throw new Error(`no background job ${jobId}`);
    const totalEnd = entry.baseOffset + entry.log.length;
    const start = Math.max(entry.baseOffset, Number(offset) || 0);
    const rel = Math.max(0, start - entry.baseOffset);
    const slice = entry.log.slice(rel, rel + maxChars);
    return {
      jobId: entry.id,
      running: entry.running,
      code: entry.code,
      ports: [...entry.ports],
      output: slice,
      nextOffset: start + slice.length,
      totalOffset: totalEnd,
      truncated: start + slice.length < totalEnd,
    };
  }

  /** Stops a background job, waits for exit, and collects any workspace file modifications. */
  async stopJob(jobId, session = null) {
    const entry = this.jobs.get(String(jobId));
    if (!entry || (session && entry.session !== session)) throw new Error(`no background job ${jobId}`);
    if (entry.running && !entry.mine.over) {
      entry.mine.agent.send('STOP', entry.id);
      await Promise.race([entry.ended, new Promise((r) => setTimeout(r, GRACE_MS))]);
    }
    this.jobs.delete(entry.id);
    this.onJobEnd?.(entry.id, entry.session, entry.code);
    let collected = { writes: [], deletes: [], links: [], directories: [] };
    try {
      if (entry.lingering || (entry.running && !entry.mine.over)) {
        this.retire(entry.mine);
        await entry.mine.gone;
      }
      // Never overwrite a newer kept workspace copy created by a command that ran while
      // this background job was alive.
      const keepCopy = !this.workspaces.kept.has(entry.session);
      collected = await this.workspaces.collect(entry.copy, { keep: keepCopy });
    } catch {
      await this.workspaces.drop(entry.copy).catch(() => {});
    }
    return {
      jobId: entry.id,
      stopped: true,
      code: entry.code,
      ports: [...entry.ports],
      output: entry.log.slice(-16384),
      ...collected,
    };
  }

  /** Stops all background jobs belonging to `session` (e.g. on thread deletion). */
  async stopSessionJobs(session) {
    const matching = [...this.jobs.values()].filter((j) => j.session === session);
    for (const j of matching) await this.stopJob(j.id).catch(() => {});
  }

  /** Tunnels one HTTP/1.1 request into a running background job's private loopback port
   * via `spindle-agent probe` (`setns(CLONE_NEWNET)`). When `session` is given, only jobs
   * owned by that session may be reached (strict cross-thread isolation). */
  async localHttp(jobId, port, { method = 'GET', path = '/', headers = [], body = null } = {}, session = null) {
    const p = Number(port);
    let entry = jobId ? this.jobs.get(String(jobId)) : null;
    if (entry && session && entry.session !== session) entry = null;
    if (!entry) {
      const pool = [...this.jobs.values()].filter((j) => j.running && (!session || j.session === session));
      entry = pool.find((j) => j.ports.has(p)) ?? (session ? pool.at(-1) ?? null : null);
    }
    if (!entry || !entry.running || entry.mine.over) {
      return { ok: false, status: 502, statusText: 'Bad Gateway', headers: [], body: new Uint8Array(), error: 'No running dev server for this port.' };
    }
    const reqId = `h${++this.httpSeq}`;
    const bodyBytes = body instanceof Uint8Array ? body : body ? new Uint8Array(body) : new Uint8Array();
    const wait = waitFor(entry.mine.listeners, (kind, fid) => kind === 'HTTP_RES' && fid === reqId, 22_000, entry.mine.signal);
    entry.mine.agent.send('HTTP', reqId, JSON.stringify({
      job_id: entry.id,
      port: Number(port),
      method: String(method || 'GET').toUpperCase(),
      path: String(path || '/'),
      headers: Array.isArray(headers) ? headers : [],
      body_b64: bodyBytes.length ? base64(bodyBytes) : '',
    }));
    try {
      const raw = await wait;
      const parsed = JSON.parse(new TextDecoder().decode(raw));
      if (!parsed.ok) {
        return { ok: false, status: 502, statusText: 'Bad Gateway', headers: [], body: new Uint8Array(), error: parsed.error || 'dev server error' };
      }
      return {
        ok: true,
        status: Number(parsed.status) || 200,
        statusText: String(parsed.status_text || ''),
        headers: Array.isArray(parsed.headers) ? parsed.headers : [],
        body: parsed.body_b64 ? decodeBase64(parsed.body_b64) : new Uint8Array(),
      };
    } catch (error) {
      return { ok: false, status: 504, statusText: 'Gateway Timeout', headers: [], body: new Uint8Array(), error: error.message };
    } finally {
      wait.cancel();
    }
  }
}

/** The agent's console: frames (STX, a kind, an id, base64, a line each) both ways; the
 * frames it sends go to `listeners` (kind, id, bytes). */
function agentConsole(listeners) {
  // A frame can run to tens of megabytes: what came before a chunk is not looked through
  // again for its end.
  let held = [];
  const decoder = new TextDecoder('latin1');
  const device = consoleDevice({
    output(bytes) {
      let chunk = decoder.decode(bytes, { stream: true });
      let at;
      while ((at = chunk.indexOf('\n')) >= 0) {
        const whole = held.join('') + chunk.slice(0, at);
        held = [];
        chunk = chunk.slice(at + 1);
        const start = whole.indexOf('\x02');
        if (start < 0) continue;
        const [kind, id, data] = whole.slice(start + 1).split(' ');
        let payload;
        try {
          payload = decodeBase64(data ?? '');
        } catch {
          continue; // not a frame the agent wrote whole
        }
        for (const listener of [...listeners]) {
          try {
            listener(kind, id, payload);
          } catch (error) {
            console.warn('the wasm Linux sent a frame that did not read:', error);
          }
        }
      }
      if (chunk) held.push(chunk);
    },
  });
  return {
    device,
    send(kind, id, payload = '') {
      device.send(`\x02${kind} ${id} ${base64(new TextEncoder().encode(payload))}\n`);
    },
  };
}

/** The data of the first frame `want` takes, within `ms`; `cancel()` stops waiting. */
function waitFor(listeners, want, ms, signal) {
  let timer = 0;
  let listener = null;
  let abort;
  const promise = new Promise((resolve, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    timer = ms ? setTimeout(() => { listeners.delete(listener); reject(new Error('no answer')); }, ms) : 0;
    listener = (kind, id, data) => {
      if (!want(kind, id)) return;
      clearTimeout(timer);
      listeners.delete(listener);
      resolve(data);
    };
    listeners.add(listener);
  });
  promise.cancel = () => {
    signal.removeEventListener('abort', abort);
    clearTimeout(timer);
    listeners.delete(listener);
  };
  return promise;
}

function concat(chunks) {
  const all = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}
