// Puts a stop into every loop of a piece, so that one which never ends stops itself instead of freezing the canvas. The code
// people see and models change stays as it was written: this is done only to the copy that runs, and moves no line.
const WORD = /[\w$]/, BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'await', 'yield', 'instanceof']);

/** JavaScript with `__go()` asked before each round of while, do-while and for(;;) loops. */
export function guardLoops(js) {
  const puts = [], open = []; let i = 0, last = '', word = ''; // `last`: the last character that meant something; `word`: the word it ended, if it did
  const skip = (j) => { for (;;) { while (/\s/.test(js[j] ?? '')) j++; if (js[j] === '/' && js[j + 1] === '/') { while (j < js.length && js[j] !== '\n') j++; } else if (js[j] === '/' && js[j + 1] === '*') { const e = js.indexOf('*/', j + 2); j = e < 0 ? js.length : e + 2; } else return j; } };
  while (i < js.length) {
    i = skip(i); const c = js[i]; if (c === undefined) break;
    if (c === '"' || c === "'") { i++; while (i < js.length && js[i] !== c && js[i] !== '\n') i += js[i] === '\\' ? 2 : 1; i++; last = c; word = ''; continue; }
    if (c === '`') { i = text(i + 1); continue; }
    if (c === '/' && (!last || (word ? BEFORE_REGEX.has(word) : !/[)\]}"'`]/.test(last)))) { let set = false; i++; while (i < js.length && js[i] !== '\n' && (set || js[i] !== '/')) { if (js[i] === '\\') i++; else if (js[i] === '[') set = true; else if (js[i] === ']') set = false; i++; } i++; last = '/'; word = 'x'; continue; }
    if (WORD.test(c)) {
      let j = i; while (WORD.test(js[j] ?? '')) j++; const w = js.slice(i, j), dot = last === '.' && js[i - 2] !== '.'; let k = skip(j);
      if (!dot && w === 'for' && js.startsWith('await', k)) k = skip(k + 5);
      if (!dot && (w === 'while' || w === 'for') && js[k] === '(') { if (w === 'while') puts.push([k + 1, '__go(),']); open.push(w === 'for' ? { loop: true } : {}); i = k + 1; last = '('; word = ''; continue; }
      i = j; last = js[j - 1]; word = w; continue;
    }
    if (c === '(' || c === '[' || c === '{') open.push({});
    if (c === ')' || c === ']') open.pop();
    if (c === '}') { const was = open.pop(); if (was?.text) { i = text(i + 1); continue; } }
    if (c === ';' && open.at(-1)?.loop) { open.at(-1).loop = false; const k = skip(i + 1); puts.push([i + 1, js[k] === ';' ? '__go()' : '__go(),']); }
    i++; last = c; word = '';
  }
  /** The rest of a template from `j` on; code inside ${ } is read as code. */
  function text(j) { while (j < js.length) { if (js[j] === '\\') j += 2; else if (js[j] === '`') { last = '`'; word = ''; return j + 1; } else if (js[j] === '$' && js[j + 1] === '{') { open.push({ text: true }); last = '{'; word = ''; return j + 2; } else j++; } return j; }
  let out = '', at = 0; for (const [p, what] of puts) { out += js.slice(at, p) + what; at = p; } return out + js.slice(at);
}
/** The same for the scripts written inside a page. Those that load a file, or are not JavaScript, are left alone. */
export const guardPage = (html) => html.replace(/(<script\b([^>]*)>)([\s\S]*?)(<\/script\s*>)/gi, (all, tag, how, js, end) => (/\bsrc\s*=/i.test(how) || /type\s*=\s*["']?(?!text\/javascript|application\/javascript|module)[\w/+-]+/i.test(how) ? all : tag + guardLoops(js) + end));
