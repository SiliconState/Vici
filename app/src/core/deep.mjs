/** How deep a value may be nested. From some thousands on, a browser can still read one, but not hand it to a tool or put it away again, each from another depth on. So one such record would stop every tool
 * that shows its kind, for all who are here and for good. What lies deeper is left out when it is read, by every copy alike. */
export const DEEP = 1000, TOO_DEEP = `That is nested too deeply to be kept: ${DEEP} levels at most.`;
/** Leaves out what lies deeper than that, or, with `only`, just says whether there is anything. `text`: the same as it is written; if that is shorter than two signs for each level, it cannot have so many. */
export function trim(x, text, only = false) {
  if (x === null || typeof x !== 'object' || text.length < 2 * DEEP) return false; let cut = false; const todo = [x], depth = [1];
  while (todo.length) { const o = todo.pop(), n = depth.pop(), look = (k) => { const y = o[k]; if (y === null || typeof y !== 'object') return; if (n < DEEP) { todo.push(y); depth.push(n + 1); } else { cut = true; if (!only) o[k] = null; } }; if (Array.isArray(o)) for (let i = 0; i < o.length; i++) look(i); else for (const k of Object.keys(o)) look(k); }
  return cut;
}
