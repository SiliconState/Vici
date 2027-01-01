// Choosing a model: the ones that were found, a provider with a sign-in or a key, a server by its address, or what runs on this computer.
import { NAME } from '../name.mjs'; import { el } from './canvas.mjs'; import { ChatGPT } from './chatgpt.mjs'; import { quoted } from './lend.mjs'; import { mute } from './reach.mjs';
import { PROVIDERS, deepSeek, nameOf, offered, variant } from '../models/providers.mjs'; import { canSignIn, signIn } from '../models/signin.mjs'; import { HERE, isHere } from '../models/models.mjs';
import { title } from '../models/effort.mjs';
const OPEN = 'https://openrouter.ai/api/v1';
/** What to do about a program that is there and does not answer this page. All kinds of programs use llama.cpp's port, so it may be another one; about the ports that are left out nothing is known. */
const none = (who) => `${who}, but answers no page from the web that it was not told about.`, SHY = [[11434, () => `${none('Ollama runs on this computer')} Start it with OLLAMA_ORIGINS=${location.origin} set, then look again.`], [1234, () => `${none('LM Studio runs on this computer')} Switch on “Enable CORS” in its server settings, then look again.`], [8080, () => `${none('Something is at port 8080 on this computer')} If it is llama.cpp, start it with --cors-origins ${location.origin}, then look again.`]];

/** Put Flash and Pro on one line only when they come from the same source.
 * Keep independently configured keys separate, each with its own Forget. */
function choices(routes) {
  const rows = [], pairs = new Map();
  for (const r of routes) {
    const at = r.id.lastIndexOf('|'), source = r.id.slice(0, at), model = r.id.slice(at + 1);
    const kind = !r.separate && variant(model), server = source.replace(/^machine:[^|]+\|/, '');
    if (kind && (server === 'spindle:deepseek' || (server.startsWith('url:') && deepSeek(server.slice(4))))) {
      const other = pairs.get(source);
      if (other && !other[kind]) { other[kind] = r; continue; }
      const row = { [kind]: r, first: r }; pairs.set(source, row); rows.push(row);
    } else rows.push({ first: r });
  }
  return rows;
}

