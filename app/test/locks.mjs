// Who is in and who is out: taking someone out, cancelling links, roles, new keys, erasing. What has to hold is that every copy with
// the same changes agrees, whatever order they came in, and that whoever is out learns nothing new.
import assert from 'node:assert/strict';
import { firstLock, headOf, nextLock, orderCounts, parts } from '../src/core/door.mjs'; import { check, done } from './check.mjs'; import { Copy, person, same, show, sync, trio } from './copies.mjs';

await check('whoever is taken out sees nothing new, also with the old link in another browser; the others carry on', async () => {
  const { ana, bo, cy, link } = await trio(); await ana.set({ 'task:1': { title: 'before' } }); await sync(ana, bo, cy); await ana.h.turn(ana.me, { out: [bo.me.pub] }, 'Took out Bo'); await ana.set({ 'task:1': { title: 'secret' } });
  await cy.from(ana); await bo.from(ana); same(ana, cy); assert.equal(cy.title(), 'secret'); assert.equal(bo.title(), 'before'); assert.deepEqual(ana.in, { Ana: 'admin', Bo: 'out', Cy: 'member' }); assert.equal(bo.h.people.get(bo.me.pub).role, 'out'); // and is told so
  await cy.set({ 'task:2': { title: 'from Cy' } }); await ana.from(cy); await bo.from(cy); assert.equal(bo.h.state.get('task:2'), null); assert.equal(ana.title('task:2'), 'from Cy');
  const again = await Copy.open(await person('Bo, once more'), link); await again.from(ana); assert.equal(again.title(), 'before'); await again.join(); await ana.from(again); await cy.from(again); assert.equal(Object.keys(ana.in).length, 3); same(ana, cy);
});
await check('what someone who was taken out goes on writing does not count, whenever they say it was', async () => {
  const { ana, bo, cy } = await trio(), old = await Copy.open(bo.me, bo.link); await old.from(bo); await ana.h.turn(ana.me, { out: [bo.me.pub] }); await bo.from(ana);
  await bo.set({ 'task:1': { title: 'after' } }); await old.set({ 'task:2': { title: 'as if before' } }); const alt = await old.invite(); const eve = await Copy.open(await person('Eve'), alt); await eve.from(old); await eve.join(); await eve.set({ 'task:3': { title: 'by a friend' } });
  for (const c of [ana, cy]) { await c.from(bo); await c.from(old); await c.from(eve); await c.from(ana); } same(ana, cy); assert.deepEqual([1, 2, 3].map((i) => ana.title('task:' + i)), [undefined, undefined, undefined]); assert.equal(ana.in.Eve, undefined);
  await cy.set({ 'task:4': { title: 'goes on' } }); await ana.from(cy); assert.equal(ana.title('task:4'), 'goes on');
});
await check('work that had arrived before someone was taken out stays, on every copy, in whatever order it comes', async () => {
  const { ana, bo, cy } = await trio(); await bo.set({ 'task:1': { title: 'good work' } }); await ana.from(bo); await ana.h.turn(ana.me, { out: [bo.me.pub] }); await bo.set({ 'task:1': { title: 'too late' } }); await cy.from(bo); assert.equal(cy.title(), 'too late'); await cy.set({ 'task:2': { title: 'after his' } }); // Cy does not know yet
  await cy.from(ana); await ana.from(cy); same(ana, cy); assert.equal(ana.title(), 'good work'); assert.equal(ana.title('task:2'), 'after his');
  for (let i = 0; i < 6; i++) { const di = await Copy.open(cy.me, cy.link); await di.from(cy, true); same(di, ana); }
});
await check('a cancelled link lets nobody in; one that was not cancelled still works after the lock was changed', async () => {
  const ana = await Copy.start('Ana'), a = await ana.invite(), b = await ana.invite(), at = (l) => ana.h.who.arrivals.find((e) => e.v.p === l); const pa = (await Copy.open(await person('x'), a)).pass, pb = (await Copy.open(await person('x'), b)).pass; assert(at(pa) && at(pb));
  await ana.h.turn(ana.me, { cancel: [pa] }); await ana.set({ 'task:1': { title: 'secret' } });
  const bo = await Copy.open(await person('Bo'), a), cy = await Copy.open(await person('Cy'), b); for (const c of [bo, cy]) { await c.from(ana); await c.join(); await ana.from(c); } assert.equal(bo.title(), undefined); assert.equal(cy.title(), 'secret'); assert.deepEqual(ana.in, { Ana: 'admin', Cy: 'member' });
  assert.deepEqual(ana.h.who.invites().map((i) => i.v.p), [pb]);
});
await check('a machine is given the new key like everyone else, and one that is taken out is not', async () => {
  const ana = await Copy.start('Ana'), pc = await Copy.open(await person('PC'), await ana.invite('member', 'machine')); await pc.from(ana); await pc.join(); await ana.from(pc); const p = ana.h.people.get(pc.me.pub); assert.equal(p.machine, true); assert.equal(p.owner, ana.me.pub);
  await pc.h.write(pc.me, 'join', { name: 'PC 2', box: p.box, machine: false, owner: 'x' }); await ana.from(pc); assert.equal(ana.h.people.get(pc.me.pub).owner, ana.me.pub); assert.equal(ana.h.people.get(pc.me.pub).name, 'PC 2');
  await ana.h.turn(ana.me, {}); await ana.set({ 'task:1': { title: 'one' } }); await pc.from(ana); assert.equal(pc.title(), 'one'); await ana.h.turn(ana.me, { out: [pc.me.pub] }); await ana.set({ 'task:1': { title: 'two' } }); await pc.from(ana); assert.equal(pc.title(), 'one');
});
await check('guests use the tools but cannot change them, viewers only look, and neither can let others in', async () => {
  const ana = await Copy.start('Ana'), gus = await Copy.open(await person('Gus'), await ana.invite('guest')), vi = await Copy.open(await person('Vi'), await ana.invite('viewer')); await ana.set({ '_piece:1': { code: 'v1' }, 'task:1': { title: 'one' } });
  for (const c of [gus, vi]) { await c.from(ana); await c.join(); assert.equal(c.title(), 'one'); } await gus.set({ 'task:1': { title: 'by Gus' } }); await gus.set({ '_piece:1': { code: 'mine' } }); await gus.set({ '_theme:main': { a: 1 }, 'task:9': { title: 'x' } }); await gus.set({ '_later:1': { a: 1 } }); await gus.set({ 'piece:queen': { at: 'd1' }, 'canvas:sky': { by: 'Gus' } }); await vi.set({ 'task:1': { title: 'by Vi' } });
  const eve = await Copy.open(await person('Eve'), await gus.invite()); await eve.from(gus); await eve.join(); await gus.h.turn(gus.me, { out: [ana.me.pub], role: { [gus.me.pub]: 'admin' } }); for (const c of [gus, vi, eve]) await ana.from(c);
  assert.equal(ana.title(), 'by Gus'); assert.equal(ana.h.state.get('_piece:1').code, 'v1'); assert.equal(ana.title('task:9'), undefined); assert.equal(ana.h.state.get('_later:1'), null, 'nor what a later version may keep there'); assert.equal(ana.h.state.get('piece:queen').at, 'd1', 'every other word is free'); assert.equal(ana.h.state.get('canvas:sky').by, 'Gus'); assert.deepEqual(ana.in, { Ana: 'admin', Gus: 'guest', Vi: 'viewer' });
  await ana.h.turn(ana.me, { role: { [gus.me.pub]: 'member', [vi.me.pub]: 'guest' } }); for (const c of [gus, vi]) await c.from(ana); await gus.set({ '_piece:1': { code: 'v2' } }); await vi.set({ 'task:1': { title: 'by Vi' } }); await sync(ana, gus, vi); assert.equal(ana.h.state.get('_piece:1').code, 'v2'); assert.equal(ana.title(), 'by Vi'); same(ana, gus, vi);
});
await check('two admins take each other out at the same moment: the one who has been admin longer stays, everywhere', async () => {
  const { ana, bo, cy } = await trio(); await ana.h.turn(ana.me, { role: { [bo.me.pub]: 'admin' } }); await sync(ana, bo, cy); await bo.h.turn(bo.me, { role: { [cy.me.pub]: 'admin' } }); await sync(ana, bo, cy); same(ana, bo, cy); assert.deepEqual(ana.in, { Ana: 'admin', Bo: 'admin', Cy: 'admin' });
  const zed = await Copy.open(await person('Zed'), await ana.invite()); await zed.from(ana); await zed.join(); await sync(ana, bo, cy, zed);
  await bo.h.turn(bo.me, { out: [cy.me.pub] }); await cy.h.turn(cy.me, { out: [bo.me.pub, zed.me.pub] }); await sync(ana, bo, zed); for (const c of [ana, bo, zed]) await c.from(cy); await sync(ana, bo, zed); same(ana, bo, zed); assert.deepEqual(ana.in, { Ana: 'admin', Bo: 'admin', Cy: 'out', Zed: 'member' });
});
await check('admins take out two people at the same moment: both are out, and one more turn gives a key that neither has', async () => {
  const { ana, bo, cy } = await trio(); await ana.h.turn(ana.me, { role: { [cy.me.pub]: 'admin' } }); const link = await ana.invite(), di = await Copy.open(await person('Di'), link), ed = await Copy.open(await person('Ed'), link); for (const c of [di, ed]) { await c.from(ana); await c.join(); await ana.from(c); } await sync(ana, bo, cy, di, ed);
  await ana.h.turn(ana.me, { out: [bo.me.pub] }); await cy.h.turn(cy.me, { out: [di.me.pub] }); await cy.set({ 'task:1': { title: 'said by Cy' } }); await sync(ana, cy, ed); assert.equal(ana.in.Bo, 'out'); assert.equal(ana.in.Di, 'out'); same(ana, cy, ed); assert(ana.h.loose() && cy.h.loose());
  await cy.h.turn(cy.me, {}); await cy.set({ 'task:1': { title: 'secret' } }); await sync(ana, cy, ed); assert(!ana.h.loose() && !cy.h.loose()); same(ana, cy, ed); assert.equal(ed.title(), 'secret'); for (const c of [bo, di]) { await c.from(ana); await c.from(cy); assert.notEqual(c.title(), 'secret'); }
  const fay = await Copy.open(await person('Fay'), await cy.invite()); await fay.from(cy); assert.equal(fay.title(), 'secret'); assert.equal(fay.h.log.size, cy.h.log.size); // a newcomer can read all of it, back to the beginning
});
await check('someone who comes in just as the lock is changed is handed the key by whoever is there', async () => {
  const ana = await Copy.start('Ana'), a = await ana.invite(), b = await ana.invite(), cy = await Copy.open(await person('Cy'), a), bo = await Copy.open(await person('Bo'), await ana.invite()); for (const c of [bo, cy]) await c.from(ana); await bo.join(); await ana.from(bo); const pb = (await Copy.open(await person('x'), b)).pass;
  await cy.join(); const late = await bo.invite(), di = await Copy.open(await person('Di'), late); await ana.h.turn(ana.me, { cancel: [pb] }); await ana.set({ 'task:1': { title: 'new' } }); await cy.from(ana); await di.from(bo); await di.from(ana); assert.equal(cy.title(), 'new'); /* her link was in it */ assert.equal(di.title(), undefined);
  await bo.from(ana); await bo.from(cy); assert.equal(Object.keys(bo.h.lacking()).length, 2); await bo.h.give(bo.me); assert.deepEqual(bo.h.lacking(), {}); await di.from(bo); assert.equal(di.title(), 'new'); await di.join(); await sync(ana, bo, cy, di); same(ana, bo, cy, di); assert.equal(ana.in.Di, 'member');
});
await check('coming in while somebody else is being taken out does not count, but an admin can still let that person in', async () => {
  const { ana, bo, cy, link } = await trio(), di = await Copy.open(await person('Di'), link); await di.from(ana); await di.join(); await ana.h.turn(ana.me, { out: [bo.me.pub] }); await sync(ana, cy, di); assert.equal(ana.in.Di, undefined); assert.equal(ana.h.who.waiting.get(di.me.pub).name, 'Di');
  await ana.h.turn(ana.me, { role: { [di.me.pub]: 'guest' } }); await ana.set({ 'task:1': { title: 'hello' } }); await sync(ana, cy, di); assert.equal(ana.in.Di, 'guest'); assert.equal(di.title(), 'hello'); same(ana, cy, di);
});
await check('someone who left is out by their own word, and can be let in again with a new link', async () => {
  const { ana, bo, cy } = await trio(); await bo.h.write(bo.me, 'leave', {}); await sync(ana, cy, bo); assert.equal(ana.in.Bo, 'out'); assert(ana.h.loose()); await ana.h.turn(ana.me, { cancel: [bo.pass] }); await ana.set({ 'task:1': { title: 'without Bo' } }); await sync(ana, cy); await bo.from(ana); assert.equal(bo.title(), undefined);
  const back = await Copy.open(bo.me, await ana.invite('guest')); await back.from(ana); assert.equal(back.title(), 'without Bo'); await back.join('Bo again'); await sync(ana, cy, back); same(ana, cy, back); assert.equal(ana.h.people.get(bo.me.pub).role, 'guest');
});
await check('the one who started it can be taken out too, for a laptop that was lost; its own turn at the same moment wins', async () => {
  const { ana, bo, cy } = await trio(); await ana.h.turn(ana.me, { role: { [bo.me.pub]: 'admin' } }); await sync(ana, bo, cy); const lost = await Copy.open(ana.me, ana.link); await lost.from(ana); await bo.h.turn(bo.me, { out: [ana.me.pub] }); await bo.set({ 'task:1': { title: 'without Ana' } }); await cy.from(bo); await ana.from(bo); same(bo, cy); assert.equal(ana.title(), undefined); assert.equal(cy.in.Ana, 'out');
  await lost.h.turn(ana.me, { out: [bo.me.pub] }); await cy.from(lost); await bo.from(lost); assert.equal(cy.in.Bo, 'out'); assert.equal(cy.in.Ana, 'admin'); // against a thief who knows what they do, only a new canvas helps
});
await check('erased content is gone from every copy, and the history can still be checked by a newcomer', async () => {
  const { ana, bo, cy } = await trio(), stale = await Copy.open(cy.me, cy.link); await bo.set({ 'note:1': { text: 'the secret salary' }, 'task:1': { title: 'keep me' } }); await ana.from(bo); await stale.from(bo); const e = [...ana.h.log.values()].at(-1), full = e.s; assert.equal(ana.h.state.get('note:1').text, 'the secret salary');
  await ana.set({ 'task:1': { title: 'keep me' }, 'note:1': { $gone: true } }); await ana.h.erase(ana.me, [e.id], 'Erased a note'); assert(ana.h.changed.includes(e)); assert.equal(parts(e.s).body, ''); await sync(ana, bo, cy, stale); for (const c of [ana, bo, cy, stale]) { const x = c.h.log.get(e.id); assert.equal(x.bare, true); assert.deepEqual(x.v, {}); assert.equal(parts(x.s).body, ''); assert.equal(c.title(), 'keep me'); } same(ana, bo, cy, stale);
  const di = await Copy.open(await person('Di'), await ana.invite()); await di.from(bo, true); await di.from(ana); assert.equal(di.title(), 'keep me'); same(di, ana); await di.h.take(await di.h.read([full])); assert.equal(di.h.log.get(e.id).bare, true); // someone who still has it cannot bring it back
  await bo.h.erase(bo.me, [[...bo.h.log.values()].at(-1).id]); await ana.from(bo); assert.equal(ana.title(), 'keep me'); // only admins can
});
await check('a change whose content was held back is made whole by the next copy that has it', async () => {
  const { ana, bo } = await trio(); await ana.set({ 'task:1': { title: 'whole' } }); const list = [...ana.h.log.values()].map((e) => e.s), cut = list.map((s, i) => (i === list.length - 1 ? `${parts(s).kid}.${parts(s).head}.` : s)); await bo.h.take(await bo.h.read(cut)); assert.equal(bo.title(), undefined); await bo.from(ana); assert.equal(bo.title(), 'whole'); same(ana, bo);
  const other = parts((await ana.set({ 'task:1': { title: 'other' } }), [...ana.h.log.values()].at(-1).s)), n = bo.h.refused.length; await bo.h.take(await bo.h.read([`${other.kid}.${other.head}.${parts(list.at(-1)).body}`])); assert.equal(bo.h.refused.length, n + 1); assert.equal(bo.title(), 'whole'); // nor can its content be swapped for another's
});

