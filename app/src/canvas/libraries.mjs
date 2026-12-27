// Libraries a piece names in its HTML. A sealed page cannot load anything, so the host puts them in.
import { parse } from '../core/near.mjs';
export const LIBRARIES = new Set(['cdn.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com']);
const TAG = /<script\b([^>]*?)\bsrc\s*=\s*(["'])(https?:\/\/[^"']+)\2([^>]*)>\s*<\/script\s*>|<link\b([^>]*?)\bhref\s*=\s*(["'])(https?:\/\/[^"']+)\6([^>]*)>/gi;
export function findLibraries(code) {
  const out = [], seen = new Set();
  for (const m of code.matchAll(TAG)) { const url = m[3] ?? m[7], rest = m[3] ? m[1] + m[4] : m[5] + m[8], kind = m[3] ? (/type\s*=\s*["']?module/i.test(rest) ? 'module' : 'script') : /stylesheet/i.test(rest) ? 'style' : 'hint'; if (kind !== 'hint' && !seen.has(kind + url)) { seen.add(kind + url); out.push({ url, kind }); } }
  return out;
}
/** Unlike a running tool, a replay or Blueprint may never fill a missing
 * dependency from the network, an unrelated tool, or a more recent version. */
export async function offlineLibraries(canvas, piece) {
  const copies = new Map();
  for (const { url, kind } of findLibraries(piece.code)) {
    if (kind === 'module') throw Error('Use a classic script, not a module.');
    const address = parse(url);
    if (!address || !LIBRARIES.has(address.hostname)) throw Error(`Unsupported library: ${url}`);
    const hash = piece.libs?.[url], id = '_lib:' + hash;
    const copy = piece.texts?.[id] ?? canvas.state.get(id) ?? (piece.mine && canvas.mine.lens[piece.id]?.texts?.[id]);
    if (!copy || typeof hash !== 'string' || !await canvas.genuine({ id, text: copy.text }))
      throw Error(`Missing a saved copy of ${url}. Save the tool with its libraries first.`);
    copies.set(url, copy.text);
  }
  return copies;
}
/** The code with each library in place of its tag, and a way back from a line of it to the line the author wrote. */
export function putIn(code, text) {
  const added = []; let out = '', at = 0, lines = 0; const count = (s) => s.split('\n').length - 1;
  for (const m of code.matchAll(TAG)) {
    const script = m[3], t = text.get(script ?? m[7]); let now = m[0];
    if (script && /type\s*=\s*["']?module/i.test(m[1] + m[4])) now = '';
    else if (t !== undefined && script) now = `<script>${t.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}\n</script>`;
    else if (!script) now = t ? `<style>${t.replace(/<\/style/gi, '<\\/style')}</style>` : '';
    const before = code.slice(at, m.index); lines += count(before); out += before + now; at = m.index + m[0].length;
    const more = count(now) - count(m[0]); if (more) added.push({ from: lines, more }); lines += count(m[0]);
  }
  return { code: out + code.slice(at), back: (n) => { let line = n; for (const a of [...added]) if (line > a.from + 1) line = Math.max(a.from + 1, line - a.more); return line; } };
}
