// What a piece of work uses from around it. Work runs away from the page it was written in, on other computers, but people and models
// write it like any other function: it uses the numbers, lists and helpers that stand next to it. So those are looked up where it
// was written, and go along: values as they are now, functions as their text, and of things that belong to the page what is read of them.
import { guardLoops, names } from './loops.mjs';

const WORDS = new Set('await break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof let new null return super switch this throw true try typeof var void while with yield arguments eval undefined NaN Infinity space piece'.split(' '));
// what a worker has of its own, under the same names
const THERE = 'Object Array Number String Boolean Symbol BigInt Math JSON Date RegExp Map Set WeakMap WeakSet Promise Proxy Reflect Atomics Intl WebAssembly Error TypeError RangeError SyntaxError ArrayBuffer SharedArrayBuffer DataView Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array Float32Array Float64Array BigInt64Array BigUint64Array TextEncoder TextDecoder URL URLSearchParams Blob ImageData OffscreenCanvas Path2D DOMMatrix DOMPoint DOMRect structuredClone atob btoa queueMicrotask setTimeout clearTimeout setInterval clearInterval performance crypto console parseInt parseFloat isNaN isFinite encodeURIComponent decodeURIComponent encodeURI decodeURI globalThis self'.split(' ');
let known = null; const knownAs = (v) => {
  if (!known) { known = new Map(); for (const n of THERE) { let v; try { v = globalThis[n]; } catch { continue; } if (v === null || v === undefined || v === globalThis) continue; if (!known.has(v)) known.set(v, n); for (const k of Object.getOwnPropertyNames(v)) { const f = Object.getOwnPropertyDescriptor(v, k).value; if (typeof f === 'function' && /^[A-Za-z]\w*$/.test(k) && k !== 'constructor' && !known.has(f)) known.set(f, `${n}.${k}`); } } }
  return known.get(v);
};
const source = (f) => Function.prototype.toString.call(f), textOf = (f) => knownAs(f) ?? guardLoops(source(f), null, true), own = (f) => typeof f === 'function' && !/\{\s*\[native code\]\s*\}\s*$/.test(source(f)); // without the stops for loops that never end: work may take long
/** A function's text as an expression: one written inside an object, `f(x) { }`, is none by itself. */
const asValue = (f) => { const t = textOf(f); try { Function(`(${t}\n)`); return `(${t}\n)`; } catch { return `Object.values({${t}\n})[0]`; } };
const elsewhere = (x) => { try { return x !== globalThis && x.window === x; } catch { return true; } }; // the page around this one, and others
const LOCKED = Symbol('not to be read'), held = (x) => Object.keys(x).map((k) => { try { return x[k]; } catch { return LOCKED; } });
const plainOf = (x) => { const p = Object.getPrototypeOf(x); return p === null || p === Object.prototype; };
/** Whether it can go as it is: numbers, text, lists, objects, dates, maps, sets and typed arrays, all the way down. */
function goes(x, inside = new Set()) {
  if (x === null || ['undefined', 'string', 'boolean', 'number', 'bigint'].includes(typeof x)) return true; if (typeof x !== 'object' || inside.has(x) || x === globalThis || elsewhere(x)) return false;
  if (ArrayBuffer.isView(x) || x instanceof ArrayBuffer || x instanceof Date) return true; const list = Array.isArray(x) || x instanceof Set || x instanceof Map ? x : plainOf(x) ? held(x) : null; if (!list) return false;
  inside.add(x); for (const y of list) if (!goes(y, inside)) return false; inside.delete(x); return true;
}

/** The work as text that stands on its own, and the values that go with it: { code, data }. `look(name)` gives what a name means where the work was written. */
export function takeAlong(work, look, data) {
  const found = new Map(), order = [], values = [], ready = new Map();
  const follow = (js) => {
    for (const [name, used] of names(js)) {
      const was = found.get(name); if (was) { for (const u of used) was.used.add(u); continue; } if (WORDS.has(name) || /^\d/.test(name)) continue;
      let value; try { value = look(name); } catch { continue; } if ((value !== undefined && knownAs(value) === name) || (value && typeof value === 'object' && elsewhere(value))) continue; found.set(name, { value, used });
      try { inner(value, 0); if (value && typeof value === 'object' && !goes(value) && !Array.isArray(value) && !plainOf(value)) for (const k of used) inner(value[k], 1); } catch { /* there are things that do not let themselves be looked at */ } order.push(name); // what it needs itself comes before it
    }
  };
  const inner = (v, deep) => { if (own(v)) return follow(textOf(v)); if (v === null || typeof v !== 'object' || deep > 3 || goes(v)) return; const C = v.constructor; if (own(C) && !plainOf(v)) follow(textOf(C)); if (Array.isArray(v) || plainOf(v) || own(C)) for (const x of held(v).slice(0, 500)) inner(x, deep + 1); };
  const put = (v) => `__around[${values.push(v) - 1}]`, parts = (v, keys, deep) => `{ ${keys.map((k) => { let x; try { x = v[k]; } catch { return null; } const t = say(x, new Set(), deep + 1); return t && `${JSON.stringify(k)}: ${t}`; }).filter(Boolean).join(', ')} }`;
  /** A value as an expression, or null for what only a page has. The values themselves are not in the text: so it stays the same, and the workers stay warm, when only they change. */
  const say = (v, used, deep = 0) => {
    const as = knownAs(v); if (as) return as; if (typeof v === 'function') return own(v) ? asValue(v) : null; if (v instanceof RegExp) return String(v); if (typeof v === 'symbol' || deep > 3 || (v && typeof v === 'object' && elsewhere(v))) return null;
    if (goes(v)) return !deep && v && (Array.isArray(v) || (typeof v === 'object' && !ArrayBuffer.isView(v) && plainOf(v))) ? `Object.freeze(${put(v)})` : put(v); // what the work adds to a list outside itself would be lost there: so that is said
    if (Array.isArray(v)) return `[${v.slice(0, 500).map((x) => say(x, new Set(), deep + 1) ?? 'undefined').join(', ')}]`; if (plainOf(v)) return parts(v, Object.keys(v).slice(0, 500), deep);
    if (own(v.constructor)) return `Object.setPrototypeOf(${parts(v, Object.keys(v).slice(0, 500), deep)}, ${ready.get(v.constructor) ?? asValue(v.constructor)}.prototype)`;
    const some = [...used].filter((k) => { try { return v[k] !== undefined && say(v[k], new Set(), 3) !== null; } catch { return false; } }); return some.length ? parts(v, some, deep) : null; // of a <canvas>, say, its width
  };
  follow(textOf(work)); const as = goes(data); if (!as) inner(data, 0); const lines = order.map((n) => { const { value, used } = found.get(n); try { const t = say(value, used); if (t && typeof value === 'function') ready.set(value, n); return t && `const ${n} = ${t};`; } catch { return null; } }).filter(Boolean);
  if (as && !lines.length) return { code: textOf(work), data }; const given = as ? '__data' : say(data, new Set(), 1) ?? 'undefined';
  return { code: `(() => { let __was, __do; return (__item, __d) => { if (__was !== __d) { __was = __d; __do = (({ around: __around, data: __data }) => { ${lines.join('\n')}\nconst __work = ${asValue(work)}, __given = ${given}; return (__x) => __work(__x, __given); })(__d); } return __do(__item); }; })()`, data: { around: values, ...(as && { data }) } };
}
