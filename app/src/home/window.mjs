// A window of its own for the canvas, made by the browser this computer already has. Closing it closes the window, not the program.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const MAC = ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Vivaldi', 'Chromium'], WIN = ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'BraveSoftware/Brave-Browser/Application/brave.exe', 'Chromium/Application/chrome.exe'], LINUX = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser', 'vivaldi'];
/** Browsers that can show a page as an app, wherever this system keeps them. */
export function browsers({ platform = process.platform, env = process.env, home = os.homedir(), there = fs.existsSync } = {}) {
  const all = platform === 'darwin' ? ['/Applications', path.join(home, 'Applications')].flatMap((d) => MAC.map((n) => `${d}/${n}.app/Contents/MacOS/${n}`)) : platform === 'win32' ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).flatMap((d) => WIN.map((n) => path.join(d, n))) : (env.PATH ?? '').split(':').filter(Boolean).flatMap((d) => LINUX.map((n) => path.join(d, n))).sort((a, b) => LINUX.indexOf(path.basename(a)) - LINUX.indexOf(path.basename(b)));
  return all.filter((f) => there(f));
}
/** Opens it. With no such browser, the canvas opens as a page in whatever browser there is. */
export function openWindow(url, { run = spawn, found = browsers(), platform = process.platform } = {}) {
  const [cmd, args] = found.length ? [found[0], [`--app=${url}`, '--window-size=1280,860']] : platform === 'darwin' ? ['open', [url]] : platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  const p = run(cmd, args, { detached: true, stdio: 'ignore' }); p.on?.('error', () => console.log(`No browser could be started. Open ${url} yourself.`)); p.unref?.(); return cmd;
}
