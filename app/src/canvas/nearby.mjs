// A page from the web and the program on the very same computer, brought together with two presses and nothing to copy. The page leads to the program's own page. There its
// owner says yes, and comes back with the line that the program would else print. It travels behind the #, so no server is told, and it is sealed for the page that asked:
// what a browser remembers of the way opens nothing.
import { NAME, SITE } from '../name.mjs'; import { toBytes, toText } from '../core/bytes.mjs'; import { box, boxKey, newKey, unbox } from '../core/crypto.mjs';
import { el } from './canvas.mjs'; import { isDark } from './look.mjs'; import { mute } from './reach.mjs';
/** Where the program listens, or beside it when something else is there already. */
const PORTS = [4747, 4748, 4749], LONG = 900_000;

/** Where it answers on this computer, or null. */
async function program() {
  for (const port of PORTS) {
    const at = `http://localhost:${port}`;
    const r = await fetch(`${at}/health`, { targetAddressSpace: 'loopback', cache: 'no-store', signal: AbortSignal.timeout(3000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (r?.holds !== true || typeof r.id !== 'string') continue;
    if (r.pairBox !== undefined && r.pairBox !== 1) throw Error('Update this browser’s copy before connecting to that machine.');
    return { at, hybrid: r.pairBox === 1 };
  }
  return null;
}

/** On the page from the web: goes there. `then` is what they were about to do, and is taken up again when they are back. */
export async function ask({ kv, doors, address, then = null }) {
  if (!(await doors.ask())) throw Error('Your browser was not allowed to reach this computer. You can change that beside the address of this page.');
  const found = await program(); if (!found) throw Error(mute() ? `Safari lets no page from the web reach this computer. Open ${NAME} there, and use the window it opens.` : `${NAME} does not answer on this computer. Open it, then press this once more.`);
  const canvas = address.slice(0, 12), { at, hybrid } = found;
  let key, saved;
  if (hybrid) {
    const pair = (await import('../core/hybrid.mjs')).keys();
    key = 'v1.' + pair.key; saved = { secret: pair.secret };
  } else {
    const { seed } = await newKey(); key = await boxKey(seed); saved = { seed };
  }
  await kv.set('asking', { ...saved, canvas, then, at: Date.now() });
  location.href = `${at}/?theme=${isDark() ? 'dark' : 'light'}#give=${key}.${canvas}`;
}

/** At the program: asks its owner, and goes back. Nothing is given before they press the button, and then only to the one address that the program knows as its web version. */
export async function give(front, line, site = SITE) {
  const m = /^#give=([\w-]{43}|v1\.[\w-]{1622})\.([\w-]{6,12})$/.exec(location.hash); if (!m || !line || !site) return; const [, key, canvas] = m;
  const yes = await new Promise((ok) => {
    const b = (textContent, v, className = '') => el('button', { type: 'button', textContent, className, onclick: () => ok(v) }), allow = b('Allow', true, 'primary');
    front.open('This computer', ['Let ', el('em', { textContent: new URL(site).host }), ' use this computer?'], el('p', { className: 'lede', textContent: 'The canvas you have open there is then kept here too. What runs on this computer answers you on that page: your models, and your ChatGPT plan once you are signed in.' }), el('div', { className: 'choice' }, allow, b('Not now', false))); allow.focus();
  });
  let result = canvas;
  if (yes) try {
    if (key.startsWith('v1.')) {
      const { from, box: sealed } = (await import('../core/hybrid.mjs')).wrap(key.slice(3), toBytes(line), `pair:${canvas}`);
      result = `given=v1.${from}.${sealed}.${canvas}`;
    } else {
      const { from, boxes } = await box(toBytes(line), { to: key });
      if (boxes.to) result = `given=${from}.${boxes.to}.${canvas}`;
    }
  } catch { /* never retry a failed hybrid request with a legacy key */ }
  location.replace(`${site}/#${result}`); await new Promise(() => {});
}

/** Back on the page from the web: { line, then }, if it was this page that asked, a moment ago. The address then names the canvas again and nothing else. */
export async function given(kv) {
  const m = /^#given=([\w-]{43}|v1\.[\w-]{1494})\.([\w-]{1,2048})\.([\w-]{6,12})$/.exec(location.hash); if (!m) return null;
  const [, from, sealed, canvas] = m;
  history.replaceState(null, '', `${location.pathname}${location.search}#${canvas}`);
  let was;
  await kv.change('asking', (pending) => {
    if (pending?.canvas && pending.canvas !== canvas) return pending;
    was = pending; return undefined;
  });
  try {
    if (!was || Date.now() - was.at > LONG || !!was.secret !== from.startsWith('v1.')) return null;
    const line = was.secret ? (await import('../core/hybrid.mjs')).unwrap(was.secret, { from: from.slice(3), box: sealed }, `pair:${canvas}`) : await unbox(was.seed, from, sealed);
    return line && { line: toText(line), then: was.then };
  } catch { return null; }
  finally { was?.secret?.fill(0); }
}
