/** How a page that runs a piece is answered, wherever it is served from: no connection of any kind, an origin of its own, and in
 * Chrome (137 and later) a process of its own, so a piece that hangs or misbehaves cannot hold up the others or read their memory. */
export const FRAME_CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:; style-src 'unsafe-inline' blob: data:; img-src blob: data:; font-src blob: data:; media-src blob: data:; worker-src blob: data:; connect-src blob: data:; form-action 'none'; base-uri 'none'";
export const FRAME_HEADERS = { 'content-security-policy': `sandbox allow-scripts allow-forms; ${FRAME_CSP}`, 'connection-allowlist': '()', 'document-isolation-policy': 'isolate-and-credentialless' };
