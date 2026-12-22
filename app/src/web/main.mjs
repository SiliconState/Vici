// The canvas in any browser, served by a machine that holds it.
import FRAME from 'frame-url'; // frame.html under a name of its own, which browsers keep: new pieces start even when the machine is off
import { boot } from '../canvas/app.mjs';
const told = await fetch('health').then((r) => r.json()).catch(() => null), home = told?.holds === true && typeof told.id === 'string'; // or some plain web server, which holds nothing
const pair = home && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? await fetch('pair').then((r) => (r.ok ? r.json() : null)).then((r) => r?.line ?? null).catch(() => null) : null;
navigator.serviceWorker?.register('offline.js').catch(() => {}); // and so does the canvas itself, wherever the browser allows that (over https, and on this computer)
await boot({ frameUrl: FRAME, boxed: true, here: home ? { id: told.id, url: location.origin } : null, guest: !home, site: home ? told.site : undefined, extras: { pair } }); // a machine can be told of another web version for links to lead to, or of none
