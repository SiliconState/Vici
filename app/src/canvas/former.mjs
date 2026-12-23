// The tools that come with the product are kept in each canvas like any other, so an old canvas holds them as they were on the day it began. As long as nobody has
// changed one, everybody sees it as it is today. Nothing is written for that: whoever has an older version of the product goes on seeing the older one.
import { SHELL, STARTERS } from './start.mjs'; import { READY, apart, numberOf } from './ready.mjs'; import WAS from './former.json';
/** Short and quick, and no more than a name: whatever bears one of these names is shown as our own tool. */
export const nameOf = (text) => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return `${(b >>> 0).toString(36)}${(a >>> 0).toString(36)}`; };
const TODAY = Object.fromEntries([...Object.entries(SHELL).map(([id, p]) => [id.split(':')[1], p.code]), ...READY.map((r) => [r.name, r.code])]), now = new Map([...Object.entries(WAS).flatMap(([name, all]) => all.map((n) => [n, TODAY[name]])), ...READY.map((r) => [nameOf(r.code), r.code])]), seen = new Map(), ours = new Set([...STARTERS, ...READY.map((r) => r.code)]);
/** A second one of ours, with records of its own (see ready.mjs), as it is today. */
function second(code) { for (const r of READY) { const n = numberOf(r, code); if (n > 1 && now.get(nameOf(apart(r, 1, code))) === r.code) { const is = apart(r, n); ours.add(is); return is; } } return null; }
/** The code to run for the code that is kept: the same, unless it is one of ours from before. */
export function renewed(code) { let is = seen.get(code); if (is === undefined) { is = now.get(nameOf(code)) ?? second(code) ?? code; if (seen.size > 400) seen.clear(); seen.set(code, is); } return is; }
/** Whether this is a tool that came with the product, and that nobody has changed. */
export const isOurs = (code) => ours.has(renewed(code)) && renewed(code) === code;
