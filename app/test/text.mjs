import assert from 'node:assert/strict';
import { Text } from '../src/core/text.mjs';
import { check, done } from './check.mjs';

let serial = 0;
function stamp(by = 'Ana', t = serial + 1) { return { id: (++serial).toString(36).padStart(43, '0'), t, by }; }
await check('a grouped undo waits for a missing cut, but can settle an erased one out of order', () => {
  const cut = stamp(), add = stamp(), undo = stamp(), redo = stamp(), text = new Text();
  text.apply({ undo: [cut.id, add.id] }, undo);
  text.apply({ add: [['', 0, 0, 'retained']], cut: [] }, add);
  assert.equal(text.toString(), 'retained');
  text.empty(cut); assert.equal(text.toString(), '');
  text.apply({ undo: undo.id }, redo); assert.equal(text.toString(), 'retained');
});
const wire = (v) => JSON.parse(JSON.stringify(v));
function take(text, message) { text.apply(message.edit, message.stamp); }
function copy(...messages) {
  const text = new Text();
  for (const m of messages) take(text, m);
  return text;
}
function write(text, next, caret, when = stamp()) {
  const edit = wire(text.edit(next, caret));
  assert(Text.fits(edit));
  text.apply(edit, when);
  assert.equal(text.toString(), next);
  assert.equal(text.length, next.length);
  return { stamp: when, edit };
}
function undo(text, message, when = stamp()) {
  const edit = wire(text.inverse(message.edit, message.stamp));
  assert(Text.fits(edit));
  text.apply(edit, when);
  return { stamp: when, edit };
}
function random(seed) {
  return (n) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * n);
  };
}

await check('typing a word and crossing one out each take one small row, even halfway through a book', () => {
  const text = new Text(), book = 'a'.repeat(200_000);
  assert.equal(text.edit(''), null);
  const first = write(text, book);
  assert.equal(first.edit.add.length, 1);
  assert.equal(text.edit(book), null);
  const added = write(text, book.slice(0, 100_000) + 'quiet' + book.slice(100_000));
  assert.equal(added.edit.add.length, 1);
  assert(JSON.stringify(added.edit).length < 120);
  const cut = write(text, book);
  assert.equal(cut.edit.cut.length, 1);
  take(text, first); take(text, added); take(text, cut);
  assert.equal(String(text), book);
  const most = write(text, 'aa', 1);
  assert.equal(most.edit.cut.length, 1);
  assert.equal(String(copy(first, added, cut, most)), 'aa');
});

await check('keeping small pastes does not keep a whole old draft for each one', () => {
  const text = new Text(), edits = [], paste = 'A twenty letter line';
  write(text, 'x'.repeat(200_000));
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 400; i++) {
    const s = String(text), at = s.length / 2;
    const edit = text.edit(s.slice(0, at) + paste + s.slice(at), at + paste.length);
    edits.push(edit); text.apply(edit, stamp());
  }
  // Keeping the drafts would cost over 80 MB. Leave room for the drafts Node hasn't thrown away yet.
  const grew = (process.memoryUsage().heapUsed - before) / 1e6;
  assert.equal(edits.at(-1).add[0][3], paste);
  assert.equal(text.length, 200_000 + 400 * paste.length);
  assert(grew < 50, `heap grew by ${grew.toFixed(1)} MB`);
});

await check('one save can change both ends without replacing what someone else was typing in the middle', () => {
  const a = new Text(), middle = 'keep me '.repeat(180), first = write(a, 'A' + middle + 'Z'), b = copy(first);
  const here = wire(a.anchor(7));
  const ends = write(a, 'XX' + middle + 'YY', 2);
  assert.equal(ends.edit.add.length, 2); assert.equal(ends.edit.cut.length, 2);
  const mid = write(b, 'Akeep! me ' + middle.slice(8) + 'Z');
  take(a, mid); take(b, ends);
  assert.equal(String(a), 'XXkeep! me ' + middle.slice(8) + 'YY');
  assert.equal(String(b), String(a));
  assert.equal(b.position(here), 9);
  undo(a, ends);
  assert.equal(String(a), 'Akeep! me ' + middle.slice(8) + 'Z');
});

