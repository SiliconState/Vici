// One running piece, seen from outside: a sealed frame, a private line to it, and nothing else. What it asks for goes through the host.
import { inputFor } from './inputs.mjs';
import { breaksBoard } from './guide.mjs';
import { BASE } from './theme.mjs'; import { weave } from '../core/text.mjs';
const kindOf = (id) => { const i = id.indexOf(':'); return i < 0 ? id : id.slice(0, i); };

/** Whether this browser can itself forbid a frame to take the keyboard from somebody who is typing elsewhere. The others have to rely on the manners in runtime.js. */
const STAYS = globalThis.document?.featurePolicy?.features?.().includes('focus-without-user-activation') ? "; focus-without-user-activation 'none'" : '';

/** Whether the browser itself knows that somebody has pressed something on this page, in whatever frame, a few seconds ago at most. */
const pressed = () => globalThis.navigator?.userActivation?.isActive !== false;
/** Only loads something. What a new version shows may hang on that, so it may do it while it is being tried out: for a site, the person is asked in any case. */
export const readsSite = (o) => /^(get|head)$/i.test(o?.method ?? 'get') && o?.body == null && !Object.keys(o?.headers ?? {}).length;
const reads = (m) => m.do === 'fetch' && readsSite(m.args?.[1]);

/** What a tool keeps for one person, with what it has just said of it. What it had in localStorage goes by the single name, and null means that it is gone. */
export const addKept = (was, v) => ({ ...was, ...v, ...((was?.$box || v?.$box) && { $box: { ...was?.$box, ...v?.$box } }) });
/** What reaches others, or costs something. */
const ACTS = new Set(['say', 'ask', 'run', 'open', 'save', 'build', 'hand', 'place', 'close', 'style', 'rename', 'large', 'use']);
/** What a copy that is only being tried out does not do either: a version that fails must not have asked, fetched, kept or shown anything. */
const HOLDS = new Set([...ACTS, 'fetch', 'file', 'panel', 'show', 'aim', 'stop']);
/** What one holds back that somebody only looks at: that, and what is typed in it for everybody. */
const QUIET = new Set([...ACTS, 'type']);
/** What changes something here, or tells the others. Of a canvas as it was, nothing does. */
const CHANGES = new Set(['say', 'run', 'hand', 'file', 'close', 'style', 'rename', 'use']), BACK = 'You are looking back. Come back to now first.', BAR = '_piece:bar';

