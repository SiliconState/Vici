// Tools made already, to use as they are or to start from. Each file begins with its name and size.
import board from '../pieces/board.html'; import decide from '../pieces/ready/decide.html'; import timer from '../pieces/ready/timer.html'; import duel from '../pieces/ready/duel.html'; import files from '../pieces/ready/files.html'; import jam from '../pieces/ready/jam.html'; import notes from '../pieces/ready/notes.html'; import studio from '../pieces/ready/studio.html'; import whiteboard from '../pieces/ready/whiteboard.html'; import zoom from '../pieces/ready/zoom.html';
const read = (text) => { const [all, name, w, h] = /^<!-- piece: ([^|]+) \| (\d+)x(\d+) -->\n/.exec(text); return { name, w: +w, h: +h, code: text.slice(all.length) }; };
/** `does`: what it is for, in a few words. `asked`: how the words begin by which somebody may ask for such a thing. `keeps`: the kinds of its records, the one that counts first; one with
 * a colon only counts as the beginning of a longer name. `of`: what one of the first kind is called. */
const ABOUT = {
  Board: { does: 'Cards, from idea to done', asked: ['board', 'kanban', 'task', 'todo', 'to-do', 'to do', 'chore', 'grocery list', 'shopping list', 'plan a trip', 'tâche'], keeps: ['task'], of: 'card' },
  Whiteboard: { does: 'Draw together', asked: ['whiteboard', 'draw', 'sketch', 'paint', 'doodle'], keeps: ['stroke', 'note'], of: 'line' },
  Notes: { does: 'Write together', asked: ['note', 'write', 'minutes', 'diary', 'journal', 'wiki'], keeps: ['page', 'para'], of: 'page' },
  Files: { does: 'Share files and photos', asked: ['file', 'photo', 'upload'] },
  Decide: { does: 'Vote together', asked: ['vot', 'poll', 'decide', 'decision', 'survey', '投票'], keeps: ['opt', 'vote', 'poll:', 'decision'], of: 'option' },
  Timer: { does: 'One clock for everyone', asked: ['timer', 'countdown', 'count down', 'pomodoro', 'stopwatch'], keeps: ['timer:'] },
  Jam: { does: 'Make music together', asked: ['music', 'beat', 'drum', 'song', 'melod'], keeps: ['step', 'jam:'], of: 'note' },
  Duel: { does: 'A quick game for two', asked: ['game', 'play'], keeps: ['duel:'] },
  'Deep zoom': { does: 'Fly into a fractal', asked: ['fractal', 'mandelbrot'], keeps: ['zoomplace', 'zoom:'], of: 'place' },
  Studio: { does: 'Build in 3D', asked: ['3d', 'architect', 'sculpt', 'building'], keeps: ['solid', 'studio:'], of: 'thing' },
};
export const READY = [{ name: 'Board', w: 1020, h: 560, code: board }, ...[whiteboard, notes, files, decide, timer, jam, duel, zoom, studio].map(read)].map((r) => ({ ...r, ...ABOUT[r.name] }));

// --- a second one with records of its own
// A tool names its records in its own code. In a second one that begins empty, each of these names has a number behind it, and so has what the tool calls out to the others. So whoever reads
// the code, a person or a model, sees what belongs to it, and nothing has to be known about it anywhere else.
/** Goes through every such name in the code: what `run` gives for (its number, or '') is put there. The name of a class or a role is none. */
const named = (keeps, code, run, topics = true) => code.replace(new RegExp(`(['"\`])(${keeps.map((k) => (k.endsWith(':') ? `${k.slice(0, -1)}(?=\\d*:)` : `${k}(?=\\d*[:'"\`])`)).join('|')})(\\d*)|(\\b(?:say|hear)\\(['"\`][a-z]+)(\\d*)(?=['"\`])`, 'g'), (all, quote, kind, n, topic, m, at) => (topic ? topic + (topics ? run(m) : m) : /(?:class|className|role)\s*[:=]\s*$/.test(code.slice(Math.max(0, at - 14), at)) ? all : quote + kind + run(n)));
/** The same tool with the number `n` behind each of these names; 1 is the first, which has none. */
export const apart = (r, n, code = r.code) => named(r.keeps, code, () => (n > 1 ? n : ''));
/** Which number the records have that this code works on, if they are of the kind that counts for this tool; else 0. */
export const numberOf = (r, code) => { let is = 0; if (r.keeps) named([r.keeps[0]], code, (n) => { is ||= +n || 1; return n; }, false); return is; };
/** What is here of the same sort: [{ n, names of the tools that work on it, count of records of the kind that counts }]. `gone`: the code of tools that were removed. What only one of those worked on is
 * here as well, even if there is nothing of the kind that counts, such as a whiteboard with notes and not one line. */
export function alike(r, pieces, count, gone = []) {
  if (!r.keeps) return []; const all = new Map(), of = (n) => all.get(n) ?? all.set(n, { n, names: [], count: 0 }).get(n), here = (n, k) => count.get(k.replace(':', '') + (n > 1 ? n : '')) ?? 0;
  for (const p of pieces) { const n = p.dock ? 0 : numberOf(r, p.code); if (n) of(n).names.push(p.name); } for (const code of gone) { const n = numberOf(r, code); if (n && r.keeps.some((k) => here(n, k))) of(n); }
  for (const k of count.keys()) { const [, m] = new RegExp(`^${r.keeps[0].replace(':', '')}(\\d*)$`).exec(k) ?? []; if (m !== undefined) of(+m || 1); } for (const x of all.values()) x.count = here(x.n, r.keeps[0]);
  return [...all.values()].sort((a, b) => a.n - b.n);
}
// Keep the unnumbered first tool and all existing numbered lists. An explicit
// independent list needs its own suffix even when two authors are offline.
function independent() {
  const [hi, lo] = crypto.getRandomValues(new Uint32Array(2));
  return (hi & 0xfffff) * 2 ** 32 + lo + 2; // exact integers, including on older clients
}
export function free(r, pieces, count, separate = false) { for (let n = separate ? independent() : 1; ; n = independent()) if (!r.keeps?.some((k) => { const is = k.replace(':', '') + (n > 1 ? n : ''); return count.has(is) || pieces.some((p) => ['\'', '"', '`'].some((q) => p.code.includes(q + is + q) || p.code.includes(`${q}${is}:`))); })) return n; }
export const FILES = read(files);
