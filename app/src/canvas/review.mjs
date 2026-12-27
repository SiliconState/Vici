// Record review is opt-in. It never turns an ordinary status field into approval.
import { el } from './canvas.mjs';
import { decide, review, verifiedCSV } from './decisions.mjs';

// A separate editor, never the note on a public review decision. A stale
// screen cannot overwrite a newer note from another tab.
function personal(sheet, id) {
  const { canvas } = sheet, key = 'row:' + id;
  const input = el('textarea', { ariaLabel: 'Note in this browser', maxLength: 4000, disabled: true });
  const status = el('small', { role: 'status' });
  let before;
  const save = sheet.button('Save here', async () => {
    save.disabled = input.disabled = true;
    try {
      let saved = false;
      await canvas.saveNow((notes) => {
        if (!d.isConnected || (notes.scratch?.[key] ?? '') !== before) return;
        if (input.value) (notes.scratch ??= {})[key] = input.value;
        else if (notes.scratch) delete notes.scratch[key];
        saved = true;
      });
      if (saved) d.remove();
      else status.textContent = 'Not saved. Copy your words and reopen the note to check the other edit.';
    } catch (e) { status.textContent = e.message; }
    finally { save.disabled = input.disabled = false; }
  }, 'primary');
  save.disabled = true;
  const d = sheet.dialog('My note · ' + id, el('p', { textContent: 'Only in this browser profile. Not shared with people, tools or models. Not encrypted here. Save it empty to remove it.' }),
    el('div', { className: 'examples' }, input), status, sheet.row(sheet.button('Cancel', () => d.remove()), save));
  canvas.keep.get().then((notes) => {
    if (!d.isConnected) return;
    input.value = before = notes.scratch?.[key] ?? '';
    input.disabled = save.disabled = false; input.focus();
  }, (e) => { status.textContent = e.message; });
}

