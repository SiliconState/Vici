// We use Fugue so two people typing in the same gap keep their words whole, even typing backwards. Picture a tree:
// each letter can have letters before it and after it. Read each branch in full before the next, in the history's
// order (counter, author, name). Type after the letter on the left if it has no branch there; otherwise type before
// its very next letter, counting crossed-out letters too. This way the next keystroke belongs to the same branch.
// A whole string typed at once is just a chain to the right. We keep it in one piece until someone edits inside it.

// A run is named by the change and its place in that change's list of additions. Offsets count UTF-16 units.
// add: [name, run, offset, string] goes before the letter at offset, or after the last at the end. '' is the root.
// cut: [name, run, start, end] crosses out just those letters, not anything typed among them. The end is excluded.
// undo: name takes back a whole change, which can itself be an undo. undo: [name, ...] takes back a run of typing at once;
// in a longer list an undo doesn't count, so nobody can build a ladder that takes forever to climb.
const name = (s) => typeof s === 'string' && s.length > 0 && s.length <= 43;
const index = (n) => Number.isSafeInteger(n) && n >= 0;
const inside = (s, i) => (s.charCodeAt(i) & 0xfc00) === 0xdc00;
// In Unicode mode a valid pair is one code point outside the surrogate range.
export const wellFormed = (s) => s.isWellFormed?.() ?? !/[\ud800-\udfff]/u.test(s);
// However many places one edit has, it counts here as it does in every other copy, an older one too. That many cost little: see Pieces.
function rows(list, adding) {
  if (!Array.isArray(list)) return false;
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!Array.isArray(r) || r.length !== 4 || !index(r[1]) || !index(r[2])) return false;
    if (adding) {
      if (!(name(r[0]) || (r[0] === '' && !r[1] && !r[2])) || typeof r[3] !== 'string' || !r[3] || !wellFormed(r[3])) return false;
    } else if (!name(r[0]) || !index(r[3]) || r[3] <= r[2]) return false;
  }
  return true;
}

// Let the browser compare long unchanged stretches a page at a time. Only the last page needs a closer look.
function same(a, b, i, j, limit, backwards = false) {
  // The search can start halfway through a pair. Count the second half only if the first halves match too.
  if (!backwards && inside(a, i) && a.charCodeAt(i - 1) !== b.charCodeAt(j - 1)) return 0;
  const step = backwards ? -1 : 1, size = 2048;
  let n = 0;
  while (n + size <= limit) {
    const x = backwards ? i - size : i, y = backwards ? j - size : j;
    if (a.slice(x, x + size) !== b.slice(y, y + size)) break;
    i += step * size; j += step * size; n += size;
  }
  if (backwards) { i--; j--; }
  while (n < limit && a.charCodeAt(i) === b.charCodeAt(j)) { i += step; j += step; n++; }
  // Leave the whole pair for the next comparison, before trying to match from the other end.
  return n && inside(a, backwards ? i + 1 : i) ? n - 1 : n;
}

// If the changes are too big to search in full, try to save a long unchanged middle (say, a note with a new
// title and a paste at the end). Look for a few words halfway through the shorter selection in the longer one.
function middle(a, b, start, end, last) {
  if (Math.min(end, last) - start < 32) return [];
  const short = end <= last ? a : b, long = end <= last ? b : a;
  let i = Math.floor((start + Math.min(end, last)) / 2) - 8;
  if (inside(short, i)) i--;
  const sample = short.slice(i, i + 16);
  const j = long.startsWith(sample, i) ? i : long.indexOf(sample, start);
  if (j < 0 || j + sample.length > Math.max(end, last)) return [];
  const x = end <= last ? i : j, y = end <= last ? j : i;
  const left = x - same(a, b, x, y, Math.min(x, y) - start, true);
  const right = x + same(a, b, x, y, Math.min(end - x, last - y));
  return [{ left, right, shift: x - y }];
}

