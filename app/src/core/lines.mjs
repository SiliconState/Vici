// Text by its lines: what changed between two versions of it, and what two people made of the same one.

/** Where two lists of lines differ: [[from, to, from there, to there], …], in order, with as few lines in them as possible. */
export function changes(a, b) {
  let head = 0, n = a.length, m = b.length; while (head < n && head < m && a[head] === b[head]) head++; while (n > head && m > head && a[n - 1] === b[m - 1]) { n--; m--; }
  n -= head; m -= head; if (!n && !m) return []; if (!n || !m || n * m > 4e6) return [[head, head + n, head, head + m]]; // so much is new that a comparison says nothing
  const w = m + 1, same = new Uint16Array((n + 1) * w), out = []; // how many lines both still have in common from here to the end
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) same[i * w + j] = a[head + i] === b[head + j] ? same[(i + 1) * w + j + 1] + 1 : Math.max(same[(i + 1) * w + j], same[i * w + j + 1]);
  for (let i = 0, j = 0; i < n || j < m;) {
    const from = [i, j]; while ((i < n || j < m) && !(i < n && j < m && a[head + i] === b[head + j])) if (j >= m || (i < n && same[(i + 1) * w + j] >= same[i * w + j + 1])) i++; else j++;
    if (i > from[0] || j > from[1]) out.push([head + from[0], head + i, head + from[1], head + j]); else { i++; j++; }
  }
  return out;
}

/** Brings together what two people made of the same text: what only one of them touched is taken from that one. Where both changed the same place, and not alike, `first` decides whether the first of the two has it; without it there is no answer but null. */
export function join(was, mine, theirs, first = false) {
  const [o, a, b] = [was, mine, theirs].map((s) => s.split('\n')), left = changes(o, a), right = changes(o, b), out = []; let at = 0;
  while (left.length || right.length) {
    const from = Math.min(left[0]?.[0] ?? Infinity, right[0]?.[0] ?? Infinity), l = [], r = []; let to = from; // one place: all the changes that touch each other
    for (let more = true; more;) { more = false; for (const [all, some] of [[left, l], [right, r]]) if (all.length && all[0][0] <= to) { to = Math.max(to, all[0][1]); some.push(all.shift()); more = true; } }
    const put = (list, s) => { const text = []; let k = from; for (const [p, q, c, d] of list) { text.push(...o.slice(k, p), ...s.slice(c, d)); k = q; } return [...text, ...o.slice(k, to)]; }, x = put(l, a), y = put(r, b);
    if (l.length && r.length && !first && x.join('\n') !== y.join('\n')) return null; out.push(...o.slice(at, from), ...(l.length ? x : y)); at = to;
  }
  return [...out, ...o.slice(at)].join('\n');
}
