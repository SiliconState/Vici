// Lending models. Whoever has one, a machine or a browser, answers questions that come through the canvas, one after another. The
// owner's other devices may always ask, and come first. Everyone else who does more here than look on may when the owner says so, for free models and for those that cost money apart. A route with `only` answers that
// one person and is never spoken of: a sign-in with a plan of theirs, which no owner may lend. One with `own` is a plan as well, behind a program that is the owner's: it is
// offered to the owner's devices, and to nobody else, whatever is switched on.

/** How long a question of somebody else may be, in letters, with all that goes along. How many of theirs may be under way or wait, and how many of everybody's. */
const LETTERS = 400_000, EACH = 8, LINE = 40;

export class Lending {
  constructor({ together = 1 } = {}) { Object.assign(this, { together, routes: new Map(), running: new Map(), queue: [], turns: new Map(), busy: 0, n: 0 }); }
  /** What the others hear about the models here. `lends` is { free, paid }: which of them are for everyone. */
  offers(lends = {}) { return [...this.routes].filter(([, r]) => !r.only).slice(0, 20).map(([id, r]) => ({ id, name: r.name, free: r.free !== false, ...(r.room && { room: r.room }), ...(r.own ? { own: true } : lends[kindOf(r)] && { all: true }) })); }
  /** An agent on this computer waits its turn too. A stopped job can leave the line without waiting for the model. */
  think(route, question) {
    const { signal } = question; signal.throwIfAborted();
    if (this.queue.length >= LINE + 20) throw Error('This machine has too much to do.');
    return new Promise((ok, no) => {
      const leave = () => { this.queue = this.queue.filter((x) => x !== job); no(signal.reason); };
      const job = { who: null, run: async () => { try { ok(await route.think(question)); } catch (e) { no(e); } finally { signal.removeEventListener('abort', leave); } } };
      signal.addEventListener('abort', leave, { once: true }); this.queue.push(job); this.next();
    });
  }
  /** Answers questions that come through a canvas. `may(by, route)` says whether that person may use it. */
  serve(space, may) {
    const key = (sid, id) => sid + '|' + id, top = () => { const me = space.people.get(space.me.pub); return me?.machine ? me.owner : space.self(space.me.pub); }, offs = [
      space.on('say:think', (d, from) => {
        if (typeof d?.id !== 'string' || d.id.length > 100 || !Array.isArray(d.messages)) return; const r = this.routes.get(d.model), say = (m) => space.say('thought', { id: d.id, ...m }, from.sid).catch(() => {}); const by = space.self(from.by), who = by === top() ? null : by; if (!space.inside(from.by) || (who && !space.takesPart(from.by)) || !may(from.by, r ?? {})) return; // whoever may only look on is lent nothing, but their own machine is theirs
        if (!r) return void say({ error: 'This machine no longer has that model.' }); const k = key(from.sid, d.id); if (this.running.has(k)) return; const system = typeof d.system === 'string' ? d.system : '', messages = d.messages.filter((m) => typeof m?.content === 'string').slice(-40).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
        if (this.queue.length >= LINE + (who ? 0 : 20)) return void say({ error: 'This machine has too much to do.' });
        if (who && [...this.running.values()].filter((j) => j.who === who).length >= EACH) return void say({ error: `That is too much at once for a model of somebody else’s: ${EACH} questions of yours are waiting already.` });
        if (who && messages.reduce((n, m) => n + m.content.length, system.length) > LETTERS) return void say({ error: 'That is too long for a model of somebody else’s.' });
        const job = { k, who, stop: new AbortController(), run: async () => {
          let part = '', timer = null; const talk = {}, push = () => { timer = null; const t = part; part = ''; if (t) say({ t }); }, alive = setInterval(() => say({ t: '' }), 15_000);
          try { const out = await r.think({ system, messages, signal: job.stop.signal, talk, onText: (t) => { part += t; timer ??= setTimeout(push, 60); } }); clearTimeout(timer); if (job.stop.signal.aborted) return; push(); await say({ done: true, text: out.text }); }
          catch (e) { clearTimeout(timer); if (!job.stop.signal.aborted) say({ error: e.message, ...(e.why && { why: e.why }) }); } finally { clearInterval(alive); talk.end?.(); }
        } };
        this.running.set(k, job); this.queue.push(job); this.next(); const waiting = setInterval(() => (this.queue.includes(job) ? say({ t: '' }) : clearInterval(waiting)), 15_000);
      }),
      space.on('say:unthink', (d, from) => this.drop(key(from.sid, d?.id))), space.on('left', (sid) => { for (const k of [...this.running.keys()]) if (k.startsWith(sid + '|')) this.drop(k); })];
    return () => offs.forEach((off) => off());
  }
  drop(k) { const j = this.running.get(k); if (!j) return; j.stop.abort(); this.queue = this.queue.filter((x) => x !== j); this.running.delete(k); }
  /** Whose turn it is: its owner's first. The others take turns, so nobody waits behind everything that one of them has asked. */
  whoseTurn() { const rank = (j) => (j.who === null ? -1 : this.turns.get(j.who) ?? 0), j = this.queue.reduce((a, b) => (rank(b) < rank(a) ? b : a)); this.queue.splice(this.queue.indexOf(j), 1); if (j.who !== null) this.turns.set(j.who, ++this.n); return j; }
  next() { while (this.busy < this.together && this.queue.length) { const j = this.whoseTurn(); this.busy++; j.run().finally(() => { this.busy--; this.running.delete(j.k); this.next(); }); } }
}
export const kindOf = (route) => (route.free === false ? 'paid' : 'free');

/** Who here has models that this person may not use yet: [{ by, name, models, sids }], where sids are the places they could be asked at now. */
export function lenders(space) {
  const me = space.self(space.me.pub), all = new Map(), owner = (pub) => { const p = space.people.get(pub); return p?.machine ? p.owner : space.self(pub); };
  if (space.takesPart(space.me.pub)) for (const s of space.present) {
    const by = owner(s.by); if (!by || by === me || !space.inside(s.by) || !Array.isArray(s.offers?.think)) continue; const names = s.offers.think.slice(0, 20).filter((m) => typeof m?.id === 'string' && !m.all && !m.own).map((m) => String(m.name ?? m.id).slice(0, 50)); if (!names.length) continue;
    const l = all.get(by) ?? { by, name: space.people.get(by)?.name ?? 'Someone', models: [], sids: [] }; l.models = [...new Set([...l.models, ...names])]; all.set(by, l);
  }
  for (const s of space.present) if (!space.people.get(s.by)?.machine) all.get(space.self(s.by))?.sids.push(s.sid);
  return [...all.values()];
}
