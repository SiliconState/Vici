// A job and its answers travel like other records. The name on a field is not a signature. The change that wrote it is.
// What the canvas writes for itself is of a kind that begins with _, so that a tool may keep jobs, steps and agents of its own.
import { later } from './state.mjs'; import { LEVEL } from './who.mjs';

export const homeId = (pub) => '_canvas:home-' + pub.slice(0, 10), homeOf = (id) => id.slice('_canvas:home-'.length);
export const stepId = (job, n) => `_step:${job.slice(5)}-${n}`;
export const yesId = (job, n) => `_yes:${job.slice(5)}-${n}`;
export const written = (state, id, field) => state.records.get(id)?.fields.get(field)?.[0]?.e;
export const isHome = (p) => !!p?.machine && !p.agent;
export const machine = (state, id) => [...state.people.values()].find((p) => isHome(p) && p.role !== 'out' && homeId(p.pub) === id);
/** Who that is as a person: someone's phone speaks for them. Their machines and agents do not. */
export const person = (state, by) => { const p = state.people.get(by); return p?.device ? p.owner : by; };
/** The owner, or a machine of theirs. Never an agent of theirs: it reads what anybody writes here, and can be talked into things. */
export const trusted = (state, owner, by) => { const p = state.people.get(by); return !!owner && (person(state, by) === owner || (isHome(p) && p.owner === owner)); };
export const finished = (j) => ['done', 'failed', 'stopped'].includes(j.state);
export const waiting = (agent, ask, by) => ({ to: agent.id, ask, by, state: 'waiting', on: agent.on, step: 0, says: '', began: null, ended: null });
export const ownKind = (k) => k.startsWith('_');

// --- the clock on the wall where the owner lives, also when it goes forward or back
const clocks = new Map();
function clock(zone) {
  if (!clocks.has(zone)) { let c = null; try { c = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); } catch { /* there is no such place */ } if (clocks.size > 500) clocks.clear(); clocks.set(zone, c); }
  return clocks.get(zone);
}
/** What that clock shows at this moment, written down as if it were UTC. */
const shown = (t, zone) => { const p = Object.fromEntries(clock(zone).formatToParts(t).map((x) => [x.type, +x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second); };
/** The moment that clock shows this. Shown twice in one night: the first time. Skipped in spring: as much later as the clock jumped. */
function moment(wall, zone) {
  const all = [-86400000, 86400000].map((d) => wall - (shown(wall + d, zone) - (wall + d))), right = all.filter((t) => shown(t, zone) === wall);
  return right.length ? Math.min(...right) : all[0];
}
/** The last time a schedule came round, or null when it has not since it was made. Every machine finds the same moment. */
export function due(every, since, now) {
  if (!every || now < since) return null;
  if (every.minutes) { const span = every.minutes * 60000, missed = Math.floor((now - since) / span); return missed ? since + missed * span : null; }
  const zone = every.zone ?? 'UTC', [hour, minute] = every.at.split(':').map(Number), today = new Date(shown(now, zone));
  for (let n = 0; n <= 7; n++) {
    const wall = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - n, hour, minute), t = moment(wall, zone);
    if (t < since) return null; if (t <= now && every.days.some((d) => d % 7 === new Date(wall).getUTCDay())) return t;
  }
  return null;
}
export function validTime(every) {
  if (every == null) return true;
  if (Number.isSafeInteger(every.minutes)) return every.minutes > 0 && every.minutes <= 525600;
  return (every.zone == null || (typeof every.zone === 'string' && every.zone.length < 60 && !!clock(every.zone))) && typeof every.at === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(every.at) && Array.isArray(every.days) && every.days.length && every.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 7);
}

/** A pause or a move can be as important as the brief. Only the owner can put it back to work. */
export function trouble(state, a, owner) {
  const fields = state.records.get(a.id)?.fields;
  for (const f of ['name', 'brief', 'on', 'for', 'model', 'every', 'task', 'off', '$gone']) {
    const live = fields?.get(f);
    if (!live && (f === '$gone' || f === 'off')) continue;
    if (!live || live.some((w) => !trusted(state, owner, w.e.by))) return 'Waiting for the owner to check and save the agent. Someone else changed it.';
  }
  if (!/^_agent:[\w-]{1,100}$/.test(a.id) || typeof a.name !== 'string' || !a.name.trim() || a.name.length > 60 || typeof a.brief !== 'string' || a.brief.length > 12000 || !['all', 'me'].includes(a.for) || (a.model != null && typeof a.model !== 'string') || !validTime(a.every) || (a.every && (typeof a.task !== 'string' || !a.task.trim() || a.task.length > 12000))) return 'Check the name, brief, model and schedule.';
  return a.off ? 'Paused.' : null;
}

/** Every change that wrote a request for a job, by the job's name. The whole history is gone through only once, and only when the first to write there had no business to. */
const asks = new WeakMap();
function askedFor({ log }, id) {
  let k = asks.get(log); if (!k || k.n > log.size) asks.set(log, k = { n: 0, all: new Map() });
  if (k.n < log.size) { let i = 0; for (const e of log.values()) if (i++ >= k.n && e.do === 'set' && !e.bare) for (const [x, v] of Object.entries(e.v)) if (x.startsWith('_job:') && 'ask' in v) { if (!k.all.has(x)) k.all.set(x, []); k.all.get(x).push(e); } k.n = log.size; }
  return k.all.get(id) ?? [];
}
/** The change that asked for a job: the first by somebody who may. What anybody else writes there, before or after, is no request. So no later one borrows the steps or permissions of
 * an earlier job, and nobody spoils a job by writing into it. Two copies can independently write the same scheduled request. */
