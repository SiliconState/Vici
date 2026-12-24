// Loaded before Wasm Spindle's own background script, so that our frames are answered here. A piece runs in frame.html as THIS
// answers it: with a list of connections it may make that is empty, which Chrome (152 and later) holds the page to. The packaged
// frame.html holds nothing at all, so a frame that somehow missed this worker stays blank instead of running unsealed.
import RUNTIME from 'runtime-text';
import { followTurns } from '../models/turns.mjs';
followTurns('/canvas.html');
import { FRAME_HEADERS } from './sealed.mjs';
const PATH = new URL('frame.html', location.href).pathname, PAGE = `<!doctype html><meta charset="utf-8"><script>${RUNTIME}</script>`;
if ('addRoutes' in (self.InstallEvent?.prototype ?? {})) self.addEventListener('install', (e) => { e.waitUntil(e.addRoutes([{ condition: { urlPattern: new URLPattern({ pathname: PATH, baseURL: location.href }) }, source: 'fetch-event' }])); self.skipWaiting(); });
self.addEventListener('fetch', (e) => { const u = new URL(e.request.url); if (u.origin === location.origin && u.pathname === PATH && e.request.mode === 'navigate') e.respondWith(new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', ...FRAME_HEADERS } })); });
