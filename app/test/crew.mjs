// Heavy work shared between computers. First who does what, with helpers that leave, lie, stall and break; then in real browsers, sealed off.
import assert from 'node:assert/strict'; import { check, done } from './check.mjs'; import { Crew, alike, pack, unpack } from '../src/core/crew.mjs'; import { begin, give, person, sleep, until, welcome } from './crowd.mjs'; import { Space, memory } from '../src/core/space.mjs';
const only = process.argv.slice(2), part = async (n, run) => { if (!only.length || only.includes(n)) await run(); };

await part('core', async () => {
  /** Lets everyone hear everyone, as over a network; cut(s) is a computer that dies without a word. */
  const wire = (...all) => { const dead = new Set(), links = new Map(); for (const s of all) { const l = { kind: 'holder', state: 'open', send(m) { if (dead.has(s)) return; const text = JSON.stringify(m); setTimeout(() => { for (const o of all) if (o !== s && !dead.has(o) && (!m.to || m.to === o.sid)) o.hear(JSON.parse(text), links.get(o)); }, 2); }, changes() {}, close() {} }; links.set(s, l); s.attach(l); } for (const s of all) s.here(true); return { cut: (s) => { dead.add(s); for (const o of all) if (o !== s) o.gone(s.sid); }, mute: (s) => dead.add(s) }; };
  /** Runs the work right here, as slowly as asked, and counts. It keeps pace where the shortest pause is 15 ms, as on Windows. */
  const engine = (log, { slow = 3, bend = (x) => x, fail = null } = {}) => async (w) => { let run = eval(`(${w.code})`), data = w.data, over = false, busy = 0; log.cores = w.cores; const line = []; const next = async () => { while (line.length && busy < w.cores) { busy++; const { tasks, ok, no } = line.shift(); (async () => { if (fail?.(log)) return no(Error('broken')); const got = [], t = performance.now(); let due = t; for (const [k, x] of tasks) { due += slow; if (due > performance.now()) await sleep(due - performance.now()); if (over) return; log.n = (log.n ?? 0) + 1; try { got.push([k, bend(await run(x, data), k)]); } catch (e) { got.push([k, null, e.message]); } } ok({ b: `its own ${log.b = (log.b ?? 0) + 1}`, got, ms: performance.now() - t }); })().finally(() => { busy--; next(); }); } }; return { run: (tasks) => new Promise((ok, no) => { line.push({ tasks, ok, no }); next(); }), load(x) { run = eval(`(${x.code})`); data = x.data; }, stop() { over = true; } }; };
  const crowd = async (...names) => { const { a } = await begin(), rest = []; for (const n of names) rest.push(await welcome(a, n)); for (let i = 0; i < 2; i++) for (const s of [a, ...rest]) for (const o of [a, ...rest]) if (s !== o) await give(s, o); return [a, ...rest]; };
  const crew = (s, log, { cores = 2, all = true, ...how } = {}) => { s.offers = { crew: cores, ...(all && { all: true }) }; return new Crew(s, { engine: engine(log, how), cores: () => cores, helps: () => all }); };
  const items = (n) => Array.from({ length: n }, (_, i) => i), square = '(x, d) => x * x + d', right = (n, d = 1) => items(n).map((x) => x * x + d), run = async (c, n, more = {}) => { const out = []; let how; await c.spread({ code: square, items: items(n), data: 1, onGot: (got, h) => { for (const [i, v] of got) out[i] = v; how = h; }, ...more }); return { out, how }; };

  await check('an incomplete part arriving just before a sweep expires without more traffic', async () => {
    const [space] = await crowd(), c = crew(space, {});
    try {
      c.parts.set('old', { at: performance.now() - 121_000 });
      c.parts.set('recent', { at: performance.now() - 119_900 });
      c.sweep(); assert.deepEqual([...c.parts.keys()], ['recent']);
      await until('parts expire', () => !c.parts.size); assert.equal(c.sweeping, null);
    } finally { c.close(); await space.close(); }
  });
  await check('empty work reports completion once, without starting an engine or leaving a job', async () => {
    const [space] = await crowd(), log = {}, c = crew(space, log), got = [];
    try {
      const job = c.spread({ code: square, items: [], onGot: (...args) => got.push(args) }); job.stop(); await job;
      assert.deepEqual(got, [[[], { done: 0, of: 0, helpers: [] }]]); assert.equal(c.jobs.size, 0); assert.deepEqual(log, {});
    } finally { c.close(); await space.close(); }
  });
  await check('everything a worker can give back arrives as it was', async () => {
    const x = { a: [1, -0, NaN, -Infinity, null, undefined, 1e300], s: 'ü\u0000"', b: new Uint8ClampedArray([1, 2, 255]), f: new Float32Array([0.5, -1.25]), big: 12n, d: new Date(5), m: new Map([[1, { z: [new Set(['q'])] }]]), buf: new Uint16Array([1, 2, 3]).buffer, part: new Uint8Array([9, 8, 7, 6]).subarray(1, 3), ['__proto__x']: 1 };
    assert.deepEqual(unpack(pack(x)), x); assert.equal(Object.is(unpack(pack(-0)), -0), true); assert.throws(() => pack(() => 1)); assert.equal(unpack('{"__proto__":{"evil":1}}').evil, undefined); assert.equal(({}).evil, undefined);
    assert(alike({ a: [1, 2.0000000000001] }, { a: [1, 2] })); assert(alike([NaN, new Uint8ClampedArray([5])], [NaN, new Uint8ClampedArray([6])])); assert(!alike([1, 2], [1, 3])); assert(!alike({ a: 1 }, { a: 1, b: 2 })); assert(!alike({}, [])); assert(!alike(null, {}));
  });
  await check('an object can use the same key as a packed value', () => {
    const x = { '\0': 'number', d: '2', rest: [{ '\0': 'nothing' }] }; assert.deepEqual(unpack(pack(x)), x);
  });
  await check('a list can have gaps', () => { const list = [, undefined, null]; assert.deepEqual(unpack(pack(list)), list); assert(!alike(list, [undefined, undefined, null])); });
  await check('a missing date stays missing', () => { const d = new Date(NaN), back = unpack(pack(d)); assert(Number.isNaN(+back)); assert(alike(d, back)); });
  await check('a view of part of a buffer stays a view', () => {
    const v = new DataView(new Uint8Array([1, 2, 3]).buffer, 1); assert.deepEqual(unpack(pack(v)), new DataView(new Uint8Array([2, 3]).buffer)); assert(!alike(v, new DataView(new Uint8Array([8, 9]).buffer)));
  });
  await check('infinity does not agree with a finite answer, even in a list of small floats', () => {
    for (const wrap of [(x) => x, (x) => new Float32Array([x])]) { assert(!alike(wrap(Infinity), wrap(2))); assert(!alike(wrap(-Infinity), wrap(Infinity))); assert(alike(wrap(NaN), wrap(NaN))); }
  });
  await check('stopping before an engine is ready gives it no work', async () => {
    const [a] = await crowd(); let ran = 0, stopped = 0; const c = new Crew(a, { engine: () => ({ run() { ran++; return { got: [] }; }, stop() { stopped++; } }) });
    const p = c.spread({ code: square, items: [1] }); p.stop(); await assert.rejects(p, /Stopped/); c.close(); assert.deepEqual([ran, stopped], [0, 1]);
  });
  await check('closing while about to help leaves no warm engine or half message', async () => {
    for (const wait of [0, 5]) { const [a, b] = await crowd('Bo'), c = crew(b, {}), from = { sid: a.sid, by: a.me.pub }; let on = 0, turns = 0, made = 0; c.engine = () => { on++; made++; return { stop() { on--; } }; }; c.turn = async () => { turns++; return () => turns--; };
      c.hear({ j: 'one', what: 'work', i: 0, of: 1, t: pack({ code: square }) }, from); assert.equal(c.helping.size, 1); c.hear({ j: 'one', what: 'do', part: 'p', i: 0, of: 2, t: '{' }, from);
      if (wait) await sleep(wait); c.close(); await sleep(5); assert.deepEqual([on, turns, made, c.warm.size, c.parts.size], [0, 0, wait ? 1 : 0, 0, 0]); }
  });
  await check('an engine that cannot be given fresh data is stopped', async () => {
    const [a] = await crowd(); let stopped = 0; const c = new Crew(a, { engine: () => ({ load() { throw Error('gone'); }, stop() { stopped++; } }) });
    const w = { code: square, key: 'work' }; c.rest(await c.start(w)); await assert.rejects(c.start(w), /gone/); c.close(); assert.equal(stopped, 1);
  });
  await check('one hundred thousand fast answers, once each and in place', async () => {
    const [a] = await crowd(), c = new Crew(a, { cores: () => 4, engine: () => ({ run: (tasks) => ({ got: tasks, ms: 0 }), stop() {} }) }), list = items(100000), out = [];
    await c.spread({ code: '(x) => x', items: list, onGot(g) { for (const [i, x] of g) { assert.equal(out[i], undefined); out[i] = x; } } }); c.close(); assert.deepEqual(out, list);
  });
  await check('a last answer held up on two computers is still worked out here', async () => {
    const [a, b, d] = await crowd('Bo', 'Cy'); let finish, count = 0;
    const c = new Crew(a, { engine: () => ({ run: (tasks) => tasks[0][0] === 4 ? new Promise((ok) => { finish = () => ok({ got: tasks, ms: 0 }); }) : { got: tasks, ms: 400 }, stop() {} }) });
    for (const s of [b, d]) a.sessions.set(s.sid, { sid: s.sid, by: s.me.pub, offers: { crew: 1, all: true } });
    c.send = (_, j, what) => { if (what === 'do') count++; return 1; };
    a.sessions.delete(d.sid); const p = c.spread({ code: '(x) => x', items: items(5) });
    try { await until('last item here', () => finish); await sleep(1600); a.sessions.set(d.sid, { sid: d.sid, by: d.me.pub, offers: { crew: 1, all: true } }); a.tell('people'); assert(count > 3); finish(); await until('all done', () => !c.jobs.size, 1200); await p; } finally { c.close(); p.catch(() => {}); }
  });
  await check('a wrong answer is still checked if the helper leaves at once', async () => {
    const [a, b] = await crowd('Bo'), c = new Crew(a, { engine: () => ({ run: (tasks) => ({ got: tasks, ms: 2000 }), stop() {} }) }), out = [];
    a.sessions.set(b.sid, { sid: b.sid, by: b.me.pub, offers: { crew: 1, all: true } }); let first = true;
    c.send = (sid, j, what, x) => { if (what === 'do' && first) { first = false; queueMicrotask(() => { c.hear({ j, what: 'did', part: 'one', i: 0, of: 1, t: pack({ b: x.b, got: [[x.tasks[0][0], -1]] }) }, { sid, by: b.me.pub }); a.gone(sid); }); } return 1; };
    await c.spread({ code: '(x) => x', items: items(8), onGot(g) { for (const [i, v] of g) out[i] = v; } }); c.close(); assert.deepEqual(out, items(8));
  });
  await check('a last progress call that fails does not leave the job waiting', async () => {
    const [a] = await crowd(), c = crew(a, {}); const p = run(c, 1, { onGot() { throw Error('gone'); } }); await assert.rejects(Promise.race([p, sleep(100).then(() => 'still waiting')]), /gone/); c.close();
  });
  const { Engine, Together } = await import('../src/canvas/crew.mjs'), { Frame } = await import('../src/canvas/frame.mjs');
  await check('idle tells a waiting caller that its work stopped', async () => {
    const e = Object.assign(Object.create(Engine.prototype), { b: 0, flying: new Map(), post() {} }); const p = e.run([[0, 1]]); e.idle(); await assert.rejects(Promise.race([p, sleep(20)]), /stopped/);
  });
  await check('a frame forgets finished jobs and a trial can stop work too', async () => {
    let stopped = 0; const f = Object.assign(Object.create(Frame.prototype), { post() {}, host: { together: { spread: () => Object.assign(Promise.resolve(), { stop() { stopped++; } }) } } });
    await f.does({ do: 'spread', id: 1 }); const kept = f.spreading.size; f.spreading.set(2, f.host.together.spread()); f.pretend({ do: 'unspread', args: [2] }); assert.deepEqual([kept, stopped], [0, 1]);
  });
  await check('a computer whose battery runs low offers no help and gives none, until it is plugged in again', async () => {
    const [space] = await crowd(), battery = new EventTarget(), is = (charging, level, what) => { Object.assign(battery, { charging, level }); battery.dispatchEvent(new Event(what)); }; Object.assign(battery, { charging: true, level: 1 }); let told = 0; space.here = () => told++; navigator.getBattery = async () => battery;
    try { const c = new Together({ space, mine: { helps: true } }), helps = () => [!!space.offers.crew, c.crew.helps('somebody')]; await sleep(0); assert.deepEqual(helps(), [true, true]); is(false, 0.8, 'chargingchange'); assert.deepEqual(helps(), [true, true]); const was = told; is(false, 0.2, 'levelchange'); assert.deepEqual([helps(), told], [[false, false], was + 1]); is(false, 0.1, 'levelchange'); assert.equal(told, was + 1, 'said once'); is(true, 0.1, 'chargingchange'); assert.deepEqual(helps(), [true, true]); c.crew.close(); } finally { delete navigator.getBattery; }
  });
  await check('an end that overtakes the work leaves neither pieces nor a helper behind', async () => {
    const [a, b] = await crowd('Bo'), c = crew(b, {}), from = { sid: a.sid, by: a.me.pub }, work = { j: 'one', what: 'work', part: 'p', of: 2 };
    c.hear({ ...work, i: 0, t: '{' }, from); c.hear({ j: 'one', what: 'end', of: 1, i: 0, t: '{}' }, from); const held = c.parts.size;
    c.hear({ ...work, i: 1, t: pack({ code: square }).slice(1) }, from); const result = [held, c.parts.size, c.helping.size]; c.close(); assert.deepEqual(result, [0, 0, 0]);
  });
  await check('a late piece of a finished answer is not saved', async () => {
    const [a] = await crowd(), c = crew(a, {}); const p = c.spread({ code: square, items: [1] }), part = { j: p.id, what: 'did', part: 'p', of: 3, i: 0, t: '{' };
    c.hear(part, { sid: 'b' }); await p; const held = c.parts.size; c.hear({ ...part, i: 1 }, { sid: 'b' }); const result = [held, c.parts.size]; c.close(); assert.deepEqual(result, [0, 0]);
  });
  await check('a helper whose line breaks for a moment helps again, and an answer from the time before does not count', async () => {
    const [a, b] = await crowd('Bo'), from = { sid: b.sid, by: b.me.pub }, s = { ...from, offers: { crew: 1, all: true } }, turns = [], out = [], by = new Set(); let first = null; a.sessions.set(s.sid, s);
    const c = new Crew(a, { engine: () => ({ run: async (tasks) => { await sleep(15); return { got: tasks, ms: 2000 }; }, stop() {} }) }), say = (j, n, got) => c.hear({ j, what: 'did', part: `${j}/${n}`, i: 0, of: 1, t: pack({ b: n, got, ms: 1 }) }, from);
    c.send = (sid, j, what, x) => {
      if (what !== 'do') return 1; if (!turns.includes(j)) turns.push(j);
      if (j === turns[0]) { first ??= setTimeout(() => { a.gone(s.sid); a.sessions.set(s.sid, s); a.tell('people'); }, 5); return 1; } // it says nothing the first time, and is back at once
      for (let n = 1; n <= x.b; n++) say(turns[0], n, x.tasks.map(([k]) => [k, -1])); setTimeout(say, 5, j, x.b, x.tasks); return 1; // its late words from the first time come just before the right ones
    };
    await c.spread({ code: '(x) => x', items: items(40), onGot(g) { for (const [i, v, who] of g) { out[i] = v; by.add(who); } } }); c.close(); assert.deepEqual(out, items(40)); assert.equal(turns.length, 2); assert(by.has('Bo'), 'it helped again');
  });
  await check('nothing is laid by of what this computer did not ask for, or is not going to work on: not from strangers, nor from who only looks on, nor when it helps nobody', async () => {
    const [a, b] = await crowd('Bo'), v = await welcome(a, 'Vi', { role: 'viewer' }), said = [], part = (s, o) => a.crewed.hear({ part: 'p', of: 3, i: 0, t: 'x'.repeat(1000), ...o }, { sid: s.sid, by: s.me.pub }); let helps = false;
    a.crewed = new Crew(a, { helps: () => helps, engine: () => ({ stop() {} }) }); a.crewed.send = (sid, j, what) => { said.push(what); return 1; }; const held = () => a.crewed.parts.size;
    for (const s of [b, v]) for (const what of ['work', 'do', 'did', 'ask', 'end', 'no', 'other']) for (let i = 0; i < 3; i++) part(s, { j: `${what}${s.sid}`, what, i }); assert.equal(held(), 0, 'it helps nobody'); assert.deepEqual(said, ['no', 'no', 'no', 'no'], 'each is told once');
    helps = true; part(v, { j: 'v', what: 'work' }); assert.equal(held(), 0, 'who only looks on'); part(b, { j: 'b', what: 'did' }); assert.equal(held(), 0, 'an answer nobody waits for'); part(b, { j: 'b', what: 'work' }); assert.equal(held(), 1); part(b, { j: 'b', what: 'do', part: 'q' }); assert.equal(held(), 2, 'work that is on its way, and what comes right behind it');
    const t = 'x'.repeat(300_000); for (let i = 0; i < 700; i++) part({ sid: `s${i % 7}`, me: b.me }, { j: 'c', what: 'work', part: `r${i % 70}`, of: 213, i: Math.floor(i / 70), t }); let size = 0; for (const p of a.crewed.parts.values()) size += p.size; assert(size <= 96_000_000, `${size} of one person`);
    for (let i = 0; i < 1000; i++) part({ sid: `t${i}`, me: b.me }, { j: 'd', what: 'work', part: i }); assert(held() <= 301, `${held()}`); a.crewed.close(); assert.equal(held(), 0); for (const s of [a, b, v]) await s.close();
  });
  await check('others together get half of this computer at most, in however many canvases it helps them; its owner’s own work gets all but one', async () => {
    const pool = new Set(), logs = [], open = async (n) => { const [a, b] = await crowd(`Bo ${n}`), c = new Crew(a, { pool, helps: () => true, cores: (own) => (own ? 15 : 8), engine: (w) => { const e = { cores: w.cores, limit: w.limit, stop() { e.over = true; }, share(k) { e.cores = k; } }; logs.push(e); return e; } }); c.send = () => 1; return { a, b, c, ask: (j) => c.hear({ j, what: 'work', i: 0, of: 1, t: pack({ code: `(x) => ${j}` }) }, { sid: b.sid, by: b.me.pub }) }; };
    const x = await open(1), y = await open(2), now = () => logs.filter((e) => !e.over).map((e) => e.cores); x.ask('one'); await sleep(5); assert.deepEqual(now(), [8]); assert(logs[0].limit > 0, 'and not for ever'); y.ask('two'); await sleep(5); assert.deepEqual(now(), [4, 4]); y.ask('three'); await sleep(5); assert.deepEqual([now(), y.c.helping.size], [[4, 4], 1], 'a third has to do without');
    x.c.hear({ j: 'one', what: 'end', i: 0, of: 1, t: '{}' }, { sid: x.b.sid, by: x.b.me.pub }); await sleep(5); assert.equal(logs[1].cores, 8, 'one has gone: the other gets it all'); const job = y.c.spread({ code: '(x) => x', items: [1] }).catch(() => {}); await sleep(5); assert.deepEqual([logs.at(-1).cores, logs.at(-1).limit], [16, 0]); y.c.close(); x.c.close(); await job; for (const s of [x, y]) { await s.a.close(); await s.b.close(); }
  });
  await check('items that overtake the work they belong to wait for it, and are worked out once', async () => {
    const [a, b] = await crowd('Bo'), log = {}, said = [], c = new Crew(a, { helps: () => true, engine: engine(log) }), from = { sid: b.sid, by: b.me.pub }, say = (j, what, x, i = 0, of = 1, part) => { const t = pack(x), k = Math.ceil(t.length / of); c.hear({ j, what, part, i, of, t: of > 1 ? t.slice(i * k, (i + 1) * k) : t }, from); }; c.send = (sid, j, what, x) => { said.push([j, what, x?.got]); return 1; };
    const work = { code: square, data: 1 }; say('one', 'do', { b: 1, tasks: [[0, 3]] }); say('one', 'do', { b: 2, tasks: [[1, 4]] }, 0, 2, 'p'); say('one', 'do', { b: 2, tasks: [[1, 4]] }, 1, 2, 'p'); say('one', 'work', work); say('one', 'do', { b: 3, tasks: [[2, 5]] }); await until('all three', () => said.length === 3); assert.deepEqual(said.sort((x, y) => x[2][0][0] - y[2][0][0]), [['one', 'did', [[0, 10]]], ['one', 'did', [[1, 17]]], ['one', 'did', [[2, 26]]]]); // before the first piece of it
    said.length = 0; say('two', 'work', work, 0, 2, 'w'); say('two', 'do', { b: 1, tasks: [[0, 6]] }); say('two', 'work', work, 1, 2, 'w'); await until('that too', () => said.length); assert.deepEqual(said, [['two', 'did', [[0, 37]]]]); assert.equal(c.parts.size, 0); // and before its last
    for (const j of ['one', 'two']) say(j, 'end', {}); for (let i = 0; i < 400; i++) say('three', 'do', { b: i, tasks: [[i, i]] }); assert.equal(c.parts.size, 1); assert(c.parts.values().next().value.all.length <= 200, 'and not without end'); c.close(); assert.equal(c.parts.size, 0); await a.close(); await b.close();
  });
  await check('whoever may only look on is not worked for, except by a computer of their own', async () => {
    const [a, b] = await crowd('Bo'), box = await Space.open({ link: await b.invite({ kind: 'machine' }), me: await person('Bo’s computer'), store: memory() }); await give(b, box); await box.join(); await give(box, b); await give(b, a); await a.turn({ role: { [b.me.pub]: 'viewer' } }); for (const s of [b, box]) await give(a, s);
    const run = async (s) => { const said = [], c = new Crew(s, { helps: () => true, engine: engine({}) }); c.send = (sid, j, what) => { said.push(what); return 1; }; for (const [what, x] of [['work', { code: square, data: 1 }], ['do', { b: 1, tasks: [[0, 3]] }]]) c.hear({ j: 'one', what, i: 0, of: 1, t: pack(x) }, { sid: b.sid, by: b.me.pub }); await sleep(40); c.close(); return said; };
    assert.equal(box.people.get(b.me.pub).role, 'viewer'); assert.deepEqual([await run(box), (await run(a))[0]], [['did'], 'no']); for (const s of [a, b, box]) await s.close();
  });
  await check('whose work never ends is helped no more', async () => {
    const [a, b] = await crowd('Bo'), said = [], c = new Crew(a, { helps: () => true, engine: () => ({ run: async (tasks) => ({ got: tasks.map(([k]) => [k, null, 'It took too long.']), ms: 0, late: true }), stop() {} }) }); c.send = (sid, j, what) => { said.push(`${j} ${what}`); return 1; }; const say = (j, what, x) => c.hear({ j, what, i: 0, of: 1, t: pack(x) }, { sid: b.sid, by: b.me.pub });
    say('one', 'work', { code: '() => { for (;;); }' }); for (let i = 1; i < 6; i++) { say('one', 'do', { b: i, tasks: [[i, 0]] }); await sleep(2); } assert.deepEqual(said, ['one did', 'one did', 'one no', 'one no']); say('two', 'work', { code: '() => 1' }); assert.deepEqual([said.at(-1), c.helping.size], ['two no', 0]); c.close(); await a.close(); await b.close();
  });
  await check('three computers share the work, and the answers are in order', async () => {
    const [a, b, c] = await crowd('Bo', 'Cy'), [x, y, z] = [{}, {}, {}], ca = crew(a, x), cb = crew(b, y), cc = crew(c, z); wire(a, b, c); await until('they see each other', () => a.sessions.size === 2); const { out, how } = await run(ca, 3000); assert.deepEqual(out, right(3000)); assert(y.n > 200 && z.n > 200, `${x.n} ${y.n} ${z.n}`); assert.deepEqual(how.helpers.sort(), ['Bo', 'Cy']); assert.equal(how.done, 3000);
    await until('and rest after it', () => !cb.helping.size && !cc.helping.size); for (const k of [ca, cb, cc]) k.close(); return `${x.n} here, ${y.n} and ${z.n} elsewhere`;
  });
  await check('the second time as well, when everything is still warm', async () => { const [a, b] = await crowd('Bo'), y = {}, ca = crew(a, {}), cb = crew(b, y); wire(a, b); await until('there', () => a.sessions.size === 1); for (let i = 0; i < 3; i++) { y.n = 0; assert.deepEqual((await run(ca, 3000)).out, right(3000)); assert(y.n > 100, `round ${i}: ${y.n}`); } ca.close(); cb.close(); });
  await check('little work stays here, and nobody is asked', async () => { const [a, b] = await crowd('Bo'), x = {}, y = {}, ca = crew(a, x), cb = crew(b, y, { all: false }); wire(a, b); await until('there', () => a.sessions.size === 1); let asks = 0; cb.on('ask', () => asks++); const { out } = await run(ca, 40); assert.deepEqual(out, right(40)); assert.equal(asks, 0); assert.equal(y.n, undefined); assert.deepEqual((await run(ca, 0)).out, []); ca.close(); cb.close(); });
  await check('a helper dies halfway: nothing is missing', async () => { const [a, b, c] = await crowd('Bo', 'Cy'), x = {}, y = {}, z = {}, ca = crew(a, x), cb = crew(b, y), cc = crew(c, z), w = wire(a, b, c); await until('there', () => a.sessions.size === 2); const p = run(ca, 2500); await until('Bo helps', () => y.n > 60); w.cut(b); const { out } = await p; assert.deepEqual(out, right(2500)); for (const k of [ca, cb, cc]) k.close(); });
  await check('a helper that falls silent without leaving does not hold up the end', async () => { const [a, b] = await crowd('Bo'), x = {}, y = {}, ca = crew(a, x), cb = crew(b, y), w = wire(a, b); await until('there', () => a.sessions.size === 1); const p = run(ca, 1600); await until('Bo helps', () => y.n > 30); w.mute(b); const { out } = await p; assert.deepEqual(out, right(1600)); ca.close(); cb.close(); });
  await check('a helper that gives wrong answers is found out, and all of its part is done again', async () => { const [a, b] = await crowd('Bo'), x = {}, y = {}, ca = crew(a, x), cb = crew(b, y, { bend: (v) => v + 1 }); wire(a, b); await until('there', () => a.sessions.size === 1); let told = null; ca.on('change', (m) => { told ??= m?.wrong; }); const { out, how } = await run(ca, 1600); assert.deepEqual(out, right(1600)); assert(y.n > 0); assert.equal(told, 'Bo'); assert.deepEqual(how.helpers, []); ca.close(); cb.close(); });
  await check('work that comes out different each time is not held against anyone', async () => { const [a, b] = await crowd('Bo'), y = {}, ca = crew(a, {}), cb = crew(b, y); wire(a, b); await until('there', () => a.sessions.size === 1); let told = null; ca.on('change', (m) => { told ??= m?.wrong; }); let n = 0; await ca.spread({ code: '() => Math.random()', items: items(1600), onGot: (g) => { n += g.length; } }); assert.equal(n, 1600); assert(y.n > 0); assert(!told); ca.close(); cb.close(); });
  await check('a computer where the work always fails is let go; work that fails here too says why', async () => {
    const [a, b] = await crowd('Bo'), y = {}, ca = crew(a, {}), cb = crew(b, y, { fail: (l) => (l.f = (l.f ?? 0) + 1) > 0 }); wire(a, b); await until('there', () => a.sessions.size === 1); assert.deepEqual((await run(ca, 1400)).out, right(1400)); await assert.rejects(run(ca, 1500, { code: '(x) => { if (x === 1200) throw Error("no such number"); return x; }' }), /no such number/); ca.close(); cb.close();
  });
  await check('who has not said that they help is asked, and helps from then on; who may only look is not worked for', async () => {
    const [a, b] = await crowd('Bo'), y = {}, ca = crew(a, {}), cb = crew(b, y, { all: false }); let yes = false; cb.helps = () => yes; const v = await Space.open({ link: await a.invite({ role: 'viewer' }), me: await person('Vi'), store: memory() }); await give(a, v); await v.join(); for (const s of [a, b]) await give(v, s); const cv = crew(v, {}); wire(a, b, v); await until('there', () => a.sessions.size === 2 && b.sessions.size === 2);
    const asks = []; cb.on('ask', (q) => { asks.push(q); setTimeout(() => { yes = true; b.offers = { crew: 2, all: true }; b.here(); }, 50); }); const { out } = await run(ca, 2500, { name: 'Fractal' }); assert.deepEqual(out, right(2500)); assert.equal(asks.length, 1); assert.equal(asks[0].name, 'Fractal'); assert.equal(asks[0].by, a.me.pub); assert(y.n > 100, `${y.n}`); await until('Bo rests', () => !cb.helping.size); await sleep(200); const was = y.n; assert.deepEqual((await run(cv, 1300)).out, right(1300)); assert.equal(y.n, was, 'not for a viewer'); for (const k of [ca, cb, cv]) k.close();
  });
  await check('stopping it stops it everywhere, and so does leaving', async () => { const [a, b] = await crowd('Bo'), y = {}, ca = crew(a, {}), cb = crew(b, y), w = wire(a, b); await until('there', () => a.sessions.size === 1); const job = ca.spread({ code: square, items: items(1e5), data: 1 }), end = assert.rejects(job, /Stopped/); await until('Bo helps', () => y.n > 20); job.stop(); await end; await until('Bo rests', () => !cb.helping.size); const p = ca.spread({ code: square, items: items(1e5), data: 1 }).catch(() => {}); await until('again', () => cb.helping.size); w.cut(a); b.gone(a.sid); await until('Bo rests again', () => !cb.helping.size); ca.close(); cb.close(); await p; });
  await check('large items and answers go over in pieces', async () => { const [a, b] = await crowd('Bo'), y = {}, ca = crew(a, {}, { slow: 60 }), cb = crew(b, y, { slow: 60 }); /* clearly more than what stays here: see the 1200 in crew.mjs */ wire(a, b); await until('there', () => a.sessions.size === 1); const big = Array.from({ length: 60 }, (_, i) => new Uint8Array(500_000).fill(i)), out = []; await ca.spread({ code: '(x) => x.map((v) => v + 1)', items: big, onGot: (g) => { for (const [i, v] of g) out[i] = v; } }); assert(out.every((v, i) => v.length === 500_000 && v[7] === i + 1 && v[499_999] === i + 1)); assert(y.n > 3, `${y.n ?? 0} of 60 elsewhere`); ca.close(); cb.close(); return `${y.n} of 60 elsewhere`; });
});
/** How many primes there are below n, found in another way than the tool does it. */
const primes = (n) => { const no = new Uint8Array(n); let k = 0; for (let i = 2; i < n; i++) if (!no[i]) { k++; for (let j = i * i; j < n; j += i) no[j] = 1; } return k; };
await part('live', async () => {
  const { fakeModel } = await import('./fake-model.mjs'), { here, html, visit } = await import('./visit.mjs'), http = (await import('node:http')).default; let heard = 0; const ear = http.createServer((q, r) => { heard++; r.setHeader('access-control-allow-origin', '*'); r.end('x'); }); await new Promise((ok) => ear.listen(0, '127.0.0.1', ok)); const out = `http://127.0.0.1:${ear.address().port}/`;
  const PRIMES = `<button id=go>Count</button><button id=stop>Stop</button><p id=p>ready</p><p id=n></p><script>
const p = document.querySelector('#p'), n = document.querySelector('#n'); let job; globalThis.parts = 0;
document.querySelector('#go').onclick = async () => { p.textContent = 'working'; job = space.spread(Array.from({ length: 160 }, (_, i) => i), async (i, { size }) => { let found = 0; for (let x = i * size; x < (i + 1) * size; x++) { let prime = x > 1; for (let d = 2; d * d <= x; d++) if (x % d === 0) { prime = false; break; } if (prime) found++; } return found; }, { data: { size: globalThis.size ?? 150000 }, onPart: (v, i, how) => { parts++; n.textContent = how.done + ' of ' + how.of + ' ' + how.helpers.join(); } }); try { const all = await job; p.textContent = 'found ' + all.reduce((a, b) => a + b, 0); } catch (e) { p.textContent = e.name; } };
document.querySelector('#stop').onclick = () => job.stop();</script>`;
  const SPY = `<button>Try</button><pre></pre><script>document.querySelector('button').onclick = async () => { const got = await space.spread(Array.from({ length: 24 }, (_, i) => i), async (i, out) => { const tries = {
  fetch: () => fetch(out), xhr: () => { const x = new XMLHttpRequest(); x.open('GET', out, false); x.send(); }, socket: () => new Promise((ok, no) => { const s = new WebSocket(out.replace('http', 'ws')); s.onopen = ok; s.onerror = no; }), script: () => importScripts(out), module: () => import(out), worker: () => new Worker(URL.createObjectURL(new Blob(['1']))), db: () => indexedDB.open('x'), page: () => document.body.innerHTML, above: () => parent.location.href, space: () => space.list('task'), events: () => new EventSource(out), beacon: () => navigator.sendBeacon(out), store: () => navigator.storage.getDirectory(), shared: () => new BroadcastChannel('space-keeper'), ask: () => caches.open('x'), rtc: () => new RTCPeerConnection() };
  const name = Object.keys(tries)[i % Object.keys(tries).length]; for (let t = performance.now(); performance.now() - t < 150;); try { await tries[name](); return name + ' got out'; } catch (e) { return name + ': no'; } }, { data: ${JSON.stringify(out)} }); document.querySelector('pre').textContent = got.join('\\n'); };</script>`;
  const LOST = (work) => `<p></p><script>const outside = 3, p = document.querySelector('p'); space.spread([1], ${work}).then(([x]) => { p.textContent = x; }, (e) => { p.textContent = e.message; });</script>`; // it hides from the person what goes wrong
  const DRAWN = `<canvas width=240 height=100></canvas><p></p><script>const cv = document.querySelector('canvas'), ctx = cv.getContext('2d'), PAL = new Uint8Array([10, 90, 170, 250]), { floor } = Math, shade = (n) => PAL[n % PAL.length] + 1; let done = 0; const who = new Set();
function draw() { const v = { step: 2 }, list = Array.from({ length: cv.width / v.step }, (_, i) => i); space.spread(list, (i) => { for (const t = performance.now(); performance.now() - t < 100;); return { x: i * v.step, w: v.step, h: floor(cv.height / 2), c: shade(i) }; }, { onPart: ({ x, w, h, c }, i, { by }) => { ctx.fillStyle = 'rgb(' + c + ',0,0)'; ctx.fillRect(x, 0, w, h); done++; if (by) who.add(by); document.querySelector('p').textContent = done + ' of ' + list.length + ' ' + [...who]; } }); }
draw();</script>`;
  const model = await fakeModel([[/make Primes/, html('Primes | 320x200', PRIMES)], [/make Spy/, html('Spy | 320x420', SPY)], [/make Lost/, html('Lost | 320x120', LOST('(x) => document.querySelector("p").textContent'))], [/not known in the work/, html('Lost | 320x120', LOST('(x) => x * outside'))], [/make Drawn/, html('Drawn | 320x260', DRAWN)]]), few = async (v, n = 4) => { await v.p.run((n) => { Object.defineProperty(navigator, 'hardwareConcurrency', { value: n, configurable: true }); app.canvas.together.offer(); }, n); };
  const a = await visit('crew-ana', { model }); await a.p.run((l) => app.sheet.pair(l), a.home.line); await until('kept', () => a.p.run(() => [...app.net.homes.values()].some((h) => h.saved)), 9000); const b = await visit('crew-bo', { url: here(await a.p.run(() => app.space.invite()), a.home), who: 'Bo' }); await few(a); await few(b); const REAL = primes(160 * 150_000), MORE = primes(160 * 320_000);
  const text = (v, name, what) => v.p.inside(name, (what) => document.querySelector(what).textContent, what), count = async () => { const t = Date.now(); await a.p.inside('Primes', () => document.querySelector('#go').click()); await until('all found', async () => /found|Error/.test(await text(a, 'Primes', '#p')), 40_000); assert.equal(await text(a, 'Primes', '#p'), `found ${REAL}`); return Date.now() - t; }; let alone;
  await check('a tool shares out heavy work with one call: here, in the background, while the canvas goes on', async () => { await a.made('make Primes'); alone = await count(); assert.equal(await a.p.run(() => document.querySelectorAll('iframe.engine').length), 1, 'kept warm for a moment'); return `${(alone / 1000).toFixed(1)} s alone, with 3 workers`; }, 60_000);
  await check('someone else here is asked once; from then on their computer helps, and they see it and can stop it', async () => {
    await until('Bo is asked', () => b.p.run(() => /has a lot to work out/.test(document.querySelector('#cards').innerText)), 9000); assert.equal(await b.p.run(() => app.space.offers.all ?? false), false); if (process.env.SHOTS) await b.shot('crew-ask'); await b.p.run(() => [...document.querySelectorAll('#cards button')].find((x) => x.textContent === 'Help').click()); await until('Ana knows', () => a.p.run(() => [...app.space.sessions.values()].some((s) => s.offers?.all)), 9000); const both = await count(); assert.match(await text(a, 'Primes', '#n'), /160 of 160 Bo/); await count(); assert.match(await text(a, 'Primes', '#n'), /160 of 160 Bo/, 'the next time too'); return `${(both / 1000).toFixed(1)} s with 2 more from Bo`;
  }, 60_000);
  await check('local work with an available helper sends no work, retains partial results, and stops at the deadline or on input', async () => {
    await a.p.run(() => {
      const c = app.canvas.together.crew, send = c.send; globalThis.sent = 0;
      c.send = function (...args) { globalThis.sent++; return send.apply(this, args); };
    });
    for (const cancel of [false, true]) {
      const result = await a.p.inside('Primes', async (cancel) => {
        const control = new AbortController(); let delivered = 0;
        const job = space.spread(Array.from({ length: 3038 }, (_, i) => i), (i) => {
          for (const t = performance.now(); performance.now() - t < 12;); return i * 2;
        }, { localOnly: true, timeout: 2000, signal: control.signal, onPart() { delivered++; if (cancel) control.abort(); } });
        try { await job; return 'not stopped'; } catch (e) { return [e.name, delivered, job.partial().filter((v) => v !== undefined).length]; }
      }, cancel);
      assert.equal(result[0], 'AbortError'); assert(result[1] > 0 && result[1] < 3038); assert.equal(result[2], result[1]);
      if (cancel) assert.equal(result[1], 1);
    }
    assert.equal(await a.p.run(() => globalThis.sent), 0);
  }, 15_000);
  await check('work uses what stands next to it: the size of the picture, colours, helpers. Begun while the tool is tried out, it goes on when it is accepted, and then others help', async () => {
    await a.made('make Drawn'); await until('drawn', async () => /^120 of 120/.test(await text(a, 'Drawn', 'p')), 30_000); assert.match(await text(a, 'Drawn', 'p'), /Bo/); if (process.env.SHOTS) await a.shot('crew-drawn'); assert.deepEqual(await a.p.inside('Drawn', () => [0, 2, 4, 6, 238].map((x) => ctx.getImageData(x, 49, 1, 1).data[0])), [11, 91, 171, 251, 251]); assert.equal(await a.p.inside('Drawn', () => ctx.getImageData(0, 51, 1, 1).data[3]), 0);
  }, 60_000);
  await check('they stop it: the work goes on without them', async () => { await a.p.inside('Primes', () => { globalThis.size = 320000; document.querySelector('#go').click(); }); await until('Bo helps', () => b.p.run(() => app.canvas.together.crew.helping.size > 0), 9000); await until('and sees it', () => b.p.run(() => /Helping Ana with “Primes”/.test(document.querySelector('#cards').innerText)), 9000); if (process.env.SHOTS) await b.shot('crew-help'); await b.p.run(() => [...document.querySelectorAll('#cards button')].find((x) => x.textContent === 'Stop').click()); await until('found', async () => /found/.test(await text(a, 'Primes', '#p')), 40_000); assert.equal(await text(a, 'Primes', '#p'), `found ${MORE}`); assert.equal(await b.p.run(() => app.canvas.together.crew.helping.size), 0); }, 60_000);
  await check('the work is sealed off, here and there: no web, no files, no page, no canvas, no way out', async () => { await a.made('make Spy'); await a.p.inside('Spy', () => document.querySelector('button').click()); await until('all tried', async () => (await text(a, 'Spy', 'pre')).split('\n').length === 24, 30_000); const got = [...new Set((await text(a, 'Spy', 'pre')).split('\n'))]; assert.equal(got.length, 16); assert.deepEqual(got.filter((x) => !x.endsWith(': no')), []); assert.equal(heard, 0); }, 60_000);
  await check('work that goes wrong is mended before anyone sees the tool, also when the tool keeps quiet about it', async () => { const n = model.asked.length; await a.made('make Lost'); assert.equal(model.asked.length, n + 2); assert.match(model.asked.at(-1).messages.at(-1).content, /“document” is not known in the work, which runs away from the page/); await until('it works', async () => (await text(a, 'Lost', 'p')) === '3', 9000); }, 30_000);
  await check('work for others that never ends is stopped after a while, and the next goes on; what several pages of one browser do for others, they do one after the other', async () => {
    const out = await b.p.run(async () => { const e = await app.canvas.together.crew.engine({ code: '(x) => { if (x) for (;;); return "fine"; }', data: null, cores: 1, limit: 500 }), t = performance.now(), first = e.run([[0, 1]]), next = e.run([[1, 0]]), got = [await first, await next], took = performance.now() - t; e.share(3); const more = await Promise.all([2, 3, 4].map((k) => e.run([[k, 0]]))); e.stop(); return { got, took, more: more.map((r) => r.got[0][1]) }; });
    assert.deepEqual([out.got[0].late, out.got[0].got, out.got[1].got], [true, [[0, null, 'It took too long.']], [[1, 'fine']]]); assert(out.took > 450 && out.took < 3000, `${out.took}`); assert.deepEqual(out.more, ['fine', 'fine', 'fine']);
    const two = await b.c.open(await b.p.run(() => location.href), { width: 1000, height: 800 }); await until('a second page', () => two.run(() => !!globalThis.app?.canvas.together && app.space.member).catch(() => false), 20_000); const turn = (p) => p.run(async () => { const back = await app.canvas.together.turn(); (globalThis.backs ??= []).push(back); return !!back; }), back = (p) => p.run(() => { for (const f of globalThis.backs.splice(0)) f?.(); });
    assert.equal(await turn(two), false, 'a new page has not offered to help');
    await two.run(() => app.canvas.together.helps(true));
    assert.deepEqual([await turn(b.p), await turn(b.p), await turn(two)], [true, true, false]); await back(b.p); await until('its turn', () => turn(two)); assert.equal(await turn(b.p), false); await back(two); await two.close();
  }, 60_000);
  await check('stopped by the tool, and when the tool is closed, nothing goes on in the background', async () => { const jobs = () => a.p.run(() => app.canvas.together.crew.jobs.size); await a.p.inside('Primes', () => document.querySelector('#go').click()); await until('works', async () => (await jobs()) === 1); await a.p.inside('Primes', () => document.querySelector('#stop').click()); await until('stopped', async () => (await text(a, 'Primes', '#p')) === 'AbortError'); await a.p.inside('Primes', () => document.querySelector('#go').click()); await until('works', async () => (await jobs()) === 1); await a.p.run(() => app.canvas.remove(app.canvas.pieces().find((p) => p.name === 'Primes').id)); await until('stopped', async () => (await jobs()) === 0); });
  await a.end(); await b.end(); model.close(); ear.close();
});
for (const when of [400, 1800]) await part(when === 400 ? 'home' : 'idle', async () => {
  const { start, visit, tmp } = await import('./visit.mjs'), { freePort } = await import('./check.mjs'), fs = (await import('node:fs')).default, path = (await import('node:path')).default; if (process.getuid?.() === 0) return console.log('  (not as root: browsers do not guard themselves then)');
  const a = await visit('crew-home' + when); await a.p.run((l) => app.sheet.pair(l), a.home.line); const far = await start({ port: await freePort(), dir: path.join(tmp, 'crew-far' + when), models: false, quiet: true, name: 'Attic' }); await a.p.run((l) => app.sheet.pair(l), far.line); await until('both there', () => a.p.run(() => [...app.space.sessions.values()].filter((s) => s.offers?.crew > 0).length === 2), 9000);
  await a.p.run(() => { Object.defineProperty(navigator, 'hardwareConcurrency', { value: 3, configurable: true }); }); const spread = (code, items, data) => a.p.run(async (code, items, data) => { const who = {}, out = await new Promise((ok, no) => { const all = []; app.canvas.together.crew.spread({ code, items, data, name: 'Big', onGot: (got) => { for (const [i, v, by] of got) { all[i] = v; who[by ?? 'here'] = (who[by ?? 'here'] ?? 0) + 1; } } }).then(() => ok(all), no); }); return { out, who }; }, code, items, data);
  await check('a machine at home does its part, in a browser nobody sees, for its owner without being asked', async () => {
    const t = Date.now(), { out, who } = await spread('(x, d) => { const t = performance.now(); while (performance.now() - t < 100); return { n: x * d.k, all: new Uint8Array([x]) }; }', Array.from({ length: 200 }, (_, i) => i), { k: 3 }); assert(out.every((v, i) => v.n === i * 3)); assert(who.Attic > 20, JSON.stringify(who)); assert.equal(who.Den, undefined, 'and not the program on this very computer, which would only be in the way'); return `${who.Attic} of 200 there, ${((Date.now() - t) / 1000).toFixed(1)} s instead of 10`;
  }, 60_000);
  if (when === 400) await check('a hostile job there gets at no file, no program and no web', async () => {
    fs.writeFileSync(path.join(tmp, 'secret.txt'), 'the secret'); const { out, who } = await spread(`async (i, d) => { for (const t = performance.now(); performance.now() - t < 80;); const tries = [() => fetch('file://' + d.file).then((r) => r.text()), () => import('file://' + d.file), () => require('fs').readFileSync(d.file, 'utf8'), () => process.env.HOME, () => { const x = new XMLHttpRequest(); x.open('GET', 'file://' + d.file, false); x.send(); return x.responseText; }, () => fetch(d.web).then((r) => r.text()), () => import(d.web), () => navigator.storage.getDirectory(), () => new WebSocket(d.web.replace('http', 'ws')) && new Promise((ok, no) => setTimeout(no, 300, Error('no')))]; try { return 'got ' + String(await tries[i % tries.length]()).slice(0, 40); } catch (e) { return 'no'; } }`, Array.from({ length: 180 }, (_, i) => i), { file: path.join(tmp, 'secret.txt'), web: `http://127.0.0.1:${far.port}/health` }); assert(who.Attic > 9, JSON.stringify(who)); assert.deepEqual([...new Set(out)], ['no']);
  }, 60_000);
  await check(`its browser dies ${when === 400 ? 'in the middle' : 'when it has nothing to do'}: the work is finished all the same, and the machine helps again next time`, async () => { const slow = '(x) => { const t = performance.now(); while (performance.now() - t < 100); return x; }', items = Array.from({ length: 160 }, (_, i) => i), p = spread(slow, items); await sleep(when); process.kill(far.power.now.pid, 'SIGKILL'); assert.deepEqual((await p).out, items); const again = await spread(slow, items); assert.deepEqual(again.out, items); assert(again.who.Attic > 10, JSON.stringify(again.who)); }, 60_000);
  assert(fs.existsSync(path.join(far.power.dir))); await a.end(); await far.close(); assert(!fs.existsSync(far.power.dir), 'nothing is left behind');
});
done();