await check('a refill that arrives before its parent is kept, in either order', async () => {
  const a = await Copy.start('Ana'), parent = a.last.s;
  await a.set({ 'task:1': { title: 'whole' } });
  const full = a.last.s, { kid, head } = parts(full), bare = `${kid}.${head}.`;
  for (const order of [[bare, full], [full, bare]]) {
    const b = await a.again();
    for (const s of [...order, parent]) await b.h.take(await b.h.read([s]));
    assert.equal(b.title(), 'whole'); assert.equal(b.h.hollow.size, 0);
    assert.equal(b.h.held.size, 0); assert.equal(b.h.waiting.size, 0);
  }
});

// --- what a machine that can read nothing makes of it
await check('a sealed machine follows the cards to the newest door, whatever order they come in, and believes only admins', async () => {
  const { ana, bo, cy } = await trio(), began = ana.h.began, cards = () => [...ana.h.log.values()].map((e) => e.card?.card).filter(Boolean), follow = async (list, lock = firstLock(began.root, began.door)) => { for (const c of list) lock = (await nextLock(ana.h.address, lock, c)) ?? lock; return lock; };
  await ana.h.turn(ana.me, { role: { [bo.me.pub]: 'admin' } }); await sync(ana, bo, cy); await bo.h.turn(bo.me, { out: [cy.me.pub] }); await ana.from(bo); let lock = await follow(cards()); assert.equal(lock.door, ana.h.door.pub); assert.deepEqual(lock.admins, [ana.me.pub, bo.me.pub]);
  await cy.h.turn(cy.me, {}); const his = [...cy.h.log.values()].at(-1).card.card; assert.equal(await nextLock(ana.h.address, lock, his), null); for (const bad of [null, 5, {}, { ...cards()[0], door: his.door }, { ...cards().at(-1), n: 900 }, { ...cards().at(-1), admins: [cy.me.pub] }]) assert.equal(await nextLock(ana.h.address, lock, bad), null);
  await ana.h.turn(ana.me, { out: [bo.me.pub] }); await bo.h.turn(bo.me, { out: [ana.me.pub] }); const evil = [...bo.h.log.values()].at(-1).card.card, good = cards().at(-1); for (const order of [[evil, good], [good, evil]]) assert.equal((await follow(order, lock)).door, good.door); // whoever started it always wins
  assert.equal(await nextLock('x'.repeat(43), lock, good), null); // nor does a card of one canvas count in another
});
await check('an order to erase counts only from an admin, and only for this canvas', async () => {
  const { ana, bo } = await trio(), lock = firstLock(ana.h.began.root, ana.h.began.door); await ana.set({ 'note:1': { text: 'x' } }); const e = [...ana.h.log.values()].at(-1); await ana.h.erase(ana.me, [e.id]); const o = [...ana.h.log.values()].at(-1).card.erase; assert.deepEqual(o.heads, [await headOf(e.s)]); assert.equal(await orderCounts(ana.h.address, lock, o), true);
  assert.equal(await orderCounts('x'.repeat(43), lock, o), false); assert.equal(await orderCounts(ana.h.address, lock, { ...o, heads: ['A'.repeat(16)] }), false); await bo.from(ana); await bo.h.erase(bo.me, [e.id]); assert.equal(await orderCounts(ana.h.address, lock, [...bo.h.log.values()].at(-1).card.erase), false); assert.equal(await orderCounts(ana.h.address, lock, null), false);
});

