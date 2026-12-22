// Signing in with ChatGPT in the extension. OpenAI's page opens in a tab, and what it sends the browser back with is taken there: nothing need listen at that address.
// Spindle's engine exchanges it and keeps what it gets, sealed, in this browser. Spindle's own page can do this too, but an app says its own name at OpenAI.
import { flowOf, pkce, planSignIn, signInSites } from 'spindle/signin.mjs'; import { NAME } from '../name.mjs';
const WAIT = 10 * 60_000, plain = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const NO = `${NAME} was not allowed to use your ChatGPT plan, so nothing was kept. Sign in again and allow it, or choose another model.`;

/** Goes there and comes back with what the engine needs. `old`: the sign-in it had before, so that ChatGPT knows it is the same app again. */
async function ways(profile, { hostId, registration: old }) {
  const f = flowOf(profile), { verifier, challenge, state } = await pkce(), nonce = plain(crypto.getRandomValues(new Uint8Array(16)));
  const url = `${f.authorize_url}?${new URLSearchParams({ response_type: 'code', client_id: old?.clientId ?? f.client_id, redirect_uri: f.redirect_uri, scope: f.scope, resource: profile.base_url.replace(/\/+$/, ''), ext_agent_host_id: hostId, code_challenge: challenge, code_challenge_method: 'S256', state, nonce, ...(old ? { ...(old.account && { login_hint: old.account }), ...(old.declined && { prompt: 'consent' }) } : { agent_name_hint: NAME }) })}`;
  const { id: here } = (await chrome.tabs.getCurrent()) ?? {}, tab = await chrome.tabs.create({ url: 'about:blank', ...(here && { openerTabId: here }) }); let end; // blank until somebody watches it: a page that answers at once would be back before that
  const q = await new Promise((ok, no) => {
    const clock = setTimeout(() => no(Error('That took too long. Try it once more.')), WAIT), moved = (id, change, now) => { if (id !== tab.id) return; let at; try { at = new URL(change.url ?? now.url); } catch { return; } if (`${at.origin}${at.pathname}` === f.redirect_uri) ok(at.searchParams); }, gone = (id) => id === tab.id && no(null);
    end = () => { clearTimeout(clock); chrome.tabs.onUpdated.removeListener(moved); chrome.tabs.onRemoved.removeListener(gone); }; chrome.tabs.onUpdated.addListener(moved); chrome.tabs.onRemoved.addListener(gone); chrome.tabs.update(tab.id, { url }).catch(no);
  }).finally(() => { end(); chrome.tabs.remove(tab.id).catch(() => {}); if (here) chrome.tabs.update(here, { active: true }).catch(() => {}); });
  const given = q.get('client_id')?.trim() || null, no = q.get('error'); if (q.get('state') !== state) throw Error('ChatGPT answered for another sign-in than this one. Try it once more.'); if (no === 'access_denied') throw Object.assign(Error(NO), { no: true });
  if (no || !q.get('code')) throw Error(`ChatGPT did not sign you in: ${(q.get('error_description') || no || 'nothing came back').slice(0, 200)}.`); if (old && given && given !== old.clientId) throw Error('ChatGPT answered for another sign-in than this one. Try it once more.'); if (!old && !given) throw Error('ChatGPT did not finish it. Try it once more.');
  return { code: q.get('code'), clientId: old?.clientId ?? given, verifier, nonce, redirect: f.redirect_uri };
}

/** How it stands here, for the panel: see `Plans` in models/plan.mjs. */
export function plan(engine) {
  const hears = new Set(), it = { how: null, on: (run) => { hears.add(run); return () => hears.delete(run); }, out: async () => ({ sure: !(await engine.ask('forget', { provider: profile.id }, 90_000)).unconfirmed }) }; let profile = null, seen = true, going = null, locked = false;
  const look = async () => {
    const k = await engine.state().catch(() => null); if (!k) return; profile = k.catalog?.providers?.find(planSignIn) ?? null; const v = k.vault ?? {}, id = profile?.id, was = JSON.stringify(it.how), has = v.kinds?.[id] === 'signin', ended = has && (!!v.ended?.[id] || engine.refused.has(id)), known = k.registrations?.[id] !== undefined;
    it.how = profile && { on: has && !ended && !v.locked, ended, known, account: v.accounts?.[id] ?? k.registrations?.[id] ?? null, seen, wrong: null, models: has ? k.has(profile).map((m) => ({ id: `spindle:${id}|${m}`, name: m })) : [] }; locked = !!v.locked; if (JSON.stringify(it.how) !== was) for (const run of hears) run();
  };
  engine.on(look); look();
  /** Chrome is asked first whether this may reach OpenAI: it lets one ask only in the very moment of a press. */
  it.signIn = (other = false) => {
    if (going) return going; if (!profile) return Promise.reject(Error('This is still starting. Try it again in a moment.')); if (locked) return Promise.reject(Error('Your keys are locked. Unlock them under “Keys and sign-ins”, then sign in here.')); const origins = signInSites(profile), may = chrome.permissions.request({ origins }).catch(() => chrome.permissions.contains({ origins })); // from the bar the press does not always count as one
    return (going = (async () => {
      if (!(await may)) throw Error('Chrome was not allowed to reach OpenAI, so nobody could be signed in.');
      try { const start = await engine.ask('signInStart', { provider: profile.id, fresh: other }), after = await engine.ask('signIn', { provider: profile.id, ...(await ways(profile, start)) }, 60_000); engine.refused.delete(profile.id); seen = !after.planWelcome;
        // The engine now asks which models this account has. That takes a moment, and until then it would name some that it may not have.
        await Promise.race([engine.ask('lookForModels', { providers: [profile.id] }).catch(() => {}), new Promise((ok) => setTimeout(ok, 5000))]); engine.stale(); await look(); }
      catch (e) { if (e?.no) engine.ask('signInDeclined', { provider: profile.id }).catch(() => {}); if (!e) throw null; throw Error(/not allowed to use your ChatGPT plan/.test(e.message) ? NO : e.message.replaceAll('Spindle', NAME).replace(/^[a-z]+(?= )/, (w) => w[0].toUpperCase() + w.slice(1))); }
    })().finally(() => { going = null; }));
  };
  return it;
}
