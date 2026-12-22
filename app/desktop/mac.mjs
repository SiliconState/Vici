// The Mac signs the whole file, including the record that says where the signature will go.
import { createHash } from 'node:crypto';
import { NAME, VERSION } from '../src/name.mjs';
import { id, plist } from '../src/home/install.mjs';
import { zip } from './zip.mjs';

const digest = (b, how = 'sha256') => createHash(how).update(b).digest();
const round = (n, by) => Math.ceil(n / by) * by;
const words = (...values) => { const b = Buffer.alloc(4 * values.length); values.forEach((v, i) => b.writeUInt32BE(v, i * 4)); return b; };

function sign(b, info, resources) {
  if (b.readUInt32LE() !== 0xfeedfacf) throw Error('Expected a 64-bit Mac program.');
  const count = b.readUInt32LE(16), end = 32 + b.readUInt32LE(20);
  let link, text;
  for (let i = 32; i < end; i += b.readUInt32LE(i + 4)) {
    if (b.readUInt32LE(i) === 0x1d) throw Error('The old signature is still there.');
    if (b.readUInt32LE(i) !== 0x19) continue;
    const name = b.toString('ascii', i + 8, i + 24).split('\0')[0];
    if (name === '__LINKEDIT') link = i;
    if (name === '__TEXT') text = i;
  }
  if (!link || !text || b.readUInt32LE(text + 72 + 48) < end + 16 || Number(b.readBigUInt64LE(link + 40) + b.readBigUInt64LE(link + 48)) !== b.length) throw Error('No room for a Mac signature.');

  // Three hashes before page zero bind the bundle to this program. No certificate, no rights requested.
  const limit = round(b.length, 16), pages = Math.ceil(limit / 4096), name = Buffer.from(id + '\0');
  const requirements = words(0xfade0c01, 12, 0), cms = words(0xfade0b01, 8);
  const hashes = 88 + name.length + 3 * 32, directory = Buffer.alloc(hashes + 32 * pages);
  words(0xfade0c02, directory.length, 0x20400, 2, hashes, 88, 3, pages, limit, 0x2002000c).copy(directory);
  directory.writeBigUInt64BE(b.readBigUInt64LE(text + 48), 72); directory.writeBigUInt64BE(1n, 80);
  name.copy(directory, 88);
  for (const [i, part] of [info, requirements, resources].entries()) digest(part).copy(directory, hashes - (i + 1) * 32);
  const length = 36 + directory.length + requirements.length + cms.length;
  const header = words(0xfade0cc0, length, 3, 0, 36, 2, 36 + directory.length, 0x10000, length - cms.length);
  const total = round(length, 16), size = limit + total - Number(b.readBigUInt64LE(link + 40));
  b.writeUInt32LE(count + 1, 16); b.writeUInt32LE(end + 16 - 32, 20);
  b.writeUInt32LE(0x1d, end); b.writeUInt32LE(16, end + 4); b.writeUInt32LE(limit, end + 8); b.writeUInt32LE(total, end + 12);
  b.writeBigUInt64LE(BigInt(round(size, 16384)), link + 32); b.writeBigUInt64LE(BigInt(size), link + 48);
  const signed = Buffer.concat([b, Buffer.alloc(limit - b.length), header, directory, requirements, cms, Buffer.alloc(total - length)]);
  for (let i = 0; i < pages; i++) digest(signed.subarray(i * 4096, Math.min(limit, (i + 1) * 4096))).copy(signed, limit + 36 + hashes + i * 32);
  return signed;
}

export function app(program, png) {
  const icon = Buffer.concat([Buffer.from('icns'), words(png.length + 16), Buffer.from('ic07'), words(png.length + 8), png]);
  const info = Buffer.from(plist({ CFBundleExecutable: NAME, CFBundleName: NAME, CFBundleDisplayName: NAME, CFBundleIconFile: `${NAME}.icns`, CFBundleIdentifier: id,
    CFBundlePackageType: 'APPL', CFBundleInfoDictionaryVersion: '6.0', CFBundleShortVersionString: VERSION, CFBundleVersion: VERSION, LSUIElement: true }));
  const file = `Resources/${NAME}.icns`;
  const resources = Buffer.from(plist({ files: { [file]: digest(icon, 'sha1') }, files2: { [file]: { hash2: digest(icon) } },
    rules: { '^Resources/': true }, rules2: { '^.*': true, '^Info\\.plist$': { omit: true, weight: 10 }, '^Resources/': { weight: 20 } } }));
  const base = `${NAME}.app/Contents/`;
  return zip([[base + 'Info.plist', info], [base + file, icon], [base + '_CodeSignature/CodeResources', resources], [base + 'MacOS/' + NAME, sign(program, info, resources), 0o755]]);
}
