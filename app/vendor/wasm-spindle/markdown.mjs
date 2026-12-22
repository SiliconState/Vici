// Markdown drawn into the page: text.js's blocks (store/ui/text.js) as elements, with
// syntax-highlighted code fences (language header + copy button), clickable workspace
// file:line references, and O(1)-amortized incremental streaming updates in mdRedraw.
import { highlightInto, normalizeLang } from './syntax.mjs';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** Matches a plausible workspace file reference like `src/app.py`, `index.html:42`,
 * or `/workspace/notes.md:10-20` (no URLs, no whitespace, valid file extension). */
const FILE_REF = /^(?:\/workspace\/|\.\/)?([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.[A-Za-z0-9]{1,8})(?::(\d+)(?:-\d+)?)?$/;

function parseFileRef(raw) {
  if (!raw || raw.length > 220 || raw.includes('..') || /^https?:/i.test(raw)) return null;
  const m = FILE_REF.exec(raw.trim());
  if (!m) return null;
  const path = m[1];
  // Avoid matching common domain names like example.com or version strings like v1.2
  if (/\.(com|org|net|io|dev|ai|gov|edu|co|uk|de|fr|jp)$/i.test(path) && !path.includes('/')) return null;
  if (/^v?\d+\.\d+$/i.test(path)) return null;
  const line = m[2] ? Number(m[2]) : 0;
  return { path, line: Number.isSafeInteger(line) && line > 0 ? line : 0 };
}

function openFileHandler(options) {
  return options?.onOpenFile ?? globalThis.spindleOpenWorkspaceFile ?? null;
}

function inlineNodes(parent, runs, options) {
  const onOpen = openFileHandler(options);
  for (const run of runs) {
    if (run.type === 'text') {
      parent.append(document.createTextNode(run.text));
    } else if (run.type === 'code') {
      const ref = onOpen ? parseFileRef(run.text) : null;
      if (ref) {
        const btn = el('button', 'ws-ref');
        btn.type = 'button';
        btn.title = `Open ${ref.path}${ref.line ? ` at line ${ref.line}` : ''} in Workspace`;
        btn.append(el('code', '', run.text));
        btn.onclick = (event) => {
          event.preventDefault();
          onOpen(ref.path, ref.line);
        };
        parent.append(btn);
      } else {
        parent.append(el('code', '', run.text));
      }
    } else if (run.type === 'link') {
      const isWeb = /^https?:/i.test(run.href ?? '');
      const ref = !isWeb && onOpen ? parseFileRef(run.href ?? '') : null;
      if (ref) {
        const btn = el('button', 'ws-ref ws-ref-link');
        btn.type = 'button';
        btn.title = `Open ${ref.path}${ref.line ? ` at line ${ref.line}` : ''} in Workspace`;
        inlineNodes(btn, run.children, { ...options, onOpenFile: null });
        btn.onclick = (event) => {
          event.preventDefault();
          onOpen(ref.path, ref.line);
        };
        parent.append(btn);
      } else {
        const a = el('a');
        a.href = isWeb ? run.href : '#';
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        inlineNodes(a, run.children, options);
        parent.append(a);
      }
    } else {
      const node = el(run.type === 'strong' ? 'strong' : run.type === 'em' ? 'em' : 'del');
      inlineNodes(node, run.children || [], options);
      parent.append(node);
    }
  }
}

function codeBlockNode(block) {
  const wrap = el('div', 'code-block');
  const head = el('div', 'code-head');
  const lang = normalizeLang(block.lang ?? '');
  head.append(el('span', 'code-lang', block.lang || 'text'));
  const copy = el('button', 'code-copy', 'Copy');
  copy.type = 'button';
  copy.title = 'Copy code';
  copy.onclick = async () => {
    try {
      await navigator.clipboard?.writeText(block.code ?? '');
      copy.textContent = 'Copied';
      copy.classList.add('copied');
      setTimeout(() => {
        copy.textContent = 'Copy';
        copy.classList.remove('copied');
      }, 1400);
    } catch {}
  };
  head.append(copy);
  const pre = el('pre', 'code');
  if (block.lang) pre.dataset.lang = block.lang;
  highlightInto(pre, block.code ?? '', lang);
  wrap.append(head, pre);
  return wrap;
}

export function mdNodes(parent, list, options = {}) {
  for (const block of list) {
    if (block.type === 'paragraph') {
      const p = el('p');
      inlineNodes(p, block.inline, options);
      parent.append(p);
    } else if (block.type === 'heading') {
      const h = el(`h${Math.min(6, block.level + 2)}`);
      inlineNodes(h, block.inline, options);
      parent.append(h);
    } else if (block.type === 'code') {
      parent.append(codeBlockNode(block));
    } else if (block.type === 'list') {
      const items = el(block.ordered ? 'ol' : 'ul');
      if (block.ordered && block.start !== 1) items.start = block.start;
      for (const item of block.items) {
        const li = el('li');
        mdNodes(li, item, options);
        items.append(li);
      }
      parent.append(items);
    } else if (block.type === 'quote') {
      const quote = el('blockquote');
      mdNodes(quote, block.blocks, options);
      parent.append(quote);
    } else if (block.type === 'rule') {
      parent.append(el('hr'));
    } else if (block.type === 'table') {
      const wrap = el('div', 'md-table');
      const table = el('table');
      const cell = (tag, runs, k) => {
        const c = el(tag, block.align[k] ? `align-${block.align[k]}` : '');
        inlineNodes(c, runs, options);
        return c;
      };
      const head = el('tr');
      head.append(...block.head.map((runs, k) => cell('th', runs, k)));
      const thead = el('thead');
      const tbody = el('tbody');
      thead.append(head);
      for (const row of block.rows) {
        const tr = el('tr');
        tr.append(...row.map((runs, k) => cell('td', runs, k)));
        tbody.append(tr);
      }
      table.append(thead, tbody);
      wrap.append(table);
      parent.append(wrap);
    }
  }
  return parent;
}

/** Fast structural equality for parsed markdown blocks so streaming mdRedraw avoids
 * O(N^2) JSON.stringify allocations across every completed earlier block. */
function sameRuns(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.type !== y.type || x.text !== y.text || x.href !== y.href) return false;
    if ((x.children || y.children) && !sameRuns(x.children, y.children)) return false;
  }
  return true;
}

