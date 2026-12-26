// A ChatGPT plan, used through a program on the person's own computer. They sign in at OpenAI in their browser, and what this program gets for it stays in a file that only they
// can read. It answers whoever signed in and nobody else: no canvas hears that it is here, so it cannot be lent, not even by mistake.
// How it goes, and what OpenAI asks for: https://developers.openai.com/siwc/token-sharing-open-source and https://openai.com/policies/sign-in-with-chatgpt-terms/
import fs from 'node:fs'; import path from 'node:path';
import { NAME } from '../name.mjs'; import { random } from '../core/crypto.mjs'; import { events } from '../models/models.mjs'; import { whole } from '../models/whole.mjs'; import { swap } from './shelf.mjs';
import { levels, STANDARD } from '../models/effort.mjs';
import { exchange, pkce, refreshed, revoke } from '../../vendor/wasm-spindle/signin.mjs';
const OPENAI = { api: 'https://api.openai.com/v1', auth: 'https://auth.openai.com' }, NEW = 'dynamic_agent_client', SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const WAIT = 10 * 60_000, FRESH = 60 * 60_000, PAUSE = 60_000, LIMIT = 'subscription_sharing_usage_limit_exceeded'; export const CALLBACK = '/auth/callback';
const plain = (bytes) => Buffer.from(bytes).toString('base64url'), fault = (text, why) => Object.assign(Error(text), { why });

/** What OpenAI says when it does not answer, in words that help. `why` tells the canvas what there is to press. */
function refusal(code, said, status) {
  if (code === LIMIT) return fault(`Your ChatGPT plan has reached a limit: its own, or the one set for ${NAME} there.`, 'limit');
  if (code === 'subscription_sharing_user_not_eligible') return fault(`ChatGPT does not let this account be used in ${NAME}. It takes a Plus or a Pro plan.`, 'account');
  if (code === 'subscription_sharing_invalid_user' || status === 401) return fault('Your ChatGPT sign-in has ended.', 'ended');
  if (/_unavailable$/.test(code ?? '') || status === 429 || status >= 500) return fault('ChatGPT cannot be asked right now. Try it again in a minute.', 'later');
  return fault(`ChatGPT would not answer: ${String(said || code || status).slice(0, 200)}`, 'no');
}

