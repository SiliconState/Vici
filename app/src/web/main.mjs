// The canvas in any browser, served by a machine that holds it.
import FRAME from 'frame-url'; // frame.html under a name of its own, which browsers keep: new pieces start even when the machine is off
import { boot } from '../canvas/app.mjs'; import { spaces } from '../core/store-web.mjs'; import { FORMER, SITE } from '../name.mjs';
// At an address it had before: whoever has nothing there goes on to the new one, with the link they came with. The others find what they made where they left it.
const moved = FORMER.includes(location.origin); if (moved && !(await spaces.all().catch(() => [])).length) { location.replace(`${SITE}/${location.search}${location.hash}`); await new Promise(() => {}); }
const told = location.origin === SITE ? null : await fetch('health').then((r) => r.json()).catch(() => null), home = told?.holds === true && typeof told.id === 'string'; // or some plain web server, which holds nothing. Of its own address it knows that already, and need not ask
const pair = home && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? await fetch('pair').then((r) => (r.ok ? r.json() : null)).then((r) => r?.line ?? null).catch(() => null) : null;
navigator.serviceWorker?.register('offline.js').catch(() => {}); // and so does the canvas itself, wherever the browser allows that (over https, and on this computer)
await boot({ frameUrl: FRAME, boxed: true, here: home ? { id: told.id, url: location.origin } : null, guest: !home, site: home ? told.site : undefined, extras: { pair } }); // a machine can be told of another web version for links to lead to, or of none
if (moved) app.canvas.note(`This page now lives at ${new URL(SITE).host}. What you made here stays here. To take this canvas along, save a copy of it and load that there, both under “This canvas”.`, 'Save a copy', () => app.sheet.save(), 60_000);
