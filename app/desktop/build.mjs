// Unpack the official archives as dist/node/node-v22.22.1-<system>-<cpu>/{bin/node,node.exe}.
// Only the host copy runs. Without a snapshot or compiled code the same program travels to all five systems.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild'; import postject from 'postject';
import { NAME } from '../src/name.mjs'; import { app } from './mac.mjs'; import { windows } from './windows.mjs';

const version = 'v22.22.1', fuse = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const systems = ['linux-x64', 'linux-arm64', 'win-x64', 'darwin-arm64', 'darwin-x64'];

export async function desktop(out, small) {
  const dir = path.join(out, 'desktop'), work = fs.mkdtempSync(path.join(out, '.desktop-'));
  const node = (target) => path.join(out, 'node', `node-${version}-${target}`, target.startsWith('win') ? 'node.exe' : 'bin/node');
  const host = node(`${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`);
  const icons = [16, 32, 48, 128].map((size) => fs.readFileSync(new URL(`../src/extension/icons/icon-${size}.png`, import.meta.url)));
  try {
    fs.mkdirSync(dir, { recursive: true }); let blob;
    for (const system of systems) {
      const mac = system.startsWith('darwin'), win = system.startsWith('win');
      const name = `${NAME.toLowerCase()}-${system.replace('darwin', 'macos').replace('win-', 'windows-')}${mac ? '.zip' : win ? '.exe' : ''}`;
      const dest = path.join(dir, name), file = path.join(work, name);
      if (!fs.existsSync(node(system))) {
        fs.rmSync(dest, { force: true }); console.warn(`Skipping ${name}: missing ${node(system)}`); continue;
      }
      if (!blob) {
        if (!fs.existsSync(host) && process.version !== version) throw Error(`Building the downloads needs Node ${version} on this computer.`);
        await esbuild.build({ ...small, entryPoints: [path.join(import.meta.dirname, 'main.mjs')], outfile: path.join(work, 'main.cjs'),
          target: 'node22', platform: 'node', format: 'cjs', define: { 'import.meta.url': 'undefined' }, loader: { ...small.loader, '.png': 'binary' } });
        fs.writeFileSync(path.join(work, 'sea.json'), JSON.stringify({ main: 'main.cjs', output: 'main.blob', disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false, execArgv: ['--disable-warning=ExperimentalWarning'] }));
        execFileSync(fs.existsSync(host) ? host : process.execPath, ['--experimental-sea-config', 'sea.json'], { cwd: work });
        blob = fs.readFileSync(path.join(work, 'main.blob'));
      }
      if (win) fs.writeFileSync(file, windows(fs.readFileSync(node(system)), icons));
      else fs.copyFileSync(node(system), file);
      await postject.inject(file, 'NODE_SEA_BLOB', blob, { sentinelFuse: fuse, machoSegmentName: 'NODE_SEA' });
      if (mac) fs.writeFileSync(file, app(fs.readFileSync(file), icons.at(-1)));
      fs.chmodSync(file, mac || win ? 0o644 : 0o755); fs.renameSync(file, dest);
      console.log(`Made ${name}`);
    }
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