export class Plan {
  /** `file` is where it is kept, `port` where this program listens, `at` where OpenAI is, and `told` hears whose sign-in has changed. */
  constructor({ file, port, at = OPENAI, told = () => {}, call = (...a) => fetch(...a) }) {
    Object.assign(this, { file, port, at, told, call, going: new Map(), wrong: new Map(), getting: new Map(), rests: new Map(), leaving: new Set() });
    try { this.kept = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* nobody has signed in yet */ } if (!Array.isArray(this.kept?.accounts) || !this.kept.host) this.drop(false);
  }
  /** Forgets everything. A copy of a machine does: two of them cannot take turns with one sign-in, and each needs a number of its own. */
  drop(save = true) { this.kept = { host: `urn:uuid:${crypto.randomUUID()}`, accounts: [] }; this.going.clear(); if (save && fs.existsSync(this.file)) this.save(); }
  save() { fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 }); const t = this.file + '.new'; fs.writeFileSync(t, JSON.stringify(this.kept, null, 1), { mode: 0o600, flush: true }); swap(t, this.file); }
  of(who) { return this.kept.accounts.find((a) => a.who === who) ?? null; }
  get profile() { const { api, auth } = this.at; return { display_name: 'ChatGPT', base_url: api, oauth_flow: { protocol: 'chatgpt-plan', client_id: NEW, authorize_url: `${auth}/api/accounts/authorize`, token_url: `${auth}/api/accounts/oauth/token`, issuer: auth, scope: SCOPE, redirect_uri: `http://127.0.0.1:${this.port()}${CALLBACK}` } }; }

  // --- signing in
  /** The page at OpenAI where this person signs in. `back` is where their browser goes on to afterwards, `other` that it is to be another account than last time. */
  async begin(who, { back = null, other = false } = {}) {
    const { base_url: resource, oauth_flow: f } = this.profile, { verifier, challenge, state } = await pkce(), nonce = plain(random(16)), a = other ? null : this.of(who), old = a && { clientId: a.client, subject: a.subject, account: a.account };
    for (const [k, w] of this.going) if (Date.now() - w.at > WAIT || this.going.size > 20) this.going.delete(k); this.going.set(state, { who, back, verifier, nonce, old, redirect: f.redirect_uri, at: Date.now() }); this.wrong.delete(who); this.save(); // the number of this computer is written down before it is first used
    return `${f.authorize_url}?${new URLSearchParams({ response_type: 'code', client_id: old?.clientId ?? NEW, redirect_uri: f.redirect_uri, scope: f.scope, resource, ext_agent_host_id: this.kept.host, code_challenge: challenge, code_challenge_method: 'S256', state, nonce, ...(old ? { ...(old.account && { login_hint: old.account }), ...(a.declined && { prompt: 'consent' }) } : { agent_name_hint: NAME }) })}`;
  }
  /** What the browser was sent back with. Null, when nothing began here that this belongs to; else { who, back }, with `wrong` when it came to nothing. */
  async finish(q) {
    const state = q.get('state') ?? '', w = this.going.get(state); if (!w || Date.now() - w.at > WAIT) return null; this.going.delete(state); let wrong = null;
    try {
      const given = q.get('client_id')?.trim() || null, no = q.get('error'); if (no === 'access_denied') throw Object.assign(Error(), { kind: 'declined' }); if (no || !q.get('code')) throw Error(`ChatGPT did not sign you in: ${(q.get('error_description') || no || 'nothing came back').slice(0, 200)}.`);
      if (w.old && given && given !== w.old.clientId) throw Error('ChatGPT answered for another sign-in than this one. Try it once more.');
      const { secret, registration: r } = await exchange(this.profile, { code: q.get('code'), verifier: w.verifier, redirect: w.redirect, nonce: w.nonce, clientId: w.old?.clientId ?? given }, this.call, w.old); await Promise.race([this.take(w.who, r, secret), new Promise((ok) => setTimeout(ok, 6000).unref())]); // whoever is waiting in front of the page is not kept for longer than that
    } catch (e) {
      if (e.registration && !this.on(this.of(w.who))) this.put(w.who, { ...this.known(w.who, e.registration), declined: true }); // whoever said no is asked again next time, and not passed over
      wrong = e.kind === 'declined' ? `${NAME} was not allowed to use your ChatGPT plan, so nothing was kept. Sign in again and allow it, or choose another model.` : e.message.replaceAll('Spindle', NAME).replace(/^[a-z]+(?= )/, (w) => w[0].toUpperCase() + w.slice(1)).replace(/([^.])$/, '$1.'); this.wrong.set(w.who, wrong); this.told(w.who);
    }
    return { who: w.who, back: w.back, wrong };
  }
  known(who, r) { const was = this.of(who); return { who, client: r.clientId, subject: r.subject, account: r.account, seen: was?.subject === r.subject && was.seen === true }; }
  put(who, a) { this.kept.accounts = [...this.kept.accounts.filter((x) => x.who !== who), a]; this.save(); }
  async take(who, r, secret) {
    const was = this.of(who), a = { ...this.known(who, r), secret, models: [] }; this.put(who, a); this.rests.delete(who); if (was?.secret && was.client !== a.client) this.end(was); // another account now: the one before is left properly
    for (const wait of [0, 2000, 10_000, 60_000]) { if (wait) await new Promise((ok) => setTimeout(ok, wait).unref()); if (this.of(who) !== a || !this.on(a)) return; try { await this.list(a); this.wrong.delete(who); return this.told(who); } catch (e) { this.wrong.set(who, e.message); this.told(who); if (!['later', undefined].includes(e.why)) return; } }
  }
  /** Ends a sign-in at OpenAI. While a new token is being fetched, that is the one to end: the one before is over already. */
  async end(a) { await this.getting.get(a); return revoke(this.profile, a.secret, this.call).catch(() => false); }
  /** Signs this person out here, and at OpenAI. Says whether they confirmed it. Which account it was stays known, so that signing in again is quick. */
  async out(who) { const a = this.of(who); if (!a?.secret || this.leaving.has(a)) return true; this.leaving.add(a); this.told(who); const sure = await this.end(a); const { client, subject, account, seen } = a; if (this.of(who) === a) this.put(who, { who, client, subject, account, seen }); this.told(who); return sure; }
  seen(who) { const a = this.of(who); if (a && !a.seen) { a.seen = true; this.save(); } }
  /** What this person's own devices hear about it. */
  how(who) {
    const a = this.of(who), on = this.on(a); if (on && Date.now() - (a.asked ?? 0) > (a.models.length ? FRESH : 10_000)) { a.asked = Date.now(); this.list(a).then(() => this.told(who), () => {}); }
    return { on, account: a?.account ?? null, known: !!a, ended: !!a?.secret?.ended, seen: a?.seen === true, wrong: this.wrong.get(who) ?? null, models: on ? a.models.map((m) => ({ id: this.name(a, m), name: m.name, efforts: m.efforts ?? STANDARD })) : [] };
  }
  on(a) { return !!a?.secret && !a.secret.ended && !this.leaving.has(a); }

  // --- asking
  /** A token that is good now. They are fetched one at a time, because each new one ends the one before. `bad` is one that was just refused. */
  async token(a, bad = null) {
    while (this.getting.has(a)) await this.getting.get(a); if (!this.on(a)) throw refusal(null, null, 401);
    const get = (async () => { const now = await refreshed(this.profile, bad === a.secret.access ? { ...a.secret, expires: Date.now() } : a.secret, this.call); if (!now) return; a.secret = now; if (this.leaving.has(a)) return; if (this.of(a.who) === a) this.save(); if (now.ended) this.told(a.who); })();
    this.getting.set(a, get.catch(() => {})); try { await get; } finally { this.getting.delete(a); } if (!this.on(a)) throw refusal(null, null, 401); return a.secret.access;
  }
  async ask(a, where, o = {}) {
    for (let bad = null; ; ) {
      const key = await this.token(a, bad), res = await this.call(`${this.at.api}${where}`, { redirect: 'error', ...o, headers: { ...o.headers, authorization: `Bearer ${key}` } }).catch((e) => { throw e.name === 'AbortError' ? e : fault('ChatGPT cannot be reached right now. Is this computer online?', 'later'); }); if (res.ok) return res; if (res.status === 401 && !bad) { bad = key; continue; }
      let said = null; try { said = JSON.parse(await res.text()); } catch { /* not in their way */ } const no = refusal(said?.error?.code, said?.error?.message ?? said?.detail, res.status); if (no.why === 'ended' && this.of(a.who) === a) { a.secret = { ...a.secret, ended: true }; this.save(); this.told(a.who); } throw no;
    }
  }
  async list(a) { const { models } = await (await this.ask(a, '/models', { signal: AbortSignal.timeout(15_000) })).json(); a.models = (Array.isArray(models) ? models : []).filter((m) => m?.visibility === 'list' && typeof m.slug === 'string').slice(0, 12).map((m) => ({ id: m.slug, name: String(m.display_name ?? m.slug).slice(0, 50), efforts: levels(m.supported_reasoning_levels, STANDARD) })); a.asked = Date.now(); if (this.of(a.who) === a) this.save(); if (!a.models.length) throw Error('ChatGPT has no model for this account right now.'); }
  /** What it is called here. The person belongs to the name, so that nobody can mean another one's by writing it down somewhere. */
  name(a, m) { return `chatgpt:${a.who.slice(0, 10)}|${m.id}`; }
  /** Each is only for the one who signed in: see `only` in lend.mjs. */
  routes() { return this.kept.accounts.filter((a) => this.on(a)).flatMap((a) => a.models.map((m) => ({ id: this.name(a, m), name: m.name, efforts: m.efforts ?? STANDARD, free: false, only: a.who, room: 200_000, think: (q) => this.think(a, m, q) }))); }
  think(a, m, q) { return whole(m.name, (part) => this.once(a, m, part))(q); }
  async once(a, m, { system, messages, signal, onText, onThought, effort }) {
    if (Date.now() < (this.rests.get(a.who) ?? 0)) throw refusal(LIMIT); // at its limit a moment ago: OpenAI wants no more questions then
    try {
      const res = await this.ask(a, '/responses', { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: m.id, store: false, stream: true, ...(effort && { reasoning: { effort } }), ...(system && { instructions: system }), input: messages.map((x) => ({ role: x.role === 'assistant' ? 'assistant' : 'user', content: x.content })) }) }); let text = '', over = false, more = false;
      for await (const e of events(res)) {
        if (e.type === 'response.output_text.delta') { text += e.delta; onText?.(e.delta); } else if (e.type === 'response.reasoning_summary_text.delta') onThought?.(e.delta); else if (e.type === 'response.refusal.done') throw fault(`${m.name} will not do this. Say it in other words, or choose another model.`, 'no');
        else if (e.type === 'response.failed' || e.type === 'error') { const no = e.response?.error ?? e.error ?? e; throw refusal(no.code, no.message); } else if (e.type === 'response.incomplete') { if (e.response?.incomplete_details?.reason === 'content_filter') throw fault(`${m.name} will not do this. Say it in other words, or choose another model.`, 'no'); over = more = true; } else if (e.type === 'response.completed') over = true;
      }
      if (!over) throw fault(`${m.name} was cut off in the middle of its answer.`, 'no'); return { text, more };
    } catch (e) { if (e.why === 'limit') this.rests.set(a.who, Date.now() + PAUSE); throw e.why || e.name === 'AbortError' ? e : fault(`${m.name} was cut off in the middle of its answer.`, 'no'); }
  }
}

/** The page somebody sees who signed in from another tab, or whom something went wrong for. It has no script, and says one thing. */
export const page = (title, text) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>${NAME}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:light-dark(#fafafa,#111113);color:light-dark(#171717,#ededed);font:15px/1.55 system-ui,sans-serif}main{width:min(400px,calc(100vw - 48px));box-sizing:border-box;padding:28px;background:light-dark(#fff,#19191c);border:1px solid light-dark(#e4e4e4,#2e2e33);border-radius:10px}svg{width:28px;height:28px}path{fill:light-dark(#4a4a4a,#c9c9c9)}path+path{fill:light-dark(#a3a3a3,#77777d)}path+path+path{fill:#e2622b}h1{margin:16px 0 6px;font-size:19px;letter-spacing:-.02em}p{margin:0;opacity:.72}</style><main><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 3h8v15H3z"/><path d="M21 3h8v15h-8z"/><path d="M12 14h8v15h-8z"/></svg><h1>${title}</h1><p>${text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</p></main></html>`;