await check('a paste and a title change in the same save leave the long note between them alone', () => {
  const a = new Text(), middle = 'a line of my note\n'.repeat(8_000), paste = 'add a few lines\n'.repeat(100);
  const first = write(a, 'A' + middle), b = copy(first);
  const pasted = write(a, 'B' + middle + paste);
  assert(JSON.stringify(pasted.edit).length < 2_500);
  const changed = write(b, 'Anew line\n' + middle.slice(18));
  take(a, changed); take(b, pasted);
  assert.equal(String(a), 'Bnew line\n' + middle.slice(18) + paste);
  assert.equal(String(b), String(a));
});

await check('concurrent words stay whole, typed forwards, backwards, or one each way', () => {
  for (const [base, at] of [['', 0], ['abc', 0], ['abc', 1], ['abc', 3]]) {
    const start = base ? [write(new Text(), base, null, stamp('Ana', 1))] : [];
    function type(word, by, backwards) {
      const text = copy(...start), letters = [...word];
      if (backwards) letters.reverse();
      let pos = at;
      return letters.map((letter, i) => {
        const s = String(text), next = s.slice(0, pos) + letter + s.slice(pos);
        const m = write(text, next, pos + letter.length, stamp(by, i + 2));
        if (!backwards) pos += letter.length;
        return m;
      });
    }
    for (const forwards of [true, false]) for (const reverse of [true, false]) {
      const first = 'aa real note\n🌷', second = 'a reply\nhere';
      const a = type(first, 'Ana', !forwards), b = type(second, 'Bo', reverse);
      const want = base.slice(0, at) + first + second + base.slice(at);
      assert.equal(String(copy(...start, ...a, ...b)), want);
      assert.equal(String(copy(...start, ...b, ...a)), want);
    }
  }
});

await check('places stick to the chosen side, including at the edges, among repeated letters and across a deletion', () => {
  const text = new Text(), base = write(text, 'aaaa');
  const places = [-1, 1].map((side) => wire(Array.from({ length: 5 }, (_, i) => text.anchor(i, side))));
  const where = (copy) => places.map((list) => list.map((p) => copy.position(p)));
  const extra = write(text, 'aaaaa', 2);
  assert.deepEqual(where(copy(base, extra)), [[0, 1, 3, 4, 5], [0, 2, 3, 4, 5]]);
  const cut = write(text, 'aaaa', 3);
  assert.deepEqual(where(text), [[0, 1, 3, 3, 4], [0, 2, 3, 3, 4]]);
  undo(text, cut); undo(text, extra);
  write(text, 'XaaaaY');
  assert.deepEqual(where(text), [[0, 2, 3, 4, 5], [1, 2, 3, 4, 6]]);
  write(text, '');
  assert.deepEqual(where(text), [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]]);
});

await check('shared text works without the recent isWellFormed method and still rejects lone surrogates', () => {
  const native = String.prototype.isWellFormed;
  try {
    String.prototype.isWellFormed = undefined;
    const text = new Text(), edit = text.edit('a🌍b');
    assert(Text.fits(edit)); text.apply(edit, stamp()); assert.equal(text.toString(), 'a🌍b');
    assert.equal(text.edit('a\ud800'), null);
    assert(!Text.fits({ add: [['', 0, 0, '\udc00']], cut: [] }));
  } finally { String.prototype.isWellFormed = native; }
});
await check('UTF-16 counts match a textarea and never leave half an emoji in an edit or a place', () => {
  const text = new Text();
  write(text, 'a🙂b🌷');
  assert.equal(text.edit('a\ud800b'), null);
  assert.equal(text.length, 6);
  assert.equal(text.position(text.anchor(2, -1)), 1);
  assert.equal(text.position(text.anchor(2)), 3);
  const b = text.anchor(3);
  const change = write(text, 'a🙃b🥷', 2);
  assert.deepEqual(change.edit.add.map((r) => r[3]), ['🙃', '🥷']);
  assert.equal(text.position(b), 3);
  undo(text, change);
  assert.equal(String(text), 'a🙂b🌷');
  const after = text.anchor(3, -1);
  write(text, 'a🙂🙂b🌷', 3);
  assert.equal(text.position(after), 5);
  write(text, 'a🙂b🌷', 1);
  assert.equal(text.position(after), 3);
});

