/* tslint:disable */
/* eslint-disable */

/**
 * The embedded sessions of one app (`spindle_store::embedded::Embedded`). Every call
 * returns the frames written since the last one, as a JSON array: replies, `event`
 * notifications, and `work`/`work_cancel` for the app (the `EmbeddedClient`).
 */
export class Embedded {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * The provider catalog these sessions use, in Dext's format (JSON; no credentials):
     * each provider's endpoint, contract and models, and the active provider.
     */
    catalog(): string;
    /**
     * Checks a session bundle whole, as an import does (its framing and checksum, its
     * manifest, every path and every store), writing nothing: `{head, identity,
     * files}` (JSON).
     */
    checkBundle(bytes: Uint8Array): string;
    /**
     * A streamed part of the response to work `id`: `{frames, streaming}` (false:
     * stop reading it).
     */
    chunk(session: string, id: number, bytes: Uint8Array): string;
    /**
     * The app's answer (JSON) to work `id` of session `session`.
     */
    deliver(session: string, id: number, answer: string): string;
    /**
     * The efforts a provider's model takes (JSON `[{effort, label, short}]`, `default`
     * first; empty for a route the catalog does not know).
     */
    efforts(provider: string, model: string): string;
    /**
     * Session `dir` as a session bundle (bytes). Unless `keep`, the session moves: it
     * closes here and its copy is sealed, continuing only where the bundle is imported
     * (sealed before the bytes are handed out: `keep`, then `sealSession` once they are
     * kept elsewhere, never strands the session in a sealed copy).
     * `settings` (JSON object) change the bundle's copy only, for the host it goes to;
     * `whole`: a copy's stores are checked record by record too, as a move's are.
     */
    exportSession(dir: string, keep: boolean, settings?: string | null, whole?: boolean | null): Uint8Array;
    /**
     * A finished task of session `dir` (`task`: its name, or a label or key `tasks`
     * gave) as a session bundle of its own (bytes), its stores checked record by record:
     * the copy an app keeps before `task_drop` frees its space, read later as a session
     * where it is imported.
     */
    exportTask(dir: string, task: string): Uint8Array;
    /**
     * One JSON-RPC request line with the bytes of its files beside it (an array of
     * Uint8Array): a file of `create` or `prompt` given as `{path, attached: N}` is the
     * Nth, so its bytes cross once instead of as base64 in the line.
     */
    handleWith(line: string, attached: Array<any>): string;
    /**
     * One JSON-RPC request line.
     */
    handle(line: string): string;
    /**
     * Imports a session bundle as session `dir` (nothing there yet) and opens it; its
     * status, with `imported` (JSON).
     */
    importSession(dir: string, bytes: Uint8Array): string;
    /**
     * The request that lists `provider`'s models (a GET), as a model request's
     * authorization gives one (JSON `{kind: "authorize", endpoint, headers, auth, ...}`).
     */
    modelsRequest(provider: string): string;
    /**
     * `storage` is `memory`, `node` or `opfs` (after `installNodeFs` with `node:fs`,
     * or with the OPFS adapter in a browser worker); `options` is JSON: `{journal:
     * "wal"|"delete", note}` (`note` names this owner in Node lock files; an OPFS
     * session is owned through `ownSession`). `catalog` is a provider catalog in
     * Dext's format (JSON), or null for Dext's built-in providers.
     */
    constructor(storage: string, options: string, catalog?: string | null);
    /**
     * OPFS storage: the app holds `dir`'s exclusive Web Lock; `release` gives it back,
     * and is called once every store of the session has closed.
     */
    ownSession(dir: string, release: Function): void;
    /**
     * The body of the model request work `id` sends (a `fetch` work), while it waits.
     */
    requestBody(session: string, id: number): Uint8Array;
    /**
     * One file (by object digest) of the workspace a runner call (work `id`) runs over.
     */
    runnerFile(session: string, id: number, object: string): Uint8Array;
    /**
     * Seals session `dir` as moved, without writing another bundle: once its bundle
     * (`exportSession` with `keep`) is kept where it goes on. `expectedHead` is that
     * bundle's head; `expected_state` is its sourceState fingerprint. A changed source
     * or task refuses the seal. `{session, head, sealed}` (JSON).
     */
    sealSession(dir: string, expected_head: number, expected_state: string): string;
    /**
     * The sandbox identity the app's own runner declares (64 hex digits), for
     * sessions whose `runner` is `app`: its commands then count as isolated. null:
     * the app's runner isolates nothing.
     */
    setAppRunner(helper?: string | null): void;
    /**
     * Adds what the app found live over its catalog (JSON `{models: {provider: [model]},
     * local: [server]}`: models a provider's own list names, model servers on the
     * user's computer); every session uses it from its next request on. Returns the
     * catalog now used (as `catalog`). Nothing changes when it is refused.
     */
    setFound(found: string): string;
    /**
     * The sites scripts' `http()` may reach (JSON: grants as a native code policy's
     * `http` list, without headers); `[]` grants none. The app sends each request.
     */
    setHttpGrants(grants: string): void;
    /**
     * The remote runner's identity: a Spindle host's sandbox (64 hex digits), for
     * sessions whose `runner` is `remote`; null disconnects it.
     */
    setRunner(helper?: string | null): void;
}

