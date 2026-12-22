/** How a page that runs a piece is answered, wherever it is served from: no connection of any kind, an origin of its own, and in
 * Chrome (137 and later) a process of its own, so a piece that hangs or misbehaves cannot hold up the others or read their memory. */
export const FRAME_CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:; style-src 'unsafe-inline' blob: data:; img-src blob: data:; font-src blob: data:; media-src blob: data:; worker-src blob: data:; connect-src blob: data:; form-action 'none'; base-uri 'none'";
export const FRAME_HEADERS = { 'content-security-policy': `sandbox allow-scripts allow-forms; ${FRAME_CSP}`, 'connection-allowlist': '()', 'document-isolation-policy': 'isolate-and-credentialless' };
/** The page around them. */
export const PAGE_CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src * data: blob:; frame-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'";
/** It is asked for under a name that changes with what is in it, so a browser may keep it for good. It has to: what a page keeps for later is never used for a sealed frame. */
export const FRAME_KEPT = { 'cache-control': 'public, max-age=31536000, immutable' };
/** The same for a web host. One that takes no wishes for headers is sealed by what stands in the pages. While it is being tried out, search engines are asked to leave it alone. */
const HOST = [['/*', { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin', 'X-Robots-Tag': 'noindex' }], ...['/', '/index.html'].map((at) => [at, { 'Content-Security-Policy': PAGE_CSP }]), ...['/frame', '/frame.html'].map((at) => [at, { ...FRAME_HEADERS, ...FRAME_KEPT }]), ['/part-*', FRAME_KEPT]];
/** As the file `_headers`, which Cloudflare Pages, Netlify and others read. */
export const HOST_FILE = HOST.map(([at, all]) => [at, ...Object.entries(all).map(([k, v]) => `  ${k}: ${v}`)].join('\n')).join('\n') + '\n';
/** As `vercel.json`. `site` is where people should find it: whoever comes by the host's own address is sent there, for a browser keeps what somebody made under one address and not under the other. */
export const vercelFile = (site) => JSON.stringify({ $schema: 'https://openapi.vercel.sh/vercel.json', framework: null, buildCommand: null, installCommand: null, outputDirectory: '.', headers: HOST.map(([at, all]) => ({ source: at.replace('*', '(.*)'), headers: Object.entries(all).map(([key, value]) => ({ key, value })) })), ...(site && { redirects: [{ source: '/(.*)', has: [{ type: 'host', value: '.*\\.vercel\\.app' }], destination: `${site}/$1`, permanent: false }] }) }, null, 2) + '\n';
