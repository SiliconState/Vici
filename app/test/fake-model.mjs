// A stand-in for a language model: speaks the common chat format, gives the answers a test wrote down, and remembers what it was asked.
// `slow` is how long it takes for every `bit` of so many letters: a number, or one that depends on the answer. With `ollama`, a list of models as Ollama gives it, it speaks Ollama's own way too, and like Ollama says nothing in the common one when it drops the beginning.
import http from 'node:http';
export async function fakeModel(script, { slow = 0, bit = 400, port = 0, key = null, cors: open = true, ollama = null, name = 'stand-in' } = {}) {
  const asked = [], s = http.createServer(async (q, r) => {
    const cors = open ? { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } : {}; if (q.method === 'OPTIONS') { r.writeHead(204, cors); return r.end(); }
    if (key && q.headers.authorization !== `Bearer ${key}`) { r.writeHead(401, cors); return r.end('{"error":{"message":"no key"}}'); }
    if (q.url.endsWith('/models')) { r.writeHead(200, { 'content-type': 'application/json', ...cors }); return r.end(JSON.stringify({ data: (ollama ?? [{ name }]).map((m) => ({ id: m.name })) })); }
    const own = ollama && q.url.startsWith('/api/') ? q.url.slice(5) : null, json = (x, code = 200) => { r.writeHead(code, { 'content-type': 'application/json', ...cors }); r.end(JSON.stringify(x)); }; if (own === 'version') return json({ version: '0.40.25' }); if (own === 'tags') return json({ models: ollama }); if (own !== 'chat' && !q.url.endsWith('/chat/completions')) return json({ error: { message: 'not found' } }, 404);
    let body = ''; for await (const d of q) body += d; const m = JSON.parse(body), last = m.messages.at(-1).content; asked.push(m); let gone = false; r.on('close', () => { gone = true; });
    const [, answer] = script.find(([re]) => (typeof re === 'function' ? re(last, m) : re.test(last.split('THE REQUEST').at(-1)))) ?? [null, 'I do not know.'], text = typeof answer === 'function' ? await answer(last, m, asked.length) : answer;
    if (own) { r.writeHead(200, { 'content-type': 'application/x-ndjson', ...cors }); for (let i = 0; i < text.length; i += 400) r.write(JSON.stringify({ message: { role: 'assistant', content: text.slice(i, i + 400) }, done: false }) + '\n'); return r.end(JSON.stringify({ message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop' }) + '\n'); }
    r.writeHead(200, { 'content-type': 'text/event-stream', ...cors }); const pause = typeof slow === 'function' ? slow(text, bit) : slow; for (let i = 0; i < text.length && !gone; i += bit) { r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + bit) } }] })}\n\n`); if (pause) await new Promise((ok) => setTimeout(ok, pause)); } r.end('data: [DONE]\n\n');
  }); await new Promise((ok) => s.listen(port, '127.0.0.1', ok)); return { url: `http://127.0.0.1:${s.address().port}/v1`, asked, ollama, close: () => { s.closeAllConnections(); s.close(); } };
}
