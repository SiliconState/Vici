// @ts-check
// Only the owner window at localhost calls these. Never pass a link or a key
// in the request URL, and never follow a redirect with the browser's identity.
import { kv, spaces, dropped } from '../core/store-web.mjs';
import { toText, unb64 } from '../core/bytes.mjs';
import { whole } from '../models/whole.mjs';
import { answers } from '../models/models.mjs';
import { CLAUDE_MODELS, CLAUDE_EXACT, CLAUDE_EFFORTS, claudeVersion } from '../models/claude-code.mjs';
import { title } from '../models/effort.mjs';
import { checkLink, entry as restore, fail, isId, person } from '../core/session.mjs';

/** @import { DesktopCall, DirectoryEntry, Held, Identity, SaveOptions } from '../../types/desktop' */
/** @type {DesktopCall} */
const call = async (action, data = {}) => {
  const r = await fetch('/desktop/' + action, { method: 'POST', mode: 'same-origin', referrerPolicy: 'same-origin',
    redirect: 'error', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw Error(r.status === 403 ? 'This desktop cannot grant access. Ask a member for an invitation.' : r.status === 409 ? 'The desktop changed or is still loading. Reload and try again.' : 'The desktop session could not be updated.');
  const reply = await r.json();
  if (action === 'read') {
    if (!Array.isArray(reply?.held) || reply.held.some((row) => !isId(row?.address) || typeof row.name !== 'string' ||
      !Number.isSafeInteger(row.at) || row.at < 0 || !Number.isSafeInteger(row.changes) || row.changes < 0 ||
      typeof row.ready !== 'boolean' || typeof row.known !== 'boolean' || typeof row.allowed !== 'boolean')) fail();
  } else if (action !== 'open' && reply?.ok !== true) fail();
  return reply;
};
/** @returns {DirectoryEntry} */
const entry = ({ address, link, name, at, older, me, copy }) => ({ address, link, name: typeof name === 'string' ? name : 'Canvas', at: at ?? 0, older: older ?? [], me, copy });

const joining = 'Joining as a new member does not restore admin rights or machine ownership. In this canvas you won’t have the old owner’s private models, ChatGPT plan or lending controls.';
/** @type {Intl.DateTimeFormat | undefined} */
let dates;
/** @param {Held} row */
const label = (row) => {
  const { name, address, ready, at, changes } = row;
  const time = ready && at > 0 && at <= 8.64e15 ? (dates ??= new Intl.DateTimeFormat([], { dateStyle: 'medium', timeStyle: 'short' })).format(at) : '';
  return [name, time, ready && `${changes} ${changes === 1 ? 'change' : 'changes'}`, address.slice(0, 12)].filter(Boolean).join(' · ');
};
const held = async () => (await call('read', { held: true })).held;
// The window may be open before the machine has read its local histories.
// Refresh only the list, never the identity, and only while the picker is open.
/** @param {() => boolean} visible @param {Held[] | null} [rows] */
async function* watching(visible, rows = null) {
  rows ??= await held();
  for (let n = 0; visible(); n++) {
    const loading = n < 12 && rows.some((r) => !r.ready);
    yield { rows, loading };
    if (!loading) return;
    await new Promise((ok) => setTimeout(ok, Math.min(200 * (n + 1), 1000)));
    if (!visible()) return;
    try { rows = await held(); }
    catch { if (visible()) yield { rows, loading: false }; return; }
  }
}

// Remote metadata travels inside the local response, never as instructions
// to the browser. A site’s HTTP error is still a Response, not a failed send.
async function toolFetch(request, signal) {
  const r = await fetch('/desktop/fetch', {
    method: 'POST', mode: 'same-origin', credentials: 'omit', referrerPolicy: 'same-origin',
    redirect: 'error', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request), signal: AbortSignal.any([signal, AbortSignal.timeout(22_000)]),
  });
  if (!r.ok) {
    const reason = {
      400: 'Desktop cannot use that address or request.', 403: 'Desktop blocked this request. Use a public site from your own desktop window.',
      413: 'The request or reply is too large.', 422: 'The site redirects. Use the final address instead.',
      429: 'Desktop is busy. Try again later.',
      504: 'The site took too long to reply.',
    }[r.status];
    throw Error(reason ?? 'Desktop couldn’t reach the site. Check the address and connection.');
  }
  const meta = r.headers.get('x-vici-reply');
  if (!meta) throw Error('Update the desktop program and reload the canvas.');
  const { status, headers } = JSON.parse(toText(unb64(meta)));
  const empty = request.method === 'HEAD' || [204, 205, 304].includes(status);
  return new Response(empty ? null : r.body, { status, headers });
}

/** @param {((phase: string, count: number) => void) | null} [progress] */
async function askClaude(body, signal, waiting = () => {}, progress = null) {
  const r = await fetch('/desktop/claude', {
    method: 'POST', mode: 'same-origin', credentials: 'omit', referrerPolicy: 'same-origin',
    redirect: 'error', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal,
  });
  let status = r.status, final;
  if (status === 202 && body.progress) {
    for await (const item of answers(r)) {
      if (item.phase) progress?.(item.phase, item.count);
      else final = item;
    }
    if (!final?.body || (final.status === 200 && typeof final.body.text !== 'string')) throw Error('The connection to Desktop closed before Claude finished. No partial answer was used.');
    if (final.status === 200) return final.body;
    status = final.status || 502;
  }
  if (status === 202 && body.login) {
    waiting();
    const result = await r.json();
    if (result?.connected === true) return result;
    status = result?.status ?? 502;
  }
  if (status === 502) {
    if (body.login) throw Error('Couldn’t check Claude Code. Make sure it’s up to date and try again.');
    const reason = (final?.body ?? await r.json().catch(() => null))?.reason;
    if (reason === 'login') throw Object.assign(Error('Claude rejected the sign-in. Sign in to Claude again.'), { why: 'claude' });
    const messages = {
      limit: 'Claude reported a rate or usage limit. Check your Claude usage before trying again.',
      access: 'Claude denied access or could not find this model. Check your plan or choose another Claude model.',
      size: 'The prompt is too long for Claude. Shorten it or send less canvas context.',
      request: 'Claude rejected the request. Try the default model and Auto effort.',
      service: 'Claude reported a service error. Try again later.',
      connection: 'Claude Code could not connect. Check the connection on this computer.',
      format: 'Claude Code did not return the expected JSON. Check that the current CLI is installed.',
      incomplete: 'Claude Code stopped without a complete answer. No partial answer was used.',
      idle: 'No progress from Claude Code for 15 minutes. Try Auto effort or a smaller request. Nothing was resent.',
      elapsed: 'Claude Code reached the one-hour limit. Try a smaller request. No partial answer was used.',
      exit: 'Claude Code did not close after answering. No partial answer was used.',
      large: 'The Claude Code reply was too large. Try a smaller request.',
    };
    throw Error(Object.hasOwn(messages, reason) ? messages[reason] : 'Claude Code did not finish. Check your connection and try again.');
  }
  if (status === 404) throw Object.assign(Error('Install Claude Code on this computer, then try again.'), { install: true });
  if (status === 401 && !body.login) throw Object.assign(Error('Your Claude sign-in has ended. Sign in to Claude again.'), { why: 'claude' });
  if (status !== 200) throw Error(({
    400: 'Desktop rejected this Claude Code request. Check the model and effort, then restart the updated Desktop program.',
    401: 'Sign-in didn’t finish. Try again and complete it in your browser.',
    403: 'Claude Code is unavailable here. Open your own desktop window with models enabled.',
    409: 'Claude Code may be using a key, a profile or another provider. To use an API key, choose Use a key instead.',
    412: 'The Claude Code check expired. Ask again to check your sign-in.',
    413: 'This request is too large for Claude Code.',
    429: 'Claude Code is busy. Finish the other sign-in or request first.',
    504: body.check ? 'Claude Code took too long to check your sign-in. No prompt sent.' : body.login ? 'Claude Code took too long to sign in. Try again.' : 'Claude Code timed out. Try Auto effort or a smaller request.',
  })[status] ?? `Desktop could not run Claude Code (HTTP ${status}).`);
  return r.json();
}

// The original ID remains the CLI default, with no --model override. Each
// alias and exact version has its own effort and cannot take over a repair.
const routes = [undefined, ...CLAUDE_MODELS, ...CLAUDE_EXACT].map(model => {
  const exact = claudeVersion(model);
  // A request isn't proof of what answered. Only modelUsage can remove the qualifier.
  const name = `Claude Code · ${exact ? `${exact} (requested)` : model ? title(model) : 'Default'}`;
  const complete = whole(name, async ({ system, messages, effort, signal, beforeSend, onStatus, used }) => {
    let timer;
    onStatus?.('Checking Claude sign-in');
    try {
      const { ticket } = await askClaude({ check: true, turn: true }, signal);
      if (typeof ticket !== 'string' || !ticket) throw Error('Desktop couldn’t confirm your Claude sign-in. No prompt sent.');
      await beforeSend();
      const start = Date.now();
      let last = start, state = 'Waiting for Claude';
      const tell = () => {
        const now = Date.now(), seconds = Math.floor((now - start) / 1000);
        const elapsed = seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
        const quiet = Math.floor((now - last) / 1000);
        onStatus?.(quiet >= 60 ? `No Claude update for ${Math.floor(quiet / 60)} min · ${elapsed} elapsed` : `${state} · ${elapsed}`);
      };
      const progress = (phase, count) => {
        last = Date.now();
        state = phase === 'writing' ? `Claude writing · ${count.toLocaleString()} characters` :
          phase === 'thinking' ? 'Claude thinking' : phase === 'retry' ? 'Claude Code retrying' : 'Claude responding';
        tell();
      };
      if (onStatus) { tell(); timer = setInterval(tell, 1000); }
      const reply = await askClaude({ ticket, system, messages, model, effort, progress: true }, signal, undefined, progress);
      used.add(reply.version);
      return reply;
    } finally { clearInterval(timer); onStatus?.(null); }
  });
  return {
    id: model ? `desktop:claude:${model}` : 'desktop:claude', name, exact, alias: exact ? undefined : model ?? 'default', where: 'your Claude account',
    alternative: true, only: true, free: false, near: 3, lines: 3, room: 200_000, efforts: CLAUDE_EFFORTS,
    async think(q) {
      // A long answer may take several calls. A missing or different version
      // on any continuation means we can only attest to the requested alias.
      const used = new Set(), answer = await complete({ ...q, used });
      const [version] = used;
      return used.size === 1 && version ? { ...answer, answeredBy: `Claude Code · ${version}` } : answer;
    },
  };
});
const claude = {
  routes: () => routes,
  async versions(signal) {
    const result = await askClaude({ versions: true }, AbortSignal.any([signal, AbortSignal.timeout(26_000)]));
    return result.versions ?? {};
  },
  async connect(again, signal, waiting) {
    try {
      const result = await askClaude({ login: again ? 'again' : 'continue' }, AbortSignal.any([signal, AbortSignal.timeout(275_000)]), waiting);
      if (result?.connected !== true) throw Error('Desktop couldn’t confirm your Claude sign-in. Update Desktop and reload this window.');
    } catch (e) {
      if (e instanceof TypeError || e instanceof SyntaxError) throw Error('Couldn’t reach Desktop. Make sure it’s running, then try again.');
      throw e;
    }
  },
};

// Use the page's element helper without pulling the canvas into a separate bundle.
export async function desktop(front, machine, el, capabilities = {}) {
  const refresh = () => el('button', { textContent: 'Reload', onclick: () => location.reload() });
  const back = () => el('p', { className: 'lede', textContent: `To keep your original membership, open ${location.origin} in your previous browser profile first. Then reload this window.` });
  const [local, mine, skipped, bound] = await Promise.all([kv.get('me'), spaces.all(), dropped.all(), kv.get('desktop')]);
  // A different data directory can reuse a localhost port. Don't give it this
  // browser's signing key, or silently change to a different person.
  if (bound && bound !== machine) return { warning: 'This address now serves a different desktop. Your browser identity has not been copied to it.' };
  let saved;
  try {
    saved = await call('read');
    if (saved.version !== 1 || !Array.isArray(saved.spaces) || (saved.me === null && saved.spaces.length)) fail();
    if (saved.me !== null) {
      saved.me = await person(saved.me);
      // Validate all the rows we'll restore before committing even the identity.
      if (!local || local.pub === saved.me.pub) {
        const have = new Set(mine.map((s) => s.address));
        saved.spaces = await Promise.all(saved.spaces.filter((r) => !have.has(r.address) && !skipped.has(r.address)).map(restore));
      }
    }
  } catch {
    if (local && mine.length) return { warning: 'Desktop recovery is unavailable. Changes to your canvas list will stay in this browser.' };
    front.open('Desktop recovery', ['Could not read the saved session.'], el('p', { className: 'lede', textContent: 'Nothing was replaced. Check the desktop program and try again.' }), refresh());
    return new Promise(() => {});
  }
  const owner = saved.me;
  if (owner && local && owner.pub !== local.pub) return { warning: 'This browser has a different identity. Its canvases are still here. Use Switch to add them to the desktop.',
    async import() {
      const rows = (await spaces.all()).map((r) => ({ ...entry(r), me: r.me ?? local }));
      await call('import', { spaces: rows, pub: owner.pub });
    } };
  if (owner) {
    const person = local ?? await kv.change('me', (now) => now ?? owner);
    if (person.pub !== owner.pub) return { warning: 'Another identity was created in this browser. Reload before using desktop recovery.' };
    // No change cursor from the other profile: the holder must send the entire log.
    for (const row of saved.spaces) {
      await spaces.update(row.address, (old) => old ? null : { ...row, cursors: {}, recovering: true });
    }
  }
  if (!bound) await kv.set('desktop', machine);
  /** @param {DirectoryEntry[]} rows @param {SaveOptions} [more] */
  const save = async (rows, more) => {
    const me = await kv.get('me');
    await call('save', { me, spaces: rows.map(entry), ...more });
    saved.me ??= me;
  };
  /** @param {Held} row @param {Identity} [candidate] */
  const open = async (row, candidate) => {
    /** @type {Identity | undefined} */
    const me = candidate ?? await kv.get('me');
    if (!me) throw Error('Reload before using desktop recovery.');
    const { address, name } = row;
    const { link } = await call('open', { address, pub: me.pub, join: !row.known, ...(!saved.me && { me }) });
    checkLink(link, address);
    const item = { address, name, link, at: Date.now(), older: [] };
    if (!saved.me) {
      // Only commit a new identity with a usable directory entry, after the
      // response arrives. A timeout or refusal leaves the upgrade path open.
      const conflict = () => Error('Another identity was created in this browser. Reload before using desktop recovery.');
      const local = await kv.get('me');
      if (local && local.pub !== me.pub) throw conflict();
      await call('save', { me, spaces: [item] });
      /** @type {Identity} */
      const person = await kv.change('me', (old) => old ?? me);
      if (person.pub !== me.pub) throw conflict();
      saved.me = me;
    }
    // Switch reloads by address. Never send the recovery key through the URL,
    // or let the original creator start a blank log while the holder catches up.
    await spaces.update(address, (old) => old ? null : { ...item, cursors: {}, recovering: true });
    await dropped.back(address);
    return address.slice(0, 12);
  };
  return {
    toolFetch: capabilities.toolFetch === 1 ? toolFetch : null,
    claude: capabilities.claude === 1 ? claude : null,
    async remember(address) {
      // First launch in the previous profile imports the whole directory once.
      if (!saved.me) return save(await spaces.all());
      const row = await spaces.get(address);
      if (row) await save([row]);
    },
    /** @param {SaveOptions['field']} [field] */
    async update(address, field = 'name') { const row = await spaces.get(address); if (row) await save([row], { field }); },
    rename: () => save([], { rename: true }), remove: (address) => save([], { remove: address }),
    held, watching, label, joining, open,
    async choose() {
      if (!saved.held.length) return null;
      return new Promise((ok, no) => {
        let active = true, selected, picked = false;
        const finish = (row) => { active = false; ok(row); };
        const options = el('select', { ariaLabel: 'Held canvas' });
        const warning = el('p', { className: 'lede', hidden: true, textContent: joining });
        const button = el('button', { className: 'primary', disabled: true, onclick: () => finish(selected) });
        const other = el('button', { textContent: 'Start a new canvas', onclick: () => finish(null) });
        front.open('Desktop recovery', ['Open a canvas held here'], !saved.me && back(), options, warning, el('div', { className: 'choice' }, button, other, refresh()));
        const show = async () => {
          for await (const { rows, loading } of watching(() => active && options.isConnected, saved.held)) {
            // Once someone touches the list, preserve their choice by address
            // even if the last canvas to load turns out to be the newest.
            const last = options.value;
            const labels = rows.map(label);
            if (rows.length !== options.length || rows.some((r, i) => options[i].value !== r.address || options[i].textContent !== labels[i])) {
              options.replaceChildren(...rows.map((r, i) => el('option', { value: r.address, textContent: labels[i] })));
            }
            // Availability can change without changing a label. If a chosen
            // row vanished, the fallback is automatic, not a new user choice.
            picked = picked && rows.some((r) => r.address === last);
            const next = picked ? last : (rows.find((r) => r.ready && r.allowed) ?? rows[0])?.address;
            if (next && next !== options.value) options.value = next;
            options.hidden = !rows.length;
            const select = () => {
              selected = rows[options.selectedIndex];
              warning.hidden = !selected?.ready || !selected.allowed || selected.known;
              button.disabled = !selected?.ready || !selected.allowed;
              button.textContent = !selected ? 'No held canvases' : !selected.ready ? (loading ? 'Loading…' : 'Not ready · reload to retry') : !selected.allowed ? 'Ask for an invitation' : selected.known ? 'Reopen canvas' : 'Join as a member';
            };
            options.onfocus = () => { picked = true; };
            options.onchange = () => { picked = true; select(); };
            select();
          }
        };
        show().catch(no);
      });
    },
  };
}
