// The history and everything it promises, in Node, with nothing around it.
import assert from 'node:assert/strict'; import fs from 'node:fs';
import { b64, toBytes, unb64 } from '../src/core/bytes.mjs'; import * as C from '../src/core/crypto.mjs'; import plain, { agree } from '../src/core/crypto-plain.mjs'; import { sha256 } from '../src/core/crypto.mjs';
import { History } from '../src/core/history.mjs'; import { findLink, linkOf, newInvite, newSpace, proveInvite, readLink } from '../src/core/invite.mjs'; import { check, done } from './check.mjs'; import { Copy, person, same, show, sync, trio } from './copies.mjs'; import { begin, give, welcome } from './crowd.mjs'; import { Space } from '../src/core/space.mjs'; import { both, follow, news, noted } from '../src/core/notes.mjs';

await check('nearby peer replies agree with complete ancestry, including forks, merges, unsettled entries and bare refills', () => {
  const h = new History({});
  const compare = (heads) => {
    const known = new Set(heads), all = [...h.log.values()];
    for (const e of all.toReversed()) if (known.has(e.id)) for (const parent of e.after) known.add(parent);
    assert.deepEqual(h.missing(heads), all.filter((e) => !known.has(e.id)));
  };
  for (let i = 0; i < 340; i++) {
    const id = String(i), after = i === 0 ? [] : i === 3 ? ['1'] : i === 5 ? ['2', '4'] : [String(i - 1)];
    const e = { id, after, i, s: 'entry ' + i }; h.log.set(id, e);
    compare([...h.state.heads]); h.state.apply(e);
    for (const heads of [[], [id], ['1'], ['3', '2'], [id, id], [String(i - 1), 'unknown'], ['6', '0']]) compare(heads);
  }
  const reply = (heads, bare) => {
    const sent = []; Space.prototype.give.call({ history: h }, { send: (m) => sent.push(m) }, heads, bare);
    return sent;
  };
  assert.deepEqual(reply(h.heads, ['2']), [{ has: ['entry 2'], end: true }]);
  assert.deepEqual(reply(['338'], ['2', 'unknown']), [{ has: ['entry 2', 'entry 339'], end: true }]);
  assert.deepEqual(reply(['337'], ['2', '2', '339']), [{ has: ['entry 2', 'entry 339', 'entry 338'], end: true }], 'refills go first, but only once');
  h.log.get('7').s = 'x'.repeat(200_000);
  const all = [...h.log.values()].map((e) => e.s);
  assert.deepEqual(reply([]), [{ has: all.slice(0, 8) }, { has: all.slice(8), end: true }]);
});

/** A change made by hand, as somebody might who does not use this program: the signed part as it is given, and any content. */
const forge = async (h, seed, o, { v = Object(o).hasOwnProperty('v') ? o.v : {}, what = 'change', kid = h.kid, swap = null } = {}) => { const text = JSON.stringify({ v, x: 'salt' }), body = JSON.stringify(o === null || typeof o !== 'object' || Array.isArray(o) ? o : { p: b64(await sha256(toBytes(text))), ...o, v: undefined }); return `${await h.wrap(seed, what, body, kid)}.${b64(await C.seal(h.keys.get(kid), toBytes(swap ?? text)))}`; };

