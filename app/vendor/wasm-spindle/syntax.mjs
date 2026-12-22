// Zero-dependency DOM-safe syntax highlighter for Wasm Spindle.
// Uses pure textNode/span construction (never innerHTML) so untrusted code from models
// or workspaces can never inject markup. Supports JS/TS, Python, Rust, C/C++/Go/Java,
// Shell, JSON, YAML/TOML, HTML/XML/CSS, SQL, and Diff.

const EXT_LANG = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'ts', tsx: 'ts',
  py: 'py', pyw: 'py',
  rs: 'rs',
  c: 'c', h: 'c', cpp: 'c', cc: 'c', cxx: 'c', hpp: 'c', go: 'go', java: 'java',
  sh: 'sh', bash: 'sh', zsh: 'sh',
  json: 'json', jsonc: 'json', geojson: 'json',
  yml: 'yaml', yaml: 'yaml', toml: 'toml', ini: 'toml',
  html: 'html', htm: 'html', xml: 'html', svg: 'html',
  css: 'css', scss: 'css',
  sql: 'sql',
  diff: 'diff', patch: 'diff',
  md: 'md', markdown: 'md',
};

const ALIAS = {
  javascript: 'js', typescript: 'ts', jsx: 'js', tsx: 'ts', node: 'js',
  python: 'py', python3: 'py',
  rust: 'rs',
  'c++': 'c', cxx: 'c', cc: 'c', golang: 'go',
  shell: 'sh', bash: 'sh', zsh: 'sh', posix: 'sh',
  yml: 'yaml', xml: 'html', svg: 'html', htm: 'html',
  patch: 'diff',
};

export function normalizeLang(raw) {
  if (!raw) return '';
  const low = String(raw).trim().toLowerCase().replace(/^\./, '');
  return ALIAS[low] ?? EXT_LANG[low] ?? low;
}

export function langFromPath(path) {
  if (!path) return '';
  const base = path.split('/').pop() ?? '';
  if (/^(Makefile|Dockerfile)$/i.test(base)) return 'sh';
  const dot = base.lastIndexOf('.');
  if (dot < 0) return '';
  return normalizeLang(base.slice(dot + 1));
}

