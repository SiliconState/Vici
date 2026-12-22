// zstd for the wasm Linux: its files and kernel are compressed with zstd and decompressed
// with its own standalone WebAssembly decoder (wasm-linux/zstd.wasm, zero imports, BSD-3-Clause
// zstddeclib). For backward compatibility, a v86.wasm module is still accepted if passed.

/** A decoder: `(size, bytes) => ArrayBuffer`, `size` being what the bytes decompress to
 * (v86's filesystem storage calls it so). `wasm`: zstd.wasm (or legacy v86.wasm) bytes or module. */
export async function zstdDecoder(wasm) {
  const module = wasm instanceof WebAssembly.Module ? wasm : await WebAssembly.compile(wasm);
  const exportNames = new Set(WebAssembly.Module.exports(module).map((e) => e.name));
  if (exportNames.has('zstd_decompress')) {
    const { exports } = await WebAssembly.instantiate(module, {});
    return (size, bytes) => {
      if (!Number.isSafeInteger(size) || size < 0 || size > 0x7fffffff) {
        throw new RangeError(`zstd: invalid target size ${size}`);
      }
      const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      exports.zstd_reset();
      const src = exports.zstd_alloc(input.length) >>> 0;
      const dst = exports.zstd_alloc(size) >>> 0;
      if (!src || !dst) throw new Error('zstd: out of memory');
      new Uint8Array(exports.memory.buffer, src, input.length).set(input);
      const got = exports.zstd_decompress(dst, size, src, input.length);
      if (got < 0 || got !== size) throw new Error(`zstd: decompress failed (${got}, expected ${size})`);
      return exports.memory.buffer.slice(dst, dst + got);
    };
  }
  const env = {};
  for (const { name, kind } of WebAssembly.Module.imports(module)) {
    if (kind === 'function') env[name] = () => { throw new Error(`zstd: v86's ${name} was called`); };
  }
  env.__indirect_function_table = new WebAssembly.Table({ element: 'anyfunc', initial: 1024 });
  const { exports } = await WebAssembly.instantiate(module, { env });
  return (size, bytes) => {
    const context = exports.zstd_create_ctx(bytes.length);
    try {
      new Uint8Array(exports.memory.buffer).set(bytes, exports.zstd_get_src_ptr(context) >>> 0);
      const at = exports.zstd_read(context, size) >>> 0;
      const out = exports.memory.buffer.slice(at, at + size);
      exports.zstd_read_free(at, size);
      return out;
    } finally {
      exports.zstd_free_ctx(context);
    }
  };
}

/** The size a zstd frame says it decompresses to (its Frame_Content_Size), or null when
 * it does not say. */
export function contentSize(bytes) {
  if (bytes.length < 6 || bytes[0] !== 0x28 || bytes[1] !== 0xb5 || bytes[2] !== 0x2f || bytes[3] !== 0xfd) return null;
  const descriptor = bytes[4];
  const single = (descriptor >> 5) & 1;
  const fieldSize = [single ? 1 : 0, 2, 4, 8][descriptor >> 6];
  if (!fieldSize) return null;
  const at = 5 + (single ? 0 : 1) + [0, 1, 2, 4][descriptor & 3];
  if (bytes.length < at + fieldSize) return null;
  let size = 0;
  for (let i = fieldSize - 1; i >= 0; i--) size = size * 256 + bytes[at + i];
  return fieldSize === 2 ? size + 256 : size;
}
