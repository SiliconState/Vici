// The editor for a tool's code: CodeMirror in the look of the canvas. With all it can do it is nearly as large as the rest together, so it is a file of its own,
// fetched when somebody opens a piece of code for the first time. What it is used for is in code.mjs.
import { Compartment, EditorSelection, EditorState, RangeSet, RangeSetBuilder, StateEffect, StateField, Transaction, countColumn } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, ViewPlugin, crosshairCursor, drawSelection, dropCursor, gutterLineClass, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, rectangularSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, snippetCompletion } from '@codemirror/autocomplete';
import { SearchQuery, closeSearchPanel, findNext, findPrevious, getSearchQuery, highlightSelectionMatches, openSearchPanel, replaceAll, replaceNext, search, searchKeymap, searchPanelOpen, setSearchQuery } from '@codemirror/search';
import { html } from '@codemirror/lang-html'; import { javascriptLanguage } from '@codemirror/lang-javascript'; import { cssLanguage } from '@codemirror/lang-css'; import { unifiedMergeView } from '@codemirror/merge'; import { tags as t } from '@lezer/highlight';
import { LOOK, PIECE, SPACE } from './words.mjs';
/** Two helpers of the canvas are handed over and not imported: what two files share becomes a third one, and everybody would have to wait for that before the canvas opens. */
let el, changes;

// --- the look: everything from the canvas's own colours, so it goes along with day, night and whatever somebody makes of them
const thin = (n) => `color-mix(in srgb, var(--ink) ${n}%, transparent)`;
const skin = EditorView.theme({
  '&': { height: '100%', fontSize: '12.5px', color: 'var(--ink)', background: 'none' }, '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.65', letterSpacing: '0', scrollbarWidth: 'thin', scrollbarColor: 'var(--line) transparent', overscrollBehavior: 'contain' },
  '.cm-content': { padding: '10px 0 48px', caretColor: 'var(--ink)' }, '.cm-line': { padding: '0 18px 0 12px' },
  '.cm-gutters': { background: 'var(--card)', color: 'color-mix(in srgb, var(--muted) 72%, transparent)', border: '0', borderRight: '1px solid var(--line)' },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '38px', padding: '0 4px 0 10px' }, '.cm-foldGutter .cm-gutterElement': { width: '14px', textAlign: 'center', cursor: 'pointer' }, '.cm-foldGutter span': { opacity: '0', transition: 'opacity .15s' }, '.cm-gutters:hover .cm-foldGutter span': { opacity: '1' },
  '.cm-activeLine': { background: thin(3.5) }, '.cm-activeLineGutter': { background: 'none', color: 'var(--ink)' }, '.cm-cursor, .cm-dropCursor': { borderLeft: '1.5px solid var(--ink)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { background: 'var(--code-mark)' }, '.cm-selectionMatch': { background: thin(9) },
  '&.cm-focused .cm-matchingBracket, .cm-matchingBracket': { background: thin(9), outline: 'none' }, '&.cm-focused .cm-nonmatchingBracket': { background: 'none', color: 'var(--bad)' },
  '.cm-foldPlaceholder': { margin: '0 4px', padding: '0 6px', background: 'var(--wash)', border: '1px solid var(--line)', borderRadius: '4px', color: 'var(--muted)' },
  // what goes wrong, and what is new since it was opened
  '.cm-fault': { background: 'color-mix(in srgb, var(--bad) 9%, transparent)', boxShadow: 'inset 2px 0 0 var(--bad)' }, '.cm-faultNumber': { color: 'var(--bad)', fontWeight: '600' }, '.cm-lineNumbers .cm-new': { boxShadow: 'inset 2px 0 0 var(--code-new)' }, '.cm-lineNumbers .cm-gone': { boxShadow: 'inset 0 2px 0 0 var(--bad)' },
  // finding
  '.cm-panels': { background: 'var(--card)', color: 'var(--ink)' }, '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--line)' }, '.cm-searchMatch': { background: 'color-mix(in srgb, var(--warn) 24%, transparent)' }, '.cm-searchMatch-selected': { background: 'color-mix(in srgb, var(--warn) 46%, transparent)' },
  // what it suggests
  '.cm-tooltip': { background: 'var(--card)', border: '1px solid var(--line)', borderRadius: '8px', boxShadow: '0 14px 40px -12px var(--shade)', overflow: 'hidden' }, '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--mono)', maxHeight: '15em', padding: '4px', scrollbarWidth: 'thin', scrollbarColor: 'var(--line) transparent' }, '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '4px 9px', borderRadius: '4px', lineHeight: '1.5' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { background: 'var(--wash)', color: 'var(--ink)' }, '.cm-completionMatchedText': { textDecoration: 'none', fontWeight: '600' }, '.cm-completionDetail': { marginLeft: '9px', fontStyle: 'normal', color: 'var(--muted)' }, '.cm-tooltip.cm-completionInfo': { maxWidth: '260px', padding: '8px 11px', font: '12.5px/1.45 var(--font)' },
  '.cm-snippetField': { background: thin(8) }, '.cm-snippetFieldPosition': { borderLeftColor: thin(30) },
  // an earlier version beside the one before it
  '&.cm-merge-b .cm-changedLine, .cm-changedLine, .cm-insertedLine': { background: 'color-mix(in srgb, var(--good) 11%, transparent) !important' }, '&.cm-merge-b .cm-changedText, .cm-changedText': { background: 'color-mix(in srgb, var(--good) 26%, transparent) !important' }, '.cm-deletedChunk': { padding: '0 18px 0 12px !important', background: 'color-mix(in srgb, var(--bad) 9%, transparent) !important' }, '.cm-deletedChunk .cm-deletedText': { background: 'color-mix(in srgb, var(--bad) 24%, transparent) !important' },
  '.cm-deletedLineGutter': { background: 'var(--bad) !important' }, '.cm-changedLineGutter': { background: 'var(--good) !important' }, '.cm-collapsedLines': { padding: '5px 12px', background: 'var(--wash) !important', color: 'var(--muted)', font: '12px var(--font)', cursor: 'pointer' }, '.cm-collapsedLines:hover': { color: 'var(--ink)' }, '.cm-collapsedLines::before, .cm-collapsedLines::after': { content: '"…" !important', margin: '0 7px !important' },
});
const inks = syntaxHighlighting(HighlightStyle.define([
  { tag: [t.comment, t.meta, t.processingInstruction], color: 'var(--muted)' }, { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'var(--code-word)' }, { tag: [t.string, t.special(t.string), t.regexp, t.attributeValue], color: 'var(--code-text)' }, { tag: [t.number, t.bool, t.null, t.atom, t.unit, t.color, t.self], color: 'var(--code-value)' },
  { tag: [t.tagName, t.className, t.labelName], color: 'var(--code-tag)' }, { tag: [t.attributeName], color: 'var(--code-name)' }, { tag: [t.punctuation, t.bracket, t.angleBracket, t.operator, t.separator, t.derefOperator], color: thin(62) }, { tag: t.invalid, color: 'var(--bad)' },
]));

