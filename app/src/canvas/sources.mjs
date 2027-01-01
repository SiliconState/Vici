// A tool keeps asking for the same data. Only a person, here, can choose
// another source. A failed request never forwards itself or waits for a file.
import { isNear } from '../core/near.mjs';
import { shortId } from '../core/space.mjs';
import { TOOL_BYTES } from '../core/tool-request.mjs';
import { el } from './dom.mjs';

const page = (u) => u.origin + u.pathname;
const publicPage = (u) => u.protocol === 'https:' && !u.username && !u.password && !u.href.includes('#') && !isNear(u.hostname) && u.origin !== location.origin;
const keyOf = (id, path) => JSON.stringify([id, path]);
// A saved tool can read as soon as it starts, before its first drawing is
// visible. A trial, draft or previous version never gets its replacement's rule.
const current = (c, f) => (c.frames.get(f.id) === f || c.coming.get(f.id) === f) &&
  !f.dead && !c.gone && !c.looking && !f.past && !f.trial && !f.quiet && !f.poke && !f.lent && !c.written.has(f.id) && c.space.member;
const pinned = (notes, id) => notes.examples?.[id]?.some((x) => x.url);
const changed = () => Error('The tool, source or permissions changed. Check Permissions and retry.');
const eligible = (c, f, u) => publicPage(u) && current(c, f) && u.href.length <= 8192 && page(u).length <= 1000;
function destination(value, from) {
  let to;
  try { to = new URL(value); } catch { /* explain below */ }
  if (!to || !publicPage(to) || to.href !== page(to) || to.href === from || to.href.length > 1000)
    throw Error('Use another public HTTPS address, without a login, query or #.');
  return to;
}

/** Only a headerless GET reaches here, after the original permission check.
 * Check both grants and the exact choice together after the second prompt. */
export async function sourceFor(c, f, u, allowed, may) {
  if (!eligible(c, f, u)) return;
  const path = page(u), key = keyOf(f.id, path), rule = c.mine.sources?.[key];
  const sample = f.sample?.url === u.href && f.sample.change === allowed.revision ? f.sample : null;
  if (!sample && (!rule || rule.change !== allowed.revision || rule.by !== c.space.me.pub)) return;
  if (pinned(c.mine, f.id)) throw Error('Examples pin the original source. Forget the file or remove the alternate source in Permissions before retrying.');
  if (sample) {
    delete f.sample;
    return { response: new Response(sample.file, { headers: { 'Content-Type': sample.file.type || 'application/octet-stream' } }) };
  }
  // Copy the serialized suffix verbatim, including a trailing empty query.
  const to = new URL(destination(rule.to, path).href + u.href.slice(path.length));
  // A different path on the same origin still makes only one request.
  const second = to.origin === u.origin ? null : await may(to);
  const check = () => {
    second?.check.inNotes(c.mine);
    if (!current(c, f) || c.mine.sources?.[key]?.token !== rule.token || pinned(c.mine, f.id)) throw changed();
  };
  // The caller checks both decisions together before dispatch and delivery.
  return { to, check };
}

/** Keep failed URLs in the running frame only. Don't show a tool's query in a
 * notification or put it in a request to a model. No permission by failure. */
export function failedRead(c, f, u, allowed, host = u.host) {
  if (!allowed.current() || !eligible(c, f, u) || pinned(c.mine, f.id)) return;
  // A replacement site covers a path; a file and a failed retry belong to
  // exactly one query. Two stations can fail independently on the same path.
  const failed = f.failedReads ??= new Map(), url = u.href;
  const first = !failed.size;
  const version = c.whose(f).change;
  // Count even repeated failures. Keep the same object for an open chooser,
  // but don't let an earlier retry clear the newer failure when it finishes.
  const previous = failed.get(url);
  if (previous && previous.change === allowed.revision) { previous.attempt++; return; }
  failed.delete(url); failed.set(url, { path: page(u), change: allowed.revision, version, attempt: 1 });
  if (failed.size > 6) failed.delete(failed.keys().next().value);
  if (first && !c.cards.querySelector('.dialog')) c.note(`${f.name} couldn’t read ${host}.`, 'Options', () => {
    if (c.frames.get(f.id) === f && current(c, f)) c.onPermissions?.(f);
  });
}

