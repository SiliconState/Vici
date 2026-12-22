// People with whole canvases, as the app has them: a space each, a disk of their own, and links to whatever machine there is.
import { newKey } from '../src/core/crypto.mjs'; import { newSpace } from '../src/core/invite.mjs'; import { holder } from '../src/core/links.mjs'; import { Space, memory } from '../src/core/space.mjs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (what, test, ms = 6000) => { const end = Date.now() + ms; while (!(await test())) { if (Date.now() > end) throw Error('never happened: ' + what); await sleep(10); } };
export const person = async (name = 'Ana') => ({ ...(await newKey()), name });
/** Opens a canvas with a link and comes in, which takes until the canvas has arrived. `at` is the machine it comes from. */
export async function member(link, name, at, { me, store, wait = true } = {}) {
  const s = await Space.open({ link, me: me ?? (await person(name)), store: store ?? memory() }); await s.join(); if (at) s.home = holder(s, at.url, { wait: 60 });
  if (wait && (at || s.starts)) await until(`${name} is in`, async () => { if (!s.member) await s.join(); return s.member && (!at || s.home.saved); }); return s;
}
/** A new canvas: whoever started it, their own link, and one that lets others in. */
export async function begin(at = null, { name = 'Ana', ...more } = {}) { const me = await person(name), own = await newSpace(me, { name: 'Test' }), a = await member(own, name, at, { me, ...more }); return { a, me, own, link: await a.invite() }; }
/** Everything one copy has, handed to another as if they had met. */
export const give = (from, to, link = {}) => to.receive(from.history.missing(to.history.heads).map((e) => e.s), link);
/** Lets someone in without a machine between them. */
export async function welcome(host, name = 'Bo', how = {}) { const s = await Space.open({ link: await host.invite(how), me: await person(name), store: how.store ?? memory() }); await give(host, s); await s.join(); await give(s, host); return s; }
export const same = (...spaces) => until('all copies agree', () => new Set(spaces.map((s) => JSON.stringify([s.state.list('task'), [...s.people.values()].map((p) => p.pub + p.role).sort()]))).size === 1);
