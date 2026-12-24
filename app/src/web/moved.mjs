// This page stood at other addresses before, and a browser keeps what somebody made for one address only. So whoever comes by an old one is led to the one of today, and what they have comes along: their
// canvases and files, who they are, their models, how the windows stand. A small page at the old address hands it over (carry.mjs). What is there stays there too. So nothing can get lost on the way, and
// it is done again whenever something was added there, in a tab that was still open.
import { el } from '../canvas/canvas.mjs'; import { Front } from '../canvas/front.mjs'; import { choose, chosen } from '../canvas/look.mjs'; import { boxKey, newKey } from '../core/crypto.mjs'; import { History } from '../core/history.mjs'; import { asBefore, letIn, readLink } from '../core/invite.mjs';
import { dropped, kv, spaces, storeFor } from '../core/store-web.mjs'; import { FORMER, NAME, SITE } from '../name.mjs'; import { STORES, about, add, goods, lacks, worth } from './goods.mjs';
const LOT = { parts: 4, changes: 200, kv: 40, spaces: 40 }, host = (at) => new URL(at).host, never = () => new Promise(() => {}), later = (ms) => new Promise((ok) => setTimeout(ok, ms)), none = async () => !(await spaces.all().catch(() => [])).length;
/** The address of this page elsewhere, with all that somebody came with. */
const way = (site, more = {}) => { const u = new URL(`${site}/`); u.search = location.search; for (const k of ['from', 'stay']) u.searchParams.delete(k); for (const [k, v] of Object.entries(more)) u.searchParams.set(k, v); u.hash = location.hash; return u.href; };

/** A line to the page at an old address. The browser delivers the first word to that address alone, and with it a door that nobody else has. */
function call(was) {
  const f = Object.assign(el('iframe'), { hidden: true, allow: 'unload', src: `${was}/carry.html` }), { port1: door, port2 } = new MessageChannel(), open = new Map(); let n = 0;
  door.onmessage = ({ data: [i, value, wrong] }) => { const w = open.get(i); open.delete(i); if (wrong) w?.no(Error(wrong)); else w?.ok(value); };
  f.addEventListener('load', () => f.contentWindow.postMessage('carry', was, [port2]), { once: true }); document.body.append(f);
  return { ask: (what, ...more) => new Promise((ok, no) => { const i = ++n; open.set(i, { ok, no }); door.postMessage([i, what, ...more]); setTimeout(() => { if (open.delete(i)) no(Error(`${host(was)} does not answer.`)); }, i > 1 ? 30_000 : 7000); }), end: () => { f.remove(); door.close(); } };
}
/** Takes over what is not here yet, but nothing of a canvas that was deleted here. Gives back { came }, how many canvases that were not here; or { apart }: it sees nothing there, although this person has been there, so this browser keeps it apart. */
async function fetchFrom(was) {
  const { ask, end } = call(was);
  try {
    const { keys, look, been } = await ask('what'), list = [], gone = await dropped.all(); if (!keys.some(([store]) => store === 'spaces')) return { came: 0, apart: !!been };
    for (const store of STORES) { const all = keys.filter((x) => x[0] === store && !gone.has(about(x))).map(([, k]) => k); for (let i = 0; i < all.length; i += LOT[store]) { const some = all.slice(i, i + LOT[store]), missing = store === 'spaces' ? some : await lacks(store, some); if (!missing.length) continue; const values = await ask('values', store, missing); if (store === 'spaces') list.push(...values); else await add(store, missing, values); } }
    const came = await enlist(list, (await ask('values', 'kv', ['me']))[0], was); await ask('done', keys); if (look && chosen() === 'auto') choose(look); return { came };
  } finally { end(); }
}
/** Puts the canvases that came on the list here. If somebody had begun here under a new key already, who they were lets in who they are now. */
async function enlist(list, old, was, left = 0) {
  const me = await kv.get('me'); let came = 0;
  for (const r of list) {
    let own = null; if (old && me && old.pub !== me.pub && !r.me) {
      const [l, ...older] = [r.link, ...(r.older ?? [])].map(readLink), h = new History({ address: l.address, key: l.key, invite: l.invite, older, me: old }), store = storeFor(r.address);
      await h.take(await h.read(await store.load(), true)); if (await letIn(h, old, me, `Brought along from ${host(was)}`)) await store.add([...h.log.values()]); else own = asBefore(h, old, me); // a guest cannot let themselves in, and goes on there as who they were
    }
    await spaces.update(r.address, (now) => { if (!now) { came++; return own ? { ...r, me: own } : r; } return { ...now, ...(own && !now.me && { me: own }), older: [...new Set([...(now.older ?? []), r.link, ...(r.older ?? [])])].filter((x) => x !== now.link).slice(0, 7) }; });
  }
  if (!left) await settled(was); return came;
}
const settled = (was) => kv.change('moved', (v) => ({ ...v, [host(was)]: Date.now() }));
/** The other way, for a browser that keeps it apart: the page goes there itself, and comes back with it piece by piece (carry.mjs). It cannot say what is here already, as fetchFrom does. So `again` is how the address
 * of a canvas begins that they had here and have deleted since, and want back: all of it has to come once more, and not only what is new in it. */
