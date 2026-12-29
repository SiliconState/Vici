/** On the web, keep an in-flight model call in the existing service worker
 * instead of the page. Only a window of the canvas on this origin can start
 * or follow one. No secrets, prompts or responses go into the HTTP cache. */
import { chat, claude, ollama } from './models.mjs';

const calls = new Map(), MAX = 16, BEAT = 15_000, GRACE = 60_000;
// A single service worker event can time out during a long answer, even
// while its MessagePort is busy. Hand the lifetime to the next window event
// before releasing the old one. Only the attached window may renew it.
function hold(job, event) {
  const previous = job.release;
  job.client = event.source.id;
  job.missed = 0;
  event.waitUntil(new Promise((ok) => { job.release = ok; }));
  previous?.();
}
export function followTurns(path) {
  self.addEventListener('message', (e) => {
    const { source, data, ports: [port] } = e;
    if (source?.type !== 'window' || source.frameType !== 'top-level') return;
    const u = new URL(source.url);
    if (u.origin !== location.origin || !(u.pathname === path || (path.endsWith('/') && u.pathname === path + 'index.html'))) return;
    if (data?.op === 'canvas-turn:here') {
      const job = calls.get(data.id);
      if (job && job.client === source.id) hold(job, e);
      return;
    }
    if (!port) return;
    if (data?.op === 'canvas-turns?') return port.postMessage('canvas-turns:4');
    if (data?.op !== 'canvas-turn') return;
    const { id, start } = data;
    if (!/^[a-f0-9-]{36}$/.test(id)) return;
    let job = calls.get(id);
    if (data.end === true) { job?.reap(); port.close(); return; }
    const fail = (error) => port.postMessage({ error });
    if (start) {
      if (job || calls.size >= MAX) return fail('Too many model requests at once.');
      const { type, options, system, messages, effort } = start, build = { chat, claude, ollama }[type];
      if (!['chat', 'claude', 'ollama'].includes(type) || !/^https?:\/\//.test(options?.base ?? options?.root)) return fail('Not a model server.');
      const stop = new AbortController();
      job = { stop, text: '', thoughts: '', port };
      calls.set(id, job);
      // A completed answer can arrive between pagehide and the new tab's
      // listener. Keep it until the canvas releases it or stops checking in.
      hold(job, e);
      const send = (m) => { if (!stop.signal.aborted) job.port.postMessage(m); };
      const reap = () => {
        clearInterval(timer); calls.delete(id); job.port.close(); stop.abort(); job.proceed?.(); job.release();
      };
      // Background windows may only get a timer once a minute. Ask from
      // here, and count missed replies, not a jump of the system clock.
      const timer = setInterval(() => {
        if (++job.missed > GRACE / BEAT) reap();
        else send({ renew: true });
      }, BEAT);
      job.reap = reap;
      const onText = (t) => { job.text += t; send({ t }); }, onThought = (h) => { job.thoughts += h; send({ h }); };
      // A continuation sends the original prompt again. Wait for the current
      // page's privacy check, even if it is still reloading. Never start over.
      const beforeSend = async () => {
        stop.signal.throwIfAborted();
        await new Promise((ok) => { job.proceed = ok; send({ check: true }); });
        stop.signal.throwIfAborted();
      };
      const run = async () => {
        try {
          const { text } = await build(options)({ system, messages, effort, signal: stop.signal, onText, onThought, beforeSend });
          job.result = { text, done: true };
        } catch (e) { job.result = { error: e.message || 'The model stopped.', why: e.why }; }
        send(job.result);
      };
      void run();
    } else {
      if (!job) return fail('The browser lost the model session. Check the request before trying again.');
      job.port.close(); job.port = port; hold(job, e);
      if (job.thoughts) port.postMessage({ h: job.thoughts });
      if (job.text) port.postMessage({ t: job.text });
      if (job.result) port.postMessage(job.result);
      if (job.proceed) port.postMessage({ check: true });
    }
    port.onmessage = ({ data }) => {
      if (job.port !== port) return;
      if (data === 'end') job.reap();
      else if (data === 'proceed') { job.proceed?.(); job.proceed = null; }
      else { job.missed = 0; port.postMessage({ alive: true }); }
    };
    port.postMessage({ alive: true });
  });
}
