// A review belongs to one version of a record. It is not another field an
// importer can replace. Authors and times come from the changes, not the form.
const key = (id) => `_review:${id}`;
const changes = (state, id) => state.removed(id) ? [] : state.records.get(id)?.fields.get('decision') ?? [];
const version = (state, id) => {
  const fields = state.records.get(id)?.fields;
  if (!fields) return [];
  return [...fields].map(([name, writes]) => [name, writes.map(({ e }) => e.id)]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
};

export function review(state, id) {
  const source = version(state, id), decisions = changes(state, key(id)).map(({ v, e }) => ({
    choice: typeof v?.choice === 'string' ? v.choice : 'Unknown', note: typeof v?.note === 'string' ? v.note : '', by: e.by, at: e.at, change: e.id,
    stale: JSON.stringify(v?.source) !== JSON.stringify(source),
  }));
  const conflicts = source.flatMap(([field, writes]) => {
    if (writes.length < 2) return [];
    const others = state.others(id, field);
    if (!others.length) return [];
    const { by, at } = state.records.get(id).fields.get(field)[0].e;
    return [{ field, options: [{ v: state.value(id, field), by, at }, ...others] }];
  });
  const one = decisions[0];
  const status = conflicts.length || decisions.length > 1 ? 'Conflict' : !one ? 'Not reviewed' : one.stale ? 'Source changed' :
    ['Verified', 'Flagged'].includes(one.choice) ? one.choice : 'Not reviewed';
  return { id, status, conflicts, decisions, source };
}

// The test runs inside the normal write queue, after any incoming changes.
export function decide(space, seen, choice, note = '') {
  const { id, source, decisions } = seen;
  if (!['Verified', 'Flagged'].includes(choice) || seen.conflicts.length) throw Error('Resolve the source fields first.');
  const supersedes = decisions.map((d) => d.change);
  const same = () => space.state.get(id) && JSON.stringify(review(space.state, id)) === JSON.stringify(seen);
  return space.set({ [key(id)]: { decision: { choice, source, note, supersedes } } }, 'Reviewed a record', false, same);
}

// Quote every cell, including headings. A spreadsheet should read text as text.
const cell = (v) => {
  let s = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '');
  if (typeof v !== 'number' && /^\s*[=+@-]|^[\t\r\n]/.test(s)) s = "'" + s;
  return `"${s.replaceAll('"', '""')}"`;
};
export function verifiedCSV(state, kind, nameOf) {
  if (!kind || kind.startsWith('_') || kind === 'file') throw Error('Choose ordinary records.');
  const rows = [], columns = new Set(); let excluded = 0;
  for (const row of state.list(kind)) {
    const r = review(state, row.id);
    if (r.status !== 'Verified') { excluded++; continue; }
    const [d] = r.decisions;
    for (const f of Object.keys(row)) if (!f.startsWith('$')) columns.add(f);
    rows.push({ ...row, $reviewer: nameOf(d.by), $when: new Date(d.at).toISOString(), $note: d.note });
  }
  const keys = [...columns, '$reviewer', '$when', '$note'];
  const line = (values) => values.map(cell).join(',') + '\r\n';
  return { included: rows.length, excluded, text: line(keys) + rows.map((r) => line(keys.map((f) => r[f]))).join('') };
}
