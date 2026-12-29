// Saved checks never use a live Frame's message dispatcher. The host below has no
// canvas, model, library loader, jobs, shared store or access to the person's notes.
import { Frame, readsSite } from './frame.mjs';
import { guardPage } from './loops.mjs';
import { offlineLibraries, putIn } from './libraries.mjs';
import { dressOf } from './theme.mjs';

const kindOf = (id) => id.split(':')[0];
const fail = (problem) => ({ ok: false, problem, output: '', writes: [], actions: [] });

class ExampleFrame extends Frame {
  constructor(canvas, piece, example, snapshot, libraries) {
    const host = {
      frameUrl: canvas.frameUrl, boxed: canvas.boxed, large: {}, narrow: canvas.narrow,
      state: { kinds: () => snapshot }, rows: (kind) => snapshot.get(kind) ?? [], hidden: () => false,
      meFor: () => ({ id: 'example', name: 'Example', role: 'member' }), keptFor: () => ({}),
      theme: piece.blueprint ? dressOf(null, false) : canvas.theme,
      dressed: async () => ({ code: putIn(guardPage(piece.code), libraries).code, problems: [] }),
      trouble() {}, starting() {},
    };
    super(host, piece, { trial: true, later: true });
    // No forms, downloads, popups or same-origin storage, even in the web build.
    this.el.setAttribute('sandbox', 'allow-scripts');
    this.example = example; this.writes = new Map(); this.actions = new Set(); this.files = new Map();
    this.invalid = (fields) => canvas.wrongWrite(fields);
  }
  hear(m) {
    if (this.dead) return;
    if (m.hello) {
      if (this.contained !== null) return;
      this.contained = m.hello.contained === true;
      if (!this.contained) { this.trouble('This browser cannot isolate an example.'); return this.show(null); }
      return this.become();
    }
    if (m.shown || m.trouble || m.answer || m.pong) return super.hear(m);
    if (!m.do) return;
    const [a, b, c] = m.args ?? [], reply = (value) => this.post({ answer: m.id, value });
    const block = (what) => { this.actions.add(what); this.trouble(`${what} is unavailable in examples.`); if (m.id) this.post({ answer: m.id, error: 'Disabled during replay.' }); };
    switch (m.do) {
      case 'need': return this.need(a);
      case 'feed': return this.post({ feed: [a, a === 'work' ? { ready: false, list: [] } : [], b] });
      case 'unthink': return;
      case 'keep': case 'place': case 'caret': case 'untype': return;
      case 'type': case 'set': {
        const patch = m.do === 'type' ? { [a]: { [b]: c } } : a, why = this.invalid(patch);
        if (why) this.trouble(why);
        else for (const [id, fields] of Object.entries(patch)) this.writes.set(id, { ...this.writes.get(id), ...fields });
        // The tool already applied these writes to its own in-frame copy.
        return m.do === 'type' ? reply({ text: c, wait: 300 }) : this.post({ saved: m.id });
      }
      case 'file': {
        if (!(a instanceof Blob) || a.size > 2_000_000 || this.files.size >= 16) return block('File too large');
        const id = `file:example-${this.files.size}`; this.files.set(id, new File([a], b, { type: a.type }));
        this.actions.add(`File: ${b} (${a.size} bytes)`); return reply(id);
      }
      case 'bytes': return this.files.has(a) ? reply(this.files.get(a)) : block('Reading a canvas file');
      case 'fetch':
        if (!this.example.url || a !== this.example.url || String(b?.method ?? 'GET').toUpperCase() !== 'GET' || !readsSite(b)) return block('It asked for an address that is not saved here.');
        this.actions.add('Recorded GET'); return reply({ status: 200, headers: { 'content-type': 'application/json' }, body: this.example.response });
      default: return block(m.do);
    }
  }
}

/** An approval covers exactly the examples in place before the first check.
 * A second tool or a queued save may keep it waiting after the last click. */
export function guardExamples(canvas, ids) {
  const snapshot = (notes) => JSON.stringify(ids.map((id) => notes.examples?.[id] ?? []));
  const saved = snapshot(canvas.mine);
  return (notes = canvas.mine) => {
    if (snapshot(notes) !== saved) throw Error('The saved examples changed. Check the change again.');
  };
}

