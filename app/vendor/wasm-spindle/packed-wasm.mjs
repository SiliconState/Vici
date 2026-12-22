// Browser builds pack the modules and indexes; the SDK and source images stay raw.
async function unpack(path, type = 'application/wasm') {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip')), {
    headers: { 'Content-Type': type },
  });
}

export const compileEngine = () => WebAssembly.compileStreaming(unpack('./web/spindle_embed_bg.wasm.gz'));
export const wasmIndex = async () => (await unpack('./wasm-linux/fs.json.gz', 'application/json')).json();
export const zstdWasm = () => unpack('./wasm-linux/zstd.wasm.gz');