export class Choice {
  constructor(sheet) {
    this.sheet = sheet; this.adding = null; this.says = ''; this.gpt = new ChatGPT(sheet);
    const { canvas, desktop, models } = sheet;
    if (desktop?.claude) canvas.onClaude = () => {
      // An old failed request must not switch a newer choice or discard a key form.
      if (this.adding || !desktop.claude.routes().some(r => r.id === models.picked?.id)) return canvas.panel('model');
      this.useClaude(desktop.claude, true);
    };
    canvas.onRefused = e => {
      if (e.why !== 'claude' || !canvas.onClaude) return this.gpt.refused(e);
      this.refused?.remove();
      this.refused = canvas.note(e.message, 'Sign in to Claude', canvas.onClaude, 60_000);
    };
  }
  // The picker describes the next request, not a past answer. Never launch
  // the CLI from route discovery, a repaint or an unsolicited panel request.
  async checkVersions() {
    const { desktop, models } = this.sheet, cli = desktop?.claude;
    if (!cli || models.localOnly || !cli.routes().some(r => r.id === models.picked?.id)) return;
    if (this.lookup || Date.now() < this.freshUntil) return;
    const lookup = this.lookup = new AbortController();
    this.versions = null;
    this.sheet.renew();
    const versions = await cli.versions(lookup.signal).catch(() => ({}));
    if (this.lookup !== lookup) return;
    this.lookup = null;
    this.versions = versions;
    if (Object.keys(versions).length) this.freshUntil = Date.now() + 300_000;
    this.sheet.renew();
  }
  claudeName(alias) {
    const version = this.versions?.[alias], name = title(alias);
    return !version ? name : version.startsWith(name + ' ') ? version : `${name} · ${version}`;
  }
  family(cli) {
    const { sheet } = this, { models } = sheet, routes = cli.routes();
    const families = routes.filter(r => r.alias), pins = routes.filter(r => r.exact);
    const rows = families.map(({ id, alias }) => this.route(id, this.claudeName(alias), '', `Claude Code · ${this.claudeName(alias)}`));
    const missing = families.some(r => !this.versions?.[r.alias]);
    const pick = el('select', { ariaLabel: 'Exact Claude version', disabled: models.localOnly,
      onchange: () => models.choose(pick.value).then(() => sheet.draw()).catch(e => this.say(e.message)) },
      el('option', { value: '', textContent: 'Choose a version', disabled: true }),
      ...pins.map(r => el('option', { value: r.id, textContent: r.exact })));
    pick.value = models.picked?.exact ? models.picked.id : '';
    return el('div', { className: 'family', role: 'group', ariaLabel: 'Claude Code' },
      el('div', { className: 'families' }, ...rows),
      sheet.models.localOnly ? null : this.lookup ? el('small', { role: 'status', textContent: 'Checking Claude versions…' }) : missing ?
        el('small', {}, 'Some versions are unknown. ', sheet.button('Check versions', () => { this.freshUntil = 0; this.checkVersions(); }, 'link')) : null,
      el('label', { className: 'row', title: 'Request a specific version if your plan allows it. Pick a family above to follow Claude Code again.' }, 'Exact version', pick));
  }
  part(company) {
    const { sheet } = this, { models, loans } = sheet;
    const cli = sheet.desktop?.claude, ids = new Set(cli?.routes().map(r => r.id)), selected = ids.has(models.picked?.id);
    const all = choices(models.all.filter(r => !ids.has(r.id)));
    const nearest = models.all.find(r => !r.alternative && (!models.localOnly || r.near === 0));
    const automatic = nearest && all[0]?.Flash && all[0].Pro && nearest === all[0].first ? `DeepSeek ${nearest === all[0].Flash ? 'Flash' : 'Pro'}` : nearest?.name;
    const current = models.first;
    const hint = !current ? models.localOnly ? 'This device only' : models.chosen ? 'Unavailable' : 'Choose a model'
      : selected ? `Claude · ${current.exact ?? this.claudeName(current.alias)}` : models.chosen ? current.name : `Auto · ${automatic}`;
    // A saved server can be offline or outside the short list. Its key must
    // still be removable. Read the addresses once for the whole panel.
    const routes = all.map(({ first: r, Flash, Pro }) => Flash && Pro ? this.deepSeek(Flash, Pro) : this.route(r.id, r.name, r.where ?? '')), others = el('div', { hidden: true });
    this.saved().then((servers) => {
      for (const s of servers) {
        const i = all.findIndex(({ first, Flash, Pro }) => [first, Flash, Pro].some((r) => r && this.is(s, r.id)));
        const name = s.name ?? (URL.canParse(s.base) ? new URL(s.base).host : 'Model server');
        const forget = el('button', { className: 'plain', textContent: '×', title: s.key ? 'Forget it, and its key' : 'Forget it', ariaLabel: `Forget ${name}`, onclick: (e) => { e.preventDefault(); this.forget(s); } });
        if (i >= 0) routes[i].append(forget);
        else {
          others.hidden = false;
          others.append(sheet.row(el('small', { className: 'grow', textContent: `Saved · ${name}${s.model ? ` · ${s.model}` : ''}` }), forget));
        }
      }
    });
    const auto = (all.length || models.chosen) ? this.route(null, 'Automatic', !nearest ? (models.localOnly ? 'none on this device' : 'none available') : models.chosen ? 'Nearest available' : `now ${automatic}`) : null;
    // Keep the current choice within reach even on servers with long catalogs.
    const limit = selected ? 0 : 4, picked = all.findIndex(row => Object.values(row).includes(current));
    const front = routes.filter((_, i) => i < limit || i === picked), rest = routes.filter((_, i) => i >= limit && i !== picked);
    const privacy = [models.localOnly && 'Device only', models.schemaOnly && 'No samples'].filter(Boolean).join(' · ');
    return sheet.part('model', 'Model', hint,
      auto, selected && this.family(cli), ...front, this.effort(current),
      !current && (models.chosen || models.localOnly) && el('p', { className: 'small', textContent: models.lacking() }),
      rest.length > 0 && sheet.fold('other-models', 'Other models', String(rest.length), rest),
      others, this.gpt.view(),
      this.says && el('p', { className: 'small', role: 'status', textContent: this.says }),
      this.adding ?? this.providers(cli, selected, all.length > 0 || selected),
      sheet.fold('context', 'Privacy & context', privacy, [
        sheet.tick('Only models on this device', models.localOnly, (localOnly) => models.policy({ localOnly })),
        sheet.tick('Leave out what is in the records, the chat and who is here', models.schemaOnly, (schemaOnly) => models.policy({ schemaOnly })),
        models.large !== null && sheet.tick('Read more of a large canvas, even if it takes longer', models.large, (on) => models.read(on)),
        el('p', { className: 'small', textContent: 'Your words and tool code always go along. Use the eye to preview them. Tools you allow can ask their own questions.' }),
      ]),
      ...loans.lenders.map((l) => sheet.row(el('span', { className: 'grow', textContent: `${l.name} has ${quoted(l.models)}` }), l.sids.length ? sheet.button('Ask to use it', () => loans.borrow(l)) : el('small', { textContent: 'away now' }))),
      ...(company ? loans.mine().filter((x) => !x.pub).flatMap((x) => loans.switches(x)) : []));
  }
  providers(cli, selected, configured) {
    const { sheet } = this, { extras, doors, plans } = sheet, own = !extras.models;
    const ways = el('div', { className: 'sign-ins' },
      ...this.gpt.ways(!configured),
      cli && sheet.button(selected ? 'Sign in to Claude again' : 'Continue with Claude', () => this.useClaude(cli, selected)),
      cli && el('small', { textContent: selected ? 'Keeps your model and effort. Plan limits and extra usage charges may apply.' : 'Claude Code sends prompts and context online across canvases here, including waiting requests and tools you allow. Plan limits and extra usage charges may apply.' }),
      own && canSignIn() && sheet.button('Sign in with OpenRouter', () => sheet.canvas.saveNow().then(() => signIn(sheet.kv, `${NAME} in this browser`)).catch((e) => this.say(e.message)), configured || plans.all.length ? '' : 'primary'),
      doors.far && sheet.button('Look on this computer', (b) => this.here(b)),
      ...(extras.models ?? []).map((x) => sheet.button(x.text, x.run)),
      sheet.cells(own ? 2 : 1, [own && ['Use a key', () => this.show(this.withKey())], ['Add one by address', () => this.show(this.address())]]));
    return configured ? sheet.fold('providers', 'Providers', 'Accounts, keys & servers', [ways]) : ways;
  }
  address() {
    const field = this.sheet.field('http://127.0.0.1:8080/v1', 'Add', (v) => this.byAddress(v));
    field.firstChild.append(this.sheet.button('×', () => this.show(null), 'plain'));
    return field;
  }
  useClaude(cli, again = false) {
    if (this.connecting?.isConnected) return this.connecting.focus();
    this.lookup?.abort(); this.lookup = null; this.versions = null; this.freshUntil = 0;
    const stop = new AbortController();
    const { sheet } = this, { models } = sheet, was = models.chosen;
    const status = el('p', { role: 'status' }), help = el('p', { className: 'small', hidden: true });
    const retry = sheet.button('Try again', () => start(), 'primary');
    const d = this.connecting = sheet.dialog(again ? 'Sign in to Claude again' : 'Continue with Claude', status, help,
      sheet.row(sheet.button('Cancel', () => d.remove(), 'plain'), retry));
    d.classList.add('claude');
    let attempt;
    const close = d.remove;
    d.remove = () => {
      if (stop.signal.aborted) return;
      stop.abort(); attempt?.abort(); this.connecting = null; close();
    };
    addEventListener('pagehide', d.remove, { once: true, signal: stop.signal });
    const available = async () => {
      await models.settings();
      if (models.localOnly) throw Error('Claude runs online. Turn off “Only models on this device” first.');
      if (was !== models.chosen) throw Error('Your model choice changed. Close this window and check before switching.');
      return d.isConnected;
    };
    const start = async () => {
      attempt?.abort();
      const current = attempt = new AbortController();
      const live = () => !current.signal.aborted && d.isConnected;
      retry.hidden = help.hidden = true;
      status.textContent = 'Checking Claude Code on this computer…';
      const waiting = () => {
        if (!live()) return;
        status.textContent = 'Finish signing in to Claude in your browser. This window will update automatically.';
        help.textContent = 'No tab opened? Check your default browser, then open sign-in again. Use the newest tab.';
        retry.textContent = 'Open browser again';
        retry.hidden = help.hidden = false;
      };
      try {
        if (!await available() || !live()) return;
        await cli.connect(again, current.signal, waiting);
        if (!live()) return;
        retry.hidden = help.hidden = true;
        status.textContent = 'Signed in. Checking your model settings…';
        if (!await available() || !live()) return;
        // Reconnecting must not reset a chosen model or resend a failed prompt.
        if (!again) await models.chooseOnline(cli.routes()[0].id, was, current.signal);
        if (!live()) return;
        d.remove(); sheet.folds.set('providers', false); this.show(null);
        if (models.first && cli.routes().some(r => r.id === models.first.id)) {
          this.refused?.remove();
          if (!sheet.el.hidden) this.checkVersions();
          for (const w of sheet.canvas.works) if (w.why === 'claude') w.resolved = true;
          sheet.canvas.tellAll('work');
          sheet.canvas.note(again ? 'Signed in to Claude. Send your request when you’re ready.' : `${models.first.name} answers now.`, 'Model settings', () => sheet.canvas.panel('model'));
        }
      } catch (e) {
        if (!live()) return;
        help.hidden = true;
        retry.textContent = 'Try again';
        status.textContent = e.name === 'TimeoutError' ? 'Sign-in timed out. Try again.' : e.message;
        if (e.install) status.append(' ', el('a', { href: 'https://code.claude.com/docs/en/setup', target: '_blank', rel: 'noreferrer', textContent: 'Get Claude Code' }));
        retry.hidden = was !== models.chosen || models.localOnly;
      }
    };
    start();
  }
  deepSeek(Flash, Pro) {
    const { models } = this.sheet, where = Flash.near === 3 ? '' : Flash.where;
    const choice = (r, textContent) => el('label', { title: r.name },
      el('input', { type: 'radio', name: 'model', value: r.id, ariaLabel: `DeepSeek ${textContent}${where ? ` · ${where}` : ''}`, checked: models.picked === r, disabled: models.localOnly,
        onchange: () => models.choose(r.id).then(() => this.sheet.draw()) }), el('span', { textContent }));
    return el('div', { className: 'pick deepseek' }, el('span', { textContent: 'DeepSeek' }), where && el('small', { textContent: where, title: where }),
      el('div', { className: 'days' }, choice(Flash, 'Flash'), choice(Pro, 'Pro')));
  }
  effort(route) {
    if (!route?.efforts?.length) return null;
    const { models } = this.sheet, steps = ['auto', ...route.efforts], value = steps.indexOf(models.effort(route));
    const pick = el('input', { type: 'range', min: 0, max: steps.length - 1, step: 1, value, ariaLabel: 'Reasoning effort' }), level = el('span');
    const show = () => {
      const v = steps[pick.value];
      level.textContent = pick.ariaValueText = v === 'auto' && route.defaultEffort ? `Auto (${title(route.defaultEffort)})` : title(v);
      pick.style.setProperty('--at', `${100 * pick.value / pick.max}%`);
    };
    show(); pick.oninput = show;
    pick.onchange = () => models.setEffort(steps[pick.value], route).catch((e) => this.say(e.message));
    const row = el('label', { className: 'effort', title: 'Auto uses the model’s default. More effort can take longer and cost more.' }, 'Effort', pick, level);
    if (route.defaultEffort) level.dataset.auto = `Auto (${title(route.defaultEffort)})`;
    return row;
  }
  route(id, name, where, label = name) {
    const { models } = this.sheet, on = id === null ? !models.chosen : models.picked?.id === id, box = el('label', { className: 'pick' + (on ? ' on' : '') }, el('input', { type: 'radio', name: 'model', value: id ?? '', ariaLabel: [label, where].filter(Boolean).join(' · '), checked: on, disabled: !!id && models.localOnly && models.all.find((r) => r.id === id)?.near !== 0, onchange: () => models.choose(id).then(() => this.sheet.draw()) }), el('span', { textContent: name, title: name }), where && el('small', { textContent: where, title: where }));
    return box;
  }
  saved = async () => (await this.sheet.kv.get('servers')) ?? [];
  is(s, id) { return id === `url:${s.base}|${s.model}` || (!s.model && id.startsWith(`url:${s.base}|`)); }
  async forget(s) {
    await this.sheet.kv.change('servers', (all = []) => {
      const rest = all.filter((x) => x.base !== s.base || x.model !== s.model || x.key !== s.key);
      // A separately configured key must not take over the forgotten route.
      if (rest.length === all.length || !deepSeek(s.base) || !variant(s.model)) return rest;
      return rest.map((x) => x.base === s.base && variant(x.model) ? { ...x, separate: true } : x);
    });
    await this.sheet.models.serversChanged(); this.sheet.draw();
  }

