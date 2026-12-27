// Choose a local file, inspect its contents, then add new ordinary records.
// Nothing from a file selects a destination, overwrites a row or counts as a review.
import { el } from './canvas.mjs';
import { shortId } from '../core/space.mjs';

const LIMIT = 1_000_000, MANY = 1000, WIDE = 100;
function csv(text) {
  const rows = [];
  let row = [], value = '', quoted = false, ended = false;
  const field = () => {
    if (row.length >= WIDE) throw Error('Use at most 100 columns.');
    row.push(value); value = ''; ended = false;
  };
  const line = () => {
    if (!row.length && !value && !ended) return;
    if (rows.length > MANY) throw Error('Use at most 1,000 rows.');
    field(); rows.push(row); row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (text[i + 1] === '"') { value += '"'; i++; }
      else { quoted = false; ended = true; }
    } else if (ch === ',') field();
    else if (ch === '\r' || ch === '\n') { line(); if (ch === '\r' && text[i + 1] === '\n') i++; }
    else if (ended || (ch === '"' && value)) throw Error('Check the quotes in the CSV.');
    else if (ch === '"') quoted = true;
    else value += ch;
  }
  if (quoted) throw Error('Close the last quoted field.');
  line();
  const headings = (rows.shift() ?? []).map((v) => v.trim());
  if (new Set(headings).size !== headings.length) throw Error('Give each column a different name.');
  return rows.map((values, i) => {
    if (values.length !== headings.length) throw Error(`Row ${i + 1} does not match the headings.`);
    return Object.fromEntries(headings.map((key, j) => [key, values[j]]));
  });
}

export function table(text, name) {
  text = text.replace(/^\uFEFF/, '');
  const rows = /\.csv$/i.test(name) ? csv(text) : JSON.parse(text);
  if (!Array.isArray(rows) || !rows.length || rows.length > MANY) throw Error('Choose a CSV with headings or a JSON array of 1–1,000 rows.');
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || !Object.keys(row).length || Object.keys(row).length > WIDE)
      throw Error('Use 1–100 named fields in each row.');
    for (const [key, v] of Object.entries(row)) {
      if (!key.trim() || key.length > 100 || key !== key.trim() || key.startsWith('$') || key in Object.prototype || ['id', 'sourceFile'].includes(key))
        throw Error(`Rename the column “${key.slice(0, 100)}”. Leave id and sourceFile to the canvas.`);
      if (Number.isInteger(v) && !Number.isSafeInteger(v)) throw Error('Save long numbers as text in quotes to keep every digit.');
      if (typeof v !== 'string' && typeof v !== 'boolean' && !Number.isFinite(v)) throw Error('Each value must be text, a number or true/false.');
    }
  }
  return rows;
}

export function importRecords(sheet) {
  const { canvas, space } = sheet, file = el('input', { type: 'file', accept: '.csv,.json' });
  file.onchange = async () => {
    const [chosen] = file.files;
    if (!chosen) return;
    try {
      if (chosen.size > LIMIT) throw Error('Choose a file of at most 1 MB.');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await chosen.arrayBuffer());
      const rows = table(text, chosen.name);
      if (canvas.gone || canvas.looking) return;
      const kind = el('input', { ariaLabel: 'Record kind', value: 'imported', maxLength: 60 });
      const source = el('input', { ariaLabel: 'Source file label', value: chosen.name, maxLength: 255 });
      const status = el('p', { role: 'status' });
      const add = sheet.button('Add for everyone', async () => {
        const k = kind.value.trim(), sourceFile = source.value.trim();
        if (!/^[a-z][a-z0-9_-]{0,59}$/.test(k) || k === 'file' || k in Object.prototype) {
          status.textContent = 'Use an ordinary kind, starting with a lowercase letter. Not file.'; return;
        }
        if (!sourceFile || sourceFile.length > 255) { source.focus(); return; }
        add.disabled = kind.disabled = source.disabled = true;
        try {
          const v = Object.fromEntries(rows.map((row) => [`${k}:${shortId()}`, { ...row, sourceFile }]));
          const problem = canvas.wrongWrite(v);
          if (problem) throw Error(problem);
          const saved = await space.set(v, `Imported ${rows.length} ${k} records`, true, () => {
            if (!d.isConnected) return false;
            if (!canvas.shapes || canvas.gone || canvas.looking || canvas.forgotten || Object.keys(v).some((id) => space.state.records.has(id)))
              throw Error('The canvas changed. Check again.');
            return true;
          });
          if (saved) { d.remove(); canvas.note(`Added ${rows.length} new ${k} records. Review them under This canvas.`); }
        } catch (e) { status.textContent = e.message; }
        finally { add.disabled = kind.disabled = source.disabled = false; }
      }, 'primary');
      const d = sheet.dialog('Review this table', el('p', { textContent: `${rows.length} new records. Only this browser has seen them so far. Adding shares every row and the source label, not the file. Other tools can use them.` }),
        el('pre', { textContent: JSON.stringify(rows, null, 2) }), el('div', { className: 'examples' },
          el('label', {}, 'Record kind', kind), el('label', {}, 'Source label on each row', source)), status,
        sheet.row(sheet.button('Cancel', () => d.remove()), add));
    } catch (e) { canvas.note(e instanceof SyntaxError || e instanceof TypeError ? 'Choose a UTF-8 CSV or a JSON array of rows.' : e.message); }
  };
  file.click();
}