// There may be two small changes far apart between saves. Find a shortest way between the two strings (Myers),
// keeping only the stretches we can leave alone. Stop looking after 64 units of difference: a big paste over a
// selection doesn't deserve a long search. That also bounds how many paths we keep, even for a very long note.
function kept(a, b, start, end, last) {
  if (start === end || start === last) return [];
  if (Math.abs(end - last) > 64) return middle(a, b, start, end, last);
  const far = new Map([[1, { x: start, kept: null }]]);
  for (let steps = 0; steps <= 64; steps++) {
    for (let shift = -steps; shift <= steps; shift += 2) {
      const drop = far.get(shift - 1), add = far.get(shift + 1);
      const adding = shift === -steps || (shift !== steps && drop.x < add.x);
      const from = adding ? add : drop;
      let x = from.x + (adding ? 0 : 1), y = x - shift, left = x, kept = from.kept;
      const n = same(a, b, x, y, Math.min(end - x, last - y));
      x += n; y += n;
      if (inside(a, left)) left++;
      if (left < x) kept = { left, right: x, shift, previous: kept };
      if (x >= end && y >= last) {
        const out = [];
        for (let k = kept; k; k = k.previous) out.push(k);
        return out.reverse();
      }
      far.set(shift, { x, kept });
    }
  }
  return middle(a, b, start, end, last);
}

function differences(a, b, caret, change) {
  // Save the unchanged tail after the caret first. Otherwise an 'a' typed in 'aaaa' would always go at the end.
  const tail = index(caret) ? same(a, b, a.length, b.length, Math.min(a.length, b.length - caret), true) : 0;
  let end = a.length - tail, last = b.length - tail;
  let start = same(a, b, 0, 0, Math.min(end, last));
  const more = same(a, b, end, last, Math.min(end, last) - start, true);
  end -= more; last -= more;
  let next = start;
  for (const k of kept(a, b, start, end, last)) {
    change(start, k.left, b.slice(next, k.left - k.shift));
    start = k.right; next = start - k.shift;
  }
  change(start, end, b.slice(next, last));
}

// Each piece appears in two orders: within its original run (to find it by name) and on the page (to find it by
// position). Small pages let us insert near the front without moving the rest of the document or rereading it all.
const width = (p) => p.hidden ? 0 : p.end - p.start;
const hasLetters = (p) => p.run;
const page = (pieces) => ({ pieces, size: 0, text: null, first: pieces.find(hasLetters) });
function pageText(p) {
  return p.text ??= p.pieces.map((part) => part.hidden ? '' : part.run.text.slice(part.start, part.end)).join('');
}
function pieceAt(pieces, at) {
  let low = 0, high = pieces.length;
  while (low < high) {
    const i = (low + high) >>> 1;
    if (pieces[i].end <= at) low = i + 1; else high = i;
  }
  return low;
}
// Where many people have edited, a run falls into thousands of pieces. They are kept in short rows, or each new
// piece near the front would push all the others along.
class Pieces {
  rows = [[]];
  push(p) { this.rows.at(-1).push(p); }
  /** Where the piece with this letter is: [row, place]. After the last letter that is one past the end. */
  at(letter) {
    let low = 0, high = this.rows.length - 1;
    while (low < high) {
      const i = (low + high) >>> 1;
      if (this.rows[i].at(-1).end <= letter) low = i + 1; else high = i;
    }
    return [low, pieceAt(this.rows[low], letter)];
  }
  get([row, i]) { return this.rows[row]?.[i]; }
  after([row, i], p) {
    const here = this.rows[row];
    here.splice(i + 1, 0, p);
    if (here.length > 256) this.rows.splice(row + 1, 0, here.splice(128));
  }
  *from(letter) {
    let [row, i] = this.at(letter);
    for (; row < this.rows.length; row++, i = 0) for (; i < this.rows[row].length; i++) yield this.rows[row][i];
  }
}
function earlier(a, b) {
  const x = a.stamp, y = b.stamp;
  return x.t !== y.t ? x.t < y.t : x.by !== y.by ? x.by < y.by : x.id !== y.id ? x.id < y.id : a.n < b.n;
}

