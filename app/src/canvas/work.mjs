// These controls live outside the pieces. The person who sees a question answers for exactly the step they saw.
import { el } from './canvas.mjs';
import { shortId } from '../core/space.mjs';
import { always, answer, homeId, isHome, machine, outcome, proposal, request as jobRequest, requested, signer, trouble, validTime, waiting, written, yesId } from '../core/jobs.mjs';

const words = (v) => typeof v === 'string' ? v : '';
const small = (textContent) => el('p', { className: 'small', textContent });
const label = (text, control) => el('label', { className: 'pick' }, el('span', { className: 'grow', textContent: text }), control);
const option = (value, textContent) => el('option', { value, textContent });
const names = (state) => state.list('_agent').filter((a) => words(a.name).trim());
const note = (e) => e?.message || 'That could not be saved.';
const site = (url) => { try { return new URL(url).host; } catch { return 'a site'; } };
/** Exactly what will go out, with nothing in it that hides or turns round what comes after. */
const bare = (s) => String(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const request = ({ do: act, what: w }) => bare(act === 'get' ? w.url : [`${w.method ?? 'POST'} ${w.url}`, ...Object.entries(w.headers ?? {}).map(([k, v]) => `${k}: ${v}`), ...(w.body ? ['', w.body] : [])].join('\n'));
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** What an agent did, in words. */
const DID = {
  think: () => 'Thinks about the next step', look: (w, out) => `Looked at “${w.kind}”${w.find ? ` for “${w.find}”` : ''}${Array.isArray(out) ? `: ${count(out.length, 'record')}` : ''}`, write: (w) => `Wrote ${count(Object.keys(w.records ?? {}).length, 'record')}`,
  make: (w, out) => `${typeof out === 'string' ? 'Did not make' : 'Made'} “${w.name}”`, get: (w, out, ok) => `${ok ? 'Read' : 'Wants to read'} a page on ${site(w.url)}`, send: (w, out, ok) => `${ok ? 'Sent' : 'Wants to send'} something to ${site(w.url)}`, ask: (w) => `Asked: ${w.question}`, wait: (w) => `Waited ${count(w.minutes, 'minute')}`, done: () => 'Finished',
};
const NOT = { unknown: 'nobody knows whether it went through', failed: 'did not work' };
export const did = (r) => { let s; try { s = DID[r.do](r.what ?? {}, r.out, r.state === 'done'); } catch { s = words(r.do) || 'A step'; } return `${r.n}. ${s}${r.do !== 'think' && NOT[r.state] ? ` (${NOT[r.state]})` : ''}`; };

export class Work {
  constructor(sheet) {
    const { space, canvas } = sheet; Object.assign(this, { sheet, canvas, space });
    const update = () => {
      for (const w of canvas.works) if (w.job) {
        const j = space.state.get(w.id), { over, says } = j ? outcome(space.state, j) : { over: true, says: '' };
        Object.assign(w, { on: !over, state: says || words(j?.state), says, ok: j?.state === 'done' });
      }
      canvas.tellAll('work'); this.questions();
    };
    space.on('change', (ids) => { if ([...ids].some((id) => id[0] === '_')) update(); });
    // The machine owns the job. Rebuild the controls from the original signed
    // request, not from mutable fields, and never issue a second handoff.
    for (const j of space.state.list('_job')) {
      const first = jobRequest(space.state, j.id), original = first?.v?.[j.id];
      if (first?.by !== space.me.pub || typeof original?.ask !== 'string' || outcome(space.state, j).over) continue;
      const name = words(space.state.get(original.to)?.name) || 'Agent';
      this.follow(j.id, name, `@${name} ${original.ask}`, null, first.at);
    }
    space.on('people', () => this.questions()); update();
  }
  /** Who this is as a person, also on a phone of theirs. */
  get me() { return this.space.self(this.space.me.pub); }
  follow(id, model, text, frame, at = Date.now()) {
    this.canvas.addWork({ id, text, job: true, frame, state: 'Waiting', on: true, model, at, stop: { abort: () => this.stop(id) } });
  }
  stop(id) {
    // Check inside the write queue: the answer can arrive after the click.
    return this.canvas.put({ [id]: { state: 'stopped', says: 'Stopped.', ended: Date.now() } }, 'Stopped a job', false, () => {
      const { state } = this.space, job = state.get(id);
      return job && !outcome(state, job).over;
    });
  }

  /** Which agent the words are for, and what is left of them then. */
  meant(text) { const rest = text.slice(1), a = names(this.space.state).filter((a) => rest.toLowerCase().startsWith(a.name.toLowerCase()) && /^\s/.test(rest.slice(a.name.length))).sort((a, b) => b.name.length - a.name.length)[0]; return a ? { name: a.name, text: rest.slice(a.name.length).trim() } : null; }
  /** The bar itself is a piece. Only the original bar gets to pass on what the person just typed without asking twice. */
  async request(frame, text) {
    try {
      const match = this.meant(text);
      const stock = frame.id === '_piece:bar' && this.canvas.ours(frame.code) && Date.now() - frame.lastInput < 5000;
      if (!match) { // not an agent: then it may be for the people here
        const approval = stock ? {} : await this.canvas.allow(frame, 'say', { title: `Let “${frame.name}” write to everyone in your name?`, text: text.slice(0, 400) });
        if (await this.canvas.chat?.speak(text, approval.check)) return { ok: true, says: '', pieces: [] }; throw Error('Nobody here is called that. Start with @everyone, or with @ and the name of a person or an agent.');
      }
      const id = await this.hand(frame, match.name, match.text, stock);
      this.follow(id, match.name, text, frame); this.canvas.tellAll('work');
      return { ok: true, says: `Asked ${match.name}.`, pieces: [], id };
    } catch (e) {
      if (frame.id === '_piece:bar') return this.canvas.nothing(note(e), { text, piece: this.canvas.aim, typed: true });
      this.canvas.note(note(e)); return { ok: false, says: note(e), pieces: [] };
    }
  }
  /** `typed`: somebody wrote it themselves, in the bar or in the chat, and not a tool for them. The bar may be closed then, so `frame` may be null. */
  async hand(frame, name, text, typed = false) {
    const { canvas, space } = this, { state } = space, gone = () => (frame ? frame.trial || frame.dead || canvas.frames.get(frame.id) !== frame : !typed);
    if (canvas.looking) throw Error('You are looking back. Come back to now first.'); if (gone() || typeof name !== 'string' || typeof text !== 'string' || !text.trim()) throw Error('Give an agent and a short job from a live piece.'); if (text.trim().length > 12000) throw Error(`That is ${text.trim().length.toLocaleString()} characters long. A job can have 12,000.`);
    const all = names(state), exact = all.find((a) => a.id === name), found = exact ? [exact] : all.filter((a) => a.name.toLowerCase() === name.toLowerCase());
    if (found.length !== 1) throw Error(found.length ? 'Two agents have that name. Use the agent id instead.' : 'No agent has that name.');
    const a = found[0], home = machine(state, a.on), problem = trouble(state, a, home?.owner), was = state.records.get(a.id).last;
    if (problem || !home || !state.get(a.on)) throw Error(problem || 'That machine is no longer here.');
    if (home.owner !== this.me && a.for !== 'all') throw Error('Only the agent’s owner may give it jobs.');
    const approval = !typed && await canvas.allow(frame, 'hand:' + a.id, { title: `Let “${frame.name}” give jobs to ${a.name}?`, text: `On ${home.name}, even after you leave. Everyone sees the job. First: ${text.slice(0, 400)}` });
    const id = '_job:' + shortId();
    const current = async () => {
      if (approval) await approval.check();
      return !gone() && !canvas.looking && state.records.get(a.id)?.last === was &&
        !!state.get(a.id) && !!state.get(a.on) && machine(state, a.on)?.owner === home.owner && !trouble(state, a, home.owner);
    };
    if (!await space.set({ [id]: waiting(a, text.trim(), this.me) }, `Asked ${a.name}`, true, current)) throw Error('That agent changed. Check it and try again.');
    return id;
  }
  homes() { return [...this.space.people.values()].filter((p) => isHome(p) && p.role !== 'out' && p.owner === this.me && this.space.state.get(homeId(p.pub))); }
  part() {
    const { sheet: s, space, canvas } = this, { state } = canvas, homes = this.homes(), agents = state.list('_agent').map((a) => ({ ...a, name: words(a.name) || '' }));
    const acts = !canvas.looking && space.may('set', { '_job:x': 1 }), edit = acts && space.may('set', { '_agent:x': 1 }), jobs = state.list('_job').reverse(), list = el('div', { className: 'list' }), ends = new Map(jobs.map((j) => [j.id, outcome(state, j)])), over = (j) => ends.get(j.id).over;
    if (!edit && !agents.length && !jobs.length) return null;
    for (const a of agents) {
      const home = machine(state, a.on), mine = edit && home?.owner === this.me, problem = trouble(state, a, home?.owner), free = home?.owner === this.me ? new Set(always(state, a, this.me).map((x) => x.site)).size : 0;
      list.append(el('div', { className: 'item' }, el('div', { className: 'grow' }, el('b', { textContent: a.name ? '@' + a.name : 'Unnamed agent' }), small(problem || `On ${home?.name}, for ${a.for === 'all' ? 'everyone' : home?.owner === this.me ? 'you' : canvas.nameOf(home?.owner)}.${a.every ? ' Has a schedule.' : ''}${free ? ` Goes to ${count(free, 'site')} without asking you.` : ''}`), mine && s.row(
        s.button('Change', () => this.edit(a)), s.button(a.off ? 'Resume' : 'Pause', () => canvas.put({ [a.id]: { off: !a.off } }, `${a.off ? 'Resumed' : 'Paused'} ${a.name}`)),
        s.button('Remove', () => canvas.put({ [a.id]: { $gone: true } }, `Removed ${a.name}`))))));
    }
    const recent = jobs.filter(over).slice(0, 6), rows = [...jobs.filter((j) => !over(j)), ...recent].map((j) => {
      const a = agents.find((v) => v.id === j.to), mine = j.by === this.me || machine(state, a?.on)?.owner === this.me || (this.me === space.me.pub && space.role === 'admin');
      const home = machine(state, j.on), owner = machine(state, a?.on)?.owner, { says } = ends.get(j.id);
      const status = { waiting: says || `Waiting for ${home?.name ?? 'its machine'}.`, working: `Step ${j.step} on ${home?.name ?? 'its machine'}`, asking: owner === this.me ? 'Needs your answer.' : `Needs an answer from ${canvas.nameOf(owner)}.`, failed: `It did not work out. ${says}` }[j.state] ?? says;
      return el('div', { className: 'item' }, el('div', { className: 'grow', style: 'overflow-wrap:anywhere' }, el('b', { textContent: `${a?.name || 'Job'} · ${words(j.ask).slice(0, 150)}` }),
        small(status), s.row(s.button('Steps', () => this.steps(j.id)), mine && acts && !over(j) && s.button('Stop', () => this.stop(j.id)))));
    });
    const active = jobs.filter(j => !over(j));
    const hint = active.some(j => j.state === 'asking') ? 'Needs an answer' : active.length ? `${active.length} in progress` : agents.length ? count(agents.length, 'agent') : 'None yet';
    return s.part('agents', 'Agents & jobs', hint, list, edit && (homes.length ? s.row(s.button('Add agent', () => this.edit())) : small('Add a machine to keep working after you leave.')),
      acts && agents.length > 0 && small(`In the bar, try “@${agents[0].name} list three ideas”.`), ...rows);
  }
  steps(id) {
    const { state } = this.canvas, j = state.get(id); if (!j) return;
    const steps = state.list('_step').filter((r) => r.job === id && Number.isInteger(r.n)).sort((a, b) => a.n - b.n);
    this.sheet.dialog(words(j.ask), !steps.length && small('Nothing has happened yet.'), ...steps.map((r) => el('details', {}, el('summary', { textContent: did(r) }),
      el('pre', { textContent: bare(JSON.stringify({ asked: r.what, came: r.out }, null, 2)) }))), outcome(state, j).over && el('p', { textContent: outcome(state, j).says }));
  }
  edit(a = {}) {
    const { sheet: s, space } = this, id = a.id ?? '_agent:' + shortId(), homes = this.homes();
    const name = el('input', { value: words(a.name), placeholder: 'Name', ariaLabel: 'Agent name', maxLength: 60 }), brief = el('textarea', { value: words(a.brief), placeholder: 'What is it here for?', ariaLabel: 'Brief', rows: 3, maxLength: 12000, style: 'width:100%;margin:8px 0' });
    const home = el('select', { ariaLabel: 'Machine' }, homes.map((p) => option(homeId(p.pub), p.name))), model = el('select', { ariaLabel: 'Agent model', style: 'max-width:70%' });
    const who = el('select', { ariaLabel: 'Takes jobs from' }, option('me', 'Only me'), option('all', 'Everyone'));
    if (a.on) home.value = a.on; who.value = a.for === 'all' ? 'all' : 'me'; const plan = new Map(), own = small('');
    model.onchange = () => { const yes = plan.has(model.value); own.hidden = !yes; own.textContent = plan.get(model.value) ?? ''; who.disabled = yes; if (yes) who.value = 'me'; };
    home.onchange = () => {
      const p = machine(space.state, home.value), models = new Map(); plan.clear();
      for (const live of space.present) if (live.by === p?.pub && Array.isArray(live.offers?.think)) for (const m of live.offers.think) if (typeof m?.id === 'string') { models.set(m.id, words(m.name) || m.id); if (m.own) plan.set(m.id, 'This model answers nobody but you. So it takes jobs from you alone.'); }
      const any = models.size > 0; for (const x of s.plans.all) if (x.by === p?.pub && x.how?.on) for (const m of x.how.models) { plan.set(m.id, 'This counts towards your ChatGPT plan, also while you are away. So it takes jobs from you alone.'); models.set(m.id, `${m.name}, your ChatGPT plan`); }
      if (words(a.model) && a.on === home.value && !models.has(a.model)) models.set(a.model, 'Last model (away)');
      model.replaceChildren(...(any || !models.size ? [option('', 'First available')] : []), ...[...models].map(([k, v]) => option(k, v))); // a plan is never taken without being chosen: with nothing else there, it is what the person sees and saves
      if (a.on === home.value && models.has(words(a.model))) model.value = a.model; model.onchange();
    }; home.onchange();
    const every = el('select', { ariaLabel: 'Schedule' }, option('', 'When asked'), option('minutes', 'Every few minutes'), option('at', 'Days of the week'));
    const minutes = el('input', { type: 'number', min: '1', max: '525600', value: a.every?.minutes || 60, ariaLabel: 'Minutes' });
    const at = el('input', { type: 'time', value: words(a.every?.at) || '08:00', ariaLabel: 'Time' }), here = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const zone = el('select', { ariaLabel: 'Time zone' }, [...new Set([a.every?.at && (words(a.every.zone) || 'UTC'), here].filter(Boolean))].map((z) => option(z, z.split('/').at(-1).replaceAll('_', ' ') + ' time')));
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => el('input', { type: 'checkbox', ariaLabel: d, checked: Array.isArray(a.every?.days) ? a.every.days.includes(i + 1) || (i === 6 && a.every.days.includes(0)) : i < 5 }));
    const task = el('textarea', { rows: 2, value: words(a.task), placeholder: 'What job each time?', ariaLabel: 'Scheduled task', style: 'width:100%', maxLength: 12000 });
    const schedule = el('div'); every.value = a.every?.at ? 'at' : a.every?.minutes ? 'minutes' : '';
    every.onchange = () => { schedule.replaceChildren(); if (every.value) schedule.append(every.value === 'minutes' ? label('Minutes', minutes) : el('div', {}, el('div', { className: 'pick' }, el('span', { className: 'grow', textContent: 'Time' }), at, zone), el('div', { className: 'days' }, days.map((box) => el('label', {}, box, el('span', { textContent: box.ariaLabel }))))), task); }; every.onchange();
    /** Where it goes without asking. Each can be taken back: then it asks again. */
    const free = el('div'), freely = () => {
      const all = new Map(); for (const x of a.id ? always(space.state, a, this.me) : []) { const k = `${x.do}|${x.site}|${x.by}`; all.set(k, { ...x, ids: [...(all.get(k)?.ids ?? []), x.id] }); }
      free.replaceChildren(...(all.size ? [small('Without asking you, it may:'), el('div', { className: 'list' }, [...all.values()].map((x) => el('div', { className: 'item' }, el('div', { className: 'grow', style: 'overflow-wrap:anywhere', textContent: `${x.do === 'send' ? 'Send to' : 'Read'} ${site(x.site)}${x.by === this.me ? '' : `, when ${this.canvas.nameOf(x.by)} asks`}` }), s.button('Take back', async () => { await this.canvas.put(Object.fromEntries(x.ids.map((id) => [id, { always: false }])), `${a.name} asks again about ${site(x.site)}`); freely(); }))))] : []));
    }; freely();
    const why = el('p', { className: 'small bad' });
    const save = s.button('Save agent', async () => {
      const time = every.value === 'minutes' ? { minutes: +minutes.value } : every.value === 'at' ? { at: at.value, zone: zone.value, days: days.flatMap((box, i) => box.checked ? [i + 1] : []) } : null;
      if (!name.value.trim() || !home.value || !validTime(time) || (time && !task.value.trim())) { why.textContent = 'Check the name, machine and schedule. A schedule needs a job.'; return; }
      save.disabled = true;
      try {
        await space.set({ [id]: { $gone: false, name: name.value.trim(), on: home.value, brief: brief.value.trim(), for: who.value, model: model.value || null, every: time, task: task.value.trim(), off: a.off === true } }, `Saved ${name.value.trim()}`);
        card.remove(); s.draw();
      } catch (e) { why.textContent = note(e); save.disabled = false; }
    }, 'primary');
    const card = s.dialog(a.id ? 'Change agent' : 'Add agent', label('Name', name), brief, label('Machine', home), label('Model', model), own, label('Takes jobs from', who), label('Schedule', every), schedule, free,
      small('Everyone sees the brief, jobs, requests and answers. Keep private details out.'), why, s.row(save)); name.focus();
  }

  /** Only show a card backed by the agent's signature. While it is open other work can arrive without losing an answer in progress. */
  question(j) {
    const { state } = this.space, { me } = this, a = state.get(j.to);
    if (!a || j.state !== 'asking' || machine(state, a.on)?.owner !== me || trouble(state, a, me) || !Number.isInteger(j.step) || !(j = requested(state, j, a, me))) return null; // as it was asked, whatever was written over it since
    const step = proposal(state, a, j, j.step, me);
    if (!step || !['get', 'send', 'ask'].includes(step.row.do) || signer(state, step.last, a.id, me) !== j.on || written(state, j.id, 'state') !== step.last || written(state, j.id, 'on') !== step.last || answer(state, step, me, j.on)) return null;
    return { j, a, step };
  }
  questions() {
    const asking = this.space.state.list('_job').filter((j) => j.state === 'asking').map((j) => this.question(j)).filter(Boolean);
    // One card per signed step, not per job or message arrival. Never rebuild
    // a sibling's text field when a question is answered or cancelled.
    const pending = this.pendingCards ??= new Map();
    const live = new Set(asking.map((q) => q.step.last));
    for (const [step, card] of pending) if (!live.has(step)) {
      card.remove(); pending.delete(step);
    }
    if (!asking.length) { this.group?.remove(); return; }
    const group = this.group ??= el('div', { className: 'agent-questions', role: 'group', ariaLabel: 'Agent questions' });
    for (const q of asking) if (!pending.has(q.step.last)) {
      const card = this.questionCard(q);
      pending.set(q.step.last, card); group.append(card);
    }
    if (!group.isConnected) this.canvas.cards.append(group);
  }
  questionCard({ j, a, step }) {
    const { sheet: s, canvas, space } = this, { row } = step, unknown = row.state === 'unknown', free = row.do === 'ask';
    const reply = el('textarea', { placeholder: 'Your answer', ariaLabel: 'Your answer', maxLength: 12000, style: 'width:100%' });
    const give = async (ok, always = false) => {
      if (ok === '') return reply.focus();
      // Stop or an answer from another tab may be ahead of us in the queue.
      const pending = () => {
        const current = space.state.get(j.id);
        return current && this.question(current)?.step.last === step.last;
      };
      const v = { ok, always, on: j.on, $question: step.last.id, $gone: false };
      if (!await space.set({ [yesId(j.id, j.step)]: v }, `Answered ${a.name}`, true, pending).catch((e) => canvas.note(note(e)))) this.questions();
    };
    const actions = s.row(s.button('Stop job', () => this.stop(j.id)), s.button('No', () => give(false)), free ? s.button('Answer', () => give(reply.value.trim()), 'primary') : unknown ? s.button('Yes, it went through', () => give(true), 'primary') : [s.button('Allow once', () => give(true), 'primary'), s.button(j.by === this.me ? 'Always for this site' : `Always, when ${canvas.nameOf(j.by)} asks`, () => give(true, true))]);
    const home = machine(space.state, j.on);
    return el('div', { className: 'card question' },
      el('b', { textContent: a.name }), small(`On ${home?.name}, for ${j.by === this.me ? 'you' : canvas.nameOf(j.by)}: ${words(j.ask).slice(0, 200)}`),
      el('p', { textContent: free ? row.what.question : unknown ? `Did this reach ${site(row.what.url)}? The line broke before it could tell. It is not sent again.` : row.do === 'send' ? `Wants to send this to ${site(row.what.url)}:` : `Wants to read a page on ${site(row.what.url)}:` }),
      free ? reply : el('pre', { textContent: request(row) }),
      small('Everyone in this canvas can see the answer.'), actions);
  }
}
