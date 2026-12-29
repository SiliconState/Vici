/** An older worker may control a newly loaded page. Probe without a prompt or
 * key. Only before handing off a new request may we fall back to a direct call. */
async function owner(needsEffort = false) {
  try {
    const sw = navigator.serviceWorker;
    const worker = sw?.controller ?? (await sw?.getRegistration())?.active;
    if (!worker) return null;
    return await new Promise((resolve) => {
      const { port1, port2 } = new MessageChannel();
      const end = (v) => { clearTimeout(timer); port1.close(); resolve(v); };
      const timer = setTimeout(() => end(null), 2000);
      // Version 3 sent DeepSeek Off as reasoning_effort instead of disabling thinking.
      port1.onmessage = ({ data }) => end(data === 'canvas-turns:4' || (!needsEffort && ['canvas-turns:2', 'canvas-turns:3'].includes(data)) ? worker : null);
      worker.postMessage({ op: 'canvas-turns?' }, [port2]);
    });
  } catch { return null; } // blocked storage, or a worker that is being replaced
}

/** Release a turn that cannot be followed. Ask for no part of its answer. */
export async function endWorkerTurn(id) {
  const worker = await owner(); if (!worker) return;
  const { port1, port2 } = new MessageChannel();
  port1.close(); worker.postMessage({ op: 'canvas-turn', id, end: true }, [port2]);
}

/** Send a model turn once, and on reload send only its random id. */
export async function inWorker(route, q) {
  const { turn, system, messages, signal, onText, onThought } = q;
  const worker = await owner(!!q.effort && !turn.resume);
  await q.beforeSend?.(); signal.throwIfAborted();
  if (!worker && !turn.resume) return route.think(q);
  const old = turn.resume?.handle;
  const lost = () => Object.assign(Error('The browser lost the model session. Check before trying again.'), { interrupted: true });
  if (!worker || (turn.resume && !old?.call)) throw lost();
  const id = old?.call ?? crypto.randomUUID(), { port1, port2 } = new MessageChannel();
  return new Promise((ok, no) => {
    let heard = false, missed = 0, closed = false;
    const release = () => {
      if (closed) return;
      closed = true; clearInterval(beat); signal.removeEventListener('abort', stop);
      port1.postMessage('end'); port1.close();
    };
    const stop = () => { release(); no(signal.reason); };
    const beat = setInterval(() => {
      // A delayed timer (sleep or background throttling) is only one
      // missed reply. Never cancel a live request on a wall-clock jump.
      if (++missed > (heard ? 38 : 3)) { release(); no(lost()); }
      else port1.postMessage('here');
    }, 2000);
    port1.onmessage = async ({ data }) => {
      if (closed) return;
      missed = 0; heard = true;
      if (data.renew) {
        // A real worker event, not another generation. No prompt or key.
        try { worker.postMessage({ op: 'canvas-turn:here', id }); }
        catch { port1.postMessage('here'); } // being replaced
        return;
      }
      if (data.check) {
        try { await q.beforeSend?.(); if (!closed) port1.postMessage('proceed'); }
        catch (e) { release(); no(e); }
        return;
      }
      if (data.error) no(Object.assign(Error(data.error), { why: data.why }));
      if (data.h) onThought?.(data.h);
      if (data.t) onText(data.t);
      if (data.done) ok({ text: data.text });
    };
    signal.addEventListener('abort', stop, { once: true });
    try {
      turn.keep({ call: id }, release);
      worker.postMessage({ op: 'canvas-turn', id, ...(!old && { start: { ...route.stream(), system, messages, effort: q.effort } }) }, [port2]);
    } catch (e) { release(); no(e); }
  });
}
