// Saved checks never use a live Frame's message dispatcher. The host below has no
// canvas, model, library loader, jobs, shared store or access to the person's notes.
import { Frame, readsSite } from './frame.mjs';
import { guardPage } from './loops.mjs';
import { findLibraries } from './libraries.mjs';

const kindOf = (id) => id.split(':')[0];
const fail = (problem) => ({ ok: false, problem, output: '', writes: [], actions: [] });

class ExampleFrame extends Frame {
  constructor(canvas, piece, example, snapshot) {
    const host = {
      frameUrl: canvas.frameUrl, boxed: canvas.boxed, large: {}, narrow: canvas.narrow,
      state: { kinds: () => snapshot }, rows: (kind) => snapshot.get(kind) ?? [], hidden: () => false,
      meFor: () => ({ id: 'example', name: 'Example', role: 'member' }), keptFor: () => ({}),
      theme: canvas.theme, dressed: async () => ({ code: guardPage(piece.code), problems: [] }),
      trouble() {}, starting() {},
    };
    super(host, piece, { trial: true, later: true });
    // No forms, downloads, popups or same-origin storage, even in the web build.
    this.el.setAttribute('sandbox', 'allow-scripts');
    this.example = example; this.writes = new Map(); this.actions = new Set(); this.files = new Map();
    this.invalid = (fields) => canvas.wrongWrite(fields);
    this.go();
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
      case 'feed': return this.post({ feed: [a, a === 'work' ? { ready: false, list: [] } : []] });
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

async function run(canvas, p, example, snapshot, signal) {
  if (findLibraries(p.code).length) return fail('External libraries are disabled in examples.');
  const frame = new ExampleFrame(canvas, p, example, snapshot), stop = () => frame.close();
  frame.el.classList.add('trying'); canvas.stage.append(frame.el); canvas.lay(p, frame);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    signal?.throwIfAborted();
    const drawn = await Promise.race([frame.shown, new Promise((ok) => setTimeout(ok, 6500, null))]);
    if (!drawn) return fail(frame.problems[0]?.text ?? 'Could not render the example.');
    const { input, button } = example;
    const result = await frame.request('example', 4000, { input, button });
    if (!result) return fail('No result before the time limit.');
    const { output, problem } = result, writes = [...frame.writes], actions = [...frame.actions];
    const error = problem || frame.problems[0]?.text || (example.url && !frame.actions.has('Recorded GET') && 'It did not ask for the page.') ||
      (!output.includes(example.expected) && 'Expected output missing.') ||
      (example.count != null && writes.length !== example.count && `Expected ${example.count} record writes.`);
    return { ok: !error, problem: error || '', output, writes, actions };
  } finally { signal?.removeEventListener('abort', stop); stop(); }
}

export async function compareExamples(canvas, p, code, examples, signal) {
  // Freeze one view for both versions. Only explicit tool records, never internal
  // notes, chat, private drafts or file bytes. postMessage clones it on each run.
  const snapshot = new Map();
  for (const kind of canvas.state.kinds().keys()) if (kind && !kind.startsWith('_')) snapshot.set(kind, structuredClone(canvas.rows(kind)));
  const results = [];
  for (const example of examples) {
    const before = await run(canvas, p, example, snapshot, signal);
    const after = code === p.code ? before : await run(canvas, { ...p, code }, example, snapshot, signal);
    signal?.throwIfAborted(); results.push({ example, before, after });
  }
  return results;
}

export function describe(result) {
  const { ok, problem, output, writes, actions } = result;
  const kinds = [...new Set(writes.map(([id]) => kindOf(id)))];
  return [ok ? 'Works' : problem, `${writes.length} ${writes.length === 1 ? 'record' : 'records'} written${kinds.length ? ` (${kinds.join(', ')})` : ''}`, ...actions, output.slice(0, 1200), writes.length ? JSON.stringify(writes.slice(0, 5)).slice(0, 1200) : ''].filter(Boolean).join('\n');
}
