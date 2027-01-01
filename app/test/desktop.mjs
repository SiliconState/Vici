// Inspect the actual downloads. Apart from the Linux one, none needs to run on the build computer.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto';
import { crc32, inflateRawSync } from 'node:zlib'; import { spawn, execFile } from 'node:child_process'; import { promisify } from 'node:util'; import { once } from 'node:events';
import { check, done, freePort } from './check.mjs'; import { until } from './chrome.mjs';
import { layout, log, windowsMenu, windowsCleanup } from '../src/home/install.mjs'; import { EARLIER, NAME, VERSION } from '../src/name.mjs';
import { browsers, openWindow } from '../src/home/window.mjs'; import { DOWNLOADS } from '../src/web/downloads.mjs';
import { holder } from '../src/core/links.mjs'; import { handOver } from '../src/core/pair.mjs'; import { begin } from './crowd.mjs'; import { unzip as unpacked } from '../desktop/zip.mjs';

const dist = path.join(import.meta.dirname, '../dist'), dir = path.join(dist, 'desktop'), short = NAME.toLowerCase();
const file = (target) => path.join(dir, `${short}-${target}`), built = (target) => fs.existsSync(file(target));
if (!fs.existsSync(dir) || !fs.readdirSync(dir).length) { console.log('  (no desktop downloads here: node build.mjs --desktop)'); done(); }
const read = (f) => fs.readFileSync(f, 'utf8'), png = (size) => fs.readFileSync(new URL(`../src/extension/icons/icon-${size}.png`, import.meta.url));
const hash = (b, how = 'sha256') => createHash(how).update(b).digest();
const align = (n) => Math.ceil(n / 4) * 4;
const u64 = (b, i) => Number(b.readBigUInt64LE(i));
let program;
function inside(b, start, size) {
  const fuse = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2:';
  assert(b.includes(fuse + '1') && !b.includes(fuse + '0'));
  const blob = b.subarray(start, start + size); assert.equal(blob.length, size);
  assert.equal(blob.readUInt32LE(), 0x143da20); assert.equal(blob.readUInt32LE(4), 17); // only the source and Node options
  assert.equal(u64(blob, 9), 8); assert.equal(blob.toString('utf8', 17, 25), 'main.cjs');
  const main = blob.subarray(33, 33 + u64(blob, 25)); assert(main.includes(NAME) && main.includes('--no-login') && main.includes('/health'));
  assert(main.includes('x-vici-reply'), 'the desktop site request handler is bundled');
  assert(main.includes('--strict-mcp-config') && main.includes('--claudeai'), 'the local Claude Code adapter and browser sign-in are bundled');
  assert(main.includes('--include-partial-messages') && main.includes('resolvedModel'), 'the local picker and reply progress are bundled');
  assert(main.includes('claude-opus-5-6'), 'exact Claude requests are bundled');
  const tail = blob.subarray(33 + main.length); assert.equal(u64(tail, 0), 1); assert.equal(u64(tail, 8), tail.length - 16);
  assert.equal(tail.toString('utf8', 16), '--disable-warning=ExperimentalWarning');
  program ??= hash(blob); assert.deepEqual(hash(blob), program);
  return main;
}

function elf(b, cpu) {
  assert.equal(b.readUInt32LE(), 0x464c457f); assert.equal(b[4], 2); assert.equal(b.readUInt16LE(18), cpu);
  for (let i = 0; i < b.readUInt16LE(56); i++) {
    const p = u64(b, 32) + i * b.readUInt16LE(54); if (b.readUInt32LE(p) !== 4) continue;
    const offset = u64(b, p + 8), end = offset + u64(b, p + 32);
    for (let j = offset; j < end;) {
      const length = b.readUInt32LE(j), size = b.readUInt32LE(j + 4), data = j + 12 + align(length);
      assert(data + size <= end);
      if (b.toString('ascii', j + 12, j + 12 + length) === 'NODE_SEA_BLOB\0') return inside(b, data, size);
      j = data + align(size);
    }
  }
  assert.fail('No Node program in the ELF notes.');
}
for (const [arch, cpu] of [['x64', 62], ['arm64', 183]]) {
  const name = `linux-${arch}`;
  if (built(name)) await check(`Linux ${arch} has the program in a note the loader can find`, () => {
    fs.accessSync(file(name), fs.constants.X_OK); elf(fs.readFileSync(file(name)), cpu);
  });
}

