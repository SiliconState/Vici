// Auto isn't a wire value. Only send levels the route can ask for, including
// when a setting came from another tab or a request came from another device.
import { deepSeek } from './providers.mjs';

export const LEVELS = ['off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'on'];
export const STANDARD = ['low', 'medium', 'high'];
export const levels = (list, fallback = []) => Array.isArray(list) ? LEVELS.filter((v) => list.some((x) => (x?.effort ?? x) === v)) : fallback;
export const accepts = (route, value) => LEVELS.includes(value) && Array.isArray(route?.efforts) && route.efforts.includes(value);
export const title = (value) => value === 'xhigh' ? 'Extra high' : value[0].toUpperCase() + value.slice(1);

export function effortsFor(type, base, model, info = {}) {
  const listed = info.supported_reasoning_levels ?? info.reasoning_effort_levels ?? info.effort_levels;
  if (Array.isArray(listed)) return levels(listed);
  if (type === 'ollama') {
    if (Array.isArray(info.capabilities) && !info.capabilities.includes('thinking')) return [];
    if (/^gpt-oss\b/i.test(model)) return STANDARD;
    return info.capabilities?.includes?.('thinking') ? ['off', 'on'] : [];
  }
  if (type === 'claude') {
    const cap = info.capabilities?.effort;
    if (cap?.supported === false) return [];
    if (Array.isArray(cap?.levels)) return levels(cap.levels);
    if (cap?.levels) return LEVELS.filter((v) => cap.levels[v]?.supported === true || cap.levels[v] === true);
    return cap?.supported || /^claude-(opus-4-[5-9]|sonnet-4-[6-9]|\w+-[5-9])/.test(model) ? STANDARD : [];
  }
  if (Array.isArray(info.supported_parameters) && !info.supported_parameters.some((v) => v === 'reasoning' || v === 'reasoning_effort')) return [];
  // DeepSeek maps Medium and Extra high to High. Only offer distinct levels.
  if (deepSeek(base)) return ['off', 'low', 'high', 'max'];
  if (/^https:\/\/api\.openai\.com\//.test(base)) {
    if (/^gpt-5.*-chat\b/.test(model)) return [];
    if (/^gpt-5-pro\b/.test(model)) return ['high'];
    if (/^gpt-5\.\d+-pro\b/.test(model)) return ['medium', 'high', 'xhigh'];
    if (/^gpt-5\.1\b/.test(model)) return ['none', ...STANDARD];
    if (/^gpt-5[.][2-9]/.test(model)) return ['none', ...STANDARD, 'xhigh'];
    if (/^gpt-5\b/.test(model)) return ['minimal', ...STANDARD];
    return /^o[134]\b/.test(model) ? STANDARD : [];
  }
  // Most OpenAI-compatible servers publish no capabilities. Let the person
  // opt in; never add the parameter to an ordinary request by default.
  return STANDARD;
}

/** Extra chat-completion fields. Auto leaves even the thinking toggle alone. */
export function reasoning(base, effort) {
  if (!effort || effort === 'auto') return {};
  if (deepSeek(base)) return effort === 'off' ? { thinking: { type: 'disabled' } } : { thinking: { type: 'enabled' }, reasoning_effort: effort };
  return base.startsWith('https://openrouter.ai/') ? { reasoning: { effort } } : { reasoning_effort: effort };
}
