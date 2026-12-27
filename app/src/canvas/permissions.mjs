import { isNear } from '../core/near.mjs';
import { shortId } from '../core/space.mjs';

// Each enable gets a fresh token. Off/on must never revive a queued action.
export const automatic = (canvas, notes = canvas.mine) => {
  const setting = notes.approvals;
  return setting && setting.by === canvas.space.me.pub && typeof setting.token === 'string' ? setting.token : null;
};
function autoFor(canvas, frame, power, by, notes) {
  const token = automatic(canvas, notes);
  // Older versions grouped several actions under “canvas”. Keep old blocks.
  if (['layout', 'remove', 'style', 'build'].includes(power) && notes.grants[frame.id]?.canvas?.ok === false) return null;
  if (!token || by !== canvas.space.me.pub || frame.lent || frame.trial || frame.poke || frame.past ||
      frame.quiet || canvas.looking || !canvas.space.member || canvas.written.has(frame.id)) return null;
  // A failed or pending replacement can leave an earlier tool on screen.
  // Do not extend automatic consent to that fallback or to unpinned imports.
  const saved = canvas.piece(frame.id);
  if (!saved || saved.code !== frame.code || canvas.author(frame.id).change !== frame.from.change ||
      Object.entries(frame.pins ?? {}).some(([url, hash]) => saved.libs?.[url] !== hash)) return null;
  if (power.startsWith('site:') || power.startsWith('send:')) {
    if (isNear(new URL(power.slice(5)).hostname)) return null;
  } else if (!['layout', 'remove', 'style', 'build', 'model', 'thinking', 'run', 'files', 'say'].includes(power) && !power.startsWith('hand:')) return null;
  return token;
}

/** Decisions belong to the running version. A dismissal lasts until a new interaction,
 * not the lifetime of this tool. Only a single caller may use a one-off approval. */
export async function permission(canvas, frame, power, ask, { change, own, by, source }) {
  // The same frame can remain mounted when identical code is saved again.
  const current = () => {
    const now = canvas.whose(frame);
    return !frame.dead && !canvas.gone && now.by === by && now.change === source;
  };
  await canvas.refreshRules();
  const key = JSON.stringify([frame.id, power, change]);
  const latest = (notes) => notes.grants[frame.id]?.[power], grant = latest(canvas.mine);
  // A second question, a busy write queue or a model retry can leave this
  // waiting after the initial approval. Never prompt again from the queue.
  const approval = (expected, token = null) => {
    // A private edit can be queued behind another tab's revocation. Its
    // transaction already has the authoritative notes; do not read them twice.
    const inNotes = (notes) => {
      if (!current() || JSON.stringify(latest(notes)) !== JSON.stringify(expected) ||
          (token && autoFor(canvas, frame, power, by, notes) !== token))
        throw Object.assign(Error('The tool closed or its permissions changed. Check before trying again.'), { interrupted: true });
      return true;
    };
    const check = async () => { await canvas.refreshRules(); return inNotes(canvas.mine); };
    check.inNotes = inNotes;
    return { check, automatic: !!token, revision: change, current };
  };
  const denied = () => Error('This was not allowed. See Permissions in the tool menu.');
  if (!current()) throw denied();
  // Changing code, including via the model, is not consent. Keep a user's
  // explicit block in force on their own edits until they reconsider it.
  if (grant && (grant.change === change || (!grant.ok && own && grant.by === by))) {
    if (!grant.ok) throw denied();
    return approval(grant);
  }
  const waiting = canvas.askingFor ??= new Map();
  const paused = frame.declined ??= new Map();
  if (paused.has(power) && frame.lastInput <= paused.get(power)) throw denied();
  const first = !waiting.has(key);
  if (first && grant?.ok !== false) {
    const token = autoFor(canvas, frame, power, by, canvas.mine);
    if (token) {
      (frame.autoUsed ??= new Map()).set(power, { by, change });
      return approval(grant, token);
    }
  }
  if (first) {
    const answer = canvas.ask({ ...ask, frame, choices: true, who: own ? null : canvas.nameOf(by) }).then(async (decision) => {
      if (current() && (decision === true || decision === 'block')) {
        // Re-allowing after revocation starts a new grant, not a continuation
        // of the previous subscription or work that was waiting on it.
        const next = { ok: decision === true, change, by, token: shortId() };
        await canvas.changeGrant(frame.id, power, grant, next);
        return next;
      }
      return decision;
    });
    waiting.set(key, answer.finally(() => waiting.delete(key)));
  }
  const decision = await waiting.get(key);
  if (!current()) throw denied();
  if (decision === 'once') { if (!first) throw denied(); return approval(grant); }
  if (decision === false) { if (!ask.signal?.aborted) paused.set(power, Date.now()); throw denied(); }
  if (!decision?.ok) throw denied();
  return approval(decision);
}

const labels = { all: 'Run this version in this browser', canvas: 'Change the canvas (old versions)', layout: 'Move or resize other tools', remove: 'Remove other tools', style: 'Change the canvas look', build: 'Have your model make or change tools', model: 'Ask your model', thinking: 'See how your models work', say: 'Send chat messages as you', run: 'Run commands', files: 'Add files automatically' };
export const powerName = (power) => labels[power] ?? (power.startsWith('site:') ? `Read · ${power.slice(5)}` : power.startsWith('send:') ? `Send · ${power.slice(5)}` : power);