await check('one person’s notes, open in two tabs: each writes down what it has changed and nothing else, and what one gives up the other one gives up too', () => {
  const parts = ['grants', 'kept'], copy = structuredClone, tab = (x) => ({ mine: copy(x), then: copy(x) }); let kept = { cam: { x: 0 }, grants: { a: true, b: true }, kept: { bar: { draft: 'milk' } }, other: 'left alone' };
  const [one, two] = [tab(kept), tab(kept)], save = (t) => { const d = news(t.then, t.mine, parts); kept = noted(kept, copy(d)); t.then = copy(t.mine); follow(t.mine, t.then, kept, parts); t.then = copy(t.mine); return d; };
  delete one.mine.grants.a; one.mine.kept.bar = { draft: 'milk and bread' }; two.mine.grants.c = true; assert.deepEqual(save(one).parts, { grants: { a: null }, kept: { bar: { draft: 'milk and bread' } } }); save(two); assert.deepEqual(kept.grants, { b: true, c: true }, 'a permission that was taken back does not come back'); assert.deepEqual(two.mine.grants, { b: true, c: true }); assert.equal(two.mine.kept.bar.draft, 'milk and bread'); assert.equal(kept.other, 'left alone');
  two.mine.kept.bar = { draft: 'eggs' }; one.mine.kept.bar = { draft: 'salt' }; follow(one.mine, one.then, noted(kept, news(two.then, two.mine, parts)), parts); assert.equal(one.mine.kept.bar.draft, 'salt', 'what is being changed here is not taken away'); assert.deepEqual(noted(undefined, news(undefined, { cam: null, grants: { a: 1 } }, parts)), { grants: { a: 1 }, kept: {} });
  const ends = [news(kept, { ...kept, grants: { b: true } }, parts), news(kept, { ...kept, cam: { x: 9 }, kept: { bar: { draft: 'last' } } }, parts)], closed = noted(kept, both(both(null, ends[0]), ends[1])); assert.deepEqual([closed.cam, closed.grants, closed.kept], [{ x: 9 }, { b: true }, { bar: { draft: 'last' } }], 'a window with both tabs is closed: neither takes away what the other has laid aside');
});
await check('a signature holds in every copy or in none, however oddly it was made', async () => { // some of these hold in Chrome and Firefox and not in Safari, others only in the plain JavaScript; tiny/src/door.rs looks at the same ones
  const hex = (h) => new Uint8Array(Buffer.from(h, 'hex')), all = JSON.parse(fs.readFileSync(new URL('./signatures.json', import.meta.url), 'utf8')); let odd = 0;
  for (const { name, pub, sig, msg, ok } of all) { const [p, s, m] = [pub, sig, msg].map(hex); assert.equal(await C.verify(p, s, m), ok, name); assert.equal(C.regular(p, s) && (await plain.verify(p, s, m)), ok, `${name}, in plain JavaScript`); if (!ok) odd++; } assert(odd > 12);
  for (let i = 0; i < 40; i++) { const seed = C.random(32), pub = await C.publicKey(seed), m = C.random(i * 9), sig = await C.sign(seed, m), wrong = sig.slice(); wrong[i] ^= 1; for (const f of [C.verify, plain.verify]) { assert.equal(await f(pub, sig, m), true); assert.equal(await f(pub, wrong, m).catch(() => false), false); } }
});
await check('base64url keeps byte ranges and rejects malformed encodings on desktop too', () => {
  const file = fs.readFileSync(new URL('../dist/web/canvas.js', import.meta.url));
  for (const size of [0, 1, 2, 3, 32, 64, 262144]) {
    const view = file.subarray(7, 7 + size), text = b64(view);
    assert.equal(text, view.toString('base64url'));
    const bytes = unb64(text);
    assert.deepEqual(bytes, new Uint8Array(view));
    assert.equal(bytes.buffer.byteLength, size);
  }
  assert.deepEqual(unb64('+/8='), unb64('-_8'));
  for (const bad of ['A', 'a=b', '+?', 'a.0', 'ab\u0000c', 'a\u00e9', '01234']) assert.throws(() => unb64(bad));
});
await check('browser and plain-JavaScript cryptography agree', async () => {
  const seed = C.random(32), msg = toBytes('hello'), pub = await C.publicKey(seed);
  assert.equal(b64(pub), b64(await plain.publicKey(seed)));
  assert.equal(b64(await C.sign(seed, msg)), b64(await plain.sign(seed, msg)));
  assert(await C.verify(pub, await plain.sign(seed, msg), msg)); assert(await plain.verify(pub, await C.sign(seed, msg), msg));
  const key = C.random(32), iv = C.random(12), sealed = await plain.encrypt(key, iv, msg);
  assert.equal(b64(await C.open(key, new Uint8Array([...iv, ...sealed]))), b64(msg));
  assert.equal(b64(await C.sha256(msg)), b64(await plain.sha256(msg)));
});
await check('the shipped web app verifies and decrypts across native and portable implementations', async () => {
  const bytes = new Uint8Array(fs.readFileSync(new URL('../dist/web/canvas.js', import.meta.url)));
  const seed = C.random(32), pub = await C.publicKey(seed), key = C.random(32);
  const signature = await C.sign(seed, bytes), sealed = await C.seal(key, bytes);
  const recovered = await plain.decrypt(key, sealed.subarray(0, 12), sealed.subarray(12));
  assert.deepEqual(recovered, bytes); assert(await plain.verify(pub, signature, recovered));
  assert(await C.verify(pub, await plain.sign(seed, recovered), bytes));
  pub.fill(0); assert.deepEqual(await C.publicKey(seed), await plain.publicKey(seed));
  const iv = C.random(12), encrypted = await plain.encrypt(key, iv, recovered);
  assert.deepEqual(await C.open(key, Buffer.concat([iv, encrypted])), bytes);
  return `${bytes.length} bytes`;
});
await check('the desktop hybrid box requires the recipient, message context and intact bytes', async () => {
  const { keys, wrap, unwrap } = await import('../src/core/hybrid.mjs');
  const a = keys(), b = keys(), what = C.random(64), context = 'pair:canvas', packet = wrap(a.key, what, context);
  assert.deepEqual(unwrap(a.secret, packet, context), what);
  assert.notEqual(wrap(a.key, what, context).from, packet.from);
  assert.throws(() => unwrap(b.secret, packet, context));
  assert.throws(() => unwrap(a.secret, packet, 'pair:other'));
  assert.throws(() => wrap(a.key.slice(1), what, context));
  for (const field of ['from', 'box']) {
    const bytes = unb64(packet[field]); bytes[0] ^= 1;
    assert.throws(() => unwrap(a.secret, { ...packet, [field]: b64(bytes) }, context));
  }
});
await check('a box opens for the one it is for, and for nobody else', async () => {
  const [a, b] = [await person('a'), await person('b')], what = C.random(32), { from, boxes } = await C.box(what, { a: await C.boxKey(a.seed), b: await C.boxKey(b.seed), bad: 'nonsense', zero: b64(new Uint8Array(32)), one: b64(Uint8Array.from([1, ...Array(31).fill(0)])) }); assert.deepEqual(Object.keys(boxes), ['a', 'b']); // made-up keys get no box
  assert.equal(b64(await C.unbox(a.seed, from, boxes.a)), b64(what)); assert.equal(b64(await C.unbox(b.seed, from, boxes.b)), b64(what)); for (const [seed, f, x] of [[b.seed, from, boxes.a], [a.seed, from, boxes.b], [a.seed, a.pub, boxes.a], [a.seed, from, boxes.a.slice(0, -4) + 'AAAA'], [a.seed, 'x', 'y']]) assert.equal(await C.unbox(seed, f, x), null);
  const x = C.random(32), y = C.random(32); assert.equal(b64(agree(x, await C.publicKey(y))), b64(agree(y, await C.publicKey(x))));
});
await check('a link opens to the same canvas, inside a longer address too; half a link says so', async () => {
  const me = await person('Ana'), text = await newSpace(me, { name: 'Test' }), link = readLink(text); assert.deepEqual(readLink('http://x.y:1/#' + text), link); for (const t of [`Come in, Bo: ${text}.`, `(${text})`, `> http://x.y/#${text} <`, `Come to my canvas “a-b_c~d”.\n\n${text}\n`]) assert.deepEqual(readLink(t), link, 'in a message'); const other = await newSpace(me, {}); assert.deepEqual(readLink(`Come to my canvas “${other.split('~')[0]}”. Paste this whole message.\n\n${text}`), link, 'a link hidden in the name of the canvas leads nobody astray'); assert.equal(findLink('Come to my canvas, it is nice'), null); assert.throws(() => readLink('x' + text), /not a whole link/); assert.equal(link.hints.name, 'Test'); assert.equal(link.invite, null); for (const bad of ['nonsense', '', text.slice(0, 90), text.slice(5), null]) assert.throws(() => readLink(bad), /not a whole link/);
  const { seed } = await newInvite(), l = linkOf({ address: link.address, key: link.key, invite: seed }); assert(l.length < 140, `it is ${l.length} long`); assert.deepEqual(readLink(l).invite, seed); assert.equal(readLink(l.split('~')[0]).address, link.address); assert.deepEqual(readLink(l.split('~')[0] + '~broken').hints, {});
});
await check('a newcomer comes in with nobody online, by their own proof', async () => {
  const a = await Copy.start('Ana'), link = await a.invite(); await a.set({ 'task:1': { title: 'one' } }); const b = await Copy.open(await person('Bo'), link); await b.from(a); await b.join(); await b.set({ 'task:1': { done: true } });
  await a.from(b); assert.deepEqual(a.in, { Ana: 'admin', Bo: 'member' }); assert.equal(a.h.state.get('task:1').done, true); assert.equal(a.title(), 'one'); same(a, b);
});
await check('a member can invite others; a stranger with the key alone cannot come in or write', async () => {
  const a = await Copy.start('Ana'), bo = await a.welcome('Bo'), cy = await bo.welcome('Cy'); await a.from(bo); await a.from(cy); assert.deepEqual(a.in, { Ana: 'admin', Bo: 'member', Cy: 'member' });
  const eve = await person('Eve'), box = await C.boxKey(eve.seed), mine = await newInvite(), i = a.h.who.arrivals.find((e) => e.do === 'invite'), n = a.h.log.size, tries = [['set', { 'task:1': { title: 'x' } }], ['join', { name: 'Eve', box }], ['join', { name: 'Eve', box, via: i.id, proof: 'x' }], ['join', { name: 'Eve', box, via: i.id, proof: await proveInvite(a.h.address, mine.seed, eve) }], ['join', { name: 'Eve', box, via: 'nothing', proof: 'x' }], ['join', { name: 'Eve', box, door: a.h.door.pub }], ['invite', { p: mine.pub, box, role: 'member' }], ['turn', { kid: 'x', past: [], from: 'x', boxes: {}, out: [a.me.pub], cancel: [], role: { [eve.pub]: 'admin' } }], ['leave', {}]];
  for (const [what, v] of tries) assert.equal((await a.h.write(eve, what, v)).length, 0, what); assert.equal(a.h.log.size, n); assert.equal(Object.keys(a.in).length, 3);
  const used = a.h.who.arrivals.find((e) => e.do === 'join' && e.by === bo.me.pub); assert.equal((await a.h.write(eve, 'join', { name: 'Eve', box, via: used.v.via, proof: used.v.proof })).length, 0); // somebody else's proof is of no use
});
await check('a machine belongs to whoever made its link, and cannot change that later', async () => {
  const a = await Copy.start('Ana'), pc = await a.welcome('Home PC', 'member', 'machine'), bo = await a.welcome('Bo'), who = () => a.h.people.get(pc.me.pub), box = who().box;
  assert.equal(who().owner, a.me.pub); await a.h.write(pc.me, 'join', { name: 'PC', box, machine: true, kind: 'x', owner: bo.me.pub }); assert.equal(who().owner, a.me.pub); assert.equal(who().name, 'PC'); await a.h.write(bo.me, 'join', { name: 'Bo', box: a.h.people.get(bo.me.pub).box, machine: true }); assert.equal(a.h.people.get(bo.me.pub).machine, false); // an ordinary invite is not a machine's
  const second = await pc.welcome('PC 2', 'member', 'machine'); await a.from(second); assert.equal(a.h.people.get(second.me.pub).owner, a.me.pub); // one that a machine let in belongs to the same person
});
await check('all devices of a person go by one name, and whoever lost the first of them is still in the list', async () => {
  const { a } = await begin(), own = await welcome(a, 'Ana'), pass = (from, ...to) => Promise.all(to.map((s) => give(from, s))), [phone, pad] = [await welcome(own, 'Ana', { kind: 'device' }), await welcome(own, 'Old name', { kind: 'device' })], names = (s) => [own, phone, pad].map((x) => s.people.get(x.me.pub).name), as = async (s, name) => { s.me = { ...s.me, name }; await s.join(s.people.get(s.me.pub).called !== name); await pass(s, a, own, phone, pad); }, rows = (s) => s.everyone().map((p) => [p.name, p.device ? 'device' : p.role, p.pub]);
  await pass(own, a, phone, pad); for (const s of [a, own, phone, pad]) assert.deepEqual(names(s), ['Ana 2', 'Ana 2', 'Ana 2'], 'with the same number everywhere, and not by what a new device was called before'); await as(own, 'Zoe'); assert.deepEqual(names(phone), ['Zoe', 'Zoe', 'Zoe']); await as(phone, 'Yara'); await as(own, 'Zoe'); assert.deepEqual(names(pad), ['Zoe', 'Zoe', 'Zoe'], 'what was chosen last holds, also when it was said before'); await as(phone, 'Yara'); assert.deepEqual(names(a), ['Yara', 'Yara', 'Yara']);
  assert.deepEqual(rows(a).map(([n, r]) => [n, r]), [['Ana', 'admin'], ['Yara', 'member'], ['Yara', 'device'], ['Yara', 'device']]); await a.turn({ out: [own.me.pub] }, 'Took out a device'); await pass(a, phone, pad); for (const s of [a, phone, pad]) { assert.deepEqual(rows(s), [['Ana', 'admin', a.me.pub], ['Yara', 'member', phone.me.pub], ['Yara', 'device', pad.me.pub]]); assert.deepEqual([own, phone, pad].map((x) => s.takesPart(x.me.pub)), [false, true, true]); assert(s.isMe(phone.me.pub) === (s !== a)); } assert.equal(a.everyone()[2].owner, phone.me.pub);
  await a.turn({ out: [phone.me.pub] }, 'Took out another'); assert.deepEqual(rows(a), [['Ana', 'admin', a.me.pub], ['Yara', 'member', pad.me.pub]]);
});
await check('a member returning by a device link keeps the last name chosen on either device', async () => {
  const a = await Copy.start('Ana'), bo = await a.welcome('Bo'), phone = await bo.welcome('Phone', 'member', 'device');
  await phone.join('Bobby'); await a.from(phone);
  await a.h.turn(a.me, { out: [bo.me.pub] });
  const back = await Copy.open(bo.me, await a.invite('member', 'device'));
  await back.from(a); await back.join('Inherited');
  await sync(a, back, phone); same(a, back, phone);
  for (const c of [a, back, phone]) {
    const first = c.h.people.get(bo.me.pub);
    assert.equal(first.name, 'Bobby'); assert.equal(first.named.by, phone.me.pub);
    assert.equal(first.role, 'member'); assert.equal(first.device, false);
  }
  // The next time, the original device chose a name more recently than the phone.
  const [chosen] = await back.h.write(bo.me, 'join', { name: 'Bea', color: '#abc', box: back.h.people.get(bo.me.pub).box });
  await a.from(back); await a.h.turn(a.me, { out: [bo.me.pub] });
  const again = await Copy.open(bo.me, await a.invite('member', 'device'));
  await again.from(a); await again.join('Inherited');
  await sync(a, again, phone); same(a, again, phone);
  for (const c of [a, again, phone]) {
    const first = c.h.people.get(bo.me.pub);
    assert.equal(first.said, 'Inherited'); assert.equal(first.named.id, chosen.id);
    assert.equal(first.name, 'Bea'); assert.equal(c.h.people.get(phone.me.pub).color, '#abc');
  }
});
await check('naming one parent twice never hides a concurrent edit, in either arrival order', () => {
  const edit = (id, t, after) => ({ id, t, after, by: 'Ana', do: 'set', v: { 'task:1': { title: id } } });
  const start = edit('start', 1, []), left = edit('left', 2, ['start']), right = edit('right', 2, ['start']);
  const next = edit('next', 3, ['left', 'left']);
  for (const order of [[right, next], [next, right]]) {
    const h = new History({});
    for (const e of [start, left, ...order]) { h.log.set(e.id, e); h.state.apply(e); }
    assert.deepEqual(h.state.others('task:1', 'title').map((x) => x.v), ['right']);
  }
});
await check('identical HTML with two concurrent library versions is a choice, not an agreement', async () => {
  const a = await Copy.start('Ana'), b = await a.welcome('Bo'), id = '_piece:chart';
  const code = '<script src="https://cdn.jsdelivr.net/chart.js"></script>';
  const version = (pin) => ({ [id]: { code, libs: { 'https://cdn.jsdelivr.net/chart.js': pin } } });
  await a.set(version('one')); await b.set(version('two')); await sync(a, b);
  for (const copy of [a, b]) assert.equal(copy.h.state.others(id, 'code').length, 1);
  await a.set(version('one')); await b.set(version('one')); await sync(a, b);
  for (const copy of [a, b]) assert.equal(copy.h.state.others(id, 'code').length, 0);
});
await check('two people change one thing at once: both copies agree, and neither change is lost', async () => {
  const a = await Copy.start('Ana'), b = await a.welcome('Bo'); await a.set({ '_piece:1': { code: 'v1', x: 0 } }); await b.from(a);
  await a.set({ '_piece:1': { code: 'ana' } }); await b.set({ '_piece:1': { code: 'bo', x: 5 } }); await sync(a, b); same(a, b); const s = a.h.state, other = s.others('_piece:1', 'code'); assert.equal(other.length, 1); assert.deepEqual([s.get('_piece:1').code, other[0].v].sort(), ['ana', 'bo']); assert.equal(s.get('_piece:1').x, 5);
  await a.set({ '_piece:1': { code: 'blend' } }); assert.equal(a.h.state.others('_piece:1', 'code').length, 0);
  await b.from(a); await a.set({ '_piece:1': { x: 9 } }); await b.set({ '_piece:1': { x: 9 } }); await b.from(a); assert.equal(b.h.state.others('_piece:1', 'x').length, 0); // the same answer twice is not a disagreement
});
await check('every order of arrival ends in the same state', async () => {
  const a = await Copy.start('Ana'), b = await a.welcome('Bo');
  for (let i = 0; i < 24; i++) { await a.set({ ['t:' + (i % 5)]: { n: i, a: i } }); await b.set({ ['t:' + (i % 5)]: { n: -i, b: i }, ['t:' + (i % 7)]: { $gone: i % 3 === 0 } }); if (i % 6 === 5) await sync(a, b); if (i === 11) { await a.h.turn(a.me, {}); await sync(a, b); } }
  await sync(a, b); const want = show(a.h); assert.equal(show(b.h), want); const all = [...a.h.log.values()].map((e) => e.s);
  for (let k = 0; k < 12; k++) { const c = await a.again(), list = await c.h.read([...all].sort(() => Math.random() - 0.5)); for (const e of list) await c.h.take([e]); assert.equal(show(c.h), want); assert.equal(c.h.held.size, 0); }
});
await check('a change that is damaged, forged or malformed is refused and stops nothing', async () => {
  const a = await Copy.start('Ana'), { h, me: ana } = a, good = a.last.s, before = h.log.size, eve = await person('Eve'), at = { by: ana.pub, t: 2, after: h.heads, do: 'set' }, flip = (s, i) => s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1), take = async (...list) => { const n = h.refused.length; await h.take(await h.read(list)); return h.refused.length - n; };
  assert.equal(await take(flip(good, 20), flip(good, good.lastIndexOf('.') + 30), 'x', '', '{}', null, 42, 'A'.repeat(50), good.split('.').slice(0, 2).join('.') + '.', good + '.AAAA'), 10); // damaged in the signed part or in the content, emptied though it is no work, given an open part nobody signed
  assert.equal(await take(await forge(h, eve.seed, { ...at, v: { x: { y: 1 } } }), await forge(h, ana.seed, { ...at, v: { x: { y: 1 } } }, { what: 'say' }), await forge(h, ana.seed, { ...at, v: { x: { y: 1 } } }, { swap: JSON.stringify({ v: { x: { y: 2 } }, x: 'salt' }) })), 3); // someone else's signature; a live message posing as a change; other content than was signed
  const odd = [null, [], 5, { by: ana.pub }, { ...at, after: 'x' }, { ...at, v: null }, { ...at, v: { a: 1 } }, { ...at, v: [] }, { ...at, t: 9 }, { ...at, t: 1.5 }, { ...at, by: 7 }, { ...at, do: 'join', v: {} }, { ...at, do: 'turn', v: { kid: 'x' } }, { ...at, do: 'turn', v: { kid: 'x', past: [], from: 'x', boxes: {}, out: [], cancel: [], role: { a: 'king' } } }, { ...at, do: 'invite', v: { p: 'x', box: 'x', role: 'admin' } }, { ...at, do: 'erase', v: { ids: 5 } }, { ...at, after: [] , t: 1, do: 'join', v: { name: 'x', box: 'x', door: 'x' } }]; for (const o of odd) assert.equal(await take(await forge(h, ana.seed, o)), 1, JSON.stringify(o));
  assert.equal(await take(await forge(h, ana.seed, { ...at, after: [''] })), 1, 'an empty parent is malformed, not an entry to wait for');
  assert.equal(h.log.size, before); await a.set({ __proto__x: { ok: 1 }, constructor: { toString: 1 } }); await a.set(JSON.parse('{"__proto__":{"__proto__":{"evil":1}}}')); assert.equal({}.evil, undefined); assert.equal(h.log.size, before + 2);
  await h.write(ana, 'from-the-future', { any: 'thing' }); assert.equal(h.log.size, before + 3); const other = new History({ address: h.address, key: C.random(32), me: ana }); assert.equal((await other.read([good])).length, 0); assert.equal(other.locked.size, 1);
});
await check('a first live message waits for the history to finish opening', async () => {
  const { me, link } = await Copy.start('Ana'), h = new History({ ...link, me });
  const message = { by: me.pub, topic: 'here' };
  const wire = await h.wrap(me.seed, 'say', JSON.stringify(message));
  assert.deepEqual((await h.unwrap(wire, 'say')).o, message);
});
await check('a full change and its empty copy in one batch are saved and announced only once', async () => {
  const a = await Copy.start('Ana'), start = a.last.s;
  await a.set({ 'task:1': { title: 'whole' } });
  const full = a.last.s, bare = full.slice(0, full.lastIndexOf('.') + 1);
  for (const batch of [[full, bare], [bare, full]]) {
    const b = await Space.open({ link: a.link, me: a.me });
    try {
      await b.receive([start]);
      const saved = [], announced = [];
      b.store.add = async (list) => saved.push(...list.map((e) => e.s));
      b.on('change', (_, list) => announced.push(...list.map((e) => e.s)));
      await b.receive(batch);
      assert.deepEqual(saved, [full]); assert.deepEqual(announced, [full]);
      assert.equal(b.state.get('task:1').title, 'whole');
    } finally { await b.close(); }
  }
});
await check('erasing a new change or a refill saves only its final, empty form, once', async () => {
  const a = await Copy.start('Ana'), start = a.last.s;
  await a.set({ 'task:1': { title: 'gone' } });
  const full = a.last.s, id = a.last.id;
  await a.h.erase(a.me, [id]);
  const bare = a.h.log.get(id).s, erase = a.last.s;
  for (const before of [[start], [start, bare]]) {
    const b = await Space.open({ link: a.link, me: a.me });
    try {
      await b.receive(before);
      const saved = [];
      b.store.add = async (list) => saved.push(...list.map((e) => e.s));
      await b.receive([full, erase]);
      assert.equal(saved.length, 2); assert.deepEqual(new Set(saved), new Set([bare, erase]));
      assert.equal(b.state.get('task:1'), null); assert.equal(b.history.hollow.size, 0);
    } finally { await b.close(); }
  }
});
await check('the same change in a second envelope is still one change', async () => {
  const { h, me } = await Copy.start('Ana'), o = { by: me.pub, t: 2, after: h.heads, do: 'set', v: { a: { n: 1 } } }; await h.take(await h.read([await forge(h, me.seed, o)])); const n = h.log.size; assert.equal(n, 2); await h.take(await h.read([await forge(h, me.seed, o)])); assert.equal(h.log.size, n);
});
await check('looking back shows the past as it was; removing keeps the record for undo', async () => {
  const a = await Copy.start('Ana'); await a.set({ 't:1': { n: 1 } }); await a.set({ 't:1': { n: 2 } }); await a.set({ 't:1': { $gone: true } }); const { h } = a;
  assert.equal(h.state.get('t:1'), null); assert.equal(h.state.list('t').length, 0); assert.equal(h.past(2).get('t:1').n, 1); assert.equal(h.past(3).get('t:1').n, 2); await a.set({ 't:1': { $gone: false } }); assert.equal(h.state.get('t:1').n, 2);
});
await check('10,000 changes: written, opened again from disk, and sent to a newcomer', async () => {
  const a = await Copy.start('Ana'), link = await a.invite(); let t = performance.now(); for (let i = 0; i < 10000; i++) await a.set({ ['t:' + (i % 500)]: { title: 'Task ' + i, n: i } }); const wrote = performance.now() - t;
  const all = [...a.h.log.values()].map((e) => e.s); t = performance.now(); const b = await a.again(); await b.h.take(await b.h.read([...all].reverse(), true)); const loaded = performance.now() - t; t = performance.now(); const c = await Copy.open(await person('Cy'), link); await c.h.take(await c.h.read(all)); const checked = performance.now() - t;
  same(a, b, c); t = performance.now(); a.h.past(5000); const back = performance.now() - t; t = performance.now(); await a.h.turn(a.me, { cancel: [c.pass] }); return `write ${(wrote / 10000).toFixed(2)} ms each, open ${loaded.toFixed(0)} ms, newcomer checks all in ${checked.toFixed(0)} ms, look back ${back.toFixed(0)} ms, new lock ${(performance.now() - t).toFixed(0)} ms, ${(all.reduce((n, s) => n + s.length, 0) / 1e6).toFixed(1)} MB`;
}, 30_000);
await check('a removed record comes back when someone who knows it is gone writes to it again; one removed meanwhile by another stays removed', async () => {
  const { a } = await begin(), b = await welcome(a); await a.set({ 'task:1': { title: 'one', state: 'next' } }); await give(a, b); await a.set({ 'task:1': { $gone: true } }); assert.equal(a.state.get('task:1'), null);
  await b.set({ 'task:1': { title: 'two' } }); await give(a, b); await give(b, a); assert.equal(a.state.get('task:1'), null); assert.equal(b.state.get('task:1'), null);
  await a.set({ 'task:1': { state: 'done' } }); await give(a, b); for (const s of [a, b]) assert.deepEqual([s.state.get('task:1').title, s.state.get('task:1').state], ['two', 'done']); await a.undo(); assert.equal(a.state.get('task:1'), null); await a.close(); await b.close();
});
await check('two people with one name are told apart: the same on every copy, and for good', async () => {
  const { a } = await begin(), names = (s) => [...s.people.values()].map((p) => p.name), bo = await welcome(a, 'ana'), cy = await welcome(a, 'Ana'); await give(a, bo); for (const s of [a, bo, cy]) assert.deepEqual(names(s), ['Ana', 'ana 2', 'Ana 3']);
  const n = bo.history.log.size; await bo.join(); assert.equal(bo.history.log.size, n, 'the number is not a new name of theirs'); await a.turn({ out: [bo.me.pub] }); assert.deepEqual(names(a), ['Ana', 'ana 2', 'Ana 3']);
});
await check('someone who asks twice at once to come in comes in once', async () => { const { a } = await begin(), b = await Space.open({ link: await a.invite(), me: await person('Bo') }); await give(a, b); const n = b.history.log.size; await Promise.all([b.join(), b.join(), b.join()]); assert.equal(b.history.log.size, n + 1); b.me = { ...b.me, name: 'Bob' }; await Promise.all([b.join(), b.join()]); assert.equal(b.history.log.size, n + 2); await a.close(); await b.close(); });
await check('records that came into being together keep the order they were given in, on every copy', async () => {
  const { a } = await begin(), b = await welcome(a); await a.set(Object.fromEntries(['q', 'c', 'z', 'a', 'm', 'b'].map((x, n) => ['row:' + x, { n }]))); await a.set({ 'row:0': { n: 6 }, 'row:c': { n: 1, note: 'again' } }); await give(a, b); for (const s of [a, b]) assert.deepEqual(s.state.list('row').map((r) => r.n), [0, 1, 2, 3, 4, 5, 6]); await a.close(); await b.close();
});
await check('one kind is listed without going through everything else that was ever written', async () => {
  const { a } = await begin(); await a.set({ 'one:a': { n: 1 }, 'one:b': { n: 2 } }); for (let i = 0; i < 20; i++) await a.set(Object.fromEntries(Array.from({ length: 1000 }, (_, k) => [`row:${i}-${k}`, { n: k }]))); await a.set({ 'one:a': { $gone: true } }); const t = performance.now(); let n = 0; for (let i = 0; i < 5000; i++) n += a.state.list('one').length; const ms = performance.now() - t; assert.equal(n, 5000);
  assert.deepEqual([a.state.kinds().get('one'), a.state.kinds().get('row'), a.state.ever('one').length, a.state.list('none')], [1, 20_000, 2, []]); assert(ms < 400, `${ms.toFixed()} ms`); return `5000 times in ${ms.toFixed()} ms`;
});
done();
