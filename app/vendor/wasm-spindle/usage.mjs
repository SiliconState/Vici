// Local and hosted threads use the same usage report. Keep histories out of the
// panel channel, and tolerate an older host that lacks the timing or step limit.
export function spendOf(settings, usage, hosted = false) {
  return {
    max_usd: settings.max_usd ?? null, compact_tokens: settings.compact_tokens ?? null,
    ...(!hosted || 'max_steps' in settings ? { max_steps: settings.max_steps ?? null } : {}),
    usd: usage.usd ?? 0, calls: usage.calls ?? 0, subscription: usage.subscription ?? 0,
    unpriced: usage.unpriced ?? 0, unknown: usage.unknown ?? 0,
    context: usage.context ?? null, recent: usage.recent ?? null,
    time: { timed: usage.timed ?? 0, ms: usage.ms ?? 0, first_ms: usage.first_ms ?? 0, tools: usage.tools ?? {} },
  };
}

/** Dollars as the header shows them: $0.38, <$0.01. */
export const money = (usd) => (usd > 0 && usd < 0.005 ? '<$0.01' : `$${Number(usd).toFixed(2)}`);

/** Tokens in thousands or millions, as the gauge says them. */
const tokensSaid = (tokens) => tokens < 1000 ? String(tokens) : tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(tokens >= 10_000_000 ? 0 : 1)}M` : `${Math.max(1, Math.round(tokens / 1000))}K`;

/** A length of time as people read it: 850 ms, 12.4 s, 3 min 5 s, 2 h 10 min. */
const timeSaid = (ms) => ms < 1000 ? `${Math.round(ms)} ms`
  : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s`
    : ms < 3_600_000 ? `${Math.floor(ms / 60_000)} min ${Math.floor((ms % 60_000) / 1000)} s`
      : `${Math.floor(ms / 3_600_000)} h ${Math.floor((ms % 3_600_000) / 60_000)} min`;

/** What one request of a thread comes to now (`spend.recent`: the average of its newest
 * requests), in a line and at length; null before it made one. The figure "Compact
 * history past" is weighed by: every request sends the whole history again. */
export function requestSaid(recent) {
  if (!recent?.requests || !(recent.tokens > 0)) return null;
  const cache = recent.cache;
  const share = cache?.share ?? (recent.cached ?? 0) / recent.tokens;
  const cached = share > 0 && share < 0.01 ? '<1' : share > 0.99 && share < 1 ? '>99' : Math.round(Math.min(1, share) * 100);
  const each = recent.usd != null ? (recent.usd < 0.005 ? 'under a cent' : recent.usd < 1 ? `about ${Math.round(recent.usd * 100)}¢` : `about ${money(recent.usd)}`) : null;
  const sample = cache?.counted > 0 ? `The provider reported cached input on ${cache.reads} of ${cache.counted} requests with input counts.` : '';
  const timing = cache?.read_first_ms != null && cache?.other_first_ms != null
    ? `Average time to first response: ${timeSaid(cache.read_first_ms)} with reported reuse, ${timeSaid(cache.other_first_ms)} otherwise (timed requests only).` : '';
  return {
    brief: `Average input: ${tokensSaid(recent.tokens)} tokens · ${cached}% reported cached${each ? ` · ${each} per priced request` : ''}.`,
    said: [`Last ${recent.requests} ${recent.requests === 1 ? 'reply' : 'replies'} in this thread, excluding tasks and summaries.`, sample, timing,
      'Some providers do not report cache reads. Models, prompt size and load can also affect response time.'].filter(Boolean).join(' '),
  };
}

/** Where a thread's time went, as far as the engine timed it (`spend.time`: its model
 * requests, and the commands and tools it waited for), in a line and at length; null
 * where nothing was timed (a thread from before times were kept). */
export function timeWent(time) {
  const tools = Object.entries(time?.tools ?? {}).map(([name, kept]) => ({ name, runs: kept.runs ?? 0, ms: kept.ms ?? 0 })).sort((a, b) => b.ms - a.ms);
  const runs = tools.reduce((sum, tool) => sum + tool.runs, 0);
  const toolMs = tools.reduce((sum, tool) => sum + tool.ms, 0);
  if (!(time?.timed > 0) && !runs) return null;
  const parts = [
    time.timed > 0 && `${timeSaid(time.ms)} waiting on models (${timeSaid(time.ms / time.timed)} a request)`,
    runs > 0 && `${timeSaid(toolMs)} in ${runs} ${runs === 1 ? 'command or tool call' : 'commands and tool calls'}`,
  ].filter(Boolean);
  const said = [
    time.timed > 0 && `Of ${time.timed} timed model ${time.timed === 1 ? 'request' : 'requests'}: ${timeSaid(time.ms / time.timed)} each on average, the first part of a reply after ${timeSaid(time.first_ms / time.timed)}.`,
    runs > 0 && `By tool: ${tools.slice(0, 8).map((tool) => `${tool.name} ${tool.runs} in ${timeSaid(tool.ms)}`).join(', ')}.`,
    'Only measured calls are included. The native host does not time new calls.',
  ].filter(Boolean);
  return { brief: `Time: ${parts.join(', ')}.`, said: said.join(' ') };
}

/** How full a thread's context is, read from what the engine says of it
 * (`spend.context`). The larger of two shares: the tokens the provider counted at the
 * last reply, of the model's window (the engine gives none once the history was
 * compacted after that reply, until the next one counts it as it is); and the history's
 * size, of the room it has before its older turns are compacted (the measure a
 * compaction goes by). `said` is the whole of it in words and `brief` the same in a
 * line; null before the thread's first turn and where the engine says neither (a thread
 * on a host). */
export function contextFill(context) {
  const share = (part, whole) => (Number.isFinite(part) && Number.isFinite(whole) && whole > 0 ? Math.min(1, part / whole) : null);
  const ofWindow = share(context?.tokens, context?.window);
  const ofRoom = share(context?.history, context?.room);
  if (ofWindow == null && ofRoom == null) return null;
  const full = Math.max(ofWindow ?? 0, ofRoom ?? 0);
  // (Never "0%" of a thread that holds something.)
  const percent = Math.max(1, Math.round(full * 100));
  const way = ofRoom != null && Math.max(1, Math.round(ofRoom * 100));
  const counted = [
    ofWindow != null && `at its last reply the provider counted ${tokensSaid(context.tokens)} tokens of the model's ${tokensSaid(context.window)}`,
    ofRoom != null && `its history is at ${way}% of where it compacts`,
  ].filter(Boolean);
  const brief = [
    ofWindow != null && `${tokensSaid(context.tokens)} of ${tokensSaid(context.window)} tokens at its last reply`,
    ofRoom != null && `${way}% of the way to compacting`,
  ].filter(Boolean);
  // (The danger colour goes by the figure shown: "85%" is never in the quiet one.)
  return { full, percent, near: percent >= 85, said: `Context ${percent}% full: ${counted.join('; ')}`, brief: `Now ${brief.join(', ')}.` };
}
