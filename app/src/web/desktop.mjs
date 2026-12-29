// @ts-check
// Only the owner window at localhost calls these. Never pass a link or a key
// in the request URL, and never follow a redirect with the browser's identity.
import { kv, spaces, dropped } from '../core/store-web.mjs';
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

// Use the page's element helper without pulling the canvas into a separate bundle.
export async function desktop(front, machine, el) {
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
