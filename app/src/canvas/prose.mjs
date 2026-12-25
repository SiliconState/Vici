// Words that somebody, or a model, has written, as they are shown: addresses can be pressed, and the few marks that models like to write with stand for what they mean.
import { el } from './canvas.mjs';

/** An address in what somebody wrote can be pressed. It is shown as it is, so that everyone sees where it leads. What ends the sentence is no part of it, nor is a bracket that was opened before it. */
export const linked = (s) => s.split(/(https?:\/\/[^\s<>"'`“”‘’]+)/).flatMap((x, n) => {
  if (!(n % 2)) return x ? [x] : []; let end = x.length; for (; end > 8; end--) { const c = x[end - 1], open = { ')': '(', ']': '[' }[c]; if (open ? x.slice(0, end).split(c).length <= x.slice(0, end).split(open).length : !/[.,;:!?*…}]/.test(c)) break; }
  return [end > 8 ? el('a', { href: x.slice(0, end), target: '_blank', rel: 'noopener noreferrer', textContent: x.slice(0, end) }) : x.slice(0, end), ...(end < x.length ? [x.slice(end)] : [])];
});
/** The few marks that models like to write with, as what they stand for. Everything else stays the words it is. */
const inline = (s) => s.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).flatMap((x, n) => (n % 2 ? [x[0] === '*' ? el('b', {}, linked(x.slice(2, -2))) : el('code', { textContent: x.slice(1, -1) })] : linked(x)));
export function written(text) {
  const out = []; let list = null;
  for (const line of text.split('\n')) {
    const [, mark, rest] = /^\s*([-*•]|\d{1,3}[.)])\s+(.*)$/.exec(line) ?? []; if (!mark) { list = null; if (line.trim()) out.push(el('p', { dir: 'auto' }, inline(line.replace(/^\s*#{1,5}\s+/, '')))); continue; }
    const tag = /\d/.test(mark) ? 'OL' : 'UL'; if (list?.tagName !== tag) out.push((list = el(tag, tag === 'OL' ? { start: parseInt(mark, 10) } : {}))); list.append(el('li', { dir: 'auto' }, inline(rest)));
  }
  return out;
}
