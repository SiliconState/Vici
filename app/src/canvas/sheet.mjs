// The host's own panel, under the name in the corner. No piece can draw over the name or change what it opens, so whatever
// happens on the canvas, this always gets you back.
import { FORMER, GET, HOUSE, NAME, SITE, SOURCE, VERSION } from '../name.mjs';
import { asBefore, findLink, letIn, linkOf, newSpace, readLink, withHints } from '../core/invite.mjs';
import { packFiles, verifyFiles } from './backup.mjs';
import { homesOf } from '../core/connect.mjs'; import { MEET } from '../core/meet.mjs'; import { homeOf } from '../core/jobs.mjs'; import { hereAt, isNear, parse } from '../core/near.mjs';
import { greet, handOver, readPair } from '../core/pair.mjs';
import { shortId } from '../core/space.mjs';
import { later, samePins } from '../core/state.mjs';
import { automatic, browserBlocks, canAutoApprove, powerName } from './permissions.mjs';
import { sourcesFor } from './sources.mjs';
import { relayServer } from '../core/relay.mjs';
import { reviewRecords } from './review.mjs';
import { importRecords } from './intake.mjs';
import { chooseTool, sendTool } from './handoff.mjs';
import { examplesFor, checkChange, checkConnection } from './checks.mjs';
import { el, listed, marksAll, toClipboard } from './canvas.mjs'; import { Floating } from './float.mjs'; import { choose, chosen } from './look.mjs'; import { houseLink } from './front.mjs'; import { ask } from './nearby.mjs'; import { mute } from './reach.mjs';
import { Code } from './code.mjs'; import { Find, LENS } from './find.mjs'; import { Chat } from './chat.mjs'; import { Work } from './work.mjs'; import { Loans } from './lend.mjs'; import { Choice } from './choose.mjs';
import { another } from './make.mjs'; import { SHELL } from './start.mjs'; import { TOKENS } from './theme.mjs'; import { READY, alike, apart, free, numberOf } from './ready.mjs';
const when = (at) => { const d = new Date(at), today = new Date().toDateString() === d.toDateString(); return d.toLocaleString([], today ? { hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };
/** Whether an address can be reached from anywhere, and not only at home. */
const wide = (u) => { const h = parse(u)?.hostname; return !!h && h[0] !== '[' && !isNear(h); }; // of those written with numbers and colons, routers at home let nobody in
/** The web version this page came from, if it did: one that anybody's browser can open. */
const own = () => (location.protocol === 'https:' && wide(location.href) && !FORMER.includes(location.origin) ? new URL('./', location.href).href.replace(/\/$/, '') : null);
const webTest = typeof WEB_TEST !== 'undefined' && WEB_TEST;
const LOOKS = { auto: 'As this device', light: 'Light', dark: 'Dark' };
const ROLE = { admin: 'admin', member: 'member', guest: 'guest', viewer: 'looks on' };
// Acknowledging history is not proof that every file is available there.
function machineStatus(id, link) {
  if (link?.no) return ['away', link.no];
  if (link?.state !== 'open') return ['away', 'away'];
  if (id !== 'link' && link.machine && !id.endsWith(link.machine)) return ['wrong', 'another machine is there now, with a sealed copy'];
  if (link.full) return ['full', 'has no room for more files'];
  if (link.left) return ['files', 'taking in files'];
  return link.saved ? ['saved', 'has the changes'] : ['saving', 'saving changes'];
}
/** Whom a link is for, and what they may do then. */
const PASS = { member: ['Someone who can change everything', 'They can see and change everything here, and let others in.'], guest: ['A guest, who uses the tools', 'They can see everything and use the tools, but not change the tools.'], viewer: ['Someone who only looks', 'They can see everything here and change nothing.'], device: ['Another device of mine', 'Whoever opens this is you, with everything you may do here. Send it to nobody but yourself.'] };
const copy = async (text, by) => { await toClipboard(text); const c = copied.get(by) ?? { was: by.textContent }; copied.set(by, c); clearTimeout(c.soon); by.textContent = 'Copied'; c.soon = setTimeout(() => { copied.delete(by); by.textContent = c.was; }, 1500); }, copied = new WeakMap(); // what a button said before, though it is pressed twice

export class Sheet {
  constructor(o) {
    Object.assign(this, o); const { canvas, space, models } = this;
    this.folds = new Map();
    this.home = Object.assign(this.root.querySelector('#home'), { disabled: false, title: `${NAME}: people, tools, models, machines, looking back`, ariaExpanded: 'false', onclick: () => { this.toggle(); if (!this.el.hidden) this.choice.checkVersions(); } }); this.el = el('aside', { id: 'sheet', hidden: true, ariaLabel: 'Canvas settings', tabIndex: -1 }, this.head = el('header', { title: 'Drag it where you want it' }), this.body = el('div', { className: 'body' })); this.home.after(this.el); // so that Tab leads from the name into it
    this.name = el('input', { className: 'title', maxLength: 60, ariaLabel: 'Name of this canvas', onchange: () => canvas.put({ '_canvas:main': { name: this.name.value.trim() || 'Canvas' } }, 'Renamed the canvas') }); // the top stays the same while all the rest is drawn anew: whoever is writing the name goes on with it
    this.head.append(el('i', { className: 'dots' }), this.name, el('span', { className: 'grow' }), Object.assign(this.button('', () => this.float.widen(), 'plain columns'), { title: 'One or two columns', ariaLabel: 'One or two columns' }), this.button('×', () => { this.toggle(false); this.home.focus(); }, 'plain'));
    canvas.onDot = () => { this.toggle(true); this.el.focus(); this.choice.checkVersions(); }; canvas.onEscape = () => this.escape(); canvas.onTouch = () => this.aside(); canvas.onHand = () => this.find?.close(); /* a tool that has just been made comes to the front by itself, and must not take the box from whoever types in it */ canvas.onPanel = (what) => { if (what === 'borrow') return void this.loans.borrow(); if (what === 'plan') return void this.choice.gpt.way(); if (what === 'chat') return void this.chat.toggle(true); if (what !== 'back' && this.el.classList.contains('brief')) canvas.look(null); this.toggle(true); if (what === 'who') what = 'people'; else if (what === 'people') return this.chooseInvite(); this.reveal(what); }; canvas.onUse = (name) => { const r = READY.find((x) => x.name === name); return r && this.add(r); }; canvas.onTools = () => this.handy(); canvas.onVersions = (p) => this.versions(p); canvas.onCode = (p) => this.writing.open(p); canvas.onBoth = (p, others) => this.both(p, others); canvas.onLost = (d) => this.lost(d);
    canvas.onPermissions = (p) => this.permissions(p);
    canvas.onPhone = (p) => this.phone(p);
    // Other tabs get a notice only. Permission checks still read the disk.
    const rules = new BroadcastChannel('tool-approvals:' + space.address);
    canvas.onApprovalChange = () => rules.postMessage('changed');
    rules.onmessage = async ({ data }) => {
      if (data === 'deleted') {
        canvas.forgotten = true;
        for (const f of canvas.running()) { f.modelCalls?.abort(); f.toolRequests?.abort(); }
        for (const kind of ['helps', 'free', 'paid']) canvas.setSharing(kind, false);
        return;
      }
      try { await canvas.refreshRules(); } catch { return; }
      canvas.tellThinkingNow();
      const toggle = this.body.querySelector('[data-part=permissions] input');
      if (toggle) toggle.checked = !!automatic(canvas);
      this.renew();
    };
    addEventListener('pagehide', () => { canvas.onApprovalChange = null; rules.close(); }, { once: true });
    canvas.onCopy = (p) => this.copyTool(p);
    canvas.onReview = (p) => reviewRecords(this, null, p);
    canvas.onExamples = (p) => examplesFor(this, p);
    canvas.onConnection = (p) => checkConnection(this, p);
    canvas.checkChange = (piece, code, signal, dependencies) => checkChange(this, piece, code, signal, dependencies);
    this.house = houseLink(HOUSE.name, true); canvas.work = new Work(this); this.loans = canvas.loans = new Loans(this); this.choice = new Choice(this); Object.assign(this, { copy, when }); this.writing = new Code(this);
    let clock = null; const soon = () => { clearTimeout(clock); clock = setTimeout(() => this.renew(), 150); }, later = () => { if (this.missed) soon(); }, free = () => { this.pressed = false; later(); };
    this.el.addEventListener('focusout', later); this.el.addEventListener('pointerdown', () => { this.pressed = true; }); this.el.addEventListener('pointerleave', free); addEventListener('pointerup', free); addEventListener('pointercancel', free); // a button let go over a tool is not heard of here, but that the pointer has left is
    // A retry can finish without a change or a network event. Update just
    // the status, even when typing keeps the rest of the panel from redrawing.
    let slow;
    space.on('storage', () => {
      clearTimeout(slow);
      if (!space.full && space.unsaved.length) slow = setTimeout(() => this.light(), 150);
      else if (space.full || this.localPending) this.light();
    });
    space.on('links', soon); space.on('people', () => { const p = this.inviting?.querySelector('input[readonly]') && this.passes?.get(this.pass); if (p?.id && !space.history.who.invites().some((i) => i.id === p.id)) this.inviting = null; soon(); }); // the link on show has just ended: nobody should copy that one
    space.on('change', (ids) => { if ([...ids].some((id) => id[0] === '_')) soon(); }); models.on('change', soon); this.plans.on(soon); canvas.onTogether = () => { if (this.el.hidden) return; const was = this.el.querySelector('[data-part=heavy]'), now = this.heavy(); if (was && now) was.replaceWith(now); else if (was || now) this.renew(); }; this.light();
    addEventListener('pointerdown', (e) => { if (!this.el.contains(e.target) && !this.home.contains(e.target) && !canvas.cards.contains(e.target)) this.aside(); });
    this.float = new Floating(this.el, { head: this.head, sides: true, home: [14, 66], narrow: () => canvas.narrow, hold: (on) => canvas.grabbing(on), save: (at) => { this.kv.set('panel', at); canvas.layAll(); } }); this.kv.get('panel').then((at) => { if (at) this.float.put(at); }); this.chat = new Chat(this); this.find = new Find(this);
  }
  /** Somebody goes on to something else. Under the name it is a menu, and closes then. Taken from there it is a window, and stays until it is closed. */
  aside() { if (!this.el.hidden && !this.canvas.looking && !this.float.moved) this.toggle(false); }
  toggle(on = this.el.hidden) { if (!on) clearTimeout(this.sliding); if (on) { this.canvas.large.close(); this.find?.close(); } this.el.hidden = !on; this.home.classList.toggle('open', on); this.home.ariaExpanded = String(on); if (on) { this.chat?.front(false); this.float.lay(); this.canvas.layAll(); this.models.look(); this.draw(); } else if (this.canvas.looking) { this.canvas.look(null); this.brief(); } }
  /** On a phone the panel lies over everything. While somebody looks back, only the part for that stays, at the bottom, so that they see what they look at. It shrinks when their finger lets go, and not under it. */
  brief() { const { canvas, body } = this, is = this.el.classList, on = canvas.narrow && !!canvas.looking; if (this.pressed || is.contains('brief') === on) return; if (on) this.from = body.scrollTop; is.toggle('brief', on); body.scrollTop = on ? 0 : this.from; }
  /** Escape closes what was opened last: a question or a list, then the panel. In a field with something in it, it leaves the field first, so that no single press throws away what was typed. */
  escape() {
    const at = document.activeElement, d = [...this.canvas.cards.querySelectorAll('.dialog')].at(-1), top = d ?? (this.el.hidden ? null : this.el), inside = top?.contains(at); if (!top) return;
    if (inside && at !== top && (at.isContentEditable || (at.value && at.matches('textarea, input:not([type=checkbox], [type=range], [readonly])')))) return top.focus();
    if (d) return d.querySelector('.plain').click(); this.toggle(false); if (inside) this.home.focus();
  }
  /** What stands beside the mark: the name of the canvas, and whether it is also kept somewhere else or only here. */
  light() {
    const { space, net, home } = this, known = homesOf(space);
    const machines = [...net.homes].map(([id, link]) => ({ name: link.name ?? 'your machine', state: machineStatus(id, link)[0] }));
    const first = (state) => machines.find((m) => m.state === state), full = first('full'), kept = machines.filter((m) => m.state === 'saved');
    const with_ = space.everyone().filter((p) => p.there && !p.machine && !p.device && !space.isMe(p.pub));
    this.localPending = !!(space.full || space.unsaved.length || space.history.freed.length);
    const [state, text, detail] = space.full ? ['away', space.unsaved.length ? 'Not saved here' : 'Erasure pending', 'Keep this tab open. Retrying local storage.'] :
      this.localPending ? ['busy', 'Saving here'] :
      full ? ['away', 'File transfer failed', `${full.name} has no room for more files.`] :
      first('wrong') ? ['away', 'Different machine'] :
      first('files') ? ['busy', 'Sending files'] : first('saving') ? ['busy', 'Sending changes'] :
      kept.length ? ['kept', `Changes on ${kept.length > 1 ? `${kept.length} machines` : kept[0].name}`] :
      known.length ? ['away', `${known[0].name} is away`] :
      with_.length ? ['kept', with_.length > 1 ? `Live with ${with_.length} others` : `Live with ${with_[0].name}`] : ['alone', 'On this device'];
    const role = space.role === 'viewer' ? 'Read only. ' : space.role === 'guest' ? 'Guest: you can edit records, not shared tools. ' : '';
    if (this.status) {
      const summary = role + (this.localPending ? '' : 'Changes saved here. ') + (state === 'alone' ? '' : `${text}.`) + (detail ? ` ${detail}` : '');
      // Replacing even identical text clears a selection. The header stays live.
      if (this.status.textContent !== summary) {
        const selection = getSelection();
        if (!selection.isCollapsed && selection.containsNode(this.status, true)) this.missed = true;
        else this.status.textContent = summary;
      }
    }
    if (document.documentElement.classList.contains('entering')) return;
    home.dataset.state = state; home.querySelector('b').textContent = this.title; home.querySelector('small').textContent = text;
  }
  row(...kids) { return el('div', { className: 'row' }, ...kids); }
  item(textContent, action) { return el('div', { className: 'item' }, el('span', { className: 'grow', textContent }), action); }
  // Keep the same fields when folding. A redraw (e.g. somebody arriving) must
  // remember which sections are open, without moving the keyboard or scroll.
  fold(name, title, hint, kids, tag = 'div') {
    const open = this.folds.get(name) ?? false;
    const box = el(tag, { className: 'fold' });
    const content = el('div', { id: `settings-${name}`, className: 'inside', hidden: !open }, ...kids);
    const button = el('button', { className: 'disclose', ariaExpanded: String(open) }, el('span', { textContent: title }), el('small', { textContent: hint, title: hint }));
    button.setAttribute('aria-controls', content.id);
    button.onclick = () => {
      const show = content.hidden;
      if (name === 'back' && !show) {
        clearTimeout(this.sliding);
        if (this.canvas.looking) { this.canvas.look(null); this.folds.set(name, false); this.draw(); return; }
      }
      this.folds.set(name, show);
      button.ariaExpanded = String(show); content.hidden = !show;
      if (show) this.inSight(box);
      if (show && name === 'model') this.choice.checkVersions();
    };
    box.append(el(tag === 'section' ? 'h3' : 'h4', {}, button), content);
    return box;
  }
  part(name, title, hint, ...kids) {
    const s = this.fold(name, title, hint, kids, 'section');
    s.dataset.part = name;
    return s;
  }
  inSight(box) {
    const r = box.getBoundingClientRect(), view = this.body.getBoundingClientRect();
    if (r.top < view.top || r.bottom > view.bottom) box.scrollIntoView({ block: r.height > view.height ? 'start' : 'nearest' });
  }
  reveal(name) {
    const s = this.body.querySelector(`[data-part=${name}]`);
    if (!s) return;
    const button = s.querySelector('.disclose');
    // A tool may ask for the panel, but must not start a local process.
    this.folds.set(name, true);
    button.ariaExpanded = 'true'; s.lastChild.hidden = false;
    this.inSight(s);
  }
  /** Several of one kind, in one box. `on` is the one that is chosen, where one is. */
  cells(n, list, on) { const e = el('div', { className: 'cells' }, list.filter(Boolean).map(([text, run]) => { const b = this.button(text, run); if (on !== undefined) b.ariaPressed = String(text === on); return b; })); e.style.setProperty('--n', n); return e; }
  button(text, run, cls = '') { const says = { '×': 'Close', '⋯': 'More' }[text]; return el('button', { textContent: text, className: cls, ...(says && { title: says, ariaLabel: says }), onclick: (e) => run(e.currentTarget) }); }
  /** Somebody is writing in here, or is marking something to copy it, or has just hold of something: until they are done, nothing is drawn anew under their hands. */
  get busy() { const at = document.activeElement, s = getSelection(); return !!this.pressed || (this.el.contains(at) && (at.matches('select, textarea, input:not([type=checkbox], [type=radio], [type=range])') || (!s.isCollapsed && this.body.contains(s.anchorNode)))); }
  /** Shows what has changed by itself, as soon as nobody is in the middle of something here. After what somebody has pressed it is `draw`, at once. */
  renew() { if (this.el.hidden || this.busy) { this.light(); this.missed = !this.el.hidden; } else this.draw(); }
  /** A field that asks for one thing and says what went wrong in words. */
  field(place, label, run, value = '') { const i = el('input', { placeholder: place, value, spellcheck: false }), why = el('p', { className: 'small bad' }), go = this.button(label, async () => { if (!i.value.trim()) return i.focus(); why.textContent = ''; go.disabled = true; try { await run(i.value.trim()); i.value = ''; } catch (e) { why.textContent = e.message; } go.disabled = false; }, 'primary'); i.onkeydown = (e) => { if (e.key === 'Enter') go.click(); }; return el('div', {}, this.row(i, go), why); }

  draw() {
    this.missed = false; const back = this.place(), { space, canvas, models } = this, scroll = this.body.scrollTop, main = space.state.get('_canvas:main'), homes = homesOf(space), may = space.may('set', { '_piece:x': 1 }), boss = space.role === 'admin';
    this.name.readOnly = !may; if (document.activeElement !== this.name) this.name.value = main?.name ?? 'Canvas';
    const company = space.everyone().some((p) => !p.machine && !space.isMe(p.pub));
    this.status ??= el('p', { className: 'small' }); this.light();
    const people = space.everyone().filter(p => !p.machine && !p.device), waiting = boss && [...space.history.who.waiting.values()].some(p => !p.machine);
    const quick = this.cells(may ? 3 : 2, [['Switch', () => this.pick()], ['Open one', () => {
      this.opening ??= this.field('Paste an invite', 'Open', async (v) => { readLink(v); this.open(findLink(v)); });
      this.draw(); this.opening.querySelector('input').focus();
    }], may && ['Invite someone', () => this.inviting ? (this.reveal('people'), this.inviting.scrollIntoView({ block: 'nearest' })) : this.chooseInvite()]]);
    const actions = el('div', { className: 'quick' }, quick, this.opening && this.row(this.opening, this.button('×', () => { this.opening = null; this.draw(); }, 'plain')));
    this.body.replaceChildren(this.status, el('button', { className: 'seek', innerHTML: `${LENS}<span>Find something here</span>`, onclick: () => this.find.toggle(true) }), actions, el('div', { className: 'half' }, ...[
      this.choice.part(company),
      this.part('people', 'People', waiting ? 'Waiting to join' : people.length === 1 && space.isMe(people[0].pub) ? 'Just you' : `${people.length} total`, ...this.crowd(boss), this.inviting),
      may && this.part('ready', 'Ready-made tools', `${READY.length} tools`, this.cells(3, READY.map((r) => [r.name, () => this.add(r)])), this.button('Review a tool file', () => chooseTool(this), 'plain')),
      this.back(),
      this.part('canvas', 'This canvas', 'Copies & records', this.cells(2, [['New canvas', () => this.create()], ['Leave this canvas', () => this.leave()], ['Save a copy', () => this.confirmSave()], ['Load a copy', () => this.load()], ['Review records', () => reviewRecords(this)], may && !canvas.looking && ['Import table', () => importRecords(this)], space.files.list.length && ['Send a file', () => this.handoff()]]), may && space.state.get(MEET) ? this.tick('Can be found from other places, with a link', space.state.get(MEET).on === true, (on) => canvas.put({ [MEET]: { on } }, on ? 'Can be found from other places' : 'Can no longer be found from other places', false)) : null)
    ].filter(Boolean)), el('div', { className: 'half' }, ...[
      this.part('machines', 'Machines', homes.length > 1 ? `${homes.length} machines` : homes[0]?.name ?? (may ? 'Add a machine' : 'None'), ...homes.map((h) => {
        const [state, description] = machineStatus(h.id, this.net.homes.get(h.id));
        const sealed = state !== 'away' && state !== 'wrong' && !this.keyholder(h);
        return this.row(el('span', { className: 'grow' }, el('i', { className: 'light ' + (state === 'saved' ? 'on' : '') }), h.name), el('small', { textContent: description + (sealed ? ', sealed' : '') }), may ? this.button('⋯', () => this.machine(h), 'plain') : null);
      }), this.abroad, homes.length ? null : el('p', { className: 'small', textContent: 'A machine that stays on keeps the canvas reachable when everyone else is away: a PC at home, a cheap cloud box, a Raspberry Pi. It can also lend you its models.' }), !may ? null : this.extras.pair && !homes.length ? this.row(this.button('Use this computer', () => this.pair(this.extras.pair), 'primary')) : this.addingMachine ?? this.row(this.button('Add a machine', () => this.addMachine()), this.extras.abroad && !this.abroad ? this.button('Use this computer elsewhere', () => this.lineOut()) : null),
        this.relay && this.row(this.button('Connection options', () => this.connection()))),
      canvas.work.part(), this.heavy(),
      this.part('permissions', 'Tool permissions', automatic(canvas) ? 'Auto-approve mine' : 'Ask first', this.tick('Auto-approve my tools', !!automatic(canvas), (on) => this.approvals(on)),
        el('p', { className: 'small', textContent: `Only on this canvas, in this browser. Other people’s tools, local network requests and live inputs still ask.${canvas.toolFetch ? ' Desktop site access needs separate permission.' : ''}` })),
      this.part('look', 'Look', LOOKS[chosen()], this.cells(3, Object.entries(LOOKS).map(([v, text]) => [text, () => { choose(v); this.draw(); }]), LOOKS[chosen()]), may ? this.row(this.button('Plain bar and background', () => canvas.put(SHELL, 'Put back the plain bar and background')), TOKENS.some((k) => typeof space.state.get('_theme:main')?.[k] === 'string') && this.button('Plain colours', () => canvas.put({ '_theme:main': Object.fromEntries(TOKENS.map((k) => [k, null])) }, 'Put back the plain colours'))) : null)].filter(Boolean)),
      el('footer', {}, el('small', { textContent: `${NAME} ${webTest ? 'web test' : VERSION} · ${space.history.log.size} changes · you are ${canvas.nameOf(space.me.pub)}, ${ROLE[space.role] ?? (space.outside === 'copy' ? 'looking at a copy' : 'no longer in it')}` }), el('span', { className: 'ways' }, this.page ? this.program('Desktop app') : null, el('a', { href: `${SITE}/tour`, target: '_blank', rel: 'noopener', textContent: 'Examples' }), el('a', { href: `${SOURCE}/tree/main/docs`, target: '_blank', rel: 'noopener', textContent: 'Help' }), el('a', { href: `${SOURCE}/tree/v${VERSION}`, target: '_blank', rel: 'noopener', textContent: webTest ? 'Release source' : 'Source' }), el('a', { href: 'licenses.txt', target: '_blank', rel: 'noopener', textContent: 'Apache 2.0' }), this.house)));
    this.body.scrollTop = scroll; back?.(); this.brief();
  }
  /** Where the keyboard is in the panel. What it returns puts it there again once everything is drawn anew: on the same button of the same part. */
  place() {
    const at = document.activeElement; if (at === this.el || !this.el.contains(at)) return null; const part = at.closest('[data-part]')?.dataset.part, name = (e) => e.getAttribute('aria-controls') ?? (e.type === 'radio' ? e.value : e.ariaLabel ?? e.textContent);
    const alike = () => [...((part ? this.el.querySelector(`[data-part=${part}]`) : this.el)?.querySelectorAll(at.tagName) ?? [])].filter((e) => name(e) === name(at)), n = alike().indexOf(at); return () => { const to = at.isConnected ? at : alike()[n] ?? alike()[0] ?? this.el; if (document.activeElement !== to) to.focus({ preventScroll: true }); };
  }
  connection() {
    const configured = this.relay.server(), old = configured?.server;
    let only = configured?.only === true;
    const field = (ariaLabel, value = '', type = 'text') => el('input', { ariaLabel, value, type, spellcheck: false, autocapitalize: 'none', autocomplete: 'off' });
    const url = field('TURN address', old?.urls), user = field('TURN username', old?.username), password = field('TURN password', '', 'password');
    url.placeholder = 'turn:relay.example.com:3478';
    password.placeholder = old ? 'Re-enter to save' : 'Temporary password';
    const why = el('p', { className: 'small bad', role: 'alert' });
    const save = async (remove) => {
      try {
        const next = remove ? null : relayServer(url.value.trim(), user.value.trim(), password.value, only);
        await this.relay.save(next);
        password.value = ''; dialog.remove();
        this.canvas.note('Applies to new peer connections. Existing connections stay open.');
      } catch (e) { why.textContent = e.message; }
    };
    const dialog = this.dialog('Connection options',
      el('p', { textContent: 'If a direct connection fails, use your own TURN relay for all canvases in this browser.' }),
      el('div', { className: 'fields' }, el('label', {}, 'TURN address', url), el('label', {}, 'Username', user), el('label', {}, 'Password', password)),
      this.tick('Use only the relay for new WebRTC connections', only, (v) => { only = v; }),
      el('p', { className: 'small', textContent: 'The relay sees addresses and traffic volume, not canvas contents. Use a temporary password. It stays in this browser, not in invites.' }), why,
      configured && !old && el('p', { className: 'small bad', textContent: 'Relay settings could not be read. New WebRTC connections are paused until you save or forget the relay.' }),
      this.row(configured && this.button('Forget relay', () => save(true), 'plain'), this.button('Save relay', () => save(false), 'primary')));
    dialog.classList.add('relay');
  }
  addMachine() {
    const line = this.field('http://192.168.1.20:4747/#pair=…', 'Add', (v) => this.pair(v)), small = (textContent) => el('p', { className: 'small', textContent });
    this.addingMachine = el('div', {}, ...(this.doors.far ? [small(`On this computer, open ${NAME} and connect it. Your browser and ${NAME} will each ask you once.`), this.thisComputer(), small(`On another one, start ${NAME} there and paste the line it gives you:`)] : [el('p', { className: 'small' }, `Start `, this.program(), ` on it and paste the line it gives you:`)]), line, small('A machine that should only keep a sealed copy, and read nothing, is added by its address alone.'));
    if (this.doors.far) line.querySelector('button').className = ''; /* one black button at a time */ this.draw(); this.reveal('machines'); (this.doors.far ? this.addingMachine.querySelector('button') : line.querySelector('input')).focus();
  }
  /** Where one gets the program. */
  program(text = NAME) { return el('a', { href: GET, target: '_blank', rel: 'noopener', textContent: text }); }
  /** For a page from the web: the program on this very computer joins in with two presses, and nothing to copy. `then`: what they were about to do. */
  thisComputer(then = null) {
    const why = el('p', { className: 'small bad' }), b = this.button('Connect this computer', async () => { b.disabled = true; why.textContent = ''; try { await this.canvas.saveNow(); await ask({ kv: this.kv, doors: this.doors, address: this.address, then }); } catch (e) { why.textContent = e.message; } b.disabled = false; }, 'primary');
    return el('div', {}, this.row(b, this.program(`Get ${NAME}`)), why);
  }
  /** At the program itself: the line with which another computer, or a page from the web in another browser, can use this one. */
  lineOut() {
    const i = marksAll(el('input', { value: this.extras.abroad, readOnly: true, ariaLabel: 'The line for the other computer' })); this.abroad = el('div', {}, el('p', { className: 'small', textContent: 'Copy this line. On the other computer, choose “Add a machine” and paste it. Whoever has it can use this computer as you do in a canvas of theirs, so treat it like a password.' }), this.row(i, this.button('Copy', (b) => copy(this.extras.abroad, b), 'primary'), this.button('×', () => { this.abroad = null; this.draw(); }, 'plain')));
    this.draw();
  }
  tick(text, on, run) { return el('label', { className: 'tick' }, el('input', { type: 'checkbox', checked: on, onchange: (e) => run(e.currentTarget.checked) }), el('span', { textContent: text })); }
  /** What is being worked out for the tools right now, and whether this computer does its part for others. Drawn on its own, because it changes all the time. */
  heavy() {
    const { together, mine } = this.canvas, { space } = this; if (!together.lines().length && mine.helps !== true && !space.everyone().some((p) => !p.machine && !space.isMe(p.pub))) return null; // there is nobody to help yet: a word less for whoever has just come
    return this.part('heavy', 'Heavy work', together.lines().length ? 'In progress' : mine.helps ? 'Helping' : 'Not sharing', ...together.lines().map((l) => this.row(el('span', { className: 'grow', textContent: l.text }), el('small', { textContent: l.small }), this.button('Stop', l.stop))), this.tick('This computer helps others until this tab closes or reloads', mine.helps === true, (on) => together.helps(on)), el('p', { className: 'small', textContent: 'When a tool has a lot to work out, the computers that help share it, with up to half their power. The work is sealed off: it cannot see your files or reach the web. Your own devices always help each other. Switching off stops help in all tabs here.' }));
  }
  async addModel(v) { await this.choice.byAddress(v); this.draw(); }

  async approvals(on) {
    const { canvas } = this;
    if (on) {
      this.draw(); // keep the switch off until confirmed
      if (!await canvas.ask({ title: 'Auto-approve your tools here?', yes: 'Enable auto-approval',
        text: `Tools saved by this device, including future model edits, can send data to websites, use paid models, see model activity, run sandboxed commands, add files, change the canvas, post messages and start jobs. Shared data can trigger them. Blocks still apply.${canvas.toolFetch ? ' Desktop site access still asks.' : ''} Turn this off here at any time.` })) return;
    }
    try { await canvas.autoApprove(on); }
    catch (e) { canvas.note(e.message); }
    this.draw();
  }
  permissions({ id, name }) {
    const { canvas } = this, list = el('div', { className: 'list' });
    const notice = el('p', { textContent: `Auto-approval is on for your tools. Turn it off under Tool permissions to ask again.${canvas.toolFetch ? ' Desktop site access is separate.' : ''}` });
    const refresh = () => {
      const setting = automatic(canvas);
      notice.hidden = !setting;
      const grants = canvas.mine.grants[id] ?? {}, paused = canvas.frames.get(id)?.declined;
      const auto = canvas.frames.get(id)?.autoUsed;
      const keys = new Set([...Object.keys(grants), ...(paused?.keys() ?? []), ...(auto?.keys() ?? [])]);
      list.replaceChildren();
      if (!keys.size) list.textContent = 'No permissions remembered for this tool.';
      for (const power of keys) {
        const grant = grants[power], used = auto?.get(power), allowed = power === 'all' || grant?.ok;
        const version = grant && allowed && canvas.versionLabel(id, grant.change);
        const overridden = grant?.ok && power.startsWith('desktop:') && browserBlocks(grants, power, grant, canvas.space.isMe(grant.by));
        const status = grant && !allowed ? 'Blocked' : overridden ? 'Blocked by browser rule' : version === 'this version' ? 'Allowed'
          : used ? 'Auto-approved this session' : version ? `Saved for ${version}` : 'Not now';
        // Merely removing an explicit grant would immediately auto-approve it again.
        const eligible = canAutoApprove(power);
        const block = (!grant && used) || (allowed && eligible && setting);
        const browser = canvas.toolFetch && (power.startsWith('site:') || power.startsWith('send:'));
        list.append(this.item(`${browser ? 'Browser · ' : ''}${powerName(power)} · ${status}`, this.button(block ? 'Block' : allowed ? 'Revoke' : 'Reconsider', async () => {
          try {
            if (grant || used) await canvas.changeGrant(id, power, grant, block ? { ...(used ?? grant), ok: false } : null,
              (notes) => !eligible || automatic(canvas, notes) === setting);
            auto?.delete(power); paused?.delete(power);
          } catch (e) { canvas.note(e.message); }
          refresh();
        })));
      }
    };
    refresh();
    this.dialog(`Permissions · ${name}`, sourcesFor(this, id), notice, list, el('p', { className: 'small', textContent: 'Reconsider clears a decision. The next request follows your current settings. Revoking permission to run applies the next time the tool opens. This does not undo earlier actions.' }));
  }

  // --- letting others in
  phone(p) {
    // A phone's localhost is the phone. Prefer the site used by invitations
    // from this computer, respecting a self-hosted site or --site none.
    const local = hereAt(location.href) || !/^https?:$/.test(location.protocol);
    const site = local ? this.inviteRoute().base : null;
    const base = local ? site && !hereAt(site) && `${site}/` : location.origin + location.pathname;
    const url = base && `${base}#large=${this.address.slice(0, 12)}/${encodeURIComponent(p.id)}`;
    const invite = (role) => { d.remove(); this.toggle(true); this.chooseInvite(role, p); };
    const d = this.dialog(`Open ${p.name} on a phone`,
      p.mine && el('p', { className: 'small', textContent: 'Personal changes stay here. The phone uses its own version.' }),
      el('b', { textContent: 'New to this canvas?' }),
      this.space.may('invite') ? el('div', {},
        el('p', { className: 'small', textContent: 'Join the whole canvas and go straight to this tool. Keep this device online until the phone joins.' }),
        this.row(this.button('Someone else’s phone', () => invite('viewer')), this.button('My phone', () => invite('device'), 'primary')))
        : el('p', { className: 'small', textContent: 'Ask a member to open this tool’s menu and choose Open on phone → Someone else’s phone.' }),
      el('b', { textContent: 'Already joined?' }),
      el('p', { className: 'small', textContent: url ? 'Open this shortcut in the browser that has the canvas at this site. It grants no access.' : 'This address works on this computer only. Open the canvas on the phone and tap the tool.' }),
      url && this.row(marksAll(el('input', { value: url, readOnly: true, ariaLabel: 'Large link' })), this.button('Copy shortcut', (b) => copy(url, b))));
    d.classList.add('phone');
  }
  chooseInvite(role = 'viewer', tool = null) {
    if (!this.space.may('invite')) return this.canvas.note('Only members can let others in.');
    const pick = el('select', { ariaLabel: 'Whom the link is for', onchange: () => this.chooseInvite(pick.value, tool) }, Object.entries(PASS).map(([k, [textContent]]) => el('option', { value: k, textContent, selected: k === role })));
    const create = this.button('Create link', async () => {
      if (!create.isConnected || create.disabled) return;
      create.disabled = pick.disabled = true; this.pass = role;
      try { await this.invite(tool); } catch (e) { this.canvas.note(e.message); create.disabled = pick.disabled = false; }
    }, 'primary');
    const order = ['viewer', 'guest', 'member', 'device'];
    const stronger = this.space.history.who.invites().filter(({ v }) => !['machine', 'agent'].includes(v.kind) && order.indexOf(v.kind === 'device' ? 'device' : v.role) > order.indexOf(role));
    this.inviting = el('div', {}, tool && el('b', { textContent: `Open ${tool.name} Large after joining` }), this.row(pick), el('p', { className: 'small', textContent: `Whole canvas: all records, files and history. ${PASS[role][1]} ${['viewer', 'guest'].includes(role) ? 'They cannot invite others. ' : ''}Existing links stay open until ended.` }),
      stronger.length > 0 && el('p', { className: 'small bad', textContent: `Stronger links still open: ${stronger.length}.` }), this.row(this.button('Cancel', () => { this.inviting = null; this.draw(); }), create), this.space.files.list.length ? this.row(this.button('Send a file instead', () => this.handoff())) : null);
    this.draw(); this.reveal('people'); pick.focus({ preventScroll: true }); this.inviting.scrollIntoView({ block: 'nearest' });
  }
  handoff() {
    const files = this.space.files.list;
    if (!files.length) return this.canvas.note('There are no files to send.');
    const d = this.dialog('Send just one file', el('p', { className: 'small', textContent: 'Check the file before you send it. It gives no access to the canvas.' }),
      el('div', { className: 'list' }, files.map((f) => {
        const save = this.button('Download', async () => {
          save.disabled = true;
          try { await this.canvas.saveFile(f.id); }
          catch (e) { this.canvas.note(e.message); }
          finally { save.disabled = false; }
        });
        save.ariaLabel = `Download ${f.name}`;
        const make = this.canvas.shapes && !this.canvas.looking && this.button('Make with this', () => { d.remove(); this.toggle(false); this.canvas.refer(f.id); });
        return this.item(String(f.name), el('div', { className: 'file-actions' }, make, save));
      })));
  }
  /** One after the other: whoever presses twice gets one link, and not two that are open. */
  invite(tool = null) {
    const role = this.pass ?? 'member', from = this.inviting;
    const p = (this.asking ?? Promise.resolve()).then(() => this.link(role, tool, from));
    this.asking = p.catch(() => {}); return p;
  }
  inviteRoute() {
    const urls = homesOf(this.space).flatMap((h) => h.urls), meet = this.space.state.get(MEET);
    const open_ = urls.find((u) => wide(u) && u.startsWith('https:')) ?? urls.find(wide) ?? null;
    const far = (this.far ?? (!meet || meet.on === true)) && !open_;
    const web = far ? own() ?? this.site : null;
    return { urls, meet, open_, far, web, base: open_ ?? web ?? urls.find((u) => !hereAt(u)) ?? null };
  }
  async link(who, tool, from) {
    const { space } = this;
    if (!space.may('invite')) return this.canvas.note('Only members can let others in. Ask one of them.');
    this.pass ??= who;
    this.passes ??= new Map(Object.entries((await this.kv.get('links:' + this.address)) ?? {}));
    if (from !== this.inviting) return;
    const open = new Set(space.history.who.invites().map((i) => i.id)), old = this.passes.get(who);
    if (!old || !open.has(old.id)) {
      const link = await space.invite(who === 'device' ? { kind: 'device' } : { role: who });
      const id = space.history.who.invites().filter((i) => !open.has(i.id) && i.by === space.me.pub).at(-1)?.id;
      this.passes.set(who, { link, id });
      await this.kv.set('links:' + this.address, Object.fromEntries(this.passes));
    }
    if (from !== this.inviting) return;
    // Reuse the invitation, not a stale route, name or previous destination.
    const { urls, meet, open_, far, web, base } = this.inviteRoute();
    const link = withHints(this.passes.get(who).link, {
      name: this.title, homes: urls.length ? urls.slice(0, 4) : undefined,
      as: who === 'device' ? { name: space.people.get(space.me.pub)?.called ?? space.me.name, color: space.me.color ?? null } : undefined,
      meet: far ? meet?.at?.length ? meet.at : 1 : undefined, large: tool?.id,
    });
    const text = base ? `${base}/#${link}` : link, message = web ? `Come to my canvas “${this.title}”. It opens in any browser.\n\n${text}` : far ? `Come to my canvas “${this.title}”. ${base ? 'If this address does not open where you are,' : 'To come in,'} open ${NAME}, press the name at the top left, then “Open one”, and paste this whole message.\n\n${text}` : text, used = () => { if (far && space.state.get(MEET)?.on !== true) space.set({ [MEET]: { on: true } }, 'Can be found from other places', false).catch((e) => this.canvas.note(e.message)); }, b = this.button('Copy', () => { used(); copy(message, b); }, 'primary'), pick = el('select', { ariaLabel: 'Whom the link is for', onchange: () => this.chooseInvite(pick.value, tool) }, Object.entries(PASS).map(([k, [t]]) => el('option', { value: k, textContent: t, selected: k === who })));
    this.inviting = el('div', {}, tool && el('b', { textContent: `Join this canvas and open ${tool.name} Large` }), this.row(pick), el('p', { className: 'small', textContent: `${web ? 'This link opens the canvas in any browser, while one of you or a machine that holds this canvas is online. ' : `${base ? `This link opens the canvas in any browser${open_ ? '' : ' on the same network'}. ` : ''}${far ? `${base ? 'Elsewhere they' : 'They'} paste it into ${NAME}, under “Open one”, while one of you or a machine that holds this canvas is online. ` : base ? '' : 'Nobody else can use this link yet. Tick the box, or add a machine. '}`}${PASS[who][1]}` }), this.row(marksAll(el('input', { value: text, readOnly: true, oncopy: used })), b),
      ...(open_ ? [] : [this.tick('It works in other places too', far, (on) => { this.far = on; this.invite(tool).catch((e) => this.canvas.note(e.message)); }), far ? el('p', { className: 'small', textContent: 'By default you meet through public servers run by others, the ones BitTorrent uses. They see network addresses and a shared identifier, not the canvas contents. If direct connections fail, use a machine both can reach or a TURN relay.' }) : null]), who === 'member' ? this.loans.welcome() : null, tool && this.row(this.button('Done', () => { this.inviting = null; this.draw(); }))); this.draw();
    if (tool) this.inviting.scrollIntoView({ block: 'nearest' });
  }
  get title() { const { name } = this.space.state.get('_canvas:main') ?? {}; return (typeof name === 'string' && name.replace(/\s+/g, ' ').trim().slice(0, 60)) || 'Canvas'; } // any member can write it, and it goes into what others are sent

  // --- who is in, and what they may do
  /** One line for each person; their other devices belong to it. Admins also see who waits outside and which links still work. */
  crowd(boss) {
    const { space } = this, all = space.everyone().filter((p) => !p.machine), mine = (p) => space.isMe(p.pub), light = (on) => el('i', { className: 'light ' + (on ? 'on' : '') }), later_ = (n, list) => (list.length > n ? el('p', { className: 'small', textContent: `and ${list.length - n} more` }) : null), { who } = space.history;
    const people = all.filter((p) => !p.device).map((p) => { const more = all.filter((d) => d.device && d.owner === p.pub), count = more.filter((d) => d.device !== 'copy').length, here = p.there; return this.row(el('span', { className: 'grow' }, light(here), p.name + (mine(p) ? ' (you)' : '')), el('small', { textContent: ROLE[p.role] + (count ? `, ${count + 1} devices` : '') + (here ? '' : p.cut ? ', there, but no line reaches them' : ', away') }), boss || mine(p) ? this.button('⋯', () => this.person(p, more), 'plain') : el('i', { className: 'gap' })); }); // so that what they may do stands in one line
    if (!boss) return [...people.slice(0, 30), later_(30, people)].filter(Boolean); const waits = [...who.waiting.values()].filter((p) => !p.machine).slice(-5), links = who.invites().filter((i) => !['machine', 'agent'].includes(i.v.kind)).reverse();
    return [...people.slice(0, 30), later_(30, people), ...waits.map((p) => this.row(el('span', { className: 'grow', textContent: `${p.name} is waiting` }), el('small', { textContent: 'their link had just ended' }), this.button('Let in', () => space.turn({ role: { [p.pub]: 'member' } }, `Let ${p.name} in`).catch((e) => this.canvas.note(e.message))))),
      ...(links.length ? [el('details', { open: this.linksOpen, ontoggle: (e) => { this.linksOpen = e.target.open; } }, el('summary', { className: 'small', textContent: links.length === 1 ? 'One link is open' : `${links.length} links are open` }), ...links.slice(0, 12).map((i) => this.row(el('span', { className: 'grow', textContent: i.v.kind === 'device' ? `For a device of ${this.canvas.nameOf(i.by)}` : `For a ${i.v.role}` }), el('small', { textContent: `by ${this.canvas.nameOf(i.by)}, ${when(i.at)}` }), this.button('Cancel', (b) => { b.disabled = true; space.turn({ cancel: [i.v.p] }, 'Cancelled a link').catch((e) => this.canvas.note(e.message)); }))), later_(12, links), links.length > 1 ? this.row(this.button('Cancel all of them', () => space.turn({ cancel: links.map((i) => i.v.p) }, 'Cancelled every link').catch((e) => this.canvas.note(e.message)))) : null)] : [])].filter(Boolean);
  }
  /** What an admin can do about someone; and for oneself, the name and the other devices. A device came in under a key of its own, and cannot speak for the one before it. */
  person(p, more = []) {
    const { space } = this, own = space.isMe(p.pub), boss = space.role === 'admin', all = [p.pub, ...more.map((d) => d.pub)], came = [...space.people.values()].filter((x) => x.role !== 'out' && !x.owner && x.by && all.includes(x.by) && !all.includes(x.pub)), run = (what) => { d.remove(); what.catch((e) => this.canvas.note(e.message)); };
    const pick = el('select', { ariaLabel: 'What they may do', onchange: () => run(space.turn({ role: Object.fromEntries(all.map((pub) => [pub, pick.value])) }, `Made ${p.name} ${pick.value === 'admin' ? 'an admin' : `a ${pick.value}`}`)) }, [['admin', 'Admin: also takes people out and erases'], ['member', 'Member: changes everything'], ['guest', 'Guest: uses the tools'], ['viewer', 'Viewer: only looks']].map(([value, textContent]) => el('option', { value, textContent, selected: value === p.role })));
    const also = came.length && !own && boss ? el('label', { className: 'only' }, el('input', { type: 'checkbox' }), `Also those ${p.name} let in: ${came.map((x) => x.name).join(', ')}`) : null;
    const d = this.dialog(own ? 'You' : p.name, own ? this.field('Your name', 'Save', async (v) => { await this.rename(v); d.remove(); }, p.called) : boss && el('p', {}, pick), own ? el('p', { className: 'small', textContent: 'What others call you here. Other canvases in this browser hear of it when you open them.' }) : null, ...(more.length ? [el('div', { className: 'list' }, [p, ...more].map((x) => el('div', { className: 'item' }, el('span', { className: 'grow', textContent: x.device === 'copy' ? `Saved copies, since ${when(space.people.get(x.pub).since)}` : `${x.pub === space.me.pub ? 'This one' : `Another one, since ${when(space.people.get(x.pub).since)}`}${x.here ? '' : ', away'}` }), boss && x.pub !== space.me.pub ? this.button('Take out', () => run(space.turn({ out: [x.pub] }, x.device === 'copy' ? `Ended the saved copies of ${p.name}` : `Took out a device of ${p.name}`))) : null)))] : []),
      own && more.length ? el('p', { className: 'small', textContent: boss ? 'Lost one? Take it out here. From then on it sees nothing new.' : 'Lost one? Ask an admin to take it out. From then on it sees nothing new.' }) : null, !own && boss ? el('p', { className: 'small', textContent: `If you take ${p.name} out, they and their machines see nothing new from then on, and every link that is open now ends. What they already have stays with them.` }) : null, also, !own && boss ? this.row(this.button(`Take ${p.name} out`, () => run(space.turn({ out: [...new Set([...all, ...space.belongings(p.pub), ...(also?.querySelector('input').checked ? came.flatMap((x) => [x.pub, ...space.belongings(x.pub)]) : [])])] }, `Took out ${p.name}`)), 'bad')) : null);
  }
  /** From now on others call this person that: here at once, and elsewhere as soon as they come there (see boot in app.mjs). */
  async rename(name) {
    const { space } = this; name = name.slice(0, 40).trim();
    await this.kv.change('me', (me) => (me ? { ...me, name } : me));
    space.me = { ...space.me, name };
    await Promise.all([space.join(space.people.get(space.me.pub)?.called !== name),
      this.desktop?.rename?.().catch((e) => this.canvas.note(e.message))]);
  }
  /** The machine as a member, if it is one: a sealed one is not. */
  keyholder(h) { return [...this.space.people.values()].find((x) => x.role !== 'out' && x.machine && x.pub.startsWith(homeOf(h.id))) ?? null; }
  /** One machine: what it does for the others here, and how to be rid of it. */
  machine(h) {
    const { space } = this, p = this.keyholder(h), own = p && p.owner === space.self(space.me.pub), x = own && this.loans.mine().find((m) => m.pub === p.pub), run = () => { d.remove(); this.dropMachine(h).catch((e) => this.canvas.note(e.message)); };
    const remove = !p || own || space.role === 'admin';
    const d = this.dialog(h.name, el('p', { textContent: p ? `${own ? 'Your machine' : `${this.canvas.nameOf(p.owner)}’s machine`}. It holds this canvas and can read it.` : 'It keeps a sealed copy of this canvas and cannot read it.' }), ...(x ? (this.loans.switches(x).length ? this.loans.switches(x) : [el('p', { className: 'small', textContent: 'It has no model to lend.' })]) : own ? [el('p', { className: 'small', textContent: 'It is away now. What it lends to the others here can be changed when it is back.' })] : []),
      this.button('Check this machine', () => { d.remove(); this.checkMachine(h); }),
      p && !own && el('p', { className: 'small', textContent: 'Only the owner can use its private models and ChatGPT plan or change what it lends.' }),
      el('p', { className: 'small', textContent: !remove ? 'Only the owner or an admin can take it out.' : p ? 'If you take it out, it no longer holds this canvas, and cannot read what is written from then on.' : 'If you stop using it, nothing more is sent there.' }), remove && this.row(this.button(p ? 'Take it out' : 'Stop using it', run, 'bad')));
  }
  checkMachine(h) {
    const result = el('p', { role: 'status' });
    const read = () => {
      const link = this.net.homes.get(h.id), [state, description] = machineStatus(h.id, link);
      result.textContent = !homesOf(this.space).some((m) => m.id === h.id) ? 'No longer on this canvas.' :
        !link ? 'No connection from here. Check the address and browser settings.' :
        state === 'away' ? link.no || 'Not connected. Check the machine and its address.' :
        state === 'wrong' ? 'A different machine is answering at this address.' :
        state === 'saved' ? 'Connected. This copy has finished sending its changes.' : `The machine ${state === 'full' ? '' : 'is '}${description}.`;
    };
    const line = (textContent) => el('p', { className: 'small', textContent });
    const d = this.dialog(`Check ${h.name}`, result,
      line(h.urls.some((u) => wide(u) && u.startsWith('https:')) ? 'This machine has an HTTPS address. Check it from both networks.' : 'These addresses may work only on one network. Use a reachable HTTPS address for a remote machine.'),
      line('1. Add a test record. Wait for saving to finish, then close this device’s canvas.'),
      line('2. On another network, open this canvas on a device already in it. Check the record and open a file. Edit the record and wait for saving to finish.'),
      line('3. Close that copy and reopen this one. Check the edit. A connection here alone cannot prove remote access.'),
      this.button('Check again', read));
    const off = this.space.on('links', read), close = d.remove;
    d.remove = () => { off(); close(); }; read();
  }
  /** A machine that has the key is taken out for good, by an admin or by its owner. One that only keeps a sealed copy is simply no longer used. */
  async dropMachine(h) {
    const { space } = this, p = this.keyholder(h), gone = () => space.set({ [h.id]: { $gone: true } }, `Stopped using ${h.name}`, false);
    if (p && space.role === 'admin') await space.turn({ out: [p.pub] }, `Took out ${h.name}`); else if (p) { if (space.self(space.me.pub) !== p.owner) return this.canvas.note(`Only ${this.canvas.nameOf(p.owner)} or an admin can take ${h.name} out.`); const on = [...space.sessions.values()].filter((s) => s.by === p.pub); if (!on.length) return this.canvas.note(`${h.name} is not there now. An admin can take it out all the same.`); for (const s of on) await space.say('leave?', {}, s.sid); }
    await gone(); if ((await this.kv.get('near'))?.id === homeOf(h.id)) await this.kv.set('near', null);
  }
  /** Goes. If nobody else could look after the canvas then, someone has to be named first. */
  leave() {
    const { space } = this, others = space.everyone().filter((p) => !p.machine && !space.isMe(p.pub)), last = space.role === 'admin' && others.length > 0 && !others.some((p) => p.role === 'admin'), heir = last ? el('select', { ariaLabel: 'The next admin' }, others.filter((p) => !p.device).map((p) => el('option', { value: p.pub, textContent: p.name }))) : null, alone = !others.length, stays = space.role !== 'admin' && space.everyone().some((p) => !p.machine && !p.me && space.isMe(p.pub));
    const d = this.dialog('Leave this canvas?', el('p', { textContent: alone ? 'Nobody else is in it. You can delete it from this computer instead, under Switch.' : `You and your machines see nothing new from then on.${stays ? ' Your other devices stay in until you leave on each of them.' : ''} What you have stays on this computer until you delete it. To come back you need a new link.` }), heir ? el('p', {}, 'You are the only admin. Who should be one after you? ', heir) : null, alone ? null : this.row(this.button('Leave', async (b) => {
      b.disabled = true; try { const mine = space.belongings(space.me.pub), boss = space.role === 'admin'; if (heir || (boss && mine.length)) await space.turn({ out: boss ? mine : [], role: heir ? Object.fromEntries(others.filter((p) => p.pub === heir.value || (p.device && p.owner === heir.value)).map((p) => [p.pub, 'admin'])) : {} }, heir ? `Made ${heir.selectedOptions[0].textContent} an admin` : 'Took my machines out'); if (!boss) for (const s of space.sessions.values()) if (mine.includes(s.by) && space.people.get(s.by).machine) await space.say('leave?', {}, s.sid); await space.leave(); d.remove(); this.toggle(false); } catch (e) { b.disabled = false; this.canvas.note(e.message); }
    }, 'bad')));
  }
  /** Someone who is out keeps what was here until then, and is told so for as long as they look at it. */
  outside() {
    const { space, canvas } = this; if (space.member) { if (this.gone) { this.gone.remove(); this.gone = null; canvas.layAll(); } return; } if (this.gone?.dataset.why === space.why) return; this.gone?.remove(); if (!space.why) return;
    this.gone = el('div', { id: 'gone' }, el('span', { textContent: space.why + (space.outside === 'copy' ? '' : ' What was here until then is still on this computer.') }), this.button('Delete it here', () => this.forget({ address: this.address, name: this.title })), this.button('Open another', () => this.pick())); this.gone.dataset.why = space.why; this.root.append(this.gone); canvas.layAll();
  }
  /** Deletes a canvas from this browser, and only from here. */
  forget(s) {
    const only = s.address === this.address && this.space.everyone().every((p) => space_(p)), d = this.dialog(`Delete “${s.name ?? 'Canvas'}” from this computer?`, el('p', { textContent: `${this.desktop?.remove ? 'It goes from this browser and the desktop list. A machine holding it keeps its copy.' : 'It goes from this browser and nowhere else.'}${only ? ' Nobody else has it, so unless a machine of yours keeps it, it is gone for good. Save a copy first if you are not sure.' : ' Others keep theirs.'}` }), this.row(this.button('Cancel', () => d.remove()), this.button('Delete it here', async () => { try { await this.desktop?.remove?.(s.address); } catch (e) { this.canvas.note(e.message); return; } this.net.tell({ forget: s.address }); const notice = new BroadcastChannel('tool-approvals:' + s.address); notice.postMessage('deleted'); notice.close(); if (s.address === this.address) { this.canvas.forgotten = true; this.net.close?.(); await this.space.close(); } await this.spaces.remove(s.address); for (const k of ['notes:', 'links:']) await this.kv.set(k + s.address, undefined); d.remove(); if (s.address === this.address) this.open(''); else this.pick(); }, 'bad')));
    function space_(p) { return p.me || p.machine; }
  }
  /** The ready-made tools that are not here yet, the most useful first: what somebody without a model can begin with. */
  handy() { const has = new Set(this.canvas.pieces().map((p) => READY.find((r) => numberOf(r, p.code) || r.code === p.code)?.name)); return ['Decide', 'Board', 'Notes', 'Whiteboard', 'Timer', 'Files', 'Jam', 'Duel', 'Studio', 'Deep zoom'].map((n) => READY.find((r) => r.name === n)).map(({ name, does, asked }) => ({ name, does, asked, here: has.has(name) })); }
  /** Puts a ready-made tool on the canvas. If one like it is here already, or what was in one, the new one can show the same or begin empty: that is asked. True once it is there. Pressed twice, it comes once. */
  add(r) { const all = (this.wanted ??= new Map()); if (!all.has(r.name)) all.set(r.name, this.offer(r).finally(() => all.delete(r.name))); return all.get(r.name); }
  async offer(r) {
    const { canvas } = this, gone = canvas.state.ever('_piece').map((p) => canvas.state.value(p.id, 'code')).filter((c) => typeof c === 'string'), there = alike(r, canvas.pieces(), canvas.state.kinds(), gone); if (!there.length) return this.put(r); const what = (x) => (x.count && r.of ? ` with ${x.count} ${r.of}${x.count === 1 ? '' : 's'}` : '');
    return new Promise((ok) => {
      const end = (made) => { d.remove(); ok(made); }, same = (x) => this.button('Show the same', () => end(this.put(r, x.n))), [one] = there, d = this.dialog(`Another ${r.name}`, el('p', { textContent: `${there.length > 1 ? 'There are some here already.' : one.names.length ? `${listed(one.names)} ${one.names.length > 1 ? 'are' : 'is'} here already${what(one) && `,${what(one)}`}.` : `What was in an earlier one is still here${what(one) && `: ${what(one).slice(6)}`}.`} The new one can show the same, or begin empty with ${r.of ? `${r.of}s` : 'records'} of its own.` }),
        there.length > 1 && el('div', { className: 'list' }, there.map((x) => el('div', { className: 'item' }, el('span', { className: 'grow' }, el('b', { textContent: x.names.length ? listed(x.names) : `An earlier ${r.name}` }), what(x) && el('small', { textContent: what(x).slice(6) })), same(x)))), this.row(there.length > 1 ? null : same(one), this.button('Begin empty', () => end(this.put(r, null)), 'primary'))); d.querySelector('header .plain').onclick = () => end(false);
    });
  }
  /** A copy shares the saved code’s record names. Only rewrite a known,
   * unmodified starter: a custom tool can compute names at run time. */
  copyTool(p) {
    const { canvas } = this;
    const starter = READY.find((r) => {
      const n = numberOf(r, p.saved);
      return n && apart(r, n) === p.saved;
    });
    const copy = async (separate) => {
      d.remove();
      let texts;
      try { texts = await canvas.forSharing(p); }
      catch (e) { return canvas.note(e.message); }
      if (!texts) return;
      const all = canvas.pieces(), [x, y] = canvas.spot(p.w, p.h);
      const code = separate ? apart(starter, free(starter, all, canvas.state.kinds(), true)) : p.saved;
      const tool = { name: another(p.name + ' copy', all.map((o) => o.name)), code, ...(p.libs && { libs: p.libs }), x, y, w: p.w, h: p.h };
      return canvas.put({ ...texts, ['_piece:' + shortId()]: tool }, `Copied ${p.name}`, true, () => {
        const now = canvas.piece(p.id);
        if (canvas.looking || now?.saved !== p.saved || now.mine !== p.mine || !samePins(now.libs, p.libs))
          throw Error('The tool changed. Check it before copying.');
        return true;
      });
    };
    const d = this.dialog(`Copy ${p.name} for everyone?`, el('p', { textContent: `This copies ${p.mine ? 'your personal' : 'the'} saved code, not the data. Both tools use the same records.${starter ? ' Or begin empty with separate records on this canvas.' : ''}` }),
      this.row(this.button('Cancel', () => d.remove()), this.button('Show the same', () => copy(false), 'primary'), starter && this.button('Begin empty', () => copy(true))));
  }
  /** `n`: an existing list number, null for an independent list, or 0 for the first one. Allocate inside the queue. */
  put(r, n = 0) { const { canvas } = this, { name, w, h } = r, id = '_piece:' + shortId(); return (this.adding = (this.adding ?? Promise.resolve()).catch(() => {}).then(async () => { const all = canvas.pieces(), at = n || free(r, all, canvas.state.kinds(), n === null), [x, y] = canvas.spot(w, h); if (!(await canvas.put({ [id]: { name: another(name, all.map((p) => p.name)), code: at > 1 ? apart(r, at) : r.code, x, y, w, h } }, `Added ${name}`))) return false; this.toggle(false); canvas.focus(id); canvas.lookAt(id, true); return true; })); }
  async pair(line, quiet = false) {
    if (!line.includes('#')) return this.keepAt(line); const { space, doors } = this, { url } = readPair(line), plain = doors.far && url.startsWith('http:'), own = plain || hereAt(url), at = new URL(line.trim());
    if (plain && mute()) throw Error(`Safari lets no page from the web reach a computer like this one. Open ${NAME} there, press “Open one”, and paste a link you make here: Invite, “Another device of mine”.`);
    if (plain) { if (!(await doors.ask())) throw Error('Your browser was not allowed to reach this computer. You can change that beside the address of this page.'); at.hostname = 'localhost'; } // a page from the web may call no plain address but that of the computer it is on, and the line has the one for the network. Whoever answers must know the secret in it
    const link = await space.invite({ kind: 'machine', hints: { name: this.title } }), got = await handOver(at.href, link).catch((e) => { throw plain ? Error(`Nothing answered on this computer, and a page from the web can reach no other one like this. On the other computer open ${NAME}, press “Open one”, and paste a link you make here: Invite, “Another device of mine”.`) : e; });
    if (own) { this.beside = { id: got.pub.slice(0, 10), url: at.origin }; await this.kv.set('near', this.beside); this.net.beside?.(this.beside); } // on this very computer: tried first, and only by this browser
    await space.set({ ['_canvas:home-' + got.pub.slice(0, 10)]: { name: got.name, urls: got.urls } }, `${got.name} holds this canvas now`, false); this.net.tell({ again: space.address }); if (quiet) return this.renew(); this.addingMachine = null; this.canvas.note(`${got.name} holds this canvas now.`); this.draw();
  }
  /** A machine that is told nothing but where the sealed changes go. */
  async keepAt(text) {
    let url; try { url = new URL(/^https?:\/\//.test(text) ? text : 'http://' + text).origin; } catch { throw Error('That is not an address. It looks like http://192.168.1.20:4747'); } if (this.doors.far && url.startsWith('http:') && (mute() || !hereAt(url))) throw Error(`A page from the web cannot reach a plain address like this one. Add it from ${NAME} on a computer in the same network, or give it an address that begins with https.`);
    const got = await greet(url), id = '_canvas:home-' + got.id; await this.space.set({ [id]: { name: got.name, urls: [url] } }, `${got.name} keeps a sealed copy now`, false); this.addingMachine = null; this.canvas.note(`${got.name} keeps a sealed copy now. It cannot read it.`); this.draw();
  }
  /** Who this browser is. In a canvas that came from elsewhere it may go by another key: see restore. */
  async me() { return (await this.kv.get('me')) ?? this.space.me; }
  async create() { const all = new Set((await this.spaces.all()).map((s) => s.name)); let name = 'New canvas'; for (let n = 2; all.has(name); n++) name = `New canvas ${n}`; this.open(await newSpace(await this.me(), { name }), true); }
  async pick() {
    const all = (await this.spaces.all()).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
    const list = el('div', { className: 'list' }, all.map((s) => el('div', { className: 'item' },
      el('button', { className: 'item grow', onclick: () => this.open(s.address.slice(0, 12)) },
        el('b', { textContent: s.name ?? 'Canvas' }), el('small', { textContent: s.address === this.address ? 'open now' : s.at ? when(s.at) : '' })),
      this.button('Delete', () => { d.remove(); this.forget(s); }))));
    const d = this.dialog('Your canvases', list);
    if (this.desktop?.import) d.append(this.button('Add missing canvases to desktop', async () => {
      if (!await this.canvas.ask({ title: 'Keep these memberships on disk?', text: 'For canvases not already on the desktop, this saves their links and your signing key on this computer. Existing memberships stay unchanged.', yes: 'Save on desktop' })) return;
      try { await this.desktop.import(); d.remove(); this.canvas.note('Reload the desktop window to see the added canvases.'); }
      catch (e) { this.canvas.note(e.message); }
    }));
    const desktop = this.desktop;
    if (!desktop?.watching) return;
    const extra = el('div', { className: 'list held' }), have = new Set(all.map((s) => s.address));
    list.append(extra);
    let opening = false;
    try {
      for await (const { rows, loading } of desktop.watching(() => d.isConnected && !opening)) {
        const held = rows.filter((h) => !have.has(h.address));
        if (!held.length) return extra.remove();
        const focused = extra.contains(document.activeElement) && document.activeElement.dataset.address;
        extra.replaceChildren(el('p', { className: 'small', textContent: 'Also held by this desktop' }));
        if (held.some((h) => h.ready && h.allowed && !h.known)) extra.append(el('p', { className: 'small', textContent: desktop.joining }));
        for (const h of held) {
          const reason = !h.ready ? (loading ? 'Loading…' : 'Not ready · try again later') : !h.allowed ? 'Ask for an invitation' : null;
          const action = reason ? el('small', { textContent: reason }) : this.button(h.known ? 'Reopen' : 'Join as a member', async (b) => {
            if (opening) return;
            opening = b.disabled = true;
            try { this.open(await desktop.open(h)); }
            catch (e) { opening = b.disabled = false; this.canvas.note(e.message); }
          });
          action.dataset.address = h.address;
          extra.append(this.item(desktop.label(h), action));
          if (focused === h.address) action.focus({ preventScroll: true });
        }
        if (held.every((h) => h.ready)) break;
      }
    } catch (e) { if (d.isConnected) this.canvas.note(e.message); }
  }

  // --- looking back
  back() {
    const { space, canvas } = this, order = space.history.order(), n = canvas.looking ? order.findIndex((e) => e.id === canvas.looking.last) + 1 : order.length, range = el('input', { type: 'range', min: 1, max: Math.max(order.length, 2), value: n, ariaLabel: 'Look back' }), said = el('p', { className: 'small' });
    const tell = (k) => { range.style.setProperty('--at', `${(100 * (k - 1)) / Math.max(order.length - 1, 1)}%`); const e = order[k - 1]; said.textContent = k >= order.length ? `Now. ${order.length} changes so far.` : `${when(e.at)} · ${space.people.get(e.by)?.name ?? 'Someone'}: ${e.why || (e.do === 'join' ? 'came in' : 'a change')}`; }; tell(n);
    range.oninput = () => { tell(+range.value); clearTimeout(this.sliding); this.sliding = setTimeout(() => { canvas.look(+range.value >= order.length ? null : +range.value, order); this.acts.hidden = !canvas.looking; this.brief(); }, 90); }; range.onchange = () => this.brief();
    const may = space.may('set', { '_piece:x': 1 }), boss = space.role === 'admin'; const acts = this.row(may && this.button('Bring all of it back', () => canvas.bringBack(canvas.looking.n, null, true).then(() => this.draw())), may && this.button('Tools and theme only', () => canvas.bringBack(canvas.looking.n, ['_piece', '_theme']).then(() => this.draw())), boss && this.button('Erase this for good…', () => this.erase(space.history.order().find((e) => e.id === canvas.looking?.last))), this.button('Back to now', () => { clearTimeout(this.sliding); canvas.look(null); this.draw(); }, 'primary')); this.acts = acts; /* it may be drawn anew while the slider is still settling */ acts.hidden = !canvas.looking;
    if (canvas.looking) this.folds.set('back', true);
    const back = this.part('back', 'Look back', '', range, said, acts);
    back.firstChild.append(this.button('Undo', () => canvas.undo(), 'plain'), this.button('Redo', () => canvas.undo({ again: true }), 'plain'));
    return back;
  }
  /** What one change wrote, with everything that was ever in the same records, is erased from every copy. */
  erase(e) {
    const { space, canvas } = this, ids = e?.do === 'set' ? Object.keys(e.v) : []; if (!ids.length) return canvas.note(e?.bare ? 'What this change wrote is erased already.' : 'There is nothing in this change that could be erased.'); const word = (id) => { const r = space.state.records.get(id), v = r && Object.fromEntries([...r.fields].map(([f, l]) => [f, l[0].v])); return String(v?.name ?? v?.title ?? v?.text ?? id).slice(0, 60); };
    const boxes = ids.slice(0, 60).map((id) => el('label', { className: 'item' }, el('input', { type: 'checkbox', checked: ids.length === 1, value: id }), el('span', { className: 'grow' }, el('b', { textContent: word(id) }), el('small', { textContent: id.split(':')[0] })))), d = this.dialog('Erase for good', el('p', { textContent: 'Everything that was ever written in these goes from every copy, and from the machines that keep them. It cannot be brought back, by you or anyone else.' }), el('div', { className: 'list' }, boxes), this.row(this.button('Cancel', () => d.remove()), this.button('Erase for good', async () => { const want = boxes.map((b) => b.querySelector('input')).filter((i) => i.checked).map((i) => i.value); if (!want.length) return; d.remove(); canvas.look(null); try {
        const saved = await space.erase(want, 'Erased something for good');
        canvas.note(saved ? 'Erased. Copies that are away now lose it when they come back.' : 'Erasure pending. Keep this tab open while storage retries.');
      } catch (x) { canvas.note(x.message); } this.draw(); }, 'bad')));
  }

  /** A box in the middle, to read or decide one thing. The keyboard goes into it, and then back to where it was; but it is never taken from somebody who is typing. */
  dialog(title, ...kids) {
    const from = this.canvas.where, d = el('div', { className: 'card dialog', role: 'dialog', ariaLabel: title, tabIndex: -1 }, el('header', {}, el('b', { textContent: title }), this.button('×', () => d.remove(), 'plain')), ...kids), gone = d.remove.bind(d);
    d.remove = () => { const inside = d.contains(document.activeElement); gone(); const to = from?.isConnected ? from : this.el.hidden ? null : this.el; if (inside && to) this.canvas.goTo(to); }; // the panel may have been drawn anew meanwhile
    this.canvas.cards.append(d); new Floating(d, { head: d.firstChild, narrow: () => this.canvas.narrow, hold: (on) => this.canvas.grabbing(on) }); if (!/^(IFRAME|INPUT|TEXTAREA|SELECT)$/.test(from?.tagName)) d.focus({ preventScroll: true }); return d;
  }
  versions(p) {
    const { canvas } = this, list = canvas.versions(p.id), all = canvas.shapes && !p.mine, use = (v) => { d.remove(); if (all) canvas.put({ [p.id]: { code: v.code, ...(v.libs && { libs: v.libs }) } }, `Back to an earlier ${p.name}`); else canvas.wear(p.id, v.code, v.libs, v.change); }; // whoever has a version of their own, or may change nothing for the others, changes what they see themselves
    const change = canvas.author(p.id, true).change;
    const active = list.findIndex((v) => v.code === p.code && samePins(v.libs, p.libs));
    const files = !p.dock && !canvas.looking && el('details', { className: 'tool-files' },
      el('summary', { textContent: 'Send or review a tool file' }),
      this.row(this.button('Send a tool file', () => { d.remove(); sendTool(this, p, change); }),
        this.button('Review a tool file', () => { d.remove(); chooseTool(this, p); })));
    const d = this.dialog(`Versions of ${p.name}`, files, el('p', { className: 'small', textContent: 'Changing the tool version does not undo later changes to its records.' }), el('div', { className: 'list' }, list.map((v, i) => el('div', { className: 'item' }, el('span', { className: 'grow' }, el('b', { textContent: v.why || 'A change' }), el('small', { textContent: `${this.canvas.nameOf(v.by)}, ${when(v.at)}` })), i === active ? el('small', { textContent: 'in use' }) : this.button(all ? 'Use this' : 'Use it for me', () => use(v)), this.button('What changed', () => { d.remove(); this.writing.open(p, v.change); })))));
  }
  /** Two people changed one piece at the same moment. Neither version is lost; a model can make one of the two. */
  both(p, others) {
    const { canvas } = this, who = canvas.nameOf(canvas.author(p.id, true).by), name = (o) => canvas.nameOf(o.by), take = (code, libs, why) => { d.remove(); canvas.put({ [p.id]: { code, ...(libs && { libs }) } }, why); }, d = this.dialog(`${p.name} was changed twice at once`, el('p', { textContent: `You see the version by ${who}.` }), el('div', { className: 'list' }, others.map((o) => el('div', { className: 'item' }, el('b', { className: 'grow', textContent: `The one by ${name(o)}` }), this.button('Use it', () => take(o.v, canvas.versions(p.id).find((v) => v.change === o.change)?.libs, `Took ${name(o)}’s ${p.name}`))))), this.row(this.button('Keep this one', () => take(p.shared, canvas.pins(p.id), `Kept ${who}’s ${p.name}`)), this.button('Make one of both', () => { if (canvas.lacks()) return; d.remove(); canvas.build(`Two people changed this piece at the same moment. Make one version that has what each of them added.\n\n${others.map((o) => `The version by ${name(o)}:\n\`\`\`html\n${o.v}\n\`\`\``).join('\n\n')}`, p.id, null, false, false, false, `One ${p.name} out of the versions that were made at once`); }, 'primary')));
  }
  lost({ name, count, of, names, signal }) {
    return new Promise((ok) => {
      const d = this.dialog(`The new ${name} shows less`, el('p', { textContent: `${count} of ${of} that you could see are no longer shown: ${names}${count > 3 ? ' and more' : ''}. They are still saved.` }),
        this.row(this.button('Keep the old one', () => d.remove()), this.button('That is fine', () => end('use')), this.button('Have it show them', () => end('mend'), 'primary')));
      const close = d.remove, end = (v) => { signal?.removeEventListener('abort', d.remove); close(); ok(v); };
      d.remove = () => end('keep'); signal?.addEventListener('abort', d.remove, { once: true });
      if (signal?.aborted) d.remove();
    });
  }

  // --- a copy in a file: everything, still sealed, with the key to it and one that may do here what this person may, so that whoever has the file can go on as they were. Their own key opens other
  // canvases too: it stays here
  async confirmSave() {
    const yes = await this.canvas.ask({ title: 'Save a private backup?', text: 'This includes the key, records and history. Whoever has it may be able to act as you here. For sharing, send a file or invite someone instead. Large or unavailable attachments may not fit.', yes: 'Prepare backup' });
    if (!yes) return;
    try { await this.save(); } catch (e) { this.canvas.note(`Could not prepare the backup: ${e.message}`); }
  }
  async save() {
    const { space } = this, { name, color } = space.me, key = await space.copyKey((await this.spaces.get(space.address))?.copy).catch(() => null), urls = homesOf(space).flatMap((h) => h.urls), link = linkOf({ address: space.address, key: space.history.keys.get(space.history.kid), hints: { name: this.title, began: space.history.began, ...(urls.length && { homes: urls.slice(0, 4) }) } });
    if (key) {
      await this.spaces.update(space.address, (r) => (r ? { ...r, copy: key } : null)); // the next copy gets the same one
      await this.desktop?.update?.(space.address, 'copy').catch((e) => this.canvas.note(e.message));
    }
    // Snapshot the changes and file records together, before waiting on any parts.
    const changes = [...space.history.log.values()].sort(later).map((e) => e.s);
    const slow = setTimeout(() => this.canvas.note('Getting the files together…'), 1500);
    const { files, entries, bits } = await packFiles(space).finally(() => clearTimeout(slow));
    const left = entries.flatMap((why, i) => why === 'included' ? [] : [`${files[i].name}: ${why}`]);
    if (left.length && !await this.canvas.ask({ title: `Partial backup: ${left.length} of ${files.length} files missing`, text: left.slice(0, 5).join('; '), yes: 'Download partial copy' })) return;
    const manifest = { version: 1, changes: changes.length, files: entries };
    const own = JSON.stringify({ kind: 'canvas', link, ...(key && { me: { ...key, name, color } }), changes, manifest });
    const blob = new Blob([own.slice(0, -1), ',"parts":{', ...bits, '}}'], { type: 'application/json' });
    const nameOf = this.title.replace(/[^\p{L}\p{M}\p{N} _-]+/gu, '').trim() || 'canvas';
    const a = el('a', { href: URL.createObjectURL(blob), download: `${nameOf}${left.length ? '-partial' : ''}.${NAME.toLowerCase()}` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    this.canvas.note(`${left.length ? 'Partial backup' : 'Backup'} prepared with ${files.length - left.length} of ${files.length} files. Check the download finished. Keep it safe: whoever has it can ${key ? 'do here what you can' : 'read all of it'}.`, null, null, 12_000);
  }
  load() { const i = el('input', { type: 'file' }); i.onchange = async () => { try { const id = await this.restore(await i.files[0].text()); if (id) this.open(id); } catch (e) { this.canvas.note(`That file could not be opened: ${e.message}`); } }; i.click(); }
  /** Puts a saved canvas on this computer. The key in it lets this computer in, as another device of whoever saved it. Files from before 0.0.7 have that person's own key. If it is a guest's, who can let
   * nobody in, they go on under it, in this canvas alone. */
  async restore(text) {
    const f = JSON.parse(text), link = readLink(f.link), { address } = link, me = await this.me(), old = f.me?.pub ? f.me : null, { storeFor } = await import('../core/store-web.mjs'), { History } = await import('../core/history.mjs'), h = new History({ ...link, me: old ?? me }); await h.take(await h.read(f.changes)); if (!h.log.size) throw Error('There is no canvas in it.');
    const verified = await verifyFiles(h, f);
    if (verified.missing.length && !await this.canvas.ask({ title: `Partial backup: ${verified.missing.length} files missing`, text: `You may need another copy for: ${verified.missing.slice(0, 5).map((r) => r.name).join(', ')}.`, yes: 'Load partial copy' })) return null;
    const own = old && !(await letIn(h, old, me, 'Loaded a saved copy')) ? asBefore(h, old, me) : null;
    const store = storeFor(address);
    await verified.store(store.parts);
    await store.add([...h.log.values()]);
    await this.spaces.update(address, (r) => ({ cursors: {}, name: link.hints.name ?? 'Canvas', ...(own && { me: own }), ...r, link: r?.link ?? f.link, older: r ? [...new Set([f.link, ...(r.older ?? [])])].slice(0, 7) : [], address, at: Date.now() })); return address.slice(0, 12);
  }
}
