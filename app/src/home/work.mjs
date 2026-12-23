// Every turn begins at the copy on disk. Even the job that was running a moment ago has to start there again.
import fs from 'node:fs'; import path from 'node:path';
import { b64 } from '../core/bytes.mjs'; import { boxKey, newKey } from '../core/crypto.mjs';
import { inviteKey, proveInvite, readLink } from '../core/invite.mjs';
import { answer, due, finished, homeId, isHome, machine, proposal, requested, signer, stepId, trouble, waiting, written, yesId } from '../core/jobs.mjs';
import { local, repeated, story, think } from './agent.mjs';
import { visit } from './web.mjs';

/** The key never goes in a record, not even in the sealed history. A partly written key has never been used. */
async function member(dir, space, a) {
  const folder = path.join(dir, 'agents', space.address, space.me.pub), file = path.join(folder, a.id.slice(7) + '.json');
  let key;
  try { key = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) {
    if (e.code !== 'ENOENT') throw e;
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 }); key = await newKey();
    fs.writeFileSync(file + '.new', JSON.stringify(key), { mode: 0o600, flush: true }); fs.renameSync(file + '.new', file);
  }
  const was = space.people.get(key.pub), looks = { name: a.name, color: '#39687d' };
  if (was?.role === 'out') throw Error(`${a.name} was taken out of this canvas.`);
  if (was && was.name !== a.name) await write(space, key, { ...looks, box: was.box }, '', null, 'join');
  if (!was) { // it comes in with a link that only this machine ever saw, and that says which agent it is for
    const { invite } = readLink(await space.invite({ kind: 'agent', name: a.id })), via = await inviteKey(invite);
    const open = space.history.who.invites().find((i) => i.v.p === via); if (!open) throw Error('This machine may not let agents in.');
    await write(space, key, { ...looks, box: await boxKey(key.seed), via: open.id, proof: await proveInvite(space.address, invite, key) }, 'Joined as an agent', null, 'join');
  }
  return key;
}

/** Use the same line as incoming changes, but sign with the member who did the work. */
function write(space, who, fields, why, signal, kind = 'set') {
  return space.next(async () => {
    if (space.closed || signal?.aborted) return;
    const entries = await space.history.write(who, kind, kind === 'set' ? space.state.shape(space.revive(fields)) : fields, why);
    if (!entries.length) throw Error('Could not save this step.');
    await space.came(entries, null);
    return entries[0].id;
  });
}

/** A site grant belongs to one agent on one computer. Permission to read is never permission to send. */
function allowed(state, a, row, owner, on) {
  const site = new URL(row.what.url).origin;
  for (const yes of state.list('_yes')) {
    if (yes.ok !== true || yes.always !== true || yes.on !== on) continue;
    const old = state.get('_step:' + yes.id.slice(5)), j = old && state.get(old.job);
    if (!j || !Number.isInteger(old.n) || j.to !== a.id || old.do !== row.do || old.state !== 'done' || old.id !== stepId(j.id, old.n)) continue;
    const step = proposal(state, a, j, old.n, owner);
    if (step && signer(state, step.made, a.id, owner) === on && answer(state, step, owner, on, step.made) && new URL(old.what.url).origin === site) return true;
  }
  return false;
}

/** A live machine says hello every twenty seconds. After ten minutes of silence another may do the thinking. Silence alone can
 * never prove it didn't send something: only the original machine can give up the right to send, once, in its signed history. */