export class Text {
  #changes = new Map();
  #waiting = new Map();
  #root = { text: '', children: new Map() };
  #pages = [page([])];
  #size = 0;
  #text = null;

  static fits(value) {
    try {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
      const keys = Object.keys(value);
      if (keys.length === 1 && keys[0] === 'undo') return name(value.undo) || (Array.isArray(value.undo) && value.undo.length > 0 && value.undo.length <= 1000 && value.undo.every(name));
      return keys.length === 2 && keys.includes('add') && keys.includes('cut') && rows(value.add, true) && rows(value.cut, false) &&
        (value.add.length > 0 || value.cut.length > 0);
    } catch { return false; }
  }

  get length() { return this.#size; }
  toString() { return this.#text ??= this.#pages.map(pageText).join(''); }

  /** A name outside the change's own past might arrive tomorrow, or never. Waiting rather than guessing keeps all
   * copies in agreement. Even a circle of such names will just sit still. */
  apply(edit, stamp) {
    if (!stamp || !name(stamp.id) || this.#changes.has(stamp.id) || !index(stamp.t) || typeof stamp.by !== 'string' || !Text.fits(edit)) return;
    this.#register(edit, stamp);
  }
  /** A valid cut whose target is gone still has an identity for grouped undo. */
  empty(stamp) { if (!this.#changes.has(stamp.id)) this.#register({ add: [], cut: [] }, stamp); }
  #register(edit, stamp) {
    const { id, t, by } = stamp;
    const change = { stamp: { id, t, by }, edit, runs: [], cuts: [], undo: null, off: 0, missing: 0, over: false };
    this.#changes.set(id, change);
    if (edit.undo) for (const id of new Set([edit.undo].flat())) this.#need(change, id);
    else for (const list of [edit.add, edit.cut]) for (const r of list) if (r[0]) this.#need(change, r[0]);
    if (change.missing) return;
    const todo = [change];
    while (todo.length) {
      const c = todo.pop();
      this.#take(c);
      c.edit = null;
      const waiting = this.#waiting.get(c.stamp.id);
      if (!waiting) continue;
      this.#waiting.delete(c.stamp.id);
      for (const w of waiting) if (!--w.missing) todo.push(w);
    }
  }
  #need(change, id) {
    if (this.#changes.get(id)?.edit === null) return;
    change.missing++;
    if (!this.#waiting.has(id)) this.#waiting.set(id, []);
    this.#waiting.get(id).push(change);
  }
  #run(id, n) { return this.#changes.get(id)?.runs[n]; }
  #take(c) {
    const { edit } = c;
    if (edit.undo) {
      const all = [...new Set([edit.undo].flat())].map((id) => this.#changes.get(id));
      c.undo = all.length > 1 ? all.filter((x) => !x.undo) : all;
      for (const x of c.undo) this.#cancel(x);
      return;
    }
    for (let n = 0; n < edit.add.length; n++) {
      const [id, number, at, text] = edit.add[n], parent = id ? this.#run(id, number) : this.#root;
      if (!parent || at > parent.text.length || inside(parent.text, at)) continue;
      const run = { stamp: c.stamp, n, text, pieces: new Pieces(), children: new Map() };
      c.runs[n] = run;
      this.#branch(parent, at, run);
    }
    for (const [id, n, start, end] of edit.cut) {
      const run = this.#run(id, n);
      if (!run || end > run.text.length || inside(run.text, start) || inside(run.text, end)) continue;
      // A run can only be crossed out from left to right in one edit. Don't visit a piece a million times for
      // someone who sent overlapping ranges.
      if (run.cutBy === c && start < run.cutTo) continue;
      run.cutBy = c; run.cutTo = end;
      c.cuts.push({ run, start, end });
      this.#hide(run, start, end, 1);
    }
    if (c.over) this.#over(c);
  }
  #over(c) { for (const run of c.runs) if (run) this.#hide(run, 0, run.text.length, 1); }

  /** Someone wrote the whole text anew, knowing of this change: its letters go, and no undo brings them back. */
  cover(id) {
    const c = this.#changes.get(id);
    if (!c || c.over) return;
    c.over = true;
    if (c.edit === null) this.#over(c);
  }

  /** Two people can both cross out the same letters, or both undo the same change. Only the last mark coming off
   * makes anything show again. Undoing an undo puts its mark back. */
  #cancel(change) {
    let delta = 1, these = [change];
    while (these.length) {
      const next = [];
      for (const c of these) {
        const old = c.off;
        c.off += delta;
        if (old && c.off) continue;
        for (const run of c.runs) if (run) this.#hide(run, 0, run.text.length, delta);
        for (const cut of c.cuts) this.#hide(cut.run, cut.start, cut.end, -delta);
        if (c.undo) next.push(...c.undo);
      }
      these = next;
      delta = -delta;
    }
  }
  #hide(run, start, end, delta) {
    this.#split(run, start); this.#split(run, end);
    for (const p of run.pieces.from(start)) {
      if (p.start >= end) break;
      const old = width(p);
      p.hidden += delta;
      this.#resize(p.page, width(p) - old);
    }
  }
  #resize(page, delta) {
    page.size += delta; this.#size += delta;
    page.text = this.#text = null;
  }
  #put(near, after, extra, ...added) {
    const here = near ? near.page : this.#pages.at(-1);
    const i = near ? here.pieces.indexOf(near) + (after ? 1 : 0) : here.pieces.length;
    here.pieces.splice(i, 0, ...added);
    for (const p of added) p.page = here;
    this.#resize(here, extra);
    if (here.pieces.length > 256) {
      const next = page(here.pieces.splice(128));
      for (const p of next.pieces) { p.page = next; next.size += width(p); }
      here.size -= next.size;
      this.#pages.splice(this.#pages.indexOf(here) + 1, 0, next);
    }
    here.first = here.pieces.find(hasLetters);
  }
  /** The piece that begins with this letter. There is none after the last one. */
  #split(run, at) {
    const i = run.pieces.at(at), p = run.pieces.get(i);
    if (!p || at === p.start) return p;
    const rest = { run, start: at, end: p.end, hidden: p.hidden, page: null };
    p.end = at;
    run.pieces.after(i, rest);
    this.#put(p, true, 0, rest);
    return rest;
  }