function sameBlock(a, b) {
  if (a === b) return true;
  if (!a || !b || a.type !== b.type) return false;
  switch (a.type) {
    case 'paragraph': return sameRuns(a.inline, b.inline);
    case 'heading': return a.level === b.level && sameRuns(a.inline, b.inline);
    case 'code': return a.lang === b.lang && a.code === b.code;
    case 'rule': return true;
    case 'quote': return sameBlocks(a.blocks, b.blocks);
    case 'list':
      if (a.ordered !== b.ordered || a.start !== b.start || a.items.length !== b.items.length) return false;
      for (let i = 0; i < a.items.length; i++) if (!sameBlocks(a.items[i], b.items[i])) return false;
      return true;
    case 'table':
      if (a.head.length !== b.head.length || a.rows.length !== b.rows.length) return false;
      for (let i = 0; i < a.head.length; i++) if (a.align[i] !== b.align[i] || !sameRuns(a.head[i], b.head[i])) return false;
      for (let r = 0; r < a.rows.length; r++) {
        if (a.rows[r].length !== b.rows[r].length) return false;
        for (let c = 0; c < a.rows[r].length; c++) if (!sameRuns(a.rows[r][c], b.rows[r][c])) return false;
      }
      return true;
    default: return false;
  }
}

function sameBlocks(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!sameBlock(a[i], b[i])) return false;
  return true;
}

/** `list` drawn into `parent` over what an earlier call drew there (`parts`, returned:
 * each block as it was drawn and the nodes it made), from the first block that differs;
 * completed blocks before it stay untouched without re-serializing them. */
export function mdRedraw(parent, list, parts = [], options = {}) {
  let same = 0;
  let kept = 0;
  while (same < list.length && same < parts.length && sameBlock(list[same], parts[same].block)) {
    kept += parts[same++].nodes;
  }
  while (parent.childNodes.length > kept) parent.lastChild.remove();
  parts.length = same;
  for (let at = same; at < list.length; at++) {
    const before = parent.childNodes.length;
    mdNodes(parent, [list[at]], options);
    parts.push({ block: list[at], nodes: parent.childNodes.length - before });
  }
  return parts;
}
