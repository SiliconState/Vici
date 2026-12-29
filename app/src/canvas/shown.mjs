// What stands in a step of a trail (trail.mjs), the way people read it: words as words, a change as what was there and what is there now, code in its colours, records by what they
// say, and what a model was given as the things it was given. Whatever is written while one looks is added to, never drawn anew: somebody may be reading it, or have marked it.
import { el, toClipboard } from './dom.mjs'; import { listed } from './listed.mjs'; import { compared } from './diff.mjs'; import { readAnswer } from './guide.mjs'; import { written } from './prose.mjs';

const counted = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`, says = (e, t) => { if (e.textContent !== t) e.textContent = t; };
/** Puts `want`, [[key, what, make], …], into the box in this order. What is there already stays the element it is, and is only told when something in it is different. */
function keep(box, was, want) {
  const now = new Map(); let at = box.firstChild;
  for (const [key, what, make] of want) { const r = was.get(key) ?? make(), is = JSON.stringify(what); now.set(key, r); if (r.is !== is) { r.is = is; r.show(what); } if (r.el === at) at = at.nextSibling; else box.insertBefore(r.el, at); }
  while (at) { const next = at.nextSibling; at.remove(); at = next; } return now;
}

// --- code. The editor knows these languages better, but it is a large file that comes only when somebody writes code. For reading, a few colours are enough.
const STYLE = [/(\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(#[\da-f]{3,8}(?![\w-])|(?<![\w#-])-?\.?\d[\d.]*(?:%|[a-z]+)?)|(--[\w-]+|(?<![\w-])[a-z-]+(?=\s*:\s))|(@[a-z-]+|![a-z]+)/gi, ['note', 'text', 'value', 'name', 'word']];
const WORK = [/(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(`(?:\\[\s\S]|[^`\\])*`?|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|(?<![\w$.])(\d[\w.]*|true|false|null|undefined|NaN|Infinity)(?![\w$])|(?<![\w$.])(const|let|var|function|return|if|else|for|while|do|of|in|new|await|async|class|extends|this|super|try|catch|finally|throw|typeof|instanceof|switch|case|default|break|continue|delete|void|yield|import|export|from)(?![\w$])|(?<![\w$])([\w$]+)(?=\()/g, ['note', 'text', 'value', 'word', 'name']];
const PART = [/(?<![\w:@.-])([\w:@.-]+)(?=\s*=)|("[^"]*"|'[^']*'|(?=[^\s"'>=])(?<==\s*)[^\s"'>=]+)/g, ['name', 'text']], TAG = /(<!--[\s\S]*?(?:-->|$))|<\/?([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>?/gi;
/** Code by its lines, each as [[colour or nothing, text], …]. */
export function coloured(code, kind = /^\s*</.test(code) ? 'html' : 'js') {
  const out = [[]], put = (is, text) => text.split('\n').forEach((t, n) => { if (n) out.push([]); if (t) out.at(-1).push([is, t]); }), low = code.toLowerCase();
  const by = ([marks, names], text) => { let at = 0; for (const m of text.matchAll(marks)) { put('', text.slice(at, m.index)); put(names[m.slice(1).findIndex((x) => x !== undefined)], m[0]); at = m.index + m[0].length; } put('', text.slice(at)); };
  if (kind === 'css') by(STYLE, code); else if (kind !== 'html') by(WORK, code); else {
    let at = 0, m; TAG.lastIndex = 0;
    while ((m = TAG.exec(code))) {
      put('', code.slice(at, m.index)); at = TAG.lastIndex; if (m[1]) { put('note', m[1]); continue; } const name = m[2].toLowerCase(), first = m[0].indexOf(m[2]) + m[2].length; put('tag', m[0].slice(0, first)); by(PART, m[3]); put('tag', m[0].slice(first + m[3].length));
      if ((name === 'style' || name === 'script') && m[0][1] !== '/') { const end = low.indexOf(`</${name}`, at), to = end < 0 ? code.length : end; by(name === 'style' ? STYLE : WORK, code.slice(at, to)); TAG.lastIndex = at = to; }
    }
    put('', code.slice(at));
  }
  return out;
}
/** A line that is too long goes on below, set in a little further than it began. */
const line = (tag, text, ...kids) => { const e = el(tag, { className: 'line' }, ...kids), n = /^\s*/.exec(text)[0].length; if (n) e.style.setProperty('--in', Math.min(n, 14)); return e; };
class Code {
  constructor() { this.rows = []; this.el = el('div', { className: 'lines', dir: 'ltr', translate: false }); }
  show({ code, kind }) {
    const all = coloured(code.replace(/\s+$/, '').replace(/^(?:[ \t]*\n)+/, ''), kind);
    all.forEach((l, i) => { const is = JSON.stringify(l), was = this.rows[i]; if (was?.is === is) return; const e = line('div', l.map(([, t]) => t).join(''), l.map(([is, t]) => (is ? el('span', { className: is, textContent: t }) : t))); if (was) was.e.replaceWith(e); else this.el.append(e); this.rows[i] = { is, e }; });
    for (const r of this.rows.splice(all.length)) r.e.remove();
  }
}
/** Copies something, and says that it did. */
const copies = (what) => { const b = el('button', { type: 'button', className: 'quiet copy', textContent: 'Copy', onclick: async () => { await toClipboard(what()); b.textContent = 'Copied'; clearTimeout(b.soon); b.soon = setTimeout(() => { b.textContent = 'Copy'; }, 1400); } }); return b; };

// --- words. A model writes them with code between them, and with headings, lists and numbered lines.
const FENCE = /^\s*(`{3,})\s*([\w-]*)([^`]*)$/, NUMBERED = /^ {4,}(\d+): (.*)$/, ITEM = /^\s*(?:[-*•]|\d{1,3}[.)])\s/;
/** Cuts a text where it can be cut: each paragraph, each list and each piece of code by itself. */
function cuts(text) {
  const out = []; let last = null;
  for (const l of text.split('\n')) {
    const fence = FENCE.exec(l); if (last?.is === 'code' && !last.over) { if (fence && fence[1].length >= last.marks && !fence[2] && !fence[3].trim()) last.over = true; else last.text += `${last.text ? '\n' : ''}${l}`; continue; }
    if (fence) { if (fence[3].trim()) out.push({ is: 'words', text: fence[3].trim() }); out.push(last = { is: 'code', kind: { css: 'css', html: 'html', edit: 'html', svg: 'html', xml: 'html' }[fence[2].toLowerCase()] ?? (fence[2] ? 'js' : undefined), marks: fence[1].length, text: '' }); continue; }
    const is = NUMBERED.test(l) ? 'lines' : ITEM.test(l) ? 'list' : 'words'; if (!l.trim()) { last = null; continue; } if (last?.is === is && is !== 'words') last.text += `\n${l}`; else out.push(last = { is, text: l, ...(is === 'lines' && { at: /\(line (\d+)\)\s*$/.exec(last?.text ?? '')?.[1] }) });
  }
  return out;
}
const SHOWS = {
  code: () => { const c = new Code(), e = el('div', { className: 'box' }, c.el); return { el: e, show: ({ text, kind }) => c.show({ code: text, kind }) }; },
  /** The place in the code that a problem is about, and the line itself. */
  lines: () => { const e = el('div', { className: 'box lines numbered', dir: 'ltr', translate: false }); return { el: e, show: ({ text, at }) => e.replaceChildren(...text.split('\n').map((l) => { const [, n, t] = NUMBERED.exec(l), row = line('div', t, t.trimStart()); row.dataset.n = n; row.classList.toggle('here', n === at); return row; })) }; },
  words: () => { const e = el('div'); return { el: e, show: ({ text }) => e.replaceChildren(...written(text)) }; },
};
class Words { constructor() { this.el = el('div', { className: 'prose' }); this.all = new Map(); } show(text) { this.all = keep(this.el, this.all, cuts(text).map(({ over, marks, ...c }, i) => [`${i} ${c.is}`, c, SHOWS[c.is] ?? SHOWS.words])); } }

