import { PATIENCE } from '../models/models.mjs';
// What this page may look for on the computer it runs on. A page from the web must not knock on somebody's doors unasked: their browser
// asks them first, and nobody should meet that question before they have done anything here. Nobody is asked about the extension, or about
// a page that comes from this very computer or from a machine at home.
/** Firefox and Safari know the name of that question, and say for ever that they would still have to put it. But they never do. So only a browser that also knows how a page says where it wants to go is taken at its word. */
const puts = (() => { let read = false; try { new Request('http://a.example/', { get targetAddressSpace() { read = true; return undefined; } }); } catch { /* then it knows nothing of this */ } return read; })();
const told = async () => { try { const { state } = await navigator.permissions.query({ name: 'loopback-network' }); return state === 'prompt' && !puts ? 'granted' : state; } catch { return 'granted'; } }; // a browser that has no such question asks nobody
/** Safari lets no page that came over https speak to the computer it is on, and does not say so: what is there looks like nobody. */
export const mute = () => /^Apple/.test(navigator.vendor);
const call = (port, ms) => fetch(`http://127.0.0.1:${port}/`, { mode: 'no-cors', targetAddressSpace: 'loopback', signal: AbortSignal.timeout(ms) });

export function reach(kv, { far = location.protocol === 'https:' } = {}) {
  const doors = { far, open: !far,
    /** Whether it may knock now, without a question. If somebody says yes while this looks it up, their yes stands. */
    async may() { if (!doors.open && (await kv.get('knocks')) === true && (await told()) === 'granted') doors.open = true; return doors.open; },
    /** Somebody pressed the button for it, so the browser may put its question. It takes no for an answer. */
    async ask() { await call(11434, 60_000).catch(() => {}); /* nobody need be there: it is only for the question */ const yes = (doors.open = (await told()) === 'granted'); await kv.set('knocks', yes); return yes; },
    /** Which of these programs are there at all, whatever they say. Some answer no page that they were not told about. */
    there: async (ports) => (await Promise.all(ports.map((p) => call(p[1], PATIENCE).then(() => p, () => null)))).filter(Boolean),
    /** Whether what is there would answer this page, if it had a key. */
    locked: async (port) => { try { return [401, 403].includes((await fetch(`http://127.0.0.1:${port}/v1/models`, { targetAddressSpace: 'loopback', signal: AbortSignal.timeout(PATIENCE) })).status); } catch { return false; } },
  };
  return doors;
}