  show(form) {
    // A browser sign-in can finish after the owner starts setting up a
    // different provider. Never let that completion throw away a new form.
    this.connecting?.remove();
    this.says = ''; this.adding = form;
    if (form) this.sheet.folds.set('model', true);
    this.sheet.draw();
    if (form && !this.sheet.el.hidden) this.sheet.inSight(form);
  }
  say(text) { this.says = text; this.sheet.draw(); }
  async take(s, stay = false) {
    const { kv, models } = this.sheet;
    // A typo must not discard the last working address or key. Providers
    // with an explicit model have already listed it in the previous step.
    const checked = s.model ? null : await models.addresses.checkServer(s);
    if (checked && !checked.routes.length) return false;
    await kv.change('servers', (all = []) => [...all.filter((x) => x.base !== s.base || (x.model && s.model && x.model !== s.model)), s]);
    const found = (await models.serversChanged(checked)).find((r) => this.is(s, r.id) || r.also.some((id) => this.is(s, id)));
    if (!found) return false;
    if (s.model && (!models.localOnly || found.near === 0)) await models.choose(found.id);
    if (!stay) { this.sheet.folds.set('providers', false); this.show(null); } return true;
  }

  /** A provider and a key, and then which of its models. */
  withKey() {
    const { sheet } = this, why = el('p', { className: 'small bad' }), get = el('a', { target: '_blank', rel: 'noreferrer', textContent: 'Get a key', hidden: true }), key = el('input', { type: 'password', placeholder: 'Your key', autocomplete: 'off', spellcheck: false, ariaLabel: 'Your key' });
    const pick = el('select', { ariaLabel: 'Provider', onchange: () => { get.href = PROVIDERS.find((p) => p.base === pick.value).keys; get.hidden = false; key.focus(); } }, el('option', { value: '', textContent: 'Which provider?', disabled: true, selected: true }), PROVIDERS.map((p) => el('option', { value: p.base, textContent: p.name })));
    const go = sheet.button('Go on', async () => { const base = pick.value, k = key.value.trim(); if (!base) return pick.focus(); if (!k) return key.focus(); why.textContent = ''; go.disabled = true; try { this.show(this.which(base, k, await offered({ base, key: k }))); } catch (e) { why.textContent = e.message; } go.disabled = false; }, 'primary'); key.onkeydown = (e) => { if (e.key === 'Enter') go.click(); };
    return el('div', {}, sheet.row(pick, get), sheet.row(key, go, sheet.button('×', () => this.show(null), 'plain')), why, el('p', { className: 'small', textContent: 'The key stays in this browser and goes to that provider only. What you ask for is sent there too, with what the tools need from the canvas.' }));
  }
  which(base, key, list, now = null) {
    const { sheet } = this, name = nameOf(base) ?? 'That server';
    if (deepSeek(base) && list.length === 2 && list.every((m) => variant(m.id)) && variant(list[0].id) !== variant(list[1].id)) {
      const choices = ['Flash', 'Pro'].map((kind) => sheet.button(kind, async () => {
        for (const b of choices) b.disabled = true;
        const model = list.find((m) => variant(m.id) === kind).id;
        try { if (!await this.take({ base, key, name, model })) this.say(`${name} does not answer.`); }
        catch (e) { this.say(e.message); }
        finally { for (const b of choices) b.disabled = false; }
      }));
      return sheet.row(el('span', { className: 'grow', textContent: name }), ...choices, sheet.button('×', () => this.show(null), 'plain'));
    }
    const pick = el('select', { ariaLabel: 'Model' }, list.map((m) => el('option', { value: m.id, textContent: m.name })));
    const signed = sheet.models.localOnly ? `You are signed in. “${now}” is saved but cannot answer with This device only.` : `You are signed in. “${now}” answers now.`;
    return el('div', {}, el('p', { className: 'small', textContent: now ? `${signed} ${name} has ${list.length} more to choose from.` : `${name} has ${list.length === 1 ? 'this one' : `${list.length} models`} for you. Which one should answer?` }), sheet.row(pick, sheet.button('Use it', async (b) => { b.disabled = true; if (!(await this.take({ base, key, name, model: pick.value }))) this.say(`${name} does not answer.`); }, 'primary'), sheet.button('×', () => this.show(null), 'plain')));
  }
  /** Back from signing in. The first one answers at once, so nobody has to choose who does not want to. Whoever had already pressed the button in the bar sees that being made, and not the panel. */
  async arrive(key) { const { sheet } = this, { canvas } = sheet, goes = !!canvas.keptFor('_piece:bar').wanted; if (!goes) sheet.canvas.panel('model'); try { const list = await offered({ base: OPEN, key }); if (!await this.take({ base: OPEN, key, name: nameOf(OPEN), model: list[0].id }, true)) throw Error('OpenRouter does not answer.'); this.show(this.which(OPEN, key, list.slice(1), list[0].name)); if (goes) return canvas.note(sheet.models.localOnly ? 'Signed in. This device only is on, so OpenRouter cannot answer.' : `You are signed in. “${list[0].name}” answers now.`, 'Choose another', () => canvas.panel('model')); } catch (e) { this.say(e.message); if (goes) return canvas.panel('model'); } sheet.el.querySelector('[data-part=model]')?.scrollIntoView({ block: 'start' }); }

