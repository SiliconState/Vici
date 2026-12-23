// Runs heavy work for the tools, in a sealed frame that has no tool in it: only workers. Each gets a function, and items to work on,
// and can reach nothing else. The same item has to give the same answer on every computer, so chance comes from the item's number.

/** What a worker begins with, as text: it is made from a blob, inside the sealed frame, and may load nothing. */
const worker = () => {
  const post = postMessage.bind(self), run = self.eval, clock = performance.now.bind(performance);
  for (const o of [self, Object.getPrototypeOf(self), WorkerGlobalScope.prototype]) for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'RTCPeerConnection', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker', 'close']) try { if (k in o) Object.defineProperty(o, k, { value: undefined }); } catch { /* not this one's to give */ }
  let seed = 0; Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let work = null, data, wrong = null; const said = (e) => { let s; try { s = String(e?.message ?? e); } catch {} if (!s) return 'The work failed.'; const m = /^(\S+) is not defined$/.exec(s) ?? /^Can't find variable: (\S+)$/.exec(s); return m ? `“${m[1]}” is not known in the work, which runs away from the page. Do what needs the page before it, or after it with the answers.` : /constant variable|assignment to const|read-?\s?only|not extensible/i.test(s) ? `${s.replace(/\.$/, '')}. What the work changes outside itself is lost, because it runs elsewhere: give it back as the answer instead.` : s; };
  self.onmessage = async ({ data: m }) => {
    if ('code' in m) { data = m.data; wrong = null; try { try { work = run(`(${m.code}\n)`); } catch (e) { work = Object.values(run(`({${m.code}\n})`))[0]; if (typeof work !== 'function') throw e; } if (typeof work !== 'function') throw Error('Give the work as a function: (item, data) => answer.'); } catch (e) { wrong = said(e); } return; }
    if ('data' in m) { data = m.data; return; } const got = [], began = clock();
    for (const [k, item] of m.tasks) { if (wrong) { got.push([k, null, wrong]); continue; } seed = Math.imul(k + 1, 0x9e3779b1); try { got.push([k, await work(item, data)]); } catch (e) { got.push([k, null, said(e)]); } }
    const ms = clock() - began; try { post({ b: m.b, got, ms }); } catch (e) { post({ b: m.b, got: m.tasks.map(([k]) => [k, null, `The work gave back something that cannot be sent: ${said(e)}`]), ms }); }
  };
};

/** The frame's side: as many workers as it may have, made when there is something for them, and thrown away when the work is another. */
export function engine(send) {
  let code = null, data, cores = 1, limit = 0, all = [], idle = []; const queue = []; const url = URL.createObjectURL(new Blob([`(${worker})()`], { type: 'text/javascript' }));
  const away = (w) => { clearTimeout(w.late); w.terminate(); all = all.filter((x) => x !== w); idle = idle.filter((x) => x !== w); }, end = () => { for (const w of all) away(w); queue.length = 0; };
  /** One is taken away in the middle of something, and that is said about all it had. */
  const lost = (w, why, more) => { if (!all.includes(w)) return; away(w); if (w.b !== null && w.b !== undefined) send({ did: { b: w.b, got: w.tasks.map(([k]) => [k, null, why]), ms: 0, ...more } }); next(); };
  const make = () => {
    const w = new Worker(url); try { w.postMessage({ code, data }); } catch (e) { w.terminate(); throw e; } all.push(w);
    w.onmessage = ({ data: m }) => { if (!all.includes(w) || m?.b !== w.b) return; clearTimeout(w.late); w.b = null; w.tasks = null; send({ did: m }); if (all.length > cores) away(w); else idle.push(w); next(); };
    w.onerror = (e) => { e.preventDefault?.(); lost(w, e.message || 'It used too much memory.'); }; return w;
  };
  const next = () => { while (queue.length && (idle.length || all.length < cores)) {
    const m = queue.shift(); let w; try { w = idle.pop() ?? make(); w.b = m.b; w.tasks = m.tasks; w.postMessage(m); if (limit) w.late = setTimeout(lost, limit, w, 'It took too long.', { late: true }); }
    catch (e) { if (w) away(w); send({ did: { b: m.b, got: m.tasks.map(([k]) => [k, null, e.message || 'It could not start.']), ms: 0 } }); }
  } };
  return (m) => {
    if (m.work) { const same = m.work.code === code; if (!same) end(); ({ code, data, limit = 0 } = m.work); cores = m.work.cores; if (same) for (const w of all) w.postMessage({ data }); }
    if (m.cores) { ({ cores } = m); while (all.length > cores && idle.length) away(idle.at(-1)); next(); } // who is at work ends that first
    if (m.tasks) { queue.push(m); next(); } if (m.end) end();
  };
}
