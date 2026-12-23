// Puts a stop into every loop of a piece, so that one which never ends stops itself instead of freezing the canvas. The code
// people see and models change stays as it was written: this is done only to the copy that runs, and moves no line. In the same go
// `space.spread(` is given a way to look around where it stands, because its work is taken elsewhere (around.mjs).
// What may stand after for (… of …) without braces and takes no question before it: loops ask for themselves, and the others are over after one round or have a block of their own.
const ALONE = new Set(['for', 'while', 'do', 'try', 'switch', 'return', 'throw', 'break', 'continue', 'var', 'let', 'const', 'debugger', 'with', 'function', 'class', 'async']);
const WORD = /(?!\s)[\w$\u0080-\uffff]/, BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'await', 'yield', 'instanceof']);

/** JavaScript with `__go()` asked before each round of while, do-while and for(;;) loops, and in each round of for…of: a list that grows while it is gone through never ends either.
 * `seen` hears every word that is code. With `remove` it takes out what it had put in. */
export function guardLoops(js, seen = null, remove = false) {
  const puts = [], open = []; let i = 0, last = '', word = '', before = ''; // `last`: the last character that meant something; `word`: the word it ended, if it did
  const stop = (at) => { if (!remove) puts.push([at, js[skip(at)] === ';' ? '__go()' : '__go(),']); else if (js.startsWith('__go()', at)) puts.push([at, '', js[at + 6] === ',' ? 7 : 6]); };
  /** Into the body of a for…of that begins at `at`. */
  const inside = (at) => {
    if (js[at] === '{') { if (!remove) puts.push([at + 1, '__go();']); else if (js.startsWith('__go();', at + 1)) puts.push([at + 1, '', 7]); return; }
    let j = at; while (WORD.test(js[j] ?? '')) j++; const w = js.slice(at, j), next = skip(j); if (w === 'if' && js[next] === '(') return stop(next + 1); if (js[at] === undefined || (w && w !== '__go' && (ALONE.has(w) || js[next] === ':'))) return; stop(at);
  };
  const skip = (j) => { for (;;) { while (/\s/.test(js[j] ?? '')) j++; if (js[j] === '/' && js[j + 1] === '/') { while (j < js.length && !/[\n\r\u2028\u2029]/.test(js[j])) j++; } else if (js[j] === '/' && js[j + 1] === '*') { const e = js.indexOf('*/', j + 2); j = e < 0 ? js.length : e + 2; } else return j; } };
  while (i < js.length) {
    i = skip(i); const c = js[i]; if (c === undefined) break;
    if (c === '"' || c === "'") { i++; while (i < js.length && js[i] !== c && js[i] !== '\n') i += js[i] === '\\' ? 2 : 1; i++; last = c; word = ''; continue; }
    if (c === '`') { i = text(i + 1); continue; }
    if (c === '.' && js.startsWith('...', i)) { i += 3; last = '...'; word = ''; continue; }
    if ((c === '+' || c === '-') && js[i + 1] === c) { i += 2; last = c; word = 'x'; continue; }
    if (c === '/' && (!last || (word ? BEFORE_REGEX.has(word) : !/[)\]}"'`]/.test(last)))) { let set = false; i++; while (i < js.length && js[i] !== '\n' && (set || js[i] !== '/')) { if (js[i] === '\\') i++; else if (js[i] === '[') set = true; else if (js[i] === ']') set = false; i++; } i++; last = '/'; word = 'x'; continue; }
    if (WORD.test(c)) {
      let j = i; while (WORD.test(js[j] ?? '')) j++; const w = js.slice(i, j), dot = last === '.'; let k = skip(j); seen?.(w, dot, last, js.slice(k, k + 2));
      if (!remove && dot && w === 'spread' && before === 'space') { const call = js.startsWith('?.', k) ? skip(k + 2) : k; if (js[call] === '(') puts.push([call, call === k ? '.call' : 'call'], [call + 1, '(__n)=>eval(__n),']); } before = dot ? '' : w;
      if (!dot && w === 'of' && open.at(-1)?.loop) open.at(-1).of = true; if (!dot && w === 'for' && js.startsWith('await', k)) k = skip(k + 5);
      if (!dot && (w === 'while' || w === 'for' || w === 'if') && js[k] === '(') { if (w === 'while') stop(k + 1); open.push({ head: true, loop: w === 'for' }); i = k + 1; last = '('; word = ''; continue; }
      i = j; last = js[j - 1]; word = dot ? 'x' : w; continue;
    }
    if (c === '(' || c === '[' || c === '{') open.push({});
    if (c === ')' || c === ']') { const was = open.pop(); if (was?.head) { i++; last = ';'; word = ''; if (was.loop && was.of) inside(skip(i)); continue; } } // a statement begins there, so a / does too
    if (c === '}') { const was = open.pop(); if (was?.text) { i = text(i + 1); continue; } }
    if (c === ';' && open.at(-1)?.loop) { open.at(-1).loop = false; stop(i + 1); }
    i++; last = c; word = '';
  }
  /** The rest of a template from `j` on; code inside ${ } is read as code. */
  function text(j) { while (j < js.length) { if (js[j] === '\\') j += 2; else if (js[j] === '`') { last = '`'; word = ''; return j + 1; } else if (js[j] === '$' && js[j + 1] === '{') { open.push({ text: true }); last = '{'; word = ''; return j + 2; } else j++; } return j; }
  let out = '', at = 0; for (const [p, what, drop = 0] of puts) { out += js.slice(at, p) + what; at = p + drop; } return out + js.slice(at);
}
/** The names in some JavaScript that stand on their own, each with what is read from it: in `cv.width * 2`, cv with { width }. */
export function names(js) {
  const out = new Map(); let from = null;
  guardLoops(js, (w, dot, last, next) => { if (dot) { if (from !== null) out.get(from).add(w); from = null; return; } from = null; if ((last === '{' || last === ',') && next[0] === ':') return; if (!out.has(w)) out.set(w, new Set()); if (next === '?.' || (next[0] === '.' && next[1] !== '.')) from = w; });
  return out;
}
/** The same stops for the scripts written inside a page. Those that load a file, or are not JavaScript, are left alone. */
export const guardPage = (html) => html.replace(SCRIPT, (all, tag, how, js, end) => (other(how) ? all : tag + guardLoops(js) + end));
const SCRIPT = /(<script\b([^>]*)>)([\s\S]*?)(<\/script\s*>)/gi, other = (how) => /\bsrc\s*=/i.test(how) || /type\s*=\s*["']?(?!text\/javascript|application\/javascript|module)[\w/+-]+/i.test(how);

/** Browsers count the lines of a script that is written into a page from where that script begins. With as many empty lines before it as there are lines above it, they count as somebody does who
 * reads the page. Firefox counts from where the page begins (`whole`), so there it is left as it is. Safari says nothing at all about what goes wrong in a sealed page, except in a script that has
 * an address of the page's own: `away` gives it one. Comes back with the page, and with `line`, which knows the numbers that are in no script and so say nothing. */
export function placed(html, { whole = false, away = null } = {}) {
  const spans = [], count = (s) => s.split('\n').length - 1, name = '//# sourceURL=tool.js'; let at = 0, line = 1;
  const out = html.replace(SCRIPT, (all, tag, how, js, end, i) => {
    line += count(html.slice(at, (at = i + tag.length))); if (other(how)) return all; spans.push([line, line + count(js)]); if (whole) return all; const down = '\n'.repeat(line - 1);
    if (away) return `${(/\bmodule\b/i.test(how) ? tag : tag.replace(/\s(?:defer|async)\b(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]*))?/gi, '')).slice(0, -1)} src="${away(down + js)}">${end}`; // those two words mean something only now
    return tag + (line > 1 ? name + down + js : `${js}\n${name}`) + end;
  });
  return { html: out, line: (n) => (spans.some(([a, b]) => n >= a && n <= b) ? n : null) };
}
