// Record review is opt-in. It never turns an ordinary status field into approval.
import { el } from './canvas.mjs';
import { decide, review, verifiedCSV } from './decisions.mjs';

export function reviewRecords(sheet) {
  const { space, canvas } = sheet;
  const kinds = () => [...space.state.kinds()].filter(([k]) => k && !k.startsWith('_') && k !== 'file');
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
  function browse() {
    const all = kinds();
    if (all.length === 1) return records(all[0][0]);
    show(sheet.row(small(all.length ? 'Choose a kind of record.' : 'No records to review.'), sheet.button('Refresh', browse, 'plain')),
      el('div', { className: 'list kinds' }, all.map(([kind, n]) => entry(kind, count(n), () => records(kind)))));
  }
  function records(kind, selected) {
    const rows = space.state.list(kind);
    if (!rows.length) return browse();
    const status = el('small', { role: 'status', textContent: 'The file has only what is verified, and has not changed since.' });
    const download = () => {
      const { included, excluded, text } = verifiedCSV(space.state, kind, (by) => canvas.nameOf(by));
      status.textContent = `${included} in the file, ${excluded} left out.`;
      if (!included) return;
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
      el('a', { download: 'verified.csv', href: url }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
    };
    const list = el('div', { className: 'list records' });
    // Two rows can have the same name. The identifying text must also be visible on touch screens.
    const counts = new Map();
    const labels = rows.map(({ id, title, name, text }) => {
      const value = [title, name, text].find((v) => typeof v === 'string' && v.trim() && !v.startsWith('data:'));
      const label = value ? value.trim().replace(/\s+/g, ' ') : id;
      const short = label.length > 120 ? `${label.slice(0, 120)}…` : label;
      counts.set(short, (counts.get(short) ?? 0) + 1);
      return short;
    });
    let current;
    for (const [i, { id }] of rows.entries()) {
      const label = labels[i], extra = counts.get(label) > 1 && label !== id ? id : null;
      const button = entry(label, review(space.state, id).status, () => inspect(kind, id), extra);
      button.title = id;
      if (id === selected) current = button;
      list.append(button);
    }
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
    show(sheet.row(back('Records', () => { remember(); records(kind, id); }), small(seen.status)), details);
  }
  browse();
}
