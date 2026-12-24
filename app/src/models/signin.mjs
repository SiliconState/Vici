// Signing in at OpenRouter, behind which hundreds of models answer: the person comes back with a key of their own, and nobody had to copy one.
// What travels through the address bar is of no use to anybody else: only this browser has the other half (PKCE).
import { random, sha256 } from '../core/crypto.mjs';
import { direct } from './providers.mjs';
const AT = 'https://openrouter.ai', plain = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** They send people back to addresses on the web and to this very computer, and nowhere else. */
export const canSignIn = () => location.protocol === 'https:' || (location.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname));
/** Goes there. `label` is what the key is called in their account; it ends by itself after a quarter of a year, unless the person says otherwise there. */
export async function signIn(kv, label) {
  const secret = plain(random(32)), state = plain(random(12)), half = plain(await sha256(new TextEncoder().encode(secret))); await kv.set('signing', { secret, state, at: Date.now(), hash: location.hash });
  location.href = `${AT}/auth?${new URLSearchParams({ callback_url: new URL('./', location.href).href.split('#')[0], code_challenge: half, code_challenge_method: 'S256', key_label: label, expiration: '90-days', state })}`;
}
/** Back from there: { key }, { wrong } or null, when nobody was away. The address bar forgets the code at once, and says again which canvas they were in: another tab may have opened another one since. */
export async function signedIn(kv) {
  const q = new URLSearchParams(location.search), code = q.get('code'), no = q.get('error'); if (!code && !no) return null; const w = await kv.get('signing'); history.replaceState(null, '', location.pathname + (location.hash || (w?.hash ?? '')));
  await kv.set('signing', undefined); if (!w || Date.now() - w.at > 1_800_000 || (code && w.state !== q.get('state'))) return { wrong: 'That sign-in did not begin here. Try it once more.' }; if (!code) return { wrong: 'You were not signed in.' };
  try {
    const r = await fetch(`${AT}/api/v1/auth/keys`, { ...direct, method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, code_verifier: w.secret, code_challenge_method: 'S256' }), signal: AbortSignal.timeout(15_000) }), got = await r.json().catch(() => null);
    return typeof got?.key === 'string' ? { key: got.key } : { wrong: `OpenRouter gave no key: ${got?.error?.message ?? r.status}.` };
  } catch { return { wrong: 'OpenRouter does not answer. Try it once more.' }; }
}