const hasLine = (output, expected) => output.split(/\r?\n/).some((s) => s.trim() === expected);
async function run(canvas, p, example, snapshot, signal) {
  signal?.throwIfAborted();
  let libraries;
  try { libraries = await offlineLibraries(canvas, p); }
  catch (e) { return fail(e.message); }
  signal?.throwIfAborted();
  const frame = new ExampleFrame(canvas, p, example, snapshot, libraries), stop = () => frame.close();
  let timeout;
  try {
    frame.go(); frame.el.classList.add('trying'); canvas.stage.append(frame.el); canvas.lay(p, frame);
    signal?.addEventListener('abort', stop, { once: true });
    signal?.throwIfAborted();
    const drawn = await Promise.race([frame.shown, new Promise((ok) => { timeout = setTimeout(ok, 6500, null); })]);
    if (!drawn) return fail(frame.problems[0]?.text ?? 'Could not render the example.');
    const { input, button, clear } = example;
    if (example.connection && button) {
      // Check the very same writer instance before pressing, not a second
      // run that could initialize differently. Its port delivers writes first.
      if (!await frame.request('example', 4000)) return fail('No result before the time limit.');
      if (frame.writes.size || frame.actions.size) return fail('The source writes on startup.');
    }
    const result = await frame.request('example', 4000, { input, button, clear });
    if (!result) return fail('No result before the time limit.');
    const { output, problem } = result, writes = [...frame.writes], actions = [...frame.actions];
    const error = problem || frame.problems[0]?.text || (example.url && !frame.actions.has('Recorded GET') && 'It did not ask for the page.') ||
      (example.expected && !(example.exact ? hasLine(output, example.expected) : output.includes(example.expected)) && 'Expected output missing.') ||
      (example.count != null && writes.length !== example.count && `Expected ${example.count} record writes.`);
    return { ok: !error, problem: error || '', output, writes, actions };
  } finally { clearTimeout(timeout); signal?.removeEventListener('abort', stop); stop(); }
}

// Freeze one view for both runs. No internal notes, chat, drafts or file bytes.
function records(canvas) {
  const snapshot = new Map();
  for (const kind of canvas.state.kinds().keys()) if (kind && !kind.startsWith('_')) snapshot.set(kind, structuredClone(canvas.rows(kind)));
  return snapshot;
}

/** Observe one action on a local copy. No rule is saved by trying it. */
export function observe(canvas, piece, example, signal) {
  return run(canvas, piece, example, records(canvas), signal);
}

/** A file gets no canvas records unless the reviewer names one. */
export function previewTool(canvas, piece, rows, signal, example = {}) {
  const sample = new Map();
  for (const row of rows) {
    const kind = kindOf(row.id);
    if (!sample.has(kind)) sample.set(kind, []);
    sample.get(kind).push(row);
  }
  return run(canvas, piece, example, sample, signal);
}

/** One local rehearsal. Only ordinary field additions and updates are modeled;
 * never forward a replay message to the real canvas or a running reader. */
export async function connection(canvas, source, reader, button, expected, signal) {
  const snapshot = records(canvas);
  const read = async () => {
    const r = await run(canvas, reader, { connection: true }, snapshot, signal);
    if (!r.ok) throw Error(r.problem);
    if (r.writes.length || r.actions.length) throw Error('The reader writes on startup.');
    return r.output;
  };
  const before = await read();
  if (hasLine(before, expected)) throw Error('That line was already there before the action.');
  const action = await run(canvas, source, { connection: true, button }, snapshot, signal);
  if (!action.ok) throw Error(action.problem);
  if (!action.writes.length) throw Error('The button wrote no records.');
  if (action.actions.length) throw Error('Only ordinary record writes can be checked.');
  const byKind = new Map();
  for (const [id, fields] of action.writes) {
    const kind = kindOf(id);
    if (kind === 'file' || kind.startsWith('_') || Object.keys(fields).some((k) => k.startsWith('$') || k === 'id'))
      throw Error('Files, metadata and removals cannot be checked.');
    if (!byKind.has(kind)) byKind.set(kind, new Map(snapshot.get(kind)?.map((r) => [r.id, r])));
    const rows = byKind.get(kind), row = rows.get(id) ?? Object.assign(Object.create(null), { id });
    for (const [key, value] of Object.entries(fields)) {
      if (value === null) delete row[key];
      else Object.defineProperty(row, key, { value, writable: true, enumerable: true, configurable: true });
    }
    rows.set(id, row);
  }
  for (const [kind, rows] of byKind) snapshot.set(kind, [...rows.values()]);
  const after = await read();
  return { ok: hasLine(after, expected), before, after, action };
}

export async function compareExamples(canvas, p, code, examples, signal, dependencies) {
  const snapshot = records(canvas), results = [];
  for (const example of examples) {
    const before = await run(canvas, p, example, snapshot, signal);
    const after = code === p.code && !dependencies ? before : await run(canvas, { ...p, code, ...dependencies }, example, snapshot, signal);
    signal?.throwIfAborted(); results.push({ example, before, after });
  }
  return results;
}

export function describe(result) {
  const { ok, problem, output, writes, actions } = result;
  const kinds = [...new Set(writes.map(([id]) => kindOf(id)))];
  return [ok ? 'Works' : problem, `${writes.length} ${writes.length === 1 ? 'record' : 'records'} written${kinds.length ? ` (${kinds.join(', ')})` : ''}`, ...actions, output.slice(0, 1200), writes.length ? JSON.stringify(writes.slice(0, 5)).slice(0, 1200) : ''].filter(Boolean).join('\n');
}
