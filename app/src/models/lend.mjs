// Lending models. Whoever has one, a machine or a browser, answers questions that come through the canvas, one after another. The
// owner's other devices may always ask, and come first. Everyone else who does more here than look on may when the owner says so, for free models and for those that cost money apart. A route with `only` answers that
// one person and is never spoken of: a sign-in with a plan of theirs, which no owner may lend. One with `own` is a plan as well, behind a program that is the owner's: it is
// offered to the owner's devices, and to nobody else, whatever is switched on.
import { accepts } from './effort.mjs';

/** How long a question of somebody else may be, in letters, with all that goes along. How many of theirs may be under way or wait, and how many of everybody's. */
const LETTERS = 400_000, EACH = 8, LINE = 40, GRACE = 60_000;

export class Lending {
  constructor({ together = 1 } = {}) { Object.assign(this, { together, routes: new Map(), running: new Map(), queue: [], turns: new Map(), busy: 0, n: 0 }); }
  /** What the others hear about the models here. `lends` is { free, paid }: which of them are for everyone. */
  offers(lends = {}) { return [...this.routes].filter(([, r]) => !r.only).slice(0, 20).map(([id, r]) => ({ id, name: r.name, free: r.free !== false, ...(r.efforts?.length && { efforts: r.efforts }), ...(accepts(r, r.defaultEffort) && { defaultEffort: r.defaultEffort }), ...(r.room && { room: r.room }), ...(r.ample && { ample: true }), ...(r.lines && { lines: r.lines }), ...(r.own ? { own: true } : lends[kindOf(r)] && { all: true }) })); }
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
  serve(space, may, refresh = null) {
    // A page gets a new session name on reload. A recoverable turn belongs to
    // the original signing device on this canvas, not whoever knows its id.
    const key = (from, id) => JSON.stringify([space.address, from.by, id]);
    const top = () => { const me = space.people.get(space.me.pub); return me?.machine ? me.owner : space.self(space.me.pub); };
    const allowed = (pub, route) => space.inside(pub) && (space.self(pub) === top() || space.takesPart(pub)) && may(pub, route ?? {});
    const send = (sid, id, m) => space.say('thought', { id, ...m }, sid).catch(() => {});
    const expire = (job) => {
      clearTimeout(job.expiry);
      job.expiry = setTimeout(() => this.drop(job.k), GRACE); job.expiry.unref?.();
    };
    const offs = [
      space.on('say:follow', (d, from) => {
        if (typeof d?.id !== 'string' || d.id.length > 100) return;
        const j = this.running.get(key(from, d.id)), r = this.routes.get(d.model);
        if (!j?.follow || j.space !== space || j.model !== d.model || !r || !allowed(from.by, r)) {
          return void send(from.sid, d.id, { error: 'That machine no longer has this turn. Check the request before trying again.' });
        }
        clearTimeout(j.expiry); j.sid = from.sid;
        if (j.result) expire(j);
        send(j.sid, d.id, j.result ?? { h: j.thoughts, t: j.text });
      }),
      space.on('say:think', (d, from) => {
        if (typeof d?.id !== 'string' || d.id.length > 100 || !Array.isArray(d.messages)) return;
        const r = this.routes.get(d.model), by = space.self(from.by), who = by === top() ? null : by;
        if (!allowed(from.by, r)) return;
        const k = key(from, d.id), job = { k, space, who, sid: from.sid, model: d.model, follow: d.follow === true, text: '', thoughts: '', stop: new AbortController() };
        const say = (m) => job.sid && send(job.sid, d.id, m);
        job.refuse = () => say({ error: 'That model is no longer available to you.' });
        job.kind = kindOf(r ?? {});
        if (!r) return void say({ error: 'This machine no longer has that model.' });
        if (this.running.has(k)) return;
        if (d.effort !== undefined && !accepts(r, d.effort)) return void say({ error: 'This model does not offer that effort. Choose Auto or another level.' });
        const system = typeof d.system === 'string' ? d.system : '', messages = d.messages.filter((m) => typeof m?.content === 'string').slice(-40).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
        if (this.queue.length >= LINE + (who ? 0 : 20) || this.running.size >= LINE + 20) return void say({ error: 'This machine has too much to do.' });
        if (who && [...this.running.values()].filter((j) => j.who === who).length >= EACH) return void say({ error: `That is too much at once for a model of somebody else’s: ${EACH} questions of yours are waiting already.` });
        if (who && messages.reduce((n, m) => n + m.content.length, system.length) > LETTERS) return void say({ error: 'That is too long for a model of somebody else’s.' });
        job.run = async () => {
          let part = '', mind = '', timer = null; const talk = {};
          const push = () => {
            timer = null; const t = part, h = mind; part = mind = '';
            if (job.follow) { job.text += t; job.thoughts += h; }
            if (h && !job.stop.signal.aborted) say({ h });
            if (t && !job.stop.signal.aborted) say({ t });
          };
          // The owner can stop lending while this question waits for its turn,
          // or before another part of the answer is requested.
          const check = () => {
            job.stop.signal.throwIfAborted();
            const now = this.routes.get(d.model);
            if (!now || now.near !== r.near || !allowed(from.by, now) || !allowed(from.by, r)) throw Error('That model is no longer available to you.');
            if (d.effort !== undefined && !accepts(now, d.effort)) throw Error('This model no longer offers that effort. Choose Auto or another level.');
          };
          const beforeSend = refresh || r.checkSaved ? async () => { await Promise.all([refresh?.(), r.checkSaved?.()]); check(); } : check;
          try {
            if (beforeSend === check) check(); else await beforeSend();
            const out = await r.think({ system, messages, effort: d.effort, signal: job.stop.signal, talk, beforeSend, onText: (t) => { part += t; timer ??= setTimeout(push, 60); }, onThought: (h) => { mind += h; timer ??= setTimeout(push, 60); } });
            clearTimeout(timer); push(); job.result = { done: true, text: out.text ?? (job.follow ? job.text : undefined) };
          } catch (e) { job.result = { error: e.message, ...(e.why && { why: e.why }) }; }
          finally { clearTimeout(timer); clearInterval(job.beat); talk.end?.(); }
          if (job.stop.signal.aborted) return;
          if (job.follow) expire(job);
          job.text = job.thoughts = ''; await say(job.result);
        };
        job.beat = setInterval(() => say({ t: '' }), 15_000);
        this.running.set(k, job); this.queue.push(job); this.next();
      }),
      space.on('say:unthink', (d, from) => {
        if (typeof d?.id !== 'string') return;
        const j = this.running.get(key(from, d.id));
        // A tab that cannot reattach can cancel its previous session's turn,
        // but not one already claimed by a different session of the device.
        if (j?.space === space && (j.sid === from.sid || (j.follow && typeof d.previous === 'string' && (j.sid === null || j.sid === d.previous)))) this.drop(j.k);
      }),
      space.on('left', (sid) => {
        for (const j of this.running.values()) if (j.space === space && j.sid === sid) {
          if (!j.follow) this.drop(j.k);
          else { j.sid = null; expire(j); }
        }
      })];
    return () => {
      for (const off of offs) off();
      for (const j of this.running.values()) if (j.space === space) this.drop(j.k);
    };
  }
  revoke(space, kind) {
    for (const job of this.running.values()) if (job.space === space && job.who && job.kind === kind) { job.refuse(); this.drop(job.k); }
  }
  drop(k) { const j = this.running.get(k); if (!j) return; clearInterval(j.beat); clearTimeout(j.expiry); j.stop.abort(); this.queue = this.queue.filter((x) => x !== j); this.running.delete(k); }
  /** Whose turn it is: its owner's first. The others take turns, so nobody waits behind everything that one of them has asked. */
  whoseTurn() { const rank = (j) => (j.who === null ? -1 : this.turns.get(j.who) ?? 0), j = this.queue.reduce((a, b) => (rank(b) < rank(a) ? b : a)); this.queue.splice(this.queue.indexOf(j), 1); if (j.who !== null) this.turns.set(j.who, ++this.n); return j; }
  next() { while (this.busy < this.together && this.queue.length) { const j = this.whoseTurn(); this.busy++; j.run().finally(() => { this.busy--; if (!j.follow && this.running.get(j.k) === j) this.running.delete(j.k); this.next(); }); } }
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
