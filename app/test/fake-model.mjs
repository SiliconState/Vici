// A stand-in for a language model: speaks the common chat format, gives the answers a test wrote down, and remembers what it was asked.
import http from 'node:http';
export async function fakeModel(script, { slow = 0, port = 0, key = null, cors: open = true } = {}) {
  const asked = [], s = http.createServer(async (q, r) => {
    const cors = open ? { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } : {}; if (q.method === 'OPTIONS') { r.writeHead(204, cors); return r.end(); }
    if (key && q.headers.authorization !== `Bearer ${key}`) { r.writeHead(401, cors); return r.end('{"error":{"message":"no key"}}'); }
    if (q.url.endsWith('/models')) { r.writeHead(200, { 'content-type': 'application/json', ...cors }); return r.end(JSON.stringify({ data: [{ id: 'stand-in' }] })); }
    let body = ''; for await (const d of q) body += d; const m = JSON.parse(body), last = m.messages.at(-1).content; asked.push(m); let gone = false; r.on('close', () => { gone = true; });
    const [, answer] = script.find(([re]) => (typeof re === 'function' ? re(last, m) : re.test(last.split('THE REQUEST').at(-1)))) ?? [null, 'I do not know.'], text = typeof answer === 'function' ? await answer(last, m, asked.length) : answer;
    r.writeHead(200, { 'content-type': 'text/event-stream', ...cors }); for (let i = 0; i < text.length && !gone; i += 400) { r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + 400) } }] })}\n\n`); if (slow) await new Promise((ok) => setTimeout(ok, slow)); } r.end('data: [DONE]\n\n');
  }); await new Promise((ok) => s.listen(port, '127.0.0.1', ok)); return { url: `http://127.0.0.1:${s.address().port}/v1`, asked, close: () => { s.closeAllConnections(); s.close(); } };
}
