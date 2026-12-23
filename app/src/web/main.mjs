// The canvas in any browser, from the web or served by a machine that holds it.
import FRAME from 'frame-url'; // frame.html under a name of its own, which browsers keep: new pieces start even when the machine is off
import { boot } from '../canvas/app.mjs'; import { Front } from '../canvas/front.mjs'; import { settle } from '../canvas/look.mjs'; import { give } from '../canvas/nearby.mjs'; import { SITE } from '../name.mjs'; import { moved, soon } from './moved.mjs';
const { coming = null, say = null } = await moved().catch(() => ({})); // it had other addresses before
/** It asks twice, because a network that changes at this moment drops what is on its way, and the page would take its own machine for some web server. */
const ask = (what) => fetch(what).catch(() => new Promise((r) => setTimeout(r, 300)).then(() => fetch(what)));
const told = location.origin === SITE ? null : await ask('health').then((r) => r.json()).catch(() => null), home = told?.holds === true && typeof told.id === 'string'; // or some plain web server, which holds nothing. Of its own address it knows that already, and need not ask
const own = home && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? await ask('pair').then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
navigator.serviceWorker?.register('offline.js').catch(() => {}); // and so does the canvas itself, wherever the browser allows that (over https, and on this computer)
if (own) { settle(); await give(new Front(document.body, false), own.line, told.site); } // the page on the web wants to use this computer: its owner is asked, and goes back there
await boot({ frameUrl: FRAME, boxed: true, here: home ? { id: told.id, url: location.origin } : null, guest: !home, site: home ? told.site : undefined, coming: () => soon(coming), extras: { pair: own?.line ?? null, abroad: own?.abroad ?? null } }); // a machine can be told of another web version for links to lead to, or of none
say?.();