export function work(space, lend, dir, { now = Date.now, web = visit } = {}) {
  const here = homeId(space.me.pub), seen = new Map(), members = new Map(), busy = new Map();
  const giving = new Map(), passes = new Map(), sent = new Map(), over = new Map(), tickets = new Map();
  let closed = false, wake = null, owner = null, state = space.state; // the owner is whoever let this machine in, known as soon as it is in
  // The inner holder clears saved on every new change. It sets it again only on the last receipt, after fdatasync.
  const safe = () => !closed && !space.closed && space.home?.saved && !space.home.no && !space.unsaved.length && space.member;
  // A batch can contain a new member, whose invitation still needs checking. Don't act on half the batch.
  const soon = () => { if (!wake && !closed) wake = setImmediate(() => { wake = null; space.next(scan).catch((e) => space.tell('trouble', e.message)); }); };
  const active = (id) => {
    if (id === here) return true;
    if (!seen.has(id)) seen.set(id, now());
    return now() - seen.get(id) < 600000;
  };
  const theirs = (p) => isHome(p) && p.owner === owner;
  function remember(entries) {
    // Undo, a later edit or a losing branch cannot erase a send, a stop or a promise to stand down.
    for (const e of entries) if (e.do === 'set') for (const [id, fields] of Object.entries(e.v)) {
      if (id.startsWith('_job:')) {
        if (theirs(state.people.get(e.by))) {
          if (fields.$giving && !giving.has(id)) giving.set(id, { from: homeId(e.by), to: fields.$giving });
          if (fields.$passed && !passes.has(id)) passes.set(id, { from: homeId(e.by), to: fields.$passed });
        }
        if (fields.state === 'stopped' || (['done', 'failed'].includes(fields.state) && signer(state, e, state.get(id)?.to, owner))) if (!over.has(id)) over.set(id, { state: fields.state, says: fields.says ?? '', ended: fields.ended ?? e.at });
      }
      if (id.startsWith('_step:') && fields.out?.sending && fields.state === 'begun' && theirs(state.people.get(state.people.get(e.by)?.by))) sent.set(id, e);
    }
  }
  const changed = (ids, entries) => {
    state = space.state; if (owner) remember(entries); // before that everything is gone through at once
    for (const [id, b] of busy) if (ids.has(id) || ids.has(b.agent) || ids.has(b.step) || ids.has(b.yes) || ids.has(b.on)) b.stop.abort();
    soon();
  };
  const offs = [space.on('change', changed), space.on('links', soon), space.on('people', soon), space.on('ready', soon)];
  const clock = setInterval(soon, 1000); clock.unref(); soon();
  function run(id, a, n, task) {
    const stop = new AbortController(); busy.set(id, { agent: a.id, on: a.on, step: stepId(id, n), yes: yesId(id, n), stop });
    let again = true;
    task(stop.signal).catch((e) => { if (!stop.signal.aborted) { again = false; space.tell('trouble', e.message); } }).finally(() => { busy.delete(id); if (again) soon(); });
  }
  const refused = new Map(); // agents that could not come in, and why: tried again after a minute
  function introduce(a) {
    if (members.get(a.id)?.name !== a.name && !busy.has(a.id) && !(refused.get(a.id)?.until > Date.now())) run(a.id, a, 0, async (signal) => {
      try { const key = await member(dir, space, a); refused.delete(a.id); if (!signal.aborted) members.set(a.id, { ...key, name: a.name }); }
      catch (e) { members.delete(a.id); refused.set(a.id, { why: e.message, until: Date.now() + 60_000 }); }
    });
  }
  function scan() {
    if (!safe()) return; state = space.state;
    if (!owner) { owner = space.people.get(space.me.pub).owner; if (!owner) return; remember(space.history.log.values()); }
    for (const s of space.sessions.values()) if (theirs(space.people.get(s.by))) seen.set(homeId(s.by), s.seen);
    const agents = new Map();
    for (const a of state.list('_agent')) {
      if (machine(state, a.on)?.owner !== owner || !state.get(a.on)) continue;
      const gone = members.has(a.id) && !space.inside(members.get(a.id).pub); if (gone) { members.delete(a.id); refused.set(a.id, { why: `${a.name} was taken out of this canvas.`, until: Infinity }); }
      const reason = trouble(state, a, owner) ?? refused.get(a.id)?.why ?? null, found = lend.pick(a.model), route = found?.only && found.only !== owner ? null : found;
      const mine = a.on === here || (!active(a.on) && route);
      agents.set(a.id, { a, route, reason, mine });
      if (!mine || (reason && !refused.has(a.id))) continue;
      introduce(a); if (reason) continue;
      const at = due(a.every, written(state, a.id, 'every').at, now()), id = `_job:${a.id.slice(7)}-${at}`;
      if (at !== null && !state.records.has(id) && !busy.has(id)) run(id, a, 0, (signal) => write(space, space.me, { [id]: waiting(a, a.task, owner) }, `Time for ${a.name}`, signal));
    }
    for (const j of state.list('_job')) {
      if (busy.has(j.id) || finished(j)) continue;
      const item = agents.get(j.to); if (!item) continue;
      // It ended, but another machine wrote something else at the same moment and that came out on top. The end is the end.
      if (over.has(j.id)) { run(j.id, item.a, 0, (signal) => write(space, space.me, { [j.id]: over.get(j.id) }, over.get(j.id).says, signal)); continue; }
      const { a, reason, mine } = item, route = j.by === owner ? item.route : lend.pick(a.model, true);
      if (!['waiting', 'working', 'asking'].includes(j.state) || !requested(state, j, a, owner)) continue;
      const pass = passes.get(j.id), holder = pass?.from === a.on ? pass.to : a.on;
      const claim = signer(state, written(state, j.id, 'on'), a.id, owner), taken = !!claim && claim === j.on && claim !== a.on;
      if (holder !== a.on && holder !== here) continue;
      const promise = giving.get(j.id);
      if ((taken || promise) && here === a.on) {
        // Other links can hear a change before our own disk has it. Give up the job first, then, on a later turn
        // when that promise is safe here, tell the other machine it can send. Never change who gets it.
        const to = promise?.to ?? claim;
        if (!reason && !pass && !unsettled(j)) run(j.id, a, 0, (signal) => write(space, space.me, { [j.id]: promise ? { $passed: to } : { $giving: to } }, `Let ${machine(state, to)?.name} finish the job`, signal));
        continue;
      }
      if (holder !== here && ((!mine && !(taken && claim === here)) || (taken && claim !== here && active(claim)))) continue;
      // Losing the model must not hide a question about a send that may already have gone through.
      const current = Number.isInteger(j.step) && proposal(state, a, j, j.step, owner);
      if (reason || (!route && (!current || current.row.do === 'think' || current.row.state === 'done'))) {
        const says = reason || (j.by !== owner && (item.route || a.model?.startsWith('chatgpt:')) ? 'Its model is a plan of its owner’s, and works for nobody else.' : a.model?.startsWith('chatgpt:') ? 'Waiting for a ChatGPT sign-in on this machine.' : 'Waiting for the model on this machine.');
        if (j.says !== says) run(j.id, a, 0, (signal) => write(space, space.me, { [j.id]: { state: 'waiting', says } }, says, signal));
        continue;
      }
      const key = members.get(a.id);
      if (key?.name !== a.name) { introduce(a); continue; }
      const past = []; let step, n = 1;
      while (n <= 60 && state.records.has(stepId(j.id, n))) {
        step = proposal(state, a, j, n, owner);
        if (!step || step.row.state !== 'done') break;
        past.push(step.row); n++; step = null;
      }
      const id = stepId(j.id, n);
      if ((!step && state.records.has(id)) || unsettled(j, id)) {
        const says = 'The step history changed. Check what happened before starting a new job.';
        if (j.says !== says) run(j.id, a, n, (signal) => write(space, key, { [j.id]: { state: 'failed', says, ended: now() } }, says, signal));
        continue;
      }
      if (!route && step?.row.do === 'think') continue;
      if (step?.row.do === 'wait' && step.made.at + step.row.what.minutes * 60000 > now() && j.state === 'working') continue;
      if (j.state === 'asking' && j.on === here && step && written(state, j.id, 'state') === step.last && !answer(state, step, owner, here)) continue;
      if (step?.row.do === 'send' && j.on === here && holder !== here && j.says === handoff && answer(state, step, owner, here)?.ok === true) continue;
      run(j.id, a, n, (signal) => turn({ a, key, route, j, past, n, id, step, holder, signal }));
    }
  }

  function unsettled(j, current = null) {
    for (let n = 1; n <= 60; n++) {
      const id = stepId(j.id, n), began = sent.get(id); if (!began) continue;
      const step = proposal(state, { id: j.to }, j, n, owner);
      if (!step || (step.last !== began && !state.follows(step.last, began)) || (id !== current && step.row.state !== 'done')) return true;
    }
    return false;
  }
  const handoff = 'Waiting for the first machine to confirm it will not send.';
  async function turn({ a, key, route, j, past, n, id, step, holder, signal }) {
    const save = (job, fields, changes = {}) => write(space, key, { ...changes, ...(fields && { [id]: fields }), [j.id]: { step: n, on: here, began: j.began ?? now(), ...job } }, `${a.name}: ${job.says}`, signal);
    const fail = (says) => save({ state: 'failed', says, ended: now(), step: Math.min(n, 60) }, step && { state: 'failed', out: says });
    const job = { job: j.id, n, state: 'begun', out: null };
    if (n > 60) return fail('Reached 60 steps.');
    if (!step) return save({ state: 'working', says: 'Thinking' }, { ...job, do: 'think', what: {} });
    const { row } = step, act = row.do;
    if (row.state === 'failed') return fail('This step failed.');
    if (act === 'think') {
      let next;
      try { next = await think(lend, route, a, { ...j, step: n }, past, AbortSignal.any([signal, AbortSignal.timeout(20 * 60000)])); }
      catch (e) { return fail(e.message.slice(0, 500)); }
      return save({ state: 'working', says: next.do }, { ...job, ...next, ...(next.do === 'send' && { out: { proposed: true } }) });
    }
    const finish = ({ out, changes }) => save(act === 'done' ? { state: 'done', ended: now(), says: out } : { state: 'working', says: 'Finished ' + act }, { state: 'done', out }, changes);
    const ask = (says) => save({ state: 'asking', says }, { ...rowFields(row), state: row.state, out: row.out ?? null });
    const yes = answer(state, step, owner, here);
    if (act === 'ask') {
      if (typeof yes?.ok === 'string' && yes.ok.trim()) return finish({ out: yes.ok.slice(0, 12000) });
      if (yes?.ok === false) return fail('The owner said no.');
      return ask(row.what.question);
    }
    if (act === 'get' || act === 'send') {
      const send = act === 'send', action = { ...row.what, do: act };
      if (send && past.some((p) => repeated(p, action))) return fail('This request was already sent.');
      if (row.state === 'unknown') {
        if (yes?.ok === true) return finish({ out: 'The owner confirmed it went through. Do not repeat it.' });
        if (yes?.ok === false) return fail('Not sent. Start a new job to try again.');
        return ask('Did it go through? It will not be sent again.');
      }
      const unknown = () => save({ state: 'asking', says: 'Did it go through? It will not be sent again.' }, { state: 'unknown', out: null });
      if (send && !row.out?.proposed) {
        const ticket = tickets.get(id); tickets.delete(id);
        if (ticket !== step.last.id || holder !== here || row.out?.sending !== here) return unknown();
        const approved = answer(state, step, owner, here, step.made)?.ok;
        if (approved === false || (approved !== true && (a.on !== here || !allowed(state, a, row, owner, here)))) return fail('Permission was withdrawn before sending.');
      } else {
        if (yes?.ok === false) return fail('The owner said no.');
        const needs = a.on !== here || !allowed(state, a, row, owner, here);
        if (needs && yes?.ok !== true) return ask(send ? 'May I send this?' : 'May I read this page?');
        if (send) {
          if (holder !== here) return save({ state: 'waiting', says: handoff });
          // Only this still-running process gets the ticket. A restart with the same record must ask instead.
          const change = await save({ state: 'working', says: 'Sending' }, { state: 'begun', out: { sending: here } });
          if (change) tickets.set(id, change);
          return;
        }
      }
      try { const out = await web(action, signal); return finish({ out }); }
      catch (e) { return send ? unknown() : fail('Could not read that page. ' + e.message); }
    }
    if (act === 'wait' && step.made.at + row.what.minutes * 60000 > now()) return save({ state: 'working', says: 'Waiting' });
    try { return finish(local(state, row, { past, ...story(route, a, j, past), own: (e) => !!signer(state, e, a.id, owner) })); } catch (e) { return fail(e.message); }
  }
  return { scan: soon, close() { closed = true; clearInterval(clock); clearImmediate(wake); for (const off of offs) off(); for (const b of busy.values()) b.stop.abort(); } };
}
const rowFields = ({ job, n, do: act, what }) => ({ job, n, do: act, what });