await check('typing beside a similar emoji does not replace it and defeat a concurrent deletion', () => {
  const a = new Text(), first = write(a, '🙂'), b = copy(first);
  const inserted = write(a, '🙃🙂'); // the two start with the same UTF-16 unit
  const cut = write(b, '');
  take(a, cut); take(b, inserted);
  assert.equal(String(a), '🙃'); assert.equal(String(b), '🙃');
  const c = new Text(), start = write(c, 'a🙂b'), d = copy(start);
  write(c, 'x🙃🙂y');
  take(c, write(d, 'ab'));
  assert.equal(String(c), 'x🙃y');
});

await check('taking back a deletion puts back only my missing letters and keeps new typing among them', () => {
  const a = new Text(), start = write(a, 'ABCDE'), b = copy(start), c = copy(start);
  const mine = write(a, 'AE'), yours = write(b, 'ABE'), inside = write(c, 'ABCxyDE');
  const more = write(c, 'ABCx+yDE!');
  take(a, inside); take(a, yours); take(a, more);
  assert.equal(String(a), 'Ax+yE!');
  const back = undo(a, mine);
  assert.equal(String(a), 'ABx+yE!');
  const again = undo(a, back);
  assert.equal(String(a), 'Ax+yE!');
  const noYours = undo(a, yours);
  assert.equal(String(a), 'Ax+yE!');
  const noInside = undo(a, inside);
  assert.equal(String(a), 'A+E!');
  const allBack = undo(a, again);
  assert.equal(String(a), 'ABC+DE!');
  assert.equal(String(copy(start, yours, noYours, mine, back, again, allBack, inside, noInside, more)), String(a));
});

await check('undoing the same replacement twice at once does not put two copies back', () => {
  const a = new Text(), first = write(a, 'cat'), replace = write(a, 'kitten'), b = copy(first, replace);
  const one = undo(a, replace), two = undo(b, replace);
  take(a, two); take(b, one);
  assert.equal(String(a), 'cat'); assert.equal(String(b), 'cat');
  const redo = undo(a, one);
  assert.equal(String(a), 'cat');
  const done = undo(a, two);
  take(b, done); take(b, redo);
  assert.equal(String(a), 'kitten'); assert.equal(String(b), 'kitten');
});

await check('a malformed edit is not an edit, even an object that throws when asked', () => {
  const row = ['', 0, 0, 'ok'], cyclic = []; cyclic.push(cyclic);
  const proxy = Proxy.revocable({}, {}); proxy.revoke();
  for (const bad of [null, undefined, 0, true, 42n, '', [], cyclic, Symbol(), {}, { undo: '' }, { undo: true }, proxy.proxy,
    { get add() { throw Error(); }, cut: [] }, { add: cyclic, cut: [] }, { add: [row], cut: {}, undo: 'a' }, { add: [], cut: [] },
    { add: [row], cut: [['a', 0, 1, 1]] }, { add: [row], cut: [['a', 0, 0, Infinity]] }, { add: [row], cut: new Array(1) },
    ...[['', 1, 0, 'x'], ['', 0, 1, 'x'], ['a', 0, NaN, 'x'], ['a', 0, 0.5, 'x'], ['a', -1, 0, 'x'], ['a', 0, 0, '\ud800'],
      ['a', 0, 0, ''], ['a', 0, 0, {}], ['a', 0, 0, 'x', 5]].map((r) => ({ add: [r], cut: [] }))]) {
    assert.equal(Text.fits(bad), false);
    new Text().apply(bad, stamp());
  }
});

