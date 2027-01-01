// Outbound requests from the trusted local window only. No ambient credentials,
// proxies, redirects, socket reuse or retries. Never serve remote HTML as ours.
import http from 'node:http';
import https from 'node:https';
import { NAME, VERSION } from '../name.mjs';
import { publicConnection } from './web.mjs';
import { TOOL_BODY, TOOL_BYTES, TOOL_SLOTS, toolRequest } from '../core/tool-request.mjs';
import { desktopInput } from './desktop.mjs';

function stop(status) { throw Object.assign(Error('Desktop request stopped'), { status }); }

const visible = ['content-type', 'content-length', 'content-language', 'content-range', 'cache-control', 'etag', 'expires', 'last-modified', 'retry-after'];
async function receive(reply, method) {
  const status = reply.statusCode;
  if (status >= 300 && status < 400 && status !== 304) stop(422);
  const headers = {};
  for (const name of visible) if (typeof reply.headers[name] === 'string') headers[name] = reply.headers[name];
  const meta = Buffer.from(JSON.stringify({ status, headers })).toString('base64url');
  if (meta.length > 8192) stop(413);
  const chunks = []; let bytes = 0;
  if (method !== 'HEAD' && ![204, 205, 304].includes(status)) {
    if (reply.headers['content-encoding'] && reply.headers['content-encoding'] !== 'identity') stop(502);
    if (Number(headers['content-length']) > TOOL_BYTES) stop(413);
    for await (const chunk of reply) {
      bytes += chunk.length;
      if (bytes > TOOL_BYTES) stop(413);
      chunks.push(chunk);
    }
  }
  return { meta, bytes: Buffer.concat(chunks, bytes) };
}

async function request({ url, method, headers, body }, signal) {
  const u = new URL(url), client = u.protocol === 'https:' ? https : http;
  const connection = await publicConnection(u, signal);
  return new Promise((ok, no) => {
    const out = client.request(u, {
      ...connection, method, path: url.slice(u.origin.length),
      // Node sends no User-Agent by default. Identify this client, not the
      // browser or the tool: some public APIs reject anonymous HTTP clients.
      headers: { 'user-agent': `${NAME}/${VERSION}`, 'accept-encoding': 'identity',
        ...(body !== undefined && { 'content-type': 'text/plain;charset=UTF-8', 'content-length': Buffer.byteLength(body) }), ...headers },
    }, (reply) => {
      receive(reply, method).then(ok, no).finally(() => reply.destroy());
    });
    out.on('error', no);
    out.on('upgrade', (_, socket) => { socket.destroy(); no(Error('Unexpected upgrade')); });
    out.end(body);
  });
}

// The caller already checked the same-origin owner POST, as for session reads.
// Keep slow sites out of the session queue and bound memory across all windows.
export function toolNetwork() {
  let active = 0;
  return async (req, res, send) => {
    if (active >= TOOL_SLOTS) return send(429, '{}');
    active++;
    // A slow local reader still owns its slot until the reply has drained.
    const cancel = new AbortController();
    res.once('close', () => { active--; cancel.abort(); });
    const deadline = AbortSignal.timeout(20_000);
    const signal = AbortSignal.any([deadline, cancel.signal]);
    try {
      // One byte of text can take six bytes in JSON (e.g. \u0001). Leave
      // space for the URL, headers and envelope; toolRequest checks each field.
      const data = await desktopInput(req, 6 * TOOL_BODY + 32_000);
      let options;
      try { options = toolRequest(data); } catch { return send(400, '{}'); }
      signal.throwIfAborted();
      const { meta, bytes } = await request(options, signal);
      if (!res.destroyed) send(200, bytes, { 'content-type': 'application/octet-stream', 'x-vici-reply': meta });
    } catch (e) {
      if (!res.destroyed) send(deadline.aborted ? 504 : e.code === 'NOT_PUBLIC' ? 403 : e.status ?? 502, '{}');
    }
  };
}
