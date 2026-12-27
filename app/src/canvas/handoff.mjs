// Blueprint: one local file, never a link, identity or source of trust.
// A proposal names its starting revision. Across canvases a sender can instead
// choose a previous version; only identical code and pins match that reference.
import { el } from './canvas.mjs';
import { another } from './make.mjs';
import { findLibraries, offlineLibraries } from './libraries.mjs';
import { describe, guardExamples, previewTool } from './examples.mjs';
import { automatic } from './permissions.mjs';
import { b64, toBytes } from '../core/bytes.mjs';
import { sha256 } from '../core/crypto.mjs';
import { shortId } from '../core/space.mjs';
import { changes } from '../core/lines.mjs';
import { samePins } from '../core/state.mjs';
import { wellFormed } from '../core/text.mjs';

const LIMIT = 4_000_000;
const digest = async (v) => b64(await sha256(toBytes(JSON.stringify(v))));
const reference = (id, change) => change ? digest([id, change]) : null;
const contents = ({ code, libs }) => digest([code, Object.entries(libs ?? {}).sort(([a], [b]) => a < b ? -1 : 1)]);
const small = (textContent) => el('p', { className: 'small', textContent });
const source = (summary, textContent) => el('details', {}, el('summary', { textContent: summary }), el('pre', { textContent }));
const hash = (s) => typeof s === 'string' && /^[\w-]{43}$/.test(s);
function validate({ name, code, base }) {
  if (typeof name !== 'string' || !name.trim() || name.length > 100 || typeof code !== 'string' || !code.trim() || !wellFormed(code) ||
      !(base === null || hash(base))) throw Error('Choose a tool file saved from Versions.');
  return { name, code, base };
}

// Sample data has no route to the write queue. It is supplied separately,
// never inferred or collected from a canvas. Keep the format small and flat.
function samples(rows) {
  const ids = new Set();
  if (!Array.isArray(rows) || rows.length > 20 || JSON.stringify(rows).length > 100_000)
    throw Error('Use at most 20 sample rows and 100,000 characters.');
  for (const row of rows) {
    const id = row?.id;
    if (typeof id !== 'string' || !/^[a-z][a-z0-9_-]{0,59}:[\w.-]+$/.test(id) || id.length > 200 || id.startsWith('file:') || ids.has(id))
      throw Error('Give each sample a different ordinary ID, like task:1.');
    ids.add(id);
    for (const [k, v] of Object.entries(row)) if (!k.trim() || k.startsWith('$') || k in Object.prototype ||
        !(typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v)))
      throw Error('Use ordinary sample fields with text, numbers or true/false.');
  }
  return rows;
}

// Only the fields for a local action, never a recorded page or address.
function example({ input = '', button = '', expected, clear, exact, count = null }) {
  if (![input, button, expected].every((s) => typeof s === 'string' && s.length <= 100_000) || !expected.trim() ||
      !(count === null || Number.isSafeInteger(count) && count >= 0)) throw Error('Invalid Blueprint example.');
  return { input, button, expected, clear: !!clear, exact: !!exact, count };
}

export async function readBlueprint(canvas, data) {
  const file = validate(data), { libraries = [], examples = [] } = data;
  if (!Array.isArray(examples) || examples.length > 8) throw Error('Invalid Blueprint examples.');
  if (canvas.renewed(file.code) !== file.code) throw Error('This is an older built-in tool. Use the current one under Ready-made tools.');
  const needed = [...new Set(findLibraries(file.code).map((l) => l.url))], libs = {}, texts = {};
  if (!Array.isArray(libraries) || libraries.length !== needed.length || needed.length > 32)
    throw Error('Include every required library in the Blueprint, and no others.');
  for (const url of needed) {
    const copy = libraries.find((l) => l.url === url);
    if (!copy || libs[url] || !hash(copy.hash) || typeof copy.text !== 'string' || !wellFormed(copy.text)) throw Error('Invalid Blueprint library.');
    if (texts['_lib:' + copy.hash] && texts['_lib:' + copy.hash].text !== copy.text) throw Error('Two libraries disagree about their contents.');
    libs[url] = copy.hash;
    texts['_lib:' + copy.hash] = { url, text: copy.text };
  }
  const piece = { ...file, libs, texts, examples: examples.map(example), samples: samples(data.samples ?? []), blueprint: true };
  await offlineLibraries(canvas, piece);
  return piece;
}

