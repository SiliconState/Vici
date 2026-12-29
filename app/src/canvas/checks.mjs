// The examples stay in local notes, separate from the tool, records, chat and model context.
import { compareExamples, connection, describe, observe } from './examples.mjs';
import { el } from './dom.mjs';
import { samePins } from '../core/state.mjs';

const label = (textContent) => el('p', { className: 'small', textContent });
const field = (name, tag = 'input', props = {}) => el(tag, { placeholder: name, ariaLabel: name, maxLength: 100_000, ...props });
/** An example the way one would say it. */
const told = ({ input, clear, button, expected, exact, count }) => [input ? `type “${input.slice(0, 40)}”` : clear && 'clear the field', button && `press ${button}`, `see ${exact ? 'the line ' : ''}“${expected.slice(0, 60)}”`, Number.isInteger(count) && `${count} ${count === 1 ? 'record' : 'records'} written`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());
const reports = (results) => results.map(({ example, before, after }) => el('details', { open: !after.ok },
  el('summary', { textContent: `${after.ok ? 'Works' : 'Does not work'} · ${told(example)}` }),
  el('b', { textContent: 'Before' }), el('pre', { textContent: describe(before) }),
  el('b', { textContent: 'After' }), el('pre', { textContent: describe(after) })));

function unchanged(canvas, before) {
  const latest = canvas.piece(before.id);
  return latest?.code === before.code && latest.saved === before.saved && samePins(latest.libs, before.libs);
}