  // Put invisible brackets around each branch. A late rival for the same gap goes just outside the brackets,
  // without walking down a branch that might be as deep as the number of keystrokes in the note.
  #branch(parent, at, run) {
    if (!parent.children.has(at)) parent.children.set(at, []);
    const others = parent.children.get(at);
    let i = 0, high = others.length;
    while (i < high) {
      const mid = (i + high) >>> 1;
      if (earlier(others[mid], run)) i = mid + 1; else high = mid;
    }
    const near = others[i]?.open ?? (at < parent.text.length ? this.#split(parent, at) : parent.close);
    others.splice(i, 0, run);
    const part = { run, start: 0, end: run.text.length, hidden: 0, page: null };
    run.pieces.push(part);
    run.open = { hidden: 1, page: null }; run.close = { hidden: 1, page: null };
    this.#put(near, false, run.text.length, run.open, part, run.close);
  }

  #at(i) {
    for (const page of this.#pages) {
      if (i >= page.size) { i -= page.size; continue; }
      for (const p of page.pieces) {
        const n = width(p);
        if (i < n) return [p, p.start + i];
        i -= n;
      }
    }
  }
  #next(p) {
    // A whole page can consist of brackets. A crossed-out letter, on the other hand, still counts for typing.
    if (p) {
      const row = p.page.pieces;
      for (let i = row.indexOf(p) + 1; i < row.length; i++) if (row[i].run) return row[i];
    }
    for (let i = p ? this.#pages.indexOf(p.page) + 1 : 0; i < this.#pages.length; i++) {
      if (this.#pages[i].first) return this.#pages[i].first;
    }
  }
  #gap(position) {
    let next;
    if (position) {
      const [left, i] = this.#at(position - 1), run = left.run;
      if (i + 1 < left.end || (i + 1 === run.text.length && !run.children.has(i + 1))) return [run.stamp.id, run.n, i + 1];
      next = this.#next(left);
    } else next = this.#next();
    return next ? [next.run.stamp.id, next.run.n, next.start] : ['', 0, 0];
  }

  /** One edit per change per text. Only letters visible to the writer can be crossed out. */
  edit(next, caret = null) {
    const old = this.toString();
    if (typeof next !== 'string' || next === old || !wellFormed(next)) return null;
    const add = [], cut = [];
    differences(old, next, caret, (start, end, text) => {
      // A slice can keep a whole old draft in memory. Give each small addition a string of its own.
      if (text) add.push([...this.#gap(start), text.length * 2 < next.length ? JSON.parse(JSON.stringify(text)) : text]);
      if (start === end) return;
      let [p, at] = this.#at(start), left = end - start;
      while (left) {
        if (!p.hidden) {
          const stop = Math.min(p.end, at + left), last = cut.at(-1);
          if (last && last[0] === p.run.stamp.id && last[1] === p.run.n && last[3] === at) last[3] = stop;
          else cut.push([p.run.stamp.id, p.run.n, at, stop]);
          left -= stop - at;
        }
        if (left) { p = this.#next(p); at = p.start; }
      }
    });
    return { add, cut };
  }

  /** Stick to the letter on the right (+1) or the left (-1), even if that letter is later crossed out. */
  anchor(position, side = 1) {
    side = side === -1 ? -1 : 1;
    let at = index(position) ? Math.min(position, this.length) : 0;
    if (at && at < this.length) {
      const [p, i] = this.#at(at);
      if (inside(p.run.text, i)) at += side;
    }
    if (side > 0 ? at === this.length : !at) return ['', 0, 0, side];
    const [p, i] = this.#at(side > 0 ? at : at - 1);
    return [p.run.stamp.id, p.run.n, side > 0 ? i : i + 1, side];
  }
  position(anchor) {
    if (!Array.isArray(anchor) || anchor.length !== 4) return 0;
    const [id, n, at, side] = anchor;
    if (id === '') return n === 0 && at === 0 && side === 1 ? this.length : 0;
    if (!name(id) || !index(n) || !index(at) || (side !== -1 && side !== 1)) return 0;
    const run = this.#run(id, n);
    if (!run || at > run.text.length || inside(run.text, at) || (side < 0 && !at)) return 0;
    const part = run.pieces.get(run.pieces.at(side > 0 ? at : at - 1));
    if (!part) return 0;
    let pos = part.hidden ? 0 : at - part.start;
    for (const page of this.#pages) { if (page === part.page) break; pos += page.size; }
    for (const p of part.page.pieces) { if (p === part) break; pos += width(p); }
    return pos;
  }

  /** Name the edit rather than pasting the old text back: other people may have written in the middle. */
  inverse(edit, stamp) { return Text.fits(edit) && name(stamp?.id) ? { undo: stamp.id } : null; }
}

/** Puts together what two people made of one text without knowing of each other. `places` are positions in `mine`, such as
 * a cursor. They come back as positions in the text that comes out. */
export function weave(was, mine, theirs, places = []) {
  if (mine === theirs) return { text: mine, places };
  const t = new Text();
  if (was) t.apply({ add: [['', 0, 0, was]], cut: [] }, { id: 'was', t: 0, by: '' });
  const a = t.edit(mine, places.at(-1) ?? null), b = t.edit(theirs);
  if (a) t.apply(a, { id: 'mine', t: 1, by: 'a' });
  const held = places.map((p, i) => t.anchor(p, i || places.length < 2 || p === places[1] ? -1 : 1));
  if (b) t.apply(b, { id: 'theirs', t: 1, by: 'b' });
  return { text: t.toString(), places: held.map((h) => t.position(h)) };
}