/** Where a long line is broken, it goes on further in than it began, so one still sees what belongs together. */
const hung = new Map(), hang = (n) => { if (!hung.has(n)) hung.set(n, Decoration.line({ attributes: { style: `text-indent:-${n}ch;padding-left:calc(12px + ${n}ch)` } })); return hung.get(n); };
const broken = [EditorView.lineWrapping, ViewPlugin.fromClass(class {
  constructor(view) { this.lines = this.all(view); }
  update(u) { if (u.docChanged || u.viewportChanged) this.lines = this.all(u.view); }
  all({ visibleRanges, state: { doc } }) { const b = new RangeSetBuilder(); let last = -1; for (const { from, to } of visibleRanges) for (let at = from; at <= to;) { const l = doc.lineAt(at); if (l.from > last) b.add((last = l.from), l.from, hang(Math.min(40, countColumn(/^\s*/.exec(l.text)[0], 2)) + 2)); at = l.to + 1; } return b.finish(); }
}, { decorations: (v) => v.lines })];

// --- marks beside the lines
const sign = (name) => new (class extends GutterMarker { elementClass = name; })(), NEW = sign('cm-new'), GONE = sign('cm-gone'), FAULT = sign('cm-faultNumber'), bad = Decoration.line({ class: 'cm-fault' }), setFaults = StateEffect.define(), setNews = StateEffect.define(), lined = (doc, numbers, mark) => { const b = new RangeSetBuilder(); for (const n of [...new Set(numbers)].filter((n) => n >= 1 && n <= doc.lines).sort((x, y) => x - y)) b.add(doc.line(n).from, doc.line(n).from, mark); return b.finish(); };
const faults = StateField.define({ create: () => [Decoration.none, RangeSet.empty], update([a, b], tr) { for (const e of tr.effects) if (e.is(setFaults)) return [lined(tr.state.doc, e.value, bad), lined(tr.state.doc, e.value, FAULT)]; return tr.docChanged ? [a.map(tr.changes), b.map(tr.changes)] : [a, b]; }, provide: (f) => [EditorView.decorations.from(f, (v) => v[0]), gutterLineClass.from(f, (v) => v[1])] });
const news = StateField.define({ create: () => RangeSet.empty, update(v, tr) { for (const e of tr.effects) if (e.is(setNews)) return e.value; return tr.docChanged ? v.map(tr.changes) : v; }, provide: (f) => gutterLineClass.from(f) });

