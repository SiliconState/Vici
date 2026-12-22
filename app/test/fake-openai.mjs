// A stand-in for OpenAI: signs people in, gives out tokens that end, and answers by the plan of whoever signed in. It is as strict as their documentation says they are, so that
// what they would refuse is refused here. The real ones are never asked by a test.
import http from 'node:http'; import https from 'node:https'; import crypto from 'node:crypto';
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' };
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url'), id = (p) => `${p}_${crypto.randomBytes(9).toString('base64url')}`;
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct', NEVER = ['background', 'conversation', 'max_output_tokens', 'max_tool_calls', 'metadata', 'moderation', 'multi_agent', 'prompt', 'prompt_cache_retention', 'safety_identifier', 'temperature', 'top_logprobs', 'top_p', 'truncation', 'user', 'previous_response_id'];
/** With `tls`, it stands at the real names, for a browser that is told to look for them here. */
export async function fakeOpenAI({ answer = 'I do not know.', models = ['gpt-one', 'gpt-two'], tls = null } = {}) {
  /** `does` changes how it behaves: { no: the person refuses, page: they are shown one and nothing goes on by itself, sub, email, scope, nonce, sign, life, limit, cut, torn, status, fail: a model that does not answer }. */
  const it = { does: {}, begun: [], asked: [], tokens: [], revoked: [], codes: new Map(), good: new Map(), refresh: new Map(), clients: new Map(), answer };
  const token = (a, r) => { const access = id('at'), next = id('rt'), life = it.does.life ?? 3600; it.good.set(access, { ...a, until: Date.now() + life * 1000 }); it.refresh.set(next, a); r.json({ access_token: access, refresh_token: next, token_type: 'Bearer', expires_in: life, scope: it.does.scope ?? SCOPE, id_token: a.nonce === undefined ? undefined : signed(a) }); };
  const signed = (a) => { const now = Math.floor(Date.now() / 1000), body = `${b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' })}.${b64({ iss: it.auth, aud: a.client, sub: a.sub, email: a.email, nonce: it.does.nonce ?? a.nonce, iat: now, exp: now + 3600 })}`, s = crypto.sign('sha256', Buffer.from(body), privateKey); if (it.does.sign === 'wrong') s[0] ^= 1; return `${body}.${s.toString('base64url')}`; };
  const s = (tls ? https : http).createServer(tls ?? {}, async (q, r) => {
    const u = new URL(q.url, it.auth); r.json = (x, code = 200) => { r.writeHead(code, { 'content-type': 'application/json' }); r.end(JSON.stringify(x)); }; const no = (error, code = 400) => r.json({ error, error_description: `stand-in: ${error}` }, code); let body = ''; for await (const d of q) body += d;
    if (u.pathname === '/.well-known/openid-configuration') return r.json({ issuer: it.auth, authorization_endpoint: `${it.auth}/api/accounts/authorize`, token_endpoint: `${it.auth}/api/accounts/oauth/token`, jwks_uri: `${it.auth}/.well-known/jwks.json`, revocation_endpoint: `${it.auth}/api/accounts/oauth/revoke` }); if (u.pathname === '/.well-known/jwks.json') return r.json({ keys: [jwk] });
    if (u.pathname === '/api/accounts/authorize') {
      const p = Object.fromEntries(u.searchParams), to = new URL(p.redirect_uri), client = p.client_id === 'dynamic_agent_client' ? null : p.client_id; it.begun.push(p);
      const wrong = p.response_type !== 'code' ? 'response_type' : !/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(p.redirect_uri) ? 'redirect_uri' : p.scope !== SCOPE ? 'scope' : p.resource !== it.api ? 'resource' : !/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4/.test(p.ext_agent_host_id) ? 'ext_agent_host_id' : p.code_challenge_method !== 'S256' || !p.code_challenge || !p.state || !p.nonce ? 'missing' : !client !== !!p.agent_name_hint ? 'agent_name_hint' : client && !it.clients.has(client) ? 'client' : null; if (wrong) return no('invalid_request: ' + wrong);
      if (it.does.page) { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<!doctype html><title>OpenAI</title><p>Allow it?</p>'); }
      const back = (more) => { to.search = new URLSearchParams({ ...more, state: p.state }); r.writeHead(302, { location: to.href }); r.end(); }; if (it.does.no) return back({ error: 'access_denied' });
      const mine = client ?? id('client'), a = { client: mine, sub: it.does.sub ?? 'user-1', email: it.does.email ?? 'ana@example.com' }; it.clients.set(mine, a); const code = id('code'); it.codes.set(code, { ...a, nonce: p.nonce, challenge: p.code_challenge, redirect: p.redirect_uri }); return back({ code, ...(!client && { client_id: mine }) });
    }
    const f = Object.fromEntries(new URLSearchParams(body));
    if (u.pathname === '/api/accounts/oauth/token') {
      it.tokens.push(f); if (it.does.down) return r.json({}, 503); if (f.resource !== it.api) return no('invalid_target');
      if (f.grant_type === 'refresh_token') { const a = it.refresh.get(f.refresh_token); if (!a || a.client !== f.client_id) return no('invalid_grant'); it.refresh.delete(f.refresh_token); await new Promise((ok) => setTimeout(ok, 30)); return token({ ...a, nonce: undefined }, r); }
      const c = it.codes.get(f.code); it.codes.delete(f.code); if (!c || c.client !== f.client_id || c.redirect !== f.redirect_uri || crypto.createHash('sha256').update(f.code_verifier ?? '').digest('base64url') !== c.challenge) return no('invalid_grant'); return token(c, r);
    }
    if (u.pathname === '/api/accounts/oauth/revoke') { if (it.does.down) return r.json({}, 503); it.revoked.push(f); it.refresh.delete(f.token); r.writeHead(200); return r.end(); }
    const key = (q.headers.authorization ?? '').replace('Bearer ', ''), a = it.good.get(key); if (!a || a.until < Date.now() || it.does.status === 401) return r.json({ detail: 'Unauthorized' }, 401);
    if (u.pathname === '/v1/models') return r.json({ models: [...models.map((slug) => ({ slug, display_name: slug.toUpperCase(), visibility: 'list' })), { slug: 'hidden', display_name: 'Hidden', visibility: 'hide' }] });
    if (u.pathname === '/v1/responses' && q.method === 'POST') {
      const m = JSON.parse(body); it.asked.push({ ...m, by: a.sub }); if (m.store !== false || m.stream !== true || !Array.isArray(m.input) || NEVER.some((k) => k in m) || m.input.some((x) => x.role === 'system') || !models.includes(m.model)) return r.json({ error: { code: 'subscription_sharing_unsupported_capability', message: 'not taken' } }, 400);
      if (it.does.fail === m.model) return r.json({ error: { message: 'not now' } }, 400); if (it.does.limit === 'first') return r.json({ error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'limit' } }, 429); const text = typeof it.answer === 'function' ? await it.answer(m) : it.answer, say = (e) => r.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`); r.writeHead(200, { 'content-type': 'text/event-stream' }); say({ type: 'response.created', response: {} });
      for (let i = 0; i < text.length; i += 300) { say({ type: 'response.output_text.delta', delta: text.slice(i, i + 300) }); if (it.does.slow) await new Promise((ok) => setTimeout(ok, it.does.slow)); } if (it.does.cut) return r.end(); if (it.does.torn) { await new Promise((ok) => setTimeout(ok, 50)); return r.destroy(); }
      if (it.does.limit === 'later') say({ type: 'response.failed', response: { status: 'failed', error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'limit' } } }); else if (it.does.short) say({ type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } }); else say({ type: 'response.completed', response: { status: 'completed' } }); return r.end();
    }
    r.json({ error: { message: 'not found' } }, 404);
  }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); it.port = s.address().port; it.auth = tls ? 'https://auth.openai.com' : `http://127.0.0.1:${it.port}`; it.api = tls ? 'https://api.openai.com/v1' : `${it.auth}/v1`; it.at = { api: it.api, auth: it.auth }; it.close = () => { s.closeAllConnections(); s.close(); };
  /** What a browser does with the address that somebody is sent to: it goes there, and is sent back. */
  it.goes = async (url) => { const r = await fetch(url, { redirect: 'manual' }); if (r.status !== 302) throw Error(`stand-in: ${await r.text()}`); return r.headers.get('location'); };
  return it;
}
