// Most models may only write so much in one answer, and a game or a drawing program is easily longer than that. Then the model is asked to go on where it stopped, as often
// as it takes, and the parts are put together as if they had come at once. Models do not keep to the letter there: they say a line again, or open the block again.
const PARTS = 24, LEAST = 40, LINE = 2000, TAIL = 4000;
const goOn = (text, code) => `Your answer is not finished, because one answer may only be so long. Go on exactly where it ends. These are its last words:\n${text.slice(-300)}\n\nWrite only what comes after them. Repeat nothing and explain nothing${code ? ', and do not open the code block again: you are still inside it' : ''}.`;
const BRIEFLY = '\n\nYour last try was used up by thinking, and nothing of the answer arrived. Think only briefly this time, and begin to write soon.';
/** The block that a text ends in the middle of: where it begins, and the line that opens it. */
function open(text) { let b = null; for (const m of text.matchAll(/^[ \t]*`{3,}[^\n]*$/gm)) b = b ? null : { at: m.index, line: m[0] }; return b; }
/** Whether this stands there twice because it was said once more. Rows of a picture or a table are often alike and meant to be: of those, several different ones have to come again. */
const ROW = /^(["'`[{(]|[-+.#\d])[^;]*$/, repeated = (same, end) => { const lines = [...new Set(same.split('\n').map((l) => l.trim()).filter((l) => l.length >= 12))], code = lines.filter((l) => !ROW.test(l)); return lines.length - code.length >= 3 || code.some((l) => end.indexOf(l) === end.lastIndexOf(l)); };

/** Puts the next part behind what is there. `more`: the part is not the last one. */
export function joined(text, part, more = false) {
  const b = open(text); let next = part;
  if (b) {
    // Inside a block, a line that names a language opens it once more. One that names none may do that as well, or close it: then it depends on how many follow.
    const all = [...part.matchAll(/^[ \t]*`{3,}[ \t]*([^\n]*)$/gm)], [a, then] = all, words = a ? part.slice(0, a.index).trim() : ''; if (a && (a[1].trim() ? words.length < 400 && !/[<>{};=]/.test(words) : !words && !then?.[1].trim() && (all.length % 2 === 0) !== more)) next = part.slice(a.index + a[0].length + 1);
    const first = text.slice(b.at + b.line.length + 1).trimStart(), anew = next.trimStart(); if (first.length > 200 && anew.slice(0, 120) === first.slice(0, 120)) return `${text.slice(0, b.at)}${b.line}\n${anew}`; // it wrote all of it again
  }
  const end = text.slice(-TAIL); for (const p of [next, next.trimStart()]) for (let n = Math.min(p.length, end.length); n >= 12; n--) if (end.endsWith(p.slice(0, n))) { if (repeated(p.slice(0, n), end)) return text + p.slice(n); break; }
  return text + next;
}

/** `once` asks a model one time and gives { text, more }: `more` when it had not finished. What comes back asks as often as it takes, and gives { text }. */
export function whole(model, once) {
  return async (q) => {
    let text = '', brief = false;
    for (let n = 1; ; n++) {
      let part = '', fits = !text; const hear = (t) => { if (fits) return q.onText?.(t); part += t; if (part.length < 300) return; fits = true; q.onText?.(joined(text, part).slice(text.length)); }; // of a later part, nothing is passed on before it is clear how it fits
      const messages = text ? [...q.messages, { role: 'assistant', content: text }, { role: 'user', content: goOn(text, open(text)) }] : brief ? q.messages.with(-1, { ...q.messages.at(-1), content: q.messages.at(-1).content + BRIEFLY }) : q.messages;
      const got = await once({ ...q, messages, onText: hear }), now = text ? joined(text, got.text, got.more) : got.text; if (!fits) q.onText?.(now.slice(text.length)); if (!got.more) return { text: now };
      if (!now.trim()) { if (brief) throw Error(`${model} used up all that it may write before it said anything. Ask for something smaller, or choose another model.`); brief = true; continue; }
      if (now.length - text.length < LEAST || n >= PARTS) throw Error(`${model} reached the most it may write, and its answer is still not whole. Ask for something smaller, or choose another model.`);
      const last = now.lastIndexOf('\n') + 1; text = open(now) && now.length - last < LINE ? now.slice(0, last) : now; // in code it goes on with a whole line, which is easier than in the middle of a word
    }
  };
}
