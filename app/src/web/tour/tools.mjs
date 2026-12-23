// What the plays are made of: the tools are files as a model would write them, with their name and size in the first line.
/** A tool for a play, and where it stands. `with_`: which of its marked parts are in it. A first version has fewer than a later one. `phone`: how high it is there, where it is as wide as the screen. */
export function tool(html, x, y, { w = null, h = null, phone = null, with_ = [], name = null } = {}) {
  const [, called, a, b] = /^<!-- piece: (.+?) \| (\d+)x(\d+) -->/.exec(html), code = html.slice(html.indexOf('\n') + 1).replace(/(\/\*|<!--)\[(\w+)(\*\/|-->)([\s\S]*?)\1\2\](\*\/|-->)/g, (_, a, part, b, inside) => (with_.includes(part) ? inside.replace(/^\n/, '') : '')).trim() + '\n'; // to the letter what is made of an answer: a canvas knows what came with it by its text
  return { name: name ?? called, code, x, y, w: w ?? +a, h: (innerWidth < 760 && phone) || (h ?? +b) };
}
