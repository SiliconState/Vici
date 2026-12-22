// Node's signature belongs to Node, not to the application that replaces it. Leaving it in the header also
// makes Windows look for a certificate at the very place where postject puts the program.
export function windows(b, icons) {
  const pe = b.readUInt32LE(60), opt = pe + 24, u = (i) => b.readUInt32LE(i), short = (i) => b.readUInt16LE(i);
  if (u(pe) !== 0x4550 || short(opt) !== 0x20b) throw Error('Expected a 64-bit Windows program.');
  const cert = u(opt + 144);
  if (cert && cert + u(opt + 148) !== b.length) throw Error('Unexpected Windows certificate.');
  b.fill(0, opt + 144, opt + 152); b.writeUInt32LE(0, opt + 64); b.writeUInt16LE(2, opt + 68); // GUI, no console

  // Keep the manifest and version information. The Start menu takes the first icon group from the executable.
  const rva = u(opt + 128);
  let base;
  for (let i = 0; i < short(pe + 6); i++) {
    const section = opt + short(pe + 20) + i * 40;
    if (u(section + 12) === rva) base = u(section + 20);
  }
  function entry(dir, id) {
    for (let i = 0; i < short(dir + 12) + short(dir + 14); i++) {
      const at = dir + 16 + 8 * i;
      if (!id || u(at) === id) return base + (u(at + 4) & 0x7fffffff);
    }
    throw Error('No such Windows resource.');
  }
  function replace(type, number, data) {
    const record = entry(entry(entry(base, type), number)), at = base + u(record) - rva;
    if (u(record + 4) < data.length) throw Error('The Windows icon does not fit.');
    data.copy(b, at); b.writeUInt32LE(data.length, record + 4);
  }
  const group = Buffer.alloc(6 + 14 * icons.length); group.writeUInt16LE(1, 2); group.writeUInt16LE(icons.length, 4);
  for (const [i, png] of icons.entries()) {
    const at = 6 + 14 * i, size = png.readUInt32BE(16), number = i + 1;
    replace(3, number, png); group[at] = group[at + 1] = size;
    group.writeUInt16LE(1, at + 4); group.writeUInt16LE(32, at + 6); group.writeUInt32LE(png.length, at + 8); group.writeUInt16LE(number, at + 12);
  }
  replace(14, 1, group);
  return cert ? b.subarray(0, cert) : b;
}
