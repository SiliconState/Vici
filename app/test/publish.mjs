// What must not go out with a release or onto the web is found before it does, also inside of what is packed.
import assert from 'node:assert/strict'; import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { check, done } from './check.mjs'; import { personal } from '../desktop/personal.mjs'; import { unzip, zip } from '../desktop/zip.mjs'; import { SOURCE } from '../src/name.mjs';
const who = [['user name', 'anab'], ['home folder', '/home/anab'], ['computer', 'anas-laptop'], ['git name', 'Ana Beispiel'], ['git address', 'ana@example.org']], text = (s) => Buffer.from(s), bare = (s) => Buffer.concat([Buffer.from([0, 1, 2, 0]), Buffer.from(s, 'latin1')]), look = (b, more) => personal(b, { who, ...more });
await check('whoever builds it is found in text by every name, whole words only', () => {
  assert.deepEqual(look(text('built in /home/anab/x on anas-laptop by Ana Beispiel <ana@example.org>')), ['user name', 'home folder', 'computer', 'git name', 'git address']); assert.deepEqual(look(text('banabas, cranab, Anabel')), []); assert.deepEqual(look(text(`see ${SOURCE}`)), []);
});
await check('in a program only what cannot be there by chance', () => { assert.deepEqual(look(bare('xx anab yy /home/anab/fold/app zz')), ['home folder']); assert.deepEqual(look(bare('anab')), []); assert.deepEqual(look(bare('\u00ffana@example.org\u00fe')), ['git address']); });
await check('keys are found, and somebody’s address; not those of the authors of what we ship', () => {
  const key = `sk-${'a1'.repeat(14)}`, pem = `-----BEGIN PRIVATE KEY-----\n${'MIIE'.repeat(8)}`; assert.deepEqual(look(text(`const k = "${key}"`)), ['a key']); assert.deepEqual(look(bare(pem)), ['a private key']); assert.deepEqual(look(text('/-----BEGIN PRIVATE KEY-----/')), [], 'a program may know how they begin'); assert.deepEqual(look(text('bo@gmail.com')), ['somebody’s address']); assert.deepEqual(look(text('bo@gmail.com'), { others: true }), []);
});
await check('a zip gives back what was put in it, and says when it is not whole', () => {
  const files = [['a/b.txt', text('hello'), 0o644], ['a/ä', bare('/home/anab'), 0o755]], z = zip(files), back = unzip(z); assert.deepEqual([...back.keys()], ['a/b.txt', 'a/ä']); assert.deepEqual(back.get('a/ä').data, files[1][1]); assert.equal(back.get('a/ä').mode & 0o777, 0o755); assert.deepEqual([...back].flatMap(([f, { data }]) => look(data).map((w) => `${f}: ${w}`)), ['a/ä: home folder']); assert.deepEqual(look(z), [], 'which nobody sees from outside');
  const bad = Buffer.from(z); bad[40] ^= 255; assert.throws(() => unzip(bad)); assert.throws(() => unzip(z.subarray(0, -3)), /not whole/);
});
await check('both scripts look before they do anything', () => { for (const f of ['publish.mjs', 'release.mjs']) { const t = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), at = t.indexOf('personal(fs') + 1 || t.indexOf('personal(data') + 1; assert(at > 0, f); if (f === 'publish.mjs') assert(at < t.indexOf("'deploy'")); } });
await check('inventory names match the pin and web URLs, even on Windows', async () => {
  const { files } = await import('../inventory.mjs');
  const root = import.meta.dirname + '/..';
  const pin = JSON.parse(fs.readFileSync(root + '/vendor/wasm-spindle.lock.json'));
  assert.deepEqual(files(root + '/vendor/wasm-spindle'), Object.keys(pin.files).sort());
  const web = files(root + '/dist/web').filter((f) => f !== '_headers');
  assert(web.includes('get/index.html'));
  assert.deepEqual(web, Object.keys(JSON.parse(fs.readFileSync(root + '/dist/web-files.json'))).sort());
});
await check('an optional earlier web build keeps its public source archive and lazy imports out of the offline install', () => {
  const at = import.meta.dirname + '/../dist/web/', worker = fs.readFileSync(at + 'offline.js', 'utf8');
  const earlier = process.env.PREVIOUS_WEB;
  if (earlier) {
    const inventory = JSON.parse(fs.readFileSync(earlier + '/web-files.json'));
    for (const [name, hash] of Object.entries(inventory)) {
      if (!/^(?:part-[A-Z0-9]+\.js|vici-source-[a-f0-9]+\.zip)$/.test(name)) continue;
      const bytes = fs.readFileSync(at + name);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, name);
    }
  }
  assert(!worker.includes('vici-source-'));
});
done();
