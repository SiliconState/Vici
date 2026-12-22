// Random stories: people come, go, write and type into the same texts, take each other out, change roles and erase things while their copies are apart, some of them with
// programs that do not keep to the rules. However it went, once all have heard from each other, everyone who is in has the same canvas
// and can read it, and nobody else can read what is written after. `node test/hunt.mjs` tells forty of them; `node test/hunt.mjs 60`
// goes on for a minute from a new place, and prints the shortest story that breaks a promise.
import { check, done } from './check.mjs'; import { Copy, person, show } from './copies.mjs';
const secs = +(process.argv[2] ?? 0), first = +(process.argv[3] ?? (secs ? Math.floor(Math.random() * 1e6) : 1)), most = secs ? Infinity : 40;

/** One story. Throws an error that carries what happened. */
async function story(n) {
  let seed = n * 7919; const rnd = (k) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % k; }, pick = (a) => a[rnd(a.length)], log = [], steps = 10 + rnd(20);
  const role = (c) => c.h.people.get(c.me.pub)?.role ?? 'out', nm = (c) => c.me.name; let all = [], v = 0;
  try {
    const ana = await Copy.start('P0'); all = [ana];
    const add = async (host, r) => { const c = await Copy.open(await person('P' + all.length), await host.invite(r)); await c.from(host); await c.join(); all.push(c); log.push(`${nm(host)} (${role(host)}) lets ${nm(c)} in as ${r}`); };
    for (let i = 0; i < 2; i++) await add(ana, 'member'); for (const c of all) for (const d of all) if (c !== d) await c.from(d); log.push('all in step');
    for (let i = 0; i < steps; i++) {
      const c = pick(all), r = role(c), o = pick(all), other = o.me.pub, what = rnd(12);
      if (what < 3) {
        const id = 't:' + rnd(3), was = c.h.state.value(id, 'title'), text = typeof was === 'string' ? was : '', how = rnd(5), mine = [...c.h.log.values()].filter((e) => e.by === c.me.pub && e.v[id]?.title?.$text);
        if (how < 2) { await c.set({ [id]: { title: `v${v++}` } }); log.push(`${nm(c)} (${r}) writes ${id}`); }
        else if (how === 2 && mine.length) { await c.set({ [id]: { title: { $text: { undo: [pick(mine).id] } } } }); log.push(`${nm(c)} (${r}) takes back what they typed in ${id}`); }
        else { const at = rnd(text.length + 1), over = rnd(4), edit = c.h.state.text(id, 'title').edit(text.slice(0, at) + `<${v++}>` + text.slice(at + over)); if (edit) await c.set({ [id]: { title: { $text: edit } } }); log.push(`${nm(c)} (${r}) types in ${id}, at ${at}, over ${over}`); }
      }
      else if (what === 5 && all.length < 6 && r !== 'out') await add(c, pick(['member', 'guest'])); // also a guest, whose program lets them, though it does not count
      else if (what === 6 && r === 'admin') { await c.h.turn(c.me, { out: [other] }); log.push(`${nm(c)} takes out ${nm(o)}`); }
      else if (what === 7 && r === 'admin') { const to = pick(['admin', 'admin', 'member', 'guest']); await c.h.turn(c.me, { role: { [other]: to } }); log.push(`${nm(c)} makes ${nm(o)} ${to}`); }
      else if (what === 8 && r === 'admin') { const old = [...c.h.log.values()].filter((e) => e.do === 'set'); if (old.length) { await c.h.erase(c.me, [pick(old).id]); log.push(`${nm(c)} erases`); } }
      else if (what === 9) { await c.h.write(c.me, 'leave', {}); log.push(`${nm(c)} leaves`); }
      else { const d = pick(all); await c.from(d, true); log.push(`${nm(c)} hears from ${nm(d)}`); }
    }
    log.push('--- all hear all');
    for (let i = 0; i < 5; i++) {
      for (const c of all) for (const d of all) if (c !== d) await c.from(d, i === 0);
      for (const c of all) if (role(c) === 'admin' && c.h.loose()) { await c.h.turn(c.me, {}); log.push(`${nm(c)} changes the lock`); break; }
      for (const c of all) if (role(c) !== 'out' && !c.h.behind) { const g = await c.h.give(c.me); if (g.length) log.push(`${nm(c)} hands over a key`); }
    }
    for (const c of all) for (const d of all) if (c !== d) await c.from(d);
    const admin = all.find((c) => role(c) === 'admin' && !c.h.behind); if (!admin) return; // they all went
    const inside = all.filter((c) => (admin.h.people.get(c.me.pub)?.role ?? 'out') !== 'out'), open = new Set(admin.h.who.invites().map((i) => i.v.p));
    for (const c of inside) { if (c.h.held.size + c.h.locked.size) throw Error(`${nm(c)} (${role(c)}) cannot read something: ${c.h.locked.size} keys missing, ${c.h.held.size} waiting`); if (show(c.h) !== show(inside[0].h)) throw Error(`${nm(c)} and ${nm(inside[0])} do not have the same`); }
    const old = pick(inside), late = await old.again(); for (let i = 0; i < 3; i++) await late.from(old, true); if (show(late.h) !== show(old.h)) throw Error(`${nm(old)} starts again from what they have, in another order, and does not have the same`);
    if (admin.h.loose()) throw Error('someone still has a key who should not'); if (Object.keys(admin.h.lacking()).length) throw Error('someone still lacks a key');
    await admin.set({ 'secret:1': { title: 'S' } }); for (const c of all) if (c !== admin) await c.from(admin);
    for (const c of all) { const reads = !!c.h.state.get('secret:1'), may = inside.includes(c) || open.has(c.pass); if (reads !== may) throw Error(`${nm(c)} ${reads ? 'reads what is not for them' : 'cannot read what is for them'}; ${nm(admin)} is an admin`); }
  } catch (e) { throw Object.assign(e, { story: log }); }
}
let told = 0, best = null; const end = Date.now() + (secs || 40) * 1000;
await check(secs ? `random stories for ${secs} seconds, from number ${first}` : 'forty random stories of people who come and go: who is in reads everything, who is out nothing new', async () => {
  for (let n = first; told < most && Date.now() < end; n++, told++) try { await story(n); } catch (e) { if (!best || e.story.length < best.e.story.length) best = { n, e }; }
  if (best) throw Error(`number ${best.n}: ${best.e.stack.split('\n').slice(0, 3).join(' ')}\n  ${best.e.story.join('\n  ')}`); return `${told} stories`;
}, (secs || 40) * 1000 + 20_000);
done();
