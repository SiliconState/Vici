// The two kinds of frame, with a small stand-in for the canvas at the other end of the line.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import { chrome, sleep } from './chrome.mjs'; import { check, done } from './check.mjs';
const c = await chrome({ flags: ['--disable-dev-shm-usage'] });
try {
  const p = await c.open('about:blank');
  await p.run((page) => {
    window.frame = (code = null, body = 'one') => new Promise((ok) => {
      document.body.replaceChildren(); const f = document.createElement('iframe'), line = new MessageChannel(); window.messages = []; window.send = (m) => line.port1.postMessage(m);
      window.addEventListener('message', () => f.contentWindow.postMessage({ piece: true }, '*', [line.port2]), { once: true });
      line.port1.onmessage = ({ data: m }) => { messages.push(m); if (m.hello) { if (code === null) ok(); else send({ become: { code, base: '', theme: {}, records: { note: [{ id: 'note:x', body }] } } }); } if (m.shown) ok(); };
      f.srcdoc = page; document.body.append(f); window.box = f.contentWindow;
    });
    window.batch = async (code, tasks = [[0, 1]]) => { await frame(); send({ engine: { work: { code, cores: 1 } } }); send({ engine: { b: 1, tasks } }); };
  }, fs.readFileSync(new URL('../dist/web/frame.html', import.meta.url), 'utf8'));
  const answer = async () => { for (let i = 0; i < 50; i++) { const m = await p.run(() => messages.find((m) => m.did)?.did); if (m) return m.got; await sleep(20); } throw Error('no answer'); };
  await check('a worker reports even a thrown value with no words for it', async () => {
    await p.run(() => batch('() => { throw Object.create(null); }')); assert((await answer())[0][2]);
  });
  await check('an error with an empty message is not a successful answer', async () => {
    await p.run(() => batch('() => { throw Error(); }')); assert((await answer())[0][2]);
  });
  await check('a worker that cannot start does not lose a batch', async () => {
    await p.run(async () => { await frame(); box.Worker = class { constructor() { throw Error('no room'); } }; send({ engine: { work: { code: 'x => x', cores: 1 } } }); send({ engine: { b: 1, tasks: [[0, 1]] } }); }); assert.match((await answer())[0][2], /no room/);
  });
  await check('a worker can give back nothing, a missing number and an array in one batch', async () => {
    await p.run(() => batch('i => [undefined, null, NaN, new Uint16Array([256])][i]', [[1, 0], [2, 1], [3, 2], [4, 3]])); await answer(); assert(await p.run(() => { const [a, b, c, d] = messages.find((m) => m.did).did.got; return a[1] === undefined && b[1] === null && Number.isNaN(c[1]) && d[1] instanceof Uint16Array && d[1][0] === 256; }));
  });
  await check('the browser’s own base64 and the one written out here take the same texts, give the same, and refuse the same', async () => {
    const [n, wrong, ms] = await p.run((code) => {
      const make = () => new Function(code.replaceAll('export ', '') + ';return { b64, unb64 };')(), own = make(), { fromBase64, prototype: { toBase64 } } = Uint8Array; delete Uint8Array.fromBase64; delete Uint8Array.prototype.toBase64; const plain = make(); Object.defineProperty(Uint8Array, 'fromBase64', { value: fromBase64, configurable: true, writable: true }); Object.defineProperty(Uint8Array.prototype, 'toBase64', { value: toBase64, configurable: true, writable: true });
      const wrong = [], signs = 'AQgw9z+/-_= \\n\\t!é', of = (f, x) => { try { const r = f(x); return typeof r === 'string' ? r : [...r].join(); } catch { return 'refused'; } }, any = (k) => Math.floor(Math.random() * k); let n = 0;
      for (let i = 0; i < 60000; i++) { const x = Array.from({ length: any(10) }, () => (any(8) ? 'ABCDwxyz0189-_'[any(14)] : signs[any(signs.length)])).join(''), a = of(own.unb64, x), b = of(plain.unb64, x); if (a !== 'refused') n++; if (a !== b) wrong.push([x, a, b]); }
      for (let i = 0; i < 300; i++) { const x = crypto.getRandomValues(new Uint8Array(i)); if (own.b64(x) !== plain.b64(x) || of(own.unb64, own.b64(x)) !== [...x].join()) wrong.push(i); const part = new Uint8Array(x.buffer, i >> 1); if (own.b64(part) !== plain.b64(part)) wrong.push('part ' + i); }
      const big = new Uint8Array(12_000_000).fill(7), t = performance.now(); own.unb64(own.b64(big)); return [n, wrong.slice(0, 5), Math.round(performance.now() - t)];
    }, fs.readFileSync(new URL('../src/core/bytes.mjs', import.meta.url), 'utf8')); assert.deepEqual(wrong, []); assert(n > 10_000, `${n} were taken`); return `12 MB there and back in ${ms} ms`;
  });
  const said = '<textarea data-text="note:x.body"></textarea>', plain = `<textarea>one</textarea><script>const t = document.querySelector('textarea'); t.oninput = () => space.set('note:x', { body: t.value });</script>`;
  const type = (code, text) => p.run(async (code, text) => {
    await frame(code); window.t = box.document.querySelector('textarea'); t.focus(); window.put = (x) => { t.dispatchEvent(new box.Event('beforeinput', { bubbles: true })); t.value = x; t.dispatchEvent(new box.Event('input', { bubbles: true })); }; put(text);
  }, code, text);
  const writes = () => p.run(() => messages.filter((m) => m.do === 'type').map((m) => m.args.slice(2, 4)));
  await check('a save that waited a moment still writes the first note, not the one now on screen', async () => {
    await type(plain, 'one!'); await p.run(() => { t.value = 'two'; }); await sleep(80); assert.deepEqual(await writes(), [['one!', 'one']]);
  });
  await check('undoing the last letter before a save returns and moving on still takes it back', async () => {
    await type(said, 'one!'); await sleep(80); await p.run(() => { put('one'); t.dataset.text = 'note:y.body'; }); await sleep(60); assert.deepEqual(await writes(), [['one!', 'one'], ['one', 'one!']]);
  });
  await check('removing a record clears its own box', async () => {
    await p.run((s) => frame(s), said); await p.run(() => send({ records: [['note:x', null]] })); await sleep(60); assert.equal(await p.run(() => box.document.querySelector('textarea').value), '');
  });
  await check('a late reply to the first note never saves the second note over it', async () => {
    await type(plain, 'one!'); await sleep(80); await p.run(() => { t.value = 'two'; send({ answer: messages.find((m) => m.do === 'type').id, value: { text: 'one!', wait: 300 } }); }); await sleep(400); assert.deepEqual(await writes(), [['one!', 'one']]);
  });
  await check('a refused edit puts back what is really on the canvas', async () => {
    await type(said, 'one!'); await sleep(80); await p.run(() => { send({ records: [['note:x', { id: 'note:x', body: 'theirs' }]] }); send({ answer: messages.find((m) => m.do === 'type').id, error: 'not saved' }); }); await sleep(60); assert.deepEqual(await p.run(() => [t.value, box.space.get('note:x').body]), ['theirs', 'theirs']);
  });
  await check('a removed box leaves no cursor behind', async () => {
    await p.run((s) => frame(s), said); await p.run(() => send({ marks: ['note:x', 'body', [{ name: 'Bo', color: 'red', to: 1 }]] })); await sleep(60); const count = () => p.run(() => box.document.querySelectorAll('[data-of]').length); assert.equal(await count(), 1); await p.run(() => box.document.querySelector('textarea').remove()); await sleep(60); assert.equal(await count(), 0);
  });
  await check('a redraw keeps a backwards selection backwards', async () => {
    await p.run(() => frame(`<textarea>one</textarea><script>space.watch('note', () => { const t = document.querySelector('textarea'); t.replaceWith(t.cloneNode(true)); });</script>`)); await p.run(() => { const t = box.document.querySelector('textarea'); box.frameElement.focus(); t.focus(); t.setSelectionRange(0, 2, 'backward'); send({ records: [['note:x', { id: 'note:x', body: 'one' }]] }); }); await sleep(60); assert.equal(await p.run(() => box.document.querySelector('textarea').selectionDirection), 'backward');
  });
} finally { await c.kill(); }
done();
