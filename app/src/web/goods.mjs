// What a browser keeps for this page, as it goes from one address to another: see moved.mjs, and carry.mjs for the page in between.
import { kv, shelves } from '../core/store-web.mjs';
/** Files come first and the list of canvases last, so that one that stands in the list is whole. */
export const STORES = ['parts', 'changes', 'kv', 'spaces'];
/** Notes about the move itself stay where they are. */
const OURS = new Set(['moved', 'gave', 'giving', 'left', 'carrying', 'carried']), name = ([store, key]) => `${store} ${key}`;
/** All that is here, as [store, key]; or only what has not been handed over yet. Of what is only a setting, everything counts as handed over. */
export async function goods({ left = false } = {}) {
  const gave = new Set(left ? (await kv.get('gave')) ?? [] : []), all = [];
  for (const store of STORES) for (const key of await shelves.keys(store)) if (!OURS.has(key) && !gave.has(name([store, key]))) all.push([store, key]); return all;
}
/** Whether there is anything to go for: a canvas, or something in one. */
export const worth = (all) => all.some(([store]) => store !== 'kv');
/** Written down at the old address, so that nobody is sent for the same things twice. */
export const gave = (all) => kv.change('gave', (was) => [...new Set([...(was ?? []), ...all.map(name)])]);
/** Which of these are not here yet. */
export async function lacks(store, keys) { const have = new Set((await shelves.keys(store)).map(String)); return keys.filter((k) => !have.has(String(k))); }
/** Adds what is not here yet, and leaves alone what is. */
export async function add(store, keys, values) { const some = new Set(await lacks(store, keys)), at = [...keys.keys()].filter((i) => some.has(keys[i])); if (at.length) await shelves.put(store, at.map((i) => keys[i]), at.map((i) => values[i])); }