export class Frame {
  /** `piece` is { id, name, code, libs }. A trial is a hidden copy: what it writes, asks for or tells anybody is held back until it is accepted. A quiet one stands in the tool's place but is not saved yet: what it
   * writes, asks a model or tells the others by itself is held back until somebody touches it, or every pause in writing its code would cost something.
   * One for `later` has its place already, and starts when go() says so. One of the `past` is there while somebody looks back, or they have typed in it then: nothing of it gets into the canvas of now.
   * `from`: who wrote the code that runs in here, in which change. What somebody has allowed holds for that, and not for whoever has changed the tool since. */
  constructor(host, piece, { trial = false, poke = false, quiet = false, later = false, past = false } = {}) {
    Object.assign(this, { host, id: piece.id, name: piece.name, code: piece.code, libs: piece.libs ?? null, lent: null, pins: {}, from: trial ? { by: host.space?.me.pub ?? null, change: 'mine' } : piece.from ?? host.author?.(piece.id) ?? { by: null, change: null }, trial, poke, quiet, later, past, waits: trial || quiet ? [] : null, sent: null, problems: [], held: [], feeds: new Set(), kinds: new Set(), doing: null, contained: null, dead: false, out: {}, based: new Map(), knew: new Set(), timer: null, wrote: [], going: new Set(), behind: false, lastInput: 0, busy: 0, pressed: 0, grabs: 0, grabbed: 0, looks: new Map(), n: 0, back: (n) => n });
    this.made = Date.now(); this.shown = new Promise((ok) => { this.show = ok; });
    this.el = document.createElement('iframe');
    Object.assign(this.el, { title: piece.name, allow: 'autoplay *; gamepad *; clipboard-write *' + STAYS, tabIndex: -1, tool: this }); this.el.setAttribute('aria-hidden', 'true'); // until it has its place (see settle), neither Tab nor a screen reader leads into what nobody can see
    if (host.boxed) this.el.setAttribute('sandbox', 'allow-scripts allow-forms');
    this.start = (e) => { const to = this.el.contentWindow; if (!to || e.source !== to || !e.data?.sealed || this.port) return; /* one that waits for its turn has no window yet, and what a window said that has gone since comes from none: these two are not the same */ const c = new MessageChannel(); this.port = c.port1; this.heard = Date.now(); this.port.onmessage = ({ data }) => { try { this.hear(data); } catch (x) { console.error(x); } }; to.postMessage({ piece: true }, '*', [c.port2]); };
    addEventListener('message', this.start);
    this.heard = Date.now(); this.tries = 0; this.began = new Promise((ok) => { this.begin = ok; }); if (!later) this.go();
  }
  go() { this.later = false; this.made = this.heard = Date.now(); this.el.src = this.host.frameUrl; this.again(); }
  /** The page that makes frames may still be waking up, and then an error is loaded in its place: that is tried again soon. One that is still loading is
   * left alone, because starting over would throw away what has arrived. Each try is a frame of its own, so a late word from an earlier one is not taken for its. */
  again() {
    const el = this.el, next = () => {
      if (this.port || this.dead || this.el !== el) return; if (++this.tries > 4) { this.trouble('This browser could not start it in a sealed frame.'); return this.show(null); }
      this.el = el.cloneNode(); this.el.tool = this; el.replaceWith(this.el); this.again();
    };
    el.addEventListener('load', () => { if (this.dead || this.el !== el) return; clearTimeout(this.watch); this.watch = setTimeout(next, 1000 * 2 ** this.tries); }); this.watch = setTimeout(next, 20_000);
  }
  /** What it drew, or nothing once it has had its code for this long. The time it waits to be started is not held against it. */
  drawn(ms) { return Promise.race([this.shown, this.began.then(() => new Promise((r) => setTimeout(r, ms, null)))]); }
  post(m) { this.port?.postMessage(m); }
  /** Gives it the keyboard. */
  give() { this.host.goTo(this.el); }
  trouble(text, line = null) { const p = { text: String(text).slice(0, 500), line: line ? this.back(line) : null, doing: this.doing }; if (this.problems.length < 30) this.problems.push(p); this.host.trouble(this, p); }
  /** `linger`: what it shows stays that long under what takes its place, so that nothing blinks. */
  close(linger = 0) { if (this.host.capture?.frame === this) this.host.capture.stop(); this.host.starting?.(this, false); clearTimeout(this.timer); this.timer = -1; if (!this.trial && !this.dead) this.flush(); this.dead = true; // what it wrote last is still saved
    this.modelCalls?.abort(); this.toolRequests?.abort(); this.activity?.cancel.abort();
    for (const finish of this.looks?.values() ?? []) finish(null);
    this.looks?.clear();
    clearTimeout(this.watch); for (const card of this.questions ?? []) card.no(); removeEventListener('message', this.start); for (const job of this.spreads ?? []) job.stop(); this.port?.close(); if (linger) { this.el.style.pointerEvents = 'none'; /* a press is meant for the one that takes its place */ setTimeout(() => this.el.remove(), linger); } else this.el.remove(); this.show(null); }

  async become() {
    this.begin(); const { host } = this, ready = await host.dressed(this); // libraries put in, or a reason why not
    if (this.dead) return;
    for (const p of ready.problems) this.trouble(p);
    const records = {};
    for (const kind of host.state.kinds().keys()) if (!host.hidden(kind) && this.names(kind)) { records[kind] = host.rows(kind); this.kinds.add(kind); }
    if (!this.trial && !this.quiet) host.starting(this, true); this.post({ become: { code: ready.code, base: BASE, id: this.id, name: this.name, me: host.meFor(), records, kept: host.keptFor(this.id), theme: host.theme, column: host.narrow || host.large.id === this.id, trial: this.trial, finds: !!host.onFind } }); if (host.large.id === this.id) this.post({ large: true });
  }
  /** Whether the code speaks of this kind: then its records are there from the first line. Others come when asked for. */
  names(kind) { return ["'", '"', '`'].some((q) => this.code.includes(q + kind)); }

