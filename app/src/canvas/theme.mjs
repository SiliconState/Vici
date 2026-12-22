// The look every piece starts from. A theme is a record like any other, so "make everything warmer" is one change and the whole canvas follows.
const day = { scheme: 'light', desk: '#ece6d8', card: '#fcfaf4', wash: '#f1ece1', ink: '#26291f', muted: '#5c6052', line: '#d8d1c0', accent: '#3e5a2b', 'on-accent': '#fbf8f1', good: '#3e6b2f', warn: '#8a5200', bad: '#a3321f', shade: '#3027141f' };
const night = { scheme: 'dark', desk: '#1d1e1b', card: '#282925', wash: '#32342e', ink: '#ece8dc', muted: '#a9a998', line: '#414339', accent: '#b4cf90', 'on-accent': '#1d2316', good: '#9fce86', warn: '#e5b567', bad: '#f0907a', shade: '#00000059' };
const always = { font: '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif', mono: 'ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace', round: '6px' };
export const TOKENS = [...Object.keys(day), ...Object.keys(always)];

/** The colours in force. `theme` is the shared record; `dark` is this person's system. */
export function dressOf(theme, dark) {
  const night_ = theme?.scheme === 'dark' || (theme?.scheme !== 'light' && dark), out = { ...always, ...(night_ ? night : day) };
  for (const [k, v] of Object.entries(theme ?? {})) if (TOKENS.includes(k) && k !== 'scheme' && typeof v === 'string' && v.length < 200 && !/[;{}<>]|url\(/i.test(v)) out[k] = v;
  return out;
}

/** Put before every piece, at no weight, so plain HTML already looks right and anything a piece says wins. (The one rule with weight
 * undoes the small print Chrome gives every page of an extension; a piece's own rule comes later, so it still wins.) */
export const BASE = `
*,*::before,*::after{box-sizing:border-box}
:where(html){height:100%;font:15px/1.5 var(--font);color:var(--ink);background:var(--card);accent-color:var(--accent);-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%}
:where(body){margin:0;padding:18px;min-height:100%}body{font-size:inherit;font-family:inherit}
:where(h1,h2,h3,h4){margin:0 0 .5em;font-weight:600;line-height:1.2;letter-spacing:-.012em}
:where(h1){font-size:1.6em}:where(h2){font-size:1.25em}:where(h3){font-size:1.05em}:where(p){margin:0 0 .8em}:where(small){color:var(--muted)}
:where(a){color:var(--accent)}:where(hr){border:0;border-top:1px solid var(--line);margin:14px 0}:where(img,video,canvas,svg){max-width:100%}
:where(button){font:inherit;font-weight:550;color:var(--ink);background:var(--wash);border:1px solid var(--line);border-radius:var(--round);padding:6px 12px;cursor:pointer;transition:background .12s,border-color .12s,transform .06s}
:where(button:hover){border-color:var(--muted)}:where(button:active){transform:translateY(1px)}:where(button:disabled){opacity:.5;cursor:default}
:where(button.primary,button[type=submit]){color:var(--on-accent);background:var(--accent);border-color:var(--accent)}
:where(input,textarea,select){font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:var(--round);padding:6px 10px;min-width:0}
:where(input::placeholder,textarea::placeholder){color:var(--muted);opacity:.8}:where(input[type=checkbox],input[type=radio]){width:1.05em;height:1.05em;margin:0;vertical-align:-.15em}
:where(table){border-collapse:collapse;width:100%}:where(th,td){text-align:left;padding:7px 10px;border-bottom:1px solid var(--line);vertical-align:top}:where(th){font-weight:600;color:var(--muted);font-size:.86em}
:where(code,pre,kbd){font-family:var(--mono);font-size:.9em}:where(pre){overflow:auto;background:var(--wash);padding:12px;border-radius:var(--round)}
:where(ul,ol){margin:0 0 .8em;padding-left:1.3em}:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
*{scrollbar-width:thin;scrollbar-color:var(--line) transparent}[data-grab]{cursor:grab;touch-action:none}@media (prefers-reduced-motion:reduce){*{animation-duration:.01ms!important;transition-duration:.01ms!important}}
`.trim().replaceAll('\n', '');
