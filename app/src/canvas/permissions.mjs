/** Decisions belong to the running version. A dismissal lasts until a new interaction,
 * not the lifetime of this tool. Only a single caller may use a one-off approval. */
export async function permission(canvas, frame, power, ask, { change, own, by }) {
  await canvas.refreshRules();
  const key = JSON.stringify([frame.id, power, change]);
  const latest = () => canvas.mine.grants[frame.id]?.[power], grant = latest();
  // A second question, a busy write queue or a model retry can leave this
  // waiting after the initial approval. Never prompt again from the queue.
  const approval = (expected) => ({
    check: async () => {
      await canvas.refreshRules();
      if (frame.dead || canvas.gone || JSON.stringify(latest()) !== JSON.stringify(expected))
        throw Object.assign(Error('The tool closed or its permissions changed. Check before trying again.'), { interrupted: true });
      return true;
    },
  });
  const denied = () => Error('This was not allowed. See Permissions in the tool menu.');
  if (frame.dead) throw denied();
  if (grant && (grant.change === change || (own && grant.by === by))) {
    if (!grant.ok) throw denied();
    return approval(grant);
  }
  const waiting = canvas.askingFor ??= new Map();
  const paused = frame.declined ??= new Map();
  if (paused.has(power) && frame.lastInput <= paused.get(power)) throw denied();
  const first = !waiting.has(key);
  if (first) {
    const answer = canvas.ask({ ...ask, frame, choices: true, who: own ? null : canvas.nameOf(by) }).then(async (decision) => {
      if (!frame.dead && (decision === true || decision === 'block')) {
        await canvas.changeGrant(frame.id, power, grant, { ok: decision === true, change, by });
      }
      return decision;
    });
    waiting.set(key, answer.finally(() => waiting.delete(key)));
  }
  const decision = await waiting.get(key);
  if (frame.dead) throw denied();
  if (decision === 'once') { if (!first) throw denied(); return approval(grant); }
  if (decision === false) { paused.set(power, Date.now()); throw denied(); }
  if (decision !== true) throw denied();
  return approval({ ok: true, change, by });
}

const labels = { all: 'Run this version in this browser', canvas: 'Change the canvas', model: 'Ask your model', thinking: 'See how your models work', run: 'Run commands', files: 'Add files automatically' };
export const powerName = (power) => labels[power] ?? (power.startsWith('site:') ? `Read · ${power.slice(5)}` : power.startsWith('send:') ? `Send · ${power.slice(5)}` : power);