  hear(m) {
    if (this.dead) return;
    const { host } = this; this.heard = Date.now(); if (m.pong) return;
    if (m.hello) { if (this.contained !== null) return; this.contained = m.hello.contained === true; return host.mayRun(this).then((yes) => { if (yes) this.become(); }); }
    if (m.shown) { host.starting(this, false); this.seen = m.shown; if (!this.trial) host.suspect = this.id; return this.show(m.shown); }
    if ('doing' in m) { this.doing = m.doing; return; }
    if (m.trouble) return this.trouble(m.trouble, m.line);
    if (m.answer) { this.looks.get(m.answer)?.(m.value); return this.looks.delete(m.answer); }
    if (this.poke) return this.pretend(m);
    if (m.at) return host.pointer(this, m.at);
    if ((m.finger || m.down) && (this.trial || this.dock === 'back' || this.dock === 'over')) return m.finger && !this.trial ? host.sink() : null; // nobody can press what is out of sight or see-through, whatever the browser says
    if (m.finger) { this.pressed = Date.now(); if (!this.dock) host.went = this.pressed; return; } // it may only scroll past, but the view is theirs now
    if ('left' in m) return host.backTo(this.el, this, Math.min(m.left, Date.now() - this.pressed), m.key && 'key');
    if (m.has) { host.holds = this; return host.backAgain(); }
    if (m.lead) return host.leadTo(this, m.lead);
    if (Array.isArray(m.homeless)) return host.homeless(this, m.homeless);
    if (m.down) { this.pressed = Date.now(); this.touched(); if (this.quiet) this.free(); host.suspect = this.id; host.onHand?.(); return host.focus(this.id); }
    if ('typing' in m) { this.busy = Date.now(); if (host.looking && this.id !== BAR) this.past = true; host.typing(this); if (m.typing !== true) return; this.touched(); if (this.quiet) this.free(); return; } // not true: letters came, and nobody has pressed anything
    if (m.wheel) return host.wheel(this, m.wheel);
    if (m.key) return host.key(m.key, this);
    if (m.grab || m.drag || m.drop) return host.grab(this, m);
    if (Array.isArray(m.take)) return this.trial ? null : host.take(m.take.filter((x) => x instanceof Blob), m.on && host.fromPiece(this, m.on), !!m.on && this.code === host.kit?.files.code);
    if (m.do) return this.does(m);
  }
  /** Somebody has pressed something in it, or typed. It says so itself, and the browser is asked whether that can be: of a finger it may know a moment later. Much hangs on it, such as whether a file may be saved without a question. */
  async touched() { const at = Date.now(); for (const ms of [0, 40, 200, 500]) { if (ms) await new Promise((r) => setTimeout(r, ms)); if (pressed()) { this.lastInput = Math.max(this.lastInput, at); return; } } }
  /** In a copy that is only being tried out, everything a person would be asked for is answered with something harmless. */
  pretend(m) {
    if (m.do === 'need') return this.need(m.args[0]);
    if (m.do === 'feed') return this.feed(...m.args);
    if (m.do === 'ask') return this.post({ answer: m.id, value: m.args[1]?.json ? '{}' : 'Words from the model.' });
    if (m.do === 'run' && !this.host.linux) {
      const error = 'No Linux here. Use JavaScript instead of space.run.';
      this.unavailable = error; this.trouble(error); return this.post({ answer: m.id, error });
    }
    if (m.do === 'run') return this.post({ answer: m.id, value: { ok: true, output: '' } }); if (m.do === 'spread' || m.do === 'unspread') return this.does(m);
    if (m.do === 'fetch') return this.post({ answer: m.id, value: { status: 200, headers: { 'content-type': 'application/json' }, body: '{}' } });
    if (m.do === 'file') return this.post({ answer: m.id, value: 'file:try' });
    if (m.do === 'type') return this.post({ answer: m.id, value: { text: String(m.args?.[2] ?? ''), wait: 300 } });
    if (m.do === 'bytes' && this.host.state.get(String(m.args?.[0]))) return this.does(m); // only looked at
    // Clicks in the disposable copy count for drift checks, never for publication.
    if (m.do === 'set') {
      if (this.trial) this.write(m.id, m.args?.[0], m.args?.[1]);
      return;
    }
    if (m.id) this.post({ answer: m.id, value: null });
  }

