// The trusted canvas and the desktop program validate the same small wire format.
// Never pass a tool's options through to the Node HTTP client.
import { isNear } from './near.mjs';

export const TOOL_BODY = 1_000_000, TOOL_BYTES = 25_000_000, TOOL_SLOTS = 4;
export const desktopSite = (u) => /^https?:$/.test(u.protocol) && !u.port && !isNear(u.hostname) && !/\.arpa\.?$/.test(u.hostname);
const fields = new Set(['accept', 'accept-language', 'content-type', 'if-modified-since', 'if-none-match', 'range', 'authorization', 'x-api-key']);
const size = (s) => new TextEncoder().encode(s).length;

export function toolRequest({ url, method, headers = {}, body }) {
  if (typeof url !== 'string' || url.length > 8192) throw Error('Use a shorter web address.');
  const u = new URL(url);
  if (!desktopSite(u) || u.username || u.password || u.href.includes('#') || u.href !== url)
    throw Error('Use a public web address without a login.');
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw Error('Desktop does not support that request method.');
  if (body != null && (typeof body !== 'string' || method === 'GET' || method === 'HEAD' || size(body) > TOOL_BODY))
    throw Error('Use a text body up to 1 MB, and no body for GET or HEAD.');
  if (!headers || Object.getPrototypeOf(headers) !== Object.prototype) throw Error('Use plain request headers.');
  const clean = {};
  for (const [key, value] of Object.entries(headers)) {
    const name = key.toLowerCase();
    if (!fields.has(name) || Object.hasOwn(clean, name) || typeof value !== 'string' || /[^ -~]/.test(value))
      throw Error('Desktop cannot send one of these headers. Check the tool’s request.');
    clean[name] = value;
  }
  if (size(JSON.stringify(clean)) > 8192) throw Error('Use smaller request headers.');
  if (u.protocol === 'http:' && (!['GET', 'HEAD'].includes(method) || Object.keys(clean).length))
    throw Error('Use HTTPS to send data or custom headers from desktop.');
  return { url, method, headers: clean, body: body ?? undefined };
}