async function byTurns(was, again = '') {
  const last = await kv.get('carrying'), size = last?.was === was ? Math.round(last.size / 5) : 150_000; if (size < 1000) { await kv.set('carrying', undefined); return; } // the last one never came to its end: it may be this browser, which cannot take so much at a time
  const { seed } = await newKey(), key = await boxKey(seed), whole = (await none()) ? 'all' : again; await kv.set('carrying', { seed, key, was, size, whole, back: way(SITE).slice(SITE.length + 1), at: Date.now(), n: 0, rest: new Uint8Array(0), old: null, list: [] }); document.head.append(Object.assign(el('meta'), { name: 'referrer', content: 'origin' })); /* it answers nobody else, so the browser has to say who sends them */ location.replace(`${was}/carry.html#ask=${key}.0.0.${size}.${whole}`); await never();
}

/** At an address of before: goes on to the one of today, if that can be reached. Somebody who put this page among their programs stays: nobody sees an address there, and all of it works.
 * Gives back what to say if they stay for another reason. */
async function lead() {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) return null;
  if (!new URLSearchParams(location.search).has('stay') && navigator.onLine !== false && (await fetch(`${SITE}/carry.html`, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(5000) }).then(() => true, () => false))) {
    location.replace(way(SITE, worth(await goods({ left: true }).catch(() => [])) ? { from: location.host } : {})); await never();
  }
  return () => globalThis.app.canvas.note(`${NAME} now lives at ${host(SITE)}. Your canvases could not go there just now, so they are open here.`, 'Try again', () => location.replace(way(SITE, { from: location.host })), 60_000);
}
/** At the address of today, the first time: whether there is something at the old ones. Nobody who is new waits for it. */
async function look() {
  if (document.prerendering) await new Promise((ok) => document.addEventListener('prerenderingchange', ok, { once: true }));
  const from = [], empty = await none(); let apart = null; for (const was of FORMER) if (!(await kv.get('moved'))?.[host(was)]) try { const got = await fetchFrom(was); if (got.came) from.push(host(was)); if (got.apart) apart ??= was; else await settled(was); } catch { /* the next time, then */ }
  if (empty && !globalThis.app) { if (apart) await byTurns(apart); if (from.length) { location.reload(); await never(); } return; } // they are still at the door, which then opens on what they have
  if (!from.length && !apart) return; while (!globalThis.app?.canvas) await later(100); const { app } = globalThis;
  if (from.length) app.canvas.note(`What you made at ${from.join(' and ')} is here now, among your canvases.`, 'Show them', () => app.sheet.toggle(true), 30_000); else if (apart) app.canvas.note(`There is something of yours at ${host(apart)}, where ${NAME} lived before.`, 'Bring it here', () => app.canvas.saveNow().then(() => byTurns(apart)), 60_000);
}
/** Before a canvas is opened. Gives back { coming, say }: what is still on its way, which has to be waited for before anybody new is written down, and what there is to say in the end. */
export async function moved() {
  if (FORMER.includes(location.origin)) return { say: await lead() }; if (location.origin !== SITE) return {};
  const from = FORMER.find((was) => host(was) === new URLSearchParams(location.search).get('from')); if (location.search.includes('from=')) history.replaceState(history.state, '', way(SITE));
  const done = await kv.get('carried'); if (done) { history.replaceState(history.state, '', `${SITE}/${done.back}`); await enlist(done.list, done.old, done.was, done.left).catch(() => {}); if (done.look && chosen() === 'auto') choose(done.look); await kv.set('carried', undefined); }
  if (from && !done) {
    let again = ''; if (/^#[\w-]{6,12}$/.test(location.hash)) { const at = location.hash.slice(1); await dropped.back(at); if (!(await spaces.all().catch(() => [])).some((s) => s.address.startsWith(at))) again = at; } // they had this very canvas before them there, and something is new in it
    const front = new Front(document.body, true), slow = setTimeout(() => front.open('One moment', ['Bringing your canvases ', el('em', { textContent: 'along' }), '.']), 700); let got = null;
    try { got = await fetchFrom(from); } catch { if (await none()) { location.replace(way(from, { stay: '' })); await never(); } } finally { clearTimeout(slow); } if (got && !got.came && got.apart !== undefined) { await byTurns(from, again); if (await none()) { location.replace(way(from, { stay: '' })); await never(); } } if (front.el) front.leave();
  }
  const all = await kv.get('moved').catch(() => null); return { coming: FORMER.every((was) => all?.[host(was)]) ? null : look().catch(() => {}) };
}
/** At most so long: a network may be slow, and somebody is waiting. */
export const soon = (coming) => coming && Promise.race([coming, later(5000)]);
