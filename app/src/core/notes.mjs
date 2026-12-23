// One person's notes about a canvas, in parts: what they allowed, what its tools keep for them, what they have begun to write. Several tabs may have the same notes open,
// so what is written down is never all of them, but only what has been changed, name by name.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** What `now` has that `was` had not: { cam, parts: { part: { name: value } } }. What is gone is null. */
export const news = (was, now, parts) => ({ cam: now.cam, parts: Object.fromEntries(parts.map((part) => { const a = was?.[part] ?? {}, b = now[part] ?? {}; return [part, Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k])).map((k) => [k, b[k] ?? null]))]; })) });
/** Two of these as one, the later one last. */
export const both = (a, b) => (a ? { cam: b.cam ?? a.cam, parts: Object.fromEntries([...new Set([...Object.keys(a.parts), ...Object.keys(b.parts)])].map((part) => [part, { ...a.parts[part], ...b.parts[part] }])) } : b);
/** The notes with that in them. */
export function noted(notes, { cam, parts }) {
  const out = { ...notes, ...(cam && { cam }) }; for (const [part, some] of Object.entries(parts)) { const to = (out[part] = { ...notes?.[part] }); for (const [k, v] of Object.entries(some)) if (v === null) delete to[k]; else to[k] = v; } return out;
}
/** Takes over into `mine` what the notes are now, but for what has been changed there since `then`: that comes with the next time. What another tab has given up is given up here too. */
export function follow(mine, then, now, parts) { for (const part of parts) { const to = (mine[part] ??= {}), is = now[part] ?? {}; for (const k of new Set([...Object.keys(to), ...Object.keys(is)])) if (same(to[k], then[part]?.[k])) { if (k in is) to[k] = structuredClone(is[k]); else delete to[k]; } } }