await check('the page with the downloads names every file as it is made, and says about how large it is', () => { for (const [, , , name, mb] of DOWNLOADS) { const f = path.join(dist, 'desktop', name); if (!fs.existsSync(f)) continue; const is = fs.statSync(f).size / 1e6; assert(Math.abs(is - mb) <= 1, `${name}: ${is.toFixed(1)} MB, and the page says ${mb}`); } });
if (built('windows-x64.exe')) await check('Windows starts a 64-bit windowed program, with our icons and our program in its resources', () => {
  const b = fs.readFileSync(file('windows-x64.exe')), u = (i) => b.readUInt32LE(i), h = (i) => b.readUInt16LE(i), p = u(60), opt = p + 24;
  assert.equal(h(0), 0x5a4d); assert.equal(u(p), 0x4550); assert.equal(h(p + 4), 0x8664); assert.equal(h(opt), 0x20b); assert.equal(h(opt + 68), 2);
  assert.equal(u64(b, opt + 144), 0); // no stale certificate
  assert(b.includes(Buffer.from('<requestedExecutionLevel level="asInvoker" uiAccess="false"')), 'the app never requests elevation');
  const offset = (address) => {
    for (let i = 0; i < h(p + 6); i++) {
      const s = opt + h(p + 20) + i * 40, delta = address - u(s + 12);
      if (delta >= 0 && delta < u(s + 16)) return u(s + 20) + delta;
    }
    assert.fail('Resource outside the file.');
  };
  const base = offset(u(opt + 128));
  function find(...keys) {
    let dir = base;
    for (const wanted of keys) {
      let next;
      for (let i = 0; i < h(dir + 12) + h(dir + 14); i++) {
        const at = dir + 16 + i * 8, key = u(at), text = base + (key & 0x7fffffff);
        const name = key >>> 31 ? b.toString('utf16le', text + 2, text + 2 + h(text) * 2) : key;
        if (wanted === name) next = base + (u(at + 4) & 0x7fffffff);
      }
      assert(next, `Missing resource ${wanted}.`); dir = next;
    }
    const at = offset(u(dir)); return b.subarray(at, at + u(dir + 4));
  }
  const data = find(10, 'NODE_SEA_BLOB', 0); inside(b, data.byteOffset - b.byteOffset, data.length);
  const group = find(14, 1, 1033); assert.equal(group.readUInt16LE(4), 4);
  for (const [i, size] of [16, 32, 48, 128].entries()) {
    const at = 6 + i * 14; assert.equal(group[at], size); assert.equal(group.readUInt32LE(at + 8), png(size).length);
    assert.deepEqual(find(3, group.readUInt16LE(at + 12), 1033), png(size));
  }
});

await check('Windows uses only this person’s Start menu, Run value and Programs folder, even with a quote in their name', () => {
  const w = layout('win32', 'C:\\Users\\Ana', { LOCALAPPDATA: "D:\\Ana's Files", APPDATA: 'E:\\Apps' });
  const folder = `D:\\Ana's Files\\Programs\\${NAME}`, exe = `${folder}\\${NAME}.exe`, shortcut = `E:\\Apps\\Microsoft\\Windows\\Start Menu\\Programs\\${NAME}.lnk`;
  assert.deepEqual(w, { name: NAME, exe, target: exe, folder, shortcut });
  const head = `$ErrorActionPreference = 'Stop'\n$key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'\n`;
  const link = `$link = (New-Object -ComObject WScript.Shell).CreateShortcut('${shortcut}')
$link.TargetPath = 'D:\\Ana''s Files\\Programs\\${NAME}\\${NAME}.exe'
$link.WorkingDirectory = 'D:\\Ana''s Files\\Programs\\${NAME}'
$link.IconLocation = 'D:\\Ana''s Files\\Programs\\${NAME}\\${NAME}.exe,0'
$link.Save()\n`;
  const off = `if ((Test-Path $key) -and ((Get-Item $key).GetValueNames() -contains '${NAME}')) { Remove-ItemProperty -Path $key -Name '${NAME}' }`;
  assert.equal(windowsMenu(w, false, true), head + link + `if (!(Test-Path $key)) { New-Item -Path $key | Out-Null }
New-ItemProperty -Path $key -Name '${NAME}' -PropertyType String -Value '"D:\\Ana''s Files\\Programs\\${NAME}\\${NAME}.exe" --quiet' -Force | Out-Null`);
  assert.equal(windowsMenu(w, false, false), head + link + off); assert.equal(windowsMenu(w, true, true), head + off);
  assert.equal(windowsCleanup(exe + '.removing-42', folder, 42), `Wait-Process -Id 42 -ErrorAction SilentlyContinue
Remove-Item -LiteralPath 'D:\\Ana''s Files\\Programs\\${NAME}\\${NAME}.exe.removing-42' -Force
[System.IO.Directory]::Delete('D:\\Ana''s Files\\Programs\\${NAME}', $false)`);
  const ran = []; openWindow('http://localhost/', { platform: 'win32', found: [], run: (...a) => { ran.push(a); return {}; } });
  assert.deepEqual(ran[0].slice(0, 2), ['rundll32.exe', ['url.dll,FileProtocolHandler', 'http://localhost/']]);
});

