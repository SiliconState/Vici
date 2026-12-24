// Record review is opt-in. It never turns an ordinary status field into approval.
import { el } from './canvas.mjs';
import { decide, review, verifiedCSV } from './decisions.mjs';

export function reviewRecords(sheet) {
  const { space, canvas } = sheet;
  const kinds = [...space.state.kinds().keys()].filter((k) => k && !k.startsWith('_') && k !== 'file');
  if (!kinds.length) return canvas.note('There are no records to review yet.');
  const kind = el('select', { ariaLabel: 'Record kind' }, kinds.map((k) => el('option', { textContent: k, value: k })));
  const records = el('select', { ariaLabel: 'Record' }), details = el('div'), status = el('p', { role: 'status', className: 'small' });
  const who = (d) => `${canvas.nameOf(d.by)} · ${new Date(d.at).toLocaleString()}`;
  const note = el('textarea', { placeholder: 'Shared review note', ariaLabel: 'Shared review note', maxLength: 4000 });
  function show() {
    const id = records.value, row = space.state.get(id);
    details.replaceChildren(); note.value = '';
    if (!row) return;
    const seen = review(space.state, id), may = canvas.shapes && !canvas.looking;
    const record = Object.fromEntries(Object.entries(row).filter(([k]) => !k.startsWith('$')));
    details.append(el('b', { textContent: seen.status }), el('pre', { textContent: JSON.stringify(record, null, 2) }));
    const write = async (fn) => {
      try {
        if (canvas.looking) throw Error('Come back to now first.');
        const changed = await fn();
        refresh(); status.textContent = changed ? 'Saved.' : 'This changed meanwhile. Read it again before deciding.';
      } catch (e) { status.textContent = e.message; }
    };
    for (const { field, options } of seen.conflicts) {
      details.append(el('b', { textContent: `Conflicting field: ${field}` }));
      for (const o of options) {
        const use = () => space.set({ [id]: { [field]: o.v } }, 'Resolved a field', true,
          () => !!space.state.get(id) && JSON.stringify(review(space.state, id)) === JSON.stringify(seen));
        details.append(sheet.row(el('span', { className: 'grow', textContent: who(o) }), may && sheet.button('Use value', () => write(use))), el('pre', { textContent: JSON.stringify(o.v) }));
      }
    }
    for (const d of seen.decisions) details.append(el('p', { textContent: `${who(d)} · ${d.choice}${d.stale ? ' · earlier source' : ''}` }), el('pre', { textContent: d.note }));
    if (!may || seen.conflicts.length) return;
    const choose = (v) => sheet.button(v, () => write(() => decide(space, seen, v, note.value)));
    details.append(el('div', { className: 'examples' }, note), sheet.row(choose('Verified'), choose('Flagged')));
  }
  function refresh() {
    const selected = records.value;
    const rows = space.state.list(kind.value);
    records.replaceChildren(...rows.map(({ id }) => el('option', { value: id, selected: selected === id, textContent: `${review(space.state, id).status} · ${id}` })));
    status.textContent = `${rows.length} records. Only current, uncontested approvals go in this CSV.`;
    show();
  }
  const download = () => {
    const { included, excluded, text } = verifiedCSV(space.state, kind.value, (by) => canvas.nameOf(by));
    status.textContent = `${included} included, ${excluded} excluded.`;
    if (!included) return;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    el('a', { download: 'verified.csv', href: url }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  kind.onchange = refresh; records.onchange = show; refresh();
  sheet.dialog('Review records', el('p', { className: 'small', textContent: 'Members review the whole record. A change to any field needs a new decision. A new decision replaces those shown. Other exports do not apply this check.' }),
    sheet.row(kind, sheet.button('Refresh', refresh)), sheet.row(records), status, details, sheet.row(sheet.button('Export verified CSV', download)));
}
