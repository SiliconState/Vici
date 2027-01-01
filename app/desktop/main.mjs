// Entry point of the downloads only. The program run with Node is also a library for the tests.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { DatabaseSync } from 'node:sqlite'; import { spawn } from 'node:child_process'; import { pathToFileURL } from 'node:url'; import { format } from 'node:util';
import { NAME, VERSION } from '../src/name.mjs'; import { HELP, folder, options, start } from '../src/home/home.mjs';
import { install, log, reply, short } from '../src/home/install.mjs'; import { openWindow } from '../src/home/window.mjs';
import icon from '../src/extension/icons/icon-128.png';

const help = HELP.replace('node home.mjs [options]', `${short} [options]      with no options, open a window
  ${short} install [--no-login]
  ${short} uninstall
  ${short} status | stop [--dir FOLDER]`);
// Order replacement builds within a release too. Early builds recorded only
// the version, so opening a corrected file used to reopen the old window.
const revision = 3, home = folder();
let logDir = home, brief = /^(?:install|uninstall|status|stop)$/.test(process.argv[2]) || process.argv.slice(2).some((x) => /^(?:--help|-h|--version|-v)$/.test(x));
// There is no console on Windows, so all it says is written down. What ends at once also answers whoever reads it. What goes on running does not: nobody might take it, and then it would stand still.
if (process.platform === 'win32') {
  const says = (...fds) => (...a) => { log(logDir, ...a); if (brief) reply(format(...a), fds); };
  console.log = says(1); console.warn = console.error = says(2, 1);
}

// Node's own SQLite can hold an empty file until the computer releases it, even after a crash.
// A process number in a file, on the other hand, might belong to someone else by now.
function lock(file, timeout) {
  const db = new DatabaseSync(file, { timeout });
  try { db.exec('BEGIN EXCLUSIVE'); return db; }
  catch (e) { db.close(); if (e.errcode === 5) return null; throw e; }
}
const url = (port, secure) => `http${secure ? 's' : ''}://localhost:${port}/`;
const remove = (file) => fs.rmSync(file, { force: true });
/** Whether version a came out before b. What does not look like a version did not. */
function before(a, b) {
  const [x, y] = [a, b].map((v) => /^\d+\.\d+\.\d+$/.test(v) ? v.split('.').map(Number) : null);
  const i = x && y ? x.findIndex((n, k) => n !== y[k]) : -1;
  return i >= 0 && x[i] < y[i];
}
/** The line that lets another computer use this one, as the running copy gives it to whoever sits here. */
const lineOf = async (at) => { try { const { abroad } = await (await fetch(at + 'pair', { signal: AbortSignal.timeout(2000) })).json(); return abroad ? `\n\nTo use it from another computer, choose “Add a machine” there and paste this line. Treat it like a password:\n  ${abroad}` : ''; } catch { return ''; } };
/** Whoever opens it with a double-click sees no console: so what went wrong comes in a window as well. */
function tell(why) {
  const plain = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;'), page = `<!doctype html><title>${NAME}</title><style>body{margin:0;height:100vh;display:grid;place-content:center;gap:14px;padding:0 9vw;font:17px/1.6 system-ui,sans-serif;color:#171717;background:#fff}h1{margin:0;font-size:34px;font-weight:500;letter-spacing:-.04em}p{margin:0;max-width:36em;color:#5c5c5c}</style><h1>${NAME} could not start</h1><p>${plain(why)}</p>`;
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), `${short}-`)), 'problem.html'); fs.writeFileSync(file, page); openWindow('data:text/html;charset=utf-8,' + encodeURIComponent(page), { page: pathToFileURL(file).href });
}

