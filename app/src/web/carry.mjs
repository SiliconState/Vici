// The small page between an address where the page stood before and the one of today: see moved.mjs. It works in two ways.
// The page of today opens it at the old address, out of sight, and asks it for what this browser keeps there. It answers nobody else.
// Some browsers, Safari among them, keep a page's things apart when it is opened inside another. There it stands in front, at the one address and at the other in turn, and each time takes a piece along behind the #.
// No server is told what stands there, and it is sealed for the one that asked: what a browser remembers of the way opens nothing.
import { b64, concat, toBytes, toText, unb64 } from '../core/bytes.mjs'; import { box, unbox } from '../core/crypto.mjs'; import { dropped, kv, shelves } from '../core/store-web.mjs'; import { FORMER, SITE } from '../name.mjs'; import { about, add, gave, goods } from './goods.mjs';
/** So much of files goes along at once, for somebody is waiting. The rest of them comes when they say so. */
const FILES = 40_000_000, LONG = 900_000, was = FORMER.includes(location.origin), go = (at, hash) => location.replace(`${at}/carry.html#${hash}`);

// --- out of sight
const CAN = {
  what: async () => ({ keys: await goods(), look: localStorage.getItem('look'), been: localStorage.getItem('been') }), values: shelves.values, done: gave,
};
if (was) addEventListener('message', ({ origin, data, ports: [port] }) => {
  if (origin !== SITE || data !== 'carry' || !port) return;
  port.onmessage = async ({ data: [n, what, ...more] }) => { try { port.postMessage([n, await CAN[what](...more)]); } catch (e) { port.postMessage([n, null, e?.message || 'It could not be read.']); } };
});

// --- in front, taking turns
const write = (k, v) => (v instanceof ArrayBuffer ? { $bytes: b64(new Uint8Array(v)) } : ArrayBuffer.isView(v) ? { $bytes: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v), read = (k, v) => (typeof v?.$bytes === 'string' ? unb64(v.$bytes) : v);
/** At the old address: whether it is the page of today that asks. Any other could send somebody here too, and what they have would go on its way for nothing. The first time, the browser tells who sent them, and
 * no page can say that it was another one. After that it is the key, which only the two of them have seen. A browser that never tells leaves it to the person. */
async function asks(key) {
  if ((await kv.get('giving'))?.key === key) return true; if (document.referrer) return new URL(document.referrer).origin === SITE;
  const p = document.querySelector('p'), said = p.textContent, b = Object.assign(document.createElement('button'), { textContent: 'Take it along' }); p.textContent = `What you made here can come along to ${new URL(SITE).host}.`; p.after(b); await new Promise((ok) => { b.onclick = ok; }); b.remove(); p.textContent = said; return true;
}
/** At the old address: seals the next piece for whoever asked, and goes back with it. What there is to go is settled the first time, for it might change on the way. `whole`: see goods. */
async function give(key, item, at, size, whole) {
  let all = item || at ? await kv.get('giving') : null; if (!all) { let room = FILES; all = Object.assign([['look', null]], { key }); for (const x of await goods({ left: true, whole })) { if (x[0] === 'parts') { room -= (await shelves.values(...[x[0], [x[1]]]))[0]?.byteLength ?? 0; if (room < 0) { all.left = 1; continue; } } all.push(x); } await kv.set('giving', all); await kv.set('left', all.left ?? 0); item = at = 0; }
  const out = []; let room = size; while (item < all.length && room > 0) { const [store, k] = all[item], line = toBytes(JSON.stringify([store, k, store === 'look' ? localStorage.getItem('look') : (await shelves.values(store, [k]))[0]], write) + '\n'), some = line.subarray(at, at + room); out.push(some); room -= some.length; at += some.length; if (at >= line.length) { item++; at = 0; } }
  const { from, boxes } = await box(concat(...out), { to: key }); go(SITE, `part=${from}.${boxes.to}.${item < all.length ? item : 'end'}.${item < all.length ? at : ((await kv.get('left')) ?? 0)}`);
}
/** At the address of today: puts away what came, and asks for the next. The list of canvases waits for the page itself, which knows what to do with it. */
async function take(from, sealed, item, at) {
  const c = await kv.get('carrying'); if (!c || Date.now() - c.at > LONG) return location.replace(`${SITE}/`);
  const got = await unbox(c.seed, from, sealed), more = async (item, at) => { if (++c.n > 40_000) throw Error('It does not come to an end.'); await kv.set('carrying', c); go(c.was, `ask=${c.key}.${item}.${at}.${c.size}.${c.whole ?? ''}`); };
  try {
    if (!got && c.size > 5000) { c.size = Math.round(c.size / 5); return await more(c.item ?? 0, c.offset ?? 0); } // it did not arrive whole: less at a time, then
    const all = concat(c.rest, got), end = all.lastIndexOf(10) + 1, came = { parts: [], changes: [], kv: [], spaces: [] }, gone = await dropped.all(); c.rest = all.slice(end);
    for (const line of toText(all.subarray(0, end)).split('\n')) if (line) { const [store, k, v] = JSON.parse(line, read); if (store === 'look') { c.look = v; continue; } if (gone.has(about([store, k]))) continue; if (store === 'kv' && k === 'me') c.old = v; if (store === 'spaces') c.list.push(v); else came[store].push([k, v]); }
    for (const [store, list] of Object.entries(came)) if (list.length) await add(store, list.map((x) => x[0]), list.map((x) => x[1]));
    if (item !== 'end') { c.item = item; c.offset = at; return await more(item, at); }
    await kv.set('carried', { was: c.was, old: c.old, list: c.list, look: c.look, left: at, back: c.back }); await kv.set('carrying', undefined); go(c.was, `done=${c.key}`);
  } catch { await kv.set('carrying', undefined); location.replace(`${c.was}/?stay=${c.back.replace(/^[^#]*/, '')}`); }
}
if (window === top) {
  const [, what, rest = ''] = /^#(ask|part|done)(?:=(.*))?$/s.exec(location.hash) ?? [], [a, b, c, d, e] = rest.split('.');
  const work = async () => {
    if (was && what === 'ask' && /^[\w-]{43}$/.test(a) && (await asks(a))) return give(a, +b || 0, +c || 0, Math.min(Math.max(+d || 0, 1000), 200_000), /^(all|[\w-]{6,12})$/.test(e) ? e : '');
    const all = was && what === 'done' ? await kv.get('giving') : null; if (all && all.key === a) { await gave(all.filter(([store]) => store !== 'look')); await kv.set('giving', undefined); }
    if (location.origin === SITE && what === 'part') return take(a, b, c === 'end' ? c : +c, +d); location.replace(`${SITE}/`);
  };
  work().catch(() => location.replace(was ? `${location.origin}/?stay` : `${SITE}/`)); // nobody is left standing here
}
