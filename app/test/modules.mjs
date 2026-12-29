// Static imports and re-exports among sibling canvas modules, not runtime loads.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import * as host from '../src/canvas/canvas.mjs';
import { el, marksAll, toClipboard } from '../src/canvas/dom.mjs';
import { listed } from '../src/canvas/listed.mjs';
import { check, done } from './check.mjs';

await check('canvas modules have no static import cycles', () => {
  const dir = new URL('../src/canvas/', import.meta.url);
  const files = fs.readdirSync(dir).filter((name) => name.endsWith('.mjs'));
  const graph = new Map(files.map((name) => {
    const source = ts.createSourceFile(name, fs.readFileSync(new URL(name, dir), 'utf8'), ts.ScriptTarget.Latest);
    const dependencies = source.statements.flatMap((s) => {
      const path = s.moduleSpecifier?.text;
      if (!path?.startsWith('.')) return [];
      const url = new URL(path, dir);
      return new URL('.', url).href === dir.href && url.pathname.endsWith('.mjs') ? [url.href.slice(dir.href.length)] : [];
    });
    return [name, dependencies];
  }));
  const stack = [], visited = new Set();
  function visit(name) {
    if (visited.has(name)) return;
    if (stack.includes(name)) assert.fail([...stack.slice(stack.indexOf(name)), name].join(' -> '));
    stack.push(name);
    for (const next of graph.get(name)) visit(next);
    stack.pop(); visited.add(name);
  }
  for (const name of files) visit(name);
  return `${graph.size} modules, ${files.filter((name) => graph.get(name).includes('canvas.mjs')).length} import the host`;
});
await check('the original host exports are the same helpers', () => {
  for (const [name, helper] of Object.entries({ el, listed, marksAll, toClipboard })) assert.equal(host[name], helper);
});
await check('names keep their first order and count only distinct extras', () => {
  assert.equal(listed([]), ''); assert.equal(listed(['A', 'A']), 'A');
  assert.equal(listed(['B', 'A', 'B', 'C']), 'B, A and C');
  assert.equal(listed(['B', 'A', 'B', 'C', 'D']), 'B, A and 2 more');
});
await check('elements accept lists and conditional children without dropping zero or empty strings', () => {
  const children = [];
  globalThis.document = { createElement: (tag) => ({ tag, append: (node) => children.push(node) }) };
  try {
    const child = el('span'), e = el('p', { title: 'Hello' }, null, [false, child, 0], undefined, '');
    assert.equal(e.tag, 'p'); assert.equal(e.title, 'Hello'); assert.deepEqual(children, [child, 0, '']);
  } finally { delete globalThis.document; }
});
done();