// Wait for the replacement to be serving, not just for the file to have been copied. Only the installer
// gives its child a channel back. It still holds the lock on changes until the child answers.
function restart(exe, { args, cwd }) {
  options(args);
  return new Promise((ok, no) => {
    const p = spawn(exe, args.length ? args : ['--quiet'], { cwd, detached: true, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const late = setTimeout(() => { p.kill(); no(Error(`The new ${NAME} did not answer.`)); }, 20_000);
    p.once('error', (e) => { clearTimeout(late); no(e); });
    p.once('exit', () => { clearTimeout(late); no(Error(`Could not restart ${NAME}.`)); });
    p.once('message', (answer) => { clearTimeout(late); p.unref(); if (answer.error) no(Error(answer.error)); else ok(answer); });
  });
}

async function main(args) {
  const command = ['install', 'uninstall', 'status', 'stop'].includes(args[0]) ? args.shift() : null;
  const changing = command === 'install' || command === 'uninstall';
  const login = command === 'install' && args[0] !== '--no-login';
  if (command === 'install' && !login) args.shift();
  const o = options(args);
  if (o.help) return console.log(help);
  if (o.version) return console.log(`${NAME} ${VERSION}`);
  if (command && args.length && (changing || args.length !== 2 || args[0] !== '--dir')) throw Error(`Unexpected options for ${command}. Try --help.`);
  if (!command && !args.length) o.window = true;
  const dir = path.resolve(o.dir ?? home), at = (name) => path.join(dir, name);
  const window = (address) => openWindow(address, { dir });
  const record = at('desktop.json'), request = at('desktop.stop'), staying = at('desktop.lock');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); logDir = dir;
  const child = !!process.send, change = child ? null : lock(at('change.lock'), 20_000);
  if (!child && !change) throw Error(`Another change to ${NAME} is taking too long.`);
  try {
    let mine = lock(staying, 0);
    const stopping = command === 'stop' || command === 'uninstall';
    const running = !mine && (stopping || JSON.parse(fs.readFileSync(record, 'utf8')));
    const stop = () => {
      if (running) {
        if (!fs.existsSync(request)) fs.writeFileSync(request, '', { flag: 'wx' });
        const finished = lock(staying, 15_000);
        if (!finished) throw Error(`${NAME} did not stop. Nothing was replaced.`);
        finished.close();
      }
      return running;
    };
    if (command) {
      mine?.close();
      if (changing) {
        const file = await install({ remove: command === 'uninstall', login, icon, stop, restart });
        console.log(file ? `Installed ${NAME} at ${file}.` : `Removed ${NAME}. Your canvases are still in ${dir}.`);
      } else if (!running) console.log(`${NAME} is not running.`);
      else if (command === 'stop') { stop(); console.log(`Stopped ${NAME}.`); }
      else console.log(`${NAME} ${running.version} is running at ${running.url} (pid ${running.pid}).${await lineOf(running.url)}`);
      return;
    }
    if (running) {
      if (!/^https?:\/\/localhost:\d{1,5}\/$/.test(running.url)) throw Error('Cannot read the address of the running copy.');
      // Closing the window leaves the program running, so whoever opens a newer file would get to see the old one.
      // The newer one takes its place, with the options the old one had, unless it was given some. Never the other way round.
      const earlierBuild = running.version === VERSION && (running.revision ?? 0) < revision;
      if (!earlierBuild && !before(running.version, VERSION)) {
        if (o.window) return void window(running.url);
        if (!o.quiet) console.log(`${NAME} is already running at ${running.url}`);
        return;
      }
      if (!args.length) {
        options(running.args); stop();
        return void window((await restart(process.execPath, running)).url);
      }
      stop(); mine = lock(staying, 2000);
      if (!mine) throw Error(`Another ${NAME} has started with this folder.`);
    }
    // Finder reopens an already running .app by sending it an event, not by running it again. Let the
    // copy it launched go away, leaving an ordinary background process to serve the canvas.
    if (process.platform === 'darwin' && !args.length && !child) {
      mine.close(); const answer = await restart(process.execPath, { args, cwd: os.homedir() }); window(answer.url); return;
    }
    remove(request); remove(record);
    let h;
    try { h = await start(o); }
    catch (e) {
      if (e.twice && e.at && o.window) { mine.close(); window(url(e.at, e.secure)); return; }
      throw e;
    }
    const here = url(h.port, !!o.cert);
    const state = { pid: process.pid, version: VERSION, revision, url: here, cwd: process.cwd(), args };
    fs.writeFileSync(record, JSON.stringify(state), { mode: 0o600, flag: 'wx' });
    let closing = false;
    const close = async () => {
      if (closing) return; closing = true;
      await h.close(); remove(record); remove(request); remove(at('running.json')); mine.close(); process.exit(0);
    };
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, close);
    setInterval(() => { if (fs.existsSync(request)) close(); }, 250).unref();
    if (o.window && !child) window(here);
    if (child) process.send({ url: here }, () => process.disconnect());
  } finally { change?.close(); }
}

main(process.argv.slice(2)).catch((e) => {
  if (process.send) process.send({ error: e.message }, () => process.exit(1));
  else { brief = true; console.error(e.message); if (process.argv.length > 2) process.exit(1); tell(e.message); setTimeout(() => process.exit(1), 700); } // time for another browser to take over from one that cannot be run
});