  does(m) {
    if (this.trial && m.do === 'run' && !this.host.linux) return this.pretend(m);
    if (this.trial && m.do === 'say') return; if (this.waits && (this.trial ? HOLDS : QUIET).has(m.do) && !(this.trial && reads(m))) return void (this.waits.length < 300 && this.waits.push(m)); const a = Array.isArray(m.args) ? m.args : [], { host } = this, answer = (run) => Promise.resolve().then(run).then((value) => this.post({ answer: m.id, value }), (e) => this.post({ answer: m.id, error: String(e?.message ?? e), name: e?.name }));
    if (host.looking && (CHANGES.has(m.do) || (m.do === 'fetch' && !reads(m)))) { if (m.do !== 'say') return void answer(() => { host.refused(BACK); throw Error(BACK); }); if (this.past) return; } // what runs on from now may still say where it is
    switch (m.do) {
      case 'set': return this.write(m.id, a[0], a[1], m.watching);
      case 'type': return void (this.sent = this.type(m.id, ...a));
      case 'caret': return this.trial ? null : host.caretFor(this, ...a);
      case 'untype': return this.trial ? null : host.untypeFor(this, String(a[0]), String(a[1]), a[2] === true);
      case 'need': return this.need(a[0]);
      case 'feed': return this.feed(a[0], a[1]);
      case 'unthink':
        if (this.activity?.id === a[0]) {
          this.activity?.cancel.abort(); this.activity = null; this.thinking = null;
        }
        return;
      case 'keep': return void (this.trial ? (this.keptHere = addKept(this.keptHere, a[0])) : this.past && this.id !== BAR ? null : host.keepFor(this.id, a[0], this));
      case 'say': return host.sayFor(this, a[0], a[1]);
      case 'ask': return answer(() => host.askFor(this, String(a[0]), a[1] ?? {}, (part) => this.post({ answer: m.id, part })));
      case 'run': return answer(() => host.runFor(this, String(a[0])));
      case 'spread': return answer(() => {
        const part = (got, how) => this.post({ answer: m.id, part: { got, ...how } });
        const job = host.together.spread(this, a[0], a[1], a[2], part, a[3] === true);
        const timer = Number.isFinite(a[4]) && a[4] > 0 ? setTimeout(() => job.stop(), a[4]) : null;
        (this.spreading ??= new Map()).set(m.id, job);
        return job.finally(() => { clearTimeout(timer); this.spreading.delete(m.id); });
      });
      case 'unspread': return this.spreading?.get(a[0])?.stop();
      case 'cancelInput': if (host.capture?.frame === this && host.capture.request === a[0]) host.capture.stop(); return;
      case 'input': return inputFor(this, a[0] === true, a[1], m.id).then((value) => {
        try { this.port.postMessage({ answer: m.id, value }, [value.pipe]); }
        catch { value.pipe.close(); if (host.capture?.frame === this && host.capture.request === m.id) host.capture.stop(); }
      }, (e) => this.post({ answer: m.id, error: e.message, name: e.name }));
      case 'fetch': return answer(() => host.fetchFor(this, String(a[0]), a[1] ?? {}));
      case 'open': return host.openFor(this, String(a[0]));
      case 'file': return answer(() => host.addFor(this, a[0], String(a[1] ?? 'file')));
      case 'bytes': return answer(() => host.space.files.open(String(a[0])));
      case 'save': return void host.saveFor(this, String(a[0])).catch((e) => host.note(e.message));
      case 'build': return answer(() => host.buildFor(this, String(a[0]), a[1], a[2] === true, Number.isFinite(a[3]) ? a[3] : null));
      case 'hand': return answer(() => host.work.hand(this, a[0], a[1]));
      case 'stop': return host.stopWork(a[0], this);
      case 'panel':
        if (a[0] === 'claude') {
          if (!this.trial && this.id === BAR && host.ours(this.code) && host.works[0]?.why === 'claude' && pressed()) host.onClaude?.();
          return;
        }
        if (String(a[0]).startsWith('steer:') && (this.id !== BAR || !host.ours(this.code))) return;
        return host.panel(a[0]);
      case 'large': return answer(() => host.largeFor(this, a[0] === true));
      case 'place': return answer(() => host.placeFor(this, String(a[0]), a[1]));
      case 'close': return answer(() => host.closeFor(this, String(a[0])));
      case 'show': return answer(() => host.show(String(a[0])));
      case 'aim': return answer(() => host.aimFrom(this, a[0]));
      case 'use': return answer(() => host.useFor(this, String(a[0])));
      case 'style': return answer(() => host.styleFor(this, a[0]));
      case 'rename': return answer(() => host.renameFor(this, String(a[0])));
    }
  }
  need(kind) { if (typeof kind !== 'string' || this.kinds.has(kind)) return; this.kinds.add(kind); this.post({ kind: [kind, this.host.hidden(kind) ? [] : this.host.rows(kind)] }); }
  feed(what, id) {
    if (typeof what !== 'string') return;
    if (what === 'thinking') {
      this.activity?.cancel.abort(); this.thinking = null;
      const activity = this.activity = { id, cancel: new AbortController() };
      return void this.host.thinkingFor(this, activity).catch(() => {
        if (this.activity === activity) this.post({ feed: ['thinking', [], id] });
      });
    }
    this.feeds.add(what); this.sendFeed(what, this.host.feedOf(what));
  }
  /** Only the stock bar needs private requests, to restore them for the person
   * who typed them. Other tools can publish anything in their work feed. */
  sendFeed(what, value) {
    if (what === 'work' && value?.list) {
      if (this.id !== BAR || !this.host.ours(this.code)) value = { ...value, list: value.list.filter((w) => !w.mine) };
      else {
        const first = value.list.find(w => w.on) ?? value.list[0];
        const own = first && this.host.works.find(w => w.id === first.id);
        if (own?.resolved || (own?.on && own.localStatus)) value = { ...value, list: value.list.map(w => w !== first ? w :
          { ...w, state: own.localStatus ?? w.state, resolved: own.resolved }) };
      }
    }
    this.post({ feed: [what, value] });
  }