await check('malformed places from another copy cannot break a cursor', () => {
  const text = new Text(), { stamp } = write(text, 'hi🌷');
  for (const place of [null, {}, [], ['', 0, 0, { toString: false }], ['gone', 0, 3, 1], [stamp.id, 0, 3, 1],
    [stamp.id, 0, 1e30, -1], [stamp.id, 0, 0, -1], [stamp.id, 0, 4, 1], [stamp.id, 0, 1, 0]]) {
    assert.equal(text.position(place), 0);
  }
});

await check('huge offsets, missing names, references in circles and even names that turn up later give one answer', () => {
  const first = write(new Text(), 'a🙂b'), id = first.stamp.id, huge = Number.MAX_SAFE_INTEGER;
  const future = stamp(), x = stamp(), y = stamp();
  const messages = [first,
    { stamp: stamp(), edit: { add: [[id, huge, 0, 'bad'], [id, 0, huge, 'bad'], [id, 0, 2, 'bad']],
      cut: [[id, 0, 0, huge], [id, huge, 0, 2], [id, 0, 1, 2], [id, 0, 2, 3]] } },
    { stamp: stamp(), edit: { add: [[stamp().id, 0, 0, 'never']], cut: [] } },
    { stamp: x, edit: { undo: y.id } }, { stamp: y, edit: { add: [], cut: [[x.id, 0, 0, 1]] } },
    { stamp: stamp(), edit: { add: [[future.id, 0, 0, 'go']], cut: [[future.id, 0, 1, 2]] } },
    { stamp: future, edit: { add: [[id, 0, 4, '!x']], cut: [] } }];
  for (const m of messages) assert(Text.fits(m.edit));
  const a = copy(...messages), b = copy(...messages.reverse());
  assert.equal(String(a), 'a🙂bgo!'); assert.equal(String(b), String(a));
  const next = write(a, 'a🙂bgo!!');
  take(b, next); assert.equal(String(b), String(a));
});

await check('even edits that name other changes at random agree, with ties in both counter and author', () => {
  const pick = random(2103), huge = Number.MAX_SAFE_INTEGER;
  const stamps = Array.from({ length: 300 }, () => stamp('Ana', 1));
  const any = () => stamps[pick(stamps.length)].id;
  const messages = stamps.map((stamp) => {
    let edit;
    if (!pick(4)) edit = { undo: any() };
    else {
      const add = !pick(2) ? [['', 0, 0, 'root']] : [[any(), pick(2), pick(5), 'a🌷b']];
      if (pick(2)) add.push([any(), 0, pick(5), 'word']);
      const cut = pick(3) ? [] : [[any(), 0, 0, 3], [any(), huge, 0, huge]];
      edit = { add, cut };
    }
    assert(Text.fits(edit));
    return { edit, stamp };
  });
  const want = String(copy(...messages));
  assert(want.length && want.isWellFormed());
  for (let round = 0; round < 20; round++) {
    for (let i = messages.length - 1; i; i--) {
      const j = pick(i + 1);
      [messages[i], messages[j]] = [messages[j], messages[i]];
    }
    const text = copy(...messages);
    assert.equal(String(text), want); assert.equal(text.length, want.length);
  }
});