function unzip(zip) {
  const end = zip.length - 22, u = (i) => zip.readUInt32LE(i), h = (i) => zip.readUInt16LE(i), files = new Map();
  assert.equal(u(end), 0x06054b50); assert.equal(h(end + 10), 4);
  for (let i = u(end + 16); i < end; i += 46 + h(i + 28) + h(i + 30) + h(i + 32)) {
    const p = u(i + 42), start = p + 30 + h(p + 26) + h(p + 28), name = zip.toString('utf8', i + 46, i + 46 + h(i + 28));
    assert.equal(u(i), 0x02014b50); assert.equal(u(p), 0x04034b50); assert.equal(zip.toString('utf8', p + 30, p + 30 + h(p + 26)), name);
    const data = inflateRawSync(zip.subarray(start, start + u(i + 20))); assert.equal(data.length, u(i + 24)); assert.equal(crc32(data), u(i + 16));
    assert.equal(h(i + 40), name.includes('/MacOS/') ? 0o100755 : 0o100644); files.set(name, data);
  }
  return files;
}

// Verify from the loader's view, not by asking the signer to repeat itself.
function verify(b, cpu, info, resources, id) {
  const u = (i) => b.readUInt32LE(i), q = (i) => u64(b, i), word = (i) => b.readUInt32BE(i);
  assert.equal(u(0), 0xfeedfacf); assert.equal(u(4), cpu); assert.equal(u(12), 2);
  const segments = new Map(); let sig, i = 32;
  for (let n = 0; n < u(16); n++, i += u(i + 4)) {
    if (u(i) === 0x19) segments.set(b.toString('ascii', i + 8, i + 24).split('\0')[0], i);
    if (u(i) === 0x1d) { assert(!sig); sig = i; }
  }
  assert.equal(i, 32 + u(20)); assert(sig); assert.equal(u(sig + 4), 16);
  const sea = segments.get('NODE_SEA'), link = segments.get('__LINKEDIT'), text = segments.get('__TEXT');
  assert(sea && link && text); assert.equal(u(sea + 64), 1); assert.equal(b.toString('ascii', sea + 72, sea + 88), '__NODE_SEA_BLOB\0');
  assert.equal(u(sea + 120), q(sea + 40)); assert.equal(q(sea + 104), q(sea + 24)); assert.equal(q(sea + 112), q(sea + 48));
  assert(q(sea + 40) + q(sea + 48) <= q(link + 40)); assert.equal(q(link + 40) + q(link + 48), b.length); assert(q(link + 32) >= q(link + 48));
  inside(b, u(sea + 120), q(sea + 112));
  const limit = u(sig + 8), length = u(sig + 12), d = limit + word(limit + 16), req = limit + word(limit + 24), cms = limit + word(limit + 32);
  assert.equal(limit % 16, 0); assert.equal(limit + length, b.length); assert.equal(word(limit), 0xfade0cc0);
  assert.equal(word(limit + 8), 3); assert.equal(word(limit + 12), 0); assert.equal(word(limit + 20), 2); assert.equal(word(limit + 28), 0x10000);
  assert.equal(d, limit + 36); assert.equal(d + word(d + 4), req); assert.equal(word(req), 0xfade0c01); assert.equal(word(req + 4), 12); assert.equal(word(req + 8), 0);
  assert.equal(cms, req + 12); assert.equal(word(cms), 0xfade0b01); assert.equal(word(cms + 4), 8); assert.equal(cms + 8, limit + word(limit + 4));
  assert(b.length - cms - 8 < 16 && b.subarray(cms + 8).every((v) => !v));
  assert.equal(word(d), 0xfade0c02); assert.equal(word(d + 8), 0x20400); assert.equal(word(d + 12), 2); assert.equal(word(d + 24), 3);
  assert.equal(word(d + 32), limit); assert.equal(word(d + 36), 0x2002000c); assert.equal(b.readBigUInt64BE(d + 72), BigInt(q(text + 48))); assert.equal(b.readBigUInt64BE(d + 80), 1n);
  const hashes = d + word(d + 16), pages = word(d + 28); assert.equal(pages, Math.ceil(limit / 4096)); assert.equal(hashes + 32 * pages, req);
  assert.equal(b.toString('utf8', d + word(d + 20), hashes - 96), id + '\0');
  const checkHash = (i, data) => { const at = hashes + i * 32; assert(hash(data).equals(b.subarray(at, at + 32)), `Wrong hash for slot ${i}`); };
  checkHash(-1, info); checkHash(-2, b.subarray(req, cms)); checkHash(-3, resources);
  for (let i = 0; i < pages; i++) checkHash(i, b.subarray(4096 * i, Math.min(limit, 4096 * (i + 1))));
}