// Only visible ordinary fields of the reviewed revision. Construct text nodes
// so the saved page contains no executable markup or external resources.
function page(fields, kind) {
  const doc = document.implementation.createHTMLDocument(kind);
  doc.head.prepend(el('meta', { charset: 'utf-8' }), el('meta', { httpEquiv: 'Content-Security-Policy', content: "default-src 'none'; style-src 'unsafe-inline'" }));
  doc.head.append(el('meta', { name: 'viewport', content: 'width=device-width,initial-scale=1' }),
    el('style', { textContent: 'body{max-width:42em;margin:3em auto;padding:0 1em;font:16px/1.5 system-ui;overflow-wrap:anywhere}dt{font-weight:bold}dd{margin:0 0 1em;white-space:pre-wrap}' }));
  doc.body.append(el('h1', { textContent: kind }), fields.cloneNode(true));
  const url = URL.createObjectURL(new Blob(['<!doctype html>', doc.documentElement.outerHTML], { type: 'text/html;charset=utf-8' }));
  el('a', { download: 'record.html', href: url }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function reviewRecords(sheet, selected = null, tool = null) {
  const { space, canvas } = sheet;
  const kinds = () => {
    const used = tool && canvas.recordKinds(canvas.piece(tool.id) ?? tool);
    return [...space.state.kinds()].filter(([k]) => k && !k.startsWith('_') && k !== 'file' && (!used || used.includes(k)));
  };
  if (!kinds().length) return canvas.note('There are no records to review yet.');
  const body = el('div', { className: 'review' }), dialog = sheet.dialog('Review records', body);
  const drafts = new Map(); // Unsent notes stay with their record until this dialog closes.
  const small = (textContent) => el('small', { textContent });
  const count = (n) => `${n} record${n === 1 ? '' : 's'}`;
  const who = (d) => `${canvas.nameOf(d.by)} · ${new Date(d.at).toLocaleString()}`;
  const back = (label, run) => sheet.button(`‹ ${label}`, run, 'plain');
  const entry = (name, note, run, extra) => {
    const label = el('b', { textContent: name });
    return el('button', { className: 'item', onclick: run }, extra ? el('span', { className: 'grow' }, label, small(extra)) : label, small(note));
  };
  const show = (...kids) => {
    const inside = body.contains(document.activeElement);
    body.replaceChildren(...kids); dialog.scrollTop = 0;
    if (inside) canvas.goTo(dialog);
  };
  let update;
  const off = space.on('change', (ids) => update?.(ids)), close = dialog.remove;
  dialog.remove = () => { off(); close(); };
  function browse() {
    update = null;
    const all = kinds();
    if (!all.length) return show(small('There are no records to review now.'), sheet.button('Refresh', browse));
    if (all.length === 1) return records(all[0][0]);
    show(sheet.row(small(all.length ? 'Choose a kind of record.' : 'No records to review.'), sheet.button('Refresh', browse, 'plain')),
      el('div', { className: 'list kinds' }, all.map(([kind, n]) => entry(kind, count(n), () => records(kind)))));
  }
  function records(kind, selected) {
    const rows = space.state.list(kind);
    if (!rows.length) return browse();
    const status = el('small', { role: 'status' }), badges = new Map();
    let eligible = 0, changed = false;
    const explain = () => { status.textContent = changed ? 'The list changed. Refresh before exporting.' : `${eligible} of ${rows.length} eligible. Only verified, unchanged records count, not status fields in a tool.`; };
    update = (ids) => {
      for (const key of ids) {
        const id = key.startsWith('_review:') ? key.slice(8) : key;
        if (id.split(':')[0] !== kind) continue;
        const { badge, label } = badges.get(id) ?? {}, row = space.state.get(id);
        if (!badge || !row) { changed = true; if (badge) badge.textContent = 'Removed'; continue; }
        // A new label can collide with another row. Do not present the old
        // name beside a fresh decision or export from a misleading list.
        if (labelFor(row) !== label) changed = true;
        const next = review(space.state, id).status;
        eligible += Number(next === 'Verified') - Number(badge.textContent === 'Verified');
        badge.textContent = next;
      }
      explain();
    };
    const download = () => {
      if (changed) return records(kind);
      const { included, excluded, text } = verifiedCSV(space.state, kind, (by) => canvas.nameOf(by));
      status.textContent = included ? `${included} in the file, ${excluded} left out.` : `No file created. None of ${excluded} records are eligible.`;
      if (!included) return;
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
      el('a', { download: 'verified.csv', href: url }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
    };
    const list = el('div', { className: 'list records' });
    // Two rows can have the same name. The identifying text must also be visible on touch screens.
    const counts = new Map();
    const labelFor = ({ id, title, name, text }) => {
      const value = [title, name, text].find((v) => typeof v === 'string' && v.trim() && !v.startsWith('data:'));
      const label = value ? value.trim().replace(/\s+/g, ' ') : id;
      return label.length > 120 ? `${label.slice(0, 120)}…` : label;
    };
    const labels = rows.map(labelFor);
    for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
    let current;
    for (const [i, { id }] of rows.entries()) {
      const label = labels[i], extra = counts.get(label) > 1 && label !== id ? id : null;
      const button = entry(label, review(space.state, id).status, () => inspect(kind, id), extra);
      badges.set(id, { badge: button.lastChild, label });
      if (button.lastChild.textContent === 'Verified') eligible++;
      button.title = id;
      if (id === selected) current = button;
      list.append(button);
    }
    explain();
    show(sheet.row(kinds().length > 1 && back('All kinds', browse), small(`${kind} · ${count(rows.length)}`), sheet.button('Refresh', () => records(kind), 'plain')),
      list, el('footer', { className: 'row' }, status, sheet.button('Save as a table', download)));
    if (current) { canvas.goTo(current); current.scrollIntoView({ block: 'nearest' }); }
  }
  function inspect(kind, id, message = '') {
    const row = space.state.get(id);
    if (!row) return records(kind);
    const seen = review(space.state, id), may = canvas.shapes && !canvas.looking;
    const fields = el('dl');
    for (const [key, v] of Object.entries(row)) if (!key.startsWith('$')) {
      fields.append(el('dt', { textContent: key }), el('dd', { textContent: typeof v === 'string' && v.trim() ? v : JSON.stringify(v) }));
    }
    const status = el('small', { role: 'status', textContent: message });
    const badge = small(seen.status);
    update = (ids) => {
      if (ids.has(id) || ids.has(`_review:${id}`)) {
        badge.textContent = 'Changed'; status.textContent = 'This changed meanwhile. Read it again before deciding.';
      }
    };
    const details = el('div', { className: 'decision' }, status, fields);
    const note = may && !seen.conflicts.length ? el('textarea', { placeholder: 'A note that everyone can read', ariaLabel: 'A note that everyone can read', maxLength: 4000, value: drafts.get(id) ?? '' }) : null;
    const remember = () => {
      if (!note) return;
      if (note.value) drafts.set(id, note.value); else drafts.delete(id);
    };
    const write = async (fn) => {
      if (canvas.looking) { status.textContent = 'Come back to now first.'; return; }
      // A write may wait behind other changes. Do not accept another choice or
      // let someone edit a note that is already on its way to the canvas.
      if (note) note.readOnly = true;
      if (body.contains(document.activeElement)) canvas.goTo(dialog);
      const buttons = body.querySelectorAll('button');
      for (const button of buttons) button.disabled = true;
      status.textContent = 'Saving…';
      try {
        const changed = await fn();
        if (!details.isConnected) return;
        if (changed && note) drafts.delete(id); else remember();
        inspect(kind, id, changed ? 'Saved.' : 'This changed meanwhile. Read it again before deciding.');
      } catch (e) {
        if (note) note.readOnly = false;
        for (const button of buttons) button.disabled = false;
        status.textContent = e.message;
        status.scrollIntoView({ block: 'nearest' });
      }
    };
    for (const { field, options } of seen.conflicts) {
      details.append(el('b', { textContent: `Two people wrote ${field} at the same time. Which one stays?` }));
      for (const o of options) {
        const use = () => space.set({ [id]: { [field]: o.v } }, 'Resolved a field', true,
          () => !!space.state.get(id) && JSON.stringify(review(space.state, id)) === JSON.stringify(seen));
        details.append(sheet.item(who(o), may && sheet.button('Keep this one', () => write(use))), el('pre', { textContent: JSON.stringify(o.v) }));
      }
    }
    for (const d of seen.decisions) details.append(small(`${who(d)} · ${d.choice}${d.stale ? ' · before the last change' : ''}`), d.note ? el('p', { textContent: d.note }) : '');
    if (note) {
      const choose = (v) => sheet.button(v, () => write(() => decide(space, seen, v, note.value)));
      details.append(small('This takes the place of what was decided before. Once a field changes, it has to be looked at again.'), note, sheet.row(choose('Verified'), choose('Flagged')));
    }
    const archive = seen.status === 'Verified' && sheet.button('Save printable page', () => {
      if (!space.state.get(id) || JSON.stringify(review(space.state, id)) !== JSON.stringify(seen)) {
        status.textContent = 'This changed. Review it again before exporting.'; return;
      }
      page(fields, kind);
    });
    details.append(sheet.row(sheet.button('My note', () => personal(sheet, id), 'plain'), archive));
    const others = canvas.showing(kind).filter((p) => !p.dock && p.id !== tool?.id).map((p) => p.name);
    if (others.length) details.prepend(small(`Also used by ${others.join(', ')}`));
    const ask = may && sheet.button('Ask about this', () => {
      remember();
      if (drafts.size) { status.textContent = 'Finish your review note first.'; return; }
      dialog.remove(); canvas.refer(id, tool?.id);
    });
    show(sheet.row(back('Records', () => { remember(); records(kind, id); }), badge, ask), details);
  }
  const kind = selected?.split(':')[0];
  if (kind && kinds().some(([k]) => k === kind)) inspect(kind, selected);
  else browse();
}
