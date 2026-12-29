import assert from 'node:assert/strict'; import { Trail } from '../src/canvas/trail.mjs'; import { breaksBoard, brief, complaint, drift, edited, isQuestion, readAnswer, speaksOf, wantsWords } from '../src/canvas/guide.mjs'; import { asLook, colour, contrast, dressOf } from '../src/canvas/theme.mjs'; import { grewFrom, mistaken, nameFor } from '../src/canvas/make.mjs'; import fs from 'node:fs'; import { check, done } from './check.mjs';
const F = '```';
await check('only an observed write moving an existing Board card outside its lanes is flagged', () => {
  const breaks = (patch) => breaksBoard([patch], (id) => id === 'task:1' ? { state: 'done' } : null);
  for (const state of ['filed', 'Done', null]) assert(breaks({ 'task:1': { state } }));
  for (const state of ['idea', 'next', 'doing', 'done']) assert(!breaks({ 'task:1': { state } }));
  assert(!breaks({ 'task:1': { state: null, $gone: true } }));
  assert(breaks({ 'task:1': { state: null, $gone: 'false' } }));
  assert(!breaks({ 'task:1': { title: 'New name' }, 'task:new': { state: 'new' }, 'event:1': { state: 'ended' } }));
});
await check('drift samples each kind once for this check only', () => {
  const writes = Array.from({ length: 10 }, (_, i) => ({ ['row:' + i]: { n: 'no' }, ['other:' + i]: { n: 'yes' } }));
  let calls = 0, n = 1;
  const run = () => drift(writes, () => { calls++; return [{ n }, { n }]; }, () => ['Neighbor']);
  assert.equal(drift([{ 'ab:x': { c: 'bad' }, 'a:x': { bc: 'bad' } }], () => [{ c: 1, bc: 1 }, { c: 1, bc: 1 }], () => []).length, 2);
  assert.equal(run().length, 2); assert.equal(calls, 2); n = 'now'; assert.deepEqual(run(), []); assert.equal(calls, 4);
});
await check('repair separators must stand alone and an existing replacement does not hide a unique indented line', () => {
  const old = '<h2>Totals ===== today</h2>', now = '<h2>Sum</h2>';
  const { edits } = readAnswer([F + 'edit', '<<<<<<< OLD', old, '=======', now, '>>>>>>> NEW', F].join('\n'));
  assert.deepEqual(edits.map((e) => [e.old, e.now]), [[old, now]]);
  assert.equal(edited(`  ${old}\n${now}`, [{ old: '    ' + old, now }]), `${now}\n${now}`);
});
await check('an ambiguous or unfinished repair never applies just the part that parsed', () => {
  const edit = ['<<<<<<< OLD', 'one', '=======', 'two', '>>>>>>> NEW'];
  for (const rest of [edit.slice(0, -1), [...edit.slice(0, -1), '=======', 'three', '>>>>>>> NEW']]) {
    const read = readAnswer([F + 'edit', '<!-- piece: A -->', ...edit, ...rest, F].join('\n'));
    assert.equal(read.badEdit, true); assert.deepEqual(read.edits, []); assert.deepEqual(read.pieces, []);
  }
  assert.equal(edited('two', [{ old: 'missing', now: 'two' }]), null);
  assert.equal(readAnswer(['````edit', ...edit, F].join('\n')).badEdit, true);
  const text = ['````html', '<!-- piece: A -->', '<pre>', F + 'edit', ...edit, F, '</pre>', '````'].join('\n');
  assert.match(readAnswer(text).pieces[0].code, /<<<<<<< OLD/);
});
await check('steering can refine a question or explicitly change what kind of answer will do', () => {
  const question = 'When is the train?\n\nUpdate: Weekdays only\n\nUpdate: After five';
  assert(isQuestion(question)); assert(wantsWords(question));
  assert(!wantsWords(question + '\n\nUpdate: Make a timetable instead'));
  assert(!wantsWords('Explain this\n\nUpdate: Could you fix it?'));
  assert(wantsWords('Build a timetable\n\nUpdate: Just explain the route'));
  assert(wantsWords('Build a timetable\n\nUpdate: Could you just explain the route instead?'));
  assert(wantsWords('Can you please tell me when the train leaves'));
  assert(!wantsWords('When is the train?\n\nUpdate: Please could you add a clock?'));
  assert(!wantsWords('Can you make a tool to explain this?'));
});
await check('repair feedback stays live but is not written to the durable trail', () => {
  const t = new Trail(); t.add('tell', 'what went wrong', 'private sample');
  assert.equal(t.kept()[0].text, ''); assert.equal(t.last.text, 'private sample');
});
await check('reads a tidy answer', () => { const a = readAnswer(`Here is a timer.\n${F}html\n<!-- piece: Timer | 300x200 -->\n<b>hi</b>\n${F}\nEnjoy.`); assert.equal(a.pieces.length, 1); assert.deepEqual([a.pieces[0].name, a.pieces[0].w, a.pieces[0].h, a.pieces[0].code.trim()], ['Timer', 300, 200, '<b>hi</b>']); assert.match(a.says, /timer/); });
await check('a place at an edge is the middle of it or, with a second word, a corner', () => { for (const [said, dock, align] of [['top 300x60', 'top', null], ['top right 300x60', 'top', 'end'], ['300x60 | right top', 'top', 'end'], ['bottom left', 'bottom', 'start'], ['left bottom', 'bottom', 'start'], ['top middle', 'top', 'middle'], ['left 200x400', 'left', null], ['right, middle', 'right', null], ['300x60', null, null], ['back', 'back', null]]) { const { pieces: [p] } = readAnswer(`${F}html\n<!-- piece: A | ${said} -->\n<p>a</p>\n${F}`); assert.deepEqual([p.dock, p.align], [dock, align], said); } });
await check('reads several pieces, a dock, quotes, thinking and Windows lines', () => { const a = readAnswer(`<think>${F}html\n<p>no\n${F}</think>Two.\r\n${F}html\r\n<!-- piece: "A" | bottom 600x80 -->\r\n<p>a\r\n${F}\r\n${F}html\r\n<!-- piece: B -->\r\n<p>b\r\n${F}`); assert.deepEqual(a.pieces.map((p) => [p.name, p.dock, p.w]), [['A', 'bottom', 600], ['B', null, null]]); });
await check('reads an answer cut off, one with no block, and one with none at all', () => { assert.equal(readAnswer(`${F}html\n<!-- piece: C -->\n<p>half`).pieces[0].code, '<p>half'); assert.equal(readAnswer('Sure!\n<!DOCTYPE html><html><body>x</body></html>').pieces.length, 1); assert.deepEqual(readAnswer('I can do that, but what colour?').pieces, []); assert.equal(readAnswer(`${F}bash\nls\n${F}`).pieces.length, 0); });
await check('an answer can be read at every letter while it arrives', () => {
  for (const whole of [`Here is a timer.\n${F}html\n<!-- piece: Timer | 300x200 -->\n<b>hi</b>\n${F}\nEnjoy.`, 'Sure!\n<!-- piece: Bare | 300x200 -->\n<p>x</p>', 'Sure!\n<!DOCTYPE html><html><body>x</body></html>', `Done.\n${F}edit\n<!-- piece: Board -->\n<<<<<<< OLD\nred\n=======\nblue\n>>>>>>> NEW\n${F}`])
    for (let i = 0; i <= whole.length; i++) for (const open of [true, false]) { const part = whole.slice(0, i), a = readAnswer(part, { open }); assert(!/`{3}|<!--|<!doctype/i.test(a.says), `${JSON.stringify(part)} says ${JSON.stringify(a.says)}`); }
});
await check('what is said behind a tool whose block was never closed does not end up inside the tool', () => { const code = '<p>a</p>\n\n<script>\nrun();\n</script>', a = readAnswer(`Race!\n${F}html\n<!-- piece: Race -->\n${code}\n\nWait: the best time is 0 until somebody has one.`); assert.deepEqual([a.pieces[0].code, a.pieces[0].whole, a.says], [code, true, 'Race!\nWait: the best time is 0 until somebody has one.']); const b = readAnswer(`${F}html\n<!-- piece: List -->\n<ul>\n\n<li>One`); assert.deepEqual([b.pieces[0].code, b.pieces[0].whole], ['<ul>\n\n<li>One', false]); });
await check('a block that holds backticks inside a script stays whole', () => { const a = readAnswer(`${F}html\n<!-- piece: D -->\n<script>const x = \`a\${1}\`; const y = "\`\`\`";</script>\n<p>end</p>\n${F}`); assert.match(a.pieces[0].code, /end/); });
await check('what replaces the bar, the people, the pointers or the background still has to do their work', () => {
  const read = (n) => fs.readFileSync(new URL(`../src/pieces/${n}.html`, import.meta.url), 'utf8'), bar = { dock: 'bottom', code: read('bar') }, people = { dock: 'top', code: read('people') }, cursors = { dock: 'over', code: read('cursors') }, back = { dock: 'back', code: read('backdrop') }, list = '<h2>List</h2><input><script>space.watch("item", () => {})</script>';
  for (const p of [bar, people, cursors, back]) { assert.equal(mistaken(p, p.code), false); assert.equal(mistaken(p, p.code.replace('<style>', '<style> i { color: red }')), false); assert.equal(mistaken(p, list), true); } assert.equal(mistaken(back, '<canvas></canvas><script>/* stars */</script>'), false); assert.equal(mistaken(bar, people.code), true); assert.equal(mistaken(people, bar.code.replaceAll('space.people(', '')), true); assert.equal(mistaken({ dock: null, code: bar.code }, list), false, 'any other tool may become anything');
  assert.equal(nameFor('<h2>Our <b>x</b></h2>', 'A shopping list we can all tick off', []), 'Shopping list we can'); assert.equal(nameFor('<h1> Party </h1>', 'x', ['party', 'Party 2']), 'Party 3'); assert.equal(nameFor('', 'please make me a timer!', []), 'Timer'); assert.equal(nameFor('', '???', []), 'New piece');
});
await check('every language counts: a tool is known by its name, a question by its mark, and a new tool is named after what was asked for', () => {
  for (const [text, name] of [['Mach die Übersicht größer', 'Übersicht'], ['Ändere „Übersicht“.', 'Übersicht'], ['タイマーを赤くして', 'タイマー'], ['把购物清单变大', '购物清单'], ['Сделай Список шире', 'список'], ['the c++ list', 'C++ list'], ['make (Score) red', 'score']]) assert(speaksOf(text, name), `${name} in “${text}”`);
  for (const [text, name] of [['Übersichten', 'Übersicht'], ['the scoreboard', 'Score'], ['my übertimer', 'Timer'], ['anything', ' '], ['a.b', 'axb']]) assert(!speaksOf(text, name), `${name} not in “${text}”`);
  for (const q of ['What is this?', 'これは何？', 'ما هذا؟']) assert(isQuestion(q), q); assert(!isQuestion('Can you make it red?')); assert.deepEqual(['überblick über die Woche', 'タイマー', 'please make me an été planner!', '¡Haz un reloj!'].map((t) => nameFor('', t, [])), ['Überblick über die Woche', 'タイマー', 'Été planner', 'Haz un reloj']);
});
await check('a tool grew out of another when a good part of its lines is still there, whatever it is called', () => { const old = '<h2>Shopping list</h2>\n<ul id="list"></ul>\n<script>\n  space.watch("item", draw);\n  function draw(items) {}\n</script>'; assert(grewFrom(old, old.replace('Shopping list', 'Groceries'))); assert(grewFrom(old, `<style>b { color: red }</style>\n${old}`)); assert(!grewFrom(old, '<h2>Timer</h2>\n<script>\n  setInterval(tick, 1000);\n</script>')); assert(!grewFrom('', 'x')); });
await check('a request that names nothing goes with the tools it may be about, then with the room around them, and not with everything', () => {
  const p = (id, size, dock) => ({ id, name: id.toUpperCase(), code: id.repeat(size), w: 1, h: 1, dock }), of = (pieces, o) => [...brief({ text: 'Add a due date to the cards', pieces, kinds: [], people: [], ...o }).shown].join('');
  assert.equal(of([p('b', 4500, 'back'), p('o', 1600, 'over'), p('i', 6200, 'bottom'), p('t', 8400)]), 'tob'); assert.equal(of([p('b', 4500, 'back'), p('x', 12_000), p('y', 9000), p('z', 11_000)]), 'yb'); assert.equal(of([p('b', 4500, 'back'), p('x', 12_000), p('y', 9000), p('z', 11_000)], { budget: 200_000 }), 'yzxb');
  const card = { ...p('x', 12_000), code: '<div class=card>' + 'x'.repeat(12_000) }; assert.equal(of([p('b', 3000, 'back'), card, p('y', 9000)]), 'xb', 'it is about cards');
  const y = p('y', 9000), all = [p('b', 3000, 'back'), card, y]; assert.equal(of(all, { recent: y }), 'yb', 'what was made just now goes first'); assert.equal(of(all, { recent: y, text: 'Like X' }), 'xy', 'and along with one that is named'); assert.match(brief({ text: 'Bigger', pieces: all, kinds: [], people: [], recent: y }).messages[0].content, /- Y \(1x1\), made or changed for this person just now, so they may mean this one\n/); assert.equal(of([p('x', 37_000), p('b', 4500, 'back')]), 'b'); assert.equal(of([p('x', 7000), p('b', 4500, 'back')], { budget: 8000 }), 'x');
});
await check('a new tool that writes something else than what is there, or has no id where it needs one, is found out while it is tried', () => {
  const rows = [{ id: 'task:1', done: false }, { id: 'task:2', done: true }], of = (...writes) => drift(writes, (kind) => (kind === 'task' ? rows : []), () => ['Board']);
  assert.deepEqual(of({ 'task:1': { done: true } }, { 'plan:undefinedness': { n: 1 } }, { 'word:null and void': { n: 1 } }, { 'task:3': { $gone: true } }), []); assert.deepEqual(of({ 'task:1': { done: 'yes' } }, { 'task:2': { done: 'no' } }).length, 1); assert.match(of({ 'task:1': { done: 'yes' } })[0], /^It writes task\.done as text .*Board uses/);
  for (const id of ['undefined', 'null', 'task:undefined', 'task:null', 'task:NaN', 'task:[object Object]', 'undefined:k3j9x2ab']) { const all = of({ [id]: { done: true } }, { [id]: { done: false } }); assert.equal(all.length, 1, id); assert(all[0].startsWith(`It calls space.set with the id “${id}”: at that moment it has none.`), all[0]); } assert.match(of({ undefined: { $gone: true } })[0], /^It calls space\.remove with/);
});
await check('what was said before goes along, but only as much as leaves room for the rest: the last of it', () => {
  const said = (n, more = {}) => ({ by: 'Ana', text: `request ${n} ` + 'x'.repeat(900), says: 'answer '.repeat(200), made: [], talk: false, agent: null, failed: false, ...more }), of = (before, o) => /SAID BEFORE [^\n]*\n([\s\S]*?)\n\nTHE REQUEST/.exec(brief({ text: 'x', pieces: [], kinds: [], people: [], before, ...o }).messages[0].content)?.[1] ?? null;
  assert.equal(of([]), null); const all = of([1, 2, 3, 4, 5, 6].map((n) => said(n))); assert(all.length <= 2400, `${all.length}`); assert.match(all, /^Ana: request 4 /); assert.match(all, /\nAna: request 6 [^\n]*…\nYou: answer [^\n]*…$/); assert(of([said(1), said(2)], { budget: 9000 }).startsWith('Ana: request 2 '), 'a small model gets less');
  assert.equal(of([said(1, { text: 'One\nmore', says: 'Yes.\n\nIt is.', made: [{ name: 'List', new: true }, { name: 'Clock', new: true, gone: true }] }), said(2, { agent: 'Rosa', text: 'look', says: 'Three.' })]), 'Ana: One more\nYou made List and Clock (no longer here). Yes. It is.\nAna to Rosa, an agent: look\nRosa: Three.');
});
await check('a tool that this model cannot see whole is not sent to it half', () => {
  const big = { id: 'a', name: 'Studio', code: 'x'.repeat(30_000), w: 1, h: 1 }, other = { id: 'b', name: 'Notes', code: 'y'.repeat(20_000), w: 1, h: 1 }, ask = (o) => brief({ text: 'As in Notes', pieces: [other, big], kinds: [], people: [], target: big, ...o }); assert.throws(() => ask({ budget: 20_000 }), /Studio is too large for this model.*Choose a larger model/); const all = ask({ budget: 60_000 }).messages[0].content; assert(all.includes(big.code) && all.includes(other.code)); const some = ask({ budget: 40_000 }).messages[0].content; assert(some.includes(big.code), 'the one it is about goes first'); assert(!some.includes(other.code));
});
await check('edits fit exactly one place, or are refused', () => { const code = 'a\n  b\nc\nb2\n'; assert.equal(edited(code, [{ old: '  b', now: '  B' }]), 'a\n  B\nc\nb2\n'); assert.equal(edited(code, [{ old: 'b\nc', now: 'x' }]), 'a\n  x\nb2\n'); assert.equal(edited('x\nx\n', [{ old: 'x', now: 'y' }]), null); assert.equal(edited(code, [{ old: 'zz', now: 'y' }]), null); assert.equal(edited(code, [{ old: 'a  \n b ', now: 'n' }]), 'n\nc\nb2\n');
  const a = readAnswer(`Done.\n${F}edit\n<!-- piece: Board -->\n<<<<<<< OLD\nred\n=======\nblue\n>>>>>>> NEW\n<<<<<<< OLD\nx\n=======\n>>>>>>> NEW\n${F}`); assert.deepEqual(a.edits.map(({ at, ...e }) => e), [{ name: 'Board', old: 'red', now: 'blue' }, { name: 'Board', old: 'x', now: '' }]); });
await check('a model that says it twice, or drafts first, is taken at its last word', () => { const h = (n, x) => `${F}html\n<!-- piece: ${n} -->\n${x}\n${F}\n`, a = readAnswer(`One.\n${h('A', '<p>draft')}Better:\n${h('B', '<p>b')}${h('a', '<p>final')}`); assert.deepEqual(a.pieces.map((p) => [p.name, p.code.trim()]), [['B', '<p>b'], ['a', '<p>final']]); assert.equal(readAnswer(`${F}html\n<p>x\n${F}\n`.repeat(2)).pieces.length, 1); const e = `${F}edit\n<!-- piece: A -->\n<<<<<<< OLD\n</style>\n=======\n</style>\n<i>\n>>>>>>> NEW\n${F}\n`; assert.equal(readAnswer(e + 'Notes.\n' + e).edits.length, 1); assert.equal(edited('<style></style>', [{ old: '</style>', now: '</style><i>' }, { old: '</style>', now: '</style><i>' }]), '<style></style><i>'); assert.equal(edited('a\nb\na', [{ old: 'a\nb', now: 'a' }]), 'a\na'); });
await check('the brief has the right code, and stays within its budget', () => { const pieces = [{ id: '_piece:1', name: 'Board', w: 1, h: 1, code: 'BOARD'.repeat(10) }, { id: '_piece:2', name: 'Big', w: 1, h: 1, code: 'x'.repeat(90000) }, { id: '_piece:3', name: 'Backdrop', dock: 'back', code: 'BACK' }], base = { pieces, kinds: [{ kind: 'task', count: 2, rows: [{ id: 'task:1', title: 'T'.repeat(500), $by: 'x' }] }], people: [{ name: 'Ana' }] };
  const a = brief({ ...base, text: 'make the board blue' }), c = a.messages[0].content; assert(c.includes('BOARDBOARD')); assert(!c.includes('BACK\n')); assert(c.length < 3000); assert(!c.includes('$by')); assert.match(c, /THE RECORDS \(today is 20\d\d-\d\d-\d\d\)\ntask \(the newest 1 of 2\):\n\{"id":"task:1"[^\n]* by x\n/); assert.match(a.system, /SMALL CHANGES/); const b = brief({ ...base, text: 'big one' }); assert(b.messages[0].content.length < 5000); assert(!b.shown.has('_piece:2')); return `guide is ${a.system.length} characters`; });
await check('of what a model was given only names and numbers stay when the page is closed: nothing of what is in the records, in the code, or was said before', () => {
  const rows = Array.from({ length: 6 }, (_, n) => ({ id: `cup:secret${n}`, title: `secret tea ${n}`, state: n % 2 ? 'secret' : 'secret too', $by: 'Secret Ana', $at: 1.766e12 })), tea = { id: 't', name: 'Tea', code: '<p>secret</p>\n<p>b</p>', w: 3, h: 2 };
  const { seen, messages, system } = brief({ text: 'How many cups in Tea?', pieces: [tea], kinds: [{ kind: 'cup', count: 9, rows, used: ['Tea'] }], people: [{ name: 'Secret Bo' }], target: tea, before: [{ by: 'Ana', text: 'a secret wish', says: 'a secret answer', made: [], talk: false, agent: null, failed: false }], look: { card: '#0f3358' } }); assert.match(messages[0].content, /secret tea 5[\s\S]*secret wish/); assert(seen.some((s) => s.what === 'said') && seen.some((s) => s.what === 'code'));
  const step = { do: 'read', name: 'Tea', text: messages[0].content, guide: system, at: 1, seen: [...seen, { what: 'something new', text: 'secret' }] }, [kept] = new Trail([step]).kept(); assert.doesNotMatch(JSON.stringify(kept), /secret/i); assert.deepEqual([kept.text, 'guide' in kept], ['', false]); assert.deepEqual(new Trail([kept]).kept(), [kept], 'and keeping it once more changes nothing'); assert(step.seen.some((s) => s.rows || s.code), 'the open page still has it');
  const of = (what) => kept.seen.find((s) => s.what === what); assert.deepEqual([of('words').text, of('canvas').tools, of('canvas').kinds, of('records').kinds , of('code'), of('said')], ['How many cups in Tea?', [['Tea', '3x2']], [['cup', 9]], [{ kind: 'cup', count: 9, n: 6 }], { what: 'code' }, { what: 'said' }]);
});
await check('a question gets as many records as fit, what it is about first, the newest of each', () => { const rows = (k, n, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: `${k}:${i}`, title: `${k} ${i} ` + 'x'.repeat(80), $by: 'Ana', $at: 1.766e12, ...extra })), kinds = [{ kind: 'note', count: 300, rows: rows('note', 300) }, { kind: 'task', count: 900, rows: rows('task', 600), used: ['Board'] }], of = (text, budget) => brief({ pieces: [{ id: '_piece:1', name: 'Board', w: 1, h: 1, code: 'x' }], kinds, people: [], text, budget }).messages[0].content; const a = of('What is on the board that is not done?', 200_000); assert.match(a, /task \(the newest \d+ of 900\)/); assert(a.includes('"task:599"')); assert(!a.includes('"task:0"')); assert(a.length > 50_000 && a.length < 63_000); assert(of('What is on the board that is not done?', 60_000).length < 23_000); assert(of('Make it blue', 200_000).length < 9000); assert(of('What is new?', 9000).length < 6000); assert.match(a, /by Ana, 2025-12-\d\d/); });
await check('a complaint shows the lines around the fault', () => { assert.match(complaint([{ text: 'x is not defined', line: 2 }], 'a\nb\nc'), /2: b/); });
await check('an answer can give the whole canvas another look, alone or beside a tool, and none of it is shown as words', () => {
  const look = '{ "scheme": "dark", "desk": "#0b2a4a", "card": "#0f3358", "accent": null, "nope": "#fff" }', a = readAnswer(`Blue now.\n${F}look\n${look}\n${F}`); assert.deepEqual([a.look, a.says, a.pieces.length], [{ scheme: 'dark', desk: '#0b2a4a', card: '#0f3358', accent: null }, 'Blue now.', 0]);
  const b = readAnswer(`Both.\n${F}json\n{ card: '#0f3358', ink: '#fff' }\n${F}\n${F}html\n<!-- piece: Clock -->\n<b>12</b>\n${F}`); assert.deepEqual([b.look, b.pieces.map((p) => p.name), b.says], [{ card: '#0f3358', ink: '#fff' }, ['Clock'], 'Both.']); assert.equal(readAnswer(`Here.\n${F}json\n{ "title": "a: \\"x\\"" }\n${F}`).look, null);
  assert.match(brief({ text: 'darker', pieces: [], kinds: [], people: [], look: { card: '#0f3358' } }).messages[0].content, /Its look: \{"card":"#0f3358"\}/);
});
await check('an example in an answer is not taken for a look, and one that says it is one always is', () => {
  const card = `For example:\n${F}json\n{ "id": "card:1", "title": "Hello", "card": "#ff0000" }\n${F}`, a = readAnswer(card); assert.equal(a.look, null); assert.match(a.says, /^For example:\n\{ "id": "card:1"/, 'and it can be read'); assert(!readAnswer(`${card}\n${F}html\n<!-- piece: Cards -->\n<b>x</b>\n${F}`).says.includes('card:1'), 'beside a tool it is left out');
  for (const json of ['{ "card": "#ff0000" }', '{ "card": "#f00", "ink": "#000", "size": 5 }', '{ "ink": "#f00", "card": "#fff", "title": "x" }', '{ "accent": "#f00", "muted": "#ccc", "parts": [1, 2] }']) assert.equal(readAnswer(`So:\n${F}json\n${json}\n${F}`).look, null, json);
  assert.deepEqual(readAnswer(`Red.\n${F}json\n{ "look": { "card": "#a00", "ink": "#fff" } }\n${F}`).look, { card: '#a00', ink: '#fff' }); assert.deepEqual(readAnswer(`The borders are red.\n${F}look\n{ "line": "#f00" }\n${F}`).look, { line: '#f00' });
});
await check('whatever a model forgets about a look, everybody can read what stands on it, by day and by night', () => {
  const far = (d, x, y) => contrast(colour(d[x]).slice(0, 3), colour(d[y]).slice(0, 3)), looks = [{ card: '#0f3358' }, { ink: '#19191d' }, { ink: '#ffffff' }, { card: '#fff3c4', accent: '#ffe066' }, { card: '#101010', ink: '#202020', muted: '#303030' }, { desk: '#000', card: '#111', accent: '#fff', 'on-accent': '#eee' }, { card: 'rgb(20, 30, 40)' }, { card: '#7a7a7a' }, { scheme: 'dark', card: '#ffffff' }, { muted: '#eeeeee' }];
  for (const look of looks) for (const was of [null, { ink: '#777777', scheme: 'light' }]) for (const dark of [true, false]) { const d = dressOf({ ...was, ...asLook(look) }, dark); assert(far(d, 'ink', 'card') >= 4.5 && far(d, 'ink', 'wash') >= 3.9 && far(d, 'muted', 'card') >= 3 && far(d, 'on-accent', 'accent') >= 3, JSON.stringify([look, was, dark, d])); }
  assert.deepEqual(asLook({ accent: '#0a66d0', line: null, nope: '#fff', card: 5 }), { accent: '#0a66d0', line: null }); assert.deepEqual([{ card: '#0f3358' }, { card: '#0f3358', scheme: 'light' }, { desk: '#fff', scheme: 'dark' }, { scheme: 'dark' }].map((l) => asLook(l).scheme), ['dark', 'dark', 'light', 'dark'], 'the fields and the bars to scroll with go with the ground'); assert.deepEqual([dressOf({ accent: '#0a66d0' }, false).accent, dressOf({ accent: '#0a66d0' }, false).ink, dressOf(null, true).ink], ['#0a66d0', '#171717', '#ededee'], 'and what can be read is left alone');
  const blue = dressOf(asLook({ card: '#0f3358' }), false); assert.deepEqual([blue.wash, blue.line], ['#1c3e61', '#335170'], 'the quiet parts of a blue card are blue'); assert.equal(dressOf(asLook({ card: '#0f3358', line: '#ff0000' }), false).line, '#ff0000');
});
await check('an answer can be the parts of a request, however a model writes a list; and whether somebody wants to see it think', async () => {
  const F = '\x60'.repeat(3), read = (text) => readAnswer(`Both at once.\n${F}parts\n${text}\n${F}`), two = [{ name: 'Shopping', what: 'give every item a price' }, { name: 'Tea timer', what: 'three minutes: then it rings' }];
  for (const text of ['Shopping: give every item a price\nTea timer: three minutes: then it rings', '- Shopping: give every item a price\n- Tea timer: three minutes: then it rings', '1. **Shopping**: give every item a price\n2. **Tea timer:** three minutes: then it rings', '"Shopping": give every item a price\n\nTea timer: three minutes:\n   then it rings']) { const r = read(text); assert.deepEqual(r.parts, two, text); assert.deepEqual([r.says, r.pieces, r.edits], ['Both at once.', [], []]); }
  assert.deepEqual(read('Shopping: give every item a price\nshopping: and show the total').parts, [{ name: 'Shopping', what: 'give every item a price and show the total' }], 'two for one tool would write over each other'); assert.deepEqual(read('Links: a list of links, the first of them\nhttps://example.org/a\nTea timer: rings').parts.map((p) => [p.name, p.what]), [['Links', 'a list of links, the first of them https://example.org/a'], ['Tea timer', 'rings']], 'an address is no part of its own'); assert.deepEqual(readAnswer(`Shopping: it has a price now.\n${F}html\n<!-- piece: Shopping -->\n<p>x</p>\n${F}`).parts, []);
  for (const is of [true, false]) assert.deepEqual([readAnswer(`So be it.\n${F}look\n{ "thinking": ${is} }\n${F}`)].map((r) => [r.thinking, r.look, r.says]), [[is, null, 'So be it.']]); assert.equal(readAnswer(`Blue.\n${F}look\n{ "card": "#0000ff" }\n${F}`).thinking, null);
});
await check('nothing in a look, or in the colour of a person, can reach for something elsewhere: that place would learn who is looking', async () => {
  const usual = dressOf({}, false), bad = ['image-set("https://e.example/x.png" 1x)', '-webkit-image-set("https://e.example/x.png" 1x)', 'url(//e.example/x)', 'u\\72l(//e.example/x)', 'cross-fade(url(//e.example/x), red)', 'src("https://e.example/f")', 'attr(title)', 'env(x)', 'element(#a)', 'image("https://e.example/x")', 'red/**/', '@import "x"']; for (const v of bad) for (const k of ['wash', 'line', 'shade', 'font', 'round', 'good']) assert.equal(dressOf({ [k]: v }, false)[k], usual[k], `${k}: ${v}`);
  for (const v of ['#fff', 'rgb(1 2 3 / .5)', 'oklch(70% .1 200)', 'color-mix(in srgb, var(--ink) 20%, #fff)', 'hsl(20deg 30% 40%)']) assert.equal(dressOf({ line: v }, false).line, v); assert.equal(dressOf({ font: '"Fira Sans", Georgia, serif' }, false).font, '"Fira Sans", Georgia, serif');
  const { hue } = await import('../src/core/who.mjs'); assert.deepEqual(['#2f7d3b', '#FFF', 'red', 'url(x)', '#12', '#2f7d3b;background:url(x)', 5, null, undefined].map(hue), ['#2f7d3b', '#FFF', null, null, null, null, null, null, null]);
});
await check('which addresses are close by: this computer, and what is on the same network', async () => {
  const { hereAt, isHere, isNear, isPlace } = await import('../src/core/near.mjs'), at = (u) => new URL(u).hostname, near = ['http://localhost/', 'http://x.localhost/', 'http://127.0.0.1/', 'http://0x7f.1/', 'http://2130706433/', 'http://[::1]/', 'http://0.0.0.0/', 'http://10.1.2.3/', 'http://172.16.0.1/', 'http://172.31.9.9/', 'http://192.168.1.1/', 'http://169.254.169.254/', 'http://100.64.0.1/', 'http://100.127.1.1/', 'http://[fe80::1]/', 'http://[fd00::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[::]/', 'http://[2002:7f00:1::]/', 'http://router/', 'http://nas.local/', 'http://printer.lan/', 'http://a.home.arpa/', 'http://localhost./'], far = ['https://example.com/', 'http://8.8.8.8/', 'http://172.32.0.1/', 'http://100.128.0.1/', 'http://11.0.0.1/', 'http://[2606:4700::1111]/', 'http://local.example.com/', 'http://127.example.com/', 'http://localhost.example.com/', 'http://10.example.com/'];
  assert.deepEqual(near.filter((u) => !isNear(at(u))), []); assert.deepEqual(far.filter((u) => isNear(at(u))), []); assert.deepEqual(near.filter((u) => isHere(at(u))), ['http://localhost/', 'http://x.localhost/', 'http://127.0.0.1/', 'http://0x7f.1/', 'http://2130706433/', 'http://[::1]/', 'http://localhost./']);
  assert.deepEqual([...near, ...far, 'http://localhost', 'nothing', '', null, 'http://bad:port:here', 'http://127.0.0.1.example.com:4747', 'https://localhost@example.com'].filter(hereAt), ['http://localhost/', 'http://x.localhost/', 'http://127.0.0.1/', 'http://0x7f.1/', 'http://2130706433/', 'http://[::1]/', 'http://localhost./', 'http://localhost']);
  assert.deepEqual(['http://bad:port:here', 'http://', 'http://a b', 'http://a/b', 'http://a?b', 'http://me@a', 'ftp://a', 'javascript:1', 'http://%', `http://${'a'.repeat(400)}`, null, 5, 'http://a', 'https://a.b:4747', 'http://[::1]:80'].filter(isPlace), ['http://a', 'https://a.b:4747', 'http://[::1]:80']);
});
await check('a theme can only set known colours, never break out of CSS', () => { const d = dressOf({ accent: 'red', card: 'x;}body{display:none', font: 'url(http://x)', nope: '1', scheme: 'dark' }, false); assert.equal(d.accent, 'red'); assert.equal(d.card, '#19191d'); assert(!('nope' in d)); assert(!d.font.includes('http')); });
await check('a Blueprint with a saved library opens on browsers without URL.parse or String.isWellFormed', async () => {
  const { readBlueprint } = await import('../src/canvas/handoff.mjs');
  const { Canvas } = await import('../src/canvas/canvas.mjs');
  const { sha256 } = await import('../src/core/crypto.mjs');
  const { b64, toBytes } = await import('../src/core/bytes.mjs');
  const url = 'https://cdn.jsdelivr.net/chart.js', text = 'window.title="🌍"', hash = b64(await sha256(toBytes(text)));
  const canvas = Object.assign(Object.create(Canvas.prototype), { renewed: (s) => s, space: { state: { get() {} } } });
  const native = URL.parse, check = String.prototype.isWellFormed;
  try {
    URL.parse = String.prototype.isWellFormed = undefined;
    const data = { name: 'Chart', base: null, code: `<script src="${url}"></script>`, libraries: [{ url, text, hash }] };
    const tool = await readBlueprint(canvas, data);
    assert.deepEqual(await canvas.forSharing({ saved: tool.code, libs: tool.libs, fetched: tool.texts }), tool.texts);
    await assert.rejects(readBlueprint(canvas, { ...data, code: '\ud800' }));
  } finally { URL.parse = native; String.prototype.isWellFormed = check; }
});
done();
