// By day or by night. What this person chose here counts first; then the look of the page that led here, for as long as this tab is open, so that coming
// over from stackhaus.xyz is not a jump from white to black; and otherwise what their computer says.
const KEY = 'look', night = globalThis.matchMedia?.('(prefers-color-scheme: dark)'), asked = new Set();
/** A browser may refuse to keep anything for a page. Then the look simply follows the computer. */
const box = (name) => { try { return globalThis[name]; } catch { return null; } }, read = (name) => { try { return box(name)?.getItem(KEY) ?? null; } catch { return null; } }, write = (name, v) => { try { if (v === null) box(name)?.removeItem(KEY); else box(name)?.setItem(KEY, v); } catch { /* then it holds for this page only */ } };
let here = null;
/** What this person chose: 'light', 'dark', or 'auto' for what the computer says. */
export const chosen = () => { const v = here ?? read('localStorage') ?? read('sessionStorage'); return v === 'light' || v === 'dark' ? v : 'auto'; };
export const isDark = () => { const v = chosen(); return v === 'auto' ? !!night?.matches : v === 'dark'; };
export function choose(v) { here = v; write('localStorage', v); settle(); for (const run of asked) run(); }
/** Calls back when it changes, by hand or because the computer changed. */
export function onLook(run) { const now = () => { settle(); run(); }; asked.add(run); night?.addEventListener('change', now); return () => { asked.delete(run); night?.removeEventListener('change', now); }; }
/** It was chosen in another tab: this one goes along. */
globalThis.addEventListener?.('storage', (e) => { if (e.key !== KEY && e.key !== null) return; here = null; settle(); for (const run of asked) run(); });
/** Writes it on the page, where the styles look for it. A page that leads here says how it looks itself: ?theme=light, dark or dim. */
export function settle() {
  const from = new URLSearchParams(globalThis.location?.search ?? '').get('theme'); if (from === 'light' || from === 'dark' || from === 'dim') write('sessionStorage', from === 'light' ? 'light' : 'dark');
  const dark = isDark(), root = document.documentElement; root.dataset.look = dark ? 'dark' : 'light'; const bar = document.querySelector('meta[name=theme-color]'); if (bar) bar.content = getComputedStyle(root).getPropertyValue('--desk').trim() || (dark ? '#111113' : '#fafafa');
}
