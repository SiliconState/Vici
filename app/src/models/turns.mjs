/** On the web, keep an in-flight model call in the existing service worker
 * instead of the page. Only a window of the canvas on this origin can start
 * or follow one. No secrets, prompts or responses go into the HTTP cache. */
import { chat, claude, ollama } from './models.mjs';

const calls = new Map(), MAX = 16, GRACE = 60_000;
export function followTurns(path) {
  self.addEventListener('message', (e) => {
    const { source, data, ports: [port] } = e;
    if (!port || source?.type !== 'window' || source.frameType !== 'top-level') return;
    const u = new URL(source.url);
    if (u.origin !== location.origin || !(u.pathname === path || (path.endsWith('/') && u.pathname === path + 'index.html'))) return;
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
      job = { stop, text: '', thoughts: '', seen: Date.now(), port };
      calls.set(id, job);
      // A completed answer can arrive between pagehide and the new tab's
      // listener. Keep it until the canvas releases it or stops checking in.
      let release;
      const held = new Promise((ok) => { release = ok; });
      const send = (m) => { if (!stop.signal.aborted) job.port.postMessage(m); };
      const reap = () => {
        clearInterval(timer); calls.delete(id); job.port.close(); stop.abort(); job.proceed?.(); release();
      };
      const timer = setInterval(() => { if (Date.now() - job.seen > GRACE) reap(); }, 10_000);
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
      e.waitUntil(Promise.all([run(), held]));
    } else {
      if (!job) return fail('The browser lost the model session. Check the request before trying again.');
      job.port.close(); job.port = port; job.seen = Date.now();
      if (job.thoughts) port.postMessage({ h: job.thoughts });
      if (job.text) port.postMessage({ t: job.text });
      if (job.result) port.postMessage(job.result);
      if (job.proceed) port.postMessage({ check: true });
    }
    port.onmessage = ({ data }) => {
      if (job.port !== port) return;
      if (data === 'end') job.reap();
      else if (data === 'proceed') { job.proceed?.(); job.proceed = null; }
      else { job.seen = Date.now(); port.postMessage({ alive: true }); }
    };
    port.postMessage({ alive: true });
  });
}