const macID = `local.${short}.home`;
for (const [arch, cpu] of [['arm64', 0x100000c], ['x64', 0x1000007]]) {
  const name = `macos-${arch}.zip`;
  if (built(name)) await check(`the Mac ${arch} zip opens as an application and the signature covers the bundle and every page`, () => {
    const zip = fs.readFileSync(file(name)), files = unzip(zip), again = unpacked(zip); assert.deepEqual([...again].map(([f, { data }]) => [f, data.length]), [...files].map(([f, data]) => [f, data.length])); const get = (key) => files.get(`${NAME}.app/Contents/${key}`);
    const info = get('Info.plist'), icon = get(`Resources/${NAME}.icns`), resources = get('_CodeSignature/CodeResources'), b = get(`MacOS/${NAME}`);
    for (const [k, v] of Object.entries({ CFBundleExecutable: NAME, CFBundleIdentifier: macID, CFBundleIconFile: `${NAME}.icns`, CFBundleVersion: VERSION, CFBundlePackageType: 'APPL' })) assert(info.includes(`<key>${k}</key><string>${v}</string>`));
    assert.equal(icon.toString('ascii', 0, 4), 'icns'); assert.equal(icon.toString('ascii', 8, 12), 'ic07'); assert.equal(icon.readUInt32BE(4), icon.length); assert.deepEqual(icon.subarray(16), png(128));
    assert(resources.includes(`<key>Resources/${NAME}.icns</key>`)); for (const how of ['sha256', 'sha1']) assert(resources.includes(hash(icon, how).toString('base64')));
    verify(b, cpu, info, resources, macID);
    b[4096] ^= 1; assert.throws(() => verify(b, cpu, info, resources, macID), /Wrong hash for slot 1/);
  });
}
await check('a Mac installs under Applications for one person and starts without a window at login', () => {
  const home = '/Users/A & B', target = `${home}/Applications/${NAME}.app`, exe = `${target}/Contents/MacOS/${NAME}`;
  assert.deepEqual(layout('darwin', home), { name: NAME, target, exe, agent: `${home}/Library/LaunchAgents/${macID}.plist`,
    login: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${macID}</string>
<key>ProgramArguments</key><array><string>/Users/A &amp; B/Applications/${NAME}.app/Contents/MacOS/${NAME}</string><string>--quiet</string></array>
<key>RunAtLoad</key><true/>
</dict></plist>\n` });
});

async function linuxTests(download) {
  const home = fs.mkdtempSync(path.join(dist, 'test desktop ')), at = (...p) => path.join(home, ...p);
  const env = { HOME: home, PATH: at('bin'), TMPDIR: home, XDG_CONFIG_HOME: at('config'), XDG_DATA_HOME: at('share'), XDG_RUNTIME_DIR: at('run'), XDG_CACHE_HOME: at('cache'), XDG_STATE_HOME: at('state') };
  const where = layout('linux', home, env), installed = where.exe, data = at('.' + short), record = path.join(data, 'desktop.json');
  const run = async (exe, ...args) => (await promisify(execFile)(exe, args, { env, cwd: home, timeout: 4000 })).stdout;
  const script = (name, line) => fs.writeFileSync(at('bin', name), `#!/bin/sh\n${line}\n`, { mode: 0o755 });
  const called = (name) => fs.existsSync(at(name)) ? read(at(name)).trim().split('\n') : [];
  const active = () => fs.existsSync(record) && JSON.parse(read(record)), started = () => until('serving', active, 3000);
  const children = new Set();
  function launch(exe, ...args) {
    const p = spawn(exe, args, { env, cwd: home, stdio: ['ignore', 'ignore', 'pipe'] });
    children.add(p); p.once('exit', () => children.delete(p)); return p;
  }
  function clean() {
    for (const p of children) p.kill('SIGKILL');
    // A replacement is a child of the installer, not of the test. Never trust a stale pid.
    try {
      const pid = active()?.pid;
      if (pid && fs.readlinkSync(`/proc/${pid}/cwd`) === home) process.kill(pid, 'SIGKILL');
    } catch { /* already gone */ }
    fs.rmSync(home, { recursive: true, force: true });
  }
  process.once('exit', clean);
  try {
    fs.mkdirSync(env.PATH); fs.mkdirSync(env.XDG_RUNTIME_DIR, { mode: 0o700 });
    script('chromium', 'echo "$@" >> "$HOME/windows"'); script('xdg-open', 'echo "$@" >> "$HOME/pages"');
    await check('the Windows log appends messages next to the data, not in the program folder', () => {
      const folder = at('custom data'); log(folder, 'test %s', 'message'); log(folder, 123);
      assert.equal(read(path.join(folder, short + '.log')), 'test message\n123\n');
    });
    const port = await freePort(), url = `http://localhost:${port}/`, web = `http://127.0.0.1:${port}/`;
    const json = async (page) => (await fetch(web + page, { signal: AbortSignal.timeout(2000) })).json();
    const old = at('earlier'), [x, y, z] = VERSION.split('.').map(Number), previous = (z ? [x, y, z - 1] : y ? [x, y - 1, 9] : [x - 1, 9, 9]).join('.'); // counted, not cut off: before 0.0.10 comes 0.0.9
    await check('with no options it opens a window and keeps serving after that window closes, even if two copies start together', async () => {
      // Give just the test copy a private default port and a different version, without changing the size of the Node program.
      const b = fs.readFileSync(download), main = elf(b, process.arch === 'x64' ? 62 : 183);
      const source = main.toString().replace(JSON.stringify(VERSION), JSON.stringify(previous).padEnd(VERSION.length + 2)).replace(/port:(\s*)4747/, `port:$1${port}`).replace('--port N  ', '--port N ');
      assert.equal(Buffer.byteLength(source), main.length); main.write(source); fs.writeFileSync(old, b, { mode: 0o755 });
      const a = launch(old), other = launch(old), live = await started();
      assert([a.pid, other.pid].includes(live.pid)); assert.equal(live.url, url);
      await until('both windows', () => called('windows').length === 2, 3000);
      assert.deepEqual(called('windows'), Array(2).fill(`--app=${url} --window-size=1280,860 --user-data-dir=${path.join(data, 'window', 'chromium')} --no-first-run --no-default-browser-check`));
      assert.equal((await json('health')).version, previous);
      assert.match(await run(download, 'status'), /is running at/);
      const first = live.pid === a.pid ? a : other, exit = once(first, 'exit'); first.kill('SIGKILL'); await exit;
      assert.match(await run(download, 'status'), /not running/);
    }, 5000);
    await check('after a crash the same canvas survives install, a live upgrade, stop and uninstall, with no Node or systemd on PATH', async () => {
      const p = launch(old, '--port', String(port), '--name', '--window', '--no-models', '--quiet', '--window');
      await until('a new process', () => active()?.pid === p.pid, 3000);
      await until('a window', () => called('windows').length === 3);
      const before = await json('health'); assert.equal(before.name, '--window');
      assert((await (await fetch(web)).text()).includes(NAME));
      assert.equal((await (await fetch(url + 'pair')).json()).toolFetch, 1);
      assert.equal((await json('pair')).toolFetch, undefined); // only the localhost owner window
      await run(old); await until('second start', () => called('windows').length === 4);
      assert.equal(active().pid, p.pid); assert.equal(called('windows').at(-1), `--app=${url} --window-size=1280,860 --user-data-dir=${path.join(data, 'window', 'chromium')} --no-first-run --no-default-browser-check`);
      // Ana has this canvas open all the while, and goes on working in it.
      const { a: ana } = await begin(); await handOver((await json('pair')).line, await ana.invite({ kind: 'machine', hints: { name: 'Test' } }), { limit: 2500 }); ana.home = holder(ana, `ws://127.0.0.1:${port}`, { wait: 60 });
      await ana.set({ 'task:1': { title: 'before' } }); await until('canvas kept', () => ana.home.saved && ana.everyone().some((x) => x.machine), 3000);
      const canvas = path.join(data, 'canvases', ana.address + '.space');
      const kept = read(canvas); assert.match(await run(old, 'install'), /Installed/);
      assert.deepEqual(await json('health'), before); const was = active().pid; assert.notEqual(was, p.pid);
      assert.equal(fs.readlinkSync(`/proc/${was}/exe`), installed);
      assert.equal(installed, at('.local/bin', short)); assert.equal(read(where.menu), where.entry); assert.equal(read(where.autostart), where.login);
      assert(!fs.existsSync(where.unit)); assert.deepEqual(fs.readFileSync(where.icon), png(128));
      assert(where.entry.includes(`Exec="${installed}"\nIcon=${where.icon}\n`)); assert(where.login.includes(`Exec="${installed}" --quiet`));
      // A visitor who hasn't yet asked for a canvas must not stall the upgrade.
      const waiting = new WebSocket(`ws://127.0.0.1:${port}`); await once(waiting, 'message');
      await run(download, 'install', '--no-login'); assert(!fs.existsSync(where.autostart)); assert(!fs.existsSync(where.unit));
      assert.notEqual(active().pid, was); assert.equal(called('windows').length, 4);
      assert.deepEqual(await json('health'), { ...before, version: VERSION }); assert(read(canvas).startsWith(kept));
      assert.equal(fs.readlinkSync(`/proc/${active().pid}/exe`), installed);
      const notices = await (await fetch(web + 'licenses.txt')).text();
      assert(notices.startsWith(`${NAME} ${VERSION} — Apache License, Version 2.0 (Apache-2.0)`));
      assert(notices.includes(read(path.join(dist, '../vendor/wasm-spindle/licenses/Spindle.txt')).trim()));
      const size = fs.statSync(canvas).size; await ana.set({ 'task:2': { title: 'after' } }); await until('kept by the new one', () => ana.home.state === 'open' && ana.home.saved && fs.statSync(canvas).size > size, 5000); await ana.close();
      assert((await run(installed, 'status')).includes(url)); assert((await run(installed, '--help')).includes('--model')); assert.equal((await run(installed, '--version')).trim(), `${NAME} ${VERSION}`);
      // If the menu cannot be replaced, the old version must be put back and started again.
      fs.mkdirSync(where.menu + '.new'); await assert.rejects(run(old, 'install')); fs.rmdirSync(where.menu + '.new');
      assert.deepEqual(await json('health'), { ...before, version: VERSION }); assert(read(canvas).startsWith(kept));
      fs.rmSync(at('bin/chromium')); fs.writeFileSync(at('bin/google-chrome'), 'not executable', { mode: 0o600 });
      await run(installed, '--window'); await until('fallback to the usual browser', () => called('pages').length, 2000);
      assert.deepEqual(called('pages'), [url]); assert.match(await run(installed, 'stop'), /Stopped/);
      assert(!active()); await assert.rejects(json('health')); assert.match(await run(installed, 'status'), /not running/);
      assert((await run(installed, 'uninstall')).includes(data)); assert(read(canvas).startsWith(kept));
      for (const f of [where.menu, where.icon, where.unit, where.autostart, installed, installed + '.previous', installed + '.installing']) assert(!fs.existsSync(f), f);
    }, 10_000);
    await check('what goes wrong after a double-click is said in a window, for nobody sees a console then', async () => {
      const other = at('broken'); fs.mkdirSync(path.join(other, '.' + short), { recursive: true }); script('chromium', 'echo "$@" >> "$HOME/windows"'); fs.writeFileSync(path.join(other, '.' + short, 'home.json'), 'x<y'); fs.chmodSync(at('bin', 'chromium'), 0o644); await assert.rejects(promisify(execFile)(download, [], { env: { ...env, HOME: other }, cwd: home, timeout: 4000 }), /cannot be read/);
      const page = await until('a page that says so', () => fs.existsSync(path.join(other, 'pages')) && read(path.join(other, 'pages')).trim(), 2000); assert.match(page, /^file:\/\/.*\/problem\.html$/, 'the browser there cannot be run'); fs.chmodSync(at('bin', 'chromium'), 0o755); await assert.rejects(promisify(execFile)(download, [], { env: { ...env, HOME: other }, cwd: home, timeout: 4000 }), /cannot be read/);
      await until('a window that says so', () => fs.existsSync(path.join(other, 'windows')), 2000); const said = decodeURIComponent(read(path.join(other, 'windows')).split('utf-8,')[1]); assert.match(said, /could not start/); assert.match(said, /home\.json cannot be read/); await assert.rejects(promisify(execFile)(download, ['--quiet'], { env: { ...env, HOME: other }, cwd: home, timeout: 4000 }), /cannot be read/); assert.equal(read(path.join(other, 'windows')).trim().split('\n').length, 1, 'at a console, words are enough');
    });
    await check('a newer file that is opened takes the place of the older one that still runs, with the same options, and never the other way round', async () => {
      const given = ['--port', String(port), '--no-models', '--quiet'], windows = called('windows').length, p = launch(old, ...given); await until('the older one', () => active()?.pid === p.pid, 3000);
      const was = await json('health'), exit = once(p, 'exit'); assert.equal(was.version, previous); await run(download); await exit;
      const now = active(); assert.deepEqual(now.args, given); assert.deepEqual(await json('health'), { ...was, version: VERSION }); await until('its window', () => called('windows').length === windows + 1);
      await run(old); assert.equal(active().pid, now.pid); await until('a window of the newer one', () => called('windows').length === windows + 2); await run(old, ...given); assert.equal(active().pid, now.pid);
      await run(download, 'stop'); const q = launch(old, ...given); await until('the older one again', () => active()?.pid === q.pid, 3000);
      const gone = once(q, 'exit'), r = launch(download, '--port', String(port), '--no-models', '--quiet', '--local'); await gone; await until('the newer one, in the terminal it was started in', () => active()?.pid === r.pid, 3000);
      assert.deepEqual(active().args.at(-1), '--local'); assert.equal((await json('health')).version, VERSION); assert.equal(called('windows').length, windows + 2); const end = once(r, 'exit'); await run(download, 'stop'); await end;
    }, 10_000);
    await check('opening a newer build of the same version upgrades a legacy Desktop once, keeping its options', async () => {
      const given = ['--port', String(port), '--local', '--quiet'];
      const p = launch(download, ...given); await until('first build', () => active()?.pid === p.pid, 3000);
      try {
        const { revision, ...legacy } = active();
        fs.writeFileSync(record, JSON.stringify(legacy)); // previous builds had only the release number
        await run(download);
        const previous = active(); assert.notEqual(previous.pid, p.pid); assert(previous.revision > 2);
        fs.writeFileSync(record, JSON.stringify({ ...previous, revision: previous.revision - 1 }));
        await run(download);
        const now = active(); assert.notEqual(now.pid, previous.pid); assert.equal(now.revision, previous.revision);
        assert.deepEqual(now.args, given); assert.equal(now.url, url);
        await run(download); assert.equal(active().pid, now.pid);
        fs.writeFileSync(record, JSON.stringify({ ...now, revision: now.revision + 1 }));
        await run(download); assert.equal(active().pid, now.pid, 'do not go backwards');
      } finally { await run(download, 'stop'); }
    });
    await check('a second data folder has its own status and stop, without taking unrelated files', async () => {
      const other = at('other'); fs.mkdirSync(other); fs.writeFileSync(path.join(other, 'stop'), 'keep');
      const p = launch(download, '--dir', other, '--port', String(port), '--no-models', '--quiet');
      await until('custom folder', () => fs.existsSync(path.join(other, 'desktop.json')), 2000);
      assert((await run(download, 'status', '--dir', other)).includes(url)); assert.match(await run(download, 'status'), /not running/);
      const exit = once(p, 'exit'); await run(download, 'stop', '--dir', other); await exit;
      assert.equal(read(path.join(other, 'stop')), 'keep');
    }, 4000);
    await check('an interrupted install can be retried and only the user service is enabled or removed', async () => {
      script('systemctl', 'echo "$@" >> "$HOME/units"');
      fs.writeFileSync(installed + '.previous', 'old'); fs.writeFileSync(installed + '.installing', 'part');
      await run(download, 'install'); assert(!fs.existsSync(where.autostart)); assert.equal(read(where.unit), where.service);
      assert(where.service.includes(`ExecStart="${installed}" --quiet\n`)); assert(called('units').includes(`--user enable ${short}.service`));
      await run(installed, 'uninstall'); assert(called('units').includes(`--user disable ${short}.service`));
      assert(called('units').every((s) => s.startsWith('--user '))); assert(!fs.existsSync(where.unit));
      for (const dir of [at('.local'), env.XDG_CONFIG_HOME, env.XDG_DATA_HOME]) {
        const remains = fs.readdirSync(dir, { recursive: true }).filter((f) => !fs.lstatSync(path.join(dir, f)).isDirectory());
        assert.deepEqual(remains, []);
      }
      assert.deepEqual(browsers({ platform: 'linux', env, there: (f) => /\/(brave|microsoft-edge-stable)$/.test(f) }), [at('bin/microsoft-edge-stable'), at('bin/brave')]);
      await assert.rejects(run(download, 'install', '--bogus'), /no option/);
    }, 4000);
    await check('installed where there is one with the name it had before, it takes its place: it goes on with the same folder, and nothing of the old one is left', async () => {
      const [earlier] = EARLIER, other = at('renamed'), own = { ...env, HOME: other, XDG_CONFIG_HOME: path.join(other, 'config'), XDG_DATA_HOME: path.join(other, 'share') }, was = layout('linux', other, own, earlier), now = layout('linux', other, own), folder = path.join(other, '.' + earlier.toLowerCase());
      const go = async (exe, ...args) => (await promisify(execFile)(exe, args, { env: own, cwd: home, timeout: 6000 })).stdout, there = () => { try { return JSON.parse(read(path.join(folder, 'desktop.json'))); } catch { return null; } };
      for (const f of [was.exe, was.menu, was.icon, was.unit]) fs.mkdirSync(path.dirname(f), { recursive: true }); for (const f of [was.menu, was.icon, was.unit]) fs.writeFileSync(f, 'old'); fs.copyFileSync(old, was.exe);
      const p = spawn(was.exe, ['--dir', folder, '--port', String(port), '--no-models', '--quiet'], { env: own, cwd: home, stdio: 'ignore' }), exit = once(p, 'exit'); children.add(p); await until('the old one', () => there()?.pid === p.pid, 3000); const before = await json('health');
      try {
        assert((await go(download, 'install')).includes(now.exe)); await exit; assert.deepEqual(await json('health'), { ...before, version: VERSION }); assert.equal(fs.readlinkSync(`/proc/${there().pid}/exe`), now.exe);
        for (const f of [was.exe, was.menu, was.icon, was.unit, was.autostart, path.join(other, '.' + short)]) assert(!fs.existsSync(f), f); for (const f of [now.exe, now.menu, now.icon]) assert(fs.existsSync(f), f); assert(read(path.join(other, 'units')).includes(`--user disable ${path.basename(was.unit)}`));
        assert.match(await go(now.exe, 'status'), /is running at/, 'it knows that folder by itself'); assert((await go(now.exe, '--help')).includes(`(default ~/.${earlier.toLowerCase()})`)); assert((await go(now.exe, 'uninstall')).includes(folder)); assert(fs.existsSync(path.join(folder, 'home.json')));
      } finally { try { const pid = there()?.pid; if (pid && fs.readlinkSync(`/proc/${pid}/cwd`) === home) process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
    }, 15_000);
  } finally { process.removeListener('exit', clean); clean(); }
}

const linux = `linux-${process.arch}`;
if (process.platform === 'linux' && built(linux)) await linuxTests(file(linux));
else console.log('  (no Linux download for this computer)');
done();