// --- things with a name: a record, a tool, a part of a request
const fact = (name, ...more) => el('div', { className: 'fact' }, name && el('b', { textContent: name }), more.filter(Boolean).flatMap((t) => [' ', el('span', { dir: 'auto', textContent: t })]));
/** What stands over some of them. */
const label = (text, few = '') => el('p', { className: 'where' }, el('span', { textContent: text }), few && el('small', { textContent: few }));
const plain = (v) => (typeof v === 'string' ? v : v === true ? 'yes' : v === false ? 'no' : v === null || v === undefined ? '' : Array.isArray(v) && v.every((x) => typeof x !== 'object') ? v.join(', ') : typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}: ${plain(x)}`).join(', ') : String(v)), few = (s, n = 300) => (s.length > n ? `${s.slice(0, n)}…` : s);
/** A record by what it says: its first words, then the rest of its fields. */
const record = (r) => { const all = Object.entries(r).filter(([k, v]) => k !== 'id' && k[0] !== '$' && v !== null && v !== undefined && v !== ''), main = all.find(([, v]) => typeof v === 'string' && v.trim()); return fact(main ? few(main[1], 160) : r.id ?? '', all.filter((x) => x !== main).map(([k, v]) => `${k}: ${few(plain(v), 120)}`).join(' · '), [r.$by && !/^[\w-]{40,}$/.test(r.$by) && `by ${r.$by}`, /* a key tells nobody anything */ r.$at && new Date(r.$at).toLocaleDateString()].filter(Boolean).join(', ')); };
/** As many of them as one reads in passing, and the others when somebody wants them. */
function some(all, draw, most = 40) { const rest = all.length - most; if (rest < 5) return all.flatMap(draw); const b = el('button', { type: 'button', className: 'quiet more', textContent: `Show the other ${rest.toLocaleString()}`, onclick: () => b.replaceWith(...all.slice(most).flatMap(draw)) }); return [...all.slice(0, most).flatMap(draw), b]; }
/** What an agent gave, or got back. Nobody knows beforehand what is in it, nor how much. */
function data(v) {
  if (v === null || v === undefined || v === '') return []; if (typeof v === 'string') v = few(v, 60_000); if (typeof v === 'string' && /^[[{]/.test(v.trim())) { try { v = JSON.parse(v); } catch { /* then it is only words */ } }
  if (typeof v === 'string') { if (v.includes('\n') && /<\/(style|script|div|html|body)>/i.test(v)) { const c = new Code(); c.show({ code: v, kind: 'html' }); return [c.el]; } const w = new Words(); w.show(v); return [w.el]; }
  if (Array.isArray(v)) return v.some((x) => x && typeof x === 'object') ? some(v, (x) => (x && typeof x === 'object' ? record(x) : fact('', plain(x)))) : [fact('', plain(v))]; if (typeof v !== 'object') return [fact('', plain(v))];
  return some(Object.entries(v), ([k, x]) => (typeof x === 'string' && (x.includes('\n') || x.length > 200) ? [label(k), ...data(x)] : x && typeof x === 'object' && !Array.isArray(x) && Object.values(x).some((y) => y && typeof y === 'object') ? [label(k), ...some(Object.entries(x), ([id, y]) => (y && typeof y === 'object' ? record({ id, ...y }) : fact(id, few(plain(y)))))] : [fact(k, few(plain(x), 2000))]));
}
/** A look for the canvas, as its colours. Only a colour can be one here: nothing is fetched because a model wrote its address. */
const palette = (look) => el('div', { className: 'palette' }, Object.entries(look).filter(([, v]) => typeof v === 'string' && CSS.supports('color', v)).map(([k, v]) => { const i = el('i', { title: `${k} ${v}` }); i.style.backgroundColor = v; return i; }));
const rowsOf = (parts) => el('div', { className: 'rows' }, parts.map((p) => fact(p.name, p.what)));

// --- what a model wrote
const SIDE = { look: 'How it looks', work: 'What it does', page: 'What is on it' }, SIGN = { '+': 'ins', '-': 'del', ' ': 'div' };
const row = ([sign, ...l]) => (sign === '…' ? el('p', { className: 'gap', textContent: `${counted(l[0], 'line')} as before` }) : line(SIGN[sign], l.join(''), l.map((s, i) => (i % 2 ? s && el('mark', { textContent: s }) : s))));
/** One place where a tool changes. */
const Place = () => { const e = el('section', { className: 'place' }); return { el: e, show: ({ line, side, rows, more }) => e.replaceChildren(...[el('p', { className: 'where' }, el('span', { textContent: SIDE[side] ?? 'A change' }), line && el('small', { textContent: `line ${line}` })), el('div', { className: 'lines', dir: 'ltr', translate: false }, rows.map(row)), more && el('p', { className: 'gap', textContent: `And ${counted(more, 'more line')}` })].filter(Boolean)) }; };
/** How many lines come and how many go. */
export function count(e, add, cut) { const is = add || cut ? `${counted(add, 'line')} added, ${cut.toLocaleString()} taken out` : ''; if (e.title === is) return; e.title = is; e.replaceChildren(...(is ? [el('ins', { textContent: `+${add}` }), ' ', el('del', { textContent: `−${cut}` })] : [])); }
/** The edit that is being written: what stands there, and as much as there is of what comes for it. */
function arriving(text) {
  const from = text.lastIndexOf('<<<<<<< OLD'); if (from < 0 || text.indexOf('>>>>>>> NEW', from) > 0) return null; const name = [...text.slice(0, from).matchAll(/<!--\s*piece:\s*([^|\n]*?)\s*(?:\||-->)/gi)].at(-1)?.[1] ?? null, [old, now] = text.slice(from).replace(/^[^\n]*\n?/, '').replace(/\n[=>]*$/, '').split(/^={7}[^\n]*\n?/m); // not the mark that is still on its way
  const of = (s, sign) => (s?.trim() ? s.replace(/\n$/, '').split('\n').map((l) => [sign, l]) : []); return { name, place: { line: null, side: null, rows: [...of(old, ' '), ...of(now, '+')] } };
}
/** The code of a tool that is new, or what changes in one that is there. With several of them, each says which it is. */
class Tool {
  constructor() { this.name = el('b'); this.few = el('small', { className: 'count' }); this.head = el('header', {}, this.name, this.few); this.inner = el('div'); this.all = new Map(); this.code = ''; this.copy = copies(() => this.code); this.el = el('div', { className: 'tool' }, this.head, this.inner, this.copy); }
  show({ name, alone, code, lines, add = 0, cut = 0, places = [], left = 0 }) {
    this.head.hidden = alone; says(this.name, name || 'A tool'); if (code !== undefined) { this.few.removeAttribute('title'); says(this.few, counted(lines, 'line')); } else count(this.few, add, cut); this.code = code ?? ''; this.copy.hidden = !this.code;
    this.all = keep(this.inner, this.all, code !== undefined ? [['code', { code, kind: 'html' }, () => new Code()]] : [...places.map((p, i) => [i, p, Place]), ...(left ? [['left', left, () => { const e = el('p', { className: 'gap' }); return { el: e, show: (n) => says(e, `And ${counted(n, 'more place', 'more places')}`) }; }]] : [])]);
  }
}
const drawn = (draw) => () => { const e = el('div'); return { el: e, show: (v) => e.replaceChildren(draw(v)) }; };
class Answer {
  constructor() { this.el = el('div', { className: 'answers' }); this.all = new Map(); }
  show({ text, did, on, was }) {
    const r = readAnswer(text, { open: !!on }), all = (did ?? compared(r, was, undefined, on)).map((d) => ({ ...d })), key = (n) => (n ?? '').trim().toLowerCase(), next = on ? arriving(text) : null;
    if (next?.place.rows.length) { const last = all.findLast((d) => d.places && key(d.name) === key(next.name)); if (last) last.places = [...last.places, next.place]; else all.push({ name: next.name, places: [next.place] }); }
    this.all = keep(this.el, this.all, [
      ...(r.says ? [['says', r.says, () => new Words()]] : []), ...all.map(({ lines, ...d }, i) => { const code = d.places ? undefined : r.pieces.findLast((p) => key(p.name) === key(d.name))?.code ?? ''; return [`${i} ${key(d.name)} ${d.places ? 'to' : 'new'}`, { ...d, code, lines, alone: all.length < 2 }, () => new Tool()]; }),
      ...(r.parts.length ? [['parts', r.parts, drawn(rowsOf)]] : []), ...(r.look ? [['look', r.look, drawn(palette)]] : []), ...(!r.says && !all.length && !r.parts.length && !r.look && !on ? [['bare', text.replace(/<\/?think>/g, ''), () => new Words()]] : []),
    ]); this.el.classList.toggle('framed', [...this.all.keys()].some((k) => k !== 'says' && k !== 'bare')); // words alone need no frame
  }
}

// --- what a model was given: each thing by itself, folded, and at the end all of it word for word
class Fold {
  constructor(draw) { this.name = el('b'); this.few = el('small'); this.inner = el('div', { className: 'in' }); this.draw = draw; this.el = el('details', { className: 'fold', ontoggle: () => this.fill() }, el('summary', {}, this.name, this.few), this.inner); }
  show({ name, few = '', ...what }) { says(this.name, name); says(this.few, few); this.what = what; this.fill(); }
  fill() { if (!this.el.open || !this.what) return; this.inner.replaceChildren(...this.draw(this.what).flat().filter(Boolean)); this.what = null; }
}
/** What every model is told about writing tools. It is written close, for a model, and gets some air here: its headings as headings, and what is code as code. */
function lesson(text) {
  const out = [], put = (is, t) => { const last = out.at(-1); if (last?.is === is && is === 'code') last.text += `\n${t}`; else out.push({ is, text: t }); }; let within = null;
  for (const l of text.split('\n')) {
    if (FENCE.test(l)) { if (within) put('fence', within.join('\n')); within = within ? null : []; continue; } if (within) { within.push(l); continue; } if (!l.trim()) continue;
    const [, head, rest] = /^([A-Z][A-Z ,]{3,}?)(?:: (.*))?$/.exec(l) ?? []; if (head) { put('head', head[0] + head.slice(1).toLowerCase()); if (rest) put('words', rest); } else put(/^(space\.|await |const \w+ =|<[a-z])/.test(l) ? 'code' : 'words', l);
  }
  return out.flatMap(({ is, text }) => { if (is === 'head') return [el('h5', { textContent: text })]; if (is === 'words') return written(text.replace(/`{3}(\w+)/g, '`$1`')); const c = new Code(); c.show({ code: text, kind: is === 'fence' && /^\s*</.test(text) ? 'html' : 'js' }); return [c.el]; });
}
const GIVEN = {
  words: ({ text, about }) => ({ name: 'Your words', few: few(text.replace(/\s+/g, ' '), 120), text, about }),
  part: ({ text, others }) => ({ name: 'What you asked for in all', few: counted(others.length + 1, 'part'), text, others }),
  canvas: ({ tools, kinds, people, look }) => ({ name: 'What is on the canvas', few: counted(tools.length, 'tool'), tools, kinds, people, look }),
  records: ({ kinds }) => ({ name: 'What is in it', few: counted(kinds.reduce((n, k) => n + k.n, 0), 'record'), kinds }),
  code: ({ name, code }) => ({ name, few: counted(code.trim().split('\n').length, 'line'), code }),
  said: ({ said }) => ({ name: 'What was said before', few: said.length > 1 ? `the last ${said.length}` : '', said }),
};
const DRAWS = {
  words: ({ text, about }) => [about && label(`About ${about}`), ...written(text)],
  part: ({ text, others }) => [...written(text), others.length > 0 && label('Done by others'), ...others.map((o) => { const at = o.indexOf(': '); return at > 0 ? fact(o.slice(0, at), o.slice(at + 2)) : fact('', o); })],
  canvas: ({ tools, kinds, people, look }) => [...tools.map((t) => fact(...t)), kinds.length > 0 && label('Kinds of records'), ...kinds.map(([kind, n, shape]) => fact(kind, shape ? `${n.toLocaleString()} · ${shape}` : counted(n, 'record'))), people?.length > 0 && label('People'), people?.length > 0 && fact('', people.join(', ')), look && label('Its look'), look && palette(look)],
  records: ({ kinds }) => kinds.flatMap((k) => { const some_ = k.n < k.count ? `${k.targeted ? 'sample' : 'the newest'} ${k.n.toLocaleString()} of ${k.count.toLocaleString()}` : ''; return k.rows ? [label(k.kind, some_), ...some(k.rows, record)] : fact(k.kind, some_ || counted(k.n, 'record')); }),
  code: ({ code }) => { const c = new Code(); c.show({ code, kind: 'html' }); return [c.el]; },
  said: ({ said }) => said.map((s) => { const [, who, words, back = ''] = /^([^:\n]{1,80}): ([^\n]*)\n?([\s\S]*)$/.exec(s) ?? [null, '', s]; return fact(who, words, back); }),
  guide: ({ text }) => lesson(text),
  exact: ({ text, guide }) => [copies(() => [text, guide].filter(Boolean).join('\n\n')), el('pre', {}, el('code', { textContent: text })), guide && el('pre', {}, el('code', { textContent: guide }))],
};
/** What went along and is not here any more (trail.mjs says why), in a sentence: a row that has nothing in it would only look broken. */
function gone(seen) {
  const all = Object.entries({ code: 'the code of the tools', said: 'what was said before', records: 'what was in your records' }).filter(([what]) => seen.some((s) => s.what === what)).map(([, is]) => is);
  return seen.length ? `Not kept once the page is closed: ${listed(all) || 'the exact text'}.` : 'For a request as old as this one, what the model was given was not kept.';
}
const Note = () => { const e = el('p', { className: 'rest' }); return { el: e, show: (t) => says(e, t) }; };
class Given {
  constructor() { this.el = el('div'); this.all = new Map(); }
  show({ seen = [], text, guide, effort }) {
    const whole = !!text, in_ = new Set(seen.flatMap((s) => (s.what === 'records' ? s.kinds.map((k) => k.kind) : []))), left = whole ? seen : seen.filter((s) => s.what !== 'code' && s.what !== 'said').map((s) => (s.what === 'canvas' ? { ...s, kinds: s.kinds.filter(([kind]) => !in_.has(kind)) } : s)); // those of which there were records stand under those, and once is enough
    const all = left.map((s) => [`${s.what} ${s.id ?? ''}`, GIVEN[s.what](s), () => new Fold(DRAWS[s.what])]); if (effort) all.push(['effort', effort, Note]); if (guide) all.push(['guide', { name: 'How to write a tool', few: 'the same each time', text: guide }, () => new Fold(DRAWS.guide)]);
    this.el.classList.toggle('framed', whole || all.length > 0); this.all = keep(this.el, this.all, [...all, !whole ? ['rest', gone(seen), Note] : ['exact', { name: 'Word for word', few: counted(text.length + (guide?.length ?? 0), 'character'), text, guide }, () => new Fold(DRAWS.exact)]]);
  }
}

/** Shows what is in steps that do this. */
export function inside(what) {
  if (what === 'write') return new Answer(); if (what === 'read' || what === 'ahead') return new Given(); const w = new Words(), e = w.el;
  if (what === 'share') return { el: e, show: (s) => { e.classList.toggle('framed', !!s.parts); if (s.parts) e.replaceChildren(rowsOf(s.parts)); else w.show(s.text); } };
  if (what === 'did') return { el: e, show: (s) => { const gave = data(s.gave), came = data(s.came); e.className = 'framed'; e.replaceChildren(el('div', { className: 'rows' }, gave.length > 0 && came.length > 0 && label('Given'), gave, came.length > 0 && label('Came back'), came)); } };
  if (what === 'try') return { el: e, show: (s) => e.replaceChildren(el('ul', {}, s.text.split('\n').filter((t) => t.trim()).map((t) => el('li', {}, ...written(t).flatMap((p) => [...p.childNodes])))) ) };
  return { el: e, show: (s) => w.show(s.text) };
}
