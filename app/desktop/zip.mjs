// A Mac download needs the Unix execute bit, even when built on a PC. These few files fit in a plain zip.
import { crc32, deflateRawSync } from 'node:zlib';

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