// --- anything can happen in any order
await check('whatever people do while apart, all who are in end with the same canvas, and those who are out learn nothing new', async () => {
  let seed = +(process.env.SEED ?? Date.now() % 1e9), rounds = 0; const from = seed, rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; }, pick = (a) => a[rnd(a.length)], end = Date.now() + 9000;
  while (Date.now() < end) {
    const start = seed; try {
      const ana = await Copy.start('P0'), all = [ana]; let n = 0;
      const add = async (host, role) => { const l = await host.invite(role), c = await Copy.open(await person('P' + all.length), l); await c.from(host); await c.join(); all.push(c); };
      for (let i = 0; i < 4; i++) await add(ana, pick(['member', 'member', 'guest'])); for (const c of all) for (const d of all) if (c !== d) await c.from(d);
      for (let step = 0; step < 26; step++) {
        const c = pick(all), role = c.h.people.get(c.me.pub)?.role ?? 'out', other = pick(all).me.pub, what = rnd(12);
        if (what < 5) await c.set({ ['t:' + rnd(3)]: { title: `v${n++}`, ['f' + rnd(3)]: n } });
        else if (what === 5 && all.length < 9 && ['member', 'admin'].includes(role)) await add(c, pick(['member', 'guest']));
        else if (what === 6 && role === 'admin') await c.h.turn(c.me, { out: [other] });
        else if (what === 7 && role === 'admin') await c.h.turn(c.me, { role: { [other]: pick(['admin', 'admin', 'member', 'guest']) } });
        else if (what === 8 && role === 'admin') { const old = [...c.h.log.values()].filter((e) => e.do === 'set'); if (old.length) await c.h.erase(c.me, [pick(old).id]); }
        else if (what === 9) await c.h.write(c.me, 'leave', {});
        else await c.from(pick(all), true);
      }
      // everyone hears everything, and the admins put right what is loose
      for (let i = 0; i < 5; i++) { for (const c of all) for (const d of all) if (c !== d) await c.from(d, i === 0); for (const c of all) if (c.h.people.get(c.me.pub)?.role === 'admin' && c.h.loose()) { await c.h.turn(c.me, {}); break; } for (const c of all) if ((c.h.people.get(c.me.pub)?.role ?? 'out') !== 'out' && !c.h.behind) { await c.h.give(c.me); } }
      for (const c of all) for (const d of all) if (c !== d) await c.from(d);
      const admin = all.find((c) => c.h.people.get(c.me.pub)?.role === 'admin' && !c.h.behind), inside = admin ? all.filter((c) => (admin.h.people.get(c.me.pub)?.role ?? 'out') !== 'out') : []; if (inside.length > 1) { same(...inside); for (const c of inside) assert.equal(c.h.held.size + c.h.locked.size, 0, 'something could not be read'); }
      if (admin) { assert.equal(admin.h.loose(), false, 'still loose'); assert.deepEqual(admin.h.lacking(), {}); await admin.set({ 'secret:1': { title: 'for those who are in' } }); for (const c of all) if (c !== admin) await c.from(admin); const open = new Set(admin.h.who.invites().map((i) => i.v.p)); for (const c of all) assert.equal(c.h.state.get('secret:1')?.title, inside.includes(c) || open.has(c.pass) ? 'for those who are in' : undefined, 'the wrong people can read it'); }
      if (admin) { const late = await Copy.open(await person('Late'), await admin.invite()); await late.from(admin, true); assert.equal(show(late.h), show(admin.h)); assert.equal(late.h.log.size, admin.h.log.size); }
    } catch (e) { e.message = `SEED=${start}: ${e.message}`; throw e; } rounds++;
  }
  return `${rounds} histories, from SEED=${from}`;
}, 20_000);
done();
