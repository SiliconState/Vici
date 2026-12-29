/** A few names as one says them. */
export const listed = (names) => { const all = [...new Set(names)], some = all.length > 3 ? [...all.slice(0, 2), `${all.length - 2} more`] : all; return some.length > 1 ? `${some.slice(0, -1).join(', ')} and ${some.at(-1)}` : some[0] ?? ''; };
