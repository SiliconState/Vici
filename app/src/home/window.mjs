// @ts-check
// A window of its own for the canvas, made by the browser this computer already has. Closing it closes the window, not the program.
import { execFileSync, spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createHash } from 'node:crypto'; import { NAME } from '../name.mjs';
const MAC = ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Vivaldi', 'Chromium'], WIN = ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'BraveSoftware/Brave-Browser/Application/brave.exe', 'Chromium/Application/chrome.exe'], LINUX = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser', 'brave', 'vivaldi'];
/** Browsers that can show a page as an app, wherever this system keeps them. */
export function browsers({ platform = process.platform, env = process.env, home = os.homedir(), there = fs.existsSync } = {}) {
  const { join, basename } = platform === 'win32' ? path.win32 : path.posix, all = platform === 'darwin' ? ['/Applications', join(home, 'Applications')].flatMap((d) => MAC.map((n) => `${d}/${n}.app/Contents/MacOS/${n}`)) : platform === 'win32' ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].flatMap((d) => d ? WIN.map((n) => join(d, n)) : []) : (env.PATH ?? '').split(':').filter(Boolean).flatMap((d) => LINUX.map((n) => join(d, n))).sort((a, b) => LINUX.indexOf(basename(a)) - LINUX.indexOf(basename(b)));
  return all.filter((f) => there(f));
}
/** Those that can show it to the person who sits here. Linux inside Windows has the browser of Windows make the window, so that it stands among the others there; `localhost` leads back to this program.
 * @param {Parameters<typeof browsers>[0]} [options] */
export function screens({ env = process.env, there = fs.existsSync, ...more } = {}) {
  const own = browsers({ env, there, ...more }); return env.WSL_DISTRO_NAME && (more.platform ?? process.platform) === 'linux' ? [...['/mnt/c/Program Files', '/mnt/c/Program Files (x86)'].flatMap((d) => WIN.map((n) => `${d}/${n}`)).filter((f) => there(f)), ...own] : own;
}
/** Windows browsers need a local disk for their databases, not WSL's network share. */
function localData() {
  const result = execFileSync('/mnt/c/Windows/System32/cmd.exe', ['/d', '/u', '/c', 'set', 'LOCALAPPDATA'],
    { cwd: '/mnt/c/Windows', encoding: 'utf16le', timeout: 3000, windowsHide: true });
  return /^LOCALAPPDATA=(.+)$/im.exec(result)?.[1];
}
export function windowsProfile(folder, browser, local = localData) {
  const drive = (p) => /^[a-z]:\\/i.test(p);
  if (drive(folder)) return path.win32.join(folder, 'window', 'windows-' + browser);
  const app = local();
  if (!app || !drive(app)) throw Error('No local profile directory');
  // The share name includes the distro. Keep distinct data directories apart, too.
  const key = createHash('sha256').update(folder).digest('hex').slice(0, 24);
  return path.win32.join(app, NAME, 'window', 'wsl-' + key, browser);
}
/** A stable profile per browser family. Chromium and Chrome may both be chrome.exe. */
function profile(dir, cmd, platform) {
  // Match the executable, not a username or an unrelated directory in PATH.
  const name = path.win32.basename(cmd);
  const browser = /^chromium/i.test(name) || /[\\/]chromium[\\/]application[\\/]chrome\.exe$/i.test(cmd) ? 'chromium' : /edge/i.test(name) ? 'edge' : /brave/i.test(name) ? 'brave' : /vivaldi/i.test(name) ? 'vivaldi' : 'chrome';
  const p = platform === 'win32' ? path.win32 : path.posix;
  const windows = platform === 'linux' && cmd.startsWith('/mnt/') && /\.exe$/i.test(cmd);
  if (windows) return windowsProfile(execFileSync('wslpath', ['-w', p.resolve(dir)], { encoding: 'utf8', timeout: 3000 }).trim(), browser);
  const folder = p.resolve(dir, 'window', browser);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  return folder;
}
/** Opens it. With no such browser it opens as a page in whatever browser there is: `page`, if that has to be another address.
 * @param {string} url
 * @param {{ run?: typeof spawn, found?: string[], platform?: NodeJS.Platform, page?: string, dir?: string | null }} [options] */
export function openWindow(url, { run = spawn, found = screens(), platform = process.platform, page = url, dir = null } = {}) {
  const [cmd, args] = found.length ? [found[0], [`--app=${url}`, '--window-size=1280,860']] : platform === 'darwin' ? ['open', [page]] : platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', page]] : ['xdg-open', [page]];
  // A leftover launcher can exist without being runnable, or run only to say that its browser is gone. Then the others get their chance.
  let done = false; const next = () => { if (done) return; done = true; if (found.length) openWindow(url, { run, found: found.slice(1), platform, page, dir }); else console.log(`No browser could be started. Open ${page} yourself.`); };
  if (found.length && dir) {
    try { args.push(`--user-data-dir=${profile(dir, cmd, platform)}`, '--no-first-run', '--no-default-browser-check'); }
    catch { return next(); }
  }
  const p = run(cmd, args, { detached: true, stdio: 'ignore' }); p.on?.('error', next); p.unref?.();
  if (platform !== 'linux' || !p.on) return cmd;
  const soon = setTimeout(() => { done = true; }, 2000);
  p.on('exit', (code) => {
    clearTimeout(soon);
    // A Windows Chromium launcher can report PROCESS_NOTIFIED (21) when
    // another instance took the window. Other immediate failures try the next.
    if (code && !(cmd.startsWith('/mnt/') && code === 21)) next();
  });
  return cmd;
}
