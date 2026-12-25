// The examples stay in local notes, separate from the tool, records, chat and model context.
import { compareExamples, describe } from './examples.mjs';
import { el } from './canvas.mjs';

const label = (textContent) => el('p', { className: 'small', textContent });
const field = (name, tag = 'input', props = {}) => el(tag, { placeholder: name, ariaLabel: name, maxLength: 100_000, ...props });
/** An example the way one would say it. */
const told = ({ input, button, expected, count }) => [input && `type “${input.slice(0, 40)}”`, button && `press ${button}`, `see “${expected.slice(0, 60)}”`, Number.isInteger(count) && `${count} ${count === 1 ? 'record' : 'records'} written`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());
const reports = (results) => results.map(({ example, before, after }) => el('details', { open: !after.ok },
  el('summary', { textContent: `${after.ok ? 'Works' : 'Does not work'} · ${told(example)}` }),
  el('b', { textContent: 'Before' }), el('pre', { textContent: describe(before) }),
  el('b', { textContent: 'After' }), el('pre', { textContent: describe(after) })));

export function examplesFor(sheet, p) {
  const { canvas } = sheet, { id } = p;
  const examples = canvas.mine.examples ??= {}, list = el('div'), results = el('div'), notice = label('');
  const input = field('Type this into its first field', 'textarea'), button = field('Press this button, if any'), expected = field('Then it must show this'), count = field('How many records it writes, if that matters', 'input', { type: 'number', min: 0 });
  const url = field('The address, exactly', 'input', { type: 'url' }), response = field('What the page answers', 'textarea');
  let testing, shown;
  const refresh = () => {
    testing?.abort(); testing = null;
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
  const add = sheet.button('Keep this example', async () => {
    if (!expected.value.trim()) return expected.focus();
    if (!count.checkValidity()) return count.reportValidity();
    if (url.value && (!url.checkValidity() || !/^https?:\/\//i.test(url.value))) { notice.textContent = 'Give the whole address, with https:// in front.'; return url.focus(); }
    const example = { input: input.value, button: button.value.trim(), expected: expected.value.trim(), count: count.value === '' ? null : count.valueAsNumber, url: url.value, response: response.value };
    const next = [...(examples[id] ?? []), example];
    if (next.length > 8 || JSON.stringify(next).length > 500_000) { notice.textContent = 'A tool can have 8 examples, and 500,000 characters in all.'; return; }
    const fields = [input, button, expected, count, url, response], before = fields.map((e) => e.value);
    add.disabled = true;
    try {
      if (!await save(next)) return;
      notice.textContent = 'Kept on this device.';
      if (fields.every((e, i) => e.value === before[i])) for (const e of fields) e.value = '';
    } finally { add.disabled = false; }
  });
  const run = sheet.button('Try them now', async () => {
    if (!current()) return;
    const now = canvas.piece(id); if (!now) { notice.textContent = 'The tool has been removed.'; return; }
    testing = new AbortController(); const { signal } = testing;
    run.disabled = true; results.replaceChildren(); notice.textContent = 'Checking…';
    try {
      await canvas.refreshRules();
      if (signal.aborted || !current()) return;
      const tested = await compareExamples(canvas, { ...now, code: now.saved }, now.code, structuredClone(examples[id]), signal);
      await canvas.refreshRules();
      if (signal.aborted || !current()) return;
      const latest = canvas.piece(id);
      if (latest?.code !== now.code || latest.saved !== now.saved) { notice.textContent = 'The tool changed. Test it again.'; return; }
      results.replaceChildren(...reports(tested)); notice.textContent = tested.every((r) => r.after.ok) ? 'All of them work' : 'Not all of them work';
    } catch (e) { if (!signal.aborted) notice.textContent = e.message; }
    finally { if (!signal.aborted) { testing = null; run.disabled = !examples[id]?.length; } }
  }, 'primary');
  refresh();
  const d = sheet.dialog(`Examples · ${p.name}`, label(`What ${p.name} must still do, whatever is changed in it. Each time, this is tried on a copy of what is here, so nothing real is touched. No model is told of it.`),
    list, el('div', { className: 'examples' }, input, button, expected, count,
      el('details', {}, el('summary', { textContent: 'It reads a page on the web' }), label('The page is not asked: this is what it answers here. From then on this tool may reach only the addresses you save here, on this device. Put no secrets in.'), url, response)),
    sheet.row(add, run), notice, results);
  const close = d.remove; d.remove = () => { testing?.abort(); close(); };
}

/** Await a real decision, even on success. Closing or stopping never publishes. */
export async function checkChange(sheet, piece, code, signal) {
  const { canvas } = sheet, examples = canvas.mine.examples?.[piece.id];
  if (!examples?.length) return null;
  const saved = JSON.stringify(examples);
  const tested = await compareExamples(canvas, piece, code, structuredClone(examples), signal);
  const passed = tested.every((r) => r.after.ok);
  return new Promise((resolve) => {
    const d = sheet.dialog(passed ? 'It still does what it must' : 'Something no longer works', label(piece.name), ...reports(tested),
      sheet.row(sheet.button('Leave it as it was', () => d.remove()), passed && sheet.button('Take the change', () => finish(true), 'primary')));
    const close = d.remove, finish = (yes) => {
      signal?.removeEventListener('abort', d.remove); close();
      resolve(yes && JSON.stringify(canvas.mine.examples?.[piece.id]) === saved);
    };
    d.remove = () => finish(false); signal?.addEventListener('abort', d.remove, { once: true });
    if (signal?.aborted) d.remove();
  });
}
