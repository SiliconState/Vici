// Lets the canvas open when the machine it came from is off: the page is kept by the browser, as the data already is.
import FILES from 'kept-files';
import { followTurns } from '../models/turns.mjs';
followTurns(new URL('./', location.href).pathname);
const SHELF = 'canvas-' + STAMP, NAMES = new Set(FILES.map((f) => new URL(f, location.href).href));
const SAMPLES = new URL('samples.js', location.href).href;
self.addEventListener('message', (e) => {
  if (e.data?.op === 'canvas-samples?' && e.ports[0]) e.ports[0].postMessage(NAMES.has(SAMPLES));
});
/** Some web hosts send a browser on from frame.html to frame. It refuses to show a page that was kept together with such a detour, so what is kept is only what came. */
const keep = async (c, f) => {
  // The sandboxed navigation needs its own HTTP cache entry. WebKit can
  // replace it with this installer's fetch just after an upgrade. Keep the
  // worker's copy in Cache Storage without disturbing the navigation cache.
  const r = await fetch(f, { cache: f.startsWith('frame.html?') ? 'no-store' : 'no-cache' });
  if (!r.ok) throw Error(`${f}: ${r.status}`);
  await c.put(f, r.redirected ? new Response(r.body, { headers: r.headers }) : r);
};
self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELF).then((c) => Promise.all(FILES.map((f) => keep(c, f)))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith('canvas-') && k !== SHELF).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
/** The machine first, so a newer canvas is never missed; what was kept, when it does not answer soon. Browsers remember such a detour, and may take it without asking the host again: then they come for frame, and mean frame.html. */
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); u.hash = ''; const page = e.request.mode === 'navigate' && u.pathname === new URL('./', location.href).pathname, name = page ? new URL('./', location.href).href : NAMES.has(u.href) ? u.href : `${u.origin}${u.pathname}.html${u.search}`; if (e.request.method !== 'GET' || !NAMES.has(name)) return;
  // The audio worklet came with this installation. Starting a microphone
  // should not announce that choice to the site serving the canvas.
  if (name === SAMPLES) return e.respondWith(caches.match(name, { cacheName: SHELF }).then((r) => r ?? Response.error()));
  const kept = () => caches.match(name), late = new Promise((r) => setTimeout(r, 2500)).then(kept).then((r) => r ?? new Promise(() => {}));
  e.respondWith(Promise.race([fetch(e.request).catch(async (x) => { const r = await kept(); if (r) return r; throw x; }), late]));
});
