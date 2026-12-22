// A job and its answers travel like other records. The name on a field is not a signature. The change that wrote it is.
// What the canvas writes for itself is of a kind that begins with _, so that a tool may keep jobs, steps and agents of its own.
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

/** Don't let a later request borrow the steps or permissions of an earlier job. Two copies can independently write the same scheduled request. */
export function requested(state, j, a, owner) {
  const e = written(state, j.id, 'ask'), first = state.records.get(j.id)?.born;
  if (!/^_job:[\w-]{1,150}$/.test(j.id) || typeof j.ask !== 'string' || !j.ask.trim() || j.ask.length > 12000 || !e || written(state, j.id, 'to') !== e || written(state, j.id, 'by') !== e) return false;
  if (first.v[j.id].on !== a.on || !['to', 'ask', 'by'].every((k) => first.v[j.id][k] === j[k])) return false;
  const back = written(state, j.id, '$gone');
  const who = (x) => person(state, x.by);
  if (back && who(back) !== who(first) && who(back) !== owner) return false;
  return j.by === owner ? trusted(state, owner, e.by) && trusted(state, owner, first.by) : a.for === 'all' && who(e) === j.by && who(first) === j.by;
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
