// The canvas in any browser, from the web or served by a machine that holds it.
import FRAME from 'frame-url'; // frame.html under a name of its own, which browsers keep: new pieces start even when the machine is off
import { boot } from '../canvas/app.mjs'; import { Canvas, el } from '../canvas/canvas.mjs'; import { Code } from '../canvas/code.mjs'; import { renewed } from '../canvas/former.mjs'; import { Front, ready } from '../canvas/front.mjs'; import { settle } from '../canvas/look.mjs'; import { give } from '../canvas/nearby.mjs'; import { FILES, READY } from '../canvas/ready.mjs'; import { SHELL, STARTERS } from '../canvas/start.mjs';
import { newKey } from '../core/crypto.mjs'; import { newSpace } from '../core/invite.mjs'; import { tabs } from '../core/links.mjs'; import { Space, memory } from '../core/space.mjs'; import { SITE } from '../name.mjs'; import { moved, soon } from './moved.mjs';

/** What stands under the first screen, for whoever comes from the web: canvases at work, and how it all hangs together. */
const tour = (begin = null) => async (front) => (await import('demo/tour.js')).tour({ front, el, READY, begin });
const page = document.documentElement.id;
/** Each of those canvases is in a frame of its own (tour/show.html). They are made of the same parts as the real one, which are here already. */
if (page === 'show') { settle(); (await import('demo/show.js')).show({ Canvas, Code, Space, memory, newKey, newSpace, tabs, SHELL, STARTERS, FILES, renewed, frameUrl: FRAME, el }); }
/** The front page at an address of its own, /tour: for whoever has a canvas already, and would like to see it or show it to somebody. What they choose there waits for them on their canvas. */
else if (page === 'tour') { settle(); new Front(document.body, true, tour(({ make, tool }) => { location.href = '/#' + (tool ? `tool=${encodeURIComponent(tool.name.toLowerCase().replace(/\W+/g, '-'))}` : `make=${encodeURIComponent(make)}`); })).around(() => { location.href = '/'; }); }
else await open();

async function open() {
  // On the desktop, identify the local program while the browser opens its
  // storage. Public addresses must finish any migration before going further.
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  // A dropped request during a network change shouldn't turn the desktop into a plain site.
  const ask = (what) => fetch(what).catch(() => new Promise((r) => setTimeout(r, 300)).then(() => fetch(what)));
  const health = () => ask('health').then((r) => r.json()).catch(() => null);
  const pending = local ? health() : null;
  await ready(document.body, true);
  const { coming = null, say = null } = await moved().catch(() => ({}));
  const told = location.origin === SITE ? null : await (pending ?? health());
  const home = told?.holds === true && typeof told.id === 'string';
  const own = home && local ? await ask('pair').then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
  navigator.serviceWorker?.register('offline.js').catch(() => {}); // and so does the canvas itself, wherever the browser allows that (over https, and on this computer)
  if (own) { settle(); await give(new Front(document.body, false), own.line, told.site); } // the page on the web wants to use this computer: its owner is asked, and goes back there
  await boot({ frameUrl: FRAME, boxed: true, here: home ? { id: told.id, url: location.origin } : null, guest: !home, site: home ? told.site : undefined, coming: () => soon(coming), tour: home ? null : tour(), extras: { pair: own?.line ?? null, abroad: own?.abroad ?? null,
    desktop: own?.desktop === 1 && location.hostname === 'localhost' ? (front) => import('./desktop.mjs').then((m) => m.desktop(front, told.id, el, own)) : null } }); // a machine can be told of another web version for links to lead to, or of none
  say?.();
}
