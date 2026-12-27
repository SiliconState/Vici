// What a browser keeps for this page, as it goes from one address to another: see moved.mjs, and carry.mjs for the page in between.
import { kv, shelves } from '../core/store-web.mjs';
/** Files come first and the list of canvases last, so that one that stands in the list is whole. */
export const STORES = ['parts', 'changes', 'kv', 'spaces'];
/** Notes about the move itself stay where they are, and so do the pieces that only make a long history open faster (core/packs.mjs). */
const OURS = new Set(['moved', 'gave', 'giving', 'left', 'carrying', 'carried', 'dropped', 'desktop', 'turnRelay', 'asking']), name = ([store, key]) => `${store} ${key}`;
/** Which canvas it belongs to, if to any. */
export const about = ([store, key]) => (store === 'spaces' ? key : Array.isArray(key) ? key[0] : /^(notes|links|trail):/.test(key) ? key.slice(6).split(':')[0] : null);
/** All that is here, as [store, key]; or only what has not been handed over yet. Of what is only a setting, everything counts as handed over. With something new in a canvas goes once more what it takes
 * to have it there: its place on the list, and who they were, for only that person can let in who they are now. `whole`: what they have nothing of there any more, and need all of: `all`, or how the address of a canvas begins. */
export async function goods({ left = false, whole = '' } = {}) {
  const all = []; for (const store of STORES) for (const key of await shelves.keys(store)) if (!OURS.has(key) && !/^pack:/.test(key)) all.push([store, key]); if (!left) return all;
  const gave = new Set(await kv.get('gave')), fresh = (x) => !gave.has(name(x)) || whole === 'all' || (!!whole && !!about(x)?.startsWith(whole)), on = new Set(all.filter((x) => x[0] !== 'kv' && fresh(x)).map(about));
  return all.filter((x) => fresh(x) || (on.size > 0 && (x[0] === 'spaces' ? on.has(x[1]) : x[0] === 'kv' && x[1] === 'me')));
}
/** Whether there is anything to go for: a canvas, or something in one. */
export const worth = (all) => all.some(([store]) => store !== 'kv');
/** Written down at the old address, so that nobody is sent for the same things twice. */
export const gave = (all) => kv.change('gave', (was) => [...new Set([...(was ?? []), ...all.map(name)])]);
/** Which of these are not here yet. */
export async function lacks(store, keys) { const have = new Set((await shelves.keys(store)).map(String)); return keys.filter((k) => !have.has(String(k))); }
// A new site needs its own confirmation, even for the same signing key.
// Check both ends of the move: either page could still be an older version.
function portable(store, key, value) {
  if (store === 'kv' && /^notes:/.test(key) && (value?.approvals || value?.sharing || value?.sources || value?.scratch || value?.helps || value?.lends)) {
    const { approvals, sharing, sources, scratch, helps, lends, ...notes } = value; return notes;
  }
  return value;
}
export async function values(store, keys) {
  if (!STORES.includes(store) || (store === 'kv' && keys.some((key) => typeof key !== 'string' || OURS.has(key)))) throw Error('That setting stays at this address.');
  const all = await shelves.values(store, keys);
  return all.map((v, i) => portable(store, keys[i], v));
}
/** Adds what is not here yet, and leaves alone what is. */
export async function add(store, keys, values) {
  const some = new Set(await lacks(store, keys)), at = [...keys.keys()].filter((i) => some.has(keys[i]) && !(store === 'kv' && OURS.has(keys[i])));
  if (at.length) await shelves.put(store, at.map((i) => keys[i]), at.map((i) => portable(store, keys[i], values[i])));
}