/**
 * A persistent store opened for the storage probe (tests and diagnostics; the
 * session API opens its own).
 */
export class ProbeStore {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Closes the store, then removes its lock file.
     */
    close(): void;
    /**
     * Creates (`create`) or opens the store at `database` through the Node VFS, owned
     * by a lock file holding `note`.
     */
    static openNode(database: string, journal_mode: string, create: boolean, note: string): ProbeStore;
    /**
     * JSON {revision, epoch, identity, reserved, receipt}.
     */
    report(): string;
    /**
     * Admits, commits and reserves the probe's effect; JSON {revision, epoch, identity}.
     */
    reserve(): string;
    /**
     * Records `reply` for the reserved attempt (idempotent; a different one is refused).
     */
    settle(reply: string): string;
}

/**
 * Gives the Node storage its `fs` (`node:fs`, or a wrapper) and `process.platform`.
 */
export function installNodeFs(fs: any, platform: string): void;

/**
 * What the lock file of the store at `database` says about its owner.
 */
export function nodeLockHolder(database: string): string | undefined;

/**
 * Two memory authorities exercised end to end; the JSON report on success.
 */
export function probe(first: Function, second: Function): string;

/**
 * An open refused before any authority exists; the guard is still released.
 */
export function refusedOpen(release: Function): void;

/**
 * How the Node storage tells whether a process of this machine still runs:
 * `check(pid, start) -> boolean` (null disables takeover). Matching Linux boot and
 * PID-namespace notes allow takeover only after that exact owner is proved gone.
 */
export function setProcessCheck(check?: Function | null): void;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_embedded_free: (a: number, b: number) => void;
    readonly __wbg_probestore_free: (a: number, b: number) => void;
    readonly embedded_catalog: (a: number) => [number, number];
    readonly embedded_checkBundle: (a: number, b: number, c: number) => [number, number, number, number];
    readonly embedded_chunk: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly embedded_deliver: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly embedded_efforts: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly embedded_exportSession: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number, number];
    readonly embedded_exportTask: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly embedded_handle: (a: number, b: number, c: number) => [number, number];
    readonly embedded_handleWith: (a: number, b: number, c: number, d: any) => [number, number, number, number];
    readonly embedded_importSession: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly embedded_modelsRequest: (a: number, b: number, c: number) => [number, number, number, number];
    readonly embedded_new: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
    readonly embedded_ownSession: (a: number, b: number, c: number, d: any) => [number, number];
    readonly embedded_requestBody: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly embedded_runnerFile: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly embedded_sealSession: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly embedded_setAppRunner: (a: number, b: number, c: number) => [number, number];
    readonly embedded_setFound: (a: number, b: number, c: number) => [number, number, number, number];
    readonly embedded_setHttpGrants: (a: number, b: number, c: number) => [number, number];
    readonly embedded_setRunner: (a: number, b: number, c: number) => [number, number];
    readonly installNodeFs: (a: any, b: number, c: number) => [number, number];
    readonly nodeLockHolder: (a: number, b: number) => [number, number];
    readonly probe: (a: any, b: any) => [number, number, number, number];
    readonly probestore_close: (a: number) => void;
    readonly probestore_openNode: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number];
    readonly probestore_report: (a: number) => [number, number, number, number];
    readonly probestore_reserve: (a: number) => [number, number, number, number];
    readonly probestore_settle: (a: number, b: number, c: number) => [number, number, number, number];
    readonly refusedOpen: (a: any) => [number, number];
    readonly setProcessCheck: (a: number) => void;
    readonly rust_sqlite_wasm_host_sleep: (a: bigint, b: number) => void;
    readonly rust_sqlite_wasm_abort: () => void;
    readonly rust_sqlite_wasm_assert_fail: (a: number, b: number, c: number, d: number) => void;
    readonly rust_sqlite_wasm_calloc: (a: number, b: number) => number;
    readonly rust_sqlite_wasm_free: (a: number) => void;
    readonly rust_sqlite_wasm_getentropy: (a: number, b: number) => number;
    readonly rust_sqlite_wasm_host_epoch_timestamp_in_ms: (a: number) => number;
    readonly rust_sqlite_wasm_host_fill_entropy: (a: number, b: number) => number;
    readonly rust_sqlite_wasm_host_localtime: (a: bigint, b: number) => number;
    readonly rust_sqlite_wasm_host_random: (a: number, b: number) => number;
    readonly rust_sqlite_wasm_localtime: (a: number) => number;
    readonly rust_sqlite_wasm_malloc: (a: number) => number;
    readonly rust_sqlite_wasm_realloc: (a: number, b: number) => number;
    readonly sqlite3_os_end: () => number;
    readonly sqlite3_os_init: () => number;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
