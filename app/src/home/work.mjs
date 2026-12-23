// Every turn begins at the copy on disk. Even the job that was running a moment ago has to start there again.
import fs from 'node:fs'; import path from 'node:path';
import { b64 } from '../core/bytes.mjs'; import { boxKey, newKey } from '../core/crypto.mjs';
import { inviteKey, proveInvite, readLink } from '../core/invite.mjs';
import { always, answer, asking, due, finished, homeId, isHome, machine, mayEnd, proposal, requested, signer, stepId, trouble, trusted, waiting, written, yesId } from '../core/jobs.mjs';
import { later } from '../core/state.mjs'; import { LEVEL } from '../core/who.mjs';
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

/** What was allowed for good belongs to one agent on one computer, and to whoever its job was for. */
function allowed(state, a, j, row, owner, on) {
  const site = new URL(row.what.url).origin; return always(state, a, owner).some((x) => x.on === on && x.do === row.do && x.site === site && (x.by === j.by || j.by === owner));
}

/** A live machine says hello every twenty seconds. After ten minutes of silence another may do the thinking. Silence alone can
 * never prove it didn't send something: only the original machine can give up the right to send, once, in its signed history. */
export function work(space, lend, dir, { now = Date.now, web = visit } = {}) {
  const here = homeId(space.me.pub), seen = new Map(), members = new Map(), busy = new Map();
  const giving = new Map(), passes = new Map(), sent = new Map(), ends = new Map(), still = new Map(), tickets = new Map(), heard = new Map();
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
    // Undo, a later edit or a losing branch cannot erase a send, a stop or a promise to stand down. Whether a stop or a promise counts is looked at when it matters: a device that was taken out may
    // go on writing, and what it wrote may turn out only later not to count. A send is remembered in any case: nothing is ever sent twice.
    const keep = (all, id, x) => { if (!all.has(id)) all.set(id, []); all.get(id).push(x); };
    for (const e of entries) if (e.do === 'set') for (const [id, fields] of Object.entries(e.v)) {
      if (id.startsWith('_job:')) {
        if (theirs(state.people.get(e.by))) {
          if (fields.$giving) keep(giving, id, { e, from: homeId(e.by), to: fields.$giving });
          if (fields.$passed) keep(passes, id, { e, from: homeId(e.by), to: fields.$passed });
        }
        if (finished(fields) || fields.$gone === true) keep(ends, id, { e });
      }
      if (id.startsWith('_step:') && fields.out?.sending && fields.state === 'begun' && theirs(state.people.get(state.people.get(e.by)?.by))) sent.set(id, e);
    }
  }
  const changed = (ids, entries) => {
    state = space.state; if (owner) remember(entries); // before that everything is gone through at once
    const says = (e, b) => trusted(state, owner, e.by) || !!signer(state, e, b.agent, owner) || mayEnd(state, e, b.by, owner); // whoever has no say in it cannot make a model begin again and again
    for (const [id, b] of busy) if (entries.some((e) => e.do === 'set' && !e.void && [id, b.agent, b.step, b.yes, b.on].some((x) => x in e.v) && says(e, b))) b.stop.abort();
    soon();
  };
  const offs = [space.on('change', changed), space.on('links', soon), space.on('people', soon), space.on('ready', soon)];
  const clock = setInterval(soon, 1000); clock.unref(); soon();
  function run(id, a, n, task, by = null) {
    const stop = new AbortController(); busy.set(id, { agent: a.id, by, on: a.on, step: stepId(id, n), yes: yesId(id, n), stop });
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
  /** How a job ended, if it has: its agent said so, or somebody stopped it, or took it away, who may. Anybody else writes there in vain. */
  const end = (j, a) => counting(ends, j.id).map((x) => x.e).find((e) => signer(state, e, a.id, owner) || mayEnd(state, e, j.by, owner)), counting = (all, id) => (all.get(id) ?? []).filter((x) => !x.e.void);
  /** What the machine that the agent lives on now has promised, or given up. What it said first counts, and what another said while the agent lived there does not. */
  const word = (all, id, on) => counting(all, id).find((x) => x.from === on);
  /** A wait begins when it was written down. A clock elsewhere may be ahead: then it begins when it was heard of here. */
  const begun = (e) => { if (!heard.has(e.id)) heard.set(e.id, now()); return Math.min(e.at, heard.get(e.id)); };
  function scan() {
    if (!safe()) return; state = space.state;
    if (!owner) { owner = space.people.get(space.me.pub).owner; if (!owner) return; remember(space.history.log.values()); }
    for (const s of space.sessions.values()) if (theirs(space.people.get(s.by))) seen.set(homeId(s.by), now() - space.silent(s));
    const agents = new Map();
    for (const a of state.list('_agent')) {
      if (machine(state, a.on)?.owner !== owner || !state.get(a.on)) continue;
      const gone = members.has(a.id) && !space.inside(members.get(a.id).pub); if (gone) { members.delete(a.id); refused.set(a.id, { why: `${a.name} was taken out of this canvas.`, until: Infinity }); }
      const reason = trouble(state, a, owner) ?? refused.get(a.id)?.why ?? null, found = lend.pick(a.model), route = found?.only && found.only !== owner ? null : found;
      const mine = a.on === here || (!active(a.on) && route);
      agents.set(a.id, { a, route, reason, mine });
      if (!mine || (reason && !refused.has(a.id))) continue;
      introduce(a); if (reason) continue;
      const at = due(a.every, written(state, a.id, 'every').at, now()); if (at === null) continue;
      // Every machine finds the same name for it. Where somebody else has a job of their own under that name already, the next one is free.
      let id = `_job:${a.id.slice(7)}-${at}`, asked; for (let n = 2; n < 20 && (asked = asking(state, id, a, owner)) && asked.v[id].by !== owner; n++) id = `_job:${a.id.slice(7)}-${at}-${n}`;
      const away = state.records.get(id)?.fields.get('$gone')?.[0]; if (away?.v === true && mayEnd(state, away.e, owner, owner)) continue; // taken away, or erased for good
      if (!asked && !busy.has(id)) run(id, a, 0, (signal) => write(space, space.me, { [id]: waiting(a, a.task, owner) }, `Time for ${a.name}`, signal));
    }
    const jobs = []; for (const r of state.records.values()) if (r.id.startsWith('_job:') && !busy.has(r.id) && still.get(r.id) !== r.last) jobs.push(r);
    for (const r of jobs.sort((x, y) => later(x.born, y.born) || x.nth - y.nth)) {
      const row = state.plain(r), gone = r.fields.get('$gone')?.[0].v === true; let j = null, item = null; for (const x of agents.values()) if ((j = requested(state, row, x.a, owner))) { item = x; break; } if (!j) continue;
      const { a, reason, mine } = item, route = j.by === owner ? item.route : lend.pick(a.model, true), ending = end(j, a);
      if (ending) { // It ended. When another machine wrote something else at the same moment and that came out on top, or somebody wrote over it, it is said again: the end is the end.
        if (gone || finished(j)) { still.set(j.id, r.last); continue; } const v = ending.v[j.id], says = v.says ?? '';
        run(j.id, a, 0, (signal) => write(space, space.me, { [j.id]: { state: finished(v) ? v.state : 'stopped', says, ended: v.ended ?? ending.at } }, says, signal)); continue;
      }
      const pass = word(passes, j.id, a.on), holder = pass ? pass.to : a.on, ours = holder === here || (mine && holder === a.on); // whoever has it now sees to it, also while the first machine is back
      const claim = signer(state, written(state, j.id, 'on'), a.id, owner), taken = !!claim && claim === j.on && claim !== a.on;
      if (holder !== a.on && holder !== here) continue;
      const fair = (e) => !e || !!signer(state, e, a.id, owner) || mayEnd(state, e, j.by, owner), put = (v) => run(j.id, a, 0, (signal) => write(space, space.me, { [j.id]: v }, v.says, signal));
      if (j.by !== owner && !space.inside(j.by)) { if (ours) put({ state: 'stopped', says: 'Whoever asked for this is no longer here.', ended: now() }); continue; }
      if (gone || !['state', 'step', 'on', 'says', 'ended'].every((f) => fair(written(state, j.id, f)))) { // somebody ended it who may not, or wrote over it
        let step = 0; while (step < 60 && state.records.has(stepId(j.id, step + 1))) step++; if (ours) put({ state: 'waiting', says: `Goes on. Only whoever asked for it, ${a.name}’s owner or an admin can stop it.`, ended: null, step, on: holder }); continue;
      }
      if (!['waiting', 'working', 'asking'].includes(j.state)) continue;
      const promise = word(giving, j.id, a.on);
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
      if (step?.row.do === 'wait' && begun(step.made) + step.row.what.minutes * 60000 > now() && j.state === 'working') continue;
      if (j.state === 'asking' && j.on === here && step && written(state, j.id, 'state') === step.last && !answer(state, step, owner, here)) continue;
      if (step?.row.do === 'send' && j.on === here && holder !== here && j.says === handoff && answer(state, step, owner, here)?.ok === true) continue;
      run(j.id, a, n, (signal) => turn({ a, key, route, j, past, n, id, step, holder, signal }), j.by);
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
    const { row } = step, act = row.do, guest = j.by !== owner && !(LEVEL[state.people.get(j.by)?.role] >= LEVEL.member);
    if (row.state === 'failed') return fail('This step failed.');
    if (act === 'think') {
      let next;
      try { next = await think(lend, route, a, { ...j, step: n, guest }, past, AbortSignal.any([signal, AbortSignal.timeout(20 * 60000)])); }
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
        if (approved === false || (approved !== true && (a.on !== here || !allowed(state, a, j, row, owner, here)))) return fail('Permission was withdrawn before sending.');
      } else {
        if (yes?.ok === false) return fail('The owner said no.');
        const needs = a.on !== here || !allowed(state, a, j, row, owner, here);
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
    if (act === 'wait' && begun(step.made) + row.what.minutes * 60000 > now()) return save({ state: 'working', says: 'Waiting' });
    if (act === 'make' && guest) return finish({ out: 'Not made. Whoever asked is a guest here, and guests cannot have tools made or changed for everyone. Give them an answer instead.' });
    try { return finish(local(state, row, { past, ...story(route, a, j, past), own: (e) => !!signer(state, e, a.id, owner) })); } catch (e) { return fail(e.message); }
  }
  return { scan: soon, close() { closed = true; clearInterval(clock); clearImmediate(wake); for (const off of offs) off(); for (const b of busy.values()) b.stop.abort(); } };
}
const rowFields = ({ job, n, do: act, what }) => ({ job, n, do: act, what });
