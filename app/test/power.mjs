// A machine going to rest, or closing just as it is asked to start.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { start } from '../dist/home.mjs'; import { check, done } from './check.mjs'; import { sleep } from './crowd.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'power-')), home = await start({ dir, models: false, local: true, port: 0, quiet: true }), { power } = home;
try {
  await check('idle tells everyone who was waiting, and the engine can work again', async () => {
    power.line = Promise.resolve({ say() {} }); const e = await power.engine({});
    try { const p = e.run([[0, 1]]); e.idle(); await assert.rejects(Promise.race([p, sleep(20)]), /stopped/); const next = e.run([[1, 2]]); power.all.get(power.n).hear({ b: 2, got: [[1, 2]] }); assert.deepEqual((await next).got, [[1, 2]]); } finally { e.stop(); power.line = null; }
  });
  await check('a new engine arriving as the last stops keeps the browser awake', async () => {
    let ended = false; power.rest = 10; power.now = { end() { ended = true; } }; power.line = Promise.resolve({ say() {} });
    const e = await power.engine({}), next = power.engine({}); e.stop(); const other = await next; await sleep(30); other.stop(); power.now = power.line = null; assert(!ended);
  });
  await check('a failed first send leaves no engine behind', async () => {
    power.line = Promise.resolve({ say() { throw Error('not sent'); } }); await assert.rejects(power.engine({}), /not sent/); power.line = null; assert.equal(power.all.size, 0);
  });
  await check('closing during the first clean up starts no browser afterwards', async () => {
    power.found = [process.execPath]; const opening = power.open().catch(() => {}); await power.close(); await opening; await power.swept; assert.equal(power.found.length, 1); assert(!fs.existsSync(power.dir));
  });
  await check('a browser that starts while the last one is still going away keeps its files', async () => {
    const two = path.join(dir, 'two'), p = new power.constructor({ dir: two }); if (!p.there) return 'no browser that may be used here'; const first = await p.open(), sweep = p.sweep.bind(p); p.sweep = async (...x) => { await sleep(500); return sweep(...x); }; // its last parts are still writing
    first.end(); await p.open(); await p.swept; assert.equal(fs.readdirSync(two).length, 1); await p.close(); assert(!fs.existsSync(two), 'and nothing is left behind');
  });
} finally { await home.close(); fs.rmSync(dir, { recursive: true, force: true }); }
done();
