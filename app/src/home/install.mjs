// Per person, never for the whole computer. None of these paths is the folder that holds the canvases.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process'; import { setTimeout as wait } from 'node:timers/promises';
import { format } from 'node:util'; import { EARLIER, NAME } from '../name.mjs';

const idOf = (name) => `local.${name.toLowerCase()}.home`;
export const short = NAME.toLowerCase(), id = idOf(NAME);
// Without a console on Windows the pairing line must still reach the owner, in the same private folder.
export function log(dir, ...args) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.appendFileSync(path.join(dir, short + '.log'), format(...args) + '\n', { mode: 0o600 });
}

/** Answers whoever reads one of these, such as `vici status | more`, the first of them that is read. A program without a console has nowhere else to say something. Most consoles there know only plain quotes. */
export function reply(text, fds) {
  for (const fd of fds) try {
    const to = fs.fstatSync(fd); if (!to.isFIFO() && !to.isFile()) continue;
    fs.writeSync(fd, text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"') + '\n'); return true;
  } catch { /* whoever it was has gone */ }
  return false;
}

const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export function plist(values) {
  function value(v) {
    if (typeof v === 'string') return `<string>${xml(v)}</string>`;
    if (typeof v === 'boolean') return `<${v}/>`;
    if (typeof v === 'number') return `<integer>${v}</integer>`;
    if (Buffer.isBuffer(v)) return `<data>${v.toString('base64')}</data>`;
    if (Array.isArray(v)) return `<array>${v.map(value).join('')}</array>`;
    return `<dict>\n${Object.entries(v).map(([k, item]) => `<key>${xml(k)}</key>${value(item)}\n`).join('')}</dict>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">${value(values)}</plist>\n`;
}

/** Everything that belongs to a program of this name. */
export function layout(platform, home, env = {}, name = NAME) {
  const low = name.toLowerCase(), id = idOf(name);
  if (platform === 'win32') {
    const join = path.win32.join, folder = join(env.LOCALAPPDATA || join(home, 'AppData/Local'), 'Programs', name);
    const shortcut = join(env.APPDATA || join(home, 'AppData/Roaming'), 'Microsoft/Windows/Start Menu/Programs', `${name}.lnk`);
    const exe = join(folder, `${name}.exe`);
    return { name, target: exe, exe, shortcut, folder };
  }
  const join = path.posix.join;
  if (platform === 'darwin') {
    const target = join(home, 'Applications', `${name}.app`), exe = join(target, 'Contents/MacOS', name);
    return { name, target, exe, agent: join(home, 'Library/LaunchAgents', `${id}.plist`),
      login: plist({ Label: id, ProgramArguments: [exe, '--quiet'], RunAtLoad: true }) };
  }
  const xdg = (folder, fallback) => folder?.startsWith('/') ? folder : join(home, fallback);
  const config = xdg(env.XDG_CONFIG_HOME, '.config'), share = xdg(env.XDG_DATA_HOME, '.local/share');
  const exe = join(home, '.local/bin', low), icon = join(share, 'icons/hicolor/128x128/apps', `${low}.png`);
  if (/[\r\n]/.test(exe + icon)) throw Error('The menu needs a path without line breaks.');
  // The menu reads escapes twice, once for the file, then again for the command. Neither command needs a shell.
  const quoted = exe.replace(/(["`$\\])/g, '\\$1').replaceAll('\\', '\\\\').replaceAll('%', '%%');
  const entry = (args) => `[Desktop Entry]\nType=Application\nName=${name}\nExec="${quoted}"${args}\nIcon=${icon.replaceAll('\\', '\\\\')}\nTerminal=false\nCategories=Office;\n`;
  const command = exe.replace(/(["\\])/g, '\\$1').replaceAll('%', '%%');
  return { name, target: exe, exe, icon, menu: join(share, 'applications', `${low}.desktop`), entry: entry(''),
    autostart: join(config, 'autostart', `${low}.desktop`), login: entry(' --quiet'),
    unit: join(config, 'systemd/user', `${low}.service`),
    service: `[Unit]\nDescription=${name}\n\n[Service]\nExecStart="${command}" --quiet\nRestart=on-failure\n\n[Install]\nWantedBy=default.target\n` };
}

const quote = (s) => `'${s.replaceAll("'", "''")}'`;
export function windowsMenu({ name, exe, shortcut, folder }, remove, login) {
  const key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
  return ["$ErrorActionPreference = 'Stop'", `$key = ${quote(key)}`,
    ...(!remove ? [
      `$link = (New-Object -ComObject WScript.Shell).CreateShortcut(${quote(shortcut)})`,
      `$link.TargetPath = ${quote(exe)}`, `$link.WorkingDirectory = ${quote(folder)}`, `$link.IconLocation = ${quote(exe + ',0')}`, '$link.Save()'
    ] : []),
    !remove && login ? `if (!(Test-Path $key)) { New-Item -Path $key | Out-Null }\nNew-ItemProperty -Path $key -Name ${quote(name)} -PropertyType String -Value ${quote('"' + exe + '" --quiet')} -Force | Out-Null`
      : `if ((Test-Path $key) -and ((Get-Item $key).GetValueNames() -contains ${quote(name)})) { Remove-ItemProperty -Path $key -Name ${quote(name)} }`
  ].join('\n');
}

const run = (cmd, ...args) => spawnSync(cmd, args, { timeout: 8000, windowsHide: true, encoding: 'utf8' });
const powershell = (script) => [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
  '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
const drop = (f) => fs.rmSync(f, { force: true });
function empty(dir) { try { fs.rmdirSync(dir); } catch (e) { if (!['ENOTEMPTY', 'ENOENT', 'EEXIST'].includes(e.code)) throw e; } }
function put(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.new'; drop(tmp);
  try { fs.writeFileSync(tmp, content, { flag: 'wx', flush: true }); fs.renameSync(tmp, file); } finally { drop(tmp); }
}

function menus(where, remove, login, icon) {
  if (where.shortcut) {
    if (!remove) fs.mkdirSync(path.dirname(where.shortcut), { recursive: true });
    const result = run(...powershell(windowsMenu(where, remove, login)));
    if (result.status !== 0) throw result.error ?? Error(result.stderr || 'Could not change the Start menu.');
    if (remove) drop(where.shortcut);
  } else if (where.agent) {
    if (fs.existsSync(where.agent)) run('/bin/launchctl', 'bootout', `gui/${process.getuid()}/${idOf(where.name)}`);
    if (!remove && login) put(where.agent, where.login); else drop(where.agent);
  } else {
    const { menu, unit, autostart } = where, service = path.basename(unit);
    const system = (...args) => run('systemctl', '--user', ...args).status === 0;
    if (remove) { drop(menu); drop(where.icon); } else { put(where.icon, icon); put(menu, where.entry); }
    drop(autostart);
    if (fs.existsSync(unit)) {
      system('disable', service); drop(unit);
      const link = path.join(path.dirname(unit), 'default.target.wants', service);
      if (fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) drop(link);
      system('daemon-reload');
    }
    if (remove || !login) return;
    if (system('show', '--property=Version')) {
      put(unit, where.service);
      if (system('daemon-reload') && system('enable', service)) return;
      drop(unit);
    }
    put(autostart, where.login);
  }
}

// Only these files belong to us. Never remove a whole folder just because it has the right name.
const contents = (name) => ['Info.plist', `MacOS/${name}`, `Resources/${name}.icns`, '_CodeSignature/CodeResources'];
function discard(target, mac, name = NAME) {
  if (!mac) return drop(target);
  if (!fs.existsSync(target)) return;
  if (!fs.lstatSync(target).isDirectory()) throw Error(`Not an application folder: ${target}`);
  for (const f of contents(name)) drop(path.join(target, 'Contents', f));
  for (const dir of ['MacOS', 'Resources', '_CodeSignature', '']) empty(path.join(target, 'Contents', dir));
  empty(target);
}

export function windowsCleanup(file, folder, pid) {
  return `Wait-Process -Id ${pid} -ErrorAction SilentlyContinue\nRemove-Item -LiteralPath ${quote(file)} -Force\n[System.IO.Directory]::Delete(${quote(folder)}, $false)`;
}

// A running Windows program may still be mapped for a moment after it has closed its files.
async function patient(act) {
  for (let i = 0; ; i++) {
    try { act(); return; } catch (e) {
      if (i === 30 || !['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
      await wait(100);
    }
  }
}

const move = (from, to) => patient(() => fs.renameSync(from, to));

/** The same program under a name it had before, if somebody installed that: it goes, with its places in the menu and at login. Its folder with the canvases is the one this program goes on with. */
async function clear(name) {
  const where = layout(process.platform, os.homedir(), process.env, name), mac = !!where.agent;
  if (![where.target, where.menu, where.agent, where.shortcut].some((f) => f && fs.existsSync(f))) return;
  menus(where, true, false); await patient(() => discard(where.target, mac, name)); if (where.folder) empty(where.folder);
}

export async function install({ remove, login, icon, stop, restart }) {
  const where = layout(process.platform, os.homedir(), process.env), { target, exe } = where, mac = !!where.agent;
  const source = mac ? path.resolve(process.execPath, '../../..') : process.execPath;
  const self = fs.existsSync(exe) && fs.realpathSync(exe) === fs.realpathSync(process.execPath);
  const next = target + '.installing', old = target + '.previous';
  if (fs.existsSync(old)) { if (!fs.existsSync(target)) await move(old, target); else discard(old, mac); }
  discard(next, mac);
  if (remove) {
    await stop(); menus(where, true, false); for (const name of EARLIER) await clear(name);
    if (where.shortcut && self) {
      // This very command still has the image open. Give it a new name so a quick reinstall cannot lose its copy.
      const file = target + `.removing-${process.pid}`; await move(target, file);
      const [cmd, ...args] = powershell(windowsCleanup(file, where.folder, process.pid));
      const p = spawn(cmd, args, { cwd: os.homedir(), detached: true, windowsHide: true, stdio: 'ignore' });
      await new Promise((ok, no) => p.once('spawn', ok).once('error', no)); p.unref();
    } else { discard(target, mac); if (where.folder) empty(where.folder); }
    return;
  }
  const replace = !self && fs.existsSync(target);
  let running, saved = false, placed = false;
  try {
    // Finish the large copy first, while the old one still works, in case there is no space left.
    if (!self) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (mac) {
        for (const f of contents(NAME)) {
          const dest = path.join(next, 'Contents', f); fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(path.join(source, 'Contents', f), dest, fs.constants.COPYFILE_EXCL);
        }
      } else { fs.copyFileSync(source, next, fs.constants.COPYFILE_EXCL); fs.chmodSync(next, 0o755); }
    }
    running = await stop();
    if (replace) {
      // A second name for the old file lets Linux change versions without a moment when neither is there.
      if (process.platform === 'linux') fs.linkSync(target, old); else await move(target, old);
      saved = true;
    }
    if (!self) { await move(next, target); placed = true; }
    menus(where, false, login, icon);
    for (const name of EARLIER) await clear(name).catch((e) => console.warn(`${name}, as it was called before, could not be removed: ${e.message}`));
    if (running) await restart(exe, running);
  } catch (e) {
    if (placed && saved && mac) discard(target, true);
    if (saved) {
      if (!placed && process.platform === 'linux') drop(old);
      else await move(old, target);
    }
    if (running) await restart(exe, running).catch(() => {});
    throw e;
  } finally { discard(next, mac); }
  if (saved) discard(old, mac);
  return exe;
}
