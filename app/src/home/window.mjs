// A window of its own for the canvas, made by the browser this computer already has. Closing it closes the window, not the program.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const MAC = ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Vivaldi', 'Chromium'], WIN = ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'BraveSoftware/Brave-Browser/Application/brave.exe', 'Chromium/Application/chrome.exe'], LINUX = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser', 'brave', 'vivaldi'];
/** Browsers that can show a page as an app, wherever this system keeps them. */
export function browsers({ platform = process.platform, env = process.env, home = os.homedir(), there = fs.existsSync } = {}) {
  const { join, basename } = platform === 'win32' ? path.win32 : path.posix, all = platform === 'darwin' ? ['/Applications', join(home, 'Applications')].flatMap((d) => MAC.map((n) => `${d}/${n}.app/Contents/MacOS/${n}`)) : platform === 'win32' ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).flatMap((d) => WIN.map((n) => join(d, n))) : (env.PATH ?? '').split(':').filter(Boolean).flatMap((d) => LINUX.map((n) => join(d, n))).sort((a, b) => LINUX.indexOf(basename(a)) - LINUX.indexOf(basename(b)));
  return all.filter((f) => there(f));
}
/** Those that can show it to the person who sits here. Linux inside Windows has the browser of Windows make the window, so that it stands among the others there; `localhost` leads back to this program. */
export function screens({ env = process.env, there = fs.existsSync, ...more } = {}) {
  const own = browsers({ env, there, ...more }); return env.WSL_DISTRO_NAME && (more.platform ?? process.platform) === 'linux' ? [...['/mnt/c/Program Files', '/mnt/c/Program Files (x86)'].flatMap((d) => WIN.map((n) => `${d}/${n}`)).filter((f) => there(f)), ...own] : own;
}
/** Opens it. With no such browser it opens as a page in whatever browser there is: `page`, if that has to be another address. */
export function openWindow(url, { run = spawn, found = screens(), platform = process.platform, page = url } = {}) {
  const [cmd, args] = found.length ? [found[0], [`--app=${url}`, '--window-size=1280,860']] : platform === 'darwin' ? ['open', [page]] : platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', page]] : ['xdg-open', [page]];
  // A leftover launcher can exist without being runnable, or run only to say that its browser is gone. Then the others get their chance.
  let done = false; const next = () => { if (done) return; done = true; if (found.length) openWindow(url, { run, found: found.slice(1), platform, page }); else console.log(`No browser could be started. Open ${page} yourself.`); };
  const p = run(cmd, args, { detached: true, stdio: 'ignore' }); p.on?.('error', next); p.unref?.(); if (platform !== 'linux' || cmd.startsWith('/mnt/') || !p.on) return cmd; // what a program of Windows gives back when it hands over to one that runs already is another matter
  const soon = setTimeout(() => { done = true; }, 2000); p.on('exit', (code) => { clearTimeout(soon); if (code) next(); }); return cmd; // this long it is waited for, though it may be the only thing left to do
}