export async function sendTool(sheet, p, change) {
  const { canvas } = sheet;
  try {
    await canvas.saveNow();
    const base = await reference(p.id, p.mine ? canvas.mine.lens[p.id]?.base : change);
    const file = validate({ name: p.name, code: p.saved, base });
    const copies = await offlineLibraries(canvas, { ...p, code: p.saved });
    const now = canvas.piece(p.id);
    if (p.unsaved || now?.unsaved || now?.saved !== p.saved || p.mine !== now.mine || canvas.author(p.id, true).change !== change ||
        !samePins(now.libs, p.libs)) throw Error('Check the saved version first.');
    const libraries = [...copies].map(([url, text]) => ({ url, text, hash: p.libs[url] }));
    if (libraries.length > 32) throw Error('A Blueprint can include up to 32 libraries.');
    const include = libraries.map(({ url }) => sheet.tick(`Include ${url}`, false, update));
    const tests = (canvas.mine.examples?.[p.id] ?? []).filter((e) => !e.url && !e.response).map(example);
    const ticks = tests.map((_, i) => sheet.tick(`Include example ${i + 1}`, false, update));
    const older = p.mine ? [] : canvas.versions(p.id).filter((v) => v.change !== change);
    const from = el('select', { ariaLabel: 'Update from', onchange: update }, el('option', { textContent: 'New copy or same revision', value: '' }),
      older.map((v, i) => el('option', { textContent: `Update version ${older.length - i} · ${v.why || new Date(v.at).toLocaleString()}`, value: String(i) })));
    const data = el('textarea', { ariaLabel: 'Sample records', maxLength: 100_000, spellcheck: false, placeholder: '[{"id":"task:1","title":"Walk","done":false}]', oninput: update });
    const status = small(''), save = sheet.button('Download tool', () => {
      const a = el('a', { download: 'blueprint.json', href: URL.createObjectURL(blob) });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); d.remove();
    }, 'primary');
    let blob, token = 0;
    async function update() {
      const n = ++token; save.disabled = true;
      if (include.some((t) => !t.firstChild.checked)) { status.textContent = 'Check and include each required library to continue.'; return; }
      let rows;
      try { rows = data.value.trim() ? samples(JSON.parse(data.value)) : []; }
      catch (e) { status.textContent = e instanceof SyntaxError ? 'Check the JSON in the sample records.' : e.message; return; }
      const selected = tests.filter((_, i) => ticks[i].firstChild.checked);
      const base = from.value === '' ? file.base : await contents(older[+from.value]);
      if (n !== token) return;
      blob = new Blob([JSON.stringify({ ...file, base, ...(libraries.length && { libraries }), ...(selected.length && { examples: selected }), ...(rows.length && { samples: rows }) })], { type: 'application/json' });
      save.disabled = blob.size > LIMIT;
      status.textContent = save.disabled ? 'A Blueprint must fit in 4 MB.' : `${blob.size.toLocaleString()} bytes · ${libraries.length} libraries · ${selected.length} examples · ${rows.length} sample rows`;
    }
    const d = sheet.dialog(`Send ${p.name}`, small('Blueprint · Check the code, libraries and examples for private words, addresses and rights to share. No canvas records or saved pages are collected.'),
      source('Saved code', file.code), p.mine && small('Send your personal version as a proposal. It does not change the shared tool.'),
      older.length > 0 && from, libraries.map((l, i) => el('div', {}, include[i], source('Library code', l.text))),
      tests.map((t, i) => el('div', {}, ticks[i], source('Input and result', JSON.stringify(t, null, 2)))),
      el('details', { className: 'examples' }, el('summary', { textContent: 'Include sample records' }),
        small('Optional. Write made-up rows as a JSON array. These travel in the file for preview only. Leave blank for none.'), data), status, save);
    update();
  } catch (e) { canvas.note(e.message); }
}

export function chooseTool(sheet, target = null) {
  const { canvas } = sheet, change = target && canvas.author(target.id, true).change;
  if (target && canvas.piece(target.id)?.shared !== target.shared) return canvas.note('The tool changed. Open Versions again.');
  const input = el('input', { type: 'file', accept: '.json,application/json' });
  input.onchange = async () => {
    const [file] = input.files;
    if (!file) return;
    try {
      if (file.size > LIMIT) throw Error('Choose a Blueprint of at most 4 MB.');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      const tool = await readBlueprint(canvas, JSON.parse(text));
      const matches = !target || (change && (await reference(target.id, change) === tool.base ||
        await contents({ code: target.shared, libs: canvas.pins(target.id) }) === tool.base));
      if (!canvas.gone) review(sheet, tool, target, change, matches);
    } catch (e) { canvas.note(e instanceof SyntaxError || e instanceof TypeError ? 'Choose a tool file saved from Versions.' : e.message); }
  };
  input.click();
}

function difference(before, after) {
  if (before.length + after.length > 500_000) return 'Large change. Compare the two complete sources below.';
  const a = before.split('\n'), b = after.split('\n');
  return changes(a, b).map(([i, j, k, l]) => [`Line ${i + 1}`, ...a.slice(i, j).map((s) => '− ' + s), ...b.slice(k, l).map((s) => '+ ' + s)].join('\n')).join('\n') || 'Same tool code. Check the library versions too.';
}

