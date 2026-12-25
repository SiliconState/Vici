// Most models may only write so much in one answer, and a game or a drawing program is easily longer than that. Then the model is asked to go on where it stopped, as often
// as it takes, and the parts are put together as if they had come at once. Models do not keep to the letter there: they say a line again, or open the block again.
const PARTS = 24, LEAST = 40, LINE = 2000, TAIL = 4000, FENCE = /^[ \t]*`{3}/;
const goOn = (text, code) => `Your answer is not finished, because one answer may only be so long. Go on exactly where it ends. These are its last words:\n${text.slice(-300)}\n\nWrite only what comes after them. Repeat nothing and explain nothing${code ? ', and do not open the code block again: you are still inside it' : ''}.`;
const BRIEFLY = '\n\nYour last try was used up by thinking, and nothing of the answer arrived. Think only briefly this time, and begin to write soon.';
/** The block that a text ends in the middle of: where it begins, and the line that opens it. */
function open(text) { let b = null; for (const m of text.matchAll(/^[ \t]*`{3,}[^\n]*$/gm)) b = b ? null : { at: m.index, line: m[0] }; return b; }
/** Rows of a picture or a table are often alike and meant to be, and so are boxes with nothing in them, as the tiles of a game. Whatever has a name of its own is there once. */
const ROW = /^(?:["'`[{(]|[-+.#\d])[^;]*$|^(?:<(?!script)([\w-]+)(?![^>]*\sid=)[^>]*(?:\/>|>[^<]{0,3}<\/\1>)\s*)+$|^<(?:br|hr|img|input|col|wbr)\b(?![^>]*\sid=)[^>]*>$/;
/** Whether this stands there twice because it was said once more. Of such rows, several different ones have to come again. */
const repeated = (same, end) => { const lines = [...new Set(same.split('\n').map((l) => l.trim()).filter((l) => l.length >= 12))], code = lines.filter((l) => !ROW.test(l)); return lines.length - code.length >= 3 || code.some((l) => end.indexOf(l) === end.lastIndexOf(l)); };

/** Where the next part begins to say something. Inside a block, a line that names a language opens it once more. One that names none may do that as well, or close it: then it
 * depends on how many follow. `more`: the part is not the last one. */
function begin(block, part, more) {
  const all = block ? [...part.matchAll(/^[ \t]*`{3,}[ \t]*([^\n]*)$/gm)] : [], [a, then] = all; if (!a) return 0; const words = part.slice(0, a.index).trim();
  return (a[1].trim() ? words.length < 400 && !/[<>{};=]/.test(words) : !words && !then?.[1].trim() && (all.length % 2 === 0) !== more) ? a.index + a[0].length + 1 : 0;
}
/** How it goes behind what is there: how much of that stays, and from where on the part is new. */
function seam(text, block, part, more) {
  const from = begin(block, part, more), next = part.slice(from), gap = next.length - next.trimStart().length, head = block ? block.at + block.line.length + 1 : 0, first = text.slice(head).trimStart();
  if (block && first.length > 200 && next.slice(gap, gap + 120) === first.slice(0, 120)) return [head, from + gap]; // it wrote all of it again
  const end = text.slice(-TAIL); for (const skip of [0, gap]) { const p = next.slice(skip); for (let n = Math.min(p.length, end.length); n >= 12; n--) if (end.endsWith(p.slice(0, n))) { if (repeated(p.slice(0, n), end)) return [text.length, from + skip + n]; break; } }
  return [text.length, from];
}
/** Puts the next part behind what is there. */
export function joined(text, part, more = false) { const [keep, skip] = seam(text, open(text), part, more); return text.slice(0, keep) + part.slice(skip); }

/** Passes on what comes, as it comes. Only in code the last line waits until it is finished, because an answer that stops in the middle of one writes all of it once more. */
function flow(out) {
  let line = '', said = 0, code = false; const say = () => { if (line.length > said) out(line.slice(said)); if (line.length > LINE) line = line.slice(0, LINE); said = line.length; };
  return { say, drop() { line = ''; said = 0; }, add(text) { for (const t of text.match(/[^\n]*\n|[^\n]+/g) ?? []) { line += t; if (t.endsWith('\n')) { say(); if (FENCE.test(line)) code = !code; line = ''; said = 0; } else if (line.length >= LINE || !(code || /^[ \t]*(`{1,2}$|`{3})/.test(line))) say(); } } };
}

/** What a program says when nobody answers at an address, or the line breaks: Chrome, Firefox, Safari and Node, each in its own words. None of them mean anything to a person. */
const GONE = /^(failed to fetch|networkerror when|load failed|network error|the network connection was lost|fetch failed|terminated)/i;
/** The same in words that help. `at` is where it was asked. `why`: there is something they can do about it. */
const missed = (e, model, at, began) => (e?.name === 'AbortError' || !GONE.test(e?.message ?? '') ? e : Object.assign(Error(began ? `${model} was cut off in the middle of its answer.` : `${model} cannot be reached.${at ? ` Nothing answers at ${at}.` : ''}`), { why: 'away' }));

/** `once` asks a model one time and gives { text, more }: `more` when it had not finished. What comes back asks as often as it takes, and gives { text }. What it tells on the
 * way, put together, is that text. */
export function whole(model, once, at = null) {
  return async (q) => {
    let text = '', told = 0, brief = false; const out = flow((t) => q.onText?.(t)); // told: how far it has been passed on
    for (let n = 1; ; n++) {
      if (n > 1) await q.beforeSend?.();
      const block = open(text); let part = '', grown = 0, fits = !text; const tell = (t) => { grown += t.length; if (grown > told) { out.add(t.slice(told - grown)); told = grown; } };
      // Of a later part, nothing is passed on before it is clear how it fits: as long as it is short, or says only what was there already.
      const hear = (t) => { if (fits) return tell(t); part += t; const rest = part.slice(begin(block, part, true)).trimStart(); if (rest.length < 300 || text.slice(-TAIL).includes(rest)) return; const [keep, skip] = seam(text, block, part, true); fits = true; grown = keep; tell(part.slice(skip)); };
      const messages = text ? [...q.messages, { role: 'assistant', content: text }, { role: 'user', content: goOn(text, block) }] : brief ? q.messages.with(-1, { ...q.messages.at(-1), content: q.messages.at(-1).content + BRIEFLY }) : q.messages;
      const got = await once({ ...q, messages, onText: hear }).catch((e) => { throw missed(e, model, at, text || part || grown); }), now = text ? joined(text, got.text, got.more) : got.text; if (now.length > told) out.add(now.slice(told)); told = now.length; if (!got.more) { out.say(); return { text: now }; }
      if (!now.trim()) { if (brief) throw Error(`${model} used up all that it may write before it said anything. Ask for something smaller, or choose another model.`); brief = true; told = 0; out.drop(); continue; }
      if (now.length - text.length < LEAST || n >= PARTS) throw Error(`${model} reached the most it may write, and its answer is still not whole. Ask for something smaller, or choose another model.`);
      // In code it goes on with a whole line, which is easier than in the middle of a word. But a line may be longer than all that a model writes at once: then it has to go on in it.
      const last = now.lastIndexOf('\n') + 1; if (open(now) && now.length - last < LINE && last - text.length >= LEAST) { text = now.slice(0, last); told = last; out.drop(); } else text = now;
    }
  };
}
