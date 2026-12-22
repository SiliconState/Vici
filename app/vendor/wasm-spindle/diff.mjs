// Zero-dependency Myers O(ND) line-level unified diff engine for Wasm Spindle.
// Used for edit_file tool cards, Workspace "Changes" review drawer, and Local Directory Sync.

const MAX_EXACT_LINES = 3000;

function splitLines(text) {
  if (!text) return [];
  const raw = String(text).replace(/\r\n/g, '\n');
  const lines = raw.split('\n');
  // Preserve trailing newline distinction cleanly without phantom extra diff line.
  if (lines.length && lines.at(-1) === '') lines.pop();
  return lines;
}

/** Myers O(ND) shortest edit script over arrays `a` and `b`. Returns array of
 * `{ type: 'ctx' | 'del' | 'ins', oldLine, newLine, text }` (1-indexed line numbers). */
export function diffLines(oldText, newText) {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  // Fast common prefix / suffix trim (cuts Myers search space dramatically on edits).
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const out = [];
  for (let i = 0; i < start; i++) {
    out.push({ type: 'ctx', oldLine: i + 1, newLine: i + 1, text: a[i] });
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length === 0) {
    for (let j = 0; j < midB.length; j++) out.push({ type: 'ins', oldLine: null, newLine: start + j + 1, text: midB[j] });
  } else if (midB.length === 0) {
    for (let i = 0; i < midA.length; i++) out.push({ type: 'del', oldLine: start + i + 1, newLine: null, text: midA[i] });
  } else if (midA.length + midB.length > MAX_EXACT_LINES) {
    // Bounded fallback for gigantic generated files so UI never stalls.
    for (let i = 0; i < midA.length; i++) out.push({ type: 'del', oldLine: start + i + 1, newLine: null, text: midA[i] });
    for (let j = 0; j < midB.length; j++) out.push({ type: 'ins', oldLine: null, newLine: start + j + 1, text: midB[j] });
  } else {
    const ops = myers(midA, midB);
    let ai = start;
    let bi = start;
    for (const op of ops) {
      if (op === '=') {
        out.push({ type: 'ctx', oldLine: ai + 1, newLine: bi + 1, text: a[ai] });
        ai++;
        bi++;
      } else if (op === '-') {
        out.push({ type: 'del', oldLine: ai + 1, newLine: null, text: a[ai] });
        ai++;
      } else {
        out.push({ type: 'ins', oldLine: null, newLine: bi + 1, text: b[bi] });
        bi++;
      }
    }
  }
  for (let i = endA, j = endB; i < a.length; i++, j++) {
    out.push({ type: 'ctx', oldLine: i + 1, newLine: j + 1, text: a[i] });
  }
  return out;
}

function myers(a, b) {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const offset = max;
  const v = new Int32Array(2 * max + 1);
  const trace = [];
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1];
      } else {
        x = v[offset + k - 1] + 1;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        return backtrack(trace, a, b, d, offset);
      }
    }
  }
  return [];
}

function backtrack(trace, a, b, dMax, offset) {
  const ops = [];
  let x = a.length;
  let y = b.length;
  for (let d = dMax; d > 0; d--) {
    const v = trace[d];
    const k = x - y;
    let prevK;
    if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }
    const prevX = v[offset + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      ops.push('=');
      x--;
      y--;
    }
    if (x === prevX) ops.push('+');
    else ops.push('-');
    x = prevX;
    y = prevY;
  }
  while (x > 0 && y > 0) {
    ops.push('=');
    x--;
    y--;
  }
  ops.reverse();
  return ops;
}

/** Groups `diffLines(oldText, newText)` into unified hunks with `context` surrounding lines. */
export function unifiedDiff(oldText, newText, { context = 3 } = {}) {
  const all = diffLines(oldText, newText);
  let added = 0;
  let removed = 0;
  const changedIdx = [];
  all.forEach((row, i) => {
    if (row.type === 'ins') { added++; changedIdx.push(i); }
    else if (row.type === 'del') { removed++; changedIdx.push(i); }
  });
  if (!changedIdx.length) return { added: 0, removed: 0, hunks: [] };
  const ranges = [];
  for (const idx of changedIdx) {
    const lo = Math.max(0, idx - context);
    const hi = Math.min(all.length - 1, idx + context);
    if (ranges.length && lo <= ranges.at(-1)[1] + 1) {
      ranges.at(-1)[1] = Math.max(ranges.at(-1)[1], hi);
    } else {
      ranges.push([lo, hi]);
    }
  }
  const hunks = ranges.map(([lo, hi]) => {
    const lines = all.slice(lo, hi + 1);
    const firstOld = lines.find((r) => r.oldLine != null)?.oldLine ?? 1;
    const firstNew = lines.find((r) => r.newLine != null)?.newLine ?? 1;
    const oldCount = lines.filter((r) => r.type !== 'ins').length;
    const newCount = lines.filter((r) => r.type !== 'del').length;
    return {
      header: `@@ -${firstOld},${oldCount} +${firstNew},${newCount} @@`,
      oldStart: firstOld,
      oldCount,
      newStart: firstNew,
      newCount,
      lines,
    };
  });
  return { added, removed, hunks };
}

/** Renders a unified diff DOM `<pre class="input diff">` node (or `diff-view` for full workspace review). */
export function renderDiffNode(path, oldText, newText, { context = 3, showPath = true, cls = 'input diff' } = {}) {
  const pre = document.createElement('pre');
  pre.className = cls;
  const { added, removed, hunks } = unifiedDiff(oldText, newText, { context });
  if (showPath && path) {
    const head = document.createElement('span');
    head.className = 'diff-path';
    head.textContent = `${path} (+${added} / -${removed})\n`;
    pre.append(head);
  }
  if (!hunks.length) {
    const empty = document.createElement('span');
    empty.className = 'diff-ctx';
    empty.textContent = '(no line changes)\n';
    pre.append(empty);
    return pre;
  }
  for (const hunk of hunks) {
    const h = document.createElement('span');
    h.className = 'diff-hunk';
    h.textContent = `${hunk.header}\n`;
    pre.append(h);
    for (const line of hunk.lines) {
      const row = document.createElement('span');
      const mark = line.type === 'del' ? '-' : line.type === 'ins' ? '+' : ' ';
      row.className = line.type === 'del' ? 'diff-del' : line.type === 'ins' ? 'diff-ins' : 'diff-ctx';
      row.textContent = `${mark} ${line.text}\n`;
      pre.append(row);
    }
  }
  return pre;
}