// The slow copy really does make a tree of letters. No pieces, splitting, page lengths or counts of how many
// times something has been crossed out. Each time we read it we work out anew which edits still apply.
const letter = (char, stamp, n) => ({ char, stamp, n, before: [], after: [], cuts: [] });
function order(a, b) {
  const x = a.stamp, y = b.stamp;
  return x.t - y.t || (x.by < y.by ? -1 : x.by > y.by ? 1 : x.id < y.id ? -1 : x.id > y.id ? 1 : a.n - b.n);
}
class Slow {
  root = letter('');
  runs = new Map();
  log = [];
  apply(m) {
    const { edit, stamp } = m;
    this.log.push(m);
    if (edit.undo) return;
    const runs = edit.add.map(([id, index, at, s], n) => {
      const letters = s.split('').map((char) => letter(char, stamp, n));
      for (let i = 1; i < letters.length; i++) letters[i - 1].after.push(letters[i]);
      const old = id ? this.runs.get(id)[index] : [this.root];
      const branches = !id ? this.root.after : at === old.length ? old.at(-1).after : old[at].before;
      branches.push(letters[0]); branches.sort(order);
      return letters;
    });
    this.runs.set(stamp.id, runs);
    for (const [id, n, start, end] of edit.cut) {
      for (const l of this.runs.get(id)[n].slice(start, end)) l.cuts.push(stamp.id);
    }
  }
  toString() {
    const off = new Set();
    for (let i = this.log.length - 1; i >= 0; i--) {
      const { edit, stamp } = this.log[i];
      if (edit.undo && !off.has(stamp.id)) off.add(edit.undo);
    }
    let out = '';
    function visit(l) {
      l.before.forEach(visit);
      if (!off.has(l.stamp.id) && l.cuts.every((id) => off.has(id))) out += l.char;
      l.after.forEach(visit);
    }
    this.root.after.forEach(visit);
    return out;
  }
}

await check('five copies agree with a simple tree of letters through 3,000 rounds of random typing and delivery', () => {
  const pick = random(71851), words = ['a', 'b', 'cc', '😅', '😆', '🌷', '\n', 'abc', '🏡🍇', 'note', '  '];
  let count = 0;
  for (let group = 0; group < 30; group++) {
    const copies = Array.from({ length: 5 }, () => new Text()), slow = new Slow();
    let clock = 0, place = copies[0].anchor(0);
    for (let round = 0; round < 100; round++) {
      const news = [], seen = copies.map(() => 0), clocks = copies.map(() => clock);
      // One bit per message this round: we can pass it on as soon as the reader has everything its writer saw.
      function deliver(i) {
        const choices = news.filter((m) => !(m.bit & seen[i]) && (m.after & seen[i]) === m.after);
        if (!choices.length) return;
        const m = choices[pick(choices.length)];
        take(copies[i], m);
        if (!pick(4)) take(copies[i], m);
        seen[i] |= m.bit;
        clocks[i] = Math.max(clocks[i], m.stamp.t);
      }
      const before = slow.log.length;
      for (let step = 0, steps = 5 + pick(7); step < steps; step++) {
        const i = pick(5), text = copies[i], when = stamp(String(i), ++clocks[i]);
        let m;
        if (before && !pick(9)) m = undo(text, slow.log[pick(before)], when);
        else {
          let s = String(text), caret;
          for (let j = 0, times = !pick(5) ? 2 : 1; j < times; j++) {
            const letters = [...s], start = pick(letters.length + 1), drop = pick(3) ? pick(9) : 0;
            const add = drop && !pick(2) ? '' : words[pick(words.length)];
            caret = letters.slice(0, start).join('').length + add.length;
            letters.splice(start, drop, add);
            s = letters.join('');
          }
          if (s === String(text)) { s += '!'; caret = s.length; }
          m = write(text, s, pick(4) ? caret : null, when);
        }
        m.bit = 1 << step; m.after = seen[i]; seen[i] |= m.bit;
        news.push(m); slow.apply(m); count++;
        for (let n = pick(5); n; n--) deliver(pick(5));
      }
      const want = slow.toString();
      assert(want.isWellFormed());
      for (let i = 0; i < copies.length; i++) {
        while (seen[i] !== (1 << news.length) - 1) deliver(i);
        assert.equal(String(copies[i]), want, `copy ${i}, group ${group}, round ${round}`);
        assert.equal(copies[i].length, want.length);
        assert.equal(copies[i].position(place), copies[0].position(place));
      }
      const at = (round * 37) % (want.length + 1);
      place = wire(copies[round % 5].anchor(at, round % 2 ? -1 : 1));
      const here = copies[0].position(place);
      assert.equal(here, want.slice(0, at).isWellFormed() ? at : at + place[3]);
      clock = Math.max(...clocks);
    }
  }
  return `${count} edits, including undos`;
});

