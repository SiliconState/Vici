// A Mac download needs the Unix execute bit, even when built on a PC. These few files fit in a plain zip.
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

export function zip(files) {
  const body = [], index = []; let offset = 0, size = 0;
  for (const [file, data, mode = 0o644] of files) {
    const name = Buffer.from(file), compressed = deflateRawSync(data, { level: 6 });
    const local = Buffer.alloc(30), central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); // UTF-8
    local.writeUInt16LE(8, 8); local.writeUInt16LE(33, 12); // 1 January 1980, so the date never depends on the build machine
    local.writeUInt32LE(crc32(data), 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(0x0314, 4); local.copy(central, 6, 4);
    central.writeUInt32LE((0o100000 + mode) * 65536, 38); central.writeUInt32LE(offset, 42);
    body.push(local, name, compressed); index.push(central, name);
    offset += local.length + name.length + compressed.length; size += central.length + name.length;
  }
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, ...index, end]);
}

/** What is in such a zip again: the name of each file, with { data, mode }. It reads the zips made above, and checks that every one is whole. */
export function unzip(zip) {
  const end = zip.length - 22, u = (i) => zip.readUInt32LE(i), h = (i) => zip.readUInt16LE(i), files = new Map(), broken = () => Error('That zip is not whole.'); if (end < 0 || u(end) !== 0x06054b50) throw broken();
  for (let i = u(end + 16); i < end; i += 46 + h(i + 28) + h(i + 30) + h(i + 32)) {
    const p = u(i + 42), start = p + 30 + h(p + 26) + h(p + 28), name = zip.toString('utf8', i + 46, i + 46 + h(i + 28)); if (u(i) !== 0x02014b50 || u(p) !== 0x04034b50 || zip.toString('utf8', p + 30, p + 30 + h(p + 26)) !== name) throw broken();
    const data = inflateRawSync(zip.subarray(start, start + u(i + 20))); if (data.length !== u(i + 24) || crc32(data) !== u(i + 16)) throw broken(); files.set(name, { data, mode: h(i + 40) });
  }
  if (files.size !== h(end + 10)) throw broken(); return files;
}
