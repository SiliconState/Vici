// node test/measure.mjs [path to another built app directory] [--browser]
// Real local changes, disk and WebSockets; no cloud accounts or test devices.
// The same file and saved canvas are used by both revisions, in alternating order.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { channel } from 'node:diagnostics_channel';
import { until } from './crowd.mjs';
import { freePort } from './check.mjs';
import { visit } from './visit.mjs';
import { handOver } from '../src/core/pair.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vici-measure-'));
const other = process.argv.slice(2).find((arg) => arg !== '--browser');
// Hold the upload size fixed across edits to the current bundler.
const file = fs.readFileSync(path.join(other ?? root, 'dist/home.mjs'));
const clock = () => performance.now();
async function build(dir) {
  const load = (f) => import(pathToFileURL(path.resolve(dir, f)));
  const { start } = await load('dist/home.mjs'), { Space, memory } = await load('src/core/space.mjs');
  const { holder } = await load('src/core/links.mjs'), { begin, person } = await load('test/crowd.mjs');
  const page = fs.readFileSync(path.join(dir, 'dist/web/canvas.js'));
  const { Plans } = await load('src/models/plan.mjs');
  return { dir, start, Space, memory, holder, begin, person, Plans, runs: [], page: page.length, gzip: gzipSync(page).length };
}
async function example(version) {
  const { a, me, own } = await version.begin();
  try {
    for (let i = 0; i < 500; i++) await a.set({ ['task:' + i]: { title: `Task ${i}`, done: false } });
    await a.turn({});
    return { link: own, me, saved: [...a.store.saved] };
  } finally { await a.close(); }
}
// A new Chrome profile per visit. Wait for real tool frames, not just the
// document load event. Reload with the same profile and a populated IndexedDB.
async function browser(start, dir) {
  const home = await start({ port: await freePort(), dir, local: true, models: false, heavy: false, quiet: true, site: null });
  // Resource Timing can report decoded bytes for service worker responses.
  // Count HTTP bytes at the server, including the offline install and headers.
  const http = channel('http.server.response.finish'), sockets = new Map();
  const count = ({ socket }) => { if (socket.localPort === home.port) sockets.set(socket, socket.bytesWritten); };
  const transferred = () => [...sockets.values()].reduce((a, b) => a + b, 0);
  http.subscribe(count);
  let x;
  try {
    x = await visit('measure', { home, quick: false });
    const { p } = x;
    await until('welcome', () => p.run(() => !!document.querySelector('#welcome input')), 20_000);
    const welcome = await p.run(() => {
      const ms = performance.now();
      document.querySelector('#welcome input').value = 'Ana';
      document.querySelector('#welcome form').requestSubmit();
      return ms;
    });
    const ready = async () => {
      await until('tools', () => p.run(() => globalThis.app?.canvas.frames.size >= 5), 20_000);
      return p.run(async () => { await app.canvas.settled(); return performance.now(); });
    };
    const first = await ready();
    await until('desktop plan status', () => p.run(() => !!app.sheet.plans.all[0]?.how), 20_000);
    const scripts = await p.run(() => performance.getEntriesByType('resource')
      .filter((e) => e.initiatorType === 'script' && new URL(e.name).origin === location.origin).map((e) => new URL(e.name).pathname));
    await until('offline install', () => p.run(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated'), 20_000);
    const firstHTTP = transferred();
    assert(scripts.includes('/canvas.js') && firstHTTP > 0);
    await p.afresh();
    const reload = await ready();
    await until('desktop status after reload', () => p.run(() => !!app.sheet.plans.all[0]?.how), 20_000);
    return { welcome, first, reload, scripts, firstHTTP, reloadHTTP: transferred() - firstHTTP };
  } finally { http.unsubscribe(count); await x?.end(); await home.close(); }
}
async function measure(version, sample, reader) {
  const { start, holder, Space, memory } = version, dir = fs.mkdtempSync(path.join(tmp, 'home-'));
  const machine = async () => start({ port: await freePort(), dir, local: true, models: false, heavy: false, quiet: true, site: null });
  let bytes = 0, home, a, b;
  class Counted extends WebSocket {
    constructor(...args) { super(...args); this.addEventListener('message', ({ data }) => { bytes += Buffer.byteLength(data); }); }
    send(message) { bytes += Buffer.byteLength(message); super.send(message); }
  }
  const connect = (s, attach) => attach(s, `ws://127.0.0.1:${home.port}/`, { Socket: Counted });
  try {
    const t = clock();
    a = await Space.open({ link: sample.link, me: sample.me, store: memory([...sample.saved]) });
    const open = clock() - t;
    assert.equal(a.role, 'admin'); assert.equal(a.state.list('task').length, 500);
    const writing = clock();
    for (let n = 1; n <= 100; n++) await a.type('note:a', 'text', 'x'.repeat(n));
    const type = clock() - writing;
    home = await machine();
    const link = await a.invite(), saving = connect(a, holder);
    await until('stored history', () => saving.saved);
    const before = clock(), id = await a.files.add(new File([file], 'home.mjs'));
    const shelf = path.join(dir, 'canvases', a.address + '.files'), parts = a.state.get(id).parts;
    await until('stored file', () => saving.saved && parts.every((h) => fs.existsSync(path.join(shelf, h))), 15000);
    const save = clock() - before;
    const disk = parts.reduce((n, h) => n + fs.statSync(path.join(shelf, h)).size, fs.statSync(path.join(dir, 'canvases', a.address + '.space')).size);
    await a.close(); a = null; await home.close(); home = await machine();
    const then = clock();
    b = await reader.Space.open({ link, me: await reader.person('Bo') });
    const loading = connect(b, reader.holder);
    await until('joined', async () => { if (!b.member) await b.join(); return b.member && loading.saved; }, 15000);
    const restored = Buffer.from(await (await b.files.open(id)).arrayBuffer());
    const restore = clock() - then;
    assert.deepEqual(restored, file); assert.equal(b.state.get('note:a').text, 'x'.repeat(100));
    assert.equal(b.state.list('task').length, 500);
    await b.close(); b = null; await home.close(); home = null;
    const result = { open, type, save, restore, disk, bytes };
    // Exercise both directions on the warmup: current browser with old
    // desktop, and old browser with current desktop. Never actually sign in.
    if (version !== reader) {
      home = await machine();
      a = (await reader.begin()).a;
      await handOver(home.line, await a.invite({ kind: 'machine' }));
      connect(a, reader.holder);
      const plans = new reader.Plans(a);
      await until('mixed-version desktop status', () => plans.all[0]?.how, 15_000);
      assert.equal(plans.all[0].how.on, false);
      await plans.ask(plans.all[0].sid, 'seen', {}, 5000);
      await a.close(); a = null; await home.close(); home = null;
    }
    if (process.argv.includes('--browser')) {
      const { scripts, ...times } = await browser(start, path.join(dir, 'browser'));
      const loaded = [...new Set(scripts)].map((file) => fs.readFileSync(path.join(version.dir, 'dist/web', file)));
      const scriptsGzip = loaded.reduce((size, content) => size + gzipSync(content).length, 0);
      Object.assign(result, times, { scriptsGzip });
    }
    return result;
  } finally { await a?.close(); await b?.close(); await home?.close(); }
}
try {
  const current = await build(root), baseline = other && await build(other);
  const versions = baseline ? [baseline, current] : [current], sample = await example(versions[0]);
  console.log(`${file.length} byte file, ${sample.saved.length} signed changes. Times in ms. WebSocket bytes exclude framing.`);
  for (const v of versions) await measure(v, sample, v === current ? baseline ?? current : current); // mixed-version warmup
  for (let n = 0; n < 7; n++) {
    for (const v of versions) v.runs.push(await measure(v, sample, v));
    versions.reverse();
  }
  for (const v of [baseline, current].filter(Boolean)) {
    const medians = Object.fromEntries(Object.keys(v.runs[0]).map((k) => [k, +v.runs.map((r) => r[k]).sort((a, b) => a - b)[3].toFixed(1)]));
    console.log(v === baseline ? 'Baseline' : 'Current', { page: v.page, gzip: v.gzip, ...medians });
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
