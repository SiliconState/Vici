// Model providers by name, so that nobody has to look up an address. Every one of them lets a web page ask it directly (tried on 2026-12-22).
// Any other server goes by its address: this list is a convenience and not a limit.
export const PROVIDERS = [
  { name: 'Anthropic', base: 'https://api.anthropic.com/v1', keys: 'https://platform.claude.com/settings/keys' },
  { name: 'Cerebras', base: 'https://api.cerebras.ai/v1', keys: 'https://cloud.cerebras.ai' },
  { name: 'DeepSeek', base: 'https://api.deepseek.com/v1', keys: 'https://platform.deepseek.com/api_keys', more: { max_tokens: 393_216 } }, // unless it is asked for all it may write, it stops at a sixth, and counts its thoughts along
  { name: 'Fireworks', base: 'https://api.fireworks.ai/inference/v1', keys: 'https://app.fireworks.ai/settings/users/api-keys' },
  { name: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', keys: 'https://aistudio.google.com/apikey' },
  { name: 'Groq', base: 'https://api.groq.com/openai/v1', keys: 'https://console.groq.com/keys' },
  { name: 'Hugging Face', base: 'https://router.huggingface.co/v1', keys: 'https://huggingface.co/settings/tokens' },
  { name: 'Mistral', base: 'https://api.mistral.ai/v1', keys: 'https://console.mistral.ai/api-keys' },
  { name: 'Moonshot', base: 'https://api.moonshot.ai/v1', keys: 'https://platform.moonshot.ai/console/api-keys' },
  { name: 'OpenAI', base: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys' },
  { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/settings/keys', known: 'key', first: ['openrouter/free', 'openrouter/auto-code', 'openrouter/auto'] },
  { name: 'Together', base: 'https://api.together.xyz/v1', keys: 'https://api.together.ai/settings/api-keys' },
  { name: 'xAI', base: 'https://api.x.ai/v1', keys: 'https://console.x.ai' },
];
export const nameOf = (base) => PROVIDERS.find((p) => p.base === base)?.name ?? null;
// The former Flash IDs are still accepted. Keep saved IDs (and their settings) intact.
export const deepSeek = (base) => /^https:\/\/api\.deepseek\.com(?:\/v1)?\/?$/.test(base);
export const variant = (id) => id === 'deepseek-v4-pro' ? 'Pro' : /^deepseek-(?:flash|v4-flash(?:-vision-exp)?)$/.test(id) ? 'Flash' : null;
/** What a provider has to be told with every question. */
export const asked = (base) => PROVIDERS.find((p) => p.base === base)?.more ?? {};

/** Use the final server address. Never forward a key or prompt to a redirect target. */
export const direct = { redirect: 'error', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' };

/** How a server wants to be told the key. Anthropic has a way of its own, and answers a page only if that says it is one. */
export const isClaude = (base) => /^https:\/\/api\.anthropic\.com(\/|$)/.test(base);
export const pass = (base, key) => (isClaude(base) ? { 'x-api-key': key ?? '', 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' } : key ? { authorization: `Bearer ${key}` } : {});

/** Whether a model writes text, as far as its server or its name says. Nobody can make a tool with the others. */
const OTHER = /embed|rerank|whisper|\btts|-tts|transcri|speech|audio|realtime|image|dall-e|sora|video|\bveo|imagen|moderation|guard|\bocr|-ocr|babbage|davinci|\baqa\b|lyria/i;
export const writes = (m) => typeof m?.id === 'string' && !OTHER.test(m.id) && !['image', 'embedding', 'moderation', 'rerank', 'audio', 'video', 'transcribe'].includes(m.type) && m.supports_chat !== false && m.capabilities?.completion_chat !== false && (m.architecture?.output_modalities?.includes?.('text') ?? true);
/** The list as a server gives it, the newest first where it says when they came. */
export const rowsOf = (list) => { const at = (m) => Number(m.created) || Date.parse(m.created_at ?? '') / 1000 || 0; return (Array.isArray(list) ? list : list?.data ?? []).filter(writes).map((m, i) => ({ m, i })).sort((a, b) => at(b.m) - at(a.m) || a.i - b.i).map(({ m }) => m); };

/** What a person should read for it. */
export const titleOf = (m) => String(m.display_name ?? m.name ?? m.id).replace(/^models\//, '').slice(0, 70);

/** Everything a provider has that writes text, to choose from: [{ id, name }]. The ones that pick a model themselves come first. Says in plain words what is wrong. */
export async function offered({ base, key = null, call = (...a) => fetch(...a) }) {
  const name = nameOf(base) ?? 'That server', ask = async (at) => { let r; try { r = await call(`${base}/${at}`, { ...direct, headers: pass(base, key), signal: AbortSignal.timeout(15_000) }); } catch { throw Error(`${name} does not answer.`); } if ([400, 401, 403].includes(r.status)) throw Error(`${name} does not take that key.`); if (!r.ok) throw Error(`${name} answered ${r.status}. Try again in a moment.`); return r.json(); };
  const { known, first = [] } = PROVIDERS.find((p) => p.base === base) ?? {}; if (known) await ask(known); // where the list is open to everybody, it says nothing about the key
  const all = rowsOf(await ask(isClaude(base) ? 'models?limit=200' : 'models')); if (!all.length) throw Error(`${name} has no model for this key.`); return [...first.flatMap((id) => all.filter((m) => m.id === id)), ...all.filter((m) => !first.includes(m.id))].map((m) => ({ id: m.id, name: titleOf(m) }));
}
