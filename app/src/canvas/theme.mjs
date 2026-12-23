// The look every piece starts from: the one of the house, as on stackhaus.xyz. White boxes, hairlines, near-black. Colour is left to the people here and to what
// they make. A theme is a record like any other, so "make everything warmer" is one change and the whole canvas follows.
const day = { scheme: 'light', desk: '#fafafa', card: '#ffffff', wash: '#f5f5f5', ink: '#171717', muted: '#5c5c5c', line: '#e4e4e4', accent: '#171717', 'on-accent': '#ffffff', good: '#297a3a', warn: '#9a4d00', bad: '#c9252d', shade: '#0000001a' };
const night = { scheme: 'dark', desk: '#111113', card: '#19191d', wash: '#232328', ink: '#ededee', muted: '#a9a9b3', line: '#34343b', accent: '#ededee', 'on-accent': '#17171a', good: '#6cc47c', warn: '#f0a63c', bad: '#ff7f7f', shade: '#00000066' };
const always = { font: '"Geist", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif', mono: '"Geist Mono", ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace', round: '6px' };
export const TOKENS = [...Object.keys(day), ...Object.keys(always)];

/** The colours in force. `theme` is the shared record; `dark` is this person's system. */
export function dressOf(theme, dark) {
  const night_ = theme?.scheme === 'dark' || (theme?.scheme !== 'light' && dark), out = { ...always, ...(night_ ? night : day) };
  for (const [k, v] of Object.entries(theme ?? {})) if (TOKENS.includes(k) && k !== 'scheme' && typeof v === 'string' && v.length < 200 && !/[;{}<>]|url\(/i.test(v)) out[k] = v;
  return out;
}

/** How bright a colour is, from 0 to 1; null for one that is not written in numbers. */
export function bright(c) {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(c?.trim())?.[1], v = hex ? (hex.length === 3 ? [...hex].map((x) => x + x) : hex.match(/../g)).map((x) => parseInt(x, 16)) : /^rgb\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*\)$/i.exec(c?.trim())?.slice(1).map(Number); if (!v) return null;
  const [r, g, b] = v.map((x) => ((x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** What was asked for as the look of the canvas, made so that everything on it can be read: whoever thinks of a ground easily forgets what stands on it. `was`: the look so far. */
export function readable(look, was, dark) {
  const out = Object.fromEntries(Object.entries(look).filter(([k, v]) => TOKENS.includes(k) && (v === null || typeof v === 'string'))), ground = bright(out.card ?? out.desk); if (ground !== null && out.scheme !== 'dark' && out.scheme !== 'light') out.scheme = ground < 0.18 ? 'dark' : 'light';
  const all = dressOf({ ...was, ...out }, dark); for (const [on, under, least, light, deep] of [['ink', 'card', 4.5, '#f4f4f5', '#171717'], ['muted', 'card', 3, '#c4c4cc', '#4a4a4a'], ['on-accent', 'accent', 3, '#ffffff', '#171717']]) { const a = bright(all[on]), b = bright(all[under]); if (a !== null && b !== null && (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) < least) out[on] = b < 0.18 ? light : deep; }
  return out;
}

/** The same as rules, for a page to have its colours before anything runs. */
export const varsOf = (theme, dark) => Object.entries(dressOf(theme, dark)).map(([k, v]) => (k === 'scheme' ? `color-scheme:${v}` : `--${k}:${v}`)).join(';');

/** Put before every piece, at no weight, so plain HTML already looks right and anything a piece says wins. (The one rule with weight
 * undoes the small print Chrome gives every page of an extension; a piece's own rule comes later, so it still wins.) */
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
:where(table){border-collapse:collapse;width:100%}:where(th,td){text-align:left;padding:7px 10px;border-bottom:1px solid var(--line);vertical-align:top}:where(th){font-weight:600;color:var(--muted);font-size:.86em}
:where(code,pre,kbd){font-family:var(--mono);font-size:.9em;letter-spacing:0}:where(pre){overflow:auto;background:var(--wash);padding:12px;border-radius:var(--round)}
:where(ul,ol){margin:0 0 .8em;padding-left:1.3em}:where(:focus-visible){outline:2px solid var(--accent);outline-offset:1px}
*{scrollbar-width:thin;scrollbar-color:var(--line) transparent}[data-grab]{cursor:grab;touch-action:none}[data-column] [data-grab]{cursor:auto;touch-action:manipulation}@media (prefers-reduced-motion:reduce){*{animation-duration:.01ms!important;transition-duration:.01ms!important}}
`.trim().replaceAll('\n', '');
