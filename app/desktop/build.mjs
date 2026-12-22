// The one-file programs: an official Node for each system, with ours put in. Of those, only the one for this computer runs.
// Without a snapshot or compiled code the same program travels to all five systems.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild'; import postject from 'postject';
import { nodeFor, version } from './node.mjs'; import { NAME } from '../src/name.mjs'; import { app } from './mac.mjs'; import { windows } from './windows.mjs';

const fuse = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const systems = ['linux-x64', 'linux-arm64', 'win-x64', 'darwin-arm64', 'darwin-x64'];

export async function desktop(out, small) {
  const dir = path.join(out, 'desktop'), work = fs.mkdtempSync(path.join(out, '.desktop-'));
  const why = new Map(), found = new Map(await Promise.all(systems.map(async (s) => [s, await nodeFor(path.join(out, 'node'), s).catch((e) => { why.set(s, e.message); return null; })])));
  const host = found.get(`${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`);
  const icons = [16, 32, 48, 128].map((size) => fs.readFileSync(new URL(`../src/extension/icons/icon-${size}.png`, import.meta.url)));
  try {
    fs.mkdirSync(dir, { recursive: true }); let blob;
    for (const system of systems) {
      const mac = system.startsWith('darwin'), win = system.startsWith('win');
      const name = `${NAME.toLowerCase()}-${system.replace('darwin', 'macos').replace('win-', 'windows-')}${mac ? '.zip' : win ? '.exe' : ''}`;
      const dest = path.join(dir, name), file = path.join(work, name);
      if (!found.get(system)) { fs.rmSync(dest, { force: true }); console.warn(`Left out ${name}: ${why.get(system)}`); continue; }
      if (!blob) {
        if (!host && process.version !== version) throw Error(`Building the downloads needs Node ${version} on this computer.`);
        await esbuild.build({ ...small, entryPoints: [path.join(import.meta.dirname, 'main.mjs')], outfile: path.join(work, 'main.cjs'),
          target: 'node22', platform: 'node', format: 'cjs', define: { 'import.meta.url': 'undefined' }, loader: { ...small.loader, '.png': 'binary' } });
        fs.writeFileSync(path.join(work, 'sea.json'), JSON.stringify({ main: 'main.cjs', output: 'main.blob', disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false, execArgv: ['--disable-warning=ExperimentalWarning'] }));
        execFileSync(host ?? process.execPath, ['--experimental-sea-config', 'sea.json'], { cwd: work });
        blob = fs.readFileSync(path.join(work, 'main.blob'));
      }
      if (win) fs.writeFileSync(file, windows(fs.readFileSync(found.get(system)), icons));
      else fs.copyFileSync(found.get(system), file);
      await postject.inject(file, 'NODE_SEA_BLOB', blob, { sentinelFuse: fuse, machoSegmentName: 'NODE_SEA' });
      if (mac) fs.writeFileSync(file, app(fs.readFileSync(file), icons.at(-1)));
      fs.chmodSync(file, mac || win ? 0o644 : 0o755); fs.renameSync(file, dest);
      console.log(`Made ${name}`);
    }
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
