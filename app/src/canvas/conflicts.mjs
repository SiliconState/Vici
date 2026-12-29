import { changes, join } from '../core/lines.mjs';

// A Markdown closing fence must start on a fresh line. Don't count that
// separator as an edit touching a peer's change on the last line.
export function mergeReply(base, reply, current) {
  const mine = !base.endsWith('\n') && reply.endsWith('\n') ? reply.slice(0, -1) : reply;
  return join(base, mine, current);
}

// A fresh model turn after a conflict is not proof it incorporated the new
// version. Reject an unchanged retry or an exact reversal of a changed hunk.
// Do not second-guess the meaning of newly written lines.
export function reverses({ base, rejected }, { was, code }) {
  const clean = (s) => s.replace(/\n$/, '');
  if (clean(was.code) === clean(base) || clean(code) === clean(was.code)) return false;
  if (clean(code) === clean(rejected)) return true;
  const [old, current, retry] = [base, was.code, code].map((s) => clean(s).split('\n'));
  const edits = new Map(changes(current, retry).map(([i, j, a, b]) => [i, { j, a, b }]));
  return changes(old, current).some(([a, b, i, j]) => {
    const e = edits.get(i);
    return e?.j === j && old.slice(a, b).join('\n') === retry.slice(e.a, e.b).join('\n');
  });
}
