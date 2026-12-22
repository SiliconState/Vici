// Who passes on what is said, in networks of all shapes: everybody who can be reached somehow hears everything, and nobody gets it for nothing.
import assert from 'node:assert/strict'; import { Mesh, reachOf } from '../src/core/mesh.mjs'; import { check, done } from './check.mjs';
const pick = (l) => l[Math.floor(Math.random() * l.length)];
/** A network: lines between people, and machines that some of them are connected to. */
function world({ people, lines, machines = [], bridges = [] }) {
  const all = new Map(people.map((sid) => [sid, { sid, at: new Set(), to: new Set(), of: null, bridge: bridges.includes(sid) }])); for (const [a, b] of lines) { all.get(a).to.add(b); all.get(b).to.add(a); } machines.forEach((m, i) => m.forEach((p) => all.get(p).at.add('m' + i)));
  const linksOf = (p) => [...[...all.get(p).to].map((q) => ({ peer: q })), ...machines.flatMap((m, i) => (m.includes(p) ? [{ machine: 'm' + i }] : []))];
  /** What `who` says goes to all their lines; everyone who hears it for the first time looks whether it is on them to pass it on. */
  const say = (who) => {
    const heard = new Map([[who, 0]]), queue = []; let sent = 0; const send = (from, l) => { const to = l.peer ? [l.peer] : machines[+l.machine.slice(1)].filter((x) => x !== from); for (const t of to) { sent++; queue.push([t, l.peer ? { peer: from } : l]); } };
    for (const l of linksOf(who)) send(who, l);
    while (queue.length) { const [p, from] = queue.shift(); heard.set(p, (heard.get(p) ?? 0) + 1); if (heard.get(p) > 1 || p === who) continue; const me = all.get(p), mesh = new Mesh(me, [...all].filter(([k]) => k !== p));
      for (const l of linksOf(p)) { if (l.peer ? l.peer === from.peer : l.machine === from.machine) continue; const on = me.bridge || (l.peer ? l.peer !== who && mesh.mine(all.get(who), all.get(l.peer)) : machines[+l.machine.slice(1)].some((b) => b !== p && b !== who && mesh.mine(all.get(who), all.get(b)))); if (on) send(p, l); } }
    return { heard, sent };
  };
  const parts = () => { const seen = new Map(); let n = 0; for (const p of people) if (!seen.has(p)) { const q = [p]; n++; while (q.length) { const x = q.pop(); if (seen.has(x)) continue; seen.set(x, n); for (const l of linksOf(x)) q.push(...(l.peer ? [l.peer] : machines[+l.machine.slice(1)])); } } return seen; };
  return { say, parts, all };
}
await check('everyone has a line to everyone: nothing is passed on', () => { const people = ['a', 'b', 'c', 'd', 'e'], lines = people.flatMap((a, i) => people.slice(i + 1).map((b) => [a, b])); const w = world({ people, lines }); for (const p of people) assert.equal(w.say(p).sent, 4); });
await check('two behind strict routers, three others: exactly one of them passes it on', () => { const people = ['a', 'b', 'c', 'd', 'e'], lines = people.flatMap((a, i) => people.slice(i + 1).map((b) => [a, b])).filter(([a, b]) => a + b !== 'be'); const w = world({ people, lines }), r = w.say('b'); assert.equal(r.heard.get('e'), 1); assert.equal(r.sent, 4); });
await check('somebody outside, connected to one person at home: the others at home hear them, by way of the machine there', () => { const w = world({ people: ['a', 'b', 'c', 'x'], lines: [['c', 'x']], machines: [['a', 'b', 'c']] }); let r = w.say('x'); assert.deepEqual([...r.heard].sort().map(([k]) => k), ['a', 'b', 'c', 'x']); r = w.say('a'); assert.equal(r.heard.get('x'), 1); });
await check('a machine at home with lines of its own passes on everything, and nobody does it as well', () => { const w = world({ people: ['a', 'b', 'c', 'm'], lines: [['m', 'a'], ['m', 'b'], ['a', 'c'], ['b', 'c'], ['m', 'c']], bridges: ['m'] }), r = w.say('a'); assert(r.heard.get('b')); assert.equal(r.sent, 2 + 2); });
await check('three thousand networks of any shape: whoever can be reached hears it', () => {
  let most = 0, extra = 0, total = 0; for (let t = 0; t < 3000; t++) {
    const n = 2 + Math.floor(Math.random() * 7), people = Array.from({ length: n }, (_, i) => String.fromCharCode(97 + i) + Math.floor(Math.random() * 9)), dense = Math.random(), lines = people.flatMap((a, i) => people.slice(i + 1).filter(() => Math.random() < dense).map((b) => [a, b]));
    const machines = Array.from({ length: Math.floor(Math.random() * 3) }, () => people.filter(() => Math.random() < 0.4)).filter((m) => m.length), bridges = people.filter(() => Math.random() < 0.15), w = world({ people, lines, machines, bridges }), parts = w.parts();
    for (const p of people) { const { heard } = w.say(p); for (const q of people) if (parts.get(q) === parts.get(p)) { assert(heard.has(q), JSON.stringify({ p, q, lines, machines, bridges })); if (q !== p) { total++; extra += heard.get(q) - 1; most = Math.max(most, heard.get(q)); } } else assert(!heard.has(q)); }
  } return `${((extra / total) * 100).toFixed(0)}% came twice`;
});
await check('nonsense about oneself is no trouble', () => { for (const d of [null, {}, { at: 5, to: {} }, { at: [1, null, 'x'.repeat(999)], to: [[]], of: 7 }, { of: 'nobody' }]) { const r = reachOf(d); assert(r.at instanceof Set); const m = new Mesh({ sid: 'me', ...reachOf({ to: ['b'] }) }, [['b', { sid: 'b', ...r }], ['c', { sid: 'c', ...reachOf({ of: 'c' }) }]]); assert.equal(m.near(m.me, m.all.get('b')), true); assert.equal(typeof m.mine(m.all.get('b'), m.all.get('c')), 'boolean'); } });
done();