const KW = {
  js: new Set(['async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for', 'from', 'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'of', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'void', 'while', 'with', 'yield']),
  ts: new Set(['abstract', 'any', 'as', 'async', 'await', 'boolean', 'break', 'case', 'catch', 'class', 'const', 'continue', 'declare', 'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'from', 'function', 'if', 'implements', 'import', 'in', 'infer', 'instanceof', 'interface', 'is', 'keyof', 'let', 'module', 'namespace', 'never', 'new', 'null', 'number', 'object', 'of', 'override', 'private', 'protected', 'public', 'readonly', 'return', 'satisfies', 'static', 'string', 'super', 'switch', 'symbol', 'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'unknown', 'var', 'void', 'while', 'yield']),
  py: new Set(['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'case', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'match', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield']),
  rs: new Set(['as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else', 'enum', 'extern', 'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move', 'mut', 'pub', 'ref', 'return', 'Self', 'self', 'static', 'struct', 'super', 'trait', 'true', 'type', 'unsafe', 'use', 'where', 'while']),
  c: new Set(['auto', 'bool', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extern', 'false', 'float', 'for', 'goto', 'if', 'inline', 'int', 'long', 'NULL', 'nullptr', 'register', 'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'switch', 'true', 'typedef', 'union', 'unsigned', 'void', 'volatile', 'while', 'class', 'namespace', 'template', 'typename', 'public', 'private', 'protected', 'virtual', 'override', 'new', 'delete', 'using', 'constexpr']),
  go: new Set(['break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else', 'fallthrough', 'false', 'for', 'func', 'go', 'goto', 'if', 'import', 'interface', 'iota', 'map', 'nil', 'package', 'range', 'return', 'select', 'struct', 'switch', 'true', 'type', 'var']),
  java: new Set(['abstract', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'false', 'final', 'finally', 'float', 'for', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'new', 'null', 'package', 'private', 'protected', 'public', 'record', 'return', 'short', 'static', 'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'true', 'try', 'var', 'void', 'while']),
  sh: new Set(['if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'until', 'do', 'done', 'case', 'esac', 'in', 'function', 'local', 'export', 'unset', 'readonly', 'return', 'exit', 'break', 'continue', 'set', 'shift', 'trap', 'exec', 'eval', 'source', 'true', 'false']),
  sql: new Set(['SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE', 'INDEX', 'VIEW', 'DROP', 'ALTER', 'ADD', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'ON', 'AS', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'ORDER', 'BY', 'GROUP', 'HAVING', 'LIMIT', 'OFFSET', 'DISTINCT', 'UNION', 'ALL', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'EXISTS', 'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'DEFAULT', 'UNIQUE', 'WITH', 'RECURSIVE', 'BEGIN', 'COMMIT', 'ROLLBACK', 'PRAGMA', 'EXPLAIN', 'TRUE', 'FALSE']),
};

/** Tokenizes `text` into [{ type, text }] runs (pure JS, no DOM dependency for unit tests). */
export function tokenize(text, rawLang = '') {
  const lang = normalizeLang(rawLang);
  if (!text || !lang) return [{ type: '', text: String(text ?? '') }];
  if (lang === 'diff') return tokenizeDiff(text);
  if (lang === 'html') return tokenizeHtml(text);
  if (lang === 'css') return tokenizeCss(text);
  if (lang === 'json') return tokenizeJson(text);
  if (lang === 'yaml' || lang === 'toml') return tokenizeConfig(text, lang);
  return tokenizeCode(text, lang);
}

function tokenizeDiff(text) {
  const tokens = [];
  for (const line of text.split(/(?<=\n)/)) {
    let type = '';
    if (line.startsWith('+++') || line.startsWith('---')) type = 'kw';
    else if (line.startsWith('@@')) type = 'type';
    else if (line.startsWith('+')) type = 'add';
    else if (line.startsWith('-')) type = 'del';
    tokens.push({ type, text: line });
  }
  return tokens;
}

function tokenizeJson(text) {
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  return scanRegex(text, re, (m) => {
    if (m[1]) return m[2] ? [{ type: 'key', text: m[1] }, { type: '', text: m[2] }] : [{ type: 'str', text: m[1] }];
    if (/^[tfn]/.test(m[0])) return [{ type: 'kw', text: m[0] }];
    return [{ type: 'num', text: m[0] }];
  });
}

function tokenizeConfig(text, lang) {
  const re = lang === 'toml'
    ? /(#[^\n]*)|(\[[^\n\]]+\])|("(?:\\.|[^"\\])*"|'[^'\n]*')|(^[\t ]*[A-Za-z0-9_.-]+)(?=\s*=)|\b(?:true|false)\b|\b\d+(?:\.\d+)?\b/gm
    : /(#[^\n]*)|("(?:\\.|[^"\\])*"|'[^'\n]*')|(^[\t ]*(?:-\s+)?[A-Za-z0-9_.-]+)(?=\s*:)|\b(?:true|false|null|yes|no)\b|\b\d+(?:\.\d+)?\b/gm;
  return scanRegex(text, re, (m) => {
    if (m[1]) return [{ type: 'com', text: m[1] }];
    if (lang === 'toml' && m[2]) return [{ type: 'type', text: m[2] }];
    const str = lang === 'toml' ? m[3] : m[2];
    const key = lang === 'toml' ? m[4] : m[3];
    if (str) return [{ type: 'str', text: str }];
    if (key) return [{ type: 'key', text: key }];
    if (/^\d/.test(m[0])) return [{ type: 'num', text: m[0] }];
    return [{ type: 'kw', text: m[0] }];
  });
}

function tokenizeHtml(text) {
  const re = /(<!--[\s\S]*?-->)|(<\/?[A-Za-z][A-Za-z0-9:-]*)|(\s+[A-Za-z_:][A-Za-z0-9_.:-]*)(=)?|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\/?>)/g;
  return scanRegex(text, re, (m) => {
    if (m[1]) return [{ type: 'com', text: m[1] }];
    if (m[2]) return [{ type: 'tag', text: m[2] }];
    if (m[3]) return m[4] ? [{ type: 'attr', text: m[3] }, { type: '', text: m[4] }] : [{ type: 'attr', text: m[3] }];
    if (m[5]) return [{ type: 'str', text: m[5] }];
    return [{ type: 'tag', text: m[0] }];
  });
}

function tokenizeCss(text) {
  const re = /(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(@[a-z-]+)|(--[a-zA-Z0-9-]+)|([a-z-]+)(?=\s*:)|(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms|deg|fr)?\b)/g;
  return scanRegex(text, re, (m) => {
    if (m[1]) return [{ type: 'com', text: m[1] }];
    if (m[2]) return [{ type: 'str', text: m[2] }];
    if (m[3]) return [{ type: 'kw', text: m[3] }];
    if (m[4]) return [{ type: 'attr', text: m[4] }];
    if (m[5]) return [{ type: 'key', text: m[5] }];
    return [{ type: 'num', text: m[0] }];
  });
}

function tokenizeCode(text, lang) {
  const words = KW[lang] ?? KW.js;
  const hashComment = lang === 'py' || lang === 'sh';
  const sqlComment = lang === 'sql';
  const re = hashComment
    ? /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\$[A-Za-z_][A-Za-z0-9_]*|\$\{[^}]+\})|\b(0[xXbBoO][0-9a-fA-F_]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b|\b([A-Za-z_][A-Za-z0-9_]*)\b/g
    : sqlComment
      ? /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:''|[^'])*'|"(?:\\.|[^"\\])*")|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_][A-Za-z0-9_]*)\b/g
      : /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(#[a-z]+(?=\s))|\b(0[xXbBoO][0-9a-fA-F_]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b|\b([A-Za-z_$][A-Za-z0-9_$]*)\b/g;
  return scanRegex(text, re, (m, full) => {
    if (m[1]) return [{ type: 'com', text: m[1] }];
    if (m[2]) return [{ type: 'str', text: m[2] }];
    if (hashComment && m[3]) return [{ type: 'attr', text: m[3] }];
    if (!hashComment && !sqlComment && m[3]) return [{ type: 'kw', text: m[3] }];
    const num = sqlComment ? m[3] : m[4];
    const id = sqlComment ? m[4] : m[5];
    if (num) return [{ type: 'num', text: num }];
    if (id) {
      const check = sqlComment ? id.toUpperCase() : id;
      if (words.has(check)) return [{ type: 'kw', text: id }];
      const next = full[m.index + id.length];
      if (next === '(') return [{ type: 'fn', text: id }];
      if (/^[A-Z][A-Za-z0-9_]*$/.test(id) && !sqlComment) return [{ type: 'type', text: id }];
    }
    return [{ type: '', text: m[0] }];
  });
}

function scanRegex(text, re, classify) {
  const out = [];
  let last = 0;
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push({ type: '', text: text.slice(last, m.index) });
    out.push(...classify(m, text));
    last = re.lastIndex;
    if (m[0].length === 0) re.lastIndex++;
  }
  if (last < text.length) out.push({ type: '', text: text.slice(last) });
  return out;
}

/** Appends syntax-highlighted nodes for `text` into `parent` (DocumentFragment or Element). */
export function highlightInto(parent, text, lang = '') {
  const tokens = tokenize(text, lang);
  for (const tok of tokens) {
    if (!tok.text) continue;
    if (!tok.type) parent.append(document.createTextNode(tok.text));
    else {
      const span = document.createElement('span');
      span.className = `tok-${tok.type}`;
      span.textContent = tok.text;
      parent.append(span);
    }
  }
  return parent;
}

/** Renders syntax-highlighted code with optional line numbers and highlighted target line. */
export function renderCodeBlock(text, lang = '', { lineNumbers = true, highlightLine = 0 } = {}) {
  const pre = document.createElement('pre');
  pre.className = `code${lineNumbers ? ' with-lines' : ''}`;
  const norm = normalizeLang(lang);
  if (norm) pre.dataset.lang = norm;
  if (!lineNumbers) {
    highlightInto(pre, text, norm);
    return pre;
  }
  const lines = String(text ?? '').split('\n');
  // Highlight whole text first so multi-line comments/strings stay accurate, then split by \n.
  const tokens = tokenize(text, norm);
  const perLine = Array.from({ length: lines.length }, () => []);
  let lineIdx = 0;
  for (const tok of tokens) {
    const parts = tok.text.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) lineIdx++;
      if (parts[i] && lineIdx < perLine.length) perLine[lineIdx].push({ type: tok.type, text: parts[i] });
    }
  }
  const digits = String(lines.length).length;
  pre.style.setProperty('--ln-w', `${Math.max(2, digits) + 1}ch`);
  const frag = document.createDocumentFragment();
  for (let i = 0; i < perLine.length; i++) {
    const num = i + 1;
    const row = document.createElement('span');
    row.className = `code-line${highlightLine === num ? ' hl' : ''}`;
    row.dataset.line = String(num);
    const gutter = document.createElement('span');
    gutter.className = 'code-ln';
    gutter.setAttribute('aria-hidden', 'true');
    gutter.dataset.ln = String(num);
    const content = document.createElement('span');
    content.className = 'code-tx';
    for (const tok of perLine[i]) {
      if (!tok.type) content.append(document.createTextNode(tok.text));
      else {
        const span = document.createElement('span');
        span.className = `tok-${tok.type}`;
        span.textContent = tok.text;
        content.append(span);
      }
    }
    if (i < perLine.length - 1) content.append(document.createTextNode('\n'));
    row.append(gutter, content);
    frag.append(row);
  }
  pre.append(frag);
  return pre;
}
