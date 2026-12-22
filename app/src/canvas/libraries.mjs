// Libraries a piece names in its HTML. A sealed page cannot load anything, so the host puts them in.
const TAG = /<script\b([^>]*?)\bsrc\s*=\s*(["'])(https?:\/\/[^"']+)\2([^>]*)>\s*<\/script\s*>|<link\b([^>]*?)\bhref\s*=\s*(["'])(https?:\/\/[^"']+)\6([^>]*)>/gi;
export function findLibraries(code) {
  const out = [], seen = new Set();
  for (const m of code.matchAll(TAG)) { const url = m[3] ?? m[7], rest = m[3] ? m[1] + m[4] : m[5] + m[8], kind = m[3] ? (/type\s*=\s*["']?module/i.test(rest) ? 'module' : 'script') : /stylesheet/i.test(rest) ? 'style' : 'hint'; if (kind !== 'hint' && !seen.has(url)) { seen.add(url); out.push({ url, kind }); } }
  return out;
}
/** The code with each library in place of its tag, and a way back from a line of it to the line the author wrote. */
export function putIn(code, text) {
  const added = []; let out = '', at = 0, lines = 0; const count = (s) => s.split('\n').length - 1;
  for (const m of code.matchAll(TAG)) {
    const script = m[3], t = text.get(script ?? m[7]); let now = m[0];
    if (t !== undefined && script) now = `<script>${t.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}\n</script>`;
    else if (!script) now = t ? `<style>${t.replace(/<\/style/gi, '<\\/style')}</style>` : '';
    const before = code.slice(at, m.index); lines += count(before); out += before + now; at = m.index + m[0].length;
    const more = count(now) - count(m[0]); if (more) added.push({ from: lines, more }); lines += count(m[0]);
  }
  return { code: out + code.slice(at), back: (n) => { let line = n; for (const a of [...added]) if (line > a.from + 1) line = Math.max(a.from + 1, line - a.more); return line; } };
}