const tip = (textContent) => el('p', { className: 'small', textContent });
export function sourcesFor(sheet, id) {
  const c = sheet.canvas, f = c.frames.get(id), box = el('div', { className: 'read-options' });
  const draw = () => {
    box.replaceChildren();
    const rules = Object.entries(c.mine.sources ?? {}).filter(([, r]) => r.id === id);
    for (const [key, rule] of rules) {
      const remove = sheet.button('Remove source', async () => {
        try { await save(key, rule, null); draw(); } catch (e) { c.note(e.message); }
      });
      box.append(sheet.item(`${rule.path} → ${rule.to} · ${c.versionLabel(id, rule.change)}`, remove));
    }
    if (!f || !current(c, f)) return;
    if (f.sample) box.append(sheet.item(`Next matching read: ${f.sample.file.name} for ${f.sample.url}`, sheet.button('Forget file', () => { delete f.sample; draw(); })));
    if (!f.failedReads?.size || pinned(c.mine, id)) return;
    box.append(el('b', { textContent: 'Couldn’t read a site' }), tip(c.toolFetch ? 'Check the address and connection. Desktop needs a public site and a direct address. Retry in the tool or choose another source here.' : 'Check your connection and the address. The site may not allow browser reads (CORS). For direct public site access, open the canvas in the latest Vici Desktop window. Or use the extension with site access or choose another source here.'));
    for (const [url, failed] of [...f.failedReads].reverse()) {
      const { path, change } = failed, key = keyOf(id, path), rule = c.mine.sources?.[key];
      const details = el('details', { open: f.failedReads.size === 1 }, el('summary', { textContent: url, dir: 'ltr' }));
      const error = el('p', { className: 'small bad', role: 'status' });
      const valid = () => details.isConnected && current(c, f) && f.failedReads?.get(url) === failed && !pinned(c.mine, id) && c.whose(f).change === failed.version;
      const file = sheet.button('Use a file once', () => {
        const pick = el('input', { type: 'file' });
        pick.onchange = () => {
          const data = pick.files[0]; if (!data) return;
          if (!valid() || f.sample) { error.textContent = changed().message; return; }
          if (data.size > TOOL_BYTES) { error.textContent = 'Choose a file up to 25 MB.'; return; }
          f.sample = { url, file: data, change }; draw();
        };
        pick.click();
      });
      file.disabled = !!f.sample;
      const input = el('input', { type: 'url', placeholder: 'https://…', ariaLabel: 'Alternate HTTPS address', maxLength: 1000, autocomplete: 'off' });
      const use = sheet.button('Use this source', async () => {
        try {
          const to = destination(input.value.trim(), path);
          if (!valid()) throw changed();
          use.disabled = true;
          await save(key, rule, { path, to: to.href, id, change, by: c.space.me.pub, token: shortId() }, valid);
          if (!valid()) { draw(); return; }
          for (const [address, failure] of f.failedReads) if (failure.path === path) f.failedReads.delete(address);
          draw(); box.append(tip('Saved here. Retry in the tool.'));
        } catch (e) { error.textContent = e.message; use.disabled = false; }
      });
      const adapt = sheet.button('Ask for a change', () => {
        if (!valid() || c.box) { error.textContent = c.box ? 'Finish the open request first.' : changed().message; return; }
        const p = c.piece(id); if (!p) return;
        box.closest('.dialog').remove(); sheet.toggle(false);
        c.write(p, null, null, !!p.mine || !c.shapes, 'When a web read fails, show the actual error or HTTP status. Don’t treat a network failure as a denied permission or block the host. Keep the last good result with its date. Let me load a matching file or retry. Keep the original source and filters.');
      });
      details.append(tip('For the next identical read in this tab, give the tool a saved response instead. It can read and share the whole file. Retry in the tool.'),
        sheet.row(adapt, file),
        el('details', {}, el('summary', { textContent: 'Use a compatible HTTPS source' }),
          tip('For this path and tool version, send every query to the new address instead. It must return the same format and be readable here. Only use a source you trust. No secrets in either address. Saved in this browser.'),
          sheet.row(input, use)), error);
      box.append(details);
    }
  };
  async function save(key, was, next, valid) {
    let ok = false;
    await c.saveNow((notes) => {
      if (notes.sources?.[key]?.token !== was?.token || (next && (!valid() || pinned(notes, id)))) return;
      if (next) notes.sources = { ...notes.sources, [key]: next };
      else { notes.sources = { ...notes.sources }; delete notes.sources[key]; }
      ok = true;
    });
    if (!ok) throw changed();
    c.onApprovalChange?.();
  }
  draw(); return box;
}