  /** The first write goes at once; a run of them goes together a few times a second, as one change. `was`: what the texts in it were made from. */
  write(n, v, was, watching = false) {
    const { host } = this, bad = host.wrongWrite(v);
    if (bad) { this.trouble(bad); return this.post({ saved: n, records: Object.keys(Object(v)).map((id) => [id, host.row(id)]) }); }
    if (host.looking && !this.trial) { if (Date.now() - this.lastInput < 1500) host.refused(BACK); return this.post({ saved: n, records: Object.keys(v).map((id) => [id, host.row(id)]) }); }
    if (this.trial || this.quiet) return void this.held.push([v, was, n]);
    // A later press must not turn a pending automatic update into a manual one.
    const automatic = watching || (!this.pressed && !this.lastInput);
    if (this.automatic !== automatic && this.timer) this.flush();
    this.automatic = automatic;
    for (const [id, fields] of Object.entries(v)) { for (const f of Object.keys(fields)) { const k = `${id}|${f}`, x = was?.[id]?.[f]; if (typeof x !== 'string' && typeof x !== 'boolean') this.based.delete(k); else if (!(f in (this.out[id] ?? {}))) this.based.set(k, x); } this.out[id] = { ...this.out[id], ...fields, ...(this.out[id]?.$gone === true && !('$gone' in fields) && { $gone: false }) }; }
    for (const id of Object.keys(v)) if (host.space.state.get(id)) this.knew.add(id); else this.knew.delete(id);
    this.upto = n;
    if (!this.timer) { this.flush(); this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 300); }
  }
  async flush() {
    const v = this.out, n = this.upto, was = this.based, automatic = this.automatic; if (!Object.keys(v).length) return; this.out = {}; this.based = new Map(); const { knew } = this; this.knew = new Set(); // those that were still there when the tool wrote this: if somebody takes one away before it is written, it stays away
    if (!this.calm()) return;
    if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 300);
    const told = new Map(Object.keys(v).map((id) => [id, 0])); this.going.add(told); // until this is saved the tool goes by what it wrote. If somebody else changes the same meanwhile, it has to be told once more
    // What others typed in a text meanwhile, and the tool did not know of yet, stays: right before it is written, both are put together
    const both = () => {
      for (const [k, x] of was) {
        const i = k.lastIndexOf('|'), id = k.slice(0, i), f = k.slice(i + 1), state = this.host.space.state;
        if (typeof x === 'boolean') {
          // A bound checkbox is not a request to recreate a deleted record
          // or turn somebody's replacement text back into a boolean.
          if (typeof v[id]?.[f] === 'boolean' && typeof state.get(id)?.[f] !== 'boolean') {
            delete v[id][f]; if (!Object.keys(v[id]).length) delete v[id];
            told.set(id, 2);
          }
          continue;
        }
        const now = state.value(id, f);
        if (typeof now !== 'string' || typeof v[id]?.[f] !== 'string' || now === x) continue;
        const { text } = weave(x, v[id][f], now);
        if (text !== v[id][f]) { v[id][f] = text; told.set(id, 2); }
      }
      // A watcher can fire after publication, including on another computer
      // starting this revision. Check automatic writes against the shared
      // starter Board at the head of the queue, not a private view of it.
      const { kit, space } = this.host;
      if (automatic && kit?.board && breaksBoard([v], (id) => space.state.get(id)) &&
          space.state.get('_piece:board')?.code === kit.board) {
        this.host.refused(`${this.name} tried to move a card to an unknown Board column. That change was not saved.`);
        return false;
      }
      return Object.keys(v).length > 0;
    };
    const done = await this.host.space.set(v, this.name, true, both, knew).catch((e) => { this.trouble('Not saved: ' + e.message); if (!this.host.space.may('set', v)) this.host.refused(e.message); return null; }); this.going.delete(told);
    const again = [...told].filter(([, times]) => done === null || times > 1); this.post({ saved: n, ...(again.length && { records: again.map(([id]) => [id, this.host.row(id)]) }) });
  }
  /** Whether it may go on writing. One that writes and writes while nobody touches it may not. */
  calm() {
    const now = Date.now(); this.wrote = this.wrote.filter((t) => now - t < 20_000); this.wrote.push(now);
    if (this.wrote.length > 50 && now - this.lastInput > 20_000) { this.trouble('It keeps changing records by itself, over and over, so its changes are no longer saved. Do not call space.set, add or remove inside space.watch.'); this.stuck = true; }
    return !this.stuck;
  }
  /** Something was typed in a text that others may be typing in too. The answer is the text as it is by then. */
  async type(n, id, f, text, was, caret, unknown) {
    const { host } = this; if (typeof id !== 'string' || typeof f !== 'string' || typeof text !== 'string') return; const bad = f[0] === '$' || f === 'id' ? 'That is not a field.' : host.wrongWrite({ [id]: { [f]: text } });
    if (this.trial && !bad) { this.held.push([{ [id]: { [f]: text } }, { [id]: { [f]: was } }, n]); return this.post({ answer: n, value: { text, wait: 300 } }); }
    if (this.out[id]) this.flush(); // what it wrote before that comes first: it may be the record itself
    try { if (bad) throw Error(bad); if (!this.calm()) throw Error('stuck'); if (!(host.looking && this.past)) await host.space.type(id, f, text, { was: typeof was === 'string' ? was : null, caret: Number.isInteger(caret) ? caret : null, why: this.name, unknown: unknown === true }); this.post({ answer: n, value: { text: host.textOf(id, f), wait: !host.company() ? 900 : [...host.carets.values()].some((c) => c.id === id && c.f === f) ? 300 : 700 } }); }
    catch (e) { if (e.message !== 'stuck') this.trouble('Not saved: ' + e.message); if (!host.space.may('set', { [id]: {} })) host.refused(e.message); this.post({ records: [[id, host.row(id)]] }); this.post({ answer: n, error: e.message }); }
  }
  /** Records changed, by anyone. */
  tell(ids) {
    for (const told of this.going) for (const id of ids) if (told.has(id)) told.set(id, told.get(id) + 1);
    for (const kind of new Set(ids.map(kindOf))) if (!this.kinds.has(kind) && !this.host.hidden(kind) && this.names(kind)) this.need(kind); // of a kind that was not there yet when the tool started
    const list = ids.filter((id) => this.kinds.has(kindOf(id))).map((id) => [id, this.host.row(id)]); if (list.length) this.post({ records: list });
  }
  whole() { const out = {}; for (const kind of this.kinds) out[kind] = this.host.hidden(kind) ? [] : this.host.rows(kind); this.post({ whole: out }); }
  request(what, most = 3000, more = {}) {
    if (this.dead) return Promise.resolve(null);
    const n = 'q' + ++this.n;
    return new Promise((ok) => {
      const timer = setTimeout(() => { this.looks.delete(n); ok(null); }, most);
      this.looks.set(n, (value) => { clearTimeout(timer); ok(value); });
      this.post({ [what]: n, ...more });
    });
  }
  look() { return this.request('look'); }
  /** Only after layout: replace the example feed with a real subscription.
   * An unsaved preview stays quiet until somebody touches it. */
  activate(preview) {
    this.trial = false;
    this.quiet = preview;
    this.from = this.host.author?.(this.id) ?? this.from;
    this.post({ real: true });
    if (this.activity) this.feed('thinking', this.activity.id);
    if (preview) { for (const m of this.waits.splice(0)) this.does(m); }
    else this.free();
    if (this.keptHere) this.host.keepFor(this.id, this.keptHere, this);
  }
  free() { this.quiet = false; const w = this.waits ?? []; this.waits = null; for (const m of w) this.does(m); for (const [v, was, n] of this.held.splice(0)) this.write(n, v, was, true); }
}