  async byAddress(v) { const [at, key] = (/^https?:\/\//.test(v) ? v : 'http://' + v).split(/\s+/); let base = at.replace(/\/+$/, ''); if (!/\/v\d/.test(base)) base += '/v1'; if (!(await this.take({ base, key: key ?? null }))) throw Error((this.sheet.doors.far && isHere(base) && (await this.shy(key))) || 'No models answered there. If it needs a key, type it after the address, with a space between.'); }
  /** On this computer, from a page on the web: only when the person says so, for their browser asks them. */
  async here(b) {
    const { doors, models } = this.sheet; b.disabled = true; this.says = '';
    if (!(await doors.ask())) return this.say('Your browser was not allowed to look. You can change that beside the address of this page.');
    if ((await models.look()).some((r) => r.near === 0)) return this.say(''); this.say((await this.shy()) ?? (mute() ? `Safari lets no page from the web look at this computer. Open ${NAME} there and use the window it opens: that finds your models by itself.` : 'Nothing answered on this computer. Start Ollama, LM Studio or llama.cpp there, then look again.'));
  }
  /** Why something that is there gave this page no model, as far as one can tell from here. */
  async shy(key = null) {
    const { doors } = this.sheet, there = (await doors.there(HERE)).map(([, port]) => port); for (const port of there) if (await doors.locked(port)) return key ? `What is at port ${port} on this computer does not take that key.` : `What is at port ${port} on this computer wants a key. Press “Add one by address” and type 127.0.0.1:${port}, a space, and the key.`;
    return SHY.find(([port]) => there.includes(port))?.[1]() ?? null;
  }
}
