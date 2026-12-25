// Record review is opt-in. It never turns an ordinary status field into approval.
import { el } from './canvas.mjs';
import { decide, review, verifiedCSV } from './decisions.mjs';

export function reviewRecords(sheet) {
  const { space, canvas } = sheet;
  const kinds = () => [...space.state.kinds()].filter(([k]) => k && !k.startsWith('_') && k !== 'file');
  if (!kinds().length) return canvas.note('There are no records to review yet.');
  const body = el('div', { className: 'review' }), dialog = sheet.dialog('Review records', body);
  const small = (textContent) => el('small', { textContent });
  const count = (n) => `${n} record${n === 1 ? '' : 's'}`;
  const who = (d) => `${canvas.nameOf(d.by)} · ${new Date(d.at).toLocaleString()}`;
  const back = (label, run) => sheet.button(`‹ ${label}`, run, 'plain');
  const entry = (name, note, run) => el('button', { className: 'item', onclick: run }, el('b', { textContent: name }), small(note));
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
    const status = el('small', { role: 'status', textContent: 'Only current, uncontested approvals are included.' });
    const download = () => {
      const { included, excluded, text } = verifiedCSV(space.state, kind, (by) => canvas.nameOf(by));
      status.textContent = `${included} included, ${excluded} excluded.`;
      if (!included) return;
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
      el('a', { download: 'verified.csv', href: url }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
    };
    const list = el('div', { className: 'list records' });
    let current;
    for (const { id, title, name, text } of rows) {
      const label = [title, name, text].find((v) => typeof v === 'string' && v.trim() && !v.startsWith('data:'));
      const button = entry(label?.length > 120 ? `${label.slice(0, 120)}…` : label || id, review(space.state, id).status, () => inspect(kind, id));
      if (label) button.title = id;
      if (id === selected) current = button;
      list.append(button);
    }
    show(sheet.row(kinds().length > 1 && back('All kinds', browse), small(`${kind} · ${count(rows.length)}`), sheet.button('Refresh', () => records(kind), 'plain')),
      list, el('footer', { className: 'row' }, status, sheet.button('Export verified CSV', download)));
    if (current) { canvas.goTo(current); current.scrollIntoView({ block: 'nearest' }); }
  }
  function inspect(kind, id, message = '', draft = '') {
    const row = space.state.get(id);
    if (!row) return records(kind);
    const seen = review(space.state, id), may = canvas.shapes && !canvas.looking;
    const fields = el('dl');
    for (const [key, v] of Object.entries(row)) if (!key.startsWith('$')) {
      fields.append(el('dt', { textContent: key }), el('dd', { textContent: typeof v === 'string' && v.trim() ? v : JSON.stringify(v) }));
    }
    const status = el('small', { role: 'status', textContent: message });
    const details = el('div', { className: 'decision' }, status, fields);
    const write = async (fn, note) => {
      try {
        if (canvas.looking) throw Error('Come back to now first.');
        const changed = await fn();
        if (details.isConnected) inspect(kind, id, changed ? 'Saved.' : 'This changed meanwhile. Read it again before deciding.', changed ? '' : note?.value);
      } catch (e) { status.textContent = e.message; }
    };
    for (const { field, options } of seen.conflicts) {
      details.append(el('b', { textContent: `Conflicting field: ${field}` }));
      for (const o of options) {
        const use = () => space.set({ [id]: { [field]: o.v } }, 'Resolved a field', true,
          () => !!space.state.get(id) && JSON.stringify(review(space.state, id)) === JSON.stringify(seen));
        details.append(sheet.item(who(o), may && sheet.button('Use value', () => write(use))), el('pre', { textContent: JSON.stringify(o.v) }));
      }
    }
    for (const d of seen.decisions) details.append(small(`${who(d)} · ${d.choice}${d.stale ? ' · earlier source' : ''}`), d.note ? el('p', { textContent: d.note }) : '');
    if (may && !seen.conflicts.length) {
      const note = el('textarea', { placeholder: 'Shared review note', ariaLabel: 'Shared review note', maxLength: 4000, value: draft });
      const choose = (v) => sheet.button(v, () => write(() => decide(space, seen, v, note.value), note));
      details.append(small('A new decision replaces earlier ones. Review again if any field changes.'), note, sheet.row(choose('Verified'), choose('Flagged')));
    }
    show(sheet.row(back('Records', () => records(kind, id)), small(seen.status)), details);
  }
  browse();
}