export function asking(state, id, a, owner) { const good = mayAsk(state, id, a, owner), first = state.records.get(id)?.born; return !first || good(first) ? first ?? null : askedFor(state, id).filter(good).sort(later)[0] ?? null; }
const mayAsk = (state, id, a, owner) => (e) => { const v = e.void || e.bare ? null : e.v[id]; return !!v && v.to === a.id && typeof v.ask === 'string' && !!v.ask.trim() && v.ask.length <= 12000 && (v.by === owner ? trusted(state, owner, e.by) : a.for === 'all' && person(state, e.by) === v.by); };
const ownerOf = (state, home) => [...state.people.values()].find((p) => isHome(p) && homeId(p.pub) === home)?.owner;
/** The same for people to see, whichever agent it is for, and also when that agent or its machine is gone. Without any that counts: whatever was written there first. */
export function request(state, id) {
  const good = (e) => { const { to, on } = e.v?.[id] ?? {}, a = typeof to === 'string' ? state.records.get(to) : null, owner = a && ownerOf(state, on); return !!owner && mayAsk(state, id, state.plain(a), owner)(e); };
  const first = state.records.get(id)?.born; return !first || good(first) ? first ?? null : askedFor(state, id).filter(good).sort(later)[0] ?? first;
}
/** The job as it was asked for, or null when nobody who may has. */
export function requested(state, j, a, owner) {
  const v = /^_job:[\w-]{1,150}$/.test(j.id) && asking(state, j.id, a, owner)?.v[j.id];
  return v && v.on === a.on ? { ...j, to: v.to, ask: v.ask, by: v.by } : null;
}
/** Who may end a job: whoever asked for it (`by`), the agent's owner with their machines, and an admin. */
export const mayEnd = (state, e, by, owner) => trusted(state, owner, e.by) || person(state, e.by) === by || state.who?.level(e.by, e) === LEVEL.admin;
/** What came of a job, for people to see: only what its agent said, or somebody who may end it. */
export function outcome(state, j) {
  const first = request(state, j.id), { on, to } = first.v?.[j.id] ?? {}, owner = ownerOf(state, on);
  const fair = (f) => { const e = written(state, j.id, f); return !!e && (!owner || !!signer(state, e, to, owner) || mayEnd(state, e, person(state, first.by), owner)); };
  return { over: finished(j) && fair('state'), says: typeof j.says === 'string' && fair('says') ? j.says : '' };
}

/** The machine invites each agent, and writes in that invitation which one it is. Nobody can say so of themselves. */
export function signer(state, change, agent, owner) {
  const p = state.people.get(change?.by), home = state.people.get(p?.by);
  if (owner && p?.agent === agent && isHome(home) && home.owner === owner) return homeId(home.pub);
  return null;
}

/** Nobody may turn a question the owner saw into permission for something else. Check both the proposal and its current state. */
export function proposal(state, a, j, n, owner) {
  const id = stepId(j.id, n), row = state.get(id), made = written(state, id, 'what'), last = written(state, id, 'state');
  if (!row || row.job !== j.id || row.n !== n || !signer(state, made, a.id, owner) || !signer(state, last, a.id, owner)) return null;
  const back = written(state, id, '$gone');
  if (back && person(state, back.by) !== owner && !signer(state, back, a.id, owner)) return null;
  if (!['job', 'n', 'do'].every((k) => written(state, id, k) === made) || written(state, id, 'out') !== last) return null;
  if (made !== last && !state.follows(last, made)) return null;
  return { row, made, last };
}

/** Answering a card writes all three fields together. An old yes, even for the same job and machine, cannot answer a later question. */
export function answer(state, step, owner, on, after = step.last) {
  const id = yesId(step.row.job, step.row.n), yes = state.get(id), change = written(state, id, 'ok');
  if (!yes || yes.on !== on || !owner || !change || person(state, change.by) !== owner || written(state, id, 'on') !== change || written(state, id, 'always') !== change) return null;
  const fields = state.records.get(id).fields, gone = fields.get('$gone');
  if (gone?.some((w) => person(state, w.e.by) !== owner) || ['ok', 'on', 'always'].some((f) => fields.get(f)?.length !== 1)) return null;
  if ((fields.has('$question') && change.v[id].$question !== after.id) || !state.follows(change, after)) return null;
  return yes;
}

/** What the owner has allowed an agent for good, on the computer it was asked on: to read from a site, or to send there. Each holds for jobs of the person whose job it was then, and for the
 * owner's own. Permission to read is never permission to send. */
export function always(state, a, owner) {
  const out = [];
  for (const yes of state.list('_yes')) {
    if (yes.ok !== true || yes.always !== true) continue; const old = state.get('_step:' + yes.id.slice(5));
    if (!old || typeof old.job !== 'string' || !Number.isInteger(old.n) || !['get', 'send'].includes(old.do) || old.state !== 'done' || old.id !== stepId(old.job, old.n)) continue;
    const j = requested(state, { id: old.job }, a, owner), step = j && proposal(state, a, j, old.n, owner); if (!step || signer(state, step.made, a.id, owner) !== yes.on || !answer(state, step, owner, yes.on, step.made)) continue;
    try { out.push({ id: yes.id, do: old.do, site: new URL(old.what.url).origin, by: j.by, on: yes.on }); } catch { /* no address */ }
  }
  return out;
}
