/** Decisions belong to the running version. A dismissal lasts until a new interaction,
 * not the lifetime of this tool. Only a single caller may use a one-off approval. */
export async function permission(canvas, frame, power, ask, { change, own, by }) {
  const key = JSON.stringify([frame.id, power, change]);
  const grants = canvas.mine.grants, grant = grants[frame.id]?.[power];
  const denied = () => Error('This was not allowed. See Permissions in the tool menu.');
  if (frame.dead) throw denied();
  if (grant && (grant.change === change || (own && grant.by === by))) {
    if (!grant.ok) throw denied();
    return true;
  }
  const waiting = canvas.askingFor ??= new Map();
  const paused = frame.declined ??= new Map();
  if (paused.has(power) && frame.lastInput <= paused.get(power)) throw denied();
  const first = !waiting.has(key);
  if (first) {
    const answer = canvas.ask({ ...ask, frame, choices: true, who: own ? null : canvas.nameOf(by) });
    waiting.set(key, answer.finally(() => waiting.delete(key)));
  }
  const decision = await waiting.get(key);
  if (frame.dead) throw denied();
  if (decision === 'once') { if (!first) throw denied(); return true; }
  if (decision === false) { paused.set(power, Date.now()); throw denied(); }
  if (first) {
    (grants[frame.id] ??= {})[power] = { ok: decision === true, change, by };
    canvas.saveMine();
  }
  if (decision !== true) throw denied();
  return true;
}

const labels = { all: 'Run this version in this browser', canvas: 'Change the canvas', model: 'Ask your model', run: 'Run commands', files: 'Add files automatically' };
export const powerName = (power) => labels[power] ?? (power.startsWith('site:') ? `Read · ${power.slice(5)}` : power.startsWith('send:') ? `Send · ${power.slice(5)}` : power);
