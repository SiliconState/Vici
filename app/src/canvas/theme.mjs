// The look every piece starts from: the one of the house, as on stackhaus.xyz. White boxes, hairlines, near-black. Colour is left to the people here and to what
// they make. A theme is a record like any other, so "make everything warmer" is one change and the whole canvas follows.
const day = { scheme: 'light', desk: '#fafafa', card: '#ffffff', wash: '#f5f5f5', ink: '#171717', muted: '#5c5c5c', line: '#e4e4e4', accent: '#171717', 'on-accent': '#ffffff', good: '#297a3a', warn: '#9a4d00', bad: '#c9252d', shade: '#0000001a' };
const night = { scheme: 'dark', desk: '#111113', card: '#19191d', wash: '#232328', ink: '#ededee', muted: '#a9a9b3', line: '#34343b', accent: '#ededee', 'on-accent': '#17171a', good: '#6cc47c', warn: '#f0a63c', bad: '#ff7f7f', shade: '#00000066' };
const always = { font: '"Geist", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif', mono: '"Geist Mono", ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace', round: '6px' };
export const TOKENS = [...Object.keys(day), ...Object.keys(always)];

let paper; /** A colour as red, green and blue from 0 to 255 and how solid it is, from 0 to 1. One that is not written in numbers the browser tells. Null if it is no colour, undefined where nobody can tell. */
export function colour(c) {
  const s = String(c ?? '').trim(), hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(s)?.[1]; if (hex) return [...(hex.length === 3 ? [...hex].map((x) => x + x) : hex.match(/../g)).map((x) => parseInt(x, 16)), 1];
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*([\d.]+)\s*)?\)$/i.exec(s); if (rgb) return [+rgb[1], +rgb[2], +rgb[3], +(rgb[4] ?? 1)];
  paper ??= globalThis.OffscreenCanvas ? new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }) : null; if (!paper) return undefined;
  const on = (first) => { paper.fillStyle = first; paper.fillStyle = s; return paper.fillStyle; }, as = on('#000000'); if (as !== on('#ffffff')) return null; if (as !== s && /^(#|rgba?\()/.test(as)) return colour(as); // it keeps what it had if it does not know this one
  paper.clearRect(0, 0, 1, 1); paper.fillRect(0, 0, 1, 1); const [r, g, b, a] = paper.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255];
}
const light = (c) => { const [r, g, b] = c.map((x) => ((x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** How well one can be told from the other, from 1 to 21, as the rules for readable pages have it. */
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const mix = (a, b, k) => '#' + [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * k).toString(16).padStart(2, '0')).join('');

/** What a value of a look may be made of. It goes into the rules of the page around the tools too, and anybody here may set it: one that fetched a picture from somewhere would tell that place who is looking, and when. */
const MADE_OF = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'color-mix', 'light-dark', 'var', 'calc', 'min', 'max', 'clamp']);
export const harmless = (v) => typeof v === 'string' && v.length < 200 && !/[;{}<>\\@]|\/\*/.test(v) && [...v.matchAll(/([\w-]*)\s*\(/g)].every((m) => !m[1] || MADE_OF.has(m[1].toLowerCase()));

/** The colours in force. `theme` is the shared record; `dark` is this person's system. */
export function dressOf(theme, dark) {
  const night_ = theme?.scheme === 'dark' || (theme?.scheme !== 'light' && dark), base = { ...always, ...(night_ ? night : day) }, out = { ...base }, own = new Set();
  for (const [k, v] of Object.entries(theme ?? {})) if (TOKENS.includes(k) && k !== 'scheme' && harmless(v)) { out[k] = v; own.add(k); }
  // Whoever thinks of a ground easily forgets what stands on it, and does not see how it is for those who have it dark. So everybody's own screen makes sure that everything can be read.
  const seen = (k, ground) => { let c = colour(out[k]); if (c === null) c = colour((out[k] = base[k])); return c && c.slice(0, 3).map((x, i) => x * c[3] + ground[i] * (1 - c[3])); }, desk = seen('desk', night_ ? [0, 0, 0] : [255, 255, 255]), card = desk && seen('card', desk), button = card && seen('accent', card); if (!button) return out;
  for (const [k, ground, least, ...others] of [['ink', card, 4.5, '#f4f4f5', '#171717'], ['muted', card, 3, '#c4c4cc', '#4a4a4a'], ['on-accent', button, 3, '#ffffff', '#171717']]) { const c = seen(k, ground); if (c && contrast(c, ground) < least) out[k] = [...others, '#ffffff', '#000000'].find((x) => contrast(colour(x).slice(0, 3), ground) >= least); }
  if (own.has('card')) for (const [k, much] of [['wash', 0.06], ['line', 0.16]]) if (!own.has(k)) out[k] = mix(card, seen('ink', card) ?? card, much); // the quiet parts of a card are of its colour
  return out;
}

/** A look as it is kept: what there is to set, and by day or by night, as its ground says, whatever else is said about that. */
export function asLook(look) {
  const out = Object.fromEntries(Object.entries(look).filter(([k, v]) => TOKENS.includes(k) && (v === null || typeof v === 'string'))), ground = colour(out.card ?? out.desk);
  if (ground) out.scheme = light(ground.slice(0, 3)) < 0.18 ? 'dark' : 'light'; return out;
}

/** The same as rules, for a page to have its colours before anything runs. */
export const varsOf = (theme, dark) => Object.entries(dressOf(theme, dark)).map(([k, v]) => (k === 'scheme' ? `color-scheme:${v}` : `--${k}:${v}`)).join(';');

/** Put before every piece, at no weight, so plain HTML already looks right and anything a piece says wins. (The one rule with weight
 * undoes the small print Chrome gives every page of an extension; a piece's own rule comes later, so it still wins.)
 * For whoever wants little motion, what moves is over at once. Only what a piece moves itself, though: a length of time alone would let everything move, and whatever measures
 * itself right after a change would measure what was before it. */
export const BASE = `
*,*::before,*::after{box-sizing:border-box}
:where(html){height:100%;font:15px/1.5 var(--font);letter-spacing:-.011em;color:var(--ink);background:var(--card);accent-color:var(--accent);-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%}
:where(body){margin:0;padding:18px;min-height:100%}body{font-size:inherit;font-family:inherit}
:where(h1,h2,h3,h4){margin:0 0 .5em;font-weight:600;line-height:1.2;letter-spacing:-.022em}
:where(h1){font-size:1.6em}:where(h2){font-size:1.25em}:where(h3){font-size:1.05em}:where(p){margin:0 0 .8em}:where(small){color:var(--muted)}
:where(a){color:var(--accent)}:where(hr){border:0;border-top:1px solid var(--line);margin:14px 0}:where(img,video,canvas,svg){max-width:100%}
:where(button){font:inherit;font-weight:500;letter-spacing:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:var(--round);padding:6px 12px;cursor:pointer;transition:background .15s,border-color .15s}
:where(button:hover){border-color:var(--ink)}:where(button:disabled){opacity:.45;cursor:default;border-color:var(--line)}
:where(button.primary,button[type=submit]){color:var(--on-accent);background:var(--accent);border-color:var(--accent)}:where(button.primary:hover,button[type=submit]:hover){background:color-mix(in srgb,var(--accent) 80%,var(--card))}
:where(input,textarea,select){font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:var(--round);padding:6px 10px;min-width:0}
:where(input[type=checkbox],input[type=radio]){width:1.05em;height:1.05em;margin:0;vertical-align:-.15em}
::placeholder{color:var(--muted);opacity:.8}:where(input[type=range]){appearance:none;width:100%;height:22px;padding:0;border:0;background:none;cursor:pointer}:where(input[type=range])::-webkit-slider-runnable-track{height:2px;background:var(--line)}:where(input[type=range])::-moz-range-track{height:2px;background:var(--line)}:where(input[type=range])::-webkit-slider-thumb{appearance:none;width:10px;height:18px;margin-top:-8px;border-radius:3px;background:var(--accent)}:where(input[type=range])::-moz-range-thumb{width:10px;height:18px;border:0;border-radius:3px;background:var(--accent)}
@media(max-width:768px){:where(html[data-expanded] textarea,html[data-expanded] select,html[data-expanded] input:not([type=checkbox],[type=radio],[type=range])){font-size:16px;min-height:44px;max-width:100%}:where(html[data-expanded]:has(form,textarea,input,select) button){min-height:44px}}
:where(table){border-collapse:collapse;width:100%}:where(th,td){text-align:left;padding:7px 10px;border-bottom:1px solid var(--line);vertical-align:top}:where(th){font-weight:600;color:var(--muted);font-size:.86em}
:where(code,pre,kbd){font-family:var(--mono);font-size:.9em;letter-spacing:0}:where(pre){overflow:auto;background:var(--wash);padding:12px;border-radius:var(--round)}
:where(ul,ol){margin:0 0 .8em;padding-left:1.3em}:where(:focus-visible){outline:2px solid var(--accent);outline-offset:1px}
*{scrollbar-width:thin;scrollbar-color:var(--line) transparent}[data-grab]{cursor:grab;touch-action:none}[data-column] [data-grab]{cursor:auto;touch-action:manipulation}@media (prefers-reduced-motion:reduce){:where(*),*::before,*::after{transition-property:none}*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}}
`.trim().replaceAll('\n', '');