// --- what it suggests: the words a tool can call, the kinds of records that are here, and the canvas's colours
const offers = Object.fromEntries([['space', SPACE], ['piece', PIECE]].map(([of, list]) => [of, list.map(([label, put, detail, info], i) => snippetCompletion(put, { label, detail, info, type: 'function', boost: 50 - i }))]));
const suggest = (kinds) => (c) => {
  const call = c.matchBefore(/\b(?:space|piece)\.\w*$/); if (call) { const dot = call.text.indexOf('.'); return { from: call.from + dot + 1, options: offers[call.text.slice(0, dot)], validFor: /^\w*$/ }; }
  const kind = c.matchBefore(/\bspace\.(?:watch|watchChanges|add|list)\(\s*['"][\w-]*$/); if (kind) return { from: c.pos - /[\w-]*$/.exec(kind.text)[0].length, options: kinds().map((label) => ({ label, type: 'text' })), validFor: /^[\w-]*$/ };
  return null;
};
const colours = (c) => { const at = c.matchBefore(/var\(--[\w-]*$/); return at && { from: at.from + 4, options: LOOK.map((name) => ({ label: `--${name}`, type: 'variable' })), validFor: /^--[\w-]*$/ }; };

/** Finding and replacing in one row, instead of the two rows of buttons it comes with. */
function finder(view) {
  const box = (placeholder, more) => el('input', { placeholder, ariaLabel: placeholder, spellcheck: false, ...more }), press = (text, title, run) => el('button', { type: 'button', textContent: text, title, ariaLabel: title, onclick: () => { run(view); count(); } });
  const find = box('Find'), swap = box('Replace with'), found = el('small'), read = () => { const q = new SearchQuery({ search: find.value, replace: swap.value, literal: true }); if (!q.eq(getSearchQuery(view.state))) view.dispatch({ effects: setSearchQuery.of(q) }); return q; };
  const count = () => { const q = getSearchQuery(view.state); if (!q.valid) return void (found.textContent = ''); let n = 0, at = 0; const { from } = view.state.selection.main; for (const c = q.getCursor(view.state.doc); n < 1000;) { const x = c.next(); if (x.done) break; n++; if (x.value.from <= from) at = n; } found.textContent = n ? `${at || 1} of ${n === 1000 ? 'many' : n}` : 'Not found'; };
  find.setAttribute('main-field', ''); find.oninput = () => { read(); findNext(view); count(); find.focus(); }; swap.oninput = read;
  const dom = el('div', { className: 'finder', onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSearchPanel(view); view.focus(); } if (e.key === 'Enter' && e.target === find) { e.preventDefault(); (e.shiftKey ? findPrevious : findNext)(view); count(); find.focus(); } if (e.key === 'Enter' && e.target === swap) { e.preventDefault(); replaceNext(view); count(); swap.focus(); } } }, find, found, press('↑', 'The one before', findPrevious), press('↓', 'The next one', findNext), ...(view.state.readOnly ? [] : [swap, press('Replace', 'Replace this one', replaceNext), press('All', 'Replace them all', replaceAll)]), el('button', { type: 'button', className: 'plain', textContent: '×', title: 'Close', ariaLabel: 'Close the search', onclick: () => { closeSearchPanel(view); view.focus(); } }));
  return { dom, top: true, mount() { const q = getSearchQuery(view.state); find.value = q.search; swap.value = q.replace; find.select(); count(); }, update(u) { for (const tr of u.transactions) for (const e of tr.effects) if (e.is(setSearchQuery) && e.value.search !== find.value) { find.value = e.value.search; count(); } if (u.docChanged) count(); } };
}

/** tools: { el, changes }, see above. text: what is in it at first. kinds: the kinds of records there are now, to suggest. onText: after every change. onSave: Ctrl+S. */
export function editor(parent, { tools, text, locked = false, wrapped = true, kinds = () => [], onText = () => {}, onSave = () => {} }) {
  ({ el, changes } = tools); const lock = new Compartment(), fold = new Compartment(), shut = (on) => [EditorState.readOnly.of(on), EditorView.editable.of(!on)]; let was = text, clock = null, on = wrapped, quiet = false, kept = null;
  const always = () => [lineNumbers(), foldGutter({ openText: '⌄', closedText: '›' }), highlightSpecialChars(), drawSelection(), dropCursor(), rectangularSelection(), crosshairCursor(), bracketMatching(), highlightActiveLineGutter(), highlightSelectionMatches(), indentUnit.of('  '), EditorState.tabSize.of(2), EditorState.allowMultipleSelections.of(true), html(), skin, inks, search({ top: true, createPanel: finder }), fold.of(on ? broken : []), EditorView.contentAttributes.of({ 'aria-label': 'Code. The key Tab indents, and Escape leaves the text.' })];
  const state = (doc, shuts) => EditorState.create({ doc, extensions: [keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { onSave(); return true; } }, ...closeBracketsKeymap, ...completionKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]), always(), history(), indentOnInput(), closeBrackets(), highlightActiveLine(), autocompletion({ icons: false }), javascriptLanguage.data.of({ autocomplete: suggest(kinds) }), cssLanguage.data.of({ autocomplete: colours }), faults, news, lock.of(shut(shuts)),
    EditorView.updateListener.of((u) => { if (!u.docChanged) return; clearTimeout(clock); clock = setTimeout(mark, 120); if (!quiet) onText(); })] });
  const view = new EditorView({ parent, state: state(text, locked) }), full = () => view.state.doc.toString();
  /** A line beside every line that is not as it was, and one where lines are gone. */
  const mark = () => { if (kept) return; const { doc } = view.state, b = new RangeSetBuilder(); for (const [, , from, to] of changes(was.split('\n'), full().split('\n'))) { if (from === to) b.add(doc.line(Math.min(from + 1, doc.lines)).from, doc.line(Math.min(from + 1, doc.lines)).from, GONE); else for (let n = from + 1; n <= to; n++) b.add(doc.line(n).from, doc.line(n).from, NEW); } view.dispatch({ effects: setNews.of(b.finish()) }); };
  return {
    get text() { return kept ? kept.doc.toString() : full(); },
    /** Another text, changed only where it differs, so the cursor and the view stay. `own`: whether the person did it themselves, and can take it back. */
    put(next, own = false) {
      const { doc } = view.state, now = full(); if (next === now) return; const lines = next.split('\n'), at = (n) => (n < doc.lines ? doc.line(n + 1).from : doc.length);
      const parts = changes(now.split('\n'), lines).map(([a, b, c, d]) => { const put = lines.slice(c, d).join('\n'), last = b >= doc.lines; return !last ? { from: at(a), to: at(b), insert: d > c ? put + '\n' : '' } : a === b ? { from: doc.length, insert: '\n' + put } : { from: d > c || !a ? at(a) : at(a) - 1, to: doc.length, insert: put }; });
      quiet = true; view.dispatch({ changes: parts, ...(!own && { annotations: Transaction.addToHistory.of(false) }) }); if (full() !== next) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } }); quiet = false;
    },
    /** Begins afresh with a text of its own: nothing before it can be taken back. */
    load(next, shuts = false) { kept = null; view.setState(state(next, shuts)); mark(); },
    /** What the lines are compared with. */
    base(text) { was = text; mark(); },
    /** Only to look at: a text, and what is different in it from the one before. */
    compare(text, before) { kept ??= view.state; view.setState(EditorState.create({ doc: text, extensions: [keymap.of([...searchKeymap, ...foldKeymap, ...defaultKeymap]), always(), shut(true), EditorView.contentAttributes.of({ tabindex: '0' }), ...(before === null ? [] : [unifiedMergeView({ original: before, mergeControls: false, allowInlineDiffs: false, collapseUnchanged: { margin: 3, minSize: 6 } })])] })); },
    /** Back from looking, to where one was. */
    back() { if (!kept) return; view.setState(kept); kept = null; view.dispatch({ effects: fold.reconfigure(on ? broken : []) }); mark(); },
    faults(lines) { if (!kept) view.dispatch({ effects: setFaults.of(lines) }); },
    lock(yes) { if (!kept) view.dispatch({ effects: lock.reconfigure(shut(yes)) }); },
    wrap(yes) { on = yes; view.dispatch({ effects: fold.reconfigure(on ? broken : []) }); },
    go(n) { const { doc } = view.state, line = doc.line(Math.max(1, Math.min(n, doc.lines))); view.dispatch({ selection: EditorSelection.cursor(line.from + /^\s*/.exec(line.text)[0].length), effects: EditorView.scrollIntoView(line.from, { y: 'center' }) }); view.focus(); },
    find() { if (searchPanelOpen(view.state)) closeSearchPanel(view); else openSearchPanel(view); }, focus() { view.focus(); }, close() { clearTimeout(clock); view.destroy(); },
  };
}