await check('20,000 edits load in under half a second; a keystroke in the resulting 200,000 letters is cheap', () => {
  const messages = [], word = '0123456789';
  for (let i = 0; i < 20_000; i++) {
    const at = i ? [messages[i - 1].stamp.id, 0, word.length] : ['', 0, 0];
    messages.push({ stamp: stamp(), edit: { add: [[...at, word]], cut: [] } });
  }
  const start = performance.now(), text = new Text();
  for (const m of messages) take(text, m);
  const first = String(text), load = performance.now() - start;
  assert.equal(first, word.repeat(messages.length));
  const pick = random(888), samples = 100;
  let make = 0, apply = 0;
  for (let i = 0; i < samples; i++) {
    const at = pick(text.length), s = String(text), next = s.slice(0, at) + 'hello' + s.slice(at), when = stamp();
    const start = performance.now(), edit = text.edit(next, i % 2 ? at + 5 : null), made = performance.now();
    text.apply(edit, when);
    apply += performance.now() - made; make += made - start;
    assert.equal(String(text), next);
    assert(JSON.stringify(edit).length < 120);
  }
  make /= samples; apply /= samples;
  const result = `load and read ${load.toFixed(1)} ms, mean edit ${make.toFixed(3)} ms, mean apply ${apply.toFixed(3)} ms`;
  assert(load < 500 && make < 2 && apply < 0.5, result);
  // A late arrival next to a branch 20,000 changes deep must not need a call stack 20,000 calls deep.
  text.apply({ add: [['', 0, 0, 'tail']], cut: [] }, stamp());
  assert(String(text).endsWith('tail'));
  return result;
});

await check('a late arrival beside a long word typed backwards does not have to walk the whole word', () => {
  const text = new Text(), word = '0123456789';
  let prev = '';
  for (let i = 1; i <= 20_000; i++) {
    const s = stamp('Zoë', i);
    text.apply({ add: [[prev, 0, 0, word]], cut: [] }, s);
    prev = s.id;
  }
  const samples = 100, first = text.anchor(0), start = performance.now();
  for (let i = 0; i < samples; i++) text.apply({ add: [['', 0, 0, 'x']], cut: [] }, stamp('Ana', 1));
  const mean = (performance.now() - start) / samples;
  assert.equal(text.position(first), samples);
  assert.equal(String(text), 'x'.repeat(samples) + word.repeat(20_000));
  assert(mean < 0.2, `mean apply ${mean.toFixed(3)} ms`);
  return `mean apply ${mean.toFixed(3)} ms`;
});

await check('an edit in very many places counts in full, as it does in every other copy, and does not take long', () => {
  const row = (n) => Array.from({ length: n }, (_, i) => i), first = stamp(), many = stamp(), one = copy({ stamp: first, edit: { add: [['', 0, 0, 'ab']], cut: [] } }, { stamp: many, edit: { add: row(1001).map(() => [first.id, 0, 1, 'x']), cut: [] } }); assert.equal(one.toString(), `a${'x'.repeat(1001)}b`);
  one.apply({ add: [[many.id, 1000, 1, '!']], cut: [] }, stamp()); assert.equal(one.toString(), `a${'x'.repeat(1001)}!b`, 'and what is typed after the last of them has its place');
  const n = 50_000, order = row(n); let s = 7; for (let i = n - 1; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [order[i], order[j]] = [order[j], order[i]]; } const long = stamp(), text = copy({ stamp: long, edit: { add: [['', 0, 0, 'h'.repeat(n)]], cut: [] } }), t = performance.now(); text.apply({ add: order.map((i) => [long.id, 0, i, 'x']), cut: [] }, stamp()); const ms = performance.now() - t; assert.equal(text.toString(), 'xh'.repeat(n)); assert(ms < 700, `${ms.toFixed()} ms`); return `${n} places in ${ms.toFixed()} ms`;
});

done();