function review(sheet, tool, target, change, matches) {
  const { canvas } = sheet, stop = new AbortController(), { signal } = stop;
  const id = target?.id ?? '_piece:' + shortId();
  const piece = { ...tool, id, name: target?.name ?? tool.name, w: target?.w ?? 440, h: target?.h ?? 520, x: 0, y: 0 };
  const sample = el('input', { placeholder: 'Optional: one record ID', ariaLabel: 'Optional: one record ID' });
  const use = tool.samples.length > 0 && sheet.tick('Try with the sample records instead', false, (on) => {
    sample.disabled = on; take.hidden = result.hidden = true;
  });
  const result = el('pre', { hidden: true }), status = el('p', { role: 'status' });
  const busy = (on) => {
    take.disabled = preview.disabled = on;
    sample.disabled = on || !!use && use.firstChild.checked;
    if (use) use.firstChild.disabled = on;
  };
  const preview = sheet.button('Try on a copy', async () => {
    busy(true); take.hidden = result.hidden = true;
    status.textContent = 'Trying…';
    try {
      const included = use && use.firstChild.checked;
      const key = !included && sample.value.trim(), row = key && !/^(_|file(?::|$))/.test(key) && canvas.row(key);
      if (key && !row) throw Error('Choose an ordinary record here, or leave the field empty.');
      const rows = included ? tool.samples : row ? [row] : [];
      const results = [];
      for (const e of [{}, ...tool.examples]) results.push(await previewTool(canvas, piece, rows, signal, e));
      if (signal.aborted) return;
      result.textContent = results.map((r, i) => (i ? `Example ${i}\n` : '') + describe(r)).join('\n\n'); result.hidden = false;
      status.textContent = canvas.shapes ? '' : 'Only a member can save a shared tool.';
      take.hidden = !results.every((r) => r.ok) || !matches || !canvas.shapes;
    } catch (e) { status.textContent = e.message; }
    finally { busy(false); }
  });
  sample.oninput = () => { take.hidden = result.hidden = true; };
  const current = () => {
    if (signal.aborted || canvas.gone || canvas.forgotten || canvas.looking || !canvas.shapes || !matches) throw Error('This version cannot be applied here.');
    if (automatic(canvas)) throw Error('Turn off auto-approval before accepting code from a file.');
    const now = canvas.piece(id);
    if (target ? !now || now.mine || now.unsaved || now.dock || now.name !== piece.name || canvas.author(id, true).change !== change || canvas.state.others(id, 'code').length : canvas.state.records.has(id))
      throw Error('The tool changed or has personal edits. Check it again.');
  };
  const take = sheet.button(target ? 'Replace for everyone' : 'Add for everyone', async () => {
    busy(true);
    try {
      await canvas.saveNow(); current();
      const same = guardExamples(canvas, [id]);
      if (target && canvas.mine.examples?.[id]?.length) {
        if (!await canvas.ask({ title: 'Try your saved examples?', text: 'On copies, the proposed code will see ordinary records, file names and any inputs or saved pages in your examples. No live sites or file contents.', yes: 'Try my examples', no: 'Cancel', signal })) return;
        await canvas.refreshRules(); current(); same();
        if (!await canvas.checkChange(canvas.piece(id), tool.code, signal, { libs: tool.libs, texts: tool.texts, blueprint: true })) return;
      }
      if (!await canvas.ask({ title: 'Trust this code for everyone?', text: 'The tool and any libraries will be saved for everyone. It can read and change shared records. A preview cannot establish trust or verify the sender.', yes: 'Trust and save', no: 'Cancel', signal })) return;
      const [x, y] = canvas.spot(piece.w, piece.h);
      const name = target?.name ?? another(tool.name, canvas.pieces().map((p) => p.name));
      const fields = { code: tool.code, ...(Object.keys(tool.libs).length && { libs: tool.libs }), ...(!target && { name, x, y, w: piece.w, h: piece.h }) };
      const texts = Object.fromEntries(Object.entries(tool.texts).filter(([key, l]) => canvas.state.get(key)?.text !== l.text));
      const saved = await canvas.space.set({ ...texts, [id]: fields }, `Accepted ${name} from a file`, true, async () => {
        await canvas.saveNow(); current(); same();
        for (const [key, l] of Object.entries(tool.texts)) if (!texts[key] && canvas.state.get(key)?.text !== l.text) throw Error('A library changed. Check again.');
        return true;
      });
      if (!saved) throw Error('Not saved. Check the current version.');
      d.remove(); canvas.show(id);
    } catch (e) { status.textContent = e.message; }
    finally { busy(false); }
  }, 'primary');
  take.hidden = true;
  const d = sheet.dialog(`Review ${tool.name}`, small('Blueprint · Opening this file does not run it. Try it with no records, one local record by ID, or sample rows if included. Nothing is saved by trying it.'),
    target && source(`Changes to ${target.name}`, difference(target.shared, tool.code)),
    target && source(`Current shared code · ${target.name}`, target.shared), source('Code from the file', tool.code),
    Object.entries(tool.libs).map(([url, pin]) => source(`${target?.libs?.[url] === pin ? 'Same' : 'Included'} library · ${url}`, tool.texts['_lib:' + pin].text)),
    tool.examples.length > 0 && source('Examples to try, not saved here', JSON.stringify(tool.examples, null, 2)),
    !matches && small('Not based on this shared version. To keep both, open the file under Ready-made tools.'),
    use && source('Sample records · preview only', JSON.stringify(tool.samples, null, 2)),
    el('div', { className: 'examples' }, sample, use), sheet.row(preview, take), status, result);
  const close = d.remove; d.remove = () => { stop.abort(); close(); };
}