export function examplesFor(sheet, p) {
  const { canvas } = sheet, { id } = p;
  const examples = canvas.mine.examples ??= {}, list = el('div'), results = el('div'), notice = label('');
  const input = field('Type this into its first field', 'textarea'), button = field('Press this button, if any'), expected = field('Then it must show this'), count = field('Records written (optional)', 'input', { type: 'number', min: 0 });
  const url = field('The address, exactly', 'input', { type: 'url' }), response = field('What the page answers', 'textarea');
  const clear = sheet.tick('Clear the first field if the input above is blank', false, () => {});
  const exact = sheet.tick('Match a whole line of output', false, () => {});
  let testing, shown;
  const refresh = () => {
    testing?.abort(); testing = null; tryOne.disabled = false;
    shown = JSON.stringify(examples[id] ?? []);
    list.replaceChildren(...(examples[id] ?? []).map((x, i) => sheet.item(`${told(x)}${x.url ? ' · with a saved page' : ''}`, sheet.button('Remove', () => {
      save(examples[id]?.filter((_, j) => i !== j) ?? []);
    }))));
    run.disabled = !examples[id]?.length; results.replaceChildren();
    notice.textContent = run.disabled ? 'No examples yet.' : '';
  };
  // Another tab can change the list. Never remove or test by a stale row number.
  const current = () => {
    if (shown === JSON.stringify(examples[id] ?? [])) return true;
    refresh(); notice.textContent = 'The examples changed. Check the list again.'; return false;
  };
  // Check the list inside the same transaction as the edit. An old dialog
  // must not delete a different example or undo an addition in another tab.
  const save = async (next) => {
    if (!current()) return false;
    const before = shown; let saved = false;
    try {
      await canvas.saveNow((notes) => {
        if (JSON.stringify(notes.examples[id] ?? []) !== before) return;
        if (next.length) notes.examples[id] = next; else delete notes.examples[id];
        saved = true;
      });
    } catch (e) { notice.textContent = `Not saved. ${e.message}`; return false; }
    refresh();
    if (!saved) notice.textContent = 'The examples changed. Check the list again.';
    return saved;
  };
  const fields = [input, button, expected, count, url, response], flags = [clear.firstChild, exact.firstChild];
  const form = () => JSON.stringify([...fields.map((e) => e.value), ...flags.map((e) => e.checked)]);
  const action = () => ({ input: input.value, button: button.value.trim(), url: url.value, response: response.value, ...(!input.value && clear.firstChild.checked && { clear: true }) });
  const tryOne = sheet.button('Try on a copy', async () => {
    const now = canvas.piece(id), before = form();
    if (!now) { notice.textContent = 'The tool has been removed.'; return; }
    testing?.abort(); testing = new AbortController(); const { signal } = testing;
    results.replaceChildren(); notice.textContent = 'Trying…';
    try {
      const r = await observe(canvas, now, action(), signal);
      if (signal.aborted) return;
      if (before !== form() || !unchanged(canvas, now)) { notice.textContent = 'Something changed. Try again.'; return; }
      results.append(el('pre', { textContent: describe(r) }));
      const line = r.ok && r.output.split(/\r?\n/).map((s) => s.trim()).findLast(Boolean);
      if (line && !expected.value && line.length <= expected.maxLength) { expected.value = line; exact.firstChild.checked = true; }
      if (r.ok && !count.value) count.value = r.writes.length;
      notice.textContent = r.ok ? 'Check the expected result before keeping it.' : r.problem;
    } catch (e) { if (!signal.aborted) notice.textContent = e.message; }
  });
  const add = sheet.button('Keep this example', async () => {
    if (!expected.value.trim()) return expected.focus();
    if (!count.checkValidity()) return count.reportValidity();
    if (url.value && (!url.checkValidity() || !/^https?:\/\//i.test(url.value))) { notice.textContent = 'Give the whole address, with https:// in front.'; return url.focus(); }
    const example = { ...action(), expected: expected.value.trim(), count: count.value === '' ? null : count.valueAsNumber };
    if (exact.firstChild.checked) example.exact = true;
    const next = [...(examples[id] ?? []), example];
    if (next.length > 8 || JSON.stringify(next).length > 500_000) { notice.textContent = 'A tool can have 8 examples, and 500,000 characters in all.'; return; }
    const before = form();
    add.disabled = true;
    try {
      if (!await save(next)) return;
      notice.textContent = 'Kept on this device.';
      if (form() === before) { for (const e of fields) e.value = ''; for (const e of flags) e.checked = false; }
    } finally { add.disabled = false; }
  });
  const run = sheet.button('Try them now', async () => {
    if (!current()) return;
    const now = canvas.piece(id); if (!now) { notice.textContent = 'The tool has been removed.'; return; }
    testing?.abort(); testing = new AbortController(); const { signal } = testing;
    tryOne.disabled = run.disabled = true; results.replaceChildren(); notice.textContent = 'Checking…';
    try {
      await canvas.refreshRules();
      if (signal.aborted || !current()) return;
      const tested = await compareExamples(canvas, { ...now, code: now.saved }, now.code, structuredClone(examples[id]), signal);
      await canvas.refreshRules();
      if (signal.aborted || !current()) return;
      if (!unchanged(canvas, now)) { notice.textContent = 'The tool changed. Test it again.'; return; }
      results.replaceChildren(...reports(tested)); notice.textContent = tested.every((r) => r.after.ok) ? 'All of them work' : 'Not all of them work';
    } catch (e) { if (!signal.aborted) notice.textContent = e.message; }
    finally { if (!signal.aborted) { testing = null; tryOne.disabled = false; run.disabled = !examples[id]?.length; } }
  }, 'primary');
  refresh();
  const d = sheet.dialog(`Examples · ${p.name}`, label(`What must still work after a change? Try it on a copy. No records change and no model sees the test.`),
    neighbors(canvas, p), list, el('div', { className: 'examples' }, input, button, expected, count,
      clear, exact, el('details', {}, el('summary', { textContent: 'It reads a page on the web' }), label('The page is not asked: this is what it answers here. From then on this tool may reach only the addresses you save here, on this device. Put no secrets in.'), url, response)),
    sheet.row(tryOne, add, run), notice, results);
  const close = d.remove; d.remove = () => { testing?.abort(); close(); };
}

/** A manual check, not a saved rule or a claim about every workflow. */
export function checkConnection(sheet, source) {
  const { canvas } = sheet;
  const others = canvas.pieces().filter((p) => !p.dock && p.id !== source.id);
  if (!others.length) return canvas.note('Add a second tool to check a connection.');
  const reader = el('select', { ariaLabel: 'Tool to read' }, others.map((p) => el('option', { value: p.id, textContent: `${p.name} · ${p.id.slice(7)}` })));
  const button = field('Button to press'), expected = field('New line the other tool must show');
  const status = el('p', { role: 'status' }), result = el('div'), stop = new AbortController();
  const stale = 'A tool changed. Check again.';
  let tested;
  const clear = (message = '') => { tested = null; result.replaceChildren(); status.textContent = message; };
  for (const field of [button, reader, expected]) field.oninput = () => clear();
  const run = sheet.button('Try on copies', async () => {
    clear();
    if (!button.value.trim()) return button.focus();
    if (!expected.value.trim()) return expected.focus();
    const a = canvas.piece(source.id), b = canvas.piece(reader.value);
    if (!a || !b) { status.textContent = 'A tool was removed.'; return; }
    const current = () => unchanged(canvas, a) && unchanged(canvas, b);
    tested = current;
    const fields = [run, button, reader, expected];
    fields.forEach((f) => f.disabled = true); status.textContent = 'Checking…';
    try {
      const r = await connection(canvas, a, b, button.value.trim(), expected.value.trim(), stop.signal);
      if (stop.signal.aborted) return;
      if (tested !== current || !current()) { clear(stale); return; }
      status.textContent = r.ok ? 'The new line appeared.' : 'The expected line did not appear.';
      const show = (name, value) => [el('b', { textContent: name }), el('pre', { textContent: value.slice(0, 1200) })];
      result.append(...show('Before', r.before), ...show('Button result', describe(r.action)), ...show('After', r.after));
    } catch (e) { if (!stop.signal.aborted) status.textContent = tested === current && current() ? e.message : stale; }
    finally { fields.forEach((f) => f.disabled = false); }
  }, 'primary');
  const d = sheet.dialog('Check a connection', label(`Press one button in ${source.name}, then open the other tool with the changed records. Nothing is saved. Only ordinary additions and updates are supported.`),
    el('div', { className: 'examples' }, button, reader, expected), sheet.row(run), status, result);
  const off = canvas.space.on('pieces', () => { if (tested && !tested()) clear(stale); });
  const close = d.remove; d.remove = () => { off(); stop.abort(); close(); };
}

function neighbors(canvas, p) {
  const names = canvas.sharing(p).map((o) => o.name);
  return names.length ? label(`Also uses these records: ${names.join(', ')}. Check before changing fields.`) : null;
}

/** Await a real decision, even on success. Closing or stopping never publishes. */
export async function checkChange(sheet, piece, code, signal, dependencies) {
  const { canvas } = sheet, examples = canvas.mine.examples?.[piece.id];
  if (!examples?.length) return null;
  const saved = JSON.stringify(examples);
  const tested = await compareExamples(canvas, piece, code, structuredClone(examples), signal, dependencies);
  const passed = tested.every((r) => r.after.ok);
  return new Promise((resolve) => {
    const d = sheet.dialog(passed ? 'It still does what it must' : 'Something no longer works', label(piece.name), neighbors(canvas, piece), ...reports(tested),
      sheet.row(sheet.button('Leave it as it was', () => d.remove()), passed && sheet.button('Take the change', () => finish(true), 'primary')));
    const close = d.remove, finish = (yes) => {
      signal?.removeEventListener('abort', d.remove); close();
      resolve(yes && JSON.stringify(canvas.mine.examples?.[piece.id]) === saved);
    };
    d.remove = () => finish(false); signal?.addEventListener('abort', d.remove, { once: true });
    if (signal?.aborted) d.remove();
  });
}
